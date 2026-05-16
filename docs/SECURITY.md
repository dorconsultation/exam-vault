# DOR Exam Vault - Security Analysis

## Threat Model

### Assets to Protect
1. **Question Papers**: Must remain confidential until exam time
2. **Encryption Keys**: Must require M-of-N threshold to reconstruct
3. **Audit Trail**: Must be immutable and tamper-evident
4. **User Credentials**: Must be protected against breach
5. **System Availability**: Must resist DDoS and denial-of-service

### Threat Actors

| Actor | Capability | Motivation | Likelihood |
|-------|-----------|------------|------------|
| Rogue Insider | Database access, admin credentials | Financial gain | High |
| External Hacker | Network attacks, exploits | Financial/reputation | Medium |
| Organized Crime | Social engineering, bribery | Financial gain | High |
| State Actor | Advanced persistent threats | Political | Low |
| Disgruntled Employee | Physical access, credentials | Revenge | Medium |

## Attack Vectors & Mitigations

### 1. Strong Room Breach (NEET 2024)

**Attack**: Physical access to paper storage, photographing papers
**Mitigation**:
- No physical papers exist in the system
- All content encrypted with AES-256-GCM
- Encrypted blobs stored on IPFS (distributed, not centralized)
- Even if IPFS node compromised, content is encrypted

### 2. Insider Collusion (NEET 2026)

**Attack**: Single insider or small group leaks paper
**Mitigation**:
- Shamir Secret Sharing requires M-of-N authorities
- No single person holds complete decryption key
- All approvals recorded on blockchain (immutable)
- Audit trail captures every action with timestamp and actor

### 3. Network Interception

**Attack**: Man-in-the-middle during paper transmission
**Mitigation**:
- TLS 1.3 for all API communication
- End-to-end encryption (paper encrypted before leaving authoring system)
- Certificate pinning for critical endpoints
- HMAC verification for data integrity

### 4. Smart Contract Exploit

**Attack**: Reentrancy, overflow, access control bypass
**Mitigation**:
- OpenZeppelin battle-tested libraries
- Solidity 0.8.x (built-in overflow protection)
- Custom modifiers for access control
- Formal verification before deployment
- Independent security audit

### 5. DDoS Attack

**Attack**: Overwhelm system during critical exam period
**Mitigation**:
- Rate limiting at API gateway
- CDN for static assets and IPFS gateway
- Auto-scaling backend instances
- Circuit breaker patterns for dependent services

### 6. Key Compromise

**Attack**: Steal authority private key
**Mitigation**:
- Keys stored in HSM or secure enclave
- Key rotation schedule
- Multi-sig wallet for administrative functions
- Emergency key revocation procedure

### 7. ML Evasion

**Attack**: Mimic normal behavior to avoid detection
**Mitigation**:
- Ensemble of detection methods (ML + rules)
- Continuous model retraining
- Behavioral baselines per user
- Anomaly correlation across multiple signals

## Cryptographic Analysis

### AES-256-GCM
- **Key Size**: 256 bits
- **Mode**: Galois/Counter Mode (authenticated encryption)
- **Security**: 2^128 operations to break (quantum: 2^64)
- **Use**: Encrypt question paper content

### RSA-4096
- **Key Size**: 4096 bits
- **Padding**: OAEP with SHA-256
- **Security**: 2^128 operations to break
- **Use**: Wrap AES session keys

### Shamir Secret Sharing
- **Scheme**: (M, N) threshold
- **Field**: secp256k1 prime
- **Security**: Information-theoretic (unbreakable with < M shares)
- **Use**: Split session key among authorities

### SHA-256
- **Output**: 256 bits
- **Collision Resistance**: 2^128 operations
- **Use**: Paper integrity verification, audit log hashing

## Compliance

### Indian Government Standards
- Meets IT Act 2000 requirements for digital evidence
- Audit trail admissible in court (blockchain-verified)
- Data localization (Indian servers for database)
- Meets MeitY guidelines for examination security

### International Standards
- NIST SP 800-53 (Security and Privacy Controls)
- ISO 27001 (Information Security Management)
- GDPR-equivalent data protection
- SOC 2 Type II readiness

## Incident Response

### Detection
1. ML engine flags anomalous behavior
2. Authority notices suspicious activity
3. Automated monitoring alerts

### Containment
1. Trigger emergency freeze (smart contract)
2. Revoke compromised credentials
3. Isolate affected systems

### Investigation
1. Retrieve audit logs from blockchain
2. Analyze forensic watermarks on leaked papers
3. Trace chain of custody

### Recovery
1. Unfreeze if false positive
2. Cancel and re-create exam if compromised
3. Rotate all affected keys
4. Update detection rules

### Post-Incident
1. Document lessons learned
2. Update threat model
3. Retrain ML models with new data
4. Communicate with stakeholders

## Security Metrics

| Metric | Target | Measurement |
|--------|--------|-------------|
| Time to detect anomaly | < 5 minutes | ML engine scan frequency |
| Time to freeze exam | < 30 seconds | Smart contract transaction |
| False positive rate | < 1% | ML model precision |
| Key rotation period | 90 days | Automated schedule |
| Audit log completeness | 100% | Blockchain verification |
| Penetration test frequency | Quarterly | External audit |
