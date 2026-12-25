import React, { useEffect, useRef, useState } from 'react';
import { MessageSquare, Send, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSnackbar } from '../context/SnackbarContext';
import { ChatAttachButton, ChatAttachmentBubble, ChatPendingFile, checkChatFile, sendChatAttachment, type ChatAttachmentInfo } from './ChatAttachments';

const API_BASE =
  typeof window !== 'undefined' &&
  window.location.hostname !== 'localhost' &&
  window.location.hostname !== '127.0.0.1'
    ? '/api'
    : 'http://localhost:5000/api';

/** Fired after messages were sent or read, so the sidebar badge updates at once. */
export const MESSAGES_CHANGED_EVENT = 'fintax:messages-changed';
export const notifyMessagesChanged = () => {
  try {
    window.dispatchEvent(new Event(MESSAGES_CHANGED_EVENT));
  } catch {
    // ignore
  }
};

interface ChatMessage {
  id: string;
  client_id: string;
  sender: 'client' | 'fintax';
  sender_name: string;
  text: string;
  created_at: string;
  read_at: string | null;
  attachment?: ChatAttachmentInfo | null;
}

function fmtTime(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const two = (n: number) => String(n).padStart(2, '0');
  const sameDay = d.toDateString() === new Date().toDateString();
  return sameDay
    ? `${two(d.getHours())}:${two(d.getMinutes())}`
    : `${two(d.getDate())}.${two(d.getMonth() + 1)}. ${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** Chat with one client in a popup (same messages as the "Messages" module and the client app). */
export const ClientChatModal: React.FC<{
  isDe: boolean;
  clientId: string;
  clientName: string;
  clientNumber?: string;
  onClose: () => void;
}> = ({ isDe, clientId, clientName, clientNumber, onClose }) => {
  const { token } = useAuth();
  const { error } = useSnackbar();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const pickFile = (f: File) => {
    const problem = checkChatFile(f, isDe);
    if (problem) {
      error(problem);
      return;
    }
    setPendingFile(f);
  };
  const endRef = useRef<HTMLDivElement | null>(null);

  const headers = (json = false): Record<string, string> => ({
    ...(json ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  });

  const load = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/messages?client_id=${encodeURIComponent(clientId)}`, { headers: headers() });
      const data = await res.json();
      if (res.ok && data.ok) {
        const list: ChatMessage[] = data.messages || [];
        setMessages((prev) =>
          silent && prev.length === list.length && prev.every((m, i) => m.read_at === list[i].read_at) ? prev : list
        );
        if (list.some((m) => m.sender === 'client' && !m.read_at)) {
          await fetch(`${API_BASE}/messages/read`, {
            method: 'POST',
            headers: headers(true),
            body: JSON.stringify({ client_id: clientId }),
          });
          notifyMessagesChanged();
        }
      } else if (!silent) {
        error(data.error || (isDe ? 'Chat konnte nicht geladen werden.' : 'Failed to load chat'));
      }
    } catch (e: any) {
      if (!silent) error(e?.message || (isDe ? 'Chat konnte nicht geladen werden.' : 'Failed to load chat'));
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    load();
    const t = window.setInterval(() => load(true), 15000);
    return () => window.clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [messages.length]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const send = async () => {
    const text = draft.trim();
    if ((!text && !pendingFile) || sending) return;
    setSending(true);
    try {
      if (pendingFile) {
        const sent = await sendChatAttachment(API_BASE, clientId, pendingFile, text);
        setDraft('');
        setPendingFile(null);
        if (sent) setMessages((m) => [...m, sent]);
        
        notifyMessagesChanged();
        return;
      }
      const res = await fetch(`${API_BASE}/messages`, {
        method: 'POST',
        headers: headers(true),
        body: JSON.stringify({ client_id: clientId, text }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        error(data.error || (isDe ? 'Nachricht konnte nicht gesendet werden.' : 'Message could not be sent.'));
        return;
      }
      setDraft('');
      if (data.message) setMessages((m) => [...m, data.message]);
      notifyMessagesChanged();
    } catch (e: any) {
      error(e?.message || (isDe ? 'Nachricht konnte nicht gesendet werden.' : 'Message could not be sent.'));
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(15,23,42,0.45)',
        zIndex: 1000,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1rem',
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        style={{
          width: 'min(620px, 100%)',
          height: 'min(640px, calc(100vh - 2rem))',
          background: '#ffffff',
          borderRadius: '1rem',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          boxShadow: '0 25px 50px rgba(15,23,42,0.25)',
        }}
      >
        <div style={{ padding: '0.9rem 1rem', borderBottom: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', gap: 10 }}>
          <MessageSquare size={18} color="#0a4b4e" />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 900, color: '#0f172a' }}>
              {isDe ? 'Nachricht' : 'Message'} · {clientName}
              {clientNumber ? <span style={{ color: '#64748b', fontWeight: 600 }}> · KdNr {clientNumber}</span> : null}
            </div>
            <div style={{ fontSize: '0.75rem', color: '#64748b' }}>
              {isDe ? 'Der Mandant sieht die Nachricht in der App.' : 'The client sees this message in the app.'}
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 4 }}>
            <X size={18} />
          </button>
        </div>

        <div style={{ flex: 1, overflowY: 'auto', padding: '1rem', background: '#f8fafc', display: 'flex', flexDirection: 'column', gap: 6 }}>
          {loading ? (
            <div style={{ textAlign: 'center', color: '#64748b' }}>{isDe ? 'Lade…' : 'Loading…'}</div>
          ) : messages.length === 0 ? (
            <div style={{ textAlign: 'center', color: '#64748b', marginTop: '2rem' }}>
              {isDe ? 'Noch keine Nachrichten. Schreiben Sie dem Mandanten.' : 'No messages yet. Write to the client.'}
            </div>
          ) : (
            messages.map((m) => {
              const mine = m.sender === 'fintax';
              return (
                <div key={m.id} style={{ display: 'flex', justifyContent: mine ? 'flex-end' : 'flex-start' }}>
                  <div
                    style={{
                      maxWidth: '75%',
                      background: mine ? '#0a4b4e' : '#ffffff',
                      color: mine ? '#ffffff' : '#0f172a',
                      border: mine ? 'none' : '1px solid #e2e8f0',
                      borderRadius: mine ? '14px 14px 4px 14px' : '14px 14px 14px 4px',
                      padding: '0.55rem 0.8rem',
                    }}
                  >
                    <div style={{ fontSize: '0.72rem', fontWeight: 800, color: mine ? '#cbd5e1' : '#0a4b4e', marginBottom: 2 }}>{m.sender_name}</div>
                    {m.attachment && <ChatAttachmentBubble apiBase={API_BASE} messageId={m.id} attachment={m.attachment} mine={mine} isDe={isDe} />}
                    {m.text && <div style={{ whiteSpace: 'pre-wrap', fontSize: '0.9rem', lineHeight: 1.35, marginTop: m.attachment ? 6 : 0 }}>{m.text}</div>}
                    <div style={{ fontSize: '0.68rem', color: mine ? '#cbd5e1' : '#94a3b8', textAlign: 'right', marginTop: 3 }}>
                      {fmtTime(m.created_at)}
                      {mine ? ` · ${m.read_at ? (isDe ? 'gelesen' : 'read') : isDe ? 'gesendet' : 'sent'}` : ''}
                    </div>
                  </div>
                </div>
              );
            })
          )}
          <div ref={endRef} />
        </div>

        {pendingFile && (
          <div style={{ padding: '0.6rem 0.75rem 0', borderTop: '1px solid #e2e8f0' }}>
            <ChatPendingFile file={pendingFile} isDe={isDe} onRemove={() => setPendingFile(null)} />
          </div>
        )}
        <div style={{ padding: '0.75rem', borderTop: pendingFile ? 'none' : '1px solid #e2e8f0', display: 'flex', gap: 8, alignItems: 'flex-end' }}>
          <ChatAttachButton isDe={isDe} disabled={sending} onPick={pickFile} />
          <textarea
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
            maxLength={4000}
            rows={2}
            placeholder={isDe ? 'Nachricht … (Enter = senden, Shift+Enter = neue Zeile)' : 'Message … (Enter = send, Shift+Enter = new line)'}
            style={{ flex: 1, padding: '0.6rem', borderRadius: '0.6rem', border: '1px solid #cbd5e1', fontFamily: 'inherit', fontSize: '0.9rem', resize: 'vertical' }}
          />
          <button
            type="button"
            onClick={send}
            disabled={sending || (!draft.trim() && !pendingFile)}
            style={{
              background: '#0a4b4e',
              color: '#ffffff',
              border: 'none',
              borderRadius: '0.6rem',
              padding: '0.65rem 1rem',
              fontWeight: 800,
              cursor: sending ? 'wait' : 'pointer',
              opacity: sending || (!draft.trim() && !pendingFile) ? 0.6 : 1,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <Send size={15} /> {isDe ? 'Senden' : 'Send'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default ClientChatModal;
