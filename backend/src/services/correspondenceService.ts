import fs from 'fs';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { pool } from './pgClient.js';
import { ollamaClient } from './ollamaClient.js';
import { pdfExtractor } from './pdfExtractor.js';
import { ocrService } from './ocrService.js';
import dotenv from 'dotenv';

dotenv.config();

const ALLOW_CLOUD_AI = String(process.env.ALLOW_CLOUD_AI || 'false').toLowerCase() === 'true';
const apiKey = ALLOW_CLOUD_AI ? (process.env.GEMINI_API_KEY || '') : '';
const genAI = ALLOW_CLOUD_AI && apiKey ? new GoogleGenerativeAI(apiKey) : null;
const AI_PROVIDER = (process.env.AI_PROVIDER || 'ollama').toLowerCase();

/**
 * Correspondence (letters from authorities uploaded by the client in the app / web portal).
 * The `correspondence` table is the single source of truth for the client app AND the admin screen "a_post":
 *   NEW -> IN_PROGRESS -> QUERY (question to the client) -> DONE. Only staff change the status.
 */
export type CorrespondenceStatus = 'NEW' | 'IN_PROGRESS' | 'QUERY' | 'DONE';

/** What the client asks FinTax to do with the letter. */
export const CLIENT_REQUESTS = ['For information only', 'Please check', 'Please reply', 'Objection'] as const;

export interface CorrespondenceHistoryEntry {
  at: string;
  action: string;
  actor: string;
}

export interface CorrespondenceRecord {
  id: string;
  client_id: string;
  document_id: string;
  letter_type: string;
  /** Category label (Tax office, Health insurer, …) */
  sender: string;
  sender_category: string;
  /** Real sender as read from the letter, e.g. "AOK Hessen", "Finanzamt Hofheim" */
  sender_name?: string | null;
  initials: string;
  tax_number?: string;
  reference_no?: string;
  letter_date?: string; // YYYY-MM-DD ('' = not read)
  received_date?: string; // YYYY-MM-DD
  deadline?: string; // YYYY-MM-DD
  deadline_source?: 'letter' | 'objection_rule' | 'staff' | null;
  urgency: 'HIGH' | 'MEDIUM' | 'LOW';
  ai_summary: string;
  action_proposed: string;
  what_to_do: string;
  status: CorrespondenceStatus;
  fintax_reply?: string | null;
  amount_to_pay?: number | null;
  due_date?: string | null;
  is_paid: boolean;
  paid_at?: string | null;
  assignee?: string | null;
  query_message?: string | null;
  query_at?: string | null;
  query_by?: string | null;
  client_answer?: string | null;
  client_answer_at?: string | null;
  client_answer_document_id?: string | null;
  client_answer_filename?: string | null;
  history?: CorrespondenceHistoryEntry[];
  created_at?: string | null;
  updated_at?: string | null;
  task_id?: string;
  original_filename?: string;
}

/** Extra fields the client app / web portal reads. */
export interface CorrespondenceClientView extends CorrespondenceRecord {
  status_index: 0 | 1 | 2;
  status_label_de: string;
  status_label_en: string;
  days_left: number | null;
  has_open_query: boolean;
  what_to_do_de: string;
  sender_category_de: string;
}

let tableInitialized = false;

/** Old demo rows ("ensureClientSeeded") – never shown to anybody. */
const DEMO_ROW_SQL = `NOT (c.id ~ '^cor_.+_(kk_1|fa_2|st_3|bg_4)$' AND COALESCE(c.document_id, '') ~ '^doc_.+_(kk_1|fa_2|st_3|bg_4)$')`;

function normalizeDateToIso(raw?: string | null): string | undefined {
  if (!raw) return undefined;
  const s = String(raw).trim();
  const iso = s.match(/\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/);
  if (iso) {
    return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
  }
  const dmy = s.match(/\b(\d{1,2})[./-](\d{1,2})[./-](20\d{2})\b/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }
  return undefined;
}

function addMonthsIso(isoDate: string, months: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + months, d));
  // e.g. 31.01. + 1 month -> last day of February
  if (dt.getUTCDate() !== d) dt.setUTCDate(0);
  return dt.toISOString().slice(0, 10);
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Normalises the client request to one of CLIENT_REQUESTS. */
export function normalizeClientRequest(raw?: string | null): string {
  const l = String(raw || '').toLowerCase();
  if (/objection|einspruch|widerspruch/.test(l)) return 'Objection';
  if (/info/.test(l)) return 'For information only';
  if (/check|prüf|pruef/.test(l)) return 'Please check';
  if (/reply|antwort/.test(l)) return 'Please reply';
  return 'Please check';
}

const SENDER_PATTERNS: Array<{ re: RegExp; category: string; initials: string }> = [
  { re: /\b(Finanzamt\s+[A-ZÄÖÜ][\wäöüß.-]+(?:\s+[A-ZÄÖÜ][\wäöüß.-]+)?)/, category: 'Tax office', initials: 'FA' },
  { re: /\b(Bundeszentralamt\s+für\s+Steuern)/i, category: 'Tax office', initials: 'FA' },
  { re: /\b(Hauptzollamt\s+[A-ZÄÖÜ][\wäöüß.-]+|Zollamt\s+[A-ZÄÖÜ][\wäöüß.-]+)/, category: 'Customs', initials: 'ZA' },
  { re: /\b(AOK\s+[A-ZÄÖÜ][\wäöüß.-]+(?:\s*[-–]\s*[A-ZÄÖÜ][\wäöüß.-]+)?)/, category: 'Health insurer', initials: 'KK' },
  {
    re: /\b(Techniker\s+Krankenkasse|BARMER|Barmer|DAK[-\s]Gesundheit|IKK\s+[A-Za-zäöü]+|BKK\s+[A-Za-zäöü]+|KKH\s+Kaufmännische\s+Krankenkasse|Knappschaft)/,
    category: 'Health insurer',
    initials: 'KK',
  },
  { re: /\b(Deutsche\s+Rentenversicherung(?:\s+[A-ZÄÖÜ][\wäöüß-]+)?)/, category: 'Pension insurance', initials: 'RV' },
  { re: /\b(Bundesagentur\s+für\s+Arbeit|Agentur\s+für\s+Arbeit\s+[A-ZÄÖÜ][\wäöüß-]+|Familienkasse\s+[A-ZÄÖÜ][\wäöüß-]+)/, category: 'Employment agency', initials: 'AA' },
  { re: /\b(Berufsgenossenschaft\s+[A-ZÄÖÜ][\wäöüß-]+(?:\s+[A-ZÄÖÜ][\wäöüß-]+)?|BG\s+(?:BAU|ETEM|RCI|HW|Verkehr|Nahrungsmittel[\wäöüß-]*))/, category: 'Employers’ liability insurance', initials: 'BG' },
  { re: /\b((?:Industrie-\s*und\s*Handelskammer|IHK)\s+[A-ZÄÖÜ][\wäöüß-]+(?:\s+[A-ZÄÖÜ][\wäöüß-]+)?|Handwerkskammer\s+[A-ZÄÖÜ][\wäöüß-]+)/, category: 'Chamber (IHK/HWK)', initials: 'IHK' },
  { re: /\b((?:Stadt|Gemeinde|Kreisstadt|Magistrat\s+der\s+Stadt)\s+[A-ZÄÖÜ][\wäöüß.-]+(?:\s+[A-ZÄÖÜ][\wäöüß.-]+)?)/, category: 'City / municipality', initials: 'ST' },
];

/** Category from text when no clear sender line was found. Tax office first: tax letters often mention other bodies. */
function classifySenderCategory(text: string, senderHint = ''): { sender_category: string; initials: string; defaultSender: string } {
  const hint = String(senderHint || '').toLowerCase();
  const combined = `${hint} ${text}`.toLowerCase();
  const pick = (category: string, initials: string) => ({ sender_category: category, initials, defaultSender: category });
  // an explicit category label (e.g. stored value "Health insurer") wins
  if (/^health insurer|^employers’ liability|^city \/ municipality|^pension insurance|^employment agency|^customs|^chamber/.test(hint.trim())) {
    if (hint.startsWith('health')) return pick('Health insurer', 'KK');
    if (hint.startsWith('employers')) return pick('Employers’ liability insurance', 'BG');
    if (hint.startsWith('city')) return pick('City / municipality', 'ST');
    if (hint.startsWith('pension')) return pick('Pension insurance', 'RV');
    if (hint.startsWith('employment')) return pick('Employment agency', 'AA');
    if (hint.startsWith('customs')) return pick('Customs', 'ZA');
    if (hint.startsWith('chamber')) return pick('Chamber (IHK/HWK)', 'IHK');
  }
  if (/finanzamt|steuernummer|tax office|bundeszentralamt/.test(combined)) return pick('Tax office', 'FA');
  if (/krankenkasse|\baok\b|techniker|barmer|\bdak\b|\bikk\b|\bbkk\b|knappschaft|beitragsnachweis|health\s*insur/.test(combined)) return pick('Health insurer', 'KK');
  if (/rentenversicherung|pension\s*insur/.test(combined)) return pick('Pension insurance', 'RV');
  if (/agentur für arbeit|bundesagentur|familienkasse|employment agency/.test(combined)) return pick('Employment agency', 'AA');
  if (/berufsgenossenschaft|unfallversicherung|bghw|bgbau|bgetem|employers.*liability/.test(combined)) return pick('Employers’ liability insurance', 'BG');
  if (/zollamt|\bzoll\b|customs/.test(combined)) return pick('Customs', 'ZA');
  if (/\bihk\b|handelskammer|handwerkskammer|chamber/.test(combined)) return pick('Chamber (IHK/HWK)', 'IHK');
  if (/\bstadt\b|gemeinde|gewerbesteuer|stadtkasse|kommunal|rathaus|magistrat|city|municipality/.test(combined)) return pick('City / municipality', 'ST');
  return pick('Tax office', 'FA');
}

function detectSender(text: string): { sender_name: string | null; category?: string; initials?: string } {
  const head = text.slice(0, 1500);
  for (const p of SENDER_PATTERNS) {
    const m = head.match(p.re);
    if (m) return { sender_name: m[1].replace(/\s+/g, ' ').trim().slice(0, 80), category: p.category, initials: p.initials };
  }
  return { sender_name: null };
}

function extractDeterministicLetterFields(rawText: string, originalFilename = '') {
  const text = (rawText || '').trim();
  const sender = detectSender(text);
  const cat = sender.category
    ? { sender_category: sender.category, initials: sender.initials || 'FA', defaultSender: sender.category }
    : classifySenderCategory(text, originalFilename);

  // Reference / tax number (only what is printed on the letter – nothing invented)
  const refMatch =
    text.match(
      /(?:Aktenzeichen|Steuernummer|St\.-?Nr\.?|Beitragsnummer|Kassenzeichen|Referenz|Reference|Az\.?)[:\s#.-]*([A-Z0-9]{2,6}[-/\s][A-Z0-9-/\s]{3,20}|\d{2,3}\/\d{3}\/\d{4,6}|\d{3}\s+\d{3}\s+\d{4,6})/i
    ) || text.match(/\b(BN-\d{4}-\d{2}-\d{3,6}|GewSt\s*\d{4}\/\d{2,5})\b/i);
  const reference_no = refMatch ? refMatch[1].trim().slice(0, 40) : '';

  // Dates printed in the letter
  const allDates: string[] = [];
  for (const m of text.matchAll(/\b(\d{1,2}[./-]\d{1,2}[./-]20\d{2}|20\d{2}-\d{2}-\d{2})\b/g)) {
    const iso = normalizeDateToIso(m[1]);
    if (iso && !allDates.includes(iso)) allDates.push(iso);
  }
  const datumMatch = text.match(/(?:Datum|Date|vom)[:\s]*(\d{1,2}[./-]\d{1,2}[./-]20\d{2})/i);
  const letter_date = normalizeDateToIso(datumMatch?.[1]) || allDates[0] || '';

  // Deadline only when the letter names one (no invented "+14 days")
  let deadline: string | undefined;
  const deadlineMatch = text.match(
    /(?:Frist|bis\s+zum|bis\s+spätestens|spätestens\s+(?:am|bis)?|deadline|due\s+by|fällig\s+am|Zahlung\s+bis|zahlbar\s+bis)[:\s]*(\d{1,2}[./-]\d{1,2}[./-]20\d{2}|20\d{2}-\d{2}-\d{2})/i
  );
  if (deadlineMatch) deadline = normalizeDateToIso(deadlineMatch[1]);

  // Amount to pay
  let amount_to_pay: number | null = null;
  const amtMatch =
    text.match(
      /(?:zu\s+zahlen|Nachzahlung|Zahllast|Vorauszahlung|Gesamtbetrag|Säumniszuschlag|Verspätungszuschlag|Beitrag|Please\s+pay|To\s+pay|Amount\s+due)[:\s€EUR]*(\d{1,3}(?:[.,]\d{3})*[.,]\d{2})\s*(?:EUR|€)?/i
    ) || text.match(/(\d{1,3}(?:\.\d{3})*,\d{2})\s*(?:EUR|€)/i);
  if (amtMatch) {
    const rawNum = amtMatch[1];
    const clean =
      rawNum.includes(',') && rawNum.includes('.')
        ? rawNum.lastIndexOf(',') > rawNum.lastIndexOf('.')
          ? rawNum.replace(/\./g, '').replace(',', '.')
          : rawNum.replace(/,/g, '')
        : rawNum.replace(',', '.');
    const parsed = parseFloat(clean);
    if (!Number.isNaN(parsed) && parsed > 0 && parsed < 1000000) {
      amount_to_pay = Math.round(parsed * 100) / 100;
    }
  }

  // Subject / title
  const year = (letter_date || todayIso()).slice(0, 4);
  let letter_type = 'Official letter';
  if (/körperschaftsteuer|corporate\s*tax/i.test(text)) letter_type = `Corporate tax assessment ${year}`;
  else if (/säumniszuschlag|verspätungszuschlag|late\s*surcharge/i.test(text)) letter_type = 'Late payment surcharge';
  else if (/umsatzsteuer|vat\s*assessment/i.test(text)) letter_type = `VAT assessment ${year}`;
  else if (/gewerbesteuer|trade\s*tax/i.test(text)) letter_type = 'Trade tax';
  else if (/einkommensteuer|income\s*tax/i.test(text)) letter_type = `Income tax assessment ${year}`;
  else if (/lohnsteuer.*(prüfung|außenprüfung)|betriebsprüfung|prüfungsanordnung/i.test(text)) letter_type = 'Tax audit notice';
  else if (/beitragsnachweis|contribution\s*statement/i.test(text)) letter_type = 'Query about contribution statement';
  else if (/beitragsbescheid|contribution\s*notice/i.test(text)) letter_type = `Contribution notice ${year}`;
  else if (/mahnung|zahlungserinnerung|reminder/i.test(text)) letter_type = 'Payment reminder';
  else {
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length >= 6 && l.length <= 75 && !/^(datum|seite|herrn|frau|telefon|iban|bic|musterdokument)/i.test(l));
    const betreff = text.match(/(?:Betreff|Betr\.|Subject)[:\s]+([^\n]{4,90})/i);
    if (betreff) letter_type = betreff[1].trim();
    else if (lines.length > 0) letter_type = lines[0];
    else if (originalFilename) letter_type = originalFilename.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
  }

  return {
    sender: cat.defaultSender,
    sender_category: cat.sender_category,
    sender_name: sender.sender_name,
    initials: cat.initials,
    letter_type: letter_type.slice(0, 160),
    reference_no,
    letter_date,
    deadline,
    amount_to_pay,
  };
}

function statusIndex(status: string): 0 | 1 | 2 {
  const s = String(status || '').toUpperCase();
  if (s === 'DONE') return 2;
  if (s === 'IN_PROGRESS' || s === 'QUERY') return 1;
  return 0;
}

function daysUntil(iso?: string | null): number | null {
  if (!iso) return null;
  const t = new Date(`${String(iso).slice(0, 10)}T00:00:00Z`).getTime();
  if (isNaN(t)) return null;
  const now = new Date();
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.round((t - today) / 86400000);
}

const CATEGORY_DE: Record<string, string> = {
  'Tax office': 'Finanzamt',
  'Health insurer': 'Krankenkasse',
  'Employers’ liability insurance': 'Berufsgenossenschaft',
  'City / municipality': 'Stadt / Gemeinde',
  'Pension insurance': 'Rentenversicherung',
  'Employment agency': 'Agentur für Arbeit',
  Customs: 'Zoll',
  'Chamber (IHK/HWK)': 'IHK / HWK',
};
const REQUEST_DE: Record<string, string> = {
  'For information only': 'Nur zur Information',
  'Please check': 'Bitte prüfen',
  'Please reply': 'Bitte antworten',
  Objection: 'Einspruch einlegen',
};

export const correspondenceService = {
  async initTable(): Promise<void> {
    if (tableInitialized) return;
    try {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS correspondence (
          id TEXT PRIMARY KEY,
          client_id TEXT,
          document_id TEXT UNIQUE,
          letter_type TEXT,
          sender TEXT,
          sender_category TEXT DEFAULT 'Tax office',
          initials TEXT DEFAULT 'FA',
          reference_no TEXT,
          letter_date TEXT,
          received_date TEXT,
          deadline TIMESTAMP,
          ai_summary TEXT,
          what_to_do TEXT DEFAULT 'Please check',
          status TEXT DEFAULT 'NEW',
          fintax_reply TEXT,
          amount_to_pay NUMERIC(12,2),
          due_date TEXT,
          is_paid BOOLEAN DEFAULT FALSE,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
      `);
      const alterCols = [
        `ALTER TABLE correspondence DROP CONSTRAINT IF EXISTS correspondence_document_id_fkey`,
        `ALTER TABLE correspondence ADD COLUMN IF NOT EXISTS client_id TEXT`,
        `ALTER TABLE correspondence ADD COLUMN IF NOT EXISTS sender_category TEXT DEFAULT 'Tax office'`,
        `ALTER TABLE correspondence ADD COLUMN IF NOT EXISTS initials TEXT DEFAULT 'FA'`,
        `ALTER TABLE correspondence ADD COLUMN IF NOT EXISTS reference_no TEXT`,
        `ALTER TABLE correspondence ADD COLUMN IF NOT EXISTS letter_date TEXT`,
        `ALTER TABLE correspondence ADD COLUMN IF NOT EXISTS received_date TEXT`,
        `ALTER TABLE correspondence ADD COLUMN IF NOT EXISTS what_to_do TEXT DEFAULT 'Please check'`,
        `ALTER TABLE correspondence ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'NEW'`,
        `ALTER TABLE correspondence ADD COLUMN IF NOT EXISTS fintax_reply TEXT`,
        `ALTER TABLE correspondence ADD COLUMN IF NOT EXISTS amount_to_pay NUMERIC(12,2)`,
        `ALTER TABLE correspondence ADD COLUMN IF NOT EXISTS due_date TEXT`,
        `ALTER TABLE correspondence ADD COLUMN IF NOT EXISTS is_paid BOOLEAN DEFAULT FALSE`,
        `ALTER TABLE correspondence ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP`,
        `ALTER TABLE correspondence ADD COLUMN IF NOT EXISTS sender_name TEXT`,
        `ALTER TABLE correspondence ADD COLUMN IF NOT EXISTS deadline_source TEXT`,
        `ALTER TABLE correspondence ADD COLUMN IF NOT EXISTS paid_at TIMESTAMP`,
        `ALTER TABLE correspondence ADD COLUMN IF NOT EXISTS assignee TEXT`,
        `ALTER TABLE correspondence ADD COLUMN IF NOT EXISTS query_message TEXT`,
        `ALTER TABLE correspondence ADD COLUMN IF NOT EXISTS query_at TIMESTAMP`,
        `ALTER TABLE correspondence ADD COLUMN IF NOT EXISTS query_by TEXT`,
        `ALTER TABLE correspondence ADD COLUMN IF NOT EXISTS client_answer TEXT`,
        `ALTER TABLE correspondence ADD COLUMN IF NOT EXISTS client_answer_at TIMESTAMP`,
        `ALTER TABLE correspondence ADD COLUMN IF NOT EXISTS client_answer_document_id TEXT`,
        `ALTER TABLE correspondence ADD COLUMN IF NOT EXISTS client_answer_filename TEXT`,
        `ALTER TABLE correspondence ADD COLUMN IF NOT EXISTS history JSONB DEFAULT '[]'::jsonb`,
        `ALTER TABLE correspondence ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP`,
      ];
      for (const sql of alterCols) {
        try {
          await pool.query(sql);
        } catch {
          // column already there / no permission
        }
      }
      tableInitialized = true;
    } catch (err) {
      console.warn('[Correspondence] Table init warning:', err);
    }
  },

  // 1. Read an uploaded letter: text layer or Tesseract OCR + deterministic rules + optional local AI
  async processLetter(
    filePath: string,
    mimeType: string,
    documentId: string,
    opts?: {
      clientId?: string;
      originalFilename?: string;
      receivedDate?: string;
      whatToDo?: string;
    }
  ): Promise<CorrespondenceRecord> {
    await this.initTable();
    const clientId = String(opts?.clientId || '').trim();
    if (!clientId) throw new Error('Correspondence: client is required.');
    const isPdf = pdfExtractor.isPdf(filePath, mimeType);
    let extractedText = '';
    if (isPdf) {
      extractedText = (await pdfExtractor.extractText(filePath)) || '';
    }
    if (!extractedText || extractedText.trim().length < 40) {
      try {
        const ocrPages = await ocrService.extractPages(filePath, mimeType);
        extractedText = ocrPages.map((p) => p.text).join('\n');
      } catch (ocrErr) {
        console.warn('[Correspondence] Tesseract OCR warning:', ocrErr);
      }
    }

    const det = extractDeterministicLetterFields(extractedText, opts?.originalFilename || '');

    let raw: any = null;
    if (ollamaClient.isEnabled() && AI_PROVIDER === 'ollama' && extractedText.trim().length > 20) {
      try {
        const prompt = `
Analyze this German official letter (Finanzamt, Krankenkasse, Rentenversicherung, Agentur für Arbeit, Berufsgenossenschaft, Stadt/Gemeinde, Zoll, IHK) and return ONLY valid JSON:
{
  "sender_name": "exact sender as printed, e.g. Finanzamt Hofheim am Taunus or AOK Hessen",
  "tax_number": "reference / tax number as printed, empty if none",
  "letter_type": "concise subject (max 8 words)",
  "letter_date": "YYYY-MM-DD or empty",
  "deadline": "YYYY-MM-DD only if the letter names a deadline, else empty",
  "amount_to_pay": 0,
  "ai_summary": "one sentence summary in English"
}
Never invent values. Text:
${extractedText.substring(0, 3500)}
`;
        raw = await ollamaClient.generateJson<any>({ prompt });
      } catch {
        // deterministic result is used
      }
    } else if (genAI && fs.existsSync(filePath)) {
      try {
        const fileBuffer = fs.readFileSync(filePath);
        const model = genAI.getGenerativeModel({ model: 'gemini-1.5-flash' });
        const result = await model.generateContent([
          'Extract sender_name, tax_number, letter_type, letter_date (YYYY-MM-DD), deadline (YYYY-MM-DD, only if printed), amount_to_pay (number), ai_summary as JSON. Never invent values.',
          { inlineData: { data: fileBuffer.toString('base64'), mimeType: mimeType || 'application/pdf' } },
        ]);
        const cleanJson = result.response.text().trim().replace(/^```json\s*/, '').replace(/\s*```$/, '').trim();
        raw = JSON.parse(cleanJson);
      } catch {
        // deterministic result is used
      }
    }

    const senderName = det.sender_name || (typeof raw?.sender_name === 'string' && raw.sender_name.trim() ? raw.sender_name.trim().slice(0, 80) : null);
    const cat = senderName ? classifySenderCategory(senderName) : { sender_category: det.sender_category, initials: det.initials, defaultSender: det.sender };
    const letterDate = det.letter_date || normalizeDateToIso(raw?.letter_date) || '';
    const receivedDate = normalizeDateToIso(opts?.receivedDate) || todayIso();
    const request = normalizeClientRequest(opts?.whatToDo);
    let deadline = det.deadline || normalizeDateToIso(raw?.deadline);
    let deadlineSource: CorrespondenceRecord['deadline_source'] = deadline ? 'letter' : null;
    if (!deadline && request === 'Objection') {
      // Objection period (§ 355 AO): one month after the notice is received – based on the receipt date the client entered.
      deadline = addMonthsIso(receivedDate, 1);
      deadlineSource = 'objection_rule';
    }
    const amountVal =
      det.amount_to_pay ?? (typeof raw?.amount_to_pay === 'number' && raw.amount_to_pay > 0 ? Math.round(raw.amount_to_pay * 100) / 100 : null);
    const refNo = det.reference_no || (typeof raw?.tax_number === 'string' ? raw.tax_number.trim().slice(0, 40) : '');
    const title = (typeof raw?.letter_type === 'string' && raw.letter_type.trim() && det.letter_type === 'Official letter'
      ? raw.letter_type.trim()
      : det.letter_type
    ).slice(0, 160);
    const nowIso = new Date().toISOString();

    const record: CorrespondenceRecord = {
      id: `cor_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      client_id: clientId,
      document_id: documentId,
      sender: cat.defaultSender,
      sender_category: cat.sender_category,
      sender_name: senderName,
      initials: cat.initials,
      tax_number: refNo,
      reference_no: refNo,
      letter_type: title,
      letter_date: letterDate,
      received_date: receivedDate,
      deadline,
      deadline_source: deadlineSource,
      urgency: 'HIGH',
      ai_summary: (typeof raw?.ai_summary === 'string' && raw.ai_summary.trim()) || `${senderName || cat.defaultSender}: ${title}`,
      action_proposed: request,
      what_to_do: request,
      status: 'NEW',
      fintax_reply: null,
      amount_to_pay: amountVal,
      due_date: amountVal ? deadline || null : null,
      is_paid: false,
      history: [{ at: nowIso, action: `Uploaded by client (${request})`, actor: 'Client' }],
      original_filename: opts?.originalFilename,
    };

    await this.saveToPostgres(record);
    return record;
  },

  async saveToPostgres(record: CorrespondenceRecord) {
    await this.initTable();
    await pool.query(
      `INSERT INTO correspondence (
         id, client_id, document_id, letter_type, sender, sender_category, initials,
         reference_no, letter_date, received_date, deadline, ai_summary, what_to_do,
         status, fintax_reply, amount_to_pay, due_date, is_paid, sender_name, deadline_source, history, updated_at
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21::jsonb,CURRENT_TIMESTAMP)
       ON CONFLICT (document_id) DO UPDATE SET
         letter_type = EXCLUDED.letter_type,
         sender = EXCLUDED.sender,
         sender_category = EXCLUDED.sender_category,
         initials = EXCLUDED.initials,
         reference_no = EXCLUDED.reference_no,
         letter_date = EXCLUDED.letter_date,
         received_date = EXCLUDED.received_date,
         deadline = EXCLUDED.deadline,
         ai_summary = EXCLUDED.ai_summary,
         what_to_do = EXCLUDED.what_to_do,
         amount_to_pay = EXCLUDED.amount_to_pay,
         due_date = EXCLUDED.due_date,
         sender_name = EXCLUDED.sender_name,
         deadline_source = EXCLUDED.deadline_source,
         updated_at = CURRENT_TIMESTAMP`,
      [
        record.id,
        record.client_id,
        record.document_id,
        record.letter_type,
        record.sender,
        record.sender_category || 'Tax office',
        record.initials || 'FA',
        record.reference_no || record.tax_number || '',
        record.letter_date || '',
        record.received_date || todayIso(),
        record.deadline ? new Date(`${record.deadline}T12:00:00Z`) : null,
        record.ai_summary || '',
        record.what_to_do || 'Please check',
        record.status || 'NEW',
        record.fintax_reply || null,
        record.amount_to_pay ?? null,
        record.due_date || null,
        Boolean(record.is_paid),
        record.sender_name || null,
        record.deadline_source || null,
        JSON.stringify(record.history || []),
      ]
    );
  },

  mapRow(row: any): CorrespondenceRecord {
    const deadlineIso = row.deadline ? new Date(row.deadline).toISOString().split('T')[0] : undefined;
    const cat = classifySenderCategory(`${row.sender_name || ''} ${row.letter_type || ''}`, row.sender_category || row.sender || '');
    const amt = row.amount_to_pay !== null && row.amount_to_pay !== undefined ? Number(row.amount_to_pay) : null;
    const tsIso = (v: any) => (v ? new Date(v).toISOString() : null);
    let history: CorrespondenceHistoryEntry[] = [];
    try {
      history = Array.isArray(row.history) ? row.history : row.history ? JSON.parse(row.history) : [];
    } catch {
      history = [];
    }
    const status = String(row.status || 'NEW').toUpperCase();
    return {
      id: row.id,
      client_id: row.client_id || '',
      document_id: row.document_id,
      letter_type: row.letter_type || 'Official letter',
      sender: row.sender_category || cat.defaultSender,
      sender_category: row.sender_category || cat.sender_category,
      sender_name: row.sender_name || null,
      initials: row.initials || cat.initials,
      tax_number: row.reference_no || '',
      reference_no: row.reference_no || '',
      letter_date: row.letter_date || '',
      received_date: row.received_date || '',
      deadline: deadlineIso,
      deadline_source: row.deadline_source || (deadlineIso ? 'letter' : null),
      urgency: status === 'DONE' ? 'LOW' : 'HIGH',
      ai_summary: row.ai_summary || '',
      action_proposed: normalizeClientRequest(row.what_to_do),
      what_to_do: normalizeClientRequest(row.what_to_do),
      status: (['NEW', 'IN_PROGRESS', 'QUERY', 'DONE'].includes(status) ? status : 'NEW') as CorrespondenceStatus,
      fintax_reply: row.fintax_reply || null,
      amount_to_pay: amt && !Number.isNaN(amt) ? amt : null,
      due_date: row.due_date || (amt ? deadlineIso : null) || null,
      is_paid: Boolean(row.is_paid),
      paid_at: tsIso(row.paid_at),
      assignee: row.assignee || null,
      query_message: row.query_message || null,
      query_at: tsIso(row.query_at),
      query_by: row.query_by || null,
      client_answer: row.client_answer || null,
      client_answer_at: tsIso(row.client_answer_at),
      client_answer_document_id: row.client_answer_document_id || null,
      client_answer_filename: row.client_answer_filename || null,
      history,
      created_at: tsIso(row.created_at),
      updated_at: tsIso(row.updated_at),
      task_id: row.task_id,
      original_filename: row.original_filename,
    };
  },

  /** Fields the client app / portal shows (labels in DE + EN). */
  toClientView(r: CorrespondenceRecord): CorrespondenceClientView {
    const idx = statusIndex(r.status);
    const labels: Record<string, [string, string]> = {
      NEW: ['Neu', 'New'],
      IN_PROGRESS: ['In Bearbeitung', 'In progress'],
      QUERY: ['Rückfrage', 'Query'],
      DONE: ['Erledigt', 'Done'],
    };
    const [de, en] = labels[r.status] || labels.NEW;
    return {
      ...r,
      status_index: idx,
      status_label_de: de,
      status_label_en: en,
      days_left: r.status === 'DONE' ? null : daysUntil(r.deadline),
      has_open_query: r.status === 'QUERY' && Boolean(r.query_message),
      what_to_do_de: REQUEST_DE[r.what_to_do] || r.what_to_do,
      sender_category_de: CATEGORY_DE[r.sender_category] || r.sender_category,
    };
  },

  async getAll(clientId?: string): Promise<CorrespondenceRecord[]> {
    await this.initTable();
    try {
      const res = clientId
        ? await pool.query(
            `SELECT c.*
             FROM correspondence c
             WHERE c.client_id = $1 AND ${DEMO_ROW_SQL}
             ORDER BY CASE WHEN c.status = 'DONE' THEN 1 ELSE 0 END ASC, c.deadline ASC NULLS LAST, c.created_at DESC`,
            [clientId]
          )
        : await pool.query(
            `SELECT c.*
             FROM correspondence c
             WHERE ${DEMO_ROW_SQL}
             ORDER BY CASE WHEN c.status = 'DONE' THEN 1 ELSE 0 END ASC, c.deadline ASC NULLS LAST, c.created_at DESC`
          );
      return res.rows.map((r: any) => this.mapRow(r));
    } catch (err) {
      console.warn('[Correspondence] getAll error:', err);
      return [];
    }
  },

  async getById(id: string): Promise<CorrespondenceRecord | null> {
    await this.initTable();
    const res = await pool.query(`SELECT c.* FROM correspondence c WHERE c.id = $1 AND ${DEMO_ROW_SQL} LIMIT 1`, [id]);
    return res.rows.length ? this.mapRow(res.rows[0]) : null;
  },

  /** "Mark as paid" in the client app = information for FinTax only; it never changes the status. */
  async markPaid(id: string, isPaid = true, actor = 'Client'): Promise<CorrespondenceRecord | null> {
    await this.initTable();
    const entry = { at: new Date().toISOString(), action: isPaid ? 'Client marked as paid' : 'Client removed "paid"', actor };
    const res = await pool.query(
      `UPDATE correspondence
       SET is_paid = $2,
           paid_at = CASE WHEN $2 = TRUE THEN CURRENT_TIMESTAMP ELSE NULL END,
           history = COALESCE(history, '[]'::jsonb) || $3::jsonb,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1
       RETURNING *`,
      [id, isPaid, JSON.stringify([entry])]
    );
    if (res.rows.length === 0) return null;
    return this.mapRow(res.rows[0]);
  },

  /** Client answers a FinTax query (text and/or a file). The item goes back to the office (status IN_PROGRESS). */
  async answerQuery(
    id: string,
    input: { text?: string; documentId?: string | null; filename?: string | null }
  ): Promise<{ ok: boolean; error?: string; letter?: CorrespondenceRecord }> {
    const cur = await this.getById(id);
    if (!cur) return { ok: false, error: 'Letter not found.' };
    if (cur.status !== 'QUERY') return { ok: false, error: 'There is no open question from FinTax for this letter.' };
    const text = String(input.text || '').trim().slice(0, 4000);
    if (!text && !input.documentId) return { ok: false, error: 'Please write an answer or attach a file.' };
    const entry = {
      at: new Date().toISOString(),
      action: `Client answered${text ? `: "${text.slice(0, 200)}"` : ''}${input.filename ? ` (file: ${input.filename})` : ''}`,
      actor: 'Client',
    };
    const res = await pool.query(
      `UPDATE correspondence
       SET client_answer = $2,
           client_answer_at = CURRENT_TIMESTAMP,
           client_answer_document_id = COALESCE($3, client_answer_document_id),
           client_answer_filename = COALESCE($4, client_answer_filename),
           status = 'IN_PROGRESS',
           history = COALESCE(history, '[]'::jsonb) || $5::jsonb,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1
       RETURNING *`,
      [id, text || null, input.documentId || null, input.filename || null, JSON.stringify([entry])]
    );
    return { ok: true, letter: this.mapRow(res.rows[0]) };
  },

  /** Staff actions from the admin screen (a_post). */
  async staffAction(
    id: string,
    payload: {
      action: 'start_working' | 'done' | 'ask_client' | 'assign' | 'save';
      assignee?: string;
      query_message?: string;
      reply_to_client?: string;
      amount_to_pay?: string | number | null;
      due_date?: string | null;
      deadline?: string | null;
      actor?: string;
    }
  ): Promise<{ ok: boolean; error?: string; letter?: CorrespondenceRecord }> {
    const cur = await this.getById(id);
    if (!cur) return { ok: false, error: 'Correspondence item not found' };
    const actor = String(payload.actor || 'FinTax').slice(0, 80);
    const now = new Date().toISOString();
    const hist: CorrespondenceHistoryEntry[] = [];
    const sets: string[] = [];
    const vals: any[] = [id];
    const set = (col: string, val: any) => {
      vals.push(val);
      sets.push(`${col} = $${vals.length}`);
    };

    if (payload.reply_to_client !== undefined) set('fintax_reply', String(payload.reply_to_client || '').trim() || null);
    if (payload.amount_to_pay !== undefined) {
      const rawAmt = String(payload.amount_to_pay ?? '').trim();
      let amt: number | null = null;
      if (rawAmt) {
        const clean = rawAmt.includes(',') ? rawAmt.replace(/\./g, '').replace(',', '.') : rawAmt;
        const n = parseFloat(clean);
        if (Number.isNaN(n) || n < 0) return { ok: false, error: 'Amount is not a valid number.' };
        amt = Math.round(n * 100) / 100 || null;
      }
      set('amount_to_pay', amt);
    }
    if (payload.due_date !== undefined) set('due_date', normalizeDateToIso(payload.due_date) || null);
    if (payload.deadline !== undefined) {
      const dl = normalizeDateToIso(payload.deadline);
      set('deadline', dl ? new Date(`${dl}T12:00:00Z`) : null);
      set('deadline_source', dl ? 'staff' : null);
      hist.push({ at: now, action: `Deadline set to ${dl || '—'}`, actor });
    }

    if (payload.action === 'assign') {
      const who = String(payload.assignee || '').trim();
      if (!who) return { ok: false, error: 'Please choose an employee.' };
      set('assignee', who);
      hist.push({ at: now, action: `Assigned to ${who}`, actor });
    } else if (payload.action === 'start_working') {
      set('status', 'IN_PROGRESS');
      if (!cur.assignee) set('assignee', actor);
      hist.push({ at: now, action: 'Started working (In progress)', actor });
    } else if (payload.action === 'ask_client') {
      const q = String(payload.query_message || '').trim();
      if (!q) return { ok: false, error: 'Please enter a query message for the client.' };
      set('status', 'QUERY');
      set('query_message', q.slice(0, 4000));
      vals.push(new Date());
      sets.push(`query_at = $${vals.length}`);
      set('query_by', actor);
      // a new question needs a new answer
      set('client_answer', null);
      sets.push('client_answer_at = NULL');
      hist.push({ at: now, action: `Query sent to client: "${q.slice(0, 200)}"`, actor });
    } else if (payload.action === 'done') {
      const reply = payload.reply_to_client !== undefined ? String(payload.reply_to_client || '').trim() : String(cur.fintax_reply || '').trim();
      if (!reply) return { ok: false, error: 'A reply to the client is required before marking as Done.' };
      set('status', 'DONE');
      hist.push({
        at: now,
        action: `Replied & marked Done${payload.amount_to_pay ? ` (amount to pay: ${payload.amount_to_pay} €)` : ''}`,
        actor,
      });
    } else if (payload.action === 'save') {
      hist.push({ at: now, action: 'Details saved', actor });
    }

    if (hist.length) {
      vals.push(JSON.stringify(hist));
      sets.push(`history = COALESCE(history, '[]'::jsonb) || $${vals.length}::jsonb`);
    }
    if (sets.length === 0) return { ok: true, letter: cur };
    sets.push('updated_at = CURRENT_TIMESTAMP');
    const res = await pool.query(`UPDATE correspondence SET ${sets.join(', ')} WHERE id = $1 RETURNING *`, vals);
    return { ok: true, letter: this.mapRow(res.rows[0]) };
  },

  /** Legacy endpoint PUT /api/correspondence/:id (staff only): limited field update. */
  async updateLetter(
    id: string,
    patch: Partial<{
      letter_type: string;
      sender_name: string;
      sender_category: string;
      reference_no: string;
      letter_date: string;
      received_date: string;
      what_to_do: string;
    }>
  ): Promise<CorrespondenceRecord | null> {
    const cur = await this.getById(id);
    if (!cur) return null;
    const nextCat = patch.sender_category ? classifySenderCategory('', patch.sender_category) : null;
    const res = await pool.query(
      `UPDATE correspondence
       SET letter_type = $2, sender_name = $3, sender_category = $4, sender = $4, initials = $5,
           reference_no = $6, letter_date = $7, received_date = $8, what_to_do = $9, updated_at = CURRENT_TIMESTAMP
       WHERE id = $1
       RETURNING *`,
      [
        id,
        patch.letter_type ?? cur.letter_type,
        patch.sender_name ?? cur.sender_name ?? null,
        nextCat ? nextCat.sender_category : cur.sender_category,
        nextCat ? nextCat.initials : cur.initials,
        patch.reference_no ?? cur.reference_no ?? '',
        normalizeDateToIso(patch.letter_date) ?? cur.letter_date ?? '',
        normalizeDateToIso(patch.received_date) ?? cur.received_date ?? '',
        patch.what_to_do ? normalizeClientRequest(patch.what_to_do) : cur.what_to_do,
      ]
    );
    return this.mapRow(res.rows[0]);
  },

  async convertToTask(correspondenceId: string, staffId: string) {
    const letter = await this.getById(correspondenceId);
    if (!letter) throw new Error('Correspondence letter not found');
    const taskId = `task_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const taskTitle = `[Frist] ${letter.sender_name || letter.sender}: ${letter.letter_type}`;
    await pool.query(
      `INSERT INTO tasks (id, client_id, created_by, title, description, due_date, status)
       VALUES ($1, $2, $3, $4, $5, $6, 'PENDING')`,
      [
        taskId,
        letter.client_id,
        staffId,
        taskTitle,
        `${letter.ai_summary} (Ref: ${correspondenceId})`,
        letter.deadline ? new Date(`${letter.deadline}T12:00:00Z`) : new Date(Date.now() + 14 * 86400000),
      ]
    );
    return { taskId, title: taskTitle };
  },
};
