import dotenv from 'dotenv';
import { logger } from '../utils/logger';

dotenv.config();

export class IPFSService {
  private pinataApiKey: string;
  private pinataSecretKey: string;
  private gateway: string;

  constructor() {
    this.pinataApiKey = process.env.PINATA_API_KEY || '';
    this.pinataSecretKey = process.env.PINATA_SECRET_KEY || '';
    this.gateway = process.env.IPFS_GATEWAY || 'https://gateway.pinata.cloud/ipfs/';
    logger.info('IPFS service initialized');
  }

  async upload(data: Buffer, filename: string): Promise<string> {
    try {
      const formData = new FormData();
      formData.append('file', new Blob([data]), filename);

      const pinataMetadata = JSON.stringify({
        name: filename,
      });
      formData.append('pinataMetadata', pinataMetadata);

      const response = await fetch('https://api.pinata.cloud/pinning/pinFileToIPFS', {
        method: 'POST',
        headers: {
          pinata_api_key: this.pinataApiKey,
          pinata_secret_api_key: this.pinataSecretKey,
        },
        body: formData,
      });

      if (!response.ok) {
        throw new Error(`IPFS upload failed: ${response.statusText}`);
      }

      const result = await response.json();
      logger.info(`File uploaded to IPFS: ${result.IpfsHash}`);
      return result.IpfsHash;
    } catch (error) {
      logger.error('IPFS upload error:', error);
      throw error;
    }
  }

  async getDownloadUrl(ipfsHash: string): Promise<string> {
    return `${this.gateway}${ipfsHash}`;
  }

  async pin(ipfsHash: string): Promise<boolean> {
    try {
      const response = await fetch(
        `https://api.pinata.cloud/pinning/pinByHash`,
        {
          method: 'POST',
          headers: {
            pinata_api_key: this.pinataApiKey,
            pinata_secret_api_key: this.pinataSecretKey,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ hashToPin: ipfsHash }),
        }
      );

      return response.ok;
    } catch (error) {
      logger.error('IPFS pin error:', error);
      return false;
    }
  }
}
