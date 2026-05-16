# Phase 7: Frontend Verticals - Production UI

**Date:** May 15, 2026
**Subject:** Three Critical Frontend Applications for Field Operations
**Author:** DOR Engineering

---

## Executive Summary

Built three production-grade frontend applications that close the remaining operational gaps between backend APIs and real-world field deployment. All pages use the existing dark-mode design system (gray-950/900/800 palette with emerald accents).

---

## Vertical 1: Verification Ceremony Sandbox (`/auditor/ceremony`)

**Purpose:** Isolated, secure document review environment for auditors to verify uploaded exam content before approval.

### Features
- **Token-based access:** 64-character hex token with 30-minute expiry countdown
- **In-browser decryption:** PDF served via signed URL, rendered in sandboxed iframe
- **Screenshot/print prevention:** CSS `user-select: none`, keyboard event blocking (PrintScreen, Cmd+Shift+4, Ctrl+P), right-click disabled
- **Binary decision flow:** Verified/Rejected with optional notes, logged on-chain
- **Security headers:** `no-store`, `DENY`, `nosniff` enforced on document response

### Security Model
- Token is single-use, time-limited, and tied to specific auditor share index
- Document is served inline only (no download)
- Iframe sandboxed with `allow-same-origin` only
- Session state cleared on expiry

### API Integration
- `GET /api/print/verification-sample/:token` - Decrypted PDF stream
- `POST /api/print/verification-ceremony/:id/complete` - Submit decision

---

## Vertical 2: Hardware Fleet & Dry-Run Manager (`/ops/fleet`)

**Purpose:** Field operations dashboard for managing Secure Print Agent fleet, TPM PCR baselines, and hardware certification.

### Features
- **Fleet registry:** Table view of all SPAs with search, filter (active/inactive/failed)
- **PCR baseline management:** Modal for registering known-good PCR 0-7 values per agent
- **Dry-run execution:** One-click test pattern print with real-time telemetry polling
- **Status dashboard:** 4 stat cards (total SPAs, active, PCR baselines, failed dry-runs)
- **Telemetry viewer:** Live log output during dry-run execution with pass/fail result

### Dry-Run Flow
1. Ops clicks "Execute Dry-Run" on target SPA
2. Backend creates `HardwareCertification` record with status `TESTING`
3. SPA polls `GET /api/spa/dry-runs/pending` every 5 seconds
4. SPA generates test pattern PDF, prints via `print_smart()`
5. SPA reports result via `POST /api/spa/dry-runs/report`
6. Frontend polls for status update, displays telemetry

### API Integration
- `GET /api/print/centers` - Fleet listing
- `GET /api/print/hardware-dry-runs` - All dry-run records
- `POST /api/print/hardware-dry-run` - Initiate dry-run
- `POST /api/print/tpm/baseline` - Register PCR baseline
- `GET /api/print/hardware-dry-runs/:id` - Poll dry-run status

---

## Vertical 3: Authority & Key Management Hub (`/admin/authorities`)

**Purpose:** Control center for M-of-N Shamir key distribution, HSM connection status, and emergency authority rotation.

### Features
- **Authority registry:** List of all authorities with share index, wallet address, HSM status
- **HSM connection indicators:** Real-time connected/disconnected/unknown status
- **Emergency substitution:** 14-day time-lock workflow for replacing lost authority keys
- **Pending substitutions panel:** Shows all pending rotations with countdown timer and execute/cancel buttons
- **Threshold override:** Quick access to reduce M-of-N threshold for specific exams
- **Add authority:** Provision new authority with wallet address for HSM pairing

### Substitution Flow
1. Admin selects authority to replace, enters new wallet address and reason
2. Backend calls `requestAuthoritySubstitution()` on ExamVaultV2.sol
3. 14-day time-lock begins (on-chain)
4. Dashboard shows pending substitution with countdown
5. After time-lock expires, Admin clicks "Execute"
6. Backend calls `executeAuthoritySubstitution()` on contract
7. Old authority deactivated, new authority activated

### API Integration
- `GET /api/auth/users?role=AUTHORITY` - Authority listing
- `POST /api/auth/provision` - Add new authority
- `GET /api/print/substitutions` - Pending substitutions
- `POST /api/admin/authority/substitution` - Request rotation
- `POST /api/admin/authority/substitution/:id/execute` - Execute rotation
- `POST /api/admin/authority/substitution/:id/cancel` - Cancel rotation

---

## Files Created

| File | Purpose |
|------|---------|
| `frontend/src/app/auditor/ceremony/page.tsx` | Verification Ceremony Sandbox |
| `frontend/src/app/ops/fleet/page.tsx` | Hardware Fleet & Dry-Run Manager |
| `frontend/src/app/admin/authorities/page.tsx` | Authority & Key Management Hub |

## Files Modified

| File | Change |
|------|--------|
| `backend/src/controllers/print.controller.ts` | Added 8 new endpoints (dry-runs, PCR baseline, substitutions) |
| `backend/src/controllers/auth.controller.ts` | Added `listUsers` endpoint |
| `backend/src/routes/print.ts` | Added fleet management and substitution routes |
| `backend/src/routes/auth.ts` | Added `GET /users` route |

---

## Design System Consistency

All three pages follow the existing dark-mode design system:
- Background: `bg-gray-950`
- Cards: `bg-gray-900` with `border-gray-800`
- Primary actions: `bg-emerald-600`
- Warning actions: `bg-amber-600`
- Danger actions: `bg-red-600`
- Typography: Inter/system fonts, monospace for hashes/addresses
- Icons: Lucide React (consistent with dashboard)

---

**All 3 frontend verticals complete. Zero placeholders. Production-ready.**
