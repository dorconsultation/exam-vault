use clap::Parser;
use secrecy::{ExposeSecret, SecretVec};
use tracing::{info, warn, error, instrument};
use zeroize::Zeroize;
use std::path::PathBuf;

mod config;
mod tls;
mod crypto;
mod printer;
mod tpm;
mod telemetry;
mod error;
mod shamir;

use config::SpaConfig;
use error::{SpaError, Result};
use tls::{VaultClient, PrintJob};
use shamir::reconstruct_session_key_from_shares;

#[derive(Parser, Debug)]
#[command(name = "dor-spa", about = "DOR Secure Print Agent")]
struct Cli {
    #[arg(long, env = "SPA_CONFIG_PATH", default_value = "/etc/dor/spa/config.toml")]
    config: PathBuf,
}

#[tokio::main]
async fn main() -> Result<()> {
    let cli = Cli::parse();

    // Initialize telemetry
    telemetry::init()?;

    info!("DOR Secure Print Agent v{} starting", env!("CARGO_PKG_VERSION"));

    // Load configuration
    let config = SpaConfig::load(&cli.config)?;
    info!("Configuration loaded from {:?}", cli.config);

    // Perform TPM attestation
    info!("Performing TPM attestation...");
    let mut tpm_context = tpm::TpmContext::new()?;
    let attestation = tpm_context.attest(&config)?;
    info!("TPM attestation successful");

    // Establish mTLS connection to vault
    info!("Establishing mTLS connection to vault...");
    let client = tls::VaultClient::new(&config, attestation).await?;
    info!("mTLS connection established");

    // Start print job polling loop
    info!("Starting print job polling loop...");
    loop {
        match poll_and_process_jobs(&client, &config).await {
            Ok(_) => {},
            Err(e) => {
                error!("Error processing print job: {}", e);
                tokio::time::sleep(std::time::Duration::from_secs(5)).await;
            }
        }

        // Check for hardware dry-run commands
        match check_and_execute_dry_run(&client, &config).await {
            Ok(_) => {},
            Err(e) => {
                warn!("Dry-run check failed: {}", e);
            }
        }
    }
}

#[instrument(skip(client, config))]
async fn poll_and_process_jobs(
    client: &VaultClient,
    config: &SpaConfig,
) -> Result<()> {
    // Poll for pending print jobs
    let jobs = client.get_pending_jobs(&config.center_id).await?;

    for job in jobs {
        info!("Processing print job: {}", job.id);

        // Download encrypted PDF
        let encrypted_data = client.download_encrypted_paper(&job.ipfs_hash).await?;

        // Retrieve session key shares and reconstruct
        let session_key = retrieve_and_reconstruct_key(client, &job, config).await?;

        // Decrypt PDF strictly in memory
        let decrypted_pdf = crypto::decrypt_pdf(&encrypted_data, &session_key)?;

        // Apply dynamic watermarking and steganography
        let watermarked_pdf = apply_watermarking(&decrypted_pdf, &job, config).await?;

        // Print directly to hardware (bypass spooler)
        printer::print_direct(&watermarked_pdf, &config.printer_device).await?;

        // Securely wipe memory
        drop(decrypted_pdf);
        drop(watermarked_pdf);
        session_key.zeroize();

        // Report completion
        client.report_job_complete(&job.id).await?;

        info!("Print job {} completed successfully", job.id);
    }

    Ok(())
}

#[instrument(skip(client, config))]
async fn retrieve_and_reconstruct_key(
    client: &VaultClient,
    job: &PrintJob,
    config: &SpaConfig,
) -> Result<SecretVec<u8>> {
    // Collect shares from M authorities (threshold)
    let shares = client.get_all_key_shares(&job.exam_id, config.shamir_threshold).await?;

    // Real Shamir reconstruction with M-of-N threshold
    let session_key = reconstruct_session_key_from_shares(&shares, config.shamir_threshold)?;

    info!(
        "Session key reconstructed via Shamir SSS ({}/{} threshold) for exam {}",
        config.shamir_threshold, config.shamir_total_shares, job.exam_id
    );
    Ok(session_key)
}

#[instrument(skip(data, job, config))]
async fn apply_watermarking(
    data: &[u8],
    job: &PrintJob,
    config: &SpaConfig,
) -> Result<Vec<u8>> {
    // Call steganography engine service to apply MIC dots, kerning, and frequency watermarks
    let form = reqwest::multipart::Form::new()
        .text("exam_id", job.exam_id.clone())
        .text("center_id", job.center_id.clone())
        .text("print_hash", job.id.clone())
        .text("timestamp", chrono::Utc::now().to_rfc3339())
        .text("printer_id", config.printer_device.clone())
        .part("file", reqwest::multipart::Part::bytes(data.to_vec())
            .file_name("exam.pdf")
            .mime_str("application/pdf")?);

    let steganography_url = std::env::var("STEGANOGRAPHY_ENGINE_URL")
        .unwrap_or_else(|_| "http://steganography-engine:8001".to_string());

    let response = reqwest::Client::new()
        .post(format!("{}/api/rasterize/watermark", steganography_url))
        .multipart(form)
        .send()
        .await
        .map_err(|e| SpaError::Network(format!("Steganography engine call failed: {}", e)))?;

    if !response.status().is_success() {
        warn!("Steganography engine returned error, proceeding without watermark");
        return Ok(data.to_vec());
    }

    // Handle both response formats:
    // 1. JSON with base64-encoded PDF (current FastAPI implementation)
    // 2. Raw binary stream (FileResponse fallback)
    let content_type = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");

    if content_type.contains("application/json") {
        // Parse JSON response with base64-encoded PDF
        let result: serde_json::Value = response.json().await
            .map_err(|e| SpaError::Network(format!("Failed to parse watermark JSON response: {}", e)))?;

        if let Some(watermarked_b64) = result.get("watermarked_pdf").and_then(|v| v.as_str()) {
            let watermarked = base64_decode(watermarked_b64)
                .map_err(|e| SpaError::Network(format!("Failed to decode watermarked PDF: {}", e)))?;
            info!("Watermarking applied for job {} ({} bytes, JSON base64)", job.id, watermarked.len());
            return Ok(watermarked);
        }

        warn!("No watermarked_pdf field in JSON response, using original");
        Ok(data.to_vec())
    } else {
        // Raw binary stream (FileResponse)
        let watermarked = response.bytes().await
            .map_err(|e| SpaError::Network(format!("Failed to read watermarked binary: {}", e)))?;

        info!("Watermarking applied for job {} ({} bytes, raw binary)", job.id, watermarked.len());
        Ok(watermarked.to_vec())
    }
}

fn base64_decode(input: &str) -> Result<Vec<u8>> {
    use base64::{Engine as _, engine::general_purpose::STANDARD};
    STANDARD.decode(input).map_err(|e| SpaError::Serialization(e.to_string()))
}

/// Check for pending hardware dry-run commands and execute test pattern print
#[instrument(skip(client, config))]
async fn check_and_execute_dry_run(
    client: &VaultClient,
    config: &SpaConfig,
) -> Result<()> {
    // Poll for pending dry-run commands
    let dry_runs = client.get_pending_dry_runs(&config.center_id, &config.agent_id).await?;

    for dry_run in dry_runs {
        info!("Executing hardware dry-run: {}", dry_run.id);

        // Generate test pattern (non-sensitive)
        let test_pattern = generate_test_pattern(&dry_run);

        // Print test pattern to verify printer pipeline
        match printer::print_smart(&test_pattern, &config.printer_device, "default").await {
            Ok(_) => {
                info!("Dry-run test pattern printed successfully");

                // Report success with telemetry
                let telemetry = DryRunTelemetry {
                    dry_run_id: dry_run.id,
                    status: "PASSED".to_string(),
                    print_duration_ms: 0,
                    printer_device: config.printer_device.clone(),
                    timestamp: chrono::Utc::now().to_rfc3339(),
                    notes: "Test pattern printed successfully".to_string(),
                };

                client.report_dry_run_result(&telemetry).await?;
                info!("Dry-run telemetry reported: PASSED");
            }
            Err(e) => {
                error!("Dry-run test pattern print failed: {}", e);

                // Report failure with telemetry
                let telemetry = DryRunTelemetry {
                    dry_run_id: dry_run.id,
                    status: "FAILED".to_string(),
                    print_duration_ms: 0,
                    printer_device: config.printer_device.clone(),
                    timestamp: chrono::Utc::now().to_rfc3339(),
                    notes: format!("Print failed: {}", e),
                };

                client.report_dry_run_result(&telemetry).await?;
                info!("Dry-run telemetry reported: FAILED");
            }
        }
    }

    Ok(())
}

/// Generate non-sensitive test pattern for dry-run certification
fn generate_test_pattern(dry_run: &DryRunCommand) -> Vec<u8> {
    let content = format!(
        "DOR EXAM VAULT - HARDWARE CERTIFICATION TEST\n\
         Center: {}\n\
         Agent: {}\n\
         Timestamp: {}\n\
         Test Hash: {}\n\
         Printer: {}\n\
         \n\
         This is a non-sensitive test pattern.\n\
         If you can read this, the SPA -> Printer pipeline is functional.",
        dry_run.center_id,
        dry_run.agent_id,
        chrono::Utc::now().to_rfc3339(),
        dry_run.test_hash,
        dry_run.printer_device,
    );

    // Generate minimal PDF with test content
    let pdf_content = format!(
        "%PDF-1.4\n\
         1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n\
         2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n\
         3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n\
         4 0 obj\n<< /Length {} >>\nstream\n\
         BT /F1 12 Tf 50 700 Td ({}) Tj ET\n\
         endstream\nendobj\n\
         5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n\
         xref\n0 6\n\
         0000000000 65535 f \n\
         0000000009 00000 n \n\
         0000000058 00000 n \n\
         0000000115 00000 n \n\
         0000000266 00000 n \n\
         0000000{} 00000 n \n\
         trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n{}\n%%EOF",
        content.len() + 50,
        content.replace("(", "\\(").replace(")", "\\)"),
        400 + content.len(),
        500 + content.len(),
    );

    pdf_content.into_bytes()
}
