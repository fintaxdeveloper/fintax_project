/**
 * Reads the expiry of a contract from its OCR text – rule based, no AI needed.
 *
 * Order:
 *  1. Explicit end date ("endet am", "läuft bis", "befristet bis", "gültig bis", "Vertragsende", "valid until", …)
 *  2. Start date + duration ("Laufzeit von 24 Monaten", "Mindestlaufzeit 12 Monate", "term of 2 years")
 *  3. "unbefristet" / "auf unbestimmte Zeit" → no expiry (open-ended)
 * Notice period ("Kündigungsfrist 3 Monate") gives the cancel-by date = expiry − notice.
 * Every result carries the text snippet it came from, so the user can check it.
 */

export interface ContractExpiryResult {
  start_date: string; // DD/MM/YYYY or ''
  runs_until: string; // DD/MM/YYYY or ''
  notice_period: string; // e.g. "3 months before expiry" or ''
  cancel_by_date: string; // DD/MM/YYYY or ''
  expiry_source: 'document' | 'calculated' | 'open_ended' | 'not_found';
  expiry_evidence: string; // text snippet the expiry was read from
  auto_renewal: string; // e.g. "renews automatically by 12 months" or ''
  open_ended: boolean;
}

const MONTHS: Record<string, number> = {
  januar: 1, jan: 1, january: 1, jänner: 1,
  februar: 2, feb: 2, february: 2,
  märz: 3, maerz: 3, mär: 3, mar: 3, march: 3,
  april: 4, apr: 4,
  mai: 5, may: 5,
  juni: 6, jun: 6, june: 6,
  juli: 7, jul: 7, july: 7,
  august: 8, aug: 8,
  september: 9, sep: 9, sept: 9,
  oktober: 10, okt: 10, oct: 10, october: 10,
  november: 11, nov: 11,
  dezember: 12, dez: 12, dec: 12, december: 12,
};

const MONTH_NAMES = Object.keys(MONTHS)
  .sort((a, b) => b.length - a.length)
  .join('|');

/** One date in any common form; capture groups are resolved by parseDateToken. */
const DATE_SRC =
  `(\\d{1,2}\\.\\s?\\d{1,2}\\.\\s?\\d{2,4}|\\d{1,2}/\\d{1,2}/\\d{2,4}|\\d{4}-\\d{2}-\\d{2}|\\d{1,2}\\.?\\s+(?:${MONTH_NAMES})\\.?\\s+\\d{4}|(?:${MONTH_NAMES})\\.?\\s+\\d{1,2},?\\s+\\d{4})`;

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatDmy(d: Date): string {
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}

function validDate(y: number, m: number, d: number): Date | null {
  if (y < 100) y += 2000;
  if (y < 1990 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(y, m - 1, d);
  if (dt.getMonth() !== m - 1) return null;
  return dt;
}

export function parseDateToken(raw: string): Date | null {
  const s = raw.trim().toLowerCase().replace(/\s+/g, ' ');
  let m = s.match(/^(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{2,4})$/);
  if (m) return validDate(+m[3], +m[2], +m[1]);
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (m) return validDate(+m[3], +m[2], +m[1]);
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return validDate(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})\.? ([a-zäö]+)\.? (\d{4})$/);
  if (m && MONTHS[m[2]]) return validDate(+m[3], MONTHS[m[2]], +m[1]);
  m = s.match(/^([a-zäö]+)\.? (\d{1,2}),? (\d{4})$/);
  if (m && MONTHS[m[1]]) return validDate(+m[3], MONTHS[m[1]], +m[2]);
  return null;
}

function addMonths(d: Date, months: number): Date {
  const r = new Date(d.getFullYear(), d.getMonth() + months, d.getDate());
  // e.g. 31.01 + 1 month → end of February
  if (r.getDate() !== d.getDate()) r.setDate(0);
  return r;
}

function addDays(d: Date, days: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days);
}

function snippet(text: string, index: number, len: number): string {
  const from = Math.max(0, index - 20);
  return text
    .slice(from, index + len + 20)
    .replace(/\s+/g, ' ')
    .trim();
}

const NUM_WORDS: Record<string, number> = {
  ein: 1, einen: 1, einem: 1, eines: 1, eine: 1, one: 1, zwei: 2, two: 2, drei: 3, three: 3, vier: 4, four: 4,
  fünf: 5, fuenf: 5, five: 5, sechs: 6, six: 6, zwölf: 12, zwoelf: 12, twelve: 12, achtzehn: 18, vierundzwanzig: 24,
};

function toNumber(tok: string): number | null {
  const t = tok.toLowerCase();
  if (/^\d+$/.test(t)) return Number(t);
  return NUM_WORDS[t] ?? null;
}

/** "3 Monate" / "drei Monaten" / "1 Jahr" / "6 Wochen" / "2 years" → months (weeks/days as fraction kept separately). */
function durationToParts(num: number, unit: string): { months: number; days: number } {
  const u = unit.toLowerCase();
  if (/^(jahr|jahre|jahren|jahres|year|years)$/.test(u)) return { months: num * 12, days: 0 };
  if (/^(monat|monate|monaten|monats|month|months)$/.test(u)) return { months: num, days: 0 };
  if (/^(woche|wochen|week|weeks)$/.test(u)) return { months: 0, days: num * 7 };
  return { months: 0, days: num };
}

const NUM_SRC = '(\\d{1,3}|ein(?:en|em|es|e)?|one|zwei|two|drei|three|vier|four|fünf|fuenf|five|sechs|six|zwölf|zwoelf|twelve|achtzehn|vierundzwanzig)';
const UNIT_SRC = '(jahren|jahres|jahre|jahr|monaten|monats|monate|monat|wochen|woche|tagen|tage|tag|years|year|months|month|weeks|week|days|day)';

const END_LABELS = [
  'vertragsende(?:\\s*(?:am|zum|:))?',
  'ende\\s+der\\s+(?:vertrags)?laufzeit(?:\\s*(?:am|zum|:))?',
  'endet\\s+(?:am|zum|mit\\s+ablauf\\s+des)',
  'läuft\\s+(?:bis\\s+(?:zum)?|ab\\s+am)',
  'laeuft\\s+bis(?:\\s+zum)?',
  'befristet\\s+bis(?:\\s+zum)?',
  'gültig\\s+bis(?:\\s+zum)?',
  'gueltig\\s+bis(?:\\s+zum)?',
  'laufzeit\\s+bis(?:\\s+zum)?',
  'ablaufdatum:?',
  'ablauf(?:\\s+am|:)',
  'mietende:?',
  'leasingende:?',
  'vertragsablauf:?',
  'bis\\s+einschließlich',
  'valid\\s+until',
  'expires?\\s+(?:on)?',
  'expiry\\s+date:?',
  'expiration\\s+date:?',
  'end\\s+date:?',
  'terminates\\s+on',
  'term\\s+ends\\s+on',
];

const START_LABELS = [
  'vertragsbeginn(?:\\s*(?:am|zum|:))?',
  'beginn(?:\\s+der\\s+(?:vertrags)?laufzeit)?(?:\\s*(?:am|zum|:))?',
  'beginnt\\s+(?:am|zum|mit\\s+dem)',
  'mietbeginn:?',
  'leasingbeginn:?',
  'versicherungsbeginn:?',
  'gültig\\s+ab',
  'gueltig\\s+ab',
  'ab\\s+dem',
  'start\\s+date:?',
  'commencement\\s+date:?',
  'effective\\s+(?:from|date:?)',
  'starts\\s+on',
];

function findLabeledDate(text: string, labels: string[]): { date: Date; evidence: string } | null {
  for (const label of labels) {
    const re = new RegExp(`${label}\\s*(?:den\\s+)?${DATE_SRC}`, 'gi');
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      const d = parseDateToken(m[1]);
      if (d) return { date: d, evidence: snippet(text, m.index, m[0].length) };
    }
  }
  return null;
}

/** "vom 01.01.2025 bis 31.12.2026" / "from 01/01/2025 to 31/12/2026" */
function findRange(text: string): { start: Date; end: Date; evidence: string } | null {
  const re = new RegExp(`(?:vom|von|ab|from|zeitraum:?)\\s*${DATE_SRC}\\s*(?:bis(?:\\s+zum)?|to|until|[-–])\\s*${DATE_SRC}`, 'gi');
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const s = parseDateToken(m[1]);
    const e = parseDateToken(m[2]);
    if (s && e && e.getTime() > s.getTime()) return { start: s, end: e, evidence: snippet(text, m.index, m[0].length) };
  }
  return null;
}

function findDuration(text: string): { months: number; days: number; evidence: string } | null {
  const patterns = [
    `(?:mindest)?(?:vertrags)?laufzeit(?:\\s*(?:von|beträgt|betraegt|:))?\\s*${NUM_SRC}\\s*${UNIT_SRC}`,
    `für\\s+(?:die\\s+dauer\\s+von\\s+)?${NUM_SRC}\\s*${UNIT_SRC}\\s+(?:fest\\s+)?(?:abgeschlossen|geschlossen)`,
    `(?:initial\\s+|minimum\\s+)?term\\s+(?:of\\s+)?${NUM_SRC}\\s*${UNIT_SRC}`,
    `${NUM_SRC}\\s*${UNIT_SRC}\\s+(?:mindest)?laufzeit`,
  ];
  for (const p of patterns) {
    const re = new RegExp(p, 'i');
    const m = text.match(re);
    if (m && m.index !== undefined) {
      const n = toNumber(m[1]);
      if (n && n > 0 && n < 400) {
        const parts = durationToParts(n, m[2]);
        if (parts.months > 0 || parts.days > 0) return { ...parts, evidence: snippet(text, m.index, m[0].length) };
      }
    }
  }
  return null;
}

function findNotice(text: string): { months: number; days: number; label: string } | null {
  const patterns = [
    `kündigungsfrist(?:\\s*(?:von|beträgt|betraegt|:))?\\s*${NUM_SRC}\\s*${UNIT_SRC}`,
    `kuendigungsfrist(?:\\s*(?:von|beträgt|betraegt|:))?\\s*${NUM_SRC}\\s*${UNIT_SRC}`,
    `mit\\s+einer\\s+frist\\s+von\\s+${NUM_SRC}\\s*${UNIT_SRC}`,
    `${NUM_SRC}\\s*${UNIT_SRC}\\s+(?:vor|zum)\\s+(?:ablauf|ende|vertragsende)`,
    `notice\\s+period(?:\\s+of|:)?\\s*${NUM_SRC}\\s*${UNIT_SRC}`,
    `${NUM_SRC}\\s*${UNIT_SRC}['’]?\\s+(?:written\\s+)?notice`,
  ];
  for (const p of patterns) {
    const m = text.match(new RegExp(p, 'i'));
    if (m) {
      const n = toNumber(m[1]);
      if (n && n > 0 && n < 100) {
        const parts = durationToParts(n, m[2]);
        const unitEn = parts.months > 0 ? (parts.months === 1 ? 'month' : 'months') : parts.days % 7 === 0 ? 'weeks' : 'days';
        const count = parts.months > 0 ? parts.months : parts.days % 7 === 0 ? parts.days / 7 : parts.days;
        return { ...parts, label: `${count} ${unitEn} before expiry` };
      }
    }
  }
  return null;
}

function findAutoRenewal(text: string): string {
  const m = text.match(
    new RegExp(
      `(?:verlängert\\s+sich|verlaengert\\s+sich|automatically\\s+renew(?:s|ed)?)[^.]{0,60}?(?:um|by|for)\\s+(?:(?:jeweils|weitere|a\\s+further|another)\\s+)?${NUM_SRC}\\s*${UNIT_SRC}`,
      'i'
    )
  );
  if (m) {
    const n = toNumber(m[1]);
    if (n) {
      const parts = durationToParts(n, m[2]);
      const months = parts.months || Math.round(parts.days / 30);
      return `renews automatically by ${months} month(s) if not cancelled`;
    }
  }
  if (/verlängert\s+sich\s+(?:automatisch|stillschweigend)|stillschweigend\s+verlängert|automatic(?:ally)?\s+renew/i.test(text)) {
    return 'renews automatically if not cancelled';
  }
  return '';
}

export function readContractExpiry(rawText: string): ContractExpiryResult {
  const text = String(rawText || '').replace(/ /g, ' ');
  const result: ContractExpiryResult = {
    start_date: '',
    runs_until: '',
    notice_period: '',
    cancel_by_date: '',
    expiry_source: 'not_found',
    expiry_evidence: '',
    auto_renewal: findAutoRenewal(text),
    open_ended: false,
  };

  const range = findRange(text);
  const start = findLabeledDate(text, START_LABELS);
  const end = findLabeledDate(text, END_LABELS);
  const startDate = start?.date || range?.start || null;
  if (startDate) result.start_date = formatDmy(startDate);

  let expiry: Date | null = null;
  if (end) {
    expiry = end.date;
    result.expiry_source = 'document';
    result.expiry_evidence = end.evidence;
  } else if (range) {
    expiry = range.end;
    result.expiry_source = 'document';
    result.expiry_evidence = range.evidence;
  } else {
    const dur = findDuration(text);
    if (dur && startDate) {
      expiry = addDays(addMonths(startDate, dur.months), dur.days - 1);
      result.expiry_source = 'calculated';
      result.expiry_evidence = `${dur.evidence} (start ${formatDmy(startDate)})`;
    }
  }

  if (!expiry && /unbefristet|auf\s+unbestimmte\s+zeit|indefinite\s+(?:period|term)|open[-\s]ended/i.test(text)) {
    result.open_ended = true;
    result.expiry_source = 'open_ended';
    const m = text.match(/unbefristet|auf\s+unbestimmte\s+zeit|indefinite\s+(?:period|term)|open[-\s]ended/i);
    if (m && m.index !== undefined) result.expiry_evidence = snippet(text, m.index, m[0].length);
  }

  if (expiry) result.runs_until = formatDmy(expiry);

  const notice = findNotice(text);
  if (notice) {
    result.notice_period = notice.label;
    if (expiry) {
      const cancelBy = addDays(addMonths(expiry, -notice.months), -notice.days);
      result.cancel_by_date = formatDmy(cancelBy);
    }
  }
  return result;
}

/** Days from today (local midnight) to a DD/MM/YYYY date; null if not parseable. */
export function daysUntil(dmy: string, now: Date = new Date()): number | null {
  const d = parseDateToken(dmy);
  if (!d) return null;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((d.getTime() - today.getTime()) / 86400000);
}
