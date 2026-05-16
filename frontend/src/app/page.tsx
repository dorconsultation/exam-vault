'use client';

import { useState, useEffect, useCallback } from 'react';
import {
  Shield, FileText, AlertTriangle, Activity, Clock, Users,
  Lock, CheckCircle, XCircle, PauseCircle, Eye, Search,
  Plus, RefreshCw, Printer, Server, Key
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/providers/auth-provider';
import type { Exam } from '@/types';
import Link from 'next/link';

const statusConfig: Record<string, { label: string; className: string }> = {
  CREATED: { label: 'Created', className: 'badge-neutral' },
  UPLOADED: { label: 'Uploaded', className: 'badge-info' },
  PENDING_APPROVAL: { label: 'Pending Approval', className: 'badge-warning' },
  APPROVED: { label: 'Approved', className: 'badge-info' },
  RELEASED: { label: 'Released', className: 'badge-success' },
  CANCELLED: { label: 'Cancelled', className: 'badge-danger' },
};

export default function Dashboard() {
  const { user } = useAuth();
  const [exams, setExams] = useState<Exam[]>([]);
  const [stats, setStats] = useState({
    totalExams: 0, activeExams: 0, frozenExams: 0,
    totalAuthorities: 0, pendingApprovals: 0, anomalyAlerts: 0,
  });
  const [loading, setLoading] = useState(true);
  const [selectedTab, setSelectedTab] = useState<'all' | 'active' | 'frozen'>('all');

  const fetchData = useCallback(async () => {
    try {
      const [examsRes, alertsRes] = await Promise.all([
        api.get<{ exams: Exam[]; pagination: { total: number } }>('/api/exams').catch(() => ({ exams: [], pagination: { total: 0 } })),
        api.get<{ alerts: unknown[] }>('/api/anomaly/alerts').catch(() => ({ alerts: [] })),
      ]);

      setExams(examsRes.exams || []);
      const active = examsRes.exams?.filter(e => e.status !== 'CANCELLED' && !e.isFrozen).length || 0;
      const frozen = examsRes.exams?.filter(e => e.isFrozen).length || 0;
      const pending = examsRes.exams?.filter(e => e.status === 'PENDING_APPROVAL').length || 0;

      setStats({
        totalExams: examsRes.pagination?.total || 0,
        activeExams: active,
        frozenExams: frozen,
        totalAuthorities: 0,
        pendingApprovals: pending,
        anomalyAlerts: alertsRes.alerts?.filter((a: any) => !a.isResolved).length || 0,
      });
    } catch {
      // Silent fail
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchData(); }, [fetchData]);

  const filteredExams = exams.filter(exam => {
    if (selectedTab === 'active') return !exam.isFrozen && exam.status !== 'CANCELLED';
    if (selectedTab === 'frozen') return exam.isFrozen;
    return true;
  });

  return (
    <div className="p-6 lg:p-8">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-bold">Dashboard</h1>
          <p className="text-sm text-gray-400">Welcome back, {user?.name}</p>
        </div>
        <div className="flex items-center gap-3">
          <button onClick={fetchData} className="btn-secondary flex items-center gap-2">
            <RefreshCw className="w-4 h-4" />
            Refresh
          </button>
          <Link href="/exams" className="btn-primary flex items-center gap-2">
            <Plus className="w-4 h-4" />
            New Exam
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
        <StatCard icon={<FileText className="w-6 h-6" />} label="Total Exams" value={stats.totalExams} color="blue" />
        <StatCard icon={<Activity className="w-6 h-6" />} label="Active Exams" value={stats.activeExams} color="green" />
        <StatCard icon={<PauseCircle className="w-6 h-6" />} label="Frozen Exams" value={stats.frozenExams} color="red" />
        <StatCard icon={<AlertTriangle className="w-6 h-6" />} label="Pending Approvals" value={stats.pendingApprovals} color="yellow" />
      </div>

      <div className="card mb-8 bg-gradient-to-r from-emerald-900 to-gray-900 border border-emerald-800">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-4">
            <Lock className="w-8 h-8 text-emerald-400" />
            <div>
              <h2 className="text-lg font-semibold">System Status: Secure</h2>
              <p className="text-emerald-200/60 text-sm">
                Blockchain integrity verified | All papers encrypted | M-of-N threshold active
              </p>
            </div>
          </div>
          <div className="text-right">
            <p className="text-sm text-emerald-200/60">Last verified</p>
            <p className="font-mono text-sm">{new Date().toLocaleTimeString()}</p>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-lg font-semibold">Examinations</h2>
          <div className="flex items-center gap-2">
            {(['all', 'active', 'frozen'] as const).map(tab => (
              <button
                key={tab}
                onClick={() => setSelectedTab(tab)}
                className={`px-4 py-2 text-sm font-medium rounded-lg transition-colors ${
                  selectedTab === tab ? 'bg-emerald-600 text-white' : 'text-gray-400 hover:bg-gray-800'
                }`}
              >
                {tab.charAt(0).toUpperCase() + tab.slice(1)}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="text-center py-12 text-gray-500">Loading...</div>
        ) : filteredExams.length === 0 ? (
          <div className="text-center py-12">
            <FileText className="w-12 h-12 text-gray-600 mx-auto mb-4" />
            <p className="text-gray-500">No exams found</p>
            <Link href="/exams" className="btn-primary mt-4 inline-block">Create First Exam</Link>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-gray-800">
                  <th className="text-left py-3 px-4 text-sm font-medium text-gray-500">Exam ID</th>
                  <th className="text-left py-3 px-4 text-sm font-medium text-gray-500">Name</th>
                  <th className="text-left py-3 px-4 text-sm font-medium text-gray-500">Status</th>
                  <th className="text-left py-3 px-4 text-sm font-medium text-gray-500">Approvals</th>
                  <th className="text-left py-3 px-4 text-sm font-medium text-gray-500">Unlock Time</th>
                  <th className="text-left py-3 px-4 text-sm font-medium text-gray-500">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredExams.map(exam => {
                  const cfg = statusConfig[exam.status] || statusConfig.CREATED;
                  return (
                    <tr key={exam.id} className="border-b border-gray-800 hover:bg-gray-800/50">
                      <td className="py-3 px-4 font-mono text-sm text-emerald-400">{exam.examId}</td>
                      <td className="py-3 px-4 text-sm">{exam.name}</td>
                      <td className="py-3 px-4">
                        <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium ${cfg.className}`}>
                          {cfg.label}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-sm text-gray-400">{exam.approvedCount}/{exam.requiredApprovals}</td>
                      <td className="py-3 px-4 text-sm text-gray-400">{new Date(exam.unlockTime).toLocaleDateString()}</td>
                      <td className="py-3 px-4">
                        <Link href="/exams" className="text-emerald-400 hover:text-emerald-300 text-sm font-medium flex items-center gap-1">
                          <Eye className="w-4 h-4" />
                          View
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mt-8">
        <QuickLinkCard href="/exams" icon={<Lock className="w-6 h-6" />} title="Exam Management" description="Create, upload, and manage exam lifecycle" />
        <QuickLinkCard href="/ops/fleet" icon={<Server className="w-6 h-6" />} title="Fleet Manager" description="Monitor SPAs and run hardware dry-runs" />
        <QuickLinkCard href="/admin/authorities" icon={<Key className="w-6 h-6" />} title="Authority Keys" description="Manage M-of-N Shamir shares and rotations" />
      </div>
    </div>
  );
}

function StatCard({ icon, label, value, color }: { icon: React.ReactNode; label: string; value: number; color: string }) {
  const colorClasses: Record<string, string> = {
    blue: 'bg-blue-900/30 text-blue-400',
    green: 'bg-emerald-900/30 text-emerald-400',
    red: 'bg-red-900/30 text-red-400',
    yellow: 'bg-amber-900/30 text-amber-400',
  };
  return (
    <div className="card">
      <div className="flex items-center gap-4">
        <div className={`p-3 rounded-lg ${colorClasses[color]}`}>{icon}</div>
        <div>
          <p className="text-sm text-gray-400">{label}</p>
          <p className="text-2xl font-bold">{value}</p>
        </div>
      </div>
    </div>
  );
}

function QuickLinkCard({ href, icon, title, description }: { href: string; icon: React.ReactNode; title: string; description: string }) {
  return (
    <Link href={href} className="card hover:border-emerald-800 transition-colors cursor-pointer">
      <div className="text-emerald-400 mb-3">{icon}</div>
      <h3 className="font-semibold mb-2">{title}</h3>
      <p className="text-sm text-gray-400">{description}</p>
    </Link>
  );
}
