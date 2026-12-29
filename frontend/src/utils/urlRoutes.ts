import type { ClientTabType, AdminTabType } from '../components/Sidebar';
import type { UserRole } from '../context/AuthContext';

/**
 * URL <-> screen mapping (no router library): every portal tab gets its own path,
 * so refresh, browser Back/Forward and shared links work.
 *   /mandant/<tab>   Client portal
 *   /kanzlei/<tab>   Staff (Kanzlei) portal
 *   /admin/<tab>     Admin portal (e.g. /admin/clients, /admin/clients/100)
 */
export type StaffTabType = 'INVOICES' | 'BANK' | 'CORR' | 'PAYROLL' | 'VAULT';

export const PORTAL_SLUG: Record<UserRole, string> = { CLIENT: 'mandant', STAFF: 'kanzlei', ADMIN: 'admin', SUPERADMIN: 'superadmin' };

export const CLIENT_TAB_SLUG: Record<ClientTabType, string> = {
  OVERVIEW: 'overview',
  FORMATION: 'formation',
  ACCOUNTING: 'accounting',
  PAYROLL: 'payroll',
  CORRESPONDENCE: 'correspondence',
  VAULT: 'vault',
};

export const STAFF_TAB_SLUG: Record<StaffTabType, string> = {
  INVOICES: 'invoices',
  BANK: 'bank',
  CORR: 'correspondence',
  PAYROLL: 'payroll',
  VAULT: 'vault',
};

export const ADMIN_TAB_SLUG: Record<AdminTabType, string> = {
  CLIENT_OVERVIEW: 'clients',
  CLIENT_IMPORT: 'client-import',
  TODOS: 'todos',
  CRM: 'crm',
  CALENDAR: 'calendar',
  CONTRACTS: 'contracts',
  CORRESPONDENCE: 'correspondence',
  BOOKKEEPING: 'bookkeeping',
  PAYROLL: 'payroll',
  USERS: 'users',
  ASSIGNMENTS: 'assignments',
  DELETIONS: 'deletions',
  FOLDERS: 'folders',
  AUDIT: 'audit',
  INVOICES: 'invoices',
  COMPANY_DETAILS: 'company-details',
  MESSAGES: 'messages',
};

function invert<K extends string>(map: Record<K, string>): Record<string, K> {
  const out: Record<string, K> = {};
  (Object.keys(map) as K[]).forEach((k) => {
    out[map[k]] = k;
  });
  return out;
}

const CLIENT_BY_SLUG = invert(CLIENT_TAB_SLUG);
const STAFF_BY_SLUG = invert(STAFF_TAB_SLUG);
const ADMIN_BY_SLUG = invert(ADMIN_TAB_SLUG);

export interface ParsedRoute {
  portal: UserRole;
  clientTab?: ClientTabType;
  staffTab?: StaffTabType;
  adminTab?: AdminTabType;
  /** e.g. client number in /admin/clients/<no> */
  detail?: string;
}

export function parseRoute(pathname: string): ParsedRoute | null {
  const parts = pathname.split('/').filter(Boolean).map((p) => decodeURIComponent(p));
  if (parts.length === 0) return null;
  const [portalSlug, tabSlug, detail] = parts;
  if (portalSlug === PORTAL_SLUG.CLIENT) {
    return { portal: 'CLIENT', clientTab: (tabSlug && CLIENT_BY_SLUG[tabSlug]) || 'OVERVIEW' };
  }
  if (portalSlug === PORTAL_SLUG.STAFF) {
    // old staff console links: open the matching admin-portal screen (staff use the admin portal now)
    const old: Record<string, AdminTabType> = { invoices: 'BOOKKEEPING', bank: 'BOOKKEEPING', correspondence: 'CORRESPONDENCE', payroll: 'PAYROLL', vault: 'CLIENT_OVERVIEW' };
    void STAFF_BY_SLUG;
    return { portal: 'ADMIN', adminTab: (tabSlug && (old[tabSlug] || ADMIN_BY_SLUG[tabSlug])) || 'CLIENT_OVERVIEW', detail };
  }
  if (portalSlug === PORTAL_SLUG.SUPERADMIN) {
    return { portal: 'SUPERADMIN' };
  }
  if (portalSlug === PORTAL_SLUG.ADMIN) {
    return { portal: 'ADMIN', adminTab: (tabSlug && ADMIN_BY_SLUG[tabSlug]) || 'CLIENT_OVERVIEW', detail };
  }
  return null;
}

export function buildPath(
  portal: UserRole,
  tabs: { clientTab: ClientTabType | string; staffTab: StaffTabType; adminTab: AdminTabType }
): string {
  if (portal === 'CLIENT') {
    const slug = CLIENT_TAB_SLUG[tabs.clientTab as ClientTabType] || CLIENT_TAB_SLUG.OVERVIEW;
    return `/${PORTAL_SLUG.CLIENT}/${slug}`;
  }
  if (portal === 'STAFF') return `/${PORTAL_SLUG.STAFF}/${STAFF_TAB_SLUG[tabs.staffTab] || STAFF_TAB_SLUG.INVOICES}`;
  if (portal === 'SUPERADMIN') return `/${PORTAL_SLUG.SUPERADMIN}`;
  return `/${PORTAL_SLUG.ADMIN}/${ADMIN_TAB_SLUG[tabs.adminTab] || ADMIN_TAB_SLUG.CLIENT_OVERVIEW}`;
}

/** Which portals a logged-in role may open (same rule as the Sidebar portal switcher). */
export function canOpenPortal(role: UserRole | undefined, portal: UserRole): boolean {
  if (!role) return false;
  // super admin: only its own portal (admin list); admins never open the super admin portal
  if (role === 'SUPERADMIN' || portal === 'SUPERADMIN') return role === 'SUPERADMIN' && portal === 'SUPERADMIN';
  if (role === 'ADMIN') return true;
  // staff: the admin portal (only assigned clients; admin-only screens are hidden and closed on the server)
  if (role === 'STAFF') return portal === 'ADMIN' || portal === 'STAFF' || portal === 'CLIENT';
  return portal === 'CLIENT';
}
