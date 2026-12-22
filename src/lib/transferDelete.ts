// ট্রান্সফার / লেজার লাইনের delete / restore — হিসাব উল্টানোসহ।
//
// Hazrat-এর নিয়ম: মালিকের ডিলিট/পুনরুদ্ধার কোথাও আটকানো যাবে না।
// স্টক ঋণাত্মক হলেও, হিসাব উল্টে গেলেও (ফেরত > দেওয়া), পণ্য/ডিলার/
// কোম্পানি খুঁজে না পেলেও, আইটেম তালিকা না থাকলেও, কোম্পানি সরাসরি
// ডেলিভারি/মাল গ্রহণ/বিক্রির লেজার লাইন হলেও ডিলিট হবে, রিসাইকেল
// বিনে যাবে, ফেরত আনা যাবে। সতর্কতা UI-তে থাকতে পারে, এখানে
// ব্যবসায়িক কারণে throw করে আটকানো নয়।
//
// বাস্তবায়ন: যেখানে হিসাব উল্টানো যায় সেখানে উল্টানো হয় (ঋণাত্মক
// স্টকসহ); যেখানে পণ্য/পক্ষ পাওয়া যায় না সেই অংশ বাদ দিয়ে মূল
// এন্ট্রি soft-delete/restore হয়। সরাসরি ডেলিভারির সঙ্গী লাইন
// (কোম্পানি ↔ ডিলার) ও বিক্রির মূল দলিল মেলানো গেলে সেগুলোও একই
// অবস্থায় যায়, কিন্তু হিসাব একবারই উল্টায় — সঙ্গী আগেই কাঙ্ক্ষিত
// অবস্থায় থাকলে (অন্য পথে ডিলিট/পুনরুদ্ধার হয়ে থাকলে) দ্বিগুণ
// উল্টানো হয় না। আগেই ডিলিট/পুনরুদ্ধার হয়ে থাকলে no-op (throw নয়)।
//
// throw শুধু তখনই, যখন কাজটাই করা যায় না: মূল এন্ট্রি নেই, অথবা
// ডাটাবেস এরর / deleted_at কলামই নেই (SQL চালানো হয়নি)।
import { supabase } from './supabase';
import { toMoney, toSignedMoney } from './utils';

export const ADVANCE_NOTE = 'ট্রান্সফারে বেশি নগদ — অগ্রিম জমা';

export type DealerLedgerKind = 'transfer' | 'advance' | 'payment' | 'return' | 'adjustment' | 'sale' | 'direct' | 'other';

export function classifyDealerLedgerRow(row: any): DealerLedgerKind {
  const notes = String(row?.notes || '');
  if (row?.entry_type === 'transfer') {
    if (/^বিক্রি[\s(]/.test(notes)) return 'sale';
    if (notes.startsWith('কোম্পানি থেকে সরাসরি ডেলিভারি')) return 'direct';
    return 'transfer';
  }
  if (row?.entry_type === 'payment' && notes === ADVANCE_NOTE) return 'advance';
  if (row?.entry_type === 'payment') return 'payment';
  if (row?.entry_type === 'return') return 'return';
  if (row?.entry_type === 'adjustment') return 'adjustment';
  return 'other';
}

type Direction = 'delete' | 'restore';

const isMissingDeletedAt = (err: any) =>
  /deleted_at/.test(String(err?.message || '')) &&
  (err?.code === 'PGRST204' || err?.code === '42703' || /schema cache|column|does not exist/i.test(String(err?.message || '')));

const isMissingColumn = (err: any, column: string) =>
  String(err?.message || '').includes(column) &&
  (err?.code === 'PGRST204' || err?.code === '42703' || /schema cache|column|does not exist/i.test(String(err?.message || '')));

const SQL_HINT = 'ডাটাবেসে safe delete-এর কলাম (deleted_at) এখনো তৈরি হয়নি — আগে SQL ১১ ও ১২ চালান, তারপর আবার চেষ্টা করুন।';

function throwIfMissingDeletedAt(err: any) {
  if (err && isMissingDeletedAt(err)) throw new Error(SQL_HINT);
}

/* ================= সাধারণ সহায়ক ================= */

// শর্তসহ deleted_at বদল (দাবি) — দ্বিগুণ ডিলিট/restore-এ হিসাব
// দুইবার উল্টায় না। আগেই কাঙ্ক্ষিত অবস্থায় থাকলে false (no-op)।
async function claimSoftDelete(table: string, id: string, direction: Direction, now: string): Promise<boolean> {
  const q = supabase.from(table)
    .update({ deleted_at: direction === 'delete' ? now : null }).eq('id', id);
  const { data, error } = direction === 'delete'
    ? await q.is('deleted_at', null).select('id')
    : await q.not('deleted_at', 'is', null).select('id');
  if (error) { throwIfMissingDeletedAt(error); throw error; }
  return Boolean(data?.length);
}

type Undo = () => Promise<void>;
async function runUndos(undos: Undo[]): Promise<void> {
  for (const undo of [...undos].reverse()) {
    try { await undo(); } catch { /* ক্ষতিপূরণ ব্যর্থ হলেও মূল এররটাই যাবে */ }
  }
}

// সংখ্যার কলামে delta যোগ (স্টক/বাকি) — ঋণাত্মক ফলও চলবে।
// রেকর্ড/কলাম না থাকলে সেই অংশ বাদ (false), ডিলিট আটকায় না।
// মাঝখানে মান বদলে গেলে তাজা মান পড়ে আবার চেষ্টা; তবু না মিললে
// শেষ তাজা মানের ওপর delta বসে — মালিকের কাজ আটকানো নয়।
async function adjustNumeric(
  table: string, id: string | null | undefined, column: string, delta: number, roundMoney: boolean,
): Promise<boolean> {
  if (!id || !delta) return false;
  const compute = (prev: number) => roundMoney
    ? toSignedMoney(prev + delta)
    : Math.round((prev + delta) * 1000) / 1000;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const { data: row, error } = await supabase.from(table)
      .select(`id, ${column}`).eq('id', id).maybeSingle();
    if (error) {
      if (isMissingColumn(error, column)) return false;
      throw error;
    }
    if (!row) return false; // পণ্য/পক্ষ নেই — এই অংশ বাদ
    const prevRaw = (row as any)[column];
    const prev = Number(prevRaw || 0);
    const { data: upd, error: updErr } = await supabase.from(table)
      .update({ [column]: compute(prev) }).eq('id', id).eq(column, prevRaw).select('id');
    if (updErr) {
      if (isMissingColumn(updErr, column)) return false;
      throw updErr;
    }
    if (upd?.length) return true;
    // মান এর মধ্যে বদলেছে — তাজা মান নিয়ে আবার
  }
  const { data: row, error } = await supabase.from(table)
    .select(`id, ${column}`).eq('id', id).maybeSingle();
  if (error) {
    if (isMissingColumn(error, column)) return false;
    throw error;
  }
  if (!row) return false;
  const { error: updErr } = await supabase.from(table)
    .update({ [column]: compute(Number((row as any)[column] || 0)) }).eq('id', id);
  if (updErr) {
    if (isMissingColumn(updErr, column)) return false;
    throw updErr;
  }
  return true;
}

const adjustStock = (productId: string | null | undefined, delta: number) =>
  adjustNumeric('products', productId, 'depot_stock_quantity', delta, false);
const adjustDealerDue = (dealerId: string | null | undefined, delta: number) =>
  adjustNumeric('dealers', dealerId, 'due_balance', delta, true);
const adjustCompanyDue = (companyId: string | null | undefined, delta: number) =>
  adjustNumeric('companies', companyId, 'due_balance', delta, true);

// delta প্রয়োগ করে undo তালিকায় রাখা (মাঝপথে DB এরর হলে ফেরত)।
async function applyDelta(
  undos: Undo[],
  apply: (delta: number) => Promise<boolean>,
  delta: number,
): Promise<void> {
  if (!delta) return;
  const applied = await apply(delta);
  if (applied) undos.push(async () => { await apply(-delta); });
}

// সঙ্গী লাইনকে একই অবস্থায় নেওয়া (হিসাব আলাদা করে উল্টানো নয়)।
// ব্যর্থ হলে মূল ডিলিট আটকায় না।
async function markCompanion(
  undos: Undo[], table: string, companion: any, direction: Direction, now: string,
): Promise<void> {
  try {
    const claimed = await claimSoftDelete(table, String(companion.id), direction, now);
    if (claimed) {
      const prev = companion.deleted_at ?? null;
      undos.push(async () => {
        await supabase.from(table).update({ deleted_at: prev }).eq('id', companion.id);
      });
    }
  } catch { /* সঙ্গী চিহ্নিত না হলেও মূল এন্ট্রির ডিলিট/ফেরত হবে */ }
}

interface Companion { row: any; alreadyDesired: boolean }

// প্রার্থীদের মধ্যে যেটি এখনো বদলানো বাকি সেটি আগে; সবই কাঙ্ক্ষিত
// অবস্থায় থাকলে alreadyDesired (হিসাব আগেই উল্টানো হয়েছে ধরে
// দ্বিগুণ উল্টানো বাদ)।
function pickCompanion(candidates: any[], direction: Direction): Companion | null {
  if (!candidates.length) return null;
  const needsChange = candidates.find((r) => direction === 'delete' ? !r.deleted_at : Boolean(r.deleted_at));
  if (needsChange) return { row: needsChange, alreadyDesired: false };
  return { row: candidates[0], alreadyDesired: true };
}

const numEq = (a: any, b: any) => Math.abs(Number(a || 0) - Number(b || 0)) < 0.001;

/* ================= ডিলার লেজার লাইন ================= */

// লাইনের due অবদান: transfer/direct/sale/other = মোট − নগদ;
// advance = −অগ্রিম; payment/return = −মোট; adjustment = মোট (সাইনসহ)।
const dueContribution = (kind: DealerLedgerKind, row: any) =>
  kind === 'advance' ? -toMoney(row.total_amount)
  : kind === 'payment' || kind === 'return' ? -toSignedMoney(row.total_amount)
  : kind === 'adjustment' ? toSignedMoney(row.total_amount)
  : toMoney(row.total_amount) - toMoney(row.paid_amount);

// ডিলিটে স্টকের বদল: ট্রান্সফার/সরাসরি/বিক্রি মুছলে স্টক ফেরে (+),
// ভালো ফেরত মুছলে স্টকে ওঠা মাল নামে (−)। ড্যামেজ ফেরতে স্টক ওঠেনি।
const stockDeltaOnDelete = (kind: DealerLedgerKind, row: any) => {
  const qty = Math.max(0, Number(row.quantity || 0));
  if (kind === 'transfer' || kind === 'direct' || kind === 'sale') return qty;
  if (kind === 'return' && !row.is_damaged) return -qty;
  return 0;
};

// সরাসরি ডেলিভারির কোম্পানি-লেজার সঙ্গী লাইন খোঁজা।
async function findDirectCompanyCompanion(row: any, direction: Direction): Promise<Companion | null> {
  try {
    let q = supabase.from('depot_company_ledger').select('*')
      .eq('dealer_id', row.dealer_id).limit(50);
    if (row.business_id) q = q.eq('business_id', row.business_id);
    if (row.product_id) q = q.eq('product_id', row.product_id);
    const { data, error } = await q;
    if (error) return null;
    const candidates = (data || []).filter((r: any) =>
      (r.category === 'direct_delivery' || r.entry_type === 'direct_delivery')
      && numEq(r.quantity, row.quantity)
      && numEq(r.amount, row.total_amount)
      && (!row.entry_date || !r.entry_date || String(r.entry_date).slice(0, 10) === String(row.entry_date).slice(0, 10)));
    return pickCompanion(candidates, direction);
  } catch { return null; }
}

// বিক্রির মূল দলিল (sales) + আইটেম — রিসিপ্ট নম্বর নোটে থাকে।
async function findSaleCompanion(
  row: any, direction: Direction,
): Promise<{ companion: Companion; stockByProduct: Map<string, number> } | null> {
  try {
    const receipt = String(row.notes || '').match(/^বিক্রি\s*\(([^)]+)\)/)?.[1]?.trim();
    if (!receipt || receipt === 'রিসিপ্ট') return null;
    let q = supabase.from('sales').select('*').eq('receipt_no', receipt).limit(50);
    if (row.business_id) q = q.eq('business_id', row.business_id);
    const { data, error } = await q;
    if (error) return null;
    const candidates = (data || []).filter((s: any) =>
      s.is_depot !== false
      && numEq(s.total_amount, row.total_amount)
      && numEq(s.paid_amount, row.paid_amount)
      && (!s.dealer_id || !row.dealer_id || String(s.dealer_id) === String(row.dealer_id)));
    const companion = pickCompanion(candidates, direction);
    if (!companion) return null;
    const stockByProduct = new Map<string, number>();
    const { data: items, error: itemsErr } = await supabase.from('sale_items')
      .select('product_id, quantity').eq('sale_id', companion.row.id);
    if (!itemsErr) {
      (items || []).forEach((i: any) => {
        if (!i.product_id) return;
        const pid = String(i.product_id);
        stockByProduct.set(pid, (stockByProduct.get(pid) || 0) + Number(i.quantity || 0));
      });
    }
    return { companion, stockByProduct };
  } catch { return null; }
}

async function applyDealerLine(row: any, kind: DealerLedgerKind, direction: Direction): Promise<void> {
  if (direction === 'delete' && row.deleted_at) return; // আগেই বিনে
  if (direction === 'restore' && !row.deleted_at) return; // আগেই ফেরত
  const now = new Date().toISOString();
  const claimed = await claimSoftDelete('depot_dealer_ledger', String(row.id), direction, now);
  if (!claimed) return; // অন্য কেউ এর মধ্যে করে ফেলেছে — দ্বিগুণ নয়

  const undos: Undo[] = [];
  try {
    let companionAlready = false;
    const stockByProduct = new Map<string, number>();
    const sign = direction === 'delete' ? 1 : -1;

    if (kind === 'direct' && row.dealer_id) {
      const companion = await findDirectCompanyCompanion(row, direction);
      if (companion?.alreadyDesired) companionAlready = true;
      else if (companion) await markCompanion(undos, 'depot_company_ledger', companion.row, direction, now);
    }
    if (kind === 'sale') {
      const found = await findSaleCompanion(row, direction);
      if (found?.companion.alreadyDesired) {
        companionAlready = true;
      } else if (found) {
        await markCompanion(undos, 'sales', found.companion.row, direction, now);
        found.stockByProduct.forEach((qty, pid) => stockByProduct.set(pid, sign * qty));
      }
    }
    if (!stockByProduct.size) {
      const delta = stockDeltaOnDelete(kind, row) * sign;
      if (delta && row.product_id) stockByProduct.set(String(row.product_id), delta);
      // পণ্যের যোগসূত্র না থাকলে স্টকের অংশ বাদ — মূল লাইন তবু যাবে/ফিরবে
    }

    if (!companionAlready) {
      for (const [pid, delta] of stockByProduct) {
        await applyDelta(undos, (d) => adjustStock(pid, d), delta);
      }
      const contribution = dueContribution(kind, row);
      await applyDelta(undos, (d) => adjustDealerDue(row.dealer_id, d),
        direction === 'delete' ? -contribution : contribution);
    }
  } catch (err) {
    await runUndos(undos);
    await supabase.from('depot_dealer_ledger')
      .update({ deleted_at: row.deleted_at ?? null }).eq('id', row.id);
    throw err;
  }
}

async function fetchDealerLine(id: string) {
  const { data: row, error } = await supabase.from('depot_dealer_ledger').select('*').eq('id', id).maybeSingle();
  if (error) { throwIfMissingDeletedAt(error); throw error; }
  if (!row) throw new Error('এন্ট্রিটি আর পাওয়া যাচ্ছে না — তালিকা রিফ্রেশ করে দেখুন।');
  return { row, kind: classifyDealerLedgerRow(row) };
}

export async function deleteDealerTransferLine(id: string) {
  const { row, kind } = await fetchDealerLine(id);
  await applyDealerLine(row, kind, 'delete');
}

export async function restoreDealerTransferLine(id: string) {
  const { row, kind } = await fetchDealerLine(id);
  await applyDealerLine(row, kind, 'restore');
}

/* ================= ডিপো-টু-ডিপো ট্রান্সফার ================= */

async function fetchDepotTransfer(id: string) {
  const { data: row, error } = await supabase.from('depot_transfers').select('*').eq('id', id).maybeSingle();
  if (error) { throwIfMissingDeletedAt(error); throw error; }
  if (!row) throw new Error('ট্রান্সফারটি আর পাওয়া যাচ্ছে না — তালিকা রিফ্রেশ করে দেখুন।');
  // আইটেম তালিকা না থাকলেও (টেবিল নেই/সেভ হয়নি) মূল ট্রান্সফার
  // ডিলিট/ফেরত হবে — শুধু স্টকের অংশটা বাদ যাবে।
  let items: any[] = [];
  try {
    const { data, error: itemsErr } = await supabase.from('depot_transfer_items')
      .select('*').eq('transfer_id', id);
    if (!itemsErr) items = data || [];
  } catch { items = []; }
  return { row, items };
}

async function applyDepotTransfer(
  id: string, direction: Direction, _bizId?: string, _ownedBizIds?: string[],
): Promise<void> {
  // পাঠানো/পাওয়া — যেকোনো ডিপো থেকেই মালিক মুছতে/ফেরাতে পারবেন;
  // স্টক উল্টায় আইটেমের পণ্যে (উৎস ডিপোর স্টকই কমেছিল)।
  const { row, items } = await fetchDepotTransfer(id);
  if (direction === 'delete' && row.deleted_at) return;
  if (direction === 'restore' && !row.deleted_at) return;
  const now = new Date().toISOString();
  const claimed = await claimSoftDelete('depot_transfers', id, direction, now);
  if (!claimed) return;

  const undos: Undo[] = [];
  try {
    // আইটেমেও deleted_at — কলাম/টেবিল না থাকলে বাদ, মূল row-ই যথেষ্ট।
    try {
      await supabase.from('depot_transfer_items')
        .update({ deleted_at: direction === 'delete' ? now : null }).eq('transfer_id', id);
    } catch { /* আইটেম চিহ্নিত না হলেও মূল ট্রান্সফার যাবে/ফিরবে */ }

    const qtyByProduct = new Map<string, number>();
    for (const it of items) {
      const qty = Number(it.quantity || 0);
      if (qty <= 0 || !it.product_id) continue; // যোগসূত্রহীন আইটেম বাদ
      const pid = String(it.product_id);
      qtyByProduct.set(pid, (qtyByProduct.get(pid) || 0) + qty);
    }
    const sign = direction === 'delete' ? 1 : -1;
    for (const [pid, qty] of qtyByProduct) {
      await applyDelta(undos, (d) => adjustStock(pid, d), sign * qty);
    }
  } catch (err) {
    await runUndos(undos);
    try {
      await supabase.from('depot_transfer_items')
        .update({ deleted_at: direction === 'delete' ? null : now }).eq('transfer_id', id);
    } catch { /* মূল row ফেরানোই আসল */ }
    await supabase.from('depot_transfers')
      .update({ deleted_at: row.deleted_at ?? null }).eq('id', id);
    throw err;
  }
}

export const deleteDepotTransfer = (id: string, bizId: string) => applyDepotTransfer(id, 'delete', bizId);
export const restoreDepotTransfer = (id: string, ownedBizIds?: string[]) => applyDepotTransfer(id, 'restore', undefined, ownedBizIds);

/* ================= ইতিহাস তালিকা ================= */

export interface TransferHistoryEntry {
  kind: 'dealer' | 'advance' | 'depot_out' | 'depot_in' | 'direct';
  id: string;
  date: string;
  rawDate: number;
  title: string;
  subtitle: string;
  total: number;
  paid: number;
  blockedReason?: string;
}

export async function fetchTransferHistory(
  bizId: string,
  dealerNameOf: (id: string) => string,
  depotNameOf: (id: string) => string,
): Promise<TransferHistoryEntry[]> {
  const entries: TransferHistoryEntry[] = [];

  const ledgerRes = await supabase.from('depot_dealer_ledger').select('*')
    .eq('business_id', bizId).in('entry_type', ['transfer', 'payment'])
    .order('entry_date', { ascending: false }).order('created_at', { ascending: false })
    .limit(100);
  if (ledgerRes.error) { throwIfMissingDeletedAt(ledgerRes.error); throw ledgerRes.error; }
  (ledgerRes.data || [])
    .filter((r: any) => !r.deleted_at)
    .forEach((r: any) => {
      const kind = classifyDealerLedgerRow(r);
      const dealer = dealerNameOf(String(r.dealer_id || '')) || 'ডিলার';
      entries.push({
        kind: kind === 'advance' ? 'advance' : kind === 'direct' ? 'direct' : 'dealer',
        id: r.id,
        date: r.entry_date || String(r.created_at || '').split('T')[0],
        rawDate: new Date(r.created_at || r.entry_date || 0).getTime() || 0,
        title: kind === 'advance' ? `${dealer} — বেশি নগদ অগ্রিম`
          : kind === 'direct' ? `${dealer} — কোম্পানি সরাসরি ডেলিভারি`
          : kind === 'sale' ? `${dealer} — বিক্রি`
          : kind === 'payment' ? `${dealer} — জমা`
          : `${dealer} — মাল ট্রান্সফার`,
        subtitle: String(r.notes || ''),
        total: toMoney(r.total_amount),
        paid: kind === 'advance' ? toMoney(r.total_amount) : toMoney(r.paid_amount),
        // blockedReason আর বসে না — সব এন্ট্রিই মোছা যায়
      });
    });

  // ডিপো-টু-ডিপো: destination/to কলাম না থাকলে সরল রূপে fallback।
  const attempts = [
    () => supabase.from('depot_transfers').select('*')
      .or(`from_depot_id.eq.${bizId},destination_depot_id.eq.${bizId},to_depot_id.eq.${bizId}`)
      .order('created_at', { ascending: false }).limit(50),
    () => supabase.from('depot_transfers').select('*')
      .or(`from_depot_id.eq.${bizId},to_depot_id.eq.${bizId}`)
      .order('created_at', { ascending: false }).limit(50),
    () => supabase.from('depot_transfers').select('*')
      .eq('from_depot_id', bizId).order('created_at', { ascending: false }).limit(50),
  ];
  let transfers: any[] = [];
  let lastErr: any = null;
  for (const attempt of attempts) {
    const { data, error } = await attempt();
    if (!error) { transfers = data || []; lastErr = null; break; }
    lastErr = error;
    if (!/does not exist|schema cache/i.test(String(error.message || ''))) break;
  }
  if (lastErr) throw lastErr;
  transfers = transfers.filter((t: any) => !t.deleted_at);

  transfers.forEach((t: any) => {
    const isOut = String(t.from_depot_id) === String(bizId);
    const otherId = isOut ? (t.destination_depot_id || t.to_depot_id) : t.from_depot_id;
    const other = depotNameOf(String(otherId || '')) || 'অন্য ডিপো';
    entries.push({
      // পাওয়া ট্রান্সফারও একই delete পথে যায় — caller 'depot_out'
      // দেখেই depot transfer ডিলিট ডাকে, তাই kind একই রাখা হলো।
      kind: 'depot_out',
      id: t.id,
      date: String(t.created_at || '').split('T')[0],
      rawDate: new Date(t.created_at || 0).getTime() || 0,
      title: isOut ? `${other}-তে ডিপো ট্রান্সফার` : `${other} থেকে পাওয়া ট্রান্সফার`,
      subtitle: t.driver_name ? `ড্রাইভার: ${t.driver_name}` : '',
      total: toMoney(t.total_amount),
      paid: 0,
    });
  });

  return entries.sort((a, b) => b.rawDate - a.rawDate).slice(0, 50);
}

/* ================= কোম্পানি লেজার লাইন ================= */
// পাওনা খাত (কমিশন/ভাড়া/বেতন ইত্যাদি) ledger থেকে derived —
// লাইন মুছলেই হিসাব মেলে। পেমেন্টে companies.due_balance
// কমেছিল, মুছলে ফেরে। ড্যামেজ ফেরত/সরাসরি ডেলিভারিতে স্টক
// কমেছিল, মুছলে ফেরে (ঋণাত্মক হলেও ফেরত আনা যায়)। মাল গ্রহণে
// বাকি বেড়েছিল অগ্রিম+অতিরিক্ত অংশে (নোটে লেখা), মুছলে সেই
// অংশ নামে; পাওনা offset-এর অংশ derived বলে লাইন মুছলেই মেলে।
// সরাসরি ডেলিভারির ডিলার-লেজার সঙ্গী লাইনও একই অবস্থায় যায়।
export function companyLedgerCategory(row: any): string {
  if (row?.category) return String(row.category);
  if (row?.entry_type === 'commission') return 'ton_commission';
  return String(row?.entry_type || '');
}

// মাল গ্রহণের নোট থেকে অগ্রিম + অতিরিক্ত বাকি (due_balance-এ
// যোগ হয়েছিল এই দুই অংশই; পাওনা অংশ amount-এ derived)।
function goodsReceiptDuePart(row: any): number {
  const notes = String(row?.notes || '');
  const num = (m: RegExpMatchArray | null) =>
    (m ? Math.round(Number(m[1].replace(/,/g, '')) || 0) : 0);
  return num(notes.match(/অগ্রিম থেকে ৳\s*([0-9][0-9,]*)/))
    + num(notes.match(/অতিরিক্ত বাকি ৳\s*([0-9][0-9,]*)/));
}

// সরাসরি ডেলিভারির ডিলার-লেজার সঙ্গী লাইন খোঁজা।
async function findDirectDealerCompanion(row: any, direction: Direction): Promise<Companion | null> {
  try {
    if (!row.dealer_id) return null;
    let q = supabase.from('depot_dealer_ledger').select('*')
      .eq('dealer_id', row.dealer_id).eq('entry_type', 'transfer').limit(50);
    if (row.business_id) q = q.eq('business_id', row.business_id);
    if (row.product_id) q = q.eq('product_id', row.product_id);
    const { data, error } = await q;
    if (error) return null;
    const candidates = (data || []).filter((r: any) =>
      String(r.notes || '').startsWith('কোম্পানি থেকে সরাসরি ডেলিভারি')
      && numEq(r.quantity, row.quantity)
      && numEq(r.total_amount, row.amount)
      && (!row.entry_date || !r.entry_date || String(r.entry_date).slice(0, 10) === String(row.entry_date).slice(0, 10)));
    return pickCompanion(candidates, direction);
  } catch { return null; }
}

async function applyCompanyLine(id: string, direction: Direction): Promise<void> {
  const { data: row, error } = await supabase.from('depot_company_ledger')
    .select('*').eq('id', id).maybeSingle();
  if (error) { throwIfMissingDeletedAt(error); throw error; }
  if (!row) throw new Error('এন্ট্রিটি আর পাওয়া যাচ্ছে না — তালিকা রিফ্রেশ করে দেখুন।');
  if (direction === 'delete' && row.deleted_at) return;
  if (direction === 'restore' && !row.deleted_at) return;

  const cat = companyLedgerCategory(row);
  const amount = toMoney(row.amount);
  const qty = Math.max(0, Number(row.quantity || 0));
  const sign = direction === 'delete' ? 1 : -1;

  const now = new Date().toISOString();
  const claimed = await claimSoftDelete('depot_company_ledger', id, direction, now);
  if (!claimed) return;

  const undos: Undo[] = [];
  try {
    let companionAlready = false;
    if (cat === 'direct_delivery' || cat === 'transfer') {
      const companion = await findDirectDealerCompanion(row, direction);
      if (companion?.alreadyDesired) companionAlready = true;
      else if (companion) await markCompanion(undos, 'depot_dealer_ledger', companion.row, direction, now);
    }

    if (!companionAlready) {
      // স্টক: ড্যামেজ ফেরত/সরাসরি ডেলিভারিতে কমেছিল
      if ((cat === 'damage_return' || cat === 'direct_delivery' || cat === 'transfer') && qty > 0) {
        await applyDelta(undos, (d) => adjustStock(row.product_id, d), sign * qty);
      }
      // ডিলারের বাকি: সরাসরি ডেলিভারিতে মোট মূল্যে বেড়েছিল
      if ((cat === 'direct_delivery' || cat === 'transfer') && row.dealer_id) {
        await applyDelta(undos, (d) => adjustDealerDue(row.dealer_id, d), -sign * amount);
      }
      // কোম্পানির বাকি: পেমেন্টে কমেছিল, মাল গ্রহণে বেড়েছিল
      if (cat === 'payment') {
        await applyDelta(undos, (d) => adjustCompanyDue(row.company_id, d), sign * amount);
      } else if (cat === 'goods_receipt') {
        await applyDelta(undos, (d) => adjustCompanyDue(row.company_id, d),
          -sign * goodsReceiptDuePart(row));
      }
      // পাওনা খাত ও অন্যান্য: derived/অজানা — লাইনটাই যাবে/ফিরবে
    }
  } catch (err) {
    await runUndos(undos);
    await supabase.from('depot_company_ledger')
      .update({ deleted_at: row.deleted_at ?? null }).eq('id', id);
    throw err;
  }
}

export const deleteCompanyLedgerLine = (id: string) => applyCompanyLine(id, 'delete');
export const restoreCompanyLedgerLine = (id: string) => applyCompanyLine(id, 'restore');
