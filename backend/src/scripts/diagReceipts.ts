/**
 * READ-ONLY check: where did a client's uploaded receipts go?
 *
 *   cd /www/wwwroot/fintax/backend
 *   node dist/scripts/diagReceipts.js <client number or id> [YYYY-MM]
 *
 * Prints the client's latest uploads (status, slot, processing) and, per uploaded file, the
 * Beleg-index records (year/month, type, cash?) -> why they show / don't show under Bank > Receipts.
 * Changes nothing. Prints no amounts of other clients.
 */
import { pool } from '../services/pgClient.js';
import { dbService } from '../services/dbService.js';
import { belegIndexService } from '../services/belegIndexService.js';

const RECEIPT_TYPES = new Set(['RECEIPT', 'SUPPLIER_INVOICE', 'QA24_PURCHASE', 'QA24_SALE', 'OTHER']);

async function main(): Promise<number> {
  const key = String(process.argv[2] || '').trim();
  const ym = String(process.argv[3] || '').trim();
  if (!key) {
    console.log('Usage: node dist/scripts/diagReceipts.js <client number or id> [YYYY-MM]');
    return 1;
  }
  const r = await pool.query(
    `SELECT id, name, client_number FROM users WHERE role = 'CLIENT' AND (id = $1 OR TRIM(client_number) = $1)`,
    [key]
  );
  if (!r.rows.length) {
    console.log(`No client with number/id "${key}".`);
    return 1;
  }
  const c = r.rows[0];
  console.log(`Client: ${c.name} | KdNr ${c.client_number} | id ${c.id}`);

  const docs = dbService
    .getAll()
    .filter((d: any) => d.client_id === c.id)
    .sort((a: any, b: any) => String(b.uploaded_at || '').localeCompare(String(a.uploaded_at || '')))
    .slice(0, 15);
  console.log(`\nLatest ${docs.length} uploads (newest first):`);
  for (const d of docs as any[]) {
    console.log(
      `- ${String(d.uploaded_at || '').slice(0, 16)} | ${d.original_filename} | slot=${d.uploadSlot || '-'} | channel=${d.paymentChannel || '-'} | status=${d.status} | processing=${d.processing_status || '-'}${d.processing_error ? ` (${String(d.processing_error).slice(0, 80)})` : ''}`
    );
  }

  // Beleg index: all records of this client, grouped per source file
  const all = belegIndexService.getClientIndex(c.id, 2100, 1, 2100 * 12);
  const byFile = new Map<string, any[]>();
  for (const rec of all as any[]) {
    const k = String(rec.source_file || '?');
    if (!byFile.has(k)) byFile.set(k, []);
    byFile.get(k)!.push(rec);
  }
  console.log(`\nBeleg index: ${all.length} record(s) in ${byFile.size} file(s)`);
  for (const [file, recs] of byFile) {
    const groups = new Map<string, number>();
    for (const rec of recs) {
      const bank = RECEIPT_TYPES.has(rec.type) && !(rec.paidCash || rec.paidBy === 'bar');
      const g = `${rec.year}-${String(rec.month).padStart(2, '0')} ${rec.type}${rec.paidCash || rec.paidBy === 'bar' ? ' CASH(Kasse)' : ''}${bank ? '' : ' -> not in Bank receipts'}`;
      groups.set(g, (groups.get(g) || 0) + 1);
    }
    console.log(`* ${file}`);
    for (const [g, n] of groups) console.log(`    ${n} x ${g}`);
  }

  if (/^\d{4}-\d{2}$/.test(ym)) {
    const [y, m] = ym.split('-').map(Number);
    const shown = (all as any[]).filter(
      (rec) => rec.year === y && rec.month === m && RECEIPT_TYPES.has(rec.type) && !(rec.paidCash || rec.paidBy === 'bar')
    );
    console.log(`\nBank receipts for ${ym} (what the Receipts tab should show): ${shown.length}`);
  }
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
