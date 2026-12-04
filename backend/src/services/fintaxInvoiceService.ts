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
  created_at?: string;
  updated_at?: string;
}

export interface FinTaxInvoiceView extends FinTaxInvoiceRecord {
  status: FinTaxInvoiceStatus;
  days_overdue: number;
  due_in_days: number;
  due_badge_de: string;
  due_badge_en: string;
  badge_color_hex: string;
  status_banner_de?: string;
  status_banner_en?: string;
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
      `);
      tableInitialized = true;
    } catch (err: any) {
      console.warn('[FinTaxInvoiceService] Table init warning:', err?.message);
    }
  },

  computeStatus(inv: FinTaxInvoiceRecord, now = new Date()): FinTaxInvoiceView {
    const amt = Number(inv.amount || 0);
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

    if (inv.is_paid) {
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
    } else if (diffDays >= 1 && diffDays <= 7) {
      status = 'OVERDUE';
      daysOverdue = diffDays;
      dueBadgeDe = `${daysOverdue} ${daysOverdue === 1 ? 'Tag' : 'Tage'} überfällig`;
      dueBadgeEn = `${daysOverdue} ${daysOverdue === 1 ? 'day' : 'days'} overdue`;
      badgeColorHex = '#F59E0B'; // Amber
      statusBannerDe = 'Die Zahlungsfrist ist abgelaufen. Bitte überweisen Sie den Betrag. Falls sich Ihre Zahlung überschnitten hat, ist nichts weiter zu tun.';
      statusBannerEn = 'The payment deadline has passed. Please transfer the amount. If your payment crossed with this, no action is needed.';
    } else {
      status = 'REMINDER';
      daysOverdue = diffDays;
      dueBadgeDe = `${daysOverdue} Tage überfällig`;
      dueBadgeEn = `${daysOverdue} days overdue`;
      badgeColorHex = '#DC2626'; // Red
      statusBannerDe = 'Mahnung: Die Rechnung ist mehr als 7 Tage überfällig. Bitte zahlen Sie umgehend.';
      statusBannerEn = 'Reminder: the invoice is more than 7 days overdue. Please pay immediately.';
    }

    return {
      ...inv,
      amount: amt,
      status,
      days_overdue: daysOverdue,
      due_in_days: dueInDays,
      due_badge_de: dueBadgeDe,
      due_badge_en: dueBadgeEn,
      badge_color_hex: badgeColorHex,
      status_banner_de: statusBannerDe,
      status_banner_en: statusBannerEn,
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
    await this.seedDemoInvoicesIfEmpty(clientId);

    const res = await pool.query(
      `SELECT id, client_id, invoice_number, title, service_description, amount, currency,
              to_char(invoice_date, 'YYYY-MM-DD') AS invoice_date,
              to_char(due_date, 'YYYY-MM-DD') AS due_date,
              is_paid, paid_at, paid_by, pdf_path,
              push_notified_overdue, push_notified_reminder
       FROM fintax_invoices
       WHERE client_id = $1
       ORDER BY due_date ASC`,
      [clientId]
    );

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
        paidCount++;
      } else {
        stillToPay += inv.amount;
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

    // Pick top urgent notification
    let topNotif: FinTaxInvoicesSummary['top_notification'] = null;
    const urgentInv = actionNeeded.sort((a, b) => b.days_overdue - a.days_overdue)[0];
    if (urgentInv) {
      topNotif = {
        id: urgentInv.id,
        invoice_number: urgentInv.invoice_number,
        amount: urgentInv.amount,
        title_de: `FinTax • Rechnung ${urgentInv.invoice_number}`,
        title_en: `FinTax • Invoice ${urgentInv.invoice_number}`,
        text_de: `Rechnung ${urgentInv.invoice_number} ist überfällig. Bitte überweisen Sie ${urgentInv.amount.toFixed(2)} €.`,
        text_en: `Invoice ${urgentInv.invoice_number} is overdue. Please transfer ${urgentInv.amount.toFixed(2)} €.`,
        time_badge_de: urgentInv.status === 'REMINDER' ? 'Dringend' : 'vor wenigen Minuten',
        time_badge_en: urgentInv.status === 'REMINDER' ? 'Urgent' : 'now',
      };
    }

    return {
      still_to_pay: stillToPay,
      currency: 'EUR',
      open_count: openCount,
      overdue_count: overdueCount,
      reminder_count: reminderCount,
      paid_count: paidCount,
      action_needed_count: actionNeeded.length,
      top_notification: topNotif,
      invoices,
      action_needed_invoices: actionNeeded,
    };
  },

  async getInvoiceById(id: string): Promise<FinTaxInvoiceView | null> {
    await this.initTables();
    const res = await pool.query(
      `SELECT id, client_id, invoice_number, title, service_description, amount, currency,
              to_char(invoice_date, 'YYYY-MM-DD') AS invoice_date,
              to_char(due_date, 'YYYY-MM-DD') AS due_date,
              is_paid, paid_at, paid_by, pdf_path
       FROM fintax_invoices
       WHERE id = $1`,
      [id]
    );
    if (res.rows.length === 0) return null;
    const row = res.rows[0];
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
    });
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
