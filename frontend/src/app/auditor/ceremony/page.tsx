'use client';

import { useState, useCallback, useEffect, useRef } from 'react';
import { Shield, Eye, AlertTriangle, CheckCircle, XCircle, Clock, Lock, Download, FileText } from 'lucide-react';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';
const API = {
  verificationSample: (token: string) => `${API_URL}/api/spa/verification-sample/${token}`,
  completeCeremony: (id: string) => `${API_URL}/api/spa/verification-ceremony/${id}/complete`,
};

export default function VerificationCeremonyPage() {
  const [step, setStep] = useState<'token' | 'loading' | 'viewing' | 'decision'>('token');
  const [token, setToken] = useState('');
  const [ceremonyId, setCeremonyId] = useState('');
  const [expiresAt, setExpiresAt] = useState<Date | null>(null);
  const [timeRemaining, setTimeRemaining] = useState(0);
  const [pdfBlob, setPdfBlob] = useState<Blob | null>(null);
  const [pdfUrl, setPdfUrl] = useState<string>('');
  const [error, setError] = useState('');
  const [decision, setDecision] = useState<'verified' | 'rejected' | null>(null);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    if (!expiresAt) return;

    const interval = setInterval(() => {
      const remaining = Math.max(0, expiresAt.getTime() - Date.now());
      setTimeRemaining(remaining);

      if (remaining === 0) {
        setError('Verification token has expired');
        setStep('token');
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [expiresAt]);

  useEffect(() => {
    return () => {
      if (pdfUrl) URL.revokeObjectURL(pdfUrl);
    };
  }, [pdfUrl]);

  const formatTime = (ms: number) => {
    const mins = Math.floor(ms / 60000);
    const secs = Math.floor((ms % 60000) / 1000);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const validateToken = useCallback(async () => {
    if (!token.trim()) {
      setError('Token is required');
      return;
    }

    setStep('loading');
    setError('');

    try {
      const response = await fetch(API.verificationSample(token.trim()));

      if (!response.ok) {
        const errData = await response.json().catch(() => ({ error: 'Invalid token' }));
        throw new Error(errData.error || 'Token validation failed');
      }

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);

      setPdfBlob(blob);
      setPdfUrl(url);
      setStep('viewing');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to validate token');
      setStep('token');
    }
  }, [token]);

  const submitDecision = useCallback(async () => {
    if (!decision || !ceremonyId) return;

    setSubmitting(true);

    try {
      const response = await fetch(API.completeCeremony(ceremonyId), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ verified: decision === 'verified', notes }),
      });

      if (!response.ok) {
        throw new Error('Failed to submit decision');
      }

      const data = await response.json();
      alert(`Ceremony complete: ${data.message}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Submission failed');
    } finally {
      setSubmitting(false);
    }
  }, [decision, ceremonyId, notes]);

  const preventScreenshot = (e: KeyboardEvent) => {
    if (e.key === 'PrintScreen' || (e.metaKey && e.shiftKey && e.key === '4') || (e.ctrlKey && e.key === 'P')) {
      e.preventDefault();
      alert('Screenshots and printing are disabled for security');
    }
  };

  useEffect(() => {
    if (step === 'viewing') {
      document.addEventListener('keydown', preventScreenshot);
      document.body.style.userSelect = 'none';
      document.body.style.webkitUserSelect = 'none';

      return () => {
        document.removeEventListener('keydown', preventScreenshot);
        document.body.style.userSelect = '';
        document.body.style.webkitUserSelect = '';
      };
    }
  }, [step]);

  return (
    <div className="min-h-screen bg-gray-950 text-white">
      <header className="bg-gray-900 border-b border-gray-800 px-6 py-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Shield className="w-6 h-6 text-emerald-400" />
            <div>
              <h1 className="text-lg font-semibold">Verification Ceremony</h1>
              <p className="text-xs text-gray-400">Isolated Document Review Environment</p>
            </div>
          </div>
          {step === 'viewing' && (
            <div className="flex items-center gap-2 text-amber-400">
              <Clock className="w-4 h-4" />
              <span className="font-mono text-sm">{formatTime(timeRemaining)}</span>
            </div>
          )}
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-6 py-8">
        {step === 'token' && (
          <div className="max-w-md mx-auto">
            <div className="bg-gray-900 rounded-xl border border-gray-800 p-8">
              <div className="flex items-center gap-3 mb-6">
                <Lock className="w-8 h-8 text-emerald-400" />
                <h2 className="text-xl font-semibold">Enter Verification Token</h2>
              </div>

              <p className="text-gray-400 text-sm mb-6">
                Enter the time-limited token provided by the admin to decrypt and review the exam document.
                This session expires in 30 minutes.
              </p>

              <div className="space-y-4">
                <input
                  type="text"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="Enter 64-character hex token..."
                  className="w-full bg-gray-800 border border-gray-700 rounded-lg px-4 py-3 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />

                {error && (
                  <div className="flex items-center gap-2 text-red-400 text-sm">
                    <AlertTriangle className="w-4 h-4" />
                    {error}
                  </div>
                )}

                <button
                  onClick={validateToken}
                  className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-medium py-3 rounded-lg transition-colors flex items-center justify-center gap-2"
                >
                  <Eye className="w-4 h-4" />
                  Begin Verification
                </button>
              </div>
            </div>
          </div>
        )}

        {step === 'loading' && (
          <div className="text-center py-20">
            <div className="inline-flex items-center gap-3 text-emerald-400">
              <div className="w-8 h-8 border-2 border-emerald-400 border-t-transparent rounded-full animate-spin" />
              <span className="text-lg">Decrypting document...</span>
            </div>
            <p className="text-gray-500 mt-2 text-sm">Performing Shamir key reconstruction</p>
          </div>
        )}

        {step === 'viewing' && pdfUrl && (
          <div className="space-y-6">
            <div className="bg-gray-900 rounded-xl border border-gray-800 overflow-hidden">
              <div className="flex items-center justify-between px-4 py-3 border-b border-gray-800 bg-gray-900">
                <div className="flex items-center gap-2">
                  <FileText className="w-4 h-4 text-emerald-400" />
                  <span className="text-sm font-medium">Decrypted Sample - Page 1</span>
                </div>
                <div className="flex items-center gap-2 text-xs text-gray-500">
                  <Lock className="w-3 h-3" />
                  <span>Screenshot disabled | Print disabled | Copy disabled</span>
                </div>
              </div>

              <div
                className="relative bg-white"
                onContextMenu={(e) => e.preventDefault()}
              >
                <iframe
                  ref={iframeRef}
                  src={pdfUrl}
                  className="w-full h-[700px] border-0"
                  title="Verification Document"
                  sandbox="allow-same-origin"
                />
                <div
                  className="absolute inset-0 pointer-events-none"
                  style={{
                    WebkitUserDrag: 'none',
                    userSelect: 'none',
                  }}
                />
              </div>
            </div>

            <div className="bg-gray-900 rounded-xl border border-gray-800 p-6">
              <h3 className="text-lg font-semibold mb-4">Verification Decision</h3>

              <p className="text-gray-400 text-sm mb-4">
                Does the decrypted document match the expected exam content? This action is irreversible and logged on-chain.
              </p>

              <div className="flex gap-4 mb-4">
                <button
                  onClick={() => setDecision('verified')}
                  className={`flex-1 py-3 rounded-lg font-medium transition-colors flex items-center justify-center gap-2 ${
                    decision === 'verified'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-gray-800 text-gray-400 hover:bg-gray-700'
                  }`}
                >
                  <CheckCircle className="w-4 h-4" />
                  Document Verified
                </button>
                <button
                  onClick={() => setDecision('rejected')}
                  className={`flex-1 py-3 rounded-lg font-medium transition-colors flex items-center justify-center gap-2 ${
                    decision === 'rejected'
                      ? 'bg-red-600 text-white'
                      : 'bg-gray-800 text-gray-400 hover:bg-gray-700'
                  }`}
                >
                  <XCircle className="w-4 h-4" />
                  Reject Document
                </button>
              </div>

              {decision && (
                <div className="space-y-4">
                  <textarea
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Add notes (optional)..."
                    className="w-full bg-gray-800 border border-gray-700 rounded-lg px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 resize-none h-24"
                  />

                  <button
                    onClick={submitDecision}
                    disabled={submitting}
                    className="w-full bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-700 disabled:text-gray-500 text-white font-medium py-3 rounded-lg transition-colors"
                  >
                    {submitting ? 'Submitting...' : 'Submit Decision'}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
