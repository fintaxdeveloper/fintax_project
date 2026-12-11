import fs from 'fs';
import path from 'path';
import { pool } from './pgClient.js';
import { getVaultDir } from './envConfig.js';
import { dbService } from './dbService.js';

export type PayrollItemType =
  | 'immediate_notification'
  | 'new_employee'
  | 'timesheets'
  | 'sick_note'
  | 'pay_change'
  | 'leaving';

export type PayrollItemStatus = 'new' | 'in_progress' | 'query' | 'done';
export type PayrollEmployeeStatus = 'Active' | 'In review' | 'Data missing' | 'Left';

export interface PayrollHistoryEntry {
  at: string;
  text: string;
}

export interface PayrollAdminEmployee {
  id: string;
  pers_no: string;
  name: string;
  job: string;
  employment: string;
  since: string;
  status: PayrollEmployeeStatus;
}

export interface PayrollAdminItem {
  id: string;
  emp_id?: string | null;
  emp_name?: string | null;
  type: PayrollItemType;
  title: string;
  received_at: string;
  deadline_at: string;
  urgent: boolean;
  deadline_label: string;
  status: PayrollItemStatus;
  assignee: string;
  submitted_data: Array<{ label: string; value: string }>;
  documents: Array<{ filename: string; document_id?: string }>;
  calculated_by_app?: Array<{ label: string; value: string }>;
  /** ISO times – labels are recomputed from these */
  received_iso?: string;
  deadline_iso?: string;
  /** Open question from the office to the client (Ask client) */
  query?: { text: string; asked_at: string; asked_by: string } | null;
  /** Client answers from the app */
  client_replies?: Array<{ at: string; text: string; files: Array<{ filename: string; document_id: string }> }>;
  checklist: {
    sent_via_agenda?: boolean;
    activity_code_1_5?: string;
    personnel_no?: string;
    setup_registered?: boolean;
    hours_entered?: boolean;
    eau_retrieved?: boolean;
    processed?: boolean;
  };
  app_status_text: string;
  history: PayrollHistoryEntry[];
}

export interface StoredClientPayrollRecord {
  client_id: string;
  client_number: string;
  client_name: string;
  employees: PayrollAdminEmployee[];
  items: PayrollAdminItem[];
  updated_at: string;
}

export interface PayrollClientSummaryRow {
  client_id: string;
  client_number: string;
  client_name: string;
  immediate_notification: number;
  immediate_urgent: boolean;
  new_employee: number;
  timesheets: number;
  timesheets_urgent: boolean;
  existing_employees: number;
  open_total: number;
  urgent: boolean;
}

let tableInitialized = false;

function getCacheFilePath(): string {
  const dir = getVaultDir();
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, 'admin_payroll_store.json');
}


const SEED_IDS_TO_PURGE = new Set(['750', '751', '752', '753', '756']);
let seedCleanupDone = false;

function cleanupSeedRecords(): void {
  if (seedCleanupDone) return;
  seedCleanupDone = true;
  const p = getCacheFilePath();
  if (!fs.existsSync(p)) return;
  try {
    const parsed = JSON.parse(fs.readFileSync(p, 'utf-8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
    const keys = Object.keys(parsed);
    const seedKeys = keys.filter((k) => SEED_IDS_TO_PURGE.has(k));
    if (seedKeys.length > 0) {
      const backupPath = p.replace(/\.json$/i, `.seed-backup-${Date.now()}.json`);
      fs.copyFileSync(p, backupPath);
      const kept: Record<string, StoredClientPayrollRecord> = {};
      for (const k of keys) {
        if (!SEED_IDS_TO_PURGE.has(k)) {
          kept[k] = parsed[k];
        }
      }
      fs.writeFileSync(p, JSON.stringify(kept, null, 2), 'utf-8');
      console.log(
        `[Seed Cleanup] admin_payroll_store.json: removed ${seedKeys.length} seed records, kept ${Object.keys(kept).length}`
      );
    }
  } catch {}
}

function loadLocalStore(): Record<string, StoredClientPayrollRecord> {
  cleanupSeedRecords();
  const p = getCacheFilePath();
  if (fs.existsSync(p)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(p, 'utf-8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    } catch (err: any) {
      console.warn('[AdminPayroll] DB read failed:', err?.message || err);
    }
  }
  return {};
}

function saveLocalStore(store: Record<string, StoredClientPayrollRecord>): void {
  fs.writeFileSync(getCacheFilePath(), JSON.stringify(store, null, 2), 'utf-8');
}

async function queryWithTimeout<T = any>(sql: string, params: any[] = [], ms = 1800): Promise<T[]> {
  try {
    const res: any = await Promise.race([
      pool.query(sql, params),
      new Promise((_, reject) => setTimeout(() => reject(new Error('DB query timeout')), ms)),
    ]);
    return Array.isArray(res?.rows) ? res.rows : [];
  } catch (err: any) {
    console.warn('[AdminPayroll] DB query failed:', err?.message || err);
    return [];
  }
}

function findExistingRecord(
  store: Record<string, StoredClientPayrollRecord>,
  id: string,
  clientNumber?: string
): StoredClientPayrollRecord | undefined {
  if (store[id]) return store[id];
  if (clientNumber && store[clientNumber]) return store[clientNumber];
  return Object.values(store).find(
    (r) =>
      r.client_id === id ||
      r.client_number === id ||
      (clientNumber && (r.client_id === clientNumber || r.client_number === clientNumber))
  );
}

function mapSubmissionType(raw: string): PayrollItemType {
  switch (String(raw || '').toUpperCase()) {
    case 'IMMEDIATE_NOTIFICATION':
      return 'immediate_notification';
    case 'NEW_HIRE':
      return 'new_employee';
    case 'HOURS_OVERTIME':
      return 'timesheets';
    case 'SICK_NOTE':
      return 'sick_note';
    case 'LEAVING':
      return 'leaving';
    default:
      return 'pay_change';
  }
}

// ---------------- time helpers (office time = Europe/Berlin) ----------------

const berlinParts = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Berlin',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function berlinPartsOf(d: Date): { y: number; m: number; d: number; hh: number; mm: number } {
  const p: Record<string, string> = {};
  for (const x of berlinParts.formatToParts(d)) p[x.type] = x.value;
  return { y: +p.year, m: +p.month, d: +p.day, hh: +p.hour % 24, mm: +p.minute };
}

/** "11/12, 16:21" (office time) */
function stampOf(iso: string | Date | null | undefined): string {
  const d = iso instanceof Date ? iso : new Date(String(iso || ''));
  if (isNaN(d.getTime())) return '–';
  const p = berlinPartsOf(d);
  const z = (n: number) => String(n).padStart(2, '0');
  return `${z(p.d)}/${z(p.m)}, ${z(p.hh)}:${z(p.mm)}`;
}

function berlinLocalToUtc(y: number, m: number, d: number, hh: number, mm: number): Date {
  const asUtc = Date.UTC(y, m - 1, d, hh, mm);
  const off = (ms: number) => {
    const p = berlinPartsOf(new Date(ms));
    return Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm) - Math.floor(ms / 60000) * 60000;
  };
  let utc = asUtc - off(asUtc);
  utc = asUtc - off(utc);
  return new Date(utc);
}

/** Accepts 2026-12-18, 18.12.2026, 18/12/2026, 12/18/2026 (US, when the first number > 12 is impossible) */
function parseDateParts(raw: string): { y: number; m: number; d: number } | null {
  const s = String(raw || '').trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return { y: +m[1], m: +m[2], d: +m[3] };
  m = /^(\d{1,2})[./](\d{1,2})[./](\d{4})/.exec(s);
  if (m) {
    const a = +m[1];
    const b = +m[2];
    if (b > 12 && a <= 12) return { y: +m[3], m: a, d: b }; // US order
    return { y: +m[3], m: b, d: a };
  }
  return null;
}

function parseTime(raw: string): { hh: number; mm: number } {
  const m = /(\d{1,2}):(\d{2})\s*(AM|PM)?/i.exec(String(raw || ''));
  if (!m) return { hh: 9, mm: 0 };
  let hh = +m[1];
  const ap = (m[3] || '').toUpperCase();
  if (ap === 'PM' && hh < 12) hh += 12;
  if (ap === 'AM' && hh === 12) hh = 0;
  return { hh, mm: +m[2] };
}

function fmtDate(raw: any): string {
  const p = parseDateParts(String(raw || ''));
  if (!p) return String(raw || '').trim() || '–';
  const z = (n: number) => String(n).padStart(2, '0');
  return `${z(p.d)}.${z(p.m)}.${p.y}`;
}

const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function periodLabel(period: string): string {
  const m = /^(\d{4})-(\d{1,2})/.exec(String(period || ''));
  return m ? `${MONTHS_EN[+m[2] - 1] || m[2]} ${m[1]}` : String(period || '–');
}

const HOUR = 3600 * 1000;

function computeDeadline(type: PayrollItemType, receivedIso: string, data: any): string {
  const received = new Date(receivedIso);
  const base = isNaN(received.getTime()) ? new Date() : received;
  if (type === 'immediate_notification') {
    const dp = parseDateParts(String(data?.start_date || ''));
    if (dp) {
      const t = parseTime(String(data?.start_time || '09:00'));
      return berlinLocalToUtc(dp.y, dp.m, dp.d, t.hh, t.mm).toISOString();
    }
    return new Date(base.getTime() + 24 * HOUR).toISOString();
  }
  if (type === 'sick_note') return new Date(base.getTime() + 48 * HOUR).toISOString();
  return new Date(base.getTime() + 4 * 24 * HOUR).toISOString();
}

/** Refreshes deadline label + urgency from the stored ISO times (labels change while time passes). */
function refreshTiming(item: PayrollAdminItem): void {
  if (!item.deadline_iso) return;
  item.deadline_at = stampOf(item.deadline_iso);
  if (item.received_iso) item.received_at = stampOf(item.received_iso);
  if (item.status === 'done') {
    item.deadline_label = 'Done';
    item.urgent = false;
    return;
  }
  const left = new Date(item.deadline_iso).getTime() - Date.now();
  if (left <= 0) {
    item.deadline_label = 'Overdue';
    item.urgent = true;
  } else if (left < 48 * HOUR) {
    item.deadline_label = `${Math.max(1, Math.floor(left / HOUR))} h left`;
    item.urgent = left < 24 * HOUR || item.type === 'immediate_notification';
  } else {
    item.deadline_label = `${Math.floor(left / (24 * HOUR))} days left`;
    item.urgent = false;
  }
}

function parseJson(v: any): any {
  if (v && typeof v === 'object') return v;
  try {
    return JSON.parse(String(v || '{}')) || {};
  } catch {
    return {};
  }
}

function val(v: any): string {
  const s = String(v ?? '').trim();
  return s || '–';
}

function maskIban(iban: any): string {
  const s = String(iban || '').replace(/\s+/g, '');
  return s.length > 8 ? `${s.slice(0, 4)} ···· ${s.slice(-4)}` : val(s);
}

function employeeName(e: any): string {
  return `${e?.first_name || ''} ${e?.last_name || ''}`.trim();
}

function buildSubmittedData(type: PayrollItemType, data: any, emp: any | null, subName: string): Array<{ label: string; value: string }> {
  const name = emp ? employeeName(emp) : subName;
  const rows: Array<{ label: string; value: string }> = [];
  const add = (label: string, value: any) => {
    const v = val(value);
    if (v !== '–') rows.push({ label, value: v });
  };
  if (type === 'immediate_notification') {
    add('Name', name);
    const startDate = data.start_date ? fmtDate(data.start_date) : '';
    add('Start', `${startDate} ${data.start_time || ''}`.trim());
    rows.push({
      label: 'SV no.',
      value: data.has_sv_number && data.sv_number ? String(data.sv_number) : 'none – birth data given',
    });
    if (!data.has_sv_number && emp) {
      add('Birth name', emp.birth_name);
      add('Date of birth', fmtDate(emp.birth_date));
      add('Place of birth', emp.birth_place);
      add('Gender', emp.gender);
      add('Nationality', emp.nationality);
      add('Address', [emp.street, emp.house_number, emp.postal_code, emp.city].filter(Boolean).join(' '));
    }
    add('Company no.', data.company_number || emp?.company_number);
    return rows;
  }
  if (type === 'new_employee') {
    const e = emp || data;
    add('Name', name);
    add('Date of birth', e.birth_date ? fmtDate(e.birth_date) : '');
    add('Nationality', e.nationality);
    add('SV no.', e.sv_number);
    add('Tax ID', e.tax_id);
    add('Health insurer', e.health_fund);
    add('Tax / denomination', e.denomination);
    add('Start', e.start_date ? fmtDate(e.start_date) : '');
    add('Fixed term until', e.fixed_term_until ? fmtDate(e.fixed_term_until) : '');
    add('Job', e.job_title || e.position);
    add('Employment', [e.employment_type, e.hours_per_week ? `${e.hours_per_week} h/week` : ''].filter(Boolean).join(', '));
    add('Pay', e.wage_amount ? `€${e.wage_amount}${String(e.pay_type || '').toLowerCase().includes('hour') ? '/h' : ''} (${e.pay_type || 'pay'})` : '');
    add('Vacation days', e.vacation_days);
    add('Current status', e.current_status);
    add('Other job', e.other_job ? `${e.other_job} ${e.other_employer || ''}`.trim() : '');
    add('IBAN', e.iban ? maskIban(e.iban) : '');
    add('Address', [e.street, e.house_number, e.postal_code, e.city].filter(Boolean).join(' '));
    return rows;
  }
  if (type === 'sick_note') {
    add('Employee', name);
    add('Period', data.details || data.summary || data.date);
    add('Sick-note photo', data.filename ? 'yes' : 'no – retrieve eAU');
    return rows;
  }
  if (type === 'pay_change') {
    add('Employee', name);
    add('Valid from', data.date ? fmtDate(data.date) : '');
    add('Employment', data.employment_type);
    add('Hours/week', data.hours_per_week);
    add('Pay type', data.pay_type);
    const hourly = !String(data.pay_type || '').toLowerCase().includes('month');
    add('New pay', data.wage_amount ? `€${data.wage_amount}${hourly ? '/h' : '/month'}` : '');
    const pay = parseFloat(String(data.wage_amount || '').replace(',', '.'));
    const hrs = parseFloat(String(data.hours_per_week || '').replace(',', '.'));
    if (Number.isFinite(pay)) {
      const monthly = hourly ? (Number.isFinite(hrs) ? pay * hrs * 4.33 : NaN) : pay;
      if (Number.isFinite(monthly)) {
        add('Monthly approx.', `€${monthly.toFixed(2)}`);
        add('Range', monthly <= 603 ? 'Mini-job (≤ €603)' : monthly <= 2000 ? 'Transition range (Midijob)' : 'Regular');
      }
    }
    return rows;
  }
  if (type === 'leaving') {
    add('Employee', name);
    add('Leaving date', data.leaving_date ? fmtDate(data.leaving_date) : data.date);
    add('Details', data.details || data.summary);
    return rows;
  }
  Object.entries(data || {})
    .slice(0, 6)
    .forEach(([k, v]) => add(k, typeof v === 'object' ? JSON.stringify(v) : v));
  return rows;
}

const TITLES: Record<PayrollItemType, string> = {
  immediate_notification: 'Immediate notification',
  new_employee: 'New employee',
  timesheets: 'Timesheets',
  sick_note: 'Sick note',
  pay_change: 'Pay/hours change',
  leaving: 'Leaving',
};

const APP_TEXT: Record<PayrollItemType, string> = {
  immediate_notification: 'Immediate notification received.',
  new_employee: 'Employee "In review".',
  timesheets: 'Timesheets sent.',
  sick_note: 'Sick note sent.',
  pay_change: 'Change sent.',
  leaving: 'Leaving reported.',
};

function itemTitle(type: PayrollItemType, name: string, data: any, emp: any | null): string {
  if (type === 'immediate_notification') {
    const st = data.start_date ? `starts ${fmtDate(data.start_date)} ${data.start_time || ''}`.trim() : '';
    return `${name}${st ? ` – ${st}` : ''}`;
  }
  if (type === 'new_employee') {
    const job = emp?.job_title || data.position || '';
    const empType = emp?.employment_type || data.employment_type || '';
    return [name, [job, empType].filter(Boolean).join(', ')].filter(Boolean).join(' – ');
  }
  if (type === 'sick_note') return `${name} – sick ${data.details || data.date || ''}`.trim();
  if (type === 'pay_change') return `${name} – pay/hours change`;
  if (type === 'leaving') return `${name} – leaving ${data.leaving_date ? fmtDate(data.leaving_date) : ''}`.trim();
  return name;
}

function employeeStatusFromDb(e: any): PayrollEmployeeStatus {
  if (String(e.status || '').toUpperCase() === 'LEFT') return 'Left';
  const ob = String(e.onboarding_status || '').toUpperCase();
  if (ob === 'DATA_MISSING') return 'Data missing';
  if (ob === 'IN_REVIEW') return 'In review';
  return 'Active';
}

function persNoOf(e: any): string {
  const code = String(e.employee_code || '').trim();
  // codes generated by the app ("MA-123") are not personnel numbers from Agenda
  if (!code || /^MA-\d+$/i.test(code)) return '–';
  return code;
}

async function syncDynamicPayroll(store: Record<string, StoredClientPayrollRecord>): Promise<void> {
  const [userRows, empRows, subRows, tsRows] = await Promise.all([
    queryWithTimeout<any>(`SELECT id, name, client_number FROM users WHERE role = 'CLIENT' AND is_active = TRUE`),
    queryWithTimeout<any>(`SELECT * FROM payroll_employees ORDER BY created_at DESC`),
    queryWithTimeout<any>(`SELECT * FROM payroll_submissions ORDER BY created_at DESC`),
    queryWithTimeout<any>(`SELECT * FROM payroll_timesheets ORDER BY created_at DESC`),
  ]);

  const clientRoster = new Map<string, { client_id: string; client_number: string; client_name: string }>();
  for (const u of userRows) {
    const cid = String(u.id);
    const cnum = String(u.client_number || cid);
    clientRoster.set(cid, { client_id: cid, client_number: cnum, client_name: String(u.name || `Client ${cnum}`) });
  }

  // onboarding documents uploaded from the app (scan-docs), per client
  let onboardingDocs: any[] = [];
  try {
    onboardingDocs = dbService
      .getAll()
      .filter((d: any) => d?.category === '02_LoBu' && /^Employee Onboarding/i.test(String(d?.staff_notes || '')));
  } catch {
    onboardingDocs = [];
  }

  for (const client of clientRoster.values()) {
    const matchIds = new Set([client.client_id, client.client_number].filter(Boolean));
    const cEmps = empRows.filter((e) => matchIds.has(String(e.client_id)));
    const cSubs = subRows.filter((s) => matchIds.has(String(s.client_id)));
    const cTs = tsRows.filter((t) => matchIds.has(String(t.client_id)));

    const existing = findExistingRecord(store, client.client_id, client.client_number);
    const hasLiveData = cEmps.length > 0 || cSubs.length > 0 || cTs.length > 0;

    if (!hasLiveData) {
      if (!existing) {
        store[client.client_id] = {
          client_id: client.client_id,
          client_number: client.client_number,
          client_name: client.client_name,
          employees: [],
          items: [],
          updated_at: new Date().toISOString(),
        };
      } else {
        existing.client_name = client.client_name;
        existing.client_number = client.client_number;
        existing.employees = [];
        existing.items = (existing.items || []).filter((i) => i.received_iso); // drop old demo items
      }
      continue;
    }

    // Drafts are unfinished forms in the client app – not shown to the office yet
    const visibleEmps = cEmps.filter((e) => String(e.onboarding_status || '').toUpperCase() !== 'DRAFT');
    const empById = new Map<string, any>(cEmps.map((e) => [String(e.id), e]));

    const employees: PayrollAdminEmployee[] = visibleEmps.map((e) => ({
      id: String(e.id),
      pers_no: persNoOf(e),
      name: employeeName(e) || String(e.employee_code || 'Employee'),
      job: val(e.job_title),
      employment: val(e.employment_type),
      since: e.start_date ? fmtDate(e.start_date) : '–',
      status: employeeStatusFromDb(e),
    }));

    const items: PayrollAdminItem[] = [];
    for (const s of cSubs) {
      const pType = mapSubmissionType(s.submission_type);
      const dataObj = parseJson(s.data_json);
      // timesheets come from payroll_timesheets (one item per sheet, see below)
      if (pType === 'timesheets' && dataObj.timesheet_id) continue;

      const empId = String(dataObj.employee_db_id || dataObj.employee_id_db || '');
      const emp = empId ? empById.get(empId) || null : null;
      // an employee that is still a draft has no office item yet
      if (pType === 'new_employee' && emp && String(emp.onboarding_status || '').toUpperCase() === 'DRAFT') continue;

      const itemId = String(s.id);
      const prevItem = existing?.items.find((pi) => pi.id === itemId);
      const receivedIso = new Date(s.created_at || Date.now()).toISOString();
      const name = (emp ? employeeName(emp) : '') || String(s.employee_name || 'Employee');

      let documents: PayrollAdminItem['documents'] = [];
      if (pType === 'new_employee') {
        const t0 = new Date(emp?.created_at || receivedIso).getTime() - 24 * HOUR;
        const t1 = new Date(receivedIso).getTime() + HOUR;
        documents = onboardingDocs
          .filter((d: any) => matchIds.has(String(d.client_id)))
          .filter((d: any) => {
            const t = new Date(d.uploaded_at || 0).getTime();
            return t >= t0 && t <= t1;
          })
          .map((d: any) => ({ filename: String(d.original_filename || 'document'), document_id: String(d.id) }));
      }
      if (dataObj.document_id) documents.push({ filename: String(dataObj.filename || 'document'), document_id: String(dataObj.document_id) });

      const fresh: PayrollAdminItem = {
        id: itemId,
        emp_id: emp ? String(emp.id) : empId || null,
        emp_name: name,
        type: pType,
        title: itemTitle(pType, name, dataObj, emp),
        received_at: stampOf(receivedIso),
        received_iso: receivedIso,
        deadline_at: '',
        deadline_iso: computeDeadline(pType, receivedIso, dataObj),
        urgent: false,
        deadline_label: '',
        status: String(s.status || '').toUpperCase() === 'PROCESSED' ? 'done' : 'new',
        assignee: '',
        submitted_data: buildSubmittedData(pType, dataObj, emp, name),
        documents,
        checklist: {},
        app_status_text: APP_TEXT[pType],
        history: [{ at: stampOf(receivedIso), text: 'Received via app' }],
      };
      // keep what the office did (status, assignee, checklist, query, replies, history)
      const item: PayrollAdminItem = prevItem
        ? {
            ...fresh,
            status: prevItem.status,
            assignee: prevItem.assignee,
            checklist: prevItem.checklist || {},
            app_status_text: prevItem.app_status_text || fresh.app_status_text,
            history: prevItem.history?.length ? prevItem.history : fresh.history,
            query: prevItem.query,
            client_replies: prevItem.client_replies,
            documents: mergeDocs(fresh.documents, prevItem.documents),
            calculated_by_app: prevItem.calculated_by_app,
          }
        : fresh;
      refreshTiming(item);
      items.push(item);
    }

    for (const t of cTs) {
      const itemId = `ts_${t.id}`;
      const prevItem = existing?.items.find((pi) => pi.id === itemId);
      const receivedIso = new Date(t.created_at || Date.now()).toISOString();
      const hours = parseJson(t.hours_json);
      const hourRows = Object.entries(hours)
        .filter(([, h]) => String(h ?? '').trim() !== '')
        .map(([k, h]) => ({ label: employeeName(empById.get(k)) || k, value: `${h} h` }));
      const activeCount = cEmps.filter((e) => String(e.status || '').toUpperCase() !== 'LEFT' && String(e.onboarding_status || '').toUpperCase() !== 'DRAFT').length;
      const count = t.mode === 'hours' ? hourRows.length : activeCount;
      const fresh: PayrollAdminItem = {
        id: itemId,
        emp_id: null,
        emp_name: null,
        type: 'timesheets',
        title: `Timesheets ${periodLabel(t.period)} – ${count} employee${count === 1 ? '' : 's'}`,
        received_at: stampOf(receivedIso),
        received_iso: receivedIso,
        deadline_at: '',
        deadline_iso: computeDeadline('timesheets', receivedIso, {}),
        urgent: false,
        deadline_label: '',
        status: String(t.status || '').toUpperCase() === 'APPROVED' ? 'done' : 'new',
        assignee: '',
        submitted_data: [
          { label: 'Month', value: periodLabel(t.period) },
          { label: 'Sent as', value: t.mode === 'file' ? 'Photo / file' : 'Hours typed in' },
          { label: 'Employees', value: String(count) },
          ...hourRows,
        ],
        documents: t.document_id || t.filename ? [{ filename: String(t.filename || 'timesheet'), document_id: t.document_id ? String(t.document_id) : undefined }] : [],
        checklist: { hours_entered: false },
        app_status_text: APP_TEXT.timesheets,
        history: [{ at: stampOf(receivedIso), text: 'Received via app' }],
      };
      const item: PayrollAdminItem = prevItem
        ? {
            ...fresh,
            status: prevItem.status,
            assignee: prevItem.assignee,
            checklist: prevItem.checklist || fresh.checklist,
            app_status_text: prevItem.app_status_text || fresh.app_status_text,
            history: prevItem.history?.length ? prevItem.history : fresh.history,
            query: prevItem.query,
            client_replies: prevItem.client_replies,
            documents: mergeDocs(fresh.documents, prevItem.documents),
          }
        : fresh;
      refreshTiming(item);
      items.push(item);
    }

    items.sort((a, b) => String(b.received_iso || '').localeCompare(String(a.received_iso || '')));

    const key = existing?.client_id || client.client_id;
    store[key] = {
      client_id: key,
      client_number: client.client_number,
      client_name: client.client_name,
      employees,
      items,
      updated_at: new Date().toISOString(),
    };
  }
}

function mergeDocs(
  a: PayrollAdminItem['documents'],
  b: PayrollAdminItem['documents'] | undefined
): PayrollAdminItem['documents'] {
  const out = [...(a || [])];
  for (const d of b || []) {
    if (!out.some((x) => x.filename === d.filename && (x.document_id || '') === (d.document_id || ''))) out.push(d);
  }
  return out;
}

function countByArea(rec: StoredClientPayrollRecord) {
  const openItems = rec.items.filter((i) => i.status !== 'done');
  const imm = openItems.filter((i) => i.type === 'immediate_notification');
  const ne = openItems.filter((i) => i.type === 'new_employee');
  const ts = openItems.filter((i) => i.type === 'timesheets');
  const ex = openItems.filter((i) => i.type === 'sick_note' || i.type === 'pay_change' || i.type === 'leaving');
  return {
    immediate_notification: imm.length,
    immediate_urgent: imm.some((i) => i.urgent),
    new_employee: ne.length,
    timesheets: ts.length,
    timesheets_urgent: ts.some((i) => i.urgent),
    existing_employees: ex.length,
    open_total: openItems.length,
    urgent: openItems.some((i) => i.urgent),
  };
}

export const adminPayrollService = {
  async initTables(): Promise<void> {
    loadLocalStore();
    if (tableInitialized) return;
    try {
      await Promise.race([
        pool.query(`
          CREATE TABLE IF NOT EXISTS admin_payroll_clients (
            client_id VARCHAR(64) PRIMARY KEY,
            payload JSONB NOT NULL DEFAULT '{}'::jsonb,
            updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
          );
        `),
        new Promise((_, reject) => setTimeout(() => reject(new Error('DB init timeout')), 2500)),
      ]);
      tableInitialized = true;
    } catch (err: any) {
      console.warn('[AdminPayroll] DB read failed:', err?.message || err);
    }
  },

  async loadAllRecords(): Promise<Record<string, StoredClientPayrollRecord>> {
    const store = loadLocalStore();
    try {
      await this.initTables();
      const res: any = await Promise.race([
        pool.query(`SELECT client_id, payload FROM admin_payroll_clients`),
        new Promise((_, reject) => setTimeout(() => reject(new Error('DB read timeout')), 2000)),
      ]);
      if (res?.rows?.length > 0) {
        for (const row of res.rows) {
          if (row.payload && typeof row.payload === 'object' && !SEED_IDS_TO_PURGE.has(String(row.client_id))) {
            store[row.client_id] = row.payload as StoredClientPayrollRecord;
          }
        }
      }
    } catch (err: any) {
      console.warn('[AdminPayroll] DB read failed:', err?.message || err);
    }
    await syncDynamicPayroll(store);
    return store;
  },

  async persistRecord(rec: StoredClientPayrollRecord): Promise<void> {
    rec.updated_at = new Date().toISOString();
    const store = loadLocalStore();
    store[rec.client_id] = rec;
    saveLocalStore(store);

    try {
      await Promise.race([
        pool.query(
          `INSERT INTO admin_payroll_clients (client_id, payload, updated_at)
           VALUES ($1, $2::jsonb, CURRENT_TIMESTAMP)
           ON CONFLICT (client_id) DO UPDATE SET payload = EXCLUDED.payload, updated_at = CURRENT_TIMESTAMP`,
          [rec.client_id, JSON.stringify(rec)]
        ),
        new Promise((_, reject) => setTimeout(() => reject(new Error('DB write timeout')), 2500)),
      ]);
    } catch (err: any) {
      console.warn('[AdminPayroll] DB read failed:', err?.message || err);
    }
  },

  computeOpenCountForClient(
    store: Record<string, StoredClientPayrollRecord>,
    client: { client_id: string; client_number: string }
  ): { total: number; urgent: boolean } {
    const rec = findExistingRecord(store, client.client_id, client.client_number);
    if (!rec) return { total: 0, urgent: false };
    const c = countByArea(rec);
    return { total: c.open_total, urgent: c.urgent };
  },

  async listClients(search = ''): Promise<{
    ok: boolean;
    total_open_items: number;
    clients: PayrollClientSummaryRow[];
  }> {
    const store = await this.loadAllRecords();
    const q = search.trim().toLowerCase();

    const rows: PayrollClientSummaryRow[] = Object.values(store)
      .filter((rec) => {
        if (!q) return true;
        return (
          rec.client_name.toLowerCase().includes(q) ||
          rec.client_number.toLowerCase().startsWith(q)
        );
      })
      .map((rec) => ({
        client_id: rec.client_id,
        client_number: rec.client_number,
        client_name: rec.client_name,
        ...countByArea(rec),
      }))
      .sort((a, b) => {
        if (a.urgent !== b.urgent) return a.urgent ? -1 : 1;
        return b.open_total - a.open_total;
      });

    const totalOpenItems = rows.reduce((sum, r) => sum + r.open_total, 0);
    return { ok: true, total_open_items: totalOpenItems, clients: rows };
  },

  async getClientPayroll(clientIdOrNumber: string): Promise<{
    ok: boolean;
    record?: StoredClientPayrollRecord;
    counts?: ReturnType<typeof countByArea>;
  }> {
    const store = await this.loadAllRecords();
    const clean = clientIdOrNumber.replace(/^KdNr\s*/i, '').trim().toLowerCase();
    const rec =
      store[clientIdOrNumber] ||
      Object.values(store).find(
        (r) => r.client_id.toLowerCase() === clean || r.client_number.toLowerCase() === clean
      );

    if (!rec) {
      const empty: StoredClientPayrollRecord = {
        client_id: clientIdOrNumber,
        client_number: clientIdOrNumber,
        client_name: `Client ${clientIdOrNumber}`,
        employees: [],
        items: [],
        updated_at: new Date().toISOString(),
      };
      return { ok: true, record: empty, counts: countByArea(empty) };
    }

    return { ok: true, record: rec, counts: countByArea(rec) };
  },

  async runItemAction(
    clientId: string,
    itemId: string,
    payload: {
      action: 'start_working' | 'done' | 'ask_client' | 'assign';
      assignee?: string;
      query_text?: string;
      checklist?: Partial<PayrollAdminItem['checklist']>;
      actor?: string;
    }
  ): Promise<{ ok: boolean; error?: string; record?: StoredClientPayrollRecord }> {
    const store = await this.loadAllRecords();
    const rec = findExistingRecord(store, clientId, clientId);
    if (!rec) return { ok: false, error: 'Client payroll record not found' };

    const item = rec.items.find((i) => i.id === itemId);
    if (!item) return { ok: false, error: 'Payroll item not found' };

    if (payload.checklist) {
      item.checklist = { ...item.checklist, ...payload.checklist };
    }

    const stamp = stampOf(new Date());
    const actor = String(payload.actor || item.assignee || 'FinTax').trim() || 'FinTax';
    const isTimesheet = item.id.startsWith('ts_');
    const writeBack = async (sql: string, params: any[]) => {
      try {
        await pool.query(sql, params);
      } catch (err: any) {
        console.warn('[AdminPayroll] write-back failed:', err?.message || err);
      }
    };

    if (payload.action === 'assign' && payload.assignee) {
      item.assignee = payload.assignee;
      item.history.unshift({ at: stamp, text: `Assigned to ${payload.assignee}` });
    } else if (payload.action === 'start_working') {
      item.status = 'in_progress';
      if (!item.assignee) item.assignee = actor;
      item.app_status_text = 'In progress at FinTax.';
      item.history.unshift({ at: stamp, text: `${item.assignee || actor} started working` });
      if (!isTimesheet) await writeBack(`UPDATE payroll_submissions SET status = 'VERIFIED' WHERE id = $1 AND status <> 'PROCESSED'`, [item.id]);
    } else if (payload.action === 'ask_client') {
      const q = (payload.query_text || '').trim();
      if (!q) return { ok: false, error: 'Please enter a question for the client.' };
      item.status = 'query';
      item.query = { text: q, asked_at: new Date().toISOString(), asked_by: actor };
      item.app_status_text = `Question from FinTax: "${q}"`;
      item.history.unshift({ at: stamp, text: `Query sent by ${actor}: "${q}"` });
    } else if (payload.action === 'done') {
      if (item.type === 'immediate_notification' && !item.checklist.sent_via_agenda) {
        return { ok: false, error: 'Please confirm "Immediate notification sent via Agenda" first.' };
      }
      let persNo = '';
      if (item.type === 'new_employee') {
        const ac = (item.checklist.activity_code_1_5 || '').trim();
        persNo = (item.checklist.personnel_no || '').trim();
        if (!ac || !persNo || !item.checklist.setup_registered) {
          return {
            ok: false,
            error: 'Activity code digits 1–5, Personnel no. in Agenda, and Agenda registration check are required.',
          };
        }
      }
      if (item.type === 'timesheets' && !item.checklist.hours_entered) {
        return { ok: false, error: 'Please confirm "Hours entered in Agenda" first.' };
      }
      if (item.type === 'sick_note' && !item.checklist.eau_retrieved) {
        return { ok: false, error: 'Please confirm "eAU retrieved and entered in Agenda" first.' };
      }

      // write back to the client app data
      if (isTimesheet) {
        await writeBack(`UPDATE payroll_timesheets SET status = 'APPROVED', updated_at = CURRENT_TIMESTAMP WHERE id = $1`, [item.id.slice(3)]);
      } else {
        await writeBack(`UPDATE payroll_submissions SET status = 'PROCESSED' WHERE id = $1`, [item.id]);
      }
      if (item.emp_id) {
        const emp = rec.employees.find((e) => e.id === item.emp_id);
        if (item.type === 'new_employee') {
          await writeBack(
            `UPDATE payroll_employees SET employee_code = $1, onboarding_status = 'COMPLETE', updated_at = CURRENT_TIMESTAMP WHERE id = $2`,
            [persNo, item.emp_id]
          );
          if (emp) {
            emp.pers_no = persNo;
            emp.status = 'Active';
          }
        } else if (item.type === 'leaving') {
          await writeBack(`UPDATE payroll_employees SET status = 'LEFT', updated_at = CURRENT_TIMESTAMP WHERE id = $1`, [item.emp_id]);
          if (emp) emp.status = 'Left';
        }
      }
      item.status = 'done';
      item.query = null;
      item.app_status_text = 'Completed and registered in Agenda.';
      item.history.unshift({ at: stamp, text: `Marked Done by ${item.assignee || actor}` });
    }

    refreshTiming(item);
    await this.persistRecord(rec);
    return { ok: true, record: rec };
  },

  /** Client app: open questions from FinTax for this client (Ask client). */
  async listQueriesForClient(clientId: string): Promise<
    Array<{ id: string; type: PayrollItemType; title: string; emp_id: string | null; emp_name: string | null; question: string; asked_at: string; asked_by: string }>
  > {
    const store = await this.loadAllRecords();
    const rec = findExistingRecord(store, clientId, clientId);
    if (!rec) return [];
    return rec.items
      .filter((i) => i.status === 'query' && i.query?.text)
      .map((i) => ({
        id: i.id,
        type: i.type,
        title: i.title,
        emp_id: i.emp_id || null,
        emp_name: i.emp_name || null,
        question: String(i.query!.text),
        asked_at: String(i.query!.asked_at || ''),
        asked_by: String(i.query!.asked_by || 'FinTax'),
      }));
  },

  /** Client app: answer a question (text and/or files already stored as documents). */
  async answerQuery(
    clientId: string,
    itemId: string,
    answer: { text: string; files: Array<{ filename: string; document_id: string }> }
  ): Promise<{ ok: boolean; error?: string }> {
    const store = await this.loadAllRecords();
    const rec = findExistingRecord(store, clientId, clientId);
    const item = rec?.items.find((i) => i.id === itemId);
    if (!rec || !item) return { ok: false, error: 'Query not found' };
    if (item.status !== 'query') return { ok: false, error: 'This question is already answered.' };
    const text = String(answer.text || '').trim();
    const files = Array.isArray(answer.files) ? answer.files : [];
    if (!text && files.length === 0) return { ok: false, error: 'Please write an answer or attach a file.' };
    const now = new Date();
    item.client_replies = [...(item.client_replies || []), { at: now.toISOString(), text, files }];
    item.documents = mergeDocs(item.documents, files);
    item.status = 'in_progress';
    item.query = null;
    item.app_status_text = 'Answer sent – FinTax is checking.';
    item.history.unshift({
      at: stampOf(now),
      text: `Client answered${text ? `: "${text}"` : ''}${files.length ? ` (${files.map((f) => f.filename).join(', ')})` : ''}`,
    });
    await this.persistRecord(rec);
    return { ok: true };
  },
};
