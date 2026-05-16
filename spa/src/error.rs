use thiserror::Error;

pub type Result<T> = std::result::Result<T, SpaError>;

#[derive(Error, Debug)]
pub enum SpaError {
    #[error("Configuration error: {0}")]
    Config(String),

    #[error("TLS error: {0}")]
    Tls(String),

    #[error("Crypto error: {0}")]
    Crypto(String),

    #[error("Printer error: {0}")]
    Printer(String),

    #[error("TPM error: {0}")]
    Tpm(String),

    #[error("Network error: {0}")]
    Network(String),

    #[error("Serialization error: {0}")]
    Serialization(String),

    #[error("Telemetry error: {0}")]
    Telemetry(String),

    #[error("IO error: {0}")]
    Io(#[from] std::io::Error),
}
