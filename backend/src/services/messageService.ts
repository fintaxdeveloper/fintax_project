/**
 * Chat between a client and FinTax (app "Message" button <-> admin portal "Messages").
 *
 * Storage: <storage>/client_messages.json (one list, written atomically).
 * Routes (all behind the global JWT guard of server.ts):
 *   GET  /api/messages?client_id=...            -> messages of one client (oldest first)
 *   POST /api/messages            {client_id, text} -> send (CLIENT = "client", ADMIN/STAFF = "fintax")
 *   POST /api/messages/read       {client_id}   -> mark the other side's messages as read for the caller
 *   GET  /api/messages/unread?client_id=...     -> unread count for the caller
 *   GET  /api/admin/messages/threads            -> admin: every active client with last message + unread count
 *   POST /api/messages/attachment (multipart: file, client_id, text?) -> send a picture or PDF
 *   GET  /api/messages/:id/attachment            -> the file of one message (same access rules)
 * A client can only read / write its own thread (canAccessClient).
 * Attachments: <storage>/message_attachments/<client>/<id>.<ext>, kept unchanged (never deleted here).
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type { Express, Response } from 'express';
import type { AuthenticatedRequest } from './authService.js';
import multer from 'multer';
import { getStorageDir, getTempDir } from './envConfig.js';
import { pool } from './pgClient.js';
import { pushService } from './pushService.js';

export type ChatSender = 'client' | 'fintax';

export interface ChatMessage {
  id: string;
  client_id: string;
  sender: ChatSender;
  sender_name: string;
  text: string;
  created_at: string;
  read_at: string | null; // when the OTHER side read it
  attachment?: ChatAttachment | null;
}

export interface ChatAttachment {
  name: string;
  mime: string;
  size: number;
  /** file name inside the attachment folder (never sent to the browser) */
  stored?: string;
}

const ATTACH_MAX_MB = 20;
const ATTACH_DIR = path.join(getStorageDir(), 'message_attachments');
const ATTACH_TYPES: Record<string, { ext: string; magic: (b: Buffer) => boolean }> = {
  'application/pdf': { ext: 'pdf', magic: (b) => b.subarray(0, 5).toString('latin1') === '%PDF-' },
  'image/jpeg': { ext: 'jpg', magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  'image/png': { ext: 'png', magic: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  'image/webp': { ext: 'webp', magic: (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP' },
  'image/heic': {
    ext: 'heic',
    magic: (b) => b.subarray(4, 8).toString('latin1') === 'ftyp' && /^(heic|heix|mif1|msf1|hevc)/.test(b.subarray(8, 12).toString('latin1')),
  },
};

/** The real type of a file from its first bytes (the browser's mime type is not trusted). */
function sniffType(file: string): string | null {
  const fd = fs.openSync(file, 'r');
  try {
    const head = Buffer.alloc(16);
    fs.readSync(fd, head, 0, 16, 0);
    for (const [mime, t] of Object.entries(ATTACH_TYPES)) if (t.magic(head)) return mime;
    return null;
  } finally {
    fs.closeSync(fd);
  }
}

function safeName(name: string): string {
  const base = path.basename(String(name || 'file')).replace(/[\u0000-\u001f"<>|:*?\\/]+/g, '_').trim();
  return (base || 'file').slice(0, 120);
}

/** What a browser or the app gets: no storage path. */
function publicMsg(m: ChatMessage): ChatMessage {
  if (!m.attachment) return m;
  const { stored: _stored, ...att } = m.attachment;
  return { ...m, attachment: att };
}

function previewText(m: ChatMessage): string {
  if (m.text) return m.text;
  if (m.attachment) return `📎 ${m.attachment.name}`;
  return '';
}

const MAX_TEXT = 4000;
const STORE_FILE = path.join(getStorageDir(), 'client_messages.json');

let cache: ChatMessage[] | null = null;

function load(): ChatMessage[] {
  if (cache) return cache;
  try {
    if (fs.existsSync(STORE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(STORE_FILE, 'utf-8'));
      cache = Array.isArray(parsed) ? parsed : [];
    } else {
      cache = [];
    }
  } catch (err) {
    console.error('[Messages] could not read store, starting empty:', err);
    cache = [];
  }
  return cache;
}

function save(list: ChatMessage[]): void {
  fs.mkdirSync(path.dirname(STORE_FILE), { recursive: true });
  const tmp = `${STORE_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(list, null, 2), 'utf-8');
  fs.renameSync(tmp, STORE_FILE);
  cache = list;
}

const senderOf = (req: AuthenticatedRequest): ChatSender => (req.user?.role === 'CLIENT' ? 'client' : 'fintax');

export const messageService = {
  list(clientId: string): ChatMessage[] {
    return load()
      .filter((m) => m.client_id === clientId)
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
  },

  send(clientId: string, sender: ChatSender, senderName: string, text: string, attachment?: ChatAttachment | null, id?: string): ChatMessage {
    const msg: ChatMessage = {
      id: id || crypto.randomUUID(),
      client_id: clientId,
      sender,
      sender_name: senderName,
      text,
      created_at: new Date().toISOString(),
      read_at: null,
      ...(attachment ? { attachment } : {}),
    };
    save([...load(), msg]);
    // FinTax wrote to the client -> push to the client's phone
    if (sender === 'fintax') {
      pushService.notifyClient(clientId, 'message', {
        body: String(text || '').trim() || (attachment?.name ? `📎 ${attachment.name}` : ''),
        screen: 'messages',
      });
    }
    return msg;
  },

  /** Marks the messages written by the other side as read. Returns how many changed. */
  markRead(clientId: string, reader: ChatSender): number {
    const now = new Date().toISOString();
    let changed = 0;
    const list = load().map((m) => {
      if (m.client_id === clientId && m.sender !== reader && !m.read_at) {
        changed++;
        return { ...m, read_at: now };
      }
      return m;
    });
    if (changed > 0) save(list);
    return changed;
  },

  unread(clientId: string, reader: ChatSender): number {
    return load().filter((m) => m.client_id === clientId && m.sender !== reader && !m.read_at).length;
  },
};

export function registerMessageRoutes(
  app: Express,
  canAccessClient: (req: AuthenticatedRequest, clientId?: string | null) => boolean
): void {
  const clientIdOf = (req: AuthenticatedRequest, raw: unknown): string =>
    req.user?.role === 'CLIENT' ? String(req.user.id) : String(raw || '').trim();

  const guard = (req: AuthenticatedRequest, res: Response, clientId: string): boolean => {
    if (!clientId) {
      res.status(400).json({ ok: false, error: 'client_id is required.' });
      return false;
    }
    if (!canAccessClient(req, clientId)) {
      res.status(403).json({ ok: false, error: 'Zugriff verweigert.' });
      return false;
    }
    return true;
  };

  app.get('/api/messages', (req: AuthenticatedRequest, res) => {
    const clientId = clientIdOf(req, req.query.client_id);
    if (!guard(req, res, clientId)) return;
    res.json({ ok: true, messages: messageService.list(clientId).map(publicMsg) });
  });

  app.post('/api/messages', (req: AuthenticatedRequest, res) => {
    const clientId = clientIdOf(req, req.body?.client_id);
    if (!guard(req, res, clientId)) return;
    const text = String(req.body?.text || '').trim();
    if (!text) return res.status(400).json({ ok: false, error: 'Message is empty.' });
    if (text.length > MAX_TEXT) return res.status(400).json({ ok: false, error: `Message is too long (max ${MAX_TEXT} characters).` });
    try {
      const sender = senderOf(req);
      const name = String((req.user as any)?.name || (sender === 'client' ? 'Client' : 'FinTax'));
      const msg = messageService.send(clientId, sender, name, text);
      // writing a message means the writer has seen the thread
      messageService.markRead(clientId, sender);
      res.status(201).json({ ok: true, message: msg });
    } catch (err: any) {
      console.error('[Messages] send failed:', err);
      res.status(500).json({ ok: false, error: err?.message || 'Message could not be saved.' });
    }
  });

  const attachUpload = multer({ dest: getTempDir(), limits: { fileSize: ATTACH_MAX_MB * 1024 * 1024, files: 1 } });

  app.post('/api/messages/attachment', (req: AuthenticatedRequest, res, next) => {
    attachUpload.single('file')(req as any, res as any, (err: any) => {
      if (err) {
        const tooBig = err?.code === 'LIMIT_FILE_SIZE';
        return res.status(tooBig ? 413 : 400).json({
          ok: false,
          error: tooBig ? `File too large (max ${ATTACH_MAX_MB} MB).` : `Upload error: ${err?.message || err}`,
        });
      }
      next();
    });
  }, (req: AuthenticatedRequest, res) => {
    const file = (req as any).file as { path: string; originalname: string; size: number } | undefined;
    const cleanup = () => {
      if (file?.path) fs.promises.unlink(file.path).catch(() => {});
    };
    const clientId = clientIdOf(req, req.body?.client_id);
    if (!guard(req, res, clientId)) return cleanup();
    if (!file) return res.status(400).json({ ok: false, error: 'No file.' });
    const text = String(req.body?.text || '').trim();
    if (text.length > MAX_TEXT) {
      cleanup();
      return res.status(400).json({ ok: false, error: `Message is too long (max ${MAX_TEXT} characters).` });
    }
    try {
      const mime = sniffType(file.path);
      if (!mime) {
        cleanup();
        return res.status(415).json({ ok: false, error: 'Only pictures (JPG, PNG, WEBP, HEIC) and PDF files can be sent.' });
      }
      const id = crypto.randomUUID();
      const dir = path.join(ATTACH_DIR, clientId.replace(/[^a-zA-Z0-9_-]/g, '_'));
      fs.mkdirSync(dir, { recursive: true });
      const stored = `${id}.${ATTACH_TYPES[mime].ext}`;
      fs.copyFileSync(file.path, path.join(dir, stored));
      cleanup();
      let name = safeName(file.originalname);
      if (!new RegExp(`\\.${ATTACH_TYPES[mime].ext === 'jpg' ? 'jpe?g' : ATTACH_TYPES[mime].ext}$`, 'i').test(name)) {
        name = `${name.replace(/\.[^.]*$/, '')}.${ATTACH_TYPES[mime].ext}`;
      }
      const sender = senderOf(req);
      const senderName = String((req.user as any)?.name || (sender === 'client' ? 'Client' : 'FinTax'));
      const msg = messageService.send(clientId, sender, senderName, text, { name, mime, size: file.size, stored }, id);
      messageService.markRead(clientId, sender);
      res.status(201).json({ ok: true, message: publicMsg(msg) });
    } catch (err: any) {
      cleanup();
      console.error('[Messages] attachment failed:', err);
      res.status(500).json({ ok: false, error: err?.message || 'File could not be saved.' });
    }
  });

  app.get('/api/messages/:id/attachment', (req: AuthenticatedRequest, res) => {
    const msg = load().find((m) => m.id === String(req.params.id || ''));
    if (!msg || !msg.attachment?.stored) return res.status(404).json({ ok: false, error: 'File not found.' });
    if (!canAccessClient(req, msg.client_id)) return res.status(403).json({ ok: false, error: 'Zugriff verweigert.' });
    const file = path.join(ATTACH_DIR, msg.client_id.replace(/[^a-zA-Z0-9_-]/g, '_'), path.basename(msg.attachment.stored));
    if (!fs.existsSync(file)) return res.status(404).json({ ok: false, error: 'File not found.' });
    const download = String(req.query.download || '') === '1';
    res.setHeader('Content-Type', msg.attachment.mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader(
      'Content-Disposition',
      `${download ? 'attachment' : 'inline'}; filename="${msg.attachment.name.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '')}"; filename*=UTF-8''${encodeURIComponent(msg.attachment.name)}`
    );
    fs.createReadStream(file).pipe(res);
  });

  app.post('/api/messages/read', (req: AuthenticatedRequest, res) => {
    const clientId = clientIdOf(req, req.body?.client_id);
    if (!guard(req, res, clientId)) return;
    res.json({ ok: true, marked: messageService.markRead(clientId, senderOf(req)) });
  });

  app.get('/api/messages/unread', (req: AuthenticatedRequest, res) => {
    const clientId = clientIdOf(req, req.query.client_id);
    if (!guard(req, res, clientId)) return;
    res.json({ ok: true, unread: messageService.unread(clientId, senderOf(req)) });
  });

  // Admin: every active client (so a chat can also be started), with last message and unread count.
  app.get('/api/admin/messages/threads', async (req: AuthenticatedRequest, res) => {
    try {
      const all = load();
      const byClient = new Map<string, ChatMessage[]>();
      for (const m of all) {
        if (!byClient.has(m.client_id)) byClient.set(m.client_id, []);
        byClient.get(m.client_id)!.push(m);
      }
      const clients = new Map<string, { name: string; client_number: string }>();
      try {
        const r = await pool.query(
          "SELECT id, name, client_number FROM users WHERE role = 'CLIENT' AND (is_active IS NULL OR is_active = true)"
        );
        for (const row of r.rows) clients.set(String(row.id), { name: String(row.name || row.id), client_number: String(row.client_number || '') });
      } catch (dbErr: any) {
        console.warn('[Messages] client list from DB not available:', dbErr?.message || dbErr);
      }
      for (const id of byClient.keys()) if (!clients.has(id)) clients.set(id, { name: id, client_number: '' });
      // only clients the caller may see (other admins' clients; for staff: clients not assigned)
      for (const id of Array.from(clients.keys())) if (!canAccessClient(req, id)) clients.delete(id);

      const threads = Array.from(clients.entries()).map(([id, c]) => {
        const msgs = (byClient.get(id) || []).slice().sort((a, b) => a.created_at.localeCompare(b.created_at));
        const last = msgs[msgs.length - 1] || null;
        return {
          client_id: id,
          client_name: c.name,
          client_number: c.client_number,
          message_count: msgs.length,
          unread: msgs.filter((m) => m.sender === 'client' && !m.read_at).length,
          last_text: last ? previewText(last).slice(0, 140) : '',
          last_sender: last ? last.sender : null,
          last_at: last ? last.created_at : null,
        };
      });
      threads.sort(
        (a, b) =>
          b.unread - a.unread ||
          String(b.last_at || '').localeCompare(String(a.last_at || '')) ||
          a.client_number.localeCompare(b.client_number, undefined, { numeric: true })
      );
      res.json({ ok: true, threads, unread_total: threads.reduce((s, t) => s + t.unread, 0) });
    } catch (err: any) {
      console.error('[Messages] threads failed:', err);
      res.status(500).json({ ok: false, error: err?.message || 'Failed to load messages' });
    }
  });
}
