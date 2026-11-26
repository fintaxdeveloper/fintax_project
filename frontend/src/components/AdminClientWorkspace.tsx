import React, { useEffect, useMemo, useState } from 'react';
import {
  Landmark,
  Banknote,
  FileSpreadsheet,
  Users,
  Building2,
  Download,
  Eye,
  FileText,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  FolderOpen,
  Receipt,
  Clock,
  Mail,
} from 'lucide-react';
import type { Language } from '../translations';
import { downloadAuthenticatedFile } from '../utils/authFile';
import { CorrespondenceWorkspace } from './CorrespondenceWorkspace';

export interface WorkspaceUserItem {
  id: string;
  email: string;
  name: string;
  role: 'CLIENT' | 'STAFF' | 'ADMIN';
  client_number?: string;
  is_active: boolean;
  created_at: string;
}

export interface WorkspaceDocItem {
  id: string;
  client_id: string;
  category: string;
  sub_types?: string[];
  original_filename: string;
  stored_filename?: string;
  file_path: string;
  relative_path?: string;
  file_checksum?: string;
  mime_type?: string;
  size_bytes?: number;
  uploaded_at: string;
  status: string;
}

interface CashEntryItem {
  id: string;
  title: string;
  category?: string;
  description?: string;
  amount: number;
  is_income: boolean;
  is_gross?: boolean;
  vat_rate?: string | null;
  entry_date?: string;
  created_at?: string;
  month: number;
  year: number;
  receipt_document_id?: string | null;
  receipt_filename?: string | null;
  skr03_account?: string;
  bu_code?: string;
  needs_review?: boolean;
  review_note?: string | null;
  export_status?: string;
}

interface CashSummary {
  openingBalance: number;
  openingBalanceSource?: string;
  totalIncome: number;
  totalExpense: number;
  closingBalance: number;
  minBalance?: number;
  hasNegativeCash?: boolean;
  entriesCount: number;
}

interface BankStatementItem {
  id: string;
  client_id?: string;
  filename?: string;
  bank_name?: string;
  iban?: string;
  statement_date?: string;
  opening_balance?: number;
  closing_balance?: number;
  transactions?: Array<{
    date?: string;
    description?: string;
    counterparty?: string;
    amount?: number;
    skr03_account?: string;
  }>;
  created_at?: string;
}

interface Props {
  apiBase: string;
  lang: Language;
  client: WorkspaceUserItem;
  clientDocs: WorkspaceDocItem[];
  token: string | null;
  onPreviewDoc: (doc: WorkspaceDocItem) => void;
  onError: (msg: string) => void;
  onSuccess: (msg: string) => void;
  renderAllDocsSection: () => React.ReactNode;
}

type MainSection = 'FIN_ACCOUNTING' | 'PAYROLL' | 'MASTER_RECORDS' | 'CORRESPONDENCE';
type FinSubTab = 'BANK' | 'CASH' | 'OTHER';

const MONTH_OPTIONS = [
  { num: 1, en: 'January', de: 'Januar' },
  { num: 2, en: 'February', de: 'Februar' },
  { num: 3, en: 'March', de: 'März' },
  { num: 4, en: 'April', de: 'April' },
  { num: 5, en: 'May', de: 'Mai' },
  { num: 6, en: 'June', de: 'Juni' },
  { num: 7, en: 'July', de: 'Juli' },
  { num: 8, en: 'August', de: 'August' },
  { num: 9, en: 'September', de: 'September' },
  { num: 10, en: 'October', de: 'Oktober' },
  { num: 11, en: 'November', de: 'November' },
  { num: 12, en: 'December', de: 'Dezember' },
];

function triggerCsvDownload(filename: string, headers: string[], rows: Array<Array<string | number | boolean | null | undefined>>) {
  const escapeCell = (val: string | number | boolean | null | undefined) => {
    const str = val === null || val === undefined ? '' : String(val);
    return `"${str.replace(/"/g, '""')}"`;
  };
  const csv = [
    headers.map(escapeCell).join(';'),
    ...rows.map((r) => r.map(escapeCell).join(';')),
  ].join('\r\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function formatMoney(val: number, isDe: boolean) {
  const fixed = Number(val || 0).toFixed(2);
  return `${isDe ? fixed.replace('.', ',') : fixed} €`;
}

export const AdminClientWorkspace: React.FC<Props> = ({
  apiBase,
  lang,
  client,
  clientDocs,
  token,
  onPreviewDoc,
  onError,
  onSuccess,
  renderAllDocsSection,
}) => {
  const isDe = lang === 'de';
  const now = new Date();
  const [mainSection, setMainSection] = useState<MainSection>('FIN_ACCOUNTING');
  const [finSubTab, setFinSubTab] = useState<FinSubTab>('CASH');
  const [month, setMonth] = useState<number>(now.getMonth() + 1);
  const [year, setYear] = useState<number>(now.getFullYear());

  // Cash state
  const [cashLoading, setCashLoading] = useState(false);
  const [cashEntries, setCashEntries] = useState<CashEntryItem[]>([]);
  const [cashSummary, setCashSummary] = useState<CashSummary | null>(null);

  // Bank state
  const [bankLoading, setBankLoading] = useState(false);
  const [bankStatements, setBankStatements] = useState<BankStatementItem[]>([]);

  // Payroll state
  const [payrollLoading, setPayrollLoading] = useState(false);
  const [payrollData, setPayrollData] = useState<any>(null);
  const [timesheets, setTimesheets] = useState<any[]>([]);

  // Master Data state
  const [masterLoading, setMasterLoading] = useState(false);
  const [masterData, setMasterData] = useState<any>(null);

  const authHeaders = useMemo(() => {
    const h: Record<string, string> = {};
    if (token) h['Authorization'] = `Bearer ${token}`;
    return h;
  }, [token]);

  const loadCash = async () => {
    setCashLoading(true);
    try {
      const [entriesRes, summaryRes] = await Promise.all([
        fetch(`${apiBase}/cash-entries?client_id=${encodeURIComponent(client.id)}&month=${month}&year=${year}`, {
          headers: authHeaders,
        }),
        fetch(`${apiBase}/cash-entries/summary?client_id=${encodeURIComponent(client.id)}&month=${month}&year=${year}`, {
          headers: authHeaders,
        }),
      ]);
      if (entriesRes.ok) {
        const data = await entriesRes.json();
        setCashEntries(Array.isArray(data) ? data : []);
      } else {
        setCashEntries([]);
      }
      if (summaryRes.ok) {
        setCashSummary(await summaryRes.json());
      } else {
        setCashSummary(null);
      }
    } catch (err: any) {
      onError(err?.message || 'Failed to load cash book entries.');
    } finally {
      setCashLoading(false);
    }
  };

  const loadBank = async () => {
    setBankLoading(true);
    try {
      const res = await fetch(`${apiBase}/bank-statements`, { headers: authHeaders });
      if (res.ok) {
        const list = await res.json();
        const arr = Array.isArray(list) ? list : [];
        const filtered = arr.filter((s: BankStatementItem) => !s.client_id || s.client_id === client.id);
        setBankStatements(filtered);
      }
    } catch {
      setBankStatements([]);
    } finally {
      setBankLoading(false);
    }
  };

  const loadPayroll = async () => {
    setPayrollLoading(true);
    try {
      const [ovRes, tsRes] = await Promise.all([
        fetch(`${apiBase}/payroll/overview?client_id=${encodeURIComponent(client.id)}`, { headers: authHeaders }),
        fetch(`${apiBase}/payroll/timesheets?client_id=${encodeURIComponent(client.id)}&month=${month}&year=${year}`, {
          headers: authHeaders,
        }),
      ]);
      if (ovRes.ok) {
        setPayrollData(await ovRes.json());
      }
      if (tsRes.ok) {
        const tsJson = await tsRes.json();
        setTimesheets(Array.isArray(tsJson?.timesheets) ? tsJson.timesheets : Array.isArray(tsJson) ? tsJson : []);
      }
    } catch (err: any) {
      onError(err?.message || 'Failed to load payroll data.');
    } finally {
      setPayrollLoading(false);
    }
  };

  const loadMasterData = async () => {
    setMasterLoading(true);
    try {
      const res = await fetch(`${apiBase}/master-data?client_id=${encodeURIComponent(client.id)}`, {
        headers: authHeaders,
      });
      if (res.ok) {
        setMasterData(await res.json());
      }
    } catch (err: any) {
      onError(err?.message || 'Failed to load master records.');
    } finally {
      setMasterLoading(false);
    }
  };

  useEffect(() => {
    if (mainSection === 'FIN_ACCOUNTING') {
      if (finSubTab === 'CASH') loadCash();
      if (finSubTab === 'BANK') loadBank();
    } else if (mainSection === 'PAYROLL') {
      loadPayroll();
    } else if (mainSection === 'MASTER_RECORDS') {
      loadMasterData();
    }
  }, [client.id, mainSection, finSubTab, month, year]);

  // Derived document groups
  const bankDocs = useMemo(
    () =>
      clientDocs.filter((d) => {
        const hay = `${d.category} ${(d.sub_types || []).join(' ')} ${d.relative_path || ''} ${d.original_filename}`.toLowerCase();
        return hay.includes('bank') || hay.includes('kontoauszug');
      }),
    [clientDocs]
  );

  const payrollDocs = useMemo(
    () =>
      clientDocs.filter((d) => {
        const hay = `${d.category} ${(d.sub_types || []).join(' ')} ${d.relative_path || ''}`.toLowerCase();
        return hay.includes('02_lohn') || hay.includes('02_lobu') || hay.includes('lohn') || hay.includes('payroll');
      }),
    [clientDocs]
  );

  const masterDocs = useMemo(
    () =>
      clientDocs.filter((d) => {
        const hay = `${d.category} ${(d.sub_types || []).join(' ')} ${d.relative_path || ''}`.toLowerCase();
        return hay.includes('00_stamm') || hay.includes('stammdaten') || hay.includes('master');
      }),
    [clientDocs]
  );

  // Chronological cash rows with running balance
  const cashLedger = useMemo(() => {
    const sorted = [...cashEntries].sort((a, b) => {
      const da = new Date(a.entry_date || a.created_at || 0).getTime();
      const db = new Date(b.entry_date || b.created_at || 0).getTime();
      return da - db;
    });
    const opening = Number(cashSummary?.openingBalance ?? 0);
    let running = opening;
    let totalIn = 0;
    let totalOut = 0;
    const rows = sorted.map((e, idx) => {
      const amt = Number(e.amount || 0);
      if (e.is_income) {
        totalIn += amt;
        running += amt;
      } else {
        totalOut += amt;
        running -= amt;
      }
      const dt = new Date(e.entry_date || e.created_at || Date.now());
      const dateStr = `${String(dt.getDate()).padStart(2, '0')}.${String(dt.getMonth() + 1).padStart(2, '0')}.${dt.getFullYear()}`;
      return {
        ...e,
        voucher: `K-${101 + idx}`,
        dateStr,
        runningBalance: running,
      };
    });
    return { opening, totalIn, totalOut, closing: running, rows };
  }, [cashEntries, cashSummary]);

  const handleDownloadCashAgenda = async (format: 'csv' | 'zip') => {
    try {
      const opening = cashSummary?.openingBalance ?? 0;
      const url = `${apiBase}/cash-entries/export-agenda?client_id=${encodeURIComponent(client.id)}&month=${month}&year=${year}&opening_balance=${opening}&format=${format}`;
      const fallback =
        format === 'zip'
          ? `DATEV_Kasse_${client.client_number || client.name}_${year}_${String(month).padStart(2, '0')}.zip`
          : `EXTF_Buchungen_Kasse_${year}_${String(month).padStart(2, '0')}.csv`;
      await downloadAuthenticatedFile(url, fallback);
      onSuccess(isDe ? 'Agenda-Export heruntergeladen.' : 'Agenda export downloaded.');
    } catch (err: any) {
      onError(err?.message || 'Failed to download Agenda export.');
    }
  };

  const handleDownloadBankCsv = () => {
    if (bankStatements.length > 0) {
      const rows: Array<Array<string | number>> = [];
      bankStatements.forEach((st) => {
        if (st.transactions && st.transactions.length > 0) {
          st.transactions.forEach((tx) => {
            rows.push([
              st.bank_name || '',
              st.iban || '',
              tx.date || st.statement_date || '',
              tx.counterparty || '',
              tx.description || '',
              tx.amount ?? 0,
              tx.skr03_account || '',
            ]);
          });
        } else {
          rows.push([
            st.bank_name || '',
            st.iban || '',
            st.statement_date || '',
            st.filename || '',
            'Statement',
            st.closing_balance ?? 0,
            '1200',
          ]);
        }
      });
      triggerCsvDownload(`Bank_${client.client_number || client.name}_${year}_${month}.csv`, [
        'Bank',
        'IBAN',
        'Date',
        'Counterparty',
        'Description',
        'Amount (EUR)',
        'SKR03',
      ], rows);
    } else {
      triggerCsvDownload(
        `Bank_Docs_${client.client_number || client.name}_${year}_${month}.csv`,
        ['Filename', 'Category', 'Uploaded At', 'Status', 'Path'],
        bankDocs.map((d) => [d.original_filename, d.category, d.uploaded_at, d.status, d.relative_path || d.file_path])
      );
    }
  };

  const sectionBtnStyle = (active: boolean, accent: string): React.CSSProperties => ({
    flex: 1,
    minWidth: '210px',
    padding: '1rem 1.25rem',
    borderRadius: '0.875rem',
    border: active ? `2px solid ${accent}` : '1.5px solid #e2e8f0',
    background: active ? '#ffffff' : '#f8fafc',
    boxShadow: active ? `0 6px 18px -4px ${accent}33` : 'none',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    gap: '0.875rem',
    textAlign: 'left',
    transition: 'all 0.15s ease',
  });

  const subTabStyle = (active: boolean): React.CSSProperties => ({
    padding: '0.55rem 1.1rem',
    borderRadius: '0.625rem',
    border: active ? '1.5px solid #2563eb' : '1px solid #e2e8f0',
    background: active ? '#eff6ff' : '#ffffff',
    color: active ? '#1d4ed8' : '#475569',
    fontSize: '0.85rem',
    fontWeight: 800,
    cursor: 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.45rem',
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      {/* 3 Primary Client Workspace Options */}
      <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
        <button
          type="button"
          onClick={() => setMainSection('FIN_ACCOUNTING')}
          style={sectionBtnStyle(mainSection === 'FIN_ACCOUNTING', '#2563eb')}
        >
          <div style={{
            width: '44px',
            height: '44px',
            borderRadius: '0.75rem',
            background: mainSection === 'FIN_ACCOUNTING' ? '#2563eb' : '#e0e7ff',
            color: mainSection === 'FIN_ACCOUNTING' ? '#ffffff' : '#1d4ed8',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}>
            <Landmark size={22} />
          </div>
          <div>
            <div style={{ fontSize: '0.975rem', fontWeight: 800, color: '#0f172a' }}>
              {isDe ? 'Finanzbuchhaltung' : 'Financial Accounting'}
            </div>
            <div style={{ fontSize: '0.775rem', color: '#64748b', marginTop: '0.15rem' }}>
              {isDe ? 'Bank, Kasse (Kassenbuch) & Belege' : 'Bank, Cash Book & Other Data'}
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setMainSection('PAYROLL')}
          style={sectionBtnStyle(mainSection === 'PAYROLL', '#059669')}
        >
          <div style={{
            width: '44px',
            height: '44px',
            borderRadius: '0.75rem',
            background: mainSection === 'PAYROLL' ? '#059669' : '#d1fae5',
            color: mainSection === 'PAYROLL' ? '#ffffff' : '#047857',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}>
            <Users size={22} />
          </div>
          <div>
            <div style={{ fontSize: '0.975rem', fontWeight: 800, color: '#0f172a' }}>
              {isDe ? 'Lohnbuchhaltung' : 'Payroll'}
            </div>
            <div style={{ fontSize: '0.775rem', color: '#64748b', marginTop: '0.15rem' }}>
              {isDe ? 'Mitarbeiter, Sofortmeldung & Stunden' : 'Employees, Sofortmeldung & Timesheets'}
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setMainSection('MASTER_RECORDS')}
          style={sectionBtnStyle(mainSection === 'MASTER_RECORDS', '#7c3aed')}
        >
          <div style={{
            width: '44px',
            height: '44px',
            borderRadius: '0.75rem',
            background: mainSection === 'MASTER_RECORDS' ? '#7c3aed' : '#ede9fe',
            color: mainSection === 'MASTER_RECORDS' ? '#ffffff' : '#6d28d9',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}>
            <Building2 size={22} />
          </div>
          <div>
            <div style={{ fontSize: '0.975rem', fontWeight: 800, color: '#0f172a' }}>
              {isDe ? 'Stammdaten' : 'Master Records'}
            </div>
            <div style={{ fontSize: '0.775rem', color: '#64748b', marginTop: '0.15rem' }}>
              {isDe ? 'Firmendaten, Steuernummer & Vollmacht' : 'Company Details, Tax IDs & POA'}
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setMainSection('CORRESPONDENCE')}
          style={sectionBtnStyle(mainSection === 'CORRESPONDENCE', '#d97706')}
        >
          <div style={{
            width: '44px',
            height: '44px',
            borderRadius: '0.75rem',
            background: mainSection === 'CORRESPONDENCE' ? '#d97706' : '#fef3c7',
            color: mainSection === 'CORRESPONDENCE' ? '#ffffff' : '#b45309',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}>
            <Mail size={22} />
          </div>
          <div>
            <div style={{ fontSize: '0.975rem', fontWeight: 800, color: '#0f172a' }}>
              {isDe ? 'Schriftverkehr' : 'Correspondence'}
            </div>
            <div style={{ fontSize: '0.775rem', color: '#64748b', marginTop: '0.15rem' }}>
              {isDe ? 'Behördenbriefe, Fristen & FinTax-Antwort' : 'Official Letters, Deadlines & Replies'}
            </div>
          </div>
        </button>
      </div>

      {/* SECTION 1: FINANCIAL ACCOUNTING */}
      {mainSection === 'FIN_ACCOUNTING' && (
        <div style={{
          background: '#ffffff',
          borderRadius: '1rem',
          border: '1px solid #e2e8f0',
          padding: '1.25rem 1.5rem',
          boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
          display: 'flex',
          flexDirection: 'column',
          gap: '1.25rem',
        }}>
          {/* Sub-tabs + Month/Year Bar */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <button type="button" onClick={() => setFinSubTab('CASH')} style={subTabStyle(finSubTab === 'CASH')}>
                <Banknote size={16} />
                {isDe ? 'Kasse (Kassenbuch)' : 'Cash (Kassenbuch)'}
              </button>
              <button type="button" onClick={() => setFinSubTab('BANK')} style={subTabStyle(finSubTab === 'BANK')}>
                <Landmark size={16} />
                {isDe ? 'Bank' : 'Bank'}
              </button>
              <button type="button" onClick={() => setFinSubTab('OTHER')} style={subTabStyle(finSubTab === 'OTHER')}>
                <FolderOpen size={16} />
                {isDe ? 'Weitere Belege & Daten' : 'Other Data'}
              </button>
            </div>

            {finSubTab !== 'OTHER' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <select
                  value={month}
                  onChange={(e) => setMonth(Number(e.target.value))}
                  style={{ padding: '0.45rem 0.7rem', borderRadius: '0.5rem', border: '1.5px solid #cbd5e1', fontSize: '0.825rem', fontWeight: 700, color: '#0f172a' }}
                >
                  {MONTH_OPTIONS.map((m) => (
                    <option key={m.num} value={m.num}>
                      {isDe ? m.de : m.en}
                    </option>
                  ))}
                </select>
                <select
                  value={year}
                  onChange={(e) => setYear(Number(e.target.value))}
                  style={{ padding: '0.45rem 0.7rem', borderRadius: '0.5rem', border: '1.5px solid #cbd5e1', fontSize: '0.825rem', fontWeight: 700, color: '#0f172a' }}
                >
                  {[2024, 2025, 2026, 2027].map((yr) => (
                    <option key={yr} value={yr}>
                      {yr}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={finSubTab === 'CASH' ? loadCash : loadBank}
                  style={{
                    background: '#f8fafc',
                    border: '1px solid #cbd5e1',
                    borderRadius: '0.5rem',
                    padding: '0.45rem 0.65rem',
                    cursor: 'pointer',
                    color: '#475569',
                    display: 'flex',
                    alignItems: 'center',
                  }}
                  title={isDe ? 'Aktualisieren' : 'Refresh'}
                >
                  <RefreshCw size={15} />
                </button>
              </div>
            )}
          </div>

          {/* CASH SUB-TAB */}
          {finSubTab === 'CASH' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              {/* Summary + Export Toolbar */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
                <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
                  <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '0.625rem', padding: '0.55rem 0.9rem' }}>
                    <div style={{ fontSize: '0.7rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>
                      {isDe ? 'Anfangsbestand' : 'Opening'}
                    </div>
                    <div style={{ fontSize: '0.95rem', fontWeight: 800, color: '#0f172a' }}>
                      {formatMoney(cashLedger.opening, isDe)}
                    </div>
                  </div>
                  <div style={{ background: '#ecfdf5', border: '1px solid #a7f3d0', borderRadius: '0.625rem', padding: '0.55rem 0.9rem' }}>
                    <div style={{ fontSize: '0.7rem', fontWeight: 700, color: '#047857', textTransform: 'uppercase' }}>
                      {isDe ? 'Einnahmen' : 'Receipts'}
                    </div>
                    <div style={{ fontSize: '0.95rem', fontWeight: 800, color: '#059669' }}>
                      +{formatMoney(cashLedger.totalIn, isDe)}
                    </div>
                  </div>
                  <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '0.625rem', padding: '0.55rem 0.9rem' }}>
                    <div style={{ fontSize: '0.7rem', fontWeight: 700, color: '#b91c1c', textTransform: 'uppercase' }}>
                      {isDe ? 'Ausgaben' : 'Payments'}
                    </div>
                    <div style={{ fontSize: '0.95rem', fontWeight: 800, color: '#dc2626' }}>
                      -{formatMoney(cashLedger.totalOut, isDe)}
                    </div>
                  </div>
                  <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '0.625rem', padding: '0.55rem 0.9rem' }}>
                    <div style={{ fontSize: '0.7rem', fontWeight: 700, color: '#1d4ed8', textTransform: 'uppercase' }}>
                      {isDe ? 'Endbestand' : 'Closing'}
                    </div>
                    <div style={{ fontSize: '0.95rem', fontWeight: 900, color: '#1e40af' }}>
                      {formatMoney(cashLedger.closing, isDe)}
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    disabled={cashLedger.rows.length === 0}
                    onClick={() => handleDownloadCashAgenda('csv')}
                    style={{
                      background: cashLedger.rows.length === 0 ? '#e2e8f0' : '#059669',
                      color: cashLedger.rows.length === 0 ? '#94a3b8' : '#ffffff',
                      border: 'none',
                      padding: '0.55rem 0.95rem',
                      borderRadius: '0.5rem',
                      fontSize: '0.8125rem',
                      fontWeight: 700,
                      cursor: cashLedger.rows.length === 0 ? 'not-allowed' : 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.4rem',
                    }}
                  >
                    <Download size={15} />
                    {isDe ? 'Agenda EXTF CSV' : 'Download Agenda CSV'}
                  </button>
                  <button
                    type="button"
                    disabled={cashLedger.rows.length === 0}
                    onClick={() => handleDownloadCashAgenda('zip')}
                    style={{
                      background: cashLedger.rows.length === 0 ? '#e2e8f0' : '#1d4ed8',
                      color: cashLedger.rows.length === 0 ? '#94a3b8' : '#ffffff',
                      border: 'none',
                      padding: '0.55rem 0.95rem',
                      borderRadius: '0.5rem',
                      fontSize: '0.8125rem',
                      fontWeight: 700,
                      cursor: cashLedger.rows.length === 0 ? 'not-allowed' : 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.4rem',
                    }}
                  >
                    <FileSpreadsheet size={15} />
                    {isDe ? 'DATEV ZIP' : 'Download DATEV ZIP'}
                  </button>
                </div>
              </div>

              {cashLoading ? (
                <div style={{ padding: '2rem', textAlign: 'center', color: '#64748b', fontSize: '0.875rem' }}>
                  {isDe ? 'Kassenbuch wird geladen…' : 'Loading cash book entries…'}
                </div>
              ) : cashLedger.rows.length === 0 ? (
                <div style={{ padding: '2.5rem', textAlign: 'center', color: '#64748b', background: '#f8fafc', borderRadius: '0.75rem', border: '1px dashed #cbd5e1' }}>
                  {isDe ? 'Keine Kassenbuch-Einträge für diesen Monat gefunden.' : 'No cash book entries found for this month.'}
                </div>
              ) : (
                <div style={{ overflowX: 'auto', border: '1px solid #e2e8f0', borderRadius: '0.75rem' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.84rem' }}>
                    <thead>
                      <tr style={{ background: '#f8fafc', borderBottom: '1.5px solid #e2e8f0', color: '#475569', textAlign: 'left' }}>
                        <th style={{ padding: '0.75rem 0.85rem' }}>{isDe ? 'Datum / Beleg' : 'Date / Voucher'}</th>
                        <th style={{ padding: '0.75rem 0.85rem' }}>{isDe ? 'Buchungstext' : 'Description'}</th>
                        <th style={{ padding: '0.75rem 0.85rem' }}>SKR03 / BU</th>
                        <th style={{ padding: '0.75rem 0.85rem', textAlign: 'right' }}>{isDe ? 'Einnahme' : 'Receipts'}</th>
                        <th style={{ padding: '0.75rem 0.85rem', textAlign: 'right' }}>{isDe ? 'Ausgabe' : 'Payments'}</th>
                        <th style={{ padding: '0.75rem 0.85rem', textAlign: 'right' }}>{isDe ? 'Bestand' : 'Balance'}</th>
                        <th style={{ padding: '0.75rem 0.85rem' }}>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr style={{ background: '#f1f5f9', borderBottom: '1px solid #e2e8f0', fontWeight: 700 }}>
                        <td style={{ padding: '0.65rem 0.85rem', color: '#475569' }}>01.{String(month).padStart(2, '0')}.{year}</td>
                        <td style={{ padding: '0.65rem 0.85rem', color: '#0f172a' }}>{isDe ? 'Anfangsbestand' : 'Opening balance'}</td>
                        <td style={{ padding: '0.65rem 0.85rem' }}>—</td>
                        <td style={{ padding: '0.65rem 0.85rem', textAlign: 'right' }}>—</td>
                        <td style={{ padding: '0.65rem 0.85rem', textAlign: 'right' }}>—</td>
                        <td style={{ padding: '0.65rem 0.85rem', textAlign: 'right', color: '#0f172a' }}>{formatMoney(cashLedger.opening, isDe)}</td>
                        <td style={{ padding: '0.65rem 0.85rem' }}>—</td>
                      </tr>
                      {cashLedger.rows.map((row) => {
                        const matchedReceipt = row.receipt_document_id
                          ? clientDocs.find((d) => d.id === row.receipt_document_id)
                          : undefined;
                        return (
                          <tr key={row.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                            <td style={{ padding: '0.7rem 0.85rem', whiteSpace: 'nowrap' }}>
                              <div style={{ fontWeight: 700, color: '#0f172a' }}>{row.dateStr}</div>
                              <div style={{ fontSize: '0.74rem', color: '#64748b' }}>{row.voucher}</div>
                            </td>
                            <td style={{ padding: '0.7rem 0.85rem' }}>
                              <div style={{ fontWeight: 700, color: '#0f172a' }}>{row.title}</div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.2rem' }}>
                                {row.category && (
                                  <span style={{ fontSize: '0.75rem', color: '#64748b' }}>{row.category}</span>
                                )}
                                {row.receipt_filename && (
                                  <button
                                    type="button"
                                    onClick={() => matchedReceipt && onPreviewDoc(matchedReceipt)}
                                    disabled={!matchedReceipt}
                                    style={{
                                      background: '#ecfdf5',
                                      color: '#047857',
                                      border: '1px solid #a7f3d0',
                                      borderRadius: '0.35rem',
                                      padding: '0.1rem 0.45rem',
                                      fontSize: '0.72rem',
                                      fontWeight: 700,
                                      cursor: matchedReceipt ? 'pointer' : 'default',
                                    }}
                                  >
                                    📎 {row.receipt_filename}
                                  </button>
                                )}
                              </div>
                            </td>
                            <td style={{ padding: '0.7rem 0.85rem', whiteSpace: 'nowrap' }}>
                              {row.skr03_account ? (
                                <span style={{
                                  background: row.needs_review ? '#fef3c7' : '#eff6ff',
                                  color: row.needs_review ? '#b45309' : '#1d4ed8',
                                  padding: '0.2rem 0.5rem',
                                  borderRadius: '0.375rem',
                                  fontSize: '0.75rem',
                                  fontWeight: 800,
                                }}>
                                  {row.skr03_account}{row.bu_code ? ` • BU ${row.bu_code}` : ''}
                                </span>
                              ) : '—'}
                              {row.needs_review && (
                                <div style={{ fontSize: '0.7rem', color: '#d97706', marginTop: '0.2rem', display: 'flex', alignItems: 'center', gap: '0.2rem' }}>
                                  <AlertTriangle size={11} />
                                  {isDe ? 'Prüfen' : 'Needs Review'}
                                </div>
                              )}
                            </td>
                            <td style={{ padding: '0.7rem 0.85rem', textAlign: 'right', fontWeight: 800, color: '#059669', whiteSpace: 'nowrap' }}>
                              {row.is_income ? `+${formatMoney(row.amount, isDe)}` : ''}
                            </td>
                            <td style={{ padding: '0.7rem 0.85rem', textAlign: 'right', fontWeight: 800, color: '#dc2626', whiteSpace: 'nowrap' }}>
                              {!row.is_income ? `-${formatMoney(row.amount, isDe)}` : ''}
                            </td>
                            <td style={{
                              padding: '0.7rem 0.85rem',
                              textAlign: 'right',
                              fontWeight: 800,
                              color: row.runningBalance < -0.005 ? '#dc2626' : '#0f172a',
                              whiteSpace: 'nowrap',
                            }}>
                              {formatMoney(row.runningBalance, isDe)}
                            </td>
                            <td style={{ padding: '0.7rem 0.85rem' }}>
                              <span style={{
                                background: row.export_status === 'EXPORTED' ? '#dcfce7' : '#f1f5f9',
                                color: row.export_status === 'EXPORTED' ? '#15803d' : '#475569',
                                padding: '0.2rem 0.5rem',
                                borderRadius: '9999px',
                                fontSize: '0.72rem',
                                fontWeight: 800,
                              }}>
                                {row.export_status || 'OPEN'}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* BANK SUB-TAB */}
          {finSubTab === 'BANK' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
                <div style={{ fontSize: '0.9rem', fontWeight: 800, color: '#0f172a' }}>
                  {isDe ? `Bankauszüge & Belege (${bankStatements.length + bankDocs.length})` : `Bank Statements & Documents (${bankStatements.length + bankDocs.length})`}
                </div>
                <button
                  type="button"
                  onClick={handleDownloadBankCsv}
                  disabled={bankStatements.length === 0 && bankDocs.length === 0}
                  style={{
                    background: bankStatements.length === 0 && bankDocs.length === 0 ? '#e2e8f0' : '#059669',
                    color: bankStatements.length === 0 && bankDocs.length === 0 ? '#94a3b8' : '#ffffff',
                    border: 'none',
                    padding: '0.5rem 0.9rem',
                    borderRadius: '0.5rem',
                    fontSize: '0.8125rem',
                    fontWeight: 700,
                    cursor: bankStatements.length === 0 && bankDocs.length === 0 ? 'not-allowed' : 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.4rem',
                  }}
                >
                  <Download size={15} />
                  {isDe ? 'Bank CSV exportieren' : 'Download Bank CSV'}
                </button>
              </div>

              {bankLoading ? (
                <div style={{ padding: '2rem', textAlign: 'center', color: '#64748b' }}>
                  {isDe ? 'Bankdaten werden geladen…' : 'Loading bank data…'}
                </div>
              ) : bankStatements.length === 0 && bankDocs.length === 0 ? (
                <div style={{ padding: '2.5rem', textAlign: 'center', color: '#64748b', background: '#f8fafc', borderRadius: '0.75rem', border: '1px dashed #cbd5e1' }}>
                  {isDe ? 'Keine Bankauszüge oder Bankbelege vorhanden.' : 'No bank statements or bank documents found.'}
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                  {bankDocs.map((doc) => (
                    <div key={doc.id} style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '0.85rem 1rem',
                      borderRadius: '0.75rem',
                      border: '1px solid #e2e8f0',
                      background: '#f8fafc',
                      gap: '0.75rem',
                      flexWrap: 'wrap',
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                        <Landmark size={18} color="#2563eb" />
                        <div>
                          <div style={{ fontWeight: 700, fontSize: '0.875rem', color: '#0f172a' }}>{doc.original_filename}</div>
                          <div style={{ fontSize: '0.75rem', color: '#64748b' }}>
                            {doc.category} • {new Date(doc.uploaded_at).toLocaleDateString()} • {doc.status}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onPreviewDoc(doc)}
                        style={{
                          background: '#eff6ff',
                          color: '#2563eb',
                          border: '1px solid #bfdbfe',
                          padding: '0.4rem 0.75rem',
                          borderRadius: '0.5rem',
                          fontSize: '0.8rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.35rem',
                        }}
                      >
                        <Eye size={14} />
                        {isDe ? 'Vorschau' : 'View'}
                      </button>
                    </div>
                  ))}
                  {bankStatements.map((st) => (
                    <div key={st.id} style={{
                      padding: '0.9rem 1rem',
                      borderRadius: '0.75rem',
                      border: '1px solid #e2e8f0',
                      background: '#ffffff',
                    }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div style={{ fontWeight: 800, color: '#0f172a', fontSize: '0.9rem' }}>
                          {st.bank_name || 'Bank Statement'} {st.iban ? `• ${st.iban}` : ''}
                        </div>
                        <div style={{ fontWeight: 800, color: '#2563eb', fontSize: '0.9rem' }}>
                          {st.closing_balance !== undefined ? formatMoney(st.closing_balance, isDe) : ''}
                        </div>
                      </div>
                      <div style={{ fontSize: '0.775rem', color: '#64748b', marginTop: '0.2rem' }}>
                        {st.filename || st.id} • {st.transactions?.length ?? 0} {isDe ? 'Buchungen' : 'transactions'}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* OTHER DATA SUB-TAB (Reuses full filterable Client Documents Table + CSV export) */}
          {finSubTab === 'OTHER' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  disabled={clientDocs.length === 0}
                  onClick={() =>
                    triggerCsvDownload(
                      `Documents_${client.client_number || client.name}.csv`,
                      ['Filename', 'Category', 'SubTypes', 'Uploaded At', 'Status', 'Path'],
                      clientDocs.map((d) => [
                        d.original_filename,
                        d.category,
                        (d.sub_types || []).join(', '),
                        d.uploaded_at,
                        d.status,
                        d.relative_path || d.file_path,
                      ])
                    )
                  }
                  style={{
                    background: clientDocs.length === 0 ? '#e2e8f0' : '#059669',
                    color: clientDocs.length === 0 ? '#94a3b8' : '#ffffff',
                    border: 'none',
                    padding: '0.5rem 0.9rem',
                    borderRadius: '0.5rem',
                    fontSize: '0.8125rem',
                    fontWeight: 700,
                    cursor: clientDocs.length === 0 ? 'not-allowed' : 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.4rem',
                  }}
                >
                  <Download size={15} />
                  {isDe ? 'Dokumentenliste CSV' : 'Export Documents CSV'}
                </button>
              </div>
              {renderAllDocsSection()}
            </div>
          )}
        </div>
      )}

      {/* SECTION 2: PAYROLL */}
      {mainSection === 'PAYROLL' && (
        <div style={{
          background: '#ffffff',
          borderRadius: '1rem',
          border: '1px solid #e2e8f0',
          padding: '1.25rem 1.5rem',
          boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
          display: 'flex',
          flexDirection: 'column',
          gap: '1rem',
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 800, color: '#0f172a' }}>
                {isDe ? 'Lohnbuchhaltung & Mitarbeiter' : 'Payroll Overview & Employees'}
              </h3>
              <div style={{ fontSize: '0.8rem', color: '#64748b' }}>
                {isDe ? 'Mitarbeiterstamm, Sofortmeldungen & Lohnbelege' : 'Employee master data, Sofortmeldung & payroll documents'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                const emps = Array.isArray(payrollData?.employees) ? payrollData.employees : [];
                triggerCsvDownload(
                  `Payroll_${client.client_number || client.name}_${year}_${month}.csv`,
                  ['Name', 'Email', 'Employment Type', 'Tax ID', 'SV Number', 'Gross Salary', 'Start Date', 'Status'],
                  emps.map((e: any) => [
                    `${e.first_name || ''} ${e.last_name || ''}`.trim() || e.name || '',
                    e.email || '',
                    e.employment_type || '',
                    e.tax_id || '',
                    e.sv_number || '',
                    e.gross_salary ?? '',
                    e.start_date || '',
                    e.status || '',
                  ])
                );
              }}
              style={{
                background: '#059669',
                color: '#ffffff',
                border: 'none',
                padding: '0.5rem 0.9rem',
                borderRadius: '0.5rem',
                fontSize: '0.8125rem',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.4rem',
              }}
            >
              <Download size={15} />
              {isDe ? 'Lohn CSV exportieren' : 'Download Payroll CSV'}
            </button>
          </div>

          {payrollLoading ? (
            <div style={{ padding: '2rem', textAlign: 'center', color: '#64748b' }}>
              {isDe ? 'Lohndaten werden geladen…' : 'Loading payroll data…'}
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
                <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '0.625rem', padding: '0.6rem 1rem', minWidth: '130px' }}>
                  <div style={{ fontSize: '0.7rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>{isDe ? 'Mitarbeiter' : 'Employees'}</div>
                  <div style={{ fontSize: '1.1rem', fontWeight: 800, color: '#0f172a' }}>{payrollData?.employees?.length ?? 0}</div>
                </div>
                <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '0.625rem', padding: '0.6rem 1rem', minWidth: '130px' }}>
                  <div style={{ fontSize: '0.7rem', fontWeight: 700, color: '#1d4ed8', textTransform: 'uppercase' }}>{isDe ? 'Stundenzettel' : 'Timesheets'}</div>
                  <div style={{ fontSize: '1.1rem', fontWeight: 800, color: '#1e40af' }}>{timesheets.length}</div>
                </div>
                <div style={{ background: '#ecfdf5', border: '1px solid #a7f3d0', borderRadius: '0.625rem', padding: '0.6rem 1rem', minWidth: '130px' }}>
                  <div style={{ fontSize: '0.7rem', fontWeight: 700, color: '#047857', textTransform: 'uppercase' }}>{isDe ? 'Lohnbelege' : 'Payroll Docs'}</div>
                  <div style={{ fontSize: '1.1rem', fontWeight: 800, color: '#059669' }}>{payrollDocs.length}</div>
                </div>
              </div>

              {Array.isArray(payrollData?.employees) && payrollData.employees.length > 0 ? (
                <div style={{ overflowX: 'auto', border: '1px solid #e2e8f0', borderRadius: '0.75rem' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.84rem' }}>
                    <thead>
                      <tr style={{ background: '#f8fafc', borderBottom: '1.5px solid #e2e8f0', color: '#475569', textAlign: 'left' }}>
                        <th style={{ padding: '0.7rem 0.85rem' }}>{isDe ? 'Name' : 'Employee'}</th>
                        <th style={{ padding: '0.7rem 0.85rem' }}>{isDe ? 'Beschäftigung' : 'Type'}</th>
                        <th style={{ padding: '0.7rem 0.85rem' }}>{isDe ? 'Steuer-ID / SV' : 'Tax / SV ID'}</th>
                        <th style={{ padding: '0.7rem 0.85rem', textAlign: 'right' }}>{isDe ? 'Brutto' : 'Gross'}</th>
                        <th style={{ padding: '0.7rem 0.85rem' }}>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {payrollData.employees.map((emp: any) => (
                        <tr key={emp.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                          <td style={{ padding: '0.7rem 0.85rem', fontWeight: 700, color: '#0f172a' }}>
                            {`${emp.first_name || ''} ${emp.last_name || ''}`.trim() || emp.name || 'Employee'}
                            {emp.email && <div style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: 500 }}>{emp.email}</div>}
                          </td>
                          <td style={{ padding: '0.7rem 0.85rem', color: '#475569' }}>{emp.employment_type || '—'}</td>
                          <td style={{ padding: '0.7rem 0.85rem', fontSize: '0.78rem', color: '#475569' }}>
                            {emp.tax_id || '—'} / {emp.sv_number || '—'}
                          </td>
                          <td style={{ padding: '0.7rem 0.85rem', textAlign: 'right', fontWeight: 700, color: '#0f172a' }}>
                            {emp.gross_salary ? formatMoney(Number(emp.gross_salary), isDe) : '—'}
                          </td>
                          <td style={{ padding: '0.7rem 0.85rem' }}>
                            <span style={{
                              background: emp.sofortmeldung_required ? '#fef3c7' : '#dcfce7',
                              color: emp.sofortmeldung_required ? '#b45309' : '#15803d',
                              padding: '0.2rem 0.5rem',
                              borderRadius: '9999px',
                              fontSize: '0.72rem',
                              fontWeight: 800,
                            }}>
                              {emp.status || (emp.sofortmeldung_required ? 'Sofortmeldung' : 'Active')}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div style={{ padding: '2rem', textAlign: 'center', color: '#64748b', background: '#f8fafc', borderRadius: '0.75rem', border: '1px dashed #cbd5e1' }}>
                  {isDe ? 'Keine Mitarbeiter eingetragen.' : 'No payroll employees recorded yet.'}
                </div>
              )}

              {payrollDocs.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  <div style={{ fontSize: '0.85rem', fontWeight: 800, color: '#0f172a' }}>
                    {isDe ? 'Hochgeladene Lohn-Dokumente' : 'Uploaded Payroll Documents'}
                  </div>
                  {payrollDocs.map((doc) => (
                    <div key={doc.id} style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '0.7rem 0.9rem',
                      borderRadius: '0.625rem',
                      border: '1px solid #e2e8f0',
                      background: '#f8fafc',
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                        <FileText size={16} color="#059669" />
                        <span style={{ fontWeight: 700, fontSize: '0.84rem', color: '#0f172a' }}>{doc.original_filename}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onPreviewDoc(doc)}
                        style={{
                          background: '#eff6ff',
                          color: '#2563eb',
                          border: '1px solid #bfdbfe',
                          padding: '0.35rem 0.7rem',
                          borderRadius: '0.45rem',
                          fontSize: '0.78rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.3rem',
                        }}
                      >
                        <Eye size={13} />
                        {isDe ? 'Vorschau' : 'View'}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* SECTION 3: MASTER RECORDS */}
      {mainSection === 'MASTER_RECORDS' && (
        <div style={{
          background: '#ffffff',
          borderRadius: '1rem',
          border: '1px solid #e2e8f0',
          padding: '1.25rem 1.5rem',
          boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
          display: 'flex',
          flexDirection: 'column',
          gap: '1rem',
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 800, color: '#0f172a' }}>
                {isDe ? 'Unternehmensstammdaten' : 'Company Master Records'}
              </h3>
              {masterData?.progress !== undefined && (
                <span style={{
                  background: masterData.progress >= 100 ? '#dcfce7' : '#fef3c7',
                  color: masterData.progress >= 100 ? '#15803d' : '#b45309',
                  padding: '0.2rem 0.65rem',
                  borderRadius: '9999px',
                  fontSize: '0.75rem',
                  fontWeight: 800,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.3rem',
                }}>
                  {masterData.progress >= 100 ? <CheckCircle2 size={13} /> : <Clock size={13} />}
                  {masterData.progress}% {isDe ? 'Vollständig' : 'Complete'}
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                const d = masterData?.data || masterData || {};
                const entries = Object.entries(d).filter(([, v]) => typeof v !== 'object' && v !== null && v !== '');
                triggerCsvDownload(
                  `MasterRecords_${client.client_number || client.name}.csv`,
                  ['Field', 'Value'],
                  entries.map(([k, v]) => [k, String(v)])
                );
              }}
              style={{
                background: '#059669',
                color: '#ffffff',
                border: 'none',
                padding: '0.5rem 0.9rem',
                borderRadius: '0.5rem',
                fontSize: '0.8125rem',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.4rem',
              }}
            >
              <Download size={15} />
              {isDe ? 'Stammdaten CSV' : 'Download Master CSV'}
            </button>
          </div>

          {masterLoading ? (
            <div style={{ padding: '2rem', textAlign: 'center', color: '#64748b' }}>
              {isDe ? 'Stammdaten werden geladen…' : 'Loading master records…'}
            </div>
          ) : (
            <>
              {(() => {
                const d = masterData?.data || masterData || {};
                const fields = [
                  { label: isDe ? 'Firmenname' : 'Company Name', val: d.company_name || client.name },
                  { label: isDe ? 'Rechtsform' : 'Legal Form', val: d.legal_form },
                  { label: isDe ? 'Adresse' : 'Address', val: [d.street, d.zip_code, d.city].filter(Boolean).join(', ') },
                  { label: isDe ? 'Steuernummer' : 'Tax Number', val: d.tax_number || d.steuernummer },
                  { label: 'USt-IdNr.', val: d.vat_id || d.ust_id },
                  { label: 'Handelsregister', val: d.commercial_register || d.hrb_number },
                  { label: 'IBAN / Bank', val: [d.iban, d.bank_name].filter(Boolean).join(' • ') },
                  { label: isDe ? 'Kontakt' : 'Contact', val: [d.email || client.email, d.phone].filter(Boolean).join(' • ') },
                ];
                return (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '0.75rem' }}>
                    {fields.map((f) => (
                      <div key={f.label} style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '0.625rem', padding: '0.75rem 0.9rem' }}>
                        <div style={{ fontSize: '0.7rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>{f.label}</div>
                        <div style={{ fontSize: '0.875rem', fontWeight: 700, color: '#0f172a', marginTop: '0.2rem' }}>{f.val || '—'}</div>
                      </div>
                    ))}
                  </div>
                );
              })()}

              {masterDocs.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginTop: '0.5rem' }}>
                  <div style={{ fontSize: '0.85rem', fontWeight: 800, color: '#0f172a' }}>
                    {isDe ? 'Stammdaten-Dokumente' : 'Master Record Documents'}
                  </div>
                  {masterDocs.map((doc) => (
                    <div key={doc.id} style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '0.7rem 0.9rem',
                      borderRadius: '0.625rem',
                      border: '1px solid #e2e8f0',
                      background: '#f8fafc',
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                        <Receipt size={16} color="#7c3aed" />
                        <span style={{ fontWeight: 700, fontSize: '0.84rem', color: '#0f172a' }}>{doc.original_filename}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onPreviewDoc(doc)}
                        style={{
                          background: '#eff6ff',
                          color: '#2563eb',
                          border: '1px solid #bfdbfe',
                          padding: '0.35rem 0.7rem',
                          borderRadius: '0.45rem',
                          fontSize: '0.78rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.3rem',
                        }}
                      >
                        <Eye size={13} />
                        {isDe ? 'Vorschau' : 'View'}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* SECTION 4: CORRESPONDENCE */}
      {mainSection === 'CORRESPONDENCE' && (
        <div style={{
          background: '#ffffff',
          borderRadius: '1rem',
          border: '1px solid #e2e8f0',
          padding: '1.25rem 1.5rem',
          boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
        }}>
          <CorrespondenceWorkspace
            apiBase={apiBase}
            lang={lang}
            clientId={client.id}
            clientName={client.client_number || client.name}
            token={token}
            mode="ADMIN"
            onError={onError}
            onSuccess={onSuccess}
          />
        </div>
      )}
    </div>
  );
};
