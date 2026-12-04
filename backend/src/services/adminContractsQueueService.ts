import fs from 'fs';
import path from 'path';
import { pool } from './pgClient.js';
import { getVaultDir } from './envConfig.js';

export type ContractQueueStatus = 'new' | 'in_progress' | 'query' | 'done';

export interface AdminContractQueueItem {
  id: string;
  client_id: string;
  client_number: string;
  client_name: string;
  title: string;
  received_at: string;
  deadline_at: string;
  diff_hours: number;
  urgency: 'red' | 'amber' | 'grey';
  status: ContractQueueStatus;
  assignee: string;
  submitted_data: Array<{ label: string; value: string }>;
  documents: Array<{ filename: string; document_id?: string | null }>;
  skr03_account: string;
  recurring_from: string;
  query_message: string;
  client_app_status_text: string;
  history: Array<{ timestamp: string; action: string; actor: string }>;
  linked_contract_id?: string | null;
}

let tableInitialized = false;

function getCacheFilePath(): string {
  const dir = getVaultDir();
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return path.join(dir, 'admin_contracts_queue.json');
}

function buildSeedQueue(now = new Date()): AdminContractQueueItem[] {
  const hrsFromNow = (h: number) => new Date(now.getTime() + h * 3600000).toISOString();
  return [
    {
      id: 'cq_750_1',
      client_id: '750',
      client_number: '750',
      client_name: 'Muster Gastro GmbH',
      title: 'Auto Leasing Rhein-Main – €429.00 monthly',
      received_at: hrsFromNow(-24),
      deadline_at: hrsFromNow(5 * 24),
      diff_hours: 5 * 24,
      urgency: 'grey',
      status: 'in_progress',
      assignee: 'Mustafa',
      submitted_data: [
        { label: 'Type', value: 'Leasing' },
        { label: 'Start', value: '05.12.2026' },
        { label: 'Amount', value: '€429.00 monthly' },
      ],
      documents: [{ filename: 'leasingvertrag.pdf', document_id: null }],
      skr03_account: '',
      recurring_from: '',
      query_message: '',
      client_app_status_text: 'Contract: "Being set up by FinTax".',
      history: [
        { timestamp: hrsFromNow(-24), action: 'Received via app', actor: 'Client App' },
        { timestamp: hrsFromNow(-20), action: 'Started working (In progress)', actor: 'Mustafa' },
      ],
    },
    {
      id: 'cq_754_1',
      client_id: '754',
      client_number: '754',
      client_name: 'Studio Luna Friseure',
      title: 'Rent increase from 1 Jan – €1,150.00',
      received_at: hrsFromNow(-4),
      deadline_at: hrsFromNow(7 * 24),
      diff_hours: 7 * 24,
      urgency: 'grey',
      status: 'new',
      assignee: 'M. Niazi',
      submitted_data: [
        { label: 'Type', value: 'Rent' },
        { label: 'Start', value: '01.01.2027' },
        { label: 'Amount', value: '€1,150.00 monthly' },
      ],
      documents: [{ filename: 'mietnachtrag_2027.pdf', document_id: null }],
      skr03_account: '',
      recurring_from: '',
      query_message: '',
      client_app_status_text: 'Contract change submitted.',
      history: [{ timestamp: hrsFromNow(-4), action: 'Received via app', actor: 'Client App' }],
    },
  ];
}

function loadLocalQueue(): AdminContractQueueItem[] {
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

function saveLocalQueue(list: AdminContractQueueItem[]): void {
  fs.writeFileSync(getCacheFilePath(), JSON.stringify(list, null, 2), 'utf-8');
}

function computeItemView(item: AdminContractQueueItem, now = new Date()): AdminContractQueueItem {
  const diffHours = Math.round((new Date(item.deadline_at).getTime() - now.getTime()) / 3600000);
  const urgency: 'red' | 'amber' | 'grey' =
    diffHours <= 24 ? 'red' : diffHours <= 72 ? 'amber' : 'grey';

  let statusText = item.client_app_status_text;
  if (item.status === 'done') {
    statusText = 'Recurring booking set up.';
  } else if (item.status === 'query') {
    statusText = `Query from FinTax: ${item.query_message || 'Please check contract details.'}`;
  } else if (item.status === 'in_progress') {
    statusText = 'Contract: "Being set up by FinTax".';
  } else {
    statusText = 'Contract submitted.';
  }

  return {
    ...item,
    diff_hours: diffHours,
    urgency,
    client_app_status_text: statusText,
  };
}

export const adminContractsQueueService = {
  async initTables(): Promise<void> {
    loadLocalQueue();
    if (tableInitialized) return;
    try {
      await Promise.race([
        pool.query(`
          CREATE TABLE IF NOT EXISTS admin_contract_items (
            id VARCHAR(64) PRIMARY KEY,
            payload JSONB NOT NULL DEFAULT '{}'::jsonb,
            updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
          );
        `),
        new Promise((_, reject) => setTimeout(() => reject(new Error('DB init timeout')), 2500)),
      ]);
      tableInitialized = true;

      const cntRes: any = await Promise.race([
        pool.query(`SELECT COUNT(*)::int AS cnt FROM admin_contract_items`),
        new Promise((_, reject) => setTimeout(() => reject(new Error('DB count timeout')), 2000)),
      ]);
      if ((cntRes?.rows?.[0]?.cnt || 0) === 0) {
        const local = loadLocalQueue();
        for (const item of local) {
          await pool.query(
            `INSERT INTO admin_contract_items (id, payload) VALUES ($1, $2::jsonb) ON CONFLICT (id) DO NOTHING`,
            [item.id, JSON.stringify(item)]
          );
        }
      }
      console.log('[PostgreSQL] admin_contract_items table initialized.');
    } catch (err: any) {
      console.warn('[AdminContractsQueueService] Using local vault cache fallback:', err?.message || err);
    }
  },

  async loadAllItems(): Promise<AdminContractQueueItem[]> {
    let list = loadLocalQueue();
    try {
      await this.initTables();
      const res: any = await Promise.race([
        pool.query(`SELECT payload FROM admin_contract_items`),
        new Promise((_, reject) => setTimeout(() => reject(new Error('DB read timeout')), 2000)),
      ]);
      if (res?.rows?.length > 0) {
        list = res.rows.map((r: any) => r.payload as AdminContractQueueItem).filter((x: any) => x?.id);
      }

      // Sync any new client_contracts from client app where bookkeeping_status = 'being_set_up'
      const ccRes: any = await Promise.race([
        pool.query(`
          SELECT c.*, u.name AS user_name, u.client_number
          FROM client_contracts c
          LEFT JOIN users u ON u.id = c.client_id
          WHERE c.bookkeeping_status = 'being_set_up'
        `),
        new Promise<null>((r) => setTimeout(() => r(null), 1500)),
      ]);
      if (ccRes?.rows?.length > 0) {
        let changed = false;
        for (const row of ccRes.rows) {
          const qId = `cq_cc_${row.id}`;
          if (list.some((x) => x.id === qId || x.linked_contract_id === row.id)) continue;
          const recAt = row.created_at ? new Date(row.created_at) : new Date();
          const dueAt = new Date(recAt.getTime() + 5 * 24 * 3600000);
          const newItem: AdminContractQueueItem = {
            id: qId,
            client_id: String(row.client_id),
            client_number: String(row.client_number || row.client_id).slice(0, 12),
            client_name: String(row.user_name || 'Client'),
            title: `${row.title} – €${Number(row.amount || 0).toFixed(2)} ${row.rhythm || 'monthly'}`,
            received_at: recAt.toISOString(),
            deadline_at: dueAt.toISOString(),
            diff_hours: 120,
            urgency: 'grey',
            status: 'new',
            assignee: 'M. Niazi',
            submitted_data: [
              { label: 'Type', value: String(row.category || 'Other') },
              { label: 'Start', value: String(row.start_date || '—') },
              { label: 'Amount', value: `€${Number(row.amount || 0).toFixed(2)} ${row.rhythm || 'monthly'}` },
            ],
            documents: row.document_filename
              ? [{ filename: String(row.document_filename), document_id: null }]
              : [],
            skr03_account: '',
            recurring_from: '',
            query_message: '',
            client_app_status_text: 'Contract submitted.',
            history: [{ timestamp: recAt.toISOString(), action: 'Received via app', actor: 'Client App' }],
            linked_contract_id: String(row.id),
          };
          list.push(newItem);
          await this.persistItem(newItem);
          changed = true;
        }
        if (changed) saveLocalQueue(list);
      }
    } catch {}
    return list;
  },

  async persistItem(item: AdminContractQueueItem): Promise<void> {
    const list = loadLocalQueue();
    const idx = list.findIndex((x) => x.id === item.id);
    if (idx >= 0) list[idx] = item;
    else list.push(item);
    saveLocalQueue(list);

    try {
      await Promise.race([
        pool.query(
          `INSERT INTO admin_contract_items (id, payload, updated_at)
           VALUES ($1, $2::jsonb, CURRENT_TIMESTAMP)
           ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, updated_at = CURRENT_TIMESTAMP`,
          [item.id, JSON.stringify(item)]
        ),
        new Promise((_, reject) => setTimeout(() => reject(new Error('DB write timeout')), 2500)),
      ]);
    } catch {}
  },

  computeOpenCountForClient(
    list: AdminContractQueueItem[],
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
  }): Promise<{ ok: boolean; open_count: number; items: AdminContractQueueItem[] }> {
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
          const matchesName = item.client_name.toLowerCase().includes(q) || item.title.toLowerCase().includes(q);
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
      skr03_account?: string;
      recurring_from?: string;
      actor?: string;
    }
  ): Promise<{ ok: boolean; error?: string; item?: AdminContractQueueItem }> {
    const all = await this.loadAllItems();
    const existing = all.find((x) => x.id === id);
    if (!existing) return { ok: false, error: 'Contract item not found' };

    const now = new Date().toISOString();
    const actor = payload.actor || 'Admin';

    if (payload.skr03_account !== undefined) existing.skr03_account = payload.skr03_account;
    if (payload.recurring_from !== undefined) existing.recurring_from = payload.recurring_from;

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
      if (!existing.skr03_account?.trim() || !existing.recurring_from?.trim()) {
        return {
          ok: false,
          error: 'Please choose Account (SKR03) and Recurring booking from date first.',
        };
      }
      existing.status = 'done';
      existing.history.unshift({
        timestamp: now,
        action: `Marked as Done (SKR03 ${existing.skr03_account}, from ${existing.recurring_from})`,
        actor,
      });
      if (existing.linked_contract_id) {
        try {
          await pool.query(
            `UPDATE client_contracts SET bookkeeping_status = 'set_up', updated_at = NOW() WHERE id = $1`,
            [existing.linked_contract_id]
          );
        } catch {}
      }
    }

    await this.persistItem(existing);
    return { ok: true, item: computeItemView(existing, new Date()) };
  },
};
