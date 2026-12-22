// src/lib/access.ts — পার্টনার/অফিসার/ম্যানেজার লগইন ও অনুমতি (SQL ১৭)।
// একটাই সংজ্ঞা: কোন রোলে কোন অনুমতি, ডিফল্ট কী, বন্ধ থাকলে কী হয়।
// staff_members.role-এ PARTNER/OFFICER/MANAGER; ব্যক্তিগত অনুমতি
// staff_members.permissions (jsonb) — key না থাকলে রোলের ডিফল্ট।
import { supabase } from './supabase';

export type AccessRole = 'OWNER' | 'MANAGER' | 'PARTNER' | 'OFFICER' | string;

export interface PermissionDef { key: string; label: string; }

export const PERMISSION_DEFS: Record<string, PermissionDef[]> = {
  PARTNER: [
    { key: 'partner_own', label: 'নিজের মূলধন, বিনিয়োগ, উত্তোলন, লাভের ভাগ ও ব্যালান্স দেখা' },
    { key: 'partner_summary', label: 'নিজের মোডের (ডিপো/দোকান) সামষ্টিক হিসাব দেখা' },
    { key: 'partner_daily', label: 'প্রতিদিনের আপডেট তালিকা দেখা' },
    { key: 'partner_invest_request', label: 'নিজের বিনিয়োগের আবেদন করা' },
  ],
  OFFICER: [
    { key: 'officer_orders', label: 'নিজের অর্ডার দেখা' },
    { key: 'officer_create_order', label: 'নতুন অর্ডার কাটা (পেন্ডিং থাকবে)' },
    { key: 'officer_collections', label: 'নিজের আদায় দেখা' },
    { key: 'officer_commission', label: 'নিজের কমিশন দেখা' },
    { key: 'officer_target', label: 'মাসিক টার্গেট ও পূরণ দেখা' },
  ],
  MANAGER: [
    { key: 'manager_approve_orders', label: 'অফিসারের পেন্ডিং অর্ডার অনুমোদন/বাতিল' },
    { key: 'manager_view_pending', label: 'পেন্ডিং অর্ডার ও আবেদন দেখা' },
    { key: 'manager_view_audit', label: 'লগইন ও অনুমোদনের ইতিহাস দেখা' },
  ],
};

export function permissionDefsFor(role: AccessRole | null | undefined): PermissionDef[] {
  return PERMISSION_DEFS[String(role || '').trim().toUpperCase()] || [];
}

export function defaultPermissions(role: AccessRole | null | undefined): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  permissionDefsFor(role).forEach(d => { out[d.key] = true; });
  return out;
}

/** ব্যক্তিগত অনুমতি: permissions-এ স্পষ্ট false থাকলেই বন্ধ; না থাকলে ডিফল্ট চালু। */
export function hasPermission(
  permissions: Record<string, any> | null | undefined,
  role: AccessRole | null | undefined,
  key: string,
): boolean {
  const r = String(role || '').trim().toUpperCase();
  if (r === 'OWNER') return true;
  if (permissions && typeof permissions === 'object' && key in permissions) {
    return permissions[key] === true;
  }
  return defaultPermissions(r)[key] === true;
}

export function isStaffActive(status: any): boolean {
  return ['active', 'approved', ''].includes(String(status || '').trim().toLowerCase());
}

export const SQL17_HINT =
  'ডাটাবেসে লগইন-অনুমতির টেবিল এখনো তৈরি হয়নি — Supabase SQL Editor-এ SQL ১৭ চালিয়ে আবার চেষ্টা করুন।';

export function isMissingAccessTable(error: any): boolean {
  const msg = String(error?.message || error || '');
  return /officer_orders|partner_investment_requests|access_audit_log|officer_monthly_targets|app_partner_portal|app_officer_portal|app_decide|app_submit|partner_id|officer_id|permissions/i.test(msg)
    && (/does not exist|schema cache|column|function|PGRST|42703|42P01/i.test(msg) || error?.code === 'PGRST202' || error?.code === 'PGRST204');
}

// ---- ডেমো পরিচয় -----------------------------------------------------------
// ডেমো মোডে মালিক হিসেবে ঢুকে পরিচয় বদলে ডেমো পার্টনার/অফিসার/
// ম্যানেজার হিসেবে পুরো ব্যবস্থা পরীক্ষা করা যায়। আসল হিসাবে এর
// কোনো প্রভাব নেই (শুধু ডেমো store + localStorage)।
export type DemoIdentity = 'owner' | 'partner-depot' | 'partner-shop' | 'partner-both' | 'officer' | 'manager';
export const DEMO_IDENTITY_KEY = 'hisabpati-demo-identity';
export const DEMO_IDENTITY_EVENT = 'hisabpati:demo-identity';

export function getDemoIdentity(): DemoIdentity {
  try {
    const v = localStorage.getItem(DEMO_IDENTITY_KEY);
    if (v === 'partner-depot' || v === 'partner-shop' || v === 'partner-both' || v === 'officer' || v === 'manager') return v;
  } catch { /* ignore */ }
  return 'owner';
}

export function setDemoIdentity(identity: DemoIdentity): void {
  try { localStorage.setItem(DEMO_IDENTITY_KEY, identity); } catch { /* ignore */ }
  // পরিচয় অনুযায়ী মোড: ডিপো পার্টনার/অফিসার/ম্যানেজার ডিপোতে,
  // দোকান পার্টনার দোকানে — অন্য মোডের কিছু দেখা যাবে না।
  try {
    if (identity === 'partner-shop') localStorage.setItem('appMode', 'shop');
    else if (identity !== 'owner' && identity !== 'partner-both') localStorage.setItem('appMode', 'depot');
    // partner-both: একই অ্যাকাউন্ট দুই মোডের পার্টনার — বেছে নেওয়া
    // মোডেই থাকবে, মোড বদলে অন্য মোডের হিসাবও দেখা যাবে।
    localStorage.setItem('currentScreen', identity === 'partner-depot' || identity === 'partner-shop' || identity === 'partner-both'
      ? 'partner_portal' : identity === 'officer' ? 'officer_portal' : 'dashboard');
  } catch { /* ignore */ }
  window.dispatchEvent(new Event(DEMO_IDENTITY_EVENT));
}

// ---- ইতিহাস (রিয়েল) --------------------------------------------------------
// কে কখন ঢুকলো / কোন অর্ডার-আবেদন কে অনুমোদন দিলো — access_audit_log।
// টেবিল না থাকলে (SQL ১৭ চলেনি) নীরবে বাদ; মূল কাজ আটকায় না।
export async function auditReal(input: {
  businessId?: string | null;
  action: string;
  entityType?: string;
  entityId?: string | null;
  details?: Record<string, any>;
}): Promise<void> {
  try {
    if (!input.businessId) return;
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    await supabase.from('access_audit_log').insert([{
      business_id: input.businessId,
      actor_user_id: user.id,
      actor_name: user.user_metadata?.name || user.email || '',
      actor_role: input.details?.actor_role || null,
      action: input.action,
      entity_type: input.entityType || null,
      entity_id: input.entityId || null,
      details: input.details || {},
    }]);
  } catch { /* ইতিহাস লিখতে না পারলে মূল কাজ থামবে না */ }
}
