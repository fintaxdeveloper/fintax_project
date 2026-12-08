/**
 * Legal form per client from the company master data (client app "Firmendetails" / admin Company details).
 * Kept in memory so the (synchronous) SKR03 export rules can use it:
 *   GmbH / UG  → never 1800/1890 (Privat), use 0730 Gesellschafter-Verrechnung
 *   Sole proprietorship (Einzelunternehmen) → 1800 / 1890
 * Only SUBMITTED / VERIFIED master data counts (a draft may still carry the form default).
 */
export type RegistryLegalForm = 'gmbh' | 'einzel';

const registry = new Map<string, RegistryLegalForm>();

export const legalFormRegistry = {
  set(clientId: string, legalForm: string, status?: string): void {
    if (!clientId) return;
    const st = String(status || '').toUpperCase();
    if (st && st !== 'SUBMITTED' && st !== 'VERIFIED') return;
    const lf = String(legalForm || '').toLowerCase();
    if (/sole|einzel|free|freiberuf/.test(lf)) registry.set(clientId, 'einzel');
    else if (/gmbh|ug\b/.test(lf)) registry.set(clientId, 'gmbh');
  },
  get(clientId?: string): RegistryLegalForm | undefined {
    return clientId ? registry.get(clientId) : undefined;
  },
  size(): number {
    return registry.size;
  },
};
