import type { CSSProperties } from 'react';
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

export async function apiDelete<T = any>(path: string): Promise<{ ok: boolean; status: number; data: T | any }> {
  try {
    const res = await fetch(`${API_BASE}${path}`, { method: 'DELETE', headers: authHeaders(false) });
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
  // day-first dates (31/12/2028, 02.05.2027) – new Date() would read them month-first
  const dm = String(raw).trim().match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})$/);
  if (dm) return `${dm[1].padStart(2, '0')}.${dm[2].padStart(2, '0')}.${dm[3]}`;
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
  bg: '#f3f6f9',
  surface: '#ffffff',
  border: '#e6eaf0',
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

/** Shared look of the client web portal (cards, buttons, inputs, dialogs) */
const shadow = '0 1px 2px rgba(16,24,40,0.04), 0 6px 16px rgba(16,24,40,0.05)';
export const UI: Record<'card' | 'btnPrimary' | 'btnOutline' | 'btnSmall' | 'input' | 'overlay', CSSProperties> = {
  card: { background: C.surface, border: `1px solid ${C.border}`, borderRadius: 18, padding: 18, boxShadow: shadow },
  btnPrimary: {
    background: `linear-gradient(135deg, ${C.primary} 0%, ${C.primaryDark} 100%)`,
    color: '#fff',
    border: 'none',
    borderRadius: 12,
    padding: '11px 18px',
    fontWeight: 800,
    cursor: 'pointer',
    fontSize: 14,
    boxShadow: '0 6px 14px rgba(15,82,87,0.22)',
  },
  btnOutline: { background: '#fff', color: C.primary, border: `1.5px solid ${C.primary}`, borderRadius: 12, padding: '10px 16px', fontWeight: 800, cursor: 'pointer', fontSize: 14 },
  btnSmall: { background: '#fff', color: C.primary, border: `1px solid ${C.border}`, borderRadius: 999, padding: '7px 14px', fontWeight: 700, cursor: 'pointer', fontSize: 13, boxShadow: '0 1px 2px rgba(16,24,40,0.05)' },
  input: { padding: '11px 13px', borderRadius: 12, border: `1px solid ${C.border}`, fontSize: 14, fontFamily: 'inherit', width: '100%', boxSizing: 'border-box', background: '#fbfcfd' },
  overlay: {
    position: 'fixed',
    inset: 0,
    background: 'rgba(15,23,42,0.5)',
    backdropFilter: 'blur(3px)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1000,
    padding: 16,
  },
};

/* ------------------------------------------------------------------ */
/* Tiles: big rectangle cards with hover animation (all modules)       */
/* ------------------------------------------------------------------ */
const FX_CSS = `
.fx-tile{position:relative;overflow:hidden;transition:transform .22s cubic-bezier(.2,.8,.2,1),box-shadow .22s ease,background-color .22s ease;will-change:transform}
.fx-tile::after{content:'';position:absolute;inset:0;pointer-events:none;background:linear-gradient(115deg,transparent 35%,rgba(255,255,255,.6) 50%,transparent 65%);transform:translateX(-130%);transition:transform .7s ease}
.fx-tile:hover{transform:translateY(-4px);box-shadow:0 16px 32px rgba(15,82,87,.14),0 4px 10px rgba(16,24,40,.06)!important;background-color:#fcfefe}
.fx-tile:hover::after{transform:translateX(130%)}
.fx-tile:active{transform:translateY(-1px) scale(.995)}
.fx-tile .fx-ico{transition:transform .28s cubic-bezier(.2,.8,.2,1)}
.fx-tile:hover .fx-ico{transform:scale(1.1) rotate(-5deg)}
.fx-tile .fx-arrow{display:inline-block;transition:transform .22s ease}
.fx-tile:hover .fx-arrow{transform:translateX(6px)}
.fx-tile:focus-visible{outline:2px solid ${C.primary};outline-offset:2px}
@media (prefers-reduced-motion: reduce){.fx-tile,.fx-tile::after,.fx-tile .fx-ico,.fx-tile .fx-arrow{transition:none!important}.fx-tile:hover{transform:none}}
`;
if (typeof document !== 'undefined' && !document.getElementById('fx-tile-css')) {
  const el = document.createElement('style');
  el.id = 'fx-tile-css';
  el.textContent = FX_CSS;
  document.head.appendChild(el);
}

/** Rectangle tile (use with className="fx-tile") */
export const TILE: CSSProperties = {
  ...UI.card,
  width: '100%',
  boxSizing: 'border-box',
  display: 'flex',
  alignItems: 'center',
  gap: 18,
  padding: '22px 24px',
  minHeight: 104,
  borderRadius: 18,
  cursor: 'pointer',
  textAlign: 'left',
  fontFamily: 'inherit',
};

/** Icon box inside a tile (use with className="fx-ico") */
export function tileIcon(bg: string, size = 58): CSSProperties {
  return { width: size, height: size, borderRadius: 16, background: bg, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: Math.round(size * 0.45), flexShrink: 0, fontWeight: 900 };
}
