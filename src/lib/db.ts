// src/lib/db.ts — Shared data layer (Dream Agro Step 3)
//
// Central place for the most-duplicated Supabase reads. Pages call these
// helpers instead of inlining `supabase.from(...).select(...)` + demo-mode
// branches. Demo-mode logic lives HERE, not in pages: when `isDemo` is true
// the helper returns the matching demoData.ts rows (mapped to the same
// shape as the live rows) and never touches Supabase.
//
// Contract: every helper either resolves with an array (possibly empty) or
// throws the Supabase error — pages keep their own try/catch + toast.
// A missing/empty businessId in live mode resolves to [] (same visible
// result as the old `if (!activeBusiness?.id) return;` guards).
//
// LAST-CACHED LISTS (Step 4, minimal offline): every live fetch writes its
// result to localStorage (`hishabpati:cache:v2:<helper>:<businessId>`). If a
// live fetch fails (e.g. offline), the helper returns the last cached list
// instead of throwing — that data is STALE (see getCacheSavedAt /
// isServingStaleCache, and the offline banner in App.tsx tells the user
// cached data is being shown). If there is no cached copy, it still throws.
// Demo mode is never cached (demo data is already local and never fails).
// This is read-only caching — NO offline write-queue (out of scope).
//
// Only table/column names already evidenced in src are used here.
// Do NOT run/apply SQL from this file — reads only.

import { supabase } from './supabase';

/**
 * ১০০০ সারির নীরব কাটা এড়াতে range দিয়ে সব সারি আনা (fix22)।
 * makeQuery(from, to) প্রতিবার নতুন query বানিয়ে .range(from, to)
 * বসিয়ে দেবে; স্থির ক্রমের জন্য .order('id') দেওয়া উচিত।
 * ফেরত { data, error } — আগের একক query-র মতোই ব্যবহার করা যায়।
 */
export async function fetchAllPaged<T = any>(
  makeQuery: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: any }>,
): Promise<{ data: T[]; error: any }> {
  const rows: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await makeQuery(from, from + 999);
    if (error) return { data: rows, error };
    rows.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return { data: rows, error: null };
}
import {
  demoProducts,
  demoCategories,
  demoCompanies,
  demoCustomers,
  demoSuppliers,
  demoEmployees,
  demoDepotDealers,
  demoExpenses,
  demoDepotExpenses,
  demoForMode,
} from './demoData';

// ---------------------------------------------------------------- types ---

export interface Category {
  id: string;
  name: string;
  business_id?: string;
  // ধাপ ২: একই নামের ক্যাটাগরি অন্য ব্যবসায় থাকলে তার id-গুলো এখানে —
  // প্রোডাক্টের category_id এই তালিকা দিয়ে canonical id-তে মেলানো হয়।
  _mergedIds?: string[];
}

export interface Company {
  id: string;
  name: string;
  business_id?: string;
  _mergedIds?: string[];
}

export interface Product {
  id: string;
  business_id?: string;
  // ধাপ ২: একই প্রোডাক্ট দুই ব্যবসায় আলাদা row থাকলে সব row-র id —
  // দেখানো হয় একবার (স্টক দুই কলামেই যোগ করে), লেখা হয় canonical row-তে।
  _mergedIds?: string[];
  name: string;
  category_id: string;
  company_id: string;
  sale_price: number;
  purchase_price: number;
  wholesale_price?: number;
  dealer_price?: number;
  stock_quantity: number;
  // ডিপোর আলাদা মজুদ (products.depot_stock_quantity) — ডিপো পাতাগুলো
  // এই কলামই পড়ে; fetchProductsWithRelations-এও থাকে (select('*'))।
  depot_stock_quantity?: number;
  // আপডেট ২ — প্রতি এককে ওজন (কেজি); টন কমিশনের হিসাব এখান থেকে।
  weight_kg?: number | null;
  unit?: string;
  description: string;
  image_url: string;
  is_online?: boolean;
  is_wholesale?: boolean;
  low_stock_alert?: number;
  is_vat?: boolean;
  warranty?: string;
  discount?: number;
  // Present only from fetchProductsWithRelations()
  categories?: { name: string } | null;
  companies?: { name: string } | null;
}

export interface Customer {
  id: string;
  name: string;
  phone?: string;
  address?: string;
  due_balance?: number;
}

export interface Supplier {
  id: string;
  name: string;
  phone?: string;
  address?: string;
  due_balance?: number;
}

export interface Dealer {
  id: string;
  name: string;
  phone?: string;
  area?: string;
  due_balance?: number;
  total_paid?: number;
}

export interface Expense {
  id: string;
  reason?: string;
  expense_type?: string;
  for_whom?: string;
  employee_name?: string;
  amount: number;
  date?: string;
  rawDate?: number;
  note?: string;
}

export interface Employee {
  id: string;
  name: string;
  phone?: string;
}

// ------------------------------------------------------- demo mappers -----
// Demo rows use camelCase / name-as-id; map them to the live row shape so
// pages cannot tell demo data apart from live data.

function mapDemoProduct(p: (typeof demoProducts)[number]): Product {
  return {
    id: p.id.toString(),
    name: p.name,
    category_id: p.category,
    company_id: p.company,
    sale_price: p.salePrice,
    purchase_price: p.purchasePrice,
    // fix16: ডেমো পণ্যের স্টক শুধু নিজের মোডের কলামে।
    stock_quantity: p.is_depot ? 0 : p.stock,
    depot_stock_quantity: p.is_depot ? p.stock : 0,
    unit: 'বস্তা',
    description: '',
    image_url: p.image_url || '',
  };
}

function mapDemoProductWithRelations(p: (typeof demoProducts)[number]): Product {
  return {
    ...mapDemoProduct(p),
    categories: { name: p.category },
    companies: { name: p.company },
  };
}

function mapDemoCategory(c: (typeof demoCategories)[number]): Category {
  return { id: c.name, name: c.name };
}

function mapDemoCompany(c: (typeof demoCompanies)[number]): Company {
  return { id: c.name, name: c.name };
}

// ------------------------------------------------- last-cached lists ------
// Best-effort localStorage cache for live reads. localStorage access is
// wrapped in try/catch (private mode / quota) so caching can never break a
// read. Entries are { savedAt, data }; a corrupt entry is treated as absent.

// fix16: v2 — পুরনো মিলিত (দোকান+ডিপো) ক্যাশ আর পড়া হবে না।
const CACHE_PREFIX = 'hishabpati:cache:v2:';

// ক্যাশের মেয়াদ (TTL): ৭ দিনের পুরনো ক্যাশ আর পরিবেশন করা হয় না —
// তার চেয়ে পুরনো হলে সেটা অনুপস্থিত ধরা হয়, ফলে লাইভ ফেচ ব্যর্থ হলে
// এররই দেখাবে (ভুল পুরনো তথ্য নয়)।
export const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** একটি ক্যাশ এন্ট্রি এখনো মেয়াদের মধ্যে আছে কি না। */
export function isCacheEntryFresh(savedAt: number | null | undefined): boolean {
  if (!savedAt) return false;
  return Date.now() - savedAt <= CACHE_TTL_MS;
}

/** fetchExpenses-এর ক্যাশ নাম (পাতা থেকে isServingStaleCache-এ ব্যবহারের জন্য)। */
export function expensesCacheName(options: FetchExpensesOptions = {}): string {
  return `expenses:${options.isDepot === undefined ? 'all' : options.isDepot ? 'depot' : 'shop'}:${options.includeDeleted ? 'withDeleted' : 'active'}`;
}

/** fetchDealers-এর ক্যাশ নাম (পাতা থেকে isServingStaleCache-এ ব্যবহারের জন্য)। */
export const DEALERS_CACHE_NAME = 'dealers';

interface CacheEntry<T> {
  savedAt: number;
  data: T;
}

function cacheKey(name: string, businessId: string | null | undefined): string {
  return `${CACHE_PREFIX}${name}:${businessId || 'none'}`;
}

function readCache<T>(key: string): CacheEntry<T> | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CacheEntry<T>>;
    if (!parsed || typeof parsed.savedAt !== 'number' || !('data' in parsed)) return null;
    return parsed as CacheEntry<T>;
  } catch {
    return null;
  }
}

function writeCache<T>(key: string, data: T): void {
  try {
    localStorage.setItem(key, JSON.stringify({ savedAt: Date.now(), data } satisfies CacheEntry<T>));
  } catch {
    // Quota / private mode — caching is best-effort, never break the read.
  }
}

// Keys whose last successful return came from the cache (not a fresh fetch).
// Cleared for a key as soon as a live fetch for it succeeds again.
const staleKeys = new Set<string>();

/** When the cached copy for a helper was last saved (ms since epoch), or null if none. */
export function getCacheSavedAt(cacheName: string, businessId: string | null | undefined): number | null {
  return readCache(cacheKey(cacheName, businessId))?.savedAt ?? null;
}

/** True if the last return for this helper came from the (stale) cache. */
export function isServingStaleCache(cacheName: string, businessId: string | null | undefined): boolean {
  return staleKeys.has(cacheKey(cacheName, businessId));
}

/**
 * Run a live fetch; on success cache the result and return it. On failure
 * return the last cached result if one exists (marked stale via staleKeys);
 * otherwise rethrow. Demo mode never reaches here — callers return demo
 * data before calling this.
 */
async function fetchWithCache<T>(
  cacheName: string,
  businessId: string | null | undefined,
  fetcher: () => Promise<T>,
): Promise<T> {
  const key = cacheKey(cacheName, businessId);
  try {
    const data = await fetcher();
    writeCache(key, data);
    staleKeys.delete(key);
    return data;
  } catch (err) {
    const cached = readCache<T>(key);
    // মেয়াদোত্তীর্ণ (TTL পেরিয়ে যাওয়া) ক্যাশ আর পরিবেশন করা হয় না।
    if (cached && isCacheEntryFresh(cached.savedAt)) {
      staleKeys.add(key);
      console.warn(`[db] ${cacheName}: তথ্য আনা যায়নি — ${new Date(cached.savedAt).toLocaleString('bn-BD')} সময়ে সংরক্ষিত আগের তথ্য দেখানো হচ্ছে`);
      return cached.data;
    }
    throw err;
  }
}

// ------------------------------------------------------------- products ---
// fix16 (Hazrat সিদ্ধান্ত 2026-12-21): দোকান ও ডিপো সম্পূর্ণ আলাদা —
// প্রোডাক্ট/ক্যাটাগরি/কোম্পানি শুধু সক্রিয় ব্যবসার; কোনো মেলানো
// (dedupe/merge) নয়। পুরনো ডাটা SQL 16 দিয়ে দুই ব্যবসায় আলাদা
// রেকর্ডে সাজানো হয়।

export function normalizeNameKey(name: string | null | undefined): string {
  return String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * fix16: দোকান ও ডিপো সম্পূর্ণ আলাদা — একই নামের ক্যাটাগরি/কোম্পানি
 * আর মেলানো হয় না; row যেমন আছে তেমনই ফেরত (শুধু সক্রিয় ব্যবসার
 * row আসে বলে মেলানোর দরকারও নেই)। পুরনো caller-দের জন্য নাম রাখা।
 */
export function dedupeNamed<T extends { id: string; name: string; business_id?: string; _mergedIds?: string[] }>(
  rows: T[],
  _activeBusinessId?: string | null,
): T[] {
  return rows || [];
}

/**
 * fix16: একই নামের প্রোডাক্টও আর মেলানো/স্টক যোগ করা হয় না —
 * দোকানের পণ্য দোকানে, ডিপোর পণ্য ডিপোতে, আলাদা রেকর্ড ও স্টক।
 * row যেমন আছে তেমনই ফেরত; পুরনো caller-দের জন্য নাম রাখা।
 */
export function dedupeProducts(rows: Product[], _activeBusinessId?: string | null): Product[] {
  return rows || [];
}

function idList(businessId: string | string[] | null | undefined): string[] {
  if (Array.isArray(businessId)) return [...new Set(businessId.filter(Boolean))];
  return businessId ? [businessId] : [];
}

// ------------------------------------- embed join ছাড়া নাম মেলানো ------
// fix round 8: লাইভ DB-তে FK প্রমাণিত নয় বলে PostgREST embed join
// (categories(name), companies(name), sale_items(...), products(...))
// পুরো query ফেল করতে পারে (purchases.supplier_id embed নিশ্চিত ভাঙা)।
// তাই সব জায়গায় plain কলাম + আলাদা query-র আইডি-ম্যাপে নাম মেলানো
// হয়। নিচের helper-গুলো সেই একই নিয়ম সব পেজে দেয়; return আকৃতি
// আগের embed-এর মতোই (categories:{name}, companies:{name},
// items[].products:{name,categories,companies}) যাতে caller না ভাঙে।

export interface ProductRelationInfo {
  id: string;
  name: string;
  category_id?: string | null;
  company_id?: string | null;
  // লাভের হিসাবের জন্য বর্তমান কেনা দাম (utils.salesMarginOf)।
  purchase_price?: number | null;
  categories: { id: string; name: string } | null;
  companies: { id: string; name: string } | null;
}

export interface ProductRelationMaps {
  categories: Map<string, string>;
  companies: Map<string, string>;
  products: Map<string, ProductRelationInfo>;
}

/** plain product/category/company row থেকে আইডি-ম্যাপ (embed নয়)। */
export function buildProductRelationMaps(
  productRows: any[] = [],
  categoryRows: any[] = [],
  companyRows: any[] = [],
): ProductRelationMaps {
  const categories = new Map<string, string>();
  (categoryRows || []).forEach((r: any) => { if (r?.id && r?.name) categories.set(String(r.id), String(r.name)); });
  const companies = new Map<string, string>();
  (companyRows || []).forEach((r: any) => { if (r?.id && r?.name) companies.set(String(r.id), String(r.name)); });
  const products = new Map<string, ProductRelationInfo>();
  (productRows || []).forEach((p: any) => {
    if (!p?.id) return;
    const catName = p.category_id ? categories.get(String(p.category_id)) : undefined;
    const compName = p.company_id ? companies.get(String(p.company_id)) : undefined;
    products.set(String(p.id), {
      id: String(p.id),
      name: String(p.name || ''),
      category_id: p.category_id ?? null,
      company_id: p.company_id ?? null,
      purchase_price: p.purchase_price === null || p.purchase_price === undefined
        ? null
        : Number(p.purchase_price),
      categories: catName ? { id: String(p.category_id), name: catName } : null,
      companies: compName ? { id: String(p.company_id), name: compName } : null,
    });
  });
  return { categories, companies, products };
}

/** product row-গুলোতে categories/companies নাম বসানো (আগের embed আকৃতি)। */
export function attachProductRelations<T extends Record<string, any>>(rows: T[], maps: ProductRelationMaps): T[] {
  return (rows || []).map((row: any) => {
    const catName = row?.category_id ? maps.categories.get(String(row.category_id)) : undefined;
    const compName = row?.company_id ? maps.companies.get(String(row.company_id)) : undefined;
    return {
      ...row,
      categories: catName ? { id: String(row.category_id), name: catName } : (row?.categories ?? null),
      companies: compName ? { id: String(row.company_id), name: compName } : (row?.companies ?? null),
    };
  });
}

/**
 * সক্রিয় ব্যবসার product/category/company নামের ম্যাপ — plain query,
 * embed নয়। যেকোনো query ব্যর্থ হলে throw (নীরব খালি নাম নয়);
 * caller নিজের loadError/সতর্কতা দেখাবে।
 */
export async function fetchProductRelationMaps(
  businessIds: string[] | null | undefined,
): Promise<ProductRelationMaps> {
  const ids = idList(businessIds || []);
  if (!ids.length) return buildProductRelationMaps();
  const [prodRes, catRes, compRes] = await Promise.all([
    supabase.from('products').select('id, name, category_id, company_id, purchase_price').in('business_id', ids),
    supabase.from('categories').select('id, name').in('business_id', ids),
    supabase.from('companies').select('id, name').in('business_id', ids),
  ]);
  if (prodRes.error) throw prodRes.error;
  if (catRes.error) throw catRes.error;
  if (compRes.error) throw compRes.error;
  return buildProductRelationMaps(prodRes.data || [], catRes.data || [], compRes.data || []);
}

/**
 * sale_items/purchase_items/bonus_items-এর plain row parent আইডি
 * ধরে ভাগ করা (embed নয়)। বড় তালিকায় URL সীমা এড়াতে ২০০ করে
 * chunk; যেকোনো chunk ব্যর্থ হলে throw।
 */
export async function fetchItemsByParentIds(
  table: 'sale_items' | 'purchase_items' | 'bonus_items',
  fkColumn: string,
  parentIds: (string | number)[],
  columns = '*',
): Promise<Map<string, any[]>> {
  const byParent = new Map<string, any[]>();
  const ids = [...new Set((parentIds || []).filter(Boolean).map(String))];
  for (let i = 0; i < ids.length; i += 200) {
    const chunk = ids.slice(i, i + 200);
    const { data, error } = await supabase.from(table).select(columns).in(fkColumn, chunk);
    if (error) throw error;
    (data || []).forEach((item: any) => {
      const key = String(item?.[fkColumn] ?? '');
      if (!key) return;
      const list = byParent.get(key) || [];
      list.push(item);
      byParent.set(key, list);
    });
  }
  return byParent;
}

/**
 * parent row-গুলোতে items বসানো আগের embed আকৃতিতে:
 * row[itemsKey] = [{...item, products:{id,name,categories,companies}|null}]
 */
export function attachItemsWithProducts<T extends Record<string, any>>(
  rows: T[],
  itemsByParent: Map<string, any[]>,
  itemsKey: string,
  maps: ProductRelationMaps,
): T[] {
  return (rows || []).map((row: any) => ({
    ...row,
    [itemsKey]: (itemsByParent.get(String(row?.id)) || []).map((item: any) => ({
      ...item,
      products: item?.product_id ? (maps.products.get(String(item.product_id)) ?? null) : null,
    })),
  }));
}

/**
 * লাভের হিসাবের জন্য সক্রিয় ব্যবসার পণ্যের বর্তমান কেনা দামের ম্যাপ
 * (product_id → purchase_price)। neededProductIds দিলে ম্যাপে নেই
 * এমন আইডিরও (মোছা/পুরনো পণ্য) কেনা দাম ক্রয়ের দলিল থেকে খোঁজা
 * হয়। মূল query ব্যর্থ হলে throw; fallback ব্যর্থ হলে
 * map.fallbackError-এ কারণ থাকে (caller সতর্কবার্তায় দেখাবে)।
 */
export interface PurchasePriceMap extends Map<string, number | null> {
  /** ক্রয়ের দলিল থেকে কেনা দাম খোঁজার fallback ব্যর্থ হলে তার কারণ। */
  fallbackError?: string;
}

export async function fetchPurchasePriceMap(
  businessIds: string | string[] | null | undefined,
  neededProductIds?: (string | number | null | undefined)[],
): Promise<PurchasePriceMap> {
  const ids = idList(businessIds);
  const map = new Map<string, number | null>() as PurchasePriceMap;
  if (!ids.length) return map;
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from('products')
      .select('id, purchase_price').in('business_id', ids)
      .order('id', { ascending: true }).range(from, from + 999);
    if (error) throw error;
    (data || []).forEach((p: any) => {
      if (p?.id) map.set(String(p.id), p.purchase_price === null || p.purchase_price === undefined ? null : Number(p.purchase_price));
    });
    if (!data || data.length < 1000) break;
  }
  // পণ্যে কেনা দাম বসানো না থাকলে (purchase_price null) লাভের লাইন
  // বাদ যেত আর লাভ ০ দেখাত — অথচ ক্রয়ের দলিলেই আসল কেনা দাম আছে।
  // তাই শুধু null পণ্যগুলোর জন্য সর্বশেষ ক্রয়ের আইটেমের দাম
  // (total ÷ quantity, না হলে rate) কেনা দাম ধরা হয়। purchase_price
  // সত্যিই ০ (বোনাস/ফ্রি মাল) হলে ছোঁয়া হয় না। fallback query ব্যর্থ
  // হলে রিপোর্ট ভাঙে না — ওই লাইন আগের মতোই সতর্কবার্তায় দেখায়।
  // fix16: শুধু purchase_price null নয় — ম্যাপে একেবারেই নেই এমন
  // দরকারি product_id-রও (মোছা/পুরনো রেকর্ড) দাম দলিল থেকে খোঁজা হয়।
  const missingSet = new Set<string>(
    [...map.entries()].filter(([, v]) => v === null).map(([k]) => k),
  );
  (neededProductIds || []).forEach((id) => {
    if (id === null || id === undefined || id === '') return;
    const key = String(id);
    if (!map.has(key) || map.get(key) === null) missingSet.add(key);
  });
  const missingIds = [...missingSet];
  if (missingIds.length) {
    try {
      const purRows: any[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase.from('purchases')
          .select('id, purchase_date').in('business_id', ids).is('deleted_at', null)
          .order('purchase_date', { ascending: false }).order('id', { ascending: false })
          .range(from, from + 999);
        if (error) throw error;
        purRows.push(...(data || []));
        if (!data || data.length < 1000) break;
      }
      const dateByPurchase = new Map(purRows.map((p: any) => [String(p.id), String(p.purchase_date || '')]));
      const itemsByParent = await fetchItemsByParentIds(
        'purchase_items', 'purchase_id', purRows.map((p: any) => p.id),
        'purchase_id, product_id, quantity, rate, total',
      );
      const best = new Map<string, { date: string; price: number }>();
      itemsByParent.forEach((items, purchaseId) => {
        const date = dateByPurchase.get(purchaseId) || '';
        (items || []).forEach((it: any) => {
          const pid = it?.product_id ? String(it.product_id) : '';
          if (!pid || !missingSet.has(pid)) return;
          const qty = Number(it.quantity) || 0;
          const total = it.total === null || it.total === undefined ? NaN : Number(it.total);
          const rate = it.rate === null || it.rate === undefined ? NaN : Number(it.rate);
          const price = qty > 0 && Number.isFinite(total) ? total / qty
            : Number.isFinite(rate) ? rate : NaN;
          if (!Number.isFinite(price) || price < 0) return;
          const prev = best.get(pid);
          if (!prev || date >= prev.date) best.set(pid, { date, price });
        });
      });
      best.forEach(({ price }, pid) => map.set(pid, price));
    } catch (e: any) {
      console.error('ক্রয়ের দলিল থেকে কেনা দাম খোঁজা যায়নি:', e);
      // নীরব নয় — caller এই কারণ সতর্কবার্তায় দেখাবে।
      map.fallbackError = String(e?.message || e || 'অজানা কারণ');
    }
  }
  return map;
}

/**
 * লাভ/ড্যাশবোর্ডের জন্য ডিলার ledger row (transfer/return-ই যথেষ্ট,
 * payment/adjustment লাভে আসে না)। startDay/endDay দিলে entry_date
 * ওই পরিধিতে (দিনের তারিখ, অন্তর্ভুক্তিমূলক)। ১০০০ row-র সীমা
 * এড়াতে range দিয়ে পেজ ধরে আনা হয়। query ব্যর্থ হলে throw —
 * caller সতর্কবার্তা/এরর দেখাবে, নীরব ০ নয়।
 */
export async function fetchDealerLedgerForProfit(
  businessIds: string | string[] | null | undefined,
  startDay?: string,
  endDay?: string,
): Promise<any[]> {
  const ids = idList(businessIds);
  if (!ids.length) return [];
  const rows: any[] = [];
  // safe delete করা ট্রান্সফার লাইন লাভে ধরা হয় না (deleted_at
  // কলাম না থাকলে ফিল্টার ছাড়া fallback — SQL ১১/১২-এর আগে)।
  let filterDeleted = true;
  for (let from = 0; ; from += 1000) {
    const buildQuery = (withDeletedFilter: boolean) => {
      let q = supabase.from('depot_dealer_ledger')
        .select('id, business_id, product_id, entry_type, is_damaged, quantity, total_amount, notes, entry_date')
        .in('business_id', ids)
        .in('entry_type', ['transfer', 'return']);
      if (withDeletedFilter) q = q.is('deleted_at', null);
      if (startDay) q = q.gte('entry_date', startDay);
      if (endDay) q = q.lte('entry_date', endDay);
      return q.order('entry_date', { ascending: true }).order('id', { ascending: true })
        .range(from, from + 999);
    };
    let { data, error } = await buildQuery(filterDeleted);
    if (error && filterDeleted && /deleted_at/.test(String(error.message || ''))) {
      filterDeleted = false;
      ({ data, error } = await buildQuery(false));
    }
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return rows;
}

/** সক্রিয় ব্যবসার প্রোডাক্ট (fix16: দোকান/ডিপো আলাদা)। */
export async function fetchProducts(
  businessId: string | string[] | null | undefined,
  isDemo: boolean,
  activeBusinessId?: string | null,
): Promise<Product[]> {
  if (isDemo) return demoForMode(demoProducts).map(mapDemoProductWithRelations);
  const ids = idList(businessId);
  if (!ids.length) return [];
  return fetchWithCache('products', ids.slice().sort().join(','), async () => {
    // embed join নয় (FK অপ্রমাণিত) — plain product + category/company
    // নামের ম্যাপ; return আকৃতি আগের মতোই categories/companies:{name}।
    const [prodRes, catRes, compRes] = await Promise.all([
      supabase.from('products').select('*').in('business_id', ids),
      supabase.from('categories').select('id, name').in('business_id', ids),
      supabase.from('companies').select('id, name').in('business_id', ids),
    ]);
    if (prodRes.error) throw prodRes.error;
    if (catRes.error) throw catRes.error;
    if (compRes.error) throw compRes.error;
    const liveProducts = (prodRes.data || []).filter((r: any) => !r.deleted_at);
    const liveCats = (catRes.data || []).filter((r: any) => !r.deleted_at);
    const liveComps = (compRes.data || []).filter((r: any) => !r.deleted_at);
    const maps = buildProductRelationMaps(liveProducts, liveCats, liveComps);
    return dedupeProducts(attachProductRelations(liveProducts as Product[], maps), activeBusinessId || ids[0]);
  });
}

/** fetchProducts-এরই relations-সহ রূপ। */
export async function fetchProductsWithRelations(
  businessId: string | string[] | null | undefined,
  isDemo: boolean,
  activeBusinessId?: string | null,
): Promise<Product[]> {
  return fetchProducts(businessId, isDemo, activeBusinessId);
}

/** সক্রিয় ব্যবসার ক্যাটাগরি। */
export async function fetchCategories(
  businessId: string | string[] | null | undefined,
  isDemo: boolean,
  activeBusinessId?: string | null,
): Promise<Category[]> {
  if (isDemo) return demoForMode(demoCategories).map(mapDemoCategory);
  const ids = idList(businessId);
  if (!ids.length) return [];
  return fetchWithCache('categories', ids.slice().sort().join(','), async () => {
    const { data, error } = await supabase
      .from('categories')
      .select('*')
      .in('business_id', ids);
    if (error) throw error;
    return dedupeNamed(((data || []) as Category[]).filter((r: any) => !r.deleted_at), activeBusinessId || ids[0]);
  });
}

/** সক্রিয় ব্যবসার কোম্পানি। */
export async function fetchCompanies(
  businessId: string | string[] | null | undefined,
  isDemo: boolean,
  activeBusinessId?: string | null,
): Promise<Company[]> {
  if (isDemo) return demoForMode(demoCompanies).map(mapDemoCompany);
  const ids = idList(businessId);
  if (!ids.length) return [];
  return fetchWithCache('companies', ids.slice().sort().join(','), async () => {
    const { data, error } = await supabase
      .from('companies')
      .select('*')
      .in('business_id', ids)
      .is('deleted_at', null);
    if (error) {
      // deleted_at কলাম না থাকলে ফিল্টার ছাড়া আবার চেষ্টা।
      const retry = await supabase.from('companies').select('*').in('business_id', ids);
      if (retry.error) throw retry.error;
      return dedupeNamed((retry.data || []) as Company[], activeBusinessId || ids[0]);
    }
    return dedupeNamed((data || []) as Company[], activeBusinessId || ids[0]);
  });
}

/**
 * Combined ProductListPage load: categories + companies + products —
 * শুধু সক্রিয় ব্যবসার (fix16)।
 */
export async function fetchProductListData(
  businessId: string | string[] | null | undefined,
  isDemo: boolean,
  activeBusinessId?: string | null,
): Promise<{ categories: Category[]; companies: Company[]; products: Product[] }> {
  const [categories, companies, products] = await Promise.all([
    fetchCategories(businessId, isDemo, activeBusinessId),
    fetchCompanies(businessId, isDemo, activeBusinessId),
    fetchProducts(businessId, isDemo, activeBusinessId),
  ]);
  if (isDemo) return { categories, companies, products };
  const remap = (list: { id: string; _mergedIds?: string[] }[]) => {
    const map = new Map<string, string>();
    list.forEach(item => (item._mergedIds || [item.id]).forEach(id => map.set(id, item.id)));
    return map;
  };
  const catMap = remap(categories);
  const compMap = remap(companies);
  return {
    categories,
    companies,
    products: products.map(p => ({
      ...p,
      category_id: catMap.get(p.category_id) || p.category_id,
      company_id: compMap.get(p.company_id) || p.company_id,
    })),
  };
}

// ------------------------------------------------------------ contacts ----

export type ContactKind = 'customer' | 'dealer' | 'supplier' | 'employee';

/** All customers of a business, newest first. */
export async function fetchCustomers(
  businessId: string | null | undefined,
  isDemo: boolean,
): Promise<Customer[]> {
  if (isDemo) return demoForMode(demoCustomers, false) as Customer[];
  if (!businessId) return [];
  return fetchWithCache('customers', businessId, async () => {
    const { data, error } = await supabase
      .from('customers')
      .select('*')
      .eq('business_id', businessId)
      .order('created_at', { ascending: false });
    if (error) throw error;
    return ((data || []) as Customer[]).filter((r: any) => !r.deleted_at);
  });
}

/** Customers with an outstanding due (`due_balance > 0`) — DueKhata shape. */
export async function fetchCustomersWithDue(
  businessId: string | null | undefined,
  isDemo: boolean,
): Promise<Customer[]> {
  if (isDemo) return (demoForMode(demoCustomers, false) as Customer[]).filter((c) => (c.due_balance || 0) > 0);
  if (!businessId) return [];
  return fetchWithCache('customersWithDue', businessId, async () => {
    const { data, error } = await supabase
      .from('customers')
      .select('id, name, phone, due_balance')
      .eq('business_id', businessId)
      .gt('due_balance', 0);
    if (error) throw error;
    return ((data || []) as Customer[]).filter((r: any) => !r.deleted_at);
  });
}

/** All suppliers of a business, newest first. */
export async function fetchSuppliers(
  businessId: string | null | undefined,
  isDemo: boolean,
): Promise<Supplier[]> {
  if (isDemo) return demoForMode(demoSuppliers) as Supplier[];
  if (!businessId) return [];
  return fetchWithCache('suppliers', businessId, async () => {
    const { data, error } = await supabase
      .from('suppliers')
      .select('*')
      .eq('business_id', businessId)
      .order('created_at', { ascending: false });
    if (error) throw error;
    return ((data || []) as Supplier[]).filter((r: any) => !r.deleted_at);
  });
}

/** Suppliers with an outstanding due (`due_balance > 0`) — DueKhata shape. */
export async function fetchSuppliersWithDue(
  businessId: string | null | undefined,
  isDemo: boolean,
): Promise<Supplier[]> {
  if (isDemo) return (demoForMode(demoSuppliers) as Supplier[]).filter((s) => (s.due_balance || 0) > 0);
  if (!businessId) return [];
  return fetchWithCache('suppliersWithDue', businessId, async () => {
    const { data, error } = await supabase
      .from('suppliers')
      .select('id, name, phone, due_balance')
      .eq('business_id', businessId)
      .gt('due_balance', 0);
    if (error) throw error;
    return ((data || []) as Supplier[]).filter((r: any) => !r.deleted_at);
  });
}

/** All employees of a business (soft-deleted rows excluded), newest first. */
export async function fetchEmployees(
  businessId: string | null | undefined,
  isDemo: boolean,
): Promise<Employee[]> {
  if (isDemo) return demoForMode(demoEmployees) as Employee[];
  if (!businessId) return [];
  return fetchWithCache('employees', businessId, async () => {
    const { data, error } = await supabase
      .from('employees')
      .select('*')
      .eq('business_id', businessId)
      .is('deleted_at', null)
      .order('created_at', { ascending: false });
    if (error) throw error;
    return (data || []) as Employee[];
  });
}

/**
 * ContactsPage's tab switch: one call for whichever tab is active.
 * (The page used to build the table name from the tab and query it inline.)
 */
export async function fetchContactsByKind(
  businessId: string | null | undefined,
  isDemo: boolean,
  kind: ContactKind,
): Promise<(Customer | Supplier | Employee)[]> {
  if (kind === 'customer') return fetchCustomers(businessId, isDemo);
  if (kind === 'dealer') return fetchDealers(businessId, isDemo) as Promise<any>;
  if (kind === 'supplier') return fetchSuppliers(businessId, isDemo);
  return fetchEmployees(businessId, isDemo);
}

// ------------------------------------------------------------- dealers ----

/** All dealers of a business, newest first (soft-deleted rows excluded). */
export async function fetchDealers(
  businessId: string | null | undefined,
  isDemo: boolean,
): Promise<Dealer[]> {
  if (isDemo) return demoDepotDealers as unknown as Dealer[];
  if (!businessId) return [];
  return fetchWithCache(DEALERS_CACHE_NAME, businessId, async () => {
    const { data, error } = await supabase
      .from('dealers')
      .select('*')
      .eq('business_id', businessId)
      .is('deleted_at', null)
      .order('created_at', { ascending: false });
    if (error) throw error;
    return (data || []) as Dealer[];
  });
}

/** fix16: ডিলার শুধু ডিপোর; দোকানে খালি তালিকা। */
export async function fetchShopDealers(
  businessId: string | null | undefined,
  isDemo: boolean,
): Promise<Dealer[]> {
  // fix16: ডিলার শুধু ডিপোর — দোকানে ডিলার তালিকা নেই।
  if (isDemo) return [];
  return fetchDealers(businessId, false);
}

// ------------------------------------------------------------ expenses ----

export interface FetchExpensesOptions {
  /** true = depot expenses (`is_depot = true`), false = shop (`is_depot = false`). Omit = both (ExpenseHistoryPage shape). */
  isDepot?: boolean;
  /** When true, include soft-deleted rows. Default: excluded. */
  includeDeleted?: boolean;
}

/** Expenses of a business, newest first. Demo: demoExpenses / demoDepotExpenses. */
export async function fetchExpenses(
  businessId: string | null | undefined,
  isDemo: boolean,
  options: FetchExpensesOptions = {},
): Promise<Expense[]> {
  if (isDemo) return (options.isDepot ? demoDepotExpenses : demoExpenses) as Expense[];
  if (!businessId) return [];
  // Cache key includes the filter options — depot/shop/all + deleted
  // variants are different lists and must not overwrite each other.
  const cacheName = expensesCacheName(options);
  return fetchWithCache(cacheName, businessId, async () => {
    let query = supabase
      .from('expenses')
      .select('*')
      .eq('business_id', businessId);
    if (options.isDepot !== undefined) query = query.eq('is_depot', options.isDepot);
    if (!options.includeDeleted) query = query.is('deleted_at', null);
    const { data, error } = await query.order('date', { ascending: false });
    if (error) throw error;
    return (data || []) as Expense[];
  });
}

// ------------------------------------------------- generic row fetch -----
// ধাপ ৫: পেজে পেজে ছড়ানো একই ধাঁচ — select('*') + business_id ফিল্টার
// (+ deleted_at বাদ + order/limit/eq) — এক helper-এ। ডেমো শাখা পেজেই
// থাকে (ডেমো ডাটার আকার পেজভেদে আলাদা); লাইভ পড়াটা এখান থেকে।
// error হলে throw — পেজের try/catch + toast আগের মতোই।
export interface FetchBusinessRowsOptions {
  excludeDeleted?: boolean;
  orderBy?: string;
  ascending?: boolean;
  limit?: number;
  eq?: Record<string, string | number | boolean>;
}

export async function fetchBusinessRows<T = Record<string, unknown>>(
  table: string,
  businessId: string | string[] | null | undefined,
  options: FetchBusinessRowsOptions = {},
): Promise<T[]> {
  const ids = idList(businessId);
  if (!ids.length) return [];
  let query = supabase.from(table).select('*').in('business_id', ids);
  if (options.excludeDeleted) query = query.is('deleted_at', null);
  for (const [col, val] of Object.entries(options.eq || {})) query = query.eq(col, val);
  if (options.orderBy) query = query.order(options.orderBy, { ascending: options.ascending ?? false });
  if (options.limit) query = query.limit(options.limit);
  const { data, error } = await query;
  if (error) throw error;
  return (data || []) as T[];
}

// ------------------------------------------- companies due (2026-12-18) ---
// লাইভ এরর: "column companies.due_balance does not exist" — কোড
// (DepotCompanyPage/DepotStockInPage/DueKhata) due_balance-কে আসল
// কলাম ধরে পড়ে/লেখে, কিন্তু কোনো migration-এ কলামটি তৈরি হয়নি
// (SQL 01–05 চালানোর পরও নেই; deleted_at SQL 03-এ আছে)। সঠিক সমাধান
// SQL 06 (কলাম + ledger backfill)। তার আগে পেজ যেন না ভাঙে: কলাম না
// থাকলে কোম্পানির বাকি depot_company_ledger থেকে আনুমানিক হিসাব করা
// হয় — payment বাকি কমায়; goods_receipt-এর নোটে লেখা "অগ্রিম থেকে ৳X
// | অতিরিক্ত বাকি ৳Y" থেকে বাকি বাড়ে X+Y (DepotStockInPage-এর
// dueNew = due + advanceUsed + excess সূত্র)। পাওনা খাত (কমিশন/ভাড়া/
// লোডিং/বেতন/damage) ও direct_delivery due_balance বদলায় না —
// DepotCompanyPage-র হিসাব অনুযায়ী। খোলা/ম্যানুয়াল বাকি ledger-এ না
// থাকলে এই আনুমানিক হিসাব তা ধরতে পারে না — তাই estimated পতাকা ও
// সতর্কবার্তা ফেরত দেওয়া হয়, নীরব ভুল সংখ্যা নয়।

/** কলাম-না-থাকা ধরনের এরর কিনা (PostgREST/Postgres দুই রূপই)। */
export function isMissingColumnError(error: any, column?: string): boolean {
  const msg = String(error?.message || error || '');
  if (column && !msg.includes(column)) return false;
  return error?.code === '42703' || error?.code === 'PGRST204'
    || /does not exist|column .* not found|schema cache/i.test(msg);
}

/**
 * বাকি আদায়/পরিশোধের রেকর্ড (due_payments, SQL 10) — Hazrat-এর
 * সিদ্ধান্ত (2026-12-19): আদায়ের টাকা ক্যাশবক্সে আদায়ের তারিখেই
 * উঠবে, মূল দলিলের তারিখে নয়। দলিলের paid_amount বাড়ানোই যথেষ্ট
 * নয় (ক্যাশবক্স ওই টাকা দলিলের তারিখে দেখাত), তাই প্রতিটি আদায়/
 * পরিশোধ আলাদা রেকর্ডে তারিখসহ থাকে; কোন দলিলে কত প্রয়োগ হলো তা
 * allocations-এ থাকে যাতে ক্যাশবক্স দলিলের নগদ থেকে ওই অংশ বাদ
 * দিয়ে দ্বিগুণ গোনা আটকায়। ডিলার আদায় depot_dealer_ledger-এই
 * তারিখসহ থাকে, কোম্পানি পেমেন্ট ক্যাশবক্সে যায় না — দুটোই এখানে নয়।
 * টেবিল না থাকলে (SQL 10 চলেনি) null ফেরত — আদায় আটকায় না, শুধু
 * ক্যাশবক্সে আগের মতো দলিলের তারিখে ওঠে; ডাকার জায়গা সতর্ক করে।
 */
export interface DuePaymentInput {
  businessId: string;
  isDepot: boolean;
  partyKind: 'customer' | 'supplier';
  partyId?: string | null;
  partyName?: string;
  direction: 'in' | 'out';
  amount: number;
  allocations: { doc_id: string; amount: number }[];
  paymentDate: string;
  note?: string;
  paymentMethod?: string;
  bankName?: string;
}

export async function insertDuePayment(input: DuePaymentInput): Promise<string | null> {
  const payload: Record<string, any> = {
    business_id: input.businessId,
    is_depot: input.isDepot,
    party_kind: input.partyKind,
    party_id: input.partyId || null,
    party_name: input.partyName || '',
    direction: input.direction,
    amount: input.amount,
    allocations: input.allocations,
    payment_date: input.paymentDate,
    note: input.note || '',
    payment_method: input.paymentMethod || 'cash',
    bank_name: input.paymentMethod === 'bank' ? (input.bankName || null) : null,
  };
  let { data, error } = await supabase.from('due_payments').insert([payload]).select('id').single();
  if (error && /bank_name|payment_method/i.test(String(error.message || ''))) {
    // SQL ১৮ চালানো না থাকলে মাধ্যম/ব্যাংকের ঘর ছাড়াই রেকর্ড থাকে।
    delete payload.bank_name;
    delete payload.payment_method;
    ({ data, error } = await supabase.from('due_payments').insert([payload]).select('id').single());
  }
  if (error) {
    if (isMissingColumnError(error)) return null;
    throw error;
  }
  return (data as any)?.id ?? null;
}

export interface CompanyDueRow {
  id: string;
  name: string;
  phone?: string;
  business_id?: string;
  created_at?: string;
  deleted_at?: string | null;
  due_balance: number;
}

export interface CompaniesWithDueResult {
  rows: CompanyDueRow[];
  /** true = due_balance কলাম নেই, ledger থেকে আনুমানিক হিসাব। */
  estimated: boolean;
  warning?: string;
}

/** ledger সারি থেকে কোম্পানিভিত্তিক আনুমানিক বাকি (উপরের সূত্র)। */
export function companyDueFromLedger(ledgerRows: any[]): Map<string, number> {
  const due = new Map<string, number>();
  const add = (id: string, delta: number) => due.set(id, (due.get(id) || 0) + delta);
  for (const r of ledgerRows || []) {
    if (!r?.company_id) continue;
    const cat = String(r.category || (r.entry_type === 'commission' ? 'ton_commission' : r.entry_type || ''));
    if (cat === 'payment') {
      add(String(r.company_id), -Math.round(Number(r.amount || 0)));
    } else if (cat === 'goods_receipt') {
      const notes = String(r.notes || '');
      const advance = notes.match(/অগ্রিম থেকে ৳\s*([0-9][0-9,]*)/);
      const excess = notes.match(/অতিরিক্ত বাকি ৳\s*([0-9][0-9,]*)/);
      const num = (m: RegExpMatchArray | null) => (m ? Math.round(Number(m[1].replace(/,/g, '')) || 0) : 0);
      add(String(r.company_id), num(advance) + num(excess));
    }
  }
  return due;
}

/**
 * কোম্পানির বাকিসহ তালিকা — due_balance/deleted_at কলাম না থাকলেও
 * ভাঙে না (ledger-ভিত্তিক আনুমানিক হিসাব + সতর্কবার্তা)। আসল অন্য
 * এরর হলে throw — পেজ নিজের অংশে সতর্কতা দেখাবে।
 */
export async function fetchCompaniesWithDue(
  businessIds: string[] | null | undefined,
): Promise<CompaniesWithDueResult> {
  const ids = idList(businessIds || []);
  if (!ids.length) return { rows: [], estimated: false };
  const full = await supabase.from('companies')
    .select('id, name, phone, business_id, created_at, due_balance, deleted_at')
    .in('business_id', ids);
  if (!full.error) {
    return {
      rows: ((full.data || []) as any[]).filter(r => !r.deleted_at)
        .map(r => ({ ...r, due_balance: Math.round(Number(r.due_balance || 0)) })),
      estimated: false,
    };
  }
  if (!isMissingColumnError(full.error)) throw full.error;

  // কলাম অনুপস্থিত — যতটুকু কলাম আছে ততটুকু নিয়ে ledger থেকে হিসাব।
  const [compRes, ledgerRes] = await Promise.all([
    supabase.from('companies').select('id, name, phone, business_id, created_at').in('business_id', ids),
    supabase.from('depot_company_ledger')
      .select('company_id, entry_type, category, amount, notes')
      .in('business_id', ids),
  ]);
  if (compRes.error) throw compRes.error;
  if (ledgerRes.error) throw ledgerRes.error;
  const dueMap = companyDueFromLedger(ledgerRes.data || []);
  return {
    rows: ((compRes.data || []) as any[]).map(r => ({
      ...r,
      deleted_at: null,
      due_balance: dueMap.get(String(r.id)) || 0,
    })),
    estimated: true,
    warning: 'কোম্পানির বাকি লেজার থেকে আনুমানিক হিসাব করা হয়েছে (companies.due_balance কলাম ডাটাবেজে নেই) — SQL 06 চালালে আসল ব্যালেন্স আসবে।',
  };
}

/**
 * একই query-র একাধিক রূপ চেষ্টা: প্রথম রূপে কলাম/join না থাকলে
 * পরের সরল রূপ। সব ব্যর্থ হলে শেষ আসল এরর throw (নীরব খালি নয়)।
 * usedFallback জানায় সরল রূপে তথ্য কম থাকতে পারে।
 */
export async function queryWithFallbacks<T = any>(
  attempts: (() => PromiseLike<{ data: T | null; error: any }>)[],
): Promise<{ data: T; usedFallback: boolean }> {
  let lastError: any = null;
  for (let i = 0; i < attempts.length; i++) {
    const { data, error } = await attempts[i]();
    if (!error) return { data: (data ?? ([] as unknown as T)), usedFallback: i > 0 };
    lastError = error;
    // কলাম/join-সংক্রান্ত না হলে সরল রূপেও একই এরর আসবে — থামুন।
    if (!isMissingColumnError(error) && !/relationship|foreign key|PGRST200/i.test(String(error?.message || ''))) break;
  }
  throw lastError || new Error('তথ্য লোড করা যায়নি');
}

/**
 * দেনার একটাই নিয়ম — ডিপো ড্যাশবোর্ড ও ক্রয়ের খাতা দুটোই এখান থেকে
 * নেয়, যাতে দুই জায়গার সংখ্যা কখনো আলাদা না হয়।
 * মোট দেনা = সাপ্লায়ার ব্যালেন্স + কোম্পানি ব্যালেন্স + খোলা কেনার বাকি
 * (purchases.due_amount যেটা কোনো পার্টি ব্যালেন্সে ধরা নেই: কোম্পানি-
 * হিসাব নোটের এন্ট্রি বাদ, ব্যালেন্সওয়ালা সাপ্লায়ারের এন্ট্রি বাদ)।
 * মাল গ্রহণের বাকি এই খোলা কেনার বাকিতেই আসে — আগে খাতা শুধু
 * is_depot ক্রয় দেখত ও company_id থাকলে বাদ দিত বলে ওখানে ০ আর
 * ড্যাশবোর্ডে আসল দেনা দেখাত।
 */
export interface PayableTotals {
  supplierDue: number;
  companyDue: number;
  goodsDue: number;
  due: number;
  advance: number;
  warning?: string;
  // যেসব সাপ্লায়ারের ব্যালেন্স শূন্য নয় — তাদের ক্রয়ের বাকি
  // সাপ্লায়ার-ব্যালেন্সেই ধরা, মালের বাকিতে নয়। খাতার এন্ট্রিতে
  // বাকি কোন খাতে ধরা তা দেখাতে লাগে, যাতে এন্ট্রি ও ভাঙন মেলে।
  supplierIdsWithBalance?: string[];
}

export async function fetchPayableTotals(
  businessId: string,
  _allBusinessIds?: string[],
): Promise<PayableTotals> {
  // fix16: কোম্পানির বাকিও শুধু সক্রিয় ব্যবসার — অন্য মোডের নয়।
  const totalsOf = (rows: any[]) => {
    let due = 0; let advance = 0;
    for (const r of rows || []) {
      if (r?.deleted_at) continue;
      const v = Math.round(Number(r?.due_balance || 0));
      if (v > 0) due += v; else if (v < 0) advance += -v;
    }
    return { due, advance };
  };
  const [supRes, comp, purRes] = await Promise.all([
    supabase.from('suppliers').select('id, due_balance, deleted_at').eq('business_id', businessId),
    fetchCompaniesWithDue([businessId]),
    supabase.from('purchases').select('id, supplier_id, due_amount, note')
      .eq('business_id', businessId).is('deleted_at', null).gt('due_amount', 0),
  ]);
  if (supRes.error) throw supRes.error;
  if (purRes.error) throw purRes.error;
  const suppliers = supRes.data || [];
  const supplierTotals = totalsOf(suppliers);
  const companyTotals = totalsOf(comp.rows);
  const supplierIds = new Set(
    suppliers.filter((c: any) => !c.deleted_at && Number(c.due_balance || 0) !== 0).map((c: any) => c.id),
  );
  const goodsDue = (purRes.data || [])
    .filter((x: any) => !String(x.note || '').includes('[কোম্পানি-হিসাব:')
      && (!x.supplier_id || !supplierIds.has(x.supplier_id)))
    .reduce((a: number, x: any) => a + Number(x.due_amount || 0), 0);
  return {
    supplierDue: supplierTotals.due,
    companyDue: companyTotals.due,
    goodsDue,
    due: supplierTotals.due + companyTotals.due + goodsDue,
    advance: supplierTotals.advance + companyTotals.advance,
    warning: comp.warning,
    supplierIdsWithBalance: Array.from(supplierIds),
  };
}

// ---------------------------------------------------------------------------
// পার্টির নাম মেলানো (fix round 7)
//
// purchases.supplier_id / company_id লাইভ ডাটাবেজে plain uuid —
// suppliers/companies টেবিলের সঙ্গে foreign key নেই। তাই PostgREST-এর
// embed join (suppliers(name), companies(name)) "relationship not found"
// এররে পুরো query ফেল করে, আর fallback query নাম ছাড়া আসে বলে খাতায়
// "সাধারণ সাপ্লায়ার", বিস্তারিতে "কোনো তথ্য পাওয়া যায়নি" দেখাত।
// সমাধান: embed নয় — আইডি দিয়ে আলাদা করে নামের ম্যাপ এনে মেলানো।
// আইডি যে টেবিলেই থাকুক (supplier_id-তে কোম্পানির আইডি বা উল্টোটা)
// দুই ম্যাপেই খোঁজা হয়, নোটের কোম্পানি-মার্কারও ধরা হয়।
export interface PartyNameMaps {
  suppliers: Map<string, string>;
  companies: Map<string, string>;
  /**
   * নামের query ব্যর্থ হলে বাংলা সতর্কবার্তা (fix round 8) — error
   * নীরবে গেলা হয় না। আকৃতি আগের মতোই (শুধু ঐচ্ছিক ক্ষেত্র যোগ),
   * তাই পুরনো caller ভাঙে না; যারা পারে তারা warning দেখাবে।
   * throw করা হয় না, কারণ নাম না পেলেও মূল তালিকা/হিসাব চলতে পারে
   * (fallback নাম) — তবে সতর্কতা ছাড়া নয়।
   */
  warning?: string;
}

export function parseCompanyMarker(note: any): { id: string; name: string } | null {
  const m = String(note || '').match(/\[কোম্পানি-হিসাব: id=([^;\]]+)(?:;name=([^;\]]*))?/);
  return m ? { id: m[1].trim(), name: (m[2] || '').trim() } : null;
}

export async function fetchPartyNameMaps(businessIds: string[]): Promise<PartyNameMaps> {
  const ids = idList(businessIds || []);
  const maps: PartyNameMaps = { suppliers: new Map(), companies: new Map() };
  if (!ids.length) return maps;
  const [supRes, compRes] = await Promise.all([
    supabase.from('suppliers').select('id, name').in('business_id', ids),
    supabase.from('companies').select('id, name').in('business_id', ids),
  ]);
  // নামের ম্যাপ আংশিক/পুরো ব্যর্থ হলে পেজ ভাঙবে না (নাম fallback-এ
  // যাবে), কিন্তু error নীরবে গেলা হবে না — warning ফেরত যাবে,
  // caller সতর্কতা দেখাবে (fix round 8)।
  if (supRes.error || compRes.error) {
    console.warn('[db] পার্টির নাম লোড হয়নি', supRes.error || compRes.error);
    maps.warning = 'পার্টির নাম লোড হয়নি — কিছু জায়গায় সাধারণ/অজানা নাম দেখাতে পারে। আবার চেষ্টা করুন।';
  }
  (supRes.data || []).forEach((r: any) => { if (r?.id && r?.name) maps.suppliers.set(String(r.id), String(r.name)); });
  (compRes.data || []).forEach((r: any) => { if (r?.id && r?.name) maps.companies.set(String(r.id), String(r.name)); });
  return maps;
}

/**
 * কাস্টমারের নামের আইডি-ম্যাপ (embed customers(name) নয়)।
 * query ব্যর্থ হলে throw — caller loadError দেখাবে, নীরব নামহীন নয়।
 */
export async function fetchCustomerNameMap(businessId: string): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  if (!businessId) return map;
  const { data, error } = await supabase.from('customers').select('id, name').eq('business_id', businessId);
  if (error) throw error;
  (data || []).forEach((r: any) => { if (r?.id && r?.name) map.set(String(r.id), String(r.name)); });
  return map;
}

/** ক্রয়ের এন্ট্রির পার্টির নাম — embed ছাড়া, সব সম্ভাব্য উৎস থেকে। */
export function purchasePartyName(row: any, maps?: PartyNameMaps | null, fallback = 'সাধারণ সাপ্লায়ার'): string {
  if (!row) return fallback;
  const marker = parseCompanyMarker(row.note);
  const byId = (id: any): string => {
    if (!id || !maps) return '';
    const key = String(id);
    return maps.companies.get(key) || maps.suppliers.get(key) || '';
  };
  return row.companies?.name
    || byId(row.company_id)
    || marker?.name
    || byId(marker?.id)
    || row.suppliers?.name
    || byId(row.supplier_id)
    || row.party_name
    || fallback;
}

/** এন্ট্রিটি নির্বাচিত কোম্পানির কিনা — আইডি, মার্কার, একই নামের
 *  সাপ্লায়ার-রো, বা পণ্যের কোম্পানি (নাম মিলিয়ে) — যেকোনো পথে। */
export function purchaseMatchesCompany(
  row: any,
  company: { id: string; name?: string } | null | undefined,
  maps?: PartyNameMaps | null,
  productCompanyNames?: string[],
): boolean {
  if (!company) return true;
  const marker = parseCompanyMarker(row?.note);
  const ids = [row?.company_id, row?.supplier_id, marker?.id].filter(Boolean).map(String);
  if (ids.includes(String(company.id))) return true;
  const target = normalizeNameKey(company.name);
  if (!target) return false;
  const names = [
    marker?.name,
    row?.companies?.name,
    row?.suppliers?.name,
    row?.party_name,
    ...(maps ? ids.map(id => maps.companies.get(id) || maps.suppliers.get(id)) : []),
    ...(productCompanyNames || []),
  ];
  return names.some(n => n && normalizeNameKey(n) === target);
}
