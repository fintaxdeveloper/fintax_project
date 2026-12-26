import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { useAuth } from '../context/AuthContext';
import { useSnackbar } from '../context/SnackbarContext';
import type { Language } from '../translations';
import type { ClientTabType } from '../components/Sidebar';
import { openAuthenticatedFileInNewTab } from '../utils/authFile';
import { ClientBankModule } from '../components/clientApp/ClientBankModule';
import { ClientCorrespondenceModule } from '../components/clientApp/ClientCorrespondenceModule';
import { ClientPayrollModule } from '../components/clientApp/ClientPayrollModule';
import { API_BASE, C, UI, apiGet, apiPost, fmtDmy, fmtEur } from '../components/clientApp/clientApi';
import { CardGrid, IconTile, KpiCard, ModuleCard } from '../components/clientApp/clientUi';
import {
  Building,
  CalendarDays,
  ChartColumn,
  FileText,
  FolderOpen,
  LayoutDashboard,
  LogOut,
  Mail,
  Phone,
  Plus,
  Receipt,
  RefreshCw,
  TrendingDown,
  TrendingUp,
  Users,
  Video,
  Wallet,
} from 'lucide-react';

/**
 * Client web portal with the same flow as the mobile app (fintex_app):
 * Home = 6 folder tiles + Appointments + recent documents; every tile opens its own screen with a back button.
 * Screens not rebuilt yet open the existing web screen (renderLegacy) inside the same frame.
 */

type Screen =
  | { id: 'home' }
  | { id: 'fibu' }
  | { id: 'bank' }
  | { id: 'invoices' }
  | { id: 'contracts' }
  | { id: 'appointments' }
  | { id: 'correspondence' }
  | { id: 'payroll' }
  | { id: 'documents' }
  | { id: 'legacy'; tab: ClientTabType; title: string };

interface ClientAppPortalProps {
  lang: Language;
  renderLegacy: (tab: ClientTabType) => ReactNode;
}

const card: CSSProperties = { ...UI.card, padding: 16 };
const btnPrimary: CSSProperties = { ...UI.btnPrimary };
const btnSmall: CSSProperties = { ...UI.btnSmall };
const inputStyle: CSSProperties = { ...UI.input };

function openFile(url: string, onError: (m: string) => void) {
  openAuthenticatedFileInNewTab(url).catch((err) => onError(err?.message || 'Could not open the file'));
}

/* ------------------------------------------------------------------ */
/* Invoices from FinTax                                                */
/* ------------------------------------------------------------------ */
function InvoicesScreen({ isDe, clientId }: { isDe: boolean; clientId: string }) {
  const { error } = useSnackbar();
  const [data, setData] = useState<any>(null);
  const [tab, setTab] = useState<'OPEN' | 'OVERDUE' | 'REMINDER' | 'PAID' | 'OTHER'>('OPEN');
  useEffect(() => {
    apiGet(`/fintax-invoices?client_id=${encodeURIComponent(clientId)}`).then(setData);
  }, [clientId]);
  if (!data) return <div style={{ ...card, color: C.text2, textAlign: 'center' }}>{isDe ? 'Lade…' : 'Loading…'}</div>;
  const invoices: any[] = Array.isArray(data.invoices) ? data.invoices : [];
  const tabs: Array<{ key: typeof tab; label: string }> = [
    { key: 'OPEN', label: isDe ? 'Offen' : 'Open' },
    { key: 'OVERDUE', label: isDe ? 'Überfällig' : 'Overdue' },
    { key: 'REMINDER', label: isDe ? 'Mahnung' : 'Reminder' },
    { key: 'PAID', label: isDe ? 'Bezahlt' : 'Paid' },
    { key: 'OTHER', label: isDe ? 'Sonstige' : 'Other' },
  ];
  const shown = invoices.filter((i) => (i.computed_status || 'OPEN') === tab);
  const note = isDe ? data.top_notification?.text_de : data.top_notification?.text_en;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ ...card, background: C.primary, color: '#fff', border: 'none' }}>
        <div style={{ fontSize: 13, opacity: 0.85 }}>{isDe ? 'Noch zu zahlen' : 'Still to pay'}</div>
        <div style={{ fontSize: 28, fontWeight: 900 }}>{fmtEur(data.still_to_pay, isDe)}</div>
        <div style={{ fontSize: 13, opacity: 0.85 }}>
          {data.open_count || 0} {isDe ? 'offen' : 'open'} · {data.overdue_count || 0} {isDe ? 'überfällig' : 'overdue'} · {data.reminder_count || 0} {isDe ? 'Mahnung' : 'reminder'}
        </div>
      </div>
      {note && <div style={{ ...card, background: C.amberBg, borderColor: C.amberBorder, color: C.amber, fontWeight: 700, fontSize: 14 }}>{note}</div>}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {tabs.map((t) => (
          <button key={t.key} type="button" onClick={() => setTab(t.key)} style={{ ...btnSmall, background: tab === t.key ? C.primary : '#fff', color: tab === t.key ? '#fff' : C.text2 }}>
            {t.label} ({invoices.filter((i) => (i.computed_status || 'OPEN') === t.key).length})
          </button>
        ))}
      </div>
      {shown.length === 0 && <div style={{ ...card, color: C.text2, textAlign: 'center' }}>{isDe ? 'Keine Rechnungen.' : 'No invoices.'}</div>}
      {shown.map((inv) => (
        <div key={inv.id} style={{ ...card, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 800, fontSize: 15 }}>{inv.invoice_number}</div>
              <div style={{ fontSize: 13, color: C.text2 }}>{inv.title}</div>
            </div>
            <div style={{ fontWeight: 900, fontSize: 16 }}>{fmtEur(inv.amount, isDe)}</div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ background: inv.badge_bg_color || '#f1f5f9', color: inv.badge_text_color || C.text2, borderRadius: 999, padding: '3px 10px', fontSize: 12, fontWeight: 800 }}>
              {isDe ? inv.badge_label_de : inv.badge_label_en}
            </span>
            <span style={{ fontSize: 12.5, color: C.text2 }}>
              {isDe ? 'Datum' : 'Date'} {fmtDmy(inv.invoice_date)} · {isDe ? 'Fällig' : 'Due'} {fmtDmy(inv.due_date)}
            </span>
          </div>
          {(isDe ? inv.alert_banner_de : inv.alert_banner_en) && (
            <div style={{ fontSize: 13, fontWeight: 700, color: inv.alert_banner_type === 'red' ? C.red : inv.alert_banner_type === 'green' ? C.green : C.amber }}>
              {isDe ? inv.alert_banner_de : inv.alert_banner_en}
            </div>
          )}
          {inv.computed_status !== 'PAID' && inv.computed_status !== 'OTHER' && inv.payment?.iban && (
            <div style={{ background: '#f8fafc', borderRadius: 10, padding: 10, fontSize: 13 }}>
              <div style={{ fontWeight: 800, marginBottom: 2 }}>{isDe ? 'Bitte überweisen an' : 'Please transfer to'}</div>
              <div>{inv.payment.recipient}</div>
              <div>IBAN: {inv.payment.iban}</div>
              {inv.payment.bic && <div>BIC: {inv.payment.bic}</div>}
              <div>
                {isDe ? 'Verwendungszweck' : 'Reference'}: {inv.invoice_number}
              </div>
            </div>
          )}
          <div>
            <button type="button" style={btnSmall} onClick={() => openFile(`${API_BASE}/fintax-invoices/${encodeURIComponent(inv.id)}/pdf`, error)}>
              PDF
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Contracts (read view)                                               */
/* ------------------------------------------------------------------ */
function ContractsScreen({ isDe, clientId }: { isDe: boolean; clientId: string }) {
  const { error } = useSnackbar();
  const [data, setData] = useState<any>(null);
  useEffect(() => {
    apiGet(`/contracts?client_id=${encodeURIComponent(clientId)}`).then(setData);
  }, [clientId]);
  if (!data) return <div style={{ ...card, color: C.text2, textAlign: 'center' }}>{isDe ? 'Lade…' : 'Loading…'}</div>;
  const row = (c: any) => (
    <div key={c.id} style={{ ...card, display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
      <div style={{ flex: 1 }}>
        <div style={{ fontWeight: 800, fontSize: 15 }}>{c.title}</div>
        <div style={{ fontSize: 13, color: C.text2 }}>
          {c.category} · {fmtEur(c.amount, isDe)} / {c.rhythm}
          {c.runs_until ? ` · ${isDe ? 'bis' : 'until'} ${fmtDmy(c.runs_until)}` : ''}
        </div>
        {(isDe ? c.cancel_badge_label_de : c.cancel_badge_label_en) && (
          <div style={{ fontSize: 12.5, color: c.is_urgent_cancel ? C.red : C.amber, fontWeight: 700 }}>{isDe ? c.cancel_badge_label_de : c.cancel_badge_label_en}</div>
        )}
      </div>
      <button type="button" style={btnSmall} onClick={() => openFile(`${API_BASE}/contracts/${encodeURIComponent(c.id)}/document`, error)}>
        {isDe ? 'Ansehen' : 'View'}
      </button>
    </div>
  );
  const active: any[] = data.active_contracts || [];
  const action: any[] = data.action_needed || [];
  const ended: any[] = data.ended_contracts || [];
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ ...card, background: C.primary, color: '#fff', border: 'none' }}>
        <div style={{ fontSize: 13, opacity: 0.85 }}>{isDe ? 'Laufende Kosten pro Monat' : 'Running costs per month'}</div>
        <div style={{ fontSize: 28, fontWeight: 900 }}>{fmtEur(data.running_costs_per_month, isDe)}</div>
        <div style={{ fontSize: 13, opacity: 0.85 }}>
          {data.active_contracts_count || 0} {isDe ? 'aktive Verträge' : 'active contracts'}
        </div>
      </div>
      {action.length > 0 && (
        <div>
          <div style={{ fontWeight: 800, color: C.red, marginBottom: 6 }}>{isDe ? 'Handlung nötig' : 'Action needed'}</div>
          {action.map(row)}
        </div>
      )}
      <div>
        <div style={{ fontWeight: 800, marginBottom: 6 }}>{isDe ? 'Aktive Verträge' : 'Active contracts'}</div>
        {active.length === 0 ? <div style={{ ...card, color: C.text2 }}>{isDe ? 'Keine Verträge.' : 'No contracts.'}</div> : active.map(row)}
      </div>
      {ended.length > 0 && (
        <div>
          <div style={{ fontWeight: 800, marginBottom: 6, color: C.text2 }}>{isDe ? 'Beendet' : 'Ended'}</div>
          {ended.map(row)}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Appointments (appointments_screen + book_appointment_screen)        */
/* ------------------------------------------------------------------ */
function AppointmentsScreen({ isDe, clientId }: { isDe: boolean; clientId: string }) {
  const { success, error } = useSnackbar();
  const [data, setData] = useState<any>(null);
  const [tab, setTab] = useState<'upcoming' | 'past'>('upcoming');
  const [booking, setBooking] = useState(false);
  const [slotDays, setSlotDays] = useState<any[] | null>(null);
  const [topic, setTopic] = useState('');
  const [meetingType, setMeetingType] = useState<'office' | 'video' | 'phone'>('video');
  const [dayIdx, setDayIdx] = useState(0);
  const [slot, setSlot] = useState<string>('');
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    apiGet(`/appointments?client_id=${encodeURIComponent(clientId)}`).then(setData);
  }, [clientId]);
  useEffect(() => {
    load();
  }, [load]);

  const openBooking = async () => {
    setBooking(true);
    setSlotDays(null);
    const r = await apiGet<any>(`/appointments/slots?client_id=${encodeURIComponent(clientId)}`);
    setSlotDays(Array.isArray(r?.days) ? r.days : []);
    setDayIdx(0);
    setSlot('');
  };

  const book = async () => {
    if (!topic.trim() || !slot) return;
    setSaving(true);
    const r = await apiPost('/appointments/book', { client_id: clientId, topic: topic.trim(), meeting_type: meetingType, start_utc: slot, message: message.trim() });
    setSaving(false);
    if (!r.ok || !r.data?.success) {
      error(r.data?.error || (isDe ? 'Buchung fehlgeschlagen' : 'Booking failed'));
      return;
    }
    success(isDe ? 'Termin angefragt' : 'Appointment requested');
    setBooking(false);
    setTopic('');
    setMessage('');
    load();
  };

  const typeLabel = (t: string) =>
    t === 'Video' ? (isDe ? 'Video' : 'Video') : t === 'Phone' ? (isDe ? 'Telefon' : 'Phone') : t === 'At the office' ? (isDe ? 'Im Büro' : 'At the office') : t;
  const statusLabel = (s: string) => (s === 'requested' ? (isDe ? 'Angefragt' : 'Requested') : s === 'proposed' ? (isDe ? 'Vorgeschlagen' : 'Proposed') : isDe ? 'Bestätigt' : 'Confirmed');
  const weekday = (n: number) => (isDe ? ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'] : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'])[n] || '';

  if (!data) return <div style={{ ...card, color: C.text2, textAlign: 'center' }}>{isDe ? 'Lade…' : 'Loading…'}</div>;
  const list: any[] = (tab === 'upcoming' ? data.upcoming : data.past) || [];

  if (booking) {
    const day = slotDays && slotDays[dayIdx];
    return (
      <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ fontWeight: 800, fontSize: 18 }}>{isDe ? 'Termin buchen' : 'Book an appointment'}</div>
        <input value={topic} onChange={(e) => setTopic(e.target.value)} placeholder={isDe ? 'Worum geht es? (z. B. Jahresabschluss)' : 'What is it about? (e.g. annual accounts)'} style={inputStyle} />
        <div style={{ display: 'flex', gap: 6 }}>
          {(['office', 'video', 'phone'] as const).map((t) => (
            <button key={t} type="button" onClick={() => setMeetingType(t)} style={{ ...btnSmall, flex: 1, background: meetingType === t ? C.primary : '#fff', color: meetingType === t ? '#fff' : C.text2 }}>
              {t === 'office' ? (isDe ? 'Im Büro' : 'At the office') : t === 'video' ? 'Video' : isDe ? 'Telefon' : 'Phone'}
            </button>
          ))}
        </div>
        {slotDays === null ? (
          <div style={{ color: C.text2, fontSize: 13 }}>{isDe ? 'Lade freie Zeiten…' : 'Loading free times…'}</div>
        ) : slotDays.length === 0 ? (
          <div style={{ color: C.text2, fontSize: 13 }}>{isDe ? 'Keine freien Zeiten in den nächsten Tagen.' : 'No free times in the next days.'}</div>
        ) : (
          <>
            <div style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 4 }}>
              {slotDays.map((d, i) => (
                <button key={d.date} type="button" onClick={() => { setDayIdx(i); setSlot(''); }} style={{ ...btnSmall, whiteSpace: 'nowrap', background: dayIdx === i ? C.primary : '#fff', color: dayIdx === i ? '#fff' : C.text2 }}>
                  {weekday(d.weekday)} {fmtDmy(d.date).slice(0, 5)}
                </button>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {(day?.slots || []).map((s: any) => (
                <button key={s.start_utc} type="button" onClick={() => setSlot(s.start_utc)} style={{ ...btnSmall, background: slot === s.start_utc ? C.primary : '#fff', color: slot === s.start_utc ? '#fff' : C.text }}>
                  {String(s.time_berlin || '').slice(-5)}
                </button>
              ))}
            </div>
          </>
        )}
        <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={3} placeholder={isDe ? 'Nachricht (optional)' : 'Message (optional)'} style={{ ...inputStyle, resize: 'vertical' }} />
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button type="button" style={btnSmall} onClick={() => setBooking(false)}>
            {isDe ? 'Abbrechen' : 'Cancel'}
          </button>
          <button type="button" style={{ ...btnPrimary, opacity: !topic.trim() || !slot || saving ? 0.6 : 1 }} disabled={!topic.trim() || !slot || saving} onClick={book}>
            {saving ? (isDe ? 'Sende…' : 'Sending…') : isDe ? 'Termin anfragen' : 'Request appointment'}
          </button>
        </div>
        <div style={{ fontSize: 12, color: C.text2 }}>{isDe ? 'Alle Zeiten in deutscher Zeit (Berlin).' : 'All times in German time (Berlin).'}</div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', gap: 8 }}>
        <div style={{ display: 'flex', background: '#f1f5f9', borderRadius: 12, padding: 4, flex: 1 }}>
          {(['upcoming', 'past'] as const).map((t) => (
            <button key={t} type="button" onClick={() => setTab(t)} style={{ flex: 1, border: 'none', borderRadius: 10, padding: '9px 0', fontWeight: 700, cursor: 'pointer', background: tab === t ? C.primary : 'transparent', color: tab === t ? '#fff' : C.text2 }}>
              {t === 'upcoming' ? (isDe ? 'Anstehend' : 'Upcoming') : isDe ? 'Vergangen' : 'Past'}
            </button>
          ))}
        </div>
        <button type="button" style={btnPrimary} onClick={openBooking}>
          + {isDe ? 'Buchen' : 'Book'}
        </button>
      </div>
      {list.length === 0 && <div style={{ ...card, color: C.text2, textAlign: 'center' }}>{isDe ? 'Keine Termine.' : 'No appointments.'}</div>}
      {list.map((a) => (
        <div key={a.id} style={{ ...card }}>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            <div style={{ flex: 1, fontWeight: 800, fontSize: 15 }}>{a.title}</div>
            <span style={{ background: a.status === 'confirmed' ? C.greenBg : C.amberBg, color: a.status === 'confirmed' ? C.green : C.amber, borderRadius: 999, padding: '3px 10px', fontSize: 12, fontWeight: 800 }}>
              {statusLabel(a.status)}
            </span>
          </div>
          <div style={{ fontSize: 13.5, color: C.text2, marginTop: 4 }}>
            {fmtDmy(String(a.start_berlin || '').slice(0, 10))} · {String(a.start_berlin || '').slice(11, 16)}–{String(a.end_berlin || '').slice(11, 16)} · {typeLabel(a.type)}
          </div>
          {a.location_or_link && <div style={{ fontSize: 13, color: C.primary, marginTop: 2, wordBreak: 'break-all' }}>{a.location_or_link}</div>}
          {(a.people || []).length > 0 && <div style={{ fontSize: 12.5, color: C.text2, marginTop: 2 }}>{(a.people || []).join(', ')}</div>}
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* All documents list                                                  */
/* ------------------------------------------------------------------ */
function docStatus(status: string, isDe: boolean): { label: string; bg: string; fg: string } {
  const s = String(status || '').toUpperCase();
  if (s === 'APPROVED' || s === 'EXPORTED' || s === 'VERIFIED') return { label: isDe ? 'Geprüft' : 'Checked', bg: C.greenBg, fg: C.green };
  if (s === 'NEEDS_ATTENTION' || s === 'READY_FOR_REVIEW') return { label: isDe ? 'In Prüfung' : 'Needs review', bg: C.amberBg, fg: C.amber };
  return { label: isDe ? 'In Bearbeitung' : 'Processing', bg: '#e0f2fe', fg: '#0369a1' };
}
function categoryLabel(cat: string, isDe: boolean): string {
  if (/stammdaten|gruendung/i.test(cat)) return isDe ? 'Stammdaten' : 'Master records';
  if (/lobu|lohn/i.test(cat)) return isDe ? 'Lohn & Team' : 'Payroll & Team';
  if (/schrift/i.test(cat)) return isDe ? 'Schriftverkehr' : 'Correspondence';
  return isDe ? 'Finanzbuchhaltung' : 'Financial accounting';
}
function DocRow({ d, isDe, asCard }: { d: any; isDe: boolean; asCard?: boolean }) {
  const { error } = useSnackbar();
  const st = docStatus(d.status, isDe);
  const open = () => openFile(`${API_BASE}/documents/${encodeURIComponent(d.id)}/file`, error);
  const icon = /\.(png|jpe?g)$/i.test(d.original_filename || '') ? '🖼️' : '📄';
  if (asCard) {
    return (
      <ModuleCard
        icon={icon} from="#0ea5e9" to="#0369a1"
        title={d.original_filename || '—'}
        description={categoryLabel(String(d.category || ''), isDe)}
        meta={[{ label: isDe ? 'Hochgeladen' : 'Uploaded', value: fmtDmy(d.uploaded_at || d.created_at) }]}
        badge={st.label}
        badgeColors={{ bg: st.bg, fg: st.fg }}
        cta={isDe ? 'Öffnen' : 'Open'}
        minHeight={150}
        onClick={open}
      />
    );
  }
  return (
    <button
      type="button"
      onClick={open}
      style={{ ...card, width: '100%', display: 'flex', alignItems: 'center', gap: 12, padding: 12, marginBottom: 8, cursor: 'pointer', textAlign: 'left' }}
    >
      <div style={{ width: 38, height: 38, borderRadius: 10, background: '#f1f5f9', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{icon}</div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 700, fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: C.text }}>{d.original_filename}</div>
        <div style={{ fontSize: 12.5, color: C.text2 }}>
          {categoryLabel(String(d.category || ''), isDe)} · {fmtDmy(d.uploaded_at || d.created_at)}
        </div>
      </div>
      <span style={{ background: st.bg, color: st.fg, borderRadius: 999, padding: '3px 10px', fontSize: 12, fontWeight: 800, whiteSpace: 'nowrap' }}>{st.label}</span>
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* URL of every screen: /mandant/<slug>                                */
/* ------------------------------------------------------------------ */
const SCREEN_SLUG: Record<string, string> = {
  home: 'overview',
  fibu: 'accounting',
  bank: 'bank',
  cash: 'cash',
  payroll: 'payroll',
  correspondence: 'correspondence',
  master: 'master-data',
  invoices: 'invoices',
  contracts: 'contracts',
  appointments: 'appointments',
  documents: 'documents',
};

/** "2026-11" -> "November 2026" / "November 2026" (de) */
function monthLabel(monthKey: string, isDe: boolean): string {
  const [y, m] = String(monthKey || '').split('-').map(Number);
  if (!y || !m) return monthKey;
  return new Date(y, m - 1, 1).toLocaleDateString(isDe ? 'de-DE' : 'en-GB', { month: 'long', year: 'numeric' });
}

function pathForScreen(s: Screen): string {
  if (s.id === 'legacy') return `/mandant/${s.tab === 'FORMATION' ? SCREEN_SLUG.master : SCREEN_SLUG.cash}`;
  return `/mandant/${SCREEN_SLUG[s.id] || SCREEN_SLUG.home}`;
}

function screenFromPath(pathname: string, isDe: boolean): Screen {
  const slug = pathname.split('/').filter(Boolean)[1] || 'overview';
  switch (slug) {
    case 'accounting':
      return { id: 'fibu' };
    case 'bank':
      return { id: 'bank' };
    case 'cash':
      return { id: 'legacy', tab: 'ACCOUNTING', title: isDe ? 'Kasse' : 'Cash' };
    case 'payroll':
      return { id: 'payroll' };
    case 'correspondence':
      return { id: 'correspondence' };
    case 'master-data':
    case 'formation':
      return { id: 'legacy', tab: 'FORMATION', title: isDe ? 'Stammdaten' : 'Master Records' };
    case 'invoices':
      return { id: 'invoices' };
    case 'contracts':
      return { id: 'contracts' };
    case 'appointments':
      return { id: 'appointments' };
    case 'documents':
    case 'vault':
      return { id: 'documents' };
    default:
      return { id: 'home' };
  }
}

/* ------------------------------------------------------------------ */
/* Portal shell: sidebar + dashboard                                   */
/* ------------------------------------------------------------------ */
type NavKey = 'home' | 'fibu' | 'bank' | 'cash' | 'payroll' | 'correspondence' | 'master' | 'invoices' | 'contracts' | 'appointments' | 'documents';

function useIsWide(minWidth = 960): boolean {
  const get = () => (typeof window !== 'undefined' ? window.innerWidth >= minWidth : true);
  const [wide, setWide] = useState(get);
  useEffect(() => {
    const onResize = () => setWide(get());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return wide;
}

function SideNav(props: {
  isDe: boolean;
  active: NavKey;
  onNavigate: (key: NavKey) => void;
  displayName: string;
  initials: string;
  clientNumber?: string;
  badges: Partial<Record<NavKey, number>>;
  onLogout: () => void;
}) {
  const { isDe, active, onNavigate, badges } = props;
  const ic = (Icon: typeof Mail) => <Icon size={17} strokeWidth={2.2} />;
  const groups: Array<{ label: string; items: Array<{ key: NavKey; icon: ReactNode; color: string; label: string }> }> = [
    { label: '', items: [{ key: 'home', icon: ic(LayoutDashboard), color: C.primary, label: isDe ? 'Übersicht' : 'Dashboard' }] },
    {
      label: isDe ? 'Buchhaltung' : 'Accounting',
      items: [
        { key: 'fibu', icon: ic(ChartColumn), color: '#059669', label: isDe ? 'Finanzbuchhaltung' : 'Financial accounting' },
        { key: 'payroll', icon: ic(Users), color: '#7c3aed', label: isDe ? 'Lohn & Team' : 'Payroll & team' },
        { key: 'correspondence', icon: ic(Mail), color: '#ea580c', label: isDe ? 'Schriftverkehr' : 'Correspondence' },
      ],
    },
    {
      label: isDe ? 'Unternehmen' : 'Company',
      items: [
        { key: 'master', icon: ic(Building), color: '#4f46e5', label: isDe ? 'Stammdaten' : 'Master records' },
        { key: 'contracts', icon: ic(FileText), color: '#db2777', label: isDe ? 'Verträge' : 'Contracts' },
        { key: 'documents', icon: ic(FolderOpen), color: '#0284c7', label: isDe ? 'Alle Dokumente' : 'All documents' },
      ],
    },
    {
      label: 'FinTax',
      items: [
        { key: 'invoices', icon: ic(Receipt), color: '#2563eb', label: isDe ? 'Rechnungen von FinTax' : 'Invoices from FinTax' },
        { key: 'appointments', icon: ic(CalendarDays), color: '#047857', label: isDe ? 'Termine' : 'Appointments' },
      ],
    },
  ];
  return (
    <nav style={{ display: 'flex', flexDirection: 'column', height: '100%', padding: '16px 12px', boxSizing: 'border-box', gap: 4, background: 'linear-gradient(180deg, #ffffff 0%, #f8fbfb 100%)' }}>
      <style>{`
        .ct-nav-item { width: 100%; display: flex; align-items: center; gap: 11px; padding: 7px 10px; border-radius: 12px; border: none; cursor: pointer; text-align: left; font-size: 14px; font-weight: 600; color: #334155; background: transparent; font-family: inherit; position: relative; transition: background .18s ease, color .18s ease, transform .18s ease; }
        .ct-nav-item:hover { background: #f1f5f9; color: #0f172a; transform: translateX(2px); }
        .ct-nav-item:focus-visible { outline: 2px solid ${C.primary}; outline-offset: 1px; }
        .ct-nav-item .ct-nav-ic { width: 32px; height: 32px; border-radius: 10px; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; background: color-mix(in srgb, var(--ic) 12%, white); color: var(--ic); transition: background .18s ease, color .18s ease, box-shadow .18s ease, transform .18s ease; }
        .ct-nav-item:hover .ct-nav-ic { background: color-mix(in srgb, var(--ic) 20%, white); transform: scale(1.06); }
        .ct-nav-item.on { background: linear-gradient(90deg, #e3f0f0 0%, #f2f8f8 100%); color: ${C.primary}; font-weight: 800; }
        .ct-nav-item.on::before { content: ''; position: absolute; left: -12px; top: 8px; bottom: 8px; width: 4px; border-radius: 0 4px 4px 0; background: ${C.primary}; }
        .ct-nav-item.on .ct-nav-ic { background: linear-gradient(135deg, var(--ic), color-mix(in srgb, var(--ic) 70%, black)); color: #fff; box-shadow: 0 6px 14px -6px var(--ic); }
        .ct-nav-out { display: flex; align-items: center; gap: 10px; width: 100%; background: none; border: none; text-align: left; padding: 9px 12px; color: ${C.red}; font-size: 13.5px; font-weight: 700; cursor: pointer; border-radius: 10px; font-family: inherit; transition: background .18s ease; }
        .ct-nav-out:hover { background: ${C.redBg}; }
      `}</style>
      <div style={{ display: 'flex', alignItems: 'center', gap: 11, padding: '10px 10px 14px', margin: '0 0 8px', borderRadius: 16, background: `linear-gradient(135deg, ${C.primary}0f, ${C.primary}05)`, border: `1px solid ${C.primary}1a` }}>
        <div style={{ width: 42, height: 42, borderRadius: 13, background: `linear-gradient(135deg, ${C.primary}, ${C.primaryDark})`, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 900, fontSize: 15, flexShrink: 0, boxShadow: '0 6px 14px -6px rgba(11,63,67,0.6)' }}>
          {props.initials || 'C'}
        </div>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 800, fontSize: 14.5, color: C.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{props.displayName}</div>
          {props.clientNumber && <div style={{ fontSize: 12, color: C.text2 }}>{isDe ? 'Mandanten-Nr.' : 'Client no.'} {props.clientNumber}</div>}
        </div>
      </div>
      <div style={{ flex: 1, overflowY: 'auto', overflowX: 'hidden', display: 'flex', flexDirection: 'column', gap: 2, padding: '0 0 0 0' }}>
        {groups.map((g, gi) => (
          <div key={gi} style={{ marginBottom: 10, display: 'flex', flexDirection: 'column', gap: 2 }}>
            {g.label && (
              <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: 0.7, textTransform: 'uppercase', color: '#94a3b8', padding: '8px 12px 4px' }}>{g.label}</div>
            )}
            {g.items.map((it) => {
              const on = active === it.key;
              const badge = badges[it.key] || 0;
              return (
                <button
                  key={it.key}
                  type="button"
                  className={`ct-nav-item${on ? ' on' : ''}`}
                  onClick={() => onNavigate(it.key)}
                  aria-current={on ? 'page' : undefined}
                  style={{ ['--ic' as any]: it.color }}
                >
                  <span className="ct-nav-ic">{it.icon}</span>
                  <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.label}</span>
                  {badge > 0 && (
                    <span style={{ minWidth: 20, height: 20, borderRadius: 999, background: C.red, color: '#fff', fontSize: 11, fontWeight: 800, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: '0 6px', boxShadow: '0 4px 10px -4px rgba(185,28,28,0.7)' }}>{badge}</span>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </div>
      <div style={{ borderTop: `1px solid ${C.border}`, paddingTop: 10 }}>
        <button type="button" className="ct-nav-out" onClick={props.onLogout}>
          <LogOut size={16} strokeWidth={2.2} />
          {isDe ? 'Abmelden' : 'Sign out'}
        </button>
      </div>
    </nav>
  );
}


function StatCard(props: { icon: ReactNode; from: string; to: string; label: string; value: string; hint?: string; onClick?: () => void }) {
  const [hover, setHover] = useState(false);
  return (
    <button
      type="button"
      onClick={props.onClick}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        ...card,
        display: 'flex',
        alignItems: 'center',
        gap: 14,
        textAlign: 'left',
        cursor: props.onClick ? 'pointer' : 'default',
        padding: '16px 18px',
        fontFamily: 'inherit',
        border: `1px solid ${hover ? `${props.from}66` : C.border}`,
        boxShadow: hover ? `0 14px 28px -14px ${props.from}80, 0 2px 6px rgba(15,23,42,0.06)` : '0 4px 14px -6px rgba(15,23,42,0.12)',
        transform: hover ? 'translateY(-2px)' : 'none',
        transition: 'box-shadow .2s ease, border-color .2s ease, transform .2s ease',
      }}
    >
      <IconTile icon={props.icon} from={props.from} to={props.to} hover={hover} size={44} />
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 12.5, color: C.text2, fontWeight: 600 }}>{props.label}</div>
        <div style={{ fontSize: 20, fontWeight: 900, color: C.text, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontVariantNumeric: 'tabular-nums' }}>{props.value}</div>
        {props.hint && <div style={{ fontSize: 12, color: C.text2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{props.hint}</div>}
      </div>
    </button>
  );
}


/* ------------------------------------------------------------------ */
/* Portal shell                                                        */
/* ------------------------------------------------------------------ */
export function ClientAppPortal({ lang, renderLegacy }: ClientAppPortalProps) {
  const { user } = useAuth();
  const isDe = lang === 'de';
  const clientId = user?.id || '';
  const [screen, setScreen] = useState<Screen>(() => screenFromPath(window.location.pathname, isDe));
  const [subTitle, setSubTitle] = useState<{ title: string; subtitle?: string } | null>(null);
  const [docs, setDocs] = useState<any[]>([]);
  const [invoices, setInvoices] = useState<any>(null);
  const [contracts, setContracts] = useState<any>(null);
  const [appointments, setAppointments] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  // money in / out of the newest month with a read bank statement
  const [money, setMoney] = useState<{ monthKey: string; income: number; expenses: number } | null | 'loading'>('loading');

  const loadMoney = useCallback(async () => {
    if (!clientId) return;
    setMoney('loading');
    const q = `client_id=${encodeURIComponent(clientId)}`;
    const now = new Date();
    const ov = await apiGet<any>(`/bank/overview?${q}&month=${now.getMonth() + 1}&year=${now.getFullYear()}`);
    const accIds: string[] = Array.isArray(ov?.accounts) && ov.accounts.length > 0 ? ov.accounts.map((a: any) => String(a.id || a.last4 || '')) : [''];
    const perAccount = await Promise.all(
      accIds.map((id) => apiGet<any>(`/bank/account-months?${q}&account_id=${encodeURIComponent(id)}`))
    );
    const byMonth = new Map<string, { income: number; expenses: number }>();
    for (const res of perAccount) {
      for (const m of Array.isArray(res?.months) ? res.months : []) {
        const entries = Array.isArray(m?.entries) ? m.entries : [];
        if (!m?.month_key || entries.length === 0) continue;
        const cur = byMonth.get(m.month_key) || { income: 0, expenses: 0 };
        for (const e of entries) {
          const amt = Number(e?.amount) || 0;
          if (amt > 0) cur.income += amt;
          else cur.expenses += -amt;
        }
        byMonth.set(m.month_key, cur);
      }
    }
    const newest = [...byMonth.keys()].sort().pop();
    if (!newest) {
      setMoney(null);
      return;
    }
    const totals = byMonth.get(newest)!;
    // bank only: cash deposits/withdrawals are already on the statement, adding the cash book would count them twice
    setMoney({ monthKey: newest, income: Math.round(totals.income * 100) / 100, expenses: Math.round(totals.expenses * 100) / 100 });
  }, [clientId]);

  const loadHome = useCallback(async () => {
    loadMoney();
    if (!clientId) return;
    setLoading(true);
    const q = `client_id=${encodeURIComponent(clientId)}`;
    const [d, inv, con, ap] = await Promise.all([
      apiGet<any>(`/documents?${q}`),
      apiGet<any>(`/fintax-invoices?${q}`),
      apiGet<any>(`/contracts?${q}`),
      apiGet<any>(`/appointments?${q}`),
    ]);
    const list = Array.isArray(d) ? d : Array.isArray(d?.documents) ? d.documents : [];
    list.sort((a: any, b: any) => String(b.uploaded_at || b.created_at || '').localeCompare(String(a.uploaded_at || a.created_at || '')));
    setDocs(list);
    setInvoices(inv);
    setContracts(con);
    setAppointments(ap);
    setLoading(false);
  }, [clientId, loadMoney]);

  // dashboard data: on the dashboard, and once when the portal opens on another screen (direct link / refresh)
  const loadedOnce = useRef(false);
  useEffect(() => {
    if (!clientId) return;
    if (screen.id === 'home' || !loadedOnce.current) {
      loadedOnce.current = true;
      loadHome();
    }
  }, [screen.id, loadHome, clientId]);

  const onBankTitle = useCallback((title: string | null, subtitle?: string) => {
    setSubTitle(title ? { title, subtitle } : null);
  }, []);

  // Browser Back/Forward -> screen
  useEffect(() => {
    const onPop = () => {
      if (!window.location.pathname.startsWith('/mandant/')) return;
      setSubTitle(null);
      setScreen(screenFromPath(window.location.pathname, isDe));
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [isDe]);

  // Screen -> URL (/mandant/<screen>)
  useEffect(() => {
    const path = pathForScreen(screen);
    // sub-pages of a screen (e.g. /mandant/bank/<account>) are managed by the module itself
    if (window.location.pathname !== path && !window.location.pathname.startsWith(`${path}/`)) {
      const fromApp = window.location.pathname.startsWith('/mandant/');
      if (fromApp) window.history.pushState(window.history.state, '', path);
      else window.history.replaceState(window.history.state, '', path);
    }
  }, [screen]);

  const go = (s: Screen) => {
    setSubTitle(null);
    setScreen(s);
    try {
      window.scrollTo({ top: 0 });
    } catch {
      // ignore
    }
  };

  const masterCount = docs.filter((d) => /stammdaten|gruendung/i.test(String(d.category || ''))).length;
  const openInvoices = Number(invoices?.open_count || 0) + Number(invoices?.overdue_count || 0) + Number(invoices?.reminder_count || 0);
  const nextAppt = appointments?.next;

  const titles: Record<string, { t: string; s?: string }> = useMemo(
    () => ({
      fibu: { t: isDe ? 'Finanzbuchhaltung' : 'Financial Accounting', s: isDe ? 'Bank & Kasse' : 'Bank & Cash' },
      bank: { t: isDe ? 'Bank' : 'Bank', s: isDe ? 'Kontoauszüge & Belege' : 'Statements & receipts' },
      payroll: { t: isDe ? 'Lohn & Team' : 'Payroll & Team', s: isDe ? 'Mitarbeiter, Stundenzettel, Abrechnungen' : 'Employees, timesheets, payslips' },
      correspondence: { t: isDe ? 'Schriftverkehr' : 'Correspondence', s: isDe ? 'Briefe von Ämtern & Kassen' : 'Letters from authorities' },
      invoices: { t: isDe ? 'Rechnungen von FinTax' : 'Invoices from FinTax' },
      contracts: { t: isDe ? 'Verträge' : 'Contracts' },
      appointments: { t: isDe ? 'Termine' : 'Appointments', s: isDe ? 'Im Büro, per Video oder Telefon' : 'At the office, by video or phone' },
      documents: { t: isDe ? 'Alle Dokumente' : 'All documents' },
    }),
    [isDe]
  );

  const back = () => {
    if (screen.id === 'bank' && window.location.pathname.startsWith('/mandant/bank/')) {
      // account page -> bank list
      window.history.pushState(window.history.state, '', '/mandant/bank');
      window.dispatchEvent(new PopStateEvent('popstate'));
    } else if (screen.id === 'bank') go({ id: 'fibu' });
    else go({ id: 'home' });
  };

  const displayName = !user?.name || user.name === 'Mandant' ? (isDe ? 'Mandant' : 'Client') : user.name;
  const initials = displayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');

  /* ---------------- Navigation ---------------- */
  const { logout } = useAuth();
  const isWide = useIsWide();
  const [menuOpen, setMenuOpen] = useState(false);

  const activeNav: NavKey =
    screen.id === 'legacy'
      ? screen.tab === 'FORMATION'
        ? 'master'
        : 'cash'
      : (screen.id as NavKey);

  const navigate = (key: NavKey) => {
    setMenuOpen(false);
    if (key === 'master') go({ id: 'legacy', tab: 'FORMATION', title: isDe ? 'Stammdaten' : 'Master Records' });
    else if (key === 'cash') go({ id: 'legacy', tab: 'ACCOUNTING', title: isDe ? 'Kasse' : 'Cash' });
    else go({ id: key as Exclude<NavKey, 'master' | 'cash'> });
  };

  const reviewDocs = docs.filter((d) => /NEEDS_ATTENTION|READY_FOR_REVIEW/i.test(String(d.status || ''))).length;
  const invoiceAction = Number(invoices?.action_needed_count || 0);
  const contractAction = Number(contracts?.action_needed_count || 0);
  const navBadges: Partial<Record<NavKey, number>> = {
    invoices: invoiceAction || undefined,
    contracts: contractAction || undefined,
  };

  const hour = new Date().getHours();
  const greeting = isDe
    ? hour < 11 ? 'Guten Morgen' : hour < 18 ? 'Guten Tag' : 'Guten Abend'
    : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const firstName = displayName.split(/\s+/)[0] || displayName;
  const today = new Date().toLocaleDateString(isDe ? 'de-DE' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  const catOf = (d: any) => String(d.category || '');
  const inReview = (d: any) => /NEEDS_ATTENTION|READY_FOR_REVIEW/i.test(String(d.status || ''));
  const fibuDocs = docs.filter((d) => /fibu/i.test(catOf(d)));
  const isStatementDoc = (d: any) =>
    (Array.isArray(d.sub_types) && d.sub_types.some((t: any) => /kontoauszug/i.test(String(t)))) ||
    /kontoauszug|1200-bank/i.test(String(d.original_filename || ''));
  const statementDocs = fibuDocs.filter(isStatementDoc).length;
  const fibuReview = fibuDocs.filter(inReview).length;
  const payrollDocs = docs.filter((d) => /lobu|lohn/i.test(catOf(d))).length;
  const letterList = docs.filter((d) => /schrift/i.test(catOf(d)));
  const letterDocs = letterList.length;
  const letterReview = letterList.filter(inReview).length;
  // payroll documents are due on the 25th: this month, or next month after the 25th
  const payrollDue = (() => {
    const now = new Date();
    const due = now.getDate() > 25 ? new Date(now.getFullYear(), now.getMonth() + 1, 25) : new Date(now.getFullYear(), now.getMonth(), 25);
    return `${String(due.getDate()).padStart(2, '0')}.${String(due.getMonth() + 1).padStart(2, '0')}.`;
  })();

  /* ---------------- Dashboard ---------------- */
  const renderDashboard = () => {
    const todos: Array<{ icon: string; text: string; tone: 'red' | 'amber' | 'blue'; onClick: () => void }> = [];
    if (invoiceAction > 0)
      todos.push({ icon: '🧾', tone: 'red', text: isDe ? `${invoiceAction} Rechnung(en) von FinTax brauchen Ihre Aufmerksamkeit` : `${invoiceAction} FinTax invoice(s) need your attention`, onClick: () => navigate('invoices') });
    if (contractAction > 0)
      todos.push({ icon: '📄', tone: 'red', text: isDe ? `${contractAction} Vertrag/Verträge: Handlung nötig` : `${contractAction} contract(s) need action`, onClick: () => navigate('contracts') });
    if (reviewDocs > 0)
      todos.push({ icon: '🔎', tone: 'amber', text: isDe ? `${reviewDocs} Dokument(e) werden gerade geprüft` : `${reviewDocs} document(s) are being reviewed`, onClick: () => navigate('documents') });
    const day = new Date().getDate();
    if (day >= 15 && day <= 25)
      todos.push({ icon: '👥', tone: 'blue', text: isDe ? 'Stundenzettel für den Lohn bis zum 25. einreichen' : 'Submit timesheets for payroll by the 25th', onClick: () => navigate('payroll') });
    todos.push({ icon: '🏦', tone: 'blue', text: isDe ? 'Kontoauszug und Belege des letzten Monats hochladen' : "Upload last month's statement and receipts", onClick: () => navigate('bank') });
    const toneStyle = (t: 'red' | 'amber' | 'blue') =>
      t === 'red' ? { bg: C.redBg, fg: C.red, bd: C.redBorder } : t === 'amber' ? { bg: C.amberBg, fg: C.amber, bd: C.amberBorder } : { bg: '#eff6ff', fg: '#1d4ed8', bd: '#bfdbfe' };

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        {/* Header */}
        <section
          style={{
            position: 'relative',
            overflow: 'hidden',
            borderRadius: 24,
            padding: '26px 26px 64px',
            background: `linear-gradient(135deg, ${C.primary} 0%, ${C.primaryDark} 60%, #082f32 100%)`,
            color: '#fff',
            boxShadow: '0 12px 32px rgba(11,63,67,0.25)',
          }}
        >
          <div style={{ position: 'absolute', right: -70, top: -80, width: 260, height: 260, borderRadius: '50%', background: 'rgba(255,255,255,0.07)' }} />
          <div style={{ position: 'absolute', right: 140, bottom: -110, width: 220, height: 220, borderRadius: '50%', background: 'rgba(255,255,255,0.05)' }} />
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
            <div style={{ width: 58, height: 58, borderRadius: 18, background: 'rgba(255,255,255,0.16)', border: '1px solid rgba(255,255,255,0.25)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 900, fontSize: 21, flexShrink: 0 }}>
              {initials || 'C'}
            </div>
            <div style={{ flex: 1, minWidth: 220 }}>
              <div style={{ fontSize: 13, opacity: 0.8, textTransform: 'capitalize' }}>{today}</div>
              <div style={{ fontSize: 26, fontWeight: 900, marginTop: 2, letterSpacing: -0.3 }}>
                {greeting}, {firstName} 👋
              </div>
              <div style={{ fontSize: 14, opacity: 0.88, marginTop: 4 }}>
                {isDe ? 'Hier ist der Stand Ihrer Buchhaltung bei FinTax.' : 'Here is where your bookkeeping with FinTax stands.'}
                {user?.clientNumber && (
                  <span style={{ marginLeft: 8, background: 'rgba(255,255,255,0.16)', borderRadius: 999, padding: '2px 10px', fontSize: 12, fontWeight: 800 }}>
                    {isDe ? 'Mandanten-Nr.' : 'Client no.'} {user.clientNumber}
                  </span>
                )}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" onClick={loadHome} title={isDe ? 'Aktualisieren' : 'Refresh'} style={{ background: 'rgba(255,255,255,0.14)', border: '1px solid rgba(255,255,255,0.3)', color: '#fff', borderRadius: 12, padding: '10px 12px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center' }}>
                <RefreshCw size={17} strokeWidth={2.4} />
              </button>
              <button type="button" onClick={() => navigate('bank')} style={{ background: '#fff', color: C.primaryDark, border: 'none', borderRadius: 12, padding: '10px 18px', fontWeight: 800, fontSize: 14, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Plus size={17} strokeWidth={2.6} /> {isDe ? 'Dokument hochladen' : 'Upload document'}
              </button>
            </div>
          </div>
        </section>

        {/* Key figures */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 12, marginTop: -64, padding: '0 14px', position: 'relative' }}>
          <StatCard icon={<FolderOpen size={20} strokeWidth={2.2} />} from="#0ea5e9" to="#0369a1" label={isDe ? 'Dokumente' : 'Documents'} value={loading ? '…' : String(docs.length)} hint={reviewDocs > 0 ? `${reviewDocs} ${isDe ? 'in Prüfung' : 'in review'}` : isDe ? 'alle bearbeitet' : 'all processed'} onClick={() => navigate('documents')} />
          <StatCard icon={<Receipt size={20} strokeWidth={2.2} />} from="#3b82f6" to="#1d4ed8" label={isDe ? 'Offen bei FinTax' : 'Open with FinTax'} value={invoices ? fmtEur(invoices.still_to_pay, isDe) : '…'} hint={`${openInvoices} ${isDe ? 'offene Rechnung(en)' : 'open invoice(s)'}`} onClick={() => navigate('invoices')} />
          <StatCard icon={<FileText size={20} strokeWidth={2.2} />} from="#ec4899" to="#be185d" label={isDe ? 'Laufende Kosten' : 'Running costs'} value={contracts ? `${fmtEur(contracts.running_costs_per_month, isDe)}` : '…'} hint={`${contracts?.active_contracts_count || 0} ${isDe ? 'Verträge / Monat' : 'contracts / month'}`} onClick={() => navigate('contracts')} />
          <StatCard
            icon={<CalendarDays size={20} strokeWidth={2.2} />}
            from="#10b981"
            to="#047857"
            label={isDe ? 'Nächster Termin' : 'Next appointment'}
            value={nextAppt ? `${fmtDmy(String(nextAppt.start_berlin || '').slice(0, 10))} ${String(nextAppt.start_berlin || '').slice(11, 16)}` : '—'}
            hint={nextAppt ? String(nextAppt.title || '') : isDe ? 'Jetzt Termin buchen' : 'Book an appointment'}
            onClick={() => navigate('appointments')}
          />
        </div>

        {/* Money in / out */}
        <div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, margin: '6px 0 12px', flexWrap: 'wrap' }}>
            <div style={{ fontWeight: 900, fontSize: 20, color: C.text }}>{isDe ? 'Einnahmen & Ausgaben' : 'Income & expenses'}</div>
            <div style={{ fontSize: 13, color: C.text2 }}>
              {money && money !== 'loading'
                ? `${monthLabel(money.monthKey, isDe)} · ${isDe ? 'laut Kontoauszug' : 'from your bank statement'}`
                : isDe ? 'aus Ihrem letzten Kontoauszug' : 'from your latest bank statement'}
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
            <KpiCard
              icon={<TrendingUp size={21} strokeWidth={2.3} />}
              from="#10b981"
              to="#047857"
              value={money === 'loading' ? '…' : money ? fmtEur(money.income, isDe) : '—'}
              label={isDe ? 'Monatliche Einnahmen' : 'Monthly income'}
              hint={money === 'loading' ? undefined : money ? monthLabel(money.monthKey, isDe) : isDe ? 'Noch kein Kontoauszug gelesen' : 'No bank statement read yet'}
              onClick={() => navigate('bank')}
            />
            <KpiCard
              icon={<TrendingDown size={21} strokeWidth={2.3} />}
              from="#f43f5e"
              to="#be123c"
              value={money === 'loading' ? '…' : money ? fmtEur(money.expenses, isDe) : '—'}
              label={isDe ? 'Monatliche Ausgaben' : 'Monthly expenses'}
              hint={money === 'loading' ? undefined : money ? monthLabel(money.monthKey, isDe) : isDe ? 'Noch kein Kontoauszug gelesen' : 'No bank statement read yet'}
              onClick={() => navigate('bank')}
            />
            {(() => {
              const net = money && money !== 'loading' ? Math.round((money.income - money.expenses) * 100) / 100 : null;
              const positive = net === null || net >= 0;
              return (
                <KpiCard
                  icon={<Wallet size={21} strokeWidth={2.3} />}
                  from={positive ? '#0ea5e9' : '#f59e0b'}
                  to={positive ? '#0369a1' : '#b45309'}
                  value={money === 'loading' ? '…' : net === null ? '—' : `${net > 0 ? '+' : ''}${fmtEur(net, isDe)}`}
                  valueColor={net === null ? undefined : positive ? '#047857' : C.red}
                  label={isDe ? 'Ergebnis (Einnahmen − Ausgaben)' : 'Result (income − expenses)'}
                  hint={money && money !== 'loading' ? monthLabel(money.monthKey, isDe) : undefined}
                  onClick={() => navigate('bank')}
                />
              );
            })()}
          </div>
        </div>

        {/* Modules */}
        <div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, margin: '6px 0 12px' }}>
            <div style={{ fontWeight: 900, fontSize: 20, color: C.text }}>{isDe ? 'Ihre Module' : 'Your modules'}</div>
            <div style={{ fontSize: 13, color: C.text2 }}>{isDe ? 'Alles für Ihre Buchhaltung an einem Ort' : 'Everything for your bookkeeping in one place'}</div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 12 }}>
            <ModuleCard
              icon={<ChartColumn size={22} strokeWidth={2.2} />} from="#10b981" to="#047857"
              title={isDe ? 'Finanzbuchhaltung' : 'Financial accounting'}
              description={isDe ? 'Kontoauszüge, Belege und Kasse für Ihre monatliche Buchhaltung.' : 'Bank statements, receipts and cash for your monthly bookkeeping.'}
              meta={[
                { label: isDe ? 'Auszüge' : 'Statements', value: String(statementDocs) },
                { label: isDe ? 'Belege' : 'Receipts', value: String(Math.max(0, fibuDocs.length - statementDocs)) },
              ]}
              badge={fibuReview > 0 ? `${fibuReview} ${isDe ? 'in Prüfung' : 'in review'}` : undefined}
              badgeColors={{ bg: C.amberBg, fg: C.amber }}
              cta={isDe ? 'Einreichen' : 'Submit'}
              onClick={() => navigate('fibu')}
            />
            <ModuleCard
              icon={<Users size={22} strokeWidth={2.2} />} from="#8b5cf6" to="#6d28d9"
              title={isDe ? 'Lohn & Team' : 'Payroll & team'}
              description={isDe ? 'Mitarbeiter anmelden, Stundenzettel einreichen, Lohnabrechnungen ansehen.' : 'Register employees, submit timesheets, view payslips.'}
              meta={[
                { label: isDe ? 'Dokumente' : 'Documents', value: String(payrollDocs) },
                { label: isDe ? 'Fällig' : 'Due', value: payrollDue },
              ]}
              cta={isDe ? 'Einreichen' : 'Submit'}
              onClick={() => navigate('payroll')}
            />
            <ModuleCard
              icon={<Mail size={22} strokeWidth={2.2} />} from="#f97316" to="#c2410c"
              title={isDe ? 'Schriftverkehr' : 'Correspondence'}
              description={isDe ? 'Briefe vom Finanzamt und von Behörden – mit Fristen und Antworten.' : 'Letters from the tax office and authorities – with deadlines and answers.'}
              meta={[{ label: isDe ? 'Briefe' : 'Letters', value: String(letterDocs) }]}
              badge={letterReview > 0 ? `${letterReview} ${isDe ? 'in Prüfung' : 'in review'}` : undefined}
              badgeColors={{ bg: C.amberBg, fg: C.amber }}
              cta={isDe ? 'Hochladen' : 'Upload'}
              onClick={() => navigate('correspondence')}
            />
            <ModuleCard
              icon={<Building size={22} strokeWidth={2.2} />} from="#6366f1" to="#4338ca"
              title={isDe ? 'Stammdaten' : 'Master records'}
              description={isDe ? 'Handelsregister, Gewerbeanmeldung, Satzung und Unternehmensdaten.' : 'Commercial register, business registration, bylaws and company data.'}
              meta={[{ label: isDe ? 'Gespeichert' : 'Saved', value: String(masterCount) }]}
              cta={isDe ? 'Verwalten' : 'Manage'}
              onClick={() => navigate('master')}
            />
            <ModuleCard
              icon={<Receipt size={22} strokeWidth={2.2} />} from="#3b82f6" to="#1d4ed8"
              title={isDe ? 'Rechnungen von FinTax' : 'Invoices from FinTax'}
              description={isDe ? 'Unsere Rechnungen an Sie – offen, überfällig und bezahlt.' : 'Our invoices to you – open, overdue and paid.'}
              meta={[
                { label: isDe ? 'Offen' : 'Open', value: invoices ? fmtEur(invoices.still_to_pay, isDe) : '…' },
                { label: isDe ? 'Rechnungen' : 'Invoices', value: String(openInvoices) },
              ]}
              badge={invoiceAction > 0 ? String(invoiceAction) : undefined}
              badgeRed
              cta={isDe ? 'Ansehen' : 'View'}
              onClick={() => navigate('invoices')}
            />
            <ModuleCard
              icon={<FileText size={22} strokeWidth={2.2} />} from="#ec4899" to="#be185d"
              title={isDe ? 'Verträge' : 'Contracts'}
              description={isDe ? 'Miete, Leasing, Versicherungen – Laufzeiten und Kosten im Blick.' : 'Rent, leasing, insurance – terms and costs at a glance.'}
              meta={[
                { label: isDe ? 'Verträge' : 'Contracts', value: String(contracts?.active_contracts_count || 0) },
                { label: isDe ? 'Pro Monat' : 'Per month', value: contracts ? fmtEur(contracts.running_costs_per_month, isDe) : '…' },
              ]}
              badge={contractAction > 0 ? `${contractAction} ${isDe ? 'offen' : 'open'}` : undefined}
              badgeRed
              cta={isDe ? 'Verwalten' : 'Manage'}
              onClick={() => navigate('contracts')}
            />
          </div>

          {/* Appointments */}
          <div
            style={{
              marginTop: 12,
              display: 'flex',
              alignItems: 'center',
              gap: 16,
              flexWrap: 'wrap',
              border: `1px solid ${C.border}`,
              borderRadius: 20,
              padding: '16px 18px',
              background: 'linear-gradient(90deg, #ffffff 0%, #ffffff 55%, #ecfdf5 100%)',
              boxShadow: '0 1px 2px rgba(15,23,42,0.04)',
            }}
          >
            <IconTile icon={<CalendarDays size={22} strokeWidth={2.2} />} from="#10b981" to="#047857" />
            <div style={{ flex: 1, minWidth: 220 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontWeight: 800, fontSize: 16, color: C.text }}>{isDe ? 'Termine' : 'Appointments'}</span>
                {nextAppt && (
                  <span style={{ background: '#d1fae5', color: '#047857', borderRadius: 999, padding: '3px 9px', fontSize: 12, fontWeight: 800 }}>
                    {isDe ? 'Nächster' : 'Next'}: {fmtDmy(String(nextAppt.start_berlin || '').slice(0, 10))} {String(nextAppt.start_berlin || '').slice(11, 16)}
                  </span>
                )}
              </div>
              <div style={{ fontSize: 13.5, color: C.text2, marginTop: 2 }}>
                {nextAppt ? String(nextAppt.title || '') : isDe ? 'Sprechen Sie mit Ihrem FinTax-Berater – wie es Ihnen passt.' : 'Talk to your FinTax advisor – the way that suits you.'}
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                {[
                  { i: <Building size={14} strokeWidth={2.3} />, t: isDe ? 'Im Büro' : 'At the office' },
                  { i: <Video size={14} strokeWidth={2.3} />, t: isDe ? 'Per Video' : 'By video' },
                  { i: <Phone size={14} strokeWidth={2.3} />, t: isDe ? 'Telefon' : 'Phone' },
                ].map((o) => (
                  <button
                    key={o.t}
                    type="button"
                    onClick={() => navigate('appointments')}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: '#fff', border: `1px solid ${C.border}`, borderRadius: 999, padding: '5px 11px', fontSize: 12.5, fontWeight: 700, color: C.text, cursor: 'pointer' }}
                  >
                    <span style={{ display: 'inline-flex', color: '#047857' }}>{o.i}</span>
                    {o.t}
                  </button>
                ))}
              </div>
            </div>
            <button type="button" onClick={() => navigate('appointments')} style={{ background: '#047857', color: '#fff', border: 'none', borderRadius: 12, padding: '11px 18px', fontWeight: 800, fontSize: 14, cursor: 'pointer', whiteSpace: 'nowrap' }}>
              {isDe ? 'Termin buchen' : 'Book appointment'} →
            </button>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: isWide ? 'minmax(0, 1fr) minmax(0, 1.4fr)' : '1fr', gap: 20, alignItems: 'start' }}>
          {/* To do */}
          <div>
            <div style={{ fontWeight: 900, fontSize: 18, color: C.text, margin: '0 0 10px' }}>{isDe ? 'Zu erledigen' : 'To do'}</div>
            <div style={{ ...card, padding: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
              {todos.map((t, i) => {
                const ts = toneStyle(t.tone);
                return (
                  <button key={i} type="button" onClick={t.onClick} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '11px 12px', borderRadius: 12, border: `1px solid ${ts.bd}`, background: ts.bg, color: ts.fg, cursor: 'pointer', textAlign: 'left', fontSize: 13.5, fontWeight: 700 }}>
                    <span style={{ fontSize: 17 }}>{t.icon}</span>
                    <span style={{ flex: 1 }}>{t.text}</span>
                    <span>›</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Recent documents */}
          <div>
            <div style={{ display: 'flex', alignItems: 'center', margin: '0 0 10px' }}>
              <div style={{ flex: 1, fontWeight: 900, fontSize: 18, color: C.text }}>{isDe ? 'Letzte Dokumente' : 'Recent documents'}</div>
              {docs.length > 5 && (
                <button type="button" style={btnSmall} onClick={() => navigate('documents')}>
                  {isDe ? 'Alle ansehen' : 'View all'}
                </button>
              )}
            </div>
            {loading ? (
              <div style={{ ...card, color: C.text2, textAlign: 'center' }}>{isDe ? 'Lade…' : 'Loading…'}</div>
            ) : docs.length === 0 ? (
              <div style={{ ...card, color: C.text2, textAlign: 'center' }}>{isDe ? 'Noch keine Dokumente.' : 'No documents yet.'}</div>
            ) : (
              docs.slice(0, 5).map((d) => <DocRow key={d.id} d={d} isDe={isDe} />)
            )}
          </div>
        </div>
      </div>
    );
  };

  /* ---------------- Module headers ---------------- */

  /* ---------------- Inner screens ---------------- */
  const head =
    screen.id === 'legacy'
      ? { t: screen.title, s: undefined as string | undefined }
      : (screen.id === 'bank' || screen.id === 'correspondence' || screen.id === 'payroll') && subTitle
        ? { t: subTitle.title, s: subTitle.subtitle }
        : titles[screen.id] || { t: '' };

  let body: ReactNode = null;
  if (screen.id === 'home') {
    body = renderDashboard();
  } else if (screen.id === 'fibu') {
    body = (
      <CardGrid>
        <ModuleCard
          icon="🏦" from="#10b981" to="#047857"
          title="Bank"
          description={isDe ? 'Kontoauszüge und Belege je Monat hochladen.' : 'Upload bank statements and receipts per month.'}
          meta={[{ label: isDe ? 'Auszüge' : 'Statements', value: String(statementDocs) }]}
          cta={isDe ? 'Öffnen' : 'Open'}
          onClick={() => go({ id: 'bank' })}
        />
        <ModuleCard
          icon="💶" from="#f59e0b" to="#b45309"
          title={isDe ? 'Kasse' : 'Cash'}
          description={isDe ? 'Kassenbuch und Kassenbelege.' : 'Cash book and cash receipts.'}
          cta={isDe ? 'Öffnen' : 'Open'}
          onClick={() => navigate('cash')}
        />
      </CardGrid>
    );
  } else if (screen.id === 'bank') {
    body = <ClientBankModule isDe={isDe} clientId={clientId} onTitleChange={onBankTitle} />;
  } else if (screen.id === 'payroll') {
    body = <ClientPayrollModule isDe={isDe} clientId={clientId} onTitleChange={onBankTitle} />;
  } else if (screen.id === 'correspondence') {
    body = <ClientCorrespondenceModule isDe={isDe} clientId={clientId} onTitleChange={onBankTitle} />;
  } else if (screen.id === 'invoices') {
    body = <InvoicesScreen isDe={isDe} clientId={clientId} />;
  } else if (screen.id === 'contracts') {
    body = <ContractsScreen isDe={isDe} clientId={clientId} />;
  } else if (screen.id === 'appointments') {
    body = <AppointmentsScreen isDe={isDe} clientId={clientId} />;
  } else if (screen.id === 'documents') {
    body = docs.length === 0 ? <div style={{ ...card, color: C.text2, textAlign: 'center' }}>{isDe ? 'Noch keine Dokumente.' : 'No documents yet.'}</div> : <CardGrid>{docs.map((d) => <DocRow key={d.id} d={d} isDe={isDe} asCard />)}</CardGrid>;
  } else if (screen.id === 'legacy') {
    body = <div style={{ background: '#fff', borderRadius: 18, border: `1px solid ${C.border}`, overflow: 'hidden' }}>{renderLegacy(screen.tab)}</div>;
  }

  const sideNav = (
    <SideNav
      isDe={isDe}
      active={activeNav === 'bank' || activeNav === 'cash' ? 'fibu' : activeNav}
      onNavigate={navigate}
      displayName={displayName}
      initials={initials}
      clientNumber={user?.clientNumber}
      badges={navBadges}
      onLogout={logout}
    />
  );

  const maxW = screen.id === 'legacy' ? 1400 : 1100;

  return (
    <div style={{ display: 'flex', flex: 1, minHeight: '100%', background: C.bg }}>
      {isWide && (
        <aside style={{ width: 272, flexShrink: 0, background: C.surface, borderRight: `1px solid ${C.border}`, position: 'sticky', top: 64, alignSelf: 'flex-start', height: 'calc(100vh - 64px)' }}>
          {sideNav}
        </aside>
      )}

      {!isWide && menuOpen && (
        <div onClick={() => setMenuOpen(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.4)', zIndex: 60 }}>
          <aside onClick={(e) => e.stopPropagation()} style={{ position: 'absolute', top: 0, left: 0, bottom: 0, width: 280, maxWidth: '85vw', background: C.surface, boxShadow: '4px 0 24px rgba(15,23,42,0.15)' }}>
            {sideNav}
          </aside>
        </div>
      )}

      <main style={{ flex: 1, minWidth: 0 }}>
        {/* Page header (inner screens) / menu button on small screens */}
        {(screen.id !== 'home' || !isWide) && (
          <div style={{ background: C.surface, borderBottom: `1px solid ${C.border}`, position: 'sticky', top: 64, zIndex: 20 }}>
            <div style={{ maxWidth: maxW, margin: '0 auto', padding: '12px 20px', display: 'flex', alignItems: 'center', gap: 10 }}>
              {!isWide && (
                <button type="button" onClick={() => setMenuOpen(true)} aria-label="Menu" style={{ background: 'none', border: `1px solid ${C.border}`, borderRadius: 10, fontSize: 18, cursor: 'pointer', color: C.text, width: 38, height: 38 }}>
                  ☰
                </button>
              )}
              {screen.id !== 'home' && (
                <button type="button" onClick={back} aria-label="Back" style={{ background: 'none', border: 'none', fontSize: 22, cursor: 'pointer', color: C.text, padding: 4 }}>
                  ←
                </button>
              )}
              <div style={{ minWidth: 0 }}>
                {screen.id !== 'home' && (
                  <div style={{ fontSize: 12, color: C.text2 }}>
                    <span style={{ cursor: 'pointer' }} onClick={() => navigate('home')}>
                      {isDe ? 'Übersicht' : 'Dashboard'}
                    </span>
                    {(screen.id === 'bank' || (screen.id === 'legacy' && screen.tab === 'ACCOUNTING')) && (
                      <>
                        {' › '}
                        <span style={{ cursor: 'pointer' }} onClick={() => navigate('fibu')}>
                          {isDe ? 'Finanzbuchhaltung' : 'Financial accounting'}
                        </span>
                      </>
                    )}
                  </div>
                )}
                <div style={{ fontWeight: 800, fontSize: 18, color: C.text }}>{screen.id === 'home' ? (isDe ? 'Übersicht' : 'Dashboard') : head.t}</div>
                {screen.id !== 'home' && head.s && <div style={{ fontSize: 13, color: C.text2 }}>{head.s}</div>}
              </div>
            </div>
          </div>
        )}
        <div style={{ maxWidth: maxW, margin: '0 auto', padding: '20px 20px 40px' }}>
          {body}
        </div>
      </main>
    </div>
  );
}
