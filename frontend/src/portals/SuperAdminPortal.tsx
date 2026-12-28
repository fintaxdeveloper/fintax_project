import React, { useEffect, useMemo, useState } from 'react';
import { ShieldCheck, UserPlus, Users, Loader2, RefreshCw, CreditCard } from 'lucide-react';
import { SuperAdminSubscriptions } from '../components/SuperAdminSubscriptions';
import { useAuth } from '../context/AuthContext';

const API_BASE =
  typeof window !== 'undefined' &&
  window.location.hostname !== 'localhost' &&
  window.location.hostname !== '127.0.0.1'
    ? '/api'
    : 'http://localhost:5000/api';

interface AdminRow {
  id: string;
  email: string;
  name: string;
  is_active: boolean;
  created_at?: string;
  staff_count: number;
  client_count: number;
}

interface Props {
  lang: 'de' | 'en' | string;
}

/** Super admin: list of admins (each with own staff and clients) and "create admin". No client data. */
export const SuperAdminPortal: React.FC<Props> = ({ lang }) => {
  const isDe = lang === 'de';
  const { token } = useAuth();
  const [admins, setAdmins] = useState<AdminRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<'subs' | 'admins'>('subs');

  const headers = useMemo(
    () => ({ 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }),
    [token]
  );

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`${API_BASE}/superadmin/admins`, { headers });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Could not load admins');
      setAdmins(data.admins || []);
    } catch (e: any) {
      setError(e.message || 'Could not load admins');
    }
    setLoading(false);
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const createAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    if (!name.trim() || !email.trim()) {
      setError(isDe ? 'Name und E-Mail sind Pflicht.' : 'Name and email are required.');
      return;
    }
    if (password.length < 8) {
      setError(isDe ? 'Passwort: mindestens 8 Zeichen.' : 'Password: at least 8 characters.');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`${API_BASE}/superadmin/admins`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ name: name.trim(), email: email.trim(), password }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Could not create admin');
      setInfo(isDe ? `Admin ${data.admin.email} angelegt.` : `Admin ${data.admin.email} created.`);
      setName('');
      setEmail('');
      setPassword('');
      await load();
    } catch (err: any) {
      setError(err.message || 'Could not create admin');
    }
    setSaving(false);
  };

  const q = search.trim().toLowerCase();
  const shown = admins.filter((a) => !q || a.name.toLowerCase().includes(q) || a.email.toLowerCase().includes(q));
  const fmt = (iso?: string) => {
    if (!iso) return '–';
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '–' : d.toLocaleDateString(isDe ? 'de-DE' : 'en-GB');
  };

  const input: React.CSSProperties = {
    width: '100%',
    padding: '0.6rem 0.75rem',
    border: '1px solid #cbd5e1',
    borderRadius: '0.6rem',
    fontSize: '0.9rem',
    boxSizing: 'border-box',
  };
  const th: React.CSSProperties = { textAlign: 'left', padding: '0.65rem 0.9rem', fontSize: '0.75rem', color: '#64748b', fontWeight: 800, borderBottom: '1px solid #e2e8f0' };
  const td: React.CSSProperties = { padding: '0.75rem 0.9rem', fontSize: '0.88rem', color: '#0f172a', borderBottom: '1px solid #f1f5f9' };

  return (
    <main className="fintax-portal-container" style={{ maxWidth: 1200, margin: '0 auto', width: '100%', padding: '24px 20px', flex: 1 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '1.25rem' }}>
        <ShieldCheck size={26} color="#1d4ed8" />
        <div>
          <h1 style={{ margin: 0, fontSize: '1.5rem', fontWeight: 900, color: '#0f172a' }}>Super Admin</h1>
          <div style={{ fontSize: '0.85rem', color: '#64748b' }}>
            {isDe
              ? 'Alle Admins – jeder Admin hat eigene Mitarbeiter und Mandanten.'
              : 'All admins – every admin has its own staff and clients.'}
          </div>
        </div>
      </div>

      <div style={{ display: 'inline-flex', gap: 4, background: '#f1f5f9', border: '1px solid #e2e8f0', borderRadius: 14, padding: 5, marginBottom: '1rem' }}>
        {([
          ['subs', isDe ? 'Abonnements' : 'Subscriptions', <CreditCard size={16} key="s" />],
          ['admins', 'Admins', <Users size={16} key="a" />],
        ] as const).map(([k, label, icon]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              padding: '8px 16px',
              borderRadius: 10,
              border: `1px solid ${tab === k ? '#e2e8f0' : 'transparent'}`,
              background: tab === k ? '#ffffff' : 'transparent',
              boxShadow: tab === k ? '0 1px 3px rgba(15,23,42,0.08)' : 'none',
              color: tab === k ? '#0f172a' : '#64748b',
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            {icon}
            {label}
          </button>
        ))}
      </div>

      {tab === 'subs' && <SuperAdminSubscriptions isDe={isDe} apiBase={API_BASE} headers={headers as Record<string, string>} />}

      {tab === 'admins' && (
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 340px', gap: '1.25rem', alignItems: 'start' }} className="fintax-superadmin-grid">
        <section style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '1rem', padding: '1rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '0.75rem', flexWrap: 'wrap' }}>
            <Users size={18} color="#0f172a" />
            <div style={{ fontWeight: 900, fontSize: '1.05rem', color: '#0f172a', flex: 1 }}>
              {isDe ? 'Admins' : 'Admins'} ({admins.length})
            </div>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={isDe ? 'Name oder E-Mail suchen' : 'Search name or email'}
              style={{ ...input, width: 220 }}
            />
            <button
              type="button"
              onClick={load}
              title={isDe ? 'Neu laden' : 'Reload'}
              style={{ border: '1px solid #e2e8f0', background: '#ffffff', borderRadius: '0.6rem', padding: '0.5rem', cursor: 'pointer' }}
            >
              <RefreshCw size={16} />
            </button>
          </div>
          {loading ? (
            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', color: '#64748b', padding: '1rem' }}>
              <Loader2 size={16} className="animate-spin" /> {isDe ? 'Wird geladen …' : 'Loading …'}
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <th style={th}>Name</th>
                    <th style={th}>E-Mail</th>
                    <th style={{ ...th, textAlign: 'right' }}>{isDe ? 'Mitarbeiter' : 'Staff'}</th>
                    <th style={{ ...th, textAlign: 'right' }}>{isDe ? 'Mandanten' : 'Clients'}</th>
                    <th style={th}>Status</th>
                    <th style={th}>{isDe ? 'Angelegt' : 'Created'}</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((a) => (
                    <tr key={a.id}>
                      <td style={{ ...td, fontWeight: 800 }}>{a.name}</td>
                      <td style={td}>{a.email}</td>
                      <td style={{ ...td, textAlign: 'right' }}>{a.staff_count}</td>
                      <td style={{ ...td, textAlign: 'right' }}>{a.client_count}</td>
                      <td style={td}>
                        <span
                          style={{
                            fontSize: '0.75rem',
                            fontWeight: 800,
                            padding: '0.15rem 0.55rem',
                            borderRadius: 999,
                            background: a.is_active ? '#dcfce7' : '#f1f5f9',
                            color: a.is_active ? '#166534' : '#64748b',
                          }}
                        >
                          {a.is_active ? (isDe ? 'Aktiv' : 'Active') : isDe ? 'Inaktiv' : 'Inactive'}
                        </span>
                      </td>
                      <td style={{ ...td, color: '#64748b' }}>{fmt(a.created_at)}</td>
                    </tr>
                  ))}
                  {shown.length === 0 && (
                    <tr>
                      <td style={{ ...td, color: '#64748b' }} colSpan={6}>
                        {isDe ? 'Keine Admins gefunden.' : 'No admins found.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '1rem', padding: '1rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.75rem' }}>
            <UserPlus size={18} color="#0f172a" />
            <div style={{ fontWeight: 900, fontSize: '1.05rem', color: '#0f172a' }}>{isDe ? 'Neuer Admin' : 'New admin'}</div>
          </div>
          <form onSubmit={createAdmin} style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
            <label style={{ fontSize: '0.78rem', fontWeight: 700, color: '#475569' }}>
              Name
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder={isDe ? 'z. B. Kanzlei Müller' : 'e.g. Mueller Tax Office'} style={{ ...input, marginTop: 4 }} />
            </label>
            <label style={{ fontSize: '0.78rem', fontWeight: 700, color: '#475569' }}>
              E-Mail ({isDe ? 'Login' : 'login'})
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="admin@example.com" style={{ ...input, marginTop: 4 }} autoComplete="off" />
            </label>
            <label style={{ fontSize: '0.78rem', fontWeight: 700, color: '#475569' }}>
              {isDe ? 'Passwort (min. 8 Zeichen)' : 'Password (min. 8 characters)'}
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} style={{ ...input, marginTop: 4 }} autoComplete="new-password" />
            </label>
            {error && <div style={{ fontSize: '0.8rem', color: '#b91c1c', fontWeight: 700 }}>{error}</div>}
            {info && <div style={{ fontSize: '0.8rem', color: '#166534', fontWeight: 700 }}>{info}</div>}
            <button
              type="submit"
              disabled={saving}
              style={{ padding: '0.7rem', borderRadius: '0.6rem', border: 'none', background: '#0f172a', color: '#ffffff', fontWeight: 900, cursor: saving ? 'wait' : 'pointer' }}
            >
              {saving ? '…' : isDe ? 'Admin anlegen' : 'Create admin'}
            </button>
            <div style={{ fontSize: '0.75rem', color: '#64748b', lineHeight: 1.4 }}>
              {isDe
                ? 'Der neue Admin startet leer und legt eigene Mitarbeiter und Mandanten an. Er sieht keine Daten anderer Admins.'
                : 'The new admin starts empty and creates its own staff and clients. It never sees data of other admins.'}
            </div>
          </form>
        </section>
      </div>
      )}
      <style>{`@media (max-width: 900px) { .fintax-superadmin-grid { grid-template-columns: 1fr !important; } }`}</style>
    </main>
  );
};

export default SuperAdminPortal;
