import React, { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSnackbar } from '../context/SnackbarContext';
import type { Language } from '../translations';
import GoogleCalendarConnect from './GoogleCalendarConnect';

const API_BASE =
  typeof window !== 'undefined' &&
  window.location.hostname !== 'localhost' &&
  window.location.hostname !== '127.0.0.1'
    ? '/api'
    : 'http://localhost:5000/api';

/** A person = the name of a user from User Management. */
type PersonId = string;
type EventType = 'At the office' | 'Video' | 'Phone' | 'Internal' | 'Private';

interface CalendarEventView {
  id: string;
  title: string;
  start_utc: string;
  end_utc: string;
  type: EventType;
  people: PersonId[];
  location_or_link: string;
  client_id?: string | null;
  client_number?: string | null;
  client_name?: string | null;
  is_prospect?: boolean;
  clients?: Array<{ client_id: string | null; client_number?: string | null; client_name: string; is_prospect?: boolean }>;
  note: string;
  is_private: boolean;
  status: 'confirmed' | 'requested' | 'proposed';
  masked_busy: boolean;
  primary_person: PersonId;
  color_hex: string;
}

interface PersonOption {
  id: PersonId;
  label: string;
  tz: string;
  color: string;
  bg: string;
}

// Same palette + hash as the backend (clientCalendarService.personColor), so chip and event colours match.
const PERSON_PALETTE: Array<[string, string]> = [
  ['#2563eb', '#eff6ff'],
  ['#16a34a', '#ecfdf5'],
  ['#d97706', '#fffbeb'],
  ['#7c3aed', '#f5f3ff'],
  ['#db2777', '#fdf2f8'],
  ['#0891b2', '#ecfeff'],
  ['#dc2626', '#fef2f2'],
  ['#4f46e5', '#eef2ff'],
  ['#65a30d', '#f7fee7'],
  ['#ea580c', '#fff7ed'],
];

function personPalette(name: string): [string, string] {
  let h = 0;
  for (const ch of String(name || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PERSON_PALETTE[h % PERSON_PALETTE.length];
}

function personTz(name: string, city?: string | null): string {
  return /dubai|uae|abu\s*dhabi|sharjah/i.test(`${name} ${city || ''}`) ? 'Asia/Dubai' : 'Europe/Berlin';
}

const HOURS = Array.from({ length: 13 }, (_, i) => i + 7); // 07:00..19:00

function formatTimeInZone(iso: string, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone,
    }).format(new Date(iso));
  } catch {
    return iso.slice(11, 16);
  }
}

function formatDayDateInZone(iso: string, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      weekday: 'long',
      day: '2-digit',
      month: 'long',
      timeZone,
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getDateKeyInZone(date: Date, timeZone: string): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      timeZone,
    }).formatToParts(date);
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    return `${y}-${m}-${d}`;
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

function getHourMinuteInZone(iso: string, timeZone: string): { hour: number; minute: number } {
  const hhmm = formatTimeInZone(iso, timeZone);
  const [h, m] = hhmm.split(':').map(Number);
  return { hour: h || 0, minute: m || 0 };
}

export const AdminCalendarPanel: React.FC<{
  lang: Language;
  onOpenClient?: (clientId: string) => void;
  onOpenCrm?: (clientId: string) => void;
  onTodayBadgeChange?: (count: number) => void;
}> = ({ lang, onOpenClient, onOpenCrm, onTodayBadgeChange }) => {
  const isDe = lang === 'de';
  const { token, user: currentUser } = useAuth();
  const { success, error } = useSnackbar();

  // People = active users from User Management (no clients)
  const [people, setPeople] = useState<PersonOption[]>([]);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${API_BASE}/admin/users`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
        if (!res.ok) return;
        const data = await res.json();
        const list: PersonOption[] = (Array.isArray(data) ? data : [])
          .filter((u: any) => u && u.role !== 'CLIENT' && u.is_active !== false && u.created_via !== 'NEW_CLIENT' && String(u.name || '').trim())
          .map((u: any) => {
            const name = String(u.name).trim();
            const [color, bg] = personPalette(name);
            return { id: name, label: name, tz: personTz(name, u.city), color, bg };
          })
          .filter((p: PersonOption, i: number, arr: PersonOption[]) => arr.findIndex((x) => x.id === p.id) === i)
          .sort((a: PersonOption, b: PersonOption) => a.label.localeCompare(b.label));
        if (!cancelled) setPeople(list);
      } catch {
        // keep empty list
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);
  const ALL_PEOPLE = people;

  const [calendarMode, setCalendarMode] = useState<'team' | 'my'>('team');
  const [signedInAs, setSignedInAs] = useState<PersonId>(() => String(currentUser?.name || ''));
  const [viewType, setViewType] = useState<'week' | 'month' | 'list'>('week');
  const [peopleFilter, setPeopleFilter] = useState<PersonId[]>([]);
  const [anchorDate, setAnchorDate] = useState<Date>(() => new Date());

  const [events, setEvents] = useState<CalendarEventView[]>([]);
  const [requests, setRequests] = useState<CalendarEventView[]>([]);
  const [selectedEvent, setSelectedEvent] = useState<CalendarEventView | null>(null);
  const [loading, setLoading] = useState(true);

  // Create / Edit Appointment Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formTitle, setFormTitle] = useState('');
  // Client field: several clients can be ticked; "Other" = names typed by hand (comma separated)
  const [formClientIds, setFormClientIds] = useState<string[]>([]);
  const [formOtherOn, setFormOtherOn] = useState(false);
  const [formOtherName, setFormOtherName] = useState('');
  const [clientPickerOpen, setClientPickerOpen] = useState(false);
  const [clientSearch, setClientSearch] = useState('');
  const [clientOptions, setClientOptions] = useState<Array<{ client_id: string; name: string; client_number: string }>>([]);
  const [listScope, setListScope] = useState<'upcoming' | 'past'>('upcoming');

  // all clients for the "Client" dropdown
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${API_BASE}/admin/client-overview`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
        if (!res.ok) return;
        const data = await res.json();
        const list = (Array.isArray(data?.clients) ? data.clients : []).map((c: any) => ({
          client_id: String(c.client_id),
          name: String(c.name || c.client_id),
          client_number: String(c.client_number || ''),
        }));
        list.sort((a: any, b: any) => a.client_number.localeCompare(b.client_number, undefined, { numeric: true }) || a.name.localeCompare(b.name));
        if (!cancelled) setClientOptions(list);
      } catch {
        // dropdown stays empty – "Other" still works
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);
  const [formDate, setFormDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [formFrom, setFormFrom] = useState('10:00');
  const [formTo, setFormTo] = useState('11:00');
  const [formType, setFormType] = useState<EventType>('At the office');
  const [formPeople, setFormPeople] = useState<PersonId[]>([]);
  const [formLocation, setFormLocation] = useState('');
  const [formNote, setFormNote] = useState('');
  const [formPrivate, setFormPrivate] = useState(false);
  const [saving, setSaving] = useState(false);

  // "Signed in as": the logged-in user if he is in the list, otherwise the first person
  useEffect(() => {
    if (people.length === 0) return;
    if (!people.some((p) => p.id === signedInAs)) {
      const me = people.find((p) => p.id === String(currentUser?.name || ''));
      setSignedInAs(me ? me.id : people[0].id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [people]);

  const tzOf = (name: string) => people.find((p) => p.id === name)?.tz || personTz(name);
  const viewerTz = tzOf(signedInAs);
  const viewerTzLabel = viewerTz === 'Asia/Dubai' ? 'Dubai' : 'Hanau';

  const loadCalendar = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        view: calendarMode,
        person: signedInAs,
      });
      if (peopleFilter.length > 0) {
        params.set('people', peopleFilter.join(','));
      }
      const res = await fetch(`${API_BASE}/admin/calendar?${params.toString()}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        const evList: CalendarEventView[] = data.events || [];
        setEvents(evList);
        setRequests(data.requests || []);
        if (onTodayBadgeChange) onTodayBadgeChange(data.today_count || 0);
        if (selectedEvent) {
          const updated = evList.find((x) => x.id === selectedEvent.id) || null;
          setSelectedEvent(updated);
        }
      }
    } catch (e: any) {
      error(e?.message || 'Failed to load calendar');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCalendar();
  }, [calendarMode, signedInAs, peopleFilter]);

  const togglePersonFilter = (p: PersonId) => {
    setPeopleFilter((prev) =>
      prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p]
    );
  };

  // Week Monday..Sunday based on anchorDate
  const weekDays = (() => {
    const d = new Date(anchorDate);
    const day = d.getDay();
    const diff = day === 0 ? -6 : 1 - day;
    const mon = new Date(d.getFullYear(), d.getMonth(), d.getDate() + diff);
    return Array.from({ length: 7 }, (_, i) => {
      const cur = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + i);
      return cur;
    });
  })();

  const weekRangeLabel = `${weekDays[0].toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: '2-digit' })} – ${weekDays[6].toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: '2-digit' })}`;
  const monthLabel = anchorDate.toLocaleDateString(isDe ? 'de-DE' : 'en-GB', { month: 'long', year: 'numeric' });

  const shiftPeriod = (dir: -1 | 1) => {
    const d = new Date(anchorDate);
    if (viewType === 'month') {
      d.setMonth(d.getMonth() + dir);
    } else {
      d.setDate(d.getDate() + dir * 7);
    }
    setAnchorDate(d);
  };

  const openNewModal = (defaultDate?: string, defaultHour?: number) => {
    setEditingId(null);
    setFormTitle('');
    setFormClientIds([]);
    setFormOtherOn(false);
    setFormOtherName('');
    setClientSearch('');
    setClientPickerOpen(false);
    setFormDate(defaultDate || new Date().toISOString().slice(0, 10));
    setFormFrom(defaultHour !== undefined ? `${String(defaultHour).padStart(2, '0')}:00` : '10:00');
    setFormTo(defaultHour !== undefined ? `${String(defaultHour + 1).padStart(2, '0')}:00` : '11:00');
    setFormType('At the office');
    setFormPeople([signedInAs]);
    setFormLocation('');
    setFormNote('');
    setFormPrivate(false);
    setModalOpen(true);
  };

  const openEditModal = (ev: CalendarEventView) => {
    if (ev.masked_busy || ev.id.startsWith('gcal_')) return;
    setEditingId(ev.id);
    setFormTitle(ev.title);
    {
      const refs =
        ev.clients && ev.clients.length > 0
          ? ev.clients
          : ev.client_name || ev.client_id
            ? [{ client_id: ev.client_id || null, client_number: ev.client_number || null, client_name: ev.client_name || '', is_prospect: ev.is_prospect }]
            : [];
      const ids: string[] = [];
      const others: string[] = [];
      for (const r of refs) {
        const match = clientOptions.find(
          (c) =>
            (r.client_id && c.client_id === r.client_id) ||
            (r.client_number && c.client_number && c.client_number === String(r.client_number))
        );
        if (match) ids.push(match.client_id);
        else if (r.client_name) others.push(r.client_name);
      }
      setFormClientIds(Array.from(new Set(ids)));
      setFormOtherOn(others.length > 0);
      setFormOtherName(others.join(', '));
      setClientSearch('');
      setClientPickerOpen(false);
    }
    setFormDate(getDateKeyInZone(new Date(ev.start_utc), viewerTz));
    setFormFrom(formatTimeInZone(ev.start_utc, viewerTz));
    setFormTo(formatTimeInZone(ev.end_utc, viewerTz));
    setFormType(ev.type);
    setFormPeople(ev.people);
    setFormLocation(ev.location_or_link);
    setFormNote(ev.note);
    setFormPrivate(ev.is_private);
    setModalOpen(true);
  };

  const toUtcIso = (dateYmd: string, hhmm: string): string => {
    const [y, m, d] = dateYmd.split('-').map(Number);
    const [hh, mm] = hhmm.split(':').map(Number);
    const tzOffsetHours = viewerTz === 'Asia/Dubai' ? 4 : 1; // Dubai UTC+4, Berlin CET UTC+1
    return new Date(Date.UTC(y, m - 1, d, (hh || 0) - tzOffsetHours, mm || 0, 0)).toISOString();
  };

  const handleSaveEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formTitle.trim()) return;
    setSaving(true);
    try {
      const startUtc = toUtcIso(formDate, formFrom);
      const endUtc = toUtcIso(formDate, formTo);
      const pickedList = clientOptions.filter((c) => formClientIds.includes(c.client_id));
      const otherNames = formOtherOn
        ? formOtherName.split(',').map((x) => x.trim()).filter(Boolean)
        : [];
      if (formOtherOn && otherNames.length === 0) {
        error(isDe ? 'Bitte Namen eingeben' : 'Please enter the name');
        setSaving(false);
        return;
      }
      const clientsPayload = [
        ...pickedList.map((c) => ({ client_id: c.client_id, client_number: c.client_number || null, client_name: c.name, is_prospect: false })),
        ...otherNames.map((n) => ({ client_id: null, client_number: null, client_name: n, is_prospect: true })),
      ];
      const first = clientsPayload[0] || null;

      const payload = {
        title: formTitle.trim(),
        start_utc: startUtc,
        end_utc: endUtc,
        type: formPrivate ? 'Private' : formType,
        people: formPeople.length > 0 ? formPeople : [signedInAs],
        location_or_link: formLocation.trim(),
        client_id: first ? first.client_id : null,
        client_number: first ? first.client_number : null,
        client_name: first ? first.client_name : null,
        is_prospect: first ? first.is_prospect : false,
        clients: clientsPayload,
        note: formNote.trim(),
        is_private: formPrivate || formType === 'Private',
        created_by: signedInAs,
      };

      const url = editingId
        ? `${API_BASE}/admin/calendar/${encodeURIComponent(editingId)}`
        : `${API_BASE}/admin/calendar`;
      const method = editingId ? 'PATCH' : 'POST';

      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        error(data.error || 'Failed to save appointment');
        return;
      }
      setModalOpen(false);
      success(editingId ? (isDe ? 'Termin aktualisiert' : 'Appointment updated') : (isDe ? 'Termin erstellt' : 'Appointment created'));
      loadCalendar();
    } catch (err: any) {
      error(err?.message || 'Failed to save appointment');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteEvent = async (id: string) => {
    try {
      const res = await fetch(`${API_BASE}/admin/calendar/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (res.ok) {
        setSelectedEvent(null);
        success(isDe ? 'Termin gelöscht' : 'Appointment deleted');
        loadCalendar();
      }
    } catch (err: any) {
      error(err?.message || 'Delete failed');
    }
  };

  const handleRespondRequest = async (id: string, action: 'confirm' | 'propose') => {
    try {
      const body: Record<string, any> = { action };
      if (action === 'propose') {
        const start = new Date(Date.now() + 2 * 86400000);
        start.setHours(11, 0, 0, 0);
        const end = new Date(start.getTime() + 45 * 60000);
        body.proposed = { start_utc: start.toISOString(), end_utc: end.toISOString() };
      }
      const res = await fetch(`${API_BASE}/admin/calendar/${encodeURIComponent(id)}/respond`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(body),
      });
      if (res.ok) {
        success(action === 'confirm' ? 'Appointment confirmed' : 'Alternative time proposed');
        loadCalendar();
      }
    } catch (err: any) {
      error(err?.message || 'Action failed');
    }
  };

  const todayKey = getDateKeyInZone(new Date(), viewerTz);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      {/* Top Controls Card */}
      <div style={{ background: '#ffffff', borderRadius: '1rem', border: '1px solid #e2e8f0', padding: '1rem 1.25rem', display: 'flex', flexDirection: 'column', gap: '0.8rem' }}>
        {/* Row 1: Team/My calendar + Signed in as + "+ Appointment" */}
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.75rem' }}>
            <div style={{ display: 'inline-flex', background: '#f1f5f9', padding: 3, borderRadius: 9, border: '1px solid #e2e8f0' }}>
              <button
                type="button"
                onClick={() => setCalendarMode('team')}
                style={{
                  padding: '0.42rem 0.9rem',
                  borderRadius: 7,
                  border: 'none',
                  background: calendarMode === 'team' ? '#ffffff' : 'transparent',
                  color: calendarMode === 'team' ? '#0f172a' : '#64748b',
                  fontWeight: 800,
                  fontSize: '0.8rem',
                  cursor: 'pointer',
                  boxShadow: calendarMode === 'team' ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
                }}
              >
                {isDe ? 'Teamkalender' : 'Team calendar'}
              </button>
              <button
                type="button"
                onClick={() => setCalendarMode('my')}
                style={{
                  padding: '0.42rem 0.9rem',
                  borderRadius: 7,
                  border: 'none',
                  background: calendarMode === 'my' ? '#ffffff' : 'transparent',
                  color: calendarMode === 'my' ? '#0f172a' : '#64748b',
                  fontWeight: 800,
                  fontSize: '0.8rem',
                  cursor: 'pointer',
                  boxShadow: calendarMode === 'my' ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
                }}
              >
                {isDe ? 'Mein Kalender' : 'My calendar'}
              </button>
            </div>

            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.78rem', color: '#64748b', fontWeight: 700 }}>
              <span>{isDe ? 'Angemeldet als' : 'Signed in as'}</span>
              <select
                value={signedInAs}
                onChange={(e) => setSignedInAs(e.target.value as PersonId)}
                style={{ padding: '0.38rem 0.7rem', borderRadius: 8, border: '1px solid #cbd5e1', background: '#f8fafc', fontSize: '0.8rem', fontWeight: 800, color: '#0f172a' }}
              >
                {people.length === 0 && <option value={signedInAs}>{signedInAs || '–'}</option>}
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label} ({p.tz === 'Asia/Dubai' ? 'Dubai' : 'Hanau'})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          <GoogleCalendarConnect isDe={isDe} onSynced={() => loadCalendar()} />
          <button
            type="button"
            onClick={() => openNewModal()}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.4rem',
              padding: '0.52rem 1rem',
              borderRadius: '0.6rem',
              border: 'none',
              background: '#10b981',
              color: '#ffffff',
              fontWeight: 800,
              fontSize: '0.82rem',
              cursor: 'pointer',
            }}
          >
            <Plus size={15} />
            <span>{isDe ? 'Termin' : 'Appointment'}</span>
          </button>
          </div>
        </div>

        {/* Row 2: < Today > + Week Range + Week/Month/List + People Filter Chips */}
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.6rem' }}>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <button type="button" onClick={() => shiftPeriod(-1)} style={{ padding: '0.38rem 0.55rem', borderRadius: 7, border: '1px solid #cbd5e1', background: '#ffffff', cursor: 'pointer' }}>
                <ChevronLeft size={15} />
              </button>
              <button type="button" onClick={() => setAnchorDate(new Date())} style={{ padding: '0.38rem 0.75rem', borderRadius: 7, border: '1px solid #cbd5e1', background: '#ffffff', fontWeight: 800, fontSize: '0.78rem', cursor: 'pointer' }}>
                {isDe ? 'Heute' : 'Today'}
              </button>
              <button type="button" onClick={() => shiftPeriod(1)} style={{ padding: '0.38rem 0.55rem', borderRadius: 7, border: '1px solid #cbd5e1', background: '#ffffff', cursor: 'pointer' }}>
                <ChevronRight size={15} />
              </button>
            </div>

            <span style={{ fontWeight: 900, fontSize: '0.88rem', color: '#0f172a' }}>
              {viewType === 'month' ? monthLabel : weekRangeLabel}
            </span>

            <div style={{ display: 'inline-flex', background: '#f1f5f9', padding: 3, borderRadius: 9, border: '1px solid #e2e8f0' }}>
              {(['week', 'month', 'list'] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setViewType(v)}
                  style={{
                    padding: '0.3rem 0.75rem',
                    borderRadius: 7,
                    border: 'none',
                    background: viewType === v ? '#ffffff' : 'transparent',
                    color: viewType === v ? '#0f172a' : '#64748b',
                    fontWeight: 800,
                    fontSize: '0.76rem',
                    cursor: 'pointer',
                  }}
                >
                  {v === 'week' ? (isDe ? 'Woche' : 'Week') : v === 'month' ? (isDe ? 'Monat' : 'Month') : (isDe ? 'Liste' : 'List')}
                </button>
              ))}
            </div>
          </div>

          {/* People Filter Chips */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
            {ALL_PEOPLE.map((p) => {
              const active = peopleFilter.length === 0 || peopleFilter.includes(p.id);
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => togglePersonFilter(p.id)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '0.32rem 0.75rem',
                    borderRadius: 999,
                    border: active ? `1.5px solid ${p.color}` : '1px solid #cbd5e1',
                    background: active ? p.bg : '#f8fafc',
                    color: active ? '#0f172a' : '#94a3b8',
                    fontSize: '0.76rem',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  <span style={{ width: 8, height: 8, borderRadius: '50%', background: p.color }} />
                  <span>{p.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div style={{ fontSize: '0.73rem', color: '#64748b' }}>
          {isDe ? `Zeiten in Ihrer Ortszeit (${viewerTzLabel}).` : `Times in your local time (${viewerTzLabel}).`}
        </div>
      </div>

      {/* Appointment Requests from Client App */}
      {requests.length > 0 && (
        <div style={{ background: '#fffbeb', borderRadius: '1rem', border: '1px solid #fde68a', padding: '0.9rem 1.15rem' }}>
          <div style={{ fontWeight: 900, fontSize: '0.86rem', color: '#92400e', marginBottom: 8 }}>
            ⏳ {isDe ? 'Terminanfragen aus der Mandanten-App' : 'Appointment requests from the client app'} ({requests.length})
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {requests.map((req) => (
              <div key={req.id} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, background: '#ffffff', padding: '0.6rem 0.85rem', borderRadius: 10, border: '1px solid #fde68a' }}>
                <div>
                  <div style={{ fontWeight: 800, fontSize: '0.82rem', color: '#0f172a' }}>
                    {req.client_number ? `${req.client_number} · ` : ''}{req.title}
                  </div>
                  <div style={{ fontSize: '0.73rem', color: '#64748b' }}>
                    {formatDayDateInZone(req.start_utc, viewerTz)} · {formatTimeInZone(req.start_utc, viewerTz)}–{formatTimeInZone(req.end_utc, viewerTz)} · {req.type}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    onClick={() => handleRespondRequest(req.id, 'confirm')}
                    style={{ padding: '4px 10px', borderRadius: 7, border: 'none', background: '#10b981', color: '#ffffff', fontSize: '0.75rem', fontWeight: 800, cursor: 'pointer' }}
                  >
                    {isDe ? 'Bestätigen' : 'Confirm'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRespondRequest(req.id, 'propose')}
                    style={{ padding: '4px 10px', borderRadius: 7, border: '1px solid #cbd5e1', background: '#f8fafc', color: '#334155', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer' }}
                  >
                    {isDe ? 'Andere Zeit vorschlagen' : 'Propose other time'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Selected Event Detail Card (matches Screenshots 1 & 2) */}
      {selectedEvent && (
        <div
          style={{
            background: '#ffffff',
            borderRadius: '1rem',
            border: '1px solid #cbd5e1',
            borderLeft: `5px solid ${selectedEvent.color_hex}`,
            padding: '1.1rem 1.25rem',
            boxShadow: '0 4px 14px rgba(15, 23, 42, 0.05)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.8rem' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 900, color: '#0f172a' }}>
                {selectedEvent.title}
              </h3>
              <div style={{ fontSize: '0.78rem', color: '#64748b', marginTop: 3 }}>
                {formatDayDateInZone(selectedEvent.start_utc, viewerTz)} · {formatTimeInZone(selectedEvent.start_utc, viewerTz)}–{formatTimeInZone(selectedEvent.end_utc, viewerTz)}
                {selectedEvent.people.some((p) => tzOf(p) === 'Asia/Dubai') && viewerTz !== 'Asia/Dubai' && (
                  <span style={{ marginLeft: 8, color: '#b45309', fontWeight: 700 }}>
                    · Local time Dubai: {formatTimeInZone(selectedEvent.start_utc, 'Asia/Dubai')}–{formatTimeInZone(selectedEvent.end_utc, 'Asia/Dubai')}
                  </span>
                )}
              </div>
            </div>

            <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
              {selectedEvent.client_id && onOpenClient && (
                <button
                  type="button"
                  onClick={() => onOpenClient(selectedEvent.client_id!)}
                  style={{ padding: '0.38rem 0.75rem', borderRadius: 7, border: '1px solid #cbd5e1', background: '#f8fafc', fontWeight: 800, fontSize: '0.76rem', cursor: 'pointer' }}
                >
                  {isDe ? 'Mandant' : 'Client'}
                </button>
              )}
              {selectedEvent.client_id && onOpenCrm && (
                <button
                  type="button"
                  onClick={() => onOpenCrm(selectedEvent.client_id!)}
                  style={{ padding: '0.38rem 0.75rem', borderRadius: 7, border: '1px solid #bfdbfe', background: '#eff6ff', color: '#1d4ed8', fontWeight: 800, fontSize: '0.76rem', cursor: 'pointer' }}
                >
                  CRM
                </button>
              )}
              {selectedEvent.id.startsWith('gcal_') && !selectedEvent.masked_busy && (
                <span style={{ fontSize: '0.74rem', color: '#64748b', fontWeight: 700 }}>
                  {isDe ? 'Aus Google Kalender – dort ändern' : 'From Google Calendar – change it there'}
                </span>
              )}
              {!selectedEvent.masked_busy && !selectedEvent.id.startsWith('gcal_') && (
                <>
                  <button
                    type="button"
                    onClick={() => openEditModal(selectedEvent)}
                    style={{ padding: '0.38rem 0.75rem', borderRadius: 7, border: '1px solid #cbd5e1', background: '#ffffff', fontWeight: 800, fontSize: '0.76rem', cursor: 'pointer' }}
                  >
                    {isDe ? 'Bearbeiten' : 'Edit'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteEvent(selectedEvent.id)}
                    style={{ padding: '0.38rem 0.75rem', borderRadius: 7, border: '1px solid #fecaca', background: '#fef2f2', color: '#dc2626', fontWeight: 800, fontSize: '0.76rem', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                  >
                    <Trash2 size={13} /> {isDe ? 'Löschen' : 'Delete'}
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setSelectedEvent(null)}
                style={{ padding: '0.38rem 0.55rem', borderRadius: 7, border: '1px solid #cbd5e1', background: '#ffffff', cursor: 'pointer' }}
              >
                <X size={14} />
              </button>
            </div>
          </div>

          {!selectedEvent.masked_busy && (
            <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: '0.45rem 1rem', fontSize: '0.8rem', borderTop: '1px solid #f1f5f9', paddingTop: '0.7rem' }}>
              <div style={{ color: '#64748b', fontWeight: 700 }}>{isDe ? 'Personen' : 'People'}</div>
              <div style={{ color: '#0f172a', fontWeight: 800 }}>{selectedEvent.people.join(', ')}</div>

              <div style={{ color: '#64748b', fontWeight: 700 }}>{isDe ? 'Typ' : 'Type'}</div>
              <div style={{ color: '#0f172a', fontWeight: 800 }}>{selectedEvent.type}</div>

              <div style={{ color: '#64748b', fontWeight: 700 }}>{isDe ? 'Ort / Link' : 'Location / link'}</div>
              <div style={{ color: '#0f172a', fontWeight: 800 }}>{selectedEvent.location_or_link || '–'}</div>

              <div style={{ color: '#64748b', fontWeight: 700 }}>{isDe ? 'Mandant' : 'Client (optional)'}</div>
              <div style={{ color: '#0f172a', fontWeight: 800 }}>
                {selectedEvent.clients && selectedEvent.clients.length > 0
                  ? selectedEvent.clients
                      .map((r) => `${r.client_number ? `${r.client_number} ` : ''}${r.client_name}${r.is_prospect ? ' (other)' : ''}`)
                      .join(', ')
                  : selectedEvent.client_number && selectedEvent.client_name
                    ? `${selectedEvent.client_number} ${selectedEvent.client_name}`
                    : selectedEvent.client_name || '–'}
              </div>

              <div style={{ color: '#64748b', fontWeight: 700 }}>{isDe ? 'Notiz' : 'Note'}</div>
              <div style={{ color: '#334155', fontWeight: 600 }}>{selectedEvent.note || '–'}</div>
            </div>
          )}
        </div>
      )}

      {/* Calendar Views: Week | Month | List */}
      <div style={{ background: '#ffffff', borderRadius: '1rem', border: '1px solid #e2e8f0', overflow: 'hidden', boxShadow: '0 2px 10px rgba(15, 23, 42, 0.03)' }}>
        {loading && events.length === 0 ? (
          <div style={{ padding: '2.5rem', textAlign: 'center', color: '#64748b' }}>
            {isDe ? 'Lade Kalender...' : 'Loading calendar...'}
          </div>
        ) : viewType === 'week' ? (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 820, tableLayout: 'fixed' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid #e2e8f0', background: '#f8fafc' }}>
                  <th style={{ width: 64, padding: '0.65rem 0.5rem', fontSize: '0.72rem', color: '#94a3b8' }} />
                  {weekDays.map((d) => {
                    const key = toLocalDateKey(d);
                    const isToday = key === todayKey;
                    return (
                      <th
                        key={key}
                        style={{
                          padding: '0.65rem 0.4rem',
                          textAlign: 'center',
                          fontSize: '0.78rem',
                          fontWeight: 900,
                          color: isToday ? '#1d4ed8' : '#334155',
                          background: isToday ? '#eff6ff' : 'transparent',
                          borderLeft: '1px solid #e2e8f0',
                        }}
                      >
                        {d.toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: '2-digit' })}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {HOURS.map((hour) => (
                  <tr key={hour} style={{ borderBottom: '1px solid #f1f5f9', height: 56 }}>
                    <td style={{ padding: '0.35rem 0.5rem', fontSize: '0.72rem', color: '#94a3b8', fontWeight: 700, verticalAlign: 'top', textAlign: 'right' }}>
                      {String(hour).padStart(2, '0')}:00
                    </td>
                    {weekDays.map((d) => {
                      const dayKey = toLocalDateKey(d);
                      const cellEvents = events.filter((ev) => {
                        const evDay = getDateKeyInZone(new Date(ev.start_utc), viewerTz);
                        if (evDay !== dayKey) return false;
                        const hm = getHourMinuteInZone(ev.start_utc, viewerTz);
                        return hm.hour === hour;
                      });

                      return (
                        <td
                          key={dayKey}
                          onClick={() => openNewModal(dayKey, hour)}
                          style={{
                            borderLeft: '1px solid #f1f5f9',
                            padding: 3,
                            verticalAlign: 'top',
                            cursor: 'pointer',
                            background: dayKey === todayKey ? 'rgba(239, 246, 255, 0.35)' : 'transparent',
                          }}
                        >
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                            {cellEvents.map((ev) => (
                              <div
                                key={ev.id}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedEvent(ev);
                                }}
                                style={{
                                  padding: '4px 6px',
                                  borderRadius: 6,
                                  background: ev.color_hex,
                                  color: '#ffffff',
                                  fontSize: '0.71rem',
                                  fontWeight: 800,
                                  lineHeight: 1.25,
                                  border: ev.status === 'requested' ? '1.5px dashed #fef08a' : 'none',
                                  cursor: 'pointer',
                                  boxShadow: '0 1px 3px rgba(0,0,0,0.12)',
                                }}
                              >
                                <div>
                                  {ev.status === 'requested' ? '⏳ ' : ''}
                                  {formatTimeInZone(ev.start_utc, viewerTz)} {ev.title}
                                </div>
                              </div>
                            ))}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : viewType === 'month' ? (
          (() => {
            const year = anchorDate.getFullYear();
            const month = anchorDate.getMonth();
            const firstOfMonth = new Date(year, month, 1);
            const daysInMonth = new Date(year, month + 1, 0).getDate();
            const startOffset = (firstOfMonth.getDay() + 6) % 7; // Monday = 0
            const totalCells = Math.ceil((startOffset + daysInMonth) / 7) * 7;
            const weekdayHeaders = isDe
              ? ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']
              : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

            return (
              <div style={{ padding: '1rem' }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '0.5rem', marginBottom: '0.45rem' }}>
                  {weekdayHeaders.map((wd) => (
                    <div
                      key={wd}
                      style={{
                        textAlign: 'center',
                        fontSize: '0.72rem',
                        fontWeight: 800,
                        color: '#64748b',
                        textTransform: 'uppercase',
                        padding: '0.2rem 0',
                      }}
                    >
                      {wd}
                    </div>
                  ))}
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '0.5rem' }}>
                  {Array.from({ length: totalCells }, (_, i) => {
                    const dt = new Date(year, month, i - startOffset + 1);
                    const isCurrentMonth = dt.getMonth() === month;
                    const k = toLocalDateKey(dt);
                    const dayEvs = events.filter((ev) => getDateKeyInZone(new Date(ev.start_utc), viewerTz) === k);
                    return (
                      <div
                        key={k}
                        onClick={() => openNewModal(k, 10)}
                        style={{
                          minHeight: 88,
                          padding: '0.45rem',
                          borderRadius: 8,
                          border: k === todayKey ? '1.5px solid #2563eb' : '1px solid #e2e8f0',
                          background: k === todayKey ? '#eff6ff' : isCurrentMonth ? '#ffffff' : '#f1f5f9',
                          opacity: isCurrentMonth ? 1 : 0.55,
                          cursor: 'pointer',
                        }}
                      >
                        <div style={{ fontSize: '0.74rem', fontWeight: 900, color: k === todayKey ? '#1d4ed8' : '#334155', marginBottom: 4 }}>
                          {dt.getDate()}
                        </div>
                        {dayEvs.map((ev) => (
                          <div
                            key={ev.id}
                            title={`${formatTimeInZone(ev.start_utc, viewerTz)} ${ev.title}${ev.client_name ? ` — ${ev.client_name}` : ''}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedEvent(ev);
                            }}
                            style={{
                              marginBottom: 3,
                              padding: '2px 5px',
                              borderRadius: 5,
                              background: ev.color_hex,
                              color: '#ffffff',
                              fontSize: '0.67rem',
                              fontWeight: 800,
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {formatTimeInZone(ev.start_utc, viewerTz)} {ev.title}
                          </div>
                        ))}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()
        ) : (
          <div style={{ padding: '1rem', display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
            {(() => {
              const nowMs = Date.now();
              const upcomingCount = events.filter((ev) => new Date(ev.end_utc).getTime() >= nowMs).length;
              const pastCount = events.length - upcomingCount;
              return (
                <div style={{ display: 'inline-flex', alignSelf: 'flex-start', background: '#f1f5f9', padding: 3, borderRadius: 9, border: '1px solid #e2e8f0', marginBottom: 4 }}>
                  {(['upcoming', 'past'] as const).map((sc) => (
                    <button
                      key={sc}
                      type="button"
                      onClick={() => setListScope(sc)}
                      style={{ padding: '0.3rem 0.8rem', borderRadius: 7, border: 'none', background: listScope === sc ? '#ffffff' : 'transparent', color: listScope === sc ? '#0f172a' : '#64748b', fontWeight: 800, fontSize: '0.76rem', cursor: 'pointer' }}
                    >
                      {sc === 'upcoming' ? (isDe ? 'Bevorstehend' : 'Upcoming') : (isDe ? 'Vergangen' : 'Past')} ({sc === 'upcoming' ? upcomingCount : pastCount})
                    </button>
                  ))}
                </div>
              );
            })()}
            {(() => {
              const nowMs = Date.now();
              const list = events
                .filter((ev) => (listScope === 'upcoming' ? new Date(ev.end_utc).getTime() >= nowMs : new Date(ev.end_utc).getTime() < nowMs))
                .sort((a, b) => (listScope === 'upcoming' ? a.start_utc.localeCompare(b.start_utc) : b.start_utc.localeCompare(a.start_utc)));
              return list.length === 0 ? (
                <div style={{ padding: '1.5rem', textAlign: 'center', color: '#94a3b8', fontSize: '0.82rem' }}>
                  {listScope === 'upcoming'
                    ? (isDe ? 'Keine bevorstehenden Termine.' : 'No upcoming appointments.')
                    : (isDe ? 'Keine vergangenen Termine.' : 'No past appointments.')}
                </div>
              ) : null;
            })()}
            {events
              .filter((ev) => (listScope === 'upcoming' ? new Date(ev.end_utc).getTime() >= Date.now() : new Date(ev.end_utc).getTime() < Date.now()))
              .sort((a, b) => (listScope === 'upcoming' ? a.start_utc.localeCompare(b.start_utc) : b.start_utc.localeCompare(a.start_utc)))
              .map((ev) => (
              <div
                key={ev.id}
                onClick={() => setSelectedEvent(ev)}
                style={{
                  padding: '0.75rem 0.9rem',
                  borderRadius: 10,
                  border: '1px solid #e2e8f0',
                  borderLeft: `4px solid ${ev.color_hex}`,
                  background: '#f8fafc',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  cursor: 'pointer',
                }}
              >
                <div>
                  <div style={{ fontWeight: 800, fontSize: '0.86rem', color: '#0f172a' }}>{ev.title}</div>
                  <div style={{ fontSize: '0.74rem', color: '#64748b', marginTop: 2 }}>
                    <Clock size={12} style={{ display: 'inline', marginRight: 4 }} />
                    {formatDayDateInZone(ev.start_utc, viewerTz)} · {formatTimeInZone(ev.start_utc, viewerTz)}–{formatTimeInZone(ev.end_utc, viewerTz)} · {ev.people.join(', ')}
                    {(() => {
                      const refs = ev.clients && ev.clients.length > 0 ? ev.clients : ev.client_name ? [{ client_id: ev.client_id || null, client_number: ev.client_number, client_name: ev.client_name, is_prospect: ev.is_prospect }] : [];
                      return refs.length
                        ? ` · ${refs.map((r) => `${r.client_number ? `${r.client_number} ` : ''}${r.client_name}${r.is_prospect ? ' (other)' : ''}`).join(', ')}`
                        : '';
                    })()}
                  </div>
                </div>
                <span style={{ padding: '2px 8px', borderRadius: 6, background: '#e2e8f0', fontSize: '0.72rem', fontWeight: 700 }}>
                  {ev.type}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* "+ Appointment" Modal (matches Screenshot 3) */}
      {modalOpen && (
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
              <h3 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 900, color: '#0f172a' }}>
                {editingId ? (isDe ? 'Termin bearbeiten' : 'Edit appointment') : (isDe ? '+ Termin' : '+ Appointment')}
              </h3>
              <button type="button" onClick={() => setModalOpen(false)} style={{ border: 'none', background: '#f1f5f9', borderRadius: 7, padding: 6, cursor: 'pointer' }}>
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSaveEvent} style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: '#475569', marginBottom: 4 }}>
                  {isDe ? 'Titel *' : 'Title *'}
                </label>
                <input required value={formTitle} onChange={(e) => setFormTitle(e.target.value)} style={{ width: '100%', padding: '0.52rem 0.75rem', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: '0.84rem', boxSizing: 'border-box' }} />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: '#475569', marginBottom: 4 }}>
                  {isDe ? 'Mandant (optional)' : 'Client (optional)'}
                </label>
                {(() => {
                  const pickedList = clientOptions.filter((c) => formClientIds.includes(c.client_id));
                  const parts = [
                    ...pickedList.map((c) => `${c.client_number ? `${c.client_number} · ` : ''}${c.name}`),
                    ...(formOtherOn ? [formOtherName.trim() || (isDe ? 'Andere' : 'Other')] : []),
                  ];
                  const label = parts.length === 0
                    ? (isDe ? '— Kein Mandant —' : '— No client —')
                    : parts.length <= 2
                      ? parts.join(', ')
                      : `${parts.slice(0, 2).join(', ')} +${parts.length - 2}`;
                  const q = clientSearch.trim().toLowerCase();
                  const shown = clientOptions.filter(
                    (c) => !q || c.name.toLowerCase().includes(q) || c.client_number.toLowerCase().includes(q)
                  );
                  const toggle = (id: string) =>
                    setFormClientIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
                  const row = (key: string, text: string, onPick: () => void, checked: boolean) => (
                    <label
                      key={key}
                      style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '0.42rem 0.6rem', fontSize: '0.82rem', fontWeight: 700, color: '#0f172a', cursor: 'pointer', borderRadius: 6, background: checked ? '#eff6ff' : 'transparent' }}
                    >
                      <input type="checkbox" checked={checked} onChange={onPick} />
                      <span>{text}</span>
                    </label>
                  );
                  return (
                    <div style={{ position: 'relative' }}>
                      <button
                        type="button"
                        onClick={() => setClientPickerOpen((o) => !o)}
                        style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.52rem 0.75rem', borderRadius: 8, border: '1px solid #cbd5e1', background: '#ffffff', fontSize: '0.84rem', color: parts.length ? '#0f172a' : '#94a3b8', cursor: 'pointer', textAlign: 'left' }}
                      >
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</span>
                        <span style={{ color: '#64748b', marginLeft: 8 }}>▾</span>
                      </button>
                      {clientPickerOpen && (
                        <div style={{ position: 'absolute', zIndex: 10, top: '105%', left: 0, right: 0, background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 10, boxShadow: '0 10px 24px rgba(15,23,42,0.14)', padding: '0.45rem' }}>
                          <input
                            autoFocus
                            value={clientSearch}
                            onChange={(e) => setClientSearch(e.target.value)}
                            placeholder={isDe ? 'Mandant suchen (Name oder Nr.)' : 'Search client (name or no.)'}
                            style={{ width: '100%', padding: '0.42rem 0.6rem', borderRadius: 7, border: '1px solid #cbd5e1', fontSize: '0.8rem', boxSizing: 'border-box', marginBottom: 6 }}
                          />
                          <div style={{ maxHeight: 220, overflowY: 'auto' }}>
                            {shown.map((c) =>
                              row(
                                c.client_id,
                                `${c.client_number ? `${c.client_number} · ` : ''}${c.name}`,
                                () => toggle(c.client_id),
                                formClientIds.includes(c.client_id)
                              )
                            )}
                            {shown.length === 0 && (
                              <div style={{ padding: '0.4rem 0.6rem', fontSize: '0.78rem', color: '#94a3b8' }}>
                                {isDe ? 'Kein Mandant gefunden' : 'No client found'}
                              </div>
                            )}
                            {row('other', isDe ? 'Andere (Name eingeben)' : 'Other (enter name)', () => setFormOtherOn((o) => !o), formOtherOn)}
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid #f1f5f9', marginTop: 6, paddingTop: 6 }}>
                            <button
                              type="button"
                              onClick={() => { setFormClientIds([]); setFormOtherOn(false); setFormOtherName(''); }}
                              style={{ border: 'none', background: 'transparent', color: '#64748b', fontSize: '0.76rem', fontWeight: 700, cursor: 'pointer' }}
                            >
                              {isDe ? 'Auswahl löschen' : 'Clear'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setClientPickerOpen(false)}
                              style={{ border: 'none', background: '#0f172a', color: '#ffffff', borderRadius: 7, padding: '0.32rem 0.8rem', fontSize: '0.76rem', fontWeight: 800, cursor: 'pointer' }}
                            >
                              {isDe ? `Fertig (${parts.length})` : `Done (${parts.length})`}
                            </button>
                          </div>
                        </div>
                      )}
                      {formOtherOn && (
                        <input
                          value={formOtherName}
                          onChange={(e) => setFormOtherName(e.target.value)}
                          placeholder={isDe ? 'Name(n), mit Komma getrennt' : 'Name(s), separated by comma'}
                          style={{ width: '100%', marginTop: 6, padding: '0.52rem 0.75rem', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: '0.84rem', boxSizing: 'border-box' }}
                        />
                      )}
                    </div>
                  );
                })()}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.6rem' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: '#475569', marginBottom: 4 }}>
                    {isDe ? 'Datum *' : 'Date *'}
                  </label>
                  <input type="date" required value={formDate} onChange={(e) => setFormDate(e.target.value)} style={{ width: '100%', padding: '0.52rem 0.7rem', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: '0.84rem', boxSizing: 'border-box' }} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: '#475569', marginBottom: 4 }}>
                    {isDe ? 'Typ' : 'Type'}
                  </label>
                  <select value={formType} onChange={(e) => setFormType(e.target.value as EventType)} style={{ width: '100%', padding: '0.52rem 0.7rem', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: '0.84rem', boxSizing: 'border-box' }}>
                    <option value="At the office">At the office</option>
                    <option value="Video">Video</option>
                    <option value="Phone">Phone</option>
                    <option value="Internal">Internal</option>
                    <option value="Private">Private</option>
                  </select>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.6rem' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: '#475569', marginBottom: 4 }}>
                    {isDe ? `Von * (${viewerTzLabel})` : `From * (${viewerTzLabel})`}
                  </label>
                  <input type="time" required value={formFrom} onChange={(e) => setFormFrom(e.target.value)} style={{ width: '100%', padding: '0.52rem 0.7rem', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: '0.84rem', boxSizing: 'border-box' }} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: '#475569', marginBottom: 4 }}>
                    {isDe ? 'Bis *' : 'To *'}
                  </label>
                  <input type="time" required value={formTo} onChange={(e) => setFormTo(e.target.value)} style={{ width: '100%', padding: '0.52rem 0.7rem', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: '0.84rem', boxSizing: 'border-box' }} />
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: '#475569', marginBottom: 4 }}>
                  {isDe ? 'Personen' : 'People'}
                </label>
                <div style={{ display: 'flex', gap: '0.85rem', flexWrap: 'wrap' }}>
                  {ALL_PEOPLE.length === 0 && (
                    <span style={{ fontSize: '0.78rem', color: '#94a3b8' }}>
                      {isDe ? 'Keine Benutzer – bitte in der Benutzerverwaltung anlegen.' : 'No users – please add them in User Management.'}
                    </span>
                  )}
                  {ALL_PEOPLE.map((p) => (
                    <label key={p.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.82rem', fontWeight: 700, color: '#0f172a' }}>
                      <input
                        type="checkbox"
                        checked={formPeople.includes(p.id)}
                        onChange={() =>
                          setFormPeople((prev) =>
                            prev.includes(p.id) ? prev.filter((x) => x !== p.id) : [...prev, p.id]
                          )
                        }
                      />
                      <span>{p.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: '#475569', marginBottom: 4 }}>
                  {isDe ? 'Ort / Link' : 'Location / link'}
                </label>
                <input value={formLocation} onChange={(e) => setFormLocation(e.target.value)} placeholder="Büro Hanau / Google Meet" style={{ width: '100%', padding: '0.52rem 0.75rem', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: '0.84rem', boxSizing: 'border-box' }} />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: '#475569', marginBottom: 4 }}>
                  {isDe ? 'Notiz' : 'Note'}
                </label>
                <textarea rows={2} value={formNote} onChange={(e) => setFormNote(e.target.value)} style={{ width: '100%', padding: '0.52rem 0.75rem', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: '0.84rem', boxSizing: 'border-box' }} />
              </div>

              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.8rem', fontWeight: 700, color: '#334155' }}>
                <input type="checkbox" checked={formPrivate} onChange={(e) => setFormPrivate(e.target.checked)} />
                <span>{isDe ? 'Privat (andere sehen nur „Belegt“)' : 'Private (others see "busy" only)'}</span>
              </label>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '0.4rem' }}>
                <button type="button" onClick={() => setModalOpen(false)} style={{ padding: '0.5rem 1rem', borderRadius: 8, border: '1px solid #cbd5e1', background: '#ffffff', fontWeight: 700, cursor: 'pointer' }}>
                  {isDe ? 'Abbrechen' : 'Cancel'}
                </button>
                <button type="submit" disabled={saving} style={{ padding: '0.5rem 1.2rem', borderRadius: 8, border: 'none', background: '#10b981', color: '#ffffff', fontWeight: 800, cursor: 'pointer' }}>
                  {saving ? '...' : (isDe ? 'Speichern' : 'Save')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
