use tss_esapi::{
    context::Context,
    handles::KeyHandle,
    interface_types::{
        algorithm::HashingAlgorithm,
        resource_handles::Hierarchy,
        session_handles::AuthSession,
    },
    structures::{Digest, MaxBuffer, Public, Signature, SymmetricDefinition},
    tcti_ldr::TctiNameConf,
    traits::Marshall,
    utils::create_unrestricted_signing_key_public,
};
use tracing::{info, instrument, warn};
use crate::config::SpaConfig;
use crate::error::{SpaError, Result};
use std::collections::HashMap;

pub struct TpmContext {
    context: Context,
    attestation_key_handle: Option<KeyHandle>,
}

#[derive(serde::Serialize, serde::Deserialize, Debug, Clone)]
pub struct Attestation {
    pub quote: String,
    pub signature: String,
    pub pcr_values: HashMap<u32, String>,
    pub timestamp: String,
    pub tpm_version: String,
    pub attestation_key_public: String,
    pub nonce: String,
}

impl TpmContext {
    #[instrument]
    pub fn new() -> Result<Self> {
        let tcti = TctiNameConf::from_environment_variable()
            .map_err(|e| SpaError::Tpm(format!("Failed to initialize TCTI: {}", e)))?;

        let mut context = Context::new(tcti)
            .map_err(|e| SpaError::Tpm(format!("Failed to create TPM context: {}", e)))?;

        // Start authentication session
        let auth_session = context
            .start_auth_session(
                None,
                None,
                None,
                tss_esapi::interface_types::session_handles::SessionType::Hmac,
                SymmetricDefinition::AES_128_CFB,
                HashingAlgorithm::Sha256,
            )
            .map_err(|e| SpaError::Tpm(format!("Failed to start auth session: {}", e)))?;

        context
            .tr_sess_set_attributes(auth_session.unwrap(), tss_esapi::attributes::SessionAttributesBuilder::new().build())
            .map_err(|e| SpaError::Tpm(format!("Failed to set session attributes: {}", e)))?;

        info!("TPM context initialized with authentication session");
        Ok(Self {
            context,
            attestation_key_handle: None,
        })
    }

    #[instrument(skip(self))]
    pub fn create_attestation_key(&mut self) -> Result<KeyHandle> {
        info!("Creating attestation key in TPM");

        let key_public = create_unrestricted_signing_key_public(
            tss_esapi::interface_types::key_bits::RsaKeyBits::Rsa2048,
            HashingAlgorithm::Sha256,
        )
        .map_err(|e| SpaError::Tpm(format!("Failed to create key public: {}", e)))?;

        let (key_handle, _, _) = self.context.create_primary(
            Hierarchy::Endorsement,
            key_public,
            None,
            None,
            None,
            None,
        )
        .map_err(|e| SpaError::Tpm(format!("Failed to create primary key: {}", e)))?;

        self.attestation_key_handle = Some(key_handle);
        info!("Attestation key created successfully");
        Ok(key_handle)
    }

    #[instrument(skip(self, config))]
    pub fn attest(&mut self, config: &SpaConfig) -> Result<Attestation> {
        info!("Performing TPM attestation for agent: {}", config.agent_id);

        // Create attestation key if not exists
        let key_handle = match self.attestation_key_handle {
            Some(handle) => handle,
            None => self.create_attestation_key()?,
        };

        // Read PCR values for system state verification
        let pcr_values = self.read_pcr_values()?;

        // Generate nonce for replay protection
        let nonce = self.generate_nonce()?;

        // Generate quote over PCR values with nonce
        let (quote, signature) = self.generate_quote(&pcr_values, &nonce, key_handle)?;

        // Get attestation key public area for verification
        let key_public = self.get_public_key(key_handle)?;

        Ok(Attestation {
            quote: hex::encode(&quote),
            signature: hex::encode(&signature.marshall()?),
            pcr_values: pcr_values.iter().map(|(k, v)| (*k, hex::encode(v))).collect(),
            timestamp: chrono::Utc::now().to_rfc3339(),
            tpm_version: "2.0".to_string(),
            attestation_key_public: hex::encode(&key_public.marshall()?),
            nonce: hex::encode(&nonce),
        })
    }

    #[instrument(skip(self))]
    fn read_pcr_values(&self) -> Result<HashMap<u32, Vec<u8>>> {
        let mut pcr_values = HashMap::new();

        // Read PCRs 0-15 for system state
        for pcr_index in 0..16u32 {
            let selection = tss_esapi::structures::PcrSelectionListBuilder::new()
                .with_hash_alg(HashingAlgorithm::Sha256)
                .with_selection_from_pcr_index(pcr_index)
                .build()
                .map_err(|e| SpaError::Tpm(format!("Failed to build PCR selection: {}", e)))?;

            let pcr_data = self.context.pcr_read(selection)
                .map_err(|e| SpaError::Tpm(format!("Failed to read PCR {}: {}", pcr_index, e)))?;

            if let Some(digest) = pcr_data.pcr_values().first() {
                pcr_values.insert(pcr_index, digest.buffer().to_vec());
            }
        }

        info!("Read {} PCR values", pcr_values.len());
        Ok(pcr_values)
    }

    #[instrument(skip(self))]
    fn generate_nonce(&self) -> Result<Vec<u8>> {
        use rand::RngCore;
        let mut nonce = vec![0u8; 32];
        rand::thread_rng().fill_bytes(&mut nonce);
        Ok(nonce)
    }

    #[instrument(skip(self))]
    fn generate_quote(
        &mut self,
        pcr_values: &HashMap<u32, Vec<u8>>,
        nonce: &[u8],
        key_handle: KeyHandle,
    ) -> Result<(Vec<u8>, Signature)> {
        // Build PCR selection for quote
        let pcr_selection = tss_esapi::structures::PcrSelectionListBuilder::new()
            .with_hash_alg(HashingAlgorithm::Sha256)
            .with_selection_of_all()
            .build()
            .map_err(|e| SpaError::Tpm(format!("Failed to build PCR selection for quote: {}", e)))?;

        // Generate TPM quote
        let (quote_info, signature) = self.context.quote(
            key_handle,
            nonce,
            pcr_selection,
            HashingAlgorithm::Sha256,
        )
        .map_err(|e| SpaError::Tpm(format!("Failed to generate TPM quote: {}", e)))?;

        info!("TPM quote generated successfully");
        Ok((quote_info.marshall()?, signature))
    }

    /// Get attestation key public area for verification by backend
    #[instrument(skip(self))]
    fn get_public_key(&self, key_handle: KeyHandle) -> Result<Public> {
        let public = self.context.read_public(key_handle)
            .map_err(|e| SpaError::Tpm(format!("Failed to read public key: {}", e)))?
            .0;

        Ok(public)
    }
}

impl Drop for TpmContext {
    fn drop(&mut self) {
        if let Some(handle) = self.attestation_key_handle {
            let _ = self.context.flush_context(handle.into());
        }
        info!("TPM context dropped");
    }
}
