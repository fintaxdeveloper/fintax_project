/**
 * Admin → User Management: choose which clients a staff member works on.
 * The staff member then sees only these clients in the portal (the server enforces it).
 * Uses GET /api/admin/client-overview for the client list and POST / DELETE /api/admin/assignments.
 */
import { useEffect, useMemo, useState } from 'react';
import { Check, Search, X } from 'lucide-react';

type ClientRow = { client_id: string; client_number: string; name: string; status?: string };
type Assignment = { staff_user_id: string; client_user_id: string };

export function StaffClientsDialog({
  isDe,
  apiBase,
  token,
  staff,
  assignments,
  onClose,
  onSaved,
}: {
  isDe: boolean;
  apiBase: string;
  token: string | null;
  staff: { id: string; name: string; email?: string };
  assignments: Assignment[];
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const [clients, setClients] = useState<ClientRow[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [q, setQ] = useState('');
  const initial = useMemo(
    () => new Set(assignments.filter((a) => a.staff_user_id === staff.id).map((a) => String(a.client_user_id))),
    [assignments, staff.id]
  );
  const [picked, setPicked] = useState<Set<string>>(new Set(initial));
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const headers = (json = false): Record<string, string> => ({
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(json ? { 'Content-Type': 'application/json' } : {}),
  });

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(`${apiBase}/admin/client-overview`, { headers: headers() });
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || 'load failed');
        const rows: ClientRow[] = [...(data.clients || []), ...(data.archived_clients || [])].map((c: any) => ({
          client_id: String(c.client_id),
          client_number: String(c.client_number || ''),
          name: String(c.name || ''),
          status: c.status,
        }));
        rows.sort((a, b) => a.client_number.localeCompare(b.client_number, undefined, { numeric: true }));
        setClients(rows);
      } catch (e: any) {
        setLoadError(e?.message || 'load failed');
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const shown = (clients || []).filter((c) => {
    const s = q.trim().toLowerCase();
    return !s || c.name.toLowerCase().includes(s) || c.client_number.toLowerCase().includes(s);
  });
  const toggle = (id: string) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const allShownPicked = shown.length > 0 && shown.every((c) => picked.has(c.client_id));
  const toggleAllShown = () =>
    setPicked((p) => {
      const n = new Set(p);
      shown.forEach((c) => (allShownPicked ? n.delete(c.client_id) : n.add(c.client_id)));
      return n;
    });

  const added = [...picked].filter((id) => !initial.has(id));
  const removed = [...initial].filter((id) => !picked.has(id));

  const save = async () => {
    setSaving(true);
    setSaveError('');
    const failed: string[] = [];
    for (const id of added) {
      const r = await fetch(`${apiBase}/admin/assignments`, {
        method: 'POST',
        headers: headers(true),
        body: JSON.stringify({ staff_user_id: staff.id, client_user_id: id }),
      }).catch(() => null);
      if (!r || !r.ok) failed.push(id);
    }
    for (const id of removed) {
      const r = await fetch(`${apiBase}/admin/assignments`, {
        method: 'DELETE',
        headers: headers(true),
        body: JSON.stringify({ staff_user_id: staff.id, client_user_id: id }),
      }).catch(() => null);
      if (!r || !r.ok) failed.push(id);
    }
    setSaving(false);
    if (failed.length) {
      const names = failed.map((id) => clients?.find((c) => c.client_id === id)?.name || id).join(', ');
      setSaveError((isDe ? 'Nicht gespeichert: ' : 'Not saved: ') + names);
      onSaved('');
      return;
    }
    onSaved(
      isDe
        ? `${staff.name}: ${picked.size} Mandant(en) zugewiesen.`
        : `${staff.name}: ${picked.size} client(s) assigned.`
    );
    onClose();
  };

  return (
    <div
      onClick={onClose}
      style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.5)', zIndex: 1000, display: 'grid', placeItems: 'center', padding: '1rem' }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        style={{ background: '#fff', borderRadius: '1rem', width: 'min(560px, 100%)', maxHeight: '86vh', display: 'flex', flexDirection: 'column', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.3)' }}
      >
        <div style={{ padding: '1.1rem 1.25rem 0.75rem', borderBottom: '1px solid #e2e8f0' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, color: '#0f172a', flex: 1 }}>
              {isDe ? 'Mandanten zuweisen' : 'Assign clients'} – {staff.name}
            </h3>
            <button type="button" onClick={onClose} aria-label="close" style={{ border: 'none', background: 'none', cursor: 'pointer', color: '#64748b', display: 'flex' }}>
              <X size={18} />
            </button>
          </div>
          <div style={{ fontSize: '0.8rem', color: '#64748b', marginTop: 4 }}>
            {isDe
              ? 'Der Mitarbeiter sieht im Portal nur die hier angehakten Mandanten.'
              : 'The staff member sees only the clients ticked here in the portal.'}
          </div>
          <div style={{ position: 'relative', marginTop: 10 }}>
            <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={isDe ? 'Name oder KdNr. suchen …' : 'Search name or client no. …'}
              style={{ width: '100%', boxSizing: 'border-box', padding: '0.5rem 0.75rem 0.5rem 2rem', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: '0.84rem', background: '#f8fafc' }}
            />
          </div>
        </div>

        <div style={{ overflowY: 'auto', padding: '0.4rem 0.6rem', flex: 1, minHeight: 160 }}>
          {loadError && <div style={{ padding: 12, color: '#b91c1c', fontSize: '0.85rem' }}>{loadError}</div>}
          {!clients && !loadError && <div style={{ padding: 12, color: '#64748b', fontSize: '0.85rem' }}>{isDe ? 'Lade Mandanten …' : 'Loading clients …'}</div>}
          {clients && (
            <>
              {shown.length > 0 && (
                <label style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '0.45rem 0.6rem', fontSize: '0.8rem', fontWeight: 700, color: '#475569', cursor: 'pointer' }}>
                  <input type="checkbox" checked={allShownPicked} onChange={toggleAllShown} />
                  {isDe ? `Alle angezeigten (${shown.length})` : `All shown (${shown.length})`}
                </label>
              )}
              {shown.length === 0 && <div style={{ padding: 12, color: '#64748b', fontSize: '0.85rem' }}>{isDe ? 'Kein Mandant gefunden.' : 'No client found.'}</div>}
              {shown.map((c) => {
                const on = picked.has(c.client_id);
                return (
                  <label
                    key={c.client_id}
                    style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '0.5rem 0.6rem', borderRadius: 8, cursor: 'pointer', background: on ? '#eff6ff' : 'transparent' }}
                  >
                    <input type="checkbox" checked={on} onChange={() => toggle(c.client_id)} />
                    <span style={{ minWidth: 44, textAlign: 'center', fontSize: '0.74rem', fontWeight: 800, color: '#1d4ed8', background: '#e0e7ff', borderRadius: 999, padding: '0.1rem 0.45rem' }}>{c.client_number || '—'}</span>
                    <span style={{ flex: 1, fontSize: '0.86rem', fontWeight: 600, color: '#0f172a' }}>{c.name}</span>
                    {c.status === 'archiv' && <span style={{ fontSize: '0.7rem', fontWeight: 700, color: '#92400e', background: '#fef3c7', borderRadius: 999, padding: '0.1rem 0.5rem' }}>{isDe ? 'Archiv' : 'Archived'}</span>}
                  </label>
                );
              })}
            </>
          )}
        </div>

        {saveError && <div style={{ padding: '0.5rem 1.25rem', color: '#b91c1c', fontSize: '0.8rem', fontWeight: 700 }}>{saveError}</div>}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '0.85rem 1.25rem', borderTop: '1px solid #e2e8f0' }}>
          <span style={{ flex: 1, fontSize: '0.8rem', color: '#475569' }}>
            {isDe ? `${picked.size} ausgewählt` : `${picked.size} selected`}
            {(added.length > 0 || removed.length > 0) && (
              <span style={{ color: '#64748b' }}>
                {' · '}+{added.length} / −{removed.length}
              </span>
            )}
          </span>
          <button type="button" onClick={onClose} style={{ padding: '0.5rem 0.9rem', borderRadius: 8, border: '1px solid #cbd5e1', background: '#fff', fontWeight: 700, cursor: 'pointer', fontSize: '0.84rem' }}>
            {isDe ? 'Abbrechen' : 'Cancel'}
          </button>
          <button
            type="button"
            disabled={saving || !clients || (added.length === 0 && removed.length === 0)}
            onClick={save}
            style={{ padding: '0.5rem 1rem', borderRadius: 8, border: 'none', background: '#1d4ed8', color: '#fff', fontWeight: 800, cursor: 'pointer', fontSize: '0.84rem', display: 'inline-flex', alignItems: 'center', gap: 6, opacity: saving || !clients || (added.length === 0 && removed.length === 0) ? 0.55 : 1 }}
          >
            <Check size={15} /> {saving ? (isDe ? 'Speichern …' : 'Saving …') : isDe ? 'Speichern' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  );
}
