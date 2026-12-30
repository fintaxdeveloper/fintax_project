import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileJson,
  FileSpreadsheet,
  RefreshCw,
  Upload,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSnackbar } from '../context/SnackbarContext';
import type { Language } from '../translations';

const API_BASE =
  typeof window !== 'undefined' &&
  window.location.hostname !== 'localhost' &&
  window.location.hostname !== '127.0.0.1'
    ? '/api'
    : 'http://localhost:5000/api';

type ImportRowStatus = 'ready' | 'duplicate' | 'invalid';

interface RawImportRow {
  name: string;
  client_number: string;
  email: string;
  password?: string;
  legal_form?: string;
  industry?: string;
  street?: string;
  zip_city?: string;
  phone?: string;
  tax_office?: string;
  tax_number?: string;
  team_member?: string;
  comment?: string;
}

interface PreviewRow {
  row_index: number;
  status: ImportRowStatus;
  data: RawImportRow;
  errors: string[];
  warnings: string[];
  password_source: 'row' | 'default' | 'auto' | 'missing';
}

interface PreviewSummary {
  total: number;
  ready: number;
  duplicate: number;
  invalid: number;
}

interface CommitResultRow {
  row_index: number;
  name: string;
  client_number: string;
  email: string;
  status: 'imported' | 'skipped' | 'failed';
  client_id?: string;
  generated_password?: string;
  reason?: string;
}

const HEADER_ALIASES: Record<keyof RawImportRow, string[]> = {
  name: ['name', 'full_name', 'fullname', 'client_name', 'customer_name', 'company', 'company_name', 'mandant', 'mandantenname', 'firma', 'firmenname', 'kunde', 'kundenname', 'vor_und_nachname'],
  client_number: ['client_number', 'client_no', 'kdnr', 'kd_nr', 'mandantennummer', 'mandanten_nr', 'mandant_nr', 'kundennummer', 'number', 'no'],
  email: ['email', 'e_mail', 'mail', 'login_email', 'email_address', 'e_mail_address', 'emailaddress', 'email_adresse', 'e_mail_adresse', 'emailadresse'],
  password: ['password', 'passwort', 'pw'],
  legal_form: ['legal_form', 'rechtsform', 'form'],
  industry: ['industry', 'branche', 'sector'],
  street: ['street', 'strasse', 'straße', 'address'],
  zip_city: ['zip_city', 'plz_ort', 'city', 'ort'],
  phone: ['phone', 'phone_number', 'telefon', 'telefonnummer', 'tel', 'mobile', 'mobil', 'handy'],
  tax_office: ['tax_office', 'finanzamt'],
  tax_number: ['tax_number', 'steuernummer', 'stnr'],
  team_member: ['team_member', 'assignee', 'bearbeiter', 'team'],
  comment: ['comment', 'notes', 'notiz', 'kommentar'],
};

function normalizeHeader(h: string): keyof RawImportRow | null {
  const clean = h
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  for (const [key, aliases] of Object.entries(HEADER_ALIASES) as Array<[keyof RawImportRow, string[]]>) {
    if (aliases.includes(clean)) return key;
  }
  return null;
}

/** Handles quoted CSV fields, escaped quotes, and auto-detects comma vs semicolon delimiter. */
function parseCsv(text: string): RawImportRow[] {
  const stripped = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const firstLine = stripped.split('\n').find((l) => l.trim().length > 0) || '';
  const semiCount = (firstLine.match(/;/g) || []).length;
  const commaCount = (firstLine.match(/,/g) || []).length;
  const delimiter = semiCount > commaCount ? ';' : ',';

  const matrix: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < stripped.length; i++) {
    const ch = stripped[i];
    if (inQuotes) {
      if (ch === '"') {
        if (stripped[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field.trim());
      field = '';
    } else if (ch === '\n') {
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) matrix.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some((cell) => cell.length > 0)) matrix.push(row);

  if (matrix.length < 2) return [];
  const headerMap = matrix[0].map(normalizeHeader);

  return matrix.slice(1).map((cells) => {
    const obj: RawImportRow = { name: '', client_number: '', email: '' };
    headerMap.forEach((key, idx) => {
      if (!key) return;
      const val = cells[idx] ?? '';
      if (val) obj[key] = val;
    });
    return obj;
  });
}

function parseJson(text: string): RawImportRow[] {
  const parsed = JSON.parse(text.replace(/^\uFEFF/, ''));
  const list = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.clients)
      ? parsed.clients
      : Array.isArray(parsed?.rows)
        ? parsed.rows
        : null;
  if (!list) {
    throw new Error('JSON must be an array of client objects (or { "clients": [...] }).');
  }
  return list.map((item: any) => {
    const obj: RawImportRow = { name: '', client_number: '', email: '' };
    if (item && typeof item === 'object') {
      for (const [k, v] of Object.entries(item)) {
        const mapped = normalizeHeader(k);
        if (mapped && v !== null && v !== undefined) {
          obj[mapped] = String(v).trim();
        }
      }
    }
    return obj;
  });
}

function csvEscape(v: string | number | undefined | null): string {
  const s = String(v ?? '');
  if (/[",;\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function triggerDownload(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

const SAMPLE_CSV = [
  'name,client_number,email,password,legal_form,industry,street,zip_city,phone,tax_office,tax_number,team_member,comment',
  'Muster GmbH,901,kontakt@muster-gmbh.de,,GmbH,Consulting,Musterstrasse 1,60311 Frankfurt,+49 69 123456,Finanzamt Frankfurt,012/345/67890,M. Niazi,Imported batch',
  'Beispiel UG,902,info@beispiel-ug.de,,UG,Gastro,Hauptstrasse 12,65183 Wiesbaden,+49 611 987654,Finanzamt Wiesbaden,,M. Niazi,',
].join('\n');

/**
 * Read a CSV/JSON as text. Excel on German Windows saves CSV as Windows-1252, not UTF-8,
 * so ä/ö/ü/ß would turn into "\uFFFD". Try strict UTF-8 first, else fall back to Windows-1252.
 */
async function readTextSmart(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    text = new TextDecoder('windows-1252').decode(buf);
  }
  return text.replace(/^\uFEFF/, '');
}

export const AdminClientImportPanel: React.FC<{
  lang: Language;
  onOpenClientOverview?: () => void;
}> = ({ lang, onOpenClientOverview }) => {
  const isDe = lang === 'de';
  const { token } = useAuth();
  const { success, error } = useSnackbar();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [fileName, setFileName] = useState<string>('');
  const [rawRows, setRawRows] = useState<RawImportRow[]>([]);
  const [previewRows, setPreviewRows] = useState<PreviewRow[]>([]);
  const [summary, setSummary] = useState<PreviewSummary | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | ImportRowStatus>('all');
  const [defaultPassword, setDefaultPassword] = useState('');
  const [autoGeneratePasswords, setAutoGeneratePasswords] = useState(true);
  const [autoAssignNumbers, setAutoAssignNumbers] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [commitResult, setCommitResult] = useState<{
    summary: { total: number; imported: number; skipped: number; failed: number };
    results: CommitResultRow[];
  } | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const headers = (json = false): Record<string, string> => ({
    ...(json ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  });

  const runPreview = async (
    rowsToCheck: RawImportRow[],
    opts?: { defaultPassword?: string; autoGeneratePasswords?: boolean; autoAssignNumbers?: boolean }
  ) => {
    if (rowsToCheck.length === 0) return;
    setPreviewing(true);
    setCommitResult(null);
    try {
      const res = await fetch(`${API_BASE}/admin/client-import/preview`, {
        method: 'POST',
        headers: headers(true),
        body: JSON.stringify({
          rows: rowsToCheck,
          defaultPassword: opts?.defaultPassword ?? defaultPassword,
          autoGeneratePasswords: opts?.autoGeneratePasswords ?? autoGeneratePasswords,
          autoAssignNumbers: opts?.autoAssignNumbers ?? autoAssignNumbers,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        error(data.error || (isDe ? 'Vorschau fehlgeschlagen.' : 'Preview validation failed.'));
        return;
      }
      setPreviewRows(data.rows || []);
      setSummary(data.summary || null);
    } catch (e: any) {
      error(e?.message || (isDe ? 'Vorschau fehlgeschlagen.' : 'Preview validation failed.'));
    } finally {
      setPreviewing(false);
    }
  };

  const handleFile = async (file: File) => {
    const ext = file.name.toLowerCase().split('.').pop();
    if (ext !== 'csv' && ext !== 'json') {
      error(isDe ? 'Bitte eine CSV- oder JSON-Datei hochladen.' : 'Please upload a CSV or JSON file.');
      return;
    }
    try {
      const text = await readTextSmart(file);
      const parsed = ext === 'json' ? parseJson(text) : parseCsv(text);
      if (parsed.length === 0) {
        error(
          isDe
            ? 'Keine gültigen Datenzeilen gefunden. Prüfen Sie die Kopfzeilen.'
            : 'No data rows found. Please check the file headers.'
        );
        return;
      }
      if (parsed.length > 500) {
        error(
          isDe
            ? 'Maximal 500 Mandanten pro Import erlaubt.'
            : 'Maximum 500 clients allowed per import batch.'
        );
        return;
      }
      setFileName(file.name);
      setRawRows(parsed);
      setStatusFilter('all');
      await runPreview(parsed);
    } catch (e: any) {
      error(e?.message || (isDe ? 'Datei konnte nicht gelesen werden.' : 'Could not parse file.'));
    }
  };

  const handleCommit = async () => {
    if (!summary || summary.ready === 0 || committing) return;
    setCommitting(true);
    try {
      const res = await fetch(`${API_BASE}/admin/client-import/commit`, {
        method: 'POST',
        headers: headers(true),
        body: JSON.stringify({
          rows: rawRows,
          defaultPassword,
          autoGeneratePasswords,
          autoAssignNumbers,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        error(data.error || (isDe ? 'Import fehlgeschlagen.' : 'Import failed.'));
        return;
      }
      setCommitResult({ summary: data.summary, results: data.results || [] });
      success(
        isDe
          ? `${data.summary.imported} Mandant(en) importiert.`
          : `${data.summary.imported} client(s) imported successfully.`
      );
    } catch (e: any) {
      error(e?.message || (isDe ? 'Import fehlgeschlagen.' : 'Import failed.'));
    } finally {
      setCommitting(false);
    }
  };

  const resetAll = () => {
    setFileName('');
    setRawRows([]);
    setPreviewRows([]);
    setSummary(null);
    setCommitResult(null);
    setStatusFilter('all');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const downloadResultsCsv = () => {
    if (!commitResult) return;
    const header = ['row', 'client_number', 'name', 'email', 'status', 'client_id', 'generated_password', 'reason'];
    const lines = [
      header.join(','),
      ...commitResult.results.map((r) =>
        [
          r.row_index,
          r.client_number,
          r.name,
          r.email,
          r.status,
          r.client_id || '',
          r.generated_password || '',
          r.reason || '',
        ]
          .map(csvEscape)
          .join(',')
      ),
    ];
    triggerDownload(`client_import_report_${new Date().toISOString().slice(0, 10)}.csv`, lines.join('\n'), 'text/csv;charset=utf-8;');
  };

  const visibleRows = useMemo(() => {
    if (statusFilter === 'all') return previewRows;
    return previewRows.filter((r) => r.status === statusFilter);
  }, [previewRows, statusFilter]);

  const card: React.CSSProperties = {
    background: '#ffffff',
    border: '1px solid #e2e8f0',
    borderRadius: '0.9rem',
  };

  const badge = (label: string, color: string, bg: string, border: string) => (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 4,
        background: bg,
        color,
        border: `1px solid ${border}`,
        borderRadius: 999,
        padding: '2px 9px',
        fontSize: '0.72rem',
        fontWeight: 800,
        whiteSpace: 'nowrap',
      }}
    >
      {label}
    </span>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 260 }}>
          <h2 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: '#0f172a' }}>
            {isDe ? 'Mandanten-Import-Center' : 'Client Import Center'}
          </h2>
          <div style={{ fontSize: '0.82rem', color: '#64748b' }}>
            {isDe
              ? 'Mehrere Mandantenkonten, Akten und Ordnerstrukturen per CSV oder JSON prüfen und importieren.'
              : 'Bulk import client accounts, dossiers, and folder trees from CSV or JSON with preview and validation.'}
          </div>
        </div>
        <button
          type="button"
          onClick={() => triggerDownload('fintax_clients_template.csv', SAMPLE_CSV, 'text/csv;charset=utf-8;')}
          style={{
            background: '#ffffff',
            color: '#0f172a',
            border: '1px solid #e2e8f0',
            borderRadius: '0.6rem',
            padding: '0.55rem 0.95rem',
            fontWeight: 700,
            fontSize: '0.84rem',
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
          }}
        >
          <Download size={15} /> {isDe ? 'CSV-Vorlage' : 'Download CSV template'}
        </button>
        {(rawRows.length > 0 || commitResult) && (
          <button
            type="button"
            onClick={resetAll}
            style={{
              background: '#f1f5f9',
              color: '#0f172a',
              border: '1px solid #e2e8f0',
              borderRadius: '0.6rem',
              padding: '0.55rem 0.95rem',
              fontWeight: 700,
              fontSize: '0.84rem',
              cursor: 'pointer',
            }}
          >
            {isDe ? 'Zurücksetzen' : 'Clear / New import'}
          </button>
        )}
      </div>

      {/* Step 1: Upload + Password Options */}
      <div style={{ ...card, padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            const file = e.dataTransfer.files?.[0];
            if (file) handleFile(file);
          }}
          onClick={() => fileInputRef.current?.click()}
          style={{
            border: `2px dashed ${dragOver ? '#2563eb' : '#cbd5e1'}`,
            background: dragOver ? '#eff6ff' : '#f8fafc',
            borderRadius: '0.85rem',
            padding: '1.75rem 1.25rem',
            textAlign: 'center',
            cursor: 'pointer',
            transition: 'all 0.15s ease',
          }}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.json,text/csv,application/json"
            style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleFile(f);
            }}
          />
          <div style={{ display: 'flex', justifyContent: 'center', gap: 10, color: '#2563eb', marginBottom: 8 }}>
            <Upload size={26} />
          </div>
          <div style={{ fontWeight: 800, fontSize: '0.95rem', color: '#0f172a' }}>
            {fileName
              ? `${isDe ? 'Geladen:' : 'Loaded:'} ${fileName} (${rawRows.length} ${isDe ? 'Zeilen' : 'rows'})`
              : isDe
                ? 'CSV- oder JSON-Datei hier ablegen oder klicken'
                : 'Drop a CSV or JSON file here, or click to select'}
          </div>
          <div style={{ fontSize: '0.8rem', color: '#64748b', marginTop: 4, display: 'inline-flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', justifyContent: 'center' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <FileSpreadsheet size={13} /> CSV (, / ;)
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <FileJson size={13} /> JSON
            </span>
            <span>
              {isDe
                ? 'Pflichtfelder: name, client_number, email'
                : 'Required: name, client_number, email'}
            </span>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 240, flex: '1 1 240px', maxWidth: 340 }}>
            <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#334155' }}>
              {isDe ? 'Standard-Passwort (falls leer in Datei)' : 'Default password (when blank in file)'}
            </span>
            <input
              type="text"
              value={defaultPassword}
              onChange={(e) => setDefaultPassword(e.target.value)}
              placeholder={isDe ? 'Min. 8 Zeichen (optional)' : 'Min. 8 characters (optional)'}
              style={{
                padding: '0.5rem 0.7rem',
                borderRadius: '0.5rem',
                border: '1px solid #cbd5e1',
                fontSize: '0.85rem',
              }}
            />
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: '0.84rem', color: '#334155', fontWeight: 600, paddingBottom: 8, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={autoGeneratePasswords}
              onChange={(e) => setAutoGeneratePasswords(e.target.checked)}
            />
            {isDe
              ? 'Sichere Passwörter automatisch erzeugen (wenn leer)'
              : 'Auto-generate secure passwords for rows without one'}
          </label>
          <label
            title={isDe ? 'Nächste freie Nummer nach der höchsten vorhandenen Mandanten-Nr.' : 'Next free number after the highest existing client number'}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: '0.84rem', color: '#334155', fontWeight: 600, paddingBottom: 8, cursor: 'pointer' }}
          >
            <input
              type="checkbox"
              checked={autoAssignNumbers}
              onChange={(e) => {
                const v = e.target.checked;
                setAutoAssignNumbers(v);
                if (rawRows.length > 0) runPreview(rawRows, { autoAssignNumbers: v });
              }}
            />
            {isDe
              ? 'Mandanten-Nr. automatisch vergeben (wenn leer)'
              : 'Auto-assign client numbers for rows without one'}
          </label>
          {rawRows.length > 0 && (
            <button
              type="button"
              onClick={() => runPreview(rawRows)}
              disabled={previewing}
              style={{
                background: '#ffffff',
                color: '#1d4ed8',
                border: '1px solid #bfdbfe',
                borderRadius: '0.6rem',
                padding: '0.55rem 0.95rem',
                fontWeight: 700,
                fontSize: '0.84rem',
                cursor: previewing ? 'wait' : 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              <RefreshCw size={14} /> {previewing ? (isDe ? 'Prüfe…' : 'Validating…') : isDe ? 'Neu prüfen' : 'Re-validate'}
            </button>
          )}
        </div>
      </div>

      {/* Commit Result Banner */}
      {commitResult && (
        <div
          style={{
            ...card,
            padding: '1.25rem',
            borderColor: commitResult.summary.failed > 0 ? '#fed7aa' : '#bbf7d0',
            background: commitResult.summary.failed > 0 ? '#fffbeb' : '#f0fdf4',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.75rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <div style={{ fontWeight: 800, color: '#0f172a', fontSize: '0.96rem', display: 'flex', alignItems: 'center', gap: 8 }}>
              <CheckCircle2 size={18} color="#15803d" />
              {isDe
                ? `Import abgeschlossen: ${commitResult.summary.imported} importiert, ${commitResult.summary.skipped} übersprungen, ${commitResult.summary.failed} fehlgeschlagen`
                : `Import finished: ${commitResult.summary.imported} imported, ${commitResult.summary.skipped} skipped, ${commitResult.summary.failed} failed`}
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={downloadResultsCsv}
                style={{
                  background: '#ffffff',
                  color: '#0f172a',
                  border: '1px solid #cbd5e1',
                  borderRadius: '0.55rem',
                  padding: '0.45rem 0.85rem',
                  fontWeight: 700,
                  fontSize: '0.8rem',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <Download size={14} /> {isDe ? 'Ergebnis-CSV (inkl. Passwörter)' : 'Download report CSV (incl. passwords)'}
              </button>
              {onOpenClientOverview && (
                <button
                  type="button"
                  onClick={onOpenClientOverview}
                  style={{
                    background: '#2563eb',
                    color: '#ffffff',
                    border: 'none',
                    borderRadius: '0.55rem',
                    padding: '0.45rem 0.9rem',
                    fontWeight: 700,
                    fontSize: '0.8rem',
                    cursor: 'pointer',
                  }}
                >
                  {isDe ? 'Zur Mandantenübersicht' : 'Open Client overview'}
                </button>
              )}
            </div>
          </div>

          {commitResult.results.some((r) => r.generated_password) && (
            <div style={{ fontSize: '0.78rem', color: '#78350f', fontWeight: 600 }}>
              {isDe
                ? 'Hinweis: Automatisch erzeugte Passwörter werden nur hier angezeigt. Bitte laden Sie die Ergebnis-CSV sofort herunter.'
                : 'Note: Auto-generated passwords are only shown once in this session. Download the report CSV before leaving.'}
            </div>
          )}

          <div style={{ overflowX: 'auto', background: '#ffffff', borderRadius: '0.65rem', border: '1px solid #e2e8f0' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
              <thead>
                <tr style={{ background: '#f8fafc', textAlign: 'left', borderBottom: '1px solid #e2e8f0' }}>
                  <th style={{ padding: '0.55rem 0.7rem' }}>#</th>
                  <th style={{ padding: '0.55rem 0.7rem' }}>{isDe ? 'KdNr' : 'No.'}</th>
                  <th style={{ padding: '0.55rem 0.7rem' }}>{isDe ? 'Name' : 'Name'}</th>
                  <th style={{ padding: '0.55rem 0.7rem' }}>Email</th>
                  <th style={{ padding: '0.55rem 0.7rem' }}>Status</th>
                  <th style={{ padding: '0.55rem 0.7rem' }}>{isDe ? 'Generiertes PW / Hinweis' : 'Generated PW / Reason'}</th>
                </tr>
              </thead>
              <tbody>
                {commitResult.results.map((r) => (
                  <tr key={`${r.row_index}-${r.client_number}-${r.email}`} style={{ borderBottom: '1px solid #f1f5f9' }}>
                    <td style={{ padding: '0.5rem 0.7rem', color: '#64748b' }}>{r.row_index}</td>
                    <td style={{ padding: '0.5rem 0.7rem', fontWeight: 700 }}>{r.client_number || '—'}</td>
                    <td style={{ padding: '0.5rem 0.7rem', fontWeight: 700 }}>{r.name || '—'}</td>
                    <td style={{ padding: '0.5rem 0.7rem', color: '#475569' }}>{r.email || '—'}</td>
                    <td style={{ padding: '0.5rem 0.7rem' }}>
                      {r.status === 'imported' && badge(isDe ? 'Importiert' : 'Imported', '#15803d', '#dcfce7', '#bbf7d0')}
                      {r.status === 'skipped' && badge(isDe ? 'Übersprungen' : 'Skipped', '#b45309', '#fef3c7', '#fde68a')}
                      {r.status === 'failed' && badge(isDe ? 'Fehler' : 'Failed', '#b91c1c', '#fee2e2', '#fecaca')}
                    </td>
                    <td style={{ padding: '0.5rem 0.7rem', fontFamily: r.generated_password ? 'monospace' : 'inherit', color: r.generated_password ? '#0f172a' : '#64748b' }}>
                      {r.generated_password || r.reason || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Preview Table */}
      {summary && !commitResult && (
        <div style={{ ...card, overflow: 'hidden' }}>
          <div style={{ padding: '0.9rem 1.1rem', borderBottom: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <button
                type="button"
                onClick={() => setStatusFilter('all')}
                style={{
                  border: `1px solid ${statusFilter === 'all' ? '#2563eb' : '#e2e8f0'}`,
                  background: statusFilter === 'all' ? '#eff6ff' : '#ffffff',
                  color: statusFilter === 'all' ? '#1d4ed8' : '#334155',
                  borderRadius: 999,
                  padding: '0.3rem 0.8rem',
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {isDe ? 'Alle' : 'All'} ({summary.total})
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('ready')}
                style={{
                  border: `1px solid ${statusFilter === 'ready' ? '#16a34a' : '#e2e8f0'}`,
                  background: statusFilter === 'ready' ? '#dcfce7' : '#ffffff',
                  color: '#15803d',
                  borderRadius: 999,
                  padding: '0.3rem 0.8rem',
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {isDe ? 'Bereit' : 'Ready'} ({summary.ready})
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('duplicate')}
                style={{
                  border: `1px solid ${statusFilter === 'duplicate' ? '#d97706' : '#e2e8f0'}`,
                  background: statusFilter === 'duplicate' ? '#fef3c7' : '#ffffff',
                  color: '#b45309',
                  borderRadius: 999,
                  padding: '0.3rem 0.8rem',
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {isDe ? 'Duplikate' : 'Duplicates'} ({summary.duplicate})
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('invalid')}
                style={{
                  border: `1px solid ${statusFilter === 'invalid' ? '#dc2626' : '#e2e8f0'}`,
                  background: statusFilter === 'invalid' ? '#fee2e2' : '#ffffff',
                  color: '#b91c1c',
                  borderRadius: 999,
                  padding: '0.3rem 0.8rem',
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {isDe ? 'Ungültig' : 'Invalid'} ({summary.invalid})
              </button>
            </div>

            <button
              type="button"
              disabled={summary.ready === 0 || committing || previewing}
              onClick={handleCommit}
              style={{
                background: summary.ready === 0 ? '#cbd5e1' : '#2563eb',
                color: '#ffffff',
                border: 'none',
                borderRadius: '0.6rem',
                padding: '0.55rem 1.1rem',
                fontWeight: 800,
                fontSize: '0.85rem',
                cursor: summary.ready === 0 || committing ? 'not-allowed' : 'pointer',
                opacity: committing ? 0.75 : 1,
              }}
            >
              {committing
                ? isDe
                  ? 'Importiere…'
                  : 'Importing…'
                : isDe
                  ? `${summary.ready} Mandant(en) importieren`
                  : `Import ${summary.ready} valid client(s)`}
            </button>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.81rem' }}>
              <thead>
                <tr style={{ background: '#f8fafc', textAlign: 'left', borderBottom: '1px solid #e2e8f0', color: '#475569' }}>
                  <th style={{ padding: '0.6rem 0.75rem' }}>#</th>
                  <th style={{ padding: '0.6rem 0.75rem' }}>Status</th>
                  <th style={{ padding: '0.6rem 0.75rem' }}>{isDe ? 'KdNr' : 'No.'}</th>
                  <th style={{ padding: '0.6rem 0.75rem' }}>Name</th>
                  <th style={{ padding: '0.6rem 0.75rem' }}>Email</th>
                  <th style={{ padding: '0.6rem 0.75rem' }}>{isDe ? 'Rechtsform' : 'Form'}</th>
                  <th style={{ padding: '0.6rem 0.75rem' }}>{isDe ? 'Passwort' : 'Password'}</th>
                  <th style={{ padding: '0.6rem 0.75rem' }}>{isDe ? 'Hinweise / Fehler' : 'Issues / Notes'}</th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((r) => (
                  <tr key={r.row_index} style={{ borderBottom: '1px solid #f1f5f9', verticalAlign: 'top' }}>
                    <td style={{ padding: '0.55rem 0.75rem', color: '#64748b' }}>{r.row_index}</td>
                    <td style={{ padding: '0.55rem 0.75rem' }}>
                      {r.status === 'ready' && badge(isDe ? 'Bereit' : 'Ready', '#15803d', '#dcfce7', '#bbf7d0')}
                      {r.status === 'duplicate' && badge(isDe ? 'Duplikat' : 'Duplicate', '#b45309', '#fef3c7', '#fde68a')}
                      {r.status === 'invalid' && badge(isDe ? 'Ungültig' : 'Invalid', '#b91c1c', '#fee2e2', '#fecaca')}
                    </td>
                    <td style={{ padding: '0.55rem 0.75rem', fontWeight: 700, color: '#0f172a' }}>{r.data.client_number || '—'}</td>
                    <td style={{ padding: '0.55rem 0.75rem', fontWeight: 700, color: '#0f172a' }}>{r.data.name || '—'}</td>
                    <td style={{ padding: '0.55rem 0.75rem', color: '#475569' }}>{r.data.email || '—'}</td>
                    <td style={{ padding: '0.55rem 0.75rem', color: '#475569' }}>{r.data.legal_form || 'GmbH'}</td>
                    <td style={{ padding: '0.55rem 0.75rem', color: '#475569' }}>
                      {r.password_source === 'row' && (isDe ? 'Aus Datei' : 'From file')}
                      {r.password_source === 'default' && (isDe ? 'Standard' : 'Default')}
                      {r.password_source === 'auto' && (isDe ? 'Auto' : 'Auto-gen')}
                      {r.password_source === 'missing' && <span style={{ color: '#b91c1c', fontWeight: 700 }}>{isDe ? 'Fehlt' : 'Missing'}</span>}
                    </td>
                    <td style={{ padding: '0.55rem 0.75rem', minWidth: 200 }}>
                      {r.errors.map((err, i) => (
                        <div key={`e-${i}`} style={{ color: '#b91c1c', fontSize: '0.76rem', display: 'flex', alignItems: 'center', gap: 4 }}>
                          {r.status === 'duplicate' ? <AlertTriangle size={12} /> : <XCircle size={12} />}
                          {err}
                        </div>
                      ))}
                      {r.warnings.map((w, i) => (
                        <div key={`w-${i}`} style={{ color: '#b45309', fontSize: '0.76rem' }}>
                          {w}
                        </div>
                      ))}
                      {r.errors.length === 0 && r.warnings.length === 0 && <span style={{ color: '#15803d', fontSize: '0.76rem' }}>OK</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
