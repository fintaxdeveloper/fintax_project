import crypto from 'crypto';
import { pool } from './pgClient.js';
import { adminService } from './adminService.js';
import { clientOverviewService } from './clientOverviewService.js';

export interface RawClientImportRow {
  name?: string;
  client_number?: string;
  email?: string;
  password?: string;
  legal_form?: string;
  industry?: string;
  street?: string;
  zip_city?: string;
  phone?: string;
  tax_office?: string;
  tax_number?: string;
  team_member?: string;
  comment?: string;
}

export interface ClientImportOptions {
  defaultPassword?: string;
  autoGeneratePasswords?: boolean;
  /** Rows without a client number get the next free number (highest existing number + 1, ...). */
  autoAssignNumbers?: boolean;
}

export type ClientImportPreviewStatus = 'ready' | 'duplicate' | 'invalid';

export interface ClientImportPreviewRow {
  row_index: number;
  status: ClientImportPreviewStatus;
  data: {
    name: string;
    client_number: string;
    email: string;
    password: string;
    legal_form: string;
    industry: string;
    street: string;
    zip_city: string;
    phone: string;
    tax_office: string;
    tax_number: string;
    team_member: string;
    comment: string;
  };
  errors: string[];
  warnings: string[];
  password_source: 'row' | 'default' | 'auto' | 'missing';
}

export interface ClientImportCommitResultRow {
  row_index: number;
  name: string;
  client_number: string;
  email: string;
  status: 'imported' | 'skipped' | 'failed';
  client_id?: string;
  generated_password?: string;
  reason?: string;
}

const MAX_IMPORT_ROWS = 500;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function cleanStr(val: unknown): string {
  return String(val ?? '').trim();
}

function cleanClientNumber(val: unknown): string {
  return cleanStr(val).replace(/^KdNr\s*/i, '').trim();
}

function generateSecurePassword(): string {
  // 12 chars URL-safe base64 + guaranteed complexity without ambiguous punctuation
  const base = crypto.randomBytes(9).toString('base64url').slice(0, 10);
  return `${base}A1`;
}

function normalizeRow(raw: RawClientImportRow) {
  return {
    name: cleanStr(raw?.name),
    client_number: cleanClientNumber(raw?.client_number),
    email: cleanStr(raw?.email).toLowerCase(),
    password: String(raw?.password ?? ''),
    legal_form: cleanStr(raw?.legal_form) || 'GmbH',
    industry: cleanStr(raw?.industry) || 'General',
    street: cleanStr(raw?.street),
    zip_city: cleanStr(raw?.zip_city),
    phone: cleanStr(raw?.phone),
    tax_office: cleanStr(raw?.tax_office),
    tax_number: cleanStr(raw?.tax_number),
    team_member: cleanStr(raw?.team_member) || 'M. Niazi',
    comment: cleanStr(raw?.comment),
  };
}

async function loadExistingKeys(): Promise<{ numbers: Set<string>; emails: Set<string>; loginNumbers: Set<string> }> {
  const [store, usersRes] = await Promise.all([
    clientOverviewService.loadAllRecords(),
    pool.query(`SELECT LOWER(email) AS email, client_number FROM users`),
  ]);

  const numbers = new Set<string>();
  const emails = new Set<string>();

  for (const c of Object.values(store)) {
    const no = cleanClientNumber(c.client_number).toLowerCase();
    if (no) numbers.add(no);
    const em = cleanStr(c.email).toLowerCase();
    if (em) emails.add(em);
  }
  const loginNumbers = new Set<string>();
  for (const u of usersRes.rows || []) {
    const em = cleanStr(u.email).toLowerCase();
    if (em) emails.add(em);
    const no = cleanClientNumber(u.client_number).toLowerCase();
    if (no) loginNumbers.add(no);
  }
  return { numbers, emails, loginNumbers };
}

async function validateRows(
  rawRows: RawClientImportRow[],
  options: ClientImportOptions
): Promise<{
  ok: boolean;
  error?: string;
  rows: ClientImportPreviewRow[];
  summary: { total: number; ready: number; duplicate: number; invalid: number };
}> {
  if (!Array.isArray(rawRows) || rawRows.length === 0) {
    return {
      ok: false,
      error: 'No client rows provided.',
      rows: [],
      summary: { total: 0, ready: 0, duplicate: 0, invalid: 0 },
    };
  }
  if (rawRows.length > MAX_IMPORT_ROWS) {
    return {
      ok: false,
      error: `Maximum ${MAX_IMPORT_ROWS} rows per import batch.`,
      rows: [],
      summary: { total: rawRows.length, ready: 0, duplicate: 0, invalid: 0 },
    };
  }

  const defaultPw = String(options.defaultPassword ?? '');
  const autoGen = Boolean(options.autoGeneratePasswords);
  const existing = await loadExistingKeys();

  const seenNumbers = new Set<string>();
  const seenEmails = new Set<string>();

  // Auto-assign: next free number after the highest numeric client number (existing + in file).
  const assigned: Record<number, string> = {};
  if (options.autoAssignNumbers) {
    const taken = new Set<string>([...existing.numbers, ...existing.loginNumbers]);
    for (const r of rawRows) {
      const no = cleanClientNumber((r as any)?.client_number).toLowerCase();
      if (no) taken.add(no);
    }
    let next = 0;
    for (const n of taken) {
      if (/^\d+$/.test(n)) next = Math.max(next, Number(n));
    }
    rawRows.forEach((r, i) => {
      if (cleanClientNumber((r as any)?.client_number)) return;
      do {
        next += 1;
      } while (taken.has(String(next)));
      taken.add(String(next));
      assigned[i] = String(next);
    });
  }

  const preview: ClientImportPreviewRow[] = rawRows.map((raw, i) => {
    const data = normalizeRow(raw);
    const errors: string[] = [];
    const warnings: string[] = [];
    let isDuplicate = false;

    if (!data.client_number && assigned[i]) {
      data.client_number = assigned[i];
      warnings.push(`Client number ${assigned[i]} will be assigned automatically.`);
    }

    if (!data.name) errors.push('Client name is required.');
    if (!data.client_number) {
      errors.push('Client number is required (add a client_number column or enable "Auto-assign client numbers").');
    }
    if (!data.email) {
      errors.push('Email is required.');
    } else if (!EMAIL_RE.test(data.email)) {
      errors.push(`Invalid email format: ${data.email}`);
    }

    const noKey = data.client_number.toLowerCase();
    if (noKey) {
      if (existing.numbers.has(noKey)) {
        errors.push(`Client number ${data.client_number} already exists.`);
        isDuplicate = true;
      } else if (seenNumbers.has(noKey)) {
        errors.push(`Duplicate client number ${data.client_number} in uploaded file.`);
        isDuplicate = true;
      } else {
        seenNumbers.add(noKey);
      }
    }

    if (data.email && EMAIL_RE.test(data.email)) {
      if (existing.emails.has(data.email)) {
        errors.push(`Email ${data.email} is already registered.`);
        isDuplicate = true;
      } else if (seenEmails.has(data.email)) {
        errors.push(`Duplicate email ${data.email} in uploaded file.`);
        isDuplicate = true;
      } else {
        seenEmails.add(data.email);
      }
    }

    let password_source: ClientImportPreviewRow['password_source'] = 'missing';
    if (data.password.trim().length > 0) {
      if (data.password.trim().length < 8) {
        errors.push('Row password must be at least 8 characters.');
      }
      password_source = 'row';
    } else if (defaultPw.trim().length > 0) {
      if (defaultPw.trim().length < 8) {
        errors.push('Default password must be at least 8 characters.');
      } else {
        password_source = 'default';
      }
    } else if (autoGen) {
      password_source = 'auto';
      warnings.push('Password will be auto-generated on import.');
    } else {
      errors.push('Password missing (provide in file, set default, or enable auto-generate).');
    }

    let status: ClientImportPreviewStatus = 'ready';
    if (errors.length > 0) {
      status = isDuplicate && !errors.some((e) => /required|invalid|missing|at least 8/i.test(e))
        ? 'duplicate'
        : 'invalid';
    }

    return {
      row_index: i + 1,
      status,
      data: { ...data, password: '' }, // never echo raw passwords back in preview
      errors,
      warnings,
      password_source,
    };
  });

  const summary = {
    total: preview.length,
    ready: preview.filter((r) => r.status === 'ready').length,
    duplicate: preview.filter((r) => r.status === 'duplicate').length,
    invalid: preview.filter((r) => r.status === 'invalid').length,
  };

  return { ok: true, rows: preview, summary };
}

export const clientImportService = {
  async preview(rawRows: RawClientImportRow[], options: ClientImportOptions = {}) {
    return validateRows(rawRows, options);
  },

  async commit(
    rawRows: RawClientImportRow[],
    options: ClientImportOptions = {},
    ctx: { adminId?: string; ip?: string } = {}
  ) {
    const validation = await validateRows(rawRows, options);
    if (!validation.ok) return { ok: false, error: validation.error };

    const defaultPw = String(options.defaultPassword ?? '');
    const results: ClientImportCommitResultRow[] = [];

    for (let i = 0; i < validation.rows.length; i++) {
      const checked = validation.rows[i];
      const raw = normalizeRow(rawRows[i] || {});
      if (!raw.client_number && checked.data.client_number) raw.client_number = checked.data.client_number;

      if (checked.status !== 'ready') {
        results.push({
          row_index: checked.row_index,
          name: checked.data.name,
          client_number: checked.data.client_number,
          email: checked.data.email,
          status: 'skipped',
          reason: checked.errors.join(' '),
        });
        continue;
      }

      let generatedPassword: string | undefined;
      let passwordToUse = raw.password;
      if (checked.password_source === 'default') {
        passwordToUse = defaultPw;
      } else if (checked.password_source === 'auto') {
        generatedPassword = generateSecurePassword();
        passwordToUse = generatedPassword;
      }

      try {
        const created = await clientOverviewService.createNewClient(
          {
            name: raw.name,
            client_number: raw.client_number,
            email: raw.email,
            password: passwordToUse,
            legal_form: raw.legal_form,
            industry: raw.industry,
            street: raw.street,
            zip_city: raw.zip_city,
            tax_office: raw.tax_office,
            team_member: raw.team_member,
          },
          ctx
        );

        if (!created.ok || !created.client) {
          results.push({
            row_index: checked.row_index,
            name: raw.name,
            client_number: raw.client_number,
            email: raw.email,
            status: 'failed',
            reason: created.error || 'Failed to create client.',
          });
          continue;
        }

        // Persist optional dossier fields not accepted by createNewClient
        if (raw.phone || raw.tax_number || raw.comment) {
          try {
            await clientOverviewService.updateClientDossier(created.client.client_id, {
              ...(raw.phone ? { contact: { phone: raw.phone } } : {}),
              ...(raw.tax_number ? { tax_info: { tax_number: raw.tax_number } } : {}),
              ...(raw.comment ? { comment: raw.comment } : {}),
            });
          } catch (patchErr) {
            console.warn('[ClientImport] optional dossier fields warning:', patchErr);
          }
        }

        results.push({
          row_index: checked.row_index,
          name: raw.name,
          client_number: raw.client_number,
          email: raw.email,
          status: 'imported',
          client_id: created.client.client_id,
          ...(generatedPassword ? { generated_password: generatedPassword } : {}),
        });
      } catch (err: any) {
        results.push({
          row_index: checked.row_index,
          name: raw.name,
          client_number: raw.client_number,
          email: raw.email,
          status: 'failed',
          reason: err?.message || 'Unexpected error creating client.',
        });
      }
    }

    const summary = {
      total: results.length,
      imported: results.filter((r) => r.status === 'imported').length,
      skipped: results.filter((r) => r.status === 'skipped').length,
      failed: results.filter((r) => r.status === 'failed').length,
    };

    try {
      await adminService.recordAudit(
        ctx.adminId || 'user_admin_1',
        'CLIENT_BULK_IMPORT',
        'CLIENT',
        ctx.ip || '127.0.0.1',
        summary
      );
    } catch {
      // ignore audit failure
    }

    return { ok: true, summary, results };
  },
};
