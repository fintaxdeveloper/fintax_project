import fs from 'fs';
import path from 'path';
import { pool } from './pgClient.js';
import { getVaultDir } from './envConfig.js';
import { correspondenceService, type CorrespondenceRecord } from './correspondenceService.js';

/**
 * Admin screen "a_post" – Items from the app: Correspondence.
 * Reads and updates the `correspondence` table directly (single source of truth), so every staff action
 * (In progress, Ask client, Reply + Done, amount to pay) is visible in the client app at once.
 */
export type CorrespondenceQueueStatus = 'new' | 'in_progress' | 'query' | 'done';

export interface AdminCorrespondenceQueueItem {
  id: string;
  client_id: string;
  client_number: string;
  client_name: string;
  title: string;
  sender_name: string;
  sender_category: string;
  client_request: string;
  received_at: string;
  deadline_at: string; // '' = no deadline
  deadline_source: string | null;
  diff_hours: number | null;
  urgency: 'red' | 'amber' | 'grey';
  status: CorrespondenceQueueStatus;
  assignee: string;
  submitted_data: Array<{ label: string; value: string }>;
  documents: Array<{ filename: string; document_id?: string | null; kind: 'letter' | 'answer' }>;
  reply_to_client: string;
  amount_to_pay: string;
  due_date: string;
  is_paid: boolean;
  query_message: string;
  query_at: string | null;
  client_answer: string;
  client_answer_at: string | null;
  client_answered: boolean;
  client_app_status_text: string;
  history: Array<{ timestamp: string; action: string; actor: string }>;
}

export interface AdminCorrespondenceClientSummary {
  client_id: string;
  client_number: string;
  client_name: string;
  letter_count: number;
  total_count: number;
  open_count: number;
  new_count: number;
  answered_count: number;
  last_received: string | null;
  most_urgent: AdminCorrespondenceQueueItem | null;
}

interface ClientRef {
  client_id: string;
  client_number: string;
  name: string;
}

const STATUS_MAP: Record<string, CorrespondenceQueueStatus> = {
  NEW: 'new',
  IN_PROGRESS: 'in_progress',
  QUERY: 'query',
  DONE: 'done',
};

function fmtDe(iso?: string | null): string {
  if (!iso) return '—';
  const s = String(iso).slice(0, 10);
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : s;
}

function money(n?: number | null): string {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return '';
  return Number(n).toFixed(2);
}

/** What the client sees in the app for the current status (violet box in the admin screen). */
function clientAppText(l: CorrespondenceRecord): string {
  if (l.status === 'DONE') {
    const pay = l.amount_to_pay ? ` To pay: ${money(l.amount_to_pay)} € by ${fmtDe(l.due_date || l.deadline)}.` : '';
    return `Done – "Reply from FinTax": ${l.fintax_reply || '—'}.${pay}`;
  }
  if (l.status === 'QUERY') return `Red box "Query from FinTax": ${l.query_message || '—'} (client can answer with text and/or file).`;
  if (l.status === 'IN_PROGRESS') {
    return l.client_answer_at ? 'In progress – the client answered your query.' : 'Letter "In progress".';
  }
  return 'Letter "New".';
}

let usersCache: { at: number; byId: Map<string, { name: string; client_number: string }> } | null = null;
async function loadClientUsers(): Promise<Map<string, { name: string; client_number: string }>> {
  if (usersCache && Date.now() - usersCache.at < 60000) return usersCache.byId;
  const byId = new Map<string, { name: string; client_number: string }>();
  try {
    const res: any = await Promise.race([
      pool.query(`SELECT id, name, client_number FROM users WHERE role = 'CLIENT'`),
      new Promise((_, reject) => setTimeout(() => reject(new Error('users read timeout')), 3000)),
    ]);
    for (const r of res?.rows || []) {
      byId.set(String(r.id), { name: String(r.name || ''), client_number: String(r.client_number || '').trim() });
    }
  } catch (err: any) {
    console.warn('[AdminCorrespondenceQueue] users lookup failed:', err?.message || err);
  }
  usersCache = { at: Date.now(), byId };
  return byId;
}

/* ---------- one-time takeover of the old separate queue copy (admin_correspondence_items / JSON) ---------- */
let migrationDone = false;
async function migrateLegacyQueueOnce(): Promise<void> {
  if (migrationDone) return;
  migrationDone = true;
  const flag = path.join(getVaultDir(), 'admin_correspondence_migrated_v2.flag');
  if (fs.existsSync(flag)) return;
  try {
    const legacy: any[] = [];
    const jsonPath = path.join(getVaultDir(), 'admin_correspondence_queue.json');
    if (fs.existsSync(jsonPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(jsonPath, 'utf-8'));
        if (Array.isArray(parsed)) legacy.push(...parsed);
      } catch {
        // unreadable – skip
      }
    }
    try {
      const res: any = await pool.query(`SELECT payload FROM admin_correspondence_items`);
      for (const r of res?.rows || []) legacy.push(r.payload);
    } catch {
      // table may not exist
    }
    let moved = 0;
    for (const item of legacy) {
      const qid = String(item?.id || '');
      if (!qid.startsWith('corr_real_')) continue;
      const letterId = qid.slice('corr_real_'.length);
      const letter = await correspondenceService.getById(letterId);
      if (!letter || letter.assignee || (letter.history || []).length > 1) continue;
      const st = String(item.status || '');
      const payload: any = { action: 'save', actor: 'Migration' };
      if (item.reply_to_client) payload.reply_to_client = String(item.reply_to_client);
      if (item.amount_to_pay) payload.amount_to_pay = String(item.amount_to_pay);
      await correspondenceService.staffAction(letterId, payload);
      if (item.assignee) await correspondenceService.staffAction(letterId, { action: 'assign', assignee: String(item.assignee), actor: 'Migration' });
      if (st === 'in_progress') await correspondenceService.staffAction(letterId, { action: 'start_working', actor: 'Migration' });
      if (st === 'query' && item.query_message) {
        await correspondenceService.staffAction(letterId, { action: 'ask_client', query_message: String(item.query_message), actor: 'Migration' });
      }
      if (st === 'done' && item.reply_to_client) await correspondenceService.staffAction(letterId, { action: 'done', actor: 'Migration' });
      moved++;
    }
    fs.writeFileSync(flag, new Date().toISOString(), 'utf-8');
    if (moved) console.log(`[AdminCorrespondenceQueue] took over ${moved} item(s) from the old queue copy.`);
  } catch (err: any) {
    console.warn('[AdminCorrespondenceQueue] legacy takeover skipped:', err?.message || err);
  }
}

function toQueueItem(l: CorrespondenceRecord, client: { client_number: string; name: string }, now: Date): AdminCorrespondenceQueueItem {
  const deadlineAt = l.deadline ? `${l.deadline}T23:59:00` : '';
  const diffHours = deadlineAt ? Math.round((new Date(deadlineAt).getTime() - now.getTime()) / 3600000) : null;
  const urgency: 'red' | 'amber' | 'grey' =
    l.status === 'DONE' || diffHours === null ? 'grey' : diffHours <= 24 ? 'red' : diffHours <= 72 ? 'amber' : 'grey';
  const receivedAt = l.created_at || (l.received_date ? `${l.received_date}T09:00:00` : new Date().toISOString());
  const documents: AdminCorrespondenceQueueItem['documents'] = [];
  if (l.document_id) documents.push({ filename: l.original_filename || `${l.letter_type}`, document_id: l.document_id, kind: 'letter' });
  if (l.client_answer_document_id) {
    documents.push({ filename: l.client_answer_filename || 'Answer file', document_id: l.client_answer_document_id, kind: 'answer' });
  }
  const submitted: Array<{ label: string; value: string }> = [
    { label: 'Sender', value: l.sender_name || l.sender_category || '—' },
    { label: 'Type of sender', value: l.sender_category || '—' },
    { label: 'Subject', value: l.letter_type || '—' },
    { label: 'Reference', value: l.reference_no || '—' },
    { label: 'Date of letter', value: fmtDe(l.letter_date) },
    { label: 'Received by client', value: fmtDe(l.received_date) },
    {
      label: 'Deadline',
      value: l.deadline
        ? `${fmtDe(l.deadline)}${l.deadline_source === 'objection_rule' ? ' (objection: receipt + 1 month)' : l.deadline_source === 'staff' ? ' (set by FinTax)' : ''}`
        : '—',
    },
    { label: 'Amount in letter', value: l.amount_to_pay ? `${money(l.amount_to_pay)} €` : '—' },
    { label: 'Client request', value: l.what_to_do || '—' },
  ];
  if (l.ai_summary) submitted.push({ label: 'Summary (OCR/AI)', value: l.ai_summary });
  return {
    id: l.id,
    client_id: l.client_id,
    client_number: client.client_number,
    client_name: client.name || l.client_id,
    title: l.letter_type,
    sender_name: l.sender_name || l.sender_category || '',
    sender_category: l.sender_category || '',
    client_request: l.what_to_do || '',
    received_at: receivedAt,
    deadline_at: deadlineAt,
    deadline_source: l.deadline_source || null,
    diff_hours: diffHours,
    urgency,
    status: STATUS_MAP[l.status] || 'new',
    assignee: l.assignee || '',
    submitted_data: submitted,
    documents,
    reply_to_client: l.fintax_reply || '',
    amount_to_pay: l.amount_to_pay ? money(l.amount_to_pay) : '',
    due_date: l.due_date || '',
    is_paid: Boolean(l.is_paid),
    query_message: l.query_message || '',
    query_at: l.query_at || null,
    client_answer: l.client_answer || '',
    client_answer_at: l.client_answer_at || null,
    client_answered: Boolean(l.client_answer_at && (!l.query_at || l.client_answer_at >= l.query_at)),
    client_app_status_text: clientAppText(l),
    history: [...(l.history || [])]
      .reverse()
      .map((h) => ({ timestamp: h.at, action: h.action, actor: h.actor })),
  };
}

export const adminCorrespondenceQueueService = {
  async initTables(): Promise<void> {
    await correspondenceService.initTable();
    await migrateLegacyQueueOnce();
  },

  /**
   * All items. When `overview` is given, only letters of clients that are on the Client overview are returned
   * (matched by user id or client number).
   */
  async loadAllItems(overview?: ClientRef[]): Promise<AdminCorrespondenceQueueItem[]> {
    await this.initTables();
    const [letters, users] = await Promise.all([correspondenceService.getAll(), loadClientUsers()]);
    const now = new Date();
    const out: AdminCorrespondenceQueueItem[] = [];
    for (const l of letters) {
      const u = users.get(l.client_id);
      const number = u?.client_number || '';
      let name = u?.name || '';
      if (overview) {
        const ov = overview.find((c) => c.client_id === l.client_id || (!!number && c.client_number === number));
        if (!ov) continue;
        name = ov.name || name;
      }
      out.push(toQueueItem(l, { client_number: number, name }, now));
    }
    return out;
  },

  computeOpenCountForClient(list: AdminCorrespondenceQueueItem[], client: { client_id: string; client_number: string }): number {
    return list.filter(
      (x) =>
        x.status !== 'done' &&
        (x.client_id === client.client_id || (!!client.client_number && x.client_number === client.client_number))
    ).length;
  },

  async listQueue(filters: {
    status?: string;
    search?: string;
    clientId?: string;
    overview?: ClientRef[];
  }): Promise<{ ok: boolean; open_count: number; items: AdminCorrespondenceQueueItem[]; clients: AdminCorrespondenceClientSummary[] }> {
    const all = await this.loadAllItems(filters.overview);
    const openCount = all.filter((x) => x.status !== 'done').length;
    const status = (filters.status || 'open').toLowerCase();
    const q = (filters.search || '').trim().toLowerCase();
    const cid = (filters.clientId || '').trim().toLowerCase();

    const matchesStatus = (item: AdminCorrespondenceQueueItem) => {
      if (status === 'open') return item.status !== 'done';
      if (status === 'all') return true;
      return item.status === status;
    };

    const hoursOf = (it: AdminCorrespondenceQueueItem) =>
      it.diff_hours === null || it.status === 'done' ? Number.MAX_SAFE_INTEGER : it.diff_hours;

    const filtered = all
      .filter((item) => {
        if (cid && item.client_id.toLowerCase() !== cid && item.client_number.toLowerCase() !== cid) return false;
        if (!matchesStatus(item)) return false;
        if (q) {
          const matchesNo = item.client_number.toLowerCase().startsWith(q);
          const matchesName = item.client_name.toLowerCase().includes(q) || item.title.toLowerCase().includes(q);
          if (!matchesNo && !matchesName) return false;
        }
        return true;
      })
      .sort((a, b) => {
        // client answered a query -> first; then by deadline (no deadline last), then newest
        if (a.client_answered !== b.client_answered && a.status !== 'done' && b.status !== 'done') return a.client_answered ? -1 : 1;
        const da = a.diff_hours === null ? Number.MAX_SAFE_INTEGER : a.diff_hours;
        const db = b.diff_hours === null ? Number.MAX_SAFE_INTEGER : b.diff_hours;
        if (da !== db) return da - db;
        return String(b.received_at).localeCompare(String(a.received_at));
      });

    // Build full client list from Client overview so clients without letters are also shown
    const baseClients: ClientRef[] = filters.overview
      ? filters.overview
      : Array.from(
          new Map(
            all.map((it) => [it.client_id || it.client_number, { client_id: it.client_id, client_number: it.client_number, name: it.client_name }])
          ).values()
        );

    const clients: AdminCorrespondenceClientSummary[] = baseClients
      .map((c) => {
        const clientAll = all.filter(
          (x) => x.client_id === c.client_id || (!!c.client_number && x.client_number === c.client_number)
        );
        const clientFiltered = clientAll
          .filter(matchesStatus)
          .sort((a, b) => String(b.received_at).localeCompare(String(a.received_at)));
        const mostUrgent = clientFiltered.length
          ? clientFiltered.reduce((best, it) => (hoursOf(it) < hoursOf(best) ? it : best), clientFiltered[0])
          : null;
        return {
          client_id: c.client_id,
          client_number: c.client_number,
          client_name: c.name || c.client_id,
          letter_count: clientFiltered.length,
          total_count: clientAll.length,
          open_count: clientAll.filter((it) => it.status !== 'done').length,
          new_count: clientFiltered.filter((it) => it.status === 'new').length,
          answered_count: clientFiltered.filter((it) => it.client_answered && it.status !== 'done').length,
          last_received: clientFiltered[0]?.received_at || null,
          most_urgent: mostUrgent,
        };
      })
      .filter((c) => {
        if (!q) return true;
        const matchesNo = c.client_number.toLowerCase().startsWith(q);
        const matchesName = c.client_name.toLowerCase().includes(q);
        const matchesLetter = filtered.some(
          (it) => it.client_id === c.client_id || (!!c.client_number && it.client_number === c.client_number)
        );
        return matchesNo || matchesName || matchesLetter;
      })
      .sort((a, b) => {
        const ha = a.most_urgent ? hoursOf(a.most_urgent) : Number.MAX_SAFE_INTEGER;
        const hb = b.most_urgent ? hoursOf(b.most_urgent) : Number.MAX_SAFE_INTEGER;
        if (ha !== hb) return ha - hb;
        const hasA = a.letter_count > 0 ? 0 : 1;
        const hasB = b.letter_count > 0 ? 0 : 1;
        if (hasA !== hasB) return hasA - hasB;
        if (a.last_received && b.last_received) {
          const cmp = String(b.last_received).localeCompare(String(a.last_received));
          if (cmp !== 0) return cmp;
        }
        return a.client_number.localeCompare(b.client_number, undefined, { numeric: true }) || a.client_name.localeCompare(b.client_name);
      });

    return { ok: true, open_count: openCount, items: filtered, clients };
  },

  async updateItem(
    id: string,
    payload: {
      action: 'start_working' | 'done' | 'ask_client' | 'assign' | 'save';
      assignee?: string;
      query_message?: string;
      reply_to_client?: string;
      amount_to_pay?: string;
      due_date?: string;
      deadline?: string;
      actor?: string;
    }
  ): Promise<{ ok: boolean; error?: string; item?: AdminCorrespondenceQueueItem }> {
    // old ids from the previous queue copy
    const letterId = String(id || '').startsWith('corr_real_') ? String(id).slice('corr_real_'.length) : String(id || '');
    const result = await correspondenceService.staffAction(letterId, payload);
    if (!result.ok || !result.letter) return { ok: false, error: result.error || 'Update failed' };
    const users = await loadClientUsers();
    const u = users.get(result.letter.client_id);
    return { ok: true, item: toQueueItem(result.letter, { client_number: u?.client_number || '', name: u?.name || '' }, new Date()) };
  },
};
