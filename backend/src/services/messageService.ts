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
 * A client can only read / write its own thread (canAccessClient).
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type { Express, Response } from 'express';
import type { AuthenticatedRequest } from './authService.js';
import { getStorageDir } from './envConfig.js';
import { pool } from './pgClient.js';

export type ChatSender = 'client' | 'fintax';

export interface ChatMessage {
  id: string;
  client_id: string;
  sender: ChatSender;
  sender_name: string;
  text: string;
  created_at: string;
  read_at: string | null; // when the OTHER side read it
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

  send(clientId: string, sender: ChatSender, senderName: string, text: string): ChatMessage {
    const msg: ChatMessage = {
      id: crypto.randomUUID(),
      client_id: clientId,
      sender,
      sender_name: senderName,
      text,
      created_at: new Date().toISOString(),
      read_at: null,
    };
    save([...load(), msg]);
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
    res.json({ ok: true, messages: messageService.list(clientId) });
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
  app.get('/api/admin/messages/threads', async (_req: AuthenticatedRequest, res) => {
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

      const threads = Array.from(clients.entries()).map(([id, c]) => {
        const msgs = (byClient.get(id) || []).slice().sort((a, b) => a.created_at.localeCompare(b.created_at));
        const last = msgs[msgs.length - 1] || null;
        return {
          client_id: id,
          client_name: c.name,
          client_number: c.client_number,
          message_count: msgs.length,
          unread: msgs.filter((m) => m.sender === 'client' && !m.read_at).length,
          last_text: last ? last.text.slice(0, 140) : '',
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
