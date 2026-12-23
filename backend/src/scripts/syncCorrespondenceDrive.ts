/**
 * Copy already uploaded correspondence letters (00_Schriftverkehr) into the clients' Google Drive folders.
 * Needed once for letters uploaded before the app upload synced to Drive. Copies only; deletes nothing.
 *
 *   cd /www/wwwroot/fintax/backend
 *   node dist/scripts/syncCorrespondenceDrive.js [client_id]
 */
import fs from 'fs';
import { pool } from '../services/pgClient.js';
import { dbService } from '../services/dbService.js';
import { clientFolderService } from '../services/clientFolderService.js';
import { googleDriveService } from '../services/googleDriveService.js';

async function main(): Promise<number> {
  const onlyClient = String(process.argv[2] || '').trim();
  const docs = dbService
    .getAll()
    .filter((d: any) => d.category === '00_Schriftverkehr' && (!onlyClient || d.client_id === onlyClient));
  console.log(`Correspondence files: ${docs.length}${onlyClient ? ` (client ${onlyClient})` : ''}`);
  const names = new Map<string, string>();
  let ok = 0;
  for (const d of docs as any[]) {
    if (!d.file_path || !fs.existsSync(d.file_path)) {
      console.log(`- skipped (file missing): ${d.original_filename}`);
      continue;
    }
    let clientName = names.get(d.client_id);
    if (!clientName) {
      clientName = d.client_id;
      const r = await pool.query('SELECT name, client_number FROM users WHERE id = $1 LIMIT 1', [d.client_id]).catch(() => null);
      if (r && r.rows.length && r.rows[0].name) {
        clientName = clientFolderService.registerClientName(d.client_id, r.rows[0].name, r.rows[0].client_number);
      }
      names.set(d.client_id, clientName!);
    }
    const out = googleDriveService.syncDocument(d.file_path, d.original_filename, '00_Schriftverkehr', clientName!, undefined, d.sub_types);
    if (out) ok++;
    console.log(`- ${d.original_filename} -> ${out || 'NOT synced (Drive folder not found?)'}`);
  }
  console.log(`Done: ${ok}/${docs.length} copied to Google Drive.`);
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
