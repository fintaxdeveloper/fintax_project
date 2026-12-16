import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { useSnackbar } from '../../context/SnackbarContext';
import { openAuthenticatedFileInNewTab } from '../../utils/authFile';
import { API_BASE, C, MONTHS_DE, MONTHS_EN, apiGet, apiPost, apiUpload } from './clientApi';

/* Same flow as the app: bank_screen -> bank_account_months_screen -> bank_month_accordion_widget */

interface BankAccountSlot {
  id?: string | null;
  bank_name: string;
  last4: string;
  statement_present?: boolean;
  statement_filename?: string | null;
  receipts_count?: number;
}

interface BankEntry {
  id: string;
  date: string;
  text: string;
  amount: number;
  receipt_filename?: string | null;
  status: string; // matched | missing | problem | requested | answered | no_receipt_needed
  problem_reason?: string | null;
  client_answer?: string | null;
  fintax_query?: string | null;
  requested_at?: string | null;
  line_key?: string | null;
  processing_status?: string | null;
}

interface BankReceipt {
  id: string;
  document_id?: string | null;
  date: string;
  filename: string;
  counterparty?: string;
  amount: number;
  status: string;
  problem_reason?: string | null;
  processing_status?: string | null;
  link_status?: 'linked' | 'elsewhere' | 'unlinked';
  linked_lines?: string[];
}

interface BankMonth {
  month_key: string;
  label_en?: string;
  label_de?: string;
  statement_pdf?: string | null;
  statement_document_id?: string | null;
  statement_processing_status?: string | null;
  csv_generated?: boolean;
  entries: BankEntry[];
  receipts: BankReceipt[];
}

const isAnsweredEntry = (e: BankEntry) => e.status === 'answered';
const isRequestedEntry = (e: BankEntry) =>
  !isAnsweredEntry(e) && (e.status === 'requested' || Boolean(e.requested_at));
const isOpenEntry = (e: BankEntry) => e.status === 'missing' || isRequestedEntry(e);
const monthAnyProcessing = (m: BankMonth) =>
  m.statement_processing_status === 'processing' ||
  m.entries.some((e) => e.processing_status === 'processing') ||
  m.receipts.some((r) => r.processing_status === 'processing');

function viewDoc(docId: string | null | undefined, onError: (m: string) => void) {
  if (!docId) return;
  openAuthenticatedFileInNewTab(`${API_BASE}/documents/${encodeURIComponent(docId)}/file`).catch((err) =>
    onError(err?.message || 'Could not open the file')
  );
}

const card: CSSProperties = {
  background: C.surface,
  border: `1px solid ${C.border}`,
  borderRadius: 16,
  padding: 16,
};
const btnPrimary: CSSProperties = {
  background: C.primary,
  color: '#fff',
  border: 'none',
  borderRadius: 12,
  padding: '10px 16px',
  fontWeight: 800,
  cursor: 'pointer',
  fontSize: 14,
};
const btnOutline: CSSProperties = {
  background: '#fff',
  color: C.primary,
  border: `1px solid ${C.primary}`,
  borderRadius: 12,
  padding: '10px 16px',
  fontWeight: 800,
  cursor: 'pointer',
  fontSize: 14,
};
const btnSmall: CSSProperties = {
  background: '#fff',
  color: C.primary,
  border: `1px solid ${C.border}`,
  borderRadius: 999,
  padding: '7px 14px',
  fontWeight: 700,
  cursor: 'pointer',
  fontSize: 13,
};

/* ------------------------------------------------------------------ */
/* Upload dialog (bank_upload_flow_sheet)                              */
/* ------------------------------------------------------------------ */

interface UploadDialogProps {
  isDe: boolean;
  clientId: string;
  account: BankAccountSlot;
  initialMonth: number;
  initialYear: number;
  forcedType?: 'statement' | 'receipt';
  onClose: (uploadedDocId?: string) => void;
}

function UploadDialog({ isDe, clientId, account, initialMonth, initialYear, forcedType, onClose }: UploadDialogProps) {
  const { success, error } = useSnackbar();
  const [file, setFile] = useState<File | null>(null);
  const [type, setType] = useState<'statement' | 'receipt'>(forcedType || 'receipt');
  const [month, setMonth] = useState(initialMonth);
  const [year, setYear] = useState(initialYear);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [classifying, setClassifying] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[] | null>(null);
  const months = isDe ? MONTHS_DE : MONTHS_EN;
  const nowYear = new Date().getFullYear();
  const years = [nowYear - 3, nowYear - 2, nowYear - 1, nowYear, nowYear + 1];

  const pickFile = async (f: File | null) => {
    setFile(f);
    setNotice(null);
    setWarnings(null);
    if (!f) return;
    setClassifying(true);
    const fd = new FormData();
    fd.append('file', f, f.name);
    const r = await apiUpload('/bank/classify-upload', fd);
    setClassifying(false);
    const lower = f.name.toLowerCase();
    const byName: 'statement' | 'receipt' =
      lower.includes('kontoauszug') || lower.includes('statement') || lower.endsWith('.csv') ? 'statement' : 'receipt';
    const raw = String(r.data?.detected_type || '');
    const detected: 'statement' | 'receipt' = raw === 'statement' || raw === 'receipt' ? raw : byName;
    // Even when the dialog was opened as "Add receipt" / "Bank statement": a file that clearly is the other kind
    // is switched, so a statement never ends up as a receipt (it would be missing for the month).
    if (detected !== type) {
      setType(detected);
      if (forcedType) {
        setNotice(
          detected === 'statement'
            ? isDe
              ? 'Diese Datei ist ein Kontoauszug – sie wird als Kontoauszug hochgeladen.'
              : 'This file is a bank statement – it will be uploaded as a statement.'
            : isDe
              ? 'Diese Datei sieht aus wie ein Beleg – sie wird als Beleg hochgeladen.'
              : 'This file looks like a receipt – it will be uploaded as a receipt.'
        );
      }
    }
  };

  const doUpload = async (confirmed = false) => {
    if (!file) return;
    setBusy(true);
    const mm = String(month).padStart(2, '0');
    const lower = file.name.toLowerCase();
    // same file naming as the app (bank_repository.dart), so the server sorts it to the right account/month
    const cleanName =
      type === 'statement'
        ? lower.includes('kontoauszug')
          ? file.name
          : `1200-Bank-${mm} Kontoauszug (${account.last4})_${file.name}`
        : lower.includes('bankbeleg')
          ? file.name
          : `${mm}${year}_Bankbelege_${file.name}`;
    const fd = new FormData();
    fd.append('client_id', clientId);
    fd.append('category', '01_FiBu');
    fd.append('sub_types', JSON.stringify([type === 'statement' ? 'Kontoauszug' : 'Bankbelege']));
    fd.append('year', String(year));
    fd.append('month', mm);
    if (note.trim()) fd.append('notes', note.trim());
    // server checks that the file's dates fit the chosen month (statement period / receipt dates)
    fd.append('require_confirmation', confirmed ? 'false' : 'true');
    fd.append('document', file, cleanName);
    const r = await apiUpload('/documents/upload', fd);
    setBusy(false);
    if (!r.ok) {
      error(r.data?.error || (isDe ? 'Upload fehlgeschlagen' : 'Upload failed'));
      return;
    }
    if (r.data?.requires_confirmation && Array.isArray(r.data?.warnings) && r.data.warnings.length > 0) {
      setWarnings(r.data.warnings.map((w: any) => String(w)));
      return;
    }
    const doc = r.data?.document;
    const docId = String((doc && doc.id) || r.data?.document_id || r.data?.id || '');
    if (r.data?.is_duplicate) {
      const d = r.data?.duplicate_of;
      const where =
        d && d.month && d.year ? ` (${isDe ? MONTHS_DE[d.month - 1] : MONTHS_EN[d.month - 1]} ${d.year})` : '';
      error(
        isDe
          ? `Diese Datei wurde bereits hochgeladen${where}. Sie wird nicht doppelt gezählt. Falls der Monat falsch ist, schreiben Sie FinTax.`
          : `This file was already uploaded${where}. It is not counted twice. If the month is wrong, please tell FinTax.`
      );
      onClose(docId || undefined);
      return;
    }
    success(isDe ? 'Hochgeladen – wird gelesen…' : 'Uploaded – being read…');
    onClose(docId || undefined);
  };

  return (
    <div style={overlay} onClick={() => !busy && onClose()}>
      <div style={{ ...card, width: '100%', maxWidth: 460, display: 'flex', flexDirection: 'column', gap: 12 }} onClick={(e) => e.stopPropagation()}>
        <div style={{ fontWeight: 800, fontSize: 18, color: C.text }}>
          {type === 'statement' ? (isDe ? 'Kontoauszug hochladen' : 'Upload bank statement') : isDe ? 'Beleg hochladen' : 'Upload receipt'}
        </div>
        <div style={{ fontSize: 13, color: C.text2 }}>
          {account.bank_name} ··· {account.last4}
        </div>
        <label style={{ ...btnOutline, textAlign: 'center', borderStyle: 'dashed' }}>
          {file ? file.name : isDe ? 'Datei wählen (PDF, JPG, PNG, CSV)' : 'Choose file (PDF, JPG, PNG, CSV)'}
          <input
            type="file"
            accept=".pdf,.jpg,.jpeg,.png,.csv"
            style={{ display: 'none' }}
            onChange={(e) => pickFile(e.target.files?.[0] || null)}
          />
        </label>
        {(!forcedType || notice) && (
          <div style={{ display: 'flex', gap: 8 }}>
            {(['statement', 'receipt'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setType(t)}
                style={{ ...(type === t ? btnPrimary : btnSmall), flex: 1, borderRadius: 10 }}
              >
                {t === 'statement' ? (isDe ? 'Kontoauszug' : 'Statement') : isDe ? 'Beleg' : 'Receipt'}
              </button>
            ))}
          </div>
        )}
        {classifying && <div style={{ fontSize: 12, color: C.text2 }}>{isDe ? 'Erkenne Dokumenttyp…' : 'Detecting document type…'}</div>}
        {notice && (
          <div style={{ fontSize: 12.5, color: '#0369a1', background: '#e0f2fe', borderRadius: 10, padding: '8px 10px', fontWeight: 600 }}>{notice}</div>
        )}
        <div style={{ display: 'flex', gap: 8 }}>
          <select value={month} onChange={(e) => { setMonth(Number(e.target.value)); setWarnings(null); }} style={inputStyle}>
            {months.map((m, i) => (
              <option key={m} value={i + 1}>
                {m}
              </option>
            ))}
          </select>
          <select value={year} onChange={(e) => { setYear(Number(e.target.value)); setWarnings(null); }} style={inputStyle}>
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={2}
          placeholder={isDe ? 'Notiz an FinTax (optional)' : 'Note to FinTax (optional)'}
          style={{ ...inputStyle, resize: 'vertical' }}
        />
        {warnings && (
          <div style={{ fontSize: 12.5, color: '#92400e', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 10, padding: '8px 10px' }}>
            <div style={{ fontWeight: 800, marginBottom: 4 }}>{isDe ? 'Bitte prüfen:' : 'Please check:'}</div>
            {warnings.map((w, i) => (
              <div key={i}>• {w}</div>
            ))}
            <div style={{ marginTop: 6 }}>
              {isDe
                ? 'Wählen Sie oben den richtigen Monat und laden Sie erneut hoch – oder laden Sie trotzdem hoch.'
                : 'Choose the right month above and upload again – or upload anyway.'}
            </div>
          </div>
        )}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
          <button type="button" style={btnSmall} disabled={busy} onClick={() => onClose()}>
            {isDe ? 'Abbrechen' : 'Cancel'}
          </button>
          {warnings && (
            <button type="button" style={btnSmall} disabled={!file || busy} onClick={() => doUpload(true)}>
              {isDe ? 'Trotzdem hochladen' : 'Upload anyway'}
            </button>
          )}
          <button type="button" style={{ ...btnPrimary, opacity: !file || busy ? 0.6 : 1 }} disabled={!file || busy} onClick={() => doUpload(false)}>
            {busy ? (isDe ? 'Lade hoch…' : 'Uploading…') : isDe ? 'Hochladen' : 'Upload'}
          </button>
        </div>
      </div>
    </div>
  );
}

const overlay: CSSProperties = {
  position: 'fixed',
  inset: 0,
  background: 'rgba(15,23,42,0.45)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  zIndex: 1000,
  padding: 16,
};
const inputStyle: CSSProperties = {
  flex: 1,
  padding: '10px 12px',
  borderRadius: 10,
  border: `1px solid ${C.border}`,
  fontSize: 14,
  fontFamily: 'inherit',
};

/* ------------------------------------------------------------------ */
/* Answer dialog for a missing line (not requested by FinTax)          */
/* ------------------------------------------------------------------ */

function AnswerDialog({ isDe, entry, onClose }: { isDe: boolean; entry: BankEntry; onClose: (answer?: string) => void }) {
  const [text, setText] = useState('');
  return (
    <div style={overlay} onClick={() => onClose()}>
      <div style={{ ...card, width: '100%', maxWidth: 440, display: 'flex', flexDirection: 'column', gap: 10 }} onClick={(e) => e.stopPropagation()}>
        <div style={{ fontWeight: 800, fontSize: 18 }}>{isDe ? 'Antwort senden' : 'Answer'}</div>
        <div style={{ fontSize: 13, color: C.text2, fontWeight: 600 }}>
          {entry.date} · {entry.text} ({entry.amount.toFixed(2)} €)
        </div>
        <button type="button" style={btnOutline} onClick={() => onClose('Receipt will follow')}>
          {isDe ? 'Beleg wird nachgereicht' : 'Receipt will follow'}
        </button>
        <button type="button" style={btnOutline} onClick={() => onClose('No receipt available')}>
          {isDe ? 'Kein Beleg vorhanden' : 'No receipt available'}
        </button>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={isDe ? 'Kommentar (z. B. Skonto, Teilzahlung)…' : 'Comment (e.g. discount, partial payment)…'}
          style={inputStyle}
        />
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button type="button" style={btnSmall} onClick={() => onClose()}>
            {isDe ? 'Abbrechen' : 'Cancel'}
          </button>
          <button type="button" style={btnPrimary} disabled={!text.trim()} onClick={() => onClose(text.trim())}>
            {isDe ? 'Senden' : 'Send'}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* One month (bank_month_accordion_widget)                             */
/* ------------------------------------------------------------------ */

interface MonthCardProps {
  isDe: boolean;
  month: BankMonth;
  open: boolean;
  onToggle: () => void;
  onUpload: (type?: 'statement' | 'receipt', entry?: BankEntry) => void;
  onAnswer: (entry: BankEntry) => void;
  onSendQuestionAnswer: (entry: BankEntry, text: string) => Promise<boolean>;
}

function MonthCard({ isDe, month: m, open, onToggle, onUpload, onAnswer, onSendQuestionAnswer }: MonthCardProps) {
  const { error } = useSnackbar();
  const [tab, setTab] = useState<'statement' | 'receipts'>('statement');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [sending, setSending] = useState<Record<string, boolean>>({});
  const label = (isDe ? m.label_de : m.label_en) || m.month_key;
  const openEntries = m.entries.filter((e) => isOpenEntry(e) || isAnsweredEntry(e) || e.status === 'problem');
  const missing = m.entries.filter(isOpenEntry).length;
  const answered = m.entries.filter(isAnsweredEntry).length;
  const withReceipt = m.entries.filter((e) => e.status === 'matched').length;
  const processing = monthAnyProcessing(m);
  const closed = Boolean(m.csv_generated);

  let badge: { text: string; bg: string; fg: string };
  if (!m.statement_pdf) badge = { text: isDe ? 'Auszug fehlt' : 'statement missing', bg: '#fef3c7', fg: C.amber };
  else if (processing) badge = { text: isDe ? 'Wird gelesen…' : 'Reading…', bg: '#e0f2fe', fg: '#0369a1' };
  else if (missing > 0) badge = { text: `${missing} ${isDe ? 'fehlen' : 'missing'}`, bg: C.redBg, fg: C.red };
  else badge = { text: closed ? (isDe ? 'Abgeschlossen' : 'Closed') : isDe ? '✓ alles gut' : '✓ all fine', bg: C.greenBg, fg: C.green };

  const sendAnswer = async (e: BankEntry) => {
    const txt = (drafts[e.id] || '').trim();
    if (!txt) return;
    setSending((s) => ({ ...s, [e.id]: true }));
    const ok = await onSendQuestionAnswer(e, txt);
    setSending((s) => ({ ...s, [e.id]: false }));
    if (ok) setDrafts((d) => ({ ...d, [e.id]: '' }));
  };

  const entryIcon = (e: BankEntry) => {
    if (e.status === 'matched') return <span style={{ color: C.green, fontWeight: 900 }}>✓</span>;
    if (e.status === 'no_receipt_needed') return <span style={{ color: '#94a3b8', fontWeight: 900 }}>⊖</span>;
    if (isAnsweredEntry(e)) return <span style={{ color: C.green, fontWeight: 900 }}>↩</span>;
    if (isRequestedEntry(e) || e.status === 'problem') return <span style={{ color: C.amber, fontWeight: 900 }}>!</span>;
    return <span style={{ color: C.red, fontWeight: 900 }}>✕</span>;
  };

  return (
    <div style={{ ...card, padding: 0, marginBottom: 12, overflow: 'hidden' }}>
      <button
        type="button"
        onClick={onToggle}
        style={{ width: '100%', background: 'none', border: 'none', padding: 16, display: 'flex', alignItems: 'center', gap: 12, cursor: 'pointer', textAlign: 'left' }}
      >
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 800, fontSize: 17, color: C.text }}>{label}</div>
          <div style={{ fontSize: 13, color: C.text2, marginTop: 2 }}>
            {m.statement_pdf ? (isDe ? 'Auszug ✓' : 'Statement ✓') : isDe ? 'Auszug fehlt' : 'statement missing'} ·{' '}
            {isDe ? 'Belege' : 'Receipts'}: {m.receipts.length}
          </div>
        </div>
        <span style={{ background: badge.bg, color: badge.fg, borderRadius: 999, padding: '4px 12px', fontWeight: 700, fontSize: 13 }}>{badge.text}</span>
        <span style={{ color: C.text2 }}>{open ? '▴' : '▾'}</span>
      </button>

      {open && (
        <div style={{ padding: '0 16px 16px', display: 'flex', flexDirection: 'column', gap: 12 }}>
          {m.statement_pdf && (
            <div style={{ background: '#f1f5f9', borderRadius: 12, padding: '10px 14px', fontSize: 13, fontWeight: 600, color: C.text }}>
              {m.entries.length} {isDe ? 'Buchungen' : 'transactions'} · {withReceipt} {isDe ? 'mit Beleg' : 'with receipt'}
              {answered > 0 ? ` · ${answered} ${isDe ? 'beantwortet' : 'answered'}` : ''} · {missing} {isDe ? 'fehlen' : 'missing'}
            </div>
          )}

          {openEntries.length > 0 && (
            <div>
              <div style={{ color: C.red, fontWeight: 800, fontSize: 14, marginBottom: 8 }}>
                {isDe ? 'Für diese Buchungen fehlt ein Beleg:' : 'Receipt missing for these transactions:'}
              </div>
              {openEntries.map((e) => {
                const answeredE = isAnsweredEntry(e);
                const requested = isRequestedEntry(e);
                const problem = e.status === 'problem';
                const bg = answeredE ? C.greenBg : problem || requested ? C.amberBg : C.redBg;
                const bd = answeredE ? C.greenBorder : problem || requested ? C.amberBorder : C.redBorder;
                return (
                  <div key={e.id} style={{ background: bg, border: `1px solid ${bd}`, borderRadius: 12, padding: 12, marginBottom: 8 }}>
                    <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                      <div style={{ flex: 1, fontWeight: 700, fontSize: 14, color: C.text }}>
                        {e.date} · {e.text}
                      </div>
                      <div style={{ fontWeight: 800, fontSize: 14, whiteSpace: 'nowrap' }}>{e.amount.toFixed(2)} €</div>
                    </div>
                    {problem && e.problem_reason && <div style={{ fontSize: 12, color: C.amber, fontWeight: 700, marginTop: 4 }}>{e.problem_reason}</div>}
                    {(requested || (answeredE && e.fintax_query)) && (
                      <div style={{ fontSize: 12.5, color: answeredE ? C.green : C.amber, fontWeight: 700, marginTop: 4 }}>
                        {isDe ? 'Von FinTax angefragt' : 'Requested by FinTax'}
                        {e.fintax_query ? `: ${e.fintax_query}` : ''}
                      </div>
                    )}
                    {answeredE && (
                      <div style={{ fontSize: 12.5, color: C.green, fontWeight: 800, marginTop: 4 }}>{isDe ? 'Antwort gesendet' : 'Answer sent'}</div>
                    )}
                    {e.client_answer && (
                      <div style={{ fontSize: 12.5, color: C.primary, fontWeight: 700, marginTop: 4 }}>
                        {isDe ? 'Antwort' : 'Answer'}: {e.client_answer}
                      </div>
                    )}
                    {!closed && !answeredE && (
                      <>
                        {requested && (
                          <textarea
                            rows={2}
                            value={drafts[e.id] || ''}
                            onChange={(ev) => setDrafts((d) => ({ ...d, [e.id]: ev.target.value }))}
                            placeholder={isDe ? 'Kurze Antwort eingeben…' : 'Enter short answer…'}
                            style={{ ...inputStyle, width: '100%', boxSizing: 'border-box', marginTop: 8, resize: 'vertical' }}
                          />
                        )}
                        <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                          <button type="button" style={btnSmall} onClick={() => onUpload('receipt', e)}>
                            {problem ? (isDe ? 'Erneut hochladen' : 'Upload again') : isDe ? 'Beleg hochladen' : 'Upload receipt'}
                          </button>
                          {requested ? (
                            <button
                              type="button"
                              style={{ ...btnSmall, background: C.primary, color: '#fff', borderColor: C.primary }}
                              disabled={sending[e.id] || !(drafts[e.id] || '').trim()}
                              onClick={() => sendAnswer(e)}
                            >
                              {sending[e.id] ? (isDe ? 'Sende…' : 'Sending…') : isDe ? 'Antwort senden' : 'Send answer'}
                            </button>
                          ) : (
                            <button type="button" style={{ ...btnSmall, border: 'none', background: 'none' }} onClick={() => onAnswer(e)}>
                              {isDe ? 'Antworten' : 'Answer'}
                            </button>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Statement | Receipts tabs */}
          <div style={{ display: 'flex', background: '#f1f5f9', borderRadius: 12, padding: 4 }}>
            {(['statement', 'receipts'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                style={{
                  flex: 1,
                  border: 'none',
                  borderRadius: 10,
                  padding: '10px 0',
                  fontWeight: 700,
                  cursor: 'pointer',
                  background: tab === t ? C.primary : 'transparent',
                  color: tab === t ? '#fff' : C.text2,
                }}
              >
                {t === 'statement' ? (isDe ? 'Kontoauszug' : 'Statement') : `${isDe ? 'Belege' : 'Receipts'} (${m.receipts.length})`}
              </button>
            ))}
          </div>

          {tab === 'statement' ? (
            <div>
              {m.statement_pdf ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, background: C.greenBg, border: `1px solid ${C.greenBorder}`, borderRadius: 12, padding: '10px 12px', marginBottom: 8 }}>
                  <span style={{ flex: 1, fontWeight: 700, color: C.green, fontSize: 13.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>📄 {m.statement_pdf}</span>
                  <span style={{ fontSize: 12, fontWeight: 700, color: m.statement_processing_status === 'failed' ? C.red : C.green }}>
                    {m.statement_processing_status === 'processing'
                      ? isDe ? 'Wird gelesen…' : 'Reading…'
                      : m.statement_processing_status === 'failed'
                        ? isDe ? 'Nicht lesbar' : 'Unreadable'
                        : isDe ? 'Gelesen ✓' : 'Read ✓'}
                  </span>
                  {m.statement_document_id && (
                    <button type="button" style={btnSmall} onClick={() => viewDoc(m.statement_document_id, error)}>
                      {isDe ? 'Ansehen' : 'View'}
                    </button>
                  )}
                </div>
              ) : (
                <div style={{ fontSize: 13, color: C.text2, padding: '8px 0' }}>{isDe ? 'Noch kein Kontoauszug für diesen Monat.' : 'No statement for this month yet.'}</div>
              )}
              {m.entries.map((e) => (
                <div key={e.id} style={{ display: 'flex', gap: 10, padding: '8px 2px', borderBottom: `1px solid ${C.border}`, opacity: e.status === 'no_receipt_needed' ? 0.6 : 1 }}>
                  <div style={{ width: 18, textAlign: 'center' }}>{entryIcon(e)}</div>
                  <div style={{ flex: 1, fontSize: 13.5, color: C.text }}>
                    {e.date} · {e.text}
                    {e.status === 'no_receipt_needed' && <div style={{ fontSize: 11.5, color: C.text2 }}>{isDe ? 'Von FinTax bestätigt (kein Beleg nötig)' : 'confirmed by FinTax'}</div>}
                    {e.status === 'matched' && e.receipt_filename && <div style={{ fontSize: 11.5, color: C.green }}>{e.receipt_filename}</div>}
                  </div>
                  <div style={{ fontWeight: 700, fontSize: 13.5, whiteSpace: 'nowrap', color: e.amount >= 0 ? C.green : C.text }}>{e.amount.toFixed(2)} €</div>
                </div>
              ))}
            </div>
          ) : (
            <div>
              {m.receipts.length === 0 && <div style={{ fontSize: 13, color: C.text2, padding: '8px 0' }}>{isDe ? 'Noch keine Belege.' : 'No receipts yet.'}</div>}
              {m.receipts.map((r) => (
                <div key={r.id} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '8px 2px', borderBottom: `1px solid ${C.border}` }}>
                  {/* ✓ = paid by a bank line of this statement · 📄 = read, not (yet) linked to a bank line · ⚠ = problem */}
                  <span
                    title={
                      r.status === 'problem'
                        ? 'Problem'
                        : r.link_status === 'linked'
                          ? isDe ? 'Gelesen und mit Bankbuchung verknüpft' : 'Read and matched to a bank transaction'
                          : isDe ? 'Gelesen, noch keiner Bankbuchung zugeordnet' : 'Read, not matched to a bank transaction yet'
                    }
                    style={{ color: r.status === 'problem' ? C.amber : r.link_status === 'linked' ? C.green : C.text2, fontWeight: 900 }}
                  >
                    {r.status === 'problem' ? '⚠' : r.link_status === 'linked' ? '✓' : '📄'}
                  </span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13.5, color: C.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {r.date} · {r.filename}
                    </div>
                    {r.status === 'problem' && r.problem_reason && <div style={{ fontSize: 11.5, color: C.amber }}>{r.problem_reason}</div>}
                    {r.status !== 'problem' && r.link_status === 'linked' && (r.linked_lines || []).length > 0 && (
                      <div style={{ fontSize: 11.5, color: C.green }}>
                        {isDe ? 'Bank: ' : 'Bank: '}
                        {(r.linked_lines || []).join(' · ')} €
                      </div>
                    )}
                    {r.status !== 'problem' && r.link_status === 'elsewhere' && (
                      <div style={{ fontSize: 11.5, color: C.text2 }}>{isDe ? 'Anders gebucht (Kasse / offener Posten)' : 'Booked another way (cash / open item)'}</div>
                    )}
                    {r.status !== 'problem' && r.link_status === 'unlinked' && (
                      <div style={{ fontSize: 11.5, color: C.text2 }}>{isDe ? 'Gelesen – noch keiner Bankbuchung zugeordnet' : 'Read – not matched to a bank transaction yet'}</div>
                    )}
                    {r.processing_status === 'processing' && <div style={{ fontSize: 11.5, color: '#0369a1' }}>{isDe ? 'Wird gelesen…' : 'Reading…'}</div>}
                  </div>
                  <div style={{ fontWeight: 700, fontSize: 13.5, whiteSpace: 'nowrap' }}>{r.amount.toFixed(2)} €</div>
                  {r.document_id && (
                    <button type="button" style={btnSmall} onClick={() => viewDoc(r.document_id, error)}>
                      {isDe ? 'Ansehen' : 'View'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {!closed && (
            <div style={{ display: 'flex', gap: 10 }}>
              <button type="button" style={{ ...btnPrimary, flex: 1 }} onClick={() => onUpload('statement')}>
                {isDe ? 'Kontoauszug' : 'Bank Statement'}
              </button>
              <button type="button" style={{ ...btnOutline, flex: 1 }} onClick={() => onUpload('receipt')}>
                {isDe ? 'Beleg hinzufügen' : 'Add Receipt'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Account months screen (bank_account_months_screen)                   */
/* ------------------------------------------------------------------ */

function AccountMonths({ isDe, clientId, account }: { isDe: boolean; clientId: string; account: BankAccountSlot }) {
  const { success, error } = useSnackbar();
  const [months, setMonths] = useState<BankMonth[]>([]);
  const [loading, setLoading] = useState(true);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [upload, setUpload] = useState<{ month: number; year: number; type?: 'statement' | 'receipt'; entry?: BankEntry; monthKey?: string } | null>(null);
  const [answerFor, setAnswerFor] = useState<{ entry: BankEntry; monthKey: string } | null>(null);
  const timer = useRef<number | null>(null);
  const accKey = account.id || account.last4;

  const load = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      const data = await apiGet<{ ok: boolean; months: BankMonth[] }>(
        `/bank/account-months?client_id=${encodeURIComponent(clientId)}&account_id=${encodeURIComponent(accKey)}`
      );
      const list = (data?.months || []).map((m) => ({ ...m, entries: m.entries || [], receipts: m.receipts || [] }));
      setMonths(list);
      if (!silent) {
        setLoading(false);
        if (list.length > 0) setOpenKey((k) => k ?? list[0].month_key);
      }
    },
    [clientId, accKey]
  );

  useEffect(() => {
    load();
  }, [load]);

  // poll every 10 s while a statement/receipt is still being read (same as the app)
  useEffect(() => {
    const anyProc = months.some(monthAnyProcessing);
    if (anyProc && timer.current === null) {
      timer.current = window.setInterval(() => load(true), 10000);
    } else if (!anyProc && timer.current !== null) {
      window.clearInterval(timer.current);
      timer.current = null;
    }
  }, [months, load]);
  useEffect(
    () => () => {
      if (timer.current !== null) window.clearInterval(timer.current);
    },
    []
  );

  const ymOf = (monthKey: string) => {
    const [y, mo] = monthKey.split('-');
    const now = new Date();
    return { year: Number(y) || now.getFullYear(), month: Number(mo) || now.getMonth() + 1 };
  };

  const sendQuestionAnswer = async (monthKey: string, entry: BankEntry, text: string, documentId?: string) => {
    const lineKey = entry.line_key || entry.id;
    const r = await apiPost(`/bank/questions/${encodeURIComponent(monthKey)}/${encodeURIComponent(lineKey)}/answer`, {
      client_id: clientId,
      ...(text.trim() ? { text: text.trim() } : {}),
      ...(documentId ? { documentId } : {}),
    });
    if (r.ok && r.data?.ok) {
      success(isDe ? 'Antwort gesendet' : 'Answer sent');
      await load(true);
      return true;
    }
    error(r.data?.error || (isDe ? 'Senden fehlgeschlagen' : 'Sending failed'));
    return false;
  };

  const submitOpenAnswer = async (monthKey: string, entry: BankEntry, answer: string) => {
    const r = await apiPost('/bank/answer-item', {
      client_id: clientId,
      ...(account.id ? { account_id: account.id } : {}),
      last4: account.last4,
      month_key: monthKey,
      entry_id: entry.id,
      answer,
    });
    if (r.ok && r.data?.ok) {
      success(isDe ? 'Antwort gespeichert' : 'Answer saved');
      await load(true);
    } else {
      error(r.data?.error || (isDe ? 'Speichern fehlgeschlagen' : 'Failed to save answer'));
    }
  };

  const now = new Date();
  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
        <div style={{ flex: 1, fontSize: 13, color: C.text2 }}>
          {isDe ? 'Monat antippen, um Auszug und Belege zu sehen.' : 'Tap a month to see statement and receipts.'}
        </div>
        <button
          type="button"
          style={btnPrimary}
          onClick={() => {
            if (openKey) {
              setUpload(ymOf(openKey));
            } else {
              const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
              setUpload({ month: prev.getMonth() + 1, year: prev.getFullYear() });
            }
          }}
        >
          + {isDe ? 'Hochladen' : 'Upload'}
        </button>
      </div>

      {loading ? (
        <div style={{ ...card, textAlign: 'center', color: C.text2 }}>{isDe ? 'Lade… (erste Prüfung kann etwas dauern)' : 'Loading… (first check can take a while)'}</div>
      ) : months.length === 0 ? (
        <div style={{ ...card, textAlign: 'center', color: C.text2 }}>{isDe ? 'Noch keine Uploads für dieses Konto.' : 'No uploads for this account yet.'}</div>
      ) : (
        months.map((m) => (
          <MonthCard
            key={m.month_key}
            isDe={isDe}
            month={m}
            open={openKey === m.month_key}
            onToggle={() => setOpenKey((k) => (k === m.month_key ? null : m.month_key))}
            onUpload={(type, entry) => setUpload({ ...ymOf(m.month_key), type, entry, monthKey: m.month_key })}
            onAnswer={(entry) => setAnswerFor({ entry, monthKey: m.month_key })}
            onSendQuestionAnswer={(entry, text) => sendQuestionAnswer(m.month_key, entry, text)}
          />
        ))
      )}

      <div style={{ fontSize: 12, color: C.text2, marginTop: 8 }}>
        {isDe ? 'Konto ändern oder löschen? Das erledigt FinTax – schreiben Sie uns einfach.' : 'Change or delete an account? FinTax does that – just let us know.'}
      </div>

      {upload && (
        <UploadDialog
          isDe={isDe}
          clientId={clientId}
          account={account}
          initialMonth={upload.month}
          initialYear={upload.year}
          forcedType={upload.type}
          onClose={async (docId) => {
            const u = upload;
            setUpload(null);
            if (!docId) return;
            // receipt uploaded for a line FinTax asked about -> link it as the answer
            if (u.entry && u.monthKey && isRequestedEntry(u.entry)) {
              await sendQuestionAnswer(u.monthKey, u.entry, '', docId);
            } else {
              await load(true);
            }
          }}
        />
      )}
      {answerFor && (
        <AnswerDialog
          isDe={isDe}
          entry={answerFor.entry}
          onClose={async (answer) => {
            const a = answerFor;
            setAnswerFor(null);
            if (answer) await submitOpenAnswer(a.monthKey, a.entry, answer);
          }}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Bank screen: accounts list (bank_screen)                            */
/* ------------------------------------------------------------------ */

export function ClientBankModule({
  isDe,
  clientId,
  onTitleChange,
}: {
  isDe: boolean;
  clientId: string;
  onTitleChange: (title: string | null, subtitle?: string) => void;
}) {
  const { success, error } = useSnackbar();
  const now = new Date();
  const [accounts, setAccounts] = useState<BankAccountSlot[]>([]);
  const [unassigned, setUnassigned] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<BankAccountSlot | null>(null);
  const [adding, setAdding] = useState(false);
  const [iban, setIban] = useState('');
  const [bankName, setBankName] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const data = await apiGet<any>(
      `/bank/overview?client_id=${encodeURIComponent(clientId)}&month=${now.getMonth() + 1}&year=${now.getFullYear()}`
    );
    setAccounts(Array.isArray(data?.accounts) ? data.accounts : []);
    setUnassigned(Array.isArray(data?.unassigned_statements) ? data.unassigned_statements : []);
    setLoading(false);
  }, [clientId]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (selected) onTitleChange(`${selected.bank_name} ··· ${selected.last4}`, isDe ? 'Dokumente nach Monat' : 'Documents by month');
    else onTitleChange(null);
  }, [selected, isDe, onTitleChange]);

  const saveAccount = async () => {
    const clean = iban.replace(/\s+/g, '').toUpperCase();
    if (clean.length < 15) {
      error(isDe ? 'Bitte eine gültige IBAN eingeben.' : 'Please enter a valid IBAN.');
      return;
    }
    setSaving(true);
    const r = await apiPost('/bank-accounts', { client_id: clientId, iban: clean, ...(bankName.trim() ? { bank_name: bankName.trim() } : {}) });
    setSaving(false);
    if (!r.ok) {
      error(r.data?.error || (isDe ? 'Konto konnte nicht gespeichert werden.' : 'Could not save the account.'));
      return;
    }
    success(isDe ? 'Bankkonto gespeichert' : 'Bank account saved');
    setAdding(false);
    setIban('');
    setBankName('');
    load();
  };

  if (selected) {
    return (
      <div>
        <button type="button" style={{ ...btnSmall, marginBottom: 12 }} onClick={() => setSelected(null)}>
          ← {isDe ? 'Alle Konten' : 'All accounts'}
        </button>
        <AccountMonths isDe={isDe} clientId={clientId} account={selected} />
      </div>
    );
  }

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', marginBottom: 12, gap: 10 }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 800, fontSize: 18 }}>{isDe ? 'Kontoauszüge und Belege' : 'Statements and receipts'}</div>
          <div style={{ fontSize: 13, color: C.text2 }}>{isDe ? 'Konto wählen, um Monate zu sehen.' : 'Choose an account to see its months.'}</div>
        </div>
        <button type="button" style={btnOutline} onClick={() => setAdding(true)}>
          + {isDe ? 'Bank hinzufügen' : 'Add bank'}
        </button>
      </div>

      {loading ? (
        <div style={{ ...card, textAlign: 'center', color: C.text2 }}>{isDe ? 'Lade…' : 'Loading…'}</div>
      ) : accounts.length === 0 ? (
        <div style={{ ...card, textAlign: 'center', color: C.text2 }}>
          {isDe ? 'Noch kein Bankkonto gespeichert. Fügen Sie zuerst Ihr Konto hinzu.' : 'No bank account saved yet. Add your account first.'}
          {unassigned.length > 0 && (
            <div style={{ marginTop: 8, color: C.amber, fontWeight: 700 }}>
              {unassigned.length} {isDe ? 'Kontoauszug/-auszüge warten auf ein Konto.' : 'statement(s) are waiting for an account.'}
            </div>
          )}
        </div>
      ) : (
        accounts.map((a) => (
          <button
            key={a.id || a.last4}
            type="button"
            onClick={() => setSelected(a)}
            style={{ ...card, width: '100%', display: 'flex', alignItems: 'center', gap: 12, marginBottom: 10, cursor: 'pointer', textAlign: 'left' }}
          >
            <div style={{ width: 44, height: 44, borderRadius: 12, background: '#e0f2f1', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22 }}>🏦</div>
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 800, fontSize: 16, color: C.text }}>
                {a.bank_name} ··· {a.last4}
              </div>
              <div style={{ fontSize: 13, color: C.text2 }}>
                {(isDe ? MONTHS_DE : MONTHS_EN)[now.getMonth()]}: {a.statement_present ? (isDe ? 'Auszug ✓' : 'Statement ✓') : isDe ? 'Auszug fehlt' : 'statement missing'} ·{' '}
                {isDe ? 'Belege' : 'Receipts'}: {a.receipts_count || 0}
              </div>
            </div>
            <span style={{ color: C.text2, fontSize: 20 }}>›</span>
          </button>
        ))
      )}

      {adding && (
        <div style={overlay} onClick={() => !saving && setAdding(false)}>
          <div style={{ ...card, width: '100%', maxWidth: 420, display: 'flex', flexDirection: 'column', gap: 10 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ fontWeight: 800, fontSize: 18 }}>{isDe ? 'Bank hinzufügen' : 'Add bank'}</div>
            <input value={iban} onChange={(e) => setIban(e.target.value)} placeholder="IBAN" style={inputStyle} />
            <input value={bankName} onChange={(e) => setBankName(e.target.value)} placeholder={isDe ? 'Bankname (optional)' : 'Bank name (optional)'} style={inputStyle} />
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button type="button" style={btnSmall} disabled={saving} onClick={() => setAdding(false)}>
                {isDe ? 'Abbrechen' : 'Cancel'}
              </button>
              <button type="button" style={btnPrimary} disabled={saving} onClick={saveAccount}>
                {saving ? (isDe ? 'Speichere…' : 'Saving…') : isDe ? 'Speichern' : 'Save'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

