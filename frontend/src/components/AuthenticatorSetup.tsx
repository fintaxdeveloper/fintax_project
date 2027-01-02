import React, { useEffect, useState } from 'react';
import { ShieldCheck, Smartphone, Copy } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

const API_BASE =
  typeof window !== 'undefined' &&
  window.location.hostname !== 'localhost' &&
  window.location.hostname !== '127.0.0.1'
    ? '/api'
    : 'http://localhost:5000/api';

/**
 * Admin / staff: switch the login code to an authenticator app (Google / Microsoft Authenticator, Authy).
 * Setup: app shows the key → type it into the app (or tap the link on the phone) → enter the first code.
 */
export const AuthenticatorSetup: React.FC<{ isDe: boolean }> = ({ isDe }) => {
  const { token } = useAuth();
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [available, setAvailable] = useState(true);
  const [secret, setSecret] = useState('');
  const [otpauth, setOtpauth] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [disabling, setDisabling] = useState(false);

  const call = async (path: string, method = 'GET', body?: any) => {
    const res = await fetch(`${API_BASE}/auth/totp${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok && data.ok !== false, data };
  };

  useEffect(() => {
    call('').then((r) => {
      setEnabled(Boolean(r.data.enabled));
      setAvailable(r.data.available !== false);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const start = async () => {
    setBusy(true);
    setMsg(null);
    const r = await call('/setup', 'POST');
    setBusy(false);
    if (!r.ok) {
      setMsg({ ok: false, text: r.data.error || (isDe ? 'Einrichtung fehlgeschlagen' : 'Setup failed') });
      return;
    }
    setSecret(r.data.secret);
    setOtpauth(r.data.otpauth);
    setCode('');
  };

  const confirm = async () => {
    setBusy(true);
    const r = await call('/confirm', 'POST', { code: code.trim() });
    setBusy(false);
    if (!r.ok) {
      setMsg({ ok: false, text: r.data.error || (isDe ? 'Falscher Code' : 'Wrong code') });
      return;
    }
    setEnabled(true);
    setSecret('');
    setOtpauth('');
    setCode('');
    setMsg({
      ok: true,
      text: isDe
        ? 'Authenticator ist aktiv. Beim nächsten Login kommt der Code aus der App.'
        : 'Authenticator is on. From the next login the code comes from the app.',
    });
  };

  const disable = async () => {
    setBusy(true);
    const r = await call('/disable', 'POST', { code: code.trim() });
    setBusy(false);
    if (!r.ok) {
      setMsg({ ok: false, text: r.data.error || (isDe ? 'Falscher Code' : 'Wrong code') });
      return;
    }
    setEnabled(false);
    setDisabling(false);
    setCode('');
    setMsg({ ok: true, text: isDe ? 'Authenticator ausgeschaltet. Der Code kommt wieder per E-Mail.' : 'Authenticator off. The code comes by email again.' });
  };

  const grouped = secret.replace(/(.{4})/g, '$1 ').trim();
  const box: React.CSSProperties = { border: '1px solid #e2e8f0', borderRadius: 12, padding: '0.9rem', background: '#f8fafc', marginTop: '1rem' };
  const codeInput = (
    <input
      value={code}
      onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
      inputMode="numeric"
      autoComplete="one-time-code"
      placeholder="123456"
      style={{ width: 140, letterSpacing: '0.3em', textAlign: 'center', fontWeight: 800 }}
    />
  );

  return (
    <div style={box}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, color: '#0f172a' }}>
        <ShieldCheck size={18} color={enabled ? '#059669' : '#64748b'} />
        {isDe ? 'Authenticator-App (Login-Code)' : 'Authenticator app (login code)'}
        <span
          style={{
            marginLeft: 'auto',
            fontSize: '0.72rem',
            fontWeight: 800,
            padding: '2px 8px',
            borderRadius: 99,
            background: enabled ? '#dcfce7' : '#f1f5f9',
            color: enabled ? '#166534' : '#475569',
          }}
        >
          {enabled === null ? '…' : enabled ? (isDe ? 'Aktiv' : 'On') : isDe ? 'Aus (Code per E-Mail)' : 'Off (code by email)'}
        </span>
      </div>

      {!available && (
        <p style={{ fontSize: '0.8rem', color: '#b45309', margin: '0.6rem 0 0' }}>
          {isDe ? 'Auf dem Server fehlt noch der Schlüssel (CLIENT_PASSWORD_KEY).' : 'The server key (CLIENT_PASSWORD_KEY) is missing.'}
        </p>
      )}

      {enabled === false && !secret && available && (
        <>
          <p style={{ fontSize: '0.8rem', color: '#475569', margin: '0.6rem 0' }}>
            {isDe
              ? 'Statt per E-Mail kommt der 6-stellige Code dann aus Google Authenticator, Microsoft Authenticator oder Authy.'
              : 'Instead of email, the 6-digit code then comes from Google Authenticator, Microsoft Authenticator or Authy.'}
          </p>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={start}>
            <Smartphone size={15} /> {isDe ? 'Einrichten' : 'Set up'}
          </button>
        </>
      )}

      {secret && (
        <div style={{ marginTop: '0.7rem', fontSize: '0.82rem', color: '#334155' }}>
          <ol style={{ margin: 0, paddingLeft: '1.1rem', lineHeight: 1.6 }}>
            <li>{isDe ? 'Authenticator-App auf dem Handy öffnen → „+“ → „Einrichtungsschlüssel eingeben“.' : 'Open the authenticator app → "+" → "Enter a setup key".'}</li>
            <li>
              {isDe ? 'Name: FinTax · Schlüssel:' : 'Name: FinTax · Key:'}{' '}
              <code style={{ background: '#fff', border: '1px solid #cbd5e1', padding: '2px 6px', borderRadius: 6, fontWeight: 800, letterSpacing: '0.05em' }}>
                {grouped}
              </code>{' '}
              <button
                type="button"
                onClick={() => navigator.clipboard?.writeText(secret)}
                title={isDe ? 'Kopieren' : 'Copy'}
                style={{ border: 'none', background: 'none', cursor: 'pointer', color: '#2563eb', verticalAlign: 'middle' }}
              >
                <Copy size={14} />
              </button>
              <br />
              <span style={{ color: '#64748b' }}>
                {isDe ? 'Art: zeitbasiert. Auf dem Handy geht auch: ' : 'Type: time based. On the phone you can also tap: '}
                <a href={otpauth}>{isDe ? 'In App öffnen' : 'Open in app'}</a>
              </span>
            </li>
            <li>{isDe ? 'Den 6-stelligen Code aus der App hier eingeben:' : 'Enter the 6-digit code from the app here:'}</li>
          </ol>
          <div style={{ display: 'flex', gap: 8, marginTop: 8, alignItems: 'center' }}>
            {codeInput}
            <button type="button" className="btn btn-primary" disabled={busy || code.length !== 6} onClick={confirm}>
              {isDe ? 'Bestätigen' : 'Confirm'}
            </button>
          </div>
        </div>
      )}

      {enabled && (
        <div style={{ marginTop: '0.6rem' }}>
          {!disabling ? (
            <button type="button" className="btn btn-secondary" onClick={() => { setDisabling(true); setCode(''); setMsg(null); }}>
              {isDe ? 'Ausschalten' : 'Switch off'}
            </button>
          ) : (
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '0.8rem', color: '#475569' }}>{isDe ? 'Aktuellen App-Code eingeben:' : 'Enter the current app code:'}</span>
              {codeInput}
              <button type="button" className="btn btn-secondary" disabled={busy || code.length !== 6} onClick={disable}>
                {isDe ? 'Ausschalten' : 'Switch off'}
              </button>
            </div>
          )}
        </div>
      )}

      {msg && (
        <p style={{ margin: '0.6rem 0 0', fontSize: '0.8rem', fontWeight: 700, color: msg.ok ? '#166534' : '#b91c1c' }}>{msg.text}</p>
      )}
    </div>
  );
};
