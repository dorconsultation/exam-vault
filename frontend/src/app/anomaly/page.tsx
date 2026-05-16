'use client';

import { useState, useEffect, useCallback } from 'react';
import { AlertTriangle, CheckCircle, RefreshCw, Search, Shield } from 'lucide-react';
import { api } from '@/lib/api';
import type { AnomalyAlert } from '@/types';

const severityConfig: Record<string, { color: string; bg: string; icon: typeof AlertTriangle }> = {
  LOW: { color: 'text-gray-400', bg: 'bg-gray-800', icon: Shield },
  MEDIUM: { color: 'text-amber-400', bg: 'bg-amber-900/30', icon: AlertTriangle },
  HIGH: { color: 'text-orange-400', bg: 'bg-orange-900/30', icon: AlertTriangle },
  CRITICAL: { color: 'text-red-400', bg: 'bg-red-900/30', icon: AlertTriangle },
};

export default function AnomalyPage() {
  const [alerts, setAlerts] = useState<AnomalyAlert[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterSeverity, setFilterSeverity] = useState('all');
  const [filterStatus, setFilterStatus] = useState('all');

  const fetchAlerts = useCallback(async () => {
    try {
      const data = await api.get<{ alerts: AnomalyAlert[] }>('/api/anomaly/alerts');
      setAlerts(data.alerts || []);
    } catch (err) {
      console.error('Failed to fetch alerts:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchAlerts(); }, [fetchAlerts]);

  const resolveAlert = async (id: string) => {
    try {
      await api.post(`/api/anomaly/alerts/${id}/resolve`, {});
      fetchAlerts();
    } catch (err) {
      console.error('Failed to resolve alert:', err);
    }
  };

  const filtered = alerts.filter(a => {
    const matchSearch = a.description.toLowerCase().includes(search.toLowerCase()) ||
      a.alertType.toLowerCase().includes(search.toLowerCase());
    const matchSeverity = filterSeverity === 'all' || a.severity === filterSeverity;
    const matchStatus = filterStatus === 'all' ||
      (filterStatus === 'resolved' && a.isResolved) ||
      (filterStatus === 'open' && !a.isResolved);
    return matchSearch && matchSeverity && matchStatus;
  });

  const stats = {
    total: alerts.length,
    open: alerts.filter(a => !a.isResolved).length,
    critical: alerts.filter(a => a.severity === 'CRITICAL' && !a.isResolved).length,
    resolved: alerts.filter(a => a.isResolved).length,
  };

  return (
    <div className="p-6 lg:p-8">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-bold">Anomaly Alerts</h1>
          <p className="text-sm text-gray-400">Security and integrity monitoring</p>
        </div>
        <button onClick={fetchAlerts} className="px-3 py-2 bg-gray-800 hover:bg-gray-700 rounded-lg text-sm flex items-center gap-2">
          <RefreshCw className="w-4 h-4" />
          Refresh
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-6">
        <div className="bg-gray-900 rounded-xl border border-gray-800 p-4">
          <p className="text-sm text-gray-400">Total Alerts</p>
          <p className="text-2xl font-bold">{stats.total}</p>
        </div>
        <div className="bg-gray-900 rounded-xl border border-gray-800 p-4">
          <p className="text-sm text-gray-400">Open</p>
          <p className="text-2xl font-bold text-amber-400">{stats.open}</p>
        </div>
        <div className="bg-gray-900 rounded-xl border border-gray-800 p-4">
          <p className="text-sm text-gray-400">Critical</p>
          <p className="text-2xl font-bold text-red-400">{stats.critical}</p>
        </div>
        <div className="bg-gray-900 rounded-xl border border-gray-800 p-4">
          <p className="text-sm text-gray-400">Resolved</p>
          <p className="text-2xl font-bold text-emerald-400">{stats.resolved}</p>
        </div>
      </div>

      <div className="bg-gray-900 rounded-xl border border-gray-800">
        <div className="p-4 border-b border-gray-800 flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search alerts..."
              className="w-full bg-gray-800 border border-gray-700 rounded-lg pl-10 pr-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>
          <select
            value={filterSeverity}
            onChange={(e) => setFilterSeverity(e.target.value)}
            className="bg-gray-800 border border-gray-700 rounded-lg px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
          >
            <option value="all">All Severities</option>
            <option value="CRITICAL">Critical</option>
            <option value="HIGH">High</option>
            <option value="MEDIUM">Medium</option>
            <option value="LOW">Low</option>
          </select>
          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="bg-gray-800 border border-gray-700 rounded-lg px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
          >
            <option value="all">All Status</option>
            <option value="open">Open</option>
            <option value="resolved">Resolved</option>
          </select>
        </div>

        {loading ? (
          <div className="text-center py-12 text-gray-500">Loading...</div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-12 text-gray-500">No alerts found</div>
        ) : (
          <div className="divide-y divide-gray-800">
            {filtered.map(alert => {
              const cfg = severityConfig[alert.severity] || severityConfig.LOW;
              return (
                <div key={alert.id} className="px-6 py-4 hover:bg-gray-800/50">
                  <div className="flex items-start gap-4">
                    <div className={`p-2 rounded-lg ${cfg.bg}`}>
                      <cfg.icon className={`w-4 h-4 ${cfg.color}`} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <span className="text-sm font-medium text-white">{alert.alertType}</span>
                        <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${cfg.bg} ${cfg.color}`}>
                          {alert.severity}
                        </span>
                        {alert.isResolved && (
                          <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-900/30 text-emerald-400 flex items-center gap-1">
                            <CheckCircle className="w-3 h-3" />
                            Resolved
                          </span>
                        )}
                      </div>
                      <p className="text-sm text-gray-400">{alert.description}</p>
                      <p className="text-xs text-gray-500 mt-1">
                        {new Date(alert.createdAt).toLocaleString()}
                      </p>
                    </div>
                    {!alert.isResolved && (
                      <button
                        onClick={() => resolveAlert(alert.id)}
                        className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 rounded-lg text-xs font-medium"
                      >
                        Resolve
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
