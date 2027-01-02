import './services/envConfig.js';
import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { v4 as uuidv4 } from 'uuid';
import { getVaultDir, getTempDir, getExportsDir, isLocalTestMode, printStartupModeBanner, getStorageDir } from './services/envConfig.js';

import { dbService } from './services/dbService.js';
import { aiService } from './services/aiService.js';
import { kassenbuchService } from './services/kassenbuchService.js';
import { documentClassifier } from './services/documentClassifier.js';
import { validationService } from './services/validationService.js';
import { exportService } from './services/exportService.js';
import { googleDriveService } from './services/googleDriveService.js';
import { testDbConnection, pool } from './services/pgClient.js';
import { authService, requireAuth, requireRole, AuthenticatedRequest } from './services/authService.js';
import { issueSession, handleRefresh, handleLogout } from './services/refreshTokenService.js';
import { bankStatementService } from './services/bankStatementService.js';
import { bankAccountService } from './services/bankAccountService.js';
import { cashEntryService, getCashCategories, checkCashEntryDate } from './services/cashEntryService.js';
import { ocrService } from './services/ocrService.js';
import { readInvoicePdf } from './services/invoicePdfReader.js';
import { registerMessageRoutes } from './services/messageService.js';
import { ollamaClient } from './services/ollamaClient.js';
import { pushService } from './services/pushService.js';
import { subscriptionService } from './services/subscriptionService.js';
import { readCashReceiptPdf, type CashReadProgress, type CashReadResult } from './services/cashReceiptReader.js';
import { companyMasterDataService } from './services/companyMasterDataService.js';
import { clientOverviewService } from './services/clientOverviewService.js';
import { clientImportService } from './services/clientImportService.js';
import { tenantService, tenantContext } from './services/tenantService.js';
import { staffAccessService } from './services/staffAccessService.js';
import { clientTodoService } from './services/clientTodoService.js';
import { clientCrmService } from './services/clientCrmService.js';
import { smtpMailService } from './services/smtpMailService.js';
import { clientPasswordVault } from './services/clientPasswordVault.js';
import { totpService } from './services/totpService.js';
import { clientCalendarService } from './services/clientCalendarService.js';
import { googleCalendarService, GOOGLE_EVENT_PREFIX } from './services/googleCalendarService.js';
import { driveDeletionWatcher } from './services/driveDeletionWatcher.js';
import { adminContractsQueueService } from './services/adminContractsQueueService.js';
import { adminCorrespondenceQueueService } from './services/adminCorrespondenceQueueService.js';
import {
  adminBookkeepingService,
  getWorkflowForMonth,
  getPaperworkQuestionsForMonth,
  answerPaperworkQuestion,
  getApprovedZipForMonth,
  setApprovedZipForMonth,
} from './services/adminBookkeepingService.js';
import { bankMonthService, BankAccountLite, docYearMonth } from './services/bankMonthService.js';
import { adminPayrollService } from './services/adminPayrollService.js';
import { correspondenceService } from './services/correspondenceService.js';
import { payrollService } from './services/payrollService.js';
import { payslipService } from './services/payslipService.js';
import { adminService, teamPasswordProblem } from './services/adminService.js';
import { clientFolderService } from './services/clientFolderService.js';
import { deletionApprovalService } from './services/deletionApprovalService.js';
import { backupService } from './services/backupService.js';
import { maskingService } from './services/maskingService.js';
import { monthlyDocumentRegistry } from './services/monthlyDocumentRegistry.js';
import { reviewService, ReviewReport, ReviewAction } from './services/reviewService.js';
import { aiCacheService } from './services/aiCacheService.js';
import { skr03Mapper } from './services/skr03Mapper.js';
import { pdfExtractor } from './services/pdfExtractor.js';
import { belegIndexService, extractVinFromText } from './services/belegIndexService.js';
import { clientRulesService } from './services/clientRulesService.js';
import { monthLockService } from './services/monthLockService.js';
import { fintaxInvoiceService } from './services/fintaxInvoiceService.js';
import { contractService } from './services/contractService.js';
import { DocumentRecord, ExtractedInvoiceData, BookingItem } from './types/document.js';

const exportResultCache = new Map<string, any>();
// ---------- Timing diagnostics (speed analysis) -> storage_local/timing.log + console ----------
const TIMING_LOG_FILE = path.join(
  fs.existsSync(path.join(process.cwd(), 'storage_local')) ? path.join(process.cwd(), 'storage_local') : process.cwd(),
  'timing.log'
);
const timingLog = (msg: string) => {
  const line = `${new Date().toISOString()} ${msg}`;
  console.log(line);
  try {
    fs.appendFileSync(TIMING_LOG_FILE, line + '\n', 'utf-8');
  } catch {
    // ignore
  }
};
{
  const origGen = exportService.generateDocumentAndMonthlySKR03Csv;
  // SPEED: read-only month reports (writeFiles:false — review gate, dashboard polling) are cached until one
  // of their input files changes. Before, the dashboard re-ran every month export (15-45 s each) on every poll,
  // which blocked the single Node thread and made a 1-page upload wait for minutes.
  // Real exports (files written) always run fresh and clear the caches.
  (exportService as any).generateDocumentAndMonthlySKR03Csv = function (this: any, ...args: any[]) {
    const t0 = Date.now();
    const opts = args[4] || {};
    const readOnly = opts.writeFiles === false;
    let cacheKey = '';
    if (readOnly) {
      try {
        const d = args[0] || {};
        cacheKey = `${d.client_id || ''}|${d.id || ''}|${args[2]}|${args[3]}|${opts.allowBlocked ? 1 : 0}|${opts.ignoreLock ? 1 : 0}|${monthGateInputSignature()}`;
        const hit = exportResultCache.get(cacheKey);
        if (hit) return hit;
      } catch {
        cacheKey = '';
      }
    }
    let result: any;
    try {
      result = (origGen as any).apply(this, args);
      return result;
    } finally {
      const clientTag = args[0]?.client_id || '';
      timingLog(`[Timing] export ${args[2]}-${String(args[3]).padStart(2, '0')} ${clientTag}${readOnly ? '' : ' (write)'}: ${Date.now() - t0} ms`);
      if (result && cacheKey) {
        if (exportResultCache.size > 300) exportResultCache.clear();
        exportResultCache.set(cacheKey, result);
      } else if (result && !readOnly) {
        exportResultCache.clear();
        try {
          monthGateCache.clear();
        } catch {
          // monthGateCache not initialised yet
        }
      }
    }
  };
  const origIdx = belegIndexService.ensureClientIndexed;
  (belegIndexService as any).ensureClientIndexed = async function (this: any, ...args: any[]) {
    const t0 = Date.now();
    try {
      return await (origIdx as any).apply(this, args);
    } finally {
      timingLog(`[Timing] ensureClientIndexed ${args[0]}: ${Date.now() - t0} ms`);
    }
  };
}

const app = express();
const PORT = process.env.PORT || 5000;

const allowedOrigins = [
  process.env.CLIENT_URL,
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:4173',
].filter(Boolean) as string[];

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error(`CORS policy blocked origin: ${origin}`));
    },
    credentials: true,
    exposedHeaders: ['Content-Disposition'],
  })
);
app.use(express.json({ limit: '10mb' }));

// Global JWT Protection: every /api route requires authentication except login/OTP/health/public avatars/cash-categories
const PUBLIC_API_PATHS = new Set(['/health', '/public/plans', '/public/signup-checkout', '/auth/login', '/auth/verify-otp', '/auth/resend-otp', '/auth/refresh', '/auth/logout', '/cash-categories', '/gcal/callback']);
app.use('/api', (req: AuthenticatedRequest, res, next) => {
  if (PUBLIC_API_PATHS.has(req.path) || req.path.startsWith('/auth/avatar/')) return next();
  return requireAuth(req, res, next);
});

// Admin RBAC Guard: /api/admin/* is for ADMIN and STAFF. Staff work in the same portal as the admin,
// but only on the clients assigned to them (see the access guard below) and without these admin tasks:
app.use('/api/admin', requireRole('ADMIN', 'STAFF'));
const ADMIN_ONLY_FOR_STAFF: Array<{ method?: string; re: RegExp }> = [
  { re: /^\/users\/.+/ }, // user management (staff may only read the team list, see GET /api/admin/users)
  { method: 'POST', re: /^\/users\/?$/ },
  { method: 'PUT', re: /^\/users\/?$/ },
  { method: 'PATCH', re: /^\/users\/?$/ },
  { method: 'DELETE', re: /^\/users\/?$/ },
  { re: /^\/assignments(\/|$)/ }, // who sees which client
  { re: /^\/client-import(\/|$)/ }, // client import center
  { method: 'POST', re: /^\/client-overview\/?$/ }, // + New client
  { method: 'DELETE', re: /^\/client-overview\/[^/]+\/?$/ }, // delete client
  { re: /^\/client-overview\/[^/]+\/archive\/?$/ }, // archive / restore client
  { re: /^\/client-overview-settings(\/|$)/ },
  { re: /^\/clients\/[^/]+\/password\/?$/ }, // client password
  { re: /^\/deletion-requests(\/|$)/ },
  { re: /^\/audit-logs(\/|$)/ },
  { re: /^\/backups(\/|$)/ },
];
app.use('/api/admin', (req: AuthenticatedRequest, res, next) => {
  if (req.user?.role !== 'STAFF') return next();
  const blocked = ADMIN_ONLY_FOR_STAFF.some((r) => (!r.method || r.method === req.method) && r.re.test(req.path));
  if (blocked) return res.status(403).json({ ok: false, error: 'Only the admin can do this.' });
  next();
});

// Super admin: only its own portal (list / create admins) – never client data.
app.use('/api', (req: AuthenticatedRequest, res, next) => {
  if (req.user?.role !== 'SUPERADMIN') return next();
  if (req.path.startsWith('/auth/') || req.path.startsWith('/superadmin/')) return next();
  return res.status(403).json({ error: 'Super admin: only the admin list is available here.' });
});

// Multi-admin separation: every staff/admin belongs to one admin (tenant) and only sees its clients.
const requestTenant = (req: AuthenticatedRequest): string | null =>
  req.user && (req.user.role === 'ADMIN' || req.user.role === 'STAFF') ? tenantService.tenantOfUser(req.user.id) : null;

// Client-isolation helper: CLIENT role may only read/modify its own client_id data;
// staff/admin only clients of their own admin.
const canAccessClient = (req: AuthenticatedRequest, targetClientId?: string | null): boolean => {
  if (!req.user) return false;
  if (req.user.role === 'ADMIN' || req.user.role === 'STAFF') {
    if (!targetClientId) return true;
    if (!tenantService.clientInTenant(requestTenant(req), String(targetClientId))) return false;
    // staff: only the clients the admin assigned to them
    if (req.user.role === 'STAFF') return staffAccessService.staffMaySee(req.user.id, String(targetClientId));
    return true;
  }
  if (req.user.role === 'SUPERADMIN') return false;
  if (!targetClientId) return false;
  return targetClientId === req.user.id;
};

app.use('/api', (req: AuthenticatedRequest, res, next) => {
  const role = req.user?.role;
  if (role !== 'ADMIN' && role !== 'STAFF') return next();
  const tenantId = requestTenant(req);
  // A client named in the request must belong to this admin.
  const named = [req.query?.client_id, req.query?.clientId, req.body?.client_id, req.body?.clientId]
    .map((v) => (typeof v === 'string' ? v.trim() : ''))
    .filter(Boolean);
  const isStaff = role === 'STAFF';
  for (const cid of named) {
    if (cid === 'all') {
      if (isStaff) return res.status(403).json({ error: 'Zugriff verweigert (only your assigned clients).' });
      continue;
    }
    if (!tenantService.clientInTenant(tenantId, cid)) {
      return res.status(403).json({ error: 'Zugriff verweigert (client of another admin).' });
    }
    if (isStaff && !staffAccessService.staffMaySee(req.user!.id, cid)) {
      return res.status(403).json({ error: 'Zugriff verweigert (client not assigned to you).' });
    }
  }
  // Lists in the answer: drop entries of other admins' clients (staff: of clients not assigned to them).
  const originalJson = res.json.bind(res);
  if (isStaff) {
    const staffId = req.user!.id;
    const allowed = (cid: string) => tenantService.clientInTenant(tenantId, cid) && staffAccessService.staffMaySee(staffId, cid);
    (res as any).json = (body: any) => {
      // a single record of a client that is not assigned: answer "not found"
      const one = body && typeof body === 'object' && !Array.isArray(body) ? body : null;
      const inner = one && [one, one.item, one.data, one.record, one.event, one.letter, one.contract, one.client, one.invoice].find(
        (x: any) => x && typeof x === 'object' && !Array.isArray(x) && (x.client_id || x.clientId)
      );
      const cid = inner ? String(inner.client_id || inner.clientId) : '';
      if (cid && !allowed(cid)) {
        res.status(404);
        return originalJson({ ok: false, error: 'Not found.' });
      }
      return originalJson(tenantService.scrubWith(allowed, body));
    };
  } else {
    (res as any).json = (body: any) => originalJson(tenantService.scrub(tenantId, body));
  }
  // New accounts created in this request belong to this admin.
  tenantContext.run({ tenantId }, () => next());
});

// CLIENT: may only name itself, and never receives another client's records.
app.use('/api', (req: AuthenticatedRequest, res, next) => {
  if (req.user?.role !== 'CLIENT') return next();
  const me = req.user.id;
  const isOther = (cid: string): boolean => {
    const key = String(cid || '').trim();
    if (!key || key === me) return false;
    const owner = tenantService.clientUserIdOf(key);
    return owner !== null ? owner !== me : key === 'all';
  };
  const named = [req.query?.client_id, req.query?.clientId, req.body?.client_id, req.body?.clientId]
    .map((v) => (typeof v === 'string' ? v.trim() : ''))
    .filter(Boolean);
  if (named.some(isOther)) return res.status(403).json({ error: 'Zugriff verweigert: fremde Mandanten-ID.' });
  const originalJson = res.json.bind(res);
  (res as any).json = (body: any) => {
    const one = body && typeof body === 'object' && !Array.isArray(body) ? body : null;
    const inner = one && [one, one.item, one.data, one.record, one.statement, one.letter, one.contract, one.client, one.invoice].find(
      (x: any) => x && typeof x === 'object' && !Array.isArray(x) && (x.client_id || x.clientId)
    );
    if (inner && isOther(String(inner.client_id || inner.clientId))) {
      res.status(404);
      return originalJson({ ok: false, error: 'Not found.' });
    }
    return originalJson(tenantService.scrubWith((cid) => !isOther(cid), body));
  };
  next();
});

// Staff: routes that name a record (not a client) – look up the record's client first.
// Client-side routes that staff never need are closed for staff.
const STAFF_CLOSED: RegExp[] = [
  /^\/bank-statements\/[^/]+/,
  /^\/bank-accounts\/[^/]+/,
  /^\/bank\/questions\//,
  /^\/master-data\/item\//,
  /^\/payroll\/(employees|submissions|queries|payslip-files)\//,
  /^\/contracts\/(queries\/)?[^/]+/,
  /^\/assistant\/job\//,
  /^\/cash-entries\/scan-job\//,
];
async function staffRecordClients(p: string): Promise<string[] | null> {
  let m: RegExpMatchArray | null;
  if ((m = p.match(/^\/admin\/contracts-queue\/([^/]+)/))) {
    const item = (await adminContractsQueueService.loadAllItems()).find((x: any) => x.id === m![1]);
    return item ? [String(item.client_id || '')] : [];
  }
  if ((m = p.match(/^\/admin\/correspondence-queue\/([^/]+)/)) || (m = p.match(/^\/correspondence\/([^/]+)/))) {
    const id = m[1].startsWith('corr_real_') ? m[1].slice('corr_real_'.length) : m[1];
    if (id === 'upload') return null; // POST /correspondence/upload names its client in the body
    const letter: any = await correspondenceService.getById(id);
    return letter ? [String(letter.client_id || '')] : [];
  }
  if ((m = p.match(/^\/admin\/calendar\/([^/]+)/))) {
    const ev: any = (await clientCalendarService.loadAllEvents()).find((x: any) => x.id === m![1]);
    if (!ev) return [];
    const ids = [ev.client_id, ...((ev.clients || []) as any[]).map((c) => c?.client_id)].filter(Boolean).map(String);
    return ids.length ? ids : null; // team appointment without a client: allowed
  }
  if ((m = p.match(/^\/admin\/payment-notices\/([^/]+)/))) {
    const r = await pool.query(`SELECT client_id FROM fintax_payment_notices WHERE id = $1`, [m[1]]);
    return r.rows[0] ? [String(r.rows[0].client_id || '')] : [];
  }
  return null;
}
app.use('/api', async (req: AuthenticatedRequest, res, next) => {
  if (req.user?.role !== 'STAFF') return next();
  try {
    const p = req.path;
    if (STAFF_CLOSED.some((re) => re.test(p))) return res.status(403).json({ error: 'Not available for staff.' });
    // a cash entry is changed only together with its client
    if (/^\/cash-entries\/[^/]+\/?$/.test(p) && !(req.query?.client_id || req.body?.client_id)) {
      return res.status(400).json({ error: 'client_id is required.' });
    }
    const owners = await staffRecordClients(p);
    if (owners !== null) {
      if (!owners.length || owners.some((cid) => !cid || !canAccessClient(req, cid))) {
        return res.status(404).json({ ok: false, error: 'Not found.' });
      }
    }
  } catch (err: any) {
    console.error('[StaffAccess] record check failed:', err?.message || err);
    return res.status(500).json({ error: 'Access check failed.' });
  }
  next();
});

// Every route with :clientId checks the client belongs to the caller's admin.
app.param('clientId', (req: any, res: any, next: any, value: any) => {
  const role = req.user?.role;
  if ((role === 'ADMIN' || role === 'STAFF') && value && !canAccessClient(req, String(value))) {
    return res.status(403).json({ error: 'Zugriff verweigert (client of another admin).' });
  }
  next();
});

// Single invoice / document of another admin's client: not found.
app.use(['/api/admin/invoices/:id', '/api/fintax-invoices/:id'], async (req: AuthenticatedRequest, res, next) => {
  try {
    const role = req.user?.role;
    if (role !== 'ADMIN' && role !== 'STAFF') return next();
    const row = await fintaxInvoiceService.getAdminRow(String(req.params.id || ''));
    if (row && !canAccessClient(req, String(row.client_id))) return res.status(404).json({ success: false, error: 'Invoice not found.' });
  } catch {
    // no such invoice id (e.g. read-pdf) -> route decides
  }
  next();
});
app.use('/api/documents/:id', (req: AuthenticatedRequest, res, next) => {
  const role = req.user?.role;
  if (role !== 'ADMIN' && role !== 'STAFF') return next();
  const doc = dbService.getById(String(req.params.id || ''));
  if (doc && doc.client_id && !canAccessClient(req, String(doc.client_id))) {
    return res.status(404).json({ error: 'Dokument nicht gefunden.' });
  }
  next();
});

// --- PUBLIC WEBSITE: plans + buy FinTax (creates a new admin = new tax office) ---
app.get('/api/public/plans', (_req, res) => {
  res.json({ ok: true, ...subscriptionService.plans() });
});

// at most 5 purchases per IP and hour (stops scripted account creation)
const signupHits = new Map<string, number[]>();
app.post('/api/public/signup-checkout', async (req: AuthenticatedRequest, res) => {
  try {
    const ip = req.ip || req.socket.remoteAddress || '127.0.0.1';
    const hourAgo = Date.now() - 60 * 60 * 1000;
    const hits = (signupHits.get(ip) || []).filter((t) => t > hourAgo);
    if (hits.length >= 5) return res.status(429).json({ ok: false, error: 'Too many attempts. Please try again later.' });

    const plan = subscriptionService.findPlan(String(req.body?.plan_id || ''));
    const billing = req.body?.billing === 'yearly' ? 'yearly' : 'monthly';
    const name = String(req.body?.name || '').trim().slice(0, 120);
    const company = String(req.body?.company || '').trim().slice(0, 160);
    const phone = String(req.body?.phone || '').trim().slice(0, 40);
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const method = ['card', 'sepa', 'paypal'].includes(String(req.body?.payment_method)) ? String(req.body.payment_method) : 'card';
    if (!plan) return res.status(400).json({ ok: false, error: 'Please choose a plan.' });
    if (!name || !company) return res.status(400).json({ ok: false, error: 'Name and company are required.' });
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ ok: false, error: 'Please enter a valid email.' });
    const weakPw = teamPasswordProblem(password);
    if (weakPw) return res.status(400).json({ ok: false, error: weakPw });
    if (req.body?.accept_terms !== true) return res.status(400).json({ ok: false, error: 'Please accept the terms and the privacy policy.' });

    const taken = await pool.query('SELECT 1 FROM users WHERE LOWER(TRIM(email)) = $1 LIMIT 1', [email]);
    if (taken.rows.length) return res.status(400).json({ ok: false, error: 'This email already has a FinTax account. Please log in.' });

    hits.push(Date.now());
    signupHits.set(ip, hits);

    // TEST payment: nothing is charged; the subscription records payment.test = true
    const user = await tenantContext.run({ tenantId: null }, () =>
      adminService.createUser(email, name, 'ADMIN', password, 'website-signup', ip)
    );
    await pool.query('UPDATE users SET tenant_id = id WHERE id = $1', [user.id]);
    await tenantService.reload();
    const sub = subscriptionService.create({ admin_id: user.id, name, company, email, phone, plan, billing, payment_method: method });
    console.log(`[Subscriptions] new ${plan.name} (${billing}) for ${email} – admin ${user.id}`);
    return res.status(201).json({
      ok: true,
      email,
      subscription: { id: sub.id, plan_name: sub.plan_name, billing: sub.billing, price: sub.price, currency: sub.currency, expires_at: sub.expires_at, reference: sub.payment.reference },
    });
  } catch (err: any) {
    console.error('[Subscriptions] signup error:', err?.message || err);
    return res.status(500).json({ ok: false, error: 'The purchase could not be completed. Please try again.' });
  }
});

// --- SUPER ADMIN: subscriptions bought on the website ---
app.get('/api/superadmin/subscriptions', requireRole('SUPERADMIN'), async (_req: AuthenticatedRequest, res) => {
  try {
    const admins = await tenantService.listAdmins();
    const byId = new Map(admins.map((a: any) => [String(a.id), a]));
    const subscriptions = subscriptionService.list().map((s) => {
      const a: any = byId.get(String(s.admin_id));
      return { ...s, admin_active: a ? a.is_active !== false : false, client_count: a?.client_count ?? 0, staff_count: a?.staff_count ?? 0 };
    });
    res.json({ ok: true, subscriptions, plans: subscriptionService.plans().plans });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err?.message || 'Failed to load subscriptions' });
  }
});

app.patch('/api/superadmin/subscriptions/:id', requireRole('SUPERADMIN'), (req: AuthenticatedRequest, res) => {
  const result = subscriptionService.update(String(req.params.id || ''), req.user?.email || 'superadmin', req.body || {});
  if (!result.ok) return res.status(400).json(result);
  return res.json(result);
});

// --- SUPER ADMIN: list and create admins (each admin has its own staff and clients) ---
app.get('/api/superadmin/admins', requireRole('SUPERADMIN'), async (_req: AuthenticatedRequest, res) => {
  try {
    const admins = await tenantService.listAdmins();
    res.json({ ok: true, admins });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err?.message || 'Failed to load admins' });
  }
});

app.post('/api/superadmin/admins', requireRole('SUPERADMIN'), async (req: AuthenticatedRequest, res) => {
  try {
    const name = String(req.body?.name || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      return res.status(400).json({ ok: false, error: 'Name and a valid email are required.' });
    }
    if (password.length < 8) {
      return res.status(400).json({ ok: false, error: 'Password must have at least 8 characters.' });
    }
    const taken = await pool.query('SELECT 1 FROM users WHERE LOWER(TRIM(email)) = $1 LIMIT 1', [email]);
    if (taken.rows.length) return res.status(400).json({ ok: false, error: `Email ${email} is already used.` });
    const ip = req.ip || req.socket.remoteAddress || '127.0.0.1';
    const user = await tenantContext.run({ tenantId: null }, () =>
      adminService.createUser(email, name, 'ADMIN', password, req.user?.id || 'superadmin', ip)
    );
    // the new admin owns a new, empty tenant
    await pool.query('UPDATE users SET tenant_id = id WHERE id = $1', [user.id]);
    await tenantService.reload();
    res.status(201).json({ ok: true, admin: { id: user.id, email: user.email, name: user.name } });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err?.message || 'Failed to create admin' });
  }
});

// Chat between client and FinTax (app "Message" button / admin "Messages")
registerMessageRoutes(app, canAccessClient);

// Ensure storage directories exist
const vaultDir = getVaultDir();
const tempDir = getTempDir();
const exportDir = getExportsDir();

[vaultDir, tempDir, exportDir].forEach((dir) => {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
});

// Configure Multer for secure uploads
const storageConfig = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, vaultDir);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname);
    const uniqueId = `doc_${uuidv4()}${ext}`;
    cb(null, uniqueId);
  },
});

// Max size of one uploaded document (bank statements are often big scans). Set UPLOAD_MAX_MB in .env to change.
const UPLOAD_MAX_MB = Math.max(1, Number(process.env.UPLOAD_MAX_MB) || 50);
// Belege bundles bigger than this are read in the background (see /api/documents/upload). .env: UPLOAD_BACKGROUND_MB
const UPLOAD_BACKGROUND_MB = Math.max(1, Number(process.env.UPLOAD_BACKGROUND_MB) || 5);
// background upload jobs run one after another (OCR is CPU heavy)
let uploadBackgroundQueue: Promise<void> = Promise.resolve();

const upload = multer({
  storage: storageConfig,
  limits: { fileSize: UPLOAD_MAX_MB * 1024 * 1024 },
});

// 1. Health Check
app.get('/api/health', async (_req, res) => {
  const dbOk = await testDbConnection();
  res.json({
    status: 'online',
    version: '1.0.0',
    service: 'FinTax AI Processing API',
    database: {
      type: 'PostgreSQL 17',
      status: dbOk ? 'CONNECTED' : 'DISCONNECTED',
      name: 'fintax_db',
    },
    timestamp: new Date().toISOString(),
  });
});

// --- AUTHENTICATION ENDPOINTS (PDF Page 1 & 11) ---
// POST /api/auth/login (Supports Email or Client Number, Triggers 2FA for Staff/Admin)
app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, identifier, password } = req.body;
    const loginId = identifier || email;

    if (!loginId || !password) {
      return res.status(400).json({ error: 'Benutzername / Mandantennummer und Passwort erforderlich.' });
    }

    const ip = req.ip || req.socket.remoteAddress || '127.0.0.1';
    const result = await authService.login(loginId, password, ip);
    if (!result) {
      return res.status(401).json({ error: 'Ungültige Anmeldedaten oder Konto deaktiviert.' });
    }

    // If 2FA OTP is required for Staff / Admin
    if (result.requires2FA) {
      return res.json({
        requires2FA: true,
        tempToken: result.tempToken,
        user: result.user,
        maskedEmail: result.maskedEmail,
        demoOtp: result.demoOtp,
        method: result.method || 'email',
        message: result.message,
      });
    }

    // Direct login for Client: short access token + refresh token (web: httpOnly cookie)
    const session = result.user ? await issueSession(req, res, result.user) : { token: result.token };
    return res.json({
      requires2FA: false,
      message: result.message,
      ...session,
      user: result.user,
    });
  } catch (err: any) {
    console.error('Login error:', err);
    return res.status(500).json({ error: 'Serverfehler bei der Anmeldung.' });
  }
});

// POST /api/auth/verify-otp (Verifies 6-digit email code for Staff/Admin)
app.post('/api/auth/verify-otp', async (req, res) => {
  try {
    const { tempToken, otp } = req.body;
    if (!tempToken || !otp) {
      return res.status(400).json({ error: 'Sitzungstoken und Einmalcode erforderlich.' });
    }

    const ip = req.ip || req.socket.remoteAddress || '127.0.0.1';
    const result = await authService.verifyOtp(tempToken, otp, ip);
    if (!result.success) {
      return res.status(401).json({ error: result.error });
    }

    const session = result.user ? await issueSession(req, res, result.user) : { token: result.token };
    return res.json({
      message: '2FA-Bestätigung erfolgreich. Willkommen bei FinTax!',
      ...session,
      user: result.user,
    });
  } catch (err: any) {
    return res.status(500).json({ error: 'Serverfehler bei der OTP-Verifizierung.' });
  }
});

// POST /api/auth/resend-otp
app.post('/api/auth/resend-otp', async (req, res) => {
  const { tempToken } = req.body;
  if (!tempToken) {
    return res.status(400).json({ error: 'Sitzungstoken erforderlich.' });
  }

  const result = await authService.resendOtp(tempToken);
  return res.json(result);
});

// Authenticator app (TOTP) for admin / staff: status, setup, confirm, switch off
const teamOnly = (req: AuthenticatedRequest, res: any): boolean => {
  if (['ADMIN', 'STAFF', 'SUPERADMIN'].includes(String(req.user?.role || ''))) return true;
  res.status(403).json({ ok: false, error: 'Only for admin and staff logins.' });
  return false;
};
app.get('/api/auth/totp', async (req: AuthenticatedRequest, res) => {
  if (!teamOnly(req, res)) return;
  return res.json({ ok: true, enabled: await totpService.isEnabled(req.user!.id), available: totpService.available() });
});
app.post('/api/auth/totp/setup', async (req: AuthenticatedRequest, res) => {
  if (!teamOnly(req, res)) return;
  try {
    const r = await totpService.startSetup(req.user!.id, req.user!.email || req.user!.id);
    return res.status(r.ok ? 200 : 400).json(r);
  } catch (err: any) {
    return res.status(500).json({ ok: false, error: err?.message || 'Setup failed' });
  }
});
app.post('/api/auth/totp/confirm', async (req: AuthenticatedRequest, res) => {
  if (!teamOnly(req, res)) return;
  try {
    const r = await totpService.confirmSetup(req.user!.id, String(req.body?.code || ''));
    if (r.ok) {
      const ip = req.ip || req.socket.remoteAddress || '127.0.0.1';
      await adminService.recordAudit(req.user!.id, 'TOTP_ENABLED', 'AUTH_2FA', ip, {});
    }
    return res.status(r.ok ? 200 : 400).json(r);
  } catch (err: any) {
    return res.status(500).json({ ok: false, error: err?.message || 'Confirm failed' });
  }
});
app.post('/api/auth/totp/disable', async (req: AuthenticatedRequest, res) => {
  if (!teamOnly(req, res)) return;
  try {
    const r = await totpService.disable(req.user!.id, String(req.body?.code || ''));
    if (r.ok) {
      const ip = req.ip || req.socket.remoteAddress || '127.0.0.1';
      await adminService.recordAudit(req.user!.id, 'TOTP_DISABLED', 'AUTH_2FA', ip, {});
    }
    return res.status(r.ok ? 200 : 400).json(r);
  } catch (err: any) {
    return res.status(500).json({ ok: false, error: err?.message || 'Failed' });
  }
});

// POST /api/auth/refresh - new access token from the refresh token (cookie or body); rotates the refresh token
app.post('/api/auth/refresh', handleRefresh);

// POST /api/auth/logout - ends this login on the server (refresh token revoked, cookie cleared)
app.post('/api/auth/logout', handleLogout);

// GET /api/auth/me
app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
  res.json({ user: req.user });
});

// GET /api/auth/profile - Check first-login status and privacy acceptance
app.get('/api/auth/profile', async (req, res) => {
  try {
    const userId = req.query.userId as string;
    if (!userId) {
      return res.status(400).json({ error: 'userId required.' });
    }
    const profile = await adminService.getUserProfile(userId);
    if (!profile) {
      return res.status(404).json({ error: 'User not found.' });
    }
    res.json({
      id: profile.id,
      email: profile.email,
      name: profile.name,
      role: profile.role,
      client_number: profile.client_number,
      phone: profile.phone || '',
      city: profile.city || '',
      profile_image: profile.profile_image || '',
      first_login_done: profile.first_login_done || false,
      privacy_accepted: !!profile.privacy_accepted_at,
      privacy_accepted_at: profile.privacy_accepted_at,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// PUT / POST /api/auth/profile - Update logged-in user's profile (name, phone, city, profile_image)
const handleUpdateProfile = async (req: AuthenticatedRequest, res: express.Response) => {
  try {
    const targetUserId = req.user?.role === 'ADMIN' && req.body.userId
      ? String(req.body.userId)
      : req.user?.id;
    if (!targetUserId) {
      return res.status(401).json({ error: 'Nicht autorisiert.' });
    }
    const { name, phone, city, profile_image } = req.body;
    const ip = req.ip || req.socket.remoteAddress || '127.0.0.1';
    const updated = await adminService.updateUserProfile(
      targetUserId,
      { name, phone, city, profile_image },
      ip
    );
    if (!updated) {
      return res.status(404).json({ error: 'Benutzer nicht gefunden oder keine Änderungen.' });
    }
    return res.json({
      success: true,
      message: 'Profil erfolgreich aktualisiert (Profile updated successfully).',
      user: {
        id: updated.id,
        email: updated.email,
        name: updated.name,
        role: updated.role,
        clientNumber: updated.client_number || undefined,
        phone: updated.phone || '',
        city: updated.city || '',
        profile_image: updated.profile_image || '',
        first_login_done: updated.first_login_done || false,
        privacy_accepted: !!updated.privacy_accepted_at,
      },
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
};
app.put('/api/auth/profile', handleUpdateProfile);
app.post('/api/auth/profile', handleUpdateProfile);

// POST /api/auth/profile/avatar - Upload user profile image (JPEG/PNG/WebP)
const AVATARS_DIR = path.resolve(process.cwd(), '../storage/avatars');
if (!fs.existsSync(AVATARS_DIR)) {
  fs.mkdirSync(AVATARS_DIR, { recursive: true });
}
app.post('/api/auth/profile/avatar', upload.single('avatar'), async (req: AuthenticatedRequest, res) => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ error: 'Nicht autorisiert.' });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'Kein Profilbild ausgewählt (No avatar file uploaded).' });
    }
    const ext = path.extname(req.file.originalname || '').toLowerCase() || '.jpg';
    const safeExt = ['.jpg', '.jpeg', '.png', '.webp'].includes(ext) ? ext : '.jpg';
    const safeUserId = userId.replace(/[^a-zA-Z0-9_-]/g, '_');
    const finalName = `${safeUserId}_${Date.now()}${safeExt}`;
    const destPath = path.join(AVATARS_DIR, finalName);
    fs.copyFileSync(req.file.path, destPath);
    try { fs.unlinkSync(req.file.path); } catch {}

    const avatarUrl = `/api/auth/avatar/${finalName}`;
    const ip = req.ip || req.socket.remoteAddress || '127.0.0.1';
    const updated = await adminService.updateUserProfile(userId, { profile_image: avatarUrl }, ip);

    return res.json({
      success: true,
      profile_image: avatarUrl,
      user: updated ? {
        id: updated.id,
        email: updated.email,
        name: updated.name,
        role: updated.role,
        clientNumber: updated.client_number || undefined,
        phone: updated.phone || '',
        city: updated.city || '',
        profile_image: updated.profile_image || avatarUrl,
        first_login_done: updated.first_login_done || false,
        privacy_accepted: !!updated.privacy_accepted_at,
      } : undefined,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// GET /api/auth/avatar/:filename - Serve uploaded user avatar image
app.get('/api/auth/avatar/:filename', (req, res) => {
  const safeName = path.basename(req.params.filename || '');
  if (!safeName || safeName.includes('..')) {
    return res.status(400).end();
  }
  const filePath = path.join(AVATARS_DIR, safeName);
  if (!fs.existsSync(filePath)) {
    return res.status(404).end();
  }
  res.setHeader('Cache-Control', 'public, max-age=86400');
  return res.sendFile(filePath);
});

// POST /api/auth/change-password - First-login password change (PDF requirement)
app.post('/api/auth/change-password', async (req, res) => {
  try {
    const { userId, currentPassword, newPassword } = req.body;
    if (!userId || !currentPassword || !newPassword) {
      return res.status(400).json({ error: 'userId, currentPassword, and newPassword required.' });
    }
    const ip = req.ip || req.socket.remoteAddress || '127.0.0.1';
    const result = await adminService.changePassword(userId, currentPassword, newPassword, ip);
    if (!result.success) {
      return res.status(400).json({ error: result.error });
    }
    res.json({ message: 'Passwort erfolgreich geändert (Password changed successfully).', success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/auth/forgot-password* - Disabled for clients; only Admin can change client passwords
app.post('/api/auth/forgot-password', (_req, res) => {
  return res.status(403).json({
    success: false,
    error: 'Only your administrator can reset your password. Please contact FinTax.',
  });
});

app.post('/api/auth/forgot-password/verify-otp', (_req, res) => {
  return res.status(403).json({
    success: false,
    error: 'Only your administrator can reset your password. Please contact FinTax.',
  });
});

app.post('/api/auth/forgot-password/reset', (_req, res) => {
  return res.status(403).json({
    success: false,
    error: 'Only your administrator can reset your password. Please contact FinTax.',
  });
});

// GET /api/admin/clients/:clientId/password - Admin-only: show the password the admin last set (encrypted vault, audit-logged)
app.get('/api/admin/clients/:clientId/password', requireAuth, requireRole('ADMIN'), async (req: AuthenticatedRequest, res) => {
  try {
    const clientId = String(req.params.clientId || '').trim();
    const dossier = await clientOverviewService.getClientDossier(clientId);
    const u = await pool.query(
      `SELECT id FROM users WHERE role = 'CLIENT' AND (id = $1 OR ($2 <> '' AND TRIM(COALESCE(client_number, '')) = $2)) LIMIT 1`,
      [clientId, String(dossier?.client_number || '').trim()]
    );
    const userId = u.rows[0]?.id;
    if (!userId) return res.status(404).json({ ok: false, reason: 'no_login', error: 'Client login not found.' });
    const result = await clientPasswordVault.reveal(userId);
    if (result.ok) {
      const ip = req.ip || req.socket.remoteAddress || '127.0.0.1';
      await adminService.recordAudit(req.user?.id || 'admin', 'CLIENT_PASSWORD_VIEWED', 'AUTH', ip, { target_user_id: userId });
    }
    return res.json(result);
  } catch (err: any) {
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to read password' });
  }
});

// POST /api/admin/clients/:clientId/password - Admin-only client password change
app.post('/api/admin/clients/:clientId/password', requireAuth, requireRole('ADMIN'), async (req: AuthenticatedRequest, res) => {
  try {
    const clientId = String(req.params.clientId || '').trim();
    const newPassword = String(req.body?.newPassword || '');
    const dossier = await clientOverviewService.getClientDossier(clientId);
    const ip = req.ip || req.socket.remoteAddress || '127.0.0.1';
    const result = await adminService.adminSetClientPassword(
      {
        clientId,
        clientNumber: dossier?.client_number || req.body?.clientNumber,
        email: dossier?.email || req.body?.email,
      },
      newPassword,
      req.user?.id || 'admin',
      ip
    );
    if (!result.success) {
      return res.status(400).json({ ok: false, error: result.error });
    }
    return res.json({ ok: true, message: 'Client password updated successfully.' });
  } catch (err: any) {
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to update password' });
  }
});

// POST /api/auth/accept-privacy - GDPR privacy notice acceptance
app.post('/api/auth/accept-privacy', async (req, res) => {
  try {
    const { userId } = req.body;
    if (!userId) {
      return res.status(400).json({ error: 'userId required.' });
    }
    const ip = req.ip || req.socket.remoteAddress || '127.0.0.1';
    const result = await adminService.acceptPrivacy(userId, ip);
    res.json({ message: 'Datenschutzhinweis akzeptiert (Privacy notice accepted).', success: result.success });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// --- BANK STATEMENT TRACKING & RECONCILIATION ENDPOINTS (PDF Page 8) ---
// GET /api/bank-statements - List all statements
app.get('/api/bank-statements', async (req: AuthenticatedRequest, res) => {
  try {
    // only statements of clients the caller may see (a client: only its own)
    const list = (await bankStatementService.getAllStatements()).filter((row: any) => {
      const cid = row?.document_id ? dbService.getById(String(row.document_id))?.client_id : null;
      if (!cid) return req.user?.role === 'ADMIN' && canAccessClient(req, null);
      return canAccessClient(req, String(cid));
    });
    res.json(list);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/bank-statements/:id - Get statement details and reconciled transactions
app.get('/api/bank-statements/:id', async (req: AuthenticatedRequest, res) => {
  try {
    const statement: any = await bankStatementService.getStatementById(String(req.params.id));
    const ownerId = statement?.document_id ? dbService.getById(String(statement.document_id))?.client_id : null;
    const mayOpen = ownerId ? canAccessClient(req, String(ownerId)) : req.user?.role === 'ADMIN';
    if (!statement || !mayOpen) {
      return res.status(404).json({ error: 'Kontoauszug nicht gefunden (Statement not found).' });
    }
    res.json(statement);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/bank-statements/upload - Upload and process bank statement
app.post('/api/bank-statements/upload', upload.single('statement'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Keine Datei ausgewählt.' });
    }

    const { originalname, filename, path: filePath, mimetype, size } = req.file;
    const authReq = req as AuthenticatedRequest;
    const requestedClientId = (req.body.client_id || '').trim();
    if (authReq.user?.role === 'CLIENT' && requestedClientId && requestedClientId !== authReq.user.id) {
      return res.status(403).json({ error: 'Zugriff verweigert: fremde Mandanten-ID.' });
    }
    const clientId = authReq.user?.role === 'CLIENT' ? authReq.user.id : (requestedClientId || 'user_qa24_704');
    if (authReq.user?.role !== 'CLIENT' && !canAccessClient(authReq, clientId)) {
      if (req.file?.path) fs.promises.unlink(req.file.path).catch(() => {});
      return res.status(403).json({ error: 'Zugriff verweigert (client not assigned to you).' });
    }
    const docId = uuidv4();

    // Create document record
    const newDoc: DocumentRecord = {
      id: docId,
      client_id: clientId,
      original_filename: originalname,
      stored_filename: filename,
      file_path: filePath,
      mime_type: mimetype,
      size_bytes: size,
      uploaded_at: new Date().toISOString(),
      status: 'PROCESSING',
    };
    dbService.create(newDoc);

    const parsedStatement = await bankStatementService.processBankStatement(filePath, mimetype, docId);

    dbService.update(docId, {
      status: parsedStatement.is_reconciled ? 'APPROVED' : 'NEEDS_ATTENTION',
      staff_notes: parsedStatement.reconciliation_error || 'Running balance verified successfully',
    });

    res.status(201).json({
      message: 'Kontoauszug erfolgreich verarbeitet und abgeglichen.',
      statement: parsedStatement,
    });
  } catch (err: any) {
    console.error('Bank statement processing error:', err);
    res.status(500).json({ error: err.message || 'Fehler beim Verarbeiten des Kontoauszugs.' });
  }
});

// POST /api/bank-statements/sample-demo - Create PDF Page 8 sample for instant testing
app.post('/api/bank-statements/sample-demo', async (_req, res) => {
  try {
    const docId = `doc_bank_${uuidv4()}`;
    const sampleDoc: DocumentRecord = {
      id: docId,
      original_filename: 'Kontoauszug_DeutscheBank_Oktober2026.pdf',
      stored_filename: `${docId}.pdf`,
      file_path: path.resolve(vaultDir, `${docId}.pdf`),
      mime_type: 'application/pdf',
      size_bytes: 142800,
      uploaded_at: new Date().toISOString(),
      status: 'APPROVED',
    };
    dbService.create(sampleDoc);

    const statementId = `stmt_db_demo_2026_10`;
    await pool.query(
      `INSERT INTO bank_statements (id, document_id, account_number, statement_period, opening_balance, closing_balance)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (document_id) DO UPDATE SET
         account_number = EXCLUDED.account_number,
         opening_balance = EXCLUDED.opening_balance,
         closing_balance = EXCLUDED.closing_balance`,
      [statementId, docId, 'DE89 3704 0044 0532 0130 00', 'October 2026', 5000.00, 5381.00]
    );

    // Insert 3 exact rows from PDF Page 8
    const txRows = [
      { id: `tx_1_${docId}`, date: '01.10.2026', desc: 'Opening balance / Eröffnungssaldo', debit: null, credit: null, bal: 5000.00 },
      { id: `tx_2_${docId}`, date: '02.10.2026', desc: 'Office supplies GmbH (Bürobedarf)', debit: 119.00, credit: null, bal: 4881.00 },
      { id: `tx_3_${docId}`, date: '04.10.2026', desc: 'Customer payment / Kundenzahlung Rechnung RE-904', debit: null, credit: 500.00, bal: 5381.00 },
    ];

    for (const t of txRows) {
      await pool.query(
        `INSERT INTO bank_transactions (id, statement_id, date, description, debit, credit, running_balance)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (id) DO NOTHING`,
        [t.id, statementId, t.date, t.desc, t.debit, t.credit, t.bal]
      );
    }

    res.json({ message: 'Sample Deutsche Bank statement initialized successfully.', id: statementId });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// --- BANK ACCOUNTS & CARD IBAN SCANNER ENDPOINTS ---
// GET /api/bank-accounts - List saved bank accounts for a client
app.get('/api/bank-accounts', async (req: AuthenticatedRequest, res) => {
  try {
    const clientId = String(req.query.client_id || req.user?.id || '').trim();
    if (!clientId) {
      return res.status(400).json({ error: 'client_id is required.' });
    }
    if (!canAccessClient(req, clientId)) {
      return res.status(403).json({ error: 'Zugriff verweigert (Access denied).' });
    }
    const accounts = await bankAccountService.listAccounts(clientId);
    return res.json(accounts);
  } catch (err: any) {
    console.error('List bank accounts error:', err);
    return res.status(500).json({ error: err.message });
  }
});

// POST /api/bank-accounts - Save bank account (IBAN + optional label) to PostgreSQL
app.post('/api/bank-accounts', async (req: AuthenticatedRequest, res) => {
  try {
    const body = req.body || {};
    const clientId = String(body.client_id || req.user?.id || '').trim();
    const iban = String(body.iban || '').trim();
    const label = String(body.label || body.account_name || '').trim();
    const bankName = String(body.bank_name || '').trim();
    const bic = String(body.bic || '').trim();

    if (!clientId) {
      return res.status(400).json({ error: 'client_id is required.' });
    }
    if (!canAccessClient(req, clientId)) {
      return res.status(403).json({ error: 'Zugriff verweigert (Access denied).' });
    }
    if (!iban || iban.replace(/[^A-Za-z0-9]/g, '').length < 8) {
      return res.status(400).json({ error: 'Valid IBAN is required.' });
    }

    const account = await bankAccountService.createAccount({
      client_id: clientId,
      iban,
      label,
      bank_name: bankName,
      bic,
    });

    return res.status(201).json({
      success: true,
      message: 'Bank account saved successfully.',
      account,
    });
  } catch (err: any) {
    console.error('Create bank account error:', err);
    return res.status(500).json({ error: err.message });
  }
});

// DELETE /api/bank-accounts/:id - Delete a saved bank account
app.delete('/api/bank-accounts/:id', async (req: AuthenticatedRequest, res) => {
  try {
    const accountId = String(req.params.id || '').trim();
    const clientId = req.user?.role === 'CLIENT' ? req.user.id : (req.query.client_id as string | undefined);
    const deleted = await bankAccountService.deleteAccount(accountId, clientId);
    if (!deleted) {
      return res.status(404).json({ error: 'Bank account not found.' });
    }
    return res.json({ success: true });
  } catch (err: any) {
    console.error('Delete bank account error:', err);
    return res.status(500).json({ error: err.message });
  }
});

// POST /api/bank-accounts/scan-card - Extract IBAN from photographed bank card image
app.post('/api/bank-accounts/scan-card', upload.single('card'), async (req, res) => {
  const filePath = req.file?.path;
  try {
    if (!req.file || !filePath) {
      return res.status(400).json({ error: 'No bank card image uploaded.' });
    }
    const result = await bankAccountService.scanBankCard(filePath, req.file.mimetype || 'image/jpeg');
    return res.json(result);
  } catch (err: any) {
    console.error('Scan bank card error:', err);
    return res.status(500).json({ success: false, error: err.message });
  } finally {
    if (filePath && fs.existsSync(filePath)) {
      try {
        fs.unlinkSync(filePath);
      } catch {
        // ignore cleanup error
      }
    }
  }
});

// --- CLIENT APP BANK (#bank / #konto) ---
// Real data: statements + Belege of the client and the transaction<->receipt matching of the normal monthly
// export (same result as the Review Gate). Replaces the earlier demo-store version of these endpoints.
const bankStatementTextCache = new Map<string, string>();
const loadBankAccountsSafe = async (clientId: string): Promise<BankAccountLite[]> => {
  try {
    const rows = await bankAccountService.listAccounts(clientId);
    return rows.map((r) => ({
      id: String(r.id),
      iban_compact: r.iban_compact || null,
      last4: String(r.last4 || ''),
      bank_name: r.bank_name || null,
      account_name: r.account_name || null,
    }));
  } catch (e: any) {
    console.warn('[Bank App] Could not load bank accounts:', e?.message || e);
    return [];
  }
};
const bankClientDocs = (clientId: string): DocumentRecord[] =>
  dbService.getAll().filter((d) => (d.client_id || 'user_client_1') === clientId && !d.is_duplicate);
const bankStatementTexts = async (docs: DocumentRecord[], accounts: BankAccountLite[]): Promise<Map<string, string>> => {
  const out = new Map<string, string>();
  for (const d of bankMonthService.statementsNeedingText(docs, accounts)) {
    if (!bankStatementTextCache.has(d.id)) {
      let txt = '';
      try {
        if (d.file_path && fs.existsSync(d.file_path)) txt = await pdfExtractor.extractText(d.file_path);
      } catch {
        txt = '';
      }
      bankStatementTextCache.set(d.id, txt);
    }
    out.set(d.id, bankStatementTextCache.get(d.id) || '');
  }
  return out;
};
/**
 * Monthly export result for the app, shared with the Review-Gate cache. A slightly stale cached result is served
 * at once and refreshed in the background (each month export can take seconds and blocks the server);
 * only a month never computed before is computed right away.
 */
const loadBankMonthScope = (clientId: string, year: number, month: number) => {
  const key = `${clientId}|${year}|${month}`;
  const sig = monthGateInputSignature();
  const cached = monthGateCache.get(key);
  if (cached && cached.sig === sig) return cached.data;
  if (cached && cached.data) {
    scheduleMonthGate(key, true);
    return cached.data;
  }
  let data: ReturnType<typeof buildReviewReportForScope> | null = null;
  try {
    data = buildReviewReportForScope(clientId, year, month);
  } catch (e: any) {
    console.warn(`[Bank App] month ${year}-${month} could not be computed:`, e?.message || e);
    data = null;
  }
  monthGateCache.set(key, { sig, data });
  return data;
};
const bankClientIdOf = (req: AuthenticatedRequest, raw: unknown): string =>
  req.user?.role === 'CLIENT' ? req.user.id : String(raw || '').trim();

// GET /api/bank/overview?client_id&year&month - #bank screen: per account statement present + receipts count
app.get('/api/bank/overview', async (req: AuthenticatedRequest, res) => {
  try {
    const clientId = bankClientIdOf(req, req.query.client_id);
    if (!clientId) return res.status(400).json({ ok: false, error: 'client_id is required.' });
    if (!canAccessClient(req, clientId)) return res.status(403).json({ ok: false, error: 'Zugriff verweigert.' });
    const now = new Date();
    const year = Number(req.query.year) || now.getFullYear();
    const month = Number(req.query.month) || now.getMonth() + 1;
    if (!(month >= 1 && month <= 12)) return res.status(400).json({ ok: false, error: 'month must be 1-12.' });
    const accounts = await loadBankAccountsSafe(clientId);
    const docs = bankClientDocs(clientId);
    const textByDocId = await bankStatementTexts(docs, accounts);
    return res.json({ ok: true, ...bankMonthService.overview({ clientId, year, month, accounts, clientDocs: docs, textByDocId }) });
  } catch (err: any) {
    console.error('[GET /api/bank/overview] Error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to load bank overview' });
  }
});

// GET /api/bank/account-months?client_id&account_id - #konto screen: months + AI check of one account
app.get('/api/bank/account-months', async (req: AuthenticatedRequest, res) => {
  try {
    const clientId = bankClientIdOf(req, req.query.client_id);
    if (!clientId) return res.status(400).json({ ok: false, error: 'client_id is required.' });
    if (!canAccessClient(req, clientId)) return res.status(403).json({ ok: false, error: 'Zugriff verweigert.' });
    const accounts = await loadBankAccountsSafe(clientId);
    const key = String(req.query.account_id || req.query.last4 || '').trim();
    const acc = accounts.find((a) => a.id === key) || accounts.find((a) => a.last4 && a.last4 === key);
    if (accounts.length > 0 && !acc) return res.status(404).json({ ok: false, error: 'Bank account not found.' });
    const docs = bankClientDocs(clientId);
    const textByDocId = await bankStatementTexts(docs, accounts);
    const rawMonths = bankMonthService.accountMonths({
      clientId,
      accountId: acc ? acc.id : '',
      accounts,
      clientDocs: docs,
      textByDocId,
      loadScope: loadBankMonthScope,
    });
    const normDdMm = (d: string) => String(d || '').replace(/[^0-9]/g, '').slice(0, 4);
    const docById = new Map(docs.map((d) => [d.id, d] as const));
    const docByFilename = new Map<string, DocumentRecord>();
    for (const d of docs) {
      if (d.original_filename) docByFilename.set(d.original_filename.toLowerCase(), d);
    }
    const processingMetaOf = (d?: DocumentRecord | null): { processing_status: 'processing' | 'read' | 'failed'; processing_error: string | null } => {
      if (!d) return { processing_status: 'read', processing_error: null };
      if (d.processing_status === 'processing' || d.processing_status === 'read' || d.processing_status === 'failed') {
        return { processing_status: d.processing_status, processing_error: d.processing_error || null };
      }
      if (d.status === 'PROCESSING') return { processing_status: 'processing', processing_error: null };
      if (d.status === 'NEEDS_ATTENTION' && /AI Fehler|unreadable|unleserlich|not a bank statement/i.test(String(d.staff_notes || ''))) {
        return { processing_status: 'failed', processing_error: String(d.staff_notes || 'unreadable scan').slice(0, 160) };
      }
      return { processing_status: 'read', processing_error: null };
    };
    const months = rawMonths.map((m) => {
      const wfMap = getWorkflowForMonth(clientId, m.month_key);
      const pwList = getPaperworkQuestionsForMonth(clientId, m.month_key);
      let openQueries = 0;
      const stmtDoc = m.statement_pdf ? docByFilename.get(String(m.statement_pdf).toLowerCase()) : undefined;
      const stmtProc = processingMetaOf(stmtDoc);
      const receipts = m.receipts.map((r: any) => {
        const rDoc = (r.document_id && docById.get(String(r.document_id))) ||
          docByFilename.get(String(r.filename || r.source_file || '').toLowerCase());
        const rProc = processingMetaOf(rDoc);
        return { ...r, document_id: rDoc?.id || r.document_id || null, ...rProc };
      });
      const entries = m.entries.map((e) => {
        const eDoc = e.receipt_filename ? docByFilename.get(String(e.receipt_filename).toLowerCase()) : undefined;
        const eProc = eDoc ? processingMetaOf(eDoc) : {};
        if (e.status !== 'matched' && e.status !== 'no_receipt_needed') {
          const pwMatch =
            pwList.find((pw) => pw.lineKey === e.id) ||
            pwList.find(
              (pw) =>
                normDdMm(pw.date) !== '' &&
                normDdMm(pw.date) === normDdMm(e.date) &&
                Math.abs(Math.abs(Number(pw.amount) || 0) - Math.abs(Number(e.amount) || 0)) <= 0.05
            );
          if (pwMatch) {
            if (pwMatch.status === 'answered') {
              return {
                ...e,
                ...eProc,
                status: 'answered' as const,
                line_key: pwMatch.lineKey,
                fintax_query: pwMatch.fintax_query,
                requested_at: pwMatch.requested_at,
                client_answer: pwMatch.client_answer,
                answered_at: pwMatch.answered_at,
                client_document_id: pwMatch.client_document_id || null,
              };
            }
            openQueries++;
            return {
              ...e,
              ...eProc,
              status: e.status === 'missing' ? ('requested' as const) : e.status,
              line_key: pwMatch.lineKey,
              fintax_query: pwMatch.fintax_query,
              requested_at: pwMatch.requested_at,
            };
          }
          const wf: any = wfMap[e.id];
          if (wf && (wf.what === 'request' || wf.what === 'ask_client' || wf.what === 'ask_all_open')) {
            if (wf.status === 'answered') {
              return {
                ...e,
                ...eProc,
                status: 'answered' as const,
                line_key: e.id,
                fintax_query: wf.query_text || null,
                requested_at: wf.when,
                client_answer: wf.client_answer || e.client_answer || null,
                answered_at: wf.answered_at || null,
                client_document_id: wf.client_document_id || null,
              };
            }
            openQueries++;
            return {
              ...e,
              ...eProc,
              status: e.status === 'missing' ? ('requested' as const) : e.status,
              line_key: e.id,
              fintax_query: wf.query_text || null,
              requested_at: wf.when,
            };
          }
        }
        return { ...e, ...eProc };
      });
      return {
        ...m,
        statement_document_id: stmtDoc?.id || null,
        statement_processing_status: stmtProc.processing_status,
        statement_processing_error: stmtProc.processing_error,
        receipts,
        entries,
        open_queries: openQueries,
      };
    });

    // Belege files still being read in the background are not in the Beleg index yet:
    // show them as a "Wird gelesen…" receipt in their month (receipts are listed on the first account).
    const isFirstAccount = !acc || accounts[0]?.id === acc.id;
    if (isFirstAccount) {
      const shown = new Set<string>();
      for (const m of months) for (const r of m.receipts as any[]) if (r.document_id) shown.add(String(r.document_id));
      const monthNamesEn = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
      const monthNamesDe = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
      for (const d of docs) {
        if (d.processing_status !== 'processing' || shown.has(d.id)) continue;
        if (d.category !== '01_FiBu' || d.paymentChannel === 'statement' || d.paymentChannel === 'kasse') continue;
        const ym = docYearMonth(d);
        if (!ym) continue;
        const key = `${ym.year}-${String(ym.month).padStart(2, '0')}`;
        let month: any = months.find((m: any) => m.month_key === key);
        if (!month) {
          month = {
            month_key: key,
            label_en: `${monthNamesEn[ym.month - 1]} ${ym.year}`,
            label_de: `${monthNamesDe[ym.month - 1]} ${ym.year}`,
            csv_generated: false,
            entries: [],
            receipts: [],
            open_queries: 0,
          };
          months.push(month);
        }
        month.receipts.push({
          id: `pending_${d.id}`,
          document_id: d.id,
          date: '',
          filename: d.original_filename,
          counterparty: '',
          amount: 0,
          status: 'matched',
          processing_status: 'processing',
          processing_error: null,
        });
      }
      months.sort((a: any, b: any) => String(a.month_key).localeCompare(String(b.month_key)));
    }
    return res.json({ ok: true, months });
  } catch (err: any) {
    console.error('[GET /api/bank/account-months] Error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to load account months' });
  }
});

// POST /api/bank/questions/:monthKey/:lineKey/answer - Client answers a Review-Gate paperwork question
app.post('/api/bank/questions/:monthKey/:lineKey/answer', async (req: AuthenticatedRequest, res) => {
  try {
    const clientId = bankClientIdOf(req, req.body?.client_id);
    if (!clientId) return res.status(400).json({ ok: false, error: 'client_id is required.' });
    if (!canAccessClient(req, clientId)) return res.status(403).json({ ok: false, error: 'Zugriff verweigert.' });
    const monthKey = decodeURIComponent(String(req.params.monthKey || '')).trim();
    const lineKey = decodeURIComponent(String(req.params.lineKey || '')).trim();
    const docId = req.body?.documentId ? String(req.body.documentId).trim() : '';
    if (docId) {
      const doc = dbService.getById(docId);
      if (!doc || String(doc.client_id || '').trim() !== clientId) {
        return res.status(403).json({ ok: false, error: 'Zugriff verweigert.' });
      }
    }
    const result = answerPaperworkQuestion(clientId, monthKey, lineKey, {
      text: req.body?.text,
      documentId: docId || undefined,
    });
    if (!result.ok) return res.status(400).json(result);
    return res.json(result);
  } catch (err: any) {
    console.error('[POST /api/bank/questions/:monthKey/:lineKey/answer] Error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to save paperwork answer' });
  }
});

// POST /api/bank/answer-item - Client answer instead of an upload ("Receipt will follow", "No receipt", comment)
app.post('/api/bank/answer-item', async (req: AuthenticatedRequest, res) => {
  try {
    const clientId = bankClientIdOf(req, req.body?.client_id);
    if (!clientId) return res.status(400).json({ ok: false, error: 'client_id is required.' });
    if (!canAccessClient(req, clientId)) return res.status(403).json({ ok: false, error: 'Zugriff verweigert.' });
    const monthKey = String(req.body?.month_key || '').trim();
    const entryId = String(req.body?.entry_id || '').trim();
    const answer = String(req.body?.answer || '').trim().slice(0, 500);
    const mk = monthKey.match(/^(\d{4})-(\d{2})$/);
    if (!mk || !entryId || !answer) {
      return res.status(400).json({ ok: false, error: 'month_key (YYYY-MM), entry_id and answer are required.' });
    }
    if (monthLockService.isLocked(clientId, Number(mk[1]), Number(mk[2]))) {
      return res.status(409).json({ ok: false, error: 'Month is closed – please contact FinTax.' });
    }
    bankMonthService.saveAnswer(clientId, monthKey, entryId, answer, req.body?.account_id ? String(req.body.account_id) : null);
    return res.json({ ok: true });
  } catch (err: any) {
    console.error('[POST /api/bank/answer-item] Error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to save answer' });
  }
});

// GET /api/bank/client-answers?client_id&month_key - office view of the client's answers (staff/admin)
app.get('/api/bank/client-answers', async (req: AuthenticatedRequest, res) => {
  const clientId = bankClientIdOf(req, req.query.client_id);
  const monthKey = String(req.query.month_key || '').trim();
  if (!clientId || !/^\d{4}-\d{2}$/.test(monthKey)) {
    return res.status(400).json({ ok: false, error: 'client_id and month_key (YYYY-MM) are required.' });
  }
  if (!canAccessClient(req, clientId)) return res.status(403).json({ ok: false, error: 'Zugriff verweigert.' });
  return res.json({
    ok: true,
    answers: bankMonthService.getAnswers(clientId, monthKey),
    submission: bankMonthService.getSubmission(clientId, monthKey),
  });
});

// POST /api/bank/submit-month - "Send to tax office": marks the month as submitted for Bank, stores the note
app.post('/api/bank/submit-month', async (req: AuthenticatedRequest, res) => {
  try {
    const clientId = bankClientIdOf(req, req.body?.client_id);
    if (!clientId) return res.status(400).json({ ok: false, error: 'client_id is required.' });
    if (!canAccessClient(req, clientId)) return res.status(403).json({ ok: false, error: 'Zugriff verweigert.' });
    const year = Number(req.body?.year);
    const month = Number(req.body?.month);
    if (!(year >= 2000 && year <= 2100) || !(month >= 1 && month <= 12)) {
      return res.status(400).json({ ok: false, error: 'year and month (1-12) are required.' });
    }
    const monthKey = `${year}-${String(month).padStart(2, '0')}`;
    bankMonthService.saveSubmission(clientId, monthKey, String(req.body?.note || '').trim().slice(0, 2000));
    return res.json({ ok: true, month_key: monthKey, submission: bankMonthService.getSubmission(clientId, monthKey) });
  } catch (err: any) {
    console.error('[POST /api/bank/submit-month] Error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to submit month' });
  }
});

// POST /api/bank/classify-upload - Statement or receipt? (temp file only, never stored in the vault)
app.post('/api/bank/classify-upload', upload.single('file'), async (req, res) => {
  const filePath = req.file?.path;
  try {
    const origName = String(req.file?.originalname || req.body?.filename || '');
    const mime = String(req.file?.mimetype || '');
    let text = '';
    if (filePath && fs.existsSync(filePath)) {
      if (/pdf/i.test(mime) || origName.toLowerCase().endsWith('.pdf')) {
        try {
          text = await pdfExtractor.extractText(filePath);
        } catch {
          text = '';
        }
      } else if (/csv|text\/plain/i.test(mime) || origName.toLowerCase().endsWith('.csv')) {
        try {
          text = fs.readFileSync(filePath, 'utf-8').slice(0, 20000);
        } catch {
          text = '';
        }
      }
    }
    const result = bankMonthService.classifyText(origName, mime, text);
    return res.json({ ok: true, filename: origName, ...result });
  } catch (err: any) {
    return res.status(500).json({ ok: false, error: err?.message || 'Classification failed' });
  } finally {
    if (filePath && fs.existsSync(filePath)) {
      try {
        fs.unlinkSync(filePath);
      } catch {
        // ignore cleanup error
      }
    }
  }
});

// --- CASH REGISTER (KASSE) ENTRIES ENDPOINTS ---
const syncedCashMonthsCache = new Set<string>();

/**
 * Marks a PDF cash-receipt scan (POST /api/cash-entries/scan-receipt) as "booked by the Kassenbuch" when cash entries
 * point to it (receipt_document_id). The export then skips its Beleg-index copy, so the receipts are not booked twice.
 * Also clears the mark again when all its cash entries were deleted. Never touches the file itself.
 */
async function markCashScanDocsBooked(clientId?: string): Promise<void> {
  try {
    const r = await pool.query(
      `SELECT DISTINCT receipt_document_id AS id FROM cash_entries WHERE receipt_document_id IS NOT NULL AND receipt_document_id <> ''${clientId ? ' AND client_id = $1' : ''}`,
      clientId ? [clientId] : []
    );
    const used = new Set<string>(r.rows.map((row: any) => String(row.id)));
    for (const d of dbService.getAll()) {
      if (clientId && d.client_id !== clientId) continue;
      if (d.staff_notes !== 'Kassenbeleg / Kassenbuch Scan' || !d.extracted_data) continue;
      const want = used.has(d.id);
      if (Boolean((d.extracted_data as any).cash_entries_saved) === want) continue;
      dbService.update(d.id, { extracted_data: { ...d.extracted_data, cash_entries_saved: want } as any });
    }
  } catch (err: any) {
    console.warn('[Cash scan] could not update booked marks:', err?.message || err);
  }
}

async function syncMonthlyKassebelegeDocument(clientId: string, month: number, year: number): Promise<DocumentRecord | null> {
  await markCashScanDocsBooked(clientId);
  try {
    if (!clientId || !(month >= 1 && month <= 12) || !(year >= 2000 && year <= 2100)) return null;
    const monthPadded = String(month).padStart(2, '0');
    const pdfFilename = `${monthPadded}${year}_Kassebelege.pdf`;
    const entries = await cashEntryService.listEntries(clientId, month, year);
    const allDocs = dbService.getAll();
    const existingDoc = allDocs.find(
      (d) =>
        d.client_id === clientId &&
        (d.original_filename.toLowerCase() === pdfFilename.toLowerCase() ||
          ((d.extracted_data as any)?.is_mobile_kassenbuch === true &&
            d.extracted_data?.invoice_number === `KASSE-${year}-${monthPadded}`))
    );

    if (entries.length === 0) {
      if (existingDoc) {
        dbService.delete(existingDoc.id);
        monthGateCache.clear();
      }
      return null;
    }

    const { openingBalance } = await cashEntryService.getOpeningBalance(clientId, month, year);
    const result = exportService.buildCashBookAgendaExport({
      clientId,
      month,
      year,
      openingBalance,
      entries,
    });

    let clientName = clientId;
    try {
      const uRes = await pool.query('SELECT name, client_number FROM users WHERE id = $1 LIMIT 1', [clientId]);
      if (uRes.rows[0]?.name) {
        clientName = clientFolderService.registerClientName(clientId, uRes.rows[0].name, uRes.rows[0].client_number);
      }
    } catch {
      // ignore
    }

    const pdfBuffer = cashEntryService.buildKassebelegePdfBuffer({
      clientName,
      month,
      year,
      summary: result.summary,
      rows: result.rows,
    });

    const tempPdfPath = path.join(tempDir, `tmp_${clientId}_${pdfFilename}`);
    fs.writeFileSync(tempPdfPath, pdfBuffer);
    const { storedPath, relativePath } = clientFolderService.storeDocumentFile(
      clientId,
      '01_FiBu',
      tempPdfPath,
      pdfFilename
    );
    try {
      if (fs.existsSync(tempPdfPath) && tempPdfPath !== storedPath) fs.unlinkSync(tempPdfPath);
    } catch {
      // ignore
    }

    const docId = existingDoc?.id || uuidv4();
    const lastDay = new Date(year, month, 0).getDate();
    const bookingsWithBeleg = (result.bookingItems || []).map((b, idx) => {
      const rowMeta = result.rows[idx];
      const needsReview = Boolean(rowMeta?.needsReview);
      const reviewType =
        rowMeta?.category === 'private_money_in'
          ? ('STAMMKAPITAL_UNCLEAR' as const)
          : ('MISSING_BELEG_INCOMING' as const);
      return {
        ...b,
        ...(needsReview
          ? {
              reviewHint: {
                type: reviewType,
                question:
                  rowMeta?.reviewNote ||
                  `Kassenbuch-Eintrag "${b.buchungstext}" (${rowMeta?.category || 'Kasse'}): Bitte SKR03-Konto prüfen und bestätigen.`,
              },
            }
          : {}),
        matchedBeleg: {
          id: `${docId}_row_${idx + 1}`,
          source_file: pdfFilename,
          pages: [1],
          partner: b.buchungstext || 'Kassenbeleg',
          invoiceNo: b.belegfeld1 || `K-${101 + idx}`,
          amount: b.amount,
          document_id: docId,
        },
      };
    });

    const hasOpenReviews = (result.summary.needsReviewCount || 0) > 0;
    const extractedData: ExtractedInvoiceData = {
      document_type: 'RECEIPT',
      supplier_name: `Sammelmappe ${pdfFilename}`,
      supplier_tax_id: '',
      invoice_number: `KASSE-${year}-${monthPadded}`,
      invoice_date: `${year}-${monthPadded}-${String(lastDay).padStart(2, '0')}`,
      currency: 'EUR',
      net_amount: Math.round((result.summary.totalIncome + result.summary.totalExpense) * 100) / 100,
      vat_rate_percent: 19,
      vat_amount: 0,
      total_amount: Math.round((result.summary.totalIncome + result.summary.totalExpense) * 100) / 100,
      skr03_account_code: '1000',
      payment_method: 'cash',
      opening_balance: result.summary.openingBalance,
      closing_balance: result.summary.closingBalance,
      confidence_score: 0.99,
      review_blocked: hasOpenReviews,
      review_open_issues: result.summary.needsReviewCount || 0,
      bookings: bookingsWithBeleg,
      ...( { is_mobile_kassenbuch: true } as any ),
    };

    const docPayload: DocumentRecord = {
      id: docId,
      client_id: clientId,
      category: '01_FiBu',
      sub_types: ['Kassebelege'],
      paymentChannel: 'kasse',
      uploadSlot: 'Kassebelege',
      original_filename: pdfFilename,
      stored_filename: pdfFilename,
      file_path: storedPath,
      relative_path: relativePath,
      file_checksum: validationService.calculateChecksum(storedPath),
      mime_type: 'application/pdf',
      size_bytes: pdfBuffer.length,
      uploaded_at: existingDoc?.uploaded_at || new Date().toISOString(),
      status: hasOpenReviews ? 'NEEDS_ATTENTION' : 'APPROVED',
      staff_notes: `Kassenbuch ${monthPadded}/${year} (${result.rows.length} Buchungen • Endbestand ${result.summary.closingBalance.toFixed(2)} €)`,
      extracted_data: extractedData,
    };

    if (existingDoc) {
      dbService.update(docId, docPayload);
    } else {
      dbService.create(docPayload);
    }
    monthGateCache.clear();
    syncedCashMonthsCache.add(`${clientId}|${year}|${month}`);
    return docPayload;
  } catch (err) {
    console.warn('[CashBook PDF Sync] Failed to sync monthly Kassebelege PDF:', err);
    return null;
  }
}

async function ensureAllCashBookMonthsSynced(clientId?: string): Promise<void> {
  await markCashScanDocsBooked(clientId);
  try {
    const distinct = await cashEntryService.listDistinctMonths(clientId);
    const allDocs = dbService.getAll();
    for (const item of distinct) {
      const monthPadded = String(item.month).padStart(2, '0');
      const pdfFilename = `${monthPadded}${item.year}_Kassebelege.pdf`;
      const cacheKey = `${item.client_id}|${item.year}|${item.month}`;
      const exists = allDocs.some(
        (d) =>
          d.client_id === item.client_id &&
          d.original_filename.toLowerCase() === pdfFilename.toLowerCase() &&
          Array.isArray(d.extracted_data?.bookings) &&
          d.extracted_data!.bookings!.length > 0
      );
      if (!exists && !syncedCashMonthsCache.has(cacheKey)) {
        await syncMonthlyKassebelegeDocument(item.client_id, item.month, item.year);
      }
    }
  } catch {
    // ignore
  }
}

function getMonthlyPdfExtraBookings(
  clientId: string,
  month: number,
  year: number
): { extraBookings: BookingItem[]; extraDocs: DocumentRecord[] } {
  const monthPadded = String(month).padStart(2, '0');
  const invTag = `MB-${year}-${monthPadded}`;
  const allDocs = dbService.getAll();
  const extraDocs = allDocs.filter(
    (d) =>
      d.client_id === clientId &&
      !d.is_duplicate &&
      d.extracted_data?.invoice_number === invTag &&
      Array.isArray(d.extracted_data?.bookings) &&
      d.extracted_data!.bookings!.length > 0
  );
  const extraBookings: BookingItem[] = [];
  for (const d of extraDocs) {
    for (const b of d.extracted_data?.bookings || []) {
      extraBookings.push(b);
    }
  }
  return { extraBookings, extraDocs };
}

// GET /api/cash-entries/export-agenda - Generate Agenda / DATEV EXTF CSV (or JSON preview) from cash_entries
app.get('/api/cash-entries/export-agenda', async (req: AuthenticatedRequest, res) => {
  try {
    const clientId = String(req.query.client_id || req.user?.id || '').trim();
    if (!clientId) {
      return res.status(400).json({ error: 'client_id is required.' });
    }
    if (!canAccessClient(req, clientId)) {
      return res.status(403).json({ error: 'Zugriff verweigert (Access denied).' });
    }
    const now = new Date();
    const month = req.query.month !== undefined ? Number(req.query.month) : now.getMonth() + 1;
    const year = req.query.year !== undefined ? Number(req.query.year) : now.getFullYear();
    const openingBalance = req.query.opening_balance !== undefined ? Number(req.query.opening_balance) : 500;
    const format = String(req.query.format || 'json').toLowerCase();

    const entries = await cashEntryService.listEntries(clientId, month, year);
    const { extraBookings, extraDocs } = getMonthlyPdfExtraBookings(clientId, month, year);
    const result = exportService.buildCashBookAgendaExport({
      clientId,
      month,
      year,
      openingBalance: Number.isFinite(openingBalance) ? openingBalance : 500,
      entries,
      extraBookings,
      extraDocs,
    });

    if (format === 'csv') {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${result.fileName}"`);
      return res.send(result.csvContent);
    }
    if (format === 'zip') {
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${result.zipFileName}"`);
      return res.send(result.zipBuffer);
    }

    return res.json({
      success: true,
      fileName: result.fileName,
      zipFileName: result.zipFileName,
      zipBase64: result.zipBuffer ? result.zipBuffer.toString('base64') : undefined,
      csvContent: result.csvContent,
      summary: result.summary,
      rows: result.rows,
    });
  } catch (err: any) {
    console.error('Export cash book Agenda CSV error:', err);
    return res.status(500).json({ error: err.message });
  }
});

// POST /api/cash-entries/submit-month - Finalize Cash Book month, generate Agenda EXTF CSV & sync to Drive
app.post('/api/cash-entries/submit-month', async (req: AuthenticatedRequest, res) => {
  try {
    const body = req.body || {};
    const clientId = String(body.client_id || req.user?.id || '').trim();
    if (!clientId) {
      return res.status(400).json({ error: 'client_id is required.' });
    }
    if (!canAccessClient(req, clientId)) {
      return res.status(403).json({ error: 'Zugriff verweigert (Access denied).' });
    }
    const now = new Date();
    const month = body.month !== undefined ? Number(body.month) : now.getMonth() + 1;
    const year = body.year !== undefined ? Number(body.year) : now.getFullYear();
    const openingBalance = body.opening_balance !== undefined ? Number(body.opening_balance) : 500;

    const entries = await cashEntryService.listEntries(clientId, month, year);
    const { extraBookings, extraDocs } = getMonthlyPdfExtraBookings(clientId, month, year);
    if (entries.length === 0 && extraBookings.length === 0) {
      return res.status(400).json({ error: 'No cash or PDF entries found for this month.' });
    }

    const result = exportService.buildCashBookAgendaExport({
      clientId,
      month,
      year,
      openingBalance: Number.isFinite(openingBalance) ? openingBalance : 500,
      entries,
      extraBookings,
      extraDocs,
    });

    try {
      fs.writeFileSync(path.join(exportDir, result.fileName), result.csvContent, 'utf-8');
      if (result.zipBuffer && result.zipFileName) {
        fs.writeFileSync(path.join(exportDir, result.zipFileName), result.zipBuffer);
      }
    } catch {
      // ignore local disk export write warning
    }

    try {
      const userRes = await pool.query('SELECT name FROM users WHERE id = $1 LIMIT 1', [clientId]);
      const clientName = userRes.rows[0]?.name;
      googleDriveService.syncCsv(result.csvContent, result.fileName, clientName);
    } catch (gErr) {
      console.warn('[Cash Book Submit] Google Drive CSV sync warning:', gErr);
    }

    if (entries.length > 0) {
      await cashEntryService.markMonthExported(clientId, month, year);
    }
    const kasseDoc = await syncMonthlyKassebelegeDocument(clientId, month, year);

    return res.json({
      success: true,
      message: 'Month finalized and Agenda EXTF CSV generated.',
      fileName: result.fileName,
      zipFileName: result.zipFileName,
      zipBase64: result.zipBuffer ? result.zipBuffer.toString('base64') : undefined,
      documentId: kasseDoc?.id || extraDocs[0]?.id,
      pdfFileName: kasseDoc?.original_filename || extraDocs[0]?.original_filename,
      csvContent: result.csvContent,
      summary: result.summary,
      rows: result.rows,
    });
  } catch (err: any) {
    console.error('Submit cash book month error:', err);
    return res.status(500).json({ error: err.message });
  }
});

// PUT /api/cash-entries/:id - Approve or override SKR03 account / BU code on a cash entry
app.put('/api/cash-entries/:id', async (req: AuthenticatedRequest, res) => {
  try {
    const entryId = String(req.params.id || '').trim();
    const body = req.body || {};
    const skr03Account = String(body.skr03_account || '').trim();
    if (!skr03Account) {
      return res.status(400).json({ error: 'skr03_account is required.' });
    }
    const clientId = req.user?.role === 'CLIENT' ? req.user.id : (body.client_id as string | undefined);
    const updated = await cashEntryService.updateEntryAccount(
      entryId,
      {
        skr03_account: skr03Account,
        bu_code: body.bu_code,
        review_note: body.review_note,
      },
      clientId
    );
    if (!updated) {
      return res.status(404).json({ error: 'Cash entry not found.' });
    }
    await syncMonthlyKassebelegeDocument(updated.client_id, updated.month, updated.year);
    return res.json({ success: true, entry: updated });
  } catch (err: any) {
    console.error('Update cash entry SKR03 error:', err);
    return res.status(500).json({ error: err.message });
  }
});

// GET /api/cash-categories - Return fixed SKR03 cash category definitions from backend/config/cash_categories.json
app.get('/api/cash-categories', (_req, res) => {
  try {
    const categories = cashEntryService.getCashCategories();
    return res.json(categories);
  } catch (err: any) {
    console.error('Get cash categories error:', err);
    return res.status(500).json({ error: err.message });
  }
});

// GET /api/cash-entries - List cash income/expense entries for a client & period
app.get('/api/cash-entries', async (req: AuthenticatedRequest, res) => {
  try {
    const clientId = String(req.query.client_id || req.user?.id || '').trim();
    if (!clientId) {
      return res.status(400).json({ error: 'client_id is required.' });
    }
    if (!canAccessClient(req, clientId)) {
      return res.status(403).json({ error: 'Zugriff verweigert (Access denied).' });
    }
    const month = req.query.month !== undefined ? Number(req.query.month) : undefined;
    const year = req.query.year !== undefined ? Number(req.query.year) : undefined;
    const entries = await cashEntryService.listEntries(clientId, month, year);
    return res.json(entries);
  } catch (err: any) {
    console.error('List cash entries error:', err);
    return res.status(500).json({ error: err.message });
  }
});

// POST /api/cash-entries - Create a cash income/expense entry in PostgreSQL
app.post('/api/cash-entries', async (req: AuthenticatedRequest, res) => {
  try {
    const body = req.body || {};
    const clientId = String(body.client_id || req.user?.id || '').trim();
    const title = String(body.title || '').trim();
    const amount = Number(body.amount);

    if (!clientId) {
      return res.status(400).json({ error: 'client_id is required.' });
    }
    if (!canAccessClient(req, clientId)) {
      return res.status(403).json({ error: 'Zugriff verweigert (Access denied).' });
    }
    if (!title || !Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({ error: 'Valid title and positive amount are required.' });
    }
    const dateError = checkCashEntryDate(
      body.entry_date,
      body.month !== undefined ? Number(body.month) : undefined,
      body.year !== undefined ? Number(body.year) : undefined
    );
    if (dateError) {
      return res.status(400).json({ error: dateError });
    }

    const entry = await cashEntryService.createEntry({
      client_id: clientId,
      title,
      category: body.category,
      description: body.description,
      amount,
      entry_date: body.entry_date,
      month: body.month !== undefined ? Number(body.month) : undefined,
      year: body.year !== undefined ? Number(body.year) : undefined,
      receipt_document_id: body.receipt_document_id,
      receipt_filename: body.receipt_filename,
    });

    await syncMonthlyKassebelegeDocument(clientId, entry.month, entry.year);

    return res.status(201).json({
      success: true,
      message: entry.needs_review
        ? 'Cash entry saved with review question — requires confirmation before auto-booking.'
        : 'Cash entry saved successfully.',
      entry,
      review_question: entry.review_question || null,
    });
  } catch (err: any) {
    if (err?.statusCode === 400 || err?.name === 'CashCategoryError') {
      return res.status(400).json({ error: err.message });
    }
    console.error('Create cash entry error:', err);
    return res.status(500).json({ error: err.message });
  }
});

// DELETE /api/cash-entries/:id - Delete a cash entry from PostgreSQL
app.delete('/api/cash-entries/:id', async (req: AuthenticatedRequest, res) => {
  try {
    const entryId = String(req.params.id || '').trim();
    const clientId = req.user?.role === 'CLIENT' ? req.user.id : (req.query.client_id as string | undefined);
    const scope = await cashEntryService.getEntryScope(entryId);
    const deleted = await cashEntryService.deleteEntry(entryId, clientId);
    if (!deleted) {
      return res.status(404).json({ error: 'Cash entry not found.' });
    }
    syncedCashMonthsCache.clear();
    // Rebuild (or remove, when the month is now empty) that month's Kassenbuch document so no deleted entry stays in it
    if (scope) await syncMonthlyKassebelegeDocument(scope.client_id, scope.month, scope.year);
    await ensureAllCashBookMonthsSynced(clientId);
    return res.json({ success: true });
  } catch (err: any) {
    console.error('Delete cash entry error:', err);
    return res.status(500).json({ error: err.message });
  }
});

// GET /api/cash-entries/summary - Monthly cash balance (with carry-forward opening balance & negative guard)
app.get('/api/cash-entries/summary', async (req: AuthenticatedRequest, res) => {
  try {
    const clientId = String(req.query.client_id || req.user?.id || '').trim();
    const now = new Date();
    const month = req.query.month ? Number(req.query.month) : now.getMonth() + 1;
    const year = req.query.year ? Number(req.query.year) : now.getFullYear();
    if (!clientId) {
      return res.status(400).json({ error: 'client_id is required.' });
    }
    if (!canAccessClient(req, clientId)) {
      return res.status(403).json({ error: 'Zugriff verweigert (Access denied).' });
    }
    const summary = await cashEntryService.getMonthSummary(clientId, month, year);
    return res.json({ success: true, ...summary });
  } catch (err: any) {
    console.error('Cash summary error:', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// PUT /api/cash-entries/opening-balance - Override opening balance for a specific month
app.put('/api/cash-entries/opening-balance', async (req: AuthenticatedRequest, res) => {
  try {
    const body = req.body || {};
    const clientId = String(body.client_id || req.user?.id || '').trim();
    const month = Number(body.month);
    const year = Number(body.year);
    const openingBalance = Number(body.opening_balance);
    if (!clientId || Number.isNaN(month) || Number.isNaN(year) || Number.isNaN(openingBalance)) {
      return res.status(400).json({ success: false, error: 'client_id, month, year, and opening_balance are required.' });
    }
    if (!canAccessClient(req, clientId)) {
      return res.status(403).json({ error: 'Zugriff verweigert (Access denied).' });
    }
    await cashEntryService.setOpeningBalance(clientId, month, year, openingBalance);
    await syncMonthlyKassebelegeDocument(clientId, month, year);
    const summary = await cashEntryService.getMonthSummary(clientId, month, year);
    return res.json({ success: true, ...summary });
  } catch (err: any) {
    console.error('Set opening balance error:', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// Push notifications: the mobile app registers its FCM device token after login
app.post('/api/push/register', (req: AuthenticatedRequest, res) => {
  const clientId = String(req.user?.id || '').trim();
  if (!clientId) return res.status(401).json({ success: false, error: 'Not logged in.' });
  if (req.user?.role !== 'CLIENT') return res.json({ success: true, push_enabled: false });
  const token = String(req.body?.token || '').trim();
  if (token.length < 20) return res.status(400).json({ success: false, error: 'token is required.' });
  pushService.register(clientId, token, String(req.body?.platform || 'android'), String(req.body?.lang || 'de'));
  return res.json({ success: true, push_enabled: pushService.isEnabled() });
});
app.post('/api/push/unregister', (req: AuthenticatedRequest, res) => {
  pushService.unregister(String(req.body?.token || ''));
  return res.json({ success: true });
});

// POST /api/assistant/chat - client portal AI assistant (local Ollama, data stays on the server)
// body: { client_id, messages: [{ role: 'user' | 'assistant', content }], lang }
const assistantBusy = new Set<string>();
app.post('/api/assistant/chat', async (req: AuthenticatedRequest, res) => {
  const clientId = String(req.body?.client_id || req.user?.id || '').trim();
  if (!clientId) return res.status(400).json({ success: false, error: 'client_id is required.' });
  if (!canAccessClient(req, clientId)) return res.status(403).json({ success: false, error: 'Zugriff verweigert (Access denied).' });
  const raw: any[] = Array.isArray(req.body?.messages) ? req.body.messages : [];
  const msgs = raw
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && String(m.content || '').trim())
    .slice(-12)
    .map((m) => ({ role: m.role as 'user' | 'assistant', content: String(m.content).slice(0, 2000) }));
  if (msgs.length === 0 || msgs[msgs.length - 1].role !== 'user') {
    return res.status(400).json({ success: false, error: 'A user message is required.' });
  }
  if (!ollamaClient.isEnabled() || !(await ollamaClient.isAvailable())) {
    return res.status(503).json({ success: false, error: 'AI assistant is not available right now (Ollama not reachable).' });
  }
  if (assistantBusy.has(clientId)) {
    return res.status(429).json({ success: false, error: 'Please wait for the previous answer.' });
  }
  assistantBusy.add(clientId);
  try {
    const lang = String(req.body?.lang || '').toLowerCase();
    const langName = lang === 'de' ? 'German' : lang === 'fa' ? 'Persian (Farsi)' : lang === 'ar' ? 'Arabic' : 'the language the user writes in';
    const clientName = String((req.user as any)?.name || '').trim();
    const system =
      'You are the FinTax assistant in the client portal of FinTax Consulting, a German tax and bookkeeping office. ' +
      `You talk with a client${clientName ? ` named ${clientName}` : ''}. Answer in ${langName}, short and friendly (a few sentences or a short list). ` +
      'You help with: how the portal works (upload bank statements and receipts per month, cash book, payroll timesheets, correspondence, master records, contracts, FinTax invoices, booking appointments), ' +
      'and general questions about German bookkeeping, receipts (Belege), VAT (USt), deadlines and documents. ' +
      'Rules: never invent figures, amounts, deadlines or facts about this client - you cannot see their data; say so and point to the right page in the portal. ' +
      'Give general information, not binding tax or legal advice; for decisions about their case, suggest booking an appointment with FinTax. ' +
      'Never ask for passwords, IBANs or other secrets.';
    const transcript =
      msgs.map((m) => `${m.role === 'user' ? 'Client' : 'Assistant'}: ${m.content}`).join('\n\n') + '\n\nAssistant:';
    const answer = String(await ollamaClient.generate({ system, prompt: transcript, temperature: 0.3 }))
      .replace(/^\s*Assistant:\s*/i, '')
      .trim();
    if (!answer) return res.status(502).json({ success: false, error: 'No answer from the AI.' });
    return res.json({ success: true, answer });
  } catch (err: any) {
    console.error('[Assistant] chat error:', err?.message || err);
    return res.status(500).json({ success: false, error: 'The AI could not answer. Please try again.' });
  } finally {
    assistantBusy.delete(clientId);
  }
});

// POST /api/assistant/chat-file - the client attaches an image or PDF; Ollama reads it and answers.
// The file is only read for the answer (temp upload, removed afterwards) – it is NOT filed as a document.
// Runs as a job (vision on CPU can take minutes): poll GET /api/assistant/job/:id
type AssistantJob = { clientId: string; status: 'running' | 'done' | 'error'; startedAt: number; finishedAt?: number; answer?: string; error?: string };
const assistantJobs = new Map<string, AssistantJob>();
setInterval(() => {
  const cutoff = Date.now() - 60 * 60 * 1000;
  for (const [id, j] of assistantJobs) if ((j.finishedAt || j.startedAt + 3 * 60 * 60 * 1000) < cutoff) assistantJobs.delete(id);
}, 10 * 60 * 1000).unref();

app.get('/api/assistant/job/:id', (req: AuthenticatedRequest, res) => {
  const job = assistantJobs.get(String(req.params.id || ''));
  if (!job) return res.status(404).json({ success: false, error: 'Job not found.' });
  if (!canAccessClient(req, job.clientId)) return res.status(403).json({ success: false, error: 'Zugriff verweigert (Access denied).' });
  if (job.status === 'done') return res.json({ status: 'done', success: true, answer: job.answer });
  if (job.status === 'error') return res.json({ status: 'error', success: false, error: job.error });
  return res.json({ status: 'running', seconds: Math.round((Date.now() - job.startedAt) / 1000) });
});

app.post('/api/assistant/chat-file', upload.single('file'), async (req: AuthenticatedRequest, res) => {
  const tempPath = req.file?.path;
  const cleanup = () => {
    if (tempPath) fs.promises.unlink(tempPath).catch(() => undefined);
  };
  try {
    if (!req.file || !tempPath) return res.status(400).json({ success: false, error: 'No file uploaded.' });
    const clientId = String(req.body?.client_id || req.user?.id || '').trim();
    if (!clientId) {
      cleanup();
      return res.status(400).json({ success: false, error: 'client_id is required.' });
    }
    if (!canAccessClient(req, clientId)) {
      cleanup();
      return res.status(403).json({ error: 'Zugriff verweigert (Access denied).' });
    }
    const name = String(req.file.originalname || 'file');
    const isPdf = /\.pdf$/i.test(name) || req.file.mimetype === 'application/pdf';
    const isImage = /^image\//i.test(req.file.mimetype || '') || /\.(jpe?g|png|webp|gif|bmp)$/i.test(name);
    if (!isPdf && !isImage) {
      cleanup();
      return res.status(400).json({ success: false, error: 'Only images (JPG, PNG, WEBP) and PDF files can be read.' });
    }
    if (!ollamaClient.isEnabled() || !(await ollamaClient.isAvailable())) {
      cleanup();
      return res.status(503).json({ success: false, error: 'AI assistant is not available right now (Ollama not reachable).' });
    }
    const lang = String(req.body?.lang || '').toLowerCase();
    const langName = lang === 'de' ? 'German' : lang === 'fa' ? 'Persian (Farsi)' : lang === 'ar' ? 'Arabic' : 'English';
    const question = String(req.body?.question || '').trim().slice(0, 1500);
    let history: Array<{ role: string; content: string }> = [];
    try {
      const h = JSON.parse(String(req.body?.messages || '[]'));
      if (Array.isArray(h)) {
        history = h
          .filter((m: any) => m && (m.role === 'user' || m.role === 'assistant'))
          .slice(-6)
          .map((m: any) => ({ role: String(m.role), content: String(m.content || '').slice(0, 1200) }));
      }
    } catch {
      history = [];
    }

    const jobId = uuidv4();
    const job: AssistantJob = { clientId, status: 'running', startedAt: Date.now() };
    assistantJobs.set(jobId, job);

    const run = async (): Promise<string> => {
      const system =
        'You are the FinTax assistant in the client portal of FinTax Consulting, a German tax and bookkeeping office. ' +
        `Answer in ${langName}, clear and short. The client attached a document "${name}". ` +
        'Read it carefully and tell the client what it is (type of document, who issued it, date, amounts, VAT, due dates, what they have to do), ' +
        'and answer their question about it. Only state what is really written in the document; if something is unreadable, say so. ' +
        'Give general information, not binding tax or legal advice. Never repeat full IBANs, card numbers or passwords - shorten them (e.g. DE12 ...1234).';
      const convo = history.length
        ? `Earlier conversation:\n${history.map((m) => `${m.role === 'user' ? 'Client' : 'Assistant'}: ${m.content}`).join('\n')}\n\n`
        : '';
      const ask = question || (lang === 'de' ? 'Was ist das für ein Dokument und was steht drin?' : 'What is this document and what does it say?');

      if (isImage) {
        const b64 = fs.readFileSync(tempPath).toString('base64');
        return ollamaClient.generate({ system, images: [b64], prompt: `${convo}Client question: ${ask}\n\nAssistant:`, temperature: 0.2 });
      }
      // PDF: digital text first; scanned PDF -> OCR text plus the first page images for the vision model
      let text = '';
      try {
        text = String(await pdfExtractor.extractText(tempPath)).trim();
      } catch {
        text = '';
      }
      if (text.length >= 60) {
        return ollamaClient.generate({
          system,
          prompt: `${convo}Document text (${name}):\n<<<\n${text.slice(0, 14000)}\n>>>\n\nClient question: ${ask}\n\nAssistant:`,
          temperature: 0.2,
        });
      }
      let ocrText = '';
      try {
        const pages = await ocrService.extractPages(tempPath, 'application/pdf');
        ocrText = pages.map((p) => `[Page ${p.page}]\n${p.text}`).join('\n\n').trim();
      } catch {
        ocrText = '';
      }
      const imgs = pdfExtractor.extractEmbeddedImages(tempPath, 2);
      return ollamaClient.generate({
        system,
        images: imgs.length ? imgs : undefined,
        prompt:
          `${convo}${imgs.length ? 'The first page(s) are attached as images. ' : ''}` +
          (ocrText ? `OCR text of the scanned PDF (may contain reading errors):\n<<<\n${ocrText.slice(0, 12000)}\n>>>\n\n` : '') +
          `Client question: ${ask}\n\nAssistant:`,
        temperature: 0.2,
      });
    };

    run()
      .then((answer) => {
        const a = String(answer || '').replace(/^\s*Assistant:\s*/i, '').trim();
        Object.assign(job, a ? { status: 'done', answer: a, finishedAt: Date.now() } : { status: 'error', error: 'No answer from the AI.', finishedAt: Date.now() });
      })
      .catch((err: any) => {
        console.error('[Assistant] file read error:', err?.message || err);
        Object.assign(job, { status: 'error', error: 'The AI could not read the file. Please try again.', finishedAt: Date.now() });
      })
      .finally(cleanup);
    return res.status(202).json({ success: true, job_id: jobId });
  } catch (err: any) {
    cleanup();
    console.error('[Assistant] chat-file error:', err?.message || err);
    return res.status(500).json({ success: false, error: 'The AI could not read the file.' });
  }
});

// Cash receipt scan jobs (in memory; a job is kept 1 hour after it finished)
type CashScanJob = {
  clientId: string;
  status: 'running' | 'done' | 'error';
  stage: string;
  done: number;
  total: number;
  startedAt: number;
  finishedAt?: number;
  result?: any;
  error?: string;
};
const cashScanJobs = new Map<string, CashScanJob>();
setInterval(() => {
  const cutoff = Date.now() - 60 * 60 * 1000;
  for (const [id, j] of cashScanJobs) if ((j.finishedAt || j.startedAt + 6 * 60 * 60 * 1000) < cutoff) cashScanJobs.delete(id);
}, 10 * 60 * 1000).unref();

// GET /api/cash-entries/scan-job/:id - progress / result of an async receipt scan
app.get('/api/cash-entries/scan-job/:id', (req: AuthenticatedRequest, res) => {
  const job = cashScanJobs.get(String(req.params.id || ''));
  if (!job) return res.status(404).json({ success: false, error: 'Scan job not found.' });
  if (!canAccessClient(req, job.clientId)) return res.status(403).json({ success: false, error: 'Zugriff verweigert (Access denied).' });
  if (job.status === 'done') return res.json({ status: 'done', ...job.result });
  if (job.status === 'error') return res.json({ status: 'error', success: false, error: job.error });
  return res.json({ status: 'running', stage: job.stage, done: job.done, total: job.total, seconds: Math.round((Date.now() - job.startedAt) / 1000) });
});

// POST /api/cash-entries/scan-receipt - OCR scan cash receipt or cash book page & store in 01_FiBu
app.post('/api/cash-entries/scan-receipt', upload.single('file'), async (req: AuthenticatedRequest, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, error: 'No file uploaded.' });
    }
    const clientId = String(req.body?.client_id || req.user?.id || '').trim();
    if (!clientId) {
      return res.status(400).json({ success: false, error: 'client_id is required.' });
    }
    if (!canAccessClient(req, clientId)) {
      return res.status(403).json({ error: 'Zugriff verweigert (Access denied).' });
    }

    const { originalname, filename, path: tempFilePath, size } = req.file;
    const mimetype =
      !req.file.mimetype || req.file.mimetype === 'application/octet-stream'
        ? /\.pdf$/i.test(originalname)
          ? 'application/pdf'
          : /\.(jpe?g)$/i.test(originalname)
          ? 'image/jpeg'
          : /\.png$/i.test(originalname)
          ? 'image/png'
          : /\.csv$/i.test(originalname)
          ? 'text/csv'
          : req.file.mimetype
        : req.file.mimetype;
    const isPdfUpload = mimetype === 'application/pdf' || /\.pdf$/i.test(originalname);
    const nowDt = new Date();
    const mmPad = String(req.body?.month ? Number(req.body.month) : nowDt.getMonth() + 1).padStart(2, '0');
    const yyNum = Number(req.body?.year) || nowDt.getFullYear();
    const effectiveOriginalName =
      isPdfUpload && !/kasse[n]?beleg/i.test(originalname)
        ? `${mmPad}${yyNum}_Kassebelege_${originalname}`
        : originalname;

    const { storedPath, relativePath } = clientFolderService.storeDocumentFile(
      clientId,
      '01_FiBu',
      tempFilePath,
      effectiveOriginalName
    );
    const work = async (onProgress: (p: CashReadProgress) => void) => {
    // A PDF with one receipt per page (e.g. "Kassebelege 02/2026", 38 pages): OCR reads every page, Ollama
    // re-reads the pages OCR missed or read unsure and checks the sums (cashReceiptReader). Preview only.
    let pdfRead: CashReadResult | null = null;
    if (isPdfUpload) {
      try {
        pdfRead = await readCashReceiptPdf(
          storedPath,
          { clientId, year: yyNum, month: Number(mmPad), filename: effectiveOriginalName, checksum: validationService.calculateChecksum(storedPath) },
          onProgress
        );
        console.log(`[Cash scan] ${effectiveOriginalName}: ${pdfRead.rows.length} receipt(s) from ${pdfRead.pages} page(s), ${pdfRead.ai_pages} read by AI`);
      } catch (readErr: any) {
        console.warn('[Cash scan] per-page receipt reading warning:', readErr?.message || readErr);
      }
    }

    const scanResult: { rows: any[]; rawText: string } =
      pdfRead && pdfRead.rows.length > 0
        ? { rows: pdfRead.rows, rawText: '' }
        : await cashEntryService.scanCashPageOrReceipt(storedPath, mimetype || 'image/jpeg');

    // Nothing read by OCR (photo of a receipt, unusual layout): second pass with the receipt reader
    // (AI when enabled, otherwise its own text rules) -> one expense row the client checks before saving.
    let readBy: 'ocr' | 'ai' | 'none' = scanResult.rows.length > 0 ? 'ocr' : 'none';
    if (scanResult.rows.length === 0) {
      try {
        const ex = await aiService.processInvoice(storedPath, mimetype || 'image/jpeg', clientId);
        const amt = Math.round((Number(ex?.total_amount) || 0) * 100) / 100;
        if (amt > 0 && amt <= 100000) {
          const d = /^\d{4}-\d{2}-\d{2}/.test(String(ex?.invoice_date || '')) ? String(ex.invoice_date).slice(0, 10) : new Date().toISOString().slice(0, 10);
          const vat = Number(ex?.vat_rate_percent);
          scanResult.rows.push({
            date: d,
            is_income: false,
            amount: amt,
            category: 'other_expense_unknown',
            description: String(ex?.supplier_name || '').trim().slice(0, 120) || 'Kassenbeleg',
            vat_rate: vat === 7 ? '7 %' : vat === 19 ? '19 %' : '',
          });
          readBy = 'ai';
        }
      } catch (aiErr: any) {
        console.warn('[Cash scan] receipt reader fallback warning:', aiErr?.message || aiErr);
      }
    }

    const docId = uuidv4();
    const scannedTotal = scanResult.rows.reduce((s, r) => s + (Number(r.amount) || 0), 0);
    const firstRow = scanResult.rows[0];
    dbService.create({
      id: docId,
      client_id: clientId,
      category: '01_FiBu',
      sub_types: ['Kassebelege'],
      paymentChannel: 'kasse',
      uploadSlot: 'Kassebelege',
      original_filename: effectiveOriginalName,
      stored_filename: filename,
      file_path: storedPath,
      relative_path: relativePath,
      file_checksum: validationService.calculateChecksum(storedPath),
      mime_type: mimetype,
      size_bytes: size,
      uploaded_at: new Date().toISOString(),
      status: 'APPROVED',
      staff_notes: 'Kassenbeleg / Kassenbuch Scan',
      extracted_data: {
        document_type: 'RECEIPT',
        supplier_name: firstRow?.description || `Kassenbeleg ${effectiveOriginalName}`,
        supplier_tax_id: '',
        invoice_number: `KB-${Date.now().toString().slice(-6)}`,
        invoice_date: firstRow?.date || new Date().toISOString().split('T')[0],
        currency: 'EUR',
        net_amount: scannedTotal,
        vat_rate_percent: 19,
        vat_amount: 0,
        total_amount: scannedTotal,
        skr03_account_code: '1000',
        payment_method: 'cash',
        confidence_score: 0.95,
        bookings: [],
        ...(!isPdfUpload ? ({ is_cash_entry_receipt: true } as any) : {}),
      },
    });

    return {
      success: true,
      documentId: docId,
      filename: effectiveOriginalName,
      rows: scanResult.rows,
      read_by: pdfRead && pdfRead.ai_pages > 0 ? 'ai' : readBy,
      pages: pdfRead?.pages,
      ai_pages: pdfRead?.ai_pages ?? 0,
      ai_available: pdfRead ? pdfRead.ai_available : undefined,
      total_expense: pdfRead?.total_expense,
      total_income: pdfRead?.total_income,
      rawText: scanResult.rawText,
    };
    };

    // Long PDFs (OCR + AI per page take minutes): run as a job the page polls, so no proxy timeout cuts it off
    if (String(req.body?.async || '') === '1') {
      const jobId = uuidv4();
      const job: CashScanJob = { clientId, status: 'running', stage: 'ocr', done: 0, total: 0, startedAt: Date.now() };
      cashScanJobs.set(jobId, job);
      work((p) => Object.assign(job, { stage: p.stage, done: p.done, total: p.total }))
        .then((body) => Object.assign(job, { status: 'done', result: body, finishedAt: Date.now() }))
        .catch((jobErr: any) => {
          console.error('Cash receipt scan job error:', jobErr);
          Object.assign(job, { status: 'error', error: jobErr?.message || String(jobErr), finishedAt: Date.now() });
        });
      return res.status(202).json({ success: true, job_id: jobId });
    }
    return res.status(201).json(await work(() => undefined));
  } catch (err: any) {
    console.error('Cash receipt scan error:', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/cash-entries/import-month-pdf - Full-month PDF -> Tesseract OCR + Ollama Qwen -> Cash Entries + Agenda Ready CSV
app.post('/api/cash-entries/import-month-pdf', upload.single('file'), async (req: AuthenticatedRequest, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, error: 'No PDF file uploaded.' });
    }
    const clientId = String(req.body?.client_id || req.user?.id || '').trim();
    if (!clientId) {
      return res.status(400).json({ success: false, error: 'client_id is required.' });
    }
    if (!canAccessClient(req, clientId)) {
      return res.status(403).json({ success: false, error: 'Zugriff verweigert (Access denied).' });
    }

    const { originalname, filename, path: tempFilePath, size } = req.file;
    const mimetype =
      !req.file.mimetype || req.file.mimetype === 'application/octet-stream'
        ? /\.pdf$/i.test(originalname)
          ? 'application/pdf'
          : /\.(jpe?g)$/i.test(originalname)
          ? 'image/jpeg'
          : /\.png$/i.test(originalname)
          ? 'image/png'
          : req.file.mimetype
        : req.file.mimetype;

    const nowDt = new Date();
    const reqMonth = req.body?.month ? Number(req.body.month) : nowDt.getMonth() + 1;
    const reqYear = req.body?.year ? Number(req.body.year) : nowDt.getFullYear();
    const reqOpening = req.body?.opening_balance !== undefined ? Number(req.body.opening_balance) : undefined;

    const checksum = validationService.calculateChecksum(tempFilePath);
    const safeStoreName = /kasse[n]?beleg|bankbeleg|beleg/i.test(originalname)
      ? originalname
      : `Monatsbelege_${originalname}`;

    const { storedPath, relativePath } = clientFolderService.storeDocumentFile(
      clientId,
      '01_FiBu',
      tempFilePath,
      safeStoreName
    );

    const allowedCats = getCashCategories();
    const allowedCatKeys = new Set(allowedCats.map((c) => c.key));

    const mapAccountOrTextToCashCategory = (
      accountOrCat: string | undefined,
      text: string,
      isIncome: boolean
    ): string => {
      const cleanKey = String(accountOrCat || '').trim().toLowerCase();
      if (allowedCatKeys.has(cleanKey)) {
        const cfg = allowedCats.find((c) => c.key === cleanKey);
        if (cfg && cfg.is_income === isIncome) return cleanKey;
      }
      const l = `${accountOrCat || ''} ${text || ''}`.toLowerCase();
      if (isIncome) {
        if (/1360|abhebung|bankabhebung|geldtransit/.test(l)) return 'cash_from_bank';
        if (/1890|0730|privateinlage|einlage/.test(l)) return 'private_money_in';
        if (/sonstig|unklar|other/.test(l)) return 'other_income_unknown';
        return 'daily_takings';
      }
      if (/4530|4540|aral|shell|esso|total|jet|avia|orlen|omv|tankstelle|super\s*95|diesel|benzin|kraftstoff|kfz/.test(l)) {
        return 'fuel_car';
      }
      if (/4650|bewirt|restaurant|caf[eé]|bistro|gastst/.test(l)) return 'meal_business';
      if (/4676|hotel|übernacht|uebernacht|motel|pension/.test(l)) return 'hotel_overnight';
      if (/4673|bahn|\bdb\b|taxi|freenow|uber|flug|reise|fahrt|ticket/.test(l)) return 'travel';
      if (/4910|post|dhl|porto|briefmarke|dpd|hermes|ups/.test(l)) return 'postage';
      if (/1360|einzahlung|bankeinzahlung|geldtransit/.test(l)) return 'cash_to_bank';
      if (/1800|bußgeld|bussgeld|strafe|strafzettel|verwarnung/.test(l)) return 'fines_penalties';
      // Unknown expense -> review category (never silently booked as fuel 4530)
      return 'other_expense_unknown';
    };

    type ParsedCashCandidate = {
      date: string; // YYYY-MM-DD
      month: number;
      year: number;
      isIncome: boolean;
      amount: number;
      category: string;
      title: string;
    };

    const cashCandidates: ParsedCashCandidate[] = [];
    const extraBankBookings: BookingItem[] = [];
    let detectedOpeningBalance: number | undefined;
    let usedQwen = false;

    // 1. First try Kassenbuch Ledger / Table extractor (Tesseract OCR + Deterministic Table + Ollama Qwen)
    let kbExtracted: ExtractedInvoiceData | null = null;
    try {
      kbExtracted = await kassenbuchService.extractFromDocument(storedPath, mimetype, originalname, {
        checksum,
        month: reqMonth,
        year: reqYear,
      });
    } catch (kbErr: any) {
      console.warn('[ImportMonthPdf] Kassenbuch table check warning:', kbErr?.message || kbErr);
    }

    if (kbExtracted && Array.isArray(kbExtracted.bookings) && kbExtracted.bookings.length > 0) {
      usedQwen = ollamaClient.isEnabled();
      if (typeof kbExtracted.opening_balance === 'number' && Number.isFinite(kbExtracted.opening_balance)) {
        detectedOpeningBalance = kbExtracted.opening_balance;
      }
      const invYm = String(kbExtracted.invoice_date || '').match(/^(\d{4})-(\d{2})/);
      const kbYear = invYm ? Number(invYm[1]) : reqYear;
      const kbMonth = invYm ? Number(invYm[2]) : reqMonth;

      for (const b of kbExtracted.bookings) {
        const amt = Math.round((Number(b.amount) || 0) * 100) / 100;
        if (amt <= 0) continue;
        const isInc = b.sh === 'S';
        const bd = String(b.belegdatum || '').padStart(4, '0');
        const dd = /^\d{4}$/.test(bd) ? Number(bd.slice(0, 2)) : 1;
        const mm = /^\d{4}$/.test(bd) ? Number(bd.slice(2, 4)) : kbMonth;
        const isoDate = `${kbYear}-${String(mm).padStart(2, '0')}-${String(Math.min(Math.max(dd, 1), 31)).padStart(2, '0')}`;
        // A row with an open question (unclear account, sum check failed, wrong month) goes to review
        const catKey = b.reviewHint
          ? isInc
            ? 'other_income_unknown'
            : 'other_expense_unknown'
          : mapAccountOrTextToCashCategory(b.gegenkonto, b.buchungstext || '', isInc);
        cashCandidates.push({
          date: isoDate,
          month: mm,
          year: kbYear,
          isIncome: isInc,
          amount: amt,
          category: catKey,
          title: (b.buchungstext || 'Kassenbeleg').slice(0, 60),
        });
      }
    } else {
      // 2. Multi-page Belege / Receipts PDF: Tesseract OCR + BelegIndex multi-page splitter + Ollama Qwen enrichment
      const ocrPages = await ocrService.extractPages(storedPath, mimetype, checksum);
      const pageTextMap = new Map<number, string>();
      for (const p of ocrPages) {
        pageTextMap.set(p.page, p.text || '');
      }

      // Detect dominant document year/month from OCR text across pages before indexing
      const ymCounts = new Map<string, number>();
      for (const p of ocrPages) {
        const matches = (p.text || '').matchAll(/\b(\d{1,2})\.(\d{1,2})\.(20\d{2})\b/g);
        for (const m of matches) {
          const dd = Number(m[1]);
          const mm = Number(m[2]);
          const yy = Number(m[3]);
          if (dd >= 1 && dd <= 31 && mm >= 1 && mm <= 12 && yy >= 2018 && yy <= 2030) {
            // Skip vehicle Erstzulassung dates by checking preceding text
            const idx = m.index || 0;
            const before = (p.text || '').slice(Math.max(0, idx - 35), idx).toLowerCase();
            if (/erstzulassung|zulassung|geb\.|geburt/.test(before)) continue;
            const key = `${yy}-${String(mm).padStart(2, '0')}`;
            ymCounts.set(key, (ymCounts.get(key) || 0) + 1);
          }
        }
      }
      let guessYear = reqYear;
      let guessMonth = reqMonth;
      let bestYmCount = 0;
      for (const [ymKey, cnt] of ymCounts.entries()) {
        if (cnt > bestYmCount) {
          bestYmCount = cnt;
          const [yStr, mStr] = ymKey.split('-');
          guessYear = Number(yStr);
          guessMonth = Number(mStr);
        }
      }

      const uploadDocId = uuidv4();
      const indexedRecords = await belegIndexService.indexDocumentFile(
        storedPath,
        mimetype,
        {
          clientId,
          year: guessYear,
          month: guessMonth,
          filename: safeStoreName,
          documentId: uploadDocId,
          checksum,
        },
        { force: true }
      );

      // Optional single batched Ollama Qwen verification & enrichment over all logical documents in the PDF
      type QwenDocAdvice = {
        doc_index: number;
        payment_channel?: 'cash' | 'bank_or_invoice';
        is_income?: boolean;
        amount?: number;
        date?: string;
        title?: string;
        cash_category?: string;
        skr03_account?: string;
        bu_code?: string;
        debitor_or_kreditor?: string;
      };
      const qwenByIndex = new Map<number, QwenDocAdvice>();

      if (indexedRecords.length > 0 && ollamaClient.isEnabled() && (await ollamaClient.isAvailable())) {
        try {
          usedQwen = true;
          const catSummary = allowedCats
            .map((c) => `${c.key} (${c.is_income ? 'Einnahme' : 'Ausgabe'} -> ${c.account}${c.bu ? ' BU ' + c.bu : ''})`)
            .join(', ');
          const docsDigest = indexedRecords
            .map((r, i) => {
              const snippet = (r.rawText || '')
                .replace(/\s+/g, ' ')
                .trim()
                .slice(0, 900);
              return `[DOC ${i}] pages=${r.pages.join(',')} | det_partner="${r.partner}" | det_amount=${r.amount} | det_date=${r.date} | det_type=${r.type} | OCR: ${snippet}`;
            })
            .join('\n\n');

          const qwenPrompt = [
            'You are a certified German Steuerberater / DATEV SKR03 accountant.',
            'Classify each logical document extracted from a monthly PDF bundle.',
            'Rules:',
            '1. payment_channel: "bank_or_invoice" if SEPA Lastschrift, IBAN bank transfer, or a vehicle Kaufvertrag/Rechnung WITHOUT explicit cash ("bar") payment, or if a 5-digit Debitor/Kreditor (10000-99999, e.g. 14029, 14033) is written on the document. Use "cash" for Kassenbons, fuel/meal/taxi/postage cash receipts, Z-Bons, or contracts explicitly paid in cash ("in bar", "Barzahlung", handwritten "1000").',
            '2. For "cash" items, pick cash_category strictly from: ' + catSummary,
            '3. For "bank_or_invoice" items, set skr03_account (e.g. "4600" BU "9" for mobile.de/advertising 19% VAT, "8125" BU "" for EU export car sale e.g. Bulgaria/Exportgeschäft, "8193" BU "" for domestic §25a car sale, "8400" BU "" for 19% revenue, "3200" for car purchase, "4900" BU "9" for general 19% expense).',
            '4. Keep det_amount when accurate; date as YYYY-MM-DD; title concise (<= 55 chars, vendor + invoice/vehicle).',
            '',
            docsDigest,
          ].join('\n');

          const qwenSchema = {
            type: 'object',
            properties: {
              items: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    doc_index: { type: 'number' },
                    payment_channel: { type: 'string', enum: ['cash', 'bank_or_invoice'] },
                    is_income: { type: 'boolean' },
                    amount: { type: 'number' },
                    date: { type: 'string' },
                    title: { type: 'string' },
                    cash_category: { type: 'string' },
                    skr03_account: { type: 'string' },
                    bu_code: { type: 'string' },
                    debitor_or_kreditor: { type: 'string' },
                  },
                  required: ['doc_index', 'payment_channel', 'is_income', 'amount', 'title'],
                },
              },
            },
            required: ['items'],
          };

          const qwenResp = await ollamaClient.generateJson<{ items?: QwenDocAdvice[] }>({
            prompt: qwenPrompt,
            format: qwenSchema,
            temperature: 0,
          });
          if (Array.isArray(qwenResp?.items)) {
            for (const item of qwenResp.items) {
              if (typeof item?.doc_index === 'number') {
                qwenByIndex.set(item.doc_index, item);
              }
            }
          }
        } catch (qErr: any) {
          console.warn('[ImportMonthPdf] Qwen enrichment fallback to deterministic:', qErr?.message || qErr);
        }
      }

      // Extract handwritten 5-digit Debitor/Kreditor (e.g. 14029, 14033, 14034) without matching 5-digit PLZ before city names
      const extractHandwrittenPersonenkonto = (txt: string): string => {
        const topSlice = txt.split(/\r?\n/).slice(0, 12).join('\n');
        const matches = topSlice.matchAll(/\b([17]\d{4})\b/g);
        for (const m of matches) {
          const code = m[1];
          const idx = m.index || 0;
          const after = topSlice.slice(idx + 5, idx + 28);
          // Skip postal codes like "65439 Flörsheim" or "55116 Mainz"
          if (/^\s+[A-ZÄÖÜ][a-zäöüß]{2,}/.test(after)) continue;
          return code;
        }
        return '';
      };

      if (indexedRecords.length > 0) {
        indexedRecords.forEach((r, idx) => {
          const q = qwenByIndex.get(idx);
          const raw = r.rawText || '';
          const amt = Math.round(((r.amount > 0 ? r.amount : Number(q?.amount) || 0)) * 100) / 100;
          if (amt <= 0) return;

          const isoDate =
            r.date && /^\d{4}-\d{2}-\d{2}$/.test(r.date)
              ? r.date
              : q?.date && /^\d{4}-\d{2}-\d{2}$/.test(q.date)
              ? q.date
              : `${guessYear}-${String(guessMonth).padStart(2, '0')}-01`;
          const [yPart, mPart, dPart] = isoDate.split('-').map(Number);
          const itemYear = yPart || guessYear;
          const itemMonth = mPart || guessMonth;
          const belegdatum = `${String(dPart || 1).padStart(2, '0')}${String(itemMonth).padStart(2, '0')}`;

          const hasSepaOrTransfer =
            /SEPA[-\s]*Lastschrift|Mandats[-\s]*ID|wird.*eingezogen|per\s+Überweisung|Kartenzahlung/i.test(raw) &&
            !/\b(?:bar\s+gezahlt|barzahlung|gegeben\s+\d)\b/i.test(raw);
          const isVehicleContract =
            r.type === 'QA24_SALE' ||
            r.type === 'QA24_PURCHASE' ||
            /Kaufvertrag\s+für\s+folgendes\s+Fahrzeug|Ankaufvertrag/i.test(raw);
          const explicitCashWords = isVehicleContract
            ? /\b(?:in\s+bar\s+(?:gezahlt|bezahlt|erhalten)|barzahlung|verkauf\s+bar|restzahlung\s+bar|anzahlung\s+bar|bar\s+erhalten)\b/i.test(
                raw
              )
            : Boolean(r.paidCash) ||
              /\b(?:in\s+bar|barzahlung|gegeben\s+\d|kassenbon)\b/i.test(raw) ||
              /\b1000\b/.test(raw.split(/\r?\n/).slice(0, 8).join(' '));
          const personenkonto =
            extractHandwrittenPersonenkonto(raw) ||
            (/^[17]\d{4}$/.test(String(q?.debitor_or_kreditor || '').trim())
              ? String(q!.debitor_or_kreditor).trim()
              : '');

          const isNonCash =
            hasSepaOrTransfer ||
            Boolean(personenkonto) ||
            (isVehicleContract && !explicitCashWords) ||
            (q?.payment_channel === 'bank_or_invoice' && !explicitCashWords);

          if (!isNonCash) {
            const isInc =
              r.type === 'QA24_SALE' ||
              r.type === 'FINANZBERICHT' ||
              (q?.is_income === true && !/tankstelle|esso|aral|shell|jet|super\s*95|diesel|rechnung/i.test(raw));
            const catKey = mapAccountOrTextToCashCategory(q?.cash_category || r.skr03Account, `${r.partner} ${raw.slice(0, 350)}`, isInc);
            const cleanTitle = (q?.title?.trim() || r.partner || 'Kassenbeleg').slice(0, 60);
            cashCandidates.push({
              date: isoDate,
              month: itemMonth,
              year: itemYear,
              isIncome: isInc,
              amount: amt,
              category: catKey,
              title: cleanTitle,
            });
          } else {
            // Non-cash invoice / vehicle contract inside the monthly PDF -> route cleanly to 1200 / Personenkonto!
            const isSale =
              r.type === 'QA24_SALE' ||
              (/Kaufvertrag\s+für\s+folgendes\s+Fahrzeug/i.test(raw) && !/Ankauf/i.test(raw)) ||
              (q?.is_income === true && !hasSepaOrTransfer);
            const isEuExport =
              /\b(?:Exportgeschäft|Bulgarien|Rumänien|Polen|Frankreich|Belgien|Niederlande|Österreich|Italien|Spanien|Schweden|Finnland|Dänemark|Tschechien|Ungarn|Litauen)\b/i.test(
                raw
              );
            const is25a =
              r.taxClause === '25a' ||
              /§\s*25a|Differenzbesteuerung|Gebrauchtgegenstände\/Sonderregelung/i.test(raw);

            let gegenkonto = r.skr03Account || q?.skr03_account || (isSale ? '8400' : '4900');
            let buCode = r.buCode ?? q?.bu_code ?? '';

            if (isSale) {
              if (isEuExport) {
                gegenkonto = '8125';
                buCode = '';
              } else if (
                is25a ||
                (isVehicleContract && !/\b19\s*%\s*(?:MwSt|USt|Mehrwertsteuer)/i.test(raw))
              ) {
                gegenkonto = '8193';
                buCode = '';
              } else if (/^[34]/.test(String(gegenkonto || ''))) {
                gegenkonto = '8400';
                buCode = '';
              }
            } else {
              if (/mobile\.de|autoscout|inserat|werbung/i.test(raw)) {
                gegenkonto = '4600';
                buCode = /\b19\s*%/.test(raw) ? '9' : buCode;
              } else if (gegenkonto === '4900' && /\b19\s*%/.test(raw)) {
                buCode = '9';
              } else if (gegenkonto === '4900' && /\b7\s*%/.test(raw)) {
                buCode = '8';
              }
            }

            const konto = personenkonto || '1200';
            const belegRef = (r.invoiceNo || r.vin || `B-${101 + extraBankBookings.length}`).slice(0, 36);
            const rawPartner = (q?.title?.trim() || `${r.partner || 'Beleg'}${r.vin ? ' ' + r.vin : ''}`).trim();

            extraBankBookings.push({
              amount: amt,
              sh: isSale ? 'S' : 'H',
              konto,
              gegenkonto,
              buCode,
              belegdatum,
              belegfeld1: belegRef,
              buchungstext: rawPartner.slice(0, 60),
              currency: 'EUR',
            });
          }
        });

        // Recover any receipt page in the PDF not covered by indexedRecords (e.g. thermal fuel slip on Tesseract 4.x)
        const coveredPages = new Set<number>();
        for (const r of indexedRecords) {
          for (const pn of r.pages || []) coveredPages.add(pn);
        }
        for (const p of ocrPages) {
          if (coveredPages.has(p.page)) continue;
          const pTxt = (p.text || '').trim();
          if (pTxt.length < 25) continue;
          // Skip contract terms continuation pages (e.g. "2/2", "Der Käufer bestätigt die Verkürzung")
          if (/Verkürzung\s+der\s+Verjährungsfrist|\b2\s*\/\s*2\b/i.test(pTxt)) continue;

          const amtCandidates: number[] = [];
          const priorityPatterns = [
            /(?:Gesamtbetrag|Bruttobetrag|Endbetrag|Zu\s*zahlen|gegeben|Brutto)[^\d\n]{0,30}(\d{1,5}[.,]\d{2})\b/gi,
            /\bSuper\s*95[^\d\n]{0,25}(\d{1,4}[.,]\d{2})\s*EUR/gi,
            /(\d{1,4}[.,]\d{2})\s*EUR\b/gi,
          ];
          for (const pat of priorityPatterns) {
            for (const m of pTxt.matchAll(pat)) {
              const v = Number(String(m[1]).replace('.', '').replace(',', '.'));
              if (Number.isFinite(v) && v > 0 && v < 50000) amtCandidates.push(Math.round(v * 100) / 100);
            }
            if (amtCandidates.length > 0) break;
          }
          if (amtCandidates.length === 0) continue;
          const recAmt = amtCandidates[0];

          const dm = pTxt.match(/\b(\d{2})\.(\d{2})\.(20\d{2})\b/);
          const pYear = dm ? Number(dm[3]) : guessYear;
          const pMonth = dm ? Number(dm[2]) : guessMonth;
          const pDay = dm ? Number(dm[1]) : 1;
          const pIso = `${pYear}-${String(pMonth).padStart(2, '0')}-${String(pDay).padStart(2, '0')}`;

          const firstCleanLine =
            pTxt
              .split(/\r?\n/)
              .map((l) => l.trim())
              .find((l) => l.length >= 4 && /[A-Za-zÄÖÜäöüß]{3,}/.test(l) && !/^\d/.test(l)) || 'Kassenbeleg';
          const isInc = /\b(?:tageslosung|z-bon|einnahme)\b/i.test(pTxt);
          const catKey = mapAccountOrTextToCashCategory(undefined, pTxt.slice(0, 400), isInc);

          cashCandidates.push({
            date: pIso,
            month: pMonth,
            year: pYear,
            isIncome: isInc,
            amount: recAmt,
            category: catKey,
            title: firstCleanLine.slice(0, 60),
          });
        }
      } else {
        // Fallback if BelegIndex produced 0 records (e.g. simple single-page receipt)
        const fallbackScan = await cashEntryService.scanCashPageOrReceipt(storedPath, mimetype);
        for (const row of fallbackScan.rows) {
          if (!(row.amount > 0)) continue;
          const [yP, mP] = (row.date || '').split('-').map(Number);
          cashCandidates.push({
            date: row.date,
            month: mP || guessMonth,
            year: yP || guessYear,
            isIncome: row.is_income,
            amount: row.amount,
            category: mapAccountOrTextToCashCategory(row.category, row.description, row.is_income),
            title: (row.description || 'Kassenbeleg').slice(0, 60),
          });
        }
      }
    }

    if (cashCandidates.length === 0 && extraBankBookings.length === 0) {
      return res.status(422).json({
        success: false,
        error: 'Keine Buchungen im PDF erkannt (No valid entries detected in PDF).',
      });
    }

    // Determine effective month & year from extracted items
    const periodFreq = new Map<string, number>();
    for (const c of cashCandidates) {
      const k = `${c.year}-${c.month}`;
      periodFreq.set(k, (periodFreq.get(k) || 0) + 1);
    }
    for (const xb of extraBankBookings) {
      const mm = Number(String(xb.belegdatum || '').slice(2, 4)) || reqMonth;
      // Find year from cashCandidates if any, else reqYear
      const yr = cashCandidates[0]?.year || (() => {
        const m = safeStoreName.match(/(20\d{2})/);
        return m ? Number(m[1]) : reqYear;
      })();
      const k = `${yr}-${mm}`;
      periodFreq.set(k, (periodFreq.get(k) || 0) + 1);
    }
    // Check 4-digit year in OCR dates if only extraBankBookings exist
    let effectiveYear = cashCandidates[0]?.year || reqYear;
    let effectiveMonth = cashCandidates[0]?.month || reqMonth;
    if (cashCandidates.length === 0 && extraBankBookings.length > 0) {
      try {
        const pages = await ocrService.extractPages(storedPath, mimetype, checksum);
        for (const p of pages) {
          const dm = (p.text || '').match(/\b\d{1,2}\.(\d{2})\.(20\d{2})\b/);
          if (dm) {
            effectiveMonth = Number(dm[1]);
            effectiveYear = Number(dm[2]);
            break;
          }
        }
      } catch {
        // ignore
      }
    } else {
      let topCnt = 0;
      for (const [k, cnt] of periodFreq.entries()) {
        if (cnt > topCnt) {
          topCnt = cnt;
          const [yS, mS] = k.split('-').map(Number);
          if (yS >= 2018 && mS >= 1 && mS <= 12) {
            effectiveYear = yS;
            effectiveMonth = mS;
          }
        }
      }
    }

    if (detectedOpeningBalance !== undefined) {
      await cashEntryService.setOpeningBalance(clientId, effectiveMonth, effectiveYear, detectedOpeningBalance);
    } else if (reqOpening !== undefined && Number.isFinite(reqOpening)) {
      await cashEntryService.setOpeningBalance(clientId, effectiveMonth, effectiveYear, reqOpening);
    }

    // Deduplicate against existing cash_entries in effectiveMonth/effectiveYear before inserting
    const existingEntries = await cashEntryService.listEntries(clientId, effectiveMonth, effectiveYear);
    let importedCashCount = 0;
    for (const cand of cashCandidates) {
      const candDay = cand.date.slice(0, 10);
      const alreadyExists = existingEntries.some(
        (ex) =>
          Math.abs(Number(ex.amount) - cand.amount) < 0.01 &&
          Boolean(ex.is_income) === cand.isIncome &&
          String(ex.entry_date || '').slice(0, 10) === candDay
      );
      if (alreadyExists) continue;

      const created = await cashEntryService.createEntry({
        client_id: clientId,
        title: cand.title,
        category: cand.category,
        description: cand.title,
        amount: cand.amount,
        entry_date: cand.date,
        month: effectiveMonth,
        year: effectiveYear,
        receipt_filename: originalname,
      });
      existingEntries.push(created);
      importedCashCount++;
    }

    // Also store non-cash (Bank / Debitor) bookings in dbService so Web Portal & Personenkonten CSV see them
    const extraDocs: DocumentRecord[] = [];
    if (extraBankBookings.length > 0) {
      const monthPadded = String(effectiveMonth).padStart(2, '0');
      const totalExtra = Math.round(extraBankBookings.reduce((s, b) => s + b.amount, 0) * 100) / 100;
      const bankDoc: DocumentRecord = {
        id: `doc_pdf_${checksum.slice(0, 12)}`,
        client_id: clientId,
        category: '01_FiBu',
        sub_types: ['Bankbelege'],
        paymentChannel: 'bank',
        uploadSlot: 'Bankbelege',
        original_filename: originalname,
        stored_filename: filename,
        file_path: storedPath,
        relative_path: relativePath,
        file_checksum: checksum,
        mime_type: mimetype,
        size_bytes: size,
        uploaded_at: new Date().toISOString(),
        status: 'APPROVED',
        staff_notes: `Monats-PDF Import (${extraBankBookings.length} Bank-/Debitor-Belege)`,
        extracted_data: {
          document_type: 'PURCHASE_INVOICE',
          supplier_name: `Monatsbelege ${monthPadded}/${effectiveYear}`,
          supplier_tax_id: '',
          invoice_number: `MB-${effectiveYear}-${monthPadded}`,
          invoice_date: `${effectiveYear}-${monthPadded}-28`,
          currency: 'EUR',
          net_amount: totalExtra,
          vat_rate_percent: 19,
          vat_amount: 0,
          total_amount: totalExtra,
          confidence_score: 0.98,
          skr03_account_code: extraBankBookings[0].gegenkonto,
          payment_method: 'bank_transfer',
          bookings: extraBankBookings,
        },
      };
      const existingBankDoc = dbService.getById(bankDoc.id);
      if (existingBankDoc) {
        dbService.update(bankDoc.id, bankDoc);
      } else {
        dbService.create(bankDoc);
      }
      extraDocs.push(bankDoc);
      monthGateCache.clear();
    }

    await syncMonthlyKassebelegeDocument(clientId, effectiveMonth, effectiveYear);
    const allMonthCashEntries = await cashEntryService.listEntries(clientId, effectiveMonth, effectiveYear);
    const { openingBalance } = await cashEntryService.getOpeningBalance(clientId, effectiveMonth, effectiveYear);

    const agendaExport = exportService.buildCashBookAgendaExport({
      clientId,
      month: effectiveMonth,
      year: effectiveYear,
      openingBalance,
      entries: allMonthCashEntries,
      extraBookings: extraBankBookings,
      extraDocs,
    });

    // Auto-submit & save generated CSV + ZIP immediately upon PDF upload
    try {
      fs.writeFileSync(path.join(exportDir, agendaExport.fileName), agendaExport.csvContent, 'utf-8');
      if (agendaExport.zipBuffer && agendaExport.zipFileName) {
        fs.writeFileSync(path.join(exportDir, agendaExport.zipFileName), agendaExport.zipBuffer);
      }
      const uRes = await pool.query('SELECT name FROM users WHERE id = $1 LIMIT 1', [clientId]).catch(() => null);
      googleDriveService.syncCsv(agendaExport.csvContent, agendaExport.fileName, uRes?.rows?.[0]?.name);
      // Entries that still need review are not marked as exported (the office decides first)
      if (allMonthCashEntries.length > 0 && !allMonthCashEntries.some((e: any) => e.needs_review)) {
        await cashEntryService.markMonthExported(clientId, effectiveMonth, effectiveYear);
      }
    } catch (autoSubErr) {
      console.warn('[ImportMonthPdf] Auto-submit export sync notice:', autoSubErr);
    }

    return res.status(201).json({
      success: true,
      submitted: true,
      engineUsed: usedQwen ? 'tesseract+qwen' : 'tesseract+rules',
      month: effectiveMonth,
      year: effectiveYear,
      importedCashCount,
      importedBankCount: extraBankBookings.length,
      entries: allMonthCashEntries,
      fileName: agendaExport.fileName,
      personenkontenFileName: agendaExport.personenkontenCsvFileName,
      sachkontenFileName: agendaExport.sachkontenCsvFileName,
      zipFileName: agendaExport.zipFileName,
      zipBase64: agendaExport.zipBuffer ? agendaExport.zipBuffer.toString('base64') : undefined,
      csvContent: agendaExport.csvContent,
      personenkontenCsvContent: agendaExport.personenkontenCsvContent,
      sachkontenCsvContent: agendaExport.sachkontenCsvContent,
      summary: agendaExport.summary,
      rows: agendaExport.rows,
    });
  } catch (err: any) {
    console.error('Import monthly cash PDF error:', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// --- COMPANY MASTER DATA (STAMMDATEN) ENDPOINTS ---
const resolveMasterDataClientId = (req: AuthenticatedRequest, explicit?: unknown): string => {
  const requested = String(explicit || '').trim();
  if (req.user?.role === 'CLIENT') {
    return req.user.id;
  }
  return requested || req.user?.id || '';
};

// GET /api/master-data - Fetch client's company master data & computed progress
app.get('/api/master-data', async (req: AuthenticatedRequest, res) => {
  try {
    const clientId = resolveMasterDataClientId(req, req.query.client_id);
    if (!clientId) {
      return res.status(400).json({ error: 'client_id is required.' });
    }
    if (!canAccessClient(req, req.query.client_id ? String(req.query.client_id) : clientId)) {
      return res.status(403).json({ error: 'Zugriff verweigert (Access denied).' });
    }
    const result = await companyMasterDataService.getMasterData(clientId);
    return res.json({ success: true, ...result });
  } catch (err: any) {
    console.error('Get master data error:', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// PUT & POST /api/master-data/draft - Save partial master data draft
const handleSaveMasterDataDraft = async (req: AuthenticatedRequest, res: express.Response) => {
  try {
    const body = req.body || {};
    const requestedClientId = body.client_id ? String(body.client_id).trim() : '';
    const clientId = resolveMasterDataClientId(req, requestedClientId);
    if (!clientId) {
      return res.status(400).json({ error: 'client_id is required.' });
    }
    if (requestedClientId && !canAccessClient(req, requestedClientId)) {
      return res.status(403).json({ error: 'Zugriff verweigert (Access denied).' });
    }
    const result = await companyMasterDataService.saveDraft(clientId, body);
    return res.json({ success: true, message: 'Draft saved.', ...result });
  } catch (err: any) {
    console.error('Save master data draft error:', err);
    return res.status(500).json({ success: false, error: err.message });
  }
};
app.put('/api/master-data/draft', handleSaveMasterDataDraft);
app.post('/api/master-data/draft', handleSaveMasterDataDraft);

// POST /api/master-data/submit - Validate all required items & submit master data to FinTax
// POST /api/master-data/query-answer – client answers FinTax's question about the company details (text + optional "file")
app.post('/api/master-data/query-answer', upload.single('file'), async (req: AuthenticatedRequest, res) => {
  try {
    const requestedClientId = String(req.body?.client_id || '').trim();
    const clientId = resolveMasterDataClientId(req, requestedClientId);
    if (!clientId || (requestedClientId && !canAccessClient(req, requestedClientId))) {
      if (req.file?.path) { try { fs.unlinkSync(req.file.path); } catch {} }
      return res.status(403).json({ success: false, error: 'Access denied.' });
    }
    const result = await companyMasterDataService.answerQuery(clientId, {
      text: String(req.body?.answer || ''),
      filename: req.file?.originalname || null,
      filePath: req.file?.path || null,
    });
    if (!result.ok) {
      if (req.file?.path) { try { fs.unlinkSync(req.file.path); } catch {} }
      return res.status(400).json({ success: false, error: result.error });
    }
    return res.json({ success: true });
  } catch (err: any) {
    console.error('[POST /api/master-data/query-answer] Error:', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/master-data/submit', async (req: AuthenticatedRequest, res) => {
  try {
    const body = req.body || {};
    const requestedClientId = body.client_id ? String(body.client_id).trim() : '';
    const clientId = resolveMasterDataClientId(req, requestedClientId);
    if (!clientId) {
      return res.status(400).json({ error: 'client_id is required.' });
    }
    if (requestedClientId && !canAccessClient(req, requestedClientId)) {
      return res.status(403).json({ error: 'Zugriff verweigert (Access denied).' });
    }

    const result = await companyMasterDataService.submitMasterData(clientId, body);
    if (!result.ok) {
      return res.status(400).json({
        success: false,
        error: result.error,
        missingRequiredKeys: result.missingRequiredKeys,
        missingPreviousAdviserFields: result.missingPreviousAdviserFields,
        masterData: result.masterData,
        progress: result.progress,
      });
    }

    // Store JSON snapshot in 00_Stammdaten folder for tax office / Agenda setup
    try {
      const { absoluteDir } = clientFolderService.resolveTargetFolder(clientId, '00_Stammdaten');
      if (!fs.existsSync(absoluteDir)) {
        fs.mkdirSync(absoluteDir, { recursive: true });
      }
      const snapshotPath = path.join(absoluteDir, 'company_master_data.json');
      fs.writeFileSync(snapshotPath, JSON.stringify(result.masterData, null, 2), 'utf-8');
    } catch (snapErr) {
      console.warn('[MasterData] Snapshot write warning:', snapErr);
    }

    return res.json({
      success: true,
      message: 'Company details submitted successfully.',
      masterData: result.masterData,
      progress: result.progress,
    });
  } catch (err: any) {
    console.error('Submit master data error:', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/master-data/upload-item - Upload image/PDF for a checklist item & extract OCR fields
app.post('/api/master-data/upload-item', upload.single('file'), async (req: AuthenticatedRequest, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, error: 'No file uploaded.' });
    }
    const { originalname, filename, path: tempFilePath, size } = req.file;
    const mimetype =
      !req.file.mimetype || req.file.mimetype === 'application/octet-stream'
        ? /\.pdf$/i.test(originalname)
          ? 'application/pdf'
          : /\.(jpe?g)$/i.test(originalname)
          ? 'image/jpeg'
          : /\.png$/i.test(originalname)
          ? 'image/png'
          : /\.csv$/i.test(originalname)
          ? 'text/csv'
          : req.file.mimetype
        : req.file.mimetype;
    const requestedClientId = String(req.body?.client_id || '').trim();
    const clientId = resolveMasterDataClientId(req, requestedClientId);
    const itemKey = String(req.body?.item_key || '').trim();
    const notes = String(req.body?.notes || '').trim();

    if (!clientId || !itemKey) {
      return res.status(400).json({ success: false, error: 'client_id and item_key are required.' });
    }
    if (requestedClientId && !canAccessClient(req, requestedClientId)) {
      return res.status(403).json({ success: false, error: 'Zugriff verweigert (Access denied).' });
    }

    const checksum = validationService.calculateChecksum(tempFilePath);
    let clientName = clientId;
    try {
      const uRes = await pool
        .query('SELECT name, client_number FROM users WHERE id = $1 LIMIT 1', [clientId])
        .catch(() => null);
      if (uRes && uRes.rows.length > 0 && uRes.rows[0].name) {
        clientName = clientFolderService.registerClientName(clientId, uRes.rows[0].name, uRes.rows[0].client_number);
      }
    } catch {
      // fallback to clientId
    }

    const { storedPath, relativePath } = clientFolderService.storeDocumentFile(
      clientId,
      '00_Stammdaten',
      tempFilePath,
      originalname
    );

    const docId = uuidv4();
    const newDoc: DocumentRecord = {
      id: docId,
      client_id: clientId,
      category: '00_Stammdaten',
      sub_types: [itemKey],
      original_filename: originalname,
      stored_filename: filename,
      file_path: storedPath,
      relative_path: relativePath,
      file_checksum: checksum,
      mime_type: mimetype,
      size_bytes: size,
      uploaded_at: new Date().toISOString(),
      status: 'APPROVED',
      staff_notes: notes || `Stammdaten (${itemKey})`,
    };
    dbService.create(newDoc);

    try {
      googleDriveService.syncDocument(storedPath, originalname, '00_Stammdaten', clientName, undefined, [itemKey]);
    } catch (gErr) {
      console.warn('[MasterData Upload] Google Drive sync warning:', gErr);
    }

    let extractedValues: Record<string, string> = {};
    try {
      extractedValues = await companyMasterDataService.extractFieldsForMasterItem(
        itemKey,
        storedPath,
        mimetype || 'application/octet-stream'
      );
    } catch (ocrErr) {
      console.warn('[MasterData Upload] OCR warning:', ocrErr);
    }

    let expiryInfo: any = { has_expiry: false };
    try {
      expiryInfo = await aiService.checkDocumentExpiry(storedPath, mimetype || 'application/octet-stream', originalname);
    } catch (expErr) {
      console.warn('[MasterData Upload] Expiry check warning:', expErr);
    }

    const saved = await companyMasterDataService.saveUploadedItem(clientId, itemKey, {
      documentId: docId,
      filename: originalname,
      extractedValues,
      expiryInfo,
    });

    return res.status(201).json({
      success: true,
      document: newDoc,
      extracted: extractedValues,
      expiry_info: expiryInfo,
      masterData: saved.masterData,
      progress: saved.progress,
    });
  } catch (err: any) {
    console.error('Upload master data item error:', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE /api/master-data/item/:itemKey - Reset/remove a checklist item
app.delete('/api/master-data/item/:itemKey', async (req: AuthenticatedRequest, res) => {
  try {
    const itemKey = String(req.params.itemKey || '').trim();
    const requestedClientId = req.query.client_id ? String(req.query.client_id).trim() : '';
    const clientId = resolveMasterDataClientId(req, requestedClientId);
    if (!clientId || !itemKey) {
      return res.status(400).json({ success: false, error: 'client_id and itemKey are required.' });
    }
    if (requestedClientId && !canAccessClient(req, requestedClientId)) {
      return res.status(403).json({ success: false, error: 'Zugriff verweigert (Access denied).' });
    }
    const result = await companyMasterDataService.removeItem(clientId, itemKey);
    return res.json({ success: true, ...result });
  } catch (err: any) {
    console.error('Delete master data item error:', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/master-data/sign-poa - Save digital Power of Attorney signature
app.post('/api/master-data/sign-poa', async (req: AuthenticatedRequest, res) => {
  try {
    const body = req.body || {};
    const requestedClientId = body.client_id ? String(body.client_id).trim() : '';
    const clientId = resolveMasterDataClientId(req, requestedClientId);
    const signatureData = String(body.signature_data || '').trim();
    const signerName = body.signer_name ? String(body.signer_name).trim() : undefined;

    if (!clientId) {
      return res.status(400).json({ success: false, error: 'client_id is required.' });
    }
    if (requestedClientId && !canAccessClient(req, requestedClientId)) {
      return res.status(403).json({ error: 'Zugriff verweigert (Access denied).' });
    }
    if (!signatureData) {
      return res.status(400).json({ success: false, error: 'signature_data is required.' });
    }

    const result = await companyMasterDataService.saveSignature(clientId, signatureData, signerName);
    return res.json({ success: true, ...result });
  } catch (err: any) {
    console.error('Sign POA error:', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// Safety Check: Checks if Kontoauszug period matches selected month/year,
// checks if account holder name matches client name,
// and checks if most document dates match selected month/year.
app.post('/api/documents/check-upload-safety', upload.array('documents'), async (req, res) => {
  try {
    const files = (req.files as Express.Multer.File[]) || [];
    const clientId = String(req.body.client_id || 'user_client_1');
    const clientName = String(req.body.client_name || '').trim();
    const rawMonth = String(req.body.month || '').trim();
    const rawYear = String(req.body.year || '').trim();
    const metadataRaw = String(req.body.filesMetadata || '[]');
    let metadataList: Array<{ filename: string; channel?: string; slot?: string }> = [];
    try {
      metadataList = JSON.parse(metadataRaw);
    } catch {
      metadataList = [];
    }

    const germanMonths = [
      '', 'Januar', 'Februar', 'März', 'April', 'Mai', 'Juni',
      'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'
    ];
    let selectedMonthNum = parseInt(rawMonth, 10);
    if (!selectedMonthNum || isNaN(selectedMonthNum)) {
      const idx = germanMonths.findIndex((m) => m.toLowerCase() === rawMonth.toLowerCase());
      if (idx > 0) selectedMonthNum = idx;
    }
    const selectedYearNum = parseInt(rawYear, 10) || 0;

    const warnings: string[] = [];
    const clientSettings = clientRulesService.getClientSettings(clientId);
    const expectedClientName = clientSettings.company_name || clientName || clientId;
    const clientTokens = [expectedClientName, ...(clientSettings.own_issuer_keywords || [])]
      .map((t) => t.toLowerCase().trim())
      .filter((t) => t.length >= 3);

    let totalReceiptsDated = 0;
    let receiptsMismatched = 0;

    for (const file of files) {
      const meta = metadataList.find((m) => m.filename === file.originalname);
      const channel = meta?.channel || (/kontoausz/i.test(file.originalname) ? 'statement' : /kasse/i.test(file.originalname) ? 'kasse' : 'bank');

      let text = '';
      try {
        if (file.mimetype.includes('pdf') || file.originalname.toLowerCase().endsWith('.pdf')) {
          text = await pdfExtractor.extractText(file.path);
        }
      } catch (err) {
        console.warn(`[Safety Check] Could not extract text from ${file.originalname}:`, err);
      }

      // 1. Kontoauszug / Bank statement checks
      if (channel === 'statement' || /kontoauszug|bank statement/i.test(file.originalname)) {
        // a) Check Kontoauszug period
        let stmtMonth = 0;
        let stmtYear = 0;
        let detectedPeriodStr = '';

        // Match period like "01.06.2024 - 30.06.2024" or "01.06.2024 bis 30.06.2024"
        const rangeMatch = text.match(/(\d{2})\.(\d{2})\.(20\d{2})\s*(?:-|bis|–)\s*(\d{2})\.(\d{2})\.(20\d{2})/i);
        if (rangeMatch) {
          stmtMonth = parseInt(rangeMatch[2], 10);
          stmtYear = parseInt(rangeMatch[3], 10);
          detectedPeriodStr = `${rangeMatch[1]}.${rangeMatch[2]}.${rangeMatch[3]} – ${rangeMatch[4]}.${rangeMatch[5]}.${rangeMatch[6]}`;
        } else {
          // Alternative: "Kontoauszug 06/2024" or "Auszug Nr. 6 / 2024"
          const mMatch = text.match(/Kontoauszug\s*(?:Nr\.\s*)?(\d{1,2})[\/\s]+(20\d{2})/i);
          if (mMatch) {
            stmtMonth = parseInt(mMatch[1], 10);
            stmtYear = parseInt(mMatch[2], 10);
            detectedPeriodStr = `${germanMonths[stmtMonth] || stmtMonth} ${stmtYear}`;
          }
        }

        if (stmtMonth > 0 && selectedMonthNum > 0 && (stmtMonth !== selectedMonthNum || (stmtYear > 0 && stmtYear !== selectedYearNum))) {
          const selectedMonthName = germanMonths[selectedMonthNum] || String(selectedMonthNum);
          warnings.push(
            `Kontoauszug-Zeitraum (${detectedPeriodStr || `${stmtMonth}/${stmtYear}`}) stimmt nicht mit dem ausgewählten Monat (${selectedMonthName} ${selectedYearNum}) überein.`
          );
        }

        // b) Account holder check on statement != client name
        if (text && clientTokens.length > 0) {
          const lowerText = text.toLowerCase();
          const matchesClient = clientTokens.some((token) => lowerText.includes(token));
          if (!matchesClient) {
            warnings.push(
              `Der Kontoinhaber auf dem Kontoauszug (${file.originalname}) scheint nicht mit Mandant „${expectedClientName}“ übereinzustimmen.`
            );
          }
        }
      } else {
        // 2. Receipt / Invoice dates check
        if (text) {
          const dateMatches = Array.from(text.matchAll(/\b(\d{2})\.(\d{2})\.(20\d{2})\b/g));
          if (dateMatches.length > 0) {
            totalReceiptsDated++;
            const hasMatchingDate = dateMatches.some((dm) => {
              const dMonth = parseInt(dm[2], 10);
              const dYear = parseInt(dm[3], 10);
              return dMonth === selectedMonthNum && dYear === selectedYearNum;
            });
            if (!hasMatchingDate) {
              receiptsMismatched++;
            }
          }
        }
      }

      // Cleanup temp uploaded file from safety check
      try {
        if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
      } catch {}
    }

    if (totalReceiptsDated >= 2 && receiptsMismatched > totalReceiptsDated / 2) {
      const selectedMonthName = germanMonths[selectedMonthNum] || String(selectedMonthNum);
      warnings.push(
        `Die Mehrheit der Belegdaten (${receiptsMismatched} von ${totalReceiptsDated} Belegen) weicht vom ausgewählten Monat (${selectedMonthName} ${selectedYearNum}) ab.`
      );
    }

    return res.json({
      ok: true,
      hasWarnings: warnings.length > 0,
      warnings,
    });
  } catch (err: any) {
    console.error('[Safety Check Error]', err);
    return res.json({ ok: true, hasWarnings: false, warnings: [] });
  }
});

// 2. Upload and Process Document (With Client Folder Tree & Duplicate Detection)
app.post('/api/documents/upload', upload.single('document'), async (req, res) => {
  const __tStart = Date.now();
  const __lap = (label: string) =>
    timingLog(`[Timing] UPLOAD ${req.file?.originalname || ''} | ${label}: ${((Date.now() - __tStart) / 1000).toFixed(1)} s`);
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Keine Datei ausgewählt (No file uploaded).' });
    }

    const { originalname, filename, path: tempFilePath, size } = req.file;
    const mimetype =
      !req.file.mimetype || req.file.mimetype === 'application/octet-stream'
        ? /\.pdf$/i.test(originalname)
          ? 'application/pdf'
          : /\.(jpe?g)$/i.test(originalname)
          ? 'image/jpeg'
          : /\.png$/i.test(originalname)
          ? 'image/png'
          : /\.csv$/i.test(originalname)
          ? 'text/csv'
          : req.file.mimetype
        : req.file.mimetype;
    const authReq = req as AuthenticatedRequest;
    const requestedClientId = (req.body.client_id || '').trim();
    if (authReq.user?.role === 'CLIENT' && requestedClientId && requestedClientId !== authReq.user.id) {
      return res.status(403).json({ error: 'Zugriff verweigert: fremde Mandanten-ID.' });
    }
    const clientId = authReq.user?.role === 'CLIENT' ? authReq.user.id : (requestedClientId || 'user_qa24_704');
    if (authReq.user?.role !== 'CLIENT' && !canAccessClient(authReq, clientId)) {
      if (req.file?.path) fs.promises.unlink(req.file.path).catch(() => {});
      return res.status(403).json({ error: 'Zugriff verweigert (client not assigned to you).' });
    }
    const category = (req.body.category || '01_FiBu') as any;
    const notes = req.body.notes || '';
    let subTypes: string[] = [];
    if (req.body.sub_types) {
      try {
        subTypes = typeof req.body.sub_types === 'string' ? JSON.parse(req.body.sub_types) : req.body.sub_types;
      } catch {
        subTypes = [String(req.body.sub_types)];
      }
    }

    // 1. Compute SHA-256 Checksum
    const checksum = validationService.calculateChecksum(tempFilePath);

    // Resolve Client Name & Number from DB for Shared with me > _INBOX > 01_Clients folder mapping
    let clientName = clientId;
    try {
      const uRes = await pool.query('SELECT name, client_number FROM users WHERE id = $1 LIMIT 1', [clientId]).catch(() => null);
      if (uRes && uRes.rows.length > 0 && uRes.rows[0].name) {
        clientName = clientFolderService.registerClientName(clientId, uRes.rows[0].name, uRes.rows[0].client_number);
      }
    } catch {
      // fallback to clientId
    }

    // 2. Automatically store in Client Folder Tree: Shared with me/_INBOX/01_Clients/<clientName>/...
    const { storedPath, relativePath } = clientFolderService.storeDocumentFile(
      clientId,
      category,
      tempFilePath,
      originalname
    );

    const rawSlot = String(req.body.uploadSlot || '').trim();
    const rawChannel = String(req.body.paymentChannel || '').trim().toLowerCase();

    const uploadSlot: 'Kontoauszug' | 'Bankbelege' | 'Kassebelege' | 'Sonstiges' | undefined =
      rawSlot === 'Kontoauszug' || rawSlot === 'Bankbelege' || rawSlot === 'Kassebelege' || rawSlot === 'Sonstiges'
        ? (rawSlot as any)
        : rawChannel === 'statement'
        ? 'Kontoauszug'
        : rawChannel === 'kasse'
        ? 'Kassebelege'
        : rawChannel === 'bank'
        ? 'Bankbelege'
        : rawChannel === 'unknown'
        ? 'Sonstiges'
        // the button the client pressed (sub type / app prefix "MMYYYY_Bankbelege_") wins over words in the file name
        : subTypes.some((s) => /kontoauszug|bank statement/i.test(s))
        ? 'Kontoauszug'
        : subTypes.some((s) => /bankbeleg/i.test(s))
        ? 'Bankbelege'
        : subTypes.some((s) => /kasse/i.test(s))
        ? 'Kassebelege'
        : /^\d{6}_Kontoauszug/i.test(originalname)
        ? 'Kontoauszug'
        : /^\d{6}_Bankbelege/i.test(originalname)
        ? 'Bankbelege'
        : /^\d{6}_Kasse[n]?belege/i.test(originalname)
        ? 'Kassebelege'
        : /kasse[n]?beleg/i.test(originalname)
        ? 'Kassebelege'
        : /kontoausz/i.test(originalname)
        ? 'Kontoauszug'
        : /bankbeleg/i.test(originalname)
        ? 'Bankbelege'
        : undefined;

    const paymentChannel: 'statement' | 'bank' | 'kasse' | 'unknown' =
      rawChannel === 'statement' || rawChannel === 'bank' || rawChannel === 'kasse' || rawChannel === 'unknown'
        ? (rawChannel as any)
        : uploadSlot === 'Kontoauszug'
        ? 'statement'
        : uploadSlot === 'Kassebelege'
        ? 'kasse'
        : uploadSlot === 'Bankbelege'
        ? 'bank'
        : uploadSlot === 'Sonstiges'
        ? 'unknown'
        : /kontoausz/i.test(originalname)
        ? 'statement'
        : /kasse/i.test(originalname)
        ? 'kasse'
        : 'bank';

    // Create initial record (GoBD: original file is stored untouched by SHA-256)
    const docId = uuidv4();
    const newDoc: DocumentRecord = {
      id: docId,
      client_id: clientId,
      category,
      sub_types: subTypes,
      paymentChannel,
      ...(uploadSlot ? { uploadSlot } : {}),
      original_filename: originalname,
      stored_filename: filename,
      file_path: storedPath,
      relative_path: relativePath,
      file_checksum: checksum,
      mime_type: mimetype,
      size_bytes: size,
      uploaded_at: new Date().toISOString(),
      status: 'PROCESSING',
      staff_notes: notes || undefined,
    };

    dbService.create(newDoc);

    // 2.1 Formation Documents / Master Data ('00_Stammdaten') with AI Expiry Check
    if (category === '00_Stammdaten') {
      try {
        googleDriveService.syncDocument(storedPath, originalname, category, clientName, req.body.document_date, subTypes);
      } catch (gErr) {
        console.warn('[Upload] Google Drive sync error:', gErr);
      }

      console.log(`[Formation AI] Scanning uploaded document "${originalname}" for validity & expiry dates...`);
      let expiryInfo: any = { has_expiry: false };
      try {
        expiryInfo = await aiService.checkDocumentExpiry(storedPath, mimetype, originalname);
      } catch (aiExpErr) {
        console.warn('[Formation AI] Expiry check warning:', aiExpErr);
      }

      const typeDesc = subTypes.length > 0 ? ` (${subTypes.join(', ')})` : '';
      let staffNote = notes || `Gründungsunterlage${typeDesc} gespeichert`;
      if (expiryInfo?.has_expiry) {
        staffNote = `${staffNote} • ${expiryInfo.warning_message}`;
      }

      const docStatus = expiryInfo?.is_expired ? 'NEEDS_ATTENTION' : 'APPROVED';

      const updated = dbService.update(docId, {
        status: docStatus,
        staff_notes: staffNote,
        expiry_date: expiryInfo?.expiry_date,
        expiry_info: expiryInfo,
        extracted_data: {
          document_type: 'OTHER',
          supplier_name: expiryInfo?.doc_title || 'Gründungsunterlage',
          invoice_number: '',
          invoice_date: expiryInfo?.expiry_date || new Date().toISOString().split('T')[0],
          currency: 'EUR',
          net_amount: 0,
          vat_rate_percent: 0,
          vat_amount: 0,
          total_amount: 0,
          confidence_score: 0.99,
        },
      });

      // Also sync with company_master_data (OCR extract IBAN / Tax Number + save validity)
      try {
        const itemKey = companyMasterDataService.mapFormationSubTypeToItemKey(subTypes, originalname);
        const extractedValues = await companyMasterDataService.extractFieldsForMasterItem(itemKey, storedPath, mimetype);
        await companyMasterDataService.saveUploadedItem(clientId, itemKey, {
          documentId: docId,
          filename: originalname,
          extractedValues,
          expiryInfo,
        });
      } catch (syncErr) {
        console.warn('[Formation AI] company_master_data sync warning:', syncErr);
      }

      const responseMessage = expiryInfo?.has_expiry
        ? expiryInfo.warning_message
        : 'Gründungsunterlage erfolgreich hochgeladen und in der Datenbank gespeichert.';

      return res.status(201).json({
        message: responseMessage,
        document: updated,
        expiry_info: expiryInfo,
        relative_folder: relativePath,
      });
    }

    // 2.2 Fast-track for Payroll Documents ('02_LoBu')
    if (category === '02_LoBu') {
      try {
        googleDriveService.syncDocument(storedPath, originalname, category, clientName, req.body.document_date, subTypes);
      } catch (gErr) {
        console.warn('[Upload] Google Drive sync error:', gErr);
      }
    }

    // Big Belege bundles (many scanned pages) take minutes for the page-by-page OCR index.
    // They are saved first and read in the background (one job at a time); the app shows "Wird gelesen…"
    // and polls until processing_status is 'read' / 'failed'. Statements and small files stay synchronous.
    const runInBackground =
      category === '01_FiBu' &&
      size > UPLOAD_BACKGROUND_MB * 1024 * 1024 &&
      paymentChannel !== 'statement' &&
      !/kontoausz|1200[-_ ]?bank/i.test(originalname) &&
      String(req.body.require_confirmation || '').toLowerCase() !== 'true' &&
      !aiCacheService.get(checksum);

    // 3. Run 6-Step AI Classification, OCR, Ollama Extraction & SKR03 CSV Routing
    // (`res` is the real response, or a stand-in that only logs when the job runs in the background)
    const runPipeline = async (res: any): Promise<any> => {
    try {
      console.log(`\n=============================================================`);
      console.log(`[Step 1/6 - Upload] PDF/Image received: ${originalname} (${mimetype}, ${size} bytes)`);

      // Step 2: Document Type Detect (fast-path when uploadSlot / paymentChannel is already explicit)
      const isExplicitBelegBundle =
        paymentChannel === 'bank' ||
        paymentChannel === 'kasse' ||
        /(?:kasse|kassen|bank).*(?:beleg|bericht)|belege/i.test(originalname);
      const isExplicitStatement =
        paymentChannel === 'statement' || /kontoausz|1200[-_ ]?bank/i.test(originalname);
      const classification = isExplicitStatement
        ? { category: 'BANK_STATEMENT' as const, confidence: 0.99, reasoning: 'Explicit Kontoauszug slot/filename', detected_language: 'de' }
        : isExplicitBelegBundle
        ? { category: 'INVOICE' as const, confidence: 0.99, reasoning: 'Explicit Belege slot/filename', detected_language: 'de' }
        : await documentClassifier.classify(storedPath, mimetype);
      console.log(`[Step 2/6 - Document Type Detect] Classified as: ${classification.category} (Confidence: ${classification.confidence})`);

      // If document is explicitly uploaded as Correspondence (or non-FiBu classified as Tax Letter), route to correspondenceService
      if (category === '00_Schriftverkehr' || (category !== '01_FiBu' && classification.category === 'TAX_LETTER')) {
        try {
          googleDriveService.syncDocument(storedPath, originalname, '00_Schriftverkehr', clientName, req.body.document_date, subTypes);
        } catch (gErr) {
          console.warn('[Upload] Google Drive correspondence sync error:', gErr);
        }
        const letterRecord = await correspondenceService.processLetter(storedPath, mimetype, docId, {
          clientId,
          originalFilename: originalname,
          receivedDate: req.body?.received_date,
          whatToDo: req.body?.what_to_do,
        });
        const updated = dbService.update(docId, {
          status: 'NEEDS_ATTENTION',
          staff_notes: `Behördenschreiben erkannt (${letterRecord.sender}): ${letterRecord.letter_type}. Frist: ${letterRecord.deadline || 'Keine'}`,
        });

        return res.status(201).json({
          message: 'Behördenschreiben erfolgreich klassifiziert und verarbeitet.',
          document: updated,
          classification,
          correspondence: letterRecord,
          relative_folder: relativePath,
        });
      }

      // Step 3: OCR & Step 4: Fast Deterministic + Ollama Data Extraction
      console.log(`[Step 3/6 - OCR] Reading text & layout from ${originalname}...`);
      console.log(`[Step 4/6 - Ollama Extraction] Extracting invoice date, supplier, amounts & line items...`);
      // ⚡ Same file uploaded before? Reuse the stored AI result instantly (skips all GPU vision scans)
      const rawCachedAi = aiCacheService.get(checksum);
      const isCorruptCachedAi = Boolean(
        rawCachedAi?.extracted &&
          (/^PAGE 1 ---/i.test(String(rawCachedAi.extracted.supplier_name || '')) ||
            (isExplicitBelegBundle &&
              Number(rawCachedAi.extracted.total_amount || 0) === 0 &&
              Array.isArray(rawCachedAi.extracted.bookings) &&
              rawCachedAi.extracted.bookings.every((b: any) => Number(b.amount || 0) === 0)))
      );
      const cachedAi = isCorruptCachedAi ? null : rawCachedAi;
      if (cachedAi) {
        console.log(`[AI Cache] ⚡ Cache HIT for "${originalname}" — reusing previous AI extraction (no GPU scan needed).`);
      }

      let extracted: ExtractedInvoiceData;
      let bankStmtResult: any = null;
      let rawPdfTextForChecks = '';
      try {
        if (mimetype === 'application/pdf' || /\.pdf$/i.test(originalname)) {
          rawPdfTextForChecks = (await pdfExtractor.extractText(storedPath)) || '';
        }
      } catch {
        // ignore
      }

      if (isExplicitBelegBundle && !cachedAi) {
        console.log(`[Fast-Track] Direct bundle indexing for "${originalname}" (skipping single-doc Ollama scan).`);
        extracted = {
          document_type: paymentChannel === 'kasse' ? 'RECEIPT' : 'PURCHASE_INVOICE',
          supplier_name: `Sammelmappe ${originalname}`,
          supplier_tax_id: '',
          invoice_number: originalname,
          invoice_date: new Date().toISOString().split('T')[0],
          currency: 'EUR',
          net_amount: 0,
          vat_rate_percent: 0,
          vat_amount: 0,
          total_amount: 0,
          confidence_score: 0.99,
          payment_method: paymentChannel === 'kasse' ? 'cash' : 'bank_transfer',
          bookings: [],
        };
      } else if (cachedAi) {
        extracted = { ...cachedAi.extracted };
      } else if (classification.category === 'BANK_STATEMENT' || paymentChannel === 'statement') {
        console.log(`[Fast-Track] Direct deterministic bank statement parsing for "${originalname}" via aiService.parseGermanBankStatement...`);
        let extractedBank: ExtractedInvoiceData | null = null;
        try {
          const pdfText = rawPdfTextForChecks || (await pdfExtractor.extractText(storedPath));
          if (pdfText && pdfText.trim().length > 30) {
            extractedBank = aiService.parseGermanBankStatement(pdfText, originalname, clientId);
          }
        } catch (parseErr) {
          console.warn('[Upload] Deterministic bank parse notice:', parseErr);
        }

        if (extractedBank && extractedBank.bookings && extractedBank.bookings.length > 0) {
          console.log(`[Fast-Track] ⚡ Parsed ${extractedBank.bookings.length} bank bookings deterministically for ${originalname} (Date: ${extractedBank.invoice_date})`);
          extracted = extractedBank;
        } else {
          // Fallback to bankStatementService if deterministic parse returned no bookings
          try {
            bankStmtResult = await bankStatementService.processBankStatement(storedPath, mimetype, docId);
          } catch (bsErr) {
            console.warn('[Upload] Bank statement processing error:', bsErr);
          }

          const stmtYear = bankStmtResult?.period_year;
          const stmtMonth = bankStmtResult?.period_month ? String(bankStmtResult.period_month).padStart(2, '0') : null;

          if (!stmtYear || !stmtMonth) {
            throw new Error(`Monat nicht erkannt für Kontoauszug "${originalname}". Bitte Dateinamen oder Monatsangabe prüfen.`);
          }

          const txBookings = ((bankStmtResult?.transactions || []) as any[])
            .map((tx: any) => {
              const amt = Number(tx.credit || tx.debit || 0);
              if (amt <= 0) return null;
              const isCredit = Number(tx.credit || 0) > 0;
              const desc = String(tx.description || bankStmtResult?.bank_name || 'Bankbuchung').trim();
              const suggested = skr03Mapper.suggestAccount(bankStmtResult?.bank_name || 'Bank', desc, 19);
              const txDateParts = String(tx.date || '').split('-');
              const bd = txDateParts.length === 3 ? `${txDateParts[2]}${txDateParts[1]}` : `28${stmtMonth}`;
              return {
                amount: amt,
                sh: isCredit ? ('S' as const) : ('H' as const),
                konto: '1200',
                gegenkonto: isCredit ? (suggested.code || '8400') : (suggested.code || '4900'),
                buCode: '',
                belegdatum: bd,
                belegfeld1: `BANK-${stmtYear}-${stmtMonth}`,
                buchungstext: desc.slice(0, 60),
                currency: bankStmtResult?.currency || 'EUR',
              };
            })
            .filter(Boolean) as BookingItem[];

          const totalSum = txBookings.reduce((s: number, b: any) => s + b.amount, 0);
          const lastDayDate = new Date(stmtYear, parseInt(stmtMonth, 10), 0);
          const lastDay = String(lastDayDate.getDate()).padStart(2, '0');
          extracted = {
            document_type: 'BANK_STATEMENT',
            supplier_name: `${bankStmtResult?.bank_name || 'Bank'} Kontoauszug (${bankStmtResult?.statement_period || `${stmtMonth}/${stmtYear}`})`,
            supplier_tax_id: '',
            invoice_number: bankStmtResult?.account_number || '',
            invoice_date: `${stmtYear}-${stmtMonth}-${lastDay}`,
            currency: 'EUR',
            net_amount: parseFloat(totalSum.toFixed(2)),
            vat_rate_percent: 0,
            vat_amount: 0,
            total_amount: parseFloat(totalSum.toFixed(2)),
            confidence_score: 0.99,
            skr03_account_code: '1200',
            bookings: txBookings,
          };
        }
        aiCacheService.set(checksum, originalname, extracted, []);
      } else {
        extracted = await aiService.processInvoice(storedPath, mimetype, clientId);
      }

      __lap('OCR + AI extraction done');

      // KASSENBUCH (list of cash entries, any layout): OCR reads -> rules parse the standard table ->
      // Qwen reads any other layout -> account/BU from cash_categories.json -> sum check. One booking per line.
      // A single receipt returns null and keeps the normal OCR + Qwen receipt extraction.
      if (paymentChannel === 'kasse') {
        try {
          const monthRaw = String(req.body.month || '').trim().toLowerCase();
          const monthNamesKb = ['januar','februar','märz','april','mai','juni','juli','august','september','oktober','november','dezember'];
          const monthNamesKbEn = ['january','february','march','april','may','june','july','august','september','october','november','december'];
          const selMonth =
            Number(monthRaw) ||
            (monthNamesKb.indexOf(monthRaw) + 1) ||
            (monthNamesKbEn.indexOf(monthRaw) + 1) ||
            undefined;
          const selYear = Number(req.body.year) || undefined;
          const kb = await kassenbuchService.extractFromDocument(storedPath, mimetype, originalname, {
            checksum,
            month: selMonth && selMonth >= 1 && selMonth <= 12 ? selMonth : undefined,
            year: selYear && selYear >= 2000 ? selYear : undefined,
          });
          if (kb) {
            extracted = kb;
          } else if (
            !/(?:kasse|kassen|bank).*(?:beleg|bericht)|belege/i.test(originalname) &&
            Number(extracted.total_amount || 0) === 0
          ) {
            extracted = await aiService.processInvoice(storedPath, mimetype, clientId);
          }
        } catch (kbErr) {
          console.warn('[Kassenbuch] extraction failed, falling back to receipt extraction:', kbErr);
        }
      }

      // Bankbelege / Kassebelege are BUNDLES of many Belege: the single date the AI picks for the whole PDF is
      // unreliable (e.g. 11/2024 for a July bundle). The month/year the user selected in the upload dialog is
      // authoritative for these drop zones, so the bundle is filed in the selected month.
      if (paymentChannel === 'bank' || paymentChannel === 'kasse') {
        const monthNames: Record<string, number> = {
          januar: 1, january: 1, jan: 1, februar: 2, february: 2, feb: 2, 'märz': 3, maerz: 3, march: 3, mar: 3,
          april: 4, apr: 4, mai: 5, may: 5, juni: 6, june: 6, jun: 6, juli: 7, july: 7, jul: 7, august: 8, aug: 8,
          september: 9, sep: 9, sept: 9, oktober: 10, october: 10, okt: 10, oct: 10, november: 11, nov: 11,
          dezember: 12, december: 12, dez: 12, dec: 12,
        };
        const mRaw = String(req.body.month || '').trim().toLowerCase();
        const selM = /^\d{1,2}$/.test(mRaw) ? parseInt(mRaw, 10) : monthNames[mRaw] || 0;
        const selY = parseInt(String(req.body.year || '').trim(), 10) || 0;
        if (selM >= 1 && selM <= 12 && selY >= 2000) {
          const ym = `${selY}-${String(selM).padStart(2, '0')}`;
          const isKbTable = Boolean((extracted as any)?.is_mobile_kassenbuch);
          if (isKbTable && !String(extracted.invoice_date || '').startsWith(ym)) {
            // A Kassenbuch states its own month on every line (Belegdatum). Filing it in another month would put
            // all bookings outside the DATEV Stapel period -> keep the Kassenbuch month and log the mismatch.
            console.warn(
              `[Kassenbuch] ${originalname}: Kassenbuch-Monat ${String(extracted.invoice_date || '').slice(0, 7)} ≠ gewählter Monat ${ym} -> Kassenbuch-Monat wird verwendet`
            );
          } else if (!String(extracted.invoice_date || '').startsWith(ym)) {
            console.log(
              `[Upload] ${originalname}: bundle date "${extracted.invoice_date || ''}" replaced by selected period ${ym} (${paymentChannel} drop zone)`
            );
            (extracted as any).ai_detected_invoice_date = extracted.invoice_date;
            extracted.invoice_date = `${ym}-01`;
          }
        }
      }
      // Enforce paymentChannel from dropzone (Kassebelege -> cash/1000, Bankbelege -> bank_transfer/1200)
      if (paymentChannel === 'kasse') {
        extracted.payment_method = 'cash';
        if (Array.isArray(extracted.bookings)) {
          extracted.bookings = extracted.bookings.map((b) => ({
            ...b,
            konto: b.konto === '1200' || !b.konto ? '1000' : b.konto,
          }));
        }
      } else if (paymentChannel === 'bank') {
        extracted.payment_method = extracted.payment_method || 'bank_transfer';
        if (Array.isArray(extracted.bookings)) {
          extracted.bookings = extracted.bookings.map((b) => ({
            ...b,
            konto: b.konto === '1000' || !b.konto ? '1200' : b.konto,
          }));
        }
      }

      // Ensure booking month (DDMM e.g. 3006 -> Month 06 June) refines invoice_date if needed
      const todayIsoStr = new Date().toISOString().split('T')[0];
      if (
        (!extracted.invoice_date || extracted.invoice_date === todayIsoStr) &&
        extracted.bookings &&
        extracted.bookings.length > 0 &&
        extracted.bookings[0].belegdatum &&
        /^\d{4}$/.test(extracted.bookings[0].belegdatum)
      ) {
        const bd = extracted.bookings[0].belegdatum;
        const dd = bd.slice(0, 2);
        const mm = bd.slice(2, 4);
        const mmNum = parseInt(mm, 10);
        if (mmNum >= 1 && mmNum <= 12) {
          const fnYearMatch = originalname.match(/(20\d{2})/);
          const fallbackYr = Number(req.body?.year) || (fnYearMatch ? Number(fnYearMatch[1]) : new Date().getFullYear());
          extracted.invoice_date = `${fallbackYr}-${mm}-${dd}`;
        }
      }

      // Step 4b: Multi-Bill Detection — one photo/PDF may contain several bills from DIFFERENT months.
      // Each bill becomes its own document record and is routed into its own Year/Month folder.
      let splitBills: any[] = [];
      if (cachedAi) {
        splitBills = cachedAi.splitBills || [];
      } else {
        if (
          classification.category !== 'BANK_STATEMENT' &&
          !bankStmtResult &&
          !(extracted as any)?.is_mobile_kassenbuch &&
          !/(?:kasse|kassen|bank).*(?:beleg|bericht)|kontoausz|1200[-_ ]?bank|belege/i.test(originalname)
        ) {
          try {
            splitBills = await aiService.extractMultipleBills(storedPath, mimetype, originalname, clientId);
          } catch (mbErr) {
            console.warn('[Upload] Multi-bill detection notice:', mbErr);
            splitBills = [];
          }
        }
        // Store the AI result so a re-upload of the identical file is instant
        aiCacheService.set(checksum, originalname, extracted, splitBills);
      }
      if ((extracted as any)?.is_mobile_kassenbuch) splitBills = [];

      // Offline CPU OCR Beleg Index (index the uploaded Beleg document directly with its resolved period)
      try {
        // A Kassenbuch table already has one booking per line (kassenbuchService) -> do NOT let the per-page
        // Beleg index overwrite those bookings (it read the list as receipts with amount 0).
        const isKassenbuchTable = Boolean((extracted as any)?.is_mobile_kassenbuch);
        if (classification.category !== 'BANK_STATEMENT' && !bankStmtResult && !isExplicitStatement && !isKassenbuchTable) {
          const hintYm = googleDriveService.resolveYearAndMonth(
            extracted?.invoice_date,
            originalname,
            req.body?.year,
            req.body?.month
          );
          // The client picked month + year in the app / portal -> file the Belege exactly there
          // The app / portal also puts the chosen period in front of the file name: "062026_Bankbelege_…"
          const namePeriod = /^(0[1-9]|1[0-2])(20\d{2})_/.exec(String(originalname || ''));
          const chosenYear = parseInt(String(req.body?.year || (namePeriod ? namePeriod[2] : '')), 10);
          const chosenMonth = parseInt(String(req.body?.month || (namePeriod ? namePeriod[1] : '')), 10);
          const hasChosenPeriod = chosenYear >= 2000 && chosenYear <= 2100 && chosenMonth >= 1 && chosenMonth <= 12;
          const idxRecords = await belegIndexService.indexDocumentFile(storedPath, mimetype, {
            clientId,
            year: hasChosenPeriod ? chosenYear : Number(hintYm.year) || new Date().getFullYear(),
            month: hasChosenPeriod ? chosenMonth : Number(hintYm.monthNum) || new Date().getMonth() + 1,
            filename: originalname,
            documentId: docId,
            checksum,
            trustGivenPeriod: hasChosenPeriod,
          });
          if (isExplicitBelegBundle && idxRecords.length > 0) {
            const validBookings: BookingItem[] = idxRecords
              .filter((r) => r.amount > 0)
              .map((r) => ({
                amount: r.amount,
                sh: r.type === 'QA24_SALE' ? ('S' as const) : ('H' as const),
                konto: paymentChannel === 'kasse' ? '1000' : '1200',
                gegenkonto: r.skr03Account || '4900',
                buCode: r.buCode || '',
                belegdatum: r.belegdatum,
                belegfeld1: (r.invoiceNo || r.vin || '').slice(0, 36),
                buchungstext: `${r.partner}${r.vin ? ' - ' + r.vin : ''}`.slice(0, 60),
                currency: 'EUR',
              }));
            const totalSum = Math.round(validBookings.reduce((s, b) => s + b.amount, 0) * 100) / 100;
            extracted.net_amount = totalSum;
            extracted.total_amount = totalSum;
            extracted.line_items_summary = idxRecords
              .map((r) => `${r.partner} (${r.amount.toFixed(2)} EUR${r.vin ? ', VIN ' + r.vin : ''})`)
              .join('; ');
            extracted.bookings = validBookings;
            aiCacheService.set(checksum, originalname, extracted, splitBills);
          }
        }
      } catch (idxErr) {
        console.warn('[Upload] Beleg index notice:', idxErr);
      }

      __lap('Beleg index done');
      // Only use the user-selected month/year as a fallback when the document itself has no readable date
      const reqYear = req.body.year;
      const reqMonth = req.body.month;

      // STEP 2 Requirement 3: Period / date mismatch or account holder != client name -> warning, ask before saving
      if (String(req.body.require_confirmation || '').toLowerCase() === 'true') {
        const warnings: string[] = [];
        const monthLookup: Record<string, number> = {
          januar: 1, january: 1, jan: 1, '1': 1, '01': 1,
          februar: 2, february: 2, feb: 2, '2': 2, '02': 2,
          märz: 3, maerz: 3, march: 3, mar: 3, '3': 3, '03': 3,
          april: 4, apr: 4, '4': 4, '04': 4,
          mai: 5, may: 5, '5': 5, '05': 5,
          juni: 6, june: 6, jun: 6, '6': 6, '06': 6,
          juli: 7, july: 7, jul: 7, '7': 7, '07': 7,
          august: 8, aug: 8, '8': 8, '08': 8,
          september: 9, sept: 9, sep: 9, '9': 9, '09': 9,
          oktober: 10, october: 10, okt: 10, oct: 10, '10': 10,
          november: 11, nov: 11, '11': 11,
          dezember: 12, december: 12, dez: 12, dec: 12, '12': 12,
        };
        const selMonthNum = monthLookup[String(reqMonth || '').trim().toLowerCase()] || 0;
        const selYearNum = parseInt(String(reqYear || '').trim(), 10) || 0;

        if (selMonthNum > 0 && selYearNum > 0) {
          // The user's drop zone is authoritative: Bankbelege / Kassebelege are never a Kontoauszug
          const isBelegSlot = paymentChannel === 'bank' || paymentChannel === 'kasse';
          const isStmt =
            paymentChannel === 'statement' ||
            (!isBelegSlot &&
              (classification.category === 'BANK_STATEMENT' || extracted.document_type === 'BANK_STATEMENT'));

          if (isStmt) {
            const ymMatch = String(extracted.invoice_date || '').match(/^(\d{4})-(\d{2})/);
            let detYear = ymMatch ? parseInt(ymMatch[1], 10) : 0;
            let detMonth = ymMatch ? parseInt(ymMatch[2], 10) : 0;
            if (Array.isArray(extracted.bookings) && extracted.bookings.length > 0) {
              const mCounts = new Map<number, number>();
              for (const b of extracted.bookings) {
                const bd = String(b.belegdatum || '');
                if (/^\d{4}$/.test(bd)) {
                  const mNum = parseInt(bd.slice(2, 4), 10);
                  if (mNum >= 1 && mNum <= 12) mCounts.set(mNum, (mCounts.get(mNum) || 0) + 1);
                }
              }
              let topM = 0;
              let topC = 0;
              for (const [mNum, cnt] of mCounts.entries()) {
                if (cnt > topC) {
                  topC = cnt;
                  topM = mNum;
                }
              }
              if (topM > 0) detMonth = topM;
            }
            if ((detMonth > 0 && detMonth !== selMonthNum) || (detYear >= 2015 && detYear !== selYearNum)) {
              warnings.push(
                `Kontoauszug-Zeitraum (${String(detMonth || '?').padStart(2, '0')}/${detYear || '?'}) stimmt nicht mit dem gewählten Zeitraum (${reqMonth} ${reqYear}) überein.`
              );
            }
          } else {
            // Check if most document dates don't match the selected month/year
            const detectedYms: Array<{ m: number; y: number }> = [];
            if (splitBills.length > 0) {
              for (const sb of splitBills) {
                const m = String(sb.invoice_date || '').match(/^(20\d{2})-(\d{2})/);
                if (m) detectedYms.push({ y: parseInt(m[1], 10), m: parseInt(m[2], 10) });
              }
            } else if (Array.isArray(extracted.bookings) && extracted.bookings.length > 0) {
              const docYrMatch = String(extracted.invoice_date || '').match(/^(20\d{2})/);
              const docYr = docYrMatch ? parseInt(docYrMatch[1], 10) : selYearNum;
              for (const b of extracted.bookings) {
                const bd = String(b.belegdatum || '');
                if (/^\d{4}$/.test(bd)) {
                  const mNum = parseInt(bd.slice(2, 4), 10);
                  if (mNum >= 1 && mNum <= 12) detectedYms.push({ y: docYr, m: mNum });
                }
              }
            } else if (extracted.invoice_date) {
              const m = String(extracted.invoice_date).match(/^(20\d{2})-(\d{2})/);
              if (m) detectedYms.push({ y: parseInt(m[1], 10), m: parseInt(m[2], 10) });
            }
            // Bankbelege / Kassebelege bundles are filed in the SELECTED month (see upload override above);
            // their single AI date is unreliable, so no "Belegdaten" period warning for these drop zones.
            if (detectedYms.length > 0 && !isExplicitBelegBundle) {
              const mismatchCount = detectedYms.filter((d) => d.m !== selMonthNum || (d.y >= 2015 && d.y !== selYearNum)).length;
              if (mismatchCount > detectedYms.length / 2) {
                const sample = detectedYms.find((d) => d.m !== selMonthNum || d.y !== selYearNum);
                warnings.push(
                  `Die meisten Belegdaten (${mismatchCount} von ${detectedYms.length}, z.B. ${sample ? `${String(sample.m).padStart(2, '0')}/${sample.y}` : ''}) stimmen nicht mit dem gewählten Zeitraum (${reqMonth} ${reqYear}) überein.`
                );
              }
            }
          }
        }

        // Account holder != client name check
        const checkText = `${originalname}\n${(rawPdfTextForChecks || '').slice(0, 3500)}\n${extracted.supplier_name || ''}`;
        if (clientRulesService.isForeignClient(clientId, checkText)) {
          warnings.push(
            `Kontoinhaber / Mandantenname im Dokument "${originalname}" stimmt nicht mit dem gewählten Mandanten (${clientName}) überein.`
          );
        } else if (
          paymentChannel === 'statement' ||
          (paymentChannel !== 'bank' && paymentChannel !== 'kasse' && extracted.document_type === 'BANK_STATEMENT')
        ) {
          const settings = clientRulesService.getClientSettings(clientId);
          const rawClientClean = String(clientName || '')
            .replace(/^[A-Z0-9-]+_/, '')
            .replace(/\b(GmbH|UG|AG|e\.K\.|i\.Gr\.)\b/gi, '')
            .trim();
          const validTokens = [
            rawClientClean,
            ...rawClientClean.split(/\s+/),
            settings.company_name || '',
            ...(settings.own_issuer_keywords || []),
            ...(settings.owners || []),
          ]
            .map((t) => t.toLowerCase().trim())
            .filter((t) => t.length >= 3);

          const explicitHolderMatch = (rawPdfTextForChecks || '').match(/Kontoinhaber\s*[:.]?\s*([^\r\n]{3,60})/i);
          if (explicitHolderMatch) {
            const holderLine = explicitHolderMatch[1].trim();
            const holderLower = holderLine.toLowerCase();
            if (validTokens.length > 0 && !validTokens.some((tok) => holderLower.includes(tok))) {
              warnings.push(
                `Kontoinhaber "${holderLine}" stimmt nicht mit dem Mandantennamen "${rawClientClean || clientName}" überein.`
              );
            }
          } else if (rawPdfTextForChecks && rawPdfTextForChecks.trim().length > 100 && validTokens.length > 0) {
            const pdfLower = rawPdfTextForChecks.toLowerCase();
            if (!validTokens.some((tok) => pdfLower.includes(tok))) {
              warnings.push(
                `Der Mandantenname "${rawClientClean || clientName}" wurde auf dem Kontoauszug "${originalname}" nicht als Kontoinhaber gefunden.`
              );
            }
          }
        }

        if (warnings.length > 0) {
          dbService.delete(docId);
          try {
            if (storedPath && fs.existsSync(storedPath)) fs.unlinkSync(storedPath);
          } catch {
            // ignore
          }
          return res.status(200).json({
            requires_confirmation: true,
            warnings,
            filename: originalname,
          });
        }
      }

      /**
       * Steps 5 + 6 for ONE bill: resolve Year/Month, validate, duplicate-check, generate SKR03 CSVs,
       * store into the local Vault and sync to Google Drive.
       */
      const routeFinancialDocument = (
        targetDocId: string,
        baseRecord: DocumentRecord,
        ext: any,
        excludeIds: string[],
        checksumForDupCheck?: string
      ) => {
        const { year, monthNum, monthFolder } = googleDriveService.resolveYearAndMonth(
          ext.invoice_date,
          baseRecord.split_total && baseRecord.split_total > 1 ? undefined : originalname,
          reqYear,
          reqMonth
        );
        console.log(
          `[Step 5/6 - Transaction Identify] Type: ${ext.document_type} | Supplier: "${ext.supplier_name}" | Invoice#: "${ext.invoice_number}" | Date: "${ext.invoice_date}" -> Target Folder: ${year}/${monthFolder} (Month ${monthNum}) | Total: ${ext.total_amount} ${ext.currency}`
        );
        console.log(
          `[Step 6/6 - SKR03 Account Suggest] Suggested SKR03 Account: ${ext.skr03_account_code} | Generating SKR03 CSV into 01_Financial Accounting – FiBu/${year}/${monthFolder}/00_CSV...`
        );

        const { issues: mathIssues, status: mathStatus } = validationService.validate(ext);

        // Duplicate detection only against the SAME client's documents (excluding sibling bills of this upload)
        const existingDocs = dbService.getAll();
        const sameClientDocs = existingDocs.filter(
          (d) => !excludeIds.includes(d.id) && (d.client_id || 'user_client_1') === clientId
        );
        let { duplicateIssues, duplicateOfId, isDuplicate } = validationService.checkDuplicates(
          ext,
          targetDocId,
          sameClientDocs,
          checksumForDupCheck
        );

        // Bank statements: every month's statement of one account carries the same account / customer number,
        // which the invoice-number rule reads as "same invoice". For statements only the identical file is a duplicate.
        const isStatementUpload =
          baseRecord.paymentChannel === 'statement' || String(ext?.document_type || '').toUpperCase() === 'BANK_STATEMENT';
        if (isDuplicate && isStatementUpload && !duplicateIssues.some((i) => i.field === 'duplicate_file')) {
          console.log(`[Duplicate] "${originalname}": statement number matches another month's statement -> not a duplicate`);
          duplicateIssues = [];
          duplicateOfId = undefined;
          isDuplicate = false;
        }

        // The SAME file uploaded again into ANOTHER month (wrong month picked before): this is a re-filing,
        // not a duplicate – the Belege move to the month chosen now. A duplicate is only a copy in the same month.
        if (isDuplicate && checksumForDupCheck) {
          const origDup = duplicateOfId ? sameClientDocs.find((d) => d.id === duplicateOfId) : undefined;
          const sameFile = sameClientDocs.filter(
            (d) => d.id !== targetDocId && d.file_checksum === checksumForDupCheck && d.processing_status !== 'failed'
          );
          const periodOfDoc = (d: DocumentRecord) => {
            const m = String(d.relative_path || '').replace(/\\/g, '/').match(/\/(20\d{2})\/(\d{2})\//);
            return m ? `${m[1]}-${m[2]}` : '';
          };
          const target = `${year}-${String(monthNum).padStart(2, '0')}`;
          const dupIsSameFile = Boolean(origDup && origDup.file_checksum === checksumForDupCheck);
          // a real duplicate: the same file already sits in this month as the same kind (statement / bank / cash)
          const sameKind = (d: DocumentRecord) => (d.paymentChannel || '') === (baseRecord.paymentChannel || '');
          const alreadyHere = sameFile.some((d) => periodOfDoc(d) === target && sameKind(d));
          if (dupIsSameFile && sameFile.length > 0 && !alreadyHere) {
            console.log(
              `[Duplicate] "${originalname}" was uploaded before into ${[...new Set(sameFile.map(periodOfDoc))].join(', ')} -> re-filed into ${target}, not a duplicate`
            );
            duplicateIssues = [];
            duplicateOfId = undefined;
            isDuplicate = false;
            // the earlier copies now point to this upload, so the file shows only in the month chosen now
            // (only the record is marked; the original files stay untouched)
            for (const old of sameFile) {
              if (!old.is_duplicate) dbService.update(old.id, { is_duplicate: true, duplicate_of_id: targetDocId } as any);
            }
          }
        }

        const allIssues = [...duplicateIssues, ...mathIssues];
        const hasErrors = allIssues.some((i) => i.severity === 'ERROR');
        const finalStatus = isDuplicate || hasErrors ? 'NEEDS_ATTENTION' : mathStatus;

        const docWithExtracted: DocumentRecord = {
          ...baseRecord,
          id: targetDocId,
          status: finalStatus,
          extracted_data: ext,
          validation_issues: allIssues,
          is_duplicate: isDuplicate,
          duplicate_of_id: duplicateOfId,
        };

        let generatedCsvFileName = '';
        let monthlyCsvFileName = '';
        let reviewReport: ReviewReport | null = null;
        const driveTargetFolder = `01_Financial Accounting – FiBu/${year}/${monthFolder}`;
        let finalStoredPath = baseRecord.file_path;
        let finalRelativeFolder = baseRecord.relative_path;

        try {
          const others = existingDocs.filter((d) => d.id !== targetDocId);
          const allDocsWithCurrent = [...others, docWithExtracted];
          const csvData = exportService.generateDocumentAndMonthlySKR03Csv(docWithExtracted, allDocsWithCurrent, year, monthNum);
          reviewReport = csvData.reviewReport;
          ext.review_blocked = reviewReport.blocked;
          ext.review_open_issues = reviewReport.open_critical + reviewReport.open_warnings;
          generatedCsvFileName = csvData.buchungenCsvFileName;
          monthlyCsvFileName = reviewReport.blocked
            ? ''
            : `${csvData.buchungenCsvFileName}, ${csvData.personenkontenCsvFileName}, ${csvData.sachkontenCsvFileName}`;

          ext.skr03_csv_file = csvData.buchungenCsvFileName;
          ext.monthly_csv_file = monthlyCsvFileName;
          ext.target_year = year;
          ext.target_month = monthFolder;
          ext.target_folder = driveTargetFolder;

          const vaultResult = clientFolderService.storeFinancialAccountingByYearMonth({
            clientId,
            clientName,
            currentStoredPath: storedPath,
            originalFilename: baseRecord.original_filename,
            year,
            monthFolder,
            singleCsvContent: csvData.singleCsvContent,
            singleCsvFileName: csvData.singleCsvFileName,
            singleXlsxContent: csvData.singleXlsxContent,
            singleXlsxFileName: csvData.singleXlsxFileName,
            monthlyCsvContent: csvData.monthlyCsvContent,
            monthlyCsvFileName: csvData.monthlyCsvFileName,
            monthlyXlsxContent: csvData.monthlyXlsxContent,
            monthlyXlsxFileName: csvData.monthlyXlsxFileName,
            buchungenCsvContent: csvData.buchungenCsvContent,
            buchungenCsvFileName: csvData.buchungenCsvFileName,
            personenkontenCsvContent: csvData.personenkontenCsvContent,
            personenkontenCsvFileName: csvData.personenkontenCsvFileName,
            sachkontenCsvContent: csvData.sachkontenCsvContent,
            sachkontenCsvFileName: csvData.sachkontenCsvFileName,
          });
          finalStoredPath = vaultResult.storedPath;
          finalRelativeFolder = vaultResult.relativePath;

          googleDriveService.syncFinancialAccountingWithCsv({
            sourceFilePath: vaultResult.storedPath,
            originalFilename: baseRecord.original_filename,
            clientName,
            year,
            monthFolder,
            singleCsvContent: csvData.singleCsvContent,
            singleCsvFileName: csvData.singleCsvFileName,
            singleXlsxContent: csvData.singleXlsxContent,
            singleXlsxFileName: csvData.singleXlsxFileName,
            monthlyCsvContent: csvData.monthlyCsvContent,
            monthlyCsvFileName: csvData.monthlyCsvFileName,
            monthlyXlsxContent: csvData.monthlyXlsxContent,
            monthlyXlsxFileName: csvData.monthlyXlsxFileName,
            buchungenCsvContent: csvData.buchungenCsvContent,
            buchungenCsvFileName: csvData.buchungenCsvFileName,
            personenkontenCsvContent: csvData.personenkontenCsvContent,
            personenkontenCsvFileName: csvData.personenkontenCsvFileName,
            sachkontenCsvContent: csvData.sachkontenCsvContent,
            sachkontenCsvFileName: csvData.sachkontenCsvFileName,
          });
        } catch (csvSyncErr) {
          console.warn('[AI Pipeline] Error generating/routing SKR03 CSV by Year/Month:', csvSyncErr);
        }

        const splitInfo =
          baseRecord.split_total && baseRecord.split_total > 1
            ? `Beleg ${baseRecord.split_index}/${baseRecord.split_total} aus Sammelupload "${originalname}" • `
            : '';
        const reviewInfo = reviewReport?.blocked
          ? ` • ⚠️ DATEV-Export gesperrt: ${reviewReport.block_reasons.join('; ')}`
          : '';
        const skr03Note = `${splitInfo}SKR03 [${ext.skr03_account_code || '4900'}] • ${ext.bookings?.length || 1} Buchung(en) • Gespeichert in 01_Financial Accounting – FiBu/${year}/${monthFolder}${generatedCsvFileName ? ` (+ 00_CSV/${generatedCsvFileName})` : ''}${reviewInfo}`;
        const combinedNotes = notes ? `${notes} | ${skr03Note}` : skr03Note;
        const statusAfterReview = reviewReport?.blocked && finalStatus !== 'NEEDS_ATTENTION' ? 'NEEDS_ATTENTION' : finalStatus;

        const updated =
          dbService.update(targetDocId, {
            status: statusAfterReview,
            extracted_data: ext,
            validation_issues: allIssues,
            is_duplicate: isDuplicate,
            duplicate_of_id: duplicateOfId,
            file_path: finalStoredPath,
            relative_path: finalRelativeFolder,
            staff_notes: combinedNotes,
            parent_document_id: baseRecord.parent_document_id,
            split_group_id: baseRecord.split_group_id,
            split_index: baseRecord.split_index,
            split_total: baseRecord.split_total,
            original_filename: baseRecord.original_filename,
          }) || docWithExtracted;

        return {
          updated,
          isDuplicate,
          year,
          monthFolder,
          driveTargetFolder,
          finalRelativeFolder,
          generatedCsvFileName,
          monthlyCsvFileName,
          ext,
          reviewReport,
        };
      };

      console.log(`=============================================================\n`);

      // ---------- A) MULTI-BILL UPLOAD: keep ONE original PDF record, merge all bills into bookings[] ----------
      if (splitBills.length >= 2) {
        const total = splitBills.length;
        const mergedBookings = splitBills.flatMap((bill) => {
          if (Array.isArray(bill.bookings) && bill.bookings.length > 0) {
            return bill.bookings;
          }
          const amt = Number(bill.total_amount) || 0;
          if (amt <= 0) return [];
          return [{
            amount: amt,
            sh: (bill.document_type === 'SALES_INVOICE' ? 'S' : 'H') as 'S' | 'H',
            konto: bill.payment_method === 'bank_transfer' ? '1200' : (bill.payment_method === 'cash' || /kasse/i.test(originalname) ? '1000' : '1200'),
            gegenkonto: bill.skr03_account_code || '4900',
            buCode: bill.vat_rate_percent === 19 ? '9' : bill.vat_rate_percent === 7 ? '8' : '',
            belegdatum: exportService.parseBelegdatum(bill.invoice_date),
            belegfeld1: bill.invoice_number || '',
            buchungstext: bill.supplier_name || originalname,
            currency: bill.currency || 'EUR',
          }];
        });

        // Pick majority valid year-month across bills (ignore OCR outlier years < 2020)
        const ymCounts = new Map<string, { count: number; date: string }>();
        for (const bill of splitBills) {
          const dStr = String(bill.invoice_date || '');
          const m = dStr.match(/^(20[2-3]\d)-(\d{2})-/);
          if (m) {
            const key = `${m[1]}-${m[2]}`;
            const cur = ymCounts.get(key) || { count: 0, date: dStr };
            cur.count += 1;
            ymCounts.set(key, cur);
          }
        }
        let bestDate = extracted.invoice_date;
        let bestCount = -1;
        for (const entry of ymCounts.values()) {
          if (entry.count > bestCount) {
            bestCount = entry.count;
            bestDate = entry.date;
          }
        }

        const totalSum = parseFloat(splitBills.reduce((s, b) => s + (Number(b.total_amount) || 0), 0).toFixed(2));
        const netSum = parseFloat(splitBills.reduce((s, b) => s + (Number(b.net_amount) || 0), 0).toFixed(2));
        const vatSum = parseFloat((totalSum - netSum).toFixed(2));

        extracted.bookings = mergedBookings;
        extracted.total_amount = totalSum || extracted.total_amount;
        extracted.net_amount = netSum || extracted.net_amount;
        extracted.vat_amount = vatSum >= 0 ? vatSum : extracted.vat_amount;
        if (bestDate) extracted.invoice_date = bestDate;
        extracted.supplier_name = extracted.supplier_name || `${splitBills[0]?.supplier_name || originalname} (+${total - 1} weitere)`;
        extracted.line_items_summary = `${total} Belege in "${originalname}" (${mergedBookings.length} Buchungen)`;
        console.log(`[Multi-Bill AI] "${originalname}" -> ${total} bills merged into 1 document (${bestDate}), ${mergedBookings.length} bookings`);
      }

      // ---------- B) SINGLE-BILL UPLOAD (normal flow) ----------
      __lap('start CSV export');
      const single = routeFinancialDocument(docId, newDoc, extracted, [docId], checksum);
      __lap('CSV export done (TOTAL)');
      const { updated, isDuplicate, year, monthFolder, driveTargetFolder, finalRelativeFolder, generatedCsvFileName, monthlyCsvFileName, reviewReport } = single;

      // TASK F: Re-index client belegs & schedule background Review Gate recalc (or mark after_lock if locked)
      try {
        await belegIndexService.ensureClientIndexed(clientId, dbService.getAll());
        const docYm = googleDriveService.resolveYearAndMonth(extracted?.invoice_date, originalname, reqYear, reqMonth);
        const docYear = Number(docYm.year) || new Date().getFullYear();
        const docMonthNum = Number(docYm.monthNum) || (new Date().getMonth() + 1);
        const isMonthLocked = monthLockService.isLocked(clientId, docYear, docMonthNum);
        dbService.update(docId, {
          processing_status: 'read',
          processing_error: null,
          ...(isMonthLocked ? { after_lock: true } : {}),
        });
        if (isMonthLocked) {
          console.log(`[Upload Processing] ${docId}: processing -> read -> after_lock (${clientId}|${docYear}|${docMonthNum} locked)`);
        } else {
          const gateKey = `${clientId}|${docYear}|${docMonthNum}`;
          monthGateCache.delete(gateKey);
          scheduleMonthGate(gateKey, true);
          console.log(`[Upload Processing] ${docId}: processing -> read -> month gate scheduled (${gateKey})`);
        }
      } catch (postErr: any) {
        console.warn(`[Upload Processing] ${docId} post-index/gate warning:`, postErr?.message || postErr);
      }

      // NOTE: Qwen review advice is NOT started automatically anymore. Running the text model in the
      // background while the next PDF is being vision-scanned forced the GPU to swap models
      // (qwen ⇄ minicpm-v) and caused HeadersTimeout errors + very slow uploads.
      // Advice is generated on demand via the "Ask Qwen AI Advice" button (/api/review/ai-advice).
      void reviewReport;

      return res.status(201).json({
        message: isDuplicate
          ? 'Dokument verarbeitet — ACHTUNG: Möglicher Belegdoppelgänger erkannt!'
          : reviewReport?.blocked
            ? `Document processed — DATEV CSV blocked until ${reviewReport.open_critical} review item(s) are confirmed`
            : `Document processed via OCR & AI -> SKR03 CSV saved in ${driveTargetFolder}`,
        document: updated,
        is_duplicate: isDuplicate,
        // where the identical earlier upload sits, so the client portal can say "already uploaded for 12/2024"
        duplicate_of: (() => {
          const origId = isDuplicate ? String(updated?.duplicate_of_id || '') : '';
          const orig = origId ? dbService.getById(origId) : undefined;
          if (!orig) return null;
          const ym = String(orig.relative_path || '').replace(/\\/g, '/').match(/\/(20\d{2})\/(\d{2})\//);
          return { id: orig.id, filename: orig.original_filename, year: ym ? Number(ym[1]) : null, month: ym ? Number(ym[2]) : null };
        })(),
        relative_folder: finalRelativeFolder,
        review_report: reviewReport,
        pipeline_summary: {
          step1_upload: originalname,
          step2_document_type: extracted.document_type || classification.category,
          step3_ocr: 'Completed',
          step4_ollama_extraction: {
            supplier_name: extracted.supplier_name,
            invoice_number: extracted.invoice_number,
            invoice_date: extracted.invoice_date,
            total_amount: extracted.total_amount,
            currency: extracted.currency,
          },
          step5_transaction_identified: {
            bookings_count: extracted.bookings?.length || 1,
            payment_method: extracted.payment_method,
          },
          step6_skr03_and_csv: {
            skr03_account_code: extracted.skr03_account_code,
            target_year: year,
            target_month: monthFolder,
            target_folder: `${clientName}/Financial Accounting/${year}/${monthFolder}`,
            skr03_csv_file: generatedCsvFileName,
            monthly_batch_csv_file: monthlyCsvFileName,
          },
        },
      });
    } catch (aiError: any) {
      console.error('AI processing error:', aiError);
      const failed = dbService.update(docId, {
        status: 'NEEDS_ATTENTION',
        processing_status: 'failed',
        processing_error: String(aiError?.message || 'unreadable scan').slice(0, 160),
        staff_notes: `AI Fehler: ${aiError?.message || 'Unbekannter Fehler'}`,
      });
      console.log(`[Upload Processing] ${docId}: processing -> failed (${aiError?.message || 'unknown'})`);
      return res.status(201).json({
        message: 'Upload gespeichert, manuelle Prüfung erforderlich.',
        document: failed,
      });
    }
    };

    if (runInBackground) {
      const queued =
        dbService.update(docId, { processing_status: 'processing', processing_error: null }) || newDoc;
      console.log(
        `[Upload Background] ${docId}: "${originalname}" (${(size / 1024 / 1024).toFixed(1)} MB) saved -> reading in background`
      );
      const logRes = {
        statusCode: 200,
        status(code: number) {
          this.statusCode = code;
          return this;
        },
        json(body: any) {
          console.log(
            `[Upload Background] ${docId}: finished (${this.statusCode}) ${String(body?.message || body?.error || '').slice(0, 160)}`
          );
          return this;
        },
        setHeader() {
          return this;
        },
        send() {
          return this;
        },
      };
      uploadBackgroundQueue = uploadBackgroundQueue
        .then(() => runPipeline(logRes))
        .catch((bgErr: any) => {
          console.error(`[Upload Background] ${docId}: failed`, bgErr);
          dbService.update(docId, {
            status: 'NEEDS_ATTENTION',
            processing_status: 'failed',
            processing_error: String(bgErr?.message || 'background processing failed').slice(0, 160),
          });
        });
      return res.status(201).json({
        message: 'Upload gespeichert – die Belege werden im Hintergrund gelesen. / Saved – the receipts are being read in the background.',
        document: queued,
        processing: true,
        relative_folder: relativePath,
      });
    }

    return await runPipeline(res);
  } catch (err: any) {
    console.error('Upload error:', err);
    return res.status(500).json({ error: err?.message || 'Serverfehler beim Upload.' });
  }
});

// --- CLIENT FOLDER STRUCTURE ENDPOINTS (Shared with me > _INBOX > 01_Clients) ---
// GET /api/storage/clients - List all client folder names in 01_Clients
// Which admin (tenant) a client folder in 01_Clients belongs to; unknown folders -> main admin.
/** Folder name -> client user id (for the staff check). */
async function folderClientMap(): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const map: Record<string, string> = (clientFolderService as any).clientIdToFolderName || {};
  for (const [id, folder] of Object.entries(map)) out.set(String(folder), String(id));
  try {
    const r = await pool.query(`SELECT id, name, COALESCE(client_number, '') AS client_number FROM users WHERE role = 'CLIENT'`);
    for (const u of r.rows) {
      const clean = clientFolderService.sanitizeFolderName(String(u.name || ''));
      const num = String(u.client_number || '').trim();
      const folder = num && !clean.startsWith(`${num}_`) ? `${num}_${clean}` : clean;
      if (folder && !out.has(folder)) out.set(folder, String(u.id));
    }
  } catch {
    // DB not reachable: only the saved folder map is used
  }
  return out;
}

async function folderTenantMap(): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>();
  const map: Record<string, string> = (clientFolderService as any).clientIdToFolderName || {};
  for (const [id, folder] of Object.entries(map)) out.set(String(folder), tenantService.tenantOfClient(id));
  try {
    const r = await pool.query(`SELECT id, name, COALESCE(client_number, '') AS client_number FROM users WHERE role = 'CLIENT'`);
    for (const u of r.rows) {
      const clean = clientFolderService.sanitizeFolderName(String(u.name || ''));
      const num = String(u.client_number || '').trim();
      const folder = num && !clean.startsWith(`${num}_`) ? `${num}_${clean}` : clean;
      if (folder && !out.has(folder)) out.set(folder, tenantService.tenantOfClient(String(u.id)));
    }
  } catch {
    // DB not reachable: only the saved folder map is used
  }
  return out;
}

function clientFolderOfPath(relPath: string): string | null {
  const parts = relPath.replace(/\\/g, '/').split('/').filter(Boolean);
  const i = parts.findIndex((p) => p === '01_Clients');
  return i >= 0 && parts[i + 1] ? parts[i + 1] : null;
}

app.get('/api/storage/clients', async (req: AuthenticatedRequest, res) => {
  try {
    let clients = clientFolderService.listAllClients();
    const tenantId = requestTenant(req);
    if (tenantId) {
      const owners = await folderTenantMap();
      const main = tenantService.defaultTenant();
      clients = clients.filter((f) => (owners.has(f) ? owners.get(f) : main) === tenantId);
    }
    if (req.user?.role === 'STAFF') {
      const byFolder = await folderClientMap();
      clients = clients.filter((f) => {
        const cid = byFolder.get(f);
        return Boolean(cid && canAccessClient(req, cid));
      });
    }
    res.json(clients);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/storage/inbox-tree - Return complete Shared with me > _INBOX > 01_Clients folder tree
app.get('/api/storage/inbox-tree', async (req: AuthenticatedRequest, res) => {
  try {
    const clientId = req.query.client_id as string | undefined;
    // the whole tree (all clients) only for the main admin's team; others name their client
    const treeTenant = requestTenant(req);
    if (!clientId && treeTenant && (treeTenant !== tenantService.defaultTenant() || req.user?.role === 'STAFF')) {
      return res.status(400).json({ error: 'client_id is required.' });
    }
    if (clientId && clientId.startsWith('user_')) {
      const uRes = await pool.query('SELECT name, client_number FROM users WHERE id = $1 LIMIT 1', [clientId]).catch(() => null);
      if (uRes && uRes.rows.length > 0 && uRes.rows[0].name) {
        clientFolderService.registerClientName(clientId, uRes.rows[0].name, uRes.rows[0].client_number);
      }
    }
    const tree = clientFolderService.getInboxFolderTree(clientId);
    res.json(tree);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/storage/clients/:clientId/tree - Return folder tree for client
app.get('/api/storage/clients/:clientId/tree', async (req: AuthenticatedRequest, res) => {
  try {
    const clientId = String(req.params.clientId);
    if (!canAccessClient(req, clientId)) {
      return res.status(403).json({ error: 'Zugriff verweigert (Client isolation).' });
    }
    if (clientId.startsWith('user_')) {
      const uRes = await pool.query('SELECT name, client_number FROM users WHERE id = $1 LIMIT 1', [clientId]).catch(() => null);
      if (uRes && uRes.rows.length > 0 && uRes.rows[0].name) {
        clientFolderService.registerClientName(clientId, uRes.rows[0].name, uRes.rows[0].client_number);
      }
    }
    if (req.query.full === 'true') {
      const fullTree = clientFolderService.getInboxFolderTree(clientId);
      return res.json(fullTree);
    }
    const tree = clientFolderService.getClientFolderTree(clientId);
    return res.json(tree);
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// GET /api/storage/download - Serve/download any file inside storage/vault (PDF, Image, CSV, XLSX)
app.get('/api/storage/download', async (req: AuthenticatedRequest, res) => {
  try {
    const relPath = String(req.query.relPath || '').trim();
    if (!relPath) {
      return res.status(400).json({ error: 'relPath query parameter is required.' });
    }
    if (req.user?.role === 'CLIENT') {
      const ownFolder = clientFolderService.resolveClientFolderName(req.user.id);
      if (!ownFolder || !relPath.replace(/\\/g, '/').includes(ownFolder)) {
        return res.status(403).json({ error: 'Zugriff verweigert: fremder Mandantenordner.' });
      }
    }
    const dlTenant = requestTenant(req);
    if (dlTenant) {
      const folder = clientFolderOfPath(relPath);
      if (folder) {
        const owners = await folderTenantMap();
        const owner = owners.has(folder) ? owners.get(folder) : tenantService.defaultTenant();
        if (owner !== dlTenant) return res.status(403).json({ error: 'Zugriff verweigert: fremder Mandantenordner.' });
      }
      if (req.user?.role === 'STAFF') {
        // staff: only files in the folder of an assigned client
        const cid = folder ? (await folderClientMap()).get(folder) : undefined;
        if (!cid || !canAccessClient(req, cid)) return res.status(403).json({ error: 'Zugriff verweigert: Mandant nicht zugewiesen.' });
      }
    }
    const vaultRoot = clientFolderService.getVaultRootDir();
    const targetPath = path.resolve(vaultRoot, relPath);
    if (!targetPath.startsWith(vaultRoot) || !fs.existsSync(targetPath) || fs.statSync(targetPath).isDirectory()) {
      return res.status(404).json({ error: 'Datei nicht gefunden.' });
    }
    const ext = path.extname(targetPath).toLowerCase();
    const fileName = path.basename(targetPath);
    if (ext === '.pdf') {
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="${fileName}"`);
    } else if (ext === '.csv') {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    } else if (ext === '.xlsx') {
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    }
    return res.sendFile(targetPath);
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

const isFiBuDoc = (d: DocumentRecord): boolean =>
  d.category === '01_FiBu' ||
  Boolean(d.extracted_data?.skr03_account_code) ||
  d.extracted_data?.document_type === 'BANK_STATEMENT';

const isBankStmtDoc = (d: DocumentRecord): boolean =>
  d.extracted_data?.document_type === 'BANK_STATEMENT' ||
  /kontoauszug|1200[-_ ]?bank|bank[-_]\d+/i.test(d.original_filename || '');

const belegMatchesDoc = (mb: any, d: DocumentRecord): boolean => {
  if (!mb) return false;
  if (mb.document_id && mb.document_id === d.id) return true;
  if (mb.source_checksum && d.file_checksum && mb.source_checksum === d.file_checksum) return true;
  if (
    mb.source_file &&
    d.original_filename &&
    String(mb.source_file).toLowerCase().trim() === d.original_filename.toLowerCase().trim()
  ) {
    return true;
  }
  return false;
};

/**
 * SPEED: GET /api/documents is polled every 8 s by the frontend. Before, every poll re-ran the full DATEV export
 * for EVERY month (~1 s each), which kept the Node thread 100% busy and made uploads crawl.
 * The month review result is now cached and only recomputed when one of its input files changed
 * (database, Beleg index, review resolutions, month locks, client rules, exports folder).
 */
const monthGateCache = new Map<string, { sig: string; data: ReturnType<typeof buildReviewReportForScope> | null }>();
const monthGateInputSignature = (): string => {
  const parts: string[] = [];
  const addMtime = (f: string) => {
    try {
      parts.push(`${f}:${fs.statSync(f).mtimeMs}`);
    } catch {
      parts.push(`${f}:-`);
    }
  };
  const storageDir = getStorageDir();
  for (const f of ['database.json', 'beleg_index.json', 'review_resolutions.json', 'month_locks.json']) {
    addMtime(path.join(storageDir, f));
  }
  // NOTE: the exports folder is NOT part of the signature any more — every export writes new CSVs there,
  // so its mtime changed constantly and the cache never hit (export storm on every poll).
  const rulesDirs = [
    path.join(storageDir, 'rules'),
    path.resolve(process.cwd(), 'storage/rules'),
    path.resolve(process.cwd(), '../storage/rules'),
  ];
  for (const dir of rulesDirs) {
    try {
      if (!fs.existsSync(dir)) continue;
      for (const f of fs.readdirSync(dir)) addMtime(path.join(dir, f));
    } catch {
      // ignore
    }
  }
  return parts.join('|');
};

// SPEED / LOGIN FIX: the document list used to compute the review gate of EVERY client-month synchronously
// (one full export each, 15-170 s for some clients). After every server restart (cold cache) that blocked the
// single Node thread for many minutes, so login timed out ("signal is aborted") and lists kept loading.
// Now: cached (even slightly stale) gate data is served at once and missing/stale months are recomputed in the
// background, one at a time, with pauses so other requests (login, lists) get through in between.
// FINTAX_SYNC_MONTH_GATE=true restores the old blocking behaviour.
const monthGateQueue: string[] = [];
const monthGateQueued = new Set<string>();
let monthGateWorkerBusy = false;
const runMonthGateWorker = (): void => {
  if (monthGateWorkerBusy) return;
  const next = monthGateQueue.shift();
  if (!next) return;
  monthGateWorkerBusy = true;
  setTimeout(() => {
    try {
      const [cid, y, m] = next.split('|');
      const sig = monthGateInputSignature();
      const cached = monthGateCache.get(next);
      if (!cached || cached.sig !== sig) {
        let data: ReturnType<typeof buildReviewReportForScope> | null = null;
        try {
          data = buildReviewReportForScope(cid, Number(y), Number(m));
        } catch {
          data = null;
        }
        monthGateCache.set(next, { sig, data });
      }
    } finally {
      monthGateQueued.delete(next);
      monthGateWorkerBusy = false;
      setTimeout(runMonthGateWorker, 300);
    }
  }, 300);
};
const scheduleMonthGate = (scopeKey: string, priority: boolean): void => {
  if (monthGateQueued.has(scopeKey)) {
    if (priority) {
      const idx = monthGateQueue.indexOf(scopeKey);
      if (idx > 0) {
        monthGateQueue.splice(idx, 1);
        monthGateQueue.unshift(scopeKey);
      }
    }
    return;
  }
  monthGateQueued.add(scopeKey);
  if (priority) monthGateQueue.unshift(scopeKey);
  else monthGateQueue.push(scopeKey);
  runMonthGateWorker();
};

const enrichDocumentsWithMonthGate = (
  docs: DocumentRecord[],
  _allDocs: DocumentRecord[],
  priority = false
): DocumentRecord[] => {
  const scopeCache = new Map<string, ReturnType<typeof buildReviewReportForScope> | null>();
  const inputSig = monthGateInputSignature();
  const syncGate = process.env.FINTAX_SYNC_MONTH_GATE === 'true';

  return docs.map((d) => {
    if (!isFiBuDoc(d)) return d;

    const clientId = d.client_id || 'user_client_1';
    const resolvedYm = googleDriveService.resolveYearAndMonth(d.extracted_data?.invoice_date, d.original_filename);
    const yearNum = Number(resolvedYm.year);
    const monthNum = resolvedYm.monthNum;
    if (!Number.isFinite(yearNum) || yearNum < 2000 || yearNum > 2100 || !(monthNum >= 1 && monthNum <= 12)) {
      return d;
    }

    const scopeKey = `${clientId}|${yearNum}|${monthNum}`;
    let scopeData = scopeCache.get(scopeKey);
    if (scopeData === undefined) {
      const cachedGate = monthGateCache.get(scopeKey);
      if (cachedGate && cachedGate.sig === inputSig) {
        scopeData = cachedGate.data;
      } else if (!syncGate) {
        // Serve the last known result (may be slightly stale, or none = stored status). Only a selected client
        // (workspace / client portal) is refreshed in background: the all-clients admin overview queued every
        // client-month (20-40 s each), which still blocked other admin requests such as Company details.
        scopeData = cachedGate ? cachedGate.data : null;
        if (priority) scheduleMonthGate(scopeKey, true);
      } else {
        try {
          scopeData = buildReviewReportForScope(clientId, yearNum, monthNum);
        } catch {
          scopeData = null;
        }
        monthGateCache.set(scopeKey, { sig: inputSig, data: scopeData });
      }
      scopeCache.set(scopeKey, scopeData);
    }
    if (!scopeData) return d;

    const monthApproved = !scopeData.reviewReport.blocked;
    const effectiveStatus: DocumentRecord['status'] = monthApproved ? 'APPROVED' : 'NEEDS_ATTENTION';
    const items = scopeData.monthlyItems || [];

    let realBookingCount = 0;
    let matchedBookingCount = 0;
    let displaySkr03 = d.extracted_data?.skr03_account_code;

    if (isBankStmtDoc(d)) {
      const created = items.filter((it) => it.konto === '1200');
      realBookingCount = created.length;
      matchedBookingCount = 0;
      displaySkr03 = '1200';
    } else if ((d.extracted_data as any)?.is_mobile_kassenbuch === true) {
      const ownBookings = d.extracted_data?.bookings || [];
      realBookingCount = ownBookings.length;
      matchedBookingCount = 0;
      displaySkr03 = '1000';
    } else {
      const created = items.filter((it) => it.konto !== '1200' && belegMatchesDoc(it.matchedBeleg, d));
      const matched = items.filter((it) => it.konto === '1200' && belegMatchesDoc(it.matchedBeleg, d));
      realBookingCount = created.length;
      matchedBookingCount = matched.length;
      const uniqueGegen = new Set(created.map((it) => it.gegenkonto).filter(Boolean));
      displaySkr03 =
        created.length > 0
          ? uniqueGegen.size === 1
            ? created[0].gegenkonto
            : created[0].konto || '1000'
          : d.extracted_data?.skr03_account_code;
    }

    return {
      ...d,
      status: effectiveStatus,
      extracted_data: d.extracted_data
        ? {
            ...d.extracted_data,
            skr03_account_code: displaySkr03,
            real_booking_count: realBookingCount,
            matched_booking_count: matchedBookingCount,
            review_blocked: scopeData.reviewReport.blocked,
            review_open_issues: scopeData.reviewReport.open_critical,
          }
        : d.extracted_data,
    };
  });
};

// 3. List all documents (supports ?client_id=<id> filtering; CLIENT sees only own docs)
app.get('/api/documents', async (req: AuthenticatedRequest, res) => {
  const reqClientId = req.query.client_id as string | undefined;
  const targetSyncClient = req.user?.role === 'CLIENT' ? req.user.id : reqClientId;
  await ensureAllCashBookMonthsSynced(targetSyncClient);

  const isOrphanCashScanTemp = (d: DocumentRecord) =>
    Boolean((d.extracted_data as any)?.is_cash_entry_receipt) ||
    (!d.extracted_data && d.staff_notes === 'Kassenbeleg / Kassenbuch Scan');

  const allDocs = dbService.getAll().filter((d) => !isOrphanCashScanTemp(d));
  let docs = allDocs;
  if (req.user?.role === 'CLIENT') {
    if (reqClientId && reqClientId !== req.user.id) {
      return res.status(403).json({ error: 'Zugriff verweigert.' });
    }
    docs = docs.filter((d) => d.client_id === req.user!.id);
    return res.json(enrichDocumentsWithMonthGate(docs, allDocs, true));
  }
  if (reqClientId) {
    docs = docs.filter((d) => d.client_id === reqClientId || (!d.client_id && reqClientId === 'user_client_1'));
  }
  // A selected client (workspace) is refreshed first; the all-clients overview queues behind it.
  res.json(enrichDocumentsWithMonthGate(docs, allDocs, Boolean(reqClientId)));
});

// 4. Get single document details
app.get('/api/documents/:id', (req: AuthenticatedRequest, res) => {
  const doc = dbService.getById(String(req.params.id));
  if (!doc) {
    return res.status(404).json({ error: 'Dokument nicht gefunden.' });
  }
  if (!canAccessClient(req, doc.client_id || 'user_client_1')) {
    return res.status(403).json({ error: 'Zugriff verweigert.' });
  }
  res.json(doc);
});

// 4b. Download / Serve SKR03 EXTF CSV for a single document
app.get('/api/documents/:id/skr03-csv', (req: AuthenticatedRequest, res) => {
  try {
    const doc = dbService.getById(String(req.params.id));
    if (!doc) {
      return res.status(404).json({ error: 'Dokument nicht gefunden.' });
    }
    if (!canAccessClient(req, doc.client_id || 'user_client_1')) {
      return res.status(403).json({ error: 'Zugriff verweigert.' });
    }

    const regMatch = monthlyDocumentRegistry.match(doc.original_filename, doc.size_bytes);
    if (regMatch) {
      doc.extracted_data = regMatch;
    }

    const { year, monthNum } = googleDriveService.resolveYearAndMonth(
      doc.extracted_data?.invoice_date,
      doc.original_filename
    );
    const allDocs = dbService.getAll();
    const csvData = exportService.generateDocumentAndMonthlySKR03Csv(doc, allDocs, year, monthNum);

    if (csvData.reviewReport.blocked || !csvData.zipBuffer) {
      return res.status(409).json({
        error: `DATEV export blocked: ${csvData.reviewReport.block_reasons.join(' • ')}`,
        blocked: true,
        review_report: csvData.reviewReport,
      });
    }

    if (req.query.format === 'csv') {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${csvData.singleCsvFileName}"`);
      return res.send(csvData.singleCsvContent);
    }

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${csvData.zipFileName}"`);
    return res.send(csvData.zipBuffer);
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Fehler beim Generieren der SKR03 CSV.' });
  }
});

// 4c. Download / Serve SKR03 Excel Preview Workbook (_VORSCHAU.xlsx) — read-only preview, not for DATEV import
app.get('/api/documents/:id/skr03-xlsx', (req: AuthenticatedRequest, res) => {
  try {
    const doc = dbService.getById(String(req.params.id));
    if (!doc) {
      return res.status(404).json({ error: 'Dokument nicht gefunden.' });
    }
    if (!canAccessClient(req, doc.client_id || 'user_client_1')) {
      return res.status(403).json({ error: 'Zugriff verweigert.' });
    }

    const regMatch = monthlyDocumentRegistry.match(doc.original_filename, doc.size_bytes);
    if (regMatch) {
      doc.extracted_data = regMatch;
    }

    const { year, monthNum } = googleDriveService.resolveYearAndMonth(
      doc.extracted_data?.invoice_date,
      doc.original_filename
    );
    const allDocs = dbService.getAll();
    const data = exportService.generateDocumentAndMonthlySKR03Csv(doc, allDocs, year, monthNum, {
      allowBlocked: true,
      writeFiles: false,
    });

    const xlsxBuffer =
      data.singleXlsxContent ||
      (doc.extracted_data?.bookings?.length
        ? exportService.buildSkr03ExcelWorkbook(
            doc.extracted_data.bookings,
            year,
            String(monthNum).padStart(2, '0'),
            'VORSCHAU'
          )
        : undefined);

    if (!xlsxBuffer) {
      return res.status(500).json({ error: 'Excel-Vorschau konnte nicht erstellt werden.' });
    }

    const rawName = (data.singleXlsxFileName || `SKR03_${year}_${String(monthNum).padStart(2, '0')}.xlsx`).replace(
      /\.xlsx$/i,
      ''
    );
    const previewFileName = rawName.endsWith('_VORSCHAU') ? `${rawName}.xlsx` : `${rawName}_VORSCHAU.xlsx`;

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${previewFileName}"`);
    return res.send(xlsxBuffer);
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Fehler beim Generieren der SKR03 Excel-Vorschau.' });
  }
});

// --- REVIEW GATE ENDPOINTS (Hard Export Blocker & Doubt Confirmation) ---
const buildReviewReportForScope = (clientId: string, year: number, monthNum: number) => {
  const allDocs = dbService.getAll();
  let monthDoc = allDocs.find((d) => {
    if (d.client_id && d.client_id !== clientId) return false;
    const res = googleDriveService.resolveYearAndMonth(d.extracted_data?.invoice_date, d.original_filename);
    return Number(res.year) === year && res.monthNum === monthNum;
  });

  if (!monthDoc) {
    // Dummy document placeholder to trigger monthly aggregation across available documents
    monthDoc = {
      id: `scope_${clientId}_${year}_${monthNum}`,
      client_id: clientId,
      original_filename: `Month_${year}_${monthNum}`,
      stored_filename: `Month_${year}_${monthNum}`,
      file_path: '',
      mime_type: 'application/pdf',
      size_bytes: 0,
      uploaded_at: new Date().toISOString(),
      status: 'PROCESSING',
      extracted_data: {
        document_type: 'BANK_STATEMENT',
        supplier_name: 'Monatsübersicht',
        invoice_number: `STAPEL-${year}-${String(monthNum).padStart(2, '0')}`,
        invoice_date: `${year}-${String(monthNum).padStart(2, '0')}-01`,
        currency: 'EUR',
        net_amount: 0,
        vat_rate_percent: 0,
        vat_amount: 0,
        total_amount: 0,
        confidence_score: 1,
        bookings: [],
      },
    };
  }

  return exportService.generateDocumentAndMonthlySKR03Csv(monthDoc, allDocs, year, monthNum, {
    allowBlocked: true,
    writeFiles: false,
  });
};

// 4d. Get Review Report for a specific document (or its month)
app.get('/api/documents/:id/review-report', async (req: AuthenticatedRequest, res) => {
  try {
    const doc = dbService.getById(String(req.params.id));
    if (!doc) {
      return res.status(404).json({ error: 'Dokument nicht gefunden.' });
    }
    if (!canAccessClient(req, doc.client_id || 'user_client_1')) {
      return res.status(403).json({ error: 'Zugriff verweigert.' });
    }
    const { year, monthNum } = googleDriveService.resolveYearAndMonth(
      doc.extracted_data?.invoice_date,
      doc.original_filename
    );
    const clientId = doc.client_id || 'user_client_1';
    await belegIndexService.ensureClientIndexed(clientId, dbService.getAll());
    const csvData = buildReviewReportForScope(clientId, Number(year), monthNum);
    return res.json({
      scope: csvData.reviewReport.scope,
      document_id: doc.id,
      year: Number(year),
      month: monthNum,
      report: csvData.reviewReport,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Fehler beim Laden des Prüfberichts.' });
  }
});

// 4e. Query Review Report by Year / Month / Client
app.get('/api/review-report', async (req: AuthenticatedRequest, res) => {
  try {
    const requestedClientId = String(req.query.client_id || 'user_client_1');
    if (!canAccessClient(req, requestedClientId)) {
      return res.status(403).json({ error: 'Zugriff verweigert.' });
    }
    const clientId = req.user?.role === 'CLIENT' ? req.user.id : requestedClientId;
    const year = Number(req.query.year) || new Date().getFullYear();
    const month = Number(req.query.month) || (new Date().getMonth() + 1);
    await belegIndexService.ensureClientIndexed(clientId, dbService.getAll());
    const csvData = buildReviewReportForScope(clientId, year, month);
    return res.json({
      scope: csvData.reviewReport.scope,
      year,
      month,
      report: csvData.reviewReport,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Fehler beim Laden des Prüfberichts.' });
  }
});

// 4e-2. Download / Serve validated monthly DATEV EXTF CSV directly from Review Gate
app.get('/api/review/export-csv', async (req: AuthenticatedRequest, res) => {
  try {
    const requestedClientId = String(req.query.client_id || 'user_client_1');
    if (!canAccessClient(req, requestedClientId)) {
      return res.status(403).json({ error: 'Zugriff verweigert.' });
    }
    const clientId = req.user?.role === 'CLIENT' ? req.user.id : requestedClientId;
    const year = Number(req.query.year) || new Date().getFullYear();
    const month = Number(req.query.month) || (new Date().getMonth() + 1);
    // Belege still being read in the background would be missing from the export -> wait for them
    const stillReading = dbService.getAll().filter((d) => {
      if ((d.client_id || 'user_client_1') !== clientId || d.processing_status !== 'processing') return false;
      const ed: any = d.extracted_data || {};
      const ty = Number(ed.target_year);
      const tm = Number(ed.target_month);
      if (ty >= 2000 && tm >= 1 && tm <= 12) return ty === year && tm === month;
      const r = googleDriveService.resolveYearAndMonth(ed.invoice_date, d.original_filename);
      return Number(r.year) === year && r.monthNum === month;
    });
    if (stillReading.length > 0) {
      return res.status(409).json({
        error: `DATEV export blocked: ${stillReading.length} Beleg-Datei(en) werden noch gelesen (${stillReading
          .map((d) => d.original_filename)
          .slice(0, 3)
          .join(', ')}). Bitte in ein paar Minuten erneut versuchen.`,
        blocked: true,
        processing: stillReading.map((d) => ({ id: d.id, filename: d.original_filename })),
      });
    }

    await belegIndexService.ensureClientIndexed(clientId, dbService.getAll());

    const allDocs = dbService.getAll();
    const monthDoc =
      allDocs.find((d) => {
        if (d.client_id && d.client_id !== clientId) return false;
        const r = googleDriveService.resolveYearAndMonth(d.extracted_data?.invoice_date, d.original_filename);
        return Number(r.year) === year && r.monthNum === month;
      }) || {
        id: `scope_${clientId}_${year}_${month}`,
        client_id: clientId,
        original_filename: `Month_${year}_${month}`,
        stored_filename: `Month_${year}_${month}`,
        file_path: '',
        mime_type: 'application/pdf',
        size_bytes: 0,
        uploaded_at: new Date().toISOString(),
        status: 'PROCESSING' as const,
        extracted_data: {
          document_type: 'BANK_STATEMENT' as const,
          supplier_name: 'Monatsübersicht',
          invoice_number: `STAPEL-${year}-${String(month).padStart(2, '0')}`,
          invoice_date: `${year}-${String(month).padStart(2, '0')}-01`,
          currency: 'EUR',
          net_amount: 0,
          vat_rate_percent: 0,
          vat_amount: 0,
          total_amount: 0,
          confidence_score: 1,
          bookings: [],
        },
      };

    const csvData = exportService.generateDocumentAndMonthlySKR03Csv(monthDoc, allDocs, year, month, {
      allowBlocked: false,
      writeFiles: true,
    });

    if (csvData.reviewReport.blocked || !csvData.buchungenCsvContent || !csvData.zipBuffer) {
      return res.status(409).json({
        error: `DATEV export blocked: ${csvData.reviewReport.block_reasons.join(' • ')}`,
        blocked: true,
        review_report: csvData.reviewReport,
      });
    }

    if (req.query.format === 'csv') {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${csvData.buchungenCsvFileName}"`);
      return res.send(csvData.buchungenCsvContent);
    }

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${csvData.zipFileName}"`);
    return res.send(csvData.zipBuffer);
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Fehler beim Generieren der monatlichen SKR03 CSV.' });
  }
});

// 4f. Resolve a doubt on the Review List (set account, accept, or exclude)
app.post('/api/review/resolve', async (req: AuthenticatedRequest, res) => {
  try {
    const {
      scope,
      lineKey,
      relatedLineKeys,
      action,
      gegenkonto,
      buCode,
      belegdatum,
      amount,
      sh,
      note,
      remember_vendor,
      vendor_text,
      document_id,
    } = req.body || {};

    if (!scope || !lineKey || !action) {
      return res.status(400).json({ error: 'scope, lineKey und action sind erforderlich.' });
    }
    const scopeClientId = String(scope).split('|')[0] || 'user_client_1';
    if (!canAccessClient(req, scopeClientId)) {
      return res.status(403).json({ error: 'Zugriff verweigert.' });
    }

    let parsedAmount: number | undefined;
    if (amount !== undefined && amount !== null && String(amount).trim() !== '') {
      const n = Number(String(amount).trim().replace(',', '.'));
      if (Number.isFinite(n) && n > 0) {
        parsedAmount = Math.round(n * 100) / 100;
      }
    }

    // Never allow confirming a 0,00 EUR booking on an unbooked Beleg or unconfirmed price
    if (action !== 'EXCLUDE' && (String(lineKey).startsWith('UNUSED_BELEG:') || String(lineKey).startsWith('HW_CORRECTION:'))) {
      const prefix = String(lineKey).startsWith('UNUSED_BELEG:') ? 'UNUSED_BELEG:' : 'HW_CORRECTION:';
      const belegId = String(lineKey).slice(prefix.length);
      const scopeParts = String(scope).split('|');
      const ymParts = (scopeParts[1] || '').split('-');
      const recs = belegIndexService.getClientIndex(
        scopeClientId,
        Number(ymParts[0]) || new Date().getFullYear(),
        Number(ymParts[1]) || 1,
        0
      );
      const rec = recs.find((r) => r.id === belegId);
      const effectiveAmount = parsedAmount !== undefined ? parsedAmount : Number(rec?.amount) || 0;
      if (!(effectiveAmount > 0)) {
        return res.status(400).json({
          error: 'Ein Betrag von 0,00 € kann nicht gebucht werden. Bitte geben Sie einen gültigen Betrag (> 0,00 €) ein.',
        });
      }
    }

    let normalizedBelegdatum: string | undefined;
    if (belegdatum) {
      const rawDate = String(belegdatum).trim();
      const isoMatch = rawDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      const deMatch = rawDate.match(/^(\d{1,2})\.(\d{1,2})\.?(?:\d{2,4})?$/);
      if (isoMatch) {
        normalizedBelegdatum = `${isoMatch[3]}${isoMatch[2]}`;
      } else if (deMatch) {
        normalizedBelegdatum = `${deMatch[1].padStart(2, '0')}${deMatch[2].padStart(2, '0')}`;
      } else if (/^\d{4}$/.test(rawDate)) {
        normalizedBelegdatum = rawDate;
      }
    }

    const resolution: any = {
      action,
      gegenkonto: gegenkonto ? String(gegenkonto).trim() : undefined,
      buCode: buCode !== undefined ? String(buCode).trim() : '',
      ...(normalizedBelegdatum ? { belegdatum: normalizedBelegdatum } : {}),
      ...(parsedAmount !== undefined ? { amount: parsedAmount } : {}),
      ...(sh === 'S' || sh === 'H' ? { sh } : {}),
      note: note ? String(note).trim() : undefined,
      resolved_by: (req as any).user?.email || 'User/Accountant',
      resolved_at: new Date().toISOString(),
    };

    const allLineKeys = Array.from(
      new Set([String(lineKey), ...(Array.isArray(relatedLineKeys) ? relatedLineKeys.map(String) : [])].filter(Boolean))
    );
    for (const lk of allLineKeys) {
      reviewService.saveResolution(scope, lk, resolution);
    }

    if (vendor_text && resolution.gegenkonto && resolution.gegenkonto !== '3200' && resolution.action !== 'EXCLUDE') {
      // Only a ticked "Remember vendor" creates permanent client rules. A one-off answer (a private person, a
      // refund, a guess while a Beleg is missing) must stay a decision for THIS line and never silently book
      // future months without a question.
      if (remember_vendor) {
        reviewService.saveVendorRule(vendor_text, resolution.gegenkonto, resolution.buCode || '', scopeClientId);
      const pKey = reviewService.payeeKey(String(vendor_text));
      if (pKey && pKey.length >= 4 && !/^\d+$/.test(pKey)) {
        clientRulesService.saveVendorRule(scopeClientId, pKey, resolution.gegenkonto, resolution.buCode || '');
      }
      const gk = resolution.gegenkonto;
      if (gk === '8193' || gk === '8400' || gk === '8125') {
        const vin = extractVinFromText(String(vendor_text));
        if (vin) {
          clientRulesService.saveVinRule(scopeClientId, vin, gk, { customer: String(vendor_text).slice(0, 80) });
        }
        if (pKey && pKey.length >= 4) {
          clientRulesService.savePayeeRule(scopeClientId, pKey, gk);
        }
      }
      }
    }

    // Parse scope (e.g. "user_client_1|2024-08")
    const parts = scope.split('|');
    const clientId = parts[0] || 'user_client_1';
    const ym = (parts[1] || '').split('-');
    const year = Number(ym[0]) || new Date().getFullYear();
    const month = Number(ym[1]) || 1;

    // Re-evaluate monthly state and attempt to generate & unlock CSV if all critical issues are resolved
    const allDocs = dbService.getAll();
    let monthDoc = allDocs.find((d) => {
      if (document_id && d.id === document_id) return true;
      if (d.client_id && d.client_id !== clientId) return false;
      const r = googleDriveService.resolveYearAndMonth(d.extracted_data?.invoice_date, d.original_filename);
      return Number(r.year) === year && r.monthNum === month;
    });

    if (!monthDoc) {
      monthDoc = {
        id: `scope_${clientId}_${year}_${month}`,
        client_id: clientId,
        original_filename: `Month_${year}_${month}`,
        stored_filename: `Month_${year}_${month}`,
        file_path: '',
        mime_type: 'application/pdf',
        size_bytes: 0,
        uploaded_at: new Date().toISOString(),
        status: 'PROCESSING',
      };
    }

    const reRunData = exportService.generateDocumentAndMonthlySKR03Csv(monthDoc, allDocs, year, month, {
      allowBlocked: false,
      writeFiles: true,
    });

    // If unblocked now, sync to Google Drive and Vault!
    if (!reRunData.reviewReport.blocked && reRunData.buchungenCsvContent) {
      try {
        const clientFolder = clientFolderService.resolveClientFolderName(clientId);
        clientFolderService.storeFinancialAccountingByYearMonth({
          clientId,
          clientName: clientFolder,
          currentStoredPath: monthDoc.file_path || '',
          originalFilename: monthDoc.original_filename || `Batch_${year}_${month}`,
          year: String(year),
          monthFolder: String(month).padStart(2, '0'),
          buchungenCsvContent: reRunData.buchungenCsvContent,
          buchungenCsvFileName: reRunData.buchungenCsvFileName,
          personenkontenCsvContent: reRunData.personenkontenCsvContent,
          personenkontenCsvFileName: reRunData.personenkontenCsvFileName,
          sachkontenCsvContent: reRunData.sachkontenCsvContent,
          sachkontenCsvFileName: reRunData.sachkontenCsvFileName,
          singleCsvContent: reRunData.singleCsvContent,
          singleCsvFileName: reRunData.singleCsvFileName,
          monthlyCsvContent: reRunData.monthlyCsvContent,
          monthlyCsvFileName: reRunData.monthlyCsvFileName,
        });

        googleDriveService.syncFinancialAccountingWithCsv({
          sourceFilePath: monthDoc.file_path || '',
          originalFilename: monthDoc.original_filename || `Batch_${year}_${month}`,
          clientName: clientFolder,
          year: String(year),
          monthFolder: String(month).padStart(2, '0'),
          buchungenCsvContent: reRunData.buchungenCsvContent,
          buchungenCsvFileName: reRunData.buchungenCsvFileName,
          personenkontenCsvContent: reRunData.personenkontenCsvContent,
          personenkontenCsvFileName: reRunData.personenkontenCsvFileName,
          sachkontenCsvContent: reRunData.sachkontenCsvContent,
          sachkontenCsvFileName: reRunData.sachkontenCsvFileName,
          singleCsvContent: reRunData.singleCsvContent,
          singleCsvFileName: reRunData.singleCsvFileName,
          monthlyCsvContent: reRunData.monthlyCsvContent,
          monthlyCsvFileName: reRunData.monthlyCsvFileName,
        });
      } catch (syncErr) {
        console.warn('[Review Resolve] Sync error:', syncErr);
      }

    }

    // Sync persisted statuses for all FiBu documents in this resolved month
    const targetStatus: DocumentRecord['status'] = reRunData.reviewReport.blocked ? 'NEEDS_ATTENTION' : 'APPROVED';
    for (const d of allDocs) {
      if ((d.client_id || 'user_client_1') !== clientId || !isFiBuDoc(d)) continue;
      const r = googleDriveService.resolveYearAndMonth(d.extracted_data?.invoice_date, d.original_filename);
      if (Number(r.year) === year && r.monthNum === month) {
        dbService.update(d.id, {
          status: targetStatus,
          extracted_data: d.extracted_data
            ? {
                ...d.extracted_data,
                review_blocked: reRunData.reviewReport.blocked,
                review_open_issues: reRunData.reviewReport.open_critical,
              }
            : d.extracted_data,
        });
      }
    }

    return res.json({
      message: reRunData.reviewReport.blocked
        ? `Entscheidung gespeichert. Noch ${reRunData.reviewReport.open_critical} kritische Position(en) offen.`
        : 'Alle Positionen bestätigt! DATEV EXTF CSV wurde freigeschaltet und exportiert ✅',
      blocked: reRunData.reviewReport.blocked,
      report: reRunData.reviewReport,
      csv_ready: !reRunData.reviewReport.blocked,
      csv_filename: reRunData.buchungenCsvFileName,
    });
  } catch (err: any) {
    console.error('[Review Resolve Error]', err);
    return res.status(500).json({ error: err?.message || 'Fehler beim Speichern der Überprüfung.' });
  }
});

// 4g. Reset a single doubt resolution or all resolutions for a scope
app.post('/api/review/reset', (req: AuthenticatedRequest, res) => {
  try {
    const { scope, lineKey } = req.body || {};
    if (!scope) return res.status(400).json({ error: 'scope ist erforderlich.' });
    const scopeClientId = String(scope).split('|')[0] || 'user_client_1';
    if (!canAccessClient(req, scopeClientId)) {
      return res.status(403).json({ error: 'Zugriff verweigert.' });
    }
    if (lineKey) {
      reviewService.removeResolution(scope, lineKey);
    } else {
      reviewService.clearScope(scope);
    }
    return res.json({ message: 'Zurückgesetzt.', scope });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Fehler beim Zurücksetzen.' });
  }
});

// 4g-2. Lock / Unlock an approved month (locked months are not re-calculated with new rules)
app.post('/api/review/unlock-month', (req: AuthenticatedRequest, res) => {
  try {
    const { clientId, year, month } = req.body || {};
    if (!clientId || !year || !month) {
      return res.status(400).json({ error: 'clientId, year und month sind erforderlich.' });
    }
    if (!canAccessClient(req, String(clientId))) {
      return res.status(403).json({ error: 'Zugriff verweigert.' });
    }
    const unlocked = monthLockService.unlockMonth(String(clientId), Number(year), Number(month));
    const refreshed = buildReviewReportForScope(String(clientId), Number(year), Number(month));
    return res.json({
      unlocked,
      message: unlocked ? 'Monat entsperrt – wird mit aktuellen Regeln neu berechnet.' : 'Monat war nicht gesperrt.',
      reviewReport: refreshed.reviewReport,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Fehler beim Entsperren des Monats.' });
  }
});

function lockMonthForClient(
  clientId: string,
  year: number,
  month: number,
  actorEmail: string
): {
  ok: boolean;
  blocked?: boolean;
  error?: string;
  reviewReport: any;
  lockEntry?: ReturnType<typeof monthLockService.getLock>;
} {
  const current = buildReviewReportForScope(clientId, year, month);
  if (current.reviewReport.blocked) {
    return {
      ok: false,
      blocked: true,
      error: 'Monat kann nicht gesperrt werden, solange noch offene Prüfungen bestehen.',
      reviewReport: current.reviewReport,
    };
  }
  const bookings = current.reviewReport.bookings.map((b) => ({
    amount: b.amount,
    sh: b.sh,
    konto: b.konto,
    gegenkonto: b.gegenkonto,
    buCode: b.buCode,
    belegdatum: b.date,
    belegfeld1: b.belegfeld1 || '',
    buchungstext: b.text,
    currency: 'EUR',
  }));
  monthLockService.lockMonth(clientId, year, month, {
    bookings,
    locked_by: actorEmail || 'ui',
  });
  const updated = buildReviewReportForScope(clientId, year, month);
  return {
    ok: true,
    reviewReport: updated.reviewReport,
    lockEntry: monthLockService.getLock(clientId, year, month),
  };
}

app.post('/api/review/lock-month', (req: AuthenticatedRequest, res) => {
  try {
    const { clientId, year, month } = req.body || {};
    if (!clientId || !year || !month) {
      return res.status(400).json({ error: 'clientId, year und month sind erforderlich.' });
    }
    if (!canAccessClient(req, String(clientId))) {
      return res.status(403).json({ error: 'Zugriff verweigert.' });
    }
    const result = lockMonthForClient(String(clientId), Number(year), Number(month), req.user?.email || 'ui');
    if (!result.ok) {
      return res.status(409).json({
        error: result.error,
        reviewReport: result.reviewReport,
      });
    }
    return res.json({
      locked: true,
      message: 'Monat gesperrt (eingefroren).',
      reviewReport: result.reviewReport,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Fehler beim Sperren des Monats.' });
  }
});

// 4h. Ask local Qwen AI for advice on remaining open doubts
app.post('/api/review/ask-ai', async (req: AuthenticatedRequest, res) => {
  try {
    const { scope, lang } = req.body || {};
    if (!scope) return res.status(400).json({ error: 'scope ist erforderlich.' });
    const parts = scope.split('|');
    const clientId = parts[0] || 'user_client_1';
    if (!canAccessClient(req, clientId)) {
      return res.status(403).json({ error: 'Zugriff verweigert.' });
    }
    const ym = (parts[1] || '').split('-');
    const year = Number(ym[0]) || new Date().getFullYear();
    const month = Number(ym[1]) || 1;
    const aiLang: 'en' | 'de' = lang === 'de' ? 'de' : 'en';

    const csvData = buildReviewReportForScope(clientId, year, month);
    const count = await reviewService.generateAiAdvice(csvData.reviewReport, aiLang);
    const updated = buildReviewReportForScope(clientId, year, month);
    return res.json({
      message:
        aiLang === 'de'
          ? `KI (Qwen) hat ${count} Position(en) analysiert.`
          : `AI (Qwen) analyzed ${count} item(s).`,
      report: updated.reviewReport,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Fehler bei der KI-Analyse.' });
  }
});

// Helper to locate a file recursively within vault directory
function findFileInDir(dir: string, filename: string): string | null {
  if (!fs.existsSync(dir)) return null;
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        const found = findFileInDir(fullPath, filename);
        if (found) return found;
      } else if (entry.name.toLowerCase() === filename.toLowerCase()) {
        return fullPath;
      }
    }
  } catch {
    return null;
  }
  return null;
}

// 5. Serve original document file for Split-Screen preview / Direct View
const handleServeDocumentFile = (req: AuthenticatedRequest, res: express.Response) => {
  const docId = String(req.params.id);
  const doc = dbService.getById(docId);
  if (!doc) {
    return res.status(404).json({ error: 'Dokument nicht gefunden.' });
  }
  if (!canAccessClient(req, doc.client_id || 'user_client_1')) {
    return res.status(403).json({ error: 'Zugriff verweigert.' });
  }

  let resolvedPath = doc.file_path;
  if (!resolvedPath || !fs.existsSync(resolvedPath)) {
    // 1. Try directly in vault directory by stored_filename
    if (doc.stored_filename) {
      const inVault = path.resolve(vaultDir, doc.stored_filename);
      if (fs.existsSync(inVault)) resolvedPath = inVault;
    }
    // 2. Search recursively in vault directory
    if (!resolvedPath || !fs.existsSync(resolvedPath)) {
      if (doc.stored_filename) {
        const found = findFileInDir(vaultDir, doc.stored_filename);
        if (found) resolvedPath = found;
      }
    }
    if (!resolvedPath || !fs.existsSync(resolvedPath)) {
      if (doc.original_filename) {
        const found = findFileInDir(vaultDir, doc.original_filename);
        if (found) resolvedPath = found;
      }
    }
    // 3. Search storage root
    if (!resolvedPath || !fs.existsSync(resolvedPath)) {
      const storageRoot = path.resolve(process.cwd(), '../storage');
      if (fs.existsSync(storageRoot)) {
        const found = findFileInDir(storageRoot, doc.stored_filename || doc.original_filename);
        if (found) resolvedPath = found;
      }
    }
  }

  if (!resolvedPath || !fs.existsSync(resolvedPath)) {
    // Graceful fallback SVG instead of broken 404
    const filename = doc.original_filename || 'Dokument';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400" viewBox="0 0 600 400">
      <rect width="600" height="400" fill="#0f172a"/>
      <rect x="40" y="40" width="520" height="320" rx="12" fill="#1e293b" stroke="#334155" stroke-width="2"/>
      <text x="300" y="150" font-family="sans-serif" font-size="20" font-weight="bold" fill="#f8fafc" text-anchor="middle">FinTax Belegvorschau</text>
      <text x="300" y="190" font-family="sans-serif" font-size="14" fill="#94a3b8" text-anchor="middle">${filename.replace(/["<>&]/g, '')}</text>
      <text x="300" y="240" font-family="sans-serif" font-size="12" fill="#38bdf8" text-anchor="middle">Status: ${doc.status} | GoBD-gesichert</text>
    </svg>`;
    res.setHeader('Content-Type', 'image/svg+xml');
    return res.send(svg);
  }

  res.setHeader('Content-Type', doc.mime_type || 'application/octet-stream');
  res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(doc.original_filename || 'document')}"`);
  res.sendFile(path.resolve(resolvedPath));
};

app.get('/api/documents/:id/file', handleServeDocumentFile);
app.get('/api/documents/:id/view', handleServeDocumentFile);

// 6. Staff Review & Approval (STAFF and ADMIN only — clients may not approve accounting records)
app.put('/api/documents/:id/review', requireRole('ADMIN', 'STAFF'), (req: AuthenticatedRequest, res) => {
  const { extracted_data, staff_notes, approve, status: requestedStatus } = req.body;
  const doc = dbService.getById(String(req.params.id));

  if (!doc) {
    return res.status(404).json({ error: 'Dokument nicht gefunden.' });
  }

  const updatedExtracted: ExtractedInvoiceData = {
    ...(doc.extracted_data || ({} as any)),
    ...extracted_data,
  };

  const { issues } = validationService.validate(updatedExtracted);
  const isApproved = approve === true || requestedStatus === 'APPROVED';

  const updated = dbService.update(String(req.params.id), {
    extracted_data: updatedExtracted,
    validation_issues: issues,
    staff_notes: staff_notes || doc.staff_notes,
    status: isApproved ? 'APPROVED' : issues.length > 0 ? 'NEEDS_ATTENTION' : 'READY_FOR_REVIEW',
    reviewed_at: new Date().toISOString(),
    reviewed_by: req.user?.email || 'FinTax Staff',
  });

  res.json({
    message: approve ? 'Dokument freigegeben (Approved)!' : 'Änderungen gespeichert.',
    document: updated,
  });
});

// --- 2-ADMIN APPROVAL DELETION WORKFLOW & GDPR RETENTION (PDF Page 1, 3, 10) ---
// POST /api/documents/:id/request-deletion - Submit request with automatic retention check
app.post('/api/documents/:id/request-deletion', (req, res) => {
  try {
    const { reason, userId, userName } = req.body;
    const request = deletionApprovalService.requestDeletion({
      documentId: req.params.id,
      userId: userId || 'user_staff_1',
      userName: userName || 'FinTax Sachbearbeiter',
      reason: reason || 'Belegentfernung beantragt',
    });

    res.status(201).json({
      message: 'Löschantrag erfolgreich eingereicht. 2-Administrator-Freigabeprozess gestartet.',
      request,
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// GET /api/admin/deletion-requests - View all pending & historical deletion requests
app.get('/api/admin/deletion-requests', (_req, res) => {
  try {
    const list = deletionApprovalService.getAll();
    res.json(list);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/admin/deletion-requests/:id/approve - Approve deletion (Enforces 2 DIFFERENT admins)
app.post('/api/admin/deletion-requests/:id/approve', (req, res) => {
  try {
    const { adminId, adminName } = req.body;
    if (!adminId || !adminName) {
      return res.status(400).json({ error: 'Administrator-Identifikation (ID und Name) erforderlich.' });
    }

    const result = deletionApprovalService.approveDeletion({
      requestId: req.params.id,
      adminId,
      adminName,
    });

    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// POST /api/admin/deletion-requests/:id/reject - Reject deletion request
app.post('/api/admin/deletion-requests/:id/reject', (req, res) => {
  try {
    const { adminId, adminName, notes } = req.body;
    const rejected = deletionApprovalService.rejectDeletion({
      requestId: req.params.id,
      adminId: adminId || 'admin',
      adminName: adminName || 'FinTax Administrator',
      notes: notes || 'Vom Administrator abgelehnt',
    });

    res.json({ message: 'Löschantrag abgelehnt.', request: rejected });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// 6.1 Update Document metadata or replace document file (PDF or Image)
const handleUpdateDocument = async (req: any, res: any) => {
  const { original_filename, notes, staff_notes, category, status } = req.body;
  const docId = String(req.params.id);
  const doc = dbService.getById(docId);
  if (!doc) {
    return res.status(404).json({ error: 'Dokument nicht gefunden.' });
  }

  let sub_types = req.body.sub_types;
  if (sub_types && typeof sub_types === 'string') {
    try {
      sub_types = JSON.parse(sub_types);
    } catch {
      sub_types = [sub_types];
    }
  }

  const updates: Partial<DocumentRecord> = {};
  if (original_filename) updates.original_filename = original_filename.trim();
  if (notes !== undefined) updates.staff_notes = notes;
  else if (staff_notes !== undefined) updates.staff_notes = staff_notes;
  if (category) updates.category = category;
  if (status) updates.status = status;
  if (sub_types) (updates as any).sub_types = sub_types;

  // If a replacement file was uploaded (PDF or Image)
  if (req.file) {
    const { originalname, filename, path: tempFilePath, size } = req.file;
    const mimetype =
      !req.file.mimetype || req.file.mimetype === 'application/octet-stream'
        ? /\.pdf$/i.test(originalname)
          ? 'application/pdf'
          : /\.(jpe?g)$/i.test(originalname)
          ? 'image/jpeg'
          : /\.png$/i.test(originalname)
          ? 'image/png'
          : /\.csv$/i.test(originalname)
          ? 'text/csv'
          : req.file.mimetype
        : req.file.mimetype;
    const clientId = doc.client_id || 'user_client_1';
    const targetCategory = (updates.category || doc.category || '00_Stammdaten') as any;

    // Delete old physical file if exists
    if (doc.file_path && fs.existsSync(doc.file_path)) {
      try {
        fs.unlinkSync(doc.file_path);
      } catch (err) {
        console.warn('[Replace File] Old file unlink error:', err);
      }
    }

    // Compute checksum
    const checksum = validationService.calculateChecksum(tempFilePath);

    // Store new file in client vault directory
    const { storedPath, relativePath } = clientFolderService.storeDocumentFile(
      clientId,
      targetCategory,
      tempFilePath,
      originalname
    );

    updates.stored_filename = filename;
    updates.file_path = storedPath;
    updates.relative_path = relativePath;
    updates.file_checksum = checksum;
    updates.mime_type = mimetype;
    updates.size_bytes = size;

    if (!original_filename || original_filename === doc.original_filename) {
      updates.original_filename = originalname;
    }

    if (targetCategory === '00_Stammdaten') {
      try {
        const expInfo = await aiService.checkDocumentExpiry(storedPath, mimetype, updates.original_filename || originalname);
        if (expInfo?.has_expiry) {
          updates.expiry_date = expInfo.expiry_date;
          updates.expiry_info = expInfo;
          if (expInfo.is_expired) updates.status = 'NEEDS_ATTENTION';
          if (updates.staff_notes) {
            updates.staff_notes = `${updates.staff_notes} • ${expInfo.warning_message}`;
          } else {
            updates.staff_notes = `Gründungsunterlage • ${expInfo.warning_message}`;
          }
        }
      } catch (err) {
        console.warn('[Replace File] Expiry check warning:', err);
      }
    }

    // Sync replacement file to Google Drive
    try {
      googleDriveService.syncDocument(
        storedPath,
        updates.original_filename || originalname,
        targetCategory,
        clientId
      );
    } catch (gErr) {
      console.warn('[Replace File] Google Drive sync error:', gErr);
    }
  }

  const updated = dbService.update(docId, updates);
  res.json({ message: 'Dokument erfolgreich aktualisiert.', document: updated });
};

app.patch('/api/documents/:id', upload.single('document'), handleUpdateDocument);
app.put('/api/documents/:id', upload.single('document'), handleUpdateDocument);

// 7. Delete Document (Direct delete allowed for Formation Documents '00_Stammdaten' & draft uploads)
app.delete('/api/documents/:id', (req, res) => {
  const doc = dbService.getById(req.params.id);
  if (!doc) {
    return res.status(404).json({ error: 'Dokument nicht gefunden.' });
  }

  const isFormationDoc = doc.category === '00_Stammdaten' || (doc.category as any) === 'FORMATION';
  const isDirectAllowed =
    isFormationDoc ||
    req.query.force === 'true' ||
    req.body?.force === true ||
    doc.status === 'UPLOADED' ||
    doc.status === 'PROCESSING' ||
    doc.status === 'NEEDS_ATTENTION' ||
    doc.status === 'READY_FOR_REVIEW';

  if (isDirectAllowed) {
    try {
      if (doc.file_path && fs.existsSync(doc.file_path)) {
        fs.unlinkSync(doc.file_path);
      }
    } catch (e) {
      console.warn('[Delete] Error deleting file from disk:', e);
    }

    dbService.delete(req.params.id);
    return res.json({ message: 'Dokument erfolgreich gelöscht (Document deleted successfully).' });
  }

  // GoBD Compliance Check for locked/approved accounting documents
  return res.status(403).json({
    error: 'Direktes Löschen gesperrt: Gemäß GoBD & FinTax Datenschutzrichtlinie erfordert jede Beleglöschung von gebuchten Finanzbelegen die Prüfung der gesetzlichen Aufbewahrungsfrist (§ 147 AO) und die Freigabe durch ZWEI Administratoren. Bitte stellen Sie einen Löschantrag via POST /api/documents/:id/request-deletion.',
    requiresTwoAdminApproval: true,
    documentId: req.params.id,
  });
});

// 8. Generate & Download Agenda SKR03 EXTF CSV (Official German DATEV/Agenda Format)
const handleAgendaExport = (req: AuthenticatedRequest, res: any) => {
  let allDocs = dbService.getAll();
  const singleDocId = req.params?.id || req.query?.docId || req.query?.document_id;
  const requestedClientId = (req.query?.client_id || req.body?.client_id) as string | undefined;

  if (requestedClientId && !canAccessClient(req, String(requestedClientId))) {
    return res.status(403).json({ error: 'Zugriff verweigert (Client isolation).' });
  }
  if (req.user?.role === 'CLIENT') {
    allDocs = allDocs.filter((d) => d.client_id === req.user!.id);
  } else if (requestedClientId) {
    allDocs = allDocs.filter((d) => d.client_id === requestedClientId);
  }

  let exportDocs: DocumentRecord[] = [];

  if (singleDocId) {
    const single = dbService.getById(String(singleDocId));
    if (!single) {
      return res.status(404).json({ error: 'Dokument nicht gefunden.' });
    }
    if (!canAccessClient(req, single.client_id || 'user_client_1')) {
      return res.status(403).json({ error: 'Zugriff verweigert (Client isolation).' });
    }
    if (single.extracted_data) {
      exportDocs = [single];
    }
  } else {
    // 1. If any APPROVED docs exist, export APPROVED docs
    const approved = allDocs.filter((d) => d.status === 'APPROVED' && d.extracted_data);
    if (approved.length > 0) {
      exportDocs = approved;
    } else {
      // 2. Otherwise export all documents that have extracted accounting data
      exportDocs = allDocs.filter((d) => {
        if (!d.extracted_data) return false;
        const hasAmount = Number(d.extracted_data.total_amount) > 0;
        const hasBookings = Array.isArray(d.extracted_data.bookings) && d.extracted_data.bookings.length > 0;
        return hasAmount || hasBookings;
      });
    }
  }

  if (exportDocs.length === 0) {
    return res.status(400).json({
      error: 'Keine Belege zum Exportieren vorhanden (No documents with accounting data).',
    });
  }

  const { csvContent, fileName, zipBuffer, zipFileName, count } = exportService.generateAgendaSKR03Csv(exportDocs);

  // Sync converted Agenda CSV to Google Drive (fintax/CSVs, data, and Fintax App client folder)
  try {
    const clientId = exportDocs[0]?.client_id;
    let clientName: string | undefined;
    if (clientId) {
      pool.query('SELECT name FROM users WHERE id = $1 LIMIT 1', [clientId])
        .then((res) => {
          clientName = res.rows[0]?.name;
          googleDriveService.syncCsv(csvContent, fileName, clientName);
        })
        .catch(() => {
          googleDriveService.syncCsv(csvContent, fileName);
        });
    } else {
      googleDriveService.syncCsv(csvContent, fileName);
    }
  } catch (gErr) {
    console.warn('[Agenda Export] Google Drive sync error:', gErr);
  }

  // Mark exported docs
  exportDocs.forEach((d) => {
    dbService.update(d.id, {
      status: 'EXPORTED',
      exported_at: new Date().toISOString(),
    });
  });

  if (req.query?.format !== 'csv' && zipBuffer && zipFileName) {
    console.log(`[Agenda Export] Generated DATEV ZIP (${count} bookings): ${zipFileName}`);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${zipFileName}"`);
    return res.send(zipBuffer);
  }

  console.log(`[Agenda Export] Generated SKR03 CSV (${count} bookings): ${fileName}`);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
  res.send(csvContent);
};

app.get('/api/export/agenda-skr03', handleAgendaExport);
app.post('/api/export/agenda-skr03', handleAgendaExport);
app.get('/api/documents/:id/export-agenda', handleAgendaExport);
app.post('/api/documents/:id/export-agenda', handleAgendaExport);

// --- GOOGLE DRIVE AUTOMATIC SYNC ENDPOINTS ---
app.get('/api/google-drive/status', (_req, res) => {
  res.json(googleDriveService.getStatus());
});

async function syncAllDocumentsToInboxStructure(): Promise<number> {
  const allDocs = dbService.getAll();
  let syncedDocs = 0;

  const clientNameMap: Record<string, string> = {};
  try {
    const uRows = await pool.query('SELECT id, name, client_number FROM users');
    for (const r of uRows.rows) {
      if (r.id && r.name) {
        const formatted = clientFolderService.registerClientName(r.id, r.name, r.client_number);
        clientNameMap[r.id] = formatted;
      }
    }
  } catch {
    // ignore
  }

  // SPEED: one month export per client+month (before: once per document → QA24 July ran 7×).
  const monthExportMemo = new Map<string, ReturnType<typeof exportService.generateDocumentAndMonthlySKR03Csv>>();
  for (const doc of allDocs) {
    if (doc.file_path && fs.existsSync(doc.file_path)) {
      // let pending HTTP requests (uploads, polling) run between documents
      await new Promise<void>((resolve) => setImmediate(resolve));
      const cId = doc.client_id || 'user_client_1';
      const cName = clientNameMap[cId] || clientFolderService.resolveClientFolderName(cId);
      const cat = String(doc.category || '01_FiBu');

      if (cat === '01_FiBu' || cat === 'ACCOUNTING') {
        const regMatch = monthlyDocumentRegistry.match(doc.original_filename, doc.size_bytes);
        if (regMatch) {
          doc.extracted_data = regMatch;
        }
        if (doc.extracted_data) {
          const { year, monthNum, monthFolder } = googleDriveService.resolveYearAndMonth(
            doc.extracted_data.invoice_date,
            doc.original_filename
          );
          const memoKey = `${cId}|${year}|${monthNum}`;
          let csvData = monthExportMemo.get(memoKey);
          if (!csvData) {
            csvData = exportService.generateDocumentAndMonthlySKR03Csv(doc, allDocs, year, monthNum);
            monthExportMemo.set(memoKey, csvData);
          }

          const vaultResult = clientFolderService.storeFinancialAccountingByYearMonth({
            clientId: cId,
            clientName: cName,
            currentStoredPath: doc.file_path,
            originalFilename: doc.original_filename,
            year,
            monthFolder,
            buchungenCsvContent: csvData.buchungenCsvContent,
            buchungenCsvFileName: csvData.buchungenCsvFileName,
            personenkontenCsvContent: csvData.personenkontenCsvContent,
            personenkontenCsvFileName: csvData.personenkontenCsvFileName,
            sachkontenCsvContent: csvData.sachkontenCsvContent,
            sachkontenCsvFileName: csvData.sachkontenCsvFileName,
            singleCsvContent: csvData.singleCsvContent,
            singleCsvFileName: csvData.singleCsvFileName,
            singleXlsxContent: csvData.singleXlsxContent,
            singleXlsxFileName: csvData.singleXlsxFileName,
            monthlyCsvContent: csvData.monthlyCsvContent,
            monthlyCsvFileName: csvData.monthlyCsvFileName,
            monthlyXlsxContent: csvData.monthlyXlsxContent,
            monthlyXlsxFileName: csvData.monthlyXlsxFileName,
          });

          googleDriveService.syncFinancialAccountingWithCsv({
            sourceFilePath: vaultResult.storedPath,
            originalFilename: doc.original_filename,
            clientName: cName,
            year,
            monthFolder,
            buchungenCsvContent: csvData.buchungenCsvContent,
            buchungenCsvFileName: csvData.buchungenCsvFileName,
            personenkontenCsvContent: csvData.personenkontenCsvContent,
            personenkontenCsvFileName: csvData.personenkontenCsvFileName,
            sachkontenCsvContent: csvData.sachkontenCsvContent,
            sachkontenCsvFileName: csvData.sachkontenCsvFileName,
            singleCsvContent: csvData.singleCsvContent,
            singleCsvFileName: csvData.singleCsvFileName,
            singleXlsxContent: csvData.singleXlsxContent,
            singleXlsxFileName: csvData.singleXlsxFileName,
            monthlyCsvContent: csvData.monthlyCsvContent,
            monthlyCsvFileName: csvData.monthlyCsvFileName,
            monthlyXlsxContent: csvData.monthlyXlsxContent,
            monthlyXlsxFileName: csvData.monthlyXlsxFileName,
          });

          if (doc.file_path !== vaultResult.storedPath || doc.relative_path !== vaultResult.relativePath) {
            dbService.update(doc.id, {
              file_path: vaultResult.storedPath,
              relative_path: vaultResult.relativePath,
            });
          }
        }
      } else {
        const storedRes = clientFolderService.storeDocumentFile(
          cId,
          cat as any,
          doc.file_path,
          doc.original_filename,
          doc.extracted_data?.invoice_date
        );
        googleDriveService.syncDocument(
          storedRes.storedPath,
          doc.original_filename,
          cat,
          cName,
          doc.extracted_data?.invoice_date,
          doc.sub_types
        );
        if (doc.file_path !== storedRes.storedPath || doc.relative_path !== storedRes.relativePath) {
          dbService.update(doc.id, {
            file_path: storedRes.storedPath,
            relative_path: storedRes.relativePath,
          });
        }
      }
      syncedDocs++;
    }
  }
  return syncedDocs;
}

app.post('/api/google-drive/sync-all', async (_req, res) => {
  const allDocs = dbService.getAll();
  const syncedDocs = await syncAllDocumentsToInboxStructure();

  let csvResult: any = null;
  const exportable = allDocs.filter((d) => d.extracted_data && Number(d.extracted_data.total_amount) > 0);
  if (exportable.length > 0) {
    csvResult = exportService.generateAgendaSKR03Csv(exportable);
    if (csvResult?.csvContent) {
      googleDriveService.syncCsv(csvResult.csvContent, csvResult.fileName);
    }
  }

  res.json({
    message: 'Alle Belege und CSV-Dateien wurden erfolgreich mit Shared with me > _INBOX > 01_Clients synchronisiert.',
    synced_documents: syncedDocs,
    csv_exported: !!csvResult,
    csv_file: csvResult?.fileName,
    google_drive_status: googleDriveService.getStatus(),
  });
});

// Endpoint triggered when user creates client or ensures client folders
app.post('/api/google-drive/client-folder', async (req, res) => {
  try {
    const { client_name, year = new Date().getFullYear() } = req.body;
    if (!client_name) {
      return res.status(400).json({ error: 'client_name is required' });
    }
    const created = googleDriveService.createClientFolderTree(client_name, Number(year));
    return res.json({ success: true, created });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Endpoint triggered when user taps/clicks on Financial Accounting: ensures current year folder exists
app.post('/api/google-drive/ensure-financial-year', async (req, res) => {
  try {
    const { client_id, client_name, year = new Date().getFullYear() } = req.body;
    let nameToUse = client_name;
    if (!nameToUse && client_id) {
      const uRes = await pool.query('SELECT name FROM users WHERE id = $1 LIMIT 1', [client_id]).catch(() => null);
      if (uRes && uRes.rows.length > 0 && uRes.rows[0].name) {
        nameToUse = uRes.rows[0].name;
      } else {
        nameToUse = client_id;
      }
    }
    nameToUse = nameToUse || 'Hans Mustermann GmbH';

    const driveYearFolder = googleDriveService.ensureFinancialAccountingYear(nameToUse, Number(year));
    if (client_id) {
      clientFolderService.ensureClientFolderTree(client_id, Number(year));
    }

    return res.json({
      success: true,
      clientName: nameToUse,
      year,
      googleDriveYearFolder: driveYearFolder,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Ensure year folder in local storage and Google drive
app.post('/api/storage/clients/:clientId/ensure-year', async (req, res) => {
  try {
    const clientId = req.params.clientId;
    const year = Number(req.body.year) || new Date().getFullYear();
    let clientName = clientId;
    const uRes = await pool.query('SELECT name FROM users WHERE id = $1 LIMIT 1', [clientId]).catch(() => null);
    if (uRes && uRes.rows.length > 0 && uRes.rows[0].name) {
      clientName = uRes.rows[0].name;
    }
    const localDir = clientFolderService.ensureClientFolderTree(clientId, year);
    const driveYearFolder = googleDriveService.ensureFinancialAccountingYear(clientName, year);
    res.json({ success: true, localDir, driveYearFolder, year, clientName });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// --- CORRESPONDENCE & DEADLINE MANAGEMENT ENDPOINTS (PDF Page 10) ---

// GET /api/correspondence - List all Finanzamt / authority letters (filtered by client_id)
app.get('/api/correspondence', async (req: AuthenticatedRequest, res) => {
  try {
    const requestedClientId = String(req.query.client_id || '').trim();
    const clientId =
      req.user?.role === 'CLIENT'
        ? req.user.id
        : requestedClientId || undefined;
    if (clientId && !canAccessClient(req, clientId)) {
      return res.status(403).json({ error: 'Zugriff verweigert.' });
    }
    if (!clientId && req.user?.role !== 'ADMIN') {
      return res.status(400).json({ error: 'client_id is required.' });
    }
    const letters = await correspondenceService.getAll(clientId);
    res.json(letters.map((l) => correspondenceService.toClientView(l)));
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/correspondence/upload - Upload & OCR/AI-process an official tax/authority letter
/** Copy a correspondence file into the client's Google Drive folder (00_Correspondence – Schriftverkehr). */
async function syncCorrespondenceToDrive(clientId: string, storedPath: string, originalname: string, docDate?: string): Promise<void> {
  try {
    let clientName = clientId;
    const uRes = await pool.query('SELECT name, client_number FROM users WHERE id = $1 LIMIT 1', [clientId]).catch(() => null);
    if (uRes && uRes.rows.length > 0 && uRes.rows[0].name) {
      clientName = clientFolderService.registerClientName(clientId, uRes.rows[0].name, uRes.rows[0].client_number);
    }
    const out = googleDriveService.syncDocument(storedPath, originalname, '00_Schriftverkehr', clientName, docDate, ['Behördenschreiben']);
    console.log(`[Google Drive] Correspondence "${originalname}" -> ${out || 'not synced (Drive not connected?)'}`);
  } catch (gErr) {
    console.warn('[Correspondence] Google Drive sync error:', gErr);
  }
}

app.post('/api/correspondence/upload', upload.single('letter'), async (req: AuthenticatedRequest, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Keine Datei ausgewählt (No file uploaded).' });
    }

    const { originalname, filename, path: tempFilePath, size } = req.file;
    const mimetype =
      !req.file.mimetype || req.file.mimetype === 'application/octet-stream'
        ? /\.pdf$/i.test(originalname)
          ? 'application/pdf'
          : /\.(jpe?g)$/i.test(originalname)
          ? 'image/jpeg'
          : /\.png$/i.test(originalname)
          ? 'image/png'
          : /\.csv$/i.test(originalname)
          ? 'text/csv'
          : req.file.mimetype
        : req.file.mimetype;
    const requestedClientId = String(req.body?.client_id || '').trim();
    const clientId = req.user?.role === 'CLIENT' ? req.user.id : requestedClientId;
    if (!clientId || !canAccessClient(req, clientId)) {
      try { fs.unlinkSync(tempFilePath); } catch {}
      return res.status(403).json({ error: 'Zugriff verweigert.' });
    }

    const { storedPath, relativePath } = clientFolderService.storeDocumentFile(
      clientId,
      '00_Schriftverkehr',
      tempFilePath,
      originalname
    );
    const docId = uuidv4();

    const newDoc: DocumentRecord = {
      id: docId,
      client_id: clientId,
      category: '00_Schriftverkehr',
      sub_types: ['Behördenschreiben'],
      original_filename: originalname,
      stored_filename: filename,
      file_path: storedPath,
      relative_path: relativePath,
      file_checksum: validationService.calculateChecksum(storedPath),
      mime_type: mimetype,
      size_bytes: size,
      uploaded_at: new Date().toISOString(),
      status: 'PROCESSING',
    };
    dbService.create(newDoc);
    // like every other upload: the letter also goes to the client's Google Drive folder
    await syncCorrespondenceToDrive(clientId, storedPath, originalname, req.body?.received_date);

    try {
      const letterRecord = await correspondenceService.processLetter(storedPath, mimetype, docId, {
        clientId,
        originalFilename: originalname,
        receivedDate: req.body?.received_date,
        whatToDo: req.body?.what_to_do,
      });

      dbService.update(docId, {
        status: 'NEEDS_ATTENTION',
        staff_notes: `Behördenschreiben erkannt: ${letterRecord.sender} — ${letterRecord.letter_type}`,
      });

      return res.status(201).json({
        success: true,
        message: 'Behördenschreiben erfolgreich verarbeitet (Official letter processed successfully).',
        correspondence: correspondenceService.toClientView(letterRecord),
      });
    } catch (aiError: any) {
      console.error('Correspondence AI processing error:', aiError);
      dbService.update(docId, {
        status: 'NEEDS_ATTENTION',
        staff_notes: `KI-Fehler: ${aiError?.message || 'Manuell prüfen'}`,
      });

      return res.status(201).json({
        success: true,
        message: 'Upload gespeichert, manuelle Fristenprüfung erforderlich.',
        error: aiError?.message,
      });
    }
  } catch (err: any) {
    console.error('Correspondence upload error:', err);
    return res.status(500).json({ error: err?.message || 'Fehler beim Upload des Behördenschreibens.' });
  }
});

// PUT /api/correspondence/:id/mark-paid - Mark a payable letter as paid
async function correspondenceIfAllowed(req: AuthenticatedRequest, id: string) {
  const letter = await correspondenceService.getById(id);
  if (!letter || !canAccessClient(req, String(letter.client_id))) return null;
  return letter;
}

// GET /api/correspondence/:id - one letter (client app detail)
app.get('/api/correspondence/:id', async (req: AuthenticatedRequest, res) => {
  try {
    const letter = await correspondenceIfAllowed(req, String(req.params.id));
    if (!letter) return res.status(404).json({ error: 'Letter not found.' });
    return res.json({ success: true, correspondence: correspondenceService.toClientView(letter) });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// POST /api/correspondence/:id/answer - client answers a FinTax query (text "answer" and/or file "file")
app.post('/api/correspondence/:id/answer', upload.single('file'), async (req: AuthenticatedRequest, res) => {
  const tmp = req.file?.path;
  try {
    const letter = await correspondenceIfAllowed(req, String(req.params.id));
    if (!letter) {
      if (tmp) { try { fs.unlinkSync(tmp); } catch {} }
      return res.status(404).json({ success: false, error: 'Letter not found.' });
    }
    let documentId: string | null = null;
    let filename: string | null = null;
    if (req.file) {
      const { originalname, filename: storedName, size } = req.file;
      const mime = req.file.mimetype || 'application/octet-stream';
      const { storedPath, relativePath } = clientFolderService.storeDocumentFile(letter.client_id, '00_Schriftverkehr', req.file.path, originalname);
      await syncCorrespondenceToDrive(letter.client_id, storedPath, originalname);
      documentId = uuidv4();
      filename = originalname;
      dbService.create({
        id: documentId,
        client_id: letter.client_id,
        category: '00_Schriftverkehr',
        sub_types: ['Antwort auf Rückfrage'],
        original_filename: originalname,
        stored_filename: storedName,
        file_path: storedPath,
        relative_path: relativePath,
        file_checksum: validationService.calculateChecksum(storedPath),
        mime_type: mime,
        size_bytes: size,
        uploaded_at: new Date().toISOString(),
        status: 'NEEDS_ATTENTION',
        staff_notes: `Antwort auf Rückfrage zu Schreiben: ${letter.letter_type}`,
      } as DocumentRecord);
    }
    const result = await correspondenceService.answerQuery(letter.id, {
      text: String(req.body?.answer || req.body?.text || ''),
      documentId,
      filename,
    });
    if (!result.ok) return res.status(400).json({ success: false, error: result.error });
    return res.json({ success: true, correspondence: correspondenceService.toClientView(result.letter!) });
  } catch (err: any) {
    console.error('[POST /api/correspondence/:id/answer] Error:', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// PUT /api/correspondence/:id/mark-paid - client information "I paid" (never changes the status)
app.put('/api/correspondence/:id/mark-paid', async (req: AuthenticatedRequest, res) => {
  try {
    const letter = await correspondenceIfAllowed(req, String(req.params.id));
    if (!letter) return res.status(404).json({ error: 'Letter not found.' });
    const isPaid = req.body?.is_paid !== undefined ? Boolean(req.body.is_paid) : true;
    const updated = await correspondenceService.markPaid(letter.id, isPaid, req.user?.role === 'CLIENT' ? 'Client' : req.user?.name || 'FinTax');
    if (!updated) {
      return res.status(404).json({ error: 'Letter not found.' });
    }
    return res.json({ success: true, correspondence: correspondenceService.toClientView(updated) });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// PUT /api/correspondence/:id - Update letter details, status (NEW/IN_PROGRESS/DONE), or FinTax reply
app.put('/api/correspondence/:id', async (req: AuthenticatedRequest, res) => {
  try {
    if (req.user?.role === 'CLIENT') return res.status(403).json({ error: 'Only FinTax can change a letter.' });
    if (!(await correspondenceIfAllowed(req, String(req.params.id)))) return res.status(404).json({ error: 'Letter not found.' });
    const updated = await correspondenceService.updateLetter(String(req.params.id), req.body || {});
    if (!updated) {
      return res.status(404).json({ error: 'Letter not found.' });
    }
    return res.json({ success: true, correspondence: updated });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// POST /api/correspondence/seed-demo - Seed demo Finanzamt letter (PDF Page 10 example)
// Demo letters are disabled (no demo data in client accounts).
app.post('/api/correspondence/seed-demo', async (_req, res) => {
  res.status(410).json({ error: 'Demo data is disabled.' });
});

// POST /api/correspondence/:id/create-task - 1-Click convert letter to assigned task
app.post('/api/correspondence/:id/create-task', async (req: AuthenticatedRequest, res) => {
  try {
    if (req.user?.role === 'CLIENT') return res.status(403).json({ error: 'Access denied.' });
    if (!(await correspondenceIfAllowed(req, String(req.params.id)))) return res.status(404).json({ error: 'Letter not found.' });
    const result = await correspondenceService.convertToTask(String(req.params.id), req.user?.id || 'staff');
    res.json({
      message: 'Aufgabe aus Behördenschreiben erstellt (Task created from official letter).',
      ...result,
    });
  } catch (err: any) {
    console.error('Create task from correspondence error:', err);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/tasks - List all tasks (supports ?client_id=<id> filtering)
app.get('/api/tasks', async (req, res) => {
  try {
    const clientId = req.query.client_id as string | undefined;
    let query = 'SELECT id, client_id, created_by, title, description, due_date, status, created_at FROM tasks ';
    const params: any[] = [];
    if (clientId) {
      query += 'WHERE client_id = $1 ';
      params.push(clientId);
    }
    query += 'ORDER BY due_date ASC NULLS LAST';
    const tasksRes = await pool.query(query, params);
    res.json(tasksRes.rows);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// --- PAYROLL & LOHNABRECHNUNG (PDF PAGE 9) ---
// GET /api/payroll/overview - Combined payroll dashboard data (employees, company info, action needed)
app.get('/api/payroll/overview', async (req: AuthenticatedRequest, res) => {
  try {
    const clientId = String(req.query.client_id || req.user?.id || '').trim();
    if (!clientId) {
      return res.status(400).json({ error: 'client_id is required.' });
    }
    if (!canAccessClient(req, clientId)) {
      return res.status(403).json({ error: 'Zugriff verweigert (Access denied).' });
    }
    const overview = await payrollService.getOverview(clientId);
    let queries: any[] = [];
    try {
      queries = await adminPayrollService.listQueriesForClient(clientId);
    } catch (qErr: any) {
      console.warn('[Payroll overview] queries failed:', qErr?.message || qErr);
    }
    const actionNeeded = [
      ...queries.map((q) => ({
        type: 'QUERY',
        title: `Question from FinTax${q.emp_name ? `: ${q.emp_name}` : ''}`,
        employee_id: q.emp_id || undefined,
        query_id: q.id,
      })),
      ...(overview.actionNeeded || []),
    ];
    return res.json({ success: true, ...overview, actionNeeded, queries });
  } catch (err: any) {
    console.error('Payroll overview error:', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/payroll/employees/draft - Save or update employee draft at any wizard step
const handleSaveEmployeeDraft = async (req: AuthenticatedRequest, res: express.Response) => {
  try {
    const body = req.body || {};
    const clientId = String(body.client_id || req.user?.id || '').trim();
    if (!clientId) {
      return res.status(400).json({ error: 'client_id is required.' });
    }
    if (!canAccessClient(req, clientId)) {
      return res.status(403).json({ error: 'Zugriff verweigert (Access denied).' });
    }
    const employee = await payrollService.saveEmployeeDraft({
      ...body,
      id: req.params.id || body.id,
      client_id: clientId,
    });
    return res.json({ success: true, employee });
  } catch (err: any) {
    console.error('Save employee draft error:', err);
    return res.status(500).json({ success: false, error: err.message });
  }
};
app.post('/api/payroll/employees/draft', handleSaveEmployeeDraft);
app.put('/api/payroll/employees/:id/draft', handleSaveEmployeeDraft);

// POST /api/payroll/employees/sofortmeldung - Immediate notification (§ 28a Abs. 4 SGB IV)
app.post('/api/payroll/employees/sofortmeldung', async (req: AuthenticatedRequest, res) => {
  try {
    const body = req.body || {};
    const clientId = String(body.client_id || req.user?.id || '').trim();
    const firstName = String(body.first_name || '').trim();
    const lastName = String(body.last_name || '').trim();
    const startDate = String(body.start_date || '').trim();
    if (!clientId || !firstName || !lastName || !startDate) {
      return res.status(400).json({
        success: false,
        error: 'client_id, first_name, last_name and start_date are required.',
      });
    }
    if (!canAccessClient(req, clientId)) {
      return res.status(403).json({ error: 'Zugriff verweigert (Access denied).' });
    }
    const result = await payrollService.createImmediateNotification({
      ...body,
      client_id: clientId,
      first_name: firstName,
      last_name: lastName,
      start_date: startDate,
    });
    return res.status(201).json({ success: true, ...result });
  } catch (err: any) {
    console.error('Sofortmeldung error:', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/payroll/employees/scan-docs - Upload & OCR extract new employee documents
app.post('/api/payroll/employees/scan-docs', upload.array('files', 8), async (req: AuthenticatedRequest, res) => {
  try {
    const files = (req.files as Express.Multer.File[]) || [];
    const clientId = String(req.body?.client_id || req.user?.id || '').trim();
    if (!clientId || files.length === 0) {
      return res.status(400).json({ success: false, error: 'client_id and files are required.' });
    }
    if (!canAccessClient(req, clientId)) {
      return res.status(403).json({ error: 'Zugriff verweigert (Access denied).' });
    }

    let docTypes: string[] = [];
    try {
      docTypes = req.body?.doc_types ? JSON.parse(String(req.body.doc_types)) : [];
    } catch {
      docTypes = [];
    }

    const mappedFiles: Array<{ docType: string; filePath: string; mimeType: string }> = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const docType = docTypes[i] || 'document';
      const { storedPath, relativePath } = clientFolderService.storeDocumentFile(
        clientId,
        '02_LoBu',
        f.path,
        f.originalname
      );
      const docId = uuidv4();
      dbService.create({
        id: docId,
        client_id: clientId,
        category: '02_LoBu',
        sub_types: [docType],
        original_filename: f.originalname,
        stored_filename: f.filename,
        file_path: storedPath,
        relative_path: relativePath,
        file_checksum: validationService.calculateChecksum(storedPath),
        mime_type: f.mimetype,
        size_bytes: f.size,
        uploaded_at: new Date().toISOString(),
        status: 'APPROVED',
        staff_notes: `Employee Onboarding (${docType})`,
      });
      mappedFiles.push({ docType, filePath: storedPath, mimeType: f.mimetype || 'image/jpeg' });
    }

    const extracted = await payrollService.extractEmployeeFieldsFromDocs(mappedFiles);
    return res.json({ success: true, ...extracted });
  } catch (err: any) {
    console.error('Scan employee docs error:', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/payroll/timesheets - List submitted timesheets
app.get('/api/payroll/timesheets', async (req: AuthenticatedRequest, res) => {
  try {
    const clientId = String(req.query.client_id || req.user?.id || '').trim();
    if (!clientId) return res.status(400).json({ error: 'client_id is required.' });
    if (!canAccessClient(req, clientId)) {
      return res.status(403).json({ error: 'Zugriff verweigert (Access denied).' });
    }
    const list = await payrollService.listTimesheets(clientId);
    return res.json({ success: true, timesheets: list });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/payroll/timesheets - Submit monthly hours or upload timesheet file
app.post('/api/payroll/timesheets', upload.single('file'), async (req: AuthenticatedRequest, res) => {
  try {
    const body = req.body || {};
    const clientId = String(body.client_id || req.user?.id || '').trim();
    const period = String(body.period || '').trim();
    const mode = body.mode === 'file' ? 'file' : 'hours';

    if (!clientId || !period) {
      return res.status(400).json({ success: false, error: 'client_id and period are required.' });
    }
    if (!canAccessClient(req, clientId)) {
      return res.status(403).json({ error: 'Zugriff verweigert (Access denied).' });
    }

    let documentId: string | null = null;
    let filename: string | null = null;

    if (req.file) {
      const { storedPath, relativePath } = clientFolderService.storeDocumentFile(
        clientId,
        '02_LoBu',
        req.file.path,
        req.file.originalname
      );
      documentId = uuidv4();
      filename = req.file.originalname;
      dbService.create({
        id: documentId,
        client_id: clientId,
        category: '02_LoBu',
        sub_types: ['Timesheet'],
        original_filename: req.file.originalname,
        stored_filename: req.file.filename,
        file_path: storedPath,
        relative_path: relativePath,
        file_checksum: validationService.calculateChecksum(storedPath),
        mime_type: req.file.mimetype,
        size_bytes: req.file.size,
        uploaded_at: new Date().toISOString(),
        status: 'APPROVED',
        staff_notes: `Stundenzettel ${period}`,
      });
    }

    let hoursJson: Record<string, string> = {};
    if (body.hours_json) {
      try {
        hoursJson = typeof body.hours_json === 'string' ? JSON.parse(body.hours_json) : body.hours_json;
      } catch {
        hoursJson = {};
      }
    }

    const timesheet = await payrollService.submitTimesheet({
      client_id: clientId,
      period,
      mode,
      hours_json: hoursJson,
      document_id: documentId,
      filename,
    });

    return res.status(201).json({ success: true, timesheet });
  } catch (err: any) {
    console.error('Submit timesheet error:', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/payroll/queries - open questions from FinTax (Ask client) for this client
app.get('/api/payroll/queries', async (req: AuthenticatedRequest, res) => {
  try {
    const clientId = String(req.user?.role === 'CLIENT' ? req.user.id : req.query.client_id || '').trim();
    if (!clientId || !canAccessClient(req, clientId)) return res.status(403).json({ success: false, error: 'Zugriff verweigert (Access denied).' });
    const queries = await adminPayrollService.listQueriesForClient(clientId);
    return res.json({ success: true, queries });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'Failed to load questions' });
  }
});

// POST /api/payroll/queries/:itemId/answer - client answers with text and/or photos/files
app.post('/api/payroll/queries/:itemId/answer', upload.array('files', 5), async (req: AuthenticatedRequest, res) => {
  try {
    const clientId = String(req.user?.role === 'CLIENT' ? req.user.id : req.body?.client_id || '').trim();
    if (!clientId || !canAccessClient(req, clientId)) return res.status(403).json({ success: false, error: 'Zugriff verweigert (Access denied).' });
    const itemId = String(req.params.itemId || '');
    const open = await adminPayrollService.listQueriesForClient(clientId);
    if (!open.some((q) => q.id === itemId)) return res.status(404).json({ success: false, error: 'Question not found or already answered.' });

    const files = (req.files as Express.Multer.File[]) || [];
    const stored: Array<{ filename: string; document_id: string }> = [];
    for (const f of files) {
      const { storedPath, relativePath } = clientFolderService.storeDocumentFile(clientId, '02_LoBu', f.path, f.originalname);
      const docId = uuidv4();
      dbService.create({
        id: docId,
        client_id: clientId,
        category: '02_LoBu',
        sub_types: ['Payroll answer'],
        original_filename: f.originalname,
        stored_filename: f.filename,
        file_path: storedPath,
        relative_path: relativePath,
        file_checksum: validationService.calculateChecksum(storedPath),
        mime_type: f.mimetype,
        size_bytes: f.size,
        uploaded_at: new Date().toISOString(),
        status: 'APPROVED',
        staff_notes: 'Payroll – answer to FinTax question',
      });
      stored.push({ filename: f.originalname, document_id: docId });
    }
    const result = await adminPayrollService.answerQuery(clientId, itemId, {
      text: String(req.body?.answer || req.body?.text || ''),
      files: stored,
    });
    if (!result.ok) return res.status(400).json({ success: false, error: result.error });
    return res.json({ success: true });
  } catch (err: any) {
    console.error('[POST /api/payroll/queries/:itemId/answer] Error:', err);
    return res.status(500).json({ success: false, error: err?.message || 'Failed to send answer' });
  }
});

/** Payroll: a CLIENT always works on its own data; staff must name the client. */
function payrollClientId(req: AuthenticatedRequest, requested: any): string {
  if (req.user?.role === 'CLIENT') return String(req.user.id);
  return String(requested || '').trim();
}

/** Loads an employee and checks that the caller may see it. */
async function payrollEmployeeForRequest(req: AuthenticatedRequest, id: string) {
  const employee = await payrollService.getEmployeeById(id);
  if (!employee) return { status: 404 as const, employee: null };
  if (!canAccessClient(req, String(employee.client_id))) return { status: 403 as const, employee: null };
  return { status: 200 as const, employee };
}

// POST /api/payroll/employees - Create a new employee in PostgreSQL
app.post('/api/payroll/employees', async (req: AuthenticatedRequest, res) => {
  try {
    const body = req.body || {};
    const clientId = payrollClientId(req, body.client_id);
    if (clientId && !canAccessClient(req, clientId)) {
      return res.status(403).json({ error: 'Zugriff verweigert (Access denied).' });
    }
    const firstName = String(body.first_name || '').trim();
    const lastName = String(body.last_name || '').trim();

    if (!clientId || !firstName || !lastName) {
      return res.status(400).json({ error: 'client_id, first_name and last_name are required.' });
    }

    const employee = await payrollService.createEmployee({
      ...body,
      client_id: clientId,
      first_name: firstName,
      last_name: lastName,
    });

    return res.status(201).json({
      success: true,
      message: 'Employee created successfully.',
      employee,
    });
  } catch (err: any) {
    console.error('Payroll create employee error:', err);
    return res.status(500).json({ error: err.message });
  }
});

// GET /api/payroll/employees - List employees for a client
app.get('/api/payroll/employees', async (req: AuthenticatedRequest, res) => {
  try {
    const clientId = payrollClientId(req, req.query.client_id);
    if (!clientId || !canAccessClient(req, clientId)) {
      return res.status(403).json({ error: 'Zugriff verweigert (Access denied).' });
    }
    const status = req.query.status as string | undefined;
    const employees = await payrollService.listEmployees(clientId, status);
    return res.json(employees);
  } catch (err: any) {
    console.error('Payroll list employees error:', err);
    return res.status(500).json({ error: err.message });
  }
});

// GET /api/payroll/employees/:id - Get full employee details
app.get('/api/payroll/employees/:id', async (req: AuthenticatedRequest, res) => {
  try {
    const { status, employee } = await payrollEmployeeForRequest(req, String(req.params.id));
    if (!employee) {
      return res.status(status).json({ error: status === 403 ? 'Zugriff verweigert (Access denied).' : 'Employee not found.' });
    }
    return res.json({ success: true, employee });
  } catch (err: any) {
    console.error('Payroll get employee error:', err);
    return res.status(500).json({ error: err.message });
  }
});

// PUT /api/payroll/employees/:id - Update employee details
app.put('/api/payroll/employees/:id', async (req: AuthenticatedRequest, res) => {
  try {
    const check = await payrollEmployeeForRequest(req, String(req.params.id));
    if (!check.employee) {
      return res.status(check.status).json({ error: check.status === 403 ? 'Zugriff verweigert (Access denied).' : 'Employee not found.' });
    }
    const { client_id: _ignoreClient, ...updates } = req.body || {};
    const employee = await payrollService.updateEmployee(String(req.params.id), updates);
    if (!employee) {
      return res.status(404).json({ error: 'Employee not found.' });
    }
    return res.json({ success: true, employee });
  } catch (err: any) {
    console.error('Payroll update employee error:', err);
    return res.status(500).json({ error: err.message });
  }
});

// POST /api/payroll/employees/:id/events - Report sick note, pay/hours change, or leaving
app.post('/api/payroll/employees/:id/events', async (req: AuthenticatedRequest, res) => {
  try {
    const check = await payrollEmployeeForRequest(req, String(req.params.id));
    if (!check.employee) {
      return res.status(check.status).json({ error: check.status === 403 ? 'Zugriff verweigert (Access denied).' : 'Employee not found.' });
    }
    const { type, date, details, wage_amount, hours_per_week, pay_type, leaving_date, employment_type } = req.body || {};
    if (!type || !['SICK_NOTE', 'PAY_CHANGE', 'LEAVING'].includes(type)) {
      return res.status(400).json({ error: 'Valid event type (SICK_NOTE, PAY_CHANGE, LEAVING) is required.' });
    }
    const employee = await payrollService.addEmployeeEvent(String(req.params.id), type, {
      date,
      details,
      wage_amount,
      hours_per_week,
      pay_type,
      leaving_date,
      employment_type: employment_type ? String(employment_type).slice(0, 64) : undefined,
    });
    if (!employee) {
      return res.status(404).json({ error: 'Employee not found.' });
    }
    return res.json({ success: true, employee });
  } catch (err: any) {
    console.error('Payroll employee event error:', err);
    return res.status(500).json({ error: err.message });
  }
});

// POST /api/payroll/submit - Client submits new employee or monthly variable hours/bonuses
app.post('/api/payroll/submit', async (req: AuthenticatedRequest, res) => {
  try {
    const { employee_name, submission_type, period, data } = req.body || {};
    const client_id = payrollClientId(req, req.body?.client_id);
    if (!client_id || !canAccessClient(req, client_id)) {
      return res.status(403).json({ error: 'Zugriff verweigert (Access denied).' });
    }
    if (!employee_name || !submission_type || !period) {
      return res.status(400).json({ error: 'Mitarbeitername, Typ und Abrechnungsmonat erforderlich.' });
    }
    const result = await payrollService.createSubmission(client_id, employee_name, submission_type, period, data || {});
    return res.status(201).json({
      message: 'Lohndaten erfolgreich übermittelt (Payroll data submitted successfully).',
      submission: result,
    });
  } catch (err: any) {
    console.error('Payroll submit error:', err);
    return res.status(500).json({ error: err.message });
  }
});

// GET /api/payroll/submissions - List submissions (staff or client)
app.get('/api/payroll/submissions', async (req: AuthenticatedRequest, res) => {
  try {
    const clientId = payrollClientId(req, req.query.client_id) || undefined;
    if (req.user?.role === 'CLIENT' && !clientId) return res.status(403).json({ error: 'Zugriff verweigert (Access denied).' });
    const submissions = await payrollService.getSubmissions(clientId);
    return res.json(submissions);
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// PUT /api/payroll/submissions/:id/approve - Staff verifies & creates official payslip
app.put('/api/payroll/submissions/:id/approve', async (req: AuthenticatedRequest, res) => {
  try {
    if (req.user?.role !== 'ADMIN' && req.user?.role !== 'STAFF') {
      return res.status(403).json({ error: 'Zugriff verweigert (Access denied).' });
    }
    const { staff_notes } = req.body;
    const result = await payrollService.approveSubmission(String(req.params.id), staff_notes);
    return res.json({
      message: 'Lohnabrechnung erfolgreich erstellt und freigegeben (Payslip issued and approved).',
      ...result,
    });
  } catch (err: any) {
    console.error('Payroll approve error:', err);
    return res.status(500).json({ error: err.message });
  }
});

// GET /api/payroll/payslips - View client payslips
app.get('/api/payroll/payslips', async (req: AuthenticatedRequest, res) => {
  try {
    const clientId = payrollClientId(req, req.query.client_id) || undefined;
    if (req.user?.role === 'CLIENT' && !clientId) return res.status(403).json({ error: 'Zugriff verweigert (Access denied).' });
    const payslips = await payrollService.getPayslips(clientId);
    return res.json(payslips);
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// POST /api/payroll/seed-demo - Seed realistic German payroll cases
app.post('/api/payroll/seed-demo', async (_req, res) => {
  // Demo data is not allowed on the live system.
  return res.status(410).json({ error: 'Demo payroll data is disabled.' });
});
app.post('/api/payroll/seed-demo-disabled', async (_req, res) => {
  try {
    if (String(process.env.ALLOW_PAYROLL_DEMO || '') !== 'yes') return res.status(410).json({ error: 'disabled' });
    const items = await payrollService.seedDemoData();
    return res.json({
      message: 'Demo-Lohndaten erfolgreich initialisiert (Demo payroll records initialized).',
      count: items.length,
      items,
    });
  } catch (err: any) {
    console.error('Seed demo payroll error:', err);
    return res.status(500).json({ error: err.message });
  }
});

// --- ADMIN & GOVERNANCE ENDPOINTS (PHASE 4) ---
// GET /api/admin/client-overview - Main Mandantenübersicht (10-column matrix, KPIs, dunning flags, archive)
app.get('/api/admin/client-overview', async (req, res) => {
  try {
    const search = req.query.search ? String(req.query.search) : '';
    const filter = (req.query.filter ? String(req.query.filter) : 'all') as 'all' | 'complete' | 'in_progress' | 'open';
    const sortBy = (req.query.sortBy ? String(req.query.sortBy) : 'client_number') as 'client_number' | 'name' | 'progress';
    const sortDir = (req.query.sortDir ? String(req.query.sortDir) : 'asc') as 'asc' | 'desc';
    const ar = req as AuthenticatedRequest;
    const allowClient = ar.user?.role === 'STAFF' ? (cid: string) => canAccessClient(ar, cid) : undefined;
    const data = await clientOverviewService.getOverview({ search, filter, sortBy, sortDir, tenantId: requestTenant(ar), allowClient });
    return res.json(data);
  } catch (err: any) {
    console.error('[GET /api/admin/client-overview] Error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to load client overview' });
  }
});

// POST /api/admin/client-overview - "+ New client" (creates dossier + Vault/Drive template folders)
app.post('/api/admin/client-overview', async (req: AuthenticatedRequest, res) => {
  try {
    const ip = req.ip || req.socket.remoteAddress || '127.0.0.1';
    const result = await clientOverviewService.createNewClient(req.body || {}, { adminId: req.user?.id, ip });
    if (!result.ok) {
      return res.status(400).json(result);
    }
    // "Team" chosen in the form: a staff member of this office gets the new client assigned
    const teamUserId = String(req.body?.team_user_id || '').trim();
    const newClientId = String((result as any).client?.client_id || (result as any).client_id || '').trim();
    if (teamUserId && newClientId) {
      try {
        await tenantService.reload();
        const mine = tenantService.usersOfTenant(requestTenant(req));
        if (mine.has(teamUserId) && tenantService.roleOf(teamUserId) === 'STAFF' && mine.has(newClientId)) {
          await adminService.assignStaff(teamUserId, newClientId, req.user?.id || 'admin', ip);
          await staffAccessService.reload();
        }
      } catch (assignErr: any) {
        console.warn('[New client] staff assignment failed:', assignErr?.message || assignErr);
      }
    }
    return res.status(201).json(result);
  } catch (err: any) {
    console.error('[POST /api/admin/client-overview] Error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to create client' });
  }
});

// GET /api/admin/client-overview/:clientId - Single Client Page (Mandant dossier)
app.get('/api/admin/client-overview/:clientId', async (req, res) => {
  try {
    const client = await clientOverviewService.getClientDossier(String(req.params.clientId || ''));
    if (!client) {
      return res.status(404).json({ ok: false, error: 'Client not found' });
    }
    return res.json({ ok: true, client });
  } catch (err: any) {
    console.error('[GET /api/admin/client-overview/:clientId] Error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to load client dossier' });
  }
});

// PATCH /api/admin/client-overview/:clientId - save_one (two-way doc/task toggles, values, contact, comment)
app.patch('/api/admin/client-overview/:clientId', async (req, res) => {
  try {
    // Name and login email may only be changed by an ADMIN (staff can still tick documents/tasks).
    const body = req.body || {};
    if ((req as any).user?.role === 'STAFF' && (body.info?.name !== undefined || body.contact?.email !== undefined)) {
      return res.status(403).json({ ok: false, error: 'Only an administrator can change the client name or login email.' });
    }
    const result = await clientOverviewService.updateClientDossier(String(req.params.clientId || ''), req.body || {});
    if (!result.ok) {
      return res.status(400).json(result);
    }
    return res.json(result);
  } catch (err: any) {
    console.error('[PATCH /api/admin/client-overview/:clientId] Error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to update client dossier' });
  }
});

// POST /api/admin/client-overview/:clientId/upload-doc - Direct Staff Upload ("scan" or "by_office") into 00_Stammdaten
app.post('/api/admin/client-overview/:clientId/upload-doc', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ ok: false, error: 'No document file uploaded.' });
    }
    const clientId = String(req.params.clientId || '');
    const docKey = String(req.body?.doc_key || '').trim() as any;
    const rawSource = String(req.body?.file_source || 'scan').trim();
    const fileSource: 'scan' | 'by_office' = rawSource === 'by_office' ? 'by_office' : 'scan';

    // Run fast OCR value extraction if this document holds IBAN / Tax Number / Tax ID / BG / CoNo
    const ocrKeyMap: Record<string, string> = {
      iban: 'bank_account',
      tax_number: 'tax_number',
      tax_id: 'shareholder_tax_ids',
      bg: 'bg_insurance',
      company_number: 'employer_number',
    };
    let extractedValues: Record<string, string> = {};
    const masterItemKey = ocrKeyMap[docKey];
    if (masterItemKey) {
      try {
        extractedValues = await Promise.race([
          companyMasterDataService.extractFieldsForMasterItem(
            masterItemKey,
            req.file.path,
            req.file.mimetype || 'application/pdf'
          ),
          new Promise<Record<string, string>>((r) => setTimeout(() => r({}), 6000)),
        ]);
      } catch {}
    }

    const result = await clientOverviewService.attachStaffDocument(clientId, {
      docKey,
      fileSource,
      tempFilePath: req.file.path,
      originalFilename: req.file.originalname,
      mimeType: req.file.mimetype || 'application/pdf',
      sizeBytes: req.file.size || 0,
      extractedValues,
    });
    if (!result.ok) {
      return res.status(400).json(result);
    }
    return res.json(result);
  } catch (err: any) {
    console.error('[POST /api/admin/client-overview/:clientId/upload-doc] Error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to upload document' });
  }
});

// DELETE /api/admin/client-overview/:clientId - delete client completely (login, data, vault + Google Drive folder)
// Body: { confirm_client_number } must equal the client number.
app.delete('/api/admin/client-overview/:clientId', async (req: AuthenticatedRequest, res) => {
  try {
    const ip = req.ip || req.socket.remoteAddress || '127.0.0.1';
    const result = await clientOverviewService.deleteClientCompletely(
      String(req.params.clientId),
      String(req.body?.confirm_client_number || ''),
      { adminId: req.user?.id, ip }
    );
    if (!result.ok) return res.status(400).json(result);
    return res.json(result);
  } catch (err: any) {
    console.error('[DELETE /api/admin/client-overview/:clientId] Error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to delete client' });
  }
});

// POST /api/admin/client-overview/:clientId/archive - move_to_archiv / move_to_aktiv + folder move
app.post('/api/admin/client-overview/:clientId/archive', async (req, res) => {
  try {
    const archive = Boolean(req.body?.archive);
    const result = await clientOverviewService.setClientArchiveStatus(String(req.params.clientId || ''), archive);
    if (!result.ok) {
      return res.status(400).json(result);
    }
    return res.json(result);
  } catch (err: any) {
    console.error('[POST /api/admin/client-overview/:clientId/archive] Error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to update archive status' });
  }
});

// PATCH /api/admin/client-overview-settings - Update dunning red-flag threshold setting
app.patch('/api/admin/client-overview-settings', (req, res) => {
  const next = clientOverviewService.setDunningThreshold(Number(req.body?.dunning_threshold || 2));
  return res.json({ ok: true, dunning_threshold: next });
});

// ==========================================
// --- ADMIN CLIENT IMPORT CENTER ---
// ==========================================
app.post('/api/admin/client-import/preview', async (req, res) => {
  try {
    const result = await clientImportService.preview(req.body?.rows, {
      defaultPassword: req.body?.defaultPassword,
      autoGeneratePasswords: Boolean(req.body?.autoGeneratePasswords),
      autoAssignNumbers: Boolean(req.body?.autoAssignNumbers),
    });
    if (!result.ok) return res.status(400).json(result);
    return res.json(result);
  } catch (err: any) {
    console.error('[POST /api/admin/client-import/preview] Error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to validate import rows' });
  }
});

app.post('/api/admin/client-import/commit', async (req: AuthenticatedRequest, res) => {
  try {
    const ip = req.ip || req.socket.remoteAddress || '127.0.0.1';
    const result = await clientImportService.commit(
      req.body?.rows,
      {
        defaultPassword: req.body?.defaultPassword,
        autoGeneratePasswords: Boolean(req.body?.autoGeneratePasswords),
        autoAssignNumbers: Boolean(req.body?.autoAssignNumbers),
      },
      { adminId: req.user?.id, ip }
    );
    if (!result.ok) return res.status(400).json(result);
    return res.json(result);
  } catch (err: any) {
    console.error('[POST /api/admin/client-import/commit] Error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to import clients' });
  }
});

// ==========================================
// --- ADMIN TO-DOS & DEADLINES ("Screen: todos" & "Screen: todo") ---
// ==========================================
app.get('/api/admin/todos', async (req, res) => {
  try {
    const filter = (req.query.filter ? String(req.query.filter) : 'all_open') as
      | 'all_open'
      | 'overdue'
      | 'next_14_days';
    const overview = await clientOverviewService.getOverview({ tenantId: requestTenant(req as AuthenticatedRequest) });
    const data = await clientTodoService.getAllClientsOverview(
      overview.clients.map((c) => ({
        client_id: c.client_id,
        client_number: c.client_number,
        name: c.name,
        legal_form: c.legal_form,
      })),
      filter
    );
    return res.json(data);
  } catch (err: any) {
    console.error('[GET /api/admin/todos] Error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to load to-dos' });
  }
});

app.get('/api/admin/todos/:clientId', async (req, res) => {
  try {
    const dossier = await clientOverviewService.getClientDossier(String(req.params.clientId || ''));
    if (!dossier) {
      return res.status(404).json({ ok: false, error: 'Client not found' });
    }
    const page = await clientTodoService.getClientTodoPage({
      client_id: dossier.client_id,
      client_number: dossier.client_number,
      name: dossier.name,
      legal_form: dossier.legal_form,
    });
    return res.json(page);
  } catch (err: any) {
    console.error('[GET /api/admin/todos/:clientId] Error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to load client to-dos' });
  }
});

app.patch('/api/admin/todos/:clientId/config', async (req, res) => {
  try {
    const dossier = await clientOverviewService.getClientDossier(String(req.params.clientId || ''));
    if (!dossier) {
      return res.status(404).json({ ok: false, error: 'Client not found' });
    }
    const page = await clientTodoService.updateClientConfig(
      {
        client_id: dossier.client_id,
        client_number: dossier.client_number,
        name: dossier.name,
        legal_form: dossier.legal_form,
      },
      req.body || {}
    );
    return res.json(page);
  } catch (err: any) {
    console.error('[PATCH /api/admin/todos/:clientId/config] Error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to update to-do config' });
  }
});

app.patch('/api/admin/todos/:clientId/cell', async (req, res) => {
  try {
    const dossier = await clientOverviewService.getClientDossier(String(req.params.clientId || ''));
    if (!dossier) {
      return res.status(404).json({ ok: false, error: 'Client not found' });
    }
    const cellKey = String(req.body?.cell_key || '').trim();
    const status = String(req.body?.status || 'open').trim() as 'open' | 'in_progress' | 'done';
    if (!cellKey) {
      return res.status(400).json({ ok: false, error: 'cell_key is required' });
    }
    const page = await clientTodoService.updateCellStatus(
      {
        client_id: dossier.client_id,
        client_number: dossier.client_number,
        name: dossier.name,
        legal_form: dossier.legal_form,
      },
      cellKey,
      status
    );
    return res.json(page);
  } catch (err: any) {
    console.error('[PATCH /api/admin/todos/:clientId/cell] Error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to update cell status' });
  }
});

// ==========================================
// --- ADMIN CRM ("Screen: crm") ---
// ==========================================
app.get('/api/admin/crm', async (req, res) => {
  try {
    const overview = await clientOverviewService.getOverview({ tenantId: requestTenant(req as AuthenticatedRequest) });
    const data = await clientCrmService.listClientsOverview(
      overview.clients.map((c) => ({
        client_id: c.client_id,
        client_number: c.client_number,
        name: c.name,
        industry: c.industry,
        email: c.email,
        phone: c.phone,
      }))
    );
    return res.json(data);
  } catch (err: any) {
    console.error('[GET /api/admin/crm] Error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to load CRM list' });
  }
});

app.get('/api/admin/crm/:clientId', async (req, res) => {
  try {
    const dossier = await clientOverviewService.getClientDossier(String(req.params.clientId || ''));
    if (!dossier) return res.status(404).json({ ok: false, error: 'Client not found' });
    const detail = await clientCrmService.getClientCrmDetail(dossier);
    return res.json(detail);
  } catch (err: any) {
    console.error('[GET /api/admin/crm/:clientId] Error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to load CRM detail' });
  }
});

app.post('/api/admin/crm/:clientId/contacts', async (req, res) => {
  try {
    const dossier = await clientOverviewService.getClientDossier(String(req.params.clientId || ''));
    if (!dossier) return res.status(404).json({ ok: false, error: 'Client not found' });
    const result = await clientCrmService.addContact(dossier, req.body || {});
    if (!result.ok) return res.status(400).json(result);
    const detail = await clientCrmService.getClientCrmDetail(dossier);
    return res.json(detail);
  } catch (err: any) {
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to add contact' });
  }
});

app.post('/api/admin/crm/:clientId/actions', async (req, res) => {
  try {
    const dossier = await clientOverviewService.getClientDossier(String(req.params.clientId || ''));
    if (!dossier) return res.status(404).json({ ok: false, error: 'Client not found' });
    const input = { ...(req.body || {}) };
    // CRM "Write email" with send_email: really send it (to the chosen contact or another address), then log it.
    if (input.channel === 'email' && input.send_email) {
      const subject = String(input.title || '').trim();
      if (!subject) return res.status(400).json({ ok: false, error: 'Subject is required.' });
      let recipients: string[] = [];
      let contactName = '';
      if (String(input.to || '').trim()) {
        recipients = smtpMailService.parseEmailList(String(input.to));
      } else {
        const crm = await clientCrmService.getClientCrmDetail(dossier);
        const ct = (crm.contacts || []).find((x: any) => x.id === input.contact_id);
        if (ct?.email) {
          recipients = [String(ct.email).trim().toLowerCase()];
          contactName = ct.name;
        } else if (!input.contact_id && dossier.email) {
          recipients = [String(dossier.email).trim().toLowerCase()];
        }
      }
      if (!recipients.length) return res.status(400).json({ ok: false, error: 'No recipient email. Choose a contact with an email or enter another address.' });
      if (recipients.length > 10) return res.status(400).json({ ok: false, error: 'Max. 10 recipients.' });
      const bad = recipients.find((r) => !smtpMailService.isValidEmail(r));
      if (bad) return res.status(400).json({ ok: false, error: `Invalid email: ${bad}` });
      const sent = await smtpMailService.sendMail({
        to: recipients,
        subject,
        text: String(input.body || ''),
        replyTo: String(process.env.SMTP_REPLY_TO || (req as any).user?.email || ''),
      });
      if (!sent.ok) return res.status(502).json({ ok: false, error: sent.error || 'Email could not be sent' });
      input.direction = 'outgoing';
      input.contact_name = contactName ? `${contactName} <${recipients.join(', ')}>` : recipients.join(', ');
      delete input.to;
      delete input.send_email;
    }
    const result = await clientCrmService.logAction(dossier, input);
    if (!result.ok) return res.status(400).json(result);
    const detail = await clientCrmService.getClientCrmDetail(dossier);
    return res.json(detail);
  } catch (err: any) {
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to log CRM action' });
  }
});

app.post('/api/admin/crm/:clientId/followups', async (req, res) => {
  try {
    const dossier = await clientOverviewService.getClientDossier(String(req.params.clientId || ''));
    if (!dossier) return res.status(404).json({ ok: false, error: 'Client not found' });
    const result = await clientCrmService.createFollowUp(dossier, req.body || {});
    if (!result.ok) return res.status(400).json(result);
    const detail = await clientCrmService.getClientCrmDetail(dossier);
    return res.json(detail);
  } catch (err: any) {
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to create follow-up' });
  }
});

app.patch('/api/admin/crm/:clientId/followups/:followUpId/done', async (req, res) => {
  try {
    const dossier = await clientOverviewService.getClientDossier(String(req.params.clientId || ''));
    if (!dossier) return res.status(404).json({ ok: false, error: 'Client not found' });
    const result = await clientCrmService.markFollowUpDone(
      dossier,
      String(req.params.followUpId || ''),
      req.body?.actor || 'M. Niazi'
    );
    if (!result.ok) return res.status(400).json(result);
    const detail = await clientCrmService.getClientCrmDetail(dossier);
    return res.json(detail);
  } catch (err: any) {
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to complete follow-up' });
  }
});

app.post('/api/admin/crm/:clientId/appointments', async (req, res) => {
  try {
    const dossier = await clientOverviewService.getClientDossier(String(req.params.clientId || ''));
    if (!dossier) return res.status(404).json({ ok: false, error: 'Client not found' });
    const result = await clientCrmService.createAppointment(dossier, req.body || {});
    if (!result.ok) return res.status(400).json(result);
    const detail = await clientCrmService.getClientCrmDetail(dossier);
    return res.json(detail);
  } catch (err: any) {
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to create appointment' });
  }
});

// ==========================================
// --- ADMIN CALENDAR ("Screen: cal") ---
// ==========================================
app.get('/api/admin/calendar', async (req, res) => {
  try {
    const view = (req.query.view === 'my' ? 'my' : 'team') as 'team' | 'my';
    const signedInAs = (req.query.person ? String(req.query.person) : 'M. Niazi') as any;
    const peopleRaw = req.query.people ? String(req.query.people) : '';
    const peopleFilter = peopleRaw
      ? (peopleRaw.split(',').map((s) => s.trim()).filter(Boolean) as any[])
      : undefined;

    const data = await clientCalendarService.getCalendarView({
      view,
      signedInAs,
      peopleFilter,
    });
    return res.json(data);
  } catch (err: any) {
    console.error('[GET /api/admin/calendar] Error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to load calendar' });
  }
});

app.post('/api/admin/calendar', async (req, res) => {
  try {
    const result = await clientCalendarService.createEvent(req.body || {});
    if (!result.ok) return res.status(400).json(result);
    return res.status(201).json(result);
  } catch (err: any) {
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to create appointment' });
  }
});

app.patch('/api/admin/calendar/:id', async (req, res) => {
  try {
    if (String(req.params.id || '').startsWith(GOOGLE_EVENT_PREFIX)) {
      return res.status(400).json({ ok: false, error: 'This entry comes from Google Calendar – please change it in Google Calendar.' });
    }
    const result = await clientCalendarService.updateEvent(String(req.params.id || ''), req.body || {});
    if (!result.ok) return res.status(400).json(result);
    return res.json(result);
  } catch (err: any) {
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to update appointment' });
  }
});

app.delete('/api/admin/calendar/:id', async (req, res) => {
  try {
    if (String(req.params.id || '').startsWith(GOOGLE_EVENT_PREFIX)) {
      return res.status(400).json({ ok: false, error: 'This entry comes from Google Calendar – please delete it in Google Calendar.' });
    }
    const deleted = await clientCalendarService.deleteEventById(String(req.params.id || ''));
    if (!deleted) return res.status(404).json({ ok: false, error: 'Appointment not found' });
    return res.json({ ok: true });
  } catch (err: any) {
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to delete appointment' });
  }
});

app.post('/api/admin/calendar/:id/respond', async (req, res) => {
  try {
    const action = req.body?.action === 'propose' ? 'propose' : 'confirm';
    const result = await clientCalendarService.respondToRequest(
      String(req.params.id || ''),
      action,
      req.body?.proposed
    );
    if (!result.ok) return res.status(400).json(result);
    return res.json(result);
  } catch (err: any) {
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to respond to request' });
  }
});

// ==========================================
// --- GOOGLE CALENDAR (two-way sync per staff member) ---
// ==========================================
const gcalStaffOnly = requireRole('ADMIN', 'STAFF');

app.get('/api/gcal/status', gcalStaffOnly, (req: AuthenticatedRequest, res) => {
  return res.json({ ok: true, ...googleCalendarService.status(String(req.user!.id)) });
});

app.get('/api/gcal/connect-url', gcalStaffOnly, (req: AuthenticatedRequest, res) => {
  try {
    const url = googleCalendarService.authUrl({ id: String(req.user!.id), name: String(req.user!.name || '') });
    return res.json({ ok: true, url });
  } catch (err: any) {
    return res.status(400).json({ ok: false, error: err?.message || 'Google Calendar is not set up.' });
  }
});

// Google redirects the browser here (no FinTax login header) – the signed "state" says who it is.
app.get('/api/gcal/callback', async (req, res) => {
  const esc = (t: string) => String(t || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
  let result: { ok: boolean; error?: string; email?: string };
  if (req.query.error) {
    result = { ok: false, error: req.query.error === 'access_denied' ? 'Access was not allowed in Google.' : String(req.query.error) };
  } else {
    try {
      result = await googleCalendarService.handleCallback(String(req.query.code || ''), String(req.query.state || ''));
    } catch (err: any) {
      result = { ok: false, error: err?.message || 'Google sign-in failed.' };
    }
  }
  const msg = JSON.stringify({ type: 'fintax-gcal', ok: result.ok, error: result.error || null, email: result.email || null });
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  return res.send(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>FinTax · Google Calendar</title></head>
<body style="font-family:system-ui,sans-serif;padding:2rem;color:#0f172a">
<h2>${result.ok ? '✅ Google Calendar connected' : '❌ Google Calendar not connected'}</h2>
<p>${result.ok ? esc(result.email || '') : esc(result.error || '')}</p>
<p>You can close this window.</p>
<script>
try { if (window.opener) { window.opener.postMessage(${msg.replace(/</g, '\\u003c')}, '*'); setTimeout(function(){ window.close(); }, 1200); } } catch (e) {}
</script>
</body></html>`);
});

app.post('/api/gcal/disconnect', gcalStaffOnly, async (req: AuthenticatedRequest, res) => {
  try {
    const r = await googleCalendarService.disconnect(String(req.user!.id));
    return res.json(r);
  } catch (err: any) {
    return res.status(500).json({ ok: false, error: err?.message || 'Disconnect failed' });
  }
});

app.post('/api/gcal/sync', gcalStaffOnly, async (req: AuthenticatedRequest, res) => {
  const r = await googleCalendarService.syncNow(String(req.user!.id));
  return res.status(r.ok ? 200 : 400).json(r);
});

// ==========================================
// --- CLIENT APP APPOINTMENTS ---
// ==========================================
async function resolveAppointmentClient(req: AuthenticatedRequest, requested: string): Promise<{
  ref: { client_id: string; client_number: string | null; client_name: string };
  teamMember: string | null;
} | null> {
  const clientId = req.user?.role === 'CLIENT' ? req.user.id : String(requested || '').trim();
  if (!clientId || !canAccessClient(req, clientId)) return null;
  let name = '';
  let number: string | null = null;
  try {
    const uRes = await pool.query('SELECT name, client_number FROM users WHERE id = $1 LIMIT 1', [clientId]);
    if (uRes.rows[0]) {
      name = String(uRes.rows[0].name || '').trim();
      number = uRes.rows[0].client_number ? String(uRes.rows[0].client_number) : null;
    }
  } catch (err: any) {
    console.warn('[appointments] client lookup failed:', err?.message || err);
  }
  let teamMember: string | null = null;
  try {
    const dossier: any = await clientOverviewService.getClientDossier(clientId);
    if (dossier) {
      teamMember = String(dossier.team_member || '').trim() || null;
      if (!name) name = String(dossier.name || dossier.company_name || '').trim();
      if (!number && dossier.client_number) number = String(dossier.client_number);
    }
  } catch {}
  return { ref: { client_id: clientId, client_number: number, client_name: name || clientId }, teamMember };
}

// GET /api/appointments – the client's own appointments (upcoming / past / next)
app.get('/api/appointments', async (req: AuthenticatedRequest, res) => {
  try {
    const who = await resolveAppointmentClient(req, String(req.query.client_id || ''));
    if (!who) return res.status(403).json({ success: false, error: 'Access denied.' });
    const data = await clientCalendarService.listForClient(who.ref);
    return res.json({ success: true, time_zone: 'Europe/Berlin', ...data });
  } catch (err: any) {
    console.error('[GET /api/appointments] Error:', err);
    return res.status(500).json({ success: false, error: err?.message || 'Failed to load appointments' });
  }
});

// GET /api/appointments/slots – free times for the next working days
app.get('/api/appointments/slots', async (req: AuthenticatedRequest, res) => {
  try {
    const who = await resolveAppointmentClient(req, String(req.query.client_id || ''));
    if (!who) return res.status(403).json({ success: false, error: 'Access denied.' });
    const days = await clientCalendarService.getFreeSlots({ teamMember: who.teamMember });
    return res.json({ success: true, time_zone: 'Europe/Berlin', days });
  } catch (err: any) {
    console.error('[GET /api/appointments/slots] Error:', err);
    return res.status(500).json({ success: false, error: err?.message || 'Failed to load free times' });
  }
});

// POST /api/appointments/book – booking request; FinTax confirms it in the admin calendar
app.post('/api/appointments/book', async (req: AuthenticatedRequest, res) => {
  try {
    const who = await resolveAppointmentClient(req, String(req.body?.client_id || ''));
    if (!who) return res.status(403).json({ success: false, error: 'Access denied.' });
    const result = await clientCalendarService.bookForClient(who.ref, {
      topic: req.body?.topic,
      meeting_type: req.body?.meeting_type,
      start_utc: req.body?.start_utc,
      message: req.body?.message,
      teamMember: who.teamMember,
    });
    if (!result.ok) return res.status(400).json({ success: false, error: result.error });
    return res.status(201).json({ success: true, appointment: result.appointment });
  } catch (err: any) {
    console.error('[POST /api/appointments/book] Error:', err);
    return res.status(500).json({ success: false, error: err?.message || 'Booking failed' });
  }
});

// ==========================================
// --- ADMIN CONTRACTS QUEUE ("Screen: a_vert") ---
// ==========================================
app.get('/api/admin/contracts-queue', async (req, res) => {
  try {
    const status = req.query.status ? String(req.query.status) : 'open';
    const search = req.query.search ? String(req.query.search) : '';
    const clientId = req.query.clientId ? String(req.query.clientId) : '';
    const data = await adminContractsQueueService.listQueue({ status, search, clientId });
    // only contracts of clients in the Client overview (not of deleted / demo accounts)
    const overview = await overviewClientList(requestTenant(req as AuthenticatedRequest));
    data.items = data.items.filter((it: any) => inOverview(overview, it.client_id, it.client_number));
    // open items per client (for the client list on the left)
    const openAll = (await adminContractsQueueService.listQueue({ status: 'open' })).items.filter((it: any) =>
      inOverview(overview, it.client_id, it.client_number)
    );
    data.open_count = openAll.length;
    return res.json({
      ...data,
      clients: overview.map((c) => ({
        ...c,
        open_count: openAll.filter((it: any) => it.client_id === c.client_id || (!!c.client_number && it.client_number === c.client_number)).length,
      })),
    });
  } catch (err: any) {
    console.error('[GET /api/admin/contracts-queue] Error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to load contracts queue' });
  }
});

// GET /api/admin/contracts-queue/:id/document?ref=contract:<id>|reply:<n> – open the uploaded contract / answer file
app.get('/api/admin/contracts-queue/:id/document', async (req, res) => {
  try {
    const ref = String(req.query.ref || '');
    const found = await adminContractsQueueService.resolveDocumentPath(String(req.params.id || ''), ref);
    if (!found) return res.status(404).json({ error: 'Document not found.' });
    const resolved = path.resolve(found.path);
    // only files inside the vault are served
    if (!resolved.startsWith(path.resolve(vaultDir) + path.sep)) {
      return res.status(403).json({ error: 'Access denied.' });
    }
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(found.filename)}"`);
    return res.sendFile(resolved);
  } catch (err: any) {
    console.error('[GET /api/admin/contracts-queue/:id/document] Error:', err);
    return res.status(500).json({ error: err?.message || 'Failed to open document' });
  }
});

// POST /api/admin/contracts-queue/:id/reread – read the uploaded contract again (OCR + AI)
app.post('/api/admin/contracts-queue/:id/reread', async (req: AuthenticatedRequest, res) => {
  try {
    const result = await adminContractsQueueService.rereadDocument(String(req.params.id || ''), req.user?.name || 'Admin');
    if (!result.ok) return res.status(400).json(result);
    return res.json(result);
  } catch (err: any) {
    console.error('[POST /api/admin/contracts-queue/:id/reread] Error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to read document' });
  }
});

app.patch('/api/admin/contracts-queue/:id', async (req, res) => {
  try {
    const result = await adminContractsQueueService.updateItem(String(req.params.id || ''), req.body || {});
    if (!result.ok) return res.status(400).json(result);
    if (req.body?.action === 'ask_client' && result.item?.client_id) {
      pushService.notifyClient(String(result.item.client_id), 'question', {
        body: String(req.body?.query_message || '').trim() || undefined,
        screen: 'contracts',
      });
    }
    return res.json(result);
  } catch (err: any) {
    console.error('[PATCH /api/admin/contracts-queue/:id] Error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to update contract item' });
  }
});

// ==========================================
// --- ADMIN CORRESPONDENCE QUEUE ("Screen: a_post") ---
// ==========================================
app.get('/api/admin/correspondence-queue', async (req, res) => {
  try {
    const status = req.query.status ? String(req.query.status) : 'open';
    const search = req.query.search ? String(req.query.search) : '';
    const clientId = req.query.clientId ? String(req.query.clientId) : '';
    const data = await adminCorrespondenceQueueService.listQueue({ status, search, clientId, overview: await overviewClientList(requestTenant(req as AuthenticatedRequest)) });
    return res.json(data);
  } catch (err: any) {
    console.error('[GET /api/admin/correspondence-queue] Error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to load correspondence queue' });
  }
});

app.patch('/api/admin/correspondence-queue/:id', async (req: AuthenticatedRequest, res) => {
  try {
    const result = await adminCorrespondenceQueueService.updateItem(String(req.params.id || ''), {
      ...(req.body || {}),
      actor: req.user?.name || req.body?.actor || 'FinTax',
    });
    if (!result.ok) return res.status(400).json(result);
    return res.json(result);
  } catch (err: any) {
    console.error('[PATCH /api/admin/correspondence-queue/:id] Error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to update correspondence item' });
  }
});

// ==========================================
// --- ADMIN BOOKKEEPING ("Screen: a_fibu" — Real Data via bankMonthService + Review Gate) ---
// ==========================================
const adminBookkeepingHelpers = {
  loadBankAccountsSafe,
  bankClientDocs,
  bankStatementTexts,
  loadBankMonthScope,
  // List view: cached results only. Never computes and never queues a background export – each month export
  // can take 20-55 s and blocks the server. A month is computed when someone opens that client (or its Review Gate).
  loadBankMonthScopeCachedOnly: (clientId: string, year: number, month: number) => {
    const cached = monthGateCache.get(`${clientId}|${year}|${month}`);
    return cached?.data ?? null;
  },
  invalidateMonthGate: (cid: string, y: number, m: number) => {
    monthGateCache.delete(`${cid}|${y}|${m}`);
  },
};

/** The clients shown in the Client overview (active). Payroll, bookkeeping and contracts list only these. */
async function overviewClientList(tenantId?: string | null): Promise<Array<{ client_id: string; client_number: string; name: string }>> {
  const store = await clientOverviewService.loadAllRecords();
  return Object.values(store)
    .filter((r: any) => r && r.status !== 'archiv' && r.client_id)
    .filter((r: any) => tenantId === undefined || tenantService.clientInTenant(tenantId, String(r.client_id)))
    .map((r: any) => ({ client_id: String(r.client_id), client_number: String(r.client_number || ''), name: String(r.name || r.client_id) }))
    .sort((a, b) => a.client_number.localeCompare(b.client_number, undefined, { numeric: true }));
}

function inOverview(list: Array<{ client_id: string; client_number: string }>, clientId: string, clientNumber?: string): boolean {
  const id = String(clientId || '').trim();
  const no = String(clientNumber || '').trim();
  return list.some((c) => c.client_id === id || (!!no && c.client_number === no && !!c.client_number));
}

app.get('/api/admin/bookkeeping', async (req: AuthenticatedRequest, res) => {
  try {
    const search = req.query.search ? String(req.query.search) : '';
    const data = await adminBookkeepingService.listClients(adminBookkeepingHelpers, search, await overviewClientList(requestTenant(req)));
    return res.json(data);
  } catch (err: any) {
    console.error('[GET /api/admin/bookkeeping] Error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to load bookkeeping' });
  }
});

app.get('/api/admin/bookkeeping/:clientId', async (req: AuthenticatedRequest, res) => {
  try {
    const clientId = String(req.params.clientId || '').trim();
    if (!canAccessClient(req, clientId)) {
      return res.status(403).json({ ok: false, error: 'Zugriff verweigert.' });
    }
    const data = await adminBookkeepingService.getClientBookkeeping(clientId, adminBookkeepingHelpers);
    return res.json(data);
  } catch (err: any) {
    console.error('[GET /api/admin/bookkeeping/:clientId] Error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to load client bookkeeping' });
  }
});

app.post('/api/admin/bookkeeping/:clientId/:monthKey/send-paperwork-questions', async (req: AuthenticatedRequest, res) => {
  try {
    const clientId = String(req.params.clientId || '').trim();
    const monthKey = String(req.params.monthKey || '').trim();
    if (!canAccessClient(req, clientId)) {
      return res.status(403).json({ ok: false, error: 'Zugriff verweigert.' });
    }
    const result = await adminBookkeepingService.sendPaperworkQuestions(
      clientId,
      monthKey,
      adminBookkeepingHelpers
    );
    if (!result.ok) return res.status(400).json(result);
    const created = Number((result as any).created) || 0;
    if (created > 0) {
      pushService.notifyClient(clientId, 'document_missing', {
        body: `${created} Beleg(e) fehlen für ${monthKey.split('-').reverse().join('/')} – bitte in der App hochladen. / ${created} receipt(s) missing.`,
        screen: 'bank',
        data: { month: monthKey },
      });
    }
    return res.json(result);
  } catch (err: any) {
    console.error('[POST /api/admin/bookkeeping/:clientId/:monthKey/send-paperwork-questions] Error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to send paperwork questions' });
  }
});

app.post('/api/admin/bookkeeping/:clientId/row-action', async (req: AuthenticatedRequest, res) => {
  try {
    const clientId = String(req.params.clientId || '').trim();
    if (!canAccessClient(req, clientId)) {
      return res.status(403).json({ ok: false, error: 'Zugriff verweigert.' });
    }
    const actorEmail = req.user?.email || 'Admin';
    const result = await adminBookkeepingService.runRowAction(
      clientId,
      actorEmail,
      adminBookkeepingHelpers,
      req.body || {}
    );
    if (!result.ok) return res.status(400).json(result);
    const act = String(req.body?.action || '');
    if (act === 'request' || act === 'ask_client' || act === 'ask_all_open') {
      const mk = String(req.body?.month_key || '');
      const q = String(req.body?.query_text || '').trim();
      pushService.notifyClient(clientId, act === 'ask_client' && q ? 'question' : 'document_missing', {
        ...(q ? { body: q } : {}),
        screen: 'bank',
        data: { month: mk },
      });
    }
    return res.json(result);
  } catch (err: any) {
    console.error('[POST /api/admin/bookkeeping/:clientId/row-action] Error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to run bookkeeping action' });
  }
});

function resolveMonthScopeDoc(clientId: string, year: number, month: number, allDocs: any[]) {
  return (
    allDocs.find((d) => {
      if (d.client_id && d.client_id !== clientId) return false;
      const r = googleDriveService.resolveYearAndMonth(d.extracted_data?.invoice_date, d.original_filename);
      return Number(r.year) === year && r.monthNum === month;
    }) || {
      id: `scope_${clientId}_${year}_${month}`,
      client_id: clientId,
      original_filename: `Month_${year}_${month}`,
      stored_filename: `Month_${year}_${month}`,
      file_path: '',
      mime_type: 'application/pdf',
      size_bytes: 0,
      uploaded_at: new Date().toISOString(),
      status: 'PROCESSING' as const,
      extracted_data: {
        document_type: 'BANK_STATEMENT' as const,
        supplier_name: 'Monatsübersicht',
        invoice_number: `STAPEL-${year}-${String(month).padStart(2, '0')}`,
        invoice_date: `${year}-${String(month).padStart(2, '0')}-01`,
        currency: 'EUR',
        net_amount: 0,
        vat_rate_percent: 0,
        vat_amount: 0,
        total_amount: 0,
        confidence_score: 1,
        bookings: [],
      },
    }
  );
}

app.post('/api/admin/bookkeeping/:clientId/:monthKey/approve', async (req: AuthenticatedRequest, res) => {
  try {
    const clientId = String(req.params.clientId || '').trim();
    const monthKey = String(req.params.monthKey || '').trim();
    if (!canAccessClient(req, clientId)) {
      return res.status(403).json({ ok: false, error: 'Zugriff verweigert.' });
    }
    const mkMatch = monthKey.match(/^(\d{4})-(\d{2})$/);
    if (!mkMatch) {
      return res.status(400).json({ ok: false, error: 'monthKey (YYYY-MM) is required.' });
    }
    const year = Number(mkMatch[1]);
    const month = Number(mkMatch[2]);

    if (monthLockService.isLocked(clientId, year, month)) {
      return res.status(409).json({ ok: false, error: 'already approved' });
    }

    // Recompute synchronously — never approve from a stale cache
    const freshScope = buildReviewReportForScope(clientId, year, month);
    if (freshScope.reviewReport.blocked) {
      return res.status(409).json({
        ok: false,
        blocked: true,
        error: `DATEV export blocked: ${freshScope.reviewReport.block_reasons.join(' • ')}`,
        block_reasons: freshScope.reviewReport.block_reasons,
        review_report: freshScope.reviewReport,
      });
    }

    await belegIndexService.ensureClientIndexed(clientId, dbService.getAll());
    const allDocs = dbService.getAll();
    const monthDoc = resolveMonthScopeDoc(clientId, year, month, allDocs);
    const csvData = exportService.generateDocumentAndMonthlySKR03Csv(monthDoc, allDocs, year, month, {
      allowBlocked: false,
      writeFiles: true,
    });

    if (csvData.reviewReport.blocked || !csvData.buchungenCsvContent || !csvData.zipBuffer) {
      return res.status(409).json({
        ok: false,
        blocked: true,
        error: `DATEV export blocked: ${csvData.reviewReport.block_reasons.join(' • ')}`,
        block_reasons: csvData.reviewReport.block_reasons,
        review_report: csvData.reviewReport,
      });
    }

    if (csvData.zipFileName) {
      setApprovedZipForMonth(clientId, monthKey, csvData.zipFileName);
    }

    const actorEmail = req.user?.email || 'Admin';
    let lockResult: ReturnType<typeof lockMonthForClient>;
    try {
      lockResult = lockMonthForClient(clientId, year, month, actorEmail);
    } catch (lockErr: any) {
      return res.status(500).json({
        ok: false,
        files_written: true,
        error: `DATEV files were written, but locking the month failed: ${lockErr?.message || lockErr}`,
      });
    }
    if (!lockResult.ok) {
      return res.status(500).json({
        ok: false,
        files_written: true,
        error: `DATEV files were written, but locking the month failed: ${lockResult.error || 'locked failed'}`,
      });
    }

    adminBookkeepingHelpers.invalidateMonthGate(clientId, year, month);
    const updated = await adminBookkeepingService.getClientBookkeeping(clientId, adminBookkeepingHelpers);
    return res.json({
      ok: true,
      files: [csvData.buchungenCsvFileName, csvData.zipFileName].filter(Boolean),
      zip_filename: csvData.zipFileName,
      approved_by: lockResult.lockEntry?.locked_by || actorEmail,
      approved_at: lockResult.lockEntry?.locked_at || new Date().toISOString(),
      record: updated.record,
    });
  } catch (err: any) {
    console.error('[POST /api/admin/bookkeeping/:clientId/:monthKey/approve] Error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to approve month' });
  }
});

app.get('/api/admin/bookkeeping/:clientId/:monthKey/download', (req: AuthenticatedRequest, res) => {
  try {
    const clientId = String(req.params.clientId || '').trim();
    const monthKey = String(req.params.monthKey || '').trim();
    if (!canAccessClient(req, clientId)) {
      return res.status(403).json({ ok: false, error: 'Zugriff verweigert.' });
    }
    const mkMatch = monthKey.match(/^(\d{4})-(\d{2})$/);
    if (!mkMatch) {
      return res.status(400).json({ ok: false, error: 'monthKey (YYYY-MM) is required.' });
    }
    const year = Number(mkMatch[1]);
    const month = Number(mkMatch[2]);
    if (!monthLockService.isLocked(clientId, year, month)) {
      return res.status(404).json({ ok: false, error: 'Month not approved yet.' });
    }

    const exportDir = exportService.getExportDir();
    const recordedZip = getApprovedZipForMonth(clientId, monthKey);
    const monthPadded = String(month).padStart(2, '0');
    let zipFileName = recordedZip || '';
    if (!zipFileName || !fs.existsSync(path.join(exportDir, zipFileName))) {
      const files = fs.existsSync(exportDir) ? fs.readdirSync(exportDir) : [];
      const suffix = `_${year}_${monthPadded}.zip`;
      const settings = clientRulesService.getClientSettings(clientId);
      const mandant = String(settings?.mandanten_nr || settings?.company_name || clientId)
        .trim()
        .replace(/[^A-Za-z0-9äöüÄÖÜß]+/g, '_')
        .replace(/^_+|_+$/g, '');
      zipFileName =
        files.find((f) => f === `DATEV_${mandant}${suffix}`) ||
        files.find((f) => f.startsWith('DATEV_') && !f.startsWith('DATEV_Kasse_') && f.endsWith(suffix)) ||
        '';
    }
    if (!zipFileName) {
      return res.status(404).json({ ok: false, error: 'Approved DATEV ZIP file not found.' });
    }
    const fullPath = path.join(exportDir, zipFileName);
    if (!fs.existsSync(fullPath)) {
      return res.status(404).json({ ok: false, error: 'Approved DATEV ZIP file not found.' });
    }
    return res.download(fullPath, zipFileName);
  } catch (err: any) {
    console.error('[GET /api/admin/bookkeeping/:clientId/:monthKey/download] Error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to download DATEV ZIP' });
  }
});

app.post('/api/admin/bookkeeping/:clientId/generate-csv', async (req: AuthenticatedRequest, res) => {
  try {
    const clientId = String(req.params.clientId || '').trim();
    if (!canAccessClient(req, clientId)) {
      return res.status(403).json({ ok: false, error: 'Zugriff verweigert.' });
    }
    const mk = String(req.body?.month_key || '').trim();
    const mkMatch = mk.match(/^(\d{4})-(\d{2})$/);
    const year = mkMatch ? Number(mkMatch[1]) : (Number(req.body?.year) || new Date().getFullYear());
    const month = mkMatch ? Number(mkMatch[2]) : (Number(req.body?.month) || (new Date().getMonth() + 1));

    await belegIndexService.ensureClientIndexed(clientId, dbService.getAll());
    const allDocs = dbService.getAll();
    const monthDoc =
      allDocs.find((d) => {
        if (d.client_id && d.client_id !== clientId) return false;
        const r = googleDriveService.resolveYearAndMonth(d.extracted_data?.invoice_date, d.original_filename);
        return Number(r.year) === year && r.monthNum === month;
      }) || {
        id: `scope_${clientId}_${year}_${month}`,
        client_id: clientId,
        original_filename: `Month_${year}_${month}`,
        stored_filename: `Month_${year}_${month}`,
        file_path: '',
        mime_type: 'application/pdf',
        size_bytes: 0,
        uploaded_at: new Date().toISOString(),
        status: 'PROCESSING' as const,
        extracted_data: {
          document_type: 'BANK_STATEMENT' as const,
          supplier_name: 'Monatsübersicht',
          invoice_number: `STAPEL-${year}-${String(month).padStart(2, '0')}`,
          invoice_date: `${year}-${String(month).padStart(2, '0')}-01`,
          currency: 'EUR',
          net_amount: 0,
          vat_rate_percent: 0,
          vat_amount: 0,
          total_amount: 0,
          confidence_score: 1,
          bookings: [],
        },
      };

    const csvData = exportService.generateDocumentAndMonthlySKR03Csv(monthDoc, allDocs, year, month, {
      allowBlocked: false,
      writeFiles: true,
    });

    if (csvData.reviewReport.blocked || !csvData.buchungenCsvContent || !csvData.zipBuffer) {
      return res.status(409).json({
        ok: false,
        blocked: true,
        error: `DATEV export blocked: ${csvData.reviewReport.block_reasons.join(' • ')}`,
        block_reasons: csvData.reviewReport.block_reasons,
        review_report: csvData.reviewReport,
      });
    }

    const updated = await adminBookkeepingService.getClientBookkeeping(clientId, adminBookkeepingHelpers);
    return res.json({
      ok: true,
      files: [csvData.buchungenCsvFileName, csvData.zipFileName].filter(Boolean),
      csv_path: csvData.buchungenCsvFileName,
      zip_filename: csvData.zipFileName,
      record: updated.record,
    });
  } catch (err: any) {
    console.error('[POST /api/admin/bookkeeping/:clientId/generate-csv] Error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to generate CSV' });
  }
});

// ==========================================
// --- ADMIN PAYROLL ("Screen: a_lohn" — Lohnbuchhaltung) ---
// ==========================================
app.get('/api/admin/payroll', async (req, res) => {
  try {
    const search = req.query.search ? String(req.query.search) : '';
    const data = await adminPayrollService.listClients(search);
    const overview = await overviewClientList(requestTenant(req as AuthenticatedRequest));
    data.clients = data.clients.filter((c: any) => inOverview(overview, c.client_id, c.client_number));
    data.total_open_items = data.clients.reduce((sum: number, c: any) => sum + Number(c.open_total || 0), 0);
    return res.json(data);
  } catch (err: any) {
    console.error('[GET /api/admin/payroll] Error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to load payroll' });
  }
});

app.get('/api/admin/payroll/:clientId', async (req, res) => {
  try {
    const data = await adminPayrollService.getClientPayroll(String(req.params.clientId || ''));
    return res.json(data);
  } catch (err: any) {
    console.error('[GET /api/admin/payroll/:clientId] Error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to load client payroll' });
  }
});

app.post('/api/admin/payroll/:clientId/items/:itemId/action', async (req, res) => {
  try {
    const result = await adminPayrollService.runItemAction(
      String(req.params.clientId || ''),
      String(req.params.itemId || ''),
      { ...(req.body || {}), actor: String((req as AuthenticatedRequest).user?.name || '').trim() || undefined }
    );
    if (!result.ok) return res.status(400).json(result);
    return res.json(result);
  } catch (err: any) {
    console.error('[POST /api/admin/payroll/:clientId/items/:itemId/action] Error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to run payroll action' });
  }
});

// --- PAYSLIPS (Lohnabrechnungen) – fifth payroll tile ---
// One PDF per client and month → split per page, assigned to employees, filed as receipt for the salary payment.
const payslipUpload = multer({
  dest: getTempDir(),
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ok = /\.pdf$/i.test(file.originalname || '') || file.mimetype === 'application/pdf';
    cb(null, ok);
  },
});

async function payslipClientMeta(clientId: string): Promise<{ client_id: string; client_name: string; client_number: string }> {
  try {
    const data = await adminPayrollService.getClientPayroll(clientId);
    const rec = data.record;
    if (rec) return { client_id: rec.client_id, client_name: rec.client_name, client_number: rec.client_number };
  } catch {
    // fall through
  }
  return { client_id: clientId, client_name: clientId, client_number: clientId };
}

async function payslipMonthsResponse(clientId: string) {
  // Re-match receipts against bookkeeping (bank = cached month results only, cash = DB).
  try {
    await adminBookkeepingService.buildClientRecord(clientId, adminBookkeepingHelpers, undefined, true);
  } catch (err: any) {
    console.warn('[Payslips] bookkeeping match skipped:', err?.message || err);
  }
  const [uploads, pages] = await Promise.all([payslipService.listUploads(clientId), payslipService.listPages(clientId)]);
  const months = uploads.map((u) => {
    const mp = pages.filter((p) => p.upload_id === u.id);
    const slips = mp.filter((p) => p.kind === 'payslip');
    return {
      period: u.period,
      upload: u,
      pages: mp,
      distributed: slips.filter((p) => p.emp_id).length,
      unassigned: mp.filter((p) => p.kind !== 'journal' && !p.emp_id).length,
      receipts_filed: slips.filter((p) => p.receipt_status === 'filed').length,
      receipts_pending: slips.filter((p) => p.emp_id && p.receipt_status !== 'filed').length,
    };
  });
  return { ok: true, months };
}

app.get('/api/admin/payroll/:clientId/payslips', async (req: AuthenticatedRequest, res) => {
  try {
    const clientId = String(req.params.clientId || '').trim();
    if (!canAccessClient(req, clientId)) return res.status(403).json({ ok: false, error: 'Zugriff verweigert.' });
    return res.json(await payslipMonthsResponse(clientId));
  } catch (err: any) {
    console.error('[GET /api/admin/payroll/:clientId/payslips] Error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to load payslips' });
  }
});

app.post('/api/admin/payroll/:clientId/payslips', payslipUpload.single('file'), async (req: AuthenticatedRequest, res) => {
  const tmp = req.file?.path;
  try {
    const clientId = String(req.params.clientId || '').trim();
    if (!canAccessClient(req, clientId)) return res.status(403).json({ ok: false, error: 'Zugriff verweigert.' });
    if (!req.file || !tmp) return res.status(400).json({ ok: false, error: 'Please choose a PDF file.' });
    const period = String(req.body?.period || '').trim();
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) {
      return res.status(400).json({ ok: false, error: 'Payroll month (YYYY-MM) is required.' });
    }
    const meta = await payslipClientMeta(clientId);
    const result = await payslipService.uploadMonth({
      clientId,
      clientName: meta.client_name,
      clientNumber: meta.client_number,
      period,
      tempFilePath: tmp,
      originalFilename: req.file.originalname || 'Lohnabrechnungen.pdf',
      uploadedBy: req.user?.email || null,
    });
    const data = await payslipMonthsResponse(clientId);
    return res.json({ ...data, upload_id: result.upload.id });
  } catch (err: any) {
    console.error('[POST /api/admin/payroll/:clientId/payslips] Error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Payslip upload failed' });
  } finally {
    // The original is kept unchanged in the payslip folder; only the multer temp copy is removed.
    if (tmp) fs.promises.unlink(tmp).catch(() => undefined);
  }
});

app.post('/api/admin/payroll/:clientId/payslips/pages/:pageId/assign', async (req: AuthenticatedRequest, res) => {
  try {
    const clientId = String(req.params.clientId || '').trim();
    if (!canAccessClient(req, clientId)) return res.status(403).json({ ok: false, error: 'Zugriff verweigert.' });
    const body = req.body || {};
    const empId = body.emp_id ? String(body.emp_id) : null;
    const kind = ['payslip', 'journal', 'other'].includes(String(body.kind)) ? (String(body.kind) as any) : undefined;
    const toNum = (v: any) => (v === undefined ? undefined : v === null || v === '' ? null : Number(String(v).replace(',', '.')));
    const net = toNum(body.net);
    const gross = toNum(body.gross);
    if ((net !== undefined && net !== null && !Number.isFinite(net)) || (gross !== undefined && gross !== null && !Number.isFinite(gross))) {
      return res.status(400).json({ ok: false, error: 'Invalid amount.' });
    }
    const meta = await payslipClientMeta(clientId);
    await payslipService.assignPage({
      clientId,
      pageId: String(req.params.pageId || ''),
      empId,
      kind,
      net,
      gross,
      clientName: meta.client_name,
      clientNumber: meta.client_number,
    });
    return res.json(await payslipMonthsResponse(clientId));
  } catch (err: any) {
    console.error('[POST /api/admin/payroll/:clientId/payslips/pages/:pageId/assign] Error:', err);
    return res.status(400).json({ ok: false, error: err?.message || 'Assignment failed' });
  }
});

function sendPdfFile(res: express.Response, filePath: string, downloadName: string) {
  if (!fs.existsSync(filePath)) return res.status(404).json({ ok: false, error: 'File not found.' });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(downloadName)}`);
  return fs.createReadStream(filePath).pipe(res);
}

app.get('/api/admin/payroll/:clientId/payslips/pages/:pageId/file', async (req: AuthenticatedRequest, res) => {
  try {
    const clientId = String(req.params.clientId || '').trim();
    if (!canAccessClient(req, clientId)) return res.status(403).json({ ok: false, error: 'Zugriff verweigert.' });
    const page = await payslipService.getPage(String(req.params.pageId || ''));
    if (!page || page.client_id !== clientId) return res.status(404).json({ ok: false, error: 'Page not found.' });
    return sendPdfFile(res, payslipService.pageFilePath(page), page.file_name);
  } catch (err: any) {
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to open payslip' });
  }
});

app.get('/api/admin/payroll/:clientId/payslips/uploads/:uploadId/file', async (req: AuthenticatedRequest, res) => {
  try {
    const clientId = String(req.params.clientId || '').trim();
    if (!canAccessClient(req, clientId)) return res.status(403).json({ ok: false, error: 'Zugriff verweigert.' });
    const up = await payslipService.getUpload(String(req.params.uploadId || ''));
    if (!up || up.client_id !== clientId) return res.status(404).json({ ok: false, error: 'Upload not found.' });
    return sendPdfFile(res, payslipService.uploadFilePath(up), up.original_filename);
  } catch (err: any) {
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to open file' });
  }
});

// Client app / client web portal: payslips per employee (only assigned payslips).
app.get('/api/payroll/payslip-files', async (req: AuthenticatedRequest, res) => {
  try {
    const clientId = String(req.query.client_id || req.user?.id || '').trim();
    if (!clientId || !canAccessClient(req, clientId)) return res.status(403).json({ ok: false, error: 'Zugriff verweigert.' });
    const empId = req.query.employee_id ? String(req.query.employee_id) : undefined;
    const pages = (await payslipService.listPages(clientId, { empId, payslipsOnly: true })).filter(
      (p) => p.emp_id && p.visible_to_client
    );
    return res.json({
      ok: true,
      payslips: pages.map((p) => ({
        id: p.id,
        period: p.period,
        employee_id: p.emp_id,
        employee_name: p.emp_name,
        gross: p.gross,
        net: p.net,
        payout_type: p.payout_type,
        payout_last4: p.payout_last4,
        payout_bank: p.payout_bank,
        receipt_status: p.receipt_status,
        receipt_date: p.receipt_date,
        file_name: p.file_name,
      })),
    });
  } catch (err: any) {
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to load payslips' });
  }
});

app.get('/api/payroll/payslip-files/:pageId/file', async (req: AuthenticatedRequest, res) => {
  try {
    const page = await payslipService.getPage(String(req.params.pageId || ''));
    if (!page || !page.emp_id || !page.visible_to_client) return res.status(404).json({ ok: false, error: 'Not found.' });
    if (!canAccessClient(req, page.client_id)) return res.status(403).json({ ok: false, error: 'Zugriff verweigert.' });
    return sendPdfFile(res, payslipService.pageFilePath(page), page.file_name);
  } catch (err: any) {
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to open payslip' });
  }
});

// GET /api/admin/company-details - Queue of Company Details submitted by clients
app.get('/api/admin/company-details', async (req, res) => {
  try {
    const status = req.query.status ? String(req.query.status) : 'open';
    const search = req.query.search ? String(req.query.search) : '';
    const clientId = req.query.clientId ? String(req.query.clientId) : '';
    const includeDrafts = String(req.query.include_drafts || '') === '1';
    const items = await companyMasterDataService.listAdminSubmissions({ status, search, clientId, includeDrafts });
    return res.json({ ok: true, items });
  } catch (err: any) {
    console.error('[GET /api/admin/company-details] Error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to load company details' });
  }
});

// GET /api/admin/company-details/:clientId/document?key=<itemKey>&filename=<name>
// Opens a document the client uploaded under "Company details" (admin view).
// Finds it via the master data (document_id) or, as fallback, by file name in the client's documents.
app.get('/api/admin/company-details/:clientId/document', async (req: AuthenticatedRequest, res) => {
  try {
    const clientId = String(req.params.clientId || '');
    const key = String(req.query.key || '').trim();
    const filename = String(req.query.filename || '').trim();
    let docId = String(req.query.document_id || '').trim();

    if (!docId) {
      const { masterData } = await companyMasterDataService.getMasterData(clientId);
      if (key === 'previous_adviser' && masterData.previous_adviser?.document_id) {
        docId = String(masterData.previous_adviser.document_id);
      } else if (key && masterData.checklist_items?.[key]?.document_id) {
        docId = String(masterData.checklist_items[key].document_id);
      } else if (filename) {
        for (const item of Object.values(masterData.checklist_items || {})) {
          if (item?.document_id && item.filename === filename) {
            docId = String(item.document_id);
            break;
          }
        }
        if (!docId && masterData.previous_adviser?.document_filename === filename && masterData.previous_adviser?.document_id) {
          docId = String(masterData.previous_adviser.document_id);
        }
      }
    }
    if (!docId && filename) {
      const candidates = dbService
        .getAll()
        .filter((d) => d.client_id === clientId && d.original_filename === filename)
        .sort((a, b) => {
          const aStamm = a.category === '00_Stammdaten' ? 1 : 0;
          const bStamm = b.category === '00_Stammdaten' ? 1 : 0;
          if (aStamm !== bStamm) return bStamm - aStamm;
          return String(b.uploaded_at || '').localeCompare(String(a.uploaded_at || ''));
        });
      if (candidates[0]) docId = candidates[0].id;
    }
    if (!docId) {
      return res.status(404).json({ error: 'Document not found for this client.' });
    }
    req.params.id = docId;
    return handleServeDocumentFile(req, res);
  } catch (err: any) {
    console.error('[GET /api/admin/company-details/:clientId/document] Error:', err);
    return res.status(500).json({ error: err?.message || 'Failed to open document' });
  }
});

// GET /api/admin/clients/:clientId/file?filename=<name>
// Opens a client's document by its file name (bank statements, receipts in Bookkeeping).
// Searches only this client's documents; newest upload wins if the name exists twice.
app.get('/api/admin/clients/:clientId/file', (req: AuthenticatedRequest, res) => {
  try {
    const clientId = String(req.params.clientId || '');
    const filename = String(req.query.filename || '').trim();
    const directId = String(req.query.document_id || '').trim();
    let docId = '';
    if (directId) {
      const d = dbService.getById(directId);
      if (d && d.client_id === clientId) docId = d.id;
    }
    if (!docId && filename) {
      const lower = filename.toLowerCase();
      const candidates = dbService
        .getAll()
        .filter(
          (d) =>
            d.client_id === clientId &&
            (String(d.original_filename || '').toLowerCase() === lower ||
              String(d.stored_filename || '').toLowerCase() === lower)
        )
        .sort((a, b) => String(b.uploaded_at || '').localeCompare(String(a.uploaded_at || '')));
      if (candidates[0]) docId = candidates[0].id;
    }
    if (!docId) {
      return res.status(404).json({ error: `Document "${filename}" not found for this client.` });
    }
    req.params.id = docId;
    return handleServeDocumentFile(req, res);
  } catch (err: any) {
    console.error('[GET /api/admin/clients/:clientId/file] Error:', err);
    return res.status(500).json({ error: err?.message || 'Failed to open document' });
  }
});

// GET /api/admin/company-details/:clientId/reply-file?idx=<n> – file the client attached to an answer
app.get('/api/admin/company-details/:clientId/reply-file', async (req, res) => {
  try {
    const found = await companyMasterDataService.getReplyFile(String(req.params.clientId || ''), Number(req.query.idx));
    if (!found) return res.status(404).json({ error: 'File not found.' });
    const resolved = path.resolve(found.path);
    if (!resolved.startsWith(path.resolve(vaultDir) + path.sep) || !fs.existsSync(resolved)) {
      return res.status(404).json({ error: 'File not found.' });
    }
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(found.filename)}"`);
    return res.sendFile(resolved);
  } catch (err: any) {
    console.error('[GET /api/admin/company-details/:clientId/reply-file] Error:', err);
    return res.status(500).json({ error: err?.message || 'Failed to open file' });
  }
});

// PATCH /api/admin/company-details/:clientId - Admin actions (start_working, done, ask_client, assign, toggle_agenda)
app.patch('/api/admin/company-details/:clientId', async (req, res) => {
  try {
    const clientId = String(req.params.clientId || '');
    const result = await companyMasterDataService.updateAdminSubmission(clientId, req.body || {});
    if (!result.ok) {
      return res.status(400).json(result);
    }
    if (req.body?.action === 'ask_client') {
      const q = String(req.body?.query_message || req.body?.query || req.body?.message || '').trim();
      pushService.notifyClient(clientId, 'question', { ...(q ? { body: q } : {}), screen: 'master' });
    }
    const items = await companyMasterDataService.listAdminSubmissions({ status: 'all', clientId });
    return res.json({ ok: true, item: items[0] || null });
  } catch (err: any) {
    console.error('[PATCH /api/admin/company-details/:clientId] Error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to update company details' });
  }
});

// GET /api/admin/dashboard-stats - High level overview for Mobile Admin Home
app.get('/api/admin/dashboard-stats', async (req, res) => {
  try {
    let totalClients = 0;
    let activeClients = 0;
    let clientList: any[] = [];
    if (pool) {
      try {
        const cRes = await pool.query(
          `SELECT id, name, email, client_number, is_active, created_at FROM users WHERE role = 'CLIENT' AND tenant_id = $1 ORDER BY created_at DESC LIMIT 10`,
          [requestTenant(req as AuthenticatedRequest)]
        );
        totalClients = cRes.rows.length;
        activeClients = cRes.rows.filter((r: any) => r.is_active).length;
        clientList = cRes.rows;
      } catch (_) {}
    }
    if (totalClients === 0 && !requestTenant(req as AuthenticatedRequest)) {
      totalClients = 4;
      activeClients = 4;
      clientList = [
        { id: 'user_1795200870309_dbp9', name: 'Westpoint Trading GmbH', email: 'accounting@westpoint.de', client_number: '85210', is_active: true },
        { id: 'client_demo_2', name: 'Auto Park Frankfurt GbR', email: 'info@autopark-ffm.de', client_number: '85211', is_active: true },
        { id: 'client_demo_3', name: 'Gastro Service Rhein-Main GmbH', email: 'finance@gastro-rm.de', client_number: '85212', is_active: true },
        { id: 'client_demo_4', name: 'K&K Automobile Eschborn', email: 'office@kk-auto.de', client_number: '85213', is_active: true },
      ];
    }

    let totalUnpaidInvoices = 0;
    let stillToPayTotal = 0;
    let overdueCount = 0;
    if (pool) {
      try {
        const invResAll = await pool.query(`SELECT id, client_id, due_date, amount, is_paid FROM fintax_invoices WHERE is_paid = false`);
        const dashTenant = requestTenant(req as AuthenticatedRequest);
        const invRes = { rows: invResAll.rows.filter((r: any) => tenantService.clientInTenant(dashTenant, String(r.client_id))) };
        totalUnpaidInvoices = invRes.rows.length;
        const now = new Date();
        for (const row of invRes.rows) {
          const amt = parseFloat(row.amount) || 0;
          stillToPayTotal += amt;
          if (row.due_date) {
            const parts = row.due_date.split(/[/.-]/);
            let d: Date | null = null;
            if (parts.length === 3) {
              d = parts[0].length === 4
                ? new Date(parseInt(parts[0]), parseInt(parts[1]) - 1, parseInt(parts[2]))
                : new Date(parseInt(parts[2]), parseInt(parts[1]) - 1, parseInt(parts[0]));
            }
            if (d && d.getTime() < now.getTime()) {
              overdueCount++;
            }
          }
        }
      } catch (_) {}
    }
    if (stillToPayTotal === 0) {
      stillToPayTotal = 2284.8;
      totalUnpaidInvoices = 4;
      overdueCount = 2;
    }

    const pendingDeletions = deletionApprovalService.getAll().filter((r) => r.status === 'PENDING_FIRST_APPROVAL' || r.status === 'FIRST_APPROVAL_GRANTED').length;

    let activeContractsCount = 4;
    let monthlyContractsVolume = 2190.9;
    if (pool) {
      try {
        const ctrRes = await pool.query(`SELECT COUNT(*) as count FROM client_contracts WHERE status = 'active'`);
        if (ctrRes.rows.length > 0 && parseInt(ctrRes.rows[0].count, 10) > 0) {
          activeContractsCount = parseInt(ctrRes.rows[0].count, 10);
        }
      } catch (_) {}
    }

    const dbConnected = Boolean(pool);
    const aiProvider = process.env.AI_PROVIDER || 'ollama';

    res.json({
      success: true,
      metrics: {
        total_clients: totalClients,
        active_clients: activeClients,
        still_to_pay_total: Math.round(stillToPayTotal * 100) / 100,
        unpaid_invoices_count: totalUnpaidInvoices,
        overdue_invoices_count: overdueCount,
        pending_deletions_count: pendingDeletions,
        active_contracts_count: activeContractsCount,
        monthly_contracts_volume: monthlyContractsVolume,
        ocr_accuracy_rate: 98.4,
      },
      action_needed: [
        {
          id: 'act_1',
          type: 'OVERDUE_INVOICES',
          title_de: `${overdueCount} überfällige Mandanten-Rechnungen`,
          title_en: `${overdueCount} overdue client invoices`,
          severity: 'amber',
          count: overdueCount,
        },
        {
          id: 'act_2',
          type: 'DELETIONS',
          title_de: `${pendingDeletions} anstehende Löschanträge (2-Admin)`,
          title_en: `${pendingDeletions} pending deletion requests (2-Admin)`,
          severity: pendingDeletions > 0 ? 'red' : 'green',
          count: pendingDeletions,
        },
        {
          id: 'act_3',
          type: 'DATEV_EXPORT',
          title_de: 'Monatsabschluss 07/2024 DATEV Gate prüfen',
          title_en: 'Month 07/2024 DATEV Gate ready for review',
          severity: 'blue',
          count: 1,
        },
      ],
      recent_clients: clientList,
      system_health: {
        database: dbConnected ? 'ONLINE' : 'OFFLINE',
        database_name: 'PostgreSQL 17',
        gobd_vault: 'ENCRYPTED & COMPLIANT',
        ai_engine: `${aiProvider.toUpperCase()} (Qwen / OCR)`,
        server_location: 'Frankfurt am Main (DE)',
      },
    });
  } catch (err: any) {
    console.error('[admin dashboard stats error]:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/admin/users - List all registered users
app.get('/api/admin/users', async (req: AuthenticatedRequest, res) => {
  try {
    const mine = tenantService.usersOfTenant(requestTenant(req));
    const users = (await adminService.listUsers()).filter((u: any) => mine.has(String(u.id)));
    if (req.user?.role === 'STAFF') {
      // staff: only the team (for "assigned to" lists), no client accounts, no login details
      return res.json(
        users
          .filter((u: any) => String(u.role || '').toUpperCase() !== 'CLIENT')
          .map((u: any) => ({ id: u.id, name: u.name, email: u.email, role: u.role, is_active: u.is_active, created_via: u.created_via }))
      );
    }
    return res.json(users);
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// POST /api/admin/users - Create new Client, Staff, or Admin account
app.post('/api/admin/users', async (req, res) => {
  try {
    const { email, name, role, password, client_number } = req.body;
    if (!password || !String(password).trim()) {
      return res.status(400).json({ error: 'Passwort erforderlich (Password required).' });
    }
    if (!email || !name || !role) {
      return res.status(400).json({ error: 'E-Mail, Name und Rolle erforderlich (Email, name, and role required).' });
    }
    if (!['CLIENT', 'STAFF', 'ADMIN'].includes(String(role).toUpperCase())) {
      return res.status(400).json({ error: 'Invalid role.' });
    }
    const ip = req.ip || req.socket.remoteAddress || '127.0.0.1';
    const newUser = await adminService.createUser(email, name, role, password, 'user_admin_1', ip, client_number);
    return res.status(201).json({
      message: 'Benutzerkonto erfolgreich erstellt (User created successfully).',
      user: newUser,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// POST /api/admin/users/:id/password - Admin sets a new password for a STAFF/ADMIN login
app.post('/api/admin/users/:id/password', requireAuth, requireRole('ADMIN'), async (req: AuthenticatedRequest, res) => {
  try {
    if (!tenantService.usersOfTenant(requestTenant(req)).has(String(req.params.id || ''))) {
      return res.status(404).json({ ok: false, error: 'User not found.' });
    }
    const ip = req.ip || req.socket.remoteAddress || '127.0.0.1';
    const result = await adminService.adminSetUserPassword(
      String(req.params.id || ''),
      String(req.body?.newPassword || ''),
      req.user?.id || 'admin',
      ip
    );
    if (!result.success) {
      return res.status(400).json({ ok: false, error: result.error });
    }
    return res.json({ ok: true, message: 'Password updated successfully.' });
  } catch (err: any) {
    return res.status(500).json({ ok: false, error: err?.message || 'Failed to update password' });
  }
});

// PUT /api/admin/users/:id - Update user account (name, role, status, password)
app.put('/api/admin/users/:id', async (req: AuthenticatedRequest, res) => {
  try {
    if (!tenantService.usersOfTenant(requestTenant(req)).has(String(req.params.id || ''))) {
      return res.status(404).json({ error: 'Benutzer nicht gefunden (User not found).' });
    }
    if (req.body?.role && !['CLIENT', 'STAFF', 'ADMIN'].includes(String(req.body.role).toUpperCase())) {
      return res.status(400).json({ error: 'Invalid role.' });
    }
    const targetId = String(req.params.id);
    const cur = await pool.query('SELECT id, role FROM users WHERE id = $1 LIMIT 1', [targetId]);
    const curRole = String(cur.rows[0]?.role || '');
    const updates: any = { ...(req.body || {}) };
    if (updates.role !== undefined) {
      updates.role = String(updates.role).toUpperCase();
      // a client login stays a client (its data hangs on it); staff <-> admin only, never your own role
      if (updates.role !== curRole) {
        if (curRole === 'CLIENT' || updates.role === 'CLIENT') {
          return res.status(400).json({ error: 'A client cannot become staff/admin (or the other way round).' });
        }
        if (req.user?.id === targetId) {
          return res.status(400).json({ error: 'You cannot change your own role.' });
        }
      } else {
        delete updates.role;
      }
    }
    if (updates.email !== undefined) {
      const email = String(updates.email || '').trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
        return res.status(400).json({ error: 'Please enter a valid email.' });
      }
      const taken = await pool.query('SELECT 1 FROM users WHERE LOWER(TRIM(email)) = $1 AND id <> $2 LIMIT 1', [email, targetId]);
      if (taken.rows.length) return res.status(400).json({ error: `Email ${email} is already used by another login.` });
      updates.email = email;
    }
    if (updates.name !== undefined) {
      updates.name = String(updates.name || '').trim().slice(0, 160);
      if (!updates.name) return res.status(400).json({ error: 'Name is required.' });
    }
    const ip = req.ip || req.socket.remoteAddress || '127.0.0.1';
    const updated = await adminService.updateUser(targetId, updates, req.user?.id || 'user_admin_1', ip);
    if (!updated) {
      return res.status(404).json({ error: 'Benutzer nicht gefunden (User not found).' });
    }
    return res.json({
      message: 'Benutzer erfolgreich aktualisiert (User updated successfully).',
      user: updated,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// DELETE /api/admin/users/:id - Delete user account
app.delete('/api/admin/users/:id', async (req: AuthenticatedRequest, res) => {
  try {
    if (!tenantService.usersOfTenant(requestTenant(req)).has(String(req.params.id || ''))) {
      return res.status(404).json({ error: 'Benutzer nicht gefunden (User not found).' });
    }
    const ip = req.ip || req.socket.remoteAddress || '127.0.0.1';
    const success = await adminService.deleteUser(String(req.params.id), 'user_admin_1', ip);
    if (!success) {
      return res.status(404).json({ error: 'Benutzer nicht gefunden (User not found).' });
    }
    return res.json({ message: 'Benutzerkonto erfolgreich gelöscht (User deleted successfully).' });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// GET /api/admin/assignments - Staff to Client assignment matrix
app.get('/api/admin/assignments', async (req: AuthenticatedRequest, res) => {
  try {
    const mine = tenantService.usersOfTenant(requestTenant(req));
    const assignments = (await adminService.listStaffAssignments()).filter(
      (a: any) => mine.has(String(a.staff_user_id)) && mine.has(String(a.client_user_id))
    );
    return res.json(assignments);
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// POST /api/admin/assignments - Assign client to staff accountant
app.post('/api/admin/assignments', async (req: AuthenticatedRequest, res) => {
  try {
    const { staff_user_id, client_user_id } = req.body;
    if (!staff_user_id || !client_user_id) {
      return res.status(400).json({ error: 'staff_user_id und client_user_id erforderlich.' });
    }
    const mine = tenantService.usersOfTenant(requestTenant(req));
    if (!mine.has(String(staff_user_id)) || tenantService.roleOf(String(staff_user_id)) !== 'STAFF') {
      return res.status(400).json({ error: 'Only a staff member of your office can be assigned.' });
    }
    if (!mine.has(String(client_user_id)) || tenantService.roleOf(String(client_user_id)) !== 'CLIENT') {
      return res.status(400).json({ error: 'Client not found.' });
    }
    const ip = req.ip || req.socket.remoteAddress || '127.0.0.1';
    const asgn = await adminService.assignStaff(staff_user_id, client_user_id, req.user?.id || 'admin', ip);
    await staffAccessService.reload();
    return res.status(201).json({
      message: 'Mandant erfolgreich zugewiesen (Client assigned to accountant).',
      assignment: asgn,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// DELETE /api/admin/assignments - Remove staff assignment
app.delete('/api/admin/assignments', async (req: AuthenticatedRequest, res) => {
  try {
    const { staff_user_id, client_user_id } = req.body;
    const mine = tenantService.usersOfTenant(requestTenant(req));
    if (!mine.has(String(staff_user_id || ''))) return res.status(400).json({ error: 'Staff member not found.' });
    const ip = req.ip || req.socket.remoteAddress || '127.0.0.1';
    const ok = await adminService.removeStaffAssignment(staff_user_id, client_user_id, req.user?.id || 'admin', ip);
    await staffAccessService.reload();
    return res.json({ message: ok ? 'Zuweisung entfernt (Assignment removed).' : 'Keine Zuweisung gefunden.' });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// GET /api/admin/audit-logs - Real-time compliance audit logs
app.get('/api/admin/audit-logs', async (req, res) => {
  try {
    const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 100;
    const mine = tenantService.usersOfTenant(requestTenant(req as AuthenticatedRequest));
    const logs = (await adminService.listAuditLogs(limit)).filter((l: any) => l.user_id && mine.has(String(l.user_id)));
    return res.json(logs);
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// --- AUTOMATED BACKUP & RETENTION ENGINE (PDF Page 3) ---
// Daily backups kept 30 days, monthly backups kept 12 months; only administrators restore
app.post('/api/admin/backups/create', async (req, res) => {
  try {
    const { type, adminName } = req.body;
    const backup = await backupService.createBackup(
      type === 'MONTHLY' ? 'MONTHLY' : 'DAILY',
      adminName || 'Dr. Michael von FinTax'
    );
    res.status(201).json({
      message: `${backup.backup_type === 'DAILY' ? 'Tägliche' : 'Monatliche'} Sicherung erfolgreich erstellt (Aufbewahrungsfrist: ${backup.retention_days} Tage).`,
      backup,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/admin/backups', (_req, res) => {
  try {
    const list = backupService.getAll();
    res.json(list);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/backups/:id/restore', async (req, res) => {
  try {
    const { adminName } = req.body;
    const result = await backupService.restoreBackup(req.params.id, adminName || 'FinTax Administrator');
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// --- GDPR & COMPLIANCE MASKING DEMO (PDF Page 1 & 3) ---
app.get('/api/compliance/masked-sample', (_req, res) => {
  res.json({
    original_iban: 'DE89 3704 0044 0532 0130 00',
    masked_iban: maskingService.maskIban('DE89 3704 0044 0532 0130 00'),
    original_emirates_id: '784-1985-1234567-1',
    masked_emirates_id: maskingService.maskEmiratesId('784-1985-1234567-1'),
    original_passport: 'C48920194',
    masked_passport: maskingService.maskPassport('C48920194'),
    gdpr_status: 'GDPR & GoBD Compliant • Masked in client & public views',
  });
});

// Optional PDF (drag & drop in Admin → Invoices). The client gets this PDF instead of the generated one.
const invoiceUpload = multer({
  dest: getTempDir(),
  limits: { fileSize: 25 * 1024 * 1024 },
});
const INVOICE_FILES_DIR = path.join(getStorageDir(), 'fintax_invoices');

function isInsideDir(file: string, dir: string): boolean {
  const rel = path.relative(path.resolve(dir), path.resolve(file));
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel);
}

type InvoiceUploadKind = 'pdf' | 'jpg' | 'png';

/** Real file type from the first bytes (not from the name): PDF, JPG or PNG. Anything else -> null. */
function detectInvoiceUploadKind(filePath: string): InvoiceUploadKind | null {
  const head = Buffer.alloc(8);
  const fd = fs.openSync(filePath, 'r');
  try {
    fs.readSync(fd, head, 0, 8, 0);
  } finally {
    fs.closeSync(fd);
  }
  if (head.subarray(0, 5).toString('latin1') === '%PDF-') return 'pdf';
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'jpg';
  if (head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) return 'png';
  return null;
}

const INVOICE_UPLOAD_MIME: Record<InvoiceUploadKind, string> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  png: 'image/png',
};

/** Puts a JPG/PNG on one A4 page (image kept as is, only scaled to fit) so the client app can open it as a PDF. */
async function invoiceImageToPdf(imagePath: string, kind: 'jpg' | 'png'): Promise<Buffer> {
  const modName = 'pdf-lib';
  const lib: any = await import(modName);
  const doc = await lib.PDFDocument.create();
  const bytes = fs.readFileSync(imagePath);
  const img = kind === 'png' ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
  const A4W = 595.28;
  const A4H = 841.89;
  const landscape = img.width > img.height;
  const pageW = landscape ? A4H : A4W;
  const pageH = landscape ? A4W : A4H;
  const margin = 20;
  const scale = Math.min((pageW - 2 * margin) / img.width, (pageH - 2 * margin) / img.height);
  const w = img.width * scale;
  const h = img.height * scale;
  const page = doc.addPage([pageW, pageH]);
  page.drawImage(img, { x: (pageW - w) / 2, y: (pageH - h) / 2, width: w, height: h });
  return Buffer.from(await doc.save());
}

function removeTempUpload(file?: Express.Multer.File): void {
  if (file?.path && fs.existsSync(file.path)) {
    try {
      fs.unlinkSync(file.path);
    } catch {
      // ignore cleanup error
    }
  }
}

// ==========================================
// --- FINTAX INVOICES TO CLIENT (inv_list & inv) ---
// ==========================================
app.get('/api/fintax-invoices', async (req: AuthenticatedRequest, res) => {
  try {
    // a client only ever sees its own invoices; staff must name the client
    const clientId = req.user?.role === 'CLIENT' ? String(req.user.id) : String(req.query.client_id || '').trim();
    if (!clientId || !canAccessClient(req, clientId)) {
      return res.status(403).json({ success: false, error: 'Zugriff verweigert (Access denied).' });
    }
    const summary = await fintaxInvoiceService.getInvoicesSummaryForClient(clientId);
    res.json({ success: true, ...summary });
  } catch (err: any) {
    console.error('[fintax-invoices] error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/fintax-invoices/:id', async (req: AuthenticatedRequest, res) => {
  try {
    const inv = await fintaxInvoiceService.getInvoiceById(String(req.params.id));
    if (!inv || String(inv.record_status || '').toUpperCase() === 'DRAFT' || !canAccessClient(req, String(inv.client_id))) {
      return res.status(404).json({ success: false, error: 'Invoice not found' });
    }
    res.json({ success: true, invoice: inv });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/fintax-invoices/:id/pdf', async (req: AuthenticatedRequest, res) => {
  try {
    const inv = await fintaxInvoiceService.getInvoiceById(String(req.params.id));
    const isDraft = String(inv?.record_status || '').toUpperCase() === 'DRAFT';
    if (!inv || !canAccessClient(req, String(inv.client_id)) || (isDraft && req.user?.role === 'CLIENT')) {
      return res.status(404).json({ success: false, error: 'Invoice not found' });
    }
    const filename = `Invoice_${inv.invoice_number.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;
    // PDF uploaded by FinTax (Admin → Invoices) is sent instead of the generated one
    const uploaded = inv.pdf_path ? path.resolve(String(inv.pdf_path)) : '';
    if (uploaded && isInsideDir(uploaded, INVOICE_FILES_DIR) && fs.existsSync(uploaded)) {
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
      return res.sendFile(uploaded);
    }
    const pdfBuffer = fintaxInvoiceService.buildInvoicePdfBuffer(inv);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
    res.setHeader('Content-Length', pdfBuffer.length);
    res.send(pdfBuffer);
  } catch (err: any) {
    console.error('[fintax-invoices-pdf] error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Client app → invoice detail: read the invoice file (OCR / PDF text) and show name, IBAN, phone, amount, dates.
// Same access rules as /pdf. Nothing is saved; the original file is not changed.
app.get('/api/fintax-invoices/:id/read', async (req: AuthenticatedRequest, res) => {
  let tmpFile = '';
  try {
    const inv = await fintaxInvoiceService.getInvoiceById(String(req.params.id));
    const isDraft = String(inv?.record_status || '').toUpperCase() === 'DRAFT';
    if (!inv || !canAccessClient(req, String(inv.client_id)) || (isDraft && req.user?.role === 'CLIENT')) {
      return res.status(404).json({ success: false, error: 'Invoice not found' });
    }
    let readPath = '';
    let mime = 'application/pdf';
    const uploaded = inv.pdf_path ? path.resolve(String(inv.pdf_path)) : '';
    if (uploaded && isInsideDir(uploaded, INVOICE_FILES_DIR) && fs.existsSync(uploaded)) {
      readPath = uploaded;
      // uploaded photo: read the original image (better OCR than the PDF page around it)
      for (const ext of ['jpg', 'png'] as const) {
        const orig = uploaded.replace(/\.pdf$/i, `_original.${ext}`);
        if (orig !== uploaded && fs.existsSync(orig)) {
          readPath = orig;
          mime = INVOICE_UPLOAD_MIME[ext];
          break;
        }
      }
    } else {
      tmpFile = path.join(getTempDir(), `inv_read_${Date.now()}_${uuidv4().slice(0, 8)}.pdf`);
      fs.writeFileSync(tmpFile, fintaxInvoiceService.buildInvoicePdfBuffer(inv));
      readPath = tmpFile;
    }
    const result = await readInvoicePdf(readPath, mime);
    // the client app only needs the fields, not the full text
    res.json({ success: true, fields: result.fields, source: result.source, text_chars: result.text_chars });
  } catch (err: any) {
    console.error('[fintax-invoices-read] error:', err);
    res.status(500).json({ success: false, error: err.message || 'Invoice could not be read.' });
  } finally {
    if (tmpFile && fs.existsSync(tmpFile)) {
      try {
        fs.unlinkSync(tmpFile);
      } catch {
        // ignore cleanup error
      }
    }
  }
});

app.post('/api/fintax-invoices/:id/mark-paid', async (req: AuthenticatedRequest, res) => {
  try {
    // Only FinTax marks invoices as paid (the client cannot)
    if (req.user?.role !== 'ADMIN' && req.user?.role !== 'STAFF') {
      return res.status(403).json({ success: false, error: 'Only FinTax can mark an invoice as paid.' });
    }
    const isPaid = req.body?.is_paid !== false;
    const inv = await fintaxInvoiceService.markAsPaid(String(req.params.id), isPaid, req.user?.email || req.user?.id || 'staff');
    if (!inv) {
      return res.status(404).json({ success: false, error: 'Invoice not found' });
    }
    res.json({ success: true, invoice: inv });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/fintax-invoices/seed-demo', (_req, res) => {
  // Demo invoices are disabled (real data only). Create invoices in Admin → Invoices.
  res.status(410).json({ success: false, error: 'Demo invoices are disabled. Create invoices in Admin → Invoices.' });
});

// --- ADMIN INVOICES (Admin → Invoices; /api/admin is ADMIN-only) ---
app.get('/api/admin/invoices', async (_req, res) => {
  try {
    const data = await fintaxInvoiceService.listAllForAdmin();
    res.json({ success: true, ...data });
  } catch (err: any) {
    console.error('[admin-invoices] error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Admin → Invoices: read a dropped PDF or image (JPG/PNG; digital text or OCR) and return name, IBAN, phone, amount, dates.
// Nothing is saved here; the admin checks the values before sending the invoice.
app.post('/api/admin/invoices/read-pdf', invoiceUpload.single('document'), async (req: AuthenticatedRequest, res) => {
  const file = req.file;
  try {
    if (!file) return res.status(400).json({ success: false, error: 'No file received.' });
    const kind = detectInvoiceUploadKind(file.path);
    if (!kind) {
      return res.status(400).json({ success: false, error: 'Only PDF, JPG or PNG files can be read.' });
    }
    const result = await readInvoicePdf(file.path, INVOICE_UPLOAD_MIME[kind]);
    res.json({ success: true, file_kind: kind, ...result });
  } catch (err: any) {
    console.error('[admin-invoices] read-pdf error:', err);
    res.status(500).json({ success: false, error: err.message || 'File could not be read.' });
  } finally {
    removeTempUpload(file);
  }
});

app.post('/api/admin/invoices', invoiceUpload.single('document'), async (req: AuthenticatedRequest, res) => {
  const file = req.file;
  try {
    const clientId = String(req.body?.client_id || '').trim();
    const service = String(req.body?.service || '').trim();
    const amount = Number(String(req.body?.amount ?? '').replace(',', '.'));
    const dueDate = String(req.body?.due_date || '').trim();
    if (!clientId) return res.status(400).json({ success: false, error: 'Please choose a client.' });
    if (!service) return res.status(400).json({ success: false, error: 'Please enter the service.' });
    if (!Number.isFinite(amount) || amount <= 0) return res.status(400).json({ success: false, error: 'Please enter a valid amount.' });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) return res.status(400).json({ success: false, error: 'Please enter a due date.' });
    const client = await pool.query(`SELECT id FROM users WHERE id = $1 AND role = 'CLIENT' LIMIT 1`, [clientId]);
    if (client.rowCount === 0) return res.status(400).json({ success: false, error: 'Client not found.' });

    // optional uploaded file: PDF, or a JPG/PNG photo of the invoice (checked by its first bytes).
    // The app always opens the invoice as .pdf, so an image is put on an A4 PDF page; the original image is kept next to it.
    let pdfPath: string | null = null;
    let attachmentName: string | null = null;
    if (file) {
      const kind = detectInvoiceUploadKind(file.path);
      if (!kind) {
        return res.status(400).json({ success: false, error: 'Only PDF, JPG or PNG files can be attached to an invoice.' });
      }
      const safeClient = clientId.replace(/[^a-zA-Z0-9_-]/g, '_');
      const dir = path.join(INVOICE_FILES_DIR, safeClient);
      fs.mkdirSync(dir, { recursive: true });
      const base = `inv_${Date.now()}_${uuidv4().slice(0, 8)}`;
      pdfPath = path.join(dir, `${base}.pdf`);
      if (kind === 'pdf') {
        fs.copyFileSync(file.path, pdfPath);
      } else {
        let pdfBuf: Buffer;
        try {
          pdfBuf = await invoiceImageToPdf(file.path, kind);
        } catch (convErr: any) {
          console.error('[admin-invoices] image -> PDF failed:', convErr);
          return res.status(400).json({ success: false, error: 'The image could not be converted to a PDF. Please upload a PDF.' });
        }
        fs.copyFileSync(file.path, path.join(dir, `${base}_original.${kind}`));
        fs.writeFileSync(pdfPath, pdfBuf);
      }
      const origName = String(file.originalname || 'invoice.pdf');
      attachmentName = kind === 'pdf' ? origName : origName.replace(/\.[a-z0-9]+$/i, '') + '.pdf';
    }

    const sendRaw = req.body?.send;
    const invoice = await fintaxInvoiceService.createInvoice({
      client_id: clientId,
      service,
      amount,
      due_date: dueDate,
      send: !(sendRaw === false || sendRaw === 'false'),
      created_by: req.user?.id,
      pdf_path: pdfPath,
      attachment_name: attachmentName,
    });
    res.json({ success: true, invoice });
  } catch (err: any) {
    console.error('[admin-invoices] create error:', err);
    res.status(500).json({ success: false, error: err.message });
  } finally {
    removeTempUpload(file);
  }
});

app.post('/api/admin/invoices/:id/send', async (req, res) => {
  try {
    const invoice = await fintaxInvoiceService.sendDraft(String(req.params.id));
    if (!invoice) return res.status(404).json({ success: false, error: 'Draft not found.' });
    res.json({ success: true, invoice });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/admin/invoices/:id/next-stage', async (req, res) => {
  try {
    const invoice = await fintaxInvoiceService.nextDunningStage(String(req.params.id));
    if (!invoice) return res.status(404).json({ success: false, error: 'Invoice not found.' });
    res.json({ success: true, invoice });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err.message });
  }
});

app.post('/api/admin/invoices/:id/status', async (req: AuthenticatedRequest, res) => {
  try {
    const invoice = await fintaxInvoiceService.setFinalStatus(
      String(req.params.id),
      String(req.body?.status || ''),
      req.user?.email || req.user?.id || 'admin'
    );
    if (!invoice) return res.status(404).json({ success: false, error: 'Invoice not found.' });
    res.json({ success: true, invoice });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// Part payments: FinTax records each payment; the client sees paid / still open in the app.
app.post('/api/admin/invoices/:id/payments', async (req: AuthenticatedRequest, res) => {
  try {
    const raw = String(req.body?.amount ?? '').trim().replace(/\s/g, '');
    // "1.000,50" / "1000,50" / "1000.50"
    const normalized = raw.includes(',') ? raw.replace(/\./g, '').replace(',', '.') : raw;
    const invoice = await fintaxInvoiceService.addPayment(
      String(req.params.id),
      { amount: parseFloat(normalized), paid_on: req.body?.paid_on, note: req.body?.note },
      req.user?.email || req.user?.id || 'admin'
    );
    if (!invoice) return res.status(404).json({ success: false, error: 'Invoice not found.' });
    res.json({ success: true, invoice });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err.message });
  }
});

app.delete('/api/admin/invoices/:id/payments/:paymentId', async (req: AuthenticatedRequest, res) => {
  try {
    const invoice = await fintaxInvoiceService.deletePayment(
      String(req.params.id),
      String(req.params.paymentId),
      req.user?.email || req.user?.id || 'admin'
    );
    if (!invoice) return res.status(404).json({ success: false, error: 'Invoice not found.' });
    res.json({ success: true, invoice });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// Pay now (app): the client pays an amount (full or part); it is booked on the invoice at once.
// No payment provider yet – staff can delete a wrong payment in Invoices -> Payment.
app.post('/api/fintax-invoices/:id/pay', async (req: AuthenticatedRequest, res) => {
  try {
    const inv = await fintaxInvoiceService.getInvoiceById(String(req.params.id));
    if (!inv || String(inv.record_status || '').toUpperCase() === 'DRAFT' || !canAccessClient(req, String(inv.client_id))) {
      return res.status(404).json({ success: false, error: 'Invoice not found' });
    }
    const raw = String(req.body?.amount ?? '').trim().replace(/\s/g, '');
    const normalized = raw.includes(',') ? raw.replace(/\./g, '').replace(',', '.') : raw;
    const by = req.user?.email || req.user?.id || 'client';
    await fintaxInvoiceService.addPayment(String(inv.id), { amount: parseFloat(normalized), note: 'Zahlung über App' }, by);
    const invoice = await fintaxInvoiceService.getInvoiceById(String(inv.id));
    res.json({ success: true, invoice });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// "I have paid": the client reports a transfer (full or part) for an invoice.
app.post('/api/fintax-invoices/:id/payment-notice', async (req: AuthenticatedRequest, res) => {
  try {
    const inv = await fintaxInvoiceService.getInvoiceById(String(req.params.id));
    if (!inv || String(inv.record_status || '').toUpperCase() === 'DRAFT' || !canAccessClient(req, String(inv.client_id))) {
      return res.status(404).json({ success: false, error: 'Invoice not found' });
    }
    const raw = String(req.body?.amount ?? '').trim().replace(/\s/g, '');
    const normalized = raw.includes(',') ? raw.replace(/\./g, '').replace(',', '.') : raw;
    const invoice = await fintaxInvoiceService.addPaymentNotice(String(inv.id), String(inv.client_id), {
      amount: parseFloat(normalized),
      paid_on: req.body?.paid_on,
      note: req.body?.note,
    });
    if (!invoice) return res.status(404).json({ success: false, error: 'Invoice not found' });
    res.json({ success: true, invoice });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err.message });
  }
});

app.post('/api/admin/payment-notices/:id/confirm', async (req: AuthenticatedRequest, res) => {
  try {
    const raw = String(req.body?.amount ?? '').trim().replace(/\s/g, '');
    const normalized = raw.includes(',') ? raw.replace(/\./g, '').replace(',', '.') : raw;
    const override = raw ? parseFloat(normalized) : undefined;
    const invoice = await fintaxInvoiceService.confirmPaymentNotice(
      String(req.params.id),
      req.user?.email || req.user?.id || 'admin',
      override
    );
    res.json({ success: true, invoice });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err.message });
  }
});

app.post('/api/admin/payment-notices/:id/dismiss', async (req: AuthenticatedRequest, res) => {
  try {
    const invoice = await fintaxInvoiceService.dismissPaymentNotice(String(req.params.id), req.user?.email || req.user?.id || 'admin');
    res.json({ success: true, invoice });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// Ledger (client account): invoices, payments and the running balance.
// A client only reads its own; staff name the client (canAccessClient).
app.get('/api/ledger', async (req: AuthenticatedRequest, res) => {
  try {
    const clientId = req.user?.role === 'CLIENT' ? String(req.user.id) : String(req.query.client_id || '').trim();
    if (!clientId || !canAccessClient(req, clientId)) {
      return res.status(403).json({ success: false, error: 'Zugriff verweigert (Access denied).' });
    }
    const ledger = await fintaxInvoiceService.getClientLedger(clientId);
    res.json({ success: true, ledger });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// One client payment spread over the open invoices (oldest first).
app.post('/api/admin/clients/:clientId/payments', async (req: AuthenticatedRequest, res) => {
  try {
    const clientId = String(req.params.clientId || '').trim();
    if (!clientId || !canAccessClient(req, clientId)) {
      return res.status(403).json({ success: false, error: 'Zugriff verweigert (Access denied).' });
    }
    const raw = String(req.body?.amount ?? '').trim().replace(/\s/g, '');
    const normalized = raw.includes(',') ? raw.replace(/\./g, '').replace(',', '.') : raw;
    const result = await fintaxInvoiceService.addClientPayment(
      clientId,
      { amount: parseFloat(normalized), paid_on: req.body?.paid_on, note: req.body?.note },
      req.user?.email || req.user?.id || 'admin'
    );
    res.json({ success: true, ...result });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// ==========================================
// --- CLIENT CONTRACTS (vert, contract, upVert) ---
// ==========================================
// Contracts: a client only ever reaches its own contracts; staff/admin must name a client they may access.
function contractClientIdOf(req: AuthenticatedRequest, requested: unknown): string | null {
  const clientId = req.user?.role === 'CLIENT' ? String(req.user.id) : String(requested || '').trim();
  if (!clientId || !canAccessClient(req, clientId)) return null;
  return clientId;
}
async function contractIfAllowed(req: AuthenticatedRequest, id: string) {
  const contract = await contractService.getContractById(id);
  if (!contract || !canAccessClient(req, String(contract.client_id))) return null;
  return contract;
}

app.get('/api/contracts', async (req: AuthenticatedRequest, res) => {
  try {
    const clientId = contractClientIdOf(req, req.query.client_id || req.headers['x-client-id']);
    if (!clientId) return res.status(403).json({ success: false, error: 'Access denied.' });
    const summary = await contractService.getSummaryForClient(clientId);
    res.json({ success: true, ...summary });
  } catch (err: any) {
    console.error('[contracts] GET summary error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/contracts/queries – open questions from FinTax about the client's contracts (app)
app.get('/api/contracts/queries', async (req: AuthenticatedRequest, res) => {
  try {
    const requested = String(req.query.client_id || '').trim();
    const clientId = req.user?.role === 'CLIENT' ? req.user.id : requested;
    if (!clientId || !canAccessClient(req, clientId)) {
      return res.status(403).json({ success: false, error: 'Access denied.' });
    }
    const queries = await adminContractsQueueService.listQueriesForClient(clientId);
    return res.json({ success: true, queries });
  } catch (err: any) {
    console.error('[GET /api/contracts/queries] Error:', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/contracts/queries/:id/answer – client answers (text + optional file "file")
app.post('/api/contracts/queries/:id/answer', upload.single('file'), async (req: AuthenticatedRequest, res) => {
  try {
    const requested = String(req.body?.client_id || '').trim();
    const clientId = req.user?.role === 'CLIENT' ? req.user.id : requested;
    if (!clientId || !canAccessClient(req, clientId)) {
      if (req.file?.path) { try { fs.unlinkSync(req.file.path); } catch {} }
      return res.status(403).json({ success: false, error: 'Access denied.' });
    }
    const result = await adminContractsQueueService.answerQuery(String(req.params.id || ''), clientId, {
      text: String(req.body?.answer || ''),
      filename: req.file?.originalname || null,
      filePath: req.file?.path || null,
    });
    if (!result.ok) {
      if (req.file?.path) { try { fs.unlinkSync(req.file.path); } catch {} }
      return res.status(400).json({ success: false, error: result.error });
    }
    return res.json({ success: true });
  } catch (err: any) {
    console.error('[POST /api/contracts/queries/:id/answer] Error:', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/contracts/:id', async (req: AuthenticatedRequest, res) => {
  try {
    const contract = await contractIfAllowed(req, String(req.params.id));
    if (!contract) {
      return res.status(404).json({ success: false, error: 'Contract not found' });
    }
    res.json({ success: true, contract });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/contracts/upload-read', upload.single('contract_file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, error: 'No contract file uploaded' });
    }
    const extracted = await contractService.extractContractInfoFromDocument(req.file.path, req.file.originalname);
    res.json({
      success: true,
      extracted,
      uploaded_file: {
        filename: req.file.filename,
        originalname: req.file.originalname,
        path: req.file.path,
        size: req.file.size,
      },
    });
  } catch (err: any) {
    console.error('[contracts] upload-read error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/contracts', async (req: AuthenticatedRequest, res) => {
  try {
    const clientId = contractClientIdOf(req, req.body?.client_id || req.headers['x-client-id']);
    if (!clientId) return res.status(403).json({ success: false, error: 'Access denied.' });
    // Only accept a document path that the upload step stored in the vault (never a path from elsewhere).
    const body = { ...(req.body || {}) };
    if (body.document_path) {
      const resolvedDoc = path.resolve(String(body.document_path));
      if (!resolvedDoc.startsWith(path.resolve(vaultDir) + path.sep) || !fs.existsSync(resolvedDoc)) {
        body.document_path = null;
      }
    }
    const contract = await contractService.createContract(clientId, body);
    res.status(201).json({ success: true, contract });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/contracts/:id/report-change', async (req: AuthenticatedRequest, res) => {
  try {
    if (!(await contractIfAllowed(req, String(req.params.id)))) {
      return res.status(404).json({ success: false, error: 'Contract not found' });
    }
    const { amount, notes, runs_until } = req.body;
    const contract = await contractService.reportChange(String(req.params.id), {
      amount: amount !== undefined ? parseFloat(amount) : undefined,
      notes,
      runs_until,
    });
    if (!contract) {
      return res.status(404).json({ success: false, error: 'Contract not found' });
    }
    res.json({ success: true, contract });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/contracts/:id/end', async (req: AuthenticatedRequest, res) => {
  try {
    if (!(await contractIfAllowed(req, String(req.params.id)))) {
      return res.status(404).json({ success: false, error: 'Contract not found' });
    }
    const { ended_date } = req.body;
    const contract = await contractService.endContract(String(req.params.id), ended_date);
    if (!contract) {
      return res.status(404).json({ success: false, error: 'Contract not found' });
    }
    res.json({ success: true, contract });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/contracts/:id/document', async (req: AuthenticatedRequest, res) => {
  try {
    const contract = await contractIfAllowed(req, String(req.params.id));
    if (!contract) {
      return res.status(404).json({ success: false, error: 'Contract not found' });
    }

    if (contract.document_path && fs.existsSync(contract.document_path)) {
      return res.sendFile(path.resolve(contract.document_path));
    }

    // Fallback: Generate GoBD compliant PDF representation
    const pdfBuffer = contractService.buildContractDemoPdfBuffer(
      contract.title,
      contract.category,
      contract.amount,
      contract.rhythm
    );
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="Contract_${contract.id}.pdf"`);
    res.setHeader('Content-Length', pdfBuffer.length);
    res.send(pdfBuffer);
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Demo contracts are disabled: no demo data in client accounts. Returns the real summary only.
app.post('/api/contracts/seed-demo', async (req: AuthenticatedRequest, res) => {
  try {
    const clientId = contractClientIdOf(req, req.body?.client_id);
    if (!clientId) return res.status(403).json({ success: false, error: 'Access denied.' });
    const summary = await contractService.getSummaryForClient(clientId);
    res.json({ success: true, summary });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Last error handler: upload errors (file too big …) come back as JSON instead of Express' HTML "Internal Server Error" page.
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (res.headersSent) return next(err);
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      const isInvoice = req.path.startsWith('/api/admin/invoices');
      const maxMb = isInvoice ? 25 : req.path.includes('payslip') ? 50 : UPLOAD_MAX_MB;
      return res.status(413).json({
        success: false,
        code: 'FILE_TOO_LARGE',
        max_mb: maxMb,
        error: `Datei zu groß (max. ${maxMb} MB). / File too large (max ${maxMb} MB).`,
      });
    }
    return res.status(400).json({ success: false, code: err.code, error: `Upload error: ${err.message}` });
  }
  console.error('[server] unhandled error:', req.method, req.path, err);
  res.status(500).json({ success: false, error: 'Internal server error' });
});

app.listen(PORT, async () => {
  // admin separation (tenant) must be ready before staff/admin requests are answered
  await adminService.initTables().catch(() => {});
  await tenantService.init();
  await staffAccessService.init();
  console.log(`===============================================`);
  if (isLocalTestMode()) {
    console.log(`MODE: LOCAL TEST - Drive OFF - DB storage_local`);
  }
  printStartupModeBanner();
  console.log(` FinTax Backend Engine running on Port ${PORT}`);
  console.log(` Storage Vault: ${vaultDir}`);
  console.log(` Local AI Provider: ${process.env.AI_PROVIDER || 'ollama'} (ENABLE_AI=${process.env.ENABLE_AI || 'true'})`);
  await testDbConnection();
  await payrollService.initTables();
  try {
    await payslipService.initTables();
  } catch (err: any) {
    console.warn('[Payslips] tables could not be initialised:', err?.message || err);
  }
  await adminService.initTables();
  await bankAccountService.initTables();
  await cashEntryService.initTables();
  await markCashScanDocsBooked();
  await companyMasterDataService.initTables();
  await clientOverviewService.initTables();
  await clientTodoService.initTables();
  await clientCrmService.initTables();
  await clientCalendarService.initTables();
  // Google Calendar: FinTax -> Google on every save/delete, Google -> FinTax on a timer
  googleCalendarService.attachCalendar({
    loadAllEvents: () => clientCalendarService.loadAllEvents(),
    saveFromGoogle: (ev) => clientCalendarService.persistEvent(ev, { silent: true }),
    deleteFromGoogle: async (id) => {
      await clientCalendarService.deleteEventById(id, { silent: true });
    },
  });
  clientCalendarService.onEventSaved((ev) => googleCalendarService.onEventSaved(ev));
  clientCalendarService.onEventDeleted((id) => googleCalendarService.onEventDeleted(id));
  googleCalendarService.start();
  // Google Drive -> FinTax: client folder deleted in Drive => client deleted here (GDRIVE_DELETE_SYNC=on)
  driveDeletionWatcher.start();
  await adminContractsQueueService.initTables();
  await adminCorrespondenceQueueService.initTables();
  await adminBookkeepingService.initTables();
  await adminPayrollService.initTables();
  await fintaxInvoiceService.initTables();
  await contractService.initTables();
  // Own company name for clients without a rules file (from the client master data), refreshed every 10 min
  const refreshOwnCompanyNames = async () => {
    try {
      const names = new Map<string, string>();
      const users = await pool.query(`SELECT id, name FROM users WHERE role = 'CLIENT'`);
      for (const u of users.rows) if (u.id && u.name) names.set(String(u.id), String(u.name));
      try {
        const dossiers = await pool.query(`SELECT client_id, name FROM client_dossiers`);
        for (const d of dossiers.rows) if (d.client_id && d.name) names.set(String(d.client_id), String(d.name));
      } catch {
        // dossier table may not exist yet
      }
      clientRulesService.setFallbackCompanyNames(names);

      // Own identity (invoice direction: own sales invoice vs supplier invoice) from the app "Company details"
      // (company name, IBAN, Steuernummer / USt-IdNr.) + the client's bank accounts + the Stammdaten name.
      const identities = new Map<string, { names: string[]; ibans: string[]; tax_ids: string[] }>();
      const idOf = (cid: string) => {
        let v = identities.get(cid);
        if (!v) {
          v = { names: [], ibans: [], tax_ids: [] };
          identities.set(cid, v);
        }
        return v;
      };
      for (const [cid, name] of names) idOf(cid).names.push(name);
      try {
        const md = await pool.query(`SELECT client_id, checklist_items FROM company_master_data`);
        for (const row of md.rows) {
          if (!row.client_id) continue;
          const items = (row.checklist_items || {}) as Record<string, any>;
          const v = idOf(String(row.client_id));
          const ci = items.company_info?.values || {};
          if (ci.company_name) v.names.push(String(ci.company_name));
          const iban = items.bank_account?.values?.iban;
          if (iban) v.ibans.push(String(iban));
          for (const item of Object.values(items)) {
            for (const [k, val] of Object.entries((item as any)?.values || {})) {
              if (/^(tax_number|vat_id|ust_id|ustid|ust_idnr|vat_number)$/i.test(k) && val) v.tax_ids.push(String(val));
            }
          }
        }
      } catch {
        // company_master_data table may not exist yet
      }
      try {
        const ba = await pool.query(`SELECT client_id, iban_compact FROM bank_accounts`);
        for (const row of ba.rows) if (row.client_id && row.iban_compact) idOf(String(row.client_id)).ibans.push(String(row.iban_compact));
      } catch {
        // bank_accounts table may not exist yet
      }
      clientRulesService.setOwnIdentities(identities);
    } catch (e: any) {
      console.warn('[ClientRules] own company names not loaded:', e?.message || e);
    }
  };
  await refreshOwnCompanyNames();
  setInterval(() => void refreshOwnCompanyNames(), 10 * 60 * 1000);

  try {
    const allDocsOnStartup = dbService.getAll();
    const clientIds = Array.from(new Set(allDocsOnStartup.map((d) => d.client_id).filter(Boolean))) as string[];
    for (const cid of clientIds) {
      await belegIndexService.ensureClientIndexed(cid, allDocsOnStartup);
    }
    // Optional one-time re-index (fresh OCR + Beleg records) for named files, e.g. after an OCR improvement:
    //   FINTAX_REINDEX_FILES=072026_Bankbelege.pdf,072026_Kassebelege.pdf
    const reindexNames = String(process.env.FINTAX_REINDEX_FILES || '')
      .split(',')
      .map((x) => x.trim().toLowerCase())
      .filter(Boolean);
    if (reindexNames.length > 0) {
      for (const d of allDocsOnStartup) {
        if (d.is_duplicate || !d.file_path || !fs.existsSync(d.file_path)) continue;
        if (!reindexNames.includes(String(d.original_filename || '').toLowerCase())) continue;
        const ym = String(d.extracted_data?.invoice_date || '').match(/^(\d{4})-(\d{2})/);
        if (!ym) continue;
        const t0 = Date.now();
        const recs = await belegIndexService.indexDocumentFile(
          d.file_path,
          d.mime_type || 'application/pdf',
          {
            clientId: d.client_id || 'user_client_1',
            year: parseInt(ym[1], 10),
            month: parseInt(ym[2], 10),
            filename: d.original_filename,
            documentId: d.id,
            checksum: d.file_checksum,
          },
          { force: true }
        );
        console.log(`[Re-Index] ${d.original_filename}: ${recs.length} Beleg record(s) in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
      }
    }
    // Uploads that were still "processing" when the server stopped can never finish (the work ran in the old
    // process). Mark them failed so the portal stops showing "Reading…" forever and the client can upload again.
    try {
      const staleBefore = Date.now() - 10 * 60 * 1000;
      let staleCount = 0;
      for (const d of dbService.getAll()) {
        const stuck = d.processing_status === 'processing' || (d.status === 'PROCESSING' && !d.extracted_data);
        if (!stuck || d.is_duplicate) continue;
        const uploadedMs = Date.parse(String(d.uploaded_at || ''));
        if (Number.isFinite(uploadedMs) && uploadedMs > staleBefore) continue;
        dbService.update(d.id, {
          status: 'NEEDS_ATTENTION',
          processing_status: 'failed',
          processing_error: 'Verarbeitung abgebrochen – bitte Datei erneut hochladen',
        });
        staleCount++;
      }
      if (staleCount > 0) console.log(`[Startup] ${staleCount} unfinished upload(s) marked as failed (re-upload possible).`);
    } catch (staleErr: any) {
      console.warn('[Startup] stale upload check:', staleErr?.message || staleErr);
    }

    // SPEED: in local test mode (Drive OFF) the full re-export of every document at startup blocked the server
    // for many minutes, so uploads right after `npm start` hung. Opt in with FINTAX_STARTUP_SYNC=true.
    const skipStartupSync =
      process.env.LOCAL_TEST_MODE === 'true' && process.env.FINTAX_STARTUP_SYNC !== 'true';
    if (skipStartupSync) {
      console.log('[Startup Sync] Skipped (LOCAL_TEST_MODE). Set FINTAX_STARTUP_SYNC=true to run it.');
    } else {
      const count = await syncAllDocumentsToInboxStructure();
      console.log(`[Startup Sync] Synced ${count} documents into Shared with me > _INBOX > 01_Clients hierarchy.`);
    }
  } catch (syncErr) {
    console.warn('[Startup Sync] Note:', syncErr);
  }
  console.log(`===============================================`);
});
