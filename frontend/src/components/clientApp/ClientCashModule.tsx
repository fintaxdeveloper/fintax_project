import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Receipt,
  Eye,
  Plus,
  Send,
  Sparkles,
  Trash,
  TriangleAlert,
  Upload,
  Wallet,
  X,
} from 'lucide-react';
import { useSnackbar } from '../../context/SnackbarContext';
import { openAuthenticatedFileInNewTab } from '../../utils/authFile';
import { API_BASE, C, MONTHS_DE, MONTHS_EN, UI, apiDelete, apiGet, apiPost, apiUpload, fmtDmy, fmtEur } from './clientApi';
import { IconTile } from './clientUi';

/**
 * Cash book ("Kasse") – same flow as the app (fintex_app cash_screen / add_cash_entry_screen):
 * upload a receipt or a cash-book page (image or PDF) -> OCR/AI reads the lines -> rows to check
 * and correct -> save. "Enter manually" adds an empty row. Entries of the month, balance, and
 * "Submit month to FinTax".
 * Endpoints: GET /cash-entries, /cash-entries/summary, /cash-categories, POST /cash-entries,
 * /cash-entries/scan-receipt, /cash-entries/submit-month, DELETE /cash-entries/:id.
 */

type Category = { key: string; is_income: boolean; label_en: string; label_de: string; needs_review?: boolean };
type Entry = {
  id: string;
  title: string;
  category?: string | null;
  description?: string | null;
  amount: number;
  is_income: boolean;
  entry_date: string;
  receipt_document_id?: string | null;
  receipt_filename?: string | null;
  needs_review?: boolean;
  review_question?: { question?: string } | null;
  exported_at?: string | null;
};
type Summary = { openingBalance: number; totalIncome: number; totalExpense: number; closingBalance: number; hasNegativeCash: boolean; negativeDates: string[]; entriesCount: number };
type Row = {
  uid: string;
  date: string; // YYYY-MM-DD
  isIncome: boolean;
  category: string;
  amount: string;
  text: string;
  receiptDocumentId?: string | null;
  receiptFilename?: string | null;
  fromOcr?: boolean;
  byAi?: boolean;
  paidByCard?: boolean;
  page?: number;
  checkDate?: boolean;
  checkAmount?: boolean;
  error?: string;
};

const pad = (n: number) => String(n).padStart(2, '0');
const isoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
let uidSeq = 0;
const newUid = () => `r${Date.now()}_${uidSeq++}`;

function parseAmount(raw: string): number {
  let t = String(raw || '').trim().replace('€', '').replace(/\s/g, '');
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  const n = Number(t);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

const cell: CSSProperties = { ...UI.input, padding: '8px 10px', fontSize: 13.5 };

/** Compact key figure: icon left, small caps label, big value (Receipts page look) */
function StatBox({ icon, from, to, label, value, sub, valueColor }: { icon: ReactNode; from: string; to: string; label: string; value: string; sub?: string; valueColor?: string }) {
  const [hover, setHover] = useState(false);
  return (
    <div
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 14,
        padding: '16px 18px',
        borderRadius: 16,
        border: `1px solid ${hover ? `${from}55` : C.border}`,
        background: `radial-gradient(140% 140% at 100% 0%, ${from}10 0%, #ffffff 60%)`,
        boxShadow: hover ? `0 10px 22px -14px ${from}88` : '0 1px 2px rgba(15,23,42,0.04)',
        transition: 'box-shadow .2s ease, border-color .2s ease',
        minWidth: 0,
      }}
    >
      <IconTile icon={icon} from={from} to={to} size={42} hover={hover} />
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 11.5, fontWeight: 800, letterSpacing: 0.7, textTransform: 'uppercase', color: '#64748b', whiteSpace: 'nowrap' }}>{label}</div>
        <div style={{ fontSize: 21, fontWeight: 900, color: valueColor || C.text, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{value}</div>
        {sub && <div style={{ fontSize: 12.5, color: C.text2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{sub}</div>}
      </div>
    </div>
  );
}

export function ClientCashModule({ isDe, clientId }: { isDe: boolean; clientId: string }) {
  const { success, error, warning } = useSnackbar();
  const now = new Date();
  const [ym, setYm] = useState<{ y: number; m: number }>({ y: now.getFullYear(), m: now.getMonth() + 1 });
  const [entries, setEntries] = useState<Entry[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [cats, setCats] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<Row[]>([]);
  const [scanning, setScanning] = useState(false);
  const [scanInfo, setScanInfo] = useState('');
  const [aiNote, setAiNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [drag, setDrag] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const q = `client_id=${encodeURIComponent(clientId)}&month=${ym.m}&year=${ym.y}`;
  const load = useCallback(async () => {
    setLoading(true);
    const [list, sum] = await Promise.all([apiGet<Entry[]>(`/cash-entries?${q}`), apiGet<any>(`/cash-entries/summary?${q}`)]);
    const arr = Array.isArray(list) ? list : [];
    arr.sort((a, b) => String(a.entry_date).localeCompare(String(b.entry_date)));
    setEntries(arr);
    setSummary(sum && sum.success !== false ? (sum as Summary) : null);
    setLoading(false);
  }, [q]);

  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    apiGet<Category[]>('/cash-categories').then((c) => setCats(Array.isArray(c) ? c : []));
  }, []);

  const catsFor = (income: boolean) => cats.filter((c) => c.is_income === income);
  const catLabel = (key?: string | null) => {
    const c = cats.find((x) => x.key === key);
    return c ? (isDe ? c.label_de : c.label_en) : key || '';
  };
  const firstCat = (income: boolean) => catsFor(income)[0]?.key || '';
  const monthName = `${(isDe ? MONTHS_DE : MONTHS_EN)[ym.m - 1]} ${ym.y}`;
  const defaultDate = () => {
    const t = new Date();
    return t.getFullYear() === ym.y && t.getMonth() + 1 === ym.m ? isoDay(t) : `${ym.y}-${pad(ym.m)}-01`;
  };

  const shiftMonth = (delta: number) => {
    const d = new Date(ym.y, ym.m - 1 + delta, 1);
    setYm({ y: d.getFullYear(), m: d.getMonth() + 1 });
  };

  const addManualRow = () =>
    setRows((r) => [...r, { uid: newUid(), date: defaultDate(), isIncome: false, category: firstCat(false), amount: '', text: '' }]);

  const updateRow = (uid: string, patch: Partial<Row>) => setRows((r) => r.map((x) => (x.uid === uid ? { ...x, ...patch, error: undefined } : x)));

  const scan = async (file: File | null) => {
    if (fileRef.current) fileRef.current.value = '';
    if (!file) return;
    if (!/\.(pdf|jpe?g|png|webp|heic)$/i.test(file.name)) {
      error(isDe ? 'Nur PDF oder Bild (JPG, PNG, WEBP, HEIC)' : 'Only PDF or image (JPG, PNG, WEBP, HEIC)');
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      error(isDe ? 'Datei zu groß (max. 20 MB)' : 'File too large (max 20 MB)');
      return;
    }
    setScanning(true);
    const form = new FormData();
    form.append('client_id', clientId);
    form.append('month', String(ym.m));
    form.append('year', String(ym.y));
    form.append('file', file);
    form.append('async', '1');
    setScanInfo('');
    setAiNote('');
    let res = await apiUpload<any>('/cash-entries/scan-receipt', form);
    // Long PDFs run as a job on the server: poll until OCR + AI are done
    if (res.ok && res.data?.job_id) {
      const jobId = String(res.data.job_id);
      const until = Date.now() + 60 * 60 * 1000;
      let final: any = null;
      while (Date.now() < until) {
        await new Promise((ok) => setTimeout(ok, 3000));
        const st = await apiGet<any>(`/cash-entries/scan-job/${encodeURIComponent(jobId)}`);
        if (!st) continue;
        if (st.status === 'running') {
          setScanInfo(
            st.stage === 'ai' && st.total > 0
              ? isDe
                ? `KI (Ollama) liest unsichere Seiten: ${st.done} von ${st.total}`
                : `AI (Ollama) reading unsure pages: ${st.done} of ${st.total}`
              : isDe
              ? `OCR liest alle Seiten … ${st.seconds || 0} s`
              : `OCR reading all pages … ${st.seconds || 0} s`
          );
          continue;
        }
        final = st;
        break;
      }
      res = { ok: Boolean(final), data: final || { success: false, error: isDe ? 'Zeitüberschreitung beim Lesen' : 'Reading timed out' } } as any;
    }
    setScanning(false);
    setScanInfo('');
    if (res.ok && res.data?.success && res.data.pages) {
      const d = res.data;
      setAiNote(
        d.ai_available === false
          ? isDe
            ? `${d.pages} Seiten per OCR gelesen. KI (Ollama) ist nicht erreichbar – rot markierte Werte bitte prüfen.`
            : `${d.pages} pages read by OCR. AI (Ollama) is not reachable – please check the values marked red.`
          : isDe
          ? `${d.pages} Seiten gelesen, davon ${d.ai_pages} von der KI (Ollama) nachgelesen und nachgerechnet.`
          : `${d.pages} pages read, ${d.ai_pages} of them re-read and re-calculated by AI (Ollama).`
      );
    }
    if (!res.ok || !res.data?.success) {
      error(res.data?.error || (isDe ? 'Lesen fehlgeschlagen' : 'Reading failed'));
      return;
    }
    const docId = res.data.documentId ? String(res.data.documentId) : null;
    const fname = String(res.data.filename || file.name);
    const raw: any[] = Array.isArray(res.data.rows) ? res.data.rows : [];
    if (raw.length === 0) {
      // receipt saved, amount not recognised: one empty row with the receipt attached
      setRows((r) => [...r, { uid: newUid(), date: defaultDate(), isIncome: false, category: firstCat(false), amount: '', text: '', receiptDocumentId: docId, receiptFilename: fname, fromOcr: true }]);
      warning(isDe ? 'Beleg gespeichert, Betrag nicht klar erkannt – bitte eintragen.' : 'Receipt saved, but the amount was not clear – please fill it in.');
      return;
    }
    const added: Row[] = raw.map((it) => {
      const inc = it.is_income === true;
      const allowed = catsFor(inc);
      const cat = allowed.some((c) => c.key === it.category) ? String(it.category) : allowed[0]?.key || '';
      const d = String(it.date || '').slice(0, 10);
      const amt = Number(it.amount) || 0;
      return {
        uid: newUid(),
        date: /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : defaultDate(),
        isIncome: inc,
        category: cat,
        amount: amt > 0 ? (isDe ? amt.toFixed(2).replace('.', ',') : amt.toFixed(2)) : '',
        text: String(it.description || ''),
        receiptDocumentId: docId,
        receiptFilename: fname,
        fromOcr: true,
        paidByCard: it.paid_by === 'karte' || it.paid_by === 'überweisung',
        checkAmount: it.check_amount === true,
        byAi: it.read_by ? it.read_by === 'ai' : res.data.read_by === 'ai',
        page: Number(it.page) || undefined,
        checkDate: it.check_date === true,
      };
    });
    setRows((r) => [...r.filter((x) => x.amount.trim() || x.text.trim() || x.receiptDocumentId), ...added]);
    success(isDe ? `${added.length} Zeile(n) gelesen – bitte prüfen und speichern` : `${added.length} row(s) read – please check and save`);
  };

  const saveAll = async () => {
    const toSave = rows.filter((r) => parseAmount(r.amount) > 0);
    if (toSave.length === 0) {
      warning(isDe ? 'Bitte mindestens einen Betrag eintragen' : 'Please enter at least one amount');
      return;
    }
    setSaving(true);
    const left: Row[] = [];
    let saved = 0;
    const savedMonths = new Set<string>();
    for (const r of rows) {
      const amt = parseAmount(r.amount);
      if (amt <= 0) {
        if (r.text.trim() || r.receiptDocumentId) left.push({ ...r, error: isDe ? 'Betrag fehlt' : 'Amount missing' });
        continue;
      }
      // Each entry is booked in the month of its own date (a February receipt goes to February)
      const dm = /^(\d{4})-(\d{2})-\d{2}$/.exec(r.date || '');
      if (!dm) {
        left.push({ ...r, error: isDe ? 'Datum fehlt' : 'Date missing' });
        continue;
      }
      const ey = Number(dm[1]);
      const em = Number(dm[2]);
      const title = r.text.trim() || catLabel(r.category) || (r.isIncome ? (isDe ? 'Einnahme' : 'Income') : isDe ? 'Ausgabe' : 'Expense');
      const res = await apiPost<any>('/cash-entries', {
        client_id: clientId,
        title,
        amount: amt,
        is_income: r.isIncome,
        category: r.category || undefined,
        description: r.text.trim() || undefined,
        is_gross: true,
        entry_date: `${r.date}T12:00:00.000Z`,
        month: em,
        year: ey,
        receipt_document_id: r.receiptDocumentId || undefined,
        receipt_filename: r.receiptFilename || undefined,
      });
      if (res.ok && res.data?.success) {
        saved += 1;
        savedMonths.add(`${ey}-${pad(em)}`);
      }
      else left.push({ ...r, error: res.data?.error || (isDe ? 'Speichern fehlgeschlagen' : 'Saving failed') });
    }
    setSaving(false);
    setRows(left);
    if (saved > 0) success(isDe ? `${saved} Eintrag/Einträge gespeichert` : `${saved} entr${saved === 1 ? 'y' : 'ies'} saved`);
    if (left.length > 0) warning(isDe ? `${left.length} Zeile(n) bitte prüfen` : `${left.length} row(s) need a check`);
    // Saved into another month only -> show that month, so the client sees the new entries
    const months = [...savedMonths];
    if (months.length >= 1 && !months.includes(`${ym.y}-${pad(ym.m)}`)) {
      const [yy, mm] = months.sort()[months.length - 1].split('-').map(Number);
      if (months.length > 1) success(isDe ? `Gespeichert in ${months.length} Monaten` : `Saved into ${months.length} months`);
      setYm({ y: yy, m: mm });
    } else load();
  };

  const remove = async (e: Entry) => {
    if (!window.confirm(isDe ? `„${e.title}" (${fmtEur(e.amount, true)}) löschen?` : `Delete "${e.title}" (${fmtEur(e.amount, false)})?`)) return;
    const res = await apiDelete<any>(`/cash-entries/${encodeURIComponent(e.id)}?client_id=${encodeURIComponent(clientId)}`);
    if (res.ok) {
      success(isDe ? 'Eintrag gelöscht' : 'Entry deleted');
      load();
    } else error(res.data?.error || (isDe ? 'Löschen fehlgeschlagen' : 'Delete failed'));
  };

  const submitMonth = async () => {
    if (rows.some((r) => parseAmount(r.amount) > 0)) {
      warning(isDe ? 'Bitte zuerst die offenen Zeilen speichern' : 'Please save the open rows first');
      return;
    }
    if (entries.length === 0) {
      warning(isDe ? 'Keine Einträge in diesem Monat' : 'No entries in this month');
      return;
    }
    if (!window.confirm(isDe ? `Kassenbuch ${monthName} an FinTax senden?` : `Send the cash book of ${monthName} to FinTax?`)) return;
    setSubmitting(true);
    const res = await apiPost<any>('/cash-entries/submit-month', { client_id: clientId, month: ym.m, year: ym.y, opening_balance: summary?.openingBalance ?? 0 });
    setSubmitting(false);
    if (res.ok && res.data?.success) {
      success(isDe ? `Kassenbuch ${monthName} an FinTax gesendet` : `Cash book ${monthName} sent to FinTax`);
      load();
    } else error(res.data?.error || (isDe ? 'Senden fehlgeschlagen' : 'Sending failed'));
  };

  const openDoc = (id: string) => openAuthenticatedFileInNewTab(`${API_BASE}/documents/${encodeURIComponent(id)}/file`).catch((e: any) => error(String(e?.message || e)));

  const pendingTotal = useMemo(() => rows.reduce((s, r) => s + (r.isIncome ? 1 : -1) * parseAmount(r.amount), 0), [rows]);
  const allExported = entries.length > 0 && entries.every((e) => e.exported_at);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <input ref={fileRef} type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,.heic,application/pdf,image/*" style={{ display: 'none' }} onChange={(e) => scan(e.target.files?.[0] || null)} />

      {/* Month */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, background: C.surface, border: `1px solid ${C.border}`, borderRadius: 12, padding: 4 }}>
          <button type="button" onClick={() => shiftMonth(-1)} aria-label="previous month" style={{ border: 'none', background: 'none', cursor: 'pointer', padding: 6, display: 'inline-flex', color: C.text }}>
            <ChevronLeft size={18} />
          </button>
          <span style={{ minWidth: 150, textAlign: 'center', fontWeight: 800, color: C.text }}>{monthName}</span>
          <button type="button" onClick={() => shiftMonth(1)} aria-label="next month" style={{ border: 'none', background: 'none', cursor: 'pointer', padding: 6, display: 'inline-flex', color: C.text }}>
            <ChevronRight size={18} />
          </button>
        </div>
        {allExported && <span style={{ background: C.greenBg, color: C.green, borderRadius: 999, padding: '4px 10px', fontSize: 12, fontWeight: 800 }}>{isDe ? 'An FinTax gesendet' : 'Sent to FinTax'}</span>}
        <div style={{ flex: 1 }} />
        <button type="button" onClick={load} style={{ ...UI.btnSmall, display: 'inline-flex', alignItems: 'center', gap: 6, padding: '9px 14px', color: C.text }}>
          <RefreshCw size={15} /> {isDe ? 'Aktualisieren' : 'Update'}
        </button>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, border: `1px solid ${C.greenBorder}`, background: C.greenBg, color: C.green, borderRadius: 12, padding: '8px 12px', fontSize: 13, fontWeight: 800 }}>
          <Sparkles size={14} /> {isDe ? 'OCR & KI aktiv' : 'OCR & AI scan active'}
        </span>
        <button type="button" disabled={submitting} onClick={submitMonth} style={{ ...UI.btnPrimary, display: 'inline-flex', alignItems: 'center', gap: 6, padding: '9px 16px', opacity: submitting ? 0.6 : 1 }}>
          <Send size={15} /> {submitting ? '…' : isDe ? 'Monat an FinTax senden' : 'Submit month to FinTax'}
        </button>
      </div>

      {/* Key figures */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
        <StatBox icon={<Wallet size={19} />} from="#64748b" to="#334155" label={isDe ? 'Anfangsbestand' : 'Opening balance'} value={summary ? fmtEur(summary.openingBalance, isDe) : '…'} sub={monthName} />
        <StatBox icon={<ArrowDownLeft size={19} />} from="#10b981" to="#047857" label={isDe ? 'Einnahmen' : 'Income'} value={summary ? fmtEur(summary.totalIncome, isDe) : '…'} valueColor={C.green} sub={`${entries.filter((e) => e.is_income).length} ${isDe ? 'Einträge' : 'entries'}`} />
        <StatBox icon={<ArrowUpRight size={19} />} from="#f43f5e" to="#be123c" label={isDe ? 'Ausgaben' : 'Expenses'} value={summary ? fmtEur(summary.totalExpense, isDe) : '…'} valueColor={C.red} sub={`${entries.filter((e) => !e.is_income).length} ${isDe ? 'Einträge' : 'entries'}`} />
        <StatBox
          icon={<Wallet size={19} />}
          from={summary && summary.closingBalance < 0 ? '#f43f5e' : '#0ea5e9'}
          to={summary && summary.closingBalance < 0 ? '#be123c' : '#0369a1'}
          label={isDe ? 'Kassenbestand' : 'Cash balance'}
          value={summary ? fmtEur(summary.closingBalance, isDe) : '…'}
          valueColor={summary && summary.closingBalance < 0 ? C.red : undefined}
          sub={isDe ? 'Ende des Monats' : 'end of month'}
        />
        <StatBox icon={<Receipt size={19} />} from="#8b5cf6" to="#6d28d9" label={isDe ? 'Belege' : 'Receipts'} value={String(entries.filter((e) => e.receipt_document_id).length)} sub={`${entries.length} ${isDe ? 'Einträge gesamt' : 'entries in total'}`} />
      </div>

      {summary?.hasNegativeCash && (
        <div style={{ ...UI.card, padding: 12, background: C.redBg, border: `1px solid ${C.redBorder}`, color: C.red, fontSize: 13.5, fontWeight: 700, display: 'flex', gap: 8, alignItems: 'center' }}>
          <TriangleAlert size={17} />
          {isDe
            ? `Kassenbestand wird negativ (${summary.negativeDates.map((d) => fmtDmy(d)).join(', ')}). Eine Kasse kann nicht unter 0 € fallen – bitte Einträge prüfen.`
            : `Cash balance goes negative (${summary.negativeDates.map((d) => fmtDmy(d)).join(', ')}). A till cannot drop below €0 – please check the entries.`}
        </div>
      )}

      {/* Upload */}
      <div style={{ ...UI.card, padding: 16 }}>
        <div
          role="button"
          tabIndex={0}
          onClick={() => !scanning && fileRef.current?.click()}
          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && !scanning && fileRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            if (!scanning) scan(e.dataTransfer.files?.[0] || null);
          }}
          style={{
            border: `2px dashed ${drag ? C.primary : '#93c5fd'}`,
            background: drag ? '#ecfeff' : '#f8fbff',
            borderRadius: 16,
            padding: '28px 16px',
            textAlign: 'center',
            cursor: scanning ? 'wait' : 'pointer',
            transition: 'background .15s ease, border-color .15s ease',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'center' }}>
            <IconTile icon={scanning ? <Sparkles size={24} /> : <Upload size={24} />} from="#3b82f6" to="#1d4ed8" size={58} hover={drag || scanning} />
          </div>
          <div style={{ fontWeight: 900, fontSize: 17, color: C.text, marginTop: 12 }}>
            {scanning ? scanInfo || (isDe ? 'Belege werden gelesen … (PDF mit vielen Seiten: einige Minuten)' : 'Reading the receipts … (PDF with many pages: a few minutes)') : isDe ? 'Beleg oder Kassenbuchseite hochladen' : 'Upload a receipt or cash-book page'}
          </div>
          <div style={{ fontSize: 13.5, color: C.text2, marginTop: 4 }}>{isDe ? 'Bild oder PDF hierher ziehen oder klicken' : 'Drag & drop an image or PDF here, or click'}</div>
          <div style={{ fontSize: 12.5, color: C.text2, marginTop: 8, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <Sparkles size={13} color="#3b82f6" />
            {isDe ? 'OCR und KI lesen Datum, Betrag und Text und füllen die Einträge aus – Sie prüfen und speichern.' : 'OCR and AI read date, amount and text and fill in the entries – you check and save.'}
          </div>
          <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 4 }}>PDF, JPG, PNG, WEBP, HEIC · max. 20 MB</div>
        </div>
        <div style={{ textAlign: 'center', marginTop: 10 }}>
          <button type="button" onClick={addManualRow} style={{ background: 'none', border: 'none', color: C.text, fontWeight: 700, fontSize: 14, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6, padding: 6, fontFamily: 'inherit' }}>
            <Plus size={16} /> {isDe ? 'Eintrag manuell erfassen' : 'Enter manually'}
          </button>
        </div>

        {/* Rows to check */}
        {rows.length > 0 && (
          <div style={{ marginTop: 10, borderTop: `1px solid ${C.border}`, paddingTop: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
              <div style={{ fontWeight: 900, fontSize: 15, color: C.text }}>{isDe ? 'Prüfen & speichern' : 'Check & save'}</div>
              <span style={{ fontSize: 12.5, color: C.text2 }}>
                {rows.length} {isDe ? 'Zeile(n)' : 'row(s)'} · {isDe ? 'Einnahmen' : 'Income'}{' '}
                <b style={{ color: C.green }}>{fmtEur(rows.filter((x) => x.isIncome).reduce((t, x) => t + parseAmount(x.amount), 0), isDe)}</b> · {isDe ? 'Ausgaben' : 'Expenses'}{' '}
                <b style={{ color: C.red }}>{fmtEur(rows.filter((x) => !x.isIncome).reduce((t, x) => t + parseAmount(x.amount), 0), isDe)}</b>
                {rows.some((x) => x.paidByCard) && (
                  <>
                    {' '}· {isDe ? 'davon mit Karte' : 'of it by card'}{' '}
                    <b style={{ color: '#b45309' }}>{fmtEur(rows.filter((x) => x.paidByCard && !x.isIncome).reduce((t, x) => t + parseAmount(x.amount), 0), isDe)}</b>
                  </>
                )}
                {' '}· {isDe ? 'Saldo' : 'net'} <b style={{ color: pendingTotal < 0 ? C.red : C.green }}>{fmtEur(pendingTotal, isDe)}</b>
              </span>
            </div>
            {aiNote && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 700, color: '#1d4ed8', background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: 10, padding: '7px 10px', marginBottom: 8 }}>
                <Sparkles size={14} /> {aiNote}
              </div>
            )}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {rows.map((r) => (
                <div key={r.uid} style={{ border: `1px solid ${r.error ? C.redBorder : C.border}`, background: r.error ? C.redBg : r.fromOcr ? '#f5f9ff' : '#fff', borderRadius: 12, padding: 10 }}>
                  <div style={{ overflowX: 'auto' }}>
                  <div style={{ minWidth: 760, display: 'grid', gridTemplateColumns: 'minmax(120px, 140px) minmax(150px, 170px) minmax(150px, 1fr) minmax(100px, 120px) minmax(160px, 1.4fr) 34px', gap: 8, alignItems: 'center' }}>
                    <input type="date" value={r.date} onChange={(e) => updateRow(r.uid, { date: e.target.value })} style={cell} />
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', background: '#f1f5f9', borderRadius: 10, padding: 3 }}>
                      {[false, true].map((inc) => (
                        <button
                          key={String(inc)}
                          type="button"
                          onClick={() => updateRow(r.uid, { isIncome: inc, category: r.isIncome === inc ? r.category : firstCat(inc) })}
                          style={{
                            border: 'none',
                            borderRadius: 8,
                            padding: '6px 4px',
                            cursor: 'pointer',
                            fontSize: 12.5,
                            fontWeight: 800,
                            fontFamily: 'inherit',
                            background: r.isIncome === inc ? '#fff' : 'transparent',
                            color: r.isIncome === inc ? (inc ? C.green : C.red) : C.text2,
                            boxShadow: r.isIncome === inc ? '0 1px 3px rgba(15,23,42,0.12)' : 'none',
                          }}
                        >
                          {inc ? (isDe ? 'Einnahme' : 'Income') : isDe ? 'Ausgabe' : 'Expense'}
                        </button>
                      ))}
                    </div>
                    <select value={r.category} onChange={(e) => updateRow(r.uid, { category: e.target.value })} style={cell}>
                      {catsFor(r.isIncome).map((c) => (
                        <option key={c.key} value={c.key}>
                          {isDe ? c.label_de : c.label_en}
                        </option>
                      ))}
                    </select>
                    <input value={r.amount} onChange={(e) => updateRow(r.uid, { amount: e.target.value })} inputMode="decimal" placeholder="0,00 €" style={{ ...cell, fontWeight: 800, textAlign: 'right' }} />
                    <input value={r.text} onChange={(e) => updateRow(r.uid, { text: e.target.value })} placeholder={isDe ? 'Text (z. B. Lieferant)' : 'Text (e.g. supplier)'} style={cell} />
                    <button type="button" aria-label="remove row" onClick={() => setRows((x) => x.filter((y) => y.uid !== r.uid))} style={{ border: 'none', background: 'none', cursor: 'pointer', color: C.text2, display: 'inline-flex', justifyContent: 'center' }}>
                      <X size={17} />
                    </button>
                  </div>
                  </div>
                  {(r.receiptFilename || r.error || r.fromOcr) && (
                    <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 6, fontSize: 12, flexWrap: 'wrap' }}>
                      {r.fromOcr && (
                        <span style={{ color: '#1d4ed8', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <Sparkles size={12} /> {r.byAi ? (isDe ? 'per KI gelesen' : 'read by AI') : isDe ? 'per OCR gelesen' : 'read by OCR'}
                        </span>
                      )}
                      {r.page && <span style={{ color: C.text2, fontWeight: 700 }}>{isDe ? 'Seite' : 'Page'} {r.page}</span>}
                      {r.paidByCard && (
                        <span style={{ color: '#b45309', fontWeight: 700 }}>
                          {isDe ? 'Mit Karte bezahlt – läuft normalerweise über die Bank, nicht über die Kasse' : 'Paid by card – normally booked via the bank, not the cash book'}
                        </span>
                      )}
                      {r.checkAmount && <span style={{ color: C.red, fontWeight: 700 }}>{isDe ? 'Betrag bitte prüfen' : 'Please check the amount'}</span>}
                      {r.checkDate && <span style={{ color: C.red, fontWeight: 700 }}>{isDe ? 'Datum bitte prüfen' : 'Please check the date'}</span>}
                      {r.receiptFilename && (
                        <span style={{ color: C.text2, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          📎 {r.receiptFilename}
                          {r.receiptDocumentId && (
                            <button type="button" onClick={() => openDoc(String(r.receiptDocumentId))} style={{ border: 'none', background: 'none', color: C.primary, fontWeight: 700, cursor: 'pointer', padding: 0, fontSize: 12 }}>
                              {isDe ? 'Ansehen' : 'View'}
                            </button>
                          )}
                        </span>
                      )}
                      {r.error && <span style={{ color: C.red, fontWeight: 700 }}>{r.error}</span>}
                    </div>
                  )}
                </div>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 10, flexWrap: 'wrap' }}>
              <button type="button" style={UI.btnSmall} onClick={addManualRow}>
                + {isDe ? 'Zeile' : 'Row'}
              </button>
              <button type="button" style={UI.btnSmall} onClick={() => setRows([])}>
                {isDe ? 'Verwerfen' : 'Discard'}
              </button>
              <button type="button" disabled={saving} onClick={saveAll} style={{ ...UI.btnPrimary, padding: '9px 18px', opacity: saving ? 0.6 : 1 }}>
                {saving ? '…' : isDe ? 'Alle speichern' : 'Save all'}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Entries of the month */}
      <div style={{ ...UI.card, padding: 0, overflow: 'hidden' }}>
        <div style={{ padding: '14px 16px', borderBottom: `1px solid ${C.border}`, display: 'flex', alignItems: 'baseline', gap: 8 }}>
          <div style={{ fontWeight: 900, fontSize: 15, color: C.text }}>{isDe ? 'Kassenbuch' : 'Cash book'}</div>
          <div style={{ fontSize: 13, color: C.text2 }}>{monthName}</div>
        </div>
        {loading ? (
          <div style={{ padding: 18, color: C.text2, textAlign: 'center' }}>{isDe ? 'Lade…' : 'Loading…'}</div>
        ) : entries.length === 0 ? (
          <div style={{ padding: 18, color: C.text2, textAlign: 'center' }}>{isDe ? 'Noch keine Einträge in diesem Monat.' : 'No entries in this month yet.'}</div>
        ) : (
          entries.map((e, i) => (
            <div key={e.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '11px 16px', borderTop: i === 0 ? 'none' : `1px solid ${C.border}` }}>
              <div style={{ width: 34, height: 34, borderRadius: 10, display: 'flex', alignItems: 'center', justifyContent: 'center', background: e.is_income ? C.greenBg : C.redBg, color: e.is_income ? C.green : C.red, flexShrink: 0 }}>
                {e.is_income ? <ArrowDownLeft size={17} /> : <ArrowUpRight size={17} />}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 14, color: C.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{e.title}</div>
                <div style={{ fontSize: 12, color: C.text2, display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                  <span>{fmtDmy(e.entry_date)}</span>
                  {e.category && <span>· {catLabel(e.category)}</span>}
                  {e.receipt_document_id && (
                    <button type="button" onClick={() => openDoc(String(e.receipt_document_id))} style={{ border: 'none', background: 'none', color: C.primary, fontWeight: 700, cursor: 'pointer', padding: 0, fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                      · <Eye size={12} /> {isDe ? 'Beleg' : 'Receipt'}
                    </button>
                  )}
                  {e.needs_review && <span style={{ color: C.amber, fontWeight: 700 }}>· {isDe ? 'Wird von FinTax geprüft' : 'Being checked by FinTax'}</span>}
                </div>
              </div>
              <div style={{ fontWeight: 900, fontSize: 15, color: e.is_income ? C.green : C.red, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                {e.is_income ? '+' : '−'}
                {fmtEur(e.amount, isDe)}
              </div>
              {!e.exported_at && (
                <button type="button" aria-label="delete" onClick={() => remove(e)} style={{ border: 'none', background: 'none', cursor: 'pointer', color: '#94a3b8', display: 'inline-flex', padding: 4 }}>
                  <Trash size={16} />
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
