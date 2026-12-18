
// ব্যবহারকারীর জন্য বাংলা এরর বার্তা: ডাটাবেজ/নেটওয়ার্কের ইংরেজি
// কারিগরি এরর (column ... does not exist, RLS, JWT ইত্যাদি) সরাসরি
// দেখানো হবে না — বাংলায় কারণ ও করণীয়। ইতিমধ্যে বাংলা বার্তা হলে
// অপরিবর্তিত থাকে। মূল এরর console-এ রাখা কলারের দায়িত্ব।
export function friendlyErrorMessage(raw: unknown, fallback = 'কাজটি করা যায়নি — আবার চেষ্টা করুন।'): string {
  const msg = String((raw as any)?.message || raw || '').trim();
  if (!msg) return fallback;
  if (/column .* does not exist|relation .* does not exist|schema cache|Could not find the .* column/i.test(msg)) {
    return 'ডাটাবেজে দরকারি তথ্যের ঘর এখনো তৈরি হয়নি — সর্বশেষ SQL চালানো হয়েছে কিনা দেখুন, তারপর আবার চেষ্টা করুন।';
  }
  if (/row-level security|permission denied|not authorized|JWT|invalid.*token|session.*expired/i.test(msg)) {
    return 'এই কাজের অনুমতি নেই বা লগইনের মেয়াদ শেষ — আবার লগইন করে চেষ্টা করুন।';
  }
  if (/Failed to fetch|NetworkError|network|timeout|timed out/i.test(msg)) {
    return 'ইন্টারনেট সংযোগে সমস্যা — সংযোগ ঠিক করে আবার চেষ্টা করুন।';
  }
  if (/duplicate key|unique constraint|already exists/i.test(msg)) {
    return 'এই তথ্য আগেই আছে — ডুপ্লিকেট করা যাবে না।';
  }
  if (/violates.*constraint|foreign key|check constraint/i.test(msg)) {
    return 'তথ্যের মধ্যে অমিল আছে — মানগুলো যাচাই করে আবার চেষ্টা করুন।';
  }
  if (/insufficient.*stock|stock.*insufficient/i.test(msg)) {
    return 'স্টকে যথেষ্ট মাল নেই।';
  }
  if (/invalid login credentials/i.test(msg)) return 'ইমেইল বা পাসওয়ার্ড ঠিক নয়।';
  if (/user already registered/i.test(msg)) return 'এই ইমেইলে আগেই অ্যাকাউন্ট আছে — লগইন করুন।';
  if (/password should be/i.test(msg)) return 'পাসওয়ার্ড আরও শক্তিশালী দিন (কমপক্ষে ৬ অক্ষর)।';
  // বাংলা অক্ষর থাকলে বার্তাটি ইতিমধ্যে ব্যবহারকারীর জন্য — হুবহু রাখা।
  if (/[\u0980-\u09FF]/.test(msg)) return msg;
  return fallback;
}

export function toBangla(num: number | string): string {
  const bnDigits = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  return num.toString().replace(/\d/g, (d) => bnDigits[parseInt(d, 10)]);
}

// Step 2 — MONEY: সব টাকার অঙ্ক পূর্ণ টাকায় (integer taka) গোল করা হয়, যাতে
// ভগ্নাংশের পয়সা (float dust, যেমন 100.0000001) ডাটাবেজে না যায়। পয়সায়
// রূপান্তর (paisa-integer migration) এর আওতার বাইরে — সেটা Hazrat-এর সিদ্ধান্তের বিষয়।
// toMoney: NaN / Infinity / null / undefined হলে 0 ফেরায়; ঋণাত্মক অঙ্ক 0-তে ক্ল্যাম্প করে।
export function toMoney(n: number | string | null | undefined): number {
  const v = Number(n);
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.round(v));
}

// সাইনসহ ব্যালেন্স (ধাপ ১, C-4): ধনাত্মক = বাকি, ঋণাত্মক = অগ্রিম।
// ব্যালেন্স/বাকি পড়া-লেখায় সবসময় এটা — toMoney শুধু টাকার অঙ্কের জন্য,
// ব্যালেন্সে ব্যবহার করলে অগ্রিম নীরবে মুছে যায়।
export function toSignedMoney(n: number | string | null | undefined): number {
  const v = Number(n);
  if (!Number.isFinite(v)) return 0;
  return Math.round(v);
}

// ইনপুট যাচাই (M-22): ঋণাত্মক/ভগ্নাংশ টাকা বা পরিমাণ সেভ হবে না —
// নীরবে গোল/ক্ল্যাম্প না করে স্পষ্ট এরর। খালি ঘর = 0 (আবশ্যক কিনা
// কলার ঠিক করবে)। ঠিক থাকলে null, ভুল হলে বাংলা এরর বার্তা।
export function moneyInputError(raw: string | number | null | undefined, label = 'টাকার পরিমাণ'): string | null {
  if (raw === '' || raw === null || raw === undefined) return null;
  const v = Number(raw);
  if (!Number.isFinite(v)) return `${label} সঠিক সংখ্যায় দিন`;
  if (v < 0) return `${label} ঋণাত্মক হতে পারবে না`;
  if (!Number.isInteger(v)) return `${label} পূর্ণ টাকায় দিন (ভগ্নাংশ চলবে না)`;
  return null;
}
export function qtyInputError(raw: string | number | null | undefined, label = 'পরিমাণ'): string | null {
  if (raw === '' || raw === null || raw === undefined) return null;
  const v = Number(raw);
  if (!Number.isFinite(v)) return `${label} সঠিক সংখ্যায় দিন`;
  if (v < 0) return `${label} ঋণাত্মক হতে পারবে না`;
  if (!Number.isInteger(v)) return `${label} পূর্ণ সংখ্যায় দিন (ভগ্নাংশ চলবে না)`;
  return null;
}

// পেমেন্ট মাধ্যম — ইঞ্জিনের সিলেকশন ও খাতার লেবেল একই তালিকা থেকে আসে,
// যাতে RPC-তে যাওয়া মান আর খাতায় দেখানো নাম কখনো না মেলে এমন না হয়।
// শুধু 'cash'-ই আগে কোডে প্রমাণিত ছিল; bkash/nagad/bank নতুন মান —
// create_sale / create_purchase RPC এগুলো গ্রহণ করে কি না, তা যাচাই হয়নি (RPC সোর্স রিপোতে নেই)।
export const PAYMENT_METHODS = [
  { value: 'cash', label: 'নগদ ক্যাশ (হাতে টাকা)' },
  { value: 'bkash', label: 'বিকাশ' },
  { value: 'nagad', label: 'নগদ (Nagad অ্যাপ)' },
  { value: 'bank', label: 'ব্যাংক' },
];

export function paymentMethodLabel(v: string | null | undefined): string {
  return PAYMENT_METHODS.find(m => m.value === v)?.label || 'বাকি';
}

// টাকা: হাজার-বিভাজক (কমা) + বাংলা অঙ্ক — যেমন 15000 → "১৫,০০০"।
// toMoney (পূর্ণ টাকায় গোল) ও toBangla পুনঃব্যবহার করে; নতুন করে লেখা হয়নি।
export function formatMoney(n: number | string | null | undefined): string {
  // ধাপ ২: ঋণাত্মক ব্যালেন্স (অগ্রিম) মাইনাসসহ — আগে toMoney দিয়ে ০ হয়ে যেত।
  const v = toSignedMoney(n);
  return `${v < 0 ? '-' : ''}${toBangla(Math.abs(v).toLocaleString('en-US'))}`;
}

// ফোন নম্বর দেখানো: +৮৮ একবারই (আগে +880 থাকলে দ্বিগুণ হতো)।
export function formatPhoneBn(raw: string | null | undefined): string {
  let digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return 'নম্বর দেওয়া হয়নি';
  if (digits.startsWith('880')) digits = digits.slice(2);
  else if (digits.startsWith('88') && digits.length > 11) digits = digits.slice(2);
  if (!digits.startsWith('0')) digits = '0' + digits;
  return `+৮৮${toBangla(digits)}`;
}

// ব্যবসার নামের শেষে থাকা "—1" / "-1" জাতীয় ডুপ্লিকেট-সাফিক্স দেখানোতে বাদ।
export function cleanBusinessName(name: string | null | undefined): string {
  return String(name || '').replace(/\s*[—–-]\s*\d+\s*$/, '').trim() || String(name || '');
}

// কোম্পানি লেজারের কাঁচা ইংরেজি key -> বাংলা লেবেল (সব জায়গায় একই)।
export const LEDGER_CATEGORY_LABELS: Record<string, string> = {
  ton_commission: 'টন কমিশন',
  fixed_commission: 'ফিক্সড কমিশন',
  commission: 'কমিশন',
  rent: 'ভাড়া',
  depot_rent: 'ডিপো ভাড়া',
  warehouse_rent: 'গুদাম ভাড়া',
  loading: 'লোডিং',
  loading_unloading: 'লোডিং-আনলোডিং',
  manager_salary: 'ম্যানেজার বেতন',
  damage_return: 'ড্যামেজ ফেরত',
  delivery: 'ডেলিভারি (মাল পাঠানো)',
  payment: 'পেমেন্ট',
  goods_receipt: 'মাল গ্রহণ',
  bonus: 'বোনাস',
  transport: 'পরিবহন',
  other: 'অন্যান্য',
};
export function ledgerCategoryLabel(v: string | null | undefined): string {
  if (!v) return 'অন্যান্য';
  return LEDGER_CATEGORY_LABELS[v] || v;
}

// বাংলা তারিখ — যেমন "১০ নভেম্বর ২০২৬"। অবৈধ তারিখ হলে মূল মানটাই ফেরায়
// (RecycleBinPage-এর স্থানীয় formatDate-এর মতো ফলব্যাক)।
const BN_MONTHS = ['জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'];
export function formatDate(val: string | number | Date): string {
  const d = val instanceof Date ? val : new Date(val);
  if (isNaN(d.getTime())) return String(val);
  return `${toBangla(d.getDate())} ${BN_MONTHS[d.getMonth()]} ${toBangla(d.getFullYear())}`;
}

// পরিমাণ: অন্তত ১, পূর্ণ সংখ্যা (স্টক/কার্ট লাইনে ০ বা ভগ্নাংশ চলে না)।
export function clampQty(n: number | string | null | undefined): number {
  const v = Number(n);
  if (!Number.isFinite(v)) return 1;
  return Math.max(1, Math.floor(v));
}

// ডিসকাউন্ট কখনো সাবটোটালের বেশি হতে পারবে না।
export function clampDiscount(discount: number | string | null | undefined, subtotal: number | string | null | undefined): number {
  return Math.min(toMoney(discount), toMoney(subtotal));
}

export function numberToWordsBn(amount: number): string {
  if (amount === 0) return 'শূন্য টাকা মাত্র';
  const words: { [key: number]: string } = {
    0: '', 1: 'এক', 2: 'দুই', 3: 'তিন', 4: 'চার', 5: 'পাঁচ', 6: 'ছয়', 7: 'সাত', 8: 'আট', 9: 'নয়',
    10: 'দশ', 11: 'এগারো', 12: 'বারো', 13: 'তেরো', 14: 'চৌদ্দ', 15: 'পনেরো', 16: 'ষোল', 17: 'সতেরো', 18: 'আঠারো', 19: 'উনিশ',
    20: 'বিশ', 21: 'একুশ', 22: 'বাইশ', 23: 'তেইশ', 24: 'চব্বিশ', 25: 'পঁচিশ', 26: 'ছাব্বিশ', 27: 'সাতাশ', 28: 'আটাশ', 29: 'উনত্রিশ',
    30: 'ত্রিশ', 31: 'একত্রিশ', 32: 'বত্রিশ', 33: 'তেত্রিশ', 34: 'চৌত্রিশ', 35: 'পঁয়ত্রিশ', 36: 'ছত্রিশ', 37: 'সাঁইত্রিশ', 38: 'আটত্রিশ', 39: 'উনচল্লিশ',
    40: 'চল্লিশ', 41: 'একচল্লিশ', 42: 'বিয়াল্লিশ', 43: 'তেতাল্লিশ', 44: 'চুয়াল্লিশ', 45: 'পঁয়তাল্লিশ', 46: 'ছেচল্লিশ', 47: 'সাতচল্লিশ', 48: 'আটচল্লিশ', 49: 'উনপঞ্চাশ',
    50: 'পঞ্চাশ', 51: 'একান্ন', 52: 'বায়ান্ন', 53: 'তিপ্পান্ন', 54: 'চুয়ান্ন', 55: 'পঞ্চান্ন', 56: 'ছাপ্পান্ন', 57: 'সাতান্ন', 58: 'আটান্ন', 59: 'উনষাট',
    60: 'ষাট', 61: 'একষট্টি', 62: 'বাষট্টি', 63: 'তেষট্টি', 64: 'চৌষট্টি', 65: 'পঁয়ষট্টি', 66: 'ছেষট্টি', 67: 'সাতষট্টি', 68: 'আটষট্টি', 69: 'উনসত্তর',
    70: 'সত্তর', 71: 'একাত্তর', 72: 'বাহাত্তর', 73: 'তিয়াত্তর', 74: 'চুয়াত্তর', 75: 'পঁচাত্তর', 76: 'ছিয়াত্তর', 77: 'সাতাত্তর', 78: 'আটাত্তর', 79: 'উনআশি',
    80: 'আশি', 81: 'একাশি', 82: 'বিরাশি', 83: 'তিরাশি', 84: 'চুরাশি', 85: 'পঁচাশি', 86: 'ছিয়াশি', 87: 'সাতাশি', 88: 'আটাশি', 89: 'উননব্বই',
    90: 'নব্বই', 91: 'একানব্বই', 92: 'বিরানব্বই', 93: 'তিরানব্বই', 94: 'চুরানব্বই', 95: 'পঁচানব্বই', 96: 'ছিয়ানব্বই', 97: 'সাতানব্বই', 98: 'আটানব্বই', 99: 'নিরানব্বই'
  };
  const convert = (num: number): string => {
    if (num === 0) return '';
    let str = '';
    if (num >= 10000000) { str += convert(Math.floor(num / 10000000)) + ' কোটি '; num %= 10000000; }
    if (num >= 100000) { str += convert(Math.floor(num / 100000)) + ' লক্ষ '; num %= 100000; }
    if (num >= 1000) { str += convert(Math.floor(num / 1000)) + ' হাজার '; num %= 1000; }
    if (num >= 100) { str += words[Math.floor(num / 100)] + ' শত '; num %= 100; }
    if (num > 0) { str += words[num] + ' '; }
    return str;
  };
  return convert(amount).trim() + ' টাকা মাত্র';
}
// WhatsApp নম্বর স্বাভাবিকীকরণ (শেয়ার্ড): 017... → 88017..., +880... → 880...,
// 10-অঙ্কের 1... → 8801...; ব্যবহারযোগ্য না হলে null। wa.me লিংকে ব্যবহার হয়।
export function normalizeWaNumber(raw: string | null | undefined): string | null {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return null;
  if (digits.startsWith('880')) return digits;
  if (digits.startsWith('0')) return '880' + digits.slice(1);
  if (digits.length === 10 && digits.startsWith('1')) return '880' + digits;
  return digits.length >= 11 ? digits : null;
}

// =====================================================================
// ধাপ ৩ — সংখ্যার মিল: একটাই সংজ্ঞা সব জায়গায়
// =====================================================================
// স্টক মূল্য, বাকি/অগ্রিম, লাভ ও তারিখ-পরিধির সংজ্ঞা এখানেই একবার —
// ড্যাশবোর্ড/স্টক পেজ/কোম্পানি/রিপোর্ট/খাতা সবাই এগুলোই ব্যবহার করবে,
// যাতে একই সংখ্যা পেজভেদে আলাদা না হয়।

/** স্টক মূল্য: মোডের স্টক কলাম × ক্রয়মূল্য (purchase_price)।
 *  ইনপুট হতে হবে dedupeProducts-এর পরের canonical তালিকা (একই
 *  প্রোডাক্ট দুই ব্যবসায় থাকলে স্টক যোগ, দাম canonical row-র) —
 *  কাঁচা row যোগ করলে ডুপ্লিকেট row-র আলাদা দামে মোট বদলে যেত
 *  (ড্যাশবোর্ড -১,৩৩,২০০ বনাম স্টক পেজ ১,০০,৫০০ গরমিলের মূল কারণ)।
 *  ঋণাত্মক স্টক সৎভাবে ঋণাত্মক মূল্যই দেয় — লুকানো/clamp নয়। */
export function stockValueOf(
  products: { stock_quantity?: number | string | null; depot_stock_quantity?: number | string | null; purchase_price?: number | string | null }[],
  mode: 'shop' | 'depot',
): number {
  return (products || []).reduce((sum, p) => {
    const qty = Number(mode === 'depot' ? p.depot_stock_quantity : p.stock_quantity) || 0;
    return sum + qty * (Number(p.purchase_price) || 0);
  }, 0);
}

/** কোনো প্রোডাক্টে ঋণাত্মক স্টক আছে কি না (সতর্কবার্তার জন্য)। */
export function hasNegativeStock(
  products: { stock_quantity?: number | string | null; depot_stock_quantity?: number | string | null }[],
  mode: 'shop' | 'depot',
): boolean {
  return (products || []).some(p => (Number(mode === 'depot' ? p.depot_stock_quantity : p.stock_quantity) || 0) < 0);
}

/** বাকি/অগ্রিম ভাগ: ধনাত্মক due_balance = বাকি, ঋণাত্মক = অগ্রিম।
 *  দুটো আলাদা মোট — অগ্রিম বাকির মোটে মেশে না (নেট করা হয় না)।
 *  মোছা (deleted_at) পার্টি বাদ। */
export function dueAdvanceTotals(
  rows: { due_balance?: number | string | null; deleted_at?: string | null }[],
): { due: number; advance: number } {
  let due = 0;
  let advance = 0;
  for (const r of rows || []) {
    if (r?.deleted_at) continue;
    const v = toSignedMoney(r?.due_balance);
    if (v > 0) due += v;
    else if (v < 0) advance += -v;
  }
  return { due, advance };
}

/** লাভের একটাই সূত্র: বিক্রয় − ক্রয় − খরচ।
 *  পরিধি (দোকান/ডিপো/সব ব্যবসা, সময়কাল) কলার ঠিক করে ও লেবেলে
 *  স্পষ্ট লিখতে হবে — সূত্র সব জায়গায় এক। */
export function profitOf(totalSales: number, totalPurchases: number, totalExpenses: number): number {
  return toSignedMoney(totalSales) - toSignedMoney(totalPurchases) - toSignedMoney(totalExpenses);
}

export type PeriodFilter = 'day' | 'week' | 'month' | 'year' | 'all' | 'custom'
  | 'TODAY' | 'WEEK' | 'MONTH' | 'YEAR' | 'ALL' | 'CUSTOM';

/** তারিখ-পরিধির একটাই সংজ্ঞা (স্থানীয় তারিখে):
 *  দিন = আজ, সপ্তাহ = আজসহ ৭ দিন, মাস = চলতি ক্যালেন্ডার মাস,
 *  বছর = চলতি ক্যালেন্ডার বছর, সব সময় = কোনো সীমা নেই।
 *  end সবসময় অন্তর্ভুক্তিমূলক (ওই দিনের ২৩:৫৯:৫৯)। */
export function periodRange(
  filter: PeriodFilter | string,
  customStart?: string,
  customEnd?: string,
  now: Date = new Date(),
): { start: Date | null; end: Date | null } {
  const f = String(filter || 'all').toLowerCase();
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const endOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
  if (f === 'day' || f === 'today') return { start: startOfDay(now), end: endOfDay(now) };
  if (f === 'week') {
    const s = startOfDay(now);
    s.setDate(s.getDate() - 6);
    return { start: s, end: endOfDay(now) };
  }
  if (f === 'month') {
    return {
      start: new Date(now.getFullYear(), now.getMonth(), 1),
      end: endOfDay(new Date(now.getFullYear(), now.getMonth() + 1, 0)),
    };
  }
  if (f === 'year') {
    return { start: new Date(now.getFullYear(), 0, 1), end: endOfDay(new Date(now.getFullYear(), 11, 31)) };
  }
  if (f === 'custom') {
    if (!customStart || !customEnd) return { start: null, end: null };
    return {
      start: new Date(customStart + 'T00:00:00'),
      end: new Date(customEnd + 'T23:59:59'),
    };
  }
  return { start: null, end: null }; // all
}

/** কোনো তারিখ নির্বাচিত পরিধিতে পড়ে কি না। কাস্টমে তারিখ না দিলে
 *  false (চুপচাপ সব দেখানো নয়)। অবৈধ তারিখ false। */
export function inPeriod(
  dateValue: string | number | Date | null | undefined,
  filter: PeriodFilter | string,
  customStart?: string,
  customEnd?: string,
  now: Date = new Date(),
): boolean {
  const f = String(filter || 'all').toLowerCase();
  if (f === 'all') return true;
  if (f === 'custom' && (!customStart || !customEnd)) return false;
  const t = dateValue instanceof Date ? dateValue.getTime() : new Date(dateValue ?? NaN).getTime();
  if (!Number.isFinite(t)) return false;
  const { start, end } = periodRange(filter, customStart, customEnd, now);
  if (start && t < start.getTime()) return false;
  if (end && t > end.getTime()) return false;
  return true;
}

/** পরিধির বাংলা লেবেল — যেমন "০১ ডিসেম্বর ২০২৬ - ৩১ ডিসেম্বর ২০২৬"। */
export function periodRangeLabel(
  filter: PeriodFilter | string,
  customStart?: string,
  customEnd?: string,
  now: Date = new Date(),
): string {
  const f = String(filter || 'all').toLowerCase();
  if (f === 'all') return 'সব সময়';
  if (f === 'custom' && (!customStart || !customEnd)) return 'তারিখ নির্বাচন করুন';
  const { start, end } = periodRange(filter, customStart, customEnd, now);
  if (!start || !end) return 'সব সময়';
  if (f === 'day' || f === 'today') return formatDate(start);
  return `${formatDate(start)} - ${formatDate(end)}`;
}

/** স্থানীয় তারিখ YYYY-MM-DD (UTC নয় — ঢাকার ভোরে আগের দিন নয়)। */
export function localDateStr(d: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
