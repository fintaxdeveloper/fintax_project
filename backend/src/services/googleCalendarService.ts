import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { getStorageDir } from './envConfig.js';
import type { CalendarEventRecord } from './clientCalendarService.js';

/**
 * Two-way sync between the FinTax calendar and each staff member's own Google Calendar.
 *
 * Setup (backend/.env, no code change):
 *   GOOGLE_CALENDAR_CLIENT_ID=...apps.googleusercontent.com
 *   GOOGLE_CALENDAR_CLIENT_SECRET=...
 *   GOOGLE_CALENDAR_REDIRECT_URI=https://<your domain>/api/gcal/callback
 *   GOOGLE_CALENDAR_TOKEN_KEY=<long random string>   (encrypts the stored Google tokens)
 *   GOOGLE_CALENDAR_SYNC_MINUTES=3                    (optional, how often Google -> FinTax runs)
 *   GOOGLE_CALENDAR_TITLE_MODE=minimal|full           (optional, default minimal = no client names in Google)
 *
 * FinTax -> Google: every saved / deleted FinTax appointment is written to the Google Calendar of
 *   each connected person in its "people" list (FinTax event id kept in extendedProperties).
 * Google -> FinTax: every few minutes the next months are read from Google:
 *   - FinTax events moved / renamed / deleted in Google are updated in FinTax
 *   - the person's own Google events appear in FinTax as private "Busy" blocks (others see "Busy"),
 *     so they also block free times in the client app.
 */

const SCOPES = ['openid', 'email', 'https://www.googleapis.com/auth/calendar.events'];
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
const API = 'https://www.googleapis.com/calendar/v3';
const STATE_MAX_AGE_MS = 15 * 60 * 1000;
const PULL_PAST_DAYS = 14;
const PULL_FUTURE_DAYS = 180;
export const GOOGLE_EVENT_PREFIX = 'gcal_';

export interface GoogleCalendarConnection {
  user_id: string;
  person_name: string;
  google_email: string;
  calendar_id: string;
  refresh_token_enc: string;
  access_token_enc?: string;
  access_expires_at?: number;
  connected_at: string;
  last_sync_at?: string;
  last_error?: string | null;
  /** last failed FinTax -> Google write (kept until a later write works) */
  last_push_error?: string | null;
}

interface EventLink {
  google_event_id: string;
  /** Google's "updated" timestamp after our own last write -> an echo of our write is ignored */
  google_updated?: string;
}

interface Store {
  connections: Record<string, GoogleCalendarConnection>;
  /** key: `${fintaxEventId}|${userId}` */
  links: Record<string, EventLink>;
}

// ---------------- config ----------------

function cfg() {
  return {
    clientId: String(process.env.GOOGLE_CALENDAR_CLIENT_ID || '').trim(),
    clientSecret: String(process.env.GOOGLE_CALENDAR_CLIENT_SECRET || '').trim(),
    redirectUri: String(process.env.GOOGLE_CALENDAR_REDIRECT_URI || '').trim(),
    tokenKey: String(process.env.GOOGLE_CALENDAR_TOKEN_KEY || '').trim(),
    syncMinutes: Math.max(1, parseInt(String(process.env.GOOGLE_CALENDAR_SYNC_MINUTES || '3'), 10) || 3),
    titleMode: String(process.env.GOOGLE_CALENDAR_TITLE_MODE || 'minimal').trim().toLowerCase() === 'full' ? 'full' : 'minimal',
  };
}

function isConfigured(): boolean {
  const c = cfg();
  return Boolean(c.clientId && c.clientSecret && c.redirectUri && c.tokenKey.length >= 16);
}

function missingConfig(): string[] {
  const c = cfg();
  const out: string[] = [];
  if (!c.clientId) out.push('GOOGLE_CALENDAR_CLIENT_ID');
  if (!c.clientSecret) out.push('GOOGLE_CALENDAR_CLIENT_SECRET');
  if (!c.redirectUri) out.push('GOOGLE_CALENDAR_REDIRECT_URI');
  if (c.tokenKey.length < 16) out.push('GOOGLE_CALENDAR_TOKEN_KEY (min. 16 characters)');
  return out;
}

// ---------------- crypto ----------------

function key(): Buffer {
  return crypto.createHash('sha256').update(`fintax-gcal:${cfg().tokenKey}`).digest();
}

function encrypt(plain: string): string {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return `${iv.toString('base64')}.${c.getAuthTag().toString('base64')}.${enc.toString('base64')}`;
}

function decrypt(blob: string): string {
  const [ivB, tagB, dataB] = String(blob || '').split('.');
  const d = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(ivB, 'base64'));
  d.setAuthTag(Buffer.from(tagB, 'base64'));
  return Buffer.concat([d.update(Buffer.from(dataB, 'base64')), d.final()]).toString('utf8');
}

function sign(data: string): string {
  return crypto.createHmac('sha256', key()).update(data).digest('base64url');
}

// ---------------- store ----------------

function storeFile(): string {
  return path.join(getStorageDir(), 'google_calendar_sync.json');
}

let storeCache: Store | null = null;

function loadStore(): Store {
  if (storeCache) return storeCache;
  try {
    const raw = JSON.parse(fs.readFileSync(storeFile(), 'utf-8'));
    storeCache = { connections: raw?.connections || {}, links: raw?.links || {} };
  } catch {
    storeCache = { connections: {}, links: {} };
  }
  return storeCache;
}

function saveStore(): void {
  if (!storeCache) return;
  try {
    fs.mkdirSync(path.dirname(storeFile()), { recursive: true });
    const tmp = `${storeFile()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(storeCache, null, 2), { encoding: 'utf-8', mode: 0o600 });
    fs.renameSync(tmp, storeFile());
  } catch (err: any) {
    console.warn('[Google Calendar] store not saved:', err?.message || err);
  }
}

const linkKey = (eventId: string, userId: string) => `${eventId}|${userId}`;

// ---------------- hooks into the FinTax calendar (set by server.ts, avoids a circular import) ----------------

export interface CalendarAccess {
  loadAllEvents(): Promise<CalendarEventRecord[]>;
  /** save without triggering FinTax -> Google again */
  saveFromGoogle(ev: CalendarEventRecord): Promise<void>;
  deleteFromGoogle(id: string): Promise<void>;
}
let calendar: CalendarAccess | null = null;

// ---------------- Google HTTP ----------------

async function tokenRequest(params: Record<string, string>): Promise<any> {
  const c = cfg();
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: c.clientId, client_secret: c.clientSecret, ...params }).toString(),
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err: any = new Error(data?.error_description || data?.error || `Google token error ${res.status}`);
    err.code = data?.error;
    throw err;
  }
  return data;
}

async function accessToken(conn: GoogleCalendarConnection): Promise<string> {
  if (conn.access_token_enc && conn.access_expires_at && conn.access_expires_at - 60_000 > Date.now()) {
    try {
      return decrypt(conn.access_token_enc);
    } catch {
      // fall through to refresh
    }
  }
  const data = await tokenRequest({ grant_type: 'refresh_token', refresh_token: decrypt(conn.refresh_token_enc) });
  conn.access_token_enc = encrypt(String(data.access_token));
  conn.access_expires_at = Date.now() + (Number(data.expires_in) || 3600) * 1000;
  saveStore();
  return String(data.access_token);
}

async function gapi(conn: GoogleCalendarConnection, method: string, urlPath: string, body?: any): Promise<{ status: number; data: any }> {
  const token = await accessToken(conn);
  const res = await fetch(`${API}${urlPath}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, data };
}

const calPath = (conn: GoogleCalendarConnection) => `/calendars/${encodeURIComponent(conn.calendar_id || 'primary')}`;

// ---------------- FinTax -> Google ----------------

function isFromGoogle(ev: CalendarEventRecord): boolean {
  return String(ev.id || '').startsWith(GOOGLE_EVENT_PREFIX) || (ev as any).source === 'google';
}

/** Google refuses events whose end is not after the start ("time range is empty"). */
function googleTimesFor(ev: CalendarEventRecord): { start: string; end: string } {
  const startMs = new Date(ev.start_utc).getTime();
  const endMs = new Date(ev.end_utc || ev.start_utc).getTime();
  const minutes = Math.max(5, parseInt(String(process.env.APPOINTMENT_DURATION_MINUTES || '60'), 10) || 60);
  const end = !isNaN(endMs) && endMs > startMs ? endMs : startMs + minutes * 60_000;
  return { start: new Date(startMs).toISOString(), end: new Date(end).toISOString() };
}

function googleBody(ev: CalendarEventRecord): any {
  const c = cfg();
  const times = googleTimesFor(ev);
  const nos = (ev.clients || []).map((x) => x.client_number).filter(Boolean);
  if (!nos.length && ev.client_number) nos.push(ev.client_number);
  const names = (ev.clients || []).map((x) => x.client_name).filter(Boolean);
  if (!names.length && ev.client_name) names.push(ev.client_name);
  // minimal (default, DSGVO): only the FinTax title + client numbers; full: also client names, place and note
  const who = c.titleMode === 'full' ? names.join(', ') : nos.length ? `KdNr ${nos.join(', ')}` : '';
  const summary = `${ev.status === 'requested' ? '⏳ ' : ''}${ev.title}${who ? ` · ${who}` : ''}`.slice(0, 250);
  const lines = [`FinTax: ${ev.type}`];
  if (c.titleMode === 'full') {
    if (ev.location_or_link) lines.push(ev.location_or_link);
    if (ev.note) lines.push('', ev.note);
  }
  if (ev.status === 'requested') lines.push('', 'Anfrage aus der Mandanten-App – in FinTax bestätigen.');
  return {
    summary,
    description: lines.join('\n').slice(0, 4000),
    location: c.titleMode === 'full' ? ev.location_or_link || undefined : undefined,
    start: { dateTime: times.start, timeZone: 'Europe/Berlin' },
    end: { dateTime: times.end, timeZone: 'Europe/Berlin' },
    status: ev.status === 'requested' ? 'tentative' : 'confirmed',
    visibility: ev.is_private ? 'private' : 'default',
    extendedProperties: { private: { fintax_id: ev.id } },
  };
}

async function pushOne(conn: GoogleCalendarConnection, ev: CalendarEventRecord): Promise<void> {
  const store = loadStore();
  const k = linkKey(ev.id, conn.user_id);
  const link = store.links[k];
  const body = googleBody(ev);
  let r: { status: number; data: any };
  if (link?.google_event_id) {
    r = await gapi(conn, 'PATCH', `${calPath(conn)}/events/${encodeURIComponent(link.google_event_id)}`, body);
    if (r.status === 404 || r.status === 410) {
      delete store.links[k];
      r = await gapi(conn, 'POST', `${calPath(conn)}/events`, body);
    }
  } else {
    r = await gapi(conn, 'POST', `${calPath(conn)}/events`, body);
  }
  if (r.status >= 200 && r.status < 300 && r.data?.id) {
    store.links[k] = { google_event_id: String(r.data.id), google_updated: String(r.data.updated || '') };
    if (conn.last_push_error) conn.last_push_error = null;
    saveStore();
  } else {
    throw new Error(`Google ${r.status}: ${r.data?.error?.message || 'write failed'}`);
  }
}

async function removeOne(conn: GoogleCalendarConnection, eventId: string): Promise<void> {
  const store = loadStore();
  const k = linkKey(eventId, conn.user_id);
  const link = store.links[k];
  if (!link) return;
  const r = await gapi(conn, 'DELETE', `${calPath(conn)}/events/${encodeURIComponent(link.google_event_id)}`);
  if (r.status < 300 || r.status === 404 || r.status === 410) {
    delete store.links[k];
    saveStore();
  } else {
    throw new Error(`Google ${r.status}: ${r.data?.error?.message || 'delete failed'}`);
  }
}

const norm = (s: string) => String(s || '').trim().toLowerCase();

function noteError(conn: GoogleCalendarConnection, err: any, what = ''): void {
  conn.last_error = String(err?.message || err).slice(0, 300);
  saveStore();
  console.warn(`[Google Calendar] ${conn.person_name}${what ? ` (${what})` : ''}: ${conn.last_error}`);
}

function notePushError(conn: GoogleCalendarConnection, ev: CalendarEventRecord, err: any): void {
  conn.last_push_error = `"${String(ev.title || ev.id).slice(0, 60)}": ${String(err?.message || err).slice(0, 200)}`;
  saveStore();
  console.warn(`[Google Calendar] ${conn.person_name}: could not send ${conn.last_push_error}`);
}

async function onEventSaved(ev: CalendarEventRecord): Promise<void> {
  if (!isConfigured() || !ev?.id || isFromGoogle(ev)) return;
  const store = loadStore();
  const people = new Set((ev.people || []).map(norm));
  for (const conn of Object.values(store.connections)) {
    try {
      if (people.has(norm(conn.person_name))) await pushOne(conn, ev);
      else await removeOne(conn, ev.id); // person was taken off the appointment
    } catch (err) {
      notePushError(conn, ev, err);
    }
  }
}

async function onEventDeleted(eventId: string): Promise<void> {
  if (!isConfigured() || !eventId || eventId.startsWith(GOOGLE_EVENT_PREFIX)) return;
  for (const conn of Object.values(loadStore().connections)) {
    try {
      await removeOne(conn, eventId);
    } catch (err) {
      noteError(conn, err);
    }
  }
}

// ---------------- Google -> FinTax ----------------

function googleTimes(item: any): { start: string; end: string } | null {
  const s = item?.start || {};
  const e = item?.end || {};
  if (s.dateTime) {
    const start = new Date(s.dateTime);
    const end = new Date(e.dateTime || s.dateTime);
    if (isNaN(start.getTime())) return null;
    return { start: start.toISOString(), end: (isNaN(end.getTime()) ? start : end).toISOString() };
  }
  if (s.date) {
    // all-day: shown 00:00–24:00 (UTC midnight of the date; the FinTax week view shows it at the top)
    const start = new Date(`${s.date}T00:00:00Z`);
    const end = new Date(`${e.date || s.date}T00:00:00Z`);
    if (isNaN(start.getTime())) return null;
    return { start: start.toISOString(), end: (end.getTime() > start.getTime() ? end : new Date(start.getTime() + 86400000)).toISOString() };
  }
  return null;
}

async function listWindow(conn: GoogleCalendarConnection): Promise<any[]> {
  const now = Date.now();
  const params = new URLSearchParams({
    timeMin: new Date(now - PULL_PAST_DAYS * 86400000).toISOString(),
    timeMax: new Date(now + PULL_FUTURE_DAYS * 86400000).toISOString(),
    singleEvents: 'true',
    showDeleted: 'true',
    maxResults: '2000', // page size; more pages follow via nextPageToken
  });
  const items: any[] = [];
  for (let page = 0; page < 10; page++) {
    const r = await gapi(conn, 'GET', `${calPath(conn)}/events?${params.toString()}`);
    if (r.status !== 200) throw new Error(`Google ${r.status}: ${r.data?.error?.message || 'read failed'}`);
    items.push(...(r.data?.items || []));
    if (!r.data?.nextPageToken) break;
    params.set('pageToken', r.data.nextPageToken);
  }
  return items;
}

async function pullOne(conn: GoogleCalendarConnection): Promise<{ updated: number; imported: number; removed: number }> {
  if (!calendar) return { updated: 0, imported: 0, removed: 0 };
  const store = loadStore();
  const items = await listWindow(conn);
  const all = await calendar.loadAllEvents();
  const byId = new Map(all.map((e) => [e.id, e]));
  const stats = { updated: 0, imported: 0, removed: 0 };
  const seenImported = new Set<string>();
  const nowIso = new Date().toISOString();

  for (const item of items) {
    const fintaxId = item?.extendedProperties?.private?.fintax_id ? String(item.extendedProperties.private.fintax_id) : '';
    if (fintaxId) {
      // an appointment that FinTax wrote to Google
      const ev = byId.get(fintaxId);
      const k = linkKey(fintaxId, conn.user_id);
      const link = store.links[k];
      if (!ev || !link || link.google_event_id !== String(item.id)) continue;
      if (link.google_updated && String(item.updated || '') === link.google_updated) continue; // our own write
      if (item.status === 'cancelled') {
        // deleted in this person's Google Calendar -> person leaves the appointment; nobody left -> deleted
        const rest = (ev.people || []).filter((p) => norm(p) !== norm(conn.person_name));
        delete store.links[k];
        if (rest.length === 0) {
          await calendar.deleteFromGoogle(ev.id);
        } else {
          await calendar.saveFromGoogle({ ...ev, people: rest, updated_at: nowIso });
        }
        stats.removed++;
        continue;
      }
      const t = googleTimes(item);
      if (!t) continue;
      const sent = googleTimesFor(ev);
      const changedTime = t.start !== sent.start || t.end !== sent.end;
      link.google_updated = String(item.updated || '');
      if (changedTime) {
        const moved = { ...ev, start_utc: t.start, end_utc: t.end, updated_at: nowIso };
        await calendar.saveFromGoogle(moved);
        byId.set(moved.id, moved);
        stats.updated++;
        // the other connected people of this appointment get the new time in their Google Calendar too
        const people = new Set((moved.people || []).map(norm));
        for (const other of Object.values(store.connections)) {
          if (other.user_id === conn.user_id || !people.has(norm(other.person_name))) continue;
          try {
            await pushOne(other, moved);
          } catch (err) {
            notePushError(other, moved, err);
          }
        }
      }
      continue;
    }

    // the person's own Google event -> private "Busy" block in FinTax
    const localId = `${GOOGLE_EVENT_PREFIX}${crypto.createHash('sha1').update(`${conn.user_id}|${item.id}`).digest('hex').slice(0, 16)}`;
    seenImported.add(localId);
    const existing = byId.get(localId);
    if (item.status === 'cancelled' || item.transparency === 'transparent') {
      // deleted, or marked "free" in Google -> does not block
      if (existing) {
        await calendar.deleteFromGoogle(localId);
        stats.removed++;
      }
      continue;
    }
    const t = googleTimes(item);
    if (!t) continue;
    const title = String(item.summary || 'Google').slice(0, 200);
    if (existing && existing.start_utc === t.start && existing.end_utc === t.end && existing.title === title) continue;
    const rec: CalendarEventRecord = {
      id: localId,
      title,
      start_utc: t.start,
      end_utc: t.end,
      type: 'Private',
      people: [conn.person_name],
      location_or_link: '',
      client_id: null,
      client_number: null,
      client_name: null,
      clients: [],
      note: 'Google Calendar',
      is_private: true,
      status: 'confirmed',
      created_by: 'Google Calendar',
      created_at: existing?.created_at || nowIso,
      updated_at: nowIso,
    };
    (rec as any).source = 'google';
    (rec as any).google_owner = conn.user_id;
    await calendar.saveFromGoogle(rec);
    if (existing) stats.updated++;
    else stats.imported++;
  }

  // imported Google events of this person that are no longer in the window answer -> remove
  const winStart = Date.now() - PULL_PAST_DAYS * 86400000;
  const winEnd = Date.now() + PULL_FUTURE_DAYS * 86400000;
  for (const ev of all) {
    if (!String(ev.id).startsWith(GOOGLE_EVENT_PREFIX) || (ev as any).google_owner !== conn.user_id) continue;
    const s = new Date(ev.start_utc).getTime();
    if (s < winStart || s > winEnd) continue;
    if (!seenImported.has(ev.id)) {
      await calendar.deleteFromGoogle(ev.id);
      stats.removed++;
    }
  }

  conn.last_sync_at = new Date().toISOString();
  conn.last_error = null;
  saveStore();
  return stats;
}

/** First connect: write the person's upcoming FinTax appointments to Google. */
async function pushUpcomingFor(conn: GoogleCalendarConnection): Promise<number> {
  if (!calendar) return 0;
  const from = Date.now() - PULL_PAST_DAYS * 86400000;
  const all = await calendar.loadAllEvents();
  let n = 0;
  for (const ev of all) {
    if (isFromGoogle(ev)) continue;
    if (!(ev.people || []).some((p) => norm(p) === norm(conn.person_name))) continue;
    if (new Date(ev.end_utc || ev.start_utc).getTime() < from) continue;
    try {
      await pushOne(conn, ev);
      n++;
    } catch (err: any) {
      notePushError(conn, ev, err);
      // access gone -> stop; any other problem only skips this one appointment
      if (err?.code === 'invalid_grant') break;
    }
  }
  return n;
}

let syncRunning = false;
async function syncAll(): Promise<void> {
  if (syncRunning || !isConfigured()) return;
  syncRunning = true;
  try {
    for (const conn of Object.values(loadStore().connections)) {
      try {
        await pullOne(conn);
      } catch (err: any) {
        if (err?.code === 'invalid_grant') err.message = 'Google access was revoked – please connect again.';
        noteError(conn, err);
      }
    }
  } finally {
    syncRunning = false;
  }
}

// ---------------- public API ----------------

export const googleCalendarService = {
  isConfigured,
  missingConfig,

  /** server.ts wires the FinTax calendar in once at start-up */
  attachCalendar(access: CalendarAccess): void {
    calendar = access;
  },

  onEventSaved(ev: CalendarEventRecord): void {
    void onEventSaved(ev).catch((err) => console.warn('[Google Calendar] push failed:', err?.message || err));
  },

  onEventDeleted(eventId: string): void {
    void onEventDeleted(eventId).catch((err) => console.warn('[Google Calendar] delete failed:', err?.message || err));
  },

  status(userId: string): {
    configured: boolean;
    missing: string[];
    connected: boolean;
    google_email?: string;
    person_name?: string;
    last_sync_at?: string;
    last_error?: string | null;
    title_mode: string;
  } {
    const conn = loadStore().connections[userId];
    return {
      configured: isConfigured(),
      missing: isConfigured() ? [] : missingConfig(),
      connected: Boolean(conn),
      google_email: conn?.google_email,
      person_name: conn?.person_name,
      last_sync_at: conn?.last_sync_at,
      last_error: conn?.last_error || conn?.last_push_error || null,
      title_mode: cfg().titleMode,
    };
  },

  /** URL of Google's consent screen for this FinTax user */
  authUrl(user: { id: string; name: string }): string {
    if (!isConfigured()) throw new Error(`Google Calendar is not set up on the server: ${missingConfig().join(', ')}`);
    const payload = Buffer.from(
      JSON.stringify({ uid: user.id, name: user.name, ts: Date.now(), n: crypto.randomBytes(8).toString('hex') })
    ).toString('base64url');
    const state = `${payload}.${sign(payload)}`;
    const c = cfg();
    const q = new URLSearchParams({
      client_id: c.clientId,
      redirect_uri: c.redirectUri,
      response_type: 'code',
      scope: SCOPES.join(' '),
      access_type: 'offline',
      prompt: 'consent',
      include_granted_scopes: 'true',
      state,
    });
    return `${AUTH_URL}?${q.toString()}`;
  },

  /** Google redirects back here with ?code&state */
  async handleCallback(code: string, state: string): Promise<{ ok: boolean; error?: string; email?: string; person?: string }> {
    if (!isConfigured()) return { ok: false, error: 'Google Calendar is not set up on the server.' };
    const [payload, sig] = String(state || '').split('.');
    if (!payload || !sig || sign(payload) !== sig) return { ok: false, error: 'Invalid sign-in link. Please try again.' };
    let st: any;
    try {
      st = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    } catch {
      return { ok: false, error: 'Invalid sign-in link. Please try again.' };
    }
    if (!st?.uid || Date.now() - Number(st.ts || 0) > STATE_MAX_AGE_MS) {
      return { ok: false, error: 'The sign-in link has expired. Please try again.' };
    }
    if (!code) return { ok: false, error: 'Google did not send a code.' };

    const tok = await tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: cfg().redirectUri });
    if (!tok.refresh_token) {
      return { ok: false, error: 'Google sent no offline access. Remove FinTax under myaccount.google.com → Security → Third-party access and connect again.' };
    }
    let email = '';
    try {
      const idPayload = String(tok.id_token || '').split('.')[1];
      if (idPayload) email = String(JSON.parse(Buffer.from(idPayload, 'base64url').toString('utf8'))?.email || '');
    } catch {
      // email is only shown in the UI
    }
    const store = loadStore();
    const conn: GoogleCalendarConnection = {
      user_id: String(st.uid),
      person_name: String(st.name || ''),
      google_email: email,
      calendar_id: 'primary',
      refresh_token_enc: encrypt(String(tok.refresh_token)),
      access_token_enc: tok.access_token ? encrypt(String(tok.access_token)) : undefined,
      access_expires_at: Date.now() + (Number(tok.expires_in) || 3600) * 1000,
      connected_at: new Date().toISOString(),
      last_error: null,
    };
    store.connections[conn.user_id] = conn;
    saveStore();
    console.log(`[Google Calendar] connected: ${conn.person_name} (${email || 'no email'})`);

    // first sync in the background
    void (async () => {
      try {
        const pushed = await pushUpcomingFor(conn);
        const pulled = await pullOne(conn);
        console.log(`[Google Calendar] first sync ${conn.person_name}: ${pushed} sent to Google, ${pulled.imported} read from Google`);
      } catch (err) {
        noteError(conn, err);
      }
    })();
    return { ok: true, email, person: conn.person_name };
  },

  async disconnect(userId: string): Promise<{ ok: boolean; removed_busy: number }> {
    const store = loadStore();
    const conn = store.connections[userId];
    if (!conn) return { ok: true, removed_busy: 0 };
    // FinTax events stay in Google (the person may still want them); only the access ends
    try {
      const refresh = decrypt(conn.refresh_token_enc);
      await fetch(`${REVOKE_URL}?token=${encodeURIComponent(refresh)}`, { method: 'POST' });
    } catch {
      // revoke is best effort
    }
    for (const k of Object.keys(store.links)) if (k.endsWith(`|${userId}`)) delete store.links[k];
    delete store.connections[userId];
    saveStore();
    // remove the imported Google "Busy" blocks of this person
    let removed = 0;
    if (calendar) {
      for (const ev of await calendar.loadAllEvents()) {
        if (String(ev.id).startsWith(GOOGLE_EVENT_PREFIX) && (ev as any).google_owner === userId) {
          await calendar.deleteFromGoogle(ev.id);
          removed++;
        }
      }
    }
    return { ok: true, removed_busy: removed };
  },

  async syncNow(userId: string): Promise<{ ok: boolean; error?: string; pushed?: number; updated?: number; imported?: number; removed?: number }> {
    const conn = loadStore().connections[userId];
    if (!conn) return { ok: false, error: 'Google Calendar is not connected.' };
    try {
      const pushed = await pushUpcomingFor(conn);
      const r = await pullOne(conn);
      return { ok: true, pushed, ...r };
    } catch (err: any) {
      noteError(conn, err);
      return { ok: false, error: conn.last_error || 'Sync failed' };
    }
  },

  start(): void {
    if (!isConfigured()) {
      console.log(`[Google Calendar] off – set ${missingConfig().join(', ')} in backend/.env to enable.`);
      return;
    }
    const minutes = cfg().syncMinutes;
    console.log(`[Google Calendar] on – Google -> FinTax every ${minutes} min.`);
    setTimeout(() => void syncAll(), 45 * 1000);
    setInterval(() => void syncAll(), minutes * 60 * 1000);
  },

  /** for tests */
  _resetCache(): void {
    storeCache = null;
  },
  _syncAll: syncAll,
};
