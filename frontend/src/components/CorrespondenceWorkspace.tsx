import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Mail,
  Bell,
  Upload,
  Search,
  Eye,
  CheckCircle2,
  Download,
  RefreshCw,
  Send,
  X,
  FileText,
} from 'lucide-react';
import type { Language } from '../translations';
import { openAuthenticatedFileInNewTab } from '../utils/authFile';

export interface CorrespondenceItem {
  id: string;
  client_id: string;
  document_id: string;
  letter_type: string;
  sender: string;
  sender_category: string;
  initials: string;
  reference_no?: string;
  letter_date?: string;
  received_date?: string;
  deadline?: string;
  what_to_do: string;
  status: 'NEW' | 'IN_PROGRESS' | 'DONE';
  fintax_reply?: string | null;
  amount_to_pay?: number | null;
  due_date?: string | null;
  is_paid: boolean;
  original_filename?: string;
}

interface Props {
  apiBase: string;
  lang: Language;
  clientId: string;
  clientName?: string;
  token: string | null;
  mode: 'CLIENT' | 'ADMIN';
  onError: (msg: string) => void;
  onSuccess: (msg: string) => void;
}

function formatDmy(iso?: string | null): string {
  if (!iso) return '—';
  const s = String(iso).split('T')[0];
  const parts = s.split('-');
  if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]}`;
  return s;
}

function formatEur(val?: number | null): string {
  if (val === null || val === undefined || !(Number(val) > 0)) return '';
  return `${Number(val).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
}

function daysUntil(iso?: string | null): number | null {
  if (!iso) return null;
  const s = String(iso).split('T')[0];
  const dt = new Date(`${s}T00:00:00`);
  if (Number.isNaN(dt.getTime())) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((dt.getTime() - today.getTime()) / 86400000);
}

export const CorrespondenceWorkspace: React.FC<Props> = ({
  apiBase,
  lang,
  clientId,
  clientName,
  token,
  mode,
  onError,
  onSuccess,
}) => {
  const isDe = lang === 'de';
  const [letters, setLetters] = useState<CorrespondenceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedLetter, setSelectedLetter] = useState<CorrespondenceItem | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<number>(0); // 0: All, 1: Tax office, 2: Health insurer, 3: BG, 4: City

  // Upload modal state
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadWhatToDo, setUploadWhatToDo] = useState('Please reply');
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Admin reply / status editing state
  const [editStatus, setEditStatus] = useState<'NEW' | 'IN_PROGRESS' | 'DONE'>('NEW');
  const [editReply, setEditReply] = useState('');
  const [editAmount, setEditAmount] = useState('');
  const [editDueDate, setEditDueDate] = useState('');
  const [savingAdmin, setSavingAdmin] = useState(false);
  const [markingPaid, setMarkingPaid] = useState(false);

  const authHeaders = useMemo(() => {
    const h: Record<string, string> = {};
    if (token) h['Authorization'] = `Bearer ${token}`;
    return h;
  }, [token]);

  const loadLetters = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/correspondence?client_id=${encodeURIComponent(clientId)}`, {
        headers: authHeaders,
      });
      if (res.ok) {
        const data = await res.json();
        const arr: CorrespondenceItem[] = Array.isArray(data) ? data : [];
        setLetters(arr);
        if (selectedLetter) {
          const updated = arr.find((x) => x.id === selectedLetter.id);
          if (updated) selectLetterForDetail(updated);
        }
      }
    } catch (err: any) {
      onError(err?.message || 'Failed to load correspondence.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLetters();
  }, [clientId]);

  const selectLetterForDetail = (item: CorrespondenceItem) => {
    setSelectedLetter(item);
    setEditStatus(item.status || 'NEW');
    setEditReply(item.fintax_reply || '');
    setEditAmount(item.amount_to_pay ? String(item.amount_to_pay) : '');
    setEditDueDate(item.due_date ? String(item.due_date).split('T')[0] : item.deadline ? String(item.deadline).split('T')[0] : '');
  };

  const handleUploadLetter = async () => {
    if (!uploadFile) {
      onError(isDe ? 'Bitte Foto oder PDF auswählen.' : 'Please choose a photo or PDF file.');
      return;
    }
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('letter', uploadFile);
      fd.append('client_id', clientId);
      fd.append('what_to_do', uploadWhatToDo);
      const res = await fetch(`${apiBase}/correspondence/upload`, {
        method: 'POST',
        headers: authHeaders,
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Upload failed');
      }
      onSuccess(isDe ? 'Brief erfolgreich ausgelesen und gespeichert!' : 'Letter read and saved successfully!');
      setShowUploadModal(false);
      setUploadFile(null);
      await loadLetters();
      if (data?.correspondence) {
        selectLetterForDetail(data.correspondence);
      }
    } catch (err: any) {
      onError(err?.message || 'Failed to upload letter.');
    } finally {
      setUploading(false);
    }
  };

  const handleMarkAsPaid = async (item: CorrespondenceItem) => {
    setMarkingPaid(true);
    try {
      const res = await fetch(`${apiBase}/correspondence/${encodeURIComponent(item.id)}/mark-paid`, {
        method: 'PUT',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_paid: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to mark as paid');
      onSuccess(isDe ? 'Als bezahlt markiert!' : 'Marked as paid!');
      await loadLetters();
    } catch (err: any) {
      onError(err?.message || 'Failed to mark as paid.');
    } finally {
      setMarkingPaid(false);
    }
  };

  const handleSaveAdminUpdate = async () => {
    if (!selectedLetter) return;
    setSavingAdmin(true);
    try {
      const parsedAmt = editAmount.trim() ? parseFloat(editAmount.replace(',', '.')) : null;
      const res = await fetch(`${apiBase}/correspondence/${encodeURIComponent(selectedLetter.id)}`, {
        method: 'PUT',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: editStatus,
          fintax_reply: editReply.trim() || null,
          amount_to_pay: parsedAmt && !Number.isNaN(parsedAmt) ? parsedAmt : null,
          due_date: editDueDate || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Update failed');
      onSuccess(isDe ? 'Antwort & Status gespeichert.' : 'Reply & status saved.');
      await loadLetters();
    } catch (err: any) {
      onError(err?.message || 'Failed to save update.');
    } finally {
      setSavingAdmin(false);
    }
  };

  const handleDownloadCsv = () => {
    const headers = ['Subject', 'Sender', 'Reference', 'Letter Date', 'Deadline', 'What To Do', 'Status', 'Amount (EUR)', 'Paid', 'FinTax Reply'];
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = letters.map((l) => [
      l.letter_type,
      l.sender_category || l.sender,
      l.reference_no || '',
      l.letter_date || '',
      l.deadline || '',
      l.what_to_do,
      l.status,
      l.amount_to_pay ?? '',
      l.is_paid ? 'Yes' : 'No',
      l.fintax_reply || '',
    ]);
    const csv = [headers.map(esc).join(';'), ...rows.map((r) => r.map(esc).join(';'))].join('\r\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Correspondence_${clientName || clientId}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  const openLetters = useMemo(() => letters.filter((l) => l.status !== 'DONE'), [letters]);

  const archiveLetters = useMemo(() => {
    return letters.filter((l) => {
      if (l.status !== 'DONE') return false;
      if (categoryFilter !== 0) {
        const cat = `${l.sender_category} ${l.sender} ${l.initials}`.toLowerCase();
        if (categoryFilter === 1 && !(cat.includes('tax') || cat.includes('finanzamt') || cat.includes('fa'))) return false;
        if (categoryFilter === 2 && !(cat.includes('health') || cat.includes('kranken') || cat.includes('kk'))) return false;
        if (categoryFilter === 3 && !(cat.includes('employer') || cat.includes('berufsgenossenschaft') || cat.includes('bg'))) return false;
        if (categoryFilter === 4 && !(cat.includes('city') || cat.includes('municipality') || cat.includes('stadt') || cat.includes('st'))) return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const hay = `${l.letter_type} ${l.sender} ${l.reference_no || ''}`.toLowerCase();
        return hay.includes(q);
      }
      return true;
    });
  }, [letters, categoryFilter, searchQuery]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      {/* Header Toolbar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <div style={{
            width: '40px',
            height: '40px',
            borderRadius: '0.75rem',
            background: '#ecfdf5',
            color: '#059669',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}>
            <Mail size={20} />
          </div>
          <div>
            <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800, color: '#0f172a' }}>
              {isDe ? 'Schriftverkehr & Behördenbriefe' : 'Correspondence & Official Letters'}
            </h3>
            <div style={{ fontSize: '0.8rem', color: '#64748b' }}>
              {isDe
                ? 'Finanzamt, Krankenkasse, Berufsgenossenschaft & Stadt/Gemeinde'
                : 'Tax office, Health insurer, Employers’ liability & City/municipality'}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => setShowUploadModal(true)}
            style={{
              background: '#10b981',
              color: '#ffffff',
              border: 'none',
              padding: '0.55rem 1rem',
              borderRadius: '0.625rem',
              fontSize: '0.825rem',
              fontWeight: 800,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.4rem',
            }}
          >
            <Upload size={15} />
            {isDe ? 'Brief hochladen (OCR)' : 'Upload letter'}
          </button>
          <button
            type="button"
            onClick={handleDownloadCsv}
            disabled={letters.length === 0}
            style={{
              background: '#eff6ff',
              color: '#1d4ed8',
              border: '1px solid #bfdbfe',
              padding: '0.55rem 0.9rem',
              borderRadius: '0.625rem',
              fontSize: '0.825rem',
              fontWeight: 700,
              cursor: letters.length === 0 ? 'not-allowed' : 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.4rem',
            }}
          >
            <Download size={15} />
            CSV
          </button>
          <button
            type="button"
            onClick={loadLetters}
            style={{
              background: '#f8fafc',
              border: '1px solid #cbd5e1',
              borderRadius: '0.625rem',
              padding: '0.55rem 0.7rem',
              cursor: 'pointer',
              color: '#475569',
              display: 'inline-flex',
              alignItems: 'center',
            }}
          >
            <RefreshCw size={15} />
          </button>
        </div>
      </div>

      {/* Action Needed Banner */}
      {openLetters.length > 0 && (
        <div style={{
          borderRadius: '1rem',
          border: '1.5px solid #991b1b',
          overflow: 'hidden',
          background: '#ffffff',
        }}>
          <div style={{
            background: '#7f1d1d',
            color: '#ffffff',
            padding: '0.75rem 1.1rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', fontWeight: 800, fontSize: '0.925rem' }}>
              <Bell size={18} />
              {isDe ? 'Aktion erforderlich' : 'Action needed'}
            </div>
            <span style={{
              background: '#ef4444',
              color: '#ffffff',
              borderRadius: '9999px',
              padding: '0.1rem 0.55rem',
              fontSize: '0.75rem',
              fontWeight: 900,
            }}>
              {openLetters.length}
            </span>
          </div>
          {openLetters.map((l, idx) => {
            const days = daysUntil(l.deadline);
            const amt = formatEur(l.amount_to_pay);
            const sub =
              amt && !l.is_paid
                ? `${isDe ? 'Bitte zahlen' : 'Please pay'}: ${amt} ${isDe ? 'bis' : 'by'} ${formatDmy(l.due_date || l.deadline)}`
                : `${isDe ? 'Frist' : 'Deadline'}: ${formatDmy(l.deadline)}${days !== null ? ` • ${Math.max(0, days)} ${isDe ? 'Tage übrig' : 'days left'}` : ''}`;
            return (
              <div
                key={l.id}
                onClick={() => selectLetterForDetail(l)}
                style={{
                  padding: '0.8rem 1.1rem',
                  borderTop: idx > 0 ? '1px solid #e2e8f0' : 'none',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  cursor: 'pointer',
                  background: selectedLetter?.id === l.id ? '#fef2f2' : '#ffffff',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                  <span style={{
                    width: '10px',
                    height: '10px',
                    borderRadius: '50%',
                    background: amt && !l.is_paid ? '#d97706' : '#dc2626',
                    display: 'inline-block',
                  }} />
                  <div>
                    <div style={{ fontWeight: 800, color: '#0f172a', fontSize: '0.9rem' }}>{l.letter_type}</div>
                    <div style={{ fontSize: '0.78rem', color: '#64748b' }}>{sub}</div>
                  </div>
                </div>
                <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#2563eb' }}>
                  {isDe ? 'Details →' : 'Details →'}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {/* Main 2-Column Layout: Left = Open Letters + Archive, Right = Selected Letter Detail */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: selectedLetter ? 'minmax(300px, 1.1fr) minmax(320px, 1fr)' : '1fr',
        gap: '1.25rem',
        alignItems: 'start',
      }}>
        {/* LEFT COLUMN */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          {/* Open Letters */}
          <div>
            <div style={{ fontSize: '0.95rem', fontWeight: 800, color: '#0f172a', marginBottom: '0.65rem' }}>
              {isDe ? 'Offene Briefe' : 'Open letters'}
            </div>
            {loading ? (
              <div style={{ padding: '1.5rem', color: '#64748b' }}>{isDe ? 'Wird geladen…' : 'Loading…'}</div>
            ) : openLetters.length === 0 ? (
              <div style={{ padding: '1.25rem', background: '#f8fafc', borderRadius: '0.75rem', border: '1px dashed #cbd5e1', color: '#64748b', fontSize: '0.85rem' }}>
                {isDe ? 'Keine offenen Briefe.' : 'No open letters.'}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                {openLetters.map((l) => {
                  const days = daysUntil(l.deadline);
                  const amt = formatEur(l.amount_to_pay);
                  const isInProg = l.status === 'IN_PROGRESS';
                  return (
                    <div
                      key={l.id}
                      onClick={() => selectLetterForDetail(l)}
                      style={{
                        padding: '0.95rem 1.1rem',
                        borderRadius: '0.875rem',
                        border: selectedLetter?.id === l.id ? '2px solid #2563eb' : '1px solid #e2e8f0',
                        background: '#ffffff',
                        cursor: 'pointer',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'flex-start',
                        gap: '0.75rem',
                      }}
                    >
                      <div style={{ display: 'flex', gap: '0.85rem', alignItems: 'flex-start' }}>
                        <div style={{
                          width: '40px',
                          height: '40px',
                          borderRadius: '0.75rem',
                          background: '#1e293b',
                          color: '#ffffff',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontWeight: 900,
                          fontSize: '0.85rem',
                          flexShrink: 0,
                        }}>
                          {l.initials || 'FA'}
                        </div>
                        <div>
                          <div style={{ fontWeight: 800, color: '#0f172a', fontSize: '0.925rem' }}>{l.letter_type}</div>
                          <div style={{ fontSize: '0.78rem', color: '#64748b', marginTop: '0.15rem' }}>
                            {l.sender_category || l.sender} • {formatDmy(l.letter_date)}
                          </div>
                          {amt && (
                            <div style={{ fontSize: '0.8rem', fontWeight: 800, color: '#0f172a', marginTop: '0.25rem' }}>
                              {isDe ? 'Zu zahlen: ' : 'To pay: '}
                              {amt}
                            </div>
                          )}
                        </div>
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '0.35rem', flexShrink: 0 }}>
                        {days !== null && (
                          <span style={{
                            background: days <= 7 ? '#fef2f2' : '#fffbeb',
                            color: days <= 7 ? '#dc2626' : '#d97706',
                            border: `1px solid ${days <= 7 ? '#fecaca' : '#fde68a'}`,
                            padding: '0.15rem 0.5rem',
                            borderRadius: '0.375rem',
                            fontSize: '0.72rem',
                            fontWeight: 800,
                          }}>
                            {Math.max(0, days)} {isDe ? 'Tage übrig' : 'days left'}
                          </span>
                        )}
                        <span style={{
                          background: isInProg ? '#eff6ff' : '#f1f5f9',
                          color: isInProg ? '#1d4ed8' : '#334155',
                          padding: '0.15rem 0.5rem',
                          borderRadius: '0.375rem',
                          fontSize: '0.72rem',
                          fontWeight: 800,
                        }}>
                          {isInProg ? (isDe ? 'In Bearbeitung' : 'In progress') : (isDe ? 'Neu' : 'New')}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Archive */}
          <div>
            <div style={{ fontSize: '0.95rem', fontWeight: 800, color: '#0f172a', marginBottom: '0.65rem' }}>
              {isDe ? 'Archiv' : 'Archive'}
            </div>
            <div style={{ position: 'relative', marginBottom: '0.65rem' }}>
              <Search size={15} color="#94a3b8" style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)' }} />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={isDe ? 'Suchen: Absender, Aktenzeichen, Betreff' : 'Search: sender, reference, subject'}
                style={{
                  width: '100%',
                  padding: '0.55rem 0.75rem 0.55rem 2.1rem',
                  borderRadius: '0.625rem',
                  border: '1px solid #cbd5e1',
                  fontSize: '0.825rem',
                  boxSizing: 'border-box',
                }}
              />
            </div>

            <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', marginBottom: '0.75rem' }}>
              {[
                { idx: 0, label: isDe ? 'Alle' : 'All' },
                { idx: 1, label: isDe ? 'Finanzamt' : 'Tax office' },
                { idx: 2, label: isDe ? 'Krankenkasse' : 'Health insurer' },
                { idx: 3, label: isDe ? 'Berufsgenossenschaft' : 'Employers’ liability insurance' },
                { idx: 4, label: isDe ? 'Stadt / Gemeinde' : 'City / municipality' },
              ].map((pill) => (
                <button
                  key={pill.idx}
                  type="button"
                  onClick={() => setCategoryFilter(pill.idx)}
                  style={{
                    padding: '0.35rem 0.75rem',
                    borderRadius: '9999px',
                    border: categoryFilter === pill.idx ? '1px solid #0f172a' : '1px solid #cbd5e1',
                    background: categoryFilter === pill.idx ? '#0f172a' : '#ffffff',
                    color: categoryFilter === pill.idx ? '#ffffff' : '#334155',
                    fontSize: '0.75rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {pill.label}
                </button>
              ))}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
              {archiveLetters.map((l) => {
                const amt = formatEur(l.amount_to_pay);
                return (
                  <div
                    key={l.id}
                    onClick={() => selectLetterForDetail(l)}
                    style={{
                      padding: '0.85rem 1.05rem',
                      borderRadius: '0.875rem',
                      border: selectedLetter?.id === l.id ? '2px solid #2563eb' : '1px solid #e2e8f0',
                      background: '#ffffff',
                      cursor: 'pointer',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '0.75rem',
                    }}
                  >
                    <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
                      <div style={{
                        width: '38px',
                        height: '38px',
                        borderRadius: '0.65rem',
                        background: '#334155',
                        color: '#ffffff',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontWeight: 800,
                        fontSize: '0.8rem',
                      }}>
                        {l.initials || 'FA'}
                      </div>
                      <div>
                        <div style={{ fontWeight: 800, color: '#0f172a', fontSize: '0.88rem' }}>{l.letter_type}</div>
                        <div style={{ fontSize: '0.75rem', color: '#64748b' }}>
                          {l.sender_category || l.sender} • {formatDmy(l.letter_date)}
                        </div>
                        {amt && (
                          <div style={{ fontSize: '0.76rem', fontWeight: 700, color: '#475569' }}>
                            {isDe ? 'Zu zahlen: ' : 'To pay: '}
                            {amt} {l.is_paid ? (isDe ? '• Bezahlt' : '• Paid') : ''}
                          </div>
                        )}
                      </div>
                    </div>
                    <span style={{
                      background: '#dcfce7',
                      color: '#15803d',
                      padding: '0.2rem 0.55rem',
                      borderRadius: '0.375rem',
                      fontSize: '0.72rem',
                      fontWeight: 800,
                    }}>
                      {isDe ? 'Erledigt' : 'Done'}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: SELECTED LETTER DETAIL */}
        {selectedLetter && (
          <div style={{
            background: '#ffffff',
            borderRadius: '1rem',
            border: '1.5px solid #cbd5e1',
            padding: '1.25rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '1rem',
            boxShadow: '0 4px 12px rgba(15,23,42,0.05)',
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div>
                <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#64748b' }}>
                  {selectedLetter.sender_category || selectedLetter.sender}
                </div>
                <h4 style={{ margin: '0.15rem 0 0 0', fontSize: '1.15rem', fontWeight: 900, color: '#0f172a' }}>
                  {selectedLetter.letter_type}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setSelectedLetter(null)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748b' }}
              >
                <X size={18} />
              </button>
            </div>

            {/* Status Stepper (New -> In progress -> Done) */}
            <div style={{
              display: 'flex',
              justifyContent: 'space-around',
              padding: '0.85rem',
              background: '#f8fafc',
              borderRadius: '0.75rem',
              border: '1px solid #e2e8f0',
            }}>
              {[
                { key: 'NEW', label: isDe ? 'Neu' : 'New', active: true },
                { key: 'IN_PROGRESS', label: isDe ? 'In Bearbeitung' : 'In progress', active: selectedLetter.status === 'IN_PROGRESS' || selectedLetter.status === 'DONE' },
                { key: 'DONE', label: isDe ? 'Erledigt' : 'Done', active: selectedLetter.status === 'DONE' },
              ].map((st) => (
                <div key={st.key} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.3rem' }}>
                  <span style={{
                    width: '12px',
                    height: '12px',
                    borderRadius: '50%',
                    background: st.active ? '#10b981' : '#cbd5e1',
                  }} />
                  <span style={{ fontSize: '0.75rem', fontWeight: st.active ? 800 : 600, color: st.active ? '#0f172a' : '#64748b' }}>
                    {st.label}
                  </span>
                </div>
              ))}
            </div>

            {/* Blue Box: Reply from FinTax */}
            {selectedLetter.fintax_reply && (
              <div style={{
                background: '#1e293b',
                color: '#ffffff',
                padding: '0.95rem 1.1rem',
                borderRadius: '0.75rem',
                border: '1px solid #3b82f6',
              }}>
                <div style={{ fontSize: '0.75rem', fontWeight: 800, color: '#60a5fa', marginBottom: '0.25rem' }}>
                  {isDe ? 'Antwort von FinTax' : 'Reply from FinTax'}
                </div>
                <div style={{ fontSize: '0.85rem', lineHeight: 1.4 }}>
                  {selectedLetter.fintax_reply}
                </div>
              </div>
            )}

            {/* Payable Box + Mark as Paid */}
            {selectedLetter.amount_to_pay && selectedLetter.amount_to_pay > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                <div style={{
                  border: '1px solid #e2e8f0',
                  borderRadius: '0.75rem',
                  padding: '0.8rem 1rem',
                  background: '#f8fafc',
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.84rem', marginBottom: '0.45rem' }}>
                    <span style={{ color: '#64748b', fontWeight: 600 }}>{isDe ? 'Zu zahlen' : 'To pay'}</span>
                    <span style={{ color: '#0f172a', fontWeight: 800 }}>{formatEur(selectedLetter.amount_to_pay)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.84rem' }}>
                    <span style={{ color: '#64748b', fontWeight: 600 }}>{isDe ? 'Fällig am' : 'Due on'}</span>
                    <span style={{ color: '#0f172a', fontWeight: 800 }}>{formatDmy(selectedLetter.due_date || selectedLetter.deadline)}</span>
                  </div>
                </div>

                {selectedLetter.is_paid ? (
                  <div style={{
                    background: '#dcfce7',
                    color: '#15803d',
                    padding: '0.65rem 1rem',
                    borderRadius: '0.625rem',
                    fontWeight: 800,
                    fontSize: '0.85rem',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.4rem',
                  }}>
                    <CheckCircle2 size={16} />
                    {isDe ? 'Bezahlt' : 'Paid'}
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={markingPaid}
                    onClick={() => handleMarkAsPaid(selectedLetter)}
                    style={{
                      background: '#10b981',
                      color: '#ffffff',
                      border: 'none',
                      padding: '0.75rem',
                      borderRadius: '0.65rem',
                      fontWeight: 800,
                      fontSize: '0.875rem',
                      cursor: 'pointer',
                    }}
                  >
                    {markingPaid ? (isDe ? 'Wird gespeichert…' : 'Saving…') : (isDe ? 'Als bezahlt markieren' : 'Mark as paid')}
                  </button>
                )}
              </div>
            )}

            {/* Letter Metadata Table */}
            <div style={{
              border: '1px solid #e2e8f0',
              borderRadius: '0.75rem',
              padding: '0.85rem 1rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.55rem',
              fontSize: '0.83rem',
            }}>
              {[
                { label: isDe ? 'Datum des Briefs' : 'Date of letter', val: formatDmy(selectedLetter.letter_date) },
                { label: isDe ? 'Erhalten am' : 'When did you receive the letter', val: formatDmy(selectedLetter.received_date) },
                { label: isDe ? 'Aktenzeichen / Steuer-ID' : 'Reference / tax number', val: selectedLetter.reference_no || '—' },
                { label: isDe ? 'Frist' : 'Deadline', val: formatDmy(selectedLetter.deadline) },
                { label: isDe ? 'Was zu tun ist' : 'What should we do', val: selectedLetter.what_to_do },
              ].map((r) => (
                <div key={r.label} style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #f1f5f9', paddingBottom: '0.4rem' }}>
                  <span style={{ color: '#64748b', fontWeight: 600 }}>{r.label}</span>
                  <span style={{ color: '#0f172a', fontWeight: 800 }}>{r.val}</span>
                </div>
              ))}
            </div>

            {/* View Original Document Button */}
            <button
              type="button"
              onClick={async () => {
                if (selectedLetter.document_id && !selectedLetter.document_id.startsWith(`doc_${clientId}_`)) {
                  try {
                    await openAuthenticatedFileInNewTab(`${apiBase}/documents/${selectedLetter.document_id}/view`);
                    return;
                  } catch {
                    // fallback below
                  }
                }
                onSuccess(`${selectedLetter.letter_type} (${selectedLetter.reference_no || 'Ref'})`);
              }}
              style={{
                background: '#ffffff',
                color: '#059669',
                border: '1.5px solid #10b981',
                padding: '0.7rem',
                borderRadius: '0.65rem',
                fontWeight: 800,
                fontSize: '0.85rem',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '0.45rem',
              }}
            >
              <Eye size={16} />
              {isDe ? 'Dokument ansehen' : 'View document'}
            </button>

            {/* ADMIN / ADVISOR CONTROLS: Update Status & FinTax Reply */}
            {mode === 'ADMIN' && (
              <div style={{
                marginTop: '0.5rem',
                paddingTop: '0.85rem',
                borderTop: '1.5px dashed #cbd5e1',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.65rem',
              }}>
                <div style={{ fontSize: '0.8rem', fontWeight: 800, color: '#1d4ed8', textTransform: 'uppercase' }}>
                  {isDe ? 'Kanzlei-Antwort & Status bearbeiten' : 'Advisor Reply & Status Control'}
                </div>
                <div style={{ display: 'flex', gap: '0.4rem' }}>
                  {(['NEW', 'IN_PROGRESS', 'DONE'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setEditStatus(st)}
                      style={{
                        flex: 1,
                        padding: '0.4rem',
                        borderRadius: '0.45rem',
                        border: editStatus === st ? '1.5px solid #2563eb' : '1px solid #cbd5e1',
                        background: editStatus === st ? '#eff6ff' : '#ffffff',
                        color: editStatus === st ? '#1d4ed8' : '#475569',
                        fontSize: '0.75rem',
                        fontWeight: 800,
                        cursor: 'pointer',
                      }}
                    >
                      {st === 'NEW' ? 'New' : st === 'IN_PROGRESS' ? 'In progress' : 'Done'}
                    </button>
                  ))}
                </div>
                <textarea
                  rows={3}
                  value={editReply}
                  onChange={(e) => setEditReply(e.target.value)}
                  placeholder={isDe ? 'Antwort von FinTax (wird dem Mandanten in der blauen Box angezeigt)…' : 'Reply from FinTax (shown to client in the blue box)…'}
                  style={{
                    width: '100%',
                    padding: '0.6rem',
                    borderRadius: '0.5rem',
                    border: '1px solid #cbd5e1',
                    fontSize: '0.82rem',
                    boxSizing: 'border-box',
                  }}
                />
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <input
                    type="text"
                    value={editAmount}
                    onChange={(e) => setEditAmount(e.target.value)}
                    placeholder={isDe ? 'Zu zahlen € (optional)' : 'To pay € (optional)'}
                    style={{
                      flex: 1,
                      padding: '0.5rem',
                      borderRadius: '0.5rem',
                      border: '1px solid #cbd5e1',
                      fontSize: '0.8rem',
                    }}
                  />
                  <input
                    type="date"
                    value={editDueDate}
                    onChange={(e) => setEditDueDate(e.target.value)}
                    style={{
                      flex: 1,
                      padding: '0.5rem',
                      borderRadius: '0.5rem',
                      border: '1px solid #cbd5e1',
                      fontSize: '0.8rem',
                    }}
                  />
                </div>
                <button
                  type="button"
                  disabled={savingAdmin}
                  onClick={handleSaveAdminUpdate}
                  style={{
                    background: '#2563eb',
                    color: '#ffffff',
                    border: 'none',
                    padding: '0.65rem',
                    borderRadius: '0.55rem',
                    fontWeight: 800,
                    fontSize: '0.825rem',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '0.4rem',
                  }}
                >
                  <Send size={14} />
                  {savingAdmin ? (isDe ? 'Speichern…' : 'Saving…') : (isDe ? 'Antwort & Status senden' : 'Save Reply & Status')}
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Upload Letter Modal */}
      {showUploadModal && (
        <div style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(15, 23, 42, 0.7)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 99999,
          padding: '1rem',
        }}>
          <div style={{
            background: '#ffffff',
            borderRadius: '1rem',
            width: '100%',
            maxWidth: '480px',
            padding: '1.5rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '1rem',
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 900, color: '#0f172a' }}>
                {isDe ? 'Brief hochladen' : 'Upload letter'}
              </h3>
              <button
                type="button"
                onClick={() => setShowUploadModal(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748b' }}
              >
                <X size={18} />
              </button>
            </div>

            <div style={{
              background: '#f8fafc',
              border: '1px solid #e2e8f0',
              borderRadius: '0.75rem',
              padding: '0.85rem',
              fontSize: '0.82rem',
              color: '#475569',
            }}>
              {isDe
                ? 'Steuerbescheide erhalten wir in der Regel elektronisch vom Finanzamt. Wir lesen Absender, Aktenzeichen, Frist und Betrag automatisch per Tesseract OCR.'
                : 'We usually receive tax assessments electronically from the tax office. We automatically read sender, reference, deadline and amount via Tesseract OCR.'}
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.jpg,.jpeg,.png"
              style={{ display: 'none' }}
              onChange={(e) => {
                if (e.target.files && e.target.files[0]) {
                  setUploadFile(e.target.files[0]);
                }
              }}
            />

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              style={{
                height: '96px',
                borderRadius: '0.875rem',
                border: '1.5px dashed #2563eb',
                background: '#eff6ff',
                color: '#1d4ed8',
                fontWeight: 800,
                fontSize: '0.9rem',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '0.5rem',
              }}
            >
              <FileText size={20} />
              {uploadFile ? uploadFile.name : (isDe ? 'Foto oder Datei auswählen' : 'Take photo or choose file')}
            </button>

            <div>
              <div style={{ fontSize: '0.8rem', fontWeight: 800, color: '#0f172a', marginBottom: '0.45rem' }}>
                {isDe ? 'Was sollen wir tun?' : 'What should we do'}
              </div>
              <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                {['Please reply', 'Please check', 'For information only'].map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => setUploadWhatToDo(opt)}
                    style={{
                      padding: '0.4rem 0.75rem',
                      borderRadius: '0.5rem',
                      border: uploadWhatToDo === opt ? '1.5px solid #2563eb' : '1px solid #cbd5e1',
                      background: uploadWhatToDo === opt ? '#eff6ff' : '#ffffff',
                      color: uploadWhatToDo === opt ? '#1d4ed8' : '#334155',
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              disabled={uploading}
              onClick={handleUploadLetter}
              style={{
                background: '#10b981',
                color: '#ffffff',
                border: 'none',
                padding: '0.8rem',
                borderRadius: '0.75rem',
                fontWeight: 800,
                fontSize: '0.925rem',
                cursor: 'pointer',
              }}
            >
              {uploading ? (isDe ? 'Brief wird gelesen (OCR)…' : 'Reading letter (OCR)…') : (isDe ? 'Brief auslesen' : 'Read letter')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
