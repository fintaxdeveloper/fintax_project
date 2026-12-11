import { pool } from './pgClient.js';
import { ocrService } from './ocrService.js';
import { bankAccountService } from './bankAccountService.js';
import { companyMasterDataService } from './companyMasterDataService.js';

export interface PayrollSubmission {
  id: string;
  client_id: string;
  employee_name: string;
  submission_type: 'NEW_HIRE' | 'HOURS_OVERTIME' | 'SICK_NOTE' | 'BONUS' | 'PAY_CHANGE' | 'LEAVING' | 'IMMEDIATE_NOTIFICATION';
  period: string; // e.g. "2026-10"
  data_json: any;
  status: 'SUBMITTED' | 'VERIFIED' | 'PROCESSED';
  created_at: string;
  staff_notes?: string;
}

export interface PayslipRecord {
  id: string;
  submission_id?: string;
  client_id: string;
  employee_name: string;
  period: string; // e.g. "2026-10"
  gross_salary: number;
  net_salary: number;
  tax_deduction: number;
  social_security: number;
  tax_class: string;
  visible_to_client: boolean;
  created_at: string;
}

export interface PayrollEmployeeHistoryEvent {
  date: string;
  event: string;
  type: string;
  details?: string;
}

export interface PayrollEmployeeRecord {
  id: string;
  client_id: string;
  employee_code: string;
  first_name: string;
  last_name: string;
  birth_name?: string | null;
  birth_date?: string | null;
  birth_place?: string | null;
  gender?: string | null;
  nationality?: string | null;
  street?: string | null;
  house_number?: string | null;
  postal_code?: string | null;
  city?: string | null;
  phone?: string | null;
  email?: string | null;
  has_sv_number: boolean;
  sv_number?: string | null;
  is_statutory_health: boolean;
  health_fund?: string | null;
  tax_id?: string | null;
  denomination?: string | null;
  has_children: boolean;
  child_name?: string | null;
  child_birth_date?: string | null;
  current_status?: string | null;
  other_job?: string | null;
  other_employer?: string | null;
  other_monthly_pay?: string | null;
  other_since?: string | null;
  school_education?: string | null;
  vocational_education?: string | null;
  account_holder?: string | null;
  iban?: string | null;
  bic?: string | null;
  start_date?: string | null;
  fixed_term_until?: string | null;
  job_title?: string | null;
  employment_type?: string | null;
  hours_per_week?: string | null;
  vacation_days?: string | null;
  pay_type?: string | null;
  wage_amount?: string | null;
  company_number?: string | null;
  status: 'ACTIVE' | 'LEFT';
  leaving_date?: string | null;
  onboarding_status?: 'DRAFT' | 'DATA_MISSING' | 'IN_REVIEW' | 'COMPLETE' | null;
  resume_step?: number | null;
  start_time?: string | null;
  is_immediate_notification?: boolean | null;
  document_sources?: Record<string, string> | null;
  history_json: PayrollEmployeeHistoryEvent[];
  created_at: string;
  updated_at: string;
}

let payrollTablesInitialized = false;

function formatTodayGerman(): string {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = now.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

export const payrollService = {
  // Ensure tables exist in PostgreSQL
  async initTables() {
    if (payrollTablesInitialized) return;
    try {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS payroll_submissions (
          id VARCHAR(64) PRIMARY KEY,
          client_id VARCHAR(64) NOT NULL,
          employee_name VARCHAR(255) NOT NULL,
          submission_type VARCHAR(32) NOT NULL,
          period VARCHAR(16) NOT NULL,
          data_json JSONB NOT NULL,
          status VARCHAR(32) DEFAULT 'SUBMITTED',
          staff_notes TEXT,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS payslips (
          id VARCHAR(64) PRIMARY KEY,
          submission_id VARCHAR(64),
          client_id VARCHAR(64) NOT NULL,
          employee_name VARCHAR(255) NOT NULL,
          period VARCHAR(16) NOT NULL,
          gross_salary NUMERIC(12, 2) NOT NULL,
          net_salary NUMERIC(12, 2) NOT NULL,
          tax_deduction NUMERIC(12, 2) NOT NULL,
          social_security NUMERIC(12, 2) NOT NULL,
          tax_class VARCHAR(8) DEFAULT 'I',
          visible_to_client BOOLEAN DEFAULT TRUE,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS payroll_employees (
          id VARCHAR(64) PRIMARY KEY,
          client_id VARCHAR(64) NOT NULL,
          employee_code VARCHAR(32) NOT NULL,
          first_name VARCHAR(120) NOT NULL,
          last_name VARCHAR(120) NOT NULL,
          birth_name VARCHAR(120),
          birth_date VARCHAR(32),
          birth_place VARCHAR(120),
          gender VARCHAR(32),
          nationality VARCHAR(80),
          street VARCHAR(180),
          house_number VARCHAR(32),
          postal_code VARCHAR(20),
          city VARCHAR(120),
          phone VARCHAR(64),
          email VARCHAR(180),
          has_sv_number BOOLEAN DEFAULT FALSE,
          sv_number VARCHAR(64),
          is_statutory_health BOOLEAN DEFAULT TRUE,
          health_fund VARCHAR(160),
          tax_id VARCHAR(64),
          denomination VARCHAR(64),
          has_children BOOLEAN DEFAULT FALSE,
          child_name VARCHAR(120),
          child_birth_date VARCHAR(32),
          current_status VARCHAR(80),
          other_job VARCHAR(64),
          other_employer VARCHAR(160),
          other_monthly_pay VARCHAR(32),
          other_since VARCHAR(32),
          school_education VARCHAR(120),
          vocational_education VARCHAR(120),
          account_holder VARCHAR(160),
          iban VARCHAR(64),
          bic VARCHAR(32),
          start_date VARCHAR(32),
          fixed_term_until VARCHAR(32),
          job_title VARCHAR(160),
          employment_type VARCHAR(64),
          hours_per_week VARCHAR(32),
          vacation_days VARCHAR(32),
          pay_type VARCHAR(64) DEFAULT 'Monthly salary',
          wage_amount VARCHAR(32),
          company_number VARCHAR(64),
          status VARCHAR(24) DEFAULT 'ACTIVE',
          leaving_date VARCHAR(32),
          history_json JSONB DEFAULT '[]'::jsonb,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        );

        CREATE INDEX IF NOT EXISTS idx_payroll_employees_client_id
          ON payroll_employees (client_id);

        ALTER TABLE payroll_submissions ADD COLUMN IF NOT EXISTS submission_type VARCHAR(32) DEFAULT 'NEW_HIRE';
        ALTER TABLE payroll_submissions ADD COLUMN IF NOT EXISTS staff_notes TEXT;

        ALTER TABLE payroll_employees ADD COLUMN IF NOT EXISTS onboarding_status VARCHAR(32) DEFAULT 'IN_REVIEW';
        ALTER TABLE payroll_employees ADD COLUMN IF NOT EXISTS resume_step INTEGER DEFAULT 1;
        ALTER TABLE payroll_employees ADD COLUMN IF NOT EXISTS start_time VARCHAR(24);
        ALTER TABLE payroll_employees ADD COLUMN IF NOT EXISTS is_immediate_notification BOOLEAN DEFAULT FALSE;
        ALTER TABLE payroll_employees ADD COLUMN IF NOT EXISTS document_sources JSONB DEFAULT '{}'::jsonb;

        CREATE TABLE IF NOT EXISTS payroll_timesheets (
          id VARCHAR(64) PRIMARY KEY,
          client_id VARCHAR(64) NOT NULL,
          period VARCHAR(16) NOT NULL,
          mode VARCHAR(16) NOT NULL DEFAULT 'hours',
          hours_json JSONB DEFAULT '{}'::jsonb,
          document_id VARCHAR(64),
          filename VARCHAR(255),
          status VARCHAR(24) DEFAULT 'SUBMITTED',
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        );

        CREATE INDEX IF NOT EXISTS idx_payroll_timesheets_client_period
          ON payroll_timesheets (client_id, period);
      `);
      payrollTablesInitialized = true;
      console.log('[PostgreSQL] Payroll tables initialized.');
    } catch (err) {
      console.error('[PostgreSQL] Failed to initialize payroll tables:', err);
    }
  },

  // Create a new employee in PostgreSQL (and record a NEW_HIRE submission)
  async createEmployee(
    payload: Partial<PayrollEmployeeRecord> & { client_id: string; first_name: string; last_name: string },
    opts: { skipSubmission?: boolean } = {}
  ): Promise<PayrollEmployeeRecord> {
    await this.initTables();
    const now = new Date();
    const id = `emp_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const employeeCode =
      (payload.employee_code || '').trim() ||
      `MA-${String(Date.now() % 1000).padStart(3, '0')}`;
    const fullName = `${payload.first_name.trim()} ${payload.last_name.trim()}`.trim();
    const initialHistory: PayrollEmployeeHistoryEvent[] = Array.isArray(payload.history_json) && payload.history_json.length > 0
      ? payload.history_json
      : [
        {
          date: payload.start_date || formatTodayGerman(),
          event: 'Employee registered',
          type: 'NEW_HIRE',
          details: payload.job_title || 'Employee',
        },
      ];

    const query = `
      INSERT INTO payroll_employees (
        id, client_id, employee_code,
        first_name, last_name, birth_name, birth_date, birth_place, gender, nationality,
        street, house_number, postal_code, city, phone, email,
        has_sv_number, sv_number, is_statutory_health, health_fund,
        tax_id, denomination,
        has_children, child_name, child_birth_date,
        current_status, other_job, other_employer, other_monthly_pay, other_since,
        school_education, vocational_education,
        account_holder, iban, bic,
        start_date, fixed_term_until, job_title, employment_type,
        hours_per_week, vacation_days, pay_type, wage_amount,
        company_number, status, leaving_date, history_json,
        created_at, updated_at
      ) VALUES (
        $1, $2, $3,
        $4, $5, $6, $7, $8, $9, $10,
        $11, $12, $13, $14, $15, $16,
        $17, $18, $19, $20,
        $21, $22,
        $23, $24, $25,
        $26, $27, $28, $29, $30,
        $31, $32,
        $33, $34, $35,
        $36, $37, $38, $39,
        $40, $41, $42, $43,
        $44, $45, $46, $47::jsonb,
        CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
      )
      RETURNING *;
    `;

    const values = [
      id,
      payload.client_id,
      employeeCode,
      payload.first_name.trim(),
      payload.last_name.trim(),
      payload.birth_name || payload.last_name.trim(),
      payload.birth_date || null,
      payload.birth_place || null,
      payload.gender || null,
      payload.nationality || null,
      payload.street || null,
      payload.house_number || null,
      payload.postal_code || null,
      payload.city || null,
      payload.phone || null,
      payload.email || null,
      Boolean(payload.has_sv_number),
      payload.sv_number || null,
      payload.is_statutory_health !== false,
      payload.health_fund || null,
      payload.tax_id || null,
      payload.denomination || null,
      Boolean(payload.has_children),
      payload.child_name || null,
      payload.child_birth_date || null,
      payload.current_status || 'Arbeitnehmer',
      payload.other_job || 'nein',
      payload.other_employer || null,
      payload.other_monthly_pay || null,
      payload.other_since || null,
      payload.school_education || null,
      payload.vocational_education || null,
      payload.account_holder || fullName,
      payload.iban || null,
      payload.bic || null,
      payload.start_date || formatTodayGerman(),
      payload.fixed_term_until || null,
      payload.job_title || 'Employee',
      payload.employment_type || 'Vollzeit',
      payload.hours_per_week || null,
      payload.vacation_days || null,
      payload.pay_type || 'Hourly wage',
      payload.wage_amount || null,
      payload.company_number || null,
      payload.status === 'LEFT' ? 'LEFT' : 'ACTIVE',
      payload.leaving_date || null,
      JSON.stringify(initialHistory),
    ];

    const res = await pool.query(query, values);
    const created: PayrollEmployeeRecord = res.rows[0];

    // Also record a corresponding NEW_HIRE payroll submission for staff/admin visibility
    // (not for drafts and immediate notifications – those report themselves)
    if (opts.skipSubmission) return created;
    const period = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    await this.createSubmission(
      payload.client_id,
      fullName,
      'NEW_HIRE',
      period,
      {
        employee_db_id: created.id,
        employee_id: created.employee_code,
        position: created.job_title,
        employment_type: created.employment_type,
        start_date: created.start_date,
        hours_per_week: created.hours_per_week,
        wage_amount: created.wage_amount,
        tax_id: created.tax_id,
        sv_number: created.sv_number,
        iban: created.iban,
        email: created.email,
      }
    ).catch((err) => {
      console.warn('[Payroll] Could not log NEW_HIRE submission:', err?.message || err);
    });

    return created;
  },

  // List employees for a client (optionally filtered by status ACTIVE | LEFT)
  async listEmployees(clientId?: string, status?: string): Promise<PayrollEmployeeRecord[]> {
    await this.initTables();
    const conditions: string[] = [];
    const params: any[] = [];

    if (clientId) {
      params.push(clientId);
      conditions.push(`client_id = $${params.length}`);
    }
    if (status && (status.toUpperCase() === 'ACTIVE' || status.toUpperCase() === 'LEFT')) {
      params.push(status.toUpperCase());
      conditions.push(`status = $${params.length}`);
    }

    let query = 'SELECT * FROM payroll_employees ';
    if (conditions.length > 0) {
      query += `WHERE ${conditions.join(' AND ')} `;
    }
    query += 'ORDER BY created_at DESC;';

    const res = await pool.query(query, params);
    return res.rows;
  },

  // Fetch single employee by id
  async getEmployeeById(id: string): Promise<PayrollEmployeeRecord | null> {
    await this.initTables();
    const res = await pool.query('SELECT * FROM payroll_employees WHERE id = $1 LIMIT 1;', [id]);
    if (res.rows.length === 0) return null;
    return res.rows[0];
  },

  // Update allowed fields of an existing employee
  async updateEmployee(id: string, updates: Record<string, any>): Promise<PayrollEmployeeRecord | null> {
    await this.initTables();
    const allowedFields = [
      'first_name', 'last_name', 'birth_name', 'birth_date', 'birth_place', 'gender', 'nationality',
      'street', 'house_number', 'postal_code', 'city', 'phone', 'email',
      'has_sv_number', 'sv_number', 'is_statutory_health', 'health_fund',
      'tax_id', 'denomination',
      'has_children', 'child_name', 'child_birth_date',
      'current_status', 'other_job', 'other_employer', 'other_monthly_pay', 'other_since',
      'school_education', 'vocational_education',
      'account_holder', 'iban', 'bic',
      'start_date', 'fixed_term_until', 'job_title', 'employment_type',
      'hours_per_week', 'vacation_days', 'pay_type', 'wage_amount',
      'company_number', 'status', 'leaving_date',
    ];

    const setClauses: string[] = [];
    const params: any[] = [];

    for (const key of allowedFields) {
      if (Object.prototype.hasOwnProperty.call(updates, key) && updates[key] !== undefined) {
        params.push(updates[key]);
        setClauses.push(`${key} = $${params.length}`);
      }
    }

    // The client finished the form (draft or "Data missing" after an immediate notification):
    // the employee goes to "In review" and the office gets a "New employee" item.
    let sendForReview = false;
    let before: PayrollEmployeeRecord | null = null;
    if (String(updates.onboarding_status || '').toUpperCase() === 'IN_REVIEW') {
      before = await this.getEmployeeById(id);
      const ob = String(before?.onboarding_status || '').toUpperCase();
      if (before && (ob === 'DRAFT' || ob === 'DATA_MISSING')) {
        sendForReview = true;
        setClauses.push(`onboarding_status = 'IN_REVIEW'`);
      }
    }

    if (setClauses.length === 0) {
      return this.getEmployeeById(id);
    }

    setClauses.push('updated_at = CURRENT_TIMESTAMP');
    params.push(id);

    const query = `
      UPDATE payroll_employees
      SET ${setClauses.join(', ')}
      WHERE id = $${params.length}
      RETURNING *;
    `;
    const res = await pool.query(query, params);
    const updated: PayrollEmployeeRecord | null = res.rows[0] || null;
    if (updated && sendForReview) {
      const now = new Date();
      const period = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      await this.createSubmission(
        updated.client_id,
        `${updated.first_name} ${updated.last_name}`.trim(),
        'NEW_HIRE',
        period,
        {
          employee_db_id: updated.id,
          after_immediate_notification: String(before?.onboarding_status || '').toUpperCase() === 'DATA_MISSING',
        }
      ).catch((err) => console.warn('[Payroll] Could not log NEW_HIRE submission:', err?.message || err));
    }
    return updated;
  },

  // Record a lifecycle event (SICK_NOTE, PAY_CHANGE, LEAVING) on an employee
  async addEmployeeEvent(
    id: string,
    eventType: 'SICK_NOTE' | 'PAY_CHANGE' | 'LEAVING',
    payload: {
      date?: string;
      details?: string;
      wage_amount?: string;
      hours_per_week?: string;
      pay_type?: string;
      leaving_date?: string;
      employment_type?: string;
    }
  ): Promise<PayrollEmployeeRecord | null> {
    await this.initTables();
    const emp = await this.getEmployeeById(id);
    if (!emp) return null;

    const history: PayrollEmployeeHistoryEvent[] = Array.isArray(emp.history_json)
      ? [...emp.history_json]
      : [];
    const eventDate = payload.date || payload.leaving_date || formatTodayGerman();

    let label = payload.details || eventType;
    const fieldUpdates: Record<string, any> = {};

    if (eventType === 'SICK_NOTE') {
      label = payload.details || `Sick note reported (${eventDate})`;
    } else if (eventType === 'PAY_CHANGE') {
      if (payload.wage_amount) fieldUpdates.wage_amount = payload.wage_amount;
      if (payload.hours_per_week) fieldUpdates.hours_per_week = payload.hours_per_week;
      if (payload.pay_type) fieldUpdates.pay_type = payload.pay_type;
      if (payload.employment_type) fieldUpdates.employment_type = payload.employment_type;
      label = payload.details || `Pay/Hours updated: ${payload.wage_amount || emp.wage_amount || ''} € • ${payload.hours_per_week || emp.hours_per_week || ''} h/week`;
    } else if (eventType === 'LEAVING') {
      fieldUpdates.status = 'LEFT';
      fieldUpdates.leaving_date = payload.leaving_date || eventDate;
      label = payload.details || `Leaving date reported: ${fieldUpdates.leaving_date}`;
    }

    history.unshift({
      date: eventDate,
      event: label,
      type: eventType,
      details: payload.details,
    });

    const setClauses: string[] = ['history_json = $1::jsonb', 'updated_at = CURRENT_TIMESTAMP'];
    const params: any[] = [JSON.stringify(history)];

    for (const [k, v] of Object.entries(fieldUpdates)) {
      params.push(v);
      setClauses.push(`${k} = $${params.length}`);
    }
    params.push(id);

    const res = await pool.query(
      `UPDATE payroll_employees SET ${setClauses.join(', ')} WHERE id = $${params.length} RETURNING *;`,
      params
    );
    const updated: PayrollEmployeeRecord = res.rows[0];

    const now = new Date();
    const period = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    await this.createSubmission(
      updated.client_id,
      `${updated.first_name} ${updated.last_name}`.trim(),
      eventType,
      period,
      {
        employee_db_id: updated.id,
        ...payload,
        summary: label,
      }
    ).catch(() => { });

    return updated;
  },

  // Submit new payroll item (by client)
  async createSubmission(
    clientId: string,
    employeeName: string,
    submissionType: PayrollSubmission['submission_type'],
    period: string,
    data: any
  ): Promise<PayrollSubmission> {
    await this.initTables();
    const id = `pay_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const query = `
      INSERT INTO payroll_submissions (id, client_id, employee_name, submission_type, period, data_json, status, created_at)
      VALUES ($1, $2, $3, $4, $5, $6, 'SUBMITTED', CURRENT_TIMESTAMP)
      RETURNING *;
    `;
    const res = await pool.query(query, [id, clientId, employeeName, submissionType, period, JSON.stringify(data)]);
    return res.rows[0];
  },

  // Get submissions (for staff or filtered for client)
  async getSubmissions(clientId?: string): Promise<PayrollSubmission[]> {
    await this.initTables();
    let query = 'SELECT * FROM payroll_submissions ';
    const params: any[] = [];
    if (clientId) {
      query += 'WHERE client_id = $1 ';
      params.push(clientId);
    }
    query += 'ORDER BY created_at DESC;';
    const res = await pool.query(query, params);
    return res.rows;
  },

  // Staff approves submission and issues/finalizes monthly payslip
  async approveSubmission(submissionId: string, staffNotes?: string): Promise<{ submission: PayrollSubmission; payslip: PayslipRecord }> {
    await this.initTables();
    const updateQuery = `
      UPDATE payroll_submissions 
      SET status = 'PROCESSED', staff_notes = $1 
      WHERE id = $2 
      RETURNING *;
    `;
    const subRes = await pool.query(updateQuery, [staffNotes || 'Von Steuerberater geprüft und abgerechnet.', submissionId]);
    if (subRes.rows.length === 0) {
      throw new Error(`Submission ${submissionId} not found`);
    }
    const sub: PayrollSubmission = subRes.rows[0];

    const rawData = typeof sub.data_json === 'string' ? JSON.parse(sub.data_json) : sub.data_json;
    const gross = Number(rawData.gross_salary || rawData.base_salary || 3850);
    const tax = Math.round(gross * 0.18 * 100) / 100;
    const sv = Math.round(gross * 0.205 * 100) / 100;
    const net = Math.round((gross - tax - sv) * 100) / 100;

    const payslipId = `slip_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const payslipQuery = `
      INSERT INTO payslips (id, submission_id, client_id, employee_name, period, gross_salary, net_salary, tax_deduction, social_security, tax_class, visible_to_client)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, TRUE)
      RETURNING *;
    `;
    const slipRes = await pool.query(payslipQuery, [
      payslipId,
      sub.id,
      sub.client_id,
      sub.employee_name,
      sub.period,
      gross,
      net,
      tax,
      sv,
      rawData.tax_class || 'I',
    ]);

    return {
      submission: sub,
      payslip: slipRes.rows[0],
    };
  },

  // Get payslips (filtered for client)
  async getPayslips(clientId?: string): Promise<PayslipRecord[]> {
    await this.initTables();
    let query = 'SELECT * FROM payslips ';
    const params: any[] = [];
    if (clientId) {
      query += 'WHERE client_id = $1 ';
      params.push(clientId);
    }
    query += 'ORDER BY period DESC, employee_name ASC;';
    const res = await pool.query(query, params);
    return res.rows;
  },

  // Seed demo German payroll cases (PDF Page 9)
  async seedDemoData() {
    await this.initTables();
    const demoItems = [
      {
        client_id: 'user_client_1',
        employee_name: 'Maximilian Müller',
        submission_type: 'NEW_HIRE' as const,
        period: '2026-10',
        data: {
          job_title: 'Senior Software Engineer',
          start_date: '2026-10-01',
          gross_salary: 5400.0,
          tax_class: 'I',
          tax_id: '12 345 678 901',
          social_sec_no: '15 070489 M 052',
          health_insurance: 'Techniker Krankenkasse (TK)',
          iban: 'DE44 7001 0080 0123 4567 89',
        },
        status: 'SUBMITTED' as const,
      },
      {
        client_id: 'user_client_1',
        employee_name: 'Sophie Becker',
        submission_type: 'HOURS_OVERTIME' as const,
        period: '2026-10',
        data: {
          job_title: 'Projektmanagerin',
          base_salary: 4100.0,
          regular_hours: 168,
          overtime_hours: 14.5,
          overtime_rate: 32.5,
          bonus: 250.0,
          gross_salary: 4821.25,
          notes: 'Wochenendarbeit Go-Live Mandantenportal',
        },
        status: 'SUBMITTED' as const,
      },
      {
        client_id: 'user_client_1',
        employee_name: 'Florian Wagner',
        submission_type: 'SICK_NOTE' as const,
        period: '2026-10',
        data: {
          job_title: 'Buchhalter & Sachbearbeiter',
          gross_salary: 3200.0,
          sick_from: '2026-10-12',
          sick_to: '2026-10-16',
          days_count: 5,
          continued_pay: true,
          eAu_retrieved: true,
          notes: 'Elektronische Arbeitsunfähigkeitsbescheinigung (eAU) bestätigt',
        },
        status: 'VERIFIED' as const,
      },
    ];

    const inserted: PayrollSubmission[] = [];
    for (const item of demoItems) {
      const id = `pay_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      const res = await pool.query(
        `INSERT INTO payroll_submissions (id, client_id, employee_name, submission_type, period, data_json, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING *;`,
        [id, item.client_id, item.employee_name, item.submission_type, item.period, JSON.stringify(item.data), item.status]
      );
      inserted.push(res.rows[0]);
    }

    await pool.query(
      `INSERT INTO payslips (id, client_id, employee_name, period, gross_salary, net_salary, tax_deduction, social_security, tax_class, visible_to_client)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, TRUE)
       ON CONFLICT (id) DO NOTHING;`,
      ['slip_hist_sep2026_01', 'user_client_1', 'Maximilian Müller', '2026-09', 5400.0, 3290.45, 1025.10, 1084.45, 'I']
    );

    return inserted;
  },

  async saveEmployeeDraft(payload: Record<string, any>): Promise<PayrollEmployeeRecord> {
    await this.initTables();
    const clientId = String(payload.client_id || '').trim();
    const existingId = payload.id ? String(payload.id).trim() : '';
    const firstName = String(payload.first_name || 'Draft').trim() || 'Draft';
    const lastName = String(payload.last_name || 'Employee').trim() || 'Employee';
    const resumeStep = Math.max(1, Number(payload.resume_step || 1));
    const docSources =
      payload.document_sources && typeof payload.document_sources === 'object'
        ? payload.document_sources
        : {};

    if (existingId) {
      const updated = await this.updateEmployee(existingId, {
        ...payload,
        first_name: firstName,
        last_name: lastName,
      });
      if (updated) {
        const res = await pool.query(
          `UPDATE payroll_employees
           SET onboarding_status = 'DRAFT',
               resume_step = $1,
               document_sources = $2::jsonb,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $3
           RETURNING *`,
          [resumeStep, JSON.stringify(docSources), existingId]
        );
        return res.rows[0];
      }
    }

    const created = await this.createEmployee(
      {
        ...payload,
        client_id: clientId,
        first_name: firstName,
        last_name: lastName,
      },
      { skipSubmission: true }
    );
    const res = await pool.query(
      `UPDATE payroll_employees
       SET onboarding_status = 'DRAFT',
           resume_step = $1,
           document_sources = $2::jsonb,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $3
       RETURNING *`,
      [resumeStep, JSON.stringify(docSources), created.id]
    );
    return res.rows[0];
  },

  checkSofortmeldungDeadline(
    workDateStr: string,
    startTimeStr: string,
    leadHours = 24
  ): { deadlineMet: boolean; earliestStartLabel: string } {
    const now = new Date();
    let effectiveNow = new Date(now.getTime());
    const day = effectiveNow.getDay(); // 0=Sun .. 5=Fri, 6=Sat
    if (day === 5 && effectiveNow.getHours() >= 12) {
      effectiveNow.setDate(effectiveNow.getDate() + 3);
      effectiveNow.setHours(8, 0, 0, 0);
    } else if (day === 6) {
      effectiveNow.setDate(effectiveNow.getDate() + 2);
      effectiveNow.setHours(8, 0, 0, 0);
    } else if (day === 0) {
      effectiveNow.setDate(effectiveNow.getDate() + 1);
      effectiveNow.setHours(8, 0, 0, 0);
    }

    // Add weekday hours
    let remainingHours = leadHours;
    const earliest = new Date(effectiveNow.getTime());
    while (remainingHours > 0) {
      earliest.setHours(earliest.getHours() + 1);
      const d = earliest.getDay();
      if (d !== 0 && d !== 6) {
        remainingHours -= 1;
      }
    }

    const pad = (n: number) => String(n).padStart(2, '0');
    const earliestStartLabel = `${pad(earliest.getDate())}.${pad(earliest.getMonth() + 1)}.${earliest.getFullYear()} ${pad(earliest.getHours())}:${pad(earliest.getMinutes())}`;

    // Parse workDateStr (DD.MM.YYYY or DD/MM/YYYY or YYYY-MM-DD)
    let targetDate: Date | null = null;
    const dmy = workDateStr.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
    const ymd = workDateStr.match(/^(\d{4})[./-](\d{1,2})[./-](\d{1,2})$/);
    if (dmy) {
      targetDate = new Date(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]));
    } else if (ymd) {
      targetDate = new Date(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3]));
    }
    if (!targetDate || Number.isNaN(targetDate.getTime())) {
      return { deadlineMet: true, earliestStartLabel };
    }

    const timeMatch = startTimeStr.match(/(\d{1,2}):(\d{2})(?:\s*(AM|PM))?/i);
    if (timeMatch) {
      let hh = Number(timeMatch[1]);
      const mm = Number(timeMatch[2]);
      const ampm = (timeMatch[3] || '').toUpperCase();
      if (ampm === 'PM' && hh < 12) hh += 12;
      if (ampm === 'AM' && hh === 12) hh = 0;
      targetDate.setHours(hh, mm, 0, 0);
    } else {
      targetDate.setHours(9, 0, 0, 0);
    }

    return {
      deadlineMet: targetDate.getTime() >= earliest.getTime(),
      earliestStartLabel,
    };
  },

  async createImmediateNotification(payload: {
    client_id: string;
    first_name: string;
    last_name: string;
    start_date: string;
    start_time?: string;
    has_sv_number?: boolean;
    sv_number?: string;
    company_number?: string;
    birth_name?: string;
    birth_date?: string;
    birth_place?: string;
    gender?: string;
    nationality?: string;
    street?: string;
    postal_code?: string;
    city?: string;
  }) {
    await this.initTables();
    const { deadlineMet, earliestStartLabel } = this.checkSofortmeldungDeadline(
      payload.start_date,
      payload.start_time || '09:00'
    );

    const emp = await this.createEmployee({
      ...payload,
      job_title: 'Immediate notification',
      employment_type: 'Sofortmeldung',
      history_json: [
        {
          date: payload.start_date || formatTodayGerman(),
          event: `Immediate notification sent (${payload.start_date} ${payload.start_time || ''})`.trim(),
          type: 'IMMEDIATE_NOTIFICATION',
          details: deadlineMet ? 'Deadline met' : 'Short notice (< 24h)',
        },
      ],
    }, { skipSubmission: true });

    const updatedRes = await pool.query(
      `UPDATE payroll_employees
       SET onboarding_status = 'DATA_MISSING',
           resume_step = 1,
           start_time = $1,
           is_immediate_notification = TRUE,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $2
       RETURNING *`,
      [payload.start_time || '09:00', emp.id]
    );
    const updatedEmp: PayrollEmployeeRecord = updatedRes.rows[0];

    const now = new Date();
    const period = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    await this.createSubmission(
      payload.client_id,
      `${payload.first_name} ${payload.last_name}`.trim(),
      'IMMEDIATE_NOTIFICATION',
      period,
      {
        employee_db_id: updatedEmp.id,
        start_date: payload.start_date,
        start_time: payload.start_time || '09:00',
        has_sv_number: Boolean(payload.has_sv_number),
        sv_number: payload.sv_number || '',
        company_number: payload.company_number || '',
        deadline_met: deadlineMet,
      }
    ).catch(() => { });

    return {
      employee: updatedEmp,
      deadlineMet,
      earliestStartLabel,
    };
  },

  async extractEmployeeFieldsFromDocs(
    files: Array<{ docType: string; filePath: string; mimeType: string }>
  ): Promise<{ fields: Record<string, string>; sources: Record<string, string> }> {
    const fields: Record<string, string> = {};
    const sources: Record<string, string> = {};

    const setField = (key: string, val: string | undefined, sourceLabel: string) => {
      const clean = (val || '').trim();
      if (!clean || fields[key]) return;
      fields[key] = clean;
      sources[key] = sourceLabel;
    };

    const normalizeDateToGerman = (d: string, m: string, y: string): string => {
      return `${d.padStart(2, '0')}.${m.padStart(2, '0')}.${y}`;
    };

    const NON_CITY_WORDS = new Set([
      'sex', 'gender', 'male', 'female', 'name', 'date', 'birth', 'issuing', 'expiry',
      'nationality', 'signature', 'resident', 'identity', 'card', 'number', 'united',
      'arab', 'emirates', 'federal', 'authority', 'customs', 'security', 'republic',
      'india', 'pakistan', 'germany', 'deutschland', 'steuer', 'brutto', 'netto',
      'monat', 'jahr', 'seite', 'page', 'herr', 'frau', 'iban', 'bic',
    ]);

    for (const file of files) {
      const label = `from ${file.docType}`;
      try {
        if (file.docType === 'bank_card') {
          const card = await bankAccountService.scanBankCard(file.filePath, file.mimeType);
          setField('iban', card.iban, label);
          if (card.bic) setField('bic', card.bic, label);
        }

        const pages = await ocrService.extractPages(file.filePath, file.mimeType);
        const text = pages.map((p) => p.text).filter(Boolean).join('\n');
        if (!text.trim()) continue;

        const svMatch = text.match(/\b(\d{2}\s?\d{6}\s?[A-Z]\s?\d{3})\b/);
        if (svMatch?.[1]) setField('sv_number', svMatch[1].replace(/\s+/g, ' ').trim(), label);

        const taxIdMatch =
          text.match(/(?:Steuer-?ID|Identifikationsnummer|IdNr)[^\d]*(\d{2}\s?\d{3}\s?\d{3}\s?\d{3})/i) ||
          (file.docType !== 'id_card' ? text.match(/\b(\d{11})\b/) : null);
        if (taxIdMatch?.[1]) setField('tax_id', taxIdMatch[1].replace(/\s+/g, ''), label);

        // Date of Birth: support "Date of Birth: 05/07/2022", "Geburtsdatum: 05.07.2022", or standalone DD.MM.YYYY / DD/MM/YYYY
        const labeledDobMatch = text.match(
          /(?:Date\s*of\s*Birth|Geburtsdatum|Geb\.?-?\s*Datum|Birth\s*Date|DOB)[^\d\n]{0,25}(\d{1,2})[./-](\d{1,2})[./-]((?:19|20)\d{2})/i
        );
        if (labeledDobMatch) {
          setField(
            'birth_date',
            normalizeDateToGerman(labeledDobMatch[1], labeledDobMatch[2], labeledDobMatch[3]),
            label
          );
        } else {
          const genericDobMatch = text.match(/\b(\d{2})[./](\d{2})[./]((?:19\d{2}|20[0-2]\d))\b/);
          if (genericDobMatch) {
            setField(
              'birth_date',
              normalizeDateToGerman(genericDobMatch[1], genericDobMatch[2], genericDobMatch[3]),
              label
            );
          }
        }

        // Nationality: e.g. "Nationality: India", "Nationality; India", or "Staatsangehörigkeit: Deutsch"
        const natMatch = text.match(
          /(?:Nationality|Staatsangehörigkeit|Staatsangehoerigkeit)[ \t]*[:.;]?[ \t]*([A-Za-zÄÖÜäöüß]+(?:[ \t]+[A-Za-zÄÖÜäöüß]+){0,2})/i
        );
        if (natMatch?.[1]) {
          const cleanNat = natMatch[1]
            .replace(/\b(Issuing|Expiry|Date|Sex|Gender|Signature)\b.*$/i, '')
            .trim();
          if (cleanNat.length >= 2) {
            setField('nationality', cleanNat, label);
          }
        }

        // Gender / Sex: e.g. "Sex: M", "Sex: F", "Geschlecht: männlich"
        const sexMatch =
          text.match(/(?:Sex|Gender|Geschlecht)\s*[:.;]?\s*(männlich|weiblich|divers|male|female|M|F|W)\b/i) ||
          (/\bSex\b/i.test(text) ? text.match(/\b(M|F)\s*\n[^\n]*\bSex\b/i) : null);
        if (sexMatch?.[1]) {
          const rawSex = sexMatch[1].toLowerCase();
          if (rawSex === 'm' || rawSex === 'male' || rawSex === 'männlich') {
            setField('gender', 'männlich', label);
          } else if (rawSex === 'f' || rawSex === 'w' || rawSex === 'female' || rawSex === 'weiblich') {
            setField('gender', 'weiblich', label);
          } else if (rawSex === 'divers') {
            setField('gender', 'divers', label);
          }
        }

        // Place of birth
        const pobMatch = text.match(
          /(?:Place\s*of\s*Birth|Geburtsort)\s*[:.]?\s*([A-ZÄÖÜ][A-Za-zÄÖÜäöüß\-]+(?:\s+[A-ZÄÖÜ][A-Za-zÄÖÜäöüß\-]+)?)/i
        );
        if (pobMatch?.[1]) {
          const cleanPob = pobMatch[1].trim();
          if (!NON_CITY_WORDS.has(cleanPob.toLowerCase())) {
            setField('birth_place', cleanPob, label);
          }
        }

        const ibanMatch = text.match(/\b(DE\d{2}[\sA-Z0-9]{18,26})\b/i);
        if (ibanMatch?.[1]) setField('iban', ibanMatch[1].replace(/\s+/g, ' ').trim(), label);

        // Street + house number (German address line)
        const streetMatch = text.match(
          /(?:Anschrift|Adresse|Address|Straße|Strasse)?[:\s]*([A-ZÄÖÜ][a-zäöüß]+(?:straße|str\.|weg|platz|allee|ring|gasse|damm|ufer))\s+(\d{1,4}\s?[a-zA-Z]?)\b/i
        );
        if (streetMatch) {
          setField('street', streetMatch[1].trim(), label);
          setField('house_number', streetMatch[2].trim(), label);
        }

        // Postal code + City: ignore OCR false-positives from ghost dates like "05/07 Sex" -> "05107 Sex"
        const isEmiratesOrForeignId = /UNITED\s+ARAB\s+EMIRATES|Resident\s+Identity\s+Card|\b784-\d{4}-\d{7}-\d\b/i.test(text);
        if (!isEmiratesOrForeignId) {
          const zipMatches = text.matchAll(/\b(\d{5})\s+([A-ZÄÖÜ][a-zäöüß\-]{2,}(?:\s+[A-ZÄÖÜ][a-zäöüß\-]{2,})?)\b/g);
          for (const zm of zipMatches) {
            const candidateZip = zm[1];
            const candidateCity = zm[2].trim();
            const firstWord = candidateCity.split(/\s+/)[0].toLowerCase();
            if (NON_CITY_WORDS.has(firstWord) || NON_CITY_WORDS.has(candidateCity.toLowerCase())) {
              continue;
            }
            setField('postal_code', candidateZip, label);
            setField('city', candidateCity, label);
            break;
          }
        }

        const healthMatch = text.match(/(Techniker Krankenkasse|TK|AOK[^\n,]{0,25}|Barmer|DAK|IKK[^\n,]{0,20}|KKH|Knappschaft)/i);
        if (healthMatch?.[1]) setField('health_fund', healthMatch[1].trim(), label);

        // Full Name on ID Card / Payslip / Contract: e.g. "Name: Nuh Kurickal Burhan Kurickal"
        const fullNameLineMatch = text.match(/(?:^|\n)\s*(?:Full\s*Name|Name|Employee)\s*[:.]+\s*([A-ZÄÖÜ][A-Za-zÄÖÜäöüß\-]+(?:\s+[A-ZÄÖÜ][A-Za-zÄÖÜäöüß\-]+)+)/m);
        if (fullNameLineMatch?.[1]) {
          const tokens = fullNameLineMatch[1]
            .trim()
            .split(/\s+/)
            .filter((t) => /^[A-ZÄÖÜ][A-Za-zÄÖÜäöüß\-]+$/.test(t) && !NON_CITY_WORDS.has(t.toLowerCase()));
          if (tokens.length >= 2) {
            const firstName = tokens[0];
            const lastName = tokens.slice(1).join(' ');
            setField('first_name', firstName, label);
            setField('last_name', lastName, label);
            setField('birth_name', lastName, label);
            setField('account_holder', `${firstName} ${lastName}`, label);
          }
        } else {
          const nameMatch = text.match(/(?:Name|Vorname|Employee)[:\s]+([A-ZÄÖÜ][a-zäöüß]+)\s+([A-ZÄÖÜ][a-zäöüß]+)/);
          if (nameMatch) {
            setField('first_name', nameMatch[1], label);
            setField('last_name', nameMatch[2], label);
            setField('birth_name', nameMatch[2], label);
          }
        }

        if (file.docType === 'contract') {
          const wageMatch = text.match(/(\d{2,4}[.,]\d{2})\s*(?:€|EUR)/i);
          if (wageMatch?.[1]) setField('wage_amount', wageMatch[1], label);
          const hrsMatch = text.match(/(\d{1,2})\s*(?:Stunden|Std\.?|hours)\s*(?:pro Woche|\/Woche|per week)/i);
          if (hrsMatch?.[1]) setField('hours_per_week', hrsMatch[1], label);
        }
      } catch (err: any) {
        console.warn(`[Payroll OCR] ${file.docType} warning:`, err?.message || err);
      }
    }

    return { fields, sources };
  },

  async submitTimesheet(payload: {
    client_id: string;
    period: string;
    mode: 'file' | 'hours';
    hours_json?: Record<string, string>;
    document_id?: string | null;
    filename?: string | null;
  }) {
    await this.initTables();
    const id = `ts_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const res = await pool.query(
      `INSERT INTO payroll_timesheets (
         id, client_id, period, mode, hours_json, document_id, filename, status, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, 'SUBMITTED', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
       RETURNING *`,
      [
        id,
        payload.client_id,
        payload.period,
        payload.mode,
        JSON.stringify(payload.hours_json || {}),
        payload.document_id || null,
        payload.filename || null,
      ]
    );

    await this.createSubmission(
      payload.client_id,
      `Timesheet ${payload.period}`,
      'HOURS_OVERTIME',
      payload.period,
      {
        timesheet_id: id,
        mode: payload.mode,
        hours_json: payload.hours_json || {},
        filename: payload.filename || null,
      }
    ).catch(() => { });

    return res.rows[0];
  },

  async listTimesheets(clientId: string) {
    await this.initTables();
    const res = await pool.query(
      `SELECT * FROM payroll_timesheets WHERE client_id = $1 ORDER BY period DESC, created_at DESC`,
      [clientId]
    );
    return res.rows;
  },

  async getOverview(clientId: string) {
    await this.initTables();
    const employees = await this.listEmployees(clientId);
    const timesheets = await this.listTimesheets(clientId);

    let industry = '';
    let companyNumber = '';
    try {
      const md = await companyMasterDataService.getMasterData(clientId);
      industry = md.masterData.checklist_items['company_info']?.values?.industry || '';
      companyNumber = md.masterData.checklist_items['employer_number']?.values?.employer_number || '';
    } catch {
      // ignore
    }

    const lowerInd = industry.toLowerCase();
    const sofortmeldungRequired =
      !lowerInd ||
      lowerInd.includes('restaurant') ||
      lowerInd.includes('hotel') ||
      lowerInd.includes('gastro') ||
      lowerInd.includes('construction') ||
      lowerInd.includes('bau') ||
      lowerInd.includes('craft') ||
      lowerInd.includes('logistics') ||
      lowerInd.includes('transport');

    const now = new Date();
    const currentPeriod = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const hasCurrentTimesheet = timesheets.some((t: any) => t.period === currentPeriod);

    const actionNeeded: Array<{ type: string; title: string; employee_id?: string }> = [];
    for (const emp of employees) {
      const ob = (emp.onboarding_status || '').toUpperCase();
      if (ob === 'DRAFT') {
        actionNeeded.push({
          type: 'DRAFT',
          title: `Complete draft: ${emp.first_name} ${emp.last_name}`.trim(),
          employee_id: emp.id,
        });
      } else if (ob === 'DATA_MISSING') {
        actionNeeded.push({
          type: 'DATA_MISSING',
          title: `Complete registration: ${emp.first_name} ${emp.last_name}`.trim(),
          employee_id: emp.id,
        });
      }
    }
    if (!hasCurrentTimesheet && employees.some((e) => e.status === 'ACTIVE')) {
      actionNeeded.push({
        type: 'TIMESHEET_DUE',
        title: `Timesheets due by 25th (${currentPeriod})`,
      });
    }

    return {
      employees,
      timesheets,
      sofortmeldungRequired,
      companyNumber,
      industry,
      actionNeeded,
    };
  },
};
