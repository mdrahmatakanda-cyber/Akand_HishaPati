// ট্রান্সফার ইতিহাসের safe delete / restore — হিসাব উল্টানোসহ।
//
// ডিলার ট্রান্সফার কোনো আলাদা টেবিলে নয়: depot_dealer_ledger-এর
// entry_type='transfer' লাইন (প্রতি পণ্যে একটি) + স্টক কমা +
// ডিলারের due_balance বাড়া (মোট − নগদ)। বেশি নগদ আলাদা
// entry_type='payment' লাইনে অগ্রিম (নোট মিলিয়ে চেনা যায়)।
// ডিপো-টু-ডিপো: depot_transfers + depot_transfer_items, শুধু
// উৎস ডিপোর স্টক কমেছিল (গন্তব্যে বাড়েনি)।
//
// ডিলিট = ঠিক ওই অবদান উল্টে deleted_at বসানো (রিসাইকেল বিন);
// restore = আবার প্রয়োগ করে deleted_at তোলা। অনিশ্চয়তায়
// (আইটেম নেই, ডিলার/পণ্য নেই, ফেরতের হিসাব ভাঙত, স্টক ঋণাত্মক
// হতো) বাংলা কারণসহ বন্ধ — জোর করে নয়। মাঝপথে ব্যর্থ হলে
// প্রয়োগ করা ধাপ ক্ষতিপূরণমূলকভাবে উল্টে আগের অবস্থায় ফেরে।
import { supabase } from './supabase';
import { toMoney, toSignedMoney, toBangla } from './utils';

export const ADVANCE_NOTE = 'ট্রান্সফারে বেশি নগদ — অগ্রিম জমা';

export type DealerLedgerKind = 'transfer' | 'advance' | 'payment' | 'return' | 'adjustment' | 'sale' | 'direct' | 'other';

export function classifyDealerLedgerRow(row: any): DealerLedgerKind {
  const notes = String(row?.notes || '');
  if (row?.entry_type === 'transfer') {
    // ডিপো বিক্রির লেজার row — মূল হিসাব sales দলিলে; আলাদা
    // মুছলে দ্বিগুণ উল্টাত, তাই ট্রান্সফার ইতিহাসে নয়।
    if (/^বিক্রি[\s(]/.test(notes)) return 'sale';
    // কোম্পানি সরাসরি ডেলিভারি — কোম্পানি লেজারেও হিসাব আছে,
    // শুধু ডিলার লাইন মুছলে কোম্পানির দিক মিলত না।
    if (notes.startsWith('কোম্পানি থেকে সরাসরি ডেলিভারি')) return 'direct';
    return 'transfer';
  }
  if (row?.entry_type === 'payment' && notes === ADVANCE_NOTE) return 'advance';
  // fix22 (২১): সাধারণ জমা/ফেরত/সমন্বয় লাইনও detail থেকে মোছা যায় —
  // বাকি (ও ভালো ফেরতে স্টক) উল্টে।
  if (row?.entry_type === 'payment') return 'payment';
  if (row?.entry_type === 'return') return 'return';
  if (row?.entry_type === 'adjustment') return 'adjustment';
  return 'other';
}

const isMissingDeletedAt = (err: any) =>
  /deleted_at/.test(String(err?.message || '')) &&
  (err?.code === 'PGRST204' || err?.code === '42703' || /schema cache|column|does not exist/i.test(String(err?.message || '')));

const SQL_HINT = 'ডাটাবেসে safe delete-এর কলাম (deleted_at) এখনো তৈরি হয়নি — আগে SQL ১১ ও ১২ চালান, তারপর আবার চেষ্টা করুন।';

function throwIfMissingDeletedAt(err: any) {
  if (err && isMissingDeletedAt(err)) throw new Error(SQL_HINT);
}

/* ================= ডিলার ট্রান্সফার লাইন ================= */

// লাইনের due অবদান: transfer = মোট − নগদ; advance = −অগ্রিম।
const dueContribution = (kind: DealerLedgerKind, row: any) =>
  kind === 'advance' ? -toMoney(row.total_amount)
  : kind === 'payment' || kind === 'return' ? -toSignedMoney(row.total_amount)
  : kind === 'adjustment' ? toSignedMoney(row.total_amount)
  : toMoney(row.total_amount) - toMoney(row.paid_amount);

// স্টকে ডিলিটের দিকের বদল: ট্রান্সফার মুছলে স্টক ফেরে (+),
// ভালো ফেরত মুছলে স্টকে ওঠা মাল নামে (−)। ড্যামেজ ফেরতে স্টক ওঠেনি।
const stockDeltaOnDelete = (kind: DealerLedgerKind, row: any) => {
  const qty = Math.max(0, Number(row.quantity || 0));
  if (kind === 'transfer') return qty;
  if (kind === 'return' && !row.is_damaged) return -qty;
  return 0;
};

async function applyDealerLine(row: any, kind: DealerLedgerKind, direction: 'delete' | 'restore') {
  const qty = Math.max(0, Number(row.quantity || 0));
  const productId = row.product_id ? String(row.product_id) : null;
  if ((kind === 'transfer' || (kind === 'return' && !row.is_damaged)) && qty > 0 && !productId) {
    throw new Error('এই এন্ট্রিতে পণ্যের যোগসূত্র নেই — কোন পণ্যের স্টক ফেরত যাবে তা নিশ্চিত নয় বলে বন্ধ রাখা হলো।');
  }
  if (!row.dealer_id) throw new Error('এই এন্ট্রির ডিলার খুঁজে পাওয়া যাচ্ছে না — হিসাব মেলানো ছাড়া বন্ধ রাখা হলো।');

  // ফেরত (return) গার্ড: এই লাইন মুছলে মোট দেওয়া মাল মোট
  // ফেরতের চেয়ে কমে গেলে স্টক/ফেরতের হিসাব ভাঙত।
  if (direction === 'delete' && kind === 'transfer' && productId && qty > 0) {
    const { data: rel, error: relErr } = await supabase.from('depot_dealer_ledger')
      .select('entry_type, quantity, deleted_at')
      .eq('business_id', row.business_id).eq('dealer_id', row.dealer_id)
      .eq('product_id', productId).in('entry_type', ['transfer', 'return']);
    if (relErr) { throwIfMissingDeletedAt(relErr); throw relErr; }
    const live = (rel || []).filter((r: any) => !r.deleted_at);
    const delivered = live.filter((r: any) => r.entry_type === 'transfer')
      .reduce((s: number, r: any) => s + Number(r.quantity || 0), 0);
    const returned = live.filter((r: any) => r.entry_type === 'return')
      .reduce((s: number, r: any) => s + Number(r.quantity || 0), 0);
    if (returned > delivered - qty) {
      throw new Error(`এই পণ্য ডিলারকে মোট ${toBangla(delivered)}টি দেওয়া হয়েছে, ফেরত এসেছে ${toBangla(returned)}টি — এই এন্ট্রি মুছলে দেওয়ার হিসাব ফেরতের চেয়ে কমে যেত, বন্ধ রাখা হলো। আগে ফেরতের এন্ট্রি মেলান।`);
    }
  }

  const { data: dealer, error: dealerErr } = await supabase.from('dealers')
    .select('id, due_balance, deleted_at').eq('id', row.dealer_id).maybeSingle();
  if (dealerErr) throw dealerErr;
  if (!dealer) throw new Error('ডিলার আর পাওয়া যাচ্ছে না — হিসাব মেলানো ছাড়া বন্ধ রাখা হলো।');

  let stockPrev: number | null = null;
  const stockDelta = stockDeltaOnDelete(kind, row) * (direction === 'delete' ? 1 : -1);
  if (stockDelta !== 0 && productId && qty > 0) {
    const { data: prod, error: prodErr } = await supabase.from('products')
      .select('id, name, depot_stock_quantity').eq('id', productId).maybeSingle();
    if (prodErr) throw prodErr;
    if (!prod) throw new Error('এই এন্ট্রির পণ্য আর পাওয়া যাচ্ছে না — স্টক মেলানো ছাড়া বন্ধ রাখা হলো।');
    stockPrev = Number((prod as any).depot_stock_quantity || 0);
    if (stockPrev + stockDelta < 0) {
      throw new Error(`${(prod as any).name || 'পণ্য'}: স্টকে আছে ${toBangla(stockPrev)}টি — ${direction === 'delete' ? 'এই এন্ট্রি মুছলে' : 'পুনরুদ্ধার করলে'} স্টক ঋণাত্মক হয়ে যেত, বন্ধ রাখা হলো।`);
    }
  }

  const duePrev = toSignedMoney((dealer as any).due_balance);
  const contribution = dueContribution(kind, row);
  const dueNext = direction === 'delete' ? duePrev - contribution : duePrev + contribution;
  const now = new Date().toISOString();

  let claimed = false;
  let stockApplied = false;
  let dueApplied = false;
  try {
    // দাবি: শর্তসহ deleted_at বদল — দ্বিগুণ ডিলিট/restore আটকায়।
    const claimQ = supabase.from('depot_dealer_ledger')
      .update({ deleted_at: direction === 'delete' ? now : null }).eq('id', row.id);
    const { data: claimRows, error: claimErr } = direction === 'delete'
      ? await claimQ.is('deleted_at', null).select('id')
      : await claimQ.not('deleted_at', 'is', null).select('id');
    if (claimErr) { throwIfMissingDeletedAt(claimErr); throw claimErr; }
    if (!claimRows?.length) {
      throw new Error(direction === 'delete'
        ? 'এন্ট্রিটি আগেই মোছা হয়েছে — তালিকা রিফ্রেশ করে দেখুন।'
        : 'এন্ট্রিটি আগেই পুনরুদ্ধার হয়েছে — তালিকা রিফ্রেশ করে দেখুন।');
    }
    claimed = true;

    if (stockPrev !== null && productId) {
      const stockNext = stockPrev + stockDelta;
      const { data: upd, error: stockErr } = await supabase.from('products')
        .update({ depot_stock_quantity: stockNext })
        .eq('id', productId).eq('depot_stock_quantity', stockPrev).select('id');
      if (stockErr) throw stockErr;
      if (!upd?.length) throw new Error('পণ্যের স্টক এর মধ্যে বদলে গেছে — আবার চেষ্টা করুন।');
      stockApplied = true;
    }

    if (dueNext !== duePrev) {
      const { data: upd, error: dueErr } = await supabase.from('dealers')
        .update({ due_balance: dueNext })
        .eq('id', row.dealer_id).eq('due_balance', (dealer as any).due_balance).select('id');
      if (dueErr) throw dueErr;
      if (!upd?.length) throw new Error('ডিলারের বাকি এর মধ্যে বদলে গেছে — আবার চেষ্টা করুন।');
      dueApplied = true;
    }
  } catch (err: any) {
    if (dueApplied) await supabase.from('dealers').update({ due_balance: duePrev }).eq('id', row.dealer_id);
    if (stockApplied && stockPrev !== null && productId) {
      await supabase.from('products').update({ depot_stock_quantity: stockPrev }).eq('id', productId);
    }
    if (claimed) {
      await supabase.from('depot_dealer_ledger')
        .update({ deleted_at: direction === 'delete' ? null : row.deleted_at }).eq('id', row.id);
    }
    throw err;
  }
}

async function fetchDealerLine(id: string) {
  const { data: row, error } = await supabase.from('depot_dealer_ledger').select('*').eq('id', id).maybeSingle();
  if (error) { throwIfMissingDeletedAt(error); throw error; }
  if (!row) throw new Error('এন্ট্রিটি আর পাওয়া যাচ্ছে না — তালিকা রিফ্রেশ করে দেখুন।');
  const kind = classifyDealerLedgerRow(row);
  if (kind === 'sale') throw new Error('এটি ডিপো বিক্রির লেজার এন্ট্রি — বিক্রির খাতা থেকে মূল বিক্রি মুছলেই হিসাব উল্টাবে, এখান থেকে আলাদা মোছা যাবে না।');
  if (kind === 'direct') throw new Error('এটি কোম্পানি থেকে সরাসরি ডেলিভারির এন্ট্রি — কোম্পানির লেজারেও এর হিসাব আছে, শুধু এই লাইন মুছলে হিসাব মিলত না বলে বন্ধ রাখা হলো।');
  if (kind === 'other') throw new Error('এই ধরনের লেজার এন্ট্রি সরাসরি মোছা/ফেরানো যাবে না — হিসাব মেলাতে সংশ্লিষ্ট প্রোফাইল থেকে নতুন এন্ট্রি দিন।');
  return { row, kind };
}

export async function deleteDealerTransferLine(id: string) {
  const { row, kind } = await fetchDealerLine(id);
  if (row.deleted_at) throw new Error('এন্ট্রিটি আগেই রিসাইকেল বিনে আছে।');
  await applyDealerLine(row, kind, 'delete');
}

export async function restoreDealerTransferLine(id: string) {
  const { row, kind } = await fetchDealerLine(id);
  if (!row.deleted_at) throw new Error('এন্ট্রিটি আগেই পুনরুদ্ধার হয়েছে — তালিকা রিফ্রেশ করে দেখুন।');
  await applyDealerLine(row, kind, 'restore');
}

/* ================= ডিপো-টু-ডিপো ট্রান্সফার ================= */

async function fetchDepotTransfer(id: string) {
  const { data: row, error } = await supabase.from('depot_transfers').select('*').eq('id', id).maybeSingle();
  if (error) { throwIfMissingDeletedAt(error); throw error; }
  if (!row) throw new Error('ট্রান্সফারটি আর পাওয়া যাচ্ছে না — তালিকা রিফ্রেশ করে দেখুন।');
  const { data: items, error: itemsErr } = await supabase.from('depot_transfer_items')
    .select('*').eq('transfer_id', id);
  if (itemsErr) {
    if (/depot_transfer_items|relation|schema cache|does not exist/i.test(String(itemsErr.message || ''))) {
      throw new Error('এই ট্রান্সফারের আইটেমের তালিকা সেভ হয়নি (depot_transfer_items টেবিল ছিল না) — কোন পণ্য কতটি স্টকে ফেরত যাবে তা জানা নেই বলে বন্ধ রাখা হলো।');
    }
    throw itemsErr;
  }
  if (!items?.length) {
    throw new Error('এই ট্রান্সফারের আইটেমের তালিকা পাওয়া যাচ্ছে না — কোন পণ্য কতটি স্টকে ফেরত যাবে তা জানা নেই বলে বন্ধ রাখা হলো।');
  }
  return { row, items };
}

async function applyDepotTransfer(id: string, direction: 'delete' | 'restore', bizId?: string, ownedBizIds?: string[]) {
  const { row, items } = await fetchDepotTransfer(id);
  if (direction === 'delete') {
    if (row.deleted_at) throw new Error('ট্রান্সফারটি আগেই রিসাইকেল বিনে আছে।');
    if (bizId && String(row.from_depot_id) !== String(bizId)) {
      throw new Error('এটি অন্য ডিপো থেকে পাওয়া ট্রান্সফার — স্টক কমেছিল পাঠানো ডিপোতে, তাই মোছা যাবে শুধু পাঠানো ডিপো থেকে।');
    }
  } else {
    if (!row.deleted_at) throw new Error('ট্রান্সফারটি আগেই পুনরুদ্ধার হয়েছে — তালিকা রিফ্রেশ করে দেখুন।');
    if (ownedBizIds?.length && !ownedBizIds.map(String).includes(String(row.from_depot_id))) {
      throw new Error('এটি অন্য ডিপো থেকে পাওয়া ট্রান্সফার — ফেরানো যাবে শুধু পাঠানো ডিপো থেকে।');
    }
  }

  const qtyByProduct = new Map<string, number>();
  for (const it of items) {
    const qty = Number(it.quantity || 0);
    if (qty <= 0) continue;
    if (!it.product_id) {
      throw new Error(`আইটেম "${it.product_name || 'নাম নেই'}"-এর পণ্যের যোগসূত্র নেই — স্টক মেলানো ছাড়া বন্ধ রাখা হলো।`);
    }
    qtyByProduct.set(String(it.product_id), (qtyByProduct.get(String(it.product_id)) || 0) + qty);
  }
  if (!qtyByProduct.size) throw new Error('এই ট্রান্সফারে পরিমাণসহ কোনো আইটেম নেই — হিসাব মেলানো ছাড়া বন্ধ রাখা হলো।');

  const stockPlan: { productId: string; prev: number; next: number }[] = [];
  for (const [productId, qty] of qtyByProduct) {
    const { data: prod, error: prodErr } = await supabase.from('products')
      .select('id, name, depot_stock_quantity').eq('id', productId).maybeSingle();
    if (prodErr) throw prodErr;
    if (!prod) throw new Error('ট্রান্সফারের একটি পণ্য আর পাওয়া যাচ্ছে না — স্টক মেলানো ছাড়া বন্ধ রাখা হলো।');
    const prev = Number((prod as any).depot_stock_quantity || 0);
    const next = direction === 'delete' ? prev + qty : prev - qty;
    if (next < 0) {
      throw new Error(`${(prod as any).name || 'পণ্য'}: স্টকে আছে ${toBangla(prev)}টি — পুনরুদ্ধার করলে স্টক ঋণাত্মক হয়ে যেত, বন্ধ রাখা হলো।`);
    }
    stockPlan.push({ productId, prev, next });
  }

  const now = new Date().toISOString();
  let claimed = false;
  const appliedStock: { productId: string; prev: number }[] = [];
  try {
    const claimQ = supabase.from('depot_transfers')
      .update({ deleted_at: direction === 'delete' ? now : null }).eq('id', id);
    const { data: claimRows, error: claimErr } = direction === 'delete'
      ? await claimQ.is('deleted_at', null).select('id')
      : await claimQ.not('deleted_at', 'is', null).select('id');
    if (claimErr) { throwIfMissingDeletedAt(claimErr); throw claimErr; }
    if (!claimRows?.length) {
      throw new Error(direction === 'delete'
        ? 'ট্রান্সফারটি আগেই মোছা হয়েছে — তালিকা রিফ্রেশ করে দেখুন।'
        : 'ট্রান্সফারটি আগেই পুনরুদ্ধার হয়েছে — তালিকা রিফ্রেশ করে দেখুন।');
    }
    claimed = true;

    // আইটেমেও deleted_at — কলাম না থাকলে (SQL ১১-এর আগে) বাদ,
    // মূল row-এর deleted_at-ই বিনের জন্য যথেষ্ট।
    const { error: itemsErr } = await supabase.from('depot_transfer_items')
      .update({ deleted_at: direction === 'delete' ? now : null }).eq('transfer_id', id);
    if (itemsErr && !isMissingDeletedAt(itemsErr)) throw itemsErr;

    for (const sp of stockPlan) {
      const { data: upd, error: stockErr } = await supabase.from('products')
        .update({ depot_stock_quantity: sp.next })
        .eq('id', sp.productId).eq('depot_stock_quantity', sp.prev).select('id');
      if (stockErr) throw stockErr;
      if (!upd?.length) throw new Error('পণ্যের স্টক এর মধ্যে বদলে গেছে — আবার চেষ্টা করুন।');
      appliedStock.push({ productId: sp.productId, prev: sp.prev });
    }
  } catch (err: any) {
    for (const sp of appliedStock.reverse()) {
      await supabase.from('products').update({ depot_stock_quantity: sp.prev }).eq('id', sp.productId);
    }
    if (claimed) {
      await supabase.from('depot_transfer_items')
        .update({ deleted_at: direction === 'delete' ? null : now }).eq('transfer_id', id);
      await supabase.from('depot_transfers')
        .update({ deleted_at: direction === 'delete' ? null : row.deleted_at }).eq('id', id);
    }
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
      if (kind === 'sale' || kind === 'other') return;
      const dealer = dealerNameOf(String(r.dealer_id || '')) || 'ডিলার';
      entries.push({
        kind: kind === 'advance' ? 'advance' : kind === 'direct' ? 'direct' : 'dealer',
        id: r.id,
        date: r.entry_date || String(r.created_at || '').split('T')[0],
        rawDate: new Date(r.created_at || r.entry_date || 0).getTime() || 0,
        title: kind === 'advance' ? `${dealer} — বেশি নগদ অগ্রিম` : `${dealer} — মাল ট্রান্সফার`,
        subtitle: String(r.notes || ''),
        total: toMoney(r.total_amount),
        paid: kind === 'advance' ? toMoney(r.total_amount) : toMoney(r.paid_amount),
        blockedReason: kind === 'direct'
          ? 'কোম্পানি সরাসরি ডেলিভারি — কোম্পানির লেজারেও হিসাব আছে বলে এখান থেকে মোছা যাবে না।'
          : undefined,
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

  // কোন ট্রান্সফারের আইটেম আছে — না থাকলে ডিলিট বন্ধের কারণ আগেই দেখানো হয়।
  const itemCount = new Map<string, number>();
  if (transfers.length) {
    const { data: itemRows, error: itemsErr } = await supabase.from('depot_transfer_items')
      .select('transfer_id').in('transfer_id', transfers.map((t: any) => t.id));
    if (!itemsErr) (itemRows || []).forEach((r: any) =>
      itemCount.set(String(r.transfer_id), (itemCount.get(String(r.transfer_id)) || 0) + 1));
  }

  transfers.forEach((t: any) => {
    const isOut = String(t.from_depot_id) === String(bizId);
    const otherId = isOut ? (t.destination_depot_id || t.to_depot_id) : t.from_depot_id;
    const other = depotNameOf(String(otherId || '')) || 'অন্য ডিপো';
    entries.push({
      kind: isOut ? 'depot_out' : 'depot_in',
      id: t.id,
      date: String(t.created_at || '').split('T')[0],
      rawDate: new Date(t.created_at || 0).getTime() || 0,
      title: isOut ? `${other}-তে ডিপো ট্রান্সফার` : `${other} থেকে পাওয়া ট্রান্সফার`,
      subtitle: t.driver_name ? `ড্রাইভার: ${t.driver_name}` : '',
      total: toMoney(t.total_amount),
      paid: 0,
      blockedReason: !isOut
        ? 'অন্য ডিপো থেকে পাওয়া — মোছা যাবে শুধু পাঠানো ডিপো থেকে।'
        : !itemCount.get(String(t.id))
          ? 'আইটেমের তালিকা সেভ হয়নি — স্টক ফেরতের হিসাব জানা নেই বলে মোছা যাবে না।'
          : undefined,
    });
  });

  return entries.sort((a, b) => b.rawDate - a.rawDate).slice(0, 50);
}

/* ================= কোম্পানি লেজার লাইন (fix22, ২১) ================= */
// পাওনা খাত (কমিশন/ভাড়া/বেতন ইত্যাদি) ledger থেকে derived —
// লাইন মুছলেই হিসাব মেলে। পেমেন্টে companies.due_balance
// কমেছিল, মুছলে ফেরে। ড্যামেজ ফেরতে স্টক কমেছিল, মুছলে ফেরে।
// মাল গ্রহণ/সরাসরি ডেলিভারিতে স্টক+ডিলার+কোম্পানি তিন দিকের
// হিসাব — অনিশ্চিত বলে কারণসহ বন্ধ।
const COMPANY_PAWNA_CATEGORIES = new Set([
  'ton_commission', 'fixed_commission', 'rent', 'depot_rent',
  'loading', 'manager_salary', 'commission',
]);

export function companyLedgerCategory(row: any): string {
  if (row?.category) return String(row.category);
  if (row?.entry_type === 'commission') return 'ton_commission';
  return String(row?.entry_type || '');
}

async function applyCompanyLine(id: string, direction: 'delete' | 'restore') {
  const { data: row, error } = await supabase.from('depot_company_ledger')
    .select('*').eq('id', id).maybeSingle();
  if (error) { throwIfMissingDeletedAt(error); throw error; }
  if (!row) throw new Error('এন্ট্রিটি আর পাওয়া যাচ্ছে না — তালিকা রিফ্রেশ করে দেখুন।');
  if (direction === 'delete' && row.deleted_at) throw new Error('এন্ট্রিটি আগেই রিসাইকেল বিনে আছে।');
  if (direction === 'restore' && !row.deleted_at) throw new Error('এন্ট্রিটি আগেই পুনরুদ্ধার হয়েছে — তালিকা রিফ্রেশ করে দেখুন।');

  const cat = companyLedgerCategory(row);
  const amount = toMoney(row.amount);
  const qty = Math.max(0, Number(row.quantity || 0));

  if (cat === 'goods_receipt' || cat === 'direct_delivery' || cat === 'transfer') {
    throw new Error('মাল গ্রহণ/সরাসরি ডেলিভারির এন্ট্রিতে স্টক, ডিলার ও কোম্পানি — তিন দিকের হিসাব জড়িত। শুধু এই লাইন মুছলে হিসাব মিলত না বলে বন্ধ রাখা হলো; সংশ্লিষ্ট প্রোফাইল থেকে সমন্বয় এন্ট্রি দিন।');
  }
  const isPawna = COMPANY_PAWNA_CATEGORIES.has(cat);
  if (!isPawna && cat !== 'payment' && cat !== 'damage_return') {
    throw new Error('এই ধরনের কোম্পানি লেজার এন্ট্রি সরাসরি মোছা/ফেরানো যাবে না — হিসাব মেলাতে কোম্পানির প্রোফাইল থেকে নতুন এন্ট্রি দিন।');
  }
  if (cat === 'damage_return' && qty > 0 && !row.product_id) {
    throw new Error('এই এন্ট্রিতে পণ্যের যোগসূত্র নেই — কোন পণ্যের স্টক ফেরত যাবে তা নিশ্চিত নয় বলে বন্ধ রাখা হলো।');
  }

  // পেমেন্ট: due_balance উল্টানো; ড্যামেজ ফেরত: স্টক উল্টানো।
  let companyPrevDue: number | null = null;
  if (cat === 'payment' && row.company_id) {
    const { data: comp, error: compErr } = await supabase.from('companies')
      .select('id, due_balance').eq('id', row.company_id).maybeSingle();
    if (compErr) throw compErr;
    if (!comp) throw new Error('কোম্পানি আর পাওয়া যাচ্ছে না — হিসাব মেলানো ছাড়া বন্ধ রাখা হলো।');
    companyPrevDue = toSignedMoney((comp as any).due_balance);
  }
  let stockPrev: number | null = null;
  const stockDelta = cat === 'damage_return' ? qty * (direction === 'delete' ? 1 : -1) : 0;
  if (stockDelta !== 0 && row.product_id) {
    const { data: prod, error: prodErr } = await supabase.from('products')
      .select('id, name, depot_stock_quantity').eq('id', row.product_id).maybeSingle();
    if (prodErr) throw prodErr;
    if (!prod) throw new Error('এই এন্ট্রির পণ্য আর পাওয়া যাচ্ছে না — স্টক মেলানো ছাড়া বন্ধ রাখা হলো।');
    stockPrev = Number((prod as any).depot_stock_quantity || 0);
    if (stockPrev + stockDelta < 0) {
      throw new Error(`${(prod as any).name || 'পণ্য'}: স্টকে আছে ${toBangla(stockPrev)}টি — পুনরুদ্ধার করলে স্টক ঋণাত্মক হয়ে যেত, বন্ধ রাখা হলো।`);
    }
  }

  const now = new Date().toISOString();
  let claimed = false;
  let dueApplied = false;
  let stockApplied = false;
  try {
    const claimQ = supabase.from('depot_company_ledger')
      .update({ deleted_at: direction === 'delete' ? now : null }).eq('id', id);
    const { data: claimRows, error: claimErr } = direction === 'delete'
      ? await claimQ.is('deleted_at', null).select('id')
      : await claimQ.not('deleted_at', 'is', null).select('id');
    if (claimErr) { throwIfMissingDeletedAt(claimErr); throw claimErr; }
    if (!claimRows?.length) {
      throw new Error(direction === 'delete'
        ? 'এন্ট্রিটি আগেই মোছা হয়েছে — তালিকা রিফ্রেশ করে দেখুন।'
        : 'এন্ট্রিটি আগেই পুনরুদ্ধার হয়েছে — তালিকা রিফ্রেশ করে দেখুন।');
    }
    claimed = true;

    if (companyPrevDue !== null && row.company_id) {
      const dueNext = direction === 'delete' ? companyPrevDue + amount : companyPrevDue - amount;
      const { data: upd, error: dueErr } = await supabase.from('companies')
        .update({ due_balance: dueNext }).eq('id', row.company_id)
        .eq('due_balance', companyPrevDue).select('id');
      if (dueErr) throw dueErr;
      if (!upd?.length) throw new Error('কোম্পানির বাকি এর মধ্যে বদলে গেছে — আবার চেষ্টা করুন।');
      dueApplied = true;
    }
    if (stockPrev !== null && row.product_id) {
      const { data: upd, error: stockErr } = await supabase.from('products')
        .update({ depot_stock_quantity: stockPrev + stockDelta })
        .eq('id', row.product_id).eq('depot_stock_quantity', stockPrev).select('id');
      if (stockErr) throw stockErr;
      if (!upd?.length) throw new Error('পণ্যের স্টক এর মধ্যে বদলে গেছে — আবার চেষ্টা করুন।');
      stockApplied = true;
    }
  } catch (err: any) {
    if (stockApplied && stockPrev !== null && row.product_id) {
      await supabase.from('products').update({ depot_stock_quantity: stockPrev }).eq('id', row.product_id);
    }
    if (dueApplied && companyPrevDue !== null && row.company_id) {
      await supabase.from('companies').update({ due_balance: companyPrevDue }).eq('id', row.company_id);
    }
    if (claimed) {
      await supabase.from('depot_company_ledger')
        .update({ deleted_at: direction === 'delete' ? null : row.deleted_at }).eq('id', id);
    }
    throw err;
  }
}

export const deleteCompanyLedgerLine = (id: string) => applyCompanyLine(id, 'delete');
export const restoreCompanyLedgerLine = (id: string) => applyCompanyLine(id, 'restore');
