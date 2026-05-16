'use client';

import { useState, useEffect } from 'react';
import {
  Printer,
  Activity,
  CheckCircle,
  AlertTriangle,
  Clock,
  Server,
  RefreshCw,
  Eye,
  Plus,
} from 'lucide-react';

interface PrintCenter {
  id: string;
  centerId: string;
  name: string;
  location: string;
  isActive: boolean;
  lastSeenAt: string | null;
  _count: {
    agents: number;
    jobs: number;
  };
}

interface PrintJob {
  id: string;
  examId: string;
  centerId: string;
  status: string;
  createdAt: string;
  completedAt: string | null;
}

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';

export default function PrintManagement() {
  const [centers, setCenters] = useState<PrintCenter[]>([]);
  const [jobs, setJobs] = useState<PrintJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'centers' | 'jobs'>('centers');

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    try {
      const [centersRes, jobsRes] = await Promise.all([
        fetch(`${API_URL}/api/spa/centers`),
        fetch(`${API_URL}/api/spa/jobs?limit=50`),
      ]);

      if (centersRes.ok) {
        const data = await centersRes.json();
        setCenters(data.centers || []);
      }

      if (jobsRes.ok) {
        const data = await jobsRes.json();
        setJobs(data.jobs || []);
      }
    } catch (error) {
      console.error('Failed to fetch data:', error);
    } finally {
      setLoading(false);
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'COMPLETED':
        return <CheckCircle className="w-4 h-4 text-green-600" />;
      case 'PROCESSING':
        return <Activity className="w-4 h-4 text-blue-600" />;
      case 'PENDING':
        return <Clock className="w-4 h-4 text-yellow-600" />;
      case 'FAILED':
        return <AlertTriangle className="w-4 h-4 text-red-600" />;
      default:
        return <Clock className="w-4 h-4 text-gray-400" />;
    }
  };

  const getStatusBadge = (status: string) => {
    const config: Record<string, string> = {
      PENDING: 'badge-warning',
      PROCESSING: 'badge-info',
      COMPLETED: 'badge-success',
      FAILED: 'badge-danger',
    };
    return <span className={`badge ${config[status] || 'badge-neutral'}`}>{status}</span>;
  };

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <header className="bg-white border-b border-gray-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-16">
            <div className="flex items-center gap-3">
              <div className="bg-dor-600 p-2 rounded-lg">
                <Printer className="w-6 h-6 text-white" />
              </div>
              <div>
                <h1 className="text-xl font-bold text-gray-900">Print Center Management</h1>
                <p className="text-xs text-gray-500">Secure Print Agent (SPA) Dashboard</p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <button
                onClick={fetchData}
                className="btn-secondary flex items-center gap-2"
              >
                <RefreshCw className="w-4 h-4" />
                Refresh
              </button>
              <button className="btn-primary flex items-center gap-2">
                <Plus className="w-4 h-4" />
                Add Center
              </button>
            </div>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* Stats */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-6 mb-8">
          <StatCard
            icon={<Server className="w-6 h-6" />}
            label="Active Centers"
            value={centers.filter((c) => c.isActive).length}
            total={centers.length}
            color="green"
          />
          <StatCard
            icon={<Printer className="w-6 h-6" />}
            label="Total Agents"
            value={centers.reduce((sum, c) => sum + c._count.agents, 0)}
            color="blue"
          />
          <StatCard
            icon={<Clock className="w-6 h-6" />}
            label="Pending Jobs"
            value={jobs.filter((j) => j.status === 'PENDING').length}
            color="yellow"
          />
          <StatCard
            icon={<CheckCircle className="w-6 h-6" />}
            label="Completed Today"
            value={jobs.filter((j) => j.status === 'COMPLETED').length}
            color="green"
          />
        </div>

        {/* Tabs */}
        <div className="card">
          <div className="flex items-center gap-2 mb-6">
            <TabButton
              active={activeTab === 'centers'}
              onClick={() => setActiveTab('centers')}
              label="Print Centers"
              count={centers.length}
            />
            <TabButton
              active={activeTab === 'jobs'}
              onClick={() => setActiveTab('jobs')}
              label="Print Jobs"
              count={jobs.length}
            />
          </div>

          {loading ? (
            <div className="text-center py-12 text-gray-500">Loading...</div>
          ) : activeTab === 'centers' ? (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-gray-200">
                    <th className="text-left py-3 px-4 text-sm font-medium text-gray-500">Center ID</th>
                    <th className="text-left py-3 px-4 text-sm font-medium text-gray-500">Name</th>
                    <th className="text-left py-3 px-4 text-sm font-medium text-gray-500">Location</th>
                    <th className="text-left py-3 px-4 text-sm font-medium text-gray-500">Status</th>
                    <th className="text-left py-3 px-4 text-sm font-medium text-gray-500">Agents</th>
                    <th className="text-left py-3 px-4 text-sm font-medium text-gray-500">Jobs</th>
                    <th className="text-left py-3 px-4 text-sm font-medium text-gray-500">Last Seen</th>
                    <th className="text-left py-3 px-4 text-sm font-medium text-gray-500">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {centers.map((center) => (
                    <tr key={center.id} className="border-b border-gray-100 hover:bg-gray-50">
                      <td className="py-3 px-4 font-mono text-sm text-dor-600">{center.centerId}</td>
                      <td className="py-3 px-4 text-sm text-gray-900">{center.name}</td>
                      <td className="py-3 px-4 text-sm text-gray-600">{center.location}</td>
                      <td className="py-3 px-4">
                        <span className={`badge ${center.isActive ? 'badge-success' : 'badge-danger'}`}>
                          {center.isActive ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-sm text-gray-600">{center._count.agents}</td>
                      <td className="py-3 px-4 text-sm text-gray-600">{center._count.jobs}</td>
                      <td className="py-3 px-4 text-sm text-gray-600">
                        {center.lastSeenAt
                          ? new Date(center.lastSeenAt).toLocaleString()
                          : 'Never'}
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
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-gray-200">
                    <th className="text-left py-3 px-4 text-sm font-medium text-gray-500">Job ID</th>
                    <th className="text-left py-3 px-4 text-sm font-medium text-gray-500">Exam ID</th>
                    <th className="text-left py-3 px-4 text-sm font-medium text-gray-500">Center</th>
                    <th className="text-left py-3 px-4 text-sm font-medium text-gray-500">Status</th>
                    <th className="text-left py-3 px-4 text-sm font-medium text-gray-500">Created</th>
                    <th className="text-left py-3 px-4 text-sm font-medium text-gray-500">Completed</th>
                  </tr>
                </thead>
                <tbody>
                  {jobs.map((job) => (
                    <tr key={job.id} className="border-b border-gray-100 hover:bg-gray-50">
                      <td className="py-3 px-4 font-mono text-sm text-dor-600">{job.id}</td>
                      <td className="py-3 px-4 text-sm text-gray-900">{job.examId}</td>
                      <td className="py-3 px-4 text-sm text-gray-600">{job.centerId}</td>
                      <td className="py-3 px-4 flex items-center gap-2">
                        {getStatusIcon(job.status)}
                        {getStatusBadge(job.status)}
                      </td>
                      <td className="py-3 px-4 text-sm text-gray-600">
                        {new Date(job.createdAt).toLocaleString()}
                      </td>
                      <td className="py-3 px-4 text-sm text-gray-600">
                        {job.completedAt
                          ? new Date(job.completedAt).toLocaleString()
                          : '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

function StatCard({
  icon,
  label,
  value,
  total,
  color,
}: {
  icon: React.ReactNode;
  label: string;
  value: number;
  total?: number;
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
          <p className="text-2xl font-bold text-gray-900">
            {value}
            {total !== undefined && (
              <span className="text-sm text-gray-500 font-normal"> / {total}</span>
            )}
          </p>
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
