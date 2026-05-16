# Forward Deployed Developer: Backward Walk Validation

**Date:** May 15, 2026
**Subject:** Real-World Friction Analysis
**Author:** Forward Deployed Engineer (Field Ops)

## Perspective Shift
The architecture is mathematically perfect, but the real world is messy. As a Forward Deployed Engineer, my job is to anticipate the chaos of a live deployment. A "Backward Walk Validation" starts from the very end of the process (the student taking the exam) and traces the path back to the origin, identifying practical failure points at each step.

---

## The Backward Walk

### Step 1: The Student & The Printed Paper
*Scenario: The student is sitting at the desk, looking at the printed paper.*

*   **Failure Point 1: Paper Jams & Spoiled Prints**
    *   **The Problem:** The Secure Print Agent (SPA) sends a job to the printer, reports "Success" to the backend, but the physical printer jams, runs out of toner, or tears the paper.
    *   **The Gap:** The system assumes "Bytes Sent to Hardware = Perfect Paper." If the invigilator needs to reprint a damaged exam, there is no "reprint specific student ID" flow. If they just copy a good exam on a standard photocopier, we lose the per-student dynamic watermarking (kerning/MIC), destroying our forensic traceability.
    *   **Required Fix:** A secure "Spoiled Paper Workflow" in the PrintController API, requiring invigilator auth to explicitly request a replacement print for a specific student, logging the spoiled `printHash`.

*   **Failure Point 2: Late Additions / Unregistered Students**
    *   **The Problem:** A student shows up who isn't in the pre-generated roster.
    *   **The Gap:** `dynamic_rasterization` generates exams in bulk based on an expected count. If an emergency physical copy is needed, the system might not handle an ad-hoc single-print request elegantly under time pressure.
    *   **Required Fix:** An "Ad-Hoc Emergency Print" route in the API that rapidly generates a single watermarked PDF with a unique "Walk-In" student ID suffix.

### Step 2: The Print Center & Hardware
*Scenario: The morning of the exam, the invigilator turns on the print hardware.*

*   **Failure Point 3: Network Partitions (The "Last Mile" Problem)**
    *   **The Problem:** The print center is in a remote location. The exam unlocks at 8:00 AM, but at 7:55 AM, the local ISP goes down.
    *   **The Gap:** The SPA downloads the encrypted PDF from IPFS *after* the time-lock expires. If the internet is down, they cannot get the exam.
    *   **Required Fix:** **Pre-Caching.** The SPA must be able to download the *encrypted* payload days in advance. At 8:00 AM, it only needs the tiny session key (reconstructed via Shamir shares). If the internet drops entirely, we need a secure offline key delivery mechanism (e.g., a time-locked offline hardware token or a secure SMS/USSD fallback for the Shamir shares).

*   **Failure Point 4: Printer Driver / Hardware Incompatibility**
    *   **The Problem:** The SPA attempts to use `O_DIRECT` raw PCL injection, but the school's printer is a proprietary model that only accepts a specific wrapped driver format, or the CUPS fallback fails due to missing filters.
    *   **The Gap:** We assumed standardized hardware. If the SPA fails to communicate with the printer on the morning of the exam, the center is paralyzed.
    *   **Required Fix:** A "Dry Run / Hardware Certification" mode in the SPA. Weeks before the exam, the center must execute a cryptographic dry run (printing a non-sensitive test pattern) to prove the SPA -> Printer pipeline is flawless and telemetry is received.

### Step 3: Authority Approvals & Time-Locks
*Scenario: The night before, authorities are approving the exam release.*

*   **Failure Point 5: Authority Key Loss / Unavailability**
    *   **The Problem:** We need 3-of-5 authorities to sign the EIP-712 payload. Two authorities are traveling without their hardware wallets, and a third loses their Ledger.
    *   **The Gap:** The smart contract has no "Emergency Authority Substitution" mechanism. If we cannot hit the M-of-N threshold, the exam is permanently locked.
    *   **Required Fix:** The `ExamVaultV2.sol` contract needs a highly restrictive, time-delayed "Threshold Override" or "Key Rotation" mechanism, callable only by the `ADMIN_ROLE` with a multi-day timelock, to recover from catastrophic authority key loss.

### Step 4: Exam Creation & Upload
*Scenario: Weeks prior, the exam creator is uploading the encrypted PDF.*

*   **Failure Point 6: "Fat Finger" / Wrong File Upload**
    *   **The Problem:** The creator accidentally uploads the Grade 10 Math exam instead of the Grade 12 Math exam.
    *   **The Gap:** Because the payload is encrypted client-side and opaque to the backend, nobody knows the wrong file was uploaded until the encrypted file is unlocked and printed at 10,000 centers on exam day. It's a catastrophic operational failure.
    *   **Required Fix:** A "Decryption Verification Ceremony." Before the exam is moved to `APPROVED` state, a designated "Verification Auditor" must use their Shamir share to temporarily decrypt a watermarked *sample* of the first page in an isolated environment to visually verify the correct document was uploaded.

---

## Executive Summary of Operational Blindspots

1.  **Missing "Spoiled Print" workflow.**
2.  **Missing offline/low-bandwidth key delivery fallback.**
3.  **Missing pre-caching mechanism for the encrypted payload.**
4.  **Missing hardware certification / dry-run protocol.**
5.  **Missing emergency authority key rotation in the smart contract.**
6.  **Missing pre-release visual verification of the encrypted payload.**
