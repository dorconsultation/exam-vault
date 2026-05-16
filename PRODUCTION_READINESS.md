# Phase 2: Production Readiness & Physical Threat Gap Analysis

**Date:** May 15, 2026
**Subject:** Transitioning from MVP to Cyber-Physical Production
**Author:** Senior CTO

To transition the DOR Exam Vault from a digital prototype to a production-ready cyber-physical system handling millions of paper exams, we must address the "Unknown Unknowns." Below is the gap analysis identifying what is missing for a V2 launch.

---

## 1. Endpoint Security & The Printing Hardware Gap

The most critical missing infrastructure is the secure execution environment at the print centers.

*   **Missing Component: Secure Print Agent (SPA)**
    *   **Current:** Nothing exists to handle printing.
    *   **Required:** A Rust or C++ daemon deployed to isolated print hardware. It must:
        *   Authenticate to the vault via Mutual TLS (mTLS).
        *   Receive the *encrypted* PDF and the re-assembled AES session key.
        *   Decrypt the PDF strictly in volatile memory (RAM).
        *   Communicate directly with the printer via raw PCL/PostScript, intentionally bypassing the Windows/Linux print spooler to prevent local disk caching.
*   **Missing Component: Hardware Attestation**
    *   **Required:** TPM (Trusted Platform Module) integration. The Vault backend must verify the cryptographic health and identity of the printing machine before transmitting the exam.

## 2. Physical Chain of Custody & Advanced Forensics

A visible QR code can be ripped off. We need forensic capabilities that survive partial photography and physical damage.

*   **Missing Component: Dynamic Rasterization Engine**
    *   **Required:** Instead of serving a static PDF, the backend (or the Secure Print Agent) must modify the document on the fly for *each individual student*.
*   **Missing Component: Invisible Steganography**
    *   **Required:** Integration of machine-tracking dots (MIC), slight glyph variations (kerning anomalies), or low-frequency background patterns that encode the `printHash`, `centerId`, and timestamp invisibly across the entire page.

## 3. Observability & DevOps

A zero-trust system requires total visibility.

*   **Missing Component: Centralized APM & Telemetry**
    *   **Current:** Basic Winston/console logging.
    *   **Required:** Datadog or ELK stack integration. We need distributed tracing (OpenTelemetry) from the moment an Authority signs an EIP-712 payload to the exact millisecond the Secure Print Agent reports the paper has cleared the printer tray.
*   **Missing Component: CI/CD Pipeline**
    *   **Required:** Automated SAST (Static Application Security Testing) for the Node.js code, Slither/MythX for the Solidity contracts, and automated deployment pipelines via GitHub Actions or GitLab CI.

## 4. Disaster Recovery & High Availability (HA)

Exams are time-critical. If the system goes down on exam morning, it is a national crisis.

*   **Missing Component: Database HA & Failover**
    *   **Required:** PostgreSQL must be configured for Multi-AZ deployments with synchronous replication.
*   **Missing Component: IPFS Redundancy**
    *   **Current:** Single IPFS upload point.
    *   **Required:** A decentralized pinning cluster (e.g., integrating Pinata or a private IPFS Swarm) to ensure the encrypted paper is always available to the print centers, even if a core node falls offline.
*   **Missing Component: Smart Contract Upgradeability**
    *   **Current:** `ExamVault.sol` is immutable.
    *   **Required:** While immutability is good for trust, a critical bug would require a painful migration. We must evaluate migrating to a UUPS (Universal Upgradeable Proxy Standard) with a strict DAO time-lock.

## 5. Load Testing & Scaling

*   **Missing Component: Burst Traffic Handling**
    *   **Scenario:** 10,000 print centers request the 50MB decrypted exam payload within the same 5-minute unlock window.
    *   **Required:** CDN integration with edge-decryption capabilities, or horizontal autoscaling for the Node.js API to handle massive simultaneous decryption/reconstruction overhead.
