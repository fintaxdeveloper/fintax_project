/**
 * Web session handling (client portal + admin/staff portal).
 * - Access token (short) in localStorage 'fintax_token'.
 * - Refresh token: httpOnly cookie set by the server (live). On localhost dev the server also returns it
 *   in the body, then it is kept in 'fintax_refresh' (only there).
 * - installAuthFetch(): wraps window.fetch – adds Bearer token, refreshes shortly before expiry,
 *   on 401 refreshes once and retries; if the refresh fails the session ends and the login page shows.
 */

export const TOKEN_KEY = 'fintax_token';
export const USER_KEY = 'fintax_user';
export const REFRESH_KEY = 'fintax_refresh';
export const EXPIRED_FLAG = 'fintax_session_expired';
export const SESSION_EXPIRED_EVENT = 'fintax:session-expired';
export const TOKEN_UPDATED_EVENT = 'fintax:token-updated';

const isLocal = () =>
  typeof window !== 'undefined' &&
  (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

export const AUTH_API_BASE = isLocal() ? 'http://127.0.0.1:5000/api' : '/api';

const NO_AUTH_RETRY = ['/auth/login', '/auth/verify-otp', '/auth/resend-otp', '/auth/refresh', '/auth/logout'];

let nativeFetch: typeof window.fetch = (...args) => window.fetch(...args);
let refreshing: Promise<string | null> | null = null;

function tokenExp(token: string): number {
  try {
    const part = token.split('.')[1] || '';
    const json = atob(part.replace(/-/g, '+').replace(/_/g, '/'));
    const exp = Number(JSON.parse(json).exp);
    return Number.isFinite(exp) ? exp : 0;
  } catch {
    return 0;
  }
}

/** Stores the tokens of a login / refresh response. */
export function storeSession(data: { token?: string; refresh_token?: string; user?: unknown }) {
  if (data.token) localStorage.setItem(TOKEN_KEY, data.token);
  if (data.refresh_token) localStorage.setItem(REFRESH_KEY, data.refresh_token);
  if (data.user) localStorage.setItem(USER_KEY, JSON.stringify(data.user));
  sessionStorage.removeItem(EXPIRED_FLAG);
}

export function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
  localStorage.removeItem(REFRESH_KEY);
}

/** Ends the session locally and tells the app to show the login page. */
export function expireSession(message = 'Ihre Sitzung ist abgelaufen. Bitte melden Sie sich erneut an.') {
  const hadSession = Boolean(localStorage.getItem(TOKEN_KEY) || localStorage.getItem(USER_KEY));
  clearSession();
  if (hadSession) sessionStorage.setItem(EXPIRED_FLAG, message);
  window.dispatchEvent(new CustomEvent(SESSION_EXPIRED_EVENT, { detail: { message } }));
}

/** One refresh at a time (all parallel requests wait for the same one). Returns the new token or null. */
export function refreshAccessToken(): Promise<string | null> {
  if (refreshing) return refreshing;
  refreshing = (async () => {
    try {
      const rt = localStorage.getItem(REFRESH_KEY) || '';
      const res = await nativeFetch(`${AUTH_API_BASE}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-FinTax-Client': 'web' },
        body: JSON.stringify(rt ? { refresh_token: rt } : {}),
      });
      if (!res.ok) return null;
      const data = await res.json();
      if (!data?.token) return null;
      storeSession(data);
      window.dispatchEvent(new CustomEvent(TOKEN_UPDATED_EVENT, { detail: { token: data.token, user: data.user } }));
      return String(data.token);
    } catch {
      return null;
    } finally {
      setTimeout(() => {
        refreshing = null;
      }, 0);
    }
  })();
  return refreshing;
}

/** Tells the server to end this login (refresh token revoked). Never throws. */
export async function serverLogout(): Promise<void> {
  try {
    const rt = localStorage.getItem(REFRESH_KEY) || '';
    await nativeFetch(`${AUTH_API_BASE}/auth/logout`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-FinTax-Client': 'web' },
      body: JSON.stringify(rt ? { refresh_token: rt } : {}),
    });
  } catch {
    /* offline: the local session is cleared anyway */
  }
}

export function installAuthFetch() {
  const original = window.fetch.bind(window);
  nativeFetch = original;

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (!urlStr.includes('/api/')) return original(input, init);

    const isAuthCall = NO_AUTH_RETRY.some((p) => urlStr.includes(p));
    const baseHeaders = () => new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));

    if (isAuthCall) {
      const headers = baseHeaders();
      if (!headers.has('X-FinTax-Client')) headers.set('X-FinTax-Client', 'web');
      return original(input, { ...init, headers, credentials: init?.credentials || 'include' });
    }

    let token = localStorage.getItem(TOKEN_KEY);
    if (!token) return original(input, init);

    // refresh shortly before expiry, so most requests never see a 401
    const exp = tokenExp(token);
    if (exp && exp - Math.floor(Date.now() / 1000) < 60) {
      const fresh = await refreshAccessToken();
      if (fresh) token = fresh;
      else {
        expireSession();
        return new Response(JSON.stringify({ error: 'Sitzung abgelaufen.', code: 'SESSION_EXPIRED' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    const send = (tok: string) => {
      const headers = baseHeaders();
      const own = headers.get('Authorization');
      // replace an old Bearer token that the caller copied from localStorage earlier
      if (!own || own.startsWith('Bearer ')) headers.set('Authorization', `Bearer ${tok}`);
      return original(input, { ...init, headers });
    };

    const res = await send(token);
    if (res.status !== 401) return res;

    const fresh = await refreshAccessToken();
    if (!fresh) {
      expireSession();
      return res;
    }
    return send(fresh);
  };
}
