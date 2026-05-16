import { ethers } from 'ethers';
import dotenv from 'dotenv';
import { logger } from '../utils/logger';

dotenv.config();

// Minimal ABI for ExamVault contract
const EXAM_VAULT_ABI = [
  'function createExam(string calldata examId, string calldata name, uint256 unlockTime, uint256 requiredApprovals)',
  'function uploadPaper(string calldata examId, string calldata ipfsHash, bytes32 paperHash, bytes32 metadataHash)',
  'function requestApproval(string calldata examId)',
  'function approveUnlock(string calldata examId)',
  'function approveUnlockWithSignature(string calldata examId, uint256 timestamp, bytes calldata signature)',
  'function releaseExam(string calldata examId)',
  'function freezeExam(string calldata examId, string calldata reason)',
  'function unfreezeExam(string calldata examId)',
  'function cancelExam(string calldata examId, string calldata reason)',
  'function getExam(string calldata examId) view returns (string, string, bytes32, uint256, uint256, uint256, uint8, bool, uint256)',
];

export class BlockchainService {
  private provider: ethers.JsonRpcProvider;
  private wallet: ethers.Wallet;
  private contract: ethers.Contract;

  constructor() {
    this.provider = new ethers.JsonRpcProvider(
      process.env.BLOCKCHAIN_RPC_URL || 'https://rpc-amoy.polygon.technology/'
    );

    this.wallet = new ethers.Wallet(
      process.env.BLOCKCHAIN_PRIVATE_KEY || '',
      this.provider
    );

    this.contract = new ethers.Contract(
      process.env.CONTRACT_ADDRESS || '',
      EXAM_VAULT_ABI,
      this.wallet
    );

    logger.info('Blockchain service initialized');
  }

  async createExam(
    examId: string,
    name: string,
    unlockTime: number,
    requiredApprovals: number
  ): Promise<string> {
    try {
      const tx = await this.contract.createExam(
        examId,
        name,
        unlockTime,
        requiredApprovals
      );
      const receipt = await tx.wait();
      logger.info(`Exam created on blockchain: ${examId}, tx: ${receipt?.hash}`);
      return receipt?.hash || '';
    } catch (error) {
      logger.error('Blockchain createExam error:', error);
      throw error;
    }
  }

  async uploadPaper(
    examId: string,
    ipfsHash: string,
    paperHash: string,
    metadataHash: string
  ): Promise<string> {
    try {
      const tx = await this.contract.uploadPaper(
        examId,
        ipfsHash,
        paperHash,
        metadataHash
      );
      const receipt = await tx.wait();
      logger.info(`Paper uploaded on blockchain: ${examId}, tx: ${receipt?.hash}`);
      return receipt?.hash || '';
    } catch (error) {
      logger.error('Blockchain uploadPaper error:', error);
      throw error;
    }
  }

  async requestApproval(examId: string): Promise<string> {
    try {
      const tx = await this.contract.requestApproval(examId);
      const receipt = await tx.wait();
      logger.info(`Approval requested on blockchain: ${examId}`);
      return receipt?.hash || '';
    } catch (error) {
      logger.error('Blockchain requestApproval error:', error);
      throw error;
    }
  }

  async approveUnlock(examId: string): Promise<string> {
    try {
      const tx = await this.contract.approveUnlock(examId);
      const receipt = await tx.wait();
      logger.info(`Exam approved on blockchain: ${examId}`);
      return receipt?.hash || '';
    } catch (error) {
      logger.error('Blockchain approveUnlock error:', error);
      throw error;
    }
  }

  async approveUnlockWithSignature(
    examId: string,
    timestamp: number,
    signature: string
  ): Promise<string> {
    try {
      const tx = await this.contract.approveUnlockWithSignature(
        examId,
        timestamp,
        signature
      );
      const receipt = await tx.wait();
      logger.info(`Exam approved via signature on blockchain: ${examId}`);
      return receipt?.hash || '';
    } catch (error) {
      logger.error('Blockchain approveUnlockWithSignature error:', error);
      throw error;
    }
  }

  async releaseExam(examId: string): Promise<string> {
    try {
      const tx = await this.contract.releaseExam(examId);
      const receipt = await tx.wait();
      logger.info(`Exam released on blockchain: ${examId}`);
      return receipt?.hash || '';
    } catch (error) {
      logger.error('Blockchain releaseExam error:', error);
      throw error;
    }
  }

  async freezeExam(examId: string, reason: string): Promise<string> {
    try {
      const tx = await this.contract.freezeExam(examId, reason);
      const receipt = await tx.wait();
      logger.info(`Exam frozen on blockchain: ${examId}`);
      return receipt?.hash || '';
    } catch (error) {
      logger.error('Blockchain freezeExam error:', error);
      throw error;
    }
  }

  async unfreezeExam(examId: string): Promise<string> {
    try {
      const tx = await this.contract.unfreezeExam(examId);
      const receipt = await tx.wait();
      logger.info(`Exam unfrozen on blockchain: ${examId}`);
      return receipt?.hash || '';
    } catch (error) {
      logger.error('Blockchain unfreezeExam error:', error);
      throw error;
    }
  }

  async cancelExam(examId: string, reason: string): Promise<string> {
    try {
      const tx = await this.contract.cancelExam(examId, reason);
      const receipt = await tx.wait();
      logger.info(`Exam cancelled on blockchain: ${examId}`);
      return receipt?.hash || '';
    } catch (error) {
      logger.error('Blockchain cancelExam error:', error);
      throw error;
    }
  }

  async getExam(examId: string) {
    try {
      return await this.contract.getExam(examId);
    } catch (error) {
      logger.error('Blockchain getExam error:', error);
      throw error;
    }
  }

  getContract(): ethers.Contract {
    return this.contract;
  }
}
