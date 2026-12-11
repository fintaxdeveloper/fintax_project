import fs from 'fs';
import path from 'path';
import { pool } from './pgClient.js';
import { getStorageDir } from './envConfig.js';
import { googleDriveService } from './googleDriveService.js';
import { clientFolderService } from './clientFolderService.js';
import { clientOverviewService } from './clientOverviewService.js';

/**
 * Google Drive -> FinTax: a client whose folder was deleted in Google Drive is deleted in FinTax too.
 *
 * The server script gdrive-sync.sh (cron, every minute) writes:
 *   gdrive-missing.txt     – client folders that were on Drive and have been deleted there
 *   gdrive-remote-dirs.txt – the folders that are on Drive right now
 * and never uploads a "missing" folder again.
 *
 * This watcher deletes the matching FinTax client with the normal "delete client" function
 * (backup of database rows + documents first). Safety:
 *   - only when GDRIVE_DELETE_SYNC=on
 *   - only folders "<client no>_<name>" that belong to a CLIENT created with a Drive folder
 *   - not when another Drive folder starts with the same client number (folder was renamed)
 *   - a folder must be missing in 2 checks in a row
 *   - at most GDRIVE_DELETE_MAX_PER_RUN clients per check (default 3); more -> nothing is deleted
 *   - protected client numbers (GDRIVE_DELETE_PROTECTED, default "01" = test client) are never deleted
 */

const CHECK_INTERVAL_MS = 2 * 60 * 1000;

function enabled(): boolean {
  return ['on', 'true', '1', 'yes'].includes(String(process.env.GDRIVE_DELETE_SYNC || '').trim().toLowerCase());
}
function stateDir(): string {
  return String(process.env.GDRIVE_SYNC_STATE_DIR || '/www/fintax-scripts').trim();
}
function maxPerRun(): number {
  const n = parseInt(String(process.env.GDRIVE_DELETE_MAX_PER_RUN || ''), 10);
  return Number.isFinite(n) && n > 0 ? n : 3;
}
function protectedNumbers(): Set<string> {
  const raw = process.env.GDRIVE_DELETE_PROTECTED !== undefined ? String(process.env.GDRIVE_DELETE_PROTECTED) : '01';
  return new Set(raw.split(',').map((x) => x.trim()).filter(Boolean));
}

function readLines(file: string): string[] | null {
  try {
    if (!fs.existsSync(file)) return null;
    return fs
      .readFileSync(file, 'utf-8')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
  } catch {
    return null;
  }
}

interface WatcherState {
  /** folder name -> number of checks in a row it was missing */
  pending: Record<string, number>;
  /** folders already handled (client deleted or not a client) */
  handled: Record<string, string>;
}

function stateFile(): string {
  return path.join(getStorageDir(), 'gdrive_deletion_state.json');
}
function loadState(): WatcherState {
  try {
    const raw = JSON.parse(fs.readFileSync(stateFile(), 'utf-8'));
    return { pending: raw?.pending || {}, handled: raw?.handled || {} };
  } catch {
    return { pending: {}, handled: {} };
  }
}
function saveState(s: WatcherState): void {
  try {
    fs.mkdirSync(path.dirname(stateFile()), { recursive: true });
    fs.writeFileSync(stateFile(), JSON.stringify(s, null, 2), 'utf-8');
  } catch (err: any) {
    console.warn('[Drive Delete Sync] state not saved:', err?.message || err);
  }
}

let running = false;

async function checkOnce(): Promise<void> {
  if (running || !enabled()) return;
  running = true;
  try {
    const dir = stateDir();
    const missingFile = path.join(dir, 'gdrive-missing.txt');
    const remoteFile = path.join(dir, 'gdrive-remote-dirs.txt');
    // The sync script must be running: its files must be fresh (< 10 minutes)
    for (const f of [missingFile, remoteFile]) {
      const st = fs.existsSync(f) ? fs.statSync(f) : null;
      if (!st || Date.now() - st.mtimeMs > 10 * 60 * 1000) return;
    }
    const missing = readLines(missingFile);
    const remote = readLines(remoteFile);
    if (!missing || !remote || remote.length === 0) return;

    const state = loadState();
    const missingSet = new Set(missing);
    // forget folders that are back on Drive (restored from the bin)
    for (const name of Object.keys(state.pending)) if (!missingSet.has(name)) delete state.pending[name];
    for (const name of Object.keys(state.handled)) if (remote.includes(name)) delete state.handled[name];

    const protectedNos = protectedNumbers();
    const ready: { name: string; id: string; no: string }[] = [];

    for (const name of missing) {
      if (state.handled[name]) continue;
      const m = /^([0-9A-Za-z]+)_/.exec(name);
      if (!m) {
        state.handled[name] = 'not a client folder';
        continue;
      }
      const no = m[1];
      if (protectedNos.has(no)) {
        state.handled[name] = 'protected client number – not deleted';
        console.log(`[Drive Delete Sync] "${name}" deleted on Drive, client ${no} is protected – FinTax client kept.`);
        continue;
      }
      // renamed on Drive? (another folder with the same client number exists)
      if (remote.some((r) => r !== name && r.startsWith(`${no}_`))) continue;

      const res = await pool.query(
        `SELECT id, name, client_number FROM users
         WHERE role = 'CLIENT' AND drive_folder IS NOT FALSE AND TRIM(client_number) = $1`,
        [no]
      );
      const nameLc = name.toLowerCase();
      const user = res.rows.find((u: any) => {
        const candidates = [
          googleDriveService.formatClientNameWithNumber(String(u.name || ''), String(u.client_number || '').trim()),
          clientFolderService.resolveClientFolderName(String(u.id)),
        ];
        return candidates.some((c) => String(c || '').toLowerCase() === nameLc);
      });
      if (!user) {
        state.handled[name] = 'no FinTax client with this folder';
        continue;
      }
      state.pending[name] = (state.pending[name] || 0) + 1;
      if (state.pending[name] >= 2) ready.push({ name, id: String(user.id), no });
    }

    if (ready.length > maxPerRun()) {
      console.warn(
        `[Drive Delete Sync] ${ready.length} client folders deleted on Drive at once – NOTHING deleted in FinTax (limit ${maxPerRun()}). ` +
          `Check Drive; delete these clients in the admin if intended: ${ready.map((r) => r.name).join(', ')}`
      );
      saveState(state);
      return;
    }

    for (const r of ready) {
      try {
        const result = await clientOverviewService.deleteClientCompletely(r.id, r.no, {});
        if (result.ok) {
          state.handled[r.name] = `client deleted ${new Date().toISOString()}`;
          delete state.pending[r.name];
          console.log(`[Drive Delete Sync] "${r.name}" was deleted in Google Drive -> FinTax client deleted (backup kept).`);
        } else {
          console.warn(`[Drive Delete Sync] "${r.name}": ${result.error}`);
        }
      } catch (err: any) {
        console.error(`[Drive Delete Sync] "${r.name}" failed:`, err?.message || err);
      }
    }
    saveState(state);
  } catch (err: any) {
    console.warn('[Drive Delete Sync] check failed:', err?.message || err);
  } finally {
    running = false;
  }
}

export const driveDeletionWatcher = {
  start(): void {
    if (!enabled()) {
      console.log('[Drive Delete Sync] off (set GDRIVE_DELETE_SYNC=on to delete clients whose Drive folder was deleted).');
      return;
    }
    console.log(`[Drive Delete Sync] on – checking ${stateDir()} every ${CHECK_INTERVAL_MS / 60000} min.`);
    setTimeout(() => void checkOnce(), 30 * 1000);
    setInterval(() => void checkOnce(), CHECK_INTERVAL_MS);
  },
  checkOnce,
};
