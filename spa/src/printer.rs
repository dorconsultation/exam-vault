use std::fs::File;
use std::io::Write;
use std::os::unix::fs::OpenOptionsExt;
use tracing::{instrument, info, warn};
use crate::error::{SpaError, Result};

/// Print directly to hardware device, bypassing OS print spooler
/// This prevents local disk caching and ensures the PDF never touches the filesystem
#[instrument]
pub async fn print_direct(pdf_data: &[u8], device_path: &str) -> Result<()> {
    info!("Printing directly to device: {}", device_path);

    // Open device with direct I/O flags
    let mut device = File::options()
        .write(true)
        .custom_flags(nix::fcntl::OFlag::O_DIRECT.bits())
        .open(device_path)
        .map_err(|e| SpaError::Printer(format!("Failed to open printer device: {}", e)))?;

    // Write PDF data directly to device
    device.write_all(pdf_data)
        .map_err(|e| SpaError::Printer(format!("Failed to write to printer: {}", e)))?;

    // Flush to ensure all data is sent
    device.flush()
        .map_err(|e| SpaError::Printer(format!("Failed to flush printer: {}", e)))?;

    info!("Print job sent to device successfully");
    Ok(())
}

/// Use CUPS for systems where direct device access is not available
/// NOTE: This is less secure than direct printing and should only be used as fallback
#[instrument]
pub async fn print_via_cups(pdf_data: &[u8], printer_name: &str) -> Result<()> {
    info!("Printing via CUPS to printer: {}", printer_name);

    // Create temporary file in secure location (RAM disk if available)
    let temp_dir = std::env::var("SPA_TEMP_DIR").unwrap_or_else(|_| "/dev/shm".to_string());
    let temp_path = format!("{}/dor_exam_{}.pdf", temp_dir, std::process::id());

    // Write to temp file
    let mut temp_file = File::create(&temp_path)
        .map_err(|e| SpaError::Printer(format!("Failed to create temp file: {}", e)))?;

    temp_file.write_all(pdf_data)
        .map_err(|e| SpaError::Printer(format!("Failed to write temp file: {}", e)))?;

    // Submit to CUPS
    let status = std::process::Command::new("lp")
        .arg("-d")
        .arg(printer_name)
        .arg("-o")
        .arg("fit-to-page")
        .arg(&temp_path)
        .output()
        .map_err(|e| SpaError::Printer(format!("Failed to execute lp command: {}", e)))?;

    // Securely delete temp file
    std::fs::remove_file(&temp_path)
        .map_err(|e| SpaError::Printer(format!("Failed to remove temp file: {}", e)))?;

    if !status.status.success() {
        return Err(SpaError::Printer(format!(
            "CUPS print failed: {}",
            String::from_utf8_lossy(&status.stderr)
        )));
    }

    info!("Print job submitted to CUPS successfully");
    Ok(())
}

/// Smart print: try direct first, fallback to CUPS
#[instrument]
pub async fn print_smart(pdf_data: &[u8], device_path: &str, printer_name: &str) -> Result<()> {
    // Try direct printing first
    match print_direct(pdf_data, device_path).await {
        Ok(_) => {
            info!("Direct printing successful");
            return Ok(());
        }
        Err(e) => {
            warn!("Direct printing failed: {}, falling back to CUPS", e);
        }
    }

    // Fallback to CUPS
    print_via_cups(pdf_data, printer_name).await
}

/// Verify printer device is accessible and ready
#[instrument]
pub async fn verify_printer(device_path: &str) -> Result<()> {
    let metadata = std::fs::metadata(device_path)
        .map_err(|e| SpaError::Printer(format!("Printer device not found: {}", e)))?;

    if !metadata.file_type().is_char_device() && !metadata.file_type().is_file() {
        return Err(SpaError::Printer("Printer device is not a valid device or file".into()));
    }

    info!("Printer device verified: {}", device_path);
    Ok(())
}

/// Verify CUPS printer is available
#[instrument]
pub async fn verify_cups_printer(printer_name: &str) -> Result<()> {
    let status = std::process::Command::new("lpstat")
        .arg("-p")
        .arg(printer_name)
        .output()
        .map_err(|e| SpaError::Printer(format!("Failed to execute lpstat: {}", e)))?;

    if !status.status.success() {
        return Err(SpaError::Printer(format!(
            "CUPS printer not found: {}",
            printer_name
        )));
    }

    let output = String::from_utf8_lossy(&status.stdout);
    if !output.contains("idle") {
        warn!("CUPS printer {} is not idle: {}", printer_name, output);
    }

    info!("CUPS printer verified: {}", printer_name);
    Ok(())
}
