import { pool } from './pgClient.js';

export type FinTaxInvoiceStatus = 'OPEN' | 'OVERDUE' | 'REMINDER' | 'PAID';

export interface FinTaxInvoiceRecord {
  id: string;
  client_id: string;
  invoice_number: string;
  title: string;
  service_description?: string;
  amount: number;
  currency: string;
  invoice_date: string; // YYYY-MM-DD
  due_date: string;     // YYYY-MM-DD
  is_paid: boolean;
  paid_at?: string | null;
  paid_by?: string | null;
  pdf_path?: string | null;
  push_notified_overdue?: boolean;
  push_notified_reminder?: boolean;
  /** DRAFT (not visible to the client) | SENT | CREDITED | CANCELLED | OFFSET. Paid = is_paid. */
  record_status?: string | null;
  /** 0 none, 1 payment reminder, 2 dunning 1, 3 dunning 2, 4 dunning 3, 5 sent to collection */
  dunning_stage?: number | null;
  created_at?: string;
  updated_at?: string;
  /** Sum of the part payments recorded by FinTax */
  paid_amount?: number;
  /** Still to pay (0 when paid or closed) */
  remaining_amount?: number;
  payments?: InvoicePayment[];
  /** open "I have paid" notice from the client (status NEW), if any */
  payment_notice?: PaymentNotice | null;
}

/** One (part) payment the client made on an invoice, recorded by FinTax staff. */
export interface InvoicePayment {
  id: string;
  invoice_id: string;
  amount: number;
  paid_on: string; // YYYY-MM-DD
  note?: string | null;
  created_by?: string | null;
  created_at?: string;
  /** same id for the parts of one client payment spread over several invoices */
  batch_id?: string | null;
}

/** "I have paid": the client tells FinTax about a transfer; staff check the bank and record it. */
export interface PaymentNotice {
  id: string;
  invoice_id: string;
  client_id: string;
  amount: number;
  paid_on: string; // YYYY-MM-DD
  note?: string | null;
  status: 'NEW' | 'RECORDED' | 'DISMISSED';
  created_at?: string;
}

/** One line of a client's account (ledger): invoices add (debit), payments reduce (credit). */
export interface LedgerEntry {
  date: string; // YYYY-MM-DD
  kind: 'INVOICE' | 'PAYMENT' | 'MARKED_PAID' | 'CREDITED' | 'CANCELLED' | 'OFFSET';
  text_de: string;
  text_en: string;
  invoice_numbers: string[];
  invoice_ids: string[];
  note?: string | null;
  debit: number;
  credit: number;
  balance: number;
  payment_ids?: string[];
}

export interface ClientLedger {
  client_id: string;
  currency: string;
  total_debit: number;
  total_credit: number;
  balance: number;
  open_invoices: number;
  entries: LedgerEntry[];
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export type AdminInvoiceStatus = 'DRAFT' | 'OPEN' | 'OVERDUE' | 'DUNNING' | 'PAID' | 'CREDITED' | 'CANCELLED' | 'OFFSET';

export const DUNNING_STAGE_KEYS = ['', 'PAYMENT_REMINDER', 'DUNNING_1', 'DUNNING_2', 'DUNNING_3', 'COLLECTION'] as const;

/** Days after the due date when the next dunning stage is suggested (Settings). Override: INVOICE_DUNNING_DAYS="7,14,28,42,56" */
export function invoiceSettings() {
  const parsed = String(process.env.INVOICE_DUNNING_DAYS || '')
    .split(',')
    .map((x) => parseInt(x.trim(), 10))
    .filter((n) => Number.isFinite(n) && n >= 0);
  const days = parsed.length === 5 ? parsed : [7, 14, 28, 42, 56];
  const flagN = parseInt(String(process.env.INVOICE_FLAG_OVERDUE_COUNT || ''), 10);
  return {
    stage_days: { 1: days[0], 2: days[1], 3: days[2], 4: days[3], 5: days[4] } as Record<number, number>,
    flag_overdue_count: Number.isFinite(flagN) && flagN > 0 ? flagN : 2,
  };
}

export interface AdminInvoiceView extends FinTaxInvoiceRecord {
  admin_status: AdminInvoiceStatus;
  dunning_stage: number;
  dunning_stage_key: string;
  days_overdue: number;
  next_stage: number | null;
  next_stage_key: string | null;
  next_stage_day: number | null;
  next_stage_due: boolean;
  client_name?: string;
  client_number?: string;
  /** a PDF uploaded by FinTax replaces the generated invoice PDF */
  has_attachment?: boolean;
  attachment_name?: string | null;
}

const CLOSED_STATUSES = ['CREDITED', 'CANCELLED', 'OFFSET'];

export interface FinTaxInvoiceView extends FinTaxInvoiceRecord {
  status: FinTaxInvoiceStatus;
  days_overdue: number;
  due_in_days: number;
  due_badge_de: string;
  due_badge_en: string;
  badge_color_hex: string;
  status_banner_de?: string;
  status_banner_en?: string;
  // ---- fields read by the client app ----
  /** App tab: OPEN | OVERDUE (incl. payment reminder) | REMINDER (dunning 1–3) | PAID | OTHER (credited/cancelled/offset) */
  computed_status: 'OPEN' | 'OVERDUE' | 'REMINDER' | 'PAID' | 'OTHER';
  overdue_days: number;
  badge_label_de: string;
  badge_label_en: string;
  badge_bg_color: string;
  badge_text_color: string;
  alert_banner_de?: string;
  alert_banner_en?: string;
  alert_banner_type?: 'amber' | 'red' | 'green' | 'grey';
  dunning_stage_label_de?: string;
  dunning_stage_label_en?: string;
  /** Bank details for "Pay now" (from settings / .env) */
  payment?: PaymentDetails;
}

export interface PaymentDetails {
  recipient: string;
  iban: string;
  bic: string;
  bank: string;
}

/** FinTax bank account for client payments – set in backend/.env (no hard-coded account). */
export function paymentDetails(): PaymentDetails {
  return {
    recipient: String(process.env.FINTAX_PAYEE_NAME || 'FinTax').trim(),
    iban: String(process.env.FINTAX_IBAN || '').trim(),
    bic: String(process.env.FINTAX_BIC || '').trim(),
    bank: String(process.env.FINTAX_BANK_NAME || '').trim(),
  };
}

function fmtDmy(raw: any): string {
  const d = raw ? new Date(raw) : null;
  if (!d || isNaN(d.getTime())) return '';
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
}

function money(n: number): string {
  return `${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
}

export interface FinTaxInvoicesSummary {
  still_to_pay: number;
  currency: string;
  open_count: number;
  overdue_count: number;
  reminder_count: number;
  paid_count: number;
  action_needed_count: number;
  top_notification?: {
    id: string;
    invoice_number: string;
    amount: number;
    title_de: string;
    title_en: string;
    text_de: string;
    text_en: string;
    time_badge_de: string;
    time_badge_en: string;
  } | null;
  invoices: FinTaxInvoiceView[];
  action_needed_invoices: FinTaxInvoiceView[];
}

function sumPayments(list?: InvoicePayment[] | null): number {
  return round2((list || []).reduce((t, p) => t + Number(p.amount || 0), 0));
}

let tableInitialized = false;

export const fintaxInvoiceService = {
  async initTables(): Promise<void> {
    if (tableInitialized) return;
    try {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS fintax_invoices (
          id VARCHAR(64) PRIMARY KEY,
          client_id VARCHAR(64) NOT NULL,
          invoice_number VARCHAR(64) NOT NULL,
          title VARCHAR(255) NOT NULL,
          service_description TEXT,
          amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
          currency VARCHAR(10) NOT NULL DEFAULT 'EUR',
          invoice_date DATE NOT NULL,
          due_date DATE NOT NULL,
          is_paid BOOLEAN NOT NULL DEFAULT FALSE,
          paid_at TIMESTAMP,
          paid_by VARCHAR(64),
          pdf_path VARCHAR(255),
          push_notified_overdue BOOLEAN NOT NULL DEFAULT FALSE,
          push_notified_reminder BOOLEAN NOT NULL DEFAULT FALSE,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_fintax_inv_client ON fintax_invoices(client_id);
        CREATE INDEX IF NOT EXISTS idx_fintax_inv_num ON fintax_invoices(invoice_number);
        ALTER TABLE fintax_invoices ADD COLUMN IF NOT EXISTS record_status VARCHAR(20) DEFAULT 'SENT';
        ALTER TABLE fintax_invoices ADD COLUMN IF NOT EXISTS dunning_stage INT DEFAULT 0;
        ALTER TABLE fintax_invoices ADD COLUMN IF NOT EXISTS sent_at TIMESTAMP;
        ALTER TABLE fintax_invoices ADD COLUMN IF NOT EXISTS dunning_changed_at TIMESTAMP;
        ALTER TABLE fintax_invoices ADD COLUMN IF NOT EXISTS created_by VARCHAR(64);
        ALTER TABLE fintax_invoices ADD COLUMN IF NOT EXISTS attachment_name VARCHAR(255);
        CREATE TABLE IF NOT EXISTS fintax_invoice_payments (
          id VARCHAR(64) PRIMARY KEY,
          invoice_id VARCHAR(64) NOT NULL,
          amount NUMERIC(12,2) NOT NULL,
          paid_on DATE NOT NULL,
          note TEXT,
          created_by VARCHAR(64),
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_fintax_inv_pay_invoice ON fintax_invoice_payments(invoice_id);
        ALTER TABLE fintax_invoice_payments ADD COLUMN IF NOT EXISTS batch_id VARCHAR(64);
        CREATE TABLE IF NOT EXISTS fintax_payment_notices (
          id VARCHAR(64) PRIMARY KEY,
          invoice_id VARCHAR(64) NOT NULL,
          client_id VARCHAR(64) NOT NULL,
          amount NUMERIC(12,2) NOT NULL,
          paid_on DATE NOT NULL,
          note TEXT,
          status VARCHAR(20) NOT NULL DEFAULT 'NEW',
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          handled_by VARCHAR(64),
          handled_at TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_fintax_pay_notice_invoice ON fintax_payment_notices(invoice_id);
      `);
      tableInitialized = true;
    } catch (err: any) {
      console.warn('[FinTaxInvoiceService] Table init warning:', err?.message);
    }
  },

  computeStatus(inv: FinTaxInvoiceRecord, now = new Date()): FinTaxInvoiceView {
    const amt = Number(inv.amount || 0);
    const paidAmount = round2(Number(inv.paid_amount || 0));
    const isClosedRec = CLOSED_STATUSES.includes(String(inv.record_status || 'SENT').toUpperCase());
    const remaining = inv.is_paid || isClosedRec ? 0 : round2(Math.max(amt - paidAmount, 0));
    const dueDate = new Date(inv.due_date);
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const dueMidnight = new Date(dueDate.getFullYear(), dueDate.getMonth(), dueDate.getDate());
    
    // Difference in whole calendar days (positive = overdue)
    const diffMs = today.getTime() - dueMidnight.getTime();
    const diffDays = Math.round(diffMs / (1000 * 60 * 60 * 24));

    let status: FinTaxInvoiceStatus = 'OPEN';
    let daysOverdue = 0;
    let dueInDays = 0;
    let dueBadgeDe = '';
    let dueBadgeEn = '';
    let badgeColorHex = '#0284C7'; // Blue default
    let statusBannerDe: string | undefined;
    let statusBannerEn: string | undefined;

    const recordStatus = String(inv.record_status || 'SENT').toUpperCase();
    const stage = Number(inv.dunning_stage || 0);
    if (CLOSED_STATUSES.includes(recordStatus)) {
      // Credited / cancelled / offset: no longer open (shown as such in the app)
      status = 'PAID';
      const de: Record<string, string> = { CREDITED: 'Gutgeschrieben', CANCELLED: 'Storniert', OFFSET: 'Verrechnet' };
      const en: Record<string, string> = { CREDITED: 'Credited', CANCELLED: 'Cancelled', OFFSET: 'Offset' };
      dueBadgeDe = de[recordStatus];
      dueBadgeEn = en[recordStatus];
      badgeColorHex = '#64748B';
    } else if (inv.is_paid) {
      status = 'PAID';
      dueBadgeDe = 'Bezahlt';
      dueBadgeEn = 'Paid';
      badgeColorHex = '#10B981'; // Green
      statusBannerDe = 'Diese Rechnung wurde beglichen. Vielen Dank!';
      statusBannerEn = 'This invoice has been paid. Thank you!';
    } else if (diffDays <= 0) {
      status = 'OPEN';
      dueInDays = Math.abs(diffDays);
      if (dueInDays === 0) {
        dueBadgeDe = 'Heute fällig';
        dueBadgeEn = 'Due today';
        badgeColorHex = '#F59E0B'; // Amber
      } else {
        dueBadgeDe = `Fällig in ${dueInDays} ${dueInDays === 1 ? 'Tag' : 'Tagen'}`;
        dueBadgeEn = `Due in ${dueInDays} ${dueInDays === 1 ? 'day' : 'days'}`;
        badgeColorHex = dueInDays <= 3 ? '#F59E0B' : '#0284C7';
      }
    } else if (stage > 0) {
      // Dunning stage set by staff: Open; Overdue (= payment reminder); Dunning 1/2/3; collection shown as last dunning
      // App mapping: payment reminder is shown as Overdue, dunning 1–3 / collection as dunning
      status = stage === 1 ? 'OVERDUE' : 'REMINDER';
      daysOverdue = Math.max(diffDays, 0);
      const stageDe = ['', 'Zahlungserinnerung', 'Mahnung 1', 'Mahnung 2', 'Mahnung 3', 'Mahnung 3 (Inkasso angekündigt)'][Math.min(stage, 5)];
      const stageEn = ['', 'Payment reminder', 'Dunning 1', 'Dunning 2', 'Dunning 3', 'Dunning 3 (collection announced)'][Math.min(stage, 5)];
      dueBadgeDe = `${stageDe} · ${daysOverdue} Tage überfällig`;
      dueBadgeEn = `${stageEn} · ${daysOverdue} days overdue`;
      badgeColorHex = stage === 1 ? '#F59E0B' : '#DC2626';
      statusBannerDe = `${stageDe}: Die Rechnung ist überfällig. Bitte zahlen Sie umgehend.`;
      statusBannerEn = `${stageEn}: the invoice is overdue. Please pay immediately.`;
    } else if (diffDays >= 1) {
      status = 'OVERDUE';
      daysOverdue = diffDays;
      dueBadgeDe = `${daysOverdue} ${daysOverdue === 1 ? 'Tag' : 'Tage'} überfällig`;
      dueBadgeEn = `${daysOverdue} ${daysOverdue === 1 ? 'day' : 'days'} overdue`;
      badgeColorHex = '#F59E0B'; // Amber
      statusBannerDe = 'Die Zahlungsfrist ist abgelaufen. Bitte überweisen Sie den Betrag. Falls sich Ihre Zahlung überschnitten hat, ist nichts weiter zu tun.';
      statusBannerEn = 'The payment deadline has passed. Please transfer the amount. If your payment crossed with this, no action is needed.';
    }

    // ---- app view: tab, badge colours and banner ----
    const isClosed = CLOSED_STATUSES.includes(recordStatus);
    let computed: FinTaxInvoiceView['computed_status'] = status;
    let bannerType: FinTaxInvoiceView['alert_banner_type'];
    let bg = '#1E3A5F';
    let fg = '#93C5FD';
    let badgeDe = dueBadgeDe;
    let badgeEn = dueBadgeEn;
    let bannerDe = statusBannerDe;
    let bannerEn = statusBannerEn;
    const stageDe = ['', 'Zahlungserinnerung', 'Mahnung 1', 'Mahnung 2', 'Mahnung 3', 'Letzte Mahnung'][Math.min(Math.max(stage, 0), 5)];
    const stageEn = ['', 'Payment reminder', 'Dunning 1', 'Dunning 2', 'Dunning 3', 'Final reminder'][Math.min(Math.max(stage, 0), 5)];
    if (isClosed) {
      computed = 'OTHER';
      bg = '#1F3B2D';
      fg = '#6EE7B7';
      bannerType = 'grey';
      bannerDe = `Diese Rechnung ist ${dueBadgeDe.toLowerCase()}. Es ist nichts zu zahlen.`;
      bannerEn = `This invoice is ${dueBadgeEn.toLowerCase()}. Nothing to pay.`;
    } else if (inv.is_paid) {
      const paidOn = fmtDmy(inv.paid_at);
      badgeDe = paidOn ? `bezahlt am ${paidOn}` : 'bezahlt';
      badgeEn = paidOn ? `paid on ${paidOn}` : 'paid';
      bg = '#14532D';
      fg = '#86EFAC';
      bannerType = 'green';
      bannerDe = 'Zahlung erhalten. Vielen Dank!';
      bannerEn = 'Payment received. Thank you!';
    } else if (stage >= 2) {
      computed = 'REMINDER';
      bg = '#7F1D1D';
      fg = '#FCA5A5';
      bannerType = 'red';
      badgeDe = `${stageDe} · ${daysOverdue} Tage überfällig`;
      badgeEn = `${stageEn} · ${daysOverdue} days overdue`;
      bannerDe = `${stageDe}: Bitte zahlen Sie den Betrag umgehend.`;
      bannerEn = `${stageEn}: please pay the amount immediately.`;
    } else if (stage === 1 || status === 'OVERDUE') {
      computed = 'OVERDUE';
      bg = '#78350F';
      fg = '#FCD34D';
      bannerType = 'amber';
      if (stage === 1) {
        badgeDe = `${stageDe} · ${daysOverdue} Tage überfällig`;
        badgeEn = `${stageEn} · ${daysOverdue} days overdue`;
      }
      bannerDe = 'Die Zahlungsfrist ist abgelaufen. Bitte überweisen Sie den Betrag. Falls sich Ihre Zahlung überschnitten hat, ist nichts weiter zu tun.';
      bannerEn = 'The payment deadline has passed. Please transfer the amount. If your payment crossed with this, no action is needed.';
    } else {
      computed = 'OPEN';
      if (dueInDays <= 3) {
        bg = '#78350F';
        fg = '#FCD34D';
      } else {
        bg = '#334155';
        fg = '#CBD5E1';
      }
      badgeDe = dueInDays === 0 ? 'heute fällig' : `fällig in ${dueInDays} ${dueInDays === 1 ? 'Tag' : 'Tagen'}`;
      badgeEn = dueInDays === 0 ? 'due today' : `due in ${dueInDays} ${dueInDays === 1 ? 'day' : 'days'}`;
      bannerDe = undefined;
      bannerEn = undefined;
    }

    // Client reported a transfer that FinTax has not booked yet.
    const notice = inv.payment_notice;
    if (!isClosed && !inv.is_paid && notice && notice.status === 'NEW') {
      const nDe = `Ihre Zahlung über ${money(Number(notice.amount))} (${fmtDmy(notice.paid_on)}) ist gemeldet und wird von FinTax geprüft.`;
      const nEn = `Your payment of ${money(Number(notice.amount))} (${fmtDmy(notice.paid_on)}) has been reported and is being checked by FinTax.`;
      bannerDe = bannerDe ? `${nDe} ${bannerDe}` : nDe;
      bannerEn = bannerEn ? `${nEn} ${bannerEn}` : nEn;
      if (!bannerType || bannerType === 'red') bannerType = 'amber';
    }

    // Part payment received, rest still open: say so in the banner (amounts in EUR).
    if (!isClosed && !inv.is_paid && paidAmount > 0) {
      const partDe = `Teilzahlung erhalten: ${money(paidAmount)} von ${money(amt)}. Noch offen: ${money(remaining)}.`;
      const partEn = `Part payment received: ${money(paidAmount)} of ${money(amt)}. Still open: ${money(remaining)}.`;
      bannerDe = bannerDe ? `${partDe} ${bannerDe}` : partDe;
      bannerEn = bannerEn ? `${partEn} ${bannerEn}` : partEn;
      if (!bannerType) bannerType = 'amber';
    }

    return {
      ...inv,
      amount: amt,
      paid_amount: paidAmount,
      remaining_amount: remaining,
      payments: inv.payments || [],
      payment_notice: inv.payment_notice || null,
      status,
      days_overdue: daysOverdue,
      due_in_days: dueInDays,
      due_badge_de: dueBadgeDe,
      due_badge_en: dueBadgeEn,
      badge_color_hex: badgeColorHex,
      status_banner_de: statusBannerDe,
      status_banner_en: statusBannerEn,
      computed_status: computed,
      overdue_days: daysOverdue,
      badge_label_de: badgeDe,
      badge_label_en: badgeEn,
      badge_bg_color: bg,
      badge_text_color: fg,
      alert_banner_de: bannerDe,
      alert_banner_en: bannerEn,
      alert_banner_type: bannerType,
      dunning_stage_label_de: stage > 0 ? stageDe : undefined,
      dunning_stage_label_en: stage > 0 ? stageEn : undefined,
      payment: paymentDetails(),
    };
  },

  async seedDemoInvoicesIfEmpty(clientId: string): Promise<void> {
    await this.initTables();
    try {
      const res = await pool.query('SELECT COUNT(*) FROM fintax_invoices WHERE client_id = $1', [clientId]);
      const count = parseInt(res.rows[0]?.count || '0', 10);
      if (count > 0) return;

      const now = new Date();
      const yr = now.getFullYear();
      const pad = (n: number) => String(n).padStart(2, '0');
      const fmtIso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

      // Date calculations matching the mock screenshots:
      // Overdue (4 days overdue):
      const dOverdueDue = new Date(now.getTime() - 4 * 24 * 3600 * 1000);
      const dOverdueInv = new Date(dOverdueDue.getTime() - 14 * 24 * 3600 * 1000);

      // Reminder (13 days overdue):
      const dReminderDue = new Date(now.getTime() - 13 * 24 * 3600 * 1000);
      const dReminderInv = new Date(dReminderDue.getTime() - 14 * 24 * 3600 * 1000);

      // Open (due in 3 days):
      const dOpen3Due = new Date(now.getTime() + 3 * 24 * 3600 * 1000);
      const dOpen3Inv = new Date(now.getTime() - 11 * 24 * 3600 * 1000);

      // Open (due in 10 days):
      const dOpen10Due = new Date(now.getTime() + 10 * 24 * 3600 * 1000);
      const dOpen10Inv = new Date(now.getTime() - 4 * 24 * 3600 * 1000);

      // Paid invoice:
      const dPaidDue = new Date(now.getTime() - 40 * 24 * 3600 * 1000);
      const dPaidInv = new Date(dPaidDue.getTime() - 14 * 24 * 3600 * 1000);

      const demoList = [
        {
          id: `inv_${clientId}_104`,
          invoice_number: `R-${yr}-104`,
          title: `Annual accounts ${yr - 1}, partial invoice`,
          service_description: `Jahresabschluss ${yr - 1} & Steuererklärungen (Abschlagsrechnung)`,
          amount: 1190.00,
          invoice_date: fmtIso(dReminderInv),
          due_date: fmtIso(dReminderDue),
          is_paid: false,
        },
        {
          id: `inv_${clientId}_118`,
          invoice_number: `R-${yr}-118`,
          title: 'Bookkeeping October 2026',
          service_description: 'Monatliche Finanzbuchhaltung (FiBu) & DATEV-Prüfung Oktober 2026',
          amount: 476.00,
          invoice_date: fmtIso(dOverdueInv),
          due_date: fmtIso(dOverdueDue),
          is_paid: false,
        },
        {
          id: `inv_${clientId}_129`,
          invoice_number: `R-${yr}-129`,
          title: 'Payroll November 2026 (4 employees)',
          service_description: 'Lohnabrechnung & SV-Meldungen November 2026 für 4 Mitarbeiter',
          amount: 142.80,
          invoice_date: fmtIso(dOpen3Inv),
          due_date: fmtIso(dOpen3Due),
          is_paid: false,
        },
        {
          id: `inv_${clientId}_131`,
          invoice_number: `R-${yr}-131`,
          title: 'Bookkeeping November 2026',
          service_description: 'Monatliche Finanzbuchhaltung (FiBu) November 2026',
          amount: 476.00,
          invoice_date: fmtIso(dOpen10Inv),
          due_date: fmtIso(dOpen10Due),
          is_paid: false,
        },
        {
          id: `inv_${clientId}_095`,
          invoice_number: `R-${yr}-095`,
          title: 'Bookkeeping September 2026',
          service_description: 'Monatliche Finanzbuchhaltung (FiBu) September 2026',
          amount: 476.00,
          invoice_date: fmtIso(dPaidInv),
          due_date: fmtIso(dPaidDue),
          is_paid: true,
          paid_at: fmtIso(new Date(dPaidDue.getTime() - 2 * 24 * 3600 * 1000)),
        },
      ];

      for (const d of demoList) {
        await pool.query(
          `INSERT INTO fintax_invoices (
            id, client_id, invoice_number, title, service_description, amount, currency, invoice_date, due_date, is_paid, paid_at
          ) VALUES ($1, $2, $3, $4, $5, $6, 'EUR', $7, $8, $9, $10)
          ON CONFLICT (id) DO NOTHING`,
          [
            d.id,
            clientId,
            d.invoice_number,
            d.title,
            d.service_description,
            d.amount,
            d.invoice_date,
            d.due_date,
            d.is_paid,
            d.paid_at || null,
          ]
        );
      }
    } catch (e: any) {
      console.warn('[FinTaxInvoiceService] Seed demo invoices error:', e?.message);
    }
  },

  async getInvoicesSummaryForClient(clientId: string): Promise<FinTaxInvoicesSummary> {
    await this.initTables();
    // No automatic demo invoices any more (real data only). Drafts are not visible to the client.

    const res = await pool.query(
      `SELECT id, client_id, invoice_number, title, service_description, amount, currency,
              to_char(invoice_date, 'YYYY-MM-DD') AS invoice_date,
              to_char(due_date, 'YYYY-MM-DD') AS due_date,
              is_paid, paid_at, paid_by, pdf_path,
              push_notified_overdue, push_notified_reminder, record_status, dunning_stage
       FROM fintax_invoices
       WHERE client_id = $1 AND COALESCE(record_status, 'SENT') <> 'DRAFT'
       ORDER BY due_date ASC`,
      [clientId]
    );
    const payMap = await this.paymentsFor(res.rows.map((r: any) => r.id));
    const noticeMap = await this.openNoticesFor(res.rows.map((r: any) => r.id));

    const now = new Date();
    const invoices: FinTaxInvoiceView[] = res.rows.map((row: any) =>
      this.computeStatus(
        {
          id: row.id,
          client_id: row.client_id,
          invoice_number: row.invoice_number,
          title: row.title,
          service_description: row.service_description || undefined,
          amount: parseFloat(row.amount),
          currency: row.currency || 'EUR',
          invoice_date: row.invoice_date,
          due_date: row.due_date,
          is_paid: Boolean(row.is_paid),
          paid_at: row.paid_at,
          paid_by: row.paid_by,
          pdf_path: row.pdf_path,
          push_notified_overdue: row.push_notified_overdue,
          push_notified_reminder: row.push_notified_reminder,
          record_status: row.record_status,
          dunning_stage: row.dunning_stage,
          payments: payMap.get(row.id) || [],
          paid_amount: sumPayments(payMap.get(row.id)),
          payment_notice: noticeMap.get(row.id) || null,
        },
        now
      )
    );

    let stillToPay = 0;
    let openCount = 0;
    let overdueCount = 0;
    let reminderCount = 0;
    let paidCount = 0;
    const actionNeeded: FinTaxInvoiceView[] = [];

    for (const inv of invoices) {
      if (inv.status === 'PAID') {
        if (!CLOSED_STATUSES.includes(String(inv.record_status || '').toUpperCase())) paidCount++;
      } else {
        stillToPay += Number(inv.remaining_amount ?? inv.amount);
        if (inv.status === 'OPEN') {
          openCount++;
        } else if (inv.status === 'OVERDUE') {
          overdueCount++;
          actionNeeded.push(inv);
        } else if (inv.status === 'REMINDER') {
          reminderCount++;
          actionNeeded.push(inv);
        }
      }
    }

    stillToPay = Math.round(stillToPay * 100) / 100;

    // Latest notice for the top card: the most urgent unpaid invoice (highest dunning stage, then most overdue)
    let topNotif: FinTaxInvoicesSummary['top_notification'] = null;
    const urgentInv = [...actionNeeded].sort(
      (a, b) => Number(b.dunning_stage || 0) - Number(a.dunning_stage || 0) || b.days_overdue - a.days_overdue
    )[0];
    if (urgentInv) {
      const stage = Number(urgentInv.dunning_stage || 0);
      const amt = money(Number(urgentInv.remaining_amount ?? urgentInv.amount));
      const textDe =
        stage > 0
          ? `${urgentInv.dunning_stage_label_de} zur Rechnung ${urgentInv.invoice_number}: bitte zahlen Sie ${amt} umgehend.`
          : `Rechnung ${urgentInv.invoice_number} ist überfällig: bitte überweisen Sie ${amt}.`;
      const textEn =
        stage > 0
          ? `${urgentInv.dunning_stage_label_en} for invoice ${urgentInv.invoice_number}: please pay ${amt} immediately.`
          : `Invoice ${urgentInv.invoice_number} is overdue: please transfer ${amt}.`;
      topNotif = {
        id: urgentInv.id,
        invoice_number: urgentInv.invoice_number,
        amount: urgentInv.amount,
        title_de: textDe,
        title_en: textEn,
        text_de: textDe,
        text_en: textEn,
        time_badge_de: 'FinTax',
        time_badge_en: 'FinTax',
      };
    }
    const otherCount = invoices.filter((i) => i.computed_status === 'OTHER').length;

    return {
      still_to_pay: stillToPay,
      currency: 'EUR',
      open_count: openCount,
      overdue_count: overdueCount,
      reminder_count: reminderCount,
      paid_count: paidCount,
      action_needed_count: actionNeeded.length,
      top_notification: topNotif
        ? { ...topNotif, time_ago_de: 'FinTax', time_ago_en: 'FinTax' } as any
        : null,
      invoices,
      action_needed_invoices: actionNeeded,
      // ---- keys read by the client app ----
      counts: {
        open: invoices.filter((i) => i.computed_status === 'OPEN').length,
        overdue: invoices.filter((i) => i.computed_status === 'OVERDUE').length,
        reminder: invoices.filter((i) => i.computed_status === 'REMINDER').length,
        paid: invoices.filter((i) => i.computed_status === 'PAID').length,
        other: otherCount,
      },
      action_needed: actionNeeded,
      payment: paymentDetails(),
    } as FinTaxInvoicesSummary;
  },

  async getInvoiceById(id: string): Promise<FinTaxInvoiceView | null> {
    await this.initTables();
    const res = await pool.query(
      `SELECT id, client_id, invoice_number, title, service_description, amount, currency,
              to_char(invoice_date, 'YYYY-MM-DD') AS invoice_date,
              to_char(due_date, 'YYYY-MM-DD') AS due_date,
              is_paid, paid_at, paid_by, pdf_path, record_status, dunning_stage
       FROM fintax_invoices
       WHERE id = $1`,
      [id]
    );
    if (res.rows.length === 0) return null;
    const row = res.rows[0];
    const payments = (await this.paymentsFor([row.id])).get(row.id) || [];
    const notice = (await this.openNoticesFor([row.id])).get(row.id) || null;
    return this.computeStatus({
      id: row.id,
      client_id: row.client_id,
      invoice_number: row.invoice_number,
      title: row.title,
      service_description: row.service_description,
      amount: parseFloat(row.amount),
      currency: row.currency || 'EUR',
      invoice_date: row.invoice_date,
      due_date: row.due_date,
      is_paid: Boolean(row.is_paid),
      paid_at: row.paid_at,
      paid_by: row.paid_by,
      pdf_path: row.pdf_path,
      record_status: row.record_status,
      dunning_stage: row.dunning_stage,
      payments,
      paid_amount: sumPayments(payments),
      payment_notice: notice,
    });
  },

  /** Admin view of one invoice: full status set (Draft … Offset) and the suggested next dunning stage. */
  toAdminView(row: any, now = new Date()): AdminInvoiceView {
    const settings = invoiceSettings();
    const recordStatus = String(row.record_status || 'SENT').toUpperCase();
    const stage = Math.min(Math.max(Number(row.dunning_stage || 0), 0), 5);
    const due = new Date(`${row.due_date}T00:00:00`);
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const daysOverdue = Math.max(Math.round((today.getTime() - due.getTime()) / 86400000), 0);
    let admin_status: AdminInvoiceStatus;
    if (recordStatus === 'DRAFT') admin_status = 'DRAFT';
    else if (CLOSED_STATUSES.includes(recordStatus)) admin_status = recordStatus as AdminInvoiceStatus;
    else if (row.is_paid) admin_status = 'PAID';
    else if (stage > 0) admin_status = 'DUNNING';
    else if (daysOverdue > 0) admin_status = 'OVERDUE';
    else admin_status = 'OPEN';
    const canEscalate = ['OVERDUE', 'DUNNING'].includes(admin_status) && stage < 5;
    const next = canEscalate ? stage + 1 : null;
    const nextDay = next ? settings.stage_days[next] : null;
    return {
      id: row.id,
      client_id: row.client_id,
      invoice_number: row.invoice_number,
      title: row.title,
      service_description: row.service_description || undefined,
      amount: Number(row.amount || 0),
      currency: row.currency || 'EUR',
      invoice_date: row.invoice_date,
      due_date: row.due_date,
      is_paid: Boolean(row.is_paid),
      paid_at: row.paid_at,
      record_status: recordStatus,
      admin_status,
      dunning_stage: stage,
      dunning_stage_key: DUNNING_STAGE_KEYS[stage],
      days_overdue: ['OVERDUE', 'DUNNING'].includes(admin_status) ? daysOverdue : 0,
      next_stage: next,
      next_stage_key: next ? DUNNING_STAGE_KEYS[next] : null,
      next_stage_day: nextDay,
      next_stage_due: next !== null && nextDay !== null && daysOverdue >= nextDay,
      client_name: row.client_name || undefined,
      client_number: row.client_number || undefined,
      has_attachment: Boolean(row.pdf_path),
      attachment_name: row.attachment_name || null,
      payments: row.payments || [],
      payment_notice: row.payment_notice || null,
      paid_amount: sumPayments(row.payments),
      remaining_amount:
        admin_status === 'PAID' || CLOSED_STATUSES.includes(recordStatus)
          ? 0
          : round2(Math.max(Number(row.amount || 0) - sumPayments(row.payments), 0)),
    };
  },

  async listAllForAdmin(): Promise<{ invoices: AdminInvoiceView[]; settings: ReturnType<typeof invoiceSettings> }> {
    await this.initTables();
    const res = await pool.query(
      `SELECT i.id, i.client_id, i.invoice_number, i.title, i.service_description, i.amount, i.currency,
              to_char(i.invoice_date, 'YYYY-MM-DD') AS invoice_date,
              to_char(i.due_date, 'YYYY-MM-DD') AS due_date,
              i.is_paid, i.paid_at, i.record_status, i.dunning_stage, i.pdf_path, i.attachment_name,
              u.name AS client_name, u.client_number
       FROM fintax_invoices i
       LEFT JOIN users u ON u.id = i.client_id
       ORDER BY i.due_date ASC`
    );
    const now = new Date();
    const payMap = await this.paymentsFor(res.rows.map((r: any) => r.id));
    const noticeMap = await this.openNoticesFor(res.rows.map((r: any) => r.id));
    return {
      invoices: res.rows.map((r: any) =>
        this.toAdminView({ ...r, payments: payMap.get(r.id) || [], payment_notice: noticeMap.get(r.id) || null }, now)
      ),
      settings: invoiceSettings(),
    };
  },

  async getAdminRow(id: string): Promise<any | null> {
    const res = await pool.query(
      `SELECT id, client_id, invoice_number, title, service_description, amount, currency,
              to_char(invoice_date, 'YYYY-MM-DD') AS invoice_date,
              to_char(due_date, 'YYYY-MM-DD') AS due_date,
              is_paid, paid_at, record_status, dunning_stage, pdf_path, attachment_name
       FROM fintax_invoices WHERE id = $1`,
      [id]
    );
    const row = res.rows[0];
    if (!row) return null;
    row.payments = (await this.paymentsFor([id])).get(id) || [];
    row.payment_notice = (await this.openNoticesFor([id])).get(id) || null;
    return row;
  },

  /** Newest open (NEW) "I have paid" notice per invoice. */
  async openNoticesFor(ids: string[]): Promise<Map<string, PaymentNotice>> {
    const map = new Map<string, PaymentNotice>();
    if (!ids.length) return map;
    try {
      const r = await pool.query(
        `SELECT id, invoice_id, client_id, amount, to_char(paid_on, 'YYYY-MM-DD') AS paid_on, note, status, created_at
         FROM fintax_payment_notices WHERE invoice_id = ANY($1::varchar[]) AND status = 'NEW'
         ORDER BY created_at DESC`,
        [ids]
      );
      for (const n of r.rows) {
        if (!map.has(n.invoice_id)) map.set(n.invoice_id, { ...n, amount: Number(n.amount || 0) });
      }
    } catch (e: any) {
      console.warn('[FinTaxInvoiceService] notices read warning:', e?.message);
    }
    return map;
  },

  /** Client: "I have paid" (full or part). Replaces an earlier open notice on the same invoice. */
  async addPaymentNotice(
    invoiceId: string,
    clientId: string,
    input: { amount: number; paid_on?: string; note?: string }
  ): Promise<FinTaxInvoiceView | null> {
    await this.initTables();
    const inv = await this.getInvoiceById(invoiceId);
    if (!inv || String(inv.client_id) !== String(clientId)) return null;
    if (inv.is_paid || inv.computed_status === 'OTHER') throw new Error('This invoice has nothing left to pay.');
    const amount = round2(Number(input.amount));
    if (!Number.isFinite(amount) || amount <= 0) throw new Error('Enter an amount greater than 0.');
    const open = Number(inv.remaining_amount ?? inv.amount);
    if (amount > open + 0.001) throw new Error(`The amount is higher than the open amount (${money(open)}).`);
    const paidOn = /^\d{4}-\d{2}-\d{2}$/.test(String(input.paid_on || '')) ? String(input.paid_on) : new Date().toISOString().slice(0, 10);
    await pool.query(
      `UPDATE fintax_payment_notices SET status = 'DISMISSED', handled_by = 'replaced', handled_at = NOW()
       WHERE invoice_id = $1 AND status = 'NEW'`,
      [invoiceId]
    );
    const id = `fntc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    await pool.query(
      `INSERT INTO fintax_payment_notices (id, invoice_id, client_id, amount, paid_on, note) VALUES ($1, $2, $3, $4, $5, $6)`,
      [id, invoiceId, clientId, amount, paidOn, input.note ? String(input.note).slice(0, 500) : null]
    );
    console.log(`[Invoices] ${inv.invoice_number}: client reports payment ${amount.toFixed(2)} EUR on ${paidOn}`);
    return this.getInvoiceById(invoiceId);
  },

  /** Staff: money is in the bank -> record the reported amount as a payment (amount may be corrected). */
  async confirmPaymentNotice(noticeId: string, by = 'admin', amountOverride?: number): Promise<AdminInvoiceView | null> {
    await this.initTables();
    const r = await pool.query(
      `SELECT id, invoice_id, amount, to_char(paid_on, 'YYYY-MM-DD') AS paid_on, note, status FROM fintax_payment_notices WHERE id = $1`,
      [noticeId]
    );
    const n = r.rows[0];
    if (!n) throw new Error('Notice not found.');
    if (n.status !== 'NEW') throw new Error('This notice was already handled.');
    const amount = Number.isFinite(amountOverride) && Number(amountOverride) > 0 ? Number(amountOverride) : Number(n.amount);
    const note = n.note ? `Vom Mandanten gemeldet · ${n.note}` : 'Vom Mandanten gemeldet';
    const view = await this.addPayment(n.invoice_id, { amount, paid_on: n.paid_on, note }, by);
    await pool.query(
      `UPDATE fintax_payment_notices SET status = 'RECORDED', handled_by = $2, handled_at = NOW() WHERE id = $1`,
      [noticeId, by]
    );
    const after = await this.getAdminRow(n.invoice_id);
    return after ? this.toAdminView(after) : view;
  },

  /** Staff: no money arrived (or wrong) -> close the notice without booking. */
  async dismissPaymentNotice(noticeId: string, by = 'admin'): Promise<AdminInvoiceView | null> {
    await this.initTables();
    const r = await pool.query(
      `UPDATE fintax_payment_notices SET status = 'DISMISSED', handled_by = $2, handled_at = NOW()
       WHERE id = $1 AND status = 'NEW' RETURNING invoice_id`,
      [noticeId, by]
    );
    if (!r.rows[0]) throw new Error('Notice not found or already handled.');
    const row = await this.getAdminRow(r.rows[0].invoice_id);
    return row ? this.toAdminView(row) : null;
  },

  /** Payments per invoice id (oldest first). */
  async paymentsFor(ids: string[]): Promise<Map<string, InvoicePayment[]>> {
    const map = new Map<string, InvoicePayment[]>();
    if (!ids.length) return map;
    try {
      const r = await pool.query(
        `SELECT id, invoice_id, amount, to_char(paid_on, 'YYYY-MM-DD') AS paid_on, note, created_by, created_at, batch_id
         FROM fintax_invoice_payments WHERE invoice_id = ANY($1::varchar[])
         ORDER BY paid_on ASC, created_at ASC`,
        [ids]
      );
      for (const p of r.rows) {
        const list = map.get(p.invoice_id) || [];
        list.push({ ...p, amount: Number(p.amount || 0) });
        map.set(p.invoice_id, list);
      }
    } catch (e: any) {
      console.warn('[FinTaxInvoiceService] payments read warning:', e?.message);
    }
    return map;
  },

  /** Sets paid / unpaid from the recorded payments: fully paid -> Paid (paid date = last payment). */
  async syncPaidFromPayments(id: string, by: string): Promise<void> {
    const row = await this.getAdminRow(id);
    if (!row) return;
    const total = sumPayments(row.payments);
    const amount = round2(Number(row.amount || 0));
    if (total >= amount && amount > 0) {
      const last = row.payments[row.payments.length - 1];
      await pool.query(
        `UPDATE fintax_invoices SET is_paid = TRUE, paid_at = $2, paid_by = $3, updated_at = NOW() WHERE id = $1`,
        [id, last?.paid_on ? `${last.paid_on}T12:00:00` : new Date().toISOString(), by]
      );
    } else if (row.is_paid && row.payments.length > 0) {
      // A payment was removed: the invoice is open again.
      await pool.query(
        `UPDATE fintax_invoices SET is_paid = FALSE, paid_at = NULL, paid_by = NULL, updated_at = NOW() WHERE id = $1`,
        [id]
      );
    }
  },

  /** Record a (part) payment. The amount may not exceed what is still open. */
  async addPayment(
    id: string,
    input: { amount: number; paid_on?: string; note?: string },
    by = 'admin'
  ): Promise<AdminInvoiceView | null> {
    await this.initTables();
    const row = await this.getAdminRow(id);
    if (!row) return null;
    const view = this.toAdminView(row);
    if (view.admin_status === 'DRAFT') throw new Error('Send the invoice first, then record payments.');
    if (['PAID', 'CREDITED', 'CANCELLED', 'OFFSET'].includes(view.admin_status)) {
      throw new Error('This invoice is already closed (paid / credited / cancelled / offset).');
    }
    const amount = round2(Number(input.amount));
    if (!Number.isFinite(amount) || amount <= 0) throw new Error('Enter an amount greater than 0.');
    const open = Number(view.remaining_amount || 0);
    if (amount > open + 0.001) throw new Error(`The amount is higher than the open amount (${money(open)}).`);
    const paidOn = /^\d{4}-\d{2}-\d{2}$/.test(String(input.paid_on || '')) ? String(input.paid_on) : new Date().toISOString().slice(0, 10);
    const pid = `fpay_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    await pool.query(
      `INSERT INTO fintax_invoice_payments (id, invoice_id, amount, paid_on, note, created_by) VALUES ($1, $2, $3, $4, $5, $6)`,
      [pid, id, amount, paidOn, input.note ? String(input.note).slice(0, 500) : null, by]
    );
    await this.syncPaidFromPayments(id, by);
    console.log(`[Invoices] ${row.invoice_number}: payment ${amount.toFixed(2)} EUR on ${paidOn}`);
    const after = await this.getAdminRow(id);
    return after ? this.toAdminView(after) : null;
  },

  /**
   * One payment from the client that covers several invoices: the money goes to the oldest open
   * invoice first (by due date), the rest to the next one, and so on.
   */
  async addClientPayment(
    clientId: string,
    input: { amount: number; paid_on?: string; note?: string },
    by = 'admin'
  ): Promise<{ allocations: { invoice_id: string; invoice_number: string; amount: number }[] }> {
    await this.initTables();
    const amount = round2(Number(input.amount));
    if (!Number.isFinite(amount) || amount <= 0) throw new Error('Enter an amount greater than 0.');
    const res = await pool.query(
      `SELECT id, client_id, invoice_number, title, amount, currency,
              to_char(invoice_date, 'YYYY-MM-DD') AS invoice_date, to_char(due_date, 'YYYY-MM-DD') AS due_date,
              is_paid, paid_at, record_status, dunning_stage, pdf_path, attachment_name
       FROM fintax_invoices
       WHERE client_id = $1 AND COALESCE(record_status, 'SENT') = 'SENT' AND is_paid = FALSE
       ORDER BY due_date ASC, invoice_date ASC, invoice_number ASC`,
      [clientId]
    );
    const payMap = await this.paymentsFor(res.rows.map((r: any) => r.id));
    const open = res.rows
      .map((r: any) => ({ row: r, rest: round2(Math.max(Number(r.amount || 0) - sumPayments(payMap.get(r.id)), 0)) }))
      .filter((x: any) => x.rest > 0);
    const totalOpen = round2(open.reduce((t: number, x: any) => t + x.rest, 0));
    if (open.length === 0) throw new Error('This client has no open invoices.');
    if (amount > totalOpen + 0.001) throw new Error(`The amount is higher than all open invoices together (${money(totalOpen)}).`);
    const paidOn = /^\d{4}-\d{2}-\d{2}$/.test(String(input.paid_on || '')) ? String(input.paid_on) : new Date().toISOString().slice(0, 10);
    const batch = `fbat_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const note = input.note ? String(input.note).slice(0, 500) : null;
    let left = amount;
    const allocations: { invoice_id: string; invoice_number: string; amount: number }[] = [];
    for (const x of open) {
      if (left <= 0.001) break;
      const part = round2(Math.min(left, x.rest));
      const pid = `fpay_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      await pool.query(
        `INSERT INTO fintax_invoice_payments (id, invoice_id, amount, paid_on, note, created_by, batch_id) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [pid, x.row.id, part, paidOn, note, by, batch]
      );
      await this.syncPaidFromPayments(x.row.id, by);
      allocations.push({ invoice_id: x.row.id, invoice_number: x.row.invoice_number, amount: part });
      left = round2(left - part);
    }
    console.log(`[Invoices] client ${clientId}: payment ${amount.toFixed(2)} EUR spread over ${allocations.length} invoice(s)`);
    return { allocations };
  },

  /** Client account: every sent invoice (debit) and every payment / closing (credit) with a running balance. */
  async getClientLedger(clientId: string): Promise<ClientLedger> {
    await this.initTables();
    const res = await pool.query(
      `SELECT id, invoice_number, title, amount, is_paid, record_status,
              to_char(invoice_date, 'YYYY-MM-DD') AS invoice_date,
              to_char(COALESCE(paid_at, updated_at, invoice_date), 'YYYY-MM-DD') AS paid_day,
              to_char(COALESCE(updated_at, invoice_date), 'YYYY-MM-DD') AS changed_day
       FROM fintax_invoices
       WHERE client_id = $1 AND COALESCE(record_status, 'SENT') <> 'DRAFT'
       ORDER BY invoice_date ASC`,
      [clientId]
    );
    const payMap = await this.paymentsFor(res.rows.map((r: any) => r.id));
    type Raw = Omit<LedgerEntry, 'balance'> & { order: number };
    const raw: Raw[] = [];
    const batches = new Map<string, Raw>();
    const closedDe: Record<string, string> = { CREDITED: 'Gutschrift', CANCELLED: 'Storno', OFFSET: 'Verrechnung' };
    const closedEn: Record<string, string> = { CREDITED: 'Credit note', CANCELLED: 'Cancellation', OFFSET: 'Offset' };
    let openInvoices = 0;

    for (const r of res.rows) {
      const amount = round2(Number(r.amount || 0));
      const pays = payMap.get(r.id) || [];
      const status = String(r.record_status || 'SENT').toUpperCase();
      raw.push({
        date: r.invoice_date, kind: 'INVOICE', order: 0,
        text_de: `Rechnung ${r.invoice_number} · ${r.title}`, text_en: `Invoice ${r.invoice_number} · ${r.title}`,
        invoice_numbers: [r.invoice_number], invoice_ids: [r.id], debit: amount, credit: 0,
      });
      for (const p of pays) {
        if (p.batch_id) {
          const b = batches.get(p.batch_id);
          if (b) {
            b.credit = round2(b.credit + p.amount);
            b.invoice_numbers.push(r.invoice_number);
            b.invoice_ids.push(r.id);
            b.payment_ids!.push(p.id);
            continue;
          }
          const nb: Raw = {
            date: p.paid_on, kind: 'PAYMENT', order: 1, text_de: 'Zahlung', text_en: 'Payment',
            invoice_numbers: [r.invoice_number], invoice_ids: [r.id], note: p.note || null,
            debit: 0, credit: p.amount, payment_ids: [p.id],
          };
          batches.set(p.batch_id, nb);
          raw.push(nb);
        } else {
          raw.push({
            date: p.paid_on, kind: 'PAYMENT', order: 1, text_de: 'Zahlung', text_en: 'Payment',
            invoice_numbers: [r.invoice_number], invoice_ids: [r.id], note: p.note || null,
            debit: 0, credit: p.amount, payment_ids: [p.id],
          });
        }
      }
      const rest = round2(amount - sumPayments(pays));
      if (CLOSED_STATUSES.includes(status)) {
        if (rest > 0.004) {
          raw.push({
            date: r.changed_day, kind: status as LedgerEntry['kind'], order: 2,
            text_de: `${closedDe[status]} ${r.invoice_number}`, text_en: `${closedEn[status]} ${r.invoice_number}`,
            invoice_numbers: [r.invoice_number], invoice_ids: [r.id], debit: 0, credit: rest,
          });
        }
      } else if (r.is_paid) {
        if (rest > 0.004) {
          // marked as paid without (all) payments recorded
          raw.push({
            date: r.paid_day, kind: 'MARKED_PAID', order: 2,
            text_de: `Zahlung (als bezahlt markiert) ${r.invoice_number}`, text_en: `Payment (marked as paid) ${r.invoice_number}`,
            invoice_numbers: [r.invoice_number], invoice_ids: [r.id], debit: 0, credit: rest,
          });
        }
      } else if (rest > 0.004) {
        openInvoices++;
      }
    }

    for (const e of raw) {
      if (e.kind === 'PAYMENT') {
        const list = e.invoice_numbers.join(', ');
        e.text_de = `Zahlung · ${list}`;
        e.text_en = `Payment · ${list}`;
      }
    }
    raw.sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order);
    let bal = 0;
    let deb = 0;
    let cred = 0;
    const entries: LedgerEntry[] = raw.map(({ order: _o, ...e }) => {
      deb += e.debit;
      cred += e.credit;
      bal = round2(bal + e.debit - e.credit);
      return { ...e, debit: round2(e.debit), credit: round2(e.credit), balance: bal };
    });
    return {
      client_id: clientId,
      currency: 'EUR',
      total_debit: round2(deb),
      total_credit: round2(cred),
      balance: round2(deb - cred),
      open_invoices: openInvoices,
      entries,
    };
  },

  /** Remove a wrongly recorded payment. */
  async deletePayment(id: string, paymentId: string, by = 'admin'): Promise<AdminInvoiceView | null> {
    await this.initTables();
    const r = await pool.query(`DELETE FROM fintax_invoice_payments WHERE id = $1 AND invoice_id = $2`, [paymentId, id]);
    if (r.rowCount === 0) throw new Error('Payment not found.');
    await this.syncPaidFromPayments(id, by);
    const after = await this.getAdminRow(id);
    return after ? this.toAdminView(after) : null;
  },

  /** Next free number R-<year>-<nnn> */
  async nextInvoiceNumber(year: number): Promise<string> {
    const res = await pool.query(
      `SELECT invoice_number FROM fintax_invoices WHERE invoice_number LIKE $1`,
      [`R-${year}-%`]
    );
    let max = 0;
    for (const r of res.rows) {
      const n = parseInt(String(r.invoice_number).split('-').pop() || '0', 10);
      if (Number.isFinite(n) && n > max) max = n;
    }
    return `R-${year}-${String(max + 1).padStart(3, '0')}`;
  },

  async createInvoice(input: {
    client_id: string;
    service: string;
    amount: number;
    due_date: string;
    send: boolean;
    created_by?: string;
    /** uploaded PDF (already stored on disk) that the client gets instead of the generated PDF */
    pdf_path?: string | null;
    attachment_name?: string | null;
  }): Promise<AdminInvoiceView> {
    await this.initTables();
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const number = await this.nextInvoiceNumber(now.getFullYear());
    const id = `finv_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    await pool.query(
      `INSERT INTO fintax_invoices (id, client_id, invoice_number, title, service_description, amount, currency,
         invoice_date, due_date, is_paid, record_status, dunning_stage, sent_at, created_by, pdf_path, attachment_name)
       VALUES ($1, $2, $3, $4, $11, $5, 'EUR', $6, $7, FALSE, $8, 0, $9, $10, $12, $13)`,
      [
        id,
        input.client_id,
        number,
        input.service,
        Math.round(input.amount * 100) / 100,
        today,
        input.due_date,
        input.send ? 'SENT' : 'DRAFT',
        input.send ? now.toISOString() : null,
        input.created_by || null,
        input.service, // service_description (own parameter – same value, different column type)
        input.pdf_path || null,
        input.attachment_name ? String(input.attachment_name).slice(0, 255) : null,
      ]
    );
    console.log(`[Invoices] ${number} for ${input.client_id}: ${input.amount.toFixed(2)} EUR, ${input.send ? 'sent' : 'draft'}`);
    return this.toAdminView(await this.getAdminRow(id));
  },

  async sendDraft(id: string): Promise<AdminInvoiceView | null> {
    await this.initTables();
    const r = await pool.query(
      `UPDATE fintax_invoices SET record_status = 'SENT', sent_at = NOW(), updated_at = NOW()
       WHERE id = $1 AND record_status = 'DRAFT' RETURNING id`,
      [id]
    );
    if (r.rowCount === 0) return null;
    return this.toAdminView(await this.getAdminRow(id));
  },

  /** "→ next stage": staff escalates one dunning stage (reminder … collection). */
  async nextDunningStage(id: string): Promise<AdminInvoiceView | null> {
    await this.initTables();
    const row = await this.getAdminRow(id);
    if (!row) return null;
    const view = this.toAdminView(row);
    if (!view.next_stage) throw new Error('This invoice cannot be escalated (not overdue, paid or already at collection).');
    await pool.query(
      `UPDATE fintax_invoices SET dunning_stage = $1, dunning_changed_at = NOW(), updated_at = NOW() WHERE id = $2`,
      [view.next_stage, id]
    );
    // Push to the client / email to the team: follows once push notifications are live.
    console.log(`[Invoices] ${row.invoice_number}: dunning stage ${view.dunning_stage} -> ${view.next_stage} (${view.next_stage_key})`);
    return this.toAdminView(await this.getAdminRow(id));
  },

  /** Paid / Credited / Cancelled / Offset, or REOPEN (back to sent and unpaid). */
  async setFinalStatus(id: string, status: string, by = 'admin'): Promise<AdminInvoiceView | null> {
    await this.initTables();
    const s = String(status || '').toUpperCase();
    if (s === 'PAID') {
      await pool.query(
        `UPDATE fintax_invoices SET is_paid = TRUE, paid_at = NOW(), paid_by = $2, updated_at = NOW() WHERE id = $1`,
        [id, by]
      );
    } else if (CLOSED_STATUSES.includes(s)) {
      await pool.query(`UPDATE fintax_invoices SET record_status = $2, updated_at = NOW() WHERE id = $1`, [id, s]);
    } else if (s === 'REOPEN') {
      await pool.query(
        `UPDATE fintax_invoices SET record_status = 'SENT', is_paid = FALSE, paid_at = NULL, paid_by = NULL, updated_at = NOW()
         WHERE id = $1`,
        [id]
      );
    } else {
      throw new Error('Unknown status.');
    }
    const row = await this.getAdminRow(id);
    return row ? this.toAdminView(row) : null;
  },

  async markAsPaid(id: string, isPaid = true, paidBy = 'admin'): Promise<FinTaxInvoiceView | null> {
    await this.initTables();
    const paidAt = isPaid ? new Date().toISOString() : null;
    const res = await pool.query(
      `UPDATE fintax_invoices
       SET is_paid = $1, paid_at = $2, paid_by = $3, updated_at = CURRENT_TIMESTAMP
       WHERE id = $4
       RETURNING *`,
      [isPaid, paidAt, isPaid ? paidBy : null, id]
    );
    if (res.rows.length === 0) return null;
    return this.getInvoiceById(id);
  },

  buildInvoicePdfBuffer(inv: FinTaxInvoiceView): Buffer {
    const fmt = (v: number) => Number(v || 0).toFixed(2).replace('.', ',');
    const net = Math.round((inv.amount / 1.19) * 100) / 100;
    const vat = Math.round((inv.amount - net) * 100) / 100;

    const pdfEscape = (str: string) =>
      String(str || '')
        .replace(/€/g, 'EUR')
        .replace(/•/g, '-')
        .replace(/[–—]/g, '-')
        .replace(/ä/g, '\\344')
        .replace(/ö/g, '\\366')
        .replace(/ü/g, '\\374')
        .replace(/Ä/g, '\\304')
        .replace(/Ö/g, '\\326')
        .replace(/Ü/g, '\\334')
        .replace(/ß/g, '\\337')
        .replace(/[^\x20-\x7E\\0-7]/g, '')
        .replace(/\\/g, '\\\\')
        .replace(/\\\\([0-7]{3})/g, '\\$1')
        .replace(/\(/g, '\\(')
        .replace(/\)/g, '\\)');

    const cmds: string[] = [];
    const text = (x: number, y: number, size: number, bold: boolean, s: string) => {
      const font = bold ? '/F2' : '/F1';
      cmds.push(`BT ${font} ${size} Tf ${x} ${y} Td (${pdfEscape(s)}) Tj ET`);
    };

    const rect = (x: number, y: number, w: number, h: number, r: number, g: number, b: number) => {
      cmds.push(`${r} ${g} ${b} rg ${x} ${y} ${w} ${h} re f`);
    };

    const line = (x1: number, y1: number, x2: number, y2: number) => {
      cmds.push(`0.85 0.88 0.92 RG 1 w ${x1} ${y1} m ${x2} ${y2} l S`);
    };

    // Header Background Accent
    rect(0, 800, 595, 42, 0.04, 0.1, 0.19); // FinTax Dark Navy

    // Logo & Title
    text(36, 814, 18, true, 'FinTax');
    text(100, 816, 10, false, 'Steuerberatung & Digital Accounting');
    text(420, 814, 11, true, 'RECHNUNG / INVOICE');

    // FinTax Sender Info
    text(36, 765, 8.5, false, 'FinTax Advisory Services GmbH - Taunusanlage 8 - 60329 Frankfurt am Main');
    line(36, 755, 559, 755);

    // Client recipient
    text(36, 725, 9.5, false, 'Rechnungsempfaenger / Client:');
    text(36, 710, 12, true, inv.client_id.replace(/^user_/i, '').replace(/_/g, ' '));
    text(36, 696, 9.5, false, 'Mandanten-Nr: ' + inv.client_id);

    // Invoice Meta Right Box
    rect(370, 680, 189, 65, 0.96, 0.97, 0.99);
    text(380, 728, 9, true, 'Rechnungs-Nr:');
    text(465, 728, 9, false, inv.invoice_number);
    text(380, 712, 9, true, 'Rechnungsdatum:');
    text(465, 712, 9, false, inv.invoice_date);
    text(380, 696, 9, true, 'Faelligkeit:');
    text(465, 696, 9, true, inv.due_date);

    // Status Banner on PDF
    if (inv.status === 'PAID') {
      rect(36, 640, 523, 26, 0.85, 0.97, 0.9);
      text(46, 649, 10, true, 'BEZAHLT / PAID - Vielen Dank fuer Ihre Zahlung!');
    } else if (inv.status === 'REMINDER') {
      rect(36, 640, 523, 26, 0.99, 0.9, 0.9);
      text(46, 649, 10, true, 'MAHNUNG / REMINDER: Bitte ueberweisen Sie den Betrag von ' + fmt(inv.amount) + ' EUR umgehend.');
    } else if (inv.status === 'OVERDUE') {
      rect(36, 640, 523, 26, 0.99, 0.95, 0.85);
      text(46, 649, 10, true, 'ZAHLUNGSERINNERUNG: Faellig am ' + inv.due_date + ' (' + inv.days_overdue + ' Tage ueberfaellig)');
    } else {
      rect(36, 640, 523, 26, 0.93, 0.96, 1.0);
      text(46, 649, 10, true, 'OFFENE RECHNUNG - Faellig am ' + inv.due_date);
    }

    // Service table header
    rect(36, 595, 523, 22, 0.12, 0.18, 0.28);
    text(46, 602, 9, true, 'Pos.   Leistungsbeschreibung / Service Details');
    text(470, 602, 9, true, 'Gesamt (EUR)');

    // Line items
    rect(36, 545, 523, 45, 0.98, 0.98, 0.99);
    text(46, 572, 10, true, '1.   ' + inv.title);
    if (inv.service_description) {
      text(68, 556, 8.5, false, inv.service_description);
    }
    text(480, 572, 10, true, fmt(net) + ' EUR');

    // Totals Box
    line(36, 530, 559, 530);
    text(340, 508, 9, false, 'Nettobetrag (Net):');
    text(480, 508, 9, false, fmt(net) + ' EUR');
    text(340, 490, 9, false, 'zzgl. 19% MwSt (VAT):');
    text(480, 490, 9, false, fmt(vat) + ' EUR');

    rect(330, 460, 229, 24, 0.06, 0.72, 0.51); // Green total box
    text(340, 468, 11, true, 'Rechnungsbetrag (Brutto):');
    text(480, 468, 12, true, fmt(inv.amount) + ' EUR');

    // Bank Details Card
    rect(36, 350, 523, 90, 0.95, 0.97, 0.99);
    text(48, 422, 10.5, true, 'Bankverbindung / Bank Transfer Information:');
    text(48, 404, 9, false, 'Empfaenger: FinTax Advisory Services GmbH');
    text(48, 388, 9, false, 'Bank: Deutsche Bank Frankfurt');
    text(48, 372, 9, true, 'IBAN: DE89 5007 0010 0987 6543 21      BIC: DEUTDEDDFXX');
    text(48, 356, 9, true, 'Verwendungszweck (Reference): ' + inv.invoice_number);

    // Footer
    line(36, 75, 559, 75);
    text(36, 60, 7.5, false, 'FinTax Advisory Services GmbH - Geschaeftsfuehrer: Dr. M. Weber - Amtsgericht Frankfurt HRB 123456');
    text(36, 48, 7.5, false, 'USt-IdNr.: DE 312 456 789 - Steuer-Nr.: 014/880/12345 - E-Mail: billing@fintax.de - Web: www.fintax.de');

    const stream = cmds.join('\n');
    let pdf = '%PDF-1.4\n';
    const offsets: number[] = [];

    const addObj = (data: string) => {
      offsets.push(pdf.length);
      pdf += `${offsets.length} 0 obj\n${data}\nendobj\n`;
    };

    addObj('<< /Type /Catalog /Pages 2 0 R >>');
    addObj('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
    addObj(
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>'
    );
    addObj(`<< /Length ${Buffer.byteLength(stream, 'utf-8')} >>\nstream\n${stream}\nendstream`);
    addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
    addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');

    const xrefOffset = pdf.length;
    pdf += 'xref\n0 ' + (offsets.length + 1) + '\n0000000000 65535 f \n';
    for (const off of offsets) {
      pdf += String(off).padStart(10, '0') + ' 00000 n \n';
    }
    pdf += `trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

    return Buffer.from(pdf, 'latin1');
  },
};
