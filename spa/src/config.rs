use serde::Deserialize;
use std::path::Path;
use std::fs;
use crate::error::{SpaError, Result};

#[derive(Deserialize, Debug, Clone)]
pub struct SpaConfig {
    pub vault_url: String,
    pub center_id: String,
    pub agent_id: String,
    pub printer_device: String,
    pub tls: TlsConfig,
    pub polling_interval_secs: u64,
    pub max_concurrent_jobs: usize,
    pub shamir_threshold: usize,
    pub shamir_total_shares: usize,
}

#[derive(Deserialize, Debug, Clone)]
pub struct TlsConfig {
    pub client_cert_path: String,
    pub client_key_path: String,
    pub ca_cert_path: String,
    pub server_hostname: String,
}

impl SpaConfig {
    pub fn load(path: &Path) -> Result<Self> {
        let content = fs::read_to_string(path)
            .map_err(|e| SpaError::Config(format!("Failed to read config file: {}", e)))?;

        let config: SpaConfig = toml::from_str(&content)
            .map_err(|e| SpaError::Config(format!("Failed to parse config: {}", e)))?;

        config.validate()?;

        Ok(config)
    }

    fn validate(&self) -> Result<()> {
        if self.vault_url.is_empty() {
            return Err(SpaError::Config("vault_url is required".into()));
        }
        if self.center_id.is_empty() {
            return Err(SpaError::Config("center_id is required".into()));
        }
        if self.agent_id.is_empty() {
            return Err(SpaError::Config("agent_id is required".into()));
        }
        if self.shamir_threshold < 2 {
            return Err(SpaError::Config("shamir_threshold must be >= 2".into()));
        }
        if self.shamir_total_shares < self.shamir_threshold {
            return Err(SpaError::Config("shamir_total_shares must be >= shamir_threshold".into()));
        }
        Ok(())
    }
}
