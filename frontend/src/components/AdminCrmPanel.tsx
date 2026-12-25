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
      setModalType(null);
      success(isDe ? 'Gespeichert' : 'Saved to CRM');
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

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(240px, 280px) 1fr', gap: '1rem', alignItems: 'start' }}>
      {/* LEFT: Client Switcher List */}
      <div
        style={{
          background: '#ffffff',
          borderRadius: '1rem',
          border: '1px solid #e2e8f0',
          overflow: 'hidden',
          boxShadow: '0 2px 8px rgba(15, 23, 42, 0.03)',
        }}
      >
        <div style={{ padding: '0.75rem', borderBottom: '1px solid #e2e8f0' }}>
          <div style={{ position: 'relative' }}>
            <Search size={14} color="#94a3b8" style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)' }} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={isDe ? 'Mandant suchen: Name oder Nr.' : 'Search client: name or no.'}
              style={{
                width: '100%',
                padding: '0.48rem 0.7rem 0.48rem 2rem',
                borderRadius: 8,
                border: '1px solid #cbd5e1',
                background: '#f8fafc',
                fontSize: '0.78rem',
                color: '#0f172a',
                boxSizing: 'border-box',
              }}
            />
          </div>
        </div>

        <div style={{ maxHeight: 680, overflowY: 'auto' }}>
          {loadingList && clients.length === 0 ? (
            <div style={{ padding: '1.5rem', textAlign: 'center', color: '#64748b', fontSize: '0.8rem' }}>
              {isDe ? 'Lade...' : 'Loading...'}
            </div>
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
                    padding: '0.75rem 0.9rem',
                    borderBottom: '1px solid #f1f5f9',
                    background: active ? '#eff6ff' : '#ffffff',
                    borderLeft: active ? '4px solid #2563eb' : '4px solid transparent',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 6 }}>
                    <span style={{ fontWeight: 800, fontSize: '0.82rem', color: active ? '#1d4ed8' : '#0f172a' }}>
                      {c.client_number} · {c.name}
                    </span>
                    {c.due_followups_count > 0 && (
                      <span
                        style={{
                          padding: '1px 6px',
                          borderRadius: 6,
                          background: '#fee2e2',
                          color: '#b91c1c',
                          fontSize: '0.68rem',
                          fontWeight: 900,
                          whiteSpace: 'nowrap',
                        }}
                      >
                        ⏰ {c.due_followups_count}
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: '0.71rem', color: '#64748b', marginTop: 3 }}>
                    {isDe ? 'Letzter Kontakt' : 'Last contact'}: {c.last_contact_label}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* RIGHT: Single Client CRM Hub */}
      {loadingDetail && !detail ? (
        <div style={{ background: '#ffffff', borderRadius: '1rem', border: '1px solid #e2e8f0', padding: '3rem', textAlign: 'center', color: '#64748b' }}>
          {isDe ? 'Lade CRM...' : 'Loading CRM...'}
        </div>
      ) : detail ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {/* Top Header + Action Buttons */}
          <div style={{ background: '#ffffff', borderRadius: '1rem', border: '1px solid #e2e8f0', padding: '1.15rem 1.25rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.9rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.8rem' }}>
                <div
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: 11,
                    background: '#ecfdf5',
                    border: '1px solid #a7f3d0',
                    color: '#059669',
                    fontWeight: 900,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {initials(detail.name)}
                </div>
                <div>
                  <h2 style={{ margin: 0, fontSize: '1.18rem', fontWeight: 900, color: '#0f172a' }}>
                    {detail.name}
                  </h2>
                  <div style={{ fontSize: '0.78rem', color: '#64748b', fontWeight: 600 }}>
                    {isDe ? 'Mandantennr.' : 'Customer number'} {detail.client_number} · {detail.industry}
                  </div>
                </div>
              </div>

              {onOpenClientOverview && (
                <button
                  type="button"
                  onClick={() => onOpenClientOverview(detail.client_id)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    padding: '0.45rem 0.85rem',
                    borderRadius: 8,
                    border: '1px solid #cbd5e1',
                    background: '#f8fafc',
                    color: '#0f172a',
                    fontSize: '0.8rem',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  <span>{isDe ? 'Zum Mandanten' : 'To client'}</span>
                  <ArrowRight size={14} />
                </button>
              )}
            </div>

            {/* 5 Action Buttons */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
              <button
                type="button"
                onClick={() => openActionModal('call')}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '0.48rem 0.9rem', borderRadius: 8, border: '1px solid #fbcfe8', background: '#fdf2f8', color: '#be185d', fontWeight: 800, fontSize: '0.8rem', cursor: 'pointer' }}
              >
                <Phone size={14} /> {isDe ? 'Anruf' : 'Call'}
              </button>
              <button
                type="button"
                onClick={() => openActionModal('email')}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '0.48rem 0.9rem', borderRadius: 8, border: '1px solid #bfdbfe', background: '#eff6ff', color: '#1d4ed8', fontWeight: 800, fontSize: '0.8rem', cursor: 'pointer' }}
              >
                <Mail size={14} /> {isDe ? 'E-Mail schreiben' : 'Write email'}
              </button>
              <button
                type="button"
                onClick={() => openActionModal('whatsapp')}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '0.48rem 0.9rem', borderRadius: 8, border: '1px solid #a7f3d0', background: '#ecfdf5', color: '#059669', fontWeight: 800, fontSize: '0.8rem', cursor: 'pointer' }}
              >
                <MessageCircle size={14} /> {isDe ? 'WhatsApp senden' : 'Send WhatsApp'}
              </button>
              <button
                type="button"
                onClick={() => openActionModal('note')}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '0.48rem 0.9rem', borderRadius: 8, border: '1px solid #fde68a', background: '#fffbeb', color: '#b45309', fontWeight: 800, fontSize: '0.8rem', cursor: 'pointer' }}
              >
                <StickyNote size={14} /> {isDe ? 'Notiz' : 'Note'}
              </button>
              <button
                type="button"
                onClick={() => openActionModal('followup')}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '0.48rem 0.9rem', borderRadius: 8, border: '1px solid #fecaca', background: '#fef2f2', color: '#b91c1c', fontWeight: 800, fontSize: '0.8rem', cursor: 'pointer' }}
              >
                <BellRing size={14} /> {isDe ? 'Wiedervorlage' : 'Follow-up'}
              </button>
              <button
                type="button"
                onClick={() => setChatOpen(true)}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '0.48rem 0.9rem', borderRadius: 8, border: '1px solid #99f6e4', background: '#f0fdfa', color: '#0f766e', fontWeight: 800, fontSize: '0.8rem', cursor: 'pointer' }}
              >
                <MessageSquare size={14} /> {isDe ? 'Nachricht' : 'Message'}
                {chatUnread > 0 && (
                  <span style={{ background: '#dc2626', color: '#ffffff', borderRadius: 999, padding: '0 7px', fontSize: '0.7rem', fontWeight: 800 }}>{chatUnread}</span>
                )}
              </button>
            </div>
          </div>

          {/* 2-Column Body: Left (Contacts, Follow-ups, Appointments) | Right (Unified Timeline) */}
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(260px, 320px) 1fr', gap: '1rem', alignItems: 'start' }}>
            {/* Left Column Cards */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              {/* Contacts */}
              <div style={{ background: '#ffffff', borderRadius: '1rem', border: '1px solid #e2e8f0', padding: '1rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <h3 style={{ margin: 0, fontSize: '0.92rem', fontWeight: 900, color: '#0f172a' }}>
                    {isDe ? 'Kontakte' : 'Contacts'}
                  </h3>
                  <button
                    type="button"
                    onClick={() => openActionModal('contact')}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 3, padding: '3px 8px', borderRadius: 7, border: '1px solid #cbd5e1', background: '#f8fafc', color: '#0f172a', fontSize: '0.72rem', fontWeight: 800, cursor: 'pointer' }}
                  >
                    <Plus size={12} /> {isDe ? 'Kontakt' : 'Contact'}
                  </button>
                </div>

                {detail.contacts.length === 0 ? (
                  <div style={{ fontSize: '0.78rem', color: '#94a3b8' }}>
                    {isDe ? 'Keine Kontakte hinterlegt.' : 'No contacts added yet.'}
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                    {detail.contacts.map((ct, idx) => (
                      <div key={ct.id} style={{ borderTop: idx > 0 ? '1px solid #f1f5f9' : 'none', paddingTop: idx > 0 ? '0.65rem' : 0 }}>
                        <div style={{ fontWeight: 800, fontSize: '0.84rem', color: '#0f172a' }}>{ct.name}</div>
                        <div style={{ fontSize: '0.72rem', color: '#64748b', marginBottom: 3 }}>{ct.role}</div>
                        {ct.phone && (
                          <div style={{ fontSize: '0.76rem', color: '#2563eb', fontWeight: 600 }}>{ct.phone}</div>
                        )}
                        {ct.email && (
                          <div style={{ fontSize: '0.76rem', color: '#2563eb', fontWeight: 600 }}>{ct.email}</div>
                        )}
                        <div style={{ fontSize: '0.71rem', marginTop: 3, fontWeight: 700, color: ct.whatsapp_consent ? '#059669' : '#94a3b8' }}>
                          WhatsApp {isDe ? 'Einwilligung' : 'consent'}: {ct.whatsapp_consent ? (isDe ? 'ja' : 'yes') : (isDe ? 'nein' : 'no')}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Follow-ups */}
              <div style={{ background: '#ffffff', borderRadius: '1rem', border: '1px solid #e2e8f0', padding: '1rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <h3 style={{ margin: 0, fontSize: '0.92rem', fontWeight: 900, color: '#0f172a' }}>
                    {isDe ? 'Wiedervorlagen' : 'Follow-ups'}
                  </h3>
                  <span style={{ padding: '1px 7px', borderRadius: 6, background: '#f1f5f9', color: '#475569', fontSize: '0.72rem', fontWeight: 800 }}>
                    {detail.follow_ups.length}
                  </span>
                </div>

                {detail.follow_ups.length === 0 ? (
                  <div style={{ fontSize: '0.78rem', color: '#94a3b8' }}>
                    {isDe ? 'Keine offenen Wiedervorlagen.' : 'No open follow-ups.'}
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                    {detail.follow_ups.map((fu) => (
                      <div
                        key={fu.id}
                        style={{
                          padding: '0.65rem',
                          borderRadius: 9,
                          border: fu.is_overdue ? '1px solid #fca5a5' : '1px solid #e2e8f0',
                          background: fu.is_overdue ? '#fef2f2' : '#f8fafc',
                        }}
                      >
                        <div style={{ fontWeight: 800, fontSize: '0.8rem', color: fu.is_overdue ? '#b91c1c' : '#0f172a' }}>
                          {fu.text}
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 6 }}>
                          <span style={{ fontSize: '0.72rem', color: fu.is_overdue ? '#dc2626' : '#64748b', fontWeight: 700 }}>
                            {fu.assignee} · {fu.due_display}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleMarkFollowUpDone(fu.id)}
                            style={{
                              padding: '2px 9px',
                              borderRadius: 6,
                              border: '1px solid #a7f3d0',
                              background: '#ecfdf5',
                              color: '#059669',
                              fontSize: '0.72rem',
                              fontWeight: 800,
                              cursor: 'pointer',
                            }}
                          >
                            {isDe ? 'Erledigt' : 'Done'}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Appointments */}
              <div style={{ background: '#ffffff', borderRadius: '1rem', border: '1px solid #e2e8f0', padding: '1rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <h3 style={{ margin: 0, fontSize: '0.92rem', fontWeight: 900, color: '#0f172a', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <Calendar size={15} color="#2563eb" />
                    {isDe ? 'Termine' : 'Appointments'}
                  </h3>
                  <button
                    type="button"
                    onClick={() => openActionModal('appointment')}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 3, padding: '3px 8px', borderRadius: 7, border: '1px solid #cbd5e1', background: '#f8fafc', color: '#0f172a', fontSize: '0.72rem', fontWeight: 800, cursor: 'pointer' }}
                  >
                    <Plus size={12} /> {isDe ? 'Termin' : 'Appointment'}
                  </button>
                </div>

                <div style={{ fontSize: '0.7rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase', marginBottom: 4 }}>
                  {isDe ? 'Bevorstehend' : 'Upcoming'}
                </div>
                {detail.appointments.upcoming.length === 0 ? (
                  <div style={{ fontSize: '0.75rem', color: '#94a3b8', marginBottom: 8 }}>—</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 10 }}>
                    {detail.appointments.upcoming.map((ap) => (
                      <div key={ap.id} style={{ padding: '0.5rem 0.6rem', borderRadius: 8, background: '#f8fafc', borderLeft: '3px solid #2563eb' }}>
                        <div style={{ fontWeight: 800, fontSize: '0.78rem', color: '#0f172a' }}>{ap.title}</div>
                        <div style={{ fontSize: '0.71rem', color: '#64748b', marginTop: 2 }}>
                          {ap.display_time} · {ap.channel} · {ap.assignee}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div style={{ fontSize: '0.7rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase', marginBottom: 4 }}>
                  {isDe ? 'Vergangen' : 'Past'}
                </div>
                {detail.appointments.past.length === 0 ? (
                  <div style={{ fontSize: '0.75rem', color: '#94a3b8' }}>—</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {detail.appointments.past.map((ap) => (
                      <div key={ap.id} style={{ padding: '0.5rem 0.6rem', borderRadius: 8, background: '#f8fafc', borderLeft: '3px solid #10b981' }}>
                        <div style={{ fontWeight: 800, fontSize: '0.78rem', color: '#0f172a' }}>{ap.title}</div>
                        <div style={{ fontSize: '0.71rem', color: '#64748b', marginTop: 2 }}>
                          {ap.display_time} · {ap.channel} · {ap.assignee}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Right Column: Unified Timeline */}
            <div style={{ background: '#ffffff', borderRadius: '1rem', border: '1px solid #e2e8f0', padding: '1.15rem' }}>
              <h3 style={{ margin: '0 0 0.75rem', fontSize: '0.96rem', fontWeight: 900, color: '#0f172a' }}>
                Timeline
              </h3>

              {/* Channel Filter Pills */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', marginBottom: '1rem' }}>
                <button
                  type="button"
                  onClick={() => setChannelFilter('all')}
                  style={{
                    padding: '0.32rem 0.75rem',
                    borderRadius: 999,
                    border: channelFilter === 'all' ? '1.5px solid #0f172a' : '1px solid #cbd5e1',
                    background: channelFilter === 'all' ? '#0f172a' : '#ffffff',
                    color: channelFilter === 'all' ? '#ffffff' : '#334155',
                    fontSize: '0.75rem',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  {isDe ? 'Alle' : 'All'}
                </button>
                {(['call', 'email', 'whatsapp', 'note', 'appointment', 'app_item', 'invoice'] as CrmChannel[]).map((ch) => {
                  const active = channelFilter === ch;
                  const meta = channelMeta[ch];
                  return (
                    <button
                      key={ch}
                      type="button"
                      onClick={() => setChannelFilter(ch)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                        padding: '0.32rem 0.7rem',
                        borderRadius: 999,
                        border: active ? '1.5px solid #0f172a' : '1px solid #cbd5e1',
                        background: active ? '#0f172a' : '#f8fafc',
                        color: active ? '#ffffff' : '#334155',
                        fontSize: '0.74rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {meta.icon}
                      <span>{meta.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Timeline Entries */}
              {filteredTimeline.length === 0 ? (
                <div style={{ padding: '2rem', textAlign: 'center', color: '#94a3b8', fontSize: '0.82rem' }}>
                  {isDe ? 'Keine Einträge in diesem Kanal.' : 'No entries in this channel.'}
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                  {filteredTimeline.map((item) => {
                    const meta = channelMeta[item.channel] || channelMeta.note;
                    // invoice entries open the invoice PDF
                    const invoiceId = item.channel === 'invoice' && item.id.startsWith('auto_inv_') ? item.id.slice(9) : '';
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
                          padding: '0.8rem 0.9rem',
                          borderRadius: 10,
                          border: '1px solid #e2e8f0',
                          background: '#f8fafc',
                          display: 'flex',
                          alignItems: 'flex-start',
                          justifyContent: 'space-between',
                          gap: '0.75rem',
                        }}
                      >
                        <div style={{ display: 'flex', gap: '0.7rem', alignItems: 'flex-start' }}>
                          <div
                            style={{
                              width: 30,
                              height: 30,
                              borderRadius: 8,
                              background: meta.bg,
                              color: meta.fg,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              flexShrink: 0,
                              marginTop: 2,
                            }}
                          >
                            {meta.icon}
                          </div>

                          <div>
                            <div style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 600 }}>
                              {item.timestamp_display} · {meta.label}
                              {item.direction ? ` · ${item.direction}` : ''}
                              {item.contact_name ? ` · ${item.contact_name}` : ''}
                              {item.actor ? ` · ${item.actor}` : ''}
                              {item.duration_label ? ` · ${item.duration_label}` : ''}
                            </div>
                            <div style={{ fontSize: '0.84rem', fontWeight: 800, color: '#0f172a', marginTop: 3 }}>
                              {item.title}
                            </div>
                            {item.body && (
                              <div style={{ fontSize: '0.78rem', color: '#475569', marginTop: 2 }}>
                                {item.body}
                              </div>
                            )}
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
                              {item.tag && (
                                <span
                                  style={{
                                    padding: '2px 7px',
                                    borderRadius: 5,
                                    background: item.tag === 'Overdue' || item.tag === 'Dunning 1' ? '#fee2e2' : '#e2e8f0',
                                    color: item.tag === 'Overdue' || item.tag === 'Dunning 1' ? '#b91c1c' : '#334155',
                                    fontSize: '0.69rem',
                                    fontWeight: 800,
                                  }}
                                >
                                  {item.tag}
                                </span>
                              )}
                              {item.attachment_name && (
                                <span
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 4,
                                    padding: '2px 8px',
                                    borderRadius: 5,
                                    background: '#eff6ff',
                                    border: '1px solid #bfdbfe',
                                    color: '#1d4ed8',
                                    fontSize: '0.7rem',
                                    fontWeight: 700,
                                  }}
                                >
                                  <FileText size={11} />
                                  {item.attachment_name}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {item.read_only && (
                          <button
                            type="button"
                            onClick={() => info(`${detail.name}: ${item.title}`)}
                            style={{
                              padding: '3px 10px',
                              borderRadius: 6,
                              border: '1px solid #cbd5e1',
                              background: '#ffffff',
                              color: '#0f172a',
                              fontSize: '0.72rem',
                              fontWeight: 800,
                              cursor: 'pointer',
                              flexShrink: 0,
                            }}
                          >
                            {isDe ? 'Öffnen' : 'open'}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}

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
                  {modalType !== 'note' && detail.contacts.length > 0 && (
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
                      rows={3}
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
                  {submitting ? '...' : (isDe ? 'Speichern' : 'Save')}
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
