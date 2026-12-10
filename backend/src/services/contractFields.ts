/**
 * Rule-based reading of contract fields from OCR text (works without AI).
 * Reads: amount + rhythm, contract partner / customer, contract number, IBAN, subject,
 * signing date, payment method, category. Nothing is invented: unknown = ''.
 * The AI (Qwen) may fill gaps afterwards; its values are only accepted if they appear in the text.
 */
import { parseDateToken, formatDmy } from './contractExpiry.js';

export interface ContractFieldsResult {
  amount: number;
  amount_evidence: string;
  currency: string;
  rhythm: '' | 'monthly' | 'quarterly' | 'yearly';
  contract_partner: string;
  customer: string;
  contract_number: string;
  iban: string;
  bic: string;
  bank_name: string;
  total_amount: number;
  phone: string;
  email: string;
  address: string;
  website: string;
  subject: string;
  signing_date: string;
  payment_method: string;
  category: string;
}

const MONEY_RE =
  /(?:(?:€|EUR|Euro)\s*([0-9]{1,3}(?:[.\s'][0-9]{3})*(?:,[0-9]{1,2})?|[0-9]+(?:[.,][0-9]{1,2})?))|(?:([0-9]{1,3}(?:[.\s'][0-9]{3})*(?:,[0-9]{1,2})?|[0-9]+(?:[.,][0-9]{1,2})?)\s*(?:€|EUR|Euro))/gi;

const AMOUNT_KEYWORDS =
  /monatlich|mtl\.?|pro\s+monat|je\s+monat|monthly|per\s+month|a\s+month|miete|mietzins|kaltmiete|warmmiete|rate|leasingrate|beitrag|prämie|gebühr|entgelt|vergütung|honorar|preis|betrag|kosten|fee|rent|payment|price|amount|subscription|abo/i;

const NEGATIVE_KEYWORDS = /kaution|deposit|vertragsstrafe|penalty|mahngebühr|stammkapital|haftung(?!sbeschränkt)|liability|insured\s+sum|versicherungssumme|deckungssumme/i;

/** "1.234,56" / "1,234.56" / "429.00" / "429" → number */
export function parseMoney(raw: string): number {
  let s = String(raw || '').trim().replace(/[\s']/g, '');
  if (!s) return NaN;
  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  if (lastComma > lastDot) {
    // German: 1.234,56
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (lastDot > lastComma && lastComma >= 0) {
    // English: 1,234.56
    s = s.replace(/,/g, '');
  } else if (lastDot >= 0 && s.length - lastDot - 1 === 3 && !/,/.test(s)) {
    // 1.234 (thousands dot, no decimals)
    s = s.replace(/\./g, '');
  }
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN;
}

function rhythmFrom(text: string): '' | 'monthly' | 'quarterly' | 'yearly' {
  if (/vierteljährl|quartal|quarterly|per\s+quarter/i.test(text)) return 'quarterly';
  if (/monatlich|mtl\.?|pro\s+monat|je\s+monat|monthly|per\s+month|a\s+month|\/\s*monat|\/\s*month/i.test(text)) return 'monthly';
  if (/jährlich|pro\s+jahr|je\s+jahr|p\.\s?a\.|annual|yearly|per\s+year|\/\s*jahr|\/\s*year/i.test(text)) return 'yearly';
  return '';
}

function findAmount(lines: string[]): { amount: number; evidence: string; rhythm: ContractFieldsResult['rhythm'] } {
  let best: { amount: number; score: number; evidence: string; rhythm: ContractFieldsResult['rhythm'] } | null = null;
  lines.forEach((line, i) => {
    const context = `${lines[i - 1] || ''} ${line}`;
    MONEY_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = MONEY_RE.exec(line))) {
      const amount = parseMoney(m[1] || m[2] || '');
      if (!Number.isFinite(amount) || amount <= 0 || amount > 10_000_000) continue;
      let score = 1;
      if (AMOUNT_KEYWORDS.test(line)) score += 4;
      else if (AMOUNT_KEYWORDS.test(context)) score += 2;
      const r = rhythmFrom(line) || rhythmFrom(context);
      if (r) score += 3;
      if (NEGATIVE_KEYWORDS.test(line)) score -= 5;
      if (/gesamt|total|summe/i.test(line)) score -= 1;
      if (!best || score > best.score) {
        best = { amount, score, evidence: line.trim().slice(0, 140), rhythm: r };
      }
    }
  });
  if (!best) return { amount: 0, evidence: '', rhythm: '' };
  const b = best as { amount: number; score: number; evidence: string; rhythm: ContractFieldsResult['rhythm'] };
  return { amount: b.amount, evidence: b.evidence, rhythm: b.rhythm };
}

const COMPANY_RE = /\b(GmbH(?:\s*&\s*Co\.?\s*KG)?|UG(?:\s*\(haftungsbeschränkt\))?|AG|KG|OHG|GbR|e\.\s?K\.|e\.\s?V\.|SE|Ltd\.?|LLC|Inc\.?|B\.V\.|S\.A\.|S\.r\.l\.|FZ-?LLC|FZE)\b/;

const PROVIDER_LABELS =
  /^(?:vermieter(?:in)?|leasinggeber(?:in)?|versicherer|anbieter|auftragnehmer(?:in)?|dienstleister|lieferant|verkäufer|provider|supplier|contractor|service\s+provider|lessor|landlord|insurer|vendor|seller)\s*[:\-–]?\s*(.*)$/i;
const CUSTOMER_LABELS =
  /^(?:mieter(?:in)?|leasingnehmer(?:in)?|versicherungsnehmer(?:in)?|kunde|auftraggeber(?:in)?|käufer|customer|client|lessee|tenant|policyholder|buyer)\s*[:\-–]?\s*(.*)$/i;

function cleanName(s: string): string {
  return String(s || '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,:;\-–"„“]+|[\s,:;\-–"”“]+$/g, '')
    .replace(/\s*\((?:nachfolgend|im folgenden|hereinafter)[^)]*\)?.*$/i, '')
    .replace(/\s*[-–,]?\s*(?:nachfolgend|im folgenden|hereinafter).*$/i, '')
    .split(',')[0]
    .trim()
    .slice(0, 120);
}

function findParties(lines: string[], text: string): { provider: string; customer: string } {
  let provider = '';
  let customer = '';
  lines.forEach((line, i) => {
    const t = line.trim();
    const p = t.match(PROVIDER_LABELS);
    if (p && !provider) provider = cleanName(p[1] || lines[i + 1] || '');
    const c = t.match(CUSTOMER_LABELS);
    if (c && !customer) customer = cleanName(c[1] || lines[i + 1] || '');
  });
  // "zwischen X und Y" / "between X and Y"
  if (!provider || !customer) {
    const flat = text.replace(/\s+/g, ' ');
    const m = flat.match(/(?:zwischen|between)\s+(.{3,160}?)\s+(?:und|and)\s+(.{3,160}?)(?:\s+(?:wird|is|wurde|was|schließen|enter|nachfolgend|hereinafter)|[.;]|$)/i);
    if (m) {
      if (!provider) provider = cleanName(m[1]);
      if (!customer) customer = cleanName(m[2]);
    }
  }
  // fallback: first line with a company form
  if (!provider) {
    const companyLine = lines.find((l) => COMPANY_RE.test(l) && l.trim().length <= 120);
    if (companyLine) provider = cleanName(companyLine);
  }
  return { provider, customer };
}

function findContractNumber(text: string): string {
  const m = text.match(
    /(?:vertrags[\s-]?(?:nr|nummer)|vertrag\s+nr|kunden[\s-]?(?:nr|nummer)|policen[\s-]?(?:nr|nummer)|versicherungsschein[\s-]?(?:nr|nummer)?|leasing[\s-]?vertrag[\s-]?(?:nr|nummer)?|contract\s*(?:no|number|id)|agreement\s*(?:no|number)|customer\s*(?:no|number|id)|policy\s*(?:no|number))\.?\s*[:#]?\s*([A-Z0-9][A-Z0-9\-\/.]{2,30})/i
  );
  return m ? m[1].replace(/[.,]$/, '') : '';
}

function findIban(text: string): string {
  const m = text.match(/\b([A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){3,7}(?:\s?[A-Z0-9]{1,4})?)\b/);
  return m ? m[1].replace(/\s+/g, ' ').trim() : '';
}

function findBic(text: string): string {
  const m = text.match(/\b(?:BIC|SWIFT(?:[\s-]?Code)?)\s*[:.]?\s*([A-Z]{6}[A-Z0-9]{2}(?:[A-Z0-9]{3})?)\b/);
  return m ? m[1] : '';
}

const BANK_NAME_RE =
  /\b((?:[A-ZÄÖÜ][\wÄÖÜäöüß&.-]*\s){0,3}(?:Bank|Sparkasse|Volksbank|Raiffeisenbank|Commerzbank|Postbank|Kreissparkasse|Stadtsparkasse|Landesbank|Genossenschaftsbank|Hypovereinsbank|UniCredit|Targobank|Santander|Consorsbank|Comdirect|ING|DKB|N26|Revolut|Wise)(?:\s(?:AG|eG|SE|N\.V\.|[A-ZÄÖÜ][\wÄÖÜäöüß-]+)){0,3})/;

function findBankName(lines: string[], ibanLineIdx: number): string {
  // 1. labelled: "Bank: …", "Kreditinstitut: …", "Bankverbindung: …"
  for (const l of lines) {
    const m = l.match(/^(?:bank(?:name)?|kreditinstitut|geldinstitut|bankverbindung|bank\s+name)\s*[:\-–]\s*(.+)$/i);
    if (m) {
      const v = m[1].replace(/\b(?:IBAN|BIC)\b.*$/i, '').replace(/[,;]\s*$/, '').trim();
      if (v && !/^[A-Z]{2}\d{2}/.test(v)) return v.slice(0, 80);
    }
  }
  // 2. a bank name near the IBAN line
  const from = Math.max(0, ibanLineIdx - 2);
  const to = ibanLineIdx >= 0 ? Math.min(lines.length, ibanLineIdx + 3) : 0;
  for (let i = from; i < to; i++) {
    const m = lines[i].match(BANK_NAME_RE);
    if (m) return m[1].trim().slice(0, 80);
  }
  return '';
}

function findTotalAmount(lines: string[]): number {
  let best = 0;
  for (const line of lines) {
    if (!/gesamt|total|summe|gesamtbetrag|gesamtpreis|gesamtkosten|grand\s+total|amount\s+due|zu\s+zahlen/i.test(line)) continue;
    MONEY_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = MONEY_RE.exec(line))) {
      const v = parseMoney(m[1] || m[2] || '');
      if (Number.isFinite(v) && v > best && v < 100_000_000) best = v;
    }
  }
  return best;
}

function findPhone(text: string): string {
  const m = text.match(/(?:tel(?:efon)?\.?|phone|fon|mobil|mobile|handy)\s*[:.]?\s*(\+?[0-9][0-9 ()\/-]{5,22}[0-9])/i);
  return m ? m[1].replace(/\s+/g, ' ').trim() : '';
}

function findEmail(text: string): string {
  const m = text.match(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/);
  return m ? m[0] : '';
}

function findWebsite(text: string): string {
  const m = text.match(/\b(?:https?:\/\/)?(?:www\.)[A-Za-z0-9.-]+\.[A-Za-z]{2,}(?:\/[^\s]*)?/i);
  return m ? m[0] : '';
}

/** First postal address: "Musterstr. 12, 60311 Frankfurt" (street + 5-digit postcode + city). */
function findAddress(text: string): string {
  const flat = text.replace(/\r?\n/g, ', ');
  const m = flat.match(
    /([A-ZÄÖÜ][A-Za-zÄÖÜäöüß.\- ]{2,40}(?:str(?:aße|asse|\.)?|weg|allee|platz|ring|gasse|damm|ufer|chaussee|Street|St\.|Road|Avenue)\s*\d{1,4}\s?[a-zA-Z]?)\s*,?\s*(\d{5})\s+([A-ZÄÖÜ][A-Za-zÄÖÜäöüß.\- ]{1,40}?)(?=[,;\n]|\s{2}|$|\s+(?:Tel|Telefon|Phone|E-?Mail|Fax|HRB|USt|Amtsgericht))/
  );
  return m ? `${m[1].trim()}, ${m[2]} ${m[3].trim()}` : '';
}

function findSigningDate(text: string): string {
  const m = text.match(
    /(?:geschlossen\s+am|unterzeichnet\s+am|unterschrieben\s+am|abgeschlossen\s+am|ort,?\s*datum|datum\s*:|dated|signed\s+on|made\s+on|date\s*:)\s*[,:]?\s*(?:[A-Za-zÄÖÜäöüß .-]{0,25},\s*)?(\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{1,2}\.?\s+[A-Za-zäöÄÖ]+\.?\s+\d{4}|\d{4}-\d{2}-\d{2})/i
  );
  let raw = m ? m[1] : '';
  if (!raw) {
    // "Wiesbaden, den 10.12.2026" – usually at the end near the signatures → take the last one
    const all = [...text.matchAll(/,\s*den\s+(\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{1,2}\.?\s+[A-Za-zäöÄÖ]+\.?\s+\d{4})/gi)];
    if (all.length) raw = all[all.length - 1][1];
  }
  if (!raw) return '';
  const d = parseDateToken(raw);
  return d ? formatDmy(d) : '';
}

function findPaymentMethod(text: string): string {
  if (/sepa[\s-]?lastschrift|lastschrift|direct\s+debit|einzugsermächtigung/i.test(text)) return 'SEPA direct debit';
  if (/dauerauftrag|standing\s+order/i.test(text)) return 'Standing order';
  if (/überweisung|bank\s+transfer|wire\s+transfer/i.test(text)) return 'Bank transfer';
  if (/kreditkarte|credit\s+card/i.test(text)) return 'Credit card';
  return '';
}

function findSubject(lines: string[]): string {
  const idx = lines.findIndex((l) => /(?:gegenstand|vertragsgegenstand|leistungsumfang|subject\s+matter|scope\s+of\s+(?:services|work)|purpose)/i.test(l));
  if (idx < 0) return '';
  const after = lines[idx].replace(/^.*?(?:gegenstand|vertragsgegenstand|leistungsumfang|subject\s+matter|scope\s+of\s+(?:services|work)|purpose)\s*(?:des\s+vertrages|of\s+the\s+agreement)?\s*[:\-–]?\s*/i, '');
  const s = (after.trim() || lines[idx + 1] || '').trim();
  return s.replace(/\s+/g, ' ').slice(0, 200);
}

export function detectCategory(text: string): string {
  if (/leasing/i.test(text)) return 'Leasing';
  if (/mietvertrag|miete\b|mietzins|vermieter|mieter|rental\s+agreement|tenancy|lease\s+of\s+premises|landlord|tenant/i.test(text)) return 'Rent';
  if (/versicherung|versicherer|police\b|insurance|insurer|policyholder/i.test(text)) return 'Insurance';
  if (/mobilfunk|telefon|festnetz|internet|dsl|glasfaser|telekom|vodafone|o2\b|telefónica|1&1|phone|broadband/i.test(text)) return 'Phone / internet';
  if (/software|lizenz|licen[cs]e|saas|subscription|abonnement|cloud|hosting/i.test(text)) return 'Software / subscription';
  return 'Other';
}

export function readContractFields(rawText: string): ContractFieldsResult {
  const text = String(rawText || '').replace(/ /g, ' ');
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const amount = findAmount(lines);
  const parties = findParties(lines, text);
  const iban = findIban(text);
  const ibanLineIdx = iban ? lines.findIndex((l) => l.replace(/\s+/g, '').includes(iban.replace(/\s+/g, ''))) : -1;
  return {
    amount: amount.amount,
    amount_evidence: amount.evidence,
    currency: /\bUSD\b|\$/.test(amount.evidence) ? 'USD' : /\bCHF\b/.test(amount.evidence) ? 'CHF' : 'EUR',
    rhythm: amount.rhythm || rhythmFrom(text),
    contract_partner: parties.provider,
    customer: parties.customer,
    contract_number: findContractNumber(text),
    iban,
    bic: findBic(text),
    bank_name: findBankName(lines, ibanLineIdx),
    total_amount: findTotalAmount(lines),
    phone: findPhone(text),
    email: findEmail(text),
    address: findAddress(text),
    website: findWebsite(text),
    subject: findSubject(lines),
    signing_date: findSigningDate(text),
    payment_method: findPaymentMethod(text),
    category: detectCategory(text),
  };
}

/** True if the amount appears in the text (guards against invented AI amounts). */
export function amountAppearsInText(amount: number, text: string): boolean {
  if (!Number.isFinite(amount) || amount <= 0) return false;
  MONEY_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  const flat = String(text || '');
  while ((m = MONEY_RE.exec(flat))) {
    if (parseMoney(m[1] || m[2] || '') === Math.round(amount * 100) / 100) return true;
  }
  const de = amount.toFixed(2).replace('.', ',');
  const en = amount.toFixed(2);
  return flat.includes(de) || flat.includes(en);
}
