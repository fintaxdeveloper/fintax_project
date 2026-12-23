/**
 * Client app "Bank" (#bank / #konto): per bank account and month, which statement is there, which
 * transactions have a receipt, which receipts need correcting, plus the client's answers and submissions.
 *
 * No new matching logic: the transaction <-> receipt matching comes from the normal monthly export
 * (the same result the Review Gate uses). This service only reshapes it for the app.
 */
import fs from 'fs';
import path from 'path';
import { getStorageDir } from './envConfig.js';
import { belegIndexService, BelegRecord } from './belegIndexService.js';
import { reviewService } from './reviewService.js';
import { monthLockService } from './monthLockService.js';
import { googleDriveService } from './googleDriveService.js';
import { DocumentRecord, BookingItem } from '../types/document.js';

export interface BankAccountLite {
  id: string;
  iban_compact?: string | null;
  last4: string;
  bank_name?: string | null;
  account_name?: string | null;
}

/** Monthly export result as returned by exportService.generateDocumentAndMonthlySKR03Csv (only what we read). */
export interface MonthScopeData {
  monthlyItems?: BookingItem[];
}

export type ScopeDataLoader = (clientId: string, year: number, month: number) => MonthScopeData | null;

const ANSWERS_FILE = path.join(getStorageDir(), 'bank_client_answers.json');
const SUBMISSIONS_FILE = path.join(getStorageDir(), 'bank_submissions.json');

const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTHS_DE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

/**
 * SKR03 counter-accounts that never need a receipt from the client: bank fees, money transit, wages
 * (payslips come via payroll), private / shareholder transfers, cash and other bank accounts.
 */
const NO_RECEIPT_ACCOUNTS = new Set(['4970', '1360', '1460', '1590', '1740', '1741', '1742', '1755', '0730', '1800', '1890', '1000']);
const isBankAccountKonto = (k: string | undefined) => /^12\d\d$/.test(String(k || ''));
const isPersonenkonto = (k: string | undefined) => /^\d{5,}$/.test(String(k || '')) && Number(k) >= 10000;

const readJson = <T>(file: string, fallback: T): T => {
  try {
    if (!fs.existsSync(file)) return fallback;
    return JSON.parse(fs.readFileSync(file, 'utf-8')) as T;
  } catch {
    return fallback;
  }
};
const writeJson = (file: string, data: unknown): void => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tmp, file);
};

const monthKeyOf = (year: number, month: number) => `${year}-${String(month).padStart(2, '0')}`;
const ddmmToLabel = (ddmm: string | undefined) => {
  const d = String(ddmm || '').replace(/[^0-9]/g, '').slice(-4);
  return d.length === 4 ? `${d.slice(0, 2)}/${d.slice(2)}` : '';
};
const round2 = (n: number) => Math.round(n * 100) / 100;

const isKasseDoc = (d: DocumentRecord) =>
  d.paymentChannel === 'kasse' ||
  d.uploadSlot === 'Kassebelege' ||
  Boolean((d.extracted_data as any)?.is_mobile_kassenbuch) ||
  // "Kasse" in the file name only counts when the client did not upload it as a bank receipt
  (d.paymentChannel !== 'bank' &&
    d.uploadSlot !== 'Bankbelege' &&
    /kasse/i.test(d.original_filename || '') &&
    !/bankbeleg/i.test(d.original_filename || ''));

const isStatementDoc = (d: DocumentRecord) =>
  d.uploadSlot === 'Kontoauszug' ||
  d.paymentChannel === 'statement' ||
  d.extracted_data?.document_type === 'BANK_STATEMENT' ||
  /kontoausz|1200[-_ ]?bank/i.test(d.original_filename || '');

export function docYearMonth(d: DocumentRecord): { year: number; month: number } | null {
  const ed: any = d.extracted_data || {};
  const ty = Number(ed.target_year);
  const tm = Number(ed.target_month);
  if (ty >= 2000 && ty <= 2100 && tm >= 1 && tm <= 12) return { year: ty, month: tm };
  const r = googleDriveService.resolveYearAndMonth(ed.invoice_date, d.original_filename);
  const y = Number(r.year);
  if (!(y >= 2000 && y <= 2100) || !(r.monthNum >= 1 && r.monthNum <= 12)) return null;
  return { year: y, month: r.monthNum };
}

/** Which saved account a statement belongs to. Deterministic order: filename "(1234)", single account, IBAN in text. */
function accountForStatement(d: DocumentRecord, accounts: BankAccountLite[], statementText?: string): string | null {
  if (accounts.length === 0) return null;
  const name = d.original_filename || '';
  for (const a of accounts) {
    if (a.last4 && name.includes(`(${a.last4})`)) return a.id;
  }
  if (accounts.length === 1) return accounts[0].id;
  const compact = String(statementText || '').replace(/\s+/g, '').toUpperCase();
  if (compact) {
    for (const a of accounts) {
      if (a.iban_compact && compact.includes(String(a.iban_compact).toUpperCase())) return a.id;
    }
  }
  return null;
}

const bookingKey = (b: { belegdatum?: string; amount?: number; sh?: string }) =>
  `${String(b.belegdatum || '').replace(/[^0-9]/g, '').slice(-4)}|${(Number(b.amount) || 0).toFixed(2)}|${String(b.sh || '').toUpperCase()}`;

const belegIsCash = (r: BelegRecord, docsById: Map<string, DocumentRecord>) => {
  if (r.paidCash || r.paidBy === 'bar') return true;
  const doc = r.document_id ? docsById.get(r.document_id) : undefined;
  if (doc) return isKasseDoc(doc);
  return /kasse/i.test(r.source_file || '') && !/bankbeleg/i.test(r.source_file || '');
};
const RECEIPT_TYPES = new Set(['RECEIPT', 'SUPPLIER_INVOICE', 'QA24_PURCHASE', 'QA24_SALE', 'OTHER']);

const sameBeleg = (mb: any, r: BelegRecord) => {
  if (!mb) return false;
  if (mb.id && mb.id === r.id) return true;
  if (!mb.source_file || String(mb.source_file).toLowerCase() !== String(r.source_file || '').toLowerCase()) return false;
  const a: number[] = Array.isArray(mb.pages) ? mb.pages : [];
  return a.length === 0 || (r.pages || []).some((p) => a.includes(p));
};

/** Receipt amount fits the bank amount: equal, gross-of-net (OCR read the net), or a documented partial payment. */
const amountFits = (beleg: number, bank: number, matchedBy?: string) => {
  if (!(beleg > 0)) return true;
  if (Math.abs(beleg - bank) <= 0.05) return true;
  if (Math.abs(beleg * 1.19 - bank) <= 0.05 || Math.abs(beleg * 1.07 - bank) <= 0.05) return true;
  return /teilzahlung|ablösung|partial|rest/i.test(String(matchedBy || ''));
};

const GENERIC_NAME_TOKENS = new Set([
  'gmbh', 'mbh', 'co', 'kg', 'ag', 'ug', 'gbr', 'ohg', 'ev', 'und', 'der', 'die', 'das', 'von', 'fur', 'fuer', 'the',
  'kassenbeleg', 'rechnung', 'beleg', 'auto', 'autohaus', 'autohandel', 'service', 'sales', 'europe',
]);
const normTxt = (s: string) =>
  String(s || '')
    .toLowerCase()
    .replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/**
 * Light receipt lookup for bank lines the export left without matchedBeleg: same amount (or gross of the net
 * the OCR read) AND an identity hit (VIN, invoice number, or a non-generic partner word incl. short names like "FSP").
 * Each receipt is used once.
 */
function simpleBelegMatch(records: BelegRecord[], it: BookingItem, used: Set<string>): BelegRecord | null {
  const amt = Number(it.amount) || 0;
  const incoming = String(it.sh).toUpperCase() === 'S';
  const text = `${it.buchungstext || ''} ${it.belegfeld1 || ''}`;
  const nText = ` ${normTxt(text)} `;
  const compact = nText.replace(/\s+/g, '');
  for (const r of records) {
    if (used.has(r.id) || !RECEIPT_TYPES.has(r.type)) continue;
    if (incoming ? r.type === 'QA24_PURCHASE' : r.type === 'QA24_SALE') continue;
    const ra = Number(r.amount) || 0;
    const rn = Number(r.netAmount) || 0;
    const amountOk =
      Math.abs(ra - amt) <= 0.05 || Math.abs(ra * 1.19 - amt) <= 0.05 || (rn > 0 && Math.abs(rn * 1.19 - amt) <= 0.05);
    if (!amountOk) continue;
    if (r.vin && compact.includes(String(r.vin).toLowerCase())) return r;
    const inv = String(r.invoiceNo || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    if (inv.length >= 4 && compact.includes(inv)) return r;
    const tokens = normTxt(r.partner).split(' ').filter((t) => t.length >= 3 && !GENERIC_NAME_TOKENS.has(t));
    if (tokens.some((t) => nText.includes(` ${t} `))) return r;
  }
  return null;
}

export interface BankEntryView {
  id: string;
  date: string;
  text: string;
  amount: number;
  receipt_filename: string | null;
  /** the exact receipt (Beleg record) this line is matched to, and its page(s) inside the uploaded PDF */
  receipt_id?: string | null;
  receipt_pages?: number[];
  status: 'matched' | 'missing' | 'problem' | 'no_receipt_needed';
  problem_reason: string | null;
  client_answer: string | null;
}
export interface BankReceiptView {
  id: string;
  date: string;
  filename: string;
  counterparty: string;
  amount: number;
  status: 'matched' | 'problem';
  problem_reason: string | null;
  /** linked = paid by bank line(s) of this statement; elsewhere = booked another way (cash / open item); unlinked = only read */
  link_status?: 'linked' | 'elsewhere' | 'unlinked';
  /** bank lines this receipt is matched to, e.g. "29/05 -152.89" */
  linked_lines?: string[];
  /** uploaded document and the page(s) of this receipt inside it (multi-receipt PDFs) */
  document_id?: string | null;
  pages?: number[];
}
export interface BankMonthView {
  month_key: string;
  label_en: string;
  label_de: string;
  statement_pdf: string | null;
  /** no_statement | statement_unreadable (no transaction could be read) | checked */
  check_status: 'no_statement' | 'statement_unreadable' | 'checked';
  csv_generated: boolean;
  submitted_at: string | null;
  entries: BankEntryView[];
  receipts: BankReceiptView[];
}

/**
 * OCR quality check for one receipt record. Returns what could not be read reliably on the page
 * (empty list = readable). Used only for the client/office view: an unreadable page is reported
 * as "page N could not be read" instead of a misleading "matches no transaction".
 */
export function receiptReadIssues(r: BelegRecord): string[] {
  const issues: string[] = [];
  const amount = Math.abs(Number(r.amount) || 0);
  if (amount < 0.01) issues.push('amount');
  const bd = String(r.belegdatum || '');
  const recMonth = Number(r.month) || 0;
  const dateMonth = /^\d{4}$/.test(bd) ? Number(bd.slice(2, 4)) : 0;
  if (r.dateUncertain || !dateMonth || (recMonth && dateMonth !== recMonth)) issues.push('date');
  const partner = String(r.partner || '').trim();
  const tokens = partner.split(/\s+/).filter(Boolean);
  const shortTokens = tokens.filter((t) => t.replace(/[^A-Za-zÄÖÜäöüß]/g, '').length <= 2).length;
  if (!partner || /[{}<>=£|\\~^`§]/.test(partner) || (tokens.length >= 3 && shortTokens / tokens.length >= 0.5)) {
    issues.push('sender');
  }
  return issues;
}

export const bankMonthService = {
  // ───────────── client answers ("Answer" instead of upload) ─────────────
  getAnswers(clientId: string, monthKey: string): Record<string, { answer: string; answered_at: string; account_id?: string | null }> {
    const all = readJson<Record<string, Record<string, any>>>(ANSWERS_FILE, {});
    return all[`${clientId}|${monthKey}`] || {};
  },
  saveAnswer(clientId: string, monthKey: string, entryId: string, answer: string, accountId?: string | null) {
    const all = readJson<Record<string, Record<string, any>>>(ANSWERS_FILE, {});
    const k = `${clientId}|${monthKey}`;
    all[k] = all[k] || {};
    all[k][entryId] = { answer, answered_at: new Date().toISOString(), account_id: accountId || null };
    writeJson(ANSWERS_FILE, all);
  },

  // ───────────── "Send to tax office" ─────────────
  getSubmission(clientId: string, monthKey: string): { submitted_at: string; note?: string } | null {
    const all = readJson<Record<string, any>>(SUBMISSIONS_FILE, {});
    return all[`${clientId}|${monthKey}`] || null;
  },
  saveSubmission(clientId: string, monthKey: string, note: string) {
    const all = readJson<Record<string, any>>(SUBMISSIONS_FILE, {});
    all[`${clientId}|${monthKey}`] = { submitted_at: new Date().toISOString(), note: note || '' };
    writeJson(SUBMISSIONS_FILE, all);
  },

  /** Statement docs of a client grouped by month, each assigned to an account id (or null = unassigned). */
  collectStatements(clientDocs: DocumentRecord[], accounts: BankAccountLite[], textByDocId: Map<string, string>) {
    const out: Array<{ doc: DocumentRecord; year: number; month: number; accountId: string | null }> = [];
    for (const d of clientDocs) {
      if (d.is_duplicate || isKasseDoc(d) || !isStatementDoc(d)) continue;
      const ym = docYearMonth(d);
      if (!ym) continue;
      out.push({ ...ym, doc: d, accountId: accountForStatement(d, accounts, textByDocId.get(d.id)) });
    }
    return out;
  },

  /** Statements that need their text read to find the account (only when several accounts exist). */
  statementsNeedingText(clientDocs: DocumentRecord[], accounts: BankAccountLite[]): DocumentRecord[] {
    if (accounts.length < 2) return [];
    return clientDocs.filter(
      (d) => !d.is_duplicate && !isKasseDoc(d) && isStatementDoc(d) && accountForStatement(d, accounts) === null
    );
  },

  /** Bank receipts (not Kasse) of the month from the Beleg index. */
  monthReceipts(clientId: string, clientDocs: DocumentRecord[], year: number, month: number): BelegRecord[] {
    const docsById = new Map(clientDocs.map((d) => [d.id, d] as const));
    return belegIndexService
      .getClientIndex(clientId, year, month, 0)
      .filter((r) => r.year === year && r.month === month && RECEIPT_TYPES.has(r.type) && !belegIsCash(r, docsById));
  },

  /** Overview for the #bank screen (one month): per account statement present + receipt count. */
  overview(params: {
    clientId: string;
    year: number;
    month: number;
    accounts: BankAccountLite[];
    clientDocs: DocumentRecord[];
    textByDocId: Map<string, string>;
  }) {
    const { clientId, year, month, accounts, clientDocs, textByDocId } = params;
    const statements = this.collectStatements(clientDocs, accounts, textByDocId).filter(
      (s) => s.year === year && s.month === month
    );
    const receipts = this.monthReceipts(clientId, clientDocs, year, month);
    const firstId = accounts[0]?.id || null;
    const rows = accounts.map((a) => {
      const own = statements.filter((s) => s.accountId === a.id || (s.accountId === null && a.id === firstId));
      return {
        id: a.id,
        bank_name: a.bank_name || a.account_name || 'Bank',
        last4: a.last4,
        statement_present: own.length > 0,
        statement_filename: own[0]?.doc.original_filename || null,
        // Receipts are not tied to one account until matched; show them on the first account (single-account clients: all).
        receipts_count: a.id === firstId ? receipts.length : 0,
      };
    });
    const sub = this.getSubmission(clientId, monthKeyOf(year, month));
    return {
      month_key: monthKeyOf(year, month),
      accounts: rows,
      statements_count: statements.length,
      receipts_count: receipts.length,
      unassigned_statements: accounts.length === 0 ? statements.map((s) => s.doc.original_filename) : [],
      submitted_at: sub?.submitted_at || null,
      closed: monthLockService.isLocked(clientId, year, month),
    };
  },

  /** All months of one account (newest first), with the AI check per month (#konto screen). */
  accountMonths(params: {
    clientId: string;
    accountId: string;
    accounts: BankAccountLite[];
    clientDocs: DocumentRecord[];
    textByDocId: Map<string, string>;
    loadScope: ScopeDataLoader;
    today?: Date;
  }): BankMonthView[] {
    const { clientId, accountId, accounts, clientDocs, textByDocId, loadScope } = params;
    const firstId = accounts[0]?.id || null;
    const multi = accounts.length > 1;
    const statements = this.collectStatements(clientDocs, accounts, textByDocId);
    const ownStatements = statements.filter(
      (s) => accounts.length === 0 || s.accountId === accountId || (s.accountId === null && accountId === firstId)
    );

    // Months: every month with a statement of this account or bank receipts, plus last month (the one due now).
    const monthSet = new Map<string, { year: number; month: number }>();
    for (const s of ownStatements) monthSet.set(monthKeyOf(s.year, s.month), { year: s.year, month: s.month });
    if (accountId === firstId || accounts.length === 0) {
      for (const d of clientDocs) {
        if (d.is_duplicate || isKasseDoc(d) || isStatementDoc(d) || d.category !== '01_FiBu') continue;
        const ym = docYearMonth(d);
        if (ym) monthSet.set(monthKeyOf(ym.year, ym.month), ym);
      }
    }
    const today = params.today || new Date();
    const due = new Date(today.getFullYear(), today.getMonth() - 1, 1);
    monthSet.set(monthKeyOf(due.getFullYear(), due.getMonth() + 1), { year: due.getFullYear(), month: due.getMonth() + 1 });

    const months = Array.from(monthSet.values()).sort((a, b) => b.year * 12 + b.month - (a.year * 12 + a.month));
    return months.map(({ year, month }) => {
      const mk = monthKeyOf(year, month);
      const stmts = ownStatements.filter((s) => s.year === year && s.month === month);
      const answers = this.getAnswers(clientId, mk);
      const allReceipts = this.monthReceipts(clientId, clientDocs, year, month);
      const entries: BankEntryView[] = [];
      const usedReceiptIds = new Set<string>();
      const bookedElsewhere = new Set<string>();
      const linkedLines = new Map<string, string[]>();
      const problemReceipts = new Map<string, string>();

      if (stmts.length > 0) {
        const scope = loadScope(clientId, year, month);
        const items = (scope?.monthlyItems || []).filter((it) => isBankAccountKonto(it.konto));
        const lineKeys = reviewService.assignLineKeys(scope?.monthlyItems || []);
        const officeResolved = reviewService.getResolutions(reviewService.scopeKey(clientId, year, month));

        // Several accounts: keep only lines that appear on this account's statement(s).
        let ownKeys: Map<string, number> | null = null;
        const anyStatementKeys = new Set<string>();
        if (multi) {
          for (const s of statements.filter((x) => x.year === year && x.month === month)) {
            for (const b of s.doc.extracted_data?.bookings || []) if (isBankAccountKonto(b.konto)) anyStatementKeys.add(bookingKey(b));
          }
        }
        if (multi) {
          ownKeys = new Map();
          for (const s of stmts) {
            for (const b of s.doc.extracted_data?.bookings || []) {
              if (!isBankAccountKonto(b.konto)) continue;
              const k = bookingKey(b);
              ownKeys.set(k, (ownKeys.get(k) || 0) + 1);
            }
          }
        }

        // Fallback matcher: the export stores matchedBeleg only on some lines (e.g. not on VIN / invoice-number
        // vehicle deals), so lines without it are looked up with the engine's own bank-line matcher.
        // Same-month receipts first, then older ones (a July receipt must not take an August payment).
        const monthIdx = year * 12 + month;
        const lookupRecords = belegIndexService
          .getClientIndex(clientId, year, month, 6)
          .slice()
          .sort((a, b) => Math.abs(a.year * 12 + a.month - monthIdx) - Math.abs(b.year * 12 + b.month - monthIdx));
        const effectiveBeleg = new Map<BookingItem, any>();
        const usedIds = new Set<string>();
        for (const it of scope?.monthlyItems || []) if (it.matchedBeleg?.id) usedIds.add(String(it.matchedBeleg.id));
        for (const it of scope?.monthlyItems || []) {
          if (it.matchedBeleg) {
            effectiveBeleg.set(it, it.matchedBeleg);
            continue;
          }
          if (!isBankAccountKonto(it.konto)) continue;
          const sh = String(it.sh).toUpperCase() === 'S' ? 'S' : 'H';
          const hit = belegIndexService.findMatchForBankLine(
            lookupRecords,
            String(it.buchungstext || ''),
            Number(it.amount) || 0,
            sh,
            String(it.belegdatum || ''),
            it.belegfeld1
          );
          const r = hit && !usedIds.has(hit.record.id) ? hit.record : simpleBelegMatch(lookupRecords, it, usedIds);
          if (r) {
            usedIds.add(r.id);
            effectiveBeleg.set(it, { id: r.id, source_file: r.source_file, pages: r.pages, amount: r.amount, matchedBy: hit?.matchedBy || 'app-check' });
          }
        }
        // Per Beleg: all payments (bank + cash) referencing it, and whether it is booked as an open item (Personenkonto).
        const belegKeyOf = (mb: any) => String(mb?.id || `${mb?.source_file || ''}#${(mb?.pages || []).join(',')}`);
        const paidSum = new Map<string, number>();
        const viaPersonenkonto = new Set<string>();
        for (const [it, mb] of effectiveBeleg) {
          const k = belegKeyOf(mb);
          if (isBankAccountKonto(it.konto) || it.konto === '1000') paidSum.set(k, round2((paidSum.get(k) || 0) + (Number(it.amount) || 0)));
          if (isPersonenkonto(it.konto) || isPersonenkonto(it.gegenkonto)) viaPersonenkonto.add(k);
        }

        // Receipts the export booked through another line (open invoice on a Personenkonto, cash payment, ...)
        // are not "unmatched" for the client.
        for (const [, mb] of effectiveBeleg) for (const r of allReceipts) if (sameBeleg(mb, r)) bookedElsewhere.add(r.id);

        for (const it of items) {
          if (ownKeys) {
            const k = bookingKey(it);
            const n = ownKeys.get(k) || 0;
            if (n > 0) ownKeys.set(k, n - 1);
            // Lines on no statement at all (e.g. fee + VAT merged by the export) go to the first account.
            else if (anyStatementKeys.has(k) || accountId !== firstId) continue;
          }
          const id = lineKeys.get(it) || bookingKey(it);
          const bankAmt = round2(Number(it.amount) || 0);
          const signed = String(it.sh).toUpperCase() === 'S' ? bankAmt : -bankAmt;
          const mb: any = effectiveBeleg.get(it) || null;
          let status: BankEntryView['status'];
          let reason: string | null = null;
          let linkedReceiptId: string | null = null;

          if (mb) {
            for (const r of allReceipts) {
              if (!sameBeleg(mb, r)) continue;
              if (!linkedReceiptId || r.id === mb.id) linkedReceiptId = r.id;
              usedReceiptIds.add(r.id);
              const list = linkedLines.get(r.id) || [];
              list.push(`${ddmmToLabel(it.belegdatum)} ${signed.toFixed(2)}`);
              linkedLines.set(r.id, list);
            }
            if (mb.doubleReadMismatch && !mb.amountConfirmed) {
              status = 'problem';
              reason = 'receipt is hard to read – please upload a clearer copy';
            } else if (
              !amountFits(Number(mb.amount) || 0, bankAmt, it.matchedBy) &&
              !amountFits(Number(mb.amount) || 0, paidSum.get(belegKeyOf(mb)) || 0) &&
              !viaPersonenkonto.has(belegKeyOf(mb))
            ) {
              status = 'problem';
              reason = `amount differs from the transaction (€${bankAmt.toFixed(2)})`;
            } else {
              status = 'matched';
            }
            if (status === 'problem') {
              for (const r of allReceipts) if (sameBeleg(mb, r)) problemReceipts.set(r.id, reason!);
            }
          } else if (isPersonenkonto(it.gegenkonto)) {
            status = 'matched'; // settles an invoice booked earlier (OPOS)
          } else if (NO_RECEIPT_ACCOUNTS.has(String(it.gegenkonto || '')) || isBankAccountKonto(it.gegenkonto)) {
            status = 'no_receipt_needed';
          } else if (officeResolved[id]) {
            status = 'no_receipt_needed'; // FinTax answered this line in the Review Gate ("confirmed by FinTax")
          } else {
            status = 'missing';
          }

          entries.push({
            id,
            date: ddmmToLabel(it.belegdatum),
            text: String(it.buchungstext || '').slice(0, 80),
            amount: signed,
            receipt_filename: mb?.source_file || null,
            receipt_id: linkedReceiptId,
            receipt_pages: Array.isArray(mb?.pages) ? mb.pages : [],
            status,
            problem_reason: reason,
            client_answer: answers[id]?.answer || null,
          });
        }
      }

      // Statement there but no transaction could be read from it: do not call every receipt wrong.
      const checkPossible = stmts.length > 0 && entries.length > 0;
      // Receipts: single/first account shows the month's bank receipts; other accounts only the ones they matched.
      const showAll = accountId === firstId || accounts.length === 0;
      const receipts: BankReceiptView[] = allReceipts
        .filter((r) => showAll || usedReceiptIds.has(r.id))
        .map((r) => {
          const matched = usedReceiptIds.has(r.id) || bookedElsewhere.has(r.id);
          const prob = problemReceipts.get(r.id);
          const isSale = r.type === 'QA24_SALE';
          // OCR could not read this page reliably and nothing booked it -> say which page and what is unreadable
          const readIssues = usedReceiptIds.has(r.id) || bookedElsewhere.has(r.id) ? [] : receiptReadIssues(r);
          const pagesLabel = (r.pages || []).length ? `page ${(r.pages || []).join(', ')}` : 'page';
          const unreadable =
            readIssues.length > 0
              ? `${pagesLabel} could not be read clearly (${readIssues.join(', ')}) – please upload a clearer copy`
              : null;
          return {
            id: r.id,
            date: ddmmToLabel(r.belegdatum),
            filename: r.source_file,
            counterparty: r.partner || '',
            amount: round2(isSale ? Number(r.amount) || 0 : -(Number(r.amount) || 0)),
            status: prob || unreadable || (checkPossible && !matched) ? 'problem' : 'matched',
            problem_reason: prob || unreadable || (checkPossible && !matched ? 'matches no transaction on the statement' : null),
            link_status: usedReceiptIds.has(r.id) ? 'linked' : bookedElsewhere.has(r.id) ? 'elsewhere' : 'unlinked',
            linked_lines: linkedLines.get(r.id) || [],
            document_id: (r as any).document_id || null,
            pages: Array.isArray(r.pages) ? r.pages : [],
          } as BankReceiptView;
        })
        .sort((a, b) => a.date.localeCompare(b.date));

      return {
        month_key: mk,
        label_en: `${MONTHS_EN[month - 1]} ${year}`,
        label_de: `${MONTHS_DE[month - 1]} ${year}`,
        statement_pdf: stmts[0]?.doc.original_filename || null,
        check_status: stmts.length === 0 ? 'no_statement' : entries.length === 0 ? 'statement_unreadable' : 'checked',
        csv_generated: monthLockService.isLocked(clientId, year, month),
        submitted_at: this.getSubmission(clientId, mk)?.submitted_at || null,
        entries,
        receipts,
      };
    });
  },

  /** Statement or receipt? Text rule for PDFs/CSVs; photos default to receipt (the client can switch). */
  classifyText(filename: string, mimeType: string, text: string): { detected_type: 'statement' | 'receipt'; confidence: number; reason: string } {
    const lower = (filename || '').toLowerCase();
    if (lower.endsWith('.csv') || /csv/i.test(mimeType)) return { detected_type: 'statement', confidence: 0.9, reason: 'CSV export from online banking' };
    if (/^image\//i.test(mimeType)) return { detected_type: 'receipt', confidence: 0.6, reason: 'photo – usually a receipt' };
    const t = text || '';
    const hasIban = /\bDE\d{2}(?:\s?\d{4}){4}\s?\d{2}\b/.test(t);
    const markers = [
      /kontoauszug/i, /kontostand/i, /\bsaldo\b/i, /anfangssaldo|alter\s+kontostand/i, /endsaldo|neuer\s+kontostand/i,
      /buchungstag/i, /wertstellung|valuta/i, /auszug\s*(nr|nummer)/i,
    ].filter((re) => re.test(t)).length;
    const txLines = (t.match(/^\s*\d{2}\.\d{2}\.(?:\d{2,4})?\s.+\d+,\d{2}\s*[-+SH]?\s*$/gim) || []).length;
    if ((hasIban && markers >= 2) || markers >= 3 || (txLines >= 6 && markers >= 1)) {
      return { detected_type: 'statement', confidence: 0.9, reason: 'IBAN, balances and booking lines found' };
    }
    if (/kontoausz|statement/i.test(lower)) return { detected_type: 'statement', confidence: 0.7, reason: 'file name' };
    return { detected_type: 'receipt', confidence: t ? 0.8 : 0.5, reason: t ? 'no statement markers' : 'no text layer (scan)' };
  },
};
