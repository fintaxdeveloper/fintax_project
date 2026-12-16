import { useCallback, useEffect, useMemo, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { useAuth } from '../context/AuthContext';
import { useSnackbar } from '../context/SnackbarContext';
import type { Language } from '../translations';
import type { ClientTabType } from '../components/Sidebar';
import { openAuthenticatedFileInNewTab } from '../utils/authFile';
import { ClientBankModule } from '../components/clientApp/ClientBankModule';
import { ClientCorrespondenceModule } from '../components/clientApp/ClientCorrespondenceModule';
import { ClientPayrollModule } from '../components/clientApp/ClientPayrollModule';
import { API_BASE, C, apiGet, apiPost, fmtDmy, fmtEur } from '../components/clientApp/clientApi';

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
  onSwitchToClassic: () => void;
}

const card: CSSProperties = { background: C.surface, border: `1px solid ${C.border}`, borderRadius: 18, padding: 16 };
const btnPrimary: CSSProperties = { background: C.primary, color: '#fff', border: 'none', borderRadius: 12, padding: '10px 16px', fontWeight: 800, cursor: 'pointer', fontSize: 14 };
const btnSmall: CSSProperties = { background: '#fff', color: C.primary, border: `1px solid ${C.border}`, borderRadius: 999, padding: '7px 14px', fontWeight: 700, cursor: 'pointer', fontSize: 13 };
const inputStyle: CSSProperties = { padding: '10px 12px', borderRadius: 10, border: `1px solid ${C.border}`, fontSize: 14, fontFamily: 'inherit', width: '100%', boxSizing: 'border-box' };

function openFile(url: string, onError: (m: string) => void) {
  openAuthenticatedFileInNewTab(url).catch((err) => onError(err?.message || 'Could not open the file'));
}

/* ------------------------------------------------------------------ */
/* Home tile (home_card.dart)                                          */
/* ------------------------------------------------------------------ */
function Tile(props: {
  icon: string;
  boxBg: string;
  title: string;
  subtitle: string;
  badge?: string;
  badgeBg?: string;
  badgeFg?: string;
  action: string;
  actionColor: string;
  onClick: () => void;
  wide?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={props.onClick}
      style={{
        ...card,
        cursor: 'pointer',
        textAlign: 'left',
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        minHeight: 150,
        gridColumn: props.wide ? '1 / -1' : undefined,
        boxShadow: '0 1px 2px rgba(15,23,42,0.04)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', width: '100%' }}>
        <div style={{ width: 46, height: 46, borderRadius: 14, background: props.boxBg, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22 }}>{props.icon}</div>
        {props.badge && (
          <span style={{ background: props.badgeBg || '#f1f5f9', color: props.badgeFg || C.text2, borderRadius: 999, padding: '4px 10px', fontSize: 12, fontWeight: 800 }}>{props.badge}</span>
        )}
      </div>
      <div style={{ fontWeight: 800, fontSize: 17, color: C.text, marginTop: 4 }}>{props.title}</div>
      <div style={{ fontSize: 13.5, color: C.text2, flex: 1 }}>{props.subtitle}</div>
      <div style={{ fontWeight: 800, fontSize: 14, color: props.actionColor }}>{props.action} ›</div>
    </button>
  );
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
function DocRow({ d, isDe }: { d: any; isDe: boolean }) {
  const { error } = useSnackbar();
  const st = docStatus(d.status, isDe);
  return (
    <button
      type="button"
      onClick={() => openFile(`${API_BASE}/documents/${encodeURIComponent(d.id)}/file`, error)}
      style={{ ...card, width: '100%', display: 'flex', alignItems: 'center', gap: 12, padding: 12, marginBottom: 8, cursor: 'pointer', textAlign: 'left' }}
    >
      <div style={{ width: 38, height: 38, borderRadius: 10, background: '#f1f5f9', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{/\.(png|jpe?g)$/i.test(d.original_filename || '') ? '🖼️' : '📄'}</div>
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
/* Portal shell                                                        */
/* ------------------------------------------------------------------ */
export function ClientAppPortal({ lang, renderLegacy, onSwitchToClassic }: ClientAppPortalProps) {
  const { user } = useAuth();
  const isDe = lang === 'de';
  const clientId = user?.id || '';
  const [screen, setScreen] = useState<Screen>({ id: 'home' });
  const [subTitle, setSubTitle] = useState<{ title: string; subtitle?: string } | null>(null);
  const [docs, setDocs] = useState<any[]>([]);
  const [invoices, setInvoices] = useState<any>(null);
  const [contracts, setContracts] = useState<any>(null);
  const [appointments, setAppointments] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const loadHome = useCallback(async () => {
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
  }, [clientId]);

  useEffect(() => {
    if (screen.id === 'home') loadHome();
  }, [screen.id, loadHome]);

  const onBankTitle = useCallback((title: string | null, subtitle?: string) => {
    setSubTitle(title ? { title, subtitle } : null);
  }, []);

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
    if (screen.id === 'bank') go({ id: 'fibu' });
    else go({ id: 'home' });
  };

  const displayName = !user?.name || user.name === 'Mandant' ? (isDe ? 'Mandant' : 'Client') : user.name;
  const initials = displayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');

  /* ---------------- Home ---------------- */
  if (screen.id === 'home') {
    return (
      <main style={{ background: C.bg, minHeight: '100%', flex: 1 }}>
        <div style={{ background: `linear-gradient(135deg, ${C.primary} 0%, ${C.primaryDark} 100%)`, color: '#fff', padding: '28px 20px 48px' }}>
          <div style={{ maxWidth: 1000, margin: '0 auto', display: 'flex', alignItems: 'center', gap: 14 }}>
            <div style={{ width: 54, height: 54, borderRadius: 999, background: 'rgba(255,255,255,0.18)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 900, fontSize: 20 }}>
              {initials || 'C'}
            </div>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 14, opacity: 0.85 }}>{isDe ? 'Willkommen,' : 'Welcome,'}</div>
              <div style={{ fontSize: 22, fontWeight: 900 }}>{displayName}</div>
              {user?.clientNumber && <div style={{ fontSize: 12.5, opacity: 0.8 }}>{isDe ? 'Mandanten-Nr.' : 'Client no.'} {user.clientNumber}</div>}
            </div>
            <button type="button" onClick={loadHome} title={isDe ? 'Aktualisieren' : 'Refresh'} style={{ background: 'rgba(255,255,255,0.15)', border: 'none', color: '#fff', borderRadius: 12, width: 42, height: 42, cursor: 'pointer', fontSize: 18 }}>
              ⟳
            </button>
          </div>
        </div>

        <div style={{ maxWidth: 1000, margin: '-28px auto 0', padding: '0 20px 40px' }}>
          <div style={{ fontWeight: 800, fontSize: 18, color: C.text, margin: '0 0 12px', background: C.bg, display: 'inline-block', padding: '4px 10px', borderRadius: 10 }}>
            {isDe ? 'Ihre Ordner' : 'Your folders'}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 12 }}>
            <Tile icon="📊" boxBg="#d1fae5" title={isDe ? 'Finanzbuchhaltung' : 'Financial Accounting'} subtitle={isDe ? 'Rechnungen & Kontoauszüge' : 'Invoices & bank statements'} badge={isDe ? 'Aktiv' : 'Active'} badgeBg="#d1fae5" badgeFg="#047857" action={isDe ? 'Einreichen' : 'Submit'} actionColor="#047857" onClick={() => go({ id: 'fibu' })} />
            <Tile icon="👥" boxBg="#ede9fe" title={isDe ? 'Lohn & Team' : 'Payroll & Team'} subtitle={isDe ? 'Stundenzettel & Lohnabrechnungen' : 'Timesheets & payslips'} badge={isDe ? 'Fällig: 25.' : 'Due: 25th'} badgeBg="#ede9fe" badgeFg="#6d28d9" action={isDe ? 'Einreichen' : 'Submit'} actionColor="#6d28d9" onClick={() => go({ id: 'payroll' })} />
            <Tile icon="✉️" boxBg="#ffedd5" title={isDe ? 'Schriftverkehr' : 'Correspondence'} subtitle={isDe ? 'Steuerbriefe & Fristen' : 'Tax letters & deadlines'} badge={isDe ? 'Steuerbescheide' : 'Tax notices'} badgeBg="#ffedd5" badgeFg="#c2410c" action={isDe ? 'Hochladen' : 'Upload'} actionColor="#c2410c" onClick={() => go({ id: 'correspondence' })} />
            <Tile icon="🏢" boxBg="#e0e7ff" title={isDe ? 'Stammdaten' : 'Master Records'} subtitle={isDe ? 'Register, Gewerbe & Satzung' : 'Register, Gewerbe & bylaws'} badge={`${masterCount} ${isDe ? 'gespeichert' : 'saved'}`} badgeBg="#e0e7ff" badgeFg="#4338ca" action={isDe ? 'Verwalten' : 'Manage'} actionColor="#4338ca" onClick={() => go({ id: 'legacy', tab: 'FORMATION', title: isDe ? 'Stammdaten' : 'Master Records' })} />
            <Tile
              icon="🧾"
              boxBg="#dbeafe"
              title={isDe ? 'Rechnungen von FinTax' : 'Invoices from FinTax'}
              subtitle={invoices ? `${fmtEur(invoices.still_to_pay, isDe)} ${isDe ? 'offen' : 'open'}` : isDe ? 'Lade…' : 'Loading…'}
              badge={openInvoices > 0 ? String(openInvoices) : undefined}
              badgeBg={Number(invoices?.action_needed_count || 0) > 0 ? C.redBg : '#dbeafe'}
              badgeFg={Number(invoices?.action_needed_count || 0) > 0 ? C.red : '#1d4ed8'}
              action={isDe ? 'Ansehen' : 'View'}
              actionColor="#1d4ed8"
              onClick={() => go({ id: 'invoices' })}
            />
            <Tile
              icon="📄"
              boxBg="#fce7f3"
              title={isDe ? 'Verträge' : 'Contracts'}
              subtitle={
                contracts
                  ? `${contracts.active_contracts_count || 0} ${isDe ? 'Verträge' : 'contracts'} • ${fmtEur(contracts.running_costs_per_month, isDe)} / ${isDe ? 'Monat' : 'month'}`
                  : isDe ? 'Lade…' : 'Loading…'
              }
              badge={Number(contracts?.action_needed_count || 0) > 0 ? String(contracts.action_needed_count) : undefined}
              badgeBg={C.redBg}
              badgeFg={C.red}
              action={isDe ? 'Verwalten' : 'Manage'}
              actionColor="#be185d"
              onClick={() => go({ id: 'contracts' })}
            />
            <Tile
              wide
              icon="📅"
              boxBg="#d1fae5"
              title={isDe ? 'Termine' : 'Appointments'}
              subtitle={
                nextAppt
                  ? `${isDe ? 'Nächster Termin' : 'Next'}: ${fmtDmy(String(nextAppt.start_berlin || '').slice(0, 10))} ${String(nextAppt.start_berlin || '').slice(11, 16)} · ${nextAppt.title}`
                  : isDe ? 'Im Büro, per Video oder Telefon' : 'At the office, by video or phone'
              }
              badge={isDe ? 'Buchen' : 'Book'}
              badgeBg="#d1fae5"
              badgeFg="#047857"
              action={isDe ? 'Termine öffnen' : 'Open appointments'}
              actionColor="#047857"
              onClick={() => go({ id: 'appointments' })}
            />
          </div>

          <div style={{ display: 'flex', alignItems: 'center', margin: '28px 0 10px' }}>
            <div style={{ flex: 1, fontWeight: 800, fontSize: 18 }}>{isDe ? 'Letzte Dokumente' : 'Recent documents'}</div>
            {docs.length > 6 && (
              <button type="button" style={btnSmall} onClick={() => go({ id: 'documents' })}>
                {isDe ? 'Alle ansehen' : 'View all'}
              </button>
            )}
          </div>
          {loading ? (
            <div style={{ ...card, color: C.text2, textAlign: 'center' }}>{isDe ? 'Lade…' : 'Loading…'}</div>
          ) : docs.length === 0 ? (
            <div style={{ ...card, color: C.text2, textAlign: 'center' }}>{isDe ? 'Noch keine Dokumente.' : 'No documents yet.'}</div>
          ) : (
            docs.slice(0, 6).map((d) => <DocRow key={d.id} d={d} isDe={isDe} />)
          )}

          <div style={{ textAlign: 'center', marginTop: 24 }}>
            <button type="button" onClick={onSwitchToClassic} style={{ background: 'none', border: 'none', color: C.text2, fontSize: 12.5, textDecoration: 'underline', cursor: 'pointer' }}>
              {isDe ? 'Zur bisherigen Ansicht wechseln' : 'Switch to the previous view'}
            </button>
          </div>
        </div>
      </main>
    );
  }

  /* ---------------- Inner screens ---------------- */
  const head =
    screen.id === 'legacy'
      ? { t: screen.title, s: undefined as string | undefined }
      : (screen.id === 'bank' || screen.id === 'correspondence' || screen.id === 'payroll') && subTitle
        ? { t: subTitle.title, s: subTitle.subtitle }
        : titles[screen.id] || { t: '' };

  let body: ReactNode = null;
  if (screen.id === 'fibu') {
    body = (
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 12 }}>
        <Tile icon="🏦" boxBg="#d1fae5" title="Bank" subtitle={isDe ? 'Kontoauszüge und Belege je Monat' : 'Statements and receipts per month'} action={isDe ? 'Öffnen' : 'Open'} actionColor="#047857" onClick={() => go({ id: 'bank' })} />
        <Tile icon="💶" boxBg="#fef3c7" title={isDe ? 'Kasse' : 'Cash'} subtitle={isDe ? 'Kassenbuch & Kassenbelege' : 'Cash book & cash receipts'} action={isDe ? 'Öffnen' : 'Open'} actionColor={C.amber} onClick={() => go({ id: 'legacy', tab: 'ACCOUNTING', title: isDe ? 'Kasse' : 'Cash' })} />
      </div>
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
    body = <div>{docs.map((d) => <DocRow key={d.id} d={d} isDe={isDe} />)}</div>;
  } else if (screen.id === 'legacy') {
    body = <div style={{ background: '#fff', borderRadius: 18, border: `1px solid ${C.border}`, overflow: 'hidden' }}>{renderLegacy(screen.tab)}</div>;
  }

  return (
    <main style={{ background: C.bg, minHeight: '100%', flex: 1 }}>
      <div style={{ background: C.surface, borderBottom: `1px solid ${C.border}`, position: 'sticky', top: 0, zIndex: 20 }}>
        <div style={{ maxWidth: screen.id === 'legacy' ? 1400 : 1000, margin: '0 auto', padding: '12px 20px', display: 'flex', alignItems: 'center', gap: 12 }}>
          <button type="button" onClick={back} aria-label="Back" style={{ background: 'none', border: 'none', fontSize: 24, cursor: 'pointer', color: C.text, padding: 4 }}>
            ←
          </button>
          <div>
            <div style={{ fontWeight: 800, fontSize: 18, color: C.text }}>{head.t}</div>
            {head.s && <div style={{ fontSize: 13, color: C.text2 }}>{head.s}</div>}
          </div>
        </div>
      </div>
      <div style={{ maxWidth: screen.id === 'legacy' ? 1400 : 1000, margin: '0 auto', padding: '16px 20px 40px' }}>{body}</div>
    </main>
  );
}
