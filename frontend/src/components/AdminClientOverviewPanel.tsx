import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  ArrowUpDown,
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Lock,
  Paperclip,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSnackbar } from '../context/SnackbarContext';
import { openAuthenticatedFileInNewTab } from '../utils/authFile';
import type { Language } from '../translations';

const API_BASE =
  typeof window !== 'undefined' &&
  window.location.hostname !== 'localhost' &&
  window.location.hostname !== '127.0.0.1'
    ? '/api'
    : 'http://localhost:5000/api';

export type DocKey =
  | 'id_copy'
  | 'register_extract'
  | 'trade_registration'
  | 'tax_id'
  | 'tax_number'
  | 'sv_number'
  | 'iban'
  | 'health_insurer'
  | 'bg'
  | 'bg_pin'
  | 'company_number';

export type InternalTaskKey =
  | 'agenda'
  | 'elster'
  | 'trade_reg_internal'
  | 'tax_registration'
  | 'obtain_tax_number'
  | 'obtain_bg'
  | 'obtain_bg_pin'
  | 'obtain_company_number';

interface DossierDocumentEntry {
  key: DocKey;
  present: boolean;
  value: string;
  filename: string | null;
  document_id: string | null;
  file_source: 'from_app' | 'scan' | 'by_office' | 'none';
  origin: 'client' | 'internal' | 'manual' | null;
}

interface DossierTaskEntry {
  key: InternalTaskKey;
  done: boolean;
  origin: 'client' | 'internal' | 'manual' | null;
}

export interface ClientOverviewRow {
  client_id: string;
  client_number: string;
  name: string;
  status: 'aktiv' | 'archiv';
  legal_form: string;
  industry: string;
  street: string;
  zip_city: string;
  email: string;
  phone: string;
  tax_office: string;
  tax_number: string;
  founded_date: string;
  team_member: string;
  comment: string;
  documents: Record<DocKey, DossierDocumentEntry>;
  internal_tasks: Record<InternalTaskKey, DossierTaskEntry>;
  overdue_invoices_count: number;
  unpaid_invoices_count: number;
  open_invoices_amount: number;
  worst_invoice_stage: string;
  todos_open_count: number;
  todos_overdue_count: number;
  crm_open_count: number;
  app_counts: {
    company_details: { count: number; urgent: boolean };
    contracts: { count: number; urgent: boolean };
    correspondence: { count: number; urgent: boolean };
    bookkeeping: { count: number; urgent: boolean };
    payroll: { count: number; urgent: boolean };
    total_open: number;
  };
  progress: number;
  progress_color: 'green' | 'amber' | 'red';
  dunning_flagged: boolean;
  overview_columns: {
    documents: {
      id_copy: boolean;
      tax_id: boolean;
      iban: boolean;
      tax_number: boolean;
      bg: boolean;
      bg_pin: boolean;
      company_number: boolean;
    };
    internal: {
      agenda: boolean;
      elster: boolean;
      tax_registration: boolean;
    };
  };
}

interface KeyFigures {
  active_clients: number;
  complete_clients: number;
  in_progress_clients: number;
  open_clients: number;
  todos_overdue_total: number;
}

const DOC_META: Array<{ key: DocKey; labelEn: string; labelDe: string; placeholder?: string }> = [
  { key: 'id_copy', labelEn: 'ID copy', labelDe: 'Ausweiskopie' },
  { key: 'register_extract', labelEn: 'Register extract', labelDe: 'Handelsregisterauszug', placeholder: 'HRB' },
  { key: 'trade_registration', labelEn: 'Trade registration', labelDe: 'Gewerbeanmeldung' },
  { key: 'tax_id', labelEn: 'Tax ID', labelDe: 'Steuer-ID', placeholder: 'IdNr.' },
  { key: 'tax_number', labelEn: 'Tax number', labelDe: 'Steuernummer', placeholder: 'StNr.' },
  { key: 'sv_number', labelEn: 'SV number', labelDe: 'SV-Nummer', placeholder: 'SVN' },
  { key: 'iban', labelEn: 'IBAN / bank', labelDe: 'IBAN / Bank', placeholder: 'IBAN' },
  { key: 'health_insurer', labelEn: 'Health insurer', labelDe: 'Krankenkasse' },
  { key: 'bg', labelEn: 'BG', labelDe: 'BG', placeholder: 'BG-Nr.' },
  { key: 'bg_pin', labelEn: 'BG PIN', labelDe: 'BG PIN', placeholder: 'PIN' },
  { key: 'company_number', labelEn: 'Company number', labelDe: 'Betriebsnummer', placeholder: 'AfA-Nr.' },
];

const TASK_META: Array<{ key: InternalTaskKey; labelEn: string; labelDe: string }> = [
  { key: 'agenda', labelEn: 'Master data in Agenda', labelDe: 'Stammdaten in Agenda' },
  { key: 'elster', labelEn: 'Set up Elster', labelDe: 'Elster einrichten' },
  { key: 'trade_reg_internal', labelEn: 'Trade registration (internal)', labelDe: 'Gewerbeanmeldung (intern)' },
  { key: 'tax_registration', labelEn: 'Tax registration', labelDe: 'Steuerliche Registrierung' },
  { key: 'obtain_tax_number', labelEn: 'Obtain tax number', labelDe: 'Steuernummer beantragen' },
  { key: 'obtain_bg', labelEn: 'Obtain BG', labelDe: 'BG beantragen' },
  { key: 'obtain_bg_pin', labelEn: 'Obtain BG PIN', labelDe: 'BG PIN beantragen' },
  { key: 'obtain_company_number', labelEn: 'Obtain company number', labelDe: 'Betriebsnummer beantragen' },
];

export const AdminClientOverviewPanel: React.FC<{
  lang: Language;
  onOpenCompanyDetails?: () => void;
  onOpenTodos?: (clientId: string) => void;
  onOpenCrm?: (clientId: string) => void;
  onOpenContracts?: (clientId: string) => void;
  onOpenCorrespondence?: (clientId: string) => void;
  onOpenBookkeeping?: (clientId: string) => void;
  onOpenPayroll?: (clientId: string) => void;
  onOpenInvoices?: (clientId: string) => void;
  onOpenClientFolders?: (clientName: string) => void;
  onActiveCountChange?: (count: number) => void;
  /** Reports the open client page (or null for the list), so the portal can keep the client menu on top. */
  onClientPageChange?: (client: { id: string; name: string; number: string } | null) => void;
}> = ({ lang, onOpenCompanyDetails, onOpenTodos, onOpenCrm, onOpenContracts, onOpenCorrespondence, onOpenBookkeeping, onOpenPayroll, onOpenInvoices, onOpenClientFolders, onActiveCountChange, onClientPageChange }) => {
  const isDe = lang === 'de';
  const { token, user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const { success, error, info } = useSnackbar();

  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  // search suggestions: every client loaded so far (also the ones a filter hides right now)
  const suggestPool = useRef<Map<string, ClientOverviewRow>>(new Map());
  const [sugOpen, setSugOpen] = useState(false);
  const [sugIdx, setSugIdx] = useState(-1);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | 'complete' | 'in_progress' | 'open'>('all');
  const [sortBy, setSortBy] = useState<'client_number' | 'name' | 'progress'>('client_number');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const [keyFigures, setKeyFigures] = useState<KeyFigures>({
    active_clients: 0,
    complete_clients: 0,
    in_progress_clients: 0,
    open_clients: 0,
    todos_overdue_total: 0,
  });
  const [clients, setClients] = useState<ClientOverviewRow[]>([]);
  const [archivedClients, setArchivedClients] = useState<ClientOverviewRow[]>([]);
  const [archiveExpanded, setArchiveExpanded] = useState(false);

  // Selected Single Client View ("Screen: client")
  const [selectedClient, setSelectedClient] = useState<ClientOverviewRow | null>(null);
  const [highlightedField, setHighlightedField] = useState<string | null>(null);
  const [hoveredCellKey, setHoveredCellKey] = useState<string | null>(null);
  const [highlightActionBar, setHighlightActionBar] = useState(false);
  const [commentDraft, setCommentDraft] = useState('');
  const [localDocValues, setLocalDocValues] = useState<Record<string, string>>({});
  const [updatingKey, setUpdatingKey] = useState<string | null>(null);
  const staffUploadInputRef = useRef<HTMLInputElement | null>(null);
  const [pendingUploadTarget, setPendingUploadTarget] = useState<{
    docKey: DocKey;
    fileSource: 'scan' | 'by_office';
  } | null>(null);

  // "+ New client" Modal
  const [newModalOpen, setNewModalOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newClientNo, setNewClientNo] = useState('');
  const [newLegalForm, setNewLegalForm] = useState('GmbH');
  const [newIndustry, setNewIndustry] = useState('');
  const [newStreet, setNewStreet] = useState('');
  const [newZipCity, setNewZipCity] = useState('');
  const [newTaxOffice, setNewTaxOffice] = useState('');
  const [newTeam, setNewTeam] = useState('M. Niazi');
  // Team dropdown: staff/admin users from User Management
  const [teamUsers, setTeamUsers] = useState<{ id: string; name: string; role: string }[]>([]);
  useEffect(() => {
    if (!newModalOpen) return;
    (async () => {
      try {
        const res = await fetch(`${API_BASE}/admin/users`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (!res.ok) return;
        const list = await res.json();
        const team = (Array.isArray(list) ? list : [])
          .filter((u: any) => u && u.role !== 'CLIENT' && u.is_active !== false && String(u.name || '').trim())
          .map((u: any) => ({ id: String(u.id), name: String(u.name).trim(), role: String(u.role) }));
        setTeamUsers(team);
        if (team.length > 0 && !team.some((t) => t.name === newTeam)) setNewTeam(team[0].name);
      } catch {
        /* keep the current list */
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newModalOpen]);
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [creatingClient, setCreatingClient] = useState(false);
  // "Delete client" confirmation dialog
  const [deleteTarget, setDeleteTarget] = useState<ClientOverviewRow | null>(null);
  const [deleteConfirmNo, setDeleteConfirmNo] = useState('');
  const [deletingClient, setDeletingClient] = useState(false);

  const [passwordTarget, setPasswordTarget] = useState<ClientOverviewRow | null>(null);
  // "Edit client" dialog (admin only)
  const [editOpen, setEditOpen] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editForm, setEditForm] = useState({
    name: '', email: '', legal_form: '', industry: '', street: '', zip_city: '',
    phone: '', tax_office: '', tax_number: '', founded_date: '', team_member: '',
    password: '',
  });
  const [showEditPassword, setShowEditPassword] = useState(false);
  // staff assigned to the client being edited (ids of STAFF users)
  const [editAssigned, setEditAssigned] = useState<string[]>([]);
  const [editAssignedOrig, setEditAssignedOrig] = useState<string[]>([]);
  const [editAssignLoading, setEditAssignLoading] = useState(false);
  const [newClientPassword, setNewClientPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [savedPasswordsByClient, setSavedPasswordsByClient] = useState<Record<string, string>>({});
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  useEffect(() => {
    setShowLoginPassword(false);
  }, [selectedClient?.client_id]);

  const loadOverview = async () => {
    setLoading(true);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const params = new URLSearchParams({
        filter: statusFilter,
        sortBy,
        sortDir,
      });
      if (search.trim()) params.set('search', search.trim());

      const res = await fetch(`${API_BASE}/admin/client-overview?${params.toString()}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        signal: controller.signal,
      });
      clearTimeout(timer);
      const data = await res.json();
      if (res.ok && data.ok) {
        setKeyFigures(data.key_figures);
        setClients(data.clients || []);
        setArchivedClients(data.archived_clients || []);
        for (const c of [...(data.clients || []), ...(data.archived_clients || [])] as ClientOverviewRow[]) {
          if (c?.client_id) suggestPool.current.set(String(c.client_id), c);
        }
        if (onActiveCountChange) onActiveCountChange(data.key_figures?.active_clients || 0);

        // Keep selected client synced if open
        if (selectedClient) {
          const all = [...(data.clients || []), ...(data.archived_clients || [])];
          const updated = all.find((c: ClientOverviewRow) => c.client_id === selectedClient.client_id);
          if (updated) {
            setSelectedClient(updated);
            syncDraftsFromClient(updated);
          }
        }
      }
    } catch (e: any) {
      clearTimeout(timer);
      error(e?.name === 'AbortError' ? 'Request timed out' : e?.message || 'Failed to load client overview');
    } finally {
      setLoading(false);
    }
  };

  const syncDraftsFromClient = (c: ClientOverviewRow) => {
    setCommentDraft(c.comment || '');
    const vals: Record<string, string> = {};
    for (const k of DOC_META.map((d) => d.key)) {
      vals[k] = c.documents?.[k]?.value || '';
    }
    setLocalDocValues(vals);
  };

  useEffect(() => {
    loadOverview();
  }, [statusFilter, sortBy, sortDir]);

  // close the suggestion list when clicking somewhere else
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) setSugOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  const suggestions = (() => {
    const q = search.trim().toLowerCase();
    if (!q) return [] as Array<{ c: ClientOverviewRow; field: string; value: string; score: number }>;
    const fields: Array<{ key: keyof ClientOverviewRow; label: string }> = [
      { key: 'client_number', label: isDe ? 'KdNr.' : 'Client no.' },
      { key: 'name', label: isDe ? 'Name' : 'Name' },
      { key: 'tax_number', label: isDe ? 'StNr.' : 'Tax no.' },
      { key: 'tax_office', label: isDe ? 'Finanzamt' : 'Tax office' },
      { key: 'email', label: 'E-Mail' },
      { key: 'zip_city', label: isDe ? 'Ort' : 'City' },
      { key: 'street', label: isDe ? 'Straße' : 'Street' },
      { key: 'legal_form', label: isDe ? 'Rechtsform' : 'Legal form' },
      { key: 'team_member', label: isDe ? 'Betreuer' : 'Team member' },
    ];
    const out: Array<{ c: ClientOverviewRow; field: string; value: string; score: number }> = [];
    for (const c of suggestPool.current.values()) {
      let best: { field: string; value: string; score: number } | null = null;
      fields.forEach((f, fi) => {
        const v = String(c[f.key] ?? '').trim();
        if (!v) return;
        const lv = v.toLowerCase();
        const pos = lv.indexOf(q);
        if (pos < 0) return;
        // exact > starts with > word start > anywhere; earlier fields (number, name) first
        const exact = lv === q ? 0 : pos === 0 ? 1 : /[\s.,\-/(]/.test(lv[pos - 1] || '') ? 2 : 3;
        const score = exact * 20 + fi;
        if (!best || score < best.score) best = { field: f.label, value: v, score };
      });
      if (best) out.push({ c, ...(best as { field: string; value: string; score: number }) });
    }
    out.sort(
      (a, b) =>
        a.score - b.score ||
        (a.c.status === 'archiv' ? 1 : 0) - (b.c.status === 'archiv' ? 1 : 0) ||
        String(a.c.client_number).localeCompare(String(b.c.client_number), undefined, { numeric: true })
    );
    return out.slice(0, 8);
  })();

  const highlight = (text: string) => {
    const q = search.trim();
    const i = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1;
    if (i < 0) return text;
    return (
      <>
        {text.slice(0, i)}
        <mark style={{ background: '#fef08a', color: 'inherit', borderRadius: 3, padding: '0 1px' }}>{text.slice(i, i + q.length)}</mark>
        {text.slice(i + q.length)}
      </>
    );
  };

  const pickSuggestion = (c: ClientOverviewRow) => {
    setSugOpen(false);
    setSugIdx(-1);
    openClientPage(c);
  };

  const openClientPage = (
    client: ClientOverviewRow,
    opts?: { fieldKey?: string; highlightAreas?: boolean }
  ) => {
    setSelectedClient(client);
    syncDraftsFromClient(client);
    setHighlightedField(opts?.fieldKey || null);
    setHighlightActionBar(Boolean(opts?.highlightAreas));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // ── URL: /admin/clients/<client no.> opens a client page; Back/Forward and links work ──
  const CLIENTS_PATH = '/admin/clients';
  const clientNoFromUrl = (): string | null => {
    const p = window.location.pathname;
    if (!p.startsWith(`${CLIENTS_PATH}/`)) return null;
    const no = decodeURIComponent(p.slice(CLIENTS_PATH.length + 1).split('/')[0] || '');
    return no || null;
  };
  const pendingClientNo = useRef<string | null>(clientNoFromUrl());

  // Deep link: open the client from the URL once the list is loaded.
  useEffect(() => {
    const no = pendingClientNo.current;
    if (!no || loading) return;
    const all = [...clients, ...archivedClients];
    if (all.length === 0) return;
    pendingClientNo.current = null;
    const found = all.find((c) => String(c.client_number) === no);
    if (found) openClientPage(found);
    else window.history.replaceState(window.history.state, '', CLIENTS_PATH);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clients, archivedClients, loading]);

  // Client page opened / closed -> URL.
  useEffect(() => {
    if (pendingClientNo.current) return;
    const p = window.location.pathname;
    if (p !== CLIENTS_PATH && !p.startsWith(`${CLIENTS_PATH}/`)) return;
    const target = selectedClient ? `${CLIENTS_PATH}/${encodeURIComponent(String(selectedClient.client_number))}` : CLIENTS_PATH;
    if (p !== target) window.history.pushState(window.history.state, '', target);
  }, [selectedClient?.client_id]);

  useEffect(() => {
    if (!onClientPageChange) return;
    if (selectedClient) {
      onClientPageChange({ id: selectedClient.client_id, name: selectedClient.name, number: String(selectedClient.client_number || '') });
    } else if (!pendingClientNo.current) {
      onClientPageChange(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedClient?.client_id]);

  // Sidebar "Client overview" clicked while a client page is open -> back to the list.
  useEffect(() => {
    const goHome = () => {
      pendingClientNo.current = null;
      setSelectedClient(null);
      setHighlightedField(null);
      setHighlightActionBar(false);
    };
    window.addEventListener('fintax:client-overview-home', goHome);
    return () => window.removeEventListener('fintax:client-overview-home', goHome);
  }, []);

  // Browser Back/Forward between the list and a client page.
  useEffect(() => {
    const onPop = () => {
      const p = window.location.pathname;
      if (p !== CLIENTS_PATH && !p.startsWith(`${CLIENTS_PATH}/`)) return;
      const no = clientNoFromUrl();
      if (!no) {
        setSelectedClient(null);
        setHighlightedField(null);
        return;
      }
      const found = [...clients, ...archivedClients].find((c) => String(c.client_number) === no);
      if (found) openClientPage(found);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  });

  const handleSortClick = (col: 'client_number' | 'name' | 'progress') => {
    if (sortBy === col) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(col);
      setSortDir('asc');
    }
  };

  const patchClient = async (payload: Record<string, any>, busyKey: string, successToast?: string): Promise<boolean> => {
    if (!selectedClient) return false;
    setUpdatingKey(busyKey);
    try {
      const res = await fetch(`${API_BASE}/admin/client-overview/${selectedClient.client_id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        error(data.error || 'Update failed');
        return false;
      }
      if (data.client) {
        setSelectedClient(data.client);
        syncDraftsFromClient(data.client);
      }
      if (successToast) success(successToast);
      loadOverview();
      return true;
    } catch (e: any) {
      error(e?.message || 'Update failed');
      return false;
    } finally {
      setUpdatingKey(null);
    }
  };

  const triggerStaffDocPicker = (docKey: DocKey, fileSource: 'scan' | 'by_office') => {
    setPendingUploadTarget({ docKey, fileSource });
    if (staffUploadInputRef.current) {
      staffUploadInputRef.current.value = '';
      staffUploadInputRef.current.click();
    }
  };

  const handleStaffFileChosen = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !selectedClient || !pendingUploadTarget) return;

    const { docKey, fileSource } = pendingUploadTarget;
    setUpdatingKey(`upload_${docKey}_${fileSource}`);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('doc_key', docKey);
      fd.append('file_source', fileSource);

      const res = await fetch(`${API_BASE}/admin/client-overview/${selectedClient.client_id}/upload-doc`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: fd,
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        error(data.error || 'Document upload failed');
        return;
      }
      if (data.client) {
        setSelectedClient(data.client);
        syncDraftsFromClient(data.client);
      }
      success(
        isDe
          ? `${file.name} in 00_Stammdaten gespeichert (${fileSource === 'scan' ? 'Scan' : 'von Kanzlei'})`
          : `${file.name} saved to 00_Stammdaten (${fileSource === 'scan' ? 'scan' : 'by office'})`
      );
      loadOverview();
    } catch (err: any) {
      error(err?.message || 'Document upload failed');
    } finally {
      setUpdatingKey(null);
      setPendingUploadTarget(null);
    }
  };

  const handleToggleArchive = async (client: ClientOverviewRow, archive: boolean) => {
    try {
      const res = await fetch(`${API_BASE}/admin/client-overview/${client.client_id}/archive`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ archive }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        error(data.error || 'Archive change failed');
        return;
      }
      success(
        archive
          ? isDe
            ? `${client.name} ins Archiv verschoben`
            : `${client.name} moved to archive`
          : isDe
            ? `${client.name} reaktiviert`
            : `${client.name} reactivated`
      );
      if (selectedClient && selectedClient.client_id === client.client_id) {
        setSelectedClient(data.client || null);
      }
      await loadOverview();
    } catch (e: any) {
      error(e?.message || 'Archive change failed');
    }
  };

  const handleCreateClient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !newClientNo.trim()) {
      error(isDe ? 'Name und Mandantennummer sind erforderlich.' : 'Name and client no. are required.');
      return;
    }
    if (!newEmail.trim() || newPassword.trim().length < 8) {
      error(
        isDe
          ? 'E-Mail und Passwort (mind. 8 Zeichen) für den Mandanten-Login sind erforderlich.'
          : 'Email and password (min. 8 characters) for the client login are required.'
      );
      return;
    }
    setCreatingClient(true);
    try {
      const res = await fetch(`${API_BASE}/admin/client-overview`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          name: newName.trim(),
          client_number: newClientNo.trim(),
          legal_form: newLegalForm,
          industry: newIndustry.trim() || 'General',
          street: newStreet.trim(),
          zip_city: newZipCity.trim(),
          tax_office: newTaxOffice.trim(),
          team_member: newTeam,
          team_user_id: teamUsers.find((t) => t.name === newTeam)?.id || undefined,
          email: newEmail.trim(),
          password: newPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        error(data.error || 'Failed to create client');
        return;
      }
      success(
        isDe
          ? `Neuer Mandant, Login (${newEmail.trim()}) & Google-Drive-Ordner angelegt!`
          : `New client, login (${newEmail.trim()}) & Google Drive folder created!`
      );
      setNewModalOpen(false);
      setNewName('');
      setNewClientNo('');
      setNewEmail('');
      setNewPassword('');
      setShowNewPassword(false);
      setNewIndustry('');
      setNewStreet('');
      setNewZipCity('');
      setNewTaxOffice('');
      await loadOverview();
      if (data.client) openClientPage(data.client);
    } catch (err: any) {
      error(err?.message || 'Failed to create client');
    } finally {
      setCreatingClient(false);
    }
  };

  const initials = (name: string) => {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return 'FT';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  };

  const formatSourceTag = (src: string) => {
    if (src === 'from_app') return isDe ? 'aus App' : 'from app';
    if (src === 'scan') return 'scan';
    if (src === 'by_office') return isDe ? 'von Kanzlei' : 'by office';
    return '';
  };

  // ============================================================================
  // VIEW 2: SINGLE CLIENT PAGE ("Screen: client")
  // ============================================================================
  const openEditClient = (cl: ClientOverviewRow) => {
    setEditForm({
      name: cl.name || '',
      email: cl.email || '',
      legal_form: cl.legal_form || '',
      industry: cl.industry || '',
      street: cl.street || '',
      zip_city: cl.zip_city || '',
      phone: cl.phone || '',
      tax_office: cl.tax_office || '',
      tax_number: cl.tax_number || '',
      founded_date: cl.founded_date || '',
      team_member: cl.team_member || '',
      password: '',
    });
    setShowEditPassword(false);
    setEditAssigned([]);
    setEditAssignedOrig([]);
    setEditOpen(true);
    // team list + current staff assignments of this client
    setEditAssignLoading(true);
    const auth: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
    (async () => {
      try {
        const [uRes, aRes] = await Promise.all([
          fetch(`${API_BASE}/admin/users`, { headers: auth }),
          fetch(`${API_BASE}/admin/assignments`, { headers: auth }),
        ]);
        if (uRes.ok) {
          const list = await uRes.json();
          setTeamUsers(
            (Array.isArray(list) ? list : [])
              .filter((u: any) => u && u.role !== 'CLIENT' && u.is_active !== false && String(u.name || '').trim())
              .map((u: any) => ({ id: String(u.id), name: String(u.name).trim(), role: String(u.role) }))
          );
        }
        if (aRes.ok) {
          const rows = await aRes.json();
          const ids = (Array.isArray(rows) ? rows : [])
            .filter((a: any) => String(a.client_user_id) === String(cl.client_id))
            .map((a: any) => String(a.staff_user_id));
          setEditAssigned(ids);
          setEditAssignedOrig(ids);
        }
      } catch {
        /* list stays empty */
      } finally {
        setEditAssignLoading(false);
      }
    })();
  };

  const saveEditClient = async () => {
    const f = editForm;
    if (!f.name.trim()) {
      error(isDe ? 'Name ist erforderlich.' : 'Name is required.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) {
      error(isDe ? 'Bitte eine gültige E-Mail (Login) eingeben.' : 'Please enter a valid email (login).');
      return;
    }
    const newPass = f.password.trim();
    if (newPass && newPass.length < 6) {
      error(isDe ? 'Neues Passwort: mindestens 6 Zeichen.' : 'New password: at least 6 characters.');
      return;
    }
    setSavingEdit(true);
    const ok = await patchClient(
      {
        info: {
          name: f.name.trim(),
          legal_form: f.legal_form,
          industry: f.industry.trim(),
          founded_date: f.founded_date.trim(),
          team_member: f.team_member,
        },
        contact: {
          email: f.email.trim(),
          street: f.street.trim(),
          zip_city: f.zip_city.trim(),
          phone: f.phone.trim(),
        },
        tax_info: { tax_office: f.tax_office.trim(), tax_number: f.tax_number.trim() },
      },
      'edit_client',
      isDe ? 'Mandant gespeichert' : 'Client updated'
    );
    if (!ok) {
      setSavingEdit(false);
      return;
    }
    if (newPass && selectedClient) {
      const target = selectedClient;
      try {
        const res = await fetch(`${API_BASE}/admin/clients/${encodeURIComponent(target.client_id)}/password`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ newPassword: newPass, clientNumber: target.client_number, email: f.email.trim() }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          error(data.error || (isDe ? 'Passwort konnte nicht geändert werden' : 'Failed to update password'));
          setSavingEdit(false);
          return;
        }
        setSavedPasswordsByClient((prev) => ({ ...prev, [target.client_id]: newPass }));
        success(isDe ? 'Passwort geändert' : 'Password updated');
      } catch {
        error(isDe ? 'Verbindungsfehler (Passwort)' : 'Connection error (password)');
        setSavingEdit(false);
        return;
      }
    }
    // staff assignments: add new ticks, remove un-ticked ones
    if (selectedClient) {
      const clientUserId = selectedClient.client_id;
      const added = editAssigned.filter((id) => !editAssignedOrig.includes(id));
      const removed = editAssignedOrig.filter((id) => !editAssigned.includes(id));
      const failed: string[] = [];
      for (const [method, list] of [['POST', added], ['DELETE', removed]] as const) {
        for (const staffId of list) {
          const r = await fetch(`${API_BASE}/admin/assignments`, {
            method,
            headers: {
              'Content-Type': 'application/json',
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: JSON.stringify({ staff_user_id: staffId, client_user_id: clientUserId }),
          }).catch(() => null);
          if (!r || !r.ok) failed.push(teamUsers.find((t) => t.id === staffId)?.name || staffId);
        }
      }
      if (failed.length) {
        error((isDe ? 'Zuweisung nicht gespeichert: ' : 'Assignment not saved: ') + failed.join(', '));
        setSavingEdit(false);
        return;
      }
      if (added.length || removed.length) {
        success(isDe ? 'Mitarbeiter-Zuweisung gespeichert' : 'Staff assignment saved');
      }
    }
    setSavingEdit(false);
    setEditOpen(false);
  };

  const handleDeleteClient = async () => {
    if (!deleteTarget) return;
    if (deleteConfirmNo.trim() !== String(deleteTarget.client_number).trim()) {
      error(isDe ? 'Bitte die Mandantennummer genau eingeben.' : 'Please type the exact client number.');
      return;
    }
    setDeletingClient(true);
    try {
      const res = await fetch(`${API_BASE}/admin/client-overview/${deleteTarget.client_id}`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ confirm_client_number: deleteConfirmNo.trim() }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        error(data.error || 'Delete failed');
        return;
      }
      const driveInfo: string[] = Array.isArray(data.deleted?.google_drive) ? data.deleted.google_drive : [];
      const driveProblem = driveInfo.some((x) => /ERROR|not set/i.test(x));
      if (driveProblem) {
        error(
          (isDe ? 'Mandant gelöscht, aber Google Drive: ' : 'Client deleted, but Google Drive: ') + driveInfo.join(' | ')
        );
      } else {
        success(
          isDe
            ? `${deleteTarget.name} wurde gelöscht (inkl. Google-Drive-Ordner).`
            : `${deleteTarget.name} was deleted (incl. Google Drive folder).`
        );
      }
      setDeleteTarget(null);
      setDeleteConfirmNo('');
      setSelectedClient(null);
      setHighlightedField(null);
      await loadOverview();
    } catch (e: any) {
      error(e?.message || 'Delete failed');
    } finally {
      setDeletingClient(false);
    }
  };

  if (selectedClient) {
    const c = selectedClient;
    const pctColor =
      c.progress === 100 ? '#059669' : c.progress === 0 ? '#dc2626' : '#d97706';

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        {/* Edit client modal (admin only) */}
        {editOpen && isAdmin && (
          <div
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(15, 23, 42, 0.55)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 9999,
              padding: '1rem',
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={isDe ? 'Mandant bearbeiten' : 'Edit client'}
              style={{ background: '#ffffff', borderRadius: 14, width: '100%', maxWidth: 560, maxHeight: '90vh', overflowY: 'auto', padding: '1.25rem', boxShadow: '0 20px 50px rgba(0,0,0,0.25)' }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.75rem' }}>
                <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 900, color: '#0f172a' }}>
                  {isDe ? 'Mandant bearbeiten' : 'Edit client'} · KdNr {c.client_number}
                </h3>
                <button type="button" aria-label={isDe ? 'Schließen' : 'Close'} onClick={() => setEditOpen(false)} style={{ border: 'none', background: 'none', cursor: 'pointer', color: '#64748b' }}>
                  <X size={18} />
                </button>
              </div>
              {(() => {
                const lbl: React.CSSProperties = { display: 'block', fontSize: '0.75rem', fontWeight: 700, color: '#475569', marginBottom: 3 };
                const inp: React.CSSProperties = { width: '100%', padding: '0.5rem 0.7rem', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: '0.85rem', boxSizing: 'border-box' };
                const set = (k: keyof typeof editForm) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
                  setEditForm((prev) => ({ ...prev, [k]: e.target.value }));
                const forms = ['GmbH', 'UG', 'EU', 'GbR'];
                if (editForm.legal_form && !forms.includes(editForm.legal_form)) forms.push(editForm.legal_form);
                const team = teamUsers.map((t) => t.name);
                const legacyTeam = editForm.team_member && !team.includes(editForm.team_member) ? editForm.team_member : '';
                return (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.7rem' }}>
                    <label><span style={lbl}>{isDe ? 'Firmenname *' : 'Company name *'}</span>
                      <input value={editForm.name} onChange={set('name')} style={inp} autoFocus /></label>
                    <label><span style={lbl}>{isDe ? 'E-Mail (Login) *' : 'Email (login) *'}</span>
                      <input type="email" value={editForm.email} onChange={set('email')} style={inp} autoComplete="off" /></label>
                    <label><span style={lbl}>{isDe ? 'Rechtsform' : 'Legal form'}</span>
                      <select value={editForm.legal_form} onChange={set('legal_form')} style={inp}>
                        {forms.map((f) => <option key={f} value={f}>{f === 'EU' ? 'EU (Einzelunternehmen)' : f === 'GbR' ? 'GbR / KG' : f}</option>)}
                      </select></label>
                    <label><span style={lbl}>{isDe ? 'Branche' : 'Industry'}</span>
                      <input value={editForm.industry} onChange={set('industry')} style={inp} /></label>
                    <label><span style={lbl}>{isDe ? 'Straße & Nr.' : 'Street & No.'}</span>
                      <input value={editForm.street} onChange={set('street')} style={inp} /></label>
                    <label><span style={lbl}>{isDe ? 'PLZ & Ort' : 'ZIP & City'}</span>
                      <input value={editForm.zip_city} onChange={set('zip_city')} style={inp} /></label>
                    <label><span style={lbl}>{isDe ? 'Telefon' : 'Phone'}</span>
                      <input value={editForm.phone} onChange={set('phone')} style={inp} /></label>
                    <label><span style={lbl}>{isDe ? 'Gründungsdatum' : 'Founded'}</span>
                      <input value={editForm.founded_date} onChange={set('founded_date')} placeholder="TT.MM.JJJJ" style={inp} /></label>
                    <label><span style={lbl}>{isDe ? 'Finanzamt' : 'Tax office'}</span>
                      <input value={editForm.tax_office} onChange={set('tax_office')} style={inp} /></label>
                    <label><span style={lbl}>{isDe ? 'Steuernummer' : 'Tax number'}</span>
                      <input value={editForm.tax_number} onChange={set('tax_number')} style={inp} /></label>
                    <label><span style={lbl}>{isDe ? 'Zuständig (Team)' : 'Team member'}</span>
                      <select
                        value={editForm.team_member}
                        onChange={(e) => {
                          const name = e.target.value;
                          setEditForm((prev) => ({ ...prev, team_member: name }));
                          // choosing a staff member also gives him access to this client
                          const u = teamUsers.find((t) => t.name === name);
                          if (u && u.role === 'STAFF') setEditAssigned((prev) => (prev.includes(u.id) ? prev : [...prev, u.id]));
                        }}
                        style={inp}
                      >
                        <option value="">{editAssignLoading ? (isDe ? 'Lädt …' : 'Loading …') : '—'}</option>
                        {legacyTeam && <option value={legacyTeam}>{legacyTeam} {isDe ? '(alt)' : '(old)'}</option>}
                        {teamUsers.some((t) => t.role === 'STAFF') && (
                          <optgroup label={isDe ? 'Mitarbeiter (Staff)' : 'Staff'}>
                            {teamUsers.filter((t) => t.role === 'STAFF').map((t) => <option key={t.id} value={t.name}>{t.name}</option>)}
                          </optgroup>
                        )}
                        {teamUsers.some((t) => t.role !== 'STAFF') && (
                          <optgroup label={isDe ? 'Administratoren' : 'Admins'}>
                            {teamUsers.filter((t) => t.role !== 'STAFF').map((t) => <option key={t.id} value={t.name}>{t.name}</option>)}
                          </optgroup>
                        )}
                      </select>
                      {!editAssignLoading && teamUsers.length === 0 && (
                        <span style={{ display: 'block', fontSize: '0.72rem', color: '#b45309', marginTop: 3 }}>
                          {isDe ? 'Keine Benutzer gefunden – in der Benutzerverwaltung anlegen.' : 'No users found – create them in User Management.'}
                        </span>
                      )}</label>
                    <label><span style={lbl}>{isDe ? 'Mandanten-Nr.' : 'Client no.'}</span>
                      <input value={c.client_number} disabled style={{ ...inp, background: '#f1f5f9', color: '#64748b' }} /></label>
                    <div style={{ gridColumn: '1 / -1' }}>
                      <span style={lbl}>{isDe ? 'Zugewiesene Mitarbeiter (sehen diesen Mandanten im Staff-Portal)' : 'Assigned staff (see this client in the staff portal)'}</span>
                      {editAssignLoading ? (
                        <div style={{ fontSize: '0.8rem', color: '#64748b', padding: '0.4rem 0' }}>{isDe ? 'Lädt …' : 'Loading …'}</div>
                      ) : teamUsers.filter((t) => t.role === 'STAFF').length === 0 ? (
                        <div style={{ fontSize: '0.8rem', color: '#64748b', padding: '0.4rem 0' }}>
                          {isDe ? 'Noch keine Mitarbeiter – in der Benutzerverwaltung anlegen.' : 'No staff yet – create them in User Management.'}
                        </div>
                      ) : (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', maxHeight: 132, overflowY: 'auto', border: '1px solid #e2e8f0', borderRadius: 8, padding: '0.5rem' }}>
                          {teamUsers.filter((t) => t.role === 'STAFF').map((t) => {
                            const on = editAssigned.includes(t.id);
                            return (
                              <label
                                key={t.id}
                                style={{
                                  display: 'inline-flex', alignItems: 'center', gap: 6, padding: '0.3rem 0.6rem', borderRadius: 999,
                                  border: on ? '1px solid #1d4ed8' : '1px solid #cbd5e1', background: on ? '#eff6ff' : '#ffffff',
                                  color: on ? '#1d4ed8' : '#0f172a', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer',
                                }}
                              >
                                <input
                                  type="checkbox"
                                  checked={on}
                                  onChange={(e) =>
                                    setEditAssigned((prev) => (e.target.checked ? [...prev, t.id] : prev.filter((x) => x !== t.id)))
                                  }
                                />
                                {t.name}
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </div>
                    <label style={{ gridColumn: '1 / -1' }}><span style={lbl}>{isDe ? 'Neues Passwort (optional, mind. 6 Zeichen)' : 'New password (optional, min. 6 characters)'}</span>
                      <span style={{ position: 'relative', display: 'block' }}>
                        <input
                          type={showEditPassword ? 'text' : 'password'}
                          value={editForm.password}
                          onChange={set('password')}
                          autoComplete="new-password"
                          placeholder={isDe ? 'Leer lassen = Passwort bleibt gleich' : 'Leave empty to keep the current password'}
                          style={{ ...inp, paddingRight: '2.4rem' }}
                        />
                        <button
                          type="button"
                          onClick={() => setShowEditPassword((v) => !v)}
                          aria-label={showEditPassword ? (isDe ? 'Verbergen' : 'Hide') : (isDe ? 'Anzeigen' : 'Show')}
                          style={{ position: 'absolute', right: 6, top: '50%', transform: 'translateY(-50%)', border: 'none', background: 'transparent', cursor: 'pointer', fontSize: '0.9rem' }}
                        >
                          {showEditPassword ? '🙈' : '👁'}
                        </button>
                      </span></label>
                  </div>
                );
              })()}
              <p style={{ margin: '0.75rem 0 0', fontSize: '0.75rem', color: '#64748b' }}>
                {isDe
                  ? 'Die E-Mail ist auch der Login des Mandanten. Die Mandanten-Nr. kann nicht geändert werden (Ordner & DATEV).'
                  : "The email is also the client's login. The client no. can't be changed (folders & DATEV)."}
              </p>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '0.9rem' }}>
                <button
                  type="button"
                  onClick={() => setEditOpen(false)}
                  style={{ padding: '0.45rem 0.9rem', borderRadius: 8, border: '1px solid #cbd5e1', background: '#ffffff', fontWeight: 700, cursor: 'pointer' }}
                >
                  {isDe ? 'Abbrechen' : 'Cancel'}
                </button>
                <button
                  type="button"
                  disabled={savingEdit}
                  onClick={saveEditClient}
                  style={{ padding: '0.45rem 1rem', borderRadius: 8, border: 'none', background: '#1d4ed8', color: '#ffffff', fontWeight: 800, cursor: savingEdit ? 'not-allowed' : 'pointer' }}
                >
                  {savingEdit ? '...' : (isDe ? 'Speichern' : 'Save')}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Change client password modal */}
        {passwordTarget && (
          <div
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(15, 23, 42, 0.55)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 9999,
              padding: '1rem',
            }}
          >
            <div style={{ background: '#ffffff', borderRadius: 14, width: '100%', maxWidth: 420, padding: '1.25rem', boxShadow: '0 20px 50px rgba(0,0,0,0.25)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
                <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 900, color: '#0f172a' }}>
                  {isDe ? 'Kunden-Passwort ändern' : 'Change Client Password'}
                </h3>
                <button type="button" onClick={() => setPasswordTarget(null)} style={{ border: 'none', background: 'none', cursor: 'pointer', color: '#64748b' }}>
                  <X size={18} />
                </button>
              </div>
              <p style={{ margin: '0 0 0.75rem', fontSize: '0.8rem', color: '#475569' }}>
                <strong>{passwordTarget.name}</strong> · KdNr {passwordTarget.client_number} ({passwordTarget.email || '—'})
              </p>
              <input
                type="text"
                value={newClientPassword}
                onChange={(e) => setNewClientPassword(e.target.value)}
                placeholder={isDe ? 'Neues Passwort (mind. 6 Zeichen)' : 'New password (min 6 chars)'}
                autoFocus
                style={{ width: '100%', padding: '0.55rem 0.75rem', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: '0.85rem', boxSizing: 'border-box', marginBottom: '0.9rem' }}
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                <button
                  type="button"
                  onClick={() => setPasswordTarget(null)}
                  style={{ padding: '0.45rem 0.9rem', borderRadius: 8, border: '1px solid #cbd5e1', background: '#ffffff', fontWeight: 700, cursor: 'pointer' }}
                >
                  {isDe ? 'Abbrechen' : 'Cancel'}
                </button>
                <button
                  type="button"
                  disabled={savingPassword || newClientPassword.trim().length < 6}
                  onClick={async () => {
                    const target = passwordTarget;
                    const pass = newClientPassword.trim();
                    if (!target || pass.length < 6) return;
                    setSavingPassword(true);
                    try {
                      const res = await fetch(`${API_BASE}/admin/clients/${encodeURIComponent(target.client_id)}/password`, {
                        method: 'POST',
                        headers: {
                          'Content-Type': 'application/json',
                          ...(token ? { Authorization: `Bearer ${token}` } : {}),
                        },
                        body: JSON.stringify({
                          newPassword: pass,
                          clientNumber: target.client_number,
                          email: target.email,
                        }),
                      });
                      const data = await res.json();
                      if (!res.ok || !data.ok) {
                        error(data.error || 'Failed to update password');
                      } else {
                        setSavedPasswordsByClient((prev) => ({ ...prev, [target.client_id]: pass }));
                        setPasswordTarget(null);
                        success(isDe ? 'Passwort geändert' : 'Password updated');
                      }
                    } catch {
                      error(isDe ? 'Verbindungsfehler' : 'Connection error');
                    } finally {
                      setSavingPassword(false);
                    }
                  }}
                  style={{
                    padding: '0.45rem 1rem',
                    borderRadius: 8,
                    border: 'none',
                    background: newClientPassword.trim().length < 6 ? '#94a3b8' : '#1d4ed8',
                    color: '#ffffff',
                    fontWeight: 800,
                    cursor: savingPassword || newClientPassword.trim().length < 6 ? 'not-allowed' : 'pointer',
                  }}
                >
                  {savingPassword ? '...' : (isDe ? 'Speichern' : 'Save')}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Delete client confirmation */}
        {deleteTarget && (
          <div
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(15, 23, 42, 0.55)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 9999,
            }}
          >
            <div
              style={{
                background: '#ffffff',
                borderRadius: '1rem',
                padding: '1.5rem',
                width: '92%',
                maxWidth: 460,
                display: 'flex',
                flexDirection: 'column',
                gap: '0.8rem',
                border: '2px solid #fecaca',
              }}
            >
              <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 900, color: '#b91c1c', display: 'flex', alignItems: 'center', gap: 8 }}>
                <AlertTriangle size={20} />
                {isDe ? 'Mandant wirklich löschen?' : 'Do you want to delete the client?'}
              </h3>
              <p style={{ margin: 0, fontSize: '0.85rem', color: '#334155', lineHeight: 1.5 }}>
                <strong>
                  {deleteTarget.client_number} · {deleteTarget.name}
                </strong>
                <br />
                {isDe
                  ? 'Gelöscht werden: Login, alle Daten und Dokumente, der Server-Ordner und der Ordner in Google Drive. Das kann nicht rückgängig gemacht werden.'
                  : 'This deletes the login, all data and documents, the server folder and the Google Drive folder. This cannot be undone.'}
              </p>
              <label style={{ fontSize: '0.78rem', fontWeight: 700, color: '#475569' }}>
                {isDe
                  ? `Zur Bestätigung die Mandantennummer eingeben: ${deleteTarget.client_number}`
                  : `Type the client number to confirm: ${deleteTarget.client_number}`}
              </label>
              <input
                autoFocus
                value={deleteConfirmNo}
                onChange={(e) => setDeleteConfirmNo(e.target.value)}
                placeholder={String(deleteTarget.client_number)}
                style={{ padding: '0.5rem 0.7rem', borderRadius: 8, border: '1px solid #fca5a5', fontSize: '0.9rem' }}
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '0.25rem' }}>
                <button
                  type="button"
                  disabled={deletingClient}
                  onClick={() => {
                    setDeleteTarget(null);
                    setDeleteConfirmNo('');
                  }}
                  style={{ padding: '0.5rem 1rem', borderRadius: 8, border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer', fontWeight: 700 }}
                >
                  {isDe ? 'Abbrechen' : 'Cancel'}
                </button>
                <button
                  type="button"
                  disabled={deletingClient || deleteConfirmNo.trim() !== String(deleteTarget.client_number).trim()}
                  onClick={handleDeleteClient}
                  style={{
                    padding: '0.5rem 1.15rem',
                    borderRadius: 8,
                    border: 'none',
                    background: deleteConfirmNo.trim() === String(deleteTarget.client_number).trim() ? '#dc2626' : '#fca5a5',
                    color: '#fff',
                    fontWeight: 800,
                    cursor: deletingClient ? 'wait' : 'pointer',
                  }}
                >
                  {deletingClient ? '...' : isDe ? 'Endgültig löschen' : 'Delete permanently'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Back Bar */}
        <div>
          <button
            type="button"
            onClick={() => {
              pendingClientNo.current = null;
              setSelectedClient(null);
              setHighlightedField(null);
              setHighlightActionBar(false);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.45rem',
              padding: '0.5rem 0.95rem',
              borderRadius: '0.6rem',
              border: '1px solid #cbd5e1',
              background: '#ffffff',
              color: '#0f172a',
              fontSize: '0.84rem',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <ArrowLeft size={15} />
            {isDe ? 'Mandantenübersicht' : 'Client overview'}
          </button>
        </div>

        {/* 1. Header & Fixed-Order Action Bar Card */}
        <div
          style={{
            background: '#ffffff',
            borderRadius: '1rem',
            border: c.dunning_flagged ? '1.5px solid #fca5a5' : '1px solid #e2e8f0',
            padding: '1.35rem 1.5rem',
            boxShadow: '0 4px 14px rgba(15, 23, 42, 0.03)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.9rem', flexWrap: 'wrap' }}>
              <div
                style={{
                  width: 48,
                  height: 48,
                  borderRadius: '0.8rem',
                  background: c.dunning_flagged ? '#fef2f2' : '#ecfdf5',
                  border: `1px solid ${c.dunning_flagged ? '#fecaca' : '#a7f3d0'}`,
                  color: c.dunning_flagged ? '#dc2626' : '#059669',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontWeight: 900,
                  fontSize: '1.05rem',
                }}
              >
                {initials(c.name)}
              </div>

              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                  <h2
                    style={{
                      margin: 0,
                      fontSize: '1.35rem',
                      fontWeight: 900,
                      color: c.dunning_flagged ? '#dc2626' : '#0f172a',
                    }}
                  >
                    {c.name}
                  </h2>

                  {c.dunning_flagged && (
                    <button
                      type="button"
                      onClick={() =>
                        info(
                          isDe
                            ? `${c.overdue_invoices_count} überfällige Rechnung(en) · ${c.open_invoices_amount.toFixed(2)} € offen`
                            : `${c.overdue_invoices_count} overdue invoice(s) · ${c.open_invoices_amount.toFixed(2)} € open`
                        )
                      }
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.4rem',
                        padding: '0.35rem 0.75rem',
                        borderRadius: '0.5rem',
                        border: '1px solid #f87171',
                        background: '#fef2f2',
                        color: '#b91c1c',
                        fontSize: '0.78rem',
                        fontWeight: 800,
                        cursor: 'pointer',
                      }}
                    >
                      <AlertTriangle size={14} />
                      {isDe
                        ? `Mahnung: bitte klären · ${c.overdue_invoices_count} überfällig · ${c.open_invoices_amount.toFixed(2)} € offen`
                        : `Dunning: please clarify · ${c.overdue_invoices_count} overdue invoice(s) · ${c.open_invoices_amount.toFixed(2)} € open`}
                    </button>
                  )}
                </div>

                <div style={{ display: 'flex', gap: '0.45rem', marginTop: '0.4rem', flexWrap: 'wrap' }}>
                  <span style={{ padding: '2px 8px', borderRadius: 6, background: '#f1f5f9', color: '#475569', fontSize: '0.75rem', fontWeight: 700 }}>
                    KdNr {c.client_number}
                  </span>
                  <span
                    style={{
                      padding: '2px 8px',
                      borderRadius: 6,
                      background: c.status === 'aktiv' ? '#dcfce7' : '#e2e8f0',
                      color: c.status === 'aktiv' ? '#15803d' : '#475569',
                      fontSize: '0.75rem',
                      fontWeight: 800,
                    }}
                  >
                    {c.status === 'aktiv' ? (isDe ? 'Aktiv' : 'Active') : isDe ? 'Archiviert' : 'Archived'}
                  </span>
                  <span style={{ padding: '2px 8px', borderRadius: 6, background: '#f1f5f9', color: '#475569', fontSize: '0.75rem', fontWeight: 700 }}>
                    {c.legal_form}
                  </span>
                  <span style={{ padding: '2px 8px', borderRadius: 6, background: '#f1f5f9', color: '#475569', fontSize: '0.75rem', fontWeight: 700 }}>
                    {c.industry}
                  </span>
                </div>

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.75rem',
                    marginTop: '0.55rem',
                    flexWrap: 'wrap',
                    fontSize: '0.8rem',
                    color: '#475569',
                  }}
                >
                  <span style={{ fontWeight: 700, color: '#64748b' }}>
                    {isDe ? 'Login-Daten:' : 'Login info:'}
                  </span>
                  <span>
                    <strong style={{ color: '#0f172a' }}>{isDe ? 'Name:' : 'Name:'}</strong> {c.name || '—'}
                  </span>
                  <span style={{ color: '#cbd5e1' }}>•</span>
                  <span>
                    <strong style={{ color: '#0f172a' }}>{isDe ? 'Mandanten-Nr.:' : 'Client No:'}</strong> {c.client_number || '—'}
                  </span>
                  <span style={{ color: '#cbd5e1' }}>•</span>
                  <span>
                    <strong style={{ color: '#0f172a' }}>Email:</strong> {c.email || '—'}
                  </span>
                  <span style={{ color: '#cbd5e1' }}>•</span>
                  {isAdmin && (
                  <span>
                    <strong style={{ color: '#0f172a' }}>{isDe ? 'Passwort:' : 'Password:'}</strong>{' '}
                    <code style={{ background: '#f1f5f9', padding: '1px 6px', borderRadius: 4, fontSize: '0.78rem' }}>
                      {showLoginPassword && savedPasswordsByClient[c.client_id] ? savedPasswordsByClient[c.client_id] : '••••••••'}
                    </code>
                    <button
                      type="button"
                      onClick={async () => {
                        if (showLoginPassword) {
                          setShowLoginPassword(false);
                          return;
                        }
                        if (savedPasswordsByClient[c.client_id]) {
                          setShowLoginPassword(true);
                          return;
                        }
                        try {
                          const res = await fetch(`${API_BASE}/admin/clients/${encodeURIComponent(c.client_id)}/password`, {
                            headers: token ? { Authorization: `Bearer ${token}` } : {},
                          });
                          const data = await res.json().catch(() => ({}));
                          if (res.ok && data.ok && data.password) {
                            setSavedPasswordsByClient((prev) => ({ ...prev, [c.client_id]: data.password }));
                            setShowLoginPassword(true);
                            return;
                          }
                          const reason = String(data.reason || '');
                          error(
                            reason === 'client_changed'
                              ? (isDe
                                  ? 'Der Mandant hat sein eigenes Passwort gesetzt – dieses wird nicht lesbar gespeichert. Über „Mandant bearbeiten" können Sie ein neues setzen.'
                                  : 'The client set his own password – it is not stored in readable form. You can set a new one via "Edit client".')
                              : reason === 'no_key'
                                ? (isDe
                                    ? 'Passwort-Anzeige ist auf dem Server noch nicht eingerichtet (CLIENT_PASSWORD_KEY fehlt).'
                                    : 'Password view is not set up on the server yet (CLIENT_PASSWORD_KEY missing).')
                                : reason === 'not_stored'
                                  ? (isDe
                                      ? 'Für diesen Mandanten ist noch kein Passwort gespeichert (vor dieser Funktion gesetzt). Über „Mandant bearbeiten" ein neues setzen – danach ist es jederzeit sichtbar.'
                                      : 'No password stored for this client yet (it was set before this feature). Set a new one via "Edit client" – after that you can always view it.')
                                  : (data.error || (isDe ? 'Passwort konnte nicht geladen werden.' : 'Could not load the password.'))
                          );
                        } catch {
                          error(isDe ? 'Verbindungsfehler' : 'Connection error');
                        }
                      }}
                      aria-label={showLoginPassword ? (isDe ? 'Passwort verbergen' : 'Hide password') : (isDe ? 'Passwort anzeigen' : 'Show password')}
                      title={showLoginPassword ? (isDe ? 'Verbergen' : 'Hide') : (isDe ? 'Anzeigen' : 'Show')}
                      style={{ marginLeft: 4, padding: 2, border: 'none', background: 'transparent', color: '#475569', cursor: 'pointer', verticalAlign: 'middle', display: 'inline-flex' }}
                    >
                      {showLoginPassword && savedPasswordsByClient[c.client_id] ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </span>
                  )}
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => openEditClient(c)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                        padding: '2px 8px',
                        borderRadius: 6,
                        border: '1px solid #cbd5e1',
                        background: '#ffffff',
                        color: '#0f172a',
                        fontSize: '0.72rem',
                        fontWeight: 800,
                        cursor: 'pointer',
                      }}
                    >
                      <Pencil size={12} />
                      {isDe ? 'Mandant bearbeiten' : 'Edit client'}
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div style={{ fontSize: '1.85rem', fontWeight: 900, color: pctColor }}>
              {c.progress}%
            </div>
          </div>

          {/* Fixed-Order Action Bar */}
          <div
            style={{
              marginTop: '1.1rem',
              paddingTop: '1rem',
              borderTop: '1px solid #e2e8f0',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.65rem',
              background: highlightActionBar ? '#eff6ff' : 'transparent',
              borderRadius: highlightActionBar ? '0.6rem' : 0,
              padding: highlightActionBar ? '0.75rem' : '1rem 0 0',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '0.76rem', fontWeight: 700, color: '#64748b', marginRight: '0.25rem' }}>
                {isDe ? 'Eingänge aus der App:' : 'Items from the app:'}
              </span>

              {[
                {
                  label: isDe ? 'Stammdaten' : 'Company details',
                  data: c.app_counts.company_details,
                  onClick: () => onOpenCompanyDetails && onOpenCompanyDetails(),
                },
                {
                  label: isDe ? 'Verträge' : 'Contracts',
                  data: c.app_counts.contracts,
                  onClick: () => (onOpenContracts ? onOpenContracts(c.client_id) : info(`${c.name} — Contracts (${c.app_counts.contracts.count})`)),
                },
                {
                  label: isDe ? 'Korrespondenz' : 'Correspondence',
                  data: c.app_counts.correspondence,
                  onClick: () => (onOpenCorrespondence ? onOpenCorrespondence(c.client_id) : info(`${c.name} — Correspondence (${c.app_counts.correspondence.count})`)),
                },
                {
                  label: isDe ? 'Buchhaltung' : 'Bookkeeping',
                  data: c.app_counts.bookkeeping,
                  onClick: () => (onOpenBookkeeping ? onOpenBookkeeping(c.client_id) : info(`${c.name} — Bookkeeping (${c.app_counts.bookkeeping.count})`)),
                },
                {
                  label: isDe ? 'Lohn' : 'Payroll',
                  data: c.app_counts.payroll,
                  onClick: () => (onOpenPayroll ? onOpenPayroll(c.client_id) : info(`${c.name} — Payroll (${c.app_counts.payroll.count})`)),
                },
              ].map((area, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={area.onClick}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.4rem',
                    padding: '0.42rem 0.75rem',
                    borderRadius: '0.55rem',
                    border: '1px solid #cbd5e1',
                    background: '#f8fafc',
                    color: '#0f172a',
                    fontSize: '0.8rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  <span>{area.label}</span>
                  <span
                    style={{
                      padding: '1px 6px',
                      borderRadius: 999,
                      fontSize: '0.7rem',
                      fontWeight: 800,
                      background: area.data.urgent
                        ? '#dc2626'
                        : area.data.count > 0
                          ? '#2563eb'
                          : '#e2e8f0',
                      color: area.data.count > 0 ? '#ffffff' : '#64748b',
                    }}
                  >
                    {area.data.count}
                  </span>
                </button>
              ))}

              <button
                type="button"
                onClick={() => (onOpenTodos ? onOpenTodos(c.client_id) : info(`${c.name} — To-dos (${c.todos_open_count} open, ${c.todos_overdue_count} overdue)`))}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  padding: '0.42rem 0.8rem',
                  borderRadius: '0.55rem',
                  border: '1px solid #c4b5fd',
                  background: '#ede9fe',
                  color: '#5b21b6',
                  fontSize: '0.8rem',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                <span>To-dos</span>
                {c.todos_overdue_count > 0 && (
                  <span style={{ padding: '1px 6px', borderRadius: 6, background: '#991b1b', color: '#fff', fontSize: '0.7rem' }}>
                    {c.todos_overdue_count} {isDe ? 'überfällig' : 'overdue'}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => (onOpenClientFolders ? onOpenClientFolders(c.name) : info(`Vault / Google Drive: ${c.name}`))}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.35rem',
                  padding: '0.42rem 0.8rem',
                  borderRadius: '0.55rem',
                  border: '1px solid #cbd5e1',
                  background: '#ffffff',
                  color: '#0f172a',
                  fontSize: '0.8rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                <span>Google Drive</span>
                <ExternalLink size={13} />
              </button>

              <button
                type="button"
                onClick={() => (onOpenInvoices ? onOpenInvoices(c.client_id) : info(`${c.name} — ${c.unpaid_invoices_count} unpaid (${c.worst_invoice_stage})`))}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  padding: '0.42rem 0.8rem',
                  borderRadius: '0.55rem',
                  border: '1px solid #cbd5e1',
                  background: '#ffffff',
                  color: '#0f172a',
                  fontSize: '0.8rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                <span>{isDe ? 'Rechnungen' : 'Invoices'}</span>
                {c.unpaid_invoices_count > 0 && (
                  <span style={{ padding: '1px 7px', borderRadius: 6, background: '#fef2f2', color: '#b91c1c', border: '1px solid #fecaca', fontSize: '0.7rem', fontWeight: 800 }}>
                    {c.unpaid_invoices_count} · {c.worst_invoice_stage}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => (onOpenCrm ? onOpenCrm(c.client_id) : info(`${c.name} — CRM (${c.crm_open_count} open follow-ups)`))}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  padding: '0.42rem 0.8rem',
                  borderRadius: '0.55rem',
                  border: '1px solid #cbd5e1',
                  background: '#ffffff',
                  color: '#0f172a',
                  fontSize: '0.8rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                <span>CRM</span>
                {c.crm_open_count > 0 && (
                  <span style={{ padding: '1px 6px', borderRadius: 6, background: '#fef3c7', color: '#b45309', fontSize: '0.7rem', fontWeight: 800 }}>
                    ⏰ {c.crm_open_count}
                  </span>
                )}
              </button>

              {isAdmin && (
              <div style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                <span style={{ fontSize: '0.74rem', color: '#b45309', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                  <Lock size={12} /> Admin:
                </span>
                <button
                  type="button"
                  onClick={() => handleToggleArchive(c, c.status === 'aktiv')}
                  style={{
                    padding: '0.38rem 0.75rem',
                    borderRadius: '0.5rem',
                    border: '1px solid #cbd5e1',
                    background: '#f8fafc',
                    color: '#334155',
                    fontSize: '0.78rem',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  {c.status === 'aktiv' ? (isDe ? 'Archivieren' : 'Archive') : isDe ? 'Reaktivieren' : 'Reactivate'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDeleteConfirmNo('');
                    setDeleteTarget(c);
                  }}
                  style={{
                    padding: '0.38rem 0.75rem',
                    borderRadius: '0.5rem',
                    border: '1px solid #fecaca',
                    background: '#fef2f2',
                    color: '#b91c1c',
                    fontSize: '0.78rem',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  {isDe ? 'Mandant löschen' : 'Delete client'}
                </button>
              </div>
              )}
            </div>
          </div>
        </div>

        {/* 2. Documents (11) & Internal Tasks (8) Split Grid */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: '1rem', alignItems: 'start' }}>
          {/* Left: 11 Documents */}
          <div style={{ background: '#ffffff', borderRadius: '1rem', border: '1px solid #e2e8f0', padding: '1.25rem' }}>
            <input
              ref={staffUploadInputRef}
              type="file"
              accept=".pdf,.jpg,.jpeg,.png"
              style={{ display: 'none' }}
              onChange={handleStaffFileChosen}
            />
            <h3 style={{ margin: '0 0 0.85rem', fontSize: '1rem', fontWeight: 900, color: '#0f172a' }}>
              {isDe ? 'Unterlagen (11)' : 'Documents'}
            </h3>
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              {DOC_META.map((meta, idx) => {
                const doc = c.documents?.[meta.key] || {
                  key: meta.key,
                  present: false,
                  value: '',
                  filename: null,
                  file_source: 'none',
                  origin: null,
                };
                const isHighlighted = highlightedField === meta.key;

                return (
                  <div
                    key={meta.key}
                    ref={(el) => {
                      if (isHighlighted && el) {
                        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                      }
                    }}
                    style={{
                      padding: '0.65rem 0.65rem',
                      borderTop: isHighlighted ? '2px solid #f59e0b' : idx > 0 ? '1px solid #f1f5f9' : 'none',
                      borderRight: isHighlighted ? '2px solid #f59e0b' : 'none',
                      borderBottom: isHighlighted ? '2px solid #f59e0b' : 'none',
                      borderLeft: isHighlighted ? '2px solid #f59e0b' : 'none',
                      background: isHighlighted ? '#fef3c7' : 'transparent',
                      borderRadius: isHighlighted ? 8 : 0,
                      boxShadow: isHighlighted ? '0 0 0 2px rgba(245, 158, 11, 0.2)' : 'none',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.45rem',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: '0.86rem', fontWeight: 700, color: '#0f172a' }}>
                          {isDe ? meta.labelDe : meta.labelEn}
                        </span>

                        {doc.origin === 'client' && ['tax_number', 'bg', 'bg_pin', 'company_number'].includes(meta.key) && (
                          <span style={{ padding: '1px 7px', borderRadius: 6, background: '#dcfce7', color: '#15803d', fontSize: '0.68rem', fontWeight: 800 }}>
                            {isDe ? 'vom Mandanten' : 'from client'}
                          </span>
                        )}
                        {doc.origin === 'internal' && (
                          <span style={{ padding: '1px 7px', borderRadius: 6, background: '#dbeafe', color: '#1d4ed8', fontSize: '0.68rem', fontWeight: 800 }}>
                            {isDe ? 'intern besorgt' : 'obtained internally'}
                          </span>
                        )}

                        {doc.present && doc.filename && (
                          <span
                            title={isDe ? 'Dokument öffnen' : 'Open document'}
                            onClick={async () => {
                              const url = doc.document_id
                                ? `${API_BASE}/documents/${doc.document_id}/view`
                                : `${API_BASE}/admin/company-details/${encodeURIComponent(c.client_id)}/document?filename=${encodeURIComponent(String(doc.filename || ''))}`;
                              try {
                                await openAuthenticatedFileInNewTab(url);
                              } catch (e: any) {
                                info(`${isDe ? 'Dokument nicht gefunden' : 'Document not found'}: ${doc.filename} (${e?.message || ''})`);
                              }
                            }}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              padding: '2px 8px',
                              borderRadius: 6,
                              background: '#eff6ff',
                              border: '1px solid #bfdbfe',
                              color: '#1d4ed8',
                              fontSize: '0.73rem',
                              fontWeight: 700,
                              cursor: 'pointer',
                            }}
                          >
                            <FileText size={12} />
                            {doc.filename}
                          </span>
                        )}

                        {doc.present && doc.file_source !== 'none' && (
                          <span style={{ padding: '1px 6px', borderRadius: 5, background: '#f1f5f9', color: '#64748b', fontSize: '0.68rem', fontWeight: 700 }}>
                            {formatSourceTag(doc.file_source)}
                          </span>
                        )}
                        {doc.present && !doc.filename && (
                          <span style={{ padding: '1px 6px', borderRadius: 5, background: '#f8fafc', color: '#94a3b8', fontSize: '0.68rem', fontWeight: 600 }}>
                            {isDe ? 'kein Dokument' : 'no file'}
                          </span>
                        )}
                      </div>

                      {/* Upload ("Scan" / "by office") + Value + Toggle */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginLeft: 'auto', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          title={isDe ? 'Gescanntes Dokument hochladen (Scan)' : 'Upload scanned document (scan)'}
                          disabled={updatingKey === `upload_${meta.key}_scan`}
                          onClick={() => triggerStaffDocPicker(meta.key, 'scan')}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 3,
                            padding: '3px 7px',
                            borderRadius: 6,
                            border: '1px solid #cbd5e1',
                            background: '#f8fafc',
                            color: '#475569',
                            fontSize: '0.68rem',
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          <Camera size={11} />
                          <span>Scan</span>
                        </button>

                        <button
                          type="button"
                          title={isDe ? 'Kanzlei-Dokument hochladen (von Kanzlei)' : 'Upload office document (by office)'}
                          disabled={updatingKey === `upload_${meta.key}_by_office`}
                          onClick={() => triggerStaffDocPicker(meta.key, 'by_office')}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 3,
                            padding: '3px 7px',
                            borderRadius: 6,
                            border: '1px solid #bfdbfe',
                            background: '#eff6ff',
                            color: '#1d4ed8',
                            fontSize: '0.68rem',
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          <Paperclip size={11} />
                          <span>{isDe ? 'Kanzlei' : 'Office'}</span>
                        </button>

                        {meta.placeholder && (
                          <input
                            value={localDocValues[meta.key] ?? ''}
                            placeholder={meta.placeholder}
                            onChange={(e) => setLocalDocValues((prev) => ({ ...prev, [meta.key]: e.target.value }))}
                            onBlur={() => {
                              const nextVal = (localDocValues[meta.key] ?? '').trim();
                              if (nextVal !== (doc.value || '')) {
                                patchClient(
                                  { update_doc_value: { key: meta.key, value: nextVal } },
                                  `val_${meta.key}`,
                                  isDe ? 'Wert gespeichert' : 'Value saved'
                                );
                              }
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                            }}
                            style={{
                              width: 135,
                              padding: '4px 8px',
                              borderRadius: 6,
                              border: '1px solid #cbd5e1',
                              background: '#f8fafc',
                              fontSize: '0.76rem',
                              fontWeight: 600,
                              color: '#0f172a',
                            }}
                          />
                        )}

                        <span style={{ fontSize: '0.74rem', fontWeight: 700, color: doc.present ? '#059669' : '#94a3b8', minWidth: 46, textAlign: 'right' }}>
                          {doc.present ? (isDe ? 'Vorhanden' : 'Present') : isDe ? 'Fehlt' : 'Missing'}
                        </span>

                        <button
                          type="button"
                          disabled={updatingKey === `doc_${meta.key}`}
                          onClick={() =>
                            patchClient(
                              { toggle_doc: { key: meta.key, present: !doc.present, source: 'client' } },
                              `doc_${meta.key}`
                            )
                          }
                          style={{
                            width: 40,
                            height: 22,
                            borderRadius: 999,
                            border: 'none',
                            padding: 2,
                            background: doc.present ? '#10b981' : '#cbd5e1',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: doc.present ? 'flex-end' : 'flex-start',
                            transition: 'background 0.15s',
                          }}
                        >
                          <span style={{ width: 18, height: 18, borderRadius: '50%', background: '#ffffff', boxShadow: '0 1px 2px rgba(0,0,0,0.2)' }} />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right: 8 Internal Tasks */}
          <div style={{ background: '#ffffff', borderRadius: '1rem', border: '1px solid #e2e8f0', padding: '1.25rem' }}>
            <h3 style={{ margin: '0 0 0.85rem', fontSize: '1rem', fontWeight: 900, color: '#0f172a' }}>
              {isDe ? 'Interne Aufgaben (8)' : 'Internal tasks'}
            </h3>
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              {TASK_META.map((meta, idx) => {
                const task = c.internal_tasks?.[meta.key] || { key: meta.key, done: false, origin: null };
                const lockedByClient = task.done && task.origin === 'client';
                const isHighlighted = highlightedField === meta.key;

                return (
                  <div
                    key={meta.key}
                    ref={(el) => {
                      if (isHighlighted && el) {
                        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                      }
                    }}
                    style={{
                      padding: '0.72rem 0.65rem',
                      borderTop: isHighlighted ? '2px solid #f59e0b' : idx > 0 ? '1px solid #f1f5f9' : 'none',
                      borderRight: isHighlighted ? '2px solid #f59e0b' : 'none',
                      borderBottom: isHighlighted ? '2px solid #f59e0b' : 'none',
                      borderLeft: isHighlighted ? '2px solid #f59e0b' : 'none',
                      background: isHighlighted ? '#fef3c7' : 'transparent',
                      borderRadius: isHighlighted ? 8 : 0,
                      boxShadow: isHighlighted ? '0 0 0 2px rgba(245, 158, 11, 0.2)' : 'none',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '0.5rem',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <span style={{ fontSize: '0.86rem', fontWeight: 700, color: '#0f172a' }}>
                        {isDe ? meta.labelDe : meta.labelEn}
                      </span>
                      {lockedByClient && (
                        <span style={{ padding: '1px 7px', borderRadius: 6, background: '#dcfce7', color: '#15803d', fontSize: '0.68rem', fontWeight: 800 }}>
                          {isDe ? 'vom Mandanten' : 'from client'}
                        </span>
                      )}
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      <span style={{ fontSize: '0.74rem', fontWeight: 700, color: task.done ? '#059669' : '#94a3b8' }}>
                        {task.done ? (isDe ? 'Erledigt' : 'Done') : isDe ? 'Offen' : 'Open'}
                      </span>

                      <button
                        type="button"
                        disabled={updatingKey === `task_${meta.key}`}
                        onClick={() =>
                          patchClient(
                            { toggle_task: { key: meta.key, done: !task.done } },
                            `task_${meta.key}`
                          )
                        }
                        title={lockedByClient ? (isDe ? 'Vom Mandanten geliefert (gesperrt)' : 'Delivered by client (locked)') : ''}
                        style={{
                          width: 40,
                          height: 22,
                          borderRadius: 999,
                          border: 'none',
                          padding: 2,
                          background: task.done ? '#10b981' : '#cbd5e1',
                          opacity: lockedByClient ? 0.65 : 1,
                          cursor: lockedByClient ? 'not-allowed' : 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: task.done ? 'flex-end' : 'flex-start',
                          transition: 'background 0.15s',
                        }}
                      >
                        <span style={{ width: 18, height: 18, borderRadius: '50%', background: '#ffffff', boxShadow: '0 1px 2px rgba(0,0,0,0.2)' }} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* 3. Contact / Tax office / Info Cards */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '1rem' }}>
          <div style={{ background: '#ffffff', borderRadius: '1rem', border: '1px solid #e2e8f0', padding: '1.15rem' }}>
            <div style={{ fontSize: '0.84rem', fontWeight: 800, color: '#0f172a', paddingBottom: '0.5rem', marginBottom: '0.6rem', borderBottom: '1px solid #f1f5f9' }}>
              {isDe ? 'Kontakt' : 'Contact'}
            </div>
            <div style={{ fontSize: '0.84rem', color: '#334155', lineHeight: 1.65 }}>
              <div>{c.street || '—'}</div>
              <div>{c.zip_city || '—'}</div>
              <div>{c.email || '—'}</div>
              <div>{c.phone || '—'}</div>
            </div>
          </div>

          <div style={{ background: '#ffffff', borderRadius: '1rem', border: '1px solid #e2e8f0', padding: '1.15rem' }}>
            <div style={{ fontSize: '0.84rem', fontWeight: 800, color: '#0f172a', paddingBottom: '0.5rem', marginBottom: '0.6rem', borderBottom: '1px solid #f1f5f9' }}>
              {isDe ? 'Finanzamt' : 'Tax office'}
            </div>
            <div style={{ fontSize: '0.84rem', color: '#334155', lineHeight: 1.65 }}>
              <div style={{ fontWeight: 700 }}>{c.tax_office || '—'}</div>
              <div>StNr {c.tax_number || '—'}</div>
            </div>
          </div>

          <div style={{ background: '#ffffff', borderRadius: '1rem', border: '1px solid #e2e8f0', padding: '1.15rem' }}>
            <div style={{ fontSize: '0.84rem', fontWeight: 800, color: '#0f172a', paddingBottom: '0.5rem', marginBottom: '0.6rem', borderBottom: '1px solid #f1f5f9' }}>
              Info
            </div>
            <div style={{ fontSize: '0.84rem', color: '#334155', lineHeight: 1.65 }}>
              <div>{isDe ? 'Gegründet:' : 'Founded:'} {c.founded_date || '—'}</div>
              <div>Team: <strong>{c.team_member || '—'}</strong></div>
            </div>
          </div>
        </div>

        {/* 4. Comment Card */}
        <div style={{ background: '#ffffff', borderRadius: '1rem', border: '1px solid #e2e8f0', padding: '1.25rem' }}>
          <div style={{ fontSize: '0.88rem', fontWeight: 800, color: '#0f172a', marginBottom: '0.6rem' }}>
            {isDe ? 'Kommentar' : 'Comment'}
          </div>
          <textarea
            rows={3}
            value={commentDraft}
            onChange={(e) => setCommentDraft(e.target.value)}
            placeholder={isDe ? 'Interne Notiz zu diesem Mandanten...' : 'Free comment (saved with client record)...'}
            style={{
              width: '100%',
              padding: '0.75rem',
              borderRadius: '0.65rem',
              border: '1px solid #cbd5e1',
              background: '#f8fafc',
              fontSize: '0.85rem',
              marginBottom: '0.75rem',
            }}
          />
          <button
            type="button"
            disabled={updatingKey === 'comment'}
            onClick={() =>
              patchClient(
                { comment: commentDraft },
                'comment',
                isDe ? 'Kommentar gespeichert' : 'Comment saved'
              )
            }
            style={{
              padding: '0.55rem 1.3rem',
              borderRadius: '0.6rem',
              border: 'none',
              background: '#10b981',
              color: '#ffffff',
              fontWeight: 800,
              fontSize: '0.85rem',
              cursor: 'pointer',
            }}
          >
            {isDe ? 'Speichern' : 'Save'}
          </button>
        </div>
      </div>
    );
  }

  // ============================================================================
  // VIEW 1: CLIENT OVERVIEW TABLE ("Screen: clients" / Mandantenübersicht)
  // ============================================================================
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      {/* 1. 5 Key Figures Row */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '0.85rem' }}>
        {[
          { val: keyFigures.active_clients, label: isDe ? 'Aktive Mandanten' : 'Active clients', color: '#0f172a' },
          { val: keyFigures.complete_clients, label: isDe ? 'Vollständig' : 'Complete', color: '#059669' },
          { val: keyFigures.in_progress_clients, label: isDe ? 'In Bearbeitung' : 'In progress', color: '#d97706' },
          { val: keyFigures.open_clients, label: isDe ? 'Offen' : 'Open', color: '#dc2626' },
          { val: keyFigures.todos_overdue_total, label: isDe ? 'To-Dos überfällig' : 'To-dos overdue', color: '#7c3aed' },
        ].map((kpi, idx) => (
          <div
            key={idx}
            style={{
              background: '#ffffff',
              borderRadius: '0.9rem',
              border: '1px solid #e2e8f0',
              padding: '1rem 1.15rem',
              boxShadow: '0 2px 8px rgba(15, 23, 42, 0.02)',
            }}
          >
            <div style={{ fontSize: '1.65rem', fontWeight: 900, color: kpi.color, lineHeight: 1.1 }}>
              {kpi.val}
            </div>
            <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#64748b', marginTop: '0.3rem' }}>
              {kpi.label}
            </div>
          </div>
        ))}
      </div>

      {/* 2. Search, Filter Pills & "+ New client" Bar */}
      <div
        style={{
          background: '#ffffff',
          borderRadius: '0.9rem',
          border: '1px solid #e2e8f0',
          padding: '0.85rem 1rem',
          display: 'flex',
          alignItems: 'center',
          gap: '0.65rem',
          flexWrap: 'wrap',
        }}
      >
        <div ref={searchBoxRef} style={{ position: 'relative', flex: '1 1 240px' }}>
          <Search size={15} style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
          <input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setSugOpen(true);
              setSugIdx(-1);
            }}
            onFocus={() => search.trim() && setSugOpen(true)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown' && suggestions.length) {
                e.preventDefault();
                setSugOpen(true);
                setSugIdx((i) => (i + 1) % suggestions.length);
              } else if (e.key === 'ArrowUp' && suggestions.length) {
                e.preventDefault();
                setSugIdx((i) => (i <= 0 ? suggestions.length - 1 : i - 1));
              } else if (e.key === 'Escape') {
                setSugOpen(false);
                setSugIdx(-1);
              } else if (e.key === 'Enter') {
                if (sugOpen && sugIdx >= 0 && suggestions[sugIdx]) pickSuggestion(suggestions[sugIdx].c);
                else {
                  setSugOpen(false);
                  loadOverview();
                }
              }
            }}
            role="combobox"
            aria-expanded={sugOpen && suggestions.length > 0}
            aria-autocomplete="list"
            aria-controls="client-search-suggestions"
            autoComplete="off"
            placeholder={isDe ? 'Suche: Name, KdNr., StNr., Finanzamt ...' : 'Search: name, client no., tax no., tax office ...'}
            style={{
              width: '100%',
              padding: '0.5rem 2.1rem 0.5rem 2.1rem',
              borderRadius: '0.6rem',
              border: '1px solid #cbd5e1',
              background: '#f8fafc',
              fontSize: '0.84rem',
            }}
          />
          {search && (
            <button
              type="button"
              aria-label={isDe ? 'Suche leeren' : 'Clear search'}
              onClick={() => {
                setSearch('');
                setSugOpen(false);
                setSugIdx(-1);
                // reload the full list after clearing
                setTimeout(() => loadOverview(), 0);
              }}
              style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', border: 'none', background: '#e2e8f0', color: '#475569', borderRadius: 999, width: 20, height: 20, display: 'grid', placeItems: 'center', cursor: 'pointer', padding: 0 }}
            >
              <X size={12} />
            </button>
          )}
          {sugOpen && search.trim() && (
            <div
              id="client-search-suggestions"
              role="listbox"
              style={{ position: 'absolute', left: 0, right: 0, top: 'calc(100% + 6px)', zIndex: 60, background: '#fff', border: '1px solid #e2e8f0', borderRadius: '0.8rem', boxShadow: '0 18px 40px -18px rgba(15,23,42,0.45)', overflow: 'hidden' }}
            >
              {suggestions.length === 0 ? (
                <div style={{ padding: '0.75rem 0.9rem', fontSize: '0.82rem', color: '#64748b' }}>
                  {isDe ? 'Kein Mandant gefunden – Enter sucht in allen Daten.' : 'No client found – press Enter to search all data.'}
                </div>
              ) : (
                <>
                  {suggestions.map((s, i) => {
                    const on = i === sugIdx;
                    return (
                      <div
                        key={s.c.client_id}
                        role="option"
                        aria-selected={on}
                        onMouseEnter={() => setSugIdx(i)}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          pickSuggestion(s.c);
                        }}
                        style={{ display: 'flex', alignItems: 'center', gap: '0.7rem', padding: '0.55rem 0.9rem', cursor: 'pointer', background: on ? '#eff6ff' : '#fff', borderTop: i ? '1px solid #f1f5f9' : 'none' }}
                      >
                        <span style={{ minWidth: 44, textAlign: 'center', fontSize: '0.75rem', fontWeight: 800, color: '#1d4ed8', background: '#e0e7ff', borderRadius: 999, padding: '0.15rem 0.45rem' }}>
                          {highlight(String(s.c.client_number || '—'))}
                        </span>
                        <span style={{ flex: 1, minWidth: 0 }}>
                          <span style={{ display: 'block', fontWeight: 700, fontSize: '0.86rem', color: '#0f172a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {highlight(s.c.name || '—')}
                          </span>
                          {s.value !== s.c.name && s.value !== String(s.c.client_number) && (
                            <span style={{ display: 'block', fontSize: '0.75rem', color: '#64748b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {s.field}: {highlight(s.value)}
                            </span>
                          )}
                        </span>
                        {s.c.status === 'archiv' && (
                          <span style={{ fontSize: '0.7rem', fontWeight: 700, color: '#92400e', background: '#fef3c7', borderRadius: 999, padding: '0.1rem 0.5rem' }}>{isDe ? 'Archiv' : 'Archived'}</span>
                        )}
                        <ChevronRight size={15} color="#94a3b8" />
                      </div>
                    );
                  })}
                  <div style={{ padding: '0.45rem 0.9rem', fontSize: '0.72rem', color: '#94a3b8', background: '#f8fafc', borderTop: '1px solid #f1f5f9' }}>
                    {isDe ? '↑ ↓ wählen · Enter öffnen · Esc schließen' : '↑ ↓ choose · Enter open · Esc close'}
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
          {[
            { key: 'all', label: isDe ? 'Alle' : 'All' },
            { key: 'complete', label: isDe ? 'Vollständig' : 'Complete' },
            { key: 'in_progress', label: isDe ? 'In Bearbeitung' : 'In progress' },
            { key: 'open', label: isDe ? 'Offen' : 'Open' },
          ].map((f) => {
            const active = statusFilter === f.key;
            return (
              <button
                key={f.key}
                type="button"
                onClick={() => setStatusFilter(f.key as any)}
                style={{
                  padding: '0.45rem 0.9rem',
                  borderRadius: 999,
                  border: active ? '1px solid #0f172a' : '1px solid #cbd5e1',
                  background: active ? '#0f172a' : '#ffffff',
                  color: active ? '#ffffff' : '#475569',
                  fontSize: '0.8rem',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                {f.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={loadOverview}
          title="Refresh"
          style={{
            padding: '0.48rem 0.7rem',
            borderRadius: '0.6rem',
            border: '1px solid #cbd5e1',
            background: '#ffffff',
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
          }}
        >
          <RefreshCw size={15} color="#475569" />
        </button>

        {isAdmin && (
        <button
          type="button"
          onClick={() => setNewModalOpen(true)}
          style={{
            padding: '0.5rem 1rem',
            borderRadius: '0.6rem',
            border: 'none',
            background: '#10b981',
            color: '#ffffff',
            fontSize: '0.84rem',
            fontWeight: 800,
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.35rem',
          }}
        >
          <Plus size={16} />
          {isDe ? 'Neuer Mandant' : 'New client'}
        </button>
        )}
      </div>

      {/* 3. Main 10-Column Matrix Table */}
      <div
        style={{
          background: '#ffffff',
          borderRadius: '1rem',
          border: '1px solid #e2e8f0',
          overflowX: 'auto',
          boxShadow: '0 4px 16px rgba(15, 23, 42, 0.03)',
        }}
      >
        {loading ? (
          <div style={{ padding: '2.5rem', textAlign: 'center', color: '#64748b', fontWeight: 600 }}>
            {isDe ? 'Lade Mandantenübersicht...' : 'Loading client overview...'}
          </div>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 1080, fontSize: '0.8rem' }}>
            <thead>
              <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
                <th colSpan={4} />
                <th
                  colSpan={7}
                  style={{
                    textAlign: 'center',
                    padding: '0.45rem',
                    fontSize: '0.68rem',
                    fontWeight: 800,
                    letterSpacing: '0.06em',
                    color: '#475569',
                    borderLeft: '1px solid #e2e8f0',
                    borderRight: '1px solid #e2e8f0',
                  }}
                >
                  {isDe ? 'UNTERLAGEN' : 'DOCUMENTS'}
                </th>
                <th
                  colSpan={3}
                  style={{
                    textAlign: 'center',
                    padding: '0.45rem',
                    fontSize: '0.68rem',
                    fontWeight: 800,
                    letterSpacing: '0.06em',
                    color: '#475569',
                    background: '#f1f5f9',
                    borderRight: '1px solid #e2e8f0',
                  }}
                >
                  {isDe ? 'INTERN' : 'INTERNAL'}
                </th>
                <th colSpan={3} />
              </tr>
              <tr style={{ background: '#f8fafc', borderBottom: '1px solid #cbd5e1', color: '#475569', fontSize: '0.73rem' }}>
                <th
                  onClick={() => handleSortClick('client_number')}
                  style={{ padding: '0.6rem 0.75rem', textAlign: 'left', cursor: 'pointer', whiteSpace: 'nowrap' }}
                >
                  No. <ArrowUpDown size={11} style={{ verticalAlign: 'middle' }} />
                </th>
                <th
                  onClick={() => handleSortClick('name')}
                  style={{ padding: '0.6rem 0.75rem', textAlign: 'left', cursor: 'pointer' }}
                >
                  {isDe ? 'Mandant' : 'Client'} <ArrowUpDown size={11} style={{ verticalAlign: 'middle' }} />
                </th>
                <th style={{ padding: '0.6rem 0.75rem', textAlign: 'left' }}>{isDe ? 'Adresse' : 'Address'}</th>
                <th style={{ padding: '0.6rem 0.75rem', textAlign: 'left' }}>{isDe ? 'Finanzamt' : 'Tax office'}</th>

                {/* 7 Document Columns */}
                {['ID', 'TaxID', 'IBAN', 'TaxNo', 'BG', 'PIN', 'CoNo'].map((h, idx) => (
                  <th
                    key={h}
                    style={{
                      padding: '0.55rem 0.35rem',
                      textAlign: 'center',
                      borderLeft: idx === 0 ? '1px solid #e2e8f0' : 'none',
                    }}
                  >
                    {h}
                  </th>
                ))}

                {/* 3 Internal Columns */}
                {['Agenda', 'Elster', 'TO'].map((h, idx) => (
                  <th
                    key={h}
                    style={{
                      padding: '0.55rem 0.4rem',
                      textAlign: 'center',
                      background: '#f1f5f9',
                      borderLeft: idx === 0 ? '1px solid #e2e8f0' : 'none',
                      borderRight: idx === 2 ? '1px solid #e2e8f0' : 'none',
                    }}
                  >
                    {h}
                  </th>
                ))}

                <th
                  onClick={() => handleSortClick('progress')}
                  style={{ padding: '0.6rem 0.75rem', textAlign: 'left', cursor: 'pointer', whiteSpace: 'nowrap' }}
                >
                  Progress <ArrowUpDown size={11} style={{ verticalAlign: 'middle' }} />
                </th>
                <th style={{ padding: '0.6rem 0.5rem', textAlign: 'center', fontSize: '0.68rem', lineHeight: 1.2 }}>
                  App items<br />
                  <span style={{ fontWeight: 500, color: '#94a3b8' }}>from client</span>
                </th>
                <th style={{ padding: '0.6rem 0.75rem', textAlign: 'left' }}>To-dos</th>
              </tr>
            </thead>
            <tbody>
              {clients.map((c) => {
                const isRed = c.dunning_flagged;
                const rowBg = isRed ? '#fef2f2' : '#ffffff';
                const barColor =
                  c.progress_color === 'green'
                    ? '#10b981'
                    : c.progress_color === 'red'
                      ? '#ef4444'
                      : '#d97706';

                const docCells: Array<{ key: DocKey; ok: boolean }> = [
                  { key: 'id_copy', ok: c.overview_columns.documents.id_copy },
                  { key: 'tax_id', ok: c.overview_columns.documents.tax_id },
                  { key: 'iban', ok: c.overview_columns.documents.iban },
                  { key: 'tax_number', ok: c.overview_columns.documents.tax_number },
                  { key: 'bg', ok: c.overview_columns.documents.bg },
                  { key: 'bg_pin', ok: c.overview_columns.documents.bg_pin },
                  { key: 'company_number', ok: c.overview_columns.documents.company_number },
                ];

                const intCells: Array<{ key: InternalTaskKey; ok: boolean }> = [
                  { key: 'agenda', ok: c.overview_columns.internal.agenda },
                  { key: 'elster', ok: c.overview_columns.internal.elster },
                  { key: 'tax_registration', ok: c.overview_columns.internal.tax_registration },
                ];

                return (
                  <tr
                    key={c.client_id}
                    style={{
                      background: rowBg,
                      borderBottom: '1px solid #e2e8f0',
                      borderLeft: isRed ? '4px solid #dc2626' : '4px solid transparent',
                    }}
                  >
                    <td style={{ padding: '0.75rem', fontWeight: 800, color: '#475569' }}>
                      {c.client_number}
                    </td>
                    <td
                      onClick={() => openClientPage(c)}
                      style={{ padding: '0.75rem', cursor: 'pointer' }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                        <span style={{ fontWeight: 900, color: isRed ? '#dc2626' : '#0f172a', fontSize: '0.86rem' }}>
                          {c.name}
                        </span>
                        {isRed && (
                          <span
                            style={{
                              padding: '1px 6px',
                              borderRadius: 5,
                              background: '#dc2626',
                              color: '#ffffff',
                              fontSize: '0.68rem',
                              fontWeight: 900,
                            }}
                          >
                            ⚠ {c.overdue_invoices_count}
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: 2 }}>
                        {isDe ? 'Mandant' : 'Client'} · {c.legal_form}
                      </div>
                    </td>
                    <td style={{ padding: '0.75rem', color: '#475569', fontSize: '0.76rem', lineHeight: 1.35 }}>
                      <div>{c.street}</div>
                      <div>{c.zip_city}</div>
                    </td>
                    <td style={{ padding: '0.75rem', color: '#475569', fontSize: '0.76rem' }}>
                      {c.tax_office.replace(/^Finanzamt\s+/i, '')}
                    </td>

                    {/* 7 Document Check/Cross Cells */}
                    {docCells.map((cell, idx) => {
                      const cellHoverId = `${c.client_id}_doc_${cell.key}`;
                      const isHov = hoveredCellKey === cellHoverId;
                      return (
                        <td
                          key={cell.key}
                          onClick={() => openClientPage(c, { fieldKey: cell.key })}
                          onMouseEnter={() => setHoveredCellKey(cellHoverId)}
                          onMouseLeave={() => setHoveredCellKey((prev) => (prev === cellHoverId ? null : prev))}
                          title={isDe ? 'Klicken zum Öffnen & Hervorheben' : 'Click to open client at this field'}
                          style={{
                            textAlign: 'center',
                            cursor: 'pointer',
                            borderLeft: idx === 0 ? '1px solid #e2e8f0' : 'none',
                          }}
                        >
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              width: 28,
                              height: 28,
                              borderRadius: 7,
                              background: isHov ? (cell.ok ? '#dcfce7' : '#fee2e2') : 'transparent',
                              border: isHov ? `1px solid ${cell.ok ? '#86efac' : '#fca5a5'}` : '1px solid transparent',
                              transform: isHov ? 'scale(1.08)' : 'scale(1)',
                              transition: 'all 0.12s ease',
                            }}
                          >
                            {cell.ok ? (
                              <Check size={15} strokeWidth={3} color="#059669" />
                            ) : (
                              <X size={15} strokeWidth={2.6} color="#dc2626" />
                            )}
                          </span>
                        </td>
                      );
                    })}

                    {/* 3 Internal Check/Cross Cells */}
                    {intCells.map((cell, idx) => {
                      const cellHoverId = `${c.client_id}_int_${cell.key}`;
                      const isHov = hoveredCellKey === cellHoverId;
                      return (
                        <td
                          key={cell.key}
                          onClick={() => openClientPage(c, { fieldKey: cell.key })}
                          onMouseEnter={() => setHoveredCellKey(cellHoverId)}
                          onMouseLeave={() => setHoveredCellKey((prev) => (prev === cellHoverId ? null : prev))}
                          title={isDe ? 'Klicken zum Öffnen & Hervorheben' : 'Click to open client at this task'}
                          style={{
                            textAlign: 'center',
                            cursor: 'pointer',
                            background: isRed ? 'rgba(254, 226, 226, 0.45)' : '#f8fafc',
                            borderLeft: idx === 0 ? '1px solid #e2e8f0' : 'none',
                            borderRight: idx === 2 ? '1px solid #e2e8f0' : 'none',
                          }}
                        >
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              width: 28,
                              height: 28,
                              borderRadius: 7,
                              background: isHov ? (cell.ok ? '#dcfce7' : '#fee2e2') : 'transparent',
                              border: isHov ? `1px solid ${cell.ok ? '#86efac' : '#fca5a5'}` : '1px solid transparent',
                              transform: isHov ? 'scale(1.08)' : 'scale(1)',
                              transition: 'all 0.12s ease',
                            }}
                          >
                            {cell.ok ? (
                              <Check size={15} strokeWidth={3} color="#059669" />
                            ) : (
                              <X size={15} strokeWidth={2.6} color="#dc2626" />
                            )}
                          </span>
                        </td>
                      );
                    })}

                    {/* Progress Bar */}
                    <td
                      onClick={() => openClientPage(c)}
                      style={{ padding: '0.75rem', cursor: 'pointer', minWidth: 115 }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <div style={{ flex: 1, height: 6, background: '#e2e8f0', borderRadius: 999, overflow: 'hidden' }}>
                          <div style={{ width: `${c.progress}%`, height: '100%', background: barColor, borderRadius: 999 }} />
                        </div>
                        <span style={{ fontSize: '0.75rem', fontWeight: 800, color: '#0f172a', minWidth: 32 }}>
                          {c.progress}%
                        </span>
                      </div>
                    </td>

                    {/* App items badge */}
                    <td style={{ textAlign: 'center', padding: '0.5rem' }}>
                      <button
                        type="button"
                        onClick={() => openClientPage(c, { highlightAreas: true })}
                        style={{
                          padding: '3px 9px',
                          borderRadius: 7,
                          border: 'none',
                          background: c.app_counts.total_open > 0 ? '#dbeafe' : '#f1f5f9',
                          color: c.app_counts.total_open > 0 ? '#1d4ed8' : '#94a3b8',
                          fontWeight: 800,
                          fontSize: '0.74rem',
                          cursor: 'pointer',
                        }}
                      >
                        {c.app_counts.total_open}
                      </button>
                    </td>

                    {/* To-dos badge */}
                    <td style={{ padding: '0.65rem 0.75rem', whiteSpace: 'nowrap' }}>
                      {c.todos_overdue_count > 0 ? (
                        <span
                          onClick={() => (onOpenTodos ? onOpenTodos(c.client_id) : openClientPage(c))}
                          style={{
                            padding: '3px 8px',
                            borderRadius: 6,
                            background: '#fee2e2',
                            color: '#b91c1c',
                            fontWeight: 800,
                            fontSize: '0.72rem',
                            cursor: 'pointer',
                          }}
                        >
                          {c.todos_overdue_count} {isDe ? 'überfällig' : 'overdue'}
                        </span>
                      ) : c.todos_open_count > 0 ? (
                        <span
                          onClick={() => (onOpenTodos ? onOpenTodos(c.client_id) : openClientPage(c))}
                          style={{
                            padding: '3px 8px',
                            borderRadius: 6,
                            background: '#fef3c7',
                            color: '#b45309',
                            fontWeight: 800,
                            fontSize: '0.72rem',
                            cursor: 'pointer',
                          }}
                        >
                          {c.todos_open_count} {isDe ? 'offen' : 'open'}
                        </span>
                      ) : (
                        <span
                          onClick={() => (onOpenTodos ? onOpenTodos(c.client_id) : openClientPage(c))}
                          style={{ cursor: 'pointer', display: 'inline-flex' }}
                        >
                          <Check size={15} color="#059669" strokeWidth={3} />
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* 4. Collapsed Archive Section at Bottom */}
      <div style={{ background: '#ffffff', borderRadius: '0.9rem', border: '1px solid #e2e8f0', overflow: 'hidden' }}>
        <button
          type="button"
          onClick={() => setArchiveExpanded((v) => !v)}
          style={{
            width: '100%',
            padding: '0.85rem 1.15rem',
            background: '#f8fafc',
            border: 'none',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            cursor: 'pointer',
            fontWeight: 800,
            fontSize: '0.84rem',
            color: '#475569',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
            <Archive size={15} />
            {isDe ? `Archiv (${archivedClients.length})` : `Archive (${archivedClients.length})`}
          </span>
          {archiveExpanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
        </button>

        {archiveExpanded && (
          <div style={{ padding: '0.85rem 1.15rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            {archivedClients.length === 0 ? (
              <div style={{ fontSize: '0.82rem', color: '#94a3b8' }}>
                {isDe ? 'Keine archivierten Mandanten.' : 'No archived clients.'}
              </div>
            ) : (
              archivedClients.map((ac) => (
                <div
                  key={ac.client_id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '0.6rem 0.85rem',
                    borderRadius: '0.6rem',
                    background: '#f8fafc',
                    border: '1px solid #e2e8f0',
                  }}
                >
                  <div>
                    <strong style={{ fontSize: '0.85rem', color: '#0f172a' }}>
                      {ac.client_number} · {ac.name}
                    </strong>
                    <span style={{ marginLeft: 8, fontSize: '0.76rem', color: '#64748b' }}>
                      ({ac.legal_form} · {ac.progress}%)
                    </span>
                  </div>
                  {isAdmin && (
                  <button
                    type="button"
                    onClick={() => handleToggleArchive(ac, false)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      padding: '0.35rem 0.75rem',
                      borderRadius: 7,
                      border: '1px solid #10b981',
                      background: '#ecfdf5',
                      color: '#059669',
                      fontSize: '0.76rem',
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    <RotateCcw size={13} />
                    {isDe ? 'Reaktivieren' : 'Reactivate'}
                  </button>
                  )}
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* 5. "+ New client" Modal */}
      {newModalOpen && (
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
          <form
            onSubmit={handleCreateClient}
            style={{
              background: '#ffffff',
              borderRadius: '1rem',
              padding: '1.5rem',
              width: '92%',
              maxWidth: 480,
              display: 'flex',
              flexDirection: 'column',
              gap: '0.85rem',
            }}
          >
            <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 900, color: '#0f172a' }}>
              + {isDe ? 'Neuer Mandant' : 'New client'}
            </h3>
            <p style={{ margin: 0, fontSize: '0.8rem', color: '#64748b' }}>
              {isDe
                ? 'Erstellt den Mandanteneintrag, den Login (E-Mail + Passwort) und den Google-Drive-/Vault-Ordner aus der Vorlage.'
                : 'Creates the client record, the client login (email + password) and the Vault / Google Drive folder tree from template.'}
            </p>

            <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '0.65rem' }}>
              <div>
                <label style={{ fontSize: '0.75rem', fontWeight: 700, color: '#475569' }}>
                  {isDe ? 'Mandantenname *' : 'Client name *'}
                </label>
                <input
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="z.B. Müller Technik GmbH"
                  style={{ width: '100%', padding: '0.5rem 0.7rem', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: '0.85rem' }}
                />
              </div>
              <div>
                <label style={{ fontSize: '0.75rem', fontWeight: 700, color: '#475569' }}>
                  {isDe ? 'Mandanten-Nr. *' : 'Client no. *'}
                </label>
                <input
                  required
                  value={newClientNo}
                  onChange={(e) => setNewClientNo(e.target.value)}
                  placeholder="757"
                  style={{ width: '100%', padding: '0.5rem 0.7rem', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: '0.85rem' }}
                />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.65rem' }}>
              <div>
                <label style={{ fontSize: '0.75rem', fontWeight: 700, color: '#475569' }}>
                  {isDe ? 'E-Mail (Login) *' : 'Email (login) *'}
                </label>
                <input
                  required
                  type="email"
                  autoComplete="off"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="mandant@firma.de"
                  style={{ width: '100%', padding: '0.5rem 0.7rem', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: '0.85rem' }}
                />
              </div>
              <div>
                <label style={{ fontSize: '0.75rem', fontWeight: 700, color: '#475569' }}>
                  {isDe ? 'Passwort (min. 8) *' : 'Password (min. 8) *'}
                </label>
                <div style={{ position: 'relative' }}>
                  <input
                    required
                    minLength={8}
                    type={showNewPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    style={{ width: '100%', padding: '0.5rem 2.4rem 0.5rem 0.7rem', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: '0.85rem' }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((v) => !v)}
                    title={showNewPassword ? (isDe ? 'Verbergen' : 'Hide') : isDe ? 'Anzeigen' : 'Show'}
                    style={{ position: 'absolute', right: 6, top: '50%', transform: 'translateY(-50%)', border: 'none', background: 'transparent', cursor: 'pointer', fontSize: '0.9rem' }}
                  >
                    {showNewPassword ? '🙈' : '👁'}
                  </button>
                </div>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.65rem' }}>
              <div>
                <label style={{ fontSize: '0.75rem', fontWeight: 700, color: '#475569' }}>
                  {isDe ? 'Rechtsform' : 'Legal form'}
                </label>
                <select
                  value={newLegalForm}
                  onChange={(e) => setNewLegalForm(e.target.value)}
                  style={{ width: '100%', padding: '0.5rem 0.7rem', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: '0.85rem' }}
                >
                  <option value="GmbH">GmbH</option>
                  <option value="UG">UG</option>
                  <option value="EU">EU (Einzelunternehmen)</option>
                  <option value="GbR">GbR / KG</option>
                </select>
              </div>
              <div>
                <label style={{ fontSize: '0.75rem', fontWeight: 700, color: '#475569' }}>
                  {isDe ? 'Branche' : 'Industry'}
                </label>
                <input
                  value={newIndustry}
                  onChange={(e) => setNewIndustry(e.target.value)}
                  placeholder="Trades / IT / Gastro"
                  style={{ width: '100%', padding: '0.5rem 0.7rem', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: '0.85rem' }}
                />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.65rem' }}>
              <input
                value={newStreet}
                onChange={(e) => setNewStreet(e.target.value)}
                placeholder={isDe ? 'Straße & Nr.' : 'Street & No.'}
                style={{ padding: '0.5rem 0.7rem', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: '0.84rem' }}
              />
              <input
                value={newZipCity}
                onChange={(e) => setNewZipCity(e.target.value)}
                placeholder={isDe ? 'PLZ & Ort' : 'ZIP & City'}
                style={{ padding: '0.5rem 0.7rem', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: '0.84rem' }}
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.65rem' }}>
              <input
                value={newTaxOffice}
                onChange={(e) => setNewTaxOffice(e.target.value)}
                placeholder={isDe ? 'Finanzamt (z.B. Hanau)' : 'Tax office (e.g. Hanau)'}
                style={{ padding: '0.5rem 0.7rem', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: '0.84rem' }}
              />
              <select
                value={newTeam}
                onChange={(e) => setNewTeam(e.target.value)}
                style={{ padding: '0.5rem 0.7rem', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: '0.84rem' }}
              >
                {teamUsers.length > 0 ? (
                  teamUsers.map((t) => (
                    <option key={t.id} value={t.name}>
                      Team: {t.name} ({t.role === 'ADMIN' ? 'Admin' : 'Staff'})
                    </option>
                  ))
                ) : (
                  <option value={newTeam}>Team: {newTeam}</option>
                )}
              </select>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '0.5rem' }}>
              <button
                type="button"
                onClick={() => setNewModalOpen(false)}
                style={{ padding: '0.5rem 1rem', borderRadius: 8, border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer', fontWeight: 700 }}
              >
                {isDe ? 'Abbrechen' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={creatingClient}
                style={{ padding: '0.5rem 1.15rem', borderRadius: 8, border: 'none', background: '#10b981', color: '#fff', fontWeight: 800, cursor: 'pointer' }}
              >
                {creatingClient ? '...' : isDe ? 'Anlegen' : 'Create client'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
