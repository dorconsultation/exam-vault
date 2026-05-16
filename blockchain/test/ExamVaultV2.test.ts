import { expect } from 'chai';
import { ethers } from 'hardhat';
import { ExamVaultV2 } from '../typechain-types';
import { SignerWithAddress } from '@nomicfoundation/hardhat-ethers/signers';

describe('ExamVaultV2 UUPS', function () {
  let examVault: ExamVaultV2;
  let owner: SignerWithAddress;
  let admin: SignerWithAddress;
  let authority1: SignerWithAddress;
  let authority2: SignerWithAddress;
  let authority3: SignerWithAddress;
  let user: SignerWithAddress;

  const EXAM_ID = 'NEET-UG-2026';
  const EXAM_NAME = 'NEET UG 2026';
  const IPFS_HASH = 'QmTest123';
  const PAPER_HASH = ethers.keccak256(ethers.toUtf8Bytes('test-paper'));
  const METADATA_HASH = ethers.keccak256(ethers.toUtf8Bytes('test-metadata'));

  beforeEach(async function () {
    [owner, admin, authority1, authority2, authority3, user] = await ethers.getSigners();

    const ExamVaultV2 = await ethers.getContractFactory('ExamVaultV2');
    examVault = await ethers.deployContract('ExamVaultV2');

    // Add authorities
    await examVault.addAuthority(authority1.address, 'Authority 1', 'Org A');
    await examVault.addAuthority(authority2.address, 'Authority 2', 'Org B');
    await examVault.addAuthority(authority3.address, 'Authority 3', 'Org C');
  });

  describe('Initialization', function () {
    it('Should initialize with correct roles', async function () {
      expect(await examVault.hasRole(await examVault.ADMIN_ROLE, owner.address)).to.be.true;
      expect(await examVault.hasRole(await examVault.EMERGENCY_ROLE, owner.address)).to.be.true;
      expect(await examVault.hasRole(await examVault.UPGRADER_ROLE, owner.address)).to.be.true;
    });
  });

  describe('Exam Creation', function () {
    it('Should create an exam successfully', async function () {
      const unlockTime = Math.floor(Date.now() / 1000) + 86400;

      await examVault.createExam(EXAM_ID, EXAM_NAME, unlockTime, 2);

      const exam = await examVault.getExam(EXAM_ID);
      expect(exam.name).to.equal(EXAM_NAME);
      expect(exam.unlockTime).to.equal(BigInt(unlockTime));
      expect(exam.requiredApprovals).to.equal(2);
    });
  });

  describe('Approval Workflow', function () {
    beforeEach(async function () {
      const unlockTime = Math.floor(Date.now() / 1000) + 86400;
      await examVault.createExam(EXAM_ID, EXAM_NAME, unlockTime, 2);
      await examVault.uploadPaper(EXAM_ID, IPFS_HASH, PAPER_HASH, METADATA_HASH);
      await examVault.requestApproval(EXAM_ID);
    });

    it('Should approve unlock', async function () {
      await examVault.connect(authority1).approveUnlock(EXAM_ID);

      const exam = await examVault.getExam(EXAM_ID);
      expect(exam.approvedCount).to.equal(1);
    });

    it('Should reach approved state with sufficient approvals', async function () {
      await examVault.connect(authority1).approveUnlock(EXAM_ID);
      await examVault.connect(authority2).approveUnlock(EXAM_ID);

      const exam = await examVault.getExam(EXAM_ID);
      expect(exam.approvedCount).to.equal(2);
    });
  });

  describe('Upgrade Management', function () {
    it('Should schedule upgrade with time-lock', async function () {
      const newImplementation = ethers.Wallet.createRandom().address;

      await examVault.scheduleUpgrade(newImplementation);

      const timeLock = await examVault.upgradeTimeLock();
      const pending = await examVault.pendingImplementation();

      expect(pending).to.equal(newImplementation);
      expect(timeLock).to.be.greaterThan(await ethers.provider.getBlock('latest').then(b => b!.timestamp));
    });

    it('Should fail upgrade before time-lock expires', async function () {
      const newImplementation = ethers.Wallet.createRandom().address;

      await examVault.scheduleUpgrade(newImplementation);

      // Attempt upgrade immediately (should fail)
      await expect(
        examVault.upgradeTo(newImplementation)
      ).to.be.revertedWith('Upgrade time-lock not expired');
    });

    it('Should allow upgrade cancellation', async function () {
      const newImplementation = ethers.Wallet.createRandom().address;

      await examVault.scheduleUpgrade(newImplementation);
      await examVault.cancelUpgrade();

      const pending = await examVault.pendingImplementation();
      expect(pending).to.equal(ethers.ZeroAddress);
    });
  });

  describe('Emergency Freeze', function () {
    beforeEach(async function () {
      const unlockTime = Math.floor(Date.now() / 1000) + 86400;
      await examVault.createExam(EXAM_ID, EXAM_NAME, unlockTime, 2);
    });

    it('Should freeze exam', async function () {
      await examVault.freezeExam(EXAM_ID, 'Security concern');

      const exam = await examVault.getExam(EXAM_ID);
      expect(exam.isFrozen).to.be.true;
    });

    it('Should unfreeze exam', async function () {
      await examVault.freezeExam(EXAM_ID, 'Security concern');
      await examVault.unfreezeExam(EXAM_ID);

      const exam = await examVault.getExam(EXAM_ID);
      expect(exam.isFrozen).to.be.false;
    });
  });

  describe('Global Freeze', function () {
    it('Should activate global freeze', async function () {
      await examVault.activateGlobalFreeze('Critical vulnerability');

      expect(await examVault.globalFreeze()).to.be.true;
    });

    it('Should block operations during global freeze', async function () {
      await examVault.activateGlobalFreeze('Critical vulnerability');

      const unlockTime = Math.floor(Date.now() / 1000) + 86400;

      await expect(
        examVault.createExam(EXAM_ID, EXAM_NAME, unlockTime, 2)
      ).to.be.revertedWith('Global freeze active');
    });
  });

  describe('Audit Trail', function () {
    it('Should record audit logs', async function () {
      const unlockTime = Math.floor(Date.now() / 1000) + 86400;
      await examVault.createExam(EXAM_ID, EXAM_NAME, unlockTime, 2);

      const logs = await examVault.getRecentAuditLogs(10);
      expect(logs.length).to.be.greaterThan(0);
      expect(logs[0].action).to.equal('EXAM_CREATED');
    });
  });
});
