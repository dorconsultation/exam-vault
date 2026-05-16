// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/AccessControl.sol";
import "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import "@openzeppelin/contracts/utils/structs/EnumerableSet.sol";

/**
 * @title ExamVault
 * @notice Enterprise-grade smart contract for secure examination management
 * @dev Implements time-locked release, multi-sig approval, emergency freeze,
 *      and immutable audit trail for examination papers
 */
contract ExamVault is AccessControl, EIP712 {
    using ECDSA for bytes32;
    using EnumerableSet for EnumerableSet.Bytes32Set;
    using EnumerableSet for EnumerableSet.AddressSet;

    // ============ Roles ============
    bytes32 public constant ADMIN_ROLE = keccak256("ADMIN_ROLE");
    bytes32 public constant AUTHORITY_ROLE = keccak256("AUTHORITY_ROLE");
    bytes32 public constant AUDITOR_ROLE = keccak256("AUDITOR_ROLE");
    bytes32 public constant EMERGENCY_ROLE = keccak256("EMERGENCY_ROLE");

    // ============ Exam States ============
    enum ExamState {
        Created,        // Exam registered, paper not yet uploaded
        Uploaded,       // Paper encrypted and uploaded to IPFS
        PendingApproval, // Waiting for authority approvals
        Approved,       // M-of-N threshold met, waiting for time-lock
        Released,       // Time-lock expired, paper accessible
        Frozen,         // Emergency freeze activated
        Cancelled       // Exam cancelled
    }

    // ============ Structures ============
    struct Exam {
        string examId;
        string name;
        string ipfsHash;          // Encrypted paper on IPFS
        bytes32 paperHash;        // SHA-256 of encrypted paper
        uint256 unlockTime;       // Timestamp when paper can be released
        uint256 createdAt;
        uint256 approvedCount;
        uint256 requiredApprovals; // M in M-of-N
        ExamState state;
        bool isFrozen;
        address createdBy;
        bytes32 metadataHash;     // Hash of exam metadata
    }

    struct Authority {
        address wallet;
        string name;
        string organization;
        bool isActive;
        uint256 approvedCount;
        uint256 lastActionAt;
    }

    struct AuditLog {
        uint256 timestamp;
        address actor;
        string action;
        string examId;
        string details;
        bytes32 actionHash;
    }

    // ============ State Variables ============
    mapping(string => Exam) public exams;
    mapping(string => EnumerableSet.Bytes32Set) private _approvals; // examId => approval hashes
    mapping(string => EnumerableSet.AddressSet) private _approvers; // examId => approver addresses
    mapping(address => Authority) public authorities;
    EnumerableSet.AddressSet private _authorityList;

    AuditLog[] public auditLogs;

    string[] public examIds;
    mapping(string => uint256) private _examIndex;

    uint256 public totalExams;
    uint256 public frozenExams;

    // Emergency pause
    bool public globalFreeze;
    uint256 public freezeTimestamp;

    // ============ Events ============
    event ExamCreated(string examId, string name, address createdBy, uint256 timestamp);
    event PaperUploaded(string examId, string ipfsHash, bytes32 paperHash);
    event ApprovalGranted(string examId, address authority, uint256 count, uint256 required);
    event ExamReleased(string examId, uint256 releasedAt);
    event ExamFrozen(string examId, address frozenBy, string reason);
    event ExamUnfrozen(string examId, address unfrozenBy);
    event ExamCancelled(string examId, address cancelledBy, string reason);
    event AuthorityAdded(address authority, string name, string organization);
    event AuthorityRemoved(address authority);
    event GlobalFreezeActivated(address activatedBy, string reason);
    event GlobalFreezeDeactivated(address deactivatedBy);
    event AuditLogged(uint256 timestamp, address actor, string action, string examId);

    // ============ Errors ============
    error ExamNotFound();
    error InvalidState(ExamState current, ExamState expected);
    error Unauthorized();
    error AlreadyApproved();
    error InsufficientApprovals(uint256 current, uint256 required);
    error TimeLockActive(uint256 unlockTime, uint256 currentTime);
    error GlobalFreezeActive();
    error InvalidThreshold(uint256 required, uint256 available);
    error AuthorityNotActive();
    error ZeroAddress();

    // ============ EIP-712 Type Hash ============
    bytes32 private constant APPROVAL_TYPEHASH = keccak256(
        "Approval(string examId,uint256 timestamp)"
    );

    // ============ Constructor ============
    constructor() EIP712("DOR ExamVault", "1.0.0") {
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
        _grantRole(ADMIN_ROLE, msg.sender);
        _grantRole(EMERGENCY_ROLE, msg.sender);
    }

    // ============ Modifiers ============
    modifier whenNotFrozen() {
        require(!globalFreeze, "Global freeze active");
        _;
    }

    modifier onlyActiveAuthority() {
        require(authorities[msg.sender].isActive, "Authority not active");
        _;
    }

    modifier validExam(string memory examId) {
        require(exams[examId].createdAt > 0, "Exam not found");
        _;
    }

    // ============ Admin Functions ============

    /**
     * @notice Create a new exam record
     * @param examId Unique exam identifier
     * @param name Human-readable exam name
     * @param unlockTime Timestamp when exam can be released
     * @param requiredApprovals M-of-N threshold for approval
     */
    function createExam(
        string calldata examId,
        string calldata name,
        uint256 unlockTime,
        uint256 requiredApprovals
    ) external onlyRole(ADMIN_ROLE) whenNotFrozen {
        require(bytes(examId).length > 0, "Empty exam ID");
        require(bytes(name).length > 0, "Empty name");
        require(unlockTime > block.timestamp, "Unlock time must be future");
        require(requiredApprovals > 0, "Must require approvals");
        require(
            requiredApprovals <= _authorityList.length(),
            "Required exceeds available authorities"
        );
        require(exams[examId].createdAt == 0, "Exam already exists");

        exams[examId] = Exam({
            examId: examId,
            name: name,
            ipfsHash: "",
            paperHash: bytes32(0),
            unlockTime: unlockTime,
            createdAt: block.timestamp,
            approvedCount: 0,
            requiredApprovals: requiredApprovals,
            state: ExamState.Created,
            isFrozen: false,
            createdBy: msg.sender,
            metadataHash: bytes32(0)
        });

        examIds.push(examId);
        _examIndex[examId] = examIds.length - 1;
        totalExams++;

        _addAuditLog(msg.sender, "EXAM_CREATED", examId, name);
        emit ExamCreated(examId, name, msg.sender, block.timestamp);
    }

    /**
     * @notice Upload encrypted paper hash and IPFS reference
     * @param examId Exam identifier
     * @param ipfsHash IPFS content identifier
     * @param paperHash SHA-256 hash of encrypted paper
     * @param metadataHash Hash of exam metadata
     */
    function uploadPaper(
        string calldata examId,
        string calldata ipfsHash,
        bytes32 paperHash,
        bytes32 metadataHash
    ) external onlyRole(ADMIN_ROLE) validExam(examId) whenNotFrozen {
        Exam storage exam = exams[examId];
        require(exam.state == ExamState.Created, "Invalid state for upload");
        require(bytes(ipfsHash).length > 0, "Empty IPFS hash");
        require(paperHash != bytes32(0), "Empty paper hash");

        exam.ipfsHash = ipfsHash;
        exam.paperHash = paperHash;
        exam.metadataHash = metadataHash;
        exam.state = ExamState.Uploaded;

        _addAuditLog(msg.sender, "PAPER_UPLOADED", examId, ipfsHash);
        emit PaperUploaded(examId, ipfsHash, paperHash);
    }

    /**
     * @notice Move exam to pending approval state
     * @param examId Exam identifier
     */
    function requestApproval(string calldata examId)
        external
        onlyRole(ADMIN_ROLE)
        validExam(examId)
        whenNotFrozen
    {
        Exam storage exam = exams[examId];
        require(exam.state == ExamState.Uploaded, "Paper not uploaded");

        exam.state = ExamState.PendingApproval;
        _addAuditLog(msg.sender, "APPROVAL_REQUESTED", examId, "");
    }

    // ============ Authority Functions ============

    /**
     * @notice Approve exam unlock (direct signature)
     * @param examId Exam identifier
     */
    function approveUnlock(string calldata examId)
        external
        onlyActiveAuthority
        validExam(examId)
        whenNotFrozen
    {
        Exam storage exam = exams[examId];
        require(
            exam.state == ExamState.PendingApproval ||
            exam.state == ExamState.Approved,
            "Invalid state for approval"
        );
        require(
            !_approvers[examId].contains(msg.sender),
            "Already approved"
        );

        // Record approval
        _approvals[examId].add(keccak256(abi.encodePacked(msg.sender, examId, block.timestamp)));
        _approvers[examId].add(msg.sender);
        exam.approvedCount++;

        // Update authority stats
        authorities[msg.sender].approvedCount++;
        authorities[msg.sender].lastActionAt = block.timestamp;

        // Check threshold
        if (exam.approvedCount >= exam.requiredApprovals) {
            exam.state = ExamState.Approved;
        }

        _addAuditLog(msg.sender, "APPROVAL_GRANTED", examId, "");
        emit ApprovalGranted(
            examId,
            msg.sender,
            exam.approvedCount,
            exam.requiredApprovals
        );
    }

    /**
     * @notice Approve exam unlock via EIP-712 signature (for offline/hardware wallet)
     * @param examId Exam identifier
     * @param timestamp Approval timestamp
     * @param signature EIP-712 signature from authority
     */
    function approveUnlockWithSignature(
        string calldata examId,
        uint256 timestamp,
        bytes calldata signature
    ) external validExam(examId) whenNotFrozen {
        Exam storage exam = exams[examId];
        require(
            exam.state == ExamState.PendingApproval ||
            exam.state == ExamState.Approved,
            "Invalid state for approval"
        );

        // Reconstruct message hash
        bytes32 structHash = keccak256(
            abi.encode(APPROVAL_TYPEHASH, keccak256(bytes(examId)), timestamp)
        );
        bytes32 digest = _hashTypedDataV4(structHash);
        address signer = digest.recover(signature);

        require(authorities[signer].isActive, "Signer not active authority");
        require(
            !_approvers[examId].contains(signer),
            "Already approved"
        );

        // Record approval on behalf of signer
        _approvals[examId].add(keccak256(abi.encodePacked(signer, examId, timestamp)));
        _approvers[examId].add(signer);
        exam.approvedCount++;

        authorities[signer].approvedCount++;
        authorities[signer].lastActionAt = block.timestamp;

        if (exam.approvedCount >= exam.requiredApprovals) {
            exam.state = ExamState.Approved;
        }

        _addAuditLog(signer, "APPROVAL_SIGNATURE", examId, "");
        emit ApprovalGranted(
            examId,
            signer,
            exam.approvedCount,
            exam.requiredApprovals
        );
    }

    /**
     * @notice Release exam after time-lock expires
     * @param examId Exam identifier
     */
    function releaseExam(string calldata examId)
        external
        validExam(examId)
        whenNotFrozen
    {
        Exam storage exam = exams[examId];
        require(exam.state == ExamState.Approved, "Not approved");
        require(block.timestamp >= exam.unlockTime, "Time-lock active");

        exam.state = ExamState.Released;

        _addAuditLog(msg.sender, "EXAM_RELEASED", examId, "");
        emit ExamReleased(examId, block.timestamp);
    }

    // ============ Emergency Functions ============

    /**
     * @notice Freeze a specific exam
     * @param examId Exam identifier
     * @param reason Reason for freeze
     */
    function freezeExam(string calldata examId, string calldata reason)
        external
        onlyRole(EMERGENCY_ROLE)
        validExam(examId)
    {
        Exam storage exam = exams[examId];
        require(!exam.isFrozen, "Already frozen");

        exam.isFrozen = true;
        exam.state = ExamState.Frozen;
        frozenExams++;

        _addAuditLog(msg.sender, "EXAM_FROZEN", examId, reason);
        emit ExamFrozen(examId, msg.sender, reason);
    }

    /**
     * @notice Unfreeze a specific exam
     * @param examId Exam identifier
     */
    function unfreezeExam(string calldata examId)
        external
        onlyRole(EMERGENCY_ROLE)
        validExam(examId)
    {
        Exam storage exam = exams[examId];
        require(exam.isFrozen, "Not frozen");

        exam.isFrozen = false;
        exam.state = ExamState.Approved;
        frozenExams--;

        _addAuditLog(msg.sender, "EXAM_UNFROZEN", examId, "");
        emit ExamUnfrozen(examId, msg.sender);
    }

    /**
     * @notice Cancel an exam entirely
     * @param examId Exam identifier
     * @param reason Reason for cancellation
     */
    function cancelExam(string calldata examId, string calldata reason)
        external
        onlyRole(ADMIN_ROLE)
        validExam(examId)
    {
        Exam storage exam = exams[examId];
        require(
            exam.state != ExamState.Released,
            "Cannot cancel released exam"
        );

        exam.state = ExamState.Cancelled;

        _addAuditLog(msg.sender, "EXAM_CANCELLED", examId, reason);
        emit ExamCancelled(examId, msg.sender, reason);
    }

    /**
     * @notice Activate global freeze (emergency stop)
     * @param reason Reason for global freeze
     */
    function activateGlobalFreeze(string calldata reason)
        external
        onlyRole(EMERGENCY_ROLE)
    {
        require(!globalFreeze, "Already frozen");
        globalFreeze = true;
        freezeTimestamp = block.timestamp;

        _addAuditLog(msg.sender, "GLOBAL_FREEZE", "", reason);
        emit GlobalFreezeActivated(msg.sender, reason);
    }

    /**
     * @notice Deactivate global freeze
     */
    function deactivateGlobalFreeze()
        external
        onlyRole(EMERGENCY_ROLE)
    {
        require(globalFreeze, "Not frozen");
        globalFreeze = false;

        _addAuditLog(msg.sender, "GLOBAL_UNFREEZE", "", "");
        emit GlobalFreezeDeactivated(msg.sender);
    }

    // ============ Authority Management ============

    /**
     * @notice Add a new authority
     * @param authority Authority wallet address
     * @param name Authority name
     * @param organization Authority organization
     */
    function addAuthority(
        address authority,
        string calldata name,
        string calldata organization
    ) external onlyRole(ADMIN_ROLE) {
        require(authority != address(0), "Zero address");
        require(!authorities[authority].isActive, "Already active");

        authorities[authority] = Authority({
            wallet: authority,
            name: name,
            organization: organization,
            isActive: true,
            approvedCount: 0,
            lastActionAt: block.timestamp
        });

        _authorityList.add(authority);
        _grantRole(AUTHORITY_ROLE, authority);

        emit AuthorityAdded(authority, name, organization);
    }

    /**
     * @notice Remove an authority
     * @param authority Authority wallet address
     */
    function removeAuthority(address authority)
        external
        onlyRole(ADMIN_ROLE)
    {
        require(authorities[authority].isActive, "Not active");

        authorities[authority].isActive = false;
        _authorityList.remove(authority);
        _revokeRole(AUTHORITY_ROLE, authority);

        emit AuthorityRemoved(authority);
    }

    // ============ View Functions ============

    /**
     * @notice Get exam details
     * @param examId Exam identifier
     */
    function getExam(string calldata examId)
        external
        view
        returns (
            string memory name,
            string memory ipfsHash,
            bytes32 paperHash,
            uint256 unlockTime,
            uint256 approvedCount,
            uint256 requiredApprovals,
            ExamState state,
            bool isFrozen,
            uint256 createdAt
        )
    {
        Exam storage exam = exams[examId];
        require(exam.createdAt > 0, "Exam not found");

        return (
            exam.name,
            exam.ipfsHash,
            exam.paperHash,
            exam.unlockTime,
            exam.approvedCount,
            exam.requiredApprovals,
            exam.state,
            exam.isFrozen,
            exam.createdAt
        );
    }

    /**
     * @notice Check if authority has approved exam
     * @param examId Exam identifier
     * @param authority Authority address
     */
    function hasApproved(string calldata examId, address authority)
        external
        view
        returns (bool)
    {
        return _approvers[examId].contains(authority);
    }

    /**
     * @notice Get all approvers for an exam
     * @param examId Exam identifier
     */
    function getApprovers(string calldata examId)
        external
        view
        returns (address[] memory)
    {
        uint256 length = _approvers[examId].length();
        address[] memory result = new address[](length);
        for (uint256 i = 0; i < length; i++) {
            result[i] = _approvers[examId].at(i);
        }
        return result;
    }

    /**
     * @notice Get total number of exams
     */
    function getExamCount() external view returns (uint256) {
        return examIds.length;
    }

    /**
     * @notice Get exam ID by index
     * @param index Index in exam list
     */
    function getExamIdByIndex(uint256 index)
        external
        view
        returns (string memory)
    {
        require(index < examIds.length, "Index out of bounds");
        return examIds[index];
    }

    /**
     * @notice Get active authority count
     */
    function getAuthorityCount() external view returns (uint256) {
        return _authorityList.length();
    }

    /**
     * @notice Get audit log count
     */
    function getAuditLogCount() external view returns (uint256) {
        return auditLogs.length;
    }

    /**
     * @notice Get recent audit logs
     * @param count Number of logs to return
     */
    function getRecentAuditLogs(uint256 count)
        external
        view
        returns (AuditLog[] memory)
    {
        uint256 total = auditLogs.length;
        uint256 returnCount = count > total ? total : count;
        AuditLog[] memory result = new AuditLog[](returnCount);

        for (uint256 i = 0; i < returnCount; i++) {
            result[i] = auditLogs[total - returnCount + i];
        }
        return result;
    }

    /**
     * @notice Verify paper integrity
     * @param examId Exam identifier
     * @param submittedHash Hash of submitted paper
     */
    function verifyPaperIntegrity(string calldata examId, bytes32 submittedHash)
        external
        view
        returns (bool)
    {
        return exams[examId].paperHash == submittedHash;
    }

    // ============ Internal Functions ============

    function _addAuditLog(
        address actor,
        string memory action,
        string memory examId,
        string memory details
    ) internal {
        bytes32 actionHash = keccak256(
            abi.encodePacked(actor, action, examId, block.timestamp)
        );

        auditLogs.push(AuditLog({
            timestamp: block.timestamp,
            actor: actor,
            action: action,
            examId: examId,
            details: details,
            actionHash: actionHash
        }));

        emit AuditLogged(block.timestamp, actor, action, examId);
    }
}
