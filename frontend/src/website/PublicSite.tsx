/**
 * Public FinTax website (shown at fintax.westpointtrading.com when nobody is logged in).
 * Dark 3D hero (mouse-tilt scene, particle network, floating cards), scroll reveals, tilt cards,
 * animated pipeline and pricing. Plans come from /api/public/plans.
 * Buying creates a new admin (tax office) + subscription; the super admin sees it under "Subscriptions".
 * Payment is a TEST checkout for now: nothing is charged and no card data is asked for.
 * All motion is switched off for visitors who ask for reduced motion.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent, ReactNode } from 'react';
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
  Upload,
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
const NEON = '#2dd4bf';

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

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

const CSS = `
.fx-site { font-family: inherit; color: #0f172a; background: #ffffff; min-height: 100vh; overflow-x: hidden; }
.fx-wrap { max-width: 1180px; margin: 0 auto; padding: 0 22px; }

/* nav: glass over the dark hero, white after scrolling */
.fx-nav { position: fixed; top: 0; left: 0; right: 0; z-index: 40; transition: background .3s ease, border-color .3s ease, box-shadow .3s ease; border-bottom: 1px solid transparent; }
.fx-nav.dark { background: rgba(3, 22, 24, .35); backdrop-filter: blur(12px); }
.fx-nav.light { background: rgba(255,255,255,.9); backdrop-filter: blur(12px); border-color: #eef2f6; box-shadow: 0 6px 24px -18px rgba(15,23,42,.4); }
.fx-nav a { text-decoration: none; font-weight: 700; font-size: 14.5px; transition: color .2s ease; }
.fx-nav.dark a { color: #cbe7e4; } .fx-nav.dark a:hover { color: #fff; }
.fx-nav.light a { color: #334155; } .fx-nav.light a:hover { color: ${TEAL}; }

.fx-btn { display: inline-flex; align-items: center; gap: 8px; border-radius: 12px; padding: 11px 18px; font-weight: 800; font-size: 14.5px; cursor: pointer; border: 1px solid transparent; transition: transform .18s ease, box-shadow .18s ease, background .18s ease, color .18s ease; text-decoration: none; font-family: inherit; }
.fx-btn:hover { transform: translateY(-2px); }
.fx-btn-primary { background: ${TEAL}; color: #fff; box-shadow: 0 10px 24px -12px ${TEAL}; }
.fx-btn-primary:hover { background: ${TEAL_D}; box-shadow: 0 16px 30px -14px ${TEAL}; }
.fx-btn-ghost { background: #fff; color: #0f172a; border-color: #e2e8f0; }
.fx-btn-ghost:hover { border-color: #cbd5e1; }
.fx-btn-neon { background: linear-gradient(135deg, ${NEON}, #0ea5e9); color: #032326; box-shadow: 0 0 0 1px rgba(45,212,191,.4), 0 14px 34px -12px rgba(45,212,191,.8); }
.fx-btn-neon:hover { box-shadow: 0 0 0 1px rgba(45,212,191,.6), 0 18px 40px -10px rgba(45,212,191,.95); }
.fx-btn-glass { background: rgba(255,255,255,.06); color: #e6fffb; border-color: rgba(255,255,255,.18); backdrop-filter: blur(6px); }
.fx-btn-glass:hover { background: rgba(255,255,255,.12); }

/* hero */
.fx-hero { position: relative; overflow: hidden; color: #e6fffb; background: radial-gradient(1200px 700px at 75% 10%, #0d4a4f 0%, #062a2d 45%, #03171a 100%); padding-top: 68px; }
/* particle canvas always fills its box (never its own pixel size, which would make it grow) */
.fx-site canvas.fx-particles { position: absolute; inset: 0; width: 100%; height: 100%; display: block; pointer-events: none; }
.fx-blob { position: absolute; border-radius: 50%; filter: blur(70px); opacity: .55; pointer-events: none; animation: fxBlob 18s ease-in-out infinite alternate; }
@keyframes fxBlob { 0% { transform: translate(0,0) scale(1); } 50% { transform: translate(60px,-40px) scale(1.15); } 100% { transform: translate(-40px,30px) scale(.95); } }
.fx-floor { position: absolute; left: -20%; right: -20%; bottom: -1px; height: 260px; background-image: linear-gradient(rgba(45,212,191,.18) 1px, transparent 1px), linear-gradient(90deg, rgba(45,212,191,.18) 1px, transparent 1px); background-size: 46px 46px; transform: perspective(500px) rotateX(62deg); transform-origin: bottom; mask-image: linear-gradient(to top, #000 10%, transparent 90%); -webkit-mask-image: linear-gradient(to top, #000 10%, transparent 90%); animation: fxFloor 6s linear infinite; pointer-events: none; }
@keyframes fxFloor { from { background-position: 0 0; } to { background-position: 0 46px; } }
.fx-chip { display: inline-flex; align-items: center; gap: 6px; padding: 6px 12px; border-radius: 999px; font-size: 12.5px; font-weight: 800; }
.fx-h1 { font-size: clamp(36px, 5.4vw, 62px); line-height: 1.03; letter-spacing: -0.025em; font-weight: 900; margin: 18px 0 16px; }
.fx-grad { background: linear-gradient(90deg, ${NEON}, #7dd3fc, ${NEON}); background-size: 200% 100%; -webkit-background-clip: text; background-clip: text; color: transparent; animation: fxShine 6s linear infinite; }
@keyframes fxShine { to { background-position: 200% 0; } }
.fx-h2 { font-size: clamp(27px, 3.6vw, 42px); line-height: 1.1; letter-spacing: -0.02em; font-weight: 900; margin: 8px 0 12px; }
.fx-lead { font-size: 17.5px; line-height: 1.6; color: #475569; }
.fx-hero .fx-lead { color: #a7d8d3; }

/* 3D scene */
.fx-scene { perspective: 1400px; height: 470px; position: relative; }
.fx-stage { position: absolute; inset: 0; transform-style: preserve-3d; transition: transform .25s ease-out; }
.fx-panel { position: absolute; transform-style: preserve-3d; border-radius: 20px; }
.fx-glass { background: linear-gradient(160deg, rgba(255,255,255,.14), rgba(255,255,255,.04)); border: 1px solid rgba(255,255,255,.16); backdrop-filter: blur(10px); box-shadow: 0 40px 80px -30px rgba(0,0,0,.6), inset 0 1px 0 rgba(255,255,255,.15); color: #e6fffb; }
.fx-float { animation: fxFloat 6s ease-in-out infinite; }
@keyframes fxFloat { 0%,100% { translate: 0 0; } 50% { translate: 0 -12px; } }
.fx-scan { position: absolute; left: 0; right: 0; height: 2px; background: linear-gradient(90deg, transparent, ${NEON}, transparent); box-shadow: 0 0 18px ${NEON}; animation: fxScan 3.2s ease-in-out infinite; }
@keyframes fxScan { 0% { top: 12%; opacity: 0; } 15% { opacity: 1; } 85% { opacity: 1; } 100% { top: 88%; opacity: 0; } }
.fx-row-in { animation: fxRowIn .6s ease both; }
@keyframes fxRowIn { from { opacity: 0; transform: translateX(-10px); } to { opacity: 1; transform: none; } }
.fx-pulse { animation: fxPulse 2.4s ease-in-out infinite; }
@keyframes fxPulse { 0%,100% { box-shadow: 0 0 0 0 rgba(45,212,191,.5); } 50% { box-shadow: 0 0 0 10px rgba(45,212,191,0); } }

/* marquee */
.fx-marquee { overflow: hidden; border-top: 1px solid rgba(255,255,255,.08); border-bottom: 1px solid #eef2f6; background: #03171a; }
.fx-track { display: flex; gap: 14px; width: max-content; padding: 14px 0; animation: fxMarq 38s linear infinite; }
.fx-marquee:hover .fx-track { animation-play-state: paused; }
@keyframes fxMarq { to { transform: translateX(-50%); } }

/* reveal on scroll */
.rv { opacity: 0; transform: translateY(26px) scale(.98); transition: opacity .7s ease, transform .7s cubic-bezier(.2,.7,.2,1); }
.rv.in { opacity: 1; transform: none; }

/* tilt cards with cursor spotlight */
.fx-grid3 { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 18px; }
.fx-tilt { position: relative; background: #fff; border: 1px solid #e8edf3; border-radius: 20px; padding: 22px; transform-style: preserve-3d; transition: transform .2s ease-out, box-shadow .25s ease, border-color .25s ease; will-change: transform; }
.fx-tilt::before { content: ''; position: absolute; inset: 0; border-radius: inherit; background: radial-gradient(420px circle at var(--mx, 50%) var(--my, 50%), rgba(45,212,191,.16), transparent 45%); opacity: 0; transition: opacity .25s ease; pointer-events: none; }
.fx-tilt:hover { box-shadow: 0 30px 50px -30px rgba(15,23,42,.45); border-color: #cfe7e4; }
.fx-tilt:hover::before { opacity: 1; }
.fx-tilt > * { transform: translateZ(28px); }
.fx-ic { width: 46px; height: 46px; border-radius: 14px; display: grid; place-items: center; color: #fff; box-shadow: 0 12px 22px -12px rgba(15,23,42,.6); }

.fx-sec { padding: 96px 0; position: relative; }
.fx-eyebrow { color: ${TEAL}; font-weight: 900; font-size: 13px; letter-spacing: .14em; text-transform: uppercase; }

/* pipeline */
.fx-pipe { position: relative; display: grid; grid-template-columns: repeat(5, 1fr); gap: 16px; margin-top: 40px; }
.fx-pipe-line { position: absolute; top: 30px; left: 8%; right: 8%; height: 3px; background: #dbe7ea; border-radius: 99px; overflow: hidden; }
.fx-pipe-line::after { content: ''; position: absolute; top: 0; bottom: 0; width: 22%; background: linear-gradient(90deg, transparent, ${NEON}, transparent); animation: fxFlow 3.6s linear infinite; }
@keyframes fxFlow { from { left: -22%; } to { left: 100%; } }
.fx-node { width: 60px; height: 60px; border-radius: 18px; background: #fff; border: 1px solid #dbe7ea; display: grid; place-items: center; color: ${TEAL}; position: relative; z-index: 1; margin: 0 auto 14px; box-shadow: 0 14px 28px -18px rgba(15,23,42,.45); animation: fxNode 3.6s ease-in-out infinite; }
@keyframes fxNode { 0%, 100% { border-color: #dbe7ea; } 50% { border-color: ${NEON}; box-shadow: 0 0 0 6px rgba(45,212,191,.12), 0 14px 28px -18px rgba(15,23,42,.45); } }

/* pricing */
.fx-price { border-radius: 24px; padding: 26px; border: 1px solid #e8edf3; background: #fff; display: flex; flex-direction: column; gap: 14px; position: relative; transition: transform .25s ease, box-shadow .25s ease; }
.fx-price:hover { transform: translateY(-6px); box-shadow: 0 30px 60px -34px rgba(15,23,42,.45); }
.fx-price.hl { border: none; background: linear-gradient(#fff, #fff) padding-box, conic-gradient(from var(--ang, 0deg), ${NEON}, #0ea5e9, ${TEAL}, ${NEON}) border-box; border: 2px solid transparent; animation: fxSpin 6s linear infinite; box-shadow: 0 30px 60px -32px rgba(15,82,87,.7); }
@property --ang { syntax: '<angle>'; inherits: false; initial-value: 0deg; }
@keyframes fxSpin { to { --ang: 360deg; } }
.fx-toggle { display: inline-flex; background: #f1f5f9; border: 1px solid #e2e8f0; border-radius: 14px; padding: 5px; }
.fx-toggle button { border: none; background: transparent; padding: 9px 16px; border-radius: 10px; font-weight: 800; color: #64748b; cursor: pointer; font-size: 14px; font-family: inherit; }
.fx-toggle button.on { background: #fff; color: #0f172a; box-shadow: 0 1px 3px rgba(15,23,42,.1); }
.fx-faq details { border: 1px solid #e8edf3; border-radius: 16px; padding: 16px 20px; background: #fff; transition: box-shadow .2s ease; }
.fx-faq details[open] { box-shadow: 0 16px 30px -24px rgba(15,23,42,.4); }
.fx-faq summary { cursor: pointer; font-weight: 800; list-style: none; display: flex; justify-content: space-between; gap: 10px; }
.fx-faq summary::-webkit-details-marker { display: none; }
.fx-faq summary::after { content: '+'; color: ${TEAL}; font-weight: 900; transition: transform .2s ease; }
.fx-faq details[open] summary::after { transform: rotate(45deg); }

/* checkout */
.fx-input { width: 100%; box-sizing: border-box; border: 1px solid #dbe3ec; border-radius: 12px; padding: 11px 13px; font-size: 14.5px; font-family: inherit; outline: none; background: #fff; }
.fx-input:focus { border-color: ${TEAL}; box-shadow: 0 0 0 3px #0f525722; }
.fx-modal-bg { position: fixed; inset: 0; background: rgba(3,23,26,.6); backdrop-filter: blur(4px); z-index: 100; display: grid; place-items: center; padding: 16px; overflow-y: auto; animation: fxFade .2s ease; }
.fx-modal { background: #fff; border-radius: 22px; width: min(620px, 100%); box-shadow: 0 30px 80px -20px rgba(15,23,42,.5); overflow: hidden; animation: fxPop .3s cubic-bezier(.2,.8,.2,1.1); }
@keyframes fxFade { from { opacity: 0; } }
@keyframes fxPop { from { opacity: 0; transform: translateY(16px) scale(.96); } }
.fx-pay-opt { display: flex; align-items: center; gap: 10px; padding: 12px 14px; border: 1px solid #e2e8f0; border-radius: 12px; cursor: pointer; font-weight: 700; }
.fx-pay-opt.on { border-color: ${TEAL}; background: #f0faf9; }

.fx-mobile-only { display: none; }
.fx-hero-grid > * { min-width: 0; }
@media (max-width: 960px) {
  .fx-desk-only { display: none !important; }
  .fx-mobile-only { display: inline-flex; }
  .fx-hero-grid { grid-template-columns: 1fr !important; }
  .fx-scene { height: 560px; }
  .fx-f1 { left: 0 !important; bottom: 14% !important; }
  .fx-f2 { right: 0 !important; bottom: 0 !important; }
  .fx-pipe { grid-template-columns: 1fr; }
  .fx-pipe-line { display: none; }
}
@media (max-width: 420px) { .fx-grid3 { grid-template-columns: 1fr; } .fx-scene { height: 520px; } }
@media (prefers-reduced-motion: reduce) {
  .fx-site *, .fx-site *::before, .fx-site *::after { animation: none !important; transition: none !important; }
  .rv { opacity: 1; transform: none; }
}
`;

function T(de: boolean, en: string, deText: string) {
  return de ? deText : en;
}

/** teal particle network behind the hero (pauses when the tab is hidden) */
function ParticleField() {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv || reducedMotion()) return;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    let w = 0;
    let h = 0;
    let raf = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pts: Array<{ x: number; y: number; vx: number; vy: number; r: number }> = [];
    const mouse = { x: -999, y: -999 };
    const resize = () => {
      w = Math.max(1, Math.min(cv.clientWidth, 4000));
      h = Math.max(1, Math.min(cv.clientHeight, 3000));
      cv.width = w * dpr;
      cv.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const want = Math.round(Math.min(90, (w * h) / 16000));
      while (pts.length < want) pts.push({ x: Math.random() * w, y: Math.random() * h, vx: (Math.random() - 0.5) * 0.35, vy: (Math.random() - 0.5) * 0.35, r: Math.random() * 1.6 + 0.6 });
      pts.length = want;
    };
    const onMove = (e: MouseEvent) => {
      const b = cv.getBoundingClientRect();
      mouse.x = e.clientX - b.left;
      mouse.y = e.clientY - b.top;
    };
    const tick = () => {
      ctx.clearRect(0, 0, w, h);
      for (const p of pts) {
        p.x += p.vx;
        p.y += p.vy;
        if (p.x < 0 || p.x > w) p.vx *= -1;
        if (p.y < 0 || p.y > h) p.vy *= -1;
      }
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i];
        for (let j = i + 1; j < pts.length; j++) {
          const b = pts[j];
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const d2 = dx * dx + dy * dy;
          if (d2 < 130 * 130) {
            ctx.strokeStyle = `rgba(45,212,191,${0.16 * (1 - Math.sqrt(d2) / 130)})`;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
          }
        }
        const md = Math.hypot(a.x - mouse.x, a.y - mouse.y);
        if (md < 170) {
          ctx.strokeStyle = `rgba(125,211,252,${0.35 * (1 - md / 170)})`;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(mouse.x, mouse.y);
          ctx.stroke();
        }
        ctx.fillStyle = 'rgba(167,243,235,.75)';
        ctx.beginPath();
        ctx.arc(a.x, a.y, a.r, 0, Math.PI * 2);
        ctx.fill();
      }
      raf = requestAnimationFrame(tick);
    };
    const onVis = () => {
      cancelAnimationFrame(raf);
      if (!document.hidden) raf = requestAnimationFrame(tick);
    };
    resize();
    raf = requestAnimationFrame(tick);
    window.addEventListener('resize', resize);
    window.addEventListener('mousemove', onMove);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      window.removeEventListener('mousemove', onMove);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);
  return <canvas ref={ref} className="fx-particles" aria-hidden="true" />;
}

/** fade-up elements with class "rv" when they scroll into view (stagger via --d) */
function useReveal(deps: unknown[]) {
  useEffect(() => {
    const els = Array.from(document.querySelectorAll('.fx-site .rv:not(.in)'));
    if (reducedMotion() || !('IntersectionObserver' in window)) {
      els.forEach((e) => e.classList.add('in'));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const en of entries) {
          if (en.isIntersecting) {
            const el = en.target as HTMLElement;
            el.style.transitionDelay = el.dataset.d ? `${el.dataset.d}ms` : '0ms';
            el.classList.add('in');
            io.unobserve(el);
          }
        }
      },
      { threshold: 0.12 }
    );
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

/** 3D tilt + spotlight that follows the cursor */
function tiltMove(e: ReactMouseEvent<HTMLElement>, max = 8) {
  if (reducedMotion()) return;
  const el = e.currentTarget;
  const b = el.getBoundingClientRect();
  const px = (e.clientX - b.left) / b.width;
  const py = (e.clientY - b.top) / b.height;
  el.style.setProperty('--mx', `${px * 100}%`);
  el.style.setProperty('--my', `${py * 100}%`);
  el.style.transform = `perspective(900px) rotateX(${(0.5 - py) * max}deg) rotateY(${(px - 0.5) * max}deg) translateY(-4px)`;
}
function tiltLeave(e: ReactMouseEvent<HTMLElement>) {
  e.currentTarget.style.transform = '';
}

/** number that counts up once it is visible */
function CountUp({ to, suffix = '' }: { to: number; suffix?: string }) {
  const [n, setN] = useState(reducedMotion() ? to : 0);
  const ref = useRef<HTMLSpanElement | null>(null);
  useEffect(() => {
    if (reducedMotion() || !ref.current) return;
    let raf = 0;
    const io = new IntersectionObserver(([en]) => {
      if (!en.isIntersecting) return;
      io.disconnect();
      const t0 = performance.now();
      const step = (t: number) => {
        const k = Math.min(1, (t - t0) / 1200);
        setN(Math.round(to * (1 - Math.pow(1 - k, 3))));
        if (k < 1) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    });
    io.observe(ref.current);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [to]);
  return (
    <span ref={ref}>
      {n}
      {suffix}
    </span>
  );
}

/** hero: a tilted 3D stack – bank month, AI-read receipt, EXTF export – that follows the mouse */
function HeroScene({ de }: { de: boolean }) {
  const [rot, setRot] = useState({ x: 10, y: -18 });
  const onMove = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (reducedMotion()) return;
    const b = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - b.left) / b.width - 0.5;
    const py = (e.clientY - b.top) / b.height - 0.5;
    setRot({ x: 10 - py * 14, y: -18 + px * 22 });
  };
  const rows = [
    { d: '25.03', t: 'ESSO STATION', a: '-25,06', k: '4530 · BU 9', ok: true },
    { d: '21.03', t: 'SB-EINZAHLUNG', a: '+1.035,00', k: '1360', ok: true },
    { d: '19.03', t: 'PHOTOGRID.INC', a: '-7,96', k: T(de, 'review', 'prüfen'), ok: false },
    { d: '14.03', t: 'TELEKOM', a: '-59,90', k: '4920 · BU 9', ok: true },
  ];
  return (
    <div className="fx-scene" onMouseMove={onMove} onMouseLeave={() => setRot({ x: 10, y: -18 })}>
      <div className="fx-stage" style={{ transform: `rotateX(${rot.x}deg) rotateY(${rot.y}deg)` }}>
        {/* back glow */}
        <div className="fx-panel" style={{ inset: '8% 6% 14% 10%', background: 'radial-gradient(closest-side, rgba(45,212,191,.35), transparent)', transform: 'translateZ(-120px)', filter: 'blur(20px)' }} />

        {/* main panel: bank month */}
        <div className="fx-panel fx-glass" style={{ left: '4%', right: '6%', top: '10%', padding: 18, transform: 'translateZ(0px)', overflow: 'hidden' }}>
          <div className="fx-scan" />
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
            <div className="fx-ic" style={{ background: 'linear-gradient(135deg, #10b981, #047857)', width: 38, height: 38 }}>
              <Landmark size={18} />
            </div>
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 900 }}>{T(de, 'Bank · March', 'Bank · März')}</div>
              <div style={{ fontSize: 12.5, color: '#9fd9d2' }}>{T(de, '42 lines · 38 booked · 4 to review', '42 Zeilen · 38 gebucht · 4 prüfen')}</div>
            </div>
            <span className="fx-chip fx-pulse" style={{ background: 'rgba(45,212,191,.16)', color: NEON }}>
              <CircleCheck size={13} /> 90 %
            </span>
          </div>
          {rows.map((r, i) => (
            <div key={r.t} className="fx-row-in" style={{ animationDelay: `${300 + i * 140}ms`, display: 'flex', alignItems: 'center', gap: 10, padding: '9px 2px', borderTop: '1px solid rgba(255,255,255,.08)', fontSize: 13.5 }}>
              <span style={{ color: '#7fb9b2', width: 42 }}>{r.d}</span>
              <span style={{ flex: 1, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.t}</span>
              <span style={{ fontWeight: 800, color: r.a.startsWith('+') ? '#5eead4' : '#e6fffb', fontVariantNumeric: 'tabular-nums' }}>{r.a}</span>
              <span style={{ fontSize: 11.5, fontWeight: 800, padding: '3px 8px', borderRadius: 999, background: r.ok ? 'rgba(125,211,252,.16)' : 'rgba(251,191,36,.18)', color: r.ok ? '#bae6fd' : '#fcd34d', minWidth: 74, textAlign: 'center' }}>{r.k}</span>
            </div>
          ))}
        </div>

        {/* floating: receipt read by AI */}
        <div className="fx-panel fx-glass fx-float fx-f1" style={{ left: '2%', bottom: '2%', width: 230, padding: 14, transform: 'translateZ(110px)', animationDelay: '-2s' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div className="fx-ic" style={{ background: 'linear-gradient(135deg, #8b5cf6, #6d28d9)', width: 36, height: 36 }}>
              <Sparkles size={17} />
            </div>
            <div style={{ fontSize: 12.5 }}>
              <div style={{ fontWeight: 900 }}>{T(de, 'Receipt read by AI', 'Beleg per KI gelesen')}</div>
              <div style={{ color: '#9fd9d2' }}>Aral · 17,10 € · 19 %</div>
            </div>
          </div>
        </div>

        {/* floating: EXTF export */}
        <div className="fx-panel fx-glass fx-float fx-f2" style={{ right: '-2%', bottom: '12%', width: 210, padding: 14, transform: 'translateZ(160px)', animationDelay: '-4s' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div className="fx-ic" style={{ background: `linear-gradient(135deg, ${NEON}, #0ea5e9)`, width: 36, height: 36, color: '#032326' }}>
              <FileSpreadsheet size={17} />
            </div>
            <div style={{ fontSize: 12.5 }}>
              <div style={{ fontWeight: 900 }}>EXTF CSV</div>
              <div style={{ color: '#9fd9d2' }}>{T(de, 'ready for Agenda', 'bereit für Agenda')}</div>
            </div>
          </div>
        </div>

        {/* floating: SKR03 rule */}
        <div className="fx-panel fx-glass fx-float" style={{ right: '8%', top: '-2%', padding: '10px 14px', transform: 'translateZ(80px)', animationDelay: '-1s' }}>
          <div style={{ fontSize: 12.5, fontWeight: 800, display: 'flex', alignItems: 'center', gap: 8 }}>
            <ShieldCheck size={15} color={NEON} /> SKR03 · {T(de, 'rule: fuel', 'Regel: Kraftstoff')}
          </div>
        </div>
      </div>
    </div>
  );
}

export function PublicSite({ lang, onLangChange, onLogin }: { lang: Language; onLangChange: (l: Language) => void; onLogin: () => void }) {
  const de = lang === 'de';
  const [plans, setPlans] = useState<Plan[]>([]);
  const [currency, setCurrency] = useState('EUR');
  const [yearly, setYearly] = useState(false);
  const [buy, setBuy] = useState<Plan | null>(null);
  const [menu, setMenu] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    fetch(`${API}/public/plans`)
      .then((r) => r.json())
      .then((j) => {
        if (Array.isArray(j?.plans)) setPlans(j.plans);
        if (j?.currency) setCurrency(j.currency);
      })
      .catch(() => setPlans([]));
  }, []);

  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 40);
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);

  useReveal([plans.length, lang]);

  const go = (id: string) => {
    setMenu(false);
    document.getElementById(id)?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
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

  const steps: Array<{ icon: ReactNode; t: string; d: string }> = [
    { icon: <Upload size={24} />, t: T(de, 'Client uploads', 'Mandant lädt hoch'), d: T(de, 'Bank statement and receipts as PDF or photo – in the app or the web portal.', 'Kontoauszug und Belege als PDF oder Foto – in App oder Webportal.') },
    { icon: <ScanLine size={24} />, t: T(de, 'FinTax reads', 'FinTax liest'), d: T(de, 'Text from digital PDFs, OCR for scans, local AI for pages OCR cannot read.', 'Text aus digitalen PDFs, OCR für Scans, lokale KI für unlesbare Seiten.') },
    { icon: <ShieldCheck size={24} />, t: T(de, 'Rules book', 'Regeln buchen'), d: T(de, 'Receipt matched to the bank line, SKR03 account and VAT key chosen by rules.', 'Beleg zur Bankzeile, SKR03-Konto und BU-Schlüssel nach Regeln.') },
    { icon: <CircleCheck size={24} />, t: T(de, 'You review', 'Sie prüfen'), d: T(de, 'Only unclear bookings land in the review list – with an AI suggestion, never applied automatically.', 'Nur Unklares landet in der Prüfliste – mit KI-Vorschlag, nie automatisch übernommen.') },
    { icon: <FileSpreadsheet size={24} />, t: T(de, 'Import into Agenda', 'Import in Agenda'), d: T(de, 'Download the EXTF CSV and import it. The month is locked against double export.', 'EXTF-CSV laden und importieren. Der Monat wird gegen Doppelexport gesperrt.') },
  ];

  const faqs = [
    { q: T(de, 'Is the payment real?', 'Ist die Zahlung echt?'), a: T(de, 'Not yet. The checkout is a test payment: no money is charged and no card data is asked for. Your account and subscription are created right away.', 'Noch nicht. Der Checkout ist eine Testzahlung: Es wird nichts abgebucht und keine Kartendaten abgefragt. Konto und Abo werden sofort angelegt.') },
    { q: T(de, 'Where is the data stored?', 'Wo liegen die Daten?'), a: T(de, 'On our server in Frankfurt, Germany (GDPR). The AI runs on our own infrastructure – documents are not sent to outside AI services.', 'Auf unserem Server in Frankfurt (DSGVO). Die KI läuft auf unserer eigenen Infrastruktur – Dokumente gehen nicht an externe KI-Dienste.') },
    { q: T(de, 'Does it work with Agenda?', 'Funktioniert es mit Agenda?'), a: T(de, 'Yes. FinTax creates DATEV EXTF Buchungsstapel files (SKR03) that Agenda imports. Always test the first import in a test Mandant.', 'Ja. FinTax erstellt DATEV-EXTF-Buchungsstapel (SKR03), die Agenda importiert. Den ersten Import immer in einem Test-Mandanten prüfen.') },
    { q: T(de, 'Can I change or cancel my plan?', 'Kann ich den Tarif wechseln oder kündigen?'), a: T(de, 'Yes – contact us and we change the plan or end the subscription at the end of the period.', 'Ja – melden Sie sich, wir wechseln den Tarif oder beenden das Abo zum Ende der Laufzeit.') },
  ];

  const marquee = [
    'SKR03', 'DATEV EXTF', 'Agenda', 'OCR', 'Ollama · Qwen', T(de, 'Cash book', 'Kassenbuch'), T(de, 'Payroll', 'Lohn'), T(de, 'Contracts', 'Verträge'),
    T(de, 'Correspondence', 'Korrespondenz'), T(de, 'AI assistant', 'KI-Assistent'), 'Push', 'Google Drive', 'Google Calendar', 'GoBD', T(de, 'GDPR · Frankfurt', 'DSGVO · Frankfurt'),
  ];

  const yearlySaving = useMemo(() => {
    const p = plans.find((x) => x.price_monthly > 0);
    if (!p) return 0;
    return Math.round((1 - p.price_yearly / (p.price_monthly * 12)) * 100);
  }, [plans]);

  const navLink = (id: string, label: string) => (
    <a href={`#${id}`} onClick={(e) => (e.preventDefault(), go(id))}>
      {label}
    </a>
  );
  const dark = !scrolled && !menu;

  return (
    <div className="fx-site">
      <style>{CSS}</style>

      {/* NAV */}
      <header className={`fx-nav ${dark ? 'dark' : 'light'}`}>
        <div className="fx-wrap" style={{ display: 'flex', alignItems: 'center', gap: 18, height: 68 }}>
          <img src={fintaxLogo} alt="FinTax" style={{ height: 40, borderRadius: 8, boxShadow: dark ? '0 0 0 1px rgba(255,255,255,.2)' : 'none' }} />
          <nav className="fx-desk-only" style={{ display: 'flex', gap: 24, marginLeft: 18 }}>
            {navLink('features', T(de, 'Features', 'Funktionen'))}
            {navLink('how', T(de, 'How it works', 'So funktioniert es'))}
            {navLink('pricing', T(de, 'Pricing', 'Preise'))}
            {navLink('faq', 'FAQ')}
          </nav>
          <div style={{ flex: 1 }} />
          <div className="fx-toggle fx-desk-only" style={{ padding: 3, background: dark ? 'rgba(255,255,255,.08)' : undefined, borderColor: dark ? 'rgba(255,255,255,.15)' : undefined }}>
            {(['en', 'de'] as Language[]).map((l) => (
              <button key={l} type="button" className={lang === l ? 'on' : ''} style={{ padding: '6px 10px', color: dark && lang !== l ? '#cbe7e4' : undefined }} onClick={() => onLangChange(l)}>
                {l.toUpperCase()}
              </button>
            ))}
          </div>
          <button type="button" className={`fx-btn ${dark ? 'fx-btn-glass' : 'fx-btn-ghost'} fx-desk-only`} onClick={onLogin}>
            {T(de, 'Log in', 'Anmelden')}
          </button>
          <button type="button" className={`fx-btn ${dark ? 'fx-btn-neon' : 'fx-btn-primary'} fx-desk-only`} onClick={() => go('pricing')}>
            {T(de, 'Get FinTax', 'FinTax holen')} <ArrowRight size={16} />
          </button>
          <button type="button" className={`fx-btn ${dark ? 'fx-btn-glass' : 'fx-btn-ghost'} fx-mobile-only`} onClick={() => setMenu((m) => !m)} aria-label="menu" style={{ padding: 10 }}>
            {menu ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
        {menu && (
          <div className="fx-wrap fx-mobile-only" style={{ display: 'flex', flexDirection: 'column', gap: 14, padding: '6px 22px 18px', alignItems: 'stretch' }}>
            {navLink('features', T(de, 'Features', 'Funktionen'))}
            {navLink('how', T(de, 'How it works', 'So funktioniert es'))}
            {navLink('pricing', T(de, 'Pricing', 'Preise'))}
            {navLink('faq', 'FAQ')}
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
        <ParticleField />
        <div className="fx-blob" style={{ width: 460, height: 460, background: '#0ea5e9', top: -120, right: -60 }} />
        <div className="fx-blob" style={{ width: 380, height: 380, background: NEON, bottom: -140, left: -80, animationDelay: '-6s', opacity: 0.35 }} />
        <div className="fx-floor" />
        <div className="fx-wrap fx-hero-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 36, alignItems: 'center', padding: '70px 22px 110px', position: 'relative' }}>
          <div>
            <span className="fx-chip rv" style={{ background: 'rgba(45,212,191,.12)', color: NEON, border: '1px solid rgba(45,212,191,.3)' }}>
              <Sparkles size={14} /> {T(de, 'For tax offices in Germany', 'Für Steuerkanzleien in Deutschland')}
            </span>
            <h1 className="fx-h1 rv" data-d="80">
              {T(de, 'From client upload to ', 'Vom Mandanten-Upload zur ')}
              <span className="fx-grad">{T(de, 'Agenda booking', 'Agenda-Buchung')}</span>
            </h1>
            <p className="fx-lead rv" data-d="160" style={{ maxWidth: 560 }}>
              {T(
                de,
                'Your clients upload bank statements and receipts in the app. FinTax reads them with OCR and local AI, books them with SKR03 rules and creates the DATEV EXTF CSV for Agenda.',
                'Ihre Mandanten laden Kontoauszüge und Belege in der App hoch. FinTax liest sie mit OCR und lokaler KI, bucht nach SKR03-Regeln und erstellt die DATEV-EXTF-CSV für Agenda.'
              )}
            </p>
            <div className="rv" data-d="240" style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 24 }}>
              <button type="button" className="fx-btn fx-btn-neon" onClick={() => go('pricing')}>
                {T(de, 'See plans', 'Tarife ansehen')} <ArrowRight size={16} />
              </button>
              <button type="button" className="fx-btn fx-btn-glass" onClick={() => go('how')}>
                {T(de, 'How it works', 'So funktioniert es')}
              </button>
            </div>
            <div className="rv" data-d="320" style={{ display: 'flex', gap: 18, flexWrap: 'wrap', marginTop: 28, color: '#9fd9d2', fontSize: 13.5, fontWeight: 700 }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Lock size={15} color={NEON} /> {T(de, 'Server in Frankfurt (GDPR)', 'Server in Frankfurt (DSGVO)')}</span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><FileSpreadsheet size={15} color={NEON} /> SKR03 · DATEV EXTF</span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Smartphone size={15} color={NEON} /> {T(de, 'Web + Android app', 'Web + Android-App')}</span>
            </div>
          </div>
          <div className="rv" data-d="200">
            <HeroScene de={de} />
          </div>
        </div>
      </section>

      {/* MARQUEE */}
      <div className="fx-marquee" aria-hidden="true">
        <div className="fx-track">
          {[...marquee, ...marquee].map((m, i) => (
            <span key={i} className="fx-chip" style={{ background: 'rgba(45,212,191,.08)', color: '#a7f3eb', border: '1px solid rgba(45,212,191,.2)', fontSize: 13.5, padding: '8px 14px' }}>
              <Sparkles size={13} /> {m}
            </span>
          ))}
        </div>
      </div>

      {/* NUMBERS */}
      <section style={{ padding: '54px 0 10px' }}>
        <div className="fx-wrap" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 16 }}>
          {[
            { n: 9, s: '', l: T(de, 'modules in one portal', 'Module in einem Portal') },
            { n: 4, s: '', l: T(de, 'languages (EN, DE, FA, AR)', 'Sprachen (EN, DE, FA, AR)') },
            { n: 5, s: '', l: T(de, 'steps from upload to Agenda', 'Schritte vom Upload zu Agenda') },
            { n: 100, s: ' %', l: T(de, 'data hosted in Germany', 'Daten in Deutschland gehostet') },
          ].map((x, i) => (
            <div key={x.l} className="rv" data-d={String(i * 90)} style={{ textAlign: 'center', padding: '10px 6px' }}>
              <div style={{ fontSize: 44, fontWeight: 900, letterSpacing: '-0.03em', color: TEAL }}>
                <CountUp to={x.n} suffix={x.s} />
              </div>
              <div style={{ color: '#64748b', fontWeight: 700 }}>{x.l}</div>
            </div>
          ))}
        </div>
      </section>

      {/* FEATURES */}
      <section id="features" className="fx-sec">
        <div className="fx-wrap">
          <div className="fx-eyebrow rv">{T(de, 'Features', 'Funktionen')}</div>
          <h2 className="fx-h2 rv" data-d="60">{T(de, 'Everything a tax office needs – in one place', 'Alles, was eine Kanzlei braucht – an einem Ort')}</h2>
          <p className="fx-lead rv" data-d="120" style={{ maxWidth: 680, marginBottom: 32 }}>
            {T(de, 'For you and your staff in the admin portal, for your clients in the web portal and the app.', 'Für Sie und Ihre Mitarbeiter im Admin-Portal, für Ihre Mandanten im Webportal und in der App.')}
          </p>
          <div className="fx-grid3">
            {features.map((f, i) => (
              <div key={f.t} className="rv" data-d={String((i % 3) * 90)}>
                <div className="fx-tilt" style={{ height: '100%', boxSizing: 'border-box' }} onMouseMove={(e) => tiltMove(e)} onMouseLeave={tiltLeave}>
                  <div className="fx-ic" style={{ background: `linear-gradient(135deg, ${f.from}, ${f.to})` }}>{f.icon}</div>
                  <div style={{ fontWeight: 900, fontSize: 17, margin: '16px 0 6px' }}>{f.t}</div>
                  <div style={{ color: '#475569', fontSize: 14.5, lineHeight: 1.55 }}>{f.d}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* HOW IT WORKS */}
      <section id="how" className="fx-sec" style={{ background: 'linear-gradient(180deg, #f5fbfa, #ffffff)', borderTop: '1px solid #eef2f6' }}>
        <div className="fx-wrap">
          <div style={{ textAlign: 'center', maxWidth: 760, margin: '0 auto' }}>
            <div className="fx-eyebrow rv">{T(de, 'How it works', 'So funktioniert es')}</div>
            <h2 className="fx-h2 rv" data-d="60">{T(de, 'AI reads. Rules book. You decide.', 'KI liest. Regeln buchen. Sie entscheiden.')}</h2>
            <p className="fx-lead rv" data-d="120">
              {T(
                de,
                'The AI helps to read documents. Accounts are set by clear rules, so every booking has a reason you can show the tax office (GoBD). What is not certain goes to you.',
                'Die KI hilft beim Lesen. Konten werden nach klaren Regeln gesetzt – jede Buchung hat eine Begründung für das Finanzamt (GoBD). Was nicht sicher ist, geht an Sie.'
              )}
            </p>
          </div>
          <div className="fx-pipe">
            <div className="fx-pipe-line" />
            {steps.map((s, i) => (
              <div key={s.t} className="rv" data-d={String(i * 110)} style={{ textAlign: 'center' }}>
                <div className="fx-node" style={{ animationDelay: `${i * 0.72}s` }}>{s.icon}</div>
                <div style={{ fontSize: 12, fontWeight: 900, color: NEON, letterSpacing: '.1em' }}>0{i + 1}</div>
                <div style={{ fontWeight: 900, fontSize: 16.5, margin: '4px 0 6px' }}>{s.t}</div>
                <div style={{ color: '#475569', fontSize: 14, lineHeight: 1.55 }}>{s.d}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* PRICING */}
      <section id="pricing" className="fx-sec">
        <div className="fx-wrap">
          <div style={{ textAlign: 'center' }}>
            <div className="fx-eyebrow rv">{T(de, 'Pricing', 'Preise')}</div>
            <h2 className="fx-h2 rv" data-d="60">{T(de, 'Choose your plan', 'Wählen Sie Ihren Tarif')}</h2>
            <p className="fx-lead rv" data-d="120">{T(de, 'Prices plus VAT. Start right away after checkout.', 'Preise zzgl. USt. Sofort nach dem Checkout loslegen.')}</p>
            <div className="fx-toggle rv" data-d="160" style={{ margin: '18px 0 34px' }}>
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
              {plans.map((p, i) => {
                const price = yearly ? p.price_yearly : p.price_monthly;
                const feats = de ? p.features_de : p.features_en;
                return (
                  <div key={p.id} className="rv" data-d={String(i * 100)} style={{ display: 'flex' }}>
                    <div className={`fx-price${p.highlight ? ' hl' : ''}`} style={{ flex: 1 }}>
                      {p.highlight && (
                        <span className="fx-chip" style={{ position: 'absolute', top: -13, left: 24, background: `linear-gradient(135deg, ${NEON}, #0ea5e9)`, color: '#032326' }}>
                          <Sparkles size={12} /> {T(de, 'Most popular', 'Am beliebtesten')}
                        </span>
                      )}
                      <div>
                        <div style={{ fontWeight: 900, fontSize: 21 }}>{p.name}</div>
                        <div style={{ color: '#64748b', fontSize: 14 }}>{de ? p.tagline_de : p.tagline_en}</div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
                        <span key={`${p.id}-${yearly}`} className="fx-row-in" style={{ fontSize: 42, fontWeight: 900, letterSpacing: '-0.03em' }}>
                          {fmt(price, de, currency)}
                        </span>
                        <span style={{ color: '#64748b', fontWeight: 700 }}>/ {yearly ? T(de, 'year', 'Jahr') : T(de, 'month', 'Monat')}</span>
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 9, flex: 1 }}>
                        {feats.map((f) => (
                          <div key={f} style={{ display: 'flex', gap: 9, alignItems: 'flex-start', fontSize: 14.5 }}>
                            <span style={{ width: 20, height: 20, borderRadius: 7, background: '#e6f4f2', display: 'grid', placeItems: 'center', flexShrink: 0, marginTop: 1 }}>
                              <Check size={13} color={TEAL} />
                            </span>
                            {f}
                          </div>
                        ))}
                      </div>
                      <button type="button" className={`fx-btn ${p.highlight ? 'fx-btn-primary' : 'fx-btn-ghost'}`} style={{ justifyContent: 'center' }} onClick={() => setBuy(p)}>
                        {T(de, 'Buy', 'Kaufen')} {p.name} <ArrowRight size={16} />
                      </button>
                    </div>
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
          <div className="fx-eyebrow rv" style={{ textAlign: 'center' }}>FAQ</div>
          <h2 className="fx-h2 rv" data-d="60" style={{ textAlign: 'center', marginBottom: 26 }}>{T(de, 'Questions', 'Fragen')}</h2>
          <div className="fx-faq" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {faqs.map((f, i) => (
              <details key={f.q} className="rv" data-d={String(i * 70)}>
                <summary>{f.q}</summary>
                <div style={{ color: '#475569', marginTop: 10, lineHeight: 1.6 }}>{f.a}</div>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section style={{ padding: '70px 0' }}>
        <div className="fx-wrap">
          <div className="rv" style={{ position: 'relative', overflow: 'hidden', borderRadius: 28, padding: '46px 34px', background: 'radial-gradient(900px 400px at 80% 0%, #0d4a4f, #03171a)', color: '#e6fffb', display: 'flex', alignItems: 'center', gap: 20, flexWrap: 'wrap' }}>
            <ParticleField />
            <div style={{ flex: 1, minWidth: 260, position: 'relative' }}>
              <div style={{ fontWeight: 900, fontSize: 30, letterSpacing: '-0.02em' }}>{T(de, 'Ready for less paperwork?', 'Bereit für weniger Papierkram?')}</div>
              <div style={{ color: '#9fd9d2', marginTop: 8 }}>{T(de, 'Choose a plan and start with your first clients today.', 'Tarif wählen und heute mit den ersten Mandanten starten.')}</div>
            </div>
            <button type="button" className="fx-btn fx-btn-neon" style={{ position: 'relative' }} onClick={() => go('pricing')}>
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
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Lock size={14} /> {T(de, 'Hosted in Frankfurt (GDPR)', 'Gehostet in Frankfurt (DSGVO)')}
          </span>
          <button type="button" onClick={onLogin} style={{ border: 'none', background: 'none', color: TEAL, fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit' }}>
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
