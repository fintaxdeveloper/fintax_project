/**
 * Reads an invoice PDF (Admin → Invoices → drag & drop) and pulls out the key fields:
 * recipient name, issuer, IBAN (+ BIC), phone, e-mail, total amount, invoice date, due date,
 * invoice number and customer number.
 *
 * Text comes from ocrService (digital PDF text first, Tesseract for scans). Parsing is pure
 * rule-based (no AI needed, works on the live server with ENABLE_AI=false).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { ocrService } from './ocrService.js';

export interface InvoicePdfFields {
  name: string | null;
  issuer: string | null;
  iban: string | null;
  /** false = IBAN printed after an "IBAN" label but its check digits are wrong (typo / sample invoice) */
  iban_valid: boolean | null;
  bic: string | null;
  phone: string | null;
  email: string | null;
  amount: number | null;
  currency: string;
  invoice_date: string | null;
  due_date: string | null;
  invoice_number: string | null;
  customer_number: string | null;
}

export interface InvoicePdfReadResult {
  fields: InvoicePdfFields;
  source: string;
  text_chars: number;
  /** first part of the text, used by the admin UI to match the client by name */
  text: string;
}

// ───────────────────────── helpers ─────────────────────────

const IBAN_LENGTHS: Record<string, number> = {
  DE: 22, AT: 20, CH: 21, LI: 21, NL: 18, BE: 16, LU: 20, FR: 27, IT: 27, ES: 24, PT: 25,
  GB: 22, IE: 22, PL: 28, CZ: 24, DK: 18, SE: 24, NO: 15, FI: 18, AE: 23, PK: 24, TR: 26,
};

function ibanIsValid(iban: string): boolean {
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return false;
  const re = iban.slice(4) + iban.slice(0, 4);
  let rem = 0;
  for (const ch of re) {
    const v = /[A-Z]/.test(ch) ? String(ch.charCodeAt(0) - 55) : ch;
    for (const d of v) rem = (rem * 10 + Number(d)) % 97;
  }
  return rem === 1;
}

function formatIban(iban: string): string {
  return iban.replace(/(.{4})/g, '$1 ').trim();
}

/** Finds the first valid IBAN (mod-97 checked). Tolerates spaces and OCR O/0 mix-ups in the digit part. */
/** IBAN written after an "IBAN" label, even if the mod-97 check fails (shown with a warning, never trusted silently). */
export function findLabeledIban(text: string): string | null {
  const m = text.toUpperCase().match(/\bIBAN\b\s*[:.]?\s*([A-Z]{2}\s?[\dO]{2}(?:\s?[A-Z0-9]{2,4}){3,8})/);
  if (!m) return null;
  let compact = m[1].replace(/\s+/g, '');
  compact = compact.slice(0, 2) + compact.slice(2).replace(/O/g, '0');
  const want = IBAN_LENGTHS[compact.slice(0, 2)];
  if (want) {
    if (compact.length < want) return null;
    compact = compact.slice(0, want);
  }
  return compact.length >= 15 ? formatIban(compact) : null;
}

export function findIban(text: string): string | null {
  const up = text.toUpperCase();
  // check digits may come out of OCR as O (DEO2 …); fixed below and checked with mod-97
  const re = /\b([A-Z]{2}\s?[\dO]{2}(?:\s?[A-Z0-9]{2,4}){3,8})/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(up))) {
    const compact = m[1].replace(/\s+/g, '');
    const cc = compact.slice(0, 2);
    const want = IBAN_LENGTHS[cc];
    const tries: string[] = [];
    if (want) {
      if (compact.length >= want) tries.push(compact.slice(0, want));
    } else {
      for (let len = Math.min(compact.length, 34); len >= 15; len--) tries.push(compact.slice(0, len));
    }
    for (const t of tries) {
      if (ibanIsValid(t)) return formatIban(t);
      // OCR: letter O / I / L instead of 0 / 1 (numeric-only IBANs like DE, AT); mod-97 decides
      const fixed = t.slice(0, 2) + t.slice(2, 4).replace(/O/g, '0') + t.slice(4).replace(/O/g, '0');
      if (fixed !== t && ibanIsValid(fixed)) return formatIban(fixed);
      const fixed2 = t.slice(0, 2) + t.slice(2).replace(/O/g, '0').replace(/[IL]/g, '1');
      if (fixed2 !== t && fixed2 !== fixed && ibanIsValid(fixed2)) return formatIban(fixed2);
    }
  }
  return null;
}

export function findBic(text: string): string | null {
  const m = text.match(/\b(?:BIC|SWIFT(?:[- ]?Code)?)\s*[:.]?\s*([A-Z]{4}[A-Z]{2}[A-Z0-9]{2}(?:[A-Z0-9]{3})?)\b/i);
  return m ? m[1].toUpperCase() : null;
}

export function findEmail(text: string): string | null {
  const m = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  return m ? m[0] : null;
}

function cleanPhone(raw: string): string | null {
  let p = raw.replace(/[|·•,;]+.*$/, '').trim();
  p = p.replace(/[\s\-/.()]+$/, '');
  const digits = p.replace(/\D/g, '');
  if (digits.length < 6 || digits.length > 16) return null;
  return p.replace(/\s{2,}/g, ' ');
}

export function findPhone(text: string): string | null {
  const lines = text.split(/\n/);
  const label = /(?:^|[\s|·•,])(?:Tel(?:efon)?|Phone|Fon|Mobil(?:e)?|Handy|Mob|Telephone|T)\s*[.:]{0,2}\s*(\+?\(?\d[\d\s/().\-]{5,})/i;
  for (const line of lines) {
    if (/\bfax\b/i.test(line) && !/\b(tel|phone|fon|mobil)/i.test(line)) continue;
    const m = line.match(label);
    if (m) {
      const p = cleanPhone(m[1]);
      if (p) return p;
    }
  }
  // fallback: international number (+49 30 1234567) that is not part of an IBAN
  for (const line of lines) {
    if (/IBAN|BIC/i.test(line)) continue;
    const m = line.match(/(\+\d{1,3}[\s\-/]?\(?\d{1,5}\)?[\d\s\-/]{4,})/);
    if (m) {
      const p = cleanPhone(m[1]);
      if (p) return p;
    }
  }
  return null;
}

/** "1.234,56" / "1,234.56" / "1234,56" / "1 234,56" → 1234.56 */
export function parseAmount(raw: string): number | null {
  let s = raw.replace(/[€$\s\u00a0]|EUR|USD|AED/gi, '').trim();
  if (!s) return null;
  const neg = /^-|-$/.test(s);
  s = s.replace(/-/g, '');
  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  if (lastComma > lastDot) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(/,/g, '');
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return neg ? -n : n;
}

/** Money values on one line (always 2 decimals; dates like 16.12.2026 are not taken). */
function amountsOnLine(line: string): number[] {
  const out: number[] = [];
  const re = /(?<![\d.,])(-?\d{1,3}(?:[.\s\u00a0]\d{3})+,\d{2}|-?\d{1,3}(?:,\d{3})+\.\d{2}|-?\d+[.,]\d{2})(?![.,]?\d)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) {
    const v = parseAmount(m[1]);
    if (v !== null && Math.abs(v) < 10_000_000) out.push(v);
  }
  return out;
}

const TOTAL_STRONG =
  /(gesamtbetrag|rechnungsbetrag|zahlbetrag|zu\s*zahlen|endbetrag|gesamtsumme|bruttobetrag|summe\s*brutto|brutto\s*gesamt|gesamt\s*brutto|total\s*amount|amount\s*due|total\s*due|balance\s*due|grand\s*total|total\s*\(?gross|invoice\s*total|offener\s*betrag)/i;
const TOTAL_WEAK = /(gesamt|total|brutto|summe|betrag|amount)/i;
const NOT_TOTAL = /(netto|\bnet\b|zwischensumme|subtotal|mwst|ust\b|umsatzsteuer|vat|tax|steuer|rabatt|skonto|discount|einzelpreis|unit\s*price)/i;

export function findTotal(text: string): number | null {
  const lines = text.split(/\n/).map((l) => l.trim());
  let best: { score: number; value: number; idx: number } | null = null;
  lines.forEach((line, i) => {
    let score = 0;
    if (TOTAL_STRONG.test(line)) score = 100;
    else if (TOTAL_WEAK.test(line) && !NOT_TOTAL.test(line)) score = 60;
    if (!score) return;
    let vals = amountsOnLine(line);
    if (vals.length === 0 && lines[i + 1]) vals = amountsOnLine(lines[i + 1]);
    if (vals.length === 0) return;
    const value = vals[vals.length - 1];
    if (value <= 0) return;
    // later "total" lines win over earlier ones with the same score (the final total is at the bottom)
    if (!best || score > best.score || (score === best.score && (value > best.value || i > best.idx))) {
      best = { score, value, idx: i };
    }
  });
  if (best) return (best as { value: number }).value;
  // fallback: biggest amount next to a currency sign
  let max: number | null = null;
  for (const line of lines) {
    if (!/€|EUR/i.test(line)) continue;
    for (const v of amountsOnLine(line)) if (v > 0 && (max === null || v > max)) max = v;
  }
  return max;
}

const MONTHS: Record<string, number> = {
  januar: 1, jan: 1, january: 1, februar: 2, feb: 2, february: 2, märz: 3, maerz: 3, marz: 3, mär: 3, mar: 3, march: 3,
  april: 4, apr: 4, mai: 5, may: 5, juni: 6, jun: 6, june: 6, juli: 7, jul: 7, july: 7, august: 8, aug: 8,
  september: 9, sep: 9, sept: 9, oktober: 10, okt: 10, october: 10, oct: 10, november: 11, nov: 11,
  dezember: 12, dez: 12, december: 12, dec: 12,
};

function isoDate(y: number, m: number, d: number): string | null {
  if (y < 100) y += 2000;
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** All dates on a line, in order, as YYYY-MM-DD. */
export function datesOnLine(line: string): string[] {
  const found: { pos: number; iso: string }[] = [];
  const push = (pos: number, iso: string | null) => {
    if (iso) found.push({ pos, iso });
  };
  let m: RegExpExecArray | null;
  const reDmy = /(?<!\d)(\d{1,2})[./](\d{1,2})[./](\d{4}|\d{2})(?!\d)/g;
  while ((m = reDmy.exec(line))) push(m.index, isoDate(Number(m[3]), Number(m[2]), Number(m[1])));
  const reIso = /(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/g;
  while ((m = reIso.exec(line))) push(m.index, isoDate(Number(m[1]), Number(m[2]), Number(m[3])));
  const reDMonY = /(?<!\d)(\d{1,2})\.?\s+([A-Za-zäÄ]{3,9})\.?\s+(\d{4})(?!\d)/g;
  while ((m = reDMonY.exec(line))) {
    const mon = MONTHS[m[2].toLowerCase()];
    if (mon) push(m.index, isoDate(Number(m[3]), mon, Number(m[1])));
  }
  const reMonDY = /\b([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})(?!\d)/g;
  while ((m = reMonDY.exec(line))) {
    const mon = MONTHS[m[1].toLowerCase()];
    if (mon) push(m.index, isoDate(Number(m[3]), mon, Number(m[2])));
  }
  return found.sort((a, b) => a.pos - b.pos).map((f) => f.iso);
}

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const INVOICE_DATE_LABEL =
  /(rechnungsdatum|datum\s*der\s*rechnung|ausstellungsdatum|belegdatum|leistungsdatum|invoice\s*date|date\s*of\s*issue|issue\s*date|^\s*datum\b|^\s*date\b)/i;
const DUE_DATE_LABEL =
  /(fällig|faellig|fälligkeit|zahlbar\s*bis|zahlungsziel|bitte\s*(?:zahlen|überweisen)[^\n]*bis|spätestens|due\s*date|payable\s*(?:by|until)|payment\s*due|due\s*on|pay\s*by)/i;

export function findDates(text: string): { invoice_date: string | null; due_date: string | null } {
  const lines = text.split(/\n/).map((l) => l.trim());
  let invoiceDate: string | null = null;
  let dueDate: string | null = null;
  const firstDateNear = (i: number): string | null => {
    const here = datesOnLine(lines[i]);
    if (here.length) return here[0];
    const next = lines[i + 1] ? datesOnLine(lines[i + 1]) : [];
    return next.length ? next[0] : null;
  };
  lines.forEach((line, i) => {
    if (!dueDate && DUE_DATE_LABEL.test(line)) dueDate = firstDateNear(i);
    if (!invoiceDate && INVOICE_DATE_LABEL.test(line) && !DUE_DATE_LABEL.test(line)) invoiceDate = firstDateNear(i);
  });
  if (!invoiceDate) {
    for (const line of lines) {
      const d = datesOnLine(line);
      if (d.length) {
        invoiceDate = d[0];
        break;
      }
    }
  }
  // "Zahlungsziel 14 Tage" / "innerhalb von 14 Tagen" / "within 14 days" / "net 30"
  if (!dueDate && invoiceDate) {
    const m =
      text.match(/(?:innerhalb\s*(?:von)?|zahlungsziel\s*:?|binnen|within|net)\s*(\d{1,3})\s*(?:tage|tagen|days)?/i) ||
      text.match(/(\d{1,3})\s*(?:tage|tagen|days)\s*(?:netto|net|nach|after)/i);
    const days = m ? Number(m[1]) : 0;
    if (days > 0 && days <= 120) dueDate = addDays(invoiceDate, days);
  }
  if (dueDate && invoiceDate && dueDate < invoiceDate) dueDate = null;
  return { invoice_date: invoiceDate, due_date: dueDate };
}

export function findInvoiceNumber(text: string): string | null {
  const m = text.match(
    /(?:rechnungs?\s*-?\s*(?:nr|nummer|no)\.?|rechnung\s*nr\.?|re\.?\s*-?\s*nr\.?|invoice\s*(?:no|number|nr|#)\.?|invoice\s*#)\s*[:#]?\s*([A-Z0-9][A-Z0-9\-/_.]{2,30})/i
  );
  if (!m) return null;
  return m[1].replace(/[.\-/]+$/, '');
}

export function findCustomerNumber(text: string): string | null {
  const m = text.match(
    /(?:kunden\s*-?\s*(?:nr|nummer)\.?|kd\.?\s*-?\s*nr\.?|mandanten\s*-?\s*(?:nr|nummer)\.?|customer\s*(?:no|number|id|nr)\.?|client\s*(?:no|number|id)\.?)\s*[:#]?\s*([A-Z0-9][A-Z0-9\-/]{0,20})/i
  );
  return m ? m[1] : null;
}

const COMPANY_FORM =
  /\b(GmbH(?:\s*&\s*Co\.?\s*KG)?|UG(?:\s*\(haftungsbeschränkt\))?|AG|KG|OHG|GbR|PartG|e\.\s?K\.|e\.\s?V\.|mbH|Ltd\.?|Limited|LLC|L\.L\.C\.|Inc\.?|FZE|FZCO|FZ-LLC|LLP|SE|S\.?A\.?|B\.?V\.?|Consulting|Steuerberatung)\b/i;
const RECIPIENT_LABEL =
  /^(?:rechnungsempfänger|rechnungsempfaenger|empfänger|rechnung\s*an|an|kunde|auftraggeber|bill\s*to|billed\s*to|invoice\s*to|sold\s*to|customer|client)\b\s*:?\s*(.*)$/i;
const SALUTATION = /^(herr|frau|firma|mr\.?|mrs\.?|ms\.?|z\.?\s*hd\.?|attn\.?)\s*$/i;

function looksLikeName(line: string): boolean {
  if (!line || line.length < 3 || line.length > 80) return false;
  if (/@|www\.|https?:/i.test(line)) return false;
  // \b: keywords only at the start of a word ("Muster" must not match "USt")
  if (/\b(?:IBAN|BIC|USt|Steuer|Tel|Fax|Seite|Page|Rechnung|Invoice|Datum|Date|Betrag|Summe|Total|Pos\.?|Menge)/i.test(line)) return false;
  if (/\b\d{5}\b/.test(line)) return false; // PLZ + Ort
  if (/(str\.|straße|strasse|weg|platz|allee|street|road|\bstr\b)\s*\d/i.test(line)) return false;
  const letters = line.replace(/[^A-Za-zÄÖÜäöüß]/g, '').length;
  return letters >= 3 && letters / line.length > 0.55;
}

/** Name only: drop salutation and anything from a right-hand column ("… Kunden-Nr.: 731"). */
function stripSalutation(line: string): string {
  return line
    .replace(/^(herr|frau|firma|mr\.?|mrs\.?|ms\.?)\s+/i, '')
    .replace(/\s+(?:kunden|kd\.?|mandanten|rechnungs|rechnung|re\.?\s*-?\s*nr|datum|date|invoice|customer|seite|page|tel|fax|ust|steuer)\b.*$/i, '')
    .trim();
}

export function findNames(text: string): { name: string | null; issuer: string | null } {
  // layout text: columns are separated by 3+ spaces → the address window is the left column
  const lines = text
    .split(/\n/)
    .map((l) => l.trim().split(/\s{3,}/)[0].replace(/\s{2,}/g, ' ').trim())
    .filter(Boolean);
  let issuer: string | null = null;
  let name: string | null = null;
  let senderIdx = -1;

  // 1) DIN 5008 sender line above the address window: "Firma GmbH · Straße 1 · 12345 Ort"
  for (let i = 0; i < Math.min(lines.length, 40); i++) {
    const l = lines[i];
    if (/[·•|]|\s-\s/.test(l) && /\b\d{5}\b/.test(l)) {
      const first = l.split(/\s*[·•|]\s*|\s-\s/)[0].trim();
      if (first && looksLikeName(first)) {
        issuer = first;
        senderIdx = i;
        break;
      }
    }
  }

  // 2) explicit label: "Rechnungsempfänger:", "Bill to:"
  for (let i = 0; i < lines.length && !name; i++) {
    const m = lines[i].match(RECIPIENT_LABEL);
    if (!m) continue;
    const rest = m[1].trim();
    if (rest && looksLikeName(stripSalutation(rest))) {
      name = stripSalutation(rest);
      break;
    }
    for (let j = i + 1; j < Math.min(lines.length, i + 4); j++) {
      if (SALUTATION.test(lines[j])) continue;
      if (looksLikeName(stripSalutation(lines[j]))) {
        name = stripSalutation(lines[j]);
        break;
      }
    }
  }

  // 3) first name-like line after the sender line (address window)
  if (!name && senderIdx >= 0) {
    for (let j = senderIdx + 1; j < Math.min(lines.length, senderIdx + 6); j++) {
      if (SALUTATION.test(lines[j])) continue;
      if (looksLikeName(stripSalutation(lines[j]))) {
        name = stripSalutation(lines[j]);
        break;
      }
    }
  }

  // 4) company-form lines: the one that is not the issuer
  const companies = lines.filter((l) => COMPANY_FORM.test(l) && looksLikeName(l));
  if (!issuer && companies.length) {
    // the issuer usually repeats (header + footer) or sits next to the bank details
    const counts = new Map<string, number>();
    companies.forEach((c) => counts.set(c, (counts.get(c) || 0) + 1));
    const repeated = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    if (repeated && repeated[1] > 1) issuer = repeated[0];
  }
  if (!name) {
    const other = companies.find((c) => c !== issuer);
    if (other) name = stripSalutation(other);
  }
  if (!issuer && companies.length && companies[0] !== name) issuer = companies[0];
  if (name && issuer && name.toLowerCase() === issuer.toLowerCase()) name = null;
  return { name, issuer };
}

export function parseInvoiceText(text: string): InvoicePdfFields {
  const t = String(text || '').replace(/\r/g, '').replace(/\f/g, '\n');
  const { name, issuer } = findNames(t);
  const validIban = findIban(t);
  const looseIban = validIban ? null : findLabeledIban(t);
  const { invoice_date, due_date } = findDates(t);
  return {
    name,
    issuer,
    iban: validIban ?? looseIban,
    iban_valid: validIban ? true : looseIban ? false : null,
    bic: findBic(t),
    phone: findPhone(t),
    email: findEmail(t),
    amount: findTotal(t),
    currency: /\$|USD/.test(t) && !/€|EUR/.test(t) ? 'USD' : 'EUR',
    invoice_date,
    due_date,
    invoice_number: findInvoiceNumber(t),
    customer_number: findCustomerNumber(t),
  };
}

/**
 * Some PDFs have a broken cross-reference table ("bad XRef entry"): pdf-parse then reads nothing.
 * pdf-lib can still load them; it writes a clean COPY to the temp folder (the original file is not touched).
 */
async function repairPdfCopy(filePath: string): Promise<string | null> {
  try {
    const modName = 'pdf-lib';
    const lib: any = await import(modName);
    const doc = await lib.PDFDocument.load(fs.readFileSync(filePath), { ignoreEncryption: true, throwOnInvalidObject: false });
    const out = path.join(os.tmpdir(), `fintax_inv_repair_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.pdf`);
    fs.writeFileSync(out, Buffer.from(await doc.save({ useObjectStreams: false })));
    return out;
  } catch (err: any) {
    console.warn('[Invoice reader] PDF could not be repaired:', err?.message || err);
    return null;
  }
}

export async function readInvoicePdf(filePath: string, mimeType = 'application/pdf'): Promise<InvoicePdfReadResult> {
  let pages = await ocrService.extractPages(filePath, mimeType);
  let text = pages.map((p) => p.text || '').join('\n\f\n');
  if (mimeType === 'application/pdf' && text.trim().length < 20) {
    const fixed = await repairPdfCopy(filePath);
    if (fixed) {
      try {
        const retry = await ocrService.extractPages(fixed, mimeType);
        const retryText = retry.map((p) => p.text || '').join('\n\f\n');
        if (retryText.trim().length > text.trim().length) {
          console.log(`[Invoice reader] read after repairing the PDF structure (${retryText.length} chars)`);
          pages = retry;
          text = retryText;
        }
      } finally {
        try {
          fs.unlinkSync(fixed);
        } catch {
          // ignore cleanup error
        }
      }
    }
  }
  const source = pages.find((p) => p.text)?.source || 'none';
  return {
    fields: parseInvoiceText(text),
    source,
    text_chars: text.length,
    text: text.slice(0, 6000),
  };
}
