<h1 align="center">DOR Exam Vault</h1>

<p align="center">
  <strong>The world's first open-source, cyber-physical exam security infrastructure.</strong><br>
  Defeat paper leaks (like the NEET and UPSC leaks), secure the "Last Mile," and guarantee chain of custody with Zero-Trust architecture, Rust hardware agents, and Invisible Steganography.
</p>

<p align="center">
  <a href="https://github.com/dorconsultation/exam-vault/actions"><img src="https://img.shields.io/github/actions/workflow/status/dorconsultation/exam-vault/ci-cd.yml?branch=main" alt="Build Status"></a>
  <a href="https://github.com/dorconsultation/exam-vault/blob/main/LICENSE"><img src="https://img.shields.io/badge/License-MIT-blue.svg" alt="License"></a>
  <a href="https://github.com/dorconsultation/exam-vault/stargazers"><img src="https://img.shields.io/github/stars/dorconsultation/exam-vault" alt="Stars"></a>
  <a href="https://discord.gg/dorconsultation"><img src="https://img.shields.io/badge/Discord-Join%20Community-7289DA.svg?logo=discord" alt="Discord"></a>
</p>

---

## The Problem: The "Last Mile" is Broken
Recent high-profile scandals, such as the NEET paper leak, state-board paper leaks, and compromised competitive exams, have demonstrated a critical vulnerability in global education systems. Digital security is useless if the final exam is printed on physical paper and photographed. Traditional systems secure the PDF in the cloud but dump it into a local Windows Print Spooler, where it is easily cached, intercepted, or sold.

## The Solution: A Cyber-Physical Vault
DOR Exam Vault does not just secure the cloud; it secures the physics of printing to prevent exam paper leaks. 

*   **Rust Secure Print Agent (SPA):** Bypasses the OS print spooler (via O_DIRECT) to print directly to hardware from volatile RAM. 
*   **Invisible Steganography (Anti-Cheat):** PyMuPDF dynamically injects sub-pixel kerning anomalies (Tc/Tw operators) and frequency-domain (DCT) watermarks per student. If an exam is photographed and leaked on WhatsApp or Telegram, we can trace it back to the exact print center, time, and intended student.
*   **Shamir Secret Sharing & TPM 2.0:** Encrypted IPFS payloads are pre-cached, but the decryption key is fragmented across authorities. Keys are only assembled in-memory upon successful TPM hardware attestation.

## Architecture Stack
*   **Smart Contracts:** Solidity (EIP-712, M-of-N Threshold, UUPS Proxies)
*   **Backend:** Node.js, Express, Prisma, PostgreSQL, Redis (Nonce TTL)
*   **Hardware Agent:** Rust (TPM 2.0 tss_esapi, AES-256-GCM, mTLS)
*   **Steganography Engine:** Python, FastAPI, PyMuPDF, SciPy
*   **Frontend:** Next.js 14, Tailwind CSS

---

## Quick Start

### 1. Prerequisites
- Docker & Docker Compose
- Rust (Cargo)
- Node.js 20+
- Python 3.10+

### 2. Boot the Vault
```bash
git clone https://github.com/dorconsultation/exam-vault.git
cd exam-vault
docker-compose up -d
```

### 3. Run the Secure Print Agent (Simulation Mode)
```bash
cd spa
cargo run -- --config ./config.dev.toml
```
*Visit http://localhost:3000 to access the Ops Dashboard.*

---

## Documentation
- [Architecture Deep Dive](./docs/ARCHITECTURE.md)
- [Steganography & Cyber-Physical Defense](./docs/STEGANOGRAPHY.md)
- [API Reference](./docs/API.md)

## Contributing
We welcome contributions. Whether you are a cryptographer, a Rust hardware hacker, or a Next.js engineer, check out our Contributing Guide and look for good first issue labels.

## Security
If you discover a vulnerability, please do NOT open a public issue. Read our Security Policy for responsible disclosure.

## License
This project is licensed under the MIT License - see the LICENSE file for details.
