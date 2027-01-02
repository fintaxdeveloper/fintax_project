/**
 * Authenticator app (TOTP, RFC 6238) for admin / staff logins – Google Authenticator, Microsoft Authenticator, Authy …
 * No extra npm package. The secret is stored encrypted (AES-256-GCM); key: TOTP_SECRET_KEY or CLIENT_PASSWORD_KEY in .env.
 */
import crypto from 'crypto';
import { pool } from './pgClient.js';

const STEP = 30; // seconds
const DIGITS = 6;
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function keyMaterial(): string {
  return String(process.env.TOTP_SECRET_KEY || process.env.CLIENT_PASSWORD_KEY || '').trim();
}
function key(): Buffer {
  return crypto.createHash('sha256').update(`fintax-totp:${keyMaterial()}`).digest();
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

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
export function base32Decode(s: string): Buffer {
  const clean = String(s || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    value = (value << 5) | B32.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** 6-digit code for one 30-second step. */
export function totpAt(secretB32: string, counter: number): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', base32Decode(secretB32)).update(msg).digest();
  const off = h[h.length - 1] & 15;
  const bin = ((h[off] & 127) << 24) | (h[off + 1] << 16) | (h[off + 2] << 8) | h[off + 3];
  return String(bin % 10 ** DIGITS).padStart(DIGITS, '0');
}

/** Matching step (current ±1, clocks may differ a little) or null. */
function matchCounter(secretB32: string, code: string, now = Date.now()): number | null {
  const c = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(c)) return null;
  const cur = Math.floor(now / 1000 / STEP);
  for (const k of [cur, cur - 1, cur + 1]) {
    const exp = totpAt(secretB32, k);
    if (crypto.timingSafeEqual(Buffer.from(exp), Buffer.from(c))) return k;
  }
  return null;
}

let ready: Promise<void> | null = null;
function ensureTable(): Promise<void> {
  if (!ready) {
    ready = pool
      .query(
        `CREATE TABLE IF NOT EXISTS user_totp (
           user_id TEXT PRIMARY KEY,
           secret_enc TEXT,
           pending_enc TEXT,
           enabled BOOLEAN NOT NULL DEFAULT FALSE,
           last_counter BIGINT NOT NULL DEFAULT 0,
           updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
         )`
      )
      .then(() => undefined)
      .catch((e) => {
        ready = null;
        throw e;
      });
  }
  return ready;
}

export const totpService = {
  available(): boolean {
    return keyMaterial().length >= 32;
  },

  async isEnabled(userId: string): Promise<boolean> {
    if (!userId) return false;
    try {
      await ensureTable();
      const r = await pool.query('SELECT enabled FROM user_totp WHERE user_id = $1', [userId]);
      return r.rows[0]?.enabled === true;
    } catch {
      return false;
    }
  },

  /** Step 1 of the setup: a new secret (not active yet) to put into the app. */
  async startSetup(userId: string, accountLabel: string): Promise<{ ok: boolean; secret?: string; otpauth?: string; error?: string }> {
    if (!this.available()) return { ok: false, error: 'Authenticator is not set up on the server (key missing in .env).' };
    await ensureTable();
    const secret = base32Encode(crypto.randomBytes(20));
    await pool.query(
      `INSERT INTO user_totp (user_id, pending_enc, updated_at) VALUES ($1, $2, NOW())
       ON CONFLICT (user_id) DO UPDATE SET pending_enc = EXCLUDED.pending_enc, updated_at = NOW()`,
      [userId, encrypt(secret)]
    );
    const issuer = 'FinTax';
    const label = encodeURIComponent(`${issuer}:${accountLabel}`);
    const otpauth = `otpauth://totp/${label}?secret=${secret}&issuer=${issuer}&algorithm=SHA1&digits=${DIGITS}&period=${STEP}`;
    return { ok: true, secret, otpauth };
  },

  /** Step 2: the first code from the app switches the authenticator on. */
  async confirmSetup(userId: string, code: string): Promise<{ ok: boolean; error?: string }> {
    await ensureTable();
    const r = await pool.query('SELECT pending_enc FROM user_totp WHERE user_id = $1', [userId]);
    const pending = r.rows[0]?.pending_enc;
    if (!pending) return { ok: false, error: 'Please start the setup again.' };
    const secret = decrypt(pending);
    const counter = matchCounter(secret, code);
    if (counter === null) return { ok: false, error: 'Wrong code. Check the time on your phone and try the newest code.' };
    await pool.query(
      `UPDATE user_totp SET secret_enc = pending_enc, pending_enc = NULL, enabled = TRUE, last_counter = $2, updated_at = NOW() WHERE user_id = $1`,
      [userId, counter]
    );
    return { ok: true };
  },

  /** Login check. A code can be used only once. */
  async verify(userId: string, code: string): Promise<boolean> {
    try {
      await ensureTable();
      const r = await pool.query('SELECT secret_enc, enabled, last_counter FROM user_totp WHERE user_id = $1', [userId]);
      const row = r.rows[0];
      if (!row?.enabled || !row.secret_enc) return false;
      const counter = matchCounter(decrypt(row.secret_enc), code);
      if (counter === null || counter <= Number(row.last_counter || 0)) return false;
      await pool.query('UPDATE user_totp SET last_counter = $2, updated_at = NOW() WHERE user_id = $1', [userId, counter]);
      return true;
    } catch (e: any) {
      console.warn('[TOTP] verify failed:', e?.message || e);
      return false;
    }
  },

  /** Switch off – needs a valid current code. */
  async disable(userId: string, code: string): Promise<{ ok: boolean; error?: string }> {
    if (!(await this.verify(userId, code))) return { ok: false, error: 'Wrong code.' };
    await pool.query('UPDATE user_totp SET enabled = FALSE, secret_enc = NULL, pending_enc = NULL, updated_at = NOW() WHERE user_id = $1', [userId]);
    return { ok: true };
  },
};
