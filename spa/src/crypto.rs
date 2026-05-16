use aes_gcm::{Aes256Gcm, KeyInit};
use aes_gcm::aead::{Aead, Key};
use secrecy::SecretVec;
use crate::error::{SpaError, Result};
use tracing::instrument;

#[instrument]
pub fn decrypt_pdf(encrypted_data: &[u8], session_key: &SecretVec<u8>) -> Result<Vec<u8>> {
    // Expected format: [IV (16 bytes)] [Auth Tag (16 bytes)] [Ciphertext (rest)]
    if encrypted_data.len() < 32 {
        return Err(SpaError::Crypto("Encrypted data too short".into()));
    }

    let iv = &encrypted_data[..16];
    let auth_tag = &encrypted_data[16..32];
    let ciphertext = &encrypted_data[32..];

    let key = Key::<Aes256Gcm>::from_slice(session_key.expose_secret());
    let cipher = Aes256Gcm::new(key);

    // Reconstruct nonce with auth tag
    let mut nonce_with_tag = Vec::with_capacity(16 + 16);
    nonce_with_tag.extend_from_slice(iv);
    nonce_with_tag.extend_from_slice(auth_tag);

    let decrypted = cipher.decrypt(
        nonce_with_tag.as_slice().into(),
        ciphertext
    ).map_err(|e| SpaError::Crypto(format!("Decryption failed: {}", e)))?;

    Ok(decrypted)
}

#[cfg(test)]
mod tests {
    use super::*;
    use aes_gcm::aead::OsRng;
    use rand::RngCore;

    #[test]
    fn test_decrypt_pdf() {
        let key_bytes = vec![0u8; 32];
        for i in 0..32 {
            key_bytes[i] = i as u8;
        }

        let session_key = SecretVec::new(key_bytes);

        // Create test data
        let key = Key::<Aes256Gcm>::from_slice(session_key.expose_secret());
        let cipher = Aes256Gcm::new(key);

        let mut iv = [0u8; 16];
        OsRng.fill_bytes(&mut iv);

        let plaintext = b"Test PDF content";
        let nonce_with_tag = cipher.encrypt(iv.as_slice().into(), plaintext.as_ref()).unwrap();

        // Format: [IV] [Auth Tag] [Ciphertext]
        let mut encrypted_data = Vec::new();
        encrypted_data.extend_from_slice(&iv);
        encrypted_data.extend_from_slice(&nonce_with_tag[..16]); // Auth tag
        encrypted_data.extend_from_slice(&nonce_with_tag[16..]); // Ciphertext

        let decrypted = decrypt_pdf(&encrypted_data, &session_key).unwrap();
        assert_eq!(decrypted, plaintext);
    }
}
