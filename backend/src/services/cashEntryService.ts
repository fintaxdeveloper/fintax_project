import { pool } from './pgClient.js';

export interface CashEntryRecord {
  id: string;
  client_id: string;
  title: string;
  category?: string | null;
  description?: string | null;
  amount: number;
  is_income: boolean;
  is_gross: boolean;
  vat_rate?: string | null;
  entry_date: string; // ISO string or YYYY-MM-DD
  month: number; // 1-12
  year: number;
  receipt_document_id?: string | null;
  receipt_filename?: string | null;
  created_at: string;
}

let cashTablesInitialized = false;

export const cashEntryService = {
  async initTables() {
    if (cashTablesInitialized) return;
    try {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS cash_entries (
          id VARCHAR(64) PRIMARY KEY,
          client_id VARCHAR(64) NOT NULL,
          title VARCHAR(255) NOT NULL,
          category VARCHAR(120),
          description TEXT,
          amount NUMERIC(12, 2) NOT NULL,
          is_income BOOLEAN NOT NULL DEFAULT TRUE,
          is_gross BOOLEAN NOT NULL DEFAULT TRUE,
          vat_rate VARCHAR(16),
          entry_date VARCHAR(40) NOT NULL,
          month INTEGER NOT NULL,
          year INTEGER NOT NULL,
          receipt_document_id VARCHAR(64),
          receipt_filename VARCHAR(255),
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        );

        CREATE INDEX IF NOT EXISTS idx_cash_entries_client_period
          ON cash_entries (client_id, year, month);
      `);
      cashTablesInitialized = true;
      console.log('[PostgreSQL] cash_entries table initialized.');
    } catch (err) {
      console.error('[PostgreSQL] Failed to initialize cash_entries table:', err);
    }
  },

  async listEntries(
    clientId: string,
    month?: number,
    year?: number
  ): Promise<CashEntryRecord[]> {
    await this.initTables();
    const params: any[] = [clientId];
    let query = `
      SELECT id, client_id, title, category, description,
             amount::float8 AS amount, is_income, is_gross, vat_rate,
             entry_date, month, year, receipt_document_id, receipt_filename, created_at
      FROM cash_entries
      WHERE client_id = $1
    `;
    if (month !== undefined && !Number.isNaN(month)) {
      params.push(month);
      query += ` AND month = $${params.length}`;
    }
    if (year !== undefined && !Number.isNaN(year)) {
      params.push(year);
      query += ` AND year = $${params.length}`;
    }
    query += ` ORDER BY created_at DESC`;
    const res = await pool.query(query, params);
    return res.rows;
  },

  async createEntry(payload: {
    client_id: string;
    title: string;
    category?: string;
    description?: string;
    amount: number;
    is_income: boolean;
    is_gross?: boolean;
    vat_rate?: string;
    entry_date?: string;
    month?: number;
    year?: number;
    receipt_document_id?: string;
    receipt_filename?: string;
  }): Promise<CashEntryRecord> {
    await this.initTables();
    const id = `cash_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = new Date();
    const parsedDate = payload.entry_date ? new Date(payload.entry_date) : now;
    const validDate = Number.isNaN(parsedDate.getTime()) ? now : parsedDate;
    const month = payload.month && payload.month >= 1 && payload.month <= 12
      ? payload.month
      : validDate.getMonth() + 1;
    const year = payload.year && payload.year >= 2000
      ? payload.year
      : validDate.getFullYear();

    const res = await pool.query(
      `INSERT INTO cash_entries (
         id, client_id, title, category, description, amount,
         is_income, is_gross, vat_rate, entry_date, month, year,
         receipt_document_id, receipt_filename, created_at
       ) VALUES (
         $1, $2, $3, $4, $5, $6,
         $7, $8, $9, $10, $11, $12,
         $13, $14, CURRENT_TIMESTAMP
       )
       RETURNING id, client_id, title, category, description,
                 amount::float8 AS amount, is_income, is_gross, vat_rate,
                 entry_date, month, year, receipt_document_id, receipt_filename, created_at`,
      [
        id,
        payload.client_id,
        payload.title.trim(),
        payload.category?.trim() || null,
        payload.description?.trim() || null,
        Number(payload.amount),
        Boolean(payload.is_income),
        payload.is_gross !== false,
        payload.vat_rate?.trim() || null,
        validDate.toISOString(),
        month,
        year,
        payload.receipt_document_id?.trim() || null,
        payload.receipt_filename?.trim() || null,
      ]
    );
    return res.rows[0];
  },

  async deleteEntry(id: string, clientId?: string): Promise<boolean> {
    await this.initTables();
    const res = clientId
      ? await pool.query(
          `DELETE FROM cash_entries WHERE id = $1 AND client_id = $2 RETURNING id`,
          [id, clientId]
        )
      : await pool.query(`DELETE FROM cash_entries WHERE id = $1 RETURNING id`, [id]);
    return res.rows.length > 0;
  },
};
