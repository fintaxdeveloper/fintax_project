import React, { useEffect, useMemo, useState } from 'react';
import { X, Loader2, BookOpen } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSnackbar } from '../context/SnackbarContext';

const API_BASE =
  typeof window !== 'undefined' &&
  window.location.hostname !== 'localhost' &&
  window.location.hostname !== '127.0.0.1'
    ? '/api'
    : 'http://localhost:5000/api';

interface LedgerEntry {
  date: string;
  kind: 'INVOICE' | 'PAYMENT' | 'MARKED_PAID' | 'CREDITED' | 'CANCELLED' | 'OFFSET';
  text_de: string;
  text_en: string;
  invoice_numbers: string[];
  note?: string | null;
  debit: number;
  credit: number;
  balance: number;
}

interface ClientLedger {
  total_debit: number;
  total_credit: number;
  balance: number;
  open_invoices: number;
  entries: LedgerEntry[];
}

interface Props {
  clientId: string;
  clientName: string;
  clientNumber?: string;
  isDe: boolean;
  onClose: () => void;
  /** called after a payment was recorded, so the invoice list reloads */
  onChanged: () => void;
}

const fmtDate = (iso: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
  return m ? `${m[3]}.${m[2]}.${m[1]}` : iso;
};

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Client account (ledger): all invoices and payments with the running balance, plus one payment over several invoices. */
const AdminClientLedgerModal: React.FC<Props> = ({ clientId, clientName, clientNumber, isDe, onClose, onChanged }) => {
  const { token } = useAuth();
  const { success, error } = useSnackbar();
  const [ledger, setLedger] = useState<ClientLedger | null>(null);
  const [loading, setLoading] = useState(true);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayIso());
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const headers = useMemo(
    () => ({ 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }),
    [token]
  );

  const money = (n: number) =>
    `${Number(n || 0).toLocaleString(isDe ? 'de-DE' : 'en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/ledger?client_id=${encodeURIComponent(clientId)}`, { headers });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Could not load ledger');
      setLedger(data.ledger);
    } catch (e: any) {
      error(e.message || 'Could not load ledger');
    }
    setLoading(false);
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const savePayment = async () => {
    if (!amount.trim()) {
      error(isDe ? 'Bitte einen Betrag eingeben.' : 'Please enter an amount.');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`${API_BASE}/admin/clients/${encodeURIComponent(clientId)}/payments`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ amount, paid_on: date, note: note.trim() }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Action failed');
      const parts = (data.allocations || [])
        .map((a: any) => `${a.invoice_number}: ${money(a.amount)}`)
        .join(', ');
      success(isDe ? `Zahlung erfasst (${parts})` : `Payment recorded (${parts})`);
      setAmount('');
      setNote('');
      await load();
      onChanged();
    } catch (e: any) {
      error(e.message || 'Action failed');
    }
    setSaving(false);
  };

  const input: React.CSSProperties = {
    width: '100%',
    padding: '0.45rem 0.6rem',
    border: '1px solid #cbd5e1',
    borderRadius: '0.45rem',
    fontSize: '0.82rem',
    boxSizing: 'border-box',
  };
  const th: React.CSSProperties = { textAlign: 'left', padding: '0.5rem 0.6rem', fontSize: '0.72rem', color: '#64748b', fontWeight: 800, borderBottom: '1px solid #e2e8f0', whiteSpace: 'nowrap' };
  const td: React.CSSProperties = { padding: '0.5rem 0.6rem', fontSize: '0.8rem', color: '#0f172a', borderBottom: '1px solid #f1f5f9', verticalAlign: 'top' };
  const num: React.CSSProperties = { ...td, textAlign: 'right', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' };

  const balance = ledger?.balance ?? 0;

  return (
    <div
      onClick={onClose}
      style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{ background: '#ffffff', borderRadius: '1rem', width: 'min(920px, 100%)', maxHeight: '90vh', display: 'flex', flexDirection: 'column', boxShadow: '0 20px 50px rgba(15,23,42,0.25)' }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', padding: '1rem 1.25rem', borderBottom: '1px solid #e2e8f0' }}>
          <BookOpen size={18} color="#0f172a" />
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 800, fontSize: '1rem', color: '#0f172a' }}>
              {isDe ? 'Kontoauszug (Ledger)' : 'Account ledger'} · {clientName}
            </div>
            {clientNumber && <div style={{ fontSize: '0.75rem', color: '#64748b' }}>KdNr {clientNumber}</div>}
          </div>
          <button type="button" onClick={onClose} style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#64748b' }} title={isDe ? 'Schließen' : 'Close'}>
            <X size={20} />
          </button>
        </div>

        <div style={{ padding: '1rem 1.25rem', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {loading && !ledger ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#64748b', fontSize: '0.85rem' }}>
              <Loader2 size={16} className="animate-spin" /> {isDe ? 'Wird geladen …' : 'Loading …'}
            </div>
          ) : ledger ? (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.6rem' }}>
                {[
                  { l: isDe ? 'Berechnet (Soll)' : 'Invoiced (debit)', v: ledger.total_debit, c: '#0f172a' },
                  { l: isDe ? 'Bezahlt / gutgeschrieben (Haben)' : 'Paid / credited (credit)', v: ledger.total_credit, c: '#16a34a' },
                  {
                    l: balance > 0 ? (isDe ? 'Saldo – noch offen' : 'Balance – still open') : balance < 0 ? (isDe ? 'Guthaben des Mandanten' : 'Client credit') : isDe ? 'Saldo' : 'Balance',
                    v: Math.abs(balance),
                    c: balance > 0 ? '#dc2626' : '#16a34a',
                  },
                ].map((k) => (
                  <div key={k.l} style={{ border: '1px solid #e2e8f0', borderRadius: '0.7rem', padding: '0.7rem 0.85rem' }}>
                    <div style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 700 }}>{k.l}</div>
                    <div style={{ fontSize: '1.1rem', fontWeight: 900, color: k.c }}>{money(k.v)}</div>
                  </div>
                ))}
              </div>

              <div style={{ border: '1px solid #e2e8f0', borderRadius: '0.7rem', padding: '0.8rem', background: '#f8fafc', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                <div style={{ fontWeight: 800, fontSize: '0.85rem', color: '#0f172a' }}>{isDe ? 'Zahlung des Mandanten erfassen' : 'Record a client payment'}</div>
                <div style={{ fontSize: '0.72rem', color: '#64748b' }}>
                  {isDe
                    ? 'Der Betrag wird automatisch auf die offenen Rechnungen verteilt – die älteste zuerst.'
                    : 'The amount is spread over the open invoices automatically – oldest first.'}
                </div>
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'flex-end' }}>
                  <label style={{ fontSize: '0.7rem', fontWeight: 700, color: '#475569', width: 130 }}>
                    {isDe ? 'Betrag (EUR)' : 'Amount (EUR)'}
                    <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder={balance > 0 ? balance.toFixed(2).replace('.', ',') : '0,00'} style={{ ...input, marginTop: 3 }} />
                  </label>
                  <label style={{ fontSize: '0.7rem', fontWeight: 700, color: '#475569', width: 155 }}>
                    {isDe ? 'Bezahlt am' : 'Paid on'}
                    <input type="date" value={date} onChange={(e) => setDate(e.target.value)} style={{ ...input, marginTop: 3 }} />
                  </label>
                  <label style={{ fontSize: '0.7rem', fontWeight: 700, color: '#475569', flex: '1 1 160px' }}>
                    {isDe ? 'Notiz (optional)' : 'Note (optional)'}
                    <input value={note} onChange={(e) => setNote(e.target.value)} placeholder={isDe ? 'z. B. Überweisung' : 'e.g. bank transfer'} style={{ ...input, marginTop: 3 }} />
                  </label>
                  <button
                    type="button"
                    disabled={saving || ledger.open_invoices === 0}
                    onClick={savePayment}
                    style={{ padding: '0.5rem 0.9rem', borderRadius: '0.45rem', border: 'none', background: ledger.open_invoices === 0 ? '#94a3b8' : '#16a34a', color: '#ffffff', fontWeight: 800, fontSize: '0.8rem', cursor: saving ? 'wait' : 'pointer' }}
                  >
                    {saving ? '…' : isDe ? 'Zahlung speichern' : 'Save payment'}
                  </button>
                </div>
                {ledger.open_invoices === 0 && (
                  <div style={{ fontSize: '0.72rem', color: '#64748b' }}>{isDe ? 'Keine offenen Rechnungen.' : 'No open invoices.'}</div>
                )}
              </div>

              {ledger.entries.length === 0 ? (
                <div style={{ fontSize: '0.85rem', color: '#64748b' }}>{isDe ? 'Noch keine Buchungen.' : 'No entries yet.'}</div>
              ) : (
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead>
                      <tr>
                        <th style={th}>{isDe ? 'Datum' : 'Date'}</th>
                        <th style={th}>{isDe ? 'Vorgang' : 'Entry'}</th>
                        <th style={{ ...th, textAlign: 'right' }}>{isDe ? 'Soll' : 'Debit'}</th>
                        <th style={{ ...th, textAlign: 'right' }}>{isDe ? 'Haben' : 'Credit'}</th>
                        <th style={{ ...th, textAlign: 'right' }}>Saldo</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ledger.entries.map((e, idx) => (
                        <tr key={idx}>
                          <td style={{ ...td, whiteSpace: 'nowrap', color: '#64748b' }}>{fmtDate(e.date)}</td>
                          <td style={td}>
                            <div style={{ fontWeight: e.kind === 'INVOICE' ? 700 : 600 }}>{isDe ? e.text_de : e.text_en}</div>
                            {e.note && <div style={{ fontSize: '0.72rem', color: '#64748b' }}>{e.note}</div>}
                          </td>
                          <td style={num}>{e.debit ? money(e.debit) : ''}</td>
                          <td style={{ ...num, color: '#16a34a' }}>{e.credit ? money(e.credit) : ''}</td>
                          <td style={{ ...num, fontWeight: 800, color: e.balance > 0 ? '#dc2626' : '#16a34a' }}>{money(e.balance)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
};

export default AdminClientLedgerModal;
