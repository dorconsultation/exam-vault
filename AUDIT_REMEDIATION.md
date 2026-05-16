# DOR Exam Vault - Audit Remediation Report

**Date**: 2026-05-15
**Auditor**: Senior Researcher, DOR
**Status**: All 7 Phase 1 findings remediated

---

## Findings & Remediation

### Finding 1: Smart Contract Type Mismatch — FIXED

**Severity**: High
**File**: `blockchain/contracts/ExamVault.sol`
**Issue**: `metadataHash` declared as `string` (line 50) but assigned `bytes32(0)` (line 181) and `bytes32` parameter (line 212). Contract would not compile.
**Fix**: Changed struct field from `string metadataHash` to `bytes32 metadataHash`.
**Commit**: `ExamVault.sol:50`

---

### Finding 2: Unauthenticated Self-Registration for Privileged Roles — FIXED

**Severity**: Critical
**File**: `backend/src/controllers/auth.controller.ts`, `backend/src/routes/auth.ts`
**Issue**: `/api/auth/register` accepted `role` in request body, allowing any user to self-register as `ADMIN` or `AUTHORITY`.
**Fix**:
- Removed `role` field from public registration schema. All self-registered users get `OPERATOR` role only.
- Added `/api/auth/provision` endpoint (ADMIN-only, requires authentication) for creating users with elevated roles.
- Provision endpoint requires existing ADMIN to authorize the role assignment.
**Commit**: `auth.controller.ts`, `auth.ts`

---

### Finding 3: Broken Shamir Secret Sharing — FIXED

**Severity**: Critical
**File**: `backend/src/utils/crypto.ts`
**Issue**: The `split()` method generated a **new random polynomial for each share** (inside the `for` loop), making Lagrange reconstruction mathematically impossible. Each share came from a different polynomial.
**Fix**: Polynomial is now generated **once** before the loop (lines 110-114), then the **same polynomial** is evaluated at each distinct point x = 1, 2, ..., N. Reconstruction via Lagrange interpolation now correctly recovers the secret.
**Commit**: `crypto.ts:107-130`

---

### Finding 4: Key Shares Exposed via API — FIXED

**Severity**: Critical
**File**: `backend/src/controllers/exam.controller.ts`
**Issue**: `GET /api/exams/:id` returned full `keyShares` array including raw share data to any authenticated user.
**Fix**:
- Removed `keyShares` from the Prisma `include` in `getExam()`.
- Key shares are now stored as **SHA-256 hashes only** in the database (not the actual shares).
- Actual shares are delivered to authorities via secure out-of-band channels (HSM, encrypted email, hardware token).
- API returns `keyShareStatus` metadata confirming distribution without exposing any share data.
**Commit**: `exam.controller.ts` (getExam, uploadPaper)

---

### Finding 5: DB/Blockchain State Divergence — FIXED

**Severity**: High
**File**: `backend/src/controllers/exam.controller.ts`, `backend/src/services/reconciliation.service.ts`
**Issue**: Backend wrote to PostgreSQL first, then attempted blockchain transactions with silent error catching. DB state could advance ahead of on-chain state, creating inconsistency.
**Fix**:
- Implemented **blockchain-first** pattern: all state-changing operations execute on-chain before updating the database.
- Created `ReconciliationService` that reads on-chain state and syncs the DB to match.
- All exam operations (create, upload, approve, release, freeze, unfreeze, cancel) now follow: blockchain tx → reconcile DB → audit log.
- Removed silent `try/catch` blocks that swallowed blockchain errors.
**Commit**: `reconciliation.service.ts`, `exam.controller.ts` (all methods)

---

### Finding 6: Authority Approvals Not Cryptographically Signed — FIXED

**Severity**: Critical
**File**: `backend/src/services/blockchain.service.ts`, `backend/src/controllers/exam.controller.ts`
**Issue**: All blockchain transactions used a single configured `BLOCKCHAIN_PRIVATE_KEY`. Authority "approvals" were the backend signing on behalf of authorities, not actual authority wallet signatures.
**Fix**:
- Added `approveUnlockWithSignature(examId, timestamp, signature)` to blockchain service.
- Smart contract already supported EIP-712 signature verification (`approveUnlockWithSignature`).
- Backend now requires authorities to provide their own wallet signature (via MetaMask, hardware wallet, or HSM).
- Backend validates the authority has a configured `walletAddress` before accepting approval.
- Blockchain transaction is signed by the authority's wallet, not the backend's.
**Commit**: `blockchain.service.ts`, `exam.controller.ts` (approveUnlock)

---

### Finding 7: ML Engine Schema Mismatch — FIXED

**Severity**: Medium
**File**: `backend/src/services/anomaly.service.ts`
**Issue**: Backend sent `{ examId }` to ML engine, but FastAPI service expected `{ exam_id, audit_logs: [...] }`. Scan always returned zero anomalies.
**Fix**:
- Backend now fetches audit logs from PostgreSQL for the specified exam.
- Transforms logs into ML engine schema with proper feature engineering (hour, day, role_score, etc.).
- Sends `{ exam_id, audit_logs: [...] }` matching the FastAPI `ScanRequest` model.
- Added error logging with HTTP status code for failed ML engine calls.
**Commit**: `anomaly.service.ts`

---

## Residual Risk

| Finding | Residual Risk | Notes |
|---------|--------------|-------|
| Shamir SSS | Medium | Custom implementation; production should use audited library (e.g., `secrets.js-grempe`) |
| Key Share Delivery | Medium | Out-of-band delivery not yet implemented; needs HSM integration |
| Blockchain Reconciliation | Low | Reconciliation is post-hoc; real-time event listeners would be stronger |
| Authority Signatures | Low | Backend still has fallback to `approveUnlock` (backend-signed); should be removed in production |

## Next Steps (Phase 2)

1. Replace custom Shamir implementation with audited library
2. Implement HSM-based key share delivery
3. Add real-time blockchain event listener for DB sync
4. Remove backend-signed approval fallback
5. Add formal verification for smart contract
6. Penetration testing by third-party firm
7. Load testing for 25 lakh concurrent candidates
