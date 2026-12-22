// src/lib/banks.ts — ব্যাংকের তালিকা (2026-12-22, Hazrat-এর নির্দেশ):
// টাকা জমা/পরিশোধের ফর্মে মাধ্যম 'ব্যাংক' হলে কোন ব্যাংক তা বেছে নেওয়া
// যায়, নতুন ব্যাংক যোগ করলে তা তালিকায় থেকে যায়।
//
// সংরক্ষণ: SQL ১৮ চালানো থাকলে public.banks টেবিলে (ব্যবসা অনুযায়ী
// আলাদা — দোকান/ডিপো মেশে না)। টেবিল না থাকলে বা ডেমোতে এই ডিভাইসের
// localStorage-এ থাকে, যাতে যোগ করা ব্যাংক হারিয়ে না যায়; SQL ১৮
// চালানোর পর যোগ করা ব্যাংক ডাটাবেসে যাবে। ভান করা হয় না — কোন
// জায়গায় সেভ হলো তা BankSelect-এর ⓘ-তে বলা আছে।
import { supabase } from './supabase';

// বাংলাদেশের পরিচিত ব্যাংক — শুরুর তালিকা; এর বাইরে যেকোনো ব্যাংক
// ফর্ম থেকেই যোগ করা যায়।
export const DEFAULT_BANKS = [
  'ইসলামী ব্যাংক বাংলাদেশ',
  'সোনালী ব্যাংক',
  'জনতা ব্যাংক',
  'অগ্রণী ব্যাংক',
  'রূপালী ব্যাংক',
  'ডাচ্‌-বাংলা ব্যাংক',
  'ব্র্যাক ব্যাংক',
  'ইস্টার্ন ব্যাংক',
  'সিটি ব্যাংক',
  'প্রাইম ব্যাংক',
  'মার্কেন্টাইল ব্যাংক',
  'ন্যাশনাল ব্যাংক',
  'পূবালী ব্যাংক',
  'উত্তরা ব্যাংক',
  'আল-আরাফাহ্‌ ইসলামী ব্যাংক',
  'সোশ্যাল ইসলামী ব্যাংক',
  'এক্সিম ব্যাংক',
  'শাহজালাল ইসলামী ব্যাংক',
  'ফার্স্ট সিকিউরিটি ইসলামী ব্যাংক',
  'আইএফআইসি ব্যাংক',
  'ট্রাস্ট ব্যাংক',
  'মিউচুয়াল ট্রাস্ট ব্যাংক',
  'ঢাকা ব্যাংক',
  'ব্যাংক এশিয়া',
  'ওয়ান ব্যাংক',
  'প্রিমিয়ার ব্যাংক',
  'এনআরবি ব্যাংক',
  'মিডল্যান্ড ব্যাংক',
  'সাউথইস্ট ব্যাংক',
  'কৃষি ব্যাংক',
];

const LS_PREFIX = 'hisabpati-banks-';
// মালিক মূল (ডিফল্ট) ব্যাংক মুছলে তা এই ডিভাইসে লুকানো তালিকায়
// সংরক্ষিত থাকে — তালিকা থেকে সরে যায়, আবার যোগ/রিসাইকেল বিন
// থেকে ফেরালে লুকানো থেকে উঠে আসে।
const LS_HIDDEN_PREFIX = 'hisabpati-banks-hidden-';

export function hiddenBanks(businessId?: string | null): string[] {
  try {
    const raw = localStorage.getItem(LS_HIDDEN_PREFIX + (businessId || 'demo'));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x: any) => typeof x === 'string' && x.trim()) : [];
  } catch { return []; }
}

export function hideBankName(name: string, businessId?: string | null) {
  try {
    const list = hiddenBanks(businessId);
    if (!list.some(b => b.toLowerCase() === name.toLowerCase())) {
      localStorage.setItem(LS_HIDDEN_PREFIX + (businessId || 'demo'), JSON.stringify([...list, name]));
    }
  } catch { /* ignore */ }
}

export function unhideBankName(name: string, businessId?: string | null) {
  try {
    const list = hiddenBanks(businessId).filter(b => b.toLowerCase() !== String(name || '').trim().toLowerCase());
    localStorage.setItem(LS_HIDDEN_PREFIX + (businessId || 'demo'), JSON.stringify(list));
  } catch { /* ignore */ }
}

function localKey(businessId?: string | null): string {
  return LS_PREFIX + (businessId || 'demo');
}

export function localBanks(businessId?: string | null): string[] {
  try {
    const raw = localStorage.getItem(localKey(businessId));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x: any) => typeof x === 'string' && x.trim()) : [];
  } catch { return []; }
}

function saveLocalBank(businessId: string | null | undefined, name: string) {
  try {
    const list = localBanks(businessId);
    if (!list.some(b => b.toLowerCase() === name.toLowerCase())) {
      localStorage.setItem(localKey(businessId), JSON.stringify([...list, name]));
    }
  } catch { /* ignore */ }
}

export function mergeBankNames(...lists: string[][]): string[] {
  const seen = new Map<string, string>();
  for (const list of lists) {
    for (const name of list) {
      const trimmed = String(name || '').trim();
      if (trimmed && !seen.has(trimmed.toLowerCase())) seen.set(trimmed.toLowerCase(), trimmed);
    }
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b, 'bn'));
}

/** ব্যাংক তালিকা: ডিফল্ট + এই ডিভাইসে যোগ করা + ডাটাবেসে যোগ করা। */
export async function fetchBankNames(businessId?: string | null, isDemoMode = false): Promise<string[]> {
  let dbNames: string[] = [];
  if (!isDemoMode && businessId) {
    try {
      let res: any = await supabase.from('banks').select('name').eq('business_id', businessId).is('deleted_at', null);
      if (res.error && /deleted_at/i.test(String(res.error.message || ''))) {
        res = await supabase.from('banks').select('name').eq('business_id', businessId);
      }
      if (!res.error && res.data) dbNames = res.data.map((r: any) => r.name).filter(Boolean);
    } catch { /* টেবিল না থাকলে লোকাল তালিকাই চলবে */ }
  }
  const hidden = new Set(hiddenBanks(businessId).map(b => b.toLowerCase()));
  return mergeBankNames(DEFAULT_BANKS, localBanks(businessId), dbNames)
    .filter(b => !hidden.has(b.toLowerCase()));
}

/**
 * নতুন ব্যাংক তালিকায় যোগ করে। ডাটাবেসে সেভ হলে 'db', না হলে
 * (SQL ১৮ চলেনি/ডেমো) এই ডিভাইসে 'local' — দুই ক্ষেত্রেই তালিকায় থাকে।
 */
export async function addBankName(
  name: string,
  businessId?: string | null,
  isDemoMode = false,
): Promise<'db' | 'local'> {
  const trimmed = name.trim();
  if (!trimmed) return 'local';
  unhideBankName(trimmed, businessId);
  saveLocalBank(businessId, trimmed);
  if (!isDemoMode && businessId) {
    try {
      const { error } = await supabase.from('banks').insert([{ business_id: businessId, name: trimmed }]);
      if (!error) return 'db';
      // একই নাম আগে থাকলে (unique) সেটাও সফল ধরা হয়।
      if (/duplicate|unique|23505/i.test(String(error.message || error.code || ''))) return 'db';
    } catch { /* লোকালেই থাকল */ }
  }
  return 'local';
}

export function isDefaultBank(name: string): boolean {
  return DEFAULT_BANKS.some(b => b.toLowerCase() === String(name || '').trim().toLowerCase());
}

function removeLocalBank(businessId: string | null | undefined, name: string) {
  try {
    const list = localBanks(businessId).filter(b => b.toLowerCase() !== name.toLowerCase());
    localStorage.setItem(localKey(businessId), JSON.stringify(list));
  } catch { /* ignore */ }
}

/** ব্যাংকের নাম বদল — মূল ব্যাংকসহ সব ব্যাংকেরই বদলানো যাবে। */
export async function renameBankName(
  oldName: string, newName: string,
  businessId?: string | null, isDemoMode = false,
): Promise<void> {
  const from = oldName.trim(); const to = newName.trim();
  if (!to) throw new Error('ব্যাংকের নাম লিখুন');
  if (isDefaultBank(from)) {
    // মূল ব্যাংকের নাম বদল = পুরনো নাম তালিকা থেকে সরিয়ে (লুকিয়ে
    // সংরক্ষণ) নতুন নাম যোগ — মালিকের বদল কোথাও আটকানো নয়।
    hideBankName(from, businessId);
    removeLocalBank(businessId, from);
    await addBankName(to, businessId, isDemoMode);
    return;
  }
  if (!isDemoMode && businessId) {
    const { data, error } = await supabase.from('banks')
      .update({ name: to }).eq('business_id', businessId).ilike('name', from).select('id');
    if (error) throw new Error('ব্যাংকের নাম বদলানো যায়নি — আবার চেষ্টা করুন।');
    if (!data || data.length === 0) {
      // ডাটাবেসে ছিল না (শুধু এই ডিভাইসে) — লোকালেই বদল।
    }
  }
  removeLocalBank(businessId, from);
  saveLocalBank(businessId, to);
}

/** ব্যাংক মোছা — মূল ব্যাংকসহ যেকোনো ব্যাংক মোছা যাবে।
 * ডাটাবেসে থাকলে safe delete (রিসাইকেল বিনে); মূল ব্যাংক হলে
 * তালিকা থেকে সরিয়ে লুকানো তালিকায় সংরক্ষণ করা হয়, যাতে আবার
 * ফিরে না আসে। ডাটাবেসে মোছা না গেলেও (SQL চলেনি ইত্যাদি)
 * তালিকা থেকে সরানো এই ডিভাইসে সংরক্ষিত থাকে — আটকানো হয় না। */
export async function deleteBankName(
  name: string, businessId?: string | null, isDemoMode = false,
): Promise<void> {
  const trimmed = name.trim();
  if (!trimmed) return;
  hideBankName(trimmed, businessId);
  removeLocalBank(businessId, trimmed);
  if (!isDemoMode && businessId) {
    try {
      await supabase.from('banks')
        .update({ deleted_at: new Date().toISOString() })
        .eq('business_id', businessId).ilike('name', trimmed).is('deleted_at', null);
    } catch { /* তালিকা থেকে সরানো সংরক্ষিত আছে */ }
  }
}
