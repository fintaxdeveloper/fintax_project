import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Search, X } from 'lucide-react';

export interface SearchableClientOption {
  id: string;
  name: string;
  client_number?: string | null;
}

/**
 * Client picker with type-to-search: type a name or client number, the matching
 * clients are suggested below (arrow keys + Enter, or click). Replaces a plain <select>.
 */
export const SearchableClientSelect: React.FC<{
  clients: SearchableClientOption[];
  value: string;
  onChange: (clientId: string) => void;
  placeholder?: string;
  noResultsText?: string;
  style?: React.CSSProperties;
}> = ({ clients, value, onChange, placeholder = '— Choose client —', noResultsText = 'No client found', style }) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlight, setHighlight] = useState(0);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const labelOf = (c: SearchableClientOption) => `${c.client_number ? `${c.client_number} · ` : ''}${c.name}`;
  const selected = clients.find((c) => c.id === value) || null;

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return clients;
    return clients.filter((c) => {
      const name = String(c.name || '').toLowerCase();
      const no = String(c.client_number || '').toLowerCase();
      return name.includes(q) || no.includes(q) || labelOf(c).toLowerCase().includes(q);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clients, query]);

  // close when clicking outside
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) {
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  useEffect(() => {
    setHighlight(0);
  }, [query, open]);

  // keep the highlighted suggestion visible
  useEffect(() => {
    const el = listRef.current?.children[highlight] as HTMLElement | undefined;
    el?.scrollIntoView({ block: 'nearest' });
  }, [highlight]);

  const pick = (c: SearchableClientOption) => {
    onChange(c.id);
    setOpen(false);
    setQuery('');
    inputRef.current?.blur();
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open && (e.key === 'ArrowDown' || e.key === 'Enter')) {
      setOpen(true);
      e.preventDefault();
      return;
    }
    if (e.key === 'ArrowDown') {
      setHighlight((h) => Math.min(h + 1, Math.max(matches.length - 1, 0)));
      e.preventDefault();
    } else if (e.key === 'ArrowUp') {
      setHighlight((h) => Math.max(h - 1, 0));
      e.preventDefault();
    } else if (e.key === 'Enter') {
      if (matches[highlight]) pick(matches[highlight]);
      e.preventDefault();
    } else if (e.key === 'Escape') {
      setOpen(false);
      setQuery('');
    }
  };

  return (
    <div ref={boxRef} style={{ position: 'relative', ...style }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '0.4rem',
          border: `1px solid ${open ? '#3b82f6' : '#cbd5e1'}`,
          borderRadius: '0.6rem',
          padding: '0 0.6rem',
          background: '#ffffff',
          boxShadow: open ? '0 0 0 3px rgba(59,130,246,0.15)' : 'none',
        }}
        onClick={() => {
          setOpen(true);
          inputRef.current?.focus();
        }}
      >
        <Search size={15} color="#94a3b8" style={{ flexShrink: 0 }} />
        <input
          ref={inputRef}
          value={open ? query : selected ? labelOf(selected) : ''}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          placeholder={open && selected ? labelOf(selected) : placeholder}
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          style={{
            flex: 1,
            minWidth: 0,
            border: 'none',
            outline: 'none',
            padding: '0.6rem 0',
            fontSize: '0.88rem',
            fontWeight: selected && !open ? 700 : 500,
            color: '#0f172a',
            background: 'transparent',
          }}
        />
        {selected && !open ? (
          <button
            type="button"
            aria-label="Clear"
            onClick={(e) => {
              e.stopPropagation();
              onChange('');
            }}
            style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 2, display: 'flex' }}
          >
            <X size={15} color="#64748b" />
          </button>
        ) : (
          <ChevronDown size={16} color="#64748b" style={{ flexShrink: 0 }} />
        )}
      </div>

      {open && (
        <div
          ref={listRef}
          role="listbox"
          style={{
            position: 'absolute',
            top: 'calc(100% + 4px)',
            left: 0,
            right: 0,
            zIndex: 50,
            maxHeight: 260,
            overflowY: 'auto',
            background: '#ffffff',
            border: '1px solid #e2e8f0',
            borderRadius: '0.6rem',
            boxShadow: '0 10px 25px rgba(15,23,42,0.12)',
          }}
        >
          {matches.length === 0 ? (
            <div style={{ padding: '0.7rem 0.8rem', fontSize: '0.84rem', color: '#64748b' }}>{noResultsText}</div>
          ) : (
            matches.map((c, i) => (
              <div
                key={c.id}
                role="option"
                aria-selected={c.id === value}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(c);
                }}
                onMouseEnter={() => setHighlight(i)}
                style={{
                  padding: '0.55rem 0.8rem',
                  fontSize: '0.86rem',
                  cursor: 'pointer',
                  background: i === highlight ? '#eff6ff' : c.id === value ? '#f8fafc' : '#ffffff',
                  color: '#0f172a',
                  fontWeight: c.id === value ? 800 : 500,
                }}
              >
                {c.client_number ? <span style={{ color: '#64748b', fontWeight: 700 }}>{c.client_number} · </span> : null}
                {c.name}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};

export default SearchableClientSelect;
