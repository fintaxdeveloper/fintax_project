import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, ChevronDown, ChevronRight, Send, FileText, RotateCcw, Paperclip, UploadCloud, X, ScanText, Loader2, Wallet, Trash2, BookOpen } from 'lucide-react';
import type { Language } from '../translations';
import { useAuth } from '../context/AuthContext';
import { useSnackbar } from '../context/SnackbarContext';
import { openAuthenticatedFileInNewTab } from '../utils/authFile';
import AdminClientLedgerModal from './AdminClientLedgerModal';

const API_BASE =
  typeof window !== 'undefined' &&
  window.location.hostname !== 'localhost' &&
  window.location.hostname !== '127.0.0.1'
    ? '/api'
    : 'http://localhost:5000/api';

type AdminStatus = 'DRAFT' | 'OPEN' | 'OVERDUE' | 'DUNNING' | 'PAID' | 'CREDITED' | 'CANCELLED' | 'OFFSET';
type TabKey = 'ALL' | AdminStatus;
type DunningSub = 'ALL' | 1 | 2 | 3 | 4 | 5;

interface AdminInvoice {
  id: string;
  client_id: string;
  invoice_number: string;
  title: string;
  amount: number;
  currency: string;
  invoice_date: string;
  due_date: string;
  admin_status: AdminStatus;
  dunning_stage: number;
  days_overdue: number;
  next_stage: number | null;
  next_stage_day: number | null;
  next_stage_due: boolean;
  client_name?: string;
  client_number?: string;
  has_attachment?: boolean;
  attachment_name?: string | null;
  /** part payments recorded by FinTax */
  paid_amount?: number;
  remaining_amount?: number;
  payments?: InvoicePayment[];
  /** open "I have paid" notice from the client */
  payment_notice?: PaymentNotice | null;
}

interface PaymentNotice {
  id: string;
  amount: number;
  paid_on: string;
  note?: string | null;
}

interface InvoicePayment {
  id: string;
  amount: number;
  paid_on: string;
  note?: string | null;
}

const MAX_PDF_BYTES = 25 * 1024 * 1024;
const isPdfFile = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
const isImageFile = (f: File) => /^image\/(jpeg|png)$/.test(f.type) || /\.(jpe?g|png)$/i.test(f.name);
const isInvoiceFile = (f: File) => isPdfFile(f) || isImageFile(f);
const fileSize = (n: number) => (n >= 1024 * 1024 ? `${(n / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** Fields read from a dropped invoice PDF (POST /admin/invoices/read-pdf) */
interface PdfFields {
  name: string | null;
  issuer: string | null;
  iban: string | null;
  /** false = IBAN found after an "IBAN" label, but its check digits are wrong */
  iban_valid?: boolean | null;
  bic: string | null;
  phone: string | null;
  email: string | null;
  amount: number | null;
  currency: string;
  invoice_date: string | null;
  due_date: string | null;
  invoice_number: string | null;
  customer_number: string | null;
}
interface PdfRead {
  fields: PdfFields;
  source: string;
  text: string;
  matchedClient: string | null;
}

/** lower-case, no umlauts / company forms / punctuation — for matching client names inside the PDF text */
const normName = (s: string) =>
  ` ${String(s || '')
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/\b(gmbh|ug|ag|kg|ohg|gbr|mbh|ltd|llc|inc|fze|fzco|e\.?\s?k|e\.?\s?v|co)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()} `;
const fmtIsoDate = (iso: string | null) => (iso && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '—');

interface ClientOption {
  id: string;
  name: string;
  client_number?: string;
  role: string;
  is_active?: boolean;
}

const STAGE_LABEL: Record<number, { en: string; de: string }> = {
  1: { en: 'Payment reminder', de: 'Zahlungserinnerung' },
  2: { en: 'Dunning 1', de: 'Mahnung 1' },
  3: { en: 'Dunning 2', de: 'Mahnung 2' },
  4: { en: 'Dunning 3', de: 'Mahnung 3' },
  5: { en: 'Sent to collection', de: 'Inkasso' },
};

const STATUS_LABEL: Record<AdminStatus, { en: string; de: string }> = {
  DRAFT: { en: 'Draft', de: 'Entwurf' },
  OPEN: { en: 'Open', de: 'Offen' },
  OVERDUE: { en: 'Overdue', de: 'Überfällig' },
  DUNNING: { en: 'Dunning', de: 'Mahnwesen' },
  PAID: { en: 'Paid', de: 'Bezahlt' },
  CREDITED: { en: 'Credited', de: 'Gutgeschrieben' },
  CANCELLED: { en: 'Cancelled', de: 'Storniert' },
  OFFSET: { en: 'Offset', de: 'Verrechnet' },
};

const STATUS_COLOR: Record<AdminStatus, { bg: string; fg: string; border: string }> = {
  DRAFT: { bg: '#f1f5f9', fg: '#475569', border: '#cbd5e1' },
  OPEN: { bg: '#eff6ff', fg: '#1d4ed8', border: '#bfdbfe' },
  OVERDUE: { bg: '#fffbeb', fg: '#b45309', border: '#fde68a' },
  DUNNING: { bg: '#fef2f2', fg: '#b91c1c', border: '#fecaca' },
  PAID: { bg: '#f0fdf4', fg: '#15803d', border: '#bbf7d0' },
  CREDITED: { bg: '#f8fafc', fg: '#64748b', border: '#e2e8f0' },
  CANCELLED: { bg: '#f8fafc', fg: '#64748b', border: '#e2e8f0' },
  OFFSET: { bg: '#f8fafc', fg: '#64748b', border: '#e2e8f0' },
};

/** Severity for sorting clients (most critical first) */
function severity(inv: AdminInvoice): number {
  if (inv.admin_status === 'DUNNING') return 10 + inv.dunning_stage;
  if (inv.admin_status === 'OVERDUE') return 5;
  if (inv.admin_status === 'OPEN') return 2;
  if (inv.admin_status === 'DRAFT') return 1;
  return 0;
}

const isOpenStatus = (s: AdminStatus) => s === 'OPEN' || s === 'OVERDUE' || s === 'DUNNING';

function formatDate(iso: string): string {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : iso;
}

export const AdminInvoicesPanel: React.FC<{
  lang: Language;
  initialClientId?: string | null;
  onClearInitialClient?: () => void;
}> = ({ lang, initialClientId, onClearInitialClient }) => {
  const isDe = lang === 'de';
  const { token } = useAuth();
  const { success, error } = useSnackbar();

  const [invoices, setInvoices] = useState<AdminInvoice[]>([]);
  const [flagCount, setFlagCount] = useState(2);
  const [stageDays, setStageDays] = useState<number[]>([7, 14, 28, 42, 56]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [tab, setTab] = useState<TabKey>('ALL');
  const [dunningSub, setDunningSub] = useState<DunningSub>('ALL');
  const [search, setSearch] = useState('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [moreOpenId, setMoreOpenId] = useState<string | null>(null);
  // Part payments: open panel per invoice + its form
  const [payOpenId, setPayOpenId] = useState<string | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState('');
  const [payNote, setPayNote] = useState('');
  // Ledger (client account) dialog
  const [ledgerFor, setLedgerFor] = useState<{ id: string; name: string; number?: string } | null>(null);

  const [clients, setClients] = useState<ClientOption[]>([]);
  const [formClient, setFormClient] = useState('');
  const [formService, setFormService] = useState('');
  const [formAmount, setFormAmount] = useState('');
  const [formDue, setFormDue] = useState('');
  const [formFile, setFormFile] = useState<File | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [pdfRead, setPdfRead] = useState<PdfRead | null>(null);
  const [pdfReading, setPdfReading] = useState(false);
  const readSeq = useRef(0);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const [saving, setSaving] = useState(false);

  const headers = useMemo(
    () => ({
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    }),
    [token]
  );

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/admin/invoices`, { headers });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Load failed');
      setInvoices(Array.isArray(data.invoices) ? data.invoices : []);
      if (data.settings?.flag_overdue_count) setFlagCount(Number(data.settings.flag_overdue_count));
      if (data.settings?.stage_days) setStageDays([1, 2, 3, 4, 5].map((k) => Number(data.settings.stage_days[k])));
    } catch (e: any) {
      error(e.message || 'Load failed');
    } finally {
      setLoading(false);
    }
  };

  // Only the clients from the Client overview (no staff, no deleted/demo accounts)
  const loadClients = async () => {
    try {
      const res = await fetch(`${API_BASE}/admin/client-overview`, { headers });
      if (!res.ok) return;
      const data = await res.json();
      const list: ClientOption[] = (Array.isArray(data?.clients) ? data.clients : [])
        .filter((c: any) => c && c.client_id)
        .map((c: any) => ({
          id: String(c.client_id),
          name: String(c.name || c.client_id),
          client_number: String(c.client_number || ''),
          role: 'CLIENT',
          is_active: true,
        }));
      list.sort(
        (a, b) =>
          String(a.client_number || '').localeCompare(String(b.client_number || ''), undefined, { numeric: true }) ||
          a.name.localeCompare(b.name)
      );
      setClients(list);
    } catch {
      // client list is optional for viewing
    }
  };

  useEffect(() => {
    load();
    loadClients();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  // Opened from a client page: preselect that client in search and form
  useEffect(() => {
    if (!initialClientId) return;
    setFormClient(initialClientId);
    const c = clients.find((x) => x.id === initialClientId);
    const inv = invoices.find((x) => x.client_id === initialClientId);
    const num = c?.client_number || inv?.client_number;
    if (num) setSearch(num);
    else if (c?.name || inv?.client_name) setSearch(String(c?.name || inv?.client_name));
    if (c || inv) onClearInitialClient?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialClientId, clients, invoices]);

  const post = async (url: string, body: any, okMsg: string) => {
    try {
      const res = await fetch(`${API_BASE}${url}`, { method: 'POST', headers, body: JSON.stringify(body || {}) });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Action failed');
      success(okMsg);
      await load();
      return true;
    } catch (e: any) {
      error(e.message || 'Action failed');
      return false;
    }
  };

  const act = async (inv: AdminInvoice, kind: 'send' | 'next' | 'PAID' | 'CREDITED' | 'CANCELLED' | 'OFFSET' | 'REOPEN') => {
    setBusyId(inv.id);
    setMoreOpenId(null);
    if (kind === 'send') {
      await post(`/admin/invoices/${encodeURIComponent(inv.id)}/send`, {}, isDe ? 'Rechnung an Mandant gesendet' : 'Invoice sent to client');
    } else if (kind === 'next') {
      const label = inv.next_stage ? STAGE_LABEL[inv.next_stage][isDe ? 'de' : 'en'] : '';
      await post(`/admin/invoices/${encodeURIComponent(inv.id)}/next-stage`, {}, `${inv.invoice_number}: ${label}`);
    } else {
      const label =
        kind === 'REOPEN'
          ? isDe ? 'Wieder geöffnet' : 'Reopened'
          : STATUS_LABEL[kind as AdminStatus][isDe ? 'de' : 'en'];
      await post(`/admin/invoices/${encodeURIComponent(inv.id)}/status`, { status: kind }, `${inv.invoice_number}: ${label}`);
    }
    setBusyId(null);
  };

  const todayIso = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  const openPayments = (inv: AdminInvoice) => {
    setMoreOpenId(null);
    if (payOpenId === inv.id) {
      setPayOpenId(null);
      return;
    }
    setPayOpenId(inv.id);
    const rest = Number(inv.remaining_amount ?? inv.amount);
    setPayAmount(rest > 0 ? rest.toFixed(2).replace('.', ',') : '');
    setPayDate(todayIso());
    setPayNote('');
  };

  const addPayment = async (inv: AdminInvoice) => {
    if (!payAmount.trim()) {
      error(isDe ? 'Bitte einen Betrag eingeben.' : 'Please enter an amount.');
      return;
    }
    setBusyId(inv.id);
    const ok = await post(
      `/admin/invoices/${encodeURIComponent(inv.id)}/payments`,
      { amount: payAmount, paid_on: payDate, note: payNote.trim() },
      isDe ? `${inv.invoice_number}: Zahlung erfasst` : `${inv.invoice_number}: payment recorded`
    );
    if (ok) {
      setPayAmount('');
      setPayNote('');
    }
    setBusyId(null);
  };

  const handleNotice = async (inv: AdminInvoice, n: PaymentNotice, kind: 'confirm' | 'dismiss') => {
    if (kind === 'dismiss' && !window.confirm(isDe ? 'Meldung ohne Buchung schließen (Geld nicht eingegangen)?' : 'Close this notice without booking (money not received)?')) return;
    setBusyId(inv.id);
    await post(
      `/admin/payment-notices/${encodeURIComponent(n.id)}/${kind}`,
      {},
      kind === 'confirm'
        ? isDe ? `${inv.invoice_number}: ${money(n.amount)} gebucht` : `${inv.invoice_number}: ${money(n.amount)} recorded`
        : isDe ? 'Meldung geschlossen' : 'Notice closed'
    );
    setBusyId(null);
  };

  const deletePayment = async (inv: AdminInvoice, p: InvoicePayment) => {
    if (!window.confirm(isDe ? `Zahlung ${money(p.amount)} vom ${formatDate(p.paid_on)} löschen?` : `Delete payment ${money(p.amount)} of ${formatDate(p.paid_on)}?`)) return;
    setBusyId(inv.id);
    try {
      const res = await fetch(`${API_BASE}/admin/invoices/${encodeURIComponent(inv.id)}/payments/${encodeURIComponent(p.id)}`, { method: 'DELETE', headers });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Action failed');
      success(isDe ? 'Zahlung gelöscht' : 'Payment deleted');
      await load();
    } catch (e: any) {
      error(e.message || 'Action failed');
    }
    setBusyId(null);
  };

  const pickFile = (f: File | null | undefined) => {
    if (!f) return;
    if (!isInvoiceFile(f)) {
      error(isDe ? 'Nur PDF, JPG oder PNG können angehängt werden.' : 'Only PDF, JPG or PNG files can be attached.');
      return;
    }
    if (f.size > MAX_PDF_BYTES) {
      error(isDe ? 'Die Datei ist größer als 25 MB.' : 'The file is larger than 25 MB.');
      return;
    }
    setFormFile(f);
    readPdf(f);
  };

  /** Finds the client: customer number first, then the longest client name found in the PDF text. */
  const matchClient = (fields: PdfFields, text: string): string | null => {
    const num = String(fields.customer_number || '').replace(/^0+/, '');
    if (num) {
      const byNum = clients.find((c) => String(c.client_number || '').replace(/^0+/, '') === num);
      if (byNum) return byNum.id;
    }
    const hay = normName(`${fields.name || ''} ${text}`);
    let best: ClientOption | null = null;
    for (const c of clients) {
      const n = normName(c.name);
      if (n.trim().length < 3) continue;
      if (hay.includes(n) && (!best || n.length > normName(best.name).length)) best = c;
    }
    return best ? best.id : null;
  };

  /** OCR: read the dropped PDF and fill the empty form fields (nothing is saved). */
  const readPdf = async (f: File, overwrite = false) => {
    const seq = ++readSeq.current;
    setPdfReading(true);
    if (!overwrite) setPdfRead(null);
    try {
      const fd = new FormData();
      fd.append('document', f, f.name);
      const res = await fetch(`${API_BASE}/admin/invoices/read-pdf`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: fd,
      });
      const data = await res.json();
      if (seq !== readSeq.current) return; // a newer file was dropped meanwhile
      if (!res.ok || !data.success) throw new Error(data.error || 'Read failed');
      const fields: PdfFields = data.fields;
      const matchedClient = matchClient(fields, String(data.text || ''));
      setPdfRead({ fields, source: String(data.source || ''), text: String(data.text || ''), matchedClient });
      let filled = 0;
      if (fields.amount && fields.amount > 0 && (overwrite || !formAmount)) {
        setFormAmount(fields.amount.toFixed(2).replace('.', ','));
        filled++;
      }
      if (fields.due_date && (overwrite || !formDue)) {
        setFormDue(fields.due_date);
        filled++;
      }
      if (fields.invoice_number && (overwrite || !formService.trim())) {
        setFormService(`${isDe ? 'Rechnung' : 'Invoice'} ${fields.invoice_number}`);
        filled++;
      }
      if (matchedClient && (overwrite || !formClient)) {
        setFormClient(matchedClient);
        filled++;
      }
      const nothing = !fields.amount && !fields.iban && !fields.name && !fields.invoice_date;
      if (nothing) error(isDe ? 'In der Datei wurde kein lesbarer Text gefunden.' : 'No readable text was found in the file.');
      else success(isDe ? `Datei gelesen · ${filled} Feld(er) ausgefüllt` : `File read · ${filled} field(s) filled`);
    } catch (e: any) {
      if (seq === readSeq.current) error(e.message || (isDe ? 'Datei konnte nicht gelesen werden.' : 'File could not be read.'));
    } finally {
      if (seq === readSeq.current) setPdfReading(false);
    }
  };

  const clearFile = () => {
    readSeq.current++;
    setFormFile(null);
    setPdfRead(null);
    setPdfReading(false);
  };

  const previewFile = () => {
    if (!formFile) return;
    const url = URL.createObjectURL(formFile);
    window.open(url, '_blank');
    window.setTimeout(() => URL.revokeObjectURL(url), 60000);
  };

  const submitNew = async (send: boolean) => {
    if (!formClient || !formService.trim() || !formAmount || !formDue) {
      error(isDe ? 'Bitte alle Felder ausfüllen.' : 'Please fill in all fields.');
      return;
    }
    setSaving(true);
    try {
      let body: BodyInit;
      let reqHeaders: Record<string, string>;
      if (formFile) {
        // multipart: the PDF goes with the invoice (no Content-Type header, the browser sets the boundary)
        const fd = new FormData();
        fd.append('client_id', formClient);
        fd.append('service', formService.trim());
        fd.append('amount', formAmount);
        fd.append('due_date', formDue);
        fd.append('send', send ? 'true' : 'false');
        fd.append('document', formFile, formFile.name);
        body = fd;
        reqHeaders = token ? { Authorization: `Bearer ${token}` } : {};
      } else {
        body = JSON.stringify({ client_id: formClient, service: formService.trim(), amount: formAmount, due_date: formDue, send });
        reqHeaders = headers;
      }
      const res = await fetch(`${API_BASE}/admin/invoices`, {
        method: 'POST',
        headers: reqHeaders,
        body,
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Create failed');
      success(
        send
          ? `${data.invoice?.invoice_number || ''} ${isDe ? 'an Mandant gesendet' : 'sent to client'}`
          : `${data.invoice?.invoice_number || ''} ${isDe ? 'als Entwurf gespeichert' : 'saved as draft'}`
      );
      setFormService('');
      setFormAmount('');
      setFormDue('');
      clearFile();
      if (fileInput.current) fileInput.current.value = '';
      await load();
    } catch (e: any) {
      error(e.message || 'Create failed');
    } finally {
      setSaving(false);
    }
  };

  // ── filtering ──
  const searched = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return invoices;
    return invoices.filter(
      (i) =>
        String(i.client_name || '').toLowerCase().includes(q) ||
        String(i.client_number || '').toLowerCase().includes(q) ||
        String(i.invoice_number || '').toLowerCase().includes(q)
    );
  }, [invoices, search]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { ALL: searched.length };
    for (const s of Object.keys(STATUS_LABEL)) c[s] = 0;
    for (let st = 1; st <= 5; st++) c[`D${st}`] = 0;
    for (const i of searched) {
      c[i.admin_status] = (c[i.admin_status] || 0) + 1;
      if (i.admin_status === 'DUNNING') c[`D${i.dunning_stage}`] = (c[`D${i.dunning_stage}`] || 0) + 1;
    }
    return c;
  }, [searched]);

  const visible = useMemo(() => {
    return searched.filter((i) => {
      if (tab === 'ALL') return true;
      if (i.admin_status !== tab) return false;
      if (tab === 'DUNNING' && dunningSub !== 'ALL') return i.dunning_stage === dunningSub;
      return true;
    });
  }, [searched, tab, dunningSub]);

  const groups = useMemo(() => {
    const map = new Map<string, { client_id: string; name: string; number: string; all: AdminInvoice[]; shown: AdminInvoice[] }>();
    for (const i of searched) {
      if (!map.has(i.client_id)) {
        map.set(i.client_id, { client_id: i.client_id, name: i.client_name || i.client_id, number: i.client_number || '', all: [], shown: [] });
      }
      map.get(i.client_id)!.all.push(i);
    }
    for (const i of visible) map.get(i.client_id)?.shown.push(i);
    const arr = Array.from(map.values())
      .filter((g) => g.shown.length > 0)
      .map((g) => {
        const openAmount = g.all.filter((i) => isOpenStatus(i.admin_status)).reduce((s, i) => s + Number(i.remaining_amount ?? i.amount), 0);
        const worst = g.all.reduce<AdminInvoice | null>((w, i) => (!w || severity(i) > severity(w) ? i : w), null);
        const overdueCount = g.all.filter((i) => i.admin_status === 'OVERDUE' || i.admin_status === 'DUNNING').length;
        const maxDays = Math.max(0, ...g.all.map((i) => i.days_overdue));
        g.shown.sort((a, b) => severity(b) - severity(a) || a.due_date.localeCompare(b.due_date));
        return { ...g, openAmount, worst, overdueCount, maxDays };
      });
    arr.sort(
      (a, b) =>
        (b.worst ? severity(b.worst) : 0) - (a.worst ? severity(a.worst) : 0) ||
        b.maxDays - a.maxDays ||
        b.openAmount - a.openAmount ||
        a.number.localeCompare(b.number)
    );
    return arr;
  }, [searched, visible]);

  const money = (n: number) =>
    new Intl.NumberFormat(isDe ? 'de-DE' : 'en-GB', { style: 'currency', currency: 'EUR' }).format(n || 0);

  const statusText = (i: AdminInvoice) => {
    if (i.admin_status === 'DUNNING') return STAGE_LABEL[i.dunning_stage]?.[isDe ? 'de' : 'en'] || STATUS_LABEL.DUNNING[isDe ? 'de' : 'en'];
    return STATUS_LABEL[i.admin_status][isDe ? 'de' : 'en'];
  };

  /** What the client sees in the app */
  const appText = (i: AdminInvoice): string => {
    const t = (en: string, de: string) => (isDe ? de : en);
    switch (i.admin_status) {
      case 'DRAFT':
        return t('not visible', 'nicht sichtbar');
      case 'OPEN':
        return t('Open', 'Offen');
      case 'OVERDUE':
        return t('Overdue', 'Überfällig');
      case 'DUNNING':
        if (i.dunning_stage === 1) return t('Overdue (reminder)', 'Überfällig (Erinnerung)');
        if (i.dunning_stage >= 4) return t('Dunning 3', 'Mahnung 3');
        return i.dunning_stage === 2 ? t('Dunning 1', 'Mahnung 1') : t('Dunning 2', 'Mahnung 2');
      default:
        return STATUS_LABEL[i.admin_status][isDe ? 'de' : 'en'];
    }
  };

  const tabs: TabKey[] = ['ALL', 'DRAFT', 'OPEN', 'OVERDUE', 'DUNNING', 'PAID', 'CREDITED', 'CANCELLED', 'OFFSET'];

  const pill = (active: boolean): React.CSSProperties => ({
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.4rem',
    padding: '0.4rem 0.75rem',
    borderRadius: '999px',
    border: `1px solid ${active ? '#0f172a' : '#e2e8f0'}`,
    background: active ? '#0f172a' : '#ffffff',
    color: active ? '#ffffff' : '#334155',
    fontSize: '0.8rem',
    fontWeight: 700,
    cursor: 'pointer',
  });

  const bubble = (n: number, active: boolean): React.CSSProperties => ({
    minWidth: 20,
    padding: '0 6px',
    borderRadius: 999,
    background: active ? 'rgba(255,255,255,0.2)' : n > 0 ? '#f1f5f9' : 'transparent',
    color: active ? '#fff' : '#475569',
    fontSize: '0.7rem',
    textAlign: 'center',
  });

  const smallBtn = (variant: 'default' | 'amber' | 'green' | 'dark' = 'default'): React.CSSProperties => {
    const v = {
      default: { bg: '#ffffff', fg: '#0f172a', bd: '#cbd5e1' },
      amber: { bg: '#f59e0b', fg: '#ffffff', bd: '#f59e0b' },
      green: { bg: '#16a34a', fg: '#ffffff', bd: '#16a34a' },
      dark: { bg: '#0f172a', fg: '#ffffff', bd: '#0f172a' },
    }[variant];
    return {
      display: 'inline-flex',
      alignItems: 'center',
      gap: '0.3rem',
      padding: '0.3rem 0.6rem',
      borderRadius: '0.45rem',
      border: `1px solid ${v.bd}`,
      background: v.bg,
      color: v.fg,
      fontSize: '0.75rem',
      fontWeight: 700,
      cursor: 'pointer',
      whiteSpace: 'nowrap',
    };
  };

  const inputStyle: React.CSSProperties = {
    width: '100%',
    padding: '0.55rem 0.7rem',
    borderRadius: '0.55rem',
    border: '1px solid #cbd5e1',
    fontSize: '0.85rem',
    background: '#ffffff',
    color: '#0f172a',
    boxSizing: 'border-box',
  };

  return (
    <div style={{ display: 'flex', gap: '1.25rem', alignItems: 'flex-start', flexWrap: 'wrap' }}>
      {/* LEFT: list */}
      <div style={{ flex: '1 1 640px', minWidth: 0, background: '#ffffff', borderRadius: '1rem', padding: '1.25rem', border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
          <div>
            <h2 style={{ fontSize: '1.125rem', fontWeight: 700, margin: 0, color: '#0f172a' }}>{isDe ? 'Rechnungen' : 'Invoices'}</h2>
            <div style={{ fontSize: '0.8rem', color: '#64748b' }}>
              {isDe
                ? `Nach Mandant gruppiert · kritischste zuerst · Mandant rot ab ${flagCount} überfälligen Rechnungen`
                : `Grouped by client · most critical first · client flagged red from ${flagCount} overdue invoices`}
            </div>
          </div>
          <div style={{ position: 'relative', minWidth: 240 }}>
            <Search size={15} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={isDe ? 'Mandant oder KdNr suchen…' : 'Search client name or number…'}
              style={{ ...inputStyle, paddingLeft: 30 }}
            />
          </div>
        </div>

        {/* Status tabs */}
        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
          {tabs.map((t) => {
            const active = tab === t;
            const n = counts[t] || 0;
            return (
              <button
                key={t}
                type="button"
                style={pill(active)}
                onClick={() => {
                  setTab(t);
                  setDunningSub('ALL');
                }}
              >
                <span>{t === 'ALL' ? (isDe ? 'Alle' : 'All') : STATUS_LABEL[t][isDe ? 'de' : 'en']}</span>
                <span style={bubble(n, active)}>{n}</span>
              </button>
            );
          })}
        </div>

        {/* Dunning sub-row */}
        {tab === 'DUNNING' && (
          <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', paddingLeft: '0.5rem', borderLeft: '3px solid #fecaca' }}>
            {(['ALL', 1, 2, 3, 4, 5] as DunningSub[]).map((s) => {
              const active = dunningSub === s;
              const n = s === 'ALL' ? counts.DUNNING || 0 : counts[`D${s}`] || 0;
              return (
                <button key={String(s)} type="button" style={{ ...pill(active), padding: '0.3rem 0.65rem', fontSize: '0.75rem' }} onClick={() => setDunningSub(s)}>
                  <span>{s === 'ALL' ? (isDe ? 'Alle' : 'All') : STAGE_LABEL[s][isDe ? 'de' : 'en']}</span>
                  <span style={bubble(n, active)}>{n}</span>
                </button>
              );
            })}
          </div>
        )}

        {loading && invoices.length === 0 && <div style={{ color: '#64748b', fontSize: '0.85rem' }}>{isDe ? 'Lädt…' : 'Loading…'}</div>}
        {!loading && groups.length === 0 && (
          <div style={{ padding: '2rem', textAlign: 'center', color: '#94a3b8', fontSize: '0.85rem', border: '1px dashed #e2e8f0', borderRadius: '0.75rem' }}>
            {invoices.length === 0
              ? isDe ? 'Noch keine Rechnungen. Rechts eine neue Rechnung anlegen.' : 'No invoices yet. Create a new invoice on the right.'
              : isDe ? 'Keine Rechnungen in dieser Ansicht.' : 'No invoices in this view.'}
          </div>
        )}

        {/* Client groups */}
        {(() => {
          const notices = invoices.filter((i) => i.payment_notice);
          if (notices.length === 0) return null;
          return (
            <div style={{ border: '1px solid #fcd34d', background: '#fffbeb', borderRadius: '0.75rem', padding: '0.6rem 0.9rem', fontSize: '0.8rem', color: '#92400e', fontWeight: 700 }}>
              {isDe
                ? `${notices.length} Zahlungsmeldung(en) von Mandanten – bitte Bankeingang prüfen und buchen.`
                : `${notices.length} payment notice(s) from clients – check the bank and record them.`}
            </div>
          );
        })()}
        {groups.map((g) => {
          const isCollapsed = !!collapsed[g.client_id];
          const flagged = g.overdueCount >= flagCount;
          const worstColor = g.worst ? STATUS_COLOR[g.worst.admin_status] : STATUS_COLOR.OPEN;
          return (
            <div key={g.client_id} style={{ border: `1px solid ${flagged ? '#fca5a5' : '#e2e8f0'}`, borderRadius: '0.85rem', overflow: 'visible', background: flagged ? '#fffafa' : '#ffffff' }}>
              <div style={{ display: 'flex', alignItems: 'center' }}>
              <button
                type="button"
                onClick={() => setCollapsed((p) => ({ ...p, [g.client_id]: !isCollapsed }))}
                style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: '0.75rem', padding: '0.75rem 1rem', background: 'transparent', border: 'none', cursor: 'pointer', textAlign: 'left', flexWrap: 'wrap' }}
              >
                {isCollapsed ? <ChevronRight size={16} color="#64748b" /> : <ChevronDown size={16} color="#64748b" />}
                {flagged && <span title={isDe ? 'Mandant markiert' : 'Client flagged'} style={{ width: 9, height: 9, borderRadius: 999, background: '#dc2626', display: 'inline-block' }} />}
                <span style={{ fontWeight: 800, color: '#0f172a', fontSize: '0.9rem' }}>{g.name}</span>
                {g.number && <span style={{ color: '#64748b', fontSize: '0.78rem' }}>KdNr {g.number}</span>}
                <span style={{ marginLeft: 'auto', display: 'flex', gap: '0.6rem', alignItems: 'center', fontSize: '0.78rem', color: '#475569', flexWrap: 'wrap' }}>
                  <span>
                    {g.all.length} {isDe ? 'Rechnungen' : 'invoices'}
                  </span>
                  <span style={{ fontWeight: 700, color: g.openAmount > 0 ? '#0f172a' : '#94a3b8' }}>
                    {isDe ? 'Offen' : 'Open'} {money(g.openAmount)}
                  </span>
                  {g.worst && (
                    <span style={{ padding: '1px 8px', borderRadius: 6, background: worstColor.bg, color: worstColor.fg, border: `1px solid ${worstColor.border}`, fontWeight: 800 }}>
                      {statusText(g.worst)}
                      {g.worst.days_overdue > 0 ? ` · ${g.worst.days_overdue} ${isDe ? 'T.' : 'd'}` : ''}
                    </span>
                  )}
                </span>
              </button>
              <button
                type="button"
                title={isDe ? 'Kontoauszug: alle Rechnungen und Zahlungen' : 'Account ledger: all invoices and payments'}
                onClick={() => setLedgerFor({ id: g.client_id, name: g.name, number: g.number || undefined })}
                style={{ ...smallBtn(), marginRight: '1rem', flexShrink: 0 }}
              >
                <BookOpen size={12} /> Ledger
              </button>
              </div>

              {!isCollapsed && (
                <div style={{ borderTop: '1px solid #f1f5f9' }}>
                  {g.shown.map((i) => {
                    const col = STATUS_COLOR[i.admin_status];
                    const busy = busyId === i.id;
                    const closed = ['PAID', 'CREDITED', 'CANCELLED', 'OFFSET'].includes(i.admin_status);
                    const paid = Number(i.paid_amount || 0);
                    const rest = Number(i.remaining_amount ?? i.amount);
                    const pays = i.payments || [];
                    const canPay = !closed && i.admin_status !== 'DRAFT';
                    const payOpen = payOpenId === i.id;
                    return (
                      <React.Fragment key={i.id}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', padding: '0.6rem 1rem', borderTop: '1px solid #f8fafc', flexWrap: 'wrap', opacity: busy ? 0.6 : 1 }}>
                        <FileText size={15} color="#94a3b8" />
                        <div style={{ minWidth: 150, flex: '1 1 180px' }}>
                          <div style={{ fontWeight: 700, color: '#0f172a', fontSize: '0.82rem' }}>
                            {i.invoice_number} · {i.title}
                          </div>
                          <div style={{ fontSize: '0.72rem', color: '#64748b' }}>
                            {isDe ? 'Fällig' : 'Due'} {formatDate(i.due_date)}
                            {i.days_overdue > 0 ? ` · ${i.days_overdue} ${isDe ? 'Tage überfällig' : 'days overdue'}` : ''}
                            {' · '}
                            <span style={{ color: '#94a3b8' }}>
                              {isDe ? 'In der App:' : 'In the app:'} {appText(i)}
                            </span>
                          </div>
                        </div>
                        <div style={{ minWidth: 110, textAlign: 'right' }}>
                          <div style={{ fontWeight: 800, color: '#0f172a', fontSize: '0.85rem' }}>{money(i.amount)}</div>
                          {paid > 0 && (
                            <>
                              <div style={{ fontSize: '0.68rem', fontWeight: 700, color: '#16a34a' }}>
                                {isDe ? 'Bezahlt' : 'Paid'} {money(paid)}
                              </div>
                              {rest > 0 && (
                                <div style={{ fontSize: '0.68rem', fontWeight: 700, color: '#dc2626' }}>
                                  {isDe ? 'Offen' : 'Open'} {money(rest)}
                                </div>
                              )}
                              <div style={{ height: 4, background: '#fee2e2', borderRadius: 4, marginTop: 2, overflow: 'hidden' }}>
                                <div style={{ height: '100%', width: `${Math.min(100, (paid / Math.max(i.amount, 0.01)) * 100)}%`, background: '#16a34a' }} />
                              </div>
                            </>
                          )}
                        </div>
                        <span style={{ padding: '2px 8px', borderRadius: 6, background: col.bg, color: col.fg, border: `1px solid ${col.border}`, fontSize: '0.72rem', fontWeight: 800, minWidth: 80, textAlign: 'center' }}>
                          {statusText(i)}
                        </span>
                        <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center', position: 'relative', flexWrap: 'wrap' }}>
                          {i.has_attachment && (
                            <button
                              type="button"
                              style={smallBtn()}
                              title={i.attachment_name || 'PDF'}
                              onClick={() =>
                                openAuthenticatedFileInNewTab(`${API_BASE}/fintax-invoices/${encodeURIComponent(i.id)}/pdf`).catch((e: any) =>
                                  error(e?.message || 'Could not open PDF')
                                )
                              }
                            >
                              <Paperclip size={12} /> PDF
                            </button>
                          )}
                          {i.admin_status === 'DRAFT' && (
                            <button type="button" disabled={busy} style={smallBtn('dark')} onClick={() => act(i, 'send')}>
                              <Send size={12} /> {isDe ? 'Senden' : 'Send'}
                            </button>
                          )}
                          {i.next_stage && (
                            <button
                              type="button"
                              disabled={busy}
                              style={smallBtn(i.next_stage_due ? 'amber' : 'default')}
                              title={
                                isDe
                                  ? `Vorgeschlagen ab Tag ${i.next_stage_day} nach Fälligkeit`
                                  : `Suggested from day ${i.next_stage_day} after due date`
                              }
                              onClick={() => act(i, 'next')}
                            >
                              → {STAGE_LABEL[i.next_stage][isDe ? 'de' : 'en']}
                            </button>
                          )}
                          {(canPay || pays.length > 0) && (
                            <button
                              type="button"
                              disabled={busy}
                              style={smallBtn(payOpen ? 'dark' : 'default')}
                              title={isDe ? 'Teilzahlung erfassen / Zahlungen ansehen' : 'Record a part payment / see payments'}
                              onClick={() => openPayments(i)}
                            >
                              <Wallet size={12} /> {isDe ? 'Zahlung' : 'Payment'}
                              {pays.length > 0 ? ` (${pays.length})` : ''}
                            </button>
                          )}
                          {!closed && i.admin_status !== 'DRAFT' && (
                            <button type="button" disabled={busy} style={smallBtn('green')} onClick={() => act(i, 'PAID')}>
                              {isDe ? 'Bezahlt' : 'Paid'}
                            </button>
                          )}
                          {closed && (
                            <button type="button" disabled={busy} style={smallBtn()} onClick={() => act(i, 'REOPEN')}>
                              <RotateCcw size={12} /> {isDe ? 'Wieder öffnen' : 'Reopen'}
                            </button>
                          )}
                          {!closed && (
                            <>
                              <button type="button" disabled={busy} style={smallBtn()} onClick={() => setMoreOpenId(moreOpenId === i.id ? null : i.id)}>
                                {isDe ? 'Mehr …' : 'More …'}
                              </button>
                              {moreOpenId === i.id && (
                                <div style={{ position: 'absolute', right: 0, top: '110%', zIndex: 20, background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '0.6rem', boxShadow: '0 8px 24px rgba(15,23,42,0.12)', padding: '0.3rem', minWidth: 160 }}>
                                  {(['CREDITED', 'CANCELLED', 'OFFSET'] as const).map((s) => (
                                    <button
                                      key={s}
                                      type="button"
                                      onClick={() => act(i, s)}
                                      style={{ display: 'block', width: '100%', textAlign: 'left', padding: '0.45rem 0.6rem', border: 'none', background: 'transparent', cursor: 'pointer', fontSize: '0.8rem', color: '#0f172a', borderRadius: '0.4rem' }}
                                    >
                                      {STATUS_LABEL[s][isDe ? 'de' : 'en']}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                      {i.payment_notice && (
                        <div style={{ margin: '0 1rem 0.6rem 2.4rem', padding: '0.55rem 0.75rem', background: '#fffbeb', border: '1px solid #fcd34d', borderRadius: '0.6rem', display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                          <span style={{ fontSize: '0.78rem', color: '#92400e', fontWeight: 700, flex: '1 1 220px' }}>
                            {isDe ? 'Mandant meldet Zahlung' : 'Client reports payment'}: {money(i.payment_notice.amount)} · {formatDate(i.payment_notice.paid_on)}
                            {i.payment_notice.note ? ` · ${i.payment_notice.note}` : ''}
                          </span>
                          <button type="button" disabled={busy} style={smallBtn('green')} onClick={() => handleNotice(i, i.payment_notice!, 'confirm')}>
                            {isDe ? 'Eingang buchen' : 'Record payment'}
                          </button>
                          <button type="button" disabled={busy} style={smallBtn()} onClick={() => handleNotice(i, i.payment_notice!, 'dismiss')}>
                            {isDe ? 'Nicht eingegangen' : 'Not received'}
                          </button>
                        </div>
                      )}
                      {payOpen && (
                        <div style={{ margin: '0 1rem 0.75rem 2.4rem', padding: '0.75rem', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '0.6rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                          <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', fontSize: '0.78rem', fontWeight: 700 }}>
                            <span style={{ color: '#0f172a' }}>{isDe ? 'Rechnungsbetrag' : 'Invoice amount'}: {money(i.amount)}</span>
                            <span style={{ color: '#16a34a' }}>{isDe ? 'Bezahlt' : 'Paid'}: {money(paid)}</span>
                            <span style={{ color: rest > 0 ? '#dc2626' : '#16a34a' }}>{isDe ? 'Offen' : 'Still open'}: {money(rest)}</span>
                          </div>
                          {pays.length === 0 ? (
                            <div style={{ fontSize: '0.75rem', color: '#64748b' }}>{isDe ? 'Noch keine Zahlung erfasst.' : 'No payment recorded yet.'}</div>
                          ) : (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                              {pays.map((p) => (
                                <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', fontSize: '0.78rem', background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '0.45rem', padding: '0.35rem 0.6rem' }}>
                                  <span style={{ color: '#64748b', minWidth: 80 }}>{formatDate(p.paid_on)}</span>
                                  <span style={{ fontWeight: 800, color: '#16a34a', minWidth: 90 }}>{money(p.amount)}</span>
                                  <span style={{ color: '#475569', flex: 1 }}>{p.note || ''}</span>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => deletePayment(i, p)}
                                    title={isDe ? 'Zahlung löschen' : 'Delete payment'}
                                    style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#94a3b8', padding: 2 }}
                                  >
                                    <Trash2 size={14} />
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}
                          {canPay && (
                            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'flex-end' }}>
                              <label style={{ fontSize: '0.7rem', fontWeight: 700, color: '#475569' }}>
                                {isDe ? 'Betrag (EUR)' : 'Amount (EUR)'}
                                <input value={payAmount} onChange={(e) => setPayAmount(e.target.value)} inputMode="decimal" placeholder="0,00" style={{ ...inputStyle, marginTop: 3, width: 120 }} />
                              </label>
                              <label style={{ fontSize: '0.7rem', fontWeight: 700, color: '#475569' }}>
                                {isDe ? 'Bezahlt am' : 'Paid on'}
                                <input type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} style={{ ...inputStyle, marginTop: 3, width: 150 }} />
                              </label>
                              <label style={{ fontSize: '0.7rem', fontWeight: 700, color: '#475569', flex: '1 1 160px' }}>
                                {isDe ? 'Notiz (optional)' : 'Note (optional)'}
                                <input value={payNote} onChange={(e) => setPayNote(e.target.value)} placeholder={isDe ? 'z. B. Überweisung' : 'e.g. bank transfer'} style={{ ...inputStyle, marginTop: 3 }} />
                              </label>
                              <button type="button" disabled={busy} style={{ ...smallBtn('green'), padding: '0.5rem 0.9rem' }} onClick={() => addPayment(i)}>
                                {isDe ? 'Zahlung speichern' : 'Save payment'}
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                      </React.Fragment>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* RIGHT: new invoice */}
      <div style={{ flex: '0 1 320px', minWidth: 280, background: '#ffffff', borderRadius: '1rem', padding: '1.25rem', border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: '0.8rem', position: 'sticky', top: '1rem' }}>
        <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 800, color: '#0f172a' }}>{isDe ? 'Neue Rechnung' : 'New invoice'}</h3>
        <label style={{ fontSize: '0.75rem', fontWeight: 700, color: '#475569' }}>
          {isDe ? 'Mandant' : 'Client'}
          <select value={formClient} onChange={(e) => setFormClient(e.target.value)} style={{ ...inputStyle, marginTop: 4 }}>
            <option value="">{isDe ? '— Mandant wählen —' : '— Choose client —'}</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.client_number ? `${c.client_number} · ` : ''}
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label style={{ fontSize: '0.75rem', fontWeight: 700, color: '#475569' }}>
          {isDe ? 'Leistung' : 'Service'}
          <input value={formService} onChange={(e) => setFormService(e.target.value)} placeholder={isDe ? 'z. B. Finanzbuchhaltung 11/2026' : 'e.g. Bookkeeping 11/2026'} style={{ ...inputStyle, marginTop: 4 }} />
        </label>
        <label style={{ fontSize: '0.75rem', fontWeight: 700, color: '#475569' }}>
          {isDe ? 'Betrag (EUR)' : 'Amount (EUR)'}
          <input value={formAmount} onChange={(e) => setFormAmount(e.target.value)} inputMode="decimal" placeholder="0,00" style={{ ...inputStyle, marginTop: 4 }} />
        </label>
        <label style={{ fontSize: '0.75rem', fontWeight: 700, color: '#475569' }}>
          {isDe ? 'Fällig am' : 'Due date'}
          <input type="date" value={formDue} onChange={(e) => setFormDue(e.target.value)} style={{ ...inputStyle, marginTop: 4 }} />
        </label>
        <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#475569' }}>
          {isDe ? 'Rechnung als PDF oder Bild (optional)' : 'Invoice PDF or image (optional)'}
          <input
            ref={fileInput}
            type="file"
            accept="application/pdf,.pdf,image/jpeg,image/png,.jpg,.jpeg,.png"
            style={{ display: 'none' }}
            onChange={(e) => {
              pickFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          {formFile ? (
            <div style={{ marginTop: 4, display: 'flex', alignItems: 'center', gap: 8, padding: '0.6rem 0.7rem', borderRadius: 10, border: '1px solid #bbf7d0', background: '#f0fdf4' }}>
              <FileText size={18} color="#15803d" />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#0f172a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{formFile.name}</div>
                <div style={{ fontSize: '0.7rem', fontWeight: 600, color: '#64748b' }}>{fileSize(formFile.size)}</div>
              </div>
              <button type="button" onClick={previewFile} style={{ ...smallBtn(), padding: '0.2rem 0.5rem' }}>
                {isDe ? 'Ansehen' : 'View'}
              </button>
              <button type="button" aria-label={isDe ? 'Entfernen' : 'Remove'} onClick={clearFile} style={{ border: 'none', background: 'none', cursor: 'pointer', color: '#64748b', padding: 2, display: 'flex' }}>
                <X size={16} />
              </button>
            </div>
          ) : (
            <div
              role="button"
              tabIndex={0}
              onClick={() => fileInput.current?.click()}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  fileInput.current?.click();
                }
              }}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                pickFile(e.dataTransfer.files?.[0]);
              }}
              style={{
                marginTop: 4,
                border: `2px dashed ${dragOver ? '#2563eb' : '#cbd5e1'}`,
                background: dragOver ? '#eff6ff' : '#f8fafc',
                borderRadius: 10,
                padding: '1rem 0.75rem',
                textAlign: 'center',
                cursor: 'pointer',
                transition: 'border-color .15s ease, background .15s ease',
              }}
            >
              <UploadCloud size={22} color={dragOver ? '#2563eb' : '#94a3b8'} />
              <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#0f172a', marginTop: 4 }}>
                {isDe ? 'PDF oder Bild hierher ziehen' : 'Drag & drop PDF or image here'}
              </div>
              <div style={{ fontSize: '0.7rem', fontWeight: 600, color: '#64748b' }}>{isDe ? 'PDF, JPG, PNG · klicken zum Auswählen · max. 25 MB' : 'PDF, JPG, PNG · click to choose · max 25 MB'}</div>
            </div>
          )}
        </div>
        {formFile && (pdfReading || pdfRead) && (
          <div style={{ border: '1px solid #c7d2fe', background: '#eef2ff', borderRadius: 10, padding: '0.7rem 0.8rem', fontSize: '0.75rem', color: '#1e293b' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 800, color: '#3730a3', marginBottom: 6 }}>
              {pdfReading ? <Loader2 size={15} className="spin" style={{ animation: 'spin 1s linear infinite' }} /> : <ScanText size={15} />}
              {pdfReading ? (isDe ? 'Datei wird gelesen (OCR) …' : 'Reading file (OCR) …') : isDe ? 'Aus der Datei gelesen' : 'Read from the file'}
              {!pdfReading && pdfRead?.source && (
                <span style={{ marginLeft: 'auto', fontSize: '0.65rem', fontWeight: 700, color: '#6366f1', background: '#e0e7ff', borderRadius: 999, padding: '1px 7px' }}>
                  {pdfRead.source === 'pdf_text' ? (isDe ? 'Text' : 'Text') : 'OCR'}
                </span>
              )}
            </div>
            {!pdfReading && pdfRead && (
              <>
                {(
                  [
                    [isDe ? 'Name' : 'Name', pdfRead.fields.name],
                    [isDe ? 'Absender' : 'Issuer', pdfRead.fields.issuer],
                    ['IBAN', pdfRead.fields.iban],
                    ['BIC', pdfRead.fields.bic],
                    [isDe ? 'Telefon' : 'Phone', pdfRead.fields.phone],
                    ['E-Mail', pdfRead.fields.email],
                    [
                      isDe ? 'Betrag' : 'Amount',
                      pdfRead.fields.amount != null
                        ? `${pdfRead.fields.amount.toLocaleString(isDe ? 'de-DE' : 'en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${pdfRead.fields.currency === 'EUR' ? '€' : pdfRead.fields.currency}`
                        : null,
                    ],
                    [isDe ? 'Rechnungsdatum' : 'Invoice date', pdfRead.fields.invoice_date ? fmtIsoDate(pdfRead.fields.invoice_date) : null],
                    [isDe ? 'Fällig am' : 'Due date', pdfRead.fields.due_date ? fmtIsoDate(pdfRead.fields.due_date) : null],
                    [isDe ? 'Rechnungs-Nr.' : 'Invoice no.', pdfRead.fields.invoice_number],
                    [isDe ? 'Kunden-Nr.' : 'Customer no.', pdfRead.fields.customer_number],
                  ] as [string, string | null][]
                ).map(([label, value]) => (
                  <div key={label} style={{ display: 'flex', gap: 8, padding: '2px 0', borderBottom: '1px dashed #c7d2fe' }}>
                    <span style={{ width: 92, flexShrink: 0, color: '#64748b', fontWeight: 600 }}>{label}</span>
                    <span
                      style={{ fontWeight: 700, color: value ? '#0f172a' : '#cbd5e1', wordBreak: 'break-word', cursor: value ? 'copy' : 'default' }}
                      title={value ? (isDe ? 'Klicken zum Kopieren' : 'Click to copy') : ''}
                      onClick={() => {
                        if (!value) return;
                        navigator.clipboard?.writeText(value).then(
                          () => success(isDe ? `${label} kopiert` : `${label} copied`),
                          () => undefined
                        );
                      }}
                    >
                      {value || (isDe ? 'nicht gefunden' : 'not found')}
                    </span>
                    {label === 'IBAN' && value && pdfRead.fields.iban_valid === false && (
                      <span style={{ marginLeft: 'auto', flexShrink: 0, color: '#b45309', fontWeight: 700 }} title={isDe ? 'Die Prüfziffer dieser IBAN stimmt nicht.' : 'The check digits of this IBAN are wrong.'}>
                        ⚠ {isDe ? 'Prüfziffer falsch' : 'invalid check digits'}
                      </span>
                    )}
                  </div>
                ))}
                <div style={{ marginTop: 6, color: pdfRead.matchedClient ? '#15803d' : '#b45309', fontWeight: 700 }}>
                  {pdfRead.matchedClient
                    ? `${isDe ? 'Mandant erkannt' : 'Client matched'}: ${clients.find((c) => c.id === pdfRead.matchedClient)?.name || ''}`
                    : isDe
                      ? 'Mandant nicht erkannt – bitte oben wählen.'
                      : 'Client not matched – please choose above.'}
                </div>
                <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                  <button type="button" onClick={() => formFile && readPdf(formFile, true)} style={{ ...smallBtn(), padding: '0.25rem 0.55rem' }}>
                    {isDe ? 'Alle Werte übernehmen' : 'Apply all values'}
                  </button>
                </div>
                <div style={{ marginTop: 6, color: '#64748b', fontSize: '0.68rem' }}>
                  {isDe ? 'Bitte Werte vor dem Senden prüfen.' : 'Please check the values before sending.'}
                </div>
              </>
            )}
          </div>
        )}
        <button type="button" disabled={saving} onClick={() => submitNew(true)} style={{ ...smallBtn('dark'), justifyContent: 'center', padding: '0.6rem', fontSize: '0.85rem' }}>
          <Send size={14} /> {isDe ? 'An Mandant senden' : 'Send to client'}
        </button>
        <button type="button" disabled={saving} onClick={() => submitNew(false)} style={{ ...smallBtn(), justifyContent: 'center', padding: '0.6rem', fontSize: '0.85rem' }}>
          {isDe ? 'Als Entwurf speichern' : 'Save as draft'}
        </button>
        <div style={{ fontSize: '0.72rem', color: '#94a3b8', lineHeight: 1.4 }}>
          {isDe
            ? `Mit PDF sieht der Mandant genau diese Datei als Rechnung (ein Bild wird als PDF-Seite gespeichert). Entwürfe sind für den Mandanten nicht sichtbar. Mahnstufen werden ab Tag ${stageDays.join(' / ')} nach Fälligkeit vorgeschlagen (Button wird gelb).`
            : `With a PDF, the client gets exactly this file as the invoice (an image is saved as a PDF page). Drafts are not visible to the client. Dunning stages are suggested from day ${stageDays.join(' / ')} after the due date (button turns amber).`}
        </div>
      </div>
      {ledgerFor && (
        <AdminClientLedgerModal
          clientId={ledgerFor.id}
          clientName={ledgerFor.name}
          clientNumber={ledgerFor.number}
          isDe={isDe}
          onClose={() => setLedgerFor(null)}
          onChanged={() => load()}
        />
      )}
    </div>
  );
};

export default AdminInvoicesPanel;
