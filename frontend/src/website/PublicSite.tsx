/**
 * Public FinTax website (shown at fintax.westpointtrading.com when nobody is logged in).
 * Light sky-blue theme: black pill navigation, serif accent words, 3D hero ring of product cards,
 * animated "AI books a receipt" scene, product showcase (admin portal, client portal, mobile app –
 * drawn in code with demo data), 3D integration orbit, pricing and FAQ.
 * Plans come from /api/public/plans. Buying creates a new admin (tax office) + subscription;
 * the super admin sees it under "Subscriptions". Payment is a TEST checkout: nothing is charged.
 * All motion is switched off for visitors who ask for reduced motion.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, MouseEvent as ReactMouseEvent, ReactNode } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  BatteryFull,
  Bell,
  Bot,
  Briefcase,
  Building,
  CalendarDays,
  Camera,
  Check,
  ChevronRight,
  CircleCheck,
  Clock,
  CreditCard,
  Download,
  FileCheck,
  FileSpreadsheet,
  FileText,
  FolderSync,
  Inbox,
  Landmark,
  LayoutDashboard,
  Lock,
  Mail,
  Menu,
  MessageSquare,
  Paperclip,
  Receipt,
  ScanLine,
  Search,
  Send,
  ShieldCheck,
  Signal,
  Smartphone,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Upload,
  Users,
  Wallet,
  Wifi,
  X,
} from 'lucide-react';
import fintaxLogoLight from '../assets/fintax_logo_light.png';
import fintaxRound from '../assets/fin_logo.jpg';
import type { Language } from '../translations';

const API =
  typeof window !== 'undefined' && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1'
    ? '/api'
    : 'http://localhost:5000/api';

/* colours (checkout keeps the TEAL / TEAL_D names) */
const INK = '#0b1220';
const SKY = '#0ea5e9';
const CYAN = '#22c3f3';
const TEAL = '#0284c7';
const TEAL_D = '#075985';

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

const STICKY_TOP = 96;
const STICKY_TOP_CSS = STICKY_TOP;

const CSS = `
.fx-site { font-family: inherit; color: ${INK}; background: #f4f8fb; min-height: 100vh; overflow-x: clip; }
.fx-wrap { max-width: 1200px; margin: 0 auto; padding: 0 22px; }
.fx-serif { font-family: 'Iowan Old Style', 'Palatino Linotype', Palatino, 'Book Antiqua', Georgia, serif; font-style: italic; font-weight: 500; letter-spacing: -0.01em; }

/* nav: black floating pill */
.fx-nav { position: fixed; top: 14px; left: 0; right: 0; z-index: 40; pointer-events: none; }
.fx-pill { pointer-events: auto; position: relative; background: linear-gradient(180deg, rgba(17,24,39,.94), rgba(5,8,15,.94)); backdrop-filter: blur(16px) saturate(140%); -webkit-backdrop-filter: blur(16px) saturate(140%); border: 1px solid rgba(255,255,255,.08); border-radius: 999px; padding: 7px 9px 7px 22px; display: flex; align-items: center; gap: 14px; color: #fff; box-shadow: 0 20px 44px -22px rgba(2,6,23,.75), inset 0 1px 0 rgba(255,255,255,.07); transition: padding .3s ease, box-shadow .3s ease; }
.fx-pill::after { content: ''; position: absolute; left: 12%; right: 12%; bottom: -1px; height: 1px; background: linear-gradient(90deg, transparent, rgba(34,195,243,.7), transparent); pointer-events: none; }
.fx-nav.scrolled .fx-pill { padding-top: 5px; padding-bottom: 5px; box-shadow: 0 24px 50px -20px rgba(2,6,23,.8), inset 0 1px 0 rgba(255,255,255,.07); }
.fx-logo-link { display: flex; align-items: center; flex-shrink: 0; }
.fx-logo { height: 54px; width: auto; display: block; transition: height .3s ease, opacity .2s ease; }
.fx-nav.scrolled .fx-logo { height: 46px; }
.fx-logo-link:hover .fx-logo { opacity: .85; }
.fx-nav-sep { width: 1px; height: 26px; background: rgba(255,255,255,.12); margin: 0 4px 0 8px; }
.fx-links { display: flex; gap: 2px; }
.fx-links a { position: relative; color: #cbd5e1; text-decoration: none; font-weight: 600; font-size: 14.5px; white-space: nowrap; padding: 9px 14px; border-radius: 999px; transition: color .2s ease, background .2s ease; }
.fx-links a:hover { color: #fff; background: rgba(255,255,255,.07); }
.fx-links a.on { color: #fff; background: rgba(34,195,243,.16); }
.fx-links a.on::after { content: ''; position: absolute; left: 50%; bottom: 3px; width: 4px; height: 4px; margin-left: -2px; border-radius: 50%; background: ${CYAN}; box-shadow: 0 0 8px ${CYAN}; }
.fx-mobmenu { pointer-events: auto; margin-top: 8px; background: rgba(5,8,15,.96); border-radius: 22px; padding: 16px; display: flex; flex-direction: column; gap: 14px; }
.fx-mobmenu a { color: #e2e8f0; text-decoration: none; font-weight: 700; padding: 6px 4px; }
.fx-mobmenu a.on { color: ${CYAN}; }

.fx-btn { display: inline-flex; align-items: center; gap: 10px; border-radius: 999px; padding: 11px 20px; font-weight: 700; font-size: 14.5px; cursor: pointer; border: 1px solid transparent; transition: transform .18s ease, box-shadow .18s ease, background .18s ease, color .18s ease; text-decoration: none; font-family: inherit; white-space: nowrap; }
.fx-btn:hover { transform: translateY(-2px); }
.fx-btn-primary { background: ${INK}; color: #fff; box-shadow: 0 12px 26px -14px rgba(2,6,23,.8); }
.fx-btn-primary:hover { background: #1e293b; }
.fx-btn-ghost { background: #fff; color: ${INK}; border-color: #dbe4ee; }
.fx-btn-ghost:hover { border-color: #b6c6d8; }
.fx-btn-sky { background: linear-gradient(135deg, ${CYAN}, ${SKY}); color: #fff; padding: 7px 7px 7px 22px; box-shadow: 0 16px 34px -14px rgba(14,165,233,.9); }
.fx-btn-sky .fx-btn-dot { width: 36px; height: 36px; border-radius: 50%; background: #fff; color: ${SKY}; display: grid; place-items: center; transition: transform .25s ease; }
.fx-btn-sky:hover .fx-btn-dot { transform: rotate(45deg); }
.fx-btn-outline-w { background: transparent; color: #fff; border-color: rgba(255,255,255,.28); }
.fx-btn-outline-w:hover { border-color: #fff; }
.fx-btn-white { background: #fff; color: ${INK}; }

.fx-chip { display: inline-flex; align-items: center; gap: 7px; padding: 7px 14px; border-radius: 999px; font-size: 13px; font-weight: 600; }
.fx-chip-soft { background: rgba(255,255,255,.7); border: 1px solid rgba(255,255,255,.9); color: #334155; backdrop-filter: blur(8px); box-shadow: 0 6px 20px -14px rgba(2,132,199,.6); }

/* hero */
.fx-hero { position: relative; overflow: hidden; padding: 128px 0 40px; background: radial-gradient(1300px 700px at 50% -10%, #ffffff 0%, #e8f7fd 38%, #b5e8fa 72%, #8fdcf7 100%); }
.fx-site canvas.fx-particles { position: absolute; inset: 0; width: 100%; height: 100%; display: block; pointer-events: none; }
.fx-h1 { font-size: clamp(40px, 6.4vw, 82px); line-height: 1.02; letter-spacing: -0.035em; font-weight: 600; margin: 22px auto 18px; max-width: 980px; }
.fx-h1 .fx-serif { font-weight: 500; }
.fx-h2 { font-size: clamp(30px, 4.2vw, 54px); line-height: 1.06; letter-spacing: -0.03em; font-weight: 600; margin: 10px 0 14px; }
.fx-lead { font-size: 18px; line-height: 1.6; color: #475569; }
.fx-eyebrow { display: inline-flex; align-items: center; gap: 8px; color: #475569; font-weight: 600; font-size: 14px; }
.fx-eyebrow::before { content: ''; width: 9px; height: 9px; border-radius: 50%; background: ${CYAN}; box-shadow: 0 0 0 4px rgba(34,195,243,.18), 0 0 14px ${CYAN}; }
.fx-blob { position: absolute; border-radius: 50%; filter: blur(80px); opacity: .55; pointer-events: none; animation: fxBlob 18s ease-in-out infinite alternate; }
@keyframes fxBlob { 0% { transform: translate(0,0) scale(1); } 50% { transform: translate(60px,-40px) scale(1.15); } 100% { transform: translate(-40px,30px) scale(.95); } }

/* hero 3D ring */
.fx-ring { position: relative; height: 430px; perspective: 1500px; margin-top: 30px; cursor: grab; user-select: none; touch-action: pan-y; }
.fx-ring:active { cursor: grabbing; }
.fx-ring-stage { position: absolute; left: 50%; top: 46%; width: 0; height: 0; perspective: 1500px; }
.fx-rcard { position: absolute; width: 270px; left: -135px; top: -96px; border-radius: 22px; padding: 16px; background: rgba(255,255,255,.96); border: 1px solid #fff; box-shadow: 0 30px 60px -30px rgba(3,105,161,.55), inset 0 1px 0 #fff; will-change: transform, opacity; }
.fx-ring-floor { position: absolute; left: 50%; bottom: 10px; width: 900px; height: 120px; margin-left: -450px; border-radius: 50%; background: radial-gradient(closest-side, rgba(3,105,161,.28), transparent); filter: blur(6px); }
.fx-mini { height: 6px; border-radius: 99px; background: #e2edf5; overflow: hidden; }
.fx-mini > i { display: block; height: 100%; border-radius: inherit; background: linear-gradient(90deg, ${CYAN}, ${SKY}); }

/* trust strip */
.fx-marquee { overflow: hidden; mask-image: linear-gradient(90deg, transparent, #000 8%, #000 92%, transparent); -webkit-mask-image: linear-gradient(90deg, transparent, #000 8%, #000 92%, transparent); }
.fx-track { display: flex; gap: 14px; width: max-content; padding: 6px 0; animation: fxMarq 40s linear infinite; }
.fx-marquee:hover .fx-track { animation-play-state: paused; }
@keyframes fxMarq { to { transform: translateX(-50%); } }
.fx-tile { display: inline-flex; align-items: center; gap: 10px; background: #fff; border-radius: 18px; padding: 22px 28px; font-weight: 700; color: #475569; font-size: 16px; box-shadow: 0 10px 30px -24px rgba(15,23,42,.5); }

/* reveal on scroll */
.rv { opacity: 0; transform: translateY(28px) scale(.985); transition: opacity .8s ease, transform .8s cubic-bezier(.2,.7,.2,1); }
.rv.in { opacity: 1; transform: none; }

.fx-sec { padding: 110px 0; position: relative; scroll-margin-top: 70px; }
.fx-card { background: #fff; border-radius: 28px; border: 1px solid #e6edf4; box-shadow: 0 20px 50px -40px rgba(15,23,42,.5); }

/* AI booking scene */
.fx-ai-grid { display: grid; grid-template-columns: .9fr 1.1fr; gap: 40px; align-items: center; }
.fx-ai-step { display: flex; gap: 14px; padding: 16px 18px; border-radius: 20px; border: 1px solid transparent; transition: background .35s ease, border-color .35s ease, box-shadow .35s ease; cursor: pointer; }
.fx-ai-step.on { background: #fff; border-color: #d7ecf8; box-shadow: 0 20px 40px -30px rgba(3,105,161,.6); }
.fx-ai-num { width: 38px; height: 38px; border-radius: 12px; display: grid; place-items: center; font-weight: 800; flex-shrink: 0; background: #e8f4fb; color: ${TEAL}; transition: background .35s ease, color .35s ease; }
.fx-ai-step.on .fx-ai-num { background: linear-gradient(135deg, ${CYAN}, ${SKY}); color: #fff; }
.fx-ai-scene { position: relative; height: 520px; perspective: 1300px; border-radius: 32px; background: radial-gradient(700px 400px at 30% 20%, #ffffff, #dff3fc 55%, #b9e7f9); overflow: hidden; }
.fx-ai-stage { position: absolute; inset: 0; transform-style: preserve-3d; transition: transform .3s ease-out; }
.fx-ai-panel { position: absolute; border-radius: 20px; background: #fff; box-shadow: 0 40px 70px -36px rgba(3,105,161,.7); transform-style: preserve-3d; transition: opacity .6s ease, transform .8s cubic-bezier(.2,.8,.2,1); }
.fx-receipt { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12.5px; color: #334155; }
.fx-scan { position: absolute; left: 0; right: 0; height: 3px; background: linear-gradient(90deg, transparent, ${CYAN}, transparent); box-shadow: 0 0 20px ${CYAN}; animation: fxScan 2.2s ease-in-out infinite; }
@keyframes fxScan { 0% { top: 6%; opacity: 0; } 15% { opacity: 1; } 85% { opacity: 1; } 100% { top: 92%; opacity: 0; } }
.fx-hl { background: rgba(34,195,243,.16); border-radius: 4px; box-shadow: 0 0 0 1px rgba(34,195,243,.5); }
.fx-field { display: flex; justify-content: space-between; gap: 10px; padding: 8px 0; border-top: 1px solid #eef3f7; font-size: 13.5px; }
.fx-pop { animation: fxPopIn .55s cubic-bezier(.2,.8,.2,1.2) both; }
@keyframes fxPopIn { from { opacity: 0; transform: translateY(10px) scale(.95); } }
.fx-beam { position: absolute; height: 2px; background: linear-gradient(90deg, rgba(34,195,243,0), ${CYAN}); transform-origin: left center; }
.fx-beam::after { content: ''; position: absolute; right: -4px; top: -4px; width: 10px; height: 10px; border-radius: 50%; background: ${CYAN}; box-shadow: 0 0 14px ${CYAN}; }

/* features */
.fx-feat-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; }
.fx-feat { padding: 10px; border-radius: 30px; background: #fff; border: 1px solid #e6edf4; transform-style: preserve-3d; transition: transform .2s ease-out, box-shadow .3s ease; }
.fx-feat:hover { box-shadow: 0 40px 60px -40px rgba(3,105,161,.55); }
.fx-feat-art { position: relative; height: 270px; border-radius: 22px; overflow: hidden; background: radial-gradient(500px 260px at 50% 0%, #ffffff, #e4f5fd 60%, #c9edfb); display: grid; place-items: center; }
.fx-feat-art .fx-grid-bg { position: absolute; inset: 0; background-image: linear-gradient(rgba(14,165,233,.09) 1px, transparent 1px), linear-gradient(90deg, rgba(14,165,233,.09) 1px, transparent 1px); background-size: 34px 34px; mask-image: radial-gradient(closest-side, #000, transparent); -webkit-mask-image: radial-gradient(closest-side, #000, transparent); }
.fx-feat-body { padding: 22px 20px 20px; }
.fx-feat h3 { font-size: 28px; line-height: 1.12; letter-spacing: -0.02em; font-weight: 600; margin: 0 0 10px; }
.fx-ui { position: relative; background: #fff; border-radius: 16px; box-shadow: 0 24px 40px -26px rgba(3,105,161,.65); border: 1px solid #eef3f7; font-size: 12px; }
.fx-float { animation: fxFloat 6s ease-in-out infinite; }
@keyframes fxFloat { 0%,100% { translate: 0 0; } 50% { translate: 0 -10px; } }
.fx-modchips { display: flex; flex-wrap: wrap; gap: 10px; justify-content: center; margin-top: 26px; }
.fx-modchip { display: inline-flex; align-items: center; gap: 8px; background: #fff; border: 1px solid #e3ebf3; border-radius: 999px; padding: 10px 16px; font-weight: 600; font-size: 14px; color: #334155; transition: transform .2s ease, border-color .2s ease; }
.fx-modchip:hover { transform: translateY(-3px); border-color: #a5dcf5; }

/* showcase */
.fx-tabs { display: inline-flex; background: #fff; border: 1px solid #e3ebf3; border-radius: 999px; padding: 5px; gap: 4px; box-shadow: 0 10px 30px -24px rgba(15,23,42,.5); flex-wrap: wrap; justify-content: center; }
.fx-tabs button { border: none; background: transparent; padding: 10px 18px; border-radius: 999px; font-weight: 700; color: #64748b; cursor: pointer; font-size: 14.5px; font-family: inherit; display: inline-flex; align-items: center; gap: 8px; transition: background .2s ease, color .2s ease; }
.fx-tabs button.on { background: ${INK}; color: #fff; }
.fx-device-stage { perspective: 2200px; margin-top: 40px; }
.fx-laptop { max-width: 1060px; margin: 0 auto; transform-origin: 50% 100%; transition: transform .15s linear; transform-style: preserve-3d; }
.fx-screen { border-radius: 18px 18px 6px 6px; background: #0b1220; padding: 10px; box-shadow: 0 60px 90px -50px rgba(3,40,80,.75); }
.fx-browser { border-radius: 10px; overflow: hidden; background: #fff; }
.fx-browser-bar { height: 32px; background: #eef2f6; display: flex; align-items: center; gap: 6px; padding: 0 12px; }
.fx-browser-bar i { width: 10px; height: 10px; border-radius: 50%; display: inline-block; }
.fx-url { flex: 1; max-width: 360px; margin: 0 auto; height: 20px; border-radius: 6px; background: #fff; font-size: 11px; color: #64748b; display: flex; align-items: center; justify-content: center; gap: 5px; }
.fx-base { height: 16px; margin: 0 -4%; border-radius: 0 0 22px 22px; background: linear-gradient(#d6dee7, #aeb9c6); box-shadow: 0 24px 40px -18px rgba(2,6,23,.45); position: relative; }
.fx-base::before { content: ''; position: absolute; left: 50%; top: 0; width: 14%; height: 6px; margin-left: -7%; border-radius: 0 0 8px 8px; background: #9aa6b4; }
.fx-shot-swap { animation: fxSwap .55s cubic-bezier(.2,.8,.2,1) both; }
@keyframes fxSwap { from { opacity: 0; transform: translateY(14px) scale(.985); } }
.fx-phones { display: flex; justify-content: center; align-items: center; gap: 0; transform-style: preserve-3d; padding: 10px 0 30px; }
.fx-phone { width: 270px; border-radius: 44px; background: #0b1220; padding: 10px; box-shadow: 0 50px 80px -40px rgba(3,40,80,.8), inset 0 0 0 2px #273244; transition: transform .6s cubic-bezier(.2,.8,.2,1); }
.fx-phone-in { border-radius: 35px; overflow: hidden; background: #f4f8fb; position: relative; }
.fx-notch { position: absolute; top: 8px; left: 50%; width: 86px; height: 22px; margin-left: -43px; border-radius: 99px; background: #0b1220; z-index: 3; }
.fx-demo-tag { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; color: #64748b; margin-top: 14px; }

/* scroll-driven sections */
.fx-scrolly { position: relative; }
.fx-sticky { position: sticky; top: ${STICKY_TOP_CSS}px; }
.fx-ai-bar { height: 3px; border-radius: 99px; background: transparent; margin-top: 10px; overflow: hidden; }
.fx-ai-step.on .fx-ai-bar { background: #e2eef6; }
.fx-ai-bar > i { display: block; height: 100%; width: 0; background: linear-gradient(90deg, ${CYAN}, ${SKY}); border-radius: inherit; transition: width .15s linear; }
.fx-ai-step:not(.on) .fx-ai-bar > i { width: 0 !important; }
.fx-dots { display: flex; gap: 6px; justify-content: center; margin-top: 12px; }
.fx-dots i { width: 8px; height: 8px; border-radius: 99px; background: #c8dbe8; transition: width .35s ease, background .35s ease; }
.fx-dots i.on { width: 28px; background: ${SKY}; }
.fx-ai-mobdesc { display: none; }
#product .fx-device-stage { margin-top: 18px; }
#product .fx-laptop { max-width: min(1060px, calc((100vh - 330px) * 1.7)); }
#product .fx-phone { width: min(270px, calc((100vh - 340px) * 0.46)); }

/* how it works */
.fx-how { display: grid; grid-template-columns: .85fr 1.15fr; gap: 50px; align-items: start; }
.fx-how-sticky { position: sticky; top: 120px; }
.fx-step { display: grid; grid-template-columns: 62px 1fr; gap: 18px; padding: 24px; border-radius: 26px; background: #fff; border: 1px solid #e6edf4; margin-bottom: 16px; transition: transform .3s ease, box-shadow .3s ease; }
.fx-step:hover { transform: translateX(6px); box-shadow: 0 26px 50px -36px rgba(3,105,161,.6); }
.fx-step-ic { width: 62px; height: 62px; border-radius: 20px; display: grid; place-items: center; color: #fff; background: linear-gradient(135deg, ${CYAN}, ${SKY}); box-shadow: 0 16px 30px -16px rgba(14,165,233,.9); }
.fx-check { display: flex; gap: 8px; align-items: center; color: #334155; font-size: 14.5px; margin-top: 6px; }

/* use cases */
.fx-cases { display: grid; grid-template-columns: repeat(3, 1fr); gap: 18px; }
.fx-case { padding: 30px 26px; border-radius: 28px; background: #fff; border: 1px solid #e6edf4; position: relative; overflow: hidden; transition: transform .25s ease, box-shadow .25s ease; }
.fx-case:hover { transform: translateY(-6px); box-shadow: 0 30px 60px -40px rgba(3,105,161,.6); }
.fx-case-n { font-size: 64px; font-weight: 600; letter-spacing: -0.04em; background: linear-gradient(180deg, ${SKY}, rgba(14,165,233,.15)); -webkit-background-clip: text; background-clip: text; color: transparent; line-height: 1; }

/* integration orbit */
.fx-orbit-wrap { position: relative; height: 520px; perspective: 1400px; }
.fx-orbit { position: absolute; left: 50%; top: 50%; width: 0; height: 0; transform-style: preserve-3d; transform: rotateX(66deg); }
.fx-orbit-ring { position: absolute; border-radius: 50%; border: 1.5px dashed rgba(14,165,233,.45); transform-style: preserve-3d; animation: fxSpinZ var(--dur, 30s) linear infinite; }
.fx-orbit-node { position: absolute; left: 50%; top: 50%; width: 0; height: 0; transform-style: preserve-3d; }
.fx-orbit-face { position: absolute; transform-style: preserve-3d; animation: fxFace var(--dur, 30s) linear infinite; }
.fx-orbit-pill { transform: translate(-50%, -50%); display: inline-flex; align-items: center; gap: 8px; white-space: nowrap; background: #fff; border-radius: 999px; padding: 10px 16px; font-weight: 700; font-size: 14px; color: #1e293b; box-shadow: 0 18px 34px -20px rgba(3,105,161,.7); border: 1px solid #e3ebf3; }
@keyframes fxSpinZ { to { transform: rotateZ(360deg); } }
@keyframes fxFace { from { transform: rotateZ(0deg) rotateX(-66deg); } to { transform: rotateZ(-360deg) rotateX(-66deg); } }
.fx-core { position: absolute; left: 50%; top: 50%; width: 150px; height: 150px; margin: -75px 0 0 -75px; border-radius: 50%; display: grid; place-items: center; background: radial-gradient(circle at 35% 30%, #ffffff, #bfeafb 55%, ${SKY}); box-shadow: 0 0 0 14px rgba(34,195,243,.12), 0 0 0 30px rgba(34,195,243,.06), 0 40px 70px -30px rgba(3,105,161,.8); animation: fxCore 4s ease-in-out infinite; }
@keyframes fxCore { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-10px); } }

/* pricing */
.fx-grid3 { display: grid; grid-template-columns: repeat(auto-fit, minmax(290px, 1fr)); gap: 18px; }
.fx-price { border-radius: 30px; padding: 30px; background: #fff; border: 1px solid #e6edf4; display: flex; flex-direction: column; gap: 16px; position: relative; transition: transform .25s ease, box-shadow .25s ease; }
.fx-price:hover { transform: translateY(-6px); box-shadow: 0 34px 60px -40px rgba(15,23,42,.5); }
.fx-price.hl { background: radial-gradient(500px 300px at 80% 0%, #10314a, ${INK}); color: #fff; border-color: #0b1220; box-shadow: 0 40px 70px -40px rgba(3,40,80,.9); }
.fx-price.hl .fx-muted { color: #94a3b8; }
.fx-muted { color: #64748b; }
.fx-toggle { display: inline-flex; background: #fff; border: 1px solid #e2e8f0; border-radius: 999px; padding: 5px; }
.fx-toggle button { border: none; background: transparent; padding: 9px 18px; border-radius: 999px; font-weight: 700; color: #64748b; cursor: pointer; font-size: 14px; font-family: inherit; }
.fx-toggle button.on { background: ${INK}; color: #fff; }
.fx-faq details { border: 1px solid #e6edf4; border-radius: 20px; padding: 18px 22px; background: #fff; transition: box-shadow .2s ease; }
.fx-faq details[open] { box-shadow: 0 20px 40px -30px rgba(3,105,161,.5); }
.fx-faq summary { cursor: pointer; font-weight: 700; font-size: 16.5px; list-style: none; display: flex; justify-content: space-between; gap: 10px; }
.fx-faq summary::-webkit-details-marker { display: none; }
.fx-faq summary::after { content: '+'; color: ${SKY}; font-weight: 800; font-size: 20px; line-height: 1; transition: transform .2s ease; }
.fx-faq details[open] summary::after { transform: rotate(45deg); }

/* checkout */
.fx-ic { width: 46px; height: 46px; border-radius: 14px; display: grid; place-items: center; color: #fff; box-shadow: 0 12px 22px -12px rgba(15,23,42,.6); }
.fx-input { width: 100%; box-sizing: border-box; border: 1px solid #dbe3ec; border-radius: 12px; padding: 11px 13px; font-size: 14.5px; font-family: inherit; outline: none; background: #fff; }
.fx-input:focus { border-color: ${TEAL}; box-shadow: 0 0 0 3px rgba(2,132,199,.15); }
.fx-modal-bg { position: fixed; inset: 0; background: rgba(2,12,27,.55); backdrop-filter: blur(5px); z-index: 100; display: grid; place-items: center; padding: 16px; overflow-y: auto; animation: fxFade .2s ease; }
.fx-modal { background: #fff; border-radius: 24px; width: min(620px, 100%); box-shadow: 0 30px 80px -20px rgba(15,23,42,.5); overflow: hidden; animation: fxPop .3s cubic-bezier(.2,.8,.2,1.1); }
.fx-modal .fx-btn { border-radius: 12px; }
@keyframes fxFade { from { opacity: 0; } }
@keyframes fxPop { from { opacity: 0; transform: translateY(16px) scale(.96); } }
.fx-pay-opt { display: flex; align-items: center; gap: 10px; padding: 12px 14px; border: 1px solid #e2e8f0; border-radius: 12px; cursor: pointer; font-weight: 700; }
.fx-pay-opt.on { border-color: ${TEAL}; background: #f0f9ff; }
.fx-modal .fx-toggle button.on { background: ${INK}; }

.fx-mobile-only { display: none; }
@media (max-width: 1020px) {
  .fx-desk-only { display: none !important; }
  .fx-mobile-only { display: inline-flex; }
  .fx-logo { height: 46px; }
  .fx-nav.scrolled .fx-logo { height: 42px; }
  .fx-mobmenu { display: flex !important; }
  .fx-pill { padding-left: 18px; }
  .fx-ai-grid, .fx-how { grid-template-columns: 1fr; }
  .fx-how-sticky { position: static; }
  .fx-ai-grid { gap: 14px; }
  .fx-ai-steps { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .fx-ai-step { padding: 10px 12px; gap: 10px; }
  .fx-ai-step .fx-ai-num { width: 32px; height: 32px; border-radius: 10px; }
  .fx-ai-desc { display: none; }
  .fx-ai-mobdesc { display: block; grid-column: 1 / -1; color: #475569; font-size: 14px; line-height: 1.5; padding: 2px 4px; animation: fxPopIn .4s ease both; }
  .fx-feat-grid { grid-template-columns: 1fr; }
  .fx-cases { grid-template-columns: 1fr; }
  .fx-phone { width: 230px; }
}
@media (max-width: 640px) {
  .fx-ring { height: 310px; }
  .fx-rcard { width: 230px; left: -115px; }
  .fx-ai-scene { height: min(430px, calc(100vh - 330px)); }
  .fx-ai-stage { inset: -32% -46%; scale: .54; transform-origin: 50% 50%; }
  .fx-orbit-wrap { height: 420px; }
  .fx-phone { width: 210px; }
  #product .fx-phone { width: min(210px, calc((100vh - 400px) * 0.42)); }
  .fx-phones .fx-phone:not(.mid) { display: none; }
  .fx-sec { padding: 80px 0; }
}
@media (max-height: 560px) {
  .fx-sticky { position: static; }
  .fx-spacer { display: none; }
}
@media (prefers-reduced-motion: reduce) {
  .fx-site *, .fx-site *::before, .fx-site *::after { animation: none !important; transition: none !important; }
  .rv { opacity: 1; transform: none; }
}
`;

function T(de: boolean, en: string, deText: string) {
  return de ? deText : en;
}

/** soft blue particle network (pauses when the tab is hidden) */
function ParticleField({ rgb = '14,165,233', dots = 'rgba(255,255,255,.9)' }: { rgb?: string; dots?: string }) {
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
      const want = Math.round(Math.min(80, (w * h) / 18000));
      while (pts.length < want) pts.push({ x: Math.random() * w, y: Math.random() * h, vx: (Math.random() - 0.5) * 0.3, vy: (Math.random() - 0.5) * 0.3, r: Math.random() * 1.8 + 0.8 });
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
          if (d2 < 120 * 120) {
            ctx.strokeStyle = `rgba(${rgb},${0.14 * (1 - Math.sqrt(d2) / 120)})`;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
          }
        }
        const md = Math.hypot(a.x - mouse.x, a.y - mouse.y);
        if (md < 160) {
          ctx.strokeStyle = `rgba(${rgb},${0.3 * (1 - md / 160)})`;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(mouse.x, mouse.y);
          ctx.stroke();
        }
        ctx.fillStyle = dots;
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
  }, [rgb, dots]);
  return <canvas ref={ref} className="fx-particles" aria-hidden="true" />;
}

/** fade-up elements with class "rv" when they scroll into view (stagger via data-d) */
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

/** 3D tilt that follows the cursor */
function tiltMove(e: ReactMouseEvent<HTMLElement>, max = 6) {
  if (reducedMotion()) return;
  const el = e.currentTarget;
  const b = el.getBoundingClientRect();
  const px = (e.clientX - b.left) / b.width;
  const py = (e.clientY - b.top) / b.height;
  el.style.transform = `perspective(1000px) rotateX(${(0.5 - py) * max}deg) rotateY(${(px - 0.5) * max}deg) translateY(-4px)`;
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

/** draws a fixed-size "screen" (w x h design pixels) and scales it to the available width */
function Scaled({ w, h, children, style }: { w: number; h: number; children: ReactNode; style?: CSSProperties }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [s, setS] = useState(1);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const upd = () => setS(Math.max(0.1, el.clientWidth / w));
    upd();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(upd) : null;
    ro?.observe(el);
    window.addEventListener('resize', upd);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', upd);
    };
  }, [w]);
  return (
    <div ref={ref} style={{ width: '100%', height: h * s, position: 'relative', overflow: 'hidden', ...style }}>
      <div style={{ width: w, height: h, transform: `scale(${s})`, transformOrigin: '0 0', position: 'absolute', left: 0, top: 0 }}>{children}</div>
    </div>
  );
}

/** scroll-driven steps: a tall wrapper keeps its content sticky and turns scroll progress into a step index */
function useScrollStep(count: number) {
  const wrap = useRef<HTMLDivElement | null>(null);
  const spacer = useRef<HTMLDivElement | null>(null);
  const [i, setI] = useState(0);
  const [frac, setFrac] = useState(0);
  useEffect(() => {
    let raf = 0;
    const on = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const w = wrap.current;
        const sp = spacer.current;
        if (!w || !sp || sp.offsetHeight < 40) return;
        const p = (STICKY_TOP - w.getBoundingClientRect().top) / sp.offsetHeight;
        const q = Math.min(0.9999, Math.max(0, p)) * count;
        setI(Math.floor(q));
        setFrac(q - Math.floor(q));
      });
    };
    on();
    window.addEventListener('scroll', on, { passive: true });
    window.addEventListener('resize', on);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', on);
      window.removeEventListener('resize', on);
    };
  }, [count]);
  /** scroll so that step k is shown (used when a tab or step is clicked) */
  const jump = (k: number) => {
    const w = wrap.current;
    const sp = spacer.current;
    if (!w || !sp || sp.offsetHeight < 40) return setI(k);
    const top = window.scrollY + w.getBoundingClientRect().top - STICKY_TOP + ((k + 0.5) / count) * sp.offsetHeight;
    window.scrollTo({ top, behavior: reducedMotion() ? 'auto' : 'smooth' });
  };
  return { wrap, spacer, i, frac, jump };
}

/* ---------- HERO: 3D ring of product cards (drag to spin) ---------- */
function HeroRing({ de }: { de: boolean }) {
  const wrap = useRef<HTMLDivElement | null>(null);
  const cards = useRef<Array<HTMLDivElement | null>>([]);
  const st = useRef({ ang: 0, vel: 0.12, drag: false, lastX: 0, tiltX: -6, tiltY: 0 });

  const items: ReactNode[] = [
    <RingCard key="bank" icon={<Landmark size={18} />} grad="#10b981,#047857" title={T(de, 'Bank · March', 'Bank · März')} sub={T(de, '42 lines · 38 booked', '42 Zeilen · 38 gebucht')}>
      <div className="fx-mini" style={{ marginTop: 12 }}><i style={{ width: '90%' }} /></div>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: '#64748b', marginTop: 6 }}><span>{T(de, 'matched', 'zugeordnet')}</span><b style={{ color: INK }}>90 %</b></div>
    </RingCard>,
    <RingCard key="ai" icon={<Sparkles size={18} />} grad="#8b5cf6,#6d28d9" title={T(de, 'Receipt read by AI', 'Beleg per KI gelesen')} sub="Aral · 17,10 € · 19 %">
      <div style={{ display: 'flex', gap: 6, marginTop: 12, flexWrap: 'wrap' }}>
        {['OCR', 'Qwen VL', T(de, 'net + VAT = gross ✓', 'Netto + USt = Brutto ✓')].map((t) => (
          <span key={t} style={{ fontSize: 11, fontWeight: 700, padding: '4px 8px', borderRadius: 99, background: '#f1ecff', color: '#6d28d9' }}>{t}</span>
        ))}
      </div>
    </RingCard>,
    <RingCard key="skr" icon={<ShieldCheck size={18} />} grad="#0ea5e9,#0369a1" title="SKR03 · 4530" sub={T(de, 'Running vehicle costs · BU 9', 'Lfd. Kfz-Betriebskosten · BU 9')}>
      <div style={{ fontSize: 12, color: '#475569', marginTop: 10, background: '#f0f9ff', borderRadius: 10, padding: '7px 9px' }}>{T(de, 'Reason: rule “fuel” matched', 'Grund: Regel „Kraftstoff“')}</div>
    </RingCard>,
    <RingCard key="rev" icon={<CircleCheck size={18} />} grad="#f59e0b,#b45309" title={T(de, 'Review list', 'Prüfliste')} sub={T(de, '4 open · AI suggestion', '4 offen · KI-Vorschlag')}>
      <div style={{ display: 'flex', gap: 6, marginTop: 12 }}>
        <span style={{ flex: 1, textAlign: 'center', fontSize: 11.5, fontWeight: 700, padding: '6px 0', borderRadius: 10, background: INK, color: '#fff' }}>{T(de, 'Approve', 'Freigeben')}</span>
        <span style={{ flex: 1, textAlign: 'center', fontSize: 11.5, fontWeight: 700, padding: '6px 0', borderRadius: 10, background: '#f1f5f9' }}>{T(de, 'Ask client', 'Mandant fragen')}</span>
      </div>
    </RingCard>,
    <RingCard key="extf" icon={<FileSpreadsheet size={18} />} grad="#22c3f3,#0ea5e9" title="DATEV EXTF CSV" sub={T(de, 'Ready for Agenda', 'Bereit für Agenda')}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 12, fontSize: 12, fontWeight: 700, color: TEAL }}><Download size={14} /> EXTF_Buchungsstapel_03.csv</div>
    </RingCard>,
    <RingCard key="cash" icon={<Wallet size={18} />} grad="#14b8a6,#0f766e" title={T(de, 'Cash book · Feb', 'Kassenbuch · Feb')} sub={T(de, '31 entries filled by OCR + AI', '31 Einträge per OCR + KI')}>
      <div style={{ display: 'flex', gap: 8, marginTop: 10, fontSize: 12 }}>
        <span style={{ flex: 1, background: '#ecfdf5', color: '#047857', borderRadius: 10, padding: '6px 8px', fontWeight: 700 }}>+ 2.340 €</span>
        <span style={{ flex: 1, background: '#fef2f2', color: '#b91c1c', borderRadius: 10, padding: '6px 8px', fontWeight: 700 }}>− 1.120 €</span>
      </div>
    </RingCard>,
    <RingCard key="push" icon={<Bell size={18} />} grad="#f43f5e,#be123c" title={T(de, 'Push to the client', 'Push an den Mandanten')} sub={T(de, 'Receipt missing: TELEKOM 59,90 €', 'Beleg fehlt: TELEKOM 59,90 €')}>
      <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 10 }}>{T(de, 'Client uploads it in the app – done.', 'Mandant lädt in der App hoch – fertig.')}</div>
    </RingCard>,
    <RingCard key="bot" icon={<Bot size={18} />} grad="#6366f1,#4338ca" title={T(de, 'AI assistant', 'KI-Assistent')} sub={T(de, '“What does this letter mean?”', '„Was bedeutet dieser Brief?“')}>
      <div style={{ fontSize: 11.5, color: '#334155', marginTop: 10, background: '#eef2ff', borderRadius: 10, padding: '7px 9px' }}>{T(de, 'Tax office reminder – due 15.04.', 'Erinnerung Finanzamt – fällig 15.04.')}</div>
    </RingCard>,
  ];
  const n = items.length;

  useEffect(() => {
    const s = st.current;
    let raf = 0;
    const R = () => {
      const w = wrap.current?.clientWidth || 1000;
      return w < 640 ? Math.max(150, w * 0.46) : Math.max(260, Math.min(520, w * 0.42));
    };
    const draw = () => {
      const r = R();
      for (let i = 0; i < n; i++) {
        const el = cards.current[i];
        if (!el) continue;
        const th = ((s.ang + (360 / n) * i) * Math.PI) / 180;
        const x = Math.sin(th) * r;
        const z = Math.cos(th) * r;
        const k = (z + r) / (2 * r); // 0 back … 1 front
        el.style.transform = `translate3d(${x}px, ${(1 - k) * -26}px, ${z}px) rotateY(${((((((th * 180) / Math.PI) % 360) + 540) % 360) - 180) * 0.35}deg)`;
        el.style.opacity = String(0.25 + k * 0.75);
        el.style.zIndex = String(Math.round(k * 100));
        el.style.filter = k < 0.35 ? 'blur(1.5px)' : 'none';
      }
      const stage = wrap.current?.querySelector('.fx-ring-stage') as HTMLElement | null;
      if (stage) stage.style.transform = `rotateX(${s.tiltX}deg) rotateY(${s.tiltY}deg)`;
    };
    const loop = () => {
      if (!s.drag) {
        s.ang += s.vel;
        s.vel += (0.12 - s.vel) * 0.02; // ease back to the normal speed after a drag
      }
      draw();
      raf = requestAnimationFrame(loop);
    };
    if (reducedMotion()) {
      draw();
      return;
    }
    raf = requestAnimationFrame(loop);
    const onVis = () => {
      cancelAnimationFrame(raf);
      if (!document.hidden) raf = requestAnimationFrame(loop);
    };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('resize', draw);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('resize', draw);
    };
  }, [n]);

  const s = st.current;
  return (
    <div
      ref={wrap}
      className="fx-ring"
      onPointerDown={(e) => {
        s.drag = true;
        s.lastX = e.clientX;
        (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
      }}
      onPointerMove={(e) => {
        const b = e.currentTarget.getBoundingClientRect();
        s.tiltX = -6 + ((e.clientY - b.top) / b.height - 0.5) * -8;
        s.tiltY = ((e.clientX - b.left) / b.width - 0.5) * 6;
        if (!s.drag) return;
        const dx = e.clientX - s.lastX;
        s.lastX = e.clientX;
        s.ang += dx * 0.25;
        s.vel = dx * 0.25;
      }}
      onPointerUp={() => (s.drag = false)}
      onPointerCancel={() => (s.drag = false)}
      onPointerLeave={() => {
        s.drag = false;
        s.tiltX = -6;
        s.tiltY = 0;
      }}
      aria-label={T(de, 'FinTax features in 3D – drag to turn', 'FinTax-Funktionen in 3D – ziehen zum Drehen')}
    >
      <div className="fx-ring-floor" />
      <div className="fx-ring-stage">
        {items.map((it, i) => (
          <div key={i} ref={(el) => { cards.current[i] = el; }} className="fx-rcard">
            {it}
          </div>
        ))}
      </div>
    </div>
  );
}

function RingCard({ icon, grad, title, sub, children }: { icon: ReactNode; grad: string; title: string; sub: string; children?: ReactNode }) {
  const [a, b] = grad.split(',');
  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 11 }}>
        <div className="fx-ic" style={{ width: 40, height: 40, borderRadius: 13, background: `linear-gradient(135deg, ${a}, ${b})` }}>{icon}</div>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 700, fontSize: 15 }}>{title}</div>
          <div style={{ fontSize: 12.5, color: '#64748b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{sub}</div>
        </div>
      </div>
      {children}
    </>
  );
}

/* ---------- AI ACCOUNTING: how the AI books one receipt (animated 3D scene) ---------- */
function AiBooking({ de }: { de: boolean }) {
  const { wrap, spacer, i: step, frac, jump } = useScrollStep(4);
  const [rot, setRot] = useState({ x: 6, y: -10 });

  const steps = [
    { icon: <ScanLine size={18} />, t: T(de, 'Read', 'Lesen'), d: T(de, 'Text from digital PDFs, OCR for scans and photos. Pages OCR is unsure about are read again by our local vision AI (Qwen VL on Ollama).', 'Text aus digitalen PDFs, OCR für Scans und Fotos. Unsichere Seiten liest unsere lokale Bild-KI (Qwen VL auf Ollama) noch einmal.') },
    { icon: <Sparkles size={18} />, t: T(de, 'Understand', 'Verstehen'), d: T(de, 'Vendor, date, gross, VAT rate and payment are extracted and cross-checked: net + VAT must equal gross.', 'Lieferant, Datum, Brutto, Steuersatz und Zahlart werden erkannt und geprüft: Netto + USt muss Brutto ergeben.') },
    { icon: <ShieldCheck size={18} />, t: T(de, 'Book', 'Buchen'), d: T(de, 'The receipt is matched to the bank line. An SKR03 rule chooses account and BU key – always with a reason you can show (GoBD).', 'Der Beleg wird der Bankzeile zugeordnet. Eine SKR03-Regel wählt Konto und BU-Schlüssel – immer mit nachvollziehbarer Begründung (GoBD).') },
    { icon: <FileSpreadsheet size={18} />, t: T(de, 'Export', 'Exportieren'), d: T(de, 'The booking goes into the DATEV EXTF Buchungsstapel. Unsure cases wait in the review list – the AI only suggests.', 'Die Buchung landet im DATEV-EXTF-Buchungsstapel. Unsicheres wartet in der Prüfliste – die KI schlägt nur vor.') },
  ];

  const onMove = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (reducedMotion()) return;
    const b = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - b.left) / b.width - 0.5;
    const py = (e.clientY - b.top) / b.height - 0.5;
    setRot({ x: 6 - py * 10, y: -10 + px * 16 });
  };

  const show = (i: number) => ({ opacity: step >= i ? 1 : 0, pointerEvents: 'none' as const });

  return (
    <div ref={wrap} className="fx-scrolly">
    <div className="fx-sticky">
    <div className="fx-ai-grid">
      <div className="fx-ai-steps">
        {steps.map((s, i) => (
          <div key={s.t} className="rv" data-d={String(i * 90)}>
          <div
            className={`fx-ai-step${step === i ? ' on' : ''}`}
            onClick={() => jump(i)}
          >
            <div className="fx-ai-num">{s.icon}</div>
            <div>
              <div style={{ fontWeight: 700, fontSize: 18 }}>
                <span style={{ color: '#94a3b8', marginRight: 8 }}>0{i + 1}</span>
                {s.t}
              </div>
              <div className="fx-ai-desc" style={{ color: '#475569', fontSize: 14.5, lineHeight: 1.55, marginTop: 4 }}>{s.d}</div>
              <div className="fx-ai-bar"><i style={{ width: step === i ? `${Math.max(6, frac * 100)}%` : '0%' }} /></div>
            </div>
          </div>
          </div>
        ))}
        <div className="fx-ai-mobdesc fx-mobile-only" key={step}>{steps[step].d}</div>
      </div>

      <div className="fx-ai-scene rv" data-d="120" onMouseMove={onMove} onMouseLeave={() => setRot({ x: 6, y: -10 })}>
        <div className="fx-ai-stage" style={{ transform: `rotateX(${rot.x}deg) rotateY(${rot.y}deg)` }}>
          {/* receipt */}
          <div className="fx-ai-panel fx-receipt" style={{ left: '6%', top: '8%', width: 220, padding: '18px 18px 14px', transform: 'translateZ(20px) rotateZ(-3deg)', overflow: 'hidden' }}>
            {step === 0 && <div className="fx-scan" />}
            <div style={{ textAlign: 'center', fontWeight: 800, letterSpacing: '.12em', color: INK }}>ARAL</div>
            <div style={{ textAlign: 'center', fontSize: 11, color: '#94a3b8' }}>Station Hamburg-Nord</div>
            <div style={{ borderTop: '1px dashed #cbd5e1', margin: '10px 0' }} />
            <div style={{ display: 'flex', justifyContent: 'space-between' }}><span className={step >= 1 ? 'fx-hl' : ''}>03.02.2026</span><span>14:12</span></div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6 }}><span>Super E10 9,85 l</span><span>17,10</span></div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 4, color: '#64748b' }}><span>Netto</span><span>14,37</span></div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 4, color: '#64748b' }}><span className={step >= 1 ? 'fx-hl' : ''}>MwSt 19 %</span><span>2,73</span></div>
            <div style={{ borderTop: '1px dashed #cbd5e1', margin: '10px 0' }} />
            <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800, color: INK }}><span>SUMME EUR</span><span className={step >= 1 ? 'fx-hl' : ''}>17,10</span></div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 4, color: '#64748b' }}><span>Karte</span><span>**** 4021</span></div>
            <div style={{ marginTop: 12, height: 22, background: 'repeating-linear-gradient(90deg, #0b1220 0 2px, transparent 2px 4px, #0b1220 4px 5px, transparent 5px 8px)', opacity: 0.75 }} />
          </div>

          {/* step 1: fields */}
          <div className="fx-ai-panel" style={{ ...show(1), right: '6%', top: '6%', width: 250, padding: 16, transform: `translateZ(${step >= 1 ? 90 : 20}px)` }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, marginBottom: 6 }}>
              <Sparkles size={16} color="#7c3aed" /> {T(de, 'Read by OCR + AI', 'Gelesen per OCR + KI')}
            </div>
            {[
              [T(de, 'Vendor', 'Lieferant'), 'Aral'],
              [T(de, 'Date', 'Datum'), '03.02.2026'],
              [T(de, 'Gross', 'Brutto'), '17,10 €'],
              [T(de, 'VAT', 'USt'), '19 % · 2,73 €'],
              [T(de, 'Paid by', 'Bezahlt'), T(de, 'Card', 'Karte')],
            ].map(([k, v], i) => (
              <div key={k} className={`fx-field${step >= 1 ? ' fx-pop' : ''}`} style={{ animationDelay: `${i * 90}ms` }}>
                <span style={{ color: '#64748b' }}>{k}</span>
                <b>{v}</b>
              </div>
            ))}
            <div style={{ marginTop: 8, fontSize: 12, fontWeight: 700, color: '#047857', display: 'flex', alignItems: 'center', gap: 6 }}>
              <CircleCheck size={14} /> 14,37 + 2,73 = 17,10
            </div>
          </div>

          {/* step 2: booking rule */}
          <div className="fx-ai-panel" style={{ ...show(2), left: '10%', bottom: '18%', width: 270, padding: 16, transform: `translateZ(${step >= 2 ? 130 : 30}px)` }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div className="fx-ic" style={{ width: 38, height: 38, borderRadius: 12, background: `linear-gradient(135deg, ${CYAN}, ${SKY})` }}><ShieldCheck size={18} /></div>
              <div>
                <div style={{ fontWeight: 700 }}>SKR03 4530 → 1200</div>
                <div style={{ fontSize: 12, color: '#64748b' }}>{T(de, 'Running vehicle costs · Bank', 'Lfd. Kfz-Betriebskosten · Bank')}</div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 6, marginTop: 10, flexWrap: 'wrap' }}>
              {['BU 9 · 19 % VSt', T(de, 'bank line 03.02. matched', 'Bankzeile 03.02. zugeordnet')].map((t) => (
                <span key={t} style={{ fontSize: 11.5, fontWeight: 700, padding: '4px 9px', borderRadius: 99, background: '#e0f2fe', color: TEAL_D }}>{t}</span>
              ))}
            </div>
            <div style={{ fontSize: 12, color: '#475569', marginTop: 8 }}>{T(de, 'Reason: rule “fuel” (Super E10)', 'Grund: Regel „Kraftstoff“ (Super E10)')}</div>
          </div>

          {/* step 3: EXTF */}
          <div className="fx-ai-panel" style={{ ...show(3), right: '5%', bottom: '7%', width: 300, padding: 14, background: INK, color: '#e2e8f0', transform: `translateZ(${step >= 3 ? 170 : 40}px)` }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, color: '#fff', marginBottom: 8 }}>
              <FileSpreadsheet size={16} color={CYAN} /> EXTF · Buchungsstapel
            </div>
            <div style={{ fontFamily: 'ui-monospace, Menlo, Consolas, monospace', fontSize: 11, lineHeight: 1.6, color: '#7dd3fc', wordBreak: 'break-all' }}>
              17,10;S;EUR;;;;4530;1200;9;0302;A-0217;;;Aral Super E10
            </div>
            <div style={{ marginTop: 8, fontSize: 12, color: '#94a3b8', display: 'flex', alignItems: 'center', gap: 6 }}>
              <CircleCheck size={13} color="#34d399" /> {T(de, 'ready for Agenda', 'bereit für Agenda')}
            </div>
          </div>

          {/* beams */}
          {step >= 1 && <div className="fx-beam" style={{ left: '40%', top: '22%', width: '16%', transform: 'translateZ(60px)' }} />}
          {step >= 3 && <div className="fx-beam" style={{ left: '52%', bottom: '28%', width: '12%', transform: 'translateZ(150px) rotate(18deg)' }} />}
        </div>
      </div>
    </div>
    </div>
    <div ref={spacer} className="fx-spacer" style={{ height: '180vh' }} />
    </div>
  );
}

/* ---------- PRODUCT SHOWCASE: screens drawn in code with demo data ---------- */
const shotFont: CSSProperties = { fontFamily: 'Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif', color: INK };

function SideItem({ icon, label, on }: { icon: ReactNode; label: string; on?: boolean }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 12px', borderRadius: 10, fontSize: 13.5, fontWeight: on ? 700 : 500, background: on ? 'rgba(34,195,243,.14)' : 'transparent', color: on ? '#fff' : '#94a3b8' }}>
      {icon}
      {label}
    </div>
  );
}

function Stat({ label, value, tone, icon }: { label: string; value: string; tone: string; icon: ReactNode }) {
  return (
    <div style={{ flex: 1, background: '#fff', border: '1px solid #e8eef4', borderRadius: 14, padding: '12px 14px', display: 'flex', gap: 10, alignItems: 'center' }}>
      <div style={{ width: 34, height: 34, borderRadius: 10, display: 'grid', placeItems: 'center', background: `${tone}1f`, color: tone }}>{icon}</div>
      <div>
        <div style={{ fontSize: 11.5, color: '#64748b' }}>{label}</div>
        <div style={{ fontSize: 19, fontWeight: 800 }}>{value}</div>
      </div>
    </div>
  );
}

function Tag({ children, tone }: { children: ReactNode; tone: 'ok' | 'warn' | 'ai' | 'info' }) {
  const c = { ok: ['#ecfdf5', '#047857'], warn: ['#fffbeb', '#b45309'], ai: ['#f3efff', '#6d28d9'], info: ['#e0f2fe', '#075985'] }[tone];
  return <span style={{ fontSize: 11, fontWeight: 700, padding: '3px 8px', borderRadius: 99, background: c[0], color: c[1], whiteSpace: 'nowrap' }}>{children}</span>;
}

function AdminShot({ de }: { de: boolean }) {
  const rows = [
    { d: '25.03.', c: 'Muster Bau GmbH', t: 'ESSO STATION 4711', a: '−25,06', k: '4530 · BU 9', s: 'ok' as const, st: T(de, 'booked', 'gebucht') },
    { d: '21.03.', c: 'Muster Bau GmbH', t: 'SB-EINZAHLUNG', a: '+1.035,00', k: '1360', s: 'ok' as const, st: T(de, 'booked', 'gebucht') },
    { d: '19.03.', c: 'Beispiel Café UG', t: 'PHOTOGRID.INC', a: '−7,96', k: T(de, 'AI: 4806', 'KI: 4806'), s: 'ai' as const, st: T(de, 'review', 'prüfen') },
    { d: '18.03.', c: 'Beispiel Café UG', t: 'METRO DEUTSCHLAND', a: '−412,30', k: '3400 · BU 8', s: 'ok' as const, st: T(de, 'booked', 'gebucht') },
    { d: '14.03.', c: 'Demo Taxi e.K.', t: 'TELEKOM DEUTSCHLAND', a: '−59,90', k: T(de, 'receipt missing', 'Beleg fehlt'), s: 'warn' as const, st: T(de, 'asked', 'angefragt') },
    { d: '12.03.', c: 'Demo Taxi e.K.', t: 'AMAZON EU S.A.R.L.', a: '−89,99', k: T(de, 'AI: 4980', 'KI: 4980'), s: 'ai' as const, st: T(de, 'review', 'prüfen') },
    { d: '10.03.', c: 'Muster Bau GmbH', t: 'HORNBACH BAUMARKT', a: '−318,40', k: '3400 · BU 9', s: 'ok' as const, st: T(de, 'booked', 'gebucht') },
    { d: '08.03.', c: 'Beispiel Café UG', t: 'LOHN 02/2026', a: '−2.140,00', k: '1755', s: 'ok' as const, st: T(de, 'booked', 'gebucht') },
    { d: '05.03.', c: 'Demo Taxi e.K.', t: 'SHELL 1032 HAMBURG', a: '−64,12', k: '4530 · BU 9', s: 'ok' as const, st: T(de, 'booked', 'gebucht') },
  ];
  return (
    <div style={{ ...shotFont, display: 'flex', height: 640, background: '#f4f7fa' }}>
      <div style={{ width: 210, background: INK, padding: '16px 12px', display: 'flex', flexDirection: 'column', gap: 2 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#fff', fontWeight: 800, fontSize: 17, padding: '4px 8px 16px' }}>
          <img src={fintaxRound} alt="" style={{ width: 30, height: 30, borderRadius: '50%' }} /> FinTax
        </div>
        <SideItem icon={<LayoutDashboard size={16} />} label="Dashboard" on />
        <SideItem icon={<Users size={16} />} label={T(de, 'Clients', 'Mandanten')} />
        <SideItem icon={<Landmark size={16} />} label={T(de, 'Bank & receipts', 'Bank & Belege')} />
        <SideItem icon={<CircleCheck size={16} />} label={T(de, 'Review list', 'Prüfliste')} />
        <SideItem icon={<FileSpreadsheet size={16} />} label="EXTF Export" />
        <SideItem icon={<Briefcase size={16} />} label={T(de, 'Payroll', 'Lohn')} />
        <SideItem icon={<FileText size={16} />} label={T(de, 'Contracts', 'Verträge')} />
        <SideItem icon={<Mail size={16} />} label={T(de, 'Correspondence', 'Korrespondenz')} />
        <SideItem icon={<CalendarDays size={16} />} label={T(de, 'Calendar', 'Kalender')} />
      </div>
      <div style={{ flex: 1, padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div>
            <div style={{ fontSize: 21, fontWeight: 800 }}>{T(de, 'Good morning, FinTax team', 'Guten Morgen, FinTax-Team')}</div>
            <div style={{ fontSize: 13, color: '#64748b' }}>{T(de, 'March 2026 · 3 demo clients', 'März 2026 · 3 Demo-Mandanten')}</div>
          </div>
          <div style={{ flex: 1 }} />
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: '#fff', border: '1px solid #e8eef4', borderRadius: 10, padding: '8px 12px', fontSize: 12.5, color: '#94a3b8', width: 200 }}>
            <Search size={14} /> {T(de, 'Search client …', 'Mandant suchen …')}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, background: INK, color: '#fff', borderRadius: 10, padding: '9px 14px', fontSize: 12.5, fontWeight: 700 }}>
            <Download size={14} /> {T(de, 'Export EXTF', 'EXTF exportieren')}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 12 }}>
          <Stat label={T(de, 'Bank lines', 'Bankzeilen')} value="128" tone="#0ea5e9" icon={<Landmark size={17} />} />
          <Stat label={T(de, 'Auto-booked', 'Automatisch gebucht')} value="91 %" tone="#10b981" icon={<CircleCheck size={17} />} />
          <Stat label={T(de, 'To review', 'Zu prüfen')} value="7" tone="#f59e0b" icon={<Clock size={17} />} />
          <Stat label={T(de, 'Receipts missing', 'Belege fehlen')} value="3" tone="#f43f5e" icon={<Receipt size={17} />} />
        </div>
        <div style={{ display: 'flex', gap: 14, flex: 1, minHeight: 0 }}>
          <div style={{ flex: 1, background: '#fff', border: '1px solid #e8eef4', borderRadius: 16, padding: 14, display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
              <div style={{ fontWeight: 800, fontSize: 15 }}>{T(de, 'Bookings · March', 'Buchungen · März')}</div>
              <Tag tone="ai">{T(de, 'AI suggestions are never applied automatically', 'KI-Vorschläge werden nie automatisch übernommen')}</Tag>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '56px 1.1fr 1.4fr 90px 120px 80px', gap: 8, fontSize: 11.5, color: '#94a3b8', fontWeight: 700, padding: '6px 4px', borderBottom: '1px solid #eef3f7' }}>
              <span>{T(de, 'Date', 'Datum')}</span><span>{T(de, 'Client', 'Mandant')}</span><span>{T(de, 'Text', 'Buchungstext')}</span><span style={{ textAlign: 'right' }}>EUR</span><span>{T(de, 'Account', 'Konto')}</span><span>Status</span>
            </div>
            {rows.map((r) => (
              <div key={r.t} style={{ display: 'grid', gridTemplateColumns: '56px 1.1fr 1.4fr 90px 120px 80px', gap: 8, fontSize: 12.5, padding: '9px 4px', borderBottom: '1px solid #f3f6f9', alignItems: 'center' }}>
                <span style={{ color: '#64748b' }}>{r.d}</span>
                <span style={{ fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.c}</span>
                <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.t}</span>
                <span style={{ textAlign: 'right', fontWeight: 700, color: r.a.startsWith('+') ? '#047857' : INK, fontVariantNumeric: 'tabular-nums' }}>{r.a}</span>
                <span><Tag tone={r.s === 'ok' ? 'info' : r.s}>{r.k}</Tag></span>
                <span><Tag tone={r.s}>{r.st}</Tag></span>
              </div>
            ))}
          </div>
          <div style={{ width: 250, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ background: '#fff', border: '1px solid #e8eef4', borderRadius: 16, padding: 14 }}>
              <div style={{ fontWeight: 800, fontSize: 14, marginBottom: 10 }}>{T(de, 'Months', 'Monate')}</div>
              {[
                ['Muster Bau GmbH', 100, T(de, 'locked', 'gesperrt')],
                ['Beispiel Café UG', 82, T(de, 'review', 'prüfen')],
                ['Demo Taxi e.K.', 64, T(de, 'missing', 'fehlt')],
              ].map(([n, p, s]) => (
                <div key={String(n)} style={{ marginBottom: 10 }}>
                  <div style={{ display: 'flex', fontSize: 12, marginBottom: 4 }}><span style={{ flex: 1, fontWeight: 600 }}>{n}</span><span style={{ color: '#64748b' }}>{s}</span></div>
                  <div className="fx-mini"><i style={{ width: `${p}%` }} /></div>
                </div>
              ))}
            </div>
            <div style={{ background: 'linear-gradient(160deg, #0b1220, #10314a)', color: '#e2e8f0', borderRadius: 16, padding: 14 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, fontSize: 14, color: '#fff' }}><Bot size={16} color={CYAN} /> {T(de, 'AI suggestion', 'KI-Vorschlag')}</div>
              <div style={{ fontSize: 12, marginTop: 8, lineHeight: 1.5 }}>{T(de, 'PHOTOGRID.INC looks like a software subscription → 4806. Please check.', 'PHOTOGRID.INC sieht nach Software-Abo aus → 4806. Bitte prüfen.')}</div>
              <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
                <span style={{ flex: 1, textAlign: 'center', background: CYAN, color: INK, borderRadius: 8, padding: '6px 0', fontSize: 11.5, fontWeight: 800 }}>{T(de, 'Accept', 'Übernehmen')}</span>
                <span style={{ flex: 1, textAlign: 'center', background: 'rgba(255,255,255,.1)', borderRadius: 8, padding: '6px 0', fontSize: 11.5, fontWeight: 700 }}>{T(de, 'Ask client', 'Mandant fragen')}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function ClientShot({ de }: { de: boolean }) {
  const rows = [
    { d: '03.02.2026', t: 'Aral Super E10', a: '−17,10', tags: [['ai', T(de, 'read by AI', 'per KI gelesen')], ['info', T(de, 'card', 'Karte')]] },
    { d: '05.02.2026', t: T(de, 'Daily takings', 'Tageseinnahmen'), a: '+640,00', tags: [['ok', T(de, 'income', 'Einnahme')]] },
    { d: '07.02.2026', t: 'Metro Cash & Carry', a: '−212,48', tags: [['ai', T(de, 'read by AI', 'per KI gelesen')]] },
    { d: '09.02.2026', t: 'Deutsche Post', a: '−11,60', tags: [['warn', T(de, 'check amount', 'Betrag prüfen')]] },
    { d: '12.02.2026', t: T(de, 'Daily takings', 'Tageseinnahmen'), a: '+705,50', tags: [['ok', T(de, 'income', 'Einnahme')]] },
    { d: '14.02.2026', t: 'Shell Hamburg', a: '−52,30', tags: [['ai', T(de, 'read by AI', 'per KI gelesen')], ['info', T(de, 'card', 'Karte')]] },
    { d: '17.02.2026', t: T(de, 'Office supplies', 'Bürobedarf'), a: '−23,90', tags: [['ok', T(de, 'checked', 'geprüft')]] },
    { d: '19.02.2026', t: T(de, 'Daily takings', 'Tageseinnahmen'), a: '+995,00', tags: [['ok', T(de, 'income', 'Einnahme')]] },
  ];
  return (
    <div style={{ ...shotFont, display: 'flex', height: 640, background: '#f4f7fa' }}>
      <div style={{ width: 210, background: '#fff', borderRight: '1px solid #e8eef4', padding: '16px 12px', display: 'flex', flexDirection: 'column', gap: 2 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, fontSize: 17, padding: '4px 8px 16px' }}>
          <img src={fintaxRound} alt="" style={{ width: 30, height: 30, borderRadius: '50%' }} /> {T(de, 'My FinTax', 'Mein FinTax')}
        </div>
        {[
          [<LayoutDashboard size={16} key="a" />, T(de, 'Overview', 'Übersicht'), false],
          [<Landmark size={16} key="b" />, 'Bank', false],
          [<Wallet size={16} key="c" />, T(de, 'Cash book', 'Kasse'), true],
          [<Briefcase size={16} key="d" />, T(de, 'Payroll', 'Lohn'), false],
          [<FileText size={16} key="e" />, T(de, 'Contracts', 'Verträge'), false],
          [<Mail size={16} key="f" />, T(de, 'Correspondence', 'Post'), false],
          [<Receipt size={16} key="g" />, T(de, 'Invoices', 'Rechnungen'), false],
          [<Bot size={16} key="h" />, T(de, 'AI assistant', 'KI-Assistent'), false],
        ].map(([ic, l, on]) => (
          <div key={String(l)} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 12px', borderRadius: 10, fontSize: 13.5, fontWeight: on ? 700 : 500, background: on ? '#e0f2fe' : 'transparent', color: on ? TEAL_D : '#475569' }}>
            {ic as ReactNode}
            {l as string}
          </div>
        ))}
      </div>
      <div style={{ flex: 1, padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div>
            <div style={{ fontSize: 21, fontWeight: 800 }}>{T(de, 'Cash book · February 2026', 'Kassenbuch · Februar 2026')}</div>
            <div style={{ fontSize: 13, color: '#64748b' }}>Demo Café UG · {T(de, 'client portal', 'Mandantenportal')}</div>
          </div>
          <div style={{ flex: 1 }} />
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, background: INK, color: '#fff', borderRadius: 10, padding: '9px 14px', fontSize: 12.5, fontWeight: 700 }}>
            <Upload size={14} /> {T(de, 'Upload receipts', 'Belege hochladen')}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 12 }}>
          <Stat label={T(de, 'Income', 'Einnahmen')} value="2.340,50 €" tone="#10b981" icon={<TrendingUp size={17} />} />
          <Stat label={T(de, 'Expenses', 'Ausgaben')} value="1.120,18 €" tone="#f43f5e" icon={<TrendingDown size={17} />} />
          <Stat label={T(de, 'Paid by card', 'Per Karte')} value="286,40 €" tone="#0ea5e9" icon={<CreditCard size={17} />} />
          <Stat label={T(de, 'Open questions', 'Offene Fragen')} value="2" tone="#f59e0b" icon={<MessageSquare size={17} />} />
        </div>
        <div style={{ display: 'flex', gap: 14, flex: 1, minHeight: 0 }}>
          <div style={{ flex: 1, background: '#fff', border: '1px solid #e8eef4', borderRadius: 16, padding: 14 }}>
            <div style={{ fontWeight: 800, fontSize: 15, marginBottom: 8 }}>{T(de, 'Entries', 'Einträge')}</div>
            {rows.map((r) => (
              <div key={r.d + r.t} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '11px 4px', borderBottom: '1px solid #f3f6f9', fontSize: 13 }}>
                <span style={{ color: '#64748b', width: 84 }}>{r.d}</span>
                <span style={{ flex: 1, fontWeight: 600 }}>{r.t}</span>
                <span style={{ display: 'flex', gap: 5 }}>{r.tags.map(([tn, tx]) => <Tag key={tx} tone={tn as 'ok'}>{tx}</Tag>)}</span>
                <span style={{ width: 80, textAlign: 'right', fontWeight: 700, color: r.a.startsWith('+') ? '#047857' : INK }}>{r.a}</span>
              </div>
            ))}
          </div>
          <div style={{ width: 260, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ border: '2px dashed #9bd8f3', background: '#f0f9ff', borderRadius: 16, padding: 18, textAlign: 'center' }}>
              <div style={{ width: 46, height: 46, borderRadius: 14, margin: '0 auto', display: 'grid', placeItems: 'center', background: '#fff', color: SKY }}><Upload size={20} /></div>
              <div style={{ fontWeight: 800, fontSize: 13.5, marginTop: 10 }}>{T(de, 'Drop receipts here', 'Belege hier ablegen')}</div>
              <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 4 }}>{T(de, 'PDF or photo · also 38 pages at once', 'PDF oder Foto · auch 38 Seiten auf einmal')}</div>
            </div>
            <div style={{ background: '#fff', border: '1px solid #e8eef4', borderRadius: 16, padding: 14 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, fontSize: 13.5 }}><Sparkles size={15} color="#7c3aed" /> {T(de, 'Reading 022026_Belege.pdf', 'Lese 022026_Belege.pdf')}</div>
              <div className="fx-mini" style={{ marginTop: 10 }}><i style={{ width: '72%' }} /></div>
              <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 6 }}>{T(de, 'Page 27 of 38 · OCR + AI', 'Seite 27 von 38 · OCR + KI')}</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function PhoneShot({ de, kind }: { de: boolean; kind: 'home' | 'scan' | 'chat' }) {
  const status = (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 22px 6px', fontSize: 12, fontWeight: 700 }}>
      <span>9:41</span>
      <span style={{ display: 'flex', gap: 4, alignItems: 'center' }}><Signal size={12} /><Wifi size={12} /><BatteryFull size={14} /></span>
    </div>
  );
  if (kind === 'home')
    return (
      <div style={{ ...shotFont, height: 560, background: 'linear-gradient(180deg, #dff3fc, #f4f8fb 40%)' }}>
        {status}
        <div style={{ padding: '8px 18px' }}>
          <div style={{ fontSize: 12.5, color: '#64748b' }}>{T(de, 'Hello', 'Hallo')} 👋</div>
          <div style={{ fontSize: 20, fontWeight: 800 }}>Demo Café UG</div>
          <div style={{ marginTop: 12, background: INK, color: '#fff', borderRadius: 18, padding: 14 }}>
            <div style={{ fontSize: 11.5, color: '#94a3b8' }}>{T(de, 'February 2026', 'Februar 2026')}</div>
            <div style={{ fontSize: 22, fontWeight: 800, marginTop: 2 }}>+1.220,32 €</div>
            <div className="fx-mini" style={{ marginTop: 10, background: 'rgba(255,255,255,.15)' }}><i style={{ width: '86%' }} /></div>
            <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 6 }}>{T(de, '86 % of receipts uploaded', '86 % der Belege hochgeladen')}</div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 12 }}>
            {[
              [<Camera size={18} key="1" />, T(de, 'Scan receipt', 'Beleg scannen'), '#0ea5e9'],
              [<Landmark size={18} key="2" />, 'Bank', '#10b981'],
              [<Wallet size={18} key="3" />, T(de, 'Cash book', 'Kasse'), '#f59e0b'],
              [<MessageSquare size={18} key="4" />, T(de, 'Messages', 'Nachrichten'), '#8b5cf6'],
            ].map(([ic, l, c]) => (
              <div key={String(l)} style={{ background: '#fff', borderRadius: 16, padding: 12, border: '1px solid #e8eef4' }}>
                <div style={{ width: 34, height: 34, borderRadius: 11, display: 'grid', placeItems: 'center', background: `${c}1f`, color: c as string }}>{ic as ReactNode}</div>
                <div style={{ fontSize: 12.5, fontWeight: 700, marginTop: 8 }}>{l as string}</div>
              </div>
            ))}
          </div>
          <div style={{ marginTop: 12, background: '#fff', borderRadius: 16, padding: 12, border: '1px solid #fde68a', display: 'flex', gap: 10, alignItems: 'center' }}>
            <Bell size={18} color="#b45309" />
            <div style={{ fontSize: 11.5 }}>
              <b>{T(de, 'Receipt missing', 'Beleg fehlt')}</b>
              <div style={{ color: '#64748b' }}>TELEKOM · 59,90 € · 14.02.</div>
            </div>
          </div>
        </div>
      </div>
    );
  if (kind === 'scan')
    return (
      <div style={{ ...shotFont, height: 560, background: '#0b1220', color: '#fff', position: 'relative' }}>
        {status}
        <div style={{ textAlign: 'center', fontWeight: 700, fontSize: 14, marginTop: 6 }}>{T(de, 'Scan receipt', 'Beleg scannen')}</div>
        <div style={{ position: 'relative', margin: '18px 26px', height: 232, borderRadius: 18, background: '#f8fafc', color: '#334155', padding: '18px 16px', fontFamily: 'ui-monospace, Menlo, Consolas, monospace', fontSize: 11, overflow: 'hidden' }}>
          <div className="fx-scan" />
          <div style={{ textAlign: 'center', fontWeight: 800, letterSpacing: '.12em', color: INK }}>METRO</div>
          <div style={{ borderTop: '1px dashed #cbd5e1', margin: '8px 0' }} />
          {[['Kaffee 1kg', '18,90'], ['Milch 12x1l', '13,08'], ['Becher 500', '42,50'], ['Zucker', '6,99']].map(([a, b]) => (
            <div key={a} style={{ display: 'flex', justifyContent: 'space-between', marginTop: 4 }}><span>{a}</span><span>{b}</span></div>
          ))}
          <div style={{ borderTop: '1px dashed #cbd5e1', margin: '8px 0' }} />
          <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800, color: INK }}><span>SUMME</span><span className="fx-hl">81,47</span></div>
          {['0 0', '100% 0', '0 100%', '100% 100%'].map((p, i) => (
            <span key={i} style={{ position: 'absolute', width: 22, height: 22, borderColor: CYAN, borderStyle: 'solid', borderWidth: `${i < 2 ? 3 : 0}px ${i % 2 ? 3 : 0}px ${i >= 2 ? 3 : 0}px ${i % 2 ? 0 : 3}px`, left: i % 2 ? 'auto' : 8, right: i % 2 ? 8 : 'auto', top: i < 2 ? 8 : 'auto', bottom: i >= 2 ? 8 : 'auto', borderRadius: 4 }} data-p={p} />
          ))}
        </div>
        <div style={{ margin: '0 22px', background: 'rgba(255,255,255,.08)', borderRadius: 16, padding: 12, fontSize: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700 }}><Sparkles size={14} color={CYAN} /> Metro · 81,47 € · 7 % / 19 %</div>
          <div style={{ color: '#94a3b8', marginTop: 4 }}>{T(de, 'Saved to February · sent to your tax office', 'In Februar gespeichert · an Ihre Kanzlei gesendet')}</div>
        </div>
        <div style={{ position: 'absolute', bottom: 18, left: '50%', marginLeft: -28, width: 56, height: 56, borderRadius: '50%', border: '4px solid rgba(255,255,255,.35)', background: '#fff' }} />
      </div>
    );
  return (
    <div style={{ ...shotFont, height: 560, background: '#f4f8fb', display: 'flex', flexDirection: 'column' }}>
      {status}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 16px 10px', borderBottom: '1px solid #e8eef4' }}>
        <div style={{ width: 34, height: 34, borderRadius: 11, display: 'grid', placeItems: 'center', background: 'linear-gradient(135deg, #6366f1, #4338ca)', color: '#fff' }}><Bot size={17} /></div>
        <div>
          <div style={{ fontWeight: 800, fontSize: 14 }}>{T(de, 'AI assistant', 'KI-Assistent')}</div>
          <div style={{ fontSize: 11, color: '#10b981' }}>● {T(de, 'runs locally · data stays in Germany', 'läuft lokal · Daten bleiben in DE')}</div>
        </div>
      </div>
      <div style={{ flex: 1, padding: 14, display: 'flex', flexDirection: 'column', gap: 10, fontSize: 12.5 }}>
        <div style={{ alignSelf: 'flex-end', maxWidth: '82%', background: INK, color: '#fff', borderRadius: '16px 16px 4px 16px', padding: '9px 12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: '#94a3b8', marginBottom: 4 }}><Paperclip size={12} /> Finanzamt_Brief.pdf</div>
          {T(de, 'What does this letter mean?', 'Was bedeutet dieser Brief?')}
        </div>
        <div style={{ alignSelf: 'flex-start', maxWidth: '86%', background: '#fff', border: '1px solid #e8eef4', borderRadius: '16px 16px 16px 4px', padding: '9px 12px', lineHeight: 1.5 }}>
          {T(de, 'It is a reminder for the VAT return of Q1. Deadline: 15.04.2026. Your tax office already has your receipts – nothing else to do.', 'Eine Erinnerung zur USt-Voranmeldung Q1. Frist: 15.04.2026. Ihre Kanzlei hat die Belege schon – sonst nichts zu tun.')}
        </div>
        <div style={{ alignSelf: 'flex-end', maxWidth: '70%', background: INK, color: '#fff', borderRadius: '16px 16px 4px 16px', padding: '9px 12px' }}>{T(de, 'Thanks! 🙏', 'Danke! 🙏')}</div>
      </div>
      <div style={{ margin: 12, display: 'flex', alignItems: 'center', gap: 8, background: '#fff', border: '1px solid #e8eef4', borderRadius: 999, padding: '8px 8px 8px 14px', fontSize: 12, color: '#94a3b8' }}>
        <Paperclip size={15} />
        <span style={{ flex: 1 }}>{T(de, 'Ask anything …', 'Frag etwas …')}</span>
        <span style={{ width: 30, height: 30, borderRadius: '50%', background: SKY, color: '#fff', display: 'grid', placeItems: 'center' }}><Send size={14} /></span>
      </div>
    </div>
  );
}

function Laptop({ children, url }: { children: ReactNode; url: string }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [rx, setRx] = useState(reducedMotion() ? 0 : 22);
  useEffect(() => {
    if (reducedMotion()) return;
    let raf = 0;
    const on = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const el = ref.current;
        if (!el) return;
        const b = el.getBoundingClientRect();
        const vh = window.innerHeight || 800;
        // 0 when the laptop top reaches the bottom of the screen, 1 when it is a third down
        const k = Math.min(1, Math.max(0, (vh - b.top) / (vh * 0.66)));
        setRx(22 * (1 - k));
      });
    };
    on();
    window.addEventListener('scroll', on, { passive: true });
    window.addEventListener('resize', on);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', on);
      window.removeEventListener('resize', on);
    };
  }, []);
  return (
    <div className="fx-device-stage">
      <div ref={ref} className="fx-laptop" style={{ transform: `rotateX(${rx}deg) scale(${1 - rx / 220})` }}>
        <div className="fx-screen">
          <div className="fx-browser">
            <div className="fx-browser-bar">
              <i style={{ background: '#f87171' }} />
              <i style={{ background: '#fbbf24' }} />
              <i style={{ background: '#34d399' }} />
              <div className="fx-url"><Lock size={10} /> {url}</div>
            </div>
            {children}
          </div>
        </div>
        <div className="fx-base" />
      </div>
    </div>
  );
}

function Showcase({ de }: { de: boolean }) {
  const order = ['admin', 'client', 'app'] as const;
  const { wrap, spacer, i, jump } = useScrollStep(3);
  const tab = order[i];
  const host = typeof window !== 'undefined' ? window.location.host || 'fintax.westpointtrading.com' : 'fintax.westpointtrading.com';
  const tabs = [
    { k: 'admin' as const, icon: <LayoutDashboard size={16} />, l: T(de, 'Admin portal', 'Admin-Portal') },
    { k: 'client' as const, icon: <Users size={16} />, l: T(de, 'Client portal', 'Mandantenportal') },
    { k: 'app' as const, icon: <Smartphone size={16} />, l: T(de, 'Mobile app', 'Mobile App') },
  ];
  const text = {
    admin: T(de, 'For you and your staff: all clients, bank months, the review list with AI suggestions and the EXTF export for Agenda.', 'Für Sie und Ihr Team: alle Mandanten, Bankmonate, die Prüfliste mit KI-Vorschlägen und der EXTF-Export für Agenda.'),
    client: T(de, 'For your clients in the browser: upload bank statements and receipts, see the cash book filled by OCR + AI, answer questions.', 'Für Ihre Mandanten im Browser: Kontoauszüge und Belege hochladen, das per OCR + KI gefüllte Kassenbuch sehen, Fragen beantworten.'),
    app: T(de, 'The Android app: scan a receipt with the camera, get a push when a receipt is missing, ask the AI assistant about a letter.', 'Die Android-App: Beleg mit der Kamera scannen, Push bei fehlendem Beleg, den KI-Assistenten zu einem Brief fragen.'),
  }[tab];
  return (
    <div ref={wrap} className="fx-scrolly">
    <div className="fx-sticky">
      <div style={{ textAlign: 'center' }}>
        <div className="fx-tabs">
          {tabs.map((t, k) => (
            <button key={t.k} type="button" className={tab === t.k ? 'on' : ''} onClick={() => jump(k)}>
              {t.icon} {t.l}
            </button>
          ))}
        </div>
        <div className="fx-dots" aria-hidden="true">
          {tabs.map((t, k) => <i key={t.k} className={k === i ? 'on' : ''} />)}
        </div>
        <p key={tab} className="fx-lead fx-shot-swap" style={{ maxWidth: 640, margin: '16px auto 0', fontSize: 16.5 }}>{text}</p>
      </div>
      <div>
        {tab !== 'app' ? (
          <Laptop url={`${host}/${tab === 'admin' ? 'admin' : 'mandant/kasse'}`}>
            <div key={tab} className="fx-shot-swap">
              <Scaled w={1180} h={640}>{tab === 'admin' ? <AdminShot de={de} /> : <ClientShot de={de} />}</Scaled>
            </div>
          </Laptop>
        ) : (
          <div className="fx-device-stage">
            <div className="fx-phones fx-shot-swap">
              {(['home', 'scan', 'chat'] as const).map((k, i) => (
                <div
                  key={k}
                  className={`fx-phone${i === 1 ? ' mid' : ''}`}
                  style={{ transform: i === 0 ? 'translateX(40px) rotateY(24deg) scale(.9)' : i === 2 ? 'translateX(-40px) rotateY(-24deg) scale(.9)' : 'translateZ(60px)', zIndex: i === 1 ? 2 : 1 }}
                >
                  <div className="fx-phone-in">
                    <div className="fx-notch" />
                    <Scaled w={250} h={560}><PhoneShot de={de} kind={k} /></Scaled>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
        <div style={{ textAlign: 'center' }}>
          <span className="fx-demo-tag"><ShieldCheck size={14} /> {T(de, 'Screens with demo data – no real client data is shown.', 'Ansichten mit Demo-Daten – es werden keine echten Mandantendaten gezeigt.')}</span>
        </div>
      </div>
    </div>
    <div ref={spacer} className="fx-spacer" style={{ height: '140vh' }} />
    </div>
  );
}

/* ---------- INTEGRATIONS: 3D orbit around FinTax ---------- */
function Orbit({ de }: { de: boolean }) {
  const inner = [
    { i: <FileSpreadsheet size={16} color={SKY} />, t: 'DATEV EXTF · Agenda' },
    { i: <ScanLine size={16} color={SKY} />, t: 'OCR' },
    { i: <Bot size={16} color="#6366f1" />, t: T(de, 'AI model', 'KI-Modell') },
  ];
  const outer = [
    { i: <FolderSync size={16} color="#10b981" />, t: 'Google Drive' },
    { i: <CalendarDays size={16} color="#f59e0b" />, t: 'Google Calendar' },
    { i: <Bell size={16} color="#f43f5e" />, t: T(de, 'Push · Firebase', 'Push · Firebase') },
    { i: <Smartphone size={16} color="#8b5cf6" />, t: 'Android App' },
    { i: <Mail size={16} color={TEAL} />, t: 'E-Mail' },
  ];
  const ring = (list: typeof inner, r: number, dur: number) => (
    <div className="fx-orbit-ring" style={{ width: r * 2, height: r * 2, left: -r, top: -r, ['--dur' as any]: `${dur}s` }}>
      {list.map((n, k) => {
        const a = (360 / list.length) * k;
        return (
          <div key={n.t} className="fx-orbit-node" style={{ transform: `rotateZ(${a}deg) translateX(${r}px) rotateZ(${-a}deg)` }}>
            <div className="fx-orbit-face" style={{ ['--dur' as any]: `${dur}s` }}>
              <div className="fx-orbit-pill">{n.i} {n.t}</div>
            </div>
          </div>
        );
      })}
    </div>
  );
  return (
    <div className="fx-orbit-wrap">
      <div className="fx-orbit">
        {ring(inner, 190, 26)}
        {ring(outer, 320, 40)}
      </div>
      <div className="fx-core">
        <img src={fintaxRound} alt="FinTax" style={{ width: 96, height: 96, borderRadius: '50%', boxShadow: '0 12px 30px -12px rgba(3,40,80,.8)' }} />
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

  const [active, setActive] = useState('');
  useEffect(() => {
    const ids = ['ai', 'product', 'how', 'pricing', 'faq'];
    const on = () => {
      setScrolled(window.scrollY > 40);
      let cur = '';
      for (const id of ids) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top <= 160) cur = id;
      }
      setActive(cur);
    };
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);

  useReveal([plans.length, lang]);

  const go = (id: string) => {
    setMenu(false);
    document.getElementById(id)?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
  };

  const trust = [
    { i: <FileSpreadsheet size={20} />, t: 'DATEV EXTF' },
    { i: <ShieldCheck size={20} />, t: 'SKR03' },
    { i: <FileCheck size={20} />, t: 'Agenda' },
    { i: <Lock size={20} />, t: 'GoBD' },
    { i: <Landmark size={20} />, t: T(de, 'GDPR · Frankfurt', 'DSGVO · Frankfurt') },
    { i: <Bot size={20} />, t: T(de, 'AI model', 'KI-Modell') },
    { i: <FolderSync size={20} />, t: 'Google Drive' },
    { i: <CalendarDays size={20} />, t: 'Google Calendar' },
    { i: <Smartphone size={20} />, t: 'Android' },
  ];

  const modules = [
    { i: <Landmark size={16} />, t: T(de, 'Bank', 'Bank') },
    { i: <Wallet size={16} />, t: T(de, 'Cash book', 'Kassenbuch') },
    { i: <Briefcase size={16} />, t: T(de, 'Payroll', 'Lohn') },
    { i: <FileText size={16} />, t: T(de, 'Contracts', 'Verträge') },
    { i: <Mail size={16} />, t: T(de, 'Correspondence', 'Korrespondenz') },
    { i: <Receipt size={16} />, t: T(de, 'Invoices', 'Rechnungen') },
    { i: <CalendarDays size={16} />, t: T(de, 'Appointments', 'Termine') },
    { i: <Bell size={16} />, t: 'Push' },
    { i: <Bot size={16} />, t: T(de, 'AI assistant', 'KI-Assistent') },
    { i: <Inbox size={16} />, t: T(de, 'Questions to clients', 'Rückfragen') },
  ];

  const steps: Array<{ icon: ReactNode; t: string; d: string; c: string[] }> = [
    { icon: <Upload size={26} />, t: T(de, 'Client uploads', 'Mandant lädt hoch'), d: T(de, 'Bank statement and receipts as PDF or photo – in the app or the web portal, sorted by month.', 'Kontoauszug und Belege als PDF oder Foto – in App oder Webportal, nach Monat sortiert.'), c: [T(de, 'Drag & drop or camera', 'Drag & Drop oder Kamera'), T(de, 'Multi-page PDFs', 'Mehrseitige PDFs')] },
    { icon: <ScanLine size={26} />, t: T(de, 'OCR + AI read', 'OCR + KI lesen'), d: T(de, 'Digital PDFs are read directly, scans with OCR, unsure pages again by the local vision AI.', 'Digitale PDFs direkt, Scans per OCR, unsichere Seiten noch einmal per lokaler Bild-KI.'), c: [T(de, 'Amount and date checks', 'Betrags- und Datumsprüfung'), T(de, 'Card slips merged', 'Kartenbelege zusammengeführt')] },
    { icon: <ShieldCheck size={26} />, t: T(de, 'Rules book', 'Regeln buchen'), d: T(de, 'Receipt matched to the bank line by invoice number, partner and amount. SKR03 account and BU key by rules.', 'Beleg zur Bankzeile über Rechnungsnummer, Partner und Betrag. SKR03-Konto und BU-Schlüssel nach Regeln.'), c: [T(de, 'Every booking has a reason', 'Jede Buchung mit Begründung'), T(de, 'Learns your vendors', 'Lernt Ihre Lieferanten')] },
    { icon: <CircleCheck size={26} />, t: T(de, 'You review', 'Sie prüfen'), d: T(de, 'Only unclear lines land in the review list, with an AI suggestion. Ask the client with one click – they get a push.', 'Nur Unklares landet in der Prüfliste, mit KI-Vorschlag. Mandant per Klick fragen – er bekommt einen Push.'), c: [T(de, 'AI only suggests', 'KI schlägt nur vor'), T(de, 'One-click questions', 'Rückfrage per Klick')] },
    { icon: <FileSpreadsheet size={26} />, t: T(de, 'Import into Agenda', 'Import in Agenda'), d: T(de, 'Download the DATEV EXTF CSV and import it. The month is locked against double export.', 'DATEV-EXTF-CSV laden und importieren. Der Monat wird gegen Doppelexport gesperrt.'), c: [T(de, 'Buchungsstapel SKR03', 'Buchungsstapel SKR03'), T(de, 'Month lock', 'Monatssperre')] },
  ];

  const cases = [
    { t: T(de, 'Tax offices', 'Steuerkanzleien'), d: T(de, 'Less typing, more checking. FinTax prepares the month, you approve and import into Agenda.', 'Weniger Tippen, mehr Prüfen. FinTax bereitet den Monat vor, Sie geben frei und importieren in Agenda.'), c: [T(de, 'All clients in one dashboard', 'Alle Mandanten in einem Dashboard'), T(de, 'Review list with AI suggestions', 'Prüfliste mit KI-Vorschlägen'), T(de, 'Staff accounts and roles', 'Mitarbeiterkonten und Rollen')] },
    { t: T(de, 'Their clients', 'Ihre Mandanten'), d: T(de, 'Small businesses, cafés, taxi and construction companies upload in seconds – no more paper folders.', 'Kleine Firmen, Cafés, Taxi- und Baufirmen laden in Sekunden hoch – keine Papierordner mehr.'), c: [T(de, 'Web portal and Android app', 'Webportal und Android-App'), T(de, 'Cash book filled automatically', 'Kassenbuch füllt sich selbst'), T(de, 'Push when something is missing', 'Push, wenn etwas fehlt')] },
    { t: T(de, 'Bookkeepers & staff', 'Buchhalter & Team'), d: T(de, 'Payroll, contracts with notice periods and letters with deadlines – all next to the bookings.', 'Lohn, Verträge mit Kündigungsfristen und Post mit Fristen – alles neben den Buchungen.'), c: [T(de, 'Google Calendar appointments', 'Termine im Google Kalender'), T(de, 'Google Drive folder sync', 'Ordner-Sync mit Google Drive'), T(de, '4 languages: EN, DE, FA, AR', '4 Sprachen: EN, DE, FA, AR')] },
  ];

  const faqs = [
    { q: T(de, 'Does the AI book on its own?', 'Bucht die KI selbstständig?'), a: T(de, 'No. The AI reads documents and makes suggestions. Accounts are chosen by clear SKR03 rules, and anything unsure waits in the review list for you. Nothing from the AI is applied without your OK.', 'Nein. Die KI liest Dokumente und macht Vorschläge. Konten werden nach klaren SKR03-Regeln gewählt, Unsicheres wartet in der Prüfliste auf Sie. Nichts von der KI wird ohne Ihr OK übernommen.') },
    { q: T(de, 'Where is the data stored – and where does the AI run?', 'Wo liegen die Daten – und wo läuft die KI?'), a: T(de, 'On our server in Frankfurt, Germany (GDPR). The AI (Ollama with Qwen models) runs on our own infrastructure – documents are not sent to outside AI services.', 'Auf unserem Server in Frankfurt (DSGVO). Die KI (Ollama mit Qwen-Modellen) läuft auf unserer eigenen Infrastruktur – Dokumente gehen nicht an externe KI-Dienste.') },
    { q: T(de, 'Does it work with Agenda?', 'Funktioniert es mit Agenda?'), a: T(de, 'Yes. FinTax creates DATEV EXTF Buchungsstapel files (SKR03) that Agenda imports. Always test the first import in a test Mandant.', 'Ja. FinTax erstellt DATEV-EXTF-Buchungsstapel (SKR03), die Agenda importiert. Den ersten Import immer in einem Test-Mandanten prüfen.') },
    { q: T(de, 'Are the original documents changed?', 'Werden die Originalbelege verändert?'), a: T(de, 'Never. Uploaded originals are kept unchanged (GoBD). FinTax only reads them.', 'Nie. Hochgeladene Originale bleiben unverändert (GoBD). FinTax liest sie nur.') },
    { q: T(de, 'Is the payment real?', 'Ist die Zahlung echt?'), a: T(de, 'Not yet. The checkout is a test payment: no money is charged and no card data is asked for. Your account and subscription are created right away.', 'Noch nicht. Der Checkout ist eine Testzahlung: Es wird nichts abgebucht und keine Kartendaten abgefragt. Konto und Abo werden sofort angelegt.') },
    { q: T(de, 'Can I change or cancel my plan?', 'Kann ich den Tarif wechseln oder kündigen?'), a: T(de, 'Yes – contact us and we change the plan or end the subscription at the end of the period.', 'Ja – melden Sie sich, wir wechseln den Tarif oder beenden das Abo zum Ende der Laufzeit.') },
  ];

  const yearlySaving = useMemo(() => {
    const p = plans.find((x) => x.price_monthly > 0);
    if (!p) return 0;
    return Math.round((1 - p.price_yearly / (p.price_monthly * 12)) * 100);
  }, [plans]);

  const links: Array<[string, string]> = [
    ['ai', T(de, 'AI accounting', 'KI-Buchhaltung')],
    ['product', T(de, 'Product', 'Produkt')],
    ['how', T(de, 'How it works', 'Ablauf')],
    ['pricing', T(de, 'Pricing', 'Preise')],
    ['faq', 'FAQ'],
  ];
  const navLink = ([id, label]: [string, string]) => (
    <a key={id} href={`#${id}`} className={active === id ? 'on' : ''} aria-current={active === id ? 'true' : undefined} onClick={(e) => (e.preventDefault(), go(id))}>
      {label}
    </a>
  );

  return (
    <div className="fx-site">
      <style>{CSS}</style>

      {/* NAV */}
      <header className={`fx-nav${scrolled ? ' scrolled' : ''}`}>
        <div className="fx-wrap">
          <div className="fx-pill">
            <a href="#top" className="fx-logo-link" aria-label="FinTax Consulting" onClick={(e) => (e.preventDefault(), setMenu(false), window.scrollTo({ top: 0, behavior: reducedMotion() ? 'auto' : 'smooth' }))}>
              <img src={fintaxLogoLight} alt="FinTax Consulting" className="fx-logo" />
            </a>
            <span className="fx-nav-sep fx-desk-only" />
            <nav className="fx-links fx-desk-only">
              {links.map(navLink)}
            </nav>
            <div style={{ flex: 1 }} />
            <div className="fx-desk-only" style={{ display: 'flex', gap: 2, background: 'rgba(255,255,255,.08)', borderRadius: 999, padding: 3 }}>
              {(['en', 'de'] as Language[]).map((l) => (
                <button key={l} type="button" onClick={() => onLangChange(l)} style={{ border: 'none', cursor: 'pointer', borderRadius: 999, padding: '6px 10px', fontWeight: 700, fontSize: 12.5, fontFamily: 'inherit', background: lang === l ? '#fff' : 'transparent', color: lang === l ? INK : '#cbd5e1' }}>
                  {l.toUpperCase()}
                </button>
              ))}
            </div>
            <button type="button" className="fx-btn fx-btn-outline-w fx-desk-only" onClick={onLogin}>
              {T(de, 'Log in', 'Anmelden')}
            </button>
            <button type="button" className="fx-btn fx-btn-white fx-desk-only" onClick={() => go('pricing')}>
              {T(de, 'Get FinTax', 'FinTax holen')}
            </button>
            <button type="button" className="fx-btn fx-btn-outline-w fx-mobile-only" onClick={() => setMenu((m) => !m)} aria-label="menu" style={{ padding: 10 }}>
              {menu ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
          {menu && (
            <div className="fx-mobmenu fx-mobile-only">
              {links.map(navLink)}
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="fx-btn fx-btn-outline-w" style={{ flex: 1, justifyContent: 'center' }} onClick={() => onLangChange(de ? 'en' : 'de')}>
                  {de ? 'English' : 'Deutsch'}
                </button>
                <button type="button" className="fx-btn fx-btn-white" style={{ flex: 1, justifyContent: 'center' }} onClick={onLogin}>
                  {T(de, 'Log in', 'Anmelden')}
                </button>
              </div>
            </div>
          )}
        </div>
      </header>

      {/* HERO */}
      <section id="top" className="fx-hero">
        <ParticleField />
        <div className="fx-blob" style={{ width: 520, height: 520, background: '#ffffff', top: -200, left: '30%', opacity: 0.8 }} />
        <div className="fx-blob" style={{ width: 420, height: 420, background: CYAN, bottom: -160, right: -100, animationDelay: '-6s', opacity: 0.35 }} />
        <div className="fx-wrap" style={{ position: 'relative', textAlign: 'center' }}>
          <span className="fx-chip fx-chip-soft rv">
            <Sparkles size={14} color={SKY} /> {T(de, 'AI accounting for tax offices in Germany', 'KI-Buchhaltung für Steuerkanzleien in Deutschland')}
          </span>
          <h1 className="fx-h1 rv" data-d="80">
            {T(de, 'AI-Powered Accounting For Modern ', 'KI-gestützte Buchhaltung für moderne ')}
            <span className="fx-serif">{T(de, 'Tax Offices', 'Kanzleien')}</span>
          </h1>
          <p className="fx-lead rv" data-d="160" style={{ maxWidth: 640, margin: '0 auto' }}>
            {T(
              de,
              'Clients upload bank statements and receipts. FinTax reads them with OCR and local AI, books them with SKR03 rules and gives you the DATEV EXTF file for Agenda.',
              'Mandanten laden Kontoauszüge und Belege hoch. FinTax liest sie mit OCR und lokaler KI, bucht nach SKR03-Regeln und liefert die DATEV-EXTF-Datei für Agenda.'
            )}
          </p>
          <div className="rv" data-d="240" style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap', marginTop: 28 }}>
            <button type="button" className="fx-btn fx-btn-sky" onClick={() => go('pricing')}>
              {T(de, 'Get Started', 'Jetzt starten')} <span className="fx-btn-dot"><ArrowUpRight size={18} /></span>
            </button>
            <button type="button" className="fx-btn fx-btn-ghost" onClick={() => go('product')} style={{ padding: '14px 22px' }}>
              {T(de, 'See the product', 'Produkt ansehen')} <ChevronRight size={16} />
            </button>
          </div>
          <div className="rv" data-d="320">
            <HeroRing de={de} />
          </div>
        </div>
      </section>

      {/* TRUST STRIP */}
      <section style={{ padding: '46px 0 10px' }}>
        <div className="fx-wrap" style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', marginBottom: 18 }}>
          <span className="fx-eyebrow" style={{ fontSize: 17, color: INK }}>{T(de, 'Built for German accounting standards', 'Gebaut für deutsche Buchhaltungsstandards')}</span>
          <div style={{ flex: 1 }} />
          <span style={{ fontWeight: 600, color: '#475569' }}>{T(de, 'Hosted in Frankfurt', 'Gehostet in Frankfurt')}</span>
        </div>
        <div className="fx-marquee">
          <div className="fx-track">
            {[...trust, ...trust].map((m, i) => (
              <span key={i} className="fx-tile">
                <span style={{ color: SKY, display: 'flex' }}>{m.i}</span> {m.t}
              </span>
            ))}
          </div>
        </div>
        <div className="fx-wrap" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 16, marginTop: 40 }}>
          {[
            { n: 10, s: '', l: T(de, 'modules in one portal', 'Module in einem Portal') },
            { n: 5, s: '', l: T(de, 'steps from upload to Agenda', 'Schritte vom Upload zu Agenda') },
            { n: 4, s: '', l: T(de, 'languages (EN, DE, FA, AR)', 'Sprachen (EN, DE, FA, AR)') },
            { n: 100, s: ' %', l: T(de, 'data hosted in Germany', 'Daten in Deutschland') },
          ].map((x, i) => (
            <div key={x.l} className="rv" data-d={String(i * 90)} style={{ textAlign: 'center', padding: '8px 6px' }}>
              <div style={{ fontSize: 50, fontWeight: 600, letterSpacing: '-0.04em', color: INK }}>
                <CountUp to={x.n} suffix={x.s} />
              </div>
              <div style={{ color: '#64748b', fontWeight: 600 }}>{x.l}</div>
            </div>
          ))}
        </div>
      </section>

      {/* AI ACCOUNTING */}
      <section id="ai" className="fx-sec">
        <div className="fx-wrap">
          <div style={{ marginBottom: 34 }}>
            <div className="fx-eyebrow rv">{T(de, 'AI accounting', 'KI-Buchhaltung')}</div>
            <h2 className="fx-h2 rv" data-d="60">
              {T(de, 'Watch the ', 'So bucht die ')}
              <span className="fx-serif">{T(de, 'AI', 'KI')}</span>
              {T(de, ' book a receipt', ' einen Beleg')}
            </h2>
            <p className="fx-lead rv" data-d="120" style={{ maxWidth: 640 }}>
              {T(de, 'From a crumpled fuel receipt to a DATEV booking line – in four steps. Click a step or move your mouse over the scene.', 'Vom zerknitterten Tankbeleg zur DATEV-Buchungszeile – in vier Schritten. Schritt anklicken oder die Maus über die Szene bewegen.')}
            </p>
          </div>
          <AiBooking de={de} />
        </div>
      </section>

      {/* FEATURES */}
      <section id="features" className="fx-sec" style={{ paddingTop: 30 }}>
        <div className="fx-wrap">
          <div style={{ textAlign: 'center', marginBottom: 36 }}>
            <div className="fx-eyebrow rv">{T(de, 'Exclusive features', 'Funktionen')}</div>
            <h2 className="fx-h2 rv" data-d="60">
              {T(de, 'Everything you need to ', 'Alles, was Sie brauchen, um ')}
              <br className="fx-desk-only" />
              <span className="fx-serif">{T(de, 'run a tax office', 'eine Kanzlei zu führen')}</span>
            </h2>
          </div>
          <div className="fx-feat-grid">
            {[
              {
                art: (
                  <>
                    <div className="fx-ui fx-float" style={{ width: 300, padding: 12 }}>
                      {[['ESSO STATION', '−25,06', '4530'], ['SB-EINZAHLUNG', '+1.035,00', '1360'], ['TELEKOM', '−59,90', '4920']].map(([t, a, k]) => (
                        <div key={t} style={{ display: 'flex', gap: 8, padding: '7px 2px', borderBottom: '1px solid #f1f5f9', alignItems: 'center' }}>
                          <Landmark size={13} color={SKY} />
                          <span style={{ flex: 1, fontWeight: 600 }}>{t}</span>
                          <b>{a}</b>
                          <Tag tone="info">{k}</Tag>
                        </div>
                      ))}
                    </div>
                    <div className="fx-ui fx-float" style={{ position: 'absolute', right: '9%', bottom: 22, padding: '8px 12px', display: 'flex', gap: 6, alignItems: 'center', fontWeight: 700, animationDelay: '-2s' }}>
                      <Receipt size={14} color="#10b981" /> {T(de, 'Receipt matched', 'Beleg zugeordnet')}
                    </div>
                  </>
                ),
                t1: T(de, 'Bank & ', 'Bank & '),
                t2: T(de, 'Receipts', 'Belege'),
                d: T(de, 'Every bank line is matched to its receipt by invoice number, VIN, partner name or card amount and date.', 'Jede Bankzeile wird ihrem Beleg zugeordnet – über Rechnungsnummer, FIN, Partnername oder Kartenbetrag und Datum.'),
              },
              {
                art: (
                  <>
                    <div className="fx-ui fx-float" style={{ width: 230, padding: 14, overflow: 'hidden' }}>
                      <div className="fx-scan" />
                      <div style={{ fontWeight: 700, display: 'flex', gap: 6, alignItems: 'center' }}><Wallet size={14} color="#14b8a6" /> {T(de, 'Cash book · Feb', 'Kasse · Feb')}</div>
                      <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
                        <span style={{ flex: 1, background: '#ecfdf5', color: '#047857', borderRadius: 8, padding: '6px 8px', fontWeight: 700 }}>+2.340 €</span>
                        <span style={{ flex: 1, background: '#fef2f2', color: '#b91c1c', borderRadius: 8, padding: '6px 8px', fontWeight: 700 }}>−1.120 €</span>
                      </div>
                      <div style={{ fontSize: 11, color: '#64748b', marginTop: 8 }}>{T(de, '38 pages → 31 entries', '38 Seiten → 31 Einträge')}</div>
                    </div>
                    <div className="fx-ui fx-float" style={{ position: 'absolute', left: '10%', top: 26, padding: '8px 12px', display: 'flex', gap: 6, alignItems: 'center', fontWeight: 700, animationDelay: '-3s' }}>
                      <Sparkles size={14} color="#7c3aed" /> {T(de, 'read by AI', 'per KI gelesen')}
                    </div>
                  </>
                ),
                t1: T(de, 'Cash book ', 'Kassenbuch '),
                t2: T(de, 'on autopilot', 'auf Autopilot'),
                d: T(de, 'Upload one receipt or a 38-page PDF: OCR and AI fill the entries, each in the month of its own date. The client checks and saves.', 'Einen Beleg oder ein 38-seitiges PDF hochladen: OCR und KI füllen die Einträge, jeweils im Monat ihres Datums. Der Mandant prüft und speichert.'),
              },
              {
                art: (
                  <>
                    <div className="fx-ui fx-float" style={{ width: 270, padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <div style={{ alignSelf: 'flex-end', background: INK, color: '#fff', borderRadius: '12px 12px 3px 12px', padding: '7px 10px' }}>{T(de, 'What is this letter?', 'Was ist das für ein Brief?')}</div>
                      <div style={{ alignSelf: 'flex-start', background: '#eef2ff', borderRadius: '12px 12px 12px 3px', padding: '7px 10px', maxWidth: '90%' }}>{T(de, 'A VAT reminder, due 15.04. Nothing else to do.', 'Eine USt-Erinnerung, fällig 15.04. Sonst nichts zu tun.')}</div>
                    </div>
                    <div className="fx-ui fx-float" style={{ position: 'absolute', right: '12%', top: 24, padding: '8px 12px', display: 'flex', gap: 6, alignItems: 'center', fontWeight: 700, animationDelay: '-2.5s' }}>
                      <Lock size={13} color="#10b981" /> {T(de, 'runs locally', 'läuft lokal')}
                    </div>
                  </>
                ),
                t1: T(de, 'AI ', 'KI-'),
                t2: T(de, 'Assistant', 'Assistent'),
                d: T(de, 'Clients ask questions or attach an image or PDF – the assistant explains it in simple words. Runs on Ollama, data stays in Germany.', 'Mandanten stellen Fragen oder hängen ein Bild oder PDF an – der Assistent erklärt es einfach. Läuft auf Ollama, Daten bleiben in Deutschland.'),
              },
              {
                art: (
                  <>
                    <div className="fx-ui fx-float" style={{ width: 290, padding: 12 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, marginBottom: 8 }}><CircleCheck size={14} color="#f59e0b" /> {T(de, 'Review list', 'Prüfliste')}</div>
                      {[['PHOTOGRID.INC', T(de, 'AI: 4806', 'KI: 4806')], ['AMAZON EU', T(de, 'AI: 4980', 'KI: 4980')]].map(([t, k]) => (
                        <div key={t} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 0', borderTop: '1px solid #f1f5f9' }}>
                          <span style={{ flex: 1, fontWeight: 600 }}>{t}</span>
                          <Tag tone="ai">{k}</Tag>
                        </div>
                      ))}
                    </div>
                    <div className="fx-ui fx-float" style={{ position: 'absolute', left: '12%', bottom: 22, padding: '8px 12px', display: 'flex', gap: 6, alignItems: 'center', fontWeight: 700, background: INK, color: '#fff', animationDelay: '-1.5s' }}>
                      <Download size={14} color={CYAN} /> EXTF · Agenda
                    </div>
                  </>
                ),
                t1: T(de, 'Review & ', 'Prüfen & '),
                t2: T(de, 'Export', 'Exportieren'),
                d: T(de, 'Only unclear lines need you. Approve, change or ask the client – then export the month as DATEV EXTF and lock it.', 'Nur Unklares braucht Sie. Freigeben, ändern oder Mandant fragen – dann den Monat als DATEV-EXTF exportieren und sperren.'),
              },
            ].map((f, i) => (
              <div key={f.t2} className="rv" data-d={String((i % 2) * 100)}>
                <div className="fx-feat" onMouseMove={(e) => tiltMove(e, 4)} onMouseLeave={tiltLeave}>
                  <div className="fx-feat-art">
                    <div className="fx-grid-bg" />
                    {f.art}
                  </div>
                  <div className="fx-feat-body">
                    <h3>
                      {f.t1}
                      <span className="fx-serif">{f.t2}</span>
                    </h3>
                    <div className="fx-muted" style={{ fontSize: 15.5, lineHeight: 1.6 }}>{f.d}</div>
                  </div>
                </div>
              </div>
            ))}
          </div>
          <div className="fx-modchips">
            {modules.map((m, i) => (
              <span key={m.t} className="fx-modchip rv" data-d={String(i * 40)}>
                <span style={{ color: SKY, display: 'flex' }}>{m.i}</span> {m.t}
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* PRODUCT SHOWCASE */}
      <section id="product" className="fx-sec" style={{ background: 'linear-gradient(180deg, #f4f8fb, #e3f5fd 40%, #f4f8fb)' }}>
        <div className="fx-wrap">
          <div style={{ textAlign: 'center' }}>
            <div className="fx-eyebrow rv">{T(de, 'Product', 'Produkt')}</div>
            <h2 className="fx-h2 rv" data-d="60">
              {T(de, 'One platform, ', 'Eine Plattform, ')}
              <span className="fx-serif">{T(de, 'three screens', 'drei Ansichten')}</span>
            </h2>
          </div>
          <Showcase de={de} />
        </div>
      </section>

      {/* HOW IT WORKS */}
      <section id="how" className="fx-sec">
        <div className="fx-wrap fx-how">
          <div className="fx-how-sticky">
            <div className="fx-eyebrow rv">{T(de, 'How it works', 'So funktioniert es')}</div>
            <h2 className="fx-h2 rv" data-d="60">
              {T(de, 'Simple process ', 'Einfacher Ablauf, ')}
              <span className="fx-serif">{T(de, 'and powerful results.', 'starke Ergebnisse.')}</span>
            </h2>
            <p className="fx-lead rv" data-d="120">
              {T(de, 'The AI helps to read. Accounts are set by clear rules, so every booking has a reason you can show the tax office (GoBD). What is not certain goes to you.', 'Die KI hilft beim Lesen. Konten werden nach klaren Regeln gesetzt – jede Buchung hat eine Begründung für das Finanzamt (GoBD). Was nicht sicher ist, geht an Sie.')}
            </p>
            <button type="button" className="fx-btn fx-btn-sky rv" data-d="180" style={{ marginTop: 20 }} onClick={() => go('pricing')}>
              {T(de, 'Get Started', 'Jetzt starten')} <span className="fx-btn-dot"><ArrowUpRight size={18} /></span>
            </button>
          </div>
          <div>
            {steps.map((s, i) => (
              <div key={s.t} className="fx-step rv" data-d={String(i * 80)}>
                <div className="fx-step-ic">{s.icon}</div>
                <div>
                  <div style={{ fontSize: 13, fontWeight: 700, color: SKY }}>0{i + 1}</div>
                  <div style={{ fontWeight: 700, fontSize: 21, letterSpacing: '-0.01em', margin: '2px 0 6px' }}>{s.t}</div>
                  <div className="fx-muted" style={{ fontSize: 15, lineHeight: 1.6 }}>{s.d}</div>
                  <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', marginTop: 4 }}>
                    {s.c.map((c) => (
                      <span key={c} className="fx-check"><CircleCheck size={16} color={SKY} /> {c}</span>
                    ))}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* USE CASES */}
      <section className="fx-sec" style={{ paddingTop: 20 }}>
        <div className="fx-wrap">
          <div style={{ textAlign: 'center', marginBottom: 34 }}>
            <div className="fx-eyebrow rv">{T(de, 'Use cases', 'Für wen')}</div>
            <h2 className="fx-h2 rv" data-d="60">
              {T(de, 'Built for every ', 'Gebaut für jede ')}
              <span className="fx-serif">{T(de, 'growing office', 'wachsende Kanzlei')}</span>
            </h2>
          </div>
          <div className="fx-cases">
            {cases.map((c, i) => (
              <div key={c.t} className="fx-case rv" data-d={String(i * 100)}>
                <div className="fx-case-n">0{i + 1}</div>
                <div style={{ fontWeight: 700, fontSize: 23, margin: '14px 0 8px', letterSpacing: '-0.01em' }}>{c.t}</div>
                <div className="fx-muted" style={{ fontSize: 15, lineHeight: 1.6 }}>{c.d}</div>
                <div style={{ marginTop: 14 }}>
                  {c.c.map((x) => (
                    <div key={x} className="fx-check" style={{ marginTop: 8 }}><Check size={16} color={SKY} /> {x}</div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* INTEGRATIONS */}
      <section className="fx-sec" style={{ paddingTop: 40, overflow: 'hidden' }}>
        <div className="fx-wrap" style={{ textAlign: 'center' }}>
          <div className="fx-eyebrow rv">{T(de, 'Integrations', 'Integrationen')}</div>
          <h2 className="fx-h2 rv" data-d="60">
            {T(de, 'Connected with the tools ', 'Verbunden mit den Tools, ')}
            <span className="fx-serif">{T(de, 'you already use', 'die Sie schon nutzen')}</span>
          </h2>
          <div className="rv" data-d="120">
            <Orbit de={de} />
          </div>
        </div>
      </section>

      {/* PRICING */}
      <section id="pricing" className="fx-sec" style={{ paddingTop: 30 }}>
        <div className="fx-wrap">
          <div style={{ textAlign: 'center' }}>
            <div className="fx-eyebrow rv">{T(de, 'Pricing plan', 'Preise')}</div>
            <h2 className="fx-h2 rv" data-d="60">
              {T(de, 'Flexible plans ', 'Flexible Tarife ')}
              <span className="fx-serif">{T(de, 'for every stage', 'für jede Größe')}</span>
            </h2>
            <p className="fx-lead rv" data-d="120">{T(de, 'Prices plus VAT. Start right away after checkout.', 'Preise zzgl. USt. Sofort nach dem Checkout loslegen.')}</p>
            <div className="fx-toggle rv" data-d="160" style={{ margin: '18px 0 34px' }}>
              <button type="button" className={!yearly ? 'on' : ''} onClick={() => setYearly(false)}>{T(de, 'Monthly', 'Monatlich')}</button>
              <button type="button" className={yearly ? 'on' : ''} onClick={() => setYearly(true)}>
                {T(de, 'Yearly', 'Jährlich')} {yearlySaving > 0 && <span style={{ color: yearly ? CYAN : '#047857', marginLeft: 4 }}>−{yearlySaving} %</span>}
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
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <div style={{ fontWeight: 700, fontSize: 22 }}>{p.name}</div>
                        {p.highlight && (
                          <span className="fx-chip" style={{ background: `linear-gradient(135deg, ${CYAN}, ${SKY})`, color: '#fff', padding: '4px 10px', fontSize: 12 }}>
                            <Sparkles size={12} /> {T(de, 'Most popular', 'Am beliebtesten')}
                          </span>
                        )}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
                        <span key={`${p.id}-${yearly}`} className="fx-pop" style={{ fontSize: 48, fontWeight: 600, letterSpacing: '-0.04em' }}>
                          {fmt(price, de, currency)}
                        </span>
                        <span className="fx-muted" style={{ fontWeight: 600 }}>/{yearly ? T(de, 'year', 'Jahr') : T(de, 'month', 'Monat')}</span>
                      </div>
                      <div className="fx-muted" style={{ fontSize: 14.5 }}>{de ? p.tagline_de : p.tagline_en}</div>
                      <div style={{ fontWeight: 700, fontSize: 14 }}>{T(de, "What's included:", 'Enthalten:')}</div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, flex: 1 }}>
                        {feats.map((f) => (
                          <div key={f} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: 14.5 }}>
                            <CircleCheck size={18} color={p.highlight ? CYAN : SKY} style={{ flexShrink: 0, marginTop: 1 }} />
                            {f}
                          </div>
                        ))}
                      </div>
                      <button type="button" className={`fx-btn ${p.highlight ? 'fx-btn-sky' : 'fx-btn-primary'}`} style={{ justifyContent: p.highlight ? 'space-between' : 'center' }} onClick={() => setBuy(p)}>
                        {T(de, 'Choose', 'Wählen')} {p.name} {p.highlight ? <span className="fx-btn-dot"><ArrowUpRight size={18} /></span> : <ArrowRight size={16} />}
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
      <section id="faq" className="fx-sec" style={{ paddingTop: 30 }}>
        <div className="fx-wrap" style={{ maxWidth: 860 }}>
          <div style={{ textAlign: 'center', marginBottom: 28 }}>
            <div className="fx-eyebrow rv">FAQ</div>
            <h2 className="fx-h2 rv" data-d="60">
              {T(de, 'Questions ', 'Fragen ')}
              <span className="fx-serif">{T(de, '& answers', '& Antworten')}</span>
            </h2>
          </div>
          <div className="fx-faq" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {faqs.map((f, i) => (
              <details key={f.q} className="rv" data-d={String(i * 60)}>
                <summary>{f.q}</summary>
                <div className="fx-muted" style={{ marginTop: 10, lineHeight: 1.65 }}>{f.a}</div>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section style={{ padding: '30px 0 70px' }}>
        <div className="fx-wrap">
          <div className="rv" style={{ position: 'relative', overflow: 'hidden', borderRadius: 36, padding: '70px 30px', textAlign: 'center', background: 'radial-gradient(900px 420px at 50% 0%, #ffffff, #c6ecfb 55%, #8fdcf7)' }}>
            <ParticleField />
            <div style={{ position: 'relative' }}>
              <h2 className="fx-h2" style={{ margin: '0 auto 12px', maxWidth: 760 }}>
                {T(de, 'Take control of your ', 'Übernehmen Sie die Kontrolle über Ihre ')}
                <span className="fx-serif">{T(de, 'bookkeeping today', 'Buchhaltung – heute')}</span>
              </h2>
              <p className="fx-lead" style={{ maxWidth: 560, margin: '0 auto 24px' }}>
                {T(de, 'Choose a plan and start with your first clients today.', 'Tarif wählen und heute mit den ersten Mandanten starten.')}
              </p>
              <button type="button" className="fx-btn fx-btn-sky" onClick={() => go('pricing')}>
                {T(de, 'Start using FinTax', 'FinTax jetzt nutzen')} <span className="fx-btn-dot"><ArrowUpRight size={18} /></span>
              </button>
            </div>
          </div>
        </div>
      </section>

      <footer style={{ background: INK, color: '#94a3b8', padding: '40px 0 34px', fontSize: 14 }}>
        <div className="fx-wrap" style={{ display: 'flex', gap: 18, alignItems: 'center', flexWrap: 'wrap' }}>
          <img src={fintaxLogoLight} alt="FinTax Consulting" style={{ height: 46, width: 'auto', display: 'block' }} />
          <span>© {new Date().getFullYear()} FinTax Consulting</span>
          <div style={{ flex: 1 }} />
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Lock size={14} /> {T(de, 'Hosted in Frankfurt (GDPR)', 'Gehostet in Frankfurt (DSGVO)')}
          </span>
          <button type="button" onClick={onLogin} style={{ border: 'none', background: 'none', color: CYAN, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', fontSize: 14 }}>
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
