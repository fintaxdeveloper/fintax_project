import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { pool } from './pgClient.js';
import { getVaultDir } from './envConfig.js';
import { fintaxInvoiceService } from './fintaxInvoiceService.js';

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

function buildSeedCrmRecords(now = new Date()): Record<string, StoredClientCrmRecord> {
  const isoNow = now.toISOString();
  const dayOffsetIso = (days: number, hh = 12, mm = 28) => {
    const d = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
    d.setHours(hh, mm, 0, 0);
    return d.toISOString();
  };
  const dateOnlyOffset = (days: number) => dayOffsetIso(days).slice(0, 10);

  const store: Record<string, StoredClientCrmRecord> = {};

  // 750 - Muster Gastro GmbH (Matches prototype screenshots!)
  store['750'] = {
    client_id: '750',
    contacts: [
      {
        id: 'c_750_1',
        name: 'Ahmet Yıldız',
        role: 'Managing director',
        phone: '+49 151 1111111',
        email: 'a.yildiz@muster-gastro.de',
        whatsapp_consent: true,
      },
      {
        id: 'c_750_2',
        name: 'Sabine Roth',
        role: 'Accounting',
        phone: '+49 6181 22334',
        email: 'accounting@muster-gastro.de',
        whatsapp_consent: false,
      },
    ],
    follow_ups: [
      {
        id: 'fu_750_1',
        text: 'Chase leasing contract',
        due_date: dateOnlyOffset(2),
        due_display: formatDisplayDate(dateOnlyOffset(2)),
        assignee: 'Mustafa',
        done: false,
      },
    ],
    appointments: [
      {
        id: 'ap_750_1',
        title: 'Discuss tax assessment',
        date_iso: dayOffsetIso(5, 16, 0).slice(0, 16),
        display_time: formatApptDisplay(dayOffsetIso(5, 16, 0)),
        channel: 'Phone',
        assignee: 'M. Niazi',
      },
      {
        id: 'ap_750_2',
        title: 'Payroll: questions on new employees',
        date_iso: dayOffsetIso(7, 11, 0).slice(0, 16),
        display_time: formatApptDisplay(dayOffsetIso(7, 11, 0)),
        channel: 'Video',
        assignee: 'Mustafa',
      },
      {
        id: 'ap_750_3',
        title: 'Annual review sample restaurant',
        date_iso: dayOffsetIso(-2, 10, 0).slice(0, 16),
        display_time: formatApptDisplay(dayOffsetIso(-2, 10, 0)),
        channel: 'At the office',
        assignee: 'M. Niazi',
      },
      {
        id: 'ap_750_4',
        title: 'Payroll briefing for new staff',
        date_iso: dayOffsetIso(-9, 10, 0).slice(0, 16),
        display_time: formatApptDisplay(dayOffsetIso(-9, 10, 0)),
        channel: 'At the office',
        assignee: 'Mustafa',
      },
    ],
    timeline: [
      {
        id: 'tl_750_1',
        channel: 'note',
        timestamp_iso: dayOffsetIso(0, 15, 31),
        timestamp_display: formatShortDateTime(new Date(dayOffsetIso(0, 15, 31))),
        actor: 'M. Niazi',
        title: 'Follow-up done: Call back Mr Yıldız: status Aylin Demir',
      },
      {
        id: 'tl_750_2',
        channel: 'app_item',
        timestamp_iso: dayOffsetIso(0, 9, 28),
        timestamp_display: formatShortDateTime(new Date(dayOffsetIso(0, 9, 28))),
        direction: 'automatic',
        actor: 'automatic',
        title: 'Leon Wagner – starts Monday 08:00',
        tag: 'Immediate notification',
        read_only: true,
        open_target: 'payroll',
      },
      {
        id: 'tl_750_3',
        channel: 'app_item',
        timestamp_iso: dayOffsetIso(0, 7, 28),
        timestamp_display: formatShortDateTime(new Date(dayOffsetIso(0, 7, 28))),
        direction: 'automatic',
        actor: 'automatic',
        title: 'Emre Yılmaz – sick 24–26 Nov',
        tag: 'Sick note',
        read_only: true,
        open_target: 'payroll',
      },
      {
        id: 'tl_750_4',
        channel: 'app_item',
        timestamp_iso: dayOffsetIso(0, 6, 28),
        timestamp_display: formatShortDateTime(new Date(dayOffsetIso(0, 6, 28))),
        direction: 'automatic',
        actor: 'automatic',
        title: 'Bank receipts November – 31 files',
        tag: 'Receipts',
        read_only: true,
        open_target: 'bookkeeping',
      },
      {
        id: 'tl_750_5',
        channel: 'call',
        timestamp_iso: dayOffsetIso(-1, 10, 28),
        timestamp_display: formatShortDateTime(new Date(dayOffsetIso(-1, 10, 28))),
        direction: 'incoming',
        contact_name: 'Ahmet Yıldız',
        actor: 'M. Niazi',
        duration_label: '6 min.',
        title: "Asked about Aylin's registration. Promised by Friday.",
      },
      {
        id: 'tl_750_6',
        channel: 'app_item',
        timestamp_iso: dayOffsetIso(-1, 10, 28),
        timestamp_display: formatShortDateTime(new Date(dayOffsetIso(-1, 10, 28))),
        direction: 'automatic',
        actor: 'automatic',
        title: 'Car leasing Rhine-Main – €429.00 monthly',
        tag: 'Contract',
        read_only: true,
        open_target: 'contracts',
      },
      {
        id: 'tl_750_7',
        channel: 'email',
        timestamp_iso: dayOffsetIso(-2, 10, 28),
        timestamp_display: formatShortDateTime(new Date(dayOffsetIso(-2, 10, 28))),
        direction: 'incoming',
        contact_name: 'Sabine Roth',
        actor: 'Mustafa',
        title: 'Cash book November',
        body: 'Attached the missing receipts for K-0011 to K-0014.',
        attachment_name: 'belege_k11-14.pdf',
      },
      {
        id: 'tl_750_8',
        channel: 'whatsapp',
        timestamp_iso: dayOffsetIso(-3, 12, 28),
        timestamp_display: formatShortDateTime(new Date(dayOffsetIso(-3, 12, 28))),
        direction: 'outgoing',
        contact_name: 'Ahmet Yıldız',
        actor: 'Mustafa',
        title: 'Hello Mr Yıldız, please send us the leasing contract. Thanks!',
      },
      {
        id: 'tl_750_9',
        channel: 'note',
        timestamp_iso: dayOffsetIso(-5, 12, 28),
        timestamp_display: formatShortDateTime(new Date(dayOffsetIso(-5, 12, 28))),
        actor: 'M. Niazi',
        title: 'Client plans second location in Offenbach from 2027 – more payroll/bookkeeping work.',
      },
    ],
    updated_at: isoNow,
  };

  // 751 - Taxi Rhein-Main UG
  store['751'] = {
    client_id: '751',
    contacts: [
      {
        id: 'c_751_1',
        name: 'Kemal Demir',
        role: 'Managing director',
        phone: '+49 172 2223344',
        email: 'kontakt@taxi-rheinmain.de',
        whatsapp_consent: true,
      },
    ],
    follow_ups: [
      {
        id: 'fu_751_1',
        text: 'Clarify missing September payroll list',
        due_date: dateOnlyOffset(-1),
        due_display: formatDisplayDate(dateOnlyOffset(-1)),
        assignee: 'M. Niazi',
        done: false,
      },
    ],
    appointments: [],
    timeline: [
      {
        id: 'tl_751_1',
        channel: 'call',
        timestamp_iso: dayOffsetIso(-1, 6, 28),
        timestamp_display: formatShortDateTime(new Date(dayOffsetIso(-1, 6, 28))),
        direction: 'outgoing',
        contact_name: 'Kemal Demir',
        actor: 'M. Niazi',
        duration_label: '4 min.',
        title: 'Discussed driver hours and missing September payroll confirmation.',
      },
    ],
    updated_at: isoNow,
  };

  // 753 - Café Mainblick
  store['753'] = {
    client_id: '753',
    contacts: [
      {
        id: 'c_753_1',
        name: 'Lukas Weber',
        role: 'Owner',
        phone: '+49 152 9988776',
        email: 'hallo@cafe-mainblick.de',
        whatsapp_consent: true,
      },
    ],
    follow_ups: [
      {
        id: 'fu_753_1',
        text: 'Request missing BG membership letter',
        due_date: dateOnlyOffset(3),
        due_display: formatDisplayDate(dateOnlyOffset(3)),
        assignee: 'Mustafa',
        done: false,
      },
    ],
    appointments: [],
    timeline: [
      {
        id: 'tl_753_1',
        channel: 'email',
        timestamp_iso: dayOffsetIso(-2, 0, 28),
        timestamp_display: formatShortDateTime(new Date(dayOffsetIso(-2, 0, 28))),
        direction: 'incoming',
        contact_name: 'Lukas Weber',
        actor: 'M. Niazi',
        title: 'Question regarding cash register export',
        body: 'Sent instructions for monthly Z-reports.',
      },
    ],
    updated_at: isoNow,
  };

  return store;
}

function loadLocalCrmStore(): Record<string, StoredClientCrmRecord> {
  const filePath = getCrmCacheFilePath();
  if (fs.existsSync(filePath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
      if (parsed && typeof parsed === 'object' && Object.keys(parsed).length > 0) {
        return parsed;
      }
    } catch {
      // regenerate below
    }
  }
  const seeded = buildSeedCrmRecords(new Date());
  fs.writeFileSync(filePath, JSON.stringify(seeded, null, 2), 'utf-8');
  return seeded;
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
          if (row.payload && typeof row.payload === 'object') {
            store[row.client_id] = row.payload as StoredClientCrmRecord;
          }
        }
      }
    } catch {
      // fallback to local store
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
        new Promise((_, reject) => setTimeout(() => reject(new Error('DB write timeout')), 2500)),
      ]);
    } catch {
      // local store already persisted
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
    for (const ap of rec.appointments || []) {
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

    for (const pAp of past.slice(0, 5)) {
      const apDt = new Date(pAp.date_iso);
      combinedTimeline.push({
        id: `auto_ap_${pAp.id}`,
        channel: 'appointment',
        timestamp_iso: isNaN(apDt.getTime()) ? pAp.date_iso : apDt.toISOString(),
        timestamp_display: isNaN(apDt.getTime()) ? pAp.display_time : formatShortDateTime(apDt),
        direction: 'automatic',
        actor: `${pAp.assignee} · automatic`,
        title: pAp.title,
        tag: pAp.channel,
        read_only: true,
      });
    }

    // Live FinTax invoices from DB
    try {
      const invRes: any = await Promise.race([
        pool.query(
          `SELECT id, invoice_number, title, amount, currency,
                  to_char(invoice_date, 'YYYY-MM-DD') AS invoice_date,
                  to_char(due_date, 'YYYY-MM-DD') AS due_date,
                  is_paid
           FROM fintax_invoices
           WHERE client_id = $1
           ORDER BY invoice_date DESC
           LIMIT 10`,
          [client.client_id]
        ),
        new Promise<null>((r) => setTimeout(() => r(null), 1000)),
      ]);
      if (invRes?.rows?.length > 0) {
        for (const row of invRes.rows) {
          const view = fintaxInvoiceService.computeStatus(
            {
              id: row.id,
              client_id: client.client_id,
              invoice_number: row.invoice_number,
              title: row.title,
              amount: Number(row.amount || 0),
              currency: row.currency || 'EUR',
              invoice_date: row.invoice_date,
              due_date: row.due_date,
              is_paid: Boolean(row.is_paid),
            },
            now
          );
          const invDt = new Date(`${row.invoice_date}T12:28:00`);
          const tagLabel =
            view.status === 'PAID'
              ? 'Paid'
              : view.status === 'REMINDER'
                ? 'Dunning 1'
                : view.status === 'OVERDUE'
                  ? 'Overdue'
                  : 'Open';
          combinedTimeline.push({
            id: `auto_inv_${row.id}`,
            channel: 'invoice',
            timestamp_iso: isNaN(invDt.getTime()) ? now.toISOString() : invDt.toISOString(),
            timestamp_display: isNaN(invDt.getTime()) ? row.invoice_date : formatShortDateTime(invDt),
            direction: 'automatic',
            actor: 'automatic',
            title: `${row.invoice_number} · ${row.title} · €${Number(row.amount || 0).toFixed(2)}`,
            tag: tagLabel,
            read_only: true,
            open_target: 'invoices',
          });
        }
      }
    } catch {}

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
        past: past.slice(0, 3),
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
    const store = await this.loadAllCrmRecords();
    const rec = this.getOrCreateSync(store, client);

    rec.appointments.push({
      id: `ap_${crypto.randomUUID().slice(0, 8)}`,
      title: input.title.trim(),
      date_iso: input.date_iso,
      display_time: formatApptDisplay(input.date_iso),
      channel: input.channel || 'Phone',
      assignee: input.assignee || 'M. Niazi',
    });

    await this.persistCrmRecord(rec);
    return { ok: true };
  },
};
