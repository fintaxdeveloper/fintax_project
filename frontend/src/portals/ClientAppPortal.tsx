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
import { ClientMasterModule } from '../components/clientApp/ClientMasterModule';
import { ClientCashModule } from '../components/clientApp/ClientCashModule';
import { ClientAssistantModule } from '../components/clientApp/ClientAssistantModule';
import { ClientMessagesModule } from '../components/clientApp/ClientMessagesModule';
import { API_BASE, C, UI, apiGet, apiPost, apiUpload, fmtDmy, fmtEur } from '../components/clientApp/clientApi';
import { CardGrid, IconTile, ModuleCard, SectionCard, StatBox, StatRow, UploadDropZone } from '../components/clientApp/clientUi';
import {
  AlarmClock,
  Bot,
  Banknote,
  Building,
  CircleCheck,
  Clock,
  Landmark,
  TriangleAlert,
  CalendarDays,
  ChartColumn,
  FileText,
  FolderOpen,
  LayoutDashboard,
  LogOut,
  Mail,
  MessageSquare,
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
  | { id: 'master' }
  | { id: 'cash' }
  | { id: 'assistant' }
  | { id: 'messages' }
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
/** "297,50" / "297.50" / "1.234,56" -> number (same rule as the backend) */
function parseAmountInput(raw: string): number | null {
  const t = String(raw || '').trim().replace(/\s/g, '').replace('€', '');
  if (!t) return null;
  const n = t.includes(',') ? Number(t.replace(/\./g, '').replace(',', '.')) : Number(t);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

function PayDialog({ isDe, inv, onClose, onPaid }: { isDe: boolean; inv: any; onClose: () => void; onPaid: () => void }) {
  const { success, error } = useSnackbar();
  const open = Number(inv.remaining_amount ?? inv.amount) || 0;
  const toInput = (v: number) => (isDe ? v.toFixed(2).replace('.', ',') : v.toFixed(2));
  const [mode, setMode] = useState<'full' | 'part'>('full');
  const [amountText, setAmountText] = useState(toInput(open));
  const [sending, setSending] = useState(false);
  const amount = mode === 'full' ? open : parseAmountInput(amountText);
  const valid = amount !== null && amount > 0 && amount <= open + 0.001;
  const restAfter = valid ? Math.max(0, Math.round((open - (amount as number)) * 100) / 100) : open;

  const pay = async () => {
    if (!valid || sending) return;
    setSending(true);
    const res = await apiPost<any>(`/fintax-invoices/${encodeURIComponent(inv.id)}/pay`, { amount: String(amount) });
    setSending(false);
    if (res.ok && res.data?.success) {
      success(isDe ? `${fmtEur(amount, true)} bezahlt` : `${fmtEur(amount, false)} paid`);
      onPaid();
    } else error(res.data?.error || (isDe ? 'Zahlung fehlgeschlagen' : 'Payment failed'));
  };

  return (
    <div style={UI.overlay} onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} style={{ ...UI.card, width: 'min(460px, 94vw)', padding: 20 }}>
        <div style={{ fontWeight: 900, fontSize: 18, color: C.text }}>{isDe ? 'Rechnung bezahlen' : 'Pay invoice'}</div>
        <div style={{ fontSize: 13, color: C.text2, marginTop: 2 }}>
          {inv.invoice_number} · {isDe ? 'noch offen' : 'still open'} <b style={{ color: C.text }}>{fmtEur(open, isDe)}</b>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 14 }}>
          {(['full', 'part'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => {
                setMode(m);
                if (m === 'full') setAmountText(toInput(open));
              }}
              style={{
                padding: '10px 12px',
                borderRadius: 12,
                cursor: 'pointer',
                fontFamily: 'inherit',
                textAlign: 'left',
                border: `1.5px solid ${mode === m ? C.primary : C.border}`,
                background: mode === m ? '#e9f3f3' : '#fff',
              }}
            >
              <div style={{ fontWeight: 800, fontSize: 14, color: mode === m ? C.primary : C.text }}>{m === 'full' ? (isDe ? 'Ganzer Betrag' : 'Full amount') : isDe ? 'Teilzahlung' : 'Part payment'}</div>
              <div style={{ fontSize: 12, color: C.text2 }}>{m === 'full' ? fmtEur(open, isDe) : isDe ? 'Betrag selbst wählen' : 'Choose the amount'}</div>
            </button>
          ))}
        </div>
        {mode === 'part' && (
          <div style={{ marginTop: 12 }}>
            <div style={{ fontSize: 12.5, fontWeight: 700, color: C.text2, marginBottom: 5 }}>{isDe ? 'Betrag (€)' : 'Amount (€)'}</div>
            <input autoFocus value={amountText} onChange={(e) => setAmountText(e.target.value)} inputMode="decimal" placeholder="0,00" style={{ ...UI.input, fontSize: 18, fontWeight: 800 }} />
            {amountText.trim() && !valid && (
              <div style={{ color: C.red, fontSize: 12.5, marginTop: 4 }}>
                {isDe ? `Betrag zwischen 0,01 und ${fmtEur(open, true)}` : `Amount between €0.01 and ${fmtEur(open, false)}`}
              </div>
            )}
          </div>
        )}
        <div style={{ marginTop: 12, background: '#f8fafc', border: `1px solid ${C.border}`, borderRadius: 12, padding: '10px 12px', fontSize: 13, display: 'grid', gridTemplateColumns: '1fr auto', rowGap: 4 }}>
          <span style={{ color: C.text2 }}>{isDe ? 'Sie zahlen' : 'You pay'}</span>
          <b style={{ color: C.green }}>{valid ? fmtEur(amount, isDe) : '—'}</b>
          <span style={{ color: C.text2 }}>{isDe ? 'Danach noch offen' : 'Still open afterwards'}</span>
          <b style={{ color: restAfter > 0 ? C.red : C.green }}>{fmtEur(restAfter, isDe)}</b>
        </div>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 16 }}>
          <button type="button" style={btnSmall} onClick={onClose}>
            {isDe ? 'Abbrechen' : 'Cancel'}
          </button>
          <button type="button" disabled={!valid || sending} onClick={pay} style={{ ...btnPrimary, background: 'linear-gradient(135deg,#10b981,#047857)', opacity: !valid || sending ? 0.5 : 1 }}>
            {sending ? '…' : `${isDe ? 'Bezahlen' : 'Pay'} ${valid ? fmtEur(amount, isDe) : ''}`}
          </button>
        </div>
      </div>
    </div>
  );
}

function InvoicesScreen({ isDe, clientId, onChanged }: { isDe: boolean; clientId: string; onChanged?: () => void }) {
  const { error } = useSnackbar();
  const [data, setData] = useState<any>(null);
  const [tab, setTab] = useState<'OPEN' | 'OVERDUE' | 'REMINDER' | 'PAID' | 'OTHER'>('OPEN');
  const [paying, setPaying] = useState<any>(null);
  // fields read from the invoice file (OCR / PDF text) per invoice id; 'loading' while reading
  const [ocr, setOcr] = useState<Record<string, any>>({});
  const reading = useRef<Set<string>>(new Set());

  const load = useCallback(() => {
    apiGet(`/fintax-invoices?client_id=${encodeURIComponent(clientId)}`).then(setData);
  }, [clientId]);
  useEffect(() => {
    load();
  }, [load]);

  const invoices: any[] = Array.isArray(data?.invoices) ? data.invoices : [];
  const shown = invoices.filter((i) => (i.computed_status || 'OPEN') === tab);

  // read the invoices of the open tab (two at a time)
  useEffect(() => {
    const todo = shown.filter((i) => !(i.id in ocr) && !reading.current.has(i.id)).map((i) => String(i.id));
    if (todo.length === 0) return;
    let cancelled = false;
    const run = async () => {
      const queue = [...todo];
      const worker = async () => {
        while (queue.length && !cancelled) {
          const id = queue.shift()!;
          reading.current.add(id);
          setOcr((o) => ({ ...o, [id]: 'loading' }));
          const res = await apiGet<any>(`/fintax-invoices/${encodeURIComponent(id)}/read`);
          setOcr((o) => ({ ...o, [id]: res?.fields || null }));
        }
      };
      await Promise.all([worker(), worker()]);
    };
    run();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, data]);

  if (!data) return <div style={{ ...card, color: C.text2, textAlign: 'center' }}>{isDe ? 'Lade…' : 'Loading…'}</div>;
  const tabs: Array<{ key: typeof tab; label: string }> = [
    { key: 'OPEN', label: isDe ? 'Offen' : 'Open' },
    { key: 'OVERDUE', label: isDe ? 'Überfällig' : 'Overdue' },
    { key: 'REMINDER', label: isDe ? 'Mahnung' : 'Reminder' },
    { key: 'PAID', label: isDe ? 'Bezahlt' : 'Paid' },
    { key: 'OTHER', label: isDe ? 'Sonstige' : 'Other' },
  ];
  const note = isDe ? data.top_notification?.text_de : data.top_notification?.text_en;
  const totalPaid = invoices.reduce((s, i) => s + (Number(i.paid_amount) || 0), 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <StatRow>
        <StatBox icon={<Receipt size={19} />} from="#3b82f6" to="#1d4ed8" label={isDe ? 'Noch zu zahlen' : 'Still to pay'} value={fmtEur(data.still_to_pay, isDe)} valueColor={Number(data.still_to_pay) > 0 ? C.red : undefined} sub={`${data.open_count || 0} ${isDe ? 'offen' : 'open'}`} />
        <StatBox icon={<CircleCheck size={19} />} from="#10b981" to="#047857" label={isDe ? 'Bereits bezahlt' : 'Already paid'} value={fmtEur(totalPaid, isDe)} valueColor="#047857" sub={`${invoices.filter((i) => i.computed_status === 'PAID').length} ${isDe ? 'bezahlt' : 'paid'}`} />
        <StatBox icon={<AlarmClock size={19} />} from="#f43f5e" to="#be123c" label={isDe ? 'Überfällig' : 'Overdue'} value={String(data.overdue_count || 0)} valueColor={(data.overdue_count || 0) > 0 ? C.red : undefined} sub={`${data.reminder_count || 0} ${isDe ? 'Mahnung(en)' : 'reminder(s)'}`} />
        <StatBox icon={<FileText size={19} />} from="#8b5cf6" to="#6d28d9" label={isDe ? 'Rechnungen' : 'Invoices'} value={String(invoices.length)} sub={isDe ? 'insgesamt' : 'in total'} />
      </StatRow>
      {note && <div style={{ ...card, background: C.amberBg, borderColor: C.amberBorder, color: C.amber, fontWeight: 700, fontSize: 14 }}>{note}</div>}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {tabs.map((t) => (
          <button key={t.key} type="button" onClick={() => setTab(t.key)} style={{ ...btnSmall, background: tab === t.key ? C.primary : '#fff', color: tab === t.key ? '#fff' : C.text2 }}>
            {t.label} ({invoices.filter((i) => (i.computed_status || 'OPEN') === t.key).length})
          </button>
        ))}
      </div>
      {shown.length === 0 && <div style={{ ...card, color: C.text2, textAlign: 'center' }}>{isDe ? 'Keine Rechnungen.' : 'No invoices.'}</div>}
      {shown.map((inv) => {
        const total = Number(inv.amount) || 0;
        const paid = Number(inv.paid_amount) || 0;
        const rest = Number(inv.remaining_amount ?? Math.max(total - paid, 0)) || 0;
        const pct = total > 0 ? Math.min(100, Math.round((paid / total) * 100)) : 0;
        const canPay = rest > 0.004 && inv.computed_status !== 'PAID' && inv.computed_status !== 'OTHER';
        const f = ocr[inv.id];
        const rows: Array<[string, string]> =
          f && f !== 'loading'
            ? ([
                [isDe ? 'Rechnungsnummer' : 'Invoice number', f.invoice_number],
                [isDe ? 'Name' : 'Name', f.name],
                [isDe ? 'Absender' : 'Issuer', f.issuer],
                [isDe ? 'Betrag' : 'Amount', f.amount != null ? fmtEur(Number(f.amount), isDe) : ''],
                [isDe ? 'Fällig am' : 'Due date', f.due_date ? fmtDmy(f.due_date) : ''],
                [f.iban_valid === false ? 'IBAN ⚠' : 'IBAN', f.iban],
              ].filter(([, v]) => v && String(v).trim()) as Array<[string, string]>)
            : [];
        const banner = isDe ? inv.alert_banner_de : inv.alert_banner_en;
        return (
          <div key={inv.id} style={{ ...card, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 900, fontSize: 16 }}>{inv.invoice_number}</div>
                <div style={{ fontSize: 13, color: C.text2 }}>{inv.title}</div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontWeight: 900, fontSize: 18, fontVariantNumeric: 'tabular-nums' }}>{fmtEur(total, isDe)}</div>
                {paid > 0 && rest > 0 && <div style={{ fontSize: 12, color: C.red, fontWeight: 800 }}>{isDe ? 'offen' : 'open'} {fmtEur(rest, isDe)}</div>}
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ background: inv.badge_bg_color || '#f1f5f9', color: inv.badge_text_color || C.text2, borderRadius: 999, padding: '3px 10px', fontSize: 12, fontWeight: 800 }}>
                {isDe ? inv.badge_label_de : inv.badge_label_en}
              </span>
              <span style={{ fontSize: 12.5, color: C.text2 }}>
                {isDe ? 'Datum' : 'Date'} {fmtDmy(inv.invoice_date)} · {isDe ? 'Fällig' : 'Due'} {fmtDmy(inv.due_date)}
              </span>
            </div>
            {banner && (
              <div style={{ fontSize: 13, fontWeight: 700, color: inv.alert_banner_type === 'red' ? C.red : inv.alert_banner_type === 'green' ? C.green : C.amber }}>{banner}</div>
            )}

            {/* Read from the invoice file */}
            <div style={{ background: '#f8fafc', border: `1px solid ${C.border}`, borderRadius: 12, padding: '10px 12px' }}>
              <div style={{ fontSize: 11.5, fontWeight: 800, letterSpacing: 0.6, textTransform: 'uppercase', color: '#94a3b8', marginBottom: 6 }}>{isDe ? 'Aus der Rechnung gelesen' : 'Read from the invoice'}</div>
              {f === 'loading' || f === undefined ? (
                <div style={{ fontSize: 13, color: C.text2 }}>{isDe ? 'Rechnung wird gelesen …' : 'Reading invoice …'}</div>
              ) : rows.length === 0 ? (
                <div style={{ fontSize: 13, color: C.text2 }}>{isDe ? 'Keine Angaben gelesen.' : 'Nothing could be read.'}</div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: '6px 16px' }}>
                  {rows.map(([k, v]) => (
                    <div key={k} style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 11.5, color: C.text2 }}>{k}</div>
                      <div style={{ fontSize: 13.5, fontWeight: 700, color: C.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={v}>
                        {v}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Payments: invoice / paid / still open */}
            <div style={{ border: `1px solid ${C.border}`, borderRadius: 12, padding: '10px 12px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
                {[
                  { l: isDe ? 'Rechnung' : 'Invoice', v: total, c: C.text },
                  { l: isDe ? 'Bezahlt' : 'Paid', v: paid, c: C.green },
                  { l: isDe ? 'Noch offen' : 'Still open', v: rest, c: rest > 0 ? C.red : C.green },
                ].map((x) => (
                  <div key={x.l}>
                    <div style={{ fontSize: 11.5, color: C.text2, fontWeight: 600 }}>{x.l}</div>
                    <div style={{ fontSize: 15.5, fontWeight: 900, color: x.c, fontVariantNumeric: 'tabular-nums' }}>{fmtEur(x.v, isDe)}</div>
                  </div>
                ))}
              </div>
              <div style={{ height: 8, borderRadius: 999, background: '#fee2e2', overflow: 'hidden', marginTop: 8 }}>
                <div style={{ width: `${pct}%`, height: '100%', background: 'linear-gradient(90deg,#10b981,#047857)', borderRadius: 999 }} />
              </div>
              {Array.isArray(inv.payments) && inv.payments.length > 0 && (
                <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {inv.payments.map((pm: any) => (
                    <div key={pm.id || `${pm.paid_on}-${pm.amount}`} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
                      <span style={{ color: C.green }}>✓</span>
                      <span style={{ fontWeight: 700, color: C.text }}>{fmtDmy(pm.paid_on)}</span>
                      {pm.note && <span style={{ color: C.text2, flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{pm.note}</span>}
                      <span style={{ marginLeft: 'auto', fontWeight: 800, color: C.green }}>{fmtEur(Number(pm.amount), isDe)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {canPay && inv.payment?.iban && (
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
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" style={btnSmall} onClick={() => openFile(`${API_BASE}/fintax-invoices/${encodeURIComponent(inv.id)}/pdf`, error)}>
                PDF
              </button>
              {canPay && (
                <button type="button" onClick={() => setPaying(inv)} style={{ ...btnPrimary, padding: '7px 16px', fontSize: 13, background: 'linear-gradient(135deg,#10b981,#047857)' }}>
                  {isDe ? 'Jetzt bezahlen' : 'Pay now'}
                </button>
              )}
            </div>
          </div>
        );
      })}
      {paying && (
        <PayDialog
          isDe={isDe}
          inv={paying}
          onClose={() => setPaying(null)}
          onPaid={() => {
            setPaying(null);
            load();
            onChanged?.();
          }}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Contracts (read view)                                               */
/* ------------------------------------------------------------------ */
const CONTRACT_CATEGORIES: Array<{ key: string; de: string }> = [
  { key: 'Rent', de: 'Miete' },
  { key: 'Leasing', de: 'Leasing' },
  { key: 'Insurance', de: 'Versicherung' },
  { key: 'Phone / internet', de: 'Telefon / Internet' },
  { key: 'Software / subscription', de: 'Software / Abo' },
  { key: 'Other', de: 'Sonstiges' },
];

/** "31.12.2028" / "2028-12-31" / ISO -> "2028-12-31" for <input type="date"> */
function toIsoDay(v: any): string {
  const t = String(v || '').trim();
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = t.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return '';
}

function isoToDmy(v: string): string {
  const m = String(v || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

/** Upload a contract -> OCR + AI read it -> client checks the fields -> saved to the contract list */
function ContractUpload({ isDe, clientId, onSaved }: { isDe: boolean; clientId: string; onSaved: () => void }) {
  const { success, error } = useSnackbar();
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState<any>(null);

  const read = async (f: File) => {
    if (!/\.(pdf|jpe?g|png|webp)$/i.test(f.name)) {
      error(isDe ? 'Nur PDF, JPG, PNG oder WEBP' : 'Only PDF, JPG, PNG or WEBP');
      return;
    }
    setReading(true);
    setDraft(null);
    const fd = new FormData();
    fd.append('client_id', clientId);
    fd.append('contract_file', f, f.name);
    const r = await apiUpload<any>('/contracts/upload-read', fd);
    setReading(false);
    if (!r.ok || !r.data?.success) {
      error(r.data?.error || (isDe ? 'Vertrag konnte nicht gelesen werden' : 'The contract could not be read'));
      return;
    }
    const x = r.data.extracted || {};
    const cat = CONTRACT_CATEGORIES.some((c) => c.key === x.category) ? x.category : 'Other';
    setDraft({
      title: String(x.title || f.name.replace(/\.[^.]+$/, '')),
      category: cat,
      amount: Number(x.amount) > 0 ? String(Number(x.amount).toFixed(2)) : '',
      rhythm: ['monthly', 'quarterly', 'yearly'].includes(x.rhythm) ? x.rhythm : 'monthly',
      start_date: toIsoDay(x.start_date),
      runs_until: toIsoDay(x.runs_until),
      notice_period: String(x.notice_period || ''),
      cancel_by_date: toIsoDay(x.cancel_by_date),
      document_filename: r.data.uploaded_file?.originalname || f.name,
      document_path: r.data.uploaded_file?.path || null,
      read_by: x.details?.read_by || (x.scan_ok ? 'OCR' : ''),
      scan_ok: Boolean(x.scan_ok),
      contract_number: x.details?.contract_number || '',
      partner: x.details?.contract_partner || x.title || '',
    });
  };

  const save = async () => {
    if (!draft) return;
    const amount = Number(String(draft.amount).replace(',', '.'));
    if (!String(draft.title).trim()) {
      error(isDe ? 'Bitte einen Namen eintragen' : 'Please enter a name');
      return;
    }
    setSaving(true);
    const r = await apiPost<any>('/contracts', {
      client_id: clientId,
      title: String(draft.title).trim(),
      category: draft.category,
      amount: Number.isFinite(amount) && amount > 0 ? Math.round(amount * 100) / 100 : 0,
      currency: 'EUR',
      rhythm: draft.rhythm,
      // the server keeps contract dates as DD/MM/YYYY
      start_date: isoToDmy(draft.start_date),
      runs_until: isoToDmy(draft.runs_until),
      notice_period: draft.notice_period || '',
      cancel_by_date: isoToDmy(draft.cancel_by_date),
      document_filename: draft.document_filename,
      document_path: draft.document_path,
    });
    setSaving(false);
    if (!r.ok || !r.data?.success) {
      error(r.data?.error || (isDe ? 'Speichern fehlgeschlagen' : 'Saving failed'));
      return;
    }
    success(isDe ? 'Vertrag gespeichert' : 'Contract saved');
    setDraft(null);
    onSaved();
  };

  const set = (k: string, v: any) => setDraft((d: any) => ({ ...d, [k]: v }));
  const field = (label: string, el: ReactNode) => (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 5, minWidth: 0 }}>
      <span style={{ fontSize: 12.5, fontWeight: 700, color: C.text2 }}>{label}</span>
      {el}
    </label>
  );
  const inp: CSSProperties = { ...UI.input, padding: '9px 11px', fontSize: 14 };

  return (
    <div style={{ ...card, padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <UploadDropZone
        title={isDe ? 'Vertrag hochladen' : 'Upload a contract'}
        subtitle={isDe ? 'PDF oder Foto hierher ziehen oder klicken' : 'Drag & drop a PDF or photo here, or click'}
        hint={isDe ? 'OCR und KI lesen Vertragspartner, Betrag, Laufzeit und Kündigungsfrist – Sie prüfen und speichern.' : 'OCR and AI read partner, amount, term and notice period – you check and save.'}
        formats="PDF, JPG, PNG, WEBP · max. 20 MB"
        busy={reading}
        busyText={isDe ? 'Vertrag wird gelesen …' : 'Reading the contract …'}
        onFile={read}
      />
      {draft && (
        <div style={{ border: `1px solid ${C.border}`, background: '#f5f9ff', borderRadius: 14, padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ fontWeight: 900, fontSize: 15 }}>{isDe ? 'Prüfen & speichern' : 'Check & save'}</div>
            <span style={{ fontSize: 12, fontWeight: 700, color: draft.scan_ok ? '#1d4ed8' : C.amber }}>
              {draft.scan_ok ? `✦ ${isDe ? 'gelesen von' : 'read by'} ${draft.read_by}` : isDe ? 'Konnte nicht automatisch gelesen werden – bitte ausfüllen' : 'Could not be read automatically – please fill in'}
            </span>
            {draft.contract_number && <span style={{ fontSize: 12, color: C.text2 }}>· {isDe ? 'Vertrags-Nr.' : 'Contract no.'} {draft.contract_number}</span>}
            <span style={{ fontSize: 12, color: C.text2 }}>· 📎 {draft.document_filename}</span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10 }}>
            {field(isDe ? 'Vertragspartner / Name' : 'Partner / name', <input value={draft.title} onChange={(e) => set('title', e.target.value)} style={inp} />)}
            {field(
              isDe ? 'Art' : 'Category',
              <select value={draft.category} onChange={(e) => set('category', e.target.value)} style={inp}>
                {CONTRACT_CATEGORIES.map((c) => (
                  <option key={c.key} value={c.key}>
                    {isDe ? c.de : c.key}
                  </option>
                ))}
              </select>
            )}
            {field(isDe ? 'Betrag (€)' : 'Amount (€)', <input value={draft.amount} inputMode="decimal" onChange={(e) => set('amount', e.target.value)} style={{ ...inp, textAlign: 'right' }} />)}
            {field(
              isDe ? 'Rhythmus' : 'Rhythm',
              <select value={draft.rhythm} onChange={(e) => set('rhythm', e.target.value)} style={inp}>
                <option value="monthly">{isDe ? 'monatlich' : 'monthly'}</option>
                <option value="quarterly">{isDe ? 'vierteljährlich' : 'quarterly'}</option>
                <option value="yearly">{isDe ? 'jährlich' : 'yearly'}</option>
              </select>
            )}
            {field(isDe ? 'Beginn' : 'Start', <input type="date" value={draft.start_date} onChange={(e) => set('start_date', e.target.value)} style={inp} />)}
            {field(isDe ? 'Läuft bis' : 'Runs until', <input type="date" value={draft.runs_until} onChange={(e) => set('runs_until', e.target.value)} style={inp} />)}
            {field(isDe ? 'Kündigungsfrist' : 'Notice period', <input value={draft.notice_period} placeholder={isDe ? 'z. B. 3 Monate' : 'e.g. 3 months'} onChange={(e) => set('notice_period', e.target.value)} style={inp} />)}
            {field(isDe ? 'Kündigen bis' : 'Cancel by', <input type="date" value={draft.cancel_by_date} onChange={(e) => set('cancel_by_date', e.target.value)} style={inp} />)}
          </div>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button type="button" onClick={() => setDraft(null)} disabled={saving} style={btnSmall}>
              {isDe ? 'Verwerfen' : 'Discard'}
            </button>
            <button type="button" onClick={save} disabled={saving} style={{ ...btnPrimary, opacity: saving ? 0.6 : 1 }}>
              {saving ? (isDe ? 'Speichert …' : 'Saving …') : isDe ? 'Vertrag speichern' : 'Save contract'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function ContractsScreen({ isDe, clientId }: { isDe: boolean; clientId: string }) {
  const { error } = useSnackbar();
  const [data, setData] = useState<any>(null);
  const loadContracts = useCallback(() => {
    apiGet(`/contracts?client_id=${encodeURIComponent(clientId)}`).then(setData);
  }, [clientId]);
  useEffect(() => {
    loadContracts();
  }, [loadContracts]);
  if (!data) return <div style={{ ...card, color: C.text2, textAlign: 'center' }}>{isDe ? 'Lade…' : 'Loading…'}</div>;
  const row = (c: any) => (
    <div key={c.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 6px', borderBottom: `1px solid ${C.border}` }}>
      <div style={{ flex: 1 }}>
        <div style={{ fontWeight: 800, fontSize: 15, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {c.title}
          {c.extracted_data?.read_by && (
            <span style={{ fontSize: 11, fontWeight: 800, color: '#1d4ed8', background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: 999, padding: '1px 8px' }}>
              ✦ {String(c.extracted_data.read_by).includes('AI') ? (isDe ? 'KI gelesen' : 'read by AI') : isDe ? 'OCR gelesen' : 'read by OCR'}
            </span>
          )}
        </div>
        <div style={{ fontSize: 13, color: C.text2 }}>
          {c.category} · {fmtEur(c.amount, isDe)} / {c.rhythm}
          {c.runs_until ? ` · ${isDe ? 'bis' : 'until'} ${fmtDmy(c.runs_until)}` : ''}
          {c.extracted_data?.contract_number ? ` · ${isDe ? 'Nr.' : 'No.'} ${c.extracted_data.contract_number}` : ''}
          {c.notice_period ? ` · ${isDe ? 'Kündigungsfrist' : 'notice'} ${c.notice_period}` : ''}
        </div>
        {(isDe ? c.cancel_badge_label_de : c.cancel_badge_label_en) && (
          <div style={{ fontSize: 12.5, color: c.is_urgent_cancel ? C.red : C.amber, fontWeight: 700 }}>{isDe ? c.cancel_badge_label_de : c.cancel_badge_label_en}</div>
        )}
      </div>
      {c.document_filename && (
        <button type="button" style={btnSmall} onClick={() => openFile(`${API_BASE}/contracts/${encodeURIComponent(c.id)}/document`, error)}>
          {isDe ? 'Ansehen' : 'View'}
        </button>
      )}
    </div>
  );
  const active: any[] = data.active_contracts || [];
  const action: any[] = data.action_needed || [];
  const ended: any[] = data.ended_contracts || [];
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <StatRow>
        <StatBox icon={<Wallet size={19} />} from="#ec4899" to="#be185d" label={isDe ? 'Kosten pro Monat' : 'Costs per month'} value={fmtEur(data.running_costs_per_month, isDe)} sub={isDe ? 'laufende Verträge' : 'running contracts'} />
        <StatBox icon={<FileText size={19} />} from="#3b82f6" to="#1d4ed8" label={isDe ? 'Aktive Verträge' : 'Active contracts'} value={String(data.active_contracts_count || active.length)} />
        <StatBox icon={<TriangleAlert size={19} />} from="#f43f5e" to="#be123c" label={isDe ? 'Handlung nötig' : 'Action needed'} value={String(action.length)} valueColor={action.length > 0 ? C.red : undefined} sub={isDe ? 'z. B. Kündigungsfrist' : 'e.g. notice period'} />
        <StatBox icon={<Clock size={19} />} from="#64748b" to="#334155" label={isDe ? 'Beendet' : 'Ended'} value={String(ended.length)} />
      </StatRow>
      <ContractUpload isDe={isDe} clientId={clientId} onSaved={loadContracts} />
      {action.length > 0 && (
        <SectionCard title={<span style={{ color: C.red }}>{isDe ? 'Handlung nötig' : 'Action needed'}</span>} sub={`${action.length}`}>
          {action.map(row)}
        </SectionCard>
      )}
      <SectionCard title={isDe ? 'Aktive Verträge' : 'Active contracts'} sub={`${active.length}`}>
        {active.length === 0 ? <div style={{ color: C.text2, textAlign: 'center', padding: 10 }}>{isDe ? 'Keine Verträge.' : 'No contracts.'}</div> : active.map(row)}
      </SectionCard>
      {ended.length > 0 && (
        <SectionCard title={<span style={{ color: C.text2 }}>{isDe ? 'Beendet' : 'Ended'}</span>} sub={`${ended.length}`}>
          {ended.map(row)}
        </SectionCard>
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

  const upcomingList: any[] = data.upcoming || [];
  const nextA = upcomingList[0];
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <StatRow>
        <StatBox icon={<CalendarDays size={19} />} from="#10b981" to="#047857" label={isDe ? 'Nächster Termin' : 'Next appointment'} value={nextA ? `${fmtDmy(String(nextA.start_berlin || '').slice(0, 10))} ${String(nextA.start_berlin || '').slice(11, 16)}` : '—'} sub={nextA ? String(nextA.title || '') : isDe ? 'Kein Termin geplant' : 'Nothing planned'} />
        <StatBox icon={<Clock size={19} />} from="#3b82f6" to="#1d4ed8" label={isDe ? 'Anstehend' : 'Upcoming'} value={String(upcomingList.length)} onClick={() => setTab('upcoming')} />
        <StatBox icon={<CircleCheck size={19} />} from="#64748b" to="#334155" label={isDe ? 'Vergangen' : 'Past'} value={String((data.past || []).length)} onClick={() => setTab('past')} />
      </StatRow>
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
  assistant: 'assistant',
  messages: 'messages',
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

function screenFromPath(pathname: string, _isDe: boolean): Screen {
  const slug = pathname.split('/').filter(Boolean)[1] || 'overview';
  switch (slug) {
    case 'accounting':
      return { id: 'fibu' };
    case 'bank':
      return { id: 'bank' };
    case 'cash':
      return { id: 'cash' };
    case 'payroll':
      return { id: 'payroll' };
    case 'correspondence':
      return { id: 'correspondence' };
    case 'master-data':
    case 'formation':
      return { id: 'master' };
    case 'invoices':
      return { id: 'invoices' };
    case 'contracts':
      return { id: 'contracts' };
    case 'appointments':
      return { id: 'appointments' };
    case 'assistant':
      return { id: 'assistant' };
    case 'messages':
    case 'nachrichten':
      return { id: 'messages' };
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
type NavKey = 'home' | 'fibu' | 'bank' | 'cash' | 'payroll' | 'correspondence' | 'master' | 'invoices' | 'contracts' | 'appointments' | 'documents' | 'assistant' | 'messages';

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
        { key: 'messages', icon: ic(MessageSquare), color: C.primary, label: isDe ? 'Nachrichten' : 'Messages' },
        { key: 'invoices', icon: ic(Receipt), color: '#2563eb', label: isDe ? 'Rechnungen von FinTax' : 'Invoices from FinTax' },
        { key: 'appointments', icon: ic(CalendarDays), color: '#047857', label: isDe ? 'Termine' : 'Appointments' },
        { key: 'assistant', icon: ic(Bot), color: '#7c3aed', label: isDe ? 'KI-Assistent' : 'AI assistant' },
      ],
    },
  ];
  return (
    <nav style={{ display: 'flex', flexDirection: 'column', height: '100%', padding: '12px 12px', boxSizing: 'border-box', gap: 4, background: 'linear-gradient(180deg, #ffffff 0%, #f8fbfb 100%)' }}>
      <style>{`
        .ct-nav-item { width: 100%; display: flex; align-items: center; gap: 11px; padding: 6px 10px; border-radius: 11px; border: none; cursor: pointer; text-align: left; font-size: 14px; font-weight: 600; color: #334155; background: transparent; font-family: inherit; position: relative; transition: background .18s ease, color .18s ease, transform .18s ease; }
        .ct-nav-item:hover { background: #f1f5f9; color: #0f172a; transform: translateX(2px); }
        .ct-nav-item:focus-visible { outline: 2px solid ${C.primary}; outline-offset: 1px; }
        .ct-nav-item .ct-nav-ic { width: 30px; height: 30px; border-radius: 9px; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; background: color-mix(in srgb, var(--ic) 12%, white); color: var(--ic); transition: background .18s ease, color .18s ease, box-shadow .18s ease, transform .18s ease; }
        .ct-nav-item:hover .ct-nav-ic { background: color-mix(in srgb, var(--ic) 20%, white); transform: scale(1.06); }
        .ct-nav-item.on { background: linear-gradient(90deg, #e3f0f0 0%, #f2f8f8 100%); color: ${C.primary}; font-weight: 800; }
        .ct-nav-item.on::before { content: ''; position: absolute; left: -12px; top: 8px; bottom: 8px; width: 4px; border-radius: 0 4px 4px 0; background: ${C.primary}; }
        .ct-nav-item.on .ct-nav-ic { background: linear-gradient(135deg, var(--ic), color-mix(in srgb, var(--ic) 70%, black)); color: #fff; box-shadow: 0 6px 14px -6px var(--ic); }
        .ct-nav-out { display: flex; align-items: center; gap: 10px; width: 100%; background: none; border: none; text-align: left; padding: 9px 12px; color: ${C.red}; font-size: 13.5px; font-weight: 700; cursor: pointer; border-radius: 10px; font-family: inherit; transition: background .18s ease; }
        .ct-nav-out:hover { background: ${C.redBg}; }
      `}</style>
      <div style={{ display: 'flex', alignItems: 'center', gap: 11, padding: '10px', margin: '0 0 6px', borderRadius: 16, background: `linear-gradient(135deg, ${C.primary}0f, ${C.primary}05)`, border: `1px solid ${C.primary}1a` }}>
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
          <div key={gi} style={{ marginBottom: 6, display: 'flex', flexDirection: 'column', gap: 1 }}>
            {g.label && (
              <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: 0.7, textTransform: 'uppercase', color: '#94a3b8', padding: '6px 12px 3px' }}>{g.label}</div>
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
        padding: '14px 16px',
        fontFamily: 'inherit',
        border: `1px solid ${hover ? `${props.from}66` : C.border}`,
        boxShadow: hover ? `0 14px 28px -14px ${props.from}80, 0 2px 6px rgba(15,23,42,0.06)` : '0 1px 2px rgba(15,23,42,0.04)',
        transform: hover ? 'translateY(-2px)' : 'none',
        transition: 'box-shadow .2s ease, border-color .2s ease, transform .2s ease',
      }}
    >
      <IconTile icon={props.icon} from={props.from} to={props.to} hover={hover} size={40} />
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 12.5, color: C.text2, fontWeight: 600 }}>{props.label}</div>
        <div style={{ fontSize: 18, fontWeight: 900, color: C.text, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontVariantNumeric: 'tabular-nums' }}>{props.value}</div>
        {props.hint && <div style={{ fontSize: 12, color: C.text2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{props.hint}</div>}
      </div>
    </button>
  );
}


/* ------------------------------------------------------------------ */
/* Portal shell                                                        */
/* ------------------------------------------------------------------ */
export function ClientAppPortal({ lang, renderLegacy }: ClientAppPortalProps) {
  // The top bar scrolls away with the page: the fixed sidebar and the sticky page header follow its
  // real bottom edge, so they always touch the top bar (or the top of the window once it is gone).
  const [navBottom, setNavBottom] = useState(64);
  useEffect(() => {
    let raf = 0;
    const measure = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const nav = document.querySelector('.fintax-navbar');
        const b = nav ? Math.max(0, Math.round(nav.getBoundingClientRect().bottom)) : 0;
        setNavBottom((prev) => (prev === b ? prev : b));
      });
    };
    measure();
    document.addEventListener('scroll', measure, true);
    window.addEventListener('resize', measure);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('scroll', measure, true);
      window.removeEventListener('resize', measure);
    };
  }, []);
  const { user } = useAuth();
  const isDe = lang === 'de';
  const clientId = user?.id || '';
  const [screen, setScreen] = useState<Screen>(() => screenFromPath(window.location.pathname, isDe));
  const [subTitle, setSubTitle] = useState<{ title: string; subtitle?: string } | null>(null);
  const [docs, setDocs] = useState<any[]>([]);
  const [invoices, setInvoices] = useState<any>(null);
  const [contracts, setContracts] = useState<any>(null);
  const [appointments, setAppointments] = useState<any>(null);
  const [masterInfo, setMasterInfo] = useState<{ percent: number; status: string } | null>(null);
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
    const [d, inv, con, ap, md] = await Promise.all([
      apiGet<any>(`/documents?${q}`),
      apiGet<any>(`/fintax-invoices?${q}`),
      apiGet<any>(`/contracts?${q}`),
      apiGet<any>(`/appointments?${q}`),
      apiGet<any>(`/master-data?${q}`),
    ]);
    setMasterInfo(md?.progress ? { percent: Number(md.progress.percentage) || 0, status: String(md?.masterData?.status || 'DRAFT').toUpperCase() } : null);
    const list = Array.isArray(d) ? d : Array.isArray(d?.documents) ? d.documents : [];
    list.sort((a: any, b: any) => String(b.uploaded_at || b.created_at || '').localeCompare(String(a.uploaded_at || a.created_at || '')));
    setDocs(list);
    setInvoices(inv);
    setContracts(con);
    setAppointments(ap);
    setLoading(false);
  }, [clientId, loadMoney]);

  // unread messages from FinTax (badge in the sidebar); the messages screen marks them read itself
  const [msgUnread, setMsgUnread] = useState(0);
  useEffect(() => {
    if (!clientId) return;
    let stop = false;
    const tick = async () => {
      if (document.hidden) return;
      const r = await apiGet<{ unread?: number }>(`/messages/unread?client_id=${encodeURIComponent(clientId)}`);
      if (!stop && r && typeof r.unread === 'number') setMsgUnread(r.unread);
    };
    tick();
    const t = setInterval(tick, 30000);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [clientId, screen.id]);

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
      assistant: { t: isDe ? 'KI-Assistent' : 'AI assistant', s: isDe ? 'Fragen zu Portal, Belegen und Buchhaltung' : 'Questions about the portal, receipts and bookkeeping' },
      documents: { t: isDe ? 'Alle Dokumente' : 'All documents' },
      messages: { t: isDe ? 'Nachrichten' : 'Messages', s: isDe ? 'Direkt mit Ihrem FinTax-Team schreiben' : 'Write directly with your FinTax team' },
      cash: { t: isDe ? 'Kasse' : 'Cash', s: isDe ? 'Kassenbuch & Kassenbelege' : 'Cash book & cash receipts' },
      master: { t: isDe ? 'Stammdaten' : 'Master records', s: isDe ? 'Unternehmensdaten & Gründungsunterlagen' : 'Company details & formation documents' },
    }),
    [isDe]
  );

  const back = () => {
    if (screen.id === 'bank' && window.location.pathname.startsWith('/mandant/bank/')) {
      // account page -> bank list
      window.history.pushState(window.history.state, '', '/mandant/bank');
      window.dispatchEvent(new PopStateEvent('popstate'));
    } else if (screen.id === 'bank' || screen.id === 'cash') go({ id: 'fibu' });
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
    go({ id: key });
  };

  const reviewDocs = docs.filter((d) => /NEEDS_ATTENTION|READY_FOR_REVIEW/i.test(String(d.status || ''))).length;
  const invoiceAction = Number(invoices?.action_needed_count || 0);
  const contractAction = Number(contracts?.action_needed_count || 0);
  const navBadges: Partial<Record<NavKey, number>> = {
    messages: (screen.id !== 'messages' && msgUnread) || undefined,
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
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {/* Greeting */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: 220 }}>
            <div style={{ fontSize: 24, fontWeight: 900, color: C.text, letterSpacing: -0.3 }}>
              {greeting}, {firstName} 👋
            </div>
            <div style={{ fontSize: 13.5, color: C.text2, marginTop: 3, textTransform: 'none' }}>
              <span style={{ textTransform: 'capitalize' }}>{today}</span>
              {user?.clientNumber && (
                <>
                  <span style={{ color: '#cbd5e1' }}> · </span>
                  {isDe ? 'Mandanten-Nr.' : 'Client no.'} {user.clientNumber}
                </>
              )}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" onClick={loadHome} title={isDe ? 'Aktualisieren' : 'Refresh'} style={{ background: C.surface, border: `1px solid ${C.border}`, color: C.text, borderRadius: 12, padding: '9px 11px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center' }}>
              <RefreshCw size={16} strokeWidth={2.4} />
            </button>
            <button type="button" onClick={() => navigate('bank')} style={{ ...btnPrimary, display: 'inline-flex', alignItems: 'center', gap: 6, borderRadius: 12, padding: '9px 16px', fontSize: 14 }}>
              <Plus size={16} strokeWidth={2.6} /> {isDe ? 'Dokument hochladen' : 'Upload document'}
            </button>
          </div>
        </div>

        {/* Key figures */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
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
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, margin: '2px 0 10px', flexWrap: 'wrap' }}>
            <div style={{ fontWeight: 900, fontSize: 17, color: C.text }}>{isDe ? 'Einnahmen & Ausgaben' : 'Income & expenses'}</div>
            <div style={{ fontSize: 13, color: C.text2 }}>
              {money && money !== 'loading'
                ? `${monthLabel(money.monthKey, isDe)} · ${isDe ? 'laut Kontoauszug' : 'from your bank statement'}`
                : isDe ? 'aus Ihrem letzten Kontoauszug' : 'from your latest bank statement'}
            </div>
          </div>
          <StatRow min={240}>
            <StatBox
              icon={<TrendingUp size={19} strokeWidth={2.3} />}
              from="#10b981"
              to="#047857"
              label={isDe ? 'Monatliche Einnahmen' : 'Monthly income'}
              value={money === 'loading' ? '…' : money ? fmtEur(money.income, isDe) : '—'}
              valueColor="#047857"
              sub={money === 'loading' ? undefined : money ? monthLabel(money.monthKey, isDe) : isDe ? 'Noch kein Kontoauszug gelesen' : 'No bank statement read yet'}
              onClick={() => navigate('bank')}
            />
            <StatBox
              icon={<TrendingDown size={19} strokeWidth={2.3} />}
              from="#f43f5e"
              to="#be123c"
              label={isDe ? 'Monatliche Ausgaben' : 'Monthly expenses'}
              value={money === 'loading' ? '…' : money ? fmtEur(money.expenses, isDe) : '—'}
              valueColor={C.red}
              sub={money === 'loading' ? undefined : money ? monthLabel(money.monthKey, isDe) : isDe ? 'Noch kein Kontoauszug gelesen' : 'No bank statement read yet'}
              onClick={() => navigate('bank')}
            />
            {(() => {
              const net = money && money !== 'loading' ? Math.round((money.income - money.expenses) * 100) / 100 : null;
              const positive = net === null || net >= 0;
              return (
                <StatBox
                  icon={<Wallet size={19} strokeWidth={2.3} />}
                  from={positive ? '#0ea5e9' : '#f59e0b'}
                  to={positive ? '#0369a1' : '#b45309'}
                  label={isDe ? 'Ergebnis' : 'Result'}
                  value={money === 'loading' ? '…' : net === null ? '—' : `${net > 0 ? '+' : ''}${fmtEur(net, isDe)}`}
                  valueColor={net === null ? undefined : positive ? '#047857' : C.red}
                  sub={isDe ? 'Einnahmen − Ausgaben' : 'income − expenses'}
                  onClick={() => navigate('bank')}
                />
              );
            })()}
          </StatRow>
        </div>

        {/* Modules */}
        <div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, margin: '2px 0 10px' }}>
            <div style={{ fontWeight: 900, fontSize: 17, color: C.text }}>{isDe ? 'Ihre Module' : 'Your modules'}</div>
            <div style={{ fontSize: 13, color: C.text2 }}>{isDe ? 'Alles für Ihre Buchhaltung an einem Ort' : 'Everything for your bookkeeping in one place'}</div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 12 }}>
            <ModuleCard
              icon={<ChartColumn size={20} strokeWidth={2.2} />} from="#10b981" to="#047857"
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
              icon={<Users size={20} strokeWidth={2.2} />} from="#8b5cf6" to="#6d28d9"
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
              icon={<Mail size={20} strokeWidth={2.2} />} from="#f97316" to="#c2410c"
              title={isDe ? 'Schriftverkehr' : 'Correspondence'}
              description={isDe ? 'Briefe vom Finanzamt und von Behörden – mit Fristen und Antworten.' : 'Letters from the tax office and authorities – with deadlines and answers.'}
              meta={[{ label: isDe ? 'Briefe' : 'Letters', value: String(letterDocs) }]}
              badge={letterReview > 0 ? `${letterReview} ${isDe ? 'in Prüfung' : 'in review'}` : undefined}
              badgeColors={{ bg: C.amberBg, fg: C.amber }}
              cta={isDe ? 'Hochladen' : 'Upload'}
              onClick={() => navigate('correspondence')}
            />
            <ModuleCard
              icon={<Building size={20} strokeWidth={2.2} />} from="#6366f1" to="#4338ca"
              title={isDe ? 'Stammdaten' : 'Master records'}
              description={isDe ? 'Handelsregister, Gewerbeanmeldung, Satzung und Unternehmensdaten.' : 'Commercial register, business registration, bylaws and company data.'}
              meta={[
                { label: isDe ? 'Vollständig' : 'Complete', value: masterInfo ? `${masterInfo.percent} %` : '…' },
                { label: isDe ? 'Dokumente' : 'Documents', value: String(masterCount) },
              ]}
              badge={masterInfo && masterInfo.percent < 100 ? (isDe ? 'Unvollständig' : 'Incomplete') : masterInfo && (masterInfo.status === 'SUBMITTED' || masterInfo.status === 'VERIFIED') ? (isDe ? 'Gesendet' : 'Sent') : undefined}
              badgeColors={masterInfo && masterInfo.percent < 100 ? { bg: C.amberBg, fg: C.amber } : { bg: C.greenBg, fg: C.green }}
              cta={isDe ? 'Verwalten' : 'Manage'}
              onClick={() => navigate('master')}
            />
            <ModuleCard
              icon={<Receipt size={20} strokeWidth={2.2} />} from="#3b82f6" to="#1d4ed8"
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
              icon={<FileText size={20} strokeWidth={2.2} />} from="#ec4899" to="#be185d"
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
            <ModuleCard
              icon={<MessageSquare size={20} strokeWidth={2.2} />} from="#14b8a6" to={C.primary}
              title={isDe ? 'Nachrichten' : 'Messages'}
              description={isDe ? 'Fragen an Ihr FinTax-Team – mit Foto oder PDF.' : 'Questions to your FinTax team – with photo or PDF.'}
              meta={[{ label: isDe ? 'Ungelesen' : 'Unread', value: String(msgUnread) }]}
              badge={msgUnread > 0 ? `${msgUnread} ${isDe ? 'neu' : 'new'}` : undefined}
              badgeRed
              cta={isDe ? 'Schreiben' : 'Write'}
              onClick={() => navigate('messages')}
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
            <IconTile icon={<CalendarDays size={20} strokeWidth={2.2} />} from="#10b981" to="#047857" />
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
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <StatRow>
        <StatBox icon={<Landmark size={19} />} from="#10b981" to="#047857" label={isDe ? 'Kontoauszüge' : 'Bank statements'} value={String(statementDocs)} onClick={() => go({ id: 'bank' })} />
        <StatBox icon={<Receipt size={19} />} from="#3b82f6" to="#1d4ed8" label={isDe ? 'Belege' : 'Receipts'} value={String(Math.max(0, fibuDocs.length - statementDocs))} />
        <StatBox icon={<TriangleAlert size={19} />} from="#f59e0b" to="#b45309" label={isDe ? 'In Prüfung' : 'In review'} value={String(fibuReview)} valueColor={fibuReview > 0 ? C.amber : undefined} sub={isDe ? 'bei FinTax' : 'at FinTax'} />
        <StatBox icon={<TrendingDown size={19} />} from="#f43f5e" to="#be123c" label={isDe ? 'Ausgaben (Bank)' : 'Expenses (bank)'} value={money && money !== 'loading' ? fmtEur(money.expenses, isDe) : '—'} valueColor={C.red} sub={money && money !== 'loading' ? monthLabel(money.monthKey, isDe) : undefined} />
      </StatRow>
      <CardGrid>
        <ModuleCard
          icon={<Landmark size={21} />} from="#10b981" to="#047857"
          title="Bank"
          description={isDe ? 'Kontoauszüge und Belege je Monat hochladen.' : 'Upload bank statements and receipts per month.'}
          meta={[{ label: isDe ? 'Auszüge' : 'Statements', value: String(statementDocs) }]}
          cta={isDe ? 'Öffnen' : 'Open'}
          onClick={() => go({ id: 'bank' })}
        />
        <ModuleCard
          icon={<Banknote size={21} />} from="#f59e0b" to="#b45309"
          title={isDe ? 'Kasse' : 'Cash'}
          description={isDe ? 'Kassenbuch und Kassenbelege.' : 'Cash book and cash receipts.'}
          cta={isDe ? 'Öffnen' : 'Open'}
          onClick={() => navigate('cash')}
        />
      </CardGrid>
      </div>
    );
  } else if (screen.id === 'bank') {
    body = <ClientBankModule isDe={isDe} clientId={clientId} onTitleChange={onBankTitle} />;
  } else if (screen.id === 'payroll') {
    body = <ClientPayrollModule isDe={isDe} clientId={clientId} onTitleChange={onBankTitle} />;
  } else if (screen.id === 'cash') {
    body = <ClientCashModule isDe={isDe} clientId={clientId} />;
  } else if (screen.id === 'master') {
    body = (
      <ClientMasterModule
        isDe={isDe}
        clientId={clientId}
        defaultCompanyName={user?.name && user.name !== 'Mandant' ? user.name : undefined}
        signerName={displayName}
        onDone={loadHome}
      />
    );
  } else if (screen.id === 'correspondence') {
    body = <ClientCorrespondenceModule isDe={isDe} clientId={clientId} onTitleChange={onBankTitle} />;
  } else if (screen.id === 'invoices') {
    body = <InvoicesScreen isDe={isDe} clientId={clientId} onChanged={loadHome} />;
  } else if (screen.id === 'contracts') {
    body = <ContractsScreen isDe={isDe} clientId={clientId} />;
  } else if (screen.id === 'messages') {
    body = <ClientMessagesModule isDe={isDe} clientId={clientId} onUnreadChange={setMsgUnread} />;
  } else if (screen.id === 'assistant') {
    body = <ClientAssistantModule isDe={isDe} clientId={clientId} lang={lang} userName={displayName} />;
  } else if (screen.id === 'appointments') {
    body = <AppointmentsScreen isDe={isDe} clientId={clientId} />;
  } else if (screen.id === 'documents') {
    const docReview = docs.filter((d) => /NEEDS_ATTENTION|READY_FOR_REVIEW/i.test(String(d.status || ''))).length;
    body = (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <StatRow>
          <StatBox icon={<FolderOpen size={19} />} from="#0ea5e9" to="#0369a1" label={isDe ? 'Dokumente' : 'Documents'} value={String(docs.length)} sub={isDe ? 'insgesamt' : 'in total'} />
          <StatBox icon={<TriangleAlert size={19} />} from="#f59e0b" to="#b45309" label={isDe ? 'In Prüfung' : 'In review'} value={String(docReview)} valueColor={docReview > 0 ? C.amber : undefined} />
          <StatBox icon={<CircleCheck size={19} />} from="#10b981" to="#047857" label={isDe ? 'Bearbeitet' : 'Processed'} value={String(docs.length - docReview)} valueColor="#047857" />
        </StatRow>
        {docs.length === 0 ? (
          <div style={{ ...card, color: C.text2, textAlign: 'center' }}>{isDe ? 'Noch keine Dokumente.' : 'No documents yet.'}</div>
        ) : (
          <CardGrid>{docs.map((d) => <DocRow key={d.id} d={d} isDe={isDe} asCard />)}</CardGrid>
        )}
      </div>
    );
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

  const maxW = 1400;
  const asideTop = navBottom;

  return (
    <div style={{ display: 'flex', flex: '1 0 auto', minHeight: '100%', background: C.bg }}>
      {isWide && (
        <>
          {/* placeholder keeps the content next to the fixed sidebar */}
          <div style={{ width: 272, flexShrink: 0 }} />
          <aside style={{ position: 'fixed', top: asideTop, left: 0, bottom: 0, width: 272, zIndex: 30, background: C.surface, borderRight: `1px solid ${C.border}` }}>
            {sideNav}
          </aside>
        </>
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
          <div style={{ background: C.surface, borderBottom: `1px solid ${C.border}`, position: 'sticky', top: asideTop, zIndex: 20 }}>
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
                    {(screen.id === 'bank' || screen.id === 'cash' || (screen.id === 'legacy' && screen.tab === 'ACCOUNTING')) && (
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
