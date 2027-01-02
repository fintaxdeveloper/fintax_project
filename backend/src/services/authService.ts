import crypto from 'crypto';
import dotenv from 'dotenv';
import { Request, Response, NextFunction } from 'express';
import { pool } from './pgClient.js';
import { clientPasswordVault } from './clientPasswordVault.js';
import { smtpMailService } from './smtpMailService.js';
import { totpService } from './totpService.js';

/** Only for a local test machine: OTP_SHOW_ON_SCREEN=true shows the login code on screen. Never on the live server. */
const showOtpOnScreen = (): boolean =>
  String(process.env.OTP_SHOW_ON_SCREEN || '').toLowerCase() === 'true' && process.env.NODE_ENV !== 'production';

/** Send the login code by email. If that fails, the code is written to the server log only (root access), never to the browser. */
async function deliverLoginCode(email: string, name: string, otp: string): Promise<boolean> {
  const sent = await smtpMailService.sendMail({
    to: [email],
    subject: `FinTax Anmeldecode: ${otp}`,
    text:
      `Hallo ${name || ''},\n\n` +
      `Ihr Anmeldecode für FinTax lautet: ${otp}\n` +
      `Er ist 10 Minuten gültig.\n\n` +
      `Wenn Sie sich nicht anmelden wollten, ignorieren Sie diese E-Mail und ändern Sie Ihr Passwort.\n\n` +
      `Your FinTax login code: ${otp} (valid for 10 minutes).\n`,
  });
  if (!sent.ok) {
    console.warn(`[FinTax 2FA] Email to ${maskEmail(email)} failed (${sent.error}). Code for emergency login: [ ${otp} ]`);
  }
  return sent.ok;
}

dotenv.config();

const JWT_SECRET = (process.env.JWT_SECRET || '').trim();
if (!JWT_SECRET || JWT_SECRET.length < 16) {
  throw new Error('FATAL: JWT_SECRET environment variable must be set (minimum 16 characters).');
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: 'CLIENT' | 'STAFF' | 'ADMIN' | 'SUPERADMIN';
  clientNumber?: string;
  phone?: string;
  city?: string;
  profile_image?: string;
  first_login_done?: boolean;
  privacy_accepted?: boolean;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
}

interface PendingOtpSession {
  tempToken: string;
  user: AuthUser;
  otp: string;
  expiresAt: number; // timestamp ms
  createdAt: number;
}

// In-memory 2FA session cache (10 minutes TTL)
const pendingOtpSessions = new Map<string, PendingOtpSession>();

interface PasswordResetSession {
  userId: string;
  email: string;
  otp: string;
  verified: boolean;
  resetToken?: string;
  expiresAt: number;
}

const passwordResetSessions = new Map<string, PasswordResetSession>();

function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!domain) return email;
  const maskedLocal = local.length <= 2 ? `${local[0]}*` : `${local[0]}***${local.slice(-1)}`;
  return `${maskedLocal}@${domain}`;
}

// 1. Native HMAC-SHA256 JWT Implementation (Zero-dependency & High-speed)
function base64UrlEncode(str: string): string {
  return Buffer.from(str)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(str: string): string {
  let base64 = str.replace(/-/g, '+').replace(/_/g, '/');
  while (base64.length % 4) {
    base64 += '=';
  }
  return Buffer.from(base64, 'base64').toString('utf8');
}

export const authService = {
  createToken(user: AuthUser, expiresInHours = 24): string {
    const header = { alg: 'HS256', typ: 'JWT' };
    const payload = {
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      clientNumber: user.clientNumber,
      first_login_done: user.first_login_done,
      privacy_accepted: user.privacy_accepted,
      exp: Math.floor(Date.now() / 1000) + expiresInHours * 3600,
    };

    const encodedHeader = base64UrlEncode(JSON.stringify(header));
    const encodedPayload = base64UrlEncode(JSON.stringify(payload));
    const signature = crypto
      .createHmac('sha256', JWT_SECRET)
      .update(`${encodedHeader}.${encodedPayload}`)
      .digest('base64')
      .replace(/=/g, '')
      .replace(/\+/g, '-')
      .replace(/\//g, '_');

    return `${encodedHeader}.${encodedPayload}.${signature}`;
  },

  verifyToken(token: string): AuthUser | null {
    try {
      const parts = token.split('.');
      if (parts.length !== 3) return null;

      const [encodedHeader, encodedPayload, signature] = parts;
      const expectedSignature = crypto
        .createHmac('sha256', JWT_SECRET)
        .update(`${encodedHeader}.${encodedPayload}`)
        .digest('base64')
        .replace(/=/g, '')
        .replace(/\+/g, '-')
        .replace(/\//g, '_');

      if (signature !== expectedSignature) {
        return null;
      }

      const payload = JSON.parse(base64UrlDecode(encodedPayload));
      if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) {
        return null; // Expired
      }

      return {
        id: payload.sub,
        email: payload.email,
        name: payload.name,
        role: payload.role,
        clientNumber: payload.clientNumber,
        first_login_done: payload.first_login_done,
        privacy_accepted: payload.privacy_accepted,
      };
    } catch {
      return null;
    }
  },

  verifyPassword(plainPassword: string, storedHash: string): boolean {
    if (!plainPassword || !storedHash || !storedHash.includes(':')) {
      return false;
    }

    try {
      const [salt, key] = storedHash.split(':');
      if (!salt || !key) return false;
      const hashed = crypto.scryptSync(plainPassword, salt, 64);
      const keyBuffer = Buffer.from(key, 'hex');
      if (hashed.length !== keyBuffer.length) return false;
      return crypto.timingSafeEqual(hashed, keyBuffer);
    } catch {
      return false;
    }
  },

  hashPassword(password: string): string {
    const salt = crypto.randomBytes(16).toString('hex');
    const hashed = crypto.scryptSync(password, salt, 64).toString('hex');
    return `${salt}:${hashed}`;
  },

  /**
   * PDF Requirement (Page 1 & 11):
   * - Client login: client number or email + password.
   * - Staff login: password plus a one-time code by email (2FA OTP).
   */
  async login(
    identifier: string,
    passwordPlain: string,
    ipAddress = '127.0.0.1'
  ): Promise<{
    requires2FA: boolean;
    tempToken?: string;
    token?: string;
    user?: AuthUser;
    maskedEmail?: string;
    demoOtp?: string; // provided for development & testing convenience
    method?: 'email' | 'totp';
    message: string;
  } | null> {
    const cleanId = identifier.trim().toLowerCase().replace(/^kdnr\s+/i, '');

    // Query user by email OR client_number OR id
    let dbUser: any = null;
    try {
      // Wrap DB query with a 3-second timeout to avoid hanging login
      const dbQueryPromise = pool.query(
        `SELECT id, email, password_hash, name, role, is_active, 
                COALESCE(client_number, '') as client_number,
                COALESCE(phone, '') as phone,
                COALESCE(city, '') as city,
                COALESCE(profile_image, '') as profile_image,
                COALESCE(first_login_done, false) as first_login_done,
                (privacy_accepted_at IS NOT NULL) as privacy_accepted
         FROM users 
         WHERE LOWER(TRIM(email)) = $1 OR LOWER(TRIM(COALESCE(client_number, ''))) = $1 OR LOWER(id) = $1`,
        [cleanId]
      );
      const timeoutPromise = new Promise<null>((resolve) => setTimeout(() => resolve(null), 3000));
      const result = await Promise.race([dbQueryPromise, timeoutPromise]);
      if (result && 'rows' in result && result.rows.length > 0) {
        dbUser = result.rows[0];
      }
    } catch (e) {
      console.warn('[PostgreSQL] Login query fallback check:', (e as any)?.message || e);
    }

    // Fallback demo users ONLY when NODE_ENV is explicitly 'development' (unset NODE_ENV = disabled)
    if (!dbUser && process.env.NODE_ENV === 'development') {
      const fallbackUsers = [
        { id: 'user_admin_1', email: 'admin@fintax.de', password_hash: this.hashPassword('admin123'), name: 'Dr. Michael von FinTax', role: 'ADMIN', client_number: '', is_active: true, first_login_done: true, privacy_accepted: true },
        { id: 'user_admin_2', email: 'partner@fintax.de', password_hash: this.hashPassword('admin123'), name: 'Sarah Lindemann (Partnerin)', role: 'ADMIN', client_number: '', is_active: true, first_login_done: true, privacy_accepted: true },
        { id: 'user_staff_1', email: 'staff@fintax.de', password_hash: this.hashPassword('staff123'), name: 'Sabine Weber', role: 'STAFF', client_number: '', is_active: true, first_login_done: true, privacy_accepted: true },
        { id: 'user_staff_2', email: 'accountant@fintax.de', password_hash: this.hashPassword('staff123'), name: 'Thomas Müller', role: 'STAFF', client_number: '', is_active: true, first_login_done: true, privacy_accepted: true },
        { id: 'user_client_1', email: 'mandant@mustermann.de', password_hash: this.hashPassword('client123'), name: 'Hans Mustermann GmbH', role: 'CLIENT', client_number: 'KD-10042', is_active: true, first_login_done: true, privacy_accepted: true },
        { id: 'user_client_2', email: 'client@mustermann.de', password_hash: this.hashPassword('client123'), name: 'Hans Mustermann GmbH (First-Login Demo)', role: 'CLIENT', client_number: 'KD-10043', is_active: true, first_login_done: false, privacy_accepted: false },
        { id: 'user_qa24_704', email: 'qa24@fintax.de', password_hash: this.hashPassword('client123'), name: 'QA24 GmbH', role: 'CLIENT', client_number: '726', is_active: true, first_login_done: true, privacy_accepted: true },
      ];
      dbUser = fallbackUsers.find(
        (u) => u.email.toLowerCase() === cleanId || u.client_number.toLowerCase() === cleanId || u.id === cleanId
      );
    }

    if (!dbUser || !dbUser.is_active) {
      return null;
    }

    // One-time transparent migration of legacy plain-text passwords in PostgreSQL
    if (dbUser.password_hash && !dbUser.password_hash.includes(':')) {
      if (passwordPlain === dbUser.password_hash) {
        const upgradedHash = this.hashPassword(passwordPlain);
        dbUser.password_hash = upgradedHash;
        pool
          .query(`UPDATE users SET password_hash = $1 WHERE id = $2`, [upgradedHash, dbUser.id])
          .catch(() => {});
      } else {
        return null;
      }
    }

    const isValid = this.verifyPassword(passwordPlain, dbUser.password_hash);
    if (!isValid) {
      return null;
    }

    const isStaffOrAdmin = dbUser.role === 'STAFF' || dbUser.role === 'ADMIN' || dbUser.role === 'SUPERADMIN';
    const isPreActivatedClient = dbUser.id === 'user_client_1' || dbUser.client_number === 'KD-10042';
    const authUser: AuthUser = {
      id: dbUser.id,
      email: dbUser.email,
      name: dbUser.name,
      role: dbUser.role as any,
      clientNumber: dbUser.client_number || undefined,
      phone: dbUser.phone || undefined,
      city: dbUser.city || undefined,
      profile_image: dbUser.profile_image || undefined,
      first_login_done: (isStaffOrAdmin || isPreActivatedClient) ? true : (dbUser.first_login_done || false),
      privacy_accepted: (isStaffOrAdmin || isPreActivatedClient) ? true : (dbUser.privacy_accepted || false),
    };

    // Case A: STAFF & ADMIN require 2FA One-Time Email Code
    if (authUser.role === 'STAFF' || authUser.role === 'ADMIN' || authUser.role === 'SUPERADMIN') {
      const otp = Math.floor(100000 + Math.random() * 900000).toString(); // 6-digit numeric OTP
      const tempToken = `otp_sess_${crypto.randomBytes(16).toString('hex')}`;
      const expiresAt = Date.now() + 10 * 60 * 1000; // 10 minutes

      // Authenticator app switched on → the code comes from the app, no email.
      const useApp = await totpService.isEnabled(authUser.id);
      pendingOtpSessions.set(tempToken, {
        tempToken,
        user: authUser,
        otp,
        expiresAt,
        createdAt: Date.now(),
        method: useApp ? 'totp' : 'email',
      } as any);

      // Audit Log for 2FA generation
      pool.query(
        `INSERT INTO audit_logs (id, user_id, action, resource_type, ip_address, details_json) 
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          `log_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          authUser.id,
          'STAFF_OTP_GENERATED',
          'AUTH_2FA',
          ipAddress,
          JSON.stringify({ role: authUser.role, email: authUser.email, tempToken }),
        ]
      ).catch(() => {});

      if (useApp) {
        return {
          requires2FA: true,
          tempToken,
          user: authUser,
          method: 'totp',
          maskedEmail: maskEmail(authUser.email),
          message: 'Bitte den Code aus Ihrer Authenticator-App eingeben.',
        };
      }
      const mailed = await deliverLoginCode(authUser.email, authUser.name, otp);

      return {
        requires2FA: true,
        tempToken,
        user: authUser,
        method: 'email',
        maskedEmail: maskEmail(authUser.email),
        demoOtp: showOtpOnScreen() ? otp : undefined,
        message: mailed
          ? `Einmalcode an ${maskEmail(authUser.email)} gesendet.`
          : `Einmalcode konnte nicht per E-Mail gesendet werden. Bitte Administrator kontaktieren.`,
      };
    }

    // Case B: CLIENT logs in directly with Client Number / Email + Password
    const token = this.createToken(authUser);

    pool.query(
      `INSERT INTO audit_logs (id, user_id, action, resource_type, ip_address, details_json) 
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        `log_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        authUser.id,
        'CLIENT_LOGIN_DIRECT',
        'AUTH',
        ipAddress,
        JSON.stringify({ role: authUser.role, clientNumber: authUser.clientNumber }),
      ]
    ).catch(() => {});

    return {
      requires2FA: false,
      token,
      user: authUser,
      message: 'Erfolgreich angemeldet (Login successful).',
    };
  },

  /**
   * PDF Requirement: Verifies the 6-digit One-Time Code for Staff/Admin
   */
  async verifyOtp(
    tempToken: string,
    enteredOtp: string,
    ipAddress = '127.0.0.1'
  ): Promise<{ success: boolean; token?: string; user?: AuthUser; error?: string }> {
    const session = pendingOtpSessions.get(tempToken);
    if (!session) {
      return { success: false, error: 'Sitzung abgelaufen oder ungültig. Bitte erneut anmelden.' };
    }

    if (Date.now() > session.expiresAt) {
      pendingOtpSessions.delete(tempToken);
      return { success: false, error: 'Der Einmalcode ist abgelaufen (Gültigkeit 10 Minuten). Bitte neuen Code anfordern.' };
    }

    const codeOk =
      (session as any).method === 'totp'
        ? await totpService.verify(session.user.id, String(enteredOtp || '').trim())
        : session.otp === String(enteredOtp || '').trim();
    if (!codeOk) {
      // max. 5 wrong tries per code, then the login must start again (no guessing through 1,000,000 codes)
      const tries = ((session as any).failedTries || 0) + 1;
      (session as any).failedTries = tries;
      if (tries >= 5) {
        pendingOtpSessions.delete(tempToken);
        return { success: false, error: 'Zu viele falsche Codes. Bitte erneut anmelden.' };
      }
      return { success: false, error: 'Ungültiger Einmalcode. Bitte überprüfen Sie die E-Mail.' };
    }

    // OTP Validated! Issue full token
    const token = this.createToken(session.user);
    pendingOtpSessions.delete(tempToken);

    // Audit log
    pool.query(
      `INSERT INTO audit_logs (id, user_id, action, resource_type, ip_address, details_json) 
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        `log_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        session.user.id,
        'STAFF_2FA_VERIFIED_SUCCESS',
        'AUTH_2FA',
        ipAddress,
        JSON.stringify({ role: session.user.role, email: session.user.email }),
      ]
    ).catch(() => {});

    const verifiedUser: AuthUser = {
      ...session.user,
      first_login_done: true,
      privacy_accepted: true,
    };

    return {
      success: true,
      token,
      user: verifiedUser,
    };
  },

  /**
   * Resend a fresh OTP
   */
  async resendOtp(tempToken: string): Promise<{ success: boolean; demoOtp?: string; message: string }> {
    const session = pendingOtpSessions.get(tempToken);
    if (!session) {
      return { success: false, message: 'Ungültige Sitzung.' };
    }

    const newOtp = Math.floor(100000 + Math.random() * 900000).toString();
    session.otp = newOtp;
    (session as any).failedTries = 0;
    (session as any).method = 'email'; // "send code by email" = backup when the phone is not at hand
    session.expiresAt = Date.now() + 10 * 60 * 1000;
    pendingOtpSessions.set(tempToken, session);

    const mailed = await deliverLoginCode(session.user.email, session.user.name, newOtp);

    return {
      success: true,
      demoOtp: showOtpOnScreen() ? newOtp : undefined,
      message: mailed
        ? `Neuer Einmalcode an ${maskEmail(session.user.email)} gesendet.`
        : `Einmalcode konnte nicht per E-Mail gesendet werden. Bitte Administrator kontaktieren.`,
    };
  },

  /**
   * Step 1: Request Password Reset OTP by Email
   */
  async requestPasswordReset(email: string): Promise<{
    success: boolean;
    maskedEmail?: string;
    demoOtp?: string;
    message?: string;
    error?: string;
  }> {
    const cleanEmail = (email || '').trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      return { success: false, error: 'Bitte geben Sie eine gültige E-Mail-Adresse ein (Please enter a valid email address).' };
    }

    let userRow: { id: string; email: string; is_active: boolean } | null = null;
    try {
      const res = await pool.query(
        'SELECT id, email, is_active FROM users WHERE LOWER(email) = $1 LIMIT 1',
        [cleanEmail]
      );
      if (res.rows.length > 0) {
        userRow = res.rows[0];
      }
    } catch (e) {
      console.warn('[PostgreSQL] Forgot password query error:', (e as any)?.message || e);
    }

    if (!userRow || !userRow.is_active) {
      return { success: false, error: 'Kein aktives Konto mit dieser E-Mail gefunden (No active account found with this email).' };
    }

    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    passwordResetSessions.set(cleanEmail, {
      userId: userRow.id,
      email: userRow.email,
      otp,
      verified: false,
      expiresAt: Date.now() + 10 * 60 * 1000,
    });

    // (The public forgot-password routes are switched off in server.ts; only an admin sets client passwords.)
    return {
      success: true,
      maskedEmail: maskEmail(userRow.email),
      demoOtp: showOtpOnScreen() ? otp : undefined,
      message: `OTP-Code an ${maskEmail(userRow.email)} gesendet (OTP code sent to ${maskEmail(userRow.email)}).`,
    };
  },

  /**
   * Step 2: Verify Password Reset OTP
   */
  verifyPasswordResetOtp(email: string, otp: string): {
    success: boolean;
    resetToken?: string;
    error?: string;
  } {
    const cleanEmail = (email || '').trim().toLowerCase();
    const session = passwordResetSessions.get(cleanEmail);
    if (!session) {
      return { success: false, error: 'Keine aktive Anfrage gefunden. Bitte erneut anfordern (No active request found).' };
    }
    if (Date.now() > session.expiresAt) {
      passwordResetSessions.delete(cleanEmail);
      return { success: false, error: 'OTP-Code abgelaufen. Bitte neuen Code anfordern (OTP expired).' };
    }
    if (session.otp !== (otp || '').trim()) {
      return { success: false, error: 'Ungültiger OTP-Code (Invalid OTP code).' };
    }

    const resetToken = `rst_${crypto.randomBytes(16).toString('hex')}`;
    session.verified = true;
    session.resetToken = resetToken;
    passwordResetSessions.set(cleanEmail, session);

    return { success: true, resetToken };
  },

  /**
   * Step 3: Set New Password after OTP Verification
   */
  async resetPasswordWithToken(
    email: string,
    resetToken: string,
    newPassword: string,
    ip = '127.0.0.1'
  ): Promise<{ success: boolean; message?: string; error?: string }> {
    const cleanEmail = (email || '').trim().toLowerCase();
    const session = passwordResetSessions.get(cleanEmail);
    if (!session || !session.verified || !session.resetToken || session.resetToken !== resetToken) {
      return { success: false, error: 'Ungültige oder nicht verifizierte Anfrage (Invalid or unverified reset session).' };
    }
    if (Date.now() > session.expiresAt) {
      passwordResetSessions.delete(cleanEmail);
      return { success: false, error: 'Sitzung abgelaufen. Bitte erneut versuchen (Session expired).' };
    }
    if (!newPassword || newPassword.length < 8) {
      return { success: false, error: 'Neues Passwort muss mindestens 8 Zeichen lang sein (Minimum 8 characters).' };
    }

    const hashed = this.hashPassword(newPassword);
    await pool.query(
      'UPDATE users SET password_hash = $1, first_login_done = TRUE WHERE id = $2',
      [hashed, session.userId]
    );
    await clientPasswordVault.forgetBecauseClientChanged(session.userId);

    try {
      await pool.query(
        `INSERT INTO audit_logs (id, user_id, action, module, ip_address, details)
         VALUES ($1, $2, 'PASSWORD_RESET_OTP', 'AUTH', $3, $4)`,
        [
          `audit_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
          session.userId,
          ip,
          JSON.stringify({ email: session.email }),
        ]
      );
    } catch {
      // ignore audit failure
    }

    passwordResetSessions.delete(cleanEmail);
    return {
      success: true,
      message: 'Passwort erfolgreich geändert (Password changed successfully).',
    };
  },
};

// Express Middleware for JWT Protection
export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  const queryToken = typeof req.query.token === 'string' ? req.query.token : '';
  const token = authHeader && authHeader.startsWith('Bearer ') ? authHeader.substring(7) : queryToken;

  if (!token) {
    return res.status(401).json({ error: 'Nicht autorisiert (Authorization header missing or invalid).' });
  }

  const user = authService.verifyToken(token);
  if (!user) {
    return res.status(401).json({ error: 'Sitzung abgelaufen (Invalid or expired token).' });
  }

  req.user = user;
  next();
}

// Express Middleware for Role-Based Access Control (RBAC)
export function requireRole(...allowedRoles: Array<'CLIENT' | 'STAFF' | 'ADMIN' | 'SUPERADMIN'>) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Nicht autorisiert (Unauthenticated).' });
    }

    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: `Zugriff verweigert (Forbidden for role ${req.user.role}). Erforderlich: ${allowedRoles.join(', ')}`,
      });
    }

    next();
  };
}
