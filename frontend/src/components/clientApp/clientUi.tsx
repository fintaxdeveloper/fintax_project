import { useState } from 'react';
import type { ReactNode } from 'react';
import { C } from './clientApi';

/**
 * Card used on the client dashboard ("Your modules") and inside every module,
 * so all screens look the same: white card, coloured top line, icon box,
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
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
        width: '100%',
        boxSizing: 'border-box',
        textAlign: 'left',
        cursor: 'pointer',
        padding: 18,
        borderRadius: 16,
        border: `1px solid ${hover ? props.from : C.border}`,
        borderTop: `3px solid ${props.to}`,
        background: C.surface,
        minHeight: props.minHeight ?? 160,
        fontFamily: 'inherit',
        boxShadow: hover ? '0 8px 20px rgba(15,23,42,0.08)' : '0 1px 2px rgba(15,23,42,0.04)',
        transform: hover ? 'translateY(-2px)' : 'none',
        transition: 'box-shadow .15s ease, border-color .15s ease, transform .15s ease',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%' }}>
        <div style={{ width: 44, height: 44, borderRadius: 12, background: `${props.from}1f`, color: props.to, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22, fontWeight: 900, flexShrink: 0 }}>{props.icon}</div>
        <div style={{ flex: 1, minWidth: 0, fontWeight: 800, fontSize: 16, color: props.titleColor || C.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{props.title}</div>
        {props.badge && (
          <span style={{ background: badgeBg, color: badgeFg, borderRadius: 999, padding: '3px 9px', fontSize: 12, fontWeight: 800, whiteSpace: 'nowrap' }}>{props.badge}</span>
        )}
      </div>
      {props.description && <div style={{ fontSize: 13.5, color: C.text2, lineHeight: 1.45 }}>{props.description}</div>}
      {meta.length > 0 && (
        <div style={{ fontSize: 13, color: C.text, fontWeight: 600 }}>
          {meta.map((m, i) => (
            <span key={i}>
              {i > 0 && <span style={{ color: '#cbd5e1' }}> · </span>}
              <span style={{ color: C.text2, fontWeight: 500 }}>{m.label}: </span>
              {m.value}
            </span>
          ))}
        </div>
      )}
      {props.cta && (
        <div style={{ marginTop: 'auto', fontWeight: 800, fontSize: 14, color: props.to }}>
          {props.cta} {hover ? '→' : '›'}
        </div>
      )}
    </button>
  );
}

/** Grid for ModuleCards (same as the dashboard) */
export function CardGrid({ children, min = 260 }: { children: ReactNode; min?: number }) {
  return <div style={{ display: 'grid', gridTemplateColumns: `repeat(auto-fill, minmax(${min}px, 1fr))`, gap: 12 }}>{children}</div>;
}
