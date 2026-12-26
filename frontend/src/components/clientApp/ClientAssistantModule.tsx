/**
 * Client portal: AI assistant chat (local Ollama on the FinTax server, POST /api/assistant/chat).
 * The chat history stays in this browser tab (sessionStorage); the server keeps nothing.
 */
import { useEffect, useRef, useState } from 'react';
import { Bot, Send, Sparkles, Trash, User } from 'lucide-react';
import { C, apiPost } from './clientApi';
import { IconTile } from './clientUi';

type Msg = { role: 'user' | 'assistant'; content: string; error?: boolean };

const STORE_KEY = 'fintax_assistant_chat';

function loadHistory(): Msg[] {
  try {
    const raw = sessionStorage.getItem(STORE_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.filter((m) => m && (m.role === 'user' || m.role === 'assistant')).slice(-40) : [];
  } catch {
    return [];
  }
}

export function ClientAssistantModule({ isDe, clientId, lang, userName }: { isDe: boolean; clientId: string; lang: string; userName?: string }) {
  const [msgs, setMsgs] = useState<Msg[]>(loadHistory);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const listRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    try {
      sessionStorage.setItem(STORE_KEY, JSON.stringify(msgs.filter((m) => !m.error).slice(-40)));
    } catch {
      /* storage not available */
    }
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [msgs, busy]);

  const send = async (raw?: string) => {
    const q = String(raw ?? text).trim();
    if (!q || busy) return;
    const next: Msg[] = [...msgs.filter((m) => !m.error), { role: 'user', content: q }];
    setMsgs(next);
    setText('');
    setBusy(true);
    const res = await apiPost<any>('/assistant/chat', {
      client_id: clientId,
      lang,
      messages: next.slice(-12).map((m) => ({ role: m.role, content: m.content })),
    });
    setBusy(false);
    if (res.ok && res.data?.success && res.data.answer) {
      setMsgs((m) => [...m, { role: 'assistant', content: String(res.data.answer) }]);
    } else {
      setMsgs((m) => [
        ...m,
        {
          role: 'assistant',
          error: true,
          content: res.data?.error || (isDe ? 'Der Assistent ist gerade nicht erreichbar. Bitte später erneut versuchen.' : 'The assistant is not reachable right now. Please try again later.'),
        },
      ]);
    }
    inputRef.current?.focus();
  };

  const suggestions = isDe
    ? ['Welche Belege brauche ich jeden Monat?', 'Wie lade ich meinen Kontoauszug hoch?', 'Was gehört ins Kassenbuch?', 'Wie buche ich einen Termin?']
    : ['Which receipts do I need every month?', 'How do I upload my bank statement?', 'What goes into the cash book?', 'How do I book an appointment?'];

  const first = String(userName || '').split(' ')[0];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: 'calc(100vh - 200px)', minHeight: 460, background: '#fff', border: `1px solid ${C.border}`, borderRadius: 18, overflow: 'hidden', boxShadow: '0 1px 2px rgba(15,23,42,0.04)' }}>
      {/* header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '14px 18px', borderBottom: `1px solid ${C.border}`, background: 'radial-gradient(140% 140% at 100% 0%, #8b5cf614 0%, #ffffff 60%)' }}>
        <IconTile icon={<Bot size={20} />} from="#8b5cf6" to="#6d28d9" size={42} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 900, fontSize: 16, color: C.text }}>{isDe ? 'FinTax KI-Assistent' : 'FinTax AI assistant'}</div>
          <div style={{ fontSize: 12.5, color: C.text2, display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ width: 7, height: 7, borderRadius: 99, background: busy ? '#f59e0b' : '#10b981', display: 'inline-block' }} />
            {busy ? (isDe ? 'schreibt …' : 'typing …') : isDe ? 'Läuft auf dem FinTax-Server (DSGVO) – Ihre Daten bleiben in Deutschland' : 'Runs on the FinTax server (GDPR) – your data stays in Germany'}
          </div>
        </div>
        {msgs.length > 0 && (
          <button type="button" onClick={() => setMsgs([])} disabled={busy} title={isDe ? 'Chat leeren' : 'Clear chat'} style={{ border: `1px solid ${C.border}`, background: '#fff', borderRadius: 10, padding: '7px 10px', cursor: 'pointer', color: C.text2, display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700 }}>
            <Trash size={15} /> {isDe ? 'Leeren' : 'Clear'}
          </button>
        )}
      </div>

      {/* messages */}
      <div ref={listRef} style={{ flex: 1, overflowY: 'auto', padding: '18px', display: 'flex', flexDirection: 'column', gap: 12, background: '#f8fafc' }}>
        {msgs.length === 0 && (
          <div style={{ margin: 'auto', textAlign: 'center', maxWidth: 560 }}>
            <div style={{ display: 'inline-flex', marginBottom: 10 }}>
              <IconTile icon={<Sparkles size={24} />} from="#8b5cf6" to="#6d28d9" size={58} />
            </div>
            <div style={{ fontWeight: 900, fontSize: 18, color: C.text }}>
              {isDe ? `Hallo${first ? ` ${first}` : ''}, wie kann ich helfen?` : `Hi${first ? ` ${first}` : ''}, how can I help?`}
            </div>
            <div style={{ fontSize: 13.5, color: C.text2, margin: '6px 0 14px' }}>
              {isDe ? 'Fragen zum Portal, zu Belegen, Kasse, Lohn oder Fristen. Allgemeine Auskunft, keine verbindliche Steuerberatung.' : 'Questions about the portal, receipts, cash, payroll or deadlines. General information, not binding tax advice.'}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'center' }}>
              {suggestions.map((s) => (
                <button key={s} type="button" onClick={() => send(s)} style={{ border: '1px solid #ddd6fe', background: '#f5f3ff', color: '#5b21b6', borderRadius: 999, padding: '8px 14px', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {msgs.map((m, i) => {
          const mine = m.role === 'user';
          return (
            <div key={i} style={{ display: 'flex', gap: 10, justifyContent: mine ? 'flex-end' : 'flex-start', alignItems: 'flex-end' }}>
              {!mine && (
                <div style={{ width: 30, height: 30, borderRadius: 10, background: '#ede9fe', color: '#6d28d9', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
                  <Bot size={16} />
                </div>
              )}
              <div
                style={{
                  maxWidth: 'min(720px, 78%)',
                  padding: '10px 14px',
                  borderRadius: mine ? '16px 16px 4px 16px' : '16px 16px 16px 4px',
                  background: mine ? C.primary : m.error ? C.redBg : '#ffffff',
                  color: mine ? '#fff' : m.error ? C.red : C.text,
                  border: mine ? 'none' : `1px solid ${m.error ? C.redBorder : C.border}`,
                  fontSize: 14,
                  lineHeight: 1.5,
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                  boxShadow: '0 1px 2px rgba(15,23,42,0.05)',
                }}
              >
                {m.content}
              </div>
              {mine && (
                <div style={{ width: 30, height: 30, borderRadius: 10, background: '#e2e8f0', color: C.text2, display: 'grid', placeItems: 'center', flexShrink: 0 }}>
                  <User size={16} />
                </div>
              )}
            </div>
          );
        })}
        {busy && (
          <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end' }}>
            <div style={{ width: 30, height: 30, borderRadius: 10, background: '#ede9fe', color: '#6d28d9', display: 'grid', placeItems: 'center' }}>
              <Bot size={16} />
            </div>
            <div style={{ padding: '12px 16px', borderRadius: '16px 16px 16px 4px', background: '#fff', border: `1px solid ${C.border}`, display: 'flex', gap: 5 }}>
              {[0, 1, 2].map((d) => (
                <span key={d} className="ct-dot" style={{ width: 7, height: 7, borderRadius: 99, background: '#a78bfa', animation: `ctDot 1.2s ${d * 0.15}s infinite ease-in-out` }} />
              ))}
            </div>
          </div>
        )}
      </div>

      {/* input */}
      <div style={{ borderTop: `1px solid ${C.border}`, padding: 12, display: 'flex', gap: 10, alignItems: 'flex-end', background: '#fff' }}>
        <textarea
          ref={inputRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
          rows={1}
          maxLength={2000}
          placeholder={isDe ? 'Nachricht schreiben … (Enter = senden)' : 'Type a message … (Enter to send)'}
          style={{ flex: 1, resize: 'none', border: `1px solid ${C.border}`, borderRadius: 12, padding: '11px 14px', fontSize: 14, fontFamily: 'inherit', outline: 'none', maxHeight: 140, minHeight: 44, boxSizing: 'border-box' }}
        />
        <button
          type="button"
          onClick={() => send()}
          disabled={busy || !text.trim()}
          style={{ height: 44, padding: '0 18px', borderRadius: 12, border: 'none', background: busy || !text.trim() ? '#cbd5e1' : C.primary, color: '#fff', fontWeight: 800, cursor: busy || !text.trim() ? 'default' : 'pointer', display: 'inline-flex', alignItems: 'center', gap: 8 }}
        >
          <Send size={16} /> {isDe ? 'Senden' : 'Send'}
        </button>
      </div>
      <style>{'@keyframes ctDot { 0%, 80%, 100% { opacity: .3; transform: translateY(0) } 40% { opacity: 1; transform: translateY(-3px) } }'}</style>
    </div>
  );
}
