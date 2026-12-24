import fs from 'fs';
import path from 'path';
import { BookingItem } from '../types/document.js';
import { clientRulesService } from './clientRulesService.js';
import { legalFormRegistry } from './legalFormRegistry.js';
import { OFFICIAL_SKR03_SACHKONTEN } from './datevExtfTemplates.js';
import { getStorageDir } from './envConfig.js';

export type Skr03FunctionCode = 'S' | 'AM' | 'AV' | 'F' | 'R' | 'V';

export interface Skr03AccountEntry {
  name: string;
  code: Skr03FunctionCode;
  /** All DATEV function codes of the account when it has more than one (e.g. 3736: S + AV). */
  codes?: Skr03FunctionCode[];
  /** true = account is in the official SKR03 chart (data/skr03_accounts.json, standard list). */
  standard?: boolean;
  /** Extra DATEV markers from the chart (K, U, UK), kept for information only. */
  flags?: string;
}

/** Where an account number comes from (used by the post-CSV account check). */
export type Skr03AccountStatus = 'personenkonto' | 'standard' | 'extended' | 'unknown';

function hasCode(info: Skr03AccountEntry | null | undefined, code: Skr03FunctionCode): boolean {
  if (!info) return false;
  if (info.code === code) return true;
  return Array.isArray(info.codes) && info.codes.includes(code);
}

/** DATEV BU keys: Vorsteuer (input VAT) and Umsatzsteuer (output VAT). */
const VORSTEUER_BU = new Set(['7', '8', '9']);
const UMSATZSTEUER_BU = new Set(['2', '3', '5']);

function accountClass(acc: string): number | null {
  return /^\d{4}$/.test(acc) ? parseInt(acc[0], 10) : null;
}

function isFinanzkonto(acc: string): boolean {
  if (!/^\d{4}$/.test(acc)) return false;
  const n = parseInt(acc, 10);
  return (n >= 1000 && n <= 1299) || n === 1360 || n === 1361;
}

export interface AutoPersonenkonto {
  konto: string; // 10000-69999 (Debitor) or 70000-99999 (Kreditor)
  name: string;
  kind: 'debitor' | 'kreditor';
  isCompany: boolean;
}

function resolveDataDir(): string {
  const candidates = [
    path.resolve(process.cwd(), 'data'),
    path.resolve(process.cwd(), 'backend/data'),
    path.resolve(process.cwd(), 'fintax_project-main/backend/data'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return candidates[0];
}

function resolveStorageDir(): string {
  return getStorageDir();
}


let baseChartCache: Record<string, Skr03AccountEntry> | null = null;
let officialMapCache: Map<string, string> | null = null;

function getOfficialMap(): Map<string, string> {
  if (!officialMapCache) {
    officialMapCache = new Map<string, string>(OFFICIAL_SKR03_SACHKONTEN || []);
  }
  return officialMapCache;
}

function loadBaseChart(): Record<string, Skr03AccountEntry> {
  if (baseChartCache) return baseChartCache;
  const chartFile = path.join(resolveDataDir(), 'skr03_accounts.json');
  try {
    if (fs.existsSync(chartFile)) {
      baseChartCache = JSON.parse(fs.readFileSync(chartFile, 'utf-8'));
      return baseChartCache!;
    }
  } catch (err) {
    console.warn('[Skr03AccountRules] Failed to load skr03_accounts.json:', err);
  }
  baseChartCache = {};
  return baseChartCache;
}

function loadClientOverrides(clientId?: string): Record<string, Skr03AccountEntry | string> {
  if (!clientId) return {};
  const safeId = clientId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const dataDir = resolveDataDir();
  const storageDir = resolveStorageDir();
  const candidateFiles = [
    path.join(dataDir, `skr03_accounts_${safeId}.json`),
    path.join(storageDir, 'rules', `skr03_${safeId}.json`),
    path.join(storageDir, 'rules', `${safeId}_accounts.json`),
  ];

  const merged: Record<string, Skr03AccountEntry | string> = {};
  const rules = clientRulesService.getRules(clientId);
  const settingsOverrides = (rules?.client_settings as any)?.account_overrides;
  if (settingsOverrides && typeof settingsOverrides === 'object') {
    Object.assign(merged, settingsOverrides);
  }

  for (const file of candidateFiles) {
    if (fs.existsSync(file)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'));
        if (parsed && typeof parsed === 'object') {
          Object.assign(merged, parsed);
        }
      } catch {
        // ignore invalid override file
      }
    }
  }
  return merged;
}

const clientPersonenkontenStore = new Map<string, Map<string, AutoPersonenkonto>>();

function loadClientPersonenkonten(clientId = 'default'): Map<string, AutoPersonenkonto> {
  const key = (clientId || 'default').toLowerCase();
  if (clientPersonenkontenStore.has(key)) {
    return clientPersonenkontenStore.get(key)!;
  }
  const map = new Map<string, AutoPersonenkonto>();
  const storageFile = path.join(resolveStorageDir(), `personenkonten_${key.replace(/[^a-z0-9_-]/g, '_')}.json`);
  try {
    if (fs.existsSync(storageFile)) {
      const arr = JSON.parse(fs.readFileSync(storageFile, 'utf-8')) as AutoPersonenkonto[];
      if (Array.isArray(arr)) {
        for (const entry of arr) {
          if (entry && entry.konto && entry.name) {
            map.set(normalizePartnerKey(entry.name, entry.kind), entry);
          }
        }
      }
    }
  } catch {
    // ignore
  }
  clientPersonenkontenStore.set(key, map);
  return map;
}

function saveClientPersonenkonten(clientId = 'default'): void {
  const key = (clientId || 'default').toLowerCase();
  const map = clientPersonenkontenStore.get(key);
  if (!map) return;
  const dir = resolveStorageDir();
  const storageFile = path.join(dir, `personenkonten_${key.replace(/[^a-z0-9_-]/g, '_')}.json`);
  try {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(storageFile, JSON.stringify(Array.from(map.values()), null, 2), 'utf-8');
  } catch {
    // ignore
  }
}

function normalizePartnerKey(name: string, kind: 'debitor' | 'kreditor'): string {
  const clean = (name || '')
    .toLowerCase()
    .replace(/[^a-zäöüß0-9]+/g, ' ')
    .trim();
  return `${kind}:${clean || 'unbekannt'}`;
}

export function extractPartnerNameFromBooking(item: BookingItem): string {
  const belegPartner = (item.matchedBeleg?.partner || '').trim();
  if (belegPartner && belegPartner.length >= 2) {
    return belegPartner.replace(/[;"\r\n]/g, '').trim();
  }
  const raw = (item.buchungstext || '').trim();
  if (!raw) return 'Geschäftspartner';
  const beforeDash = raw
    .split(/\s*[-–]\s*(?:Rechnungs?-?nummer|Rechnung|R\.?Nr|Kauf|Anzahlung|Restzahlung|Teilzahlung|Offene Rechnung|Auftrag|IBAN|SecureGo|Echtzeit|W[A-Z0-9]{16}|[A-HJ-NPR-Z0-9]{17})/i)[0]
    .replace(/\b(?:Offene Rechnung|Restbetrag|Teilzahlung|Baranteil)\b/gi, '')
    .replace(/[;"\r\n]/g, '')
    .trim();
  return (beforeDash.length >= 2 ? beforeDash : raw).slice(0, 50).trim();
}

export const skr03AccountRules = {
  /**
   * Look up account metadata (name + function code S/AM/AV/F/R/V) with per-client override support.
   */
  getAccountInfo(account: string, clientId?: string): Skr03AccountEntry | null {
    const raw = (account || '').trim();
    if (!raw) return null;
    const padded4 = raw.length < 4 && /^\d+$/.test(raw) ? raw.padStart(4, '0') : raw;

    // 5-digit Personenkonto (10000-69999 Debitor, 70000-99999 Kreditor)
    if (/^\d{5}$/.test(raw)) {
      const n = parseInt(raw, 10);
      if (n >= 10000 && n <= 69999) {
        return { name: `Debitor ${raw}`, code: 'F' };
      }
      if (n >= 70000 && n <= 99999) {
        return { name: `Kreditor ${raw}`, code: 'F' };
      }
    }

    const base = loadBaseChart();
    const overrides = loadClientOverrides(clientId);
    const baseEntry = base[padded4] || base[raw];
    const overrideEntry = overrides[padded4] || overrides[raw];

    if (overrideEntry) {
      if (typeof overrideEntry === 'string') {
        return {
          name: overrideEntry,
          code: baseEntry?.code || 'F',
        };
      }
      return {
        name: overrideEntry.name || baseEntry?.name || getOfficialMap().get(raw) || raw,
        code: overrideEntry.code || baseEntry?.code || 'F',
      };
    }

    if (baseEntry) return baseEntry;

    // Check official SKR03 Sachkonten list for reserved accounts
    const offName = getOfficialMap().get(raw) || getOfficialMap().get(String(parseInt(raw, 10)));
    if (offName) {
      if (/^reserviert$/i.test(offName.trim())) {
        return { name: 'reserviert', code: 'R' };
      }
      return { name: offName, code: 'F' };
    }

    return null;
  },

  /**
   * Is the account a real SKR03 account?
   *  - personenkonto: 5-digit Debitor/Kreditor
   *  - standard: in the official SKR03 chart
   *  - extended: not in the standard chart, but known to FinTax (older chart entry,
   *    client override or EXTF template list) -> must exist in the Agenda Mandant
   *  - unknown: not an SKR03 account at all
   */
  getAccountStatus(account: string, clientId?: string): Skr03AccountStatus {
    const raw = (account || '').trim();
    if (/^\d{5}$/.test(raw)) {
      const n = parseInt(raw, 10);
      return n >= 10000 ? 'personenkonto' : 'unknown';
    }
    if (!/^\d{4}$/.test(raw)) return 'unknown';
    const baseEntry = loadBaseChart()[raw];
    if (baseEntry && baseEntry.standard !== false) return 'standard';
    if (baseEntry) return 'extended';
    const overrides = loadClientOverrides(clientId);
    if (overrides[raw]) return 'extended';
    if (getOfficialMap().has(raw)) return 'extended';
    return 'unknown';
  },

  getAccountName(account: string, clientId?: string): string | undefined {
    return this.getAccountInfo(account, clientId)?.name;
  },

  isPersonenkonto(account: string): boolean {
    return /^[1-9]\d{4}$/.test((account || '').trim());
  },

  isDebitor(account: string): boolean {
    if (!/^\d{5}$/.test((account || '').trim())) return false;
    const n = parseInt(account.trim(), 10);
    return n >= 10000 && n <= 69999;
  },

  isKreditor(account: string): boolean {
    if (!/^\d{5}$/.test((account || '').trim())) return false;
    const n = parseInt(account.trim(), 10);
    return n >= 70000 && n <= 99999;
  },

  /**
   * Allocates or retrieves a 5-digit Personenkonto for a Debitor (10000-69999) or Kreditor (70000-99999).
   */
  resolveOrCreatePersonenkonto(
    clientId: string | undefined,
    partnerName: string,
    kind: 'debitor' | 'kreditor'
  ): AutoPersonenkonto {
    const cleanName = (partnerName || (kind === 'debitor' ? 'Kunde' : 'Lieferant'))
      .replace(/[;"\r\n]/g, '')
      .trim();
    const map = loadClientPersonenkonten(clientId);
    const key = normalizePartnerKey(cleanName, kind);
    const existing = map.get(key);
    if (existing) return existing;

    const usedNumbers = new Set<number>();
    for (const e of map.values()) {
      const n = parseInt(e.konto, 10);
      if (!isNaN(n)) usedNumbers.add(n);
    }

    const start = kind === 'debitor' ? 10001 : 70001;
    const end = kind === 'debitor' ? 69999 : 99999;
    let nextNum = start;
    while (usedNumbers.has(nextNum) && nextNum < end) {
      nextNum++;
    }

    const isCompany =
      /\b(gmbh|mbh|ug|ag|se|kg|ohg|e\.k\.|gbr|inc|ltd|oy|ab|autohaus|automobile|automotive|service|bank|sparkasse|volksbank|versicherung|logistik|logistics|systems)\b/i.test(
        cleanName
      );
    const created: AutoPersonenkonto = {
      konto: String(nextNum),
      name: cleanName,
      kind,
      isCompany,
    };
    map.set(key, created);
    saveClientPersonenkonten(clientId);
    return created;
  },

  getClientPersonenkonten(clientId?: string): AutoPersonenkonto[] {
    return Array.from(loadClientPersonenkonten(clientId).values());
  },

  isGmbhOrUg(clientId?: string, clientName?: string): boolean {
    const rules = clientRulesService.getRules(clientId);
    const lf = (rules?.legal_form || '').toLowerCase();
    if (lf.includes('gmbh') || lf.includes('ug')) return true;
    if (lf.includes('einzel')) return false;
    // Legal form the client submitted in the company master data (Firmendetails)
    const registered = legalFormRegistry.get(clientId);
    if (registered === 'gmbh') return true;
    if (registered === 'einzel') return false;
    const nameStr = `${clientName || ''} ${rules?.client_name || ''} ${rules?.client_settings?.company_name || ''}`;
    if (/\b(gmbh|ug)\b/i.test(nameStr)) return true;
    return false;
  },

  isEinzelunternehmen(clientId?: string, clientName?: string): boolean {
    const rules = clientRulesService.getRules(clientId);
    const lf = (rules?.legal_form || '').toLowerCase();
    if (lf.includes('einzel')) return true;
    if (lf.includes('gmbh') || lf.includes('ug')) return false;
    const registered = legalFormRegistry.get(clientId);
    if (registered === 'einzel') return true;
    if (registered === 'gmbh') return false;
    return !this.isGmbhOrUg(clientId, clientName);
  },

  /**
   * STEP 3 Requirement 2 & 4: Enforces all SKR03 export rules on booking items before CSV generation:
   *  - Merge bank-statement VAT line ("USt lt. Anlage" / 1576) with related fee line as gross amount on 4970 with BU 9.
   *  - Never book directly on S or R accounts (1400 -> Debitor 10000-69999, 1600 -> Kreditor 70000-99999).
   *  - AM/AV accounts (8400, 8125, 3400, 1718 ...): BU code must be empty.
   *  - Legal form: GmbH/UG -> never 1800/1890 (use 0730). Einzelunternehmen -> 1800/1890.
   */
  applyExportRules(
    items: BookingItem[],
    opts: { clientId?: string; clientName?: string; isLocked?: boolean }
  ): BookingItem[] {
    if (opts.isLocked) {
      return items;
    }

    const { clientId, clientName } = opts;
    const isGmbh = this.isGmbhOrUg(clientId, clientName);
    const isEinzel = !isGmbh && this.isEinzelunternehmen(clientId, clientName);

    // 1. Merge Bank-statement VAT line ("USt lt. Anlage" / "siehe Anlage 1 PN:905" / 1576) with related fee line on 4970 with BU 9
    // Mutate items in-place so lineKeys / lineResolutionTargets / materializedDecisions object references stay linked!
    const working: BookingItem[] = items;
    const mergedIndices = new Set<number>();

    const isBankVatLine = (it: BookingItem): boolean => {
      if (it.konto !== '1200') return false;
      const txt = (it.buchungstext || '').toLowerCase();
      if (it.gegenkonto === '1576') return true;
      return (
        /(?:ust|umsatzsteuer|mwst)\.?\s*(?:lt\.?|laut)?\s*anlage|^siehe anlage 1\b.*pn:905/i.test(txt) &&
        (Number(it.amount) || 0) < 50
      );
    };

    const isBankFeeLine = (it: BookingItem): boolean => {
      if (it.konto !== '1200') return false;
      if (it.gegenkonto === '4970') return true;
      const txt = (it.buchungstext || '').toLowerCase();
      return /abschluss|abrechnung|kontoführung|bankgebühr|entgelt/i.test(txt) && !isBankVatLine(it);
    };

    for (let i = 0; i < working.length; i++) {
      if (mergedIndices.has(i)) continue;
      const vatItem = working[i];
      if (!isBankVatLine(vatItem)) continue;

      const vatAmt = Number(vatItem.amount) || 0;
      const vatDate = (vatItem.belegdatum || '').replace(/[^0-9]/g, '').slice(-4);

      // Find matching fee line on same date (or within ±2 days) with ~19% ratio or same PN:905
      let bestFeeIdx = -1;
      let bestDist = Infinity;
      for (let j = 0; j < working.length; j++) {
        if (i === j || mergedIndices.has(j)) continue;
        const candidate = working[j];
        if (!isBankFeeLine(candidate)) continue;
        if (String(candidate.sh).toUpperCase() !== String(vatItem.sh).toUpperCase()) continue;
        const cDate = (candidate.belegdatum || '').replace(/[^0-9]/g, '').slice(-4);
        const sameDate = cDate === vatDate;
        const feeAmt = Number(candidate.amount) || 0;
        const expectedVat = Math.round(feeAmt * 0.19 * 100) / 100;
        const vatDiff = Math.abs(vatAmt - expectedVat);

        if (sameDate && vatDiff <= 0.15) {
          bestFeeIdx = j;
          break;
        }
        if (sameDate && vatDiff < bestDist) {
          bestDist = vatDiff;
          bestFeeIdx = j;
        }
      }

      if (bestFeeIdx >= 0) {
        const feeItem = working[bestFeeIdx];
        const grossAmt = Math.round(((Number(feeItem.amount) || 0) + vatAmt) * 100) / 100;
        feeItem.amount = grossAmt;
        feeItem.gegenkonto = '4970';
        feeItem.buCode = '9';
        mergedIndices.add(i);
      } else {
        // Standalone bank VAT line without separate fee line -> book on 4970 with BU 9 (never 1576)
        vatItem.gegenkonto = '4970';
        vatItem.buCode = '9';
      }
    }

    const result: BookingItem[] = [];
    for (let i = 0; i < working.length; i++) {
      if (mergedIndices.has(i)) continue;
      const item = working[i];

      // 2. Replace S accounts 1400 / 1600 with automatic 5-digit Debitor (10000-69999) / Kreditor (70000-99999)
      if (item.konto === '1400') {
        const partner = extractPartnerNameFromBooking(item);
        const pk = this.resolveOrCreatePersonenkonto(clientId, partner, 'debitor');
        item.konto = pk.konto;
      } else if (item.konto === '1600') {
        const partner = extractPartnerNameFromBooking(item);
        const pk = this.resolveOrCreatePersonenkonto(clientId, partner, 'kreditor');
        item.konto = pk.konto;
      }

      if (item.gegenkonto === '1400') {
        const partner = extractPartnerNameFromBooking(item);
        const pk = this.resolveOrCreatePersonenkonto(clientId, partner, 'debitor');
        item.gegenkonto = pk.konto;
      } else if (item.gegenkonto === '1600') {
        const partner = extractPartnerNameFromBooking(item);
        const pk = this.resolveOrCreatePersonenkonto(clientId, partner, 'kreditor');
        item.gegenkonto = pk.konto;
      }

      // Replace direct VAT S accounts (1576, 1571, 1776, 1771, 1570, 1770)
      if (item.gegenkonto === '1576' || item.gegenkonto === '1570') {
        item.gegenkonto = item.konto === '1200' ? '4970' : '4900';
        item.buCode = '9';
      } else if (item.gegenkonto === '1571') {
        item.gegenkonto = '4900';
        item.buCode = '8';
      } else if (item.gegenkonto === '1776' || item.gegenkonto === '1770') {
        item.gegenkonto = '8400';
        item.buCode = '';
      } else if (item.gegenkonto === '1771') {
        item.gegenkonto = '8300';
        item.buCode = '';
      }

      // 3. Legal form rule: GmbH/UG -> never 1800/1890 (use 0730). Einzelunternehmen -> 1800/1890.
      if (isGmbh) {
        if (/^18\d\d$/.test(item.konto)) item.konto = '0730';
        if (/^18\d\d$/.test(item.gegenkonto)) {
          item.gegenkonto = '0730';
          item.buCode = '';
        }
      } else if (isEinzel) {
        if (item.konto === '0730') {
          item.konto = String(item.sh).toUpperCase() === 'S' ? '1800' : '1890';
        }
        if (item.gegenkonto === '0730') {
          item.gegenkonto = String(item.sh).toUpperCase() === 'S' ? '1890' : '1800';
          item.buCode = '';
        }
      }

      // 4. AM/AV accounts (8400, 8125, 3400, 1718, 8300, 3300 ...): BU code must be empty
      const kontoInfo = this.getAccountInfo(item.konto, clientId);
      const gegenInfo = this.getAccountInfo(item.gegenkonto, clientId);
      if (
        hasCode(kontoInfo, 'AM') ||
        hasCode(kontoInfo, 'AV') ||
        hasCode(gegenInfo, 'AM') ||
        hasCode(gegenInfo, 'AV')
      ) {
        item.buCode = '';
      }

      result.push(item);
    }

    return result;
  },

  /**
   * STEP 3 Requirement 3: Validator blocks export if any CSV line breaks SKR03 rules and shows which line.
   */
  validateCsvRows(
    rows: Array<{
      rowNum: number;
      amount: number;
      sh: 'S' | 'H';
      konto: string;
      gegenkonto: string;
      buCode: string;
      belegdatum: string;
      buchungstext: string;
    }>,
    opts: { clientId?: string; clientName?: string; isLocked?: boolean }
  ): string[] {
    if (opts.isLocked) return [];
    const violations: string[] = [];
    const { clientId, clientName } = opts;
    const isGmbh = this.isGmbhOrUg(clientId, clientName);
    const isEinzel = !isGmbh && this.isEinzelunternehmen(clientId, clientName);

    for (const r of rows) {
      const kInfo = this.getAccountInfo(r.konto, clientId);
      const gInfo = this.getAccountInfo(r.gegenkonto, clientId);

      // 1. Never book directly on S or R accounts (1400, 1600, 1576, 1776 ...)
      if (kInfo && (hasCode(kInfo, 'S') || hasCode(kInfo, 'R'))) {
        violations.push(
          `Zeile ${r.rowNum}: Konto ${r.konto} (${kInfo.name}) ist Typ "${kInfo.code}" — Direktbuchung verboten`
        );
      }
      if (gInfo && (hasCode(gInfo, 'S') || hasCode(gInfo, 'R'))) {
        violations.push(
          `Zeile ${r.rowNum}: Gegenkonto ${r.gegenkonto} (${gInfo.name}) ist Typ "${gInfo.code}" — Direktbuchung verboten`
        );
      }

      // 2. AM/AV accounts (8400, 8125, 3400, 1718 ...): BU code must be empty
      if (r.buCode && r.buCode.trim() !== '') {
        if (kInfo && (hasCode(kInfo, 'AM') || hasCode(kInfo, 'AV'))) {
          violations.push(
            `Zeile ${r.rowNum}: Automatikkonto ${r.konto} (${kInfo.code}) hat BU-Schlüssel "${r.buCode}" (muss leer sein)`
          );
        }
        if (gInfo && (hasCode(gInfo, 'AM') || hasCode(gInfo, 'AV'))) {
          violations.push(
            `Zeile ${r.rowNum}: Automatikkonto ${r.gegenkonto} (${gInfo.code}) hat BU-Schlüssel "${r.buCode}" (muss leer sein)`
          );
        }
      }

      // 2b. BU key must fit the account type
      const bu = (r.buCode || '').trim();
      if (bu) {
        const kc = accountClass(r.konto);
        const gc = accountClass(r.gegenkonto);
        if (VORSTEUER_BU.has(bu) && (kc === 8 || gc === 8)) {
          const acc = kc === 8 ? r.konto : r.gegenkonto;
          violations.push(
            `Zeile ${r.rowNum}: Vorsteuer-BU "${bu}" auf Erlöskonto ${acc} — Erlöse brauchen Umsatzsteuer, nicht Vorsteuer`
          );
        }
        if (UMSATZSTEUER_BU.has(bu) && (kc === 3 || kc === 4 || gc === 3 || gc === 4)) {
          const acc = kc === 3 || kc === 4 ? r.konto : r.gegenkonto;
          violations.push(
            `Zeile ${r.rowNum}: Umsatzsteuer-BU "${bu}" auf Aufwandskonto ${acc} — Aufwand braucht Vorsteuer, nicht Umsatzsteuer`
          );
        }
        if (isFinanzkonto(r.konto) && isFinanzkonto(r.gegenkonto)) {
          violations.push(
            `Zeile ${r.rowNum}: BU-Schlüssel "${bu}" bei Geldbewegung ${r.konto} ↔ ${r.gegenkonto} (ohne Steuer buchen)`
          );
        }
      }

      // 3. V accounts (9000, 9008, 9009, 9090): only in opening-balance bookings
      const isOpeningBooking =
        r.belegdatum === '0101' || /saldenvortrag|eröffnungsbilanz|eb-wert|anfangsbestand/i.test(r.buchungstext || '');
      if (!isOpeningBooking) {
        if (hasCode(kInfo, 'V')) {
          violations.push(
            `Zeile ${r.rowNum}: Vortragskonto ${r.konto} (V) darf nur in Eröffnungsbuchungen verwendet werden`
          );
        }
        if (hasCode(gInfo, 'V')) {
          violations.push(
            `Zeile ${r.rowNum}: Vortragskonto ${r.gegenkonto} (V) darf nur in Eröffnungsbuchungen verwendet werden`
          );
        }
      }

      // 4. Legal form: GmbH/UG -> never 1800/1890 (use 0730). Einzelunternehmen -> 1800/1890.
      if (isGmbh && (/^18\d\d$/.test(r.konto) || /^18\d\d$/.test(r.gegenkonto))) {
        const badAcc = /^18\d\d$/.test(r.konto) ? r.konto : r.gegenkonto;
        violations.push(
          `Zeile ${r.rowNum}: Privatkonto ${badAcc} ist bei GmbH/UG unzulässig (0730 verwenden)`
        );
      }
      if (isEinzel && (r.konto === '0730' || r.gegenkonto === '0730')) {
        violations.push(
          `Zeile ${r.rowNum}: Konto 0730 ist bei Einzelunternehmen unzulässig (1800/1890 verwenden)`
        );
      }
    }

    return violations;
  },
};
