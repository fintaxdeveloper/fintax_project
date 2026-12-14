import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { pool } from './pgClient.js';
import { getVaultDir } from './envConfig.js';
import { fintaxInvoiceService } from './fintaxInvoiceService.js';
import { clientCalendarService } from './clientCalendarService.js';

export type CrmChannel =
  | 'call'
  | 'email'
  | 'whatsapp'
  | 'note'
  | 'appointment'
  | 'app_item'
  | 'invoice';

export interface CrmContact {
  id: string;
  name: string;
  role: string;
  phone: string;
  email: string;
  whatsapp_consent: boolean;
}

export interface CrmFollowUp {
  id: string;
  text: string;
  due_date: string; // 'YYYY-MM-DD'
  due_display: string; // 'DD/MM/YYYY'
  assignee: string;
  done: boolean;
  done_at?: string;
}

export interface CrmAppointment {
  id: string;
  title: string;
  date_iso: string; // 'YYYY-MM-DDTHH:mm'
  display_time: string; // e.g. 'Tue 08/12 4:00 p.m.'
  channel: string; // 'Phone' | 'Video' | 'At the office'
  assignee: string;
}

export interface CrmTimelineEntry {
  id: string;
  channel: CrmChannel;
  timestamp_iso: string;
  timestamp_display: string; // e.g. '03/12, 3:31 p.m.'
  direction?: 'incoming' | 'outgoing' | 'automatic';
  contact_name?: string;
  actor: string;
  duration_label?: string;
  title: string;
  body?: string;
  tag?: string; // e.g. 'Sick note', 'Overdue', 'Paid', 'At the office'
  attachment_name?: string;
  read_only?: boolean;
  open_target?: 'company_details' | 'contracts' | 'correspondence' | 'bookkeeping' | 'payroll' | 'invoices';
}

export interface StoredClientCrmRecord {
  client_id: string;
  contacts: CrmContact[];
  follow_ups: CrmFollowUp[];
  appointments: CrmAppointment[];
  timeline: CrmTimelineEntry[];
  updated_at: string;
}

export interface CrmClientListItem {
  client_id: string;
  client_number: string;
  name: string;
  industry: string;
  due_followups_count: number;
  last_contact_label: string;
}

export interface CrmClientDetailResponse {
  ok: boolean;
  client_id: string;
  client_number: string;
  name: string;
  industry: string;
  contacts: CrmContact[];
  follow_ups: Array<CrmFollowUp & { is_overdue: boolean }>;
  appointments: {
    upcoming: CrmAppointment[];
    past: CrmAppointment[];
  };
  timeline: CrmTimelineEntry[];
  due_followups_count: number;
}

let crmTableInitialized = false;

function getCrmCacheFilePath(): string {
  const dir = getVaultDir();
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return path.join(dir, 'client_crm_store.json');
}

function formatDisplayDate(isoDate: string): string {
  const parts = isoDate.slice(0, 10).split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function formatShortDateTime(date: Date): string {
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  let h = date.getHours();
  const min = String(date.getMinutes()).padStart(2, '0');
  const ampm = h >= 12 ? 'p.m.' : 'a.m.';
  h = h % 12;
  if (h === 0) h = 12;
  return `${dd}/${mm}, ${h}:${min} ${ampm}`;
}

function formatApptDisplay(dateIso: string): string {
  const dt = new Date(dateIso);
  if (isNaN(dt.getTime())) return dateIso;
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const dd = String(dt.getDate()).padStart(2, '0');
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  let h = dt.getHours();
  const min = String(dt.getMinutes()).padStart(2, '0');
  const ampm = h >= 12 ? 'p.m.' : 'a.m.';
  h = h % 12;
  if (h === 0) h = 12;
  return `${days[dt.getDay()]} ${dd}/${mm} ${h}:${min} ${ampm}`;
}

function isFollowUpOverdue(dueDateIso: string, now = new Date()): boolean {
  const parts = dueDateIso.slice(0, 10).split('-').map(Number);
  if (parts.length !== 3) return false;
  const dueUtc = Date.UTC(parts[0], parts[1] - 1, parts[2]);
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return dueUtc < todayUtc;
}

function isFollowUpDueOrOverdue(dueDateIso: string, now = new Date()): boolean {
  const parts = dueDateIso.slice(0, 10).split('-').map(Number);
  if (parts.length !== 3) return false;
  const dueUtc = Date.UTC(parts[0], parts[1] - 1, parts[2]);
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return dueUtc <= todayUtc + 7 * 24 * 60 * 60 * 1000;
}

const SEED_IDS_TO_PURGE = new Set(['750', '751', '753']);
let crmSeedCleanupDone = false;

function cleanupSeedRecords(): void {
  if (crmSeedCleanupDone) return;
  crmSeedCleanupDone = true;
  const filePath = getCrmCacheFilePath();
  if (!fs.existsSync(filePath)) return;
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
    const keys = Object.keys(parsed);
    const seedKeys = keys.filter((k) => SEED_IDS_TO_PURGE.has(k));
    if (seedKeys.length > 0) {
      const backupPath = filePath.replace(/\.json$/i, `.seed-backup-${Date.now()}.json`);
      fs.copyFileSync(filePath, backupPath);
      const kept: Record<string, StoredClientCrmRecord> = {};
      for (const k of keys) {
        if (!SEED_IDS_TO_PURGE.has(k)) {
          kept[k] = parsed[k];
        }
      }
      fs.writeFileSync(filePath, JSON.stringify(kept, null, 2), 'utf-8');
      console.log(
        `[Seed Cleanup] client_crm_store.json: removed ${seedKeys.length} seed records, kept ${Object.keys(kept).length}`
      );
    }
  } catch {}
}

function loadLocalCrmStore(): Record<string, StoredClientCrmRecord> {
  cleanupSeedRecords();
  const filePath = getCrmCacheFilePath();
  if (fs.existsSync(filePath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed;
      }
    } catch {
      // ignore invalid cache
    }
  }
  return {};
}

function saveLocalCrmStore(store: Record<string, StoredClientCrmRecord>): void {
  fs.writeFileSync(getCrmCacheFilePath(), JSON.stringify(store, null, 2), 'utf-8');
}

export const clientCrmService = {
  async initTables(): Promise<void> {
    loadLocalCrmStore();
    if (crmTableInitialized) return;
    try {
      await Promise.race([
        pool.query(`
          CREATE TABLE IF NOT EXISTS client_crm (
            client_id VARCHAR(64) PRIMARY KEY,
            payload JSONB NOT NULL DEFAULT '{}'::jsonb,
            updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
          );
        `),
        new Promise((_, reject) => setTimeout(() => reject(new Error('DB init timeout')), 2500)),
      ]);
      crmTableInitialized = true;

      const countRes: any = await Promise.race([
        pool.query(`SELECT COUNT(*)::int AS cnt FROM client_crm`),
        new Promise((_, reject) => setTimeout(() => reject(new Error('DB count timeout')), 2000)),
      ]);
      if ((countRes?.rows?.[0]?.cnt || 0) === 0) {
        const local = loadLocalCrmStore();
        for (const rec of Object.values(local)) {
          await pool.query(
            `INSERT INTO client_crm (client_id, payload)
             VALUES ($1, $2::jsonb)
             ON CONFLICT (client_id) DO NOTHING`,
            [rec.client_id, JSON.stringify(rec)]
          );
        }
      }
      console.log('[PostgreSQL] client_crm table initialized.');
    } catch (err: any) {
      console.warn('[ClientCrmService] Using local vault cache fallback:', err?.message || err);
    }
  },

  async loadAllCrmRecords(): Promise<Record<string, StoredClientCrmRecord>> {
    const store = loadLocalCrmStore();
    try {
      await this.initTables();
      const res: any = await Promise.race([
        pool.query(`SELECT client_id, payload FROM client_crm`),
        new Promise((_, reject) => setTimeout(() => reject(new Error('DB read timeout')), 2000)),
      ]);
      if (res?.rows?.length > 0) {
        for (const row of res.rows) {
          if (row.payload && typeof row.payload === 'object' && !SEED_IDS_TO_PURGE.has(String(row.client_id))) {
            // keep the newer copy: a note saved locally must not be replaced by an older DB copy
            const dbRec = row.payload as StoredClientCrmRecord;
            const localRec = store[row.client_id];
            const dbTime = Date.parse(String(dbRec.updated_at || '')) || 0;
            const localTime = Date.parse(String(localRec?.updated_at || '')) || 0;
            if (!localRec || dbTime >= localTime) store[row.client_id] = dbRec;
          }
        }
      }
    } catch (err: any) {
      console.warn('[ClientCrm] DB read failed:', err?.message || err);
    }
    return store;
  },

  async persistCrmRecord(rec: StoredClientCrmRecord): Promise<void> {
    rec.updated_at = new Date().toISOString();
    const store = loadLocalCrmStore();
    store[rec.client_id] = rec;
    saveLocalCrmStore(store);

    try {
      await Promise.race([
        pool.query(
          `INSERT INTO client_crm (client_id, payload, updated_at)
           VALUES ($1, $2::jsonb, CURRENT_TIMESTAMP)
           ON CONFLICT (client_id) DO UPDATE SET
             payload = EXCLUDED.payload,
             updated_at = CURRENT_TIMESTAMP`,
          [rec.client_id, JSON.stringify(rec)]
        ),
        new Promise((_, reject) => setTimeout(() => reject(new Error('DB write timeout')), 8000)),
      ]);
    } catch (err: any) {
      // local store already persisted; the newer local copy wins when reading
      console.warn('[ClientCrm] DB write failed (kept locally):', err?.message || err);
    }
  },

  getOrCreateSync(
    store: Record<string, StoredClientCrmRecord>,
    client: { client_id: string; client_number: string; name?: string; email?: string; phone?: string }
  ): StoredClientCrmRecord {
    const found = store[client.client_id] || store[client.client_number];
    if (found) return found;

    const contacts: CrmContact[] = [];
    if (client.email || client.phone) {
      contacts.push({
        id: `c_${client.client_id}_1`,
        name: client.name || 'Primary Contact',
        role: 'Contact',
        phone: client.phone || '',
        email: client.email || '',
        whatsapp_consent: false,
      });
    }

    return {
      client_id: client.client_id,
      contacts,
      follow_ups: [],
      appointments: [],
      timeline: [],
      updated_at: new Date().toISOString(),
    };
  },

  computeOpenFollowUpsFromStore(
    store: Record<string, StoredClientCrmRecord>,
    client: { client_id: string; client_number: string }
  ): number {
    const rec = store[client.client_id] || store[client.client_number];
    if (!rec) return 0;
    const now = new Date();
    return (rec.follow_ups || []).filter(
      (f) => !f.done && isFollowUpDueOrOverdue(f.due_date, now)
    ).length;
  },

  async listClientsOverview(
    activeClients: Array<{
      client_id: string;
      client_number: string;
      name: string;
      industry: string;
      email?: string;
      phone?: string;
    }>
  ): Promise<{ ok: boolean; due_followups_total: number; clients: CrmClientListItem[] }> {
    const store = await this.loadAllCrmRecords();
    const now = new Date();
    let totalDue = 0;

    const channelLabel: Record<CrmChannel, string> = {
      call: 'Call',
      email: 'Email',
      whatsapp: 'WhatsApp',
      note: 'Note',
      appointment: 'Appointment',
      app_item: 'App item',
      invoice: 'Invoice',
    };

    const list: CrmClientListItem[] = activeClients.map((c) => {
      const rec = this.getOrCreateSync(store, c);
      const dueCount = (rec.follow_ups || []).filter(
        (f) => !f.done && isFollowUpDueOrOverdue(f.due_date, now)
      ).length;
      totalDue += dueCount;

      const sortedTimeline = [...(rec.timeline || [])].sort((a, b) =>
        b.timestamp_iso.localeCompare(a.timestamp_iso)
      );
      const latest = sortedTimeline[0];
      const lastLabel = latest
        ? `${latest.timestamp_display} · ${channelLabel[latest.channel] || latest.channel}`
        : '—';

      return {
        client_id: c.client_id,
        client_number: c.client_number,
        name: c.name,
        industry: c.industry || 'General',
        due_followups_count: dueCount,
        last_contact_label: lastLabel,
      };
    });

    return { ok: true, due_followups_total: totalDue, clients: list };
  },

  async getClientCrmDetail(client: {
    client_id: string;
    client_number: string;
    name: string;
    industry: string;
    email?: string;
    phone?: string;
  }): Promise<CrmClientDetailResponse> {
    const store = await this.loadAllCrmRecords();
    const rec = this.getOrCreateSync(store, client);
    const now = new Date();

    const followUps = (rec.follow_ups || [])
      .filter((f) => !f.done)
      .map((f) => ({
        ...f,
        is_overdue: isFollowUpOverdue(f.due_date, now),
      }))
      .sort((a, b) => a.due_date.localeCompare(b.due_date));

    const dueCount = followUps.filter((f) => isFollowUpDueOrOverdue(f.due_date, now)).length;

    const nowMs = now.getTime();
    const upcoming: CrmAppointment[] = [];
    const past: CrmAppointment[] = [];
    // CRM appointments + calendar appointments booked for this client (Calendar → "Client")
    const allAppointments: CrmAppointment[] = [...(rec.appointments || [])];
    try {
      const events = await clientCalendarService.loadAllEvents();
      const nameLc = String(client.name || '').trim().toLowerCase();
      for (const ev of events) {
        const refs = [
          { client_id: ev.client_id || null, client_number: ev.client_number || null, client_name: ev.client_name || '' },
          ...(Array.isArray(ev.clients) ? ev.clients : []),
        ];
        const matches = refs.some(
          (r) =>
            (r.client_id && r.client_id === client.client_id) ||
            (r.client_number && String(r.client_number) === String(client.client_number)) ||
            (!r.client_id && r.client_name && nameLc && String(r.client_name).trim().toLowerCase() === nameLc)
        );
        if (!matches) continue;
        allAppointments.push({
          id: `cal_${ev.id}`,
          title: ev.title,
          date_iso: ev.start_utc,
          display_time: formatApptDisplay(ev.start_utc),
          channel: ev.type || 'Appointment',
          assignee: (ev.people || []).join(', ') || ev.created_by || '',
        });
      }
    } catch (calErr: any) {
      console.warn('[CRM] calendar appointments not loaded:', calErr?.message || calErr);
    }

    for (const ap of allAppointments) {
      const t = new Date(ap.date_iso).getTime();
      if (!isNaN(t) && t >= nowMs) {
        upcoming.push(ap);
      } else {
        past.push(ap);
      }
    }
    upcoming.sort((a, b) => a.date_iso.localeCompare(b.date_iso));
    past.sort((a, b) => b.date_iso.localeCompare(a.date_iso));

    // Merge automatic Appointment (past) and Invoice entries from DB without duplicates
    const combinedTimeline: CrmTimelineEntry[] = [...(rec.timeline || [])];

    // Timeline → "Appointment": only upcoming bookings (past ones are listed in the Appointments card)
    for (const uAp of upcoming) {
      const apDt = new Date(uAp.date_iso);
      combinedTimeline.push({
        id: `auto_ap_${uAp.id}`,
        channel: 'appointment',
        timestamp_iso: isNaN(apDt.getTime()) ? uAp.date_iso : apDt.toISOString(),
        timestamp_display: isNaN(apDt.getTime()) ? uAp.display_time : formatShortDateTime(apDt),
        direction: 'automatic',
        actor: `${uAp.assignee} · upcoming`,
        title: uAp.title,
        tag: `Upcoming · ${uAp.channel}`,
        read_only: true,
      });
    }

    // Live FinTax invoices of this client (all of them, newest first)
    try {
      const ids = [String(client.client_id || '')].filter(Boolean);
      // the dossier id and the login id can differ – also match the user with the same client number
      if (client.client_number) {
        try {
          const u = await pool.query(`SELECT id FROM users WHERE role = 'CLIENT' AND TRIM(client_number) = $1`, [
            String(client.client_number).trim(),
          ]);
          for (const r of u.rows) if (!ids.includes(String(r.id))) ids.push(String(r.id));
        } catch {}
      }
      const invRes: any = await Promise.race([
        pool.query(
          `SELECT id, client_id, invoice_number, title, amount, currency,
                  to_char(invoice_date, 'YYYY-MM-DD') AS invoice_date,
                  to_char(due_date, 'YYYY-MM-DD') AS due_date,
                  is_paid, paid_at, record_status, dunning_stage, sent_at, created_at
           FROM fintax_invoices
           WHERE client_id = ANY($1::text[])
           ORDER BY invoice_date DESC, created_at DESC`,
          [ids]
        ),
        new Promise<null>((r) => setTimeout(() => r(null), 4000)),
      ]);
      for (const row of invRes?.rows || []) {
        const recordStatus = String(row.record_status || 'SENT').toUpperCase();
        const view: any = fintaxInvoiceService.computeStatus(
          {
            ...row,
            amount: Number(row.amount || 0),
            currency: row.currency || 'EUR',
            is_paid: Boolean(row.is_paid),
          } as any,
          now
        );
        const tagLabel =
          recordStatus === 'DRAFT'
            ? 'Draft (not visible to client)'
            : view.computed_status === 'OTHER'
              ? String(view.due_badge_en || recordStatus)
              : String(view.badge_label_en || view.status || 'Open');
        const when = row.sent_at || row.created_at || `${row.invoice_date}T12:00:00`;
        const invDt = new Date(when);
        combinedTimeline.push({
          id: `auto_inv_${row.id}`,
          channel: 'invoice',
          timestamp_iso: isNaN(invDt.getTime()) ? now.toISOString() : invDt.toISOString(),
          timestamp_display: isNaN(invDt.getTime()) ? row.invoice_date : formatShortDateTime(invDt),
          direction: 'automatic',
          actor: `due ${String(row.due_date || '').split('-').reverse().join('/')}`,
          title: `${row.invoice_number} · ${row.title} · €${Number(row.amount || 0).toFixed(2)}`,
          tag: tagLabel,
          read_only: true,
          open_target: 'invoices',
        });
      }
    } catch (invErr: any) {
      console.warn('[CRM] invoices not loaded:', invErr?.message || invErr);
    }

    combinedTimeline.sort((a, b) => b.timestamp_iso.localeCompare(a.timestamp_iso));

    return {
      ok: true,
      client_id: client.client_id,
      client_number: client.client_number,
      name: client.name,
      industry: client.industry || 'General',
      contacts: rec.contacts || [],
      follow_ups: followUps,
      appointments: {
        upcoming,
        past: past.slice(0, 10),
      },
      timeline: combinedTimeline,
      due_followups_count: dueCount,
    };
  },

  async addContact(
    client: { client_id: string; client_number: string; name?: string },
    input: { name: string; role?: string; phone?: string; email?: string; whatsapp_consent?: boolean }
  ): Promise<{ ok: boolean; error?: string }> {
    if (!input.name?.trim()) return { ok: false, error: 'Contact name is required.' };
    const store = await this.loadAllCrmRecords();
    const rec = this.getOrCreateSync(store, client);

    rec.contacts.push({
      id: `c_${crypto.randomUUID().slice(0, 8)}`,
      name: input.name.trim(),
      role: (input.role || 'Contact').trim(),
      phone: (input.phone || '').trim(),
      email: (input.email || '').trim(),
      whatsapp_consent: Boolean(input.whatsapp_consent),
    });

    await this.persistCrmRecord(rec);
    return { ok: true };
  },

  async logAction(
    client: { client_id: string; client_number: string; name?: string },
    input: {
      channel: 'call' | 'email' | 'whatsapp' | 'note';
      contact_id?: string;
      contact_name?: string;
      direction?: 'incoming' | 'outgoing';
      duration_label?: string;
      title: string;
      body?: string;
      actor?: string;
      attachment_name?: string;
      follow_up?: { text: string; due_date: string; assignee?: string };
    }
  ): Promise<{ ok: boolean; error?: string }> {
    const store = await this.loadAllCrmRecords();
    const rec = this.getOrCreateSync(store, client);

    // GDPR rule: WhatsApp only allowed for contacts with whatsapp_consent: true
    if (input.channel === 'whatsapp' && input.contact_id) {
      const contact = rec.contacts.find((c) => c.id === input.contact_id);
      if (contact && !contact.whatsapp_consent) {
        return {
          ok: false,
          error: `WhatsApp consent is "no" for ${contact.name}. Please obtain consent first.`,
        };
      }
    }

    if (!input.title?.trim() && !input.body?.trim()) {
      return { ok: false, error: 'Message / summary is required.' };
    }

    const now = new Date();
    const contactName =
      input.contact_name ||
      rec.contacts.find((c) => c.id === input.contact_id)?.name;

    rec.timeline.unshift({
      id: `tl_${crypto.randomUUID().slice(0, 8)}`,
      channel: input.channel,
      timestamp_iso: now.toISOString(),
      timestamp_display: formatShortDateTime(now),
      direction: input.channel === 'note' ? undefined : input.direction || 'outgoing',
      contact_name: contactName,
      actor: input.actor || 'M. Niazi',
      duration_label: input.duration_label,
      title: (input.title || input.body || '').trim(),
      body: input.title && input.body ? input.body.trim() : undefined,
      attachment_name: input.attachment_name,
    });

    if (input.follow_up && input.follow_up.text.trim() && input.follow_up.due_date) {
      rec.follow_ups.push({
        id: `fu_${crypto.randomUUID().slice(0, 8)}`,
        text: input.follow_up.text.trim(),
        due_date: input.follow_up.due_date.slice(0, 10),
        due_display: formatDisplayDate(input.follow_up.due_date.slice(0, 10)),
        assignee: input.follow_up.assignee || input.actor || 'M. Niazi',
        done: false,
      });
    }

    await this.persistCrmRecord(rec);
    return { ok: true };
  },

  async createFollowUp(
    client: { client_id: string; client_number: string; name?: string },
    input: { text: string; due_date: string; assignee?: string }
  ): Promise<{ ok: boolean; error?: string }> {
    if (!input.text?.trim() || !input.due_date) {
      return { ok: false, error: 'Follow-up text and due date are required.' };
    }
    const store = await this.loadAllCrmRecords();
    const rec = this.getOrCreateSync(store, client);

    rec.follow_ups.push({
      id: `fu_${crypto.randomUUID().slice(0, 8)}`,
      text: input.text.trim(),
      due_date: input.due_date.slice(0, 10),
      due_display: formatDisplayDate(input.due_date.slice(0, 10)),
      assignee: input.assignee || 'Mustafa',
      done: false,
    });

    await this.persistCrmRecord(rec);
    return { ok: true };
  },

  async markFollowUpDone(
    client: { client_id: string; client_number: string; name?: string },
    followUpId: string,
    actor = 'M. Niazi'
  ): Promise<{ ok: boolean; error?: string }> {
    const store = await this.loadAllCrmRecords();
    const rec = this.getOrCreateSync(store, client);
    const fu = rec.follow_ups.find((f) => f.id === followUpId);
    if (!fu) return { ok: false, error: 'Follow-up not found' };

    const now = new Date();
    fu.done = true;
    fu.done_at = now.toISOString();

    rec.timeline.unshift({
      id: `tl_${crypto.randomUUID().slice(0, 8)}`,
      channel: 'note',
      timestamp_iso: now.toISOString(),
      timestamp_display: formatShortDateTime(now),
      actor,
      title: `Follow-up done: ${fu.text}`,
    });

    await this.persistCrmRecord(rec);
    return { ok: true };
  },

  async createAppointment(
    client: { client_id: string; client_number: string; name?: string },
    input: { title: string; date_iso: string; channel?: string; assignee?: string }
  ): Promise<{ ok: boolean; error?: string }> {
    if (!input.title?.trim() || !input.date_iso) {
      return { ok: false, error: 'Appointment title and date/time are required.' };
    }

    const startDt = new Date(input.date_iso);
    if (isNaN(startDt.getTime())) {
      return { ok: false, error: 'Invalid appointment date/time.' };
    }
    const startUtc = startDt.toISOString();
    const endUtc = new Date(startDt.getTime() + 30 * 60 * 1000).toISOString();
    const channelRaw = String(input.channel || 'Phone').trim();
    const calType =
      channelRaw === 'Video' || channelRaw === 'Phone' || channelRaw === 'At the office'
        ? channelRaw
        : 'Phone';
    const assignee = (input.assignee || 'M. Niazi').trim() || 'M. Niazi';
    const clientName = (client.name || client.client_number || client.client_id).trim();

    const calRes = await clientCalendarService.createEvent({
      title: input.title.trim(),
      start_utc: startUtc,
      end_utc: endUtc,
      type: calType,
      people: [assignee],
      client_id: client.client_id,
      client_number: client.client_number,
      client_name: clientName,
      is_prospect: false,
      clients: [
        {
          client_id: client.client_id,
          client_number: client.client_number,
          client_name: clientName,
          is_prospect: false,
        },
      ],
      note: 'Booked via CRM',
      created_by: assignee,
      status: 'confirmed',
    });

    if (!calRes.ok) {
      return { ok: false, error: calRes.error || 'Failed to create calendar appointment.' };
    }

    return { ok: true };
  },
};
