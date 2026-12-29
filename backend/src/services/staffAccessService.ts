import { pool } from './pgClient.js';
import { tenantService } from './tenantService.js';

/**
 * Which clients a STAFF user may see.
 *
 * The admin assigns clients to staff (table staff_assignments, managed in User Management).
 * A STAFF user only sees and changes the clients assigned to it – everywhere in the API
 * (see the access guard in server.ts). ADMIN users are not limited by this.
 *
 * The assignments are kept in memory and read again every 30 s, and at once after a change.
 */

let byStaff = new Map<string, Set<string>>();
let loaded = false;
let loading: Promise<void> | null = null;
let timer: NodeJS.Timeout | null = null;

async function readAll(): Promise<void> {
  const r = await pool.query(`SELECT staff_user_id, client_user_id FROM staff_assignments`);
  const next = new Map<string, Set<string>>();
  for (const row of r.rows) {
    const s = String(row.staff_user_id || '');
    const c = String(row.client_user_id || '');
    if (!s || !c) continue;
    if (!next.has(s)) next.set(s, new Set());
    next.get(s)!.add(c);
  }
  byStaff = next;
  loaded = true;
}

export const staffAccessService = {
  async init(): Promise<void> {
    await this.reload();
    if (!timer) {
      timer = setInterval(() => {
        this.reload().catch(() => {});
      }, 30_000);
      timer.unref?.();
    }
  },

  async reload(): Promise<void> {
    if (loading) return loading;
    loading = readAll()
      .catch((e: any) => {
        // table not there yet (created by adminService.initTables) or DB down: keep the old list
        if (!loaded) console.warn('[StaffAccess] assignments not loaded yet:', e?.message || e);
      })
      .finally(() => {
        loading = null;
      });
    return loading;
  },

  isLoaded(): boolean {
    return loaded;
  },

  /** Client user ids assigned to a staff user (empty set when none). */
  clientsOf(staffUserId: string): Set<string> {
    return byStaff.get(String(staffUserId)) || new Set();
  },

  /**
   * May this STAFF user see the client? The client can be given by user id or client number.
   * Unknown clients (not in the users table) are never visible to staff.
   */
  staffMaySee(staffUserId: string, clientIdOrNumber?: string | null): boolean {
    const key = String(clientIdOrNumber || '').trim();
    if (!key) return false;
    const id = tenantService.clientUserIdOf(key);
    if (!id) return false;
    return this.clientsOf(staffUserId).has(id);
  },
};
