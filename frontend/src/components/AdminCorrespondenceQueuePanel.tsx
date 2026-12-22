import React, { useEffect, useMemo, useState } from 'react';
import { ChevronRight, FileText, RefreshCw, Search } from 'lucide-react';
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

type CorrespondenceQueueStatus = 'new' | 'in_progress' | 'query' | 'done';

interface AdminCorrespondenceQueueItem {
  id: string;
  client_id: string;
  client_number: string;
  client_name: string;
  title: string;
  sender_name: string;
  sender_category: string;
  client_request: string;
  received_at: string;
  deadline_at: string;
  deadline_source: string | null;
  diff_hours: number | null;
  urgency: 'red' | 'amber' | 'grey';
  status: CorrespondenceQueueStatus;
  assignee: string;
  submitted_data: Array<{ label: string; value: string }>;
  documents: Array<{ filename: string; document_id?: string | null; kind?: 'letter' | 'answer' }>;
  reply_to_client: string;
  amount_to_pay: string;
  due_date: string;
  is_paid: boolean;
  query_message: string;
  query_at: string | null;
  client_answer: string;
  client_answer_at: string | null;
  client_answered: boolean;
  client_app_status_text: string;
  history: Array<{ timestamp: string; action: string; actor: string }>;
}

interface AdminCorrespondenceClientSummary {
  client_id: string;
  client_number: string;
  client_name: string;
  letter_count: number;
  total_count: number;
  open_count: number;
  new_count: number;
  answered_count: number;
  last_received: string | null;
  most_urgent: AdminCorrespondenceQueueItem | null;
}

const URGENCY_COLOR: Record<string, string> = { red: '#dc2626', amber: '#d97706', grey: '#cbd5e1' };

function fmtDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return String(iso);
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}., ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function deadlineBadge(item: AdminCorrespondenceQueueItem, isDe: boolean): { text: string; color: string; bg: string } | null {
  if (item.status === 'done' || item.diff_hours === null) return null;
  const h = item.diff_hours;
  if (h < 0) return { text: isDe ? `${Math.abs(h)} Std. überfällig` : `${Math.abs(h)} h overdue`, color: '#b91c1c', bg: '#fee2e2' };
  if (h <= 24) return { text: isDe ? `noch ${h} Std.` : `${h} h left`, color: '#b91c1c', bg: '#fee2e2' };
  if (h <= 72) return { text: isDe ? `noch ${h} Std.` : `${h} h left`, color: '#b45309', bg: '#fef3c7' };
  const days = Math.round(h / 24);
  return { text: isDe ? `noch ${days} Tage` : `${days} days left`, color: '#475569', bg: '#f1f5f9' };
}

function statusBadge(s: CorrespondenceQueueStatus, isDe: boolean): { text: string; color: string; bg: string } {
  if (s === 'in_progress') return { text: isDe ? 'In Bearbeitung' : 'In progress', color: '#1d4ed8', bg: '#dbeafe' };
  if (s === 'query') return { text: isDe ? 'Rückfrage' : 'Query', color: '#b45309', bg: '#fef3c7' };
  if (s === 'done') return { text: isDe ? 'Erledigt' : 'Done', color: '#15803d', bg: '#dcfce7' };
  return { text: isDe ? 'Neu' : 'New', color: '#2563eb', bg: '#eff6ff' };
}

const pill = (b: { text: string; color: string; bg: string }) => (
  <span style={{ background: b.bg, color: b.color, borderRadius: 999, padding: '2px 9px', fontSize: '0.72rem', fontWeight: 800, whiteSpace: 'nowrap' }}>{b.text}</span>
);

export const AdminCorrespondenceQueuePanel: React.FC<{
  lang: Language;
  initialClientId?: string | null;
  onClearInitialClient?: () => void;
  onOpenClientOverview?: (clientId: string) => void;
  onOpenCountChange?: (count: number) => void;
}> = ({ lang, initialClientId, onClearInitialClient, onOpenClientOverview, onOpenCountChange }) => {
  const isDe = lang === 'de';
  const { token } = useAuth();
  const { success, error } = useSnackbar();

  const [items, setItems] = useState<AdminCorrespondenceQueueItem[]>([]);
  const [clients, setClients] = useState<AdminCorrespondenceClientSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('open');
  const [clientFilter, setClientFilter] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [staff, setStaff] = useState<string[]>([]);

  const [replyDraft, setReplyDraft] = useState('');
  const [amountDraft, setAmountDraft] = useState('');
  const [dueDraft, setDueDraft] = useState('');
  const [deadlineDraft, setDeadlineDraft] = useState('');
  const [askOpen, setAskOpen] = useState(false);
  const [queryText, setQueryText] = useState('');

  const authHeaders = (json = false): Record<string, string> => ({
    ...(json ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  });

  const fillDrafts = (it: AdminCorrespondenceQueueItem | null) => {
    setReplyDraft(it?.reply_to_client || '');
    setAmountDraft(it?.amount_to_pay ? it.amount_to_pay.replace('.', ',') : '');
    setDueDraft(it?.due_date ? String(it.due_date).slice(0, 10) : '');
    setDeadlineDraft(it?.deadline_at ? String(it.deadline_at).slice(0, 10) : '');
  };

  const loadQueue = async (clientId?: string | null, keepId?: string | null) => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ status: statusFilter });
      if (search.trim()) params.set('search', search.trim());
      const cf = clientId !== undefined ? clientId : clientFilter;
      if (cf) params.set('clientId', cf);
      const res = await fetch(`${API_BASE}/admin/correspondence-queue?${params.toString()}`, { headers: authHeaders() });
      const data = await res.json();
      if (res.ok && data.ok) {
        const list: AdminCorrespondenceQueueItem[] = data.items || [];
        setItems(list);
        if (Array.isArray(data.clients)) setClients(data.clients);
        if (onOpenCountChange) onOpenCountChange(data.open_count || 0);
        const want = keepId ?? selectedId;
        const active = list.find((x) => x.id === want) || list[0] || null;
        setSelectedId(active ? active.id : null);
        fillDrafts(active);
      } else {
        error(data.error || 'Failed to load correspondence queue');
      }
    } catch (e: any) {
      error(e?.message || 'Failed to load correspondence queue');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialClientId) {
      setClientFilter(initialClientId);
      loadQueue(initialClientId);
      if (onClearInitialClient) onClearInitialClient();
    } else {
      loadQueue();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter, initialClientId]);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(`${API_BASE}/admin/users`, { headers: authHeaders() });
        if (!res.ok) return;
        const data = await res.json();
        const names = (Array.isArray(data) ? data : [])
          .filter((u: any) => u && u.role !== 'CLIENT' && u.is_active !== false && String(u.name || '').trim())
          .map((u: any) => String(u.name).trim())
          .filter((n: string, i: number, arr: string[]) => arr.indexOf(n) === i)
          .sort((a: string, b: string) => a.localeCompare(b));
        setStaff(names);
      } catch {
        // keep empty
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selected = items.find((x) => x.id === selectedId) || null;

  // Show all active clients from backend (falls back to grouping items if backend doesn't return clients)
  const groups = useMemo(() => {
    if (clients.length > 0) {
      return clients.map((c) => ({
        key: c.client_id || c.client_number,
        clientId: c.client_id,
        clientName: c.client_name || c.client_id,
        clientNumber: c.client_number,
        letterCount: c.letter_count,
        totalCount: c.total_count,
        mostUrgent: c.most_urgent,
        newCount: c.new_count,
        answeredCount: c.answered_count,
        lastReceived: c.last_received,
      }));
    }
    const map = new Map<string, AdminCorrespondenceQueueItem[]>();
    for (const it of items) {
      const key = it.client_id || it.client_number;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(it);
    }
    const hoursOf = (it: AdminCorrespondenceQueueItem) =>
      it.diff_hours === null || it.status === 'done' ? Number.MAX_SAFE_INTEGER : it.diff_hours;
    return Array.from(map.entries())
      .map(([key, list]) => {
        const sorted = [...list].sort((a, b) => String(b.received_at).localeCompare(String(a.received_at)));
        const mostUrgent = list.reduce((best, it) => (hoursOf(it) < hoursOf(best) ? it : best), list[0]);
        return {
          key,
          clientId: sorted[0].client_id,
          clientName: sorted[0].client_name || sorted[0].client_id,
          clientNumber: sorted[0].client_number,
          letterCount: sorted.length,
          totalCount: sorted.length,
          mostUrgent,
          newCount: list.filter((it) => it.status === 'new').length,
          answeredCount: list.filter((it) => it.client_answered && it.status !== 'done').length,
          lastReceived: sorted[0].received_at,
        };
      })
      .sort((a, b) => hoursOf(a.mostUrgent) - hoursOf(b.mostUrgent) || String(b.lastReceived).localeCompare(String(a.lastReceived)));
  }, [clients, items]);

  const activeClientMeta = useMemo(() => {
    if (!clientFilter) return null;
    if (items[0]) return { name: items[0].client_name || items[0].client_id, number: items[0].client_number };
    const found = clients.find((c) => c.client_id === clientFilter || c.client_number === clientFilter);
    return found ? { name: found.client_name || found.client_id, number: found.client_number } : null;
  }, [clientFilter, items, clients]);

  const openClient = (clientId: string) => {
    setClientFilter(clientId);
    setSelectedId(null);
    loadQueue(clientId, null);
  };

  const selectItem = (it: AdminCorrespondenceQueueItem) => {
    setSelectedId(it.id);
    fillDrafts(it);
  };

  const runAction = async (action: 'start_working' | 'done' | 'ask_client' | 'assign' | 'save', extra: Record<string, any> = {}) => {
    if (!selected) return;
    if (action === 'done' && !replyDraft.trim()) {
      error(isDe ? 'Bitte zuerst eine Antwort an den Mandanten schreiben.' : 'Please write a reply to the client first.');
      return;
    }
    setSubmitting(true);
    try {
      const body: Record<string, any> = { action, ...extra };
      if (action === 'done' || action === 'save') {
        body.reply_to_client = replyDraft;
        body.amount_to_pay = amountDraft;
        body.due_date = dueDraft || null;
        if (deadlineDraft !== (selected.deadline_at ? selected.deadline_at.slice(0, 10) : '')) body.deadline = deadlineDraft || null;
      }
      const res = await fetch(`${API_BASE}/admin/correspondence-queue/${encodeURIComponent(selected.id)}`, {
        method: 'PATCH',
        headers: authHeaders(true),
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        error(data.error || 'Action failed');
        return;
      }
      success(
        action === 'done'
          ? isDe ? 'Erledigt – der Mandant sieht die Antwort in der App.' : 'Done – the client sees the reply in the app.'
          : action === 'ask_client'
            ? isDe ? 'Rückfrage an den Mandanten gesendet.' : 'Query sent to the client.'
            : action === 'start_working'
              ? isDe ? 'Status: In Bearbeitung' : 'Status: In progress'
              : isDe ? 'Gespeichert' : 'Saved'
      );
      setAskOpen(false);
      setQueryText('');
      await loadQueue(undefined, selected.id);
    } catch (e: any) {
      error(e?.message || 'Action failed');
    } finally {
      setSubmitting(false);
    }
  };

  const openDoc = (docId?: string | null) => {
    if (!docId) return;
    openAuthenticatedFileInNewTab(`${API_BASE}/documents/${encodeURIComponent(docId)}/file`).catch((e) =>
      error(e?.message || (isDe ? 'Datei konnte nicht geöffnet werden.' : 'Could not open the file.'))
    );
  };

  const card: React.CSSProperties = { background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '0.9rem' };
  const btn = (bg: string, fg: string, border = 'none'): React.CSSProperties => ({
    background: bg,
    color: fg,
    border,
    borderRadius: '0.6rem',
    padding: '0.55rem 1rem',
    fontWeight: 800,
    fontSize: '0.85rem',
    cursor: submitting ? 'wait' : 'pointer',
    opacity: submitting ? 0.7 : 1,
  });

  const renderRow = (it: AdminCorrespondenceQueueItem, nested: boolean) => {
    const dl = deadlineBadge(it, isDe);
    const st = statusBadge(it.status, isDe);
    const active = it.id === selectedId;
    return (
      <button
        key={it.id}
        type="button"
        onClick={() => selectItem(it)}
        style={{
          width: '100%',
          textAlign: 'left',
          background: active ? '#eff6ff' : '#ffffff',
          border: 'none',
          borderLeft: `4px solid ${URGENCY_COLOR[it.urgency] || '#cbd5e1'}`,
          borderBottom: '1px solid #f1f5f9',
          padding: nested ? '0.7rem 0.9rem 0.7rem 1.4rem' : '0.8rem 0.9rem',
          cursor: 'pointer',
          display: 'flex',
          gap: '0.5rem',
        }}
      >
        <div style={{ flex: 1, minWidth: 0 }}>
          {!nested && (
            <div style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: 600 }}>
              {it.client_name || it.client_id} · {isDe ? 'Brief' : 'Letter'}
            </div>
          )}
          <div style={{ fontWeight: 800, fontSize: '0.9rem', color: '#0f172a' }}>{it.title}</div>
          <div style={{ fontSize: '0.74rem', color: '#64748b' }}>
            {it.sender_name ? `${it.sender_name} · ` : ''}
            {isDe ? 'Eingang' : 'Received'} {fmtDateTime(it.received_at)}
            {it.assignee ? ` · ${it.assignee}` : ''}
          </div>
          {it.client_answered && it.status !== 'done' && (
            <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#15803d', marginTop: 2 }}>↩ {isDe ? 'Mandant hat geantwortet' : 'Client answered'}</div>
          )}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
          {dl && pill(dl)}
          {pill(st)}
        </div>
      </button>
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 260 }}>
          <h2 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: '#0f172a' }}>
            {isDe ? 'Schriftverkehr' : 'Correspondence'}
            {activeClientMeta ? ` · ${activeClientMeta.name}${activeClientMeta.number ? ` (KdNr ${activeClientMeta.number})` : ''}` : ''}
          </h2>
          <div style={{ fontSize: '0.82rem', color: '#64748b' }}>
            {isDe
              ? 'Alles, was Mandanten in der App unter „Schriftverkehr“ einreichen. Nach Dringlichkeit sortiert.'
              : 'Everything clients submit in the app under “Correspondence”. Sorted by urgency.'}
          </div>
        </div>
        {clientFilter && (
          <button type="button" style={btn('#f1f5f9', '#0f172a')} onClick={() => { setClientFilter(null); loadQueue(null); }}>
            ← {isDe ? 'Alle Mandanten' : 'All clients'}
          </button>
        )}
        <button type="button" style={btn('#ffffff', '#0f172a', '1px solid #e2e8f0')} onClick={() => loadQueue()}>
          <RefreshCw size={14} style={{ verticalAlign: 'middle' }} /> {isDe ? 'Aktualisieren' : 'Refresh'}
        </button>
      </div>

      {!clientFilter ? (
        /* LEVEL 1: clients with correspondence -> click opens that client's letters */
        <div style={{ ...card, overflow: 'hidden' }}>
          <div style={{ display: 'flex', gap: '0.5rem', padding: '0.75rem', borderBottom: '1px solid #e2e8f0' }}>
            <div style={{ flex: 1, position: 'relative' }}>
              <Search size={14} style={{ position: 'absolute', left: 10, top: 11, color: '#94a3b8' }} />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && loadQueue()}
                placeholder={isDe ? 'Mandant: Name oder Nr.' : 'Search client: name or no.'}
                style={{ width: '100%', boxSizing: 'border-box', padding: '0.5rem 0.6rem 0.5rem 1.9rem', borderRadius: '0.5rem', border: '1px solid #cbd5e1', fontSize: '0.85rem' }}
              />
            </div>
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} style={{ padding: '0.45rem', borderRadius: '0.5rem', border: '1px solid #cbd5e1', fontSize: '0.85rem' }}>
              <option value="open">{isDe ? 'Offen' : 'Open'}</option>
              <option value="new">{isDe ? 'Neu' : 'New'}</option>
              <option value="in_progress">{isDe ? 'In Bearbeitung' : 'In progress'}</option>
              <option value="query">{isDe ? 'Rückfrage' : 'Query'}</option>
              <option value="done">{isDe ? 'Erledigt' : 'Done'}</option>
              <option value="all">{isDe ? 'Alle' : 'All'}</option>
            </select>
          </div>
          {loading ? (
            <div style={{ padding: '1.5rem', textAlign: 'center', color: '#64748b' }}>{isDe ? 'Lade…' : 'Loading…'}</div>
          ) : groups.length === 0 ? (
            <div style={{ padding: '1.5rem', textAlign: 'center', color: '#64748b' }}>{isDe ? 'Keine Mandanten gefunden.' : 'No clients found.'}</div>
          ) : (
            groups.map((g) => {
              const dl = g.mostUrgent ? deadlineBadge(g.mostUrgent, isDe) : null;
              return (
                <button
                  key={g.key}
                  type="button"
                  onClick={() => openClient(g.clientId)}
                  style={{
                    width: '100%',
                    textAlign: 'left',
                    background: '#ffffff',
                    border: 'none',
                    borderBottom: '1px solid #f1f5f9',
                    borderLeft: `4px solid ${g.mostUrgent ? URGENCY_COLOR[g.mostUrgent.urgency] || '#cbd5e1' : '#e2e8f0'}`,
                    padding: '0.85rem 1rem',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.75rem',
                  }}
                >
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 800, fontSize: '0.95rem', color: '#0f172a' }}>
                      {g.clientName}
                      {g.clientNumber ? <span style={{ color: '#64748b', fontWeight: 600 }}> · KdNr {g.clientNumber}</span> : null}
                    </div>
                    <div style={{ fontSize: '0.78rem', color: '#64748b' }}>
                      {g.letterCount === 0
                        ? g.totalCount > 0 && statusFilter !== 'all'
                          ? isDe
                            ? `0 ${statusFilter === 'open' ? 'offen' : 'passend'} · ${g.totalCount} gesamt`
                            : `0 ${statusFilter === 'open' ? 'open' : 'matching'} · ${g.totalCount} total`
                          : isDe
                            ? 'Keine Briefe'
                            : 'No letters'
                        : `${g.letterCount} ${g.letterCount === 1 ? (isDe ? 'Brief' : 'letter') : isDe ? 'Briefe' : 'letters'}${g.lastReceived ? ` · ${isDe ? 'zuletzt' : 'last'} ${fmtDateTime(g.lastReceived)}` : ''}`}
                    </div>
                    {g.answeredCount > 0 && (
                      <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#15803d', marginTop: 2 }}>
                        ↩ {isDe ? `${g.answeredCount}× Mandant hat geantwortet` : `Client answered (${g.answeredCount})`}
                      </div>
                    )}
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
                    {dl && pill(dl)}
                    {g.newCount > 0 && pill({ text: isDe ? `${g.newCount} neu` : `${g.newCount} new`, color: '#2563eb', bg: '#eff6ff' })}
                  </div>
                  <ChevronRight size={18} color="#94a3b8" />
                </button>
              );
            })
          )}
        </div>
      ) : (
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(300px, 420px) 1fr', gap: '1rem', alignItems: 'start' }}>
        {/* LEVEL 2: letters of the chosen client */}
        <div style={{ ...card, overflow: 'hidden' }}>
          <div style={{ display: 'flex', gap: '0.5rem', padding: '0.75rem', borderBottom: '1px solid #e2e8f0' }}>
            <div style={{ flex: 1, position: 'relative' }}>
              <Search size={14} style={{ position: 'absolute', left: 10, top: 11, color: '#94a3b8' }} />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && loadQueue()}
                placeholder={isDe ? 'Mandant: Name oder Nr.' : 'Search client: name or no.'}
                style={{ width: '100%', boxSizing: 'border-box', padding: '0.5rem 0.6rem 0.5rem 1.9rem', borderRadius: '0.5rem', border: '1px solid #cbd5e1', fontSize: '0.85rem' }}
              />
            </div>
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} style={{ padding: '0.45rem', borderRadius: '0.5rem', border: '1px solid #cbd5e1', fontSize: '0.85rem' }}>
              <option value="open">{isDe ? 'Offen' : 'Open'}</option>
              <option value="new">{isDe ? 'Neu' : 'New'}</option>
              <option value="in_progress">{isDe ? 'In Bearbeitung' : 'In progress'}</option>
              <option value="query">{isDe ? 'Rückfrage' : 'Query'}</option>
              <option value="done">{isDe ? 'Erledigt' : 'Done'}</option>
              <option value="all">{isDe ? 'Alle' : 'All'}</option>
            </select>
          </div>
          {loading ? (
            <div style={{ padding: '1.5rem', textAlign: 'center', color: '#64748b' }}>{isDe ? 'Lade…' : 'Loading…'}</div>
          ) : items.length === 0 ? (
            <div style={{ padding: '1.5rem', textAlign: 'center', color: '#64748b' }}>{isDe ? 'Keine Einträge.' : 'No items.'}</div>
          ) : (
            [...items]
              .sort((x, y) => String(y.received_at).localeCompare(String(x.received_at)))
              .map((it) => renderRow(it, true))
          )}
        </div>

        {/* DETAIL */}
        {selected ? (
          <div style={{ ...card, padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div>
              <button
                type="button"
                onClick={() => onOpenClientOverview && onOpenClientOverview(selected.client_id)}
                style={{ background: 'none', border: 'none', padding: 0, color: '#2563eb', fontWeight: 800, cursor: 'pointer', fontSize: '0.85rem' }}
              >
                {selected.client_name || selected.client_id}
                {selected.client_number ? ` · KdNr ${selected.client_number}` : ''}
              </button>
              <h3 style={{ margin: '0.25rem 0', fontSize: '1.3rem', fontWeight: 900, color: '#0f172a' }}>
                {isDe ? 'Brief' : 'Letter'}: {selected.sender_name ? `${selected.sender_name}: ` : ''}
                {selected.title}
              </h3>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', fontSize: '0.82rem', color: '#475569' }}>
                <span>{isDe ? 'Eingang' : 'Received'}: {fmtDateTime(selected.received_at)}</span>
                <span>{isDe ? 'Frist' : 'Deadline'}: {selected.deadline_at ? fmtDateTime(selected.deadline_at) : '—'}</span>
                {deadlineBadge(selected, isDe) && pill(deadlineBadge(selected, isDe)!)}
                {pill(statusBadge(selected.status, isDe))}
                {selected.is_paid && pill({ text: isDe ? 'Mandant: bezahlt' : 'Client: paid', color: '#15803d', bg: '#dcfce7' })}
              </div>
              <div style={{ marginTop: 8, display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.85rem' }}>
                <span style={{ color: '#475569' }}>{isDe ? 'Zuständig' : 'Assignee'}:</span>
                <select
                  value={selected.assignee || ''}
                  disabled={submitting}
                  onChange={(e) => e.target.value && runAction('assign', { assignee: e.target.value })}
                  style={{ padding: '0.35rem 0.5rem', borderRadius: '0.5rem', border: '1px solid #cbd5e1' }}
                >
                  <option value="">{isDe ? '— wählen —' : '— choose —'}</option>
                  {[...new Set([...(selected.assignee ? [selected.assignee] : []), ...staff])].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {selected.status === 'query' && selected.query_message && (
              <div style={{ background: '#fef3c7', border: '1px solid #fde68a', borderRadius: '0.7rem', padding: '0.75rem', fontSize: '0.85rem' }}>
                <div style={{ fontWeight: 800, color: '#b45309' }}>
                  {isDe ? 'Offene Rückfrage an den Mandanten' : 'Open query to the client'} ({fmtDateTime(selected.query_at)})
                </div>
                <div style={{ color: '#78350f', marginTop: 4 }}>{selected.query_message}</div>
              </div>
            )}
            {selected.client_answer_at && (
              <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '0.7rem', padding: '0.75rem', fontSize: '0.85rem' }}>
                <div style={{ fontWeight: 800, color: '#15803d' }}>
                  {isDe ? 'Antwort des Mandanten' : 'Answer from the client'} ({fmtDateTime(selected.client_answer_at)})
                </div>
                {selected.query_message && <div style={{ color: '#475569', marginTop: 2 }}>{isDe ? 'Frage' : 'Question'}: {selected.query_message}</div>}
                <div style={{ color: '#14532d', marginTop: 4 }}>{selected.client_answer || (isDe ? '(nur Datei)' : '(file only)')}</div>
              </div>
            )}

            <div>
              <div style={{ fontWeight: 800, marginBottom: 6 }}>{isDe ? 'Eingereichte Daten' : 'Submitted data'}</div>
              <div style={{ border: '1px solid #e2e8f0', borderRadius: '0.7rem' }}>
                {selected.submitted_data.map((row, i) => (
                  <div key={row.label} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '0.55rem 0.8rem', borderTop: i ? '1px solid #f1f5f9' : 'none', fontSize: '0.85rem' }}>
                    <span style={{ color: '#64748b' }}>{row.label}</span>
                    <span style={{ fontWeight: 700, textAlign: 'right' }}>{row.value}</span>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <div style={{ fontWeight: 800, marginBottom: 6 }}>{isDe ? 'Dokumente' : 'Documents'}</div>
              {selected.documents.length === 0 ? (
                <div style={{ fontSize: '0.85rem', color: '#64748b' }}>—</div>
              ) : (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {selected.documents.map((d) => (
                    <button
                      key={`${d.kind}-${d.document_id}`}
                      type="button"
                      onClick={() => openDoc(d.document_id)}
                      style={{ ...btn('#ffffff', '#0f172a', '1px solid #e2e8f0'), fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}
                    >
                      <FileText size={14} /> {d.kind === 'answer' ? `${isDe ? 'Antwort' : 'Answer'}: ` : ''}
                      {d.filename}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ fontWeight: 800 }}>{isDe ? 'Bearbeitung' : 'Process'}</div>
              <label style={{ fontSize: '0.82rem', fontWeight: 700 }}>{isDe ? 'Antwort an den Mandanten *' : 'Reply to the client *'}</label>
              <textarea
                value={replyDraft}
                onChange={(e) => setReplyDraft(e.target.value)}
                rows={4}
                disabled={selected.status === 'done'}
                style={{ padding: '0.6rem', borderRadius: '0.6rem', border: '1px solid #cbd5e1', fontSize: '0.9rem', fontFamily: 'inherit', resize: 'vertical' }}
              />
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 8 }}>
                <label style={{ fontSize: '0.8rem', fontWeight: 700, display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {isDe ? 'Betrag, den der Mandant zahlen muss (optional)' : 'Amount for the client to pay (optional)'}
                  <input value={amountDraft} onChange={(e) => setAmountDraft(e.target.value)} placeholder="0,00" disabled={selected.status === 'done'} style={{ padding: '0.5rem', borderRadius: '0.5rem', border: '1px solid #cbd5e1' }} />
                </label>
                <label style={{ fontSize: '0.8rem', fontWeight: 700, display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {isDe ? 'Fällig am (optional)' : 'Due on (optional)'}
                  <input type="date" value={dueDraft} onChange={(e) => setDueDraft(e.target.value)} disabled={selected.status === 'done'} style={{ padding: '0.45rem', borderRadius: '0.5rem', border: '1px solid #cbd5e1' }} />
                </label>
                <label style={{ fontSize: '0.8rem', fontWeight: 700, display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {isDe ? 'Frist (aus dem Brief, ändern)' : 'Deadline (from the letter, change)'}
                  <input type="date" value={deadlineDraft} onChange={(e) => setDeadlineDraft(e.target.value)} disabled={selected.status === 'done'} style={{ padding: '0.45rem', borderRadius: '0.5rem', border: '1px solid #cbd5e1' }} />
                </label>
              </div>
              {selected.status !== 'done' ? (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {selected.status === 'new' && (
                    <button type="button" disabled={submitting} style={btn('#ffffff', '#0f172a', '1px solid #cbd5e1')} onClick={() => runAction('start_working')}>
                      {isDe ? 'Bearbeitung starten' : 'Start working'}
                    </button>
                  )}
                  <button type="button" disabled={submitting} style={btn('#10b981', '#ffffff')} onClick={() => runAction('done')}>
                    {isDe ? 'Erledigt' : 'Done'}
                  </button>
                  <button type="button" disabled={submitting} style={btn('#ffffff', '#b45309', '1px solid #fcd34d')} onClick={() => setAskOpen(true)}>
                    {isDe ? 'Mandant fragen' : 'Ask client'}
                  </button>
                  <button type="button" disabled={submitting} style={btn('#ffffff', '#475569', '1px solid #e2e8f0')} onClick={() => runAction('save')}>
                    {isDe ? 'Speichern' : 'Save'}
                  </button>
                </div>
              ) : (
                <div style={{ fontSize: '0.82rem', color: '#15803d', fontWeight: 700 }}>{isDe ? 'Erledigt – keine weiteren Schritte.' : 'Done – nothing more to do.'}</div>
              )}
            </div>

            <div style={{ background: '#f5f3ff', border: '1px solid #ddd6fe', borderRadius: '0.7rem', padding: '0.75rem', fontSize: '0.85rem' }}>
              <div style={{ fontWeight: 800, color: '#6d28d9', marginBottom: 2 }}>{isDe ? 'Das sieht der Mandant in der App' : 'What the client sees in the app'}</div>
              <div style={{ color: '#4c1d95' }}>{selected.client_app_status_text}</div>
            </div>

            {selected.history.length > 0 && (
              <div>
                <div style={{ fontWeight: 800, marginBottom: 6 }}>{isDe ? 'Verlauf' : 'History'}</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {selected.history.map((h, i) => (
                    <div key={i} style={{ fontSize: '0.8rem', color: '#475569' }}>
                      <span style={{ color: '#94a3b8' }}>{fmtDateTime(h.timestamp)}</span> · <b>{h.actor}</b> · {h.action}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div style={{ ...card, padding: '2rem', textAlign: 'center', color: '#64748b' }}>{isDe ? 'Eintrag links wählen.' : 'Choose an item on the left.'}</div>
        )}
      </div>
      )}

      {askOpen && selected && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1rem' }} onClick={() => !submitting && setAskOpen(false)}>
          <div style={{ ...card, padding: '1.25rem', width: '100%', maxWidth: 480, display: 'flex', flexDirection: 'column', gap: 10 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ fontWeight: 900, fontSize: '1.05rem' }}>{isDe ? 'Rückfrage an den Mandanten' : 'Query to the client'}</div>
            <div style={{ fontSize: '0.82rem', color: '#64748b' }}>
              {isDe ? 'Erscheint im roten Kasten beim Brief in der App. Der Mandant antwortet mit Text und/oder Datei.' : 'Shown in the red box on the letter in the app. The client answers with text and/or a file.'}
            </div>
            <textarea value={queryText} onChange={(e) => setQueryText(e.target.value)} rows={4} style={{ padding: '0.6rem', borderRadius: '0.6rem', border: '1px solid #cbd5e1', fontFamily: 'inherit' }} />
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button type="button" style={btn('#ffffff', '#0f172a', '1px solid #e2e8f0')} onClick={() => setAskOpen(false)}>
                {isDe ? 'Abbrechen' : 'Cancel'}
              </button>
              <button type="button" disabled={submitting || !queryText.trim()} style={btn('#b45309', '#ffffff')} onClick={() => runAction('ask_client', { query_message: queryText })}>
                {isDe ? 'Senden' : 'Send'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
