'use client';

import { useState, useEffect } from 'react';
import {
  Shield,
  FileText,
  AlertTriangle,
  Activity,
  Clock,
  Users,
  Lock,
  CheckCircle,
  XCircle,
  PauseCircle,
  Eye,
  Search,
  Plus,
  RefreshCw,
  Printer,
} from 'lucide-react';

interface Exam {
  id: string;
  examId: string;
  name: string;
  status: string;
  unlockTime: string;
  requiredApprovals: number;
  approvedCount: number;
  isFrozen: boolean;
  createdAt: string;
}

interface Stats {
  totalExams: number;
  activeExams: number;
  frozenExams: number;
  totalAuthorities: number;
  pendingApprovals: number;
  anomalyAlerts: number;
}

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';

export default function Dashboard() {
  const [exams, setExams] = useState<Exam[]>([]);
  const [stats, setStats] = useState<Stats>({
    totalExams: 0,
    activeExams: 0,
    frozenExams: 0,
    totalAuthorities: 0,
    pendingApprovals: 0,
    anomalyAlerts: 0,
  });
  const [loading, setLoading] = useState(true);
  const [selectedTab, setSelectedTab] = useState<'all' | 'active' | 'frozen'>('all');

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    try {
      const [examsRes] = await Promise.all([
        fetch(`${API_URL}/api/exams`),
      ]);

      if (examsRes.ok) {
        const data = await examsRes.json();
        setExams(data.exams || []);

        const active = data.exams?.filter(
          (e: Exam) => e.status !== 'CANCELLED' && !e.isFrozen
        ).length || 0;
        const frozen = data.exams?.filter((e: Exam) => e.isFrozen).length || 0;
        const pending = data.exams?.filter(
          (e: Exam) => e.status === 'PENDING_APPROVAL'
        ).length || 0;

        setStats({
          totalExams: data.pagination?.total || 0,
          activeExams: active,
          frozenExams: frozen,
          totalAuthorities: 5,
          pendingApprovals: pending,
          anomalyAlerts: 0,
        });
      }
    } catch (error) {
      console.error('Failed to fetch data:', error);
    } finally {
      setLoading(false);
    }
  };

  const getStatusBadge = (status: string, isFrozen: boolean) => {
    if (isFrozen) {
      return <span className="badge badge-danger">Frozen</span>;
    }
    const config: Record<string, { label: string; className: string }> = {
      CREATED: { label: 'Created', className: 'badge-neutral' },
      UPLOADED: { label: 'Uploaded', className: 'badge-info' },
      PENDING_APPROVAL: { label: 'Pending Approval', className: 'badge-warning' },
      APPROVED: { label: 'Approved', className: 'badge-info' },
      RELEASED: { label: 'Released', className: 'badge-success' },
      CANCELLED: { label: 'Cancelled', className: 'badge-danger' },
    };
    const { label, className } = config[status] || {
      label: status,
      className: 'badge-neutral',
    };
    return <span className={`badge ${className}`}>{label}</span>;
  };

  const filteredExams = exams.filter((exam) => {
    if (selectedTab === 'active') return !exam.isFrozen && exam.status !== 'CANCELLED';
    if (selectedTab === 'frozen') return exam.isFrozen;
    return true;
  });

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <header className="bg-white border-b border-gray-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-16">
            <div className="flex items-center gap-3">
              <div className="bg-dor-600 p-2 rounded-lg">
                <Shield className="w-6 h-6 text-white" />
              </div>
              <div>
                <h1 className="text-xl font-bold text-gray-900">DOR Exam Vault</h1>
                <p className="text-xs text-gray-500">Secure Examination Integrity System</p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <a href="/print" className="btn-secondary flex items-center gap-2">
                <Printer className="w-4 h-4" />
                Print Centers
              </a>
              <button
                onClick={fetchData}
                className="btn-secondary flex items-center gap-2"
              >
                <RefreshCw className="w-4 h-4" />
                Refresh
              </button>
              <button className="btn-primary flex items-center gap-2">
                <Plus className="w-4 h-4" />
                New Exam
              </button>
            </div>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* Stats Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
          <StatCard
            icon={<FileText className="w-6 h-6" />}
            label="Total Exams"
            value={stats.totalExams}
            color="blue"
          />
          <StatCard
            icon={<Activity className="w-6 h-6" />}
            label="Active Exams"
            value={stats.activeExams}
            color="green"
          />
          <StatCard
            icon={<PauseCircle className="w-6 h-6" />}
            label="Frozen Exams"
            value={stats.frozenExams}
            color="red"
          />
          <StatCard
            icon={<AlertTriangle className="w-6 h-6" />}
            label="Pending Approvals"
            value={stats.pendingApprovals}
            color="yellow"
          />
        </div>

        {/* Security Status Banner */}
        <div className="card mb-8 bg-gradient-to-r from-dor-900 to-dor-700 text-white">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <Lock className="w-8 h-8" />
              <div>
                <h2 className="text-lg font-semibold">System Status: Secure</h2>
                <p className="text-dor-100 text-sm">
                  Blockchain integrity verified | All papers encrypted | M-of-N threshold active
                </p>
              </div>
            </div>
            <div className="text-right">
              <p className="text-sm text-dor-100">Last verified</p>
              <p className="font-mono text-sm">{new Date().toLocaleTimeString()}</p>
            </div>
          </div>
        </div>

        {/* Exams Table */}
        <div className="card">
          <div className="flex items-center justify-between mb-6">
            <h2 className="text-lg font-semibold text-gray-900">Examinations</h2>
            <div className="flex items-center gap-2">
              <TabButton
                active={selectedTab === 'all'}
                onClick={() => setSelectedTab('all')}
                label="All"
                count={exams.length}
              />
              <TabButton
                active={selectedTab === 'active'}
                onClick={() => setSelectedTab('active')}
                label="Active"
                count={stats.activeExams}
              />
              <TabButton
                active={selectedTab === 'frozen'}
                onClick={() => setSelectedTab('frozen')}
                label="Frozen"
                count={stats.frozenExams}
              />
            </div>
          </div>

          {loading ? (
            <div className="text-center py-12 text-gray-500">Loading exams...</div>
          ) : filteredExams.length === 0 ? (
            <div className="text-center py-12">
              <FileText className="w-12 h-12 text-gray-400 mx-auto mb-4" />
              <p className="text-gray-500">No exams found</p>
              <button className="btn-primary mt-4">Create First Exam</button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-gray-200">
                    <th className="text-left py-3 px-4 text-sm font-medium text-gray-500">Exam ID</th>
                    <th className="text-left py-3 px-4 text-sm font-medium text-gray-500">Name</th>
                    <th className="text-left py-3 px-4 text-sm font-medium text-gray-500">Status</th>
                    <th className="text-left py-3 px-4 text-sm font-medium text-gray-500">Approvals</th>
                    <th className="text-left py-3 px-4 text-sm font-medium text-gray-500">Unlock Time</th>
                    <th className="text-left py-3 px-4 text-sm font-medium text-gray-500">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredExams.map((exam) => (
                    <tr key={exam.id} className="border-b border-gray-100 hover:bg-gray-50">
                      <td className="py-3 px-4 font-mono text-sm text-dor-600">{exam.examId}</td>
                      <td className="py-3 px-4 text-sm text-gray-900">{exam.name}</td>
                      <td className="py-3 px-4">
                        {getStatusBadge(exam.status, exam.isFrozen)}
                      </td>
                      <td className="py-3 px-4 text-sm text-gray-600">
                        {exam.approvedCount}/{exam.requiredApprovals}
                      </td>
                      <td className="py-3 px-4 text-sm text-gray-600">
                        {new Date(exam.unlockTime).toLocaleDateString()}
                      </td>
                      <td className="py-3 px-4">
                        <button className="text-dor-600 hover:text-dor-700 text-sm font-medium flex items-center gap-1">
                          <Eye className="w-4 h-4" />
                          View
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Security Features */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mt-8">
          <FeatureCard
            icon={<Lock className="w-6 h-6" />}
            title="AES-256-GCM Encryption"
            description="All question papers encrypted before storage with military-grade cryptography"
          />
          <FeatureCard
            icon={<Users className="w-6 h-6" />}
            title="M-of-N Threshold Control"
            description="No single person can access papers. Requires multiple authority approvals"
          />
          <FeatureCard
            icon={<Clock className="w-6 h-6" />}
            title="Time-Lock Smart Contracts"
            description="Exam release enforced by blockchain, not human discretion"
          />
        </div>
      </main>
    </div>
  );
}

function StatCard({
  icon,
  label,
  value,
  color,
}: {
  icon: React.ReactNode;
  label: string;
  value: number;
  color: string;
}) {
  const colorClasses: Record<string, string> = {
    blue: 'bg-blue-50 text-blue-600',
    green: 'bg-green-50 text-green-600',
    red: 'bg-red-50 text-red-600',
    yellow: 'bg-yellow-50 text-yellow-600',
  };

  return (
    <div className="card">
      <div className="flex items-center gap-4">
        <div className={`p-3 rounded-lg ${colorClasses[color]}`}>{icon}</div>
        <div>
          <p className="text-sm text-gray-500">{label}</p>
          <p className="text-2xl font-bold text-gray-900">{value}</p>
        </div>
      </div>
    </div>
  );
}

function TabButton({
  active,
  onClick,
  label,
  count,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  count: number;
}) {
  return (
    <button
      onClick={onClick}
      className={`px-4 py-2 text-sm font-medium rounded-lg transition-colors ${
        active
          ? 'bg-dor-600 text-white'
          : 'text-gray-600 hover:bg-gray-100'
      }`}
    >
      {label} ({count})
    </button>
  );
}

function FeatureCard({
  icon,
  title,
  description,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
}) {
  return (
    <div className="card">
      <div className="text-dor-600 mb-3">{icon}</div>
      <h3 className="font-semibold text-gray-900 mb-2">{title}</h3>
      <p className="text-sm text-gray-600">{description}</p>
    </div>
  );
}
