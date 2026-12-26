/**
 * Push notifications to the client mobile app (Firebase Cloud Messaging, HTTP v1 API).
 *
 * Setup (server only, never in git):
 *   FCM_SERVICE_ACCOUNT_FILE=/www/fintax-secrets/fcm-service-account.json
 * The JSON is the Firebase service-account key (Project settings → Service accounts → Generate new private key).
 * Without it, push is switched off and every notify call is a silent no-op.
 *
 * Device tokens: <storage>/push_tokens.json  { [clientId]: [{ token, platform, lang, updated_at }] }
 */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { getStorageDir } from './envConfig.js';

type TokenRow = { token: string; platform: string; lang: string; updated_at: string };
type TokenStore = Record<string, TokenRow[]>;

export type PushKind = 'message' | 'document_missing' | 'question' | 'info';

const TOKENS_FILE = path.join(getStorageDir(), 'push_tokens.json');
const MAX_TOKENS_PER_CLIENT = 10;

function loadTokens(): TokenStore {
  try {
    if (!fs.existsSync(TOKENS_FILE)) return {};
    const parsed = JSON.parse(fs.readFileSync(TOKENS_FILE, 'utf-8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveTokens(store: TokenStore): void {
  try {
    const tmp = `${TOKENS_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(store, null, 2), 'utf-8');
    fs.renameSync(tmp, TOKENS_FILE);
  } catch (err: any) {
    console.warn('[Push] could not save tokens:', err?.message || err);
  }
}

type ServiceAccount = { project_id: string; client_email: string; private_key: string };
let saCache: ServiceAccount | null | undefined;

function serviceAccount(): ServiceAccount | null {
  if (saCache !== undefined) return saCache;
  const file = String(process.env.FCM_SERVICE_ACCOUNT_FILE || '').trim();
  if (!file) {
    saCache = null;
    return null;
  }
  try {
    const j = JSON.parse(fs.readFileSync(file, 'utf-8'));
    if (j?.project_id && j?.client_email && j?.private_key) {
      saCache = { project_id: j.project_id, client_email: j.client_email, private_key: j.private_key };
      console.log(`[Push] FCM enabled for project ${j.project_id}`);
      return saCache;
    }
    console.warn('[Push] FCM_SERVICE_ACCOUNT_FILE is not a valid service-account key');
  } catch (err: any) {
    console.warn('[Push] cannot read FCM_SERVICE_ACCOUNT_FILE:', err?.message || err);
  }
  saCache = null;
  return null;
}

let accessToken: { value: string; expires: number } | null = null;

const b64url = (buf: Buffer | string) => Buffer.from(buf).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

async function getAccessToken(sa: ServiceAccount): Promise<string | null> {
  if (accessToken && accessToken.expires > Date.now() + 60_000) return accessToken.value;
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    })
  );
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${header}.${claims}`);
  const jwt = `${header}.${claims}.${b64url(signer.sign(sa.private_key))}`;
  try {
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }).toString(),
      signal: AbortSignal.timeout(10_000),
    });
    const j: any = await res.json().catch(() => ({}));
    if (!res.ok || !j.access_token) {
      console.warn('[Push] OAuth token error:', res.status, j?.error || '');
      return null;
    }
    accessToken = { value: String(j.access_token), expires: Date.now() + (Number(j.expires_in) || 3600) * 1000 };
    return accessToken.value;
  } catch (err: any) {
    console.warn('[Push] OAuth request failed:', err?.message || err);
    return null;
  }
}

const TEXTS: Record<PushKind, { de: [string, string]; en: [string, string] }> = {
  message: { de: ['Neue Nachricht von FinTax', ''], en: ['New message from FinTax', ''] },
  document_missing: { de: ['Beleg fehlt', 'FinTax braucht einen Beleg von Ihnen. Bitte in der App hochladen.'], en: ['Receipt missing', 'FinTax needs a receipt from you. Please upload it in the app.'] },
  question: { de: ['Frage von FinTax', 'FinTax hat eine Frage an Sie. Bitte in der App antworten.'], en: ['Question from FinTax', 'FinTax has a question for you. Please answer in the app.'] },
  info: { de: ['FinTax', ''], en: ['FinTax', ''] },
};

export const pushService = {
  isEnabled(): boolean {
    return Boolean(serviceAccount());
  },

  register(clientId: string, token: string, platform = 'android', lang = 'de'): void {
    const t = String(token || '').trim();
    if (!clientId || t.length < 20 || t.length > 4096) return;
    const store = loadTokens();
    // a device belongs to one login only
    for (const k of Object.keys(store)) store[k] = (store[k] || []).filter((r) => r.token !== t);
    const rows = store[clientId] || [];
    rows.unshift({ token: t, platform: String(platform).slice(0, 20), lang: String(lang).slice(0, 5), updated_at: new Date().toISOString() });
    store[clientId] = rows.slice(0, MAX_TOKENS_PER_CLIENT);
    for (const k of Object.keys(store)) if (!store[k]?.length) delete store[k];
    saveTokens(store);
  },

  unregister(token: string): void {
    const t = String(token || '').trim();
    if (!t) return;
    const store = loadTokens();
    let changed = false;
    for (const k of Object.keys(store)) {
      const before = store[k].length;
      store[k] = store[k].filter((r) => r.token !== t);
      if (store[k].length !== before) changed = true;
      if (!store[k].length) delete store[k];
    }
    if (changed) saveTokens(store);
  },

  /**
   * Send a push to every device of the client. Never throws, never blocks the caller (fire and forget).
   * body: optional text (e.g. the first line of a chat message); otherwise a standard text per kind.
   */
  notifyClient(clientId: string, kind: PushKind, opts: { body?: string; title?: string; screen?: string; data?: Record<string, string> } = {}): void {
    void (async () => {
      try {
        const sa = serviceAccount();
        if (!sa || !clientId) return;
        const rows = loadTokens()[clientId] || [];
        if (rows.length === 0) return;
        const bearer = await getAccessToken(sa);
        if (!bearer) return;
        const dead: string[] = [];
        for (const row of rows) {
          const tx = row.lang === 'en' ? TEXTS[kind].en : TEXTS[kind].de;
          const title = (opts.title || tx[0]).slice(0, 100);
          const body = (opts.body || tx[1] || '').replace(/\s+/g, ' ').trim().slice(0, 180);
          const res = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              message: {
                token: row.token,
                notification: { title, body },
                data: { type: kind, screen: opts.screen || '', ...(opts.data || {}) },
                android: { priority: 'high', notification: { sound: 'default' } },
                apns: { payload: { aps: { sound: 'default' } } },
              },
            }),
            signal: AbortSignal.timeout(10_000),
          }).catch((e) => {
            console.warn('[Push] send failed:', e?.message || e);
            return null;
          });
          if (!res) continue;
          if (res.status === 404 || res.status === 400) {
            const j: any = await res.json().catch(() => ({}));
            const code = JSON.stringify(j?.error?.details || j?.error?.status || '');
            if (res.status === 404 || /UNREGISTERED|INVALID_ARGUMENT/.test(code)) dead.push(row.token);
          } else if (!res.ok) {
            console.warn('[Push] FCM error', res.status);
          }
        }
        dead.forEach((t) => pushService.unregister(t));
        console.log(`[Push] ${kind} -> client ${clientId}: ${rows.length - dead.length} device(s)`);
      } catch (err: any) {
        console.warn('[Push] notify error:', err?.message || err);
      }
    })();
  },
};
