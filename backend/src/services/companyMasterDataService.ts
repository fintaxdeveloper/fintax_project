import { pool } from './pgClient.js';
import { legalFormRegistry } from './legalFormRegistry.js';
import { ocrService } from './ocrService.js';
import { bankAccountService } from './bankAccountService.js';
import { clientOverviewService } from './clientOverviewService.js';

export type LegalForm = 'Sole proprietorship' | 'GmbH / UG';
export type BusinessSituation = 'newBusiness' | 'existingNoAdvisor' | 'existingSwitching';
export type MasterDataSource = 'typed' | 'document' | 'fintax';
export type MasterDataStatus = 'DRAFT' | 'SUBMITTED' | 'VERIFIED';

export interface MasterDataExpiryInfo {
  has_expiry: boolean;
  expiry_date?: string | null;
  formatted_date?: string | null;
  is_expired?: boolean;
  is_expiring_soon?: boolean;
  days_until_expiry?: number | null;
  warning_message?: string | null;
}

export interface MasterDataItemRecord {
  completed: boolean;
  source: MasterDataSource;
  values: Record<string, string>;
  document_id?: string | null;
  filename?: string | null;
  expiry_info?: MasterDataExpiryInfo | null;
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
      expiry_info: item.expiry_info && typeof item.expiry_info === 'object'
        ? (item.expiry_info as MasterDataExpiryInfo)
        : null,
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
          admin_status VARCHAR(24) NOT NULL DEFAULT 'new',
          assignee VARCHAR(80) NOT NULL DEFAULT 'M. Niazi',
          deadline_at TIMESTAMP WITH TIME ZONE,
          agenda_checked BOOLEAN NOT NULL DEFAULT FALSE,
          query_message TEXT,
          admin_history JSONB NOT NULL DEFAULT '[]'::jsonb,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        );
      `);
      await pool.query(`
        ALTER TABLE company_master_data
          ADD COLUMN IF NOT EXISTS admin_status VARCHAR(24) NOT NULL DEFAULT 'new',
          ADD COLUMN IF NOT EXISTS assignee VARCHAR(80) NOT NULL DEFAULT 'M. Niazi',
          ADD COLUMN IF NOT EXISTS deadline_at TIMESTAMP WITH TIME ZONE,
          ADD COLUMN IF NOT EXISTS agenda_checked BOOLEAN NOT NULL DEFAULT FALSE,
          ADD COLUMN IF NOT EXISTS query_message TEXT,
          ADD COLUMN IF NOT EXISTS admin_history JSONB NOT NULL DEFAULT '[]'::jsonb,
          ADD COLUMN IF NOT EXISTS client_replies JSONB NOT NULL DEFAULT '[]'::jsonb;
      `);
      // Demo submissions are no longer seeded (real data only).
      masterDataTableInitialized = true;
      try {
        const lfRes = await pool.query(`SELECT client_id, legal_form, status FROM company_master_data`);
        for (const r of lfRes.rows) legalFormRegistry.set(String(r.client_id), String(r.legal_form || ''), String(r.status || ''));
        console.log(`[LegalForm] ${legalFormRegistry.size()} client legal form(s) loaded from company details.`);
      } catch (lfErr) {
        console.warn('[LegalForm] could not load legal forms:', (lfErr as Error)?.message || lfErr);
      }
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
    const saved = this.mapRow(res.rows[0]);
    legalFormRegistry.set(saved.client_id, saved.legal_form, saved.status);
    return saved;
  },

  async getMasterData(clientId: string): Promise<{
    masterData: CompanyMasterDataRecord;
    progress: MasterDataProgress;
    fintaxQuery: { message: string; asked_at: string } | null;
  }> {
    await this.initTables();
    const res = await pool.query(
      `SELECT * FROM company_master_data WHERE client_id = $1 LIMIT 1`,
      [clientId]
    );
    const masterData =
      res.rows.length > 0 ? this.mapRow(res.rows[0]) : this.buildDefaultRecord(clientId);
    const progress = computeProgress(masterData);
    // Open question from FinTax ("Ask client" in admin) → shown as notification in the app
    let fintaxQuery: { message: string; asked_at: string } | null = null;
    const row = res.rows[0];
    if (row && String(row.admin_status || '').toLowerCase() === 'query' && String(row.query_message || '').trim()) {
      const hist: any[] = Array.isArray(row.admin_history) ? row.admin_history : [];
      const askEntry = hist.find((h) => String(h?.action || '').startsWith('Query sent to client'));
      fintaxQuery = {
        message: String(row.query_message).trim(),
        asked_at: askEntry?.timestamp
          ? new Date(askEntry.timestamp).toISOString()
          : row.updated_at
            ? new Date(row.updated_at).toISOString()
            : new Date().toISOString(),
      };
    }
    return { masterData, progress, fintaxQuery };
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

    const allowPartial = Boolean(payload?.allow_partial);
    if ((progress.missingRequiredKeys.length > 0 || missingPreviousAdviserFields.length > 0) && !allowPartial) {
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

    merged.status = (progress.missingRequiredKeys.length > 0 || missingPreviousAdviserFields.length > 0)
      ? 'SUBMITTED'
      : 'VERIFIED';
    merged.submitted_at = new Date().toISOString();
    const saved = await this.upsertRecord(merged);
    await this.syncBankAccountIfPresent(clientId, saved);
    try {
      await clientOverviewService.notifyCompanyDetailsSubmitted(clientId, saved.legal_form);
    } catch (syncErr) {
      console.warn('[MasterData -> ClientOverview] Submit notify warning:', syncErr);
    }
    return {
      ok: true,
      missingRequiredKeys: progress.missingRequiredKeys,
      missingPreviousAdviserFields,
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
      expiryInfo?: MasterDataExpiryInfo | null;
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
        expiry_info: opts.expiryInfo ?? existingItem?.expiry_info ?? null,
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

  async seedAdminDemoSubmissions(): Promise<void> {
    try {
      const existing = await pool.query(
        `SELECT COUNT(*)::int AS cnt FROM company_master_data WHERE status IN ('SUBMITTED', 'VERIFIED')`
      );
      if ((existing.rows[0]?.cnt || 0) > 0) return;

      const now = Date.now();
      const demoSeeds = [
        {
          client_id: 'demo_client_753',
          client_name: 'Café Mainblick',
          client_number: 'KdNr 753',
          legal_form: 'Sole proprietorship',
          situation: 'existingSwitching',
          assignee: 'M. Niazi',
          deadline_at: new Date(now + 68 * 3600 * 1000).toISOString(),
          submitted_at: new Date(now - 4 * 3600 * 1000).toISOString(),
          previous_adviser: {
            firm_name: 'Steuerbüro Beispiel & Partner',
            address: 'Mainzer Landstr. 42, 60325 Frankfurt',
            phone: '069 123456',
            email: 'info@beispiel-partner.de',
            contact_person: 'Herr Beispiel',
            authorize_adviser: true,
          },
          checklist_items: {
            id_copy: { completed: true, source: 'document', values: {}, filename: 'ausweis.jpg' },
            trade_registration: { completed: true, source: 'document', values: {}, filename: 'gewerbeanmeldung.pdf' },
            bank_account: { completed: true, source: 'document', values: { iban: 'DE89370400440532013000' }, filename: 'bankkarte.jpg' },
            shareholder_tax_ids: { completed: true, source: 'document', values: { tax_id: '86420917351' }, filename: 'steuer_id.pdf' },
            tax_number: { completed: true, source: 'typed', values: { tax_number: '035 812 44021' }, filename: 'vollmacht_signiert.pdf' },
          },
          history: [
            { timestamp: new Date(now - 4 * 3600 * 1000).toISOString(), action: 'Received via app', actor: 'Client App' },
          ],
        },
        {
          client_id: 'demo_client_755',
          client_name: 'Logistik Kaya UG',
          client_number: 'KdNr 755',
          legal_form: 'GmbH / UG',
          situation: 'newBusiness',
          assignee: 'Team Dubai',
          deadline_at: new Date(now + 96 * 3600 * 1000).toISOString(),
          submitted_at: new Date(now - 2 * 3600 * 1000).toISOString(),
          previous_adviser: DEFAULT_PREVIOUS_ADVISER,
          checklist_items: {
            shareholder_tax_ids: { completed: true, source: 'document', values: {}, filename: 'ausweis_gf.jpg' },
            articles_of_association: { completed: true, source: 'document', values: {}, filename: 'notarunterlagen.pdf' },
            bank_account: { completed: true, source: 'document', values: {}, filename: 'bankkarte.jpg' },
          },
          history: [
            { timestamp: new Date(now - 2 * 3600 * 1000).toISOString(), action: 'Received via app', actor: 'Client App' },
          ],
        },
      ];

      for (const s of demoSeeds) {
        await pool.query(
          `INSERT INTO users (id, email, name, role, client_number, password_hash, is_active)
           VALUES ($1, $2, $3, 'CLIENT', $4, 'demo_hash', true)
           ON CONFLICT (id) DO NOTHING`,
          [s.client_id, `${s.client_id}@fintax.de`, s.client_name, s.client_number.replace('KdNr ', '')]
        );
        await pool.query(
          `INSERT INTO company_master_data (
             client_id, legal_form, situation, has_employees, previous_adviser,
             checklist_items, status, submitted_at, admin_status, assignee,
             deadline_at, agenda_checked, admin_history
           ) VALUES ($1,$2,$3,false,$4::jsonb,$5::jsonb,'SUBMITTED',$6,'new',$7,$8,false,$9::jsonb)
           ON CONFLICT (client_id) DO NOTHING`,
          [
            s.client_id,
            s.legal_form,
            s.situation,
            JSON.stringify(s.previous_adviser),
            JSON.stringify(s.checklist_items),
            s.submitted_at,
            s.assignee,
            s.deadline_at,
            JSON.stringify(s.history),
          ]
        );
      }
    } catch (err) {
      console.warn('[MasterData] Demo seed skipped:', (err as any)?.message || err);
    }
  },

  async listAdminSubmissions(filters: {
    status?: string;
    search?: string;
    clientId?: string;
    /** also list drafts (data the client entered in the app but did not send yet) */
    includeDrafts?: boolean;
  } = {}): Promise<any[]> {
    let rows: any[] = [];
    try {
      const initPromise = this.initTables();
      await Promise.race([initPromise, new Promise((r) => setTimeout(r, 2500))]);
      const queryPromise = pool.query(`
        SELECT cmd.*, u.name AS user_name, u.email AS user_email, u.client_number AS user_client_number
        FROM company_master_data cmd
        LEFT JOIN users u ON u.id = cmd.client_id
        WHERE cmd.status IN ('SUBMITTED', 'VERIFIED') OR cmd.client_id = $1 OR $2::boolean
        ORDER BY cmd.deadline_at ASC NULLS LAST, cmd.updated_at DESC
      `, [filters.clientId || '', Boolean(filters.includeDrafts)]);
      const res: any = await Promise.race([
        queryPromise,
        new Promise((_, reject) => setTimeout(() => reject(new Error('DB query timeout')), 3000)),
      ]);
      rows = res?.rows || [];
    } catch (err: any) {
      console.warn('[listAdminSubmissions] DB fallback:', err?.message || err);
    }

    // No demo fallback: when the DB has nothing, the admin list stays empty.

    const statusFilter = (filters.status || 'open').toLowerCase();
    const search = (filters.search || '').trim().toLowerCase();
    const nowMs = Date.now();

    const mapped = rows.map((row: any) => {
      const record = this.mapRow(row);
      const adminStatus = String(row.admin_status || (record.status === 'VERIFIED' ? 'done' : 'new')).toLowerCase();
      const assignee = String(row.assignee || 'M. Niazi');
      const receivedAt = record.submitted_at || record.updated_at;
      const deadlineAt = row.deadline_at
        ? new Date(row.deadline_at).toISOString()
        : new Date(new Date(receivedAt).getTime() + 5 * 86400000).toISOString();
      const diffHours = Math.round((new Date(deadlineAt).getTime() - nowMs) / 3600000);
      const urgency = diffHours <= 24 ? 'red' : diffHours <= 72 ? 'amber' : 'grey';

      const clientName = String(row.user_name || row.client_id || 'Client');
      const rawNo = String(row.user_client_number || '').trim();
      const clientNumber = rawNo ? (rawNo.startsWith('KdNr') ? rawNo : `KdNr ${rawNo}`) : row.client_id;

      const situationTitle =
        record.situation === 'existingSwitching'
          ? 'Company details – switching adviser'
          : record.situation === 'newBusiness'
            ? (record.legal_form === 'GmbH / UG' ? 'Company details – new UG' : 'Company details – new business')
            : 'Company details – existing without adviser';

      // Build submitted key/value data
      const submittedData: Array<{ label: string; value: string }> = [
        { label: 'Legal form', value: record.legal_form },
        {
          label: 'Situation',
          value:
            record.situation === 'existingSwitching'
              ? 'Switching adviser'
              : record.situation === 'newBusiness'
                ? 'New business'
                : 'Existing without adviser',
        },
      ];
      submittedData.push({ label: 'Plans to hire employees', value: record.has_employees ? 'Yes' : 'No' });
      if (record.situation === 'existingSwitching') {
        const pa = record.previous_adviser || DEFAULT_PREVIOUS_ADVISER;
        const paRows: Array<[string, string]> = [
          ['Previous adviser', pa.firm_name],
          ['Previous adviser – address', pa.address],
          ['Previous adviser – phone', pa.phone],
          ['Previous adviser – email', pa.email],
          ['Previous adviser – contact person', pa.contact_person],
        ];
        for (const [label, value] of paRows) {
          if (String(value || '').trim()) submittedData.push({ label, value: String(value).trim() });
        }
        submittedData.push({
          label: 'May request data from previous adviser',
          value: pa.authorize_adviser ? 'Yes' : 'No',
        });
      }

      // Documents chips & checklist
      const documents: Array<{
        key: string;
        filename: string;
        documentId?: string | null;
        expiry_info?: MasterDataExpiryInfo | null;
      }> = [];
      const checklist: Array<{ key: string; label: string; status: string }> = [];
      const keyLabels: Record<string, string> = {
        company_info: 'Company information',
        power_of_attorney: 'Engagement & power of attorney',
        id_copy: 'ID',
        trade_registration: 'Trade registration',
        bank_account: 'Bank account',
        shareholder_tax_ids: record.legal_form === 'GmbH / UG' ? 'Shareholder IDs' : 'Owner tax ID',
        tax_number: 'Tax number',
        articles_of_association: 'Notary documents',
        commercial_register: 'Register extract',
        bg_insurance: 'BG insurance',
        employer_number: 'Company number',
      };

      const prettyField = (f: string) => f.replace(/_/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase());
      for (const [k, item] of Object.entries(record.checklist_items || {})) {
        // Everything the client typed in the app (company info, IBAN, tax IDs, tax number …)
        for (const [field, val] of Object.entries(item.values || {})) {
          if (String(val || '').trim()) {
            submittedData.push({ label: `${keyLabels[k] || prettyField(k)} – ${prettyField(field)}`, value: String(val).trim() });
          }
        }
        if (item.filename) {
          documents.push({
            key: k,
            filename: item.filename,
            documentId: item.document_id,
            expiry_info: item.expiry_info ?? null,
          });
        }
        if (item.completed) {
          checklist.push({
            key: k,
            label: keyLabels[k] || k,
            status: 'received',
          });
        }
      }
      if (record.previous_adviser?.document_filename) {
        documents.push({
          key: 'previous_adviser',
          filename: record.previous_adviser.document_filename,
          documentId: record.previous_adviser.document_id || null,
        });
      }
      if (record.signature_data) {
        checklist.push({ key: 'power_of_attorney', label: 'Engagement & power of attorney (signed)', status: 'received' });
      }
      const progress = computeProgress(record);

      const history = Array.isArray(row.admin_history) && row.admin_history.length > 0
        ? row.admin_history
        : [{ timestamp: receivedAt, action: 'Received via app', actor: 'Client App' }];

      const clientAppStatusText =
        record.status === 'DRAFT'
          ? 'Draft – the client has not sent it to FinTax yet.'
          : adminStatus === 'done'
          ? 'Completed & verified by FinTax.'
          : adminStatus === 'query'
            ? `Query from FinTax: ${row.query_message || 'Please check missing info.'}`
            : adminStatus === 'in_progress'
              ? 'In progress at FinTax.'
              : 'Company details sent.';

      return {
        client_id: record.client_id,
        client_name: clientName,
        client_number: clientNumber,
        title: `Company details: ${situationTitle}`,
        short_title: situationTitle,
        received_at: receivedAt,
        deadline_at: deadlineAt,
        diff_hours: diffHours,
        urgency,
        status: adminStatus,
        assignee,
        agenda_checked: Boolean(row.agenda_checked),
        query_message: row.query_message ? String(row.query_message) : '',
        client_app_status_text: clientAppStatusText,
        app_status: record.status,
        progress_done: progress.completedRequired,
        progress_total: progress.totalRequired,
        documents_count: progress.documentsCount,
        submitted_data: submittedData,
        documents,
        checklist,
        history,
        // Answers from the app (text and optional file; no server paths)
        client_replies: (Array.isArray(row.client_replies) ? row.client_replies : []).map((r: any) => ({
          at: String(r?.at || ''),
          text: String(r?.text || ''),
          filename: r?.filename ? String(r.filename) : null,
        })),
      };
    });

    return mapped.filter((item: any) => {
      if (filters.clientId && item.client_id !== filters.clientId) return false;
      if (statusFilter === 'open' && item.status === 'done') return false;
      if (statusFilter !== 'open' && statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (search) {
        const nameMatch = item.client_name.toLowerCase().includes(search);
        const noMatch = item.client_number.toLowerCase().includes(search);
        if (!nameMatch && !noMatch) return false;
      }
      return true;
    });
  },

  /** Client answers the open FinTax question (text and/or file). Back to FinTax as "in progress". */
  async answerQuery(
    clientId: string,
    answer: { text: string; filename?: string | null; filePath?: string | null }
  ): Promise<{ ok: boolean; error?: string }> {
    await this.initTables();
    const res = await pool.query(`SELECT * FROM company_master_data WHERE client_id = $1`, [clientId]);
    const row = res.rows[0];
    if (!row) return { ok: false, error: 'No company details found.' };
    if (String(row.admin_status || '').toLowerCase() !== 'query') {
      return { ok: false, error: 'There is no open question from FinTax.' };
    }
    const text = String(answer.text || '').trim();
    if (!text && !answer.filePath) return { ok: false, error: 'Please write an answer or attach a file.' };
    const now = new Date().toISOString();
    const replies: any[] = Array.isArray(row.client_replies) ? [...row.client_replies] : [];
    replies.push({ at: now, text, filename: answer.filename || null, file_path: answer.filePath || null, question: row.query_message || '' });
    const history: any[] = Array.isArray(row.admin_history) ? [...row.admin_history] : [];
    history.unshift({
      timestamp: now,
      action: `Client answered${text ? `: "${text}"` : ''}${answer.filename ? ` (file: ${answer.filename})` : ''}`,
      actor: 'Client App',
    });
    await pool.query(
      `UPDATE company_master_data
         SET client_replies = $2::jsonb, admin_history = $3::jsonb, admin_status = 'in_progress', updated_at = CURRENT_TIMESTAMP
       WHERE client_id = $1`,
      [clientId, JSON.stringify(replies), JSON.stringify(history)]
    );
    return { ok: true };
  },

  /** Stored file of an answer (admin view). */
  async getReplyFile(clientId: string, idx: number): Promise<{ path: string; filename: string } | null> {
    await this.initTables();
    const res = await pool.query(`SELECT client_replies FROM company_master_data WHERE client_id = $1`, [clientId]);
    const replies: any[] = Array.isArray(res.rows[0]?.client_replies) ? res.rows[0].client_replies : [];
    const r = replies[idx];
    if (!r?.file_path) return null;
    return { path: String(r.file_path), filename: String(r.filename || 'answer') };
  },

  async updateAdminSubmission(
    clientId: string,
    payload: {
      action: 'start_working' | 'done' | 'ask_client' | 'assign' | 'toggle_agenda';
      assignee?: string;
      query_message?: string;
      agenda_checked?: boolean;
      actor?: string;
    }
  ): Promise<{ ok: boolean; error?: string }> {
    await this.initTables();
    const res = await pool.query(`SELECT * FROM company_master_data WHERE client_id = $1`, [clientId]);
    if (res.rows.length === 0) {
      return { ok: false, error: 'Submission not found' };
    }
    const row = res.rows[0];
    const history: Array<any> = Array.isArray(row.admin_history) ? [...row.admin_history] : [];
    const actor = payload.actor || 'Admin';
    const now = new Date().toISOString();

    let nextStatus = String(row.admin_status || 'new');
    let nextAssignee = String(row.assignee || 'M. Niazi');
    let nextAgenda = Boolean(row.agenda_checked);
    let nextQuery = row.query_message ? String(row.query_message) : null;
    let nextMasterStatus = String(row.status || 'SUBMITTED');

    if (payload.action === 'toggle_agenda') {
      nextAgenda = payload.agenda_checked !== undefined ? Boolean(payload.agenda_checked) : !nextAgenda;
      try {
        await clientOverviewService.syncAgendaFromCompanyDetails(clientId, nextAgenda);
      } catch (syncErr) {
        console.warn('[MasterData -> ClientOverview] Agenda sync warning:', syncErr);
      }
    } else if (payload.action === 'assign' && payload.assignee) {
      nextAssignee = payload.assignee;
      history.unshift({ timestamp: now, action: `Assigned to ${nextAssignee}`, actor });
    } else if (payload.action === 'start_working') {
      nextStatus = 'in_progress';
      history.unshift({ timestamp: now, action: 'Started working (In progress)', actor });
    } else if (payload.action === 'ask_client') {
      if (!payload.query_message || !payload.query_message.trim()) {
        return { ok: false, error: 'Please enter a message for the client.' };
      }
      nextStatus = 'query';
      nextQuery = payload.query_message.trim();
      history.unshift({ timestamp: now, action: `Query sent to client: "${nextQuery}"`, actor });
    } else if (payload.action === 'done') {
      if (payload.agenda_checked !== undefined) nextAgenda = Boolean(payload.agenda_checked);
      if (!nextAgenda) {
        return { ok: false, error: 'Please confirm "Checked, client set up in Agenda, power of attorney filed" first.' };
      }
      nextStatus = 'done';
      nextMasterStatus = 'VERIFIED';
      history.unshift({ timestamp: now, action: 'Marked as Done (Verified & synced to client overview)', actor });
      try {
        await clientOverviewService.syncFromCompanyMasterDataDone(
          clientId,
          sanitizeChecklistItems(row.checklist_items),
          {
            agendaChecked: nextAgenda,
            legalForm: String(row.legal_form || ''),
          }
        );
      } catch (syncErr) {
        console.warn('[MasterData -> ClientOverview] Sync warning:', syncErr);
      }
    }

    await pool.query(
      `UPDATE company_master_data
       SET admin_status = $2,
           assignee = $3,
           agenda_checked = $4,
           query_message = $5,
           status = $6,
           admin_history = $7::jsonb,
           updated_at = CURRENT_TIMESTAMP
       WHERE client_id = $1`,
      [clientId, nextStatus, nextAssignee, nextAgenda, nextQuery, nextMasterStatus, JSON.stringify(history)]
    );
    legalFormRegistry.set(clientId, String(row.legal_form || ''), nextMasterStatus);

    return { ok: true };
  },

  mapFormationSubTypeToItemKey(subTypes: string[], filename: string): string {
    const joined = `${(subTypes || []).join(' ')} ${filename || ''}`.toLowerCase();
    if (joined.includes('personal id') || joined.includes('passport') || joined.includes('ausweis') || joined.includes('reisepass')) {
      return 'id_copy';
    }
    if (joined.includes('bank') || joined.includes('iban') || joined.includes('karte')) {
      return 'bank_account';
    }
    if (joined.includes('steuer-id') || joined.includes('tax id') || joined.includes('shareholder')) {
      return 'shareholder_tax_ids';
    }
    if (joined.includes('tax number') || joined.includes('steuernummer')) {
      return 'tax_number';
    }
    if (joined.includes('business registration') || joined.includes('trade registration') || joined.includes('gewerbe')) {
      return 'trade_registration';
    }
    if (joined.includes('commercial register') || joined.includes('handelsregister')) {
      return 'commercial_register';
    }
    if (joined.includes('articles of association') || joined.includes('satzung') || joined.includes('notar')) {
      return 'articles_of_association';
    }
    if (joined.includes('social security') || joined.includes('sozialversicherung') || joined.includes('betriebsnummer')) {
      return 'employer_number';
    }
    return 'company_info';
  },
};
