import React, { useEffect, useState } from 'react';
import {
  Banknote,
  Check,
  ChevronDown,
  ChevronRight,
  FileText,
  Landmark,
  Lock,
  RefreshCw,
  Search,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSnackbar } from '../context/SnackbarContext';
import { ReviewGateModal, type ReviewReport } from './ReviewGateModal';
import type { Language } from '../translations';
import { openAuthenticatedFileInNewTab, downloadAuthenticatedFile } from '../utils/authFile';

const API_BASE =
  typeof window !== 'undefined' &&
  window.location.hostname !== 'localhost' &&
  window.location.hostname !== '127.0.0.1'
    ? '/api'
    : 'http://localhost:5000/api';

type FibuRowStatus = 'matched' | 'missing' | 'problem' | 'requested' | 'no_receipt_needed' | 'payslip_follows';

interface FibuEntryRow {
  id: string;
  k_number?: string;
  date: string;
  text: string;
  amount: number;
  receipt_filename?: string | null;
  /** exact receipt matched to this line (several receipts can share one PDF) */
  receipt_id?: string | null;
  receipt_pages?: number[];
  status: FibuRowStatus;
  problem_reason?: string;
  skr03_suggestion?: string;
  client_answer?: string | null;
  workflow?: { who: string; when: string; what: string; query_text?: string } | null;
  /** Receipt is a payslip from payroll (filed automatically). */
  payroll_receipt?: { page_id: string; employee: string; period: string } | null;
}

interface FibuReceiptRow {
  id: string;
  date: string;
  filename: string;
  ai_type: string;
  counterparty: string;
  skr03_suggestion: string;
  amount: number;
  status: 'matched' | 'problem';
  problem_reason?: string;
  matched_entry_id?: string;
  document_id?: string | null;
  pages?: number[];
}

export interface PaperworkQuestionItem {
  lineKey: string;
  monthKey: string;
  date: string;
  amount: number;
  text: string;
  type: 'missing_receipt' | 'unreadable';
  fintax_query: string;
  requested_at: string;
  status: 'requested' | 'answered';
  client_answer: string | null;
  client_document_id?: string | null;
  answered_at: string | null;
}

interface FibuMonthBlock {
  month_key: string;
  label_en: string;
  label_de: string;
  source_label?: string;
  statement_pdf?: string | null;
  csv_generated: boolean;
  csv_path?: string | null;
  entries: FibuEntryRow[];
  receipts: FibuReceiptRow[];
  paperwork_questions?: PaperworkQuestionItem[];
  review_calculating?: boolean;
  open_paperwork_count?: number;
  month_status?: 'locked' | 'calculating' | 'needs_review' | 'draft_ready';
  needs_review_count?: number;
  client_submitted_at?: string | null;
  approved_by?: string | null;
  approved_at?: string | null;
  zip_filename?: string | null;
  new_uploads_after_lock?: number;
}

interface FibuBankAccount {
  id: string;
  bank_name: string;
  last4: string;
  skr03_account: string;
  months: FibuMonthBlock[];
}

interface ClientBookkeepingRecord {
  client_id: string;
  client_number: string;
  client_name: string;
  cash_balance: number;
  bank_accounts: FibuBankAccount[];
  cash_months: FibuMonthBlock[];
}

interface BookkeepingClientSummary {
  client_id: string;
  client_number: string;
  client_name: string;
  bank_open: number;
  cash_open: number;
  open_total: number;
}

export const AdminBookkeepingPanel: React.FC<{
  lang: Language;
  initialClientId?: string | null;
  onClearInitialClient?: () => void;
  onOpenCountChange?: (count: number) => void;
}> = ({ lang, initialClientId, onClearInitialClient, onOpenCountChange }) => {
  const isDe = lang === 'de';
  const { token } = useAuth();
  const { success, error, info } = useSnackbar();

  /** Open a client document (statement / receipt) by file name in a new tab. */
  const openClientFile = async (filename: string | null | undefined, documentId?: string | null, page?: number) => {
    if (!selectedRecord || !filename) return;
    const params = new URLSearchParams({ filename });
    if (documentId) params.set('document_id', documentId);
    try {
      await openAuthenticatedFileInNewTab(
        `${API_BASE}/admin/clients/${encodeURIComponent(selectedRecord.client_id)}/file?${params.toString()}`,
        page
      );
    } catch (e: any) {
      error(e?.message || (lang === 'de' ? 'Dokument konnte nicht geöffnet werden' : 'Could not open document'));
    }
  };

  const [clients, setClients] = useState<BookkeepingClientSummary[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  // Drill-down state
  const [selectedRecord, setSelectedRecord] = useState<ClientBookkeepingRecord | null>(null);
  const [bankOpenCount, setBankOpenCount] = useState(0);
  const [cashOpenCount, setCashOpenCount] = useState(0);
  const [area, setArea] = useState<'none' | 'bank' | 'cash'>('none');
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);
  // Statements | Receipts switch – one per month (key "<area>:<month_key>"), default Statements
  const [monthTabs, setMonthTabs] = useState<Record<string, 'entries' | 'receipts'>>({});
  const setMonthTab = (key: string, tab: 'entries' | 'receipts') => setMonthTabs((prev) => ({ ...prev, [key]: tab }));
  const resetMonthTabs = () => setMonthTabs({});
  const [expandedMonths, setExpandedMonths] = useState<Record<string, boolean>>({});
  const [highlightedReceiptId, setHighlightedReceiptId] = useState<string | null>(null);

  /** The receipt a bank line is matched to – by its exact id first; several receipts can share one PDF file. */
  const findReceiptForEntry = (receipts: FibuReceiptRow[], ent: FibuEntryRow): FibuReceiptRow | undefined => {
    if (ent.receipt_id) {
      const byId = receipts.find((x) => x.id === ent.receipt_id);
      if (byId) return byId;
    }
    const byEntry = receipts.find((x) => x.matched_entry_id === ent.id);
    if (byEntry) return byEntry;
    if (!ent.receipt_filename) return undefined;
    const sameFile = receipts.filter((x) => x.filename === ent.receipt_filename);
    const pages = ent.receipt_pages || [];
    if (pages.length > 0) {
      const byPage = sameFile.find((x) => (x.pages || []).some((p) => pages.includes(p)));
      if (byPage) return byPage;
    }
    // only one receipt in that file -> it is that one; otherwise do not guess the first one
    return sameFile.length === 1 ? sameFile[0] : undefined;
  };

  // bring the highlighted receipt into view after switching to the Receipts tab
  useEffect(() => {
    if (!highlightedReceiptId) return;
    const t = setTimeout(() => {
      document.getElementById(`rcpt-${highlightedReceiptId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 80);
    return () => clearTimeout(t);
  }, [highlightedReceiptId]);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [pendingPrompt, setPendingPrompt] = useState<{
    targetArea: 'bank' | 'cash';
    monthKey: string;
    action: 'request' | 'ask_client' | 'ask_all_open';
    accountId?: string;
    entryId?: string;
  } | null>(null);
  const [promptText, setPromptText] = useState('');
  const [reviewGateOpen, setReviewGateOpen] = useState(false);
  const [reviewGateReport, setReviewGateReport] = useState<ReviewReport | null>(null);
  const [reviewGateMonthKey, setReviewGateMonthKey] = useState<string | null>(null);

  const loadClients = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      const res = await fetch(`${API_BASE}/admin/bookkeeping?${params.toString()}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        setClients(data.clients || []);
        if (onOpenCountChange) onOpenCountChange(data.total_open_clients || 0);
      }
    } catch (e: any) {
      error(e?.message || 'Failed to load bookkeeping clients');
    } finally {
      setLoading(false);
    }
  };

  const openClient = async (clientId: string, defaultArea: 'none' | 'bank' | 'cash' = 'none') => {
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/admin/bookkeeping/${encodeURIComponent(clientId)}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const data = await res.json();
      if (res.ok && data.ok && data.record) {
        setSelectedRecord(data.record);
        setBankOpenCount(data.bank_open || 0);
        setCashOpenCount(data.cash_open || 0);
        setArea(defaultArea);
        setSelectedAccountId(null);
        resetMonthTabs();
        // Auto-expand first month with open items if any
        const exp: Record<string, boolean> = {};
        if (data.record.cash_months?.length > 0) {
          exp[data.record.cash_months[0].month_key] = true;
        }
        setExpandedMonths(exp);
      }
    } catch (e: any) {
      error(e?.message || 'Failed to load client bookkeeping');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadClients();
  }, []);

  useEffect(() => {
    if (initialClientId) {
      openClient(initialClientId, 'none');
      if (onClearInitialClient) onClearInitialClient();
    }
  }, [initialClientId]);

  const countOpen = (m: FibuMonthBlock) =>
    m.entries.filter((e) => e.status === 'missing' || e.status === 'problem' || e.status === 'requested').length;

  const runRowAction = async (
    targetArea: 'bank' | 'cash',
    monthKey: string,
    action: 'request' | 'no_receipt_needed' | 'ask_client' | 'accept_difference' | 'ask_all_open',
    opts: { accountId?: string; entryId?: string; receiptId?: string; queryText?: string } = {}
  ) => {
    if (!selectedRecord) return;
    setBusyKey(`${monthKey}_${opts.entryId || opts.receiptId || action}`);
    try {
      const res = await fetch(
        `${API_BASE}/admin/bookkeeping/${encodeURIComponent(selectedRecord.client_id)}/row-action`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            area: targetArea,
            account_id: opts.accountId,
            month_key: monthKey,
            entry_id: opts.entryId,
            receipt_id: opts.receiptId,
            action,
            ...(opts.queryText ? { query_text: opts.queryText } : {}),
          }),
        }
      );
      const data = await res.json();
      if (!res.ok || !data.ok) {
        error(data.error || 'Action failed');
        return;
      }
      if (data.record) {
        setSelectedRecord(data.record);
        const bOpen = (data.record.bank_accounts as FibuBankAccount[]).reduce(
          (s, a) => s + a.months.reduce((ms, m) => ms + countOpen(m), 0),
          0
        );
        const cOpen = (data.record.cash_months as FibuMonthBlock[]).reduce(
          (s, m) => s + countOpen(m),
          0
        );
        setBankOpenCount(bOpen);
        setCashOpenCount(cOpen);
      }
      success(
        action === 'no_receipt_needed'
          ? isDe
            ? 'Ohne Beleg erledigt'
            : 'Marked: No receipt needed'
          : action === 'accept_difference'
            ? isDe
              ? 'Differenz akzeptiert'
              : 'Difference accepted'
            : isDe
              ? 'Anfrage an Mandant gesendet'
              : 'Request sent to client app'
      );
      loadClients();
    } catch (err: any) {
      error(err?.message || 'Action failed');
    } finally {
      setBusyKey(null);
    }
  };

  const handleSendPaperworkQuestions = async (monthKey: string) => {
    if (!selectedRecord) return;
    setBusyKey(`pw_${monthKey}`);
    try {
      const res = await fetch(
        `${API_BASE}/admin/bookkeeping/${encodeURIComponent(selectedRecord.client_id)}/${encodeURIComponent(monthKey)}/send-paperwork-questions`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
        }
      );
      const data = await res.json();
      if (!res.ok || !data.ok) {
        error(data.error || 'Failed to send paperwork questions');
        return;
      }
      if (data.calculating) {
        info(isDe ? 'Review Gate berechnet noch – bitte kurz warten.' : 'Review Gate still calculating.');
        return;
      }
      const reloadRes = await fetch(
        `${API_BASE}/admin/bookkeeping/${encodeURIComponent(selectedRecord.client_id)}`,
        { headers: token ? { Authorization: `Bearer ${token}` } : {} }
      );
      const reloadData = await reloadRes.json();
      if (reloadRes.ok && reloadData.ok && reloadData.record) {
        setSelectedRecord(reloadData.record);
      }
      success(
        isDe
          ? `Belegfragen gesendet: ${data.created} neu, ${data.already_existed} bereits vorhanden (${data.skipped_decisions} Entscheidungen übersprungen)`
          : `Paperwork questions sent: ${data.created} created, ${data.already_existed} already existed (${data.skipped_decisions} decisions skipped)`
      );
    } catch (err: any) {
      error(err?.message || 'Failed to send paperwork questions');
    } finally {
      setBusyKey(null);
    }
  };

  const handleGenerateCsv = async (
    targetArea: 'bank' | 'cash',
    monthKey: string,
    accountId?: string
  ) => {
    if (!selectedRecord) return;
    setBusyKey(`csv_${monthKey}`);
    try {
      const res = await fetch(
        `${API_BASE}/admin/bookkeeping/${encodeURIComponent(selectedRecord.client_id)}/generate-csv`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ area: targetArea, account_id: accountId, month_key: monthKey }),
        }
      );
      const data = await res.json();
      if (!res.ok || !data.ok) {
        error(data.error || 'CSV generation failed');
        return;
      }
      if (data.record) setSelectedRecord(data.record);
      // also download it: the one EXTF_Buchungen CSV (all bookings of the month, same file as saved in the Vault)
      const [yy, mm] = monthKey.split('-');
      const fallbackName =
        data.csv_path ||
        `EXTF_Buchungen_${String(selectedRecord.client_number || selectedRecord.client_id).replace(/[^A-Za-z0-9]+/g, '_')}_${yy}_${mm}.csv`;
      try {
        await downloadAuthenticatedFile(
          `${API_BASE}/review/export-csv?client_id=${encodeURIComponent(selectedRecord.client_id)}&year=${Number(yy)}&month=${Number(mm)}&format=csv`,
          fallbackName
        );
        success(isDe ? 'Agenda CSV erstellt, gespeichert & heruntergeladen!' : 'Agenda CSV generated, saved & downloaded!');
      } catch (dlErr: any) {
        success(isDe ? 'Agenda CSV erstellt & gespeichert!' : 'Agenda CSV generated & saved to Vault!');
        error(dlErr?.message || (isDe ? 'Download fehlgeschlagen – bitte im Review Gate herunterladen.' : 'Download failed – please use Download in the Review Gate.'));
      }
    } catch (err: any) {
      error(err?.message || 'CSV generation failed');
    } finally {
      setBusyKey(null);
    }
  };

  const handleApproveMonth = async (monthKey: string) => {
    if (!selectedRecord) return;
    const confirmMsg = isDe
      ? 'DATEV-Dateien werden geschrieben und der Monat wird eingefroren. Fortfahren?'
      : 'DATEV files will be written and the month will be frozen. Continue?';
    if (!window.confirm(confirmMsg)) return;
    setBusyKey(`approve_${monthKey}`);
    try {
      const res = await fetch(
        `${API_BASE}/admin/bookkeeping/${encodeURIComponent(selectedRecord.client_id)}/${encodeURIComponent(monthKey)}/approve`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
        }
      );
      const data = await res.json();
      if (!res.ok || !data.ok) {
        error(data.error || (isDe ? 'Freigabe fehlgeschlagen' : 'Approval failed'));
        return;
      }
      if (data.record) setSelectedRecord(data.record);
      success(isDe ? 'Monat freigegeben & gesperrt!' : 'Month approved & locked!');
      loadClients();
    } catch (err: any) {
      error(err?.message || 'Approval failed');
    } finally {
      setBusyKey(null);
    }
  };

  const handleDownloadZip = async (monthKey: string, zipFilename?: string | null) => {
    if (!selectedRecord) return;
    setBusyKey(`dl_${monthKey}`);
    try {
      const res = await fetch(
        `${API_BASE}/admin/bookkeeping/${encodeURIComponent(selectedRecord.client_id)}/${encodeURIComponent(monthKey)}/download`,
        {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        }
      );
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        error(errData.error || (isDe ? 'Download fehlgeschlagen' : 'Download failed'));
        return;
      }
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = zipFilename || `DATEV_${selectedRecord.client_number}_${monthKey}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (err: any) {
      error(err?.message || 'Download failed');
    } finally {
      setBusyKey(null);
    }
  };

  const fetchReviewGateForMonth = async (clientId: string, monthKey: string) => {
    const [yStr, mStr] = monthKey.split('-');
    const year = Number(yStr) || new Date().getFullYear();
    const month = Number(mStr) || 1;
    // Load the review report itself. The export endpoint is not usable here: when the month is
    // blocked it answers 409 with `review_report`, and when it is not blocked it sends the ZIP file.
    const res = await fetch(
      `${API_BASE}/review-report?client_id=${encodeURIComponent(clientId)}&year=${year}&month=${month}`,
      { headers: token ? { Authorization: `Bearer ${token}` } : {} }
    );
    const data = await res.json().catch(() => null);
    const report = data?.report || data?.reviewReport || data?.review_report;
    if (report) {
      setReviewGateReport(report);
      setReviewGateMonthKey(monthKey);
      setReviewGateOpen(true);
    } else if (!res.ok) {
      error(data?.error || (isDe ? 'Review Gate konnte nicht geladen werden' : 'Could not load Review Gate'));
    }
  };

  const toggleMonth = (key: string) => {
    setExpandedMonths((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const renderMonthsList = (
    months: FibuMonthBlock[],
    targetArea: 'bank' | 'cash',
    accountId?: string
  ) => {
    if (months.length === 0) {
      return (
        <div style={{ background: '#ffffff', borderRadius: '1rem', border: '1px solid #e2e8f0', padding: '2.5rem', textAlign: 'center', color: '#64748b' }}>
          {isDe ? 'Keine Einträge vorhanden.' : 'No monthly entries yet.'}
        </div>
      );
    }

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
        {months.map((month) => {
          const isExp = Boolean(expandedMonths[month.month_key]);
          const mTabKey = `${targetArea}:${month.month_key}`;
          const mTab = monthTabs[mTabKey] || 'entries';
          const openCount = countOpen(month);

          return (
            <div
              key={month.month_key}
              style={{
                background: '#ffffff',
                borderRadius: '1rem',
                border: '1px solid #e2e8f0',
                overflow: 'hidden',
                boxShadow: '0 2px 8px rgba(15, 23, 42, 0.03)',
              }}
            >
              {/* Month Header */}
              <div
                onClick={() => toggleMonth(month.month_key)}
                style={{
                  padding: '0.9rem 1.15rem',
                  background: '#f8fafc',
                  borderBottom: isExp ? '1px solid #e2e8f0' : 'none',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  cursor: 'pointer',
                  gap: '0.75rem',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                  {isExp ? <ChevronDown size={16} color="#475569" /> : <ChevronRight size={16} color="#475569" />}
                  <span style={{ fontWeight: 900, fontSize: '0.92rem', color: '#0f172a' }}>
                    {isDe ? month.label_de : month.label_en}
                  </span>
                  {month.source_label && (
                    <span style={{ padding: '2px 8px', borderRadius: 6, background: '#eff6ff', color: '#1d4ed8', fontSize: '0.7rem', fontWeight: 700 }}>
                      {month.source_label}
                    </span>
                  )}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  {month.client_submitted_at && (
                    <span style={{ fontSize: '0.7rem', color: '#475569', fontWeight: 600 }}>
                      {isDe ? 'Vom Mandanten gesendet am ' : 'Client submitted on '}
                      {new Date(month.client_submitted_at).toLocaleDateString(isDe ? 'de-DE' : 'en-GB')}
                    </span>
                  )}
                  {month.month_status === 'locked' && (month.new_uploads_after_lock ?? 0) > 0 && (
                    <span style={{ padding: '2px 8px', borderRadius: 6, background: '#fef3c7', color: '#b45309', fontSize: '0.72rem', fontWeight: 800 }}>
                      {isDe
                        ? `Neuer Upload nach Freigabe (${month.new_uploads_after_lock}) – zum Einbeziehen entsperren`
                        : `New upload after approval (${month.new_uploads_after_lock}) – unlock to include`}
                    </span>
                  )}
                  {month.month_status === 'locked' && (
                    <span style={{ padding: '2px 8px', borderRadius: 6, background: '#dcfce7', color: '#15803d', fontSize: '0.72rem', fontWeight: 800 }}>
                      {isDe ? 'Gesperrt ✓' : 'Locked ✓'}
                    </span>
                  )}
                  {month.month_status === 'draft_ready' && (
                    <span style={{ padding: '2px 8px', borderRadius: 6, background: '#dbeafe', color: '#1d4ed8', fontSize: '0.72rem', fontWeight: 800 }}>
                      {isDe ? 'Entwurf bereit' : 'Draft ready'}
                    </span>
                  )}
                  {month.month_status === 'needs_review' && (
                    <span style={{ padding: '2px 8px', borderRadius: 6, background: '#fee2e2', color: '#b91c1c', fontSize: '0.72rem', fontWeight: 800 }}>
                      {isDe ? `Prüfung offen (${month.needs_review_count ?? 0})` : `Needs review (${month.needs_review_count ?? 0})`}
                    </span>
                  )}
                  {(month.month_status === 'calculating' || (!month.month_status && month.review_calculating)) && (
                    <span style={{ padding: '2px 8px', borderRadius: 6, background: '#fef3c7', color: '#b45309', fontSize: '0.72rem', fontWeight: 800 }}>
                      {isDe ? 'Berechnet…' : 'Calculating…'}
                    </span>
                  )}
                  {openCount > 0 ? (
                    <span style={{ padding: '2px 9px', borderRadius: 6, background: '#fee2e2', color: '#b91c1c', fontSize: '0.73rem', fontWeight: 800 }}>
                      {openCount} {isDe ? 'offen' : 'open'}
                    </span>
                  ) : (
                    <span style={{ padding: '2px 9px', borderRadius: 6, background: '#dcfce7', color: '#15803d', fontSize: '0.73rem', fontWeight: 800 }}>
                      ✓ {isDe ? 'alles OK' : 'all fine'}
                    </span>
                  )}
                </div>
              </div>

              {/* Expanded Content */}
              {isExp && (
                <div style={{ padding: '1rem 1.15rem', display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                  {/* Statements | Receipts switch for THIS month */}
                  <div style={{ display: 'inline-flex', background: '#ffffff', padding: 4, borderRadius: 10, border: '1px solid #e2e8f0', alignSelf: 'flex-start', gap: 4 }}>
                    <button
                      type="button"
                      onClick={() => setMonthTab(mTabKey, 'entries')}
                      style={{ padding: '0.4rem 0.85rem', borderRadius: 7, border: 'none', background: mTab === 'entries' ? '#0f172a' : 'transparent', color: mTab === 'entries' ? '#ffffff' : '#64748b', fontWeight: 800, fontSize: '0.78rem', cursor: 'pointer' }}
                    >
                      {targetArea === 'cash' ? (isDe ? 'Kassenbuch' : 'Cash book') : isDe ? 'Kontoauszug' : 'Statement'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setMonthTab(mTabKey, 'receipts')}
                      style={{ padding: '0.4rem 0.85rem', borderRadius: 7, border: 'none', background: mTab === 'receipts' ? '#0f172a' : 'transparent', color: mTab === 'receipts' ? '#ffffff' : '#64748b', fontWeight: 800, fontSize: '0.78rem', cursor: 'pointer' }}
                    >
                      {isDe ? 'Belege' : 'Receipts'} ({month.receipts.length})
                    </button>
                  </div>

                  {targetArea === 'bank' && month.statement_pdf && mTab === 'entries' && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', padding: '0.55rem 0.85rem', borderRadius: 9, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                      <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#64748b' }}>
                        {isDe ? 'Kontoauszug' : 'Statement'}
                      </span>
                      <button
                        type="button"
                        title={isDe ? 'Kontoauszug öffnen' : 'Open statement'}
                        onClick={() => openClientFile(month.statement_pdf)}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '3px 9px', borderRadius: 6, border: '1px solid #bfdbfe', background: '#eff6ff', color: '#1d4ed8', fontSize: '0.76rem', fontWeight: 700, cursor: 'pointer' }}
                      >
                        <FileText size={13} />
                        {month.statement_pdf}
                      </button>
                    </div>
                  )}

                  {/* Receipt PDFs of this month – open the whole uploaded file (like the statement above) */}
                  {month.receipts.length > 0 &&
                    (() => {
                      const files: { name: string; documentId?: string | null; count: number }[] = [];
                      for (const rec of month.receipts) {
                        if (!rec.filename) continue;
                        const hit = files.find((f) => f.name.toLowerCase() === rec.filename.toLowerCase());
                        if (hit) {
                          hit.count++;
                          if (!hit.documentId && rec.document_id) hit.documentId = rec.document_id;
                        } else {
                          files.push({ name: rec.filename, documentId: rec.document_id, count: 1 });
                        }
                      }
                      if (files.length === 0) return null;
                      return (
                        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', padding: '0.55rem 0.85rem', borderRadius: 9, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                          <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#64748b', marginRight: 4 }}>
                            {isDe ? 'Belege' : 'Receipts'}
                          </span>
                          {files.map((f) => (
                            <button
                              key={f.name}
                              type="button"
                              title={isDe ? 'Beleg-PDF öffnen' : 'Open receipt PDF'}
                              onClick={() => openClientFile(f.name, f.documentId)}
                              style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '3px 9px', borderRadius: 6, border: '1px solid #bbf7d0', background: '#f0fdf4', color: '#15803d', fontSize: '0.76rem', fontWeight: 700, cursor: 'pointer' }}
                            >
                              <FileText size={13} />
                              {f.name}
                              {f.count > 1 && (
                                <span style={{ color: '#64748b', fontWeight: 600 }}>
                                  ({f.count} {isDe ? 'Belege' : 'receipts'})
                                </span>
                              )}
                            </button>
                          ))}
                        </div>
                      );
                    })()}

                  {mTab === 'entries' ? (
                    <div style={{ overflowX: 'auto' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
                        <thead>
                          <tr style={{ borderBottom: '1px solid #e2e8f0', color: '#64748b', fontSize: '0.73rem' }}>
                            {targetArea === 'cash' && (
                              <th style={{ padding: '0.55rem 0.5rem', textAlign: 'left', width: 70 }}>K-No.</th>
                            )}
                            <th style={{ padding: '0.55rem 0.5rem', textAlign: 'left', width: 65 }}>Date</th>
                            <th style={{ padding: '0.55rem 0.5rem', textAlign: 'left' }}>Text</th>
                            <th style={{ padding: '0.55rem 0.5rem', textAlign: 'right', width: 105 }}>Amount (€)</th>
                            <th style={{ padding: '0.55rem 0.5rem', textAlign: 'right' }}>Receipt / status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {month.entries.map((ent) => {
                            const isRed = ent.status === 'missing' || ent.status === 'problem' || ent.status === 'requested';
                            const isMatched = ent.status === 'matched' || ent.status === 'no_receipt_needed';
                            const amtColor = ent.amount >= 0 ? '#059669' : '#0f172a';

                            return (
                              <tr
                                key={ent.id}
                                style={{
                                  borderBottom: '1px solid #f1f5f9',
                                  background: isRed ? '#fef2f2' : '#ffffff',
                                }}
                              >
                                {targetArea === 'cash' && (
                                  <td style={{ padding: '0.6rem 0.5rem', fontWeight: 800, color: '#475569' }}>
                                    {ent.k_number || '—'}
                                  </td>
                                )}
                                <td style={{ padding: '0.6rem 0.5rem', color: '#64748b', fontWeight: 700 }}>
                                  {ent.date}
                                </td>
                                <td style={{ padding: '0.6rem 0.5rem', fontWeight: 700, color: '#0f172a' }}>
                                  <div>{ent.text}</div>
                                  {ent.problem_reason && isRed && (
                                    <div style={{ fontSize: '0.72rem', color: '#dc2626', marginTop: 2 }}>
                                      {ent.problem_reason}
                                    </div>
                                  )}
                                </td>
                                <td style={{ padding: '0.6rem 0.5rem', textAlign: 'right', fontWeight: 800, color: amtColor, whiteSpace: 'nowrap' }}>
                                  {ent.amount >= 0 ? `+${ent.amount.toFixed(2)} €` : `${ent.amount.toFixed(2)} €`}
                                </td>
                                <td style={{ padding: '0.6rem 0.5rem', textAlign: 'right' }}>
                                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                                    {ent.receipt_filename && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          if (ent.payroll_receipt && selectedRecord) {
                                            openAuthenticatedFileInNewTab(
                                              `${API_BASE}/admin/payroll/${encodeURIComponent(selectedRecord.client_id)}/payslips/pages/${encodeURIComponent(ent.payroll_receipt.page_id)}/file`
                                            ).catch(() => info(`Preview: ${ent.receipt_filename}`));
                                            return;
                                          }
                                          const r = findReceiptForEntry(month.receipts, ent);
                                          if (r) {
                                            setHighlightedReceiptId(r.id);
                                            setMonthTab(mTabKey, 'receipts');
                                          } else {
                                            openClientFile(ent.receipt_filename, null, ent.receipt_pages?.[0]);
                                          }
                                        }}
                                        style={{
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: 4,
                                          padding: '2px 8px',
                                          borderRadius: 6,
                                          border: '1px solid #bfdbfe',
                                          background: '#eff6ff',
                                          color: '#1d4ed8',
                                          fontSize: '0.72rem',
                                          fontWeight: 700,
                                          cursor: 'pointer',
                                        }}
                                      >
                                        <FileText size={12} />
                                        {ent.receipt_filename}
                                      </button>
                                    )}

                                    {ent.status === 'payslip_follows' ? (
                                      <span style={{ padding: '2px 8px', borderRadius: 6, background: '#f1f5f9', color: '#475569', fontSize: '0.72rem', fontWeight: 800 }}>
                                        {isDe ? 'Lohnabrechnung folgt aus der Lohnbuchhaltung' : 'Payslip follows from payroll'}
                                      </span>
                                    ) : isMatched ? (
                                      <span
                                        onClick={() => {
                                          const r = findReceiptForEntry(month.receipts, ent);
                                          if (r) {
                                            setHighlightedReceiptId(r.id);
                                            setMonthTab(mTabKey, 'receipts');
                                          }
                                        }}
                                        style={{
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: 4,
                                          padding: '2px 8px',
                                          borderRadius: 6,
                                          background: '#dcfce7',
                                          color: '#15803d',
                                          fontSize: '0.72rem',
                                          fontWeight: 800,
                                          cursor: ent.receipt_filename ? 'pointer' : 'default',
                                        }}
                                      >
                                        <Check size={13} strokeWidth={3} />
                                        {ent.status === 'no_receipt_needed'
                                          ? (isDe ? 'Kein Beleg nötig' : 'No receipt needed')
                                          : ent.payroll_receipt
                                            ? (isDe ? 'aus Lohnbuchhaltung (automatisch)' : 'from payroll (automatic)')
                                            : ''}
                                      </span>
                                    ) : ent.status === 'requested' ? (
                                      <span style={{ padding: '2px 8px', borderRadius: 6, background: '#fef3c7', color: '#b45309', fontSize: '0.72rem', fontWeight: 800 }}>
                                        {isDe ? 'angefordert' : 'requested'}
                                        {ent.workflow?.when ? ` ${ent.workflow.when.slice(8, 10)}/${ent.workflow.when.slice(5, 7)}` : ''}
                                      </span>
                                    ) : ent.status === 'problem' ? (
                                      <>
                                        <span style={{ color: '#dc2626', fontSize: '0.72rem', fontWeight: 800 }}>
                                          {isDe ? 'Problem' : 'Problem'}
                                        </span>
                                        {ent.workflow?.when && !ent.client_answer && (
                                          <span style={{ padding: '2px 6px', borderRadius: 6, background: '#fef3c7', color: '#b45309', fontSize: '0.7rem', fontWeight: 800 }}>
                                            {isDe ? 'angefordert' : 'requested'} {ent.workflow.when.slice(8, 10)}/{ent.workflow.when.slice(5, 7)}
                                          </span>
                                        )}
                                        <button
                                          type="button"
                                          disabled={busyKey !== null}
                                          onClick={() => {
                                            setPromptText('');
                                            setPendingPrompt({ targetArea, monthKey: month.month_key, action: 'ask_client', accountId, entryId: ent.id });
                                          }}
                                          style={{ padding: '3px 8px', borderRadius: 6, border: '1px solid #fca5a5', background: '#ffffff', color: '#b91c1c', fontSize: '0.72rem', fontWeight: 800, cursor: 'pointer' }}
                                        >
                                          {isDe ? 'Mandant fragen' : 'Ask client'}
                                        </button>
                                      </>
                                    ) : (
                                      <>
                                        <span style={{ color: '#dc2626', fontSize: '0.72rem', fontWeight: 800 }}>
                                          {isDe ? 'Beleg fehlt' : 'Receipt missing'}
                                        </span>
                                        <button
                                          type="button"
                                          disabled={busyKey !== null}
                                          onClick={() => {
                                            setPromptText('');
                                            setPendingPrompt({ targetArea, monthKey: month.month_key, action: 'request', accountId, entryId: ent.id });
                                          }}
                                          style={{ padding: '3px 8px', borderRadius: 6, border: '1px solid #cbd5e1', background: '#ffffff', color: '#0f172a', fontSize: '0.72rem', fontWeight: 800, cursor: 'pointer' }}
                                        >
                                          {isDe ? 'Anfordern' : 'Request'}
                                        </button>
                                        <button
                                          type="button"
                                          disabled={busyKey !== null}
                                          onClick={() => runRowAction(targetArea, month.month_key, 'no_receipt_needed', { accountId, entryId: ent.id })}
                                          style={{ padding: '3px 8px', borderRadius: 6, border: '1px solid #cbd5e1', background: '#f8fafc', color: '#475569', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer' }}
                                        >
                                          {isDe ? 'Kein Beleg nötig' : 'No receipt needed'}
                                        </button>
                                      </>
                                    )}
                                  </div>
                                  {ent.client_answer && (
                                    <div style={{ marginTop: '0.3rem', fontSize: '0.72rem', fontWeight: 700, color: '#2563eb' }}>
                                      {isDe ? 'Antwort' : 'Answer'}: {ent.client_answer}
                                    </div>
                                  )}
                                  {pendingPrompt && pendingPrompt.monthKey === month.month_key && pendingPrompt.entryId === ent.id && (
                                    <div style={{ marginTop: '0.4rem', display: 'flex', gap: '0.4rem', alignItems: 'center', flexWrap: 'wrap' }}>
                                      <input
                                        value={promptText}
                                        onChange={(e) => setPromptText(e.target.value)}
                                        maxLength={500}
                                        placeholder={isDe ? 'Optionale Nachricht an Mandant...' : 'Optional message to client...'}
                                        style={{ flex: 1, minWidth: 160, padding: '0.3rem 0.55rem', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: '0.75rem' }}
                                      />
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const p = pendingPrompt;
                                          setPendingPrompt(null);
                                          runRowAction(p.targetArea, p.monthKey, p.action, { accountId: p.accountId, entryId: p.entryId, queryText: promptText.trim() });
                                        }}
                                        style={{ padding: '0.3rem 0.65rem', borderRadius: 6, border: 'none', background: '#2563eb', color: '#fff', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer' }}
                                      >
                                        {isDe ? 'Senden' : 'Send'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setPendingPrompt(null)}
                                        style={{ padding: '0.3rem 0.55rem', borderRadius: 6, border: '1px solid #cbd5e1', background: '#fff', color: '#475569', fontSize: '0.72rem', cursor: 'pointer' }}
                                      >
                                        {isDe ? 'Abbrechen' : 'Cancel'}
                                      </button>
                                    </div>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    /* RECEIPTS TAB */
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                      {month.receipts.length === 0 ? (
                        <div style={{ padding: '1.5rem', textAlign: 'center', color: '#94a3b8', fontSize: '0.8rem' }}>
                          {isDe ? 'Keine Belege in diesem Monat.' : 'No receipts uploaded for this month.'}
                        </div>
                      ) : (
                        month.receipts.map((rec) => {
                          const isProb = rec.status === 'problem';
                          const isHigh = highlightedReceiptId === rec.id;
                          return (
                            <div
                              key={rec.id}
                              id={`rcpt-${rec.id}`}
                              style={{
                                padding: '0.75rem 0.9rem',
                                borderRadius: 10,
                                border: isHigh ? '2px solid #f59e0b' : isProb ? '1px solid #fca5a5' : '1px solid #a7f3d0',
                                background: isHigh ? '#fef3c7' : isProb ? '#fef2f2' : '#ecfdf5',
                                boxShadow: isHigh ? '0 0 0 2px rgba(245, 158, 11, 0.22)' : undefined,
                                display: 'flex',
                                flexWrap: 'wrap',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: '0.75rem',
                              }}
                            >
                              <div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                  <button
                                    type="button"
                                    title={isDe ? 'Beleg öffnen' : 'Open receipt'}
                                    onClick={() => openClientFile(rec.filename, rec.document_id, rec.pages?.[0])}
                                    style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: 0, border: 'none', background: 'transparent', fontWeight: 800, fontSize: '0.82rem', color: '#1d4ed8', cursor: 'pointer', textDecoration: 'underline' }}
                                  >
                                    <FileText size={13} />
                                    {rec.filename}
                                  </button>
                                  <span style={{ padding: '1px 7px', borderRadius: 5, background: '#ffffff', color: '#475569', fontSize: '0.7rem', fontWeight: 700 }}>
                                    {rec.ai_type}
                                  </span>
                                  <span style={{ padding: '1px 7px', borderRadius: 5, background: '#eff6ff', color: '#1d4ed8', fontSize: '0.7rem', fontWeight: 800 }}>
                                    SKR03 {rec.skr03_suggestion}
                                  </span>
                                </div>
                                <div style={{ fontSize: '0.74rem', color: '#475569', marginTop: 3 }}>
                                  {rec.date} · {rec.counterparty} · <strong>{rec.amount.toFixed(2)} €</strong>
                                  {rec.pages && rec.pages.length > 0 && (
                                    <span style={{ color: '#94a3b8' }}>
                                      {' '}
                                      · {isDe ? 'Seite' : 'page'} {rec.pages.join(', ')}
                                    </span>
                                  )}
                                </div>
                                {rec.problem_reason && isProb && (
                                  <div style={{ fontSize: '0.73rem', color: '#dc2626', fontWeight: 700, marginTop: 2 }}>
                                    {rec.problem_reason}
                                  </div>
                                )}
                              </div>

                              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                                <button
                                  type="button"
                                  onClick={() => openClientFile(rec.filename, rec.document_id, rec.pages?.[0])}
                                  style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 10px', borderRadius: 7, border: '1px solid #bfdbfe', background: '#ffffff', color: '#1d4ed8', fontSize: '0.74rem', fontWeight: 800, cursor: 'pointer' }}
                                >
                                  <FileText size={12} />
                                  {isDe ? 'Ansehen' : 'View'}
                                </button>
                                {isProb ? (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => runRowAction(targetArea, month.month_key, 'accept_difference', { accountId, receiptId: rec.id })}
                                      style={{ padding: '4px 10px', borderRadius: 7, border: 'none', background: '#10b981', color: '#ffffff', fontSize: '0.74rem', fontWeight: 800, cursor: 'pointer' }}
                                    >
                                      {isDe ? 'Differenz akzeptieren' : 'Accept difference'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => runRowAction(targetArea, month.month_key, 'ask_client', { accountId, entryId: rec.matched_entry_id, receiptId: rec.id })}
                                      style={{ padding: '4px 10px', borderRadius: 7, border: '1px solid #fca5a5', background: '#ffffff', color: '#b91c1c', fontSize: '0.74rem', fontWeight: 800, cursor: 'pointer' }}
                                    >
                                      {isDe ? 'Mandant fragen' : 'Ask client'}
                                    </button>
                                  </>
                                ) : (
                                  <span style={{ padding: '3px 9px', borderRadius: 6, background: '#dcfce7', color: '#15803d', fontSize: '0.73rem', fontWeight: 800 }}>
                                    ✓ {isDe ? 'Abgeglichen' : 'Matched'}
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  )}

                  {/* Bottom Month Actions: Ask client about all open items + Generate CSV (Agenda) */}
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.75rem', paddingTop: '0.4rem', borderTop: '1px solid #f1f5f9' }}>
                    {openCount > 0 && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setPromptText('');
                            setPendingPrompt({ targetArea, monthKey: month.month_key, action: 'ask_all_open', accountId });
                          }}
                          style={{
                            padding: '0.52rem 1rem',
                            borderRadius: 8,
                            border: 'none',
                            background: '#f59e0b',
                            color: '#ffffff',
                            fontWeight: 800,
                            fontSize: '0.8rem',
                            cursor: 'pointer',
                          }}
                        >
                          {isDe ? 'Mandant zu allen offenen Punkten fragen' : 'Ask client about all open items'}
                        </button>
                        {pendingPrompt && pendingPrompt.action === 'ask_all_open' && pendingPrompt.monthKey === month.month_key && (
                          <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center', flexWrap: 'wrap', flex: '1 1 260px' }}>
                            <input
                              value={promptText}
                              onChange={(e) => setPromptText(e.target.value)}
                              maxLength={500}
                              placeholder={isDe ? 'Nachricht zu allen offenen Punkten...' : 'Optional message for all open items...'}
                              style={{ flex: 1, minWidth: 160, padding: '0.42rem 0.65rem', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: '0.8rem' }}
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const p = pendingPrompt;
                                setPendingPrompt(null);
                                runRowAction(p.targetArea, p.monthKey, 'ask_all_open', { accountId: p.accountId, queryText: promptText.trim() });
                              }}
                              style={{ padding: '0.42rem 0.85rem', borderRadius: 6, border: 'none', background: '#2563eb', color: '#fff', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer' }}
                            >
                              {isDe ? 'Senden' : 'Send'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setPendingPrompt(null)}
                              style={{ padding: '0.42rem 0.7rem', borderRadius: 6, border: '1px solid #cbd5e1', background: '#fff', color: '#475569', fontSize: '0.78rem', cursor: 'pointer' }}
                            >
                              {isDe ? 'Abbrechen' : 'Cancel'}
                            </button>
                          </div>
                        )}
                      </>
                    )}

                    <button
                      type="button"
                      disabled={Boolean(month.review_calculating) || busyKey === `pw_${month.month_key}` || (month.open_paperwork_count ?? 0) === 0}
                      onClick={() => handleSendPaperworkQuestions(month.month_key)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        padding: '0.52rem 1rem',
                        borderRadius: 8,
                        border: month.review_calculating || (month.open_paperwork_count ?? 0) === 0 ? '1px solid #cbd5e1' : 'none',
                        background: month.review_calculating || (month.open_paperwork_count ?? 0) === 0 ? '#f1f5f9' : '#2563eb',
                        color: month.review_calculating || (month.open_paperwork_count ?? 0) === 0 ? '#94a3b8' : '#ffffff',
                        fontWeight: 800,
                        fontSize: '0.8rem',
                        cursor: month.review_calculating || (month.open_paperwork_count ?? 0) === 0 ? 'not-allowed' : 'pointer',
                      }}
                    >
                      <span>
                        {month.review_calculating
                          ? (isDe ? 'Review Gate berechnet noch…' : 'Review Gate still calculating')
                          : (isDe
                              ? `Belegfragen an Mandant senden (${month.open_paperwork_count ?? 0})`
                              : `Send paperwork questions to client (${month.open_paperwork_count ?? 0})`)}
                      </span>
                    </button>

                    {month.month_status === 'draft_ready' && (
                      <button
                        type="button"
                        disabled={busyKey === `approve_${month.month_key}`}
                        onClick={() => handleApproveMonth(month.month_key)}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          padding: '0.52rem 1rem',
                          borderRadius: 8,
                          border: 'none',
                          background: '#059669',
                          color: '#ffffff',
                          fontWeight: 800,
                          fontSize: '0.8rem',
                          cursor: 'pointer',
                        }}
                      >
                        <span>{isDe ? 'Monat freigeben & sperren' : 'Approve & lock month'}</span>
                      </button>
                    )}

                    {month.month_status === 'needs_review' && (
                      <button
                        type="button"
                        onClick={() => selectedRecord && fetchReviewGateForMonth(selectedRecord.client_id, month.month_key)}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          padding: '0.52rem 1rem',
                          borderRadius: 8,
                          border: 'none',
                          background: '#dc2626',
                          color: '#ffffff',
                          fontWeight: 800,
                          fontSize: '0.8rem',
                          cursor: 'pointer',
                        }}
                      >
                        <span>{isDe ? 'Review Gate öffnen' : 'Open Review Gate'}</span>
                      </button>
                    )}

                    {month.month_status === 'locked' && (month.new_uploads_after_lock ?? 0) > 0 && (
                    <span style={{ padding: '2px 8px', borderRadius: 6, background: '#fef3c7', color: '#b45309', fontSize: '0.72rem', fontWeight: 800 }}>
                      {isDe
                        ? `Neuer Upload nach Freigabe (${month.new_uploads_after_lock}) – zum Einbeziehen entsperren`
                        : `New upload after approval (${month.new_uploads_after_lock}) – unlock to include`}
                    </span>
                  )}
                  {month.month_status === 'locked' && (
                      <>
                        <button
                          type="button"
                          disabled={busyKey === `dl_${month.month_key}`}
                          onClick={() => handleDownloadZip(month.month_key, month.zip_filename)}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 6,
                            padding: '0.52rem 1rem',
                            borderRadius: 8,
                            border: 'none',
                            background: '#0f766e',
                            color: '#ffffff',
                            fontWeight: 800,
                            fontSize: '0.8rem',
                            cursor: 'pointer',
                          }}
                        >
                          <span>{isDe ? 'DATEV-ZIP herunterladen' : 'Download DATEV ZIP'}</span>
                        </button>
                        {month.approved_by && (
                          <span style={{ fontSize: '0.73rem', color: '#475569', fontWeight: 600 }}>
                            {isDe ? 'Freigegeben von' : 'Approved by'} {month.approved_by}
                            {month.approved_at ? ` (${new Date(month.approved_at).toLocaleString(isDe ? 'de-DE' : 'en-GB')})` : ''}
                          </span>
                        )}
                      </>
                    )}

                    <button
                      type="button"
                      disabled={openCount > 0 || busyKey === `csv_${month.month_key}`}
                      onClick={() => handleGenerateCsv(targetArea, month.month_key, accountId)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        padding: '0.52rem 1rem',
                        borderRadius: 8,
                        border: openCount > 0 ? '1px solid #cbd5e1' : 'none',
                        background: openCount > 0 ? '#f1f5f9' : '#10b981',
                        color: openCount > 0 ? '#94a3b8' : '#ffffff',
                        fontWeight: 800,
                        fontSize: '0.8rem',
                        cursor: openCount > 0 ? 'not-allowed' : 'pointer',
                      }}
                    >
                      {openCount > 0 && <Lock size={13} />}
                      <span>{isDe ? 'CSV generieren (Agenda)' : 'Generate CSV (Agenda)'}</span>
                    </button>

                    {openCount > 0 && (
                      <span style={{ fontSize: '0.72rem', color: '#94a3b8' }}>
                        {isDe ? 'CSV erst möglich, wenn nichts mehr offen ist.' : 'CSV only once nothing is open.'}
                      </span>
                    )}
                  </div>

                  {(month.paperwork_questions?.length ?? 0) > 0 && (
                    <div style={{ marginTop: '0.75rem', padding: '0.65rem 0.8rem', borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                      <div style={{ fontSize: '0.76rem', fontWeight: 800, color: '#334155', marginBottom: '0.4rem' }}>
                        {isDe ? 'Gesendete Belegfragen (Review Gate)' : 'Sent paperwork questions (Review Gate)'}
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                        {month.paperwork_questions!.map((pq) => (
                          <div key={pq.lineKey} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', fontSize: '0.76rem', padding: '0.4rem 0.55rem', borderRadius: 6, background: '#ffffff', border: '1px solid #e2e8f0' }}>
                            <div>
                              <span style={{ fontWeight: 700, color: '#0f172a' }}>{pq.date} · {pq.amount.toFixed(2)} €</span>{' '}
                              <span style={{ color: '#475569' }}>— {pq.text}</span>
                              {pq.client_answer && (
                                <div style={{ color: '#0369a1', fontWeight: 700, marginTop: 2 }}>
                                  {isDe ? 'Antwort' : 'Answer'}: {pq.client_answer}
                                  {pq.client_document_id ? ` (Doc: ${pq.client_document_id})` : ''}
                                </div>
                              )}
                            </div>
                            <span style={{
                              padding: '0.18rem 0.5rem',
                              borderRadius: 999,
                              fontWeight: 700,
                              fontSize: '0.7rem',
                              background: pq.status === 'answered' ? '#dcfce7' : '#fef3c7',
                              color: pq.status === 'answered' ? '#166534' : '#92400e',
                            }}>
                              {pq.status === 'answered' ? (isDe ? 'beantwortet' : 'answered') : (isDe ? 'angefragt' : 'requested')}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  // =========================================================================
  // LEVEL 1: ALL CLIENTS TABLE
  // =========================================================================
  if (!selectedRecord) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <div style={{ display: 'flex', gap: '0.65rem', alignItems: 'center' }}>
          <div style={{ position: 'relative', flex: 1, maxWidth: 420 }}>
            <Search size={15} color="#94a3b8" style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)' }} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && loadClients()}
              placeholder={isDe ? 'Mandant suchen: Name oder Nr.' : 'Search client: name or no.'}
              style={{ width: '100%', padding: '0.55rem 0.8rem 0.55rem 2.1rem', borderRadius: 9, border: '1px solid #cbd5e1', background: '#ffffff', fontSize: '0.84rem', boxSizing: 'border-box' }}
            />
          </div>
          <button
            type="button"
            onClick={loadClients}
            style={{ padding: '0.55rem 0.85rem', borderRadius: 9, border: '1px solid #cbd5e1', background: '#ffffff', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: '0.8rem' }}
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            <span>{isDe ? 'Aktualisieren' : 'Refresh'}</span>
          </button>
        </div>

        <div style={{ background: '#ffffff', borderRadius: '1rem', border: '1px solid #e2e8f0', overflow: 'hidden', boxShadow: '0 2px 10px rgba(15, 23, 42, 0.03)' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.84rem' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid #e2e8f0', background: '#f8fafc', color: '#64748b', fontSize: '0.74rem' }}>
                <th style={{ padding: '0.75rem 1rem', textAlign: 'left', width: 70 }}>No.</th>
                <th style={{ padding: '0.75rem 1rem', textAlign: 'left' }}>{isDe ? 'Mandant' : 'Client'}</th>
                <th style={{ padding: '0.75rem 1rem', textAlign: 'center' }}>Bank</th>
                <th style={{ padding: '0.75rem 1rem', textAlign: 'center' }}>{isDe ? 'Kasse' : 'Cash'}</th>
                <th style={{ padding: '0.75rem 1rem', textAlign: 'right' }}>{isDe ? 'Offen gesamt' : 'Open total'}</th>
              </tr>
            </thead>
            <tbody>
              {clients.map((c) => (
                <tr
                  key={c.client_id}
                  onClick={() => openClient(c.client_id)}
                  style={{ borderBottom: '1px solid #f1f5f9', cursor: 'pointer' }}
                >
                  <td style={{ padding: '0.85rem 1rem', fontWeight: 800, color: '#475569' }}>{c.client_number}</td>
                  <td style={{ padding: '0.85rem 1rem', fontWeight: 900, color: '#0f172a' }}>{c.client_name}</td>
                  <td style={{ padding: '0.85rem 1rem', textAlign: 'center' }}>
                    {c.bank_open > 0 ? (
                      <span style={{ padding: '2px 9px', borderRadius: 6, background: '#fee2e2', color: '#b91c1c', fontWeight: 800, fontSize: '0.76rem' }}>
                        {c.bank_open}
                      </span>
                    ) : (
                      <span style={{ padding: '2px 8px', borderRadius: 6, background: '#dcfce7', color: '#15803d', fontWeight: 800, fontSize: '0.76rem' }}>
                        ✓
                      </span>
                    )}
                  </td>
                  <td style={{ padding: '0.85rem 1rem', textAlign: 'center' }}>
                    {c.cash_open > 0 ? (
                      <span style={{ padding: '2px 9px', borderRadius: 6, background: '#fee2e2', color: '#b91c1c', fontWeight: 800, fontSize: '0.76rem' }}>
                        {c.cash_open}
                      </span>
                    ) : (
                      <span style={{ color: '#94a3b8' }}>–</span>
                    )}
                  </td>
                  <td style={{ padding: '0.85rem 1rem', textAlign: 'right', fontWeight: 900, color: c.open_total > 0 ? '#0f172a' : '#94a3b8' }}>
                    {c.open_total > 0 ? c.open_total : '–'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  const selectedAccount =
    area === 'bank' && selectedAccountId
      ? selectedRecord.bank_accounts.find((a) => a.id === selectedAccountId) || null
      : null;

  // =========================================================================
  // LEVEL 2 & 3: BREADCRUMB + BANK / CASH DRILL-DOWN
  // =========================================================================
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      {/* Breadcrumb */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap', fontSize: '0.84rem', fontWeight: 800 }}>
        <button
          type="button"
          onClick={() => {
            setSelectedRecord(null);
            setArea('none');
            setSelectedAccountId(null);
          }}
          style={{ border: 'none', background: 'none', padding: 0, color: '#2563eb', fontWeight: 800, cursor: 'pointer' }}
        >
          {isDe ? 'Alle Mandanten' : 'All clients'}
        </button>
        <span style={{ color: '#94a3b8' }}>›</span>
        <button
          type="button"
          onClick={() => {
            setArea('none');
            setSelectedAccountId(null);
          }}
          style={{ border: 'none', background: 'none', padding: 0, color: area === 'none' ? '#0f172a' : '#2563eb', fontWeight: 800, cursor: 'pointer' }}
        >
          {selectedRecord.client_number} · {selectedRecord.client_name}
        </button>
        {area !== 'none' && (
          <>
            <span style={{ color: '#94a3b8' }}>›</span>
            <button
              type="button"
              onClick={() => setSelectedAccountId(null)}
              style={{ border: 'none', background: 'none', padding: 0, color: !selectedAccount ? '#0f172a' : '#2563eb', fontWeight: 800, cursor: 'pointer' }}
            >
              {area === 'bank' ? 'Bank' : (isDe ? 'Kasse' : 'Cash')}
            </button>
          </>
        )}
        {selectedAccount && (
          <>
            <span style={{ color: '#94a3b8' }}>›</span>
            <span style={{ color: '#0f172a' }}>
              {selectedAccount.bank_name} ··· {selectedAccount.last4}
            </span>
          </>
        )}
      </div>

      {/* LEVEL 2: Two Tiles (Bank | Cash) */}
      {area === 'none' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 340px))', gap: '1rem' }}>
          <div
            onClick={() => setArea('bank')}
            style={{
              background: '#ffffff',
              borderRadius: '1rem',
              border: '1px solid #e2e8f0',
              padding: '1.25rem',
              cursor: 'pointer',
              boxShadow: '0 2px 10px rgba(15, 23, 42, 0.04)',
            }}
          >
            <div style={{ display: 'inline-flex', padding: 8, borderRadius: 10, background: '#eff6ff', color: '#1d4ed8', marginBottom: 10 }}>
              <Landmark size={20} />
            </div>
            <div style={{ fontSize: '1.05rem', fontWeight: 900, color: '#0f172a' }}>Bank</div>
            <div style={{ fontSize: '0.8rem', color: '#64748b', marginTop: 3 }}>
              {selectedRecord.bank_accounts.length} {isDe ? 'Konten' : 'Accounts'}
            </div>
            <div style={{ marginTop: 12 }}>
              <span style={{ padding: '3px 9px', borderRadius: 7, background: bankOpenCount > 0 ? '#fee2e2' : '#dcfce7', color: bankOpenCount > 0 ? '#b91c1c' : '#15803d', fontSize: '0.76rem', fontWeight: 800 }}>
                {bankOpenCount > 0 ? `${bankOpenCount} ${isDe ? 'offen' : 'open'}` : '✓ all fine'}
              </span>
            </div>
          </div>

          <div
            onClick={() => {
              setArea('cash');
              resetMonthTabs();
            }}
            style={{
              background: '#ffffff',
              borderRadius: '1rem',
              border: '1px solid #e2e8f0',
              padding: '1.25rem',
              cursor: 'pointer',
              boxShadow: '0 2px 10px rgba(15, 23, 42, 0.04)',
            }}
          >
            <div style={{ display: 'inline-flex', padding: 8, borderRadius: 10, background: '#ecfdf5', color: '#059669', marginBottom: 10 }}>
              <Banknote size={20} />
            </div>
            <div style={{ fontSize: '1.05rem', fontWeight: 900, color: '#0f172a' }}>{isDe ? 'Kasse' : 'Cash'}</div>
            <div style={{ fontSize: '0.8rem', color: '#64748b', marginTop: 3 }}>
              {isDe ? 'Bestand' : 'Balance'} {selectedRecord.cash_balance.toFixed(2)} €
            </div>
            <div style={{ marginTop: 12 }}>
              <span style={{ padding: '3px 9px', borderRadius: 7, background: cashOpenCount > 0 ? '#fee2e2' : '#dcfce7', color: cashOpenCount > 0 ? '#b91c1c' : '#15803d', fontSize: '0.76rem', fontWeight: 800 }}>
                {cashOpenCount > 0 ? `${cashOpenCount} ${isDe ? 'offen' : 'open'}` : '✓ all fine'}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* LEVEL 3A: BANK ACCOUNTS LIST */}
      {area === 'bank' && !selectedAccount && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          {selectedRecord.bank_accounts.map((acc) => {
            const accOpen = acc.months.reduce((s, m) => s + countOpen(m), 0);
            return (
              <div
                key={acc.id}
                onClick={() => {
                  setSelectedAccountId(acc.id);
                  resetMonthTabs();
                  if (acc.months.length > 0) {
                    setExpandedMonths({ [acc.months[0].month_key]: true });
                  }
                }}
                style={{
                  background: '#ffffff',
                  borderRadius: '1rem',
                  border: '1px solid #e2e8f0',
                  padding: '1rem 1.25rem',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  cursor: 'pointer',
                  boxShadow: '0 2px 8px rgba(15, 23, 42, 0.03)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
                  <div style={{ padding: 10, borderRadius: 10, background: '#f1f5f9', color: '#334155' }}>
                    <Landmark size={20} />
                  </div>
                  <div>
                    <div style={{ fontWeight: 900, fontSize: '0.94rem', color: '#0f172a' }}>
                      {acc.bank_name} ··· {acc.last4}
                    </div>
                    <div style={{ fontSize: '0.76rem', color: '#64748b', fontWeight: 700 }}>
                      SKR03 {acc.skr03_account}
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                  <span style={{ padding: '3px 9px', borderRadius: 7, background: accOpen > 0 ? '#fee2e2' : '#dcfce7', color: accOpen > 0 ? '#b91c1c' : '#15803d', fontSize: '0.76rem', fontWeight: 800 }}>
                    {accOpen > 0 ? `${accOpen} ${isDe ? 'offen' : 'open'}` : '✓ all fine'}
                  </span>
                  <ChevronRight size={16} color="#94a3b8" />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* LEVEL 3A-DETAIL: BANK ACCOUNT STATEMENTS | RECEIPTS */}
      {area === 'bank' && selectedAccount && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {renderMonthsList(selectedAccount.months, 'bank', selectedAccount.id)}
        </div>
      )}

      {/* LEVEL 3B: CASH BOOK | RECEIPTS */}
      {area === 'cash' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {renderMonthsList(selectedRecord.cash_months, 'cash')}
        </div>
      )}

      <ReviewGateModal
        isOpen={reviewGateOpen}
        onClose={() => setReviewGateOpen(false)}
        report={reviewGateReport}
        isDe={isDe}
        apiBase={API_BASE}
        clientId={selectedRecord.client_id}
        onRefresh={async () => {
          if (selectedRecord && reviewGateMonthKey) {
            await fetchReviewGateForMonth(selectedRecord.client_id, reviewGateMonthKey);
            await openClient(selectedRecord.client_id);
          }
        }}
      />
    </div>
  );
};
