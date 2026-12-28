/**
 * FinTax subscriptions (bought on the public website).
 *
 * Plans:         backend/config/subscription_plans.json (prices / limits editable without code change)
 * Subscriptions: <storage>/subscriptions.json
 *
 * Payment is a TEST checkout for now (no money is charged). The record keeps `payment.test = true`
 * so a real provider (e.g. Stripe) can replace it later without changing the super admin list.
 */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { getStorageDir } from './envConfig.js';

export type Billing = 'monthly' | 'yearly';

export type Plan = {
  id: string;
  name: string;
  highlight?: boolean;
  tagline_en?: string;
  tagline_de?: string;
  price_monthly: number;
  price_yearly: number;
  max_clients: number;
  max_staff: number;
  features_en: string[];
  features_de: string[];
};

export type Subscription = {
  id: string;
  admin_id: string;
  name: string;
  company: string;
  email: string;
  phone?: string;
  plan_id: string;
  plan_name: string;
  billing: Billing;
  price: number;
  currency: string;
  started_at: string;
  expires_at: string;
  status: 'active' | 'cancelled';
  payment: { method: string; reference: string; paid_at: string; test: boolean };
  history: Array<{ at: string; by: string; action: string; note?: string }>;
};

const PLANS_FILES = [
  path.resolve(process.cwd(), 'config/subscription_plans.json'),
  path.resolve(process.cwd(), 'backend/config/subscription_plans.json'),
];
const SUBS_FILE = path.join(getStorageDir(), 'subscriptions.json');

export function loadPlans(): { currency: string; plans: Plan[] } {
  for (const f of PLANS_FILES) {
    try {
      if (!fs.existsSync(f)) continue;
      const j = JSON.parse(fs.readFileSync(f, 'utf-8'));
      if (Array.isArray(j?.plans)) return { currency: String(j.currency || 'EUR'), plans: j.plans };
    } catch (err: any) {
      console.warn('[Subscriptions] plans file error:', err?.message || err);
    }
  }
  return { currency: 'EUR', plans: [] };
}

function loadSubs(): Subscription[] {
  try {
    if (!fs.existsSync(SUBS_FILE)) return [];
    const j = JSON.parse(fs.readFileSync(SUBS_FILE, 'utf-8'));
    return Array.isArray(j) ? j : [];
  } catch {
    return [];
  }
}

function saveSubs(list: Subscription[]): void {
  const tmp = `${SUBS_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(list, null, 2), 'utf-8');
  fs.renameSync(tmp, SUBS_FILE);
}

/** add whole months, keeping the day (31 Jan + 1 month -> 28/29 Feb) */
export function addMonths(fromIso: string, months: number): string {
  const d = new Date(fromIso);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d.toISOString();
}

export function subscriptionState(s: Subscription): { state: 'active' | 'expiring' | 'expired' | 'cancelled'; days_left: number } {
  const days = Math.ceil((new Date(s.expires_at).getTime() - Date.now()) / 86_400_000);
  if (s.status === 'cancelled') return { state: 'cancelled', days_left: days };
  if (days < 0) return { state: 'expired', days_left: days };
  if (days <= 14) return { state: 'expiring', days_left: days };
  return { state: 'active', days_left: days };
}

export const subscriptionService = {
  plans: loadPlans,

  findPlan(id: string): Plan | null {
    return loadPlans().plans.find((p) => p.id === id) || null;
  },

  create(input: {
    admin_id: string;
    name: string;
    company: string;
    email: string;
    phone?: string;
    plan: Plan;
    billing: Billing;
    payment_method: string;
  }): Subscription {
    const now = new Date().toISOString();
    const { currency } = loadPlans();
    const sub: Subscription = {
      id: `sub_${crypto.randomUUID()}`,
      admin_id: input.admin_id,
      name: input.name,
      company: input.company,
      email: input.email,
      phone: input.phone || '',
      plan_id: input.plan.id,
      plan_name: input.plan.name,
      billing: input.billing,
      price: input.billing === 'yearly' ? input.plan.price_yearly : input.plan.price_monthly,
      currency,
      started_at: now,
      expires_at: addMonths(now, input.billing === 'yearly' ? 12 : 1),
      status: 'active',
      payment: { method: input.payment_method, reference: `TEST-${Date.now().toString(36).toUpperCase()}`, paid_at: now, test: true },
      history: [{ at: now, by: 'website', action: 'bought', note: `${input.plan.name} (${input.billing})` }],
    };
    const list = loadSubs();
    list.push(sub);
    saveSubs(list);
    return sub;
  },

  list(): Array<Subscription & { state: string; days_left: number }> {
    return loadSubs()
      .map((s) => ({ ...s, ...subscriptionState(s) }))
      .sort((a, b) => b.started_at.localeCompare(a.started_at));
  },

  forAdmin(adminId: string): (Subscription & { state: string; days_left: number }) | null {
    const s = loadSubs()
      .filter((x) => x.admin_id === adminId)
      .sort((a, b) => b.started_at.localeCompare(a.started_at))[0];
    return s ? { ...s, ...subscriptionState(s) } : null;
  },

  /** super admin actions: extend by N months, change plan, cancel, reactivate */
  update(id: string, by: string, body: any): { ok: boolean; error?: string; subscription?: Subscription } {
    const list = loadSubs();
    const s = list.find((x) => x.id === id);
    if (!s) return { ok: false, error: 'Subscription not found.' };
    const now = new Date().toISOString();
    const action = String(body?.action || '');
    if (action === 'extend') {
      const months = Math.round(Number(body?.months));
      if (!Number.isFinite(months) || months < 1 || months > 60) return { ok: false, error: 'months must be 1–60.' };
      // extend from today when already expired, otherwise from the current end
      const base = new Date(s.expires_at).getTime() > Date.now() ? s.expires_at : now;
      s.expires_at = addMonths(base, months);
      s.status = 'active';
      s.history.push({ at: now, by, action: 'extended', note: `+${months} month(s)` });
    } else if (action === 'change_plan') {
      const plan = subscriptionService.findPlan(String(body?.plan_id || ''));
      if (!plan) return { ok: false, error: 'Unknown plan.' };
      const billing: Billing = body?.billing === 'yearly' ? 'yearly' : body?.billing === 'monthly' ? 'monthly' : s.billing;
      s.plan_id = plan.id;
      s.plan_name = plan.name;
      s.billing = billing;
      s.price = billing === 'yearly' ? plan.price_yearly : plan.price_monthly;
      s.history.push({ at: now, by, action: 'plan_changed', note: `${plan.name} (${billing})` });
    } else if (action === 'cancel') {
      s.status = 'cancelled';
      s.history.push({ at: now, by, action: 'cancelled' });
    } else if (action === 'reactivate') {
      s.status = 'active';
      s.history.push({ at: now, by, action: 'reactivated' });
    } else {
      return { ok: false, error: 'Unknown action.' };
    }
    saveSubs(list);
    return { ok: true, subscription: s };
  },
};
