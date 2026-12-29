/**
 * Minimal SMTP sender (no extra npm package): plain/STARTTLS on 587 or implicit TLS on 465.
 * Config comes only from .env:
 *   SMTP_HOST, SMTP_PORT (587), SMTP_SECURE ("true" for 465), SMTP_USER, SMTP_PASS,
 *   SMTP_FROM (e.g. "FinTax Consulting <kanzlei@example.de>"), SMTP_REPLY_TO (optional)
 * Secrets are never logged.
 */
import net from 'net';
import tls from 'tls';
import crypto from 'crypto';

const EMAIL_RE = /^[^\s@<>,;"']+@[^\s@<>,;"']+\.[^\s@<>,;"']+$/;
const TIMEOUT_MS = 20000;

export function isValidEmail(v: string): boolean {
  return EMAIL_RE.test(String(v || '').trim());
}

/** Split "a@x.de, b@y.de; c@z.de" into a clean, de-duplicated list. */
export function parseEmailList(v: string): string[] {
  const out: string[] = [];
  for (const part of String(v || '').split(/[,;\s]+/)) {
    const e = part.trim().toLowerCase();
    if (e && !out.includes(e)) out.push(e);
  }
  return out;
}

const noCrlf = (s: string) => String(s || '').replace(/[\r\n]+/g, ' ').trim();

function encodeWord(s: string): string {
  const clean = noCrlf(s);
  // eslint-disable-next-line no-control-regex
  if (/^[\x20-\x7e]*$/.test(clean)) return clean;
  return `=?UTF-8?B?${Buffer.from(clean, 'utf8').toString('base64')}?=`;
}

/** "Name <a@b.de>" or "a@b.de" -> { name, address } */
function parseFrom(from: string): { name: string; address: string } {
  const m = noCrlf(from).match(/^(.*)<([^>]+)>\s*$/);
  if (m) return { name: m[1].trim().replace(/^"|"$/g, ''), address: m[2].trim() };
  return { name: '', address: noCrlf(from) };
}

function wrap76(b64: string): string {
  return (b64.match(/.{1,76}/g) || []).join('\r\n');
}

export function smtpConfigured(): boolean {
  return !!(process.env.SMTP_HOST && process.env.SMTP_FROM);
}

interface Reply {
  code: number;
  lines: string[];
}

class SmtpConnection {
  private sock: net.Socket | tls.TLSSocket;
  private buf = '';
  private waiting: Array<(r: Reply | Error) => void> = [];
  private pending: Array<Reply | Error> = [];
  private cur: string[] = [];

  constructor(sock: net.Socket | tls.TLSSocket) {
    this.sock = sock;
    this.attach(sock);
  }

  private attach(sock: net.Socket | tls.TLSSocket) {
    sock.setTimeout(TIMEOUT_MS);
    sock.on('data', (d: Buffer) => this.onData(d.toString('utf8')));
    sock.on('timeout', () => this.fail(new Error('SMTP timeout')));
    sock.on('error', (e: Error) => this.fail(e));
    sock.on('close', () => this.fail(new Error('SMTP connection closed')));
  }

  private detach(sock: net.Socket | tls.TLSSocket) {
    sock.removeAllListeners('data');
    sock.removeAllListeners('timeout');
    sock.removeAllListeners('error');
    sock.removeAllListeners('close');
  }

  private push(r: Reply | Error) {
    const w = this.waiting.shift();
    if (w) w(r);
    else this.pending.push(r);
  }

  private fail(e: Error) {
    this.push(e);
  }

  private onData(chunk: string) {
    this.buf += chunk;
    let idx: number;
    while ((idx = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, idx).replace(/\r$/, '');
      this.buf = this.buf.slice(idx + 1);
      this.cur.push(line);
      // final line of a reply: "250 ok" (space after the code), continuation: "250-..."
      if (/^\d{3}(?: |$)/.test(line)) {
        const code = Number(line.slice(0, 3));
        this.push({ code, lines: this.cur.map((l) => l.slice(4)) });
        this.cur = [];
      }
    }
  }

  read(): Promise<Reply> {
    const p = this.pending.shift();
    if (p) return p instanceof Error ? Promise.reject(p) : Promise.resolve(p);
    return new Promise((resolve, reject) => {
      this.waiting.push((r) => (r instanceof Error ? reject(r) : resolve(r)));
    });
  }

  async cmd(line: string, expect: number[], label?: string): Promise<Reply> {
    this.sock.write(line + '\r\n');
    const r = await this.read();
    if (!expect.includes(r.code)) {
      throw new Error(`SMTP ${label || line.split(' ')[0]} failed: ${r.code} ${r.lines.join(' ').slice(0, 200)}`);
    }
    return r;
  }

  writeRaw(data: string) {
    this.sock.write(data);
  }

  async upgradeTls(host: string): Promise<void> {
    const plain = this.sock as net.Socket;
    this.detach(plain);
    plain.on('error', () => {});
    const secure = await new Promise<tls.TLSSocket>((resolve, reject) => {
      const s = tls.connect({ socket: plain, servername: host }, () => resolve(s));
      s.once('error', reject);
    });
    this.sock = secure;
    this.attach(secure);
  }

  close() {
    try {
      this.detach(this.sock);
      // late resets after QUIT must never become an unhandled 'error' (would crash the backend)
      this.sock.on('error', () => {});
      this.sock.end();
    } catch {
      /* ignore */
    }
  }
}

export async function sendMail(opts: {
  to: string[];
  subject: string;
  text: string;
  replyTo?: string;
}): Promise<{ ok: boolean; error?: string; messageId?: string }> {
  const host = String(process.env.SMTP_HOST || '').trim();
  const fromRaw = String(process.env.SMTP_FROM || '').trim();
  if (!host || !fromRaw) {
    return { ok: false, error: 'Email sending is not set up (SMTP_HOST / SMTP_FROM missing in .env).' };
  }
  const port = Number(process.env.SMTP_PORT || 587);
  const implicitTls = String(process.env.SMTP_SECURE || '').toLowerCase() === 'true' || port === 465;
  const user = String(process.env.SMTP_USER || '');
  const pass = String(process.env.SMTP_PASS || '');
  const from = parseFrom(fromRaw);
  if (!isValidEmail(from.address)) return { ok: false, error: 'SMTP_FROM is not a valid address.' };

  const to = opts.to.map((t) => t.trim()).filter(Boolean);
  if (!to.length || to.some((t) => !isValidEmail(t))) return { ok: false, error: 'Invalid recipient email.' };
  const replyTo = opts.replyTo && isValidEmail(opts.replyTo) ? opts.replyTo.trim() : '';

  const domain = from.address.split('@')[1];
  const messageId = `<${crypto.randomUUID()}@${domain}>`;
  const headers = [
    `From: ${from.name ? `${encodeWord(from.name)} <${from.address}>` : from.address}`,
    `To: ${to.join(', ')}`,
    ...(replyTo ? [`Reply-To: ${replyTo}`] : []),
    `Subject: ${encodeWord(opts.subject)}`,
    `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: ${messageId}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
  ];
  const bodyText = String(opts.text || '').replace(/\r?\n/g, '\r\n');
  const message = headers.join('\r\n') + '\r\n\r\n' + wrap76(Buffer.from(bodyText, 'utf8').toString('base64')) + '\r\n';

  let conn: SmtpConnection | null = null;
  try {
    const sock = await new Promise<net.Socket | tls.TLSSocket>((resolve, reject) => {
      const s = implicitTls
        ? tls.connect({ host, port, servername: host }, () => resolve(s))
        : net.connect({ host, port }, () => resolve(s));
      s.once('error', reject);
      s.setTimeout(TIMEOUT_MS, () => reject(new Error('SMTP connect timeout')));
    });
    conn = new SmtpConnection(sock);
    const greet = await conn.read();
    if (greet.code !== 220) throw new Error(`SMTP greeting failed: ${greet.code}`);

    const helo = 'fintax.local';
    let ehlo = await conn.cmd(`EHLO ${helo}`, [250]);
    const has = (cap: string) => ehlo.lines.some((l) => l.toUpperCase().startsWith(cap));
    if (!implicitTls) {
      if (!has('STARTTLS')) throw new Error('SMTP server does not offer STARTTLS (refusing to send unencrypted).');
      await conn.cmd('STARTTLS', [220]);
      await conn.upgradeTls(host);
      ehlo = await conn.cmd(`EHLO ${helo}`, [250]);
    }
    if (user) {
      const auth = ehlo.lines.find((l) => l.toUpperCase().startsWith('AUTH')) || '';
      if (/\bPLAIN\b/i.test(auth) || !/\bLOGIN\b/i.test(auth)) {
        const token = Buffer.from(`\u0000${user}\u0000${pass}`, 'utf8').toString('base64');
        await conn.cmd(`AUTH PLAIN ${token}`, [235], 'AUTH');
      } else {
        await conn.cmd('AUTH LOGIN', [334], 'AUTH');
        await conn.cmd(Buffer.from(user, 'utf8').toString('base64'), [334], 'AUTH');
        await conn.cmd(Buffer.from(pass, 'utf8').toString('base64'), [235], 'AUTH');
      }
    }
    await conn.cmd(`MAIL FROM:<${from.address}>`, [250]);
    for (const r of to) await conn.cmd(`RCPT TO:<${r}>`, [250, 251]);
    await conn.cmd('DATA', [354]);
    const stuffed = message.replace(/\r\n\./g, '\r\n..');
    conn.writeRaw(stuffed + '.\r\n');
    const done = await conn.read();
    if (done.code !== 250) throw new Error(`SMTP message rejected: ${done.code} ${done.lines.join(' ').slice(0, 200)}`);
    try {
      await conn.cmd('QUIT', [221]);
    } catch {
      /* ignore */
    }
    return { ok: true, messageId };
  } catch (e: any) {
    console.warn('[smtpMail] send failed:', e?.message || e);
    return { ok: false, error: e?.message || 'Email could not be sent' };
  } finally {
    conn?.close();
  }
}

export const smtpMailService = { sendMail, smtpConfigured, isValidEmail, parseEmailList };
