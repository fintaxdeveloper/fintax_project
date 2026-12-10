import React, { useEffect, useState } from 'react';
import { ArrowLeft, CheckCircle2, ChevronRight, Clock, FileText, RefreshCw, Search, Send, UserCheck } from 'lucide-react';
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

export interface AdminCompanyDetailItem {
  client_id: string;
  client_name: string;
  client_number: string;
  title: string;
  short_title: string;
  received_at: string;
  deadline_at: string;
  diff_hours: number;
  urgency: 'red' | 'amber' | 'grey';
  status: 'new' | 'in_progress' | 'query' | 'done';
  assignee: string;
  agenda_checked: boolean;
  query_message: string;
  client_app_status_text: string;
  app_status?: 'DRAFT' | 'SUBMITTED' | 'VERIFIED';
  client_replies?: Array<{ at: string; text: string; filename?: string | null }>;
  progress_done?: number;
  progress_total?: number;
  documents_count?: number;
  submitted_data: Array<{ label: string; value: string }>;
  documents: Array<{
    key: string;
    filename: string;
    documentId?: string | null;
    expiry_info?: {
      has_expiry?: boolean;
      expiry_date?: string | null;
      formatted_date?: string | null;
      is_expired?: boolean;
      is_expiring_soon?: boolean;
      warning_message?: string | null;
    } | null;
  }>;
  checklist: Array<{ key: string; label: string; status: string }>;
  history: Array<{ timestamp: string; action: string; actor: string }>;
}

interface PickerClient {
  client_id: string;
  name: string;
  client_number: string;
}

/**
 * clientId set (opened from a client page): shows only that client's company details.
 * clientId empty (opened from the sidebar): choose a client first, then show its company details.
 */
export const AdminCompanyDetailsPanel: React.FC<{ lang: Language; clientId?: string | null }> = ({ lang, clientId }) => {
  const isDe = lang === 'de';
  const { token } = useAuth();
  const { success, error, info } = useSnackbar();

  const [pickedClient, setPickedClient] = useState<PickerClient | null>(null);
  const activeClientId = clientId || pickedClient?.client_id || null;
  const [pickerClients, setPickerClients] = useState<PickerClient[]>([]);
  const [pickerCounts, setPickerCounts] = useState<Record<string, { status: string; diff_hours: number; draft: boolean }>>({});
  const [pickerSearch, setPickerSearch] = useState('');
  const [pickerLoading, setPickerLoading] = useState(false);

  const [statusFilter, setStatusFilter] = useState<'open' | 'new' | 'in_progress' | 'query' | 'done' | 'all'>('all');
  const [search, setSearch] = useState('');
  const [items, setItems] = useState<AdminCompanyDetailItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState(false);

  const [askModalOpen, setAskModalOpen] = useState(false);
  const [askMessage, setAskMessage] = useState('');

  const fetchItems = async () => {
    setLoading(true);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const params = new URLSearchParams({ status: statusFilter });
      if (search.trim()) params.set('search', search.trim());
      // A chosen client: also show what is still a draft in the app
      if (activeClientId) params.set('clientId', activeClientId);
      const res = await fetch(`${API_BASE}/admin/company-details?${params.toString()}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        signal: controller.signal,
      });
      clearTimeout(timer);
      const data = await res.json();
      if (res.ok && data.ok && Array.isArray(data.items)) {
        const list: AdminCompanyDetailItem[] = activeClientId
          ? data.items.filter((x: AdminCompanyDetailItem) => x.client_id === activeClientId)
          : data.items;
        setItems(list);
        if (list.length > 0) {
          setSelectedId((prev) =>
            list.some((x: AdminCompanyDetailItem) => x.client_id === prev)
              ? prev
              : list[0].client_id
          );
        } else {
          setSelectedId(null);
        }
      }
    } catch (e: any) {
      clearTimeout(timer);
      error(e?.name === 'AbortError' ? 'Backend request timed out (check backend server)' : (e?.message || 'Failed to load company details'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!activeClientId) {
      setItems([]);
      setLoading(false);
      return;
    }
    fetchItems();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter, activeClientId]);

  // Sidebar entry: load the client list for the chooser
  useEffect(() => {
    if (clientId) return;
    let cancelled = false;
    (async () => {
      setPickerLoading(true);
      try {
        const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
        const [cRes, dRes] = await Promise.all([
          fetch(`${API_BASE}/admin/client-overview`, { headers }),
          fetch(`${API_BASE}/admin/company-details?status=all&include_drafts=1`, { headers }),
        ]);
        const cData = cRes.ok ? await cRes.json() : null;
        const dData = dRes.ok ? await dRes.json() : null;
        if (cancelled) return;
        const list: PickerClient[] = (Array.isArray(cData?.clients) ? cData.clients : []).map((c: any) => ({
          client_id: String(c.client_id),
          name: String(c.name || c.client_id),
          client_number: String(c.client_number || ''),
        }));
        setPickerClients(list);
        const counts: Record<string, { status: string; diff_hours: number; draft: boolean }> = {};
        for (const it of Array.isArray(dData?.items) ? dData.items : []) {
          counts[String(it.client_id)] = {
            status: String(it.status || 'new'),
            diff_hours: Number(it.diff_hours || 0),
            draft: it.app_status === 'DRAFT',
          };
        }
        setPickerCounts(counts);
      } catch {
        // chooser stays empty
      } finally {
        if (!cancelled) setPickerLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [clientId, token]);

  const selectedItem = items.find((i) => i.client_id === selectedId) || null;

  const performAction = async (payload: {
    action: 'start_working' | 'done' | 'ask_client' | 'assign' | 'toggle_agenda';
    assignee?: string;
    query_message?: string;
    agenda_checked?: boolean;
  }) => {
    if (!selectedItem) return;
    setUpdating(true);
    try {
      const res = await fetch(`${API_BASE}/admin/company-details/${selectedItem.client_id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        error(data.error || 'Action failed');
        return;
      }
      if (payload.action === 'done') {
        success(isDe ? 'Abgeschlossen & Mandantenübersicht aktualisiert' : 'Marked as Done & synced to client overview');
      } else if (payload.action === 'ask_client') {
        info(isDe ? 'Rückfrage an Mandant gesendet' : 'Query sent to client');
        setAskModalOpen(false);
        setAskMessage('');
      } else if (payload.action === 'start_working') {
        info(isDe ? 'Status auf "In Bearbeitung" gesetzt' : 'Status set to In progress');
      }
      await fetchItems();
    } catch (e: any) {
      error(e?.message || 'Update failed');
    } finally {
      setUpdating(false);
    }
  };

  const formatDate = (raw: string) => {
    try {
      const d = new Date(raw);
      return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}, ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    } catch {
      return raw;
    }
  };

  const urgencyColor = (u: string) =>
    u === 'red' ? '#dc2626' : u === 'amber' ? '#d97706' : '#64748b';

  const deadlineText = (diffHours: number) => {
    if (diffHours < 0) return isDe ? `${Math.abs(diffHours)} Std. überfällig` : `${Math.abs(diffHours)}h overdue`;
    if (diffHours <= 72) return isDe ? `${diffHours} Std. übrig` : `${diffHours} h left`;
    const days = Math.ceil(diffHours / 24);
    return isDe ? `${days} Tage übrig` : `${days} days left`;
  };

  const statusBadge = (s: string) => {
    const map: Record<string, { label: string; bg: string; fg: string }> = {
      new: { label: isDe ? 'Neu' : 'New', bg: '#e0f2fe', fg: '#0284c7' },
      in_progress: { label: isDe ? 'In Bearbeitung' : 'In progress', bg: '#fef3c7', fg: '#d97706' },
      query: { label: isDe ? 'Rückfrage' : 'Query', bg: '#f3e8ff', fg: '#7c3aed' },
      done: { label: isDe ? 'Erledigt' : 'Done', bg: '#dcfce7', fg: '#059669' },
    };
    return map[s] || map.new;
  };

  // ── Sidebar entry without a client: choose a client first ──
  if (!activeClientId) {
    const q = pickerSearch.trim().toLowerCase();
    const shown = pickerClients.filter(
      (c) => !q || c.name.toLowerCase().includes(q) || c.client_number.toLowerCase().includes(q)
    );
    return (
      <div style={{ background: '#ffffff', borderRadius: '1rem', padding: '1.25rem 1.5rem', border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 800, color: '#0f172a' }}>
              🏢 {isDe ? 'Unternehmensdetails' : 'Company details'}
            </h2>
            <p style={{ margin: '0.25rem 0 0', fontSize: '0.82rem', color: '#64748b' }}>
              {isDe ? 'Bitte zuerst einen Mandanten wählen.' : 'Please choose a client first.'}
            </p>
          </div>
          <div style={{ position: 'relative' }}>
            <Search size={15} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
            <input
              value={pickerSearch}
              onChange={(e) => setPickerSearch(e.target.value)}
              placeholder={isDe ? 'Mandant: Name oder Nr.' : 'Search client: name or no.'}
              style={{ padding: '0.5rem 0.75rem 0.5rem 2rem', borderRadius: '0.5rem', border: '1px solid #cbd5e1', fontSize: '0.85rem', minWidth: '240px' }}
            />
          </div>
        </div>
        {pickerLoading ? (
          <div style={{ padding: '2rem', textAlign: 'center', color: '#64748b' }}>{isDe ? 'Lade Mandanten...' : 'Loading clients...'}</div>
        ) : shown.length === 0 ? (
          <div style={{ padding: '2rem', textAlign: 'center', color: '#94a3b8', border: '1px dashed #e2e8f0', borderRadius: '0.75rem' }}>
            {isDe ? 'Keine Mandanten gefunden.' : 'No clients found.'}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            {shown.map((c) => {
              const sub = pickerCounts[c.client_id];
              const badge = sub
                ? sub.draft
                  ? { label: isDe ? 'Entwurf in der App' : 'Draft in app', bg: '#f1f5f9', fg: '#475569' }
                  : statusBadge(sub.status)
                : null;
              return (
                <button
                  key={c.client_id}
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setPickedClient(c);
                  }}
                  style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', padding: '0.75rem 0.5rem', background: 'transparent', border: 'none', borderBottom: '1px solid #f1f5f9', cursor: 'pointer', textAlign: 'left' }}
                  onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = '#f8fafc'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
                >
                  <span style={{ minWidth: 60, color: '#0284c7', fontWeight: 700, fontSize: '0.85rem' }}>{c.client_number || '—'}</span>
                  <span style={{ flex: 1, fontWeight: 700, color: '#0f172a', fontSize: '0.9rem' }}>{c.name}</span>
                  {badge ? (
                    <span style={{ padding: '2px 8px', borderRadius: 6, background: badge.bg, color: badge.fg, fontSize: '0.72rem', fontWeight: 700 }}>{badge.label}</span>
                  ) : (
                    <span style={{ fontSize: '0.72rem', color: '#94a3b8' }}>{isDe ? 'Keine Einreichung' : 'No submission'}</span>
                  )}
                  <ChevronRight size={16} color="#94a3b8" />
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      {/* Chosen client (sidebar entry): change client */}
      {!clientId && pickedClient && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <button
            type="button"
            onClick={() => setPickedClient(null)}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', padding: '0.45rem 0.8rem', borderRadius: '0.55rem', border: '1px solid #cbd5e1', background: '#ffffff', cursor: 'pointer', fontWeight: 700, fontSize: '0.82rem', color: '#0f172a' }}
          >
            <ArrowLeft size={14} /> {isDe ? 'Mandant wechseln' : 'Change client'}
          </button>
          <span style={{ fontWeight: 800, color: '#0f172a' }}>
            {pickedClient.name}
            {pickedClient.client_number ? ` · KdNr ${pickedClient.client_number}` : ''}
          </span>
        </div>
      )}
      {/* Top Bar */}
      <div
        style={{
          background: '#ffffff',
          borderRadius: '1rem',
          padding: '1.25rem 1.5rem',
          border: '1px solid #e2e8f0',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '1rem',
        }}
      >
        <div>
          <h2 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 800, color: '#0f172a' }}>
            🏢 {isDe ? 'Unternehmensdetails (Eingänge aus der App)' : 'Company details (Submitted via Client App)'}
          </h2>
          <p style={{ margin: '0.25rem 0 0', fontSize: '0.82rem', color: '#64748b' }}>
            {isDe
              ? 'Alle Stammdaten & Gründungsunterlagen, die Mandanten über die App eingereicht haben.'
              : 'Everything clients submit under "Company details". Sorted by urgency.'}
          </p>
        </div>

        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <div style={{ position: 'relative' }}>
            <Search size={15} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && fetchItems()}
              placeholder={isDe ? 'Mandant: Name oder Nr.' : 'Search client: name or no.'}
              style={{
                padding: '0.5rem 0.75rem 0.5rem 2rem',
                borderRadius: '0.5rem',
                border: '1px solid #cbd5e1',
                fontSize: '0.85rem',
                minWidth: '210px',
              }}
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as any)}
            style={{
              padding: '0.5rem 0.75rem',
              borderRadius: '0.5rem',
              border: '1px solid #cbd5e1',
              fontSize: '0.85rem',
              fontWeight: 600,
              background: '#f8fafc',
            }}
          >
            <option value="open">{isDe ? 'Offen' : 'Open'}</option>
            <option value="new">{isDe ? 'Neu' : 'New'}</option>
            <option value="in_progress">{isDe ? 'In Bearbeitung' : 'In progress'}</option>
            <option value="query">{isDe ? 'Rückfrage' : 'Query'}</option>
            <option value="done">{isDe ? 'Erledigt' : 'Done'}</option>
            <option value="all">{isDe ? 'Alle' : 'All'}</option>
          </select>

          <button
            type="button"
            onClick={fetchItems}
            style={{
              padding: '0.5rem 0.75rem',
              borderRadius: '0.5rem',
              border: '1px solid #cbd5e1',
              background: '#ffffff',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '0.35rem',
              fontWeight: 600,
              fontSize: '0.82rem',
            }}
          >
            <RefreshCw size={14} /> {isDe ? 'Aktualisieren' : 'Refresh'}
          </button>
        </div>
      </div>

      {/* Main Split View */}
      {loading ? (
        <div style={{ padding: '3rem', textAlign: 'center', color: '#64748b' }}>
          {isDe ? 'Lade Einreichungen...' : 'Loading submissions...'}
        </div>
      ) : items.length === 0 ? (
        <div
          style={{
            background: '#ffffff',
            borderRadius: '1rem',
            padding: '2.5rem',
            textAlign: 'center',
            border: '1px solid #e2e8f0',
            color: '#64748b',
          }}
        >
          {isDe
            ? 'Für diesen Mandanten wurden noch keine Unternehmensdaten über die App eingereicht.'
            : 'This client has not submitted company details via the app yet.'}
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(280px, 360px) 1fr', gap: '1rem', alignItems: 'start' }}>
          {/* Left Queue List */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
            {items.map((item) => {
              const isSelected = item.client_id === selectedId;
              const uColor = urgencyColor(item.urgency);
              const sb =
                item.app_status === 'DRAFT'
                  ? { label: isDe ? 'Entwurf' : 'Draft', bg: '#f1f5f9', fg: '#475569' }
                  : statusBadge(item.status);
              return (
                <div
                  key={item.client_id}
                  onClick={() => setSelectedId(item.client_id)}
                  style={{
                    background: isSelected ? '#eff6ff' : '#ffffff',
                    borderRadius: '0.75rem',
                    border: isSelected ? '1.5px solid #2563eb' : '1px solid #e2e8f0',
                    borderLeft: `5px solid ${uColor}`,
                    padding: '0.9rem 1rem',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.3rem' }}>
                    <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#64748b' }}>
                      {item.client_name} · {item.client_number}
                    </span>
                    <span
                      style={{
                        fontSize: '0.7rem',
                        fontWeight: 700,
                        padding: '0.15rem 0.45rem',
                        borderRadius: '0.35rem',
                        background: `${uColor}18`,
                        color: uColor,
                      }}
                    >
                      {deadlineText(item.diff_hours)}
                    </span>
                  </div>
                  <div style={{ fontSize: '0.9rem', fontWeight: 800, color: '#0f172a', marginBottom: '0.4rem' }}>
                    {item.short_title}
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '0.72rem', color: '#64748b' }}>
                      {formatDate(item.received_at)} · {item.assignee}
                    </span>
                    <span
                      style={{
                        fontSize: '0.7rem',
                        fontWeight: 700,
                        padding: '0.15rem 0.5rem',
                        borderRadius: '0.35rem',
                        background: sb.bg,
                        color: sb.fg,
                      }}
                    >
                      {sb.label}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Right Detail Panel */}
          {selectedItem && (
            <div
              style={{
                background: '#ffffff',
                borderRadius: '1rem',
                border: '1px solid #e2e8f0',
                padding: '1.5rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '1.15rem',
              }}
            >
              {/* Header */}
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem' }}>
                <div>
                  <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#2563eb' }}>
                    {selectedItem.client_name} · {selectedItem.client_number}
                  </div>
                  <h3 style={{ margin: '0.2rem 0 0.4rem', fontSize: '1.15rem', fontWeight: 800, color: '#0f172a' }}>
                    {selectedItem.title}
                  </h3>
                  <div style={{ display: 'flex', gap: '0.75rem', fontSize: '0.78rem', color: '#64748b', flexWrap: 'wrap' }}>
                    <span>{isDe ? 'Eingang' : 'Received'}: {formatDate(selectedItem.received_at)}</span>
                    <span>{isDe ? 'Frist' : 'Deadline'}: {formatDate(selectedItem.deadline_at)}</span>
                    <span style={{ fontWeight: 700, color: urgencyColor(selectedItem.urgency) }}>
                      {deadlineText(selectedItem.diff_hours)}
                    </span>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <span style={{ fontSize: '0.8rem', fontWeight: 600, color: '#64748b' }}>
                    {isDe ? 'Zuständig:' : 'Assignee:'}
                  </span>
                  <select
                    value={selectedItem.assignee}
                    disabled={updating}
                    onChange={(e) => performAction({ action: 'assign', assignee: e.target.value })}
                    style={{
                      padding: '0.4rem 0.65rem',
                      borderRadius: '0.5rem',
                      border: '1px solid #cbd5e1',
                      fontSize: '0.82rem',
                      fontWeight: 700,
                    }}
                  >
                    <option value="M. Niazi">M. Niazi</option>
                    <option value="Mustafa">Mustafa</option>
                    <option value="Team Dubai">Team Dubai</option>
                  </select>
                </div>
              </div>

              {/* App status: draft or sent, progress */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.6rem',
                  flexWrap: 'wrap',
                  padding: '0.6rem 0.85rem',
                  borderRadius: '0.6rem',
                  background: selectedItem.app_status === 'DRAFT' ? '#fffbeb' : '#f0fdf4',
                  border: `1px solid ${selectedItem.app_status === 'DRAFT' ? '#fde68a' : '#bbf7d0'}`,
                  fontSize: '0.8rem',
                  color: '#334155',
                }}
              >
                <strong style={{ color: selectedItem.app_status === 'DRAFT' ? '#b45309' : '#15803d' }}>
                  {selectedItem.app_status === 'DRAFT'
                    ? isDe ? 'Entwurf – noch nicht an FinTax gesendet' : 'Draft – not sent to FinTax yet'
                    : isDe ? 'Vom Mandanten gesendet' : 'Sent by the client'}
                </strong>
                {typeof selectedItem.progress_total === 'number' && selectedItem.progress_total > 0 && (
                  <span>
                    · {selectedItem.progress_done ?? 0} {isDe ? 'von' : 'of'} {selectedItem.progress_total} {isDe ? 'erledigt' : 'done'}
                  </span>
                )}
                {typeof selectedItem.documents_count === 'number' && (
                  <span>
                    · {selectedItem.documents_count} {isDe ? 'Dokumente' : 'documents'}
                  </span>
                )}
              </div>

              {/* Submitted Data */}
              <div style={{ background: '#f8fafc', borderRadius: '0.75rem', padding: '1rem', border: '1px solid #e2e8f0' }}>
                <div style={{ fontSize: '0.82rem', fontWeight: 800, color: '#0f172a', marginBottom: '0.6rem' }}>
                  {isDe ? 'Übermittelte Daten' : 'Submitted data'}
                </div>
                {selectedItem.submitted_data.map((row, idx) => (
                  <div
                    key={idx}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      padding: '0.35rem 0',
                      borderBottom: idx < selectedItem.submitted_data.length - 1 ? '1px solid #e2e8f0' : 'none',
                      fontSize: '0.84rem',
                    }}
                  >
                    <span style={{ color: '#64748b', fontWeight: 600 }}>{row.label}</span>
                    <span style={{ color: '#0f172a', fontWeight: 700 }}>{row.value}</span>
                  </div>
                ))}
              </div>

              {/* Documents */}
              {selectedItem.documents.length > 0 && (
                <div>
                  <div style={{ fontSize: '0.82rem', fontWeight: 800, color: '#0f172a', marginBottom: '0.5rem' }}>
                    {isDe ? 'Dokumente' : 'Documents'}
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                    {selectedItem.documents.map((doc, idx) => {
                      const exp = doc.expiry_info;
                      const isExpired = exp?.is_expired === true;
                      const isSoon = exp?.is_expiring_soon === true;
                      const hasExp = exp?.has_expiry === true;
                      const dateStr = exp?.formatted_date || exp?.expiry_date || '';
                      const vBg = isExpired ? '#fef2f2' : isSoon ? '#fffbeb' : hasExp ? '#ecfdf5' : '#f1f5f9';
                      const vFg = isExpired ? '#dc2626' : isSoon ? '#d97706' : hasExp ? '#059669' : '#64748b';
                      const vText = isExpired
                        ? (isDe ? `Abgelaufen ${dateStr}`.trim() : `Expired ${dateStr}`.trim())
                        : isSoon
                          ? (isDe ? `Läuft bald ab (${dateStr})` : `Expiring (${dateStr})`)
                          : hasExp && dateStr
                            ? (isDe ? `Gültig bis ${dateStr}` : `Valid until ${dateStr}`)
                            : (isDe ? 'Dauergültig' : 'Permanent');

                      return (
                        <button
                          type="button"
                          key={idx}
                          title={isDe ? 'Dokument öffnen' : 'Open document'}
                          onClick={async () => {
                            const params = new URLSearchParams({ key: doc.key, filename: doc.filename });
                            if (doc.documentId) params.set('document_id', doc.documentId);
                            try {
                              await openAuthenticatedFileInNewTab(
                                `${API_BASE}/admin/company-details/${encodeURIComponent(selectedItem.client_id)}/document?${params.toString()}`
                              );
                            } catch (e: any) {
                              error(e?.message || (isDe ? 'Dokument konnte nicht geöffnet werden' : 'Could not open document'));
                            }
                          }}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.45rem',
                            padding: '0.4rem 0.7rem',
                            borderRadius: '0.5rem',
                            background: '#f8fafc',
                            border: `1px solid ${isExpired ? '#fecaca' : '#cbd5e1'}`,
                            fontSize: '0.78rem',
                            fontWeight: 700,
                            color: '#1e293b',
                            cursor: 'pointer',
                          }}
                        >
                          <FileText size={14} color="#4f46e5" />
                          <span>{doc.filename}</span>
                          <span
                            style={{
                              fontSize: '0.68rem',
                              fontWeight: 800,
                              padding: '0.12rem 0.45rem',
                              borderRadius: '999px',
                              background: vBg,
                              color: vFg,
                            }}
                          >
                            {vText}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Answers from the client app */}
              {(selectedItem.client_replies || []).length > 0 && (
                <div>
                  <div style={{ fontSize: '0.82rem', fontWeight: 800, color: '#0f172a', marginBottom: '0.5rem' }}>
                    {isDe ? 'Antworten des Mandanten (App)' : 'Answers from the client (app)'}
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                    {(selectedItem.client_replies || []).map((r, idx) => (
                      <div key={idx} style={{ padding: '0.65rem 0.9rem', borderRadius: 10, background: '#ecfdf5', border: '1px solid #a7f3d0', fontSize: '0.82rem', color: '#064e3b' }}>
                        <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#047857', marginBottom: 4 }}>
                          {r.at ? new Date(r.at).toLocaleString(isDe ? 'de-DE' : 'en-GB') : ''}
                        </div>
                        {r.text && <div style={{ fontWeight: 700, whiteSpace: 'pre-wrap' }}>{r.text}</div>}
                        {r.filename && (
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await openAuthenticatedFileInNewTab(
                                  `${API_BASE}/admin/company-details/${encodeURIComponent(selectedItem.client_id)}/reply-file?idx=${idx}`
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

              {/* Process / Checklist */}
              <div style={{ border: '1px solid #e2e8f0', borderRadius: '0.75rem', padding: '1rem' }}>
                <div style={{ fontSize: '0.82rem', fontWeight: 800, color: '#0f172a', marginBottom: '0.6rem' }}>
                  {isDe ? 'Bearbeitung · Dokumente aus der App' : 'Process · Documents from the app'}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', marginBottom: '0.75rem' }}>
                  {selectedItem.checklist.map((c, idx) => (
                    <div
                      key={idx}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        padding: '0.45rem 0.75rem',
                        background: '#f8fafc',
                        borderRadius: '0.5rem',
                        fontSize: '0.82rem',
                      }}
                    >
                      <span style={{ fontWeight: 600, color: '#0f172a' }}>{c.label}</span>
                      <span
                        style={{
                          fontSize: '0.72rem',
                          fontWeight: 700,
                          padding: '0.1rem 0.45rem',
                          borderRadius: '0.35rem',
                          background: '#dcfce7',
                          color: '#059669',
                        }}
                      >
                        {isDe ? 'erhalten' : c.status}
                      </span>
                    </div>
                  ))}
                </div>

                <div
                  style={{
                    background: '#eff6ff',
                    border: '1px solid #bfdbfe',
                    borderRadius: '0.5rem',
                    padding: '0.65rem 0.85rem',
                    fontSize: '0.78rem',
                    color: '#1e40af',
                    fontWeight: 600,
                    marginBottom: '0.75rem',
                  }}
                >
                  {isDe
                    ? 'Nach Abschluss werden diese Dokumente in der Mandantenübersicht automatisch als „vorhanden – vom Mandanten“ markiert.'
                    : 'When done, these documents are ticked automatically in the client overview as "present – from client".'}
                </div>

                <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', fontSize: '0.84rem', fontWeight: 700, marginBottom: '0.9rem' }}>
                  <input
                    type="checkbox"
                    checked={selectedItem.agenda_checked}
                    disabled={updating}
                    onChange={(e) => performAction({ action: 'toggle_agenda', agenda_checked: e.target.checked })}
                    style={{ width: 16, height: 16 }}
                  />
                  {isDe
                    ? 'Geprüft, Mandant in Agenda angelegt, Vollmacht abgelegt'
                    : 'Checked, client set up in Agenda, power of attorney filed'}
                </label>

                <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    disabled={updating}
                    onClick={() => performAction({ action: 'start_working' })}
                    style={{
                      padding: '0.55rem 1rem',
                      borderRadius: '0.5rem',
                      border: '1px solid #cbd5e1',
                      background: '#ffffff',
                      fontWeight: 700,
                      fontSize: '0.82rem',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                    }}
                  >
                    <Clock size={14} /> {isDe ? 'Starten' : 'Start working'}
                  </button>

                  <button
                    type="button"
                    disabled={updating}
                    onClick={() => performAction({ action: 'done', agenda_checked: selectedItem.agenda_checked })}
                    style={{
                      padding: '0.55rem 1.15rem',
                      borderRadius: '0.5rem',
                      border: 'none',
                      background: '#10b981',
                      color: '#ffffff',
                      fontWeight: 800,
                      fontSize: '0.82rem',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                    }}
                  >
                    <CheckCircle2 size={14} /> {isDe ? 'Erledigt' : 'Done'}
                  </button>

                  <button
                    type="button"
                    disabled={updating}
                    onClick={() => setAskModalOpen(true)}
                    style={{
                      padding: '0.55rem 1rem',
                      borderRadius: '0.5rem',
                      border: '1px solid #c4b5fd',
                      background: '#f5f3ff',
                      color: '#6d28d9',
                      fontWeight: 700,
                      fontSize: '0.82rem',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                    }}
                  >
                    <Send size={14} /> {isDe ? 'Rückfrage' : 'Ask client'}
                  </button>
                </div>

                {/* Violet Box */}
                <div
                  style={{
                    marginTop: '0.9rem',
                    background: '#f5f3ff',
                    border: '1px solid #ddd6fe',
                    borderRadius: '0.5rem',
                    padding: '0.65rem 0.85rem',
                    fontSize: '0.8rem',
                    color: '#5b21b6',
                  }}
                >
                  <strong>{isDe ? 'Mandant sieht in der App: ' : 'The client sees in the app: '}</strong>
                  {selectedItem.client_app_status_text}
                </div>
              </div>

              {/* History */}
              <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: '0.85rem' }}>
                <div style={{ fontSize: '0.82rem', fontWeight: 800, color: '#0f172a', marginBottom: '0.5rem' }}>
                  {isDe ? 'Verlauf' : 'History'}
                </div>
                {selectedItem.history.map((h, idx) => (
                  <div key={idx} style={{ display: 'flex', gap: '0.6rem', fontSize: '0.78rem', marginBottom: '0.35rem', alignItems: 'center' }}>
                    <UserCheck size={13} color="#10b981" />
                    <span style={{ color: '#64748b', fontWeight: 600 }}>{formatDate(h.timestamp)}</span>
                    <span style={{ color: '#0f172a', fontWeight: 700 }}>{h.action}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Ask Client Modal */}
      {askModalOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 9999,
          }}
        >
          <div style={{ background: '#ffffff', borderRadius: '1rem', padding: '1.5rem', width: '90%', maxWidth: '440px' }}>
            <h3 style={{ margin: '0 0 0.75rem', fontSize: '1.05rem', fontWeight: 800 }}>
              {isDe ? 'Rückfrage an Mandant' : 'Ask Client'}
            </h3>
            <textarea
              rows={3}
              value={askMessage}
              onChange={(e) => setAskMessage(e.target.value)}
              placeholder={isDe ? 'Welche Information fehlt?' : 'What information or document is needed?'}
              style={{ width: '100%', padding: '0.75rem', borderRadius: '0.5rem', border: '1px solid #cbd5e1', fontSize: '0.85rem' }}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '1rem' }}>
              <button
                type="button"
                onClick={() => setAskModalOpen(false)}
                style={{ padding: '0.5rem 1rem', borderRadius: '0.5rem', border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer' }}
              >
                {isDe ? 'Abbrechen' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={() => performAction({ action: 'ask_client', query_message: askMessage })}
                style={{ padding: '0.5rem 1rem', borderRadius: '0.5rem', border: 'none', background: '#7c3aed', color: '#fff', fontWeight: 700, cursor: 'pointer' }}
              >
                {isDe ? 'Senden' : 'Send Query'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
