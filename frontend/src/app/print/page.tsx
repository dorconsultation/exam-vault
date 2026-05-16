'use client';

import { useState, useEffect, useCallback } from 'react';
import { Printer, Activity, CheckCircle, AlertTriangle, Clock, Server, RefreshCw, Eye } from 'lucide-react';
import { api } from '@/lib/api';
import type { PrintCenter, PrintJob } from '@/types';

export default function PrintManagement() {
  const [centers, setCenters] = useState<PrintCenter[]>([]);
  const [jobs, setJobs] = useState<PrintJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'centers' | 'jobs'>('centers');

  const fetchData = useCallback(async () => {
    try {
      const [centersRes, jobsRes] = await Promise.all([
        api.get<{ centers: PrintCenter[] }>('/api/spa/centers').catch(() => ({ centers: [] })),
        api.get<{ jobs: PrintJob[] }>('/api/spa/jobs?limit=50').catch(() => ({ jobs: [] })),
      ]);
      setCenters(centersRes.centers || []);
      setJobs(jobsRes.jobs || []);
    } catch {
      // Silent fail
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchData(); }, [fetchData]);

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'COMPLETED': return <CheckCircle className="w-4 h-4 text-emerald-400" />;
      case 'PROCESSING': return <Activity className="w-4 h-4 text-blue-400" />;
      case 'PENDING': return <Clock className="w-4 h-4 text-amber-400" />;
      case 'FAILED': return <AlertTriangle className="w-4 h-4 text-red-400" />;
      default: return <Clock className="w-4 h-4 text-gray-500" />;
    }
  };

  const statusBadge: Record<string, string> = {
    PENDING: 'bg-amber-900/30 text-amber-400',
    PROCESSING: 'bg-blue-900/30 text-blue-400',
    COMPLETED: 'bg-emerald-900/30 text-emerald-400',
    FAILED: 'bg-red-900/30 text-red-400',
  };

  return (
    <div className="p-6 lg:p-8">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-bold">Print Center Management</h1>
          <p className="text-sm text-gray-400">Secure Print Agent (SPA) Dashboard</p>
        </div>
        <button onClick={fetchData} className="px-3 py-2 bg-gray-800 hover:bg-gray-700 rounded-lg text-sm flex items-center gap-2">
          <RefreshCw className="w-4 h-4" />
          Refresh
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-6 mb-8">
        <StatCard icon={<Server className="w-6 h-6" />} label="Active Centers" value={centers.filter(c => c.isActive).length} total={centers.length} color="green" />
        <StatCard icon={<Printer className="w-6 h-6" />} label="Total Agents" value={centers.reduce((s, c) => s + (c._count?.agents || 0), 0)} color="blue" />
        <StatCard icon={<Clock className="w-6 h-6" />} label="Pending Jobs" value={jobs.filter(j => j.status === 'PENDING').length} color="yellow" />
        <StatCard icon={<CheckCircle className="w-6 h-6" />} label="Completed" value={jobs.filter(j => j.status === 'COMPLETED').length} color="green" />
      </div>

      <div className="card">
        <div className="flex items-center gap-2 mb-6">
          {(['centers', 'jobs'] as const).map(tab => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`px-4 py-2 text-sm font-medium rounded-lg transition-colors ${
                activeTab === tab ? 'bg-emerald-600 text-white' : 'text-gray-400 hover:bg-gray-800'
              }`}
            >
              {tab === 'centers' ? 'Print Centers' : 'Print Jobs'} ({tab === 'centers' ? centers.length : jobs.length})
            </button>
          ))}
        </div>

        {loading ? (
          <div className="text-center py-12 text-gray-500">Loading...</div>
        ) : activeTab === 'centers' ? (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-gray-800">
                  <th className="text-left py-3 px-4 text-xs font-medium text-gray-500">Center ID</th>
                  <th className="text-left py-3 px-4 text-xs font-medium text-gray-500">Name</th>
                  <th className="text-left py-3 px-4 text-xs font-medium text-gray-500">Location</th>
                  <th className="text-left py-3 px-4 text-xs font-medium text-gray-500">Status</th>
                  <th className="text-left py-3 px-4 text-xs font-medium text-gray-500">Agents</th>
                  <th className="text-left py-3 px-4 text-xs font-medium text-gray-500">Jobs</th>
                  <th className="text-left py-3 px-4 text-xs font-medium text-gray-500">Last Seen</th>
                  <th className="text-left py-3 px-4 text-xs font-medium text-gray-500">Actions</th>
                </tr>
              </thead>
              <tbody>
                {centers.map(center => (
                  <tr key={center.id} className="border-b border-gray-800 hover:bg-gray-800/50">
                    <td className="py-3 px-4 font-mono text-sm text-emerald-400">{center.centerId}</td>
                    <td className="py-3 px-4 text-sm">{center.name}</td>
                    <td className="py-3 px-4 text-sm text-gray-400">{center.location}</td>
                    <td className="py-3 px-4">
                      <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium ${center.isActive ? 'bg-emerald-900/30 text-emerald-400' : 'bg-red-900/30 text-red-400'}`}>
                        {center.isActive ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-sm text-gray-400">{center._count?.agents || 0}</td>
                    <td className="py-3 px-4 text-sm text-gray-400">{center._count?.jobs || 0}</td>
                    <td className="py-3 px-4 text-sm text-gray-400">{center.lastSeenAt ? new Date(center.lastSeenAt).toLocaleString() : 'Never'}</td>
                    <td className="py-3 px-4">
                      <button className="text-emerald-400 hover:text-emerald-300 text-sm font-medium flex items-center gap-1">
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
                <tr className="border-b border-gray-800">
                  <th className="text-left py-3 px-4 text-xs font-medium text-gray-500">Job ID</th>
                  <th className="text-left py-3 px-4 text-xs font-medium text-gray-500">Exam ID</th>
                  <th className="text-left py-3 px-4 text-xs font-medium text-gray-500">Center</th>
                  <th className="text-left py-3 px-4 text-xs font-medium text-gray-500">Status</th>
                  <th className="text-left py-3 px-4 text-xs font-medium text-gray-500">Created</th>
                  <th className="text-left py-3 px-4 text-xs font-medium text-gray-500">Completed</th>
                </tr>
              </thead>
              <tbody>
                {jobs.map(job => (
                  <tr key={job.id} className="border-b border-gray-800 hover:bg-gray-800/50">
                    <td className="py-3 px-4 font-mono text-sm text-emerald-400">{job.id}</td>
                    <td className="py-3 px-4 text-sm">{job.examId}</td>
                    <td className="py-3 px-4 text-sm text-gray-400">{job.centerId}</td>
                    <td className="py-3 px-4 flex items-center gap-2">
                      {getStatusIcon(job.status)}
                      <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium ${statusBadge[job.status] || 'bg-gray-800 text-gray-400'}`}>
                        {job.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-sm text-gray-400">{new Date(job.createdAt).toLocaleString()}</td>
                    <td className="py-3 px-4 text-sm text-gray-400">{job.completedAt ? new Date(job.completedAt).toLocaleString() : '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function StatCard({ icon, label, value, total, color }: { icon: React.ReactNode; label: string; value: number; total?: number; color: string }) {
  const colorClasses: Record<string, string> = {
    blue: 'bg-blue-900/30 text-blue-400',
    green: 'bg-emerald-900/30 text-emerald-400',
    yellow: 'bg-amber-900/30 text-amber-400',
  };
  return (
    <div className="card">
      <div className="flex items-center gap-4">
        <div className={`p-3 rounded-lg ${colorClasses[color]}`}>{icon}</div>
        <div>
          <p className="text-sm text-gray-400">{label}</p>
          <p className="text-2xl font-bold">{value}{total !== undefined && <span className="text-sm text-gray-500 font-normal"> / {total}</span>}</p>
        </div>
      </div>
    </div>
  );
}
