/**
 * Delete the bookkeeping data (01_FiBu documents) of ONE client for all months except the ones to keep.
 * Run ONLY on the server terminal, with the backend STOPPED (the Beleg index is cached in memory):
 *
 *   cd /www/wwwroot/fintax/backend
 *   pm2 stop fintax-backend
 *   node dist/scripts/purgeClientMonths.js <client_id> --keep 2024-05,2026-05 [--drop-account <bank_account_id>]
 *       -> DRY RUN: only prints what would be deleted
 *   node dist/scripts/purgeClientMonths.js <client_id> --keep 2024-05,2026-05 [--drop-account <id>] --apply
 *       -> backs up the JSON stores, then deletes
 *   pm2 start fintax-backend
 *
 * Or delete ONLY some months (all other months stay):
 *   node dist/scripts/purgeClientMonths.js <client_id> --only 2026-06,2026-09 [--apply]
 *
 * What is deleted for the other months of this client:
 *   - 01_FiBu document records (database.json + PostgreSQL documents / extracted_data / validation_issues)
 *   - their PDF files on disk (permanently, only files inside the vault and not used by a kept document)
 *   - Beleg index records, review resolutions, client bank answers / submissions, month locks,
 *     admin bookkeeping workflow entries, AI cache entries of the deleted files
 * Other categories (Stammdaten, contracts, payroll, correspondence) are NOT touched.
 * Not reachable from the website or the app.
 */
import fs from 'fs';
import path from 'path';
import { pool } from '../services/pgClient.js';
import { getDatabaseFile, getStorageDir, getVaultDir } from '../services/envConfig.js';

type Doc = {
  id: string;
  client_id?: string;
  category?: string;
  original_filename?: string;
  file_path?: string;
  file_checksum?: string;
  is_duplicate?: boolean;
  extracted_data?: any;
};

const args = process.argv.slice(2);
const clientId = String(args[0] || '').trim();
const argVal = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? String(args[i + 1] || '').trim() : '';
};
const APPLY = args.includes('--apply');
const keep = new Set(
  argVal('--keep')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^\d{4}-\d{2}$/.test(s))
);
const only = new Set(
  argVal('--only')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^\d{4}-\d{2}$/.test(s))
);
/** month is deleted: listed in --only, or (without --only) not listed in --keep */
const isDeleteMonth = (mk: string) => (only.size > 0 ? only.has(mk) : !keep.has(mk));
/** --file <text>: delete only this client's bookkeeping documents whose file name contains the text (any month) */
const fileFilter = argVal('--file').trim().toLowerCase();
const dropAccount = argVal('--drop-account');

const STORAGE = getStorageDir();
const VAULT = getVaultDir();
const FILES = {
  db: getDatabaseFile(),
  beleg: path.join(STORAGE, 'beleg_index.json'),
  resolutions: path.join(STORAGE, 'review_resolutions.json'),
  answers: path.join(STORAGE, 'bank_client_answers.json'),
  submissions: path.join(STORAGE, 'bank_submissions.json'),
  locks: path.join(STORAGE, 'month_locks.json'),
  aiCache: path.join(STORAGE, 'ai_extraction_cache.json'),
  workflow: path.join(VAULT, 'admin_bookkeeping_workflow.json'),
};

const readJson = (file: string, fallback: any) => {
  try {
    return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf-8')) : fallback;
  } catch (e) {
    throw new Error(`Cannot read ${file}: ${(e as Error).message}`);
  }
};
const writeJson = (file: string, data: unknown, pretty = true) => {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, pretty ? JSON.stringify(data, null, 2) : JSON.stringify(data), 'utf-8');
  fs.renameSync(tmp, file);
};
const pad = (n: number) => String(n).padStart(2, '0');

/** Month of a document: target month of the pipeline, else the document date. null = unknown (never deleted). */
function docMonth(d: Doc): string | null {
  const ed = d.extracted_data || {};
  const ty = Number(ed.target_year);
  const tm = Number(ed.target_month);
  if (ty >= 2000 && ty <= 2100 && tm >= 1 && tm <= 12) return `${ty}-${pad(tm)}`;
  const m = /^(\d{4})-(\d{2})/.exec(String(ed.invoice_date || ''));
  if (m && Number(m[2]) >= 1 && Number(m[2]) <= 12) return `${m[1]}-${m[2]}`;
  // failed / unread uploads have no extracted data: use the month folder they were saved in (…/FiBu/2026/09/…)
  const f = /\/(20\d{2})\/(0[1-9]|1[0-2])\//.exec(String((d as any).relative_path || (d as any).file_path || '').replace(/\\/g, '/'));
  if (f) return `${f[1]}-${f[2]}`;
  return null;
}
const isInside = (file: string, dir: string) => {
  const rel = path.relative(path.resolve(dir), path.resolve(file));
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel);
};

async function main(): Promise<number> {
  if (!clientId || (keep.size === 0 && only.size === 0 && !fileFilter)) {
    console.log('Usage: node dist/scripts/purgeClientMonths.js <client_id> --keep YYYY-MM[,YYYY-MM] | --only YYYY-MM[,YYYY-MM] [--drop-account <id>] [--apply]');
    return 1;
  }
  console.log(`Client: ${clientId}`);
  console.log(
    fileFilter
      ? `Delete ONLY files whose name contains: "${fileFilter}"`
      : only.size > 0
        ? `Delete ONLY months: ${[...only].join(', ')}`
        : `Keep months: ${[...keep].join(', ')}`
  );
  console.log(`Storage: ${STORAGE}`);
  console.log(`Vault: ${VAULT}`);
  console.log(APPLY ? 'MODE: APPLY (deleting)\n' : 'MODE: DRY RUN (nothing is changed)\n');

  const docs: Doc[] = readJson(FILES.db, []);
  if (!Array.isArray(docs)) throw new Error('database.json is not a list');
  const clientDocs = docs.filter((d) => d.client_id === clientId);
  if (clientDocs.length === 0) {
    console.log('No documents for this client. Check the client id.');
    return 1;
  }

  const del: Doc[] = [];
  const unknown: Doc[] = [];
  // Bank-month uploads (statement / receipts) are bookkeeping documents even when no category was saved
  const isFiBu = (d: Doc): boolean =>
    d.category === '01_FiBu' ||
    ['Kontoauszug', 'Bankbelege', 'Kassebelege'].includes(String((d as any).uploadSlot || '')) ||
    ['statement', 'bank', 'kasse'].includes(String((d as any).paymentChannel || ''));
  for (const d of clientDocs) {
    if (fileFilter) {
      // --file never touches Stammdaten / contracts / payroll: only bookkeeping (bank / receipt) documents
      if (!isFiBu(d)) continue;
      if (String((d as any).original_filename || '').toLowerCase().includes(fileFilter)) {
        console.log(`  match: ${(d as any).original_filename} | month=${docMonth(d) || '?'} | category=${d.category || '-'}`);
        del.push(d);
      }
      continue;
    }
    if (!isFiBu(d)) {
      const mkOther = docMonth(d);
      if (mkOther && isDeleteMonth(mkOther)) console.log(`  (kept, not bookkeeping: ${(d as any).original_filename} | category=${d.category || '-'})`);
      continue;
    }
    const mk = docMonth(d);
    if (!mk) unknown.push(d);
    else if (isDeleteMonth(mk)) del.push(d);
  }
  const delIds = new Set(del.map((d) => d.id));
  const keptDocs = docs.filter((d) => !delIds.has(d.id));
  const keptPaths = new Set(keptDocs.map((d) => d.file_path && path.resolve(d.file_path)).filter(Boolean) as string[]);
  const delChecksums = new Set(del.map((d) => d.file_checksum).filter(Boolean) as string[]);
  const keptChecksums = new Set(keptDocs.map((d) => d.file_checksum).filter(Boolean) as string[]);
  const delMonths = new Set(del.map((d) => docMonth(d)!).filter(Boolean));

  console.log(`Documents to delete: ${del.length}`);
  for (const d of del) console.log(`  - ${docMonth(d)}  ${d.is_duplicate ? '[dup] ' : ''}${d.original_filename}  (${d.id})`);
  if (unknown.length) {
    console.log(`\nNOT deleted (month unknown): ${unknown.length}`);
    for (const d of unknown) console.log(`  ? ${d.original_filename}  (${d.id})`);
  }

  // Other stores: keys of this client for months that are not kept
  // --file: other stores only for the months of the matched files (never "all months")
  const notKeptMonth = (mk: string) => (fileFilter ? delMonths.has(mk) : isDeleteMonth(mk));
  const beleg = readJson(FILES.beleg, { indexedFiles: {}, records: [] });
  const belegDel = (beleg.records || []).filter(
    (r: any) =>
      r.client_id === clientId &&
      (delIds.has(r.document_id) ||
        (r.source_checksum && delChecksums.has(r.source_checksum) && !keptChecksums.has(r.source_checksum)) ||
        notKeptMonth(`${r.year}-${pad(Number(r.month))}`))
  );
  const indexedDel = Object.keys(beleg.indexedFiles || {}).filter((k) => {
    if (!k.startsWith(`${clientId}|`)) return false;
    const cs = k.split('|').pop() || '';
    return delChecksums.has(cs) && !keptChecksums.has(cs);
  });

  const monthKeyed = (file: string, keyMonth: (k: string) => string | null) => {
    const all = readJson(file, {});
    const keys = Object.keys(all).filter((k) => {
      const mk = keyMonth(k);
      return mk !== null && notKeptMonth(mk);
    });
    return { all, keys };
  };
  const pipeKey = (k: string) => {
    const m = new RegExp(`^${clientId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\|(\\d{4}-\\d{2})`).exec(k);
    return m ? m[1] : null;
  };
  const resolutions = monthKeyed(FILES.resolutions, pipeKey);
  const answers = monthKeyed(FILES.answers, pipeKey);
  const submissions = monthKeyed(FILES.submissions, pipeKey);
  const locks = monthKeyed(FILES.locks, (k) => {
    const m = /^(.*)__(\d{4})_(\d{2})$/.exec(k);
    return m && m[1] === clientId.toLowerCase() ? `${m[2]}-${m[3]}` : null;
  });
  const workflow = monthKeyed(FILES.workflow, (k) => pipeKey(k.startsWith('pw|') ? k.slice(3) : k));
  const aiCache = readJson(FILES.aiCache, {});
  const aiDel = Object.keys(aiCache).filter((k) => delChecksums.has(k) && !keptChecksums.has(k));

  console.log(`\nBeleg index records: ${belegDel.length} (+${indexedDel.length} index keys)`);
  console.log(`Review resolutions: ${resolutions.keys.length} month(s)  ${resolutions.keys.join(', ')}`);
  console.log(`Client bank answers: ${answers.keys.length}  submissions: ${submissions.keys.length}`);
  console.log(`Month locks: ${locks.keys.length}  workflow entries: ${workflow.keys.length}  AI cache: ${aiDel.length}`);
  console.log(`Months affected: ${[...delMonths].sort().join(', ') || '-'}`);
  if (dropAccount) console.log(`Bank account to delete: ${dropAccount}`);
  const fileTargets = del.filter((d) => {
    const fp = d.file_path ? path.resolve(d.file_path) : '';
    return fp && !keptPaths.has(fp) && isInside(fp, VAULT) && fs.existsSync(fp);
  });
  const outside = del.filter((d) => d.file_path && !isInside(path.resolve(d.file_path), VAULT));
  console.log(`PDF files to delete: ${fileTargets.length}${outside.length ? `  (${outside.length} outside the vault -> NOT deleted)` : ''}`);

  if (!APPLY) {
    console.log('\nDry run only. Add --apply to delete.');
    return 0;
  }

  // 1. Backup of all JSON stores
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = path.join(STORAGE, 'backups', `purge_${clientId}_${stamp}`);
  fs.mkdirSync(backupDir, { recursive: true });
  for (const [name, file] of Object.entries(FILES)) {
    if (fs.existsSync(file)) fs.copyFileSync(file, path.join(backupDir, `${name}_${path.basename(file)}`));
  }
  console.log(`\nBackup: ${backupDir}`);

  // 2. PDF files (only inside the vault, only if no kept document uses the same file)
  let filesDeleted = 0;
  for (const d of del) {
    const fp = d.file_path ? path.resolve(d.file_path) : '';
    if (!fp || keptPaths.has(fp) || !isInside(fp, VAULT) || !fs.existsSync(fp)) continue;
    fs.unlinkSync(fp);
    filesDeleted++;
  }
  console.log(`PDF files deleted: ${filesDeleted}`);

  // 3. JSON stores
  writeJson(FILES.db, keptDocs);
  const belegDelSet = new Set(belegDel);
  beleg.records = (beleg.records || []).filter((r: any) => !belegDelSet.has(r));
  for (const k of indexedDel) delete beleg.indexedFiles[k];
  writeJson(FILES.beleg, beleg);
  for (const [file, s] of [
    [FILES.resolutions, resolutions],
    [FILES.answers, answers],
    [FILES.submissions, submissions],
    [FILES.locks, locks],
    [FILES.workflow, workflow],
  ] as const) {
    if (s.keys.length === 0) continue;
    for (const k of s.keys) delete s.all[k];
    writeJson(file, s.all);
  }
  if (aiDel.length) {
    for (const k of aiDel) delete aiCache[k];
    writeJson(FILES.aiCache, aiCache, false);
  }
  console.log('JSON stores updated.');

  // 4. PostgreSQL
  const ids = [...delIds];
  if (ids.length) {
    for (const sql of [
      'DELETE FROM validation_issues WHERE document_id = ANY($1)',
      'DELETE FROM extracted_data WHERE document_id = ANY($1)',
      'DELETE FROM documents WHERE id = ANY($1)',
    ]) {
      try {
        const r = await pool.query(sql, [ids]);
        console.log(`${sql.split(' WHERE')[0]}: ${r.rowCount}`);
      } catch (e) {
        console.warn(`PostgreSQL note (${sql.split(' ')[2]}): ${(e as Error).message}`);
      }
    }
  }
  if (dropAccount) {
    const r = await pool.query('DELETE FROM bank_accounts WHERE id = $1 AND client_id = $2 RETURNING id', [dropAccount, clientId]);
    console.log(r.rowCount ? `Bank account ${dropAccount} deleted.` : `Bank account ${dropAccount} NOT found for this client.`);
  }

  console.log('\nDone. Start the backend again: pm2 start fintax-backend');
  return 0;
}

main()
  .then((code) => pool.end().finally(() => process.exit(code)))
  .catch((e) => {
    console.error('ERROR:', e.message);
    pool.end().finally(() => process.exit(1));
  });
