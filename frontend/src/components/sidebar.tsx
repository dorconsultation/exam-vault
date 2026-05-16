'use client';

import { usePathname } from 'next/navigation';
import Link from 'next/link';
import {
  Shield, FileText, Printer, Server, Key, Search,
  AlertTriangle, Activity, LogOut, Menu, X
} from 'lucide-react';
import { useAuth } from '@/providers/auth-provider';
import { useState } from 'react';

const navItems = [
  { href: '/', label: 'Dashboard', icon: Shield, roles: ['ADMIN', 'AUTHORITY', 'AUDITOR', 'OPERATOR'] },
  { href: '/exams', label: 'Exams', icon: FileText, roles: ['ADMIN', 'AUTHORITY', 'AUDITOR'] },
  { href: '/print', label: 'Print Centers', icon: Printer, roles: ['ADMIN', 'OPERATOR'] },
  { href: '/ops/fleet', label: 'Fleet Manager', icon: Server, roles: ['ADMIN'] },
  { href: '/admin/authorities', label: 'Authorities', icon: Key, roles: ['ADMIN'] },
  { href: '/audit', label: 'Audit Logs', icon: Search, roles: ['ADMIN', 'AUDITOR'] },
  { href: '/anomaly', label: 'Anomalies', icon: AlertTriangle, roles: ['ADMIN', 'AUDITOR'] },
];

export function Sidebar() {
  const { user, logout } = useAuth();
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  if (!user) return null;

  const filteredItems = navItems.filter(item =>
    item.roles.includes(user.role)
  );

  const sidebarContent = (
    <div className="flex flex-col h-full bg-gray-900 border-r border-gray-800">
      <div className="p-4 border-b border-gray-800">
        <div className="flex items-center gap-3">
          <div className="bg-emerald-600 p-2 rounded-lg">
            <Shield className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="text-sm font-bold text-white">DOR Vault</h1>
            <p className="text-xs text-gray-500">{user.role}</p>
          </div>
        </div>
      </div>

      <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
        {filteredItems.map(item => {
          const isActive = pathname === item.href || (item.href !== '/' && pathname?.startsWith(item.href));
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                isActive
                  ? 'bg-emerald-600/10 text-emerald-400'
                  : 'text-gray-400 hover:bg-gray-800 hover:text-white'
              }`}
            >
              <item.icon className="w-4 h-4" />
              {item.label}
            </Link>
          );
        })}
      </nav>

      <div className="p-4 border-t border-gray-800">
        <div className="flex items-center justify-between">
          <div className="text-xs text-gray-500">
            <p className="text-white font-medium">{user.name}</p>
            <p>{user.email}</p>
          </div>
          <button
            onClick={logout}
            className="p-2 text-gray-500 hover:text-red-400 transition-colors"
            title="Logout"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Mobile toggle */}
      <button
        onClick={() => setMobileOpen(!mobileOpen)}
        className="lg:hidden fixed top-4 left-4 z-50 p-2 bg-gray-900 rounded-lg border border-gray-800 text-white"
      >
        {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
      </button>

      {/* Desktop sidebar */}
      <aside className="hidden lg:block w-64 fixed inset-y-0 left-0 z-40">
        {sidebarContent}
      </aside>

      {/* Mobile overlay */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-40">
          <div className="absolute inset-0 bg-black/50" onClick={() => setMobileOpen(false)} />
          <aside className="relative w-64 h-full">
            {sidebarContent}
          </aside>
        </div>
      )}
    </>
  );
}
