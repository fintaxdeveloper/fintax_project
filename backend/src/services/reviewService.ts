import fs from 'fs';
import path from 'path';
import { BookingItem } from '../types/document.js';
import { ollamaClient } from './ollamaClient.js';
import { clientRulesService } from './clientRulesService.js';
import { isServiceClient } from './ruleEngine.js';
import { extractVinFromText, areVinsFuzzyEqual } from './belegIndexService.js';
import { skr03AccountRules } from './skr03AccountRules.js';
import { getStorageDir } from './envConfig.js';

/**
 * FinTax Review Gate (Hard Export Blocker + Review List)
 * ------------------------------------------------------
 * Rules decide bookings. Whenever the engine is NOT sure (VIN not in purchase history,
 * refund without origin, unknown vendor / low AI confidence, cash without evidence,
 * failed control check) the line is NOT silently guessed — it is placed on the Review List
 * and the DATEV CSV export stays BLOCKED until every critical item is confirmed.
 */

export type ReviewIssueType =
  | 'VIN_NOT_FOUND'
  | 'MISSING_BELEG_INCOMING'
  | 'REFUND_UNCLEAR'
  | 'UNKNOWN_ACCOUNT'
  | 'CASH_WITHOUT_WITHDRAWAL'
  | 'LARGE_CASH'
  | 'PLACEHOLDER_TEXT'
  | 'INVALID_AMOUNT'
  | 'STAMMKAPITAL_UNCLEAR';

export type ReviewAction = 'SET_ACCOUNT' | 'ACCEPT' | 'EXCLUDE';

export interface ReviewOption {
  gegenkonto: string;
  buCode: string;
  label: string;
  action?: ReviewAction;
  recommended?: boolean;
}

export interface ReviewResolution {
  action: ReviewAction;
  gegenkonto?: string;
  buCode?: string;
  belegdatum?: string;
  amount?: number;
  sh?: 'S' | 'H';
  note?: string;
  resolved_by?: string;
  resolved_at: string;
  /** Snapshot of the line at resolution time (for audit trail) */
  original?: { gegenkonto: string; buCode: string; amount: number; text: string };
}

export interface ReviewBookingView {
  lineKey: string;
  date: string;
  amount: number;
  sh: 'S' | 'H';
  konto: string;
  gegenkonto: string;
  buCode: string;
  text: string;
  belegfeld1?: string;
}

export interface ReviewIssue {
  cropImageBase64?: string;
  requiresAmountInput?: boolean;
  id: string;
  lineKey: string;
  type: ReviewIssueType;
  severity: 'CRITICAL' | 'WARNING';
  categoryTab?: 'MISSING_BELEG' | 'DECISION';
  title: string;
  question: string;
  details: string;
  booking: ReviewBookingView;
  relatedLineKeys?: string[];
  relatedBookings?: ReviewBookingView[];
  matchedBeleg?: BookingItem['matchedBeleg'];
  options: ReviewOption[];
  ai?: { category?: string; confidence?: number; reason?: string; suggested_gegenkonto?: string; suggested_bu?: string };
  suggest_upload?: string;
  requiresDateInput?: boolean;
  resolved: boolean;
  resolution?: ReviewResolution;
}

export interface ControlCheck {
  id: string;
  label: string;
  status: 'PASS' | 'FAIL' | 'WARN';
  critical: boolean;
  value: string;
  expected: string;
  hint?: string;
}

export interface AccuracyErrorItem {
  category: string;
  cause: string;
  lineKey: string;
  date: string;
  amount: number;
  text: string;
  proposedAccount: string;
  finalAccount: string;
  proposedDate?: string;
  finalDate?: string;
}

export interface AccuracyReport {
  client_id: string;
  year: number;
  month: number;
  period: string;
  generated_at: string;
  total_bookings: number;
  auto_correct: number;
  auto_correct_pct: number;
  current_accuracy_pct: number;
  first_run_correct: number;
  first_run_accuracy_pct: number;
  first_run_changed: number;
  resolved_by_question: number;
  questions_asked: number;
  questions_by_type: {
    beleg_fehlt: number;
    entscheidung: number;
    unreadable: number;
  };
  user_changed: number;
  goal_met: boolean;
  errors_by_category: Record<string, number>;
  error_list: AccuracyErrorItem[];
}

export interface ReviewReport {
  scope: string;
  client_id: string;
  year: number;
  month: number;
  generated_at: string;
  total_bookings: number;
  auto_booked: number;
  excluded_count: number;
  issues: ReviewIssue[];
  open_critical: number;
  open_warnings: number;
  resolved_count: number;
  checks: ControlCheck[];
  blocked: boolean;
  block_reasons: string[];
  totals: { bank_net: number; kasse_net: number; transit_net: number; bank_rows: number };
  bookings: Array<ReviewBookingView & { status: 'AUTO' | 'REVIEW' | 'RESOLVED' }>;
  kasse_items?: Array<{
    date: string;
    sh: 'S' | 'H';
    amount: number;
    gegenkonto: string;
    buCode: string;
    text: string;
    source_file?: string;
    pages?: number[];
    running_balance: number;
  }>;
  accuracy?: AccuracyReport;
  prior_opos_cleared?: number;
  prior_opos_summary?: string;
  csv_ready: boolean;
  locked?: boolean;
  locked_at?: string;
}

export interface MaterializedDecision {
  resolutionKey: string;
  kind: 'OPEN_INVOICE' | 'UNUSED_BELEG' | 'NEG_CASH' | 'HW_CORRECTION' | 'REST_CASH';
  item: BookingItem;
  resolution: ReviewResolution;
  meta?: {
    minCashBefore?: number;
    minCashDate?: string;
    firstNegDate?: string;
  };
}

export interface LineResolutionTarget {
  key: string;
  savedKey: string;
  item: BookingItem;
  resolution: ReviewResolution;
  proposed?: {
    konto: string;
    gegenkonto: string;
    buCode: string;
    belegdatum: string;
    amount: number;
    sh: 'S' | 'H';
    reviewHintType?: string;
    dateUncertain?: boolean;
  };
}

export interface AnalyzeContext {
  scope: string;
  clientId: string;
  year: number;
  month: number;
  isLocked?: boolean;
  previousMonthLocked?: boolean;
  openingBalancesEntered?: boolean;
  hasBankStatement: boolean;
  isKasseOnlyMonth?: boolean;
  openingBalance?: number;
  closingBalance?: number;
  /** Bank closing balance of the previous month's statement(s) (continuity check, warning only) */
  priorMonthClosingBalance?: number;
  kasseOpeningBalance?: number;
  vinUnresolved: Set<BookingItem>;
  lineKeys: Map<BookingItem, string>;
  excludedLines: Array<{ item: BookingItem; lineKey: string; resolution: ReviewResolution }>;
  resolvedKeys: Map<string, ReviewResolution>;
  lineResolutionTargets?: LineResolutionTarget[];
  materializedDecisions?: MaterializedDecision[];
  preResolutionItems?: BookingItem[];
  allClientRecords?: any[];
  partialPayments?: Array<{
    beleg: any;
    item?: BookingItem;
    docAmount: number;
    bankAmount: number;
    restAmount: number;
    type: string;
    partner: string;
    vin?: string;
    debitorKonto?: string;
  }>;
  priorOpenItems?: Array<{
    kind: '1600' | '1400';
    konto?: string;
    year?: number;
    month: number;
    amount: number;
    remaining?: number;
    vin?: string;
    invoiceNo?: string;
    partner: string;
  }>;
  priorOposClearedCount?: number;
  priorOposClearedDetails?: string[];
  priorMonth3200Vins?: Map<string, number[]>;
  bankReconciliation?: {
    openingBalance?: number;
    closingBalance?: number;
    calculatedClosing: number;
    diff: number;
    balanced: boolean;
    pages: Array<{
      page: number;
      txCount: number;
      pageSum: number;
      lines: Array<{ date: string; amount: number; text: string }>;
    }>;
  };
}

const STORAGE_DIR = getStorageDir();
const RESOLUTIONS_FILE = path.join(STORAGE_DIR, 'review_resolutions.json');
const VENDOR_RULES_FILE = path.join(STORAGE_DIR, 'review_vendor_rules.json');
const AI_ADVICE_FILE = path.join(STORAGE_DIR, 'review_ai_advice.json');

const readJson = <T>(file: string, fallback: T): T => {
  try {
    if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf-8')) as T;
  } catch (e) {
    console.warn(`[ReviewService] Could not read ${path.basename(file)}:`, (e as Error).message);
  }
  return fallback;
};
const writeJson = (file: string, data: unknown): void => {
  if (!fs.existsSync(STORAGE_DIR)) fs.mkdirSync(STORAGE_DIR, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf-8');
};

const fmtDate = (belegdatum: string): string => {
  const d = (belegdatum || '').replace(/[^0-9]/g, '').slice(-4);
  return d.length === 4 ? `${d.slice(0, 2)}.${d.slice(2, 4)}.` : '';
};

const round2 = (n: number): number => Math.round(n * 100) / 100;

export interface ParsedExtfCsvRow {
  rowNum: number;
  amount: number;
  sh: 'S' | 'H';
  konto: string;
  gegenkonto: string;
  buCode: string;
  belegdatum: string;
  belegfeld1: string;
  belegfeld2: string;
  buchungstext: string;
}

function splitSemicolonCsvRow(line: string): string[] {
  const fields: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
        cur += ch;
      }
    } else if (ch === ';' && !inQuotes) {
      fields.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  fields.push(cur);
  return fields;
}

function unquoteCsvField(v: string | undefined): string {
  const s = (v || '').trim();
  if (s.startsWith('"') && s.endsWith('"') && s.length >= 2) {
    return s.slice(1, -1).replace(/""/g, '"');
  }
  return s;
}

function parseCsvAmount(raw: string | undefined): number {
  let s = unquoteCsvField(raw).replace(/\s+/g, '');
  if (!s) return 0;
  if (s.includes(',') && s.includes('.')) {
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (s.includes(',')) {
    s = s.replace(',', '.');
  }
  const n = parseFloat(s);
  return Number.isFinite(n) ? round2(n) : 0;
}

export function parseDatevExtfCsv(csvContent: string): ParsedExtfCsvRow[] {
  const lines = (csvContent || '')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0);
  if (lines.length <= 2) return [];
  const dataLines = lines.slice(2);
  return dataLines.map((line, idx) => {
    const c = splitSemicolonCsvRow(line);
    const shRaw = unquoteCsvField(c[1]).toUpperCase();
    return {
      rowNum: idx + 3,
      amount: parseCsvAmount(c[0]),
      sh: (shRaw === 'S' ? 'S' : 'H') as 'S' | 'H',
      konto: unquoteCsvField(c[6]),
      gegenkonto: unquoteCsvField(c[7]),
      buCode: unquoteCsvField(c[8]),
      belegdatum: unquoteCsvField(c[9]).replace(/[^0-9]/g, '').slice(-4),
      belegfeld1: unquoteCsvField(c[10]),
      belegfeld2: unquoteCsvField(c[11]),
      buchungstext: unquoteCsvField(c[13]),
    };
  });
}

export function computeDailyKasse(
  rows: Array<{ amount: number | string; sh: string; konto: string; gegenkonto: string; belegdatum: string }>,
  initialKasse = 0
): {
  dailyBalances: Array<{ date: string; delta: number; balance: number }>;
  running: number;
  minCash: number;
  minCashDate: string;
  firstNegDate: string;
} {
  const byDay = new Map<string, number>();
  for (const r of rows) {
    const amt = Number(r.amount) || 0;
    const shUp = String(r.sh).toUpperCase();
    let delta = 0;
    if (r.konto === '1000') {
      delta = shUp === 'S' ? amt : -amt;
    } else if (r.gegenkonto === '1000') {
      delta = shUp === 'S' ? -amt : amt;
    } else {
      continue;
    }
    const rawD = (r.belegdatum || '').replace(/[^0-9]/g, '').slice(-4);
    const d = rawD.length === 4 ? rawD : rawD.padStart(4, '0');
    byDay.set(d, round2((byDay.get(d) || 0) + delta));
  }

  const sortedDays = Array.from(byDay.entries()).sort((a, b) =>
    (a[0].slice(2, 4) + a[0].slice(0, 2)).localeCompare(b[0].slice(2, 4) + b[0].slice(0, 2))
  );

  const dailyBalances: Array<{ date: string; delta: number; balance: number }> = [];
  let running = round2(initialKasse);
  let minCash = running;
  let minCashDate = '';
  let firstNegDate = running < -0.05 ? sortedDays[0]?.[0] || '' : '';

  for (const [date, delta] of sortedDays) {
    running = round2(running + delta);
    dailyBalances.push({ date, delta, balance: running });
    if (running < -0.05 && !firstNegDate) {
      firstNegDate = date;
    }
    if (running < minCash) {
      minCash = running;
      minCashDate = date;
    }
  }

  return { dailyBalances, running, minCash, minCashDate, firstNegDate };
}

/** Standard SKR03 answer options for an unknown expense / income line */
const EXPENSE_OPTIONS: ReviewOption[] = [
  { gegenkonto: '4530', buCode: '9', label: '4530 Laufende Kfz-Betriebskosten / Tanken (19%)' },
  { gegenkonto: '4540', buCode: '9', label: '4540 Kfz-Reparaturen / Teile / TÜV (19%)' },
  { gegenkonto: '3800', buCode: '9', label: '3800 Bezugsnebenkosten / Fahrzeugtransport (19%)' },
  { gegenkonto: '4390', buCode: '', label: '4390 Gebühren / Behörden / Zulassung' },
  { gegenkonto: '4520', buCode: '', label: '4520 Kfz-Versicherungen' },
  { gegenkonto: '4510', buCode: '', label: '4510 Kfz-Steuer' },
  { gegenkonto: '3200', buCode: '', label: '3200 Wareneingang (Fahrzeugankauf)' },
  { gegenkonto: '4210', buCode: '', label: '4210 Miete' },
  { gegenkonto: '4600', buCode: '9', label: '4600 Werbekosten / Inserate (19%)' },
  { gegenkonto: '4650', buCode: '', label: '4650 Bewirtungskosten' },
  { gegenkonto: '4673', buCode: '8', label: '4673 Reisekosten / Verpflegung (7%)' },
  { gegenkonto: '4920', buCode: '9', label: '4920 Telefon / Internet (19%)' },
  { gegenkonto: '4930', buCode: '9', label: '4930 Bürobedarf / Software (19%)' },
  { gegenkonto: '4955', buCode: '9', label: '4955 Buchführungs- / Steuerberatungskosten (19%)' },
  { gegenkonto: '4970', buCode: '', label: '4970 Nebenkosten des Geldverkehrs' },
  { gegenkonto: '0730', buCode: '', label: '0730 Gesellschafter-Verrechnungskonto (Privat)' },
  { gegenkonto: '4900', buCode: '', label: '4900 Sonstige betriebliche Aufwendungen (bestätigen)', action: 'ACCEPT' },
];

// Same accounts for a service / trade client, everyday office costs first (vehicle accounts further down)
const SERVICE_EXPENSE_ORDER = ['4930', '4920', '4964', '4600', '4940', '4910', '4360', '4210', '4240', '4650', '4673', '4955', '4970', '4530', '4540', '4520', '4510', '4390', '3800', '3200', '0730', '4900'];
const SERVICE_EXTRA_OPTIONS: ReviewOption[] = [
  { gegenkonto: '4964', buCode: '9', label: '4964 Software / Lizenzen / Cloud (19%)' },
  { gegenkonto: '4940', buCode: '8', label: '4940 Zeitschriften / Fachbücher (7%)' },
  { gegenkonto: '4910', buCode: '', label: '4910 Porto' },
  { gegenkonto: '4360', buCode: '', label: '4360 Versicherungen (Betrieb)' },
  { gegenkonto: '4240', buCode: '9', label: '4240 Gas / Strom / Wasser (19%)' },
];
function expenseOptionsFor(clientId?: string): ReviewOption[] {
  if (!isServiceClient(clientId)) return EXPENSE_OPTIONS;
  const all = [...EXPENSE_OPTIONS, ...SERVICE_EXTRA_OPTIONS.filter((x) => !EXPENSE_OPTIONS.some((o) => o.gegenkonto === x.gegenkonto))];
  const rank = (o: ReviewOption) => {
    const i = SERVICE_EXPENSE_ORDER.indexOf(o.gegenkonto);
    return i < 0 ? 99 : i;
  };
  return all.sort((a, b) => rank(a) - rank(b));
}

const INCOME_OPTIONS: ReviewOption[] = [
  { gegenkonto: '8400', buCode: '', label: '8400 Erlöse 19% USt' },
  { gegenkonto: '8193', buCode: '', label: '8193 Erlöse §25a Differenzbesteuerung' },
  { gegenkonto: '8125', buCode: '', label: '8125 Steuerfreie innergemeinschaftliche Lieferung (EU)' },
  { gegenkonto: '1718', buCode: '', label: '1718 Erhaltene Anzahlungen (Kundenanzahlung)' },
  { gegenkonto: '1590', buCode: '', label: '1590 Durchlaufende Posten' },
  { gegenkonto: '1890', buCode: '', label: '1890 Privateinlagen / Gesellschaftereinlage' },
];

const AI_CATEGORY_ACCOUNT: Record<string, { gegenkonto: string; buCode: string }> = {
  fuel: { gegenkonto: '4530', buCode: '9' },
  insurance: { gegenkonto: '4520', buCode: '' },
  car_purchase: { gegenkonto: '3200', buCode: '' },
  car_repair_parts: { gegenkonto: '4540', buCode: '9' },
  supermarket_travel: { gegenkonto: '4673', buCode: '8' },
  telecom: { gegenkonto: '4920', buCode: '9' },
  rent: { gegenkonto: '4210', buCode: '' },
  legal_tax: { gegenkonto: '4955', buCode: '9' },
  office: { gegenkonto: '4930', buCode: '9' },
  advertising: { gegenkonto: '4600', buCode: '9' },
  hospitality: { gegenkonto: '4650', buCode: '' },
  shareholder: { gegenkonto: '0730', buCode: '' },
  bank_fee: { gegenkonto: '4970', buCode: '' },
};

export const reviewService = {
  scopeKey(clientId: string | undefined, year: number, month: number): string {
    return `${clientId || 'user_client_1'}|${year}-${String(month).padStart(2, '0')}`;
  },

  /** Stable per-line key: date|amount|S/H|konto|text-prefix#occurrence */
  assignLineKeys(items: BookingItem[]): Map<BookingItem, string> {
    const keys = new Map<BookingItem, string>();
    const counts = new Map<string, number>();
    for (const it of items) {
      const d = (it.belegdatum || '').replace(/[^0-9]/g, '').slice(-4);
      const txt = (it.buchungstext || '').toLowerCase().replace(/[^a-z0-9äöüß]/gi, '').slice(0, 28);
      const base = `${d}|${(Number(it.amount) || 0).toFixed(2)}|${String(it.sh).toUpperCase()}|${it.konto || ''}|${txt}`;
      const occ = (counts.get(base) || 0) + 1;
      counts.set(base, occ);
      keys.set(it, `${base}#${occ}`);
    }
    return keys;
  },

  // ───────────────────────── Resolutions (user answers) ─────────────────────────
  getResolutions(scope: string): Record<string, ReviewResolution> {
    const all = readJson<Record<string, Record<string, ReviewResolution>>>(RESOLUTIONS_FILE, {});
    return all[scope] || {};
  },

  saveResolution(scope: string, lineKey: string, resolution: ReviewResolution): void {
    const all = readJson<Record<string, Record<string, ReviewResolution>>>(RESOLUTIONS_FILE, {});
    all[scope] = all[scope] || {};
    all[scope][lineKey] = resolution;
    writeJson(RESOLUTIONS_FILE, all);
  },

  removeResolution(scope: string, lineKey: string): boolean {
    const all = readJson<Record<string, Record<string, ReviewResolution>>>(RESOLUTIONS_FILE, {});
    if (!all[scope] || !all[scope][lineKey]) return false;
    delete all[scope][lineKey];
    writeJson(RESOLUTIONS_FILE, all);
    return true;
  },

  clearScope(scope: string): void {
    const all = readJson<Record<string, Record<string, ReviewResolution>>>(RESOLUTIONS_FILE, {});
    delete all[scope];
    writeJson(RESOLUTIONS_FILE, all);
  },

  /**
   * Applies saved user answers to the month's bookings.
   * Returns kept items + excluded lines + map of resolved keys + line-level resolution targets.
   */
  applyResolutions(
    scope: string,
    items: BookingItem[],
    lineKeys: Map<BookingItem, string>
  ): {
    kept: BookingItem[];
    excluded: Array<{ item: BookingItem; lineKey: string; resolution: ReviewResolution }>;
    resolvedKeys: Map<string, ReviewResolution>;
    lineResolutionTargets: LineResolutionTarget[];
  } {
    const saved = this.getResolutions(scope);
    const isSyntheticKey = (k: string) =>
      k.startsWith('NEG_CASH:') ||
      k.startsWith('OPEN_INVOICE:') ||
      k.startsWith('UNUSED_BELEG:') ||
      k.startsWith('PARTIAL:') ||
      k.startsWith('HW_CORRECTION:') ||
      k.startsWith('REST_CASH:');
    const structuralPrefixOf = (k: string): string => {
      const parts = k.split('|');
      return parts.length >= 5 ? `${parts.slice(0, 4).join('|')}|` : '';
    };

    // Precompute exact matches so unique structural fallback only touches unmatched saved keys & items
    const exactItemKeys = new Set(items.map((it) => lineKeys.get(it) || '').filter((k) => Boolean(k && saved[k])));
    const unmatchedItemPrefixCounts = new Map<string, number>();
    for (const it of items) {
      const key = lineKeys.get(it) || '';
      if (!key || saved[key]) continue;
      const pref = structuralPrefixOf(key);
      if (pref) unmatchedItemPrefixCounts.set(pref, (unmatchedItemPrefixCounts.get(pref) || 0) + 1);
    }
    const unmatchedSavedByPrefix = new Map<string, Array<{ savedKey: string; res: ReviewResolution }>>();
    for (const [k, v] of Object.entries(saved)) {
      if (isSyntheticKey(k) || exactItemKeys.has(k)) continue;
      const pref = structuralPrefixOf(k);
      if (!pref) continue;
      const list = unmatchedSavedByPrefix.get(pref) || [];
      list.push({ savedKey: k, res: v });
      unmatchedSavedByPrefix.set(pref, list);
    }

    const resolvedKeys = new Map<string, ReviewResolution>();
    const excluded: Array<{ item: BookingItem; lineKey: string; resolution: ReviewResolution }> = [];
    const kept: BookingItem[] = [];
    const lineResolutionTargets: LineResolutionTarget[] = [];

    for (const it of items) {
      const key = lineKeys.get(it) || '';
      let matchedSavedKey = key;
      let res = saved[key];
      if (!res && key) {
        const pref = structuralPrefixOf(key);
        const savedCands = pref ? unmatchedSavedByPrefix.get(pref) : undefined;
        if (pref && (unmatchedItemPrefixCounts.get(pref) || 0) === 1 && savedCands && savedCands.length === 1) {
          res = savedCands[0].res;
          matchedSavedKey = savedCands[0].savedKey;
        }
      }
      if (!res) {
        kept.push(it);
        continue;
      }
      const proposed = {
        konto: it.konto || '1200',
        gegenkonto: it.gegenkonto || '4900',
        buCode: it.buCode || '',
        belegdatum: it.belegdatum || '',
        amount: Number(it.amount) || 0,
        sh: (String(it.sh).toUpperCase() === 'S' ? 'S' : 'H') as 'S' | 'H',
        reviewHintType: it.reviewHint?.type,
        dateUncertain: Boolean((it.matchedBeleg as any)?.dateUncertain),
      };
      resolvedKeys.set(key, res);
      if (res.action === 'EXCLUDE') {
        excluded.push({ item: it, lineKey: key, resolution: res });
        continue;
      }
      if (res.action === 'SET_ACCOUNT' && res.gegenkonto) {
        if (it.konto === '1000' && String(it.sh).toUpperCase() === 'H' && res.gegenkonto === '1600') {
          // Partial cash purchase reclassified to open payable (3200 an 1600)
          const expAcc = it.gegenkonto && it.gegenkonto !== '1600' ? it.gegenkonto : '3200';
          it.konto = expAcc;
          it.gegenkonto = '1600';
          it.sh = 'S';
          it.buCode = res.buCode || '';
        } else if (it.konto === '1000' && String(it.sh).toUpperCase() === 'S' && res.gegenkonto === '1400') {
          // Partial cash sale reclassified to open receivable (1400 an 8193)
          const revAcc = it.gegenkonto && it.gegenkonto !== '1400' ? it.gegenkonto : '8193';
          it.konto = '1400';
          it.gegenkonto = revAcc;
          it.sh = 'S';
          it.buCode = res.buCode || '';
        } else {
          it.gegenkonto = res.gegenkonto;
          it.buCode = res.buCode || '';
        }
        if (typeof res.amount === 'number' && res.amount > 0) {
          it.amount = round2(res.amount);
        }
      }
      if (res.belegdatum && /^\d{4}$/.test(res.belegdatum)) {
        it.belegdatum = res.belegdatum;
      }
      kept.push(it);
      lineResolutionTargets.push({ key, savedKey: matchedSavedKey, item: it, resolution: res, proposed });
    }
    for (const [k, v] of Object.entries(saved)) {
      if (isSyntheticKey(k)) {
        resolvedKeys.set(k, v);
      }
    }
    return { kept, excluded, resolvedKeys, lineResolutionTargets };
  },

  /**
   * Materializes synthetic resolved review decisions (OPEN_INVOICE, UNUSED_BELEG, NEG_CASH Privateinlage)
   * into concrete BookingItem entries so they appear in the DATEV EXTF CSV export.
   */
  materializeResolvedDecisions(params: {
    clientId?: string;
    items: BookingItem[];
    lineKeys: Map<BookingItem, string>;
    resolvedKeys: Map<string, ReviewResolution>;
    allClientRecords: any[];
    month: number;
    kasseOpeningBalance: number;
  }): {
    items: BookingItem[];
    materialized: MaterializedDecision[];
    missingMaterializations: string[];
  } {
    const items = [...params.items];
    const materialized: MaterializedDecision[] = [];
    const missingMaterializations: string[] = [];
    const fallbackMonthDate = `01${String(params.month).padStart(2, '0')}`;

    // Phase A: OPEN_INVOICE:<id> -> e.g. Willi Kaiser 10,000 € (3200 an 1600) or customer open receivable (1400 an 8193)
    for (const [k, res] of params.resolvedKeys.entries()) {
      if (!k.startsWith('OPEN_INVOICE:') || res.action === 'EXCLUDE') continue;
      const id = k.slice('OPEN_INVOICE:'.length);
      const r = params.allClientRecords.find((rec) => rec.id === id);
      if (!r) {
        missingMaterializations.push(`${k} (Beleg nicht gefunden)`);
        continue;
      }
      const isSale = r.type === 'QA24_SALE' || res.gegenkonto === '1400';
      const rawDebOrKred = res.gegenkonto || (isSale ? '1400' : '1600');
      const resolvedPk =
        rawDebOrKred === '1400' || rawDebOrKred === '1600'
          ? skr03AccountRules.resolveOrCreatePersonenkonto(
            params.clientId,
            r.partner,
            isSale ? 'debitor' : 'kreditor'
          ).konto
          : rawDebOrKred;
      const konto = isSale ? resolvedPk : r.skr03Account || '3200';
      const gegenkonto = isSale ? r.skr03Account || '8193' : resolvedPk;
      const amtR = round2(Number(r.amount) || 0);
      const existingAuto = items.find(
        (it) =>
          Math.abs(round2(Number(it.amount) || 0) - amtR) < 0.05 &&
          String(it.konto) === konto &&
          String(it.gegenkonto) === gegenkonto &&
          (it.matchedBeleg?.id === r.id || (r.vin && (it.belegfeld1 || '').toUpperCase() === r.vin.toUpperCase()))
      );
      if (existingAuto) {
        materialized.push({ resolutionKey: k, kind: 'OPEN_INVOICE', item: existingAuto, resolution: res });
        continue;
      }
      const belegdatum =
        res.belegdatum && /^\d{4}$/.test(res.belegdatum) ? res.belegdatum : r.belegdatum || fallbackMonthDate;
      const ref = (r.vin || r.invoiceNo || '').slice(0, 36);
      const partnerClean = (r.partner || '').trim();
      const textSuffix = r.vin || r.invoiceNo || 'Offene Rechnung';
      const buchungstext = (partnerClean ? `${partnerClean} - ${textSuffix}` : `Offene Rechnung ${textSuffix}`)
        .trim()
        .slice(0, 60);

      const newItem: BookingItem = {
        amount: round2(Number(r.amount) || 0),
        sh: 'S',
        konto,
        gegenkonto,
        buCode: res.buCode || '',
        belegdatum,
        belegfeld1: ref,
        belegfeld2: '',
        buchungstext,
        currency: 'EUR',
        matchedBeleg: {
          id: r.id,
          source_file: r.source_file,
          pages: r.pages || [1],
          partner: r.partner,
          invoiceNo: r.invoiceNo,
          vin: r.vin,
          amount: r.amount,
          taxClause: r.taxClause,
          snippet: r.matchedLineSnippet,
          document_id: r.document_id,
        },
      };
      items.push(newItem);
      params.lineKeys.set(newItem, k);
      materialized.push({ resolutionKey: k, kind: 'OPEN_INVOICE', item: newItem, resolution: res });
    }

    // Phase B: UNUSED_BELEG:<id> -> Kasse 1000 booking
    for (const [k, res] of params.resolvedKeys.entries()) {
      if (!k.startsWith('UNUSED_BELEG:') || res.action === 'EXCLUDE') continue;
      const id = k.slice('UNUSED_BELEG:'.length);
      const r = params.allClientRecords.find((rec) => rec.id === id);
      if (!r) {
        missingMaterializations.push(`${k} (Beleg nicht gefunden)`);
        continue;
      }
      const enteredAmt = typeof res.amount === 'number' && res.amount > 0 ? res.amount : Number(r.amount) || 0;
      const finalAmount = round2(enteredAmt);
      if (!(finalAmount > 0)) {
        missingMaterializations.push(`${k} (Betrag 0,00 € unzulässig)`);
        continue;
      }
      const isSale =
        res.sh === 'S'
          ? true
          : res.sh === 'H'
            ? false
            : res.gegenkonto === '8193' || res.gegenkonto === '8400' || res.gegenkonto === '8125'
              ? true
              : res.gegenkonto === '3200'
                ? false
                : r.type === 'QA24_SALE';
      const gegenkonto = res.gegenkonto || (isSale ? '8193' : r.skr03Account || '3200');
      const belegdatum =
        res.belegdatum && /^\d{4}$/.test(res.belegdatum) ? res.belegdatum : r.belegdatum || fallbackMonthDate;
      const ref = (isSale ? r.invoiceNo || r.vin : r.vin || r.invoiceNo) || '';
      const partnerClean = (r.partner || '').trim();
      const buchungstext = (
        partnerClean
          ? `${partnerClean} - ${r.vin || r.invoiceNo || (isSale ? 'Fahrzeugverkauf' : gegenkonto === '3200' ? 'Fahrzeugeinkauf' : 'Kassenbeleg')}`
          : `${isSale ? 'Fahrzeugverkauf' : 'Fahrzeugeinkauf'}${r.vin ? ' ' + r.vin : ''}`
      ).slice(0, 60);

      const newItem: BookingItem = {
        amount: finalAmount,
        sh: isSale ? 'S' : 'H',
        konto: '1000',
        gegenkonto,
        buCode: res.buCode || '',
        belegdatum,
        belegfeld1: String(ref).slice(0, 36),
        belegfeld2: '',
        buchungstext,
        currency: 'EUR',
        matchedBeleg: {
          id: r.id,
          source_file: r.source_file,
          pages: r.pages || [1],
          partner: r.partner,
          invoiceNo: r.invoiceNo,
          vin: r.vin,
          amount: finalAmount,
          taxClause: r.taxClause,
          snippet: r.matchedLineSnippet,
          document_id: r.document_id,
        },
      };
      items.push(newItem);
      params.lineKeys.set(newItem, k);
      materialized.push({ resolutionKey: k, kind: 'UNUSED_BELEG', item: newItem, resolution: res });
    }

    // Phase HW: HW_CORRECTION:<id> -> e.g. confirmed contract price (1000 an 8193 for sale, 3200 an 1000 for purchase)
    for (const [k, res] of params.resolvedKeys.entries()) {
      if (!k.startsWith('HW_CORRECTION:') || res.action === 'EXCLUDE') continue;
      const id = k.slice('HW_CORRECTION:'.length);
      const r = params.allClientRecords.find((rec) => rec.id === id);
      if (!r) {
        missingMaterializations.push(`${k} (Beleg nicht gefunden)`);
        continue;
      }
      const enteredAmt = typeof res.amount === 'number' && res.amount > 0 ? res.amount : Number(r.amount) || 0;
      const finalAmount = round2(enteredAmt);
      if (!(finalAmount > 0)) {
        missingMaterializations.push(`${k} (Betrag 0,00 € unzulässig)`);
        continue;
      }
      const isSale =
        res.sh === 'S'
          ? true
          : res.sh === 'H'
            ? false
            : res.gegenkonto === '8193' || res.gegenkonto === '8400' || res.gegenkonto === '8125'
              ? true
              : res.gegenkonto === '3200'
                ? false
                : r.type === 'QA24_SALE';
      const defaultGk = isSale ? '8193' : r.skr03Account || '3200';
      const gegenkonto = res.gegenkonto || defaultGk;
      const belegdatum =
        res.belegdatum && /^\d{4}$/.test(res.belegdatum) ? res.belegdatum : r.belegdatum || fallbackMonthDate;
      const ref = (isSale ? r.invoiceNo || r.vin : r.vin || r.invoiceNo) || '';
      const partnerClean = (r.partner || '').trim();
      const buchungstext = (
        partnerClean
          ? `${partnerClean} - ${r.vin || r.invoiceNo || (isSale ? 'Fahrzeugverkauf' : 'Fahrzeugeinkauf')}`
          : `${isSale ? 'Fahrzeugverkauf' : 'Fahrzeugeinkauf'}${r.vin ? ' ' + r.vin : ''}`
      ).slice(0, 60);

      const newItem: BookingItem = {
        amount: finalAmount,
        sh: isSale ? 'S' : 'H',
        konto: '1000',
        gegenkonto,
        buCode: res.buCode || '',
        belegdatum,
        belegfeld1: String(ref).slice(0, 36),
        belegfeld2: '',
        buchungstext,
        currency: 'EUR',
        matchedBeleg: {
          id: r.id,
          source_file: r.source_file,
          pages: r.pages || [1],
          partner: r.partner,
          invoiceNo: r.invoiceNo,
          vin: r.vin,
          amount: finalAmount,
          taxClause: r.taxClause,
          snippet: r.matchedLineSnippet,
          cropImageBase64: r.cropImageBase64,
          document_id: r.document_id,
        },
      };
      items.push(newItem);
      params.lineKeys.set(newItem, k);
      materialized.push({ resolutionKey: k, kind: 'HW_CORRECTION', item: newItem, resolution: res });
    }

    // Phase RC: REST_CASH:<id> -> confirmed cash receipt against Debitor (1000 an Debitor)
    for (const [k, res] of params.resolvedKeys.entries()) {
      if (!k.startsWith('REST_CASH:') || res.action === 'EXCLUDE') continue;
      const id = k.slice('REST_CASH:'.length);
      const r = params.allClientRecords.find((rec) => rec.id === id);
      if (!r) {
        missingMaterializations.push(`${k} (Beleg nicht gefunden)`);
        continue;
      }
      const enteredAmt = typeof res.amount === 'number' && res.amount > 0 ? res.amount : Number(r.amount) || 0;
      const finalAmount = round2(enteredAmt);
      if (!(finalAmount > 0)) {
        missingMaterializations.push(`${k} (Betrag 0,00 € unzulässig)`);
        continue;
      }
      const debitorKonto =
        res.gegenkonto && skr03AccountRules.isDebitor(res.gegenkonto)
          ? res.gegenkonto
          : skr03AccountRules.resolveOrCreatePersonenkonto(params.clientId, r.partner, 'debitor').konto;
      const belegdatum =
        res.belegdatum && /^\d{4}$/.test(res.belegdatum) ? res.belegdatum : r.belegdatum || fallbackMonthDate;
      const newItem: BookingItem = {
        amount: finalAmount,
        sh: 'S',
        konto: '1000',
        gegenkonto: debitorKonto,
        buCode: '',
        belegdatum,
        belegfeld1: debitorKonto,
        belegfeld2: '',
        buchungstext: `${r.partner || 'Kunde'} - Restzahlung bar ${r.vin || ''}`.trim().slice(0, 60),
        currency: 'EUR',
        matchedBeleg: {
          id: r.id,
          source_file: r.source_file,
          pages: r.pages || [1],
          partner: r.partner,
          invoiceNo: r.invoiceNo,
          vin: r.vin,
          amount: r.amount,
          taxClause: r.taxClause,
          snippet: r.matchedLineSnippet,
          document_id: r.document_id,
        },
      };
      items.push(newItem);
      params.lineKeys.set(newItem, k);
      materialized.push({ resolutionKey: k, kind: 'REST_CASH', item: newItem, resolution: res });
    }

    // Phase C: NEG_CASH:<date> -> Privateinlage (1000 an 0730 / 1890), runs AFTER Phase A & B so Kasse reflects any UNUSED_BELEG entries
    const kassePre = computeDailyKasse(items, params.kasseOpeningBalance);
    const exactNegKey = kassePre.minCashDate ? `NEG_CASH:${kassePre.minCashDate}` : '';
    const negEntry =
      (exactNegKey && params.resolvedKeys.has(exactNegKey)
        ? ([exactNegKey, params.resolvedKeys.get(exactNegKey)!] as const)
        : Array.from(params.resolvedKeys.entries()).find(([k]) => k.startsWith('NEG_CASH:'))) || null;

    if (kassePre.minCash < -0.05 && negEntry) {
      const [negKey, res] = negEntry;
      if (res.action !== 'EXCLUDE' && ['0730', '1890'].includes(res.gegenkonto || '')) {
        const depositAmt = round2(Math.abs(kassePre.minCash));
        // Book on firstNegDate (first day Kasse dips below 0) so every day's ending balance is >= 0
        const depositDate =
          res.belegdatum && /^\d{4}$/.test(res.belegdatum)
            ? res.belegdatum
            : kassePre.firstNegDate || kassePre.minCashDate || fallbackMonthDate;
        const newItem: BookingItem = {
          amount: depositAmt,
          sh: 'S',
          konto: '1000',
          gegenkonto: res.gegenkonto!,
          buCode: res.buCode || '',
          belegdatum: depositDate,
          belegfeld1: '',
          belegfeld2: '',
          buchungstext: `Privateinlage Gesellschafter (Kassendeckung ${fmtDate(kassePre.minCashDate)})`.slice(0, 60),
          currency: 'EUR',
        };
        const firstCashIdx = items.findIndex((it) => it.konto === '1000' || it.gegenkonto === '1000');
        if (firstCashIdx >= 0) {
          items.splice(firstCashIdx, 0, newItem);
        } else {
          items.push(newItem);
        }
        params.lineKeys.set(newItem, negKey);
        materialized.push({
          resolutionKey: negKey,
          kind: 'NEG_CASH',
          item: newItem,
          resolution: res,
          meta: {
            minCashBefore: kassePre.minCash,
            minCashDate: kassePre.minCashDate,
            firstNegDate: kassePre.firstNegDate,
          },
        });
      }
    }

    return { items, materialized, missingMaterializations };
  },

  // ───────────────────────── Vendor memory ("save for future") ─────────────────────────
  payeeKey(text: string): string {
    const beforeDash = (text || '').split(/\s+-\s+|\s+PN:|\s{2,}/)[0].toLowerCase().replace(/[^a-zäöüß0-9\s]/gi, ' ').trim();
    const words = beforeDash.split(/\s+/).filter((w) => w.length >= 3 && !/^\d+$/.test(w));
    return words.slice(0, 3).join(' ');
  },

  getVendorRules(): Record<string, { gegenkonto: string; buCode: string; saved_at: string; example: string }> {
    return readJson(VENDOR_RULES_FILE, {});
  },

  saveVendorRule(text: string, gegenkonto: string, buCode: string, clientId?: string): string | null {
    // A "Remember vendor" rule may never default to 3200
    if (gegenkonto === '3200') return null;
    const key = this.payeeKey(text);
    if (!key || key.length < 4) return null;
    clientRulesService.saveVendorRule(clientId, key, gegenkonto, buCode);
    const rules = this.getVendorRules();
    rules[key] = { gegenkonto, buCode, saved_at: new Date().toISOString(), example: (text || '').slice(0, 80) };
    writeJson(VENDOR_RULES_FILE, rules);
    return key;
  },

  /** Applies user-confirmed vendor rules to still-unknown (4900) lines. Returns number applied. */
  applyVendorRules(items: BookingItem[]): number {
    const rules = this.getVendorRules();
    const keys = Object.keys(rules);
    if (keys.length === 0) return 0;
    let applied = 0;
    for (const it of items) {
      if (it.gegenkonto !== '4900' || it.konto === '1000') continue;
      const k = this.payeeKey(it.buchungstext || '');
      const rule = k ? rules[k] : undefined;
      if (rule && rule.gegenkonto !== '3200') {
        it.gegenkonto = rule.gegenkonto;
        it.buCode = rule.buCode || '';
        applied++;
      }
    }
    return applied;
  },

  // ───────────────────────── AI advice (Qwen explains doubts) ─────────────────────────
  getAiAdvice(scope: string): Record<string, { suggested_gegenkonto: string; suggested_bu: string; confidence: number; reason: string }> {
    const all = readJson<Record<string, Record<string, any>>>(AI_ADVICE_FILE, {});
    return all[scope] || {};
  },

  /**
   * Asks local Qwen for a suggestion + one-line reason for every open doubt.
   * The answer is ONLY a suggestion shown in the Review List — never auto-applied.
   */
  async generateAiAdvice(report: ReviewReport, lang: 'en' | 'de' = 'en'): Promise<number> {
    const open = report.issues.filter((i) => !i.resolved && i.options.length > 0).slice(0, 25);
    if (open.length === 0) return 0;
    const batch = open.map((i, idx) => ({
      id: idx,
      question: i.question,
      direction: i.booking.sh === 'S' && i.booking.konto === '1200' ? 'incoming' : i.booking.sh === 'H' && i.booking.konto === '1200' ? 'outgoing' : i.booking.konto === '1000' ? 'cash' : 'other',
      amount: i.booking.amount,
      text: i.booking.text,
      allowed: i.options.map((o) => o.gegenkonto),
    }));
    const targetLang = lang === 'de' ? 'German' : 'English';
    const prompt = `You are an experienced German tax accountant (SKR03, DATEV) for a used-car dealership.
For each open booking doubt choose the most plausible account from its "allowed" list ONLY.
Rules: §25a margin scheme (8193) only if the car was bought from a private seller; 8125 only for EU buyers with VAT-ID;
refunds go back to the ORIGINAL expense account; never invent facts.
Return a confidence 0.0-1.0 and ONE short reason (max 18 words, ${targetLang}).

Doubts:
${JSON.stringify(batch)}

Return ONLY JSON: { "results": [ { "id": 0, "gegenkonto": "....", "confidence": 0.0, "reason": "..." } ] }`;
    const schema = {
      type: 'object',
      properties: {
        results: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'integer' },
              gegenkonto: { type: 'string' },
              confidence: { type: 'number' },
              reason: { type: 'string' },
            },
            required: ['id', 'gegenkonto', 'confidence', 'reason'],
          },
        },
      },
      required: ['results'],
    };
    if (!ollamaClient.isEnabled()) {
      return 0;
    }
    try {
      const resp = await ollamaClient.generateJson<{ results?: Array<{ id: number; gegenkonto: string; confidence: number; reason: string }> }>({
        prompt,
        format: schema,
        temperature: 0,
      });
      const results = Array.isArray(resp?.results) ? resp.results : [];
      const all = readJson<Record<string, Record<string, any>>>(AI_ADVICE_FILE, {});
      all[report.scope] = all[report.scope] || {};
      let stored = 0;
      for (const r of results) {
        const issue = open[r.id];
        if (!issue) continue;
        const opt = issue.options.find((o) => o.gegenkonto === String(r.gegenkonto));
        if (!opt) continue; // ignore anything outside the allowed list
        all[report.scope][issue.lineKey] = {
          suggested_gegenkonto: opt.gegenkonto,
          suggested_bu: opt.buCode,
          confidence: Math.max(0, Math.min(1, Number(r.confidence) || 0)),
          reason: String(r.reason || '').slice(0, 180),
        };
        stored++;
      }
      writeJson(AI_ADVICE_FILE, all);
      console.log(`[Review AI] Qwen advised ${stored}/${open.length} open doubt(s) for ${report.scope}.`);
      return stored;
    } catch (err: any) {
      console.warn('[Review AI] Qwen advice skipped (non-fatal):', err?.message || err);
      return 0;
    }
  },

  // ───────────────────────── Doubt detection + control checks ─────────────────────────
  analyze(items: BookingItem[], ctx: AnalyzeContext): ReviewReport {
    const issues: ReviewIssue[] = [];
    const isGmbh = skr03AccountRules.isGmbhOrUg(ctx.clientId);
    const advice = this.getAiAdvice(ctx.scope);
    const vinGroups = new Map<string, BookingItem[]>();

    const view = (it: BookingItem, key: string): ReviewBookingView => ({
      lineKey: key,
      date: fmtDate(it.belegdatum),
      amount: round2(Number(it.amount) || 0),
      sh: (String(it.sh).toUpperCase() === 'S' ? 'S' : 'H') as 'S' | 'H',
      konto: it.konto,
      gegenkonto: it.gegenkonto,
      buCode: it.buCode || '',
      text: it.buchungstext || '',
      belegfeld1: it.belegfeld1 || '',
    });

    // Withdrawals available on bank (1200 -> 1360, H) for cash-plausibility matching
    const withdrawalAmounts: number[] = items
      .filter((it) => it.konto === '1200' && it.gegenkonto === '1360' && String(it.sh).toUpperCase() === 'H')
      .map((it) => Number(it.amount) || 0);
    const usedWithdrawal = new Array(withdrawalAmounts.length).fill(false);

    // Beleg records that already got a booking-level "Doppelprüfung / handwritten correction" question (5d),
    // so the record-level loop below does not ask the SAME question a second time.
    const doubleReadAskedRecordIds = new Set<string>();
    const pushIssue = (it: BookingItem, issue: Omit<ReviewIssue, 'id' | 'lineKey' | 'booking' | 'resolved' | 'resolution'>) => {
      const key = ctx.lineKeys.get(it) || '';
      const res = ctx.resolvedKeys.get(key);
      const adv = advice[key];
      const aiFromLine =
        it.ai_category || it.ai_confidence !== undefined
          ? {
            category: it.ai_category,
            confidence: it.ai_confidence,
            reason: it.ai_reason,
            suggested_gegenkonto: it.ai_suggested_gegenkonto,
            suggested_bu: it.ai_suggested_bu,
          }
          : undefined;
      const ai = adv
        ? { confidence: adv.confidence, reason: adv.reason, suggested_gegenkonto: adv.suggested_gegenkonto, suggested_bu: adv.suggested_bu, category: aiFromLine?.category }
        : aiFromLine;
      const options = issue.options.map((o) => ({
        ...o,
        recommended: !!ai?.suggested_gegenkonto && ai.suggested_gegenkonto === o.gegenkonto,
      }));
      issues.push({
        ...issue,
        options,
        ai,
        matchedBeleg: issue.matchedBeleg || it.matchedBeleg,
        id: `${issue.type}:${key}`,
        lineKey: key,
        booking: view(it, key),
        resolved: !!res,
        resolution: res,
      });
    };

    for (const it of items) {
      const key = ctx.lineKeys.get(it) || '';
      const amt = Number(it.amount) || 0;
      const sh = String(it.sh).toUpperCase();
      const text = `${it.buchungstext || ''} ${it.belegfeld1 || ''}`;
      const lower = text.toLowerCase();
      const isBank = it.konto === '1200';
      const isCash = it.konto === '1000';
      let flagged = false;

      // 0) Invalid amount / missing accounts
      if (!(amt > 0) || !it.konto || !it.gegenkonto) {
        pushIssue(it, {
          type: 'INVALID_AMOUNT',
          categoryTab: 'MISSING_BELEG',
          severity: 'CRITICAL',
          title: 'Ungültige Buchung (Betrag/Konto fehlt)',
          question: 'This line has no valid amount or account. Exclude it from the DATEV export?',
          details: `Betrag ${amt.toFixed(2)} € • Konto ${it.konto || '—'} / Gegenkonto ${it.gegenkonto || '—'}`,
          options: [{ gegenkonto: it.gegenkonto || '', buCode: it.buCode || '', label: 'Aus Export entfernen', action: 'EXCLUDE' }],
          suggest_upload: 'Upload the original receipt again so the amount can be read correctly.',
        });
        continue;
      }

      // 1) Car sale whose VIN was not found in purchase history (8193 vs 8400 decision)
      // Grouped by car/customer ("1 Car = 1 Question") after the loop so partial payments combine into one question.
      if (ctx.vinUnresolved.has(it) && sh === 'S' && ['8193', '8400', '8125'].includes(it.gegenkonto)) {
        const vin = extractVinFromText(text) || it.matchedBeleg?.vin || undefined;
        const invOrContract =
          it.matchedBeleg?.invoiceNo ||
          (it.belegfeld1 && it.belegfeld1.length >= 4 && !/^\d{5}\s/.test(it.belegfeld1) ? `ID:${it.belegfeld1.toUpperCase()}` : '') ||
          '';
        const gKey = it.carGroupKey || vin || invOrContract || key;
        const arr = vinGroups.get(gKey) || [];
        arr.push(it);
        vinGroups.set(gKey, arr);
        flagged = true;
      }

      // 2) Refund / Rückerstattung with unclear origin
      if (
        !flagged &&
        sh === 'S' &&
        isBank &&
        /(rückerstattung|rueckerstattung|erstattung|gutschrift|refund|rückzahlung|rueckzahlung|storno|rückbuchung|rueckbuchung)/i.test(lower)
      ) {
        // Auto-link known vendor refunds
        if (['8400', '4900'].includes(it.gegenkonto)) {
          if (/ebay/i.test(lower) || /auto-teile/i.test(lower)) {
            it.gegenkonto = '4540';
            it.buCode = '9';
          }
        }
        if (!['4955', '4520', '4530', '4540', '4210', '4510', '4970', '1780', '1576', '4930'].includes(it.gegenkonto)) {
          pushIssue(it, {
            type: 'REFUND_UNCLEAR',
            categoryTab: 'DECISION',
            severity: 'CRITICAL',
            title: 'Rückerstattung: Ursprungskonto unklar',
            question: 'Incoming refund — which ORIGINAL expense/income account must be reversed?',
            details: `Eingang ${amt.toFixed(2)} € • aktuell Gegenkonto ${it.gegenkonto}`,
            options: [
              // The account the system already derived for this refund (e.g. the account of the original
              // purchase) must be selectable – a refund reverses the same account the purchase was booked on.
              ...(it.gegenkonto && !['8400', '4900', '4540', '4520', '4530', '4930', '4210', '4955', '4510', '3200'].includes(it.gegenkonto)
                ? [{ gegenkonto: it.gegenkonto, buCode: it.buCode || '', label: `Wie Ursprungsbuchung: ${it.gegenkonto} übernehmen`, action: 'ACCEPT' as ReviewAction }]
                : []),
              { gegenkonto: '4540', buCode: '9', label: '4540 Kfz-Reparaturen / Teile (Erstattung)' },
              { gegenkonto: '4520', buCode: '', label: '4520 Kfz-Versicherung (Erstattung)' },
              { gegenkonto: '4530', buCode: '9', label: '4530 Kfz-Betriebskosten (Erstattung)' },
              { gegenkonto: '4930', buCode: '9', label: '4930 Bürobedarf / Software (Erstattung)' },
              { gegenkonto: '4210', buCode: '', label: '4210 Miete (Erstattung)' },
              { gegenkonto: '4955', buCode: '9', label: '4955 Buchführungskosten (Storno/Erstattung)' },
              { gegenkonto: '4510', buCode: '', label: '4510 Kfz-Steuer (Erstattung Hauptzollamt)' },
              { gegenkonto: '3200', buCode: '', label: '3200 Rückzahlung Fahrzeugankauf' },
              { gegenkonto: '8400', buCode: '', label: '8400 Kundenzahlung (keine Erstattung)' },
            ],
            suggest_upload: 'Upload the refund letter / credit note so the original booking can be identified.',
          });
          flagged = true;
        }
      }

      // 2b) Credit from an owner: Stammkapital or Privateinlage? (question comes from the rule engine)
      if (!flagged && it.reviewHint?.type === 'STAMMKAPITAL_UNCLEAR') {
        pushIssue(it, {
          type: 'STAMMKAPITAL_UNCLEAR',
          categoryTab: 'DECISION',
          severity: 'CRITICAL',
          title: 'Einzahlung eines Gesellschafters: Stammkapital oder Privateinlage?',
          question: it.reviewHint.question || 'Stammkapital 0800 oder Privateinlage 0730?',
          details: `Eingang ${amt.toFixed(2)} € von einem Gesellschafter • Stammkapital-Grenze überschritten oder unklar`,
          options: [
            { gegenkonto: '0800', buCode: '', label: '0800 Gezeichnetes Kapital (Stammkapital)' },
            { gegenkonto: '0730', buCode: '', label: '0730 Privateinlage / Gesellschafter-Verrechnungskonto' },
          ],
          suggest_upload: 'Gesellschaftsvertrag oder Einzahlungsbeleg hochladen.',
        });
        flagged = true;
      }

      // 2c) Incoming bank payment with NO QA24 invoice & NO VIN -> "Beleg fehlt" question
      if (!flagged && it.reviewHint?.type === 'MISSING_BELEG_INCOMING' && isCash && sh === 'H') {
        // Cash book EXPENSE (Kasse 1000 Haben) with an unclear account: ask for the expense account,
        // never show income accounts for money going out.
        const current = it.gegenkonto ? EXPENSE_OPTIONS.find((o) => o.gegenkonto === it.gegenkonto) : undefined;
        // Over 800 € net (GWG limit) a purchased device is a fixed asset: offer the asset accounts first.
        const cashBu = String(it.buCode || '');
        const cashNet = cashBu === '9' ? amt / 1.19 : cashBu === '8' ? amt / 1.07 : amt;
        const overGwg = cashNet > 800;
        pushIssue(it, {
          type: 'MISSING_BELEG_INCOMING',
          categoryTab: 'DECISION',
          severity: 'CRITICAL',
          title: overGwg ? 'Kassenausgabe über 800 € netto: Anlage oder Aufwand?' : 'Kassenausgabe: Konto unklar',
          question: overGwg
            ? `${it.reviewHint.question || 'Unklare Kassenausgabe.'} Über 800 € netto: ein gekauftes Gerät (z. B. Handy, Laptop) ist Anlagevermögen (0490 / 0420).`
            : it.reviewHint.question || 'Unklare Kassenausgabe – bitte passendes Aufwandskonto wählen:',
          details: `Ausgang Kasse ${amt.toFixed(2)} € • vorläufig Konto ${it.gegenkonto || '4900'}`,
          options: [
            ...(overGwg
              ? [
                { gegenkonto: '0490', buCode: '9', label: '0490 Sonstige Betriebs- und Geschäftsausstattung (Anlage, 19%)' },
                { gegenkonto: '0420', buCode: '9', label: '0420 Büroeinrichtung (Anlage, 19%)' },
              ]
              : []),
            ...(current || !it.gegenkonto
              ? []
              : [{ gegenkonto: it.gegenkonto, buCode: it.buCode || '', label: `${it.gegenkonto} (vorläufig, bestätigen)`, action: 'ACCEPT' as const }]),
            ...expenseOptionsFor(ctx.clientId),
          ],
          suggest_upload: 'Kassenbeleg / Quittung zu dieser Ausgabe hochladen.',
        });
        flagged = true;
      }

      if (!flagged && it.reviewHint?.type === 'MISSING_BELEG_INCOMING') {
        const isDeposit = /\banzahlung\b/i.test(it.buchungstext || '');
        pushIssue(it, {
          type: 'MISSING_BELEG_INCOMING',
          categoryTab: 'MISSING_BELEG',
          severity: 'CRITICAL',
          title: isDeposit ? 'Beleg fehlt: Erhaltene Anzahlung ohne Rechnung' : 'Beleg fehlt: Geldeingang ohne Rechnung',
          question:
            it.reviewHint.question ||
            'Für diesen Geldeingang wurde keine passende eigene Ausgangsrechnung gefunden. Bitte Beleg hochladen oder passendes Konto wählen:',
          details: `Eingang ${amt.toFixed(2)} € • keine passende Ausgangsrechnung im Beleg-Index`,
          options: [
            ...INCOME_OPTIONS.map((o) => (isDeposit && o.gegenkonto === '1718' ? { ...o, recommended: true } : o)),
            { gegenkonto: '3200', buCode: '', label: '3200 Rückzahlung / Gutschrift Fahrzeugankauf' },
            { gegenkonto: '0730', buCode: '', label: '0730 Gesellschafter-Verrechnungskonto' },
          ],
          suggest_upload: 'Fehlende Ausgangsrechnung / Gutschrift zu diesem Geldeingang hochladen.',
        });
        flagged = true;
      }

      // 3) Unknown vendor / low AI confidence (still 4900)
      if (!flagged && isBank && it.gegenkonto === '4900') {
        const aiConf = it.ai_confidence;
        const opts = sh === 'S' ? INCOME_OPTIONS : expenseOptionsFor(ctx.clientId);
        const aiAcc = it.ai_category ? AI_CATEGORY_ACCOUNT[it.ai_category] : undefined;
        pushIssue(it, {
          type: 'UNKNOWN_ACCOUNT',
          categoryTab: it.matchedBeleg ? 'DECISION' : 'MISSING_BELEG',
          severity: 'CRITICAL',
          title: aiConf !== undefined ? `Unbekannter Empfänger (KI-Sicherheit ${(aiConf * 100).toFixed(0)}%)` : 'Unbekannter Empfänger / Konto unklar',
          question: it.matchedBeleg
            ? `Beleg gefunden (${it.matchedBeleg.partner}), bitte Gegenkonto bestätigen:`
            : 'The system could not identify this vendor reliably. Which SKR03 account is correct?',
          details: `${sh === 'S' ? 'Eingang' : 'Ausgang'} ${amt.toFixed(2)} €${aiAcc ? ` • KI-Vorschlag ${aiAcc.gegenkonto}` : ''}`,
          options: opts,
          suggest_upload: 'Upload the invoice/receipt of this payment for automatic recognition.',
        });
        flagged = true;
      }

      // 4) Cash deposit (1000/1360) without a matching bank withdrawal
      if (!flagged && isCash && it.gegenkonto === '1360' && sh === 'S') {
        let matched = false;
        for (let i = 0; i < withdrawalAmounts.length; i++) {
          if (!usedWithdrawal[i] && withdrawalAmounts[i] + 0.01 >= amt) {
            usedWithdrawal[i] = true;
            matched = true;
            break;
          }
        }
        if (!matched && ctx.hasBankStatement) {
          pushIssue(it, {
            type: 'CASH_WITHOUT_WITHDRAWAL',
            categoryTab: 'MISSING_BELEG',
            severity: 'CRITICAL',
            title: 'Bareinzahlung ohne Bank-Abhebung',
            question: 'Cash deposit to Kasse has no matching bank withdrawal (Geldtransit 1360 will not be 0). What is the source?',
            details: `Kasse +${amt.toFixed(2)} € • keine passende BAR-AUSZAHLUNG auf dem Kontoauszug`,
            options: [
              { gegenkonto: '1890', buCode: '', label: '1890 Privateinlage / Gesellschaftereinlage' },
              { gegenkonto: '0730', buCode: '', label: '0730 Verbindlichkeiten ggü. Gesellschaftern' },
              { gegenkonto: '8400', buCode: '', label: '8400 Barverkauf (Erlös 19%)' },
              { gegenkonto: '8193', buCode: '', label: '8193 Barverkauf §25a' },
              { gegenkonto: '1360', buCode: '', label: 'Kein Beleg vorhanden → aus Export entfernen', action: 'EXCLUDE' },
            ],
            suggest_upload: 'Upload the Kassebeleg / Einzahlungsbeleg or the bank statement containing the withdrawal.',
          });
          flagged = true;
        }
      }

      // 4b) Cash purchase above 800 € net on an expense account: fixed asset (Anlagevermögen) or expense?
      //     Items over the GWG limit (800 € net) such as a phone or laptop must not end up on 4920 / 4930.
      const ASSET_CANDIDATE_ACCOUNTS = ['4900', '4910', '4920', '4930', '4980', '4985', '4964', '4806'];
      if (!flagged && isCash && sh === 'H' && ASSET_CANDIDATE_ACCOUNTS.includes(it.gegenkonto)) {
        const bu = String(it.buCode || '');
        const net = bu === '9' ? amt / 1.19 : bu === '8' ? amt / 1.07 : amt;
        if (net > 800) {
          pushIssue(it, {
            type: 'LARGE_CASH',
            categoryTab: 'DECISION',
            severity: 'CRITICAL',
            title: `Anschaffung über 800 € netto: Anlage oder Aufwand? (${amt.toFixed(2)} €)`,
            question:
              `"${it.buchungstext || ''}" kostet ${net.toFixed(2)} € netto (über der GWG-Grenze von 800 €). ` +
              'Ein gekauftes Gerät (z. B. Handy, Laptop) ist Anlagevermögen und wird abgeschrieben. Bitte wählen:',
            details: `Ausgang Kasse ${amt.toFixed(2)} € • aktuell Konto ${it.gegenkonto}`,
            options: [
              { gegenkonto: '0490', buCode: bu === '8' ? '8' : '9', label: '0490 Sonstige Betriebs- und Geschäftsausstattung (Anlage, 19%)', recommended: true },
              { gegenkonto: '0420', buCode: bu === '8' ? '8' : '9', label: '0420 Büroeinrichtung (Anlage, 19%)' },
              { gegenkonto: it.gegenkonto, buCode: bu, label: `Kein Gerätekauf → Aufwand ${it.gegenkonto} bestätigen`, action: 'ACCEPT' },
              ...(isGmbh
                ? [{ gegenkonto: '0730', buCode: '', label: '0730 Privat (Gesellschafter-Verrechnungskonto)' }]
                : [{ gegenkonto: '1800', buCode: '', label: '1800 Privatentnahme' }]),
            ],
            suggest_upload: 'Kaufbeleg / Rechnung des Geräts hochladen.',
          });
          flagged = true;
        }
      }

      // 5) Large cash transaction (> 5,000 €) without an attached Kassenbeleg needs evidence confirmation
      const isMaterializedKey =
        key.startsWith('NEG_CASH:') ||
        key.startsWith('OPEN_INVOICE:') ||
        key.startsWith('UNUSED_BELEG:') ||
        key.startsWith('HW_CORRECTION:') ||
        key.startsWith('REST_CASH:');
      if (!flagged && isCash && !isMaterializedKey && !['1360', '0730', '1890'].includes(it.gegenkonto) && amt > 5000 && !it.matchedBeleg) {
        pushIssue(it, {
          type: 'LARGE_CASH',
          categoryTab: 'MISSING_BELEG',
          severity: 'CRITICAL',
          title: 'Hohe Barbuchung (> 5.000 €)',
          question: 'Large cash booking. Is there an original Kassebeleg for exactly this amount?',
          details: `Kasse ${sh === 'S' ? '+' : '−'}${amt.toFixed(2)} € • Gegenkonto ${it.gegenkonto}`,
          options: [
            { gegenkonto: it.gegenkonto, buCode: it.buCode || '', label: `Ja, Beleg vorhanden → ${it.gegenkonto} bestätigen`, action: 'ACCEPT' },
            ...(isGmbh
              ? [{ gegenkonto: '0730', buCode: '', label: '0730 Verrechnungskonto Gesellschafter' }]
              : [{ gegenkonto: '1800', buCode: '', label: '1800 Privatentnahme' }]),
            { gegenkonto: it.gegenkonto, buCode: it.buCode || '', label: 'Kein Beleg → aus Export entfernen', action: 'EXCLUDE' },
          ],
          suggest_upload: 'Upload the signed Kassebeleg / Kaufvertrag for this cash amount.',
        });
        flagged = true;
      }

      // 5b) Contract / receipt with unreadable / uncertain date in OCR -> review question, not a guess
      if (!flagged && isCash && (it.matchedBeleg as any)?.dateUncertain) {
        const mb: any = it.matchedBeleg;
        pushIssue(it, {
          type: 'LARGE_CASH',
          categoryTab: 'DECISION',
          severity: 'CRITICAL',
          requiresDateInput: true,
          title: `Vertrags-/Zahlungsdatum unleserlich: ${mb.partner || it.buchungstext} (${amt.toFixed(2)} €)`,
          question: `Kein eindeutiges Vertrags-/Zahlungsdatum im Beleg lesbar (${mb.source_file}, S. ${(mb.pages || []).join(', ') || 1}). Bitte Belegdatum eingeben und Buchung bestätigen:`,
          details: `${mb.partner || it.buchungstext} • ${amt.toFixed(2)} € • Vorläufiges Datum ${fmtDate(it.belegdatum)} • S. ${(mb.pages || []).join(', ') || 1}`,
          options: [
            { gegenkonto: it.gegenkonto, buCode: it.buCode || '', label: `Datum / Buchung bestätigen (${it.gegenkonto})`, action: 'ACCEPT' },
            { gegenkonto: it.gegenkonto, buCode: it.buCode || '', label: 'Aus Export entfernen', action: 'EXCLUDE' },
          ],
        });
        flagged = true;
      }

      // 5c) Restaurant / Einzelunternehmer specific gate questions (Mercedes-Benz Bank, business cars, grocery vs private)
      const isRestaurant = clientRulesService.getRules(ctx.clientId)?.business_type === 'restaurant';
      if (!flagged && isRestaurant && isBank) {
        const bTxt = it.buchungstext || '';
        if (/mercedes-benz\s*bank/i.test(bTxt)) {
          pushIssue(it, {
            type: 'UNKNOWN_ACCOUNT',
            categoryTab: 'DECISION',
            severity: 'CRITICAL',
            title: `Mercedes-Benz Bank Vertrag (${amt.toFixed(2)} €)`,
            question: `Mercedes-Benz Bank Zahlung (${amt.toFixed(2)} €): Handelt es sich um Leasing, Finanzierung oder Privat?`,
            details: `Ausgang ${amt.toFixed(2)} € • Vertrag bitte zuordnen`,
            options: [
              { gegenkonto: '4570', buCode: '9', label: '4570 Kfz-Leasing (geschäftlich)' },
              { gegenkonto: '1705', buCode: '', label: '1705 Darlehen / Finanzierung Tilgung' },
              ...(isGmbh
                ? [{ gegenkonto: '0730', buCode: '', label: '0730 Verrechnungskonto Gesellschafter (Privatfahrzeug)' }]
                : [{ gegenkonto: '1800', buCode: '', label: '1800 Privatentnahme (Privatfahrzeug)' }]),
            ],
            suggest_upload: 'Bitte Mercedes-Benz Bank Leasing-/Finanzierungsvertrag hochladen.',
          });
          flagged = true;
        } else if (/kfz-versicher|kfz-steuer/i.test(bTxt)) {
          const plateM = bTxt.match(/\b((?:OBB|MIL)[-\s]*[A-Z]{1,2}\s*\d{2,4})\b/i);
          const plate = plateM ? plateM[1].toUpperCase() : bTxt.slice(0, 30);
          pushIssue(it, {
            type: 'UNKNOWN_ACCOUNT',
            categoryTab: 'DECISION',
            severity: 'CRITICAL',
            title: `Fahrzeug geschäftlich oder privat? (${plate})`,
            question: `Ist das Fahrzeug ${plate} ein Geschäftsfahrzeug oder Privatfahrzeug?`,
            details: `${bTxt} • ${amt.toFixed(2)} €`,
            options: [
              { gegenkonto: it.gegenkonto || '4520', buCode: '', label: `${it.gegenkonto || '4520'} Geschäftsfahrzeug bestätigen` },
              ...(isGmbh
                ? [{ gegenkonto: '0730', buCode: '', label: '0730 Verrechnungskonto Gesellschafter (Privatfahrzeug)' }]
                : [{ gegenkonto: '1800', buCode: '', label: '1800 Privatentnahme (Privatfahrzeug)' }]),
            ],
          });
          flagged = true;
        } else if (/\b(lidl|aldi|rewe)\b/i.test(bTxt) && sh === 'H') {
          pushIssue(it, {
            type: 'UNKNOWN_ACCOUNT',
            categoryTab: 'DECISION',
            severity: 'WARNING',
            title: `Supermarkt-Einkauf geschäftlich oder privat? (${amt.toFixed(2)} €)`,
            question: `Ist dieser Einkauf (${bTxt.slice(0, 40)}) Wareneingang für das Restaurant oder Privatentnahme?`,
            details: `Ausgang ${amt.toFixed(2)} € • aktuell ${it.gegenkonto}`,
            options: [
              { gegenkonto: it.gegenkonto || '3300', buCode: it.buCode || '8', label: `${it.gegenkonto || '3300'} Wareneingang Restaurant bestätigen` },
              ...(isGmbh
                ? [{ gegenkonto: '0730', buCode: '', label: '0730 Verrechnungskonto Gesellschafter (private Einkäufe)' }]
                : [{ gegenkonto: '1800', buCode: '', label: '1800 Privatentnahme (private Einkäufe)' }]),
            ],
          });
          flagged = true;
        }
      }

      // 5d) Double-read mismatch, handwritten price correction, or unconfirmed amount -> CRITICAL Question (never auto-book silently)
      const mbAny: any = it.matchedBeleg;
      // Item already has another question (e.g. unreadable date) -> that question covers this receipt; no 2nd record-level question
      if (flagged && mbAny?.id && (mbAny.doubleReadMismatch || mbAny.handwrittenCorrection)) {
        doubleReadAskedRecordIds.add(String(mbAny.id));
      }
      if (!flagged && mbAny && (mbAny.doubleReadMismatch || mbAny.handwrittenCorrection)) {
        if (mbAny.id) doubleReadAskedRecordIds.add(String(mbAny.id));
        pushIssue(it, {
          type: 'LARGE_CASH',
          categoryTab: 'DECISION',
          severity: 'CRITICAL',
          requiresAmountInput: true,
          cropImageBase64: mbAny.cropImageBase64,
          title: mbAny.handwrittenCorrection
            ? `Handschriftliche Korrektur am Preis: ${mbAny.partner || it.buchungstext}`
            : `Doppelprüfung Abweichung (Betrag/Datum/VIN): ${mbAny.partner || it.buchungstext}`,
          question: mbAny.handwrittenCorrection
            ? `Handschriftliche Änderung/Durchstreichung erkannt (${mbAny.source_file}, S. ${(mbAny.pages || []).join(', ') || 1}). Bitte Betrag & Konto prüfen:`
            : `Vollseite und Ausschnitt weichen bei Betrag, Datum oder VIN ab (${mbAny.source_file}, S. ${(mbAny.pages || []).join(', ') || 1}). Bitte bestätigen:`,
          details: `${mbAny.partner || it.buchungstext} • ${amt.toFixed(2)} € • ${mbAny.source_file}`,
          options: [
            { gegenkonto: it.gegenkonto || '4900', buCode: it.buCode || '', label: `${it.gegenkonto || '4900'} (${amt.toFixed(2)} €) bestätigen`, action: 'ACCEPT' },
            ...(isGmbh
              ? [{ gegenkonto: '0730', buCode: '', label: '0730 Verrechnungskonto Gesellschafter' }]
              : [{ gegenkonto: '1800', buCode: '', label: '1800 Privatentnahme / korrigieren' }]),
            { gegenkonto: it.gegenkonto || '4900', buCode: '', label: 'Aus Export entfernen', action: 'EXCLUDE' },
          ],
        });
        flagged = true;
      } else if (!flagged && mbAny && mbAny.amountConfirmed === false && it.konto !== '1200') {
        pushIssue(it, {
          type: 'LARGE_CASH',
          categoryTab: 'DECISION',
          severity: 'CRITICAL',
          requiresAmountInput: true,
          cropImageBase64: mbAny.cropImageBase64,
          title: `Unbestätigter Betrag (${amt.toFixed(2)} €): ${mbAny.partner || it.buchungstext}`,
          question: `Der extrahierte Betrag (${amt.toFixed(2)} €) stimmt weder mit einer Bankzeile (±0,80 €) noch mit einer Vertragssumme überein. Bitte prüfen und bestätigen:`,
          details: `${mbAny.partner || it.buchungstext} • ${amt.toFixed(2)} € • ${mbAny.source_file}`,
          options: [
            { gegenkonto: it.gegenkonto || '4900', buCode: it.buCode || '', label: `${it.gegenkonto || '4900'} (${amt.toFixed(2)} €) bestätigen`, action: 'ACCEPT' },
            ...(isGmbh
              ? [{ gegenkonto: '0730', buCode: '', label: '0730 Verrechnungskonto Gesellschafter' }]
              : [{ gegenkonto: '1800', buCode: '', label: '1800 Privatentnahme / korrigieren' }]),
            { gegenkonto: it.gegenkonto || '4900', buCode: '', label: 'Aus Export entfernen', action: 'EXCLUDE' },
          ],
        });
        flagged = true;
      }

      // 6) Placeholder / empty booking text
      if (!flagged && /(brief description|lorem ipsum|placeholder|beispieltext|\bn\/a\b|^\s*unknown\s*$|^\s*$)/i.test(it.buchungstext || '')) {
        pushIssue(it, {
          type: 'PLACEHOLDER_TEXT',
          categoryTab: 'DECISION',
          severity: 'WARNING',
          title: 'Platzhalter-Buchungstext',
          question: 'Booking text looks like a placeholder. Keep this booking?',
          details: `"${(it.buchungstext || '').slice(0, 60)}" • ${amt.toFixed(2)} €`,
          options: [
            { gegenkonto: it.gegenkonto, buCode: it.buCode || '', label: 'Buchung behalten', action: 'ACCEPT' },
            { gegenkonto: it.gegenkonto, buCode: it.buCode || '', label: 'Aus Export entfernen', action: 'EXCLUDE' },
          ],
        });
      }
      void key;
    }

    // Emit 1 grouped VIN_NOT_FOUND issue per car / customer ("1 Car = 1 Question")
    for (const [, group] of vinGroups.entries()) {
      const first = group[0];
      const keys = group.map((g) => ctx.lineKeys.get(g) || '').filter(Boolean);
      const firstKey = keys[0] || '';
      const totalAmt = round2(group.reduce((s, g) => s + (Number(g.amount) || 0), 0));
      const matchedBeleg = group.map((g) => g.matchedBeleg).find(Boolean);
      const vin =
        group
          .map((g) => extractVinFromText(`${g.buchungstext || ''} ${g.belegfeld1 || ''}`))
          .find(Boolean) ||
        matchedBeleg?.vin ||
        undefined;
      const firstRes = ctx.resolvedKeys.get(firstKey);
      const allResolved = keys.length > 0 && keys.every((k) => ctx.resolvedKeys.has(k));
      const adv = advice[firstKey];
      const aiFromLine =
        first.ai_category || first.ai_confidence !== undefined
          ? {
            category: first.ai_category,
            confidence: first.ai_confidence,
            reason: first.ai_reason,
            suggested_gegenkonto: first.ai_suggested_gegenkonto,
            suggested_bu: first.ai_suggested_bu,
          }
          : undefined;
      const ai = adv
        ? {
          confidence: adv.confidence,
          reason: adv.reason,
          suggested_gegenkonto: adv.suggested_gegenkonto,
          suggested_bu: adv.suggested_bu,
          category: aiFromLine?.category,
        }
        : aiFromLine;
      const baseOptions = [
        { gegenkonto: '8193', buCode: '', label: '8193 §25a Differenzbesteuerung (Ankauf von Privat)' },
        { gegenkonto: '8400', buCode: '', label: '8400 Regelbesteuerung 19% (Ankauf mit MwSt-Rechnung)' },
        { gegenkonto: '8125', buCode: '', label: '8125 EU-Lieferung steuerfrei (Käufer mit USt-IdNr.)' },
      ];
      const options = baseOptions.map((o) => ({
        ...o,
        recommended: !!ai?.suggested_gegenkonto && ai.suggested_gegenkonto === o.gegenkonto,
      }));
      const bookingView = view(first, firstKey);
      bookingView.amount = totalAmt;
      if (group.length > 1) {
        bookingView.text = `[${group.length} Teilzahlungen] ${first.buchungstext || ''}`;
      }
      issues.push({
        id: `VIN_NOT_FOUND:${firstKey}`,
        lineKey: firstKey,
        relatedLineKeys: keys.length > 1 ? keys : undefined,
        relatedBookings: group.length > 1 ? group.map((g, idx) => view(g, keys[idx] || '')) : undefined,
        categoryTab: 'DECISION',
        type: 'VIN_NOT_FOUND',
        severity: 'CRITICAL',
        title:
          group.length > 1
            ? `Fahrzeugverkauf (${group.length} Teilzahlungen): Steuerart prüfen`
            : 'Fahrzeugverkauf: Ankauf (VIN) nicht gefunden',
        question: vin
          ? `VIN ${vin} has no purchase record. How was this car bought — §25a (private seller) or with VAT invoice?`
          : 'Car sale without VIN / purchase record. Was the car bought §25a (private) or with a VAT invoice?',
        details:
          group.length > 1
            ? `${group.length} Teilzahlungen, Summe ${totalAmt.toFixed(2)} € • aktuell Gegenkonto ${first.gegenkonto} (nur Vorschlag, nicht final)`
            : `Verkauf ${totalAmt.toFixed(2)} € • aktuell Gegenkonto ${first.gegenkonto} (nur Vorschlag, nicht final)`,
        booking: bookingView,
        matchedBeleg,
        options,
        ai,
        suggest_upload: 'Upload the purchase contract (Ankaufvertrag) of this car — the VIN will then resolve automatically.',
        resolved: allResolved,
        resolution: firstRes,
      });
    }

    // Excluded lines are shown as resolved items (audit trail)
    for (const ex of ctx.excludedLines) {
      issues.push({
        id: `EXCLUDED:${ex.lineKey}`,
        lineKey: ex.lineKey,
        type: 'INVALID_AMOUNT',
        severity: 'WARNING',
        title: 'Aus Export entfernt',
        question: 'Removed by user decision.',
        details: ex.resolution.note || '',
        booking: view(ex.item, ex.lineKey),
        options: [],
        resolved: true,
        resolution: ex.resolution,
      });
    }

    // Partial bank payments / unclear cash rest on sale contracts -> review question with editable amount
    if (ctx.partialPayments && ctx.partialPayments.length > 0) {
      const matByKeyLocal = new Map<string, MaterializedDecision>();
      for (const mat of ctx.materializedDecisions || []) {
        matByKeyLocal.set(mat.resolutionKey, mat);
      }
      for (const p of ctx.partialPayments) {
        const isSale = p.type === 'QA24_SALE';
        if (isSale && p.debitorKonto && !p.item) {
          const restKey = `REST_CASH:${p.beleg?.id || p.partner}`;
          const res = ctx.resolvedKeys.get(restKey);
          const matRest = matByKeyLocal.get(restKey);
          issues.push({
            id: restKey,
            lineKey: restKey,
            type: 'CASH_WITHOUT_WITHDRAWAL',
            categoryTab: 'DECISION',
            severity: 'CRITICAL',
            requiresAmountInput: true,
            title: `Restbetrag bar erhalten? ${p.partner} (${p.restAmount.toFixed(2)} €)`,
            question:
              p.bankAmount > 0
                ? `Kaufpreis ${p.docAmount.toFixed(2)} €, davon ${p.bankAmount.toFixed(2)} € bereits verrechnet/bezahlt. Wurde der Restbetrag (${p.restAmount.toFixed(2)} €) bar erhalten? (Betrag anpassbar; sonst offen auf Debitor ${p.debitorKonto} lassen.)`
                : `Kaufpreis ${p.docAmount.toFixed(2)} € ist auf Debitor ${p.debitorKonto} gebucht (kein "bar erhalten" / "quittiert" im Vertrag). Wurde der Betrag oder ein Teilbetrag bar erhalten?`,
            details: `${p.partner} • Kaufpreis ${p.docAmount.toFixed(2)} € • Verrechnet/Bank ${p.bankAmount.toFixed(2)} € • Offen ${p.restAmount.toFixed(2)} € • Debitor ${p.debitorKonto}${p.vin ? ' • VIN ' + p.vin : ''}`,
            booking: matRest
              ? view(matRest.item, restKey)
              : {
                lineKey: restKey,
                date: fmtDate(p.beleg?.belegdatum || '0101'),
                amount: p.restAmount,
                sh: 'S',
                konto: '1000',
                gegenkonto: p.debitorKonto,
                buCode: '',
                text: `${p.partner} - Restzahlung bar ${p.vin || ''}`.trim().slice(0, 60),
                belegfeld1: p.debitorKonto,
              },
            matchedBeleg: p.beleg,
            options: [
              {
                gegenkonto: p.debitorKonto,
                buCode: '',
                label: `Bar erhalten buchen (1000 an Debitor ${p.debitorKonto}, ${p.restAmount.toFixed(2)} €)`,
                action: 'SET_ACCOUNT',
                recommended: true,
              },
              {
                gegenkonto: p.debitorKonto,
                buCode: '',
                label: `Offen auf Debitor ${p.debitorKonto} lassen (Überweisung folgt / nicht bar erhalten)`,
                action: 'EXCLUDE',
              },
            ],
            resolved: !!res,
            resolution: res,
          });
          continue;
        }
        const itemKey = p.item ? ctx.lineKeys.get(p.item) : undefined;
        const key = itemKey || `PARTIAL:${p.beleg?.id || p.partner}:${p.restAmount.toFixed(2)}`;
        const res = ctx.resolvedKeys.get(key);
        issues.push({
          id: `PARTIAL:${key}`,
          lineKey: key,
          type: 'CASH_WITHOUT_WITHDRAWAL',
          categoryTab: 'MISSING_BELEG',
          severity: 'CRITICAL',
          requiresAmountInput: true,
          title: `Restbetrag ${isSale ? 'bar erhalten' : 'bar bezahlt'}? ${p.partner} (${p.restAmount.toFixed(2)} €)`,
          question: isSale
            ? `Rechnungssumme ist ${p.docAmount.toFixed(2)} €, davon gingen ${p.bankAmount.toFixed(2)} € über die Bank ein. Restbetrag (${p.restAmount.toFixed(2)} €) bar erhalten?`
            : `Vertragssumme ist ${p.docAmount.toFixed(2)} €, davon gingen ${p.bankAmount.toFixed(2)} € über die Bank. Restbetrag (${p.restAmount.toFixed(2)} €) bar bezahlt?`,
          details: `${p.partner} • Beleg ${p.docAmount.toFixed(2)} € • Bank ${p.bankAmount.toFixed(2)} € • Rest ${p.restAmount.toFixed(2)} €${p.vin ? ' • VIN ' + p.vin : ''}`,
          booking: p.item
            ? view(p.item, key)
            : {
              lineKey: key,
              date: fmtDate(p.beleg?.belegdatum || '0103'),
              amount: p.restAmount,
              sh: isSale ? 'S' : 'H',
              konto: '1000',
              gegenkonto: isSale ? p.debitorKonto || '8193' : '3200',
              buCode: '',
              text: `Restbetrag ${p.partner}`,
              belegfeld1: p.vin || p.beleg?.invoiceNo || '',
            },
          matchedBeleg: p.beleg,
          options: [
            { gegenkonto: isSale ? p.debitorKonto || '8193' : '3200', buCode: '', label: isSale ? `Bar erhalten in Kasse bestätigen (1000 / ${p.debitorKonto || '8193'})` : 'Bar bezahlt aus Kasse bestätigen (3200 / 1000)', action: 'ACCEPT' },
            { gegenkonto: isSale ? '1400' : '1600', buCode: '', label: isSale ? 'Offener Posten (Debitor 1400)' : 'Offener Posten (Kreditor 1600)' },
            { gegenkonto: '', buCode: '', label: 'Keine Kassenbuchung (aus Export entfernen)', action: 'EXCLUDE' },
          ],
          resolved: !!res,
          resolution: res,
        });
      }
    }

    // ───────── Control checks ─────────
    let bankNet = 0;
    let kasseNet = 0;
    let transitNet = 0;
    let bankRows = 0;
    let soHaInvalid = 0;
    let outOfMonth = 0;
    const kasseByDate: Array<{ d: string; delta: number }> = [];
    for (const it of items) {
      const amt = Number(it.amount) || 0;
      const sh = String(it.sh).toUpperCase();
      if (!['S', 'H'].includes(sh) || !it.konto || !it.gegenkonto || !(amt > 0)) soHaInvalid++;
      if (it.konto === '1200') {
        bankRows++;
        bankNet += sh === 'S' ? amt : -amt;
      } else if (it.konto === '1000') {
        kasseNet += sh === 'S' ? amt : -amt;
        kasseByDate.push({ d: (it.belegdatum || '').replace(/[^0-9]/g, '').slice(-4), delta: sh === 'S' ? amt : -amt });
      }
      if (it.gegenkonto === '1360') {
        if (it.konto === '1200' && sh === 'H') transitNet += amt;
        if (it.konto === '1000' && sh === 'S') transitNet -= amt;
        if (it.konto === '1200' && sh === 'S') transitNet -= amt;
        if (it.konto === '1000' && sh === 'H') transitNet += amt;
      }
      const mm = (it.belegdatum || '').replace(/[^0-9]/g, '').slice(-2);
      if (mm && Number(mm) !== ctx.month) outOfMonth++;
    }
    // Running daily cash balance computed chronologically per calendar day
    const initialKasse = typeof ctx.kasseOpeningBalance === 'number' ? ctx.kasseOpeningBalance : 0;
    const { running, minCash, minCashDate, firstNegDate } = computeDailyKasse(items, initialKasse);
    const materializedByKey = new Map<string, MaterializedDecision>();
    for (const mat of ctx.materializedDecisions || []) {
      materializedByKey.set(mat.resolutionKey, mat);
    }

    // Check if cash went negative on any day -> review question Privateinlage (0730)?
    if (minCash < -0.05) {
      const negDayFmt = minCashDate ? `${minCashDate.slice(0, 2)}.${minCashDate.slice(2)}.` : 'Monatsanfang';
      const firstDayFmt = firstNegDate ? `${firstNegDate.slice(0, 2)}.${firstNegDate.slice(2)}.` : negDayFmt;
      // negative OPENING balance (no cash day below zero yet): deposit on the 1st of THIS month
      const monthStart = `01${String(ctx.month).padStart(2, '0')}`;
      const key = `NEG_CASH:${minCashDate || monthStart}`;
      const res = ctx.resolvedKeys.get(key);
      issues.push({
        id: key,
        lineKey: key,
        type: 'CASH_WITHOUT_WITHDRAWAL',
        categoryTab: 'DECISION',
        severity: 'CRITICAL',
        title: `Kasse negativ am ${negDayFmt} (${minCash.toFixed(2)} €) – Privateinlage (0730)?`,
        question: `Kassenbestand ging am ${negDayFmt} ins Minus (${minCash.toFixed(2)} €), da vor den Bankabhebungen bereits Barkäufe getätigt wurden. Privateinlage auf Konto 0730 buchen (ab ${firstDayFmt}, damit Kasse an keinem Tag negativ ist)?`,
        details: `Tiefststand: ${minCash.toFixed(2)} € am ${negDayFmt} • Buchungstag Privateinlage: ${firstDayFmt} • Anfangsbestand: ${initialKasse.toFixed(2)} €`,
        booking: {
          lineKey: key,
          date: fmtDate(firstNegDate || minCashDate || monthStart),
          amount: Math.abs(minCash),
          sh: 'S',
          konto: '1000',
          gegenkonto: '0730',
          buCode: '',
          text: `Privateinlage Gesellschafter (${negDayFmt})`,
          belegfeld1: '',
        },
        options: [
          { gegenkonto: '0730', buCode: '', label: 'Privateinlage buchen (1000 / 0730)' },
          { gegenkonto: '1890', buCode: '', label: 'Privateinlage buchen (1000 / 1890)' },
          { gegenkonto: '', buCode: '', label: 'Ohne Privateinlage fortfahren', action: 'EXCLUDE' },
        ],
        resolved: !!res,
        resolution: res,
      });
    } else {
      const matNeg = (ctx.materializedDecisions || []).find((m) => m.kind === 'NEG_CASH');
      if (matNeg) {
        const minBefore = matNeg.meta?.minCashBefore ?? -matNeg.item.amount;
        const minDayFmt = fmtDate(matNeg.meta?.minCashDate || matNeg.item.belegdatum) || '01.03.';
        issues.push({
          id: matNeg.resolutionKey,
          lineKey: matNeg.resolutionKey,
          type: 'CASH_WITHOUT_WITHDRAWAL',
          categoryTab: 'DECISION',
          severity: 'CRITICAL',
          title: `Privateinlage bestätigt (Kasse gedeckt, vorher ${minBefore.toFixed(2)} € am ${minDayFmt})`,
          question: `Privateinlage (${matNeg.item.amount.toFixed(2)} €) wird auf ${matNeg.item.konto} / ${matNeg.item.gegenkonto} am ${fmtDate(matNeg.item.belegdatum)} exportiert.`,
          details: `Gebucht am ${fmtDate(matNeg.item.belegdatum)} • Gegenkonto ${matNeg.item.gegenkonto}`,
          booking: view(matNeg.item, matNeg.resolutionKey),
          options: [
            { gegenkonto: '0730', buCode: '', label: 'Privateinlage buchen (1000 / 0730)' },
            { gegenkonto: '1890', buCode: '', label: 'Privateinlage buchen (1000 / 1890)' },
          ],
          resolved: true,
          resolution: matNeg.resolution,
        });
      }
    }

    const checks: ControlCheck[] = [];
    const kasseOnly = Boolean((ctx as any).isKasseOnlyMonth);
    checks.push({
      id: 'BANK_STATEMENT',
      label: 'Kontoauszug (1200) vorhanden',
      status: ctx.hasBankStatement || kasseOnly ? 'PASS' : 'FAIL',
      critical: !kasseOnly,
      value: ctx.hasBankStatement
        ? `${bankRows} Bankbuchungen`
        : kasseOnly
          ? 'Nur Kassenbuch (1000)'
          : 'fehlt',
      expected: kasseOnly ? 'Kassenbuch-Export aktiv' : 'Kontoauszug des Monats hochgeladen',
      hint: ctx.hasBankStatement || kasseOnly ? undefined : 'Upload the bank statement (Kontoauszug) of this month first.',
    });
    if (ctx.hasBankStatement) {
      if (ctx.openingBalance !== undefined && ctx.closingBalance !== undefined) {
        const expected = round2(ctx.closingBalance - ctx.openingBalance);
        const ok = Math.abs(expected - round2(bankNet)) < 0.05;
        checks.push({
          id: 'BANK_BALANCE',
          label: 'Bank 1200 = Kontoauszug (alter → neuer Kontostand)',
          status: ok ? 'PASS' : 'FAIL',
          critical: true,
          value: `${round2(bankNet).toFixed(2)} €`,
          expected: `${expected.toFixed(2)} € (${ctx.openingBalance.toFixed(2)} → ${ctx.closingBalance.toFixed(2)})`,
          hint: ok ? undefined : 'A bank line is missing or duplicated. Re-upload the complete bank statement.',
        });
      } else {
        checks.push({
          id: 'BANK_BALANCE',
          label: 'Bank 1200 = Kontoauszug (alter → neuer Kontostand)',
          status: 'WARN',
          critical: false,
          value: `${round2(bankNet).toFixed(2)} €`,
          expected: 'Kontostand nicht lesbar',
          hint: 'Opening/closing balance could not be read from the statement — please verify manually.',
        });
      }
    }
    // Bank continuity: this month's opening balance must equal last month's closing balance
    // (a gap means a statement page or a whole month is missing). Warning only — never blocks the export.
    if (ctx.hasBankStatement && ctx.openingBalance !== undefined && ctx.priorMonthClosingBalance !== undefined) {
      const prevClose = round2(ctx.priorMonthClosingBalance);
      const thisOpen = round2(ctx.openingBalance);
      const contOk = Math.abs(thisOpen - prevClose) < 0.05;
      checks.push({
        id: 'BANK_CONTINUITY',
        label: 'Bank-Anfangssaldo = Endsaldo Vormonat',
        status: contOk ? 'PASS' : 'WARN',
        critical: false,
        value: `${thisOpen.toFixed(2)} €`,
        expected: `${prevClose.toFixed(2)} € (Endsaldo Vormonat)`,
        hint: contOk
          ? undefined
          : `Bank-Anfangssaldo ≠ Vormonat Endsaldo (Differenz ${round2(thisOpen - prevClose).toFixed(2)} €). Fehlt ein Kontoauszug oder eine Seite zwischen den Monaten?`,
      });
    }
    checks.push({
      id: 'TRANSIT_1360',
      label: 'Geldtransit 1360 = 0',
      // Cash-only month: 1360 can only balance once the bank statement is there → warning, not a green tick.
      status: Math.abs(transitNet) < 0.05 ? 'PASS' : kasseOnly ? 'WARN' : 'FAIL',
      critical: !kasseOnly,
      value: kasseOnly && Math.abs(transitNet) >= 0.05
        ? `${round2(transitNet).toFixed(2)} € (Kasse ↔ Bank)`
        : `${round2(transitNet).toFixed(2)} €`,
      expected: kasseOnly ? 'Kasse ↔ Bank 1360 gebucht' : '0,00 €',
      hint:
        Math.abs(transitNet) < 0.05
          ? undefined
          : kasseOnly
            ? 'Kasse ↔ Bank (1360) not balanced yet – upload the bank statement of this month so the bank side can be matched.'
            : 'Every bank withdrawal needs exactly one cash deposit (and vice versa).',
    });
    checks.push({
      id: 'KASSE_PLAUSIBLE',
      label: 'Kassenbestand nie negativ',
      status: minCash > -0.05 ? 'PASS' : 'WARN',
      critical: false,
      value: `Start ${round2(initialKasse).toFixed(2)} € • min ${round2(minCash).toFixed(2)} € • Saldo ${round2(running).toFixed(2)} €`,
      expected: '≥ 0,00 € (inkl. Anfangsbestand)',
      hint: minCash > -0.05 ? undefined : 'Cash went negative — check opening cash balance or missing deposits.',
    });

    // Check unused Belege (PART A + direction-aware per-document booking verification)
    const unusedBelege: any[] = [];
    if (ctx.allClientRecords && ctx.allClientRecords.length > 0) {
      const recordById = new Map<string, any>();
      for (const r of ctx.allClientRecords) {
        if (r.id) recordById.set(r.id, r);
      }
      const isSaleBooking = (it: BookingItem) =>
        ((it.konto === '1200' || it.konto === '1000') && String(it.sh).toUpperCase() === 'S' && it.gegenkonto !== '1360' && it.gegenkonto !== '0730') ||
        it.konto === '1400' ||
        skr03AccountRules.isDebitor(it.konto || '') ||
        /^8\d{3}$/.test(it.gegenkonto || '');
      const isExpenseOrPurchaseBooking = (it: BookingItem) =>
        ((it.konto === '1200' || it.konto === '1000') && String(it.sh).toUpperCase() === 'H' && it.gegenkonto !== '1360') ||
        it.konto === '3200' ||
        it.gegenkonto === '3200' ||
        it.gegenkonto === '1600' ||
        skr03AccountRules.isKreditor(it.gegenkonto || '');

      const bookedSaleVins = new Set<string>();
      const bookedPurchaseVins = new Set<string>();
      const bookedSaleInvs = new Set<string>();
      const bookedPurchaseInvs = new Set<string>();
      const bookedBelegIds = new Set<string>();

      for (const it of items) {
        const saleDir = isSaleBooking(it);
        const expDir = isExpenseOrPurchaseBooking(it);
        if (it.belegfeld1) {
          const bf = it.belegfeld1.toLowerCase();
          if (saleDir) bookedSaleInvs.add(bf);
          if (expDir) bookedPurchaseInvs.add(bf);
        }
        const v = extractVinFromText(`${it.buchungstext || ''} ${it.belegfeld1 || ''}`);
        if (v) {
          if (saleDir) bookedSaleVins.add(v);
          if (expDir) bookedPurchaseVins.add(v);
        }
        if (it.matchedBeleg?.id) {
          const targetRec = recordById.get(it.matchedBeleg.id);
          const recExpectsSale = targetRec ? targetRec.type === 'QA24_SALE' : saleDir;
          const dirMatches = recExpectsSale ? saleDir : expDir;
          if (dirMatches) {
            bookedBelegIds.add(it.matchedBeleg.id);
          }
        }
      }
      for (const p of ctx.partialPayments || []) {
        if (p.beleg?.id) bookedBelegIds.add(p.beleg.id);
      }
      for (const r of ctx.allClientRecords) {
        if (r.month !== ctx.month || r.year !== ctx.year) continue;
        if (r.type === 'OTHER' || r.type === 'FINANZBERICHT' || r.type === 'PLATFORM_STATEMENT') continue;
        if (r.handwrittenCorrection || r.doubleReadMismatch) {
          const hwKey = `HW_CORRECTION:${r.id}`;
          const isVehicleDoc = r.type === 'QA24_PURCHASE' || r.type === 'QA24_SALE' || r.type === 'CONTRACT';
          const isSaleDoc = r.type === 'QA24_SALE';
          const defaultGegenkonto = isVehicleDoc ? (isSaleDoc ? '8193' : r.skr03Account || '3200') : r.skr03Account || '4900';
          const labelPartner = r.partner || (r.vin ? `Fahrzeug ${r.vin}` : `Seite ${(r.pages || []).join('-') || 1}`);

          const matHw = materializedByKey.get(hwKey);
          if (!matHw && doubleReadAskedRecordIds.has(String(r.id))) {
            // Same receipt already has the booking-level question -> no duplicate question
            continue;
          }
          if (matHw) {
            issues.push({
              id: matHw.resolutionKey,
              lineKey: matHw.resolutionKey,
              type: 'LARGE_CASH',
              categoryTab: 'DECISION',
              severity: 'CRITICAL',
              cropImageBase64: r.cropImageBase64,
              requiresAmountInput: true,
              title: r.handwrittenCorrection
                ? `Handschriftliche Korrektur am Preis: ${labelPartner}`
                : `Doppelprüfung Abweichung (Betrag/Datum/VIN): ${labelPartner}`,
              question: `Bestätigter Betrag: ${matHw.item.amount.toFixed(2)} € wird gebucht.`,
              details: `${labelPartner} • ${matHw.item.amount.toFixed(2)} € • Datei: ${r.source_file}`,
              booking: view(matHw.item, matHw.resolutionKey),
              matchedBeleg: matHw.item.matchedBeleg,
              options: [
                { gegenkonto: matHw.item.gegenkonto, buCode: matHw.item.buCode || '', label: `${matHw.item.gegenkonto} (${matHw.item.amount.toFixed(2)} €) bestätigt`, action: 'ACCEPT' },
                { gegenkonto: matHw.item.gegenkonto, buCode: '', label: 'Aus Export entfernen', action: 'EXCLUDE' },
              ],
              resolved: true,
              resolution: matHw.resolution,
            });
            continue;
          }

          issues.push({
            id: hwKey,
            lineKey: hwKey,
            type: 'LARGE_CASH',
            categoryTab: 'DECISION',
            severity: 'CRITICAL',
            cropImageBase64: r.cropImageBase64,
            requiresAmountInput: true,
            title: r.handwrittenCorrection
              ? `Handschriftliche Korrektur am Preis: ${labelPartner}`
              : `Doppelprüfung Abweichung (Betrag/Datum/VIN): ${labelPartner}`,
            question: r.handwrittenCorrection
              ? `Handschriftliche Änderung/Durchstreichung erkannt (${r.source_file}, S. ${(r.pages || []).join(', ') || 1}). Bitte Betrag & Konto prüfen:`
              : `Vollseite und Ausschnitt weichen bei Betrag, Datum oder VIN ab (${r.source_file}, S. ${(r.pages || []).join(', ') || 1}). Bitte bestätigen:`,
            details: `${labelPartner} • ${r.amount.toFixed(2)} € • Datei: ${r.source_file}`,
            booking: {
              lineKey: hwKey,
              date: fmtDate(r.belegdatum || '0103'),
              amount: r.amount,
              sh: isSaleDoc ? 'S' : 'H',
              konto: '1000',
              gegenkonto: defaultGegenkonto,
              buCode: r.buCode || '',
              text: `${labelPartner}`,
              belegfeld1: r.vin || r.invoiceNo || '',
            },
            matchedBeleg: {
              id: r.id,
              source_file: r.source_file,
              pages: r.pages || [1],
              partner: r.partner,
              invoiceNo: r.invoiceNo,
              vin: r.vin,
              amount: r.amount,
              taxClause: r.taxClause,
              snippet: r.matchedLineSnippet,
              cropImageBase64: r.cropImageBase64,
              document_id: r.document_id,
            },
            options: [
              { gegenkonto: defaultGegenkonto, buCode: r.buCode || '', label: `${defaultGegenkonto} (${r.amount.toFixed(2)} €) bestätigen`, action: 'ACCEPT' },
              ...(isGmbh
                ? [{ gegenkonto: '0730', buCode: '', label: '0730 Verrechnungskonto Gesellschafter' }]
                : [{ gegenkonto: '1800', buCode: '', label: '1800 Privatentnahme / korrigieren' }]),
              { gegenkonto: defaultGegenkonto, buCode: '', label: 'Aus Export entfernen', action: 'EXCLUDE' },
            ],
            resolved: false,
          });
          continue;
        }

        const matOpenInv = materializedByKey.get(`OPEN_INVOICE:${r.id}`);
        if (matOpenInv) {
          issues.push({
            id: matOpenInv.resolutionKey,
            lineKey: matOpenInv.resolutionKey,
            type: 'UNKNOWN_ACCOUNT',
            categoryTab: 'DECISION',
            severity: 'CRITICAL',
            title: `Offene Rechnung (Zahlung per Überweisung): ${r.partner} (${r.amount.toFixed(2)} €)`,
            question: `Offene Rechnung (Kreditor) buchen? Rechnung über ${r.amount.toFixed(2)} € (${r.source_file}, S. ${(r.pages || []).join('-') || 1}) wird als offener Posten exportiert.`,
            details: `${r.partner} • ${r.amount.toFixed(2)} €${r.vin ? ' • VIN ' + r.vin : ''} • Datei: ${r.source_file} (S. ${(r.pages || []).join(', ') || 1})`,
            booking: view(matOpenInv.item, matOpenInv.resolutionKey),
            matchedBeleg: matOpenInv.item.matchedBeleg,
            options: [
              { gegenkonto: '1600', buCode: '', label: `Offene Rechnung (Kreditor 1600 / ${r.skr03Account || '3200'}) buchen` },
              { gegenkonto: '', buCode: '', label: 'Erst bei Bankzahlung im Folgemonat buchen (nicht relevant für diesen Monat)', action: 'EXCLUDE' },
            ],
            resolved: true,
            resolution: matOpenInv.resolution,
          });
          continue;
        }

        const matUnused = materializedByKey.get(`UNUSED_BELEG:${r.id}`);
        if (matUnused) {
          issues.push({
            id: matUnused.resolutionKey,
            lineKey: matUnused.resolutionKey,
            type: 'UNKNOWN_ACCOUNT',
            categoryTab: 'MISSING_BELEG',
            severity: 'CRITICAL',
            title: `Gebuchter Kassenbeleg: ${r.partner} (${r.amount.toFixed(2)} €)`,
            question: `Hochgeladener Beleg (${r.source_file}, Seite ${(r.pages || []).join(', ') || 1}) wird im Export gebucht.`,
            details: `${r.partner} • ${r.amount.toFixed(2)} € • Datei: ${r.source_file} (S. ${(r.pages || []).join(', ') || 1})`,
            booking: view(matUnused.item, matUnused.resolutionKey),
            matchedBeleg: matUnused.item.matchedBeleg,
            options: [
              { gegenkonto: r.skr03Account || '3200', buCode: '', label: `In Kasse buchen (${r.skr03Account || '3200'})` },
              { gegenkonto: '', buCode: '', label: 'Als nicht relevant markieren', action: 'EXCLUDE' },
            ],
            resolved: true,
            resolution: matUnused.resolution,
          });
          continue;
        }

        const expectsSale = r.type === 'QA24_SALE';
        const expectedSh = expectsSale ? 'S' : 'H';
        const dirVins = expectsSale ? bookedSaleVins : bookedPurchaseVins;
        const dirInvs = expectsSale ? bookedSaleInvs : bookedPurchaseInvs;

        const isBooked =
          r.amount > 0 &&
          (bookedBelegIds.has(r.id) ||
            (r.vin && (dirVins.has(r.vin) || [...dirVins].some((bv) => areVinsFuzzyEqual(r.vin, bv, 2)))) ||
            (r.invoiceNo && dirInvs.has(r.invoiceNo.toLowerCase())) ||
            items.some(
              (it) =>
                it.konto === '1000' &&
                String(it.sh).toUpperCase() === expectedSh &&
                (!it.matchedBeleg || it.matchedBeleg.id === r.id) &&
                Math.abs(Number(it.amount) - r.amount) < 0.05
            ) ||
            ((r.type === 'RECEIPT' || r.type === 'SUPPLIER_INVOICE') &&
              items.some((it) => {
                if (it.konto !== '1200' || String(it.sh).toUpperCase() !== 'H') return false;
                const itAmt = Number(it.amount) || 0;
                // same gross amount, or OCR read the net total of an invoice the bank paid gross (net * 1.19)
                if (Math.abs(itAmt - r.amount) > 0.05 && Math.abs(itAmt - Math.round(r.amount * 119) / 100) > 0.05) return false;
                const norm = (t: string) => t.toLowerCase().replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u').replace(/ß/g, 'ss');
                const bCompact = norm(`${it.buchungstext || ''} ${it.belegfeld1 || ''}`).replace(/[^a-z0-9]/g, '');
                const inv = norm(r.invoiceNo || '').replace(/[^a-z0-9]/g, '');
                if (inv.length >= 5 && bCompact.includes(inv)) return true;
                const rWords = norm(`${r.partner || ''}`).split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && w !== 'gmbh');
                if (rWords.some((w) => bCompact.includes(w.length >= 5 ? w.slice(0, 5) : w))) return true;
                // short company names (e.g. "FSP GmbH") only as a whole word
                const bNorm = norm(`${it.buchungstext || ''} ${it.belegfeld1 || ''}`);
                const shortWords = norm(`${r.partner || ''}`)
                  .split(/[^a-z0-9]+/)
                  .filter((w) => w.length === 3 && /[a-z]/.test(w) && !/^(und|der|die|das|von|fur|mbh|gbr)$/.test(w));
                return shortWords.some((w) => new RegExp(`(^|[^a-z0-9])${w}([^a-z0-9]|$)`).test(bNorm));
              })));

        if (isBooked) continue;
        if (r.type === 'FINANZBERICHT' || r.type === 'PLATFORM_STATEMENT') continue;

        const isUeberweisung =
          r.paidBy === 'überweisung' ||
          /per\s*.{0,2}berweisung|zahlung\s*per\s*.{0,2}berweisung|zahlungsvereinbarung|zahlungsbedingungen\s*:\s*ohne\s*abzug/i.test(r.rawText);

        if (isUeberweisung) {
          const openInvKey = `OPEN_INVOICE:${r.id}`;
          const res = ctx.resolvedKeys.get(openInvKey);
          if (!res) {
            unusedBelege.push(r);
          }
          const isSale = r.type === 'QA24_SALE';
          issues.push({
            id: openInvKey,
            lineKey: openInvKey,
            type: 'UNKNOWN_ACCOUNT',
            categoryTab: 'DECISION',
            severity: 'CRITICAL',
            title: `Offene Rechnung (Zahlung per Überweisung): ${r.partner} (${r.amount.toFixed(2)} €)`,
            question: `Offene Rechnung (Kreditor) buchen? Rechnung über ${r.amount.toFixed(2)} € (${r.source_file}, S. ${(r.pages || []).join('-') || 1}) hat "Zahlung per Überweisung" und wurde in diesem Monat nicht über die Bank bezahlt (niemals Kasse).`,
            details: `${r.partner} • ${r.amount.toFixed(2)} €${r.vin ? ' • VIN ' + r.vin : ''} • Datei: ${r.source_file} (S. ${(r.pages || []).join(', ') || 1})`,
            booking: {
              lineKey: openInvKey,
              date: fmtDate(r.belegdatum || '2803'),
              amount: r.amount,
              sh: 'S',
              konto: isSale ? '1400' : r.skr03Account || '3200',
              gegenkonto: isSale ? r.skr03Account || '8193' : '1600',
              buCode: '',
              text: `${r.partner} - Offene Rechnung`,
              belegfeld1: r.vin || r.invoiceNo || '',
            },
            matchedBeleg: {
              id: r.id,
              source_file: r.source_file,
              pages: r.pages || [1],
              partner: r.partner,
              invoiceNo: r.invoiceNo,
              vin: r.vin,
              amount: r.amount,
              taxClause: r.taxClause,
              snippet: r.matchedLineSnippet,
              document_id: r.document_id,
            },
            options: [
              { gegenkonto: '1600', buCode: '', label: `Offene Rechnung (Kreditor 1600 / ${r.skr03Account || '3200'}) buchen` },
              { gegenkonto: '', buCode: '', label: 'Erst bei Bankzahlung im Folgemonat buchen (nicht relevant für diesen Monat)', action: 'EXCLUDE' },
            ],
            resolved: !!res,
            resolution: res,
          });
          continue;
        }

        const unusedKey = `UNUSED_BELEG:${r.id}`;
        if (!ctx.resolvedKeys.has(unusedKey)) {
          // the client's own (non-vehicle) sales invoice: Erlöse account, never the vehicle 3200 / 8193 choice
          const ownSale = Boolean((r as any).ownServiceSale);
          const serviceClient = isServiceClient(ctx.clientId);
          const isVehicleDoc = !ownSale && (r.type === 'QA24_PURCHASE' || r.type === 'QA24_SALE' || r.type === 'CONTRACT');
          const isSaleDoc = r.type === 'QA24_SALE';
          const defaultGegenkonto = ownSale
            ? r.skr03Account || '8400'
            : isVehicleDoc
              ? (isSaleDoc ? '8193' : r.skr03Account || '3200')
              : r.skr03Account || '4900';
          const notPaidYet = {
            gegenkonto: '',
            buCode: '',
            label: ownSale
              ? 'Noch nicht bezahlt – wird bei Zahlungseingang gebucht'
              : 'Noch nicht bezahlt – wird mit der Bankzahlung gebucht',
            action: 'EXCLUDE' as const,
          };
          const labelPartner = r.partner || (r.vin ? `Fahrzeug ${r.vin}` : `Seite ${(r.pages || []).join('-') || 1}`);
          unusedBelege.push(r);
          issues.push({
            id: unusedKey,
            lineKey: unusedKey,
            type: 'UNKNOWN_ACCOUNT',
            categoryTab: 'MISSING_BELEG',
            severity: 'CRITICAL',
            requiresDateInput: true,
            title: `Ungebuchter Beleg: ${labelPartner} (${r.amount.toFixed(2)} €)`,
            question: isVehicleDoc
              ? `Hochgeladener Beleg (${r.source_file}, Seite ${(r.pages || []).join(', ') || 1}) wurde noch nicht gebucht. Bitte Betrag (EUR), Datum und Richtung (Ankauf 3200/1000 oder Verkauf 1000/8193) prüfen/eingeben:`
              : `Hochgeladener Ausgabenbeleg (${r.source_file}, Seite ${(r.pages || []).join(', ') || 1}) wurde noch nicht gebucht. Bitte Betrag (EUR), Datum und Aufwandskonto wählen:`,
            details: `${labelPartner} • ${r.amount.toFixed(2)} € • Datei: ${r.source_file} (S. ${(r.pages || []).join(', ') || 1})`,
            booking: {
              lineKey: unusedKey,
              date: fmtDate(r.belegdatum || '0103'),
              amount: r.amount,
              sh: isSaleDoc ? 'S' : 'H',
              konto: '1000',
              gegenkonto: defaultGegenkonto,
              buCode: r.buCode || '',
              text: `${labelPartner}`,
              belegfeld1: r.vin || r.invoiceNo || '',
            },
            matchedBeleg: {
              id: r.id,
              source_file: r.source_file,
              pages: r.pages || [1],
              partner: r.partner,
              invoiceNo: r.invoiceNo,
              vin: r.vin,
              amount: r.amount,
              taxClause: r.taxClause,
              snippet: r.matchedLineSnippet,
              document_id: r.document_id,
            },
            options: ownSale
              ? [
                { gegenkonto: defaultGegenkonto, buCode: '', label: `Bar erhalten (1000 an ${defaultGegenkonto})` },
                notPaidYet,
              ]
              : isVehicleDoc
              ? [
                {
                  gegenkonto: '3200',
                  buCode: '',
                  label: 'Ankauf in Kasse buchen (3200 an 1000)',
                  recommended: !isSaleDoc,
                },
                {
                  gegenkonto: '8193',
                  buCode: '',
                  label: 'Verkauf (§25a) in Kasse buchen (1000 an 8193)',
                  recommended: isSaleDoc,
                },
                { gegenkonto: '', buCode: '', label: 'Als nicht relevant markieren', action: 'EXCLUDE' },
              ]
              : [
                ...(serviceClient ? [notPaidYet] : []),
                ...expenseOptionsFor(ctx.clientId).filter((o) => o.gegenkonto !== '3200'),
                { gegenkonto: '', buCode: '', label: 'Als nicht relevant markieren', action: 'EXCLUDE' },
              ],
            resolved: false,
          });
        }
      }
    }

    if (running > 20000) {
      const hasUnusedKasse = unusedBelege.some((b) => /kasse/i.test(b.source_file || ''));
      checks.push({
        id: 'KASSE_SANITY',
        label: 'Kassenbestand am Monatsende',
        status: hasUnusedKasse ? 'FAIL' : 'WARN',
        critical: hasUnusedKasse,
        value: `${round2(running).toFixed(2)} €`,
        expected: '≤ 20.000,00 € (Prüfungsrisiko bei hohem Bar-Saldo)',
        hint: hasUnusedKasse
          ? 'Kassenbestand ist sehr hoch (> 20.000 €) und ungebuchte Kassenbelege existieren! Export blockiert.'
          : 'Kassenbestand ist sehr hoch (> 20.000 €). Prüfen Sie, ob Belege für Barkäufe (Fahrzeugeinkauf) noch fehlen.',
      });
    }

    const unusedNames = unusedBelege.map((u) => `${u.partner} (${Number(u.amount).toFixed(2)} €, S. ${(u.pages || []).join('-') || 1})`).join('; ');
    checks.push({
      id: 'UNUSED_BELEG',
      label: 'Alle hochgeladenen Belege gebucht / geprüft',
      status: unusedBelege.length === 0 ? 'PASS' : 'FAIL',
      critical: true,
      value: unusedBelege.length === 0 ? 'OK' : `${unusedBelege.length} ungebucht: ${unusedNames}`,
      expected: '0 ungebucht',
      hint: unusedBelege.length === 0 ? undefined : `Ungebucht: ${unusedNames}`,
    });
    checks.push({
      id: 'SOLL_HABEN',
      label: 'Alle Buchungen mit Betrag, S/H, Konto & Gegenkonto',
      status: soHaInvalid === 0 ? 'PASS' : 'FAIL',
      critical: true,
      value: soHaInvalid === 0 ? 'OK' : `${soHaInvalid} fehlerhaft`,
      expected: '0 fehlerhaft',
    });
    checks.push({
      id: 'DATES_IN_MONTH',
      label: 'Belegdatum im Buchungsmonat',
      status: outOfMonth === 0 ? 'PASS' : 'WARN',
      critical: false,
      value: outOfMonth === 0 ? 'OK' : `${outOfMonth} außerhalb`,
      expected: `alle im Monat ${String(ctx.month).padStart(2, '0')}/${ctx.year}`,
    });

    // The month must be over and no booking may be dated after today: a ZIP for a running month is
    // incomplete and Agenda would get future-dated bookings. Locked (already exported) months are not touched.
    if (!ctx.isLocked && ctx.year && ctx.month) {
      const now = new Date();
      const todayKey = now.getFullYear() * 10000 + (now.getMonth() + 1) * 100 + now.getDate();
      const monthEndKey = ctx.year * 10000 + ctx.month * 100 + new Date(ctx.year, ctx.month, 0).getDate();
      let futureCount = 0;
      for (const it of items) {
        const bd = String(it.belegdatum || '').replace(/\D/g, '').padStart(4, '0').slice(-4);
        const dd = Number(bd.slice(0, 2));
        const mm = Number(bd.slice(2, 4));
        if (!dd || !mm) continue;
        if (ctx.year * 10000 + mm * 100 + dd > todayKey) futureCount++;
      }
      const monthRunning = monthEndKey >= todayKey;
      const pad2 = (n: number) => String(n).padStart(2, '0');
      const monthEndFmt = `${pad2(new Date(ctx.year, ctx.month, 0).getDate())}.${pad2(ctx.month)}.${ctx.year}`;
      const ok = !monthRunning && futureCount === 0;
      checks.push({
        id: 'MONTH_COMPLETE_NO_FUTURE_DATES',
        label: 'Monat abgeschlossen, keine Buchung in der Zukunft',
        status: ok ? 'PASS' : 'FAIL',
        critical: true,
        value: ok
          ? 'OK'
          : [monthRunning ? `Monat läuft noch (bis ${monthEndFmt})` : '', futureCount > 0 ? `${futureCount} Buchung(en) mit Datum nach heute` : '']
            .filter(Boolean)
            .join(' • '),
        expected: `Export erst nach dem ${monthEndFmt}, alle Daten ≤ heute`,
        hint: ok
          ? undefined
          : futureCount > 0
            ? 'Buchungen mit Datum in der Zukunft löschen und mit dem richtigen Datum neu erfassen. Export erst nach Monatsende.'
            : `Der Monat ist noch nicht vorbei. Export erst ab dem Tag nach dem ${monthEndFmt}.`,
      });
    }

    if (clientRulesService.getRules(ctx.clientId)?.business_type === 'restaurant') {
      // 1410 balance check across online sales (Finanzbericht) vs platform payouts & fees
      let bal1410 = 0;
      for (const it of items) {
        if (it.konto === '1410') {
          bal1410 += String(it.sh).toUpperCase() === 'S' ? Number(it.amount) : -Number(it.amount);
        } else if (it.gegenkonto === '1410') {
          bal1410 += String(it.sh).toUpperCase() === 'S' ? -Number(it.amount) : Number(it.amount);
        }
      }
      bal1410 = round2(bal1410);
      checks.push({
        id: 'PLATFORM_1410_BALANCE',
        label: 'Verrechnungskonto 1410 (Plattformen ≈ 0 €)',
        status: Math.abs(bal1410) <= 50 ? 'PASS' : 'WARN',
        critical: false,
        value: `${bal1410.toFixed(2)} €`,
        expected: '≈ 0,00 € (Online-Umsätze − Gebühren − Bankauszahlungen)',
      });

      const fbRecords = (ctx.allClientRecords || []).filter((r: any) => r.type === 'FINANZBERICHT' && r.finanzbericht);
      const fbBad = fbRecords.filter((r: any) => !r.finanzbericht.vatSumOk);
      if (fbRecords.length > 0) {
        checks.push({
          id: 'FINANZBERICHT_VAT_SUM',
          label: 'Finanzberichte MwSt-Summe = GESAMT',
          status: fbBad.length === 0 ? 'PASS' : 'WARN',
          critical: false,
          value: fbBad.length === 0 ? `${fbRecords.length}/${fbRecords.length} OK` : `${fbBad.length} Abweichung(en)`,
          expected: '0 Abweichungen',
        });
      }

      // Opening Kasse 01.06.2026 review question if not yet confirmed by client
      const kasseOpenKey = `KASSE_OPENING:${ctx.year}_${String(ctx.month).padStart(2, '0')}`;
      if ((ctx.kasseOpeningBalance === undefined || ctx.kasseOpeningBalance === 0) && !ctx.resolvedKeys.has(kasseOpenKey)) {
        const res = ctx.resolvedKeys.get(kasseOpenKey);
        issues.push({
          id: kasseOpenKey,
          lineKey: kasseOpenKey,
          type: 'CASH_WITHOUT_WITHDRAWAL',
          categoryTab: 'DECISION',
          severity: 'CRITICAL',
          title: `Kassen-Anfangsbestand 01.${String(ctx.month).padStart(2, '0')}.${ctx.year} fehlt`,
          question: `Wie hoch war der Kassenbestand (1000) am 01.${String(ctx.month).padStart(2, '0')}.${ctx.year}? Bitte Anfangsbestand eingeben (oder 0,00 € bestätigen):`,
          details: 'Erforderlich, damit Kasse 1000 nach Bargeldeinzahlung & Ausgaben nicht ins Minus läuft.',
          booking: {
            lineKey: kasseOpenKey,
            date: `01.${String(ctx.month).padStart(2, '0')}.`,
            amount: 0,
            sh: 'S',
            konto: '1000',
            gegenkonto: '9000',
            buCode: '',
            text: 'Kassen-Anfangsbestand',
            belegfeld1: 'EB',
          },
          options: [
            { gegenkonto: '9000', buCode: '', label: 'Anfangsbestand 0,00 € bestätigen', action: 'ACCEPT' },
          ],
          resolved: !!res,
          resolution: res,
        });
      }
    }

    if (ctx.bankReconciliation && ctx.bankReconciliation.pages?.length > 0) {
      const br = ctx.bankReconciliation;
      console.log(`[Bank Reconciliation ${ctx.year}-${String(ctx.month).padStart(2, '0')}] Opening=${br.openingBalance?.toFixed(2) ?? '?'} € | CalcClosing=${br.calculatedClosing.toFixed(2)} € | StmtClosing=${br.closingBalance?.toFixed(2) ?? '?'} € | Diff=${br.diff.toFixed(2)} € | Balanced=${br.balanced}`);
      for (const pg of br.pages) {
        console.log(`  Page ${pg.page}: ${pg.txCount} lines | PageSum=${pg.pageSum.toFixed(2)} €`);
        for (const ln of pg.lines) {
          console.log(`    ${ln.date} | ${ln.amount.toFixed(2).padStart(10)} € | ${ln.text}`);
        }
      }
    }

    // Check 4a: Same VIN booked as 3200 twice across months -> warning
    if (ctx.priorMonth3200Vins && ctx.priorMonth3200Vins.size > 0) {
      const dupVins: string[] = [];
      const seenDup = new Set<string>();
      for (const it of items) {
        const is3200 =
          (it.konto === '3200' && String(it.sh).toUpperCase() === 'S') ||
          (it.gegenkonto === '3200' && String(it.sh).toUpperCase() === 'H');
        if (!is3200) continue;
        // Skip genuine 2nd-installment payments of a prior-month partial-cash purchase where no 1600 OPOS was created
        if (/zahlung\s*2|2\.\s*teilzahlung|restzahlung/i.test(it.buchungstext || '')) continue;
        const v = extractVinFromText(`${it.buchungstext || ''} ${it.belegfeld1 || ''} ${it.matchedBeleg?.vin || ''}`);
        if (!v || seenDup.has(v)) continue;
        let priorMonths = ctx.priorMonth3200Vins.get(v);
        if (!priorMonths) {
          for (const [pv, pms] of ctx.priorMonth3200Vins.entries()) {
            if (areVinsFuzzyEqual(v, pv, 2)) {
              priorMonths = pms;
              break;
            }
          }
        }
        if (priorMonths && priorMonths.length > 0) {
          seenDup.add(v);
          dupVins.push(`${v} (Monat ${priorMonths.join(',')} & ${ctx.month})`);
        }
      }
      checks.push({
        id: 'DUPLICATE_VIN_3200',
        label: 'Keine doppelte Fahrzeugankauf-Buchung (3200) über Monate',
        status: dupVins.length === 0 ? 'PASS' : 'WARN',
        critical: false,
        value: dupVins.length === 0 ? 'OK' : `${dupVins.length} doppelt: ${dupVins.join('; ')}`,
        expected: '0 doppelte VINs auf 3200',
        hint:
          dupVins.length === 0
            ? undefined
            : `Dieselbe VIN wurde in mehreren Monaten auf 3200 gebucht: ${dupVins.join('; ')}. Prüfen Sie, ob ein offener Posten (1600) ausgeglichen werden muss.`,
      });
    }

    // Check 4b: Prior-month open items (Debitor 10000-69999 / Kreditor 70000-99999) cleared by bank/cash payments
    let priorOposClearedCount = ctx.priorOposClearedCount || 0;
    {
      const unClearedOpos: string[] = [];
      let detectedCleared = 0;
      if (ctx.priorOpenItems && ctx.priorOpenItems.length > 0) {
        const oposStop =
          /^(gmbh|mbh|auto|autohaus|automotive|automobile|opel|adam|corsa|audi|tesla|model|bmw|mercedes|benz|volkswagen|ford|fiat|hyundai|cupra|ateca|kauf|verkauf|ankauf|kaufvertrag|vertrag|fahrzeug|service|inhaber|zahlung|anzahlung|restzahlung|schlusszahlung|teilzahlung|barzahlung|erfuellung|rechnung|offene|securego|plus|iban|entgelt|fuer|euro|privat|handel|bank)$/;
        for (const it of items) {
          if (it.konto !== '1200' && it.konto !== '1000') continue;
          if (it.gegenkonto === '1360' || it.gegenkonto === '4970' || it.gegenkonto === '0730') continue;
          const shUp = String(it.sh).toUpperCase();
          const targetKind: '1600' | '1400' = shUp === 'H' ? '1600' : '1400';
          const isTargetPersonenkonto =
            targetKind === '1400'
              ? it.gegenkonto === '1400' || skr03AccountRules.isDebitor(it.gegenkonto || '')
              : it.gegenkonto === '1600' || skr03AccountRules.isKreditor(it.gegenkonto || '');
          const itTxt = `${it.buchungstext || ''} ${it.belegfeld1 || ''} ${it.matchedBeleg?.partner || ''} ${it.matchedBeleg?.vin || ''}`;
          const itVin = extractVinFromText(itTxt) || it.matchedBeleg?.vin || undefined;
          // rent / energy / insurance / salary to a person who is also a car seller is not an open-item payment
          if (
            shUp === 'H' &&
            /\b(miete|pacht|nebenkosten|strom|versicherung|gehalt|lohn)\b/i.test(`${it.buchungstext || ''} ${it.belegfeld1 || ''}`) &&
            !extractVinFromText(`${it.buchungstext || ''} ${it.belegfeld1 || ''}`)
          )
            continue;
          const itAmt = Number(it.amount) || 0;
          const itWords = itTxt
            .toLowerCase()
            .split(/[^a-zäöüß]+/)
            .filter((w) => w.length >= 4 && !oposStop.test(w));

          for (const op of ctx.priorOpenItems) {
            if (op.kind !== targetKind) continue;
            if (op.vin && itVin && !areVinsFuzzyEqual(op.vin, itVin, 2)) continue;
            if (itAmt > op.amount + 1.0) continue;
            const vinHit = Boolean(op.vin && itVin && (op.vin === itVin || areVinsFuzzyEqual(op.vin, itVin, 2)));
            const invHit = Boolean(op.invoiceNo && op.invoiceNo.length >= 4 && (it.belegfeld1 || '').toLowerCase() === op.invoiceNo.toLowerCase());
            const opWords = (op.partner || '')
              .toLowerCase()
              .split(/[^a-zäöüß]+/)
              .filter((w) => w.length >= 4 && !oposStop.test(w));
            // Name-only hit counts only for a (near) full settlement or explicit vehicle payment wording — same rule as
            // the export OPOS matcher. Otherwise a different, not-uploaded invoice of the same vendor (e.g. another
            // mobile.de month) would be forced onto the old open Kreditor.
            const nameAmtOk =
              Math.abs(itAmt - op.amount) <= 1.0 ||
              Math.abs(itAmt - Math.round(op.amount * 119) / 100) <= 0.05 ||
              /(kauf|anzahlung|teilzahlung|restzahlung|rest|teil\s*\d|fahrzeug|kfz|rate)/i.test(itTxt);
            const nameHit = nameAmtOk && opWords.some((ow) => itWords.includes(ow));

            if (vinHit || invHit || nameHit) {
              if (isTargetPersonenkonto || (op.konto && it.gegenkonto === op.konto)) {
                detectedCleared++;
              } else {
                const expectedAcc = op.konto || op.kind;
                unClearedOpos.push(`${it.buchungstext} (${itAmt.toFixed(2)} € gebucht auf ${it.gegenkonto} statt ${expectedAcc})`);
              }
              break;
            }
          }
        }
      }
      if (priorOposClearedCount === 0 && detectedCleared > 0) {
        priorOposClearedCount = detectedCleared;
      }
      checks.push({
        id: 'OPOS_1600_CLEARING',
        label: `Offene Posten aus Vormonaten ausgeglichen: ${priorOposClearedCount}`,
        status: unClearedOpos.length === 0 ? 'PASS' : 'FAIL',
        critical: unClearedOpos.length > 0,
        value:
          unClearedOpos.length === 0
            ? `Offene Posten aus Vormonaten ausgeglichen: ${priorOposClearedCount}`
            : `${unClearedOpos.length} nicht über Debitor/Kreditor gebucht`,
        expected: 'Zahlung auf offenen Posten muss Debitor/Kreditor ausgleichen',
        hint:
          unClearedOpos.length > 0
            ? unClearedOpos.join('; ')
            : ctx.priorOposClearedDetails && ctx.priorOposClearedDetails.length > 0
              ? ctx.priorOposClearedDetails.join('; ')
              : undefined,
      });
    }

    // Check 7: Payment amount != invoice/receipt amount -> warning, not silent
    {
      const paidByBeleg = new Map<string, { meta: NonNullable<BookingItem['matchedBeleg']>; totalPaid: number }>();
      for (const it of items) {
        if (!it.matchedBeleg?.id || !(it.matchedBeleg.amount > 0)) continue;
        if (it.konto !== '1200' && it.konto !== '1000') continue;
        const entry = paidByBeleg.get(it.matchedBeleg.id) || { meta: it.matchedBeleg, totalPaid: 0 };
        entry.totalPaid = round2(entry.totalPaid + (Number(it.amount) || 0));
        paidByBeleg.set(it.matchedBeleg.id, entry);
      }
      const mismatches: string[] = [];
      for (const { meta, totalPaid } of paidByBeleg.values()) {
        if (Math.abs(totalPaid - meta.amount) > 1.0) {
          mismatches.push(`${meta.partner} (${meta.invoiceNo || meta.vin || 'Beleg'}: Beleg ${meta.amount.toFixed(2)} € vs. bezahlt ${totalPaid.toFixed(2)} €)`);
        }
      }
      checks.push({
        id: 'AMOUNT_MISMATCH',
        label: 'Zahlungsbetrag = Rechnungsbetrag',
        status: mismatches.length === 0 ? 'PASS' : 'WARN',
        critical: false,
        value: mismatches.length === 0 ? 'OK' : `${mismatches.length} Abweichung(en)`,
        expected: 'Belegbetrag = gebuchter Zahlungsbetrag',
        hint: mismatches.length === 0 ? undefined : mismatches.join('; '),
      });
    }

    // Step 4 Requirement 3: Month order check (previous month locked or opening balances entered)
    if (ctx.month > 1 && !ctx.isLocked && ctx.previousMonthLocked === false && !ctx.openingBalancesEntered) {
      const prevPeriod = `${ctx.year}-${String(ctx.month - 1).padStart(2, '0')}`;
      checks.push({
        id: 'MONTH_ORDER_CHECK',
        label: `Monatsreihenfolge: Vormonat ${prevPeriod} gesperrt oder Eröffnungssalden erfasst`,
        status: 'FAIL',
        critical: true,
        value: `Vormonat ${prevPeriod} offen`,
        expected: 'Vormonat gesperrt oder Eröffnungssalden bestätigt',
        hint: `Bitte zuerst den Vormonat ${prevPeriod} abschließen/sperren oder Eröffnungssalden bestätigen.`,
      });
    }

    const lineIssues = issues.filter((i) => !i.id.startsWith('EXCLUDED:'));
    const openCritical = lineIssues.filter((i) => !i.resolved && i.severity === 'CRITICAL').length;
    const openWarnings = lineIssues.filter((i) => !i.resolved && i.severity === 'WARNING').length;
    const failedCritical = checks.filter((c) => c.critical && c.status === 'FAIL');

    const blockReasons: string[] = [];
    if (openCritical > 0) blockReasons.push(`${openCritical} item(s) need review`);
    for (const c of failedCritical) blockReasons.push(`${c.label}: ${c.value} (expected ${c.expected})`);

    const reviewKeys = new Set(lineIssues.filter((i) => !i.resolved).map((i) => i.lineKey));
    const resolvedLineKeys = new Set(lineIssues.filter((i) => i.resolved).map((i) => i.lineKey));
    const bookings = items.map((it) => {
      const key = ctx.lineKeys.get(it) || '';
      const status: 'AUTO' | 'REVIEW' | 'RESOLVED' = reviewKeys.has(key) ? 'REVIEW' : resolvedLineKeys.has(key) || ctx.resolvedKeys.has(key) ? 'RESOLVED' : 'AUTO';
      return { ...view(it, key), status };
    });

    const kasseSorted = items
      .filter((it) => it.konto === '1000')
      .slice()
      .sort((a, b) => {
        const da = parseInt((a.belegdatum || '0101').slice(0, 2), 10) || 1;
        const db = parseInt((b.belegdatum || '0101').slice(0, 2), 10) || 1;
        if (da !== db) return da - db;
        const sa = String(a.sh).toUpperCase() === 'S' ? 0 : 1;
        const sb = String(b.sh).toUpperCase() === 'S' ? 0 : 1;
        return sa - sb;
      });
    let kasseRun = initialKasse;
    const kasse_items = kasseSorted.map((it) => {
      const sh = (String(it.sh).toUpperCase() === 'S' ? 'S' : 'H') as 'S' | 'H';
      const amt = round2(Number(it.amount) || 0);
      kasseRun = round2(kasseRun + (sh === 'S' ? amt : -amt));
      return {
        date: fmtDate(it.belegdatum),
        sh,
        amount: amt,
        gegenkonto: it.gegenkonto || '',
        buCode: it.buCode || '',
        text: it.buchungstext || '',
        source_file: it.matchedBeleg?.source_file,
        pages: it.matchedBeleg?.pages,
        running_balance: kasseRun,
      };
    });

    const blocked = blockReasons.length > 0;

    // ───────────────────────── Monthly Accuracy Report ─────────────────────────
    const unreadableCount = lineIssues.filter((i) => Boolean(i.requiresDateInput || /unleserlich/i.test(i.title))).length;
    const belegFehltCount = lineIssues.filter(
      (i) => !(i.requiresDateInput || /unleserlich/i.test(i.title)) && i.categoryTab === 'MISSING_BELEG'
    ).length;
    const entscheidungCount = lineIssues.filter(
      (i) => !(i.requiresDateInput || /unleserlich/i.test(i.title)) && i.categoryTab !== 'MISSING_BELEG'
    ).length;

    const errorList: AccuracyErrorItem[] = [];
    for (const ex of ctx.excludedLines) {
      errorList.push({
        category: 'rule:false_positive_excluded',
        cause: 'System proposed a booking that the user excluded/undid',
        lineKey: ex.lineKey,
        date: fmtDate(ex.item.belegdatum),
        amount: round2(Number(ex.item.amount) || 0),
        text: ex.item.buchungstext || '',
        proposedAccount: ex.item.gegenkonto || '',
        finalAccount: 'EXCLUDED',
      });
    }
    for (const t of ctx.lineResolutionTargets || []) {
      const prop = t.proposed;
      if (!prop) continue;
      const accountChanged =
        t.resolution.action === 'SET_ACCOUNT' &&
        Boolean(t.resolution.gegenkonto) &&
        t.resolution.gegenkonto !== prop.gegenkonto;
      const dateChanged = Boolean(
        t.resolution.belegdatum &&
        (t.resolution.belegdatum !== prop.belegdatum ||
          prop.dateUncertain ||
          lineIssues.some((li) => li.lineKey === t.key && (li.requiresDateInput || /unleserlich/i.test(li.title))))
      );
      const isMissingIncomingAnswered =
        prop.reviewHintType === 'MISSING_BELEG_INCOMING' && t.resolution.action === 'SET_ACCOUNT';

      if (accountChanged || isMissingIncomingAnswered) {
        const isUnclassified = prop.gegenkonto === '4900';
        errorList.push({
          category: isMissingIncomingAnswered
            ? 'beleg:missing_incoming_invoice'
            : isUnclassified
              ? 'rule:unclassified_vendor'
              : 'rule:wrong_account_proposed',
          cause: isMissingIncomingAnswered
            ? `Incoming payment had no matched own sales invoice (system ${prop.gegenkonto}, user ${t.item.gegenkonto})`
            : isUnclassified
              ? 'No vendor/keyword rule matched (provisional 4900 changed by user)'
              : `Rule proposed ${prop.konto}->${prop.gegenkonto}, user changed to ${t.item.konto}->${t.item.gegenkonto}`,
          lineKey: t.key,
          date: fmtDate(t.item.belegdatum),
          amount: round2(Number(t.item.amount) || 0),
          text: t.item.buchungstext || '',
          proposedAccount: prop.gegenkonto,
          finalAccount: t.item.gegenkonto,
          proposedDate: fmtDate(prop.belegdatum),
          finalDate: fmtDate(t.item.belegdatum),
        });
      }
      if (dateChanged) {
        errorList.push({
          category: 'extraction:unreadable_or_changed_date',
          cause: `Contract/payment date was unreadable or changed by user (${fmtDate(prop.belegdatum)} -> ${fmtDate(t.item.belegdatum)})`,
          lineKey: t.key,
          date: fmtDate(t.item.belegdatum),
          amount: round2(Number(t.item.amount) || 0),
          text: t.item.buchungstext || '',
          proposedAccount: prop.gegenkonto,
          finalAccount: t.item.gegenkonto,
          proposedDate: fmtDate(prop.belegdatum),
          finalDate: fmtDate(t.item.belegdatum),
        });
      }
    }
    for (const mat of ctx.materializedDecisions || []) {
      if (mat.kind === 'UNUSED_BELEG' || mat.kind === 'HW_CORRECTION') {
        errorList.push({
          category: 'extraction:unbooked_beleg',
          cause: 'Uploaded Beleg was not auto-booked by Track 3 rules and had to be booked manually',
          lineKey: mat.resolutionKey,
          date: fmtDate(mat.item.belegdatum),
          amount: round2(Number(mat.item.amount) || 0),
          text: mat.item.buchungstext || '',
          proposedAccount: 'UNBOOKED',
          finalAccount: mat.item.gegenkonto,
        });
      }
    }

    const errorsByCategory: Record<string, number> = {};
    for (const err of errorList) {
      errorsByCategory[err.category] = (errorsByCategory[err.category] || 0) + 1;
    }

    // Bookings created/changed by answering a review question MUST NOT count as auto-correct
    const resolvedByQuestion = bookings.filter((b) => b.status === 'RESOLVED').length;
    const autoCorrect = bookings.filter((b) => b.status === 'AUTO').length;
    const currentAccuracyPct =
      items.length > 0 ? Math.round((autoCorrect / items.length) * 10000) / 100 : 100;
    const userChanged = errorList.length;
    const periodStr = `${ctx.year}_${String(ctx.month).padStart(2, '0')}`;

    // First-run snapshot: capture the system's raw pre-resolution proposals the VERY FIRST time this month is processed
    const accDir = path.join(STORAGE_DIR, 'accuracy');
    const safeClient = (ctx.clientId || 'user_client_1').replace(/[^a-zA-Z0-9_-]/g, '_');
    const firstRunPath = path.join(accDir, `${safeClient}_${periodStr}.first_run.json`);
    const normalizeSnapRow = (b: {
      amount: any;
      sh: any;
      konto: any;
      gegenkonto: any;
      buCode?: any;
      belegdatum: any;
      buchungstext?: any;
      belegfeld1?: any;
    }) => ({
      amount: round2(Number(b.amount) || 0),
      sh: (String(b.sh).toUpperCase() === 'S' ? 'S' : 'H') as 'S' | 'H',
      konto: String(b.konto || '1000'),
      gegenkonto: String(b.gegenkonto || '4900'),
      buCode: String(b.buCode || ''),
      belegdatum: String(b.belegdatum || '').replace(/[^0-9]/g, '').slice(-4),
      buchungstext: String(b.buchungstext || '').slice(0, 60),
      belegfeld1: String(b.belegfeld1 || '').slice(0, 36),
    });

    let firstRunProposals: Array<ReturnType<typeof normalizeSnapRow>> = [];
    try {
      if (!fs.existsSync(accDir)) fs.mkdirSync(accDir, { recursive: true });
      if (fs.existsSync(firstRunPath)) {
        const savedSnap = JSON.parse(fs.readFileSync(firstRunPath, 'utf-8'));
        if (Array.isArray(savedSnap?.proposals)) {
          firstRunProposals = savedSnap.proposals;
        }
      } else {
        const seedSource = ctx.preResolutionItems && ctx.preResolutionItems.length > 0 ? ctx.preResolutionItems : items;
        firstRunProposals = seedSource.map(normalizeSnapRow);
        fs.writeFileSync(
          firstRunPath,
          JSON.stringify(
            {
              client_id: ctx.clientId,
              year: ctx.year,
              month: ctx.month,
              period: periodStr,
              captured_at: new Date().toISOString(),
              proposals: firstRunProposals,
            },
            null,
            2
          ) + '\n',
          'utf-8'
        );
      }
    } catch (e: any) {
      console.warn('[AccuracyReport] Could not read/write first_run snapshot:', e?.message);
    }

    // Compare first-run proposals against golden file (if exists) or final exported items
    let targetCompareRows: Array<{
      amount: number;
      sh: string;
      konto: string;
      gegenkonto: string;
      buCode: string;
      belegdatum: string;
    }> = items.map((it) => ({
      amount: round2(Number(it.amount) || 0),
      sh: String(it.sh).toUpperCase(),
      konto: String(it.konto || ''),
      gegenkonto: String(it.gegenkonto || ''),
      buCode: String(it.buCode || ''),
      belegdatum: String(it.belegdatum || '').replace(/[^0-9]/g, '').slice(-4),
    }));
    const goldenFilePath = path.resolve(process.cwd(), '../testdata/golden', `${periodStr}.json`);
    if (fs.existsSync(goldenFilePath)) {
      try {
        const gData = JSON.parse(fs.readFileSync(goldenFilePath, 'utf-8'));
        if (Array.isArray(gData?.bookings) && gData.bookings.length > 0) {
          targetCompareRows = gData.bookings.map((g: any) => ({
            amount: round2(parseFloat(String(g.amount).replace(/\./g, '').replace(',', '.')) || 0),
            sh: String(g.sh).toUpperCase(),
            konto: String(g.konto || ''),
            gegenkonto: String(g.gegenkonto || ''),
            buCode: String(g.buCode || ''),
            belegdatum: String(g.datum || '').replace(/[^0-9]/g, '').slice(-4),
          }));
        }
      } catch {
        // fallback to exported items
      }
    }

    const rowKey = (r: { amount: number; sh: string; konto: string; gegenkonto: string; buCode: string; belegdatum: string }) =>
      `${r.belegdatum}|${r.sh}|${r.konto}|${r.gegenkonto}|${r.buCode || '-'}|${r.amount.toFixed(2)}`;
    const remainingFirstRun = firstRunProposals.map(rowKey);
    let firstRunCorrect = 0;
    for (const tr of targetCompareRows) {
      const k = rowKey(tr);
      const idx = remainingFirstRun.indexOf(k);
      if (idx >= 0) {
        firstRunCorrect++;
        remainingFirstRun.splice(idx, 1);
      }
    }
    const firstRunDenom = targetCompareRows.length;
    const firstRunChanged = Math.max(0, firstRunDenom - firstRunCorrect);
    const firstRunPct =
      firstRunDenom > 0 ? Math.round((firstRunCorrect / firstRunDenom) * 10000) / 100 : 100;

    const accuracy: AccuracyReport = {
      client_id: ctx.clientId,
      year: ctx.year,
      month: ctx.month,
      period: periodStr,
      generated_at: new Date().toISOString(),
      total_bookings: items.length,
      auto_correct: autoCorrect,
      auto_correct_pct: currentAccuracyPct,
      current_accuracy_pct: currentAccuracyPct,
      first_run_correct: firstRunCorrect,
      first_run_accuracy_pct: firstRunPct,
      first_run_changed: firstRunChanged,
      resolved_by_question: resolvedByQuestion,
      questions_asked: unreadableCount + belegFehltCount + entscheidungCount,
      questions_by_type: {
        beleg_fehlt: belegFehltCount,
        entscheidung: entscheidungCount,
        unreadable: unreadableCount,
      },
      user_changed: userChanged,
      goal_met: userChanged === 0 && currentAccuracyPct >= 97,
      errors_by_category: errorsByCategory,
      error_list: errorList,
    };

    try {
      if (!fs.existsSync(accDir)) fs.mkdirSync(accDir, { recursive: true });
      fs.writeFileSync(
        path.join(accDir, `${safeClient}_${periodStr}.json`),
        JSON.stringify(accuracy, null, 2) + '\n',
        'utf-8'
      );
    } catch (e: any) {
      console.warn('[AccuracyReport] Could not write accuracy file:', e?.message);
    }

    return {
      scope: ctx.scope,
      client_id: ctx.clientId,
      year: ctx.year,
      month: ctx.month,
      generated_at: new Date().toISOString(),
      total_bookings: items.length,
      auto_booked: bookings.filter((b) => b.status === 'AUTO').length,
      excluded_count: ctx.excludedLines.length,
      issues,
      open_critical: openCritical,
      open_warnings: openWarnings,
      resolved_count: issues.filter((i) => i.resolved).length,
      checks,
      blocked,
      block_reasons: blockReasons,
      totals: { bank_net: round2(bankNet), kasse_net: round2(kasseNet), transit_net: round2(transitNet), bank_rows: bankRows },
      bookings,
      kasse_items,
      accuracy,
      prior_opos_cleared: priorOposClearedCount,
      prior_opos_summary: `Offene Posten aus Vormonaten ausgeglichen: ${priorOposClearedCount}`,
      csv_ready: !blocked,
    };
  },

  /**
   * Post-CSV self-validator: parses the ACTUAL built EXTF CSV string and verifies every accounting invariant on it.
   */
  validateExportedCsv(
    csvContent: string,
    ctx: {
      clientId?: string;
      clientName?: string;
      isLocked?: boolean;
      hasBankStatement: boolean;
      isKasseOnlyMonth?: boolean;
      openingBalance?: number;
      closingBalance?: number;
      kasseOpeningBalance?: number;
      resolvedKeys: Map<string, ReviewResolution>;
      lineResolutionTargets: LineResolutionTarget[];
      materializedDecisions: MaterializedDecision[];
      missingMaterializations?: string[];
    }
  ): ControlCheck[] {
    const parsedRows = parseDatevExtfCsv(csvContent);
    const checks: ControlCheck[] = [];
    const normDate = (d: string | undefined) => (d || '').replace(/[^0-9]/g, '').slice(-4).padStart(4, '0');

    // 1. Kasse 1000 never below 0 on any day (computed strictly from parsed CSV lines)
    const initialKasse = typeof ctx.kasseOpeningBalance === 'number' ? ctx.kasseOpeningBalance : 0;
    const kasseStats = computeDailyKasse(parsedRows, initialKasse);
    // Judge the END of every cash day in the CSV: a negative opening balance that a deposit on the 1st covers
    // (Privateinlage) is fine. Without any cash line the opening balance itself is the only value.
    if (kasseStats.dailyBalances.length > 0) {
      const dayMin = Math.min(...kasseStats.dailyBalances.map((d) => d.balance));
      if (dayMin > kasseStats.minCash) {
        kasseStats.minCash = round2(dayMin);
        kasseStats.minCashDate = kasseStats.dailyBalances.find((d) => d.balance === dayMin)?.date || '';
        kasseStats.firstNegDate = kasseStats.dailyBalances.find((d) => d.balance < -0.05)?.date || '';
      }
    }
    const kasseOk = kasseStats.minCash >= -0.05;
    checks.push({
      id: 'CSV_KASSE_NON_NEGATIVE',
      label: 'CSV-Prüfung: Kasse 1000 an keinem Tag < 0',
      status: kasseOk ? 'PASS' : 'FAIL',
      critical: true,
      value: `min ${kasseStats.minCash.toFixed(2)} € • Ende ${kasseStats.running.toFixed(2)} €`,
      expected: '≥ 0,00 € an jedem Tag in der CSV',
      hint: kasseOk
        ? undefined
        : `Am ${fmtDate(kasseStats.firstNegDate || kasseStats.minCashDate)} fällt Kasse 1000 in der CSV ins Minus (${kasseStats.minCash.toFixed(2)} € am ${fmtDate(kasseStats.minCashDate)}).`,
    });

    // 2. Bank 1200 closing balance matches bank statement (computed strictly from parsed CSV lines)
    if (ctx.hasBankStatement && ctx.openingBalance !== undefined && ctx.closingBalance !== undefined) {
      let csvBankNet = 0;
      for (const r of parsedRows) {
        if (r.konto === '1200') csvBankNet += r.sh === 'S' ? r.amount : -r.amount;
        else if (r.gegenkonto === '1200') csvBankNet += r.sh === 'S' ? -r.amount : r.amount;
      }
      csvBankNet = round2(csvBankNet);
      const csvClosing = round2(ctx.openingBalance + csvBankNet);
      const expectedClosing = round2(ctx.closingBalance);
      const bankOk = Math.abs(csvClosing - expectedClosing) < 0.05;
      checks.push({
        id: 'CSV_BANK_BALANCE',
        label: 'CSV-Prüfung: Bank 1200 Endbestand = Kontoauszug',
        status: bankOk ? 'PASS' : 'FAIL',
        critical: true,
        value: `${csvClosing.toFixed(2)} € (Netto ${csvBankNet.toFixed(2)} €)`,
        expected: `${expectedClosing.toFixed(2)} € (Differenz ${(expectedClosing - ctx.openingBalance).toFixed(2)} €)`,
        hint: bankOk
          ? undefined
          : `Bank 1200 in der CSV ergibt ${csvClosing.toFixed(2)} € statt Kontoauszug ${expectedClosing.toFixed(2)} €.`,
      });
    }

    // 3. Every resolved decision that creates/modifies a booking appears in the CSV
    const usedRowIndices = new Set<number>();
    const missingDecisions: string[] = [...(ctx.missingMaterializations || [])];

    const consumeMatchingCsvRow = (item: BookingItem): boolean => {
      const targetAmt = round2(Number(item.amount) || 0);
      const targetSh = String(item.sh).toUpperCase();
      const targetDate = normDate(item.belegdatum);
      for (let i = 0; i < parsedRows.length; i++) {
        if (usedRowIndices.has(i)) continue;
        const r = parsedRows[i];
        if (
          Math.abs(r.amount - targetAmt) < 0.05 &&
          r.sh === targetSh &&
          r.konto === item.konto &&
          r.gegenkonto === item.gegenkonto &&
          r.belegdatum === targetDate
        ) {
          usedRowIndices.add(i);
          return true;
        }
      }
      return false;
    };

    const materializedKeys = new Set<string>();
    for (const mat of ctx.materializedDecisions) {
      materializedKeys.add(mat.resolutionKey);
      if (!consumeMatchingCsvRow(mat.item)) {
        missingDecisions.push(
          `${mat.resolutionKey} (${mat.item.amount.toFixed(2)} € ${mat.item.konto}->${mat.item.gegenkonto} am ${fmtDate(mat.item.belegdatum)})`
        );
      }
    }

    // Also catch any synthetic decision in resolvedKeys (e.g. OPEN_INVOICE/UNUSED_BELEG/HW_CORRECTION/NEG_CASH) that was NOT excluded yet failed to materialize
    for (const [k, res] of ctx.resolvedKeys.entries()) {
      if (res.action === 'EXCLUDE' || materializedKeys.has(k)) continue;
      if (k.startsWith('OPEN_INVOICE:') || k.startsWith('UNUSED_BELEG:') || k.startsWith('HW_CORRECTION:') || k.startsWith('REST_CASH:')) {
        missingDecisions.push(`${k} (nicht materialisiert)`);
      } else if (k.startsWith('NEG_CASH:') && ['0730', '1890'].includes(res.gegenkonto || '') && kasseStats.minCash < -0.05) {
        missingDecisions.push(`${k} (Privateinlage ${res.gegenkonto} nicht in CSV)`);
      }
    }

    for (const target of ctx.lineResolutionTargets) {
      if (target.resolution.action === 'EXCLUDE') continue;
      if (!consumeMatchingCsvRow(target.item)) {
        missingDecisions.push(
          `${target.key} (${Number(target.item.amount).toFixed(2)} € ${target.item.konto}->${target.item.gegenkonto} am ${fmtDate(target.item.belegdatum)})`
        );
      }
    }

    const expectedDecisionCount =
      ctx.materializedDecisions.length +
      ctx.lineResolutionTargets.filter((t) => t.resolution.action !== 'EXCLUDE').length;
    const decisionsOk = missingDecisions.length === 0;
    checks.push({
      id: 'CSV_RESOLVED_PRESENT',
      label: 'CSV-Prüfung: Alle bestätigten Entscheidungen exportiert',
      status: decisionsOk ? 'PASS' : 'FAIL',
      critical: true,
      value: decisionsOk ? `OK (${expectedDecisionCount})` : `${missingDecisions.length} fehlen`,
      expected: '0 fehlend',
      hint: decisionsOk ? undefined : `Fehlend in CSV: ${missingDecisions.slice(0, 4).join('; ')}`,
    });

    // 4. Belegfeld 2 max 12 chars & never "KeineRechnung" (parsed from CSV column 11)
    const badBf2Rows = parsedRows.filter((r) => r.belegfeld2.length > 12 || /keinerechnung/i.test(r.belegfeld2));
    const bf2Ok = badBf2Rows.length === 0;
    checks.push({
      id: 'CSV_BELEGFELD2_VALID',
      label: 'CSV-Prüfung: Belegfeld 2 ≤ 12 Zeichen & kein "KeineRechnung"',
      status: bf2Ok ? 'PASS' : 'FAIL',
      critical: true,
      value: bf2Ok ? `OK (${parsedRows.length} Zeilen)` : `${badBf2Rows.length} fehlerhaft`,
      expected: 'alle ≤ 12 Zeichen, kein "KeineRechnung"',
      hint: bf2Ok
        ? undefined
        : `Ungültiges Belegfeld 2 in CSV: ${badBf2Rows
          .slice(0, 4)
          .map((r) => `Zeile ${r.rowNum} ("${r.belegfeld2}" bei ${r.buchungstext.slice(0, 25)})`)
          .join(', ')}`,
    });

    // 5. Geldtransit 1360 == 0 in parsed CSV
    let net1360 = 0;
    for (const r of parsedRows) {
      if (r.konto === '1360') net1360 += r.sh === 'S' ? r.amount : -r.amount;
      else if (r.gegenkonto === '1360') net1360 += r.sh === 'S' ? -r.amount : r.amount;
    }
    net1360 = round2(net1360);
    const transit1360Ok = Math.abs(net1360) < 0.05 || Boolean(ctx.isKasseOnlyMonth);
    checks.push({
      id: 'CSV_TRANSIT_1360',
      label: 'CSV-Prüfung: Geldtransit 1360 = 0,00 €',
      status: Math.abs(net1360) < 0.05 ? 'PASS' : transit1360Ok ? 'WARN' : 'FAIL',
      critical: !ctx.isKasseOnlyMonth,
      value: ctx.isKasseOnlyMonth && Math.abs(net1360) >= 0.05
        ? `${net1360.toFixed(2)} € (Kasse ↔ Bank)`
        : `${net1360.toFixed(2)} €`,
      expected: ctx.isKasseOnlyMonth ? 'Kasse ↔ Bank 1360 gebucht' : '0,00 €',
      hint: transit1360Ok ? undefined : `Geldtransit 1360 in der CSV ist nicht ausgeglichen (${net1360.toFixed(2)} €).`,
    });

    // 6. Field length limits: Buchungstext <= 60 chars, valid 4-digit/5-digit accounts
    const badTextRows = parsedRows.filter((r) => r.buchungstext.length > 60);
    checks.push({
      id: 'CSV_TEXT_LENGTH',
      label: 'CSV-Prüfung: Buchungstext ≤ 60 Zeichen',
      status: badTextRows.length === 0 ? 'PASS' : 'FAIL',
      critical: true,
      value: badTextRows.length === 0 ? `OK (${parsedRows.length} Zeilen)` : `${badTextRows.length} zu lang`,
      expected: 'alle ≤ 60 Zeichen',
    });

    // Every account must exist in the SKR03 chart (data/skr03_accounts.json) or be a Personenkonto.
    // unknown -> FAIL (blocks export); extended (not in the standard chart, e.g. 1361) -> WARN:
    // the account must be created in the Agenda Mandant before the import.
    const unknownAccounts = new Map<string, number[]>();
    const extendedAccounts = new Map<string, number[]>();
    for (const r of parsedRows) {
      for (const acc of [r.konto, r.gegenkonto]) {
        const status = skr03AccountRules.getAccountStatus(acc, ctx.clientId);
        const target = status === 'unknown' ? unknownAccounts : status === 'extended' ? extendedAccounts : null;
        if (!target) continue;
        const key = acc || '(leer)';
        if (!target.has(key)) target.set(key, []);
        target.get(key)!.push(r.rowNum);
      }
    }
    const fmtAccs = (m: Map<string, number[]>) =>
      Array.from(m.entries())
        .slice(0, 8)
        .map(([acc, rowsNo]) => `${acc} (Zeile ${rowsNo.slice(0, 3).join(', ')})`)
        .join(' ; ');
    const accountStatus = unknownAccounts.size > 0 ? 'FAIL' : extendedAccounts.size > 0 ? 'WARN' : 'PASS';
    checks.push({
      id: 'CSV_SACHKONTEN_VALID',
      label: 'CSV-Prüfung: Alle Konten gültige SKR03/Personenkonten',
      status: accountStatus,
      critical: true,
      value:
        accountStatus === 'PASS'
          ? 'OK'
          : unknownAccounts.size > 0
            ? `${unknownAccounts.size} Konto/Konten nicht im SKR03`
            : `${extendedAccounts.size} Konto/Konten außerhalb SKR03-Standard`,
      expected: 'alle Konten im SKR03-Kontenrahmen oder Personenkonten 10000–99999',
      hint:
        unknownAccounts.size > 0
          ? `Nicht im SKR03: ${fmtAccs(unknownAccounts)}`
          : extendedAccounts.size > 0
            ? `Nicht im SKR03-Standard, vor dem Import in Agenda anlegen: ${fmtAccs(extendedAccounts)}`
            : undefined,
    });

    // 7. STEP 3 Requirement 3: SKR03 account-code validation (S/R forbidden, AM/AV empty BU, V opening only, Legal form)
    const skr03Violations = skr03AccountRules.validateCsvRows(parsedRows, {
      clientId: ctx.clientId,
      clientName: ctx.clientName,
      isLocked: ctx.isLocked,
    });
    const skr03RulesOk = skr03Violations.length === 0;
    checks.push({
      id: 'CSV_SKR03_RULES',
      label: 'CSV-Prüfung: SKR03-Kontenregeln (kein S/R, AM/AV ohne BU, BU passt zum Konto, Rechtsform)',
      status: skr03RulesOk ? 'PASS' : 'FAIL',
      critical: true,
      value: skr03RulesOk ? `OK (${parsedRows.length} Zeilen)` : `${skr03Violations.length} Verstoß/Verstöße`,
      expected: '0 Verstöße gegen SKR03-Kontenregeln',
      hint: skr03RulesOk ? undefined : skr03Violations.slice(0, 5).join(' ; '),
    });

    // 8. DATEV character encoding validation (no U+FFFD replacement characters)
    const badEncodingRows = parsedRows.filter(
      (r) =>
        r.buchungstext.includes('\uFFFD') ||
        r.belegfeld1.includes('\uFFFD') ||
        r.belegfeld2.includes('\uFFFD')
    );
    checks.push({
      id: 'CSV_ENCODING_VALID',
      label: 'CSV-Prüfung: Keine U+FFFD Ersatzzeichen (Windows-1252)',
      status: badEncodingRows.length === 0 ? 'PASS' : 'FAIL',
      critical: true,
      value: badEncodingRows.length === 0 ? 'OK' : `${badEncodingRows.length} Zeilen mit U+FFFD`,
      expected: '0 Zeilen mit U+FFFD',
      hint: badEncodingRows.length === 0 ? undefined : `Zeilen mit U+FFFD: ${badEncodingRows.slice(0, 3).map((r) => r.rowNum).join(', ')}`,
    });

    return checks;
  },
};
