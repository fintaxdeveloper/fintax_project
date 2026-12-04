import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Clock,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSnackbar } from '../context/SnackbarContext';
import type { Language } from '../translations';

const API_BASE =
  typeof window !== 'undefined' &&
  window.location.hostname !== 'localhost' &&
  window.location.hostname !== '127.0.0.1'
    ? '/api'
    : 'http://localhost:5000/api';

export type TodoCellStatus = 'open' | 'in_progress' | 'done';
export type TodoRhythm = 'monthly' | 'quarterly' | 'yearly';
export type TodoLegalFormType = 'corporation' | 'sole_proprietorship';

interface ClientTodoConfig {
  payroll_active: boolean;
  payroll_tax_rhythm: TodoRhythm;
  bookkeeping_rhythm: TodoRhythm;
  legal_form_type: TodoLegalFormType;
  start_month: string;
  permanent_vat_extension?: boolean;
}

interface TodoTaskColumnDef {
  key: string;
  label_en: string;
  label_de: string;
}

interface TodoGeneratedCell {
  cell_key: string;
  task_key: string;
  label_en: string;
  label_de: string;
  status: TodoCellStatus;
  deadline_iso: string;
  deadline_display: string;
  diff_days: number;
  is_overdue: boolean;
  is_within_14_days: boolean;
}

interface TodoGeneratedPeriodRow {
  period_key: string;
  period_label_en: string;
  period_label_de: string;
  has_overdue: boolean;
  cells: TodoGeneratedCell[];
}

interface TodoGeneratedSection {
  section_key: 'payroll_monthly' | 'payroll_tax' | 'bookkeeping' | 'annual_returns';
  title_en: string;
  title_de: string;
  open_count: number;
  overdue_count: number;
  columns: TodoTaskColumnDef[];
  rows: TodoGeneratedPeriodRow[];
}

interface ClientTodoPageResponse {
  ok: boolean;
  client_id: string;
  client_number: string;
  client_name: string;
  config: ClientTodoConfig;
  sections: TodoGeneratedSection[];
  summary: {
    open_count: number;
    overdue_count: number;
    within_14_days_count: number;
  };
}

interface DeadlineItemFlat {
  client_id: string;
  client_number: string;
  client_name: string;
  section_key: string;
  period_key: string;
  period_label_en: string;
  period_label_de: string;
  task_key: string;
  task_label_en: string;
  task_label_de: string;
  cell_key: string;
  status: TodoCellStatus;
  deadline_iso: string;
  deadline_display: string;
  diff_days: number;
  is_overdue: boolean;
  is_within_14_days: boolean;
}

interface ClientTodoOverviewRow {
  client_id: string;
  client_number: string;
  client_name: string;
  overdue_count: number;
  within_14_days_count: number;
  open_count: number;
  next_deadline: DeadlineItemFlat | null;
}

export const AdminTodosPanel: React.FC<{
  lang: Language;
  initialClientId?: string | null;
  onClearInitialClient?: () => void;
  onOverdueCountChange?: (count: number) => void;
  onOpenClientOverview?: (clientId: string) => void;
}> = ({
  lang,
  initialClientId,
  onClearInitialClient,
  onOverdueCountChange,
  onOpenClientOverview,
}) => {
  const isDe = lang === 'de';
  const { token } = useAuth();
  const { success, error } = useSnackbar();

  const [viewMode, setViewMode] = useState<'by_client' | 'by_deadline'>('by_client');
  const [filterMode, setFilterMode] = useState<'all_open' | 'overdue' | 'next_14_days'>('all_open');
  const [loading, setLoading] = useState(true);

  const [counts, setCounts] = useState({ overdue: 0, within_14_days: 0, all_open: 0 });
  const [byClient, setByClient] = useState<ClientTodoOverviewRow[]>([]);
  const [byDeadline, setByDeadline] = useState<DeadlineItemFlat[]>([]);

  // Screen: todo ("To-dos per client")
  const [selectedClientPage, setSelectedClientPage] = useState<ClientTodoPageResponse | null>(null);
  const [clientLoading, setClientLoading] = useState(false);
  const [savingKey, setSavingKey] = useState<string | null>(null);

  const loadAllTodos = async () => {
    setLoading(true);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(`${API_BASE}/admin/todos?filter=${filterMode}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        signal: controller.signal,
      });
      clearTimeout(timer);
      const data = await res.json();
      if (res.ok && data.ok) {
        setCounts(data.counts || { overdue: 0, within_14_days: 0, all_open: 0 });
        setByClient(data.by_client || []);
        setByDeadline(data.by_deadline || []);
        if (onOverdueCountChange) onOverdueCountChange(data.counts?.overdue || 0);
      }
    } catch (e: any) {
      clearTimeout(timer);
      if (e?.name !== 'AbortError') {
        error(e?.message || 'Failed to load to-dos');
      }
    } finally {
      setLoading(false);
    }
  };

  const openClientTodos = async (clientId: string) => {
    setClientLoading(true);
    try {
      const res = await fetch(`${API_BASE}/admin/todos/${encodeURIComponent(clientId)}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        setSelectedClientPage(data);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        error(data.error || 'Failed to load client to-dos');
      }
    } catch (e: any) {
      error(e?.message || 'Failed to load client to-dos');
    } finally {
      setClientLoading(false);
    }
  };

  useEffect(() => {
    loadAllTodos();
  }, [filterMode]);

  useEffect(() => {
    if (initialClientId) {
      openClientTodos(initialClientId);
      if (onClearInitialClient) onClearInitialClient();
    }
  }, [initialClientId]);

  const updateConfig = async (patch: Partial<ClientTodoConfig>) => {
    if (!selectedClientPage) return;
    setSavingKey('config');
    try {
      const res = await fetch(
        `${API_BASE}/admin/todos/${encodeURIComponent(selectedClientPage.client_id)}/config`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify(patch),
        }
      );
      const data = await res.json();
      if (res.ok && data.ok) {
        setSelectedClientPage(data);
        success(isDe ? 'Konfiguration gespeichert' : 'Configuration updated');
        loadAllTodos();
      } else {
        error(data.error || 'Config update failed');
      }
    } catch (e: any) {
      error(e?.message || 'Config update failed');
    } finally {
      setSavingKey(null);
    }
  };

  const updateCellStatus = async (cellKey: string, status: TodoCellStatus) => {
    if (!selectedClientPage) return;
    setSavingKey(cellKey);
    try {
      const res = await fetch(
        `${API_BASE}/admin/todos/${encodeURIComponent(selectedClientPage.client_id)}/cell`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ cell_key: cellKey, status }),
        }
      );
      const data = await res.json();
      if (res.ok && data.ok) {
        setSelectedClientPage(data);
        loadAllTodos();
      } else {
        error(data.error || 'Status update failed');
      }
    } catch (e: any) {
      error(e?.message || 'Status update failed');
    } finally {
      setSavingKey(null);
    }
  };

  const renderDeadlineBadge = (item: {
    deadline_display: string;
    diff_days: number;
    is_overdue: boolean;
    is_within_14_days: boolean;
  }) => {
    if (item.is_overdue) {
      return (
        <span
          style={{
            padding: '2px 7px',
            borderRadius: 6,
            background: '#fee2e2',
            color: '#b91c1c',
            fontSize: '0.72rem',
            fontWeight: 800,
          }}
        >
          {isDe ? `überfällig ${Math.abs(item.diff_days)}` : `overdue ${Math.abs(item.diff_days)}`}
        </span>
      );
    }
    return (
      <span
        style={{
          padding: '2px 7px',
          borderRadius: 6,
          background: item.is_within_14_days ? '#fef3c7' : '#f1f5f9',
          color: item.is_within_14_days ? '#b45309' : '#475569',
          fontSize: '0.72rem',
          fontWeight: 800,
        }}
      >
        {item.diff_days} {isDe ? 'Tage' : 'Days'}
      </span>
    );
  };

  // =========================================================================
  // SCREEN: todo ("To-dos – [Client Name]")
  // =========================================================================
  if (selectedClientPage) {
    const p = selectedClientPage;
    const cfg = p.config;

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        {/* Back Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => setSelectedClientPage(null)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.4rem',
                padding: '0.5rem 0.9rem',
                borderRadius: '0.6rem',
                border: '1px solid #cbd5e1',
                background: '#ffffff',
                color: '#0f172a',
                fontWeight: 700,
                fontSize: '0.82rem',
                cursor: 'pointer',
              }}
            >
              <ArrowLeft size={15} />
              <span>{isDe ? 'Alle Fristen' : 'To-dos & deadlines'}</span>
            </button>

            {onOpenClientOverview && (
              <button
                type="button"
                onClick={() => onOpenClientOverview(p.client_id)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  padding: '0.5rem 0.9rem',
                  borderRadius: '0.6rem',
                  border: '1px solid #cbd5e1',
                  background: '#f8fafc',
                  color: '#334155',
                  fontWeight: 700,
                  fontSize: '0.82rem',
                  cursor: 'pointer',
                }}
              >
                <span>← {p.client_name}</span>
              </button>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            {p.summary.overdue_count > 0 && (
              <span style={{ padding: '4px 10px', borderRadius: 8, background: '#fee2e2', color: '#b91c1c', fontWeight: 800, fontSize: '0.78rem' }}>
                {p.summary.overdue_count} {isDe ? 'überfällig' : 'overdue'}
              </span>
            )}
            <span style={{ padding: '4px 10px', borderRadius: 8, background: '#fef3c7', color: '#b45309', fontWeight: 800, fontSize: '0.78rem' }}>
              {p.summary.open_count} {isDe ? 'offen' : 'open'}
            </span>
          </div>
        </div>

        {/* Configuration Bar (top) */}
        <div
          style={{
            background: '#ffffff',
            borderRadius: '1rem',
            border: '1px solid #e2e8f0',
            padding: '1.15rem 1.25rem',
            boxShadow: '0 2px 8px rgba(15, 23, 42, 0.03)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.9rem', flexWrap: 'wrap', gap: '0.5rem' }}>
            <h2 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 900, color: '#0f172a' }}>
              To-dos – {p.client_name} <span style={{ color: '#64748b', fontSize: '0.85rem', fontWeight: 700 }}>(KdNr {p.client_number})</span>
            </h2>
            {savingKey === 'config' && (
              <span style={{ fontSize: '0.76rem', color: '#0f766e', fontWeight: 700 }}>
                {isDe ? 'Speichert...' : 'Saving...'}
              </span>
            )}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '0.85rem', alignItems: 'end' }}>
            {/* 1. Payroll Active Switch */}
            <div>
              <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#64748b', marginBottom: 6 }}>
                {isDe ? 'Lohnbuchhaltung' : 'Payroll'}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', height: 36 }}>
                <button
                  type="button"
                  onClick={() => updateConfig({ payroll_active: !cfg.payroll_active })}
                  style={{
                    width: 44,
                    height: 24,
                    borderRadius: 999,
                    border: 'none',
                    padding: 2,
                    background: cfg.payroll_active ? '#10b981' : '#cbd5e1',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: cfg.payroll_active ? 'flex-end' : 'flex-start',
                  }}
                >
                  <span style={{ width: 20, height: 20, borderRadius: '50%', background: '#ffffff', boxShadow: '0 1px 2px rgba(0,0,0,0.2)' }} />
                </button>
                <span style={{ fontSize: '0.82rem', fontWeight: 800, color: cfg.payroll_active ? '#059669' : '#64748b' }}>
                  {cfg.payroll_active ? (isDe ? 'Aktiv' : 'Active') : isDe ? 'Inaktiv' : 'Inactive'}
                </span>
              </div>
            </div>

            {/* 2. Payroll tax to tax office */}
            <div>
              <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: '#64748b', marginBottom: 5 }}>
                {isDe ? 'Lohnsteuer-Anmeldung' : 'Payroll tax to tax office'}
              </label>
              <select
                value={cfg.payroll_tax_rhythm}
                onChange={(e) => updateConfig({ payroll_tax_rhythm: e.target.value as TodoRhythm })}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#f8fafc', fontSize: '0.82rem', fontWeight: 700, color: '#0f172a' }}
              >
                <option value="monthly">{isDe ? 'monatlich' : 'monthly'}</option>
                <option value="quarterly">{isDe ? 'vierteljährlich' : 'quarterly'}</option>
                <option value="yearly">{isDe ? 'jährlich' : 'yearly'}</option>
              </select>
            </div>

            {/* 3. Bookkeeping rhythm */}
            <div>
              <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: '#64748b', marginBottom: 5 }}>
                {isDe ? 'FiBu-Rhythmus' : 'Bookkeeping rhythm'}
              </label>
              <select
                value={cfg.bookkeeping_rhythm}
                onChange={(e) => updateConfig({ bookkeeping_rhythm: e.target.value as TodoRhythm })}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#f8fafc', fontSize: '0.82rem', fontWeight: 700, color: '#0f172a' }}
              >
                <option value="monthly">{isDe ? 'monatlich' : 'monthly'}</option>
                <option value="quarterly">{isDe ? 'vierteljährlich' : 'quarterly'}</option>
                <option value="yearly">{isDe ? 'jährlich' : 'yearly'}</option>
              </select>
            </div>

            {/* 4. Legal form */}
            <div>
              <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: '#64748b', marginBottom: 5 }}>
                {isDe ? 'Rechtsform' : 'Legal form'}
              </label>
              <select
                value={cfg.legal_form_type}
                onChange={(e) => updateConfig({ legal_form_type: e.target.value as TodoLegalFormType })}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#f8fafc', fontSize: '0.82rem', fontWeight: 700, color: '#0f172a' }}
              >
                <option value="corporation">{isDe ? 'Kapitalgesellschaft (GmbH/UG)' : 'Corporation'}</option>
                <option value="sole_proprietorship">{isDe ? 'Einzelunternehmen' : 'Sole proprietorship'}</option>
              </select>
            </div>

            {/* 5. Start from month */}
            <div>
              <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: '#64748b', marginBottom: 5 }}>
                {isDe ? 'Start ab' : 'Start from'}
              </label>
              <input
                type="month"
                value={cfg.start_month}
                onChange={(e) => {
                  if (e.target.value) updateConfig({ start_month: e.target.value });
                }}
                style={{ width: '100%', height: 36, padding: '0 10px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#f8fafc', fontSize: '0.82rem', fontWeight: 700, color: '#0f172a', boxSizing: 'border-box' }}
              />
            </div>
          </div>
        </div>

        {/* Generated Sections (Payroll monthly, Payroll tax, Bookkeeping, Annual returns) */}
        {p.sections.map((section) => (
          <div
            key={section.section_key}
            style={{
              background: '#ffffff',
              borderRadius: '1rem',
              border: '1px solid #e2e8f0',
              overflow: 'hidden',
              boxShadow: '0 2px 8px rgba(15, 23, 42, 0.03)',
            }}
          >
            <div
              style={{
                padding: '0.9rem 1.25rem',
                borderBottom: '1px solid #e2e8f0',
                background: '#f8fafc',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '0.5rem',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <span style={{ width: 9, height: 9, borderRadius: 3, background: '#7c3aed' }} />
                <h3 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 900, color: '#0f172a' }}>
                  {isDe ? section.title_de : section.title_en}
                </h3>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                {section.overdue_count > 0 && (
                  <span style={{ padding: '2px 8px', borderRadius: 6, background: '#fee2e2', color: '#b91c1c', fontSize: '0.73rem', fontWeight: 800 }}>
                    {section.overdue_count} {isDe ? 'überfällig' : 'overdue'}
                  </span>
                )}
                <span
                  style={{
                    padding: '2px 9px',
                    borderRadius: 6,
                    background: section.open_count > 0 ? '#fef3c7' : '#dcfce7',
                    color: section.open_count > 0 ? '#b45309' : '#15803d',
                    fontSize: '0.73rem',
                    fontWeight: 800,
                  }}
                >
                  {section.open_count} {isDe ? 'offen' : 'open'}
                </span>
              </div>
            </div>

            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid #e2e8f0', background: '#ffffff', color: '#64748b', fontSize: '0.74rem' }}>
                    <th style={{ padding: '0.65rem 1rem', textAlign: 'left', minWidth: 135 }}>
                      {isDe ? 'Zeitraum' : 'Period'}
                    </th>
                    {section.columns.map((col) => (
                      <th key={col.key} style={{ padding: '0.65rem 0.65rem', textAlign: 'left', minWidth: 120 }}>
                        {isDe ? col.label_de : col.label_en}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {section.rows.map((row) => (
                    <tr
                      key={row.period_key}
                      style={{
                        borderBottom: '1px solid #f1f5f9',
                        background: row.has_overdue ? '#fef2f2' : '#ffffff',
                      }}
                    >
                      <td
                        style={{
                          padding: '0.7rem 1rem',
                          fontWeight: 800,
                          color: row.has_overdue ? '#b91c1c' : '#0f172a',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                          <span>{isDe ? row.period_label_de : row.period_label_en}</span>
                          {row.has_overdue && <AlertTriangle size={13} color="#dc2626" />}
                        </div>
                      </td>

                      {row.cells.map((cell) => {
                        const isBusy = savingKey === cell.cell_key;
                        const cellBg =
                          cell.status === 'done'
                            ? '#ecfdf5'
                            : cell.status === 'in_progress'
                              ? '#fffbeb'
                              : '#fef2f2';
                        const cellColor =
                          cell.status === 'done'
                            ? '#047857'
                            : cell.status === 'in_progress'
                              ? '#b45309'
                              : '#b91c1c';
                        const cellBorder =
                          cell.status === 'done'
                            ? '#a7f3d0'
                            : cell.status === 'in_progress'
                              ? '#fde68a'
                              : '#fecaca';

                        return (
                          <td key={cell.cell_key} style={{ padding: '0.55rem 0.65rem' }}>
                            <select
                              disabled={isBusy}
                              value={cell.status}
                              onChange={(e) => updateCellStatus(cell.cell_key, e.target.value as TodoCellStatus)}
                              style={{
                                width: '100%',
                                minWidth: 105,
                                padding: '0.42rem 0.55rem',
                                borderRadius: 7,
                                border: `1px solid ${cellBorder}`,
                                background: cellBg,
                                color: cellColor,
                                fontSize: '0.76rem',
                                fontWeight: 800,
                                cursor: 'pointer',
                              }}
                            >
                              <option value="open">{isDe ? 'Offen' : 'Open'}</option>
                              <option value="in_progress">{isDe ? 'In Arbeit' : 'In progress'}</option>
                              <option value="done">{isDe ? 'Erledigt' : 'Done'}</option>
                            </select>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </div>
    );
  }

  // =========================================================================
  // SCREEN: todos ("To-dos & deadlines" — all active clients)
  // =========================================================================
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      {/* Top Controls: View toggle + Filter pills + Refresh */}
      <div
        style={{
          background: '#ffffff',
          borderRadius: '1rem',
          border: '1px solid #e2e8f0',
          padding: '1rem 1.25rem',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.75rem',
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.6rem' }}>
            {/* View Mode Switcher: By client | By deadline */}
            <div style={{ display: 'inline-flex', background: '#f1f5f9', padding: 3, borderRadius: 9, border: '1px solid #e2e8f0' }}>
              <button
                type="button"
                onClick={() => setViewMode('by_client')}
                style={{
                  padding: '0.42rem 0.85rem',
                  borderRadius: 7,
                  border: 'none',
                  background: viewMode === 'by_client' ? '#ffffff' : 'transparent',
                  color: viewMode === 'by_client' ? '#0f172a' : '#64748b',
                  fontWeight: 800,
                  fontSize: '0.8rem',
                  cursor: 'pointer',
                  boxShadow: viewMode === 'by_client' ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
                }}
              >
                {isDe ? 'Nach Mandant' : 'By client'}
              </button>
              <button
                type="button"
                onClick={() => setViewMode('by_deadline')}
                style={{
                  padding: '0.42rem 0.85rem',
                  borderRadius: 7,
                  border: 'none',
                  background: viewMode === 'by_deadline' ? '#ffffff' : 'transparent',
                  color: viewMode === 'by_deadline' ? '#0f172a' : '#64748b',
                  fontWeight: 800,
                  fontSize: '0.8rem',
                  cursor: 'pointer',
                  boxShadow: viewMode === 'by_deadline' ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
                }}
              >
                {isDe ? 'Nach Frist' : 'By deadline'}
              </button>
            </div>

            {/* Filter Pills: Overdue | Next 14 days | All open */}
            {[
              { key: 'overdue' as const, label: isDe ? 'Überfällig' : 'Overdue', count: counts.overdue, badgeBg: '#fee2e2', badgeColor: '#b91c1c' },
              { key: 'next_14_days' as const, label: isDe ? 'Nächste 14 Tage' : 'Next 14 days', count: counts.within_14_days, badgeBg: '#fef3c7', badgeColor: '#b45309' },
              { key: 'all_open' as const, label: isDe ? 'Alle offenen' : 'All open', count: counts.all_open, badgeBg: '#e2e8f0', badgeColor: '#0f172a' },
            ].map((f) => {
              const active = filterMode === f.key;
              return (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => setFilterMode(f.key)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.45rem',
                    padding: '0.42rem 0.85rem',
                    borderRadius: 999,
                    border: active ? '1.5px solid #0f172a' : '1px solid #cbd5e1',
                    background: active ? '#0f172a' : '#ffffff',
                    color: active ? '#ffffff' : '#334155',
                    fontSize: '0.8rem',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  <span>{f.label}</span>
                  <span
                    style={{
                      padding: '1px 7px',
                      borderRadius: 999,
                      background: active ? 'rgba(255,255,255,0.2)' : f.badgeBg,
                      color: active ? '#ffffff' : f.badgeColor,
                      fontSize: '0.72rem',
                      fontWeight: 900,
                    }}
                  >
                    {f.count}
                  </span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={loadAllTodos}
            disabled={loading}
            style={{
              padding: '0.48rem 0.75rem',
              borderRadius: '0.6rem',
              border: '1px solid #cbd5e1',
              background: '#ffffff',
              color: '#475569',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.4rem',
              fontWeight: 700,
              fontSize: '0.78rem',
            }}
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            <span>{isDe ? 'Aktualisieren' : 'Refresh'}</span>
          </button>
        </div>

        <div style={{ fontSize: '0.76rem', color: '#64748b' }}>
          {isDe
            ? 'Standardfristen: Lohn zum Monatsende, Lohnsteuer- und UStVA-Anmeldung am 10. des Folgemonats (ohne Dauerfristverlängerung), Jahreserklärungen bis 31. Juli des Folgejahres.'
            : 'Default deadlines: payroll by month end, payroll tax return and VAT return on the 10th after period end (no permanent extension), annual returns by 31 July of the following year.'}
        </div>
      </div>

      {/* Main Table */}
      <div style={{ background: '#ffffff', borderRadius: '1rem', border: '1px solid #e2e8f0', overflow: 'hidden', boxShadow: '0 2px 10px rgba(15, 23, 42, 0.03)' }}>
        {loading || clientLoading ? (
          <div style={{ padding: '2.5rem', textAlign: 'center', color: '#64748b', fontWeight: 600 }}>
            {isDe ? 'Lade To-dos & Fristen...' : 'Loading to-dos & deadlines...'}
          </div>
        ) : viewMode === 'by_client' ? (
          byClient.length === 0 ? (
            <div style={{ padding: '2.5rem', textAlign: 'center', color: '#64748b' }}>
              <CheckCircle2 size={32} color="#10b981" style={{ margin: '0 auto 0.5rem' }} />
              <div style={{ fontWeight: 700 }}>{isDe ? 'Keine passenden Fristen gefunden.' : 'No matching deadlines found.'}</div>
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid #e2e8f0', background: '#f8fafc', color: '#64748b', fontSize: '0.73rem' }}>
                    <th style={{ padding: '0.75rem', textAlign: 'left', width: 65 }}>No.</th>
                    <th style={{ padding: '0.75rem', textAlign: 'left' }}>{isDe ? 'Mandant' : 'Client'}</th>
                    <th style={{ padding: '0.75rem', textAlign: 'center' }}>{isDe ? 'überfällig' : 'overdue'}</th>
                    <th style={{ padding: '0.75rem', textAlign: 'center' }}>{isDe ? 'in 14 Tagen' : 'within 14 days'}</th>
                    <th style={{ padding: '0.75rem', textAlign: 'left' }}>{isDe ? 'Nächste Frist' : 'Next deadline'}</th>
                    <th style={{ padding: '0.75rem', textAlign: 'right', width: 100 }} />
                  </tr>
                </thead>
                <tbody>
                  {byClient.map((row) => {
                    const hasOverdue = row.overdue_count > 0;
                    const nd = row.next_deadline;
                    return (
                      <tr
                        key={row.client_id}
                        onClick={() => openClientTodos(row.client_id)}
                        style={{
                          background: hasOverdue ? '#fef2f2' : '#ffffff',
                          borderBottom: '1px solid #e2e8f0',
                          borderLeft: hasOverdue ? '4px solid #dc2626' : '4px solid transparent',
                          cursor: 'pointer',
                        }}
                      >
                        <td style={{ padding: '0.75rem', fontWeight: 800, color: '#475569' }}>
                          {row.client_number}
                        </td>
                        <td style={{ padding: '0.75rem', fontWeight: 900, color: hasOverdue ? '#dc2626' : '#0f172a' }}>
                          {row.client_name}
                        </td>
                        <td style={{ padding: '0.75rem', textAlign: 'center', fontWeight: 900, color: hasOverdue ? '#dc2626' : '#94a3b8' }}>
                          {row.overdue_count > 0 ? row.overdue_count : '–'}
                        </td>
                        <td style={{ padding: '0.75rem', textAlign: 'center', fontWeight: 800, color: row.within_14_days_count > 0 ? '#d97706' : '#94a3b8' }}>
                          {row.within_14_days_count > 0 ? row.within_14_days_count : '–'}
                        </td>
                        <td style={{ padding: '0.75rem' }}>
                          {nd ? (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                <span style={{ fontWeight: 800, color: '#0f172a' }}>{nd.deadline_display}</span>
                                {renderDeadlineBadge(nd)}
                                <span style={{ fontWeight: 700, color: '#334155' }}>
                                  · {isDe ? nd.task_label_de : nd.task_label_en}
                                </span>
                              </div>
                              <div style={{ fontSize: '0.72rem', color: '#64748b' }}>
                                ({isDe ? nd.period_label_de : nd.period_label_en})
                              </div>
                            </div>
                          ) : (
                            '–'
                          )}
                        </td>
                        <td style={{ padding: '0.75rem', textAlign: 'right' }}>
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              padding: '0.35rem 0.7rem',
                              borderRadius: 7,
                              border: '1px solid #cbd5e1',
                              background: '#ffffff',
                              color: '#0f172a',
                              fontSize: '0.75rem',
                              fontWeight: 800,
                            }}
                          >
                            {isDe ? 'Öffnen' : 'Open'} <ArrowRight size={12} />
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : byDeadline.length === 0 ? (
          <div style={{ padding: '2.5rem', textAlign: 'center', color: '#64748b' }}>
            <Clock size={32} color="#94a3b8" style={{ margin: '0 auto 0.5rem' }} />
            <div style={{ fontWeight: 700 }}>{isDe ? 'Keine offenen Aufgaben.' : 'No open tasks found.'}</div>
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid #e2e8f0', background: '#f8fafc', color: '#64748b', fontSize: '0.73rem' }}>
                  <th style={{ padding: '0.75rem', textAlign: 'left' }}>{isDe ? 'Frist' : 'Deadline'}</th>
                  <th style={{ padding: '0.75rem', textAlign: 'left' }}>{isDe ? 'Status' : 'Due'}</th>
                  <th style={{ padding: '0.75rem', textAlign: 'left' }}>{isDe ? 'Mandant' : 'Client'}</th>
                  <th style={{ padding: '0.75rem', textAlign: 'left' }}>{isDe ? 'Aufgabe' : 'Task'}</th>
                  <th style={{ padding: '0.75rem', textAlign: 'left' }}>{isDe ? 'Zeitraum' : 'Period'}</th>
                  <th style={{ padding: '0.75rem', textAlign: 'right' }} />
                </tr>
              </thead>
              <tbody>
                {byDeadline.map((item) => (
                  <tr
                    key={`${item.client_id}_${item.cell_key}`}
                    onClick={() => openClientTodos(item.client_id)}
                    style={{
                      background: item.is_overdue ? '#fef2f2' : '#ffffff',
                      borderBottom: '1px solid #e2e8f0',
                      borderLeft: item.is_overdue ? '4px solid #dc2626' : '4px solid transparent',
                      cursor: 'pointer',
                    }}
                  >
                    <td style={{ padding: '0.72rem 0.75rem', fontWeight: 800, color: '#0f172a', whiteSpace: 'nowrap' }}>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                        <CalendarClock size={14} color={item.is_overdue ? '#dc2626' : '#64748b'} />
                        <span>{item.deadline_display}</span>
                      </div>
                    </td>
                    <td style={{ padding: '0.72rem 0.75rem' }}>{renderDeadlineBadge(item)}</td>
                    <td style={{ padding: '0.72rem 0.75rem', fontWeight: 800, color: item.is_overdue ? '#dc2626' : '#0f172a' }}>
                      {item.client_number} · {item.client_name}
                    </td>
                    <td style={{ padding: '0.72rem 0.75rem', fontWeight: 700, color: '#334155' }}>
                      {isDe ? item.task_label_de : item.task_label_en}
                    </td>
                    <td style={{ padding: '0.72rem 0.75rem', color: '#64748b' }}>
                      {isDe ? item.period_label_de : item.period_label_en}
                    </td>
                    <td style={{ padding: '0.72rem 0.75rem', textAlign: 'right' }}>
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          padding: '0.32rem 0.65rem',
                          borderRadius: 7,
                          border: '1px solid #cbd5e1',
                          background: '#ffffff',
                          color: '#0f172a',
                          fontSize: '0.74rem',
                          fontWeight: 800,
                        }}
                      >
                        {isDe ? 'Öffnen' : 'Open'} <ArrowRight size={12} />
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
