import { AsyncLocalStorage } from 'async_hooks';
import { pool } from './pgClient.js';

/**
 * Multi-admin (tenant) separation.
 *
 * Every ADMIN owns a tenant (tenant_id = the admin's own user id). Staff and clients carry the
 * tenant_id of the admin they belong to. A SUPERADMIN has no tenant: it only lists and creates admins.
 *
 * Existing data stays where it is: on first start all existing staff and clients are given to the
 * main admin (admin@fintax.de, else the oldest admin). A client id that is not in the users table
 * (old demo / storage-only ids) also counts as the main admin's, so the main admin loses nothing.
 */

type Role = 'CLIENT' | 'STAFF' | 'ADMIN' | 'SUPERADMIN';

interface UserTenantRow {
  id: string;
  role: Role;
  tenant_id: string | null;
  client_number: string | null;
}

let byId = new Map<string, UserTenantRow>();
let byClientNumber = new Map<string, UserTenantRow>();
let defaultTenantId: string | null = null;
let loaded = false;
let migrated = false;
let refreshTimer: NodeJS.Timeout | null = null;

/** Tenant of the request that is running (used when new users are created). */
export const tenantContext = new AsyncLocalStorage<{ tenantId: string | null }>();

export function currentTenantId(): string | null {
  return tenantContext.getStore()?.tenantId ?? null;
}

async function migrate(): Promise<void> {
  if (migrated) return;
  await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS tenant_id VARCHAR(64)`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_users_tenant ON users(tenant_id)`);
  migrated = true;
}

/** Gives every user without a tenant one: an admin its own, staff/clients the main admin's. */
async function assignMissingTenants(): Promise<void> {
  const main = await pool.query(
    `SELECT id FROM users WHERE role = 'ADMIN'
     ORDER BY (LOWER(TRIM(email)) = 'admin@fintax.de') DESC, created_at ASC NULLS LAST, id ASC LIMIT 1`
  );
  const mainId: string | null = main.rows[0]?.id || null;
  // Admins that were already there each get their own tenant.
  await pool.query(`UPDATE users SET tenant_id = id WHERE role = 'ADMIN' AND tenant_id IS NULL`);
  if (mainId) {
    const r = await pool.query(
      `UPDATE users SET tenant_id = $1 WHERE role IN ('STAFF', 'CLIENT') AND tenant_id IS NULL`,
      [mainId]
    );
    if (r.rowCount) console.log(`[Tenant] ${r.rowCount} staff/client account(s) given to the main admin ${mainId}`);
  }
  defaultTenantId = mainId;
}

export const tenantService = {
  async init(): Promise<void> {
    try {
      await migrate();
      await assignMissingTenants();
      await this.reload();
    } catch (e: any) {
      console.error('[Tenant] init failed (retry in 30 s):', e?.message || e);
    }
    if (!refreshTimer) {
      refreshTimer = setInterval(() => {
        (loaded ? this.reload() : this.init()).catch(() => {});
      }, 30_000);
      refreshTimer.unref?.();
    }
  },

  async reload(): Promise<void> {
    await migrate();
    const r = await pool.query(
      `SELECT id, UPPER(role) AS role, tenant_id, COALESCE(client_number, '') AS client_number FROM users`
    );
    const ids = new Map<string, UserTenantRow>();
    const nums = new Map<string, UserTenantRow>();
    for (const row of r.rows) {
      const u: UserTenantRow = { id: String(row.id), role: row.role, tenant_id: row.tenant_id || null, client_number: row.client_number || null };
      ids.set(u.id, u);
      if (u.client_number) nums.set(String(u.client_number).trim(), u);
    }
    byId = ids;
    byClientNumber = nums;
    if (!defaultTenantId) {
      const main = r.rows.find((x: any) => x.role === 'ADMIN' && x.tenant_id === x.id);
      defaultTenantId = main?.id || null;
    }
    loaded = true;
  },

  isLoaded(): boolean {
    return loaded;
  },

  defaultTenant(): string | null {
    return defaultTenantId;
  },

  /** Tenant of a signed-in staff/admin user (null for clients without one, super admin, unknown). */
  tenantOfUser(userId?: string | null): string | null {
    if (!userId) return null;
    const u = byId.get(String(userId));
    if (!u) return null;
    if (u.role === 'SUPERADMIN') return null;
    return u.tenant_id || (u.role === 'ADMIN' ? u.id : null);
  },

  /** Tenant a client (by id or client number) belongs to; unknown ids belong to the main admin. */
  tenantOfClient(clientIdOrNumber?: string | null): string | null {
    const key = String(clientIdOrNumber || '').trim();
    if (!key) return null;
    const u = byId.get(key) || byClientNumber.get(key);
    if (!u) return defaultTenantId;
    if (u.role === 'SUPERADMIN') return null;
    return u.tenant_id || (u.role === 'ADMIN' ? u.id : defaultTenantId);
  },

  /** User id of a client given by id or client number (null when it is not a known client). */
  clientUserIdOf(clientIdOrNumber?: string | null): string | null {
    const key = String(clientIdOrNumber || '').trim();
    if (!key) return null;
    const u = byId.get(key) || byClientNumber.get(key);
    return u && u.role === 'CLIENT' ? u.id : null;
  },

  roleOf(userId?: string | null): Role | null {
    return userId ? byId.get(String(userId))?.role || null : null;
  },

  /** May this staff/admin tenant see the client? */
  clientInTenant(tenantId: string | null, clientIdOrNumber?: string | null): boolean {
    if (!tenantId) return false;
    return this.tenantOfClient(clientIdOrNumber) === tenantId;
  },

  /** User ids (all roles) in a tenant. */
  usersOfTenant(tenantId: string | null): Set<string> {
    const out = new Set<string>();
    if (!tenantId) return out;
    for (const u of byId.values()) {
      if (u.role !== 'SUPERADMIN' && (u.tenant_id === tenantId || (u.role === 'ADMIN' && u.id === tenantId))) out.add(u.id);
    }
    return out;
  },

  /** Client ids (role CLIENT) in a tenant. */
  clientsOfTenant(tenantId: string | null): Set<string> {
    const out = new Set<string>();
    if (!tenantId) return out;
    for (const u of byId.values()) {
      if (u.role === 'CLIENT' && u.tenant_id === tenantId) out.add(u.id);
    }
    return out;
  },

  /** Admins (tenant owners) for the super admin list. */
  async listAdmins(): Promise<any[]> {
    await migrate();
    const r = await pool.query(
      `SELECT a.id, a.email, a.name, a.is_active, a.created_at,
              (SELECT COUNT(*) FROM users s WHERE s.tenant_id = a.id AND s.role = 'STAFF')::int AS staff_count,
              (SELECT COUNT(*) FROM users c WHERE c.tenant_id = a.id AND c.role = 'CLIENT')::int AS client_count
       FROM users a
       WHERE a.role = 'ADMIN' AND (a.tenant_id = a.id OR a.tenant_id IS NULL)
       ORDER BY a.created_at ASC NULLS LAST, a.email ASC`
    );
    return r.rows;
  },

  /**
   * Removes, one level deep, list entries that name a client of another admin
   * (`client_id` / `clientId` fields). Entries without a client field are kept.
   */
  scrub(tenantId: string | null, body: any): any {
    if (!tenantId) return body;
    return this.scrubWith((cid) => this.clientInTenant(tenantId, cid), body);
  },

  /** Like scrub(), with any rule for which clients may stay (used for staff: only assigned clients). */
  scrubWith(allowed: (clientId: string) => boolean, body: any): any {
    if (body == null) return body;
    const keep = (item: any) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) return true;
      const cid = item.client_id ?? item.clientId;
      if (cid === undefined || cid === null || cid === '') return true;
      return allowed(String(cid));
    };
    const filterArr = (arr: any[]) => arr.filter(keep);
    if (Array.isArray(body)) return filterArr(body);
    if (typeof body !== 'object' || Buffer.isBuffer(body)) return body;
    let changed = false;
    const out: any = { ...body };
    for (const [k, v] of Object.entries(body)) {
      if (Array.isArray(v)) {
        const f = filterArr(v);
        if (f.length !== v.length) {
          out[k] = f;
          changed = true;
        }
      } else if (v && typeof v === 'object' && !Buffer.isBuffer(v)) {
        // one more level: e.g. { data: { items: [...] } }
        let innerChanged = false;
        const inner: any = { ...(v as any) };
        for (const [k2, v2] of Object.entries(v as any)) {
          if (Array.isArray(v2)) {
            const f2 = filterArr(v2);
            if (f2.length !== v2.length) {
              inner[k2] = f2;
              innerChanged = true;
            }
          }
        }
        if (innerChanged) {
          out[k] = inner;
          changed = true;
        }
      }
    }
    return changed ? out : body;
  },
};
