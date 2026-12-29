import fs from 'fs';
import { tenantService } from './tenantService.js';
import path from 'path';
import crypto from 'crypto';
import { pool } from './pgClient.js';
import { getVaultDir, getStorageDir } from './envConfig.js';
import { execFile } from 'child_process';
import { googleDriveService } from './googleDriveService.js';
import { clientFolderService } from './clientFolderService.js';
import { fintaxInvoiceService } from './fintaxInvoiceService.js';
import { dbService } from './dbService.js';
import { clientTodoService } from './clientTodoService.js';
import { clientCrmService } from './clientCrmService.js';
import { adminContractsQueueService } from './adminContractsQueueService.js';
import { adminCorrespondenceQueueService } from './adminCorrespondenceQueueService.js';
import { adminPayrollService } from './adminPayrollService.js';
import { clientRulesService } from './clientRulesService.js';
import { adminService } from './adminService.js';

export type DocKey =
  | 'id_copy'
  | 'register_extract'
  | 'trade_registration'
  | 'tax_id'
  | 'tax_number'
  | 'sv_number'
  | 'iban'
  | 'health_insurer'
  | 'bg'
  | 'bg_pin'
  | 'company_number';

export type InternalTaskKey =
  | 'agenda'
  | 'elster'
  | 'trade_reg_internal'
  | 'tax_registration'
  | 'obtain_tax_number'
  | 'obtain_bg'
  | 'obtain_bg_pin'
  | 'obtain_company_number';

export type FileUploadSource = 'from_app' | 'scan' | 'by_office' | 'none';
export type LinkOrigin = 'client' | 'internal' | 'manual' | null;

export interface DossierDocumentEntry {
  key: DocKey;
  present: boolean;
  value: string;
  filename: string | null;
  document_id: string | null;
  file_source: FileUploadSource;
  origin: LinkOrigin;
}

export interface DossierTaskEntry {
  key: InternalTaskKey;
  done: boolean;
  origin: LinkOrigin;
}

export interface ClientAppAreaCounts {
  company_details: { count: number; urgent: boolean };
  contracts: { count: number; urgent: boolean };
  correspondence: { count: number; urgent: boolean };
  bookkeeping: { count: number; urgent: boolean };
  payroll: { count: number; urgent: boolean };
  total_open: number;
}

export interface ClientDossierRecord {
  client_id: string;
  client_number: string; // e.g. "750"
  name: string;
  status: 'aktiv' | 'archiv';
  legal_form: string; // e.g. "GmbH", "UG", "EU"
  industry: string;
  street: string;
  zip_city: string;
  email: string;
  phone: string;
  tax_office: string;
  tax_number: string;
  founded_date: string;
  team_member: string;
  comment: string;
  documents: Record<DocKey, DossierDocumentEntry>;
  internal_tasks: Record<InternalTaskKey, DossierTaskEntry>;
  // Computed / Summary fields
  overdue_invoices_count: number;
  unpaid_invoices_count: number;
  open_invoices_amount: number;
  worst_invoice_stage: string;
  todos_open_count: number;
  todos_overdue_count: number;
  crm_open_count: number;
  app_counts: ClientAppAreaCounts;
  drive_folder_path?: string;
  created_at: string;
  updated_at: string;
}

export interface ClientOverviewRowView extends ClientDossierRecord {
  progress: number; // 0..100 (10 columns * 10)
  progress_color: 'green' | 'amber' | 'red';
  dunning_flagged: boolean;
  overview_columns: {
    documents: {
      id_copy: boolean;
      tax_id: boolean;
      iban: boolean;
      tax_number: boolean;
      bg: boolean;
      bg_pin: boolean;
      company_number: boolean;
    };
    internal: {
      agenda: boolean;
      elster: boolean;
      tax_registration: boolean;
    };
  };
}

export interface ClientOverviewSummaryResponse {
  ok: boolean;
  dunning_threshold: number;
  key_figures: {
    active_clients: number;
    complete_clients: number;
    in_progress_clients: number;
    open_clients: number;
    todos_overdue_total: number;
  };
  clients: ClientOverviewRowView[];
  archived_clients: ClientOverviewRowView[];
}

export const ALL_DOC_KEYS: DocKey[] = [
  'id_copy',
  'register_extract',
  'trade_registration',
  'tax_id',
  'tax_number',
  'sv_number',
  'iban',
  'health_insurer',
  'bg',
  'bg_pin',
  'company_number',
];

export const ALL_TASK_KEYS: InternalTaskKey[] = [
  'agenda',
  'elster',
  'trade_reg_internal',
  'tax_registration',
  'obtain_tax_number',
  'obtain_bg',
  'obtain_bg_pin',
  'obtain_company_number',
];

const LINKED_DOC_TO_TASK: Partial<Record<DocKey, InternalTaskKey>> = {
  tax_number: 'obtain_tax_number',
  bg: 'obtain_bg',
  bg_pin: 'obtain_bg_pin',
  company_number: 'obtain_company_number',
};

const LINKED_TASK_TO_DOC: Partial<Record<InternalTaskKey, DocKey>> = {
  obtain_tax_number: 'tax_number',
  obtain_bg: 'bg',
  obtain_bg_pin: 'bg_pin',
  obtain_company_number: 'company_number',
};

let dunningThresholdSetting = 2;
let dossierTableInitialized = false;

function getCacheFilePath(): string {
  const dir = getVaultDir();
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return path.join(dir, 'client_dossiers_store.json');
}

function makeEmptyDocuments(): Record<DocKey, DossierDocumentEntry> {
  const out = {} as Record<DocKey, DossierDocumentEntry>;
  for (const k of ALL_DOC_KEYS) {
    out[k] = {
      key: k,
      present: false,
      value: '',
      filename: null,
      document_id: null,
      file_source: 'none',
      origin: null,
    };
  }
  return out;
}

function makeEmptyTasks(): Record<InternalTaskKey, DossierTaskEntry> {
  const out = {} as Record<InternalTaskKey, DossierTaskEntry>;
  for (const k of ALL_TASK_KEYS) {
    out[k] = {
      key: k,
      done: false,
      origin: null,
    };
  }
  return out;
}

const SEED_IDS_TO_PURGE = new Set([
  'client_750',
  'client_751',
  'client_752',
  'demo_client_753',
  'client_754',
  'demo_client_755',
  'client_756',
]);
let overviewSeedCleanupDone = false;

function cleanupSeedRecords(): void {
  if (overviewSeedCleanupDone) return;
  overviewSeedCleanupDone = true;
  const file = getCacheFilePath();
  if (!fs.existsSync(file)) return;
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
    const keys = Object.keys(parsed);
    const seedKeys = keys.filter((k) => SEED_IDS_TO_PURGE.has(k));
    if (seedKeys.length > 0) {
      const backupPath = file.replace(/\.json$/i, `.seed-backup-${Date.now()}.json`);
      fs.copyFileSync(file, backupPath);
      const kept: Record<string, ClientDossierRecord> = {};
      for (const k of keys) {
        if (!SEED_IDS_TO_PURGE.has(k)) {
          kept[k] = parsed[k];
        }
      }
      fs.writeFileSync(file, JSON.stringify(kept, null, 2), 'utf-8');
      console.log(
        `[Seed Cleanup] client_dossiers_store.json: removed ${seedKeys.length} seed records, kept ${Object.keys(kept).length}`
      );
    }
  } catch {}
}

function loadLocalStore(): Record<string, ClientDossierRecord> {
  cleanupSeedRecords();
  const file = getCacheFilePath();
  try {
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed;
      }
    }
  } catch {
    // ignore corrupt cache
  }
  return {};
}

function saveLocalStore(store: Record<string, ClientDossierRecord>): void {
  try {
    fs.writeFileSync(getCacheFilePath(), JSON.stringify(store, null, 2), 'utf-8');
  } catch (err) {
    console.warn('[ClientOverviewService] Failed to save local store:', err);
  }
}

function computeOverviewView(rec: ClientDossierRecord, dunningThreshold: number): ClientOverviewRowView {
  const docs = rec.documents || makeEmptyDocuments();
  const tasks = rec.internal_tasks || makeEmptyTasks();

  const overviewCols = {
    documents: {
      id_copy: Boolean(docs.id_copy?.present),
      tax_id: Boolean(docs.tax_id?.present),
      iban: Boolean(docs.iban?.present),
      tax_number: Boolean(docs.tax_number?.present),
      bg: Boolean(docs.bg?.present),
      bg_pin: Boolean(docs.bg_pin?.present),
      company_number: Boolean(docs.company_number?.present),
    },
    internal: {
      agenda: Boolean(tasks.agenda?.done),
      elster: Boolean(tasks.elster?.done),
      tax_registration: Boolean(tasks.tax_registration?.done),
    },
  };

  const tenBooleans = [
    overviewCols.documents.id_copy,
    overviewCols.documents.tax_id,
    overviewCols.documents.iban,
    overviewCols.documents.tax_number,
    overviewCols.documents.bg,
    overviewCols.documents.bg_pin,
    overviewCols.documents.company_number,
    overviewCols.internal.agenda,
    overviewCols.internal.elster,
    overviewCols.internal.tax_registration,
  ];
  const ticked = tenBooleans.filter(Boolean).length;
  const progress = ticked * 10;
  const progressColor: 'green' | 'amber' | 'red' =
    progress === 100 ? 'green' : progress === 0 ? 'red' : 'amber';

  return {
    ...rec,
    progress,
    progress_color: progressColor,
    dunning_flagged: (rec.overdue_invoices_count || 0) >= dunningThreshold,
    overview_columns: overviewCols,
  };
}

export const clientOverviewService = {
  getDunningThreshold(): number {
    return dunningThresholdSetting;
  },

  setDunningThreshold(val: number): number {
    const n = Math.max(1, Math.min(10, Math.round(Number(val) || 2)));
    dunningThresholdSetting = n;
    return dunningThresholdSetting;
  },

  async initTables(): Promise<void> {
    loadLocalStore();
    if (dossierTableInitialized) return;
    try {
      await Promise.race([
        pool.query(`
          CREATE TABLE IF NOT EXISTS client_dossiers (
            client_id VARCHAR(64) PRIMARY KEY,
            client_number VARCHAR(32) NOT NULL DEFAULT '',
            name VARCHAR(255) NOT NULL,
            status VARCHAR(16) NOT NULL DEFAULT 'aktiv',
            payload JSONB NOT NULL DEFAULT '{}'::jsonb,
            created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
          );
        `),
        new Promise((_, reject) => setTimeout(() => reject(new Error('DB init timeout')), 2500)),
      ]);
      dossierTableInitialized = true;

      // Seed DB from local store if empty
      const countRes: any = await Promise.race([
        pool.query(`SELECT COUNT(*)::int AS cnt FROM client_dossiers`),
        new Promise((_, reject) => setTimeout(() => reject(new Error('DB count timeout')), 2000)),
      ]);
      if ((countRes?.rows?.[0]?.cnt || 0) === 0) {
        const store = loadLocalStore();
        for (const rec of Object.values(store)) {
          await pool.query(
            `INSERT INTO client_dossiers (client_id, client_number, name, status, payload)
             VALUES ($1, $2, $3, $4, $5::jsonb)
             ON CONFLICT (client_id) DO NOTHING`,
            [rec.client_id, rec.client_number, rec.name, rec.status, JSON.stringify(rec)]
          );
        }
      }
      console.log('[PostgreSQL] client_dossiers table initialized.');
    } catch (err: any) {
      console.warn('[ClientOverviewService] Using local vault cache fallback:', err?.message || err);
    }
  },

  async loadAllRecords(): Promise<Record<string, ClientDossierRecord>> {
    const store = loadLocalStore();
    let dirty = false;

    const inferLegalForm = (name: string, rawForm?: string): string => {
      if (rawForm) {
        if (rawForm.includes('UG')) return 'UG';
        if (rawForm.includes('GmbH')) return 'GmbH';
        if (rawForm.toLowerCase().includes('sole') || rawForm.toLowerCase().includes('einzel')) return 'EU';
        if (rawForm.includes('GbR')) return 'GbR';
      }
      if (/\bUG\b/i.test(name)) return 'UG';
      if (/\bGmbH\b/i.test(name)) return 'GmbH';
      if (/\bGbR\b/i.test(name)) return 'GbR';
      if (/\bAG\b/i.test(name)) return 'AG';
      return 'EU';
    };

    const findExistingRecord = (cid: string, cNum?: string): ClientDossierRecord | undefined => {
      if (store[cid]) return store[cid];
      const cleanNum = (cNum || '').replace(/^KdNr\s*/i, '').trim().toLowerCase();
      return Object.values(store).find(
        (r) =>
          r.client_id.toLowerCase() === cid.toLowerCase() ||
          (cleanNum !== '' && r.client_number.toLowerCase() === cleanNum)
      );
    };

    // Step a: Read client_dossiers from Postgres
    try {
      await this.initTables();
      const res: any = await Promise.race([
        pool.query(`SELECT client_id, payload FROM client_dossiers ORDER BY client_number ASC`),
        new Promise((_, reject) => setTimeout(() => reject(new Error('DB read timeout')), 2500)),
      ]);
      if (res?.rows?.length > 0) {
        for (const row of res.rows) {
          if (row.payload && typeof row.payload === 'object' && !SEED_IDS_TO_PURGE.has(String(row.client_id))) {
            store[row.client_id] = row.payload as ClientDossierRecord;
          }
        }
      }
    } catch (err: any) {
      console.warn('[ClientOverview] dossiers read failed:', err?.message || err);
    }

    // Step b: Sync real registered CLIENT users + company_master_data
    const userByClientKey = new Map<string, { name: string; client_number: string; email: string }>();
    try {
      const [usersRes, masterRes]: any = await Promise.allSettled([
        Promise.race([
          // Only clients created via "+ New client" (or existing ones). Logins created in
          // User Management stay in the user list only and are not added to the client overview.
          pool.query(
            `SELECT id, name, email, client_number, is_active, created_at FROM users
             WHERE role = 'CLIENT' AND drive_folder IS NOT FALSE`
          ),
          new Promise((_, reject) => setTimeout(() => reject(new Error('Users read timeout')), 1500)),
        ]),
        Promise.race([
          pool.query(`SELECT client_id, status, admin_status, legal_form, checklist_items, agenda_checked FROM company_master_data`),
          new Promise((_, reject) => setTimeout(() => reject(new Error('Master read timeout')), 1500)),
        ]),
      ]);

      if (usersRes.status === 'rejected') {
        console.warn('[ClientOverview] users sync failed:', usersRes.reason?.message || usersRes.reason);
      } else if (usersRes.value?.rows) {
        for (const u of usersRes.value.rows) {
          const uid = String(u.id || '').trim();
          if (!uid) continue;
          const uNo = String(u.client_number || '').replace(/^KdNr\s*/i, '').trim() || uid.slice(-4).toUpperCase();
          const uName = String(u.name || '').trim() || `Client ${uNo}`;
          if (String(u.name || '').trim()) {
            const meta = { name: String(u.name).trim(), client_number: uNo, email: String(u.email || '') };
            userByClientKey.set(uid.toLowerCase(), meta);
            userByClientKey.set(uNo.toLowerCase(), meta);
          }
          const existing = findExistingRecord(uid, uNo);
          if (!existing) {
            const now = new Date().toISOString();
            let folderPath = '';
            try {
              folderPath = clientFolderService.ensureClientFolderTree(
                uid,
                new Date().getFullYear(),
                new Date().getMonth() + 1,
                uName,
                uNo
              );
            } catch (folderErr: any) {
              console.warn(`[ClientOverview] folder tree creation failed for ${uid}:`, folderErr?.message || folderErr);
            }

            const createdRec: ClientDossierRecord = {
              client_id: uid,
              client_number: uNo,
              name: uName,
              status: u.is_active === false ? 'archiv' : 'aktiv',
              legal_form: inferLegalForm(uName),
              industry: 'General',
              street: '',
              zip_city: '',
              email: String(u.email || ''),
              phone: '',
              tax_office: '',
              tax_number: '',
              founded_date: u.created_at
                ? new Date(u.created_at).toLocaleDateString('de-DE')
                : new Date().toLocaleDateString('de-DE'),
              team_member: 'M. Niazi',
              comment: '',
              documents: makeEmptyDocuments(),
              internal_tasks: makeEmptyTasks(),
              overdue_invoices_count: 0,
              unpaid_invoices_count: 0,
              open_invoices_amount: 0,
              worst_invoice_stage: 'Paid',
              todos_open_count: 0,
              todos_overdue_count: 0,
              crm_open_count: 0,
              app_counts: {
                company_details: { count: 0, urgent: false },
                contracts: { count: 0, urgent: false },
                correspondence: { count: 0, urgent: false },
                bookkeeping: { count: 0, urgent: false },
                payroll: { count: 0, urgent: false },
                total_open: 0,
              },
              drive_folder_path: folderPath,
              created_at: now,
              updated_at: now,
            };
            store[uid] = createdRec;
            dirty = true;
          }
        }
      }

      if (masterRes.status === 'rejected') {
        console.warn('[ClientOverview] company_master_data sync failed:', masterRes.reason?.message || masterRes.reason);
      } else if (masterRes.value?.rows) {
        for (const m of masterRes.value.rows) {
          const cid = String(m.client_id || '').trim();
          if (!cid) continue;
          const rec = findExistingRecord(cid, cid);
          if (!rec) continue;

          if (m.legal_form && (!rec.legal_form || rec.legal_form === 'EU')) {
            rec.legal_form = inferLegalForm(rec.name, String(m.legal_form));
          }

          const mStatus = String(m.status || 'DRAFT').toUpperCase();
          const aStatus = String(m.admin_status || 'new').toLowerCase();
          const hasOpenSubmission = mStatus !== 'DRAFT' && aStatus !== 'done';

          if (rec.app_counts?.company_details) {
            rec.app_counts.company_details.count = hasOpenSubmission ? 1 : 0;
            rec.app_counts.total_open =
              rec.app_counts.company_details.count +
              rec.app_counts.contracts.count +
              rec.app_counts.correspondence.count +
              rec.app_counts.bookkeeping.count +
              rec.app_counts.payroll.count;
          }

          if (Boolean(m.agenda_checked) && rec.internal_tasks?.agenda && !rec.internal_tasks.agenda.done) {
            rec.internal_tasks.agenda = { key: 'agenda', done: true, origin: 'internal' };
            dirty = true;
          }
        }
      }
    } catch (err: any) {
      console.warn('[ClientOverview] users/master sync failed:', err?.message || err);
    }

    // Step c: Always discover real client_ids found in dbService documents
    try {
      const docs = await dbService.getAll();
      for (const doc of docs) {
        const cid = String(doc?.client_id || '').trim();
        if (!cid || SEED_IDS_TO_PURGE.has(cid)) continue;
        const existing = findExistingRecord(cid, cid);
        const userMatch = userByClientKey.get(cid.toLowerCase());
        let ruleSettings: { company_name?: string; mandanten_nr?: string } = {};
        try {
          ruleSettings = clientRulesService.getClientSettings(cid) || {};
        } catch (ruleErr: any) {
          console.warn(`[ClientOverview] clientRules lookup failed for ${cid}:`, ruleErr?.message || ruleErr);
        }
        const uNo =
          userMatch?.client_number ||
          String(ruleSettings.mandanten_nr || '').trim() ||
          cid.replace(/^KdNr\s*/i, '').trim() ||
          cid.slice(-4).toUpperCase();
        const realName =
          userMatch?.name ||
          String(ruleSettings.company_name || '').trim() ||
          `Client ${uNo}`;

        if (!existing) {
          const now = new Date().toISOString();
          store[cid] = {
            client_id: cid,
            client_number: uNo,
            name: realName,
            status: 'aktiv',
            legal_form: inferLegalForm(realName),
            industry: 'General',
            street: '',
            zip_city: '',
            email: userMatch?.email || '',
            phone: '',
            tax_office: '',
            tax_number: '',
            founded_date: new Date().toLocaleDateString('de-DE'),
            team_member: 'M. Niazi',
            comment: '',
            documents: makeEmptyDocuments(),
            internal_tasks: makeEmptyTasks(),
            overdue_invoices_count: 0,
            unpaid_invoices_count: 0,
            open_invoices_amount: 0,
            worst_invoice_stage: 'Paid',
            todos_open_count: 0,
            todos_overdue_count: 0,
            crm_open_count: 0,
            app_counts: {
              company_details: { count: 0, urgent: false },
              contracts: { count: 0, urgent: false },
              correspondence: { count: 0, urgent: false },
              bookkeeping: { count: 0, urgent: false },
              payroll: { count: 0, urgent: false },
              total_open: 0,
            },
            drive_folder_path: '',
            created_at: now,
            updated_at: now,
          };
          dirty = true;
        } else if (existing.name.startsWith('Client ') && realName && !realName.startsWith('Client ')) {
          existing.name = realName;
          if (!existing.legal_form || existing.legal_form === 'EU') {
            existing.legal_form = inferLegalForm(realName);
          }
          dirty = true;
        }
      }
    } catch (err: any) {
      console.warn('[ClientOverview] dbService discovery failed:', err?.message || err);
    }

    if (dirty) {
      saveLocalStore(store);
    }
    return store;
  },

  async persistRecord(rec: ClientDossierRecord): Promise<void> {
    rec.updated_at = new Date().toISOString();
    const store = loadLocalStore();
    store[rec.client_id] = rec;
    saveLocalStore(store);

    try {
      await Promise.race([
        pool.query(
          `INSERT INTO client_dossiers (client_id, client_number, name, status, payload, updated_at)
           VALUES ($1, $2, $3, $4, $5::jsonb, CURRENT_TIMESTAMP)
           ON CONFLICT (client_id) DO UPDATE SET
             client_number = EXCLUDED.client_number,
             name = EXCLUDED.name,
             status = EXCLUDED.status,
             payload = EXCLUDED.payload,
             updated_at = CURRENT_TIMESTAMP`,
          [rec.client_id, rec.client_number, rec.name, rec.status, JSON.stringify(rec)]
        ),
        new Promise((_, reject) => setTimeout(() => reject(new Error('DB write timeout')), 2500)),
      ]);
    } catch {
      // local store already persisted
    }
  },

  async enrichWithLiveInvoices(rec: ClientDossierRecord): Promise<ClientDossierRecord> {
    try {
      const res: any = await Promise.race([
        pool.query(
          `SELECT id, client_id, invoice_number, title, service_description, amount, currency,
                  to_char(invoice_date, 'YYYY-MM-DD') AS invoice_date,
                  to_char(due_date, 'YYYY-MM-DD') AS due_date,
                  is_paid, dunning_stage
           FROM fintax_invoices
           WHERE client_id = $1
             AND COALESCE(record_status, 'SENT') NOT IN ('DRAFT', 'CREDITED', 'CANCELLED', 'OFFSET')`,
          [rec.client_id]
        ),
        new Promise<null>((r) => setTimeout(() => r(null), 1000)),
      ]);
      if (res?.rows && res.rows.length > 0) {
        let openCount = 0;
        let overdueCount = 0;
        let reminderCount = 0;
        let stillToPay = 0;
        const now = new Date();
        for (const row of res.rows) {
          const view = fintaxInvoiceService.computeStatus(
            {
              id: row.id,
              client_id: row.client_id,
              invoice_number: row.invoice_number,
              title: row.title,
              amount: Number(row.amount || 0),
              currency: row.currency || 'EUR',
              invoice_date: row.invoice_date,
              due_date: row.due_date,
              is_paid: Boolean(row.is_paid),
              dunning_stage: row.dunning_stage,
            },
            now
          );
          if (view.status !== 'PAID') {
            stillToPay += view.amount;
            if (view.status === 'OPEN') openCount++;
            else if (view.status === 'OVERDUE') overdueCount++;
            else if (view.status === 'REMINDER') reminderCount++;
          }
        }
        const overdue = overdueCount + reminderCount;
        const unpaid = openCount + overdue;
        return {
          ...rec,
          overdue_invoices_count: overdue,
          unpaid_invoices_count: unpaid,
          open_invoices_amount: Math.round(stillToPay * 100) / 100,
          worst_invoice_stage:
            reminderCount > 0
              ? `Dunning ${reminderCount}`
              : overdueCount > 0
                ? 'Overdue'
                : unpaid > 0
                  ? 'Open'
                  : 'Paid',
        };
      }
    } catch {
      // keep seeded/cached invoice metrics
    }
    return rec;
  },

  async getOverview(filters: {
    search?: string;
    filter?: 'all' | 'complete' | 'in_progress' | 'open';
    sortBy?: 'client_number' | 'name' | 'progress';
    sortDir?: 'asc' | 'desc';
    /** only the clients of this admin (tenant); undefined = all */
    tenantId?: string | null;
    /** staff: only these clients (assigned ones); key figures are counted on them too */
    allowClient?: (clientId: string) => boolean;
  } = {}): Promise<ClientOverviewSummaryResponse> {
    const fullStore = await this.loadAllRecords();
    const store: Record<string, ClientDossierRecord> = Object.fromEntries(
      Object.entries(fullStore).filter(([, r]: [string, any]) => {
        const cid = String(r?.client_id || '');
        if (filters.tenantId !== undefined && !tenantService.clientInTenant(filters.tenantId ?? null, cid)) return false;
        if (filters.allowClient && !filters.allowClient(cid)) return false;
        return true;
      })
    );
    const todoStore = await clientTodoService.loadAllTodoRecords();
    const crmStore = await clientCrmService.loadAllCrmRecords();
    const contractQueue = await adminContractsQueueService.loadAllItems();
    const corrQueue = await adminCorrespondenceQueueService.loadAllItems();
    const payrollStore = await adminPayrollService.loadAllRecords();
    const allViews: ClientOverviewRowView[] = [];

    for (const raw of Object.values(store)) {
      const enriched = await this.enrichWithLiveInvoices(raw);
      const todoCounts = clientTodoService.computeCountsFromStore(todoStore, enriched);
      enriched.todos_open_count = todoCounts.open_count;
      enriched.todos_overdue_count = todoCounts.overdue_count;
      enriched.crm_open_count = clientCrmService.computeOpenFollowUpsFromStore(crmStore, enriched);
      if (enriched.app_counts?.contracts) {
        enriched.app_counts.contracts.count = adminContractsQueueService.computeOpenCountForClient(contractQueue, enriched);
      }
      if (enriched.app_counts?.correspondence) {
        enriched.app_counts.correspondence.count = adminCorrespondenceQueueService.computeOpenCountForClient(corrQueue, enriched);
      }
      if (enriched.app_counts?.payroll) {
        const payCounts = adminPayrollService.computeOpenCountForClient(payrollStore, enriched);
        enriched.app_counts.payroll.count = payCounts.total;
        enriched.app_counts.payroll.urgent = payCounts.urgent;
      }
      if (enriched.app_counts) {
        enriched.app_counts.total_open =
          enriched.app_counts.company_details.count +
          enriched.app_counts.contracts.count +
          enriched.app_counts.correspondence.count +
          enriched.app_counts.bookkeeping.count +
          enriched.app_counts.payroll.count;
      }
      allViews.push(computeOverviewView(enriched, dunningThresholdSetting));
    }

    const activeAll = allViews.filter((c) => c.status === 'aktiv');
    const archivedAll = allViews.filter((c) => c.status === 'archiv');

    const keyFigures = {
      active_clients: activeAll.length,
      complete_clients: activeAll.filter((c) => c.progress === 100).length,
      in_progress_clients: activeAll.filter((c) => c.progress > 0 && c.progress < 100).length,
      open_clients: activeAll.filter((c) => c.progress === 0).length,
      todos_overdue_total: activeAll.reduce((sum, c) => sum + (c.todos_overdue_count || 0), 0),
    };

    const q = (filters.search || '').trim().toLowerCase();
    const f = filters.filter || 'all';

    let filtered = activeAll.filter((c) => {
      if (f === 'complete' && c.progress !== 100) return false;
      if (f === 'in_progress' && !(c.progress > 0 && c.progress < 100)) return false;
      if (f === 'open' && c.progress !== 0) return false;
      if (q) {
        const hay = `${c.name} ${c.client_number} ${c.tax_number} ${c.tax_office} ${c.street} ${c.zip_city}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sortBy = filters.sortBy || 'client_number';
    const dir = filters.sortDir === 'desc' ? -1 : 1;
    filtered = filtered.sort((a, b) => {
      if (sortBy === 'progress') return (a.progress - b.progress) * dir;
      if (sortBy === 'name') return a.name.localeCompare(b.name) * dir;
      return a.client_number.localeCompare(b.client_number, undefined, { numeric: true }) * dir;
    });

    return {
      ok: true,
      dunning_threshold: dunningThresholdSetting,
      key_figures: keyFigures,
      clients: filtered,
      archived_clients: archivedAll.sort((a, b) =>
        a.client_number.localeCompare(b.client_number, undefined, { numeric: true })
      ),
    };
  },

  async getClientDossier(clientIdOrNumber: string): Promise<ClientOverviewRowView | null> {
    const store = await this.loadAllRecords();
    let found = store[clientIdOrNumber];
    if (!found) {
      const clean = clientIdOrNumber.replace(/^KdNr\s*/i, '').trim().toLowerCase();
      found = Object.values(store).find(
        (c) =>
          c.client_id.toLowerCase() === clean ||
          c.client_number.toLowerCase() === clean
      ) as ClientDossierRecord;
    }
    if (!found) return null;
    const todoStore = await clientTodoService.loadAllTodoRecords();
    const crmStore = await clientCrmService.loadAllCrmRecords();
    const contractQueue = await adminContractsQueueService.loadAllItems();
    const corrQueue = await adminCorrespondenceQueueService.loadAllItems();
    const payrollStore = await adminPayrollService.loadAllRecords();
    const enriched = await this.enrichWithLiveInvoices(found);
    const todoCounts = clientTodoService.computeCountsFromStore(todoStore, enriched);
    enriched.todos_open_count = todoCounts.open_count;
    enriched.todos_overdue_count = todoCounts.overdue_count;
    enriched.crm_open_count = clientCrmService.computeOpenFollowUpsFromStore(crmStore, enriched);
    if (enriched.app_counts?.contracts) {
      enriched.app_counts.contracts.count = adminContractsQueueService.computeOpenCountForClient(contractQueue, enriched);
    }
    if (enriched.app_counts?.correspondence) {
      enriched.app_counts.correspondence.count = adminCorrespondenceQueueService.computeOpenCountForClient(corrQueue, enriched);
    }
    if (enriched.app_counts?.payroll) {
      const payCounts = adminPayrollService.computeOpenCountForClient(payrollStore, enriched);
      enriched.app_counts.payroll.count = payCounts.total;
      enriched.app_counts.payroll.urgent = payCounts.urgent;
    }
    if (enriched.app_counts) {
      enriched.app_counts.total_open =
        enriched.app_counts.company_details.count +
        enriched.app_counts.contracts.count +
        enriched.app_counts.correspondence.count +
        enriched.app_counts.bookkeeping.count +
        enriched.app_counts.payroll.count;
    }
    return computeOverviewView(enriched, dunningThresholdSetting);
  },

  /**
   * Implements exact two-way linking rules from IT Notes:
   * - Ticking document X sets task "obtain_X" = done with source 'client' (and tax_number -> tax_registration = done).
   * - Ticking task "obtain_X" sets document X = present with source 'internal'.
   * - Unticking reverses only what the same source set.
   */
  async updateClientDossier(
    clientId: string,
    payload: {
      toggle_doc?: { key: DocKey; present: boolean; source?: 'client' | 'manual'; file_source?: FileUploadSource; filename?: string };
      update_doc_value?: { key: DocKey; value: string };
      toggle_task?: { key: InternalTaskKey; done: boolean };
      comment?: string;
      contact?: { street?: string; zip_city?: string; email?: string; phone?: string };
      tax_info?: { tax_office?: string; tax_number?: string };
      info?: { name?: string; founded_date?: string; team_member?: string; legal_form?: string; industry?: string };
    }
  ): Promise<{ ok: boolean; error?: string; client?: ClientOverviewRowView }> {
    const store = await this.loadAllRecords();
    const rec = store[clientId];
    if (!rec) return { ok: false, error: 'Client not found' };

    // "Edit client": validate name + login email before anything is changed.
    let newName: string | null = null;
    if (payload.info?.name !== undefined) {
      newName = String(payload.info.name || '').trim();
      if (!newName) return { ok: false, error: 'Client name is required.' };
    }
    let newLoginEmail: string | null = null;
    if (payload.contact?.email !== undefined) {
      const em = String(payload.contact.email || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) {
        return { ok: false, error: 'A valid email is required (client login).' };
      }
      payload.contact.email = em;
      const cur = await pool.query('SELECT email FROM users WHERE id = $1 LIMIT 1', [clientId]);
      const curEmail = String(cur.rows[0]?.email || '').trim().toLowerCase();
      if (cur.rows.length && em !== curEmail) {
        const dup = await pool.query('SELECT 1 FROM users WHERE LOWER(email) = $1 AND id <> $2 LIMIT 1', [em, clientId]);
        if (dup.rows.length) return { ok: false, error: 'This email is already used by another login.' };
        newLoginEmail = em;
      }
    }

    // 1. Document Toggle + Two-Way Linking
    if (payload.toggle_doc) {
      const { key, present, source = 'client', file_source, filename } = payload.toggle_doc;
      const doc = rec.documents[key];
      if (doc) {
        if (present) {
          doc.present = true;
          doc.origin = source;
          if (file_source) doc.file_source = file_source;
          if (filename) doc.filename = filename;

          const linkedTaskKey = LINKED_DOC_TO_TASK[key];
          if (linkedTaskKey && rec.internal_tasks[linkedTaskKey]) {
            rec.internal_tasks[linkedTaskKey].done = true;
            rec.internal_tasks[linkedTaskKey].origin = 'client';
          }
          if (key === 'tax_number' && rec.internal_tasks.tax_registration) {
            rec.internal_tasks.tax_registration.done = true;
            rec.internal_tasks.tax_registration.origin = 'client';
          }
        } else {
          // Unticking document: if it was set via internal task, do not break internal task unless reversed from task,
          // or reverse only what 'client'/'manual' set
          if (doc.origin === 'internal') {
            return {
              ok: false,
              error: 'This document was marked via internal task ("obtained internally"). Untick the internal task to reverse it.',
            };
          }
          const prevOrigin = doc.origin;
          doc.present = false;
          doc.origin = null;

          if (prevOrigin === 'client' || prevOrigin === 'manual' || !prevOrigin) {
            const linkedTaskKey = LINKED_DOC_TO_TASK[key];
            if (linkedTaskKey && rec.internal_tasks[linkedTaskKey]?.origin === 'client') {
              rec.internal_tasks[linkedTaskKey].done = false;
              rec.internal_tasks[linkedTaskKey].origin = null;
            }
            if (key === 'tax_number' && rec.internal_tasks.tax_registration?.origin === 'client') {
              rec.internal_tasks.tax_registration.done = false;
              rec.internal_tasks.tax_registration.origin = null;
            }
          }
        }
      }
    }

    // 2. Document Value Update (e.g. HRB, StNr, IBAN, BG-Nr.)
    if (payload.update_doc_value) {
      const { key, value } = payload.update_doc_value;
      if (rec.documents[key]) {
        rec.documents[key].value = value;
        if (key === 'tax_number') {
          rec.tax_number = value;
        }
      }
    }

    // 3. Internal Task Toggle + Two-Way Linking
    if (payload.toggle_task) {
      const { key, done } = payload.toggle_task;
      const task = rec.internal_tasks[key];
      if (task) {
        if (!done && task.origin === 'client') {
          return {
            ok: false,
            error: 'Locked as "from client" because the client delivered the linked document.',
          };
        }
        if (done) {
          task.done = true;
          task.origin = 'internal';
          const linkedDocKey = LINKED_TASK_TO_DOC[key];
          if (linkedDocKey && rec.documents[linkedDocKey]) {
            if (!rec.documents[linkedDocKey].present) {
              rec.documents[linkedDocKey].present = true;
              rec.documents[linkedDocKey].origin = 'internal';
            }
          }
        } else {
          const prevOrigin = task.origin;
          task.done = false;
          task.origin = null;
          if (prevOrigin === 'internal') {
            const linkedDocKey = LINKED_TASK_TO_DOC[key];
            if (linkedDocKey && rec.documents[linkedDocKey]?.origin === 'internal') {
              rec.documents[linkedDocKey].present = false;
              rec.documents[linkedDocKey].origin = null;
            }
          }
        }
      }
    }

    // 4. Comment & Metadata Updates
    if (payload.comment !== undefined) rec.comment = String(payload.comment);
    if (payload.contact) {
      if (payload.contact.street !== undefined) rec.street = payload.contact.street;
      if (payload.contact.zip_city !== undefined) rec.zip_city = payload.contact.zip_city;
      if (payload.contact.email !== undefined) rec.email = payload.contact.email;
      if (payload.contact.phone !== undefined) rec.phone = payload.contact.phone;
    }
    if (payload.tax_info) {
      if (payload.tax_info.tax_office !== undefined) rec.tax_office = payload.tax_info.tax_office;
      if (payload.tax_info.tax_number !== undefined) {
        rec.tax_number = payload.tax_info.tax_number;
        rec.documents.tax_number.value = payload.tax_info.tax_number;
      }
    }
    if (payload.info) {
      if (newName) rec.name = newName;
      if (payload.info.founded_date !== undefined) rec.founded_date = payload.info.founded_date;
      if (payload.info.team_member !== undefined) rec.team_member = payload.info.team_member;
      if (payload.info.legal_form !== undefined) rec.legal_form = payload.info.legal_form;
      if (payload.info.industry !== undefined) rec.industry = payload.info.industry;
    }

    await this.persistRecord(rec);
    // Keep the client's login (users table) in step with the edited name / email.
    if (newName || newLoginEmail) {
      try {
        if (newName) await pool.query(`UPDATE users SET name = $1 WHERE id = $2 AND role = 'CLIENT'`, [newName, clientId]);
        if (newLoginEmail) await pool.query(`UPDATE users SET email = $1 WHERE id = $2 AND role = 'CLIENT'`, [newLoginEmail, clientId]);
      } catch (err: any) {
        console.warn('[ClientOverview] login update failed:', err?.message || err);
        return { ok: false, error: 'Saved in the dossier, but the login could not be updated: ' + (err?.message || 'error') };
      }
    }
    const enriched = await this.enrichWithLiveInvoices(rec);
    return { ok: true, client: computeOverviewView(enriched, dunningThresholdSetting) };
  },

  /**
   * "+ New client": Name & Client No. required; creates dossier + Vault/Drive folder tree from template.
   */
  async createNewClient(input: {
    name: string;
    client_number: string;
    legal_form?: string;
    industry?: string;
    street?: string;
    zip_city?: string;
    email?: string;
    tax_office?: string;
    team_member?: string;
    password?: string;
  }, ctx: { adminId?: string; ip?: string } = {}): Promise<{ ok: boolean; error?: string; client?: ClientOverviewRowView }> {
    const name = String(input.name || '').trim();
    const clientNo = String(input.client_number || '').replace(/^KdNr\s*/i, '').trim();
    const email = String(input.email || '').trim().toLowerCase();
    const password = String(input.password || '');
    if (!name || !clientNo) {
      return { ok: false, error: 'Client name and client number are required.' };
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return { ok: false, error: 'A valid email is required (client login).' };
    }
    if (password.trim().length < 8) {
      return { ok: false, error: 'Password must have at least 8 characters.' };
    }

    const store = await this.loadAllRecords();
    const duplicate = Object.values(store).find(
      (c) => c.client_number.toLowerCase() === clientNo.toLowerCase()
    );
    if (duplicate) {
      return { ok: false, error: `Client number ${clientNo} already exists.` };
    }
    const emailTaken = await pool.query('SELECT 1 FROM users WHERE LOWER(email) = $1 LIMIT 1', [email]);
    if (emailTaken.rows.length > 0) {
      return { ok: false, error: `Email ${email} is already used by another account.` };
    }

    // Login account first: the client logs in with this email + password, and the
    // dossier uses the same id so app uploads and the admin overview belong together.
    // Also creates the Google Drive folder tree (only "+ New client" does that).
    const user = await adminService.createUser(
      email,
      name,
      'CLIENT',
      password,
      ctx.adminId || 'user_admin_1',
      ctx.ip || '127.0.0.1',
      clientNo,
      { createDriveFolder: true, createdVia: 'NEW_CLIENT' }
    );
    const clientId = user.id;
    let folderPath = '';
    try {
      folderPath = clientFolderService.ensureClientFolderTree(
        clientId,
        new Date().getFullYear(),
        new Date().getMonth() + 1,
        name,
        clientNo
      );
    } catch (err) {
      console.warn('[ClientOverviewService] Folder creation warning:', err);
    }

    const now = new Date().toISOString();
    const newRec: ClientDossierRecord = {
      client_id: clientId,
      client_number: clientNo,
      name,
      status: 'aktiv',
      legal_form: input.legal_form || 'GmbH',
      industry: input.industry || 'General',
      street: input.street || '',
      zip_city: input.zip_city || '',
      email,
      phone: '',
      tax_office: input.tax_office || '',
      tax_number: '',
      founded_date: new Date().toLocaleDateString('de-DE'),
      team_member: input.team_member || 'M. Niazi',
      comment: '',
      documents: makeEmptyDocuments(),
      internal_tasks: makeEmptyTasks(),
      overdue_invoices_count: 0,
      unpaid_invoices_count: 0,
      open_invoices_amount: 0,
      worst_invoice_stage: 'Paid',
      todos_open_count: 0,
      todos_overdue_count: 0,
      crm_open_count: 0,
      app_counts: {
        company_details: { count: 0, urgent: false },
        contracts: { count: 0, urgent: false },
        correspondence: { count: 0, urgent: false },
        bookkeeping: { count: 0, urgent: false },
        payroll: { count: 0, urgent: false },
        total_open: 0,
      },
      drive_folder_path: folderPath,
      created_at: now,
      updated_at: now,
    };

    await this.persistRecord(newRec);
    return { ok: true, client: computeOverviewView(newRec, dunningThresholdSetting) };
  },

  /**
   * Deletes a client completely: login account, dossier, all database rows with this client_id,
   * the server vault folder, the local Google Drive folder and the folder in Google Drive itself
   * (rclone purge on GDRIVE_RCLONE_CLIENTS_REMOTE, e.g. "fintax_drive:_INBOX/01_Clients").
   * The admin must type the client number to confirm. Before deleting, a backup (database rows +
   * vault folder) is written on the server to CLIENT_DELETE_BACKUP_DIR (default <storage>/_deleted_clients).
   */
  async deleteClientCompletely(
    clientId: string,
    confirmClientNumber: string,
    ctx: { adminId?: string; ip?: string } = {}
  ): Promise<{ ok: boolean; error?: string; deleted?: Record<string, unknown> }> {
    const store = await this.loadAllRecords();
    const rec = store[clientId];
    const userRes = await pool.query('SELECT id, role, email, name, client_number FROM users WHERE id = $1', [clientId]);
    const user = userRes.rows[0];
    if (!rec && !user) return { ok: false, error: 'Client not found.' };
    if (user && String(user.role).toUpperCase() !== 'CLIENT') {
      return { ok: false, error: 'Only client accounts can be deleted here.' };
    }
    const clientNo = String(rec?.client_number || user?.client_number || '').replace(/^KdNr\s*/i, '').trim();
    const clientName = String(rec?.name || user?.name || '').trim();
    if (!clientNo || String(confirmClientNumber || '').trim() !== clientNo) {
      return { ok: false, error: 'Confirmation failed: please type the exact client number.' };
    }

    // Folder names this client can have (registered name + "<no>_<name>")
    const folderNames = new Set<string>();
    const mapped = clientFolderService.resolveClientFolderName(clientId);
    if (mapped && mapped !== clientFolderService.sanitizeFolderName(clientId)) folderNames.add(mapped);
    if (clientName) folderNames.add(googleDriveService.formatClientNameWithNumber(clientName, clientNo));
    const safeNames = Array.from(folderNames).filter(
      (n) => n && n !== '.' && n !== '..' && !/[\\/]/.test(n) && n.startsWith(`${clientNo}_`)
    );

    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const tag = `${stamp}_${clientNo}`;
    const deleted: Record<string, unknown> = { client_id: clientId, client_number: clientNo, name: clientName };

    // 1) Backup on the server (database rows + vault folder)
    const backupDir = path.resolve(process.env.CLIENT_DELETE_BACKUP_DIR || path.join(getStorageDir(), '_deleted_clients'));
    fs.mkdirSync(backupDir, { recursive: true });
    const tablesRes = await pool.query(
      `SELECT DISTINCT table_name FROM information_schema.columns
       WHERE table_schema = 'public' AND column_name = 'client_id'`
    );
    const tables: string[] = tablesRes.rows.map((r: any) => String(r.table_name)).filter((t: string) => /^[a-z0-9_]+$/.test(t));
    const dump: Record<string, unknown[]> = {};
    for (const t of tables) {
      const r = await pool.query(`SELECT * FROM "${t}" WHERE client_id = $1`, [clientId]);
      if (r.rows.length > 0) dump[t] = r.rows;
    }
    if (user) dump.users = [user];
    const docs = dbService.getAll().filter((d: any) => d.client_id === clientId);
    dump.documents_json = docs;
    dump.dossier = rec ? [rec] : [];
    fs.writeFileSync(path.join(backupDir, `${tag}_data.json`), JSON.stringify(dump, null, 2), 'utf-8');

    const vaultBase = clientFolderService.getBaseStorageDir();
    // back up the vault folder AND the server's Google Drive copy (it can hold older files)
    const backupRoots = [vaultBase, ...googleDriveService.getAllClientsRoots()];
    const vaultFolders: { dir: string; label: string }[] = [];
    backupRoots.forEach((root, i) => {
      for (const n of safeNames) {
        const dir = path.join(root, n);
        if (fs.existsSync(dir)) vaultFolders.push({ dir, label: i === 0 ? n : `${n}_drive${i}` });
      }
    });
    for (const { dir, label } of vaultFolders) {
      await new Promise<void>((resolve) => {
        execFile('tar', ['-czf', path.join(backupDir, `${tag}_${label}.tar.gz`), '-C', path.dirname(dir), path.basename(dir)], (err) => {
          if (err) console.warn('[Client Delete] vault backup warning:', err.message);
          resolve();
        });
      });
    }
    deleted.backup_dir = backupDir;

    // 2) Database rows (every table with a client_id column), staff assignments, login account
    let rowCount = 0;
    for (const t of tables) {
      const r = await pool.query(`DELETE FROM "${t}" WHERE client_id = $1`, [clientId]);
      rowCount += r.rowCount || 0;
    }
    await pool.query('DELETE FROM staff_assignments WHERE client_user_id = $1', [clientId]).catch(() => undefined);
    for (const d of docs) dbService.delete((d as any).id);
    if (user) await adminService.deleteUser(clientId, ctx.adminId || 'user_admin_1', ctx.ip || '127.0.0.1');
    deleted.db_rows = rowCount;
    deleted.documents = docs.length;

    // 3) Dossier (local cache)
    const local = loadLocalStore();
    if (local[clientId]) {
      delete local[clientId];
      saveLocalStore(local);
    }

    // 4) Folders: server vault + local Google Drive sync folder(s)
    const removed: string[] = [];
    const roots = [vaultBase, ...googleDriveService.getAllClientsRoots()];
    for (const root of roots) {
      for (const n of safeNames) {
        const dir = path.resolve(root, n);
        if (path.dirname(dir) !== path.resolve(root) || !fs.existsSync(dir)) continue;
        fs.rmSync(dir, { recursive: true, force: true });
        removed.push(dir);
      }
    }
    deleted.folders = removed;

    // 5) Google Drive itself (rclone copy never deletes, so purge the folder there)
    const remote = String(process.env.GDRIVE_RCLONE_CLIENTS_REMOTE || '').trim().replace(/\/+$/, '');
    const driveResults: string[] = [];
    if (remote) {
      const rclone = String(process.env.RCLONE_BIN || 'rclone');
      for (const n of safeNames) {
        const target = `${remote}/${n}`;
        const res = await new Promise<string>((resolve) => {
          execFile(rclone, ['purge', target], { timeout: 120000 }, (err, _out, stderr) => {
            if (!err) return resolve(`deleted ${target}`);
            if (/not found|doesn't exist|directory not found/i.test(String(stderr))) return resolve(`not on Drive: ${target}`);
            resolve(`ERROR ${target}: ${String(stderr || err.message).trim().split('\n').pop()}`);
          });
        });
        driveResults.push(res);
      }
    } else {
      driveResults.push('GDRIVE_RCLONE_CLIENTS_REMOTE not set – folder NOT deleted in Google Drive');
    }
    deleted.google_drive = driveResults;

    await adminService.recordAudit(ctx.adminId || 'user_admin_1', 'CLIENT_DELETED', 'CLIENTS', ctx.ip || '127.0.0.1', deleted);
    console.log('[Client Delete]', JSON.stringify(deleted));
    return { ok: true, deleted };
  },

  /**
   * Archive / Reactivate (move_to_archiv / move_to_aktiv): also moves local Vault folder to/from _Archiv.
   */
  async setClientArchiveStatus(
    clientId: string,
    archive: boolean
  ): Promise<{ ok: boolean; error?: string; client?: ClientOverviewRowView }> {
    const store = await this.loadAllRecords();
    const rec = store[clientId];
    if (!rec) return { ok: false, error: 'Client not found' };

    rec.status = archive ? 'archiv' : 'aktiv';

    // Move client folder between 01_Clients/<Folder> and 01_Clients/_Archiv/<Folder>
    try {
      const baseClientsDir = clientFolderService.getBaseStorageDir();
      const archiveDir = path.join(baseClientsDir, '_Archiv');
      if (!fs.existsSync(archiveDir)) fs.mkdirSync(archiveDir, { recursive: true });

      const folderName = clientFolderService.sanitizeFolderName(`${rec.client_number}_${rec.name}`);
      const activePath = path.join(baseClientsDir, folderName);
      const archivedPath = path.join(archiveDir, folderName);

      if (archive && fs.existsSync(activePath) && !fs.existsSync(archivedPath)) {
        fs.renameSync(activePath, archivedPath);
        rec.drive_folder_path = archivedPath;
      } else if (!archive && fs.existsSync(archivedPath) && !fs.existsSync(activePath)) {
        fs.renameSync(archivedPath, activePath);
        rec.drive_folder_path = activePath;
      }
    } catch (err) {
      console.warn('[ClientOverviewService] Archive folder move warning:', err);
    }

    await this.persistRecord(rec);
    const enriched = await this.enrichWithLiveInvoices(rec);
    return { ok: true, client: computeOverviewView(enriched, dunningThresholdSetting) };
  },

  /**
   * Ensures a dossier record exists for any real client_id (looking up users table if needed).
   */
  async ensureDossierForClient(
    clientId: string,
    hints?: { clientName?: string; clientNumber?: string; email?: string; legalForm?: string }
  ): Promise<ClientDossierRecord> {
    const store = await this.loadAllRecords();
    const cleanHintNo = (hints?.clientNumber || '').replace(/^KdNr\s*/i, '').trim().toLowerCase();
    const existing =
      store[clientId] ||
      Object.values(store).find(
        (r) =>
          r.client_id.toLowerCase() === clientId.toLowerCase() ||
          (cleanHintNo !== '' && r.client_number.toLowerCase() === cleanHintNo)
      );
    if (existing) return existing;

    let name = hints?.clientName || `Client ${clientId}`;
    let clientNumber = (hints?.clientNumber || '').replace(/^KdNr\s*/i, '').trim() || clientId.slice(-4).toUpperCase();
    let email = hints?.email || '';
    try {
      const uRes: any = await Promise.race([
        pool.query(`SELECT name, email, client_number FROM users WHERE id = $1 OR client_number = $1 LIMIT 1`, [clientId]),
        new Promise((_, reject) => setTimeout(() => reject(new Error('User lookup timeout')), 1500)),
      ]);
      if (uRes?.rows?.[0]) {
        name = String(uRes.rows[0].name || name);
        email = String(uRes.rows[0].email || email);
        if (uRes.rows[0].client_number) {
          clientNumber = String(uRes.rows[0].client_number).replace(/^KdNr\s*/i, '').trim();
        }
      }
    } catch {}

    // Re-check by resolved clientNumber in case a dossier already existed under that number
    const matchByNo = Object.values(store).find(
      (r) => r.client_number.toLowerCase() === clientNumber.toLowerCase()
    );
    if (matchByNo) return matchByNo;

    let folderPath = '';
    try {
      folderPath = clientFolderService.ensureClientFolderTree(
        clientId,
        new Date().getFullYear(),
        new Date().getMonth() + 1,
        name,
        clientNumber
      );
    } catch {}

    const now = new Date().toISOString();
    const newRec: ClientDossierRecord = {
      client_id: clientId,
      client_number: clientNumber,
      name,
      status: 'aktiv',
      legal_form: hints?.legalForm?.includes('UG')
        ? 'UG'
        : hints?.legalForm?.includes('GmbH') || /\bGmbH\b/i.test(name)
          ? 'GmbH'
          : 'EU',
      industry: 'General',
      street: '',
      zip_city: '',
      email,
      phone: '',
      tax_office: '',
      tax_number: '',
      founded_date: new Date().toLocaleDateString('de-DE'),
      team_member: 'M. Niazi',
      comment: '',
      documents: makeEmptyDocuments(),
      internal_tasks: makeEmptyTasks(),
      overdue_invoices_count: 0,
      unpaid_invoices_count: 0,
      open_invoices_amount: 0,
      worst_invoice_stage: 'Paid',
      todos_open_count: 0,
      todos_overdue_count: 0,
      crm_open_count: 0,
      app_counts: {
        company_details: { count: 0, urgent: false },
        contracts: { count: 0, urgent: false },
        correspondence: { count: 0, urgent: false },
        bookkeeping: { count: 0, urgent: false },
        payroll: { count: 0, urgent: false },
        total_open: 0,
      },
      drive_folder_path: folderPath,
      created_at: now,
      updated_at: now,
    };

    await this.persistRecord(newRec);
    return newRec;
  },

  /**
   * Called when a client submits Company Details from Web/Mobile app so Client Overview immediately shows "1" open App item.
   */
  async notifyCompanyDetailsSubmitted(
    clientId: string,
    legalForm?: string
  ): Promise<void> {
    const rec = await this.ensureDossierForClient(clientId, { legalForm });
    if (rec.app_counts?.company_details) {
      rec.app_counts.company_details.count = 1;
      rec.app_counts.total_open =
        1 +
        rec.app_counts.contracts.count +
        rec.app_counts.correspondence.count +
        rec.app_counts.bookkeeping.count +
        rec.app_counts.payroll.count;
    }
    await this.persistRecord(rec);
  },

  /**
   * Syncs the Agenda checkbox from Company Details directly into Internal Tasks -> "Master data in Agenda".
   */
  async syncAgendaFromCompanyDetails(clientId: string, agendaChecked: boolean): Promise<void> {
    const rec = await this.ensureDossierForClient(clientId);
    if (rec.internal_tasks?.agenda) {
      rec.internal_tasks.agenda = {
        key: 'agenda',
        done: Boolean(agendaChecked),
        origin: agendaChecked ? 'internal' : null,
      };
    }
    await this.persistRecord(rec);
  },

  /**
   * Auto-sync called when Admin marks "Company details" item as Done:
   * Marks submitted documents as "present - from client" (origin: 'client', file_source: 'from_app'),
   * marks "Master data in Agenda" = Done when agendaChecked is true, and triggers linked internal tasks!
   */
  async syncFromCompanyMasterDataDone(
    clientId: string,
    checklistItems: Record<string, any>,
    opts?: { agendaChecked?: boolean; legalForm?: string }
  ): Promise<void> {
    const rec = await this.ensureDossierForClient(clientId, { legalForm: opts?.legalForm });

    const keyMap: Record<string, DocKey> = {
      id_copy: 'id_copy',
      commercial_register: 'register_extract',
      trade_registration: 'trade_registration',
      shareholder_tax_ids: 'tax_id',
      tax_number: 'tax_number',
      bank_account: 'iban',
      bg_insurance: 'bg',
      employer_number: 'company_number',
    };

    for (const [masterKey, item] of Object.entries(checklistItems || {})) {
      if (!item?.completed) continue;
      const docKey = keyMap[masterKey];
      if (!docKey || !rec.documents[docKey]) continue;

      const doc = rec.documents[docKey];
      doc.present = true;
      doc.origin = 'client';
      doc.file_source = item.filename ? 'from_app' : 'none';
      if (item.filename) doc.filename = String(item.filename);
      if (item.document_id) doc.document_id = String(item.document_id);

      const vals = item.values || {};
      if (docKey === 'iban' && vals.iban) doc.value = String(vals.iban);
      if (docKey === 'tax_number' && vals.tax_number) {
        doc.value = String(vals.tax_number);
        rec.tax_number = String(vals.tax_number);
      }
      if (docKey === 'tax_id' && vals.tax_id) doc.value = String(vals.tax_id);
      if (docKey === 'bg' && vals.bg_number) doc.value = String(vals.bg_number);
      if (docKey === 'company_number' && vals.employer_number) doc.value = String(vals.employer_number);

      // Trigger two-way linking rules
      const linkedTaskKey = LINKED_DOC_TO_TASK[docKey];
      if (linkedTaskKey && rec.internal_tasks[linkedTaskKey]) {
        rec.internal_tasks[linkedTaskKey].done = true;
        rec.internal_tasks[linkedTaskKey].origin = 'client';
      }
      if (docKey === 'tax_number' && rec.internal_tasks.tax_registration) {
        rec.internal_tasks.tax_registration.done = true;
        rec.internal_tasks.tax_registration.origin = 'client';
      }
    }

    // Sync "Master data in Agenda" (Agenda column = ✓) when Admin confirmed Agenda setup
    if (opts?.agendaChecked !== false && rec.internal_tasks?.agenda) {
      rec.internal_tasks.agenda = {
        key: 'agenda',
        done: true,
        origin: 'internal',
      };
    }

    if (rec.app_counts?.company_details) {
      rec.app_counts.company_details.count = 0;
      rec.app_counts.total_open =
        rec.app_counts.contracts.count +
        rec.app_counts.correspondence.count +
        rec.app_counts.bookkeeping.count +
        rec.app_counts.payroll.count;
    }

    await this.persistRecord(rec);
  },

  /**
   * Direct Staff File Upload on Single Client Page ("Scan" or "by office"):
   * Stores the file into 01_Clients/<KdNr_Name>/00_Stammdaten/, registers in dbService for preview,
   * sets file_source ('scan' | 'by_office'), populates OCR-extracted value if available, and runs linking rules.
   */
  async attachStaffDocument(
    clientIdOrNumber: string,
    opts: {
      docKey: DocKey;
      fileSource: 'scan' | 'by_office';
      tempFilePath: string;
      originalFilename: string;
      mimeType: string;
      sizeBytes: number;
      extractedValues?: Record<string, string>;
    }
  ): Promise<{ ok: boolean; error?: string; client?: ClientOverviewRowView }> {
    const store = await this.loadAllRecords();
    let rec = store[clientIdOrNumber];
    if (!rec) {
      const clean = clientIdOrNumber.replace(/^KdNr\s*/i, '').trim().toLowerCase();
      rec = Object.values(store).find(
        (c) =>
          c.client_id.toLowerCase() === clean ||
          c.client_number.toLowerCase() === clean
      ) as ClientDossierRecord;
    }
    if (!rec) {
      return { ok: false, error: 'Client not found' };
    }
    if (!ALL_DOC_KEYS.includes(opts.docKey)) {
      return { ok: false, error: `Invalid document key: ${opts.docKey}` };
    }

    // Ensure 00_Stammdaten folder exists inside client's Vault / Google Drive sync folder
    let finalFilePath = opts.tempFilePath;
    let storedFilename = path.basename(opts.tempFilePath);
    try {
      const clientRoot = clientFolderService.ensureClientFolderTree(
        rec.client_id,
        new Date().getFullYear(),
        new Date().getMonth() + 1,
        rec.name,
        rec.client_number
      );
      const stammdatenDir = path.join(clientRoot, '00_Stammdaten');
      if (!fs.existsSync(stammdatenDir)) {
        fs.mkdirSync(stammdatenDir, { recursive: true });
      }
      const safeOrig = opts.originalFilename.replace(/[^a-zA-Z0-9._-]/g, '_');
      storedFilename = `${opts.docKey}_${Date.now()}_${safeOrig}`;
      const targetPath = path.join(stammdatenDir, storedFilename);
      if (fs.existsSync(opts.tempFilePath)) {
        fs.copyFileSync(opts.tempFilePath, targetPath);
        finalFilePath = targetPath;
      }
      rec.drive_folder_path = clientRoot;
    } catch (err) {
      console.warn('[ClientOverviewService] Stammdaten file copy warning:', err);
    }

    const docId = `doc_stamm_${crypto.randomUUID()}`;
    try {
      dbService.create({
        id: docId,
        client_id: rec.client_id,
        category: '00_Stammdaten',
        sub_types: [opts.docKey, opts.fileSource],
        original_filename: opts.originalFilename,
        stored_filename: storedFilename,
        file_path: finalFilePath,
        mime_type: opts.mimeType || 'application/pdf',
        size_bytes: opts.sizeBytes || 0,
        uploaded_at: new Date().toISOString(),
        status: 'APPROVED',
      });
    } catch (dbErr) {
      console.warn('[ClientOverviewService] dbService register warning:', dbErr);
    }

    const doc = rec.documents[opts.docKey];
    const linkedTaskKey = LINKED_DOC_TO_TASK[opts.docKey];
    const isByOfficeLinked = opts.fileSource === 'by_office' && Boolean(linkedTaskKey);

    doc.present = true;
    doc.filename = opts.originalFilename;
    doc.document_id = docId;
    doc.file_source = opts.fileSource;
    doc.origin = isByOfficeLinked ? 'internal' : 'client';

    const vals = opts.extractedValues || {};
    if (opts.docKey === 'iban' && vals.iban && !doc.value) doc.value = vals.iban;
    if (opts.docKey === 'tax_number' && vals.tax_number && !doc.value) {
      doc.value = vals.tax_number;
      rec.tax_number = vals.tax_number;
    }
    if (opts.docKey === 'tax_id' && vals.tax_id && !doc.value) doc.value = vals.tax_id;
    if (opts.docKey === 'bg' && vals.bg_number && !doc.value) doc.value = vals.bg_number;
    if (opts.docKey === 'company_number' && vals.employer_number && !doc.value) doc.value = vals.employer_number;

    // Two-way linking rules
    if (linkedTaskKey && rec.internal_tasks[linkedTaskKey]) {
      rec.internal_tasks[linkedTaskKey].done = true;
      rec.internal_tasks[linkedTaskKey].origin = isByOfficeLinked ? 'internal' : 'client';
    }
    if (opts.docKey === 'tax_number' && rec.internal_tasks.tax_registration) {
      rec.internal_tasks.tax_registration.done = true;
      rec.internal_tasks.tax_registration.origin = isByOfficeLinked ? 'internal' : 'client';
    }

    await this.persistRecord(rec);
    const enriched = await this.enrichWithLiveInvoices(rec);
    return { ok: true, client: computeOverviewView(enriched, dunningThresholdSetting) };
  },
};
