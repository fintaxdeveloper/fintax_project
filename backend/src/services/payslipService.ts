import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { pool } from './pgClient.js';
import { getStorageDir, isGoogleDriveOff } from './envConfig.js';
import { ocrService } from './ocrService.js';
import { googleDriveService, CLIENT_FOLDER_PAYROLL } from './googleDriveService.js';

/**
 * Payslips (Lohnabrechnungen) – screen a_lohn, fifth tile.
 *
 * Staff upload ONE PDF per client and month (all payslips from Agenda). Every page is read
 * (ocrService: digital text or OCR), classified (payslip / payroll journal / other) and assigned to an
 * employee by personnel number and name. Each payslip page is stored as its own PDF per employee and month.
 * The original upload is stored unchanged (GoBD) and never deleted.
 *
 * Receipt for the salary payment: a payslip is "filed" as receipt when the net pay is found in
 * bookkeeping – bank: transaction of the same month with amount = -net and the employee's name in the text;
 * cash: cash book expense of the same month with the same amount and the employee's name.
 * Otherwise it stays "pending" and is matched again whenever bookkeeping is loaded.
 */

export type PayslipPageKind = 'payslip' | 'journal' | 'other';
export type PayslipReceiptStatus = 'filed' | 'pending';

export interface PayslipPageRow {
  id: string;
  upload_id: string;
  client_id: string;
  period: string; // YYYY-MM
  page_no: number;
  kind: PayslipPageKind;
  emp_id: string | null;
  emp_name: string | null;
  pers_no: string | null;
  gross: number | null;
  net: number | null;
  payout_type: 'bank' | 'cash' | null;
  payout_last4: string | null;
  payout_bank: string | null;
  file_name: string;
  assigned_by: 'ai' | 'manual' | null;
  receipt_status: PayslipReceiptStatus | null;
  receipt_source: 'bank' | 'cash' | null;
  receipt_ref: string | null;
  receipt_date: string | null;
  receipt_label: string | null;
  visible_to_client: boolean;
  created_at: string;
}

export interface PayslipUploadRow {
  id: string;
  client_id: string;
  period: string;
  original_filename: string;
  stored_filename: string;
  page_count: number;
  uploaded_by: string | null;
  uploaded_at: string;
}

export interface BankEntryLite {
  id: string;
  month_key: string; // YYYY-MM
  date: string;
  text: string;
  amount: number;
  account_label?: string;
}

interface EmployeeLite {
  id: string;
  name: string;
  first_name: string;
  last_name: string;
  pers_no: string;
  iban: string;
}

let tablesReady = false;

function payslipRoot(): string {
  const dir = path.join(getStorageDir(), 'payroll_payslips');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function safeSegment(s: string): string {
  return String(s || '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80) || 'x';
}

function periodDir(clientId: string, period: string): string {
  const dir = path.join(payslipRoot(), safeSegment(clientId), safeSegment(period));
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/** Lower-case, accents removed, Turkish dotless i → i, only letters/digits/space. */
export function normalizeName(s: string): string {
  return String(s || '')
    .replace(/ı/g, 'i')
    .replace(/İ/g, 'I')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function nameTokens(name: string): string[] {
  return normalizeName(name)
    .split(' ')
    .filter((t) => t.length >= 3);
}

/** German amount "1.987,30" / "1987,30" / "-1.987,30" → number. */
function parseDeAmount(raw: string): number | null {
  const m = String(raw || '').trim().match(/^(-)?\s*(\d{1,3}(?:\.\d{3})+|\d+),(\d{2})(-)?$/);
  if (!m) return null;
  const n = Number(`${m[2].replace(/\./g, '')}.${m[3]}`);
  if (!Number.isFinite(n)) return null;
  return m[1] || m[4] ? -n : n;
}

const DE_AMOUNT_RE = /-?\d{1,3}(?:\.\d{3})+,\d{2}-?|-?\d+,\d{2}-?/g;

function amountsInLine(line: string): number[] {
  const out: number[] = [];
  for (const m of line.match(DE_AMOUNT_RE) || []) {
    const v = parseDeAmount(m);
    if (v !== null) out.push(v);
  }
  return out;
}

/**
 * Finds the amount that belongs to a label: last amount after the label on the same line,
 * otherwise the first amount on the next non-empty line.
 */
function amountForLabels(lines: string[], labels: RegExp[]): number | null {
  for (const re of labels) {
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const m = line.match(re);
      if (!m || m.index === undefined) continue;
      const after = line.slice(m.index + m[0].length);
      const sameLine = amountsInLine(after);
      if (sameLine.length > 0) return Math.abs(sameLine[sameLine.length - 1]);
      for (let j = i + 1; j < Math.min(lines.length, i + 3); j++) {
        const next = amountsInLine(lines[j]);
        if (next.length > 0) return Math.abs(next[0]);
      }
    }
  }
  return null;
}

const GROSS_LABELS = [/gesamt[\s-]*brutto/i, /brutto[\s-]*(?:verdienst|bez(?:ü|ue)ge|lohn|gehalt)/i, /\bbrutto\b/i];
const NET_LABELS = [
  /auszahlungs?betrag/i,
  /(?:ü|ue)berweisungsbetrag/i,
  /\bauszahlung\b/i,
  /netto[\s-]*(?:verdienst|bez(?:ü|ue)ge|lohn|gehalt)/i,
  /\bnetto\b/i,
];

export interface ParsedPayslipPage {
  kind: PayslipPageKind;
  pers_no: string | null;
  gross: number | null;
  net: number | null;
  payout_type: 'bank' | 'cash' | null;
  payout_last4: string | null;
  payout_bank: string | null;
}

const BANK_WORDS = [
  'Commerzbank',
  'Sparkasse',
  'Volksbank',
  'Raiffeisenbank',
  'Deutsche Bank',
  'Postbank',
  'ING',
  'DKB',
  'Comdirect',
  'Targobank',
  'Santander',
  'HypoVereinsbank',
  'N26',
  'Qonto',
  'Revolut',
  'Sparda',
  'PSD Bank',
  'Consorsbank',
];

/** Pure text parser – exported for tests. */
export function parsePayslipText(text: string): ParsedPayslipPage {
  const raw = String(text || '');
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

  const isJournal =
    /lohn[\s-]*journal|gehalts?[\s-]*journal|abrechnungs?liste|lohnartenliste|zahlungsliste|buchungsliste|summenblatt|firmensummen|journal\s+der\s+abrechnung/i.test(
      raw
    );
  const hasGross = GROSS_LABELS.some((re) => re.test(raw));
  const hasNet = NET_LABELS.some((re) => re.test(raw));
  const hasSlipTitle = /(brutto[\s/-]*netto[\s-]*abrechnung|abrechnung\s+der\s+brutto|verdienstabrechnung|lohnabrechnung|gehaltsabrechnung|entgeltabrechnung)/i.test(
    raw
  );

  let kind: PayslipPageKind = 'other';
  if (isJournal) kind = 'journal';
  else if ((hasGross && hasNet) || (hasSlipTitle && (hasGross || hasNet))) kind = 'payslip';

  const persMatch = raw.match(/pers(?:onal)?\.?[\s-]*(?:nr|nummer|no)\.?\s*:?\s*(\d{1,8})/i);
  const pers_no = persMatch ? persMatch[1].replace(/^0+(?=\d)/, '') : null;

  const gross = kind === 'payslip' ? amountForLabels(lines, GROSS_LABELS) : null;
  const net = kind === 'payslip' ? amountForLabels(lines, NET_LABELS) : null;

  let payout_type: 'bank' | 'cash' | null = null;
  let payout_last4: string | null = null;
  let payout_bank: string | null = null;
  if (kind === 'payslip') {
    const ibanMatch = raw.replace(/\u00a0/g, ' ').match(/\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]){12,30}\b/);
    if (/\bbar\s*(?:auszahlung|zahlung|geld)?\b|barauszahlung|in\s+bar\b/i.test(raw) && !ibanMatch) {
      payout_type = 'cash';
    } else if (ibanMatch) {
      payout_type = 'bank';
      const digits = ibanMatch[0].replace(/\s/g, '');
      payout_last4 = digits.slice(-4);
    }
    const bank = BANK_WORDS.find((b) => new RegExp(`\\b${b.replace(/\s/g, '\\s')}\\b`, 'i').test(raw));
    if (bank) payout_bank = bank;
  }

  return { kind, pers_no, gross, net, payout_type, payout_last4, payout_bank };
}

/** Picks the employee for a page: personnel number first, then first+last name in the page text. */
export function pickEmployee(text: string, persNo: string | null, employees: EmployeeLite[]): EmployeeLite | null {
  if (persNo) {
    const byNo = employees.filter((e) => e.pers_no && e.pers_no.replace(/^0+(?=\d)/, '') === persNo);
    if (byNo.length === 1) return byNo[0];
  }
  const norm = ` ${normalizeName(text)} `;
  const hits = employees.filter((e) => {
    const last = nameTokens(e.last_name);
    const first = nameTokens(e.first_name);
    if (last.length === 0) return false;
    const lastOk = last.every((t) => norm.includes(` ${t} `));
    const firstOk = first.length === 0 || first.some((t) => norm.includes(` ${t} `));
    return lastOk && firstOk;
  });
  if (hits.length === 1) return hits[0];
  return null;
}

/** Name tokens that must appear in a booking text to belong to this employee (last name tokens). */
function employeeKeyTokens(empName: string | null): string[] {
  const toks = nameTokens(empName || '');
  if (toks.length === 0) return [];
  // last name = last token(s); require the longest token of the name to be present
  const longest = [...toks].sort((a, b) => b.length - a.length)[0];
  return [toks[toks.length - 1], longest].filter((v, i, a) => a.indexOf(v) === i);
}

function textHasEmployee(text: string, empName: string | null): boolean {
  const keys = employeeKeyTokens(empName);
  if (keys.length === 0) return false;
  const norm = ` ${normalizeName(text)} `;
  return keys.some((k) => norm.includes(` ${k} `));
}

const SALARY_TEXT_RE = /\b(lohn|l(?:ö|oe)hne|gehalt|geh(?:ä|ae)lter|gehaltszahlung|lohnzahlung|salary)\b/i;

async function loadEmployees(clientId: string): Promise<EmployeeLite[]> {
  try {
    const res = await pool.query(
      `SELECT id, first_name, last_name, employee_code, iban FROM payroll_employees WHERE client_id = $1`,
      [clientId]
    );
    return res.rows.map((r: any) => ({
      id: String(r.id),
      first_name: String(r.first_name || ''),
      last_name: String(r.last_name || ''),
      name: `${r.first_name || ''} ${r.last_name || ''}`.trim(),
      pers_no: String(r.employee_code || '').trim(),
      iban: String(r.iban || '').replace(/\s/g, ''),
    }));
  } catch (err: any) {
    console.warn('[Payslips] employees could not be loaded:', err?.message || err);
    return [];
  }
}

/** Splits a PDF into one-page PDFs. Uses pdf-lib if installed; returns null if splitting is not possible. */
async function splitPdf(filePath: string): Promise<Buffer[] | null> {
  try {
    const modName = 'pdf-lib';
    const lib: any = await import(modName);
    const src = await lib.PDFDocument.load(fs.readFileSync(filePath), { ignoreEncryption: true });
    const out: Buffer[] = [];
    for (let i = 0; i < src.getPageCount(); i++) {
      const doc = await lib.PDFDocument.create();
      const [page] = await doc.copyPages(src, [i]);
      doc.addPage(page);
      // No object streams: keeps the page PDFs readable for older PDF readers (pdf-parse).
      out.push(Buffer.from(await doc.save({ useObjectStreams: false })));
    }
    return out;
  } catch (err: any) {
    console.warn(
      `[Payslips] PDF could not be split into pages (${err?.message || err}). Install pdf-lib: cd backend && npm install pdf-lib`
    );
    return null;
  }
}

/**
 * Digital text of every page of the ORIGINAL PDF, one entry per page (pdf-parse joins all pages into one text,
 * so a page callback is used). Items on the same line are separated by a space. Empty string = no text layer.
 */
async function extractDigitalTextPerPage(filePath: string): Promise<string[]> {
  const texts: string[] = [];
  try {
    const mod: any = await import('pdf-parse-fork');
    const pdfParse = mod.default || mod;
    // own copy of the bytes: pooled small Buffers break the old pdf.js inside pdf-parse (see pdfExtractor)
    await pdfParse(new Uint8Array(fs.readFileSync(filePath)), {
      pagerender: async (pageData: any) => {
        let text = '';
        try {
          const tc = await pageData.getTextContent({ normalizeWhitespace: false, disableCombineTextItems: false });
          let lastY: number | null = null;
          for (const item of tc.items || []) {
            const y = item.transform?.[5];
            if (lastY === null) text += item.str;
            else if (y === lastY) text += ` ${item.str}`;
            else text += `\n${item.str}`;
            lastY = y;
          }
        } catch {
          text = '';
        }
        texts.push(text.replace(/[ \t]+/g, ' ').trim());
        return text;
      },
    });
  } catch (err: any) {
    console.warn('[Payslips] digital text could not be read:', err?.message || err);
  }
  return texts;
}

/** Copies a payslip to Google Drive: <client>/02_Payrol - Lohn/Lohn/YYYY-MM/<name>.pdf (best effort). */
function copyToDrive(srcPath: string, clientName: string, clientNumber: string, period: string, fileName: string): void {
  if (isGoogleDriveOff()) return;
  try {
    const roots = googleDriveService.getAllClientsRoots();
    if (roots.length === 0) return;
    const folder = googleDriveService.formatClientNameWithNumber(clientName, clientNumber);
    for (const root of roots) {
      const target = path.join(root, folder, CLIENT_FOLDER_PAYROLL, 'Lohn', period);
      if (!fs.existsSync(target)) fs.mkdirSync(target, { recursive: true });
      fs.copyFileSync(srcPath, path.join(target, fileName));
    }
  } catch (err: any) {
    console.warn('[Payslips] Google Drive copy failed:', err?.message || err);
  }
}

function mapPage(r: any): PayslipPageRow {
  return {
    id: String(r.id),
    upload_id: String(r.upload_id),
    client_id: String(r.client_id),
    period: String(r.period),
    page_no: Number(r.page_no),
    kind: r.kind as PayslipPageKind,
    emp_id: r.emp_id ? String(r.emp_id) : null,
    emp_name: r.emp_name ? String(r.emp_name) : null,
    pers_no: r.pers_no ? String(r.pers_no) : null,
    gross: r.gross === null || r.gross === undefined ? null : Number(r.gross),
    net: r.net === null || r.net === undefined ? null : Number(r.net),
    payout_type: r.payout_type || null,
    payout_last4: r.payout_last4 || null,
    payout_bank: r.payout_bank || null,
    file_name: String(r.file_name),
    assigned_by: r.assigned_by || null,
    receipt_status: r.receipt_status || null,
    receipt_source: r.receipt_source || null,
    receipt_ref: r.receipt_ref || null,
    receipt_date: r.receipt_date || null,
    receipt_label: r.receipt_label || null,
    visible_to_client: r.visible_to_client !== false,
    created_at: r.created_at ? new Date(r.created_at).toISOString() : '',
  };
}

function fmtDdMm(dateStr: string): string {
  const s = String(dateStr || '');
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}/${m[2]}`;
  m = s.match(/^(\d{1,2})[./](\d{1,2})/);
  if (m) return `${m[1].padStart(2, '0')}/${m[2].padStart(2, '0')}`;
  return s;
}

export const payslipService = {
  async initTables(): Promise<void> {
    if (tablesReady) return;
    await pool.query(`
      CREATE TABLE IF NOT EXISTS payroll_payslip_uploads (
        id VARCHAR(64) PRIMARY KEY,
        client_id VARCHAR(64) NOT NULL,
        period VARCHAR(7) NOT NULL,
        original_filename VARCHAR(255) NOT NULL,
        stored_filename VARCHAR(255) NOT NULL,
        sha256 VARCHAR(64),
        page_count INTEGER NOT NULL DEFAULT 0,
        uploaded_by VARCHAR(180),
        active BOOLEAN NOT NULL DEFAULT TRUE,
        uploaded_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_payslip_uploads_client_period ON payroll_payslip_uploads (client_id, period);

      CREATE TABLE IF NOT EXISTS payroll_payslip_pages (
        id VARCHAR(64) PRIMARY KEY,
        upload_id VARCHAR(64) NOT NULL,
        client_id VARCHAR(64) NOT NULL,
        period VARCHAR(7) NOT NULL,
        page_no INTEGER NOT NULL,
        kind VARCHAR(16) NOT NULL,
        emp_id VARCHAR(64),
        emp_name VARCHAR(255),
        pers_no VARCHAR(32),
        gross NUMERIC(12, 2),
        net NUMERIC(12, 2),
        payout_type VARCHAR(8),
        payout_last4 VARCHAR(8),
        payout_bank VARCHAR(80),
        file_name VARCHAR(255) NOT NULL,
        assigned_by VARCHAR(16),
        receipt_status VARCHAR(16),
        receipt_source VARCHAR(8),
        receipt_ref VARCHAR(128),
        receipt_date VARCHAR(32),
        receipt_label VARCHAR(255),
        visible_to_client BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_payslip_pages_client_period ON payroll_payslip_pages (client_id, period);
    `);
    tablesReady = true;
  },

  async uploadMonth(params: {
    clientId: string;
    clientName: string;
    clientNumber: string;
    period: string;
    tempFilePath: string;
    originalFilename: string;
    uploadedBy: string | null;
  }): Promise<{ upload: PayslipUploadRow; pages: PayslipPageRow[] }> {
    await this.initTables();
    const { clientId, period } = params;
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) throw new Error('Month must be YYYY-MM.');

    const dir = periodDir(clientId, period);
    const uploadId = `psu_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const storedName = `${uploadId}_${safeSegment(params.originalFilename).replace(/\.pdf$/i, '')}.pdf`;
    const storedPath = path.join(dir, storedName);
    // Original stays unchanged (GoBD): byte copy, never edited.
    fs.copyFileSync(params.tempFilePath, storedPath);
    const sha = crypto.createHash('sha256').update(fs.readFileSync(storedPath)).digest('hex');

    // Read every page on its own: digital text layer of the original first; pages without text
    // (scans) are OCR'd from their own one-page PDF.
    const split = await splitPdf(storedPath);
    const digital = await extractDigitalTextPerPage(storedPath);
    const tmpPagePaths: string[] = [];
    if (split) {
      for (let i = 0; i < split.length; i++) {
        const tmpPage = path.join(dir, `${uploadId}_page_${i + 1}.pdf`);
        fs.writeFileSync(tmpPage, split[i]);
        tmpPagePaths.push(tmpPage);
      }
    }
    const pageTexts: string[] = [];
    const total = Math.max(digital.length, tmpPagePaths.length);
    if (total > 0) {
      for (let i = 0; i < total; i++) {
        let text = digital[i] || '';
        if (text.length < 40 && tmpPagePaths[i]) {
          const ocr = await ocrService.extractPages(tmpPagePaths[i], 'application/pdf');
          const ocrText = ocr.map((pg) => pg.text || '').join('\n');
          if (ocrText.trim().length > text.length) text = ocrText;
        }
        pageTexts.push(text);
      }
      if (process.env.OCR_PRINT !== '0') {
        pageTexts.forEach((t, i) =>
          console.log(`[OCR TEXT] ${params.originalFilename} | page ${i + 1} | ${t.length} chars\n${t.slice(0, 4000)}\n[OCR TEXT END]`)
        );
      }
    } else {
      const ocrPages = await ocrService.extractPages(storedPath, 'application/pdf', sha);
      for (const pg of ocrPages) pageTexts.push(pg.text || '');
    }
    const pageCount = pageTexts.length;
    if (pageCount === 0) throw new Error('No pages could be read from the PDF.');

    const employees = await loadEmployees(clientId);

    // A new upload for the same month replaces the previous page assignment (files are kept).
    await pool.query(`UPDATE payroll_payslip_uploads SET active = FALSE WHERE client_id = $1 AND period = $2`, [
      clientId,
      period,
    ]);
    await pool.query(`DELETE FROM payroll_payslip_pages WHERE client_id = $1 AND period = $2`, [clientId, period]);

    await pool.query(
      `INSERT INTO payroll_payslip_uploads (id, client_id, period, original_filename, stored_filename, sha256, page_count, uploaded_by, active)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, TRUE)`,
      [uploadId, clientId, period, params.originalFilename, storedName, sha, pageCount, params.uploadedBy]
    );

    const pages: PayslipPageRow[] = [];
    for (let i = 0; i < pageCount; i++) {
      const text = pageTexts[i] || '';
      const parsed = parsePayslipText(text);
      const emp = parsed.kind === 'payslip' ? pickEmployee(text, parsed.pers_no, employees) : null;

      let payoutType = parsed.payout_type;
      let payoutLast4 = parsed.payout_last4;
      if (emp && !payoutType && emp.iban) {
        payoutType = 'bank';
        payoutLast4 = emp.iban.slice(-4);
      }

      const baseName = emp ? safeSegment(emp.name) : `Seite_${i + 1}`;
      const pageFile = `${period}_${baseName}_p${i + 1}.pdf`;
      const pagePath = path.join(dir, pageFile);
      if (tmpPagePaths[i]) fs.renameSync(tmpPagePaths[i], pagePath);
      else if (!fs.existsSync(pagePath)) fs.copyFileSync(storedPath, pagePath);

      const id = `psp_${Date.now()}_${i}_${crypto.randomBytes(2).toString('hex')}`;
      const res = await pool.query(
        `INSERT INTO payroll_payslip_pages
           (id, upload_id, client_id, period, page_no, kind, emp_id, emp_name, pers_no, gross, net,
            payout_type, payout_last4, payout_bank, file_name, assigned_by, receipt_status, visible_to_client)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
         RETURNING *`,
        [
          id,
          uploadId,
          clientId,
          period,
          i + 1,
          parsed.kind,
          emp?.id || null,
          emp?.name || null,
          parsed.pers_no,
          parsed.gross,
          parsed.net,
          payoutType,
          payoutLast4,
          parsed.payout_bank,
          pageFile,
          emp ? 'ai' : null,
          parsed.kind === 'payslip' ? 'pending' : null,
          parsed.kind === 'payslip',
        ]
      );
      const row = mapPage(res.rows[0]);
      pages.push(row);
      if (emp && parsed.kind === 'payslip') {
        copyToDrive(pagePath, params.clientName, params.clientNumber, period, `${safeSegment(emp.name)}.pdf`);
      }
      console.log(
        `[Payslips] ${clientId} ${period} page ${i + 1}: ${parsed.kind}` +
          (emp ? ` → ${emp.name}` : parsed.kind === 'payslip' ? ' → NOT ASSIGNED (manual)' : '') +
          (parsed.net !== null ? ` | net ${parsed.net.toFixed(2)}` : '')
      );
    }

    const uploadRes = await pool.query(`SELECT * FROM payroll_payslip_uploads WHERE id = $1`, [uploadId]);
    const u = uploadRes.rows[0];
    return {
      upload: {
        id: u.id,
        client_id: u.client_id,
        period: u.period,
        original_filename: u.original_filename,
        stored_filename: u.stored_filename,
        page_count: Number(u.page_count),
        uploaded_by: u.uploaded_by,
        uploaded_at: new Date(u.uploaded_at).toISOString(),
      },
      pages,
    };
  },

  async listPages(clientId: string, opts: { empId?: string; payslipsOnly?: boolean } = {}): Promise<PayslipPageRow[]> {
    await this.initTables();
    const params: any[] = [clientId];
    let sql = `SELECT * FROM payroll_payslip_pages WHERE client_id = $1`;
    if (opts.empId) {
      params.push(opts.empId);
      sql += ` AND emp_id = $${params.length}`;
    }
    if (opts.payslipsOnly) sql += ` AND kind = 'payslip'`;
    sql += ` ORDER BY period DESC, page_no ASC`;
    const res = await pool.query(sql, params);
    return res.rows.map(mapPage);
  },

  async listUploads(clientId: string): Promise<PayslipUploadRow[]> {
    await this.initTables();
    const res = await pool.query(
      `SELECT * FROM payroll_payslip_uploads WHERE client_id = $1 AND active = TRUE ORDER BY period DESC`,
      [clientId]
    );
    return res.rows.map((u: any) => ({
      id: u.id,
      client_id: u.client_id,
      period: u.period,
      original_filename: u.original_filename,
      stored_filename: u.stored_filename,
      page_count: Number(u.page_count),
      uploaded_by: u.uploaded_by,
      uploaded_at: new Date(u.uploaded_at).toISOString(),
    }));
  },

  async getPage(pageId: string): Promise<PayslipPageRow | null> {
    await this.initTables();
    const res = await pool.query(`SELECT * FROM payroll_payslip_pages WHERE id = $1`, [pageId]);
    return res.rows[0] ? mapPage(res.rows[0]) : null;
  },

  async getUpload(uploadId: string): Promise<PayslipUploadRow | null> {
    await this.initTables();
    const res = await pool.query(`SELECT * FROM payroll_payslip_uploads WHERE id = $1`, [uploadId]);
    const u = res.rows[0];
    if (!u) return null;
    return {
      id: u.id,
      client_id: u.client_id,
      period: u.period,
      original_filename: u.original_filename,
      stored_filename: u.stored_filename,
      page_count: Number(u.page_count),
      uploaded_by: u.uploaded_by,
      uploaded_at: new Date(u.uploaded_at).toISOString(),
    };
  },

  pageFilePath(page: PayslipPageRow): string {
    return path.join(payslipRoot(), safeSegment(page.client_id), safeSegment(page.period), page.file_name);
  },

  uploadFilePath(upload: PayslipUploadRow): string {
    return path.join(payslipRoot(), safeSegment(upload.client_id), safeSegment(upload.period), upload.stored_filename);
  },

  /** Manual assignment of an unrecognised page (or correction). empId '' = not an employee payslip. */
  async assignPage(params: {
    clientId: string;
    pageId: string;
    empId: string | null;
    kind?: PayslipPageKind;
    net?: number | null;
    gross?: number | null;
    clientName: string;
    clientNumber: string;
  }): Promise<PayslipPageRow> {
    const page = await this.getPage(params.pageId);
    if (!page || page.client_id !== params.clientId) throw new Error('Page not found.');
    const employees = await loadEmployees(params.clientId);
    const emp = params.empId ? employees.find((e) => e.id === params.empId) || null : null;
    if (params.empId && !emp) throw new Error('Employee not found for this client.');
    const kind: PayslipPageKind = params.kind || (emp ? 'payslip' : page.kind);
    const net = params.net !== undefined ? params.net : page.net;
    const gross = params.gross !== undefined ? params.gross : page.gross;
    let payoutType = page.payout_type;
    let payoutLast4 = page.payout_last4;
    if (emp && !payoutType && emp.iban) {
      payoutType = 'bank';
      payoutLast4 = emp.iban.slice(-4);
    }
    const res = await pool.query(
      `UPDATE payroll_payslip_pages
         SET emp_id = $2, emp_name = $3, kind = $4, net = $5, gross = $6, payout_type = $7, payout_last4 = $8,
             assigned_by = $9, visible_to_client = $10,
             receipt_status = CASE WHEN $4 = 'payslip' THEN COALESCE(receipt_status, 'pending') ELSE NULL END
       WHERE id = $1 RETURNING *`,
      [
        page.id,
        emp?.id || null,
        emp?.name || null,
        kind,
        net,
        gross,
        payoutType,
        payoutLast4,
        emp ? 'manual' : null,
        kind === 'payslip' && !!emp,
      ]
    );
    const updated = mapPage(res.rows[0]);
    if (emp && kind === 'payslip') {
      const src = this.pageFilePath(updated);
      if (fs.existsSync(src)) copyToDrive(src, params.clientName, params.clientNumber, updated.period, `${safeSegment(emp.name)}.pdf`);
    }
    return updated;
  },

  /** Pure: finds the payslip page for a bank transaction (amount = -net, same month, employee name in text). */
  findPageForBankEntry(pages: PayslipPageRow[], entry: BankEntryLite): PayslipPageRow | null {
    if (!(entry.amount < 0)) return null;
    const hits = pages.filter(
      (p) =>
        p.kind === 'payslip' &&
        p.emp_id &&
        p.net !== null &&
        p.period === entry.month_key &&
        Math.abs(Math.abs(entry.amount) - p.net) < 0.005 &&
        textHasEmployee(entry.text, p.emp_name)
    );
    return hits.length === 1 ? hits[0] : null;
  },

  /** Pure: is this bank line a salary payment (salary word or employee name in the text)? */
  isSalaryLine(entry: BankEntryLite, employeeNames: string[]): boolean {
    if (!(entry.amount < 0)) return false;
    if (SALARY_TEXT_RE.test(entry.text)) return true;
    return employeeNames.some((n) => {
      const toks = nameTokens(n);
      if (toks.length < 2) return false;
      const norm = ` ${normalizeName(entry.text)} `;
      return toks.every((t) => norm.includes(` ${t} `));
    });
  },

  async employeeNames(clientId: string): Promise<string[]> {
    return (await loadEmployees(clientId)).map((e) => e.name).filter(Boolean);
  },

  /**
   * Matches all pending payslips of a client against bank transactions (given) and the cash book (DB).
   * Saves the result on the page (filed / pending). Returns the pages after matching.
   */
  async matchReceipts(clientId: string, bankEntries: BankEntryLite[]): Promise<PayslipPageRow[]> {
    await this.initTables();
    const pages = await this.listPages(clientId, { payslipsOnly: true });
    for (const p of pages) {
      if (!p.emp_id || p.net === null) continue;
      let found: { source: 'bank' | 'cash'; ref: string; date: string; label: string } | null = null;

      const bankHit = bankEntries.find((b) => this.findPageForBankEntry([p], b) !== null);
      if (bankHit) {
        found = {
          source: 'bank',
          ref: bankHit.id,
          date: bankHit.date,
          label: `${bankHit.account_label || 'Bank'} · ${fmtDdMm(bankHit.date)}`,
        };
      } else {
        const [y, m] = p.period.split('-').map(Number);
        try {
          const cash = await pool.query(
            `SELECT id, title, description, amount, entry_date FROM cash_entries
              WHERE client_id = $1 AND year = $2 AND month = $3 AND is_income = FALSE
                AND ABS(ABS(amount) - $4) < 0.005`,
            [clientId, y, m, p.net]
          );
          const cashHit = cash.rows.find((c: any) => textHasEmployee(`${c.title || ''} ${c.description || ''}`, p.emp_name));
          if (cashHit) {
            found = {
              source: 'cash',
              ref: String(cashHit.id),
              date: String(cashHit.entry_date || ''),
              label: `cash book · ${fmtDdMm(String(cashHit.entry_date || ''))}`,
            };
          }
        } catch (err: any) {
          console.warn('[Payslips] cash match failed:', err?.message || err);
        }
      }

      const newStatus: PayslipReceiptStatus = found ? 'filed' : 'pending';
      const changed =
        p.receipt_status !== newStatus ||
        (found && (p.receipt_ref !== found.ref || p.receipt_source !== found.source));
      if (changed) {
        await pool.query(
          `UPDATE payroll_payslip_pages SET receipt_status = $2, receipt_source = $3, receipt_ref = $4, receipt_date = $5, receipt_label = $6 WHERE id = $1`,
          [p.id, newStatus, found?.source || null, found?.ref || null, found?.date || null, found?.label || null]
        );
        p.receipt_status = newStatus;
        p.receipt_source = found?.source || null;
        p.receipt_ref = found?.ref || null;
        p.receipt_date = found?.date || null;
        p.receipt_label = found?.label || null;
        if (found) {
          console.log(`[Payslips] receipt filed: ${p.emp_name} ${p.period} net ${p.net.toFixed(2)} → ${found.source} ${found.ref}`);
        }
      }
    }
    return pages;
  },
};
