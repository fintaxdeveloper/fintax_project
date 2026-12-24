/**
 * Reference test for a SERVICE client (not a car dealer): one fictional month (09/2026).
 *
 *   npm run reftest:service
 *
 * Builds a fictional bank statement + receipts PDF (pdf-lib, nothing is read from or written to real client
 * data), runs the real pipeline (statement parser -> Beleg index -> export engine) in a temporary storage
 * folder and compares the DATEV rows with the expected rows below.
 *
 * Covers: own sales invoices -> 8400 (no Kreditor), BU from the receipt VAT (19% / 7% / none), service
 * accounts (4600 advertising, 4360 insurance, 4940 books), bank charges without BU, no automatic Kasse bookings.
 * All names, addresses and the IBAN are invented.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { PDFDocument, StandardFonts } from 'pdf-lib';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'fintax-service-reftest-'));
process.env.FINTAX_STORAGE_DIR = TMP;
process.env.STORAGE_VAULT = path.join(TMP, 'vault');
process.env.DB_JSON_PATH = path.join(TMP, 'database.json');
process.env.LOCAL_TEST_MODE = 'true';
process.env.ENABLE_AI = 'false';

const CLIENT = 'user_reftest_service_muster';
const OWN_NAME = 'Anna Beispiel';
const OWN_ADDR = 'Musterweg 1, 12345 Musterstadt';
const OWN_IBAN = 'DE00 1234 5678 0000 0001 23';

type Tx = { d: string; typ: string; amt: number; sh: 'S' | 'H'; det: string[]; rcpt?: Rcpt };
type Rcpt = { vendor: string; addr: string; kind: string; no: string; date: string; to?: string; items: [string, number][]; vat: number; pay: string };

const TX: Tx[] = [
  { d: '01', typ: 'Lastschrift PN:820', amt: 49.99, sh: 'S', det: ['Mobilfunk Muster GmbH', 'Mobilfunk Rechnung 2026-09 Kd-Nr 554433'],
    rcpt: { vendor: 'Mobilfunk Muster GmbH', addr: 'Funkstrasse 5, 60311 Frankfurt', kind: 'Rechnung', no: 'MF-2026-0901', date: '01.09.2026', items: [['Mobilfunk Tarif Business M, 09/2026', 42.01]], vat: 19, pay: 'Der Betrag wird per SEPA-Lastschrift eingezogen.' } },
  { d: '02', typ: 'Kartenzahlung girocard PN:931', amt: 85.4, sh: 'S', det: ['Tankstelle Nordring', 'Nordring 12/Musterstadt/DE'],
    rcpt: { vendor: 'Tankstelle Nordring', addr: 'Nordring 12, 12345 Musterstadt', kind: 'Kassenbeleg', no: 'TS-48211', date: '02.09.2026', items: [['Super E10  44,02 L x 1,649 EUR/L', 71.76]], vat: 19, pay: 'Zahlungsart: girocard (Kartenzahlung)' } },
  { d: '04', typ: 'Gutschrift PN:166', amt: 2380, sh: 'H', det: ['Muster Handel GmbH', 'Rechnung RE-2026-0915'],
    rcpt: { vendor: OWN_NAME, addr: OWN_ADDR, kind: 'Rechnung', no: 'RE-2026-0915', date: '01.09.2026', to: 'Muster Handel GmbH, Industriestrasse 3, 60528 Frankfurt', items: [['Beratungsleistung August 2026 (20 Std. x 100,00 EUR)', 2000]], vat: 19, pay: 'Zahlbar innerhalb 14 Tagen per Ueberweisung.' } },
  { d: '07', typ: 'Kartenzahlung girocard PN:931', amt: 59.5, sh: 'S', det: ['Buerobedarf Schreiber GmbH', 'Schulstr. 8/Musterstadt/DE'],
    rcpt: { vendor: 'Buerobedarf Schreiber GmbH', addr: 'Schulstrasse 8, 12345 Musterstadt', kind: 'Rechnung', no: 'BS-77120', date: '07.09.2026', items: [['Kopierpapier A4, 5 x 500 Blatt', 25], ['Ordner, Stifte, Briefumschlaege', 25]], vat: 19, pay: 'Zahlungsart: girocard (Kartenzahlung)' } },
  { d: '10', typ: 'Lastschrift PN:820', amt: 35.7, sh: 'S', det: ['Cloudsoft Software GmbH', 'Abo Buchhaltungssoftware 09/2026'],
    rcpt: { vendor: 'Cloudsoft Software GmbH', addr: 'Datenweg 1, 10115 Berlin', kind: 'Rechnung', no: 'CS-2026-09-3381', date: '10.09.2026', items: [['Software-Abonnement Business, 09/2026', 30]], vat: 19, pay: 'Der Betrag wird per SEPA-Lastschrift eingezogen.' } },
  { d: '11', typ: 'Kartenzahlung girocard PN:931', amt: 21.3, sh: 'S', det: ['Paketshop Muster', 'Porto Briefmarken'],
    rcpt: { vendor: 'Paketshop Muster', addr: 'Hauptstrasse 40, 12345 Musterstadt', kind: 'Quittung', no: 'PS-1199', date: '11.09.2026', items: [['Briefmarken / Porto (umsatzsteuerfrei)', 21.3]], vat: 0, pay: 'Zahlungsart: girocard (Kartenzahlung)' } },
  { d: '15', typ: 'Kartenzahlung girocard PN:931', amt: 62.1, sh: 'S', det: ['Tankstelle Nordring', 'Nordring 12/Musterstadt/DE'],
    rcpt: { vendor: 'Tankstelle Nordring', addr: 'Nordring 12, 12345 Musterstadt', kind: 'Kassenbeleg', no: 'TS-48977', date: '15.09.2026', items: [['Diesel  32,94 L x 1,584 EUR/L', 52.18]], vat: 19, pay: 'Zahlungsart: girocard (Kartenzahlung)' } },
  { d: '18', typ: 'Ueberweisung PN:801', amt: 297.5, sh: 'S', det: ['Druckerei Weber GmbH', 'Rechnung DW-2026-883 Flyer'],
    rcpt: { vendor: 'Druckerei Weber GmbH', addr: 'Papierweg 22, 65189 Wiesbaden', kind: 'Rechnung', no: 'DW-2026-883', date: '14.09.2026', items: [['Werbeflyer A5, 2.000 Stueck', 250]], vat: 19, pay: 'Bitte ueberweisen Sie den Betrag innerhalb 7 Tagen.' } },
  { d: '20', typ: 'Kartenzahlung girocard PN:931', amt: 32.1, sh: 'S', det: ['Fachbuchhandlung Lesezeit', 'Kirchgasse 3/Musterstadt/DE'],
    rcpt: { vendor: 'Fachbuchhandlung Lesezeit', addr: 'Kirchgasse 3, 12345 Musterstadt', kind: 'Rechnung', no: 'LZ-50231', date: '20.09.2026', items: [['Fachbuch Steuerrecht 2026', 30]], vat: 7, pay: 'Zahlungsart: girocard (Kartenzahlung)' } },
  { d: '23', typ: 'Gutschrift PN:166', amt: 1190, sh: 'H', det: ['Beispiel AG', 'Rechnung RE-2026-0921'],
    rcpt: { vendor: OWN_NAME, addr: OWN_ADDR, kind: 'Rechnung', no: 'RE-2026-0921', date: '10.09.2026', to: 'Beispiel AG, Am Markt 1, 55116 Mainz', items: [['Webdesign Landingpage (Pauschale)', 1000]], vat: 19, pay: 'Zahlbar innerhalb 14 Tagen per Ueberweisung.' } },
  { d: '25', typ: 'Lastschrift PN:820', amt: 120, sh: 'S', det: ['Muster Versicherung AG', 'Betriebshaftpflicht 09/2026 Vers-Nr 77-1234'],
    rcpt: { vendor: 'Muster Versicherung AG', addr: 'Sicherheitsplatz 1, 80331 Muenchen', kind: 'Beitragsrechnung', no: 'MV-77-1234-09', date: '01.09.2026', items: [['Betriebshaftpflichtversicherung, Beitrag 09/2026', 120]], vat: 0, pay: 'Der Beitrag wird per SEPA-Lastschrift eingezogen. Enthaelt Versicherungsteuer, keine Umsatzsteuer.' } },
  { d: '30', typ: 'Abschluss lt. Anlage 1 PN:905', amt: 9.9, sh: 'S', det: [] },
];

/** expected DATEV rows: amount;S/H;Konto;Gegenkonto;BU ("?" = must be an open review question) */
const EXPECTED = [
  '49,99;H;1200;4920;9',
  '85,40;H;1200;4530;9',
  '2380,00;S;1200;8400;',
  '59,50;H;1200;?;?',
  '35,70;H;1200;4964;9',
  '21,30;H;1200;4910;',
  '62,10;H;1200;4530;9',
  '297,50;H;1200;4600;9',
  '32,10;H;1200;4940;8',
  '1190,00;S;1200;8400;',
  '120,00;H;1200;4360;',
  '9,90;H;1200;4970;',
];

const eur = (v: number) => v.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');

async function writeLines(file: string, pages: string[][]) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (const lines of pages) {
    const page = pdf.addPage([595, 842]);
    let y = 800;
    for (const l of lines) {
      page.drawText(l, { x: 40, y, size: 9, font });
      y -= 13;
    }
  }
  fs.writeFileSync(file, await pdf.save());
}

async function main(): Promise<number> {
  const opening = 5000;
  const sumS = TX.filter((t) => t.sh === 'S').reduce((s, t) => s + t.amt, 0);
  const sumH = TX.filter((t) => t.sh === 'H').reduce((s, t) => s + t.amt, 0);
  const closing = Math.round((opening + sumH - sumS) * 100) / 100;

  const stmtLines = [
    'MUSTER / TESTDOKUMENT - kein echter Kontoauszug - nur fuer Softwaretests',
    'Musterbank Rhein-Main eG Kontoauszug',
    'Teststrasse 1, 65812 Bad Soden Kontokorrent EUR-Konto',
    'Nr. 9/2026   Blatt 1 von 1',
    'erstellt am 30.09.2026',
    `Frau ${OWN_NAME}, ${OWN_ADDR}`,
    `IBAN: ${OWN_IBAN}   BIC: MUSTDEFFXXX`,
    `Gesamtumsatz: ${eur(sumS)} S ${eur(sumH)} H`,
    `alter Kontostand vom 31.08.2026 ${eur(opening)} H`,
    'Bu-Tag Wert Vorgang',
  ];
  for (const t of TX) {
    stmtLines.push(`${t.d}.09. ${t.d}.09. ${t.typ} ${eur(t.amt)} ${t.sh}`);
    for (const x of t.det) stmtLines.push(x);
  }
  stmtLines.push(`neuer Kontostand vom 30.09.2026 ${eur(closing)} H`);
  stmtLines.push('Anlage 1');
  stmtLines.push('Kontoabschluss vom 01.09.2026 bis 30.09.2026: Kontofuehrung 9,90 S (umsatzsteuerfreie Finanzdienstleistung)');

  const rcptPages: string[][] = [];
  for (const t of TX) {
    const r = t.rcpt;
    if (!r) continue;
    const net = Math.round(r.items.reduce((s, [, n]) => s + n, 0) * 100) / 100;
    const vat = Math.round((t.amt - net) * 100) / 100;
    const p = ['MUSTERBELEG / TEST - erfundene Daten - nur fuer Softwaretests', r.vendor, r.addr, 'USt-IdNr.: DE000000000 (Muster)'];
    if (r.to) p.push('Rechnungsempfaenger:', r.to);
    p.push(r.kind, `Rechnungs-Nr.: ${r.no}`, `Datum: ${r.date}`, 'Position / Netto');
    for (const [txt, n] of r.items) p.push(`${txt}   ${eur(n)} EUR`);
    p.push(`Summe netto: ${eur(net)} EUR`);
    p.push(r.vat > 0 ? `zzgl. ${r.vat}% MwSt: ${eur(vat)} EUR` : 'MwSt 0% (steuerfrei): 0,00 EUR');
    p.push(`Gesamtbetrag: ${eur(t.amt)} EUR`, r.pay, 'MUSTERBELEG / TEST - nicht als echter Beleg verwenden');
    rcptPages.push(p);
  }

  const stmtPath = path.join(TMP, '092026_Kontoauszug_MUSTER.pdf');
  const rcptPath = path.join(TMP, '092026_Bankbelege_MUSTER.pdf');
  await writeLines(stmtPath, [stmtLines]);
  await writeLines(rcptPath, rcptPages);

  const { clientRulesService } = await import('../src/services/clientRulesService.js');
  const { pdfExtractor } = await import('../src/services/pdfExtractor.js');
  const { aiService } = await import('../src/services/aiService.js');
  const { belegIndexService } = await import('../src/services/belegIndexService.js');
  const { exportService } = await import('../src/services/exportService.js');

  clientRulesService.setOwnIdentities(new Map([[CLIENT, { names: [OWN_NAME], ibans: [OWN_IBAN], tax_ids: [] }]]));

  const text = await pdfExtractor.extractText(stmtPath);
  const parsed: any = aiService.parseGermanBankStatement(text, path.basename(stmtPath), CLIENT);
  const now = new Date().toISOString();
  const stmt: any = {
    id: 'reftest_stmt', client_id: CLIENT, original_filename: path.basename(stmtPath), stored_filename: 's', file_path: stmtPath,
    mime_type: 'application/pdf', size_bytes: 1, uploaded_at: now, status: 'PROCESSED', uploadSlot: 'Kontoauszug', paymentChannel: 'statement',
    extracted_data: { ...parsed, document_type: 'BANK_STATEMENT' },
  };
  const rcpt: any = {
    id: 'reftest_rcpt', client_id: CLIENT, original_filename: path.basename(rcptPath), stored_filename: 'r', file_path: rcptPath,
    mime_type: 'application/pdf', size_bytes: 1, uploaded_at: now, status: 'PROCESSED', uploadSlot: 'Bankbelege', paymentChannel: 'bank',
    extracted_data: { document_type: 'PURCHASE_INVOICE', invoice_date: '2026-09-15', total_amount: 1, bookings: [], supplier_name: 'Sammelmappe', currency: 'EUR', net_amount: 0, vat_rate_percent: 0, vat_amount: 0, confidence_score: 1 },
  };
  await belegIndexService.indexDocumentFile(rcptPath, 'application/pdf', {
    clientId: CLIENT, year: 2026, month: 9, filename: rcpt.original_filename, documentId: rcpt.id, trustGivenPeriod: true,
  }, { force: true });

  const res: any = exportService.generateDocumentAndMonthlySKR03Csv(stmt, [stmt, rcpt], 2026, 9, { allowBlocked: true, writeFiles: false } as any);
  const rows = String(res.buchungenCsvContent || '')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .slice(2)
    .filter(Boolean)
    .map((r) => r.split(';').map((c) => c.replace(/^"|"$/g, '')));
  const got = rows.map((c) => `${c[0]};${c[1]};${c[6]};${c[7]};${c[8]}`);

  let ok = 0;
  const problems: string[] = [];
  const remaining = [...got];
  for (const exp of EXPECTED) {
    const [a, sh, k] = exp.split(';');
    const idx = remaining.findIndex((g) => (exp.includes('?') ? g.startsWith(`${a};${sh};${k};`) : g === exp));
    if (idx >= 0) {
      remaining.splice(idx, 1);
      ok++;
    } else problems.push(`missing / different: expected ${exp}`);
  }
  for (const extra of remaining) problems.push(`extra line: ${extra}`);
  const parsedOk = (parsed?.bookings || []).length === TX.length;
  if (!parsedOk) problems.push(`statement parser: ${(parsed?.bookings || []).length} of ${TX.length} lines`);

  const open = (res.reviewReport?.issues || []).filter((i: any) => !i.resolved);
  const openIds = open.map((i: any) => String(i.id || ''));
  if (open.length !== 1 || !openIds[0].includes('59.50')) problems.push(`open questions: expected 1 (59,50 Buerobedarf), got ${open.length}: ${openIds.join(', ')}`);

  console.log('=== Service client reference test 2026_09 (fictional) ===');
  console.log(`matched lines:   ${ok} / ${EXPECTED.length}`);
  console.log(`problems:        ${problems.length}`);
  for (const p of problems) console.log(`  - ${p}`);
  fs.rmSync(TMP, { recursive: true, force: true });
  return problems.length === 0 ? 0 : 1;
}

main()
  .then((code) => process.exit(code))
  .catch((err) => {
    console.error('Service reftest failed:', err?.stack || err);
    try {
      fs.rmSync(TMP, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
    process.exit(1);
  });
