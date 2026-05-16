'use client';

import { useState, useEffect, useCallback } from 'react';
import {
  Shield, Key, Users, AlertTriangle, Clock, CheckCircle, XCircle,
  RefreshCw, Plus, Wallet, Search, Timer, RotateCcw
} from 'lucide-react';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';
const API = {
  users: (role?: string) => `${API_URL}/api/auth/users${role ? `?role=${role}` : ''}`,
  provision: `${API_URL}/api/auth/provision`,
  substitutions: `${API_URL}/api/spa/substitutions`,
  requestSubstitution: `${API_URL}/api/spa/authority/substitution`,
  executeSubstitution: (id: string) => `${API_URL}/api/spa/authority/substitution/${id}/execute`,
  cancelSubstitution: (id: string) => `${API_URL}/api/spa/authority/substitution/${id}/cancel`,
};

interface Authority {
  id: string;
  name: string;
  email: string;
  walletAddress: string | null;
  isActive: boolean;
  role: string;
  shamirShareIndex: number | null;
  hsmStatus: 'connected' | 'disconnected' | 'unknown';
  lastKeyDelivery: string | null;
}

interface SubstitutionRequest {
  id: string;
  oldAuthority: string;
  newAuthority: string;
  reason: string;
  requestedAt: string;
  executeAfter: string;
  executed: boolean;
  cancelled: boolean;
}

export default function AuthorityManagementPage() {
  const [authorities, setAuthorities] = useState<Authority[]>([]);
  const [substitutions, setSubstitutions] = useState<SubstitutionRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [showAddModal, setShowAddModal] = useState(false);
  const [showSubstitutionModal, setShowSubstitutionModal] = useState(false);
  const [selectedAuthority, setSelectedAuthority] = useState<Authority | null>(null);
  const [newAuthority, setNewAuthority] = useState({ name: '', email: '', walletAddress: '' });
  const [substitutionForm, setSubstitutionForm] = useState({ oldId: '', newWallet: '', reason: '' });
  const [submitting, setSubmitting] = useState(false);

  const fetchData = useCallback(async () => {
    try {
      const [authRes, subRes] = await Promise.all([
        fetch(API.users('AUTHORITY')),
        fetch(API.substitutions).catch(() => null),
      ]);

      if (authRes.ok) {
        const data = await authRes.json();
        setAuthorities(data.users || []);
      }

      if (subRes?.ok) {
        const data = await subRes.json();
        setSubstitutions(data.substitutions || []);
      }
    } catch (error) {
      console.error('Failed to fetch authorities:', error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const filteredAuthorities = authorities.filter(a =>
    a.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
    a.email.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const addAuthority = async () => {
    if (!newAuthority.name || !newAuthority.email) return;
    setSubmitting(true);

    try {
      const response = await fetch(API.provision, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...newAuthority,
          role: 'AUTHORITY',
        }),
      });

      if (response.ok) {
        setShowAddModal(false);
        setNewAuthority({ name: '', email: '', walletAddress: '' });
        fetchData();
      }
    } catch (error) {
      console.error('Failed to add authority:', error);
    } finally {
      setSubmitting(false);
    }
  };

  const requestSubstitution = async () => {
    if (!substitutionForm.oldId || !substitutionForm.newWallet || !substitutionForm.reason) return;
    setSubmitting(true);

    try {
      const response = await fetch(API.requestSubstitution, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(substitutionForm),
      });

      if (response.ok) {
        setShowSubstitutionModal(false);
        setSubstitutionForm({ oldId: '', newWallet: '', reason: '' });
        fetchData();
      }
    } catch (error) {
      console.error('Failed to request substitution:', error);
    } finally {
      setSubmitting(false);
    }
  };

  const executeSubstitution = async (requestId: string) => {
    try {
      const response = await fetch(API.executeSubstitution(requestId), {
        method: 'POST',
      });

      if (response.ok) {
        fetchData();
      }
    } catch (error) {
      console.error('Failed to execute substitution:', error);
    }
  };

  const cancelSubstitution = async (requestId: string) => {
    try {
      const response = await fetch(API.cancelSubstitution(requestId), {
        method: 'POST',
      });

      if (response.ok) {
        fetchData();
      }
    } catch (error) {
      console.error('Failed to cancel substitution:', error);
    }
  };

  const getTimeUntilExecution = (executeAfter: string) => {
    const target = new Date(executeAfter).getTime();
    const now = Date.now();
    const diff = target - now;

    if (diff <= 0) return 'Ready to execute';

    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
    return `${days}d ${hours}h remaining`;
  };

  const isExecutable = (executeAfter: string) => {
    return Date.now() >= new Date(executeAfter).getTime();
  };

  return (
    <div className="min-h-screen bg-gray-950 text-white">
      <header className="bg-gray-900 border-b border-gray-800 px-6 py-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Key className="w-6 h-6 text-emerald-400" />
            <div>
              <h1 className="text-lg font-semibold">Authority & Key Management</h1>
              <p className="text-xs text-gray-400">M-of-N Shamir Shares & Emergency Rotation</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={fetchData}
              className="px-3 py-2 bg-gray-800 hover:bg-gray-700 rounded-lg text-sm flex items-center gap-2"
            >
              <RefreshCw className="w-4 h-4" />
              Refresh
            </button>
            <button
              onClick={() => setShowAddModal(true)}
              className="px-3 py-2 bg-emerald-600 hover:bg-emerald-700 rounded-lg text-sm flex items-center gap-2"
            >
              <Plus className="w-4 h-4" />
              Add Authority
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-6 py-8">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-6 mb-8">
          <div className="bg-gray-900 rounded-xl border border-gray-800 p-6">
            <div className="flex items-center gap-3">
              <Users className="w-5 h-5 text-blue-400" />
              <div>
                <p className="text-sm text-gray-400">Total Authorities</p>
                <p className="text-2xl font-bold">{authorities.length}</p>
              </div>
            </div>
          </div>
          <div className="bg-gray-900 rounded-xl border border-gray-800 p-6">
            <div className="flex items-center gap-3">
              <CheckCircle className="w-5 h-5 text-emerald-400" />
              <div>
                <p className="text-sm text-gray-400">HSM Connected</p>
                <p className="text-2xl font-bold">{authorities.filter(a => a.hsmStatus === 'connected').length}</p>
              </div>
            </div>
          </div>
          <div className="bg-gray-900 rounded-xl border border-gray-800 p-6">
            <div className="flex items-center gap-3">
              <Shield className="w-5 h-5 text-purple-400" />
              <div>
                <p className="text-sm text-gray-400">Shares Distributed</p>
                <p className="text-2xl font-bold">{authorities.filter(a => a.shamirShareIndex).length}</p>
              </div>
            </div>
          </div>
          <div className="bg-gray-900 rounded-xl border border-gray-800 p-6">
            <div className="flex items-center gap-3">
              <Clock className="w-5 h-5 text-amber-400" />
              <div>
                <p className="text-sm text-gray-400">Pending Substitutions</p>
                <p className="text-2xl font-bold">{substitutions.filter(s => !s.executed && !s.cancelled).length}</p>
              </div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          <div className="lg:col-span-2">
            <div className="bg-gray-900 rounded-xl border border-gray-800">
              <div className="px-6 py-4 border-b border-gray-800 flex items-center justify-between">
                <h2 className="text-lg font-semibold">Authority Registry</h2>
                <div className="relative">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Search..."
                    className="pl-9 pr-4 py-2 bg-gray-800 border border-gray-700 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              {loading ? (
                <div className="text-center py-12 text-gray-500">Loading...</div>
              ) : filteredAuthorities.length === 0 ? (
                <div className="text-center py-12 text-gray-500">No authorities found</div>
              ) : (
                <div className="divide-y divide-gray-800">
                  {filteredAuthorities.map(auth => (
                    <div key={auth.id} className="px-6 py-4 hover:bg-gray-800/50">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-4">
                          <div className={`w-10 h-10 rounded-full flex items-center justify-center ${
                            auth.isActive ? 'bg-emerald-900/50 text-emerald-400' : 'bg-red-900/50 text-red-400'
                          }`}>
                            <Users className="w-5 h-5" />
                          </div>
                          <div>
                            <h3 className="font-medium">{auth.name}</h3>
                            <p className="text-sm text-gray-400">{auth.email}</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-4">
                          <div className="text-right">
                            <div className="flex items-center gap-2">
                              <Wallet className="w-3 h-3 text-gray-500" />
                              <span className="text-xs font-mono text-gray-400">
                                {auth.walletAddress ? `${auth.walletAddress.slice(0, 6)}...${auth.walletAddress.slice(-4)}` : 'Not linked'}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 mt-1">
                              <Shield className="w-3 h-3 text-gray-500" />
                              <span className="text-xs text-gray-400">
                                Share #{auth.shamirShareIndex || 'N/A'}
                              </span>
                            </div>
                          </div>
                          <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                            auth.hsmStatus === 'connected' ? 'bg-emerald-900/50 text-emerald-400' :
                            auth.hsmStatus === 'disconnected' ? 'bg-red-900/50 text-red-400' :
                            'bg-gray-800 text-gray-500'
                          }`}>
                            {auth.hsmStatus}
                          </span>
                          <button
                            onClick={() => { setSelectedAuthority(auth); setShowSubstitutionModal(true); }}
                            className="text-xs text-amber-400 hover:text-amber-300"
                          >
                            Rotate
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div>
            <div className="bg-gray-900 rounded-xl border border-gray-800 p-6">
              <h3 className="text-lg font-semibold mb-4 flex items-center gap-2">
                <Timer className="w-5 h-5 text-amber-400" />
                Pending Substitutions
              </h3>

              {substitutions.filter(s => !s.executed && !s.cancelled).length === 0 ? (
                <p className="text-sm text-gray-500">No pending substitutions</p>
              ) : (
                <div className="space-y-4">
                  {substitutions.filter(s => !s.executed && !s.cancelled).map(sub => (
                    <div key={sub.id} className="bg-gray-800 rounded-lg p-4">
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-mono text-gray-400">{sub.id.slice(0, 8)}...</span>
                        <span className={`text-xs font-medium ${
                          isExecutable(sub.executeAfter) ? 'text-emerald-400' : 'text-amber-400'
                        }`}>
                          {getTimeUntilExecution(sub.executeAfter)}
                        </span>
                      </div>
                      <p className="text-sm mb-1">
                        <span className="text-gray-400">From:</span> {sub.oldAuthority.slice(0, 10)}...
                      </p>
                      <p className="text-sm mb-2">
                        <span className="text-gray-400">To:</span> {sub.newAuthority.slice(0, 10)}...
                      </p>
                      <p className="text-xs text-gray-500 mb-3">{sub.reason}</p>
                      <div className="flex gap-2">
                        {isExecutable(sub.executeAfter) && (
                          <button
                            onClick={() => executeSubstitution(sub.id)}
                            className="flex-1 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 rounded text-xs"
                          >
                            Execute
                          </button>
                        )}
                        <button
                          onClick={() => cancelSubstitution(sub.id)}
                          className="flex-1 px-3 py-1.5 bg-gray-700 hover:bg-gray-600 rounded text-xs"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-gray-900 rounded-xl border border-gray-800 p-6 mt-6">
              <h3 className="text-lg font-semibold mb-4 flex items-center gap-2">
                <RotateCcw className="w-5 h-5 text-purple-400" />
                Emergency Threshold Override
              </h3>
              <p className="text-sm text-gray-400 mb-4">
                Reduce the M-of-N threshold for a specific exam if authorities are unavailable.
                This action is logged on-chain and requires ADMIN role.
              </p>
              <button className="w-full px-4 py-2 bg-purple-600 hover:bg-purple-700 rounded-lg text-sm">
                Configure Override
              </button>
            </div>
          </div>
        </div>
      </main>

      {showAddModal && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50">
          <div className="bg-gray-900 rounded-xl border border-gray-800 p-6 w-full max-w-md">
            <h3 className="text-lg font-semibold mb-4">Add New Authority</h3>
            <div className="space-y-4">
              <input
                type="text"
                value={newAuthority.name}
                onChange={(e) => setNewAuthority(prev => ({ ...prev, name: e.target.value }))}
                placeholder="Full name"
                className="w-full bg-gray-800 border border-gray-700 rounded-lg px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              <input
                type="email"
                value={newAuthority.email}
                onChange={(e) => setNewAuthority(prev => ({ ...prev, email: e.target.value }))}
                placeholder="Email address"
                className="w-full bg-gray-800 border border-gray-700 rounded-lg px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              <input
                type="text"
                value={newAuthority.walletAddress}
                onChange={(e) => setNewAuthority(prev => ({ ...prev, walletAddress: e.target.value }))}
                placeholder="Wallet address (0x...)"
                className="w-full bg-gray-800 border border-gray-700 rounded-lg px-4 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
            <div className="flex gap-3 mt-6">
              <button
                onClick={() => setShowAddModal(false)}
                className="flex-1 px-4 py-2 bg-gray-800 hover:bg-gray-700 rounded-lg text-sm"
              >
                Cancel
              </button>
              <button
                onClick={addAuthority}
                disabled={submitting}
                className="flex-1 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-700 rounded-lg text-sm"
              >
                {submitting ? 'Adding...' : 'Add Authority'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showSubstitutionModal && selectedAuthority && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50">
          <div className="bg-gray-900 rounded-xl border border-gray-800 p-6 w-full max-w-md">
            <h3 className="text-lg font-semibold mb-4 flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-amber-400" />
              Emergency Authority Substitution
            </h3>
            <p className="text-sm text-gray-400 mb-4">
              This will initiate a 14-day time-lock before the substitution can be executed.
              The change is logged on-chain and requires ADMIN approval.
            </p>
            <div className="space-y-4">
              <div className="bg-gray-800 rounded-lg p-3">
                <p className="text-xs text-gray-500">Replacing</p>
                <p className="text-sm font-medium">{selectedAuthority.name}</p>
                <p className="text-xs font-mono text-gray-400">{selectedAuthority.walletAddress}</p>
              </div>
              <input
                type="text"
                value={substitutionForm.newWallet}
                onChange={(e) => setSubstitutionForm(prev => ({ ...prev, newWallet: e.target.value }))}
                placeholder="New authority wallet address (0x...)"
                className="w-full bg-gray-800 border border-gray-700 rounded-lg px-4 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-amber-500"
              />
              <textarea
                value={substitutionForm.reason}
                onChange={(e) => setSubstitutionForm(prev => ({ ...prev, reason: e.target.value }))}
                placeholder="Reason for substitution (required for audit trail)"
                className="w-full bg-gray-800 border border-gray-700 rounded-lg px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500 resize-none h-20"
              />
            </div>
            <div className="flex gap-3 mt-6">
              <button
                onClick={() => setShowSubstitutionModal(false)}
                className="flex-1 px-4 py-2 bg-gray-800 hover:bg-gray-700 rounded-lg text-sm"
              >
                Cancel
              </button>
              <button
                onClick={requestSubstitution}
                disabled={submitting}
                className="flex-1 px-4 py-2 bg-amber-600 hover:bg-amber-700 disabled:bg-gray-700 rounded-lg text-sm"
              >
                {submitting ? 'Submitting...' : 'Request Substitution'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
