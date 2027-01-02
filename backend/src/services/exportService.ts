import fs from 'fs';
import path from 'path';
import * as XLSX from 'xlsx';
import { DocumentRecord, BookingItem } from '../types/document.js';
import { skr03Mapper } from './skr03Mapper.js';
import { googleDriveService } from './googleDriveService.js';
import { clientFolderService } from './clientFolderService.js';
import { monthlyDocumentRegistry } from './monthlyDocumentRegistry.js';
import {
  generatePersonenkontenCsvContent,
  generateSachkontenCsvContent,
  sanitizeDatevField,
  isValidBelegfeld1Reference,
  isBelegfeld1ValidForBankLine,
  cleanKassenbonBuchungstext,
  buildDatevZipBuffer,
} from './datevExtfTemplates.js';
import {
  reviewService,
  ReviewReport,
  MaterializedDecision,
  LineResolutionTarget,
  parseDatevExtfCsv,
} from './reviewService.js';
import { clientRulesService } from './clientRulesService.js';
import { belegIndexService, extractVinFromText, areVinsFuzzyEqual } from './belegIndexService.js';
import {
  ruleEngine,
  priorCapitalBooked,
  extractAllVins,
  extractPayeePrefix,
  normalizeKey,
  RuleDecision,
  MonthLinks,
  isServiceClient,
} from './ruleEngine.js';
import { monthLockService } from './monthLockService.js';
import { getStorageDir } from './envConfig.js';

// Cross-request cache for prior-month Kasse deltas (deterministic opening). Keyed by a fingerprint of the stored
// inputs (documents, Beleg index, review answers, locks) so any upload/answer invalidates it automatically.
const openingDeltaCache = new Map<string, number>();
const openingInputFingerprint = (docCount: number): string => {
  const parts: string[] = [String(docCount)];
  const dir = getStorageDir();
  for (const f of ['database.json', 'beleg_index.json', 'review_resolutions.json', 'month_locks.json']) {
    try {
      const st = fs.statSync(path.join(dir, f));
      parts.push(`${f}:${st.mtimeMs}:${st.size}`);
    } catch {
      parts.push(`${f}:-`);
    }
  }
  return parts.join('|');
};
import { dbService } from './dbService.js';
import { skr03AccountRules } from './skr03AccountRules.js';
import { CashEntryRecord, mapCashEntryToSkr03 } from './cashEntryService.js';

// Exact 124 columns for Agenda & DATEV EXTF format (Buchungsstapel Version 700 / 12)
const EXTF_COLUMNS = [
  'Umsatz (ohne Soll/Haben-Kz)',
  'Soll/Haben-Kennzeichen',
  'WKZ Umsatz',
  'Kurs',
  'Basis-Umsatz',
  'WKZ Basis-Umsatz',
  'Konto',
  'Gegenkonto (ohne BU-Schlüssel)',
  'BU-Schlüssel',
  'Belegdatum',
  'Belegfeld 1',
  'Belegfeld 2',
  'Skonto',
  'Buchungstext',
  'Postensperre',
  'Diverse Adressnummer',
  'Geschäftspartnerbank',
  'Sachverhalt',
  'Zinssperre',
  'Beleglink',
  'Beleginfo - Art 1',
  'Beleginfo - Inhalt 1',
  'Beleginfo - Art 2',
  'Beleginfo - Inhalt 2',
  'Beleginfo - Art 3',
  'Beleginfo - Inhalt 3',
  'Beleginfo - Art 4',
  'Beleginfo - Inhalt 4',
  'Beleginfo - Art 5',
  'Beleginfo - Inhalt 5',
  'Beleginfo - Art 6',
  'Beleginfo - Inhalt 6',
  'Beleginfo - Art 7',
  'Beleginfo - Inhalt 7',
  'Beleginfo - Art 8',
  'Beleginfo - Inhalt 8',
  'KOST1 - Kostenstelle',
  'KOST2 - Kostenstelle',
  'Kost-Menge',
  'EU-Land u. UStID (Bestimmung)',
  'EU-Steuersatz (Bestimmung)',
  'Abw. Versteuerungsart',
  'Sachverhalt L+L',
  'Funktionsergänzung L+L',
  'BU 49 Hauptfunktionstyp',
  'BU 49 Hauptfunktionsnummer',
  'BU 49 Funktionsergänzung',
  'Zusatzinformation - Art 1',
  'Zusatzinformation- Inhalt 1',
  'Zusatzinformation - Art 2',
  'Zusatzinformation- Inhalt 2',
  'Zusatzinformation - Art 3',
  'Zusatzinformation- Inhalt 3',
  'Zusatzinformation - Art 4',
  'Zusatzinformation- Inhalt 4',
  'Zusatzinformation - Art 5',
  'Zusatzinformation- Inhalt 5',
  'Zusatzinformation - Art 6',
  'Zusatzinformation- Inhalt 6',
  'Zusatzinformation - Art 7',
  'Zusatzinformation- Inhalt 7',
  'Zusatzinformation - Art 8',
  'Zusatzinformation- Inhalt 8',
  'Zusatzinformation - Art 9',
  'Zusatzinformation- Inhalt 9',
  'Zusatzinformation - Art 10',
  'Zusatzinformation- Inhalt 10',
  'Zusatzinformation - Art 11',
  'Zusatzinformation- Inhalt 11',
  'Zusatzinformation - Art 12',
  'Zusatzinformation- Inhalt 12',
  'Zusatzinformation - Art 13',
  'Zusatzinformation- Inhalt 13',
  'Zusatzinformation - Art 14',
  'Zusatzinformation- Inhalt 14',
  'Zusatzinformation - Art 15',
  'Zusatzinformation- Inhalt 15',
  'Zusatzinformation - Art 16',
  'Zusatzinformation- Inhalt 16',
  'Zusatzinformation - Art 17',
  'Zusatzinformation- Inhalt 17',
  'Zusatzinformation - Art 18',
  'Zusatzinformation- Inhalt 18',
  'Zusatzinformation - Art 19',
  'Zusatzinformation- Inhalt 19',
  'Zusatzinformation - Art 20',
  'Zusatzinformation- Inhalt 20',
  'Stück',
  'Gewicht',
  'Zahlweise',
  'Forderungsart',
  'Veranlagungsjahr',
  'Zugeordnete Fälligkeit',
  'Skontotyp',
  'Auftragsnummer',
  'Buchungstyp',
  'USt-Schlüssel (Anzahlungen)',
  'EU-Land (Anzahlungen)',
  'Sachverhalt L+L (Anzahlungen)',
  'EU-Steuersatz (Anzahlungen)',
  'Erlöskonto (Anzahlungen)',
  'Herkunft-Kz',
  'Buchungs GUID',
  'KOST-Datum',
  'SEPA-Mandatsreferenz',
  'Skontosperre',
  'Gesellschaftername',
  'Beteiligtennummer',
  'Identifikationsnummer',
  'Zeichnernummer',
  'Postensperre bis',
  'Bezeichnung SoBil-Sachverhalt',
  'Kennzeichen SoBil-Buchung',
  'Festschreibung',
  'Leistungsdatum',
  'Datum Zuord. Steuerperiode',
  'Fälligkeit',
  'Generalumkehr (GU)',
  'Steuersatz',
  'Land',
  'Abrechnungsreferenz',
  'BVV-Position',
  'EU-Land u. UStID (Ursprung)',
  'EU-Steuersatz (Ursprung)',
];

// Indices of empty fields that MUST be unquoted in Agenda/DATEV EXTF
const UNQUOTED_EMPTY_INDICES = new Set([
  3, 4, 12, 14, 16, 17, 18, 38, 40, 42, 43, 44, 45, 46,
  87, 88, 89, 91, 92, 93, 96, 98, 99, 100, 103, 105, 107,
  110, 112, 114, 115, 116, 118, 121, 123
]);

/**
 * DATEV Mandantennummer (numeric, max 5 digits): numeric client folder prefix ("726_QA24 GmbH"),
 * or the digits of a code prefix ("WS-85210_Wilson" -> 85210), else client settings / rules,
 * else a numeric client id. Never a silent default of another client.
 */
function resolveDatevMandantNr(cFolder: string, clientId: string | undefined, settingsNr?: string, rulesNr?: string): string {
  const folder = String(cFolder || '');
  const m1 = folder.match(/^(\d{1,5})_/);
  if (m1) return m1[1];
  const m2 = folder.match(/^[A-Za-z]{1,4}-(\d{1,5})_/);
  if (m2) return m2[1];
  const s = String(settingsNr || rulesNr || '').trim();
  if (/^\d{1,5}$/.test(s)) return s;
  if (clientId && /^\d{1,5}$/.test(clientId)) return clientId;
  console.error(`[DATEV Header] ERROR: no Mandantennummer for client "${clientId}" (folder "${folder}") - set mandanten_nr in client rules`);
  return '0';
}

/** DATEV Beraternummer: client rules (berater_nr) or env DATEV_BERATER_NR. */
function resolveDatevBeraterNr(settings: any): string {
  const s = String(settings?.berater_nr || process.env.DATEV_BERATER_NR || '').trim();
  return /^\d{1,7}$/.test(s) ? s : '1';
}

/**
 * Full 31-field DATEV EXTF v700 Buchungsstapel header:
 * 19 Buchungstyp=1 (Finanzbuchführung), 21 Festschreibung=0 (Steuerberater can still edit),
 * 22 WKZ="EUR", 27 SKR="03".
 */
function buildBuchungsstapelHeader(p: {
  timestamp: string;
  exportedBy: string;
  beraterNr: string;
  mandantenNr: string;
  wjBeginn: string;
  datumVon: string;
  datumBis: string;
  bezeichnung: string;
}): string {
  const f: string[] = [
    '"EXTF"', '700', '21', '"Buchungsstapel"', '12', p.timestamp, '', '"AG"', `"${p.exportedBy}"`, '',
    p.beraterNr, p.mandantenNr, p.wjBeginn, '4', p.datumVon, p.datumBis, p.bezeichnung, '',
    '1', '', '0', '"EUR"', '', '', '', '', '"03"', '', '', '', '',
  ];
  return f.join(';');
}

/**
 * Direct bank booking (small service clients, Ist-Versteuerung): every booking comes from a bank / Kasse line and
 * the receipt is only its evidence - no open Debitor / Kreditor items from receipts. Car-dealer clients (QA24) and
 * clients with tax_mode 'Soll' keep the OPOS booking.
 */
function isDirectBookingClient(clientId?: string): boolean {
  return isServiceClient(clientId) && clientRulesService.getRules(clientId)?.tax_mode !== 'Soll';
}

export const exportService = {
  getExportDir(): string {
    const candidates = [
      ...(process.env.FINTAX_STORAGE_DIR ? [path.resolve(process.env.FINTAX_STORAGE_DIR, 'exports')] : []),
      path.resolve(process.cwd(), 'fintax_project-main/storage/exports'),
      path.resolve(process.cwd(), 'storage/exports'),
      path.resolve(process.cwd(), '../storage/exports'),
      path.resolve(process.cwd(), '../../storage/exports'),
    ];
    for (const d of candidates) {
      if (fs.existsSync(d) || fs.existsSync(path.dirname(d))) return d;
    }
    return candidates[1] || path.resolve(process.cwd(), 'storage/exports');
  },

  /**
   * Helper to format any number to German comma decimal (e.g. 2110 or 5,77)
   */
  formatAmount(val: number): string {
    const rounded = Math.round(val * 100) / 100;
    return Number.isInteger(rounded)
      ? String(rounded)
      : rounded.toFixed(2).replace('.', ',');
  },

  /**
   * Helper to parse and convert any date string (German, English, ISO) into DDMM
   */
  parseBelegdatum(dateStr: string | undefined): string {
    if (!dateStr) {
      const now = new Date();
      return `${String(now.getDate()).padStart(2, '0')}${String(now.getMonth() + 1).padStart(2, '0')}`;
    }
    const s = String(dateStr).trim();

    // Range like "02.02.2026 - 28.02.2026" -> take end date
    if (s.includes(' - ') || s.includes(' bis ')) {
      const parts = s.split(/\s*-\s*|\s*bis\s*/);
      if (parts.length > 1) {
        return this.parseBelegdatum(parts[parts.length - 1]);
      }
    }

    // English month names: "05 Aug 2024" or "Aug 05, 2024" or "5 August 2024"
    const months: Record<string, string> = {
      jan: '01', feb: '02', mar: '03', apr: '04', may: '05', mai: '05',
      jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', okt: '10',
      nov: '11', dec: '12', dez: '12',
    };
    const engMatch1 = s.match(/(\d{1,2})[\s\-]+([a-zA-Z]{3,9})[\s,]+(\d{4})/);
    if (engMatch1) {
      const day = engMatch1[1].padStart(2, '0');
      const mStr = engMatch1[2].toLowerCase().substring(0, 3);
      const month = months[mStr] || '01';
      return `${day}${month}`;
    }
    const engMatch2 = s.match(/([a-zA-Z]{3,9})[\s\-]+(\d{1,2})[\s,]+(\d{4})/);
    if (engMatch2) {
      const mStr = engMatch2[1].toLowerCase().substring(0, 3);
      const day = engMatch2[2].padStart(2, '0');
      const month = months[mStr] || '01';
      return `${day}${month}`;
    }

    // ISO format: "YYYY-MM-DD"
    const isoMatch = s.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (isoMatch) {
      return `${isoMatch[3].padStart(2, '0')}${isoMatch[2].padStart(2, '0')}`;
    }

    // German format: "DD.MM.YYYY" or "DD.MM"
    const germanMatch = s.match(/(\d{1,2})\.(\d{1,2})(?:\.\d{2,4})?/);
    if (germanMatch) {
      return `${germanMatch[1].padStart(2, '0')}${germanMatch[2].padStart(2, '0')}`;
    }

    // Raw 4 digits: "0508" or "2802"
    const digits = s.replace(/\D/g, '');
    if (digits.length >= 4) {
      return digits.slice(-4);
    }

    const now = new Date();
    return `${String(now.getDate()).padStart(2, '0')}${String(now.getMonth() + 1).padStart(2, '0')}`;
  },

  /**
   * Builds a single 124-field row directly from a BookingItem
   */
  buildRowFromItem(item: BookingItem): string {
    const fields = new Array(124);
    for (let i = 0; i < 124; i++) {
      if (UNQUOTED_EMPTY_INDICES.has(i)) {
        fields[i] = '';
      } else {
        fields[i] = '""';
      }
    }

    const formattedAmount = this.formatAmount(item.amount);
    const shKey = `"${item.sh}"`;
    const buCode = item.buCode ? `"${item.buCode.replace(/"/g, '')}"` : '""';
    const belegdatum = this.parseBelegdatum(item.belegdatum);
    let rawInvNum = item.belegfeld1 ? sanitizeDatevField(String(item.belegfeld1)) : '';
    if (!isValidBelegfeld1Reference(rawInvNum)) {
      rawInvNum = '';
    }
    if (rawInvNum && (item.konto === '1200' || item.gegenkonto === '1200')) {
      if (!isBelegfeld1ValidForBankLine(rawInvNum, item)) {
        rawInvNum = '';
      }
    }
    const belegfeld1 = rawInvNum ? `"${rawInvNum.substring(0, 36)}"` : '""';
    let rawText = sanitizeDatevField(item.buchungstext || 'Beleg');
    if (item.konto === '1000' && (!rawText || rawText.length < 3)) {
      rawText = 'Kassenbeleg';
    }
    const buchungstext = `"${rawText.substring(0, 60)}"`;

    fields[0] = formattedAmount;   // Umsatz (ohne Soll/Haben-Kz)
    fields[1] = shKey;             // Soll/Haben-Kennzeichen ("S" or "H")
    if (item.currency && item.currency.toUpperCase() !== 'EUR') {
      fields[2] = `"${item.currency.toUpperCase()}"`; // WKZ Umsatz
    }
    fields[6] = item.konto;        // Konto (1000 or 1200)
    let gegenkonto = item.gegenkonto;
    if (gegenkonto === item.konto || ['1000', '1200'].includes(gegenkonto)) {
      gegenkonto = item.sh === 'S' ? '8400' : '4900';
    }
    fields[7] = gegenkonto;        // Gegenkonto (SKR03 Account)
    fields[8] = buCode;            // BU-Schlüssel ("9", "8", or "")
    fields[9] = belegdatum;        // Belegdatum (DDMM)
    fields[10] = belegfeld1;       // Belegfeld 1
    fields[13] = buchungstext;     // Buchungstext
    fields[113] = '0';             // Festschreibung (0 = Offen)

    return fields.join(';');
  },

  /**
   * Builds one or more 124-field rows from a DocumentRecord.
   * If document contains multiple bookings (e.g. 7% + 19% split or multi-receipts), returns each row.
   */
  buildBookingRows(doc: DocumentRecord): string[] {
    const data = doc.extracted_data;
    if (data?.bookings && data.bookings.length > 0) {
      return data.bookings
        .filter((b) => Number(b.amount) > 0)
        .map((b) => this.buildRowFromItem(b));
    }
    const single = this.buildBookingRow(doc);
    return single ? [single] : [];
  },

  /**
   * Builds a single 124-field row conforming exactly to DATEV EXTF Buchungsstapel format
   */
  buildBookingRow(doc: DocumentRecord): string | null {
    const data = doc.extracted_data || {
      document_type: 'PURCHASE_INVOICE',
      supplier_name: doc.original_filename || 'Beleg',
      invoice_number: 'BELEG-001',
      invoice_date: new Date().toISOString().split('T')[0],
      currency: 'EUR',
      net_amount: 0,
      vat_rate_percent: 19,
      vat_amount: 0,
      total_amount: 0,
      skr03_account_code: '4930',
      line_items_summary: '',
      payment_method: 'bank_transfer' as const,
    };

    // 1. Amount: German format (e.g. 2612 or 119,00)
    let amountVal = Number(data.total_amount) || 0;
    if (amountVal === 0 && Number(data.net_amount) > 0) {
      amountVal = Number(data.net_amount) + (Number(data.vat_amount) || 0);
    }
    if (amountVal <= 0) {
      return null;
    }

    const formattedAmount = this.formatAmount(amountVal);

    // 2. Soll/Haben-Kennzeichen:
    const shKey = data.document_type === 'SALES_INVOICE' ? '"S"' : '"H"';

    // 3. Monetary account: 1000 (Kasse) or 1200 (Bank)
    const isCash =
      doc.paymentChannel === 'kasse' ||
      doc.uploadSlot === 'Kassebelege' ||
      doc.original_filename?.toLowerCase().includes('total') ||
      doc.original_filename?.toLowerCase().includes('bar') ||
      doc.original_filename?.toLowerCase().includes('kasse') ||
      data.supplier_name?.toLowerCase().includes('bar') ||
      data.supplier_name?.toLowerCase().includes('handwritten') ||
      data.payment_method === 'cash' ||
      data.document_type === 'RECEIPT';

    const konto = isCash ? '1000' : '1200';

    // 4. Gegenkonto (SKR03 Expense / Revenue Account)
    let gegenkonto = data.skr03_account_code;
    if (data.document_type === 'SALES_INVOICE') {
      if (!gegenkonto || !['8300', '8400', '8200', '8100'].includes(gegenkonto)) {
        gegenkonto = (data.vat_rate_percent === 7) ? '8300' : '8400';
      }
    } else {
      if (!gegenkonto || gegenkonto === '4930' || gegenkonto === konto || ['1000', '1200', '1400', '1600'].includes(gegenkonto)) {
        const suggested = skr03Mapper.suggestAccount(
          data.supplier_name || '',
          data.line_items_summary || '',
          data.vat_rate_percent || 19
        );
        gegenkonto = suggested.code;
      }
      if (gegenkonto === konto || ['1000', '1200'].includes(gegenkonto)) {
        gegenkonto = '4900';
      }
    }

    // 5. BU-Schlüssel
    let vatPercent = Number(data.vat_rate_percent);
    if (!vatPercent && Number(data.vat_amount) > 0 && Number(data.net_amount) > 0) {
      vatPercent = Math.round((Number(data.vat_amount) / Number(data.net_amount)) * 100);
    }
    let buCode = vatPercent === 19 ? '"9"' : vatPercent === 7 ? '"8"' : '""';
    if (['8300', '8400', '8200', '8100', '3400'].includes(gegenkonto)) {
      buCode = '""';
    }

    // 6. Belegdatum: DDMM format
    const belegdatum = this.parseBelegdatum(data.invoice_date);

    // 7. Belegfeld 1
    let rawInvNum = data.invoice_number ? sanitizeDatevField(String(data.invoice_number)) : '';
    if (!isValidBelegfeld1Reference(rawInvNum)) {
      rawInvNum = '';
    }
    const belegfeld1 = rawInvNum ? `"${rawInvNum.substring(0, 36)}"` : '""';

    // 8. Buchungstext
    let rawText = sanitizeDatevField(data.supplier_name || 'Beleg');
    if (!rawText || rawText.length < 3) {
      rawText = 'Beleg';
    }
    const buchungstext = `"${rawText.substring(0, 60)}"`;

    // 9. 124 fields
    const fields = new Array(124);
    for (let i = 0; i < 124; i++) {
      if (UNQUOTED_EMPTY_INDICES.has(i)) {
        fields[i] = '';
      } else {
        fields[i] = '""';
      }
    }

    fields[0] = formattedAmount;
    fields[1] = shKey;
    if (data.currency && data.currency.toUpperCase() !== 'EUR') {
      fields[2] = `"${data.currency.toUpperCase()}"`;
    }
    fields[6] = konto;
    fields[7] = gegenkonto;
    fields[8] = buCode;
    fields[9] = belegdatum;
    fields[10] = belegfeld1;
    fields[13] = buchungstext;
    fields[113] = '0';

    return fields.join(';');
  },

  /**
   * Generates official German Agenda / DATEV compliant EXTF CSV (Buchungsstapel Version 700/12)
   */
  generateAgendaSKR03Csv(documents: DocumentRecord[]): {
    csvContent: string;
    filePath: string;
    fileName: string;
    zipBuffer?: Buffer;
    zipFileName?: string;
    count: number;
  } {
    clientRulesService.checkRulesFreshness();
    const allDocs = dbService.getAll();
    const primary =
      documents.find(
        (d) =>
          d.extracted_data?.document_type === 'BANK_STATEMENT' ||
          /kontoauszug|1200[-_ ]?bank|bank[-_]\d+/i.test(d.original_filename || '')
      ) || documents[0];

    if (primary) {
      const { year, monthNum } = googleDriveService.resolveYearAndMonth(
        primary.extracted_data?.invoice_date,
        primary.original_filename
      );
      const res = this.generateDocumentAndMonthlySKR03Csv(primary, allDocs, year, monthNum);
      const exportDir = this.getExportDir();
      const filePath = path.join(exportDir, res.buchungenCsvFileName);
      return {
        csvContent: res.buchungenCsvContent,
        filePath,
        fileName: res.buchungenCsvFileName,
        zipBuffer: res.zipBuffer,
        zipFileName: res.zipFileName,
        count: res.bookingCount,
      };
    }

    // Fallback for empty list
    return {
      csvContent: '',
      filePath: '',
      fileName: '',
      count: 0,
    };
  },

  getAccountDescription(code: string): string {
    const descriptions: Record<string, string> = {
      '0730': 'Verrechnungskonto Gesellschafter',
      '0800': 'Gezeichnetes Kapital (Stammkapital)',
      '1000': 'Kasse',
      '1200': 'Bank',
      '1360': 'Geldtransit',
      '1361': 'Geldtransit Kasse - Bank',
      '1400': 'Forderungen aus Lieferungen und Leistungen',
      '1576': 'Abziehbare Vorsteuer 19 %',
      '1600': 'Verbindlichkeiten aus Lieferungen und Leistungen',
      '1740': 'Verbindlichkeiten aus Lohn und Gehalt',
      '1800': 'Privatentnahmen allgemein',
      '1890': 'Privateinlagen',
      '3000': 'Wareneingang 7 % Vorsteuer (Lebensmittel)',
      '3200': 'Wareneingang steuerfrei (§ 25a UStG)',
      '3300': 'Sachkonto 3300',
      '3400': 'Wareneingang 19 % Vorsteuer',
      '4200': 'Raumkosten / Nebenkosten',
      '4210': 'Miete unbewegliche Wirtschaftsgüter',
      '4240': 'Gas, Strom, Wasser',
      '4260': 'Instandhaltung betrieblicher Räume',
      '4360': 'Versicherungen',
      '4390': 'Sonstige Abgaben / Gebühren',
      '4500': 'Kfz-Steuer',
      '4510': 'Kfz-Steuern',
      '4530': 'Laufende Kfz-Betriebskosten',
      '4540': 'Fahrzeug-Reparaturen / TÜV',
      '4600': 'Werbekosten (mobile.de / Inserate)',
      '4673': 'Reisekosten Arbeitnehmer',
      '4900': 'Sachkonto 4900',
      '4910': 'Porto, Telefon und Internet',
      '4920': 'Telekommunikation',
      '4930': 'Bürobedarf',
      '4950': 'Rechts- und Beratungskosten',
      '4955': 'Buchführungskosten (FinTax)',
      '4964': 'Aufwendungen für EDV-Software',
      '4970': 'Nebenkosten des Geldverkehrs',
      '4980': 'Sonstiger Betriebsbedarf',
      '8120': 'Steuerfreie Erlöse',
      '8125': 'Steuerfreie innergem. Lieferungen',
      '8193': 'Erlöse Differenzbesteuerung § 25a',
      '8300': 'Erlöse 7 % USt (Kassenbericht)',
      '8400': 'Erlöse 19 % USt',
    };
    return descriptions[code] || 'SKR03 Sachkonto';
  },

  buildSkr03ExcelWorkbook(items: BookingItem[], yearNum: number | string, monthNum: number | string, title = 'SKR03 Buchungsjournal'): Buffer {
    const wb = XLSX.utils.book_new();

    const headers = [
      'Belegdatum',
      'Belegfeld 1',
      'Buchungstext',
      'Umsatz (EUR)',
      'S/H',
      'Konto',
      'Gegenkonto (SKR03)',
      'SKR03 Bezeichnung',
      'BU-Schlüssel',
      'Währung'
    ];

    const year = String(yearNum);

    const rows = items.map((it) => {
      let dateFormatted = it.belegdatum || '';
      if (/^\d{4}$/.test(dateFormatted)) {
        dateFormatted = `${dateFormatted.slice(0, 2)}.${dateFormatted.slice(2, 4)}.${year}`;
      } else if (/^\d{4}-\d{2}-\d{2}$/.test(dateFormatted)) {
        const [y, m, d] = dateFormatted.split('-');
        dateFormatted = `${d}.${m}.${y}`;
      }

      let gegenkonto = it.gegenkonto;
      if (gegenkonto === it.konto || ['1000', '1200'].includes(gegenkonto)) {
        gegenkonto = it.sh === 'S' ? '8400' : '4900';
      }

      const desc = this.getAccountDescription(gegenkonto);
      const amt = Math.round((Number(it.amount) || 0) * 100) / 100;

      return [
        dateFormatted,
        it.belegfeld1 || '',
        it.buchungstext || 'Beleg',
        amt,
        it.sh || 'H',
        it.konto || '1200',
        gegenkonto,
        desc,
        it.buCode || '',
        it.currency || 'EUR'
      ];
    });

    const sheetData = [headers, ...rows];
    const ws = XLSX.utils.aoa_to_sheet(sheetData);

    ws['!cols'] = [
      { wch: 14 },
      { wch: 18 },
      { wch: 55 },
      { wch: 14 },
      { wch: 6 },
      { wch: 10 },
      { wch: 20 },
      { wch: 38 },
      { wch: 14 },
      { wch: 10 },
    ];

    XLSX.utils.book_append_sheet(wb, ws, 'SKR03 Journal');
    return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  },

  /**
   * Generates the 3 official DATEV EXTF CSV files for the uploaded document & month:
   *   1. EXTF_Buchungen_<YYYYMMDD>_<HHMMSS>_<YEAR>_<M>.csv
   *   2. EXTF_Personenkonten_<YYYYMMDD>_<HHMMSS>_<YEAR>.csv
   *   3. EXTF_Sachkonten_<YYYYMMDD>_<HHMMSS>_<YEAR>.csv
   */
  generateDocumentAndMonthlySKR03Csv(
    doc: DocumentRecord,
    allDocs: DocumentRecord[],
    targetYear: number | string,
    targetMonth: number,
    opts: { allowBlocked?: boolean; writeFiles?: boolean; ignoreLock?: boolean; _openingMemo?: Map<string, number> } = {}
  ): {
    singleCsvContent: string;
    singleCsvFileName: string;
    singleXlsxContent?: Buffer;
    singleXlsxFileName?: string;
    monthlyCsvContent: string;
    monthlyCsvFileName: string;
    monthlyXlsxContent?: Buffer;
    monthlyXlsxFileName?: string;
    buchungenCsvContent: string;
    buchungenCsvFileName: string;
    personenkontenCsvContent: string;
    personenkontenCsvFileName: string;
    sachkontenCsvContent: string;
    sachkontenCsvFileName: string;
    zipBuffer?: Buffer;
    zipFileName: string;
    bookingCount: number;
    monthlyItems: BookingItem[];
    reviewReport: ReviewReport;
    /** Kasse 1000 opening balance used for this month (needed to restore it for locked months). */
    kasseOpeningBalance?: number;
  } {
    const yearNum = Number(targetYear) || new Date().getFullYear();
    const monthNum = targetMonth >= 1 && targetMonth <= 12 ? targetMonth : new Date().getMonth() + 1;
    const monthPadded = String(monthNum).padStart(2, '0');

    clientRulesService.checkRulesFreshness();

    // Cash receipts scanned as a PDF (Kassenbuch scan) whose rows were saved as cash entries are booked by the
    // Kassenbuch (1000). Their Beleg-index copy must not be booked a second time (audit #4: 108.85 became 217.70).
    const isBookedCashScanRecord = (r: any): boolean => {
      const parent = allDocs.find(
        (d) =>
          (r?.document_id && d.id === r.document_id) ||
          (!r?.document_id && r?.source_checksum && d.file_checksum === r.source_checksum && d.client_id === doc.client_id)
      );
      return Boolean((parent?.extracted_data as any)?.cash_entries_saved);
    };

    const now = new Date();
    const datePart = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
    const timePart = `${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}${String(now.getSeconds()).padStart(2, '0')}`;
    const msPart = String(now.getMilliseconds()).padStart(3, '0');
    const sharedTimestamp = `${datePart}${timePart}${msPart}`;

    const timestampBuchungen = sharedTimestamp;
    const timestampSachkonten = sharedTimestamp;
    const timestampPersonen = sharedTimestamp;

    const datumVon = `${yearNum}${monthPadded}01`;
    const lastDay = new Date(yearNum, monthNum, 0).getDate();
    const datumBis = `${yearNum}${monthPadded}${String(lastDay).padStart(2, '0')}`;

    // Extract client metadata & Mandanten-Nr dynamically from client settings / folder
    const exportClientRules = clientRulesService.getRules(doc.client_id);
    const clientSettings = clientRulesService.getClientSettings(doc.client_id);
    console.log(
      `[ClientRules] Export client_id=${doc.client_id || 'NONE'} -> rules=${exportClientRules?.client_id || 'NONE'} (eu_dealers: ${clientSettings.eu_dealers?.length || 0}, company_name: "${clientSettings.company_name || 'NONE'}")`
    );
    const cFolder = doc.client_id ? clientFolderService.resolveClientFolderName(doc.client_id) : '';
    const mandantenNr = resolveDatevMandantNr(cFolder, doc.client_id, clientSettings.mandanten_nr, (exportClientRules as any)?.mandant_nr);
    const beraterNr = resolveDatevBeraterNr(clientSettings);

    const beraterName = clientSettings.berater_name || process.env.DEFAULT_BERATER_NAME || 'berater';
    let rawCompanyName = cFolder
      .replace(/^\d+_/, '')
      .replace(/\s*\(Mandant\)\s*$/i, '')
      .replace(/\bGbmH\b/gi, 'GmbH')
      .replace(/[;"\r\n]/g, '')
      .trim();

    if (!rawCompanyName && clientSettings.company_name) {
      rawCompanyName = clientSettings.company_name;
    }

    const bezeichnungField = rawCompanyName ? `"${rawCompanyName.substring(0, 30)}"` : '';

    // Exact Agenda / DATEV EXTF Header (Version 700 / 12): "EUR" at index 23, 1 at index 20
    const line1 = buildBuchungsstapelHeader({
      timestamp: timestampBuchungen,
      exportedBy: beraterName,
      beraterNr,
      mandantenNr,
      wjBeginn: `${yearNum}0101`,
      datumVon,
      datumBis,
      bezeichnung: bezeichnungField,
    });
    const line2 = EXTF_COLUMNS.map((c) => `"${c}"`).join(';');

    // Collect all documents matching that client + year + month (strict client isolation + no duplicates)
    const monthDocs = allDocs.filter((d) => {
      if (d.is_duplicate) return false;
      if (!d.extracted_data) return false;
      const hasVal =
        Number(d.extracted_data.total_amount) > 0 ||
        (Array.isArray(d.extracted_data.bookings) && d.extracted_data.bookings.length > 0);
      if (!hasVal) return false;
      if (doc.client_id && d.client_id !== doc.client_id) return false;
      if (clientRulesService.isForeignClient(doc.client_id, `${d.original_filename || ''} ${d.extracted_data.supplier_name || ''}`)) {
        return false;
      }
      const resolved = googleDriveService.resolveYearAndMonth(d.extracted_data.invoice_date, d.original_filename);
      return Number(resolved.year) === yearNum && resolved.monthNum === monthNum;
    });

    if (!monthDocs.some((d) => d.id === doc.id)) {
      monthDocs.push(doc);
    }

    // Check optional external monthly fixture overrides
    const isOfficialFixtureMonth =
      monthDocs.some((d) => monthlyDocumentRegistry.match(d.original_filename || '', d.size_bytes || 0) !== null);
    const officialMonthBookings = isOfficialFixtureMonth
      ? monthlyDocumentRegistry.getMonthBookings(monthNum)
      : null;

    const extractDocItems = (d: DocumentRecord): BookingItem[] =>
      d.extracted_data?.bookings && d.extracted_data.bookings.length > 0
        ? d.extracted_data.bookings.map((b) => ({ ...b }))
        : [{
          amount: Number(d.extracted_data?.total_amount) || 0,
          sh: (d.extracted_data?.document_type === 'SALES_INVOICE' ? 'S' : 'H') as 'S' | 'H',
          konto: d.extracted_data?.payment_method === 'cash' ? '1000' : '1200',
          gegenkonto: d.extracted_data?.skr03_account_code || '4900',
          buCode: d.extracted_data?.vat_rate_percent === 19 ? '9' : d.extracted_data?.vat_rate_percent === 7 ? '8' : '',
          belegdatum: this.parseBelegdatum(d.extracted_data?.invoice_date),
          belegfeld1: d.extracted_data?.invoice_number || '',
          buchungstext: d.extracted_data?.supplier_name || '',
          currency: d.extracted_data?.currency || 'EUR',
        }];

    let allMonthlyItems: BookingItem[] = [];
    let hasBankStatement = false;
    let openingBalance: number | undefined;
    let holderInGruendung = false;
    let closingBalance: number | undefined;
    /** Bank closing balance of the previous month's statement(s) — continuity check (warning only). */
    let priorMonthClosingBalance: number | undefined;

    const activeLock = !opts.ignoreLock ? monthLockService.getLock(doc.client_id, yearNum, monthNum) : null;
    let kasseOpeningBalance = clientRulesService.getStartingBalance(doc.client_id, yearNum, '1000') || 0;
    const vinUnresolved = new Set<BookingItem>();
    const reviewScope = reviewService.scopeKey(doc.client_id, yearNum, monthNum);
    let lineKeys = new Map<BookingItem, string>();
    let excluded: Array<{ item: BookingItem; lineKey: string; resolution: any }> = [];
    let resolvedKeys = new Map<string, any>();
    let lineResolutionTargets: LineResolutionTarget[] = [];
    let materializedDecisions: MaterializedDecision[] = [];
    let missingMaterializations: string[] = [];
    const partialPayments: Array<{
      beleg: any;
      item?: BookingItem;
      docAmount: number;
      bankAmount: number;
      restAmount: number;
      type: string;
      partner: string;
      vin?: string;
      debitorKonto?: string;
    }> = [];
    let allClientRecords: any[] = [];
    const priorOpenItems: Array<{
      kind: '1600' | '1400';
      konto: string;
      year: number;
      month: number;
      amount: number;
      remaining: number;
      vin?: string;
      invoiceNo?: string;
      partner: string;
    }> = [];
    let priorOposClearedCount = 0;
    const priorOposClearedDetails: string[] = [];
    const usedBankItems = new Set<BookingItem>();
    const priorMonth3200Vins = new Map<string, number[]>();
    let preResolutionBankBookings: BookingItem[] = [];
    let preResolutionItems: BookingItem[] = [];

    // Pure generic helpers shared across Track 3 and Cross-Month OPOS matching
    const round2Loc = (n: number) => Math.round(n * 100) / 100;
    const normKeyLoc = (s: string) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const normInvOcrLoc = (s: string) => normKeyLoc(s).replace(/b/g, '8').replace(/o/g, '0').replace(/i/g, '1');
    const levLoc = (a: string, b: string): number => {
      if (a === b) return 0;
      const dp = Array.from({ length: b.length + 1 }, (_, j) => j);
      for (let i = 1; i <= a.length; i++) {
        let prev = dp[0];
        dp[0] = i;
        for (let j = 1; j <= b.length; j++) {
          const cur = dp[j];
          dp[j] = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, dp[j], dp[j - 1]);
          prev = cur;
        }
      }
      return dp[b.length];
    };
    // OCR-tolerant name match: 1 edit for tokens >= 5 chars, 2 edits for long tokens >= 8 chars
    // (e.g. contract OCR "Daemballa" vs bank text "Dziemballa").
    const similarTokenLoc = (a: string, b: string) =>
      a === b ||
      (a.length >= 5 && b.length >= 5 && levLoc(a, b) <= 1) ||
      (a.length >= 8 && b.length >= 8 && levLoc(a, b) <= 2);
    const stopTokens = /^(gmbh|auto|autohaus|automotive|audi|opel|ford|mercedes|benz|tesla|bmw|vw|motor|cars|handel|systems|assekuranz|service|sale|kauf|bank|stadt|kreis|firma|herr|frau|einfache|fahrt|rechnung|station|sb|jet|aral|shell|esso|freie|tankstelle|straße|strasse)$/;
    const oposStopTokens =
      /^(gmbh|mbh|ug|ag|kg|ohg|gbr|auto|autohaus|automotive|automobile|audi|opel|adam|corsa|ford|mercedes|benz|tesla|model|bmw|volkswagen|vw|fiat|hyundai|cupra|ateca|land|rover|range|evoque|arteon|motor|motors|cars|handel|systems|assekuranz|service|sale|kauf|verkauf|ankauf|kaufvertrag|vertrag|fahrzeug|gebrauchtwagen|bank|volksbank|sparkasse|stadt|kreis|firma|herr|frau|einfache|fahrt|rechnung|rechnungsbetrag|station|sb|jet|aral|shell|esso|freie|tankstelle|straße|strasse|zahlung|anzahlung|restzahlung|schlusszahlung|teilzahlung|barzahlung|überweisung|ueberweisung|erfuellung|erfüllung|inzahlungnahme|offene|posten|debitor|kreditor|privat|privatkunden|kunde|kunden|euro|fuer|für|nicht|oder|aber|sowie|durch|wegen|nach|ohne|sein|wird|wurde|haben|sind|eref|svwz|iban|sepa|lastschrift|gutschrift|storno|entgelt|securego|plus|echtzeit|inhaber|betrag)$/;
    const extractDistinctiveTokens = (s: string) =>
      (s || '')
        .toLowerCase()
        .split(/[^a-zäöüß]+/)
        .filter((t) => t.length >= 4 && !stopTokens.test(t));
    const extractOposDistinctiveTokens = (s: string) =>
      (s || '')
        .toLowerCase()
        .split(/[^a-zäöüß]+/)
        .filter((t) => t.length >= 4 && !oposStopTokens.test(t));
    const hasExplicitCashPhrase = (raw: string): boolean =>
      /(?:bar\s+erhalten|betrag\s+(?:in\s+bar\s+|dankend\s+)?erhalten|quittiert|kaufpreis\s+wurde\s+in\s+bar|komplett\s+bar\s+(?:bezahlt|gezahlt|erhalten)|gesamtbetrag\s+(?:wurde\s+)?(?:in\s+)?bar\s+(?:bezahlt|gezahlt|erhalten)|in\s+bar\s+(?:bezahlt|gezahlt|erhalten))/i.test(
        raw || ''
      );
    const hasExplicitTransferPhrase = (raw: string): boolean =>
      /(?:überwiesen|ueberwiesen|per\s*.{0,2}berweisung|wird\s+.{0,2}berwiesen|zahlungsvereinbarung)/i.test(raw || '');
    const isExplicitFullCash = (raw: string): boolean =>
      hasExplicitCashPhrase(raw) && !hasExplicitTransferPhrase(raw);
    const extractWrittenCashPart = (raw: string, total: number): number => {
      let sum = 0;
      const txt = raw || '';
      const patterns = [
        /(\d{1,3}(?:\.\d{3})+|\d{3,6})(?:[.,](?:\d{2}|-))?\s*(?:,-|\.-)?\s*(?:EUR|€|Euro)?\s*(?:wurden?\s+)?(?:in\s+)?(?:bar\s*(?:gezahlt|bezahlt|erhalten|quittiert)|betrag\s+erhalten|quittiert)/gi,
        /(?:bar\s+erhalten|betrag\s+erhalten|barzahlung|quittiert)\s*[:=]?\s*(\d{1,3}(?:\.\d{3})+|\d{3,6})(?:[.,](?:\d{2}|-))?\s*(?:,-|\.-)?\s*(?:EUR|€|Euro)?/gi,
      ];
      const seenPos = new Set<number>();
      for (const re of patterns) {
        for (const m of txt.matchAll(re)) {
          if (m.index !== undefined && seenPos.has(m.index)) continue;
          const v = parseFloat(m[1].replace(/\./g, '').replace(',', '.'));
          if (!isNaN(v) && v > 0 && v < total - 0.5) {
            sum += v;
            if (m.index !== undefined) seenPos.add(m.index);
          }
        }
      }
      return round2Loc(sum);
    };

    if (activeLock) {
      allMonthlyItems = activeLock.bookings.map((b) => ({ ...b }));
      hasBankStatement = allMonthlyItems.some((it) => it.konto === '1200');
      openingBalance = activeLock.opening_balance;
      closingBalance = activeLock.closing_balance;
      if (activeLock.kasse_opening_balance !== undefined) {
        kasseOpeningBalance = activeLock.kasse_opening_balance;
      }
      lineKeys = reviewService.assignLineKeys(allMonthlyItems);
      // A locked month was approved through the Review Gate: every frozen line was confirmed at that moment.
      // The frozen snapshot carries no Beleg links / saved answers, so without this every former question
      // (refund account, large cash, unknown payee) would re-open and block the approved month.
      for (const it of allMonthlyItems) {
        const k = lineKeys.get(it);
        if (k && !resolvedKeys.has(k)) {
          resolvedKeys.set(k, {
            action: 'ACCEPT',
            gegenkonto: it.gegenkonto,
            buCode: it.buCode || '',
            note: 'Frozen at month approval',
            resolved_by: activeLock.locked_by || 'month-lock',
            resolved_at: activeLock.locked_at,
          });
        }
      }
      // Older locks were stored without the Kasse opening balance -> restore it from a read-only recompute.
      if (activeLock.kasse_opening_balance === undefined) {
        try {
          const fresh = this.generateDocumentAndMonthlySKR03Csv(doc, allDocs, yearNum, monthNum, {
            allowBlocked: true,
            writeFiles: false,
            ignoreLock: true,
            _openingMemo: (opts as any)._openingMemo,
          } as any);
          if (typeof fresh.kasseOpeningBalance === 'number') kasseOpeningBalance = fresh.kasseOpeningBalance;
        } catch (lockOpenErr) {
          console.warn(`[MonthLock] Kasse opening recompute for ${yearNum}-${monthPadded} failed:`, lockOpenErr);
        }
      }
      console.log(`[MonthLock] ${yearNum}-${monthPadded} (${doc.client_id}) is LOCKED — serving frozen snapshot (${allMonthlyItems.length} rows, locked_at=${activeLock.locked_at})`);
    } else {
      if (officialMonthBookings && officialMonthBookings.length > 0) {
        allMonthlyItems = [...officialMonthBookings];
        hasBankStatement = true;
      } else {
        // 3-Track Separation: Bank Statements (1200) vs Kasse (1000) vs Bank Belege (Invoices/Receipts)
        const isBankStmt = (d: DocumentRecord): boolean => {
          if (d.uploadSlot === 'Bankbelege' || /bankbelege/i.test(d.original_filename || '')) {
            return false;
          }
          return (
            d.paymentChannel === 'statement' ||
            d.uploadSlot === 'Kontoauszug' ||
            d.extracted_data?.document_type === 'BANK_STATEMENT' ||
            /kontoauszug|1200[-_ ]?bank|bank[-_]\d+/i.test(d.original_filename || '')
          );
        };

        const isKasseDoc = (d: DocumentRecord): boolean =>
          !isBankStmt(d) &&
          (d.paymentChannel === 'kasse' ||
            d.uploadSlot === 'Kassebelege' ||
            (d.paymentChannel !== 'bank' &&
              d.uploadSlot !== 'Bankbelege' &&
              /kasse/i.test(d.original_filename || '') &&
              !/bankbeleg/i.test(d.original_filename || '')) ||
            d.extracted_data?.payment_method === 'cash');

        const rawBankDocs = monthDocs.filter(isBankStmt);
        // Deduplicate bank statements by content signature (checksum, opening/closing balance + row count,
        // first/last transaction signature, or normalized filename without "(1)" / "(2)" suffixes)
        // so uploading "Kontoauszug (1).pdf" and "Kontoauszug (2).pdf" never double-counts balances or rows.
        const getBankDocDedupKey = (bd: DocumentRecord): string => {
          if (bd.file_checksum) return `chk:${bd.file_checksum}`;
          const ext = bd.extracted_data;
          const bks = extractDocItems(bd);
          if (typeof ext?.opening_balance === 'number' && typeof ext?.closing_balance === 'number') {
            return `bal:${ext.opening_balance.toFixed(2)}|${ext.closing_balance.toFixed(2)}|${bks.length}`;
          }
          if (bks.length > 0) {
            const first = bks[0];
            const last = bks[bks.length - 1];
            return `tx:${bks.length}|${first.belegdatum}|${Number(first.amount).toFixed(2)}|${last.belegdatum}|${Number(last.amount).toFixed(2)}`;
          }
          const cleanFn = (bd.original_filename || bd.id)
            .toLowerCase()
            .replace(/\s*\(\d+\)\s*(?=\.[a-z0-9]+$|$)/gi, '')
            .replace(/[_\s-]+copy(?=\.[a-z0-9]+$|$)/gi, '')
            .trim();
          return `fn:${cleanFn}`;
        };
        const bankDocsMap = new Map<string, DocumentRecord>();
        for (const bd of rawBankDocs) {
          bankDocsMap.set(getBankDocDedupKey(bd), bd);
        }
        const bankDocs = Array.from(bankDocsMap.values());
        holderInGruendung = bankDocs.some((bdoc) => Boolean(bdoc.extracted_data?.holder_in_gruendung));
        const kasseDocs = monthDocs.filter(isKasseDoc);
        const belegDocs = monthDocs.filter((d) => !isBankStmt(d) && !isKasseDoc(d));

        if (bankDocs.length > 0) {
          hasBankStatement = true;
          // Opening/closing balance for the reconciliation control check (sum of all statements this month)
          const withBalances = bankDocs.filter(
            (bd) => typeof bd.extracted_data?.opening_balance === 'number' && typeof bd.extracted_data?.closing_balance === 'number'
          );
          if (withBalances.length === bankDocs.length) {
            openingBalance = Number(withBalances[0].extracted_data!.opening_balance);
            const sumDelta = withBalances.reduce(
              (s, bd) => s + (Number(bd.extracted_data!.closing_balance) - Number(bd.extracted_data!.opening_balance)),
              0
            );
            closingBalance = Math.round((openingBalance + sumDelta) * 100) / 100;
          }
          // Continuity: previous month's statement closing balance (same client, same rules as this month).
          try {
            const prevYear = monthNum === 1 ? yearNum - 1 : yearNum;
            const prevMonth = monthNum === 1 ? 12 : monthNum - 1;
            const prevBankMap = new Map<string, DocumentRecord>();
            for (const pd of allDocs) {
              if (pd.is_duplicate || !pd.extracted_data) continue;
              if (doc.client_id && pd.client_id !== doc.client_id) continue;
              if (!isBankStmt(pd)) continue;
              const pr = googleDriveService.resolveYearAndMonth(pd.extracted_data.invoice_date, pd.original_filename);
              if (Number(pr.year) !== prevYear || pr.monthNum !== prevMonth) continue;
              prevBankMap.set(getBankDocDedupKey(pd), pd);
            }
            const prevBankDocs = Array.from(prevBankMap.values());
            const prevWithBalances = prevBankDocs.filter(
              (pd) => typeof pd.extracted_data?.opening_balance === 'number' && typeof pd.extracted_data?.closing_balance === 'number'
            );
            if (prevBankDocs.length > 0 && prevWithBalances.length === prevBankDocs.length) {
              const prevOpening = Number(prevWithBalances[0].extracted_data!.opening_balance);
              const prevDelta = prevWithBalances.reduce(
                (s, pd) => s + (Number(pd.extracted_data!.closing_balance) - Number(pd.extracted_data!.opening_balance)),
                0
              );
              priorMonthClosingBalance = Math.round((prevOpening + prevDelta) * 100) / 100;
            }
          } catch (prevErr) {
            console.warn(`[Bank Continuity] prior-month balance for ${yearNum}-${monthPadded} could not be read:`, (prevErr as Error)?.message || prevErr);
          }
          // Track 1: Bank Statement is the Single Source of Truth for Konto 1200
          // Use occurrence-indexed keys per statement document so two separate same-day same-amount
          // card payments within ONE statement are NEVER dropped, while duplicate re-uploads are deduplicated.
          const bankItems: BookingItem[] = [];
          const seenBankKeys = new Set<string>();
          for (const bd of bankDocs) {
            const docKeyCounts = new Map<string, number>();
            const rawItems = extractDocItems(bd);
            for (let idx = 0; idx < rawItems.length; idx++) {
              const item = rawItems[idx];
              if (Number(item.amount) === 0) continue;
              if (clientRulesService.isForeignClient(doc.client_id, item.buchungstext || '')) continue;
              const datum = (item.belegdatum || '').replace(/[^0-9]/g, '').slice(-4);
              const baseKey = `${datum}|${Number(item.amount).toFixed(2)}|${item.sh}|${(item.buchungstext || '').slice(0, 35).toLowerCase()}`;
              const occ = (docKeyCounts.get(baseKey) || 0) + 1;
              docKeyCounts.set(baseKey, occ);
              const dedupKey = `${baseKey}#${occ}`;
              if (!seenBankKeys.has(dedupKey)) {
                seenBankKeys.add(dedupKey);
                const bTxt = item.buchungstext || '';
                const nextItem = rawItems[idx + 1];
                const alreadyFollowedBySplitFee =
                  nextItem &&
                  nextItem.konto === '1200' &&
                  nextItem.gegenkonto === '4970' &&
                  Math.abs((Number(nextItem.amount) || 0) - 0.80) < 0.01 &&
                  String(nextItem.belegdatum || '').replace(/[^0-9]/g, '').slice(-4) === datum &&
                  /echtzeit-überweisung entgelt/i.test(nextItem.buchungstext || '');
                const amtNum = Number(item.amount) || 0;
                const endsIn80 = Math.abs(Math.round(amtNum * 100) % 100) === 80;
                const rawStmtText = (bd.extracted_data as any)?.raw_text || '';
                const hasFeeKeyword =
                  /(?:entg|entgelt|echtzeit|securego|secure|gebühr)/i.test(bTxt) ||
                  /(?:entg|entgelt|echtzeit|securego)/i.test(rawStmtText);
                const hasFeeMatch =
                  item.sh === 'H' &&
                  !alreadyFollowedBySplitFee &&
                  amtNum > 0.80 &&
                  ((endsIn80 && hasFeeKeyword) || /(?:entg|entgelt|gebühr)[:\s]*0[,.]80|securego.*0[,.]80/i.test(bTxt));
                const atmMatch =
                  item.sh === 'H'
                    ? bTxt.match(/Auszahlung\s+(\d{1,3}(?:\.\d{3})*,\d{2})\s*EUR\s+Entgelt\s+(\d{1,3}(?:\.\d{3})*,\d{2})\s*EUR/i)
                    : null;
                const alreadyFollowedByAtmFee =
                  nextItem &&
                  nextItem.konto === '1200' &&
                  nextItem.gegenkonto === '4970' &&
                  String(nextItem.belegdatum || '').replace(/[^0-9]/g, '').slice(-4) === datum &&
                  /geldautomat|auszahlung entgelt/i.test(nextItem.buchungstext || '');
                const implicitAtmFee =
                  item.sh === 'H' &&
                    item.gegenkonto === '1360' &&
                    amtNum > 100 &&
                    Math.round((amtNum % 100) * 100) / 100 === 5.95
                    ? 5.95
                    : 0;
                const atmFeeAmt = atmMatch
                  ? parseFloat(atmMatch[2].replace(/\./g, '').replace(',', '.'))
                  : implicitAtmFee;
                if (!alreadyFollowedByAtmFee && atmFeeAmt > 0 && amtNum > atmFeeAmt) {
                  const cashBase = parseFloat((amtNum - atmFeeAmt).toFixed(2));
                  bankItems.push({
                    ...item,
                    amount: cashBase,
                    gegenkonto: '1360',
                    buchungstext: `${bTxt.split(/\s+-\s+/)[0]} - Auszahlung ${cashBase.toFixed(2).replace('.', ',')} EUR`.slice(0, 60),
                    konto: item.konto || '1200',
                  });
                  bankItems.push({
                    amount: atmFeeAmt,
                    sh: 'H',
                    konto: '1200',
                    gegenkonto: '4970',
                    buCode: '',
                    belegdatum: item.belegdatum,
                    belegfeld1: '',
                    belegfeld2: '',
                    buchungstext: 'Geldautomat Auszahlung Entgelt',
                    currency: item.currency || 'EUR',
                  });
                } else if (hasFeeMatch && amtNum > 0.80) {
                  // Split into main transaction and 0.80 EUR instant fee, stripping fee marker so it is never double-split
                  const baseAmt = parseFloat((amtNum - 0.80).toFixed(2));
                  const cleanedText = bTxt
                    .replace(/\s*(?:securego\s*plus\s*)?(?:entg|entgelt|gebühr)[:\s]*0[,.]80(?:\s*eur)?(?:\s*entgelt)?/gi, '')
                    .replace(/\s*securego(?:\s*plus)?/gi, '')
                    .replace(/\s+/g, ' ')
                    .trim()
                    .slice(0, 60);
                  bankItems.push({
                    ...item,
                    amount: baseAmt,
                    buchungstext: cleanedText || bTxt,
                    konto: item.konto || '1200',
                  });
                  bankItems.push({
                    amount: 0.80,
                    sh: 'H',
                    konto: '1200',
                    gegenkonto: '4970',
                    buCode: '',
                    belegdatum: item.belegdatum,
                    belegfeld1: '',
                    belegfeld2: '',
                    buchungstext: 'Echtzeit-Überweisung Entgelt (SecureGo)',
                    currency: item.currency || 'EUR',
                  });
                } else {
                  bankItems.push({ ...item, konto: item.konto || '1200' });
                }
              }
            }
          }

          // Clear any previously persisted matchedBeleg/matchedBy so Track 3 & Track 4 always re-match cleanly
          for (const bi of bankItems) {
            delete bi.matchedBeleg;
            delete bi.matchedBy;
          }

          // Track 2: Match Bank Belege (Invoices/Receipts) against Bank Statement rows (enrich, NEVER duplicate into 1200)
          const belegItems = belegDocs.flatMap(extractDocItems);
          for (const beleg of belegItems) {
            const belegAmt = Number(beleg.amount) || 0;
            if (belegAmt <= 0) continue;

            const matchedBank = bankItems.find((b) => {
              const diff = Math.abs((Number(b.amount) || 0) - belegAmt);
              // Match exact amount OR +0,80 EUR Echtzeit-Überweisung fee
              const isAmtMatch = diff < 0.05 || Math.abs(diff - 0.80) < 0.05;
              if (!isAmtMatch) return false;

              const bText = (b.buchungstext || '').toLowerCase();
              const invText = (beleg.buchungstext || '').toLowerCase();

              // 1. Check if invoice number or VIN matches
              if (beleg.belegfeld1 && isValidBelegfeld1Reference(beleg.belegfeld1)) {
                const refClean = beleg.belegfeld1.replace(/[^A-Za-z0-9]/g, '').toLowerCase();
                if (refClean.length >= 4 && bText.replace(/[^A-Za-z0-9]/g, '').includes(refClean)) {
                  return true;
                }
              }

              // 2. Distinct partner name tokens (>= 4 chars, excluding generic words)
              const stopWords = new Set(['gmbh', 'kaufvertrag', 'rechnung', 'gutschrift', 'storno', 'auto', 'automobile', 'kunde', 'firma', 'service', 'center', 'beleg', 'barzahlung']);
              const partnerTokens = invText
                .split(/[^a-z0-9äöüß]+/)
                .filter((w) => w.length >= 4 && !stopWords.has(w));
              if (partnerTokens.length > 0 && partnerTokens.some((tok) => bText.includes(tok))) {
                return true;
              }

              return false;
            });

            if (matchedBank) {
              if (beleg.matchedBeleg) {
                matchedBank.matchedBeleg = beleg.matchedBeleg;
              }
              if (!matchedBank.belegfeld1 && beleg.belegfeld1 && isValidBelegfeld1Reference(beleg.belegfeld1) && !/^\d{5}\s/.test(beleg.belegfeld1)) {
                if (isBelegfeld1ValidForBankLine(beleg.belegfeld1, matchedBank)) {
                  matchedBank.belegfeld1 = beleg.belegfeld1;
                }
              }
              if (['4900', '4930'].includes(matchedBank.gegenkonto) && beleg.gegenkonto && !['1000', '1200', '4900'].includes(beleg.gegenkonto)) {
                matchedBank.gegenkonto = beleg.gegenkonto;
                matchedBank.buCode = beleg.buCode || matchedBank.buCode;
              }
              if (matchedBank.sh === 'S' && beleg.gegenkonto === '8193') {
                matchedBank.gegenkonto = '8193';
                matchedBank.buCode = '';
              }
            }
          }

          if (bankItems.length === 0) {
            hasBankStatement = false;
          }
          allMonthlyItems.push(...bankItems);

          // Collect all 17-char VINs (including glued VINs, excluding IBANs) already present on Bank (1200) this month so Kasse never double-books them
          const bankVins = new Set<string>();
          const stripIbans = (s: string) =>
            (s || '')
              .toUpperCase()
              .replace(/\bIBAN\s*[:.]?\s*[A-Z]{2}\s*\d{2}(?:\s*[A-Z0-9]){11,30}/g, ' ')
              .replace(/\b[A-Z]{2}\d{2}[\s]?[0-9]{4}[\s]?[0-9]{4}[\s]?[0-9]{4}[\s]?[0-9]{4}[\s]?[0-9]{0,4}\b/g, ' ')
              .replace(/\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b/g, (m) => (m.length !== 17 || /^[A-Z]{2}\d{15}$/.test(m) ? ' ' : m));
          const vinExtractRegex = /(?<![A-Z0-9])([A-HJ-NPR-Z]{2,3}[A-HJ-NPR-Z0-9]{8,9}\d{5,6})(?![0-9])/g;
          for (const b of bankItems) {
            const bTxt = `${b.buchungstext || ''} ${b.belegfeld1 || ''}`;
            const v1 = extractVinFromText(bTxt);
            if (v1) bankVins.add(v1);
            const matches = stripIbans(bTxt).match(vinExtractRegex);
            if (matches) {
              matches.forEach((v) => {
                if (!/^[A-Z]{2}\d{15}$/.test(v) && !/^DE\d{8}/.test(v)) bankVins.add(v);
              });
            }
          }

          const bookedKasseKeys = new Set<string>();
          // A Beleg (supplier invoice / receipt) that a bank line of this month already pays must never be booked a
          // second time via Kasse or as an open Kreditor invoice. Match = same amount (or net*1.19 when OCR read the
          // net total) AND (invoice/customer number in the bank text OR a distinctive partner name token).
          const normTxtLoc = (t: string) =>
            String(t || '')
              .toLowerCase()
              .replace(/ä/g, 'a')
              .replace(/ö/g, 'o')
              .replace(/ü/g, 'u')
              .replace(/ß/g, 'ss');
          const GENERIC_PARTNER_TOKENS = /^(gmbh|kassenbeleg|rechnung|deutschland|lieferant|service|automobile|autohaus|tankstelle|station|kg|ohg|co|und|der|die|das|von|fur|mbh|ug|ag|gbr|auto)$/;
          const findBankLinePayingBeleg = (r: { id?: string; amount: number; invoiceNo?: string | null; partner?: string | null }) => {
            const amt = Number(r.amount) || 0;
            if (!(amt > 0)) return null;
            const inv = normTxtLoc(r.invoiceNo || '').replace(/[^a-z0-9]/g, '');
            const tokens = normTxtLoc(r.partner || '')
              .split(/[^a-z0-9]+/)
              .filter((t) => t.length >= 5 && !GENERIC_PARTNER_TOKENS.test(t));
            // short company names (e.g. "FSP GmbH") only as a whole word
            const shortTokens = normTxtLoc(r.partner || '')
              .split(/[^a-z0-9]+/)
              .filter((t) => t.length >= 3 && t.length < 5 && /[a-z]/.test(t) && !GENERIC_PARTNER_TOKENS.test(t));
            for (const b of bankItems) {
              if (String(b.sh).toUpperCase() !== 'H') continue;
              const bAmt = Number(b.amount) || 0;
              const amtHit = Math.abs(bAmt - amt) < 0.01 || Math.abs(bAmt - Math.round(amt * 119) / 100) <= 0.05;
              if (!amtHit) continue;
              if ((b.matchedBeleg as any)?.id && r.id && (b.matchedBeleg as any).id === r.id) return b;
              const bTxt = normTxtLoc(`${b.buchungstext || ''} ${b.belegfeld1 || ''}`);
              const bCompact = bTxt.replace(/[^a-z0-9]/g, '');
              if (inv.length >= 5 && bCompact.includes(inv)) return b;
              if (tokens.some((t) => bCompact.includes(t.slice(0, 5)))) return b;
              if (shortTokens.some((t) => new RegExp(`(^|[^a-z0-9])${t}([^a-z0-9]|$)`).test(bTxt))) return b;
            }
            return null;
          };

          // Track 3: Strict direction-aware, exclusive (1 bank line -> 1 doc), multi-line payment matching & genuine Kassenbelege booking
          const clientRecords = belegIndexService.getClientIndex(doc.client_id, yearNum, monthNum, 0).filter((r) => !isBookedCashScanRecord(r));
          allClientRecords = clientRecords;

          const extractBankInvLoc = (b: BookingItem): string => {
            const bf = (b.belegfeld1 || '').trim();
            if (bf && bf.length >= 4 && !/^bank/i.test(bf)) return normKeyLoc(bf);
            const m = (b.buchungstext || '').match(/(?:rechnungsnummer|rechnungsnr|r\.?\s*nr\.?|renr|rechnung|rn|rg)[:\s/-]*(\d{1,4}\/\d{4}|\d{4}-[a-z0-9]{4,8}|\d{5,12}|2024-\d{3,6})/i);
            return m ? normKeyLoc(m[1]) : '';
          };
          const extractWrittenSplitPayoffs = (raw: string): Array<{ amount: number; payeeTokens: string[] }> => {
            const out: Array<{ amount: number; payeeTokens: string[] }> = [];
            for (const m of (raw || '').matchAll(
              /(\d{1,3}(?:\.\d{3})*,\s*\d{2})\s*(?:EUR|€|Euro)?\s*(?:wurden?\s+)?an\s+(?:die\s+|den\s+|das\s+)?([A-Za-zÄÖÜäöüß0-9\s.-]{3,35}?)\s*(?:abgel.{1,2}st|überwiesen|ueberwiesen|gezahlt)/gi
            )) {
              const amt = parseFloat(m[1].replace(/\./g, '').replace(/\s+/g, '').replace(',', '.'));
              const pWords = m[2]
                .toLowerCase()
                .split(/[^a-zäöüß0-9]+/)
                .filter((w) => w.length >= 2 && !/^(die|den|das|der|kunden|verkäufer|verkaeufer|bank)$/.test(w));
              if (!isNaN(amt) && amt > 0 && pWords.length > 0) {
                out.push({ amount: round2Loc(amt), payeeTokens: pWords });
              }
            }
            return out;
          };
          const attachBelegIfMissing = (b: BookingItem, r: any, by: string) => {
            if (!b.matchedBeleg) {
              b.matchedBy = b.matchedBy || by;
              b.matchedBeleg = {
                id: r.id,
                source_file: r.source_file,
                pages: r.pages,
                partner: r.partner,
                invoiceNo: r.invoiceNo,
                vin: r.vin,
                amount: r.amount,
                taxClause: r.taxClause,
                snippet: r.matchedLineSnippet,
                document_id: r.document_id,
              };
            }
          };

          const monthRecords = clientRecords.filter(
            (r) =>
              r.month === monthNum &&
              r.year === yearNum &&
              r.amount > 0 &&
              !clientRulesService.isForeignClient(doc.client_id, `${r.partner} ${r.source_file}`)
          );
          const allDocInvoices = new Set(
            monthRecords.map((r) => (r.invoiceNo ? normKeyLoc(r.invoiceNo) : '')).filter((x) => x.length >= 4)
          );
          const usedBankIndices = new Set<number>();
          const matchedBankSumByRecord = new Map<string, number>();

          const bankMatchCandidates = monthRecords.filter(
            (r) =>
              r.type !== 'FINANZBERICHT' &&
              r.type !== 'PLATFORM_STATEMENT' &&
              !(r.type === 'QA24_SALE' && (r.handwrittenCorrection || r.doubleReadMismatch)) &&
              !isExplicitFullCash(r.rawText)
          );
          const checkMakeVinMismatch = (text: string, vin: string): boolean => {
            if (!vin || vin.length < 3) return false;
            const vPrefix = vin.slice(0, 3).toUpperCase();
            const lower = text.toLowerCase();
            const makes: Array<{ make: RegExp; validWmi: string[] }> = [
              { make: /\bopel\b/i, validWmi: ['W0L', 'W0V', 'SED'] },
              { make: /\btesla\b/i, validWmi: ['5YJ', 'XP7', '7G2', 'LRW'] },
              { make: /\bvolkswagen|vw\b/i, validWmi: ['WVW', 'WVG', 'WV1', 'WV2', 'WV3', '3VW'] },
              { make: /\bmercedes|benz\b/i, validWmi: ['WDB', 'WDD', 'WDC', 'WDF', 'WMX', '4JG'] },
              { make: /\bbmw\b/i, validWmi: ['WBA', 'WBS', 'WBX'] },
              { make: /\baudi\b/i, validWmi: ['WAU', 'WA1'] },
              { make: /\bhyundai\b/i, validWmi: ['KMH', 'TMA', 'NLH', 'MAL'] },
              { make: /\bfiat\b/i, validWmi: ['ZFA'] },
              { make: /\bford\b/i, validWmi: ['WF0', '1FA', '1FT'] },
            ];
            for (const m of makes) {
              if (m.make.test(lower)) {
                const explicitMake = new RegExp(`(?:Marke|Modell)[^\\n\\r]{0,30}${m.make.source}`, 'i').test(lower) || m.make.test(lower);
                if (explicitMake && !m.validWmi.some((w) => vPrefix.startsWith(w))) {
                  return true;
                }
              }
            }
            return false;
          };

          const isRecordFromKasseDoc = (rec: any): boolean => {
            if (!rec) return false;
            if (/kasse/i.test(rec.source_file || '') && !/bankbeleg/i.test(rec.source_file || '')) return true;
            const parentDoc = allDocs.find(
              (d) =>
                (rec.document_id && d.id === rec.document_id) ||
                (rec.source_checksum && d.file_checksum === rec.source_checksum) ||
                (d.original_filename && rec.source_file && d.original_filename.toLowerCase() === rec.source_file.toLowerCase())
            );
            return parentDoc?.paymentChannel === 'kasse' || parentDoc?.uploadSlot === 'Kassebelege';
          };

          const attachMatchesForPass = (allowPartialMulti: boolean) => {
            for (const r of bankMatchCandidates) {
              if (matchedBankSumByRecord.has(r.id)) continue;
              const expectedSh = r.type === 'QA24_SALE' ? 'S' : 'H';
              const rInvNorm = r.invoiceNo ? normKeyLoc(r.invoiceNo) : '';
              const rInvOcr = r.invoiceNo ? normInvOcrLoc(r.invoiceNo) : '';
              let rVin = r.vin || '';
              if (rVin && checkMakeVinMismatch(r.rawText || '', rVin)) {
                const allVins = extractAllVins(r.rawText || '');
                const altVin = allVins.find((v) => !checkMakeVinMismatch(r.rawText || '', v) && v !== rVin);
                rVin = altVin || '';
              }
              const pTokens = extractDistinctiveTokens(r.partner || '');

              const lineMatchesDoc = (b: BookingItem): { ok: boolean; score: number; by: string } => {
                if (String(b.sh).toUpperCase() !== expectedSh) return { ok: false, score: 0, by: '' };
                const bTxtRaw = `${b.buchungstext || ''} ${b.belegfeld1 || ''}`;
                const bTxtLower = bTxtRaw.toLowerCase();
                if (clientRulesService.isOwner(doc.client_id, bTxtLower)) {
                  return { ok: false, score: 0, by: 'Owner line' };
                }
                // A vehicle contract partner can also be landlord/supplier: rent, energy, insurance or salary payments
                // are never a payment on a vehicle contract (unless the line names a VIN).
                if (
                  (r.type === 'QA24_PURCHASE' || r.type === 'QA24_SALE') &&
                  /\b(miete|pacht|nebenkosten|strom|versicherung|gehalt|lohn)\b/i.test(bTxtLower) &&
                  !extractVinFromText(bTxtRaw)
                ) {
                  return { ok: false, score: 0, by: 'non-vehicle payment' };
                }
                const bInv = extractBankInvLoc(b);
                const bInvOcr = bInv ? normInvOcrLoc(bInv) : '';
                const bVin = extractVinFromText(bTxtRaw);

                // Do not match a bank line whose explicit invoice number belongs to a DIFFERENT known document
                if (bInv && rInvNorm && bInv !== rInvNorm && bInvOcr !== rInvOcr && allDocInvoices.has(bInv)) {
                  return { ok: false, score: 0, by: '' };
                }
                if (rInvNorm && rInvNorm.length >= 4 && bInv && (bInv === rInvNorm || (bInvOcr.length >= 6 && bInvOcr === rInvOcr))) {
                  return { ok: true, score: 100, by: `Rechnungsnummer ${r.invoiceNo}` };
                }
                if (rVin && bVin && !areVinsFuzzyEqual(rVin, bVin, 2)) {
                  return { ok: false, score: 0, by: '' };
                }
                // Partner name match: FIRST priority key over VIN
                const bTokens = extractDistinctiveTokens(bTxtRaw);
                const nameMatch = pTokens.some((pt) => bTxtLower.includes(pt) || bTokens.some((bt) => similarTokenLoc(pt, bt)));
                if (nameMatch) {
                  if (bVin && rVin && !areVinsFuzzyEqual(rVin, bVin, 2)) {
                    return { ok: false, score: 0, by: 'Partner and VIN conflict' };
                  }
                  return { ok: true, score: 90, by: `Partner ${r.partner}` };
                }

                const isContract = r.type === 'QA24_SALE' || r.type === 'QA24_PURCHASE' || r.type === 'CONTRACT';
                if (isContract) {
                  // Bug 1: Only bank lines whose PARTNER NAME matches the contract partner may reduce the open rest.
                  // Never count a bank line just because amount or VIN alone matches.
                  return { ok: false, score: 0, by: '' };
                }

                if (rVin && (bTxtLower.includes(rVin.toLowerCase()) || bTxtLower.includes(rVin.slice(-7).toLowerCase()) || (bVin && areVinsFuzzyEqual(rVin, bVin, 2)))) {
                  return { ok: true, score: 70, by: `VIN ${rVin}` };
                }
                // Exact card/receipt amount match (±0.05 EUR for rounding credit notes like -0.01) across ±7 days (including month boundary)
                if ((r.type === 'RECEIPT' || r.type === 'SUPPLIER_INVOICE') && Math.abs((Number(b.amount) || 0) - r.amount) <= 0.05) {
                  const rD = parseInt((r.belegdatum || '01').slice(0, 2), 10) || 1;
                  const rM = parseInt((r.belegdatum || '0101').slice(2, 4), 10) || monthNum;
                  const bD = parseInt((b.belegdatum || '01').slice(0, 2), 10) || 1;
                  const bM = parseInt((b.belegdatum || '0101').slice(2, 4), 10) || monthNum;
                  if (Math.abs(rM * 30 + rD - (bM * 30 + bD)) <= 7) {
                    return { ok: true, score: 50, by: `Betrag ${r.amount.toFixed(2)} €` };
                  }
                }
                // Written split payoff / Ablösung in QA24_PURCHASE (e.g. "12.147,11 EUR wurden an die VW Bank abgelöst")
                if (r.type === 'QA24_PURCHASE' && expectedSh === 'H') {
                  const splits = extractWrittenSplitPayoffs(r.rawText);
                  for (const sp of splits) {
                    if (Math.abs((Number(b.amount) || 0) - sp.amount) <= 0.50 && sp.payeeTokens.some((pt) => bTxtLower.includes(pt))) {
                      return { ok: true, score: 85, by: `Ablösung / Teilzahlung ${sp.amount.toFixed(2)} €` };
                    }
                  }
                }
                return { ok: false, score: 0, by: '' };
              };

              if (!allowPartialMulti) {
                // Pass 1: Exact full single-line payment matches (no line claimed twice)
                let bestIdx = -1;
                let bestScore = -1;
                let bestBy = '';
                for (let idx = 0; idx < bankItems.length; idx++) {
                  if (usedBankIndices.has(idx)) continue;
                  const b = bankItems[idx];
                  const amtDiff = Math.abs((Number(b.amount) || 0) - r.amount);
                  if (amtDiff >= 0.50) continue;
                  const res = lineMatchesDoc(b);
                  // Same score (e.g. two "ARAL 8,99" lines for two Aral receipts): the line closest to the receipt date wins.
                  // The date bonus is < 1 point, so it never beats a stronger identity match.
                  const rDt = parseInt((r.belegdatum || '').slice(2, 4), 10) * 31 + parseInt((r.belegdatum || '').slice(0, 2), 10);
                  const bDt = parseInt((b.belegdatum || '').slice(2, 4), 10) * 31 + parseInt((b.belegdatum || '').slice(0, 2), 10);
                  const dateBonus = Number.isFinite(rDt) && Number.isFinite(bDt) ? (60 - Math.min(Math.abs(rDt - bDt), 60)) / 100 : 0;
                  const effScore = res.score + dateBonus;
                  if (res.ok && effScore > bestScore) {
                    bestScore = effScore;
                    bestIdx = idx;
                    bestBy = res.by;
                  }
                }
                if (bestIdx >= 0) {
                  usedBankIndices.add(bestIdx);
                  usedBankItems.add(bankItems[bestIdx]);
                  attachBelegIfMissing(bankItems[bestIdx], r, bestBy);
                  if (r.type === 'QA24_SALE') {
                    if (isRecordFromKasseDoc(r)) {
                      const pk = skr03AccountRules.resolveOrCreatePersonenkonto(doc.client_id, r.partner, 'debitor');
                      bankItems[bestIdx].gegenkonto = pk.konto;
                      bankItems[bestIdx].buCode = '';
                    } else {
                      bankItems[bestIdx].gegenkonto = r.skr03Account || (r.taxClause === 'EU' ? '8125' : r.taxClause === '19' ? '8400' : '8193');
                      bankItems[bestIdx].buCode = r.buCode || '';
                    }
                  } else if (r.type === 'QA24_PURCHASE' && r.partner) {
                    const pk = skr03AccountRules.resolveOrCreatePersonenkonto(doc.client_id, r.partner, 'kreditor');
                    bankItems[bestIdx].gegenkonto = pk.konto;
                    bankItems[bestIdx].buCode = '';
                  }
                  matchedBankSumByRecord.set(r.id, round2Loc(Number(bankItems[bestIdx].amount) || 0));
                }
              } else {
                // Pass 2: Sum ALL unused same-direction bank lines matching this document (multi-tranche / partial payments)
                const hits: Array<{ idx: number; amt: number; by: string }> = [];
                for (let idx = 0; idx < bankItems.length; idx++) {
                  if (usedBankIndices.has(idx)) continue;
                  const b = bankItems[idx];
                  const amt = Number(b.amount) || 0;
                  if (!(amt > 0) || amt > r.amount + 5.0) continue;
                  const res = lineMatchesDoc(b);
                  // In Pass 2 require stronger identity (>=70 for vehicle contracts, >=100 invoiceNo for small receipts/invoices)
                  const minPass2Score = r.type === 'RECEIPT' || r.type === 'SUPPLIER_INVOICE' ? 100 : 70;
                  if (res.ok && res.score >= minPass2Score) {
                    hits.push({ idx, amt, by: res.by });
                  }
                }
                if (hits.length > 0) {
                  let sum = 0;
                  for (const h of hits) {
                    if (sum + h.amt <= r.amount + 5.0) {
                      usedBankIndices.add(h.idx);
                      usedBankItems.add(bankItems[h.idx]);
                      attachBelegIfMissing(bankItems[h.idx], r, h.by);
                      if (r.type === 'QA24_SALE') {
                        if (isRecordFromKasseDoc(r)) {
                          const pk = skr03AccountRules.resolveOrCreatePersonenkonto(doc.client_id, r.partner, 'debitor');
                          bankItems[h.idx].gegenkonto = pk.konto;
                          bankItems[h.idx].buCode = '';
                        } else {
                          bankItems[h.idx].gegenkonto = r.skr03Account || (r.taxClause === 'EU' ? '8125' : r.taxClause === '19' ? '8400' : '8193');
                          bankItems[h.idx].buCode = r.buCode || '';
                        }
                      } else if (r.type === 'QA24_PURCHASE' && r.partner) {
                        const pk = skr03AccountRules.resolveOrCreatePersonenkonto(doc.client_id, r.partner, 'kreditor');
                        bankItems[h.idx].gegenkonto = pk.konto;
                        bankItems[h.idx].buCode = '';
                      }
                      sum = round2Loc(sum + h.amt);
                    }
                  }
                  if (sum > 0) {
                    matchedBankSumByRecord.set(r.id, sum);
                  }
                }
              }
            }
          };

          // Seller name recovery: a vehicle purchase whose seller name OCR could not read (empty partner) can never be
          // matched to its payment (matching needs the partner name) and becomes an unnamed open Kreditor while the
          // payment stays "receipt missing" -> risk of booking the same purchase twice. If exactly ONE outgoing bank line
          // has the same amount, is within 10 days and names someone who also appears in the document text
          // (e.g. "Mercedes Benz AG ... Hakani" paying off the seller's financing), take that name from the document.
          {
            const dayNo = (ddmm: string) => {
              const d = parseInt((ddmm || '').slice(0, 2), 10) || 1;
              const m = parseInt((ddmm || '').slice(2, 4), 10) || monthNum;
              return m * 31 + d;
            };
            const nameStop = /nummer$|^(vertrag|leasing|finanz|finance|financial|services|frankfurt|wiesbaden|hofheim|mainz|darmstadt|offenbach|flörsheim|floersheim)$/;
            for (const r of bankMatchCandidates) {
              if (r.type !== 'QA24_PURCHASE' || String(r.partner || '').trim()) continue;
              const raw = String(r.rawText || '');
              if (!raw) continue;
              const hits: Array<{ tok: string }> = [];
              for (const b of bankItems) {
                if (String(b.sh).toUpperCase() !== 'H') continue;
                if (Math.abs((Number(b.amount) || 0) - r.amount) >= 0.5) continue;
                if (Math.abs(dayNo(b.belegdatum || '') - dayNo(r.belegdatum || '')) > 10) continue;
                const tok = extractOposDistinctiveTokens(b.buchungstext || '').find(
                  (t) => t.length >= 5 && !nameStop.test(t) && new RegExp(`(^|[^a-zäöüß])${t}([^a-zäöüß]|$)`, 'i').test(raw)
                );
                if (tok) hits.push({ tok });
              }
              if (hits.length !== 1) continue;
              const tok = hits[0].tok;
              const at = raw.toLowerCase().search(new RegExp(`(^|[^a-zäöüß])${tok}([^a-zäöüß]|$)`));
              const tokStart = at < 0 ? -1 : raw.toLowerCase().indexOf(tok, at);
              const before = tokStart > 0 ? raw.slice(0, tokStart) : '';
              const prev = before.match(/([A-ZÄÖÜ][a-zäöüß]{2,})[ \t]+$/); // first name on the same line, e.g. "Shudja"
              const first = prev && !oposStopTokens.test(prev[1].toLowerCase()) ? `${prev[1]} ` : '';
              const last = (tokStart >= 0 ? raw.slice(tokStart, tokStart + tok.length) : tok).toLowerCase().replace(/^./, (c) => c.toUpperCase());
              r.partner = `${first}${last}`.trim();
              console.log(`[Seller Recovery] ${r.source_file} p.${(r.pages || []).join(',')} ${r.amount.toFixed(2)} € seller name not read by OCR -> "${r.partner}" (named in the paying bank line)`);
            }
          }

          attachMatchesForPass(false);
          attachMatchesForPass(true);

          // Restaurant-specific bookings: Finanzbericht (POS), Platform Statements (1410 + fees + §13b), Mixed VAT split (3300/3400)
          const isRestaurantClient = clientRulesService.getRules(doc.client_id)?.business_type === 'restaurant';
          if (isRestaurantClient) {
            // 1. Bank platform payouts -> 1200 an 1410
            for (const bi of allMonthlyItems) {
              if (bi.konto !== '1200' || bi.sh !== 'S') continue;
              const bLower = (bi.buchungstext || '').toLowerCase();
              if (/takeaway|lieferando|orderyoyo|order\s*smart|uber\s*payments/i.test(bLower)) {
                bi.gegenkonto = '1410';
                bi.buCode = '';
                if (/takeaway|derdengelden|uber\s*payments/i.test(bLower) && !bi.buchungstext?.includes('§13b')) {
                  bi.buchungstext = `${bi.buchungstext} (§13b)`.slice(0, 60);
                }
              }
            }

            // 1b. Bargeldeinzahlung Bank (1200 S an 1360) -> Kasse counter-entry (1000 H an 1360)
            const hasKasse1360 = (amt: number, dt: string) =>
              allMonthlyItems.some(
                (x) => x.konto === '1000' && x.gegenkonto === '1360' && x.sh === 'H' && Math.abs(Number(x.amount) - amt) < 0.05 && x.belegdatum === dt
              );
            for (const bi of [...allMonthlyItems]) {
              if (bi.konto === '1200' && bi.sh === 'S' && bi.gegenkonto === '1360' && !hasKasse1360(bi.amount, bi.belegdatum)) {
                allMonthlyItems.push({
                  amount: bi.amount,
                  sh: 'H',
                  konto: '1000',
                  gegenkonto: '1360',
                  buCode: '',
                  belegdatum: bi.belegdatum,
                  belegfeld1: '1360',
                  belegfeld2: '',
                  buchungstext: `Bargeldeinzahlung Bank (${bi.belegdatum})`,
                  currency: 'EUR',
                });
              }
            }

            // 2. Mixed VAT grocery receipts (Lidl/Aldi/Rewe: A 7% / B 19%) -> split into 3300 (7%) + 3400 (19%)
            const recordById = new Map(monthRecords.map((r) => [r.id, r]));
            for (let idx = allMonthlyItems.length - 1; idx >= 0; idx--) {
              const bi = allMonthlyItems[idx];
              if (bi.konto !== '1200' || bi.sh !== 'H' || !bi.matchedBeleg?.id) continue;
              const rec = recordById.get(bi.matchedBeleg.id);
              if (!rec?.vatSplits || rec.vatSplits.length < 2) continue;
              const splitItems: BookingItem[] = rec.vatSplits.map((sp) => ({
                ...bi,
                amount: sp.brutto,
                gegenkonto: sp.account,
                buCode: sp.buCode,
                buchungstext: `${bi.buchungstext} (${sp.rate}%)`.slice(0, 60),
              }));
              allMonthlyItems.splice(idx, 1, ...splitItems);
            }

            // 3. Finanzbericht daily POS reports -> 1000 an 8300/8400 (cash) + 1410 an 8300/8400 (online)
            for (const r of monthRecords) {
              if (r.type !== 'FINANZBERICHT' || !r.finanzbericht) continue;
              const fb = r.finanzbericht;
              if (fb.cash7Brutto > 0) {
                allMonthlyItems.push({
                  amount: fb.cash7Brutto, sh: 'S', konto: '1000', gegenkonto: '8300', buCode: '',
                  belegdatum: fb.belegdatum, belegfeld1: 'POS', belegfeld2: '',
                  buchungstext: `Finanzbericht Bar 7% ${fb.date}`, currency: 'EUR', matchedBeleg: r,
                });
              }
              if (fb.cash19Brutto > 0) {
                allMonthlyItems.push({
                  amount: fb.cash19Brutto, sh: 'S', konto: '1000', gegenkonto: '8400', buCode: '',
                  belegdatum: fb.belegdatum, belegfeld1: 'POS', belegfeld2: '',
                  buchungstext: `Finanzbericht Bar 19% ${fb.date}`, currency: 'EUR', matchedBeleg: r,
                });
              }
              if (fb.online7Brutto > 0) {
                allMonthlyItems.push({
                  amount: fb.online7Brutto, sh: 'S', konto: '1410', gegenkonto: '8300', buCode: '',
                  belegdatum: fb.belegdatum, belegfeld1: 'POS', belegfeld2: '',
                  buchungstext: `Finanzbericht Online 7% ${fb.date}`, currency: 'EUR', matchedBeleg: r,
                });
              }
              if (fb.online19Brutto > 0) {
                allMonthlyItems.push({
                  amount: fb.online19Brutto, sh: 'S', konto: '1410', gegenkonto: '8400', buCode: '',
                  belegdatum: fb.belegdatum, belegfeld1: 'POS', belegfeld2: '',
                  buchungstext: `Finanzbericht Online 19% ${fb.date}`, currency: 'EUR', matchedBeleg: r,
                });
              }
            }

            // 4. Platform statement fees -> 4600/4970 an 1410 (flag §13b for NL platforms)
            for (const r of monthRecords) {
              if (r.type !== 'PLATFORM_STATEMENT' || !r.platformStatement) continue;
              const ps = r.platformStatement;
              if (ps.feesGross > 0) {
                allMonthlyItems.push({
                  amount: ps.feesGross,
                  sh: 'H',
                  konto: '1410',
                  gegenkonto: '4600',
                  buCode: ps.reverseCharge13b ? '' : '9',
                  belegdatum: r.belegdatum,
                  belegfeld1: r.invoiceNo || ps.platform.toUpperCase(),
                  belegfeld2: '',
                  buchungstext: `${ps.platform} Gebühren${ps.reverseCharge13b ? ' (§13b Steuerberater)' : ''}`.slice(0, 60),
                  currency: 'EUR',
                  matchedBeleg: r,
                });
              }
            }
          }

          for (const r of monthRecords) {
            if (r.type === 'FINANZBERICHT' || r.type === 'PLATFORM_STATEMENT' || r.type === 'OTHER') continue;

            // Generic Deal Settlement for Sales Contracts (Kaufverträge)
            if (r.type === 'QA24_SALE') {
              if (r.handwrittenCorrection || r.doubleReadMismatch) {
                // Bug 3: Do not book printed value with handwritten correction
                continue;
              }

              const bankSum = matchedBankSumByRecord.get(r.id) || 0;
              const isKasseZone = isRecordFromKasseDoc(r);

              // Bankbelege sale fully settled via bank statement -> bank statement line already booked 1200 / 8193
              if (!isKasseZone && bankSum >= r.amount - 0.50) {
                continue;
              }

              // Check for Inzahlungnahme / trade-in purchase contract for the SAME partner (Bug 2)
              let tradeInAmt = 0;
              const rTokens = extractDistinctiveTokens(r.partner || '');
              const tradeInRecord = monthRecords.find((p) => {
                if (p.id === r.id || p.type !== 'QA24_PURCHASE') return false;
                const pCombined = `${p.partner || ''} ${p.rawText || ''}`.toLowerCase();
                const hasVerrechnet = /inzahlungnahme|verrechnet|verrechnung|altfahrzeug/i.test(pCombined);
                const pTokens = extractDistinctiveTokens(p.partner || '');
                const samePartner = rTokens.some((rt) => pTokens.some((pt) => similarTokenLoc(rt, pt)));
                return hasVerrechnet && samePartner;
              });

              if (tradeInRecord) {
                tradeInAmt = Number(tradeInRecord.amount) || 0;
              }

              // Evidence check before creating REST_CASH question:
              // a) Cash wording in contract
              const hasCashWording =
                /bar\b|bar\s*erhalten|barzahlung|betrag\s*erhalten|quittiert|bar\s*bezahlt/i.test(r.rawText || '') ||
                Boolean(r.paidCash) ||
                r.paidBy === 'bar';

              const restCheck = round2Loc(r.amount - bankSum - tradeInAmt);

              // b) Same month Kassebelege payment receipt doc for partner/VIN with amount equal to rest (±1 EUR)
              const matchingKasseDoc = monthRecords.find((p) => {
                if (p.id === r.id || p.type === 'QA24_PURCHASE' || !isRecordFromKasseDoc(p)) return false;
                if (bookedKasseKeys.has(`CASH_DOC:${p.id}`)) return false;
                const isPaymentReceipt =
                  p.type === 'RECEIPT' ||
                  /quittung|bar\s*erhalten|bar\s*ausgezahlt|restzahlung\s*bar|barzahlung|betrag\s*erhalten/i.test(p.rawText || '') ||
                  Boolean(p.paidCash) ||
                  p.paidBy === 'bar';
                if (!isPaymentReceipt) return false;
                const amtDiff = Math.abs((Number(p.amount) || 0) - restCheck);
                if (amtDiff > 1.0) return false;
                if (r.vin && p.vin && r.vin.toLowerCase() === p.vin.toLowerCase()) return true;
                if (r.partner && p.partner) {
                  const pTokensK = extractDistinctiveTokens(p.partner);
                  return rTokens.some((rt) => pTokensK.some((pt) => similarTokenLoc(rt, pt)));
                }
                return false;
              });

              const hasCashEvidence = isKasseZone || hasCashWording || Boolean(matchingKasseDoc);

              // Pure 100% cash sale with NO bank lines and NO trade-in in Kasse -> 1000 an 8193
              if (hasCashEvidence && bankSum < 0.01 && tradeInAmt < 0.01) {
                const saleAccount = r.skr03Account || (r.taxClause === 'EU' ? '8125' : r.taxClause === '19' ? '8400' : '8193');
                const dedupKey = `SALE_CASH:${r.id}`;
                if (!bookedKasseKeys.has(dedupKey)) {
                  bookedKasseKeys.add(dedupKey);
                  if (matchingKasseDoc) bookedKasseKeys.add(`CASH_DOC:${matchingKasseDoc.id}`);
                  allMonthlyItems.push({
                    amount: r.amount,
                    sh: 'S',
                    konto: '1000',
                    gegenkonto: saleAccount,
                    buCode: '',
                    belegdatum: r.belegdatum,
                    belegfeld1: r.vin || r.invoiceNo || '',
                    belegfeld2: '',
                    buchungstext: `Verkauf bar ${r.vin || ''} ${r.partner}`.trim().slice(0, 60),
                    currency: 'EUR',
                    matchedBeleg: r,
                  });
                }
                continue;
              }

              // Service client with direct bank booking (not Soll-Versteuerung): an own sales invoice that is not
              // paid yet is booked when the money arrives (1200 an 8400) - no open Debitor item now.
              if (r.ownServiceSale && bankSum < 0.01 && isDirectBookingClient(doc.client_id)) {
                console.log(`[Direct booking] own invoice ${r.invoiceNo || ''} ${r.partner || ''} ${Number(r.amount).toFixed(2)} € not paid yet -> booked when paid`);
                continue;
              }
              const debitorPk = skr03AccountRules.resolveOrCreatePersonenkonto(doc.client_id, r.partner, 'debitor');
              const debKey = `DEBITOR:${debitorPk.konto}:${r.id}`;
              if (!bookedKasseKeys.has(debKey)) {
                bookedKasseKeys.add(debKey);

                const saleAccount = r.skr03Account || (r.taxClause === 'EU' ? '8125' : r.taxClause === '19' ? '8400' : '8193');
                const saleText = `Verkauf ${r.vin || ''} ${r.partner}`.trim();
                allMonthlyItems.push({
                  amount: r.amount,
                  sh: 'S',
                  konto: debitorPk.konto,
                  gegenkonto: saleAccount,
                  buCode: '',
                  belegdatum: r.belegdatum,
                  belegfeld1: r.vin || r.invoiceNo || debitorPk.konto,
                  belegfeld2: '',
                  buchungstext: saleText.slice(0, 60),
                  currency: 'EUR',
                  matchedBeleg: r,
                });

                if (tradeInRecord && tradeInAmt > 0) {
                  const tradeKey = `TRADE_IN:${tradeInRecord.id}`;
                  if (!bookedKasseKeys.has(tradeKey)) {
                    bookedKasseKeys.add(tradeKey);
                    allMonthlyItems.push({
                      amount: tradeInAmt,
                      sh: 'H',
                      konto: debitorPk.konto,
                      gegenkonto: '3200',
                      buCode: '',
                      belegdatum: r.belegdatum,
                      belegfeld1: tradeInRecord.vin || '',
                      belegfeld2: '',
                      buchungstext: `Inzahlungnahme ${tradeInRecord.vin || ''} ${r.partner}`.trim().slice(0, 60),
                      currency: 'EUR',
                      matchedBeleg: tradeInRecord,
                    });
                  }
                }

                // Rest R = T - bank - trade-in
                const restR = round2Loc(r.amount - bankSum - tradeInAmt);
                if (restR > 0.01) {
                  const writtenCash = extractWrittenCashPart(r.rawText, r.amount);
                  if (hasCashEvidence) {
                    const cashRestKey = `CASH_REST:${r.id}`;
                    if (!bookedKasseKeys.has(cashRestKey)) {
                      bookedKasseKeys.add(cashRestKey);
                      if (matchingKasseDoc) bookedKasseKeys.add(`CASH_DOC:${matchingKasseDoc.id}`);
                      allMonthlyItems.push({
                        amount: restR,
                        sh: 'S',
                        konto: '1000',
                        gegenkonto: debitorPk.konto,
                        buCode: '',
                        belegdatum: r.belegdatum,
                        belegfeld1: debitorPk.konto,
                        belegfeld2: '',
                        buchungstext: `${r.partner} - Restzahlung bar ${r.vin || ''}`.trim().slice(0, 60),
                        currency: 'EUR',
                        matchedBeleg: r,
                      });
                    }
                  } else if (writtenCash > 0) {
                    const cashAmt = round2Loc(Math.min(writtenCash, restR));
                    allMonthlyItems.push({
                      amount: cashAmt,
                      sh: 'S',
                      konto: '1000',
                      gegenkonto: debitorPk.konto,
                      buCode: '',
                      belegdatum: r.belegdatum,
                      belegfeld1: debitorPk.konto,
                      belegfeld2: '',
                      buchungstext: `${r.partner} - Barzahlung ${r.vin || ''}`.trim().slice(0, 60),
                      currency: 'EUR',
                      matchedBeleg: r,
                    });
                    const remainingAfterCash = round2Loc(restR - cashAmt);
                    if (remainingAfterCash > 0.01 && !hasExplicitTransferPhrase(r.rawText)) {
                      partialPayments.push({
                        beleg: r,
                        item: undefined,
                        docAmount: r.amount,
                        bankAmount: round2Loc(bankSum + tradeInAmt + cashAmt),
                        restAmount: remainingAfterCash,
                        type: r.type,
                        partner: r.partner,
                        vin: r.vin || undefined,
                        debitorKonto: debitorPk.konto,
                      });
                    }
                  } else {
                    // Saboot na mile tabhi REST_CASH question
                    if (!hasExplicitTransferPhrase(r.rawText)) {
                      partialPayments.push({
                        beleg: r,
                        item: undefined,
                        docAmount: r.amount,
                        bankAmount: round2Loc(bankSum + tradeInAmt),
                        restAmount: restR,
                        type: r.type,
                        partner: r.partner,
                        vin: r.vin || undefined,
                        debitorKonto: debitorPk.konto,
                      });
                    }
                  }
                }
              }
              continue;
            }

            // Generic Purchase Contract (Kreditor)
            // A CASH purchase (contract in the Kassebelege / marked bar, no bank payment, no transfer wording) is paid
            // from the Kasse right away -> skip the open Kreditor here and let the cash branch below book 1000 an 3200.
            // Before, every purchase became an open "3200 an Kreditor" and the Kasse never went down (ACS Trade 53.000).
            const purchaseBankSum = r.type === 'QA24_PURCHASE' ? matchedBankSumByRecord.get(r.id) || 0 : 0;
            const isCashPurchase =
              r.type === 'QA24_PURCHASE' &&
              purchaseBankSum < 0.5 &&
              r.paidBy !== 'überweisung' &&
              r.paidBy !== 'karte' &&
              !/per\s*.{0,2}berweisung|zahlungsvereinbarung|wird\s+.{0,2}berwiesen/i.test(r.rawText || '') &&
              !/inzahlungnahme|verrechnet|verrechnung|altfahrzeug/i.test(`${r.partner || ''} ${r.rawText || ''}`) &&
              (isExplicitFullCash(r.rawText || '') || r.paidCash || r.paidBy === 'bar' || isRecordFromKasseDoc(r));
            if (r.type === 'QA24_PURCHASE' && !isCashPurchase) {
              const tradeKey = `TRADE_IN:${r.id}`;
              // Trade-in purchase ("verrechnet"/Inzahlungnahme) for a sale to the SAME partner is booked
              // against that partner's Debitor in the sale branch -> never create a separate Kreditor.
              const pTokensTI = extractDistinctiveTokens(r.partner || '');
              const isTradeInForSale =
                /inzahlungnahme|verrechnet|verrechnung|altfahrzeug/i.test(`${r.partner || ''} ${r.rawText || ''}`) &&
                monthRecords.some(
                  (s) =>
                    s.type === 'QA24_SALE' &&
                    extractDistinctiveTokens(s.partner || '').some((st) => pTokensTI.some((pt) => similarTokenLoc(st, pt)))
                );
              if (bookedKasseKeys.has(tradeKey) || isTradeInForSale) continue;

              const kreditorPk = skr03AccountRules.resolveOrCreatePersonenkonto(doc.client_id, r.partner, 'kreditor');
              const kredKey = `KREDITOR:${kreditorPk.konto}:${r.amount}`;
              if (!bookedKasseKeys.has(kredKey)) {
                bookedKasseKeys.add(kredKey);
                allMonthlyItems.push({
                  amount: r.amount,
                  sh: 'S',
                  konto: '3200',
                  gegenkonto: kreditorPk.konto,
                  buCode: '',
                  belegdatum: r.belegdatum,
                  belegfeld1: r.vin || '',
                  belegfeld2: '',
                  buchungstext: `Ankauf ${r.vin || ''} ${r.partner}`.trim().slice(0, 60),
                  currency: 'EUR',
                  matchedBeleg: r,
                });
              }
              continue;
            }

            // Generic Unpaid Supplier Invoice (no bank line matched -> expense / Kreditor, invoiceNo from OCR)
            if (r.type === 'SUPPLIER_INVOICE') {
              const bankSum = matchedBankSumByRecord.get(r.id) || 0;
              if (bankSum < 0.50 && !r.paidCash && r.paidBy !== 'bar') {
                const payingBank = findBankLinePayingBeleg(r);
                if (payingBank) {
                  console.log(
                    `[Beleg Dedup] ${r.partner || ''} ${Number(r.amount).toFixed(2)} € already paid by bank line ${payingBank.belegdatum} "${(payingBank.buchungstext || '').slice(0, 40)}" -> no Kreditor invoice`
                  );
                  continue;
                }
                // Service client with direct bank booking (not Soll-Versteuerung): a supplier invoice without a bank
                // payment is not booked now (no open Kreditor) - it is booked from the bank line that pays it.
                if (isDirectBookingClient(doc.client_id)) {
                  console.log(`[Direct booking] ${r.partner || ''} ${Number(r.amount).toFixed(2)} € has no bank payment -> not booked (open receipt)`);
                  continue;
                }
                const kreditorPk = skr03AccountRules.resolveOrCreatePersonenkonto(doc.client_id, r.partner, 'kreditor');
                const invKey = `UNPAID_INV:${r.id}`;
                // A supplier invoice for a VEHICLE (VIN / vehicle words, large amount) is a purchase of goods,
                // never a repair/expense account (Smarttarif24 Audi SQ8 35.700 was booked on 4540 with 7%).
                const unpaidInvAccount = (() => {
                  const raw = String(r.rawText || '');
                  const vehicleVin = r.vin || extractVinFromText(raw);
                  const looksVehicle =
                    r.amount >= 5000 &&
                    (Boolean(vehicleVin) || /\b(fahrzeug|fahrgestell|fin|erstzulassung|kilometerstand|km-stand)\b/i.test(raw));
                  if (looksVehicle) {
                    // 19% VAT shown on the invoice: either the rate text ("MwSt. 19 %", "19,00 % USt") or the VAT amount itself
                    // (gross * 19/119, e.g. 35.700 -> "5.700,00") appears in the OCR text.
                    const vat19 = Math.round(r.amount * 19 / 119 * 100) / 100;
                    const vatInt = Math.floor(vat19);
                    const vatCents = String(Math.round((vat19 - vatInt) * 100)).padStart(2, '0');
                    const vatForms = vat19 >= 1 ? [
                      `${vatInt.toLocaleString('de-DE')},${vatCents}`,
                      `${vatInt},${vatCents}`,
                      `${vatInt.toLocaleString('en-US')}.${vatCents}`,
                      `${vatInt}.${vatCents}`,
                    ] : [];
                    const rawNoSpace = raw.replace(/[ \u00a0]/g, '');
                    const withVat =
                      r.taxClause === '19' ||
                      /19(?:[.,]0{1,2})?\s*%\s*(mwst|ust|umsatzsteuer|vat)|(mwst|ust|umsatzsteuer|vat)[^\n]{0,25}19(?:[.,]0{1,2})?\s*%/i.test(raw) ||
                      vatForms.some((f) => rawNoSpace.includes(f));
                    return withVat ? { konto: '3400', buCode: '' } : { konto: '3200', buCode: '' };
                  }
                  const byPartner = skr03Mapper.suggestAccount(r.partner || '', '', 19)?.code;
                  if (r.skr03Account === '4920' && byPartner && !['4900', '4920'].includes(byPartner)) return { konto: byPartner, buCode: r.buCode || '9' };
                  return { konto: r.skr03Account || '4540', buCode: r.buCode || '9' };
                })();
                if (!bookedKasseKeys.has(invKey)) {
                  bookedKasseKeys.add(invKey);
                  allMonthlyItems.push({
                    amount: r.amount,
                    sh: 'S',
                    // The OCR/AI account of older index records may be stale (e.g. 'mobile' -> 4920 Telefon); a
                    // confident partner-name match in the SKR03 dictionary wins over a stored 4920.
                    konto: unpaidInvAccount.konto,
                    gegenkonto: kreditorPk.konto,
                    buCode: unpaidInvAccount.buCode,
                    belegdatum: r.belegdatum,
                    belegfeld1: r.invoiceNo || '',
                    belegfeld2: '',
                    buchungstext: `${r.partner || 'Lieferant'} - Rg ${r.invoiceNo || ''}`.trim().slice(0, 60),
                    currency: 'EUR',
                    matchedBeleg: r,
                  });
                }
                continue;
              }
            }
            const bankSum = matchedBankSumByRecord.get(r.id) || 0;

            if (bankSum >= r.amount - 0.50) {
              // Fully settled via bank statement -> never book in Kasse, never create Restbetrag question
              continue;
            }

            if (bankSum > 0) {
              // Partially paid by bank -> subtract ALL bank payments and any explicit written cash component
              const rest = round2Loc(r.amount - bankSum);
              const writtenCash = extractWrittenCashPart(r.rawText, r.amount);
              const isSale = (r.type as string) === 'QA24_SALE';
              const cashGegenkonto = isSale ? r.skr03Account || '8193' : '3200';
              const ref = (isSale ? r.invoiceNo || r.vin : r.vin || r.invoiceNo) || '';

              if (
                writtenCash > 0 &&
                (Math.abs(rest - writtenCash) <= 0.50 ||
                  /restbetrag\s+wird\s+.{0,2}berwiesen|wurden?\s+.{0,2}berwiesen/i.test(r.rawText))
              ) {
                // Document explicitly states how much was paid in cash (and remaining is paid/to be paid via bank transfer) -> book only written cash part!
                allMonthlyItems.push({
                  amount: writtenCash,
                  sh: isSale ? 'S' : 'H',
                  konto: '1000',
                  gegenkonto: cashGegenkonto,
                  buCode: '',
                  belegdatum: r.belegdatum,
                  belegfeld1: ref,
                  belegfeld2: '',
                  buchungstext: `${r.partner} - Baranteil (${r.vin || r.invoiceNo || 'Barzahlung'})`.slice(0, 60),
                  currency: 'EUR',
                  matchedBeleg: r,
                });
                continue;
              }

              if (rest > 0.50) {
                const restItem: BookingItem = {
                  amount: rest,
                  sh: isSale ? 'S' : 'H',
                  konto: '1000',
                  gegenkonto: cashGegenkonto,
                  buCode: '',
                  belegdatum: r.belegdatum,
                  belegfeld1: ref,
                  belegfeld2: '',
                  buchungstext: `${r.partner} - Restbetrag (${r.vin || r.invoiceNo || 'Teilzahlung'})`.slice(0, 60),
                  currency: 'EUR',
                  matchedBeleg: r,
                };
                allMonthlyItems.push(restItem);
                partialPayments.push({
                  beleg: r,
                  item: restItem,
                  docAmount: r.amount,
                  bankAmount: bankSum,
                  restAmount: rest,
                  type: r.type,
                  partner: r.partner,
                  vin: r.vin || undefined,
                });
              }
              continue;
            }

            // No bank line matched -> check whether explicit partial cash + bank transfer or full Kasse booking
            if (r.paidBy === 'karte') continue;
            const writtenCashNoBank = extractWrittenCashPart(r.rawText, r.amount);
            if (writtenCashNoBank > 0) {
              const isSale = (r.type as string) === 'QA24_SALE';
              const cashGegenkonto = isSale ? r.skr03Account || '8193' : '3200';
              const ref = (isSale ? r.invoiceNo || r.vin : r.vin || r.invoiceNo) || '';
              const dedupKey = `PARTCASH:${r.id}:${writtenCashNoBank}`;
              if (!bookedKasseKeys.has(dedupKey)) {
                bookedKasseKeys.add(dedupKey);
                allMonthlyItems.push({
                  amount: writtenCashNoBank,
                  sh: isSale ? 'S' : 'H',
                  konto: '1000',
                  gegenkonto: cashGegenkonto,
                  buCode: '',
                  belegdatum: r.belegdatum,
                  belegfeld1: ref,
                  belegfeld2: '',
                  buchungstext: `${r.partner} - Baranteil (${r.vin || r.invoiceNo || 'Barzahlung'})`.slice(0, 60),
                  currency: 'EUR',
                  matchedBeleg: r,
                });
              }
              continue;
            }
            if (r.paidBy === 'überweisung' || /per\s*.{0,2}berweisung|zahlungsvereinbarung/i.test(r.rawText)) {
              // Document explicitly paid via bank transfer (e.g. Willi Kaiser) -> never Kasse
              continue;
            }

            // Cash purchase (Ankaufvertrag / Kaufvertrag QA24 = Käufer in Bar)
            if ((r.type as string) === 'QA24_PURCHASE' && (isExplicitFullCash(r.rawText) || r.paidCash || r.paidBy === 'bar' || isRecordFromKasseDoc(r))) {
              const dedupKey = `PURCHASE:${r.vin || r.partner}:${r.amount}`;
              if (bookedKasseKeys.has(dedupKey)) continue;
              bookedKasseKeys.add(dedupKey);

              // The same car may (also) have been paid by bank transfer, e.g. contract "in bar" 16.500 but
              // 14.000 transferred to the seller's account with the VIN in the transfer text. Those bank lines
              // are already booked on 3200 -> only the rest can have been paid in cash (no double purchase).
              const vinPaidByBank = r.vin
                ? round2Loc(
                    bankItems
                      .filter(
                        (b) =>
                          String(b.sh).toUpperCase() === 'H' &&
                          // only real payments of the purchase price count, not small fees that mention the VIN
                          // (Zulassung, Transport, 152,89 € in 05/2024) -> at least 1.000 € and 30 % of the price
                          (Number(b.amount) || 0) >= Math.max(1000, r.amount * 0.3) &&
                          extractAllVins(`${b.buchungstext || ''} ${b.belegfeld1 || ''}`).some((v) => areVinsFuzzyEqual(v, r.vin!, 1))
                      )
                      .reduce((sum, b) => sum + (Number(b.amount) || 0), 0)
                  )
                : 0;
              const cashAmount = round2Loc(r.amount - vinPaidByBank);
              if (vinPaidByBank > 0) {
                console.log(
                  `[VIN Dedup] cash purchase ${r.vin} ${r.amount.toFixed(2)} €: ${vinPaidByBank.toFixed(2)} € already paid by bank -> cash ${Math.max(cashAmount, 0).toFixed(2)} €`
                );
              }
              if (cashAmount <= 0.5) continue;

              allMonthlyItems.push({
                amount: cashAmount,
                sh: 'H',
                konto: '1000',
                gegenkonto: '3200',
                buCode: '',
                belegdatum: r.belegdatum,
                belegfeld1: r.vin || r.invoiceNo || '',
                belegfeld2: '',
                buchungstext: (vinPaidByBank > 0
                  ? `${r.partner || 'Fahrzeugeinkauf'} - Baranteil (${r.vin})`
                  : r.partner ? `${r.partner} - ${r.vin || 'Fahrzeugeinkauf'}` : `Fahrzeugeinkauf${r.vin ? ' ' + r.vin : ''}`).slice(0, 60),
                currency: 'EUR',
                matchedBeleg: r,
              });
              continue;
            }

            // QA24 sale invoice in cash (or with §25a and not received in bank) -> 1000 an 8193
            if ((r.type as string) === 'QA24_SALE' && (isExplicitFullCash(r.rawText) || r.paidCash || r.paidBy === 'bar' || isRecordFromKasseDoc(r))) {
              const dedupKey = `SALE:${r.vin || r.invoiceNo || r.partner}:${r.amount}`;
              if (bookedKasseKeys.has(dedupKey)) continue;
              bookedKasseKeys.add(dedupKey);

              allMonthlyItems.push({
                amount: r.amount,
                sh: 'S',
                konto: '1000',
                gegenkonto: r.skr03Account || '8193',
                buCode: '',
                belegdatum: r.belegdatum,
                belegfeld1: r.invoiceNo || r.vin || '',
                belegfeld2: '',
                buchungstext: `${r.partner} - ${r.vin || r.invoiceNo || 'Fahrzeugverkauf'}`.slice(0, 60),
                currency: 'EUR',
                matchedBeleg: r,
              });
              continue;
            }

            // Authority fee receipt (Gebühr) -> 4390 an 1000 (no VAT).
            // Service clients: only with cash evidence - a fee receipt without a bank line is NOT proof of a cash
            // payment (it stays an unmatched receipt for the office / client to answer).
            if (
              (r.skr03Account === '4390' || (/gewerbeanmeldung|gebühr|gebuehr/i.test(r.rawText) && r.amount <= 500)) &&
              (!isServiceClient(doc.client_id) || r.paidCash || r.paidBy === 'bar' || isRecordFromKasseDoc(r))
            ) {
              const dedupKey = `FEE:${r.id}`;
              if (bookedKasseKeys.has(dedupKey)) continue;
              bookedKasseKeys.add(dedupKey);

              const cleanInv = isValidBelegfeld1Reference(r.invoiceNo || '') ? r.invoiceNo! : '';
              allMonthlyItems.push({
                amount: r.amount,
                sh: 'H',
                konto: '1000',
                gegenkonto: '4390',
                buCode: '',
                belegdatum: r.belegdatum,
                belegfeld1: cleanInv,
                belegfeld2: '',
                buchungstext: `${sanitizeDatevField(r.partner || 'Behörde')} - Gebühr`.slice(0, 60),
                currency: 'EUR',
                matchedBeleg: r,
              });
              continue;
            }

            // Genuine Kasse operating receipts (DB / Bahn / Taxi 4673, Fuel 4530, TÜV/HU 4540, other Kasse expenses)
            if (
              (r.type === 'RECEIPT' || r.type === 'SUPPLIER_INVOICE') &&
              (r.paidCash || r.paidBy === 'bar' || isRecordFromKasseDoc(r))
            ) {
              const dedupKey = `KASSE_RCPT:${r.id}`;
              if (bookedKasseKeys.has(dedupKey)) continue;
              const payingBankK = findBankLinePayingBeleg(r);
              if (payingBankK) {
                console.log(
                  `[Beleg Dedup] Kasse receipt ${r.partner || ''} ${Number(r.amount).toFixed(2)} € already paid by bank line ${payingBankK.belegdatum} -> not booked in Kasse`
                );
                continue;
              }
              bookedKasseKeys.add(dedupKey);

              const isTaxi = /t.?x.?i|quittung.*fahr|freenow|taxi/i.test(`${r.partner} ${r.rawText}`);
              const isFuel = !isTaxi && /diesel|kraftstoff|benzin|super|liter|zapf|oieset|selgros|transgourmet/i.test(`${r.partner} ${r.rawText}`);
              // Restaurant / Bewirtung receipt -> 4650 Bewirtungskosten (never the fuel default 4530)
              const isBewirtung =
                !isTaxi &&
                !isFuel &&
                /restaurant|gastst.{1,2}tte|bewirtung|ristorante|pizzeria|tisch[-\s]?(?:nr|ur)|bedienung|speisen|getr.{1,2}nke/i.test(`${r.partner} ${r.rawText}`);
              const acc = isTaxi
                ? '4673'
                : isFuel
                  ? '4530'
                  : isBewirtung
                    ? '4650'
                    : r.skr03Account && r.skr03Account !== '4900'
                      ? r.skr03Account
                      : '4530';
              const bu = isTaxi ? '8' : isFuel ? '9' : isBewirtung ? '9' : r.buCode || '9';
              const desc = isTaxi ? 'Fahrtkosten / Reise' : isFuel ? 'Diesel' : isBewirtung ? 'Bewirtung' : 'Kassenbeleg';
              const buchungstext = cleanKassenbonBuchungstext(r.partner, r.rawText, desc);
              const cleanInvoiceNo = isValidBelegfeld1Reference(r.invoiceNo || '') ? (r.invoiceNo || '') : '';

              allMonthlyItems.push({
                amount: r.amount,
                sh: 'H',
                konto: '1000',
                gegenkonto: acc,
                buCode: bu,
                belegdatum: r.belegdatum,
                belegfeld1: cleanInvoiceNo,
                belegfeld2: '',
                buchungstext: buchungstext.slice(0, 60),
                currency: 'EUR',
                matchedBeleg: r,
              });
              continue;
            }
          }
        } else {
          // Step 4: NEVER book Belege onto Konto 1200 when no Bank Statement exists for this month (no standalone mode).
          // Review Gate will block export with "Kontoauszug (1200) vorhanden: fehlt".
          hasBankStatement = false;
          allMonthlyItems = [];
        }

        // Mobile Cash Book (Kassenbuch) integration: include bookings from generated MMYYYY_Kassebelege.pdf
        const mobileKasseDocs = monthDocs.filter((d) => Boolean((d.extracted_data as any)?.is_mobile_kassenbuch));
        if (mobileKasseDocs.length > 0) {
          for (const mkDoc of mobileKasseDocs) {
            if (typeof mkDoc.extracted_data?.opening_balance === 'number') {
              kasseOpeningBalance = mkDoc.extracted_data.opening_balance;
            }
            for (const b of extractDocItems(mkDoc)) {
              if (Number(b.amount) > 0) {
                allMonthlyItems.push({ ...b, konto: b.konto || '1000' });
              }
            }
          }
        }
      }

      // Build rich VIN & Invoice tax-regime intelligence from genuine Beleg documents (NEVER from BANK_STATEMENT docs!)
      const vinTaxMap = new Map<string, '8193' | '8400' | '8125'>();
      const invoiceTaxMap = new Map<string, '8193' | '8400' | '8125'>();
      const payeeTaxMap = new Map<string, '8193' | '8400' | '8125'>();
      for (const d of allDocs) {
        if (doc.client_id && d.client_id !== doc.client_id) continue;
        const ext = d.extracted_data;
        // Bug 1 Fix: NEVER derive tax maps from BANK_STATEMENT documents (one EU line on a bank statement must never taint other VINs on that statement)
        const isBankStmtDoc =
          ext?.document_type === 'BANK_STATEMENT' ||
          /bankstatement|kontoauszug|1200[-_ ]?bank|bank[-_]\d+/i.test(d.original_filename || '');
        if (isBankStmtDoc) continue;

        const dBookings = extractDocItems(d);
        const allText = `${d.original_filename || ''} ${ext?.supplier_name || ''} ${ext?.line_items_summary || ''} ${JSON.stringify(ext?.bookings || [])}`;
        const has3200Purchase = dBookings.some((b) => b.konto !== '1200' && b.gegenkonto === '3200');
        const hasExplicit19PurchaseOrInvoice =
          dBookings.some((b) => b.konto !== '1200' && b.gegenkonto === '3400') ||
          (Number(ext?.vat_rate_percent) === 19 &&
            Number(ext?.vat_amount) > 0 &&
            /(?:19\s*[,.]?\s*0{0,2}\s*%|mwst|mehrwertsteuer|umsatzsteuer)/i.test(allText));
        const isExplicit25a =
          (ext as any)?.tax_regime === 'margin_25a' ||
          has3200Purchase ||
          /(?:§\s*25a|differenzbesteuerung|gebrauchtgegenstände|sonderregelung)/i.test(allText);
        const isEuSale =
          (ext as any)?.tax_regime === 'eu_b2b_0' ||
          /(?:innergemeinschaftliche|eu-lieferung)/i.test(allText);

        // Bug 2 Fix: Provisional 8400 bookings must NEVER confirm themselves in vinTaxMap
        const targetAccount: '8193' | '8400' | '8125' | undefined = isEuSale
          ? '8125'
          : isExplicit25a
            ? '8193'
            : hasExplicit19PurchaseOrInvoice
              ? '8400'
              : undefined;

        if (targetAccount) {
          if (ext?.invoice_number) {
            invoiceTaxMap.set(normalizeKey(ext.invoice_number), targetAccount);
          }
          if (ext?.supplier_name) {
            const pKey = extractPayeePrefix(ext.supplier_name);
            if (pKey && pKey.length >= 3) {
              payeeTaxMap.set(pKey, targetAccount);
            }
          }
          for (const v of extractAllVins(allText)) {
            vinTaxMap.set(v, targetAccount);
          }
        }

        // Only scan confirmed non-bank purchase/sale Beleg bookings (never provisional 8400 or bank 1200 lines)
        for (const b of dBookings) {
          if (b.konto === '1200') continue;
          if (!['8125', '3200', '8193', '3400'].includes(b.gegenkonto)) continue;
          const bText = `${b.buchungstext || ''} ${b.belegfeld1 || ''}`;
          const bVins = extractAllVins(bText);
          if (bVins.length > 0) {
            const bTarget: '8193' | '8400' | '8125' =
              b.gegenkonto === '8125' ? '8125' : b.gegenkonto === '3200' || b.gegenkonto === '8193' ? '8193' : '8400';
            for (const vin of bVins) {
              const prev = vinTaxMap.get(vin);
              if (!prev || bTarget === '8125' || bTarget === '8193') {
                vinTaxMap.set(vin, bTarget);
              }
            }
          }
        }
      }

      // Merge cross-month OCR Beleg Index (multi-page PDFs grouped by invoice/contract/receipt)
      const indexedBelege = belegIndexService.getClientIndex(doc.client_id, yearNum, monthNum, 6).filter((r) => !isBookedCashScanRecord(r));
      for (const r of indexedBelege) {
        let idxAcc: '8193' | '8400' | '8125' | undefined;
        if (r.taxClause === 'EU' || r.skr03Account === '8125' || (r.partner && clientRulesService.isEuDealer(doc.client_id, r.partner))) {
          idxAcc = '8125';
        } else if (r.type === 'QA24_PURCHASE' || r.skr03Account === '3200') {
          idxAcc = r.taxClause === '19' ? '8400' : '8193';
        } else if (r.type === 'QA24_SALE' || r.type === 'CONTRACT') {
          if (r.taxClause === '25a') idxAcc = '8193';
          else if (r.taxClause === '19') idxAcc = '8400';
        }
        if (idxAcc) {
          if (r.vin) {
            const existing = vinTaxMap.get(r.vin.toUpperCase());
            if (!existing || idxAcc === '8125' || idxAcc === '8193') {
              vinTaxMap.set(r.vin.toUpperCase(), idxAcc);
            }
          }
          if (r.invoiceNo) invoiceTaxMap.set(normalizeKey(r.invoiceNo), idxAcc);
          if (r.partner) {
            const pKey = extractPayeePrefix(r.partner);
            if (pKey && pKey.length >= 3) {
              const existingP = payeeTaxMap.get(pKey);
              if (!existingP || idxAcc === '8125' || idxAcc === '8193') {
                payeeTaxMap.set(pKey, idxAcc);
              }
            }
          }
        }
      }

      // Merge client rules from storage/rules/<client>.json (Golden Rule: zero hardcoded client data in code)
      const clientRules = clientRulesService.getRules(doc.client_id);
      if (clientRules?.vehicle_registry) {
        for (const [vKey, vRule] of Object.entries(clientRules.vehicle_registry)) {
          vinTaxMap.set(vKey.toUpperCase(), vRule.tax_key as any);
        }
      }
      if (clientRules?.payee_tax_mappings) {
        for (const [pKey, pTax] of Object.entries(clientRules.payee_tax_mappings)) {
          payeeTaxMap.set(pKey.toLowerCase(), pTax as any);
        }
      }

      const isStornoPair = (it: BookingItem): boolean => {
        if (it.konto !== '1200') return false;
        const amt = Number(it.amount) || 0;
        const p = extractPayeePrefix(it.buchungstext || '');
        if (!p || amt <= 0) return false;
        const oppSh = String(it.sh).toUpperCase() === 'S' ? 'H' : 'S';
        return allMonthlyItems.some(
          (other) =>
            other !== it &&
            other.konto === '1200' &&
            String(other.sh).toUpperCase() === oppSh &&
            Math.abs((Number(other.amount) || 0) - amt) < 0.05 &&
            (extractPayeePrefix(other.buchungstext || '') === p ||
              /(storno|rückzahlung|rueckzahlung|überzahlung|ueberzahlung|rückbuchung|rueckbuchung)/i.test(`${it.buchungstext} ${other.buchungstext}`))
        );
      };

      // Final deterministic SKR03 & VAT safety normalization before EXTF row generation
      // ── ONE PLACE FOR RULES ─────────────────────────────────────────────────────
      // This code only collects facts (matched Beleg, tax maps, month context) and applies the result.
      // Every account decision is made by ruleEngine.decideAccount().
      const taxMaps = { vin: vinTaxMap, invoice: invoiceTaxMap, payee: payeeTaxMap } as const;
      const capitalAccount = clientRulesService.getStammkapital(doc.client_id)?.account || '0800';
      let capitalBookedSoFar = priorCapitalBooked(allDocs, doc.client_id, yearNum, monthNum);
      const firstBankCredit = allMonthlyItems.find((i) => i.konto === '1200' && String(i.sh).toUpperCase() === 'S');
      const belegOf = new Map<BookingItem, ReturnType<typeof belegIndexService.findMatchForBankLine>>();

      const traceDecision = (item: BookingItem, d: RuleDecision) => {
        const m = belegOf.get(item);
        console.log(
          `[Decision Trace] Bank line ${item.belegdatum} "${item.buchungstext}" (${item.amount} €): ` +
          `step: ${d.step}, match: ${m ? m.matchedBy : 'none'}, record id: ${m?.record?.id || 'none'}, ` +
          `taxClause: ${m?.record?.taxClause || 'none'}, final account: ${d.account}${d.needsReview ? ' (provisional → review question)' : ''}, why: ${d.reason}`
        );
      };

      const applyDecision = (item: BookingItem, d: RuleDecision) => {
        item.gegenkonto = d.account;
        item.buCode = d.buCode;
        if (d.reviewKind === 'STAMMKAPITAL') {
          item.reviewHint = { type: 'STAMMKAPITAL_UNCLEAR', question: d.question || '' };
        } else if (d.reviewKind === 'MISSING_BELEG_INCOMING') {
          item.reviewHint = { type: 'MISSING_BELEG_INCOMING', question: d.question || '' };
        } else {
          delete item.reviewHint;
        }
        if (d.reviewKind === 'VIN_SALE') {
          const m = belegOf.get(item);
          const vins = extractAllVins(`${item.buchungstext || ''} ${item.belegfeld1 || ''}`.toUpperCase());
          const contractOrInvMatch =
            m?.record.invoiceNo ||
            (item.belegfeld1 && item.belegfeld1.length >= 4 && !/^\d{5}\s/.test(item.belegfeld1) ? item.belegfeld1 : '') ||
            (item.buchungstext || '').match(/\b(?:ReNr|Re-Nr|RG|RE|Re|VR|Vertrag|Kaufvertrag)[.:#\s-]*([A-Z0-9\/-]{2,15})\b/i)?.[1] ||
            '';
          item.carGroupKey = m?.record.vin || vins[0] || (contractOrInvMatch ? `ID:${contractOrInvMatch.toUpperCase()}` : undefined);
          if (!isStornoPair(item) && (Number(item.amount) || 0) >= 500) vinUnresolved.add(item);
        }
      };

      const decideItem = (item: BookingItem, links?: MonthLinks): RuleDecision => {
        const m = belegOf.get(item);
        const sh: 'S' | 'H' = String(item.sh).toUpperCase() === 'S' ? 'S' : 'H';
        return ruleEngine.decideAccount({
          clientId: doc.client_id,
          phase: 'normalize',
          konto: item.konto,
          sh,
          amount: Number(item.amount) || 0,
          text: item.buchungstext || '',
          belegfeld1: item.belegfeld1,
          currentAccount: item.gegenkonto,
          beleg: m
            ? { ...m.record, id: m.record.id, matchedBy: m.matchedBy }
            : item.matchedBeleg
              ? { ...(item.matchedBeleg as any), id: item.matchedBeleg.id, type: (item.matchedBeleg as any).type || (sh === 'S' ? 'QA24_SALE' : 'QA24_PURCHASE'), matchedBy: item.matchedBy || 'Kassenbeleg' }
              : null,
          taxMaps,
          stammkapital: {
            holderInGruendung,
            isFirstCreditAfterZeroOpening:
              item === firstBankCredit && openingBalance !== undefined && Math.abs(openingBalance) < 0.005,
            earlierBooked: capitalBookedSoFar,
          },
          links,
        });
      };

      // ── RULES 2, 3, 4: Load ALL prior months' open Debitor/Kreditor items (same Mandant, storage_local DB) ──
      // Run BEFORE Track 4 (ruleEngine.decideAccount) so payments settling prior open items ALWAYS book
      // 1200 an Debitor / Kreditor an 1200 and NEVER double-book 8193 revenue.
      const exportDirForOpening = this.getExportDir();
      const priorExportFiles = fs.existsSync(exportDirForOpening) ? fs.readdirSync(exportDirForOpening) : [];
      const addPrior3200Vin = (vin: string | null | undefined, m: number) => {
        if (!vin || vin.length !== 17) return;
        const list = priorMonth3200Vins.get(vin) || [];
        if (!list.includes(m)) list.push(m);
        priorMonth3200Vins.set(vin, list);
      };

      const pkNameByKonto = new Map<string, string>();
      for (const pk of skr03AccountRules.getClientPersonenkonten(doc.client_id)) {
        pkNameByKonto.set(pk.konto, pk.name);
      }
      const isDebAcc = (acc: string) => acc === '1400' || skr03AccountRules.isDebitor(acc);
      const isKredAcc = (acc: string) => acc === '1600' || skr03AccountRules.isKreditor(acc);
      const cleanPartnerFromText = (txt: string) =>
        (txt || '')
          .replace(/^(?:verkauf|ankauf|inzahlungnahme|offene\s+rechnung|barzahlung|restzahlung)\s+/i, '')
          .replace(/\b[A-HJ-NPR-Z0-9]{17}\b/g, ' ')
          .replace(/\s+-\s+.*$/, '')
          .replace(/\s+/g, ' ')
          .trim();

      const oposLedger: Array<{
        kind: '1600' | '1400';
        konto: string;
        year: number;
        month: number;
        amount: number;
        remaining: number;
        vin?: string;
        invoiceNo?: string;
        partner: string;
      }> = [];

      const openLedgerEntry = (entry: {
        kind: '1600' | '1400';
        konto: string;
        year: number;
        month: number;
        amount: number;
        vin?: string;
        invoiceNo?: string;
        partner: string;
      }) => {
        const amt = round2Loc(entry.amount);
        if (!(amt > 0.01)) return;
        const resolvedPartner = pkNameByKonto.get(entry.konto) || cleanPartnerFromText(entry.partner) || entry.partner;
        oposLedger.push({
          ...entry,
          partner: resolvedPartner,
          amount: amt,
          remaining: amt,
        });
      };

      const settleLedgerEntry = (kind: '1600' | '1400', konto: string, amt: number, partnerHint?: string, vinHint?: string) => {
        let toApply = round2Loc(amt);
        if (!(toApply > 0.01)) return;
        const hintTokens = extractOposDistinctiveTokens(partnerHint || '');
        const candidates = oposLedger.filter((op) => {
          if (op.kind !== kind || op.remaining <= 0.01) return false;
          if (skr03AccountRules.isPersonenkonto(konto) && op.konto === konto) return true;
          if (vinHint && op.vin && areVinsFuzzyEqual(op.vin, vinHint, 2)) return true;
          if (!skr03AccountRules.isPersonenkonto(konto) && hintTokens.length > 0) {
            const opTokens = extractOposDistinctiveTokens(op.partner);
            return opTokens.some((ot) => hintTokens.some((ht) => similarTokenLoc(ot, ht)));
          }
          return false;
        });
        for (const op of candidates) {
          if (toApply <= 0.01) break;
          const take = round2Loc(Math.min(op.remaining, toApply));
          op.remaining = round2Loc(op.remaining - take);
          toApply = round2Loc(toApply - take);
        }
      };

      const replayRowToOposLedger = (
        row: { amount: number; sh: string; konto: string; gegenkonto: string; buchungstext?: string; belegfeld1?: string },
        y: number,
        m: number
      ) => {
        const amt = round2Loc(Number(row.amount) || 0);
        if (!(amt > 0.01)) return;
        const shUp = String(row.sh).toUpperCase();
        const k = String(row.konto || '').trim();
        const gk = String(row.gegenkonto || '').trim();
        const txt = row.buchungstext || '';
        const bf1 = row.belegfeld1 || '';
        const rVin = extractVinFromText(`${txt} ${bf1}`) || undefined;
        if ((k === '3200' && shUp === 'S') || (gk === '3200' && shUp === 'H')) {
          addPrior3200Vin(rVin, m);
        }
        // Debitor (10000-69999 or 1400): Debit opens receivable, Credit settles receivable
        if ((isDebAcc(k) && shUp === 'S') || (isDebAcc(gk) && shUp === 'H')) {
          const debKonto = isDebAcc(k) ? k : gk;
          openLedgerEntry({
            kind: '1400',
            konto: debKonto,
            year: y,
            month: m,
            amount: amt,
            vin: rVin,
            invoiceNo: bf1 || undefined,
            partner: txt,
          });
        } else if ((isDebAcc(gk) && shUp === 'S') || (isDebAcc(k) && shUp === 'H')) {
          const debKonto = isDebAcc(gk) ? gk : k;
          settleLedgerEntry('1400', debKonto, amt, txt, rVin);
        }
        // Kreditor (70000-99999 or 1600): Credit opens payable, Debit settles payable
        if ((isKredAcc(gk) && shUp === 'S') || (isKredAcc(k) && shUp === 'H')) {
          const kredKonto = isKredAcc(gk) ? gk : k;
          openLedgerEntry({
            kind: '1600',
            konto: kredKonto,
            year: y,
            month: m,
            amount: amt,
            vin: rVin,
            invoiceNo: bf1 || undefined,
            partner: txt,
          });
        } else if ((isKredAcc(k) && shUp === 'S') || (isKredAcc(gk) && shUp === 'H')) {
          const kredKonto = isKredAcc(k) ? k : gk;
          settleLedgerEntry('1600', kredKonto, amt, txt, rVin);
        }
      };

      const allLookbackRecords = belegIndexService.getClientIndex(doc.client_id, yearNum, monthNum, 99).filter((r) => !isBookedCashScanRecord(r));
      const priorPeriodsMap = new Map<string, { year: number; month: number }>();
      const addPriorPeriod = (y: number, m: number) => {
        if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) return;
        if (y < yearNum || (y === yearNum && m < monthNum)) {
          priorPeriodsMap.set(`${y}-${String(m).padStart(2, '0')}`, { year: y, month: m });
        }
      };
      for (const lk of monthLockService.listLocks(doc.client_id)) {
        addPriorPeriod(lk.year, lk.month);
      }
      for (const rec of allLookbackRecords) {
        addPriorPeriod(rec.year, rec.month);
      }
      for (const d of allDocs) {
        if (doc.client_id && d.client_id !== doc.client_id) continue;
        if (!d.extracted_data) continue;
        const dm = googleDriveService.resolveYearAndMonth(d.extracted_data.invoice_date, d.original_filename);
        addPriorPeriod(Number(dm.year), Number(dm.monthNum));
      }
      for (const fname of priorExportFiles) {
        const fm = fname.match(/^EXTF_Buchungen_(?:\d{8}_\d{6}|\d{14})_(\d{4})_(\d{1,2})\.csv$/);
        if (fm) addPriorPeriod(Number(fm[1]), Number(fm[2]));
      }

      const sortedPriorPeriods = Array.from(priorPeriodsMap.values()).sort(
        (a, b) => a.year * 12 + a.month - (b.year * 12 + b.month)
      );

      for (const { year: yPrev, month: mPrev } of sortedPriorPeriods) {
        for (const rec of allLookbackRecords) {
          if (rec.year === yPrev && rec.month === mPrev && rec.type === 'QA24_PURCHASE' && rec.amount > 0 && rec.vin) {
            addPrior3200Vin(rec.vin, mPrev);
          }
        }

        // Source 1: Locked month snapshot
        const prevLock = monthLockService.getLock(doc.client_id, yPrev, mPrev);
        if (prevLock && Array.isArray(prevLock.bookings) && prevLock.bookings.length > 0) {
          for (const row of prevLock.bookings) {
            replayRowToOposLedger(row, yPrev, mPrev);
          }
          continue;
        }

        // Source 3 (preferred for unlocked months): Live storage_local DB (database.json + beleg_index.json + review_resolutions.json)
        // so stale un-locked CSVs on disk never hide current open Debitor/Kreditor items.
        const prevRecords = allLookbackRecords.filter(
          (r) =>
            r.year === yPrev &&
            r.month === mPrev &&
            r.amount > 0 &&
            !clientRulesService.isForeignClient(doc.client_id, `${r.partner} ${r.source_file}`)
        );
        if (prevRecords.length === 0) {
          // Source 2 fallback: Latest exported EXTF CSV for this Mandant + (yPrev, mPrev)
          const monthFileRe = new RegExp(`^EXTF_Buchungen_(?:\\d{8}_\\d{6}|\\d{14})_${yPrev}_${mPrev}\\.csv$`);
          const candidates = priorExportFiles.filter((f) => monthFileRe.test(f)).sort((a, b) => b.localeCompare(a));
          let loadedFromCsv = false;
          for (const fname of candidates) {
            try {
              const rawCsv = fs.readFileSync(path.join(exportDirForOpening, fname), 'utf-8');
              const headerCols = (rawCsv.replace(/^\uFEFF/, '').split(/\r?\n/)[0] || '').split(';');
              const csvMandant = (headerCols[11] || '').replace(/"/g, '').trim();
              if (csvMandant && String(mandantenNr) && csvMandant !== String(mandantenNr)) continue;
              const parsedPrev = parseDatevExtfCsv(rawCsv);
              for (const row of parsedPrev) {
                replayRowToOposLedger(row, yPrev, mPrev);
              }
              loadedFromCsv = true;
              break;
            } catch {
              // try older candidate
            }
          }
          if (loadedFromCsv) continue;
        }
        const prevBankItems: BookingItem[] = [];
        const seenPrevStmts = new Set<string>();
        for (const d of allDocs) {
          if (doc.client_id && d.client_id !== doc.client_id) continue;
          if (!d.extracted_data) continue;
          const isStmt =
            d.paymentChannel === 'statement' ||
            d.uploadSlot === 'Kontoauszug' ||
            d.extracted_data.document_type === 'BANK_STATEMENT' ||
            (/kontoauszug|1200[-_ ]?bank|bank[-_]\d+/i.test(d.original_filename || '') &&
              !/bankbelege/i.test(d.original_filename || ''));
          if (!isStmt) continue;
          const dm = googleDriveService.resolveYearAndMonth(d.extracted_data.invoice_date, d.original_filename);
          if (Number(dm.year) !== yPrev || Number(dm.monthNum) !== mPrev) continue;
          const sKey = d.file_checksum
            ? `chk:${d.file_checksum}`
            : typeof d.extracted_data.opening_balance === 'number' && typeof d.extracted_data.closing_balance === 'number'
            ? `bal:${d.extracted_data.opening_balance.toFixed(2)}|${d.extracted_data.closing_balance.toFixed(2)}`
            : (d.original_filename || d.id).toLowerCase().replace(/\s*\(\d+\)\s*(?=\.[a-z0-9]+$|$)/gi, '').trim();
          if (seenPrevStmts.has(sKey)) continue;
          seenPrevStmts.add(sKey);
          for (const b of extractDocItems(d)) {
            if (b.konto === '1200' && Number(b.amount) > 0) prevBankItems.push(b);
          }
        }
        const prevScope = reviewService.scopeKey(doc.client_id, yPrev, mPrev);
        const prevSaved = reviewService.getResolutions(prevScope);
        const usedPrevBank = new Set<number>();

        // 3a. Sales contracts (Rule 1: Debitor an Erlöskonto, minus same-month bank, trade-in, explicit cash / REST_CASH)
        for (const r of prevRecords) {
          if (r.type !== 'QA24_SALE' || r.handwrittenCorrection || r.doubleReadMismatch) continue;
          const debPk = skr03AccountRules.resolveOrCreatePersonenkonto(doc.client_id, r.partner, 'debitor');
          pkNameByKonto.set(debPk.konto, debPk.name);
          openLedgerEntry({
            kind: '1400',
            konto: debPk.konto,
            year: yPrev,
            month: mPrev,
            amount: r.amount,
            vin: r.vin || undefined,
            invoiceNo: r.invoiceNo || undefined,
            partner: r.partner,
          });
          const pTokens = extractOposDistinctiveTokens(r.partner || '');
          let bankPaid = 0;
          for (let bi = 0; bi < prevBankItems.length; bi++) {
            if (usedPrevBank.has(bi)) continue;
            const b = prevBankItems[bi];
            if (String(b.sh).toUpperCase() !== 'S') continue;
            const bAmt = Number(b.amount) || 0;
            if (bankPaid + bAmt > r.amount + 5.0) continue;
            const bTokens = extractOposDistinctiveTokens(`${b.buchungstext || ''} ${b.belegfeld1 || ''}`);
            if (pTokens.some((pt) => bTokens.some((bt) => similarTokenLoc(pt, bt)))) {
              usedPrevBank.add(bi);
              bankPaid = round2Loc(bankPaid + bAmt);
              settleLedgerEntry('1400', debPk.konto, bAmt, r.partner, r.vin || undefined);
            }
          }
          // Trade-in for same partner in same month
          const tiRec = prevRecords.find((p) => {
            if (p.id === r.id || p.type !== 'QA24_PURCHASE') return false;
            const hasVer = /inzahlungnahme|verrechnet|verrechnung|altfahrzeug/i.test(`${p.partner || ''} ${p.rawText || ''}`);
            const tTokens = extractOposDistinctiveTokens(p.partner || '');
            return hasVer && pTokens.some((pt) => tTokens.some((tt) => similarTokenLoc(pt, tt)));
          });
          let tiAmt = 0;
          if (tiRec) {
            tiAmt = Number(tiRec.amount) || 0;
            settleLedgerEntry('1400', debPk.konto, tiAmt, r.partner, r.vin || undefined);
          }
          const restPrev = round2Loc(r.amount - bankPaid - tiAmt);
          if (restPrev > 0.01) {
            const wc = extractWrittenCashPart(r.rawText, r.amount);
            if (wc > 0) {
              settleLedgerEntry('1400', debPk.konto, Math.min(wc, restPrev), r.partner, r.vin || undefined);
            } else if (isExplicitFullCash(r.rawText)) {
              settleLedgerEntry('1400', debPk.konto, restPrev, r.partner, r.vin || undefined);
            } else {
              const rcRes = prevSaved[`REST_CASH:${r.id}`];
              if (rcRes && rcRes.action !== 'EXCLUDE' && typeof rcRes.amount === 'number' && rcRes.amount > 0) {
                settleLedgerEntry('1400', debPk.konto, rcRes.amount, r.partner, r.vin || undefined);
              }
            }
          }
        }

        // 3b. Purchase contracts (non-trade-in) & unpaid supplier invoices -> Kreditor
        for (const r of prevRecords) {
          if (r.type !== 'QA24_PURCHASE' && r.type !== 'SUPPLIER_INVOICE') continue;
          if (r.type === 'QA24_PURCHASE') {
            const pTokens = extractOposDistinctiveTokens(r.partner || '');
            const isTI =
              /inzahlungnahme|verrechnet|verrechnung|altfahrzeug/i.test(`${r.partner || ''} ${r.rawText || ''}`) &&
              prevRecords.some(
                (s) =>
                  s.type === 'QA24_SALE' &&
                  extractOposDistinctiveTokens(s.partner || '').some((st) => pTokens.some((pt) => similarTokenLoc(st, pt)))
              );
            if (isTI) continue;
          }
          if (r.paidCash || r.paidBy === 'bar' || isExplicitFullCash(r.rawText)) continue;
          const pTokens = extractOposDistinctiveTokens(r.partner || '');
          let bankPaid = 0;
          for (let bi = 0; bi < prevBankItems.length; bi++) {
            if (usedPrevBank.has(bi)) continue;
            const b = prevBankItems[bi];
            if (String(b.sh).toUpperCase() !== 'H') continue;
            const bAmt = Number(b.amount) || 0;
            if (bankPaid + bAmt > r.amount + 5.0) continue;
            const bTxt = `${b.buchungstext || ''} ${b.belegfeld1 || ''}`;
            const bTokens = extractOposDistinctiveTokens(bTxt);
            const bVin = extractVinFromText(bTxt);
            const hit =
              (r.vin && bVin && areVinsFuzzyEqual(r.vin, bVin, 2)) ||
              (r.invoiceNo && bTxt.toLowerCase().includes(r.invoiceNo.toLowerCase())) ||
              pTokens.some((pt) => bTokens.some((bt) => similarTokenLoc(pt, bt)));
            if (hit) {
              usedPrevBank.add(bi);
              bankPaid = round2Loc(bankPaid + bAmt);
            }
          }
          const remPayable = round2Loc(r.amount - bankPaid);
          if (remPayable > 0.50) {
            const kredPk = skr03AccountRules.resolveOrCreatePersonenkonto(doc.client_id, r.partner, 'kreditor');
            pkNameByKonto.set(kredPk.konto, kredPk.name);
            openLedgerEntry({
              kind: '1600',
              konto: kredPk.konto,
              year: yPrev,
              month: mPrev,
              amount: remPayable,
              vin: r.vin || undefined,
              invoiceNo: r.invoiceNo || undefined,
              partner: r.partner,
            });
          }
        }

        // 3c. Saved OPEN_INVOICE resolutions
        for (const [k, res] of Object.entries(prevSaved)) {
          if (res.action === 'EXCLUDE' || !k.startsWith('OPEN_INVOICE:')) continue;
          const recId = k.slice('OPEN_INVOICE:'.length);
          const rec = prevRecords.find((r) => r.id === recId);
          if (!rec) continue;
          const kind: '1600' | '1400' = res.gegenkonto === '1400' || rec.type === 'QA24_SALE' ? '1400' : '1600';
          const pk = skr03AccountRules.resolveOrCreatePersonenkonto(
            doc.client_id,
            rec.partner,
            kind === '1400' ? 'debitor' : 'kreditor'
          );
          const dup = oposLedger.some(
            (op) => op.kind === kind && op.konto === pk.konto && op.year === yPrev && op.month === mPrev && Math.abs(op.amount - rec.amount) < 0.05
          );
          if (!dup) {
            openLedgerEntry({
              kind,
              konto: pk.konto,
              year: yPrev,
              month: mPrev,
              amount: rec.amount,
              vin: rec.vin || undefined,
              invoiceNo: rec.invoiceNo || undefined,
              partner: rec.partner,
            });
          }
        }

        // 3d. Remaining unmatched bank lines in (yPrev, mPrev) may settle open items from EVEN EARLIER months
        for (let bi = 0; bi < prevBankItems.length; bi++) {
          if (usedPrevBank.has(bi)) continue;
          const b = prevBankItems[bi];
          const bAmt = Number(b.amount) || 0;
          if (!(bAmt > 0.01)) continue;
          const shUp = String(b.sh).toUpperCase();
          const targetKind: '1400' | '1600' = shUp === 'S' ? '1400' : '1600';
          const bTxt = `${b.buchungstext || ''} ${b.belegfeld1 || ''}`;
          const bTokens = extractOposDistinctiveTokens(bTxt);
          const bVin = extractVinFromText(bTxt) || undefined;
          const hit = oposLedger.find((op) => {
            if (op.kind !== targetKind || op.remaining <= 0.50) return false;
            if (op.year === yPrev && op.month === mPrev) return false;
            if (bAmt > op.remaining + 1.0) return false;
            if (op.vin && bVin && !areVinsFuzzyEqual(op.vin, bVin, 2)) return false;
            const opTokens = extractOposDistinctiveTokens(op.partner);
            return (
              (op.vin && bVin && areVinsFuzzyEqual(op.vin, bVin, 2)) ||
              opTokens.some((ot) => bTokens.some((bt) => similarTokenLoc(ot, bt)))
            );
          });
          if (hit) {
            hit.remaining = round2Loc(Math.max(0, hit.remaining - bAmt));
          }
        }
      }

      for (const op of oposLedger) {
        if (op.remaining > 0.50) {
          priorOpenItems.push(op);
        }
      }
      if (priorOpenItems.length > 0) {
        console.log(
          `[OPOS Loader ${yearNum}-${monthPadded}] Loaded ${priorOpenItems.length} open Debitor/Kreditor item(s) from prior months.`
        );
      }

      const matchPriorOpenItem = (it: BookingItem, consumeRemaining: boolean) => {
        if (it.konto !== '1200' && it.konto !== '1000') return null;
        if (it.gegenkonto === '1360' || it.gegenkonto === '4970' || it.gegenkonto === '0730') return null;
        if (clientRulesService.isOwner(doc.client_id, it.buchungstext || '')) return null;
        const shUp = String(it.sh).toUpperCase();
        const targetKind: '1600' | '1400' = shUp === 'H' ? '1600' : '1400';
        const itTxt = `${it.buchungstext || ''} ${it.belegfeld1 || ''} ${it.matchedBeleg?.partner || ''} ${it.matchedBeleg?.vin || ''}`;
        const itTxtUpper = itTxt.toUpperCase();
        const itVin = extractVinFromText(itTxt) || it.matchedBeleg?.vin || undefined;
        const itAmt = round2Loc(Number(it.amount) || 0);
        if (!(itAmt > 0.01)) return null;
        const itTokens = extractOposDistinctiveTokens(itTxt);

        let bestOp: (typeof priorOpenItems)[number] | null = null;
        let bestScore = -1;

        for (const op of priorOpenItems) {
          if (op.kind !== targetKind) continue;
          const avail = consumeRemaining ? op.remaining : op.amount;
          if (avail <= 0.50) continue;
          // Tolerance ±1 EUR for full settlement, OR partial payment <= remaining + 1 EUR
          // (also: bank paid gross while the open invoice was read as net -> net * 1.19 = bank amount)
          const grossOfNetHit = Math.abs(itAmt - Math.round(avail * 119) / 100) <= 0.05;
          if (itAmt > avail + 1.0 && !grossOfNetHit) continue;
          if (op.vin && itVin && !areVinsFuzzyEqual(op.vin, itVin, 2)) continue;

          const vinFullHit = Boolean(op.vin && itVin && (op.vin === itVin || areVinsFuzzyEqual(op.vin, itVin, 2)));
          const vinPrefixHit = Boolean(op.vin && op.vin.length === 17 && itTxtUpper.includes(op.vin.slice(0, 10).toUpperCase()));
          const invHit = Boolean(
            op.invoiceNo &&
              op.invoiceNo.length >= 4 &&
              !skr03AccountRules.isPersonenkonto(op.invoiceNo) &&
              (it.belegfeld1 || '').toLowerCase() === op.invoiceNo.toLowerCase()
          );
          const opTokens = extractOposDistinctiveTokens(op.partner);
          const matchedTokenCount = opTokens.filter((ot) => itTokens.some((itT) => similarTokenLoc(ot, itT))).length;

          // Invoice/customer number of the open item printed in the bank text (e.g. "Mobile.de - 823425-DE2400151312").
          // Customer numbers repeat across invoices, so this only counts for an exact (or net*1.19) settlement.
          const opInvCompact = (op.invoiceNo || '').toLowerCase().replace(/[^a-z0-9]/g, '');
          const invTextHit =
            opInvCompact.length >= 5 &&
            !skr03AccountRules.isPersonenkonto(op.invoiceNo || '') &&
            itTxt.toLowerCase().replace(/[^a-z0-9]/g, '').includes(opInvCompact) &&
            (Math.abs(itAmt - avail) <= 1.0 || grossOfNetHit);
          if (!vinFullHit && !vinPrefixHit && !invHit && !invTextHit && matchedTokenCount === 0) continue;
          // Name-only match: a car seller who is also e.g. the landlord. Rent/energy/insurance/salary payments never
          // clear an open vehicle item; other name-only partial payments need purchase/sale wording.
          if (!vinFullHit && !vinPrefixHit && !invHit && !invTextHit) {
            if (/\b(miete|pacht|nebenkosten|strom|gas|versicherung|gehalt|lohn|beitrag)\b/i.test(itTxt)) continue;
            if (Math.abs(itAmt - avail) > 1.0 && !/(kauf|anzahlung|teilzahlung|restzahlung|rest|teil\s*\d|fahrzeug|kfz|rate)/i.test(itTxt)) continue;
          }

          let score = 0;
          if (vinFullHit) score += 10;
          else if (vinPrefixHit) score += 8;
          if (invHit || invTextHit) score += 9;
          if (matchedTokenCount >= 2) score += 6;
          else if (matchedTokenCount === 1) score += 3;
          if (Math.abs(itAmt - avail) <= 1.0) score += 2;

          if (score > bestScore) {
            bestScore = score;
            bestOp = op;
          }
        }

        if (bestOp && consumeRemaining) {
          bestOp.remaining = round2Loc(Math.max(0, bestOp.remaining - itAmt));
        }
        return bestOp;
      };

      // Rule 3: Match incoming/outgoing bank lines against prior-month open Debitor/Kreditor items FIRST
      // (before normal Track 4 ruleEngine.decideAccount runs). Revenue (8193) is NEVER booked a second time.
      const isNonVehiclePaymentLine = (it: BookingItem) => {
        const t = `${it.buchungstext || ''} ${it.belegfeld1 || ''}`;
        return (
          String(it.sh).toUpperCase() === 'H' &&
          /\b(miete|pacht|nebenkosten|strom|versicherung|gehalt|lohn)\b/i.test(t) &&
          !extractVinFromText(t)
        );
      };
      for (const item of allMonthlyItems) {
        if (item.konto !== '1200') continue;
        // rent / energy / insurance / salary never settle a vehicle open item (re-decided in Rule 4)
        if (isNonVehiclePaymentLine(item)) continue;
        const mb: any = item.matchedBeleg;
        const isMatchedToPriorBeleg = Boolean(
          mb &&
            typeof mb.year === 'number' &&
            typeof mb.month === 'number' &&
            (mb.year < yearNum || (mb.year === yearNum && mb.month < monthNum)) &&
            skr03AccountRules.isPersonenkonto(item.gegenkonto)
        );
        if (!isMatchedToPriorBeleg && (usedBankItems.has(item) || skr03AccountRules.isPersonenkonto(item.gegenkonto))) {
          continue;
        }
        const matchedOp = matchPriorOpenItem(item, true);
        if (matchedOp) {
          const targetKonto = isMatchedToPriorBeleg
            ? item.gegenkonto
            : skr03AccountRules.isPersonenkonto(matchedOp.konto)
              ? matchedOp.konto
              : skr03AccountRules.resolveOrCreatePersonenkonto(
                  doc.client_id,
                  matchedOp.partner,
                  matchedOp.kind === '1400' ? 'debitor' : 'kreditor'
                ).konto;
          item.gegenkonto = targetKonto;
          item.buCode = '';
          delete item.reviewHint;
          vinUnresolved.delete(item);
          priorOposClearedCount++;
          const detail = `${item.belegdatum} "${item.buchungstext}" (${Number(item.amount).toFixed(2)} €) -> ${targetKonto} (${matchedOp.partner}, ${matchedOp.month}/${matchedOp.year})`;
          priorOposClearedDetails.push(detail);
          console.log(
            `[OPOS Clearing ${yearNum}-${monthPadded}] ${detail} | Rest offen: ${matchedOp.remaining.toFixed(2)} €`
          );
        } else if (isMatchedToPriorBeleg) {
          priorOposClearedCount++;
          const detail = `${item.belegdatum} "${item.buchungstext}" (${Number(item.amount).toFixed(2)} €) -> ${item.gegenkonto} (${mb.partner || ''}, ${mb.month}/${mb.year})`;
          priorOposClearedDetails.push(detail);
          console.log(`[OPOS Clearing ${yearNum}-${monthPadded}] ${detail}`);
        }
      }

      // Rule 4: Only bank lines that did NOT match a prior open item proceed into normal Track 4 logic
      const firstPass = new Map<BookingItem, RuleDecision>();
      for (const item of allMonthlyItems) {
        if (item.konto !== '1200') continue;
        if (clientRulesService.isOwner(doc.client_id, item.buchungstext || '')) {
          item.gegenkonto = '0730';
          item.buCode = '';
          continue;
        }
        if (skr03AccountRules.isPersonenkonto(item.gegenkonto)) {
          // Safety net: an outgoing rent/energy/insurance/salary payment is never a settlement of a vehicle
          // Debitor/Kreditor (partner may be car seller AND landlord). Re-decide it like any other bank line.
          const pkTxt = `${item.buchungstext || ''} ${item.belegfeld1 || ''}`;
          const isNonVehiclePayment =
            String(item.sh).toUpperCase() === 'H' &&
            /\b(miete|pacht|nebenkosten|strom|versicherung|gehalt|lohn)\b/i.test(pkTxt) &&
            !extractVinFromText(pkTxt);
          if (!isNonVehiclePayment) continue;
          console.log(`[Personenkonto Guard] ${item.belegdatum} "${(item.buchungstext || '').slice(0, 40)}" was ${item.gegenkonto} -> re-decided (non-vehicle payment)`);
          item.matchedBeleg = undefined;
        }
        const belegMatch =
          !item.matchedBeleg && item.konto === '1200' && indexedBelege.length > 0
            ? belegIndexService.findMatchForBankLine(
              indexedBelege,
              item.buchungstext || '',
              Number(item.amount) || 0,
              String(item.sh).toUpperCase() === 'S' ? 'S' : 'H',
              item.belegdatum || '',
              item.belegfeld1
            )
            : null;
        if (belegMatch) {
          belegOf.set(item, belegMatch);
          item.matchedBy = belegMatch.matchedBy;
          item.matchedBeleg = {
            id: belegMatch.record.id,
            source_file: belegMatch.record.source_file,
            pages: belegMatch.record.pages,
            partner: belegMatch.record.partner,
            invoiceNo: belegMatch.record.invoiceNo,
            vin: belegMatch.record.vin,
            amount: belegMatch.record.amount,
            taxClause: belegMatch.record.taxClause,
            snippet: belegMatch.record.matchedLineSnippet,
            document_id: belegMatch.record.document_id,
          };
          if ((!item.belegfeld1 || /^bank/i.test(item.belegfeld1)) && belegMatch.record.invoiceNo) {
            const isSaleRecord = belegMatch.record.type === 'QA24_SALE' || belegMatch.record.taxClause === '25a' || belegMatch.record.taxClause === 'EU';
            // A sales invoice number never belongs on a purchase (outgoing) line
            if (!(item.sh === 'H' && isSaleRecord)) item.belegfeld1 = belegMatch.record.invoiceNo;
          }
        }
        const d = decideItem(item);
        applyDecision(item, d);
        firstPass.set(item, d);
        if (d.step === 'b-special' && !d.needsReview && d.account === capitalAccount && item.konto === '1200' && String(item.sh).toUpperCase() === 'S') {
          capitalBookedSoFar += Number(item.amount) || 0;
        }
        if (d.step !== 'd-vendor' || d.needsReview) traceDecision(item, d);
      }

      // Second pass: follow-up payments (Teil 2 / Restzahlung / same VIN) are linked to the already decided payment
      const links: MonthLinks = { purchaseVins: new Set<string>(), purchasePayee: new Map<string, string>(), salePayee: new Map<string, string>() };
      for (const item of allMonthlyItems) {
        const prefix = extractPayeePrefix(item.buchungstext || '');
        if (item.sh === 'H' && item.gegenkonto === '3200') {
          extractAllVins(`${item.buchungstext || ''} ${item.belegfeld1 || ''}`).forEach((v) => links.purchaseVins.add(v));
        }
        if (!prefix) continue;
        if (item.sh === 'H' && ['3200', '3400'].includes(item.gegenkonto)) links.purchasePayee.set(prefix, item.gegenkonto);
        else if (item.sh === 'S' && ['8193', '8400', '8125'].includes(item.gegenkonto)) links.salePayee.set(prefix, item.gegenkonto);
      }
      for (const item of allMonthlyItems) {
        const d1 = firstPass.get(item);
        if (!d1?.needsReview || d1.reviewKind === 'STAMMKAPITAL' || d1.reviewKind === 'MISSING_BELEG_INCOMING') continue;
        const d2 = decideItem(item, links);
        if (d2.needsReview) continue; // still unresolved → stays a review question
        applyDecision(item, d2);
        vinUnresolved.delete(item);
        if (d2.linkedPayee) {
          const certain = allMonthlyItems.some(
            (other) =>
              other !== item && other.sh === 'S' && !vinUnresolved.has(other) &&
              other.gegenkonto === item.gegenkonto && extractPayeePrefix(other.buchungstext || '') === d2.linkedPayee
          );
          if (!certain) vinUnresolved.add(item);
        }
        traceDecision(item, d2);
      }

      // Auto-generate Kasse (1000) counter-entries for Geldtransit (1360) withdrawals 1-to-1
      // (runs AFTER ruleEngine.decideAccount so vehicle purchases / other 1200 lines are already finalized)
      const existingKasseCounts = new Map<string, number>();
      for (const it of allMonthlyItems) {
        if (it.konto === '1000' && it.gegenkonto === '1360') {
          const d = (it.belegdatum || '').replace(/[^0-9]/g, '').slice(-4);
          const key = `${d}|${Number(it.amount).toFixed(2)}`;
          existingKasseCounts.set(key, (existingKasseCounts.get(key) || 0) + 1);
        }
      }
      const transitWithdrawals = allMonthlyItems.filter(
        (it) => it.konto === '1200' && it.gegenkonto === '1360' && String(it.sh).toUpperCase() === 'H'
      );
      for (const tw of transitWithdrawals) {
        let cashAmount = Number(tw.amount) || 0;
        const auszahlungMatch = (tw.buchungstext || '').match(/Auszahlung\s+([\d.,]+)\s*EUR/i);
        if (auszahlungMatch) {
          const parsedCash = parseFloat(auszahlungMatch[1].replace(/\./g, '').replace(',', '.'));
          if (!isNaN(parsedCash) && parsedCash > 0 && parsedCash <= cashAmount) {
            cashAmount = parsedCash;
          }
        }
        const d = (tw.belegdatum || '').replace(/[^0-9]/g, '').slice(-4);
        const kasseKey = `${d}|${cashAmount.toFixed(2)}`;
        const remainingExisting = existingKasseCounts.get(kasseKey) || 0;
        if (remainingExisting > 0) {
          existingKasseCounts.set(kasseKey, remainingExisting - 1);
        } else {
          allMonthlyItems.push({
            amount: cashAmount,
            sh: 'S',
            konto: '1000',
            gegenkonto: '1360',
            buCode: '',
            belegdatum: tw.belegdatum,
            belegfeld1: 'KASSE-BAR',
            belegfeld2: '',
            buchungstext: 'Bareinzahlung Kasse - Auszahlung',
            currency: 'EUR',
          });
        }
      }

      // Capture pre-resolution proposals before vendor rules & user answers are applied
      preResolutionBankBookings = allMonthlyItems
        .filter((it) => it.konto === '1200')
        .map((it) => ({ ...it }));
      preResolutionItems = allMonthlyItems.map((it) => ({ ...it }));

      // ─────────────────────────────────────────────────────────────────────────────
      // REVIEW GATE: user-confirmed vendor rules → saved user answers → doubt detection
      // ─────────────────────────────────────────────────────────────────────────────
      const vendorRuleHits = reviewService.applyVendorRules(allMonthlyItems);
      if (vendorRuleHits > 0) {
        console.log(`[Review Gate ${yearNum}-${monthPadded}] Applied ${vendorRuleHits} user-confirmed vendor rule(s).`);
      }
      lineKeys = reviewService.assignLineKeys(allMonthlyItems);
      const resApplied = reviewService.applyResolutions(reviewScope, allMonthlyItems, lineKeys);
      allMonthlyItems = resApplied.kept;
      excluded = resApplied.excluded;
      resolvedKeys = resApplied.resolvedKeys;
      lineResolutionTargets = resApplied.lineResolutionTargets;
      // Re-apply OPOS clearing in case a stale resolution overwrote an open-item payment with 3200/8193
      for (const item of allMonthlyItems) {
        if (item.konto !== '1200' || skr03AccountRules.isPersonenkonto(item.gegenkonto)) continue;
        if (item.gegenkonto === '3200' || item.gegenkonto === '8193') {
          const matchedOp = matchPriorOpenItem(item, false);
          if (matchedOp) {
            item.gegenkonto = skr03AccountRules.isPersonenkonto(matchedOp.konto) ? matchedOp.konto : matchedOp.kind;
            item.buCode = '';
          }
        }
      }
      // Calculate cumulative Kasse 1000 opening balance from prior months:
      // Priority 1: Locked month snapshot -> Priority 2: Month N-1 exported EXTF CSV -> Priority 3: Prior raw doc fallback
      const computePriorMonthRawFallback = (mPrev: number): number => {
        const priorBankVins = new Set<string>();
        const priorBankAmounts: number[] = [];
        let bankTransit = 0;
        let hasBankTransit = false;
        const seenStmts = new Set<string>();
        for (const d of allDocs) {
          if (doc.client_id && d.client_id !== doc.client_id) continue;
          const dMeta = googleDriveService.resolveYearAndMonth(d.extracted_data?.invoice_date, d.original_filename);
          if (Number(dMeta.year) !== yearNum) continue;
          const isStmt = d.extracted_data?.document_type === 'BANK_STATEMENT' || /bankstatement|kontoauszug|1200-bank/i.test(d.original_filename || '');
          if (!isStmt) continue;
          const stmtDedupKey = d.file_checksum
            ? `chk:${d.file_checksum}`
            : typeof d.extracted_data?.opening_balance === 'number' && typeof d.extracted_data?.closing_balance === 'number'
              ? `bal:${d.extracted_data.opening_balance.toFixed(2)}|${d.extracted_data.closing_balance.toFixed(2)}`
              : (d.original_filename || d.id).toLowerCase().replace(/\s*\(\d+\)\s*(?=\.[a-z0-9]+$|$)/gi, '').trim();
          if (seenStmts.has(stmtDedupKey)) continue;
          seenStmts.add(stmtDedupKey);
          for (const b of extractDocItems(d)) {
            const bMonth = parseInt((b.belegdatum || '').replace(/[^0-9]/g, '').slice(-2), 10) || Number(dMeta.monthNum);
            if (bMonth !== mPrev || b.konto !== '1200') continue;
            const amt = Number(b.amount) || 0;
            priorBankAmounts.push(amt);
            extractAllVins(`${b.buchungstext || ''} ${b.belegfeld1 || ''}`).forEach((v) => priorBankVins.add(v));
            if (b.gegenkonto === '1360') {
              hasBankTransit = true;
              bankTransit += String(b.sh).toUpperCase() === 'H' ? amt : -amt;
            }
          }
        }
        let monthDelta = 0;
        let kasseTransit = 0;
        let hasKasseTransit = false;
        for (const d of allDocs) {
          if (doc.client_id && d.client_id !== doc.client_id) continue;
          if (/bankbeleg/i.test(d.original_filename || '')) continue;
          if (/\[SUMMARY_LIST\]/i.test(d.extracted_data?.line_items_summary || '')) continue;
          const dMeta = googleDriveService.resolveYearAndMonth(d.extracted_data?.invoice_date, d.original_filename);
          if (Number(dMeta.year) !== yearNum) continue;
          for (const b of extractDocItems(d)) {
            const bMonth = parseInt((b.belegdatum || '').replace(/[^0-9]/g, '').slice(-2), 10) || Number(dMeta.monthNum);
            if (bMonth !== mPrev || b.konto !== '1000') continue;
            const kText = b.buchungstext || '';
            const kAmt = Number(b.amount) || 0;
            if (clientRulesService.isForeignClient(doc.client_id, kText)) continue;
            if (/ankaufvertrag/i.test(kText) && b.sh === 'S') continue;
            if (kAmt > 50000 && b.gegenkonto !== '1360') continue;
            if (/\[SUMMARY_LIST\]|itemized\s*list|monatsabrechnung|sammelrechnung|tankkarten[-\s]*abrechnung|zusammenfassung/i.test(kText) || (/\baral\b/i.test(kText) && kAmt > 250)) continue;
            if (/überwiesen|ueberwiesen|bank|sparkasse|volksbank|girocard|ec-chip|ec-cash|kartenzahlung|kundenbeleg|sepa|lastschrift|mastercard|visa/i.test(kText)) continue;
            if (extractAllVins(`${kText} ${b.belegfeld1 || ''}`).some((v) => priorBankVins.has(v))) continue;
            if (b.gegenkonto !== '1360' && priorBankAmounts.some((ba) => Math.abs(ba - kAmt) < 1.0)) continue;
            const delta = (String(b.sh).toUpperCase() === 'S' ? 1 : -1) * kAmt;
            if (b.gegenkonto === '1360') {
              hasKasseTransit = true;
              kasseTransit += delta;
            } else {
              monthDelta += delta;
            }
          }
        }
        if (hasBankTransit) monthDelta += bankTransit;
        else if (hasKasseTransit) monthDelta += kasseTransit;
        return Math.round(monthDelta * 100) / 100;
      };

      for (let mPrev = 1; mPrev < monthNum; mPrev++) {
        const prevLock = monthLockService.getLock(doc.client_id || 'user_client_1', yearNum, mPrev);
        if (prevLock) {
          let lockDelta = 0;
          for (const b of prevLock.bookings) {
            const amt = Number(b.amount) || 0;
            const shUp = String(b.sh).toUpperCase();
            if (b.konto === '1000') lockDelta += shUp === 'S' ? amt : -amt;
            else if (b.gegenkonto === '1000') lockDelta += shUp === 'S' ? -amt : amt;
          }
          kasseOpeningBalance = Math.round((kasseOpeningBalance + lockDelta) * 100) / 100;
          continue;
        }

        // DETERMINISTIC OPENING: recompute the prior month from the CURRENT documents + decisions (read-only, memoized
        // per top-level export). Old EXTF CSVs on disk were written before later fixes/answers and made the Kasse
        // opening depend on which export happened to run last (May started from the OLD April end).
        {
          const optsAny = opts as any;
          const openingMemo: Map<string, number> = optsAny._openingMemo || (optsAny._openingMemo = new Map<string, number>());
          const memoKey = `${doc.client_id || ''}|${yearNum}|${mPrev}`;
          const openingFp: string = optsAny._openingFp || (optsAny._openingFp = openingInputFingerprint(allDocs.length));
          const crossKey = `${memoKey}|${openingFp}`;
          if (!openingMemo.has(memoKey) && openingDeltaCache.has(crossKey)) openingMemo.set(memoKey, openingDeltaCache.get(crossKey)!);
          let freshDelta: number | null = openingMemo.has(memoKey) ? openingMemo.get(memoKey)! : null;
          if (freshDelta === null) {
            const prevDoc = allDocs.find((d) => {
              if (d.client_id !== doc.client_id || d.is_duplicate) return false;
              const pm = googleDriveService.resolveYearAndMonth(d.extracted_data?.invoice_date, d.original_filename);
              return Number(pm.year) === yearNum && Number(pm.monthNum) === mPrev;
            });
            if (!prevDoc) {
              freshDelta = null; // no document for that month -> keep the old CSV / raw fallback path
            } else {
              openingMemo.set(memoKey, 0); // recursion guard
              try {
                const prevRes = this.generateDocumentAndMonthlySKR03Csv(prevDoc, allDocs, yearNum, mPrev, {
                  writeFiles: false,
                  allowBlocked: true,
                  _openingMemo: openingMemo,
                  _openingFp: openingFp,
                } as any);
                let sumPrev = 0;
                for (const row of parseDatevExtfCsv(prevRes.buchungenCsvContent || '')) {
                  if (row.konto === '1000') sumPrev += row.sh === 'S' ? row.amount : -row.amount;
                  else if (row.gegenkonto === '1000') sumPrev += row.sh === 'S' ? -row.amount : row.amount;
                }
                freshDelta = Math.round(sumPrev * 100) / 100;
              } catch (openErr) {
                console.warn(`[Kasse Opening] fresh recompute ${yearNum}-${mPrev} failed, using stored CSV:`, openErr);
                freshDelta = null;
                openingMemo.delete(memoKey);
              }
            }
            if (freshDelta !== null) {
              openingMemo.set(memoKey, freshDelta);
              if (openingDeltaCache.size > 500) openingDeltaCache.clear();
              openingDeltaCache.set(crossKey, freshDelta);
            }
          }
          if (freshDelta !== null) {
            kasseOpeningBalance = Math.round((kasseOpeningBalance + freshDelta) * 100) / 100;
            continue;
          }
        }

        const monthFileRe = new RegExp(`^EXTF_Buchungen_\\d{8}_\\d{6}_${yearNum}_${mPrev}\\.csv$`);
        const candidates = priorExportFiles.filter((f) => monthFileRe.test(f)).sort((a, b) => b.localeCompare(a));
        let csvDelta: number | null = null;
        for (const fname of candidates) {
          try {
            const rawCsv = fs.readFileSync(path.join(exportDirForOpening, fname), 'utf-8');
            const headerCols = (rawCsv.replace(/^\uFEFF/, '').split(/\r?\n/)[0] || '').split(';');
            const csvMandant = (headerCols[11] || '').replace(/"/g, '').trim();
            if (csvMandant && String(mandantenNr) && csvMandant !== String(mandantenNr)) continue;
            const parsedPrev = parseDatevExtfCsv(rawCsv);
            let sum1000 = 0;
            for (const row of parsedPrev) {
              if (row.konto === '1000') sum1000 += row.sh === 'S' ? row.amount : -row.amount;
              else if (row.gegenkonto === '1000') sum1000 += row.sh === 'S' ? -row.amount : row.amount;
            }
            csvDelta = Math.round(sum1000 * 100) / 100;
            break;
          } catch {
            // try older candidate
          }
        }
        if (csvDelta !== null) {
          kasseOpeningBalance = Math.round((kasseOpeningBalance + csvDelta) * 100) / 100;
        } else {
          kasseOpeningBalance = Math.round((kasseOpeningBalance + computePriorMonthRawFallback(mPrev)) * 100) / 100;
        }
      }
      const matRes = reviewService.materializeResolvedDecisions({
        clientId: doc.client_id,
        items: allMonthlyItems,
        lineKeys,
        resolvedKeys,
        allClientRecords,
        month: monthNum,
        kasseOpeningBalance,
      });
      allMonthlyItems = matRes.items;
      materializedDecisions = matRes.materialized;
      missingMaterializations = matRes.missingMaterializations;

      // SKR03 export rules were defined (skr03AccountRules.applyExportRules) but never called:
      // merge bank VAT line (1576, S-account) into its fee line as gross 4970 / BU 9, map 1400/1600 to
      // Personenkonten, legal-form rule, no BU key on AM/AV accounts.
      allMonthlyItems = skr03AccountRules.applyExportRules(allMonthlyItems, { clientId: doc.client_id });
    } // end if (!activeLock)

    const isKasseOnlyMonth =
      !hasBankStatement &&
      monthDocs.some((d) => Boolean((d.extracted_data as any)?.is_mobile_kassenbuch)) &&
      allMonthlyItems.length > 0 &&
      allMonthlyItems.every((it) => it.konto === '1000');

    const reviewReport = reviewService.analyze(allMonthlyItems, {
      scope: reviewScope,
      clientId: doc.client_id || 'user_client_1',
      year: yearNum,
      month: monthNum,
      hasBankStatement,
      isKasseOnlyMonth,
      openingBalance,
      closingBalance,
      priorMonthClosingBalance,
      bankReconciliation: (doc.extracted_data as any)?.bank_reconciliation || (allDocs.find((d) => (d.extracted_data as any)?.bank_reconciliation)?.extracted_data as any)?.bank_reconciliation,
      kasseOpeningBalance,
      vinUnresolved,
      lineKeys,
      excludedLines: excluded,
      resolvedKeys,
      lineResolutionTargets,
      materializedDecisions,
      preResolutionItems,
      allClientRecords,
      partialPayments,
      priorOpenItems,
      priorOposClearedCount,
      priorOposClearedDetails,
      priorMonth3200Vins,
    });
    reviewReport.locked = Boolean(activeLock);
    if (activeLock) {
      reviewReport.locked_at = activeLock.locked_at;
    }
    console.log(
      `[Review Gate ${yearNum}-${monthPadded}] ${reviewReport.total_bookings} bookings | auto ${reviewReport.auto_booked} | open critical ${reviewReport.open_critical} | warnings ${reviewReport.open_warnings} | Offene Posten aus Vormonaten ausgeglichen: ${reviewReport.prior_opos_cleared ?? priorOposClearedCount} | ${reviewReport.blocked ? 'EXPORT BLOCKED: ' + reviewReport.block_reasons.join(' ; ') : 'CSV READY ✅'}`
    );
    if (reviewReport.accuracy) {
      const acc = reviewReport.accuracy;
      console.log(
        `[Accuracy ${yearNum}-${monthPadded}] Total=${acc.total_bookings} | Auto-Correct=${acc.auto_correct} (${acc.auto_correct_pct.toFixed(1)}%) | Questions=${acc.questions_asked} (Beleg fehlt: ${acc.questions_by_type.beleg_fehlt}, Entscheidung: ${acc.questions_by_type.entscheidung}, Unreadable: ${acc.questions_by_type.unreadable}) | User-Changed=${acc.user_changed} | Goal=${acc.goal_met ? 'PASS ✅' : 'FAIL ❌'}`
      );
    }

    // Automatic Self-Audit Reconciliation Check before EXTF generation
    let auditBankNet = 0;
    let auditKasseNet = 0;
    let auditTransitNet = 0;
    let auditBankCount = 0;
    for (const it of allMonthlyItems) {
      const amt = Number(it.amount) || 0;
      const shUp = String(it.sh).toUpperCase();
      if (it.konto === '1200') {
        auditBankCount++;
        auditBankNet += shUp === 'S' ? amt : -amt;
      } else if (it.konto === '1000') {
        auditKasseNet += shUp === 'S' ? amt : -amt;
      }
      if (it.gegenkonto === '1360') {
        if (it.konto === '1200' && shUp === 'H') auditTransitNet += amt;
        if (it.konto === '1000' && shUp === 'S') auditTransitNet -= amt;
      }
    }
    console.log(
      `[Self-Audit ${yearNum}-${monthPadded}] Rows=${allMonthlyItems.length} | Bank1200(${auditBankCount})=${auditBankNet.toFixed(2)} EUR | Kasse1000=${auditKasseNet.toFixed(2)} EUR | Transit1360=${auditTransitNet.toFixed(2)} EUR`
    );
    if (reviewReport.kasse_items && reviewReport.kasse_items.length > 0) {
      console.log(
        `[Kasse 1000 List ${yearNum}-${monthPadded}] Start=${kasseOpeningBalance.toFixed(2)} EUR | Entries=${reviewReport.kasse_items.length} | End=${(kasseOpeningBalance + auditKasseNet).toFixed(2)} EUR`
      );
      for (const ki of reviewReport.kasse_items) {
        const src = ki.source_file ? `${ki.source_file}${ki.pages && ki.pages.length ? ' p.' + ki.pages.join(',') : ''}` : 'Bank 1200 / Geldtransit';
        console.log(
          `  ${ki.date} | ${ki.sh} | ${ki.amount.toFixed(2).padStart(10, ' ')} € | 1000->${ki.gegenkonto.padEnd(4, ' ')} | Saldo ${ki.running_balance.toFixed(2).padStart(10, ' ')} € | ${src} | "${ki.text}"`
        );
      }
    }

    // Persist freshly recalculated pre-resolution bookings back to document records in database
    if (!activeLock && hasBankStatement && monthDocs.length > 0 && opts.writeFiles !== false) {
      for (const bd of monthDocs) {
        if (bd.id && bd.extracted_data?.document_type === 'BANK_STATEMENT') {
          dbService.update(bd.id, {
            extracted_data: {
              ...bd.extracted_data,
              bookings: preResolutionBankBookings,
            } as any,
          });
        }
      }
    }

    // Build standard 124-field rows from the complete merged items
    const activeRows: string[] = allMonthlyItems.map((item) => {
      const shKey = (String(item.sh).toUpperCase() === 'S') ? '"S"' : '"H"';
      const formattedAmount = item.amount.toFixed(2).replace('.', ',');
      const belegdatum = (item.belegdatum || '0101').replace(/[^0-9]/g, '').slice(-4);
      let rawText = sanitizeDatevField(item.buchungstext || '');
      if (item.konto === '1000' && (!rawText || rawText.length < 3)) {
        rawText = 'Kassenbeleg';
      }
      const buchungstext = rawText ? `"${rawText.substring(0, 60)}"` : '""';

      let rawField1 = sanitizeDatevField(item.belegfeld1 || '');
      if (!isValidBelegfeld1Reference(rawField1)) {
        rawField1 = '';
      }
      if (rawField1 && (item.konto === '1200' || item.gegenkonto === '1200')) {
        if (!isBelegfeld1ValidForBankLine(rawField1, item)) {
          rawField1 = '';
        }
      }
      const belegfeld1 = rawField1 ? `"${rawField1.substring(0, 36)}"` : '""';

      let rawField2 = sanitizeDatevField(item.belegfeld2 || '');
      if (/^keinerechnung$/i.test(rawField2)) rawField2 = '';
      const belegfeld2 = rawField2 ? `"${rawField2.substring(0, 12)}"` : '""';
      const buCode = item.buCode ? `"${item.buCode.replace(/"/g, '')}"` : '""';

      const fields = new Array(124);
      for (let i = 0; i < 124; i++) {
        fields[i] = UNQUOTED_EMPTY_INDICES.has(i) ? '' : '""';
      }

      fields[0] = formattedAmount;
      fields[1] = shKey;
      fields[6] = item.konto || '1000';
      fields[7] = item.gegenkonto || '3300';
      fields[8] = buCode;
      fields[9] = belegdatum;
      fields[10] = belegfeld1;
      fields[11] = belegfeld2;
      fields[13] = buchungstext;
      fields[113] = '0';

      return fields.join(';');
    });

    // 1. EXTF_Buchungen_<YYYYMMDD>_<HHMMSS>_<YEAR>_<M>.csv
    const buchungenCsvFileName = `EXTF_Buchungen_${datePart}_${timePart}_${yearNum}_${monthNum}.csv`;
    const buchungenCsvContent = '\uFEFF' + [line1, line2, ...activeRows].join('\r\n') + '\r\n';

    // Split into two Buchungsstapel for Agenda: BANK (every booking on a bank account 12xx)
    // and BELEGE (cash/Kasse + invoices on Debitor/Kreditor). Every booking lands in exactly
    // one file, so nothing is booked twice. The combined file above stays the internal source
    // (Review Gate, reference test, prior-month OPOS loader).
    const isBankAccountNo = (k: unknown) => /^12\d\d$/.test(String(k || '').trim());
    const bankRows: string[] = [];
    const belegRows: string[] = [];
    allMonthlyItems.forEach((item, idx) => {
      if (isBankAccountNo(item.konto) || isBankAccountNo(item.gegenkonto)) bankRows.push(activeRows[idx]);
      else belegRows.push(activeRows[idx]);
    });
    const buchungenBankCsvFileName = `EXTF_Buchungen_Bank_${datePart}_${timePart}_${yearNum}_${monthNum}.csv`;
    const buchungenBelegeCsvFileName = `EXTF_Buchungen_Belege_${datePart}_${timePart}_${yearNum}_${monthNum}.csv`;
    const buchungenBankCsvContent = '\uFEFF' + [line1, line2, ...bankRows].join('\r\n') + '\r\n';
    const buchungenBelegeCsvContent = '\uFEFF' + [line1, line2, ...belegRows].join('\r\n') + '\r\n';

    // Post-CSV self-validator: parse the built CSV file itself and run all hard integrity checks on it
    const csvChecks = reviewService.validateExportedCsv(buchungenCsvContent, {
      clientId: doc.client_id,
      clientName: rawCompanyName,
      isLocked: Boolean(activeLock),
      hasBankStatement,
      isKasseOnlyMonth,
      openingBalance,
      closingBalance,
      kasseOpeningBalance,
      resolvedKeys,
      lineResolutionTargets,
      materializedDecisions,
      missingMaterializations,
    });
    reviewReport.checks.push(...csvChecks);
    const failedCsvChecks = csvChecks.filter((c) => c.critical && c.status === 'FAIL');
    if (failedCsvChecks.length > 0) {
      reviewReport.blocked = true;
      reviewReport.csv_ready = false;
      for (const fc of failedCsvChecks) {
        reviewReport.block_reasons.push(`${fc.label}: ${fc.hint || `${fc.value} (expected ${fc.expected})`}`);
      }
      console.warn(
        `[Post-CSV Validator ${yearNum}-${monthPadded}] EXPORT BLOCKED: ${failedCsvChecks.map((c) => `${c.id}=${c.value}`).join(' ; ')}`
      );
    }

    // 2. EXTF_Personenkonten_<YYYYMMDD>_<HHMMSS>_<YEAR>.csv (same timestamp as Buchungen & Sachkonten)
    const personenkontenCsvFileName = `EXTF_Personenkonten_${datePart}_${timePart}_${yearNum}.csv`;
    const personenkontenCsvContent = generatePersonenkontenCsvContent(
      monthDocs,
      allMonthlyItems,
      yearNum,
      timestampPersonen,
      mandantenNr,
      beraterName,
      doc.client_id
    );

    // 3. EXTF_Sachkonten_<YYYYMMDD>_<HHMMSS>_<YEAR>.csv
    const sachkontenCsvFileName = `EXTF_Sachkonten_${datePart}_${timePart}_${yearNum}.csv`;
    const sachkontenCsvContent = generateSachkontenCsvContent(
      allMonthlyItems,
      yearNum,
      timestampSachkonten,
      (code) => this.getAccountDescription(code),
      mandantenNr,
      beraterName
    );

    const mandantLabel =
      (
        rawCompanyName ||
        clientSettings.company_name ||
        cFolder.replace(/\s*\(Mandant\)\s*$/i, '') ||
        mandantenNr ||
        doc.client_id ||
        'Mandant'
      )
        .trim()
        .replace(/[^A-Za-z0-9äöüÄÖÜß]+/g, '_')
        .replace(/^_+|_+$/g, '') || 'Mandant';
    const zipFileName = `DATEV_${mandantLabel}_${yearNum}_${monthPadded}.zip`;
    const zipBuffer = buildDatevZipBuffer(
      [
        ...(bankRows.length > 0 ? [{ name: buchungenBankCsvFileName, content: buchungenBankCsvContent }] : []),
        ...(belegRows.length > 0 ? [{ name: buchungenBelegeCsvFileName, content: buchungenBelegeCsvContent }] : []),
        { name: personenkontenCsvFileName, content: personenkontenCsvContent },
        { name: sachkontenCsvFileName, content: sachkontenCsvContent },
      ],
      now
    );

    // Keep Excel buffers as read-only preview (_VORSCHAU.xlsx) for /api/documents/:id/skr03-xlsx
    const singleXlsxFileName = `EXTF_Buchungen_${datePart}_${timePart}_${yearNum}_${monthNum}_VORSCHAU.xlsx`;
    const singleXlsxContent = this.buildSkr03ExcelWorkbook(allMonthlyItems, yearNum, monthPadded, `EXTF ${yearNum}/${monthPadded}`);

    // HARD EXPORT BLOCKER: while critical doubts / failed control checks remain, NO DATEV CSV is released.
    const releaseCsv = !reviewReport.blocked || opts.allowBlocked === true;
    if (!releaseCsv) {
      return {
        singleCsvContent: '',
        singleCsvFileName: '',
        singleXlsxContent: undefined,
        singleXlsxFileName: undefined,
        monthlyCsvContent: '',
        monthlyCsvFileName: '',
        monthlyXlsxContent: undefined,
        monthlyXlsxFileName: undefined,
        buchungenCsvContent: '',
        buchungenCsvFileName: '',
        personenkontenCsvContent: '',
        personenkontenCsvFileName: '',
        sachkontenCsvContent: '',
        sachkontenCsvFileName: '',
        zipBuffer: undefined,
        zipFileName: '',
        bookingCount: activeRows.length,
        monthlyItems: allMonthlyItems,
        reviewReport,
        kasseOpeningBalance,
      };
    }

    // Save the 3 EXTF CSV files + ZIP + Fragen.txt to local storage/exports
    if (opts.writeFiles !== false) {
      const exportDir = this.getExportDir();
      if (!fs.existsSync(exportDir)) {
        fs.mkdirSync(exportDir, { recursive: true });
      }
      fs.writeFileSync(path.join(exportDir, buchungenCsvFileName), buchungenCsvContent, 'utf-8');
      fs.writeFileSync(path.join(exportDir, personenkontenCsvFileName), personenkontenCsvContent, 'utf-8');
      fs.writeFileSync(path.join(exportDir, sachkontenCsvFileName), sachkontenCsvContent, 'utf-8');
      fs.writeFileSync(path.join(exportDir, zipFileName), zipBuffer);

      // Generate Fragen.txt listing open items (open 1400/1600, unknown accounts, open review issues)
      const open1400_1600 = allMonthlyItems.filter(
        (it) => ['1400', '1600'].includes(it.konto) || ['1400', '1600'].includes(it.gegenkonto)
      );
      const openQuestions = reviewReport.issues.filter((i) => !i.resolved);
      const fragenLines: string[] = [
        `OFFENE FRAGEN & OPOS — ${doc.client_id || ''} (${monthPadded}/${yearNum})`,
        `Erstellt: ${new Date().toISOString()}`,
        '================================================================',
        '',
        `1. OFFENE REVIEW-FRAGEN (${openQuestions.length}):`,
        ...openQuestions.map(
          (q, idx) =>
            `  ${idx + 1}. [${q.severity}] ${q.booking.date} | ${q.booking.amount.toFixed(2)} EUR | ${q.title} — ${q.question}`
        ),
        '',
        `2. OFFENE POSTEN 1400 / 1600 (${open1400_1600.length}):`,
        ...open1400_1600.map(
          (it, idx) =>
            `  ${idx + 1}. ${it.belegdatum} | ${Number(it.amount).toFixed(2)} EUR | ${it.konto} -> ${it.gegenkonto} | ${it.buchungstext}`
        ),
      ];
      fs.writeFileSync(
        path.join(exportDir, `Fragen_${yearNum}_${monthPadded}.txt`),
        fragenLines.join('\r\n'),
        'utf-8'
      );
    }

    return {
      singleCsvContent: buchungenCsvContent,
      singleCsvFileName: buchungenCsvFileName,
      singleXlsxContent,
      singleXlsxFileName,
      monthlyCsvContent: buchungenCsvContent,
      monthlyCsvFileName: buchungenCsvFileName,
      monthlyXlsxContent: singleXlsxContent,
      monthlyXlsxFileName: singleXlsxFileName,
      buchungenCsvContent,
      buchungenCsvFileName,
      personenkontenCsvContent,
      personenkontenCsvFileName,
      sachkontenCsvContent,
      sachkontenCsvFileName,
      zipBuffer,
      zipFileName,
      bookingCount: activeRows.length,
      monthlyItems: allMonthlyItems,
      reviewReport,
      kasseOpeningBalance,
    };
  },

  /**
   * Converts mobile Cash Book (Kassenbuch) entries into an Agenda / DATEV compliant
   * 124-column EXTF Buchungsstapel CSV (Konto 1000 ↔ SKR03 Gegenkonto + BU-Schlüssel).
   */
  buildCashBookAgendaExport(params: {
    clientId: string;
    month: number; // 1-12
    year: number;
    openingBalance?: number;
    entries: CashEntryRecord[];
    extraBookings?: BookingItem[];
    extraDocs?: DocumentRecord[];
  }) {
    const yearNum = Number(params.year) || new Date().getFullYear();
    const monthNum = params.month >= 1 && params.month <= 12 ? params.month : new Date().getMonth() + 1;
    const monthPadded = String(monthNum).padStart(2, '0');

    const now = new Date();
    const datePart = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
    const timePart = `${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}${String(now.getSeconds()).padStart(2, '0')}`;
    const msPart = String(now.getMilliseconds()).padStart(3, '0');
    const sharedTimestamp = `${datePart}${timePart}${msPart}`;

    const datumVon = `${yearNum}${monthPadded}01`;
    const lastDay = new Date(yearNum, monthNum, 0).getDate();
    const datumBis = `${yearNum}${monthPadded}${String(lastDay).padStart(2, '0')}`;

    const clientSettings = clientRulesService.getClientSettings(params.clientId);
    const cFolder = params.clientId ? clientFolderService.resolveClientFolderName(params.clientId) : '';
    const mandantenNr = resolveDatevMandantNr(
      cFolder,
      params.clientId,
      clientSettings.mandanten_nr,
      (clientRulesService.getRules(params.clientId) as any)?.mandant_nr
    );
    const beraterNr = resolveDatevBeraterNr(clientSettings);

    const beraterName = clientSettings.berater_name || process.env.DEFAULT_BERATER_NAME || 'berater';
    let rawCompanyName = cFolder
      .replace(/^\d+_/, '')
      .replace(/\s*\(Mandant\)\s*$/i, '')
      .replace(/[;"\r\n]/g, '')
      .trim();
    if (!rawCompanyName && clientSettings.company_name) {
      rawCompanyName = clientSettings.company_name;
    }
    const bezeichnungField = rawCompanyName ? `"${rawCompanyName.substring(0, 30)}"` : '"Kassenbuch"';

    const line1 = buildBuchungsstapelHeader({
      timestamp: sharedTimestamp,
      exportedBy: beraterName,
      beraterNr,
      mandantenNr,
      wjBeginn: `${yearNum}0101`,
      datumVon,
      datumBis,
      bezeichnung: bezeichnungField,
    });
    const line2 = EXTF_COLUMNS.map((c) => `"${c}"`).join(';');

    const sorted = [...params.entries].sort((a, b) => {
      const da = new Date(a.entry_date || a.created_at).getTime();
      const db = new Date(b.entry_date || b.created_at).getTime();
      return da - db;
    });

    const openingBalance = Math.round((Number(params.openingBalance ?? 0) || 0) * 100) / 100;
    let runningBalance = openingBalance;
    let minBalance = runningBalance;
    let totalIncome = 0;
    let totalExpense = 0;
    let needsReviewCount = 0;

    const bookingItems: BookingItem[] = [];
    const csvRows: string[] = [];
    const previewRows: Array<{
      id: string;
      date: string;
      voucher: string;
      title: string;
      category: string;
      amount: number;
      isIncome: boolean;
      skr03Account: string;
      accountName: string;
      buCode: string;
      needsReview: boolean;
      reviewNote: string | null;
      runningBalance: number;
      exportStatus: string;
    }> = [];

    for (let i = 0; i < sorted.length; i++) {
      const e = sorted[i];
      const amount = Math.round((Number(e.amount) || 0) * 100) / 100;
      if (amount <= 0) continue;

      let resolved: ReturnType<typeof mapCashEntryToSkr03>;
      try {
        resolved = mapCashEntryToSkr03({
          title: e.title,
          category: e.category,
          description: e.description,
          is_income: Boolean(e.is_income),
          vat_rate: e.vat_rate,
          skr03_account: e.skr03_account,
          client_id: params.clientId,
        });
      } catch {
        resolved = mapCashEntryToSkr03({
          title: e.title,
          category: e.is_income ? 'other_income_unknown' : 'fuel_car',
          description: e.description,
          is_income: Boolean(e.is_income),
          client_id: params.clientId,
        });
      }

      const skr03Account = (e.skr03_account && /^\d{4,5}$/.test(e.skr03_account))
        ? e.skr03_account
        : resolved.skr03Account;
      const buCode = e.bu_code !== undefined && e.bu_code !== null
        ? String(e.bu_code)
        : resolved.buCode;
      const needsReview = e.needs_review !== undefined && e.needs_review !== null
        ? Boolean(e.needs_review)
        : resolved.needsReview;
      if (needsReview) needsReviewCount++;

      if (e.is_income) {
        totalIncome += amount;
        runningBalance += amount;
      } else {
        totalExpense += amount;
        runningBalance -= amount;
      }
      runningBalance = Math.round(runningBalance * 100) / 100;
      if (runningBalance < minBalance) minBalance = runningBalance;

      const voucher = `K-${101 + i}`;
      const rawDate = new Date(e.entry_date || e.created_at);
      const dd = String(Number.isNaN(rawDate.getTime()) ? 1 : rawDate.getDate()).padStart(2, '0');
      const mm = String(Number.isNaN(rawDate.getTime()) ? monthNum : rawDate.getMonth() + 1).padStart(2, '0');
      const belegdatum = `${dd}${mm}`;
      const displayDate = `${dd}.${mm}.${Number.isNaN(rawDate.getTime()) ? yearNum : rawDate.getFullYear()}`;
      const rawText = e.description?.trim() || e.title || e.category || 'Kassenbeleg';
      const buchungstext = cleanKassenbonBuchungstext(rawText, rawText, 'Kassenbeleg');

      const item: BookingItem = {
        amount,
        sh: e.is_income ? 'S' : 'H',
        konto: '1000',
        gegenkonto: skr03Account,
        buCode,
        belegdatum,
        belegfeld1: voucher,
        buchungstext,
        currency: 'EUR',
      };
      bookingItems.push(item);

      previewRows.push({
        id: e.id,
        date: displayDate,
        voucher,
        title: e.title,
        category: e.category || '',
        amount,
        isIncome: Boolean(e.is_income),
        konto: '1000',
        skr03Account,
        accountName: this.getAccountDescription(skr03Account) !== 'SKR03 Sachkonto'
          ? this.getAccountDescription(skr03Account)
          : resolved.accountName,
        buCode,
        needsReview,
        reviewNote: e.review_note ?? resolved.reviewNote,
        runningBalance,
        exportStatus: e.export_status || 'OPEN',
      } as any);
    }

    const extraItems = Array.isArray(params.extraBookings) ? params.extraBookings : [];
    for (let j = 0; j < extraItems.length; j++) {
      const xb = extraItems[j];
      const amt = Math.round((Number(xb.amount) || 0) * 100) / 100;
      if (amt <= 0) continue;
      bookingItems.push(xb);
      const bd = String(xb.belegdatum || `01${monthPadded}`).padStart(4, '0');
      const disp = `${bd.slice(0, 2)}.${bd.slice(2, 4)}.${yearNum}`;
      previewRows.push({
        id: `ext_${j + 1}`,
        date: disp,
        voucher: xb.belegfeld1 || `B-${101 + j}`,
        title: xb.buchungstext || 'Beleg',
        category: xb.konto === '1200' ? 'bank' : 'debitor',
        amount: amt,
        isIncome: xb.sh === 'S',
        konto: xb.konto || '1200',
        skr03Account: xb.gegenkonto,
        accountName: this.getAccountDescription(xb.gegenkonto),
        buCode: xb.buCode || '',
        needsReview: false,
        reviewNote: null,
        runningBalance,
        exportStatus: 'OPEN',
      } as any);
    }

    // Apply strict Agenda / DATEV SKR03 account rules (AM/AV empty BU, legal form 0730 vs 1800/1890, S-account normalization)
    const normalizedBookingItems = skr03AccountRules.applyExportRules(bookingItems, {
      clientId: params.clientId,
      clientName: rawCompanyName,
    });
    for (let i = 0; i < normalizedBookingItems.length; i++) {
      csvRows.push(this.buildRowFromItem(normalizedBookingItems[i]));
      if (previewRows[i]) {
        previewRows[i].skr03Account = normalizedBookingItems[i].gegenkonto;
        previewRows[i].buCode = normalizedBookingItems[i].buCode || '';
      }
    }

    const fileName = `EXTF_Buchungen_Kasse_${yearNum}_${monthPadded}_${datePart}.csv`;
    const csvContent = '\uFEFF' + [line1, line2, ...csvRows].join('\r\n') + '\r\n';
    const sachkontenCsvFileName = `EXTF_Sachkonten_Kasse_${yearNum}_${monthPadded}.csv`;
    const sachkontenCsvContent = generateSachkontenCsvContent(
      normalizedBookingItems,
      yearNum,
      sharedTimestamp,
      (code) => this.getAccountDescription(code),
      mandantenNr,
      beraterName
    );
    const personenkontenCsvFileName = `EXTF_Personenkonten_Kasse_${yearNum}_${monthPadded}.csv`;
    const personenkontenCsvContent = generatePersonenkontenCsvContent(
      params.extraDocs || [],
      normalizedBookingItems,
      yearNum,
      sharedTimestamp,
      mandantenNr,
      beraterName,
      params.clientId
    );
    const mandantLabel =
      (rawCompanyName || mandantenNr || params.clientId || 'Mandant')
        .replace(/[^A-Za-z0-9äöüÄÖÜß]+/g, '_')
        .replace(/^_+|_+$/g, '') || 'Mandant';
    const zipFileName = `DATEV_Kasse_${mandantLabel}_${yearNum}_${monthPadded}.zip`;
    const zipBuffer = buildDatevZipBuffer(
      [
        { name: fileName, content: csvContent },
        { name: personenkontenCsvFileName, content: personenkontenCsvContent },
        { name: sachkontenCsvFileName, content: sachkontenCsvContent },
      ],
      now
    );

    totalIncome = Math.round(totalIncome * 100) / 100;
    totalExpense = Math.round(totalExpense * 100) / 100;

    return {
      fileName,
      csvContent,
      personenkontenCsvFileName,
      personenkontenCsvContent,
      sachkontenCsvFileName,
      sachkontenCsvContent,
      zipFileName,
      zipBuffer,
      bookingItems: normalizedBookingItems,
      summary: {
        count: previewRows.length,
        totalIncome,
        totalExpense,
        openingBalance,
        closingBalance: runningBalance,
        minBalance,
        hasNegativeCash: minBalance < 0,
        needsReviewCount,
      },
      rows: previewRows,
    };
  },
};


