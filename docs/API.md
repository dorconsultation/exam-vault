# DOR Exam Vault - API Reference

## Base URL
```
http://localhost:5000/api
```

## Authentication

All endpoints (except `/auth/register` and `/auth/login`) require a JWT token in the Authorization header:

```
Authorization: Bearer <token>
```

### Register User
```
POST /auth/register
```

**Request Body**:
```json
{
  "email": "admin@dor.org",
  "password": "securepassword123",
  "name": "Admin User",
  "role": "ADMIN",
  "walletAddress": "0x..."
}
```

**Response**: `201 Created`
```json
{
  "message": "User registered successfully",
  "user": {
    "id": "uuid",
    "email": "admin@dor.org",
    "name": "Admin User",
    "role": "ADMIN",
    "walletAddress": "0x...",
    "createdAt": "2026-05-15T00:00:00.000Z"
  }
}
```

### Login
```
POST /auth/login
```

**Request Body**:
```json
{
  "email": "admin@dor.org",
  "password": "securepassword123"
}
```

**Response**: `200 OK`
```json
{
  "message": "Login successful",
  "token": "eyJ...",
  "refreshToken": "eyJ...",
  "user": {
    "id": "uuid",
    "email": "admin@dor.org",
    "name": "Admin User",
    "role": "ADMIN",
    "walletAddress": "0x..."
  }
}
```

### Refresh Token
```
POST /auth/refresh
```

**Request Body**:
```json
{
  "refreshToken": "eyJ..."
}
```

**Response**: `200 OK`
```json
{
  "token": "eyJ..."
}
```

## Exams

### Create Exam
```
POST /exams
```
**Role**: ADMIN

**Request Body**:
```json
{
  "examId": "NEET-UG-2026",
  "name": "NEET UG 2026",
  "description": "National Eligibility cum Entrance Test",
  "unlockTime": "2026-06-01T09:00:00Z",
  "requiredApprovals": 3
}
```

**Response**: `201 Created`
```json
{
  "message": "Exam created successfully",
  "exam": {
    "id": "uuid",
    "examId": "NEET-UG-2026",
    "name": "NEET UG 2026",
    "status": "CREATED",
    "unlockTime": "2026-06-01T09:00:00.000Z",
    "requiredApprovals": 3,
    "approvedCount": 0,
    "isFrozen": false,
    "createdAt": "2026-05-15T00:00:00.000Z"
  }
}
```

### List Exams
```
GET /exams?status=ACTIVE&page=1&limit=20
```

**Response**: `200 OK`
```json
{
  "exams": [...],
  "pagination": {
    "page": 1,
    "limit": 20,
    "total": 50,
    "pages": 3
  }
}
```

### Get Exam
```
GET /exams/:id
```

**Response**: `200 OK`
```json
{
  "exam": {
    "id": "uuid",
    "examId": "NEET-UG-2026",
    "name": "NEET UG 2026",
    "status": "PENDING_APPROVAL",
    "ipfsHash": "Qm...",
    "paperHash": "0x...",
    "unlockTime": "2026-06-01T09:00:00.000Z",
    "requiredApprovals": 3,
    "approvedCount": 2,
    "isFrozen": false,
    "approvals": [...],
    "keyShares": [...]
  }
}
```

### Upload Paper
```
POST /exams/:id/upload
```
**Role**: ADMIN
**Content-Type**: `multipart/form-data`

**Form Data**:
- `paper`: PDF file (max 50MB)

**Response**: `200 OK`
```json
{
  "message": "Paper uploaded and encrypted successfully",
  "exam": { ... },
  "ipfsHash": "Qm...",
  "sharesDistributed": 5
}
```

### Request Approval
```
POST /exams/:id/request-approval
```
**Role**: ADMIN

**Response**: `200 OK`
```json
{
  "message": "Approval requested",
  "exam": { ... },
  "requiredApprovals": 3
}
```

### Approve Unlock
```
POST /exams/:id/approve
```
**Role**: AUTHORITY, ADMIN

**Response**: `200 OK`
```json
{
  "message": "Approval granted",
  "exam": { ... },
  "currentApprovals": 2,
  "requiredApprovals": 3,
  "isApproved": false
}
```

### Release Exam
```
POST /exams/:id/release
```

**Response**: `200 OK`
```json
{
  "message": "Exam released successfully",
  "exam": { ... },
  "ipfsHash": "Qm..."
}
```

### Freeze Exam
```
POST /exams/:id/freeze
```
**Role**: ADMIN, AUTHORITY

**Request Body**:
```json
{
  "reason": "Suspected paper leak detected"
}
```

**Response**: `200 OK`
```json
{
  "message": "Exam frozen",
  "exam": { ... }
}
```

### Unfreeze Exam
```
POST /exams/:id/unfreeze
```
**Role**: ADMIN

**Response**: `200 OK`
```json
{
  "message": "Exam unfrozen",
  "exam": { ... }
}
```

### Cancel Exam
```
POST /exams/:id/cancel
```
**Role**: ADMIN

**Request Body**:
```json
{
  "reason": "Widespread irregularities detected"
}
```

**Response**: `200 OK`
```json
{
  "message": "Exam cancelled",
  "exam": { ... }
}
```

## Audit

### Get Audit Logs
```
GET /audit/logs?examId=uuid&userId=uuid&action=EXAM_CREATED&limit=50&offset=0
```
**Role**: ADMIN, AUDITOR

**Response**: `200 OK`
```json
{
  "logs": [
    {
      "id": "uuid",
      "userId": "uuid",
      "examId": "uuid",
      "action": "EXAM_CREATED",
      "details": "Exam NEET-UG-2026 created",
      "ipAddress": "127.0.0.1",
      "userAgent": "Mozilla/5.0...",
      "timestamp": "2026-05-15T00:00:00.000Z",
      "user": { "name": "...", "email": "...", "role": "..." },
      "exam": { "examId": "...", "name": "..." }
    }
  ]
}
```

### Get Exam Audit Trail
```
GET /audit/exam/:examId
```
**Role**: ADMIN, AUDITOR

## Anomaly

### Scan for Anomalies
```
POST /anomaly/scan
```
**Role**: ADMIN, AUDITOR

**Request Body**:
```json
{
  "examId": "uuid"
}
```

**Response**: `200 OK`
```json
{
  "exam_id": "uuid",
  "total_logs_analyzed": 150,
  "anomalies_found": 2,
  "anomalies": [
    {
      "type": "UNUSUAL_TIME_ACCESS",
      "severity": "MEDIUM",
      "description": "Access at unusual hour (3:00)",
      "details": { ... },
      "confidence": 0.7
    }
  ]
}
```

### Get Alerts
```
GET /anomaly/alerts?examId=uuid&unresolved=true
```

**Response**: `200 OK`
```json
{
  "alerts": [
    {
      "id": "uuid",
      "examId": "uuid",
      "alertType": "EMERGENCY_FREEZE",
      "severity": "CRITICAL",
      "description": "Exam frozen: Suspected leak",
      "isResolved": false,
      "createdAt": "2026-05-15T00:00:00.000Z"
    }
  ]
}
```

### Resolve Alert
```
POST /anomaly/alerts/:id/resolve
```
**Role**: ADMIN

## Forensics

### Verify Leaked Paper
```
POST /forensics/verify
```
**Role**: ADMIN, AUDITOR

**Request Body**:
```json
{
  "qrCodeData": "{\"v\":1,\"e\":\"NEET-UG-2026\",\"c\":\"CTR-001\",\"t\":\"...\",\"h\":\"...\",\"d\":\"...\"}",
  "paperContent": "optional raw paper content for hash verification"
}
```

**Response**: `200 OK`
```json
{
  "verified": true,
  "exam": {
    "examId": "NEET-UG-2026",
    "name": "NEET UG 2026",
    "status": "RELEASED"
  },
  "printLog": {
    "centerId": "CTR-001",
    "centerName": "Delhi Center 1",
    "printedAt": "2026-06-01T08:00:00.000Z",
    "deviceFingerprint": "sha256hash..."
  },
  "hashMatch": true
}
```

### Trace Chain of Custody
```
GET /forensics/chain/:printHash
```

**Response**: `200 OK`
```json
{
  "chainOfCustody": {
    "exam": {
      "examId": "NEET-UG-2026",
      "name": "NEET UG 2026",
      "status": "RELEASED"
    },
    "center": {
      "id": "CTR-001",
      "name": "Delhi Center 1"
    },
    "printHash": "...",
    "qrCodeData": "...",
    "deviceFingerprint": "...",
    "printedAt": "2026-06-01T08:00:00.000Z",
    "printedBy": "operator@dor.org"
  }
}
```

## Error Responses

All errors follow this format:

```json
{
  "error": "Error message"
}
```

Common HTTP status codes:
- `400`: Bad Request (invalid input)
- `401`: Unauthorized (missing/invalid token)
- `403`: Forbidden (insufficient permissions)
- `404`: Not Found
- `409`: Conflict (duplicate resource)
- `429`: Too Many Requests (rate limited)
- `500`: Internal Server Error
