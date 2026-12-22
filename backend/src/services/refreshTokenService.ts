import crypto from 'crypto';
import type { Request, Response } from 'express';
import { pool } from './pgClient.js';
import { authService, type AuthUser } from './authService.js';

/**
 * Access + refresh tokens.
 * - Access token (JWT, short): sent with every request. Web: AUTH_ACCESS_MINUTES (default 60). App: 24 h (unchanged).
 * - Refresh token (random, long): only used to get a new access token. Stored as SHA-256 hash in auth_refresh_tokens.
 *   Web: httpOnly cookie "fintax_rt" (path /api/auth). App / local dev: also returned in the body.
 * - Rotation: every refresh gives a new refresh token; the old one is revoked. Re-use of an old token
 *   (outside a short grace window for parallel tabs) revokes the whole family = all sessions of that login.
 * - Revoked on logout, password change, deactivation (revokeAllForUser).
 */

const COOKIE_NAME = 'fintax_rt';
const COOKIE_PATH = '/api/auth';
const REUSE_GRACE_MS = 60 * 1000;

const num = (v: any, def: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : def;
};
export const ACCESS_MINUTES_WEB = () => num(process.env.AUTH_ACCESS_MINUTES, 60);
const REFRESH_DAYS_CLIENT = () => num(process.env.AUTH_REFRESH_DAYS_CLIENT, 30);
const REFRESH_DAYS_STAFF = () => num(process.env.AUTH_REFRESH_DAYS_STAFF, 7);

let tableReady = false;
async function ensureTable(): Promise<void> {
  if (tableReady) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS auth_refresh_tokens (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      family_id TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
      revoked_at TIMESTAMPTZ,
      revoke_reason TEXT,
      replaced_by TEXT,
      client_type TEXT,
      user_agent TEXT,
      ip TEXT
    )
  `);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_auth_rt_user ON auth_refresh_tokens(user_id)`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_auth_rt_family ON auth_refresh_tokens(family_id)`);
  tableReady = true;
}

const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');

/** 'web' when the browser portal says so; everything else (mobile app, scripts) = 'app'. */
export function clientTypeOf(req: Request): 'web' | 'app' {
  return String(req.headers['x-fintax-client'] || '').toLowerCase() === 'web' ? 'web' : 'app';
}

function isLocalHost(req: Request): boolean {
  const host = String(req.headers.host || '').toLowerCase();
  return /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host);
}

function isHttps(req: Request): boolean {
  if ((req as any).secure) return true;
  if (String(req.headers['x-forwarded-proto'] || '').toLowerCase().includes('https')) return true;
  return String(req.headers.origin || req.headers.referer || '').toLowerCase().startsWith('https://');
}

function readCookie(req: Request, name: string): string {
  const raw = String(req.headers.cookie || '');
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    if (part.slice(0, idx).trim() === name) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return part.slice(idx + 1).trim();
      }
    }
  }
  return '';
}

function setRefreshCookie(req: Request, res: Response, token: string, maxAgeSec: number) {
  const parts = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    `Path=${COOKIE_PATH}`,
    `Max-Age=${Math.floor(maxAgeSec)}`,
    'HttpOnly',
    'SameSite=Strict',
  ];
  if (isHttps(req)) parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
}

export function clearRefreshCookie(req: Request, res: Response) {
  const parts = [`${COOKIE_NAME}=`, `Path=${COOKIE_PATH}`, 'Max-Age=0', 'HttpOnly', 'SameSite=Strict'];
  if (isHttps(req)) parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
}

export function presentedRefreshToken(req: Request): string {
  const fromBody = typeof (req.body || {}).refresh_token === 'string' ? String(req.body.refresh_token) : '';
  return (readCookie(req, COOKIE_NAME) || fromBody).trim();
}

async function insertToken(user: AuthUser, familyId: string, req: Request, clientType: string) {
  await ensureTable();
  const raw = crypto.randomBytes(48).toString('base64url');
  const days = user.role === 'CLIENT' ? REFRESH_DAYS_CLIENT() : REFRESH_DAYS_STAFF();
  const expires = new Date(Date.now() + days * 86400000);
  const id = `rt_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
  await pool.query(
    `INSERT INTO auth_refresh_tokens (id, user_id, family_id, token_hash, expires_at, client_type, user_agent, ip)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [
      id,
      user.id,
      familyId,
      sha256(raw),
      expires,
      clientType,
      String(req.headers['user-agent'] || '').slice(0, 200),
      String(req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim().slice(0, 64),
    ]
  );
  return { id, raw, maxAgeSec: days * 86400 };
}

/** Access token lifetime for this client type (hours, as createToken expects). */
export function accessHours(req: Request): number {
  return clientTypeOf(req) === 'web' ? ACCESS_MINUTES_WEB() / 60 : 24;
}

/**
 * After a successful login / OTP: issue access + refresh token.
 * Returns the JSON fields to add to the response (token, refresh_token only for app / local dev, expires_in).
 */
export async function issueSession(req: Request, res: Response, user: AuthUser): Promise<Record<string, any>> {
  const type = clientTypeOf(req);
  const token = authService.createToken(user, accessHours(req));
  const out: Record<string, any> = { token, expires_in: Math.round(accessHours(req) * 3600) };
  try {
    const rt = await insertToken(user, `fam_${crypto.randomBytes(8).toString('hex')}`, req, type);
    if (type === 'web') setRefreshCookie(req, res, rt.raw, rt.maxAgeSec);
    if (type === 'app' || isLocalHost(req)) out.refresh_token = rt.raw;
  } catch (err: any) {
    // without the table the login still works (only without silent refresh)
    console.warn('[Auth] refresh token not issued:', err?.message || err);
  }
  return out;
}

async function loadActiveUser(userId: string): Promise<AuthUser | null> {
  const r = await pool.query(
    `SELECT id, email, name, role, is_active,
            COALESCE(client_number, '') AS client_number,
            COALESCE(phone, '') AS phone,
            COALESCE(city, '') AS city,
            COALESCE(profile_image, '') AS profile_image,
            COALESCE(first_login_done, false) AS first_login_done,
            (privacy_accepted_at IS NOT NULL) AS privacy_accepted
     FROM users WHERE id = $1 LIMIT 1`,
    [userId]
  );
  const u = r.rows[0];
  if (!u || !u.is_active) return null;
  const staff = u.role === 'STAFF' || u.role === 'ADMIN' || u.role === 'SUPERADMIN';
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    role: u.role,
    clientNumber: u.client_number || undefined,
    phone: u.phone || undefined,
    city: u.city || undefined,
    profile_image: u.profile_image || undefined,
    first_login_done: staff ? true : Boolean(u.first_login_done),
    privacy_accepted: staff ? true : Boolean(u.privacy_accepted),
  };
}

/** POST /api/auth/refresh */
export async function handleRefresh(req: Request, res: Response) {
  const fail = (msg: string) => {
    clearRefreshCookie(req, res);
    return res.status(401).json({ error: msg, code: 'SESSION_EXPIRED' });
  };
  try {
    await ensureTable();
    const raw = presentedRefreshToken(req);
    if (!raw) return fail('Sitzung abgelaufen. Bitte erneut anmelden.');
    const found = await pool.query(`SELECT * FROM auth_refresh_tokens WHERE token_hash = $1 LIMIT 1`, [sha256(raw)]);
    const row = found.rows[0];
    if (!row) return fail('Sitzung abgelaufen. Bitte erneut anmelden.');

    if (row.revoked_at) {
      const revokedAgo = Date.now() - new Date(row.revoked_at).getTime();
      const benignRace = row.revoke_reason === 'rotated' && revokedAgo < REUSE_GRACE_MS;
      if (!benignRace) {
        // an old token was used again -> possible theft: end every session of this login
        await pool.query(
          `UPDATE auth_refresh_tokens SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP), revoke_reason = COALESCE(revoke_reason, 'reuse_detected')
           WHERE family_id = $1`,
          [row.family_id]
        );
        console.warn(`[Auth] refresh token re-use detected for user ${row.user_id} – family revoked.`);
        return fail('Sitzung beendet. Bitte erneut anmelden.');
      }
    } else if (new Date(row.expires_at).getTime() < Date.now()) {
      return fail('Sitzung abgelaufen. Bitte erneut anmelden.');
    }

    const user = await loadActiveUser(row.user_id);
    if (!user) {
      await revokeAllForUser(row.user_id, 'user_inactive');
      return fail('Konto deaktiviert.');
    }

    const type = clientTypeOf(req);
    const next = await insertToken(user, row.family_id, req, type);
    if (!row.revoked_at) {
      await pool.query(`UPDATE auth_refresh_tokens SET revoked_at = CURRENT_TIMESTAMP, revoke_reason = 'rotated', replaced_by = $2 WHERE id = $1`, [row.id, next.id]);
    }
    const token = authService.createToken(user, accessHours(req));
    if (type === 'web') setRefreshCookie(req, res, next.raw, next.maxAgeSec);
    const body: Record<string, any> = { token, user, expires_in: Math.round(accessHours(req) * 3600) };
    if (type === 'app' || isLocalHost(req)) body.refresh_token = next.raw;
    return res.json(body);
  } catch (err: any) {
    console.error('[Auth] refresh error:', err);
    return res.status(500).json({ error: 'Serverfehler bei der Sitzungsverlängerung.' });
  }
}

/** POST /api/auth/logout – ends this login (refresh token family). */
export async function handleLogout(req: Request, res: Response) {
  try {
    await ensureTable();
    const raw = presentedRefreshToken(req);
    if (raw) {
      const r = await pool.query(`SELECT family_id FROM auth_refresh_tokens WHERE token_hash = $1 LIMIT 1`, [sha256(raw)]);
      if (r.rows[0]) {
        await pool.query(
          `UPDATE auth_refresh_tokens SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP), revoke_reason = COALESCE(revoke_reason, 'logout') WHERE family_id = $1`,
          [r.rows[0].family_id]
        );
      }
    }
  } catch (err: any) {
    console.warn('[Auth] logout revoke failed:', err?.message || err);
  }
  clearRefreshCookie(req, res);
  return res.json({ success: true });
}

/** Ends every session of a user (password change, deactivation, delete). */
export async function revokeAllForUser(userId: string, reason = 'revoked'): Promise<void> {
  try {
    await ensureTable();
    await pool.query(
      `UPDATE auth_refresh_tokens SET revoked_at = CURRENT_TIMESTAMP, revoke_reason = $2 WHERE user_id = $1 AND revoked_at IS NULL`,
      [userId, reason]
    );
  } catch (err: any) {
    console.warn('[Auth] revokeAllForUser failed:', err?.message || err);
  }
}
