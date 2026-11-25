import fs from 'fs';
import { pool } from './pgClient.js';
import { ocrService } from './ocrService.js';
import { ollamaClient } from './ollamaClient.js';

export interface BankAccountRecord {
  id: string;
  client_id: string;
  account_name: string;
  iban: string;
  iban_compact: string;
  last4: string;
  bank_name?: string | null;
  bic?: string | null;
  created_at: string;
  updated_at: string;
}

export interface CardScanResult {
  success: boolean;
  iban: string;
  iban_compact: string;
  last4: string;
  bank_name: string;
  bic: string;
  valid_checksum: boolean;
  source: 'ocr' | 'ollama' | 'none';
  message?: string;
}

let bankAccountsTableInitialized = false;

const KNOWN_GERMAN_BANKS: Array<{ pattern: RegExp; name: string }> = [
  { pattern: /\bkreissparkasse\b/i, name: 'Kreissparkasse' },
  { pattern: /\bstadtsparkasse\b/i, name: 'Stadtsparkasse' },
  { pattern: /\bsparkasse\b/i, name: 'Sparkasse' },
  { pattern: /\bcommerzbank\b/i, name: 'Commerzbank' },
  { pattern: /\bdeutsche\s*bank\b/i, name: 'Deutsche Bank' },
  { pattern: /\bvolksbank\b/i, name: 'Volksbank' },
  { pattern: /\braiffeisenbank\b/i, name: 'Raiffeisenbank' },
  { pattern: /\bvr[-\s]*bank\b/i, name: 'VR-Bank' },
  { pattern: /\bpostbank\b/i, name: 'Postbank' },
  { pattern: /\bhypovereinsbank\b|\bhvb\b|\bunicredit\b/i, name: 'HypoVereinsbank' },
  { pattern: /\bdkb\b|\bdeutsche\s*kreditbank\b/i, name: 'DKB' },
  { pattern: /\bing\b|\bing[-\s]*diba\b/i, name: 'ING' },
  { pattern: /\bn26\b/i, name: 'N26' },
  { pattern: /\btargobank\b/i, name: 'Targobank' },
  { pattern: /\bsantander\b/i, name: 'Santander' },
  { pattern: /\bcomdirect\b/i, name: 'comdirect' },
  { pattern: /\bconsorsbank\b/i, name: 'Consorsbank' },
  { pattern: /\bsparda\b/i, name: 'Sparda-Bank' },
  { pattern: /\bbank\s*1\s*saar\b/i, name: 'Bank 1 Saar' },
  { pattern: /\brevolut\b/i, name: 'Revolut' },
  { pattern: /\bwise\b/i, name: 'Wise' },
  { pattern: /\bbunq\b/i, name: 'bunq' },
  { pattern: /\bqonto\b/i, name: 'Qonto' },
  { pattern: /\bfinom\b/i, name: 'Finom' },
  { pattern: /\bholvi\b/i, name: 'Holvi' },
];

export function normalizeIban(raw: string): string {
  return String(raw || '')
    .replace(/[øØöÖ]/g, '0')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

export function formatIban(compact: string): string {
  const clean = normalizeIban(compact);
  return clean.replace(/(.{4})/g, '$1 ').trim();
}

export function isValidIban(raw: string): boolean {
  const iban = normalizeIban(raw);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban)) return false;
  if (iban.startsWith('DE') && iban.length !== 22) return false;

  const rearranged = iban.slice(4) + iban.slice(0, 4);
  let remainder = 0;
  for (let i = 0; i < rearranged.length; i++) {
    const code = rearranged.charCodeAt(i);
    if (code >= 48 && code <= 57) {
      remainder = (remainder * 10 + (code - 48)) % 97;
    } else if (code >= 65 && code <= 90) {
      const val = code - 55; // A=10 .. Z=35
      remainder = (remainder * 100 + val) % 97;
    } else {
      return false;
    }
  }
  return remainder === 1;
}

function repairOcrIbanDigits(rawCandidate: string): string {
  const compact = normalizeIban(rawCandidate);
  if (compact.length < 15) return compact;
  const country = compact.slice(0, 2);
  let rest = compact.slice(2);

  // German & numeric-BBAN IBANs only contain digits after the country code
  if (/^(DE|AT|CH|PL|BE|CZ|ES|IT|PT|GR|HR|HU|SK|SI|LT|EE)$/.test(country)) {
    rest = rest
      .replace(/[OQ]/g, '0')
      .replace(/[IL]/g, '1')
      .replace(/Z/g, '2')
      .replace(/S/g, '5')
      .replace(/G/g, '6')
      .replace(/B/g, '8');
  } else {
    // At minimum, check digits at positions 2..3 must always be numeric
    const check = rest
      .slice(0, 2)
      .replace(/[OQ]/g, '0')
      .replace(/[IL]/g, '1')
      .replace(/Z/g, '2')
      .replace(/S/g, '5')
      .replace(/B/g, '8');
    rest = check + rest.slice(2);
  }
  return country + rest;
}

export function extractIbanCandidate(text: string): {
  compact: string;
  formatted: string;
  validChecksum: boolean;
} | null {
  if (!text) return null;

  const candidates: string[] = [];
  const labeledMatches = text.matchAll(/IBAN\s*[:#-]?\s*([A-Z]{2}[^\r\n]{10,45})/gi);
  for (const m of labeledMatches) {
    if (m[1]) candidates.push(m[1]);
  }

  const genericMatches = text.matchAll(/\b([A-Z]{2}\s*[0-9OIl]{2}(?:[\s-]*[A-Z0-9]{2,5}){3,8})\b/gi);
  for (const m of genericMatches) {
    if (m[1]) candidates.push(m[1]);
  }

  // Also test whitespace-collapsed uppercase lines for split IBAN digits
  for (const line of text.split(/\r?\n/)) {
    const collapsed = line.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const match = collapsed.match(/([A-Z]{2}\d{2}[A-Z0-9]{11,30})/);
    if (match?.[1]) candidates.push(match[1]);
  }

  let fallbackCandidate: { compact: string; formatted: string; validChecksum: boolean } | null = null;

  for (const raw of candidates) {
    const variants = [normalizeIban(raw), repairOcrIbanDigits(raw)];
    for (const v of variants) {
      // Trim trailing non-IBAN tail if DE exceeded 22 characters due to adjacent text
      const trimmed = v.startsWith('DE') && v.length > 22 ? v.slice(0, 22) : v;
      if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(trimmed)) continue;
      if (isValidIban(trimmed)) {
        return {
          compact: trimmed,
          formatted: formatIban(trimmed),
          validChecksum: true,
        };
      }
      if (!fallbackCandidate && (!trimmed.startsWith('DE') || trimmed.length === 22)) {
        fallbackCandidate = {
          compact: trimmed,
          formatted: formatIban(trimmed),
          validChecksum: false,
        };
      }
    }
  }

  return fallbackCandidate;
}

function detectBankMetadata(text: string): { bankName: string; bic: string } {
  let bankName = '';
  for (const entry of KNOWN_GERMAN_BANKS) {
    if (entry.pattern.test(text)) {
      bankName = entry.name;
      break;
    }
  }

  let bic = '';
  const bicMatch = text.match(/\bBIC\s*[:#-]?\s*([A-Z]{4}[A-Z]{2}[A-Z0-9]{2}(?:[A-Z0-9]{3})?)\b/i);
  if (bicMatch?.[1]) {
    bic = bicMatch[1].toUpperCase();
  }

  return { bankName, bic };
}

export const bankAccountService = {
  async initTables() {
    if (bankAccountsTableInitialized) return;
    try {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS bank_accounts (
          id VARCHAR(64) PRIMARY KEY,
          client_id VARCHAR(64) NOT NULL,
          account_name VARCHAR(160) NOT NULL,
          iban VARCHAR(64) NOT NULL,
          iban_compact VARCHAR(48) NOT NULL,
          last4 VARCHAR(8) NOT NULL,
          bank_name VARCHAR(160),
          bic VARCHAR(32),
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        );

        CREATE INDEX IF NOT EXISTS idx_bank_accounts_client_id
          ON bank_accounts (client_id);
      `);
      bankAccountsTableInitialized = true;
      console.log('[PostgreSQL] bank_accounts table initialized.');
    } catch (err) {
      console.error('[PostgreSQL] Failed to initialize bank_accounts table:', err);
    }
  },

  async listAccounts(clientId: string): Promise<BankAccountRecord[]> {
    await this.initTables();
    const res = await pool.query(
      `SELECT id, client_id, account_name, iban, iban_compact, last4, bank_name, bic, created_at, updated_at
       FROM bank_accounts
       WHERE client_id = $1
       ORDER BY created_at ASC`,
      [clientId]
    );
    return res.rows;
  },

  async createAccount(payload: {
    client_id: string;
    iban: string;
    label?: string;
    bank_name?: string;
    bic?: string;
  }): Promise<BankAccountRecord> {
    await this.initTables();
    const compact = normalizeIban(payload.iban);
    if (!compact || compact.length < 8) {
      throw new Error('A valid IBAN is required.');
    }

    const formatted = formatIban(compact);
    const last4 = compact.slice(-4);
    const label = (payload.label || '').trim();
    const bankName = (payload.bank_name || '').trim() || null;
    const bic = (payload.bic || '').trim().toUpperCase() || null;
    const accountName = label || bankName || `Bank (${compact.slice(0, 4)})`;

    // Upsert by (client_id, iban_compact) so duplicate additions update the label cleanly
    const existing = await pool.query(
      `SELECT id FROM bank_accounts WHERE client_id = $1 AND iban_compact = $2 LIMIT 1`,
      [payload.client_id, compact]
    );

    if (existing.rows.length > 0) {
      const updated = await pool.query(
        `UPDATE bank_accounts
         SET account_name = $1,
             iban = $2,
             last4 = $3,
             bank_name = COALESCE($4, bank_name),
             bic = COALESCE($5, bic),
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $6
         RETURNING *`,
        [accountName, formatted, last4, bankName, bic, existing.rows[0].id]
      );
      return updated.rows[0];
    }

    const id = `bank_acc_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const inserted = await pool.query(
      `INSERT INTO bank_accounts (
         id, client_id, account_name, iban, iban_compact, last4, bank_name, bic, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
       RETURNING *`,
      [id, payload.client_id, accountName, formatted, compact, last4, bankName, bic]
    );
    return inserted.rows[0];
  },

  async deleteAccount(id: string, clientId?: string): Promise<boolean> {
    await this.initTables();
    const res = clientId
      ? await pool.query(`DELETE FROM bank_accounts WHERE id = $1 AND client_id = $2 RETURNING id`, [id, clientId])
      : await pool.query(`DELETE FROM bank_accounts WHERE id = $1 RETURNING id`, [id]);
    return res.rows.length > 0;
  },

  async scanBankCard(filePath: string, mimeType: string): Promise<CardScanResult> {
    let combinedText = '';

    // 1. Offline CPU OCR (WinRT on Windows / Tesseract on Linux)
    try {
      const pages = await ocrService.extractPages(filePath, mimeType);
      combinedText = pages.map((p) => p.text).filter(Boolean).join('\n');
    } catch (err: any) {
      console.warn('[Bank Card Scan] OCR extraction warning:', err?.message || err);
    }

    const metaFromOcr = detectBankMetadata(combinedText);
    let candidate = extractIbanCandidate(combinedText);

    if (candidate?.validChecksum) {
      return {
        success: true,
        iban: candidate.formatted,
        iban_compact: candidate.compact,
        last4: candidate.compact.slice(-4),
        bank_name: metaFromOcr.bankName,
        bic: metaFromOcr.bic,
        valid_checksum: true,
        source: 'ocr',
      };
    }

    // 2. Local Ollama Vision fallback if available and OCR missed / couldn't verify IBAN
    try {
      if (await ollamaClient.isAvailable()) {
        const base64Data = fs.readFileSync(filePath).toString('base64');
        const prompt = `Look closely at this bank debit/credit card image and extract the printed IBAN, bank name, and BIC if visible.
Return ONLY valid JSON with no markdown or extra text:
{"iban": "DE00 0000 0000 0000 0000 00", "bank_name": "Sparkasse", "bic": ""}
If IBAN is not visible, return {"iban": "", "bank_name": "", "bic": ""}.`;

        const aiData = await ollamaClient.generateJson<any>({
          prompt,
          images: [base64Data],
        });

        const aiIbanRaw = String(aiData?.iban || '');
        const aiCandidate = extractIbanCandidate(aiIbanRaw) || extractIbanCandidate(`IBAN ${aiIbanRaw}`);
        if (aiCandidate) {
          return {
            success: true,
            iban: aiCandidate.formatted,
            iban_compact: aiCandidate.compact,
            last4: aiCandidate.compact.slice(-4),
            bank_name: String(aiData?.bank_name || '').trim() || metaFromOcr.bankName,
            bic: String(aiData?.bic || '').trim().toUpperCase() || metaFromOcr.bic,
            valid_checksum: aiCandidate.validChecksum,
            source: 'ollama',
          };
        }
      }
    } catch (err: any) {
      console.warn('[Bank Card Scan] Ollama vision warning:', err?.message || err);
    }

    // 3. Return unverified OCR candidate if one was parsed cleanly
    if (candidate) {
      return {
        success: true,
        iban: candidate.formatted,
        iban_compact: candidate.compact,
        last4: candidate.compact.slice(-4),
        bank_name: metaFromOcr.bankName,
        bic: metaFromOcr.bic,
        valid_checksum: false,
        source: 'ocr',
      };
    }

    return {
      success: false,
      iban: '',
      iban_compact: '',
      last4: '',
      bank_name: metaFromOcr.bankName,
      bic: metaFromOcr.bic,
      valid_checksum: false,
      source: 'none',
      message: 'Could not detect an IBAN on the card image. Please check image clarity or type the IBAN manually.',
    };
  },
};
