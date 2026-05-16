import type { AuthTokens, ApiResponse } from '@/types';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';

let currentToken: string | null = null;
let currentRefreshToken: string | null = null;

export function setTokens(tokens: AuthTokens | null) {
  if (tokens) {
    currentToken = tokens.token;
    currentRefreshToken = tokens.refreshToken;
    if (typeof window !== 'undefined') {
      localStorage.setItem('dor_token', tokens.token);
      localStorage.setItem('dor_refresh', tokens.refreshToken);
      localStorage.setItem('dor_user', JSON.stringify(tokens.user));
    }
  } else {
    currentToken = null;
    currentRefreshToken = null;
    if (typeof window !== 'undefined') {
      localStorage.removeItem('dor_token');
      localStorage.removeItem('dor_refresh');
      localStorage.removeItem('dor_user');
    }
  }
}

export function getToken(): string | null {
  if (!currentToken && typeof window !== 'undefined') {
    currentToken = localStorage.getItem('dor_token');
  }
  return currentToken;
}

export function getUser() {
  if (typeof window === 'undefined') return null;
  const userStr = localStorage.getItem('dor_user');
  return userStr ? JSON.parse(userStr) : null;
}

async function refreshAccessToken(): Promise<string | null> {
  const refresh = currentRefreshToken || (typeof window !== 'undefined' ? localStorage.getItem('dor_refresh') : null);
  if (!refresh) return null;

  try {
    const res = await fetch(`${API_URL}/api/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: refresh }),
    });

    if (!res.ok) return null;

    const data = await res.json();
    if (data.token) {
      currentToken = data.token;
      localStorage.setItem('dor_token', data.token);
      return data.token;
    }
    return null;
  } catch {
    return null;
  }
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers as Record<string, string> || {}),
  };

  let res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers,
  });

  if (res.status === 401 && token) {
    const newToken = await refreshAccessToken();
    if (newToken) {
      headers.Authorization = `Bearer ${newToken}`;
      res = await fetch(`${API_URL}${path}`, {
        ...options,
        headers,
      });
    }
  }

  if (!res.ok) {
    const error = await res.json().catch(() => ({ error: 'Request failed' }));
    throw new Error(error.error || `HTTP ${res.status}`);
  }

  return res.json() as Promise<T>;
}

export const api = {
  get: <T>(path: string) => apiFetch<T>(path, { method: 'GET' }),
  post: <T>(path: string, body: unknown) =>
    apiFetch<T>(path, { method: 'POST', body: JSON.stringify(body) }),
  put: <T>(path: string, body: unknown) =>
    apiFetch<T>(path, { method: 'PUT', body: JSON.stringify(body) }),
  del: <T>(path: string) => apiFetch<T>(path, { method: 'DELETE' }),
};
