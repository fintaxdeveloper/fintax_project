import { pool } from './pgClient.js';
import { ocrService } from './ocrService.js';
import { bankAccountService } from './bankAccountService.js';

export type LegalForm = 'Sole proprietorship' | 'GmbH / UG';
export type BusinessSituation = 'newBusiness' | 'existingNoAdvisor' | 'existingSwitching';
export type MasterDataSource = 'typed' | 'document' | 'fintax';
export type MasterDataStatus = 'DRAFT' | 'SUBMITTED' | 'VERIFIED';

export interface MasterDataItemRecord {
  completed: boolean;
  source: MasterDataSource;
  values: Record<string, string>;
  document_id?: string | null;
  filename?: string | null;
  updated_at?: string | null;
}

export interface PreviousAdviserData {
  firm_name: string;
  address: string;
  phone: string;
  email: string;
  contact_person: string;
  authorize_adviser: boolean;
  document_id?: string | null;
  document_filename?: string | null;
}

export interface CompanyMasterDataRecord {
  client_id: string;
  legal_form: LegalForm;
  situation: BusinessSituation;
  has_employees: boolean;
  previous_adviser: PreviousAdviserData;
  checklist_items: Record<string, MasterDataItemRecord>;
  signature_data: string | null;
  status: MasterDataStatus;
  submitted_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ChecklistRuleItem {
  key: string;
  required: boolean;
}

export interface MasterDataProgress {
  visibleItemKeys: string[];
  requiredItemKeys: string[];
  completedRequired: number;
  totalRequired: number;
  percentage: number;
  missingRequiredKeys: string[];
  documentsCount: number;
  isComplete: boolean;
  isVerified: boolean;
}

const DEFAULT_PREVIOUS_ADVISER: PreviousAdviserData = {
  firm_name: '',
  address: '',
  phone: '',
  email: '',
  contact_person: '',
  authorize_adviser: true,
  document_id: null,
  document_filename: null,
};

function normalizeLegalForm(raw: unknown): LegalForm {
  const s = String(raw || '').trim().toLowerCase();
  if (s.includes('sole') || s.includes('einzel') || s.includes('free')) {
    return 'Sole proprietorship';
  }
  return 'GmbH / UG';
}

function normalizeSituation(raw: unknown): BusinessSituation {
  const s = String(raw || '').trim();
  if (s === 'newBusiness' || s === 'existingNoAdvisor' || s === 'existingSwitching') {
    return s;
  }
  const lower = s.toLowerCase();
  if (lower.includes('new')) return 'newBusiness';
  if (lower.includes('no') && lower.includes('advis')) return 'existingNoAdvisor';
  return 'existingSwitching';
}

function normalizeSource(raw: unknown): MasterDataSource {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'document') return 'document';
  if (s === 'fintax' || s === 'admin') return 'fintax';
  return 'typed';
}

function sanitizeValues(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (v === null || v === undefined) continue;
    out[String(k)] = String(v);
  }
  return out;
}

function sanitizeChecklistItems(raw: unknown): Record<string, MasterDataItemRecord> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Record<string, MasterDataItemRecord> = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!val || typeof val !== 'object') continue;
    const item = val as Record<string, unknown>;
    out[String(key)] = {
      completed: Boolean(item.completed),
      source: normalizeSource(item.source),
      values: sanitizeValues(item.values),
      document_id: item.document_id ? String(item.document_id) : null,
      filename: item.filename ? String(item.filename) : null,
      updated_at: item.updated_at ? String(item.updated_at) : null,
    };
  }
  return out;
}

function sanitizePreviousAdviser(raw: unknown): PreviousAdviserData {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_PREVIOUS_ADVISER };
  }
  const r = raw as Record<string, unknown>;
  return {
    firm_name: String(r.firm_name ?? ''),
    address: String(r.address ?? ''),
    phone: String(r.phone ?? ''),
    email: String(r.email ?? ''),
    contact_person: String(r.contact_person ?? ''),
    authorize_adviser: r.authorize_adviser !== undefined ? Boolean(r.authorize_adviser) : true,
    document_id: r.document_id ? String(r.document_id) : null,
    document_filename: r.document_filename ? String(r.document_filename) : null,
  };
}

export function getChecklistRules(
  legalForm: LegalForm,
  situation: BusinessSituation,
  hasEmployees: boolean
): ChecklistRuleItem[] {
  const isGmbh = legalForm === 'GmbH / UG';
  const isExisting = situation !== 'newBusiness';

  const rules: ChecklistRuleItem[] = [
    { key: 'company_info', required: true },
    { key: 'directors_id', required: true },
  ];

  if (!isGmbh || isExisting) {
    rules.push({ key: 'trade_registration', required: true });
  }

  if (isGmbh) {
    rules.push({ key: 'notary_documents', required: true });
  }

  rules.push({ key: 'bank_account', required: true });

  if (isGmbh) {
    rules.push({ key: 'shareholder_tax_ids', required: isExisting });
  }

  if (isExisting) {
    rules.push({ key: 'tax_number', required: true });
  }

  if (hasEmployees && isExisting) {
    rules.push({ key: 'employer_number', required: false });
    rules.push({ key: 'bg_insurance', required: false });
  }

  rules.push({ key: 'power_of_attorney', required: true });

  return rules;
}

export function computeProgress(record: CompanyMasterDataRecord): MasterDataProgress {
  const rules = getChecklistRules(record.legal_form, record.situation, record.has_employees);
  const visibleItemKeys = rules.map((r) => r.key);
  const requiredItemKeys = rules.filter((r) => r.required).map((r) => r.key);

  const missingRequiredKeys: string[] = [];
  let completedRequired = 0;

  for (const key of requiredItemKeys) {
    const item = record.checklist_items[key];
    const done = Boolean(item?.completed) || (key === 'power_of_attorney' && Boolean(record.signature_data));
    if (done) {
      completedRequired += 1;
    } else {
      missingRequiredKeys.push(key);
    }
  }

  const totalRequired = requiredItemKeys.length;
  const percentage = totalRequired > 0 ? Math.round((completedRequired / totalRequired) * 100) : 0;

  let documentsCount = 0;
  for (const item of Object.values(record.checklist_items)) {
    if ((item.document_id && item.document_id.trim()) || (item.filename && item.filename.trim())) {
      documentsCount += 1;
    }
  }
  if (
    (record.previous_adviser.document_id && record.previous_adviser.document_id.trim()) ||
    (record.previous_adviser.document_filename && record.previous_adviser.document_filename.trim())
  ) {
    documentsCount += 1;
  }

  const isComplete = totalRequired > 0 && completedRequired >= totalRequired;
  const isVerified = isComplete;

  return {
    visibleItemKeys,
    requiredItemKeys,
    completedRequired,
    totalRequired,
    percentage,
    missingRequiredKeys,
    documentsCount,
    isComplete,
    isVerified,
  };
}

let masterDataTableInitialized = false;

export const companyMasterDataService = {
  async initTables(): Promise<void> {
    if (masterDataTableInitialized) return;
    try {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS company_master_data (
          client_id VARCHAR(64) PRIMARY KEY,
          legal_form VARCHAR(40) NOT NULL DEFAULT 'GmbH / UG',
          situation VARCHAR(40) NOT NULL DEFAULT 'existingSwitching',
          has_employees BOOLEAN NOT NULL DEFAULT FALSE,
          previous_adviser JSONB NOT NULL DEFAULT '{}'::jsonb,
          checklist_items JSONB NOT NULL DEFAULT '{}'::jsonb,
          signature_data TEXT,
          status VARCHAR(24) NOT NULL DEFAULT 'DRAFT',
          submitted_at TIMESTAMP WITH TIME ZONE,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        );
      `);
      masterDataTableInitialized = true;
      console.log('[PostgreSQL] company_master_data table initialized.');
    } catch (err) {
      console.error('[PostgreSQL] Failed to initialize company_master_data table:', err);
    }
  },

  buildDefaultRecord(clientId: string): CompanyMasterDataRecord {
    const now = new Date().toISOString();
    return {
      client_id: clientId,
      legal_form: 'GmbH / UG',
      situation: 'existingSwitching',
      has_employees: false,
      previous_adviser: { ...DEFAULT_PREVIOUS_ADVISER },
      checklist_items: {},
      signature_data: null,
      status: 'DRAFT',
      submitted_at: null,
      created_at: now,
      updated_at: now,
    };
  },

  mapRow(row: any): CompanyMasterDataRecord {
    const rawStatus = String(row.status || 'DRAFT').toUpperCase();
    const status: MasterDataStatus =
      rawStatus === 'VERIFIED' || rawStatus === 'SUBMITTED' ? (rawStatus as MasterDataStatus) : 'DRAFT';
    return {
      client_id: String(row.client_id),
      legal_form: normalizeLegalForm(row.legal_form),
      situation: normalizeSituation(row.situation),
      has_employees: Boolean(row.has_employees),
      previous_adviser: sanitizePreviousAdviser(row.previous_adviser),
      checklist_items: sanitizeChecklistItems(row.checklist_items),
      signature_data: row.signature_data ? String(row.signature_data) : null,
      status,
      submitted_at: row.submitted_at ? new Date(row.submitted_at).toISOString() : null,
      created_at: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
      updated_at: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
    };
  },

  mergePayload(existing: CompanyMasterDataRecord, payload: Record<string, any>): CompanyMasterDataRecord {
    const legal_form =
      payload.legal_form !== undefined ? normalizeLegalForm(payload.legal_form) : existing.legal_form;
    const situation =
      payload.situation !== undefined ? normalizeSituation(payload.situation) : existing.situation;
    const has_employees =
      payload.has_employees !== undefined ? Boolean(payload.has_employees) : existing.has_employees;

    const prevRaw = payload.previous_adviser;
    const previous_adviser =
      prevRaw !== undefined ? sanitizePreviousAdviser({ ...existing.previous_adviser, ...prevRaw }) : existing.previous_adviser;

    const itemsPayload = payload.checklist_items ?? payload.items;
    const checklist_items =
      itemsPayload !== undefined
        ? sanitizeChecklistItems({ ...existing.checklist_items, ...itemsPayload })
        : existing.checklist_items;

    const signature_data =
      payload.signature_data !== undefined
        ? payload.signature_data
          ? String(payload.signature_data)
          : null
        : existing.signature_data;

    return {
      ...existing,
      legal_form,
      situation,
      has_employees,
      previous_adviser,
      checklist_items,
      signature_data,
      updated_at: new Date().toISOString(),
    };
  },

  async syncBankAccountIfPresent(clientId: string, record: CompanyMasterDataRecord): Promise<void> {
    const bankItem = record.checklist_items['bank_account'];
    const rawIban = bankItem?.values?.iban?.trim() || '';
    if (rawIban.replace(/[^A-Za-z0-9]/g, '').length < 8) return;
    try {
      await bankAccountService.createAccount({
        client_id: clientId,
        iban: rawIban,
        label: bankItem?.values?.account_holder?.trim() || bankItem?.values?.bank_name?.trim() || undefined,
        bank_name: bankItem?.values?.bank_name?.trim() || undefined,
        bic: bankItem?.values?.bic?.trim() || undefined,
      });
    } catch (err: any) {
      console.warn('[MasterData] Bank account sync warning:', err?.message || err);
    }
  },

  async upsertRecord(record: CompanyMasterDataRecord): Promise<CompanyMasterDataRecord> {
    await this.initTables();
    const res = await pool.query(
      `INSERT INTO company_master_data (
         client_id, legal_form, situation, has_employees,
         previous_adviser, checklist_items, signature_data,
         status, submitted_at, created_at, updated_at
       ) VALUES (
         $1, $2, $3, $4,
         $5::jsonb, $6::jsonb, $7,
         $8, $9, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
       )
       ON CONFLICT (client_id) DO UPDATE SET
         legal_form = EXCLUDED.legal_form,
         situation = EXCLUDED.situation,
         has_employees = EXCLUDED.has_employees,
         previous_adviser = EXCLUDED.previous_adviser,
         checklist_items = EXCLUDED.checklist_items,
         signature_data = EXCLUDED.signature_data,
         status = EXCLUDED.status,
         submitted_at = EXCLUDED.submitted_at,
         updated_at = CURRENT_TIMESTAMP
       RETURNING *`,
      [
        record.client_id,
        record.legal_form,
        record.situation,
        record.has_employees,
        JSON.stringify(record.previous_adviser),
        JSON.stringify(record.checklist_items),
        record.signature_data,
        record.status,
        record.submitted_at,
      ]
    );
    return this.mapRow(res.rows[0]);
  },

  async getMasterData(clientId: string): Promise<{
    masterData: CompanyMasterDataRecord;
    progress: MasterDataProgress;
  }> {
    await this.initTables();
    const res = await pool.query(
      `SELECT * FROM company_master_data WHERE client_id = $1 LIMIT 1`,
      [clientId]
    );
    const masterData =
      res.rows.length > 0 ? this.mapRow(res.rows[0]) : this.buildDefaultRecord(clientId);
    const progress = computeProgress(masterData);
    return { masterData, progress };
  },

  async saveDraft(
    clientId: string,
    payload: Record<string, any>
  ): Promise<{ masterData: CompanyMasterDataRecord; progress: MasterDataProgress }> {
    const current = (await this.getMasterData(clientId)).masterData;
    const merged = this.mergePayload(current, payload || {});
    merged.status = 'DRAFT';
    const saved = await this.upsertRecord(merged);
    await this.syncBankAccountIfPresent(clientId, saved);
    return { masterData: saved, progress: computeProgress(saved) };
  },

  async submitMasterData(
    clientId: string,
    payload: Record<string, any>
  ): Promise<{
    ok: boolean;
    error?: string;
    missingRequiredKeys: string[];
    missingPreviousAdviserFields: string[];
    masterData: CompanyMasterDataRecord;
    progress: MasterDataProgress;
  }> {
    const current = (await this.getMasterData(clientId)).masterData;
    const merged = this.mergePayload(current, payload || {});
    const progress = computeProgress(merged);

    const missingPreviousAdviserFields: string[] = [];
    if (merged.situation === 'existingSwitching') {
      if (!merged.previous_adviser.firm_name.trim()) missingPreviousAdviserFields.push('firm_name');
      if (!merged.previous_adviser.address.trim()) missingPreviousAdviserFields.push('address');
      if (!merged.previous_adviser.phone.trim()) missingPreviousAdviserFields.push('phone');
      if (!merged.previous_adviser.email.trim()) missingPreviousAdviserFields.push('email');
      if (!merged.previous_adviser.authorize_adviser) missingPreviousAdviserFields.push('authorize_adviser');
    }

    if (progress.missingRequiredKeys.length > 0 || missingPreviousAdviserFields.length > 0) {
      merged.status = 'DRAFT';
      const savedDraft = await this.upsertRecord(merged);
      await this.syncBankAccountIfPresent(clientId, savedDraft);
      const totalMissing = progress.missingRequiredKeys.length + (missingPreviousAdviserFields.length > 0 ? 1 : 0);
      return {
        ok: false,
        error: `${totalMissing} required item(s) still missing.`,
        missingRequiredKeys: progress.missingRequiredKeys,
        missingPreviousAdviserFields,
        masterData: savedDraft,
        progress: computeProgress(savedDraft),
      };
    }

    merged.status = 'VERIFIED';
    merged.submitted_at = new Date().toISOString();
    const saved = await this.upsertRecord(merged);
    await this.syncBankAccountIfPresent(clientId, saved);
    return {
      ok: true,
      missingRequiredKeys: [],
      missingPreviousAdviserFields: [],
      masterData: saved,
      progress: computeProgress(saved),
    };
  },

  async saveUploadedItem(
    clientId: string,
    itemKey: string,
    opts: {
      documentId: string;
      filename: string;
      extractedValues: Record<string, string>;
    }
  ): Promise<{ masterData: CompanyMasterDataRecord; progress: MasterDataProgress }> {
    const current = (await this.getMasterData(clientId)).masterData;
    const now = new Date().toISOString();

    if (itemKey === 'previous_adviser') {
      current.previous_adviser = {
        ...current.previous_adviser,
        ...(opts.extractedValues.email && !current.previous_adviser.email.trim()
          ? { email: opts.extractedValues.email }
          : {}),
        ...(opts.extractedValues.phone && !current.previous_adviser.phone.trim()
          ? { phone: opts.extractedValues.phone }
          : {}),
        document_id: opts.documentId,
        document_filename: opts.filename,
      };
    } else {
      const existingItem = current.checklist_items[itemKey];
      const mergedValues: Record<string, string> = {
        ...(existingItem?.values || {}),
      };
      for (const [k, v] of Object.entries(opts.extractedValues || {})) {
        if (v && v.trim()) {
          mergedValues[k] = v.trim();
        }
      }
      current.checklist_items[itemKey] = {
        completed: true,
        source: 'document',
        values: mergedValues,
        document_id: opts.documentId,
        filename: opts.filename,
        updated_at: now,
      };
    }

    const updatedProgress = computeProgress(current);
    if (!updatedProgress.isComplete && current.status === 'VERIFIED') {
      current.status = 'DRAFT';
    }
    const saved = await this.upsertRecord(current);
    if (itemKey === 'bank_account') {
      await this.syncBankAccountIfPresent(clientId, saved);
    }
    return { masterData: saved, progress: computeProgress(saved) };
  },

  async removeItem(
    clientId: string,
    itemKey: string
  ): Promise<{ masterData: CompanyMasterDataRecord; progress: MasterDataProgress }> {
    const current = (await this.getMasterData(clientId)).masterData;
    if (itemKey === 'previous_adviser') {
      current.previous_adviser = {
        ...current.previous_adviser,
        document_id: null,
        document_filename: null,
      };
    } else {
      current.checklist_items[itemKey] = {
        completed: false,
        source: 'typed',
        values: {},
        document_id: null,
        filename: null,
        updated_at: new Date().toISOString(),
      };
      if (itemKey === 'power_of_attorney') {
        current.signature_data = null;
      }
    }

    if (current.status === 'VERIFIED') {
      current.status = 'DRAFT';
    }
    const saved = await this.upsertRecord(current);
    return { masterData: saved, progress: computeProgress(saved) };
  },

  async saveSignature(
    clientId: string,
    signatureData: string,
    signerName?: string
  ): Promise<{ masterData: CompanyMasterDataRecord; progress: MasterDataProgress }> {
    const current = (await this.getMasterData(clientId)).masterData;
    const now = new Date().toISOString();
    current.signature_data = signatureData;
    current.checklist_items['power_of_attorney'] = {
      completed: true,
      source: 'typed',
      values: {
        signed_by: (signerName || '').trim(),
        signed_at: now,
      },
      document_id: current.checklist_items['power_of_attorney']?.document_id || null,
      filename: current.checklist_items['power_of_attorney']?.filename || null,
      updated_at: now,
    };

    const saved = await this.upsertRecord(current);
    return { masterData: saved, progress: computeProgress(saved) };
  },

  async extractFieldsForMasterItem(
    itemKey: string,
    filePath: string,
    mimeType: string
  ): Promise<Record<string, string>> {
    const extracted: Record<string, string> = {};
    try {
      if (itemKey === 'bank_account') {
        const card = await bankAccountService.scanBankCard(filePath, mimeType);
        if (card.iban) extracted.iban = card.iban;
        if (card.bank_name) extracted.bank_name = card.bank_name;
        if (card.bic) extracted.bic = card.bic;
        return extracted;
      }

      const pages = await ocrService.extractPages(filePath, mimeType);
      const text = pages.map((p) => p.text).filter(Boolean).join('\n');
      if (!text.trim()) return extracted;

      if (itemKey === 'tax_number') {
        const stNr = text.match(/(?:Steuernummer|St\.?-?\s?Nr\.?)?\s*[:#-]?\s*(\d{2,3}\s*[/\s]\s*\d{3}\s*[/\s]\s*\d{4,5})\b/i);
        if (stNr?.[1]) extracted.tax_number = stNr[1].replace(/\s+/g, ' ').trim();
        const fa = text.match(/Finanzamt\s+([A-ZÄÖÜ][A-Za-zÄÖÜäöüß\-\s]{2,35})/);
        if (fa?.[1]) extracted.tax_office = fa[1].split(/\r?\n/)[0].trim();
      } else if (itemKey === 'shareholder_tax_ids') {
        const idMatch = text.match(/\b(\d{2}\s?\d{3}\s?\d{3}\s?\d{3})\b/);
        if (idMatch?.[1]) extracted.tax_id = idMatch[1].replace(/\s+/g, '');
      } else if (itemKey === 'employer_number') {
        const empMatch =
          text.match(/Betriebsnummer[:\s-]*(\d{8})\b/i) ||
          text.match(/\b(\d{8})\b/);
        if (empMatch?.[1]) extracted.employer_number = empMatch[1];
      } else if (itemKey === 'bg_insurance') {
        const bgMatch = text.match(
          /(Berufsgenossenschaft[^\n,]{0,40}|\bBGN\b|\bBG\s*BAU\b|\bVBG\b|\bBGW\b|\bBGHW\b|\bBG\s*ETEM\b|\bBG\s*Verkehr\b)/i
        );
        if (bgMatch?.[1]) extracted.bg_name = bgMatch[1].trim();
        const noMatch = text.match(/\b(\d{10,15})\b/);
        if (noMatch?.[1]) extracted.bg_number = noMatch[1];
        const pinMatch = text.match(/PIN[:\s-]*([A-Z0-9]{4,12})\b/i);
        if (pinMatch?.[1]) extracted.bg_pin = pinMatch[1];
      } else if (itemKey === 'company_info') {
        const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        const compLine = lines.find((l) => /\b(GmbH|UG|OHG|KG|e\.K\.|GbR)\b/i.test(l));
        if (compLine) extracted.company_name = compLine.slice(0, 120);
        const addrMatch = text.match(/([A-ZÄÖÜa-zäöüß\.\-\s]+\d+[a-z]?[,\s]+\d{5}\s+[A-ZÄÖÜa-zäöüß\-\s]+)/);
        if (addrMatch?.[1]) extracted.address = addrMatch[1].replace(/\s+/g, ' ').trim();
      } else if (itemKey === 'previous_adviser') {
        const emailMatch = text.match(/([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/i);
        if (emailMatch?.[1]) extracted.email = emailMatch[1].trim();
        const phoneMatch = text.match(/(?:Tel|Telefon|Phone)[^0-9+]*([+0-9][0-9\s\-/()]{6,20})/i);
        if (phoneMatch?.[1]) extracted.phone = phoneMatch[1].trim();
      }
    } catch (err: any) {
      console.warn(`[MasterData OCR] ${itemKey} extraction warning:`, err?.message || err);
    }
    return extracted;
  },
};
