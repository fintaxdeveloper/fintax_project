import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, Building2, Camera, CheckCircle2, Clock, Loader2, Send } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSnackbar } from '../context/SnackbarContext';
import type { Language } from '../translations';

const API_BASE =
  typeof window !== 'undefined' &&
  window.location.hostname !== 'localhost' &&
  window.location.hostname !== '127.0.0.1'
    ? '/api'
    : 'http://localhost:5000/api';

export const ClientCompanyDetailsPanel: React.FC<{ lang: Language }> = ({ lang }) => {
  const isDe = lang === 'de';
  const { user, token } = useAuth();
  const { success, error } = useSnackbar();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [scanningField, setScanningField] = useState<'bank_account' | 'tax_number' | null>(null);
  const ibanFileRef = useRef<HTMLInputElement | null>(null);
  const taxFileRef = useRef<HTMLInputElement | null>(null);

  const [legalForm, setLegalForm] = useState<'Sole proprietorship' | 'GmbH / UG'>('GmbH / UG');
  const [situation, setSituation] = useState<'newBusiness' | 'existingNoAdvisor' | 'existingSwitching'>('existingSwitching');
  const [hasEmployees, setHasEmployees] = useState(false);
  const [firmName, setFirmName] = useState('');
  const [taxNumber, setTaxNumber] = useState('');
  const [iban, setIban] = useState('');

  const [adminStatusText, setAdminStatusText] = useState('');
  const [adminStatusKey, setAdminStatusKey] = useState<'new' | 'in_progress' | 'query' | 'done' | 'draft'>('draft');

  const loadData = async () => {
    setLoading(true);
    try {
      const q = user?.id ? `?client_id=${encodeURIComponent(user.id)}` : '';
      const res = await fetch(`${API_BASE}/master-data${q}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const data = await res.json();
      if (res.ok && data.masterData) {
        const md = data.masterData;
        setLegalForm(md.legal_form || 'GmbH / UG');
        setSituation(md.situation || 'existingSwitching');
        setHasEmployees(Boolean(md.has_employees));
        setFirmName(md.previous_adviser?.firm_name || '');
        setTaxNumber(md.checklist_items?.tax_number?.values?.tax_number || '');
        setIban(md.checklist_items?.bank_account?.values?.iban || '');
      }

      if (user?.id) {
        const adminRes = await fetch(
          `${API_BASE}/admin/company-details?status=all&clientId=${encodeURIComponent(user.id)}`,
          { headers: token ? { Authorization: `Bearer ${token}` } : {} }
        );
        const adminData = await adminRes.json();
        if (adminRes.ok && adminData.ok && Array.isArray(adminData.items) && adminData.items.length > 0) {
          const item = adminData.items[0];
          setAdminStatusKey(item.status || 'new');
          setAdminStatusText(item.client_app_status_text || 'Company details sent.');
        }
      }
    } catch {
      // Keep defaults if offline
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    const handler = () => loadData();
    window.addEventListener('fintax_doc_updated', handler);
    return () => window.removeEventListener('fintax_doc_updated', handler);
  }, [user?.id]);

  const handleScanFieldImage = async (itemKey: 'bank_account' | 'tax_number', file: File) => {
    setScanningField(itemKey);
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('item_key', itemKey);
      if (user?.id) formData.append('client_id', user.id);

      const res = await fetch(`${API_BASE}/master-data/upload-item`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: formData,
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        error(data.error || 'OCR scan failed');
        return;
      }

      const extracted = data.extracted || {};
      if (itemKey === 'bank_account') {
        if (extracted.iban) {
          setIban(extracted.iban);
          success(isDe ? `IBAN per OCR erkannt: ${extracted.iban}` : `IBAN auto-filled via OCR: ${extracted.iban}`);
        } else {
          success(isDe ? 'Bankdokument hochgeladen (IBAN bitte prüfen)' : 'Bank card uploaded (please verify IBAN)');
        }
      } else if (itemKey === 'tax_number') {
        if (extracted.tax_number) {
          setTaxNumber(extracted.tax_number);
          success(isDe ? `Steuernummer per OCR erkannt: ${extracted.tax_number}` : `Tax number auto-filled via OCR: ${extracted.tax_number}`);
        } else {
          success(isDe ? 'Steuerdokument hochgeladen' : 'Tax document uploaded');
        }
      }
      window.dispatchEvent(new CustomEvent('fintax_doc_updated'));
    } catch (e: any) {
      error(e?.message || 'OCR upload failed');
    } finally {
      setScanningField(null);
    }
  };

  const handleSaveOrSubmit = async (submit: boolean) => {
    setSaving(true);
    try {
      const payload = {
        ...(user?.id ? { client_id: user.id } : {}),
        ...(submit ? { allow_partial: true } : {}),
        legal_form: legalForm,
        situation,
        has_employees: hasEmployees,
        previous_adviser: {
          firm_name: firmName,
          address: 'Hauptstraße 1, 63450 Hanau',
          phone: '06181 12345',
          email: 'kanzlei@example.de',
          authorize_adviser: true,
        },
        checklist_items: {
          tax_number: {
            completed: taxNumber.trim().length > 0,
            source: 'typed',
            values: { tax_number: taxNumber.trim() },
          },
          bank_account: {
            completed: iban.trim().length > 0,
            source: 'typed',
            values: { iban: iban.trim() },
          },
        },
      };

      const endpoint = submit ? `${API_BASE}/master-data/submit` : `${API_BASE}/master-data/draft`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        error(data.error || 'Failed to save');
      } else {
        success(
          submit
            ? (isDe ? 'Unternehmensdetails an FinTax gesendet!' : 'Company details submitted to FinTax!')
            : (isDe ? 'Entwurf gespeichert' : 'Draft saved')
        );
        await loadData();
      }
    } catch (e: any) {
      error(e?.message || 'Network error');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div style={{ padding: '1.5rem', textAlign: 'center', color: '#64748b' }}>
        {isDe ? 'Lade Unternehmensdetails...' : 'Loading company details...'}
      </div>
    );
  }

  return (
    <div
      style={{
        background: '#ffffff',
        borderRadius: '18px',
        border: '1px solid #e2e8f0',
        padding: '22px 26px',
        marginBottom: '20px',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ padding: 9, borderRadius: 12, background: '#ecfdf5', color: '#059669' }}>
            <Building2 size={20} />
          </div>
          <div>
            <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, color: '#0f172a' }}>
              {isDe ? 'Unternehmensdetails & Stammdaten-Übermittlung' : 'Company Details & Master Data Submission'}
            </h3>
            <p style={{ margin: 0, fontSize: '0.8rem', color: '#64748b' }}>
              {isDe ? 'Synchronisiert direkt mit dem FinTax Admin-Portal.' : 'Synced directly with FinTax Admin Portal.'}
            </p>
          </div>
        </div>

        {/* Live Admin Status Badge */}
        {adminStatusText && (
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '6px 12px',
              borderRadius: 10,
              fontSize: '0.8rem',
              fontWeight: 700,
              background:
                adminStatusKey === 'done'
                  ? '#dcfce7'
                  : adminStatusKey === 'query'
                    ? '#f5f3ff'
                    : '#eff6ff',
              color:
                adminStatusKey === 'done'
                  ? '#059669'
                  : adminStatusKey === 'query'
                    ? '#6d28d9'
                    : '#1d4ed8',
              border:
                adminStatusKey === 'query'
                  ? '1px solid #c4b5fd'
                  : '1px solid transparent',
            }}
          >
            {adminStatusKey === 'done' ? <CheckCircle2 size={15} /> : adminStatusKey === 'query' ? <AlertCircle size={15} /> : <Clock size={15} />}
            <span>{adminStatusText}</span>
          </div>
        )}
      </div>

      {/* Form Fields */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14, marginBottom: 16 }}>
        <div>
          <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#475569', marginBottom: 4 }}>
            {isDe ? 'Rechtsform' : 'Legal form'}
          </label>
          <select
            value={legalForm}
            onChange={(e) => setLegalForm(e.target.value as any)}
            style={{ width: '100%', padding: '9px 12px', borderRadius: 10, border: '1px solid #cbd5e1', fontSize: '0.85rem' }}
          >
            <option value="GmbH / UG">GmbH / UG</option>
            <option value="Sole proprietorship">{isDe ? 'Einzelunternehmen' : 'Sole proprietorship'}</option>
          </select>
        </div>

        <div>
          <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#475569', marginBottom: 4 }}>
            {isDe ? 'Situation' : 'Situation'}
          </label>
          <select
            value={situation}
            onChange={(e) => setSituation(e.target.value as any)}
            style={{ width: '100%', padding: '9px 12px', borderRadius: 10, border: '1px solid #cbd5e1', fontSize: '0.85rem' }}
          >
            <option value="newBusiness">{isDe ? 'Neugründung' : 'New business'}</option>
            <option value="existingNoAdvisor">{isDe ? 'Bestehend ohne Berater' : 'Existing without adviser'}</option>
            <option value="existingSwitching">{isDe ? 'Beraterwechsel' : 'Switching adviser'}</option>
          </select>
        </div>

        {situation === 'existingSwitching' && (
          <div>
            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#475569', marginBottom: 4 }}>
              {isDe ? 'Vorheriger Steuerberater' : 'Previous adviser'}
            </label>
            <input
              value={firmName}
              onChange={(e) => setFirmName(e.target.value)}
              placeholder="Steuerbüro Beispiel & Partner"
              style={{ width: '100%', padding: '9px 12px', borderRadius: 10, border: '1px solid #cbd5e1', fontSize: '0.85rem' }}
            />
          </div>
        )}

        <div>
          <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#475569', marginBottom: 4 }}>
            {isDe ? 'Steuernummer' : 'Tax number'}
          </label>
          <div style={{ display: 'flex', gap: 6 }}>
            <input
              value={taxNumber}
              onChange={(e) => setTaxNumber(e.target.value)}
              placeholder="035 812 44021"
              style={{ flex: 1, minWidth: 0, padding: '9px 12px', borderRadius: 10, border: '1px solid #cbd5e1', fontSize: '0.85rem' }}
            />
            <input
              ref={taxFileRef}
              type="file"
              accept="image/*,application/pdf"
              style={{ display: 'none' }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleScanFieldImage('tax_number', f);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              disabled={scanningField !== null}
              onClick={() => taxFileRef.current?.click()}
              title={isDe ? 'Steuer-Dokument scannen (OCR)' : 'Pick image/PDF to auto-fill via OCR'}
              style={{
                padding: '0 10px',
                borderRadius: 10,
                border: '1px solid #cbd5e1',
                background: '#f8fafc',
                color: '#0f172a',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                fontSize: '0.75rem',
                fontWeight: 700,
              }}
            >
              {scanningField === 'tax_number' ? <Loader2 size={14} className="animate-spin" /> : <Camera size={14} color="#059669" />}
              <span>OCR</span>
            </button>
          </div>
        </div>

        <div>
          <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#475569', marginBottom: 4 }}>
            IBAN
          </label>
          <div style={{ display: 'flex', gap: 6 }}>
            <input
              value={iban}
              onChange={(e) => setIban(e.target.value)}
              placeholder="DE89 3704 0044 0532 0130 00"
              style={{ flex: 1, minWidth: 0, padding: '9px 12px', borderRadius: 10, border: '1px solid #cbd5e1', fontSize: '0.85rem' }}
            />
            <input
              ref={ibanFileRef}
              type="file"
              accept="image/*,application/pdf"
              style={{ display: 'none' }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleScanFieldImage('bank_account', f);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              disabled={scanningField !== null}
              onClick={() => ibanFileRef.current?.click()}
              title={isDe ? 'Bankkarte scannen (IBAN OCR)' : 'Pick Bank Card image to auto-fill IBAN via OCR'}
              style={{
                padding: '0 11px',
                borderRadius: 10,
                border: '1px solid #a7f3d0',
                background: '#ecfdf5',
                color: '#059669',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                fontSize: '0.75rem',
                fontWeight: 800,
              }}
            >
              {scanningField === 'bank_account' ? <Loader2 size={14} className="animate-spin" /> : <Camera size={14} />}
              <span>{isDe ? 'Scan' : 'Scan'}</span>
            </button>
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <button
          type="button"
          disabled={saving}
          onClick={() => handleSaveOrSubmit(false)}
          style={{
            padding: '9px 16px',
            borderRadius: 10,
            border: '1px solid #cbd5e1',
            background: '#ffffff',
            fontWeight: 700,
            fontSize: '0.85rem',
            cursor: 'pointer',
          }}
        >
          {isDe ? 'Entwurf speichern' : 'Save Draft'}
        </button>
        <button
          type="button"
          disabled={saving}
          onClick={() => handleSaveOrSubmit(true)}
          style={{
            padding: '9px 18px',
            borderRadius: 10,
            border: 'none',
            background: '#059669',
            color: '#ffffff',
            fontWeight: 800,
            fontSize: '0.85rem',
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
          }}
        >
          <Send size={15} /> {isDe ? 'An FinTax senden' : 'Submit Company Details'}
        </button>
      </div>
    </div>
  );
};
