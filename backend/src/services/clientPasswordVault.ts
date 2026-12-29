/**
 * Client login passwords that an ADMIN set (new client, import, "Edit client", User Management),
 * kept encrypted (AES-256-GCM) so the admin can look them up again. The login itself still uses the hash.
 *
 * Key: CLIENT_PASSWORD_KEY in .env (e.g. `openssl rand -hex 32`). Without it nothing is stored.
 * If the client sets his own password (first login / forgot password), the stored copy is removed:
 * his personal password is never kept in readable form.
 */
import crypto from 'crypto';
import { pool } from './pgClient.js';

let tableReady: Promise<void> | null = null;

function keyMaterial(): string {
  return String(process.env.CLIENT_PASSWORD_KEY || '').trim();
}

export function vaultEnabled(): boolean {
  return keyMaterial().length >= 32;
}

function key(): Buffer {
  return crypto.createHash('sha256').update(`fintax-client-pw:${keyMaterial()}`).digest();
}

function encrypt(plain: string): string {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return `v1.${iv.toString('base64')}.${c.getAuthTag().toString('base64')}.${enc.toString('base64')}`;
}

function decrypt(blob: string): string {
  const [ver, ivB, tagB, dataB] = String(blob || '').split('.');
  if (ver !== 'v1') throw new Error('unknown format');
  const d = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(ivB, 'base64'));
  d.setAuthTag(Buffer.from(tagB, 'base64'));
  return Buffer.concat([d.update(Buffer.from(dataB, 'base64')), d.final()]).toString('utf8');
}

async function ensureTable(): Promise<void> {
  if (!tableReady) {
    tableReady = pool
      .query(
        `CREATE TABLE IF NOT EXISTS client_login_secrets (
           user_id TEXT PRIMARY KEY,
           enc TEXT,
           state TEXT NOT NULL DEFAULT 'stored',
           set_by TEXT,
           updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
         )`
      )
      .then(() => undefined)
      .catch((e) => {
        tableReady = null;
        throw e;
      });
  }
  return tableReady;
}

export const clientPasswordVault = {
  enabled: vaultEnabled,

  /** Remember a password the admin set for a CLIENT login. Never throws (login change must not fail). */
  async remember(userId: string, plain: string, setBy = 'admin'): Promise<void> {
    if (!userId || !plain || !vaultEnabled()) return;
    try {
      await ensureTable();
      await pool.query(
        `INSERT INTO client_login_secrets (user_id, enc, state, set_by, updated_at)
         VALUES ($1, $2, 'stored', $3, NOW())
         ON CONFLICT (user_id) DO UPDATE SET enc = EXCLUDED.enc, state = 'stored', set_by = EXCLUDED.set_by, updated_at = NOW()`,
        [userId, encrypt(plain), setBy]
      );
    } catch (e: any) {
      console.warn('[ClientPasswordVault] remember failed:', e?.message || e);
    }
  },

  /** The client chose his own password: drop the readable copy. */
  async forgetBecauseClientChanged(userId: string): Promise<void> {
    if (!userId) return;
    try {
      await ensureTable();
      await pool.query(
        `INSERT INTO client_login_secrets (user_id, enc, state, set_by, updated_at)
         VALUES ($1, NULL, 'client_changed', 'client', NOW())
         ON CONFLICT (user_id) DO UPDATE SET enc = NULL, state = 'client_changed', set_by = 'client', updated_at = NOW()`,
        [userId]
      );
    } catch (e: any) {
      console.warn('[ClientPasswordVault] forget failed:', e?.message || e);
    }
  },

  async reveal(
    userId: string
  ): Promise<{ ok: true; password: string; updated_at: string } | { ok: false; reason: 'no_key' | 'not_stored' | 'client_changed' | 'unreadable' }> {
    if (!vaultEnabled()) return { ok: false, reason: 'no_key' };
    await ensureTable();
    const r = await pool.query('SELECT enc, state, updated_at FROM client_login_secrets WHERE user_id = $1', [userId]);
    const row = r.rows[0];
    if (!row) return { ok: false, reason: 'not_stored' };
    if (row.state === 'client_changed' || !row.enc) return { ok: false, reason: 'client_changed' };
    try {
      return { ok: true, password: decrypt(row.enc), updated_at: new Date(row.updated_at).toISOString() };
    } catch {
      return { ok: false, reason: 'unreadable' };
    }
  },

  async forgetAll(userId: string): Promise<void> {
    try {
      await ensureTable();
      await pool.query('DELETE FROM client_login_secrets WHERE user_id = $1', [userId]);
    } catch {
      /* ignore */
    }
  },
};
