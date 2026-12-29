import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BellRing,
  Calendar,
  FileText,
  Mail,
  MessageCircle,
  MessageSquare,
  Phone,
  Plus,
  Receipt,
  Search,
  Smartphone,
  StickyNote,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSnackbar } from '../context/SnackbarContext';
import { openAuthenticatedFileInNewTab } from '../utils/authFile';
import type { Language } from '../translations';
import ClientChatModal, { MESSAGES_CHANGED_EVENT } from './ClientChatModal';

const API_BASE =
  typeof window !== 'undefined' &&
  window.location.hostname !== 'localhost' &&
  window.location.hostname !== '127.0.0.1'
    ? '/api'
    : 'http://localhost:5000/api';

type CrmChannel = 'call' | 'email' | 'whatsapp' | 'note' | 'appointment' | 'app_item' | 'invoice';

interface CrmContact {
  id: string;
  name: string;
  role: string;
  phone: string;
  email: string;
  whatsapp_consent: boolean;
}

interface CrmFollowUp {
  id: string;
  text: string;
  due_date: string;
  due_display: string;
  assignee: string;
  done: boolean;
  is_overdue: boolean;
}

interface CrmAppointment {
  id: string;
  title: string;
  date_iso: string;
  display_time: string;
  channel: string;
  assignee: string;
}

interface CrmTimelineEntry {
  id: string;
  channel: CrmChannel;
  timestamp_iso: string;
  timestamp_display: string;
  direction?: 'incoming' | 'outgoing' | 'automatic';
  contact_name?: string;
  actor: string;
  duration_label?: string;
  title: string;
  body?: string;
  tag?: string;
  attachment_name?: string;
  read_only?: boolean;
  open_target?: string;
}

interface CrmClientListItem {
  client_id: string;
  client_number: string;
  name: string;
  industry: string;
  due_followups_count: number;
  last_contact_label: string;
}

interface CrmClientDetailResponse {
  ok: boolean;
  client_id: string;
  client_number: string;
  name: string;
  industry: string;
  contacts: CrmContact[];
  follow_ups: CrmFollowUp[];
  appointments: {
    upcoming: CrmAppointment[];
    past: CrmAppointment[];
  };
  timeline: CrmTimelineEntry[];
  due_followups_count: number;
}

export const AdminCrmPanel: React.FC<{
  lang: Language;
  initialClientId?: string | null;
  onClearInitialClient?: () => void;
  onOpenClientOverview?: (clientId: string) => void;
  onDueBadgeChange?: (count: number) => void;
}> = ({
  lang,
  initialClientId,
  onClearInitialClient,
  onOpenClientOverview,
  onDueBadgeChange,
}) => {
  const isDe = lang === 'de';
  const { token } = useAuth();
  const { success, error, info } = useSnackbar();

  const [clients, setClients] = useState<CrmClientListItem[]>([]);
  const [search, setSearch] = useState('');
  const [selectedClientId, setSelectedClientIdState] = useState<string>('');
  // The client that must be shown. A ref (not state), so a list reload that finishes late
  // never falls back to the first client while another client was asked for.
  const selectedRef = useRef<string>('');
  const setSelectedClientId = (cid: string) => {
    selectedRef.current = cid;
    setSelectedClientIdState(cid);
  };
  const [chatOpen, setChatOpen] = useState(false);
  const [chatUnread, setChatUnread] = useState(0);
  type CrmTab = 'overview' | 'timeline' | 'followups' | 'appointments' | 'messages' | 'invoices' | 'contacts';
  const [crmTab, setCrmTab] = useState<CrmTab>('overview');
  const [detail, setDetail] = useState<CrmClientDetailResponse | null>(null);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const [channelFilter, setChannelFilter] = useState<'all' | CrmChannel>('all');

  // Action Modal ('call' | 'email' | 'whatsapp' | 'note' | 'followup' | 'contact' | 'appointment')
  const [modalType, setModalType] = useState<
    null | 'call' | 'email' | 'whatsapp' | 'note' | 'followup' | 'contact' | 'appointment'
  >(null);
  const [submitting, setSubmitting] = useState(false);

  // Action form fields
  const [formContactId, setFormContactId] = useState('');
  const [formDirection, setFormDirection] = useState<'incoming' | 'outgoing'>('outgoing');
  const [formDuration, setFormDuration] = useState('5 min.');
  const [formTitle, setFormTitle] = useState('');
  const [formBody, setFormBody] = useState('');
  const [formFollowUpEnabled, setFormFollowUpEnabled] = useState(false);
  const [formFollowUpText, setFormFollowUpText] = useState('');
  const [formFollowUpDate, setFormFollowUpDate] = useState(() =>
    new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10)
  );
  const [formAssignee, setFormAssignee] = useState('M. Niazi');
  // Email recipient: a contact id, or '__other__' for a typed address
  const [formEmailRecipient, setFormEmailRecipient] = useState('');
  const [formOtherEmail, setFormOtherEmail] = useState('');

  // Contact modal fields
  const [contactName, setContactName] = useState('');
  const [contactRole, setContactRole] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactWaConsent, setContactWaConsent] = useState(true);

  // Appointment modal fields
  const [apptTitle, setApptTitle] = useState('');
  const [apptDate, setApptDate] = useState(() => {
    const d = new Date(Date.now() + 86400000);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  });
  const [apptDateConfirmed, setApptDateConfirmed] = useState(false);
  const [apptChannel, setApptChannel] = useState('Phone');

  const loadClientList = async (pickClientId?: string) => {
    if (pickClientId) selectedRef.current = pickClientId;
    setLoadingList(true);
    try {
      const res = await fetch(`${API_BASE}/admin/crm`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        const list: CrmClientListItem[] = data.clients || [];
        setClients(list);
        if (onDueBadgeChange) onDueBadgeChange(data.due_followups_total || 0);

        const targetId = pickClientId || selectedRef.current;
        if (targetId && list.some((c) => c.client_id === targetId || c.client_number === targetId)) {
          const matched = list.find((c) => c.client_id === targetId || c.client_number === targetId)!;
          setSelectedClientId(matched.client_id);
          loadDetail(matched.client_id);
        } else if (list.length > 0) {
          setSelectedClientId(list[0].client_id);
          loadDetail(list[0].client_id);
        }
      }
    } catch (e: any) {
      error(e?.message || 'Failed to load CRM list');
    } finally {
      setLoadingList(false);
    }
  };

  const loadDetail = async (cid: string) => {
    selectedRef.current = cid;
    setLoadingDetail(true);
    try {
      const res = await fetch(`${API_BASE}/admin/crm/${encodeURIComponent(cid)}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const data = await res.json();
      // another client was chosen while this one was loading -> ignore this answer
      if (selectedRef.current && selectedRef.current !== cid) return;
      if (res.ok && data.ok) {
        setDetail(data);
        if (data.contacts?.length > 0) {
          setFormContactId(data.contacts[0].id);
        } else {
          setFormContactId('');
        }
      }
    } catch (e: any) {
      error(e?.message || 'Failed to load client CRM');
    } finally {
      setLoadingDetail(false);
    }
  };

  useEffect(() => {
    if (initialClientId) {
      loadClientList(initialClientId);
      if (onClearInitialClient) onClearInitialClient();
    } else if (!selectedRef.current) {
      // first open without a client; after "clear initial client" the chosen client stays
      loadClientList();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialClientId]);

  // every client opens on its overview
  useEffect(() => {
    setCrmTab('overview');
    setChannelFilter('all');
  }, [detail?.client_id]);

  // unread app messages of the open client (badge on the "Message" button)
  const loadChatUnread = async (cid: string) => {
    try {
      const res = await fetch(`${API_BASE}/admin/messages/threads`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const data = await res.json();
      if (res.ok && data.ok && selectedRef.current === cid) {
        const t = (data.threads || []).find((x: any) => x.client_id === cid);
        setChatUnread(Number(t?.unread) || 0);
      }
    } catch {
      // badge only
    }
  };
  useEffect(() => {
    const cid = detail?.client_id;
    if (!cid) return;
    setChatUnread(0);
    loadChatUnread(cid);
    const onChange = () => loadChatUnread(cid);
    window.addEventListener(MESSAGES_CHANGED_EVENT, onChange);
    const t = window.setInterval(onChange, 20000);
    return () => {
      window.removeEventListener(MESSAGES_CHANGED_EVENT, onChange);
      window.clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail?.client_id]);

  const openActionModal = (
    type: 'call' | 'email' | 'whatsapp' | 'note' | 'followup' | 'contact' | 'appointment'
  ) => {
    setFormTitle('');
    setFormBody('');
    setFormFollowUpEnabled(false);
    setFormFollowUpText('');
    setContactName('');
    setContactRole('');
    setContactPhone('');
    setContactEmail('');
    setContactWaConsent(true);
    setApptTitle('');
    setApptDateConfirmed(false);
    if (type === 'email') {
      const withEmail = (detail?.contacts || []).filter((ct) => ct.email);
      const pre = withEmail.find((ct) => ct.id === formContactId) || withEmail[0];
      setFormEmailRecipient(pre ? pre.id : '__other__');
      setFormOtherEmail('');
    }
    setModalType(type);
  };

  const handleSubmitModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !modalType) return;
    setSubmitting(true);

    try {
      let url = '';
      let body: Record<string, any> = {};

      if (modalType === 'contact') {
        url = `${API_BASE}/admin/crm/${encodeURIComponent(detail.client_id)}/contacts`;
        body = {
          name: contactName,
          role: contactRole || 'Contact',
          phone: contactPhone,
          email: contactEmail,
          whatsapp_consent: contactWaConsent,
        };
      } else if (modalType === 'followup') {
        url = `${API_BASE}/admin/crm/${encodeURIComponent(detail.client_id)}/followups`;
        body = {
          text: formTitle,
          due_date: formFollowUpDate,
          assignee: formAssignee,
        };
      } else if (modalType === 'appointment') {
        url = `${API_BASE}/admin/crm/${encodeURIComponent(detail.client_id)}/appointments`;
        body = {
          title: apptTitle,
          // browser local time (Berlin) -> real UTC instant, so the server TZ does not shift the slot
          date_iso: isNaN(new Date(apptDate).getTime()) ? apptDate : new Date(apptDate).toISOString(),
          channel: apptChannel,
          assignee: formAssignee,
        };
      } else if (modalType === 'email') {
        const other = formEmailRecipient === '__other__';
        const typed = formOtherEmail.split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);
        if (other && (typed.length === 0 || typed.some((x) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x)))) {
          error(isDe ? 'Bitte eine gültige E-Mail-Adresse eingeben.' : 'Please enter a valid email address.');
          setSubmitting(false);
          return;
        }
        url = `${API_BASE}/admin/crm/${encodeURIComponent(detail.client_id)}/actions`;
        body = {
          channel: 'email',
          send_email: true,
          contact_id: other ? undefined : formEmailRecipient || undefined,
          to: other ? typed.join(', ') : undefined,
          direction: 'outgoing',
          title: formTitle,
          body: formBody || undefined,
          actor: formAssignee,
          follow_up: formFollowUpEnabled
            ? { text: formFollowUpText || formTitle, due_date: formFollowUpDate, assignee: formAssignee }
            : undefined,
        };
      } else {
        url = `${API_BASE}/admin/crm/${encodeURIComponent(detail.client_id)}/actions`;
        body = {
          channel: modalType,
          contact_id: formContactId || undefined,
          direction: modalType === 'note' ? undefined : formDirection,
          duration_label: modalType === 'call' ? formDuration : undefined,
          title: formTitle,
          body: formBody || undefined,
          actor: formAssignee,
          follow_up: formFollowUpEnabled
            ? {
                text: formFollowUpText || formTitle,
                due_date: formFollowUpDate,
                assignee: formAssignee,
              }
            : undefined,
        };
      }

      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        error(data.error || 'Action failed');
        setSubmitting(false);
        return;
      }

      setDetail(data);
      const wasEmail = modalType === 'email';
      setModalType(null);
      success(wasEmail ? (isDe ? 'E-Mail gesendet ✓' : 'Email sent ✓') : (isDe ? 'Gespeichert' : 'Saved to CRM'));
      loadClientList(detail.client_id);
    } catch (err: any) {
      error(err?.message || 'Request failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleMarkFollowUpDone = async (followUpId: string) => {
    if (!detail) return;
    try {
      const res = await fetch(
        `${API_BASE}/admin/crm/${encodeURIComponent(detail.client_id)}/followups/${encodeURIComponent(followUpId)}/done`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ actor: 'M. Niazi' }),
        }
      );
      const data = await res.json();
      if (res.ok && data.ok) {
        setDetail(data);
        success(isDe ? 'Wiedervorlage erledigt' : 'Follow-up marked done');
        loadClientList(detail.client_id);
      }
    } catch (err: any) {
      error(err?.message || 'Failed to mark done');
    }
  };

  const filteredClients = clients.filter((c) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return c.name.toLowerCase().includes(q) || c.client_number.toLowerCase().includes(q);
  });

  const filteredTimeline = (detail?.timeline || []).filter((t) => {
    if (channelFilter === 'all') return true;
    return t.channel === channelFilter;
  });

  const selectedWaContact =
    modalType === 'whatsapp' && detail
      ? detail.contacts.find((c) => c.id === formContactId)
      : null;
  const waConsentBlocked = Boolean(selectedWaContact && !selectedWaContact.whatsapp_consent);

  const channelMeta: Record<CrmChannel, { label: string; icon: React.ReactNode; bg: string; fg: string }> = {
    call: { label: isDe ? 'Anruf' : 'Call', icon: <Phone size={14} />, bg: '#fdf2f8', fg: '#be185d' },
    email: { label: 'Email', icon: <Mail size={14} />, bg: '#eff6ff', fg: '#1d4ed8' },
    whatsapp: { label: 'WhatsApp', icon: <MessageCircle size={14} />, bg: '#ecfdf5', fg: '#059669' },
    note: { label: isDe ? 'Notiz' : 'Note', icon: <StickyNote size={14} />, bg: '#fffbeb', fg: '#b45309' },
    appointment: { label: isDe ? 'Termin' : 'Appointment', icon: <Calendar size={14} />, bg: '#f5f3ff', fg: '#6d28d9' },
    app_item: { label: isDe ? 'App-Eingang' : 'App item', icon: <Smartphone size={14} />, bg: '#eef2ff', fg: '#4338ca' },
    invoice: { label: isDe ? 'Rechnung' : 'Invoice', icon: <Receipt size={14} />, bg: '#f8fafc', fg: '#334155' },
  };

  const initials = (name: string) => {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return 'FT';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  };

  // ---------- layout helpers (design only) ----------
  const card: React.CSSProperties = {
    background: '#ffffff',
    borderRadius: 14,
    border: '1px solid #e2e8f0',
    boxShadow: '0 1px 2px rgba(15, 23, 42, 0.04)',
  };
  const sectionHead: React.CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    padding: '0.85rem 1rem',
    borderBottom: '1px solid #f1f5f9',
  };
  const sectionTitle: React.CSSProperties = {
    margin: 0,
    fontSize: '0.86rem',
    fontWeight: 800,
    color: '#0f172a',
    display: 'inline-flex',
    alignItems: 'center',
    gap: 7,
  };
  const countPill = (n: number, danger = false): React.ReactNode => (
    <span
      style={{
        minWidth: 20,
        textAlign: 'center',
        padding: '1px 7px',
        borderRadius: 999,
        background: danger ? '#fee2e2' : '#f1f5f9',
        color: danger ? '#b91c1c' : '#475569',
        fontSize: '0.7rem',
        fontWeight: 800,
      }}
    >
      {n}
    </span>
  );
  const smallAddBtn: React.CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 4,
    padding: '4px 9px',
    borderRadius: 8,
    border: '1px solid #e2e8f0',
    background: '#ffffff',
    color: '#0f172a',
    fontSize: '0.72rem',
    fontWeight: 800,
    cursor: 'pointer',
  };
  const emptyText: React.CSSProperties = { fontSize: '0.78rem', color: '#94a3b8', padding: '0.85rem 1rem' };

  const actionButtons: Array<{ key: string; label: string; icon: React.ReactNode; color: string; onClick: () => void; badge?: number }> = [
    { key: 'call', label: isDe ? 'Anruf' : 'Call', icon: <Phone size={15} />, color: '#be185d', onClick: () => openActionModal('call') },
    { key: 'email', label: isDe ? 'E-Mail' : 'Email', icon: <Mail size={15} />, color: '#1d4ed8', onClick: () => openActionModal('email') },
    { key: 'whatsapp', label: 'WhatsApp', icon: <MessageCircle size={15} />, color: '#059669', onClick: () => openActionModal('whatsapp') },
    { key: 'message', label: isDe ? 'App-Nachricht' : 'App message', icon: <MessageSquare size={15} />, color: '#0f766e', onClick: () => setChatOpen(true), badge: chatUnread },
    { key: 'note', label: isDe ? 'Notiz' : 'Note', icon: <StickyNote size={15} />, color: '#b45309', onClick: () => openActionModal('note') },
    { key: 'followup', label: isDe ? 'Wiedervorlage' : 'Follow-up', icon: <BellRing size={15} />, color: '#b91c1c', onClick: () => openActionModal('followup') },
    { key: 'appointment', label: isDe ? 'Termin' : 'Appointment', icon: <Calendar size={15} />, color: '#6d28d9', onClick: () => openActionModal('appointment') },
  ];

  const overdueCount = (detail?.follow_ups || []).filter((f) => f.is_overdue).length;
  const nextAppointment = detail?.appointments.upcoming[0] || null;
  const listItem = detail ? clients.find((c) => c.client_id === detail.client_id) : undefined;
  const channelCount = (ch: CrmChannel) => (detail?.timeline || []).filter((t) => t.channel === ch).length;

  // timeline grouped by month (newest first, order from the server is kept)
  const monthLabel = (iso: string) => {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return isDe ? 'Ohne Datum' : 'No date';
    return d.toLocaleString(isDe ? 'de-DE' : 'en-GB', { month: 'long', year: 'numeric' });
  };
  const timelineGroups: Array<{ label: string; items: CrmTimelineEntry[] }> = [];
  for (const item of filteredTimeline) {
    const label = monthLabel(item.timestamp_iso);
    const last = timelineGroups[timelineGroups.length - 1];
    if (last && last.label === label) last.items.push(item);
    else timelineGroups.push({ label, items: [item] });
  }

  const tileLabel: React.CSSProperties = {
    fontSize: '0.68rem',
    fontWeight: 800,
    color: '#64748b',
    textTransform: 'uppercase',
    letterSpacing: '0.04em',
  };
  const linkBtn: React.CSSProperties = {
    border: 'none',
    background: 'transparent',
    padding: 0,
    color: '#1d4ed8',
    fontSize: '0.78rem',
    fontWeight: 700,
    cursor: 'pointer',
    fontFamily: 'inherit',
  };

  // invoices = invoice entries of the timeline; "open" = not paid / credited / cancelled
  const isClosedInvoice = (t: CrmTimelineEntry) => /paid|bezahlt|credited|gutschrift|cancel|storn/i.test(`${t.tag || ''}`);
  const invoiceEntries = (detail?.timeline || []).filter((t) => t.channel === 'invoice');
  const openInvoices = invoiceEntries.filter((t) => !isClosedInvoice(t));
  const parseEur = (title: string): number | null => {
    const m = String(title || '').match(/€\s?([\d.,]+)(?!.*€)/);
    if (!m) return null;
    let s = m[1];
    if (s.includes(',') && s.includes('.')) s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
    else if (s.includes(',')) s = s.replace(',', '.');
    const n = parseFloat(s);
    return isNaN(n) ? null : n;
  };
  const openInvoiceTotal = (() => {
    if (openInvoices.length === 0) return 0;
    let sum = 0;
    for (const t of openInvoices) {
      const n = parseEur(t.title);
      if (n === null) return null;
      sum += n;
    }
    return Math.round(sum * 100) / 100;
  })();
  const fmtEur = (n: number) =>
    n.toLocaleString(isDe ? 'de-DE' : 'en-GB', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2 });

  const invoiceGroups: Array<{ label: string; items: CrmTimelineEntry[] }> = [];
  for (const item of invoiceEntries) {
    const label = monthLabel(item.timestamp_iso);
    const last = invoiceGroups[invoiceGroups.length - 1];
    if (last && last.label === label) last.items.push(item);
    else invoiceGroups.push({ label, items: [item] });
  }

  const unreadTotal = chatUnread;
  const crmTabs: Array<{ key: CrmTab; label: string; count?: number; danger?: boolean }> = [
    { key: 'overview', label: isDe ? 'Übersicht' : 'Overview' },
    { key: 'timeline', label: isDe ? 'Verlauf' : 'Timeline', count: detail?.timeline.length || 0 },
    { key: 'followups', label: isDe ? 'Wiedervorlagen' : 'Follow-ups', count: detail?.follow_ups.length || 0, danger: overdueCount > 0 },
    { key: 'appointments', label: isDe ? 'Termine' : 'Appointments', count: detail?.appointments.upcoming.length || 0 },
    { key: 'messages', label: isDe ? 'Nachrichten' : 'Messages', count: unreadTotal > 0 ? unreadTotal : undefined, danger: unreadTotal > 0 },
    { key: 'invoices', label: isDe ? 'Rechnungen' : 'Invoices', count: invoiceEntries.length },
    { key: 'contacts', label: isDe ? 'Kontakte' : 'Contacts', count: detail?.contacts.length || 0 },
  ];

  const attentionItems: Array<{ key: string; title: string; sub: string; danger: boolean; onClick: () => void }> = [];
  if (detail) {
    for (const fu of detail.follow_ups.filter((f) => f.is_overdue)) {
      attentionItems.push({
        key: `fo_${fu.id}`,
        title: fu.text,
        sub: `${isDe ? 'Überfällig seit' : 'Overdue since'} ${fu.due_display} · ${fu.assignee}`,
        danger: true,
        onClick: () => setCrmTab('followups'),
      });
    }
    if (chatUnread > 0) {
      attentionItems.push({
        key: 'chat',
        title: isDe ? `${chatUnread} ungelesene App-Nachricht(en)` : `${chatUnread} unread app message${chatUnread === 1 ? '' : 's'}`,
        sub: isDe ? 'Chat öffnen' : 'Open the chat',
        danger: true,
        onClick: () => setChatOpen(true),
      });
    }
    for (const inv of openInvoices.filter((t) => /overdue|überfällig|dunning|mahnung/i.test(`${t.tag || ''}`)).slice(0, 2)) {
      attentionItems.push({ key: `inv_${inv.id}`, title: inv.title, sub: inv.tag || '', danger: true, onClick: () => setCrmTab('invoices') });
    }
    for (const fu of detail.follow_ups.filter((f) => !f.is_overdue).slice(0, 2)) {
      attentionItems.push({
        key: `fu_${fu.id}`,
        title: fu.text,
        sub: `${isDe ? 'Fällig' : 'Due'} ${fu.due_display} · ${fu.assignee}`,
        danger: false,
        onClick: () => setCrmTab('followups'),
      });
    }
  }

  const dateBadge = (iso: string) => {
    const d = new Date(iso);
    const ok = !isNaN(d.getTime());
    return (
      <div style={{ width: 52, flexShrink: 0, borderRadius: 11, background: '#eef2ff', color: '#3730a3', textAlign: 'center', padding: '6px 0', lineHeight: 1.1 }}>
        <div style={{ fontSize: '0.64rem', fontWeight: 800, textTransform: 'uppercase' }}>
          {ok ? d.toLocaleString(isDe ? 'de-DE' : 'en-GB', { month: 'short' }) : ''}
        </div>
        <div style={{ fontSize: '1.3rem', fontWeight: 900 }}>{ok ? d.getDate() : '–'}</div>
      </div>
    );
  };

  const contactBlock = (ct: CrmContact, roomy = false) => (
    <div style={{ marginTop: roomy ? 0 : 12 }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
        <div
          style={{
            width: 38,
            height: 38,
            borderRadius: 999,
            background: '#f1f5f9',
            color: '#334155',
            fontWeight: 900,
            fontSize: '0.76rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          {initials(ct.name)}
        </div>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 800, fontSize: '0.9rem', color: '#0f172a' }}>{ct.name}</div>
          <div style={{ fontSize: '0.74rem', color: '#64748b' }}>{ct.role}</div>
        </div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 10 }}>
        {ct.phone && (
          <a href={`tel:${ct.phone}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.82rem', color: '#1d4ed8', fontWeight: 700, textDecoration: 'none' }}>
            <Phone size={13} /> {ct.phone}
          </a>
        )}
        {ct.email && (
          <a href={`mailto:${ct.email}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.82rem', color: '#1d4ed8', fontWeight: 700, textDecoration: 'none', overflowWrap: 'anywhere' }}>
            <Mail size={13} /> {ct.email}
          </a>
        )}
        <span style={{ fontSize: '0.72rem', color: ct.whatsapp_consent ? '#047857' : '#64748b', fontWeight: 700 }}>
          WhatsApp: {ct.whatsapp_consent ? (isDe ? 'erlaubt' : 'allowed') : isDe ? 'nicht erlaubt' : 'not allowed'}
        </span>
      </div>
    </div>
  );

  const timelineRow = (item: CrmTimelineEntry) => {
    const meta = channelMeta[item.channel] || channelMeta.note;
    const invoiceId = item.channel === 'invoice' && item.id.startsWith('auto_inv_') ? item.id.slice(9) : '';
    const danger = /overdue|dunning|überfällig|mahnung/i.test(`${item.tag || ''}`);
    const metaLine = [meta.label, item.direction && item.direction !== 'automatic' ? item.direction : '', item.contact_name || '', item.actor || '', item.duration_label || '']
      .filter(Boolean)
      .join(' · ');
    return (
      <div
        key={item.id}
        onClick={
          invoiceId
            ? () =>
                openAuthenticatedFileInNewTab(`${API_BASE}/fintax-invoices/${encodeURIComponent(invoiceId)}/pdf`).catch((e) =>
                  error(e?.message || (isDe ? 'Rechnung konnte nicht geöffnet werden' : 'Invoice could not be opened'))
                )
            : undefined
        }
        title={invoiceId ? (isDe ? 'Rechnung öffnen (PDF)' : 'Open invoice (PDF)') : undefined}
        style={{
          cursor: invoiceId ? 'pointer' : undefined,
          padding: '0.75rem 0.9rem',
          borderRadius: 11,
          border: '1px solid #e2e8f0',
          background: '#ffffff',
          display: 'flex',
          gap: '0.8rem',
          alignItems: 'flex-start',
        }}
      >
        <div style={{ width: 32, height: 32, borderRadius: 9, background: meta.bg, color: meta.fg, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
          {meta.icon}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'baseline' }}>
            <div style={{ fontSize: '0.86rem', fontWeight: 800, color: '#0f172a', minWidth: 0, overflowWrap: 'anywhere' }}>{item.title}</div>
            <div style={{ fontSize: '0.74rem', color: '#64748b', fontWeight: 600, whiteSpace: 'nowrap', flexShrink: 0 }}>{item.timestamp_display}</div>
          </div>
          <div style={{ fontSize: '0.74rem', color: '#64748b', marginTop: 2 }}>{metaLine}</div>
          {item.body && <div style={{ fontSize: '0.8rem', color: '#475569', marginTop: 4, whiteSpace: 'pre-wrap' }}>{item.body}</div>}
          {(item.tag || item.attachment_name || invoiceId || item.read_only) && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 7, alignItems: 'center' }}>
              {item.tag && (
                <span style={{ padding: '2px 8px', borderRadius: 6, background: danger ? '#fee2e2' : '#f1f5f9', color: danger ? '#b91c1c' : '#334155', fontSize: '0.7rem', fontWeight: 800 }}>
                  {item.tag}
                </span>
              )}
              {item.attachment_name && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 8px', borderRadius: 6, background: '#eff6ff', border: '1px solid #bfdbfe', color: '#1d4ed8', fontSize: '0.7rem', fontWeight: 700 }}>
                  <FileText size={11} /> {item.attachment_name}
                </span>
              )}
              {invoiceId ? (
                <span style={{ marginLeft: 'auto', fontSize: '0.74rem', fontWeight: 800, color: '#1d4ed8' }}>{isDe ? 'PDF öffnen →' : 'Open PDF →'}</span>
              ) : item.read_only ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    info(`${detail?.name || ''}: ${item.title}`);
                  }}
                  style={{ ...smallAddBtn, padding: '2px 9px', marginLeft: 'auto' }}
                >
                  {isDe ? 'Öffnen' : 'Open'}
                </button>
              ) : null}
            </div>
          )}
        </div>
      </div>
    );
  };
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(240px, 280px) minmax(0, 1fr)', gap: '1rem', alignItems: 'start' }}>
      {/* ================= LEFT: client list ================= */}
      <div style={{ ...card, overflow: 'hidden', position: 'sticky', top: '1rem' }}>
        <div style={{ padding: '0.85rem 0.9rem 0.7rem', borderBottom: '1px solid #f1f5f9' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
            <span style={{ fontSize: '0.86rem', fontWeight: 900, color: '#0f172a', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Users size={15} color="#2563eb" /> {isDe ? 'Mandanten' : 'Clients'}
            </span>
            {countPill(clients.length)}
          </div>
          <div style={{ position: 'relative' }}>
            <Search size={14} color="#94a3b8" style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)' }} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={isDe ? 'Name oder Nr. suchen' : 'Search name or no.'}
              style={{
                width: '100%',
                padding: '0.5rem 0.7rem 0.5rem 2rem',
                borderRadius: 9,
                border: '1px solid #e2e8f0',
                background: '#f8fafc',
                fontSize: '0.8rem',
                color: '#0f172a',
                boxSizing: 'border-box',
              }}
            />
          </div>
        </div>

        <div style={{ maxHeight: 'calc(100vh - 220px)', minHeight: 200, overflowY: 'auto', padding: '0.35rem' }}>
          {loadingList && clients.length === 0 ? (
            <div style={{ padding: '1.5rem', textAlign: 'center', color: '#64748b', fontSize: '0.8rem' }}>{isDe ? 'Lade...' : 'Loading...'}</div>
          ) : filteredClients.length === 0 ? (
            <div style={{ padding: '1.5rem', textAlign: 'center', color: '#94a3b8', fontSize: '0.8rem' }}>{isDe ? 'Kein Mandant gefunden' : 'No client found'}</div>
          ) : (
            filteredClients.map((c) => {
              const active = selectedClientId === c.client_id;
              return (
                <div
                  key={c.client_id}
                  onClick={() => {
                    setSelectedClientId(c.client_id);
                    loadDetail(c.client_id);
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: '0.6rem 0.65rem',
                    borderRadius: 10,
                    marginBottom: 2,
                    background: active ? '#eff6ff' : 'transparent',
                    border: active ? '1px solid #bfdbfe' : '1px solid transparent',
                    cursor: 'pointer',
                  }}
                >
                  <div
                    style={{
                      width: 34,
                      height: 34,
                      borderRadius: 10,
                      flexShrink: 0,
                      background: active ? '#2563eb' : '#f1f5f9',
                      color: active ? '#ffffff' : '#334155',
                      fontWeight: 900,
                      fontSize: '0.76rem',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {initials(c.name)}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                      <span
                        style={{
                          fontWeight: 800,
                          fontSize: '0.82rem',
                          color: active ? '#1d4ed8' : '#0f172a',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {c.name}
                      </span>
                      {c.due_followups_count > 0 && (
                        <span title={isDe ? 'Fällige Wiedervorlagen' : 'Follow-ups due'} style={{ flexShrink: 0 }}>
                          {countPill(c.due_followups_count, true)}
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: '0.7rem', color: '#64748b', marginTop: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      KdNr {c.client_number} · {isDe ? 'Kontakt' : 'Contact'}: {c.last_contact_label}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* ================= RIGHT: client CRM (tabs) ================= */}
      {loadingDetail && !detail ? (
        <div style={{ ...card, padding: '3rem', textAlign: 'center', color: '#64748b' }}>{isDe ? 'Lade CRM...' : 'Loading CRM...'}</div>
      ) : detail ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', minWidth: 0 }}>
          {/* ---------- header ---------- */}
          <div style={{ ...card, padding: '1.1rem 1.25rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.9rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', minWidth: 0 }}>
                <div
                  style={{
                    width: 50,
                    height: 50,
                    borderRadius: 14,
                    background: '#1d4ed8',
                    color: '#ffffff',
                    fontWeight: 900,
                    fontSize: '1.05rem',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  {initials(detail.name)}
                </div>
                <div style={{ minWidth: 0 }}>
                  <h2 style={{ margin: 0, fontSize: '1.3rem', fontWeight: 900, color: '#0f172a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {detail.name}
                  </h2>
                  <div style={{ fontSize: '0.8rem', color: '#64748b', marginTop: 3 }}>
                    KdNr {detail.client_number}
                    {detail.industry ? ` · ${detail.industry}` : ''}
                    {listItem?.last_contact_label && listItem.last_contact_label !== '—' ? ` · ${isDe ? 'Letzter Kontakt' : 'Last contact'} ${listItem.last_contact_label}` : ''}
                    {loadingDetail ? ` · ${isDe ? 'aktualisiere…' : 'updating…'}` : ''}
                  </div>
                </div>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                {actionButtons.map((a) => (
                  <button
                    key={a.key}
                    type="button"
                    onClick={a.onClick}
                    title={a.label}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '0.5rem 0.8rem',
                      minHeight: 38,
                      borderRadius: 9,
                      border: '1px solid #e2e8f0',
                      background: '#ffffff',
                      color: '#0f172a',
                      fontWeight: 700,
                      fontSize: '0.8rem',
                      cursor: 'pointer',
                    }}
                  >
                    <span style={{ color: a.color, display: 'inline-flex' }}>{a.icon}</span>
                    {a.label}
                    {a.badge ? (
                      <span style={{ background: '#dc2626', color: '#ffffff', borderRadius: 999, padding: '0 7px', fontSize: '0.7rem', fontWeight: 800 }}>{a.badge}</span>
                    ) : null}
                  </button>
                ))}
                {onOpenClientOverview && (
                  <button
                    type="button"
                    onClick={() => onOpenClientOverview(detail.client_id)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '0.5rem 0.9rem',
                      minHeight: 38,
                      borderRadius: 9,
                      border: 'none',
                      background: '#1d4ed8',
                      color: '#ffffff',
                      fontSize: '0.8rem',
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    {isDe ? 'Mandantenakte' : 'Client file'} <ArrowRight size={14} />
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* ---------- tabs ---------- */}
          <div role="tablist" style={{ ...card, display: 'flex', flexWrap: 'wrap', gap: 4, padding: 6 }}>
            {crmTabs.map((t) => {
              const active = crmTab === t.key;
              return (
                <button
                  key={t.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => (t.key === 'messages' ? setChatOpen(true) : setCrmTab(t.key))}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '0.55rem 1rem',
                    minHeight: 40,
                    borderRadius: 9,
                    border: 'none',
                    background: active ? '#0f172a' : 'transparent',
                    color: active ? '#ffffff' : '#475569',
                    fontWeight: active ? 800 : 600,
                    fontSize: '0.82rem',
                    cursor: 'pointer',
                  }}
                >
                  {t.label}
                  {t.count !== undefined && (
                    <span
                      style={{
                        padding: '0 7px',
                        borderRadius: 999,
                        fontSize: '0.7rem',
                        fontWeight: 800,
                        background: t.danger ? '#dc2626' : active ? 'rgba(255,255,255,0.2)' : '#f1f5f9',
                        color: t.danger ? '#ffffff' : active ? '#ffffff' : '#475569',
                      }}
                    >
                      {t.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* ---------- OVERVIEW ---------- */}
          {crmTab === 'overview' && (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '1rem' }}>
                {/* needs attention */}
                <div style={{ ...card, padding: '1.1rem' }}>
                  <div style={tileLabel}>{isDe ? 'Braucht Aufmerksamkeit' : 'Needs attention'}</div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 12 }}>
                    {attentionItems.length === 0 ? (
                      <div style={{ fontSize: '0.8rem', color: '#94a3b8' }}>{isDe ? 'Alles erledigt.' : 'All clear.'}</div>
                    ) : (
                      attentionItems.map((a) => (
                        <button
                          key={a.key}
                          type="button"
                          onClick={a.onClick}
                          style={{
                            textAlign: 'left',
                            padding: '0.65rem 0.8rem',
                            borderRadius: 10,
                            border: `1px solid ${a.danger ? '#fecaca' : '#e2e8f0'}`,
                            background: a.danger ? '#fef2f2' : '#f8fafc',
                            cursor: 'pointer',
                            font: 'inherit',
                          }}
                        >
                          <div style={{ fontSize: '0.84rem', fontWeight: 800, color: a.danger ? '#b91c1c' : '#0f172a', overflowWrap: 'anywhere' }}>{a.title}</div>
                          <div style={{ fontSize: '0.72rem', color: a.danger ? '#b91c1c' : '#64748b', marginTop: 2 }}>{a.sub}</div>
                        </button>
                      ))
                    )}
                  </div>
                </div>

                {/* next appointment + invoices */}
                <div style={{ ...card, padding: '1.1rem' }}>
                  <div style={tileLabel}>{isDe ? 'Nächster Termin' : 'Next appointment'}</div>
                  {nextAppointment ? (
                    <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginTop: 12 }}>
                      {dateBadge(nextAppointment.date_iso)}
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: '0.95rem', fontWeight: 800, color: '#0f172a', overflowWrap: 'anywhere' }}>{nextAppointment.title}</div>
                        <div style={{ fontSize: '0.76rem', color: '#64748b', marginTop: 2 }}>
                          {nextAppointment.display_time} · {nextAppointment.channel}
                        </div>
                        <div style={{ fontSize: '0.74rem', color: '#94a3b8' }}>{nextAppointment.assignee}</div>
                      </div>
                    </div>
                  ) : (
                    <div style={{ marginTop: 12, fontSize: '0.8rem', color: '#94a3b8' }}>
                      {isDe ? 'Kein Termin geplant.' : 'No appointment planned.'}{' '}
                      <button type="button" onClick={() => openActionModal('appointment')} style={{ ...linkBtn }}>
                        {isDe ? 'Termin anlegen' : 'Add one'}
                      </button>
                    </div>
                  )}
                  <div style={{ height: 1, background: '#f1f5f9', margin: '1rem 0' }} />
                  <div style={tileLabel}>{isDe ? 'Offene Rechnungen' : 'Open invoices'}</div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, marginTop: 8 }}>
                    <div style={{ fontSize: '1.45rem', fontWeight: 900, color: '#0f172a' }}>{openInvoiceTotal !== null ? fmtEur(openInvoiceTotal) : openInvoices.length}</div>
                    <button type="button" onClick={() => setCrmTab('invoices')} style={linkBtn}>
                      {openInvoices.length} {isDe ? 'Rechnung(en)' : openInvoices.length === 1 ? 'invoice' : 'invoices'} →
                    </button>
                  </div>
                </div>

                {/* contact */}
                <div style={{ ...card, padding: '1.1rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={tileLabel}>{isDe ? 'Kontakt' : 'Contact'}</div>
                    {detail.contacts.length > 1 && (
                      <button type="button" onClick={() => setCrmTab('contacts')} style={linkBtn}>
                        +{detail.contacts.length - 1} {isDe ? 'weitere' : 'more'}
                      </button>
                    )}
                  </div>
                  {detail.contacts[0] ? (
                    contactBlock(detail.contacts[0])
                  ) : (
                    <div style={{ marginTop: 12, fontSize: '0.8rem', color: '#94a3b8' }}>
                      {isDe ? 'Kein Kontakt hinterlegt.' : 'No contact yet.'}{' '}
                      <button type="button" onClick={() => openActionModal('contact')} style={linkBtn}>
                        {isDe ? 'Kontakt anlegen' : 'Add one'}
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* recent activity */}
              <div style={{ ...card, padding: '1rem 1.25rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <h3 style={{ ...sectionTitle, fontSize: '0.95rem' }}>{isDe ? 'Letzte Aktivitäten' : 'Recent activity'}</h3>
                  <button type="button" onClick={() => setCrmTab('timeline')} style={linkBtn}>
                    {isDe ? 'Ganzen Verlauf öffnen' : 'Open full timeline'} →
                  </button>
                </div>
                {detail.timeline.length === 0 ? (
                  <div style={{ padding: '1.2rem 0', color: '#94a3b8', fontSize: '0.8rem' }}>{isDe ? 'Noch keine Einträge.' : 'No entries yet.'}</div>
                ) : (
                  <div style={{ overflowX: 'auto' }}>
                    <div style={{ minWidth: 560 }}>
                      {detail.timeline.slice(0, 6).map((item, i, arr) => {
                        const meta = channelMeta[item.channel] || channelMeta.note;
                        return (
                          <div
                            key={item.id}
                            style={{
                              display: 'grid',
                              gridTemplateColumns: '130px 130px minmax(0, 1fr) 170px',
                              gap: 14,
                              alignItems: 'center',
                              padding: '0.7rem 0',
                              borderBottom: i < arr.length - 1 ? '1px solid #f1f5f9' : 'none',
                              fontSize: '0.82rem',
                            }}
                          >
                            <span style={{ color: '#64748b' }}>{item.timestamp_display}</span>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 800, color: meta.fg }}>
                              {meta.icon} {meta.label}
                            </span>
                            <span style={{ color: '#0f172a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={item.title}>
                              {item.title}
                            </span>
                            <span style={{ color: '#64748b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {item.contact_name || item.actor || (item.direction === 'automatic' ? (isDe ? 'automatisch' : 'automatic') : '')}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </>
          )}

          {/* ---------- TIMELINE / INVOICES ---------- */}
          {(crmTab === 'timeline' || crmTab === 'invoices') && (
            <div style={card}>
              {crmTab === 'timeline' && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, padding: '0.85rem 1rem', borderBottom: '1px solid #f1f5f9' }}>
                  {(['all', 'call', 'email', 'whatsapp', 'note', 'appointment', 'app_item', 'invoice'] as Array<'all' | CrmChannel>).map((ch) => {
                    const active = channelFilter === ch;
                    const meta = ch === 'all' ? null : channelMeta[ch];
                    const n = ch === 'all' ? detail.timeline.length : channelCount(ch);
                    if (ch !== 'all' && n === 0 && !active) return null;
                    return (
                      <button
                        key={ch}
                        type="button"
                        onClick={() => setChannelFilter(ch)}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 5,
                          padding: '0.32rem 0.75rem',
                          borderRadius: 999,
                          border: active ? '1px solid #0f172a' : '1px solid #e2e8f0',
                          background: active ? '#0f172a' : '#ffffff',
                          color: active ? '#ffffff' : '#334155',
                          fontSize: '0.75rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        {meta ? <span style={{ display: 'inline-flex', color: active ? '#ffffff' : meta.fg }}>{meta.icon}</span> : null}
                        {meta ? meta.label : isDe ? 'Alle' : 'All'}
                        <span style={{ opacity: 0.7 }}>{n}</span>
                      </button>
                    );
                  })}
                </div>
              )}
              {(crmTab === 'invoices' ? invoiceGroups : timelineGroups).length === 0 ? (
                <div style={{ padding: '2.5rem 1rem', textAlign: 'center', color: '#94a3b8', fontSize: '0.82rem' }}>
                  {crmTab === 'invoices' ? (isDe ? 'Keine Rechnungen.' : 'No invoices.') : isDe ? 'Keine Einträge.' : 'No entries yet.'}
                </div>
              ) : (
                <div style={{ padding: '0.4rem 1.1rem 1.1rem' }}>
                  {(crmTab === 'invoices' ? invoiceGroups : timelineGroups).map((g) => (
                    <div key={g.label}>
                      <div style={{ fontSize: '0.7rem', fontWeight: 900, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em', padding: '0.9rem 0 0.45rem' }}>
                        {g.label}
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>{g.items.map((item) => timelineRow(item))}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ---------- FOLLOW-UPS ---------- */}
          {crmTab === 'followups' && (
            <div style={card}>
              <div style={sectionHead}>
                <h3 style={sectionTitle}>
                  <BellRing size={15} color="#b91c1c" /> {isDe ? 'Offene Wiedervorlagen' : 'Open follow-ups'} {countPill(detail.follow_ups.length, overdueCount > 0)}
                </h3>
                <button type="button" onClick={() => openActionModal('followup')} style={smallAddBtn}>
                  <Plus size={12} /> {isDe ? 'Wiedervorlage' : 'Follow-up'}
                </button>
              </div>
              {detail.follow_ups.length === 0 ? (
                <div style={emptyText}>{isDe ? 'Keine offenen Wiedervorlagen.' : 'No open follow-ups.'}</div>
              ) : (
                <div style={{ padding: '0.75rem 1rem', display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {detail.follow_ups.map((fu) => (
                    <div
                      key={fu.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 12,
                        padding: '0.75rem 0.85rem',
                        borderRadius: 11,
                        border: `1px solid ${fu.is_overdue ? '#fecaca' : '#e2e8f0'}`,
                        background: fu.is_overdue ? '#fef2f2' : '#ffffff',
                      }}
                    >
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 800, fontSize: '0.86rem', color: fu.is_overdue ? '#b91c1c' : '#0f172a', overflowWrap: 'anywhere' }}>{fu.text}</div>
                        <div style={{ fontSize: '0.74rem', color: fu.is_overdue ? '#dc2626' : '#64748b', fontWeight: 600, marginTop: 2 }}>
                          {isDe ? 'Fällig' : 'Due'} {fu.due_display} · {fu.assignee}
                          {fu.is_overdue ? ` · ${isDe ? 'überfällig' : 'overdue'}` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleMarkFollowUpDone(fu.id)}
                        style={{ padding: '0.45rem 0.9rem', minHeight: 36, borderRadius: 8, border: '1px solid #a7f3d0', background: '#ecfdf5', color: '#047857', fontSize: '0.78rem', fontWeight: 800, cursor: 'pointer', flexShrink: 0 }}
                      >
                        {isDe ? 'Erledigt' : 'Done'}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ---------- APPOINTMENTS ---------- */}
          {crmTab === 'appointments' && (
            <div style={card}>
              <div style={sectionHead}>
                <h3 style={sectionTitle}>
                  <Calendar size={15} color="#6d28d9" /> {isDe ? 'Termine' : 'Appointments'}
                </h3>
                <button type="button" onClick={() => openActionModal('appointment')} style={smallAddBtn}>
                  <Plus size={12} /> {isDe ? 'Termin' : 'Appointment'}
                </button>
              </div>
              <div style={{ padding: '0.75rem 1rem' }}>
                <div style={{ ...tileLabel, marginBottom: 8 }}>{isDe ? 'Bevorstehend' : 'Upcoming'}</div>
                {detail.appointments.upcoming.length === 0 ? (
                  <div style={{ fontSize: '0.8rem', color: '#94a3b8', marginBottom: 12 }}>{isDe ? 'Kein Termin geplant.' : 'No upcoming appointments.'}</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 14 }}>
                    {detail.appointments.upcoming.map((ap) => (
                      <div key={ap.id} style={{ display: 'flex', gap: 12, alignItems: 'center', padding: '0.6rem 0.7rem', borderRadius: 11, border: '1px solid #e2e8f0' }}>
                        {dateBadge(ap.date_iso)}
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 800, fontSize: '0.86rem', color: '#0f172a', overflowWrap: 'anywhere' }}>{ap.title}</div>
                          <div style={{ fontSize: '0.74rem', color: '#64748b', marginTop: 2 }}>
                            {ap.display_time} · {ap.channel} · {ap.assignee}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                <div style={{ ...tileLabel, marginBottom: 8 }}>{isDe ? 'Vergangen' : 'Past'}</div>
                {detail.appointments.past.length === 0 ? (
                  <div style={{ fontSize: '0.8rem', color: '#94a3b8' }}>—</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {detail.appointments.past.map((ap) => (
                      <div key={ap.id} style={{ padding: '0.5rem 0.7rem', borderRadius: 9, background: '#f8fafc' }}>
                        <div style={{ fontWeight: 700, fontSize: '0.8rem', color: '#334155' }}>{ap.title}</div>
                        <div style={{ fontSize: '0.72rem', color: '#94a3b8' }}>
                          {ap.display_time} · {ap.channel} · {ap.assignee}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ---------- CONTACTS ---------- */}
          {crmTab === 'contacts' && (
            <div style={card}>
              <div style={sectionHead}>
                <h3 style={sectionTitle}>
                  <Users size={15} color="#2563eb" /> {isDe ? 'Kontakte' : 'Contacts'} {countPill(detail.contacts.length)}
                </h3>
                <button type="button" onClick={() => openActionModal('contact')} style={smallAddBtn}>
                  <Plus size={12} /> {isDe ? 'Kontakt' : 'Contact'}
                </button>
              </div>
              {detail.contacts.length === 0 ? (
                <div style={emptyText}>{isDe ? 'Keine Kontakte hinterlegt.' : 'No contacts added yet.'}</div>
              ) : (
                <div style={{ padding: '0.75rem 1rem', display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 10 }}>
                  {detail.contacts.map((ct) => (
                    <div key={ct.id} style={{ padding: '0.85rem', borderRadius: 12, border: '1px solid #e2e8f0' }}>
                      {contactBlock(ct, true)}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <div style={{ ...card, padding: '3rem', textAlign: 'center', color: '#94a3b8' }}>{isDe ? 'Mandant links auswählen.' : 'Choose a client on the left.'}</div>
      )}
      {/* ACTION MODAL */}
      {modalType && detail && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.5)',
            zIndex: 9999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1rem',
          }}
        >
          <div style={{ background: '#ffffff', borderRadius: '1rem', width: '100%', maxWidth: 480, padding: '1.35rem', boxShadow: '0 20px 30px rgba(15, 23, 42, 0.2)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.9rem' }}>
              <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 900, color: '#0f172a' }}>
                {modalType === 'call' && (isDe ? '📞 Anruf erfassen' : '📞 Log call')}
                {modalType === 'email' && (isDe ? '✉️ E-Mail schreiben' : '✉️ Write email')}
                {modalType === 'whatsapp' && (isDe ? '💬 WhatsApp senden' : '💬 Send WhatsApp')}
                {modalType === 'note' && (isDe ? '📝 Notiz hinzufügen' : '📝 Add note')}
                {modalType === 'followup' && (isDe ? '⏰ Neue Wiedervorlage' : '⏰ New follow-up')}
                {modalType === 'contact' && (isDe ? '+ Neuer Kontakt' : '+ Add contact')}
                {modalType === 'appointment' && (isDe ? '+ Neuer Termin' : '+ New appointment')}
              </h3>
              <button
                type="button"
                onClick={() => setModalType(null)}
                style={{ border: 'none', background: '#f1f5f9', borderRadius: 7, padding: 6, cursor: 'pointer' }}
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSubmitModal} style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              {modalType === 'contact' ? (
                <>
                  <input required placeholder={isDe ? 'Name *' : 'Name *'} value={contactName} onChange={(e) => setContactName(e.target.value)} style={{ padding: '0.55rem 0.75rem', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: '0.84rem' }} />
                  <input placeholder={isDe ? 'Rolle (z.B. Geschäftsführer)' : 'Role (e.g. Managing director)'} value={contactRole} onChange={(e) => setContactRole(e.target.value)} style={{ padding: '0.55rem 0.75rem', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: '0.84rem' }} />
                  <input placeholder={isDe ? 'Telefon' : 'Phone'} value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} style={{ padding: '0.55rem 0.75rem', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: '0.84rem' }} />
                  <input placeholder="Email" value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} style={{ padding: '0.55rem 0.75rem', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: '0.84rem' }} />
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.82rem', fontWeight: 700, color: '#0f172a' }}>
                    <input type="checkbox" checked={contactWaConsent} onChange={(e) => setContactWaConsent(e.target.checked)} />
                    <span>{isDe ? 'WhatsApp-Einwilligung liegt vor' : 'WhatsApp consent granted'}</span>
                  </label>
                </>
              ) : modalType === 'appointment' ? (
                <>
                  <input required placeholder={isDe ? 'Betreff / Titel *' : 'Appointment title *'} value={apptTitle} onChange={(e) => setApptTitle(e.target.value)} style={{ padding: '0.55rem 0.75rem', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: '0.84rem' }} />
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', padding: '0.6rem 0.75rem', borderRadius: 8, border: '1px solid #cbd5e1', background: '#f8fafc' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '0.75rem', fontWeight: 700, color: '#475569' }}>
                      <span>{isDe ? 'Datum & Uhrzeit wählen' : 'Select date & time'}</span>
                      {apptDateConfirmed && (
                        <span style={{ color: '#059669', fontWeight: 800 }}>
                          ✓ {isDe ? 'Bestätigt' : 'OK'}
                        </span>
                      )}
                    </div>
                    <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                      <input
                        type="date"
                        required
                        value={apptDate.slice(0, 10)}
                        onChange={(e) => {
                          const timePart = apptDate.slice(11, 16) || '10:00';
                          setApptDate(`${e.target.value}T${timePart}`);
                          setApptDateConfirmed(false);
                        }}
                        style={{ flex: '1 1 130px', padding: '0.45rem 0.6rem', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.84rem', background: '#ffffff' }}
                      />
                      <input
                        type="time"
                        required
                        value={apptDate.slice(11, 16)}
                        onChange={(e) => {
                          const datePart = apptDate.slice(0, 10) || new Date().toISOString().slice(0, 10);
                          setApptDate(`${datePart}T${e.target.value}`);
                          setApptDateConfirmed(false);
                        }}
                        style={{ flex: '0 1 110px', padding: '0.45rem 0.6rem', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.84rem', background: '#ffffff' }}
                      />
                      <button
                        type="button"
                        onClick={() => setApptDateConfirmed(true)}
                        style={{
                          padding: '0.45rem 0.85rem',
                          borderRadius: 7,
                          border: 'none',
                          background: apptDateConfirmed ? '#059669' : '#2563eb',
                          color: '#ffffff',
                          fontWeight: 800,
                          fontSize: '0.8rem',
                          cursor: 'pointer',
                        }}
                      >
                        OK
                      </button>
                    </div>
                  </div>
                  <select value={apptChannel} onChange={(e) => setApptChannel(e.target.value)} style={{ padding: '0.55rem 0.75rem', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: '0.84rem' }}>
                    <option value="Phone">Phone</option>
                    <option value="Video">Video</option>
                    <option value="At the office">At the office</option>
                  </select>
                </>
              ) : modalType === 'followup' ? (
                <>
                  <input required placeholder={isDe ? 'Aufgabe / Erinnerung *' : 'Follow-up text *'} value={formTitle} onChange={(e) => setFormTitle(e.target.value)} style={{ padding: '0.55rem 0.75rem', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: '0.84rem' }} />
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.6rem' }}>
                    <input type="date" required value={formFollowUpDate} onChange={(e) => setFormFollowUpDate(e.target.value)} style={{ padding: '0.55rem 0.75rem', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: '0.84rem' }} />
                    <input value={formAssignee} onChange={(e) => setFormAssignee(e.target.value)} placeholder="Assignee" style={{ padding: '0.55rem 0.75rem', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: '0.84rem' }} />
                  </div>
                </>
              ) : (
                <>
                  {modalType === 'email' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                      <label style={{ fontSize: '0.75rem', fontWeight: 700, color: '#475569' }}>{isDe ? 'An' : 'To'}</label>
                      <select
                        value={formEmailRecipient}
                        onChange={(e) => setFormEmailRecipient(e.target.value)}
                        style={{ padding: '0.55rem 0.75rem', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: '0.84rem' }}
                      >
                        {detail.contacts.filter((ct) => ct.email).map((ct) => (
                          <option key={ct.id} value={ct.id}>
                            {ct.name} ({ct.role}) · {ct.email}
                          </option>
                        ))}
                        <option value="__other__">{isDe ? '✏️ Andere E-Mail-Adresse …' : '✏️ Another email address …'}</option>
                      </select>
                      {formEmailRecipient === '__other__' && (
                        <input
                          type="text"
                          inputMode="email"
                          autoComplete="off"
                          required
                          autoFocus
                          placeholder={isDe ? 'name@firma.de (mehrere mit Komma)' : 'name@company.com (several: comma)'}
                          value={formOtherEmail}
                          onChange={(e) => setFormOtherEmail(e.target.value)}
                          style={{ padding: '0.55rem 0.75rem', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: '0.84rem' }}
                        />
                      )}
                    </div>
                  )}

                  {modalType !== 'note' && modalType !== 'email' && detail.contacts.length > 0 && (
                    <select value={formContactId} onChange={(e) => setFormContactId(e.target.value)} style={{ padding: '0.55rem 0.75rem', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: '0.84rem' }}>
                      {detail.contacts.map((ct) => (
                        <option key={ct.id} value={ct.id}>
                          {ct.name} ({ct.role})
                        </option>
                      ))}
                    </select>
                  )}

                  {waConsentBlocked && (
                    <div style={{ padding: '0.65rem 0.75rem', borderRadius: 8, background: '#fef2f2', border: '1px solid #fca5a5', color: '#b91c1c', fontSize: '0.78rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                      <AlertTriangle size={15} />
                      <span>
                        {isDe
                          ? 'Keine WhatsApp-Einwilligung für diesen Kontakt!'
                          : 'WhatsApp consent is "no" for this contact. Sending blocked.'}
                      </span>
                    </div>
                  )}

                  {modalType === 'call' && (
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.6rem' }}>
                      <select value={formDirection} onChange={(e) => setFormDirection(e.target.value as any)} style={{ padding: '0.55rem 0.75rem', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: '0.84rem' }}>
                        <option value="outgoing">{isDe ? 'Ausgehend' : 'Outgoing'}</option>
                        <option value="incoming">{isDe ? 'Eingehend' : 'Incoming'}</option>
                      </select>
                      <input value={formDuration} onChange={(e) => setFormDuration(e.target.value)} placeholder="Duration (e.g. 5 min.)" style={{ padding: '0.55rem 0.75rem', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: '0.84rem' }} />
                    </div>
                  )}

                  <input
                    required
                    placeholder={
                      modalType === 'email'
                        ? (isDe ? 'Betreff *' : 'Subject *')
                        : (isDe ? 'Zusammenfassung / Nachricht *' : 'Summary / Message *')
                    }
                    value={formTitle}
                    onChange={(e) => setFormTitle(e.target.value)}
                    style={{ padding: '0.55rem 0.75rem', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: '0.84rem' }}
                  />

                  {modalType === 'email' && (
                    <textarea
                      rows={6}
                      placeholder={isDe ? 'Nachricht...' : 'Email text...'}
                      value={formBody}
                      onChange={(e) => setFormBody(e.target.value)}
                      style={{ padding: '0.55rem 0.75rem', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: '0.84rem' }}
                    />
                  )}

                  {/* Simultaneous Follow-up option */}
                  <div style={{ paddingTop: 4, borderTop: '1px solid #f1f5f9' }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.8rem', fontWeight: 700, color: '#334155' }}>
                      <input type="checkbox" checked={formFollowUpEnabled} onChange={(e) => setFormFollowUpEnabled(e.target.checked)} />
                      <span>{isDe ? 'Gleichzeitig Wiedervorlage anlegen' : 'Create follow-up at the same time'}</span>
                    </label>
                    {formFollowUpEnabled && (
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 130px', gap: '0.5rem', marginTop: 8 }}>
                        <input
                          placeholder={isDe ? 'Wiedervorlage-Text' : 'Follow-up text'}
                          value={formFollowUpText}
                          onChange={(e) => setFormFollowUpText(e.target.value)}
                          style={{ padding: '0.48rem 0.65rem', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.8rem' }}
                        />
                        <input
                          type="date"
                          value={formFollowUpDate}
                          onChange={(e) => setFormFollowUpDate(e.target.value)}
                          style={{ padding: '0.48rem 0.65rem', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.8rem' }}
                        />
                      </div>
                    )}
                  </div>
                </>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '0.5rem' }}>
                <button
                  type="button"
                  onClick={() => setModalType(null)}
                  style={{ padding: '0.5rem 1rem', borderRadius: 8, border: '1px solid #cbd5e1', background: '#ffffff', fontWeight: 700, cursor: 'pointer' }}
                >
                  {isDe ? 'Abbrechen' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={submitting || waConsentBlocked}
                  style={{
                    padding: '0.5rem 1.15rem',
                    borderRadius: 8,
                    border: 'none',
                    background: waConsentBlocked ? '#cbd5e1' : '#10b981',
                    color: '#ffffff',
                    fontWeight: 800,
                    cursor: waConsentBlocked ? 'not-allowed' : 'pointer',
                  }}
                >
                  {submitting
                    ? '...'
                    : modalType === 'email'
                      ? (isDe ? 'Senden' : 'Send')
                      : (isDe ? 'Speichern' : 'Save')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {chatOpen && detail && (
        <ClientChatModal
          isDe={isDe}
          clientId={detail.client_id}
          clientName={detail.name}
          clientNumber={detail.client_number}
          onClose={() => {
            setChatOpen(false);
            loadChatUnread(detail.client_id);
          }}
        />
      )}
    </div>
  );
};
