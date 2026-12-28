/**
 * Super admin: subscriptions bought on the public website.
 * Name, company, plan, start, expiry and status – plus extend / change plan / cancel.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { CalendarClock, CircleCheck, CreditCard, Loader2, RefreshCw, TriangleAlert, XCircle } from 'lucide-react';

type Sub = {
  id: string;
  admin_id: string;
  name: string;
  company: string;
  email: string;
  phone?: string;
  plan_id: string;
  plan_name: string;
  billing: 'monthly' | 'yearly';
  price: number;
  currency: string;
  started_at: string;
  expires_at: string;
  status: 'active' | 'cancelled';
  state: 'active' | 'expiring' | 'expired' | 'cancelled';
  days_left: number;
  payment: { method: string; reference: string; paid_at: string; test: boolean };
  admin_active: boolean;
  client_count: number;
  staff_count: number;
};
type PlanLite = { id: string; name: string };

const fmtDate = (iso: string, de: boolean) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString(de ? 'de-DE' : 'en-GB');
};
const fmtMoney = (n: number, cur: string, de: boolean) => new Intl.NumberFormat(de ? 'de-DE' : 'en-GB', { style: 'currency', currency: cur || 'EUR' }).format(n || 0);

const STATE: Record<Sub['state'], { en: string; de: string; bg: string; fg: string; icon: React.ReactNode }> = {
  active: { en: 'Active', de: 'Aktiv', bg: '#ecfdf5', fg: '#047857', icon: <CircleCheck size={13} /> },
  expiring: { en: 'Expiring soon', de: 'Läuft bald ab', bg: '#fffbeb', fg: '#b45309', icon: <CalendarClock size={13} /> },
  expired: { en: 'Expired', de: 'Abgelaufen', bg: '#fef2f2', fg: '#b91c1c', icon: <TriangleAlert size={13} /> },
  cancelled: { en: 'Cancelled', de: 'Gekündigt', bg: '#f1f5f9', fg: '#475569', icon: <XCircle size={13} /> },
};

export function SuperAdminSubscriptions({ isDe, apiBase, headers }: { isDe: boolean; apiBase: string; headers: Record<string, string> }) {
  const [subs, setSubs] = useState<Sub[]>([]);
  const [plans, setPlans] = useState<PlanLite[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | Sub['state']>('all');
  const [search, setSearch] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`${apiBase}/superadmin/subscriptions`, { headers });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Could not load subscriptions');
      setSubs(data.subscriptions || []);
      setPlans((data.plans || []).map((p: any) => ({ id: p.id, name: p.name })));
    } catch (e: any) {
      setError(e.message || 'Could not load subscriptions');
    }
    setLoading(false);
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiBase, headers]);

  const act = async (s: Sub, body: any) => {
    setBusyId(s.id);
    setError('');
    try {
      const res = await fetch(`${apiBase}/superadmin/subscriptions/${encodeURIComponent(s.id)}`, { method: 'PATCH', headers, body: JSON.stringify(body) });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Action failed');
      await load();
    } catch (e: any) {
      setError(e.message || 'Action failed');
    }
    setBusyId(null);
  };

  const counts = useMemo(() => {
    const c = { all: subs.length, active: 0, expiring: 0, expired: 0, cancelled: 0 } as Record<string, number>;
    subs.forEach((s) => (c[s.state] = (c[s.state] || 0) + 1));
    return c;
  }, [subs]);

  const monthlyRevenue = useMemo(
    () => subs.filter((s) => s.state === 'active' || s.state === 'expiring').reduce((t, s) => t + (s.billing === 'yearly' ? s.price / 12 : s.price), 0),
    [subs]
  );

  const shown = subs.filter((s) => {
    if (filter !== 'all' && s.state !== filter) return false;
    const q = search.trim().toLowerCase();
    return !q || `${s.name} ${s.company} ${s.email} ${s.plan_name}`.toLowerCase().includes(q);
  });

  const th: React.CSSProperties = { textAlign: 'left', fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: '#64748b', padding: '0.55rem 0.6rem', borderBottom: '1px solid #e2e8f0', whiteSpace: 'nowrap' };
  const td: React.CSSProperties = { padding: '0.65rem 0.6rem', borderBottom: '1px solid #f1f5f9', fontSize: '0.86rem', color: '#0f172a', verticalAlign: 'top' };
  const small: React.CSSProperties = { border: '1px solid #e2e8f0', background: '#fff', borderRadius: 8, padding: '4px 8px', fontSize: '0.76rem', fontWeight: 800, cursor: 'pointer' };

  const stat = (label: string, value: string, color = '#0f172a') => (
    <div style={{ border: '1px solid #e2e8f0', borderRadius: 14, padding: '12px 14px', background: '#fff', minWidth: 0 }}>
      <div style={{ fontSize: '0.7rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#64748b' }}>{label}</div>
      <div style={{ fontSize: '1.35rem', fontWeight: 900, color }}>{value}</div>
    </div>
  );

  return (
    <section style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '1rem', padding: '1rem', display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
        {stat(isDe ? 'Abos gesamt' : 'Subscriptions', String(counts.all))}
        {stat(isDe ? 'Aktiv' : 'Active', String((counts.active || 0) + (counts.expiring || 0)), '#047857')}
        {stat(isDe ? 'Läuft bald ab' : 'Expiring ≤ 14 days', String(counts.expiring || 0), '#b45309')}
        {stat(isDe ? 'Abgelaufen' : 'Expired', String(counts.expired || 0), '#b91c1c')}
        {stat(isDe ? 'Umsatz / Monat' : 'Revenue / month', fmtMoney(monthlyRevenue, subs[0]?.currency || 'EUR', isDe))}
      </div>

      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <CreditCard size={18} />
        <div style={{ fontWeight: 900, fontSize: '1.05rem', flex: 1 }}>{isDe ? 'Abonnements (Website)' : 'Subscriptions (website)'}</div>
        <select value={filter} onChange={(e) => setFilter(e.target.value as any)} style={{ border: '1px solid #e2e8f0', borderRadius: 10, padding: '7px 10px', fontWeight: 700 }}>
          <option value="all">{isDe ? 'Alle' : 'All'} ({counts.all})</option>
          {(['active', 'expiring', 'expired', 'cancelled'] as const).map((k) => (
            <option key={k} value={k}>
              {isDe ? STATE[k].de : STATE[k].en} ({counts[k] || 0})
            </option>
          ))}
        </select>
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={isDe ? 'Name, Kanzlei, E-Mail' : 'Name, company, email'} style={{ border: '1px solid #e2e8f0', borderRadius: 10, padding: '7px 10px', width: 220 }} />
        <button type="button" onClick={load} title={isDe ? 'Neu laden' : 'Reload'} style={{ border: '1px solid #e2e8f0', background: '#fff', borderRadius: 10, padding: 7, cursor: 'pointer' }}>
          <RefreshCw size={16} />
        </button>
      </div>

      {error && <div style={{ background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', borderRadius: 10, padding: '8px 12px', fontWeight: 700, fontSize: '0.85rem' }}>{error}</div>}

      {loading ? (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', color: '#64748b', padding: '1rem' }}>
          <Loader2 size={16} className="animate-spin" /> {isDe ? 'Wird geladen …' : 'Loading …'}
        </div>
      ) : shown.length === 0 ? (
        <div style={{ color: '#64748b', padding: '1rem', textAlign: 'center' }}>
          {subs.length === 0 ? (isDe ? 'Noch keine Käufe über die Website.' : 'No purchases on the website yet.') : isDe ? 'Kein Treffer.' : 'No match.'}
        </div>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 980 }}>
            <thead>
              <tr>
                <th style={th}>{isDe ? 'Kunde' : 'Customer'}</th>
                <th style={th}>{isDe ? 'Tarif' : 'Plan'}</th>
                <th style={th}>{isDe ? 'Preis' : 'Price'}</th>
                <th style={th}>Start</th>
                <th style={th}>{isDe ? 'Ablauf' : 'Expires'}</th>
                <th style={th}>Status</th>
                <th style={th}>{isDe ? 'Nutzung' : 'Usage'}</th>
                <th style={th}>{isDe ? 'Aktion' : 'Action'}</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((s) => {
                const st = STATE[s.state];
                const busy = busyId === s.id;
                return (
                  <tr key={s.id}>
                    <td style={td}>
                      <div style={{ fontWeight: 800 }}>{s.name}</div>
                      <div style={{ color: '#475569' }}>{s.company}</div>
                      <div style={{ color: '#64748b', fontSize: '0.78rem' }}>{s.email}{s.phone ? ` · ${s.phone}` : ''}</div>
                      {!s.admin_active && <div style={{ color: '#b91c1c', fontSize: '0.74rem', fontWeight: 800 }}>{isDe ? 'Admin-Konto inaktiv' : 'Admin account inactive'}</div>}
                    </td>
                    <td style={td}>
                      <select
                        value={s.plan_id}
                        disabled={busy}
                        onChange={(e) => act(s, { action: 'change_plan', plan_id: e.target.value, billing: s.billing })}
                        style={{ border: '1px solid #e2e8f0', borderRadius: 8, padding: '4px 6px', fontWeight: 800 }}
                      >
                        {plans.some((p) => p.id === s.plan_id) ? null : <option value={s.plan_id}>{s.plan_name}</option>}
                        {plans.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                      <div style={{ color: '#64748b', fontSize: '0.78rem', marginTop: 4 }}>{s.billing === 'yearly' ? (isDe ? 'jährlich' : 'yearly') : isDe ? 'monatlich' : 'monthly'}</div>
                    </td>
                    <td style={td}>
                      <div style={{ fontWeight: 800 }}>{fmtMoney(s.price, s.currency, isDe)}</div>
                      <div style={{ color: '#64748b', fontSize: '0.74rem' }}>
                        {s.payment?.test ? (isDe ? 'Testzahlung' : 'test payment') : s.payment?.method} · {s.payment?.reference}
                      </div>
                    </td>
                    <td style={td}>{fmtDate(s.started_at, isDe)}</td>
                    <td style={td}>
                      <div style={{ fontWeight: 800, color: s.state === 'expired' ? '#b91c1c' : s.state === 'expiring' ? '#b45309' : '#0f172a' }}>{fmtDate(s.expires_at, isDe)}</div>
                      <div style={{ color: '#64748b', fontSize: '0.76rem' }}>
                        {s.state === 'cancelled' ? '' : s.days_left >= 0 ? (isDe ? `noch ${s.days_left} Tage` : `${s.days_left} days left`) : isDe ? `seit ${-s.days_left} Tagen` : `${-s.days_left} days ago`}
                      </div>
                    </td>
                    <td style={td}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '3px 9px', borderRadius: 999, background: st.bg, color: st.fg, fontWeight: 800, fontSize: '0.76rem', whiteSpace: 'nowrap' }}>
                        {st.icon} {isDe ? st.de : st.en}
                      </span>
                    </td>
                    <td style={{ ...td, color: '#475569', whiteSpace: 'nowrap' }}>
                      {s.client_count} {isDe ? 'Mandanten' : 'clients'}
                      <br />
                      {s.staff_count} {isDe ? 'Mitarbeiter' : 'staff'}
                    </td>
                    <td style={td}>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <button type="button" disabled={busy} style={small} onClick={() => act(s, { action: 'extend', months: 1 })}>
                          +1 {isDe ? 'Monat' : 'month'}
                        </button>
                        <button type="button" disabled={busy} style={small} onClick={() => act(s, { action: 'extend', months: 12 })}>
                          +12
                        </button>
                        {s.status === 'cancelled' ? (
                          <button type="button" disabled={busy} style={{ ...small, color: '#047857' }} onClick={() => act(s, { action: 'reactivate' })}>
                            {isDe ? 'Reaktivieren' : 'Reactivate'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busy}
                            style={{ ...small, color: '#b91c1c' }}
                            onClick={() => {
                              if (window.confirm(isDe ? `Abo von ${s.company} kündigen?` : `Cancel the subscription of ${s.company}?`)) act(s, { action: 'cancel' });
                            }}
                          >
                            {isDe ? 'Kündigen' : 'Cancel'}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
