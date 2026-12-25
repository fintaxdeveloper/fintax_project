import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { pool } from './pgClient.js';
import { getVaultDir } from './envConfig.js';

export type CalendarEventType = 'At the office' | 'Video' | 'Phone' | 'Internal' | 'Private';
/** A person = the name of a user from User Management. */
export type CalendarPersonId = string;
export type CalendarRequestStatus = 'confirmed' | 'requested' | 'proposed';

export interface CalendarClientRef {
  client_id: string | null;
  client_number?: string | null;
  client_name: string;
  /** typed by hand ("Other") – not a client in the system */
  is_prospect?: boolean;
}

function cleanClients(raw: unknown): CalendarClientRef[] {
  if (!Array.isArray(raw)) return [];
  const out: CalendarClientRef[] = [];
  for (const c of raw) {
    const name = String((c as any)?.client_name || '').trim();
    const id = (c as any)?.client_id ? String((c as any).client_id) : null;
    if (!name && !id) continue;
    if (out.some((o) => (id && o.client_id === id) || (!id && !o.client_id && o.client_name.toLowerCase() === name.toLowerCase()))) continue;
    out.push({
      client_id: id,
      client_number: (c as any)?.client_number ? String((c as any).client_number) : null,
      client_name: name || id || '',
      is_prospect: Boolean((c as any)?.is_prospect) || !id,
    });
  }
  return out.slice(0, 30);
}

export interface CalendarEventRecord {
  id: string;
  title: string;
  start_utc: string; // ISO UTC string
  end_utc: string; // ISO UTC string
  type: CalendarEventType;
  people: CalendarPersonId[];
  location_or_link: string;
  client_id?: string | null;
  client_number?: string | null;
  client_name?: string | null;
  is_prospect?: boolean;
  /** All clients of the appointment (several can be chosen); client_id/… above = the first one. */
  clients?: CalendarClientRef[];
  note: string;
  is_private: boolean;
  status: CalendarRequestStatus;
  proposed_start_utc?: string | null;
  proposed_end_utc?: string | null;
  created_by: CalendarPersonId;
  created_at: string;
  updated_at: string;
}

export interface CalendarEventView extends CalendarEventRecord {
  masked_busy: boolean;
  primary_person: CalendarPersonId;
  color_hex: string;
}

let calendarTableInitialized = false;

// Listeners (Google Calendar sync): called after a FinTax appointment was saved or deleted.
type SavedListener = (ev: CalendarEventRecord) => void;
type DeletedListener = (id: string) => void;
const savedListeners: SavedListener[] = [];
const deletedListeners: DeletedListener[] = [];
function emitSaved(ev: CalendarEventRecord): void {
  for (const fn of savedListeners) {
    try {
      fn(ev);
    } catch (err: any) {
      console.warn('[ClientCalendar] listener failed:', err?.message || err);
    }
  }
}
function emitDeleted(id: string): void {
  for (const fn of deletedListeners) {
    try {
      fn(id);
    } catch (err: any) {
      console.warn('[ClientCalendar] listener failed:', err?.message || err);
    }
  }
}

function getCalendarCacheFilePath(): string {
  const dir = getVaultDir();
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return path.join(dir, 'calendar_events_store.json');
}

// Same palette + hash as the admin calendar (AdminCalendarPanel), so chip and event colours match.
const PERSON_COLORS = ['#2563eb', '#16a34a', '#d97706', '#7c3aed', '#db2777', '#0891b2', '#dc2626', '#4f46e5', '#65a30d', '#ea580c'];

function personColor(person: CalendarPersonId): string {
  let h = 0;
  for (const ch of String(person || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PERSON_COLORS[h % PERSON_COLORS.length];
}

const SEED_IDS_TO_PURGE = new Set(['cal_1', 'cal_2', 'cal_3', 'cal_4', 'cal_5', 'cal_6', 'cal_req_1']);
let calendarSeedCleanupDone = false;

function cleanupSeedRecords(): void {
  if (calendarSeedCleanupDone) return;
  calendarSeedCleanupDone = true;
  const filePath = getCalendarCacheFilePath();
  if (!fs.existsSync(filePath)) return;
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    if (!Array.isArray(parsed)) return;
    const kept = parsed.filter((ev: any) => !ev || !SEED_IDS_TO_PURGE.has(String(ev.id || '')));
    const removed = parsed.length - kept.length;
    if (removed > 0) {
      const backupPath = filePath.replace(/\.json$/i, `.seed-backup-${Date.now()}.json`);
      fs.copyFileSync(filePath, backupPath);
      fs.writeFileSync(filePath, JSON.stringify(kept, null, 2), 'utf-8');
      console.log(`[Seed Cleanup] calendar_events_store.json: removed ${removed} seed records, kept ${kept.length}`);
    }
  } catch {}
}

function loadLocalCalendarStore(): CalendarEventRecord[] {
  cleanupSeedRecords();
  const filePath = getCalendarCacheFilePath();
  if (fs.existsSync(filePath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
      if (Array.isArray(parsed)) {
        return parsed;
      }
    } catch {
      // ignore invalid cache
    }
  }
  return [];
}

function saveLocalCalendarStore(list: CalendarEventRecord[]): void {
  fs.writeFileSync(getCalendarCacheFilePath(), JSON.stringify(list, null, 2), 'utf-8');
}

export const clientCalendarService = {
  async initTables(): Promise<void> {
    loadLocalCalendarStore();
    if (calendarTableInitialized) return;
    try {
      await Promise.race([
        pool.query(`
          CREATE TABLE IF NOT EXISTS calendar_events (
            id VARCHAR(64) PRIMARY KEY,
            payload JSONB NOT NULL DEFAULT '{}'::jsonb,
            updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
          );
        `),
        new Promise((_, reject) => setTimeout(() => reject(new Error('DB init timeout')), 2500)),
      ]);
      calendarTableInitialized = true;

      const countRes: any = await Promise.race([
        pool.query(`SELECT COUNT(*)::int AS cnt FROM calendar_events`),
        new Promise((_, reject) => setTimeout(() => reject(new Error('DB count timeout')), 2000)),
      ]);
      if ((countRes?.rows?.[0]?.cnt || 0) === 0) {
        const local = loadLocalCalendarStore();
        for (const ev of local) {
          await pool.query(
            `INSERT INTO calendar_events (id, payload)
             VALUES ($1, $2::jsonb)
             ON CONFLICT (id) DO NOTHING`,
            [ev.id, JSON.stringify(ev)]
          );
        }
      }
      console.log('[PostgreSQL] calendar_events table initialized.');
    } catch (err: any) {
      console.warn('[ClientCalendarService] Using local vault cache fallback:', err?.message || err);
    }
  },

  async loadAllEvents(): Promise<CalendarEventRecord[]> {
    const local = loadLocalCalendarStore();
    try {
      await this.initTables();
      const res: any = await Promise.race([
        pool.query(`SELECT payload FROM calendar_events`),
        new Promise((_, reject) => setTimeout(() => reject(new Error('DB read timeout')), 2000)),
      ]);
      if (res?.rows?.length > 0) {
        return res.rows
          .map((r: any) => r.payload as CalendarEventRecord)
          .filter((x: any) => x && x.id && !SEED_IDS_TO_PURGE.has(String(x.id)));
      }
    } catch (err: any) {
      console.warn('[ClientCalendar] DB read failed:', err?.message || err);
    }
    return local;
  },

  onEventSaved(fn: SavedListener): void {
    savedListeners.push(fn);
  },

  onEventDeleted(fn: DeletedListener): void {
    deletedListeners.push(fn);
  },

  /** opts.silent: change came from Google Calendar -> do not notify the listeners (no echo back) */
  async persistEvent(ev: CalendarEventRecord, opts: { silent?: boolean } = {}): Promise<void> {
    ev.updated_at = new Date().toISOString();
    const list = loadLocalCalendarStore();
    const idx = list.findIndex((x) => x.id === ev.id);
    if (idx >= 0) list[idx] = ev;
    else list.push(ev);
    saveLocalCalendarStore(list);

    try {
      await Promise.race([
        pool.query(
          `INSERT INTO calendar_events (id, payload, updated_at)
           VALUES ($1, $2::jsonb, CURRENT_TIMESTAMP)
           ON CONFLICT (id) DO UPDATE SET
             payload = EXCLUDED.payload,
             updated_at = CURRENT_TIMESTAMP`,
          [ev.id, JSON.stringify(ev)]
        ),
        new Promise((_, reject) => setTimeout(() => reject(new Error('DB write timeout')), 2500)),
      ]);
    } catch {
      // local store persisted
    }
    if (!opts.silent) emitSaved(ev);
  },

  async deleteEventById(id: string, opts: { silent?: boolean } = {}): Promise<boolean> {
    const list = loadLocalCalendarStore();
    const filtered = list.filter((x) => x.id !== id);
    let deletedInDb = false;
    try {
      const r: any = await Promise.race([
        pool.query(`DELETE FROM calendar_events WHERE id = $1`, [id]),
        new Promise((_, reject) => setTimeout(() => reject(new Error('DB delete timeout')), 2000)),
      ]);
      deletedInDb = (r?.rowCount || 0) > 0;
    } catch {}
    if (filtered.length === list.length && !deletedInDb) return false;
    if (filtered.length !== list.length) saveLocalCalendarStore(filtered);
    if (!opts.silent) emitDeleted(id);
    return true;
  },

  async getCalendarView(opts: {
    view?: 'team' | 'my';
    signedInAs?: CalendarPersonId;
    peopleFilter?: CalendarPersonId[];
  }): Promise<{
    ok: boolean;
    signed_in_as: CalendarPersonId;
    today_count: number;
    events: CalendarEventView[];
    requests: CalendarEventView[];
  }> {
    const signedInAs: CalendarPersonId = opts.signedInAs || 'M. Niazi';
    const view = opts.view || 'team';
    const peopleFilter = opts.peopleFilter && opts.peopleFilter.length > 0 ? opts.peopleFilter : null;

    const all = await this.loadAllEvents();
    const now = new Date();
    const todayIsoPrefix = now.toISOString().slice(0, 10);

    const toView = (ev: CalendarEventRecord): CalendarEventView => {
      const isMine = ev.people.includes(signedInAs) || ev.created_by === signedInAs;
      const maskedBusy = ev.is_private && !isMine;
      const primary = ev.people[0] || 'M. Niazi';

      if (maskedBusy) {
        return {
          ...ev,
          title: 'Busy',
          location_or_link: '',
          client_id: null,
          client_number: null,
          client_name: null,
          clients: [],
          note: '',
          masked_busy: true,
          primary_person: primary,
          color_hex: personColor(primary),
        };
      }
      return {
        ...ev,
        masked_busy: false,
        primary_person: primary,
        color_hex: personColor(primary),
      };
    };

    const todayCount = all.filter(
      (ev) =>
        ev.status === 'confirmed' &&
        ev.start_utc.slice(0, 10) === todayIsoPrefix &&
        ev.people.includes(signedInAs)
    ).length;

    const filtered = all.filter((ev) => {
      if (view === 'my' && !ev.people.includes(signedInAs)) return false;
      if (peopleFilter && !ev.people.some((p) => peopleFilter.includes(p))) return false;
      return true;
    });

    const views = filtered
      .map(toView)
      .sort((a, b) => a.start_utc.localeCompare(b.start_utc));

    const requests = views.filter((v) => v.status === 'requested');

    return {
      ok: true,
      signed_in_as: signedInAs,
      today_count: todayCount,
      events: views,
      requests,
    };
  },

  async createEvent(input: {
    title: string;
    start_utc: string;
    end_utc: string;
    type?: CalendarEventType;
    people?: CalendarPersonId[];
    location_or_link?: string;
    client_id?: string | null;
    client_number?: string | null;
    client_name?: string | null;
    is_prospect?: boolean;
    clients?: CalendarClientRef[];
    note?: string;
    is_private?: boolean;
    created_by?: CalendarPersonId;
    status?: CalendarRequestStatus;
  }): Promise<{ ok: boolean; error?: string; event?: CalendarEventRecord }> {
    if (!input.title?.trim() || !input.start_utc || !input.end_utc) {
      return { ok: false, error: 'Title, start time, and end time are required.' };
    }
    const now = new Date().toISOString();
    const isPrivate = Boolean(input.is_private) || input.type === 'Private';
    const ev: CalendarEventRecord = {
      id: `cal_${crypto.randomUUID().slice(0, 8)}`,
      title: input.title.trim(),
      start_utc: input.start_utc,
      end_utc: input.end_utc,
      type: input.type || 'At the office',
      people: input.people && input.people.length > 0 ? input.people : ['M. Niazi'],
      location_or_link: (input.location_or_link || '').trim(),
      client_id: input.client_id || null,
      client_number: input.client_number || null,
      client_name: input.client_name || null,
      is_prospect: Boolean(input.is_prospect),
      clients: cleanClients(input.clients),
      note: (input.note || '').trim(),
      is_private: isPrivate,
      status: input.status === 'requested' ? 'requested' : 'confirmed',
      created_by: input.created_by || 'M. Niazi',
      created_at: now,
      updated_at: now,
    };
    await this.persistEvent(ev);
    return { ok: true, event: ev };
  },

  async updateEvent(
    id: string,
    patch: Partial<CalendarEventRecord>
  ): Promise<{ ok: boolean; error?: string; event?: CalendarEventRecord }> {
    const all = await this.loadAllEvents();
    const existing = all.find((x) => x.id === id);
    if (!existing) return { ok: false, error: 'Appointment not found' };

    const updated: CalendarEventRecord = {
      ...existing,
      ...(patch.title !== undefined ? { title: String(patch.title).trim() } : {}),
      ...(patch.start_utc !== undefined ? { start_utc: patch.start_utc } : {}),
      ...(patch.end_utc !== undefined ? { end_utc: patch.end_utc } : {}),
      ...(patch.type !== undefined ? { type: patch.type } : {}),
      ...(patch.people !== undefined ? { people: patch.people } : {}),
      ...(patch.location_or_link !== undefined ? { location_or_link: patch.location_or_link } : {}),
      ...(patch.client_id !== undefined ? { client_id: patch.client_id } : {}),
      ...(patch.client_number !== undefined ? { client_number: patch.client_number } : {}),
      ...(patch.client_name !== undefined ? { client_name: patch.client_name } : {}),
      ...(patch.is_prospect !== undefined ? { is_prospect: Boolean(patch.is_prospect) } : {}),
      ...(patch.clients !== undefined ? { clients: cleanClients(patch.clients) } : {}),
      ...(patch.note !== undefined ? { note: patch.note } : {}),
      ...(patch.is_private !== undefined ? { is_private: Boolean(patch.is_private) } : {}),
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      updated_at: new Date().toISOString(),
    };

    await this.persistEvent(updated);
    return { ok: true, event: updated };
  },

  async respondToRequest(
    id: string,
    action: 'confirm' | 'propose',
    proposed?: { start_utc: string; end_utc: string }
  ): Promise<{ ok: boolean; error?: string; event?: CalendarEventRecord }> {
    const all = await this.loadAllEvents();
    const existing = all.find((x) => x.id === id);
    if (!existing) return { ok: false, error: 'Request not found' };

    if (action === 'confirm') {
      existing.status = 'confirmed';
    } else if (action === 'propose' && proposed?.start_utc && proposed?.end_utc) {
      existing.status = 'proposed';
      existing.proposed_start_utc = proposed.start_utc;
      existing.proposed_end_utc = proposed.end_utc;
      existing.start_utc = proposed.start_utc;
      existing.end_utc = proposed.end_utc;
    } else {
      return { ok: false, error: 'Invalid proposal parameters' };
    }

    await this.persistEvent(existing);
    return { ok: true, event: existing };
  },

  // ------------------------------------------------------------------
  // Client app: own appointments, free times, booking requests
  // ------------------------------------------------------------------

  /** Events of one client (matched via clients[], client_id, client number or name).
   *  "Private" only hides details from other staff – a client attached to the appointment still sees it. */
  async listForClient(ref: ClientAppointmentRef): Promise<{
    upcoming: ClientAppointmentView[];
    past: ClientAppointmentView[];
    next: ClientAppointmentView | null;
  }> {
    const all = await this.loadAllEvents();
    const mine = all.filter((ev) => eventMatchesClient(ev, ref));
    const nowMs = Date.now();
    const upcoming: ClientAppointmentView[] = [];
    const past: ClientAppointmentView[] = [];
    for (const ev of mine) {
      const endMs = new Date(ev.end_utc || ev.start_utc).getTime();
      if (isNaN(endMs)) continue;
      (endMs >= nowMs ? upcoming : past).push(toClientView(ev));
    }
    upcoming.sort((a, b) => a.start_utc.localeCompare(b.start_utc));
    past.sort((a, b) => b.start_utc.localeCompare(a.start_utc));
    return { upcoming, past: past.slice(0, 50), next: upcoming[0] || null };
  },

  /** Free times for the next working days (Europe/Berlin), minus times already taken in the calendar. */
  async getFreeSlots(opts: { teamMember?: string | null; days?: number } = {}): Promise<AppointmentSlotDay[]> {
    const wantDays = Math.min(Math.max(opts.days || APPOINTMENT_DAYS, 1), 14);
    const all = await this.loadAllEvents();
    const busy = all
      .filter((ev) => {
        if (!ev.start_utc || !ev.end_utc) return false;
        // only times of the client's FinTax contact block a slot; without a contact every event blocks
        if (opts.teamMember) return (ev.people || []).includes(opts.teamMember);
        return true;
      })
      .map((ev) => [new Date(ev.start_utc).getTime(), new Date(ev.end_utc).getTime()] as [number, number])
      .filter(([a, b]) => !isNaN(a) && !isNaN(b));

    const earliest = Date.now() + APPOINTMENT_MIN_LEAD_MINUTES * 60_000;
    const out: AppointmentSlotDay[] = [];
    const today = berlinDateParts(new Date());
    for (let i = 0; i < 30 && out.length < wantDays; i++) {
      const dayUtcNoon = new Date(Date.UTC(today.y, today.m - 1, today.d + i, 12, 0));
      const y = dayUtcNoon.getUTCFullYear();
      const m = dayUtcNoon.getUTCMonth() + 1;
      const d = dayUtcNoon.getUTCDate();
      const weekday = dayUtcNoon.getUTCDay();
      if (weekday === 0 || weekday === 6) continue;
      const date = `${y}-${pad2(m)}-${pad2(d)}`;
      const slots: AppointmentSlot[] = [];
      for (const hm of APPOINTMENT_SLOT_TIMES) {
        const [hh, mm] = hm.split(':').map((x) => parseInt(x, 10));
        const startMs = berlinLocalToUtcMs(y, m, d, hh, mm);
        const endMs = startMs + APPOINTMENT_DURATION_MINUTES * 60_000;
        if (startMs < earliest) continue;
        if (busy.some(([a, b]) => a < endMs && b > startMs)) continue;
        slots.push({
          start_utc: new Date(startMs).toISOString(),
          end_utc: new Date(endMs).toISOString(),
          time_berlin: `${pad2(hh)}:${pad2(mm)}`,
        });
      }
      if (slots.length > 0) out.push({ date, weekday, slots });
    }
    return out;
  },

  /** Client books a time -> appointment request (status 'requested'), FinTax confirms it in the admin calendar. */
  async bookForClient(
    ref: ClientAppointmentRef,
    input: { topic?: string; meeting_type?: string; start_utc?: string; message?: string; teamMember?: string | null }
  ): Promise<{ ok: boolean; error?: string; appointment?: ClientAppointmentView }> {
    const topic = String(input.topic || '').trim().slice(0, 120);
    if (!topic) return { ok: false, error: 'Please choose what the appointment is about.' };
    const type = MEETING_TYPE_MAP[String(input.meeting_type || '').trim()];
    if (!type) return { ok: false, error: 'Please choose how you would like to meet.' };
    const startMs = new Date(String(input.start_utc || '')).getTime();
    if (isNaN(startMs)) return { ok: false, error: 'Please choose a time.' };

    const open = (await this.listForClient(ref)).upcoming.filter((a) => a.status === 'requested');
    if (open.length >= APPOINTMENT_MAX_OPEN_REQUESTS) {
      return { ok: false, error: 'You already have open appointment requests. FinTax will confirm them shortly.' };
    }

    const days = await this.getFreeSlots({ teamMember: input.teamMember || null });
    const slot = days.flatMap((d) => d.slots).find((s) => new Date(s.start_utc).getTime() === startMs);
    if (!slot) return { ok: false, error: 'This time is no longer free. Please choose another time.' };

    const res = await this.createEvent({
      title: topic,
      start_utc: slot.start_utc,
      end_utc: slot.end_utc,
      type,
      people: input.teamMember ? [input.teamMember] : undefined,
      location_or_link: type === 'At the office' ? APPOINTMENT_OFFICE_LABEL : '',
      client_id: ref.client_id,
      client_number: ref.client_number || null,
      client_name: ref.client_name,
      clients: [{ client_id: ref.client_id, client_number: ref.client_number || null, client_name: ref.client_name }],
      note: String(input.message || '').trim().slice(0, 2000),
      is_private: false,
      created_by: `Client: ${ref.client_name}`,
      status: 'requested',
    });
    if (!res.ok || !res.event) return { ok: false, error: res.error || 'Booking failed.' };
    return { ok: true, appointment: toClientView(res.event) };
  },
};

// ---------------- client appointment helpers ----------------

export interface ClientAppointmentRef {
  client_id: string;
  client_number?: string | null;
  client_name: string;
}

export interface ClientAppointmentView {
  id: string;
  title: string;
  start_utc: string;
  end_utc: string;
  /** local time in Germany, e.g. "2026-12-11 09:30" */
  start_berlin: string;
  end_berlin: string;
  type: CalendarEventType;
  people: string[];
  location_or_link: string;
  status: CalendarRequestStatus;
  note: string;
}

export interface AppointmentSlot {
  start_utc: string;
  end_utc: string;
  time_berlin: string;
}

export interface AppointmentSlotDay {
  /** YYYY-MM-DD (Germany) */
  date: string;
  /** 0 = Sunday … 6 = Saturday */
  weekday: number;
  slots: AppointmentSlot[];
}

function envList(name: string, fallback: string[]): string[] {
  const raw = String(process.env[name] || '').trim();
  if (!raw) return fallback;
  const list = raw.split(',').map((x) => x.trim()).filter((x) => /^\d{1,2}:\d{2}$/.test(x));
  return list.length > 0 ? list : fallback;
}
function envInt(name: string, fallback: number): number {
  const n = parseInt(String(process.env[name] || ''), 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

// Defaults can be changed in backend/.env without a code change.
const APPOINTMENT_SLOT_TIMES = envList('APPOINTMENT_SLOT_TIMES', ['09:30', '11:00', '14:00', '15:30']);
const APPOINTMENT_DURATION_MINUTES = envInt('APPOINTMENT_DURATION_MINUTES', 60);
const APPOINTMENT_DAYS = envInt('APPOINTMENT_DAYS', 5);
const APPOINTMENT_MIN_LEAD_MINUTES = envInt('APPOINTMENT_MIN_LEAD_MINUTES', 120);
const APPOINTMENT_MAX_OPEN_REQUESTS = envInt('APPOINTMENT_MAX_OPEN_REQUESTS', 3);
const APPOINTMENT_OFFICE_LABEL = String(process.env.APPOINTMENT_OFFICE_LABEL || 'FinTax office Hanau').trim();

const MEETING_TYPE_MAP: Record<string, CalendarEventType> = {
  office: 'At the office',
  video: 'Video',
  phone: 'Phone',
};

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

const berlinFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Berlin',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function berlinDateParts(d: Date): { y: number; m: number; d: number; hh: number; mm: number } {
  const parts: Record<string, string> = {};
  for (const p of berlinFmt.formatToParts(d)) parts[p.type] = p.value;
  return {
    y: parseInt(parts.year, 10),
    m: parseInt(parts.month, 10),
    d: parseInt(parts.day, 10),
    hh: parseInt(parts.hour, 10) % 24,
    mm: parseInt(parts.minute, 10),
  };
}

/** Berlin offset (ms) at a given UTC instant. */
function berlinOffsetMs(utcMs: number): number {
  const p = berlinDateParts(new Date(utcMs));
  return Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm) - Math.floor(utcMs / 60_000) * 60_000;
}

function berlinLocalToUtcMs(y: number, m: number, d: number, hh: number, mm: number): number {
  const asUtc = Date.UTC(y, m - 1, d, hh, mm);
  let utc = asUtc - berlinOffsetMs(asUtc);
  utc = asUtc - berlinOffsetMs(utc); // second pass for DST change days
  return utc;
}

function berlinLabel(iso: string): string {
  const t = new Date(iso);
  if (isNaN(t.getTime())) return '';
  const p = berlinDateParts(t);
  return `${p.y}-${pad2(p.m)}-${pad2(p.d)} ${pad2(p.hh)}:${pad2(p.mm)}`;
}

function eventMatchesClient(ev: CalendarEventRecord, ref: ClientAppointmentRef): boolean {
  const id = String(ref.client_id || '');
  const num = String(ref.client_number || '').trim();
  const nameLc = String(ref.client_name || '').trim().toLowerCase();
  const refs: CalendarClientRef[] = [
    ...(Array.isArray(ev.clients) ? ev.clients : []),
    { client_id: ev.client_id || null, client_number: ev.client_number || null, client_name: ev.client_name || '' },
  ];
  return refs.some((c) => {
    if (c.client_id && id && c.client_id === id) return true;
    if (c.client_number && num && String(c.client_number).trim() === num) return true;
    if (!c.client_id && nameLc && String(c.client_name || '').trim().toLowerCase() === nameLc) return true;
    return false;
  });
}

function toClientView(ev: CalendarEventRecord): ClientAppointmentView {
  return {
    id: ev.id,
    title: ev.title,
    start_utc: ev.start_utc,
    end_utc: ev.end_utc,
    start_berlin: berlinLabel(ev.start_utc),
    end_berlin: berlinLabel(ev.end_utc),
    type: ev.type,
    people: Array.isArray(ev.people) ? ev.people : [],
    location_or_link: ev.location_or_link || '',
    status: ev.status,
    note: ev.note || '',
  };
}
