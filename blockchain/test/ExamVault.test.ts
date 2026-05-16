import { expect } from 'chai';
import { ethers } from 'hardhat';
import { ExamVault } from '../typechain-types';
import { SignerWithAddress } from '@nomicfoundation/hardhat-ethers/signers';

describe('ExamVault', function () {
  let examVault: ExamVault;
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

    const ExamVault = await ethers.getContractFactory('ExamVault');
    examVault = await ExamVault.deploy();
    await examVault.waitForDeployment();

    // Add authorities
    await examVault.addAuthority(authority1.address, 'Authority 1', 'Org A');
    await examVault.addAuthority(authority2.address, 'Authority 2', 'Org B');
    await examVault.addAuthority(authority3.address, 'Authority 3', 'Org C');
  });

  describe('Exam Creation', function () {
    it('Should create an exam successfully', async function () {
      const unlockTime = Math.floor(Date.now() / 1000) + 86400; // 24 hours from now

      await examVault.createExam(EXAM_ID, EXAM_NAME, unlockTime, 2);

      const exam = await examVault.getExam(EXAM_ID);
      expect(exam.name).to.equal(EXAM_NAME);
      expect(exam.unlockTime).to.equal(BigInt(unlockTime));
      expect(exam.requiredApprovals).to.equal(2);
    });

    it('Should fail if unlock time is in the past', async function () {
      const pastTime = Math.floor(Date.now() / 1000) - 3600;

      await expect(
        examVault.createExam(EXAM_ID, EXAM_NAME, pastTime, 2)
      ).to.be.revertedWith('Unlock time must be future');
    });

    it('Should fail if required approvals exceeds authorities', async function () {
      const unlockTime = Math.floor(Date.now() / 1000) + 86400;

      await expect(
        examVault.createExam(EXAM_ID, EXAM_NAME, unlockTime, 10)
      ).to.be.revertedWith('Required exceeds available authorities');
    });
  });

  describe('Paper Upload', function () {
    beforeEach(async function () {
      const unlockTime = Math.floor(Date.now() / 1000) + 86400;
      await examVault.createExam(EXAM_ID, EXAM_NAME, unlockTime, 2);
    });

    it('Should upload paper successfully', async function () {
      await examVault.uploadPaper(EXAM_ID, IPFS_HASH, PAPER_HASH, METADATA_HASH);

      const exam = await examVault.getExam(EXAM_ID);
      expect(exam.ipfsHash).to.equal(IPFS_HASH);
      expect(exam.paperHash).to.equal(PAPER_HASH);
    });

    it('Should fail if paper already uploaded', async function () {
      await examVault.uploadPaper(EXAM_ID, IPFS_HASH, PAPER_HASH, METADATA_HASH);

      await expect(
        examVault.uploadPaper(EXAM_ID, IPFS_HASH, PAPER_HASH, METADATA_HASH)
      ).to.be.revertedWith('Invalid state for upload');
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

    it('Should fail if authority already approved', async function () {
      await examVault.connect(authority1).approveUnlock(EXAM_ID);

      await expect(
        examVault.connect(authority1).approveUnlock(EXAM_ID)
      ).to.be.revertedWith('Already approved');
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
