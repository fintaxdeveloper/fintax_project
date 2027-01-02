import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import { useSnackbar } from '../context/SnackbarContext';
import type { Language } from '../translations';
import type { ClientTabType } from '../components/Sidebar';
import { FileExplorer } from '../components/FileExplorer';
import { CorrespondenceWorkspace } from '../components/CorrespondenceWorkspace';
import { AiProcessingOverlay } from '../components/AiProcessingOverlay';
import { ReviewGateModal } from '../components/ReviewGateModal';
import { ClientCompanyDetailsPanel } from '../components/ClientCompanyDetailsPanel';
import {
  Users,
  FolderTree,
  UploadCloud,
  CheckCircle2,
  Clock,
  AlertCircle,
  FileText,
  Search,
  Calendar,
  Sparkles,
  ShieldCheck,
  BarChart3,
  ArrowUp,
  Building2,
  Pencil,
  Trash2,
  Eye,
  X,
  Check,
  Upload,
  FileImage,
  FileSpreadsheet,
  Mail,
  ChevronRight,
} from 'lucide-react';
import { openAuthenticatedFileInNewTab, downloadAuthenticatedFile } from '../utils/authFile';

const API_BASE =
  typeof window !== 'undefined' &&
    window.location.hostname !== 'localhost' &&
    window.location.hostname !== '127.0.0.1'
    ? '/api'
    : 'http://127.0.0.1:5000/api';

interface DocumentRecord {
  id: string;
  client_id?: string;
  original_filename: string;
  stored_filename: string;
  file_path: string;
  mime_type: string;
  size_bytes: number;
  uploaded_at: string;
  status: string;
  category?: string;
  sub_types?: string[];
  paymentChannel?: 'statement' | 'bank' | 'kasse' | 'unknown' | string;
  uploadSlot?: string;
  staff_notes?: string;
  expiry_date?: string;
  expiry_info?: {
    has_expiry: boolean;
    expiry_date?: string;
    formatted_date?: string;
    issue_date?: string;
    total_validity_days?: number;
    percentage_remaining?: number;
    is_expired?: boolean;
    days_until_expiry?: number;
    status?: 'VALID' | 'EXPIRING_SOON' | 'EXPIRED' | 'NO_EXPIRY';
    doc_title?: string;
    warning_message?: string;
  };
  extracted_data?: {
    supplier_name: string;
    invoice_number: string;
    invoice_date: string;
    total_amount: number;
    skr03_account_code?: string;
    payment_method?: string;
    bookings?: any[];
    skr03_csv_file?: string;
    monthly_csv_file?: string;
    target_year?: string;
    target_month?: string;
    target_folder?: string;
    review_blocked?: boolean;
    review_open_issues?: number;
    real_booking_count?: number;
    matched_booking_count?: number;
  };
  relative_path?: string;
}

interface PayrollSubmission {
  id: string;
  client_id: string;
  employee_name: string;
  submission_type: 'NEW_HIRE' | 'HOURS_OVERTIME' | 'SICK_NOTE' | 'BONUS';
  period: string;
  data_json: any;
  status: 'SUBMITTED' | 'VERIFIED' | 'PROCESSED';
  created_at: string;
}

interface PayslipRecord {
  id: string;
  client_id: string;
  employee_name: string;
  period: string;
  gross_salary: number;
  net_salary: number;
  tax_deduction: number;
  social_security: number;
  created_at: string;
}

interface ClientPortalProps {
  lang: Language;
  documents: DocumentRecord[];
  onUpload: (file: File, folder?: string) => Promise<void>;
  uploading: boolean;
  externalTab?: ClientTabType | 'DOCS';
  onTabChange?: (tab: ClientTabType) => void;
  onLanguageChange?: (l: Language) => void;
}

type ModalCategory = 'FORMATION' | 'PAYROLL' | 'ACCOUNTING' | 'CORRESPONDENCE' | null;

export const ClientPortal: React.FC<ClientPortalProps> = ({
  lang,
  documents,
  onUpload: _onUpload,
  uploading: _uploading,
  externalTab = 'OVERVIEW',
  onTabChange,
  onLanguageChange: _onLanguageChange,
}) => {
  const { user } = useAuth();
  const { success, error } = useSnackbar();

  // Active Submission Modal
  const [activeModal, setActiveModal] = useState<ModalCategory>(null);

  // Modal Form State (Step 2: Month and Year have no default)
  const isDe = lang === 'de';
  const [selectedMonth, setSelectedMonth] = useState('');
  const [selectedYear, setSelectedYear] = useState('');
  const [selectedTypes, setSelectedTypes] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [modalFiles, setModalFiles] = useState<File[]>([]);
  type UploadSlotKey = 'Kontoauszug' | 'Bankbelege' | 'Kassebelege' | 'Sonstiges';
  const [slotFiles, setSlotFiles] = useState<Record<UploadSlotKey, File[]>>({
    Kontoauszug: [],
    Bankbelege: [],
    Kassebelege: [],
    Sonstiges: [],
  });
  const [dragOverSlot, setDragOverSlot] = useState<UploadSlotKey | null>(null);
  const [uploadWarningState, setUploadWarningState] = useState<{
    warnings: string[];
    filename: string;
  } | null>(null);
  // Files already saved in this modal session (never upload twice) + the file waiting for "Save anyway"
  const uploadedFilesRef = useRef<Set<File>>(new Set());
  const pendingConfirmFileRef = useRef<File | null>(null);
  const slotInputRefs = {
    Kontoauszug: useRef<HTMLInputElement>(null),
    Bankbelege: useRef<HTMLInputElement>(null),
    Kassebelege: useRef<HTMLInputElement>(null),
    Sonstiges: useRef<HTMLInputElement>(null),
  };
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [reviewGateOpen, setReviewGateOpen] = useState(false);
  const [currentReviewReport, setCurrentReviewReport] = useState<any>(null);
  const [reviewDocId, setReviewDocId] = useState<string | undefined>(undefined);

  const openReviewForDoc = async (docId?: string) => {
    try {
      const url = docId
        ? `${API_BASE}/documents/${docId}/review-report`
        : `${API_BASE}/review-report?client_id=${encodeURIComponent(user?.id || 'user_client_1')}&year=${selectedYear}&month=${selectedMonth}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(isDe ? 'Prüfbericht konnte nicht geladen werden.' : 'Could not load review report.');
      const data = await res.json();
      setCurrentReviewReport(data.report);
      setReviewDocId(docId);
      setReviewGateOpen(true);
    } catch (e: any) {
      error(e.message);
    }
  };

  const refreshCurrentReview = async () => {
    if (reviewDocId) {
      const res = await fetch(`${API_BASE}/documents/${reviewDocId}/review-report`);
      if (res.ok) {
        const data = await res.json();
        setCurrentReviewReport(data.report);
      }
    } else if (currentReviewReport?.scope) {
      const parts = String(currentReviewReport.scope).split('|');
      const cId = parts[0] || user?.id || 'user_client_1';
      const ym = (parts[1] || '').split('-');
      const y = ym[0] || '2024';
      const m = ym[1] || '8';
      const res = await fetch(`${API_BASE}/review-report?client_id=${encodeURIComponent(cId)}&year=${y}&month=${m}`);
      if (res.ok) {
        const data = await res.json();
        setCurrentReviewReport(data.report);
      }
    }
    window.dispatchEvent(new CustomEvent('fintax_doc_updated'));
  };
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragOver, setIsDragOver] = useState(false);

  const handleQuickDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    openModal('ACCOUNTING');
  };

  // Submissions search & filter
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ATTENTION' | 'APPROVED'>('ALL');

  // Active Internal Tab inside Client Portal ('OVERVIEW' is default dashboard, 'SUBMISSIONS' is dedicated full page for uploaded documents)
  const [activeInternalTab, setActiveInternalTab] = useState<'OVERVIEW' | 'SUBMISSIONS' | 'TASKS' | 'PAYROLL' | 'VAULT' | 'FORMATION' | 'CORRESPONDENCE'>('OVERVIEW');
  const [overviewSubTab, setOverviewSubTab] = useState<'TASKS' | 'PAYROLL' | 'VAULT' | 'FORMATION'>('TASKS');

  // Formation Documents state & Actions
  const [editingDoc, setEditingDoc] = useState<DocumentRecord | null>(null);
  const [editFilename, setEditFilename] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editSubTypes, setEditSubTypes] = useState<string[]>([]);
  const [editFile, setEditFile] = useState<File | null>(null);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [deletingDocId, setDeletingDocId] = useState<string | null>(null);
  const [formationSearch, setFormationSearch] = useState('');
  const [formationFilter, setFormationFilter] = useState<'ALL' | 'VALID' | 'EXPIRING' | 'EXPIRED'>('ALL');

  // Strict Client-Isolation: only show documents belonging to the logged-in client account
  const userDocs = React.useMemo(() => {
    if (!user?.id) return [];
    return documents.filter((doc) => {
      if (doc.client_id) {
        return doc.client_id === user.id;
      }
      return user.id === 'user_client_1';
    });
  }, [documents, user?.id]);

  const allFormationDocs = userDocs.filter((doc) => {
    const isFormation =
      doc.category === '00_Stammdaten' ||
      (doc.category as any) === 'FORMATION' ||
      (doc.sub_types && doc.sub_types.length > 0 && doc.category === '00_Stammdaten') ||
      (doc.original_filename || '').toLowerCase().includes('gründung') ||
      (doc.original_filename || '').toLowerCase().includes('formation') ||
      (doc.original_filename || '').toLowerCase().includes('gewerbe') ||
      (doc.original_filename || '').toLowerCase().includes('handelsregister') ||
      (doc.original_filename || '').toLowerCase().includes('gesellschafter') ||
      (doc.original_filename || '').toLowerCase().includes('ausweis') ||
      (doc.original_filename || '').toLowerCase().includes('pass') ||
      (doc.staff_notes || '').toLowerCase().includes('gründung') ||
      (doc.staff_notes || '').toLowerCase().includes('formation');

    return isFormation;
  });

  const getDocExpiryInfo = (doc: DocumentRecord) => {
    if (doc.expiry_info && doc.expiry_info.has_expiry) {
      return doc.expiry_info;
    }
    if (doc.expiry_date && /^\d{4}-\d{2}-\d{2}$/.test(doc.expiry_date)) {
      const [ey, em, ed] = doc.expiry_date.split('-').map(Number);
      const formatted_date = `${String(ed).padStart(2, '0')}.${String(em).padStart(2, '0')}.${ey}`;
      const now = new Date();
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const expDate = new Date(ey, em - 1, ed);
      const days = Math.round((expDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
      const is_expired = days < 0;
      return {
        has_expiry: true,
        expiry_date: doc.expiry_date,
        formatted_date,
        is_expired,
        days_until_expiry: days,
        status: (is_expired ? 'EXPIRED' : days <= 90 ? 'EXPIRING_SOON' : 'VALID') as 'EXPIRED' | 'EXPIRING_SOON' | 'VALID',
        warning_message: is_expired
          ? `Dokument ist am ${formatted_date} abgelaufen`
          : `Gültig bis ${formatted_date}`,
      };
    }
    const textToCheck = `${doc.staff_notes || ''} ${doc.original_filename || ''}`;
    const m = textToCheck.match(/(?:g[üu]ltig\s+bis|ablaufdatum|abgelaufen\s+am)[^\d]*([0-3]?[0-9]\.[0-1]?[0-9]\.20\d{2})/i);
    if (m) {
      const formatted_date = m[1];
      const [dd, mm, yyyy] = formatted_date.split('.').map(Number);
      const now = new Date();
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const expDate = new Date(yyyy, mm - 1, dd);
      const days = Math.round((expDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
      const is_expired = days < 0;
      return {
        has_expiry: true,
        expiry_date: `${yyyy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`,
        formatted_date,
        is_expired,
        days_until_expiry: days,
        status: (is_expired ? 'EXPIRED' : days <= 90 ? 'EXPIRING_SOON' : 'VALID') as 'EXPIRED' | 'EXPIRING_SOON' | 'VALID',
        warning_message: is_expired
          ? `Dokument ist am ${formatted_date} abgelaufen`
          : `Gültig bis ${formatted_date}`,
      };
    }
    return null;
  };

  const formationDocs = allFormationDocs.filter((doc) => {
    if (formationSearch.trim()) {
      const q = formationSearch.toLowerCase();
      const n = (doc.original_filename || '').toLowerCase();
      const st = (doc.sub_types || []).join(' ').toLowerCase();
      const nt = (doc.staff_notes || '').toLowerCase();
      if (!n.includes(q) && !st.includes(q) && !nt.includes(q)) return false;
    }
    if (formationFilter === 'VALID') {
      const st = getDocExpiryInfo(doc)?.status;
      return st === 'VALID' || st === 'NO_EXPIRY' || !st;
    }
    if (formationFilter === 'EXPIRING') {
      return getDocExpiryInfo(doc)?.status === 'EXPIRING_SOON';
    }
    if (formationFilter === 'EXPIRED') {
      return getDocExpiryInfo(doc)?.status === 'EXPIRED';
    }
    return true;
  });


  const expiredFormationDocs = allFormationDocs.filter((d) => getDocExpiryInfo(d)?.status === 'EXPIRED');
  const expiringSoonFormationDocs = allFormationDocs.filter((d) => getDocExpiryInfo(d)?.status === 'EXPIRING_SOON');
  const validFormationDocs = allFormationDocs.filter((d) => {
    const st = getDocExpiryInfo(d)?.status;
    return st === 'VALID' || st === 'NO_EXPIRY' || !st;
  });

  // Returns ring data for documents that have an expiry date: remaining validity
  // from today until the expiry date, calculated proportionally against the document's total validity span.
  const getExpiryRing = (doc: DocumentRecord) => {
    const info = getDocExpiryInfo(doc);
    if (!info || !info.has_expiry || !info.expiry_date) return null;
    const [y, m, d] = info.expiry_date.split('-').map(Number);
    if (!y || !m || !d) return null;
    const msDay = 1000 * 60 * 60 * 24;
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const exp = new Date(y, m - 1, d);
    const daysLeft = Math.round((exp.getTime() - today.getTime()) / msDay);
    if (daysLeft < 0) {
      // Expired: no days left → empty ring (red track)
      const daysPast = Math.abs(daysLeft);
      return {
        percent: 0,
        color: '#ef4444',
        track: '#fee2e2',
        daysLeft,
        label: isDe ? `Abgelaufen (${daysPast} T.)` : `Expired ${daysPast}d ago`,
      };
    }

    // Dynamic lifespan / total validity calculation
    let totalDays = info.total_validity_days || 0;
    if (!totalDays && info.issue_date) {
      const [iy, im, id] = info.issue_date.split('-').map(Number);
      if (iy && im && id) {
        const issueDate = new Date(iy, im - 1, id);
        totalDays = Math.max(30, Math.round((exp.getTime() - issueDate.getTime()) / msDay));
      }
    }
    if (!totalDays) {
      if (daysLeft > 1825) totalDays = 3650; // 10 years (e.g. Passport)
      else if (daysLeft > 1095) totalDays = 1825; // 5 years (e.g. National ID)
      else if (daysLeft > 548) totalDays = 1095; // 3 years (e.g. 3-Year Visa, covers 713 days)
      else if (daysLeft > 365) totalDays = 730; // 2 years
      else totalDays = 365; // 1 year
    }

    // Calculate percentage remaining from days left
    const rawPercent = (daysLeft / totalDays) * 100;
    const percent = Math.max(daysLeft > 0 ? 5 : 0, Math.min(98, Math.round(rawPercent)));

    const color = daysLeft <= 30 ? '#ef4444' : daysLeft <= 90 ? '#f59e0b' : '#10b981';
    const track = daysLeft <= 30 ? '#fee2e2' : daysLeft <= 90 ? '#fef3c7' : '#e2e8f0';

    return {
      percent,
      color,
      track,
      daysLeft,
      totalDays,
      label: isDe ? `${daysLeft} Tage übrig (${percent}%)` : `${daysLeft} days left (${percent}%)`,
    };
  };

  const handleOpenEdit = (doc: DocumentRecord) => {
    setEditingDoc(doc);
    setEditFilename(doc.original_filename || '');
    setEditNotes(doc.staff_notes || '');
    setEditSubTypes(doc.sub_types || []);
    setEditFile(null);
  };

  const handleSaveEdit = async () => {
    if (!editingDoc) return;
    setIsSavingEdit(true);
    try {
      let res: Response;
      if (editFile) {
        const formData = new FormData();
        formData.append('document', editFile);
        formData.append('original_filename', editFilename.trim() || editFile.name);
        formData.append('notes', editNotes.trim());
        formData.append('sub_types', JSON.stringify(editSubTypes));
        formData.append('category', '00_Stammdaten');

        res = await fetch(`${API_BASE}/documents/${editingDoc.id}`, {
          method: 'PATCH',
          body: formData,
        });
      } else {
        res = await fetch(`${API_BASE}/documents/${editingDoc.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            original_filename: editFilename.trim() || editingDoc.original_filename,
            notes: editNotes.trim(),
            sub_types: editSubTypes,
          }),
        });
      }

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Failed to update document');
      }

      const editData = await res.json();
      if (editData?.document?.expiry_info?.has_expiry) {
        const exp = editData.document.expiry_info;
        if (exp.is_expired) {
          error(
            isDe
              ? `Dokument aktualisiert! ⚠️ Achtung: Dieses Dokument ist am ${exp.formatted_date} abgelaufen.`
              : `Document updated! ⚠️ Warning: This document expired on ${exp.formatted_date}.`,
            isDe ? 'Ablaufdatum überschritten' : 'Document Expired'
          );
        } else {
          success(
            isDe
              ? `Dokument aktualisiert! AI-Erkennung: Gültig bis ${exp.formatted_date}.`
              : `Document updated! AI verified: Valid until ${exp.formatted_date}.`,
            isDe ? 'Gültigkeitsdatum' : 'Expiry Date'
          );
        }
      } else {
        success(
          isDe
            ? (editFile ? 'Dokumentendatei und Angaben erfolgreich aktualisiert.' : 'Gründungsunterlage erfolgreich aktualisiert.')
            : (editFile ? 'Document file and details updated successfully in database.' : 'Formation document updated successfully in database.'),
          isDe ? 'Gespeichert' : 'Updated'
        );
      }
      setEditingDoc(null);
      setEditFile(null);
      window.dispatchEvent(new CustomEvent('fintax_doc_updated'));
    } catch (err: any) {
      error(err.message || 'Error updating document');
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleDeleteDocument = async (id: string, name: string) => {
    const confirmMsg = isDe
      ? `Möchten Sie das Dokument "${name}" wirklich aus der Datenbank und dem Archiv löschen?`
      : `Are you sure you want to delete "${name}" from the database and storage?`;
    if (!window.confirm(confirmMsg)) return;

    setDeletingDocId(id);
    try {
      const res = await fetch(`${API_BASE}/documents/${id}?force=true`, {
        method: 'DELETE',
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Failed to delete document');
      }

      success(
        isDe ? `Dokument "${name}" erfolgreich gelöscht.` : `Document "${name}" deleted successfully.`,
        isDe ? 'Gelöscht' : 'Deleted'
      );
      window.dispatchEvent(new CustomEvent('fintax_doc_updated'));
    } catch (err: any) {
      error(err.message || 'Error deleting document');
    } finally {
      setDeletingDocId(null);
    }
  };

  // Payroll Data
  const [submissions, setSubmissions] = useState<PayrollSubmission[]>([]);
  const [payslips, setPayslips] = useState<PayslipRecord[]>([]);

  // Advisor Tasks checklist state
  const [tasks, setTasks] = useState([
    { id: 1, title: isDe ? 'Oktober Kontoauszüge hochladen' : 'Upload all October bank statements', due: '10.11.2026', done: false, category: '01_FiBu' },
    { id: 2, title: isDe ? 'Stundennachweise & Überstunden bestätigen' : 'Confirm payroll & overtime hours for October', due: '25.10.2026', done: true, category: '02_LoBu' },
    { id: 3, title: isDe ? 'Fehlende Bewirtungsbelege nachreichen' : 'Add missing hospitality receipts', due: '15.11.2026', done: false, category: '01_FiBu' },
    { id: 4, title: isDe ? 'Gewerbeanmeldung / HR-Auszug vervollständigen' : 'Submit business registration & HR extract', due: '30.11.2026', done: false, category: '00_Stammdaten' },
  ]);

  const toggleTask = (id: number) => {
    setTasks((prev) =>
      prev.map((t) => (t.id === id ? { ...t, done: !t.done } : t))
    );
  };

  const monthsEn = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];
  const monthsDe = [
    'Januar', 'Februar', 'März', 'April', 'Mai', 'Juni',
    'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'
  ];
  const displayMonths = isDe ? monthsDe : monthsEn;
  const years = ['2026', '2025', '2024'];

  // Modal configurations
  const modalConfigs = {
    FORMATION: {
      title: isDe ? 'Gründungsunterlagen einreichen' : 'Submit Company Formation Documents',
      hasMonthYear: false,
      folderCategory: '00_Stammdaten',
      notePlaceholder: isDe ? 'z.B. Beglaubigter Handelsregisterauszug vom Notar beigefügt...' : 'e.g. Certified commercial register extract from notary attached...',
      col1: isDe ? [
        'Personalausweis / Reisepass',
        'Handelsregisterauszug',
        'Steuernummer',
        'Sozialversicherungsnachweise',
      ] : [
        'Personal ID / Passport',
        'Business Registration',
        'Commercial Register Extract',
        'Articles of Association',
      ],
      col2: isDe ? [
        'Gewerbeanmeldung',
        'Gesellschaftsvertrag',
        'Bankverbindung (IBAN)',
        'Sonstiges',
      ] : [
        'Tax Number',
        'Bank Details (IBAN)',
        'Social Security Registration Documents',
        'Other',
      ],
    },
    PAYROLL: {
      title: isDe ? 'Lohnunterlagen einreichen' : 'Submit Payroll Documents',
      hasMonthYear: true,
      folderCategory: '02_LoBu',
      notePlaceholder: isDe ? 'z.B. Urlaubsantrag liegt bei, bitte 12 Überstunden berücksichtigen...' : 'e.g. Leave request attached, please include 12 overtime hours...',
      col1: isDe ? [
        'Lohnunterlagen',
        'Stundennachweise',
        'Austritte',
        'Sonstiges',
      ] : [
        'Payroll Documents',
        'Timesheets',
        'New Employees',
        'Employee Resignations / Terminations',
      ],
      col2: isDe ? [
        'Krankmeldungen',
        'Neueinstellungen',
        'Urlaub / Freistellung',
      ] : [
        'Sick Leave Certificates',
        'Leave / Time Off',
        'Other',
      ],
    },
    ACCOUNTING: {
      title: isDe ? 'Finanzbuchhaltung einreichen' : 'Submit Financial Accounting Documents',
      hasMonthYear: true,
      folderCategory: '01_FiBu',
      notePlaceholder: isDe ? 'z.B. Kontoauszug, Bankbelege oder Kassebelege für den Monat...' : 'e.g. Bank statement, Bankbelege or Kassebelege for the month...',
      col1: [
        'Kontoauszug',
        'Bankbelege',
        'Kassebelege',
        'Sonstiges',
      ],
      col2: [],
    },
    CORRESPONDENCE: {
      title: isDe ? 'Schriftverkehr einreichen' : 'Submit Correspondence Documents',
      hasMonthYear: true,
      folderCategory: '00_Schriftverkehr',
      notePlaceholder: isDe ? 'z.B. Neuer Steuerbescheid vom Finanzamt mit Frist bis zum 25. des Monats...' : 'e.g. Tax assessment letter from the tax office with deadline...',
      col1: isDe ? [
        'Behördenschreiben',
        'Sonstige Unterlagen',
      ] : [
        'Official Letters from Authorities',
        'Contracts',
      ],
      col2: isDe ? [
        'Verträge',
      ] : [
        'Other Documents',
      ],
    },
  };

  const openModal = (cat: ModalCategory) => {
    setActiveModal(cat);
    setSelectedMonth('');
    setSelectedYear('');
    setSelectedTypes([]);
    setNote('');
    setModalFiles([]);
    setSlotFiles({
      Kontoauszug: [],
      Bankbelege: [],
      Kassebelege: [],
      Sonstiges: [],
    });
    setUploadWarningState(null);
    uploadedFilesRef.current = new Set();
    pendingConfirmFileRef.current = null;

    if (cat === 'ACCOUNTING') {
      // Whenever user opens/tabs on Financial Accounting: ensure current year folder is created in Google Drive & Vault
      fetch(`${API_BASE}/google-drive/ensure-financial-year`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_id: user?.id || 'user_client_1',
          client_name: user?.name,
          year: new Date().getFullYear(),
        }),
      }).catch((e) => console.warn('Drive ensure-year notice:', e));
    }
  };

  const closeModal = () => {
    setActiveModal(null);
    setSelectedMonth('');
    setSelectedYear('');
    setSelectedTypes([]);
    setNote('');
    setModalFiles([]);
    setSlotFiles({
      Kontoauszug: [],
      Bankbelege: [],
      Kassebelege: [],
      Sonstiges: [],
    });
    setUploadWarningState(null);
    uploadedFilesRef.current = new Set();
    pendingConfirmFileRef.current = null;
  };

  const SLOT_CHANNEL_MAP: Record<UploadSlotKey, 'statement' | 'bank' | 'kasse' | 'unknown'> = {
    Kontoauszug: 'statement',
    Bankbelege: 'bank',
    Kassebelege: 'kasse',
    Sonstiges: 'unknown',
  };

  const handleSlotFileSelect = (slot: UploadSlotKey, e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const filesArray = Array.from(e.target.files);
      setSlotFiles((prev) => ({ ...prev, [slot]: [...prev[slot], ...filesArray] }));
      setUploadWarningState(null);
      e.target.value = '';
    }
  };

  const handleSlotDrop = (slot: UploadSlotKey, e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOverSlot(null);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const filesArray = Array.from(e.dataTransfer.files);
      setSlotFiles((prev) => ({ ...prev, [slot]: [...prev[slot], ...filesArray] }));
      setUploadWarningState(null);
    }
  };

  const removeSlotFile = (slot: UploadSlotKey, index: number) => {
    setSlotFiles((prev) => ({
      ...prev,
      [slot]: prev[slot].filter((_, i) => i !== index),
    }));
    setUploadWarningState(null);
  };

  const toggleType = (t: string) => {
    setSelectedTypes((prev) =>
      prev.includes(t) ? prev.filter((item) => item !== t) : [...prev, t]
    );
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const filesArray = Array.from(e.target.files);
      setModalFiles((prev) => [...prev, ...filesArray]);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const filesArray = Array.from(e.dataTransfer.files);
      setModalFiles((prev) => [...prev, ...filesArray]);
    }
  };

  const removeFile = (index: number) => {
    setModalFiles((prev) => prev.filter((_, i) => i !== index));
  };

  const totalAccountingSlotFiles =
    slotFiles.Kontoauszug.length +
    slotFiles.Bankbelege.length +
    slotFiles.Kassebelege.length +
    slotFiles.Sonstiges.length;

  const handleSubmitModal = async (forceSave = false) => {
    if (!activeModal) return;
    const config = modalConfigs[activeModal];

    if (config.hasMonthYear && (!selectedMonth || !selectedYear)) {
      error(isDe ? 'Bitte wählen Sie Monat und Jahr aus.' : 'Please select both Month and Year.');
      return;
    }

    const uploadQueue: Array<{ file: File; slot?: UploadSlotKey; paymentChannel?: string }> =
      activeModal === 'ACCOUNTING'
        ? (['Kontoauszug', 'Bankbelege', 'Kassebelege', 'Sonstiges'] as UploadSlotKey[]).flatMap((slot) =>
          slotFiles[slot].map((file) => ({
            file,
            slot,
            paymentChannel: SLOT_CHANNEL_MAP[slot],
          }))
        )
        : modalFiles.map((file) => ({ file }));

    if (uploadQueue.length === 0) {
      error(isDe ? 'Bitte wählen Sie mindestens eine Datei aus.' : 'Please select at least one document to submit.');
      return;
    }

    setIsSubmitting(true);
    setUploadWarningState(null);
    try {
      let lastPipelineSummary: any = null;
      let lastExpiryInfo: any = null;
      let lastReviewReport: any = null;
      let lastDocId: string | undefined = undefined;

      for (const item of uploadQueue) {
        const { file, slot, paymentChannel } = item;
        // Already saved earlier in this modal session (e.g. before a warning) -> do not upload again
        if (uploadedFilesRef.current.has(file)) continue;
        // "Save anyway" only skips the check for the ONE file that showed the warning
        const skipConfirmation = forceSave && pendingConfirmFileRef.current === file;
        const formData = new FormData();
        formData.append('document', file);
        formData.append('category', config.folderCategory);
        formData.append('client_id', user?.id || 'user_client_1');
        formData.append('notes', note);
        formData.append('sub_types', JSON.stringify(slot ? [slot] : selectedTypes));
        if (activeModal === 'ACCOUNTING' && slot && paymentChannel) {
          formData.append('paymentChannel', paymentChannel);
          formData.append('uploadSlot', slot);
        }
        if (config.hasMonthYear) {
          formData.append('month', selectedMonth);
          formData.append('year', selectedYear);
        }
        formData.append('require_confirmation', skipConfirmation ? 'false' : 'true');

        const res = await fetch(`${API_BASE}/documents/upload`, {
          method: 'POST',
          body: formData,
        });

        if (!res.ok) {
          const errData = await res.json();
          throw new Error(errData.error || 'Upload failed');
        }

        const resData = await res.json();
        if (resData?.requires_confirmation && Array.isArray(resData.warnings) && resData.warnings.length > 0) {
          pendingConfirmFileRef.current = file;
          setUploadWarningState({
            warnings: resData.warnings,
            filename: resData.filename || file.name,
          });
          setIsSubmitting(false);
          return;
        }
        uploadedFilesRef.current.add(file);
        if (pendingConfirmFileRef.current === file) pendingConfirmFileRef.current = null;
        if (resData?.pipeline_summary) {
          lastPipelineSummary = resData.pipeline_summary;
        }
        if (resData?.expiry_info) {
          lastExpiryInfo = resData.expiry_info;
        }
        if (resData?.review_report) {
          lastReviewReport = resData.review_report;
        }
        if (resData?.document?.id) {
          lastDocId = resData.document.id;
        }
      }

      const wasFormation = activeModal === 'FORMATION';
      const wasAccounting = activeModal === 'ACCOUNTING';

      if (wasFormation && lastExpiryInfo && lastExpiryInfo.has_expiry) {
        if (lastExpiryInfo.is_expired) {
          error(
            isDe
              ? `Dokument erfolgreich gespeichert! ⚠️ Achtung: Dieses Dokument ist am ${lastExpiryInfo.formatted_date} abgelaufen.`
              : `Document stored successfully! ⚠️ Warning: This document expired on ${lastExpiryInfo.formatted_date}.`,
            isDe ? 'Ablaufdatum überschritten' : 'Document Expired'
          );
        } else if (lastExpiryInfo.status === 'EXPIRING_SOON') {
          success(
            isDe
              ? `Dokument erfolgreich gespeichert! ⚠️ Hinweis: Dieses Dokument läuft am ${lastExpiryInfo.formatted_date} ab (in ${lastExpiryInfo.days_until_expiry} Tagen).`
              : `Document stored successfully! ⚠️ Notice: This document will expire on ${lastExpiryInfo.formatted_date} (in ${lastExpiryInfo.days_until_expiry} days).`,
            isDe ? 'Gültigkeitsfrist beachten' : 'Expiring Soon'
          );
        } else {
          success(
            isDe
              ? `Dokument erfolgreich gespeichert! AI-Erkennung: Gültig bis ${lastExpiryInfo.formatted_date}.`
              : `Document stored successfully! AI verified: Valid until ${lastExpiryInfo.formatted_date}.`,
            isDe ? 'Gültigkeitsdatum erfasst' : 'Expiry Date Verified'
          );
        }
      } else if (wasAccounting && lastPipelineSummary?.split_bills && lastPipelineSummary.split_bills.length > 1) {
        const bills = lastPipelineSummary.split_bills;
        const targetMonths = lastPipelineSummary.step6_skr03_and_csv?.target_month || '';
        success(
          isDe
            ? `${bills.length} Belege in verschiedenen Monaten erkannt! Automatisch in ${bills.length} Monatsordner aufgeteilt (${targetMonths}) mit SKR03-Buchungen.`
            : `AI detected ${bills.length} separate bills across different months! Automatically created ${bills.length} month folders (${targetMonths}) with SKR03 bookings & CSVs.`,
          isDe ? 'Mehrfach-Belege aufgeteilt' : 'Multi-Month Bills Auto-Split'
        );
      } else if (wasAccounting && lastPipelineSummary?.step6_skr03_and_csv) {
        const s6 = lastPipelineSummary.step6_skr03_and_csv;
        const s4 = lastPipelineSummary.step4_ollama_extraction;
        success(
          `OCR & AI extracted (${s4?.supplier_name || 'Document'} • ${s4?.invoice_date || ''}) → Saved in 01_Financial Accounting – FiBu / ${s6.target_year} / ${s6.target_month} (+ 00_CSV/${s6.skr03_csv_file})`,
          'SKR03 CSV & Year/Month Routed'
        );
      } else {
        success(
          isDe
            ? `Unterlagen für ${config.title} erfolgreich übermittelt! In der Datenbank gespeichert.`
            : `Documents successfully submitted for ${config.title}! Stored in database.`,
          isDe ? 'Erfolgreich eingereicht' : 'Submission Received'
        );
      }

      closeModal();
      window.dispatchEvent(new CustomEvent('fintax_doc_updated'));
      if (wasFormation) {
        setActiveInternalTab('FORMATION');
      }

      if (lastReviewReport && (lastReviewReport.blocked || (lastReviewReport.issues && lastReviewReport.issues.length > 0))) {
        setCurrentReviewReport(lastReviewReport);
        setReviewDocId(lastDocId);
        setReviewGateOpen(true);
        if (lastReviewReport.blocked) {
          error(
            isDe
              ? `Achtung: ${lastReviewReport.open_critical} Position(en) erfordern Ihre Bestätigung vor dem DATEV-Export!`
              : `Notice: ${lastReviewReport.open_critical} item(s) require your confirmation before DATEV export!`,
            isDe ? 'DATEV-Prüfbericht' : 'Review Gate'
          );
        }
      }
    } catch (err: any) {
      error(isDe ? `Fehler beim Einreichen: ${err.message}` : `Error submitting documents: ${err.message}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  const fetchPayrollData = async () => {
    try {
      const clientIdParam = user?.id || 'user_client_1';
      const [subRes, slipRes] = await Promise.all([
        fetch(`${API_BASE}/payroll/submissions?client_id=${encodeURIComponent(clientIdParam)}`),
        fetch(`${API_BASE}/payroll/payslips?client_id=${encodeURIComponent(clientIdParam)}`),
      ]);
      if (subRes.ok) setSubmissions(await subRes.json());
      if (slipRes.ok) setPayslips(await slipRes.json());
    } catch (e) {
      console.warn('Failed to fetch payroll data:', e);
    }
  };

  useEffect(() => {
    fetchPayrollData();
  }, [user?.id]);

  // React to sidebar navigation tabs
  useEffect(() => {
    if (externalTab === 'FORMATION') {
      setActiveInternalTab('FORMATION');
    } else if (externalTab === 'ACCOUNTING') {
      openModal('ACCOUNTING');
    } else if (externalTab === 'PAYROLL') {
      setActiveInternalTab('PAYROLL');
    } else if (externalTab === 'CORRESPONDENCE') {
      setActiveInternalTab('CORRESPONDENCE');
    } else if (externalTab === 'VAULT') {
      setActiveInternalTab('VAULT');
    } else if (externalTab === 'DOCS') {
      setActiveInternalTab('SUBMISSIONS');
    } else if (externalTab === 'OVERVIEW') {
      setActiveInternalTab('OVERVIEW');
    }
  }, [externalTab]);

  const currentConfig = activeModal ? modalConfigs[activeModal] : null;

  // Filter documents for current client
  const filteredDocuments = userDocs.filter((doc) => {
    if (statusFilter === 'ATTENTION') {
      if (doc.status !== 'NEEDS_ATTENTION' && doc.status !== 'READY_FOR_REVIEW') return false;
    } else if (statusFilter === 'APPROVED') {
      if (doc.status !== 'APPROVED' && doc.status !== 'EXPORTED') return false;
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const nameMatch = doc.original_filename.toLowerCase().includes(q);
      const catMatch = (doc.category || '').toLowerCase().includes(q);
      const suppMatch = (doc.extracted_data?.supplier_name || '').toLowerCase().includes(q);
      return nameMatch || catMatch || suppMatch;
    }
    return true;
  });

  // Financial formatting helpers
  const formatEuro = (amount?: number) => {
    if (amount === undefined || amount === null || isNaN(amount)) return '—';
    return new Intl.NumberFormat('de-DE', {
      style: 'currency',
      currency: 'EUR',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount);
  };

  const formatFileSize = (bytes?: number) => {
    if (!bytes || bytes <= 0) return '0 KB';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  const formatGermanDate = (dateStr?: string) => {
    if (!dateStr) return '—';
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      const [y, m, d] = dateStr.split('-');
      return `${d}.${m}.${y}`;
    }
    return dateStr;
  };

  const cleanSupplierName = (name?: string) => {
    if (!name) return '—';
    return name
      .replace(/\s+Kontoauszug\s+\d{1,2}\/\d{4}.*$/i, '')
      .replace(/\s+\(?(Januar|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember)\)?/i, '')
      .trim();
  };

  const getFolderBadgeLabel = (doc: DocumentRecord) => {
    if (doc.category === '00_Stammdaten') return 'Stammdaten';
    if (doc.extracted_data?.invoice_date) {
      const [y, m] = doc.extracted_data.invoice_date.split('-');
      const mNames = ['Jan', 'Feb', 'März', 'Apr', 'Mai', 'Juni', 'Juli', 'Aug', 'Sept', 'Okt', 'Nov', 'Dez'];
      const mIdx = (parseInt(m, 10) || 1) - 1;
      return `FiBu • ${mNames[mIdx] || m} ${y}`;
    }
    if (doc.extracted_data?.target_folder) {
      const parts = doc.extracted_data.target_folder.split('/');
      if (parts.length >= 3) {
        return `FiBu • ${parts[2]}/${parts[1]}`;
      }
      return doc.extracted_data.target_folder;
    }
    return 'FiBu';
  };

  const stats = {
    total: userDocs.length,
    needsReview: userDocs.filter((d) => d.status === 'READY_FOR_REVIEW' || d.status === 'NEEDS_ATTENTION').length,
    approved: userDocs.filter((d) => d.status === 'APPROVED' || d.status === 'EXPORTED').length,
  };

  return (
    <div style={{ minHeight: '100%', background: '#f8fafc', color: '#0f172a' }}>
      {/* ── MAIN WORKSPACE ── */}
      <div className="fintax-client-workspace" style={{ maxWidth: 1380, margin: '0 auto', padding: '24px 28px 60px' }}>

        {/* ── TOP BREADCRUMB BAR (SHOWN WHEN IN FORMATION VIEW) ── */}
        {activeInternalTab === 'FORMATION' && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 20,
              flexWrap: 'wrap',
              gap: 12,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <button
                type="button"
                onClick={() => {
                  setActiveInternalTab('OVERVIEW');
                  if (onTabChange) onTabChange('OVERVIEW');
                }}
                style={{
                  background: '#ffffff',
                  border: '1px solid #e2e8f0',
                  borderRadius: 10,
                  padding: '8px 16px',
                  fontSize: '0.85rem',
                  fontWeight: 600,
                  color: '#0f172a',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  boxShadow: '0 1px 3px rgba(15,23,42,0.04)',
                  transition: 'all 0.15s ease',
                }}
              >
                ← {isDe ? 'Zurück zur Übersicht' : 'Back to Overview'}
              </button>
              <span style={{ color: '#cbd5e1' }}>/</span>
              <span style={{ color: '#0f172a', fontWeight: 700, fontSize: '0.9rem' }}>
                {isDe ? 'Gründungsunterlagen (00_Stammdaten)' : 'Formation Documents (00_Stammdaten)'}
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ fontSize: '0.85rem', color: '#64748b' }}>
                {isDe ? 'Mandant' : 'Client'}: <strong>{user?.clientNumber || (user?.id ? user.id.slice(-8) : 'BN-85200')}</strong>
              </span>
              <span
                style={{
                  background: '#ecfdf5',
                  color: '#059669',
                  border: '1px solid #a7f3d0',
                  borderRadius: 999,
                  fontSize: '0.75rem',
                  fontWeight: 700,
                  padding: '3px 12px',
                }}
              >
                ✓ {formationDocs.length} {isDe ? 'Dokumente erfasst' : 'documents recorded'}
              </span>
            </div>
          </div>
        )}

        {/* ── OVERVIEW HERO & 4 CORE ACTION CARDS (SHOWN ON DASHBOARD/OVERVIEW) ── */}
        {activeInternalTab === 'OVERVIEW' && (
          <>
            {/* ── 1. MODERN EXECUTIVE GREETING & ACTION BAR (LIGHT LUXURY) ── */}
            <div className="fintax-greeting-card" style={{
              background: '#ffffff',
              borderRadius: 20,
              padding: '24px 30px',
              border: '1px solid #e2e8f0',
              boxShadow: '0 4px 20px -2px rgba(15, 23, 42, 0.04)',
              marginBottom: 20,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 20,
              position: 'relative',
              overflow: 'hidden',
            }}>
              {/* Top Accent Gradient Line */}
              <div style={{
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                height: 3,
                background: 'linear-gradient(90deg, #2563eb 0%, #6366f1 50%, #10b981 100%)',
              }} />

              {/* Left Profile & Metadata */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                <div style={{
                  width: 54,
                  height: 54,
                  borderRadius: 16,
                  background: 'linear-gradient(135deg, #1d4ed8 0%, #2563eb 100%)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#ffffff',
                  fontWeight: 800,
                  fontSize: '1.25rem',
                  letterSpacing: '-0.02em',
                  boxShadow: '0 8px 16px -4px rgba(37,99,235,0.35)',
                  position: 'relative',
                }}>
                  {(user?.name || 'Bon Bull')
                    .split(' ')
                    .map((n) => n[0])
                    .join('')
                    .toUpperCase()
                    .slice(0, 2)}
                  <div style={{
                    position: 'absolute',
                    bottom: -2,
                    right: -2,
                    width: 16,
                    height: 16,
                    borderRadius: '50%',
                    background: '#10b981',
                    border: '2.5px solid #ffffff',
                  }} />
                </div>

                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <h1 style={{
                      margin: 0,
                      fontSize: '1.5rem',
                      fontWeight: 800,
                      color: '#0f172a',
                      letterSpacing: '-0.02em',
                    }}>
                      {isDe ? 'Guten Tag,' : 'Good day,'} {user?.name || 'Bon Bull'} 👋
                    </h1>
                    <span style={{
                      background: '#ecfdf5',
                      color: '#059669',
                      border: '1px solid #a7f3d0',
                      borderRadius: 999,
                      fontSize: '0.75rem',
                      fontWeight: 700,
                      padding: '2px 10px',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                    }}>
                      <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#10b981' }} />
                      {isDe ? 'Aktiver Mandant' : 'Active Client'}
                    </span>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 4, flexWrap: 'wrap', fontSize: '0.82rem', color: '#64748b' }}>
                    <span>QA24 GmbH</span>
                    <span>•</span>
                    <span>Mandanten-Nr: <strong style={{ color: '#0f172a' }}>{user?.clientNumber || (user?.id ? user.id.slice(-8) : 'BN-85200')}</strong></span>
                    <span>•</span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#059669', fontWeight: 600 }}>
                      <ShieldCheck size={14} color="#059669" />
                      {isDe ? 'GoBD 100% Revisionssicher' : 'GoBD Audit-Proof'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Right Quick Actions */}
              <div className="fintax-greeting-actions" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => openModal('CORRESPONDENCE')}
                  style={{
                    background: '#f8fafc',
                    color: '#334155',
                    border: '1.5px solid #e2e8f0',
                    padding: '10px 18px',
                    borderRadius: 12,
                    fontSize: '0.85rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    transition: 'all 0.15s ease',
                  }}
                  onMouseEnter={(e) => { e.currentTarget.style.borderColor = '#cbd5e1'; e.currentTarget.style.background = '#f1f5f9'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.borderColor = '#e2e8f0'; e.currentTarget.style.background = '#f8fafc'; }}
                >
                  <Mail size={16} />
                  <span>{isDe ? 'Kanzlei kontaktieren' : 'Contact Advisor'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => openModal('ACCOUNTING')}
                  style={{
                    background: 'linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)',
                    color: '#ffffff',
                    border: 'none',
                    padding: '10px 22px',
                    borderRadius: 12,
                    fontSize: '0.85rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 8,
                    boxShadow: '0 4px 14px rgba(37, 99, 235, 0.35)',
                    transition: 'all 0.18s ease',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.transform = 'translateY(-1px)';
                    e.currentTarget.style.boxShadow = '0 6px 20px rgba(37, 99, 235, 0.45)';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.transform = 'translateY(0)';
                    e.currentTarget.style.boxShadow = '0 4px 14px rgba(37, 99, 235, 0.35)';
                  }}
                >
                  <UploadCloud size={17} />
                  <span>{isDe ? '+ Belege hochladen' : '+ Upload Documents'}</span>
                </button>
              </div>
            </div>

            {/* ── 2. FOUR ELEGANT BENTO KPI WIDGETS (HORIZONTAL ROW) ── */}
            <div className="fintax-kpi-grid" style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
              gap: 16,
              marginBottom: 20,
            }}>
              {/* Bento 1: Total Documents */}
              <div
                onClick={() => {
                  setStatusFilter('ALL');
                  setActiveInternalTab('SUBMISSIONS');
                }}
                style={{
                  background: '#ffffff',
                  borderRadius: 16,
                  padding: '18px 20px',
                  border: '1.5px solid #e2e8f0',
                  boxShadow: '0 2px 8px rgba(15,23,42,0.03)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  cursor: 'pointer',
                  transition: 'all 0.18s ease',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.borderColor = '#2563eb';
                  e.currentTarget.style.transform = 'translateY(-2px)';
                  e.currentTarget.style.boxShadow = '0 8px 20px rgba(37,99,235,0.12)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.borderColor = '#e2e8f0';
                  e.currentTarget.style.transform = 'translateY(0)';
                  e.currentTarget.style.boxShadow = '0 2px 8px rgba(15,23,42,0.03)';
                }}
              >
                <div>
                  <div style={{ fontSize: '0.78rem', color: '#64748b', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    {isDe ? 'Eingereichte Belege' : 'Total Submissions'}
                  </div>
                  <div style={{ fontSize: '1.75rem', fontWeight: 800, color: '#0f172a', lineHeight: 1.2, marginTop: 4 }}>
                    {stats.total}
                  </div>
                  <div style={{ marginTop: 6, display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span style={{ fontSize: '0.7rem', fontWeight: 700, color: '#0369a1', background: '#e0f2fe', padding: '2px 8px', borderRadius: 6 }}>
                      {isDe ? '100% GoBD-Archiv' : 'GoBD Vault'}
                    </span>
                    <span style={{ fontSize: '0.72rem', color: '#2563eb', fontWeight: 700 }}>
                      {isDe ? 'Belege öffnen →' : 'View all →'}
                    </span>
                  </div>
                </div>
                <div style={{
                  width: 46,
                  height: 46,
                  borderRadius: 12,
                  background: '#eff6ff',
                  border: '1px solid #bfdbfe',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#2563eb',
                }}>
                  <FileText size={22} />
                </div>
              </div>

              {/* Bento 2: Pending Review */}
              <div
                onClick={() => {
                  setStatusFilter('ATTENTION');
                  setActiveInternalTab('SUBMISSIONS');
                }}
                style={{
                  background: '#ffffff',
                  borderRadius: 16,
                  padding: '18px 20px',
                  border: '1.5px solid #fed7aa',
                  boxShadow: '0 2px 8px rgba(245,158,11,0.06)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  cursor: 'pointer',
                  transition: 'all 0.18s ease',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.borderColor = '#d97706';
                  e.currentTarget.style.transform = 'translateY(-2px)';
                  e.currentTarget.style.boxShadow = '0 8px 20px rgba(217,119,6,0.12)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.borderColor = '#fed7aa';
                  e.currentTarget.style.transform = 'translateY(0)';
                  e.currentTarget.style.boxShadow = '0 2px 8px rgba(245,158,11,0.06)';
                }}
              >
                <div>
                  <div style={{ fontSize: '0.78rem', color: '#b45309', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    {isDe ? 'In Kanzlei-Prüfung' : 'Needs Review'}
                  </div>
                  <div style={{ fontSize: '1.75rem', fontWeight: 800, color: '#b45309', lineHeight: 1.2, marginTop: 4 }}>
                    {stats.needsReview}
                  </div>
                  <div style={{ marginTop: 6, display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span style={{ fontSize: '0.7rem', fontWeight: 700, color: '#b45309', background: '#fef3c7', padding: '2px 8px', borderRadius: 6 }}>
                      {isDe ? 'Kanzleiteam prüft' : 'Advisor review'}
                    </span>
                    <span style={{ fontSize: '0.72rem', color: '#b45309', fontWeight: 700 }}>
                      {isDe ? 'Prüfen →' : 'Review →'}
                    </span>
                  </div>
                </div>
                <div style={{
                  width: 46,
                  height: 46,
                  borderRadius: 12,
                  background: '#fffbeb',
                  border: '1px solid #fde68a',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#d97706',
                }}>
                  <Clock size={22} />
                </div>
              </div>

              {/* Bento 3: Approved / Agenda Export */}
              <div
                onClick={() => {
                  setStatusFilter('APPROVED');
                  setActiveInternalTab('SUBMISSIONS');
                }}
                style={{
                  background: '#ffffff',
                  borderRadius: 16,
                  padding: '18px 20px',
                  border: '1.5px solid #bbf7d0',
                  boxShadow: '0 2px 8px rgba(16,185,129,0.06)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  cursor: 'pointer',
                  transition: 'all 0.18s ease',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.borderColor = '#059669';
                  e.currentTarget.style.transform = 'translateY(-2px)';
                  e.currentTarget.style.boxShadow = '0 8px 20px rgba(5,150,105,0.12)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.borderColor = '#bbf7d0';
                  e.currentTarget.style.transform = 'translateY(0)';
                  e.currentTarget.style.boxShadow = '0 2px 8px rgba(16,185,129,0.06)';
                }}
              >
                <div>
                  <div style={{ fontSize: '0.78rem', color: '#047857', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    {isDe ? 'Freigegeben für Agenda' : 'Agenda / DATEV Ready'}
                  </div>
                  <div style={{ fontSize: '1.75rem', fontWeight: 800, color: '#047857', lineHeight: 1.2, marginTop: 4 }}>
                    {stats.approved}
                  </div>
                  <div style={{ marginTop: 6, display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span style={{ fontSize: '0.7rem', fontWeight: 700, color: '#15803d', background: '#dcfce7', padding: '2px 8px', borderRadius: 6 }}>
                      {isDe ? 'SKR03 CSV generiert' : 'EXTF CSV Ready'}
                    </span>
                    <span style={{ fontSize: '0.72rem', color: '#059669', fontWeight: 700 }}>
                      {isDe ? 'Öffnen →' : 'View →'}
                    </span>
                  </div>
                </div>
                <div style={{
                  width: 46,
                  height: 46,
                  borderRadius: 12,
                  background: '#ecfdf5',
                  border: '1px solid #a7f3d0',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#059669',
                }}>
                  <CheckCircle2 size={22} />
                </div>
              </div>

              {/* Bento 4: Compliance 100% */}
              <div style={{
                background: '#ffffff',
                borderRadius: 16,
                padding: '18px 20px',
                border: '1.5px solid #e2e8f0',
                boxShadow: '0 2px 8px rgba(15,23,42,0.03)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}>
                <div>
                  <div style={{ fontSize: '0.78rem', color: '#64748b', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    {isDe ? 'Prüfungssicherheit' : 'Tax-Audit Proof'}
                  </div>
                  <div style={{ fontSize: '1.75rem', fontWeight: 800, color: '#0f172a', lineHeight: 1.2, marginTop: 4 }}>
                    100%
                  </div>
                  <div style={{ marginTop: 6 }}>
                    <span style={{ fontSize: '0.7rem', fontWeight: 700, color: '#6d28d9', background: '#f5f3ff', padding: '2px 8px', borderRadius: 6 }}>
                      {isDe ? 'DSGVO · EU-Server' : 'GDPR · EU server'}
                    </span>
                  </div>
                </div>
                <div style={{
                  width: 46,
                  height: 46,
                  borderRadius: 12,
                  background: '#f5f3ff',
                  border: '1px solid #ede9fe',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#7c3aed',
                }}>
                  <ShieldCheck size={22} />
                </div>
              </div>
            </div>

            {/* ── 3. SMART DRAG & DROP QUICK-DROPZONE (OPENS 4-ZONE UPLOAD MODAL) ── */}
            <div
              className="fintax-dropzone"
              onDragOver={(e) => { e.preventDefault(); setIsDragOver(true); }}
              onDragLeave={() => setIsDragOver(false)}
              onDrop={handleQuickDrop}
              onClick={() => openModal('ACCOUNTING')}
              style={{
                background: isDragOver ? '#eff6ff' : '#ffffff',
                border: isDragOver ? '2px dashed #2563eb' : '2px dashed #cbd5e1',
                borderRadius: 16,
                padding: '24px 28px',
                textAlign: 'center',
                cursor: 'pointer',
                transition: 'all 0.2s ease',
                marginBottom: 24,
                boxShadow: isDragOver ? '0 8px 24px -4px rgba(37,99,235,0.2)' : '0 2px 8px rgba(15,23,42,0.02)',
              }}
              onMouseEnter={(e) => {
                if (!isDragOver) {
                  e.currentTarget.style.borderColor = '#3b82f6';
                  e.currentTarget.style.background = '#f8fafc';
                }
              }}
              onMouseLeave={(e) => {
                if (!isDragOver) {
                  e.currentTarget.style.borderColor = '#cbd5e1';
                  e.currentTarget.style.background = '#ffffff';
                }
              }}
            >
              <div style={{
                width: 48,
                height: 48,
                borderRadius: '50%',
                background: isDragOver ? '#dbeafe' : '#f1f5f9',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: isDragOver ? '#1d4ed8' : '#2563eb',
                marginBottom: 10,
                transition: 'all 0.15s ease',
              }}>
                <UploadCloud size={24} />
              </div>

              <div style={{ fontWeight: 700, fontSize: '1rem', color: '#0f172a' }}>
                {isDe ? 'Belege, Rechnungen oder Kontoauszüge hier hineinziehen' : 'Drag & drop receipts, invoices or bank statements here'}
              </div>

              <p style={{ margin: '4px 0 12px 0', fontSize: '0.85rem', color: '#64748b' }}>
                {isDe
                  ? 'Automatische OCR-Erkennung, SKR03-Kontierung & Sortierung in den Monatsordner (PDF, PNG, JPG, CSV)'
                  : 'Automatic OCR scanning, SKR03 mapping & routing to target year/month folder (PDF, PNG, JPG, CSV)'}
              </p>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  openModal('ACCOUNTING');
                }}
                style={{
                  background: '#f1f5f9',
                  border: '1px solid #cbd5e1',
                  borderRadius: 8,
                  padding: '6px 16px',
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  color: '#1e293b',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <span>📁 {isDe ? 'Datei vom Computer auswählen' : 'Browse files on device'}</span>
              </button>
            </div>

            {/* ── 4. FOUR STREAMLINED KANZLEI-MODULES (MODERN TILES) ── */}
            <div style={{ marginBottom: 28 }}>
              <div className="fintax-section-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
                <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, color: '#0f172a', letterSpacing: '-0.01em' }}>
                  {isDe ? 'Kanzlei-Services & Einreichungsbereiche' : 'Client Accounting Services & Portals'}
                </h2>
                <span style={{ fontSize: '0.8rem', color: '#64748b' }}>
                  {isDe ? 'Klicken Sie auf einen Bereich für gezielte Einreichungen' : 'Click any module for structured monthly submissions'}
                </span>
              </div>

              <div className="fintax-services-grid" style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                gap: 14,
              }}>
                {/* Tile 1: FiBu */}
                <div
                  onClick={() => openModal('ACCOUNTING')}
                  style={{
                    background: '#ffffff',
                    borderRadius: 14,
                    padding: '18px 20px',
                    border: '1.5px solid #e2e8f0',
                    cursor: 'pointer',
                    transition: 'all 0.18s ease',
                    boxShadow: '0 2px 6px rgba(15,23,42,0.02)',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    minHeight: 150,
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.borderColor = '#059669';
                    e.currentTarget.style.transform = 'translateY(-2px)';
                    e.currentTarget.style.boxShadow = '0 8px 18px -2px rgba(5,150,105,0.12)';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.borderColor = '#e2e8f0';
                    e.currentTarget.style.transform = 'translateY(0)';
                    e.currentTarget.style.boxShadow = '0 2px 6px rgba(15,23,42,0.02)';
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                      <div style={{
                        width: 38,
                        height: 38,
                        borderRadius: 10,
                        background: '#ecfdf5',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: '#059669',
                        border: '1px solid #d1fae5',
                      }}>
                        <BarChart3 size={20} />
                      </div>
                      <span style={{ fontSize: '0.7rem', fontWeight: 700, color: '#047857', background: '#ecfdf5', padding: '2px 8px', borderRadius: 6 }}>
                        {isDe ? 'Monatlich aktiv' : 'Active'}
                      </span>
                    </div>
                    <div style={{ fontWeight: 700, fontSize: '0.98rem', color: '#0f172a' }}>
                      {isDe ? 'Finanzbuchhaltung' : 'Financial Accounting'}
                    </div>
                    <div style={{ fontSize: '0.78rem', color: '#64748b', marginTop: 4, lineHeight: 1.4 }}>
                      {isDe ? 'Rechnungen & Bankauszüge' : 'Invoices & Bank Statements'}
                    </div>
                  </div>
                  <div style={{ marginTop: 12, fontSize: '0.8rem', fontWeight: 700, color: '#059669', display: 'flex', alignItems: 'center', gap: 4 }}>
                    <span>{isDe ? 'Einreichen' : 'Submit'}</span>
                    <ChevronRight size={14} />
                  </div>
                </div>

                {/* Tile 2: Payroll */}
                <div
                  onClick={() => openModal('PAYROLL')}
                  style={{
                    background: '#ffffff',
                    borderRadius: 14,
                    padding: '18px 20px',
                    border: '1.5px solid #e2e8f0',
                    cursor: 'pointer',
                    transition: 'all 0.18s ease',
                    boxShadow: '0 2px 6px rgba(15,23,42,0.02)',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    minHeight: 150,
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.borderColor = '#7c3aed';
                    e.currentTarget.style.transform = 'translateY(-2px)';
                    e.currentTarget.style.boxShadow = '0 8px 18px -2px rgba(124,58,237,0.12)';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.borderColor = '#e2e8f0';
                    e.currentTarget.style.transform = 'translateY(0)';
                    e.currentTarget.style.boxShadow = '0 2px 6px rgba(15,23,42,0.02)';
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                      <div style={{
                        width: 38,
                        height: 38,
                        borderRadius: 10,
                        background: '#f5f3ff',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: '#7c3aed',
                        border: '1px solid #ede9fe',
                      }}>
                        <Users size={20} />
                      </div>
                      <span style={{ fontSize: '0.7rem', fontWeight: 700, color: '#6d28d9', background: '#f5f3ff', padding: '2px 8px', borderRadius: 6 }}>
                        {isDe ? 'Frist: 25. Nov' : 'Due: 25th'}
                      </span>
                    </div>
                    <div style={{ fontWeight: 700, fontSize: '0.98rem', color: '#0f172a' }}>
                      {isDe ? 'Lohn & Personal' : 'Payroll & Team'}
                    </div>
                    <div style={{ fontSize: '0.78rem', color: '#64748b', marginTop: 4, lineHeight: 1.4 }}>
                      {isDe ? 'Stundenzettel & Gehälter' : 'Timesheets & Payslips'}
                    </div>
                  </div>
                  <div style={{ marginTop: 12, fontSize: '0.8rem', fontWeight: 700, color: '#7c3aed', display: 'flex', alignItems: 'center', gap: 4 }}>
                    <span>{isDe ? 'Erfassen' : 'Submit'}</span>
                    <ChevronRight size={14} />
                  </div>
                </div>

                {/* Tile 3: Correspondence */}
                <div
                  onClick={() => {
                    setActiveInternalTab('CORRESPONDENCE');
                    if (onTabChange) onTabChange('CORRESPONDENCE');
                  }}
                  style={{
                    background: '#ffffff',
                    borderRadius: 14,
                    padding: '18px 20px',
                    border: '1.5px solid #e2e8f0',
                    cursor: 'pointer',
                    transition: 'all 0.18s ease',
                    boxShadow: '0 2px 6px rgba(15,23,42,0.02)',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    minHeight: 150,
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.borderColor = '#d97706';
                    e.currentTarget.style.transform = 'translateY(-2px)';
                    e.currentTarget.style.boxShadow = '0 8px 18px -2px rgba(217,119,6,0.12)';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.borderColor = '#e2e8f0';
                    e.currentTarget.style.transform = 'translateY(0)';
                    e.currentTarget.style.boxShadow = '0 2px 6px rgba(15,23,42,0.02)';
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                      <div style={{
                        width: 38,
                        height: 38,
                        borderRadius: 10,
                        background: '#fffbeb',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: '#d97706',
                        border: '1px solid #fef3c7',
                      }}>
                        <Mail size={20} />
                      </div>
                      <span style={{ fontSize: '0.7rem', fontWeight: 700, color: '#b45309', background: '#fffbeb', padding: '2px 8px', borderRadius: 6 }}>
                        {isDe ? 'Finanzamt Post' : 'Tax Notices'}
                      </span>
                    </div>
                    <div style={{ fontWeight: 700, fontSize: '0.98rem', color: '#0f172a' }}>
                      {isDe ? 'Schriftverkehr' : 'Correspondence'}
                    </div>
                    <div style={{ fontSize: '0.78rem', color: '#64748b', marginTop: 4, lineHeight: 1.4 }}>
                      {isDe ? 'Behördenbriefe & Fristsachen' : 'Tax Letters & Deadlines'}
                    </div>
                  </div>
                  <div style={{ marginTop: 12, fontSize: '0.8rem', fontWeight: 700, color: '#d97706', display: 'flex', alignItems: 'center', gap: 4 }}>
                    <span>{isDe ? 'Hochladen' : 'Upload'}</span>
                    <ChevronRight size={14} />
                  </div>
                </div>

                {/* Tile 4: Formation */}
                <div
                  onClick={() => {
                    setActiveInternalTab('FORMATION');
                    if (onTabChange) onTabChange('FORMATION');
                  }}
                  style={{
                    background: '#ffffff',
                    borderRadius: 14,
                    padding: '18px 20px',
                    border: '1.5px solid #e2e8f0',
                    cursor: 'pointer',
                    transition: 'all 0.18s ease',
                    boxShadow: '0 2px 6px rgba(15,23,42,0.02)',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    minHeight: 150,
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.borderColor = '#4f46e5';
                    e.currentTarget.style.transform = 'translateY(-2px)';
                    e.currentTarget.style.boxShadow = '0 8px 18px -2px rgba(79,70,229,0.12)';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.borderColor = '#e2e8f0';
                    e.currentTarget.style.transform = 'translateY(0)';
                    e.currentTarget.style.boxShadow = '0 2px 6px rgba(15,23,42,0.02)';
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                      <div style={{
                        width: 38,
                        height: 38,
                        borderRadius: 10,
                        background: '#eef2ff',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: '#4f46e5',
                        border: '1px solid #e0e7ff',
                      }}>
                        <Building2 size={20} />
                      </div>
                      <span style={{ fontSize: '0.7rem', fontWeight: 700, color: '#4338ca', background: '#eef2ff', padding: '2px 8px', borderRadius: 6 }}>
                        {allFormationDocs.length} {isDe ? 'erfasst' : 'saved'}
                      </span>
                    </div>
                    <div style={{ fontWeight: 700, fontSize: '0.98rem', color: '#0f172a' }}>
                      {isDe ? 'Gründungsdaten' : 'Master Records'}
                    </div>
                    <div style={{ fontSize: '0.78rem', color: '#64748b', marginTop: 4, lineHeight: 1.4 }}>
                      {isDe ? 'Gewerbe, Notar & Verträge' : 'Register, Gewerbe & Bylaws'}
                    </div>
                  </div>
                  <div style={{ marginTop: 12, fontSize: '0.8rem', fontWeight: 700, color: '#4f46e5', display: 'flex', alignItems: 'center', gap: 4 }}>
                    <span>{isDe ? 'Verwalten' : 'Manage'}</span>
                    <ChevronRight size={14} />
                  </div>
                </div>
              </div>
            </div>

            {/* ── 3. BOTTOM SECTION ON DASHBOARD: GOBD VAULT SUMMARY & MODULE TABS ── */}
            <div style={{
              background: '#ffffff',
              borderRadius: 18,
              border: '1.5px solid #e2e8f0',
              padding: '24px 28px',
              boxShadow: '0 4px 20px -2px rgba(15, 23, 42, 0.04)',
              marginTop: 4,
            }}>
              {/* GoBD Vault High-Visibility Summary Banner */}
              <div style={{
                background: 'linear-gradient(135deg, #f0fdf4 0%, #eff6ff 100%)',
                border: '1.5px solid #bfdbfe',
                borderRadius: 14,
                padding: '20px 24px',
                marginBottom: 22,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 16,
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                  <div style={{
                    width: 48,
                    height: 48,
                    borderRadius: 12,
                    background: '#2563eb',
                    color: '#ffffff',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    boxShadow: '0 4px 14px rgba(37,99,235,0.25)',
                    flexShrink: 0,
                  }}>
                    <FileText size={24} />
                  </div>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800, color: '#0f172a' }}>
                        {isDe ? 'Eingereichte Belege & GoBD-Archiv' : 'Submitted Documents & GoBD Vault'}
                      </h3>
                      <span style={{
                        background: '#dbeafe',
                        color: '#1d4ed8',
                        fontSize: '0.72rem',
                        fontWeight: 700,
                        padding: '2px 8px',
                        borderRadius: 6,
                      }}>
                        {userDocs.length} {isDe ? 'Belege gespeichert' : 'Documents Stored'}
                      </span>
                    </div>
                    <p style={{ margin: '4px 0 0', fontSize: '0.84rem', color: '#475569' }}>
                      {isDe
                        ? `${userDocs.length} Belege revisionssicher gespeichert • ${stats.needsReview} in Kanzleiprüfung • ${stats.approved} DATEV-freigegeben`
                        : `${userDocs.length} documents stored in GoBD vault • ${stats.needsReview} pending advisor review • ${stats.approved} DATEV ready`}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setStatusFilter('ALL');
                    setActiveInternalTab('SUBMISSIONS');
                  }}
                  style={{
                    background: 'linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)',
                    color: '#ffffff',
                    border: 'none',
                    borderRadius: 10,
                    padding: '11px 22px',
                    fontSize: '0.88rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 8,
                    boxShadow: '0 4px 14px rgba(37,99,235,0.3)',
                    transition: 'all 0.15s ease',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.transform = 'translateY(-1px)';
                    e.currentTarget.style.boxShadow = '0 6px 18px rgba(37,99,235,0.4)';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.transform = 'translateY(0)';
                    e.currentTarget.style.boxShadow = '0 4px 14px rgba(37,99,235,0.3)';
                  }}
                >
                  <FileText size={16} />
                  <span>{isDe ? `Alle Belege ansehen (${userDocs.length})` : `View Uploaded Documents (${userDocs.length})`}</span>
                  <ChevronRight size={16} />
                </button>
              </div>

              {/* Module Sub-tabs Header */}
              <div style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                borderBottom: '1px solid #f1f5f9',
                paddingBottom: 16,
                marginBottom: 20,
                flexWrap: 'wrap',
                gap: 12,
              }}>
                <div style={{
                  display: 'flex',
                  gap: 6,
                  flexWrap: 'wrap',
                  background: '#f8fafc',
                  padding: 4,
                  borderRadius: 12,
                  border: '1px solid #e2e8f0',
                }}>
                  {[
                    { key: 'TASKS', icon: Calendar, label: isDe ? 'Monatliche Aufgaben' : 'Monthly Tasks', count: tasks.filter((t) => !t.done).length },
                    { key: 'PAYROLL', icon: Users, label: isDe ? 'Lohn & Personal' : 'Payroll & Team', count: submissions.length + payslips.length },
                    { key: 'VAULT', icon: FolderTree, label: isDe ? 'Kanzlei-Archiv (00-03)' : 'Folder Vault (00-03)' },
                    { key: 'FORMATION', icon: Building2, label: isDe ? 'Gründungsunterlagen' : 'Formation Documents', count: formationDocs.length },
                  ].map((tab) => {
                    const isActive = overviewSubTab === tab.key;
                    const Icon = tab.icon;
                    return (
                      <button
                        key={tab.key}
                        onClick={() => setOverviewSubTab(tab.key as any)}
                        style={{
                          background: isActive ? '#2563eb' : 'transparent',
                          color: isActive ? '#ffffff' : '#64748b',
                          border: 'none',
                          borderRadius: 8,
                          padding: '8px 16px',
                          fontSize: '0.84rem',
                          fontWeight: isActive ? 700 : 600,
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 8,
                          transition: 'all 0.18s ease',
                          boxShadow: isActive ? '0 2px 8px rgba(37,99,235,0.25)' : 'none',
                        }}
                      >
                        <Icon size={15} />
                        <span>{tab.label}</span>
                        {tab.count !== undefined && (
                          <span style={{
                            background: isActive ? 'rgba(255,255,255,0.25)' : '#e2e8f0',
                            color: isActive ? '#ffffff' : '#475569',
                            padding: '1px 7px',
                            borderRadius: 999,
                            fontSize: '0.72rem',
                            fontWeight: 700,
                          }}>
                            {tab.count}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <button
                    onClick={() => openModal('ACCOUNTING')}
                    style={{
                      background: '#f8fafc',
                      color: '#0f172a',
                      border: '1px solid #cbd5e1',
                      borderRadius: 10,
                      padding: '8px 16px',
                      fontSize: '0.82rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 8,
                      transition: 'all 0.15s ease',
                    }}
                  >
                    <UploadCloud size={16} />
                    {isDe ? 'Datei hochladen' : 'Upload Document'}
                  </button>
                </div>
              </div>

              {/* Sub-Tab Content: Tasks */}
              {overviewSubTab === 'TASKS' && (
                <div>
                  <div style={{ marginBottom: 16 }}>
                    <h3 style={{ margin: '0 0 4px 0', fontSize: '1.1rem', fontWeight: 700, color: '#0b1a30' }}>
                      {isDe ? 'Monatliche Kanzlei-Anforderungen' : 'Monthly Advisor Requests & Deadlines'}
                    </h3>
                    <p style={{ margin: 0, fontSize: '0.85rem', color: '#64748b' }}>
                      {isDe ? 'Bitte erledigen Sie diese offenen Punkte rechtzeitig vor dem Monatsabschluss.' : 'Please resolve pending items before monthly book closing.'}
                    </p>
                  </div>

                  <div style={{ display: 'grid', gap: 10 }}>
                    {tasks.map((task) => (
                      <div
                        key={task.id}
                        onClick={() => toggleTask(task.id)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '14px 18px',
                          borderRadius: 10,
                          border: '1px solid',
                          borderColor: task.done ? '#e2e8f0' : '#fed7aa',
                          background: task.done ? '#f8fafc' : '#fffaf5',
                          cursor: 'pointer',
                          transition: 'all 0.15s ease',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                          <input
                            type="checkbox"
                            checked={task.done}
                            onChange={() => { }}
                            style={{ width: 18, height: 18, accentColor: '#2563eb', cursor: 'pointer' }}
                          />
                          <div>
                            <div style={{
                              fontWeight: 700,
                              fontSize: '0.92rem',
                              color: task.done ? '#94a3b8' : '#0f172a',
                              textDecoration: task.done ? 'line-through' : 'none',
                            }}>
                              {task.title}
                            </div>
                            <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: 2 }}>
                              {isDe ? 'Fällig bis:' : 'Due date:'} {task.due} · {task.category}
                            </div>
                          </div>
                        </div>

                        <div>
                          <span style={{
                            fontSize: '0.75rem',
                            fontWeight: 700,
                            padding: '4px 10px',
                            borderRadius: 999,
                            background: task.done ? '#dcfce7' : '#fef3c7',
                            color: task.done ? '#15803d' : '#b45309',
                          }}>
                            {task.done ? (isDe ? '✓ Erledigt' : '✓ Completed') : (isDe ? 'Ausstehend' : 'Pending')}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Sub-Tab Content: Payroll */}
              {overviewSubTab === 'PAYROLL' && (
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 18 }}>
                    <div>
                      <h3 style={{ margin: '0 0 4px 0', fontSize: '1.1rem', fontWeight: 700, color: '#0b1a30' }}>
                        {isDe ? 'Lohnabrechnungen & Mitarbeiter-Daten' : 'Monthly Payslips & Team Submissions'}
                      </h3>
                      <p style={{ margin: 0, fontSize: '0.85rem', color: '#64748b' }}>
                        {isDe ? 'Verwalten Sie Stundennachweise, Krankmeldungen und fertige Gehaltsabrechnungen.' : 'Access payroll submissions, timesheets, and issued payslips archive.'}
                      </p>
                    </div>
                    <button
                      onClick={() => openModal('PAYROLL')}
                      style={{
                        background: '#0284c7',
                        color: '#ffffff',
                        border: 'none',
                        borderRadius: 8,
                        padding: '8px 16px',
                        fontSize: '0.8125rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      + {isDe ? 'Lohnunterlagen einreichen' : 'Submit Payroll Docs'}
                    </button>
                  </div>

                  {payslips.length === 0 ? (
                    <div style={{ textAlign: 'center', padding: '36px 20px', color: '#64748b', background: '#f8fafc', borderRadius: 10 }}>
                      <p style={{ margin: 0, fontSize: '0.9rem' }}>
                        {isDe ? 'Noch keine Gehaltsabrechnungen für diesen Zeitraum vorhanden.' : 'No issued payslips published yet for this period.'}
                      </p>
                    </div>
                  ) : (
                    <div style={{ display: 'grid', gap: 10 }}>
                      {payslips.map((p) => (
                        <div
                          key={p.id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            padding: '14px 18px',
                            background: '#f8fafc',
                            borderRadius: 10,
                            border: '1px solid #e2e8f0',
                          }}
                        >
                          <div>
                            <div style={{ fontWeight: 700, color: '#0f172a', fontSize: '0.92rem' }}>
                              {p.employee_name} — {p.period}
                            </div>
                            <div style={{ fontSize: '0.8rem', color: '#64748b', marginTop: 3 }}>
                              {isDe ? 'Nettogehalt' : 'Net Salary'}: <strong style={{ color: '#0f172a' }}>{p.net_salary} €</strong> ({isDe ? 'Brutto' : 'Gross'}: {p.gross_salary} €)
                            </div>
                          </div>
                          <span style={{
                            background: '#dcfce7',
                            color: '#15803d',
                            fontWeight: 700,
                            fontSize: '0.75rem',
                            padding: '4px 10px',
                            borderRadius: 999,
                          }}>
                            ✓ {isDe ? 'Bereitgestellt' : 'Published'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Sub-Tab Content: Vault Explorer */}
              {overviewSubTab === 'VAULT' && (
                <div>
                  <div style={{ marginBottom: 16 }}>
                    <h3 style={{ margin: '0 0 4px 0', fontSize: '1.1rem', fontWeight: 700, color: '#0b1a30' }}>
                      {isDe ? 'Shared with me > _INBOX > 01_Clients' : 'Shared with me > _INBOX > 01_Clients'}
                    </h3>
                    <p style={{ margin: 0, fontSize: '0.85rem', color: '#64748b' }}>
                      {isDe
                        ? '00_Correspondence - Schriftverkehr • 01_Financial Accounting – FiBu (Jahr / Monat / PDF & 00_CSV) • 02_Payrol - Lohn'
                        : '00_Correspondence - Schriftverkehr • 01_Financial Accounting – FiBu (Year / Month / PDF & 00_CSV) • 02_Payrol - Lohn'}
                    </p>
                  </div>
                  <FileExplorer clientId={user?.name || user?.id || 'user_client_1'} lang={lang} />
                </div>
              )}

              {/* Sub-Tab Content: Formation Quick Hub */}
              {overviewSubTab === 'FORMATION' && (
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
                    <div>
                      <h3 style={{ margin: '0 0 4px 0', fontSize: '1.1rem', fontWeight: 700, color: '#0b1a30' }}>
                        {isDe ? 'Gründungsunterlagen & Stammdaten (00_Stammdaten)' : 'Formation Documents & Master Data'}
                      </h3>
                      <p style={{ margin: 0, fontSize: '0.85rem', color: '#64748b' }}>
                        {isDe
                          ? `${formationDocs.length} Stammdaten-Dokumente gespeichert (Gewerbe, Handelsregister, Gesellschafterliste).`
                          : `${formationDocs.length} master records registered (Trade registry, Articles, ID).`}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveInternalTab('FORMATION')}
                      style={{
                        background: '#4f46e5',
                        color: '#ffffff',
                        border: 'none',
                        borderRadius: 8,
                        padding: '8px 16px',
                        fontSize: '0.82rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                      }}
                    >
                      <span>{isDe ? 'Vollständige Gründungsakten öffnen' : 'Open Full Master Records'}</span>
                      <ChevronRight size={14} />
                    </button>
                  </div>
                </div>
              )}
            </div>
          </>
        )}

        {/* ── DEDICATED FULL-PAGE VIEW: SUBMISSIONS & UPLOADED DOCUMENTS ── */}
        {activeInternalTab === 'SUBMISSIONS' && (
          <div>
            {/* Top Breadcrumb Bar */}
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 20,
              flexWrap: 'wrap',
              gap: 12,
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <button
                  type="button"
                  onClick={() => {
                    setActiveInternalTab('OVERVIEW');
                    if (onTabChange) onTabChange('OVERVIEW');
                  }}
                  style={{
                    background: '#ffffff',
                    border: '1.5px solid #e2e8f0',
                    borderRadius: 10,
                    padding: '8px 16px',
                    fontSize: '0.85rem',
                    fontWeight: 700,
                    color: '#0f172a',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 8,
                    boxShadow: '0 1px 3px rgba(15,23,42,0.04)',
                    transition: 'all 0.15s ease',
                  }}
                  onMouseEnter={(e) => { e.currentTarget.style.borderColor = '#2563eb'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.borderColor = '#e2e8f0'; }}
                >
                  ← {isDe ? 'Zurück zur Übersicht' : 'Back to Dashboard'}
                </button>
                <span style={{ color: '#cbd5e1' }}>/</span>
                <span style={{ color: '#0f172a', fontWeight: 800, fontSize: '0.95rem' }}>
                  {isDe ? 'Eingereichte Belege & GoBD-Archiv' : 'Uploaded Documents & Submissions Vault'}
                </span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <span style={{
                  fontSize: '0.82rem',
                  color: '#475569',
                  background: '#ffffff',
                  padding: '6px 12px',
                  borderRadius: 8,
                  border: '1px solid #e2e8f0',
                  fontWeight: 600,
                }}>
                  {user?.name || 'Mansoor'} • Mandanten-Nr: <strong style={{ color: '#0f172a' }}>{user?.clientNumber || (user?.id ? user.id.slice(-8) : 'JJ-50012')}</strong>
                </span>
                <span style={{
                  background: '#ecfdf5',
                  color: '#059669',
                  border: '1px solid #a7f3d0',
                  borderRadius: 999,
                  fontSize: '0.75rem',
                  fontWeight: 700,
                  padding: '4px 12px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                }}>
                  <ShieldCheck size={14} color="#059669" />
                  {isDe ? '100% GoBD Revisionssicher' : '100% GoBD Audit-Proof'}
                </span>
                <button
                  type="button"
                  onClick={() => openModal('ACCOUNTING')}
                  style={{
                    background: 'linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)',
                    color: '#ffffff',
                    border: 'none',
                    borderRadius: 10,
                    padding: '8px 18px',
                    fontSize: '0.82rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 8,
                    boxShadow: '0 2px 8px rgba(37,99,235,0.25)',
                  }}
                >
                  <UploadCloud size={16} />
                  <span>{isDe ? '+ Belege hochladen' : '+ Upload Documents'}</span>
                </button>
              </div>
            </div>

            {/* 3 Interactive KPI Filter Cards Row */}
            <div className="fintax-grid-3" style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
              gap: 16,
              marginBottom: 20,
            }}>
              {/* Card 1: All Submissions */}
              <div
                onClick={() => setStatusFilter('ALL')}
                style={{
                  background: '#ffffff',
                  borderRadius: 16,
                  padding: '16px 20px',
                  border: statusFilter === 'ALL' ? '2px solid #2563eb' : '1.5px solid #e2e8f0',
                  boxShadow: statusFilter === 'ALL' ? '0 8px 24px rgba(37,99,235,0.12)' : '0 2px 8px rgba(15,23,42,0.03)',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  transition: 'all 0.15s ease',
                }}
              >
                <div>
                  <div style={{ fontSize: '0.76rem', color: '#64748b', fontWeight: 700, textTransform: 'uppercase' }}>
                    {isDe ? 'Alle Belege' : 'All Submissions'}
                  </div>
                  <div style={{ fontSize: '1.75rem', fontWeight: 800, color: '#0f172a', marginTop: 2 }}>
                    {userDocs.length}
                  </div>
                  <div style={{ fontSize: '0.72rem', color: '#2563eb', fontWeight: 700, marginTop: 4 }}>
                    {isDe ? 'Vollständiges Mandanten-Archiv' : 'Full client vault'}
                  </div>
                </div>
                <div style={{ width: 44, height: 44, borderRadius: 12, background: '#eff6ff', color: '#2563eb', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <FileText size={22} />
                </div>
              </div>

              {/* Card 2: Needs Review */}
              <div
                onClick={() => setStatusFilter('ATTENTION')}
                style={{
                  background: '#ffffff',
                  borderRadius: 16,
                  padding: '16px 20px',
                  border: statusFilter === 'ATTENTION' ? '2px solid #f59e0b' : '1.5px solid #e2e8f0',
                  boxShadow: statusFilter === 'ATTENTION' ? '0 8px 24px rgba(245,158,11,0.15)' : '0 2px 8px rgba(15,23,42,0.03)',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  transition: 'all 0.15s ease',
                }}
              >
                <div>
                  <div style={{ fontSize: '0.76rem', color: '#b45309', fontWeight: 700, textTransform: 'uppercase' }}>
                    {isDe ? 'In Prüfung / Ausstehend' : 'Needs Review'}
                  </div>
                  <div style={{ fontSize: '1.75rem', fontWeight: 800, color: '#b45309', marginTop: 2 }}>
                    {stats.needsReview}
                  </div>
                  <div style={{ fontSize: '0.72rem', color: '#d97706', fontWeight: 700, marginTop: 4 }}>
                    {isDe ? 'Kanzleiprüfung erforderlich' : 'Advisor review pending'}
                  </div>
                </div>
                <div style={{ width: 44, height: 44, borderRadius: 12, background: '#fffbeb', color: '#d97706', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Clock size={22} />
                </div>
              </div>

              {/* Card 3: Approved / DATEV Ready */}
              <div
                onClick={() => setStatusFilter('APPROVED')}
                style={{
                  background: '#ffffff',
                  borderRadius: 16,
                  padding: '16px 20px',
                  border: statusFilter === 'APPROVED' ? '2px solid #10b981' : '1.5px solid #e2e8f0',
                  boxShadow: statusFilter === 'APPROVED' ? '0 8px 24px rgba(16,185,129,0.15)' : '0 2px 8px rgba(15,23,42,0.03)',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  transition: 'all 0.15s ease',
                }}
              >
                <div>
                  <div style={{ fontSize: '0.76rem', color: '#047857', fontWeight: 700, textTransform: 'uppercase' }}>
                    {isDe ? 'Agenda / DATEV Bereit' : 'Agenda / DATEV Ready'}
                  </div>
                  <div style={{ fontSize: '1.75rem', fontWeight: 800, color: '#047857', marginTop: 2 }}>
                    {stats.approved}
                  </div>
                  <div style={{ fontSize: '0.72rem', color: '#059669', fontWeight: 700, marginTop: 4 }}>
                    {isDe ? 'EXTF CSV freigegeben' : 'EXTF CSV Ready'}
                  </div>
                </div>
                <div style={{ width: 44, height: 44, borderRadius: 12, background: '#ecfdf5', color: '#059669', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <CheckCircle2 size={22} />
                </div>
              </div>
            </div>

            {/* Document Table Card Container */}
            <div style={{
              background: '#ffffff',
              borderRadius: 18,
              border: '1px solid #e2e8f0',
              padding: '24px 28px',
              boxShadow: '0 4px 20px -2px rgba(15, 23, 42, 0.04)',
            }}>
              {/* Search & Filter Bar */}
              <div style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 16,
                flexWrap: 'wrap',
                gap: 12,
              }}>
                {/* Search input */}
                <div className="fintax-doc-search-wrap" style={{
                  position: 'relative',
                  width: 340,
                  maxWidth: '100%',
                }}>
                  <Search size={16} style={{ position: 'absolute', left: 14, top: 11, color: '#94a3b8' }} />
                  <input
                    type="text"
                    placeholder={isDe ? 'Dokumente durchsuchen (z.B. Dateiname, Partner)...' : 'Search documents by filename, vendor...'}
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '9px 14px 9px 38px',
                      borderRadius: 10,
                      border: '1.5px solid #e2e8f0',
                      background: '#f8fafc',
                      fontSize: '0.85rem',
                      outline: 'none',
                      color: '#0f172a',
                      transition: 'border-color 0.15s ease',
                      boxSizing: 'border-box',
                    }}
                    onFocus={(e) => { e.currentTarget.style.borderColor = '#2563eb'; }}
                    onBlur={(e) => { e.currentTarget.style.borderColor = '#e2e8f0'; }}
                  />
                  {searchQuery && (
                    <button
                      onClick={() => setSearchQuery('')}
                      style={{
                        position: 'absolute',
                        right: 10,
                        top: 9,
                        background: 'transparent',
                        border: 'none',
                        color: '#94a3b8',
                        cursor: 'pointer',
                        padding: 2,
                      }}
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>

                {/* Status Filter Buttons */}
                <div className="fintax-doc-filter-tabs" style={{ display: 'flex', gap: 6, background: '#f1f5f9', padding: 3, borderRadius: 10 }}>
                  {[
                    { key: 'ALL', label: isDe ? 'Alle Belege' : 'All', count: userDocs.length },
                    { key: 'ATTENTION', label: isDe ? 'In Prüfung' : 'Needs Attention', count: stats.needsReview, color: '#f59e0b' },
                    { key: 'APPROVED', label: isDe ? 'Freigegeben' : 'Approved', count: stats.approved, color: '#10b981' },
                  ].map((filter) => {
                    const isActive = statusFilter === filter.key;
                    return (
                      <button
                        key={filter.key}
                        onClick={() => setStatusFilter(filter.key as any)}
                        style={{
                          background: isActive ? '#ffffff' : 'transparent',
                          color: isActive ? '#0f172a' : '#64748b',
                          border: 'none',
                          borderRadius: 8,
                          padding: '6px 14px',
                          fontSize: '0.8rem',
                          fontWeight: isActive ? 700 : 500,
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          boxShadow: isActive ? '0 1px 3px rgba(15,23,42,0.06)' : 'none',
                          transition: 'all 0.15s ease',
                        }}
                      >
                        {filter.color && (
                          <span style={{ width: 6, height: 6, borderRadius: '50%', background: filter.color }} />
                        )}
                        <span>{filter.label}</span>
                        <span style={{
                          fontSize: '0.72rem',
                          color: isActive ? '#2563eb' : '#94a3b8',
                          fontWeight: 700,
                        }}>
                          ({filter.count})
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {filteredDocuments.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '56px 20px', color: '#64748b', background: '#f8fafc', borderRadius: 14, border: '1px dashed #cbd5e1' }}>
                  <div style={{
                    width: 56,
                    height: 56,
                    borderRadius: 16,
                    background: '#eef2ff',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: '#4f46e5',
                    marginBottom: 14,
                  }}>
                    <FileText size={26} />
                  </div>
                  <h3 style={{ margin: '0 0 6px 0', fontSize: '1.05rem', color: '#0f172a', fontWeight: 700 }}>
                    {isDe ? 'Keine Dokumente gefunden' : 'No documents found'}
                  </h3>
                  <p style={{ margin: 0, fontSize: '0.875rem', color: '#64748b' }}>
                    {searchQuery
                      ? (isDe ? 'Kein Treffer für diese Suchanfrage. Versuchen Sie einen anderen Begriff.' : 'No match found for this search. Try a different query.')
                      : (isDe ? 'Klicken Sie auf eine der Kacheln oben oder auf „Datei hochladen“, um Belege einzureichen.' : 'Click any of the cards above or "Upload Document" to submit files.')}
                  </p>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {filteredDocuments.map((doc) => {
                    const isApproved = doc.status === 'APPROVED' || doc.status === 'EXPORTED';
                    const isAttention = doc.status === 'NEEDS_ATTENTION' || doc.status === 'READY_FOR_REVIEW';
                    const isPdf = (doc.mime_type || '').includes('pdf') || doc.original_filename.toLowerCase().endsWith('.pdf');
                    const cleanSupplier = cleanSupplierName(doc.extracted_data?.supplier_name);
                    const folderBadge = getFolderBadgeLabel(doc);
                    const bookingsCount =
                      typeof doc.extracted_data?.real_booking_count === 'number'
                        ? doc.extracted_data.real_booking_count
                        : (doc.extracted_data?.bookings?.length ?? 0);
                    const matchedCount = doc.extracted_data?.matched_booking_count ?? 0;
                    const skrCode = doc.extracted_data?.skr03_account_code;

                    return (
                      <div
                        key={doc.id}
                        className="fintax-doc-row"
                        style={{
                          background: '#ffffff',
                          borderRadius: 12,
                          border: '1px solid #e2e8f0',
                          padding: '14px 18px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 16,
                          transition: 'all 0.15s ease',
                          boxShadow: '0 1px 2px rgba(15,23,42,0.02)',
                        }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.borderColor = '#cbd5e1';
                          e.currentTarget.style.boxShadow = '0 4px 12px rgba(15,23,42,0.05)';
                          e.currentTarget.style.background = '#fafbfc';
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.borderColor = '#e2e8f0';
                          e.currentTarget.style.boxShadow = '0 1px 2px rgba(15,23,42,0.02)';
                          e.currentTarget.style.background = '#ffffff';
                        }}
                      >
                        {/* 1. DOCUMENT INFO & CLEAN PARTNER */}
                        <div className="fintax-doc-info" style={{ display: 'flex', alignItems: 'center', gap: 14, minWidth: 0, flex: '1 1 320px' }}>
                          <div
                            style={{
                              width: 42,
                              height: 42,
                              borderRadius: 10,
                              background: isPdf ? '#fee2e2' : '#e0f2fe',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              color: isPdf ? '#dc2626' : '#0284c7',
                              flexShrink: 0,
                              border: `1px solid ${isPdf ? '#fecdd3' : '#bae6fd'}`,
                            }}
                          >
                            <FileText size={20} />
                          </div>

                          <div style={{ minWidth: 0, flex: 1 }}>
                            {/* Primary Document Filename */}
                            <div
                              title={doc.original_filename}
                              style={{
                                fontWeight: 700,
                                color: '#0f172a',
                                fontSize: '0.9rem',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {doc.original_filename}
                            </div>

                            {/* Clean Partner / Bank Line */}
                            <div
                              style={{
                                fontSize: '0.8rem',
                                color: '#475569',
                                fontWeight: 600,
                                marginTop: 2,
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                                display: 'flex',
                                alignItems: 'center',
                                gap: 8,
                              }}
                            >
                              <span>{cleanSupplier}</span>
                              {doc.extracted_data?.invoice_number && (
                                <span style={{ color: '#94a3b8', fontSize: '0.74rem', fontWeight: 500 }}>
                                  (Ref: {doc.extracted_data.invoice_number})
                                </span>
                              )}
                            </div>

                            {/* Meta subtitle: Size & Date */}
                            <div style={{ fontSize: '0.72rem', color: '#94a3b8', marginTop: 3, display: 'flex', alignItems: 'center', gap: 6 }}>
                              <span>{formatFileSize(doc.size_bytes)}</span>
                              <span>•</span>
                              <span>
                                {doc.extracted_data?.invoice_date
                                  ? `${isDe ? 'Belegdatum' : 'Doc Date'}: ${formatGermanDate(doc.extracted_data.invoice_date)}`
                                  : (doc.uploaded_at ? new Date(doc.uploaded_at).toLocaleDateString('de-DE') : 'Heute')}
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* 2. VAULT & SKR03 PILLS (NO WRAP) */}
                        <div className="fintax-doc-pills" style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                          {/* Payment Channel Badge (Requirement 4) */}
                          {(() => {
                            const rawCh = doc.paymentChannel || (
                              doc.uploadSlot === 'Kontoauszug' ? 'statement' :
                                doc.uploadSlot === 'Bankbelege' ? 'bank' :
                                  doc.uploadSlot === 'Kassebelege' ? 'kasse' :
                                    /kontoauszug|1200[-_ ]?bank/i.test(doc.original_filename || '') ? 'statement' :
                                      /kasse/i.test(doc.original_filename || '') ? 'kasse' :
                                        /bankbeleg/i.test(doc.original_filename || '') ? 'bank' :
                                          'unknown'
                            );
                            const badgeMap: Record<string, { label: string; bg: string; color: string; border: string; icon: string }> = {
                              statement: { label: 'Kontoauszug', bg: '#eff6ff', color: '#1d4ed8', border: '#bfdbfe', icon: '🏛️' },
                              bank: { label: 'Bank', bg: '#ecfdf5', color: '#047857', border: '#a7f3d0', icon: '💳' },
                              kasse: { label: 'Kasse', bg: '#fffbeb', color: '#b45309', border: '#fde68a', icon: '🪙' },
                              unknown: { label: 'Sonstiges', bg: '#f8fafc', color: '#475569', border: '#cbd5e1', icon: '📄' },
                            };
                            const cfg = badgeMap[rawCh] || badgeMap.unknown;
                            return (
                              <span
                                style={{
                                  fontSize: '0.74rem',
                                  fontWeight: 700,
                                  color: cfg.color,
                                  background: cfg.bg,
                                  border: `1px solid ${cfg.border}`,
                                  padding: '4px 9px',
                                  borderRadius: 6,
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 5,
                                  whiteSpace: 'nowrap',
                                }}
                                title={`Zahlungsweg: ${cfg.label}`}
                              >
                                <span>{cfg.icon}</span>
                                <span>{cfg.label}</span>
                              </span>
                            );
                          })()}

                          <span
                            style={{
                              fontSize: '0.74rem',
                              fontWeight: 600,
                              color: '#0369a1',
                              background: '#f0f9ff',
                              border: '1px solid #bae6fd',
                              padding: '4px 10px',
                              borderRadius: 6,
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 5,
                              whiteSpace: 'nowrap',
                            }}
                          >
                            📁 {folderBadge}
                          </span>

                          {(skrCode || typeof doc.extracted_data?.real_booking_count === 'number') && (
                            <span
                              style={{
                                fontSize: '0.74rem',
                                fontWeight: 600,
                                color: '#15803d',
                                background: '#f0fdf4',
                                border: '1px solid #bbf7d0',
                                padding: '4px 10px',
                                borderRadius: 6,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 5,
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {bookingsCount > 0 ? (
                                <>
                                  ✓ SKR03: {skrCode || '—'} • {bookingsCount}{' '}
                                  {isDe
                                    ? bookingsCount === 1 ? 'Buchung' : 'Buchungen'
                                    : bookingsCount === 1 ? 'Booking' : 'Bookings'}
                                </>
                              ) : matchedCount > 0 ? (
                                <>
                                  ✓{' '}
                                  {isDe
                                    ? `0 Buchungen (${matchedCount} Bank zugeordnet)`
                                    : `0 Bookings (${matchedCount} matched to Bank)`}
                                </>
                              ) : (
                                <>
                                  SKR03: {skrCode || '—'} • 0 {isDe ? 'Buchungen' : 'Bookings'}
                                </>
                              )}
                            </span>
                          )}
                        </div>

                        {/* 3. AMOUNT & STATUS PILL */}
                        <div className="fintax-doc-amount" style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', minWidth: 140, flexShrink: 0 }}>
                          <div
                            style={{
                              fontWeight: 800,
                              color: '#0f172a',
                              fontSize: '1rem',
                              fontVariantNumeric: 'tabular-nums',
                              letterSpacing: '-0.01em',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {doc.extracted_data?.total_amount ? formatEuro(doc.extracted_data.total_amount) : '—'}
                          </div>
                          <div style={{ marginTop: 4 }}>
                            <span
                              style={{
                                padding: '3px 9px',
                                borderRadius: 999,
                                fontSize: '0.72rem',
                                fontWeight: 700,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 5,
                                background: isApproved ? '#ecfdf5' : isAttention ? '#fffbeb' : '#eff6ff',
                                color: isApproved ? '#047857' : isAttention ? '#b45309' : '#1d4ed8',
                                border: `1px solid ${isApproved ? '#a7f3d0' : isAttention ? '#fde68a' : '#bfdbfe'}`,
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {isApproved && <CheckCircle2 size={12} color="#059669" />}
                              {isAttention && <Clock size={12} color="#d97706" />}
                              {!isApproved && !isAttention && <Clock size={12} color="#2563eb" />}
                              <span>
                                {isApproved
                                  ? (isDe ? 'Freigegeben' : 'Approved')
                                  : isAttention
                                    ? (isDe ? 'In Prüfung' : 'Needs Review')
                                    : (isDe ? 'Verarbeitet' : 'Processing')}
                              </span>
                            </span>
                          </div>
                        </div>

                        {/* 4. ACTIONS (EXCEL PREVIEW / REVIEW / VIEW) */}
                        <div className="fintax-doc-actions" style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                          {(doc.category === '01_FiBu' || doc.extracted_data?.skr03_account_code) && (
                            <>
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    const base = (doc.original_filename || 'SKR03').replace(/\.[^.]+$/, '');
                                    await downloadAuthenticatedFile(
                                      `${API_BASE}/documents/${doc.id}/skr03-xlsx`,
                                      `${base}_VORSCHAU.xlsx`
                                    );
                                  } catch (err: any) {
                                    error(err?.message || (isDe ? 'Excel-Vorschau fehlgeschlagen.' : 'Excel preview download failed.'));
                                  }
                                }}
                                title={isDe ? 'Nur Lese-Vorschau (_VORSCHAU) – kein DATEV-Import' : 'Read-only preview (_VORSCHAU) – not for DATEV import'}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 5,
                                  color: '#15803d',
                                  fontWeight: 600,
                                  fontSize: '0.75rem',
                                  background: '#f0fdf4',
                                  padding: '7px 11px',
                                  borderRadius: 8,
                                  border: '1px solid #bbf7d0',
                                  cursor: 'pointer',
                                  transition: 'all 0.15s ease',
                                  whiteSpace: 'nowrap',
                                }}
                                onMouseEnter={(e) => { e.currentTarget.style.background = '#dcfce7'; }}
                                onMouseLeave={(e) => { e.currentTarget.style.background = '#f0fdf4'; }}
                              >
                                <FileSpreadsheet size={13} />
                                <span>{isDe ? 'Excel (Vorschau)' : 'Excel (Preview)'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => openReviewForDoc(doc.id)}
                                title={isDe ? 'DATEV-Prüfbericht & Freigabe' : 'DATEV Review Gate & Approval'}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 5,
                                  color: doc.extracted_data?.review_blocked ? '#dc2626' : '#0284c7',
                                  fontWeight: 600,
                                  fontSize: '0.75rem',
                                  background: doc.extracted_data?.review_blocked ? '#fef2f2' : '#f0f9ff',
                                  padding: '7px 11px',
                                  borderRadius: 8,
                                  border: doc.extracted_data?.review_blocked ? '1px solid #fecaca' : '1px solid #bae6fd',
                                  cursor: 'pointer',
                                  transition: 'all 0.15s ease',
                                  whiteSpace: 'nowrap',
                                }}
                                onMouseEnter={(e) => { e.currentTarget.style.background = doc.extracted_data?.review_blocked ? '#fee2e2' : '#e0f2fe'; }}
                                onMouseLeave={(e) => { e.currentTarget.style.background = doc.extracted_data?.review_blocked ? '#fef2f2' : '#f0f9ff'; }}
                              >
                                <ShieldCheck size={13} />
                                <span>{doc.extracted_data?.review_blocked ? (isDe ? '⚠️ Prüfen' : '⚠️ Review') : (isDe ? 'Prüfbericht' : 'Review')}</span>
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await openAuthenticatedFileInNewTab(`${API_BASE}/documents/${doc.id}/file`);
                              } catch (err: any) {
                                error(err?.message || (isDe ? 'Dokument konnte nicht geöffnet werden.' : 'Could not open document.'));
                              }
                            }}
                            title={isDe ? 'Originaldokument ansehen' : 'View original file'}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 5,
                              color: '#2563eb',
                              fontWeight: 600,
                              fontSize: '0.75rem',
                              background: '#eff6ff',
                              padding: '7px 12px',
                              borderRadius: 8,
                              border: '1px solid #bfdbfe',
                              cursor: 'pointer',
                              transition: 'all 0.15s ease',
                              whiteSpace: 'nowrap',
                            }}
                            onMouseEnter={(e) => { e.currentTarget.style.background = '#dbeafe'; }}
                            onMouseLeave={(e) => { e.currentTarget.style.background = '#eff6ff'; }}
                          >
                            <Eye size={13} />
                            <span>{isDe ? 'Ansehen' : 'View'}</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ── TAB CONTENT 2: MONTHLY TASKS CHECKLIST (DEDICATED VIEW) ── */}
        {activeInternalTab === 'TASKS' && (
          <div>
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 20,
              flexWrap: 'wrap',
              gap: 12,
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <button
                  type="button"
                  onClick={() => {
                    setActiveInternalTab('OVERVIEW');
                    if (onTabChange) onTabChange('OVERVIEW');
                  }}
                  style={{
                    background: '#ffffff',
                    border: '1.5px solid #e2e8f0',
                    borderRadius: 10,
                    padding: '8px 16px',
                    fontSize: '0.85rem',
                    fontWeight: 700,
                    color: '#0f172a',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 8,
                    boxShadow: '0 1px 3px rgba(15,23,42,0.04)',
                  }}
                >
                  ← {isDe ? 'Zurück zur Übersicht' : 'Back to Dashboard'}
                </button>
                <span style={{ color: '#cbd5e1' }}>/</span>
                <span style={{ color: '#0f172a', fontWeight: 800, fontSize: '0.95rem' }}>
                  {isDe ? 'Monatliche Kanzlei-Anforderungen' : 'Monthly Tasks & Deadlines'}
                </span>
              </div>
            </div>

            <div style={{
              background: '#ffffff',
              borderRadius: 18,
              border: '1px solid #e2e8f0',
              padding: '24px 28px',
              boxShadow: '0 4px 20px -2px rgba(15, 23, 42, 0.04)',
            }}>
              <div style={{ marginBottom: 16 }}>
                <h3 style={{ margin: '0 0 4px 0', fontSize: '1.1rem', fontWeight: 700, color: '#0b1a30' }}>
                  {isDe ? 'Monatliche Kanzlei-Anforderungen' : 'Monthly Advisor Requests & Deadlines'}
                </h3>
                <p style={{ margin: 0, fontSize: '0.85rem', color: '#64748b' }}>
                  {isDe ? 'Bitte erledigen Sie diese offenen Punkte rechtzeitig vor dem Monatsabschluss.' : 'Please resolve pending items before monthly book closing.'}
                </p>
              </div>

              <div style={{ display: 'grid', gap: 10 }}>
                {tasks.map((task) => (
                  <div
                    key={task.id}
                    onClick={() => toggleTask(task.id)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '14px 18px',
                      borderRadius: 10,
                      border: '1px solid',
                      borderColor: task.done ? '#e2e8f0' : '#fed7aa',
                      background: task.done ? '#f8fafc' : '#fffaf5',
                      cursor: 'pointer',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                      <input
                        type="checkbox"
                        checked={task.done}
                        onChange={() => { }}
                        style={{ width: 18, height: 18, accentColor: '#2563eb', cursor: 'pointer' }}
                      />
                      <div>
                        <div style={{
                          fontWeight: 700,
                          fontSize: '0.92rem',
                          color: task.done ? '#94a3b8' : '#0f172a',
                          textDecoration: task.done ? 'line-through' : 'none',
                        }}>
                          {task.title}
                        </div>
                        <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: 2 }}>
                          {isDe ? 'Fällig bis:' : 'Due date:'} {task.due} · {task.category}
                        </div>
                      </div>
                    </div>

                    <div>
                      <span style={{
                        fontSize: '0.75rem',
                        fontWeight: 700,
                        padding: '4px 10px',
                        borderRadius: 999,
                        background: task.done ? '#dcfce7' : '#fef3c7',
                        color: task.done ? '#15803d' : '#b45309',
                      }}>
                        {task.done ? (isDe ? '✓ Erledigt' : '✓ Completed') : (isDe ? 'Ausstehend' : 'Pending')}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* ── TAB CONTENT 3: PAYROLL & PAYSLIPS (DEDICATED VIEW) ── */}
        {activeInternalTab === 'PAYROLL' && (
          <div>
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 20,
              flexWrap: 'wrap',
              gap: 12,
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <button
                  type="button"
                  onClick={() => {
                    setActiveInternalTab('OVERVIEW');
                    if (onTabChange) onTabChange('OVERVIEW');
                  }}
                  style={{
                    background: '#ffffff',
                    border: '1.5px solid #e2e8f0',
                    borderRadius: 10,
                    padding: '8px 16px',
                    fontSize: '0.85rem',
                    fontWeight: 700,
                    color: '#0f172a',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 8,
                    boxShadow: '0 1px 3px rgba(15,23,42,0.04)',
                  }}
                >
                  ← {isDe ? 'Zurück zur Übersicht' : 'Back to Dashboard'}
                </button>
                <span style={{ color: '#cbd5e1' }}>/</span>
                <span style={{ color: '#0f172a', fontWeight: 800, fontSize: '0.95rem' }}>
                  {isDe ? 'Lohnabrechnungen & Mitarbeiter-Daten' : 'Monthly Payslips & Team Submissions'}
                </span>
              </div>
            </div>

            <div style={{
              background: '#ffffff',
              borderRadius: 18,
              border: '1px solid #e2e8f0',
              padding: '24px 28px',
              boxShadow: '0 4px 20px -2px rgba(15, 23, 42, 0.04)',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 18 }}>
                <div>
                  <h3 style={{ margin: '0 0 4px 0', fontSize: '1.1rem', fontWeight: 700, color: '#0b1a30' }}>
                    {isDe ? 'Lohnabrechnungen & Mitarbeiter-Daten' : 'Monthly Payslips & Team Submissions'}
                  </h3>
                  <p style={{ margin: 0, fontSize: '0.85rem', color: '#64748b' }}>
                    {isDe ? 'Verwalten Sie Stundennachweise, Krankmeldungen und fertige Gehaltsabrechnungen.' : 'Access payroll submissions, timesheets, and issued payslips archive.'}
                  </p>
                </div>
                <button
                  onClick={() => openModal('PAYROLL')}
                  style={{
                    background: '#0284c7',
                    color: '#ffffff',
                    border: 'none',
                    borderRadius: 8,
                    padding: '8px 16px',
                    fontSize: '0.8125rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  + {isDe ? 'Lohnunterlagen einreichen' : 'Submit Payroll Docs'}
                </button>
              </div>

              {payslips.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '36px 20px', color: '#64748b', background: '#f8fafc', borderRadius: 10 }}>
                  <p style={{ margin: 0, fontSize: '0.9rem' }}>
                    {isDe ? 'Noch keine Gehaltsabrechnungen für diesen Zeitraum vorhanden.' : 'No issued payslips published yet for this period.'}
                  </p>
                </div>
              ) : (
                <div style={{ display: 'grid', gap: 10 }}>
                  {payslips.map((p) => (
                    <div
                      key={p.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '14px 18px',
                        background: '#f8fafc',
                        borderRadius: 10,
                        border: '1px solid #e2e8f0',
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 700, color: '#0f172a', fontSize: '0.92rem' }}>
                          {p.employee_name} — {p.period}
                        </div>
                        <div style={{ fontSize: '0.8rem', color: '#64748b', marginTop: 3 }}>
                          {isDe ? 'Nettogehalt' : 'Net Salary'}: <strong style={{ color: '#0f172a' }}>{p.net_salary} €</strong> ({isDe ? 'Brutto' : 'Gross'}: {p.gross_salary} €)
                        </div>
                      </div>
                      <span style={{
                        background: '#dcfce7',
                        color: '#15803d',
                        fontWeight: 700,
                        fontSize: '0.75rem',
                        padding: '4px 10px',
                        borderRadius: 999,
                      }}>
                        ✓ {isDe ? 'Bereitgestellt' : 'Published'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ── TAB CONTENT 4: FILE EXPLORER (DEDICATED VIEW) ── */}
        {activeInternalTab === 'VAULT' && (
          <div>
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 20,
              flexWrap: 'wrap',
              gap: 12,
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <button
                  type="button"
                  onClick={() => {
                    setActiveInternalTab('OVERVIEW');
                    if (onTabChange) onTabChange('OVERVIEW');
                  }}
                  style={{
                    background: '#ffffff',
                    border: '1.5px solid #e2e8f0',
                    borderRadius: 10,
                    padding: '8px 16px',
                    fontSize: '0.85rem',
                    fontWeight: 700,
                    color: '#0f172a',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 8,
                    boxShadow: '0 1px 3px rgba(15,23,42,0.04)',
                  }}
                >
                  ← {isDe ? 'Zurück zur Übersicht' : 'Back to Dashboard'}
                </button>
                <span style={{ color: '#cbd5e1' }}>/</span>
                <span style={{ color: '#0f172a', fontWeight: 800, fontSize: '0.95rem' }}>
                  {isDe ? 'Kanzlei-Archiv (00-03 Struktur)' : 'Client Vault (00-03 Structure)'}
                </span>
              </div>
            </div>

            <div style={{
              background: '#ffffff',
              borderRadius: 18,
              border: '1px solid #e2e8f0',
              padding: '24px 28px',
              boxShadow: '0 4px 20px -2px rgba(15, 23, 42, 0.04)',
            }}>
              <div style={{ marginBottom: 16 }}>
                <h3 style={{ margin: '0 0 4px 0', fontSize: '1.1rem', fontWeight: 700, color: '#0b1a30' }}>
                  {isDe ? 'Shared with me > _INBOX > 01_Clients' : 'Shared with me > _INBOX > 01_Clients'}
                </h3>
                <p style={{ margin: 0, fontSize: '0.85rem', color: '#64748b' }}>
                  {isDe
                    ? '00_Correspondence - Schriftverkehr • 01_Financial Accounting – FiBu (Jahr / Monat / PDF & 00_CSV) • 02_Payrol - Lohn'
                    : '00_Correspondence - Schriftverkehr • 01_Financial Accounting – FiBu (Year / Month / PDF & 00_CSV) • 02_Payrol - Lohn'}
                </p>
              </div>
              <FileExplorer clientId={user?.name || user?.id || 'user_client_1'} lang={lang} />
            </div>
          </div>
        )}

        {/* ── TAB CONTENT 4b: CORRESPONDENCE INBOX (DEDICATED VIEW) ── */}
        {activeInternalTab === 'CORRESPONDENCE' && (
          <div style={{
            background: '#ffffff',
            borderRadius: 18,
            border: '1px solid #e2e8f0',
            padding: '24px 28px',
            boxShadow: '0 4px 20px -2px rgba(15, 23, 42, 0.04)',
          }}>
            <CorrespondenceWorkspace
              apiBase={API_BASE}
              lang={lang}
              clientId={user?.id || 'user_client_1'}
              clientName={user?.name}
              token={localStorage.getItem('fintax_auth_token')}
              mode="CLIENT"
              onError={(m) => error(m)}
              onSuccess={(m) => success(m)}
            />
          </div>
        )}

        {/* ── TAB CONTENT 5: FORMATION DOCUMENTS MANAGEMENT (DEDICATED VIEW) ── */}
        {activeInternalTab === 'FORMATION' && (
          <>
            <ClientCompanyDetailsPanel lang={lang} />
            <div style={{
              background: '#ffffff',
              borderRadius: 18,
              border: '1px solid #e2e8f0',
              padding: '24px 28px',
              boxShadow: '0 4px 20px -2px rgba(15, 23, 42, 0.04)',
            }}>
              {/* Header Banner */}
              <div
                style={{
                  background: 'linear-gradient(135deg, #0b1a30 0%, #1e293b 100%)',
                  borderRadius: 14,
                  padding: '24px 28px',
                  color: '#ffffff',
                  marginBottom: 24,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  boxShadow: '0 4px 20px rgba(11,26,48,0.15)',
                  border: '1px solid rgba(212,163,89,0.3)',
                  flexWrap: 'wrap',
                  gap: 16,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 16, maxWidth: 680 }}>
                  <div
                    style={{
                      background: 'rgba(212,163,89,0.15)',
                      border: '1px solid #dfb772',
                      borderRadius: 12,
                      padding: 12,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Building2 size={28} color="#dfb772" />
                  </div>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4 }}>
                      <h3 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 800, color: '#ffffff' }}>
                        {isDe ? 'Gründungsunterlagen & Stammdaten' : 'Formation Documents & Master Data'}
                      </h3>
                      <span
                        style={{
                          background: 'rgba(223,183,114,0.2)',
                          color: '#dfb772',
                          border: '1px solid #dfb772',
                          borderRadius: 999,
                          fontSize: '0.7rem',
                          fontWeight: 700,
                          padding: '2px 8px',
                        }}
                      >
                        00_Stammdaten
                      </span>
                    </div>
                    <p style={{ margin: 0, fontSize: '0.875rem', color: '#94a3b8', lineHeight: 1.5 }}>
                      {isDe
                        ? 'Einmalige Erfassung aller rechtlichen Gründungsdokumente vor Kanzleiaufnahme. Sie können hier jederzeit Ihre Unterlagen einsehen, umbenennen oder löschen.'
                        : 'One-time onboarding documents required prior to account activation. Upload, review, edit names or delete documents anytime.'}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => openModal('FORMATION')}
                  style={{
                    background: 'linear-gradient(135deg, #dfb772 0%, #c99846 100%)',
                    color: '#0b1a30',
                    border: 'none',
                    borderRadius: 10,
                    padding: '12px 20px',
                    fontSize: '0.9rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    boxShadow: '0 4px 12px rgba(223,183,114,0.3)',
                    transition: 'all 0.15s ease',
                  }}
                >
                  <Upload size={16} />
                  <span>{isDe ? '+ Unterlagen hochladen' : '+ Upload Formation Doc'}</span>
                </button>
              </div>

              {/* Status & Pillars Overview */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
                  gap: 12,
                  marginBottom: 24,
                }}
              >
                {[
                  { key: 'hr', name: isDe ? 'Handelsregisterauszug' : 'Commercial Register', desc: isDe ? 'Notarielle Eintragung' : 'Certified register extract' },
                  { key: 'gewerbe', name: isDe ? 'Gewerbeanmeldung' : 'Trade Registration', desc: isDe ? 'Gewerbeamt Formular GewA1' : 'Official GewA1 filing' },
                  { key: 'vertrag', name: isDe ? 'Gesellschaftsvertrag' : 'Articles of Association', desc: isDe ? 'Satzung / Gründungsvertrag' : 'Company bylaws / agreement' },
                  { key: 'id', name: isDe ? 'Personalausweis / Pass' : 'Founder ID / Passport', desc: isDe ? 'Geschäftsführer Legitimation' : 'Managing Director ID' },
                  { key: 'steuernummer', name: isDe ? 'Steuernummer-Bescheid' : 'Tax ID Notice', desc: isDe ? 'Finanzamt Erfassungsbogen' : 'Tax authority letter' },
                ].map((pillar) => {
                  const hasDoc = formationDocs.some((d) => {
                    const text = `${d.original_filename} ${(d.sub_types || []).join(' ')} ${d.staff_notes || ''}`.toLowerCase();
                    return text.includes(pillar.key);
                  });
                  return (
                    <div
                      key={pillar.key}
                      style={{
                        background: '#ffffff',
                        border: hasDoc ? '1px solid #86efac' : '1px solid #e2e8f0',
                        borderRadius: 10,
                        padding: '14px 16px',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                      }}
                    >
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                          <span style={{ fontSize: '0.85rem', fontWeight: 700, color: '#0f172a' }}>{pillar.name}</span>
                          {hasDoc ? (
                            <span style={{ color: '#15803d', fontSize: '0.75rem', fontWeight: 700, background: '#dcfce7', padding: '2px 6px', borderRadius: 6 }}>
                              ✓ {isDe ? 'Vorhanden' : 'Uploaded'}
                            </span>
                          ) : (
                            <span style={{ color: '#64748b', fontSize: '0.75rem', fontWeight: 600, background: '#f1f5f9', padding: '2px 6px', borderRadius: 6 }}>
                              {isDe ? 'Offen' : 'Pending'}
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: '0.75rem', color: '#64748b' }}>{pillar.desc}</div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Documents List Card */}
              <div
                style={{
                  background: '#ffffff',
                  border: '1px solid #e2e8f0',
                  borderRadius: 16,
                  padding: 26,
                  boxShadow: '0 2px 10px rgba(0,0,0,0.04)',
                }}
              >
                {/* Header Row */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: 20,
                    paddingBottom: 16,
                    borderBottom: '1px solid #f1f5f9',
                    flexWrap: 'wrap',
                    gap: 12,
                  }}
                >
                  <div>
                    <h4 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: '#0f172a', letterSpacing: '-0.2px' }}>
                      {isDe ? 'Hochgeladene Gründungsakten' : 'Uploaded Formation Files'} ({allFormationDocs.length})
                    </h4>
                    <p style={{ margin: '4px 0 0 0', fontSize: '0.82rem', color: '#64748b' }}>
                      {isDe
                        ? 'Gespeichert in PostgreSQL und Google Drive unter „Correspondence / Company Formation“.'
                        : 'Saved to PostgreSQL database and Google Drive under "Correspondence / Company Formation".'}
                    </p>
                  </div>

                  <span
                    style={{
                      background: '#f8fafc',
                      color: '#475569',
                      border: '1px solid #e2e8f0',
                      borderRadius: 8,
                      padding: '6px 12px',
                      fontSize: '0.8rem',
                      fontWeight: 600,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                    }}
                  >
                    <ShieldCheck size={14} color="#15803d" />
                    {isDe ? 'Revisionssicher archiviert' : 'Vault Synchronized'}
                  </span>
                </div>

                {/* AI Expiry Status Banner */}
                {(() => {
                  const expiredList = allFormationDocs.filter((d) => getDocExpiryInfo(d)?.status === 'EXPIRED');
                  const expiringSoonList = allFormationDocs.filter((d) => getDocExpiryInfo(d)?.status === 'EXPIRING_SOON');

                  if (expiredList.length === 0 && expiringSoonList.length === 0) return null;

                  return (
                    <div style={{ marginBottom: 20, display: 'grid', gap: 10 }}>
                      {expiredList.length > 0 && (
                        <div
                          style={{
                            background: '#fef2f2',
                            border: '1.5px solid #f87171',
                            borderRadius: 12,
                            padding: '14px 18px',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 14,
                            color: '#991b1b',
                            boxShadow: '0 2px 6px rgba(239,68,68,0.06)',
                          }}
                        >
                          <AlertCircle size={24} color="#dc2626" style={{ flexShrink: 0 }} />
                          <div style={{ fontSize: '0.88rem' }}>
                            <strong>{isDe ? '⚠️ Achtung: Abgelaufene Unterlagen erfordern Erneuerung!' : '⚠️ Attention: Expired Documents Detected!'}</strong>
                            <div style={{ marginTop: 3, color: '#7f1d1d', fontSize: '0.82rem', lineHeight: 1.45 }}>
                              {isDe
                                ? `${expiredList.map((d) => `„${d.original_filename}“ (abgelaufen am ${getDocExpiryInfo(d)?.formatted_date})`).join(', ')} — Bitte aktualisieren Sie diese Unterlagen zeitnah über „Ersetzen“.`
                                : `${expiredList.map((d) => `"${d.original_filename}" (expired on ${getDocExpiryInfo(d)?.formatted_date})`).join(', ')} — Please upload an updated replacement via "Edit".`}
                            </div>
                          </div>
                        </div>
                      )}

                      {expiringSoonList.length > 0 && (
                        <div
                          style={{
                            background: '#fffbeb',
                            border: '1.5px solid #fbbf24',
                            borderRadius: 12,
                            padding: '14px 18px',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 14,
                            color: '#92400e',
                          }}
                        >
                          <Clock size={24} color="#d97706" style={{ flexShrink: 0 }} />
                          <div style={{ fontSize: '0.88rem' }}>
                            <strong>{isDe ? 'Gültigkeitsfrist beachten:' : 'Upcoming Expiration Notice:'}</strong>
                            <div style={{ marginTop: 3, color: '#78350f', fontSize: '0.82rem' }}>
                              {isDe
                                ? `${expiringSoonList.map((d) => `„${d.original_filename}“ läuft am ${getDocExpiryInfo(d)?.formatted_date} ab (noch ${getDocExpiryInfo(d)?.days_until_expiry} Tage)`).join(', ')}`
                                : `${expiringSoonList.map((d) => `"${d.original_filename}" expires on ${getDocExpiryInfo(d)?.formatted_date} (${getDocExpiryInfo(d)?.days_until_expiry} days remaining)`).join(', ')}`}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Search Bar & Filter Chips */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 14, marginBottom: 20, flexWrap: 'wrap' }}>
                  {/* Search Input */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      background: '#f8fafc',
                      border: '1px solid #cbd5e1',
                      borderRadius: 10,
                      padding: '9px 14px',
                      maxWidth: 380,
                      flex: 1,
                      minWidth: 240,
                    }}
                  >
                    <Search size={16} color="#64748b" />
                    <input
                      type="text"
                      placeholder={isDe ? 'Dokumente oder Notizen durchsuchen...' : 'Search documents or notes...'}
                      value={formationSearch}
                      onChange={(e) => setFormationSearch(e.target.value)}
                      style={{
                        border: 'none',
                        outline: 'none',
                        background: 'transparent',
                        fontSize: '0.86rem',
                        width: '100%',
                        color: '#0f172a',
                      }}
                    />
                    {formationSearch && (
                      <button
                        type="button"
                        onClick={() => setFormationSearch('')}
                        style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 0, color: '#94a3b8' }}
                      >
                        <X size={14} />
                      </button>
                    )}
                  </div>

                  {/* Filter Pills */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={() => setFormationFilter('ALL')}
                      style={{
                        padding: '6px 12px',
                        borderRadius: 8,
                        fontSize: '0.78rem',
                        fontWeight: 700,
                        border: '1px solid',
                        borderColor: formationFilter === 'ALL' ? '#0b1a30' : '#e2e8f0',
                        background: formationFilter === 'ALL' ? '#0b1a30' : '#ffffff',
                        color: formationFilter === 'ALL' ? '#ffffff' : '#475569',
                        cursor: 'pointer',
                        transition: 'all 0.15s ease',
                      }}
                    >
                      {isDe ? 'Alle' : 'All'} ({allFormationDocs.length})
                    </button>

                    <button
                      type="button"
                      onClick={() => setFormationFilter('VALID')}
                      style={{
                        padding: '6px 12px',
                        borderRadius: 8,
                        fontSize: '0.78rem',
                        fontWeight: 700,
                        border: '1px solid',
                        borderColor: formationFilter === 'VALID' ? '#10b981' : '#bbf7d0',
                        background: formationFilter === 'VALID' ? '#ecfdf5' : '#ffffff',
                        color: '#065f46',
                        cursor: 'pointer',
                        transition: 'all 0.15s ease',
                      }}
                    >
                      🟢 {isDe ? 'Gültig' : 'Valid'} ({validFormationDocs.length})
                    </button>

                    {expiringSoonFormationDocs.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setFormationFilter('EXPIRING')}
                        style={{
                          padding: '6px 12px',
                          borderRadius: 8,
                          fontSize: '0.78rem',
                          fontWeight: 700,
                          border: '1px solid',
                          borderColor: formationFilter === 'EXPIRING' ? '#f59e0b' : '#fde68a',
                          background: formationFilter === 'EXPIRING' ? '#fffbeb' : '#ffffff',
                          color: '#92400e',
                          cursor: 'pointer',
                          transition: 'all 0.15s ease',
                        }}
                      >
                        🟡 {isDe ? 'Läuft bald ab' : 'Expiring'} ({expiringSoonFormationDocs.length})
                      </button>
                    )}

                    {expiredFormationDocs.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setFormationFilter('EXPIRED')}
                        style={{
                          padding: '6px 12px',
                          borderRadius: 8,
                          fontSize: '0.78rem',
                          fontWeight: 700,
                          border: '1px solid',
                          borderColor: formationFilter === 'EXPIRED' ? '#ef4444' : '#fecaca',
                          background: formationFilter === 'EXPIRED' ? '#fef2f2' : '#ffffff',
                          color: '#991b1b',
                          cursor: 'pointer',
                          transition: 'all 0.15s ease',
                        }}
                      >
                        🔴 {isDe ? 'Abgelaufen' : 'Expired'} ({expiredFormationDocs.length})
                      </button>
                    )}
                  </div>
                </div>

                {/* Empty State */}
                {formationDocs.length === 0 ? (
                  <div
                    style={{
                      textAlign: 'center',
                      padding: '48px 20px',
                      background: '#f8fafc',
                      borderRadius: 14,
                      border: '2px dashed #cbd5e1',
                    }}
                  >
                    <Building2 size={42} color="#94a3b8" style={{ marginBottom: 12 }} />
                    <h5 style={{ margin: '0 0 6px 0', fontSize: '1.05rem', fontWeight: 700, color: '#334155' }}>
                      {allFormationDocs.length === 0
                        ? (isDe ? 'Noch keine Gründungsunterlagen hinterlegt' : 'No formation documents uploaded yet')
                        : (isDe ? 'Keine Dokumente für diesen Filter gefunden' : 'No documents match the current filter')}
                    </h5>
                    <p style={{ margin: '0 auto 18px auto', maxWidth: 440, fontSize: '0.85rem', color: '#64748b' }}>
                      {allFormationDocs.length === 0
                        ? (isDe
                          ? 'Laden Sie Ausweis, Handelsregisterauszug, Gewerbeanmeldung oder Gesellschaftsvertrag hoch, um Ihr Mandantenprofil zu vervollständigen.'
                          : 'Upload your founder ID, trade register extract, trade permit, or company agreement to complete onboarding.')
                        : (isDe ? 'Bitte wählen Sie „Alle“ oder passen Sie Ihre Suche an.' : 'Please select "All" or adjust your search filter.')}
                    </p>
                    {allFormationDocs.length === 0 ? (
                      <button
                        type="button"
                        onClick={() => openModal('FORMATION')}
                        style={{
                          background: '#0b1a30',
                          color: '#ffffff',
                          border: 'none',
                          borderRadius: 10,
                          padding: '11px 20px',
                          fontSize: '0.86rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 8,
                        }}
                      >
                        <Upload size={15} />
                        <span>{isDe ? 'Jetzt Unterlagen einreichen' : 'Submit Formation Documents Now'}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => { setFormationFilter('ALL'); setFormationSearch(''); }}
                        style={{
                          background: '#ffffff',
                          color: '#0b1a30',
                          border: '1px solid #cbd5e1',
                          borderRadius: 8,
                          padding: '8px 16px',
                          fontSize: '0.82rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        {isDe ? 'Filter zurücksetzen' : 'Reset Filter'}
                      </button>
                    )}
                  </div>
                ) : (
                  /* Redesigned Document List Cards */
                  <div style={{ display: 'grid', gap: 14 }}>
                    {formationDocs.map((doc) => {
                      const dateVal = doc.uploaded_at || (doc as any).created_at;
                      const uploadDate = dateVal ? new Date(dateVal).toLocaleDateString(isDe ? 'de-DE' : 'en-US') : '—';
                      const sizeVal = doc.size_bytes || (doc as any).file_size;
                      const fileSizeKb = sizeVal ? `${Math.round(sizeVal / 1024)} KB` : '';
                      const isDeleting = deletingDocId === doc.id;
                      const expInfo = getDocExpiryInfo(doc);

                      const ext = (doc.original_filename || '').split('.').pop()?.toUpperCase() || 'FILE';
                      const isPdf = ext === 'PDF';
                      const isImg = ['PNG', 'JPG', 'JPEG', 'WEBP', 'GIF', 'BMP'].includes(ext);

                      const isExpired = expInfo?.status === 'EXPIRED';
                      const isExpiringSoon = expInfo?.status === 'EXPIRING_SOON';
                      const isValid = expInfo?.status === 'VALID';

                      const accentColor = isExpired ? '#ef4444' : isExpiringSoon ? '#f59e0b' : isValid ? '#10b981' : '#3b82f6';
                      const cardBg = isExpired ? '#fffbfa' : '#ffffff';

                      return (
                        <div
                          key={doc.id}
                          style={{
                            background: cardBg,
                            borderRadius: 14,
                            border: '1px solid',
                            borderColor: isExpired ? '#fca5a5' : isExpiringSoon ? '#fcd34d' : '#e2e8f0',
                            borderLeft: `5px solid ${accentColor}`,
                            boxShadow: isExpired
                              ? '0 4px 14px rgba(239, 68, 68, 0.08)'
                              : '0 2px 8px rgba(15, 23, 42, 0.04)',
                            padding: '20px 24px',
                            transition: 'all 0.2s cubic-bezier(0.4, 0, 0.2, 1)',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 12,
                          }}
                          onMouseEnter={(e) => {
                            e.currentTarget.style.transform = 'translateY(-2px)';
                            e.currentTarget.style.boxShadow = isExpired
                              ? '0 8px 22px rgba(239, 68, 68, 0.12)'
                              : '0 8px 20px rgba(15, 23, 42, 0.08)';
                          }}
                          onMouseLeave={(e) => {
                            e.currentTarget.style.transform = 'translateY(0)';
                            e.currentTarget.style.boxShadow = isExpired
                              ? '0 4px 14px rgba(239, 68, 68, 0.08)'
                              : '0 2px 8px rgba(15, 23, 42, 0.04)';
                          }}
                        >
                          {/* Top Row: File icon, details, and actions */}
                          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
                            {/* Left: Icon + File Details */}
                            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 16, flex: 1, minWidth: 280 }}>
                              {/* File Type Icon Badge (wrapped by expiry ring if the doc has an expiry date) */}
                              {(() => {
                                const ring = getExpiryRing(doc);
                                const iconBox = (
                                  <div
                                    style={{
                                      width: 48,
                                      height: 48,
                                      borderRadius: ring ? '50%' : 12,
                                      background: isPdf ? '#fee2e2' : isImg ? '#eff6ff' : '#f1f5f9',
                                      border: ring ? 'none' : `1.5px solid ${isPdf ? '#fca5a5' : isImg ? '#bfdbfe' : '#cbd5e1'}`,
                                      color: isPdf ? '#dc2626' : isImg ? '#2563eb' : '#475569',
                                      display: 'flex',
                                      flexDirection: 'column',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      flexShrink: 0,
                                    }}
                                  >
                                    {isImg ? <FileImage size={20} /> : <FileText size={20} />}
                                    <span style={{ fontSize: '0.55rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.4px', marginTop: 1 }}>
                                      {ext}
                                    </span>
                                  </div>
                                );
                                if (!ring) return iconBox;
                                const size = 64;
                                const sw = 5;
                                const r = (size - sw) / 2;
                                const c = 2 * Math.PI * r;
                                return (
                                  <div
                                    style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, flexShrink: 0 }}
                                    title={
                                      expInfo?.formatted_date
                                        ? `${isDe ? 'Ablaufdatum' : 'Expiry date'}: ${expInfo.formatted_date}${ring.daysLeft > 0 ? ` • ${ring.daysLeft} ${isDe ? 'Tage übrig' : 'days left'} (${ring.percent}%)` : ` • ${isDe ? 'Abgelaufen' : 'Expired'}`
                                        }`
                                        : undefined
                                    }
                                  >
                                    <div style={{ position: 'relative', width: size, height: size, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                      <svg width={size} height={size} style={{ position: 'absolute', inset: 0, transform: 'rotate(-90deg)' }}>
                                        <circle cx={size / 2} cy={size / 2} r={r} stroke={ring.track} strokeWidth={sw} fill="none" />
                                        <circle
                                          cx={size / 2}
                                          cy={size / 2}
                                          r={r}
                                          stroke={ring.color}
                                          strokeWidth={sw}
                                          fill="none"
                                          strokeLinecap="round"
                                          strokeDasharray={c}
                                          strokeDashoffset={c - (ring.percent / 100) * c}
                                          style={{ transition: 'stroke-dashoffset 0.8s ease' }}
                                        />
                                      </svg>
                                      {iconBox}
                                    </div>
                                    <span style={{ fontSize: '0.66rem', fontWeight: 800, color: ring.color, whiteSpace: 'nowrap' }}>
                                      {ring.label}
                                    </span>
                                  </div>
                                );
                              })()}

                              {/* Title & Metadata */}
                              <div style={{ flex: 1 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 6 }}>
                                  <span style={{ fontWeight: 800, color: '#0f172a', fontSize: '1rem', letterSpacing: '-0.2px' }}>
                                    {doc.original_filename}
                                  </span>

                                  {/* Status Pill: Active in Vault */}
                                  <span
                                    style={{
                                      background: '#f0fdf4',
                                      color: '#15803d',
                                      border: '1px solid #bbf7d0',
                                      borderRadius: 999,
                                      fontSize: '0.72rem',
                                      fontWeight: 700,
                                      padding: '3px 9px',
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: 4,
                                    }}
                                  >
                                    <CheckCircle2 size={12} />
                                    {isDe ? 'Im Tresor archiviert' : 'Archived in Vault'}
                                  </span>

                                  {/* AI Expiry Status Pill */}
                                  {expInfo ? (
                                    isExpired ? (
                                      <span
                                        style={{
                                          background: '#fee2e2',
                                          color: '#991b1b',
                                          border: '1px solid #f87171',
                                          borderRadius: 999,
                                          fontSize: '0.72rem',
                                          fontWeight: 800,
                                          padding: '3px 10px',
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: 5,
                                          boxShadow: '0 2px 4px rgba(239, 68, 68, 0.15)',
                                        }}
                                      >
                                        <AlertCircle size={13} color="#dc2626" />
                                        {isDe ? `Abgelaufen am ${expInfo.formatted_date}` : `Expired on ${expInfo.formatted_date}`}
                                      </span>
                                    ) : isExpiringSoon ? (
                                      <span
                                        style={{
                                          background: '#fef3c7',
                                          color: '#92400e',
                                          border: '1px solid #fbbf24',
                                          borderRadius: 999,
                                          fontSize: '0.72rem',
                                          fontWeight: 800,
                                          padding: '3px 10px',
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: 5,
                                        }}
                                      >
                                        <Clock size={13} color="#d97706" />
                                        {isDe ? `Läuft am ${expInfo.formatted_date} ab (${expInfo.days_until_expiry} Tage)` : `Expires on ${expInfo.formatted_date} (${expInfo.days_until_expiry}d left)`}
                                      </span>
                                    ) : isValid ? (
                                      <span
                                        style={{
                                          background: '#ecfdf5',
                                          color: '#065f46',
                                          border: '1px solid #a7f3d0',
                                          borderRadius: 999,
                                          fontSize: '0.72rem',
                                          fontWeight: 700,
                                          padding: '3px 10px',
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: 5,
                                        }}
                                      >
                                        <ShieldCheck size={13} color="#059669" />
                                        {isDe ? `Gültig bis ${expInfo.formatted_date}` : `Valid until ${expInfo.formatted_date}`}
                                      </span>
                                    ) : (
                                      <span
                                        style={{
                                          background: '#f1f5f9',
                                          color: '#334155',
                                          border: '1px solid #cbd5e1',
                                          borderRadius: 999,
                                          fontSize: '0.72rem',
                                          fontWeight: 700,
                                          padding: '3px 10px',
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: 5,
                                        }}
                                      >
                                        <FileText size={13} color="#64748b" />
                                        {isDe ? 'Dauergültiges Dokument' : 'Permanent Legal Document'}
                                      </span>
                                    )
                                  ) : (
                                    <span
                                      style={{
                                        background: '#f1f5f9',
                                        color: '#475569',
                                        border: '1px solid #cbd5e1',
                                        borderRadius: 999,
                                        fontSize: '0.72rem',
                                        fontWeight: 700,
                                        padding: '3px 10px',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: 5,
                                      }}
                                    >
                                      <FileText size={13} color="#64748b" />
                                      {isDe ? 'Kein Ablaufdatum erkannt (Dauergültig)' : 'No Expiry Date (Permanent)'}
                                    </span>
                                  )}
                                </div>

                                {/* Technical Metadata Row */}
                                <div style={{ display: 'flex', alignItems: 'center', gap: 14, fontSize: '0.8rem', color: '#64748b', flexWrap: 'wrap' }}>
                                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                    <Calendar size={13} color="#94a3b8" />
                                    {isDe ? 'Hochgeladen:' : 'Uploaded:'} <strong style={{ color: '#334155' }}>{uploadDate}</strong>
                                  </span>

                                  {fileSizeKb && (
                                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                      • <span>{fileSizeKb}</span>
                                    </span>
                                  )}

                                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#0369a1' }}>
                                    • 📁 Correspondence / Company Formation
                                  </span>
                                </div>

                                {/* Document Subtype Chips */}
                                {doc.sub_types && doc.sub_types.length > 0 && (
                                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                                    {doc.sub_types.map((st, i) => (
                                      <span
                                        key={i}
                                        style={{
                                          background: '#f8fafc',
                                          color: '#334155',
                                          borderRadius: 6,
                                          fontSize: '0.72rem',
                                          fontWeight: 600,
                                          padding: '3px 8px',
                                          border: '1px solid #e2e8f0',
                                        }}
                                      >
                                        {st}
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </div>

                            {/* Right: Modern Action Buttons Group */}
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                              {/* View / Download */}
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await openAuthenticatedFileInNewTab(`${API_BASE}/documents/${doc.id}/file`);
                                  } catch (err: any) {
                                    error(err?.message || (isDe ? 'Dokument konnte nicht geöffnet werden.' : 'Could not open document.'));
                                  }
                                }}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 6,
                                  padding: '8px 14px',
                                  borderRadius: 8,
                                  background: '#ffffff',
                                  border: '1.5px solid #cbd5e1',
                                  color: '#1e293b',
                                  fontSize: '0.82rem',
                                  fontWeight: 600,
                                  cursor: 'pointer',
                                  transition: 'all 0.15s ease',
                                }}
                                onMouseEnter={(e) => {
                                  e.currentTarget.style.background = '#f8fafc';
                                  e.currentTarget.style.borderColor = '#94a3b8';
                                }}
                                onMouseLeave={(e) => {
                                  e.currentTarget.style.background = '#ffffff';
                                  e.currentTarget.style.borderColor = '#cbd5e1';
                                }}
                              >
                                <Eye size={14} />
                                <span>{isDe ? 'Ansehen' : 'View'}</span>
                              </button>

                              {/* Edit / Replace */}
                              <button
                                type="button"
                                onClick={() => handleOpenEdit(doc)}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 6,
                                  padding: '8px 14px',
                                  borderRadius: 8,
                                  background: '#eff6ff',
                                  border: '1.5px solid #bfdbfe',
                                  color: '#1d4ed8',
                                  fontSize: '0.82rem',
                                  fontWeight: 700,
                                  cursor: 'pointer',
                                  transition: 'all 0.15s ease',
                                }}
                                onMouseEnter={(e) => {
                                  e.currentTarget.style.background = '#dbeafe';
                                }}
                                onMouseLeave={(e) => {
                                  e.currentTarget.style.background = '#eff6ff';
                                }}
                              >
                                <Pencil size={14} />
                                <span>{isDe ? 'Ersetzen' : 'Edit'}</span>
                              </button>

                              {/* Delete */}
                              <button
                                type="button"
                                onClick={() => handleDeleteDocument(doc.id, doc.original_filename)}
                                disabled={isDeleting}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 6,
                                  padding: '8px 14px',
                                  borderRadius: 8,
                                  background: '#fff1f2',
                                  border: '1.5px solid #fecdd3',
                                  color: '#dc2626',
                                  fontSize: '0.82rem',
                                  fontWeight: 700,
                                  cursor: isDeleting ? 'not-allowed' : 'pointer',
                                  opacity: isDeleting ? 0.6 : 1,
                                  transition: 'all 0.15s ease',
                                }}
                                onMouseEnter={(e) => {
                                  if (!isDeleting) e.currentTarget.style.background = '#fee2e2';
                                }}
                                onMouseLeave={(e) => {
                                  if (!isDeleting) e.currentTarget.style.background = '#fff1f2';
                                }}
                              >
                                <Trash2 size={14} />
                                <span>{isDeleting ? (isDe ? 'Löschen...' : 'Deleting...') : (isDe ? 'Löschen' : 'Delete')}</span>
                              </button>
                            </div>
                          </div>

                          {/* Bottom Block: AI Verification Insight Callout */}
                          {(doc.staff_notes || expInfo?.warning_message) && (
                            <div
                              style={{
                                marginTop: 4,
                                padding: '12px 16px',
                                borderRadius: 10,
                                background: isExpired ? '#fff1f2' : isExpiringSoon ? '#fffbeb' : '#f0fdf4',
                                border: '1px solid',
                                borderColor: isExpired ? '#fecdd3' : isExpiringSoon ? '#fef08a' : '#bbf7d0',
                                display: 'flex',
                                alignItems: 'flex-start',
                                gap: 12,
                              }}
                            >
                              <div style={{ marginTop: 2, flexShrink: 0 }}>
                                {isExpired ? (
                                  <AlertCircle size={17} color="#e11d48" />
                                ) : isExpiringSoon ? (
                                  <Clock size={17} color="#d97706" />
                                ) : (
                                  <Sparkles size={17} color="#16a34a" />
                                )}
                              </div>
                              <div style={{ flex: 1, fontSize: '0.84rem', lineHeight: 1.5 }}>
                                <div style={{ fontWeight: 800, color: isExpired ? '#9f1239' : isExpiringSoon ? '#92400e' : '#166534', marginBottom: 2 }}>
                                  {isDe ? 'KI-Dokumentenanalyse & Gültigkeitsprüfung:' : 'AI Document Inspection & Validity:'}
                                </div>
                                <div style={{ color: isExpired ? '#881337' : isExpiringSoon ? '#78350f' : '#14532d' }}>
                                  {(doc.staff_notes || expInfo?.warning_message || '').replace(/^"|"$/g, '')}
                                </div>
                                {isExpired && (
                                  <div style={{ marginTop: 6, fontSize: '0.8rem', fontWeight: 700, color: '#be123c' }}>
                                    ➔ {isDe ? 'Handlungsempfehlung: Bitte laden Sie ein aktuelles Dokument über „Ersetzen“ hoch, um Kanzleianforderungen zu erfüllen.' : 'Recommendation: Please upload an updated document via "Edit" to meet compliance requirements.'}
                                  </div>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </>
        )}

      </div>

      {/* ── 4. SUBMISSION MODALS (MATCHING CONCEPT SCREENSHOTS EXACTLY) ── */}
      {activeModal && currentConfig && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(11, 26, 48, 0.72)',
          backdropFilter: 'blur(5px)',
          zIndex: 1000,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 16,
        }}>
          <div style={{
            background: '#ffffff',
            borderRadius: 20,
            maxWidth: 780,
            width: '100%',
            maxHeight: '92vh',
            overflowY: 'auto',
            padding: '28px 34px',
            boxShadow: '0 24px 48px rgba(11,26,48,0.3)',
            animation: 'fadeIn 0.2s ease-out',
          }}>

            {/* Modal Header */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
              <h2 style={{ margin: 0, fontSize: '1.32rem', fontWeight: 700, color: '#0b1a30', fontFamily: 'Georgia, "Playfair Display", serif' }}>
                {currentConfig.title}
              </h2>
              <button
                onClick={closeModal}
                style={{
                  background: '#f1f5f9',
                  border: 'none',
                  fontSize: '0.85rem',
                  fontWeight: 700,
                  color: '#475569',
                  cursor: 'pointer',
                  padding: '6px 12px',
                  borderRadius: 8,
                }}
              >
                ✕ {isDe ? 'Schließen' : 'Close'}
              </button>
            </div>

            {/* 6-Step Automatic OCR + Ollama + SKR03 CSV Pipeline Banner for Financial Accounting */}
            {activeModal === 'ACCOUNTING' && (
              <div style={{
                background: 'linear-gradient(135deg, #eff6ff 0%, #f0fdf4 100%)',
                border: '1px solid #bfdbfe',
                borderRadius: 12,
                padding: '12px 16px',
                marginBottom: 18,
              }}>
                <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#1e40af', marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span>🤖 Automatic AI Accounting Pipeline (OCR ➔ Ollama ➔ SKR03 CSV ➔ Year/Month Folder)</span>
                </div>
                <div className="fintax-grid-3" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, fontSize: '0.74rem', color: '#334155' }}>
                  <div style={{ background: '#ffffff', padding: '6px 10px', borderRadius: 6, border: '1px solid #dbeafe' }}>
                    <strong>1.</strong> PDF / Image Upload
                  </div>
                  <div style={{ background: '#ffffff', padding: '6px 10px', borderRadius: 6, border: '1px solid #dbeafe' }}>
                    <strong>2.</strong> Document Type Detect
                  </div>
                  <div style={{ background: '#ffffff', padding: '6px 10px', borderRadius: 6, border: '1px solid #dbeafe' }}>
                    <strong>3.</strong> OCR Text & Layout Scan
                  </div>
                  <div style={{ background: '#ffffff', padding: '6px 10px', borderRadius: 6, border: '1px solid #bbf7d0' }}>
                    <strong>4.</strong> Ollama Data Extraction
                  </div>
                  <div style={{ background: '#ffffff', padding: '6px 10px', borderRadius: 6, border: '1px solid #bbf7d0' }}>
                    <strong>5.</strong> Invoice & Date (Year/Month) Identify
                  </div>
                  <div style={{ background: '#ffffff', padding: '6px 10px', borderRadius: 6, border: '1px solid #bbf7d0' }}>
                    <strong>6.</strong> SKR03 Account & CSV in Year/Month Folder
                  </div>
                </div>
              </div>
            )}

            {/* Month & Year Selectors (For Payroll, Accounting, Correspondence) — Step 2: No default */}
            {currentConfig.hasMonthYear && (
              <>
                <div className="fintax-grid-2" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 14 }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: '#64748b', marginBottom: 6, letterSpacing: '0.04em' }}>
                      {isDe ? 'MONAT *' : 'MONTH *'}
                    </label>
                    <select
                      value={selectedMonth}
                      onChange={(e) => {
                        setSelectedMonth(e.target.value);
                        setUploadWarningState(null);
                      }}
                      style={{
                        width: '100%',
                        padding: '10px 14px',
                        borderRadius: 10,
                        border: `1.5px solid ${selectedMonth ? '#2563eb' : '#cbd5e1'}`,
                        background: selectedMonth ? '#ffffff' : '#f8fafc',
                        fontSize: '0.9rem',
                        fontWeight: 600,
                        color: selectedMonth ? '#0f172a' : '#64748b',
                        outline: 'none',
                      }}
                    >
                      <option value="">{isDe ? '— Monat wählen —' : '— Select Month —'}</option>
                      {displayMonths.map((m) => (
                        <option key={m} value={m}>{m}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: '#64748b', marginBottom: 6, letterSpacing: '0.04em' }}>
                      {isDe ? 'JAHR *' : 'YEAR *'}
                    </label>
                    <select
                      value={selectedYear}
                      onChange={(e) => {
                        setSelectedYear(e.target.value);
                        setUploadWarningState(null);
                      }}
                      style={{
                        width: '100%',
                        padding: '10px 14px',
                        borderRadius: 10,
                        border: `1.5px solid ${selectedYear ? '#2563eb' : '#cbd5e1'}`,
                        background: selectedYear ? '#ffffff' : '#f8fafc',
                        fontSize: '0.9rem',
                        fontWeight: 600,
                        color: selectedYear ? '#0f172a' : '#64748b',
                        outline: 'none',
                      }}
                    >
                      <option value="">{isDe ? '— Jahr wählen —' : '— Select Year —'}</option>
                      {years.map((y) => (
                        <option key={y} value={y}>{y}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Confirm Line: "Upload to <Client> (<Mandant-Nr>) - <Monat> <Jahr>?" */}
                {selectedMonth && selectedYear ? (
                  <div
                    style={{
                      marginBottom: 18,
                      padding: '10px 14px',
                      borderRadius: 10,
                      background: '#eff6ff',
                      border: '1.5px solid #93c5fd',
                      color: '#1e3a8a',
                      fontSize: '0.88rem',
                      fontWeight: 700,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                    }}
                  >
                    <span>📌</span>
                    <span>
                      {(() => {
                        const clientDisplay = user?.name || 'QA24 GmbH';
                        const mandantNr =
                          user?.clientNumber ||
                          (user as any)?.client_number ||
                          (user?.id === 'user_qa24_704' ? '726' : user?.id === 'user_pizza_amore' ? '1001' : user?.id || '726');
                        return `Upload to ${clientDisplay} (${mandantNr}) - ${selectedMonth} ${selectedYear}?`;
                      })()}
                    </span>
                  </div>
                ) : (
                  <div
                    style={{
                      marginBottom: 18,
                      padding: '8px 12px',
                      borderRadius: 8,
                      background: '#fffbeb',
                      border: '1px solid #fde68a',
                      color: '#92400e',
                      fontSize: '0.8rem',
                      fontWeight: 600,
                    }}
                  >
                    {isDe
                      ? '⚠️ Bitte wählen Sie zuerst Monat und Jahr aus, um den Upload freizuschalten.'
                      : '⚠️ Please choose both Month and Year above to enable uploading.'}
                  </div>
                )}
              </>
            )}

            {/* STEP 2 Requirement 1: 4 SEPARATE drop zones for ACCOUNTING: [Kontoauszug] [Bankbelege] [Kassebelege] [Sonstiges] */}
            {activeModal === 'ACCOUNTING' ? (
              <div style={{ marginBottom: 22 }}>
                <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: '#64748b', marginBottom: 10, letterSpacing: '0.04em' }}>
                  {isDe ? '4 SEPARATE BELEG-BEREICHE (DATEIEN IN DIE PASSENDE BOX ZIEHEN ODER KLICKEN)' : '4 SEPARATE DROP ZONES (DRAG OR CLICK INTO THE MATCHING BOX)'}
                </label>

                <div className="fintax-grid-2" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  {([
                    {
                      slot: 'Kontoauszug' as UploadSlotKey,
                      channel: 'statement',
                      badge: 'Kontoauszug',
                      icon: '🏛️',
                      subtitle: isDe ? 'Bankkontoauszug (PDF) → statement' : 'Bank Statement (PDF) → statement',
                      accent: '#1d4ed8',
                      bg: '#eff6ff',
                      border: '#93c5fd',
                    },
                    {
                      slot: 'Bankbelege' as UploadSlotKey,
                      channel: 'bank',
                      badge: 'Bank',
                      icon: '💳',
                      subtitle: isDe ? 'Per Bank bezahlte Rechnungen/Verträge → bank' : 'Bank-paid invoices/contracts → bank',
                      accent: '#047857',
                      bg: '#ecfdf5',
                      border: '#6ee7b7',
                    },
                    {
                      slot: 'Kassebelege' as UploadSlotKey,
                      channel: 'kasse',
                      badge: 'Kasse',
                      icon: '🪙',
                      subtitle: isDe ? 'Bar-Quittungen & Kassenbelege → kasse (Cash)' : 'Cash receipts & Kasse bills → kasse (Cash)',
                      accent: '#b45309',
                      bg: '#fffbeb',
                      border: '#fcd34d',
                    },
                    {
                      slot: 'Sonstiges' as UploadSlotKey,
                      channel: 'unknown',
                      badge: 'Sonstiges',
                      icon: '📄',
                      subtitle: isDe ? 'Sonstige Unterlagen → unknown' : 'Other documents → unknown',
                      accent: '#475569',
                      bg: '#f8fafc',
                      border: '#cbd5e1',
                    },
                  ]).map((zone) => {
                    const filesInZone = slotFiles[zone.slot];
                    const isZoneDragOver = dragOverSlot === zone.slot;
                    return (
                      <div
                        key={zone.slot}
                        onDragOver={(e) => {
                          e.preventDefault();
                          setDragOverSlot(zone.slot);
                        }}
                        onDragLeave={() => setDragOverSlot(null)}
                        onDrop={(e) => handleSlotDrop(zone.slot, e)}
                        onClick={() => slotInputRefs[zone.slot].current?.click()}
                        style={{
                          border: `2px dashed ${isZoneDragOver || filesInZone.length > 0 ? zone.accent : zone.border}`,
                          borderRadius: 12,
                          padding: '14px 12px',
                          background: isZoneDragOver ? zone.bg : filesInZone.length > 0 ? '#ffffff' : '#fafbfc',
                          cursor: 'pointer',
                          transition: 'all 0.15s ease',
                          display: 'flex',
                          flexDirection: 'column',
                          justifyContent: 'space-between',
                          minHeight: 128,
                        }}
                      >
                        <input
                          ref={slotInputRefs[zone.slot]}
                          type="file"
                          multiple
                          accept=".pdf,.jpg,.jpeg,.png,.doc,.docx,.xls,.xlsx"
                          style={{ display: 'none' }}
                          onChange={(e) => handleSlotFileSelect(zone.slot, e)}
                        />

                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 800, fontSize: '0.92rem', color: '#0f172a' }}>
                              <span>{zone.icon}</span>
                              <span>[{zone.slot}]</span>
                            </div>
                            <span
                              style={{
                                fontSize: '0.68rem',
                                fontWeight: 700,
                                color: zone.accent,
                                background: zone.bg,
                                border: `1px solid ${zone.border}`,
                                padding: '2px 7px',
                                borderRadius: 6,
                              }}
                            >
                              {zone.badge} ({zone.channel})
                            </span>
                          </div>
                          <div style={{ fontSize: '0.74rem', color: '#64748b', marginBottom: 8 }}>
                            {zone.subtitle}
                          </div>
                        </div>

                        {filesInZone.length === 0 ? (
                          <div style={{ fontSize: '0.76rem', color: zone.accent, fontWeight: 600, textAlign: 'center', padding: '8px 4px', background: zone.bg, borderRadius: 8 }}>
                            + {isDe ? `${zone.slot} hier ablegen / wählen` : `Drop or select ${zone.slot}`}
                          </div>
                        ) : (
                          <div style={{ display: 'grid', gap: 5 }} onClick={(e) => e.stopPropagation()}>
                            {filesInZone.map((f, idx) => (
                              <div
                                key={idx}
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: 6,
                                  fontSize: '0.76rem',
                                  padding: '4px 8px',
                                  background: zone.bg,
                                  borderRadius: 6,
                                  border: `1px solid ${zone.border}`,
                                }}
                              >
                                <span style={{ fontWeight: 600, color: '#0f172a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={f.name}>
                                  {f.name}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => removeSlotFile(zone.slot, idx)}
                                  style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer', fontWeight: 800, flexShrink: 0 }}
                                >
                                  ✕
                                </button>
                              </div>
                            ))}
                            <div
                              onClick={() => slotInputRefs[zone.slot].current?.click()}
                              style={{ fontSize: '0.72rem', color: zone.accent, fontWeight: 700, textAlign: 'center', paddingTop: 2, cursor: 'pointer' }}
                            >
                              + {isDe ? 'Weitere Datei hinzufügen' : 'Add another file'}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <>
                {/* Document Types Checklist (For Non-Accounting Categories) */}
                <div style={{ marginBottom: 22 }}>
                  <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: '#64748b', marginBottom: 8, letterSpacing: '0.04em' }}>
                    {isDe ? 'ART DER UNTERLAGEN' : 'DOCUMENT TYPES'}
                  </label>

                  <div className="fintax-grid-2" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {currentConfig.col1.map((item) => {
                        const isChecked = selectedTypes.includes(item);
                        return (
                          <label
                            key={item}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 10,
                              padding: '9px 14px',
                              borderRadius: 8,
                              border: '1px solid',
                              borderColor: isChecked ? '#d4a359' : '#e8e4dc',
                              background: isChecked ? '#fffdfa' : '#ffffff',
                              cursor: 'pointer',
                              fontSize: '0.85rem',
                              color: '#1e293b',
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleType(item)}
                              style={{ width: 16, height: 16, accentColor: '#0b1a30', cursor: 'pointer' }}
                            />
                            <span>{item}</span>
                          </label>
                        );
                      })}
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {currentConfig.col2.map((item) => {
                        const isChecked = selectedTypes.includes(item);
                        return (
                          <label
                            key={item}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 10,
                              padding: '9px 14px',
                              borderRadius: 8,
                              border: '1px solid',
                              borderColor: isChecked ? '#d4a359' : '#e8e4dc',
                              background: isChecked ? '#fffdfa' : '#ffffff',
                              cursor: 'pointer',
                              fontSize: '0.85rem',
                              color: '#1e293b',
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleType(item)}
                              style={{ width: 16, height: 16, accentColor: '#0b1a30', cursor: 'pointer' }}
                            />
                            <span>{item}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Drag & Drop File Zone */}
                <div
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                  style={{
                    border: '1.5px dashed #cbd5e1',
                    borderRadius: 14,
                    padding: '28px 20px',
                    textAlign: 'center',
                    background: '#fafbfc',
                    cursor: 'pointer',
                    marginBottom: 20,
                  }}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept=".pdf,.jpg,.jpeg,.png,.doc,.docx,.xls,.xlsx"
                    style={{ display: 'none' }}
                    onChange={handleFileSelect}
                  />
                  <div style={{
                    width: 42,
                    height: 42,
                    background: '#3b82f6',
                    color: '#ffffff',
                    borderRadius: 8,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    marginBottom: 10,
                  }}>
                    <ArrowUp size={22} strokeWidth={2.8} />
                  </div>
                  <div style={{ fontSize: '0.92rem', color: '#0f172a', fontWeight: 600 }}>
                    {isDe ? (
                      <><strong>Dateien auswählen</strong> oder hier ablegen</>
                    ) : (
                      <><strong>Select files</strong> or drag and drop files here</>
                    )}
                  </div>
                </div>

                {modalFiles.length > 0 && (
                  <div style={{ marginBottom: 18, background: '#f8fafc', padding: 12, borderRadius: 10, border: '1px solid #e2e8f0' }}>
                    <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#64748b', marginBottom: 8 }}>
                      {isDe ? 'Ausgewählte Dateien:' : 'Selected Files:'} ({modalFiles.length})
                    </div>
                    <div style={{ display: 'grid', gap: 6 }}>
                      {modalFiles.map((f, i) => (
                        <div key={i} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '0.82rem', padding: '4px 8px', background: '#ffffff', borderRadius: 6, border: '1px solid #e2e8f0' }}>
                          <span style={{ fontWeight: 600, color: '#0f172a' }}>{f.name}</span>
                          <button
                            onClick={(e) => { e.stopPropagation(); removeFile(i); }}
                            style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer', fontWeight: 700 }}
                          >
                            ✕
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}

            {/* STEP 2 Requirement 3: Period / Date / Account Holder Mismatch Warning Dialog before saving */}
            {uploadWarningState && (
              <div
                style={{
                  marginBottom: 18,
                  padding: '14px 16px',
                  borderRadius: 12,
                  background: '#fef2f2',
                  border: '2px solid #ef4444',
                  color: '#991b1b',
                }}
              >
                <div style={{ fontWeight: 800, fontSize: '0.92rem', marginBottom: 6, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span>⚠️</span>
                  <span>
                    {isDe
                      ? `Warnung vor dem Speichern (${uploadWarningState.filename}):`
                      : `Warning before saving (${uploadWarningState.filename}):`}
                  </span>
                </div>
                <ul style={{ margin: '0 0 12px 18px', padding: 0, fontSize: '0.83rem', lineHeight: 1.5 }}>
                  {uploadWarningState.warnings.map((w, idx) => (
                    <li key={idx} style={{ fontWeight: 600 }}>{w}</li>
                  ))}
                </ul>
                <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    onClick={() => setUploadWarningState(null)}
                    style={{
                      padding: '8px 14px',
                      borderRadius: 8,
                      border: '1px solid #cbd5e1',
                      background: '#ffffff',
                      color: '#334155',
                      fontWeight: 700,
                      fontSize: '0.82rem',
                      cursor: 'pointer',
                    }}
                  >
                    {isDe ? 'Abbrechen (Nicht speichern)' : 'Cancel (Do not save)'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSubmitModal(true)}
                    style={{
                      padding: '8px 14px',
                      borderRadius: 8,
                      border: 'none',
                      background: '#dc2626',
                      color: '#ffffff',
                      fontWeight: 700,
                      fontSize: '0.82rem',
                      cursor: 'pointer',
                    }}
                  >
                    {isDe ? 'Trotzdem speichern →' : 'Save anyway →'}
                  </button>
                </div>
              </div>
            )}

            {/* Note Input (Context specific placeholder as requested in Concept PDF) */}
            <div style={{ marginBottom: 24 }}>
              <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: '#64748b', marginBottom: 6, letterSpacing: '0.04em' }}>
                {isDe ? 'NOTIZ (OPTIONAL)' : 'NOTE (OPTIONAL)'}
              </label>
              <textarea
                rows={2}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={currentConfig.notePlaceholder}
                style={{
                  width: '100%',
                  padding: '12px 14px',
                  borderRadius: 10,
                  border: '1.5px solid #e8e4dc',
                  background: '#fdfcf9',
                  fontSize: '0.85rem',
                  outline: 'none',
                  boxSizing: 'border-box',
                  fontFamily: 'inherit',
                  resize: 'vertical',
                }}
              />
            </div>

            {/* Submit Action Button — Disabled until both Month and Year are chosen */}
            {(() => {
              const missingMonthYear = Boolean(currentConfig.hasMonthYear && (!selectedMonth || !selectedYear));
              const hasFiles = activeModal === 'ACCOUNTING' ? totalAccountingSlotFiles > 0 : modalFiles.length > 0;
              const isBtnDisabled = isSubmitting || missingMonthYear || !hasFiles;
              return (
                <button
                  onClick={() => handleSubmitModal(false)}
                  disabled={isBtnDisabled}
                  style={{
                    width: '100%',
                    background: isBtnDisabled ? '#94a3b8' : '#0b1a30',
                    color: '#ffffff',
                    border: 'none',
                    borderRadius: 12,
                    padding: '14px 20px',
                    fontSize: '1rem',
                    fontWeight: 700,
                    cursor: isBtnDisabled ? 'not-allowed' : 'pointer',
                    opacity: isBtnDisabled ? 0.65 : 1,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 8,
                    boxShadow: isBtnDisabled ? 'none' : '0 4px 12px rgba(11,26,48,0.25)',
                    transition: 'all 0.15s ease',
                  }}
                >
                  {isSubmitting ? (
                    <span>{isDe ? 'Wird übermittelt & KI verarbeitet...' : 'Submitting & Processing with AI...'}</span>
                  ) : (
                    <span>{isDe ? 'Unterlagen absenden →' : 'Submit Documents →'}</span>
                  )}
                </button>
              );
            })()}

          </div>
        </div>
      )}

      {/* ── 5. FORMATION DOCUMENT EDIT MODAL ── */}
      {editingDoc && (
        <div
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: 'rgba(11, 26, 48, 0.72)',
            backdropFilter: 'blur(5px)',
            zIndex: 1100,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 20,
          }}
        >
          <div
            style={{
              background: '#ffffff',
              borderRadius: 16,
              maxWidth: 540,
              width: '100%',
              padding: 28,
              boxShadow: '0 24px 48px -12px rgba(11, 26, 48, 0.35)',
              border: '1px solid #e2e8f0',
              position: 'relative',
            }}
          >
            {/* Header */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div style={{ background: '#eff6ff', color: '#1d4ed8', padding: 8, borderRadius: 8 }}>
                  <Pencil size={18} />
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: '#0b1a30' }}>
                    {isDe ? 'Gründungsunterlage bearbeiten' : 'Edit Formation Document'}
                  </h3>
                  <div style={{ fontSize: '0.8rem', color: '#64748b', marginTop: 2 }}>
                    ID: {editingDoc.id} • 00_Stammdaten
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingDoc(null)}
                style={{
                  background: '#f1f5f9',
                  border: 'none',
                  borderRadius: '50%',
                  width: 32,
                  height: 32,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#64748b',
                  cursor: 'pointer',
                }}
              >
                <X size={16} />
              </button>
            </div>

            {/* Form Fields */}
            <div style={{ display: 'grid', gap: 16, marginBottom: 24 }}>
              {/* Filename */}
              <div>
                <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 700, color: '#334155', marginBottom: 6 }}>
                  {isDe ? 'Dateiname / Bezeichnung' : 'Filename / Document Name'}
                </label>
                <input
                  type="text"
                  value={editFilename}
                  onChange={(e) => setEditFilename(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '10px 14px',
                    borderRadius: 8,
                    border: '1px solid #cbd5e1',
                    fontSize: '0.9rem',
                    outline: 'none',
                    boxSizing: 'border-box',
                  }}
                />
              </div>

              {/* Replace Document File (PDF or Image) */}
              <div>
                <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 700, color: '#334155', marginBottom: 6 }}>
                  {isDe ? 'Dokumentendatei austauschen (PDF oder Bild)' : 'Replace Document File (PDF or Image)'}
                </label>

                {editFile ? (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      background: '#f0fdf4',
                      border: '1.5px solid #86efac',
                      borderRadius: 10,
                      padding: '10px 14px',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <FileText size={20} color="#16a34a" />
                      <div>
                        <div style={{ fontWeight: 700, fontSize: '0.875rem', color: '#166534' }}>
                          {editFile.name}
                        </div>
                        <div style={{ fontSize: '0.75rem', color: '#15803d' }}>
                          {Math.round(editFile.size / 1024)} KB • {isDe ? 'Wird als neue Datei gespeichert' : 'Will replace current file'}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setEditFile(null);
                        setEditFilename(editingDoc.original_filename || '');
                      }}
                      style={{
                        background: '#fee2e2',
                        color: '#b91c1c',
                        border: 'none',
                        borderRadius: 6,
                        padding: '4px 8px',
                        fontSize: '0.75rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {isDe ? 'Entfernen' : 'Remove'}
                    </button>
                  </div>
                ) : (
                  <label
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      padding: '16px 20px',
                      background: '#f8fafc',
                      borderRadius: 10,
                      border: '2px dashed #cbd5e1',
                      cursor: 'pointer',
                      transition: 'all 0.15s ease',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.borderColor = '#0284c7';
                      e.currentTarget.style.background = '#f0f9ff';
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.borderColor = '#cbd5e1';
                      e.currentTarget.style.background = '#f8fafc';
                    }}
                  >
                    <input
                      type="file"
                      accept=".pdf,image/png,image/jpeg,image/jpg,image/webp"
                      onChange={(e) => {
                        if (e.target.files && e.target.files[0]) {
                          const f = e.target.files[0];
                          setEditFile(f);
                          setEditFilename(f.name);
                        }
                      }}
                      style={{ display: 'none' }}
                    />
                    <Upload size={22} color="#0284c7" style={{ marginBottom: 6 }} />
                    <div style={{ fontSize: '0.85rem', fontWeight: 700, color: '#0f172a' }}>
                      {isDe ? 'Neue Datei auswählen (PDF oder Bild)' : 'Choose replacement file (PDF or Image)'}
                    </div>
                    <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: 2 }}>
                      {isDe ? 'PDF, PNG, JPG, WEBP bis zu 20 MB' : 'PDF, PNG, JPG, WEBP up to 20 MB'}
                    </div>
                  </label>
                )}
              </div>

              {/* Sub-types Tag Selector */}
              <div>
                <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 700, color: '#334155', marginBottom: 6 }}>
                  {isDe ? 'Dokumententyp(en) / Klassifikation' : 'Document Classification Tags'}
                </label>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {(isDe ? [
                    'Handelsregisterauszug',
                    'Gewerbeanmeldung',
                    'Gesellschaftsvertrag',
                    'Personalausweis / Reisepass',
                    'Steuernummer',
                    'Bankverbindung (IBAN)',
                    'Sonstiges',
                  ] : [
                    'Commercial Register Extract',
                    'Business Registration',
                    'Articles of Association',
                    'Personal ID / Passport',
                    'Tax Number',
                    'Bank Details (IBAN)',
                    'Other',
                  ]).map((tag) => {
                    const isSelected = editSubTypes.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => {
                          setEditSubTypes((prev) =>
                            prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
                          );
                        }}
                        style={{
                          background: isSelected ? '#0b1a30' : '#f8fafc',
                          color: isSelected ? '#ffffff' : '#475569',
                          border: isSelected ? '1px solid #0b1a30' : '1px solid #cbd5e1',
                          borderRadius: 999,
                          padding: '5px 12px',
                          fontSize: '0.78rem',
                          fontWeight: isSelected ? 700 : 500,
                          cursor: 'pointer',
                          transition: 'all 0.15s ease',
                        }}
                      >
                        {isSelected ? '✓ ' : '+ '}{tag}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Notes */}
              <div>
                <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 700, color: '#334155', marginBottom: 6 }}>
                  {isDe ? 'Notizen / Bemerkung' : 'Notes / Remarks'}
                </label>
                <textarea
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  placeholder={isDe ? 'z.B. Vom Notar beglaubigt, aktualisierte Fassung...' : 'e.g. Certified by notary, updated version...'}
                  rows={3}
                  style={{
                    width: '100%',
                    padding: '10px 14px',
                    borderRadius: 8,
                    border: '1px solid #cbd5e1',
                    fontSize: '0.85rem',
                    outline: 'none',
                    boxSizing: 'border-box',
                    fontFamily: 'inherit',
                    resize: 'vertical',
                  }}
                />
              </div>
            </div>

            {/* Actions */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button
                type="button"
                onClick={() => setEditingDoc(null)}
                style={{
                  background: '#f1f5f9',
                  border: '1px solid #cbd5e1',
                  borderRadius: 8,
                  padding: '10px 16px',
                  fontSize: '0.875rem',
                  fontWeight: 600,
                  color: '#475569',
                  cursor: 'pointer',
                }}
              >
                {isDe ? 'Abbrechen' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={handleSaveEdit}
                disabled={isSavingEdit}
                style={{
                  background: '#0b1a30',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: 8,
                  padding: '10px 20px',
                  fontSize: '0.875rem',
                  fontWeight: 700,
                  cursor: isSavingEdit ? 'not-allowed' : 'pointer',
                  opacity: isSavingEdit ? 0.7 : 1,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                {isSavingEdit ? (
                  <span>{isDe ? 'Wird gespeichert...' : 'Saving...'}</span>
                ) : (
                  <>
                    <Check size={16} />
                    <span>{isDe ? 'Änderungen speichern' : 'Save Changes'}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── 6. AI LASER SCANNING ANIMATION OVERLAY ── */}
      {isSubmitting && (
        <AiProcessingOverlay
          filename={modalFiles[0]?.name || 'Belege.pdf'}
          category={activeModal ? modalConfigs[activeModal]?.title : '01_FiBu'}
          isDe={isDe}
        />
      )}

      {/* ── 7. DATEV REVIEW GATE & DOUBT CONFIRMATION MODAL ── */}
      <ReviewGateModal
        isOpen={reviewGateOpen}
        onClose={() => setReviewGateOpen(false)}
        report={currentReviewReport}
        onRefresh={refreshCurrentReview}
        isDe={isDe}
        onLanguageChange={_onLanguageChange}
        apiBase={API_BASE}
        clientId={user?.id || 'user_client_1'}
        documentId={reviewDocId}
      />

    </div>
  );
};
