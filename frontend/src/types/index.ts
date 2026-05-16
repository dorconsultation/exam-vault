export interface User {
  id: string;
  email: string;
  name: string;
  role: 'ADMIN' | 'AUTHORITY' | 'AUDITOR' | 'OPERATOR' | 'INVIGILATOR';
  walletAddress: string | null;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface Exam {
  id: string;
  examId: string;
  name: string;
  description: string | null;
  status: 'CREATED' | 'UPLOADED' | 'PENDING_APPROVAL' | 'APPROVED' | 'RELEASED' | 'FROZEN' | 'CANCELLED';
  unlockTime: string;
  requiredApprovals: number;
  approvedCount: number;
  isFrozen: boolean;
  ipfsHash: string | null;
  paperHash: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PrintCenter {
  id: string;
  centerId: string;
  name: string;
  location: string;
  isActive: boolean;
  tpmPublicKey: string | null;
  lastSeenAt: string | null;
  createdAt: string;
  updatedAt: string;
  _count?: { agents: number; jobs: number };
}

export interface SpaAgent {
  id: string;
  centerId: string;
  agentId: string;
  name: string;
  isActive: boolean;
  tpmPublicKey: string | null;
  lastSeenAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PrintJob {
  id: string;
  examId: string;
  centerId: string;
  studentId: string | null;
  ipfsHash: string;
  paperHash: string;
  status: 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';
  isReplacement: boolean;
  isEmergency: boolean;
  originalJobId: string | null;
  requestedBy: string | null;
  errorMessage: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface HardwareCertification {
  id: string;
  centerId: string;
  agentId: string;
  printerDevice: string;
  status: 'TESTING' | 'PASSED' | 'FAILED' | 'EXPIRED';
  testPattern: string | null;
  telemetryData: string | null;
  attemptedAt: string;
  completedAt: string | null;
  certifiedBy: string | null;
}

export interface AuditLog {
  id: string;
  userId: string | null;
  examId: string | null;
  action: string;
  details: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  timestamp: string;
}

export interface AnomalyAlert {
  id: string;
  examId: string;
  alertType: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  description: string;
  isResolved: boolean;
  resolvedAt: string | null;
  createdAt: string;
}

export interface AuthTokens {
  token: string;
  refreshToken: string;
  user: User;
}

export interface ApiResponse<T> {
  data?: T;
  error?: string;
  message?: string;
}

export interface PaginatedResponse<T> {
  items: T[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    pages: number;
  };
}
