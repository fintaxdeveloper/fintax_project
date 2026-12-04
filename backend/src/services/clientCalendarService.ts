import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { pool } from './pgClient.js';
import { getVaultDir } from './envConfig.js';

export type CalendarEventType = 'At the office' | 'Video' | 'Phone' | 'Internal' | 'Private';
export type CalendarPersonId = 'M. Niazi' | 'Mustafa' | 'Team Dubai';
export type CalendarRequestStatus = 'confirmed' | 'requested' | 'proposed';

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

function getCalendarCacheFilePath(): string {
  const dir = getVaultDir();
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return path.join(dir, 'calendar_events_store.json');
}

function personColor(person: CalendarPersonId): string {
  if (person === 'Mustafa') return '#16a34a';
  if (person === 'Team Dubai') return '#d97706';
  return '#2563eb';
}

/**
 * Builds realistic seed appointments around the current week (Mon..Sun) so the Week/Month/List views
 * immediately look populated and match the prototype screenshots.
 */
function buildSeedCalendarEvents(now = new Date()): CalendarEventRecord[] {
  const day = now.getDay(); // 0=Sun, 1=Mon
  const diffToMon = day === 0 ? -6 : 1 - day;
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diffToMon);

  const utcAtBerlin = (dayOffset: number, hourBerlin: number, minute = 0): string => {
    // CET = UTC+1 in winter; construct local-like UTC shifted by -1h
    const d = new Date(
      Date.UTC(
        monday.getFullYear(),
        monday.getMonth(),
        monday.getDate() + dayOffset,
        hourBerlin - 1,
        minute,
        0
      )
    );
    return d.toISOString();
  };

  const isoNow = now.toISOString();

  return [
    {
      id: 'cal_1',
      title: 'Team meeting',
      start_utc: utcAtBerlin(0, 9, 0),
      end_utc: utcAtBerlin(0, 10, 0),
      type: 'Internal',
      people: ['M. Niazi', 'Mustafa'],
      location_or_link: 'Büro Hanau · Konferenzraum',
      client_id: null,
      client_number: null,
      client_name: null,
      note: 'Weekly mandate & deadline alignment.',
      is_private: false,
      status: 'confirmed',
      created_by: 'M. Niazi',
      created_at: isoNow,
      updated_at: isoNow,
    },
    {
      id: 'cal_2',
      title: '750 · Annual review sample restaurant',
      start_utc: utcAtBerlin(1, 10, 0),
      end_utc: utcAtBerlin(1, 11, 0),
      type: 'At the office',
      people: ['M. Niazi'],
      location_or_link: 'Büro Hanau',
      client_id: '750',
      client_number: '750',
      client_name: 'Muster Gastro GmbH',
      note: 'Second location Offenbach, payroll from 2027.',
      is_private: false,
      status: 'confirmed',
      created_by: 'M. Niazi',
      created_at: isoNow,
      updated_at: isoNow,
    },
    {
      id: 'cal_3',
      title: '751 · Taxi Rhein-Main Check-in',
      start_utc: utcAtBerlin(1, 10, 0),
      end_utc: utcAtBerlin(1, 10, 45),
      type: 'Phone',
      people: ['Team Dubai'],
      location_or_link: '+49 172 2223344',
      client_id: '751',
      client_number: '751',
      client_name: 'Taxi Rhein-Main UG',
      note: 'Clarify September driver payroll.',
      is_private: false,
      status: 'confirmed',
      created_by: 'Team Dubai',
      created_at: isoNow,
      updated_at: isoNow,
    },
    {
      id: 'cal_4',
      title: "Doctor's appointment",
      start_utc: utcAtBerlin(2, 11, 0),
      end_utc: utcAtBerlin(2, 12, 0),
      type: 'Private',
      people: ['M. Niazi'],
      location_or_link: 'Hanau',
      client_id: null,
      client_number: null,
      client_name: null,
      note: 'Private medical appointment',
      is_private: true,
      status: 'confirmed',
      created_by: 'M. Niazi',
      created_at: isoNow,
      updated_at: isoNow,
    },
    {
      id: 'cal_5',
      title: 'GmbH formation – first meeting (UAE)',
      start_utc: utcAtBerlin(3, 14, 0),
      end_utc: utcAtBerlin(3, 15, 0),
      type: 'Video',
      people: ['M. Niazi', 'Team Dubai'],
      location_or_link: 'Google Meet',
      client_id: null,
      client_number: null,
      client_name: 'Prospect',
      is_prospect: true,
      note: 'Prospect from Dubai, GmbH formation in Frankfurt',
      is_private: false,
      status: 'confirmed',
      created_by: 'M. Niazi',
      created_at: isoNow,
      updated_at: isoNow,
    },
    {
      id: 'cal_6',
      title: '752 · Receipt handover Bau & Fassade',
      start_utc: utcAtBerlin(4, 9, 30),
      end_utc: utcAtBerlin(4, 10, 30),
      type: 'At the office',
      people: ['Mustafa'],
      location_or_link: 'Büro Hanau',
      client_id: '752',
      client_number: '752',
      client_name: 'Bau & Fassade Weber GmbH',
      note: '',
      is_private: false,
      status: 'confirmed',
      created_by: 'Mustafa',
      created_at: isoNow,
      updated_at: isoNow,
    },
    {
      id: 'cal_req_1',
      title: 'Discuss tax assessment',
      start_utc: utcAtBerlin(4, 15, 0),
      end_utc: utcAtBerlin(4, 15, 45),
      type: 'Phone',
      people: ['M. Niazi'],
      location_or_link: '+49 151 1111111',
      client_id: '750',
      client_number: '750',
      client_name: 'Muster Gastro GmbH',
      note: 'Requested via Client App: questions on Q4 tax prepayments.',
      is_private: false,
      status: 'requested',
      created_by: 'M. Niazi',
      created_at: isoNow,
      updated_at: isoNow,
    },
  ];
}

function loadLocalCalendarStore(): CalendarEventRecord[] {
  const filePath = getCalendarCacheFilePath();
  if (fs.existsSync(filePath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    } catch {
      // regenerate below
    }
  }
  const seeded = buildSeedCalendarEvents(new Date());
  fs.writeFileSync(filePath, JSON.stringify(seeded, null, 2), 'utf-8');
  return seeded;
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
          .filter((x: any) => x && x.id);
      }
    } catch {
      // fallback to local
    }
    return local;
  },

  async persistEvent(ev: CalendarEventRecord): Promise<void> {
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
  },

  async deleteEventById(id: string): Promise<boolean> {
    const list = loadLocalCalendarStore();
    const filtered = list.filter((x) => x.id !== id);
    if (filtered.length === list.length) return false;
    saveLocalCalendarStore(filtered);

    try {
      await Promise.race([
        pool.query(`DELETE FROM calendar_events WHERE id = $1`, [id]),
        new Promise((_, reject) => setTimeout(() => reject(new Error('DB delete timeout')), 2000)),
      ]);
    } catch {}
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
    note?: string;
    is_private?: boolean;
    created_by?: CalendarPersonId;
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
      note: (input.note || '').trim(),
      is_private: isPrivate,
      status: 'confirmed',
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
};
