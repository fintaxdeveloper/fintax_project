import fs from 'fs';
import path from 'path';
import { pool } from './pgClient.js';
import { getVaultDir } from './envConfig.js';
import { correspondenceService } from './correspondenceService.js';

export type CorrespondenceQueueStatus = 'new' | 'in_progress' | 'query' | 'done';

export interface AdminCorrespondenceQueueItem {
  id: string;
  client_id: string;
  client_number: string;
  client_name: string;
  title: string;
  received_at: string;
  deadline_at: string;
  diff_hours: number;
  urgency: 'red' | 'amber' | 'grey';
  status: CorrespondenceQueueStatus;
  assignee: string;
  submitted_data: Array<{ label: string; value: string }>;
  documents: Array<{ filename: string; document_id?: string | null }>;
  reply_to_client: string;
  amount_to_pay: string;
  query_message: string;
  client_app_status_text: string;
  history: Array<{ timestamp: string; action: string; actor: string }>;
}

let tableInitialized = false;

function getCacheFilePath(): string {
  const dir = getVaultDir();
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return path.join(dir, 'admin_correspondence_queue.json');
}

function buildSeedQueue(now = new Date()): AdminCorrespondenceQueueItem[] {
  const hrsFromNow = (h: number) => new Date(now.getTime() + h * 3600000).toISOString();
  return [
    {
      id: 'corr_750_1',
      client_id: '750',
      client_number: '750',
      client_name: 'Muster Gastro GmbH',
      title: 'AOK: query about October contribution statement',
      received_at: hrsFromNow(-24),
      deadline_at: hrsFromNow(6 * 24),
      diff_hours: 6 * 24,
      urgency: 'grey',
      status: 'new',
      assignee: 'Mustafa',
      submitted_data: [
        { label: 'Sender', value: 'AOK Hessen' },
        { label: 'Reference', value: 'BN-2026-10-4471' },
        { label: 'Client request', value: 'Please reply' },
      ],
      documents: [{ filename: 'aok_rueckfrage.jpg', document_id: null }],
      reply_to_client: '',
      amount_to_pay: '',
      query_message: '',
      client_app_status_text: 'Letter "New".',
      history: [{ timestamp: hrsFromNow(-24), action: 'Received via app', actor: 'Client App' }],
    },
    {
      id: 'corr_752_1',
      client_id: '752',
      client_number: '752',
      client_name: 'Bau & Fassade Weber GmbH',
      title: 'Tax office: late surcharge VAT €48.00',
      received_at: hrsFromNow(-4),
      deadline_at: hrsFromNow(27 * 24),
      diff_hours: 27 * 24,
      urgency: 'grey',
      status: 'new',
      assignee: 'Mustafa',
      submitted_data: [
        { label: 'Sender', value: 'Finanzamt Hanau' },
        { label: 'Reference', value: '035 240 88991' },
        { label: 'Client request', value: 'Please check' },
      ],
      documents: [{ filename: 'fa_saumniszuschlag_ust.pdf', document_id: null }],
      reply_to_client: '',
      amount_to_pay: '48.00',
      query_message: '',
      client_app_status_text: 'Letter "New".',
      history: [{ timestamp: hrsFromNow(-4), action: 'Received via app', actor: 'Client App' }],
    },
  ];
}

function loadLocalQueue(): AdminCorrespondenceQueueItem[] {
  const p = getCacheFilePath();
  if (fs.existsSync(p)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(p, 'utf-8'));
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    } catch {}
  }
  const seeded = buildSeedQueue(new Date());
  fs.writeFileSync(p, JSON.stringify(seeded, null, 2), 'utf-8');
  return seeded;
}

function saveLocalQueue(list: AdminCorrespondenceQueueItem[]): void {
  fs.writeFileSync(getCacheFilePath(), JSON.stringify(list, null, 2), 'utf-8');
}

function computeItemView(
  item: AdminCorrespondenceQueueItem,
  now = new Date()
): AdminCorrespondenceQueueItem {
  const diffHours = Math.round((new Date(item.deadline_at).getTime() - now.getTime()) / 3600000);
  const urgency: 'red' | 'amber' | 'grey' =
    diffHours <= 24 ? 'red' : diffHours <= 72 ? 'amber' : 'grey';

  let statusText = item.client_app_status_text;
  if (item.status === 'done') {
    const payPart = item.amount_to_pay ? ` (Pay: €${item.amount_to_pay})` : '';
    statusText = `Replied${payPart}: "${item.reply_to_client}"`;
  } else if (item.status === 'query') {
    statusText = `Query from FinTax: ${item.query_message || 'Please check letter.'}`;
  } else if (item.status === 'in_progress') {
    statusText = 'Letter "In progress".';
  } else {
    statusText = 'Letter "New".';
  }

  return {
    ...item,
    diff_hours: diffHours,
    urgency,
    client_app_status_text: statusText,
  };
}

export const adminCorrespondenceQueueService = {
  async initTables(): Promise<void> {
    loadLocalQueue();
    if (tableInitialized) return;
    try {
      await Promise.race([
        pool.query(`
          CREATE TABLE IF NOT EXISTS admin_correspondence_items (
            id VARCHAR(64) PRIMARY KEY,
            payload JSONB NOT NULL DEFAULT '{}'::jsonb,
            updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
          );
        `),
        new Promise((_, reject) => setTimeout(() => reject(new Error('DB init timeout')), 2500)),
      ]);
      tableInitialized = true;

      const cntRes: any = await Promise.race([
        pool.query(`SELECT COUNT(*)::int AS cnt FROM admin_correspondence_items`),
        new Promise((_, reject) => setTimeout(() => reject(new Error('DB count timeout')), 2000)),
      ]);
      if ((cntRes?.rows?.[0]?.cnt || 0) === 0) {
        const local = loadLocalQueue();
        for (const item of local) {
          await pool.query(
            `INSERT INTO admin_correspondence_items (id, payload) VALUES ($1, $2::jsonb) ON CONFLICT (id) DO NOTHING`,
            [item.id, JSON.stringify(item)]
          );
        }
      }
      console.log('[PostgreSQL] admin_correspondence_items table initialized.');
    } catch (err: any) {
      console.warn('[AdminCorrespondenceQueueService] Using local vault cache fallback:', err?.message || err);
    }
  },

  async loadAllItems(): Promise<AdminCorrespondenceQueueItem[]> {
    let list = loadLocalQueue();
    try {
      await this.initTables();
      const res: any = await Promise.race([
        pool.query(`SELECT payload FROM admin_correspondence_items`),
        new Promise((_, reject) => setTimeout(() => reject(new Error('DB read timeout')), 2000)),
      ]);
      if (res?.rows?.length > 0) {
        list = res.rows
          .map((r: any) => r.payload as AdminCorrespondenceQueueItem)
          .filter((x: any) => x?.id);
      }

      // Sync any correspondence items uploaded via /api/correspondence
      const realLetters = await correspondenceService.getAll();
      if (realLetters.length > 0) {
        let changed = false;
        for (const letter of realLetters) {
          const qId = `corr_real_${letter.id}`;
          if (list.some((x) => x.id === qId)) continue;
          const recAt = letter.received_date || letter.letter_date
            ? new Date(letter.received_date || letter.letter_date!)
            : new Date();
          const dueAt = letter.deadline
            ? new Date(letter.deadline)
            : new Date(recAt.getTime() + 7 * 24 * 3600000);
          const item: AdminCorrespondenceQueueItem = {
            id: qId,
            client_id: String(letter.client_id || '750'),
            client_number: String(letter.client_id || '750').slice(0, 12),
            client_name: 'Client',
            title: `${letter.sender}: ${letter.letter_type}`,
            received_at: isNaN(recAt.getTime()) ? new Date().toISOString() : recAt.toISOString(),
            deadline_at: isNaN(dueAt.getTime())
              ? new Date(Date.now() + 7 * 24 * 3600000).toISOString()
              : dueAt.toISOString(),
            diff_hours: 144,
            urgency: letter.urgency === 'HIGH' ? 'red' : 'grey',
            status: letter.status === 'DONE' ? 'done' : 'new',
            assignee: 'Mustafa',
            submitted_data: [
              { label: 'Sender', value: letter.sender || 'Authority' },
              { label: 'Reference', value: letter.tax_number || '—' },
              { label: 'Summary', value: letter.ai_summary || '—' },
            ],
            documents: letter.original_filename
              ? [{ filename: letter.original_filename, document_id: letter.document_id }]
              : [],
            reply_to_client: '',
            amount_to_pay: '',
            query_message: '',
            client_app_status_text: 'Letter "New".',
            history: [{ timestamp: recAt.toISOString(), action: 'Received via app', actor: 'Client App' }],
          };
          list.push(item);
          await this.persistItem(item);
          changed = true;
        }
        if (changed) saveLocalQueue(list);
      }
    } catch {}
    return list;
  },

  async persistItem(item: AdminCorrespondenceQueueItem): Promise<void> {
    const list = loadLocalQueue();
    const idx = list.findIndex((x) => x.id === item.id);
    if (idx >= 0) list[idx] = item;
    else list.push(item);
    saveLocalQueue(list);

    try {
      await Promise.race([
        pool.query(
          `INSERT INTO admin_correspondence_items (id, payload, updated_at)
           VALUES ($1, $2::jsonb, CURRENT_TIMESTAMP)
           ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, updated_at = CURRENT_TIMESTAMP`,
          [item.id, JSON.stringify(item)]
        ),
        new Promise((_, reject) => setTimeout(() => reject(new Error('DB write timeout')), 2500)),
      ]);
    } catch {}
  },

  computeOpenCountForClient(
    list: AdminCorrespondenceQueueItem[],
    client: { client_id: string; client_number: string }
  ): number {
    return list.filter(
      (x) =>
        x.status !== 'done' &&
        (x.client_id === client.client_id || x.client_number === client.client_number)
    ).length;
  },

  async listQueue(filters: {
    status?: string;
    search?: string;
    clientId?: string;
  }): Promise<{ ok: boolean; open_count: number; items: AdminCorrespondenceQueueItem[] }> {
    const all = (await this.loadAllItems()).map((x) => computeItemView(x, new Date()));
    const openCount = all.filter((x) => x.status !== 'done').length;

    const status = (filters.status || 'open').toLowerCase();
    const q = (filters.search || '').trim().toLowerCase();
    const cid = (filters.clientId || '').trim().toLowerCase();

    const filtered = all
      .filter((item) => {
        if (cid && item.client_id.toLowerCase() !== cid && item.client_number.toLowerCase() !== cid) {
          return false;
        }
        if (status === 'open' && item.status === 'done') return false;
        if (status !== 'open' && status !== 'all' && item.status !== status) return false;
        if (q) {
          const matchesNo = item.client_number.toLowerCase().startsWith(q);
          const matchesName =
            item.client_name.toLowerCase().includes(q) || item.title.toLowerCase().includes(q);
          if (!matchesNo && !matchesName) return false;
        }
        return true;
      })
      .sort((a, b) => a.diff_hours - b.diff_hours);

    return { ok: true, open_count: openCount, items: filtered };
  },

  async updateItem(
    id: string,
    payload: {
      action: 'start_working' | 'done' | 'ask_client' | 'assign';
      assignee?: string;
      query_message?: string;
      reply_to_client?: string;
      amount_to_pay?: string;
      actor?: string;
    }
  ): Promise<{ ok: boolean; error?: string; item?: AdminCorrespondenceQueueItem }> {
    const all = await this.loadAllItems();
    const existing = all.find((x) => x.id === id);
    if (!existing) return { ok: false, error: 'Correspondence item not found' };

    const now = new Date().toISOString();
    const actor = payload.actor || 'Admin';

    if (payload.reply_to_client !== undefined) existing.reply_to_client = payload.reply_to_client;
    if (payload.amount_to_pay !== undefined) existing.amount_to_pay = payload.amount_to_pay;

    if (payload.action === 'assign' && payload.assignee) {
      existing.assignee = payload.assignee;
      existing.history.unshift({ timestamp: now, action: `Assigned to ${payload.assignee}`, actor });
    } else if (payload.action === 'start_working') {
      existing.status = 'in_progress';
      existing.history.unshift({ timestamp: now, action: 'Started working (In progress)', actor });
    } else if (payload.action === 'ask_client') {
      if (!payload.query_message?.trim()) {
        return { ok: false, error: 'Please enter a query message for the client.' };
      }
      existing.status = 'query';
      existing.query_message = payload.query_message.trim();
      existing.history.unshift({
        timestamp: now,
        action: `Query sent to client: "${existing.query_message}"`,
        actor,
      });
    } else if (payload.action === 'done') {
      if (!existing.reply_to_client?.trim()) {
        return { ok: false, error: 'A reply to the client is required before marking as Done.' };
      }
      existing.status = 'done';
      existing.history.unshift({
        timestamp: now,
        action: `Replied & marked Done${existing.amount_to_pay ? ` (Amount: €${existing.amount_to_pay})` : ''}`,
        actor,
      });
    }

    await this.persistItem(existing);
    return { ok: true, item: computeItemView(existing, new Date()) };
  },
};
