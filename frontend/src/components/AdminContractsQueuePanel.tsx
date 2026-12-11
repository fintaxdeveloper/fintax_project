import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  FileText,
  RefreshCw,
  Search,
  Send,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSnackbar } from '../context/SnackbarContext';
import type { Language } from '../translations';
import { openAuthenticatedFileInNewTab } from '../utils/authFile';

const API_BASE =
  typeof window !== 'undefined' &&
  window.location.hostname !== 'localhost' &&
  window.location.hostname !== '127.0.0.1'
    ? '/api'
    : 'http://localhost:5000/api';

type ContractQueueStatus = 'new' | 'in_progress' | 'query' | 'done';

interface AdminContractQueueItem {
  id: string;
  client_id: string;
  client_number: string;
  client_name: string;
  title: string;
  received_at: string;
  deadline_at: string;
  diff_hours: number;
  urgency: 'red' | 'amber' | 'grey';
  status: ContractQueueStatus;
  assignee: string;
  submitted_data: Array<{ label: string; value: string }>;
  documents: Array<{ filename: string; document_id?: string | null }>;
  skr03_account: string;
  recurring_from: string;
  query_message: string;
  client_app_status_text: string;
  history: Array<{ timestamp: string; action: string; actor: string }>;
  client_replies?: Array<{ at: string; text: string; filename?: string | null }>;
}

const SKR03_OPTIONS = [
  { code: '', label: '–' },
  { code: '4570', label: '4570 Vehicle leasing' },
  { code: '4210', label: '4210 Rent' },
  { code: '4360', label: '4360 Insurance' },
  { code: '4920', label: '4920 Phone' },
  { code: '4964', label: '4964 Software / IT' },
  { code: '4980', label: '4980 Other operating expenses' },
];

export const AdminContractsQueuePanel: React.FC<{
  lang: Language;
  /** Opened from a client page: show only this client's contracts (stays while the client menu is open). */
  clientId?: string | null;
  initialClientId?: string | null;
  onClearInitialClient?: () => void;
  onOpenClientOverview?: (clientId: string) => void;
  onOpenCountChange?: (count: number) => void;
}> = ({
  lang,
  clientId,
  initialClientId,
  onClearInitialClient,
  onOpenClientOverview,
  onOpenCountChange,
}) => {
  const isDe = lang === 'de';
  const { token } = useAuth();
  const { success, error, info } = useSnackbar();

  const [items, setItems] = useState<AdminContractQueueItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('open');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [skr03Draft, setSkr03Draft] = useState('');
  const [recurringDraft, setRecurringDraft] = useState('');
  const [askModalOpen, setAskModalOpen] = useState(false);
  const [queryText, setQueryText] = useState('');
  const [rereading, setRereading] = useState(false);
  // Client list (Client overview clients) – a client must be chosen to see its contracts
  const [clientRows, setClientRows] = useState<Array<{ client_id: string; client_number: string; name: string; open_count: number }>>([]);
  const [pickedClientId, setPickedClientId] = useState<string | null>(null);
  const [clientSearch, setClientSearch] = useState('');
  const effectiveClientId = clientId || pickedClientId || null;

  /** Read the uploaded contract again with OCR + AI (Qwen) and refresh all fields. */
  const rereadDocument = async () => {
    if (!selected) return;
    setRereading(true);
    try {
      const res = await fetch(`${API_BASE}/admin/contracts-queue/${encodeURIComponent(selected.id)}/reread`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || 'Reading failed');
      success(isDe ? 'Dokument neu gelesen' : 'Document read again');
      await loadQueue();
    } catch (e: any) {
      error(e?.message || 'Reading failed');
    } finally {
      setRereading(false);
    }
  };

  const loadQueue = async (selectClientFilter?: string | null) => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ status: statusFilter });
      if (search.trim()) params.set('search', search.trim());
      const clientFilter = selectClientFilter || effectiveClientId;
      if (clientFilter) params.set('clientId', clientFilter);

      const res = await fetch(`${API_BASE}/admin/contracts-queue?${params.toString()}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        // without a chosen client no contracts are shown – only the client list
        const list: AdminContractQueueItem[] = clientFilter ? data.items || [] : [];
        setItems(list);
        if (Array.isArray(data.clients)) setClientRows(data.clients);
        if (onOpenCountChange) onOpenCountChange(data.open_count || 0);

        const active = list.find((x) => x.id === selectedId) || list[0] || null;
        setSelectedId(active ? active.id : null);
        if (active) {
          setSkr03Draft(active.skr03_account || '');
          setRecurringDraft(active.recurring_from || '');
        }
      }
    } catch (e: any) {
      error(e?.message || 'Failed to load contracts queue');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialClientId) {
      setPickedClientId(initialClientId);
      loadQueue(initialClientId);
      if (onClearInitialClient) onClearInitialClient();
    } else {
      loadQueue();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter, initialClientId, clientId, pickedClientId]);

  const pickedClient = clientRows.find((c) => c.client_id === effectiveClientId) || null;

  const selected = items.find((x) => x.id === selectedId) || items[0] || null;

  const selectItem = (item: AdminContractQueueItem) => {
    setSelectedId(item.id);
    setSkr03Draft(item.skr03_account || '');
    setRecurringDraft(item.recurring_from || '');
  };

  const runAction = async (
    action: 'start_working' | 'done' | 'ask_client' | 'assign',
    extra: Record<string, any> = {}
  ) => {
    if (!selected) return;
    setSubmitting(true);
    try {
      const res = await fetch(
        `${API_BASE}/admin/contracts-queue/${encodeURIComponent(selected.id)}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            action,
            skr03_account: skr03Draft,
            recurring_from: recurringDraft,
            actor: 'M. Niazi',
            ...extra,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok || !data.ok) {
        error(data.error || 'Action failed');
        return;
      }
      success(
        action === 'done'
          ? isDe
            ? 'Dauerbuchung eingerichtet (Erledigt)'
            : 'Recurring booking set up (Done)'
          : isDe
            ? 'Aktualisiert'
            : 'Updated'
      );
      setAskModalOpen(false);
      setQueryText('');
      await loadQueue();
    } catch (err: any) {
      error(err?.message || 'Action failed');
    } finally {
      setSubmitting(false);
    }
  };

  const formatShortTs = (iso: string) => {
    try {
      const d = new Date(iso);
      const dd = String(d.getDate()).padStart(2, '0');
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const hh = String(d.getHours()).padStart(2, '0');
      const min = String(d.getMinutes()).padStart(2, '0');
      return `${dd}/${mm}, ${hh}:${min}`;
    } catch {
      return iso;
    }
  };

  const deadlineBadge = (item: AdminContractQueueItem) => {
    if (item.diff_hours < 0) {
      return {
        label: `${Math.abs(item.diff_hours)} h overdue`,
        bg: '#fee2e2',
        color: '#b91c1c',
      };
    }
    if (item.diff_hours <= 24) {
      return { label: `${item.diff_hours} h left`, bg: '#fee2e2', color: '#b91c1c' };
    }
    if (item.diff_hours <= 72) {
      return { label: `${item.diff_hours} h left`, bg: '#fef3c7', color: '#b45309' };
    }
    const days = Math.max(1, Math.round(item.diff_hours / 24));
    return {
      label: `${days} ${isDe ? 'Tage' : 'days left'}`,
      bg: '#f1f5f9',
      color: '#475569',
    };
  };

  const statusBadge = (status: ContractQueueStatus) => {
    switch (status) {
      case 'in_progress':
        return { label: isDe ? 'In Bearbeitung' : 'In progress', bg: '#ede9fe', color: '#6d28d9' };
      case 'query':
        return { label: isDe ? 'Rückfrage' : 'Query', bg: '#fef3c7', color: '#b45309' };
      case 'done':
        return { label: isDe ? 'Erledigt' : 'Done', bg: '#dcfce7', color: '#15803d' };
      default:
        return { label: isDe ? 'Neu' : 'New', bg: '#dbeafe', color: '#1d4ed8' };
    }
  };

  // ---- Step 1: choose a client (only clients from the Client overview) ----
  if (!effectiveClientId) {
    const q = clientSearch.trim().toLowerCase();
    const rows = clientRows.filter(
      (c) => !q || c.name.toLowerCase().includes(q) || c.client_number.toLowerCase().startsWith(q)
    );
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center' }}>
          <div style={{ position: 'relative', flex: 1, maxWidth: 520 }}>
            <Search size={15} color="#94a3b8" style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)' }} />
            <input
              value={clientSearch}
              onChange={(e) => setClientSearch(e.target.value)}
              placeholder={isDe ? 'Mandant suchen: Name oder Nr.' : 'Search client: name or no.'}
              style={{ width: '100%', padding: '0.65rem 0.8rem 0.65rem 2.2rem', borderRadius: 10, border: '1px solid #cbd5e1', background: '#ffffff', fontSize: '0.9rem', boxSizing: 'border-box' }}
            />
          </div>
          <button
            type="button"
            onClick={() => loadQueue()}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '0.6rem 0.9rem', borderRadius: 10, border: '1px solid #cbd5e1', background: '#ffffff', cursor: 'pointer', fontWeight: 700 }}
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> {isDe ? 'Aktualisieren' : 'Refresh'}
          </button>
        </div>
        <div style={{ background: '#ffffff', borderRadius: '1rem', border: '1px solid #e2e8f0', overflow: 'hidden' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.9rem' }}>
            <thead>
              <tr style={{ background: '#f8fafc', color: '#475569', textAlign: 'left' }}>
                <th style={{ padding: '0.8rem 1rem', width: 120 }}>{isDe ? 'Nr.' : 'No.'}</th>
                <th style={{ padding: '0.8rem 1rem' }}>{isDe ? 'Mandant' : 'Client'}</th>
                <th style={{ padding: '0.8rem 1rem', width: 180, textAlign: 'center' }}>{isDe ? 'Offene Verträge' : 'Open contracts'}</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={3} style={{ padding: '1.5rem', textAlign: 'center', color: '#64748b' }}>
                    {loading ? (isDe ? 'Lade...' : 'Loading...') : isDe ? 'Keine Mandanten gefunden.' : 'No clients found.'}
                  </td>
                </tr>
              ) : (
                rows.map((c) => (
                  <tr
                    key={c.client_id}
                    onClick={() => {
                      setSelectedId(null);
                      setPickedClientId(c.client_id);
                    }}
                    style={{ borderTop: '1px solid #f1f5f9', cursor: 'pointer' }}
                    onMouseEnter={(e) => (e.currentTarget.style.background = '#f8fafc')}
                    onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                  >
                    <td style={{ padding: '0.8rem 1rem', color: '#475569', fontWeight: 600 }}>{c.client_number || '–'}</td>
                    <td style={{ padding: '0.8rem 1rem', fontWeight: 800, color: '#0f172a' }}>{c.name}</td>
                    <td style={{ padding: '0.8rem 1rem', textAlign: 'center' }}>
                      {c.open_count > 0 ? (
                        <span style={{ padding: '0.2rem 0.6rem', borderRadius: 999, background: '#dbeafe', color: '#1d4ed8', fontWeight: 800, fontSize: '0.8rem' }}>
                          {c.open_count}
                        </span>
                      ) : (
                        <span style={{ color: '#16a34a', fontWeight: 800 }}>✓</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      {!clientId && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
          <button
            type="button"
            onClick={() => {
              setSelectedId(null);
              setItems([]);
              setPickedClientId(null);
            }}
            style={{ padding: '0.45rem 0.8rem', borderRadius: 8, border: '1px solid #cbd5e1', background: '#ffffff', cursor: 'pointer', fontWeight: 700 }}
          >
            ← {isDe ? 'Alle Mandanten' : 'All clients'}
          </button>
          <span style={{ fontWeight: 800, color: '#0f172a' }}>
            {pickedClient ? `${pickedClient.client_number} · ${pickedClient.name}` : effectiveClientId}
          </span>
        </div>
      )}
      <div style={{ fontSize: '0.82rem', color: '#64748b' }}>
        {isDe
          ? 'Alles, was Mandanten in der App unter „Verträge“ einreichen. Sortiert nach Dringlichkeit.'
          : 'Everything clients submit in the app under "Contracts". Sorted by urgency.'}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(280px, 360px) 1fr', gap: '1rem', alignItems: 'start' }}>
        {/* LEFT LIST */}
        <div style={{ background: '#ffffff', borderRadius: '1rem', border: '1px solid #e2e8f0', overflow: 'hidden', boxShadow: '0 2px 8px rgba(15, 23, 42, 0.03)' }}>
          <div style={{ padding: '0.75rem', borderBottom: '1px solid #e2e8f0', display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
            <div style={{ position: 'relative', flex: 1 }}>
              <Search size={14} color="#94a3b8" style={{ position: 'absolute', left: 9, top: '50%', transform: 'translateY(-50%)' }} />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && loadQueue()}
                placeholder={isDe ? 'Mandant suchen...' : 'Search client: name or no.'}
                style={{ width: '100%', padding: '0.45rem 0.65rem 0.45rem 1.9rem', borderRadius: 8, border: '1px solid #cbd5e1', background: '#f8fafc', fontSize: '0.78rem', boxSizing: 'border-box' }}
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              style={{ padding: '0.45rem 0.6rem', borderRadius: 8, border: '1px solid #cbd5e1', background: '#f8fafc', fontSize: '0.78rem', fontWeight: 700 }}
            >
              <option value="open">{isDe ? 'Offen' : 'Open'}</option>
              <option value="new">{isDe ? 'Neu' : 'New'}</option>
              <option value="in_progress">{isDe ? 'In Arbeit' : 'In progress'}</option>
              <option value="query">{isDe ? 'Rückfrage' : 'Query'}</option>
              <option value="done">{isDe ? 'Erledigt' : 'Done'}</option>
              <option value="all">{isDe ? 'Alle' : 'All'}</option>
            </select>

            <button
              type="button"
              onClick={() => loadQueue()}
              style={{ padding: '0.45rem', borderRadius: 8, border: '1px solid #cbd5e1', background: '#ffffff', cursor: 'pointer' }}
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            </button>
          </div>

          <div>
            {loading && items.length === 0 ? (
              <div style={{ padding: '2rem', textAlign: 'center', color: '#64748b', fontSize: '0.82rem' }}>
                {isDe ? 'Lade...' : 'Loading...'}
              </div>
            ) : items.length === 0 ? (
              <div style={{ padding: '2rem', textAlign: 'center', color: '#64748b', fontSize: '0.82rem' }}>
                <CheckCircle2 size={28} color="#10b981" style={{ margin: '0 auto 0.4rem' }} />
                <div>{isDe ? 'Keine offenen Verträge.' : 'No contracts in this view.'}</div>
              </div>
            ) : (
              items.map((item) => {
                const active = selected?.id === item.id;
                const dBadge = deadlineBadge(item);
                const sBadge = statusBadge(item.status);
                const barColor =
                  item.urgency === 'red' ? '#dc2626' : item.urgency === 'amber' ? '#d97706' : '#94a3b8';

                return (
                  <div
                    key={item.id}
                    onClick={() => selectItem(item)}
                    style={{
                      padding: '0.85rem 0.9rem',
                      borderBottom: '1px solid #f1f5f9',
                      borderLeft: `4px solid ${active ? '#2563eb' : barColor}`,
                      background: active ? '#eff6ff' : '#ffffff',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                      <div style={{ fontSize: '0.73rem', fontWeight: 700, color: '#64748b' }}>
                        {item.client_name} · Contract
                      </div>
                      <span style={{ padding: '1px 7px', borderRadius: 5, background: dBadge.bg, color: dBadge.color, fontSize: '0.68rem', fontWeight: 800, whiteSpace: 'nowrap' }}>
                        {dBadge.label}
                      </span>
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 4 }}>
                      <div style={{ fontWeight: 900, fontSize: '0.84rem', color: '#0f172a' }}>
                        {item.title}
                      </div>
                      <span style={{ padding: '1px 7px', borderRadius: 5, background: sBadge.bg, color: sBadge.color, fontSize: '0.68rem', fontWeight: 800, whiteSpace: 'nowrap' }}>
                        {sBadge.label}
                      </span>
                    </div>

                    <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: 4 }}>
                      Received {formatShortTs(item.received_at)} · {item.assignee}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* RIGHT DETAIL PANEL */}
        {selected ? (
          <div style={{ background: '#ffffff', borderRadius: '1rem', border: '1px solid #e2e8f0', padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '1rem', boxShadow: '0 2px 10px rgba(15, 23, 42, 0.03)' }}>
            <div>
              <button
                type="button"
                onClick={() => onOpenClientOverview && onOpenClientOverview(selected.client_id)}
                style={{ border: 'none', background: 'none', padding: 0, color: '#2563eb', fontWeight: 800, fontSize: '0.8rem', cursor: 'pointer' }}
              >
                {selected.client_name} · KdNr {selected.client_number}
              </button>
              <h2 style={{ margin: '0.25rem 0 0', fontSize: '1.18rem', fontWeight: 900, color: '#0f172a' }}>
                Contract: {selected.title}
              </h2>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.6rem', marginTop: 6, fontSize: '0.76rem', color: '#64748b' }}>
                <span>Received: {formatShortTs(selected.received_at)}</span>
                <span>Deadline: {formatShortTs(selected.deadline_at)}</span>
                <span style={{ padding: '1px 7px', borderRadius: 5, background: deadlineBadge(selected).bg, color: deadlineBadge(selected).color, fontWeight: 800 }}>
                  {deadlineBadge(selected).label}
                </span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginTop: 10 }}>
                <span style={{ padding: '3px 9px', borderRadius: 6, background: statusBadge(selected.status).bg, color: statusBadge(selected.status).color, fontSize: '0.75rem', fontWeight: 800 }}>
                  {statusBadge(selected.status).label}
                </span>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.78rem', color: '#64748b', fontWeight: 700 }}>
                  <span>{isDe ? 'Bearbeiter' : 'Assignee'}:</span>
                  <select
                    value={selected.assignee}
                    onChange={(e) => runAction('assign', { assignee: e.target.value })}
                    style={{ padding: '0.28rem 0.6rem', borderRadius: 7, border: '1px solid #cbd5e1', background: '#f8fafc', fontSize: '0.78rem', fontWeight: 800, color: '#0f172a' }}
                  >
                    <option value="M. Niazi">M. Niazi</option>
                    <option value="Mustafa">Mustafa</option>
                    <option value="Team Dubai">Team Dubai</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Submitted Data */}
            <div>
              <div style={{ fontSize: '0.76rem', fontWeight: 800, color: '#64748b', marginBottom: 6 }}>
                {isDe ? 'Übermittelte Daten' : 'Submitted data'}
              </div>
              <div style={{ borderRadius: 10, border: '1px solid #e2e8f0', overflow: 'hidden' }}>
                {selected.submitted_data.map((row, idx) => (
                  <div
                    key={idx}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      padding: '0.6rem 0.9rem',
                      borderTop: idx > 0 ? '1px solid #f1f5f9' : 'none',
                      background: '#f8fafc',
                      fontSize: '0.82rem',
                    }}
                  >
                    <span style={{ color: '#64748b', fontWeight: 600 }}>{row.label}</span>
                    <span style={{ color: '#0f172a', fontWeight: 800 }}>{row.value}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Documents */}
            {selected.documents.length > 0 && (
              <div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 6 }}>
                  <div style={{ fontSize: '0.76rem', fontWeight: 800, color: '#64748b' }}>
                    {isDe ? 'Dokumente' : 'Documents'}
                  </div>
                  {selected.documents.some((d) => String(d.document_id || '').startsWith('contract:')) && (
                    <button
                      type="button"
                      disabled={rereading}
                      onClick={rereadDocument}
                      title={isDe ? 'Vertrag erneut mit OCR + KI lesen' : 'Read the contract again with OCR + AI'}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '0.3rem 0.7rem', borderRadius: 7, border: '1px solid #cbd5e1', background: '#ffffff', color: '#0f172a', fontSize: '0.74rem', fontWeight: 800, cursor: rereading ? 'wait' : 'pointer' }}
                    >
                      <RefreshCw size={12} />
                      {rereading
                        ? (isDe ? 'Wird gelesen…' : 'Reading…')
                        : (isDe ? 'Neu lesen (OCR + KI)' : 'Read again (OCR + AI)')}
                    </button>
                  )}
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {selected.documents.map((doc, idx) => (
                    <button
                      key={idx}
                      type="button"
                      title={isDe ? 'Dokument öffnen' : 'Open document'}
                      onClick={async () => {
                        if (!doc.document_id) {
                          info(isDe ? `Keine Datei hinterlegt: ${doc.filename}` : `No file stored: ${doc.filename}`);
                          return;
                        }
                        try {
                          await openAuthenticatedFileInNewTab(
                            `${API_BASE}/admin/contracts-queue/${encodeURIComponent(selected.id)}/document?ref=${encodeURIComponent(doc.document_id)}`
                          );
                        } catch (e: any) {
                          error(e?.message || (isDe ? 'Dokument konnte nicht geöffnet werden' : 'Could not open document'));
                        }
                      }}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        padding: '0.42rem 0.85rem',
                        borderRadius: 8,
                        border: '1px solid #bfdbfe',
                        background: '#eff6ff',
                        color: '#1d4ed8',
                        fontSize: '0.78rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      <FileText size={14} />
                      <span>{doc.filename}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Answers from the client app */}
            {(selected.client_replies || []).length > 0 && (
              <div>
                <div style={{ fontSize: '0.76rem', fontWeight: 800, color: '#64748b', marginBottom: 6 }}>
                  {isDe ? 'Antworten des Mandanten (App)' : 'Answers from the client (app)'}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {(selected.client_replies || []).map((r, idx) => (
                    <div key={idx} style={{ padding: '0.65rem 0.9rem', borderRadius: 10, background: '#ecfdf5', border: '1px solid #a7f3d0', fontSize: '0.82rem', color: '#064e3b' }}>
                      <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#047857', marginBottom: 4 }}>
                        {new Date(r.at).toLocaleString(isDe ? 'de-DE' : 'en-GB')}
                      </div>
                      {r.text && <div style={{ fontWeight: 700, whiteSpace: 'pre-wrap' }}>{r.text}</div>}
                      {r.filename && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await openAuthenticatedFileInNewTab(
                                `${API_BASE}/admin/contracts-queue/${encodeURIComponent(selected.id)}/document?ref=${encodeURIComponent(`reply:${idx}`)}`
                              );
                            } catch (e: any) {
                              error(e?.message || (isDe ? 'Datei konnte nicht geöffnet werden' : 'Could not open file'));
                            }
                          }}
                          style={{ marginTop: 6, display: 'inline-flex', alignItems: 'center', gap: 6, padding: '0.3rem 0.7rem', borderRadius: 7, border: '1px solid #6ee7b7', background: '#ffffff', color: '#047857', fontSize: '0.76rem', fontWeight: 800, cursor: 'pointer' }}
                        >
                          <FileText size={13} />
                          {r.filename}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Process (Account SKR03 * + Recurring booking from *) */}
            <div>
              <div style={{ fontSize: '0.76rem', fontWeight: 800, color: '#64748b', marginBottom: 8 }}>
                {isDe ? 'Bearbeitung (Pflichtfelder für Erledigt)' : 'Process'}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '0.75rem' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.74rem', fontWeight: 800, color: '#334155', marginBottom: 4 }}>
                    Account (SKR03) *
                  </label>
                  <select
                    value={skr03Draft}
                    onChange={(e) => setSkr03Draft(e.target.value)}
                    style={{ width: '100%', padding: '0.52rem 0.7rem', borderRadius: 8, border: '1px solid #cbd5e1', background: '#f8fafc', fontSize: '0.82rem', fontWeight: 700, color: '#0f172a' }}
                  >
                    {SKR03_OPTIONS.map((opt) => (
                      <option key={opt.code} value={opt.code}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.74rem', fontWeight: 800, color: '#334155', marginBottom: 4 }}>
                    {isDe ? 'Dauerbuchung ab *' : 'Recurring booking from *'}
                  </label>
                  <input
                    type="date"
                    value={recurringDraft}
                    onChange={(e) => setRecurringDraft(e.target.value)}
                    style={{ width: '100%', padding: '0.52rem 0.7rem', borderRadius: 8, border: '1px solid #cbd5e1', background: '#f8fafc', fontSize: '0.82rem', fontWeight: 700, color: '#0f172a', boxSizing: 'border-box' }}
                  />
                </div>
              </div>
            </div>

            {/* Action Buttons */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
              {selected.status === 'new' && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => runAction('start_working')}
                  style={{ padding: '0.5rem 1rem', borderRadius: 8, border: '1px solid #bfdbfe', background: '#eff6ff', color: '#1d4ed8', fontWeight: 800, fontSize: '0.82rem', cursor: 'pointer' }}
                >
                  {isDe ? 'Bearbeitung starten' : 'Start working'}
                </button>
              )}
              {selected.status !== 'done' && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => runAction('done')}
                  style={{ padding: '0.5rem 1.15rem', borderRadius: 8, border: 'none', background: '#10b981', color: '#ffffff', fontWeight: 800, fontSize: '0.82rem', cursor: 'pointer' }}
                >
                  {isDe ? 'Erledigt' : 'Done'}
                </button>
              )}
              <button
                type="button"
                disabled={submitting}
                onClick={() => setAskModalOpen(true)}
                style={{ padding: '0.5rem 1rem', borderRadius: 8, border: '1px solid #cbd5e1', background: '#f8fafc', color: '#0f172a', fontWeight: 800, fontSize: '0.82rem', cursor: 'pointer' }}
              >
                {isDe ? 'Mandant fragen' : 'Ask client'}
              </button>
            </div>

            {/* Violet Client App Status Box */}
            <div style={{ padding: '0.65rem 0.9rem', borderRadius: 9, background: '#f5f3ff', border: '1px solid #ddd6fe', color: '#5b21b6', fontSize: '0.8rem', fontWeight: 700 }}>
              {isDe ? 'Der Mandant sieht in der App:' : 'The client sees in the app:'}{' '}
              <span style={{ fontWeight: 900 }}>{selected.client_app_status_text}</span>
            </div>

            {/* History */}
            <div>
              <div style={{ fontSize: '0.76rem', fontWeight: 800, color: '#64748b', marginBottom: 6 }}>
                {isDe ? 'Verlauf' : 'History'}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                {selected.history.map((h, i) => (
                  <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.78rem', color: '#334155' }}>
                    <span style={{ width: 8, height: 8, borderRadius: '50%', background: i === 0 ? '#10b981' : '#94a3b8' }} />
                    <span style={{ color: '#64748b', fontWeight: 700 }}>{formatShortTs(h.timestamp)}</span>
                    <span style={{ fontWeight: 700 }}>{h.action}</span>
                    <span style={{ color: '#94a3b8' }}>· {h.actor}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : null}
      </div>

      {/* Ask Client Modal */}
      {askModalOpen && selected && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.5)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
          <div style={{ background: '#ffffff', borderRadius: '1rem', width: '100%', maxWidth: 420, padding: '1.25rem' }}>
            <h3 style={{ margin: '0 0 0.75rem', fontSize: '1rem', fontWeight: 900 }}>
              {isDe ? 'Rückfrage an Mandant senden' : 'Ask client'}
            </h3>
            <textarea
              rows={3}
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
              placeholder={isDe ? 'Nachricht eingeben...' : 'Enter message for client...'}
              style={{ width: '100%', padding: '0.6rem', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: '0.84rem', boxSizing: 'border-box' }}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: '0.75rem' }}>
              <button type="button" onClick={() => setAskModalOpen(false)} style={{ padding: '0.45rem 0.9rem', borderRadius: 8, border: '1px solid #cbd5e1', background: '#ffffff', fontWeight: 700, cursor: 'pointer' }}>
                {isDe ? 'Abbrechen' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={() => runAction('ask_client', { query_message: queryText })}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '0.45rem 1rem', borderRadius: 8, border: 'none', background: '#2563eb', color: '#ffffff', fontWeight: 800, cursor: 'pointer' }}
              >
                <Send size={13} /> {isDe ? 'Senden' : 'Send'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
