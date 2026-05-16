// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts-upgradeable/access/AccessControlUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/utils/cryptography/ECDSAUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/utils/cryptography/EIP712Upgradeable.sol";
import "@openzeppelin/contracts-upgradeable/utils/structs/EnumerableSetUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";

/**
 * @title ExamVaultV2
 * @notice UUPS upgradeable version of ExamVault for production deployment
 * @dev Implements time-locked release, multi-sig approval, emergency freeze,
 *      and immutable audit trail with upgradeability support
 */
contract ExamVaultV2 is
    Initializable,
    AccessControlUpgradeable,
    EIP712Upgradeable,
    UUPSUpgradeable
{
    using ECDSAUpgradeable for bytes32;
    using EnumerableSetUpgradeable for EnumerableSetUpgradeable.Bytes32Set;
    using EnumerableSetUpgradeable for EnumerableSetUpgradeable.AddressSet;

    // ============ Roles ============
    bytes32 public constant ADMIN_ROLE = keccak256("ADMIN_ROLE");
    bytes32 public constant AUTHORITY_ROLE = keccak256("AUTHORITY_ROLE");
    bytes32 public constant AUDITOR_ROLE = keccak256("AUDITOR_ROLE");
    bytes32 public constant EMERGENCY_ROLE = keccak256("EMERGENCY_ROLE");
    bytes32 public constant UPGRADER_ROLE = keccak256("UPGRADER_ROLE");

    // ============ Exam States ============
    enum ExamState {
        Created,
        Uploaded,
        PendingApproval,
        Approved,
        Released,
        Frozen,
        Cancelled
    }

    // ============ Structures ============
    struct Exam {
        string examId;
        string name;
        string ipfsHash;
        bytes32 paperHash;
        uint256 unlockTime;
        uint256 createdAt;
        uint256 approvedCount;
        uint256 requiredApprovals;
        ExamState state;
        bool isFrozen;
        address createdBy;
        bytes32 metadataHash;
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
    mapping(string => EnumerableSetUpgradeable.Bytes32Set) private _approvals;
    mapping(string => EnumerableSetUpgradeable.AddressSet) private _approvers;
    mapping(address => Authority) public authorities;
    EnumerableSetUpgradeable.AddressSet private _authorityList;

    AuditLog[] public auditLogs;

    string[] public examIds;
    mapping(string => uint256) private _examIndex;

    uint256 public totalExams;
    uint256 public frozenExams;

    bool public globalFreeze;
    uint256 public freezeTimestamp;

    // Upgrade time-lock
    uint256 public upgradeTimeLock;
    address public pendingImplementation;
    uint256 public pendingImplementationSetAt;

    // Emergency Authority Substitution (Backward Walk Fix #5)
    struct AuthoritySubstitution {
        address oldAuthority;
        address newAuthority;
        string reason;
        uint256 requestedAt;
        uint256 executeAfter;
        bool executed;
        bool cancelled;
    }

    mapping(bytes32 => AuthoritySubstitution) public pendingSubstitutions;
    bytes32[] public substitutionRequestIds;
    uint256 public constant AUTHORITY_SUBSTITUTION_TIMELOCK = 14 days;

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
    event UpgradeScheduled(address newImplementation, uint256 executeAfter);
    event UpgradeExecuted(address newImplementation);
    event UpgradeCancelled();
    event AuthoritySubstitutionRequested(
        bytes32 requestId,
        address oldAuthority,
        address newAuthority,
        string reason,
        uint256 executeAfter
    );
    event AuthoritySubstitutionExecuted(bytes32 requestId, address newAuthority);
    event AuthoritySubstitutionCancelled(bytes32 requestId);
    event ThresholdOverrideActivated(string examId, uint256 newThreshold, address activatedBy);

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
    error UpgradeTimeLockNotExpired();
    error NoPendingUpgrade();
    error SubstitutionTimeLockNotExpired();
    error SubstitutionAlreadyExecuted();
    error SubstitutionCancelled();
    error InvalidSubstitution(address oldAuthority, address newAuthority);
    error ThresholdCannotBeZero();
    error ThresholdExceedsActiveAuthorities();

    // ============ EIP-712 Type Hash ============
    bytes32 private constant APPROVAL_TYPEHASH = keccak256(
        "Approval(string examId,uint256 timestamp)"
    );

    // ============ Constants ============
    uint256 public constant UPGRADE_TIME_LOCK_DURATION = 7 days;

    // ============ Initializer ============
    function initialize() public initializer {
        __AccessControl_init();
        __EIP712_init("DOR ExamVault V2", "2.0.0");
        __UUPSUpgradeable_init();

        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
        _grantRole(ADMIN_ROLE, msg.sender);
        _grantRole(EMERGENCY_ROLE, msg.sender);
        _grantRole(UPGRADER_ROLE, msg.sender);
    }

    // ============ UUPS Authorization ============
    function _authorizeUpgrade(address newImplementation)
        internal
        override
        onlyRole(UPGRADER_ROLE)
    {
        // Verify upgrade time-lock has expired
        require(pendingImplementation == newImplementation, "No pending upgrade for this address");
        require(block.timestamp >= upgradeTimeLock, "Upgrade time-lock not expired");
    }

    // ============ Upgrade Management ============
    function scheduleUpgrade(address newImplementation)
        external
        onlyRole(UPGRADER_ROLE)
    {
        require(newImplementation != address(0), "Zero address");
        pendingImplementation = newImplementation;
        pendingImplementationSetAt = block.timestamp;
        upgradeTimeLock = block.timestamp + UPGRADE_TIME_LOCK_DURATION;

        emit UpgradeScheduled(newImplementation, upgradeTimeLock);
        _addAuditLog(msg.sender, "UPGRADE_SCHEDULED", "", newImplementation != address(0) ? "Upgrade scheduled with 7-day time-lock" : "");
    }

    function cancelUpgrade()
        external
        onlyRole(UPGRADER_ROLE)
    {
        require(pendingImplementation != address(0), "No pending upgrade");
        pendingImplementation = address(0);
        upgradeTimeLock = 0;
        pendingImplementationSetAt = 0;

        emit UpgradeCancelled();
        _addAuditLog(msg.sender, "UPGRADE_CANCELLED", "", "");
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
     * @notice Approve exam unlock with EIP-712 signature
     * @dev Zero-trust: authority must sign with their own wallet, backend cannot impersonate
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

    // ============ Emergency Authority Substitution (Backward Walk Fix #5) ============

    /**
     * @notice Request substitution of an authority who has lost their key
     * @dev Requires 14-day time-lock to prevent malicious substitution
     * @param oldAuthority The address of the authority being replaced
     * @param newAuthority The address of the replacement authority
     * @param reason Justification for the substitution
     */
    function requestAuthoritySubstitution(
        address oldAuthority,
        address newAuthority,
        string calldata reason
    ) external onlyRole(ADMIN_ROLE) {
        require(oldAuthority != address(0), "Zero address");
        require(newAuthority != address(0), "Zero address");
        require(oldAuthority != newAuthority, "Same address");
        require(authorities[oldAuthority].isActive, "Old authority not active");
        require(!authorities[newAuthority].isActive, "New authority already active");

        bytes32 requestId = keccak256(
            abi.encodePacked(oldAuthority, newAuthority, block.timestamp)
        );

        pendingSubstitutions[requestId] = AuthoritySubstitution({
            oldAuthority: oldAuthority,
            newAuthority: newAuthority,
            reason: reason,
            requestedAt: block.timestamp,
            executeAfter: block.timestamp + AUTHORITY_SUBSTITUTION_TIMELOCK,
            executed: false,
            cancelled: false
        });

        substitutionRequestIds.push(requestId);

        emit AuthoritySubstitutionRequested(
            requestId,
            oldAuthority,
            newAuthority,
            reason,
            block.timestamp + AUTHORITY_SUBSTITUTION_TIMELOCK
        );

        _addAuditLog(
            msg.sender,
            "AUTHORITY_SUBSTITUTION_REQUESTED",
            "",
            string.concat("Replacing ", vmToString(oldAuthority), " with ", vmToString(newAuthority))
        );
    }

    /**
     * @notice Execute a pending authority substitution after time-lock expires
     */
    function executeAuthoritySubstitution(bytes32 requestId)
        external
        onlyRole(ADMIN_ROLE)
    {
        AuthoritySubstitution storage sub = pendingSubstitutions[requestId];

        require(sub.requestedAt > 0, "Substitution not found");
        require(!sub.executed, "Already executed");
        require(!sub.cancelled, "Cancelled");
        require(block.timestamp >= sub.executeAfter, "Time-lock not expired");

        // Deactivate old authority
        authorities[sub.oldAuthority].isActive = false;
        _authorityList.remove(sub.oldAuthority);
        _revokeRole(AUTHORITY_ROLE, sub.oldAuthority);

        // Activate new authority
        authorities[sub.newAuthority] = Authority({
            wallet: sub.newAuthority,
            name: "Substituted Authority",
            organization: "Emergency Substitution",
            isActive: true,
            approvedCount: 0,
            lastActionAt: block.timestamp
        });

        _authorityList.add(sub.newAuthority);
        _grantRole(AUTHORITY_ROLE, sub.newAuthority);

        sub.executed = true;

        emit AuthoritySubstitutionExecuted(requestId, sub.newAuthority);

        _addAuditLog(
            msg.sender,
            "AUTHORITY_SUBSTITUTION_EXECUTED",
            "",
            string.concat("Executed substitution: ", vmToString(sub.newAuthority))
        );
    }

    /**
     * @notice Cancel a pending authority substitution
     */
    function cancelAuthoritySubstitution(bytes32 requestId)
        external
        onlyRole(ADMIN_ROLE)
    {
        AuthoritySubstitution storage sub = pendingSubstitutions[requestId];
        require(sub.requestedAt > 0, "Substitution not found");
        require(!sub.executed, "Already executed");

        sub.cancelled = true;

        emit AuthoritySubstitutionCancelled(requestId);

        _addAuditLog(msg.sender, "AUTHORITY_SUBSTITUTION_CANCELLED", "", "");
    }

    /**
     * @notice Emergency threshold override for specific exam
     * @dev Reduces required approvals if authorities are unavailable
     * @param examId The exam to modify
     * @param newThreshold The new required approval count
     */
    function emergencyThresholdOverride(
        string calldata examId,
        uint256 newThreshold
    ) external onlyRole(ADMIN_ROLE) {
        Exam storage exam = exams[examId];
        require(exam.createdAt > 0, "Exam not found");
        require(newThreshold > 0, "Threshold cannot be zero");
        require(
            newThreshold <= _authorityList.length(),
            "Threshold exceeds active authorities"
        );
        require(
            exam.state == ExamState.PendingApproval ||
            exam.state == ExamState.Approved,
            "Invalid state for threshold override"
        );

        uint256 oldThreshold = exam.requiredApprovals;
        exam.requiredApprovals = newThreshold;

        // If current approvals already meet new threshold, auto-approve
        if (exam.approvedCount >= newThreshold) {
            exam.state = ExamState.Approved;
        }

        emit ThresholdOverrideActivated(examId, newThreshold, msg.sender);

        _addAuditLog(
            msg.sender,
            "THRESHOLD_OVERRIDE",
            examId,
            string.concat("Threshold changed from ", vmToString(oldThreshold), " to ", vmToString(newThreshold))
        );
    }

    // ============ View Functions for Substitutions ============

    function getPendingSubstitutions()
        external
        view
        returns (AuthoritySubstitution[] memory)
    {
        uint256 count = substitutionRequestIds.length;
        AuthoritySubstitution[] memory result = new AuthoritySubstitution[](count);

        for (uint256 i = 0; i < count; i++) {
            result[i] = pendingSubstitutions[substitutionRequestIds[i]];
        }

        return result;
    }

    function getSubstitution(bytes32 requestId)
        external
        view
        returns (AuthoritySubstitution memory)
    {
        return pendingSubstitutions[requestId];
    }

    // ============ View Functions ============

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

    function hasApproved(string calldata examId, address authority)
        external
        view
        returns (bool)
    {
        return _approvers[examId].contains(authority);
    }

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

    function getExamCount() external view returns (uint256) {
        return examIds.length;
    }

    function getExamIdByIndex(uint256 index)
        external
        view
        returns (string memory)
    {
        require(index < examIds.length, "Index out of bounds");
        return examIds[index];
    }

    function getAuthorityCount() external view returns (uint256) {
        return _authorityList.length();
    }

    function getAuditLogCount() external view returns (uint256) {
        return auditLogs.length;
    }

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

    function vmToString(address a) internal pure returns (string memory) {
        bytes32 value = bytes32(uint256(uint160(a)));
        bytes memory alphabet = "0123456789abcdef";
        bytes memory str = new bytes(2 + 40);
        str[0] = "0";
        str[1] = "x";
        for (uint256 i = 0; i < 20; i++) {
            str[2 + i * 2] = alphabet[uint8(value[i + 12] >> 4)];
            str[3 + i * 2] = alphabet[uint8(value[i + 12] & 0x0f)];
        }
        return string(str);
    }

    function vmToString(uint256 value) internal pure returns (string memory) {
        if (value == 0) {
            return "0";
        }
        uint256 temp = value;
        uint256 digits;
        while (temp != 0) {
            digits++;
            temp /= 10;
        }
        bytes memory buffer = new bytes(digits);
        while (value != 0) {
            digits -= 1;
            buffer[digits] = bytes1(uint8(48 + uint256(value % 10)));
            value /= 10;
        }
        return string(buffer);
    }
}
