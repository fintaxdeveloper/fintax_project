import { pool } from './pgClient.js';
import { skr03Mapper } from './skr03Mapper.js';
import { ocrService } from './ocrService.js';

export interface CashEntryRecord {
  id: string;
  client_id: string;
  title: string;
  category?: string | null;
  description?: string | null;
  amount: number;
  is_income: boolean;
  is_gross: boolean;
  vat_rate?: string | null;
  entry_date: string; // ISO string or YYYY-MM-DD
  month: number; // 1-12
  year: number;
  receipt_document_id?: string | null;
  receipt_filename?: string | null;
  skr03_account?: string | null;
  bu_code?: string | null;
  needs_review?: boolean;
  review_note?: string | null;
  export_status?: string | null;
  exported_at?: string | null;
  created_at: string;
}

export interface CashSkr03Resolution {
  skr03Account: string;
  accountName: string;
  buCode: string;
  vatPercent: number;
  needsReview: boolean;
  reviewNote: string | null;
}

interface CategoryRule {
  account: string;
  name: string;
  /** Override VAT rate when category has fixed tax handling (e.g. 0 for Geldtransit/Private/Porto) */
  fixedVat?: number;
  /** DATEV Automatik-Konten (e.g. 8400/8300/3400) keep BU-Schlüssel empty */
  autoVatAccount?: boolean;
}

const INCOME_CATEGORY_MAP: Record<string, CategoryRule> = {
  'daily takings': { account: '8400', name: 'Erlöse 19 % USt', autoVatAccount: true },
  tageslosung: { account: '8400', name: 'Erlöse 19 % USt', autoVatAccount: true },
  'cash withdrawn from bank': { account: '1360', name: 'Geldtransit', fixedVat: 0 },
  bankabhebung: { account: '1360', name: 'Geldtransit', fixedVat: 0 },
  'private money put in': { account: '1890', name: 'Privateinlagen', fixedVat: 0 },
  privateinlage: { account: '1890', name: 'Privateinlagen', fixedVat: 0 },
};

const EXPENSE_CATEGORY_MAP: Record<string, CategoryRule> = {
  'goods for resale': { account: '3400', name: 'Wareneingang 19 % Vorsteuer', autoVatAccount: true },
  wareneinkauf: { account: '3400', name: 'Wareneingang 19 % Vorsteuer', autoVatAccount: true },
  'fuel & car': { account: '4530', name: 'Laufende Kfz-Betriebskosten' },
  'kfz & benzin': { account: '4530', name: 'Laufende Kfz-Betriebskosten' },
  'office supplies': { account: '4930', name: 'Bürobedarf' },
  büromaterial: { account: '4930', name: 'Bürobedarf' },
  'postage & shipping': { account: '4910', name: 'Porto, Telefon und Internet', fixedVat: 0 },
  'porto & versand': { account: '4910', name: 'Porto, Telefon und Internet', fixedVat: 0 },
  'meal with business partners': { account: '4650', name: 'Bewirtungskosten' },
  bewirtungskosten: { account: '4650', name: 'Bewirtungskosten' },
  cleaning: { account: '4250', name: 'Reinigung' },
  reinigung: { account: '4250', name: 'Reinigung' },
  repair: { account: '4805', name: 'Reparaturen und Instandhaltung' },
  reparaturen: { account: '4805', name: 'Reparaturen und Instandhaltung' },
  'travel & hotel': { account: '4660', name: 'Reisekosten' },
  'reise & hotel': { account: '4660', name: 'Reisekosten' },
  'cash paid into bank': { account: '1360', name: 'Geldtransit', fixedVat: 0 },
  bankeinzahlung: { account: '1360', name: 'Geldtransit', fixedVat: 0 },
  'private money taken out': { account: '1800', name: 'Privatentnahmen allgemein', fixedVat: 0 },
  privatentnahme: { account: '1800', name: 'Privatentnahmen allgemein', fixedVat: 0 },
};

export function parseCashVatPercent(raw?: string | null): number {
  const s = String(raw || '').trim();
  if (!s) return 0;
  const m = s.match(/(\d+(?:[.,]\d+)?)/);
  if (!m) return 0;
  const num = Math.round(Number(m[1].replace(',', '.')));
  return num === 19 || num === 7 ? num : 0;
}

export function mapCashEntryToSkr03(input: {
  title: string;
  category?: string | null;
  description?: string | null;
  is_income: boolean;
  vat_rate?: string | null;
  skr03_account?: string | null;
}): CashSkr03Resolution {
  const catLower = String(input.category || '').trim().toLowerCase();
  const parsedVat = parseCashVatPercent(input.vat_rate);

  // Explicit advisor override
  if (input.skr03_account && /^\d{4,5}$/.test(input.skr03_account.trim())) {
    const code = input.skr03_account.trim();
    const isAuto = ['8400', '8300', '8200', '8100', '3400', '1360', '1800', '1890'].includes(code);
    return {
      skr03Account: code,
      accountName: `SKR03 ${code}`,
      buCode: isAuto ? '' : skr03Mapper.getBuSchluessel(parsedVat),
      vatPercent: parsedVat,
      needsReview: false,
      reviewNote: null,
    };
  }

  const isUnknownCategory =
    !catLower ||
    catLower.includes("don't know") ||
    catLower.includes('weiß nicht') ||
    catLower.includes('sonstiges') ||
    catLower.includes('other');

  if (!isUnknownCategory) {
    const table = input.is_income ? INCOME_CATEGORY_MAP : EXPENSE_CATEGORY_MAP;
    const rule = table[catLower];
    if (rule) {
      let account = rule.account;
      let accountName = rule.name;
      const vatPercent = rule.fixedVat !== undefined ? rule.fixedVat : (input.vat_rate ? parsedVat : 19);

      // Adjust 19% vs 7% vs 0% automatik accounts where applicable
      if (account === '8400') {
        if (vatPercent === 7) {
          account = '8300';
          accountName = 'Erlöse 7 % USt';
        } else if (vatPercent === 0 && input.vat_rate) {
          account = '8120';
          accountName = 'Steuerfreie Erlöse';
        }
      } else if (account === '3400') {
        if (vatPercent === 7) {
          account = '3300';
          accountName = 'Wareneingang 7 % Vorsteuer';
        } else if (vatPercent === 0 && input.vat_rate) {
          account = '3200';
          accountName = 'Wareneingang steuerfrei';
        }
      }

      const skipBu = rule.autoVatAccount === true && (account === '8400' || account === '8300' || account === '3400');
      const buCode = skipBu ? '' : skr03Mapper.getBuSchluessel(vatPercent);

      return {
        skr03Account: account,
        accountName,
        buCode,
        vatPercent,
        needsReview: false,
        reviewNote: null,
      };
    }
  }

  // Fallback for "Don't know / other" using SKR03 keyword mapper
  const vatPercent = input.vat_rate ? parsedVat : 19;
  const searchText = `${input.description || ''} ${input.title || ''}`.trim();

  if (input.is_income) {
    const code = vatPercent === 7 ? '8300' : vatPercent === 0 && input.vat_rate ? '8120' : '8400';
    return {
      skr03Account: code,
      accountName: vatPercent === 7 ? 'Erlöse 7 % USt' : 'Erlöse 19 % USt',
      buCode: '',
      vatPercent,
      needsReview: true,
      reviewNote: `Unclear income category ("${input.category || input.title}") — suggested SKR03 ${code}`,
    };
  }

  const suggested = skr03Mapper.suggestAccount(searchText, input.title || '', vatPercent);
  const skipBu = ['8400', '8300', '3400'].includes(suggested.code);
  return {
    skr03Account: suggested.code,
    accountName: suggested.name,
    buCode: skipBu ? '' : skr03Mapper.getBuSchluessel(vatPercent),
    vatPercent,
    needsReview: true,
    reviewNote: `Unclear expense category ("${input.category || input.title}") — suggested SKR03 ${suggested.code} (${suggested.name})`,
  };
}

let cashTablesInitialized = false;

export const cashEntryService = {
  async initTables() {
    if (cashTablesInitialized) return;
    try {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS cash_entries (
          id VARCHAR(64) PRIMARY KEY,
          client_id VARCHAR(64) NOT NULL,
          title VARCHAR(255) NOT NULL,
          category VARCHAR(120),
          description TEXT,
          amount NUMERIC(12, 2) NOT NULL,
          is_income BOOLEAN NOT NULL DEFAULT TRUE,
          is_gross BOOLEAN NOT NULL DEFAULT TRUE,
          vat_rate VARCHAR(16),
          entry_date VARCHAR(40) NOT NULL,
          month INTEGER NOT NULL,
          year INTEGER NOT NULL,
          receipt_document_id VARCHAR(64),
          receipt_filename VARCHAR(255),
          skr03_account VARCHAR(16),
          bu_code VARCHAR(8),
          needs_review BOOLEAN DEFAULT FALSE,
          review_note TEXT,
          export_status VARCHAR(24) DEFAULT 'OPEN',
          exported_at TIMESTAMP WITH TIME ZONE,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        );

        ALTER TABLE cash_entries ADD COLUMN IF NOT EXISTS skr03_account VARCHAR(16);
        ALTER TABLE cash_entries ADD COLUMN IF NOT EXISTS bu_code VARCHAR(8);
        ALTER TABLE cash_entries ADD COLUMN IF NOT EXISTS needs_review BOOLEAN DEFAULT FALSE;
        ALTER TABLE cash_entries ADD COLUMN IF NOT EXISTS review_note TEXT;
        ALTER TABLE cash_entries ADD COLUMN IF NOT EXISTS export_status VARCHAR(24) DEFAULT 'OPEN';
        ALTER TABLE cash_entries ADD COLUMN IF NOT EXISTS exported_at TIMESTAMP WITH TIME ZONE;

        CREATE INDEX IF NOT EXISTS idx_cash_entries_client_period
          ON cash_entries (client_id, year, month);

        CREATE TABLE IF NOT EXISTS cash_balances (
          client_id VARCHAR(64) NOT NULL,
          year INTEGER NOT NULL,
          month INTEGER NOT NULL,
          opening_balance NUMERIC(12, 2) NOT NULL DEFAULT 0,
          updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (client_id, year, month)
        );
      `);
      cashTablesInitialized = true;
      console.log('[PostgreSQL] cash_entries table initialized.');
    } catch (err) {
      console.error('[PostgreSQL] Failed to initialize cash_entries table:', err);
    }
  },

  async listEntries(
    clientId: string,
    month?: number,
    year?: number
  ): Promise<CashEntryRecord[]> {
    await this.initTables();
    const params: any[] = [clientId];
    let query = `
      SELECT id, client_id, title, category, description,
             amount::float8 AS amount, is_income, is_gross, vat_rate,
             entry_date, month, year, receipt_document_id, receipt_filename,
             skr03_account, bu_code, needs_review, review_note,
             export_status, exported_at, created_at
      FROM cash_entries
      WHERE client_id = $1
    `;
    if (month !== undefined && !Number.isNaN(month)) {
      params.push(month);
      query += ` AND month = $${params.length}`;
    }
    if (year !== undefined && !Number.isNaN(year)) {
      params.push(year);
      query += ` AND year = $${params.length}`;
    }
    query += ` ORDER BY entry_date DESC, created_at DESC`;
    const res = await pool.query(query, params);
    return res.rows.map((row: CashEntryRecord) => {
      if (!row.skr03_account) {
        const mapped = mapCashEntryToSkr03(row);
        return {
          ...row,
          skr03_account: mapped.skr03Account,
          bu_code: mapped.buCode,
          needs_review: mapped.needsReview,
          review_note: mapped.reviewNote,
        };
      }
      return row;
    });
  },

  async createEntry(payload: {
    client_id: string;
    title: string;
    category?: string;
    description?: string;
    amount: number;
    is_income: boolean;
    is_gross?: boolean;
    vat_rate?: string;
    entry_date?: string;
    month?: number;
    year?: number;
    receipt_document_id?: string;
    receipt_filename?: string;
    skr03_account?: string;
  }): Promise<CashEntryRecord> {
    await this.initTables();
    const id = `cash_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = new Date();
    const parsedDate = payload.entry_date ? new Date(payload.entry_date) : now;
    const validDate = Number.isNaN(parsedDate.getTime()) ? now : parsedDate;
    const month = payload.month && payload.month >= 1 && payload.month <= 12
      ? payload.month
      : validDate.getMonth() + 1;
    const year = payload.year && payload.year >= 2000
      ? payload.year
      : validDate.getFullYear();

    const mapped = mapCashEntryToSkr03({
      title: payload.title,
      category: payload.category,
      description: payload.description,
      is_income: Boolean(payload.is_income),
      vat_rate: payload.vat_rate,
      skr03_account: payload.skr03_account,
    });

    const res = await pool.query(
      `INSERT INTO cash_entries (
         id, client_id, title, category, description, amount,
         is_income, is_gross, vat_rate, entry_date, month, year,
         receipt_document_id, receipt_filename,
         skr03_account, bu_code, needs_review, review_note, export_status,
         created_at
       ) VALUES (
         $1, $2, $3, $4, $5, $6,
         $7, $8, $9, $10, $11, $12,
         $13, $14,
         $15, $16, $17, $18, 'OPEN',
         CURRENT_TIMESTAMP
       )
       RETURNING id, client_id, title, category, description,
                 amount::float8 AS amount, is_income, is_gross, vat_rate,
                 entry_date, month, year, receipt_document_id, receipt_filename,
                 skr03_account, bu_code, needs_review, review_note,
                 export_status, exported_at, created_at`,
      [
        id,
        payload.client_id,
        payload.title.trim(),
        payload.category?.trim() || null,
        payload.description?.trim() || null,
        Number(payload.amount),
        Boolean(payload.is_income),
        payload.is_gross !== false,
        payload.vat_rate?.trim() || null,
        validDate.toISOString(),
        month,
        year,
        payload.receipt_document_id?.trim() || null,
        payload.receipt_filename?.trim() || null,
        mapped.skr03Account,
        mapped.buCode,
        mapped.needsReview,
        mapped.reviewNote,
      ]
    );
    return res.rows[0];
  },

  async updateEntryAccount(
    id: string,
    payload: { skr03_account: string; bu_code?: string; review_note?: string },
    clientId?: string
  ): Promise<CashEntryRecord | null> {
    await this.initTables();
    const params: any[] = [
      payload.skr03_account.trim(),
      payload.bu_code !== undefined ? payload.bu_code.trim() : null,
      payload.review_note !== undefined ? payload.review_note.trim() : null,
      id,
    ];
    let sql = `
      UPDATE cash_entries
      SET skr03_account = $1,
          bu_code = COALESCE($2, bu_code),
          needs_review = FALSE,
          review_note = COALESCE($3, review_note)
      WHERE id = $4
    `;
    if (clientId) {
      params.push(clientId);
      sql += ` AND client_id = $${params.length}`;
    }
    sql += ` RETURNING id, client_id, title, category, description,
             amount::float8 AS amount, is_income, is_gross, vat_rate,
             entry_date, month, year, receipt_document_id, receipt_filename,
             skr03_account, bu_code, needs_review, review_note,
             export_status, exported_at, created_at`;
    const res = await pool.query(sql, params);
    return res.rows[0] || null;
  },

  async markMonthExported(clientId: string, month: number, year: number): Promise<number> {
    await this.initTables();
    const res = await pool.query(
      `UPDATE cash_entries
       SET export_status = 'EXPORTED', exported_at = CURRENT_TIMESTAMP
       WHERE client_id = $1 AND month = $2 AND year = $3`,
      [clientId, month, year]
    );
    return res.rowCount || 0;
  },

  async deleteEntry(id: string, clientId?: string): Promise<boolean> {
    await this.initTables();
    const res = clientId
      ? await pool.query(
        `DELETE FROM cash_entries WHERE id = $1 AND client_id = $2 RETURNING id`,
        [id, clientId]
      )
      : await pool.query(`DELETE FROM cash_entries WHERE id = $1 RETURNING id`, [id]);
    return res.rows.length > 0;
  },

  async setOpeningBalance(
    clientId: string,
    month: number,
    year: number,
    openingBalance: number
  ): Promise<number> {
    await this.initTables();
    const clean = Math.round(Number(openingBalance) * 100) / 100;
    await pool.query(
      `INSERT INTO cash_balances (client_id, year, month, opening_balance, updated_at)
       VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP)
       ON CONFLICT (client_id, year, month) DO UPDATE SET
         opening_balance = EXCLUDED.opening_balance,
         updated_at = CURRENT_TIMESTAMP`,
      [clientId, year, month, clean]
    );
    return clean;
  },

  async getOpeningBalance(
    clientId: string,
    month: number,
    year: number
  ): Promise<{ openingBalance: number; source: 'override' | 'carry_forward' | 'default' }> {
    await this.initTables();

    const direct = await pool.query(
      `SELECT opening_balance::float8 AS opening_balance
       FROM cash_balances
       WHERE client_id = $1 AND year = $2 AND month = $3
       LIMIT 1`,
      [clientId, year, month]
    );
    if (direct.rows.length > 0) {
      return {
        openingBalance: Number(direct.rows[0].opening_balance) || 0,
        source: 'override',
      };
    }

    // Carry forward from previous months (up to 12 months back)
    const targetPeriod = year * 12 + month;
    const allBalances = await pool.query(
      `SELECT year, month, opening_balance::float8 AS opening_balance
       FROM cash_balances
       WHERE client_id = $1 AND (year * 12 + month) < $2
       ORDER BY year DESC, month DESC
       LIMIT 1`,
      [clientId, targetPeriod]
    );

    const anchor = allBalances.rows[0];
    const startYear = anchor ? Number(anchor.year) : year;
    const startMonth = anchor ? Number(anchor.month) : Math.max(1, month - 6);
    const startPeriod = startYear * 12 + startMonth;
    let running = anchor ? Number(anchor.opening_balance) || 0 : 0;

    if (startPeriod < targetPeriod) {
      const sumsRes = await pool.query(
        `SELECT year, month,
                COALESCE(SUM(CASE WHEN is_income THEN amount ELSE -amount END), 0)::float8 AS net_change
         FROM cash_entries
         WHERE client_id = $1
           AND (year * 12 + month) >= $2
           AND (year * 12 + month) < $3
         GROUP BY year, month`,
        [clientId, startPeriod, targetPeriod]
      );
      let hadCarry = Boolean(anchor) || sumsRes.rows.length > 0;
      for (const r of sumsRes.rows) {
        running += Number(r.net_change) || 0;
      }
      if (hadCarry) {
        return {
          openingBalance: Math.round(running * 100) / 100,
          source: 'carry_forward',
        };
      }
    }

    return { openingBalance: 0, source: 'default' };
  },

  async getMonthSummary(clientId: string, month: number, year: number) {
    await this.initTables();
    const { openingBalance, source } = await this.getOpeningBalance(clientId, month, year);
    const entries = await this.listEntries(clientId, month, year);

    const chronological = [...entries].sort((a, b) =>
      String(a.entry_date).localeCompare(String(b.entry_date))
    );

    let totalIncome = 0;
    let totalExpense = 0;
    let running = openingBalance;
    let minBalance = openingBalance;
    const negativeDates: string[] = [];

    for (const e of chronological) {
      if (e.is_income) {
        totalIncome += e.amount;
        running += e.amount;
      } else {
        totalExpense += e.amount;
        running -= e.amount;
      }
      if (running < minBalance) minBalance = running;
      if (running < -0.005) {
        negativeDates.push(String(e.entry_date).slice(0, 10));
      }
    }

    return {
      openingBalance: Math.round(openingBalance * 100) / 100,
      openingBalanceSource: source,
      totalIncome: Math.round(totalIncome * 100) / 100,
      totalExpense: Math.round(totalExpense * 100) / 100,
      closingBalance: Math.round(running * 100) / 100,
      minBalance: Math.round(minBalance * 100) / 100,
      hasNegativeCash: minBalance < -0.005,
      negativeDates,
      entriesCount: entries.length,
    };
  },

  async scanCashPageOrReceipt(
    filePath: string,
    mimeType: string
  ): Promise<{
    rows: Array<{
      date: string;
      is_income: boolean;
      amount: number;
      category: string;
      description: string;
      vat_rate: string;
    }>;
    rawText: string;
  }> {
    let rawText = '';
    try {
      const pages = await ocrService.extractPages(filePath, mimeType);
      rawText = pages.map((p) => p.text).filter(Boolean).join('\n');
    } catch (err: any) {
      console.warn('[Cash OCR] extraction warning:', err?.message || err);
    }

    const inferCategory = (line: string, isIncome: boolean): string => {
      const l = line.toLowerCase();
      if (isIncome) {
        if (/abhebung|bank|1360/.test(l)) return 'Cash withdrawn from bank';
        if (/privateinlage|einlage|1890/.test(l)) return 'Private money put in';
        return 'Daily takings';
      }
      if (/aral|shell|total|esso|jet|avia|tank|diesel|benzin|kraftstoff/.test(l)) return 'Fuel & car';
      if (/büro|buero|papier|staples|otto|toner|drucker/.test(l)) return 'Office supplies';
      if (/post|dhl|porto|dpd|hermes|ups/.test(l)) return 'Postage & shipping';
      if (/bewirt|restaurant|caf[eé]|essen|bistro/.test(l)) return 'Meal with business partners';
      if (/reinig|putz|dm\b|rossmann/.test(l)) return 'Cleaning';
      if (/reparatur|werkstatt|atu/.test(l)) return 'Repair';
      if (/hotel|bahn|db\b|flug|reise/.test(l)) return 'Travel & hotel';
      if (/einzahlung|bank|1360/.test(l)) return 'Cash paid into bank';
      if (/privat|entnahme|1800/.test(l)) return 'Private money taken out';
      if (/ware|metro|selgros|rewe|edeka|lidl|aldi|kaufland/.test(l)) return 'Goods for resale';
      return "Don't know / other";
    };

    const parseAnyDate = (text: string): string => {
      const ymd = text.match(/\b(\d{4})[./-](\d{2})[./-](\d{2})\b/);
      if (ymd) return `${ymd[1]}-${ymd[2]}-${ymd[3]}`;
      const dmy = text.match(/\b(\d{2})[./-](\d{2})[./-](\d{2,4})\b/);
      if (!dmy) return new Date().toISOString().slice(0, 10);
      const yr = dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3];
      return `${yr}-${dmy[2]}-${dmy[1]}`;
    };

    const parseAmount = (raw: string): number => {
      let c = raw.replace(/\s/g, '').replace(/[€₹$EUR]/gi, '');
      // Handle German (1.234,56) vs US/Indian (15,999 or 29,996.00)
      if (/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(c)) {
        c = c.replace(/,/g, '');
      } else if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(c)) {
        c = c.replace(/\./g, '').replace(',', '.');
      } else if (c.includes(',') && !c.includes('.')) {
        const afterComma = c.split(',').pop() || '';
        c = afterComma.length === 3 ? c.replace(',', '') : c.replace(',', '.');
      }
      const n = Number(c);
      return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
    };

    const isNoisyLine = (line: string): boolean => {
      const letters = (line.match(/[A-Za-zÄÖÜäöüß]{2,}/g) || []).length;
      const pipes = (line.match(/[|\\/_~`]/g) || []).length;
      return letters < 2 || pipes >= 3;
    };

    const rows: Array<{
      date: string;
      is_income: boolean;
      amount: number;
      category: string;
      description: string;
      vat_rate: string;
    }> = [];

    if (!rawText.trim()) {
      return { rows, rawText };
    }

    const lines = rawText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const defaultDate = parseAnyDate(rawText);
    const vatRate = /\b7\s*%/.test(rawText) && !/\b19\s*%/.test(rawText) ? '7 %' : '19 %';

    // Check if single receipt / invoice (Gesamtbetrag / Summe / Total Amount / Balance Due / Bar)
    const totalLine = [...lines].reverse().find((l) =>
      /(total\s*amount|grand\s*total|balance\s*due|gesamtbetrag|endsumme|endbetrag|summe|gesamt|insgesamt|zu\s*zahlen|brutto)/i.test(l) &&
      /\d+[.,]\d{1,2}/.test(l)
    );
    const isSingleReceipt =
      Boolean(totalLine) ||
      /\b(rechnung|invoice|quittung|kassenbon|beleg|ust-idnr|steuernummer|verkäufer)\b/i.test(rawText);

    if (totalLine) {
      const amtMatches = [...totalLine.matchAll(/(\d[\d.,]*\d|\d+[.,]\d{1,2})/g)];
      const lastToken = amtMatches.length > 0 ? amtMatches[amtMatches.length - 1][1] : '';
      const amt = lastToken ? parseAmount(lastToken) : 0;
      if (amt > 0) {
        const vendor =
          lines.find(
            (l) =>
              !isNoisyLine(l) &&
              l.length >= 3 &&
              !/^\d+[.,]\d+$/.test(l) &&
              !/^(sample\s*bill|rechnung|invoice|verkäufer|käufer|datum|uhrzeit|bon|beleg|kasse|summe|mwst|ust|bill\s*from|bill\s*to)/i.test(l)
          ) || 'Kassenbeleg';
        const isInc = /tageslosung|einnahme|z-bon/i.test(rawText);
        rows.push({
          date: defaultDate,
          is_income: isInc,
          amount: amt,
          category: inferCategory(`${vendor} ${rawText.slice(0, 300)}`, isInc),
          description: vendor.slice(0, 120),
          vat_rate: vatRate,
        });
        return { rows, rawText };
      }
    }

    // Multi-line cash book page scan (skip noisy OCR artifact lines)
    for (const line of lines) {
      if (isNoisyLine(line)) continue;
      if (/\b(summe|übertrag|uebertrag|anfangsbestand|endbestand|saldo|subtotal|taxable|discount)\b/i.test(line)) {
        continue;
      }
      const amtMatches = [...line.matchAll(/(\d{1,6}[.,]\d{1,2})\s*[€₹$]?/g)];
      if (amtMatches.length === 0) continue;
      const lastAmt = parseAmount(amtMatches[amtMatches.length - 1][1]);
      if (lastAmt <= 0 || lastAmt > 100000) continue;

      const lineDate = /\b\d{2}[./-]\d{2}[./-]\d{2,4}\b/.test(line)
        ? parseAnyDate(line)
        : defaultDate;
      const isInc = /\b(einnahme|losung|tageslosung|einlage|abhebung|\+)\b/i.test(line);
      const desc = line
        .replace(/\b\d{2}[./-]\d{2}[./-]\d{2,4}\b/g, '')
        .replace(/(\d{1,6}[.,]\d{1,2})\s*[€₹$]?/g, '')
        .replace(/[|]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (!desc || isNoisyLine(desc)) continue;

      rows.push({
        date: lineDate,
        is_income: isInc,
        amount: lastAmt,
        category: inferCategory(desc, isInc),
        description: desc.slice(0, 120),
        vat_rate: vatRate,
      });
      if (rows.length >= (isSingleReceipt ? 10 : 25)) break;
    }

    return { rows, rawText };
  },

  async listDistinctMonths(clientId?: string): Promise<Array<{ client_id: string; month: number; year: number }>> {
    await this.initTables();
    const res = clientId
      ? await pool.query(
          `SELECT DISTINCT client_id, month, year FROM cash_entries WHERE client_id = $1 ORDER BY year DESC, month DESC`,
          [clientId]
        )
      : await pool.query(`SELECT DISTINCT client_id, month, year FROM cash_entries ORDER BY year DESC, month DESC`);
    return res.rows.map((r: any) => ({
      client_id: String(r.client_id),
      month: Number(r.month),
      year: Number(r.year),
    }));
  },

  /**
   * Generates a real, multi-row PDF 1.4 Kassenbuch (MMYYYY_Kassebelege.pdf)
   * so Web Client Portal, Admin Portal, and Mobile App can View, Review, and Excel-Preview it.
   */
  buildKassebelegePdfBuffer(params: {
    clientName: string;
    month: number;
    year: number;
    summary: {
      openingBalance: number;
      totalIncome: number;
      totalExpense: number;
      closingBalance: number;
    };
    rows: Array<{
      date: string;
      voucher: string;
      title: string;
      category: string;
      amount: number;
      isIncome: boolean;
      skr03Account: string;
      buCode: string;
      runningBalance: number;
    }>;
  }): Buffer {
    const monthPadded = String(params.month).padStart(2, '0');
    const fmt = (v: number) => Number(v || 0).toFixed(2).replace('.', ',');
    const pdfEscape = (str: string) =>
      String(str || '')
        .replace(/€/g, 'EUR')
        .replace(/•/g, '-')
        .replace(/[–—]/g, '-')
        .replace(/ä/g, '\\344')
        .replace(/ö/g, '\\366')
        .replace(/ü/g, '\\374')
        .replace(/Ä/g, '\\304')
        .replace(/Ö/g, '\\326')
        .replace(/Ü/g, '\\334')
        .replace(/ß/g, '\\337')
        .replace(/[^\x20-\x7E\\0-7]/g, '')
        .replace(/\\/g, '\\\\')
        .replace(/\\\\([0-7]{3})/g, '\\$1')
        .replace(/\(/g, '\\(')
        .replace(/\)/g, '\\)');

    const cmds: string[] = [];
    const text = (x: number, y: number, size: number, bold: boolean, s: string) => {
      cmds.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${x} ${y} Td (${pdfEscape(s)}) Tj ET`);
    };
    const line = (x1: number, y1: number, x2: number, y2: number, w = 0.6) => {
      cmds.push(`${w} w ${x1} ${y1} m ${x2} ${y2} l S`);
    };
    const rectFill = (x: number, y: number, w: number, h: number, r: number, g: number, b: number) => {
      cmds.push(`${r} ${g} ${b} rg ${x} ${y} ${w} ${h} re f 0 0 0 rg`);
    };

    // Header
    rectFill(36, 765, 523, 48, 0.06, 0.14, 0.26);
    cmds.push('1 1 1 rg');
    text(48, 792, 16, true, 'KASSENBUCH (Kassebelege)');
    text(455, 792, 10, true, `Blatt-Nr. ${monthPadded}/${params.year}`);
    text(48, 775, 9.5, false, `${params.clientName} - Hauptkasse (SKR03 1000) - Monat: ${monthPadded}/${params.year}`);
    cmds.push('0 0 0 rg');

    // Table header
    let y = 742;
    rectFill(36, y - 6, 523, 20, 0.94, 0.96, 0.98);
    line(36, y + 14, 559, y + 14, 0.8);
    text(42, y, 8.5, true, 'Datum / Beleg');
    text(115, y, 8.5, true, 'Buchungstext');
    text(305, y, 8.5, true, 'SKR03 / BU');
    text(375, y, 8.5, true, 'Einnahme EUR');
    text(445, y, 8.5, true, 'Ausgabe EUR');
    text(508, y, 8.5, true, 'Bestand EUR');
    line(36, y - 6, 559, y - 6, 0.8);

    // Opening balance row
    y -= 20;
    rectFill(36, y - 5, 523, 18, 0.97, 0.98, 0.99);
    text(42, y, 8.5, true, `01.${monthPadded}.${params.year}`);
    text(115, y, 8.5, true, 'Anfangsbestand');
    text(510, y, 8.5, true, fmt(params.summary.openingBalance));
    line(36, y - 5, 559, y - 5, 0.4);

    // Entries (up to 26 rows on single A4 page)
    const maxRows = Math.min(params.rows.length, 26);
    for (let i = 0; i < maxRows; i++) {
      const r = params.rows[i];
      y -= 20;
      if (i % 2 === 1) {
        rectFill(36, y - 5, 523, 18, 0.985, 0.99, 0.995);
      }
      text(42, y, 8, false, `${r.date.slice(0, 6)} ${r.voucher}`);
      const desc = `${r.title}${r.category && r.category !== r.title ? ` (${r.category})` : ''}`.slice(0, 36);
      text(115, y, 8, false, desc);
      text(305, y, 8, false, `${r.skr03Account}${r.buCode ? ` BU ${r.buCode}` : ''}`);
      if (r.isIncome) {
        text(382, y, 8, true, `+${fmt(r.amount)}`);
      } else {
        text(452, y, 8, true, `-${fmt(r.amount)}`);
      }
      text(510, y, 8, false, fmt(r.runningBalance));
      line(36, y - 5, 559, y - 5, 0.3);
    }

    // Totals row
    y -= 22;
    rectFill(36, y - 6, 523, 19, 0.94, 0.96, 0.98);
    line(36, y + 13, 559, y + 13, 0.8);
    text(115, y, 9, true, 'Summen');
    text(380, y, 9, true, `+${fmt(params.summary.totalIncome)}`);
    text(450, y, 9, true, `-${fmt(params.summary.totalExpense)}`);
    line(36, y - 6, 559, y - 6, 0.8);

    // Closing balance row
    y -= 22;
    rectFill(36, y - 6, 523, 20, 0.90, 0.96, 0.94);
    text(115, y, 9.5, true, `Endbestand ${monthPadded}/${params.year}`);
    text(505, y, 9.5, true, `${fmt(params.summary.closingBalance)} EUR`);
    line(36, y - 6, 559, y - 6, 1.0);

    // Signatures footer
    const sigY = Math.max(55, y - 48);
    line(42, sigY + 12, 230, sigY + 12, 0.5);
    text(42, sigY, 8, false, 'Kassenfuehrer (Unterschrift)');
    line(330, sigY + 12, 530, sigY + 12, 0.5);
    text(330, sigY, 8, false, 'Geprueft (Geschaeftsfuehrung / Steuerberater)');

    const streamData = cmds.join('\n');
    const objects: string[] = [
      '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
      '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
      '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n',
      '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n',
      '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n',
      `6 0 obj\n<< /Length ${Buffer.byteLength(streamData, 'latin1')} >>\nstream\n${streamData}\nendstream\nendobj\n`,
    ];

    let pdf = '%PDF-1.4\n';
    const offsets: number[] = [0];
    for (const obj of objects) {
      offsets.push(Buffer.byteLength(pdf, 'latin1'));
      pdf += obj;
    }
    const xrefStart = Buffer.byteLength(pdf, 'latin1');
    pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i <= objects.length; i++) {
      pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
    }
    pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
    return Buffer.from(pdf, 'latin1');
  },
};
