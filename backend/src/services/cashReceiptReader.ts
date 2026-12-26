/**
 * Cash receipt reader for the client portal "Cash" page.
 *
 * A PDF with one receipt per page (e.g. "Kassebelege 02/2026", 38 pages) is read page by page:
 *  1. Offline OCR (Beleg index) reads every page.
 *  2. Each page is checked against its own OCR text (total line, date, supplier name).
 *  3. Pages that OCR missed or read unsure are read again by Ollama vision (when reachable);
 *     Ollama also adds up the receipt (net + VAT = gross) so the total can be checked.
 *  4. The card slip of the same purchase on the next page is merged into one row.
 *
 * Preview only: nothing is booked here. The client checks the rows and saves them.
 */
import { belegIndexService, type BelegRecord } from './belegIndexService.js';
import { ollamaClient } from './ollamaClient.js';
import { pdfExtractor } from './pdfExtractor.js';

export type CashReceiptRow = {
  date: string;
  is_income: boolean;
  amount: number;
  category: string;
  description: string;
  vat_rate: string;
  paid_by?: string;
  page?: number;
  check_date?: boolean;
  check_amount?: boolean;
  read_by?: 'ocr' | 'ai';
};

export type CashReadProgress = {
  stage: 'ocr' | 'ai' | 'done';
  done: number;
  total: number;
  message?: string;
};

export type CashReadResult = {
  rows: CashReceiptRow[];
  pages: number;
  ai_pages: number;
  ai_available: boolean;
  total_expense: number;
  total_income: number;
};

const r2 = (n: number) => Math.round(n * 100) / 100;

const parseDeAmount = (raw: string): number => {
  let c = String(raw || '').replace(/\s/g, '').replace(/[€]|EUR/gi, '');
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(c)) c = c.replace(/\./g, '').replace(',', '.');
  else if (/^\d+,\d{1,2}$/.test(c)) c = c.replace(',', '.');
  const n = Number(c);
  return Number.isFinite(n) ? r2(n) : 0;
};

/** The total as printed on the receipt (strongest label wins) and the first full date on it. */
export function ocrReceiptFacts(raw: string): { total: number | null; date: string | null; card: boolean } {
  const text = String(raw || '');
  const labels: RegExp[] = [
    /(?:Gesamtbetrag|Endbetrag|Zu\s*zahlen|Gesamtsumme|Rechnungsbetrag)[^\d\n]{0,25}(\d{1,3}(?:\.\d{3})*,\d{2}|\d+[.,]\d{2})/gi,
    /\bSumme\b[^\d\n]{0,25}(\d{1,3}(?:\.\d{3})*,\d{2}|\d+[.,]\d{2})/gi,
    /\b(?:Betrag|Total|Brutto)\b[^\d\n]{0,25}(\d{1,3}(?:\.\d{3})*,\d{2}|\d+[.,]\d{2})/gi,
  ];
  let total: number | null = null;
  for (const re of labels) {
    const hits = [...text.matchAll(re)].map((m) => parseDeAmount(m[1])).filter((v) => v > 0 && v < 100000);
    if (hits.length > 0) {
      total = hits[0];
      break;
    }
  }
  const dm = text.match(/\b(\d{2})[./](\d{2})[./](20\d{2})\b/);
  const date = dm && Number(dm[2]) >= 1 && Number(dm[2]) <= 12 && Number(dm[1]) >= 1 && Number(dm[1]) <= 31 ? `${dm[3]}-${dm[2]}-${dm[1]}` : null;
  const card = /kartenzahlung|girocard|contactless|kontaktlos|ec[-\s]?karte|visa|mastercard|maestro/i.test(text);
  return { total, date, card };
}

export function cashCategoryFor(txt: string, isIncome: boolean): string {
  const l = String(txt || '').toLowerCase();
  if (isIncome) {
    if (/abhebung|geldtransit/.test(l)) return 'cash_from_bank';
    if (/privateinlage|einlage/.test(l)) return 'private_money_in';
    return 'daily_takings';
  }
  if (/aral|shell|esso|\bjet\b|avia|tankstelle|autohof|diesel|benzin|super\s*95|kraftstoff|waschkarte|waschanlage/.test(l)) return 'fuel_car';
  if (/deutsche\s*post|\bdhl\b|porto|\bdpd\b|hermes|briefmarke/.test(l)) return 'postage';
  if (/bewirtung|restaurant|caf[eé]|bistro|imbiss/.test(l)) return 'meal_business';
  if (/hotel|übernachtung|motel|pension/.test(l)) return 'hotel_overnight';
  if (/deutsche\s*bahn|\bdb\b|flug|taxi|\buber\b|fahrkarte|ticket/.test(l)) return 'travel';
  if (/bußgeld|bussgeld|verwarnung|ordnungswidrig/.test(l)) return 'fines_penalties';
  return 'other_expense_unknown';
}

const cleanPartner = (p: string): boolean => {
  const t = String(p || '').trim();
  return t.length >= 3 && /^[A-Za-zÄÖÜäöü0-9]/.test(t) && (t.match(/[A-Za-zÄÖÜäöüß]/g) || []).length >= 3 && !/beleg\s*\*|\*\s*\*/i.test(t);
};

type AiReceipt = {
  is_receipt?: boolean;
  supplier?: string | null;
  date?: string | null;
  net?: number | string | null;
  vat?: number | string | null;
  gross?: number | string | null;
  vat_rate?: number | string | null;
  paid_by?: string | null;
  is_card_slip?: boolean;
};

const AI_PROMPT =
  'This is ONE page of scanned German shop receipts (Kassenbon, fuel receipt, card payment slip "Kundenbeleg", fee receipt). ' +
  'Read it exactly, never guess. Return strict JSON only: ' +
  '{"is_receipt":true|false,"supplier":"shop / company name at the top","date":"DD.MM.YYYY as printed","net":number|null,"vat":number|null,' +
  '"gross":number,"vat_rate":19|7|0|null,"paid_by":"cash|card|unknown","is_card_slip":true|false}. ' +
  'gross = the total paid (labels Gesamtbetrag, Summe, Betrag, Total, Brutto) – add up the item lines and check it matches. ' +
  'Use "." as decimal point in numbers (17,10 -> 17.10). paid_by "card" for Kartenzahlung / girocard / contactless, "cash" for bar / Bargeld / gegeben. ' +
  'is_card_slip true when the page is only the card terminal slip (Kundenbeleg / Händlerbeleg) without item lines.';

const toNum = (v: any): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : parseDeAmount(String(v));
  return Number.isFinite(n) && n > 0 ? r2(n) : null;
};

const normDate = (d: any): string | null => {
  const t = String(d || '').trim();
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = t.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/);
  if (m) return `${m[3].length === 2 ? '20' + m[3] : m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return null;
};

async function aiReadPage(imgB64: string): Promise<AiReceipt | null> {
  try {
    const res = await ollamaClient.generateJson<AiReceipt>({
      model: ollamaClient.getVisionModel(),
      images: [imgB64],
      prompt: AI_PROMPT,
      format: 'json',
      temperature: 0,
    });
    return res && typeof res === 'object' ? res : null;
  } catch (err: any) {
    console.warn('[Cash AI] page read notice:', err?.message || err);
    return null;
  }
}

export async function readCashReceiptPdf(
  filePath: string,
  meta: { clientId: string; year: number; month: number; filename: string; checksum: string },
  onProgress: (p: CashReadProgress) => void = () => undefined
): Promise<CashReadResult> {
  onProgress({ stage: 'ocr', done: 0, total: 0, message: 'OCR' });
  const recs: BelegRecord[] = await belegIndexService.indexDocumentFile(
    filePath,
    'application/pdf',
    { clientId: meta.clientId, year: meta.year, month: meta.month, filename: meta.filename, checksum: meta.checksum },
    { force: true }
  );

  // Page images in the same order the OCR read them (page n = image n-1)
  let images: string[] = [];
  try {
    images = pdfExtractor.extractEmbeddedImages(filePath, 200);
  } catch {
    images = [];
  }
  const pageCount = Math.max(images.length, ...recs.flatMap((r) => r.pages || [0]));

  type Work = CashReceiptRow & { raw: string; suspect: boolean };
  const byPage = new Map<number, Work>();
  const incomeTypes = new Set(['QA24_SALE', 'FINANZBERICHT']);
  for (const r of recs) {
    const page = r.pages?.[0];
    if (!page || byPage.has(page)) continue;
    const raw = String(r.rawText || '');
    const facts = ocrReceiptFacts(raw);
    const isInc = incomeTypes.has(String(r.type));
    let amount = r2(Number(r.amount) || 0);
    let amountDoubt = !(amount > 0);
    // The printed total line disagrees with what the index picked -> trust the total line, but let AI check
    if (facts.total && Math.abs(facts.total - amount) > 0.005) {
      amount = facts.total;
      amountDoubt = true;
    }
    if (!facts.total) amountDoubt = true;
    const date = facts.date || (/^\d{4}-\d{2}-\d{2}$/.test(String(r.date || '')) ? String(r.date) : '');
    const dateDoubt = !facts.date || Boolean(r.dateUncertain);
    const vr = Number(r.vatRate);
    byPage.set(page, {
      date,
      is_income: isInc,
      amount,
      category: cashCategoryFor(`${r.partner || ''} ${raw.slice(0, 600)}`, isInc),
      description: String(r.partner || '').trim().slice(0, 120),
      vat_rate: vr === 7 ? '7 %' : vr === 19 ? '19 %' : '',
      paid_by: facts.card || r.paidBy === 'karte' ? 'karte' : r.paidBy || (r.paidCash ? 'bar' : ''),
      page,
      read_by: 'ocr',
      check_amount: amountDoubt,
      check_date: dateDoubt,
      raw,
      suspect: amountDoubt || dateDoubt || !cleanPartner(String(r.partner || '')),
    });
  }
  // Pages OCR found nothing on
  for (let p = 1; p <= pageCount; p++) {
    if (!byPage.has(p)) {
      byPage.set(p, {
        date: '',
        is_income: false,
        amount: 0,
        category: 'other_expense_unknown',
        description: '',
        vat_rate: '',
        paid_by: '',
        page: p,
        read_by: 'ocr',
        check_amount: true,
        check_date: true,
        raw: '',
        suspect: true,
      });
    }
  }

  // Ollama vision on the pages OCR missed or read unsure
  const aiAvailable = images.length > 0 && (await ollamaClient.isAvailable());
  const suspects = [...byPage.values()].filter((w) => w.suspect).sort((a, b) => (a.page || 0) - (b.page || 0));
  let aiPages = 0;
  if (aiAvailable) {
    let done = 0;
    for (const w of suspects) {
      onProgress({ stage: 'ai', done, total: suspects.length, message: `AI page ${w.page}` });
      const img = images[(w.page || 1) - 1];
      const ai = img ? await aiReadPage(img) : null;
      done += 1;
      if (!ai || ai.is_receipt === false) continue;
      aiPages += 1;
      let gross = toNum(ai.gross);
      const net = toNum(ai.net);
      const vat = toNum(ai.vat);
      // AI calculation check: net + VAT must give the gross total
      const sumOk = Boolean(net && vat && gross && Math.abs(net + vat - gross) <= 0.05);
      if (!gross && net && vat) gross = r2(net + vat);
      if (gross) {
        // sure when OCR and AI agree, or the AI's own sum adds up; otherwise keep the "please check" mark
        const agree = w.amount > 0 && Math.abs(w.amount - gross) < 0.005;
        w.check_amount = !(agree || sumOk);
        w.amount = gross;
      }
      const aiDate = normDate(ai.date);
      if (aiDate) {
        w.check_date = false;
        w.date = aiDate;
      }
      if (ai.supplier && cleanPartner(String(ai.supplier))) w.description = String(ai.supplier).trim().slice(0, 120);
      if (ai.paid_by === 'card') w.paid_by = 'karte';
      else if (ai.paid_by === 'cash' && !w.paid_by) w.paid_by = 'bar';
      const rate = Number(ai.vat_rate);
      if (rate === 19 || rate === 7) w.vat_rate = `${rate} %`;
      if (w.category === 'other_expense_unknown') w.category = cashCategoryFor(`${w.description} ${w.raw.slice(0, 600)}`, w.is_income);
      w.read_by = 'ai';
    }
    console.log(`[Cash AI] ${meta.filename}: ${aiPages} of ${suspects.length} unsure page(s) read by Ollama`);
  } else if (suspects.length > 0) {
    console.log(`[Cash AI] ${meta.filename}: ${suspects.length} unsure page(s), Ollama not reachable -> marked "please check"`);
  }

  // Rows in page order; the card slip on the next page with the same amount is the same purchase
  const ordered = [...byPage.values()].filter((w) => w.amount > 0).sort((a, b) => (a.page || 0) - (b.page || 0));
  const merged: Work[] = [];
  for (const w of ordered) {
    const prev = merged[merged.length - 1];
    if (prev && prev.page && w.page && w.page - prev.page === 1 && Math.abs(prev.amount - w.amount) < 0.005 && !(prev as any)._merged) {
      (prev as any)._merged = true;
      if (w.paid_by === 'karte') prev.paid_by = 'karte';
      if (!cleanPartner(prev.description) && cleanPartner(w.description)) prev.description = w.description;
      if (!prev.date && w.date) prev.date = w.date;
      prev.check_date = prev.check_date && w.check_date;
      prev.check_amount = prev.check_amount && w.check_amount;
      continue;
    }
    merged.push(w);
  }

  // A date outside the month most receipts are from is probably misread
  const monthCount = new Map<string, number>();
  for (const w of merged) if (w.date) monthCount.set(w.date.slice(0, 7), (monthCount.get(w.date.slice(0, 7)) || 0) + 1);
  const mainMonth = [...monthCount.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
  const rows: CashReceiptRow[] = merged.map(({ raw: _raw, suspect: _s, ...w }: any) => {
    delete w._merged;
    const outside = merged.length > 2 && Boolean(w.date) && w.date.slice(0, 7) !== mainMonth;
    return {
      ...w,
      description: w.description || 'Beleg',
      date: w.date || (mainMonth ? `${mainMonth}-01` : ''),
      check_date: Boolean(w.check_date) || outside || !w.date,
    };
  });

  const total_expense = r2(rows.filter((r) => !r.is_income).reduce((s, r) => s + r.amount, 0));
  const total_income = r2(rows.filter((r) => r.is_income).reduce((s, r) => s + r.amount, 0));
  onProgress({ stage: 'done', done: suspects.length, total: suspects.length });
  return { rows, pages: pageCount, ai_pages: aiPages, ai_available: aiAvailable, total_expense, total_income };
}
