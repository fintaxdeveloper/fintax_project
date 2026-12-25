import React, { useEffect, useState } from 'react';
import { CalendarCheck2, Link2Off, RefreshCw } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSnackbar } from '../context/SnackbarContext';

const API_BASE =
  typeof window !== 'undefined' &&
  window.location.hostname !== 'localhost' &&
  window.location.hostname !== '127.0.0.1'
    ? '/api'
    : 'http://localhost:5000/api';

interface GcalStatus {
  configured: boolean;
  missing: string[];
  connected: boolean;
  google_email?: string;
  last_sync_at?: string;
  last_error?: string | null;
}

/** "Connect Google Calendar" for the signed-in staff member (two-way sync with their own Google Calendar). */
export const GoogleCalendarConnect: React.FC<{ isDe: boolean; onSynced?: () => void }> = ({ isDe, onSynced }) => {
  const { token } = useAuth();
  const { success, error, info } = useSnackbar();
  const [status, setStatus] = useState<GcalStatus | null>(null);
  const [busy, setBusy] = useState(false);

  const headers = (): Record<string, string> => (token ? { Authorization: `Bearer ${token}` } : {});

  const load = async () => {
    try {
      const res = await fetch(`${API_BASE}/gcal/status`, { headers: headers() });
      const data = await res.json();
      if (res.ok && data.ok) setStatus(data);
    } catch {
      // button just stays hidden
    }
  };

  useEffect(() => {
    load();
    // the Google sign-in window reports back here
    const onMsg = (e: MessageEvent) => {
      if (!e.data || e.data.type !== 'fintax-gcal') return;
      if (e.data.ok) {
        success(isDe ? `Google Kalender verbunden${e.data.email ? ` (${e.data.email})` : ''}` : `Google Calendar connected${e.data.email ? ` (${e.data.email})` : ''}`);
        setTimeout(() => onSynced && onSynced(), 4000);
      } else {
        error(e.data.error || (isDe ? 'Google Kalender nicht verbunden.' : 'Google Calendar not connected.'));
      }
      load();
    };
    window.addEventListener('message', onMsg);
    // if the browser cut the link to the sign-in window: re-check when the user comes back to this tab
    const onFocus = () => load();
    window.addEventListener('focus', onFocus);
    return () => {
      window.removeEventListener('message', onMsg);
      window.removeEventListener('focus', onFocus);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const connect = async () => {
    if (!status?.configured) {
      info(
        isDe
          ? `Google Kalender ist auf dem Server noch nicht eingerichtet (${(status?.missing || []).join(', ')}).`
          : `Google Calendar is not set up on the server yet (${(status?.missing || []).join(', ')}).`
      );
      return;
    }
    // open the window first (pop-up blockers allow it only directly on the click)
    const win = window.open('', 'fintax-gcal', 'width=520,height=680');
    setBusy(true);
    try {
      const res = await fetch(`${API_BASE}/gcal/connect-url`, { headers: headers() });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        win?.close();
        error(data.error || 'Failed');
        return;
      }
      if (win) win.location.href = data.url;
      else window.location.href = data.url;
    } catch (e: any) {
      win?.close();
      error(e?.message || 'Failed');
    } finally {
      setBusy(false);
    }
  };

  const syncNow = async () => {
    setBusy(true);
    try {
      const res = await fetch(`${API_BASE}/gcal/sync`, { method: 'POST', headers: headers() });
      const data = await res.json();
      if (res.ok && data.ok) {
        success(
          isDe
            ? `Synchronisiert: ${data.pushed || 0} an Google, ${(data.imported || 0) + (data.updated || 0)} von Google`
            : `Synced: ${data.pushed || 0} to Google, ${(data.imported || 0) + (data.updated || 0)} from Google`
        );
        onSynced && onSynced();
      } else {
        error(data.error || 'Sync failed');
      }
    } catch (e: any) {
      error(e?.message || 'Sync failed');
    } finally {
      setBusy(false);
      load();
    }
  };

  const disconnect = async () => {
    if (!window.confirm(isDe ? 'Google Kalender trennen? Termine bleiben in beiden Kalendern erhalten.' : 'Disconnect Google Calendar? Appointments stay in both calendars.')) return;
    setBusy(true);
    try {
      const res = await fetch(`${API_BASE}/gcal/disconnect`, { method: 'POST', headers: headers() });
      const data = await res.json();
      if (res.ok && data.ok) {
        success(isDe ? 'Google Kalender getrennt' : 'Google Calendar disconnected');
        onSynced && onSynced();
      } else error(data.error || 'Failed');
    } catch (e: any) {
      error(e?.message || 'Failed');
    } finally {
      setBusy(false);
      load();
    }
  };

  if (!status) return null;

  const btn: React.CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.35rem',
    padding: '0.5rem 0.85rem',
    borderRadius: '0.6rem',
    border: '1px solid #cbd5e1',
    background: '#ffffff',
    color: '#0f172a',
    fontWeight: 800,
    fontSize: '0.8rem',
    cursor: busy ? 'wait' : 'pointer',
    opacity: busy ? 0.7 : 1,
  };

  if (!status.connected) {
    return (
      <button type="button" onClick={connect} disabled={busy} style={btn} title={status.configured ? '' : (status.missing || []).join(', ')}>
        <CalendarCheck2 size={15} color="#2563eb" />
        <span>{isDe ? 'Google Kalender verbinden' : 'Connect Google Calendar'}</span>
      </button>
    );
  }

  const last = status.last_sync_at ? new Date(status.last_sync_at) : null;
  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
      <span
        title={status.last_error || (last ? `${isDe ? 'Letzter Abgleich' : 'Last sync'}: ${last.toLocaleString()}` : '')}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 5,
          padding: '0.42rem 0.7rem',
          borderRadius: 999,
          fontSize: '0.75rem',
          fontWeight: 800,
          background: status.last_error ? '#fef2f2' : '#ecfdf5',
          color: status.last_error ? '#b91c1c' : '#047857',
          border: `1px solid ${status.last_error ? '#fecaca' : '#a7f3d0'}`,
        }}
      >
        <CalendarCheck2 size={14} />
        {status.last_error ? (isDe ? 'Google: Fehler' : 'Google: error') : `Google · ${status.google_email || (isDe ? 'verbunden' : 'connected')}`}
      </span>
      <button type="button" onClick={syncNow} disabled={busy} style={btn} title={isDe ? 'Jetzt abgleichen' : 'Sync now'}>
        <RefreshCw size={14} />
      </button>
      <button type="button" onClick={disconnect} disabled={busy} style={btn} title={isDe ? 'Trennen' : 'Disconnect'}>
        <Link2Off size={14} />
      </button>
    </div>
  );
};

export default GoogleCalendarConnect;
