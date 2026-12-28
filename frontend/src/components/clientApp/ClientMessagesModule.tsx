/**
 * Client portal: messages with the FinTax team (same chat as the Android app and the admin "Messages" panel).
 * Endpoints: GET/POST /api/messages, POST /api/messages/attachment, POST /api/messages/read,
 * GET /api/messages/:id/attachment. FinTax gets the message in the admin portal.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { DragEvent as ReactDragEvent } from 'react';
import { Check, CheckCheck, FileText, MessageSquare, Paperclip, RefreshCw, Send, X } from 'lucide-react';
import { API_BASE, C, apiGet, apiPost, apiUpload } from './clientApi';
import { fetchAuthenticatedBlobUrl, openAuthenticatedFileInNewTab } from '../../utils/authFile';

type ChatMsg = {
  id: string;
  sender: 'client' | 'fintax';
  sender_name: string;
  text: string;
  created_at: string;
  read_at: string | null;
  attachment?: { name: string; mime: string; size: number } | null;
  pending?: boolean;
  failed?: boolean;
};

const MAX_MB = 20;
const MAX_TEXT = 4000;
const ACCEPT = 'application/pdf,image/jpeg,image/png,image/webp,image/heic,.heic';
const POLL_MS = 8000;

const fmtTime = (iso: string, isDe: boolean) => new Date(iso).toLocaleTimeString(isDe ? 'de-DE' : 'en-GB', { hour: '2-digit', minute: '2-digit' });
const dayKey = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
};
function dayLabel(iso: string, isDe: boolean): string {
  const d = new Date(iso);
  const today = new Date();
  const y = new Date();
  y.setDate(today.getDate() - 1);
  if (dayKey(iso) === dayKey(today.toISOString())) return isDe ? 'Heute' : 'Today';
  if (dayKey(iso) === dayKey(y.toISOString())) return isDe ? 'Gestern' : 'Yesterday';
  return d.toLocaleDateString(isDe ? 'de-DE' : 'en-GB', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });
}
const fmtSize = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** picture inside a message: loaded with the login (no token in the URL) */
function AttachmentImage({ id, name }: { id: string; name: string }) {
  const [src, setSrc] = useState<string | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    const ctrl = new AbortController();
    let url: string | null = null;
    fetchAuthenticatedBlobUrl(`${API_BASE}/messages/${encodeURIComponent(id)}/attachment`, ctrl.signal)
      .then((u) => {
        url = u;
        setSrc(u);
      })
      .catch(() => setErr(true));
    return () => {
      ctrl.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [id]);
  if (err) return null;
  return src ? (
    <img src={src} alt={name} style={{ display: 'block', maxWidth: 'min(280px, 100%)', maxHeight: 240, borderRadius: 10, objectFit: 'cover', cursor: 'zoom-in' }} />
  ) : (
    <div style={{ width: 220, height: 140, borderRadius: 10, background: 'rgba(148,163,184,.18)' }} />
  );
}

export function ClientMessagesModule({ isDe, clientId, onUnreadChange }: { isDe: boolean; clientId: string; onUnreadChange?: (n: number) => void }) {
  const [msgs, setMsgs] = useState<ChatMsg[] | null>(null);
  const [loadErr, setLoadErr] = useState(false);
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState('');
  const [drag, setDrag] = useState(false);
  const listRef = useRef<HTMLDivElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const lastCount = useRef(0);
  const q = `client_id=${encodeURIComponent(clientId)}`;

  const markRead = useCallback(async () => {
    await apiPost('/messages/read', { client_id: clientId });
    onUnreadChange?.(0);
  }, [clientId, onUnreadChange]);

  const load = useCallback(async () => {
    const r = await apiGet<{ ok: boolean; messages: ChatMsg[] }>(`/messages?${q}`);
    if (!r || !Array.isArray(r.messages)) {
      setLoadErr(true);
      return;
    }
    setLoadErr(false);
    setMsgs((old) => {
      const keep = (old || []).filter((m) => m.pending || m.failed);
      return [...r.messages, ...keep];
    });
    if (r.messages.some((m) => m.sender === 'fintax' && !m.read_at)) markRead();
  }, [q, markRead]);

  useEffect(() => {
    load();
    const t = setInterval(() => {
      if (!document.hidden) load();
    }, POLL_MS);
    const onVis = () => !document.hidden && load();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [load]);

  // scroll to the newest message when new ones arrive
  useEffect(() => {
    const n = msgs?.length || 0;
    if (n !== lastCount.current) {
      lastCount.current = n;
      const el = listRef.current;
      if (el) requestAnimationFrame(() => (el.scrollTop = el.scrollHeight));
    }
  }, [msgs]);

  const pick = (f: File | null | undefined) => {
    setErr('');
    if (!f) return;
    if (f.size > MAX_MB * 1024 * 1024) return setErr(isDe ? `Datei zu groß (max. ${MAX_MB} MB).` : `File too large (max ${MAX_MB} MB).`);
    if (!/^(application\/pdf|image\/)/.test(f.type) && !/\.(pdf|jpe?g|png|webp|heic)$/i.test(f.name)) {
      return setErr(isDe ? 'Nur Bilder (JPG, PNG, WEBP, HEIC) und PDF.' : 'Only pictures (JPG, PNG, WEBP, HEIC) and PDF.');
    }
    setFile(f);
  };

  const send = async () => {
    const t = text.trim();
    if ((!t && !file) || sending) return;
    if (t.length > MAX_TEXT) return setErr(isDe ? `Nachricht zu lang (max. ${MAX_TEXT} Zeichen).` : `Message too long (max ${MAX_TEXT} characters).`);
    setErr('');
    setSending(true);
    const tmpId = `tmp-${Date.now()}`;
    const optimistic: ChatMsg = {
      id: tmpId,
      sender: 'client',
      sender_name: '',
      text: t,
      created_at: new Date().toISOString(),
      read_at: null,
      attachment: file ? { name: file.name, mime: file.type, size: file.size } : null,
      pending: true,
    };
    setMsgs((m) => [...(m || []), optimistic]);
    const sentFile = file;
    setText('');
    setFile(null);
    let res;
    if (sentFile) {
      const fd = new FormData();
      fd.append('client_id', clientId);
      fd.append('text', t);
      fd.append('file', sentFile);
      res = await apiUpload('/messages/attachment', fd);
    } else {
      res = await apiPost('/messages', { client_id: clientId, text: t });
    }
    setSending(false);
    if (!res.ok || !res.data?.message) {
      setMsgs((m) => (m || []).map((x) => (x.id === tmpId ? { ...x, pending: false, failed: true } : x)));
      setErr(res.data?.error || (isDe ? 'Nachricht konnte nicht gesendet werden.' : 'Message could not be sent.'));
      setText(t);
      if (sentFile) setFile(sentFile);
      return;
    }
    setMsgs((m) => (m || []).map((x) => (x.id === tmpId ? (res.data.message as ChatMsg) : x)));
  };

  const removeFailed = (id: string) => setMsgs((m) => (m || []).filter((x) => x.id !== id));

  const onDrop = (e: ReactDragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDrag(false);
    pick(e.dataTransfer.files?.[0]);
  };

  const list = msgs || [];
  const openAtt = (m: ChatMsg) => openAuthenticatedFileInNewTab(`${API_BASE}/messages/${encodeURIComponent(m.id)}/attachment`).catch(() => {});

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDrag(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDrag(false);
      }}
      onDrop={onDrop}
      style={{
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
        height: 'calc(100vh - 230px)',
        minHeight: 460,
        background: '#fff',
        border: `1px solid ${C.border}`,
        borderRadius: 20,
        overflow: 'hidden',
        boxShadow: '0 1px 2px rgba(16,24,40,0.04), 0 6px 16px rgba(16,24,40,0.05)',
      }}
    >
      {/* head */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '14px 16px', borderBottom: `1px solid ${C.border}`, background: 'linear-gradient(90deg, #f2f8f8, #ffffff)' }}>
        <div style={{ width: 42, height: 42, borderRadius: 13, background: `linear-gradient(135deg, ${C.primary}, ${C.primaryDark})`, color: '#fff', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
          <MessageSquare size={19} />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 800, fontSize: 15.5, color: C.text }}>{isDe ? 'Ihr FinTax-Team' : 'Your FinTax team'}</div>
          <div style={{ fontSize: 12.5, color: C.text2 }}>{isDe ? 'Wir antworten in der Regel am selben Werktag.' : 'We usually answer on the same working day.'}</div>
        </div>
        <button type="button" onClick={load} title={isDe ? 'Aktualisieren' : 'Refresh'} style={{ border: `1px solid ${C.border}`, background: '#fff', borderRadius: 10, padding: 8, cursor: 'pointer', color: C.text2, display: 'grid', placeItems: 'center' }}>
          <RefreshCw size={16} />
        </button>
      </div>

      {/* messages */}
      <div ref={listRef} style={{ flex: 1, overflowY: 'auto', padding: '16px 14px', display: 'flex', flexDirection: 'column', gap: 8, background: '#f7f9fb' }}>
        {msgs === null && !loadErr && <div style={{ color: C.text2, textAlign: 'center', marginTop: 40 }}>{isDe ? 'Nachrichten werden geladen …' : 'Loading messages …'}</div>}
        {loadErr && msgs === null && (
          <div style={{ color: C.red, textAlign: 'center', marginTop: 40 }}>
            {isDe ? 'Nachrichten konnten nicht geladen werden.' : 'Messages could not be loaded.'}{' '}
            <button type="button" onClick={load} style={{ border: 'none', background: 'none', color: C.primary, fontWeight: 800, cursor: 'pointer' }}>
              {isDe ? 'Erneut versuchen' : 'Try again'}
            </button>
          </div>
        )}
        {msgs !== null && list.length === 0 && (
          <div style={{ margin: 'auto', textAlign: 'center', maxWidth: 380, color: C.text2 }}>
            <div style={{ width: 64, height: 64, borderRadius: 20, margin: '0 auto 12px', background: '#e3f0f0', color: C.primary, display: 'grid', placeItems: 'center' }}>
              <MessageSquare size={28} />
            </div>
            <div style={{ fontWeight: 800, color: C.text, fontSize: 16 }}>{isDe ? 'Noch keine Nachrichten' : 'No messages yet'}</div>
            <div style={{ marginTop: 6, fontSize: 14, lineHeight: 1.5 }}>
              {isDe ? 'Schreiben Sie uns eine Frage oder schicken Sie ein Foto oder PDF – Ihr FinTax-Team antwortet hier.' : 'Write us a question or send a photo or PDF – your FinTax team answers here.'}
            </div>
          </div>
        )}
        {list.map((m, i) => {
          const mine = m.sender === 'client';
          const newDay = i === 0 || dayKey(list[i - 1].created_at) !== dayKey(m.created_at);
          const isImg = !!m.attachment && /^image\//.test(m.attachment.mime) && !m.pending && !m.failed && !/heic/i.test(m.attachment.mime);
          return (
            <div key={m.id}>
              {newDay && (
                <div style={{ textAlign: 'center', margin: '10px 0 6px' }}>
                  <span style={{ fontSize: 12, fontWeight: 700, color: C.text2, background: '#fff', border: `1px solid ${C.border}`, borderRadius: 999, padding: '4px 12px' }}>{dayLabel(m.created_at, isDe)}</span>
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: mine ? 'flex-end' : 'flex-start' }}>
                <div
                  style={{
                    maxWidth: 'min(640px, 80%)',
                    padding: '9px 12px 6px',
                    borderRadius: mine ? '16px 16px 4px 16px' : '16px 16px 16px 4px',
                    background: m.failed ? C.redBg : mine ? C.primary : '#fff',
                    color: m.failed ? C.red : mine ? '#fff' : C.text,
                    border: mine && !m.failed ? 'none' : `1px solid ${m.failed ? C.redBorder : C.border}`,
                    boxShadow: '0 1px 2px rgba(15,23,42,0.05)',
                    opacity: m.pending ? 0.7 : 1,
                  }}
                >
                  {!mine && <div style={{ fontSize: 12, fontWeight: 800, color: C.primary, marginBottom: 3 }}>{m.sender_name || 'FinTax'}</div>}
                  {m.attachment && (
                    <div style={{ marginBottom: m.text ? 6 : 2 }}>
                      {isImg ? (
                        <div onClick={() => openAtt(m)} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && openAtt(m)}>
                          <AttachmentImage id={m.id} name={m.attachment.name} />
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={m.pending || m.failed}
                          onClick={() => openAtt(m)}
                          style={{ display: 'inline-flex', alignItems: 'center', gap: 8, border: 'none', cursor: m.pending || m.failed ? 'default' : 'pointer', background: mine && !m.failed ? 'rgba(255,255,255,0.16)' : '#f1f5f9', color: 'inherit', borderRadius: 10, padding: '8px 10px', fontSize: 13, fontWeight: 700, fontFamily: 'inherit', textAlign: 'left' }}
                        >
                          <FileText size={17} />
                          <span>
                            {m.attachment.name}
                            <span style={{ display: 'block', fontSize: 11.5, fontWeight: 600, opacity: 0.75 }}>{fmtSize(m.attachment.size)}</span>
                          </span>
                        </button>
                      )}
                    </div>
                  )}
                  {m.text && <div style={{ fontSize: 14, lineHeight: 1.5, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{m.text}</div>}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 4, fontSize: 11, marginTop: 3, opacity: 0.75 }}>
                    {m.failed ? (
                      <>
                        {isDe ? 'nicht gesendet' : 'not sent'}
                        <button type="button" onClick={() => removeFailed(m.id)} style={{ border: 'none', background: 'none', color: 'inherit', cursor: 'pointer', padding: 0, display: 'flex' }} aria-label="remove">
                          <X size={13} />
                        </button>
                      </>
                    ) : m.pending ? (
                      isDe ? 'wird gesendet …' : 'sending …'
                    ) : (
                      <>
                        {fmtTime(m.created_at, isDe)}
                        {mine && (m.read_at ? <CheckCheck size={14} color="#7dd3fc" aria-label={isDe ? 'gelesen' : 'read'} /> : <Check size={14} aria-label={isDe ? 'gesendet' : 'sent'} />)}
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* input */}
      {err && <div style={{ padding: '8px 14px', background: C.redBg, color: C.red, fontSize: 13, fontWeight: 700, borderTop: `1px solid ${C.redBorder}` }}>{err}</div>}
      {file && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px 0', background: '#fff', borderTop: `1px solid ${C.border}` }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, background: '#f1f5f9', borderRadius: 10, padding: '7px 10px', fontSize: 13, fontWeight: 700, color: C.text, minWidth: 0 }}>
            <Paperclip size={15} />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 360 }}>{file.name}</span>
            <span style={{ color: C.text2, fontWeight: 600 }}>{fmtSize(file.size)}</span>
          </span>
          <button type="button" onClick={() => setFile(null)} aria-label="remove file" style={{ border: 'none', background: 'none', cursor: 'pointer', color: C.text2, display: 'flex' }}>
            <X size={17} />
          </button>
        </div>
      )}
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8, padding: 12, background: '#fff', borderTop: file ? 'none' : `1px solid ${C.border}` }}>
        <input ref={fileRef} type="file" accept={ACCEPT} style={{ display: 'none' }} onChange={(e) => (pick(e.target.files?.[0]), (e.target.value = ''))} />
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          title={isDe ? 'Foto oder PDF anhängen' : 'Attach photo or PDF'}
          style={{ width: 44, height: 44, borderRadius: 12, border: `1px solid ${C.border}`, background: '#fff', color: C.text2, cursor: 'pointer', display: 'grid', placeItems: 'center', flexShrink: 0 }}
        >
          <Paperclip size={18} />
        </button>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
          rows={1}
          maxLength={MAX_TEXT}
          placeholder={isDe ? 'Nachricht an FinTax schreiben …' : 'Write a message to FinTax …'}
          style={{ flex: 1, resize: 'none', minHeight: 44, maxHeight: 140, padding: '11px 13px', borderRadius: 12, border: `1px solid ${C.border}`, fontSize: 14, fontFamily: 'inherit', background: '#fbfcfd', boxSizing: 'border-box', outline: 'none', lineHeight: 1.45 }}
          onInput={(e) => {
            const el = e.currentTarget;
            el.style.height = 'auto';
            el.style.height = `${Math.min(140, el.scrollHeight)}px`;
          }}
        />
        <button
          type="button"
          onClick={send}
          disabled={sending || (!text.trim() && !file)}
          aria-label={isDe ? 'Senden' : 'Send'}
          style={{ height: 44, padding: '0 16px', borderRadius: 12, border: 'none', background: `linear-gradient(135deg, ${C.primary}, ${C.primaryDark})`, color: '#fff', fontWeight: 800, cursor: sending || (!text.trim() && !file) ? 'default' : 'pointer', opacity: sending || (!text.trim() && !file) ? 0.55 : 1, display: 'inline-flex', alignItems: 'center', gap: 7, flexShrink: 0, fontFamily: 'inherit', fontSize: 14 }}
        >
          <Send size={16} /> {isDe ? 'Senden' : 'Send'}
        </button>
      </div>
      <div style={{ padding: '0 14px 10px', background: '#fff', fontSize: 11.5, color: C.text2 }}>
        {isDe ? 'Enter = senden · Shift+Enter = neue Zeile · Fotos und PDF bis 20 MB' : 'Enter = send · Shift+Enter = new line · photos and PDF up to 20 MB'}
      </div>

      {drag && (
        <div style={{ position: 'absolute', inset: 0, background: 'rgba(15,82,87,0.10)', border: `2px dashed ${C.primary}`, borderRadius: 20, display: 'grid', placeItems: 'center', color: C.primary, fontWeight: 800, fontSize: 16, pointerEvents: 'none' }}>
          {isDe ? 'Datei hier ablegen' : 'Drop the file here'}
        </div>
      )}
    </div>
  );
}
