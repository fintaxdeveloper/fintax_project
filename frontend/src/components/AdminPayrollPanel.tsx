import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Search, CheckCircle2, AlertCircle, Clock, FileText, Users, Zap, UserPlus } from 'lucide-react';
import { openAuthenticatedFileInNewTab } from '../utils/authFile';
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
  documents: Array<{ filename: string; document_id?: string }>;
  calculated_by_app?: Array<{ label: string; value: string }>;
  query?: { text: string; asked_at: string; asked_by: string } | null;
  client_replies?: Array<{ at: string; text: string; files: Array<{ filename: string; document_id: string }> }>;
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

type AreaType = null | 'immediate_notification' | 'new_employee' | 'timesheets' | 'existing_employees' | 'payslips';

export interface PayslipPage {
  id: string;
  upload_id: string;
  period: string;
  page_no: number;
  kind: 'payslip' | 'journal' | 'other';
  emp_id: string | null;
  emp_name: string | null;
  pers_no: string | null;
  gross: number | null;
  net: number | null;
  payout_type: 'bank' | 'cash' | null;
  payout_last4: string | null;
  payout_bank: string | null;
  file_name: string;
  assigned_by: 'ai' | 'manual' | null;
  receipt_status: 'filed' | 'pending' | null;
  receipt_source: 'bank' | 'cash' | null;
  receipt_label: string | null;
}

export interface PayslipMonth {
  period: string;
  upload: { id: string; original_filename: string; uploaded_at: string; page_count: number };
  pages: PayslipPage[];
  distributed: number;
  unassigned: number;
  receipts_filed: number;
  receipts_pending: number;
}

const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTHS_DE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

/** Payroll month = previous calendar month (payroll is done after month end). */
function defaultPayrollPeriod(): string {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function lastPeriods(n: number): string[] {
  const out: string[] = [];
  const d = new Date();
  d.setDate(1);
  for (let i = 0; i < n; i++) {
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
    d.setMonth(d.getMonth() - 1);
  }
  return out;
}

function fmtEur(v: number | null): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '–';
  return `${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
}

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
  // Staff from User Management (assignee dropdown)
  const [staffNames, setStaffNames] = useState<string[]>([]);

  // Payslips (fifth tile)
  const [payslipMonths, setPayslipMonths] = useState<PayslipMonth[]>([]);
  const [payslipPeriod, setPayslipPeriod] = useState<string>(defaultPayrollPeriod());
  const [payslipUploading, setPayslipUploading] = useState(false);
  const [payslipDragOver, setPayslipDragOver] = useState(false);
  const [collapsedPeriods, setCollapsedPeriods] = useState<Record<string, boolean>>({});
  const [assignChoice, setAssignChoice] = useState<Record<string, string>>({});
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  const periodLabel = (period: string) => {
    const [y, m] = period.split('-').map(Number);
    const names = isDe ? MONTHS_DE : MONTHS_EN;
    return `${names[(m || 1) - 1]} ${y}`;
  };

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
    if (!selectedClient || !area || area === 'existing_employees' || area === 'payslips') return [];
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
        if (action === 'ask_client') {
          setAskText('');
          setShowAskBox(false);
        }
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

  const loadPayslips = async (clientId: string) => {
    try {
      const res = await fetch(`${API_BASE}/admin/payroll/${encodeURIComponent(clientId)}/payslips`, { headers });
      const data = await res.json();
      if (data.ok) setPayslipMonths(data.months || []);
    } catch {
      // tile simply shows no months
    }
  };

  useEffect(() => {
    setPayslipMonths([]);
    if (selectedClient?.client_id) loadPayslips(selectedClient.client_id);
  }, [selectedClient?.client_id]);

  const uploadPayslipPdf = async (file: File | null | undefined) => {
    if (!file || !selectedClient || payslipUploading) return;
    if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') {
      error(isDe ? 'Bitte eine PDF-Datei wählen.' : 'Please choose a PDF file.');
      return;
    }
    const existing = payslipMonths.find((m) => m.period === payslipPeriod);
    if (
      existing &&
      !window.confirm(
        isDe
          ? `Für ${periodLabel(payslipPeriod)} gibt es bereits eine Datei. Neu verteilen?`
          : `${periodLabel(payslipPeriod)} already has a file. Replace and distribute again?`
      )
    ) {
      return;
    }
    setPayslipUploading(true);
    try {
      const fd = new FormData();
      fd.append('period', payslipPeriod);
      fd.append('file', file);
      const res = await fetch(`${API_BASE}/admin/payroll/${encodeURIComponent(selectedClient.client_id)}/payslips`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: fd,
      });
      const data = await res.json();
      if (!data.ok) {
        error(data.error || 'Upload failed');
      } else {
        setPayslipMonths(data.months || []);
        const m = (data.months || []).find((x: PayslipMonth) => x.period === payslipPeriod);
        success(
          isDe
            ? `${m?.distributed ?? 0} Lohnabrechnung(en) verteilt${m?.unassigned ? `, ${m.unassigned} Seite(n) manuell zuordnen` : ''}`
            : `${m?.distributed ?? 0} payslip(s) distributed${m?.unassigned ? `, ${m.unassigned} page(s) to assign manually` : ''}`
        );
      }
    } catch {
      error('Network error');
    } finally {
      setPayslipUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const assignPayslipPage = async (pageId: string, choice: string) => {
    if (!selectedClient || busy) return;
    if (!choice) {
      error(isDe ? 'Bitte Mitarbeiter wählen.' : 'Please choose an employee.');
      return;
    }
    setBusy(true);
    try {
      const body = choice === '__journal' ? { emp_id: null, kind: 'journal' } : choice === '__other' ? { emp_id: null, kind: 'other' } : { emp_id: choice, kind: 'payslip' };
      const res = await fetch(
        `${API_BASE}/admin/payroll/${encodeURIComponent(selectedClient.client_id)}/payslips/pages/${encodeURIComponent(pageId)}/assign`,
        { method: 'POST', headers, body: JSON.stringify(body) }
      );
      const data = await res.json();
      if (!data.ok) error(data.error || 'Assignment failed');
      else {
        setPayslipMonths(data.months || []);
        success(isDe ? 'Zugeordnet' : 'Assigned');
      }
    } catch {
      error('Network error');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${API_BASE}/admin/users`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
        if (!res.ok) return;
        const data = await res.json();
        const names = (Array.isArray(data) ? data : [])
          .filter((u: any) => u && u.role !== 'CLIENT' && u.is_active !== false && u.created_via !== 'NEW_CLIENT' && String(u.name || '').trim())
          .map((u: any) => String(u.name).trim())
          .filter((n: string, i: number, arr: string[]) => arr.indexOf(n) === i)
          .sort((a: string, b: string) => a.localeCompare(b));
        if (!cancelled) setStaffNames(names);
      } catch {
        // keep empty list
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);

  const openItemDocument = (doc: { filename: string; document_id?: string }) => {
    if (!selectedClient) return;
    const qs = new URLSearchParams();
    if (doc.document_id) qs.set('document_id', doc.document_id);
    qs.set('filename', doc.filename);
    openAuthenticatedFileInNewTab(
      `${API_BASE}/admin/clients/${encodeURIComponent(selectedClient.client_id)}/file?${qs.toString()}`
    ).catch((e) => error(e?.message || 'File could not be opened'));
  };

  const fmtIso = (iso: string) => {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleString(isDe ? 'de-DE' : 'en-GB', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' });
  };

  const openPayslipPage = (pageId: string) => {
    if (!selectedClient) return;
    openAuthenticatedFileInNewTab(
      `${API_BASE}/admin/payroll/${encodeURIComponent(selectedClient.client_id)}/payslips/pages/${encodeURIComponent(pageId)}/file`
    ).catch((e) => error(e?.message || 'File could not be opened'));
  };

  const openPayslipUpload = (uploadId: string) => {
    if (!selectedClient) return;
    openAuthenticatedFileInNewTab(
      `${API_BASE}/admin/payroll/${encodeURIComponent(selectedClient.client_id)}/payslips/uploads/${encodeURIComponent(uploadId)}/file`
    ).catch((e) => error(e?.message || 'File could not be opened'));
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
            value={item.assignee || ''}
            onChange={(e) => e.target.value && runAction(item.id, 'assign', { assignee: e.target.value })}
            style={{ padding: '0.35rem 0.6rem', borderRadius: '0.45rem', border: '1px solid #cbd5e1', background: '#f8fafc', fontSize: '0.82rem', fontWeight: 600, color: '#0f172a' }}
          >
            <option value="">{isDe ? '– nicht zugewiesen –' : '– unassigned –'}</option>
            {[...staffNames, ...(item.assignee && !staffNames.includes(item.assignee) ? [item.assignee] : [])].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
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
              <button
                key={i}
                type="button"
                onClick={() => openItemDocument(d)}
                title={isDe ? 'Dokument öffnen' : 'Open document'}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', padding: '0.4rem 0.7rem', borderRadius: '0.45rem', background: '#f8fafc', border: '1px solid #cbd5e1', fontSize: '0.8rem', fontWeight: 600, color: '#0f172a', cursor: 'pointer' }}
              >
                <FileText size={14} color="#2563eb" /> {d.filename}
              </button>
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

      {/* Open question to the client */}
      {item.status === 'query' && item.query?.text && (
        <div style={{ background: '#fffbeb', border: '1px solid #fde68a', borderRadius: '0.55rem', padding: '0.65rem 0.85rem', fontSize: '0.84rem', color: '#92400e' }}>
          <div style={{ fontWeight: 800, marginBottom: '0.2rem' }}>
            {isDe ? 'Offene Rückfrage an den Mandanten' : 'Open question to the client'}
            <span style={{ fontWeight: 500, color: '#b45309' }}> · {item.query.asked_by} · {fmtIso(item.query.asked_at)}</span>
          </div>
          <div>{item.query.text}</div>
          <div style={{ marginTop: '0.25rem', fontSize: '0.76rem', color: '#b45309' }}>
            {isDe ? 'Wartet auf Antwort aus der App.' : 'Waiting for the answer from the app.'}
          </div>
        </div>
      )}

      {/* Answers from the client app */}
      {(item.client_replies || []).length > 0 && (
        <div style={{ background: '#ecfdf5', border: '1px solid #a7f3d0', borderRadius: '0.55rem', padding: '0.65rem 0.85rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          <div style={{ fontWeight: 800, fontSize: '0.82rem', color: '#065f46' }}>{isDe ? 'Antworten des Mandanten' : 'Client replies'}</div>
          {(item.client_replies || []).map((r, idx) => (
            <div key={idx} style={{ fontSize: '0.84rem', color: '#064e3b' }}>
              <div style={{ fontSize: '0.74rem', color: '#047857' }}>{fmtIso(r.at)}</div>
              {r.text && <div style={{ whiteSpace: 'pre-wrap' }}>{r.text}</div>}
              {r.files?.length > 0 && (
                <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', marginTop: '0.3rem' }}>
                  {r.files.map((f, fi) => (
                    <button
                      key={fi}
                      type="button"
                      onClick={() => openItemDocument(f)}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', padding: '0.3rem 0.6rem', borderRadius: '0.4rem', background: '#ffffff', border: '1px solid #a7f3d0', fontSize: '0.78rem', fontWeight: 600, color: '#065f46', cursor: 'pointer' }}
                    >
                      <FileText size={13} /> {f.filename}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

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
                    : area === 'payslips'
                      ? 'Payslips'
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
          {(() => {
            const expected = defaultPayrollPeriod();
            const cur = payslipMonths.find((m) => m.period === expected);
            const badge = !cur
              ? { bg: '#fef3c7', fg: '#b45309', text: `${periodLabel(expected)} ${isDe ? 'fehlt' : 'missing'}` }
              : cur.unassigned > 0
                ? { bg: '#fee2e2', fg: '#b91c1c', text: `${cur.unassigned} ${isDe ? 'Seite(n) zuordnen' : 'page(s) to assign'}` }
                : { bg: '#dcfce7', fg: '#15803d', text: `${periodLabel(expected)} · ${cur.distributed} ${isDe ? 'verteilt' : 'distributed'}` };
            return (
              <div
                onClick={() => {
                  setArea('payslips');
                  setSelectedEmpId(null);
                  setSelectedItemId(null);
                  if (selectedClient) loadPayslips(selectedClient.client_id);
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
                <div><FileText size={18} color="#0f766e" /></div>
                <div>
                  <div style={{ fontSize: '1.05rem', fontWeight: 800, color: '#0f172a' }}>{isDe ? 'Lohnabrechnungen' : 'Payslips'}</div>
                  <div style={{ fontSize: '0.82rem', color: '#64748b', marginTop: '0.15rem' }}>
                    {isDe ? 'Ein PDF hochladen – KI verteilt' : 'Upload one PDF – AI distributes'}
                  </div>
                </div>
                <div>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', background: badge.bg, color: badge.fg, padding: '0.2rem 0.6rem', borderRadius: '0.4rem', fontSize: '0.78rem', fontWeight: 800 }}>
                    {badge.text}
                  </span>
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* LEVEL 3p: PAYSLIPS */}
      {area === 'payslips' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '0.875rem', padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 800, color: '#0f172a' }}>
              <FileText size={17} /> {isDe ? 'Lohnabrechnungen hochladen' : 'Upload payslips'}
            </div>
            <div style={{ fontSize: '0.85rem', color: '#475569', lineHeight: 1.5 }}>
              {isDe
                ? 'Ein PDF mit allen Lohnabrechnungen des Monats. Die KI erkennt jede Seite, ordnet sie dem Mitarbeiter zu, zeigt sie in der App und legt sie als Beleg für die Lohnzahlung in der Buchhaltung ab.'
                : 'One PDF with all payslips of the month. The AI recognises each page, assigns it to the employee, shows it in the app and files it as the receipt for the salary payment in bookkeeping.'}
            </div>
            <div>
              <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#334155', marginBottom: '0.35rem' }}>{isDe ? 'Abrechnungsmonat' : 'Payroll month'}</div>
              <select
                value={payslipPeriod}
                onChange={(e) => setPayslipPeriod(e.target.value)}
                style={{ padding: '0.55rem 0.75rem', borderRadius: '0.5rem', border: '1px solid #cbd5e1', background: '#ffffff', fontSize: '0.9rem', fontWeight: 600, minWidth: 220 }}
              >
                {lastPeriods(13).map((p) => (
                  <option key={p} value={p}>
                    {periodLabel(p)}
                    {payslipMonths.some((m) => m.period === p) ? (isDe ? ' (hochgeladen)' : ' (uploaded)') : ''}
                  </option>
                ))}
              </select>
            </div>
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setPayslipDragOver(true);
              }}
              onDragLeave={() => setPayslipDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setPayslipDragOver(false);
                uploadPayslipPdf(e.dataTransfer.files?.[0]);
              }}
              style={{
                border: `2px dashed ${payslipDragOver ? '#0f766e' : '#cbd5e1'}`,
                background: payslipDragOver ? '#f0fdfa' : '#f8fafc',
                borderRadius: '0.75rem',
                padding: '1.75rem',
                textAlign: 'center',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '0.6rem',
              }}
            >
              {payslipUploading ? (
                <div style={{ fontWeight: 700, color: '#0f766e' }}>
                  {isDe ? 'Wird gelesen und verteilt …' : 'Reading and distributing …'}
                </div>
              ) : (
                <>
                  <div style={{ fontWeight: 800, color: '#0f172a' }}>⬇ {isDe ? 'PDF hier ablegen' : 'Drop the PDF here'}</div>
                  <div style={{ fontSize: '0.8rem', color: '#64748b' }}>{isDe ? 'oder' : 'or'}</div>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    style={{ background: '#0f766e', color: '#ffffff', border: 'none', borderRadius: '0.5rem', padding: '0.6rem 1.25rem', fontWeight: 800, cursor: 'pointer' }}
                  >
                    {isDe ? 'PDF wählen' : 'Choose PDF'}
                  </button>
                </>
              )}
              <input
                ref={fileInputRef}
                type="file"
                accept="application/pdf,.pdf"
                style={{ display: 'none' }}
                onChange={(e) => uploadPayslipPdf(e.target.files?.[0])}
              />
            </div>
          </div>

          {payslipMonths.length === 0 && (
            <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '0.75rem', padding: '1.25rem', color: '#64748b', fontSize: '0.85rem' }}>
              {isDe ? 'Noch keine Lohnabrechnungen hochgeladen.' : 'No payslips uploaded yet.'}
            </div>
          )}

          {payslipMonths.map((m) => {
            const collapsed = !!collapsedPeriods[m.period];
            const slipsWithEmp = m.pages.filter((p) => p.kind === 'payslip' && p.emp_id);
            const allFiled = slipsWithEmp.length > 0 && m.receipts_pending === 0;
            return (
              <div key={m.period} style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '0.875rem', overflow: 'hidden' }}>
                <div
                  onClick={() => setCollapsedPeriods((c) => ({ ...c, [m.period]: !collapsed }))}
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', padding: '0.9rem 1.1rem', cursor: 'pointer', flexWrap: 'wrap' }}
                >
                  <div style={{ fontSize: '1rem', fontWeight: 800, color: '#0f172a' }}>{periodLabel(m.period)}</div>
                  <div style={{ display: 'flex', gap: '0.45rem', alignItems: 'center', flexWrap: 'wrap' }}>
                    <span style={{ background: '#dcfce7', color: '#15803d', padding: '0.15rem 0.55rem', borderRadius: '0.35rem', fontSize: '0.75rem', fontWeight: 800 }}>
                      {m.distributed} {isDe ? 'verteilt' : 'distributed'}
                    </span>
                    {m.unassigned > 0 && (
                      <span style={{ background: '#fee2e2', color: '#b91c1c', padding: '0.15rem 0.55rem', borderRadius: '0.35rem', fontSize: '0.75rem', fontWeight: 800 }}>
                        {m.unassigned} {isDe ? 'zuordnen' : 'to assign'}
                      </span>
                    )}
                    {slipsWithEmp.length > 0 && (
                      <span style={{ background: allFiled ? '#dcfce7' : '#fef3c7', color: allFiled ? '#15803d' : '#b45309', padding: '0.15rem 0.55rem', borderRadius: '0.35rem', fontSize: '0.75rem', fontWeight: 800 }}>
                        {allFiled
                          ? `✓ ${isDe ? 'alle Belege in der Buchhaltung' : 'all receipts in bookkeeping'}`
                          : `${m.receipts_pending} ${isDe ? 'Beleg(e) warten auf Zahlung' : 'receipt(s) waiting for payment'}`}
                      </span>
                    )}
                    <span style={{ color: '#64748b', fontSize: '0.8rem' }}>{collapsed ? '▸' : '▾'}</span>
                  </div>
                </div>

                {!collapsed && (
                  <div style={{ padding: '0 1.1rem 1.1rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                    <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '0.6rem', padding: '0.6rem 0.85rem', fontSize: '0.82rem', color: '#475569' }}>
                      {isDe ? 'Gesamtdatei' : 'Full file'}{' '}
                      <button
                        type="button"
                        onClick={() => openPayslipUpload(m.upload.id)}
                        style={{ border: 'none', background: 'transparent', color: '#2563eb', fontWeight: 700, textDecoration: 'underline', cursor: 'pointer', padding: 0 }}
                      >
                        📄 {m.upload.original_filename}
                      </button>{' '}
                      {isDe ? 'hochgeladen am' : 'uploaded on'} {m.upload.uploaded_at.slice(8, 10)}/{m.upload.uploaded_at.slice(5, 7)}
                    </div>

                    <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.85rem' }}>
                      <thead>
                        <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569', fontSize: '0.76rem' }}>
                          <th style={{ padding: '0.6rem 0.6rem' }}>{isDe ? 'Seite' : 'Page'}</th>
                          <th style={{ padding: '0.6rem 0.6rem' }}>{isDe ? 'Mitarbeiter' : 'Employee'}</th>
                          <th style={{ padding: '0.6rem 0.6rem', textAlign: 'right' }}>{isDe ? 'Brutto' : 'Gross'}</th>
                          <th style={{ padding: '0.6rem 0.6rem', textAlign: 'right' }}>{isDe ? 'Netto' : 'Net'}</th>
                          <th style={{ padding: '0.6rem 0.6rem' }}>{isDe ? 'Auszahlung' : 'Payout'}</th>
                          <th style={{ padding: '0.6rem 0.6rem' }}>{isDe ? 'In der App' : 'In the app'}</th>
                          <th style={{ padding: '0.6rem 0.6rem' }}>{isDe ? 'Beleg in der Buchhaltung' : 'Receipt in bookkeeping'}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {m.pages.map((pg) => {
                          const emp = pg.emp_id ? selectedClient.employees.find((e) => e.id === pg.emp_id) : null;
                          const needsAssign = pg.kind !== 'journal' && !pg.emp_id;
                          return (
                            <tr key={pg.id} style={{ borderBottom: '1px solid #f1f5f9', background: needsAssign ? '#fff7ed' : '#ffffff' }}>
                              <td style={{ padding: '0.65rem 0.6rem' }}>
                                <button type="button" onClick={() => openPayslipPage(pg.id)} style={{ border: 'none', background: 'transparent', color: '#2563eb', fontWeight: 700, cursor: 'pointer', padding: 0 }}>
                                  {pg.page_no}
                                </button>
                              </td>
                              <td style={{ padding: '0.65rem 0.6rem' }}>
                                {pg.kind === 'journal' ? (
                                  <span style={{ color: '#64748b', fontWeight: 600 }}>{isDe ? 'Lohnjournal – wird nicht verteilt' : 'Payroll journal – not distributed'}</span>
                                ) : pg.emp_id ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (!emp) return;
                                      setArea('existing_employees');
                                      setSelectedEmpId(emp.id);
                                      setSelectedItemId(null);
                                    }}
                                    style={{ border: 'none', background: 'transparent', color: '#2563eb', fontWeight: 700, textDecoration: 'underline', cursor: emp ? 'pointer' : 'default', padding: 0 }}
                                  >
                                    {pg.emp_name}
                                  </button>
                                ) : (
                                  <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center', flexWrap: 'wrap' }}>
                                    <select
                                      value={assignChoice[pg.id] || ''}
                                      onChange={(e) => setAssignChoice((c) => ({ ...c, [pg.id]: e.target.value }))}
                                      style={{ padding: '0.3rem 0.5rem', borderRadius: '0.4rem', border: '1px solid #fdba74', fontSize: '0.8rem' }}
                                    >
                                      <option value="">{isDe ? 'Nicht erkannt – zuordnen …' : 'Not recognised – assign …'}</option>
                                      {selectedClient.employees.map((e) => (
                                        <option key={e.id} value={e.id}>
                                          {e.name}{e.pers_no && e.pers_no !== '–' ? ` (${e.pers_no})` : ''}
                                        </option>
                                      ))}
                                      <option value="__journal">{isDe ? 'Lohnjournal (nicht verteilen)' : 'Payroll journal (do not distribute)'}</option>
                                      <option value="__other">{isDe ? 'Sonstige Seite (nicht verteilen)' : 'Other page (do not distribute)'}</option>
                                    </select>
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() => assignPayslipPage(pg.id, assignChoice[pg.id] || '')}
                                      style={{ padding: '0.3rem 0.65rem', borderRadius: '0.4rem', border: 'none', background: '#0f766e', color: '#ffffff', fontWeight: 800, fontSize: '0.78rem', cursor: 'pointer' }}
                                    >
                                      {isDe ? 'Zuordnen' : 'Assign'}
                                    </button>
                                  </div>
                                )}
                              </td>
                              <td style={{ padding: '0.65rem 0.6rem', textAlign: 'right', color: '#334155' }}>{pg.kind === 'payslip' ? fmtEur(pg.gross) : ''}</td>
                              <td style={{ padding: '0.65rem 0.6rem', textAlign: 'right', fontWeight: 800, color: '#0f172a' }}>{pg.kind === 'payslip' ? fmtEur(pg.net) : ''}</td>
                              <td style={{ padding: '0.65rem 0.6rem', color: '#334155' }}>
                                {pg.kind !== 'payslip'
                                  ? ''
                                  : pg.payout_type === 'cash'
                                    ? `💶 ${isDe ? 'Bar' : 'Cash'}`
                                    : pg.payout_type === 'bank'
                                      ? `🏦 ${pg.payout_bank || 'Bank'}${pg.payout_last4 ? ` ··· ${pg.payout_last4}` : ''}`
                                      : '–'}
                              </td>
                              <td style={{ padding: '0.65rem 0.6rem' }}>
                                {pg.kind === 'payslip' && pg.emp_id ? (
                                  <span style={{ background: '#dcfce7', color: '#15803d', padding: '0.15rem 0.5rem', borderRadius: '0.35rem', fontSize: '0.75rem', fontWeight: 800 }}>
                                    ✓ {isDe ? 'beim Mitarbeiter' : 'under employee'}
                                  </span>
                                ) : (
                                  <span style={{ color: '#94a3b8' }}>–</span>
                                )}
                              </td>
                              <td style={{ padding: '0.65rem 0.6rem', fontSize: '0.8rem' }}>
                                {pg.kind !== 'payslip' || !pg.emp_id ? (
                                  <span style={{ color: '#94a3b8' }}>–</span>
                                ) : pg.receipt_status === 'filed' ? (
                                  <span style={{ color: '#15803d', fontWeight: 700 }}>
                                    ✓ {isDe ? 'Beleg abgelegt' : 'Receipt filed'} · {pg.receipt_label}{' '}
                                    <button type="button" onClick={() => openPayslipPage(pg.id)} style={{ border: 'none', background: 'transparent', color: '#2563eb', textDecoration: 'underline', cursor: 'pointer', padding: 0, fontSize: '0.8rem' }}>
                                      {isDe ? 'ansehen' : 'view'}
                                    </button>
                                  </span>
                                ) : (
                                  <span style={{ background: '#fef3c7', color: '#b45309', padding: '0.15rem 0.5rem', borderRadius: '0.35rem', fontWeight: 700 }}>
                                    {pg.payout_type === 'cash'
                                      ? isDe ? 'wartet auf Kassenbuch-Eintrag' : 'waiting for cash book entry'
                                      : isDe ? 'wartet auf Kontoauszug' : 'waiting for bank statement'}
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* LEVEL 3a: IMMEDIATE / NEW EMPLOYEE / TIMESHEETS */}
      {area && area !== 'existing_employees' && area !== 'payslips' && (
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

          {(() => {
            const slips = payslipMonths
              .flatMap((mm) => mm.pages)
              .filter((pg) => pg.kind === 'payslip' && pg.emp_id === selectedEmployee.id);
            return (
              <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '0.875rem', padding: '1.1rem 1.25rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 800, color: '#0f172a', marginBottom: '0.65rem' }}>
                  <FileText size={16} /> {isDe ? 'Lohnabrechnungen' : 'Payslips'}
                </div>
                {slips.length === 0 ? (
                  <div style={{ fontSize: '0.85rem', color: '#64748b' }}>{isDe ? 'Noch keine Lohnabrechnungen.' : 'No payslips yet.'}</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                    {slips.map((pg) => (
                      <div key={pg.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', border: '1px solid #e2e8f0', borderRadius: '0.6rem', padding: '0.6rem 0.85rem', flexWrap: 'wrap' }}>
                        <div style={{ fontSize: '0.86rem' }}>
                          <strong>{periodLabel(pg.period)}</strong> ·{' '}
                          <button type="button" onClick={() => openPayslipPage(pg.id)} style={{ border: 'none', background: 'transparent', color: '#2563eb', textDecoration: 'underline', cursor: 'pointer', padding: 0, fontWeight: 700 }}>
                            📄 {pg.file_name}
                          </button>
                        </div>
                        <div style={{ fontSize: '0.86rem', fontWeight: 800, color: '#0f172a', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                          {isDe ? 'Netto' : 'Net'} {fmtEur(pg.net)} · {pg.payout_type === 'cash' ? '💶' : pg.payout_type === 'bank' ? '🏦' : '–'}
                          {pg.receipt_status === 'filed' ? (
                            <span style={{ background: '#dcfce7', color: '#15803d', padding: '0.1rem 0.4rem', borderRadius: '0.3rem' }}>✓</span>
                          ) : (
                            <span style={{ background: '#fef3c7', color: '#b45309', padding: '0.1rem 0.4rem', borderRadius: '0.3rem', fontSize: '0.72rem' }}>
                              {isDe ? 'Zahlung offen' : 'payment pending'}
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })()}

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
