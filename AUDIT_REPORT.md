# Phase 1: Comprehensive Code & Architecture Audit Report

**Date:** May 15, 2026
**Subject:** DOR Exam Vault - MVP Cyber-Physical Audit
**Auditor:** Senior CTO

## Executive Summary
The MVP ("Version 1") establishes a solid foundation for a digital vault using OpenZeppelin Access Control, EIP-712 signatures, AES-256-GCM encryption, and Shamir Secret Sharing. However, as an enterprise system dealing with a **Cyber-Physical** lifecycle (printing to physical paper), the MVP has severe gaps in the "Digital-to-Physical" handoff. The current architecture secures the PDF in the cloud but leaves the physical printing process entirely unmodeled and unprotected.

---

## 1. Cyber-Physical Security Review (The Printing Gap)

**Current State:**
- The `crypto.ts` utility has a `generateQRData` function that creates a JSON string containing `examId`, `centerId`, `timestamp`, `printHash`, and `deviceFingerprint`.
- The `Prisma.schema` has a `PrintLog` model.
- **CRITICAL FLAW:** There is no `PrintController` or secure endpoint handling the actual distribution to print centers. There is no mechanism described for how the decrypted PDF is rendered onto physical paper securely.
- **Vulnerability:** If the decrypted PDF is sent to a standard print spooler, it can be cached, intercepted, or reprinted locally without the vault's knowledge.

**Recommendations:**
- **Zero-Trust Print Agents:** We must develop a secure hardware/software agent that runs on the print device. It must fetch the encrypted PDF, reconstruct the Shamir secret *in memory*, rasterize the PDF, inject the forensic QR code/watermarks, send the job directly to the print hardware bypassing the OS spooler, and then purge memory.
- **Individualized Steganography:** A static QR code is insufficient. If a student photographs a page, the QR code might be cut off. We need to implement micro-watermarking (e.g., modifying pixel spaces, yellow dot tracking, or font kerning) unique to every single printed instance.

## 2. Cryptography & Blockchain Audit

**Current State:**
- `ExamVault.sol` implements M-of-N threshold approvals and time-locks efficiently.
- `crypto.ts` implements AES-256-GCM and Shamir Secret Sharing.
- The `ExamController.uploadPaper` endpoint hashes the Shamir shares and stores only the hashes in the database, assuming "out-of-band" delivery to authorities.

**Findings:**
- **Shamir Implementation (Good):** Not storing the actual key shares in the database is a strong pattern.
- **EIP-712 Signatures:** The smart contract correctly implements EIP-712 for off-chain signing, allowing authorities to use hardware wallets (e.g., Ledger/Trezor) without needing to hold gas tokens.
- **Missing Ephemeral Key Rotation:** If an authority is compromised before the `unlockTime`, there is no mechanism to rotate the encrypted payload or the threshold keys.
- **Reconciliation Race Conditions:** `ReconciliationService` assumes the DB follows the blockchain state, but if the blockchain transaction fails after the IPFS upload succeeds, the system is in an inconsistent state.

## 3. Machine Learning & Anomaly Detection

**Current State:**
- `anomaly_detector.py` uses an Isolation Forest and rule-based fallbacks based on simple audit log metrics (time of day, failed attempts).

**Findings:**
- **Insufficient Feature Engineering:** The ML model only looks at API access patterns. In a cyber-physical system, the ML should be analyzing *print telemetry* (e.g., "Why is Print Center A printing 50% slower than historical averages?" or "Why did the print agent lose network connection mid-job?").
- **No Physical Threat Models:** The isolation forest cannot detect paper leaks.

## Conclusion of Phase 1
The digital cryptography is sound, but the system ends abruptly at the API boundary. The next phase of development must focus heavily on securing the physical endpoint (printers) and ensuring individual, trackable accountability for every sheet of paper generated.
