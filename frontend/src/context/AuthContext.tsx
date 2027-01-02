import React, { createContext, useContext, useState, useEffect } from 'react';
import { storeSession, clearSession, serverLogout, SESSION_EXPIRED_EVENT, TOKEN_UPDATED_EVENT } from '../authSession';

export type UserRole = 'CLIENT' | 'STAFF' | 'ADMIN' | 'SUPERADMIN';

export interface User {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  clientNumber?: string;
  phone?: string;
  city?: string;
  profile_image?: string;
  first_login_done?: boolean;
  privacy_accepted?: boolean;
}

export interface LoginResult {
  success: boolean;
  requires2FA?: boolean;
  tempToken?: string;
  maskedEmail?: string;
  demoOtp?: string;
  method?: 'email' | 'totp';
  error?: string;
}

interface AuthContextType {
  user: User | null;
  token: string | null;
  activePortal: UserRole;
  login: (identifier: string, password: string) => Promise<LoginResult>;
  verifyOtp: (tempToken: string, otp: string) => Promise<{ success: boolean; error?: string }>;
  resendOtp: (tempToken: string) => Promise<{ success: boolean; demoOtp?: string; error?: string }>;
  quickLogin: (role: UserRole) => Promise<LoginResult>;
  logout: () => void;
  switchPortal: (portal: UserRole) => void;
  refreshProfile: () => Promise<void>;
  updateProfile: (updates: { name?: string; phone?: string; city?: string }) => Promise<{ success: boolean; error?: string }>;
  uploadAvatar: (file: File) => Promise<{ success: boolean; profile_image?: string; error?: string }>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const DEMO_CREDENTIALS: Partial<Record<UserRole, { identifier: string; pass: string }>> = {
  CLIENT: { identifier: 'KD-10042', pass: 'client123' },
  STAFF: { identifier: 'accountant@fintax.de', pass: 'staff123' },
  ADMIN: { identifier: 'admin@fintax.de', pass: 'admin123' },
};

const API_BASE =
  typeof window !== 'undefined' &&
  window.location.hostname !== 'localhost' &&
  window.location.hostname !== '127.0.0.1'
    ? '/api'
    : 'http://127.0.0.1:5000/api';

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(() => {
    const saved = localStorage.getItem('fintax_user');
    return saved ? JSON.parse(saved) : null;
  });

  const [token, setToken] = useState<string | null>(() => {
    return localStorage.getItem('fintax_token');
  });

  // Staff work in the admin portal (same screens, only the clients assigned to them).
  const portalOfRole = (role?: UserRole | null): UserRole => (role === 'STAFF' ? 'ADMIN' : (role as UserRole) || 'ADMIN');

  const [activePortal, setActivePortal] = useState<UserRole>(() => portalOfRole(user?.role as UserRole));

  useEffect(() => {
    if (user?.role) {
      setActivePortal(portalOfRole(user.role));
    }
  }, [user]);

  const login = async (identifier: string, password: string): Promise<LoginResult> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(`${API_BASE}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, password }),
        signal: controller.signal,
      });
      clearTimeout(timer);

      const data = await res.json();
      if (!res.ok) {
        return { success: false, error: data.error || 'Login failed' };
      }

      // Check if Staff 2FA Email OTP is required
      if (data.requires2FA) {
        return {
          success: true,
          requires2FA: true,
          tempToken: data.tempToken,
          maskedEmail: data.maskedEmail,
          demoOtp: data.demoOtp,
          method: data.method === 'totp' ? 'totp' : 'email',
        };
      }

      // Direct client login
      setUser(data.user);
      setToken(data.token);
      setActivePortal(portalOfRole(data.user.role));
      storeSession({ token: data.token, refresh_token: data.refresh_token, user: data.user });

      return { success: true, requires2FA: false };
    } catch (err: any) {
      return { success: false, error: err.message || 'Server connection error' };
    }
  };

  const verifyOtp = async (tempToken: string, otp: string) => {
    try {
      const res = await fetch(`${API_BASE}/auth/verify-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tempToken, otp }),
      });

      const data = await res.json();
      if (!res.ok) {
        return { success: false, error: data.error || 'OTP verification failed' };
      }

      setUser(data.user);
      setToken(data.token);
      setActivePortal(portalOfRole(data.user.role));
      storeSession({ token: data.token, refresh_token: data.refresh_token, user: data.user });

      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message || 'Verbindung zum Server fehlgeschlagen' };
    }
  };

  const resendOtp = async (tempToken: string) => {
    try {
      const res = await fetch(`${API_BASE}/auth/resend-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tempToken }),
      });

      const data = await res.json();
      if (!res.ok) {
        return { success: false, error: data.error || 'Konnte Code nicht neu senden' };
      }

      return { success: true, demoOtp: data.demoOtp };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  };

  const quickLogin = async (role: UserRole) => {
    const cred = DEMO_CREDENTIALS[role];
    if (!cred) return { success: false, error: 'No demo login for this role.' } as LoginResult;
    return await login(cred.identifier, cred.pass);
  };

  const refreshProfile = async () => {
    if (!user?.id) return;
    try {
      const headers: Record<string, string> = {};
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch(`${API_BASE}/auth/profile?userId=${encodeURIComponent(user.id)}`, { headers });
      if (res.ok) {
        const data = await res.json();
        setUser((prev) => {
          if (!prev) return null;
          const updated: User = {
            ...prev,
            name: data.name || prev.name,
            phone: data.phone ?? prev.phone ?? '',
            city: data.city ?? prev.city ?? '',
            profile_image: data.profile_image ?? prev.profile_image ?? '',
            first_login_done: data.first_login_done,
            privacy_accepted: data.privacy_accepted,
          };
          localStorage.setItem('fintax_user', JSON.stringify(updated));
          return updated;
        });
      }
    } catch (e) {
      console.warn('Could not refresh user profile:', e);
    }
  };

  const updateProfile = async (updates: { name?: string; phone?: string; city?: string }) => {
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch(`${API_BASE}/auth/profile`, {
        method: 'PUT',
        headers,
        body: JSON.stringify(updates),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        return { success: false, error: data.error || 'Profil konnte nicht gespeichert werden.' };
      }
      if (data.user) {
        setUser((prev) => {
          const merged: User = { ...(prev || data.user), ...data.user };
          localStorage.setItem('fintax_user', JSON.stringify(merged));
          return merged;
        });
      }
      return { success: true };
    } catch (e: any) {
      return { success: false, error: e?.message || 'Netzwerkfehler' };
    }
  };

  const uploadAvatar = async (file: File) => {
    try {
      const formData = new FormData();
      formData.append('avatar', file);
      const headers: Record<string, string> = {};
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch(`${API_BASE}/auth/profile/avatar`, {
        method: 'POST',
        headers,
        body: formData,
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        return { success: false, error: data.error || 'Bild-Upload fehlgeschlagen.' };
      }
      setUser((prev) => {
        if (!prev) return null;
        const merged: User = {
          ...prev,
          ...(data.user || {}),
          profile_image: data.profile_image || data.user?.profile_image || prev.profile_image,
        };
        localStorage.setItem('fintax_user', JSON.stringify(merged));
        return merged;
      });
      return { success: true, profile_image: data.profile_image };
    } catch (e: any) {
      return { success: false, error: e?.message || 'Upload-Fehler' };
    }
  };

  useEffect(() => {
    if (user?.id) {
      refreshProfile();
    }
  }, [user?.id]);

  // silent refresh gave a new access token -> keep React state in step
  useEffect(() => {
    const onToken = (e: Event) => {
      const detail = (e as CustomEvent).detail || {};
      if (detail.token) setToken(detail.token);
      if (detail.user) {
        setUser((prev) => (prev ? { ...prev, ...detail.user } : prev));
      }
    };
    // refresh failed / session ended -> back to the login page
    const onExpired = () => {
      setUser(null);
      setToken(null);
    };
    window.addEventListener(TOKEN_UPDATED_EVENT, onToken);
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);
    return () => {
      window.removeEventListener(TOKEN_UPDATED_EVENT, onToken);
      window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
    };
  }, []);

  const logout = () => {
    void serverLogout().finally(() => clearSession());
    setUser(null);
    setToken(null);
    localStorage.removeItem('fintax_user');
    localStorage.removeItem('fintax_token');
  };

  const switchPortal = (portal: UserRole) => {
    // the old staff console is gone: staff always land in the admin portal
    setActivePortal(portal === 'STAFF' ? 'ADMIN' : portal);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        activePortal,
        login,
        verifyOtp,
        resendOtp,
        quickLogin,
        logout,
        switchPortal,
        refreshProfile,
        updateProfile,
        uploadAvatar,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
