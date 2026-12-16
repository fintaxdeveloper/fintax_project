import { useCallback, useEffect, useMemo, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { useSnackbar } from '../../context/SnackbarContext';
import { openAuthenticatedFileInNewTab } from '../../utils/authFile';
import { API_BASE, C, MONTHS_DE, MONTHS_EN, apiGet, apiPost, apiPut, apiUpload, fmtEur } from './clientApi';

/*
 * Payroll – same flow as the app (fintex_app/lib/features/client/payroll):
 * start (Action needed, New employee, Timesheets, team Active/Left) -> new employee choice
 * (immediate notification | full registration) -> employee detail (sick note, pay/hours change, leaving, payslips, FinTax questions).
 */

type Emp = Record<string, any> & {
  id: string;
  first_name: string;
  last_name: string;
  status: 'ACTIVE' | 'LEFT';
  onboarding_status?: string | null;
};

interface Overview {
  employees: Emp[];
  timesheets: any[];
  sofortmeldungRequired: boolean;
  companyNumber: string;
  actionNeeded: Array<{ type: string; title: string; employee_id?: string; query_id?: string }>;
  queries: Array<{ id: string; title: string; emp_id: string | null; emp_name: string | null; question: string; asked_at: string; asked_by: string }>;
}

type View =
  | { id: 'start' }
  | { id: 'choice' }
  | { id: 'immediate' }
  | { id: 'form'; emp?: Emp | null }
  | { id: 'employee'; empId: string }
  | { id: 'change_pay'; empId: string }
  | { id: 'timesheets' };

const card: CSSProperties = { background: C.surface, border: `1px solid ${C.border}`, borderRadius: 16, padding: 16 };
const btnPrimary: CSSProperties = { background: C.primary, color: '#fff', border: 'none', borderRadius: 12, padding: '11px 16px', fontWeight: 800, cursor: 'pointer', fontSize: 14 };
const btnSmall: CSSProperties = { background: '#fff', color: C.text2, border: `1px solid ${C.border}`, borderRadius: 999, padding: '7px 14px', fontWeight: 700, cursor: 'pointer', fontSize: 13 };
const inputStyle: CSSProperties = { padding: '10px 12px', borderRadius: 10, border: `1px solid ${C.border}`, fontSize: 14, fontFamily: 'inherit', width: '100%', boxSizing: 'border-box' };
const overlay: CSSProperties = { position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 16 };

/** <input type=date> value (YYYY-MM-DD) <-> app format (DD.MM.YYYY) */
const toDmy = (iso: string) => (/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : iso);
const toIso = (v?: string | null) => {
  const s = String(v || '').trim();
  const m = s.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : '';
};
const fullName = (e: Emp) => `${e.first_name || ''} ${e.last_name || ''}`.trim() || '—';
const initials = (e: Emp) => `${(e.first_name || '?')[0] || ''}${(e.last_name || '')[0] || ''}`.toUpperCase();
const parseNum = (v: any) => {
  const n = parseFloat(String(v ?? '').replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};
/** approx. monthly pay (hourly wage x hours/week x 4.33) */
function monthlyApprox(e: Record<string, any>): number | null {
  const wage = parseNum(e.wage_amount);
  if (wage === null) return null;
  if (/hour|stund/i.test(String(e.pay_type || 'Hourly wage'))) {
    const h = parseNum(e.hours_per_week);
    return h === null ? null : Math.round(wage * h * 4.33 * 100) / 100;
  }
  return wage;
}
const MINIJOB_LIMIT = 603;
const MIDIJOB_LIMIT = 2000;

const EMPLOYMENT_TYPES: Array<[string, string]> = [
  ['Vollzeit', 'Full-time'],
  ['Teilzeit', 'Part-time'],
  ['Minijob bis 603 €', 'Mini-job up to €603'],
  ['Aushilfe kurz', 'Short-term temp'],
  ['Azubi', 'Apprentice / Trainee'],
  ['Werkstudent', 'Working student'],
];
const empTypeLabel = (v: string, isDe: boolean) => {
  const hit = EMPLOYMENT_TYPES.find(([de]) => de === v || (de.startsWith('Minijob') && /^minijob/i.test(v)));
  return hit ? (isDe ? hit[0] : hit[1]) : v || '—';
};

function empBadge(e: Emp, isDe: boolean): { text: string; fg: string; bg: string } | null {
  const ob = String(e.onboarding_status || '').toUpperCase();
  if (e.status === 'LEFT') return null;
  if (ob === 'DRAFT') return { text: isDe ? 'Entwurf' : 'Draft', fg: C.red, bg: C.redBg };
  if (ob === 'DATA_MISSING') return { text: isDe ? 'Daten fehlen' : 'Data missing', fg: C.red, bg: C.redBg };
  if (ob === 'IN_REVIEW') return { text: isDe ? 'In Prüfung' : 'In review', fg: C.amber, bg: C.amberBg };
  const m = monthlyApprox(e);
  if (m !== null && m > MINIJOB_LIMIT && m <= MIDIJOB_LIMIT && !/minijob|aushilfe/i.test(String(e.employment_type || ''))) {
    return { text: isDe ? 'Übergangsbereich' : 'Transition range', fg: C.amber, bg: C.amberBg };
  }
  return null;
}

/** Immediate notification deadline: 24 working hours before start; Sat/Sun do not count; Fri from 12:00 = Mon 08:00. */
function immediateDeadline(startIso: string, startTime: string): { met: boolean; earliest: Date } | null {
  if (!startIso) return null;
  const [hh, mm] = (startTime || '09:00').split(':').map(Number);
  const start = new Date(`${startIso}T00:00:00`);
  start.setHours(hh || 0, mm || 0, 0, 0);
  const eff = new Date();
  const day = eff.getDay();
  if (day === 5 && eff.getHours() >= 12) {
    eff.setDate(eff.getDate() + 3);
    eff.setHours(8, 0, 0, 0);
  } else if (day === 6) {
    eff.setDate(eff.getDate() + 2);
    eff.setHours(8, 0, 0, 0);
  } else if (day === 0) {
    eff.setDate(eff.getDate() + 1);
    eff.setHours(8, 0, 0, 0);
  }
  let left = 24;
  const earliest = new Date(eff.getTime());
  while (left > 0) {
    earliest.setHours(earliest.getHours() + 1);
    const d = earliest.getDay();
    if (d !== 0 && d !== 6) left -= 1;
  }
  return { met: start.getTime() >= earliest.getTime(), earliest };
}

function Field({ label, children, required }: { label: string; children: ReactNode; required?: boolean }) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 13, fontWeight: 700, color: C.text }}>
      <span>
        {label}
        {required && <span style={{ color: C.red }}> *</span>}
      </span>
      {children}
    </label>
  );
}

function Chips({ options, value, onChange }: { options: Array<[string, string]>; value: string; onChange: (v: string) => void }) {
  return (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
      {options.map(([v, label]) => (
        <button
          key={v}
          type="button"
          onClick={() => onChange(v)}
          style={{ ...btnSmall, background: value === v ? C.primary : '#fff', color: value === v ? '#fff' : C.text2, borderColor: value === v ? C.primary : C.border }}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Query from FinTax (answer with text and/or files)                    */
/* ------------------------------------------------------------------ */
function QueryCard({ isDe, clientId, q, onAnswered }: { isDe: boolean; clientId: string; q: Overview['queries'][number]; onAnswered: () => void }) {
  const { success, error } = useSnackbar();
  const [text, setText] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const send = async () => {
    if (!text.trim() && files.length === 0) return;
    setBusy(true);
    const fd = new FormData();
    fd.append('answer', text.trim());
    fd.append('client_id', clientId);
    files.forEach((f) => fd.append('files', f, f.name));
    const r = await apiUpload(`/payroll/queries/${encodeURIComponent(q.id)}/answer`, fd);
    setBusy(false);
    if (!r.ok || r.data?.success === false) {
      error(r.data?.error || (isDe ? 'Senden fehlgeschlagen' : 'Sending failed'));
      return;
    }
    success(isDe ? 'Antwort an FinTax gesendet' : 'Answer sent to FinTax');
    onAnswered();
  };
  return (
    <div style={{ background: '#fef2f2', border: '1px solid #fca5a5', borderRadius: 14, padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ color: '#b91c1c', fontWeight: 900 }}>
        💬 {isDe ? 'Rückfrage von FinTax' : 'Question from FinTax'}
        {q.emp_name ? ` · ${q.emp_name}` : ''}
      </div>
      <div style={{ fontSize: 12.5, color: C.text2 }}>
        {q.title} · {isDe ? 'von' : 'from'} {q.asked_by}
      </div>
      <div style={{ fontSize: 14.5 }}>{q.question}</div>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} placeholder={isDe ? 'Ihre Antwort' : 'Your answer'} style={{ ...inputStyle, resize: 'vertical' }} />
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <label style={{ ...btnSmall, borderStyle: 'dashed', flex: 1, textAlign: 'center', borderRadius: 12 }}>
          📎 {files.length ? files.map((f) => f.name).join(', ') : isDe ? 'Dateien anhängen' : 'Attach files'}
          <input type="file" multiple accept=".pdf,.jpg,.jpeg,.png,image/*" style={{ display: 'none' }} onChange={(e) => setFiles(Array.from(e.target.files || []).slice(0, 5))} />
        </label>
        <button type="button" disabled={busy || (!text.trim() && !files.length)} onClick={send} style={{ ...btnPrimary, background: '#b91c1c', flex: 1, opacity: busy || (!text.trim() && !files.length) ? 0.6 : 1 }}>
          {busy ? (isDe ? 'Sende…' : 'Sending…') : isDe ? 'Antwort senden' : 'Send answer'}
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Immediate notification (Sofortmeldung, § 28a (4) SGB IV)             */
/* ------------------------------------------------------------------ */
function ImmediateForm({ isDe, clientId, companyNumber, onDone, onCancel }: { isDe: boolean; clientId: string; companyNumber: string; onDone: (emp: Emp) => void; onCancel: () => void }) {
  const { success, error } = useSnackbar();
  const [f, setF] = useState({
    first_name: '',
    last_name: '',
    start_date: '',
    start_time: '09:00',
    has_sv: true,
    sv_number: '',
    birth_name: '',
    birth_date: '',
    birth_place: '',
    gender: 'männlich',
    nationality: '',
    street: '',
    postal_code: '',
    city: '',
    company_number: companyNumber || '',
  });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f, v: any) => setF((s) => ({ ...s, [k]: v }));
  const dl = immediateDeadline(f.start_date, f.start_time);
  const fmtDt = (d: Date) => `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const valid =
    f.first_name.trim() &&
    f.last_name.trim() &&
    f.start_date &&
    f.start_time &&
    (f.has_sv ? f.sv_number.trim() : f.birth_name.trim() && f.birth_date && f.birth_place.trim() && f.nationality.trim() && f.street.trim() && f.postal_code.trim() && f.city.trim());

  const send = async () => {
    if (!valid) return;
    setBusy(true);
    const r = await apiPost('/payroll/employees/sofortmeldung', {
      client_id: clientId,
      first_name: f.first_name.trim(),
      last_name: f.last_name.trim(),
      start_date: toDmy(f.start_date),
      start_time: f.start_time,
      has_sv_number: f.has_sv,
      sv_number: f.has_sv ? f.sv_number.trim() : '',
      company_number: f.company_number.trim(),
      ...(f.has_sv
        ? {}
        : {
            birth_name: f.birth_name.trim(),
            birth_date: toDmy(f.birth_date),
            birth_place: f.birth_place.trim(),
            gender: f.gender,
            nationality: f.nationality.trim(),
            street: f.street.trim(),
            postal_code: f.postal_code.trim(),
            city: f.city.trim(),
          }),
    });
    setBusy(false);
    if (!r.ok || !r.data?.employee) {
      error(r.data?.error || (isDe ? 'Senden fehlgeschlagen' : 'Sending failed'));
      return;
    }
    success(isDe ? 'Sofortmeldung gesendet' : 'Immediate notification sent');
    onDone(r.data.employee);
  };

  return (
    <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ background: C.amberBg, border: `1px solid ${C.amberBorder}`, borderRadius: 12, padding: 10, fontSize: 13, color: C.amber, fontWeight: 600 }}>
        {isDe
          ? 'Pflichtangaben nach § 28a Abs. 4 SGB IV. FinTax übermittelt die Meldung über Agenda – spätestens vor Arbeitsbeginn.'
          : 'Minimum data required by § 28a (4) SGB IV. FinTax transmits it via Agenda – before work starts.'}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
        <Field label={isDe ? 'Vorname' : 'First name'} required>
          <input style={inputStyle} value={f.first_name} onChange={(e) => set('first_name', e.target.value)} />
        </Field>
        <Field label={isDe ? 'Nachname' : 'Last name'} required>
          <input style={inputStyle} value={f.last_name} onChange={(e) => set('last_name', e.target.value)} />
        </Field>
        <Field label={isDe ? 'Erster Arbeitstag' : 'First working day'} required>
          <input type="date" style={inputStyle} value={f.start_date} onChange={(e) => set('start_date', e.target.value)} />
        </Field>
        <Field label={isDe ? 'Arbeitsbeginn (Uhrzeit)' : 'Start time'} required>
          <input type="time" style={inputStyle} value={f.start_time} onChange={(e) => set('start_time', e.target.value)} />
        </Field>
      </div>
      {dl && (
        <div style={{ borderRadius: 12, padding: 10, fontSize: 13, fontWeight: 700, background: dl.met ? C.greenBg : C.redBg, color: dl.met ? C.green : C.red }}>
          {dl.met
            ? isDe ? 'Frist eingehalten.' : 'Deadline met.'
            : isDe
              ? `Zu kurzfristig: frühester Beginn ${fmtDt(dl.earliest)}. Bitte rufen Sie uns an – Senden ist trotzdem möglich.`
              : `Too late: earliest possible start ${fmtDt(dl.earliest)}. Please call us – you can still send it.`}
        </div>
      )}
      <Field label={isDe ? 'Hat der Mitarbeiter eine Sozialversicherungsnummer?' : 'Does the employee have a social security number?'} required>
        <Chips options={[['yes', isDe ? 'ja' : 'yes'], ['no', isDe ? 'nein' : 'no']]} value={f.has_sv ? 'yes' : 'no'} onChange={(v) => set('has_sv', v === 'yes')} />
      </Field>
      {f.has_sv ? (
        <Field label={isDe ? 'Sozialversicherungsnummer' : 'Social security number'} required>
          <input style={inputStyle} value={f.sv_number} onChange={(e) => set('sv_number', e.target.value.toUpperCase())} />
        </Field>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
          <Field label={isDe ? 'Geburtsname' : 'Birth name'} required>
            <input style={inputStyle} value={f.birth_name} onChange={(e) => set('birth_name', e.target.value)} />
          </Field>
          <Field label={isDe ? 'Geburtsdatum' : 'Date of birth'} required>
            <input type="date" style={inputStyle} value={f.birth_date} onChange={(e) => set('birth_date', e.target.value)} />
          </Field>
          <Field label={isDe ? 'Geburtsort' : 'Place of birth'} required>
            <input style={inputStyle} value={f.birth_place} onChange={(e) => set('birth_place', e.target.value)} />
          </Field>
          <Field label={isDe ? 'Geschlecht' : 'Gender'} required>
            <select style={inputStyle} value={f.gender} onChange={(e) => set('gender', e.target.value)}>
              <option value="männlich">{isDe ? 'männlich' : 'male'}</option>
              <option value="weiblich">{isDe ? 'weiblich' : 'female'}</option>
              <option value="divers">{isDe ? 'divers' : 'diverse'}</option>
              <option value="unbestimmt">{isDe ? 'unbestimmt' : 'unspecified'}</option>
            </select>
          </Field>
          <Field label={isDe ? 'Staatsangehörigkeit' : 'Nationality'} required>
            <input style={inputStyle} value={f.nationality} onChange={(e) => set('nationality', e.target.value)} />
          </Field>
          <Field label={isDe ? 'Straße und Nr.' : 'Street and no.'} required>
            <input style={inputStyle} value={f.street} onChange={(e) => set('street', e.target.value)} />
          </Field>
          <Field label={isDe ? 'PLZ' : 'ZIP'} required>
            <input style={inputStyle} value={f.postal_code} onChange={(e) => set('postal_code', e.target.value)} />
          </Field>
          <Field label={isDe ? 'Ort' : 'City'} required>
            <input style={inputStyle} value={f.city} onChange={(e) => set('city', e.target.value)} />
          </Field>
        </div>
      )}
      <Field label={isDe ? 'Betriebsnummer (aus Ihren Stammdaten)' : 'Company number (from your master data)'}>
        <input style={{ ...inputStyle, background: companyNumber ? '#f8fafc' : '#fff' }} value={f.company_number} readOnly={Boolean(companyNumber)} onChange={(e) => set('company_number', e.target.value)} />
      </Field>
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
        <button type="button" style={btnSmall} disabled={busy} onClick={onCancel}>
          {isDe ? 'Abbrechen' : 'Cancel'}
        </button>
        <button type="button" style={{ ...btnPrimary, background: '#10b981', opacity: !valid || busy ? 0.6 : 1 }} disabled={!valid || busy} onClick={send}>
          {busy ? (isDe ? 'Sende…' : 'Sending…') : isDe ? 'Sofortmeldung senden' : 'Send immediate notification'}
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* New employee – full registration (9 steps, draft can be saved)       */
/* ------------------------------------------------------------------ */
const DOC_TYPES: Array<[string, string, string]> = [
  ['id_card', 'Ausweis / Pass', 'ID card / passport'],
  ['residence_permit', 'Aufenthaltstitel', 'Residence permit'],
  ['contract', 'Arbeitsvertrag', 'Employment contract'],
  ['bank_card', 'Bankkarte', 'Bank card'],
  ['old_payslip', 'Alte Lohnabrechnung', 'Previous payslip'],
];

function EmployeeForm({ isDe, clientId, initial, onDone, onCancel }: { isDe: boolean; clientId: string; initial?: Emp | null; onDone: (emp: Emp) => void; onCancel: () => void }) {
  const { success, error, info } = useSnackbar();
  const e0 = initial || ({} as Emp);
  const [step, setStep] = useState<number>(Math.min(Math.max(Number(e0.resume_step || 0), 0), 8));
  const [busy, setBusy] = useState(false);
  const [scanFiles, setScanFiles] = useState<Array<{ file: File; type: string }>>([]);
  const [confirm1, setConfirm1] = useState(false);
  const [confirm2, setConfirm2] = useState(false);
  const [d, setD] = useState<Record<string, any>>({
    first_name: e0.first_name || '',
    last_name: e0.last_name || '',
    birth_name: e0.birth_name || '',
    birth_date: toIso(e0.birth_date),
    birth_place: e0.birth_place || '',
    gender: e0.gender || 'männlich',
    nationality: e0.nationality || '',
    street: e0.street || '',
    house_number: e0.house_number || '',
    postal_code: e0.postal_code || '',
    city: e0.city || '',
    contact: e0.email || e0.phone || '',
    has_sv_number: e0.has_sv_number !== undefined ? Boolean(e0.has_sv_number) : true,
    sv_number: e0.sv_number || '',
    is_statutory_health: e0.is_statutory_health !== undefined ? Boolean(e0.is_statutory_health) : true,
    health_fund: e0.health_fund || '',
    tax_id: e0.tax_id || '',
    denomination: e0.denomination || 'keine',
    has_children: Boolean(e0.has_children),
    child_name: e0.child_name || '',
    child_birth_date: toIso(e0.child_birth_date),
    current_status: e0.current_status || 'Arbeitnehmer',
    other_job: e0.other_job || 'nein',
    other_employer: e0.other_employer || '',
    other_monthly_pay: e0.other_monthly_pay || '',
    other_since: e0.other_since || '',
    school_education: e0.school_education || 'Mittlere Reife',
    vocational_education: e0.vocational_education || 'Berufsausbildung',
    account_holder: e0.account_holder || '',
    iban: e0.iban || '',
    bic: e0.bic || '',
    start_date: toIso(e0.start_date),
    fixed_term_until: toIso(e0.fixed_term_until),
    job_title: e0.job_title && e0.job_title !== 'Immediate notification' ? e0.job_title : '',
    employment_type: e0.employment_type && e0.employment_type !== 'Sofortmeldung' ? (/^minijob/i.test(e0.employment_type) ? 'Minijob bis 603 €' : e0.employment_type) : 'Vollzeit',
    hours_per_week: e0.hours_per_week || '',
    vacation_days: e0.vacation_days || '',
    wage_amount: e0.wage_amount || '',
    document_sources: e0.document_sources || {},
  });
  const set = (k: string, v: any) => setD((s) => ({ ...s, [k]: v }));
  const steps = isDe
    ? ['Persönliche Angaben', 'Sozialversicherung', 'Steuerliche Angaben', 'Kinder', 'Status und weitere Jobs', 'Ausbildung', 'Bankverbindung', 'Beschäftigung', 'Bestätigen und absenden']
    : ['Personal details', 'Social security', 'Tax details', 'Children', 'Status and other jobs', 'Education', 'Bank details', 'Employment terms', 'Confirm and submit'];

  const payload = () => {
    const contact = String(d.contact || '').trim();
    const isEmail = contact.includes('@');
    return {
      ...(initial?.id ? { id: initial.id } : {}),
      client_id: clientId,
      employee_code: initial?.employee_code || '',
      first_name: d.first_name.trim(),
      last_name: d.last_name.trim(),
      birth_name: d.birth_name.trim() || d.last_name.trim(),
      birth_date: toDmy(d.birth_date),
      birth_place: d.birth_place.trim(),
      gender: d.gender,
      nationality: d.nationality.trim(),
      street: d.street.trim(),
      house_number: d.house_number.trim(),
      postal_code: d.postal_code.trim(),
      city: d.city.trim(),
      email: isEmail ? contact : '',
      phone: isEmail ? '' : contact,
      has_sv_number: d.has_sv_number,
      sv_number: d.has_sv_number ? d.sv_number.trim() : '',
      is_statutory_health: d.is_statutory_health,
      health_fund: d.health_fund.trim(),
      tax_id: d.tax_id.trim(),
      denomination: d.denomination,
      has_children: d.has_children,
      child_name: d.has_children ? d.child_name.trim() : '',
      child_birth_date: d.has_children ? toDmy(d.child_birth_date) : '',
      current_status: d.current_status,
      other_job: d.other_job,
      other_employer: d.other_job !== 'nein' ? d.other_employer.trim() : '',
      other_monthly_pay: d.other_job !== 'nein' ? d.other_monthly_pay.trim() : '',
      other_since: d.other_job !== 'nein' ? d.other_since.trim() : '',
      school_education: d.school_education,
      vocational_education: d.vocational_education,
      account_holder: d.account_holder.trim() || `${d.first_name} ${d.last_name}`.trim(),
      iban: d.iban.replace(/\s+/g, '').toUpperCase(),
      bic: d.bic.trim(),
      start_date: toDmy(d.start_date),
      fixed_term_until: toDmy(d.fixed_term_until),
      job_title: d.job_title.trim(),
      employment_type: d.employment_type,
      hours_per_week: String(d.hours_per_week).trim(),
      vacation_days: String(d.vacation_days).trim(),
      pay_type: 'Hourly wage',
      wage_amount: String(d.wage_amount).trim(),
      resume_step: step,
      document_sources: d.document_sources,
    };
  };

  const saveDraft = async () => {
    if (!d.first_name.trim() && !d.last_name.trim()) {
      error(isDe ? 'Bitte mindestens den Namen eingeben.' : 'Please enter at least the name.');
      return;
    }
    setBusy(true);
    const r = initial?.id
      ? await apiPut(`/payroll/employees/${encodeURIComponent(initial.id)}/draft`, payload())
      : await apiPost('/payroll/employees/draft', payload());
    setBusy(false);
    if (!r.ok || !r.data?.employee) {
      error(r.data?.error || (isDe ? 'Speichern fehlgeschlagen' : 'Save failed'));
      return;
    }
    success(isDe ? 'Entwurf gespeichert' : 'Draft saved');
    onDone(r.data.employee);
  };

  const scan = async () => {
    if (!scanFiles.length) return;
    setBusy(true);
    const fd = new FormData();
    fd.append('client_id', clientId);
    fd.append('doc_types', JSON.stringify(scanFiles.map((s) => s.type)));
    scanFiles.forEach((s) => fd.append('files', s.file, s.file.name));
    const r = await apiUpload('/payroll/employees/scan-docs', fd);
    setBusy(false);
    if (!r.ok) {
      error(r.data?.error || (isDe ? 'Lesen fehlgeschlagen' : 'Reading failed'));
      return;
    }
    const fields: Record<string, string> = r.data?.fields || {};
    let n = 0;
    setD((s) => {
      const next: Record<string, any> = { ...s, document_sources: { ...(s.document_sources || {}), ...(r.data?.sources || {}) } };
      for (const [k, v] of Object.entries(fields)) {
        if (!(k in next) || String(next[k] || '').trim()) continue;
        next[k] = /date|since|until/.test(k) ? toIso(v) || v : v;
        n++;
      }
      return next;
    });
    setScanFiles([]);
    info(isDe ? `${n} Felder aus den Unterlagen übernommen – bitte prüfen.` : `${n} fields filled from the documents – please check.`);
  };

  const submit = async () => {
    if (!confirm1 || !confirm2) return;
    setBusy(true);
    const body = { ...payload(), onboarding_status: 'IN_REVIEW' };
    const r = initial?.id ? await apiPut(`/payroll/employees/${encodeURIComponent(initial.id)}`, body) : await apiPost('/payroll/employees', body);
    setBusy(false);
    const res = { ok: r.ok };
    const data = r.data;
    const emp = data?.employee || (data?.id ? data : null);
    if (!res.ok || !emp) {
      error(data?.error || (isDe ? 'Mitarbeiter konnte nicht gespeichert werden.' : 'Could not save the employee.'));
      return;
    }
    success(isDe ? 'An FinTax gesendet – wird geprüft.' : 'Sent to FinTax – being reviewed.');
    onDone(emp);
  };

  const monthly = monthlyApprox({ pay_type: 'Hourly wage', wage_amount: d.wage_amount, hours_per_week: d.hours_per_week });
  const grid: CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 };

  const body = (() => {
    switch (step) {
      case 0:
        return (
          <>
            <div style={{ background: '#f8fafc', border: `1px dashed ${C.border}`, borderRadius: 12, padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ fontWeight: 800, fontSize: 13.5 }}>{isDe ? 'Unterlagen hochladen – wir füllen das Formular aus' : 'Upload documents – we fill in the form'}</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {DOC_TYPES.map(([t, de, en]) => (
                  <label key={t} style={{ ...btnSmall, cursor: 'pointer' }}>
                    + {isDe ? de : en}
                    <input type="file" accept=".pdf,.jpg,.jpeg,.png,image/*" style={{ display: 'none' }} onChange={(e) => { const file = e.target.files?.[0]; if (file) setScanFiles((s) => [...s, { file, type: t }]); }} />
                  </label>
                ))}
              </div>
              {scanFiles.length > 0 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 12.5 }}>
                  {scanFiles.map((s, i) => (
                    <span key={i} style={{ background: '#e0f2fe', borderRadius: 8, padding: '3px 8px' }}>
                      {s.file.name}
                    </span>
                  ))}
                  <button type="button" style={btnPrimary} disabled={busy} onClick={scan}>
                    {busy ? (isDe ? 'Lese…' : 'Reading…') : isDe ? 'Unterlagen auslesen' : 'Read documents'}
                  </button>
                </div>
              )}
            </div>
            <div style={grid}>
              <Field label={isDe ? 'Nachname' : 'Last name'} required><input style={inputStyle} value={d.last_name} onChange={(e) => set('last_name', e.target.value)} /></Field>
              <Field label={isDe ? 'Vorname' : 'First name'} required><input style={inputStyle} value={d.first_name} onChange={(e) => set('first_name', e.target.value)} /></Field>
              <Field label={isDe ? 'Geburtsname' : 'Birth name'} required><input style={inputStyle} value={d.birth_name} onChange={(e) => set('birth_name', e.target.value)} /></Field>
              <Field label={isDe ? 'Geburtsdatum' : 'Birth date'} required><input type="date" style={inputStyle} value={d.birth_date} onChange={(e) => set('birth_date', e.target.value)} /></Field>
              <Field label={isDe ? 'Geburtsort' : 'Birth place'} required><input style={inputStyle} value={d.birth_place} onChange={(e) => set('birth_place', e.target.value)} /></Field>
              <Field label={isDe ? 'Staatsangehörigkeit' : 'Nationality'} required><input style={inputStyle} value={d.nationality} onChange={(e) => set('nationality', e.target.value)} /></Field>
            </div>
            <Field label={isDe ? 'Geschlecht' : 'Gender'} required>
              <Chips options={[['männlich', isDe ? 'männlich' : 'male'], ['weiblich', isDe ? 'weiblich' : 'female'], ['divers', isDe ? 'divers' : 'diverse'], ['unbestimmt', isDe ? 'unbestimmt' : 'unspecified']]} value={d.gender} onChange={(v) => set('gender', v)} />
            </Field>
            <div style={grid}>
              <Field label={isDe ? 'Straße' : 'Street'} required><input style={inputStyle} value={d.street} onChange={(e) => set('street', e.target.value)} /></Field>
              <Field label={isDe ? 'Nr.' : 'No.'} required><input style={inputStyle} value={d.house_number} onChange={(e) => set('house_number', e.target.value)} /></Field>
              <Field label={isDe ? 'PLZ' : 'ZIP'} required><input style={inputStyle} value={d.postal_code} onChange={(e) => set('postal_code', e.target.value)} /></Field>
              <Field label={isDe ? 'Ort' : 'City'} required><input style={inputStyle} value={d.city} onChange={(e) => set('city', e.target.value)} /></Field>
              <Field label={isDe ? 'Telefon / E-Mail' : 'Phone / e-mail'}><input style={inputStyle} value={d.contact} onChange={(e) => set('contact', e.target.value)} /></Field>
            </div>
          </>
        );
      case 1:
        return (
          <>
            <Field label={isDe ? 'Hat er/sie eine Sozialversicherungsnummer?' : 'Does he/she have an SV number?'} required>
              <Chips options={[['yes', isDe ? 'ja' : 'yes'], ['no', isDe ? 'nein' : 'no']]} value={d.has_sv_number ? 'yes' : 'no'} onChange={(v) => set('has_sv_number', v === 'yes')} />
            </Field>
            {d.has_sv_number && (
              <Field label={isDe ? 'Sozialversicherungsnummer' : 'SV number'} required><input style={inputStyle} value={d.sv_number} onChange={(e) => set('sv_number', e.target.value.toUpperCase())} /></Field>
            )}
            <Field label={isDe ? 'Krankenversicherung' : 'Health insurance'} required>
              <Chips options={[['statutory', isDe ? 'gesetzlich' : 'statutory'], ['private', isDe ? 'privat' : 'private']]} value={d.is_statutory_health ? 'statutory' : 'private'} onChange={(v) => set('is_statutory_health', v === 'statutory')} />
            </Field>
            <Field label={isDe ? 'Krankenkasse' : 'Health fund'} required><input style={inputStyle} value={d.health_fund} onChange={(e) => set('health_fund', e.target.value)} placeholder="z. B. AOK Hessen" /></Field>
          </>
        );
      case 2:
        return (
          <>
            <Field label={isDe ? 'Steuer-Identifikationsnummer' : 'Tax ID'} required><input style={inputStyle} value={d.tax_id} onChange={(e) => set('tax_id', e.target.value)} /></Field>
            <Field label={isDe ? 'Konfession' : 'Denomination'} required>
              <Chips
                options={[['keine', isDe ? 'keine' : 'none'], ['evangelisch', isDe ? 'evangelisch' : 'Protestant'], ['röm.-kath.', isDe ? 'röm.-kath.' : 'Roman Catholic'], ['altkath.', isDe ? 'altkath.' : 'Old Catholic'], ['freireligiös', isDe ? 'freireligiös' : 'free religious'], ['jüdisch', isDe ? 'jüdisch' : 'Jewish'], ['sonstige', isDe ? 'sonstige' : 'other']]}
                value={d.denomination}
                onChange={(v) => set('denomination', v)}
              />
            </Field>
          </>
        );
      case 3:
        return (
          <>
            <Field label={isDe ? 'Hat er/sie Kinder?' : 'Does he/she have children?'} required>
              <Chips options={[['yes', isDe ? 'ja' : 'yes'], ['no', isDe ? 'nein' : 'no']]} value={d.has_children ? 'yes' : 'no'} onChange={(v) => set('has_children', v === 'yes')} />
            </Field>
            {d.has_children && (
              <div style={grid}>
                <Field label={isDe ? 'Vorname Kind 1' : 'Child 1 first name'} required><input style={inputStyle} value={d.child_name} onChange={(e) => set('child_name', e.target.value)} /></Field>
                <Field label={isDe ? 'Geburtsdatum' : 'Birth date'} required><input type="date" style={inputStyle} value={d.child_birth_date} onChange={(e) => set('child_birth_date', e.target.value)} /></Field>
              </div>
            )}
          </>
        );
      case 4:
        return (
          <>
            <Field label={isDe ? 'Was ist er/sie zurzeit?' : 'Current status'} required>
              <Chips
                options={[['Arbeitnehmer', isDe ? 'Arbeitnehmer' : 'Employee'], ['Schüler', isDe ? 'Schüler' : 'School pupil'], ['Student', isDe ? 'Student' : 'University student'], ['Rentner', isDe ? 'Rentner' : 'Pensioner'], ['arbeitslos', isDe ? 'arbeitslos' : 'Unemployed'], ['Elternzeit', isDe ? 'Elternzeit' : 'Parental leave'], ['Hausfrau/-mann', isDe ? 'Hausfrau/-mann' : 'Homemaker'], ['selbstständig', isDe ? 'selbstständig' : 'Self-employed']]}
                value={d.current_status}
                onChange={(v) => set('current_status', v)}
              />
            </Field>
            <Field label={isDe ? 'Weitere Beschäftigungen?' : 'Other jobs?'} required>
              <Chips options={[['nein', isDe ? 'nein' : 'no'], ['Minijob', isDe ? 'Minijob' : 'Mini-job'], ['Hauptjob', isDe ? 'Hauptjob' : 'Main job'], ['kurzfristig', isDe ? 'kurzfristig' : 'Short-term']]} value={d.other_job} onChange={(v) => set('other_job', v)} />
            </Field>
            {d.other_job !== 'nein' && (
              <div style={grid}>
                <Field label={isDe ? 'Arbeitgeber' : 'Employer'} required><input style={inputStyle} value={d.other_employer} onChange={(e) => set('other_employer', e.target.value)} /></Field>
                <Field label={isDe ? '€ / Monat' : '€ / month'} required><input style={inputStyle} value={d.other_monthly_pay} onChange={(e) => set('other_monthly_pay', e.target.value)} /></Field>
                <Field label={isDe ? 'seit' : 'since'} required><input style={inputStyle} value={d.other_since} onChange={(e) => set('other_since', e.target.value)} placeholder="MM.JJJJ" /></Field>
              </div>
            )}
          </>
        );
      case 5:
        return (
          <>
            <Field label={isDe ? 'Höchster Schulabschluss' : 'Highest school education'} required>
              <Chips options={[['ohne', isDe ? 'ohne' : 'none'], ['Hauptschule', 'Hauptschule'], ['Mittlere Reife', 'Mittlere Reife'], ['Abitur', 'Abitur'], ['unbekannt', isDe ? 'unbekannt' : 'unknown']]} value={d.school_education} onChange={(v) => set('school_education', v)} />
            </Field>
            <Field label={isDe ? 'Höchste Berufsausbildung' : 'Highest professional education'} required>
              <Chips options={[['ohne', isDe ? 'ohne' : 'none'], ['Berufsausbildung', isDe ? 'Berufsausbildung' : 'Vocational training'], ['Meister', 'Meister'], ['Bachelor', 'Bachelor'], ['Diplom/Master', 'Diplom/Master'], ['Promotion', isDe ? 'Promotion' : 'Doctorate'], ['unbekannt', isDe ? 'unbekannt' : 'unknown']]} value={d.vocational_education} onChange={(v) => set('vocational_education', v)} />
            </Field>
          </>
        );
      case 6:
        return (
          <div style={grid}>
            <Field label={isDe ? 'Kontoinhaber' : 'Account holder'} required><input style={inputStyle} value={d.account_holder} onChange={(e) => set('account_holder', e.target.value)} /></Field>
            <Field label="IBAN" required><input style={inputStyle} value={d.iban} onChange={(e) => set('iban', e.target.value.toUpperCase())} /></Field>
            <Field label="BIC"><input style={inputStyle} value={d.bic} onChange={(e) => set('bic', e.target.value.toUpperCase())} /></Field>
          </div>
        );
      case 7:
        return (
          <>
            <div style={grid}>
              <Field label={isDe ? 'Wann fängt der Mitarbeiter an?' : 'Start date'} required><input type="date" style={inputStyle} value={d.start_date} onChange={(e) => set('start_date', e.target.value)} /></Field>
              <Field label={isDe ? 'Befristet bis (optional)' : 'Fixed term until (optional)'}><input type="date" style={inputStyle} value={d.fixed_term_until} onChange={(e) => set('fixed_term_until', e.target.value)} /></Field>
              <Field label={isDe ? 'Was macht der Mitarbeiter bei Ihnen?' : 'Job title / position'} required><input style={inputStyle} value={d.job_title} onChange={(e) => set('job_title', e.target.value)} /></Field>
            </div>
            <Field label={isDe ? 'Wie wird er/sie beschäftigt?' : 'Employment type'} required>
              <Chips options={EMPLOYMENT_TYPES.map(([de, en]) => [de, isDe ? de : en])} value={d.employment_type} onChange={(v) => set('employment_type', v)} />
            </Field>
            <div style={grid}>
              <Field label={isDe ? 'Std./Woche' : 'Hours/week'} required><input style={inputStyle} value={d.hours_per_week} onChange={(e) => set('hours_per_week', e.target.value)} /></Field>
              <Field label={isDe ? 'Urlaubstage' : 'Vacation days'} required><input style={inputStyle} value={d.vacation_days} onChange={(e) => set('vacation_days', e.target.value)} /></Field>
              <Field label={isDe ? 'Stundenlohn in €' : 'Hourly wage in €'} required><input style={inputStyle} value={d.wage_amount} onChange={(e) => set('wage_amount', e.target.value)} /></Field>
            </div>
            {monthly !== null && (
              <div style={{ fontSize: 13, color: C.text2 }}>
                {isDe ? 'ca.' : 'approx.'} {fmtEur(monthly, isDe)} / {isDe ? 'Monat' : 'month'}
                {monthly <= MINIJOB_LIMIT && ` · ${isDe ? 'Minijob-Bereich' : 'mini-job range'}`}
                {monthly > MINIJOB_LIMIT && monthly <= MIDIJOB_LIMIT && ` · ${isDe ? 'Übergangsbereich (Midijob)' : 'transition range (Midijob)'}`}
              </div>
            )}
          </>
        );
      default:
        return (
          <>
            <div style={{ fontSize: 13.5, color: C.text2 }}>
              {fullName({ ...(d as any), id: '', status: 'ACTIVE' })} · {d.job_title || '—'} · {empTypeLabel(d.employment_type, isDe)} · {isDe ? 'Beginn' : 'Start'} {toDmy(d.start_date) || '—'}
            </div>
            <label style={{ display: 'flex', gap: 8, fontSize: 13.5 }}>
              <input type="checkbox" checked={confirm1} onChange={(e) => setConfirm1(e.target.checked)} />
              {isDe ? 'Ich bestätige, dass die Angaben mit den Unterlagen des Mitarbeiters übereinstimmen.' : "I confirm that the details match the employee's documents."}
            </label>
            <label style={{ display: 'flex', gap: 8, fontSize: 13.5 }}>
              <input type="checkbox" checked={confirm2} onChange={(e) => setConfirm2(e.target.checked)} />
              {isDe ? 'Ich habe die Datenschutzhinweise gelesen.' : 'I have read the privacy policy.'}
            </label>
          </>
        );
    }
  })();

  return (
    <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', gap: 4 }}>
        {steps.map((_, i) => (
          <div key={i} style={{ flex: 1, height: 5, borderRadius: 9, background: i <= step ? C.primary : '#e2e8f0' }} />
        ))}
      </div>
      <div style={{ fontWeight: 900, fontSize: 17 }}>
        {step + 1}/{steps.length} · {steps[step]}
      </div>
      {body}
      <div style={{ display: 'flex', gap: 8, justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" style={btnSmall} disabled={busy} onClick={step === 0 ? onCancel : () => setStep(step - 1)}>
            {step === 0 ? (isDe ? 'Abbrechen' : 'Cancel') : isDe ? '← Zurück' : '← Back'}
          </button>
          <button type="button" style={btnSmall} disabled={busy} onClick={saveDraft}>
            {isDe ? 'Entwurf speichern' : 'Save draft'}
          </button>
        </div>
        {step < steps.length - 1 ? (
          <button type="button" style={btnPrimary} onClick={() => setStep(step + 1)}>
            {isDe ? 'Weiter →' : 'Next →'}
          </button>
        ) : (
          <button type="button" style={{ ...btnPrimary, background: '#10b981', opacity: !confirm1 || !confirm2 || busy ? 0.6 : 1 }} disabled={!confirm1 || !confirm2 || busy} onClick={submit}>
            {busy ? (isDe ? 'Sende…' : 'Sending…') : isDe ? 'An FinTax senden' : 'Send to FinTax'}
          </button>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Change pay or hours                                                  */
/* ------------------------------------------------------------------ */
function ChangePay({ isDe, emp, onDone, onCancel }: { isDe: boolean; emp: Emp; onDone: (e: Emp) => void; onCancel: () => void }) {
  const { success, error } = useSnackbar();
  const [type, setType] = useState(/^minijob/i.test(String(emp.employment_type || '')) ? 'Minijob bis 603 €' : emp.employment_type || 'Teilzeit');
  const [validFrom, setValidFrom] = useState('');
  const [hours, setHours] = useState(String(emp.hours_per_week || ''));
  const [payType, setPayType] = useState<'Hourly wage' | 'Monthly salary'>(/month|monat/i.test(String(emp.pay_type || '')) ? 'Monthly salary' : 'Hourly wage');
  const [pay, setPay] = useState(String(emp.wage_amount || ''));
  const [busy, setBusy] = useState(false);
  const monthly = monthlyApprox({ pay_type: payType, wage_amount: pay, hours_per_week: hours });
  const send = async () => {
    if (!validFrom || !pay.trim()) return;
    setBusy(true);
    const r = await apiPost(`/payroll/employees/${encodeURIComponent(emp.id)}/events`, {
      type: 'PAY_CHANGE',
      date: toDmy(validFrom),
      employment_type: type,
      hours_per_week: hours.trim(),
      pay_type: payType,
      wage_amount: pay.trim(),
      details: `Pay/hours change from ${toDmy(validFrom)}: ${empTypeLabel(type, false)}, ${hours.trim()} h/week, €${pay.trim()}${payType === 'Hourly wage' ? '/h' : '/month'}${monthly !== null ? ` (approx. €${monthly.toFixed(2)}/month)` : ''}`,
    });
    setBusy(false);
    if (!r.ok) {
      error(r.data?.error || (isDe ? 'Senden fehlgeschlagen' : 'Sending failed'));
      return;
    }
    success(isDe ? 'Änderung an FinTax gemeldet' : 'Change reported to FinTax');
    onDone(r.data.employee || emp);
  };
  return (
    <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ fontWeight: 900, fontSize: 17 }}>
        {isDe ? 'Lohn oder Stunden ändern' : 'Change pay or hours'} · {fullName(emp)}
      </div>
      <Field label={isDe ? 'Beschäftigungsart' : 'Employment type'} required>
        <Chips options={EMPLOYMENT_TYPES.map(([de, en]) => [de, isDe ? de : en])} value={type} onChange={setType} />
      </Field>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
        <Field label={isDe ? 'Gültig ab' : 'Valid from'} required><input type="date" style={inputStyle} value={validFrom} onChange={(e) => setValidFrom(e.target.value)} /></Field>
        <Field label={isDe ? 'Std./Woche' : 'Hours/week'}><input style={inputStyle} value={hours} onChange={(e) => setHours(e.target.value)} /></Field>
        <Field label={payType === 'Hourly wage' ? (isDe ? 'Stundenlohn €' : 'Hourly wage €') : isDe ? 'Monatsgehalt €' : 'Monthly salary €'} required><input style={inputStyle} value={pay} onChange={(e) => setPay(e.target.value)} /></Field>
      </div>
      <Chips options={[['Hourly wage', isDe ? 'Stundenlohn' : 'Hourly wage'], ['Monthly salary', isDe ? 'Monatsgehalt' : 'Monthly salary']]} value={payType} onChange={(v) => setPayType(v as any)} />
      {monthly !== null && (
        <div
          style={{
            borderRadius: 12,
            padding: 10,
            fontSize: 13,
            fontWeight: 700,
            background: monthly <= MINIJOB_LIMIT ? '#eff6ff' : monthly <= MIDIJOB_LIMIT ? C.amberBg : '#f1f5f9',
            color: monthly <= MINIJOB_LIMIT ? '#1d4ed8' : monthly <= MIDIJOB_LIMIT ? C.amber : C.text2,
          }}
        >
          {isDe ? 'ca.' : 'approx.'} {fmtEur(monthly, isDe)} / {isDe ? 'Monat' : 'month'} ·{' '}
          {monthly <= MINIJOB_LIMIT
            ? isDe ? `Minijob (bis ${MINIJOB_LIMIT} €)` : `Mini-job (up to €${MINIJOB_LIMIT})`
            : monthly <= MIDIJOB_LIMIT
              ? isDe ? `Übergangsbereich / Midijob (bis ${MIDIJOB_LIMIT} €)` : `Transition range / Midijob (up to €${MIDIJOB_LIMIT})`
              : isDe ? 'Normale Beschäftigung' : 'Regular employment'}
        </div>
      )}
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
        <button type="button" style={btnSmall} disabled={busy} onClick={onCancel}>{isDe ? 'Abbrechen' : 'Cancel'}</button>
        <button type="button" style={{ ...btnPrimary, opacity: !validFrom || !pay.trim() || busy ? 0.6 : 1 }} disabled={!validFrom || !pay.trim() || busy} onClick={send}>
          {busy ? (isDe ? 'Sende…' : 'Sending…') : isDe ? 'Änderung senden' : 'Send change'}
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Employee detail                                                      */
/* ------------------------------------------------------------------ */
function EmployeeDetail({ isDe, clientId, emp, queries, onChanged, onEdit, onChangePay }: { isDe: boolean; clientId: string; emp: Emp; queries: Overview['queries']; onChanged: () => void; onEdit: () => void; onChangePay: () => void }) {
  const { success, error } = useSnackbar();
  const [payslips, setPayslips] = useState<any[] | null>(null);
  const [modal, setModal] = useState<null | 'sick' | 'leaving'>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState(false);
  const ob = String(emp.onboarding_status || '').toUpperCase();
  const badge = empBadge(emp, isDe);
  const myQueries = queries.filter((q) => q.emp_id === emp.id);

  useEffect(() => {
    apiGet<any>(`/payroll/payslip-files?client_id=${encodeURIComponent(clientId)}&employee_id=${encodeURIComponent(emp.id)}`).then((r) => setPayslips(Array.isArray(r?.payslips) ? r.payslips : []));
  }, [clientId, emp.id]);

  const sendEvent = async () => {
    if (!from) return;
    setBusy(true);
    const r =
      modal === 'sick'
        ? await apiPost(`/payroll/employees/${encodeURIComponent(emp.id)}/events`, { type: 'SICK_NOTE', date: toDmy(from), details: `Sick note: ${toDmy(from)} to ${toDmy(to) || 'open'}` })
        : await apiPost(`/payroll/employees/${encodeURIComponent(emp.id)}/events`, { type: 'LEAVING', leaving_date: toDmy(from) });
    setBusy(false);
    if (!r.ok) {
      error(r.data?.error || (isDe ? 'Senden fehlgeschlagen' : 'Sending failed'));
      return;
    }
    success(modal === 'sick' ? (isDe ? 'Krankmeldung gemeldet' : 'Sick note reported') : isDe ? 'Austritt gemeldet' : 'Leaving reported');
    setModal(null);
    setFrom('');
    setTo('');
    onChanged();
  };

  const row = (label: string, value: any) => (
    <div key={label} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '9px 0', borderTop: `1px solid ${C.border}`, fontSize: 13.5 }}>
      <span style={{ color: C.text2 }}>{label}</span>
      <span style={{ fontWeight: 700, textAlign: 'right' }}>{value === undefined || value === null || value === '' ? '—' : String(value)}</span>
    </div>
  );
  const monthly = monthlyApprox(emp);
  const history: any[] = Array.isArray(emp.history_json) ? emp.history_json : [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ ...card, display: 'flex', gap: 14, alignItems: 'center' }}>
        <div style={{ width: 54, height: 54, borderRadius: 999, background: '#e0f2f1', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 900 }}>{initials(emp)}</div>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 900, fontSize: 19 }}>{fullName(emp)}</div>
          <div style={{ fontSize: 13, color: C.text2 }}>
            {emp.job_title && emp.job_title !== 'Immediate notification' ? emp.job_title : '—'} · {empTypeLabel(String(emp.employment_type || ''), isDe)}
            {emp.employee_code ? ` · ${isDe ? 'Pers.-Nr.' : 'Pers. no.'} ${emp.employee_code}` : ''}
          </div>
        </div>
        {emp.status === 'LEFT' ? (
          <span style={{ background: '#f1f5f9', color: C.text2, borderRadius: 8, padding: '4px 10px', fontWeight: 800, fontSize: 12 }}>{isDe ? 'Ausgetreten' : 'Left'}</span>
        ) : (
          badge && <span style={{ background: badge.bg, color: badge.fg, borderRadius: 8, padding: '4px 10px', fontWeight: 800, fontSize: 12 }}>{badge.text}</span>
        )}
      </div>

      {myQueries.map((q) => (
        <QueryCard key={q.id} isDe={isDe} clientId={clientId} q={q} onAnswered={onChanged} />
      ))}

      {(ob === 'DRAFT' || ob === 'DATA_MISSING') && (
        <button type="button" onClick={onEdit} style={{ ...btnPrimary, background: C.red }}>
          {ob === 'DRAFT' ? (isDe ? 'Entwurf weiter ausfüllen' : 'Continue the draft') : isDe ? 'Jetzt vervollständigen' : 'Complete now'}
        </button>
      )}

      {emp.status === 'ACTIVE' && ob !== 'DRAFT' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 8 }}>
          <button type="button" style={{ ...btnSmall, borderRadius: 12, padding: 12 }} onClick={() => setModal('sick')}>🤒 {isDe ? 'Krank melden' : 'Report sick'}</button>
          <button type="button" style={{ ...btnSmall, borderRadius: 12, padding: 12 }} onClick={onChangePay}>💶 {isDe ? 'Lohn / Stunden ändern' : 'Change pay or hours'}</button>
          <button type="button" style={{ ...btnSmall, borderRadius: 12, padding: 12, color: C.red }} onClick={() => setModal('leaving')}>🚪 {isDe ? 'Austritt melden' : 'Report leaving'}</button>
        </div>
      )}

      <div style={card}>
        <div style={{ fontWeight: 800, marginBottom: 6 }}>{isDe ? 'Lohnabrechnungen' : 'Payslips'}</div>
        {payslips === null ? (
          <div style={{ color: C.text2, fontSize: 13 }}>{isDe ? 'Lade…' : 'Loading…'}</div>
        ) : payslips.length === 0 ? (
          <div style={{ color: C.text2, fontSize: 13 }}>{isDe ? 'Noch keine Lohnabrechnungen.' : 'No payslips yet.'}</div>
        ) : (
          payslips.map((p) => {
            const [y, m] = String(p.period || '').split('-');
            const label = `${(isDe ? MONTHS_DE : MONTHS_EN)[Number(m) - 1] || p.period} ${y || ''}`;
            return (
              <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 0', borderTop: `1px solid ${C.border}` }}>
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 700 }}>{label}</div>
                  <div style={{ fontSize: 12.5, color: C.text2 }}>
                    {isDe ? 'Netto' : 'Net'} {fmtEur(p.net, isDe)} · {isDe ? 'Brutto' : 'Gross'} {fmtEur(p.gross, isDe)}
                  </div>
                </div>
                <button
                  type="button"
                  style={btnSmall}
                  onClick={() => openAuthenticatedFileInNewTab(`${API_BASE}/payroll/payslip-files/${encodeURIComponent(p.id)}/file`).catch((e) => error(e?.message || 'Error'))}
                >
                  PDF
                </button>
              </div>
            );
          })
        )}
      </div>

      <div style={card}>
        <div style={{ fontWeight: 800, marginBottom: 2 }}>{isDe ? 'Beschäftigung' : 'Employment'}</div>
        {row(isDe ? 'Beginn' : 'Start', emp.start_date)}
        {row(isDe ? 'Art' : 'Type', empTypeLabel(String(emp.employment_type || ''), isDe))}
        {row(isDe ? 'Std./Woche' : 'Hours/week', emp.hours_per_week)}
        {row(isDe ? 'Lohn' : 'Pay', emp.wage_amount ? `${emp.wage_amount} €${/month|monat/i.test(String(emp.pay_type || '')) ? '' : '/h'}` : '')}
        {row(isDe ? 'Monatlich ca.' : 'Monthly approx.', monthly !== null ? fmtEur(monthly, isDe) : '')}
        {row(isDe ? 'Urlaubstage' : 'Vacation days', emp.vacation_days)}
        {emp.leaving_date && row(isDe ? 'Austritt' : 'Leaving', emp.leaving_date)}
      </div>
      <div style={card}>
        <div style={{ fontWeight: 800, marginBottom: 2 }}>{isDe ? 'Person' : 'Personal'}</div>
        {row(isDe ? 'Geburtsdatum' : 'Date of birth', emp.birth_date)}
        {row(isDe ? 'Staatsangehörigkeit' : 'Nationality', emp.nationality)}
        {row(isDe ? 'Adresse' : 'Address', [emp.street, emp.house_number, emp.postal_code, emp.city].filter(Boolean).join(' '))}
        {row(isDe ? 'SV-Nummer' : 'SV number', emp.sv_number)}
        {row(isDe ? 'Krankenkasse' : 'Health insurer', emp.health_fund)}
        {row(isDe ? 'Steuer-ID' : 'Tax ID', emp.tax_id)}
        {row('IBAN', emp.iban ? `${String(emp.iban).slice(0, 4)} ··· ${String(emp.iban).slice(-4)}` : '')}
      </div>
      {history.length > 0 && (
        <div style={card}>
          <div style={{ fontWeight: 800, marginBottom: 6 }}>{isDe ? 'Verlauf' : 'History'}</div>
          {[...history].reverse().map((h, i) => (
            <div key={i} style={{ fontSize: 13, padding: '5px 0', borderTop: i ? `1px solid ${C.border}` : 'none' }}>
              <span style={{ color: C.text2 }}>{h.date}</span> · {h.event}
              {h.details ? <span style={{ color: C.text2 }}> – {h.details}</span> : null}
            </div>
          ))}
        </div>
      )}

      {modal && (
        <div style={overlay} onClick={() => !busy && setModal(null)}>
          <div style={{ ...card, width: '100%', maxWidth: 420, display: 'flex', flexDirection: 'column', gap: 10 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ fontWeight: 900, fontSize: 17 }}>{modal === 'sick' ? (isDe ? 'Krankmeldung erfassen' : 'Report sick note') : isDe ? 'Austritt melden' : 'Report leaving'}</div>
            <Field label={modal === 'sick' ? (isDe ? 'Von' : 'From') : isDe ? 'Austrittsdatum' : 'Leaving date'} required>
              <input type="date" style={inputStyle} value={from} onChange={(e) => setFrom(e.target.value)} />
            </Field>
            {modal === 'sick' && (
              <Field label={isDe ? 'Bis (voraussichtlich)' : 'To (expected)'}>
                <input type="date" style={inputStyle} value={to} onChange={(e) => setTo(e.target.value)} />
              </Field>
            )}
            {modal === 'leaving' && (
              <div style={{ fontSize: 12.5, color: C.text2 }}>
                {isDe ? 'Mitarbeiter werden nie gelöscht – sie wandern nach „Ausgetreten“.' : 'Employees are never deleted – they move to “Left”.'}
              </div>
            )}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button type="button" style={btnSmall} disabled={busy} onClick={() => setModal(null)}>{isDe ? 'Abbrechen' : 'Cancel'}</button>
              <button type="button" style={{ ...btnPrimary, background: modal === 'leaving' ? C.red : C.primary, opacity: !from || busy ? 0.6 : 1 }} disabled={!from || busy} onClick={sendEvent}>
                {busy ? (isDe ? 'Sende…' : 'Sending…') : isDe ? 'Melden' : 'Report'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Timesheets                                                           */
/* ------------------------------------------------------------------ */
function Timesheets({ isDe, clientId, employees, sent, onDone }: { isDe: boolean; clientId: string; employees: Emp[]; sent: any[]; onDone: () => void }) {
  const { success, error } = useSnackbar();
  const now = new Date();
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const periods = [prev, now].map((dt) => ({
    period: `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`,
    label: `${(isDe ? MONTHS_DE : MONTHS_EN)[dt.getMonth()]} ${dt.getFullYear()}`,
  }));
  const [period, setPeriod] = useState(periods[1].period);
  const [mode, setMode] = useState<'file' | 'hours'>('file');
  const [file, setFile] = useState<File | null>(null);
  const [hours, setHours] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const active = employees.filter((e) => e.status === 'ACTIVE' && String(e.onboarding_status || '').toUpperCase() !== 'DRAFT');

  const send = async () => {
    const map: Record<string, string> = {};
    for (const e of active) if ((hours[e.id] || '').trim()) map[fullName(e)] = hours[e.id].trim();
    if (mode === 'file' ? !file : Object.keys(map).length === 0) {
      error(isDe ? 'Bitte einen Stundenzettel hochladen oder Stunden eingeben.' : 'Please upload a timesheet or enter hours.');
      return;
    }
    setBusy(true);
    const fd = new FormData();
    fd.append('client_id', clientId);
    fd.append('period', period);
    fd.append('mode', mode);
    if (mode === 'hours') fd.append('hours_json', JSON.stringify(map));
    if (mode === 'file' && file) fd.append('file', file, file.name);
    const r = await apiUpload('/payroll/timesheets', fd);
    setBusy(false);
    if (!r.ok || r.data?.success === false) {
      error(r.data?.error || (isDe ? 'Senden fehlgeschlagen' : 'Sending failed'));
      return;
    }
    success(isDe ? 'Stundenzettel an FinTax gesendet' : 'Timesheets sent to FinTax');
    setFile(null);
    setHours({});
    onDone();
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ fontSize: 13, color: C.text2 }}>{isDe ? 'Bitte bis zum 25. des Monats senden.' : 'Please send by the 25th of the month.'}</div>
        <Field label={isDe ? 'Monat' : 'Month'} required>
          <Chips options={periods.map((p) => [p.period, p.label])} value={period} onChange={setPeriod} />
        </Field>
        <Chips options={[['file', isDe ? 'Foto oder Datei' : 'Photo or file'], ['hours', isDe ? 'Stunden eingeben' : 'Type in hours']]} value={mode} onChange={(v) => setMode(v as any)} />
        {mode === 'file' ? (
          <label style={{ ...btnSmall, borderStyle: 'dashed', textAlign: 'center', padding: 18, borderRadius: 14, color: C.primary }}>
            📷 {file ? file.name : isDe ? 'Stundenzettel hochladen (PDF, Foto, Excel)' : 'Upload timesheet (PDF, photo, Excel)'}
            <input type="file" accept=".pdf,.jpg,.jpeg,.png,.xlsx,.xls,.csv,image/*" style={{ display: 'none' }} onChange={(e) => setFile(e.target.files?.[0] || null)} />
          </label>
        ) : active.length === 0 ? (
          <div style={{ color: C.text2, fontSize: 13 }}>{isDe ? 'Keine aktiven Mitarbeiter.' : 'No active employees.'}</div>
        ) : (
          active.map((e) => (
            <div key={e.id} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{ flex: 1, fontWeight: 700, fontSize: 14 }}>{fullName(e)}</div>
              <input style={{ ...inputStyle, width: 120 }} value={hours[e.id] || ''} onChange={(ev) => setHours((h) => ({ ...h, [e.id]: ev.target.value }))} placeholder={isDe ? 'Stunden' : 'Hours'} />
            </div>
          ))
        )}
        <button type="button" style={{ ...btnPrimary, opacity: busy ? 0.6 : 1 }} disabled={busy} onClick={send}>
          {busy ? (isDe ? 'Sende…' : 'Sending…') : isDe ? 'An FinTax senden' : 'Send to FinTax'}
        </button>
      </div>
      {sent.length > 0 && (
        <div style={card}>
          <div style={{ fontWeight: 800, marginBottom: 6 }}>{isDe ? 'Gesendet' : 'Sent'}</div>
          {sent.map((t: any) => (
            <div key={t.id || `${t.period}-${t.created_at}`} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderTop: `1px solid ${C.border}`, fontSize: 13.5 }}>
              <span>
                {t.period} · {t.mode === 'file' ? (t.filename || (isDe ? 'Datei' : 'File')) : isDe ? 'Stunden' : 'Hours'}
              </span>
              <span style={{ color: String(t.status || '').toUpperCase() === 'APPROVED' ? C.green : C.amber, fontWeight: 700 }}>
                {String(t.status || '').toUpperCase() === 'APPROVED' ? (isDe ? 'Erfasst' : 'Entered') : isDe ? 'Gesendet' : 'Sent'}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Payroll start                                                        */
/* ------------------------------------------------------------------ */
export function ClientPayrollModule({ isDe, clientId, onTitleChange }: { isDe: boolean; clientId: string; onTitleChange: (title: string | null, subtitle?: string) => void }) {
  const [ov, setOv] = useState<Overview | null>(null);
  const [view, setView] = useState<View>({ id: 'start' });
  const [tab, setTab] = useState<'active' | 'left'>('active');
  const [actionOpen, setActionOpen] = useState(false);

  const load = useCallback(async () => {
    const r = await apiGet<any>(`/payroll/overview?client_id=${encodeURIComponent(clientId)}`);
    setOv({
      employees: Array.isArray(r?.employees) ? r.employees : [],
      timesheets: Array.isArray(r?.timesheets) ? r.timesheets : [],
      sofortmeldungRequired: Boolean(r?.sofortmeldungRequired),
      companyNumber: String(r?.companyNumber || ''),
      actionNeeded: Array.isArray(r?.actionNeeded) ? r.actionNeeded : [],
      queries: Array.isArray(r?.queries) ? r.queries : [],
    });
  }, [clientId]);

  useEffect(() => {
    load();
  }, [load]);

  const empById = useMemo(() => new Map((ov?.employees || []).map((e) => [e.id, e])), [ov]);

  useEffect(() => {
    const titles: Record<string, [string, string]> = {
      choice: ['Neuer Mitarbeiter', 'New employee'],
      immediate: ['Sofortmeldung', 'Immediate notification'],
      form: ['Neuen Mitarbeiter anlegen', 'Register new employee'],
      timesheets: ['Stundenzettel', 'Timesheets'],
      change_pay: ['Lohn oder Stunden ändern', 'Change pay or hours'],
      employee: ['Mitarbeiter', 'Employee'],
    };
    const t = titles[view.id];
    onTitleChange(t ? (isDe ? t[0] : t[1]) : null, view.id === 'start' ? undefined : isDe ? 'Lohn & Team' : 'Payroll & Team');
  }, [view.id, isDe, onTitleChange]);

  if (!ov) return <div style={{ ...card, textAlign: 'center', color: C.text2 }}>{isDe ? 'Lade…' : 'Loading…'}</div>;

  const back = (
    <button type="button" style={{ ...btnSmall, marginBottom: 12 }} onClick={() => { setView({ id: 'start' }); load(); }}>
      ← {isDe ? 'Lohn & Team' : 'Payroll'}
    </button>
  );
  const openEmp = (emp: Emp) => {
    load();
    setView({ id: 'employee', empId: emp.id });
  };

  if (view.id === 'choice') {
    return (
      <div>
        {back}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <button type="button" onClick={() => setView({ id: 'immediate' })} style={{ ...card, textAlign: 'left', cursor: 'pointer', borderColor: ov.sofortmeldungRequired ? '#f59e0b' : C.border }}>
            <div style={{ fontWeight: 900, fontSize: 17 }}>⚡ {isDe ? 'Sofortmeldung' : 'Immediate notification'}</div>
            <div style={{ fontSize: 13.5, color: C.text2, marginTop: 4 }}>
              {isDe ? 'Nur die Pflichtdaten – vor dem ersten Arbeitstag. Den Rest ergänzen Sie danach.' : 'Only the required data – before the first working day. You complete the rest afterwards.'}
            </div>
            {ov.sofortmeldungRequired && (
              <div style={{ fontSize: 12.5, color: C.amber, fontWeight: 800, marginTop: 6 }}>
                {isDe ? 'Für Ihre Branche gesetzlich vorgeschrieben (§ 28a Abs. 4 SGB IV).' : 'Required by law for your industry (§ 28a (4) SGB IV).'}
              </div>
            )}
          </button>
          <button type="button" onClick={() => setView({ id: 'form', emp: null })} style={{ ...card, textAlign: 'left', cursor: 'pointer' }}>
            <div style={{ fontWeight: 900, fontSize: 17 }}>📝 {isDe ? 'Vollständige Anmeldung' : 'Full registration'}</div>
            <div style={{ fontSize: 13.5, color: C.text2, marginTop: 4 }}>
              {isDe ? 'Personalfragebogen mit allen Angaben – Unterlagen hochladen und wir füllen vor.' : 'Personnel form with all details – upload documents and we prefill.'}
            </div>
          </button>
        </div>
      </div>
    );
  }
  if (view.id === 'immediate') {
    return (
      <div>
        {back}
        <ImmediateForm isDe={isDe} clientId={clientId} companyNumber={ov.companyNumber} onCancel={() => setView({ id: 'choice' })} onDone={openEmp} />
      </div>
    );
  }
  if (view.id === 'form') {
    return (
      <div>
        {back}
        <EmployeeForm isDe={isDe} clientId={clientId} initial={view.emp} onCancel={() => setView({ id: 'start' })} onDone={openEmp} />
      </div>
    );
  }
  if (view.id === 'timesheets') {
    return (
      <div>
        {back}
        <Timesheets isDe={isDe} clientId={clientId} employees={ov.employees} sent={ov.timesheets} onDone={() => { setView({ id: 'start' }); load(); }} />
      </div>
    );
  }
  if (view.id === 'employee' || view.id === 'change_pay') {
    const emp = empById.get(view.empId);
    if (!emp) return <div>{back}<div style={{ ...card, color: C.text2 }}>{isDe ? 'Lade…' : 'Loading…'}</div></div>;
    if (view.id === 'change_pay') {
      return (
        <div>
          {back}
          <ChangePay isDe={isDe} emp={emp} onCancel={() => setView({ id: 'employee', empId: emp.id })} onDone={() => { load(); setView({ id: 'employee', empId: emp.id }); }} />
        </div>
      );
    }
    return (
      <div>
        {back}
        <EmployeeDetail
          isDe={isDe}
          clientId={clientId}
          emp={emp}
          queries={ov.queries}
          onChanged={load}
          onEdit={() => setView({ id: 'form', emp })}
          onChangePay={() => setView({ id: 'change_pay', empId: emp.id })}
        />
      </div>
    );
  }

  /* ---- start ---- */
  const list = ov.employees.filter((e) => (tab === 'active' ? e.status !== 'LEFT' : e.status === 'LEFT'));
  const activeCount = ov.employees.filter((e) => e.status !== 'LEFT').length;
  const leftCount = ov.employees.length - activeCount;
  const action = ov.actionNeeded;
  const runAction = (a: Overview['actionNeeded'][number]) => {
    if (a.type === 'TIMESHEET_DUE') return setView({ id: 'timesheets' });
    const emp = a.employee_id ? empById.get(a.employee_id) : undefined;
    if (a.type === 'DRAFT' || a.type === 'DATA_MISSING') return emp ? setView({ id: 'form', emp }) : undefined;
    if (a.type === 'QUERY') {
      if (emp) return setView({ id: 'employee', empId: emp.id });
      setActionOpen(true);
    }
  };
  const generalQueries = ov.queries.filter((q) => !q.emp_id || !empById.has(q.emp_id));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {action.length > 0 && (
        <div style={{ ...card, background: '#fef2f2', borderColor: '#fca5a5', padding: 0, overflow: 'hidden' }}>
          <button type="button" onClick={() => setActionOpen((o) => !o)} style={{ width: '100%', background: 'none', border: 'none', padding: 14, display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }}>
            <span style={{ fontSize: 18 }}>🔔</span>
            <span style={{ flex: 1, textAlign: 'left', fontWeight: 900, color: '#7f1d1d' }}>{isDe ? 'Handlung nötig' : 'Action needed'}</span>
            <span style={{ background: C.red, color: '#fff', borderRadius: 999, minWidth: 24, height: 24, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontWeight: 900, fontSize: 12.5 }}>{action.length}</span>
            <span style={{ color: '#7f1d1d' }}>{actionOpen ? '▴' : '▾'}</span>
          </button>
          {actionOpen && (
            <div style={{ padding: '0 14px 14px', display: 'flex', flexDirection: 'column', gap: 8 }}>
              {action.map((a, i) => (
                <button key={i} type="button" onClick={() => runAction(a)} style={{ background: '#fff', border: '1px solid #fecaca', borderRadius: 10, padding: '10px 12px', textAlign: 'left', cursor: 'pointer', fontSize: 13.5, fontWeight: 700 }}>
                  {a.type === 'QUERY' ? '💬 ' : a.type === 'TIMESHEET_DUE' ? '🕒 ' : '✏️ '}
                  {a.title}
                </button>
              ))}
              {generalQueries.map((q) => (
                <QueryCard key={q.id} isDe={isDe} clientId={clientId} q={q} onAnswered={load} />
              ))}
            </div>
          )}
        </div>
      )}

      <button type="button" onClick={() => setView({ id: 'choice' })} style={{ ...card, border: '1.5px solid #10b981', display: 'flex', alignItems: 'center', gap: 14, cursor: 'pointer', textAlign: 'left' }}>
        <div style={{ width: 52, height: 52, borderRadius: 14, background: '#34d399', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 24 }}>👤</div>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 900, fontSize: 17 }}>{isDe ? 'Neuer Mitarbeiter' : 'New employee'}</div>
          <div style={{ fontSize: 13.5, color: C.text2 }}>{isDe ? 'Neuen Mitarbeiter anmelden' : 'Register a new employee'}</div>
        </div>
        <span style={{ fontSize: 22, color: C.text2 }}>›</span>
      </button>
      <button type="button" onClick={() => setView({ id: 'timesheets' })} style={{ ...card, display: 'flex', alignItems: 'center', gap: 14, cursor: 'pointer', textAlign: 'left' }}>
        <div style={{ width: 52, height: 52, borderRadius: 14, background: '#d1fae5', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 24 }}>🕒</div>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 900, fontSize: 17 }}>{isDe ? 'Stundenzettel' : 'Timesheets'}</div>
          <div style={{ fontSize: 13.5, color: C.text2 }}>{isDe ? 'Stunden dieses Monats senden' : 'Send this month’s hours'}</div>
        </div>
        <span style={{ fontSize: 22, color: C.text2 }}>›</span>
      </button>

      <div>
        <div style={{ fontWeight: 800, color: C.text2, marginBottom: 8 }}>{isDe ? 'Ihr Team' : 'Your team'}</div>
        <div style={{ display: 'flex', background: '#f1f5f9', borderRadius: 12, padding: 4, marginBottom: 10 }}>
          {(['active', 'left'] as const).map((t) => (
            <button key={t} type="button" onClick={() => setTab(t)} style={{ flex: 1, border: 'none', borderRadius: 10, padding: '10px 0', fontWeight: 800, cursor: 'pointer', background: tab === t ? C.primary : 'transparent', color: tab === t ? '#fff' : C.text2 }}>
              {t === 'active' ? `${isDe ? 'Aktiv' : 'Active'} (${activeCount})` : `${isDe ? 'Ausgetreten' : 'Left'} (${leftCount})`}
            </button>
          ))}
        </div>
        <div style={{ ...card, padding: '0 12px' }}>
          {list.length === 0 ? (
            <div style={{ padding: 16, color: C.text2, textAlign: 'center' }}>{tab === 'active' ? (isDe ? 'Noch keine Mitarbeiter.' : 'No employees yet.') : isDe ? 'Niemand ausgetreten.' : 'Nobody has left.'}</div>
          ) : (
            list.map((e, i) => {
              const b = empBadge(e, isDe);
              const draft = String(e.onboarding_status || '').toUpperCase() === 'DRAFT';
              return (
                <button
                  key={e.id}
                  type="button"
                  onClick={() => (draft ? setView({ id: 'form', emp: e }) : setView({ id: 'employee', empId: e.id }))}
                  style={{ width: '100%', background: 'none', border: 'none', borderTop: i ? `1px solid ${C.border}` : 'none', padding: '14px 4px', display: 'flex', alignItems: 'center', gap: 12, cursor: 'pointer', textAlign: 'left' }}
                >
                  <div style={{ width: 42, height: 42, borderRadius: 999, background: draft ? C.redBg : '#f1f5f9', color: draft ? C.red : C.text, display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 900, fontSize: 13 }}>{initials(e)}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 800, fontSize: 15, color: draft ? C.red : C.text }}>{fullName(e)}</div>
                    <div style={{ fontSize: 13, color: C.text2 }}>
                      {draft
                        ? isDe ? 'Unvollständig – tippen zum Ausfüllen' : 'Incomplete – tap to complete'
                        : `${e.job_title && e.job_title !== 'Immediate notification' ? e.job_title : '—'} · ${empTypeLabel(String(e.employment_type || ''), isDe)}`}
                    </div>
                  </div>
                  {b && <span style={{ background: b.bg, color: b.fg, borderRadius: 8, padding: '3px 9px', fontWeight: 800, fontSize: 12, whiteSpace: 'nowrap' }}>{b.text}</span>}
                  <span style={{ color: C.text2, fontSize: 20 }}>›</span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
