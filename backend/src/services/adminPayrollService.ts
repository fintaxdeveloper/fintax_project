import fs from 'fs';
import path from 'path';
import { pool } from './pgClient.js';
import { getVaultDir } from './envConfig.js';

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
  documents: Array<{ filename: string }>;
  calculated_by_app?: Array<{ label: string; value: string }>;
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

function nowStamp(): string {
  const d = new Date();
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}, ${hh}:${mi}`;
}

function buildSeedPayroll(): Record<string, StoredClientPayrollRecord> {
  const isoNow = new Date().toISOString();

  const r750: StoredClientPayrollRecord = {
    client_id: '750',
    client_number: '750',
    client_name: 'Muster Gastro GmbH',
    employees: [
      { id: 'emp_750_1', pers_no: '1001', name: 'Emre Yılmaz', job: 'Cook', employment: 'Full-time', since: '01.03.2024', status: 'Active' },
      { id: 'emp_750_2', pers_no: '1002', name: 'Murat Kaya', job: 'Kitchen help', employment: 'Mini-job → part-time from 1 Dec', since: '01.06.2025', status: 'Active' },
      { id: 'emp_750_3', pers_no: '1003', name: 'Sabine Klein', job: 'Waitress', employment: 'Part-time', since: '15.01.2023', status: 'Active' },
      { id: 'emp_750_4', pers_no: '–', name: 'Aylin Demir', job: 'Waitress', employment: 'Part-time (Midijob)', since: '01.12.2026', status: 'In review' },
      { id: 'emp_750_5', pers_no: '–', name: 'Leon Wagner', job: 'Helper', employment: 'Mini-job', since: '07.12.2026', status: 'Data missing' },
      { id: 'emp_750_6', pers_no: '0998', name: 'Tom Berger', job: 'Cook', employment: 'Full-time', since: '01.02.2022', status: 'Left' },
    ],
    items: [
      {
        id: 'pay_750_imm_1',
        emp_id: 'emp_750_5',
        emp_name: 'Leon Wagner',
        type: 'immediate_notification',
        title: 'Leon Wagner – starts Monday 08:00',
        received_at: '03/12, 16:32',
        deadline_at: '04/12, 15:32',
        urgent: true,
        deadline_label: '20 h left',
        status: 'new',
        assignee: 'M. Niazi',
        submitted_data: [
          { label: 'Name', value: 'Leon Wagner' },
          { label: 'Start', value: 'Monday, 08:00' },
          { label: 'SV no.', value: 'none – birth data given' },
          { label: 'Company no.', value: '12345678' },
        ],
        documents: [],
        checklist: { sent_via_agenda: false },
        app_status_text: 'Immediate notification received.',
        history: [{ at: '03/12, 16:32', text: 'Received via app' }],
      },
      {
        id: 'pay_750_new_1',
        emp_id: 'emp_750_4',
        emp_name: 'Aylin Demir',
        type: 'new_employee',
        title: 'Aylin Demir – Waitress, part-time',
        received_at: '02/12, 23:32',
        deadline_at: '07/12, 19:32',
        urgent: false,
        deadline_label: '4 days left',
        status: 'new',
        assignee: 'M. Niazi',
        submitted_data: [
          { label: 'Name', value: 'Aylin Demir' },
          { label: 'Job', value: 'Waitress' },
          { label: 'Employment', value: 'Part-time (Midijob)' },
          { label: 'Start', value: '01.12.2026' },
        ],
        documents: [{ filename: 'personalfragebogen_demir.pdf' }],
        calculated_by_app: [
          { label: 'Personengruppe', value: '101' },
          { label: 'Beitragsgruppe', value: '1111' },
          { label: 'Activity code (digits 6–9)', value: '3212' },
          { label: 'Transition range', value: 'yes (Midijob)' },
        ],
        checklist: { activity_code_1_5: '', personnel_no: '', setup_registered: false },
        app_status_text: 'Employee "In review".',
        history: [{ at: '02/12, 23:32', text: 'Received via app' }],
      },
      {
        id: 'pay_750_ts_1',
        emp_id: null,
        emp_name: null,
        type: 'timesheets',
        title: 'Timesheets November – 4 employees',
        received_at: '02/12, 23:32',
        deadline_at: '07/12, 19:32',
        urgent: false,
        deadline_label: '4 days left',
        status: 'new',
        assignee: 'M. Niazi',
        submitted_data: [
          { label: 'Month', value: 'November 2026' },
          { label: 'Employees', value: '4' },
        ],
        documents: [{ filename: 'stundenzettel_11_2026.pdf' }],
        checklist: { hours_entered: false },
        app_status_text: 'Timesheets sent.',
        history: [{ at: '02/12, 23:32', text: 'Received via app' }],
      },
      {
        id: 'pay_750_sick_1',
        emp_id: 'emp_750_1',
        emp_name: 'Emre Yılmaz',
        type: 'sick_note',
        title: 'Emre Yılmaz – sick 24–26 Nov',
        received_at: '03/12, 14:32',
        deadline_at: '05/12, 19:32',
        urgent: false,
        deadline_label: '48 h left',
        status: 'new',
        assignee: 'M. Niazi',
        submitted_data: [
          { label: 'Period', value: '24.11.–26.11.2026' },
          { label: 'Sick-note photo', value: 'no – retrieve eAU' },
        ],
        documents: [],
        checklist: { eau_retrieved: false },
        app_status_text: 'Sick note received.',
        history: [{ at: '03/12, 14:32', text: 'Received via app' }],
      },
      {
        id: 'pay_750_pay_1',
        emp_id: 'emp_750_2',
        emp_name: 'Murat Kaya',
        type: 'pay_change',
        title: 'Murat Kaya – mini-job → part-time from 1 Dec',
        received_at: '03/12, 10:15',
        deadline_at: '06/12, 18:00',
        urgent: false,
        deadline_label: '3 days left',
        status: 'new',
        assignee: 'Mustafa',
        submitted_data: [
          { label: 'Employee', value: 'Murat Kaya (1002)' },
          { label: 'Change', value: 'Mini-job → Part-time (20h/wk)' },
          { label: 'Effective from', value: '01.12.2026' },
        ],
        documents: [],
        checklist: { processed: false },
        app_status_text: 'Pay/hours change submitted.',
        history: [{ at: '03/12, 10:15', text: 'Received via app' }],
      },
    ],
    updated_at: isoNow,
  };

  const r751: StoredClientPayrollRecord = {
    client_id: '751',
    client_number: '751',
    client_name: 'Taxi Rhein-Main UG',
    employees: [
      { id: 'emp_751_1', pers_no: '–', name: 'Kemal Arslan', job: 'Driver', employment: 'Full-time', since: '04.12.2026', status: 'Data missing' },
    ],
    items: [
      {
        id: 'pay_751_imm_1',
        emp_id: 'emp_751_1',
        emp_name: 'Kemal Arslan',
        type: 'immediate_notification',
        title: 'Kemal Arslan – starts tomorrow 06:00',
        received_at: '03/12, 17:10',
        deadline_at: '04/12, 06:00',
        urgent: true,
        deadline_label: '11 h left',
        status: 'new',
        assignee: 'Mustafa',
        submitted_data: [
          { label: 'Name', value: 'Kemal Arslan' },
          { label: 'Start', value: 'Tomorrow, 06:00' },
          { label: 'SV no.', value: '65140892A014' },
        ],
        documents: [],
        checklist: { sent_via_agenda: false },
        app_status_text: 'Immediate notification received.',
        history: [{ at: '03/12, 17:10', text: 'Received via app' }],
      },
    ],
    updated_at: isoNow,
  };

  const r752: StoredClientPayrollRecord = {
    client_id: '752',
    client_number: '752',
    client_name: 'Bau & Fassade Weber GmbH',
    employees: [
      { id: 'emp_752_1', pers_no: '1001', name: 'Lukas Weber', job: 'Site manager', employment: 'Full-time', since: '01.04.2021', status: 'Active' },
      { id: 'emp_752_2', pers_no: '1002', name: 'Jan Hoffmann', job: 'Bricklayer', employment: 'Full-time', since: '15.08.2023', status: 'Active' },
    ],
    items: [
      {
        id: 'pay_752_ts_1',
        emp_id: null,
        emp_name: null,
        type: 'timesheets',
        title: 'Timesheets November – 2 employees',
        received_at: '03/12, 12:00',
        deadline_at: '04/12, 10:00',
        urgent: true,
        deadline_label: '15 h left',
        status: 'new',
        assignee: 'M. Niazi',
        submitted_data: [
          { label: 'Month', value: 'November 2026' },
          { label: 'Employees', value: '2' },
        ],
        documents: [{ filename: 'weber_stunden_11_2026.pdf' }],
        checklist: { hours_entered: false },
        app_status_text: 'Timesheets sent.',
        history: [{ at: '03/12, 12:00', text: 'Received via app' }],
      },
    ],
    updated_at: isoNow,
  };

  const r753: StoredClientPayrollRecord = {
    client_id: '753',
    client_number: '753',
    client_name: 'Café Mainblick',
    employees: [
      { id: 'emp_753_1', pers_no: '1001', name: 'Hannah Becker', job: 'Barista', employment: 'Part-time', since: '01.05.2024', status: 'Active' },
    ],
    items: [
      {
        id: 'pay_753_sick_1',
        emp_id: 'emp_753_1',
        emp_name: 'Hannah Becker',
        type: 'sick_note',
        title: 'Hannah Becker – sick 01–03 Dec',
        received_at: '03/12, 09:20',
        deadline_at: '06/12, 18:00',
        urgent: false,
        deadline_label: '3 days left',
        status: 'new',
        assignee: 'Mustafa',
        submitted_data: [
          { label: 'Period', value: '01.12.–03.12.2026' },
          { label: 'Sick-note photo', value: 'no – retrieve eAU' },
        ],
        documents: [],
        checklist: { eau_retrieved: false },
        app_status_text: 'Sick note received.',
        history: [{ at: '03/12, 09:20', text: 'Received via app' }],
      },
    ],
    updated_at: isoNow,
  };

  const r756: StoredClientPayrollRecord = {
    client_id: '756',
    client_number: '756',
    client_name: 'Elektro Brandt',
    employees: [
      { id: 'emp_756_1', pers_no: '1001', name: 'Tobias Brandt', job: 'Master electrician', employment: 'Full-time', since: '01.01.2020', status: 'Active' },
    ],
    items: [],
    updated_at: isoNow,
  };

  return { '750': r750, '751': r751, '752': r752, '753': r753, '756': r756 };
}

function loadLocalStore(): Record<string, StoredClientPayrollRecord> {
  const p = getCacheFilePath();
  if (fs.existsSync(p)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(p, 'utf-8'));
      if (parsed && typeof parsed === 'object' && Object.keys(parsed).length > 0) return parsed;
    } catch {}
  }
  const seeded = buildSeedPayroll();
  fs.writeFileSync(p, JSON.stringify(seeded, null, 2), 'utf-8');
  return seeded;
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
  } catch {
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

function mapEmployeeStatus(row: any, prev?: PayrollAdminEmployee): PayrollEmployeeStatus {
  if (prev?.status === 'Active' || prev?.status === 'Left') return prev.status;
  if (String(row.status || '').toUpperCase() === 'LEFT') return 'Left';
  const ob = String(row.onboarding_status || '').toUpperCase();
  if (ob === 'DATA_MISSING') return 'Data missing';
  if (ob === 'IN_REVIEW' || ob === 'DRAFT') return 'In review';
  return 'Active';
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
  try {
    const overviewPath = path.join(getVaultDir(), 'client_overview_store.json');
    if (fs.existsSync(overviewPath)) {
      const parsed = JSON.parse(fs.readFileSync(overviewPath, 'utf-8'));
      if (parsed && typeof parsed === 'object') {
        for (const c of Object.values(parsed) as any[]) {
          const cid = String(c.client_id || c.id || '');
          const cnum = String(c.client_number || cid);
          if (cid && !clientRoster.has(cid)) {
            clientRoster.set(cid, {
              client_id: cid,
              client_number: cnum,
              client_name: String(c.name || c.client_name || `Client ${cnum}`),
            });
          }
        }
      }
    }
  } catch {}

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
      }
      continue;
    }

    const employees: PayrollAdminEmployee[] = cEmps.map((e) => {
      const prevEmp = existing?.employees.find((pe) => pe.id === String(e.id));
      const fullName = `${e.first_name || ''} ${e.last_name || ''}`.trim() || String(e.employee_code || 'Employee');
      return {
        id: String(e.id),
        pers_no: prevEmp?.pers_no && prevEmp.pers_no !== '–' ? prevEmp.pers_no : (e.employee_code || '–'),
        name: fullName,
        job: String(e.job_title || 'Staff'),
        employment: String(e.employment_type || 'Full-time'),
        since: String(e.start_date || '–'),
        status: mapEmployeeStatus(e, prevEmp),
      };
    });

    const items: PayrollAdminItem[] = [];
    for (const s of cSubs) {
      const itemId = String(s.id);
      const prevItem = existing?.items.find((pi) => pi.id === itemId);
      if (prevItem) {
        items.push(prevItem);
        continue;
      }
      const pType = mapSubmissionType(s.submission_type);
      const dataObj = typeof s.data_json === 'string' ? (() => { try { return JSON.parse(s.data_json); } catch { return {}; } })() : (s.data_json || {});
      const empMatch = employees.find(
        (em) =>
          (dataObj.employee_id && em.id === String(dataObj.employee_id)) ||
          (s.employee_name && em.name.toLowerCase() === String(s.employee_name).toLowerCase())
      );
      items.push({
        id: itemId,
        emp_id: empMatch?.id || (dataObj.employee_id ? String(dataObj.employee_id) : null),
        emp_name: empMatch?.name || s.employee_name || null,
        type: pType,
        title: `${s.employee_name || 'Employee'} – ${s.period || pType}`,
        received_at: nowStamp(),
        deadline_at: nowStamp(),
        urgent: pType === 'immediate_notification',
        deadline_label: pType === 'immediate_notification' ? '24 h left' : '4 days left',
        status: String(s.status || '').toUpperCase() === 'PROCESSED' ? 'done' : 'new',
        assignee: 'M. Niazi',
        submitted_data: Object.entries(dataObj)
          .slice(0, 5)
          .map(([k, v]) => ({ label: k, value: String(v ?? '–') })),
        documents: dataObj.filename ? [{ filename: String(dataObj.filename) }] : [],
        checklist: {},
        app_status_text: 'Received via app.',
        history: [{ at: nowStamp(), text: 'Received via app' }],
      });
    }

    for (const t of cTs) {
      const itemId = `ts_${t.id}`;
      const prevItem = existing?.items.find((pi) => pi.id === itemId);
      if (prevItem) {
        items.push(prevItem);
        continue;
      }
      items.push({
        id: itemId,
        emp_id: t.employee_id ? String(t.employee_id) : null,
        emp_name: t.employee_name || null,
        type: 'timesheets',
        title: `Timesheets ${t.period || ''} – ${t.employee_name || 'Employees'}`.trim(),
        received_at: nowStamp(),
        deadline_at: nowStamp(),
        urgent: false,
        deadline_label: '4 days left',
        status: String(t.status || '').toUpperCase() === 'APPROVED' ? 'done' : 'new',
        assignee: 'M. Niazi',
        submitted_data: [
          { label: 'Period', value: String(t.period || '–') },
          { label: 'Hours', value: String(t.total_hours || '–') },
        ],
        documents: t.file_name ? [{ filename: String(t.file_name) }] : [],
        checklist: { hours_entered: false },
        app_status_text: 'Timesheets sent.',
        history: [{ at: nowStamp(), text: 'Received via app' }],
      });
    }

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
    } catch {}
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
          if (row.payload && typeof row.payload === 'object') {
            store[row.client_id] = row.payload as StoredClientPayrollRecord;
          }
        }
      }
    } catch {}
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
    } catch {}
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

    const stamp = nowStamp();

    if (payload.action === 'assign' && payload.assignee) {
      item.assignee = payload.assignee;
      item.history.unshift({ at: stamp, text: `Assigned to ${payload.assignee}` });
    } else if (payload.action === 'start_working') {
      item.status = 'in_progress';
      item.app_status_text = 'In progress at FinTax.';
      item.history.unshift({ at: stamp, text: `${item.assignee} started working` });
    } else if (payload.action === 'ask_client') {
      const q = (payload.query_text || '').trim();
      if (!q) return { ok: false, error: 'Please enter a question for the client.' };
      item.status = 'query';
      item.app_status_text = `Query sent to client: "${q}"`;
      item.history.unshift({ at: stamp, text: `Query sent: "${q}"` });
    } else if (payload.action === 'done') {
      if (item.type === 'immediate_notification' && !item.checklist.sent_via_agenda) {
        return { ok: false, error: 'Please confirm "Immediate notification sent via Agenda" first.' };
      }
      if (item.type === 'new_employee') {
        const ac = (item.checklist.activity_code_1_5 || '').trim();
        const pno = (item.checklist.personnel_no || '').trim();
        if (!ac || !pno || !item.checklist.setup_registered) {
          return {
            ok: false,
            error: 'Activity code digits 1–5, Personnel no. in Agenda, and Agenda registration check are required.',
          };
        }
        if (item.emp_id) {
          const emp = rec.employees.find((e) => e.id === item.emp_id);
          if (emp) {
            emp.pers_no = pno;
            emp.status = 'Active';
          }
        }
      }
      if (item.type === 'timesheets' && !item.checklist.hours_entered) {
        return { ok: false, error: 'Please confirm "Hours entered in Agenda" first.' };
      }
      if (item.type === 'sick_note' && !item.checklist.eau_retrieved) {
        return { ok: false, error: 'Please confirm "eAU retrieved and entered in Agenda" first.' };
      }
      if (item.type === 'leaving' && item.emp_id) {
        const emp = rec.employees.find((e) => e.id === item.emp_id);
        if (emp) emp.status = 'Left';
      }
      item.status = 'done';
      item.app_status_text = 'Completed and registered in Agenda.';
      item.history.unshift({ at: stamp, text: `Marked Done by ${item.assignee}` });
    }

    await this.persistRecord(rec);
    return { ok: true, record: rec };
  },
};
