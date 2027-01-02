/**
 * Finds the demo contracts that older versions created by themselves for every client (audit #6).
 *
 *   cd /www/wwwroot/fintax/backend
 *   node dist/scripts/demoContracts.js            -> only LISTS them (changes nothing)
 *   node dist/scripts/demoContracts.js --delete   -> saves a backup file first, then deletes only these rows
 *
 * A row counts as demo only if ALL match: id "ctr_<timestamp>_<1-5>" (real contracts have a random ending),
 * one of the 5 demo titles with its demo amount, no uploaded contract file and no notes.
 */
import fs from 'fs';
import path from 'path';
import { pool } from '../services/pgClient.js';

const DEMO: Array<{ title: string; amount: number }> = [
  { title: 'Hausverwaltung Main GmbH', amount: 1650 },
  { title: 'Küchentechnik Leasing AG', amount: 389 },
  { title: 'Gastro Versicherung AG', amount: 1104 },
  { title: 'Telekom', amount: 59.9 },
  { title: 'Kassensystem Cloud', amount: 49 },
];

async function main(): Promise<number> {
  const doDelete = process.argv.includes('--delete');
  const r = await pool.query(
    `SELECT c.*, u.name AS client_name, u.client_number
       FROM client_contracts c
       LEFT JOIN users u ON u.id = c.client_id
      WHERE c.id ~ '^ctr_[0-9]{10,}_[1-5]$'
        AND (c.document_filename IS NULL OR c.document_filename = '')
        AND (c.notes IS NULL OR c.notes = '')
      ORDER BY u.client_number, c.id`
  );
  const rows = r.rows.filter((row: any) =>
    DEMO.some((d) => d.title === row.title && Math.abs(Number(row.amount) - d.amount) < 0.005)
  );
  if (!rows.length) {
    console.log('No demo contracts found. Nothing to do.');
    return 0;
  }
  const perClient = new Map<string, any[]>();
  for (const row of rows) {
    const k = `${row.client_name || '?'} | KdNr ${row.client_number || '-'} | ${row.client_id}`;
    if (!perClient.has(k)) perClient.set(k, []);
    perClient.get(k)!.push(row);
  }
  console.log(`Demo contracts found: ${rows.length} in ${perClient.size} client(s)`);
  for (const [k, list] of perClient) {
    console.log(`* ${k}`);
    for (const row of list) console.log(`    - ${row.title} (${Number(row.amount).toFixed(2)} EUR, ${row.rhythm})`);
  }

  if (!doDelete) {
    console.log('\nNothing changed. To remove exactly these rows run again with --delete (a backup is written first).');
    return 0;
  }

  // Backup outside the git folder (client data never goes to GitHub)
  const dir = fs.existsSync('/www/fintax-trash') ? '/www/fintax-trash' : path.resolve(process.cwd(), '..', '..', 'fintax-backups');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `demo_contracts_${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(file, JSON.stringify(rows, null, 2), 'utf8');
  console.log(`\nBackup written: ${file}`);

  const ids = rows.map((row: any) => row.id);
  const del = await pool.query('DELETE FROM client_contracts WHERE id = ANY($1::text[])', [ids]);
  console.log(`Deleted ${del.rowCount} demo contract(s).`);
  return 0;
}

main()
  .then((code) => pool.end().then(() => process.exit(code)))
  .catch((err) => {
    console.error('Error:', err?.message || err);
    pool.end().finally(() => process.exit(1));
  });
