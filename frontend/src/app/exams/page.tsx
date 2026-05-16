'use client';

import { useState, useEffect, useCallback } from 'react';
import {
  FileText, Plus, Eye, Lock, Unlock, PauseCircle, XCircle,
  RefreshCw, Search, Clock, Users, CheckCircle, AlertTriangle
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/providers/auth-provider';
import type { Exam } from '@/types';

const statusConfig: Record<string, { label: string; color: string; bg: string }> = {
  CREATED: { label: 'Created', color: 'text-gray-400', bg: 'bg-gray-800' },
  UPLOADED: { label: 'Uploaded', color: 'text-blue-400', bg: 'bg-blue-900/30' },
  PENDING_APPROVAL: { label: 'Pending', color: 'text-amber-400', bg: 'bg-amber-900/30' },
  APPROVED: { label: 'Approved', color: 'text-emerald-400', bg: 'bg-emerald-900/30' },
  RELEASED: { label: 'Released', color: 'text-green-400', bg: 'bg-green-900/30' },
  FROZEN: { label: 'Frozen', color: 'text-red-400', bg: 'bg-red-900/30' },
  CANCELLED: { label: 'Cancelled', color: 'text-gray-500', bg: 'bg-gray-800' },
};

export default function ExamsPage() {
  const { user } = useAuth();
  const [exams, setExams] = useState<Exam[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<string>('all');
  const [showCreate, setShowCreate] = useState(false);
  const [showAction, setShowAction] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [newExam, setNewExam] = useState({ examId: '', name: '', unlockTime: '', requiredApprovals: 3 });
  const [error, setError] = useState('');

  const fetchExams = useCallback(async () => {
    try {
      const data = await api.get<{ exams: Exam[]; pagination: { total: number } }>('/api/exams');
      setExams(data.exams || []);
    } catch (err) {
      console.error('Failed to fetch exams:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchExams(); }, [fetchExams]);

  const filtered = exams.filter(e => {
    const matchSearch = e.name.toLowerCase().includes(search.toLowerCase()) || e.examId.toLowerCase().includes(search.toLowerCase());
    const matchFilter = filter === 'all' || e.status === filter;
    return matchSearch && matchFilter;
  });

  const createExam = async () => {
    setActionLoading(true);
    try {
      await api.post('/api/exams', {
        ...newExam,
        unlockTime: new Date(newExam.unlockTime).toISOString(),
      });
      setShowCreate(false);
      setNewExam({ examId: '', name: '', unlockTime: '', requiredApprovals: 3 });
      fetchExams();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create exam');
    } finally {
      setActionLoading(false);
    }
  };

  const examAction = async (id: string, action: string, body?: unknown) => {
    setActionLoading(true);
    try {
      await api.post(`/api/exams/${id}/${action}`, body || {});
      setShowAction(null);
      fetchExams();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setActionLoading(false);
    }
  };

  const isAdmin = user?.role === 'ADMIN';

  return (
    <div className="p-6 lg:p-8">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-bold">Examinations</h1>
          <p className="text-sm text-gray-400">Manage exam lifecycle and approvals</p>
        </div>
        {isAdmin && (
          <button
            onClick={() => setShowCreate(true)}
            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 rounded-lg text-sm font-medium flex items-center gap-2"
          >
            <Plus className="w-4 h-4" />
            New Exam
          </button>
        )}
      </div>

      {error && (
        <div className="mb-4 p-3 bg-red-900/20 border border-red-900/50 rounded-lg text-red-400 text-sm flex items-center gap-2">
          <AlertTriangle className="w-4 h-4" />
          {error}
          <button onClick={() => setError('')} className="ml-auto text-xs underline">Dismiss</button>
        </div>
      )}

      <div className="bg-gray-900 rounded-xl border border-gray-800">
        <div className="p-4 border-b border-gray-800 flex flex-col sm:flex-row gap-3 items-start sm:items-center justify-between">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search exams..."
              className="w-full bg-gray-800 border border-gray-700 rounded-lg pl-10 pr-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>
          <div className="flex gap-1">
            {['all', 'CREATED', 'UPLOADED', 'PENDING_APPROVAL', 'APPROVED', 'RELEASED', 'FROZEN'].map(s => (
              <button
                key={s}
                onClick={() => setFilter(s)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors ${
                  filter === s ? 'bg-emerald-600 text-white' : 'bg-gray-800 text-gray-400 hover:bg-gray-700'
                }`}
              >
                {s === 'all' ? 'All' : statusConfig[s]?.label || s}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="text-center py-12 text-gray-500">Loading...</div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-12 text-gray-500">No exams found</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-gray-800">
                  <th className="text-left py-3 px-4 text-xs font-medium text-gray-500">Exam ID</th>
                  <th className="text-left py-3 px-4 text-xs font-medium text-gray-500">Name</th>
                  <th className="text-left py-3 px-4 text-xs font-medium text-gray-500">Status</th>
                  <th className="text-left py-3 px-4 text-xs font-medium text-gray-500">Approvals</th>
                  <th className="text-left py-3 px-4 text-xs font-medium text-gray-500">Unlock</th>
                  <th className="text-left py-3 px-4 text-xs font-medium text-gray-500">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map(exam => {
                  const cfg = statusConfig[exam.status] || statusConfig.CREATED;
                  return (
                    <tr key={exam.id} className="border-b border-gray-800 hover:bg-gray-800/50">
                      <td className="py-3 px-4 font-mono text-sm text-emerald-400">{exam.examId}</td>
                      <td className="py-3 px-4 text-sm">{exam.name}</td>
                      <td className="py-3 px-4">
                        <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium ${cfg.bg} ${cfg.color}`}>
                          {cfg.label}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-sm text-gray-400">
                        <div className="flex items-center gap-1">
                          <Users className="w-3 h-3" />
                          {exam.approvedCount}/{exam.requiredApprovals}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-sm text-gray-400">
                        <div className="flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {new Date(exam.unlockTime).toLocaleDateString()}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          {isAdmin && exam.status === 'CREATED' && (
                            <button onClick={() => setShowAction(exam.id)} className="text-xs text-blue-400 hover:text-blue-300">Upload</button>
                          )}
                          {isAdmin && exam.status === 'UPLOADED' && (
                            <button onClick={() => examAction(exam.id, 'request-approval')} className="text-xs text-amber-400 hover:text-amber-300">Request Approval</button>
                          )}
                          {isAdmin && exam.status === 'APPROVED' && (
                            <button onClick={() => examAction(exam.id, 'release')} className="text-xs text-emerald-400 hover:text-emerald-300">Release</button>
                          )}
                          {isAdmin && (exam.status === 'APPROVED' || exam.status === 'RELEASED') && (
                            <button onClick={() => examAction(exam.id, 'freeze', { reason: 'Emergency freeze' })} className="text-xs text-red-400 hover:text-red-300">Freeze</button>
                          )}
                          {isAdmin && exam.status === 'FROZEN' && (
                            <button onClick={() => examAction(exam.id, 'unfreeze')} className="text-xs text-emerald-400 hover:text-emerald-300">Unfreeze</button>
                          )}
                          {isAdmin && exam.status !== 'RELEASED' && (
                            <button onClick={() => examAction(exam.id, 'cancel', { reason: 'Cancelled by admin' })} className="text-xs text-gray-500 hover:text-gray-400">Cancel</button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showCreate && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50">
          <div className="bg-gray-900 rounded-xl border border-gray-800 p-6 w-full max-w-md">
            <h3 className="text-lg font-semibold mb-4">Create New Exam</h3>
            <div className="space-y-4">
              <input
                type="text"
                value={newExam.examId}
                onChange={(e) => setNewExam(p => ({ ...p, examId: e.target.value }))}
                placeholder="Exam ID (e.g., MATH-2026-001)"
                className="w-full bg-gray-800 border border-gray-700 rounded-lg px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              <input
                type="text"
                value={newExam.name}
                onChange={(e) => setNewExam(p => ({ ...p, name: e.target.value }))}
                placeholder="Exam Name"
                className="w-full bg-gray-800 border border-gray-700 rounded-lg px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              <input
                type="datetime-local"
                value={newExam.unlockTime}
                onChange={(e) => setNewExam(p => ({ ...p, unlockTime: e.target.value }))}
                className="w-full bg-gray-800 border border-gray-700 rounded-lg px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              <input
                type="number"
                value={newExam.requiredApprovals}
                onChange={(e) => setNewExam(p => ({ ...p, requiredApprovals: parseInt(e.target.value) }))}
                min={1}
                max={9}
                className="w-full bg-gray-800 border border-gray-700 rounded-lg px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
            <div className="flex gap-3 mt-6">
              <button onClick={() => setShowCreate(false)} className="flex-1 px-4 py-2 bg-gray-800 hover:bg-gray-700 rounded-lg text-sm">Cancel</button>
              <button onClick={createExam} disabled={actionLoading} className="flex-1 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-700 rounded-lg text-sm">
                {actionLoading ? 'Creating...' : 'Create'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
