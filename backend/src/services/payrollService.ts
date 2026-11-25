import { pool } from './pgClient.js';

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
      `);
      payrollTablesInitialized = true;
      console.log('[PostgreSQL] Payroll tables initialized.');
    } catch (err) {
      console.error('[PostgreSQL] Failed to initialize payroll tables:', err);
    }
  },

  // Create a new employee in PostgreSQL (and record a NEW_HIRE submission)
  async createEmployee(payload: Partial<PayrollEmployeeRecord> & { client_id: string; first_name: string; last_name: string }): Promise<PayrollEmployeeRecord> {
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
    return res.rows[0] || null;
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
    ).catch(() => {});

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
};
