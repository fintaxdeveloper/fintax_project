import React, { useEffect, useRef, useState } from 'react';
import { FileText, Paperclip, X } from 'lucide-react';
import { fetchAuthenticatedBlobUrl, openAuthenticatedFileInNewTab } from '../utils/authFile';

/** Picture or PDF sent in the client chat (same files as in the client app). */
export interface ChatAttachmentInfo {
  name: string;
  mime: string;
  size: number;
}

export const CHAT_ATTACH_ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,application/pdf,.pdf,.jpg,.jpeg,.png,.webp,.heic';
export const CHAT_ATTACH_MAX_MB = 20;

export function fmtFileSize(bytes: number): string {
  if (!bytes && bytes !== 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Checks the picked file before it is uploaded. Returns an error text, or null when it may be sent. */
export function checkChatFile(file: File, isDe: boolean): string | null {
  const okType = /^(image\/(jpeg|png|webp|heic)|application\/pdf)$/i.test(file.type) || /\.(pdf|jpe?g|png|webp|heic)$/i.test(file.name);
  if (!okType) return isDe ? 'Nur Bilder (JPG, PNG, WEBP, HEIC) und PDF-Dateien.' : 'Only pictures (JPG, PNG, WEBP, HEIC) and PDF files.';
  if (file.size > CHAT_ATTACH_MAX_MB * 1024 * 1024) return isDe ? `Datei zu groß (max. ${CHAT_ATTACH_MAX_MB} MB).` : `File too large (max ${CHAT_ATTACH_MAX_MB} MB).`;
  return null;
}

/** Sends one file (with optional text) to the chat of a client. */
export async function sendChatAttachment(apiBase: string, clientId: string, file: File, text: string): Promise<any> {
  const fd = new FormData();
  fd.append('client_id', clientId);
  if (text) fd.append('text', text);
  fd.append('file', file, file.name);
  const res = await fetch(`${apiBase}/messages/attachment`, { method: 'POST', body: fd });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data.message;
}

/** Paperclip button with a hidden file input. */
export const ChatAttachButton: React.FC<{ isDe: boolean; disabled?: boolean; onPick: (file: File) => void }> = ({ isDe, disabled, onPick }) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept={CHAT_ATTACH_ACCEPT}
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onPick(f);
          e.target.value = '';
        }}
      />
      <button
        type="button"
        disabled={disabled}
        onClick={() => inputRef.current?.click()}
        title={isDe ? 'Bild oder PDF anhängen' : 'Attach picture or PDF'}
        aria-label={isDe ? 'Bild oder PDF anhängen' : 'Attach picture or PDF'}
        style={{
          width: 44,
          height: 44,
          flexShrink: 0,
          borderRadius: '0.6rem',
          border: '1px solid #cbd5e1',
          background: '#ffffff',
          color: '#334155',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: disabled ? 'not-allowed' : 'pointer',
          opacity: disabled ? 0.6 : 1,
        }}
      >
        <Paperclip size={18} />
      </button>
    </>
  );
};

/** The picked file above the input, before sending. */
export const ChatPendingFile: React.FC<{ file: File; isDe: boolean; onRemove: () => void }> = ({ file, isDe, onRemove }) => {
  const [preview, setPreview] = useState<string | null>(null);
  useEffect(() => {
    if (!/^image\/(jpeg|png|webp)$/i.test(file.type)) return;
    const u = URL.createObjectURL(file);
    setPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        padding: '0.45rem 0.6rem',
        borderRadius: '0.6rem',
        border: '1px solid #bfdbfe',
        background: '#eff6ff',
      }}
    >
      {preview ? (
        <img src={preview} alt="" style={{ width: 40, height: 40, objectFit: 'cover', borderRadius: 6 }} />
      ) : (
        <div style={{ width: 40, height: 40, borderRadius: 6, background: '#dbeafe', color: '#1d4ed8', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <FileText size={18} />
        </div>
      )}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: '0.84rem', fontWeight: 700, color: '#0f172a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{file.name}</div>
        <div style={{ fontSize: '0.72rem', color: '#64748b' }}>
          {fmtFileSize(file.size)} · {isDe ? 'wird mit „Senden“ geschickt' : 'sent with “Send”'}
        </div>
      </div>
      <button
        type="button"
        onClick={onRemove}
        aria-label={isDe ? 'Datei entfernen' : 'Remove file'}
        style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 4, color: '#475569' }}
      >
        <X size={16} />
      </button>
    </div>
  );
};

/** A sent picture (thumbnail) or PDF (card) inside a chat bubble. Click opens it. */
export const ChatAttachmentBubble: React.FC<{
  apiBase: string;
  messageId: string;
  attachment: ChatAttachmentInfo;
  mine: boolean;
  isDe: boolean;
}> = ({ apiBase, messageId, attachment, mine, isDe }) => {
  const url = `${apiBase}/messages/${encodeURIComponent(messageId)}/attachment`;
  const isImage = /^image\/(jpeg|png|webp)$/i.test(attachment.mime);
  const [thumb, setThumb] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!isImage) return;
    let gone = false;
    let made: string | null = null;
    const ctrl = new AbortController();
    fetchAuthenticatedBlobUrl(url, ctrl.signal)
      .then((u) => {
        made = u;
        if (!gone) setThumb(u);
        else URL.revokeObjectURL(u);
      })
      .catch(() => !gone && setFailed(true));
    return () => {
      gone = true;
      ctrl.abort();
      if (made) URL.revokeObjectURL(made);
    };
  }, [url, isImage]);

  const open = () => openAuthenticatedFileInNewTab(url).catch(() => setFailed(true));

  if (isImage && thumb && !failed) {
    return (
      <button
        type="button"
        onClick={open}
        title={isDe ? 'Bild öffnen' : 'Open picture'}
        style={{ display: 'block', padding: 0, border: 'none', background: 'transparent', cursor: 'zoom-in', marginTop: 2 }}
      >
        <img src={thumb} alt={attachment.name} style={{ display: 'block', maxWidth: 260, maxHeight: 220, borderRadius: 10, objectFit: 'cover' }} />
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={open}
      title={isDe ? 'Datei öffnen' : 'Open file'}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        width: '100%',
        minWidth: 200,
        maxWidth: 300,
        padding: '0.55rem 0.65rem',
        marginTop: 2,
        borderRadius: 10,
        border: mine ? '1px solid rgba(255,255,255,0.25)' : '1px solid #e2e8f0',
        background: mine ? 'rgba(255,255,255,0.12)' : '#f8fafc',
        color: mine ? '#ffffff' : '#0f172a',
        cursor: 'pointer',
        textAlign: 'left',
        fontFamily: 'inherit',
      }}
    >
      <div
        style={{
          width: 36,
          height: 36,
          borderRadius: 8,
          flexShrink: 0,
          background: mine ? 'rgba(255,255,255,0.2)' : '#fee2e2',
          color: mine ? '#ffffff' : '#b91c1c',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: '0.62rem',
          fontWeight: 900,
        }}
      >
        {/pdf/i.test(attachment.mime) ? 'PDF' : <FileText size={16} />}
      </div>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: '0.84rem', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{attachment.name}</div>
        <div style={{ fontSize: '0.7rem', opacity: 0.75 }}>
          {fmtFileSize(attachment.size)}
          {failed ? ` · ${isDe ? 'konnte nicht geladen werden' : 'could not be loaded'}` : ` · ${isDe ? 'öffnen' : 'open'}`}
        </div>
      </div>
    </button>
  );
};
