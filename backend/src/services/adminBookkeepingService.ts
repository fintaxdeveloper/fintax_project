import fs from 'fs';
import path from 'path';
import { pool } from './pgClient.js';
import { getVaultDir } from './envConfig.js';
import { dbService } from './dbService.js';
import {
  bankMonthService,
  BankAccountLite,
  ScopeDataLoader,
} from './bankMonthService.js';
import { reviewService } from './reviewService.js';
import { monthLockService } from './monthLockService.js';
import { DocumentRecord } from '../types/document.js';

export interface BookkeepingHelpers {
  loadBankAccountsSafe: (clientId: string) => Promise<BankAccountLite[]>;
  bankClientDocs: (clientId: string) => DocumentRecord[];
  bankStatementTexts: (
    docs: DocumentRecord[],
    accounts: BankAccountLite[]
  ) => Promise<Map<string, string>>;
  loadBankMonthScope: ScopeDataLoader;
  loadBankMonthScopeCachedOnly?: ScopeDataLoader;
  invalidateMonthGate?: (clientId: string, year: number, month: number) => void;
}

export interface WorkflowEntry {
  who: string;
  when: string;
  what: 'start_working' | 'done' | 'ask_client' | 'request' | 'no_receipt_needed' | 'accept_difference' | 'ask_all_open';
  query_text?: string;
}

export interface BookkeepingClientSummaryRow {
  client_id: string;
  client_number: string;
  client_name: string;
  bank_open: number;
  cash_open: number;
  open_total: number;
  calculating?: boolean;
}

export interface RealBookkeepingEntryRow {
  id: string;
  date: string;
  text: string;
  amount: number;
  receipt_filename: string | null;
  status: 'matched' | 'missing' | 'problem' | 'requested' | 'no_receipt_needed';
  problem_reason?: string | null;
  client_answer?: string | null;
  workflow?: WorkflowEntry | null;
}

export interface RealBookkeepingMonthBlock {
  month_key: string;
  label_en: string;
  label_de: string;
  statement_pdf: string | null;
  csv_generated: boolean;
  client_answers: Record<string, any>;
  submission: { note?: string; submitted_at: string } | null;
  entries: RealBookkeepingEntryRow[];
  receipts: any[];
}

export interface RealBookkeepingBankAccount {
  id: string;
  bank_name: string;
  last4: string;
  skr03_account: string;
  months: RealBookkeepingMonthBlock[];
}

export interface RealClientBookkeepingRecord {
  client_id: string;
  client_number: string;
  client_name: string;
  cash_balance: number;
  bank_accounts: RealBookkeepingBankAccount[];
  cash_months: any[];
  updated_at: string;
}

const WORKFLOW_FILE = path.join(getVaultDir(), 'admin_bookkeeping_workflow.json');

function loadWorkflowStore(): Record<string, WorkflowEntry> {
  try {
    if (!fs.existsSync(WORKFLOW_FILE)) return {};
    const parsed = JSON.parse(fs.readFileSync(WORKFLOW_FILE, 'utf-8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveWorkflowStore(store: Record<string, WorkflowEntry>): void {
  fs.mkdirSync(path.dirname(WORKFLOW_FILE), { recursive: true });
  const tmp = `${WORKFLOW_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2), 'utf-8');
  fs.renameSync(tmp, WORKFLOW_FILE);
}

function workflowKey(clientId: string, monthKey: string, entryId: string): string {
  return `${clientId}|${monthKey}|${entryId}`;
}

export function getWorkflowForMonth(
  clientId: string,
  monthKey: string
): Record<string, WorkflowEntry> {
  const wfStore = loadWorkflowStore();
  const prefix = `${clientId}|${monthKey}|`;
  const out: Record<string, WorkflowEntry> = {};
  for (const [k, val] of Object.entries(wfStore)) {
    if (k.startsWith(prefix)) {
      out[k.slice(prefix.length)] = val;
    }
  }
  return out;
}

async function loadRealClientMetadata(): Promise<Map<string, { name: string; client_number: string }>> {
  const map = new Map<string, { name: string; client_number: string }>();
  try {
    const res: any = await Promise.race([
      pool.query(`SELECT id, name, client_number FROM users WHERE role = 'CLIENT' AND is_active = TRUE`),
      new Promise((_, reject) => setTimeout(() => reject(new Error('DB timeout')), 1500)),
    ]);
    for (const row of res?.rows || []) {
      map.set(String(row.id), {
        name: String(row.name || row.client_number || row.id),
        client_number: String(row.client_number || row.id),
      });
    }
  } catch {
    // DB optional in local mode
  }
  return map;
}

function discoverRealClientIdsFromDocs(): string[] {
  const docs = dbService.getAll().filter((d) => !d.is_duplicate);
  const ids = new Set<string>();
  for (const d of docs) {
    const cid = String(d.client_id || '').trim();
    if (cid) ids.add(cid);
  }
  return Array.from(ids);
}

export const adminBookkeepingService = {
  async initTables(): Promise<void> {
    // Workflow-only store; no seed data.
    if (!fs.existsSync(path.dirname(WORKFLOW_FILE))) {
      fs.mkdirSync(path.dirname(WORKFLOW_FILE), { recursive: true });
    }
  },

  async buildClientRecord(
    clientId: string,
    helpers: BookkeepingHelpers,
    userMeta?: { name: string; client_number: string },
    cachedOnly = false
  ): Promise<RealClientBookkeepingRecord & { _hadUncachedMonth?: boolean }> {
    const accounts = await helpers.loadBankAccountsSafe(clientId);
    const docs = helpers.bankClientDocs(clientId);
    const textByDocId = await helpers.bankStatementTexts(docs, accounts);
    const wfStore = loadWorkflowStore();
    let hadUncachedMonth = false;
    const baseLoader =
      cachedOnly && helpers.loadBankMonthScopeCachedOnly
        ? helpers.loadBankMonthScopeCachedOnly
        : helpers.loadBankMonthScope;
    const trackedLoader: ScopeDataLoader = (cid, y, m) => {
      const res = baseLoader(cid, y, m);
      if (res == null) hadUncachedMonth = true;
      return res;
    };

    const accountList: BankAccountLite[] =
      accounts.length > 0
        ? accounts
        : [{ id: '', bank_name: 'Bank', last4: '—', account_name: 'Bank' }];

    const bankAccounts: RealBookkeepingBankAccount[] = accountList.map((acc, idx) => {
      const rawMonths = bankMonthService.accountMonths({
        clientId,
        accountId: acc.id,
        accounts,
        clientDocs: docs,
        textByDocId,
        loadScope: trackedLoader,
      });

      const months: RealBookkeepingMonthBlock[] = rawMonths.map((m) => {
        const answers = bankMonthService.getAnswers(clientId, m.month_key);
        const submission = bankMonthService.getSubmission(clientId, m.month_key);

        const entries: RealBookkeepingEntryRow[] = m.entries.map((e) => {
          const wf = wfStore[workflowKey(clientId, m.month_key, e.id)] || null;
          const ansObj = answers[e.id];
          const clientAnswer = e.client_answer || ansObj?.answer || null;
          // Never alter amounts/bookings; only reflect Review Gate / bankMonthService status + workflow
          let status: RealBookkeepingEntryRow['status'] = e.status;
          if (status === 'missing' && (wf?.what === 'request' || wf?.what === 'ask_client' || wf?.what === 'ask_all_open')) {
            status = 'requested';
          }
          return {
            id: e.id,
            date: e.date,
            text: e.text,
            amount: e.amount,
            receipt_filename: e.receipt_filename,
            status,
            problem_reason: e.problem_reason,
            client_answer: clientAnswer,
            workflow: wf,
          };
        });

        return {
          month_key: m.month_key,
          label_en: m.label_en,
          label_de: m.label_de,
          statement_pdf: m.statement_pdf,
          csv_generated: monthLockService.isLocked(
            clientId,
            Number(m.month_key.slice(0, 4)) || new Date().getFullYear(),
            Number(m.month_key.slice(5, 7)) || 1
          ),
          client_answers: answers,
          submission,
          entries,
          receipts: m.receipts,
        };
      });

      return {
        id: acc.id || `bank_${idx}`,
        bank_name: acc.bank_name || acc.account_name || 'Bank',
        last4: acc.last4 || '—',
        skr03_account: String(1200 + idx * 10),
        months,
      };
    });

    return {
      client_id: clientId,
      client_number: userMeta?.client_number || clientId,
      client_name: userMeta?.name || clientId,
      cash_balance: 0,
      bank_accounts: bankAccounts,
      cash_months: [],
      updated_at: new Date().toISOString(),
      _hadUncachedMonth: hadUncachedMonth,
    };
  },

  computeBankOpenCount(rec: RealClientBookkeepingRecord): number {
    let open = 0;
    for (const acc of rec.bank_accounts) {
      for (const m of acc.months) {
        for (const e of m.entries) {
          if (e.status === 'missing' || e.status === 'problem') open++;
        }
      }
    }
    return open;
  },

  async listClients(
    helpers: BookkeepingHelpers,
    search = ''
  ): Promise<{
    ok: boolean;
    total_open_clients: number;
    clients: BookkeepingClientSummaryRow[];
  }> {
    const clientIds = discoverRealClientIdsFromDocs();
    const metaMap = await loadRealClientMetadata();
    const q = search.trim().toLowerCase();

    const rows: BookkeepingClientSummaryRow[] = [];
    for (const cid of clientIds) {
      const meta = metaMap.get(cid);
      const name = meta?.name || cid;
      const cnum = meta?.client_number || cid;
      if (q && !name.toLowerCase().includes(q) && !cnum.toLowerCase().includes(q) && !cid.toLowerCase().includes(q)) {
        continue;
      }
      const rec = await this.buildClientRecord(cid, helpers, meta, true);
      const bankOpen = this.computeBankOpenCount(rec);
      rows.push({
        client_id: cid,
        client_number: cnum,
        client_name: name,
        bank_open: bankOpen,
        cash_open: 0,
        open_total: bankOpen,
        ...(rec._hadUncachedMonth ? { calculating: true } : {}),
      });
    }

    rows.sort((a, b) => b.open_total - a.open_total);
    const totalOpenClients = rows.filter((r) => r.open_total > 0).length;
    return { ok: true, total_open_clients: totalOpenClients, clients: rows };
  },

  async getClientBookkeeping(
    clientId: string,
    helpers: BookkeepingHelpers
  ): Promise<{
    ok: boolean;
    record: RealClientBookkeepingRecord;
    bank_open: number;
    cash_open: number;
  }> {
    const metaMap = await loadRealClientMetadata();
    const rec = await this.buildClientRecord(clientId, helpers, metaMap.get(clientId));
    const bankOpen = this.computeBankOpenCount(rec);
    return { ok: true, record: rec, bank_open: bankOpen, cash_open: 0 };
  },

  async runRowAction(
    clientId: string,
    actorEmail: string,
    helpers: BookkeepingHelpers,
    payload: {
      month_key: string;
      entry_id?: string;
      action: 'start_working' | 'done' | 'request' | 'no_receipt_needed' | 'ask_client' | 'accept_difference' | 'ask_all_open';
      query_text?: string;
    }
  ): Promise<{ ok: boolean; error?: string; record?: RealClientBookkeepingRecord }> {
    const mk = String(payload.month_key || '').trim();
    const mkMatch = mk.match(/^(\d{4})-(\d{2})$/);
    if (!mkMatch) {
      return { ok: false, error: 'month_key (YYYY-MM) is required.' };
    }
    const year = Number(mkMatch[1]);
    const month = Number(mkMatch[2]);
    const now = new Date().toISOString();
    const wfStore = loadWorkflowStore();
    const cleanQuery = payload.query_text ? String(payload.query_text).trim().slice(0, 500) : '';

    if (payload.action === 'ask_all_open') {
      const current = await this.buildClientRecord(clientId, helpers);
      for (const acc of current.bank_accounts) {
        const m = acc.months.find((x) => x.month_key === mk);
        if (!m) continue;
        for (const e of m.entries) {
          if (e.status === 'missing' || e.status === 'problem') {
            wfStore[workflowKey(clientId, mk, e.id)] = {
              who: actorEmail,
              when: now,
              what: 'ask_all_open',
              ...(cleanQuery ? { query_text: cleanQuery } : {}),
            };
          }
        }
      }
      saveWorkflowStore(wfStore);
    } else {
      const entryId = String(payload.entry_id || '').trim();
      if (!entryId) return { ok: false, error: 'entry_id is required.' };

      if (payload.action === 'no_receipt_needed') {
        const scope = reviewService.scopeKey(clientId, year, month);
        reviewService.saveResolution(scope, entryId, {
          action: 'ACCEPT',
          note: 'No receipt needed (Admin Bookkeeping)',
          resolved_by: actorEmail,
          resolved_at: now,
        });
        helpers.invalidateMonthGate?.(clientId, year, month);
      }

      wfStore[workflowKey(clientId, mk, entryId)] = {
        who: actorEmail,
        when: now,
        what: payload.action,
        ...(cleanQuery ? { query_text: cleanQuery } : {}),
      };
      saveWorkflowStore(wfStore);
    }

    const updated = await this.getClientBookkeeping(clientId, helpers);
    return { ok: true, record: updated.record };
  },
};
