/**
 * Shared helpers for the client web portal that follows the mobile app flow.
 * Same endpoints as the Flutter app (fintex_app/lib/services/api_service.dart).
 */
export const API_BASE =
  typeof window !== 'undefined' &&
  window.location.hostname !== 'localhost' &&
  window.location.hostname !== '127.0.0.1'
    ? '/api'
    : 'http://127.0.0.1:5000/api';

function authHeaders(json = true): Record<string, string> {
  const h: Record<string, string> = {};
  if (json) h['Content-Type'] = 'application/json';
  try {
    const token = localStorage.getItem('fintax_token');
    if (token) h.Authorization = `Bearer ${token}`;
  } catch {
    // storage not available
  }
  return h;
}

export async function apiGet<T = any>(path: string): Promise<T | null> {
  try {
    const res = await fetch(`${API_BASE}${path}`, { headers: authHeaders(false) });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function apiPost<T = any>(path: string, body: unknown): Promise<{ ok: boolean; status: number; data: T | any }> {
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      method: 'POST',
      headers: authHeaders(true),
      body: JSON.stringify(body ?? {}),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  } catch (err: any) {
    return { ok: false, status: 0, data: { error: err?.message || 'Connection error' } };
  }
}

export async function apiPut<T = any>(path: string, body: unknown): Promise<{ ok: boolean; status: number; data: T | any }> {
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      method: 'PUT',
      headers: authHeaders(true),
      body: JSON.stringify(body ?? {}),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  } catch (err: any) {
    return { ok: false, status: 0, data: { error: err?.message || 'Connection error' } };
  }
}

export async function apiUpload<T = any>(path: string, form: FormData): Promise<{ ok: boolean; status: number; data: T | any }> {
  try {
    const res = await fetch(`${API_BASE}${path}`, { method: 'POST', headers: authHeaders(false), body: form });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  } catch (err: any) {
    return { ok: false, status: 0, data: { error: err?.message || 'Connection error' } };
  }
}

export function fmtEur(n: number | null | undefined, isDe: boolean): string {
  const v = Number(n || 0);
  return isDe
    ? `${v.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`
    : `€${v.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function fmtDmy(raw: string | null | undefined): string {
  if (!raw) return '';
  const d = new Date(raw);
  if (isNaN(d.getTime())) return String(raw).slice(0, 10);
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
}

export const MONTHS_DE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
export const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** App colours (fintex_app/lib/core/theme/app_colors.dart look) */
export const C = {
  primary: '#0f5257',
  primaryDark: '#0b3f43',
  bg: '#f4f6f8',
  surface: '#ffffff',
  border: '#e2e8f0',
  text: '#0f172a',
  text2: '#64748b',
  red: '#b91c1c',
  redBg: '#fef2f2',
  redBorder: '#fecaca',
  green: '#15803d',
  greenBg: '#f0fdf4',
  greenBorder: '#bbf7d0',
  amber: '#b45309',
  amberBg: '#fffbeb',
  amberBorder: '#fde68a',
};
