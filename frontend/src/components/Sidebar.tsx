import React, { useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useSnackbar } from '../context/SnackbarContext';
import { MESSAGES_CHANGED_EVENT } from './ClientChatModal';
import type { Language } from '../translations';
import fintaxLogo from '../assets/fintax_logo.jpeg';
import {
  Users,
  FolderTree,
  FileCheck2,
  Receipt,
  Landmark,
  Mail,
  LogOut,
  ChevronLeft,
  ChevronRight,
  LayoutDashboard,
  Building2,
  CalendarClock,
  CalendarDays,
  MessageSquare,
  Upload,
  X,
} from 'lucide-react';

export type ClientTabType = 'OVERVIEW' | 'FORMATION' | 'ACCOUNTING' | 'PAYROLL' | 'CORRESPONDENCE' | 'VAULT';

export type AdminTabType = 'CLIENT_OVERVIEW' | 'CLIENT_IMPORT' | 'TODOS' | 'CRM' | 'CALENDAR' | 'CONTRACTS' | 'CORRESPONDENCE' | 'BOOKKEEPING' | 'PAYROLL' | 'USERS' | 'ASSIGNMENTS' | 'DELETIONS' | 'FOLDERS' | 'AUDIT' | 'COMPANY_DETAILS' | 'INVOICES' | 'MESSAGES';

interface SidebarProps {
  lang: Language;
  collapsed: boolean;
  onToggleCollapse: () => void;
  // Mobile drawer support
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
  // Admin navigation state
  adminTab?: AdminTabType;
  onAdminTabChange?: (tab: AdminTabType) => void;
  // Staff navigation state
  staffTab?: 'INVOICES' | 'BANK' | 'CORR' | 'PAYROLL' | 'VAULT';
  onStaffTabChange?: (tab: 'INVOICES' | 'BANK' | 'CORR' | 'PAYROLL' | 'VAULT') => void;
  // Client navigation state
  clientTab?: ClientTabType | 'DOCS';
  onClientTabChange?: (tab: ClientTabType) => void;
  // Stats for badge counts
  pendingReviewCount?: number;
  pendingApprovalsCount?: number;
}

export const Sidebar: React.FC<SidebarProps> = ({
  lang,
  collapsed,
  onToggleCollapse,
  mobileOpen = false,
  onCloseMobile,
  adminTab = 'CLIENT_OVERVIEW',
  onAdminTabChange,
  staffTab = 'INVOICES',
  onStaffTabChange,
  clientTab = 'DOCS',
  onClientTabChange,
  pendingReviewCount = 0,
}) => {
  const { user, activePortal, logout, token } = useAuth();
  const { info } = useSnackbar();

  // Unread client messages (admin portal): badge on "Messages" + a notice when a new one arrives.
  const [unreadMessages, setUnreadMessages] = useState(0);
  const lastUnreadRef = useRef<number | null>(null);
  const isAdminPortal = activePortal === 'ADMIN' && !!user;
  useEffect(() => {
    if (!isAdminPortal || !token) {
      setUnreadMessages(0);
      lastUnreadRef.current = null;
      return;
    }
    const apiBase =
      window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1'
        ? '/api'
        : 'http://localhost:5000/api';
    let stopped = false;
    const load = async () => {
      try {
        const res = await fetch(`${apiBase}/admin/messages/threads`, { headers: { Authorization: `Bearer ${token}` } });
        const data = await res.json();
        if (stopped || !res.ok || !data.ok) return;
        const threads: Array<{ unread?: number; client_name?: string }> = data.threads || [];
        const total = threads.reduce((sum, t) => sum + (Number(t.unread) || 0), 0);
        const prev = lastUnreadRef.current;
        if (prev !== null && total > prev) {
          const from = threads.filter((t) => (Number(t.unread) || 0) > 0).map((t) => t.client_name).filter(Boolean);
          info(
            lang === 'de'
              ? `Neue Nachricht${from.length ? ` von ${from.slice(0, 2).join(', ')}` : ''}`
              : `New message${from.length ? ` from ${from.slice(0, 2).join(', ')}` : ''}`,
            lang === 'de' ? 'Nachrichten' : 'Messages'
          );
        }
        lastUnreadRef.current = total;
        setUnreadMessages(total);
      } catch {
        // badge only – try again next round
      }
    };
    load();
    const timer = window.setInterval(load, 20000);
    const onChange = () => load();
    window.addEventListener(MESSAGES_CHANGED_EVENT, onChange);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      window.removeEventListener(MESSAGES_CHANGED_EVENT, onChange);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdminPortal, token, lang]);

  if (!user) return null;

  // staff use the admin portal, without the admin tasks (users, client import, folder templates, audit)
  const isStaff = user.role === 'STAFF';

  const roleBadgeInfo = {
    ADMIN: { label: 'Administrator', bg: '#eff6ff', text: '#1d4ed8', border: '#bfdbfe' },
    STAFF: { label: lang === 'de' ? 'Kanzlei / Prüfer' : 'Staff / Auditor', bg: '#eff6ff', text: '#1d4ed8', border: '#bfdbfe' },
    CLIENT: { label: lang === 'de' ? 'Mandant' : 'Client', bg: '#ecfdf5', text: '#059669', border: '#a7f3d0' },
    SUPERADMIN: { label: 'Super Admin', bg: '#f1f5f9', text: '#0f172a', border: '#cbd5e1' },
  }[user.role];

  const handleAdminTab = (tab: AdminTabType) => {
    // A client page lives in the URL (/admin/clients/555). Drop it first, otherwise the freshly
    // opened Client overview reads the URL again and reopens the same client.
    if (tab === 'CLIENT_OVERVIEW' && /^\/admin\/clients\/./.test(window.location.pathname)) {
      window.history.replaceState(window.history.state, '', '/admin/clients');
    }
    window.dispatchEvent(new CustomEvent('fintax:sidebar-nav'));
    // Clicking "Client overview" again while a client page is open goes back to the list.
    if (tab === 'CLIENT_OVERVIEW') window.dispatchEvent(new CustomEvent('fintax:client-overview-home'));
    if (onAdminTabChange) onAdminTabChange(tab);
    if (onCloseMobile) onCloseMobile();
  };

  const handleStaffTab = (tab: 'INVOICES' | 'BANK' | 'CORR' | 'PAYROLL' | 'VAULT') => {
    if (onStaffTabChange) onStaffTabChange(tab);
    if (onCloseMobile) onCloseMobile();
  };

  const handleClientTab = (tab: ClientTabType) => {
    if (onClientTabChange) onClientTabChange(tab);
    if (onCloseMobile) onCloseMobile();
  };

  return (
    <aside
      className={`fintax-sidebar ${mobileOpen ? 'mobile-open' : ''}`}
      data-fx-nav="1"
      style={{
        width: collapsed ? '80px' : '260px',
        backgroundColor: '#ffffff',
        borderRight: '1px solid #e2e8f0',
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
        position: 'sticky',
        top: 0,
        height: '100vh',
        transition: 'width 0.25s cubic-bezier(0.16, 1, 0.3, 1)',
        zIndex: 90,
        boxShadow: '2px 0 12px rgba(15, 23, 42, 0.03)',
        flexShrink: 0,
      }}
    >
      <style>{FX_NAV_CSS}</style>
      {/* ── Top Header / Brand Logo ── */}
      <div
        style={{
          padding: collapsed ? '1.25rem 0.5rem' : '1.25rem 1.25rem',
          borderBottom: '1px solid #e2e8f0',
          display: 'flex',
          alignItems: 'center',
          justifyContent: collapsed ? 'center' : 'space-between',
          backgroundColor: '#ffffff',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', overflow: 'hidden' }}>
          {!collapsed ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
              <img
                src={fintaxLogo}
                alt="FinTax Consulting"
                style={{
                  height: '38px',
                  width: 'auto',
                  maxWidth: '175px',
                  objectFit: 'contain',
                  display: 'block',
                }}
              />
              <span
                style={{
                  fontSize: '0.6rem',
                  fontWeight: 700,
                  backgroundColor: '#f1f5f9',
                  color: '#475569',
                  border: '1px solid #e2e8f0',
                  padding: '2px 5px',
                  borderRadius: '4px',
                  letterSpacing: '0.04em',
                }}
              >
                SKR03
              </span>
            </div>
          ) : (
            <div
              style={{
                width: '40px',
                height: '40px',
                borderRadius: '10px',
                background: '#ffffff',
                border: '1px solid #e2e8f0',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                overflow: 'hidden',
                padding: '4px',
                boxShadow: '0 2px 6px rgba(0,0,0,0.04)',
              }}
            >
              <img
                src={fintaxLogo}
                alt="FinTax"
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: 'contain',
                }}
              />
            </div>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
          {/* Mobile close button (only visible on mobile drawer) */}
          {onCloseMobile && (
            <button
              type="button"
              className="fintax-mobile-close-btn"
              onClick={onCloseMobile}
              title={lang === 'de' ? 'Menü schließen' : 'Close menu'}
            >
              <X size={18} />
            </button>
          )}

          {!collapsed && (
            <button
              type="button"
              className="fintax-desktop-collapse-btn"
              onClick={onToggleCollapse}
              style={{
                background: '#f8fafc',
                border: '1px solid #e2e8f0',
                borderRadius: '6px',
                padding: '6px',
                color: '#64748b',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                transition: 'all 0.2s',
              }}
              title={lang === 'de' ? 'Seitenleiste einklappen' : 'Collapse sidebar'}
            >
              <ChevronLeft size={16} />
            </button>
          )}
        </div>
      </div>

      {/* ── Navigation Menu Section ── */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '0.75rem 0.75rem', display: 'flex', flexDirection: 'column', gap: '4px' }}>
        {!collapsed && (
          <div
            style={{
              fontSize: '0.6875rem',
              fontWeight: 700,
              color: '#94a3b8',
              textTransform: 'uppercase',
              letterSpacing: '0.08em',
              padding: '0.5rem 0.75rem 0.25rem 0.75rem',
            }}
          >
            {activePortal === 'ADMIN'
              ? isStaff
                ? (lang === 'de' ? 'Meine Mandanten' : 'My clients')
                : (lang === 'de' ? 'Administration' : 'Administration')
              : activePortal === 'STAFF'
              ? (lang === 'de' ? 'Kanzlei Module' : 'Staff Modules')
              : (lang === 'de' ? 'Mein Mandant' : 'Client Modules')}
          </div>
        )}

        {/* ── ADMIN NAV ITEMS ── */}
        {activePortal === 'ADMIN' && (
          <>
            <NavItem
              icon={<LayoutDashboard size={18} />}
              label={lang === 'de' ? 'Mandantenübersicht' : 'Client overview'}
              active={adminTab === 'CLIENT_OVERVIEW'}
              collapsed={collapsed}
              onClick={() => handleAdminTab('CLIENT_OVERVIEW')}
            />
            {!isStaff && (
              <NavItem
                icon={<Upload size={18} />}
                label={lang === 'de' ? 'Mandanten-Import-Center' : 'Client Import Center'}
                active={adminTab === 'CLIENT_IMPORT'}
                collapsed={collapsed}
                onClick={() => handleAdminTab('CLIENT_IMPORT')}
              />
            )}
            <NavItem
              icon={<CalendarClock size={18} />}
              label={lang === 'de' ? 'To-dos & Fristen' : 'To-dos & deadlines'}
              active={adminTab === 'TODOS'}
              collapsed={collapsed}
              onClick={() => handleAdminTab('TODOS')}
            />
            <NavItem
              icon={<MessageSquare size={18} />}
              label="CRM"
              active={adminTab === 'CRM'}
              collapsed={collapsed}
              onClick={() => handleAdminTab('CRM')}
            />
            <NavItem
              icon={<CalendarDays size={18} />}
              label={lang === 'de' ? 'Kalender' : 'Calendar'}
              active={adminTab === 'CALENDAR'}
              collapsed={collapsed}
              onClick={() => handleAdminTab('CALENDAR')}
            />
            {!isStaff && (
              <NavItem
                icon={<Users size={18} />}
                label={lang === 'de' ? 'Benutzerverwaltung' : 'User Management'}
                active={adminTab === 'USERS'}
                collapsed={collapsed}
                onClick={() => handleAdminTab('USERS')}
              />
            )}
            <NavItem
              icon={<FolderTree size={18} />}
              label={isStaff ? (lang === 'de' ? 'Mandantenordner' : 'Client folders') : lang === 'de' ? 'Ordner-Struktur' : 'Folder Templates'}
              active={adminTab === 'FOLDERS'}
              collapsed={collapsed}
              onClick={() => handleAdminTab('FOLDERS')}
            />
            <NavItem
              icon={<Mail size={18} />}
              label={lang === 'de' ? 'Korrespondenz' : 'Correspondence'}
              active={adminTab === 'CORRESPONDENCE'}
              collapsed={collapsed}
              onClick={() => handleAdminTab('CORRESPONDENCE')}
            />
            <NavItem
              icon={<MessageSquare size={18} />}
              label={lang === 'de' ? 'Nachrichten' : 'Messages'}
              active={adminTab === 'MESSAGES'}
              collapsed={collapsed}
              badge={unreadMessages > 0 ? unreadMessages : undefined}
              badgeColor="#dc2626"
              onClick={() => handleAdminTab('MESSAGES')}
            />
            <NavItem
              icon={<Landmark size={18} />}
              label={lang === 'de' ? 'Buchhaltung (FiBu)' : 'Bookkeeping'}
              active={adminTab === 'BOOKKEEPING'}
              collapsed={collapsed}
              onClick={() => handleAdminTab('BOOKKEEPING')}
            />
            <NavItem
              icon={<Users size={18} />}
              label={lang === 'de' ? 'Lohnbuchhaltung' : 'Payroll'}
              active={adminTab === 'PAYROLL'}
              collapsed={collapsed}
              onClick={() => handleAdminTab('PAYROLL')}
            />
            <NavItem
              icon={<Receipt size={18} />}
              label={lang === 'de' ? 'Rechnungen' : 'Invoices'}
              active={adminTab === 'INVOICES'}
              collapsed={collapsed}
              onClick={() => handleAdminTab('INVOICES')}
            />
            {!isStaff && (
              <NavItem
                icon={<FileCheck2 size={18} />}
                label={lang === 'de' ? 'DSGVO Audit-Log' : 'Audit Trail'}
                active={adminTab === 'AUDIT'}
                collapsed={collapsed}
                onClick={() => handleAdminTab('AUDIT')}
              />
            )}
          </>
        )}

        {/* ── STAFF NAV ITEMS ── */}
        {activePortal === 'STAFF' && (
          <>
            <NavItem
              icon={<Receipt size={18} />}
              label={lang === 'de' ? 'Belegprüfung & AI' : 'Invoices & AI'}
              active={staffTab === 'INVOICES'}
              badge={pendingReviewCount > 0 ? pendingReviewCount : undefined}
              badgeColor="#f59e0b"
              collapsed={collapsed}
              onClick={() => handleStaffTab('INVOICES')}
            />
            <NavItem
              icon={<Landmark size={18} />}
              label={lang === 'de' ? 'Kontoauszüge' : 'Bank Statements'}
              active={staffTab === 'BANK'}
              collapsed={collapsed}
              onClick={() => handleStaffTab('BANK')}
            />
            <NavItem
              icon={<Mail size={18} />}
              label={lang === 'de' ? 'Finanzamt-Briefe' : 'Tax Correspondence'}
              active={staffTab === 'CORR'}
              collapsed={collapsed}
              onClick={() => handleStaffTab('CORR')}
            />
            <NavItem
              icon={<Users size={18} />}
              label={lang === 'de' ? 'Lohnbuchhaltung' : 'Payroll (LoBu)'}
              active={staffTab === 'PAYROLL'}
              collapsed={collapsed}
              onClick={() => handleStaffTab('PAYROLL')}
            />
            <NavItem
              icon={<FolderTree size={18} />}
              label={lang === 'de' ? 'Mandanten-Vault' : 'Client Vault'}
              active={staffTab === 'VAULT'}
              collapsed={collapsed}
              onClick={() => handleStaffTab('VAULT')}
            />
          </>
        )}

        {/* ── CLIENT NAV ITEMS ── */}
        {activePortal === 'CLIENT' && (
          <>
            <NavItem
              icon={<LayoutDashboard size={18} />}
              label={lang === 'de' ? 'Übersicht & Dashboard' : 'Overview & Dashboard'}
              active={clientTab === 'OVERVIEW' || clientTab === 'DOCS' || !clientTab}
              collapsed={collapsed}
              onClick={() => handleClientTab('OVERVIEW')}
            />
            <NavItem
              icon={<Building2 size={18} />}
              label={lang === 'de' ? 'Gründungsunterlagen' : 'Formation Documents'}
              active={clientTab === 'FORMATION'}
              collapsed={collapsed}
              onClick={() => handleClientTab('FORMATION')}
            />
            <NavItem
              icon={<Receipt size={18} />}
              label={lang === 'de' ? 'Finanzbuchhaltung' : 'Financial Accounting'}
              active={clientTab === 'ACCOUNTING'}
              collapsed={collapsed}
              onClick={() => handleClientTab('ACCOUNTING')}
            />
            <NavItem
              icon={<Users size={18} />}
              label={lang === 'de' ? 'Lohn & Personal' : 'Payroll Documents'}
              active={clientTab === 'PAYROLL'}
              collapsed={collapsed}
              onClick={() => handleClientTab('PAYROLL')}
            />
            <NavItem
              icon={<Mail size={18} />}
              label={lang === 'de' ? 'Schriftverkehr' : 'Correspondence'}
              active={clientTab === 'CORRESPONDENCE'}
              collapsed={collapsed}
              badge={lang === 'de' ? 'Neu' : 'New'}
              badgeColor="#d4a359"
              onClick={() => handleClientTab('CORRESPONDENCE')}
            />
            <NavItem
              icon={<FolderTree size={18} />}
              label={lang === 'de' ? 'Mandanten-Archiv (00-03)' : 'My Vault Folders'}
              active={clientTab === 'VAULT'}
              collapsed={collapsed}
              onClick={() => handleClientTab('VAULT')}
            />
          </>
        )}
      </div>

      {/* ── Collapsed Toggle Button when collapsed ── */}
      {collapsed && (
        <div style={{ padding: '0.75rem', display: 'flex', justifyContent: 'center', borderTop: '1px solid #f1f5f9' }}>
          <button
            type="button"
            onClick={onToggleCollapse}
            style={{
              background: '#f8fafc',
              border: '1px solid #e2e8f0',
              borderRadius: '6px',
              padding: '6px',
              color: '#64748b',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
            title={lang === 'de' ? 'Seitenleiste ausklappen' : 'Expand sidebar'}
          >
            <ChevronRight size={16} />
          </button>
        </div>
      )}

      {/* ── Bottom User Profile Card ── */}
      <div
        style={{
          borderTop: '1px solid #e2e8f0',
          padding: collapsed ? '1rem 0.5rem' : '1.15rem 1.25rem',
          backgroundColor: '#f8fafc',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.75rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', overflow: 'hidden' }}>
          <div
            style={{
              width: '38px',
              height: '38px',
              borderRadius: '10px',
              background: user.role === 'CLIENT'
                ? 'linear-gradient(135deg, #0b1a30 0%, #1e3a68 100%)'
                : 'linear-gradient(135deg, #1d4ed8 0%, #2563eb 100%)',
              color: user.role === 'CLIENT' ? '#dfb772' : '#ffffff',
              fontWeight: 800,
              fontSize: '0.95rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
              border: '2px solid #ffffff',
              boxShadow: '0 2px 8px rgba(11,26,48,0.18)',
              position: 'relative',
            }}
          >
            {user.name ? user.name.charAt(0).toUpperCase() : 'U'}
            <span
              style={{
                position: 'absolute',
                bottom: -2,
                right: -2,
                width: '10px',
                height: '10px',
                borderRadius: '50%',
                backgroundColor: '#10b981',
                border: '2px solid #ffffff',
              }}
              title="Aktiv / Online"
            />
          </div>

          {!collapsed && (
            <div style={{ flex: 1, minWidth: 0, overflow: 'hidden' }}>
              <div
                style={{
                  fontWeight: 800,
                  fontSize: '0.9rem',
                  color: '#0b1a30',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  letterSpacing: '-0.01em',
                }}
                title={user.name}
              >
                {user.name || 'Test von Webapp'}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '3px', flexWrap: 'wrap' }}>
                <span
                  style={{
                    fontSize: '0.625rem',
                    fontWeight: 700,
                    backgroundColor: user.role === 'CLIENT' ? '#fef3c7' : roleBadgeInfo.bg,
                    color: user.role === 'CLIENT' ? '#92400e' : roleBadgeInfo.text,
                    border: `1px solid ${user.role === 'CLIENT' ? '#fde68a' : roleBadgeInfo.border}`,
                    padding: '1.5px 6px',
                    borderRadius: '4px',
                    whiteSpace: 'nowrap',
                    textTransform: 'uppercase',
                    letterSpacing: '0.02em',
                  }}
                >
                  {roleBadgeInfo.label}
                </span>
                {(user.clientNumber || user.role === 'CLIENT') && (
                  <span style={{ fontSize: '0.6875rem', color: '#64748b', fontWeight: 600 }}>
                    {user.clientNumber || 'KD-10042'}
                  </span>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Logout Button */}
        <button
          type="button"
          onClick={logout}
          style={{
            width: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: collapsed ? 'center' : 'flex-start',
            gap: '8px',
            padding: '8px 12px',
            backgroundColor: '#ffffff',
            border: '1px solid #e2e8f0',
            borderRadius: '8px',
            color: '#ef4444',
            fontSize: '0.8125rem',
            fontWeight: 600,
            cursor: 'pointer',
            transition: 'all 0.15s',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.backgroundColor = '#fef2f2';
            e.currentTarget.style.borderColor = '#fecaca';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.backgroundColor = '#ffffff';
            e.currentTarget.style.borderColor = '#e2e8f0';
          }}
        >
          <LogOut size={16} />
          {!collapsed && <span>{lang === 'de' ? 'Abmelden' : 'Sign Out'}</span>}
        </button>
      </div>
    </aside>
  );
};

/** Hover / focus look of the admin sidebar items (soft tint, slide, icon pop) */
const FX_NAV_CSS = `
.fx-nav-item { transition: background-color .18s ease, color .18s ease, transform .18s ease, box-shadow .18s ease; }
.fx-nav-item .fx-nav-icon { display: inline-flex; align-items: center; justify-content: center; width: 30px; height: 30px; margin: -5px 0; border-radius: 9px; transition: background-color .18s ease, color .18s ease, transform .18s ease; }
.fx-nav-item .fx-nav-label { transition: transform .18s ease; }
.fx-nav-item:not(.is-active):hover { background: linear-gradient(90deg, #eef4ff 0%, #f8fafc 100%) !important; color: #0f172a !important; border-left-color: #93c5fd !important; box-shadow: 0 1px 2px rgba(15,23,42,.05); }
.fx-nav-item:not(.is-active):hover .fx-nav-icon { background: #dbeafe; color: #1d4ed8 !important; transform: scale(1.08); }
.fx-nav-item:not(.is-active):hover .fx-nav-label { transform: translateX(3px); }
.fx-nav-item.is-active .fx-nav-icon { background: #dbeafe; }
.fx-nav-item.is-active:hover { box-shadow: 0 4px 12px -6px rgba(37,99,235,.45); }
.fx-nav-item:active { transform: scale(.98); }
.fx-nav-item:focus-visible { outline: 2px solid #93c5fd; outline-offset: 2px; }
`;

interface NavItemProps {
  icon: React.ReactNode;
  label: string;
  active: boolean;
  badge?: number | string;
  badgeColor?: string;
  collapsed: boolean;
  onClick: () => void;
}

const NavItem: React.FC<NavItemProps> = ({
  icon,
  label,
  active,
  badge,
  badgeColor = '#ef4444',
  collapsed,
  onClick,
}) => {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`fx-nav-item${active ? ' is-active' : ''}`}
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: collapsed ? 'center' : 'space-between',
        width: '100%',
        padding: collapsed ? '10px 0' : '9px 12px',
        borderRadius: '10px',
        border: 'none',
        backgroundColor: active ? '#eff6ff' : 'transparent',
        color: active ? '#1d4ed8' : '#475569',
        fontWeight: active ? 700 : 500,
        fontSize: '0.875rem',
        cursor: 'pointer',
        position: 'relative',
        borderLeft: active ? '3px solid #2563eb' : '3px solid transparent',
      }}
      title={collapsed ? label : undefined}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
        <span className="fx-nav-icon" style={{ color: active ? '#2563eb' : '#64748b' }}>
          {icon}
        </span>
        {!collapsed && <span className="fx-nav-label">{label}</span>}
      </div>

      {!collapsed && badge !== undefined && (typeof badge === 'string' ? badge.length > 0 : badge > 0) && (
        <span
          style={{
            backgroundColor: badgeColor,
            color: '#ffffff',
            fontSize: '0.6875rem',
            fontWeight: 700,
            padding: '2px 7px',
            borderRadius: '9999px',
            minWidth: '18px',
            textAlign: 'center',
            letterSpacing: '0.02em',
          }}
        >
          {badge}
        </span>
      )}
    </button>
  );
};
