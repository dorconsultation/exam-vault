# DOR Exam Vault - Architecture Documentation

## System Overview

The DOR Exam Vault is a zero-trust, blockchain-based examination integrity system designed to prevent paper leaks, ensure transparent scoring, and restore trust in national examinations.

## Architecture Principles

1. **Zero Trust**: No component trusts another by default. Every access is verified.
2. **Defense in Depth**: Multiple layers of security protect the question papers.
3. **Immutability**: All critical actions are recorded on blockchain and cannot be altered.
4. **Threshold Control**: No single person can compromise the system.
5. **Transparency**: All stakeholders can verify the integrity of the process.

## Component Architecture

### 1. Frontend Layer (Next.js 14)

**Purpose**: User interface for exam administrators, authorities, and auditors.

**Components**:
- Dashboard: Overview of all exams, stats, and security status
- Exam Management: Create, upload, approve, and release exams
- Audit Viewer: Immutable audit trail browser
- Anomaly Alerts: Real-time security alert display
- Forensics Tool: Verify leaked papers and trace source

**Security**:
- JWT-based authentication
- Role-based access control (RBAC)
- HTTPS-only communication
- Input validation and sanitization

### 2. Backend API Layer (Node.js + TypeScript)

**Purpose**: Business logic, data processing, and orchestration.

**Services**:
- **Auth Service**: User registration, login, JWT management
- **Exam Service**: Exam CRUD, paper upload, approval workflow
- **Blockchain Service**: Smart contract interaction
- **IPFS Service**: Encrypted paper storage
- **Audit Service**: Immutable logging
- **Anomaly Service**: ML engine integration

**Security**:
- Rate limiting (100 req/15min general, 5 req/15min auth)
- Helmet.js security headers
- CORS configuration
- Input validation with Zod
- Password hashing with bcrypt (12 rounds)

### 3. Database Layer (PostgreSQL)

**Schema**:
- `users`: Authentication and role management
- `exams`: Exam metadata and status
- `key_shares`: Shamir secret shares for each authority
- `approvals`: Multi-sig approval records
- `audit_logs`: Immutable action log
- `anomaly_alerts`: ML-detected anomalies
- `print_logs`: Forensic watermark records
- `system_config`: Configurable parameters

**Security**:
- Encrypted connections (SSL/TLS)
- Row-level security policies
- Audit logging on all mutations
- Regular backups

### 4. Blockchain Layer (Polygon PoS)

**Smart Contract**: `ExamVault.sol`

**Functions**:
- `createExam()`: Register exam on-chain
- `uploadPaper()`: Record paper hash
- `approveUnlock()`: Authority approval
- `releaseExam()`: Time-lock release
- `freezeExam()`: Emergency freeze
- `cancelExam()`: Exam cancellation

**Security**:
- OpenZeppelin AccessControl for RBAC
- EIP-712 for signature verification
- EnumerableSet for efficient lookups
- Custom errors for gas efficiency
- Events for off-chain monitoring

### 5. Storage Layer (IPFS)

**Purpose**: Decentralized storage of encrypted question papers.

**Flow**:
1. Paper encrypted with AES-256-GCM
2. Encrypted blob uploaded to IPFS
3. IPFS CID recorded on blockchain
4. Multiple pinning providers for redundancy

**Security**:
- Only encrypted content on IPFS
- Decryption keys split via Shamir
- No plaintext ever stored

### 6. ML Engine (Python + FastAPI)

**Purpose**: Real-time anomaly detection.

**Model**: Isolation Forest (unsupervised)

**Features**:
- Hour of day analysis
- Action frequency monitoring
- Failed attempt tracking
- Geographic variance detection
- User behavior profiling

**Integration**:
- REST API for scan requests
- Async alert generation
- Model retraining pipeline

## Data Flow

### Paper Upload Flow

```
Admin uploads PDF
    │
    ▼
Backend receives file
    │
    ▼
AES-256-GCM encryption
    │
    ▼
RSA-4096 key wrapping
    │
    ▼
Shamir Secret Sharing (M-of-N)
    │
    ├──► Key shares → Database (encrypted)
    │
    ▼
IPFS upload (encrypted blob)
    │
    ├──► IPFS CID → Database
    │
    ▼
SHA-256 hash calculation
    │
    ├──► Hash → Blockchain
    │
    ▼
Audit log entry
```

### Approval Flow

```
Admin requests approval
    │
    ▼
Smart contract state → PendingApproval
    │
    ▼
Authorities receive notification
    │
    ▼
Each authority approves (on-chain)
    │
    ▼
Count reaches threshold (M-of-N)
    │
    ▼
Smart contract state → Approved
    │
    ▼
Wait for time-lock expiry
    │
    ▼
Exam released
```

### Emergency Freeze Flow

```
Anomaly detected (ML or manual)
    │
    ▼
Alert generated
    │
    ▼
Authority triggers freeze
    │
    ├──► Smart contract: freezeExam()
    ├──► Database: status → FROZEN
    │
    ▼
All operations blocked
    │
    ├──► New uploads blocked
    ├──► Approvals blocked
    ├──► Releases blocked
    │
    ▼
Investigation initiated
    │
    ▼
If cleared → unfreezeExam()
    If compromised → cancelExam()
```

## Scaling Strategy

### Horizontal Scaling

- **Backend**: Stateless API servers behind load balancer
- **Database**: Read replicas for query distribution
- **Redis**: Session and cache distribution
- **IPFS**: Multiple pinning providers globally

### Vertical Scaling

- **Database**: Connection pooling, query optimization
- **Blockchain**: Layer 2 (Polygon) for low gas costs
- **ML Engine**: Batch processing, model optimization

### Capacity Planning

| Metric | Target | Current Design |
|--------|--------|----------------|
| Concurrent users | 25 lakh | Load-balanced API + CDN |
| Paper size | 50MB max | Chunked IPFS upload |
| Approval latency | < 15s | Polygon block time ~2s |
| Audit log retention | 7 years | Compressed archival |
| ML scan time | < 5s | Pre-computed features |

## Disaster Recovery

### Backup Strategy
- Database: Daily full backup + continuous WAL archiving
- IPFS: Multiple pinning providers (Pinata + Infura)
- Blockchain: Inherent redundancy (distributed ledger)
- Config: Version-controlled in Git

### Recovery Procedures
1. **Database failure**: Restore from latest backup + WAL replay
2. **Blockchain failure**: Re-deploy contract, migrate state
3. **IPFS failure**: Re-pin from backup, update CID references
4. **Full system failure**: Docker compose rebuild from scratch

## Security Audit Checklist

- [ ] Smart contract audited by independent firm
- [ ] Penetration testing completed
- [ ] Dependency vulnerability scan passed
- [ ] Rate limiting configured
- [ ] TLS 1.3 enforced
- [ ] HSM for key management
- [ ] Incident response plan documented
- [ ] Bug bounty program active
