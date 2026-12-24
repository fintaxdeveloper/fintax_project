import fs from 'fs';
import path from 'path';
import { pool } from './pgClient.js';
import { getVaultDir } from './envConfig.js';
import { dbService } from './dbService.js';
import {
  bankMonthService,
  BankAccountLite,
  ScopeDataLoader,
  docYearMonth,
} from './bankMonthService.js';
import { reviewService } from './reviewService.js';
import { monthLockService } from './monthLockService.js';
import { cashEntryService } from './cashEntryService.js';
import { payslipService, PayslipPageRow, BankEntryLite } from './payslipService.js';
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

export interface PaperworkQuestionRecord {
  lineKey: string;
  monthKey: string;
  date: string;
  amount: number;
  text: string;
  type: 'missing_receipt' | 'unreadable';
  fintax_query: string;
  requested_at: string;
  status: 'requested' | 'answered';
  client_answer: string | null;
  client_document_id?: string | null;
  answered_at: string | null;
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
  receipt_id?: string | null;
  receipt_pages?: number[];
  status: 'matched' | 'missing' | 'problem' | 'requested' | 'no_receipt_needed' | 'payslip_follows';
  problem_reason?: string | null;
  client_answer?: string | null;
  workflow?: WorkflowEntry | null;
  /** Set when the receipt is a payslip from payroll (filed automatically, account 1755). */
  payroll_receipt?: { page_id: string; employee: string; period: string } | null;
}

export type MonthWorkflowStatus = 'locked' | 'calculating' | 'needs_review' | 'draft_ready';

export interface RealBookkeepingMonthBlock {
  month_key: string;
  label_en: string;
  label_de: string;
  statement_pdf: string | null;
  csv_generated: boolean;
  month_status: MonthWorkflowStatus;
  needs_review_count: number;
  client_submitted_at: string | null;
  approved_by: string | null;
  approved_at: string | null;
  zip_filename?: string | null;
  new_uploads_after_lock: number;
  client_answers: Record<string, any>;
  submission: { note?: string; submitted_at: string } | null;
  entries: RealBookkeepingEntryRow[];
  receipts: any[];
  paperwork_questions: PaperworkQuestionRecord[];
  review_calculating: boolean;
  open_paperwork_count: number;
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

const MONTH_NAMES_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTH_NAMES_DE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

/**
 * Cash book (Kasse 1000) for the admin view: one block per month that has cash entries, newest first.
 * Read-only view of the client's cash entries (same order and K-numbers as the Kasse CSV export);
 * entries that still need an account decision are shown as "problem" with the review note.
 */
async function buildCashMonths(clientId: string): Promise<{ months: any[]; balance: number }> {
  const res = await pool.query(
    'SELECT DISTINCT year, month FROM cash_entries WHERE client_id = $1 ORDER BY year DESC, month DESC',
    [clientId]
  );
  const months: any[] = [];
  let latestClosing: number | null = null;
  for (const row of res.rows) {
    const year = Number(row.year);
    const month = Number(row.month);
    if (!(year >= 2000) || !(month >= 1 && month <= 12)) continue;
    const entries = await cashEntryService.listEntries(clientId, month, year);
    if (entries.length === 0) continue;
    const { openingBalance } = await cashEntryService.getOpeningBalance(clientId, month, year);
    const sorted = [...entries].sort(
      (a: any, b: any) => new Date(a.entry_date || a.created_at).getTime() - new Date(b.entry_date || b.created_at).getTime()
    );
    let running = Math.round((Number(openingBalance) || 0) * 100) / 100;
    let reviewCount = 0;
    let lastExport: string | null = null;
    const nowLocal = new Date();
    const todayStart = new Date(nowLocal.getFullYear(), nowLocal.getMonth(), nowLocal.getDate()).getTime();
    const rows = sorted
      .filter((e: any) => Number(e.amount) > 0)
      .map((e: any, idx: number) => {
        const amt = Math.round(Number(e.amount) * 100) / 100;
        running = Math.round((running + (e.is_income ? amt : -amt)) * 100) / 100;
        if (e.needs_review) reviewCount++;
        if (e.exported_at && (!lastExport || String(e.exported_at) > lastExport)) lastExport = String(e.exported_at);
        const d = new Date(e.entry_date || e.created_at);
        const dateLabel = Number.isNaN(d.getTime())
          ? ''
          : `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.`;
        const account = String(e.skr03_account || '');
        const bu = String(e.bu_code || '');
        // Kassenbuch: no entries with a future date (more than one day ahead – time-zone tolerance).
        const isFuture = !Number.isNaN(d.getTime()) && d.getTime() >= todayStart + 2 * 86400000;
        if (isFuture && !e.needs_review) reviewCount++;
        const problemReason = e.needs_review
          ? e.review_note || 'Konto bitte prüfen'
          : isFuture
            ? `Datum ${dateLabel} liegt in der Zukunft – Kassenbuchung bitte korrigieren (löschen und mit richtigem Datum neu erfassen).`
            : null;
        return {
          id: e.id,
          k_number: `K-${101 + idx}`,
          date: dateLabel,
          text: e.title || e.description || 'Kassenbeleg',
          amount: e.is_income ? amt : -amt,
          receipt_filename: e.receipt_filename || null,
          status: e.needs_review || isFuture ? 'problem' : 'matched',
          problem_reason: problemReason,
          skr03_suggestion: account ? `${account}${bu ? ` BU ${bu}` : ''}` : undefined,
          client_answer: null,
          workflow: null,
        };
      });
    if (latestClosing === null) latestClosing = running;
    months.push({
      month_key: `${year}-${String(month).padStart(2, '0')}`,
      label_en: `${MONTH_NAMES_EN[month - 1]} ${year}`,
      label_de: `${MONTH_NAMES_DE[month - 1]} ${year}`,
      source_label: `Kasse 1000 • ${rows.length} • ${Number(openingBalance || 0).toFixed(2)} € → ${running.toFixed(2)} €${running < 0 ? ' ⚠' : ''}`,
      statement_pdf: null,
      csv_generated: Boolean(lastExport),
      month_status: reviewCount > 0 ? 'needs_review' : 'draft_ready',
      needs_review_count: reviewCount,
      client_submitted_at: lastExport,
      approved_by: null,
      approved_at: null,
      new_uploads_after_lock: 0,
      client_answers: {},
      submission: null,
      entries: rows,
      receipts: [],
      paperwork_questions: [],
      review_calculating: false,
      open_paperwork_count: 0,
    });
  }
  return { months, balance: latestClosing ?? 0 };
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

function paperworkKey(clientId: string, monthKey: string, lineKey: string): string {
  return `pw|${clientId}|${monthKey}|${lineKey}`;
}

function classifyReviewIssue(issue: any): 'unreadable' | 'missing_receipt' | 'decision' {
  const isUnreadable = Boolean(issue?.requiresDateInput || /unleserlich/i.test(String(issue?.title || '')));
  if (isUnreadable) return 'unreadable';
  if (issue?.categoryTab === 'MISSING_BELEG') return 'missing_receipt';
  return 'decision';
}

export function getPaperworkQuestionsForMonth(
  clientId: string,
  monthKey: string
): PaperworkQuestionRecord[] {
  const wfStore = loadWorkflowStore() as Record<string, any>;
  const prefix = `pw|${clientId}|${monthKey}|`;
  const out: PaperworkQuestionRecord[] = [];
  for (const [k, val] of Object.entries(wfStore)) {
    if (k.startsWith(prefix) && val && typeof val === 'object') {
      out.push(val as PaperworkQuestionRecord);
    }
  }
  return out;
}

export function getApprovedZipForMonth(clientId: string, monthKey: string): string | null {
  const wfStore = loadWorkflowStore() as Record<string, any>;
  const val = wfStore[`zip|${clientId}|${monthKey}`];
  return typeof val?.zip_filename === 'string' && val.zip_filename ? val.zip_filename : null;
}

export function setApprovedZipForMonth(clientId: string, monthKey: string, zipFilename: string): void {
  if (!zipFilename) return;
  const wfStore = loadWorkflowStore() as Record<string, any>;
  wfStore[`zip|${clientId}|${monthKey}`] = { zip_filename: zipFilename, updated_at: new Date().toISOString() };
  saveWorkflowStore(wfStore);
}

export function answerPaperworkQuestion(
  clientId: string,
  monthKey: string,
  lineKey: string,
  payload: { text?: string; documentId?: string }
): { ok: boolean; error?: string; question?: PaperworkQuestionRecord } {
  const cleanText = payload.text ? String(payload.text).trim().slice(0, 1000) : '';
  const cleanDocId = payload.documentId ? String(payload.documentId).trim() : '';
  if (!cleanText && !cleanDocId) {
    return { ok: false, error: 'text or documentId is required.' };
  }
  const answerSummary = cleanText || (cleanDocId ? `Receipt uploaded (${cleanDocId})` : '');

  const wfStore = loadWorkflowStore() as Record<string, any>;
  const key = paperworkKey(clientId, monthKey, lineKey);
  const existing = wfStore[key] as PaperworkQuestionRecord | undefined;
  if (existing) {
    const updated: PaperworkQuestionRecord = {
      ...existing,
      status: 'answered',
      client_answer: answerSummary,
      client_document_id: cleanDocId || existing.client_document_id || null,
      answered_at: new Date().toISOString(),
    };
    wfStore[key] = updated;
    saveWorkflowStore(wfStore);
    return { ok: true, question: updated };
  }

  // Fallback: single-row "Request" button creates a workflow entry under workflowKey(clientId, monthKey, entryId)
  const wfKey = workflowKey(clientId, monthKey, lineKey);
  const wfEntry = wfStore[wfKey];
  if (wfEntry) {
    const nowIso = new Date().toISOString();
    wfStore[wfKey] = {
      ...wfEntry,
      status: 'answered',
      client_answer: answerSummary,
      client_document_id: cleanDocId || wfEntry.client_document_id || null,
      answered_at: nowIso,
    };
    saveWorkflowStore(wfStore);
    bankMonthService.saveAnswer(clientId, monthKey, lineKey, answerSummary);
    return {
      ok: true,
      question: {
        lineKey,
        monthKey,
        date: '',
        amount: 0,
        text: '',
        type: 'missing_receipt',
        fintax_query: wfEntry.query_text || '',
        requested_at: wfEntry.when || nowIso,
        status: 'answered',
        client_answer: answerSummary,
        client_document_id: cleanDocId || null,
        answered_at: nowIso,
      },
    };
  }

  return { ok: false, error: 'Paperwork question not found.' };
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
    // Payslips from payroll: salary payments get the payslip as receipt (or "Payslip follows from payroll").
    let payslipPages: PayslipPageRow[] = [];
    let employeeNames: string[] = [];
    try {
      payslipPages = await payslipService.listPages(clientId, { payslipsOnly: true });
      employeeNames = await payslipService.employeeNames(clientId);
    } catch (psErr) {
      console.warn('[AdminBookkeeping] payslips could not be loaded:', (psErr as Error)?.message || psErr);
    }
    const bankEntriesForPayslips: BankEntryLite[] = [];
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
        const yNum = Number(m.month_key.slice(0, 4)) || new Date().getFullYear();
        const mNum = Number(m.month_key.slice(5, 7)) || 1;
        const cachedScope: any = helpers.loadBankMonthScopeCachedOnly
          ? helpers.loadBankMonthScopeCachedOnly(clientId, yNum, mNum)
          : null;
        const reviewCalculating = cachedScope == null;
        const cachedIssues: any[] = Array.isArray(cachedScope?.reviewReport?.issues)
          ? cachedScope.reviewReport.issues
          : [];
        const openPaperworkCount = cachedIssues.filter(
          (iss: any) => !iss?.resolved && classifyReviewIssue(iss) !== 'decision'
        ).length;
        const needsReviewCount = cachedIssues.filter((iss: any) => !iss?.resolved).length;
        const lockEntry = monthLockService.getLock(clientId, yNum, mNum);
        const isLocked = lockEntry !== null;
        const newUploadsAfterLock = isLocked
          ? docs.filter((d) => {
              if (!d.after_lock) return false;
              const ym = docYearMonth(d);
              return ym && ym.year === yNum && ym.month === mNum;
            }).length
          : 0;
        const monthStatus: MonthWorkflowStatus = isLocked
          ? 'locked'
          : reviewCalculating
            ? 'calculating'
            : cachedScope?.reviewReport?.blocked
              ? 'needs_review'
              : 'draft_ready';
        const paperworkQuestions = getPaperworkQuestionsForMonth(clientId, m.month_key);

        const entries: RealBookkeepingEntryRow[] = m.entries.map((e) => {
          const wf = wfStore[workflowKey(clientId, m.month_key, e.id)] || null;
          const ansObj = answers[e.id];
          const clientAnswer = e.client_answer || ansObj?.answer || null;
          // Never alter amounts/bookings; only reflect Review Gate / bankMonthService status + workflow
          let status: RealBookkeepingEntryRow['status'] = e.status;
          let receiptFilename = e.receipt_filename;
          let payrollReceipt: RealBookkeepingEntryRow['payroll_receipt'] = null;
          const lite: BankEntryLite = {
            id: e.id,
            month_key: m.month_key,
            date: e.date,
            text: e.text,
            amount: e.amount,
            account_label: `${acc.bank_name || acc.account_name || 'Bank'} ··· ${acc.last4 || '—'}`,
          };
          bankEntriesForPayslips.push(lite);
          if (status === 'missing') {
            const slip = payslipService.findPageForBankEntry(payslipPages, lite);
            if (slip) {
              status = 'matched';
              receiptFilename = slip.file_name;
              payrollReceipt = { page_id: slip.id, employee: slip.emp_name || '', period: slip.period };
            } else if (payslipService.isSalaryLine(lite, employeeNames)) {
              // FinTax produces this receipt itself – no request to the client.
              status = 'payslip_follows';
            }
          }
          if (status === 'missing' && (wf?.what === 'request' || wf?.what === 'ask_client' || wf?.what === 'ask_all_open')) {
            status = 'requested';
          }
          return {
            id: e.id,
            date: e.date,
            text: e.text,
            amount: e.amount,
            receipt_filename: receiptFilename,
            receipt_id: payrollReceipt ? null : e.receipt_id || null,
            receipt_pages: payrollReceipt ? [] : e.receipt_pages || [],
            status,
            problem_reason: e.problem_reason,
            client_answer: clientAnswer,
            workflow: wf,
            payroll_receipt: payrollReceipt,
          };
        });

        const mergedReceipts: any[] = [...m.receipts];
        const seenReceiptNames = new Set(
          mergedReceipts.map((r: any) => String(r.filename || '').trim().toLowerCase()).filter(Boolean)
        );
        const seenReceiptDocIds = new Set(
          mergedReceipts.map((r: any) => String(r.document_id || '')).filter(Boolean)
        );
        for (const d of docs) {
          const fname = String(d.original_filename || '');
          const fnameLc = fname.trim().toLowerCase();
          if (!fnameLc || seenReceiptDocIds.has(d.id) || seenReceiptNames.has(fnameLc)) continue;
          const ed: any = d.extracted_data || {};
          const docType = String(ed.document_type || '').toUpperCase();
          if (
            d.paymentChannel === 'statement' ||
            d.uploadSlot === 'Kontoauszug' ||
            docType === 'BANK_STATEMENT' ||
            /kontoauszug|bank.?statement/i.test(fname)
          ) {
            continue;
          }
          if (
            d.paymentChannel === 'kasse' ||
            d.uploadSlot === 'Kassebelege' ||
            docType === 'KASSENBUCH' ||
            docType === 'KASSENBELEG' ||
            (d.paymentChannel !== 'bank' && /kasse/i.test(fname) && !/bankbeleg/i.test(fname))
          ) {
            continue;
          }
          if (d.category && d.category !== '01_FiBu') continue;
          const ym = docYearMonth(d);
          if (!ym || ym.year !== yNum || ym.month !== mNum) continue;

          // Match account if multiple bank accounts exist
          if (accounts.length > 1) {
            const matchesThisLast4 = Boolean(acc.last4 && fname.includes(`(${acc.last4})`));
            const matchesOtherLast4 = accounts.some(
              (other, oIdx) => oIdx !== idx && other.last4 && fname.includes(`(${other.last4})`)
            );
            if (!matchesThisLast4 && (matchesOtherLast4 || idx !== 0)) continue;
          }

          seenReceiptDocIds.add(d.id);
          seenReceiptNames.add(fnameLc);
          mergedReceipts.push({
            id: `doc_${d.id}`,
            document_id: d.id,
            date: ed.invoice_date ? String(ed.invoice_date).slice(0, 10) : String(d.uploaded_at || '').slice(0, 10),
            filename: fname,
            ai_type: docType || 'INVOICE',
            counterparty: ed.supplier_name || '',
            skr03_suggestion: ed.skr03_account || '—',
            amount: Number(ed.total_amount) || 0,
            status: d.processing_status === 'failed' ? 'problem' : 'matched',
            problem_reason: d.processing_error || undefined,
          });
        }

        return {
          month_key: m.month_key,
          label_en: m.label_en,
          label_de: m.label_de,
          statement_pdf: m.statement_pdf,
          csv_generated: isLocked,
          month_status: monthStatus,
          needs_review_count: needsReviewCount,
          client_submitted_at: submission?.submitted_at || null,
          approved_by: lockEntry?.locked_by || null,
          approved_at: lockEntry?.locked_at || null,
          zip_filename: getApprovedZipForMonth(clientId, m.month_key),
          new_uploads_after_lock: newUploadsAfterLock,
          client_answers: answers,
          submission,
          entries,
          // "Accept difference" on a receipt: shown as checked (who / when kept in the workflow store)
          receipts: mergedReceipts.map((r: any) => {
            const rwf = r?.id ? wfStore[workflowKey(clientId, m.month_key, `rcpt:${r.id}`)] : null;
            if (rwf && rwf.what === 'accept_difference' && r.status === 'problem') {
              return { ...r, status: 'matched', problem_reason: null, workflow: rwf };
            }
            return r;
          }),
          paperwork_questions: paperworkQuestions,
          review_calculating: reviewCalculating,
          open_paperwork_count: openPaperworkCount,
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

    if (payslipPages.length > 0) {
      try {
        await payslipService.matchReceipts(clientId, bankEntriesForPayslips);
      } catch (psErr) {
        console.warn('[AdminBookkeeping] payslip receipt matching failed:', (psErr as Error)?.message || psErr);
      }
    }

    let cash: { months: any[]; balance: number } = { months: [], balance: 0 };
    try {
      cash = await buildCashMonths(clientId);
    } catch (cashErr) {
      console.warn('[AdminBookkeeping] cash book could not be loaded:', (cashErr as Error)?.message || cashErr);
    }

    return {
      client_id: clientId,
      client_number: userMeta?.client_number || clientId,
      client_name: userMeta?.name || clientId,
      cash_balance: cash.balance,
      bank_accounts: bankAccounts,
      cash_months: cash.months,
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
    search = '',
    /** The clients of the Client overview. When given, exactly these are listed (also without documents). */
    onlyClients?: Array<{ client_id: string; client_number: string; name: string }>
  ): Promise<{
    ok: boolean;
    total_open_clients: number;
    clients: BookkeepingClientSummaryRow[];
  }> {
    const metaMap = await loadRealClientMetadata();
    if (onlyClients) {
      for (const c of onlyClients) metaMap.set(c.client_id, { name: c.name, client_number: c.client_number });
    }
    const clientIds = onlyClients ? onlyClients.map((c) => c.client_id) : discoverRealClientIdsFromDocs();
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
    const cashOpen = rec.cash_months.reduce(
      (n: number, m: any) => n + (m.entries || []).filter((e: any) => e.status === 'problem').length,
      0
    );
    return { ok: true, record: rec, bank_open: bankOpen, cash_open: cashOpen };
  },

  async runRowAction(
    clientId: string,
    actorEmail: string,
    helpers: BookkeepingHelpers,
    payload: {
      month_key: string;
      entry_id?: string;
      /** a receipt (Beleg) row: "Accept difference" / "Ask client" on a receipt that matches no bank line */
      receipt_id?: string;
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
      const receiptId = String(payload.receipt_id || '').trim();
      // receipt rows have no bank line id: their decision is stored under "rcpt:<receipt id>"
      const entryId =
        String(payload.entry_id || '').trim() ||
        ((payload.action === 'accept_difference' || payload.action === 'ask_client') && receiptId ? `rcpt:${receiptId}` : '');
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

  async sendPaperworkQuestions(
    clientId: string,
    monthKey: string,
    helpers: BookkeepingHelpers
  ): Promise<{
    ok: boolean;
    error?: string;
    calculating?: boolean;
    created: number;
    already_existed: number;
    skipped_decisions: number;
    questions: PaperworkQuestionRecord[];
  }> {
    const mk = String(monthKey || '').trim();
    const mkMatch = mk.match(/^(\d{4})-(\d{2})$/);
    if (!mkMatch) {
      return {
        ok: false,
        error: 'monthKey (YYYY-MM) is required.',
        created: 0,
        already_existed: 0,
        skipped_decisions: 0,
        questions: [],
      };
    }
    const year = Number(mkMatch[1]);
    const month = Number(mkMatch[2]);
    const cachedScope: any = helpers.loadBankMonthScopeCachedOnly
      ? helpers.loadBankMonthScopeCachedOnly(clientId, year, month)
      : null;
    if (!cachedScope) {
      return {
        ok: true,
        calculating: true,
        created: 0,
        already_existed: 0,
        skipped_decisions: 0,
        questions: getPaperworkQuestionsForMonth(clientId, mk),
      };
    }

    const issues: any[] = Array.isArray(cachedScope?.reviewReport?.issues)
      ? cachedScope.reviewReport.issues
      : [];
    const wfStore = loadWorkflowStore() as Record<string, any>;
    const now = new Date().toISOString();
    let created = 0;
    let alreadyExisted = 0;
    let skippedDecisions = 0;
    let employeeNames: string[] = [];
    try {
      employeeNames = await payslipService.employeeNames(clientId);
    } catch {
      employeeNames = [];
    }

    for (const issue of issues) {
      if (issue?.resolved) continue;
      const kind = classifyReviewIssue(issue);
      if (kind === 'decision') {
        skippedDecisions++;
        continue;
      }
      // Salary payments: FinTax produces the receipt itself (payslip from payroll) – never ask the client.
      if (kind === 'missing_receipt') {
        const bk = issue?.booking || {};
        const salaryLike = payslipService.isSalaryLine(
          {
            id: '',
            month_key: mk,
            date: String(bk.date || ''),
            text: String(bk.text || bk.buchungstext || issue?.title || ''),
            amount: -Math.abs(Number(bk.amount) || 0),
          },
          employeeNames
        );
        if (salaryLike) continue;
      }

      const lineKey = String(issue?.lineKey || issue?.id || '').trim();
      if (!lineKey) continue;
      const key = paperworkKey(clientId, mk, lineKey);
      if (wfStore[key]) {
        alreadyExisted++;
        continue;
      }

      const b = issue?.booking || {};
      const dateStr = String(b.date || b.belegdatum || '');
      const amtNum = Number(b.amount) || 0;
      const textStr = String(b.text || b.buchungstext || issue?.title || '');
      const amtLabel = amtNum.toFixed(2);
      const fintaxQuery =
        kind === 'unreadable'
          ? `Beleg unleserlich (${dateStr}, ${amtLabel} €) – bitte klareres Foto/PDF hochladen. / Receipt unreadable – please upload a clearer copy.`
          : `Beleg fehlt (${dateStr}, ${amtLabel} €) – bitte Beleg hochladen oder kurz erklären. / Receipt missing – please upload or explain briefly.`;

      wfStore[key] = {
        lineKey,
        monthKey: mk,
        date: dateStr,
        amount: amtNum,
        text: textStr,
        type: kind,
        fintax_query: fintaxQuery,
        requested_at: now,
        status: 'requested',
        client_answer: null,
        client_document_id: null,
        answered_at: null,
      } satisfies PaperworkQuestionRecord;
      created++;
    }

    if (created > 0) {
      saveWorkflowStore(wfStore);
    }

    return {
      ok: true,
      calculating: false,
      created,
      already_existed: alreadyExisted,
      skipped_decisions: skippedDecisions,
      questions: getPaperworkQuestionsForMonth(clientId, mk),
    };
  },
};
