import fs from 'fs';
import path from 'path';
import { pool } from './pgClient.js';
import { getVaultDir } from './envConfig.js';
import { contractService } from './contractService.js';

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
  /** When the current query was sent (for the app notification). */
  query_at?: string | null;
  query_by?: string | null;
  /** Answers from the client app (text and optional file). */
  client_replies?: Array<{ at: string; text: string; filename?: string | null; file_path?: string | null }>;
}

/** Client-safe view of an open question (no server paths). */
export interface ClientContractQuery {
  queue_id: string;
  contract_id: string | null;
  contract_title: string;
  message: string;
  asked_at: string;
  asked_by: string;
}

function fmtMoney(v: any): string {
  const n = Number(v || 0);
  return `€${n.toFixed(2)}`;
}

/** Data the OCR / AI read from the uploaded contract (stored on client_contracts). */
function buildSubmittedData(row: any): Array<{ label: string; value: string }> {
  const out: Array<{ label: string; value: string }> = [];
  const add = (label: string, value: any) => {
    const v = String(value ?? '').trim();
    if (v) out.push({ label, value: v });
  };
  let x: Record<string, any> = {};
  try {
    x = typeof row.extracted_data === 'string' ? JSON.parse(row.extracted_data) : row.extracted_data || {};
  } catch {
    x = {};
  }
  const amount = Number(row.amount || 0);
  const cur = x.currency && x.currency !== 'EUR' ? `${x.currency} ${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : fmtMoney(amount);
  const amountText =
    amount > 0
      ? `${cur}${x.amount_kind === 'total' ? ' (total contract amount)' : ` ${row.rhythm || 'monthly'}`}${x.amount_is_net ? ` (${x.amount_is_net}${x.vat_rate ? `, VAT ${x.vat_rate}%` : ''})` : ''}`
      : 'not found in document';
  add('Contract partner', x.contract_partner || row.title);
  add('Address', x.partner_address);
  add('Phone', x.partner_phone);
  add('Email', x.partner_email);
  add('Website', x.website);
  add('Customer', x.customer);
  add('Customer address', x.customer_address);
  add('Customer phone', x.customer_phone);
  add('Customer email', x.customer_email);
  add('Contract number', x.contract_number);
  add('Subject', x.subject);
  add('Type', row.category || 'Other');
  out.push({ label: 'Amount', value: amountText });
  if (Number(x.total_amount) > 0 && Math.abs(Number(x.total_amount) - amount) > 0.009) {
    add('Total amount', fmtMoney(x.total_amount));
  }
  add('One-time fees', x.one_time_fees);
  add('Payment method', x.payment_method);
  add('Bank', x.bank_name);
  add('Account holder', x.account_holder);
  add('IBAN', x.iban);
  add('BIC', x.bic);
  add('Signed on', x.signing_date);
  add('Start', row.start_date);
  add('Runs until', row.runs_until);
  add('Minimum term', x.minimum_term);
  add('Duration', x.duration);
  add('Payment reference', x.payment_reference);
  add('Notice period', row.notice_period);
  add('Cancel by', row.cancel_by_date);
  add('Auto renewal', x.auto_renewal);
  // all further important fields the AI found in the document (only filled ones, no duplicates)
  if (Array.isArray(x.other_fields)) {
    const shownValues = new Set(out.map((o) => o.value.toLowerCase()));
    const shownLabels = new Set(out.map((o) => o.label.toLowerCase()));
    for (const f of x.other_fields) {
      const label = String(f?.label || '').trim();
      const value = String(f?.value ?? '').trim();
      if (!label || !value) continue;
      if (shownValues.has(value.toLowerCase()) || shownLabels.has(label.toLowerCase())) continue;
      add(label, value);
      shownValues.add(value.toLowerCase());
      shownLabels.add(label.toLowerCase());
    }
  }
  add('Notes', row.notes);
  if (row.document_filename) add('Read from', `${row.document_filename} (${x.read_by || 'OCR + AI'})`);
  return out;
}

/** List title: "Partner – €429.00 monthly" / "Partner – AED 50,000.00 total" / "Partner – amount not found". */
function buildTitle(row: any): string {
  let x: Record<string, any> = {};
  try {
    x = typeof row.extracted_data === 'string' ? JSON.parse(row.extracted_data) : row.extracted_data || {};
  } catch {
    x = {};
  }
  const name = x.contract_partner || row.title;
  const amount = Number(row.amount || 0);
  if (!(amount > 0)) return `${name} – amount not found`;
  const money = x.currency && x.currency !== 'EUR'
    ? `${x.currency} ${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    : fmtMoney(amount);
  return `${name} – ${money} ${x.amount_kind === 'total' ? 'total' : row.rhythm || 'monthly'}`;
}

/** Only a document that the client really uploaded and that still exists is listed. */
function buildDocuments(row: any): Array<{ filename: string; document_id?: string | null }> {
  const p = row.document_path ? String(row.document_path) : '';
  if (!row.document_filename || !p || !fs.existsSync(p)) return [];
  return [{ filename: String(row.document_filename), document_id: `contract:${row.id}` }];
}

let tableInitialized = false;

function getCacheFilePath(): string {
  const dir = getVaultDir();
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return path.join(dir, 'admin_contracts_queue.json');
}

const SEED_IDS_TO_PURGE = new Set(['cq_750_1', 'cq_754_1']);
let seedCleanupDone = false;

function cleanupSeedRecords(): void {
  if (seedCleanupDone) return;
  seedCleanupDone = true;
  const p = getCacheFilePath();
  if (!fs.existsSync(p)) return;
  try {
    const parsed = JSON.parse(fs.readFileSync(p, 'utf-8'));
    if (!Array.isArray(parsed)) return;
    const kept = parsed.filter((item: any) => !item || !SEED_IDS_TO_PURGE.has(String(item.id || '')));
    const removed = parsed.length - kept.length;
    if (removed > 0) {
      const backupPath = p.replace(/\.json$/i, `.seed-backup-${Date.now()}.json`);
      fs.copyFileSync(p, backupPath);
      fs.writeFileSync(p, JSON.stringify(kept, null, 2), 'utf-8');
      console.log(`[Seed Cleanup] admin_contracts_queue.json: removed ${removed} seed records, kept ${kept.length}`);
    }
  } catch {}
}

function loadLocalQueue(): AdminContractQueueItem[] {
  cleanupSeedRecords();
  const p = getCacheFilePath();
  if (fs.existsSync(p)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(p, 'utf-8'));
      if (Array.isArray(parsed)) return parsed;
    } catch {}
  }
  return [];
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
    // Step a: Read admin_contract_items from Postgres
    try {
      await this.initTables();
      const res: any = await Promise.race([
        pool.query(`SELECT payload FROM admin_contract_items`),
        new Promise((_, reject) => setTimeout(() => reject(new Error('DB read timeout')), 2000)),
      ]);
      if (res?.rows?.length > 0) {
        list = res.rows
          .map((r: any) => r.payload as AdminContractQueueItem)
          .filter((x: any) => x?.id && !SEED_IDS_TO_PURGE.has(String(x.id)));
      }
    } catch (err: any) {
      console.warn('[AdminContractsQueue] items read failed:', err?.message || err);
    }

    // Step b: Sync any new client_contracts from client app where bookkeeping_status = 'being_set_up'
    try {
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
          const existing = list.find((x) => x.id === qId || x.linked_contract_id === row.id);
          if (existing) {
            // keep the admin view in sync with what the app / OCR stored
            const freshData = buildSubmittedData(row);
            const freshDocs = [
              ...buildDocuments(row),
              ...(existing.documents || []).filter((d) => String(d.document_id || '').startsWith('reply:')),
            ];
            if (
              JSON.stringify(freshData) !== JSON.stringify(existing.submitted_data) ||
              JSON.stringify(freshDocs) !== JSON.stringify(existing.documents)
            ) {
              existing.submitted_data = freshData;
              existing.documents = freshDocs;
              existing.title = buildTitle(row);
              await this.persistItem(existing);
              changed = true;
            }
            continue;
          }
          const recAt = row.created_at ? new Date(row.created_at) : new Date();
          const dueAt = new Date(recAt.getTime() + 5 * 24 * 3600000);
          const newItem: AdminContractQueueItem = {
            id: qId,
            client_id: String(row.client_id),
            client_number: String(row.client_number || row.client_id).slice(0, 12),
            client_name: String(row.user_name || 'Client'),
            title: buildTitle(row),
            received_at: recAt.toISOString(),
            deadline_at: dueAt.toISOString(),
            diff_hours: 120,
            urgency: 'grey',
            status: 'new',
            assignee: 'M. Niazi',
            submitted_data: buildSubmittedData(row),
            documents: buildDocuments(row),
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
    } catch (err: any) {
      console.warn('[AdminContractsQueue] client_contracts sync failed:', err?.message || err);
    }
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

  /** Open questions from FinTax for one client (shown in the app). */
  async listQueriesForClient(clientId: string): Promise<ClientContractQuery[]> {
    const all = await this.loadAllItems();
    return all
      .filter((x) => x.client_id === clientId && x.status === 'query' && String(x.query_message || '').trim())
      .map((x) => {
        const askEntry = (x.history || []).find((h) => String(h.action || '').startsWith('Query sent to client'));
        return {
          queue_id: x.id,
          contract_id: x.linked_contract_id || null,
          contract_title: String(x.title || '').split(' – ')[0] || x.title,
          message: x.query_message,
          asked_at: x.query_at || askEntry?.timestamp || new Date().toISOString(),
          asked_by: x.query_by || askEntry?.actor || 'FinTax',
        };
      })
      .sort((a, b) => b.asked_at.localeCompare(a.asked_at));
  },

  /** Client answers a question (text and/or file). Back to FinTax as "in progress". */
  async answerQuery(
    id: string,
    clientId: string,
    answer: { text: string; filename?: string | null; filePath?: string | null }
  ): Promise<{ ok: boolean; error?: string }> {
    const all = await this.loadAllItems();
    const existing = all.find((x) => x.id === id);
    if (!existing || existing.client_id !== clientId) return { ok: false, error: 'Query not found' };
    if (existing.status !== 'query') return { ok: false, error: 'This query is already answered.' };
    const text = String(answer.text || '').trim();
    if (!text && !answer.filePath) return { ok: false, error: 'Please write an answer or attach a file.' };
    const now = new Date().toISOString();
    existing.client_replies = [
      ...(existing.client_replies || []),
      { at: now, text, filename: answer.filename || null, file_path: answer.filePath || null },
    ];
    if (answer.filename && answer.filePath) {
      existing.documents = [
        ...(existing.documents || []),
        { filename: answer.filename, document_id: `reply:${existing.client_replies.length - 1}` },
      ];
    }
    existing.status = 'in_progress';
    existing.history.unshift({
      timestamp: now,
      action: `Client answered${text ? `: "${text}"` : ''}${answer.filename ? ` (file: ${answer.filename})` : ''}`,
      actor: 'Client App',
    });
    await this.persistItem(existing);
    return { ok: true };
  },

  /** Admin: read the uploaded contract again with OCR + AI and update all fields. */
  async rereadDocument(id: string, actor = 'Admin'): Promise<{ ok: boolean; error?: string }> {
    const all = await this.loadAllItems();
    const item = all.find((x) => x.id === id);
    if (!item?.linked_contract_id) return { ok: false, error: 'This item has no uploaded contract.' };
    const res: any = await pool.query(`SELECT * FROM client_contracts WHERE id = $1`, [item.linked_contract_id]);
    const row = res?.rows?.[0];
    const docPath = row?.document_path ? String(row.document_path) : '';
    const vault = path.resolve(getVaultDir()) + path.sep;
    if (!docPath || !path.resolve(docPath).startsWith(vault) || !fs.existsSync(docPath)) {
      return { ok: false, error: 'Document file not found.' };
    }
    const ext = await contractService.extractContractInfoFromDocument(docPath, String(row.document_filename || 'contract'));
    if (!ext?.scan_ok) return { ok: false, error: 'The document could not be read (no text found).' };
    const keep = (v: any, old: any) => (String(v ?? '').trim() ? v : old);
    await pool.query(
      `UPDATE client_contracts
          SET title = $2, category = $3, amount = $4, rhythm = $5, start_date = $6, runs_until = $7,
              notice_period = $8, cancel_by_date = $9, extracted_data = $10::jsonb, updated_at = NOW()
        WHERE id = $1`,
      [
        row.id,
        keep(ext.title, row.title),
        keep(ext.category, row.category),
        Number(ext.amount) > 0 ? Number(ext.amount) : Number(row.amount || 0),
        keep(ext.rhythm, row.rhythm),
        keep(ext.start_date, row.start_date),
        keep(ext.runs_until, row.runs_until),
        keep(ext.notice_period, row.notice_period),
        keep(ext.cancel_by_date, row.cancel_by_date),
        JSON.stringify(ext.details || null),
      ]
    );
    const fresh: any = await pool.query(`SELECT * FROM client_contracts WHERE id = $1`, [row.id]);
    const r2 = fresh?.rows?.[0] || row;
    item.submitted_data = buildSubmittedData(r2);
    item.documents = [...buildDocuments(r2), ...(item.documents || []).filter((d) => String(d.document_id || '').startsWith('reply:'))];
    item.title = buildTitle(r2);
    item.history.unshift({ timestamp: new Date().toISOString(), action: `Document read again (${ext.details?.read_by || 'OCR'})`, actor });
    await this.persistItem(item);
    return { ok: true };
  },

  /** Server path of a contract document or a reply file (admin view). */
  async resolveDocumentPath(id: string, docRef: string): Promise<{ path: string; filename: string } | null> {
    const all = await this.loadAllItems();
    const item = all.find((x) => x.id === id);
    if (!item) return null;
    if (docRef.startsWith('reply:')) {
      const idx = Number(docRef.slice('reply:'.length));
      const r = (item.client_replies || [])[idx];
      if (r?.file_path && fs.existsSync(r.file_path)) return { path: r.file_path, filename: r.filename || 'answer' };
      return null;
    }
    if (docRef.startsWith('contract:') && item.linked_contract_id) {
      const res: any = await pool.query(
        `SELECT document_filename, document_path FROM client_contracts WHERE id = $1`,
        [item.linked_contract_id]
      );
      const row = res?.rows?.[0];
      if (row?.document_path && fs.existsSync(row.document_path)) {
        return { path: String(row.document_path), filename: String(row.document_filename || 'contract') };
      }
    }
    return null;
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
      existing.query_at = now;
      existing.query_by = actor;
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
