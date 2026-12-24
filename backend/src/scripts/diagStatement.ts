/**
 * Check (and optionally repair) ONE bank statement document: reads its stored PDF with the server's own
 * text extractor + deterministic statement parser and shows what comes out.
 *
 *   cd /www/wwwroot/fintax/backend
 *   node dist/scripts/diagStatement.js <document id>            -> read-only
 *   pm2 stop fintax-backend
 *   node dist/scripts/diagStatement.js <document id> --apply    -> backup database.json, then save the parsed bookings
 *   pm2 start fintax-backend
 *
 * --apply only writes when the parser found bookings; the PDF itself is never changed.
 */
import fs from 'fs';
import path from 'path';
import { pool } from '../services/pgClient.js';
import { dbService } from '../services/dbService.js';
import { pdfExtractor } from '../services/pdfExtractor.js';
import { aiService } from '../services/aiService.js';
import { getDatabaseFile, getStorageDir } from '../services/envConfig.js';

async function main(): Promise<number> {
  const id = String(process.argv[2] || '').trim();
  const apply = process.argv.includes('--apply');
  if (!id) {
    console.log('Usage: node dist/scripts/diagStatement.js <document id> [--apply]');
    return 1;
  }
  const doc: any = dbService.getById(id);
  if (!doc) {
    console.log(`No document with id ${id}`);
    return 1;
  }
  const ex = doc.extracted_data || {};
  console.log(`Document: ${doc.original_filename} | client ${doc.client_id}`);
  console.log(`  stored: type=${ex.document_type || '-'} date=${ex.invoice_date || '-'} bookings=${(ex.bookings || []).length} total=${ex.total_amount ?? '-'}`);
  console.log(`  file: ${doc.file_path || '-'} ${doc.file_path && fs.existsSync(doc.file_path) ? `(${fs.statSync(doc.file_path).size} bytes)` : '(MISSING)'}`);
  if (!doc.file_path || !fs.existsSync(doc.file_path)) return 1;

  const text = await pdfExtractor.extractText(doc.file_path);
  console.log(`\nText: ${text.length} characters`);
  console.log(
    text
      .split(/\r?\n/)
      .slice(0, 12)
      .map((l) => `  | ${l}`)
      .join('\n')
  );

  const parsed: any = text ? aiService.parseGermanBankStatement(text, doc.original_filename || '', doc.client_id) : null;
  const n = parsed?.bookings?.length || 0;
  console.log(`\nDeterministic parser: ${n} booking(s) | date=${parsed?.invoice_date || '-'} | opening=${parsed?.opening_balance ?? '-'} | closing=${parsed?.closing_balance ?? '-'}`);
  for (const b of (parsed?.bookings || []).slice(0, 20)) {
    console.log(`  ${b.belegdatum} ${b.sh} ${Number(b.amount).toFixed(2)} ${b.konto}->${b.gegenkonto} ${String(b.buchungstext || '').slice(0, 50)}`);
  }

  if (!apply) {
    console.log('\nRead-only. Add --apply (backend stopped) to save these bookings to the document.');
    return 0;
  }
  if (n === 0) {
    console.log('\nNothing to save: the parser found no bookings.');
    return 1;
  }
  const dbFile = getDatabaseFile();
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = path.join(getStorageDir(), 'backups', `stmt_${id}_${stamp}`);
  fs.mkdirSync(backupDir, { recursive: true });
  fs.copyFileSync(dbFile, path.join(backupDir, path.basename(dbFile)));
  console.log(`\nBackup: ${backupDir}`);
  dbService.update(id, {
    extracted_data: { ...ex, ...parsed, document_type: 'BANK_STATEMENT' },
    processing_status: 'read',
    processing_error: null,
  } as any);
  // let the background PostgreSQL mirror write finish before exit
  await new Promise((r) => setTimeout(r, 1500));
  console.log(`Saved ${n} booking(s) to ${doc.original_filename}.`);
  return 0;
}

main()
  .then(async (code) => {
    await pool.end().catch(() => {});
    process.exit(code);
  })
  .catch(async (err) => {
    console.error('Failed:', err?.message || err);
    await pool.end().catch(() => {});
    process.exit(1);
  });
