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

export type CorrespondenceStatus = 'NEW' | 'IN_PROGRESS' | 'DONE';

export interface CorrespondenceRecord {
  id: string;
  client_id: string;
  document_id: string;
  letter_type: string;
  sender: string;
  sender_category: string; // 'Tax office' | 'Health insurer' | 'Employers’ liability insurance' | 'City / municipality'
  initials: string; // 'FA' | 'KK' | 'BG' | 'ST'
  tax_number?: string;
  reference_no?: string;
  letter_date?: string; // YYYY-MM-DD
  received_date?: string; // YYYY-MM-DD
  deadline?: string; // YYYY-MM-DD
  urgency: 'HIGH' | 'MEDIUM' | 'LOW';
  ai_summary: string;
  action_proposed: string;
  what_to_do: string; // 'Please reply' | 'Please check' | 'For information only'
  status: CorrespondenceStatus; // 'NEW' | 'IN_PROGRESS' | 'DONE'
  fintax_reply?: string | null;
  amount_to_pay?: number | null;
  due_date?: string | null; // YYYY-MM-DD
  is_paid: boolean;
  task_id?: string;
  original_filename?: string;
}

let tableInitialized = false;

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

function classifySenderCategory(text: string, senderHint = ''): {
  sender_category: string;
  initials: string;
  defaultSender: string;
} {
  const combined = `${senderHint} ${text}`.toLowerCase();
  if (/krankenkasse|aok|techniker|\btk\b|barmer|dak|ikk|bkk|knappschaft|beitragsnachweis|health\s*insur/i.test(combined)) {
    return {
      sender_category: 'Health insurer',
      initials: 'KK',
      defaultSender: 'Health insurer',
    };
  }
  if (/berufsgenossenschaft|\bbg\b|unfallversicherung|bghw|bgbau|bgetem|bgn|employers.*liability/i.test(combined)) {
    return {
      sender_category: 'Employers’ liability insurance',
      initials: 'BG',
      defaultSender: 'Employers’ liability insurance',
    };
  }
  if (/stadt\b|gemeinde|gewerbesteuer|stadtkasse|kommunal|rathaus|magistrat|city|municipality/i.test(combined)) {
    return {
      sender_category: 'City / municipality',
      initials: 'ST',
      defaultSender: 'City / municipality',
    };
  }
  return {
    sender_category: 'Tax office',
    initials: 'FA',
    defaultSender: 'Tax office',
  };
}

function extractDeterministicLetterFields(rawText: string, originalFilename = '') {
  const text = (rawText || '').trim();
  const cat = classifySenderCategory(text, originalFilename);

  // Reference / Tax Number
  const refMatch =
    text.match(
      /(?:Aktenzeichen|Steuernummer|St\.-?Nr\.?|Beitragsnummer|Kassenzeichen|Referenz|Reference|Az\.?)[:\s#.-]*([A-Z0-9]{2,6}[-/\s][A-Z0-9-/\s]{3,20}|\d{2,3}\/\d{3}\/\d{4,6}|\d{3}\s+\d{3}\s+\d{4,6})/i
    ) || text.match(/\b(BN-\d{4}-\d{2}-\d{3,6}|GewSt\s*\d{4}\/\d{2,5})\b/i);
  const reference_no = refMatch ? refMatch[1].trim().slice(0, 40) : `REF-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`;

  // Dates
  const allDates: string[] = [];
  for (const m of text.matchAll(/\b(\d{1,2}[./-]\d{1,2}[./-]20\d{2}|20\d{2}-\d{2}-\d{2})\b/g)) {
    const iso = normalizeDateToIso(m[1]);
    if (iso && !allDates.includes(iso)) allDates.push(iso);
  }
  const todayIso = new Date().toISOString().split('T')[0];
  const letter_date = allDates[0] || todayIso;

  // Deadline / Due Date
  let deadline: string | undefined;
  const deadlineMatch = text.match(
    /(?:Frist|bis\s+zum|spätestens|deadline|due\s+by|by|fällig\s+am|Zahlung\s+bis)[:\s]*(\d{1,2}[./-]\d{1,2}[./-]20\d{2}|20\d{2}-\d{2}-\d{2})/i
  );
  if (deadlineMatch) {
    deadline = normalizeDateToIso(deadlineMatch[1]);
  } else if (allDates.length > 1) {
    deadline = allDates[allDates.length - 1];
  } else {
    deadline = new Date(Date.now() + 14 * 86400000).toISOString().split('T')[0];
  }

  // Amount to pay
  let amount_to_pay: number | null = null;
  const amtMatch =
    text.match(
      /(?:zu\s+zahlen|Nachzahlung|Zahllast|Vorauszahlung|Gesamtbetrag|Beitrag|Please\s+pay|To\s+pay|Amount\s+due)[:\s€EUR]*(\d{1,3}(?:[.,]\d{3})*[.,]\d{2})\s*(?:EUR|€)?/i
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

  // Subject / Title
  let letter_type = 'Official correspondence';
  if (/körperschaftsteuer|corporate\s*tax/i.test(text)) {
    letter_type = `Corporate tax assessment ${letter_date.slice(0, 4)}`;
  } else if (/umsatzsteuer|vat\s*assessment/i.test(text)) {
    letter_type = `VAT assessment ${letter_date.slice(0, 4)}`;
  } else if (/gewerbesteuer|trade\s*tax/i.test(text)) {
    letter_type = 'Trade tax prepayment';
  } else if (/beitragsnachweis|contribution\s*statement/i.test(text)) {
    letter_type = 'Query about contribution statement';
  } else if (/beitragsbescheid|contribution\s*notice/i.test(text)) {
    letter_type = `Contribution notice ${letter_date.slice(0, 4)}`;
  } else {
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length >= 6 && l.length <= 75 && !/^(datum|seite|herrn|frau|telefon|iban|bic)/i.test(l));
    if (lines.length > 0) {
      letter_type = lines[0];
    } else if (originalFilename) {
      letter_type = originalFilename.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
    }
  }

  const what_to_do = amount_to_pay && amount_to_pay > 0 ? 'Please check' : 'Please reply';

  return {
    sender: cat.defaultSender,
    sender_category: cat.sender_category,
    initials: cat.initials,
    letter_type,
    reference_no,
    letter_date,
    received_date: todayIso,
    deadline,
    amount_to_pay,
    due_date: amount_to_pay ? deadline : null,
    what_to_do,
  };
}

export const correspondenceService = {
  async initTable(): Promise<void> {
    if (tableInitialized) return;
    try {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS correspondence (
          id TEXT PRIMARY KEY,
          client_id TEXT DEFAULT 'user_client_1',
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
          what_to_do TEXT DEFAULT 'Please reply',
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
        `ALTER TABLE correspondence ADD COLUMN IF NOT EXISTS client_id TEXT DEFAULT 'user_client_1'`,
        `ALTER TABLE correspondence ADD COLUMN IF NOT EXISTS sender_category TEXT DEFAULT 'Tax office'`,
        `ALTER TABLE correspondence ADD COLUMN IF NOT EXISTS initials TEXT DEFAULT 'FA'`,
        `ALTER TABLE correspondence ADD COLUMN IF NOT EXISTS reference_no TEXT`,
        `ALTER TABLE correspondence ADD COLUMN IF NOT EXISTS letter_date TEXT`,
        `ALTER TABLE correspondence ADD COLUMN IF NOT EXISTS received_date TEXT`,
        `ALTER TABLE correspondence ADD COLUMN IF NOT EXISTS what_to_do TEXT DEFAULT 'Please reply'`,
        `ALTER TABLE correspondence ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'NEW'`,
        `ALTER TABLE correspondence ADD COLUMN IF NOT EXISTS fintax_reply TEXT`,
        `ALTER TABLE correspondence ADD COLUMN IF NOT EXISTS amount_to_pay NUMERIC(12,2)`,
        `ALTER TABLE correspondence ADD COLUMN IF NOT EXISTS due_date TEXT`,
        `ALTER TABLE correspondence ADD COLUMN IF NOT EXISTS is_paid BOOLEAN DEFAULT FALSE`,
        `ALTER TABLE correspondence ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP`,
      ];
      for (const sql of alterCols) {
        await pool.query(sql).catch(() => {});
      }
      tableInitialized = true;
    } catch (err) {
      console.warn('[Correspondence] Table init warning:', err);
    }
  },

  async ensureClientSeeded(clientId: string): Promise<void> {
    await this.initTable();
    try {
      const countRes = await pool.query(`SELECT COUNT(*)::int AS cnt FROM correspondence WHERE client_id = $1`, [clientId]);
      if ((countRes.rows[0]?.cnt || 0) > 0) return;

      const seeds: CorrespondenceRecord[] = [
        {
          id: `cor_${clientId}_kk_1`,
          client_id: clientId,
          document_id: `doc_${clientId}_kk_1`,
          letter_type: 'Query about October contribution statement',
          sender: 'Health insurer',
          sender_category: 'Health insurer',
          initials: 'KK',
          reference_no: 'BN-2026-10-4471',
          letter_date: '2026-11-22',
          received_date: '2026-11-24',
          deadline: '2026-12-02',
          urgency: 'HIGH',
          ai_summary: 'Query regarding October contribution statement BN-2026-10-4471.',
          action_proposed: 'Please reply',
          what_to_do: 'Please reply',
          status: 'NEW',
          fintax_reply: null,
          amount_to_pay: null,
          due_date: null,
          is_paid: false,
        },
        {
          id: `cor_${clientId}_fa_2`,
          client_id: clientId,
          document_id: `doc_${clientId}_fa_2`,
          letter_type: 'Corporate tax assessment 2025',
          sender: 'Tax office',
          sender_category: 'Tax office',
          initials: 'FA',
          reference_no: '035 228 61234',
          letter_date: '2026-11-14',
          received_date: '2026-11-17',
          deadline: '2026-12-14',
          urgency: 'MEDIUM',
          ai_summary: 'Corporate tax assessment 2025 checked and verified.',
          action_proposed: 'Please check',
          what_to_do: 'Please check',
          status: 'IN_PROGRESS',
          fintax_reply: 'We checked the assessment and it is correct. Please pay €1,240.00 by the due date.',
          amount_to_pay: 1240.0,
          due_date: '2026-12-17',
          is_paid: false,
        },
        {
          id: `cor_${clientId}_st_3`,
          client_id: clientId,
          document_id: `doc_${clientId}_st_3`,
          letter_type: 'Trade tax prepayment',
          sender: 'City / municipality',
          sender_category: 'City / municipality',
          initials: 'ST',
          reference_no: 'GewSt 2026/118',
          letter_date: '2026-10-17',
          received_date: '2026-10-20',
          deadline: '2026-11-06',
          urgency: 'LOW',
          ai_summary: 'Trade tax prepayment notice.',
          action_proposed: 'For information only',
          what_to_do: 'For information only',
          status: 'DONE',
          fintax_reply: 'Prepayment is set correctly, no further action needed.',
          amount_to_pay: 380.0,
          due_date: '2026-11-06',
          is_paid: true,
        },
        {
          id: `cor_${clientId}_bg_4`,
          client_id: clientId,
          document_id: `doc_${clientId}_bg_4`,
          letter_type: 'Contribution notice 2025',
          sender: 'Employers’ liability insurance',
          sender_category: 'Employers’ liability insurance',
          initials: 'BG',
          reference_no: 'BG-2025-88210',
          letter_date: '2026-09-12',
          received_date: '2026-09-15',
          deadline: '2026-10-12',
          urgency: 'LOW',
          ai_summary: 'Annual employers liability insurance contribution notice.',
          action_proposed: 'For information only',
          what_to_do: 'For information only',
          status: 'DONE',
          fintax_reply: 'Contribution verified and archived.',
          amount_to_pay: 612.5,
          due_date: '2026-10-12',
          is_paid: true,
        },
      ];

      for (const s of seeds) {
        await this.saveToPostgres(s);
      }
    } catch (err) {
      console.warn('[Correspondence] Seed warning:', err);
    }
  },

  // 1. Process Tax Office / Authority Letter with Tesseract OCR + Deterministic Regex + optional AI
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
    const clientId = opts?.clientId || 'user_client_1';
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
Analyze this German official letter (Finanzamt, Krankenkasse, Berufsgenossenschaft, Stadt/Gemeinde) and return ONLY valid JSON:
{
  "sender": "Tax office | Health insurer | Employers’ liability insurance | City / municipality",
  "tax_number": "reference or tax number",
  "letter_type": "concise subject title",
  "letter_date": "YYYY-MM-DD",
  "deadline": "YYYY-MM-DD or empty",
  "amount_to_pay": 0,
  "ai_summary": "concise summary",
  "action_proposed": "Please reply | Please check | For information only"
}
Text:
${extractedText.substring(0, 3500)}
`;
        raw = await ollamaClient.generateJson<any>({ prompt });
      } catch {
        // fallback to deterministic
      }
    } else if (!raw && genAI && fs.existsSync(filePath)) {
      try {
        const fileBuffer = fs.readFileSync(filePath);
        const base64Data = fileBuffer.toString('base64');
        const model = genAI.getGenerativeModel({ model: 'gemini-1.5-flash' });
        const result = await model.generateContent([
          'Extract sender, tax_number, letter_type, letter_date (YYYY-MM-DD), deadline (YYYY-MM-DD), amount_to_pay (number) as JSON.',
          { inlineData: { data: base64Data, mimeType: mimeType || 'application/pdf' } },
        ]);
        const cleanJson = result.response.text().trim().replace(/^```json\s*/, '').replace(/\s*```$/, '').trim();
        raw = JSON.parse(cleanJson);
      } catch {
        // fallback to deterministic
      }
    }

    const cat = classifySenderCategory(`${raw?.sender || ''} ${extractedText}`, opts?.originalFilename);
    const letterDate = normalizeDateToIso(raw?.letter_date) || det.letter_date;
    const deadlineDate = normalizeDateToIso(raw?.deadline) || det.deadline;
    const amountVal =
      typeof raw?.amount_to_pay === 'number' && raw.amount_to_pay > 0
        ? raw.amount_to_pay
        : det.amount_to_pay;
    const whatToDo =
      opts?.whatToDo ||
      (raw?.action_proposed && /reply|check|information/i.test(raw.action_proposed)
        ? raw.action_proposed
        : det.what_to_do);

    const letterId = `cor_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const record: CorrespondenceRecord = {
      id: letterId,
      client_id: clientId,
      document_id: documentId,
      sender: cat.defaultSender,
      sender_category: cat.sender_category,
      initials: cat.initials,
      tax_number: raw?.tax_number || det.reference_no,
      reference_no: raw?.tax_number || det.reference_no,
      letter_type: raw?.letter_type || det.letter_type,
      letter_date: letterDate,
      received_date: normalizeDateToIso(opts?.receivedDate) || det.received_date,
      deadline: deadlineDate,
      urgency: 'HIGH',
      ai_summary: raw?.ai_summary || `${cat.defaultSender}: ${raw?.letter_type || det.letter_type}`,
      action_proposed: whatToDo,
      what_to_do: whatToDo,
      status: 'NEW',
      fintax_reply: null,
      amount_to_pay: amountVal ?? null,
      due_date: amountVal ? deadlineDate || null : null,
      is_paid: false,
      original_filename: opts?.originalFilename,
    };

    await this.saveToPostgres(record);
    return record;
  },

  async saveToPostgres(record: CorrespondenceRecord) {
    await this.initTable();
    try {
      await pool.query(
        `INSERT INTO correspondence (
           id, client_id, document_id, letter_type, sender, sender_category, initials,
           reference_no, letter_date, received_date, deadline, ai_summary, what_to_do,
           status, fintax_reply, amount_to_pay, due_date, is_paid
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
         ON CONFLICT (document_id) DO UPDATE SET
           client_id = EXCLUDED.client_id,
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
           status = EXCLUDED.status,
           fintax_reply = EXCLUDED.fintax_reply,
           amount_to_pay = EXCLUDED.amount_to_pay,
           due_date = EXCLUDED.due_date,
           is_paid = EXCLUDED.is_paid`,
        [
          record.id,
          record.client_id || 'user_client_1',
          record.document_id,
          record.letter_type,
          record.sender,
          record.sender_category || 'Tax office',
          record.initials || 'FA',
          record.reference_no || record.tax_number || '',
          record.letter_date || new Date().toISOString().split('T')[0],
          record.received_date || new Date().toISOString().split('T')[0],
          record.deadline ? new Date(record.deadline) : null,
          record.ai_summary || '',
          record.what_to_do || 'Please reply',
          record.status || 'NEW',
          record.fintax_reply || null,
          record.amount_to_pay ?? null,
          record.due_date || null,
          Boolean(record.is_paid),
        ]
      );
    } catch (err: any) {
      console.error('[PostgreSQL] Failed to save correspondence:', err);
    }
  },

  mapRow(row: any): CorrespondenceRecord {
    const deadlineIso = row.deadline ? new Date(row.deadline).toISOString().split('T')[0] : undefined;
    const cat = classifySenderCategory(`${row.sender_category || ''} ${row.sender || ''} ${row.letter_type || ''}`);
    const amt = row.amount_to_pay !== null && row.amount_to_pay !== undefined ? Number(row.amount_to_pay) : null;
    return {
      id: row.id,
      client_id: row.client_id || 'user_client_1',
      document_id: row.document_id,
      letter_type: row.letter_type || 'Behördenschreiben',
      sender: row.sender || cat.defaultSender,
      sender_category: row.sender_category || cat.sender_category,
      initials: row.initials || cat.initials,
      tax_number: row.reference_no || '',
      reference_no: row.reference_no || '',
      letter_date: row.letter_date || deadlineIso || new Date().toISOString().split('T')[0],
      received_date: row.received_date || row.letter_date || new Date().toISOString().split('T')[0],
      deadline: deadlineIso,
      urgency: row.status === 'DONE' ? 'LOW' : 'HIGH',
      ai_summary: row.ai_summary || '',
      action_proposed: row.what_to_do || 'Please reply',
      what_to_do: row.what_to_do || 'Please reply',
      status: (row.status as CorrespondenceStatus) || 'NEW',
      fintax_reply: row.fintax_reply || null,
      amount_to_pay: amt && !Number.isNaN(amt) ? amt : null,
      due_date: row.due_date || deadlineIso || null,
      is_paid: Boolean(row.is_paid),
      task_id: row.task_id,
      original_filename: row.original_filename,
    };
  },

  async getAll(clientId?: string): Promise<CorrespondenceRecord[]> {
    await this.initTable();
    if (clientId) {
      await this.ensureClientSeeded(clientId);
    }
    try {
      const res = clientId
        ? await pool.query(
            `SELECT c.*, d.original_filename
             FROM correspondence c
             LEFT JOIN documents d ON d.id = c.document_id
             WHERE c.client_id = $1
             ORDER BY CASE WHEN c.status = 'DONE' THEN 1 ELSE 0 END ASC, c.deadline ASC NULLS LAST, c.created_at DESC`,
            [clientId]
          )
        : await pool.query(
            `SELECT c.*, d.original_filename
             FROM correspondence c
             LEFT JOIN documents d ON d.id = c.document_id
             ORDER BY CASE WHEN c.status = 'DONE' THEN 1 ELSE 0 END ASC, c.deadline ASC NULLS LAST, c.created_at DESC`
          );

      return res.rows.map((r: any) => this.mapRow(r));
    } catch (err) {
      console.warn('[Correspondence] getAll error:', err);
      return [];
    }
  },

  async markPaid(id: string, isPaid = true): Promise<CorrespondenceRecord | null> {
    await this.initTable();
    const res = await pool.query(
      `UPDATE correspondence
       SET is_paid = $2,
           status = CASE WHEN $2 = TRUE THEN 'DONE' ELSE status END
       WHERE id = $1
       RETURNING *`,
      [id, isPaid]
    );
    if (res.rows.length === 0) return null;
    return this.mapRow(res.rows[0]);
  },

  async updateLetter(
    id: string,
    patch: Partial<{
      letter_type: string;
      sender: string;
      sender_category: string;
      reference_no: string;
      letter_date: string;
      received_date: string;
      deadline: string | null;
      what_to_do: string;
      status: CorrespondenceStatus;
      fintax_reply: string | null;
      amount_to_pay: number | null;
      due_date: string | null;
      is_paid: boolean;
    }>
  ): Promise<CorrespondenceRecord | null> {
    await this.initTable();
    const existingRes = await pool.query(`SELECT * FROM correspondence WHERE id = $1 LIMIT 1`, [id]);
    if (existingRes.rows.length === 0) return null;
    const cur = this.mapRow(existingRes.rows[0]);

    const nextSenderCat = patch.sender_category ?? cur.sender_category;
    const cat = classifySenderCategory(`${nextSenderCat} ${patch.sender ?? cur.sender}`);
    const nextDeadline = patch.deadline !== undefined ? normalizeDateToIso(patch.deadline) : cur.deadline;

    const updatedRes = await pool.query(
      `UPDATE correspondence
       SET letter_type = $2,
           sender = $3,
           sender_category = $4,
           initials = $5,
           reference_no = $6,
           letter_date = $7,
           received_date = $8,
           deadline = $9,
           what_to_do = $10,
           status = $11,
           fintax_reply = $12,
           amount_to_pay = $13,
           due_date = $14,
           is_paid = $15
       WHERE id = $1
       RETURNING *`,
      [
        id,
        patch.letter_type ?? cur.letter_type,
        patch.sender ?? cur.sender,
        cat.sender_category,
        cat.initials,
        patch.reference_no ?? cur.reference_no ?? '',
        normalizeDateToIso(patch.letter_date) ?? cur.letter_date,
        normalizeDateToIso(patch.received_date) ?? cur.received_date,
        nextDeadline ? new Date(nextDeadline) : null,
        patch.what_to_do ?? cur.what_to_do,
        patch.status ?? cur.status,
        patch.fintax_reply !== undefined ? patch.fintax_reply : cur.fintax_reply,
        patch.amount_to_pay !== undefined ? patch.amount_to_pay : cur.amount_to_pay,
        patch.due_date !== undefined ? normalizeDateToIso(patch.due_date) || patch.due_date : cur.due_date,
        patch.is_paid !== undefined ? Boolean(patch.is_paid) : cur.is_paid,
      ]
    );
    return this.mapRow(updatedRes.rows[0]);
  },

  async convertToTask(correspondenceId: string, clientId = 'user_client_1', staffId = 'user_staff_1') {
    await this.initTable();
    const cRes = await pool.query('SELECT * FROM correspondence WHERE id = $1', [correspondenceId]);
    if (cRes.rows.length === 0) {
      throw new Error('Correspondence letter not found');
    }

    const letter = cRes.rows[0];
    const taskId = `task_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const taskTitle = `[Frist] ${letter.sender}: ${letter.letter_type}`;
    const taskDescription = `${letter.ai_summary} (Ref: ${correspondenceId})`;

    await pool.query(
      `INSERT INTO tasks (id, client_id, created_by, title, description, due_date, status)
       VALUES ($1, $2, $3, $4, $5, $6, 'PENDING')`,
      [
        taskId,
        letter.client_id || clientId,
        staffId,
        taskTitle,
        taskDescription,
        letter.deadline || new Date(Date.now() + 14 * 86400000),
      ]
    );

    return { taskId, title: taskTitle };
  },

  async seedDemoLetter(clientId = 'user_client_1') {
    await this.ensureClientSeeded(clientId);
    const all = await this.getAll(clientId);
    return { id: all[0]?.id, docId: all[0]?.document_id, count: all.length };
  },
};
