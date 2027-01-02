import { pool } from './pgClient.js';
import { v4 as uuidv4 } from 'uuid';
import fs from 'fs';
import path from 'path';
import { ocrService } from './ocrService.js';
import { ollamaClient } from './ollamaClient.js';
import { getStorageDir } from './envConfig.js';
import { readContractExpiry, daysUntil, parseDateToken, formatDmy } from './contractExpiry.js';
import { readContractFields, amountAppearsInText, parseMoney, detectCategory } from './contractFields.js';

export interface ClientContractRecord {
  id: string;
  client_id: string;
  title: string;
  category: string; // 'Rent' | 'Leasing' | 'Insurance' | 'Phone / internet' | 'Software / subscription' | 'Other'
  amount: number;
  currency: string;
  rhythm: 'monthly' | 'quarterly' | 'yearly';
  start_date: string;
  runs_until: string;
  notice_period: string;
  cancel_by_date: string;
  status: 'active' | 'ended';
  ended_date?: string | null;
  bookkeeping_status: 'set_up' | 'being_set_up';
  document_filename?: string | null;
  document_path?: string | null;
  notes?: string | null;
  /** Everything OCR + AI read from the uploaded document (partner, number, IBAN, …). */
  extracted_data?: Record<string, any> | null;
  created_at: string;
  updated_at: string;
}

export interface ContractView extends ClientContractRecord {
  monthly_cost_equivalent: number;
  days_until_cancel: number | null;
  notice_deadline_soon: boolean;
  is_urgent_cancel: boolean; // <= 14 days
  cancel_badge_label_de?: string;
  cancel_badge_label_en?: string;
  /** Days until the contract expires (runs_until); negative = expired; null = no expiry date. */
  days_until_expiry: number | null;
  expiry_status: 'expired' | 'soon' | 'ok' | 'unknown';
}

export interface ContractsSummaryView {
  running_costs_per_month: number;
  active_contracts_count: number;
  ended_contracts_count: number;
  action_needed_count: number;
  action_needed: ContractView[];
  active_contracts: ContractView[];
  ended_contracts: ContractView[];
}

class ContractService {
  private contractsDir: string;

  constructor() {
    this.contractsDir = path.join(getStorageDir(), 'contracts');
    if (!fs.existsSync(this.contractsDir)) {
      try {
        fs.mkdirSync(this.contractsDir, { recursive: true });
      } catch (_) {}
    }
  }

  public async initTables(): Promise<void> {
    if (!pool) return;
    try {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS client_contracts (
          id VARCHAR(64) PRIMARY KEY,
          client_id VARCHAR(64) NOT NULL,
          title VARCHAR(255) NOT NULL,
          category VARCHAR(64) NOT NULL DEFAULT 'Other',
          amount NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
          currency VARCHAR(8) NOT NULL DEFAULT 'EUR',
          rhythm VARCHAR(32) NOT NULL DEFAULT 'monthly',
          start_date VARCHAR(32) NOT NULL,
          runs_until VARCHAR(32) NOT NULL,
          notice_period VARCHAR(128) NOT NULL DEFAULT '',
          cancel_by_date VARCHAR(32) NOT NULL DEFAULT '',
          status VARCHAR(32) NOT NULL DEFAULT 'active',
          ended_date VARCHAR(32),
          bookkeeping_status VARCHAR(32) NOT NULL DEFAULT 'set_up',
          document_filename VARCHAR(255),
          document_path TEXT,
          notes TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_client_contracts_cid ON client_contracts(client_id);
        CREATE INDEX IF NOT EXISTS idx_client_contracts_status ON client_contracts(status);
        ALTER TABLE client_contracts ADD COLUMN IF NOT EXISTS extracted_data JSONB;
      `);
      console.log(' client_contracts table ready in PostgreSQL');
    } catch (err: any) {
      console.error('Error initializing client_contracts table:', err);
    }
  }

  private parseDate(dStr: string): Date | null {
    if (!dStr) return null;
    const parts = dStr.split(/[/.-]/);
    if (parts.length === 3) {
      if (parts[0].length === 4) {
        // YYYY-MM-DD
        return new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
      } else {
        // DD/MM/YYYY
        return new Date(parseInt(parts[2], 10), parseInt(parts[1], 10) - 1, parseInt(parts[0], 10));
      }
    }
    const d = new Date(dStr);
    return isNaN(d.getTime()) ? null : d;
  }

  public computeView(c: ClientContractRecord, now: Date = new Date()): ContractView {
    // 1. Monthly cost equivalent
    let monthlyEquivalent = c.amount;
    if (c.rhythm === 'quarterly') {
      monthlyEquivalent = Math.round((c.amount / 3) * 100) / 100;
    } else if (c.rhythm === 'yearly') {
      monthlyEquivalent = Math.round((c.amount / 12) * 100) / 100;
    }

    // 2. Cancellation deadline computation
    let daysUntilCancel: number | null = null;
    let noticeDeadlineSoon = false;
    let isUrgent = false;
    let badgeDe: string | undefined;
    let badgeEn: string | undefined;

    if (c.status === 'active' && c.cancel_by_date) {
      const cancelDate = this.parseDate(c.cancel_by_date);
      if (cancelDate) {
        const diffMs = cancelDate.getTime() - now.getTime();
        daysUntilCancel = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
        if (daysUntilCancel > 0 && daysUntilCancel <= 60) {
          noticeDeadlineSoon = true;
          isUrgent = daysUntilCancel <= 14;
          badgeDe = `Kündigen bis: ${c.cancel_by_date} (Noch ${daysUntilCancel} Tage)`;
          badgeEn = `Cancel by: ${c.cancel_by_date} (${daysUntilCancel} days left)`;
        } else if (daysUntilCancel <= 0) {
          noticeDeadlineSoon = true;
          isUrgent = true;
          badgeDe = `Kündigungsfrist abgelaufen (${c.cancel_by_date})`;
          badgeEn = `Cancel deadline passed (${c.cancel_by_date})`;
        }
      }
    }

    const daysToExpiry = c.runs_until ? daysUntil(c.runs_until, now) : null;
    const expiryStatus: ContractView['expiry_status'] =
      daysToExpiry === null ? 'unknown' : daysToExpiry < 0 ? 'expired' : daysToExpiry <= 60 ? 'soon' : 'ok';

    return {
      ...c,
      days_until_expiry: daysToExpiry,
      expiry_status: expiryStatus,
      monthly_cost_equivalent: monthlyEquivalent,
      days_until_cancel: daysUntilCancel,
      notice_deadline_soon: noticeDeadlineSoon,
      is_urgent_cancel: isUrgent,
      cancel_badge_label_de: badgeDe,
      cancel_badge_label_en: badgeEn,
    };
  }

  public async seedDemoContractsIfEmpty(clientId: string): Promise<void> {
    if (!pool) return;
    // Demo contracts only on a local test machine – a real client must never see contracts he did not enter.
    const demo =
      process.env.NODE_ENV === 'development' || String(process.env.SEED_DEMO_ACCOUNTS || '').toLowerCase() === 'true';
    if (!demo) return;
    try {
      const countRes = await pool.query('SELECT COUNT(*) FROM client_contracts WHERE client_id = $1', [clientId]);
      if (parseInt(countRes.rows[0].count, 10) > 0) return;

      console.log(`[contractService] Seeding wireframe demo contracts for client ${clientId}...`);

      const demoList = [
        {
          id: `ctr_${Date.now()}_1`,
          title: 'Hausverwaltung Main GmbH',
          category: 'Rent',
          amount: 1650.0,
          currency: 'EUR',
          rhythm: 'monthly',
          start_date: '01/01/2022',
          runs_until: '31/12/2028',
          notice_period: '6 months before expiry',
          cancel_by_date: '30/06/2028',
          status: 'active',
          bookkeeping_status: 'set_up',
        },
        {
          id: `ctr_${Date.now()}_2`,
          title: 'Küchentechnik Leasing AG',
          category: 'Leasing',
          amount: 389.0,
          currency: 'EUR',
          rhythm: 'monthly',
          start_date: '15/06/2023',
          runs_until: '14/06/2027',
          notice_period: '3 months before expiry',
          cancel_by_date: '14/03/2027',
          status: 'active',
          bookkeeping_status: 'set_up',
        },
        {
          id: `ctr_${Date.now()}_3`,
          title: 'Gastro Versicherung AG',
          category: 'Insurance',
          amount: 1104.0,
          currency: 'EUR',
          rhythm: 'yearly',
          start_date: '01/01/2023',
          runs_until: '05/02/2027',
          notice_period: '3 months before expiry',
          // Exactly 37 days left from demo date or 06/01/2027
          cancel_by_date: '06/01/2027',
          status: 'active',
          bookkeeping_status: 'set_up',
        },
        {
          id: `ctr_${Date.now()}_4`,
          title: 'Telekom',
          category: 'Phone / internet',
          amount: 59.9,
          currency: 'EUR',
          rhythm: 'monthly',
          start_date: '01/04/2024',
          runs_until: '31/03/2026',
          notice_period: '1 month before expiry',
          cancel_by_date: '28/02/2026',
          status: 'active',
          bookkeeping_status: 'set_up',
        },
        {
          id: `ctr_${Date.now()}_5`,
          title: 'Kassensystem Cloud',
          category: 'Software / subscription',
          amount: 49.0,
          currency: 'EUR',
          rhythm: 'monthly',
          start_date: '01/01/2023',
          runs_until: '31/12/2024',
          notice_period: '1 month before expiry',
          cancel_by_date: '30/11/2024',
          status: 'ended',
          ended_date: '31/12/2024',
          bookkeeping_status: 'set_up',
        },
      ];

      for (const d of demoList) {
        await pool.query(
          `INSERT INTO client_contracts (
            id, client_id, title, category, amount, currency, rhythm,
            start_date, runs_until, notice_period, cancel_by_date,
            status, ended_date, bookkeeping_status
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
          [
            d.id,
            clientId,
            d.title,
            d.category,
            d.amount,
            d.currency,
            d.rhythm,
            d.start_date,
            d.runs_until,
            d.notice_period,
            d.cancel_by_date,
            d.status,
            d.ended_date || null,
            d.bookkeeping_status,
          ]
        );
      }
    } catch (err: any) {
      console.error('[contractService] seed demo error:', err);
    }
  }

  public async getSummaryForClient(clientId: string): Promise<ContractsSummaryView> {
    if (!pool) {
      return {
        running_costs_per_month: 0,
        active_contracts_count: 0,
        ended_contracts_count: 0,
        action_needed_count: 0,
        action_needed: [],
        active_contracts: [],
        ended_contracts: [],
      };
    }

    await this.seedDemoContractsIfEmpty(clientId);

    const res = await pool.query(
      `SELECT * FROM client_contracts WHERE client_id = $1 ORDER BY created_at ASC`,
      [clientId]
    );

    const now = new Date();
    const all = res.rows.map((row: any) =>
      this.computeView(
        {
          id: row.id,
          client_id: row.client_id,
          title: row.title,
          category: row.category,
          amount: parseFloat(row.amount),
          currency: row.currency || 'EUR',
          rhythm: row.rhythm,
          start_date: row.start_date,
          runs_until: row.runs_until,
          notice_period: row.notice_period,
          cancel_by_date: row.cancel_by_date,
          status: row.status,
          ended_date: row.ended_date,
          bookkeeping_status: row.bookkeeping_status,
          document_filename: row.document_filename,
          document_path: row.document_path,
          notes: row.notes,
          created_at: row.created_at,
          updated_at: row.updated_at,
        },
        now
      )
    );

    const activeContracts = all.filter((c: ContractView) => c.status === 'active');
    const endedContracts = all.filter((c: ContractView) => c.status === 'ended');

    // Monthly running costs = sum of monthly equivalent of active contracts
    let runningCosts = 0;
    for (const c of activeContracts) {
      runningCosts += c.monthly_cost_equivalent;
    }
    runningCosts = Math.round(runningCosts * 100) / 100;

    // Action needed = active contracts with notice_deadline_soon
    const actionNeeded = activeContracts.filter((c: ContractView) => c.notice_deadline_soon);

    return {
      running_costs_per_month: runningCosts,
      active_contracts_count: activeContracts.length,
      ended_contracts_count: endedContracts.length,
      action_needed_count: actionNeeded.length,
      action_needed: actionNeeded,
      active_contracts: activeContracts,
      ended_contracts: endedContracts,
    };
  }

  public async getContractById(id: string): Promise<ContractView | null> {
    if (!pool) return null;
    const res = await pool.query('SELECT * FROM client_contracts WHERE id = $1', [id]);
    if (res.rows.length === 0) return null;
    const row = res.rows[0];
    return this.computeView({
      id: row.id,
      client_id: row.client_id,
      title: row.title,
      category: row.category,
      amount: parseFloat(row.amount),
      currency: row.currency || 'EUR',
      rhythm: row.rhythm,
      start_date: row.start_date,
      runs_until: row.runs_until,
      notice_period: row.notice_period,
      cancel_by_date: row.cancel_by_date,
      status: row.status,
      ended_date: row.ended_date,
      bookkeeping_status: row.bookkeeping_status,
      document_filename: row.document_filename,
      document_path: row.document_path,
      notes: row.notes,
      created_at: row.created_at,
      updated_at: row.updated_at,
    });
  }

  public async createContract(clientId: string, data: Partial<ClientContractRecord>): Promise<ContractView | null> {
    if (!pool) return null;
    // Safety net: if the document was not read yet (no stored reading), read it now with OCR (+ AI)
    // and fill every field the app left empty.
    if (data.document_path && fs.existsSync(String(data.document_path)) && !this.readExtractionSidecar(data.document_path)) {
      try {
        const filename = String(data.document_filename || path.basename(String(data.document_path)));
        const ext = await this.extractContractInfoFromDocument(String(data.document_path), filename);
        if (ext?.scan_ok) {
          const fileTitle = filename.replace(/\.[^/.]+$/, '').replace(/[_]+/g, ' ').trim();
          const empty = (v: any) => !String(v ?? '').trim();
          data = {
            ...data,
            title: empty(data.title) || data.title === fileTitle ? ext.title : data.title,
            category: empty(data.category) || data.category === 'Other' ? ext.category : data.category,
            amount: Number(data.amount) > 0 ? data.amount : ext.amount,
            rhythm: (data.rhythm as any) || ext.rhythm,
            start_date: empty(data.start_date) ? ext.start_date : data.start_date,
            runs_until: empty(data.runs_until) ? ext.runs_until : data.runs_until,
            notice_period: empty(data.notice_period) ? ext.notice_period : data.notice_period,
            cancel_by_date: empty(data.cancel_by_date) ? ext.cancel_by_date : data.cancel_by_date,
          };
        }
      } catch (e: any) {
        console.warn('[Contract Read] read on save failed:', e?.message || e);
      }
    }
    const id = `ctr_${Date.now()}_${uuidv4().substring(0, 8)}`;
    await pool.query(
      `INSERT INTO client_contracts (
        id, client_id, title, category, amount, currency, rhythm,
        start_date, runs_until, notice_period, cancel_by_date,
        status, bookkeeping_status, document_filename, document_path, notes, extracted_data
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17::jsonb)`,
      [
        id,
        clientId,
        data.title || 'Neuer Vertrag',
        data.category || 'Other',
        data.amount || 0.0,
        data.currency || 'EUR',
        data.rhythm || 'monthly',
        data.start_date || new Date().toISOString().substring(0, 10),
        data.runs_until || '',
        data.notice_period || '',
        data.cancel_by_date || '',
        'active',
        'being_set_up',
        data.document_filename || null,
        data.document_path || null,
        data.notes || null,
        JSON.stringify(this.readExtractionSidecar(data.document_path) || null),
      ]
    );
    return this.getContractById(id);
  }

  public async reportChange(id: string, updateData: { amount?: number; notes?: string; runs_until?: string }): Promise<ContractView | null> {
    if (!pool) return null;
    await pool.query(
      `UPDATE client_contracts
       SET amount = COALESCE($1, amount),
           runs_until = COALESCE($2, runs_until),
           notes = COALESCE($3, notes),
           bookkeeping_status = 'being_set_up',
           updated_at = NOW()
       WHERE id = $4`,
      [updateData.amount ?? null, updateData.runs_until ?? null, updateData.notes ?? null, id]
    );
    return this.getContractById(id);
  }

  public async endContract(id: string, endedDate?: string): Promise<ContractView | null> {
    if (!pool) return null;
    const finalDate = endedDate || new Date().toLocaleDateString('de-DE');
    await pool.query(
      `UPDATE client_contracts
       SET status = 'ended',
           ended_date = $1,
           updated_at = NOW()
       WHERE id = $2`,
      [finalDate, id]
    );
    return this.getContractById(id);
  }

  private sidecarPath(filePath: string): string {
    return `${filePath}.extract.json`;
  }

  private writeExtractionSidecar(filePath: string, details: Record<string, any>): void {
    try {
      fs.writeFileSync(this.sidecarPath(filePath), JSON.stringify(details, null, 2), 'utf-8');
    } catch (e: any) {
      console.warn('[Contract Read] could not store reading:', e?.message || e);
    }
  }

  /** Reading stored by the upload step (only for files that exist). */
  public readExtractionSidecar(filePath?: string | null): Record<string, any> | null {
    if (!filePath) return null;
    try {
      const p = this.sidecarPath(String(filePath));
      if (!fs.existsSync(p)) return null;
      const parsed = JSON.parse(fs.readFileSync(p, 'utf-8'));
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  }

  /**
   * Scans an uploaded contract and reads its data. The expiry (runs_until) is read rule-based from the
   * document text (explicit end date, or start + term); the AI only fills fields the rules did not find, and an
   * AI date is only accepted if that date really appears in the document. Nothing is invented: unknown = ''.
   */
  public async extractContractInfoFromDocument(filePath: string, originalFilename: string): Promise<any> {
    const empty = {
      title: originalFilename.replace(/\.[^/.]+$/, '').replace(/[_]+/g, ' ').trim() || 'Neuer Vertrag',
      category: 'Other',
      amount: 0,
      currency: 'EUR',
      rhythm: 'monthly',
      start_date: '',
      runs_until: '',
      notice_period: '',
      cancel_by_date: '',
      document_filename: originalFilename,
    };
    try {
      // 1. OCR / digital text of all pages
      const pages = await ocrService.extractPages(filePath);
      const text = (pages || []).map((p: any) => p.text || '').join('\n');
      if (!text || text.trim().length < 20) {
        console.log(`[Contract Read] ${originalFilename}: no readable text (OCR found nothing)`);
        return { ...empty, ...this.expiryInfo('', 'not_found', '', '', false), scan_ok: false };
      }

      // 2. Rule-based expiry (source of truth for dates)
      const rules = readContractExpiry(text);

      // 3. Rule-based fields (amount, rhythm, parties, contract no., IBAN, …) – work without AI
      const fields = readContractFields(text);

      // 4. AI (Qwen) reads ALL fields; values are only accepted if they can be found in the document
      let ai: any = null;
      let aiUsed = false;
      try {
        const prompt = `Du bist ein Dokumenten-Prüfer für Verträge (Miete, Leasing, Versicherung, Telekommunikation, Software, Dienstleistung).
Lies den GESAMTEN Vertrag und extrahiere ALLE folgenden Daten als reines JSON ohne Erklärungen.
Unbekannte Werte leer lassen ("" bzw. 0), nichts erfinden. Beträge als Zahl (z.B. 429.00).
{
  "contract_partner": "Firma / Anbieter / Vermieter / Leasinggeber (Vertragspartner des Kunden)",
  "customer": "Kunde / Mieter / Leasingnehmer / Auftraggeber (Firmenname)",
  "contract_number": "Vertragsnummer / Kundennummer / Policennummer",
  "subject": "Gegenstand des Vertrags in wenigen Worten (z.B. Büromiete Musterstr. 1, VW Golf Leasing, Betriebshaftpflicht)",
  "category": "Rent | Leasing | Insurance | Phone / internet | Software / subscription | Other",
  "amount": 0.0,
  "amount_is_net": "net | gross | ''",
  "vat_rate": "z.B. 19 oder ''",
  "currency": "EUR",
  "rhythm": "monthly | quarterly | yearly",
  "one_time_fees": "einmalige Kosten / Kaution mit Betrag, sonst ''",
  "payment_method": "SEPA direct debit | Bank transfer | Standing order | Credit card | ''",
  "iban": "IBAN für Zahlungen, sonst ''",
  "bic": "BIC, sonst ''",
  "bank_name": "Name der Bank, sonst ''",
  "total_amount": 0.0,
  "signing_date": "DD/MM/YYYY (Datum der Unterschrift / des Vertragsschlusses)",
  "start_date": "DD/MM/YYYY",
  "runs_until": "DD/MM/YYYY (Vertragsende / Ablaufdatum)",
  "minimum_term": "Mindestlaufzeit, z.B. 24 months",
  "notice_period": "Kündigungsfrist, z.B. 3 months before expiry",
  "cancel_by_date": "DD/MM/YYYY",
  "partner_address": "Adresse des Vertragspartners",
  "partner_phone": "Telefon des Vertragspartners",
  "partner_email": "E-Mail des Vertragspartners",
  "important_fields": [
    { "label": "kurzer Feldname auf Englisch (z.B. Company, Address, Phone, Email, Vehicle, Property, Deposit, Insured sum, Tariff, Contact person)", "value": "Wert genau wie im Dokument" }
  ]
}
"important_fields": ALLE weiteren wichtigen Angaben, die du im Vertrag findest (bis zu 20) – egal welche Art von Vertrag.
Nur Angaben, die wirklich im Text stehen. Felder, die es im Dokument nicht gibt, weglassen.

Hier ist der Text des Vertrags:
${text.substring(0, 8000)}`;
        const parsed = await ollamaClient.generateJson<any>({ prompt, temperature: 0.1 });
        if (parsed && typeof parsed === 'object') {
          ai = parsed;
          aiUsed = true;
        }
      } catch (aiErr: any) {
        console.warn('[Contract Read] AI (Qwen) not available, rules only:', aiErr?.message || aiErr);
      }

      const aiDate = (v: any): string => {
        const d = v ? parseDateToken(String(v)) : null;
        return d && this.dateAppearsInText(d, text) ? formatDmy(d) : '';
      };
      const flatLower = text.replace(/\s+/g, ' ').toLowerCase();
      // AI text is accepted only if (a good part of) it appears in the document
      const aiText = (v: any): string => {
        const t = String(v ?? '').replace(/\s+/g, ' ').trim();
        if (!t) return '';
        const probe = t.toLowerCase().slice(0, 25);
        return flatLower.includes(probe) ? t.slice(0, 160) : '';
      };
      const aiFree = (v: any): string => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);

      let runsUntil = rules.runs_until;
      let source: string = rules.expiry_source;
      let evidence = rules.expiry_evidence;
      if (!runsUntil && !rules.open_ended) {
        const fromAi = aiDate(ai?.runs_until);
        if (fromAi) {
          runsUntil = fromAi;
          source = 'document';
          evidence = 'AI (date found in document)';
        }
      }
      const startDate = rules.start_date || aiDate(ai?.start_date);
      let cancelBy = rules.cancel_by_date;
      if (!cancelBy && runsUntil) cancelBy = aiDate(ai?.cancel_by_date);

      // Amount: AI value if it is in the document, otherwise the rule-based value
      const aiAmount = typeof ai?.amount === 'number' ? ai.amount : parseMoney(String(ai?.amount ?? ''));
      let amount = 0;
      let amountSource = '';
      if (Number.isFinite(aiAmount) && aiAmount > 0 && amountAppearsInText(aiAmount, text)) {
        amount = Math.round(aiAmount * 100) / 100;
        amountSource = 'AI (amount found in document)';
      } else if (!fields.rhythm && fields.contract_amount > 0) {
        // no recurring payment in the document → the total contract amount is the amount (not an instalment)
        amount = fields.contract_amount;
        amountSource = 'rules: total contract amount';
      } else if (fields.amount > 0) {
        amount = fields.amount;
        amountSource = `rules: "${fields.amount_evidence}"`;
      } else if (fields.contract_amount > 0) {
        amount = fields.contract_amount;
        amountSource = 'rules: contract amount';
      }

      const aiRhythm = String(ai?.rhythm || '').toLowerCase();
      const rhythmFound = ['monthly', 'quarterly', 'yearly'].includes(aiRhythm) ? aiRhythm : fields.rhythm;
      // no rhythm in the document → the amount is a total / one-time contract amount
      const amountKind = amount > 0 ? (rhythmFound ? 'recurring' : 'total') : '';
      const rhythm = rhythmFound || 'monthly';

      const validCategories = ['Rent', 'Leasing', 'Insurance', 'Phone / internet', 'Software / subscription', 'Other'];
      const aiCategory = validCategories.find((c) => c.toLowerCase() === String(ai?.category || '').trim().toLowerCase());
      const category = aiCategory && aiCategory !== 'Other' ? aiCategory : fields.category || detectCategory(text);

      const partner = aiText(ai?.contract_partner) || aiText(ai?.title) || fields.contract_partner;
      const customer = aiText(ai?.customer) || fields.customer;
      const contractNumber = aiText(ai?.contract_number) || fields.contract_number;
      const iban = (aiText(ai?.iban) || fields.iban).replace(/\s+/g, ' ');
      const aiTotal = typeof ai?.total_amount === 'number' ? ai.total_amount : parseMoney(String(ai?.total_amount ?? ''));
      const totalAmount =
        Number.isFinite(aiTotal) && aiTotal > 0 && amountAppearsInText(aiTotal, text)
          ? Math.round(aiTotal * 100) / 100
          : fields.total_amount || 0;
      // further important fields the AI found – only values that really are in the document
      const otherFields: Array<{ label: string; value: string }> = [];
      const aiList = Array.isArray(ai?.important_fields)
        ? ai.important_fields
        : Array.isArray(ai?.other_important_fields)
          ? ai.other_important_fields
          : [];
      if (aiList.length) {
        for (const f of aiList.slice(0, 20)) {
          const label = String(f?.label || '').replace(/\s+/g, ' ').trim().slice(0, 40);
          const value = aiText(f?.value);
          if (label && value && !otherFields.some((o) => o.label.toLowerCase() === label.toLowerCase())) {
            otherFields.push({ label, value });
          }
        }
      }
      const signingDate = aiDate(ai?.signing_date) || fields.signing_date;

      const details: Record<string, any> = {
        contract_partner: partner,
        customer,
        contract_number: contractNumber,
        subject: aiFree(ai?.subject) || fields.subject,
        amount,
        amount_source: amountSource,
        amount_is_net: ['net', 'gross'].includes(String(ai?.amount_is_net || '').toLowerCase()) ? String(ai.amount_is_net).toLowerCase() : '',
        vat_rate: aiFree(ai?.vat_rate),
        currency: (ai?.currency && String(ai.currency).trim()) || fields.currency || 'EUR',
        rhythm,
        one_time_fees: aiFree(ai?.one_time_fees),
        payment_method: aiFree(ai?.payment_method) || fields.payment_method,
        iban,
        bic: aiText(ai?.bic) || fields.bic,
        bank_name: aiText(ai?.bank_name) || fields.bank_name,
        partner_address: aiText(ai?.partner_address) || fields.address,
        partner_phone: aiText(ai?.partner_phone) || fields.phone,
        partner_email: aiText(ai?.partner_email) || fields.email,
        customer_address: fields.customer_address,
        customer_phone: fields.customer_phone,
        customer_email: fields.customer_email,
        amount_kind: amountKind,
        duration: fields.duration,
        payment_reference: fields.payment_reference,
        account_holder: fields.account_holder,
        website: fields.website,
        total_amount: totalAmount,
        other_fields: otherFields,
        signing_date: signingDate,
        start_date: startDate,
        runs_until: runsUntil,
        minimum_term: aiFree(ai?.minimum_term),
        notice_period: rules.notice_period || (ai?.notice_period ? String(ai.notice_period) : ''),
        cancel_by_date: cancelBy,
        auto_renewal: rules.auto_renewal || '',
        read_by: aiUsed ? 'OCR + AI (Qwen)' : 'OCR + rules (AI not available)',
        read_at: new Date().toISOString(),
      };
      // remember the reading next to the stored file, so the contract keeps all fields when it is saved
      this.writeExtractionSidecar(filePath, details);

      const result = {
        ...empty,
        title: partner || empty.title,
        category,
        amount,
        currency: details.currency,
        rhythm,
        start_date: startDate,
        runs_until: runsUntil,
        notice_period: details.notice_period,
        cancel_by_date: cancelBy,
        details,
        raw_text_snippet: text.substring(0, 300),
        scan_ok: true,
        ...this.expiryInfo(runsUntil, source, evidence, rules.auto_renewal, rules.open_ended),
      };
      console.log(
        `[Contract Read] ${originalFilename}: ${details.read_by} | partner=${partner || '–'} | amount=${amount || '–'} ${rhythm} (${amountSource || 'not found'}) | no=${contractNumber || '–'}`
      );
      console.log(
        `[Contract Expiry] ${originalFilename}: runs_until=${result.runs_until || '–'} (${result.expiry_source})` +
          (result.days_until_expiry !== null ? ` | ${result.days_until_expiry} days` : '') +
          (result.cancel_by_date ? ` | cancel by ${result.cancel_by_date}` : '') +
          (evidence ? ` | "${evidence}"` : '')
      );
      return result;
    } catch (e: any) {
      console.error('[Contract Read] ERROR while reading', originalFilename, e);
      return { ...empty, ...this.expiryInfo('', 'not_found', '', '', false), scan_ok: false };
    }
  }

  private expiryInfo(runsUntil: string, source: string, evidence: string, autoRenewal: string, openEnded: boolean) {
    const days = runsUntil ? daysUntil(runsUntil) : null;
    const status = days === null ? (openEnded ? 'open_ended' : 'unknown') : days < 0 ? 'expired' : days <= 60 ? 'soon' : 'ok';
    return {
      expiry_found: !!runsUntil,
      expiry_source: source,
      expiry_evidence: evidence,
      auto_renewal: autoRenewal,
      open_ended: openEnded,
      days_until_expiry: days,
      expiry_status: status,
    };
  }

  /** True if the date appears in the text in a common written form (guards against invented AI dates). */
  private dateAppearsInText(d: Date, text: string): boolean {
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const y = String(d.getFullYear());
    const variants = [
      `${dd}.${mm}.${y}`, `${d.getDate()}.${d.getMonth() + 1}.${y}`, `${dd}.${mm}.${y.slice(2)}`,
      `${dd}/${mm}/${y}`, `${d.getDate()}/${d.getMonth() + 1}/${y}`, `${y}-${mm}-${dd}`,
    ];
    const flat = text.replace(/\s+/g, '');
    if (variants.some((v) => flat.includes(v))) return true;
    const parsedAll = text.match(/\d{1,2}\.?\s+[A-Za-zäöÄÖ]+\.?\s+\d{4}/g) || [];
    return parsedAll.some((t) => {
      const p = parseDateToken(t);
      return !!p && p.getTime() === d.getTime();
    });
  }

  public buildContractDemoPdfBuffer(title: string, category: string, amount: number, rhythm: string): Buffer {
    const lines = [
      '%PDF-1.4',
      '1 0 obj <</Type /Catalog /Pages 2 0 R>> endobj',
      '2 0 obj <</Type /Pages /Kids [3 0 R] /Count 1>> endobj',
      '3 0 obj <</Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources <</Font <</F1 4 0 R /F2 5 0 R>>>> /Contents 6 0 R>> endobj',
      '4 0 obj <</Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold>> endobj',
      '5 0 obj <</Type /Font /Subtype /Type1 /BaseFont /Helvetica>> endobj',
    ];

    const streamBody = [
      'BT',
      '/F1 18 Tf',
      '50 780 Td',
      `(${title.replace(/[()\\]/g, '')}) Tj`,
      '/F2 12 Tf',
      '0 -24 Td',
      `(VERTRAGSDOKUMENT - ${category.toUpperCase()}) Tj`,
      '/F2 10 Tf',
      '0 -20 Td',
      `(Kategorie: ${category} | Betrag: ${amount.toFixed(2)} EUR ${rhythm}) Tj`,
      '0 -18 Td',
      '(FinTax Digital Document Archive - GoBD Compliant) Tj',
      'ET',
    ].join('\n');

    const streamObj = `6 0 obj\n<</Length ${streamBody.length}>>\nstream\n${streamBody}\nendstream\nendobj`;
    lines.push(streamObj);

    let offset = 0;
    const xref = ['xref', '0 7', '0000000000 65535 f '];
    for (let i = 0; i < lines.length; i++) {
      if (i > 0) {
        const prevLen = lines[i - 1].length + 1;
        offset += prevLen;
        xref.push(`${offset.toString().padStart(10, '0')} 00000 n `);
      }
    }

    const pdfString = lines.join('\n') + '\n' + xref.join('\n') + `\ntrailer\n<</Size 7 /Root 1 0 R>>\nstartxref\n${offset + streamObj.length + 1}\n%%EOF`;
    return Buffer.from(pdfString, 'utf-8');
  }
}

export const contractService = new ContractService();
