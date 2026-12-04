import fs from 'fs';
import path from 'path';
import { pool } from './pgClient.js';
import { getVaultDir } from './envConfig.js';

export type TodoCellStatus = 'open' | 'in_progress' | 'done';
export type TodoRhythm = 'monthly' | 'quarterly' | 'yearly';
export type TodoLegalFormType = 'corporation' | 'sole_proprietorship';

export interface ClientTodoConfig {
  payroll_active: boolean;
  payroll_tax_rhythm: TodoRhythm;
  bookkeeping_rhythm: TodoRhythm;
  legal_form_type: TodoLegalFormType;
  start_month: string; // 'YYYY-MM'
  permanent_vat_extension?: boolean;
}

export interface StoredClientTodoRecord {
  client_id: string;
  config: ClientTodoConfig;
  cells: Record<string, TodoCellStatus>; // key: `${sectionKey}__${periodKey}__${taskKey}`
  updated_at: string;
}

export interface TodoTaskColumnDef {
  key: string;
  label_en: string;
  label_de: string;
}

export interface TodoGeneratedCell {
  cell_key: string;
  task_key: string;
  label_en: string;
  label_de: string;
  status: TodoCellStatus;
  deadline_iso: string; // 'YYYY-MM-DD'
  deadline_display: string; // 'DD/MM/YYYY'
  diff_days: number; // negative = overdue by |diff_days| days
  is_overdue: boolean;
  is_within_14_days: boolean;
}

export interface TodoGeneratedPeriodRow {
  period_key: string; // e.g. '2026-12', 'Q4/2026', '2026'
  period_label_en: string; // e.g. 'December 2026', 'Q4/2026', '2026'
  period_label_de: string; // e.g. 'Dezember 2026', 'Q4/2026', '2026'
  has_overdue: boolean;
  cells: TodoGeneratedCell[];
}

export interface TodoGeneratedSection {
  section_key: 'payroll_monthly' | 'payroll_tax' | 'bookkeeping' | 'annual_returns';
  title_en: string;
  title_de: string;
  open_count: number;
  overdue_count: number;
  columns: TodoTaskColumnDef[];
  rows: TodoGeneratedPeriodRow[];
}

export interface ClientTodoPageResponse {
  ok: boolean;
  client_id: string;
  client_number: string;
  client_name: string;
  config: ClientTodoConfig;
  sections: TodoGeneratedSection[];
  summary: {
    open_count: number;
    overdue_count: number;
    within_14_days_count: number;
  };
}

export interface DeadlineItemFlat {
  client_id: string;
  client_number: string;
  client_name: string;
  section_key: string;
  period_key: string;
  period_label_en: string;
  period_label_de: string;
  task_key: string;
  task_label_en: string;
  task_label_de: string;
  cell_key: string;
  status: TodoCellStatus;
  deadline_iso: string;
  deadline_display: string;
  diff_days: number;
  is_overdue: boolean;
  is_within_14_days: boolean;
}

export interface ClientTodoOverviewRow {
  client_id: string;
  client_number: string;
  client_name: string;
  overdue_count: number;
  within_14_days_count: number;
  open_count: number;
  next_deadline: DeadlineItemFlat | null;
}

export interface AllClientsTodosResponse {
  ok: boolean;
  counts: {
    overdue: number;
    within_14_days: number;
    all_open: number;
  };
  by_client: ClientTodoOverviewRow[];
  by_deadline: DeadlineItemFlat[];
}

const EN_MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const DE_MONTHS = [
  'Januar', 'Februar', 'März', 'April', 'Mai', 'Juni',
  'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember',
];

const PAYROLL_MONTHLY_COLS: TodoTaskColumnDef[] = [
  { key: 'create_payroll', label_en: 'Create payroll', label_de: 'Lohn erstellen' },
  { key: 'send_to_client', label_en: 'Send to client', label_de: 'An Mandant senden' },
  { key: 'client_approval', label_en: 'Client approval', label_de: 'Freigabe Mandant' },
  { key: 'send_deuev', label_en: 'Send DEÜV', label_de: 'DEÜV senden' },
  { key: 'payroll_to_bookkeeping', label_en: 'Payroll to bookkeeping', label_de: 'Lohn in FiBu' },
  { key: 'close_month', label_en: 'Close month', label_de: 'Monat abschließen' },
];

const PAYROLL_TAX_COLS: TodoTaskColumnDef[] = [
  { key: 'payroll_tax_return', label_en: 'Payroll tax return', label_de: 'Lohnsteuer-Anmeldung' },
];

const BOOKKEEPING_COLS: TodoTaskColumnDef[] = [
  { key: 'post_bookkeeping', label_en: 'Post bookkeeping', label_de: 'FiBu buchen' },
  { key: 'send_vat_return', label_en: 'Send VAT return', label_de: 'UStVA senden' },
];

const ANNUAL_CORP_COLS: TodoTaskColumnDef[] = [
  { key: 'annual_accounts', label_en: 'Annual accounts', label_de: 'Jahresabschluss' },
  { key: 'vat_annual', label_en: 'VAT', label_de: 'Umsatzsteuer' },
  { key: 'trade_tax', label_en: 'Trade tax', label_de: 'Gewerbesteuer' },
  { key: 'corporate_tax', label_en: 'Corporate tax', label_de: 'Körperschaftsteuer' },
];

const ANNUAL_SOLE_COLS: TodoTaskColumnDef[] = [
  { key: 'vat_annual', label_en: 'VAT', label_de: 'Umsatzsteuer' },
  { key: 'trade_tax', label_en: 'Trade tax', label_de: 'Gewerbesteuer' },
  { key: 'income_tax', label_en: 'Income tax', label_de: 'Einkommensteuer' },
];

let todoTableInitialized = false;

function getTodoCacheFilePath(): string {
  const dir = getVaultDir();
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return path.join(dir, 'client_todos_store.json');
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatDateIso(year: number, month1: number, day: number): string {
  return `${year}-${pad2(month1)}-${pad2(day)}`;
}

function isoToDisplay(iso: string): string {
  const [y, m, d] = iso.split('-');
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
}

function lastDayOfMonth(year: number, month1: number): number {
  return new Date(year, month1, 0).getDate();
}

function computeDiffDays(deadlineIso: string, now: Date): number {
  const [y, m, d] = deadlineIso.split('-').map(Number);
  const targetMidnight = Date.UTC(y, m - 1, d);
  const todayMidnight = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((targetMidnight - todayMidnight) / (1000 * 60 * 60 * 24));
}

function tenthAfterMonth(year: number, endMonth1: number, extraMonths = 0): string {
  const totalMonths = year * 12 + (endMonth1 - 1) + 1 + extraMonths;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth1 = (totalMonths % 12) + 1;
  return formatDateIso(targetYear, targetMonth1, 10);
}

interface PeriodDescriptor {
  period_key: string;
  label_en: string;
  label_de: string;
  end_year: number;
  end_month1: number;
}

function generatePeriods(startMonthStr: string, rhythm: TodoRhythm, now: Date): PeriodDescriptor[] {
  const match = /^(\d{4})-(\d{2})$/.exec(startMonthStr || '');
  const curYear = now.getFullYear();
  const curMonth1 = now.getMonth() + 1;

  let startYear = match ? parseInt(match[1], 10) : curYear;
  let startMonth1 = match ? parseInt(match[2], 10) : Math.max(1, curMonth1 - 2);

  if (startYear * 12 + startMonth1 > curYear * 12 + curMonth1) {
    startYear = curYear;
    startMonth1 = curMonth1;
  }
  // Safety cap: max 36 months history so malformed dates never explode
  if ((curYear * 12 + curMonth1) - (startYear * 12 + startMonth1) > 36) {
    const capped = curYear * 12 + (curMonth1 - 1) - 24;
    startYear = Math.floor(capped / 12);
    startMonth1 = (capped % 12) + 1;
  }

  const out: PeriodDescriptor[] = [];

  if (rhythm === 'monthly') {
    let y = startYear;
    let m = startMonth1;
    while (y * 12 + m <= curYear * 12 + curMonth1) {
      out.push({
        period_key: `${y}-${pad2(m)}`,
        label_en: `${EN_MONTHS[m - 1]} ${y}`,
        label_de: `${DE_MONTHS[m - 1]} ${y}`,
        end_year: y,
        end_month1: m,
      });
      m++;
      if (m > 12) {
        m = 1;
        y++;
      }
    }
  } else if (rhythm === 'quarterly') {
    const startQ = Math.ceil(startMonth1 / 3);
    const curQ = Math.ceil(curMonth1 / 3);
    let y = startYear;
    let q = startQ;
    while (y * 4 + q <= curYear * 4 + curQ) {
      out.push({
        period_key: `Q${q}/${y}`,
        label_en: `Q${q}/${y}`,
        label_de: `Q${q}/${y}`,
        end_year: y,
        end_month1: q * 3,
      });
      q++;
      if (q > 4) {
        q = 1;
        y++;
      }
    }
  } else {
    for (let y = startYear; y <= curYear; y++) {
      out.push({
        period_key: `${y}`,
        label_en: `${y}`,
        label_de: `${y}`,
        end_year: y,
        end_month1: 12,
      });
    }
  }

  return out.reverse(); // Newest period first!
}

export function makeCellKey(sectionKey: string, periodKey: string, taskKey: string): string {
  return `${sectionKey}__${periodKey}__${taskKey}`;
}

function buildSeedTodoRecords(now: Date): Record<string, StoredClientTodoRecord> {
  const curY = now.getFullYear();
  const curM = now.getMonth() + 1;

  const offsetMonth = (delta: number): { y: number; m: number; key: string } => {
    const total = curY * 12 + (curM - 1) + delta;
    const y = Math.floor(total / 12);
    const m = (total % 12) + 1;
    return { y, m, key: `${y}-${pad2(m)}` };
  };

  const mMinus3 = offsetMonth(-3); // e.g. Sep 2026 when Dec 2026
  const mMinus2 = offsetMonth(-2); // e.g. Oct 2026 when Dec 2026
  const mMinus1 = offsetMonth(-1); // e.g. Nov 2026 when Dec 2026
  const mCur = offsetMonth(0);     // e.g. Dec 2026

  const markMonthPayrollDone = (
    cells: Record<string, TodoCellStatus>,
    periodKey: string,
    exceptTaskKeys: string[] = []
  ) => {
    for (const col of PAYROLL_MONTHLY_COLS) {
      cells[makeCellKey('payroll_monthly', periodKey, col.key)] = exceptTaskKeys.includes(col.key)
        ? 'open'
        : 'done';
    }
  };

  const markBookkeepingDone = (cells: Record<string, TodoCellStatus>, periodKey: string) => {
    for (const col of BOOKKEEPING_COLS) {
      cells[makeCellKey('bookkeeping', periodKey, col.key)] = 'done';
    }
  };

  const prevQuarter = (y: number, m: number): string => {
    const q = Math.ceil(m / 3);
    if (q > 1) return `Q${q - 1}/${y}`;
    return `Q4/${y - 1}`;
  };
  const qPrev = prevQuarter(curY, curM);

  const isoNow = now.toISOString();
  const store: Record<string, StoredClientTodoRecord> = {};

  // 751 - Taxi Rhein-Main UG: 2 overdue ("Create payroll" open in Sep & Oct, Nov done, Dec open)
  const cells751: Record<string, TodoCellStatus> = {};
  markMonthPayrollDone(cells751, mMinus3.key, ['create_payroll']);
  markMonthPayrollDone(cells751, mMinus2.key, ['create_payroll']);
  markMonthPayrollDone(cells751, mMinus1.key, []);
  cells751[makeCellKey('payroll_tax', qPrev, 'payroll_tax_return')] = 'done';
  markBookkeepingDone(cells751, mMinus3.key);
  markBookkeepingDone(cells751, mMinus2.key);
  markBookkeepingDone(cells751, mMinus1.key);
  store['751'] = {
    client_id: '751',
    config: {
      payroll_active: true,
      payroll_tax_rhythm: 'quarterly',
      bookkeeping_rhythm: 'monthly',
      legal_form_type: 'corporation',
      start_month: mMinus3.key,
    },
    cells: cells751,
    updated_at: isoNow,
  };

  // 750 - Muster Gastro GmbH: 1 overdue ("Send DEÜV" open in Oct, Sep & Nov done, Dec open)
  const cells750: Record<string, TodoCellStatus> = {};
  markMonthPayrollDone(cells750, mMinus3.key, []);
  markMonthPayrollDone(cells750, mMinus2.key, ['send_deuev']);
  markMonthPayrollDone(cells750, mMinus1.key, []);
  cells750[makeCellKey('payroll_tax', mMinus3.key, 'payroll_tax_return')] = 'done';
  cells750[makeCellKey('payroll_tax', mMinus2.key, 'payroll_tax_return')] = 'done';
  cells750[makeCellKey('payroll_tax', mMinus1.key, 'payroll_tax_return')] = 'done';
  markBookkeepingDone(cells750, mMinus3.key);
  markBookkeepingDone(cells750, mMinus2.key);
  markBookkeepingDone(cells750, mMinus1.key);
  store['750'] = {
    client_id: '750',
    config: {
      payroll_active: true,
      payroll_tax_rhythm: 'monthly',
      bookkeeping_rhythm: 'monthly',
      legal_form_type: 'corporation',
      start_month: mMinus3.key,
    },
    cells: cells750,
    updated_at: isoNow,
  };

  // 752 - Bau & Fassade Weber GmbH: 0 overdue (current month Dec open -> 13 open cells!)
  const cells752: Record<string, TodoCellStatus> = {};
  markMonthPayrollDone(cells752, mMinus2.key, []);
  markMonthPayrollDone(cells752, mMinus1.key, []);
  cells752[makeCellKey('payroll_tax', mMinus2.key, 'payroll_tax_return')] = 'done';
  cells752[makeCellKey('payroll_tax', mMinus1.key, 'payroll_tax_return')] = 'done';
  markBookkeepingDone(cells752, mMinus2.key);
  markBookkeepingDone(cells752, mMinus1.key);
  store['752'] = {
    client_id: '752',
    config: {
      payroll_active: true,
      payroll_tax_rhythm: 'monthly',
      bookkeeping_rhythm: 'monthly',
      legal_form_type: 'corporation',
      start_month: mMinus2.key,
    },
    cells: cells752,
    updated_at: isoNow,
  };

  // 753 - Café Mainblick (Sole proprietorship): 0 overdue, 12 open in current period
  const cells753: Record<string, TodoCellStatus> = {};
  markMonthPayrollDone(cells753, mMinus1.key, []);
  cells753[makeCellKey('payroll_tax', mMinus1.key, 'payroll_tax_return')] = 'done';
  markBookkeepingDone(cells753, mMinus1.key);
  store['753'] = {
    client_id: '753',
    config: {
      payroll_active: true,
      payroll_tax_rhythm: 'monthly',
      bookkeeping_rhythm: 'monthly',
      legal_form_type: 'sole_proprietorship',
      start_month: mMinus1.key,
    },
    cells: cells753,
    updated_at: isoNow,
  };

  // 754 - Studio Luna Friseure: Payroll inactive, quarterly bookkeeping, Sole proprietorship -> 5 open (Q4 bookkeeping 2 + annual 3)
  const cells754: Record<string, TodoCellStatus> = {};
  cells754[makeCellKey('bookkeeping', qPrev, 'post_bookkeeping')] = 'done';
  cells754[makeCellKey('bookkeeping', qPrev, 'send_vat_return')] = 'done';
  store['754'] = {
    client_id: '754',
    config: {
      payroll_active: false,
      payroll_tax_rhythm: 'quarterly',
      bookkeeping_rhythm: 'quarterly',
      legal_form_type: 'sole_proprietorship',
      start_month: mMinus3.key,
    },
    cells: cells754,
    updated_at: isoNow,
  };

  // 755 - Logistik Kaya UG: Payroll inactive, monthly bookkeeping, Corporation, started current month -> 6 open (Dec bookkeeping 2 + annual 4)
  store['755'] = {
    client_id: '755',
    config: {
      payroll_active: false,
      payroll_tax_rhythm: 'quarterly',
      bookkeeping_rhythm: 'monthly',
      legal_form_type: 'corporation',
      start_month: mCur.key,
    },
    cells: {},
    updated_at: isoNow,
  };

  // 756 - Elektro Brandt: 0 overdue (current month payroll + bookkeeping open)
  const cells756: Record<string, TodoCellStatus> = {};
  markMonthPayrollDone(cells756, mMinus1.key, []);
  cells756[makeCellKey('payroll_tax', qPrev, 'payroll_tax_return')] = 'done';
  markBookkeepingDone(cells756, mMinus1.key);
  store['756'] = {
    client_id: '756',
    config: {
      payroll_active: true,
      payroll_tax_rhythm: 'quarterly',
      bookkeeping_rhythm: 'monthly',
      legal_form_type: 'sole_proprietorship',
      start_month: mMinus1.key,
    },
    cells: cells756,
    updated_at: isoNow,
  };

  return store;
}

function loadLocalTodoStore(): Record<string, StoredClientTodoRecord> {
  const filePath = getTodoCacheFilePath();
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
  const seeded = buildSeedTodoRecords(new Date());
  fs.writeFileSync(filePath, JSON.stringify(seeded, null, 2), 'utf-8');
  return seeded;
}

function saveLocalTodoStore(store: Record<string, StoredClientTodoRecord>): void {
  fs.writeFileSync(getTodoCacheFilePath(), JSON.stringify(store, null, 2), 'utf-8');
}

function defaultConfigForClient(legalForm?: string, now = new Date()): ClientTodoConfig {
  const isCorp = /\b(gmbh|ug|ag|corp)/i.test(legalForm || '');
  return {
    payroll_active: false,
    payroll_tax_rhythm: 'quarterly',
    bookkeeping_rhythm: 'monthly',
    legal_form_type: isCorp ? 'corporation' : 'sole_proprietorship',
    start_month: `${now.getFullYear()}-${pad2(now.getMonth() + 1)}`,
  };
}

function buildGeneratedSections(
  record: StoredClientTodoRecord,
  now = new Date()
): {
  sections: TodoGeneratedSection[];
  flatOpenItems: Omit<DeadlineItemFlat, 'client_id' | 'client_number' | 'client_name'>[];
  openCount: number;
  overdueCount: number;
  within14DaysCount: number;
} {
  const cfg = record.config;
  const sections: TodoGeneratedSection[] = [];
  const flatOpenItems: Omit<DeadlineItemFlat, 'client_id' | 'client_number' | 'client_name'>[] = [];
  let totalOpen = 0;
  let totalOverdue = 0;
  let totalWithin14 = 0;

  const mkSection = (
    sectionKey: TodoGeneratedSection['section_key'],
    titleEn: string,
    titleDe: string,
    rhythm: TodoRhythm,
    cols: TodoTaskColumnDef[],
    computeDeadlineIso: (p: PeriodDescriptor) => string
  ): TodoGeneratedSection => {
    const periods = generatePeriods(cfg.start_month, rhythm, now);
    let secOpen = 0;
    let secOverdue = 0;

    const rows: TodoGeneratedPeriodRow[] = periods.map((p) => {
      let rowOverdue = false;
      const deadlineIso = computeDeadlineIso(p);
      const deadlineDisplay = isoToDisplay(deadlineIso);
      const diffDays = computeDiffDays(deadlineIso, now);

      const cells: TodoGeneratedCell[] = cols.map((col) => {
        const cellKey = makeCellKey(sectionKey, p.period_key, col.key);
        const status: TodoCellStatus = record.cells[cellKey] || 'open';
        const isOpen = status !== 'done';
        const isOverdue = isOpen && diffDays < 0;
        const isWithin14 = isOpen && diffDays >= 0 && diffDays <= 14;

        if (isOpen) {
          secOpen++;
          totalOpen++;
          if (isOverdue) {
            secOverdue++;
            totalOverdue++;
            rowOverdue = true;
          }
          if (isWithin14) {
            totalWithin14++;
          }
          flatOpenItems.push({
            section_key: sectionKey,
            period_key: p.period_key,
            period_label_en: p.label_en,
            period_label_de: p.label_de,
            task_key: col.key,
            task_label_en: col.label_en,
            task_label_de: col.label_de,
            cell_key: cellKey,
            status,
            deadline_iso: deadlineIso,
            deadline_display: deadlineDisplay,
            diff_days: diffDays,
            is_overdue: isOverdue,
            is_within_14_days: isWithin14,
          });
        }

        return {
          cell_key: cellKey,
          task_key: col.key,
          label_en: col.label_en,
          label_de: col.label_de,
          status,
          deadline_iso: deadlineIso,
          deadline_display: deadlineDisplay,
          diff_days: diffDays,
          is_overdue: isOverdue,
          is_within_14_days: isWithin14,
        };
      });

      return {
        period_key: p.period_key,
        period_label_en: p.label_en,
        period_label_de: p.label_de,
        has_overdue: rowOverdue,
        cells,
      };
    });

    return {
      section_key: sectionKey,
      title_en: titleEn,
      title_de: titleDe,
      open_count: secOpen,
      overdue_count: secOverdue,
      columns: cols,
      rows,
    };
  };

  // 1 & 2: Payroll sections (only if payroll_active)
  if (cfg.payroll_active) {
    sections.push(
      mkSection(
        'payroll_monthly',
        'Payroll – monthly tasks',
        'Lohn – monatliche Aufgaben',
        'monthly',
        PAYROLL_MONTHLY_COLS,
        (p) => formatDateIso(p.end_year, p.end_month1, lastDayOfMonth(p.end_year, p.end_month1))
      )
    );
    sections.push(
      mkSection(
        'payroll_tax',
        'Payroll – tax office',
        'Lohn – Finanzamt',
        cfg.payroll_tax_rhythm,
        PAYROLL_TAX_COLS,
        (p) => tenthAfterMonth(p.end_year, p.end_month1, 0)
      )
    );
  }

  // 3: Bookkeeping
  const vatExtMonths = cfg.permanent_vat_extension ? 1 : 0;
  sections.push(
    mkSection(
      'bookkeeping',
      'Bookkeeping',
      'Finanzbuchhaltung (FiBu)',
      cfg.bookkeeping_rhythm,
      BOOKKEEPING_COLS,
      (p) => tenthAfterMonth(p.end_year, p.end_month1, vatExtMonths)
    )
  );

  // 4: Annual returns (Corporation vs Sole proprietorship)
  const annualCols = cfg.legal_form_type === 'corporation' ? ANNUAL_CORP_COLS : ANNUAL_SOLE_COLS;
  sections.push(
    mkSection(
      'annual_returns',
      'Annual returns',
      'Jahresabschluss & Steuererklärungen',
      'yearly',
      annualCols,
      (p) => formatDateIso(p.end_year + 1, 7, 31)
    )
  );

  return {
    sections,
    flatOpenItems,
    openCount: totalOpen,
    overdueCount: totalOverdue,
    within14DaysCount: totalWithin14,
  };
}

export const clientTodoService = {
  async initTables(): Promise<void> {
    loadLocalTodoStore();
    if (todoTableInitialized) return;
    try {
      await Promise.race([
        pool.query(`
          CREATE TABLE IF NOT EXISTS client_todos (
            client_id VARCHAR(64) PRIMARY KEY,
            config JSONB NOT NULL DEFAULT '{}'::jsonb,
            cells JSONB NOT NULL DEFAULT '{}'::jsonb,
            updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
          );
        `),
        new Promise((_, reject) => setTimeout(() => reject(new Error('DB init timeout')), 2500)),
      ]);
      todoTableInitialized = true;

      const countRes: any = await Promise.race([
        pool.query(`SELECT COUNT(*)::int AS cnt FROM client_todos`),
        new Promise((_, reject) => setTimeout(() => reject(new Error('DB count timeout')), 2000)),
      ]);
      if ((countRes?.rows?.[0]?.cnt || 0) === 0) {
        const local = loadLocalTodoStore();
        for (const rec of Object.values(local)) {
          await pool.query(
            `INSERT INTO client_todos (client_id, config, cells)
             VALUES ($1, $2::jsonb, $3::jsonb)
             ON CONFLICT (client_id) DO NOTHING`,
            [rec.client_id, JSON.stringify(rec.config), JSON.stringify(rec.cells)]
          );
        }
      }
      console.log('[PostgreSQL] client_todos table initialized.');
    } catch (err: any) {
      console.warn('[ClientTodoService] Using local vault cache fallback:', err?.message || err);
    }
  },

  async loadAllTodoRecords(): Promise<Record<string, StoredClientTodoRecord>> {
    const store = loadLocalTodoStore();
    try {
      await this.initTables();
      const res: any = await Promise.race([
        pool.query(`SELECT client_id, config, cells, updated_at FROM client_todos`),
        new Promise((_, reject) => setTimeout(() => reject(new Error('DB read timeout')), 2000)),
      ]);
      if (res?.rows?.length > 0) {
        for (const row of res.rows) {
          if (row.config && typeof row.config === 'object') {
            store[row.client_id] = {
              client_id: String(row.client_id),
              config: row.config as ClientTodoConfig,
              cells: (row.cells || {}) as Record<string, TodoCellStatus>,
              updated_at: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
            };
          }
        }
      }
    } catch {
      // fallback to local store
    }
    return store;
  },

  async persistTodoRecord(rec: StoredClientTodoRecord): Promise<void> {
    rec.updated_at = new Date().toISOString();
    const store = loadLocalTodoStore();
    store[rec.client_id] = rec;
    saveLocalTodoStore(store);

    try {
      await Promise.race([
        pool.query(
          `INSERT INTO client_todos (client_id, config, cells, updated_at)
           VALUES ($1, $2::jsonb, $3::jsonb, CURRENT_TIMESTAMP)
           ON CONFLICT (client_id) DO UPDATE SET
             config = EXCLUDED.config,
             cells = EXCLUDED.cells,
             updated_at = CURRENT_TIMESTAMP`,
          [rec.client_id, JSON.stringify(rec.config), JSON.stringify(rec.cells)]
        ),
        new Promise((_, reject) => setTimeout(() => reject(new Error('DB write timeout')), 2500)),
      ]);
    } catch {
      // local store already persisted
    }
  },

  getOrCreateForClientSync(
    store: Record<string, StoredClientTodoRecord>,
    clientId: string,
    clientNumber: string,
    legalForm?: string
  ): StoredClientTodoRecord {
    const existing = store[clientId] || store[clientNumber];
    if (existing) return existing;
    return {
      client_id: clientId,
      config: defaultConfigForClient(legalForm),
      cells: {},
      updated_at: new Date().toISOString(),
    };
  },

  /**
   * Computes live open & overdue counts for a client so Client Overview stays 100% synced.
   */
  computeCountsFromStore(
    store: Record<string, StoredClientTodoRecord>,
    client: { client_id: string; client_number: string; legal_form?: string }
  ): { open_count: number; overdue_count: number; within_14_days_count: number } {
    const rec = this.getOrCreateForClientSync(
      store,
      client.client_id,
      client.client_number,
      client.legal_form
    );
    const built = buildGeneratedSections(rec, new Date());
    return {
      open_count: built.openCount,
      overdue_count: built.overdueCount,
      within_14_days_count: built.within14DaysCount,
    };
  },

  /**
   * Screen: todos ("To-dos & deadlines" across all active clients)
   */
  async getAllClientsOverview(
    activeClients: Array<{ client_id: string; client_number: string; name: string; legal_form?: string }>,
    filter: 'all_open' | 'overdue' | 'next_14_days' = 'all_open'
  ): Promise<AllClientsTodosResponse> {
    const store = await this.loadAllTodoRecords();
    const now = new Date();

    const byClientAll: ClientTodoOverviewRow[] = [];
    const byDeadlineAll: DeadlineItemFlat[] = [];

    for (const c of activeClients) {
      const rec = this.getOrCreateForClientSync(store, c.client_id, c.client_number, c.legal_form);
      const built = buildGeneratedSections(rec, now);

      const clientItems: DeadlineItemFlat[] = built.flatOpenItems
        .map((item) => ({
          ...item,
          client_id: c.client_id,
          client_number: c.client_number,
          client_name: c.name,
        }))
        .sort((a, b) => a.deadline_iso.localeCompare(b.deadline_iso));

      byDeadlineAll.push(...clientItems);

      byClientAll.push({
        client_id: c.client_id,
        client_number: c.client_number,
        client_name: c.name,
        overdue_count: built.overdueCount,
        within_14_days_count: built.within14DaysCount,
        open_count: built.openCount,
        next_deadline: clientItems[0] || null,
      });
    }

    const totalOverdue = byDeadlineAll.filter((x) => x.is_overdue).length;
    const totalWithin14 = byDeadlineAll.filter((x) => x.is_within_14_days).length;
    const totalOpen = byDeadlineAll.length;

    // Sort By Client: clients with overdue first (most overdue / earliest deadline), then by next_deadline date
    byClientAll.sort((a, b) => {
      if (a.overdue_count > 0 && b.overdue_count === 0) return -1;
      if (b.overdue_count > 0 && a.overdue_count === 0) return 1;
      const da = a.next_deadline?.deadline_iso || '9999-12-31';
      const db = b.next_deadline?.deadline_iso || '9999-12-31';
      if (da !== db) return da.localeCompare(db);
      return a.client_number.localeCompare(b.client_number, undefined, { numeric: true });
    });

    // Sort By Deadline: chronological
    byDeadlineAll.sort((a, b) => {
      if (a.deadline_iso !== b.deadline_iso) return a.deadline_iso.localeCompare(b.deadline_iso);
      return a.client_number.localeCompare(b.client_number, undefined, { numeric: true });
    });

    const filteredByClient = byClientAll.filter((row) => {
      if (filter === 'overdue') return row.overdue_count > 0;
      if (filter === 'next_14_days') return row.within_14_days_count > 0;
      return row.open_count > 0;
    });

    const filteredByDeadline = byDeadlineAll.filter((item) => {
      if (filter === 'overdue') return item.is_overdue;
      if (filter === 'next_14_days') return item.is_within_14_days;
      return true;
    });

    return {
      ok: true,
      counts: {
        overdue: totalOverdue,
        within_14_days: totalWithin14,
        all_open: totalOpen,
      },
      by_client: filteredByClient,
      by_deadline: filteredByDeadline,
    };
  },

  /**
   * Screen: todo ("To-dos per client")
   */
  async getClientTodoPage(client: {
    client_id: string;
    client_number: string;
    name: string;
    legal_form?: string;
  }): Promise<ClientTodoPageResponse> {
    const store = await this.loadAllTodoRecords();
    const rec = this.getOrCreateForClientSync(
      store,
      client.client_id,
      client.client_number,
      client.legal_form
    );
    const built = buildGeneratedSections(rec, new Date());

    return {
      ok: true,
      client_id: client.client_id,
      client_number: client.client_number,
      client_name: client.name,
      config: rec.config,
      sections: built.sections,
      summary: {
        open_count: built.openCount,
        overdue_count: built.overdueCount,
        within_14_days_count: built.within14DaysCount,
      },
    };
  },

  async updateClientConfig(
    client: { client_id: string; client_number: string; name: string; legal_form?: string },
    patch: Partial<ClientTodoConfig>
  ): Promise<ClientTodoPageResponse> {
    const store = await this.loadAllTodoRecords();
    const existing = this.getOrCreateForClientSync(
      store,
      client.client_id,
      client.client_number,
      client.legal_form
    );

    const nextConfig: ClientTodoConfig = {
      ...existing.config,
      ...(patch.payroll_active !== undefined ? { payroll_active: Boolean(patch.payroll_active) } : {}),
      ...(patch.payroll_tax_rhythm ? { payroll_tax_rhythm: patch.payroll_tax_rhythm } : {}),
      ...(patch.bookkeeping_rhythm ? { bookkeeping_rhythm: patch.bookkeeping_rhythm } : {}),
      ...(patch.legal_form_type ? { legal_form_type: patch.legal_form_type } : {}),
      ...(patch.start_month ? { start_month: String(patch.start_month).slice(0, 7) } : {}),
      ...(patch.permanent_vat_extension !== undefined
        ? { permanent_vat_extension: Boolean(patch.permanent_vat_extension) }
        : {}),
    };

    const updatedRec: StoredClientTodoRecord = {
      ...existing,
      client_id: existing.client_id || client.client_id,
      config: nextConfig,
      updated_at: new Date().toISOString(),
    };
    await this.persistTodoRecord(updatedRec);

    const built = buildGeneratedSections(updatedRec, new Date());
    return {
      ok: true,
      client_id: client.client_id,
      client_number: client.client_number,
      client_name: client.name,
      config: updatedRec.config,
      sections: built.sections,
      summary: {
        open_count: built.openCount,
        overdue_count: built.overdueCount,
        within_14_days_count: built.within14DaysCount,
      },
    };
  },

  async updateCellStatus(
    client: { client_id: string; client_number: string; name: string; legal_form?: string },
    cellKey: string,
    status: TodoCellStatus
  ): Promise<ClientTodoPageResponse> {
    const store = await this.loadAllTodoRecords();
    const existing = this.getOrCreateForClientSync(
      store,
      client.client_id,
      client.client_number,
      client.legal_form
    );

    const validStatus: TodoCellStatus =
      status === 'done' || status === 'in_progress' ? status : 'open';

    const nextCells: Record<string, TodoCellStatus> = {
      ...existing.cells,
      [cellKey]: validStatus,
    };

    const updatedRec: StoredClientTodoRecord = {
      ...existing,
      client_id: existing.client_id || client.client_id,
      cells: nextCells,
      updated_at: new Date().toISOString(),
    };
    await this.persistTodoRecord(updatedRec);

    const built = buildGeneratedSections(updatedRec, new Date());
    return {
      ok: true,
      client_id: client.client_id,
      client_number: client.client_number,
      client_name: client.name,
      config: updatedRec.config,
      sections: built.sections,
      summary: {
        open_count: built.openCount,
        overdue_count: built.overdueCount,
        within_14_days_count: built.within14DaysCount,
      },
    };
  },
};
