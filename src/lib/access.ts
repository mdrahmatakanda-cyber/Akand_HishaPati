// src/lib/access.ts — পার্টনার/অফিসার/ম্যানেজার লগইন ও অনুমতি (SQL ১৭)।
// একটাই সংজ্ঞা: কোন রোলে কোন অনুমতি, ডিফল্ট কী, বন্ধ থাকলে কী হয়।
// staff_members.role-এ PARTNER/OFFICER/MANAGER; ব্যক্তিগত অনুমতি
// staff_members.permissions (jsonb) — key না থাকলে রোলের ডিফল্ট।
import { supabase } from './supabase';

export type AccessRole = 'OWNER' | 'MANAGER' | 'PARTNER' | 'OFFICER' | string;

export interface PermissionDef { key: string; label: string; }

export const PERMISSION_DEFS: Record<string, PermissionDef[]> = {
  // মালিকের সব অনুমতি সবসময় চালু (hasPermission-এ OWNER সবসময় true) —
  // এই তালিকা শুধু মালিকের ভূমিকা/কাজ দেখানোর জন্য।
  OWNER: [
    { key: 'owner_dashboard', label: 'ড্যাশবোর্ড ও সব হিসাব দেখা' },
    { key: 'owner_products_stock', label: 'পণ্য, স্টক ও দাম পরিচালনা' },
    { key: 'owner_sales_purchases', label: 'কেনা-বেচা ও খাতা পরিচালনা' },
    { key: 'owner_dealers_customers', label: 'ডিলার/কাস্টমার ও বাকি পরিচালনা' },
    { key: 'owner_partners', label: 'পার্টনার ও মূলধন পরিচালনা' },
    { key: 'owner_staff_access', label: 'ইউজার, রোল ও অনুমতি পরিচালনা' },
    { key: 'owner_approvals', label: 'অফিসারের অর্ডার/আদায়/রিটার্ন অনুমোদন' },
    { key: 'owner_targets_bookings', label: 'টার্গেট, বুকিং ও অফিসারদের অবস্থান পরিচালনা' },
    { key: 'owner_settings', label: 'সেটিংস ও সব অপশন পরিচালনা' },
    { key: 'owner_delete', label: 'ডিলিট ও রিসাইকেল বিন পরিচালনা' },
  ],
  PARTNER: [
    { key: 'partner_own', label: 'নিজের মূলধন, বিনিয়োগ, উত্তোলন, লাভের ভাগ ও ব্যালান্স দেখা' },
    { key: 'partner_summary', label: 'নিজের মোডের (ডিপো/দোকান) সামষ্টিক হিসাব দেখা' },
    { key: 'partner_daily', label: 'প্রতিদিনের আপডেট তালিকা দেখা' },
    { key: 'partner_invest_request', label: 'নিজের বিনিয়োগের আবেদন করা' },
    { key: 'partner_document', label: 'নিজের ডকুমেন্ট দেখা/ডাউনলোড' },
    { key: 'partner_id_card', label: 'নিজের আইডি কার্ড দেখা' },
  ],
  OFFICER: [
    { key: 'officer_dashboard', label: 'ড্যাশবোর্ড ও আজকের হিসাব দেখা' },
    { key: 'officer_dealers', label: 'ডিলার তালিকা ও বাকি দেখা' },
    { key: 'officer_products', label: 'পণ্য তালিকা দামসহ দেখা' },
    { key: 'officer_companies', label: 'কোম্পানি তালিকা দেখা' },
    { key: 'officer_day_start', label: 'দিন শুরু করা' },
    { key: 'officer_location', label: 'অবস্থান পাঠানো' },
    { key: 'officer_booking', label: 'মাল বুকিং করা' },
    { key: 'officer_orders', label: 'নিজের অর্ডার দেখা' },
    { key: 'officer_create_order', label: 'নতুন অর্ডার কাটা (পেন্ডিং থাকবে)' },
    { key: 'officer_collections', label: 'নিজের আদায় দেখা' },
    { key: 'officer_create_collection', label: 'আদায় লেখা (পেন্ডিং থাকবে)' },
    { key: 'officer_returns', label: 'নিজের রিটার্ন/ড্যামেজ দেখা' },
    { key: 'officer_create_return', label: 'ভালো মাল রিটার্ন লেখা (পেন্ডিং থাকবে)' },
    { key: 'officer_damage', label: 'ড্যামেজ মাল লেখা (পেন্ডিং থাকবে)' },
    { key: 'officer_commission', label: 'নিজের কমিশন দেখা' },
    { key: 'officer_target', label: 'মাসিক টার্গেট ও পূরণ দেখা' },
  ],
  MANAGER: [
    { key: 'manager_view_pending', label: 'পেন্ডিং অর্ডার ও আবেদন দেখা' },
    { key: 'manager_approve_orders', label: 'অফিসারের পেন্ডিং অর্ডার অনুমোদন/বাতিল' },
    { key: 'manager_approve_collections', label: 'অফিসারের আদায় অনুমোদন/বাতিল' },
    { key: 'manager_approve_returns', label: 'রিটার্ন/ড্যামেজ অনুমোদন/বাতিল' },
    { key: 'manager_cancel_booking', label: 'মালের বুকিং বাতিল করা' },
    { key: 'manager_view_locations', label: 'অফিসারদের অবস্থান ও দিনের ইতিহাস দেখা' },
    { key: 'manager_view_audit', label: 'লগইন ও অনুমোদনের ইতিহাস দেখা' },
    { key: 'manager_set_target', label: 'অফিসারের মাসিক টার্গেট সেট করা' },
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

/**
 * অনুমতি যাচাই — ক্রম: ব্যক্তিগত (permissions) > ভূমিকা
 * (rolePermissions, ওই রোলের জন্য মালিকের সেট করা) > ডিফল্ট
 * (PERMISSION_DEFS-এ ওই রোলের তালিকায় key থাকলে চালু)।
 * OWNER সবসময় true।
 */
export function hasPermission(
  permissions: Record<string, any> | null | undefined,
  role: AccessRole | null | undefined,
  key: string,
  rolePermissions?: Record<string, any> | null | undefined,
): boolean {
  const r = String(role || '').trim().toUpperCase();
  if (r === 'OWNER') return true;
  if (permissions && typeof permissions === 'object' && key in permissions) {
    return permissions[key] === true;
  }
  if (rolePermissions && typeof rolePermissions === 'object' && key in rolePermissions) {
    return rolePermissions[key] === true;
  }
  return defaultPermissions(r)[key] === true;
}

export function isStaffActive(status: any): boolean {
  return ['active', 'approved', ''].includes(String(status || '').trim().toLowerCase());
}

export const SQL17_HINT =
  'ডাটাবেসে লগইন-অনুমতির টেবিল এখনো তৈরি হয়নি — Supabase SQL Editor-এ SQL ১৭ চালিয়ে আবার চেষ্টা করুন।';

export const SQL22_HINT =
  'ডাটাবেসে অফিসারের বুকিং/আদায়/রিটার্ন/অবস্থানের টেবিল এখনো তৈরি হয়নি — Supabase SQL Editor-এ SQL ২২ চালিয়ে আবার চেষ্টা করুন।';

export function isMissingAccessTable(error: any): boolean {
  const msg = String(error?.message || error || '');
  return /officer_orders|partner_investment_requests|access_audit_log|officer_monthly_targets|officer_collection_requests|officer_returns|officer_bookings|officer_day_logs|officer_locations|role_permissions|staff_role_permissions|app_partner_portal|app_officer_portal|app_decide|app_submit|app_officer|app_book_product|app_cancel_booking|partner_id|officer_id|permissions/i.test(msg)
    && (/does not exist|schema cache|column|function|PGRST|42703|42P01/i.test(msg) || error?.code === 'PGRST202' || error?.code === 'PGRST204');
}

// ---- ডেমো পরিচয় -----------------------------------------------------------
// ডেমো মোডে মালিক হিসেবে ঢুকে পরিচয় বদলে ডেমো পার্টনার/অফিসার/
// ম্যানেজার হিসেবে পুরো ব্যবস্থা পরীক্ষা করা যায়। আসল হিসাবে এর
// কোনো প্রভাব নেই (শুধু ডেমো store + localStorage)।
export type DemoIdentity = 'owner' | 'partner-depot' | 'partner-shop' | 'partner-both' | 'officer' | 'officer2' | 'manager';
export const DEMO_IDENTITY_KEY = 'hisabpati-demo-identity';
export const DEMO_IDENTITY_EVENT = 'hisabpati:demo-identity';

export function getDemoIdentity(): DemoIdentity {
  try {
    const v = localStorage.getItem(DEMO_IDENTITY_KEY);
    if (v === 'partner-depot' || v === 'partner-shop' || v === 'partner-both' || v === 'officer' || v === 'officer2' || v === 'manager') return v;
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
      ? 'partner_portal' : identity === 'officer' || identity === 'officer2' ? 'officer_portal' : 'dashboard');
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
