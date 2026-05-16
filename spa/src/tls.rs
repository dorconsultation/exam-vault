use reqwest::Identity;
use rustls_pki_types::{CertificateDer, PrivateKeyDer};
use rustls_pemfile::{certs, private_key};
use std::fs::File;
use std::io::BufReader;
use tracing::instrument;
use crate::config::SpaConfig;
use crate::error::{SpaError, Result};
use crate::tpm::Attestation;

pub struct VaultClient {
    client: reqwest::Client,
    config: SpaConfig,
}

impl VaultClient {
    #[instrument]
    pub async fn new(config: &SpaConfig, attestation: Attestation) -> Result<Self> {
        let identity = load_identity(&config.tls.client_cert_path, &config.tls.client_key_path)?;
        let ca_cert = load_ca_cert(&config.tls.ca_cert_path)?;

        let client = reqwest::Client::builder()
            .use_rustls_tls()
            .identity(identity)
            .add_root_certificate(ca_cert)
            .min_tls_version(reqwest::tls::Version::TLS_1_3)
            .timeout(std::time::Duration::from_secs(30))
            .build()
            .map_err(|e| SpaError::Tls(format!("Failed to build TLS client: {}", e)))?;

        // Register this agent with the vault
        Self::register_with_vault(&client, config, attestation).await?;

        Ok(Self {
            client,
            config: config.clone(),
        })
    }

    #[instrument(skip(client, config))]
    async fn register_with_vault(
        client: &reqwest::Client,
        config: &SpaConfig,
        attestation: Attestation,
    ) -> Result<()> {
        let response = client
            .post(&format!("{}/api/spa/register", config.vault_url))
            .json(&serde_json::json!({
                "center_id": config.center_id,
                "agent_id": config.agent_id,
                "attestation": attestation,
            }))
            .send()
            .await
            .map_err(|e| SpaError::Network(format!("Registration failed: {}", e)))?;

        if !response.status().is_success() {
            return Err(SpaError::Network(format!(
                "Registration rejected: {}",
                response.status()
            )));
        }

        Ok(())
    }

    #[instrument(skip(self))]
    pub async fn get_pending_jobs(&self, center_id: &str) -> Result<Vec<PrintJob>> {
        let response = self.client
            .get(&format!("{}/api/spa/jobs/pending", self.config.vault_url))
            .query(&[("center_id", center_id)])
            .send()
            .await
            .map_err(|e| SpaError::Network(format!("Failed to fetch jobs: {}", e)))?;

        if !response.status().is_success() {
            return Err(SpaError::Network(format!(
                "Failed to fetch jobs: {}",
                response.status()
            )));
        }

        let jobs: Vec<PrintJob> = response.json().await
            .map_err(|e| SpaError::Serialization(format!("Failed to parse jobs: {}", e)))?;

        Ok(jobs)
    }

    #[instrument(skip(self))]
    pub async fn download_encrypted_paper(&self, ipfs_hash: &str) -> Result<Vec<u8>> {
        let response = self.client
            .get(&format!("{}/api/spa/paper/{}", self.config.vault_url, ipfs_hash))
            .send()
            .await
            .map_err(|e| SpaError::Network(format!("Failed to download paper: {}", e)))?;

        if !response.status().is_success() {
            return Err(SpaError::Network(format!(
                "Failed to download paper: {}",
                response.status()
            )));
        }

        let data = response.bytes().await
            .map_err(|e| SpaError::Network(format!("Failed to read paper data: {}", e)))?;

        Ok(data.to_vec())
    }

    #[instrument(skip(self))]
    pub async fn get_key_share(&self, exam_id: &str, agent_id: &str) -> Result<KeyShare> {
        let response = self.client
            .get(&format!("{}/api/spa/keys/share", self.config.vault_url))
            .query(&[("exam_id", exam_id), ("agent_id", agent_id)])
            .send()
            .await
            .map_err(|e| SpaError::Network(format!("Failed to get key share: {}", e)))?;

        if !response.status().is_success() {
            return Err(SpaError::Network(format!(
                "Failed to get key share: {}",
                response.status()
            )));
        }

        let share: KeyShare = response.json().await
            .map_err(|e| SpaError::Serialization(format!("Failed to parse key share: {}", e)))?;

        Ok(share)
    }

    #[instrument(skip(self))]
    pub async fn get_all_key_shares(
        &self,
        exam_id: &str,
        threshold: usize,
    ) -> Result<Vec<(u32, Vec<u8>)>> {
        // Request M shares from the vault for Shamir reconstruction
        let response = self.client
            .get(&format!("{}/api/spa/keys/shares", self.config.vault_url))
            .query(&[("exam_id", exam_id), ("threshold", threshold.to_string())])
            .send()
            .await
            .map_err(|e| SpaError::Network(format!("Failed to fetch key shares: {}", e)))?;

        if !response.status().is_success() {
            return Err(SpaError::Network(format!(
                "Failed to fetch key shares: {}",
                response.status()
            )));
        }

        let shares: Vec<KeyShare> = response.json().await
            .map_err(|e| SpaError::Serialization(format!("Failed to parse key shares: {}", e)))?;

        if shares.len() < threshold {
            return Err(SpaError::Crypto(format!(
                "Insufficient shares returned: {} < {}",
                shares.len(),
                threshold
            )));
        }

        // Convert to (index, bytes) format for Shamir reconstruction
        let share_pairs: Vec<(u32, Vec<u8>)> = shares
            .into_iter()
            .map(|s| {
                let bytes = hex::decode(&s.share_data)
                    .map_err(|e| SpaError::Crypto(format!("Invalid share data: {}", e)))?;
                Ok((s.share_index, bytes))
            })
            .collect::<Result<Vec<_>>>()?;

        Ok(share_pairs)
    }

    #[instrument(skip(self))]
    pub async fn report_job_complete(&self, job_id: &str) -> Result<()> {
        let response = self.client
            .post(&format!("{}/api/spa/jobs/{}/complete", self.config.vault_url, job_id))
            .send()
            .await
            .map_err(|e| SpaError::Network(format!("Failed to report job complete: {}", e)))?;

        if !response.status().is_success() {
            return Err(SpaError::Network(format!(
                "Failed to report job complete: {}",
                response.status()
            )));
        }

        Ok(())
    }

    #[instrument(skip(self))]
    pub async fn get_pending_dry_runs(
        &self,
        center_id: &str,
        agent_id: &str,
    ) -> Result<Vec<DryRunCommand>> {
        let response = self.client
            .get(&format!("{}/api/spa/dry-runs/pending", self.config.vault_url))
            .query(&[("center_id", center_id), ("agent_id", agent_id)])
            .send()
            .await
            .map_err(|e| SpaError::Network(format!("Failed to fetch dry-runs: {}", e)))?;

        if !response.status().is_success() {
            // 404 means no pending dry-runs, which is normal
            if response.status() == 404 {
                return Ok(Vec::new());
            }
            return Err(SpaError::Network(format!(
                "Failed to fetch dry-runs: {}",
                response.status()
            )));
        }

        let dry_runs: Vec<DryRunCommand> = response.json().await
            .map_err(|e| SpaError::Serialization(format!("Failed to parse dry-runs: {}", e)))?;

        Ok(dry_runs)
    }

    #[instrument(skip(self))]
    pub async fn report_dry_run_result(&self, telemetry: &DryRunTelemetry) -> Result<()> {
        let response = self.client
            .post(&format!("{}/api/spa/dry-runs/report", self.config.vault_url))
            .json(telemetry)
            .send()
            .await
            .map_err(|e| SpaError::Network(format!("Failed to report dry-run result: {}", e)))?;

        if !response.status().is_success() {
            return Err(SpaError::Network(format!(
                "Failed to report dry-run result: {}",
                response.status()
            )));
        }

        Ok(())
    }
}

fn load_identity(cert_path: &str, key_path: &str) -> Result<Identity> {
    let cert_file = File::open(cert_path)
        .map_err(|e| SpaError::Tls(format!("Failed to open cert file: {}", e)))?;
    let mut cert_reader = BufReader::new(cert_file);
    let cert_chain: Vec<CertificateDer> = certs(&mut cert_reader)
        .collect::<std::result::Result<Vec<_>, _>>()
        .map_err(|e| SpaError::Tls(format!("Failed to read certs: {}", e)))?;

    let key_file = File::open(key_path)
        .map_err(|e| SpaError::Tls(format!("Failed to open key file: {}", e)))?;
    let mut key_reader = BufReader::new(key_file);
    let key = private_key(&mut key_reader)
        .map_err(|e| SpaError::Tls(format!("Failed to read key: {}", e)))?
        .ok_or_else(|| SpaError::Tls("No private key found".into()))?;

    Identity::from_pkcs8(cert_chain, key)
        .map_err(|e| SpaError::Tls(format!("Failed to create identity: {}", e)))
}

fn load_ca_cert(path: &str) -> Result<reqwest::Certificate> {
    let cert_data = std::fs::read(path)
        .map_err(|e| SpaError::Tls(format!("Failed to read CA cert: {}", e)))?;

    reqwest::Certificate::from_pem(&cert_data)
        .map_err(|e| SpaError::Tls(format!("Failed to parse CA cert: {}", e)))
}

#[derive(serde::Deserialize, serde::Serialize, Debug, Clone)]
pub struct PrintJob {
    pub id: String,
    pub exam_id: String,
    pub ipfs_hash: String,
    pub center_id: String,
    pub printer_id: String,
    pub created_at: String,
}

#[derive(serde::Deserialize, serde::Serialize, Debug, Clone)]
pub struct KeyShare {
    pub exam_id: String,
    pub agent_id: String,
    pub share_data: String,
    pub share_index: u32,
}

#[derive(serde::Deserialize, serde::Serialize, Debug, Clone)]
pub struct DryRunCommand {
    pub id: String,
    pub center_id: String,
    pub agent_id: String,
    pub printer_device: String,
    pub test_hash: String,
    pub test_pattern: String,
    pub created_at: String,
}

#[derive(serde::Deserialize, serde::Serialize, Debug, Clone)]
pub struct DryRunTelemetry {
    pub dry_run_id: String,
    pub status: String,
    pub print_duration_ms: u64,
    pub printer_device: String,
    pub timestamp: String,
    pub notes: String,
}
