import { useRef, useState } from 'react';
import { CheckCircle, Sparkles, Upload } from 'lucide-react';
import type { ReactNode } from 'react';
import { C } from './clientApi';

/**
 * Card used on the client dashboard ("Your modules") and inside every module,
 * so all screens look the same: white card with a soft tint, icon box,
 * title + badge, description, meta line, CTA at the bottom.
 */
export function ModuleCard(props: {
  icon: ReactNode;
  from: string;
  to: string;
  title: string;
  description?: ReactNode;
  meta?: Array<{ label: string; value: string }>;
  badge?: string;
  badgeRed?: boolean;
  badgeColors?: { bg: string; fg: string };
  cta?: string;
  titleColor?: string;
  minHeight?: number;
  onClick: () => void;
}) {
  const [hover, setHover] = useState(false);
  const meta = props.meta || [];
  const badgeBg = props.badgeColors?.bg ?? (props.badgeRed ? C.redBg : `${props.from}1f`);
  const badgeFg = props.badgeColors?.fg ?? (props.badgeRed ? C.red : props.to);
  return (
    <button
      type="button"
      onClick={props.onClick}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocus={() => setHover(true)}
      onBlur={() => setHover(false)}
      style={{
        position: 'relative',
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        width: '100%',
        boxSizing: 'border-box',
        textAlign: 'left',
        cursor: 'pointer',
        padding: 16,
        borderRadius: 18,
        border: `1px solid ${hover ? `${props.from}66` : C.border}`,
        background: `radial-gradient(130% 120% at 100% 0%, ${props.from}${hover ? '26' : '12'} 0%, #ffffff 58%)`,
        minHeight: props.minHeight ?? 140,
        fontFamily: 'inherit',
        boxShadow: hover ? `0 16px 32px -14px ${props.from}66, 0 2px 6px rgba(15,23,42,0.05)` : '0 1px 2px rgba(15,23,42,0.04)',
        transform: hover ? 'translateY(-3px)' : 'none',
        transition: 'box-shadow .2s ease, border-color .2s ease, transform .2s ease, background .2s ease',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%' }}>
        <IconTile icon={props.icon} from={props.from} to={props.to} hover={hover} size={40} />
        <div style={{ flex: 1, minWidth: 0, fontWeight: 800, fontSize: 15, color: props.titleColor || C.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{props.title}</div>
        {props.badge && (
          <span style={{ background: badgeBg, color: badgeFg, borderRadius: 999, padding: '3px 9px', fontSize: 12, fontWeight: 800, whiteSpace: 'nowrap' }}>{props.badge}</span>
        )}
      </div>
      {props.description && <div style={{ fontSize: 13, color: C.text2, lineHeight: 1.45 }}>{props.description}</div>}
      {meta.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {meta.map((m, i) => (
            <span key={i} style={{ background: hover ? '#ffffff' : '#f8fafc', border: `1px solid ${C.border}`, borderRadius: 999, padding: '3px 10px', fontSize: 12.5, color: C.text, fontWeight: 700, transition: 'background .2s ease' }}>
              <span style={{ color: C.text2, fontWeight: 500 }}>{m.label}: </span>
              {m.value}
            </span>
          ))}
        </div>
      )}
      {props.cta && (
        <div style={{ marginTop: 'auto', display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 800, fontSize: 13.5, color: props.to }}>
          {props.cta}
          <span style={{ display: 'inline-block', transform: hover ? 'translateX(4px)' : 'none', transition: 'transform .2s ease' }}>→</span>
        </div>
      )}
    </button>
  );
}

/** Rounded square with the card's icon (line icon or emoji) */
export function IconTile({ icon, from, to, hover, size = 48 }: { icon: ReactNode; from: string; to: string; hover?: boolean; size?: number }) {
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.3),
        background: hover ? `linear-gradient(135deg, ${from}, ${to})` : `${from}1c`,
        color: hover ? '#ffffff' : to,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontSize: Math.round(size * 0.45),
        fontWeight: 900,
        flexShrink: 0,
        boxShadow: hover ? `0 8px 18px -8px ${to}` : 'none',
        transform: hover ? 'scale(1.05)' : 'none',
        transition: 'background .2s ease, color .2s ease, box-shadow .2s ease, transform .2s ease',
      }}
    >
      {icon}
    </div>
  );
}

/** Key figure card (big amount + label), e.g. monthly income / expenses */
export function KpiCard(props: {
  icon: ReactNode;
  from: string;
  to: string;
  value: string;
  label: string;
  hint?: string;
  valueColor?: string;
  onClick?: () => void;
}) {
  const [hover, setHover] = useState(false);
  const clickable = !!props.onClick;
  return (
    <button
      type="button"
      onClick={props.onClick}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocus={() => setHover(true)}
      onBlur={() => setHover(false)}
      style={{
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
        gap: 4,
        width: '100%',
        boxSizing: 'border-box',
        textAlign: 'left',
        cursor: clickable ? 'pointer' : 'default',
        padding: 16,
        borderRadius: 18,
        border: `1px solid ${hover ? `${props.from}66` : C.border}`,
        background: `radial-gradient(130% 130% at 100% 0%, ${props.from}${hover ? '2a' : '14'} 0%, #ffffff 60%)`,
        minHeight: 118,
        fontFamily: 'inherit',
        boxShadow: hover ? `0 16px 32px -14px ${props.from}66, 0 2px 6px rgba(15,23,42,0.05)` : '0 1px 2px rgba(15,23,42,0.04)',
        transform: hover ? 'translateY(-3px)' : 'none',
        transition: 'box-shadow .2s ease, border-color .2s ease, transform .2s ease, background .2s ease',
      }}
    >
      <IconTile icon={props.icon} from={props.from} to={props.to} hover={hover} size={38} />
      <div style={{ marginTop: 10, fontSize: 23, fontWeight: 900, color: props.valueColor || C.text, letterSpacing: -0.5, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%' }}>{props.value}</div>
      <div style={{ fontSize: 13.5, fontWeight: 700, color: C.text }}>{props.label}</div>
      {props.hint && <div style={{ fontSize: 12.5, color: C.text2 }}>{props.hint}</div>}
      {clickable && (
        <span style={{ position: 'absolute', right: 18, bottom: 16, color: props.to, fontWeight: 800, opacity: hover ? 1 : 0.35, transform: hover ? 'translateX(3px)' : 'none', transition: 'opacity .2s ease, transform .2s ease' }}>→</span>
      )}
    </button>
  );
}

/** Grid for ModuleCards (same as the dashboard) */
export function CardGrid({ children, min = 260 }: { children: ReactNode; min?: number }) {
  return <div style={{ display: 'grid', gridTemplateColumns: `repeat(auto-fill, minmax(${min}px, 1fr))`, gap: 12 }}>{children}</div>;
}

/**
 * Compact key figure used on every client page (same look as the Cash page):
 * icon left, small caps label, big value, one hint line.
 */
export function StatBox(props: { icon: ReactNode; from: string; to: string; label: string; value: string; sub?: string; valueColor?: string; onClick?: () => void }) {
  const { icon, from, to, label, value, sub, valueColor, onClick } = props;
  const [hover, setHover] = useState(false);
  return (
    <div
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onClick={onClick}
      onKeyDown={(e) => onClick && (e.key === 'Enter' || e.key === ' ') && onClick()}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 14,
        padding: '16px 18px',
        borderRadius: 16,
        border: `1px solid ${hover ? `${from}55` : C.border}`,
        background: `radial-gradient(140% 140% at 100% 0%, ${from}10 0%, #ffffff 60%)`,
        boxShadow: hover ? `0 10px 22px -14px ${from}88` : '0 1px 2px rgba(15,23,42,0.04)',
        transition: 'box-shadow .2s ease, border-color .2s ease',
        cursor: onClick ? 'pointer' : 'default',
        minWidth: 0,
      }}
    >
      <IconTile icon={icon} from={from} to={to} size={42} hover={hover} />
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 11.5, fontWeight: 800, letterSpacing: 0.7, textTransform: 'uppercase', color: '#64748b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{label}</div>
        <div style={{ fontSize: 21, fontWeight: 900, color: valueColor || C.text, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{value}</div>
        {sub && <div style={{ fontSize: 12.5, color: C.text2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{sub}</div>}
      </div>
    </div>
  );
}

/** Row of StatBoxes: fills the width, wraps on small screens */
export function StatRow({ children, min = 210 }: { children: ReactNode; min?: number }) {
  return <div style={{ display: 'grid', gridTemplateColumns: `repeat(auto-fit, minmax(${min}px, 1fr))`, gap: 12 }}>{children}</div>;
}

/** White section card with a title line (title, small subtitle, actions on the right) */
export function SectionCard({ title, sub, right, children, pad = true }: { title?: ReactNode; sub?: ReactNode; right?: ReactNode; children: ReactNode; pad?: boolean }) {
  return (
    <div style={{ background: '#fff', border: `1px solid ${C.border}`, borderRadius: 18, overflow: 'hidden', boxShadow: '0 1px 2px rgba(15,23,42,0.04)' }}>
      {(title || right) && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 18px', borderBottom: `1px solid ${C.border}`, flexWrap: 'wrap' }}>
          {title && <div style={{ fontWeight: 900, fontSize: 15.5, color: C.text }}>{title}</div>}
          {sub && <div style={{ fontSize: 13, color: C.text2 }}>{sub}</div>}
          <div style={{ flex: 1 }} />
          {right}
        </div>
      )}
      <div style={{ padding: pad ? 14 : 0 }}>{children}</div>
    </div>
  );
}

/** Pill tabs (grey track, white active pill with icon) – used for Statement | Receipts etc. */
export function SegmentTabs<T extends string>({ value, onChange, items, full }: { value: T; onChange: (v: T) => void; items: Array<{ key: T; label: ReactNode; icon?: ReactNode }>; full?: boolean }) {
  return (
    <div role="tablist" style={{ display: full ? 'flex' : 'inline-flex', gap: 4, background: '#f1f5f9', border: `1px solid ${C.border}`, borderRadius: 14, padding: 5, maxWidth: '100%', overflowX: 'auto' }}>
      {items.map((it) => {
        const active = it.key === value;
        return (
          <button
            key={it.key}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(it.key)}
            style={{
              flex: full ? 1 : undefined,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              padding: '9px 18px',
              borderRadius: 11,
              border: `1px solid ${active ? C.border : 'transparent'}`,
              background: active ? '#ffffff' : 'transparent',
              boxShadow: active ? '0 1px 3px rgba(15,23,42,0.08)' : 'none',
              color: active ? C.text : '#64748b',
              fontWeight: 800,
              fontSize: 14.5,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
              transition: 'background .15s ease, color .15s ease',
            }}
          >
            {it.icon}
            {it.label}
          </button>
        );
      })}
    </div>
  );
}

/** Drag & drop upload box (same look as the Cash page). Calls onFile with the chosen / dropped file. */
export function UploadDropZone(props: {
  title: ReactNode;
  subtitle?: ReactNode;
  hint?: ReactNode;
  formats?: string;
  accept?: string;
  capture?: boolean;
  busy?: boolean;
  busyText?: ReactNode;
  fileName?: string | null;
  onFile: (f: File) => void;
}) {
  const { title, subtitle, hint, formats, accept, capture, busy, busyText, fileName, onFile } = props;
  const ref = useRef<HTMLInputElement | null>(null);
  const [drag, setDrag] = useState(false);
  const open = () => !busy && ref.current?.click();
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={open}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && open()}
      onDragOver={(e) => {
        e.preventDefault();
        setDrag(true);
      }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDrag(false);
        const f = e.dataTransfer.files?.[0];
        if (f && !busy) onFile(f);
      }}
      style={{
        border: `2px dashed ${drag ? C.primary : fileName ? '#86efac' : '#93c5fd'}`,
        background: drag ? '#ecfeff' : fileName ? '#f0fdf4' : '#f8fbff',
        borderRadius: 16,
        padding: '26px 16px',
        textAlign: 'center',
        cursor: busy ? 'wait' : 'pointer',
        transition: 'background .15s ease, border-color .15s ease',
      }}
    >
      <input
        ref={ref}
        type="file"
        accept={accept || '.pdf,.jpg,.jpeg,.png,image/*'}
        {...(capture ? { capture: 'environment' as const } : {})}
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (ref.current) ref.current.value = '';
          if (f) onFile(f);
        }}
      />
      <div style={{ display: 'flex', justifyContent: 'center' }}>
        {fileName && !busy ? (
          <IconTile icon={<CheckCircle size={24} />} from="#10b981" to="#047857" size={58} hover={drag} />
        ) : (
          <IconTile icon={busy ? <Sparkles size={24} /> : <Upload size={24} />} from="#3b82f6" to="#1d4ed8" size={58} hover={drag || busy} />
        )}
      </div>
      <div style={{ fontWeight: 900, fontSize: 17, color: C.text, marginTop: 12, wordBreak: 'break-word' }}>{busy ? busyText || title : fileName || title}</div>
      {subtitle && <div style={{ fontSize: 13.5, color: C.text2, marginTop: 4 }}>{subtitle}</div>}
      {hint && (
        <div style={{ fontSize: 12.5, color: C.text2, marginTop: 8, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <Sparkles size={13} color="#3b82f6" />
          {hint}
        </div>
      )}
      {formats && <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 4 }}>{formats}</div>}
    </div>
  );
}
