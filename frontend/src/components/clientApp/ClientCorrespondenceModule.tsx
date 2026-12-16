import { useCallback, useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import { useSnackbar } from '../../context/SnackbarContext';
import { openAuthenticatedFileInNewTab } from '../../utils/authFile';
import { API_BASE, C, apiGet, apiUpload, fmtDmy, fmtEur } from './clientApi';

/* Same flow as the app: correspondence_screen -> upload_letter_screen / letter_detail_screen */

interface Letter {
  id: string;
  document_id?: string | null;
  letter_type: string;
  sender_category: string;
  sender_category_de?: string;
  sender_name?: string | null;
  initials?: string;
  reference_no?: string;
  letter_date?: string;
  received_date?: string;
  deadline?: string | null;
  deadline_source?: string | null;
  what_to_do: string;
  what_to_do_de?: string;
  status: 'NEW' | 'IN_PROGRESS' | 'QUERY' | 'DONE';
  status_index: number;
  status_label_de: string;
  status_label_en: string;
  days_left: number | null;
  has_open_query: boolean;
  fintax_reply?: string | null;
  amount_to_pay?: number | null;
  due_date?: string | null;
  is_paid: boolean;
  query_message?: string | null;
  query_at?: string | null;
  query_by?: string | null;
  client_answer?: string | null;
  client_answer_at?: string | null;
  client_answer_filename?: string | null;
}

const card: CSSProperties = { background: C.surface, border: `1px solid ${C.border}`, borderRadius: 16, padding: 16 };
const btnPrimary: CSSProperties = { background: C.primary, color: '#fff', border: 'none', borderRadius: 12, padding: '11px 16px', fontWeight: 800, cursor: 'pointer', fontSize: 14 };
const btnSmall: CSSProperties = { background: '#fff', color: C.text2, border: `1px solid ${C.border}`, borderRadius: 999, padding: '7px 14px', fontWeight: 700, cursor: 'pointer', fontSize: 13 };
const inputStyle: CSSProperties = { padding: '10px 12px', borderRadius: 10, border: `1px solid ${C.border}`, fontSize: 14, fontFamily: 'inherit', width: '100%', boxSizing: 'border-box' };

const REQUESTS: Array<{ value: string; de: string; en: string }> = [
  { value: 'For information only', de: 'Nur zur Information', en: 'For information only' },
  { value: 'Please check', de: 'Bitte prüfen', en: 'Please check' },
  { value: 'Please reply', de: 'Bitte antworten', en: 'Please reply' },
  { value: 'Objection', de: 'Einspruch einlegen', en: 'File an objection' },
];
const CATEGORIES: Array<{ key: string; de: string; en: string }> = [
  { key: 'Tax office', de: 'Finanzamt', en: 'Tax office' },
  { key: 'Health insurer', de: 'Krankenkasse', en: 'Health insurer' },
  { key: 'Employers’ liability insurance', de: 'Berufsgenossenschaft', en: 'Employers’ liability insurance' },
  { key: 'City / municipality', de: 'Stadt / Gemeinde', en: 'City / municipality' },
  { key: '__other', de: 'Sonstige', en: 'Other' },
];

const catLabel = (l: Letter, isDe: boolean) => (isDe ? l.sender_category_de || l.sender_category : l.sender_category);
const reqLabel = (v: string, isDe: boolean) => {
  const r = REQUESTS.find((x) => x.value === v);
  return r ? (isDe ? r.de : r.en) : v;
};
const daysText = (d: number | null, isDe: boolean) => {
  if (d === null) return '';
  if (d < 0) return isDe ? `${Math.abs(d)} Tage überfällig` : `${Math.abs(d)} days overdue`;
  return isDe ? `Noch ${d} Tage` : `${d} days left`;
};
const daysColor = (d: number | null) => (d === null ? { fg: C.text2, bg: '#f1f5f9' } : d <= 7 ? { fg: C.red, bg: C.redBg } : d <= 21 ? { fg: C.amber, bg: C.amberBg } : { fg: C.text2, bg: '#f1f5f9' });

/* ------------------------------------------------------------------ */
/* Upload letter                                                       */
/* ------------------------------------------------------------------ */
function UploadLetter({ isDe, clientId, onDone, onCancel }: { isDe: boolean; clientId: string; onDone: () => void; onCancel: () => void }) {
  const { success, error } = useSnackbar();
  const [file, setFile] = useState<File | null>(null);
  const [request, setRequest] = useState('Please check');
  const [received, setReceived] = useState(new Date().toISOString().slice(0, 10));
  const [busy, setBusy] = useState(false);

  const send = async () => {
    if (!file) return;
    setBusy(true);
    const fd = new FormData();
    fd.append('client_id', clientId);
    fd.append('what_to_do', request);
    fd.append('received_date', received);
    fd.append('letter', file, file.name);
    const r = await apiUpload('/correspondence/upload', fd);
    setBusy(false);
    if (!r.ok) {
      error(r.data?.error || (isDe ? 'Brief konnte nicht hochgeladen werden.' : 'Failed to upload letter.'));
      return;
    }
    success(isDe ? 'Brief gelesen und an FinTax gesendet' : 'Letter read and sent to FinTax');
    onDone();
  };

  return (
    <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ fontWeight: 800, fontSize: 18 }}>{isDe ? 'Brief hochladen' : 'Upload letter'}</div>
      <label style={{ ...btnSmall, borderStyle: 'dashed', textAlign: 'center', padding: 18, borderRadius: 14, color: C.primary }}>
        📷 {file ? file.name : isDe ? 'Foto oder Datei auswählen (PDF, JPG, PNG)' : 'Take photo or choose file (PDF, JPG, PNG)'}
        <input type="file" accept=".pdf,.jpg,.jpeg,.png,image/*" capture="environment" style={{ display: 'none' }} onChange={(e) => setFile(e.target.files?.[0] || null)} />
      </label>
      <div>
        <div style={{ fontWeight: 700, fontSize: 13.5, marginBottom: 6 }}>{isDe ? 'Wann haben Sie den Brief erhalten?' : 'When did you receive the letter?'}</div>
        <input type="date" value={received} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setReceived(e.target.value)} style={inputStyle} />
        <div style={{ fontSize: 12, color: C.text2, marginTop: 4 }}>
          {isDe ? 'Wichtig für Einspruchsfristen.' : 'Important for objection deadlines.'}
        </div>
      </div>
      <div>
        <div style={{ fontWeight: 700, fontSize: 13.5, marginBottom: 6 }}>{isDe ? 'Was sollen wir tun?' : 'What should we do?'}</div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {REQUESTS.map((r) => (
            <button
              key={r.value}
              type="button"
              onClick={() => setRequest(r.value)}
              style={{ ...btnSmall, background: request === r.value ? C.primary : '#fff', color: request === r.value ? '#fff' : C.text2, borderColor: request === r.value ? C.primary : C.border }}
            >
              {isDe ? r.de : r.en}
            </button>
          ))}
        </div>
      </div>
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
        <button type="button" style={btnSmall} disabled={busy} onClick={onCancel}>
          {isDe ? 'Abbrechen' : 'Cancel'}
        </button>
        <button type="button" style={{ ...btnPrimary, opacity: !file || busy ? 0.6 : 1 }} disabled={!file || busy} onClick={send}>
          {busy ? (isDe ? 'Brief wird gelesen…' : 'Reading letter…') : isDe ? 'Brief senden' : 'Send letter'}
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Letter detail                                                       */
/* ------------------------------------------------------------------ */
function LetterDetail({ isDe, letter, onChanged }: { isDe: boolean; letter: Letter; onChanged: (l: Letter) => void }) {
  const { success, error } = useSnackbar();
  const [answer, setAnswer] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [sending, setSending] = useState(false);
  const [paying, setPaying] = useState(false);
  const l = letter;
  const steps = [isDe ? 'Neu' : 'New', isDe ? 'In Bearbeitung' : 'In progress', isDe ? 'Erledigt' : 'Done'];

  const sendAnswer = async () => {
    if (!answer.trim() && !file) return;
    setSending(true);
    const fd = new FormData();
    fd.append('answer', answer.trim());
    if (file) fd.append('file', file, file.name);
    const r = await apiUpload(`/correspondence/${encodeURIComponent(l.id)}/answer`, fd);
    setSending(false);
    if (!r.ok || !r.data?.success) {
      error(r.data?.error || (isDe ? 'Senden fehlgeschlagen' : 'Sending failed'));
      return;
    }
    success(isDe ? 'Antwort an FinTax gesendet' : 'Answer sent to FinTax');
    setAnswer('');
    setFile(null);
    onChanged(r.data.correspondence);
  };

  const markPaid = async () => {
    setPaying(true);
    try {
      const token = localStorage.getItem('fintax_token');
      const res = await fetch(`${API_BASE}/correspondence/${encodeURIComponent(l.id)}/mark-paid`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ is_paid: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Failed');
      success(isDe ? 'Als bezahlt markiert' : 'Marked as paid');
      onChanged(data.correspondence);
    } catch (e: any) {
      error(e?.message || (isDe ? 'Speichern fehlgeschlagen' : 'Saving failed'));
    } finally {
      setPaying(false);
    }
  };

  const viewDoc = () => {
    if (!l.document_id) return;
    openAuthenticatedFileInNewTab(`${API_BASE}/documents/${encodeURIComponent(l.document_id)}/file`).catch((e) =>
      error(e?.message || (isDe ? 'Datei konnte nicht geöffnet werden.' : 'Could not open the file.'))
    );
  };

  const row = (label: string, value: string) => (
    <div key={label} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '11px 0', borderTop: `1px solid ${C.border}`, fontSize: 14 }}>
      <span style={{ color: C.text2 }}>{label}</span>
      <span style={{ fontWeight: 800, textAlign: 'right' }}>{value || '—'}</span>
    </div>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div>
        <div style={{ fontSize: 13, color: C.text2 }}>
          {catLabel(l, isDe)}
          {l.sender_name ? ` · ${l.sender_name}` : ''}
        </div>
        <div style={{ fontWeight: 900, fontSize: 22, color: C.text }}>{l.letter_type}</div>
      </div>

      {l.has_open_query && (
        <div style={{ background: '#fef2f2', border: '1px solid #fca5a5', borderRadius: 14, padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ color: '#b91c1c', fontWeight: 900 }}>💬 {isDe ? 'Rückfrage von FinTax' : 'Query from FinTax'}</div>
          {(l.query_by || l.query_at) && (
            <div style={{ fontSize: 12.5, color: C.text2 }}>
              {isDe ? 'von' : 'from'} {l.query_by || 'FinTax'} {l.query_at ? `${isDe ? 'am' : 'on'} ${fmtDmy(l.query_at)}` : ''}
            </div>
          )}
          <div style={{ fontSize: 14.5, color: C.text }}>{l.query_message}</div>
          <textarea value={answer} onChange={(e) => setAnswer(e.target.value)} rows={3} placeholder={isDe ? 'Ihre Antwort' : 'Your answer'} style={{ ...inputStyle, resize: 'vertical' }} />
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <label style={{ ...btnSmall, borderStyle: 'dashed', flex: 1, textAlign: 'center', borderRadius: 12 }}>
              📷 {file ? file.name : isDe ? 'Foto oder Datei anhängen' : 'Attach photo or file'}
              <input type="file" accept=".pdf,.jpg,.jpeg,.png,image/*" style={{ display: 'none' }} onChange={(e) => setFile(e.target.files?.[0] || null)} />
            </label>
            <button
              type="button"
              style={{ ...btnPrimary, background: '#b91c1c', flex: 1, opacity: sending || (!answer.trim() && !file) ? 0.6 : 1 }}
              disabled={sending || (!answer.trim() && !file)}
              onClick={sendAnswer}
            >
              {sending ? (isDe ? 'Sende…' : 'Sending…') : isDe ? 'Antwort senden' : 'Send answer'}
            </button>
          </div>
        </div>
      )}
      {!l.has_open_query && l.client_answer_at && l.status !== 'DONE' && (
        <div style={{ background: C.greenBg, border: `1px solid ${C.greenBorder}`, borderRadius: 14, padding: 12, fontSize: 13.5 }}>
          <div style={{ fontWeight: 800, color: C.green }}>{isDe ? 'Ihre Antwort wurde gesendet' : 'Your answer was sent'} ({fmtDmy(l.client_answer_at)})</div>
          {l.client_answer && <div style={{ marginTop: 4 }}>{l.client_answer}</div>}
          {l.client_answer_filename && <div style={{ marginTop: 2, color: C.text2 }}>📎 {l.client_answer_filename}</div>}
        </div>
      )}

      {/* New -> In progress -> Done */}
      <div style={{ display: 'flex', justifyContent: 'space-around' }}>
        {steps.map((s, i) => (
          <div key={s} style={{ textAlign: 'center' }}>
            <div style={{ width: 14, height: 14, borderRadius: 999, margin: '0 auto 4px', background: l.status_index >= i ? '#22c55e' : '#cbd5e1' }} />
            <div style={{ fontSize: 12.5, fontWeight: l.status_index >= i ? 800 : 500, color: l.status_index >= i ? C.text : C.text2 }}>{s}</div>
          </div>
        ))}
      </div>

      {l.fintax_reply && (
        <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: 14, padding: 14 }}>
          <div style={{ color: '#1d4ed8', fontWeight: 800, fontSize: 13 }}>{isDe ? 'Antwort von FinTax' : 'Reply from FinTax'}</div>
          <div style={{ marginTop: 4, fontSize: 14.5 }}>{l.fintax_reply}</div>
        </div>
      )}

      {l.amount_to_pay ? (
        <div style={{ ...card, padding: '4px 16px' }}>
          {row(isDe ? 'Zu zahlen' : 'To pay', fmtEur(l.amount_to_pay, isDe))}
          {row(isDe ? 'Fällig am' : 'Due on', fmtDmy(l.due_date || l.deadline || ''))}
          <div style={{ padding: '10px 0', borderTop: `1px solid ${C.border}` }}>
            {l.is_paid ? (
              <div style={{ background: C.greenBg, color: C.green, fontWeight: 800, borderRadius: 10, padding: '10px 12px' }}>✓ {isDe ? 'Bezahlt' : 'Paid'}</div>
            ) : (
              <button type="button" style={{ ...btnPrimary, width: '100%' }} disabled={paying} onClick={markPaid}>
                {paying ? (isDe ? 'Wird gespeichert…' : 'Saving…') : isDe ? 'Als bezahlt markieren' : 'Mark as paid'}
              </button>
            )}
          </div>
        </div>
      ) : null}

      <div style={{ ...card, padding: '4px 16px' }}>
        {row(isDe ? 'Datum des Briefs' : 'Date of letter', fmtDmy(l.letter_date || ''))}
        {row(isDe ? 'Erhalten am' : 'When did you receive the letter', fmtDmy(l.received_date || ''))}
        {row(isDe ? 'Aktenzeichen / Steuernummer' : 'Reference / tax number', l.reference_no || '')}
        {row(
          isDe ? 'Frist' : 'Deadline',
          l.deadline ? `${fmtDmy(l.deadline)}${l.deadline_source === 'objection_rule' ? (isDe ? ' (Einspruchsfrist)' : ' (objection period)') : ''}` : ''
        )}
        {row(isDe ? 'Was sollen wir tun' : 'What should we do', reqLabel(l.what_to_do, isDe))}
      </div>

      {l.document_id && (
        <button type="button" onClick={viewDoc} style={{ ...btnPrimary, background: C.greenBg, color: C.green, border: `1px solid ${C.greenBorder}` }}>
          📄 {isDe ? 'Dokument ansehen' : 'View document'}
        </button>
      )}
      {l.status !== 'DONE' && l.days_left !== null && (
        <span style={{ alignSelf: 'flex-start', background: daysColor(l.days_left).bg, color: daysColor(l.days_left).fg, borderRadius: 8, padding: '4px 10px', fontWeight: 800, fontSize: 12.5 }}>
          {daysText(l.days_left, isDe)}
        </span>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* List screen                                                         */
/* ------------------------------------------------------------------ */
export function ClientCorrespondenceModule({
  isDe,
  clientId,
  onTitleChange,
}: {
  isDe: boolean;
  clientId: string;
  onTitleChange: (title: string | null, subtitle?: string) => void;
}) {
  const [letters, setLetters] = useState<Letter[] | null>(null);
  const [mode, setMode] = useState<'list' | 'upload' | 'detail'>('list');
  const [openId, setOpenId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [cat, setCat] = useState<string>('all');

  const load = useCallback(async () => {
    const data = await apiGet<Letter[]>(`/correspondence?client_id=${encodeURIComponent(clientId)}`);
    setLetters(Array.isArray(data) ? data : []);
  }, [clientId]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (mode === 'upload') onTitleChange(isDe ? 'Brief hochladen' : 'Upload letter');
    else if (mode === 'detail') onTitleChange(isDe ? 'Schriftverkehr' : 'Correspondence', isDe ? 'Brief' : 'Letter');
    else onTitleChange(null);
  }, [mode, isDe, onTitleChange]);

  if (letters === null) return <div style={{ ...card, textAlign: 'center', color: C.text2 }}>{isDe ? 'Lade…' : 'Loading…'}</div>;

  if (mode === 'upload') {
    return (
      <UploadLetter
        isDe={isDe}
        clientId={clientId}
        onCancel={() => setMode('list')}
        onDone={() => {
          setMode('list');
          load();
        }}
      />
    );
  }

  const current = letters.find((l) => l.id === openId) || null;
  if (mode === 'detail' && current) {
    return (
      <div>
        <button type="button" style={{ ...btnSmall, marginBottom: 12 }} onClick={() => { setMode('list'); load(); }}>
          ← {isDe ? 'Alle Briefe' : 'All letters'}
        </button>
        <LetterDetail
          isDe={isDe}
          letter={current}
          onChanged={(upd) => {
            if (upd && upd.id) setLetters((list) => (list || []).map((x) => (x.id === upd.id ? upd : x)));
            else load();
          }}
        />
      </div>
    );
  }

  const open = letters.filter((l) => l.status !== 'DONE');
  const knownCats = CATEGORIES.filter((c) => c.key !== '__other').map((c) => c.key);
  const archive = letters.filter((l) => {
    if (l.status !== 'DONE') return false;
    if (cat !== 'all') {
      if (cat === '__other' ? knownCats.includes(l.sender_category) : l.sender_category !== cat) return false;
    }
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return `${l.letter_type} ${l.sender_name || ''} ${l.sender_category} ${l.reference_no || ''}`.toLowerCase().includes(q);
  });
  // Action needed: queries from FinTax first, then unpaid amounts, then deadlines
  const action = open
    .filter((l) => l.has_open_query || (l.amount_to_pay && !l.is_paid) || (l.days_left !== null && l.days_left <= 14))
    .sort((a, b) => Number(b.has_open_query) - Number(a.has_open_query) || (a.days_left ?? 9999) - (b.days_left ?? 9999));

  const openLetter = (l: Letter) => {
    setOpenId(l.id);
    setMode('detail');
  };

  const letterRow = (l: Letter, archived: boolean) => {
    const dc = daysColor(l.days_left);
    return (
      <button key={l.id} type="button" onClick={() => openLetter(l)} style={{ width: '100%', background: 'none', border: 'none', borderTop: `1px solid ${C.border}`, padding: '14px 4px', display: 'flex', gap: 12, cursor: 'pointer', textAlign: 'left' }}>
        <div style={{ width: 42, height: 42, borderRadius: 12, background: '#f1f5f9', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 900, fontSize: 12.5, color: C.text }}>{l.initials || 'FA'}</div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 800, fontSize: 15, color: C.text }}>{l.letter_type}</div>
          <div style={{ fontSize: 13, color: C.text2 }}>
            {catLabel(l, isDe)} · {fmtDmy(l.letter_date || l.received_date || '')}
          </div>
          {l.amount_to_pay ? (
            <div style={{ fontSize: 13, color: C.text2 }}>
              {isDe ? 'Zu zahlen' : 'To pay'}: {fmtEur(l.amount_to_pay, isDe)}
              {l.is_paid ? (isDe ? ' · Bezahlt' : ' · Paid') : ''}
            </div>
          ) : null}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
          {!archived && l.days_left !== null && (
            <span style={{ background: dc.bg, color: dc.fg, borderRadius: 8, padding: '3px 8px', fontWeight: 800, fontSize: 12 }}>{daysText(l.days_left, isDe)}</span>
          )}
          <span
            style={{
              background: l.status === 'DONE' ? C.greenBg : l.status === 'QUERY' ? C.redBg : l.status === 'IN_PROGRESS' ? '#dbeafe' : '#f1f5f9',
              color: l.status === 'DONE' ? C.green : l.status === 'QUERY' ? C.red : l.status === 'IN_PROGRESS' ? '#1d4ed8' : C.text2,
              borderRadius: 8,
              padding: '3px 8px',
              fontWeight: 800,
              fontSize: 12,
            }}
          >
            {l.status === 'QUERY' ? (isDe ? 'Rückfrage' : 'Query') : isDe ? l.status_label_de : l.status_label_en}
          </span>
        </div>
      </button>
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {action.length > 0 && (
        <div style={{ ...card, borderColor: C.redBorder }}>
          <div style={{ fontWeight: 900, color: C.red, marginBottom: 6 }}>
            {isDe ? 'Handlung nötig' : 'Action needed'} ({action.length})
          </div>
          {action.map((l) => (
            <button key={l.id} type="button" onClick={() => openLetter(l)} style={{ width: '100%', background: 'none', border: 'none', padding: '8px 0', display: 'flex', gap: 10, alignItems: 'flex-start', cursor: 'pointer', textAlign: 'left' }}>
              <span style={{ width: 9, height: 9, borderRadius: 99, marginTop: 6, background: l.has_open_query ? C.red : l.amount_to_pay && !l.is_paid ? '#d97706' : C.red }} />
              <div>
                <div style={{ fontWeight: 800, fontSize: 14 }}>{l.letter_type}</div>
                <div style={{ fontSize: 12.5, color: C.text2 }}>
                  {l.has_open_query
                    ? isDe ? 'Rückfrage von FinTax – bitte antworten' : 'Query from FinTax – please answer'
                    : l.amount_to_pay && !l.is_paid
                      ? `${isDe ? 'Bitte zahlen' : 'Please pay'}: ${fmtEur(l.amount_to_pay, isDe)} ${isDe ? 'bis' : 'by'} ${fmtDmy(l.due_date || l.deadline || '')}`
                      : `${isDe ? 'Frist' : 'Deadline'}: ${fmtDmy(l.deadline || '')} · ${daysText(l.days_left, isDe)}`}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}

      <button type="button" onClick={() => setMode('upload')} style={{ ...card, border: `1.5px solid #10b981`, display: 'flex', alignItems: 'center', gap: 14, cursor: 'pointer', textAlign: 'left' }}>
        <div style={{ width: 52, height: 52, borderRadius: 14, background: '#34d399', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 24 }}>📷</div>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 900, fontSize: 17 }}>{isDe ? 'Brief hochladen' : 'Upload letter'}</div>
          <div style={{ fontSize: 13.5, color: C.text2 }}>
            {isDe ? 'Foto machen – wir lesen Absender, Frist und Betrag' : 'Take a photo, we read sender, deadline and amount'}
          </div>
        </div>
        <span style={{ fontSize: 22, color: C.text2 }}>›</span>
      </button>

      <div>
        <div style={{ fontWeight: 800, color: C.text2, marginBottom: 8 }}>{isDe ? 'Offene Briefe' : 'Open letters'}</div>
        <div style={{ ...card, padding: '0 12px' }}>
          {open.length === 0 ? (
            <div style={{ padding: 16, color: C.text2, textAlign: 'center' }}>{isDe ? 'Keine offenen Briefe.' : 'No open letters.'}</div>
          ) : (
            open.map((l) => letterRow(l, false))
          )}
        </div>
      </div>

      <div>
        <div style={{ fontWeight: 800, color: C.text2, marginBottom: 8 }}>{isDe ? 'Archiv' : 'Archive'}</div>
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={isDe ? 'Suche: Absender, Aktenzeichen, Betreff' : 'Search: sender, reference, subject'} style={{ ...inputStyle, marginBottom: 10 }} />
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
          {[{ key: 'all', de: 'Alle', en: 'All' }, ...CATEGORIES].map((c) => (
            <button key={c.key} type="button" onClick={() => setCat(c.key)} style={{ ...btnSmall, background: cat === c.key ? C.primary : '#fff', color: cat === c.key ? '#fff' : C.text2 }}>
              {isDe ? c.de : c.en}
            </button>
          ))}
        </div>
        <div style={{ ...card, padding: '0 12px' }}>
          {archive.length === 0 ? (
            <div style={{ padding: 16, color: C.text2, textAlign: 'center' }}>{isDe ? 'Keine Briefe im Archiv.' : 'No letters in the archive.'}</div>
          ) : (
            archive.map((l) => letterRow(l, true))
          )}
        </div>
      </div>
    </div>
  );
}
