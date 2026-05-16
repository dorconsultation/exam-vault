# Phase 3: Strategic Roadmap (V2 Production)

**Date:** May 15, 2026
**Subject:** Epics and Tasks for DOR Exam Vault V2
**Author:** Senior CTO

This roadmap outlines the prioritized backlog of work required to elevate the DOR Exam Vault to a production-ready, cyber-physical enterprise system. 

---

## Epic 1: The "Digital-to-Physical" Secure Endpoint
*Goal: Prevent exam leakage at the physical printing location.*

*   **Task 1.1: Develop the Secure Print Agent (SPA)**
    *   *Spec:* Build a lightweight Rust daemon to run on print center machines. It must accept encrypted payloads, decrypt strictly in RAM, and bypass OS print spoolers using direct hardware APIs (e.g., raw PCL injection).
*   **Task 1.2: Implement Mutual TLS (mTLS) & Device Attestation**
    *   *Spec:* Configure the Node.js API to require client certificates from the SPA. Integrate TPM (Trusted Platform Module) checks to ensure the SPA is running on authorized, untampered hardware.
*   **Task 1.3: Build the `PrintController` API**
    *   *Spec:* Extend the existing Node backend to handle SPA authentication, telemetry reporting, and streaming the encrypted IPFS payload.

## Epic 2: Advanced Forensic Watermarking
*Goal: Ensure any leaked photograph of an exam can be traced to the exact printer and time.*

*   **Task 2.1: Dynamic PDF Rasterization Engine**
    *   *Spec:* Implement a service (likely in Python or C++) that intercepts the decrypted PDF buffer and manipulates it per-print.
*   **Task 2.2: Invisible Steganography Injection**
    *   *Spec:* Research and implement algorithms to embed the `printHash` and `centerId` using font kerning manipulation or Machine Identification Code (MIC) yellow dots across the document.
*   **Task 2.3: Upgrade ML Engine for Leak Detection**
    *   *Spec:* Train a computer vision model in the FastAPI ML engine capable of scanning a leaked photo (e.g., from Telegram/WhatsApp) and extracting the steganographic payload to identify the source.

## Epic 3: Enterprise Observability & DevOps
*Goal: Achieve zero-blind-spots monitoring and automated deployments.*

*   **Task 3.1: OpenTelemetry Integration**
    *   *Spec:* Instrument the Next.js frontend, Node.js API, Python ML engine, and the new Rust SPA with OpenTelemetry. Pipe traces to a centralized dashboard (Datadog/Grafana).
*   **Task 3.2: Implement CI/CD & Security Scanning**
    *   *Spec:* Set up GitHub Actions. Block PRs that fail unit tests, Slither (Solidity), or SonarQube (Node/Python).
*   **Task 3.3: Blockchain Reconciliation Robustness**
    *   *Spec:* Refactor `ReconciliationService` to use event listeners (via ethers.js) and a reliable dead-letter queue (e.g., RabbitMQ/Redis) to handle transient blockchain RPC failures.

## Epic 4: High Availability Infrastructure
*Goal: Survive regional outages and massive traffic spikes.*

*   **Task 4.1: Database & IPFS Redundancy**
    *   *Spec:* Migrate local PostgreSQL to a managed Multi-AZ setup. Deploy a private IPFS pinning cluster.
*   **Task 4.2: Load Testing & Autoscaling**
    *   *Spec:* Use `k6` or `Artillery` to simulate 10,000 concurrent print centers requesting the exam at `unlockTime`. Configure Kubernetes HPA (Horizontal Pod Autoscaling) based on CPU/Memory metrics.

---

### Definition of Done (DoD) for V2:
1. All code is peer-reviewed and passes automated CI/CD pipelines (SAST/DAST).
2. The Secure Print Agent successfully prints a dummy exam without writing the PDF to the local disk.
3. A smartphone photo of the printed dummy exam successfully yields the `centerId` when fed back into the ML engine.
4. The system successfully handles a load test of 5,000 concurrent print requests without crashing.
5. All critical architecture paths are instrumented and visible in a centralized tracing dashboard.
