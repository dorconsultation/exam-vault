'use client';

import { useState, useEffect, useCallback } from 'react';
import {
  Shield, Printer, Activity, CheckCircle, XCircle, AlertTriangle,
  RefreshCw, Play, HardDrive, Server, Clock, Search, Plus
} from 'lucide-react';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';
const API = {
  centers: `${API_URL}/api/spa/centers`,
  dryRuns: `${API_URL}/api/spa/hardware-dry-runs`,
  dryRun: (id: string) => `${API_URL}/api/spa/hardware-dry-runs/${id}`,
  tpmBaseline: `${API_URL}/api/spa/tpm/baseline`,
  hardwareDryRun: `${API_URL}/api/spa/hardware-dry-run`,
};

interface SpaAgent {
  id: string;
  agentId: string;
  centerId: string;
  name: string;
  isActive: boolean;
  tpmPublicKey: string | null;
  lastSeenAt: string | null;
  dryRunStatus: 'PASSED' | 'FAILED' | 'TESTING' | 'EXPIRED' | 'NONE';
  pcrBaselineRegistered: boolean;
}

interface PcrBaseline {
  [index: number]: string;
}

export default function FleetManagementPage() {
  const [agents, setAgents] = useState<SpaAgent[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedAgent, setSelectedAgent] = useState<SpaAgent | null>(null);
  const [showBaselineModal, setShowBaselineModal] = useState(false);
  const [showDryRunModal, setShowDryRunModal] = useState(false);
  const [newBaseline, setNewBaseline] = useState<PcrBaseline>({});
  const [dryRunTarget, setDryRunTarget] = useState<SpaAgent | null>(null);
  const [dryRunStatus, setDryRunStatus] = useState<'idle' | 'running' | 'passed' | 'failed'>('idle');
  const [dryRunTelemetry, setDryRunTelemetry] = useState<string>('');
  const [filter, setFilter] = useState<'all' | 'active' | 'inactive' | 'failed'>('all');

  const fetchAgents = useCallback(async () => {
    try {
      const [centersRes, dryRunsRes] = await Promise.all([
        fetch(API.centers),
        fetch(API.dryRuns).catch(() => null),
      ]);

      if (centersRes.ok) {
        const data = await centersRes.json();
        const centers = data.centers || [];

        const mappedAgents: SpaAgent[] = [];
        for (const center of centers) {
          mappedAgents.push({
            id: center.id,
            agentId: center.centerId,
            centerId: center.centerId,
            name: center.name,
            isActive: center.isActive,
            tpmPublicKey: center.tpmPublicKey,
            lastSeenAt: center.lastSeenAt,
            dryRunStatus: 'NONE',
            pcrBaselineRegistered: false,
          });
        }

        if (dryRunsRes?.ok) {
          const dryRuns = await dryRunsRes.json();
          for (const dr of dryRuns) {
            const agent = mappedAgents.find(a => a.agentId === dr.agentId);
            if (agent) {
              agent.dryRunStatus = dr.status;
            }
          }
        }

        setAgents(mappedAgents);
      }
    } catch (error) {
      console.error('Failed to fetch fleet:', error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAgents();
  }, [fetchAgents]);

  const filteredAgents = agents.filter(agent => {
    const matchesSearch = agent.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      agent.agentId.toLowerCase().includes(searchTerm.toLowerCase());

    if (filter === 'active') return matchesSearch && agent.isActive;
    if (filter === 'inactive') return matchesSearch && !agent.isActive;
    if (filter === 'failed') return matchesSearch && agent.dryRunStatus === 'FAILED';
    return matchesSearch;
  });

  const registerPcrBaseline = async () => {
    try {
      const response = await fetch(API.tpmBaseline, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          agentId: selectedAgent?.agentId,
          baseline: newBaseline,
        }),
      });

      if (response.ok) {
        alert('PCR baseline registered successfully');
        setShowBaselineModal(false);
        fetchAgents();
      }
    } catch (error) {
      console.error('Failed to register baseline:', error);
    }
  };

  const executeDryRun = async () => {
    if (!dryRunTarget) return;

    setDryRunStatus('running');
    setDryRunTelemetry('');

    try {
      const response = await fetch(API.hardwareDryRun, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          centerId: dryRunTarget.centerId,
          agentId: dryRunTarget.agentId,
          printerDevice: '/dev/usb/lp0',
        }),
      });

      if (response.ok) {
        setDryRunTelemetry('Dry-run command sent to SPA...\nWaiting for SPA to poll and print test pattern...');

        const pollInterval = setInterval(async () => {
          try {
            const statusRes = await fetch(API.dryRun(dryRunTarget.id));
            if (statusRes.ok) {
              const data = await statusRes.json();
              if (data.status === 'PASSED' || data.status === 'FAILED') {
                clearInterval(pollInterval);
                setDryRunStatus(data.status === 'PASSED' ? 'passed' : 'failed');
                setDryRunTelemetry(prev => prev + `\n\nResult: ${data.status}\nTelemetry: ${data.telemetryData || 'N/A'}`);
              } else {
                setDryRunTelemetry(prev => prev + '\nSPA still executing...');
              }
            }
          } catch {
            setDryRunTelemetry(prev => prev + '\nPolling...');
          }
        }, 3000);
      }
    } catch (error) {
      setDryRunStatus('failed');
      setDryRunTelemetry(`Error: ${error}`);
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'PASSED': return <CheckCircle className="w-4 h-4 text-emerald-400" />;
      case 'FAILED': return <XCircle className="w-4 h-4 text-red-400" />;
      case 'TESTING': return <RefreshCw className="w-4 h-4 text-amber-400 animate-spin" />;
      default: return <AlertTriangle className="w-4 h-4 text-gray-500" />;
    }
  };

  return (
    <div className="min-h-screen bg-gray-950 text-white">
      <header className="bg-gray-900 border-b border-gray-800 px-6 py-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Server className="w-6 h-6 text-emerald-400" />
            <div>
              <h1 className="text-lg font-semibold">Hardware Fleet Manager</h1>
              <p className="text-xs text-gray-400">SPA Registry & Dry-Run Telemetry</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={fetchAgents}
              className="px-3 py-2 bg-gray-800 hover:bg-gray-700 rounded-lg text-sm flex items-center gap-2"
            >
              <RefreshCw className="w-4 h-4" />
              Refresh
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-6 py-8">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-6 mb-8">
          <div className="bg-gray-900 rounded-xl border border-gray-800 p-6">
            <div className="flex items-center gap-3">
              <Printer className="w-5 h-5 text-blue-400" />
              <div>
                <p className="text-sm text-gray-400">Total SPAs</p>
                <p className="text-2xl font-bold">{agents.length}</p>
              </div>
            </div>
          </div>
          <div className="bg-gray-900 rounded-xl border border-gray-800 p-6">
            <div className="flex items-center gap-3">
              <CheckCircle className="w-5 h-5 text-emerald-400" />
              <div>
                <p className="text-sm text-gray-400">Active</p>
                <p className="text-2xl font-bold">{agents.filter(a => a.isActive).length}</p>
              </div>
            </div>
          </div>
          <div className="bg-gray-900 rounded-xl border border-gray-800 p-6">
            <div className="flex items-center gap-3">
              <Shield className="w-5 h-5 text-purple-400" />
              <div>
                <p className="text-sm text-gray-400">PCR Baselines</p>
                <p className="text-2xl font-bold">{agents.filter(a => a.pcrBaselineRegistered).length}</p>
              </div>
            </div>
          </div>
          <div className="bg-gray-900 rounded-xl border border-gray-800 p-6">
            <div className="flex items-center gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-400" />
              <div>
                <p className="text-sm text-gray-400">Failed Dry-Runs</p>
                <p className="text-2xl font-bold">{agents.filter(a => a.dryRunStatus === 'FAILED').length}</p>
              </div>
            </div>
          </div>
        </div>

        <div className="bg-gray-900 rounded-xl border border-gray-800">
          <div className="px-6 py-4 border-b border-gray-800 flex items-center justify-between">
            <h2 className="text-lg font-semibold">Print Agent Fleet</h2>
            <div className="flex items-center gap-3">
              <div className="relative">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search agents..."
                  className="pl-9 pr-4 py-2 bg-gray-800 border border-gray-700 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
              <div className="flex gap-1">
                {(['all', 'active', 'inactive', 'failed'] as const).map(f => (
                  <button
                    key={f}
                    onClick={() => setFilter(f)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors ${
                      filter === f ? 'bg-emerald-600 text-white' : 'bg-gray-800 text-gray-400 hover:bg-gray-700'
                    }`}
                  >
                    {f.charAt(0).toUpperCase() + f.slice(1)}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {loading ? (
            <div className="text-center py-12 text-gray-500">Loading fleet...</div>
          ) : filteredAgents.length === 0 ? (
            <div className="text-center py-12 text-gray-500">No agents found</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-gray-800">
                    <th className="text-left py-3 px-4 text-xs font-medium text-gray-500 uppercase">Agent ID</th>
                    <th className="text-left py-3 px-4 text-xs font-medium text-gray-500 uppercase">Name</th>
                    <th className="text-left py-3 px-4 text-xs font-medium text-gray-500 uppercase">Status</th>
                    <th className="text-left py-3 px-4 text-xs font-medium text-gray-500 uppercase">Dry-Run</th>
                    <th className="text-left py-3 px-4 text-xs font-medium text-gray-500 uppercase">TPM</th>
                    <th className="text-left py-3 px-4 text-xs font-medium text-gray-500 uppercase">Last Seen</th>
                    <th className="text-left py-3 px-4 text-xs font-medium text-gray-500 uppercase">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredAgents.map(agent => (
                    <tr key={agent.id} className="border-b border-gray-800 hover:bg-gray-800/50">
                      <td className="py-3 px-4 font-mono text-sm text-emerald-400">{agent.agentId}</td>
                      <td className="py-3 px-4 text-sm">{agent.name}</td>
                      <td className="py-3 px-4">
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium ${
                          agent.isActive ? 'bg-emerald-900/50 text-emerald-400' : 'bg-red-900/50 text-red-400'
                        }`}>
                          {agent.isActive ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          {getStatusIcon(agent.dryRunStatus)}
                          <span className="text-xs text-gray-400">{agent.dryRunStatus}</span>
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        {agent.tpmPublicKey ? (
                          <span className="text-xs text-gray-400 font-mono">{agent.tpmPublicKey.slice(0, 16)}...</span>
                        ) : (
                          <span className="text-xs text-red-400">Not registered</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs text-gray-400">
                        {agent.lastSeenAt ? new Date(agent.lastSeenAt).toLocaleString() : 'Never'}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => { setSelectedAgent(agent); setShowBaselineModal(true); }}
                            className="text-xs text-purple-400 hover:text-purple-300"
                          >
                            PCR Baseline
                          </button>
                          <button
                            onClick={() => { setDryRunTarget(agent); setDryRunStatus('idle'); setDryRunTelemetry(''); setShowDryRunModal(true); }}
                            className="text-xs text-emerald-400 hover:text-emerald-300"
                          >
                            Dry-Run
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </main>

      {showBaselineModal && selectedAgent && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50">
          <div className="bg-gray-900 rounded-xl border border-gray-800 p-6 w-full max-w-lg">
            <h3 className="text-lg font-semibold mb-4">Register PCR Baseline - {selectedAgent.name}</h3>
            <p className="text-sm text-gray-400 mb-4">
              Enter the known-good PCR values measured during system provisioning.
              These will be used to validate TPM attestation.
            </p>
            <div className="space-y-3 max-h-64 overflow-y-auto mb-4">
              {[0, 1, 2, 3, 4, 5, 6, 7].map(i => (
                <div key={i} className="flex items-center gap-3">
                  <label className="text-xs text-gray-500 w-12">PCR {i}</label>
                  <input
                    type="text"
                    value={newBaseline[i] || ''}
                    onChange={(e) => setNewBaseline(prev => ({ ...prev, [i]: e.target.value }))}
                    placeholder="0x0000..."
                    className="flex-1 bg-gray-800 border border-gray-700 rounded px-3 py-2 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-purple-500"
                  />
                </div>
              ))}
            </div>
            <div className="flex gap-3">
              <button
                onClick={() => setShowBaselineModal(false)}
                className="flex-1 px-4 py-2 bg-gray-800 hover:bg-gray-700 rounded-lg text-sm"
              >
                Cancel
              </button>
              <button
                onClick={registerPcrBaseline}
                className="flex-1 px-4 py-2 bg-purple-600 hover:bg-purple-700 rounded-lg text-sm"
              >
                Register Baseline
              </button>
            </div>
          </div>
        </div>
      )}

      {showDryRunModal && dryRunTarget && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50">
          <div className="bg-gray-900 rounded-xl border border-gray-800 p-6 w-full max-w-lg">
            <h3 className="text-lg font-semibold mb-4">Hardware Dry-Run - {dryRunTarget.name}</h3>

            {dryRunStatus === 'idle' && (
              <>
                <p className="text-sm text-gray-400 mb-4">
                  This will send a test pattern to the SPA for printing. The SPA will print a non-sensitive
                  certification page and report telemetry back.
                </p>
                <div className="flex gap-3">
                  <button
                    onClick={() => setShowDryRunModal(false)}
                    className="flex-1 px-4 py-2 bg-gray-800 hover:bg-gray-700 rounded-lg text-sm"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={executeDryRun}
                    className="flex-1 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 rounded-lg text-sm flex items-center justify-center gap-2"
                  >
                    <Play className="w-4 h-4" />
                    Execute Dry-Run
                  </button>
                </div>
              </>
            )}

            {dryRunStatus === 'running' && (
              <div className="text-center py-8">
                <div className="inline-flex items-center gap-3 text-amber-400 mb-4">
                  <div className="w-6 h-6 border-2 border-amber-400 border-t-transparent rounded-full animate-spin" />
                  <span>Executing dry-run...</span>
                </div>
                <pre className="bg-gray-800 rounded-lg p-4 text-xs font-mono text-gray-400 text-left max-h-48 overflow-y-auto">
                  {dryRunTelemetry}
                </pre>
              </div>
            )}

            {(dryRunStatus === 'passed' || dryRunStatus === 'failed') && (
              <div className="text-center py-8">
                {dryRunStatus === 'passed' ? (
                  <CheckCircle className="w-12 h-12 text-emerald-400 mx-auto mb-4" />
                ) : (
                  <XCircle className="w-12 h-12 text-red-400 mx-auto mb-4" />
                )}
                <h4 className="text-lg font-semibold mb-2">
                  {dryRunStatus === 'passed' ? 'Dry-Run Passed' : 'Dry-Run Failed'}
                </h4>
                <pre className="bg-gray-800 rounded-lg p-4 text-xs font-mono text-gray-400 text-left max-h-48 overflow-y-auto mb-4">
                  {dryRunTelemetry}
                </pre>
                <button
                  onClick={() => setShowDryRunModal(false)}
                  className="px-6 py-2 bg-gray-800 hover:bg-gray-700 rounded-lg text-sm"
                >
                  Close
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
