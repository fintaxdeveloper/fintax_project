import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, MessageSquare, RefreshCw, Search, Send } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSnackbar } from '../context/SnackbarContext';
import { ChatAttachButton, ChatAttachmentBubble, ChatPendingFile, checkChatFile, sendChatAttachment, type ChatAttachmentInfo } from './ChatAttachments';
import type { Language } from '../translations';
import { notifyMessagesChanged } from './ClientChatModal';

const API_BASE =
  typeof window !== 'undefined' &&
  window.location.hostname !== 'localhost' &&
  window.location.hostname !== '127.0.0.1'
    ? '/api'
    : 'http://localhost:5000/api';

interface ChatThread {
  client_id: string;
  client_name: string;
  client_number: string;
  message_count: number;
  unread: number;
  last_text: string;
  last_sender: 'client' | 'fintax' | null;
  last_at: string | null;
}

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
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  return sameDay ? `${two(d.getHours())}:${two(d.getMinutes())}` : `${two(d.getDate())}.${two(d.getMonth() + 1)}. ${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** Admin portal → "Messages": every client on the left, the chat with the chosen client on the right. */
export const AdminMessagesPanel: React.FC<{ lang: Language }> = ({ lang }) => {
  const isDe = lang === 'de';
  const { token } = useAuth();
  const { error } = useSnackbar();

  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingThreads, setLoadingThreads] = useState(true);
  const [loadingChat, setLoadingChat] = useState(false);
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
  const listEndRef = useRef<HTMLDivElement | null>(null);

  const headers = (json = false): Record<string, string> => ({
    ...(json ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  });

  const loadThreads = async (silent = false) => {
    if (!silent) setLoadingThreads(true);
    try {
      const res = await fetch(`${API_BASE}/admin/messages/threads`, { headers: headers() });
      const data = await res.json();
      if (res.ok && data.ok) setThreads(data.threads || []);
      else if (!silent) error(data.error || 'Failed to load messages');
    } catch (e: any) {
      if (!silent) error(e?.message || 'Failed to load messages');
    } finally {
      if (!silent) setLoadingThreads(false);
    }
  };

  const loadChat = async (clientId: string, silent = false) => {
    if (!silent) setLoadingChat(true);
    try {
      const res = await fetch(`${API_BASE}/messages?client_id=${encodeURIComponent(clientId)}`, { headers: headers() });
      const data = await res.json();
      if (res.ok && data.ok) {
        const list: ChatMessage[] = data.messages || [];
        setMessages((prev) => (silent && prev.length === list.length && prev.every((m, i) => m.read_at === list[i].read_at) ? prev : list));
        if (list.some((m) => m.sender === 'client' && !m.read_at)) {
          await fetch(`${API_BASE}/messages/read`, { method: 'POST', headers: headers(true), body: JSON.stringify({ client_id: clientId }) });
          loadThreads(true);
          notifyMessagesChanged();
        }
      } else if (!silent) {
        error(data.error || 'Failed to load chat');
      }
    } catch (e: any) {
      if (!silent) error(e?.message || 'Failed to load chat');
    } finally {
      if (!silent) setLoadingChat(false);
    }
  };

  useEffect(() => {
    loadThreads();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // new messages appear without reload
  useEffect(() => {
    const t = window.setInterval(() => {
      loadThreads(true);
      if (selectedId) loadChat(selectedId, true);
    }, 15000);
    return () => window.clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ block: 'end' });
  }, [messages.length, selectedId]);

  const openThread = (clientId: string) => {
    setSelectedId(clientId);
    setMessages([]);
    setDraft('');
    setPendingFile(null);
    loadChat(clientId);
  };

  const send = async () => {
    const text = draft.trim();
    if ((!text && !pendingFile) || !selectedId || sending) return;
    setSending(true);
    try {
      if (pendingFile) {
        const sent = await sendChatAttachment(API_BASE, selectedId, pendingFile, text);
        setDraft('');
        setPendingFile(null);
        if (sent) setMessages((m) => [...m, sent]);
        loadThreads(true);
        notifyMessagesChanged();
        return;
      }
      const res = await fetch(`${API_BASE}/messages`, {
        method: 'POST',
        headers: headers(true),
        body: JSON.stringify({ client_id: selectedId, text }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        error(data.error || (isDe ? 'Nachricht konnte nicht gesendet werden.' : 'Message could not be sent.'));
        return;
      }
      setDraft('');
      setMessages((m) => [...m, data.message]);
      loadThreads(true);
      notifyMessagesChanged();
    } catch (e: any) {
      error(e?.message || (isDe ? 'Nachricht konnte nicht gesendet werden.' : 'Message could not be sent.'));
    } finally {
      setSending(false);
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return threads;
    return threads.filter((t) => t.client_name.toLowerCase().includes(q) || t.client_number.toLowerCase().includes(q));
  }, [threads, search]);

  const selected = threads.find((t) => t.client_id === selectedId) || null;
  const unreadTotal = threads.reduce((s, t) => s + t.unread, 0);

  const card: React.CSSProperties = { background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '0.9rem' };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 260 }}>
          <h2 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: '#0f172a' }}>
            {isDe ? 'Nachrichten' : 'Messages'}
            {unreadTotal > 0 && (
              <span style={{ marginLeft: 8, background: '#dc2626', color: '#fff', borderRadius: 999, padding: '1px 9px', fontSize: '0.75rem', fontWeight: 800 }}>
                {unreadTotal} {isDe ? 'ungelesen' : 'unread'}
              </span>
            )}
          </h2>
          <div style={{ fontSize: '0.82rem', color: '#64748b' }}>
            {isDe ? 'Chat mit Ihren Mandanten (App → „Nachricht“).' : 'Chat with your clients (app → “Message” button).'}
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            loadThreads();
            if (selectedId) loadChat(selectedId);
          }}
          style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '0.6rem', padding: '0.55rem 1rem', fontWeight: 800, cursor: 'pointer' }}
        >
          <RefreshCw size={14} style={{ verticalAlign: 'middle' }} /> {isDe ? 'Aktualisieren' : 'Refresh'}
        </button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(280px, 380px) 1fr', gap: '1rem', alignItems: 'start' }}>
        {/* CLIENTS */}
        <div style={{ ...card, overflow: 'hidden' }}>
          <div style={{ padding: '0.75rem', borderBottom: '1px solid #e2e8f0', position: 'relative' }}>
            <Search size={14} style={{ position: 'absolute', left: 22, top: 22, color: '#94a3b8' }} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={isDe ? 'Mandant: Name oder Nr.' : 'Search client: name or no.'}
              style={{ width: '100%', boxSizing: 'border-box', padding: '0.5rem 0.6rem 0.5rem 1.9rem', borderRadius: '0.5rem', border: '1px solid #cbd5e1', fontSize: '0.85rem' }}
            />
          </div>
          {loadingThreads ? (
            <div style={{ padding: '1.5rem', textAlign: 'center', color: '#64748b' }}>{isDe ? 'Lade…' : 'Loading…'}</div>
          ) : filtered.length === 0 ? (
            <div style={{ padding: '1.5rem', textAlign: 'center', color: '#64748b' }}>{isDe ? 'Keine Mandanten.' : 'No clients.'}</div>
          ) : (
            filtered.map((t) => {
              const active = t.client_id === selectedId;
              return (
                <button
                  key={t.client_id}
                  type="button"
                  onClick={() => openThread(t.client_id)}
                  style={{
                    width: '100%',
                    textAlign: 'left',
                    background: active ? '#eff6ff' : '#fff',
                    border: 'none',
                    borderBottom: '1px solid #f1f5f9',
                    borderLeft: `4px solid ${t.unread > 0 ? '#dc2626' : active ? '#2563eb' : 'transparent'}`,
                    padding: '0.75rem 0.9rem',
                    cursor: 'pointer',
                    display: 'flex',
                    gap: 8,
                    alignItems: 'center',
                  }}
                >
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 800, fontSize: '0.9rem', color: '#0f172a' }}>
                      {t.client_name}
                      {t.client_number ? <span style={{ color: '#64748b', fontWeight: 600 }}> · KdNr {t.client_number}</span> : null}
                    </div>
                    <div style={{ fontSize: '0.78rem', color: t.unread > 0 ? '#0f172a' : '#64748b', fontWeight: t.unread > 0 ? 700 : 400, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {t.message_count === 0
                        ? isDe
                          ? 'Noch keine Nachrichten'
                          : 'No messages yet'
                        : `${t.last_sender === 'fintax' ? (isDe ? 'Sie: ' : 'You: ') : ''}${t.last_text}`}
                    </div>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
                    {t.last_at && <span style={{ fontSize: '0.72rem', color: '#94a3b8' }}>{fmtTime(t.last_at)}</span>}
                    {t.unread > 0 && (
                      <span style={{ background: '#dc2626', color: '#fff', borderRadius: 999, padding: '1px 8px', fontSize: '0.72rem', fontWeight: 800 }}>{t.unread}</span>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* CHAT */}
        {selected ? (
          <div style={{ ...card, display: 'flex', flexDirection: 'column', height: 'calc(100vh - 230px)', minHeight: 420 }}>
            <div style={{ padding: '0.85rem 1rem', borderBottom: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', gap: 8 }}>
              <button type="button" onClick={() => setSelectedId(null)} title={isDe ? 'Zurück' : 'Back'} style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 2 }}>
                <ChevronLeft size={18} />
              </button>
              <div style={{ fontWeight: 900, color: '#0f172a' }}>
                {selected.client_name}
                {selected.client_number ? <span style={{ color: '#64748b', fontWeight: 600 }}> · KdNr {selected.client_number}</span> : null}
              </div>
            </div>
            <div style={{ flex: 1, overflowY: 'auto', padding: '1rem', background: '#f8fafc', display: 'flex', flexDirection: 'column', gap: 6 }}>
              {loadingChat ? (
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
                          maxWidth: '72%',
                          background: mine ? '#0a4b4e' : '#fff',
                          color: mine ? '#fff' : '#0f172a',
                          border: mine ? 'none' : '1px solid #e2e8f0',
                          borderRadius: mine ? '14px 14px 4px 14px' : '14px 14px 14px 4px',
                          padding: '0.55rem 0.8rem',
                        }}
                      >
                        {!mine && <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#0a4b4e', marginBottom: 2 }}>{m.sender_name}</div>}
                        {mine && <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#cbd5e1', marginBottom: 2 }}>{m.sender_name}</div>}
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
              <div ref={listEndRef} />
            </div>
            {pendingFile && (
              <div style={{ padding: '0.6rem 0.75rem 0', borderTop: '1px solid #e2e8f0' }}>
                <ChatPendingFile file={pendingFile} isDe={isDe} onRemove={() => setPendingFile(null)} />
              </div>
            )}
            <div style={{ padding: '0.75rem', borderTop: pendingFile ? 'none' : '1px solid #e2e8f0', display: 'flex', gap: 8, alignItems: 'flex-end' }}>
              <ChatAttachButton isDe={isDe} disabled={sending} onPick={pickFile} />
              <textarea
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
                placeholder={isDe ? 'Nachricht an den Mandanten … (Enter = senden, Shift+Enter = neue Zeile)' : 'Message to the client … (Enter = send, Shift+Enter = new line)'}
                style={{ flex: 1, padding: '0.6rem', borderRadius: '0.6rem', border: '1px solid #cbd5e1', fontFamily: 'inherit', fontSize: '0.9rem', resize: 'vertical' }}
              />
              <button
                type="button"
                onClick={send}
                disabled={sending || (!draft.trim() && !pendingFile)}
                style={{
                  background: '#0a4b4e',
                  color: '#fff',
                  border: 'none',
                  borderRadius: '0.6rem',
                  padding: '0.65rem 1rem',
                  fontWeight: 800,
                  cursor: sending ? 'wait' : 'pointer',
                  opacity: sending || (!draft.trim() && !pendingFile) ? 0.6 : 1,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <Send size={15} /> {isDe ? 'Senden' : 'Send'}
              </button>
            </div>
          </div>
        ) : (
          <div style={{ ...card, padding: '3rem 2rem', textAlign: 'center', color: '#64748b' }}>
            <MessageSquare size={36} style={{ color: '#94a3b8' }} />
            <div style={{ marginTop: 8 }}>{isDe ? 'Mandant links wählen.' : 'Choose a client on the left.'}</div>
          </div>
        )}
      </div>
    </div>
  );
};
