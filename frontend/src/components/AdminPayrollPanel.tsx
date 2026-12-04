import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Search, CheckCircle2, AlertCircle, Clock, FileText, Users, Zap, UserPlus } from 'lucide-react';
import type { Language } from '../translations';
import { useAuth } from '../context/AuthContext';
import { useSnackbar } from '../context/SnackbarContext';

const API_BASE =
  typeof window !== 'undefined' &&
  window.location.hostname !== 'localhost' &&
  window.location.hostname !== '127.0.0.1'
    ? '/api'
    : 'http://localhost:5000/api';

export type PayrollItemType =
  | 'immediate_notification'
  | 'new_employee'
  | 'timesheets'
  | 'sick_note'
  | 'pay_change'
  | 'leaving';

export type PayrollItemStatus = 'new' | 'in_progress' | 'query' | 'done';
export type PayrollEmployeeStatus = 'Active' | 'In review' | 'Data missing' | 'Left';

export interface PayrollAdminEmployee {
  id: string;
  pers_no: string;
  name: string;
  job: string;
  employment: string;
  since: string;
  status: PayrollEmployeeStatus;
}

export interface PayrollAdminItem {
  id: string;
  emp_id?: string | null;
  emp_name?: string | null;
  type: PayrollItemType;
  title: string;
  received_at: string;
  deadline_at: string;
  urgent: boolean;
  deadline_label: string;
  status: PayrollItemStatus;
  assignee: string;
  submitted_data: Array<{ label: string; value: string }>;
  documents: Array<{ filename: string }>;
  calculated_by_app?: Array<{ label: string; value: string }>;
  checklist: {
    sent_via_agenda?: boolean;
    activity_code_1_5?: string;
    personnel_no?: string;
    setup_registered?: boolean;
    hours_entered?: boolean;
    eau_retrieved?: boolean;
    processed?: boolean;
  };
  app_status_text: string;
  history: Array<{ at: string; text: string }>;
}

export interface ClientPayrollRecord {
  client_id: string;
  client_number: string;
  client_name: string;
  employees: PayrollAdminEmployee[];
  items: PayrollAdminItem[];
}

export interface PayrollSummaryRow {
  client_id: string;
  client_number: string;
  client_name: string;
  immediate_notification: number;
  immediate_urgent: boolean;
  new_employee: number;
  timesheets: number;
  timesheets_urgent: boolean;
  existing_employees: number;
  open_total: number;
  urgent: boolean;
}

type AreaType = null | 'immediate_notification' | 'new_employee' | 'timesheets' | 'existing_employees';

export const AdminPayrollPanel: React.FC<{
  lang: Language;
  initialClientId?: string | null;
  onClearInitialClient?: () => void;
  onOpenCountChange?: (count: number) => void;
}> = ({ lang, initialClientId, onClearInitialClient, onOpenCountChange }) => {
  const isDe = lang === 'de';
  const { token } = useAuth();
  const { success, error } = useSnackbar();

  const [clients, setClients] = useState<PayrollSummaryRow[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [selectedClient, setSelectedClient] = useState<ClientPayrollRecord | null>(null);
  const [area, setArea] = useState<AreaType>(null);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [selectedEmpId, setSelectedEmpId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'open' | 'all' | 'done'>('open');

  // Interactive form state for selected item
  const [activityCode, setActivityCode] = useState('');
  const [personnelNo, setPersonnelNo] = useState('');
  const [showAskBox, setShowAskBox] = useState(false);
  const [askText, setAskText] = useState('');

  const headers = useMemo(
    () => ({
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    }),
    [token]
  );

  const loadList = async (q = search) => {
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/admin/payroll?search=${encodeURIComponent(q)}`, { headers });
      const data = await res.json();
      if (data.ok) {
        setClients(data.clients || []);
        if (onOpenCountChange) onOpenCountChange(data.total_open_items || 0);
      }
    } catch {
      error(isDe ? 'Fehler beim Laden der Lohnbuchhaltung' : 'Failed to load payroll');
    } finally {
      setLoading(false);
    }
  };

  const loadClientDetail = async (clientIdOrNum: string) => {
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/admin/payroll/${encodeURIComponent(clientIdOrNum)}`, { headers });
      const data = await res.json();
      if (data.ok && data.record) {
        setSelectedClient(data.record);
      }
    } catch {
      error(isDe ? 'Mandantendaten konnten nicht geladen werden' : 'Failed to load client payroll');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadList('');
  }, []);

  useEffect(() => {
    if (initialClientId) {
      loadClientDetail(initialClientId);
      setArea(null);
      setSelectedEmpId(null);
      setSelectedItemId(null);
    }
  }, [initialClientId]);

  const areaItems = useMemo(() => {
    if (!selectedClient || !area || area === 'existing_employees') return [];
    return selectedClient.items.filter((i) => {
      if (i.type !== area) return false;
      if (statusFilter === 'open') return i.status !== 'done';
      if (statusFilter === 'done') return i.status === 'done';
      return true;
    });
  }, [selectedClient, area, statusFilter]);

  const selectedEmployee = useMemo(() => {
    if (!selectedClient || !selectedEmpId) return null;
    return selectedClient.employees.find((e) => e.id === selectedEmpId) || null;
  }, [selectedClient, selectedEmpId]);

  const empItems = useMemo(() => {
    if (!selectedClient || !selectedEmpId) return [];
    return selectedClient.items.filter((i) => i.emp_id === selectedEmpId);
  }, [selectedClient, selectedEmpId]);

  const activeItem = useMemo(() => {
    if (!selectedClient) return null;
    const pool = selectedEmpId ? empItems : areaItems;
    if (pool.length === 0) return null;
    return pool.find((i) => i.id === selectedItemId) || pool[0];
  }, [selectedClient, selectedEmpId, empItems, areaItems, selectedItemId]);

  useEffect(() => {
    if (activeItem) {
      setActivityCode(activeItem.checklist.activity_code_1_5 || '');
      setPersonnelNo(activeItem.checklist.personnel_no || '');
      setShowAskBox(false);
      setAskText('');
    }
  }, [activeItem?.id]);

  const runAction = async (
    itemId: string,
    action: 'start_working' | 'done' | 'ask_client' | 'assign',
    extra: {
      assignee?: string;
      query_text?: string;
      checklist?: Partial<PayrollAdminItem['checklist']>;
    } = {}
  ) => {
    if (!selectedClient || busy) return;
    setBusy(true);
    try {
      const res = await fetch(
        `${API_BASE}/admin/payroll/${encodeURIComponent(selectedClient.client_id)}/items/${encodeURIComponent(itemId)}/action`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({ action, ...extra }),
        }
      );
      const data = await res.json();
      if (!data.ok) {
        error(data.error || 'Action failed');
      } else {
        setSelectedClient(data.record);
        await loadList(search);
        success(
          action === 'done'
            ? isDe ? 'Erledigt markiert' : 'Marked as Done'
            : action === 'ask_client'
              ? isDe ? 'Rückfrage an Mandanten gesendet' : 'Query sent to client'
              : isDe ? 'Aktualisiert' : 'Updated'
        );
      }
    } catch {
      error('Network error');
    } finally {
      setBusy(false);
    }
  };

  const countOpenByType = (t: PayrollItemType | 'existing') => {
    if (!selectedClient) return { count: 0, urgent: false };
    const open = selectedClient.items.filter((i) => i.status !== 'done');
    const matched =
      t === 'existing'
        ? open.filter((i) => i.type === 'sick_note' || i.type === 'pay_change' || i.type === 'leaving')
        : open.filter((i) => i.type === t);
    return { count: matched.length, urgent: matched.some((i) => i.urgent) };
  };

  const statusBadgeStyle = (st: PayrollEmployeeStatus): React.CSSProperties => {
    if (st === 'Active') return { background: '#dcfce7', color: '#15803d', border: '1px solid #bbf7d0' };
    if (st === 'In review') return { background: '#fef3c7', color: '#b45309', border: '1px solid #fde68a' };
    if (st === 'Data missing') return { background: '#fee2e2', color: '#b91c1c', border: '1px solid #fecaca' };
    return { background: '#f1f5f9', color: '#475569', border: '1px solid #cbd5e1' };
  };

  const renderItemDetail = (item: PayrollAdminItem) => (
    <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '0.875rem', padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem', flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#2563eb' }}>
            {selectedClient?.client_name} · KdNr {selectedClient?.client_number}
          </div>
          <h3 style={{ margin: '0.2rem 0 0', fontSize: '1.15rem', fontWeight: 800, color: '#0f172a' }}>
            {item.title}
          </h3>
          <div style={{ marginTop: '0.4rem', display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', fontSize: '0.78rem', color: '#64748b' }}>
            <span>Received: {item.received_at}</span>
            <span>· Deadline: {item.deadline_at}</span>
            <span style={{ background: item.urgent ? '#fee2e2' : '#f1f5f9', color: item.urgent ? '#b91c1c' : '#475569', padding: '0.12rem 0.5rem', borderRadius: '9999px', fontWeight: 700 }}>
              {item.deadline_label}
            </span>
            <span style={{ background: item.status === 'done' ? '#dcfce7' : item.status === 'query' ? '#fef3c7' : '#dbeafe', color: item.status === 'done' ? '#15803d' : item.status === 'query' ? '#b45309' : '#1d4ed8', padding: '0.12rem 0.5rem', borderRadius: '9999px', fontWeight: 700 }}>
              {item.status === 'new' ? 'New' : item.status === 'in_progress' ? 'In progress' : item.status === 'query' ? 'Query' : 'Done'}
            </span>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
          <span style={{ fontSize: '0.78rem', color: '#64748b', fontWeight: 600 }}>Assignee:</span>
          <select
            value={item.assignee}
            onChange={(e) => runAction(item.id, 'assign', { assignee: e.target.value })}
            style={{ padding: '0.35rem 0.6rem', borderRadius: '0.45rem', border: '1px solid #cbd5e1', background: '#f8fafc', fontSize: '0.82rem', fontWeight: 600, color: '#0f172a' }}
          >
            <option value="M. Niazi">M. Niazi</option>
            <option value="Mustafa">Mustafa</option>
          </select>
        </div>
      </div>

      {/* Submitted data */}
      <div style={{ border: '1px solid #e2e8f0', borderRadius: '0.65rem', overflow: 'hidden' }}>
        <div style={{ background: '#f8fafc', padding: '0.5rem 0.85rem', fontSize: '0.75rem', fontWeight: 700, color: '#475569', borderBottom: '1px solid #e2e8f0' }}>
          {isDe ? 'Eingereichte Daten' : 'Submitted data'}
        </div>
        {item.submitted_data.map((row, idx) => (
          <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', padding: '0.55rem 0.85rem', borderBottom: idx < item.submitted_data.length - 1 ? '1px solid #f1f5f9' : 'none', fontSize: '0.84rem' }}>
            <span style={{ color: '#64748b' }}>{row.label}</span>
            <span style={{ color: '#0f172a', fontWeight: 700 }}>{row.value}</span>
          </div>
        ))}
      </div>

      {/* Documents */}
      {item.documents.length > 0 && (
        <div>
          <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#475569', marginBottom: '0.35rem' }}>Documents</div>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            {item.documents.map((d, i) => (
              <span key={i} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', padding: '0.4rem 0.7rem', borderRadius: '0.45rem', background: '#f8fafc', border: '1px solid #cbd5e1', fontSize: '0.8rem', fontWeight: 600, color: '#0f172a' }}>
                <FileText size={14} color="#2563eb" /> {d.filename}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Calculated by the app (New employee) */}
      {item.calculated_by_app && item.calculated_by_app.length > 0 && (
        <div style={{ border: '1px solid #e2e8f0', borderRadius: '0.65rem', overflow: 'hidden' }}>
          <div style={{ background: '#f8fafc', padding: '0.5rem 0.85rem', fontSize: '0.75rem', fontWeight: 700, color: '#475569', borderBottom: '1px solid #e2e8f0' }}>
            Calculated by the app
          </div>
          {item.calculated_by_app.map((row, idx) => (
            <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', padding: '0.55rem 0.85rem', borderBottom: idx < item.calculated_by_app!.length - 1 ? '1px solid #f1f5f9' : 'none', fontSize: '0.84rem' }}>
              <span style={{ color: '#64748b' }}>{row.label}</span>
              <span style={{ color: '#0f172a', fontWeight: 700, fontFamily: 'monospace' }}>{row.value}</span>
            </div>
          ))}
        </div>
      )}

      {/* Process checklist */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem', paddingTop: '0.25rem' }}>
        <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#334155' }}>Process</div>

        {item.type === 'immediate_notification' && (
          <>
            <div style={{ background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', padding: '0.6rem 0.85rem', borderRadius: '0.5rem', fontSize: '0.82rem', fontWeight: 700 }}>
              Transmit in Agenda before work starts.
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', fontWeight: 600, color: '#0f172a', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={Boolean(item.checklist.sent_via_agenda)}
                onChange={(e) =>
                  runAction(item.id, 'start_working', { checklist: { sent_via_agenda: e.target.checked } })
                }
              />
              Immediate notification sent via Agenda
            </label>
          </>
        )}

        {item.type === 'new_employee' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#334155', marginBottom: '0.25rem' }}>
                Activity code digits 1–5 (Agenda list) *
              </label>
              <input
                value={activityCode}
                onChange={(e) => setActivityCode(e.target.value)}
                placeholder="e.g. 63302"
                style={{ width: '100%', padding: '0.5rem 0.75rem', borderRadius: '0.45rem', border: '1px solid #cbd5e1', fontSize: '0.85rem' }}
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#334155', marginBottom: '0.25rem' }}>
                Personnel no. in Agenda *
              </label>
              <input
                value={personnelNo}
                onChange={(e) => setPersonnelNo(e.target.value)}
                placeholder="e.g. 1005"
                style={{ width: '100%', padding: '0.5rem 0.75rem', borderRadius: '0.45rem', border: '1px solid #cbd5e1', fontSize: '0.85rem' }}
              />
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', fontWeight: 600, color: '#0f172a', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={Boolean(item.checklist.setup_registered)}
                onChange={(e) =>
                  runAction(item.id, 'start_working', {
                    checklist: {
                      activity_code_1_5: activityCode,
                      personnel_no: personnelNo,
                      setup_registered: e.target.checked,
                    },
                  })
                }
              />
              Set up in Agenda and registered
            </label>
          </div>
        )}

        {item.type === 'timesheets' && (
          <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', fontWeight: 600, color: '#0f172a', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={Boolean(item.checklist.hours_entered)}
              onChange={(e) =>
                runAction(item.id, 'start_working', { checklist: { hours_entered: e.target.checked } })
              }
            />
            Hours entered in Agenda
          </label>
        )}

        {item.type === 'sick_note' && (
          <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', fontWeight: 600, color: '#0f172a', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={Boolean(item.checklist.eau_retrieved)}
              onChange={(e) =>
                runAction(item.id, 'start_working', { checklist: { eau_retrieved: e.target.checked } })
              }
            />
            eAU retrieved and entered in Agenda
          </label>
        )}

        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.25rem' }}>
          {item.status !== 'done' && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => runAction(item.id, 'start_working')}
                style={{ padding: '0.45rem 0.9rem', borderRadius: '0.45rem', border: '1px solid #cbd5e1', background: '#f8fafc', color: '#0f172a', fontWeight: 700, fontSize: '0.82rem', cursor: 'pointer' }}
              >
                Start working
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  runAction(item.id, 'done', {
                    checklist:
                      item.type === 'new_employee'
                        ? { activity_code_1_5: activityCode, personnel_no: personnelNo }
                        : undefined,
                  })
                }
                style={{ padding: '0.45rem 0.95rem', borderRadius: '0.45rem', border: 'none', background: '#16a34a', color: '#ffffff', fontWeight: 700, fontSize: '0.82rem', cursor: 'pointer' }}
              >
                Done
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setShowAskBox((v) => !v)}
                style={{ padding: '0.45rem 0.9rem', borderRadius: '0.45rem', border: '1px solid #cbd5e1', background: '#ffffff', color: '#0f172a', fontWeight: 700, fontSize: '0.82rem', cursor: 'pointer' }}
              >
                Ask client
              </button>
            </>
          )}
        </div>

        {showAskBox && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', background: '#fffbeb', padding: '0.75rem', borderRadius: '0.55rem', border: '1px solid #fde68a' }}>
            <textarea
              rows={2}
              value={askText}
              onChange={(e) => setAskText(e.target.value)}
              placeholder="Your question to the client ..."
              style={{ width: '100%', padding: '0.5rem', borderRadius: '0.4rem', border: '1px solid #cbd5e1', fontSize: '0.82rem' }}
            />
            <div style={{ display: 'flex', gap: '0.45rem' }}>
              <button
                type="button"
                disabled={busy}
                onClick={() => runAction(item.id, 'ask_client', { query_text: askText })}
                style={{ padding: '0.4rem 0.85rem', borderRadius: '0.4rem', border: 'none', background: '#d97706', color: '#ffffff', fontWeight: 700, fontSize: '0.8rem', cursor: 'pointer' }}
              >
                Send query
              </button>
              <button
                type="button"
                onClick={() => setShowAskBox(false)}
                style={{ padding: '0.4rem 0.85rem', borderRadius: '0.4rem', border: '1px solid #cbd5e1', background: '#ffffff', color: '#475569', fontWeight: 600, fontSize: '0.8rem', cursor: 'pointer' }}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Violet client app sync preview */}
      <div style={{ background: '#f5f3ff', border: '1px solid #ddd6fe', color: '#5b21b6', padding: '0.6rem 0.85rem', borderRadius: '0.55rem', fontSize: '0.82rem', fontWeight: 600 }}>
        The client sees in the app: <strong>{item.app_status_text}</strong>
      </div>

      {/* History */}
      <div>
        <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#64748b', marginBottom: '0.35rem' }}>History</div>
        {item.history.map((h, idx) => (
          <div key={idx} style={{ fontSize: '0.78rem', color: '#475569', display: 'flex', alignItems: 'center', gap: '0.4rem', padding: '0.15rem 0' }}>
            <span style={{ width: '7px', height: '7px', borderRadius: '9999px', background: '#16a34a', display: 'inline-block' }} />
            <span style={{ color: '#64748b' }}>{h.at}</span>
            <span>{h.text}</span>
          </div>
        ))}
      </div>
    </div>
  );

  // LEVEL 1: CLIENTS TABLE
  if (!selectedClient) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
          <div style={{ position: 'relative', minWidth: '280px', flex: '1 1 280px', maxWidth: '420px' }}>
            <Search size={16} color="#64748b" style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)' }} />
            <input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                loadList(e.target.value);
              }}
              placeholder={isDe ? 'Mandant suchen: Name oder Nr.' : 'Search client: name or no.'}
              style={{ width: '100%', padding: '0.55rem 0.75rem 0.55rem 2.25rem', borderRadius: '0.55rem', border: '1px solid #cbd5e1', background: '#ffffff', fontSize: '0.875rem', color: '#0f172a' }}
            />
          </div>
        </div>

        <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '0.875rem', overflow: 'hidden' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.875rem' }}>
            <thead>
              <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569', fontSize: '0.78rem' }}>
                <th style={{ padding: '0.75rem 1rem' }}>No.</th>
                <th style={{ padding: '0.75rem 1rem' }}>Client</th>
                <th style={{ padding: '0.75rem 1rem' }}>Immediate notification</th>
                <th style={{ padding: '0.75rem 1rem' }}>New employee</th>
                <th style={{ padding: '0.75rem 1rem' }}>Timesheets</th>
                <th style={{ padding: '0.75rem 1rem' }}>Existing employees</th>
              </tr>
            </thead>
            <tbody>
              {loading && clients.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ padding: '2rem', textAlign: 'center', color: '#64748b' }}>Loading payroll...</td>
                </tr>
              ) : clients.map((c) => (
                <tr
                  key={c.client_id}
                  onClick={() => {
                    loadClientDetail(c.client_id);
                    setArea(null);
                    setSelectedEmpId(null);
                  }}
                  style={{
                    borderBottom: '1px solid #f1f5f9',
                    cursor: 'pointer',
                    borderLeft: c.urgent ? '4px solid #dc2626' : '4px solid transparent',
                  }}
                >
                  <td style={{ padding: '0.85rem 1rem', color: '#64748b', fontWeight: 600 }}>{c.client_number}</td>
                  <td style={{ padding: '0.85rem 1rem', color: '#0f172a', fontWeight: 700 }}>{c.client_name}</td>
                  <td style={{ padding: '0.85rem 1rem' }}>
                    {c.immediate_notification > 0 ? (
                      <span style={{ background: '#fee2e2', color: '#b91c1c', padding: '0.18rem 0.55rem', borderRadius: '0.35rem', fontWeight: 800, fontSize: '0.78rem' }}>
                        {c.immediate_notification}
                      </span>
                    ) : '–'}
                  </td>
                  <td style={{ padding: '0.85rem 1rem' }}>
                    {c.new_employee > 0 ? (
                      <span style={{ background: '#fef3c7', color: '#b45309', padding: '0.18rem 0.55rem', borderRadius: '0.35rem', fontWeight: 800, fontSize: '0.78rem' }}>
                        {c.new_employee}
                      </span>
                    ) : '–'}
                  </td>
                  <td style={{ padding: '0.85rem 1rem' }}>
                    {c.timesheets > 0 ? (
                      <span style={{ background: c.timesheets_urgent ? '#fee2e2' : '#fef3c7', color: c.timesheets_urgent ? '#b91c1c' : '#b45309', padding: '0.18rem 0.55rem', borderRadius: '0.35rem', fontWeight: 800, fontSize: '0.78rem' }}>
                        {c.timesheets}
                      </span>
                    ) : '–'}
                  </td>
                  <td style={{ padding: '0.85rem 1rem' }}>
                    {c.existing_employees > 0 ? (
                      <span style={{ background: '#fef3c7', color: '#b45309', padding: '0.18rem 0.55rem', borderRadius: '0.35rem', fontWeight: 800, fontSize: '0.78rem' }}>
                        {c.existing_employees}
                      </span>
                    ) : '–'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  const immStats = countOpenByType('immediate_notification');
  const newStats = countOpenByType('new_employee');
  const tsStats = countOpenByType('timesheets');
  const exStats = countOpenByType('existing');
  const activeEmpCount = selectedClient.employees.filter((e) => e.status === 'Active').length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      {/* Breadcrumb */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', fontSize: '0.875rem' }}>
        <button
          type="button"
          onClick={() => {
            setSelectedClient(null);
            setArea(null);
            setSelectedEmpId(null);
            if (onClearInitialClient) onClearInitialClient();
          }}
          style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', border: 'none', background: 'transparent', color: '#2563eb', fontWeight: 700, cursor: 'pointer', padding: 0 }}
        >
          <ArrowLeft size={15} /> All clients
        </button>
        <span style={{ color: '#94a3b8' }}>›</span>
        <button
          type="button"
          onClick={() => {
            setArea(null);
            setSelectedEmpId(null);
          }}
          style={{ border: 'none', background: 'transparent', color: area ? '#2563eb' : '#0f172a', fontWeight: 700, cursor: area ? 'pointer' : 'default', padding: 0 }}
        >
          {selectedClient.client_number} · {selectedClient.client_name}
        </button>
        {area && (
          <>
            <span style={{ color: '#94a3b8' }}>›</span>
            <button
              type="button"
              onClick={() => setSelectedEmpId(null)}
              style={{ border: 'none', background: 'transparent', color: selectedEmployee ? '#2563eb' : '#0f172a', fontWeight: 700, cursor: selectedEmployee ? 'pointer' : 'default', padding: 0 }}
            >
              {area === 'immediate_notification'
                ? 'Immediate notification'
                : area === 'new_employee'
                  ? 'New employee'
                  : area === 'timesheets'
                    ? 'Timesheets'
                    : 'Existing employees'}
            </button>
          </>
        )}
        {selectedEmployee && (
          <>
            <span style={{ color: '#94a3b8' }}>›</span>
            <span style={{ color: '#0f172a', fontWeight: 700 }}>{selectedEmployee.name}</span>
          </>
        )}
      </div>

      {/* LEVEL 2: 4 TILES */}
      {!area && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '1rem' }}>
          {[
            {
              key: 'immediate_notification' as const,
              icon: <Zap size={18} color="#d97706" />,
              title: 'Immediate notification',
              sub: 'Report new staff before work starts',
              stats: immStats,
            },
            {
              key: 'new_employee' as const,
              icon: <UserPlus size={18} color="#2563eb" />,
              title: 'New employee',
              sub: 'Personnel form from the app',
              stats: newStats,
            },
            {
              key: 'timesheets' as const,
              icon: <Clock size={18} color="#7c3aed" />,
              title: 'Timesheets',
              sub: 'Hours of the month',
              stats: tsStats,
            },
            {
              key: 'existing_employees' as const,
              icon: <Users size={18} color="#16a34a" />,
              title: 'Existing employees',
              sub: `${activeEmpCount} Active`,
              stats: exStats,
            },
          ].map((tile) => (
            <div
              key={tile.key}
              onClick={() => {
                setArea(tile.key);
                setSelectedEmpId(null);
                setSelectedItemId(null);
              }}
              style={{
                background: '#ffffff',
                border: '1px solid #e2e8f0',
                borderRadius: '0.875rem',
                padding: '1.25rem',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.65rem',
                boxShadow: '0 1px 2px rgba(15, 23, 42, 0.04)',
              }}
            >
              <div>{tile.icon}</div>
              <div>
                <div style={{ fontSize: '1.05rem', fontWeight: 800, color: '#0f172a' }}>{tile.title}</div>
                <div style={{ fontSize: '0.82rem', color: '#64748b', marginTop: '0.15rem' }}>{tile.sub}</div>
              </div>
              <div>
                {tile.stats.count === 0 ? (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', background: '#dcfce7', color: '#15803d', padding: '0.2rem 0.6rem', borderRadius: '0.4rem', fontSize: '0.78rem', fontWeight: 700 }}>
                    <CheckCircle2 size={14} /> nothing open
                  </span>
                ) : (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', background: tile.stats.urgent ? '#fee2e2' : '#fef3c7', color: tile.stats.urgent ? '#b91c1c' : '#b45309', padding: '0.2rem 0.6rem', borderRadius: '0.4rem', fontSize: '0.78rem', fontWeight: 800 }}>
                    <AlertCircle size={14} /> {tile.stats.count} open{tile.stats.urgent ? ' · urgent' : ''}
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* LEVEL 3a: IMMEDIATE / NEW EMPLOYEE / TIMESHEETS */}
      {area && area !== 'existing_employees' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(260px, 340px) 1fr', gap: '1rem', alignItems: 'start' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              style={{ padding: '0.5rem 0.75rem', borderRadius: '0.5rem', border: '1px solid #cbd5e1', background: '#ffffff', fontSize: '0.85rem', fontWeight: 600 }}
            >
              <option value="open">Open</option>
              <option value="all">All</option>
              <option value="done">Done</option>
            </select>

            {areaItems.length === 0 ? (
              <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '0.75rem', padding: '1.25rem', color: '#64748b', fontSize: '0.85rem' }}>
                No items in this view.
              </div>
            ) : areaItems.map((it) => {
              const active = activeItem?.id === it.id;
              return (
                <div
                  key={it.id}
                  onClick={() => setSelectedItemId(it.id)}
                  style={{
                    background: active ? '#eff6ff' : '#ffffff',
                    border: active ? '1px solid #93c5fd' : '1px solid #e2e8f0',
                    borderLeft: it.urgent ? '4px solid #dc2626' : '4px solid #3b82f6',
                    borderRadius: '0.65rem',
                    padding: '0.85rem',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                    <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#64748b' }}>
                      {selectedClient.client_name}
                    </span>
                    <span style={{ fontSize: '0.72rem', fontWeight: 700, background: it.urgent ? '#fee2e2' : '#f1f5f9', color: it.urgent ? '#b91c1c' : '#475569', padding: '0.1rem 0.45rem', borderRadius: '0.35rem' }}>
                      {it.deadline_label}
                    </span>
                  </div>
                  <div style={{ fontSize: '0.9rem', fontWeight: 800, color: '#0f172a', marginTop: '0.25rem' }}>{it.title}</div>
                  <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: '0.25rem' }}>
                    Received {it.received_at} · {it.assignee}
                  </div>
                </div>
              );
            })}
          </div>

          <div>
            {activeItem ? renderItemDetail(activeItem) : (
              <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '0.875rem', padding: '2rem', color: '#64748b', textAlign: 'center' }}>
                Select an item to process
              </div>
            )}
          </div>
        </div>
      )}

      {/* LEVEL 3b: EXISTING EMPLOYEES TABLE */}
      {area === 'existing_employees' && !selectedEmployee && (
        <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '0.875rem', overflow: 'hidden' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.875rem' }}>
            <thead>
              <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569', fontSize: '0.78rem' }}>
                <th style={{ padding: '0.75rem 1rem' }}>Employee</th>
                <th style={{ padding: '0.75rem 1rem' }}>Pers. no.</th>
                <th style={{ padding: '0.75rem 1rem' }}>Job</th>
                <th style={{ padding: '0.75rem 1rem' }}>Employment</th>
                <th style={{ padding: '0.75rem 1rem' }}>Since</th>
                <th style={{ padding: '0.75rem 1rem' }}>Status</th>
                <th style={{ padding: '0.75rem 1rem' }}>Open items</th>
              </tr>
            </thead>
            <tbody>
              {selectedClient.employees.map((emp) => {
                const openForEmp = selectedClient.items.filter((i) => i.emp_id === emp.id && i.status !== 'done');
                return (
                  <tr
                    key={emp.id}
                    onClick={() => {
                      setSelectedEmpId(emp.id);
                      setSelectedItemId(null);
                    }}
                    style={{ borderBottom: '1px solid #f1f5f9', cursor: 'pointer' }}
                  >
                    <td style={{ padding: '0.8rem 1rem', fontWeight: 700, color: '#0f172a' }}>{emp.name}</td>
                    <td style={{ padding: '0.8rem 1rem', fontFamily: 'monospace', color: '#475569' }}>{emp.pers_no}</td>
                    <td style={{ padding: '0.8rem 1rem', color: '#334155' }}>{emp.job}</td>
                    <td style={{ padding: '0.8rem 1rem', color: '#334155' }}>{emp.employment}</td>
                    <td style={{ padding: '0.8rem 1rem', color: '#475569' }}>{emp.since}</td>
                    <td style={{ padding: '0.8rem 1rem' }}>
                      <span style={{ ...statusBadgeStyle(emp.status), padding: '0.16rem 0.55rem', borderRadius: '0.35rem', fontSize: '0.75rem', fontWeight: 700 }}>
                        {emp.status}
                      </span>
                    </td>
                    <td style={{ padding: '0.8rem 1rem' }}>
                      {openForEmp.length === 0 ? '–' : openForEmp.map((oi) => (
                        <span key={oi.id} style={{ background: '#fee2e2', color: '#b91c1c', padding: '0.16rem 0.5rem', borderRadius: '0.35rem', fontSize: '0.74rem', fontWeight: 700, marginRight: '0.35rem' }}>
                          {oi.type === 'sick_note' ? 'Sick note' : oi.type === 'pay_change' ? 'Pay/hours change' : oi.type === 'new_employee' ? 'New employee' : oi.type === 'immediate_notification' ? 'Immediate notification' : 'Leaving'}
                        </span>
                      ))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* LEVEL 4: EMPLOYEE CARD + ALL ITEMS OF THIS EMPLOYEE */}
      {area === 'existing_employees' && selectedEmployee && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '0.875rem', padding: '1.25rem' }}>
            <h3 style={{ margin: '0 0 0.75rem', fontSize: '1.15rem', fontWeight: 800, color: '#0f172a' }}>{selectedEmployee.name}</h3>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.75rem', fontSize: '0.85rem' }}>
              <div><span style={{ color: '#64748b' }}>Pers. no.:</span> <strong>{selectedEmployee.pers_no}</strong></div>
              <div><span style={{ color: '#64748b' }}>Job:</span> <strong>{selectedEmployee.job}</strong></div>
              <div><span style={{ color: '#64748b' }}>Employment:</span> <strong>{selectedEmployee.employment}</strong></div>
              <div><span style={{ color: '#64748b' }}>Since:</span> <strong>{selectedEmployee.since}</strong></div>
              <div><span style={{ color: '#64748b' }}>Status:</span> <span style={{ ...statusBadgeStyle(selectedEmployee.status), padding: '0.12rem 0.5rem', borderRadius: '0.35rem', fontWeight: 700 }}>{selectedEmployee.status}</span></div>
            </div>
          </div>

          <div style={{ fontSize: '0.85rem', fontWeight: 700, color: '#334155' }}>All items of this employee</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(260px, 340px) 1fr', gap: '1rem', alignItems: 'start' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
              {empItems.length === 0 ? (
                <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '0.75rem', padding: '1rem', color: '#64748b', fontSize: '0.85rem' }}>
                  No payroll items for this employee.
                </div>
              ) : empItems.map((it) => {
                const active = activeItem?.id === it.id;
                return (
                  <div
                    key={it.id}
                    onClick={() => setSelectedItemId(it.id)}
                    style={{
                      background: active ? '#eff6ff' : '#ffffff',
                      border: active ? '1px solid #93c5fd' : '1px solid #e2e8f0',
                      borderLeft: it.urgent ? '4px solid #dc2626' : '4px solid #d97706',
                      borderRadius: '0.65rem',
                      padding: '0.85rem',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ fontSize: '0.88rem', fontWeight: 800, color: '#0f172a' }}>{it.title}</div>
                    <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: '0.2rem' }}>
                      Received {it.received_at} · {it.deadline_label}
                    </div>
                  </div>
                );
              })}
            </div>
            <div>{activeItem ? renderItemDetail(activeItem) : null}</div>
          </div>
        </div>
      )}
    </div>
  );
};
