/**
 * Public FinTax website (shown at fintax.westpointtrading.com when nobody is logged in).
 * Features, how it works, pricing (plans from /api/public/plans) and buying FinTax.
 * Buying creates a new admin (tax office) + subscription; the super admin sees it under "Subscriptions".
 * Payment is a TEST checkout for now: nothing is charged and no card data is asked for.
 */
import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import {
  ArrowRight,
  Bell,
  Bot,
  Building,
  CalendarDays,
  Check,
  CircleCheck,
  CreditCard,
  FileSpreadsheet,
  FileText,
  Landmark,
  Lock,
  Mail,
  Menu,
  ScanLine,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import fintaxLogo from '../assets/fintax_logo.jpeg';
import type { Language } from '../translations';

const API =
  typeof window !== 'undefined' && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1'
    ? '/api'
    : 'http://localhost:5000/api';
const TEAL = '#0f5257';
const TEAL_D = '#0b3d41';

type Plan = {
  id: string;
  name: string;
  highlight?: boolean;
  tagline_en?: string;
  tagline_de?: string;
  price_monthly: number;
  price_yearly: number;
  features_en: string[];
  features_de: string[];
};

const fmt = (n: number, de: boolean, cur = 'EUR') =>
  new Intl.NumberFormat(de ? 'de-DE' : 'en-GB', { style: 'currency', currency: cur, maximumFractionDigits: n % 1 ? 2 : 0 }).format(n);

const CSS = `
.fx-site { font-family: inherit; color: #0f172a; background: #ffffff; min-height: 100vh; overflow-x: hidden; }
.fx-wrap { max-width: 1180px; margin: 0 auto; padding: 0 22px; }
.fx-nav { position: sticky; top: 0; z-index: 30; background: rgba(255,255,255,.86); backdrop-filter: blur(10px); border-bottom: 1px solid #eef2f6; }
.fx-nav a { color: #334155; text-decoration: none; font-weight: 600; font-size: 14.5px; }
.fx-nav a:hover { color: ${TEAL}; }
.fx-btn { display: inline-flex; align-items: center; gap: 8px; border-radius: 12px; padding: 11px 18px; font-weight: 800; font-size: 14.5px; cursor: pointer; border: 1px solid transparent; transition: transform .15s ease, box-shadow .15s ease, background .15s ease; text-decoration: none; }
.fx-btn:hover { transform: translateY(-1px); }
.fx-btn-primary { background: ${TEAL}; color: #fff; box-shadow: 0 8px 20px -10px ${TEAL}; }
.fx-btn-primary:hover { background: ${TEAL_D}; box-shadow: 0 12px 26px -12px ${TEAL}; }
.fx-btn-ghost { background: #fff; color: #0f172a; border-color: #e2e8f0; }
.fx-btn-ghost:hover { border-color: #cbd5e1; }
.fx-hero { background: radial-gradient(1200px 500px at 85% -10%, #d9f2ef 0%, rgba(255,255,255,0) 60%), radial-gradient(900px 420px at -10% 10%, #e8f0ff 0%, rgba(255,255,255,0) 55%); }
.fx-chip { display: inline-flex; align-items: center; gap: 6px; padding: 6px 12px; border-radius: 999px; font-size: 12.5px; font-weight: 800; }
.fx-h1 { font-size: clamp(34px, 5vw, 56px); line-height: 1.05; letter-spacing: -0.02em; font-weight: 900; margin: 16px 0 14px; }
.fx-h2 { font-size: clamp(26px, 3.4vw, 38px); line-height: 1.12; letter-spacing: -0.015em; font-weight: 900; margin: 8px 0 10px; }
.fx-lead { font-size: 17.5px; line-height: 1.6; color: #475569; }
.fx-grid3 { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 16px; }
.fx-hero-grid > * { min-width: 0; }
@media (max-width: 420px) { .fx-grid3 { grid-template-columns: 1fr; } }
.fx-card { background: #fff; border: 1px solid #e8edf3; border-radius: 18px; padding: 20px; transition: transform .18s ease, box-shadow .18s ease, border-color .18s ease; }
.fx-card:hover { transform: translateY(-3px); box-shadow: 0 18px 36px -22px rgba(15,23,42,.35); border-color: #d5dee8; }
.fx-ic { width: 44px; height: 44px; border-radius: 13px; display: grid; place-items: center; color: #fff; }
.fx-sec { padding: 78px 0; }
.fx-eyebrow { color: ${TEAL}; font-weight: 900; font-size: 13px; letter-spacing: .12em; text-transform: uppercase; }
.fx-step { display: flex; gap: 14px; align-items: flex-start; }
.fx-num { width: 34px; height: 34px; border-radius: 10px; background: #e6f4f2; color: ${TEAL}; font-weight: 900; display: grid; place-items: center; flex-shrink: 0; }
.fx-price { border-radius: 22px; padding: 24px; border: 1px solid #e8edf3; background: #fff; display: flex; flex-direction: column; gap: 14px; position: relative; }
.fx-price.hl { border: 2px solid ${TEAL}; box-shadow: 0 24px 50px -28px ${TEAL}; }
.fx-toggle { display: inline-flex; background: #f1f5f9; border: 1px solid #e2e8f0; border-radius: 14px; padding: 5px; }
.fx-toggle button { border: none; background: transparent; padding: 9px 16px; border-radius: 10px; font-weight: 800; color: #64748b; cursor: pointer; font-size: 14px; }
.fx-toggle button.on { background: #fff; color: #0f172a; box-shadow: 0 1px 3px rgba(15,23,42,.1); }
.fx-faq details { border: 1px solid #e8edf3; border-radius: 14px; padding: 14px 18px; background: #fff; }
.fx-faq summary { cursor: pointer; font-weight: 800; list-style: none; }
.fx-faq summary::-webkit-details-marker { display: none; }
.fx-input { width: 100%; box-sizing: border-box; border: 1px solid #dbe3ec; border-radius: 12px; padding: 11px 13px; font-size: 14.5px; font-family: inherit; outline: none; background: #fff; }
.fx-input:focus { border-color: ${TEAL}; box-shadow: 0 0 0 3px #0f525722; }
.fx-modal-bg { position: fixed; inset: 0; background: rgba(15,23,42,.55); z-index: 100; display: grid; place-items: center; padding: 16px; overflow-y: auto; }
.fx-modal { background: #fff; border-radius: 22px; width: min(620px, 100%); box-shadow: 0 30px 80px -20px rgba(15,23,42,.5); overflow: hidden; }
.fx-pay-opt { display: flex; align-items: center; gap: 10px; padding: 12px 14px; border: 1px solid #e2e8f0; border-radius: 12px; cursor: pointer; font-weight: 700; }
.fx-pay-opt.on { border-color: ${TEAL}; background: #f0faf9; }
.fx-mobile-only { display: none; }
@media (max-width: 860px) {
  .fx-desk-only { display: none !important; }
  .fx-mobile-only { display: inline-flex; }
  .fx-hero-grid { grid-template-columns: 1fr !important; }
}
`;

function T(de: boolean, en: string, deText: string) {
  return de ? deText : en;
}

export function PublicSite({ lang, onLangChange, onLogin }: { lang: Language; onLangChange: (l: Language) => void; onLogin: () => void }) {
  const de = lang === 'de';
  const [plans, setPlans] = useState<Plan[]>([]);
  const [currency, setCurrency] = useState('EUR');
  const [yearly, setYearly] = useState(false);
  const [buy, setBuy] = useState<Plan | null>(null);
  const [menu, setMenu] = useState(false);

  useEffect(() => {
    fetch(`${API}/public/plans`)
      .then((r) => r.json())
      .then((j) => {
        if (Array.isArray(j?.plans)) setPlans(j.plans);
        if (j?.currency) setCurrency(j.currency);
      })
      .catch(() => setPlans([]));
  }, []);

  const go = (id: string) => {
    setMenu(false);
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const features: Array<{ icon: ReactNode; from: string; to: string; t: string; d: string }> = [
    { icon: <Landmark size={21} />, from: '#10b981', to: '#047857', t: T(de, 'Bank statements & receipts', 'Kontoauszüge & Belege'), d: T(de, 'Clients upload per month. Every bank line is read and matched to its receipt by invoice number, partner and amount.', 'Mandanten laden monatlich hoch. Jede Bankzeile wird gelesen und über Rechnungsnummer, Partner und Betrag dem Beleg zugeordnet.') },
    { icon: <ScanLine size={21} />, from: '#3b82f6', to: '#1d4ed8', t: T(de, 'OCR + local AI', 'OCR + lokale KI'), d: T(de, 'Digital PDFs are read directly, scans with OCR. Pages OCR cannot read are read again by our own AI (Ollama) – on our server.', 'Digitale PDFs werden direkt gelesen, Scans per OCR. Was OCR nicht lesen kann, liest unsere eigene KI (Ollama) – auf unserem Server.') },
    { icon: <FileSpreadsheet size={21} />, from: '#0ea5e9', to: '#0369a1', t: T(de, 'Agenda-ready EXTF CSV', 'Agenda-fertige EXTF-CSV'), d: T(de, 'SKR03 accounts, BU keys, document date and number – exported as DATEV EXTF Buchungsstapel for import into Agenda.', 'SKR03-Konten, BU-Schlüssel, Belegdatum und -nummer – als DATEV-EXTF-Buchungsstapel für den Import in Agenda.') },
    { icon: <ShieldCheck size={21} />, from: '#14b8a6', to: '#0f766e', t: T(de, 'Explainable bookings', 'Nachvollziehbare Buchungen'), d: T(de, 'Accounts are chosen by clear rules, each with a reason. Anything unclear goes to the review list – nothing is guessed.', 'Konten werden nach klaren Regeln gewählt, jeweils mit Begründung. Unklares geht in die Prüfliste – nichts wird geraten.') },
    { icon: <Wallet size={21} />, from: '#f59e0b', to: '#b45309', t: T(de, 'Cash book', 'Kassenbuch'), d: T(de, 'Upload a receipt or a multi-page PDF: entries are filled in automatically, the client checks and saves. Manual entry too.', 'Beleg oder mehrseitiges PDF hochladen: Einträge werden automatisch ausgefüllt, der Mandant prüft und speichert. Auch manuell.') },
    { icon: <Smartphone size={21} />, from: '#8b5cf6', to: '#6d28d9', t: T(de, 'Client portal & app', 'Mandantenportal & App'), d: T(de, 'Web portal and Android app for your clients: upload, answer questions, see invoices, contracts and appointments.', 'Webportal und Android-App für Ihre Mandanten: hochladen, Rückfragen beantworten, Rechnungen, Verträge und Termine sehen.') },
    { icon: <Users size={21} />, from: '#ec4899', to: '#be185d', t: T(de, 'Payroll, contracts, letters', 'Lohn, Verträge, Post'), d: T(de, 'Timesheets and payslips, contracts with notice periods, letters from the tax office with deadlines.', 'Stundenzettel und Lohnabrechnungen, Verträge mit Kündigungsfristen, Behördenpost mit Fristen.') },
    { icon: <Bot size={21} />, from: '#7c3aed', to: '#5b21b6', t: T(de, 'AI assistant', 'KI-Assistent'), d: T(de, 'Clients ask questions or attach a document – the assistant explains it. Runs locally, data stays in Germany.', 'Mandanten stellen Fragen oder hängen ein Dokument an – der Assistent erklärt es. Läuft lokal, Daten bleiben in Deutschland.') },
    { icon: <Bell size={21} />, from: '#f43f5e', to: '#be123c', t: T(de, 'Push, calendar & Drive', 'Push, Kalender & Drive'), d: T(de, 'Push notifications for messages and missing receipts, Google Calendar appointments and Google Drive folder sync.', 'Push-Nachrichten bei Nachrichten und fehlenden Belegen, Termine im Google Kalender und Ordner-Sync mit Google Drive.') },
  ];

  const steps = [
    { t: T(de, 'Client uploads', 'Mandant lädt hoch'), d: T(de, 'Bank statement and receipts as PDF or photo – in the app or the web portal.', 'Kontoauszug und Belege als PDF oder Foto – in der App oder im Webportal.') },
    { t: T(de, 'FinTax reads', 'FinTax liest'), d: T(de, 'Text from digital PDFs, OCR for scans, local AI for pages OCR cannot read.', 'Text aus digitalen PDFs, OCR für Scans, lokale KI für unlesbare Seiten.') },
    { t: T(de, 'Rules book', 'Regeln buchen'), d: T(de, 'Receipt matched to the bank line, SKR03 account and VAT key chosen by rules.', 'Beleg zur Bankzeile, SKR03-Konto und BU-Schlüssel nach Regeln.') },
    { t: T(de, 'You review', 'Sie prüfen'), d: T(de, 'Only unclear bookings land in the review list – with an AI suggestion, never applied automatically.', 'Nur Unklares landet in der Prüfliste – mit KI-Vorschlag, nie automatisch übernommen.') },
    { t: T(de, 'Import into Agenda', 'Import in Agenda'), d: T(de, 'Download the EXTF CSV and import it into Agenda. The month is locked against double export.', 'EXTF-CSV laden und in Agenda importieren. Der Monat wird gegen Doppelexport gesperrt.') },
  ];

  const faqs = [
    { q: T(de, 'Is the payment real?', 'Ist die Zahlung echt?'), a: T(de, 'Not yet. The checkout is a test payment: no money is charged and no card data is asked for. Your account and subscription are created right away.', 'Noch nicht. Der Checkout ist eine Testzahlung: Es wird nichts abgebucht und keine Kartendaten abgefragt. Konto und Abo werden sofort angelegt.') },
    { q: T(de, 'Where is the data stored?', 'Wo liegen die Daten?'), a: T(de, 'On our server in Frankfurt, Germany (GDPR). The AI runs on the same server – documents are not sent to outside AI services.', 'Auf unserem Server in Frankfurt (DSGVO). Die KI läuft auf demselben Server – Dokumente gehen nicht an externe KI-Dienste.') },
    { q: T(de, 'Does it work with Agenda?', 'Funktioniert es mit Agenda?'), a: T(de, 'Yes. FinTax creates DATEV EXTF Buchungsstapel files (SKR03) that Agenda imports. Always test the first import in a test Mandant.', 'Ja. FinTax erstellt DATEV-EXTF-Buchungsstapel (SKR03), die Agenda importiert. Den ersten Import immer in einem Test-Mandanten prüfen.') },
    { q: T(de, 'Can I change or cancel my plan?', 'Kann ich den Tarif wechseln oder kündigen?'), a: T(de, 'Yes – contact us and we change the plan or end the subscription at the end of the period.', 'Ja – melden Sie sich, wir wechseln den Tarif oder beenden das Abo zum Ende der Laufzeit.') },
  ];

  const yearlySaving = useMemo(() => {
    const p = plans.find((x) => x.price_monthly > 0);
    if (!p) return 0;
    return Math.round((1 - p.price_yearly / (p.price_monthly * 12)) * 100);
  }, [plans]);

  return (
    <div className="fx-site">
      <style>{CSS}</style>

      {/* NAV */}
      <header className="fx-nav">
        <div className="fx-wrap" style={{ display: 'flex', alignItems: 'center', gap: 18, height: 68 }}>
          <img src={fintaxLogo} alt="FinTax" style={{ height: 40, borderRadius: 8 }} />
          <nav className="fx-desk-only" style={{ display: 'flex', gap: 22, marginLeft: 18 }}>
            <a href="#features" onClick={(e) => (e.preventDefault(), go('features'))}>{T(de, 'Features', 'Funktionen')}</a>
            <a href="#how" onClick={(e) => (e.preventDefault(), go('how'))}>{T(de, 'How it works', 'So funktioniert es')}</a>
            <a href="#pricing" onClick={(e) => (e.preventDefault(), go('pricing'))}>{T(de, 'Pricing', 'Preise')}</a>
            <a href="#faq" onClick={(e) => (e.preventDefault(), go('faq'))}>FAQ</a>
          </nav>
          <div style={{ flex: 1 }} />
          <div className="fx-toggle fx-desk-only" style={{ padding: 3 }}>
            {(['en', 'de'] as Language[]).map((l) => (
              <button key={l} type="button" className={lang === l ? 'on' : ''} style={{ padding: '6px 10px' }} onClick={() => onLangChange(l)}>
                {l.toUpperCase()}
              </button>
            ))}
          </div>
          <button type="button" className="fx-btn fx-btn-ghost fx-desk-only" onClick={onLogin}>
            {T(de, 'Log in', 'Anmelden')}
          </button>
          <button type="button" className="fx-btn fx-btn-primary fx-desk-only" onClick={() => go('pricing')}>
            {T(de, 'Get FinTax', 'FinTax holen')} <ArrowRight size={16} />
          </button>
          <button type="button" className="fx-btn fx-btn-ghost fx-mobile-only" onClick={() => setMenu((m) => !m)} aria-label="menu" style={{ padding: 10 }}>
            {menu ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
        {menu && (
          <div className="fx-wrap fx-mobile-only" style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: '6px 22px 16px', alignItems: 'stretch' }}>
            <a href="#features" onClick={(e) => (e.preventDefault(), go('features'))}>{T(de, 'Features', 'Funktionen')}</a>
            <a href="#how" onClick={(e) => (e.preventDefault(), go('how'))}>{T(de, 'How it works', 'So funktioniert es')}</a>
            <a href="#pricing" onClick={(e) => (e.preventDefault(), go('pricing'))}>{T(de, 'Pricing', 'Preise')}</a>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="fx-btn fx-btn-ghost" style={{ flex: 1, justifyContent: 'center' }} onClick={() => onLangChange(de ? 'en' : 'de')}>
                {de ? 'English' : 'Deutsch'}
              </button>
              <button type="button" className="fx-btn fx-btn-primary" style={{ flex: 1, justifyContent: 'center' }} onClick={onLogin}>
                {T(de, 'Log in', 'Anmelden')}
              </button>
            </div>
          </div>
        )}
      </header>

      {/* HERO */}
      <section className="fx-hero">
        <div className="fx-wrap fx-hero-grid" style={{ display: 'grid', gridTemplateColumns: '1.05fr 0.95fr', gap: 40, alignItems: 'center', padding: '64px 22px 72px' }}>
          <div>
            <span className="fx-chip" style={{ background: '#e6f4f2', color: TEAL }}>
              <Sparkles size={14} /> {T(de, 'For tax offices in Germany', 'Für Steuerkanzleien in Deutschland')}
            </span>
            <h1 className="fx-h1">
              {T(de, 'From client upload to ', 'Vom Mandanten-Upload zur ')}
              <span style={{ color: TEAL }}>{T(de, 'Agenda booking', 'Agenda-Buchung')}</span>
            </h1>
            <p className="fx-lead" style={{ maxWidth: 560 }}>
              {T(
                de,
                'Your clients upload bank statements and receipts in the app. FinTax reads them with OCR and local AI, books them with SKR03 rules and creates the DATEV EXTF CSV for Agenda.',
                'Ihre Mandanten laden Kontoauszüge und Belege in der App hoch. FinTax liest sie mit OCR und lokaler KI, bucht nach SKR03-Regeln und erstellt die DATEV-EXTF-CSV für Agenda.'
              )}
            </p>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 22 }}>
              <button type="button" className="fx-btn fx-btn-primary" onClick={() => go('pricing')}>
                {T(de, 'See plans', 'Tarife ansehen')} <ArrowRight size={16} />
              </button>
              <button type="button" className="fx-btn fx-btn-ghost" onClick={() => go('how')}>
                {T(de, 'How it works', 'So funktioniert es')}
              </button>
            </div>
            <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', marginTop: 26, color: '#475569', fontSize: 13.5, fontWeight: 700 }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Lock size={15} color={TEAL} /> {T(de, 'Server in Frankfurt (GDPR)', 'Server in Frankfurt (DSGVO)')}</span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><FileSpreadsheet size={15} color={TEAL} /> SKR03 · DATEV EXTF</span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Smartphone size={15} color={TEAL} /> {T(de, 'Web + Android app', 'Web + Android-App')}</span>
            </div>
          </div>

          {/* product visual: the month at a glance */}
          <div style={{ position: 'relative' }}>
            <div className="fx-card" style={{ padding: 18, borderRadius: 22, boxShadow: '0 30px 60px -32px rgba(15,23,42,.45)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
                <div className="fx-ic" style={{ background: `linear-gradient(135deg, #10b981, #047857)`, width: 38, height: 38 }}><Landmark size={18} /></div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 900 }}>{T(de, 'Bank · March', 'Bank · März')}</div>
                  <div style={{ fontSize: 12.5, color: '#64748b' }}>{T(de, '42 lines · 38 booked · 4 to review', '42 Zeilen · 38 gebucht · 4 prüfen')}</div>
                </div>
                <span className="fx-chip" style={{ background: '#ecfdf5', color: '#047857' }}><CircleCheck size={13} /> 90 %</span>
              </div>
              {[
                { d: '25.03', t: 'ESSO STATION', a: '-25,06', k: '4530 · BU 9', ok: true },
                { d: '21.03', t: 'SB-EINZAHLUNG', a: '+1.035,00', k: '1360', ok: true },
                { d: '19.03', t: 'PHOTOGRID.INC', a: '-7,96', k: T(de, 'review', 'prüfen'), ok: false },
                { d: '14.03', t: 'TELEKOM', a: '-59,90', k: '4920 · BU 9', ok: true },
              ].map((r) => (
                <div key={r.t} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 4px', borderTop: '1px solid #f1f5f9', fontSize: 13.5 }}>
                  <span style={{ color: '#94a3b8', width: 42 }}>{r.d}</span>
                  <span style={{ flex: 1, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.t}</span>
                  <span style={{ fontWeight: 800, color: r.a.startsWith('+') ? '#047857' : '#0f172a', fontVariantNumeric: 'tabular-nums' }}>{r.a}</span>
                  <span style={{ fontSize: 11.5, fontWeight: 800, padding: '3px 8px', borderRadius: 999, background: r.ok ? '#eff6ff' : '#fff7ed', color: r.ok ? '#1d4ed8' : '#b45309', minWidth: 74, textAlign: 'center' }}>{r.k}</span>
                </div>
              ))}
              <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
                <span className="fx-btn fx-btn-primary" style={{ flex: 1, justifyContent: 'center', padding: '10px 12px', cursor: 'default' }}>
                  <FileSpreadsheet size={16} /> EXTF CSV
                </span>
              </div>
            </div>
            <div className="fx-card fx-desk-only" style={{ position: 'absolute', left: -22, bottom: -46, padding: '12px 14px', display: 'flex', alignItems: 'center', gap: 10, borderRadius: 16, boxShadow: '0 20px 40px -24px rgba(15,23,42,.45)' }}>
              <div className="fx-ic" style={{ background: 'linear-gradient(135deg, #8b5cf6, #6d28d9)', width: 34, height: 34 }}><Sparkles size={16} /></div>
              <div style={{ fontSize: 12.5 }}>
                <div style={{ fontWeight: 900 }}>{T(de, 'Receipt read by AI', 'Beleg per KI gelesen')}</div>
                <div style={{ color: '#64748b' }}>17,10 € · 19 % · Aral</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* FEATURES */}
      <section id="features" className="fx-sec">
        <div className="fx-wrap">
          <div className="fx-eyebrow">{T(de, 'Features', 'Funktionen')}</div>
          <h2 className="fx-h2">{T(de, 'Everything a tax office needs – in one place', 'Alles, was eine Kanzlei braucht – an einem Ort')}</h2>
          <p className="fx-lead" style={{ maxWidth: 680, marginBottom: 28 }}>
            {T(de, 'For you and your staff in the admin portal, for your clients in the web portal and the app.', 'Für Sie und Ihre Mitarbeiter im Admin-Portal, für Ihre Mandanten im Webportal und in der App.')}
          </p>
          <div className="fx-grid3">
            {features.map((f) => (
              <div key={f.t} className="fx-card">
                <div className="fx-ic" style={{ background: `linear-gradient(135deg, ${f.from}, ${f.to})` }}>{f.icon}</div>
                <div style={{ fontWeight: 900, fontSize: 16.5, margin: '14px 0 6px' }}>{f.t}</div>
                <div style={{ color: '#475569', fontSize: 14.5, lineHeight: 1.55 }}>{f.d}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* HOW IT WORKS */}
      <section id="how" className="fx-sec" style={{ background: '#f7fafc', borderTop: '1px solid #eef2f6', borderBottom: '1px solid #eef2f6' }}>
        <div className="fx-wrap fx-hero-grid" style={{ display: 'grid', gridTemplateColumns: '0.9fr 1.1fr', gap: 40, alignItems: 'start' }}>
          <div>
            <div className="fx-eyebrow">{T(de, 'How it works', 'So funktioniert es')}</div>
            <h2 className="fx-h2">{T(de, 'AI reads. Rules book. You decide.', 'KI liest. Regeln buchen. Sie entscheiden.')}</h2>
            <p className="fx-lead">
              {T(
                de,
                'The AI helps to read documents. Accounts are set by clear rules, so every booking has a reason you can show the tax office (GoBD). What is not certain goes to you.',
                'Die KI hilft beim Lesen. Konten werden nach klaren Regeln gesetzt – jede Buchung hat eine Begründung, die Sie dem Finanzamt zeigen können (GoBD). Was nicht sicher ist, geht an Sie.'
              )}
            </p>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            {steps.map((s, i) => (
              <div key={s.t} className="fx-step">
                <div className="fx-num">{i + 1}</div>
                <div>
                  <div style={{ fontWeight: 900, fontSize: 16.5 }}>{s.t}</div>
                  <div style={{ color: '#475569', fontSize: 14.5, lineHeight: 1.55 }}>{s.d}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* PRICING */}
      <section id="pricing" className="fx-sec">
        <div className="fx-wrap">
          <div style={{ textAlign: 'center' }}>
            <div className="fx-eyebrow">{T(de, 'Pricing', 'Preise')}</div>
            <h2 className="fx-h2">{T(de, 'Choose your plan', 'Wählen Sie Ihren Tarif')}</h2>
            <p className="fx-lead">{T(de, 'Prices plus VAT. Start right away after checkout.', 'Preise zzgl. USt. Sofort nach dem Checkout loslegen.')}</p>
            <div className="fx-toggle" style={{ margin: '16px 0 28px' }}>
              <button type="button" className={!yearly ? 'on' : ''} onClick={() => setYearly(false)}>{T(de, 'Monthly', 'Monatlich')}</button>
              <button type="button" className={yearly ? 'on' : ''} onClick={() => setYearly(true)}>
                {T(de, 'Yearly', 'Jährlich')} {yearlySaving > 0 && <span style={{ color: '#047857', marginLeft: 4 }}>−{yearlySaving} %</span>}
              </button>
            </div>
          </div>
          {plans.length === 0 ? (
            <div style={{ textAlign: 'center', color: '#64748b' }}>{T(de, 'Loading plans …', 'Tarife werden geladen …')}</div>
          ) : (
            <div className="fx-grid3" style={{ alignItems: 'stretch' }}>
              {plans.map((p) => {
                const price = yearly ? p.price_yearly : p.price_monthly;
                const feats = de ? p.features_de : p.features_en;
                return (
                  <div key={p.id} className={`fx-price${p.highlight ? ' hl' : ''}`}>
                    {p.highlight && (
                      <span className="fx-chip" style={{ position: 'absolute', top: -13, left: 24, background: TEAL, color: '#fff' }}>
                        {T(de, 'Most popular', 'Am beliebtesten')}
                      </span>
                    )}
                    <div>
                      <div style={{ fontWeight: 900, fontSize: 20 }}>{p.name}</div>
                      <div style={{ color: '#64748b', fontSize: 14 }}>{de ? p.tagline_de : p.tagline_en}</div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
                      <span style={{ fontSize: 40, fontWeight: 900, letterSpacing: '-0.02em' }}>{fmt(price, de, currency)}</span>
                      <span style={{ color: '#64748b', fontWeight: 700 }}>/ {yearly ? T(de, 'year', 'Jahr') : T(de, 'month', 'Monat')}</span>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 9, flex: 1 }}>
                      {feats.map((f) => (
                        <div key={f} style={{ display: 'flex', gap: 9, alignItems: 'flex-start', fontSize: 14.5 }}>
                          <Check size={17} color={TEAL} style={{ flexShrink: 0, marginTop: 2 }} /> {f}
                        </div>
                      ))}
                    </div>
                    <button type="button" className={`fx-btn ${p.highlight ? 'fx-btn-primary' : 'fx-btn-ghost'}`} style={{ justifyContent: 'center' }} onClick={() => setBuy(p)}>
                      {T(de, 'Buy', 'Kaufen')} {p.name} <ArrowRight size={16} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="fx-sec" style={{ background: '#f7fafc', borderTop: '1px solid #eef2f6' }}>
        <div className="fx-wrap" style={{ maxWidth: 820 }}>
          <div className="fx-eyebrow" style={{ textAlign: 'center' }}>FAQ</div>
          <h2 className="fx-h2" style={{ textAlign: 'center', marginBottom: 24 }}>{T(de, 'Questions', 'Fragen')}</h2>
          <div className="fx-faq" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {faqs.map((f) => (
              <details key={f.q}>
                <summary>{f.q}</summary>
                <div style={{ color: '#475569', marginTop: 8, lineHeight: 1.55 }}>{f.a}</div>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* CTA + FOOTER */}
      <section className="fx-sec" style={{ paddingTop: 56, paddingBottom: 56 }}>
        <div className="fx-wrap">
          <div style={{ borderRadius: 26, padding: '38px 30px', background: `linear-gradient(135deg, ${TEAL}, ${TEAL_D})`, color: '#fff', display: 'flex', alignItems: 'center', gap: 20, flexWrap: 'wrap' }}>
            <div style={{ flex: 1, minWidth: 260 }}>
              <div style={{ fontWeight: 900, fontSize: 26 }}>{T(de, 'Ready for less paperwork?', 'Bereit für weniger Papierkram?')}</div>
              <div style={{ opacity: 0.85, marginTop: 6 }}>{T(de, 'Choose a plan and start with your first clients today.', 'Tarif wählen und heute mit den ersten Mandanten starten.')}</div>
            </div>
            <button type="button" className="fx-btn" style={{ background: '#fff', color: TEAL }} onClick={() => go('pricing')}>
              {T(de, 'See plans', 'Tarife ansehen')} <ArrowRight size={16} />
            </button>
          </div>
        </div>
      </section>
      <footer style={{ borderTop: '1px solid #eef2f6', padding: '22px 0 30px', color: '#64748b', fontSize: 13.5 }}>
        <div className="fx-wrap" style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
          <img src={fintaxLogo} alt="FinTax" style={{ height: 30, borderRadius: 6 }} />
          <span>© {new Date().getFullYear()} FinTax Consulting</span>
          <div style={{ flex: 1 }} />
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Lock size={14} /> {T(de, 'Hosted in Frankfurt (GDPR)', 'Gehostet in Frankfurt (DSGVO)')}</span>
          <button type="button" onClick={onLogin} style={{ border: 'none', background: 'none', color: TEAL, fontWeight: 800, cursor: 'pointer' }}>
            {T(de, 'Log in', 'Anmelden')}
          </button>
        </div>
      </footer>

      {buy && <Checkout de={de} plan={buy} yearly={yearly} currency={currency} onClose={() => setBuy(null)} onDone={onLogin} />}
    </div>
  );
}

/** Buy FinTax: 1 account → 2 (test) payment → 3 done → login */
function Checkout({ de, plan, yearly: initialYearly, currency, onClose, onDone }: { de: boolean; plan: Plan; yearly: boolean; currency: string; onClose: () => void; onDone: () => void }) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [yearly, setYearly] = useState(initialYearly);
  const [f, setF] = useState({ name: '', company: '', email: '', phone: '', password: '', password2: '', terms: false });
  const [method, setMethod] = useState<'card' | 'sepa' | 'paypal'>('card');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<any>(null);
  const price = yearly ? plan.price_yearly : plan.price_monthly;
  const vat = Math.round(price * 0.19 * 100) / 100;

  const next = () => {
    setErr('');
    if (!f.name.trim() || !f.company.trim()) return setErr(T(de, 'Please enter your name and company.', 'Bitte Name und Kanzlei eintragen.'));
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email.trim())) return setErr(T(de, 'Please enter a valid email.', 'Bitte eine gültige E-Mail eintragen.'));
    if (f.password.length < 8) return setErr(T(de, 'Password: at least 8 characters.', 'Passwort: mindestens 8 Zeichen.'));
    if (f.password !== f.password2) return setErr(T(de, 'The passwords do not match.', 'Die Passwörter stimmen nicht überein.'));
    if (!f.terms) return setErr(T(de, 'Please accept the terms and the privacy policy.', 'Bitte AGB und Datenschutz akzeptieren.'));
    setStep(2);
  };

  const pay = async () => {
    setErr('');
    setBusy(true);
    try {
      const r = await fetch(`${API}/public/signup-checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          plan_id: plan.id,
          billing: yearly ? 'yearly' : 'monthly',
          name: f.name.trim(),
          company: f.company.trim(),
          email: f.email.trim(),
          phone: f.phone.trim(),
          password: f.password,
          payment_method: method,
          accept_terms: true,
        }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j?.ok) {
        setErr(j?.error || T(de, 'The purchase could not be completed.', 'Der Kauf konnte nicht abgeschlossen werden.'));
        return;
      }
      setResult(j);
      setStep(3);
    } catch {
      setErr(T(de, 'No connection to the server.', 'Keine Verbindung zum Server.'));
    } finally {
      setBusy(false);
    }
  };

  const toLogin = () => {
    try {
      sessionStorage.setItem('fintax_login_prefill', String(result?.email || f.email.trim()));
      sessionStorage.setItem(
        'fintax_bought_notice',
        T(de, `Welcome to FinTax ${plan.name}! Log in with your password to open your dashboard.`, `Willkommen bei FinTax ${plan.name}! Melden Sie sich mit Ihrem Passwort an, um Ihr Dashboard zu öffnen.`)
      );
    } catch {
      /* storage not available */
    }
    onDone();
  };

  const set = (k: keyof typeof f, v: any) => setF((x) => ({ ...x, [k]: v }));
  const label = (t: string, el: ReactNode) => (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 700, color: '#475569' }}>
      {t}
      {el}
    </label>
  );

  return (
    <div className="fx-modal-bg" onClick={(e) => e.target === e.currentTarget && step !== 3 && !busy && onClose()}>
      <div className="fx-modal" role="dialog" aria-modal="true">
        {/* head */}
        <div style={{ padding: '18px 22px', borderBottom: '1px solid #eef2f6', display: 'flex', alignItems: 'center', gap: 12 }}>
          <div className="fx-ic" style={{ background: `linear-gradient(135deg, ${TEAL}, ${TEAL_D})`, width: 40, height: 40 }}><Building size={19} /></div>
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 900, fontSize: 17 }}>FinTax {plan.name}</div>
            <div style={{ fontSize: 13, color: '#64748b' }}>
              {fmt(price, de, currency)} / {yearly ? T(de, 'year', 'Jahr') : T(de, 'month', 'Monat')} {T(de, 'plus VAT', 'zzgl. USt')}
            </div>
          </div>
          {step !== 3 && (
            <button type="button" onClick={onClose} disabled={busy} aria-label="close" style={{ border: 'none', background: '#f1f5f9', borderRadius: 10, padding: 8, cursor: 'pointer' }}>
              <X size={18} />
            </button>
          )}
        </div>
        {/* steps */}
        <div style={{ display: 'flex', gap: 8, padding: '14px 22px 0' }}>
          {[T(de, 'Account', 'Konto'), T(de, 'Payment', 'Zahlung'), T(de, 'Done', 'Fertig')].map((s, i) => (
            <div key={s} style={{ flex: 1 }}>
              <div style={{ height: 5, borderRadius: 99, background: step > i ? TEAL : '#e2e8f0' }} />
              <div style={{ fontSize: 12, fontWeight: 800, marginTop: 6, color: step > i ? TEAL : '#94a3b8' }}>{i + 1}. {s}</div>
            </div>
          ))}
        </div>

        <div style={{ padding: 22, display: 'flex', flexDirection: 'column', gap: 12 }}>
          {step === 1 && (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
                {label(T(de, 'Your name', 'Ihr Name'), <input className="fx-input" value={f.name} onChange={(e) => set('name', e.target.value)} autoComplete="name" />)}
                {label(T(de, 'Tax office / company', 'Kanzlei / Firma'), <input className="fx-input" value={f.company} onChange={(e) => set('company', e.target.value)} autoComplete="organization" />)}
                {label('E-Mail', <input className="fx-input" type="email" value={f.email} onChange={(e) => set('email', e.target.value)} autoComplete="email" />)}
                {label(T(de, 'Phone (optional)', 'Telefon (optional)'), <input className="fx-input" value={f.phone} onChange={(e) => set('phone', e.target.value)} autoComplete="tel" />)}
                {label(T(de, 'Password (min. 8)', 'Passwort (min. 8)'), <input className="fx-input" type="password" value={f.password} onChange={(e) => set('password', e.target.value)} autoComplete="new-password" />)}
                {label(T(de, 'Repeat password', 'Passwort wiederholen'), <input className="fx-input" type="password" value={f.password2} onChange={(e) => set('password2', e.target.value)} autoComplete="new-password" />)}
              </div>
              <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: 13.5, color: '#475569' }}>
                <input type="checkbox" checked={f.terms} onChange={(e) => set('terms', e.target.checked)} style={{ marginTop: 3 }} />
                {T(de, 'I accept the terms of use and the privacy policy.', 'Ich akzeptiere die Nutzungsbedingungen und die Datenschutzerklärung.')}
              </label>
            </>
          )}

          {step === 2 && (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: '#fffbeb', border: '1px solid #fde68a', color: '#92400e', borderRadius: 12, padding: '10px 12px', fontSize: 13.5, fontWeight: 700 }}>
                <ShieldCheck size={16} /> {T(de, 'Test payment – no money is charged and no card data is needed.', 'Testzahlung – es wird nichts abgebucht, keine Kartendaten nötig.')}
              </div>
              <div className="fx-toggle" style={{ alignSelf: 'flex-start' }}>
                <button type="button" className={!yearly ? 'on' : ''} onClick={() => setYearly(false)}>{T(de, 'Monthly', 'Monatlich')}</button>
                <button type="button" className={yearly ? 'on' : ''} onClick={() => setYearly(true)}>{T(de, 'Yearly', 'Jährlich')}</button>
              </div>
              <div style={{ border: '1px solid #e8edf3', borderRadius: 14, padding: 14, display: 'flex', flexDirection: 'column', gap: 8, fontSize: 14.5 }}>
                <div style={{ display: 'flex' }}><span style={{ flex: 1 }}>FinTax {plan.name} ({yearly ? T(de, '12 months', '12 Monate') : T(de, '1 month', '1 Monat')})</span><b>{fmt(price, de, currency)}</b></div>
                <div style={{ display: 'flex', color: '#64748b' }}><span style={{ flex: 1 }}>{T(de, 'VAT 19 %', 'USt 19 %')}</span><span>{fmt(vat, de, currency)}</span></div>
                <div style={{ display: 'flex', borderTop: '1px solid #eef2f6', paddingTop: 8, fontWeight: 900 }}><span style={{ flex: 1 }}>{T(de, 'Total', 'Gesamt')}</span><span>{fmt(price + vat, de, currency)}</span></div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                {([
                  ['card', T(de, 'Card', 'Karte'), <CreditCard size={17} key="c" />],
                  ['sepa', 'SEPA', <Landmark size={17} key="s" />],
                  ['paypal', 'PayPal', <Wallet size={17} key="p" />],
                ] as const).map(([k, t, ic]) => (
                  <div key={k} role="radio" aria-checked={method === k} tabIndex={0} className={`fx-pay-opt${method === k ? ' on' : ''}`} onClick={() => setMethod(k)} onKeyDown={(e) => e.key === 'Enter' && setMethod(k)}>
                    {ic} {t}
                  </div>
                ))}
              </div>
              <div style={{ fontSize: 12.5, color: '#64748b', display: 'flex', alignItems: 'center', gap: 6 }}>
                <Mail size={13} /> {T(de, 'Account', 'Konto')}: {f.email} · {f.company}
              </div>
            </>
          )}

          {step === 3 && result && (
            <div style={{ textAlign: 'center', padding: '6px 0' }}>
              <div style={{ display: 'inline-grid', placeItems: 'center', width: 64, height: 64, borderRadius: 20, background: '#ecfdf5', color: '#047857' }}>
                <CircleCheck size={34} />
              </div>
              <div style={{ fontWeight: 900, fontSize: 21, marginTop: 12 }}>{T(de, 'Payment complete', 'Zahlung abgeschlossen')}</div>
              <div style={{ color: '#475569', marginTop: 6 }}>
                {T(de, 'Your FinTax account is ready.', 'Ihr FinTax-Konto ist bereit.')}
              </div>
              <div style={{ border: '1px solid #e8edf3', borderRadius: 14, padding: 14, marginTop: 14, textAlign: 'left', fontSize: 14, display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex' }}><span style={{ flex: 1, color: '#64748b' }}>{T(de, 'Plan', 'Tarif')}</span><b>FinTax {result.subscription?.plan_name} ({result.subscription?.billing === 'yearly' ? T(de, 'yearly', 'jährlich') : T(de, 'monthly', 'monatlich')})</b></div>
                <div style={{ display: 'flex' }}><span style={{ flex: 1, color: '#64748b' }}>{T(de, 'Valid until', 'Gültig bis')}</span><b><CalendarDays size={14} style={{ verticalAlign: -2 }} /> {new Date(result.subscription?.expires_at).toLocaleDateString(de ? 'de-DE' : 'en-GB')}</b></div>
                <div style={{ display: 'flex' }}><span style={{ flex: 1, color: '#64748b' }}>{T(de, 'Reference', 'Referenz')}</span><span style={{ fontFamily: 'monospace' }}>{result.subscription?.reference}</span></div>
                <div style={{ display: 'flex' }}><span style={{ flex: 1, color: '#64748b' }}>Login</span><span>{result.email}</span></div>
              </div>
            </div>
          )}

          {err && <div style={{ background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', borderRadius: 12, padding: '10px 12px', fontSize: 13.5, fontWeight: 700 }}>{err}</div>}

          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 4 }}>
            {step === 2 && (
              <button type="button" className="fx-btn fx-btn-ghost" onClick={() => setStep(1)} disabled={busy}>
                {T(de, 'Back', 'Zurück')}
              </button>
            )}
            {step === 1 && (
              <button type="button" className="fx-btn fx-btn-primary" onClick={next}>
                {T(de, 'Continue to payment', 'Weiter zur Zahlung')} <ArrowRight size={16} />
              </button>
            )}
            {step === 2 && (
              <button type="button" className="fx-btn fx-btn-primary" onClick={pay} disabled={busy} style={{ opacity: busy ? 0.7 : 1 }}>
                <Lock size={15} /> {busy ? T(de, 'Processing …', 'Wird verarbeitet …') : `${T(de, 'Pay', 'Bezahlen')} ${fmt(price + vat, de, currency)} (${T(de, 'test', 'Test')})`}
              </button>
            )}
            {step === 3 && (
              <button type="button" className="fx-btn fx-btn-primary" onClick={toLogin} style={{ width: '100%', justifyContent: 'center' }}>
                <FileText size={16} /> {T(de, 'Go to my dashboard', 'Zu meinem Dashboard')} <ArrowRight size={16} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
