import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import {
  Briefcase,
  Building,
  CircleCheck,
  TriangleAlert,
  CreditCard,
  Eye,
  FileText,
  IdCard,
  Landmark,
  PenLine,
  Send,
  ShieldCheck,
  Trash,
  Upload,
  UserRound,
  Users,
  Hash,
  MessageCircleQuestionMark,
} from 'lucide-react';
import { useSnackbar } from '../../context/SnackbarContext';
import { openAuthenticatedFileInNewTab } from '../../utils/authFile';
import { API_BASE, C, UI, apiDelete, apiGet, apiPost, apiUpload, fmtDmy } from './clientApi';
import { IconTile } from './clientUi';

/**
 * Master records ("Stammdaten") – same flow as the app (fintex_app master_records_screen.dart):
 * profile completeness, legal form / situation / employees, previous adviser, one box per required
 * document or detail (upload or type in), digital power of attorney, and "Send to FinTax" at the end.
 * Endpoints: GET /master-data, POST /master-data/draft, /upload-item, DELETE /item/:key, /sign-poa, /submit, /query-answer.
 */

type ItemRecord = {
  completed?: boolean;
  source?: string;
  values?: Record<string, string>;
  document_id?: string | null;
  filename?: string | null;
  updated_at?: string | null;
};

type MasterData = {
  client_id: string;
  legal_form: string;
  situation: string;
  has_employees: boolean;
  previous_adviser: {
    firm_name: string;
    address: string;
    phone: string;
    email: string;
    contact_person: string;
    authorize_adviser: boolean;
    document_id?: string | null;
    document_filename?: string | null;
  };
  checklist_items: Record<string, ItemRecord>;
  signature_data?: string | null;
  status: string;
  submitted_at?: string | null;
  updated_at?: string | null;
};

type ItemDef = { key: string; required: boolean; kind: 'form' | 'upload' | 'signature' };

const GMBH = 'GmbH / UG';
const SOLE = 'Sole proprietorship';

/** Same rules as the app and the backend (companyMasterDataService.getChecklistRules) */
function checklist(legalForm: string, situation: string, hasEmployees: boolean): ItemDef[] {
  const isGmbh = legalForm === GMBH;
  const isExisting = situation !== 'newBusiness';
  const list: ItemDef[] = [
    { key: 'company_info', required: true, kind: 'form' },
    { key: 'directors_id', required: true, kind: 'upload' },
  ];
  if (!isGmbh || isExisting) list.push({ key: 'trade_registration', required: true, kind: 'upload' });
  if (isGmbh) list.push({ key: 'notary_documents', required: true, kind: 'upload' });
  list.push({ key: 'bank_account', required: true, kind: 'form' });
  if (isGmbh) list.push({ key: 'shareholder_tax_ids', required: isExisting, kind: 'form' });
  if (isExisting) list.push({ key: 'tax_number', required: true, kind: 'form' });
  if (hasEmployees && isExisting) {
    list.push({ key: 'employer_number', required: false, kind: 'form' });
    list.push({ key: 'bg_insurance', required: false, kind: 'form' });
  }
  list.push({ key: 'power_of_attorney', required: true, kind: 'signature' });
  return list;
}

const INDUSTRIES = ['Restaurant / hotel', 'Retail / trade', 'Automotive / car dealer', 'Construction / craft', 'Services', 'IT / Consulting'];
const INDUSTRY_DE: Record<string, string> = {
  'Restaurant / hotel': 'Gastronomie / Hotel',
  'Retail / trade': 'Einzelhandel / Handel',
  'Automotive / car dealer': 'Kfz / Autohandel',
  'Construction / craft': 'Bau / Handwerk',
  Services: 'Dienstleistungen',
  'IT / Consulting': 'IT / Beratung',
};

type FieldDef = { key: string; en: string; de: string; required?: boolean; placeholder?: string; select?: string[] };
const FORM_FIELDS: Record<string, FieldDef[]> = {
  company_info: [
    { key: 'company_name', en: 'Company name', de: 'Firmenname', required: true },
    { key: 'address', en: 'Address', de: 'Adresse', required: true },
    { key: 'industry', en: 'Industry', de: 'Branche', select: INDUSTRIES },
  ],
  bank_account: [
    { key: 'iban', en: 'IBAN', de: 'IBAN', required: true, placeholder: 'DE00 0000 0000 0000 0000 00' },
    { key: 'account_holder', en: 'Account holder', de: 'Kontoinhaber' },
  ],
  shareholder_tax_ids: [{ key: 'tax_id', en: 'Tax ID (11 digits)', de: 'Steuer-ID (11 Ziffern)', required: true }],
  tax_number: [
    { key: 'tax_number', en: 'Tax number', de: 'Steuernummer', required: true },
    { key: 'tax_office', en: 'Tax office', de: 'Finanzamt', required: true },
  ],
  employer_number: [{ key: 'employer_number', en: 'Employer number', de: 'Betriebsnummer', required: true }],
  bg_insurance: [
    { key: 'bg_name', en: 'BG name', de: 'Name der BG', required: true },
    { key: 'bg_number', en: 'BG company number', de: 'BG-Mitgliedsnummer', required: true },
    { key: 'bg_pin', en: 'PIN', de: 'PIN' },
  ],
};

const ITEM_META: Record<string, { en: string; de: string; subEn: string; subDe: string; icon: ReactNode; from: string; to: string }> = {
  company_info: { en: 'Company information', de: 'Unternehmensdaten', subEn: 'Name, address, industry', subDe: 'Name, Adresse, Branche', icon: <Building size={19} />, from: '#10b981', to: '#047857' },
  directors_id: { en: 'ID of all managing directors and shareholders', de: 'Ausweis aller Geschäftsführer und Gesellschafter', subEn: 'ID card or passport, front and back', subDe: 'Personalausweis oder Reisepass, Vorder- und Rückseite', icon: <IdCard size={19} />, from: '#6366f1', to: '#4338ca' },
  trade_registration: { en: 'Trade registration', de: 'Gewerbeanmeldung', subEn: 'Confirmation from the trade office', subDe: 'Bestätigung vom Gewerbeamt', icon: <Briefcase size={19} />, from: '#f59e0b', to: '#b45309' },
  notary_documents: { en: 'Notary documents', de: 'Notarielle Dokumente', subEn: 'Articles, shareholder list, register application', subDe: 'Satzung, Gesellschafterliste, Gründungsantrag', icon: <FileText size={19} />, from: '#8b5cf6', to: '#6d28d9' },
  bank_account: { en: 'Business bank account', de: 'Geschäftskonto', subEn: 'Photo of bank card or statement – or type the IBAN', subDe: 'Foto der Bankkarte oder Kontoauszug – oder IBAN eingeben', icon: <CreditCard size={19} />, from: '#0ea5e9', to: '#0369a1' },
  shareholder_tax_ids: { en: 'Shareholders’ personal tax IDs', de: 'Persönliche Steuer-IDs der Gesellschafter', subEn: '11 digits. Letter from the Federal Tax Office or type it', subDe: '11 Ziffern. Schreiben vom Finanzamt oder eingeben', icon: <Hash size={19} />, from: '#ec4899', to: '#be185d' },
  tax_number: { en: 'Tax number and tax office', de: 'Steuernummer und Finanzamt', subEn: 'Last tax assessment or tax office letter – or type it', subDe: 'Letzter Steuerbescheid oder Schreiben vom Finanzamt – oder eingeben', icon: <Landmark size={19} />, from: '#3b82f6', to: '#1d4ed8' },
  employer_number: { en: 'Employer number', de: 'Betriebsnummer', subEn: '8 digits, letter from the Federal Employment Agency – or type it', subDe: '8 Ziffern, Schreiben der Bundesagentur für Arbeit – oder eingeben', icon: <Users size={19} />, from: '#14b8a6', to: '#0f766e' },
  bg_insurance: { en: 'Employers’ liability insurance (BG)', de: 'Berufsgenossenschaft (BG)', subEn: 'BG name, company number and PIN – or upload the BG letter', subDe: 'BG-Name, Betriebsnummer und PIN – oder BG-Bescheid hochladen', icon: <ShieldCheck size={19} />, from: '#f97316', to: '#c2410c' },
  power_of_attorney: { en: 'Engagement and power of attorney', de: 'Vollmacht und Mandatsvertrag', subEn: 'Sign digitally so we may deal with the tax office and authorities for you', subDe: 'Digital unterschreiben, damit wir mit Finanzamt und Behörden kommunizieren können', icon: <PenLine size={19} />, from: '#0f5257', to: '#0b3f43' },
};

const SITUATIONS = [
  { key: 'newBusiness', en: 'New business', de: 'Neugründung', subEn: 'No tax number yet. We do the rest.', subDe: 'Noch keine Steuernummer. Wir machen den Rest.' },
  { key: 'existingNoAdvisor', en: 'Existing, no tax adviser so far', de: 'Bestehend, bisher kein Steuerberater', subEn: 'You have done your taxes yourself.', subDe: 'Sie haben Ihre Steuern bisher selbst gemacht.' },
  { key: 'existingSwitching', en: 'Existing, switching tax adviser', de: 'Bestehend, Steuerberaterwechsel', subEn: 'We take over from your previous adviser.', subDe: 'Wir übernehmen von Ihrem bisherigen Berater.' },
];

const emptyData = (clientId: string): MasterData => ({
  client_id: clientId,
  legal_form: GMBH,
  situation: 'existingSwitching',
  has_employees: false,
  previous_adviser: { firm_name: '', address: '', phone: '', email: '', contact_person: '', authorize_adviser: true },
  checklist_items: {},
  signature_data: null,
  status: 'DRAFT',
});

function normalize(raw: any, clientId: string): MasterData {
  const base = emptyData(clientId);
  if (!raw || typeof raw !== 'object') return base;
  return {
    ...base,
    ...raw,
    client_id: raw.client_id || clientId,
    previous_adviser: { ...base.previous_adviser, ...(raw.previous_adviser || {}) },
    checklist_items: raw.checklist_items || raw.items || {},
    status: String(raw.status || 'DRAFT').toUpperCase(),
  };
}

const isDone = (d: MasterData, key: string) =>
  Boolean(d.checklist_items[key]?.completed) || (key === 'power_of_attorney' && Boolean(String(d.signature_data || '').trim()));

const prevAdviserComplete = (d: MasterData) => {
  const p = d.previous_adviser;
  return !!(p.firm_name.trim() && p.address.trim() && p.phone.trim() && p.email.trim() && p.authorize_adviser);
};

/* ------------------------------------------------------------------ */

const sectionCard: CSSProperties = { ...UI.card, padding: 18 };
const sectionTitle: CSSProperties = { fontWeight: 900, fontSize: 16, color: C.text };
const sectionHint: CSSProperties = { fontSize: 13, color: C.text2, marginTop: 2 };
const label: CSSProperties = { display: 'block', fontSize: 12.5, fontWeight: 700, color: C.text2, marginBottom: 5 };

function ChoiceCard({ on, title, sub, onClick }: { on: boolean; title: string; sub?: string; onClick: () => void }) {
  const [hover, setHover] = useState(false);
  return (
    <button
      type="button"
      onClick={onClick}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        textAlign: 'left',
        padding: '12px 14px',
        borderRadius: 14,
        cursor: 'pointer',
        fontFamily: 'inherit',
        border: `1.5px solid ${on ? C.primary : hover ? '#cbd5e1' : C.border}`,
        background: on ? '#e9f3f3' : '#fff',
        boxShadow: on ? '0 6px 16px -10px rgba(15,82,87,0.7)' : 'none',
        transition: 'border-color .15s ease, background .15s ease, box-shadow .15s ease',
        display: 'flex',
        gap: 10,
        alignItems: 'flex-start',
      }}
    >
      <span
        style={{
          width: 18,
          height: 18,
          borderRadius: 999,
          marginTop: 1,
          flexShrink: 0,
          border: `2px solid ${on ? C.primary : '#cbd5e1'}`,
          background: on ? `radial-gradient(circle, ${C.primary} 0 45%, #fff 50%)` : '#fff',
        }}
      />
      <span>
        <span style={{ display: 'block', fontWeight: 800, fontSize: 14, color: on ? C.primary : C.text }}>{title}</span>
        {sub && <span style={{ display: 'block', fontSize: 12.5, color: C.text2, marginTop: 2 }}>{sub}</span>}
      </span>
    </button>
  );
}

/* ---------------- signature pad ---------------- */
function SignatureDialog({ isDe, signerName, onCancel, onDone }: { isDe: boolean; signerName: string; onCancel: () => void; onDone: (dataUrl: string) => void }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const drawing = useRef(false);
  const [empty, setEmpty] = useState(true);

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ratio = window.devicePixelRatio || 1;
    c.width = c.clientWidth * ratio;
    c.height = c.clientHeight * ratio;
    const ctx = c.getContext('2d');
    if (ctx) {
      ctx.scale(ratio, ratio);
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#0f172a';
    }
  }, []);

  const pos = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const down = (e: React.PointerEvent) => {
    const ctx = ref.current?.getContext('2d');
    if (!ctx) return;
    drawing.current = true;
    ref.current!.setPointerCapture(e.pointerId);
    const p = pos(e);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
  };
  const move = (e: React.PointerEvent) => {
    if (!drawing.current) return;
    const ctx = ref.current?.getContext('2d');
    if (!ctx) return;
    const p = pos(e);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    setEmpty(false);
  };
  const up = () => {
    drawing.current = false;
  };
  const clear = () => {
    const c = ref.current;
    const ctx = c?.getContext('2d');
    if (c && ctx) ctx.clearRect(0, 0, c.width, c.height);
    setEmpty(true);
  };

  return (
    <div style={UI.overlay} onClick={onCancel}>
      <div onClick={(e) => e.stopPropagation()} style={{ ...UI.card, width: 'min(560px, 94vw)', padding: 20 }}>
        <div style={{ fontWeight: 900, fontSize: 18, color: C.text }}>{isDe ? 'Digitale Unterschrift' : 'Digital signature'}</div>
        <div style={{ fontSize: 13, color: C.text2, marginTop: 4 }}>
          {isDe ? 'Bitte im Feld unterschreiben' : 'Draw your signature inside the box'} · {signerName}
        </div>
        <canvas
          ref={ref}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerLeave={up}
          style={{ marginTop: 12, width: '100%', height: 190, borderRadius: 14, border: `1.5px dashed ${C.border}`, background: '#fbfcfd', touchAction: 'none', cursor: 'crosshair' }}
        />
        <div style={{ display: 'flex', gap: 8, marginTop: 14, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
          <button type="button" style={UI.btnSmall} onClick={clear}>
            {isDe ? 'Löschen' : 'Clear'}
          </button>
          <button type="button" style={UI.btnSmall} onClick={onCancel}>
            {isDe ? 'Abbrechen' : 'Cancel'}
          </button>
          <button
            type="button"
            disabled={empty}
            style={{ ...UI.btnPrimary, opacity: empty ? 0.5 : 1, cursor: empty ? 'not-allowed' : 'pointer' }}
            onClick={() => ref.current && onDone(ref.current.toDataURL('image/png'))}
          >
            {isDe ? 'Unterschreiben' : 'Sign'}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */

export function ClientMasterModule({ isDe, clientId, defaultCompanyName, signerName, onDone }: { isDe: boolean; clientId: string; defaultCompanyName?: string; signerName: string; onDone?: () => void }) {
  const { success, error, warning: warn } = useSnackbar();
  const [data, setData] = useState<MasterData>(() => emptyData(clientId));
  const [query, setQuery] = useState<{ message: string; asked_at: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<'' | 'draft' | 'submit'>('');
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);
  const [openForm, setOpenForm] = useState<string | null>(null);
  const [signing, setSigning] = useState(false);
  const [answer, setAnswer] = useState('');
  const [answerFile, setAnswerFile] = useState<File | null>(null);
  const [sendingAnswer, setSendingAnswer] = useState(false);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const pendingUploadKey = useRef<string | null>(null);
  const boxRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const load = useCallback(async () => {
    setLoading(true);
    const res = await apiGet<any>(`/master-data?client_id=${encodeURIComponent(clientId)}`);
    const d = normalize(res?.masterData, clientId);
    if (defaultCompanyName && !d.checklist_items.company_info?.values?.company_name) {
      d.checklist_items = {
        ...d.checklist_items,
        company_info: { ...(d.checklist_items.company_info || {}), values: { ...(d.checklist_items.company_info?.values || {}), company_name: defaultCompanyName } },
      };
    }
    setData(d);
    setQuery(res?.fintaxQuery && res.fintaxQuery.message ? res.fintaxQuery : null);
    setLoading(false);
  }, [clientId, defaultCompanyName]);

  useEffect(() => {
    load();
  }, [load]);

  const items = useMemo(() => checklist(data.legal_form, data.situation, data.has_employees), [data.legal_form, data.situation, data.has_employees]);
  const required = items.filter((i) => i.required);
  const doneRequired = required.filter((i) => isDone(data, i.key)).length;
  const percent = required.length ? Math.round((doneRequired / required.length) * 100) : 0;
  const missing = required.filter((i) => !isDone(data, i.key)).map((i) => i.key);
  const needsPrev = data.situation === 'existingSwitching' && !prevAdviserComplete(data);
  const openCount = missing.length + (needsPrev ? 1 : 0);
  const submitted = data.status === 'SUBMITTED' || data.status === 'VERIFIED';

  const payload = (d: MasterData, status?: string) => ({ ...d, client_id: clientId, status: status || d.status });

  const saveDraft = async (d: MasterData = data, silent = false) => {
    if (!silent) setBusy('draft');
    const res = await apiPost<any>('/master-data/draft', payload(d, 'DRAFT'));
    if (!silent) setBusy('');
    if (res.ok && res.data?.masterData) setData(normalize(res.data.masterData, clientId));
    if (!silent) {
      if (res.ok) success(isDe ? 'Entwurf gespeichert' : 'Draft saved');
      else error(res.data?.error || (isDe ? 'Verbindungsfehler' : 'Connection error'));
    }
    return res.ok;
  };

  const setField = (key: string, field: string, value: string) =>
    setData((d) => {
      const rec = d.checklist_items[key] || {};
      return { ...d, checklist_items: { ...d.checklist_items, [key]: { ...rec, values: { ...(rec.values || {}), [field]: value } } } };
    });

  const setPrev = (field: keyof MasterData['previous_adviser'], value: string | boolean) =>
    setData((d) => ({ ...d, previous_adviser: { ...d.previous_adviser, [field]: value } }));

  const applyForm = async (key: string) => {
    const vals = data.checklist_items[key]?.values || {};
    const fields = FORM_FIELDS[key] || [];
    const missingField = fields.find((f) => f.required && !String(vals[f.key] || '').trim());
    if (missingField || (key === 'bank_account' && String(vals.iban || '').replace(/\s/g, '').length < 8)) {
      warn(isDe ? 'Bitte alle Pflichtfelder ausfüllen' : 'Please fill in all required fields');
      return;
    }
    const next: MasterData = {
      ...data,
      checklist_items: {
        ...data.checklist_items,
        [key]: { ...(data.checklist_items[key] || {}), values: key === 'company_info' && !vals.industry ? { ...vals, industry: INDUSTRIES[0] } : vals, completed: true, source: 'typed', updated_at: new Date().toISOString() },
      },
    };
    setData(next);
    setOpenForm(null);
    const ok = await saveDraft(next, true);
    if (ok) success(isDe ? 'Gespeichert' : 'Saved');
    else error(isDe ? 'Speichern fehlgeschlagen' : 'Saving failed');
  };

  const removeItem = async (key: string) => {
    const res = await apiDelete<any>(`/master-data/item/${encodeURIComponent(key)}?client_id=${encodeURIComponent(clientId)}`);
    if (res.ok && res.data?.masterData) setData(normalize(res.data.masterData, clientId));
    else
      setData((d) => ({
        ...d,
        status: 'DRAFT',
        signature_data: key === 'power_of_attorney' ? null : d.signature_data,
        checklist_items: { ...d.checklist_items, [key]: { completed: false } },
      }));
    success(isDe ? 'Eintrag entfernt' : 'Entry removed');
  };

  const pickFile = (key: string) => {
    pendingUploadKey.current = key;
    fileInput.current?.click();
  };

  const onFile = async (file: File | null) => {
    const key = pendingUploadKey.current;
    pendingUploadKey.current = null;
    if (fileInput.current) fileInput.current.value = '';
    if (!file || !key) return;
    if (file.size > 20 * 1024 * 1024) {
      error(isDe ? 'Datei zu groß (max. 20 MB)' : 'File too large (max 20 MB)');
      return;
    }
    setUploadingKey(key);
    await saveDraft(data, true); // keep typed answers before the upload (same as the app)
    const form = new FormData();
    form.append('client_id', clientId);
    form.append('item_key', key);
    form.append('file', file);
    const res = await apiUpload<any>('/master-data/upload-item', form);
    setUploadingKey(null);
    if (res.ok && res.data?.success) {
      let d = normalize(res.data.masterData, clientId);
      const ex = res.data.extracted && typeof res.data.extracted === 'object' ? (res.data.extracted as Record<string, string>) : {};
      if (Object.keys(ex).length && FORM_FIELDS[key]) {
        const rec = d.checklist_items[key] || {};
        const vals = { ...(rec.values || {}) };
        for (const [k, v] of Object.entries(ex)) if (v && !String(vals[k] || '').trim()) vals[k] = String(v);
        d = { ...d, checklist_items: { ...d.checklist_items, [key]: { ...rec, values: vals } } };
      }
      setData(d);
      setOpenForm(null);
      success(isDe ? `${ITEM_META[key]?.de || key} hochgeladen` : `${ITEM_META[key]?.en || key} uploaded`);
    } else {
      error(res.data?.error || (isDe ? 'Upload fehlgeschlagen' : 'Upload failed'));
    }
  };

  const sign = async (dataUrl: string) => {
    setSigning(false);
    await saveDraft(data, true);
    const res = await apiPost<any>('/master-data/sign-poa', { client_id: clientId, signature_data: dataUrl, signer_name: signerName });
    if (res.ok && res.data?.masterData) {
      setData(normalize(res.data.masterData, clientId));
      success(isDe ? 'Unterschrieben' : 'Signed');
    } else error(res.data?.error || (isDe ? 'Fehler beim Speichern' : 'Could not save the signature'));
  };

  const scrollTo = (key: string) => {
    const el = key === 'previous_adviser' ? document.getElementById('ct-prev-adviser') : boxRefs.current[key];
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (key !== 'previous_adviser' && FORM_FIELDS[key]) setOpenForm(key);
  };

  const submit = async () => {
    if (openCount > 0) {
      warn(isDe ? `Noch ${openCount} Pflichtangabe(n) offen` : `${openCount} required item(s) still missing`);
      scrollTo(needsPrev ? 'previous_adviser' : missing[0]);
      return;
    }
    setBusy('submit');
    const res = await apiPost<any>('/master-data/submit', payload(data));
    setBusy('');
    if (res.ok && res.data?.success) {
      if (res.data.masterData) setData(normalize(res.data.masterData, clientId));
      success(isDe ? 'An FinTax gesendet!' : 'Sent to FinTax!');
      onDone?.();
    } else {
      if (res.data?.masterData) setData(normalize(res.data.masterData, clientId));
      error(res.data?.error || (isDe ? 'Senden fehlgeschlagen' : 'Sending failed'));
    }
  };

  const sendAnswer = async () => {
    if (!answer.trim() && !answerFile) return;
    setSendingAnswer(true);
    const form = new FormData();
    form.append('client_id', clientId);
    form.append('answer', answer.trim());
    if (answerFile) form.append('file', answerFile);
    const res = await apiUpload<any>('/master-data/query-answer', form);
    setSendingAnswer(false);
    if (res.ok && res.data?.success) {
      success(isDe ? 'Antwort an FinTax gesendet' : 'Answer sent to FinTax');
      setAnswer('');
      setAnswerFile(null);
      load();
    } else error(res.data?.error || (isDe ? 'Senden fehlgeschlagen' : 'Sending failed'));
  };

  const openDoc = (docId: string) =>
    openAuthenticatedFileInNewTab(`${API_BASE}/documents/${encodeURIComponent(docId)}/file`).catch((e: any) => error(String(e?.message || e)));

  const summaryOf = (key: string): string | null => {
    const rec = data.checklist_items[key];
    if (!rec?.completed) return null;
    const v = rec.values || {};
    const prefix = isDe ? 'Erfasst' : 'Entered';
    const join = (parts: Array<string | undefined>, sep = ', ') => parts.map((p) => String(p || '').trim()).filter(Boolean).join(sep);
    let s = '';
    if (key === 'company_info') s = join([v.company_name, v.address, isDe ? INDUSTRY_DE[v.industry] || v.industry : v.industry]);
    else if (key === 'bank_account') s = join([v.iban, v.account_holder], ' • ');
    else if (key === 'shareholder_tax_ids') s = join([v.tax_id]);
    else if (key === 'tax_number') s = join([v.tax_number, v.tax_office]);
    else if (key === 'employer_number') s = join([v.employer_number]);
    else if (key === 'bg_insurance') s = join([v.bg_name, v.bg_number, v.bg_pin ? `PIN ${v.bg_pin}` : '']);
    return s ? `${prefix}: ${s}` : null;
  };

  if (loading) return <div style={{ ...sectionCard, textAlign: 'center', color: C.text2 }}>{isDe ? 'Lade…' : 'Loading…'}</div>;

  const pctColor = percent >= 100 ? '#047857' : percent >= 50 ? '#ea580c' : C.red;
  const statusChip = submitted
    ? { t: data.status === 'VERIFIED' ? (isDe ? 'Geprüft' : 'Verified') : isDe ? 'An FinTax gesendet' : 'Sent to FinTax', bg: C.greenBg, fg: C.green }
    : { t: isDe ? 'Entwurf' : 'Draft', bg: C.amberBg, fg: C.amber };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16, paddingBottom: 90 }}>
      <input ref={fileInput} type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" style={{ display: 'none' }} onChange={(e) => onFile(e.target.files?.[0] || null)} />

      {/* Question from FinTax */}
      {query && (
        <div style={{ ...sectionCard, border: `1px solid ${C.amberBorder}`, background: 'linear-gradient(135deg, #fffbeb, #ffffff 70%)' }}>
          <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
            <IconTile icon={<MessageCircleQuestionMark size={19} />} from="#f59e0b" to="#b45309" size={40} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 900, color: C.text }}>{isDe ? 'Frage von FinTax' : 'Question from FinTax'}</div>
              <div style={{ fontSize: 12, color: C.text2 }}>{fmtDmy(query.asked_at)}</div>
              <div style={{ marginTop: 8, fontSize: 14, color: C.text, whiteSpace: 'pre-wrap' }}>{query.message}</div>
              <textarea
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
                rows={3}
                placeholder={isDe ? 'Ihre Antwort…' : 'Your answer…'}
                style={{ ...UI.input, marginTop: 10, resize: 'vertical' }}
              />
              <div style={{ display: 'flex', gap: 8, marginTop: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <label style={{ ...UI.btnSmall, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <Upload size={14} /> {answerFile ? answerFile.name : isDe ? 'Datei anhängen' : 'Attach file'}
                  <input type="file" accept=".pdf,.jpg,.jpeg,.png" style={{ display: 'none' }} onChange={(e) => setAnswerFile(e.target.files?.[0] || null)} />
                </label>
                <button type="button" disabled={sendingAnswer || (!answer.trim() && !answerFile)} onClick={sendAnswer} style={{ ...UI.btnPrimary, padding: '8px 16px', opacity: sendingAnswer || (!answer.trim() && !answerFile) ? 0.5 : 1 }}>
                  {sendingAnswer ? '…' : isDe ? 'Antwort senden' : 'Send answer'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Profile completeness */}
      <div style={{ ...sectionCard, display: 'flex', gap: 20, alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 280px', minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 11.5, fontWeight: 800, letterSpacing: 0.8, textTransform: 'uppercase', color: '#94a3b8' }}>{isDe ? 'Profil-Vollständigkeit' : 'Profile completeness'}</span>
            <span style={{ background: statusChip.bg, color: statusChip.fg, borderRadius: 999, padding: '2px 9px', fontSize: 11.5, fontWeight: 800 }}>{statusChip.t}</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginTop: 6 }}>
            <span style={{ fontSize: 40, fontWeight: 900, color: pctColor, letterSpacing: -1, fontVariantNumeric: 'tabular-nums' }}>{percent} %</span>
            <span style={{ fontSize: 15, color: C.text2 }}>{isDe ? 'vollständig' : 'complete'}</span>
          </div>
          <div style={{ height: 10, borderRadius: 999, background: '#eef2f6', overflow: 'hidden', marginTop: 8 }}>
            <div style={{ width: `${percent}%`, height: '100%', borderRadius: 999, background: percent >= 100 ? 'linear-gradient(90deg,#10b981,#047857)' : 'linear-gradient(90deg,#fb923c,#ea580c)', transition: 'width .4s ease' }} />
          </div>
          <div style={{ fontSize: 13, color: C.text2, marginTop: 8 }}>
            {doneRequired} / {required.length} {isDe ? 'Pflichtangaben erledigt' : 'required items done'}
            {data.submitted_at && submitted && <> · {isDe ? 'gesendet am' : 'sent on'} {fmtDmy(data.submitted_at)}</>}
          </div>
        </div>
        {openCount > 0 ? (
          <div style={{ flex: '1 1 240px', border: `1px solid ${C.redBorder}`, background: C.redBg, borderRadius: 14, padding: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 800, color: C.red, fontSize: 13.5 }}>
              <TriangleAlert size={16} /> {isDe ? `${openCount} Angabe(n) fehlen noch` : `${openCount} item(s) still missing`}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
              {needsPrev && (
                <button type="button" onClick={() => scrollTo('previous_adviser')} style={{ ...UI.btnSmall, color: C.red, borderColor: C.redBorder, padding: '4px 10px', fontSize: 12 }}>
                  {isDe ? 'Bisheriger Steuerberater' : 'Previous adviser'}
                </button>
              )}
              {missing.map((k) => (
                <button key={k} type="button" onClick={() => scrollTo(k)} style={{ ...UI.btnSmall, color: C.red, borderColor: C.redBorder, padding: '4px 10px', fontSize: 12 }}>
                  {isDe ? ITEM_META[k]?.de : ITEM_META[k]?.en}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div style={{ flex: '1 1 240px', border: `1px solid ${C.greenBorder}`, background: C.greenBg, borderRadius: 14, padding: 12, display: 'flex', gap: 8, alignItems: 'center', color: C.green, fontWeight: 800, fontSize: 13.5 }}>
            <CircleCheck size={18} /> {submitted ? (isDe ? 'Alles bei FinTax – danke!' : 'Everything is with FinTax – thank you!') : isDe ? 'Alles vollständig – jetzt an FinTax senden' : 'All complete – now send it to FinTax'}
          </div>
        )}
      </div>

      {/* Company setup questions */}
      <div style={sectionCard}>
        <div style={sectionTitle}>{isDe ? 'Ihr Unternehmen' : 'Your company'}</div>
        <div style={sectionHint}>
          {isDe
            ? 'Damit wir Ihr Unternehmen einrichten können, benötigen wir ein paar Dokumente. Die Liste passt sich Ihren Antworten an.'
            : 'So we can set up your company, we need a few documents. The list adapts to your answers.'}
        </div>

        <div style={{ marginTop: 14, fontWeight: 800, fontSize: 14, color: C.text }}>1. {isDe ? 'Welche Rechtsform hat Ihr Unternehmen?' : 'What is your company’s legal form?'}</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10, marginTop: 8 }}>
          <ChoiceCard on={data.legal_form === SOLE} title={isDe ? 'Einzelunternehmen' : 'Sole proprietorship'} sub={isDe ? 'inkl. Freiberufler' : 'incl. freelancers'} onClick={() => setData((d) => ({ ...d, legal_form: SOLE }))} />
          <ChoiceCard on={data.legal_form === GMBH} title="GmbH / UG" sub={isDe ? 'Kapitalgesellschaft' : 'Limited company'} onClick={() => setData((d) => ({ ...d, legal_form: GMBH }))} />
        </div>

        <div style={{ marginTop: 16, fontWeight: 800, fontSize: 14, color: C.text }}>2. {isDe ? 'Wie ist Ihre Situation?' : 'What is your situation?'}</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10, marginTop: 8 }}>
          {SITUATIONS.map((s) => (
            <ChoiceCard key={s.key} on={data.situation === s.key} title={isDe ? s.de : s.en} sub={isDe ? s.subDe : s.subEn} onClick={() => setData((d) => ({ ...d, situation: s.key }))} />
          ))}
        </div>

        <div style={{ marginTop: 16, fontWeight: 800, fontSize: 14, color: C.text }}>3. {isDe ? 'Haben oder planen Sie Mitarbeiter?' : 'Do you have or plan to hire employees?'}</div>
        <div style={{ display: 'flex', gap: 10, marginTop: 8, flexWrap: 'wrap' }}>
          <ChoiceCard on={data.has_employees} title={isDe ? 'Ja' : 'Yes'} onClick={() => setData((d) => ({ ...d, has_employees: true }))} />
          <ChoiceCard on={!data.has_employees} title={isDe ? 'Nein' : 'No'} onClick={() => setData((d) => ({ ...d, has_employees: false }))} />
        </div>

        {data.situation === 'newBusiness' && (
          <div style={{ marginTop: 14, padding: 12, borderRadius: 14, background: '#f0f9ff', border: '1px solid #bae6fd', fontSize: 13, color: '#075985' }}>
            <div style={{ fontWeight: 800, marginBottom: 4 }}>{isDe ? 'Das übernimmt FinTax für Sie:' : 'FinTax takes care of this for you:'}</div>
            {(isDe
              ? ['Steuererfassungsbogen mit dem Finanzamt', 'Antrag auf Steuernummer und ggf. USt-IdNr.', 'Gewerbeanmeldung nach Eintrag ins Handelsregister', 'Prüfung Eintrag Transparenzregister']
              : ['Tax registration questionnaire with the tax office', 'Apply for tax number and, if needed, VAT ID', 'Trade registration after entry in the commercial register', 'Check transparency register entry']
            ).map((t) => (
              <div key={t}>✓ {t}</div>
            ))}
          </div>
        )}
      </div>

      {/* Previous adviser */}
      {data.situation === 'existingSwitching' && (
        <div id="ct-prev-adviser" style={{ ...sectionCard, border: `1px solid ${needsPrev ? C.redBorder : C.greenBorder}` }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <IconTile icon={<UserRound size={19} />} from="#64748b" to="#334155" size={40} />
            <div style={{ flex: 1 }}>
              <div style={sectionTitle}>{isDe ? 'Ihr bisheriger Steuerberater' : 'Your previous adviser'} *</div>
              <div style={sectionHint}>{isDe ? 'Wir übernehmen die Unterlagen direkt von Ihrem bisherigen Berater.' : 'We take over the records directly from your previous adviser.'}</div>
            </div>
            {!needsPrev && <CircleCheck size={20} color={C.green} />}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10, marginTop: 12 }}>
            {(
              [
                ['firm_name', isDe ? 'Kanzlei' : 'Firm name', true],
                ['address', isDe ? 'Adresse' : 'Address', true],
                ['phone', isDe ? 'Telefon' : 'Phone', true],
                ['email', 'E-Mail', true],
                ['contact_person', isDe ? 'Ansprechpartner' : 'Contact person', false],
              ] as Array<[keyof MasterData['previous_adviser'], string, boolean]>
            ).map(([k, l, req]) => (
              <div key={k}>
                <span style={label}>
                  {l}
                  {req ? ' *' : ''}
                </span>
                <input style={UI.input} value={String(data.previous_adviser[k] || '')} onChange={(e) => setPrev(k, e.target.value)} onBlur={() => saveDraft(data, true)} />
              </div>
            ))}
          </div>
          <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', marginTop: 12, fontSize: 13, color: C.text, cursor: 'pointer' }}>
            <input type="checkbox" checked={data.previous_adviser.authorize_adviser} onChange={(e) => setPrev('authorize_adviser', e.target.checked)} style={{ marginTop: 2 }} />
            {isDe ? 'FinTax darf Dokumente und Buchhaltungsdaten direkt von meinem bisherigen Berater anfordern.' : 'FinTax may request documents and accounting data directly from my previous adviser.'}
          </label>
        </div>
      )}

      {/* Documents & details */}
      <div>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, margin: '4px 0 10px', flexWrap: 'wrap' }}>
          <div style={{ fontWeight: 900, fontSize: 18, color: C.text }}>{isDe ? 'Unterlagen & Angaben' : 'Documents & details'}</div>
          <div style={{ fontSize: 13, color: C.text2 }}>{isDe ? 'Hochladen oder eintippen – * = Pflicht' : 'Upload or type in – * = required'}</div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 12 }}>
          {items.map((it) => {
            const meta = ITEM_META[it.key];
            const rec = data.checklist_items[it.key];
            const done = isDone(data, it.key);
            const summary = summaryOf(it.key);
            const formOpen = openForm === it.key;
            const uploading = uploadingKey === it.key;
            return (
              <div
                key={it.key}
                ref={(el) => {
                  boxRefs.current[it.key] = el;
                }}
                style={{
                  ...UI.card,
                  padding: 16,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                  border: `1px solid ${done ? C.greenBorder : it.required ? '#fde2e2' : C.border}`,
                  background: done ? 'linear-gradient(135deg, #f0fdf4, #ffffff 65%)' : `radial-gradient(130% 120% at 100% 0%, ${meta.from}12 0%, #ffffff 58%)`,
                  gridColumn: formOpen ? '1 / -1' : undefined,
                }}
              >
                <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                  <IconTile icon={meta.icon} from={meta.from} to={meta.to} size={40} hover={done} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 800, fontSize: 14.5, color: C.text, lineHeight: 1.3 }}>
                      {isDe ? meta.de : meta.en}
                      {it.required ? ' *' : ''}
                    </div>
                    <div style={{ fontSize: 12.5, color: C.text2, marginTop: 2 }}>{isDe ? meta.subDe : meta.subEn}</div>
                  </div>
                  <span
                    style={{
                      whiteSpace: 'nowrap',
                      borderRadius: 999,
                      padding: '3px 9px',
                      fontSize: 11.5,
                      fontWeight: 800,
                      background: done ? C.greenBg : it.required ? C.redBg : '#f1f5f9',
                      color: done ? C.green : it.required ? C.red : C.text2,
                    }}
                  >
                    {done ? (isDe ? '✓ Erledigt' : '✓ Done') : it.required ? (isDe ? 'Fehlt' : 'Missing') : isDe ? 'Optional' : 'Optional'}
                  </span>
                </div>

                {(summary || rec?.filename || (it.key === 'power_of_attorney' && done)) && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5, background: '#ffffffcc', border: `1px solid ${C.border}`, borderRadius: 10, padding: '7px 10px' }}>
                    {summary && <div style={{ color: C.text, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis' }}>{summary}</div>}
                    {rec?.filename && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: C.text2, minWidth: 0 }}>
                        <FileText size={13} />
                        <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{rec.filename}</span>
                        {rec.document_id && (
                          <button type="button" onClick={() => openDoc(String(rec.document_id))} style={{ background: 'none', border: 'none', color: C.primary, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 3, fontWeight: 700, fontSize: 12, padding: 0 }}>
                            <Eye size={13} /> {isDe ? 'Ansehen' : 'View'}
                          </button>
                        )}
                      </div>
                    )}
                    {it.key === 'power_of_attorney' && done && data.signature_data && (
                      <img src={String(data.signature_data)} alt="signature" style={{ height: 44, objectFit: 'contain', alignSelf: 'flex-start', background: '#fff', borderRadius: 6 }} />
                    )}
                  </div>
                )}

                {formOpen && FORM_FIELDS[it.key] && (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10, marginTop: 4 }}>
                    {FORM_FIELDS[it.key].map((f) => (
                      <div key={f.key}>
                        <span style={label}>
                          {isDe ? f.de : f.en}
                          {f.required ? ' *' : ''}
                        </span>
                        {f.select ? (
                          <select style={UI.input} value={rec?.values?.[f.key] || f.select[0]} onChange={(e) => setField(it.key, f.key, e.target.value)}>
                            {f.select.map((o) => (
                              <option key={o} value={o}>
                                {isDe ? INDUSTRY_DE[o] || o : o}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input style={UI.input} placeholder={f.placeholder} value={rec?.values?.[f.key] || ''} onChange={(e) => setField(it.key, f.key, e.target.value)} />
                        )}
                      </div>
                    ))}
                    <div style={{ gridColumn: '1 / -1', display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                      <button type="button" style={UI.btnSmall} onClick={() => setOpenForm(null)}>
                        {isDe ? 'Abbrechen' : 'Cancel'}
                      </button>
                      <button type="button" style={{ ...UI.btnPrimary, padding: '8px 16px' }} onClick={() => applyForm(it.key)}>
                        {isDe ? 'Übernehmen' : 'Apply'}
                      </button>
                    </div>
                  </div>
                )}

                {!formOpen && (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 'auto', paddingTop: 2 }}>
                    {it.kind === 'signature' ? (
                      <button type="button" onClick={() => setSigning(true)} style={{ ...UI.btnPrimary, padding: '7px 14px', fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <PenLine size={14} /> {done ? (isDe ? 'Neu unterschreiben' : 'Sign again') : isDe ? 'Jetzt unterschreiben' : 'Sign now'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={uploading}
                        onClick={() => pickFile(it.key)}
                        style={{ ...(done ? UI.btnSmall : UI.btnPrimary), padding: '7px 14px', fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 6, opacity: uploading ? 0.6 : 1 }}
                      >
                        <Upload size={14} /> {uploading ? (isDe ? 'Lädt hoch…' : 'Uploading…') : done ? (isDe ? 'Ersetzen' : 'Replace') : isDe ? 'Hochladen' : 'Upload'}
                      </button>
                    )}
                    {it.kind === 'form' && (
                      <button type="button" onClick={() => setOpenForm(it.key)} style={{ ...UI.btnSmall, padding: '7px 14px', fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <PenLine size={14} /> {done ? (isDe ? 'Bearbeiten' : 'Edit') : isDe ? 'Eintippen' : 'Type in'}
                      </button>
                    )}
                    {done && (
                      <button type="button" onClick={() => removeItem(it.key)} style={{ ...UI.btnSmall, padding: '7px 12px', fontSize: 13, color: C.red, borderColor: C.redBorder, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                        <Trash size={14} /> {isDe ? 'Entfernen' : 'Remove'}
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Send to FinTax */}
      <div
        style={{
          position: 'sticky',
          bottom: 12,
          zIndex: 15,
          ...UI.card,
          padding: '12px 16px',
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          flexWrap: 'wrap',
          boxShadow: '0 12px 30px -12px rgba(15,23,42,0.35)',
        }}
      >
        <div style={{ flex: 1, minWidth: 200, fontSize: 13.5, color: openCount > 0 ? C.red : C.green, fontWeight: 700 }}>
          {openCount > 0
            ? isDe
              ? `Noch ${openCount} Pflichtangabe(n) offen`
              : `${openCount} required item(s) still missing`
            : submitted
              ? isDe
                ? 'Bereits an FinTax gesendet – Änderungen erneut senden'
                : 'Already sent to FinTax – send again after changes'
              : isDe
                ? 'Alles vollständig'
                : 'Everything complete'}
        </div>
        <button type="button" disabled={!!busy} onClick={() => saveDraft()} style={{ ...UI.btnSmall, padding: '10px 16px', fontSize: 14 }}>
          {busy === 'draft' ? '…' : isDe ? 'Entwurf speichern' : 'Save draft'}
        </button>
        <button
          type="button"
          disabled={!!busy}
          onClick={submit}
          style={{ ...UI.btnPrimary, display: 'inline-flex', alignItems: 'center', gap: 8, padding: '10px 18px', opacity: openCount > 0 ? 0.75 : 1 }}
        >
          <Send size={16} /> {busy === 'submit' ? (isDe ? 'Sende…' : 'Sending…') : isDe ? 'An FinTax senden' : 'Send to FinTax'}
        </button>
      </div>

      {signing && <SignatureDialog isDe={isDe} signerName={signerName} onCancel={() => setSigning(false)} onDone={sign} />}
    </div>
  );
}
