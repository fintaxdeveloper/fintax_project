import { ocrService } from './ocrService.js';
import { extractPdfTextRaw } from './pdfRawText.js';
import { ollamaClient } from './ollamaClient.js';
import { getCashCategories } from './cashEntryService.js';
import { BookingItem, ExtractedInvoiceData } from '../types/document.js';

/**
 * KASSENBUCH (cash book) uploads in the Kassebelege drop zone.
 *
 * Pipeline (same idea as the rest of FinTax):
 *   1. OCR reads      -> ocrService.extractPages (digital PDF text first, Tesseract for scans / photos)
 *   2. Rules          -> deterministic table parser (FinTax / standard Kassenbuch layout)
 *   3. Qwen (Ollama)  -> only when the rules cannot read the layout: turns the OCR text of ANY
 *                        list / table / handwritten Kassenbuch into rows (JSON)
 *   4. Rules decide   -> account + BU from config/cash_categories.json (never free text from the AI)
 *   5. Validation     -> Anfangsbestand + Summe = Endbestand, dates inside the month; anything
 *                        uncertain becomes a review question instead of a silent booking
 *
 * A single receipt (one Beleg) returns null -> the normal receipt path (OCR + Qwen) handles it.
 */

type KbRow = {
  day: number;
  month: number;
  belegNr: string;
  text: string;
  direction: 'in' | 'out';
  amount: number;
  account?: string;
  bu?: string;
  categoryKey?: string;
  question?: string;
};

const round2 = (n: number) => Math.round(n * 100) / 100;
const parseDe = (s: string) => Number(String(s).replace(/\s/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));

const DATE_RE = /\b(\d{1,2})\.(\d{1,2})\.(\d{2,4})?/;
const AMOUNT_RE = /[+-]?\s?\d{1,3}(?:\.\d{3})*,\d{2}\b|[+-]?\s?\d+,\d{2}\b/;

const MONTH_WORDS: Record<string, number> = {
  januar: 1, january: 1, jan: 1, februar: 2, february: 2, feb: 2, 'märz': 3, maerz: 3, march: 3, mar: 3, 'mär': 3,
  april: 4, apr: 4, mai: 5, may: 5, juni: 6, june: 6, jun: 6, juli: 7, july: 7, jul: 7, august: 8, aug: 8,
  september: 9, sept: 9, sep: 9, oktober: 10, october: 10, okt: 10, oct: 10, november: 11, nov: 11,
  dezember: 12, december: 12, dez: 12, dec: 12,
};

/**
 * Amounts in one line, in German ("2.975,00") or English ("2,975.00") format. Also works when the PDF text
 * layer glues the columns together ("2,500.00475.002,975.00" -> 2500, 475, 2975): every amount ends with
 * exactly two decimals, so the next amount starts right after them.
 */
const EN_AMOUNTS = /\d{1,3}(?:,\d{3})+\.\d{2}(?!\d)|\d+\.\d{2}(?!\d)|\d{1,3}(?:,\d{3})+\.\d{2}|\d+\.\d{2}/g;
const DE_AMOUNTS = /\d{1,3}(?:\.\d{3})+,\d{2}(?!\d)|\d+,\d{2}(?!\d)|\d{1,3}(?:\.\d{3})+,\d{2}|\d+,\d{2}/g;
const LIST_DATE = /(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})?(?!\d)/;

function amountsIn(line: string, format: 'de' | 'en'): number[] {
  const clean = line.replace(new RegExp(LIST_DATE.source, 'g'), ' ');
  const re = format === 'en' ? EN_AMOUNTS : DE_AMOUNTS;
  const out: number[] = [];
  for (const m of clean.matchAll(re)) {
    const v = format === 'en' ? Number(m[0].replace(/,/g, '')) : parseDe(m[0]);
    if (Number.isFinite(v)) out.push(round2(v));
  }
  return out;
}

/** Net + VAT = Gross on the last three amounts of a line. */
function tripleOk(a: number[]): boolean {
  if (a.length < 3) return false;
  const [net, vat, gross] = a.slice(-3);
  return gross > 0 && Math.abs(round2(net + vat) - gross) <= 0.02;
}

type ListParse = {
  rows: (KbRow & { year?: number; net?: number; vat?: number })[];
  totals: { in?: number; out?: number };
  issues: string[];
};

/** Expense keywords -> fixed cash category keys (config/cash_categories.json). Unknown -> review. */
function guessExpenseCategory(text: string): string | undefined {
  const l = text.toLowerCase();
  if (/\b(shell|aral|esso|jet|avia|total|tankstelle|fuel|diesel|benzin|kraftstoff|super\s*95)\b/.test(l)) return 'fuel_car';
  if (/(restaurant|caf[eé]|bistro|bewirtung|business\s+meeting|business\s+lunch|meal)/.test(l)) return 'meal_business';
  if (/(hotel|übernacht|uebernacht|overnight)/.test(l)) return 'hotel_overnight';
  if (/(deutsche\s+bahn|\bdb\b|taxi|travel|reise|flug|ticket|fahrkarte)/.test(l)) return 'travel';
  if (/(\bpost\b|porto|dhl|briefmarke|postage)/.test(l)) return 'postage';
  return undefined;
}

/**
 * Step 2b: lists with section headings ("1. Einnahmen / Income" ... "2. Ausgaben / Expenses"), one dated line per
 * transaction and a TOTAL / Summe line per section. The heading decides income vs. expense, the last amount of a
 * line is the gross amount, TOTAL lines are never bookings but are used to check the sum of the rows.
 */
function parseSectionedList(text: string): ListParse | null {
  const lines = text.split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const headingIn = /\b(einnahmen|income|erl(?:ö|oe)se|umsatzerl(?:ö|oe)se)\b/i;
  const headingOut = /\b(ausgaben|expenses?|aufwendungen|betriebsausgaben)\b/i;
  const totalWord = /\b(total|summe|gesamt|zwischensumme|übertrag|uebertrag|saldo|difference|differenz)\b/i;

  // Which number format does the document use? Count lines whose last three amounts add up.
  let enOk = 0;
  let deOk = 0;
  for (const l of lines) {
    if (tripleOk(amountsIn(l, 'en'))) enOk++;
    if (tripleOk(amountsIn(l, 'de'))) deOk++;
  }
  const format: 'de' | 'en' = enOk > deOk ? 'en' : 'de';

  let section: 'in' | 'out' | undefined;
  let sawHeading = false;
  const rows: ListParse['rows'] = [];
  const totals: ListParse['totals'] = {};
  const issues: string[] = [];

  for (const line of lines) {
    const dm = line.match(LIST_DATE);
    const amounts = amountsIn(line, format);
    const isTotal = totalWord.test(line);

    if (!dm && amounts.length === 0) {
      const inHit = headingIn.test(line);
      const outHit = headingOut.test(line);
      if (inHit !== outHit) {
        section = inHit ? 'in' : 'out';
        sawHeading = true;
      }
      continue;
    }
    if (isTotal) {
      if (section && amounts.length > 0 && totals[section] === undefined && !dm) totals[section] = amounts[amounts.length - 1];
      continue;
    }
    if (!dm || amounts.length === 0 || !section) continue;

    const gross = amounts[amounts.length - 1];
    if (!(gross > 0)) continue;
    const triple = amounts.length >= 3 ? amounts.slice(-3) : undefined;
    const noDate = line.replace(LIST_DATE, ' ');
    const ref = (noDate.match(/(?:^|[^A-Za-z])((?:RE|ER|RG|R|INV|RECH)[-\s]?\d{2,4}[-/]\d{1,6})(?!\d)/i) || [])[1];
    let desc = noDate
      .replace(ref || '\u0000', ' ')
      .replace(format === 'en' ? EN_AMOUNTS : DE_AMOUNTS, ' ')
      .replace(/€|EUR/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!desc) desc = ref || 'Beleg';

    const yRaw = dm[3] ? Number(dm[3]) : undefined;
    const row: ListParse['rows'][number] = {
      day: Number(dm[1]),
      month: Number(dm[2]),
      year: yRaw === undefined ? undefined : yRaw < 100 ? 2000 + yRaw : yRaw,
      belegNr: (ref || `K-${101 + rows.length}`).slice(0, 12),
      text: (ref ? `${desc} (${ref})` : desc).slice(0, 60),
      direction: section,
      amount: gross,
      ...(triple ? { net: triple[0], vat: triple[1] } : {}),
    };
    if (triple && !tripleOk(triple)) {
      row.question = `Zeile "${row.text}": Netto ${triple[0].toFixed(2)} + USt ${triple[1].toFixed(2)} ≠ Brutto ${gross.toFixed(2)} € – Betrag bitte prüfen.`;
    }
    if (section === 'in') {
      const vatRate = row.net && row.vat !== undefined ? row.vat / row.net : undefined;
      row.categoryKey = vatRate !== undefined && Math.abs(vatRate - 0.19) < 0.005 ? 'daily_takings' : 'other_income_unknown';
    } else {
      row.categoryKey = guessExpenseCategory(row.text) || 'other_expense_unknown';
    }
    rows.push(row);
  }

  if (!sawHeading || rows.length < 2) return null;

  for (const dir of ['in', 'out'] as const) {
    const t = totals[dir];
    if (t === undefined) continue;
    const sum = round2(rows.filter((r) => r.direction === dir).reduce((s, r) => s + r.amount, 0));
    if (Math.abs(sum - t) > 0.05) {
      issues.push(
        `Summenprüfung ${dir === 'in' ? 'Einnahmen' : 'Ausgaben'}: gelesene Zeilen ${sum.toFixed(2)} €, Dokument zeigt ${t.toFixed(2)} € – eine Zeile fehlt oder ist falsch gelesen.`
      );
    }
  }
  return { rows, totals, issues };
}

function detectPeriod(text: string): { month?: number; year?: number } {
  const m =
    text.match(/(?:Monat|Blatt-Nr\.?|Zeitraum|Periode)\s*:?\s*(\d{1,2})\s*[/.-]\s*(\d{4})/i) ||
    text.match(/\b(\d{1,2})\s*\/\s*(20\d{2})\b/);
  if (!m) {
    // Month written as a word: "November 2024", "Nov. 2024", "Oktober 2024"
    const w = text.match(/\b([A-Za-zÄÖÜäöü]{3,9})\.?\s+(20\d{2})\b/g) || [];
    for (const hit of w) {
      const mm = hit.match(/^([A-Za-zÄÖÜäöü]{3,9})\.?\s+(20\d{2})$/);
      const month = mm ? MONTH_WORDS[mm[1].toLowerCase()] : undefined;
      if (month) return { month, year: Number(mm![2]) };
    }
    return {};
  }
  const month = Number(m[1]);
  const year = Number(m[2]);
  return month >= 1 && month <= 12 && year >= 2000 && year <= 2100 ? { month, year } : {};
}

function findBalance(text: string, label: RegExp): number | undefined {
  const m = text.match(new RegExp(`(?:${label.source})(?:\\s*\\d{1,2}\\s*\\/\\s*\\d{4})?[^\\d\\n-]{0,40}(-?\\d{1,3}(?:\\.\\d{3})*,\\d{2}|-?\\d+,\\d{2})`, 'i'));
  return m ? parseDe(m[1]) : undefined;
}

/** Step 2: deterministic parser for the standard layout "01.10. K-101 Text 8300 BU 9 +456,00 456,00". */
function parseStandardTable(text: string): KbRow[] {
  const rows: KbRow[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/\s+/g, ' ').trim();
    const head = line.match(/^(\d{2})\.(\d{2})\.?\s*(K-\d+)\s*(.*)$/);
    if (!head) continue;
    const [, dd, mm, belegNr, rest] = head;
    const body = rest.match(/^(.*?)(?<![\d.,])(\d{4,5})(?:\s*BU\s*(\d{1,2}))?\s*([+-])\s*([\d.]+,\d{2})/);
    if (!body) continue;
    const [, descRaw, account, bu, sign, amountStr] = body;
    const amount = round2(parseDe(amountStr));
    if (!(amount > 0)) continue;
    const desc = descRaw.trim();
    rows.push({
      day: Number(dd),
      month: Number(mm),
      belegNr,
      text: desc.replace(/\s*\([^)]*\)?\s*$/, '').trim() || desc || 'Kassenbeleg',
      direction: sign === '+' ? 'in' : 'out',
      amount,
      account,
      bu: bu || '',
    });
  }
  return rows;
}

/** A page is a LIST (Kassenbuch) and not a single receipt when several lines carry a date AND an amount. */
function looksLikeCashList(text: string): boolean {
  if (/kassenbuch|kassenbericht|kassen-?bestand|anfangsbestand|endbestand|einnahmen.*ausgaben/i.test(text)) return true;
  // Income / expense lists ("Einnahmen" / "Ausgaben" sections) in any number format, also with glued PDF text
  if (parseSectionedList(text)) return true;
  let datedAmountLines = 0;
  for (const line of text.split(/\r?\n/)) {
    if (DATE_RE.test(line) && AMOUNT_RE.test(line)) datedAmountLines++;
  }
  return datedAmountLines >= 4;
}

/** Step 3: Qwen reads any other layout from the OCR text. Categories are a fixed list -> account/BU come from rules. */
async function extractRowsWithQwen(text: string, period: { month?: number; year?: number }): Promise<{
  rows: KbRow[];
  opening?: number;
  closing?: number;
}> {
  if (!ollamaClient.isEnabled()) return { rows: [] };
  const categories = getCashCategories();
  const catList = categories.map((c) => `- ${c.key}: ${c.label_de} / ${c.label_en} (${c.is_income ? 'Einnahme' : 'Ausgabe'})`).join('\n');
  const prompt = [
    'Du bist ein deutscher Buchhalter. Unten steht der OCR-Text eines Kassenbuchs (Liste von Bareinnahmen und Barausgaben).',
    'Lies JEDE Zeile mit Datum und Betrag als eigene Kassenbuchung. Erfinde nichts. Ueberspringe Summen-, Uebertrags-, Anfangsbestand- und Endbestand-Zeilen.',
    'direction: "in" = Einnahme (Geld kommt in die Kasse), "out" = Ausgabe (Geld geht aus der Kasse).',
    'amount: positiver Betrag in EUR als Zahl (z.B. 1234.50).',
    'date: TT.MM.JJJJ. account: nur wenn in der Zeile ein 4- oder 5-stelliges SKR03-Konto steht, sonst leer. bu: nur wenn "BU x" in der Zeile steht.',
    'category: waehle GENAU EINEN Schluessel aus dieser Liste, oder "unknown" wenn unklar:',
    catList,
    'opening_balance / closing_balance: Anfangsbestand und Endbestand, falls im Text vorhanden.',
    period.month && period.year ? `Der Monat ist ${String(period.month).padStart(2, '0')}/${period.year}.` : '',
    '',
    'OCR-TEXT:',
    text.slice(0, 12000),
  ].join('\n');

  const schema = {
    type: 'object',
    properties: {
      opening_balance: { type: ['number', 'null'] },
      closing_balance: { type: ['number', 'null'] },
      rows: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            date: { type: 'string' },
            beleg_nr: { type: 'string' },
            text: { type: 'string' },
            direction: { type: 'string', enum: ['in', 'out'] },
            amount: { type: 'number' },
            account: { type: 'string' },
            bu: { type: 'string' },
            category: { type: 'string' },
          },
          required: ['date', 'text', 'direction', 'amount', 'category'],
        },
      },
    },
    required: ['rows'],
  };

  const resp = await ollamaClient.generateJson<any>({ prompt, format: schema, temperature: 0 });
  const rows: KbRow[] = [];
  const list: any[] = Array.isArray(resp?.rows) ? resp.rows : [];
  list.forEach((r, idx) => {
    const amount = round2(Math.abs(Number(r?.amount)));
    const dm = String(r?.date || '').match(/(\d{1,2})\.(\d{1,2})\.?(\d{2,4})?/);
    if (!(amount > 0) || !dm) return;
    const direction: 'in' | 'out' = r?.direction === 'in' ? 'in' : 'out';
    const accRaw = String(r?.account || '').replace(/\D/g, '');
    const buRaw = String(r?.bu || '').replace(/\D/g, '');
    rows.push({
      day: Number(dm[1]),
      month: Number(dm[2]),
      belegNr: String(r?.beleg_nr || '').trim() || `K-${101 + idx}`,
      text: String(r?.text || '').trim() || 'Kassenbeleg',
      direction,
      amount,
      account: /^\d{4,5}$/.test(accRaw) ? accRaw : undefined,
      bu: buRaw && buRaw.length <= 2 ? buRaw : undefined,
      categoryKey: String(r?.category || '').trim(),
    });
  });
  const num = (v: any) => (typeof v === 'number' && Number.isFinite(v) ? round2(v) : undefined);
  return { rows, opening: num(resp?.opening_balance), closing: num(resp?.closing_balance) };
}

/** Step 4: account + BU are decided by rules (printed account > fixed category map > review question). */
function resolveAccounts(rows: KbRow[]): void {
  const cats = new Map(getCashCategories().map((c) => [c.key, c]));
  for (const r of rows) {
    if (r.account) continue; // the Kassenbuch itself states the account (e.g. FinTax app export)
    const cat = r.categoryKey ? cats.get(r.categoryKey) : undefined;
    if (cat && cat.is_income === (r.direction === 'in')) {
      r.account = cat.account;
      r.bu = cat.bu || '';
      if (cat.needs_review) r.question = `Kassenbuch "${r.text}" (${r.amount.toFixed(2)} €): Kategorie "${cat.label_de}" bitte prüfen.`;
      continue;
    }
    // unknown -> provisional account + question (never a silent guess)
    r.account = r.direction === 'in' ? '8400' : '4900';
    r.bu = '';
    r.question = `Kassenbuch "${r.text}" (${r.amount.toFixed(2)} €, ${r.direction === 'in' ? 'Einnahme' : 'Ausgabe'}): SKR03-Konto unklar – bitte bestätigen.`;
  }
}

export const kassenbuchService = {
  /**
   * Returns ExtractedInvoiceData with one booking per Kassenbuch line, or null when the document is a single
   * receipt (then the normal OCR + Qwen receipt extraction stays in charge).
   */
  async extractFromDocument(
    filePath: string,
    mimeType: string,
    sourceFile: string,
    opts: { checksum?: string; year?: number; month?: number } = {}
  ): Promise<ExtractedInvoiceData | null> {
    // 1. OCR reads (digital text layer first, Tesseract for scans / photos)
    const pages = await ocrService.extractPages(filePath, mimeType, opts.checksum);
    let text = pages.map((p) => p.text || '').join('\n');
    const isPdf = mimeType === 'application/pdf' || /\.pdf$/i.test(filePath);
    if (isPdf && (!text.trim() || !looksLikeCashList(text))) {
      // pdf-parse fails on some vector PDFs (e.g. ReportLab) and they contain no image for Tesseract
      try {
        const raw = extractPdfTextRaw(filePath);
        if (raw.trim()) {
          text = raw;
          if (process.env.OCR_PRINT !== '0') console.log(`[OCR TEXT] ${sourceFile} | raw PDF text fallback | ${raw.length} chars\n${raw.slice(0, 8000)}\n[OCR TEXT END] ${sourceFile}`);
        }
      } catch (rawErr) {
        console.warn('[Kassenbuch] raw PDF text fallback failed:', rawErr);
      }
    }
    if (!text.trim()) {
      console.log(`[Kassenbuch] ${sourceFile}: kein Text lesbar -> normale Belegerkennung`);
      return null;
    }
    if (!looksLikeCashList(text)) {
      console.log(`[Kassenbuch] ${sourceFile}: keine Kassenbuch-Liste erkannt -> normale Belegerkennung`);
      return null;
    }

    const listed = parseSectionedList(text);
    if (listed) {
      const inN = listed.rows.filter((r) => r.direction === 'in').length;
      console.log(`[Kassenbuch] ${sourceFile}: Einnahmen/Ausgaben-Liste erkannt – ${inN} Einnahmen, ${listed.rows.length - inN} Ausgaben, Summen ${JSON.stringify(listed.totals)}${listed.issues.length ? ' | ' + listed.issues.join(' ') : ' | Summen OK'}`);
    }
    const detected = detectPeriod(text);
    // The document decides the month, not the month that happens to be open in the app
    let listPeriod: { month?: number; year?: number } = {};
    if (listed) {
      const freq = new Map<string, number>();
      for (const r of listed.rows) if (r.year) freq.set(`${r.year}-${r.month}`, (freq.get(`${r.year}-${r.month}`) || 0) + 1);
      const top = [...freq.entries()].sort((a, b) => b[1] - a[1])[0];
      if (top) listPeriod = { year: Number(top[0].split('-')[0]), month: Number(top[0].split('-')[1]) };
    }
    const month = detected.month || listPeriod.month || opts.month;
    const year = detected.year || listPeriod.year || opts.year;
    if (!month || !year) {
      console.log(`[Kassenbuch] ${sourceFile}: Monat/Jahr nicht erkannt -> normale Belegerkennung`);
      return null;
    }

    let opening = findBalance(text, /Anfangsbestand|Anfangssaldo|Übertrag|Uebertrag|Vortrag/);
    let closing = findBalance(text, /Endbestand|Endsaldo|Kassenbestand am Monatsende/);

    // 2. Rules: standard layout
    let rows = parseStandardTable(text);
    let source = 'rules';
    const listIssues: string[] = [];

    // 2b. Rules: income / expense list with section headings and TOTAL lines
    if (rows.length === 0 && listed) {
      rows = listed.rows;
      source = 'rules-list';
      listIssues.push(...listed.issues);
    }

    // 3. Qwen: any other layout (handwritten, other software, photo)
    if (rows.length === 0) {
      try {
        const ai = await extractRowsWithQwen(text, { month, year });
        // Sum / carry-over lines are never bookings, even when the AI returns them
        rows = ai.rows.filter((r) => !/^\s*(total|summe|gesamt|zwischensumme|übertrag|uebertrag|endbestand|anfangsbestand)\b/i.test(r.text));
        if (opening === undefined) opening = ai.opening;
        if (closing === undefined) closing = ai.closing;
        source = 'qwen';
      } catch (err) {
        console.warn('[Kassenbuch] Qwen extraction failed:', err);
        return null;
      }
    }
    if (rows.length === 0) {
      console.log(`[Kassenbuch] ${sourceFile}: keine Zeilen gelesen (${source}) -> normale Belegerkennung`);
      return null;
    }

    // 4. Rules decide account + BU
    resolveAccounts(rows);

    // 5. Validation
    const issues: string[] = [...listIssues];
    // Plausibility of a PRINTED BU key: never changed silently, but an unusual tax rate becomes a question
    const EXPECTED_BU: Record<string, { bu: string; why: string }> = {
      '4530': { bu: '9', why: 'Kraftstoff / Kfz-Kosten haben 19 % Vorsteuer (BU 9)' },
      '4540': { bu: '9', why: 'Kfz-Reparaturen haben 19 % Vorsteuer (BU 9)' },
      '4650': { bu: '9', why: 'Bewirtung im Restaurant hat 19 % Vorsteuer (BU 9)' },
    };
    for (const r of rows) {
      const exp = r.account ? EXPECTED_BU[r.account] : undefined;
      if (exp && r.bu && r.bu !== exp.bu && !r.question) {
        r.question = `Kassenbuch "${r.text}" (${r.amount.toFixed(2)} €, Konto ${r.account}): BU ${r.bu} ist ungewöhnlich – ${exp.why}. Bitte prüfen.`;
      }
    }
    for (const r of rows) {
      if (r.month !== month || r.day < 1 || r.day > 31) {
        r.question = r.question || `Kassenbuch "${r.text}": Datum ${r.day}.${r.month}. liegt nicht im Monat ${month}/${year}.`;
      }
    }
    const delta = round2(rows.reduce((s, r) => s + (r.direction === 'in' ? r.amount : -r.amount), 0));
    if (opening !== undefined && closing !== undefined && Math.abs(round2(opening + delta) - closing) > 0.05) {
      issues.push(
        `Summenprüfung: Anfangsbestand ${opening.toFixed(2)} + Bewegungen ${delta.toFixed(2)} = ${(opening + delta).toFixed(2)} €, Kassenbuch zeigt Endbestand ${closing.toFixed(2)} € – eine Zeile fehlt oder ist falsch gelesen.`
      );
    }

    const monthPadded = String(month).padStart(2, '0');
    const bookings: BookingItem[] = rows.map((r, idx) => {
      const question = r.question || (idx === 0 && issues.length > 0 ? issues.join(' ') : undefined);
      return {
        amount: r.amount,
        sh: r.direction === 'in' ? 'S' : 'H',
        konto: '1000',
        gegenkonto: r.account || (r.direction === 'in' ? '8400' : '4900'),
        buCode: r.bu || '',
        belegdatum: `${String(r.day).padStart(2, '0')}${String(r.month).padStart(2, '0')}`,
        belegfeld1: r.belegNr.slice(0, 12),
        buchungstext: r.text.slice(0, 60),
        currency: 'EUR',
        ...(question ? { reviewHint: { type: 'MISSING_BELEG_INCOMING' as const, question } } : {}),
      };
    });

    const total = round2(rows.reduce((s, r) => s + r.amount, 0));
    const lastDay = new Date(year, month, 0).getDate();
    const computedClosing = opening !== undefined ? round2(opening + delta) : undefined;
    const openQuestions = bookings.filter((b) => b.reviewHint).length;
    console.log(
      `[Kassenbuch] ${sourceFile}: ${bookings.length} Zeilen via ${source} | Anfang ${opening ?? '-'} | Ende ${closing ?? computedClosing ?? '-'} | Fragen ${openQuestions}${issues.length ? ' | ' + issues.join(' ') : ''}`
    );

    return {
      document_type: 'RECEIPT',
      supplier_name: `Kassenbuch ${monthPadded}/${year}`,
      supplier_tax_id: '',
      invoice_number: `KASSE-${year}-${monthPadded}`,
      invoice_date: `${year}-${monthPadded}-${String(lastDay).padStart(2, '0')}`,
      currency: 'EUR',
      net_amount: total,
      vat_rate_percent: 0,
      vat_amount: 0,
      total_amount: total,
      skr03_account_code: '1000',
      payment_method: 'cash',
      ...(opening !== undefined ? { opening_balance: opening } : {}),
      ...(closing !== undefined || computedClosing !== undefined ? { closing_balance: closing ?? computedClosing } : {}),
      confidence_score: source === 'rules' && issues.length === 0 ? 0.99 : 0.8,
      review_blocked: openQuestions > 0,
      review_open_issues: openQuestions,
      bookings,
      ...({ is_mobile_kassenbuch: true, kassenbuch_source: source } as any),
    } as ExtractedInvoiceData;
  },
};
