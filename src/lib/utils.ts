
// ব্যবহারকারীর জন্য বাংলা এরর বার্তা: ডাটাবেজ/নেটওয়ার্কের ইংরেজি
// কারিগরি এরর (column ... does not exist, RLS, JWT ইত্যাদি) সরাসরি
// দেখানো হবে না — বাংলায় কারণ ও করণীয়। ইতিমধ্যে বাংলা বার্তা হলে
// অপরিবর্তিত থাকে। মূল এরর console-এ রাখা কলারের দায়িত্ব।
export function friendlyErrorMessage(raw: unknown, fallback = 'কাজটি করা যায়নি — আবার চেষ্টা করুন।'): string {
  const msg = String((raw as any)?.message || raw || '').trim();
  if (!msg) return fallback;
  // এরর কোড (PGRST200 ইত্যাদি) মিল খোঁজায় ব্যবহার হয়, দেখানো হয় না।
  const probe = `${msg} ${String((raw as any)?.details || '')} ${String((raw as any)?.code || '')}`;
  // embed/relationship এরর: কলাম নেই বলে SQL চালানোর পরামর্শ বিভ্রান্তিকর —
  // এটা কোডের query-র সমস্যা, ব্যবহারকারীর করণীয় শুধু আবার চেষ্টা/জানানো।
  if (/relationship between|more than one relationship|embedded resource|PGRST20[01]/i.test(probe)) {
    return 'সম্পর্কিত তথ্য মেলানো যায়নি — পেজটি আবার খুলে চেষ্টা করুন; সমস্যা থাকলে দায়িত্বশীলকে জানান।';
  }
  if (/column .* does not exist|relation .* does not exist|schema cache|Could not find the .* column|PGRST204/i.test(probe)) {
    return 'ডাটাবেজে দরকারি তথ্যের ঘর এখনো তৈরি হয়নি — সর্বশেষ SQL চালানো হয়েছে কিনা দেখুন, তারপর আবার চেষ্টা করুন।';
  }
  if (/row-level security|permission denied|not authorized|JWT|invalid.*token|session.*expired/i.test(probe)) {
    return 'এই কাজের অনুমতি নেই বা লগইনের মেয়াদ শেষ — আবার লগইন করে চেষ্টা করুন।';
  }
  if (/Failed to fetch|NetworkError|network|timeout|timed out|connection.*(closed|terminated|refused)/i.test(probe)) {
    return 'ইন্টারনেট সংযোগে সমস্যা — সংযোগ ঠিক করে আবার চেষ্টা করুন।';
  }
  if (/duplicate key|unique constraint|already exists/i.test(probe)) {
    return 'এই তথ্য আগেই আছে — ডুপ্লিকেট করা যাবে না।';
  }
  // constraint-জাতীয় এরর: কোন ঘরে/কী কারণে আটকেছে, তা বাংলায় নির্দিষ্ট
  // করে বলা হয় (কারিগরি ইংরেজি সরাসরি নয়) — যাতে আসল কারণ বোঝা যায়।
  const columnLabel = (col?: string | null): string => {
    const labels: Record<string, string> = {
      business_id: 'ব্যবসার তথ্য', partner_id: 'পার্টনারের তথ্য',
      employee_id: 'কর্মীর তথ্য', dealer_id: 'ডিলারের তথ্য',
      company_id: 'কোম্পানির তথ্য', customer_id: 'কাস্টমারের তথ্য',
      supplier_id: 'সাপ্লায়ারের তথ্য', product_id: 'পণ্যের তথ্য',
      loan_id: 'ঋণের তথ্য', amount: 'টাকার পরিমাণ', type: 'লেনদেনের ধরন',
      entry_type: 'এন্ট্রির ধরন', tx_type: 'লেনদেনের ধরন',
      direction: 'ঋণের দিক (নেওয়া/দেওয়া)', payment_method: 'লেনদেনের মাধ্যম',
      date: 'তারিখ', transaction_date: 'লেনদেনের তারিখ',
      loan_date: 'ঋণের তারিখ', payment_date: 'পরিশোধের তারিখ',
      entry_date: 'এন্ট্রির তারিখ', tx_date: 'লেনদেনের তারিখ',
      sale_date: 'বিক্রির তারিখ', purchase_date: 'ক্রয়ের তারিখ',
      note: 'নোট', name: 'নাম', phone: 'মোবাইল নম্বর', email: 'ইমেইল',
    };
    return (col && labels[col]) || 'একটি আবশ্যক ঘর';
  };
  const notNullCol = probe.match(/null value in column "([^"]+)"/i)?.[1]
    || probe.match(/column "([^"]+)"[^.]*not-null/i)?.[1];
  if (notNullCol || /not-null|23502/i.test(probe)) {
    return `সেভ হয়নি: ${columnLabel(notNullCol)} ঘরটি খালি রাখা যাবে না, কিন্তু সেখানে মান পৌঁছায়নি। সর্বশেষ SQL (SQL ১৩) চালানো হয়েছে কিনা দেখুন; সমস্যা থাকলে দায়িত্বশীলকে জানান।`;
  }
  const fkCol = probe.match(/Key \((\w+)\)=/i)?.[1];
  if (/foreign key|23503/i.test(probe)) {
    return `সেভ হয়নি: ${columnLabel(fkCol)} ডাটাবেজে মিলছে না — সংশ্লিষ্ট রেকর্ডটি হয়তো মুছে গেছে বা অন্য ব্যবসার। পেজটি আবার খুলে সঠিক রেকর্ড বেছে চেষ্টা করুন।`;
  }
  const checkName = probe.match(/check constraint "([^"]+)"/i)?.[1] || '';
  if (/check constraint|23514/i.test(probe)) {
    const field = /payment/.test(checkName) ? 'লেনদেনের মাধ্যম'
      : /type|direction/.test(checkName) ? 'লেনদেনের ধরন'
      : /amount|quantity|price/.test(checkName) ? 'টাকার পরিমাণ'
      : /date/.test(checkName) ? 'তারিখ' : 'একটি ঘরের মান';
    return `সেভ হয়নি: ${field} ডাটাবেজে অনুমোদিত মানের মধ্যে পড়েনি। সর্বশেষ SQL (SQL ১৩) চালালে এই বাধা দূর হবে; আপাতত অন্য মান বেছে আবার চেষ্টা করুন।`;
  }
  const syntax = probe.match(/invalid input syntax for (?:type )?(\w+)(?::\s*"([^"]*)")?/i);
  if (syntax || /22P02/i.test(probe)) {
    const kind = syntax?.[1]?.toLowerCase();
    const kindLabel = kind === 'date' || kind === 'timestamp' || kind === 'timestamptz'
      ? 'তারিখ' : kind === 'uuid' ? 'রেকর্ডের পরিচয় (আইডি)'
      : kind === 'numeric' || kind === 'integer' || kind === 'bigint' || kind === 'double'
        ? 'সংখ্যা/টাকার পরিমাণ' : kind === 'boolean' ? 'হ্যাঁ/না ঘর' : 'একটি ঘরের মান';
    return `সেভ হয়নি: ${kindLabel} সঠিক আকারে যায়নি${syntax?.[2] ? ` (মান: ${syntax[2]})` : ''}। মানটি যাচাই করে আবার চেষ্টা করুন।`;
  }
  if (/value too long|22001/i.test(probe)) {
    return 'সেভ হয়নি: একটি ঘরে লেখা প্রয়োজনের চেয়ে লম্বা হয়ে গেছে — লেখাটি ছোট করে আবার চেষ্টা করুন।';
  }
  if (/out of range|22003/i.test(probe)) {
    return 'সেভ হয়নি: সংখ্যা/টাকার পরিমাণ অনুমোদিত সীমার বাইরে চলে গেছে — পরিমাণ যাচাই করে আবার চেষ্টা করুন।';
  }
  if (/violates.*constraint/i.test(probe)) {
    return 'সেভ হয়নি: ডাটাবেজের একটি নিয়মে আটকেছে — মানগুলো যাচাই করে আবার চেষ্টা করুন; সমস্যা থাকলে দায়িত্বশীলকে জানান।';
  }
  if (/insufficient.*stock|stock.*insufficient/i.test(probe)) {
    return 'স্টকে যথেষ্ট মাল নেই।';
  }
  if (/invalid login credentials/i.test(probe)) return 'ইমেইল বা পাসওয়ার্ড ঠিক নয়।';
  if (/user already registered/i.test(probe)) return 'এই ইমেইলে আগেই অ্যাকাউন্ট আছে — লগইন করুন।';
  if (/password should be/i.test(probe)) return 'পাসওয়ার্ড আরও শক্তিশালী দিন (কমপক্ষে ৬ অক্ষর)।';
  if (/PGRST\d+/i.test(probe)) {
    return 'তথ্য লোড/সেভে সমস্যা হয়েছে — আবার চেষ্টা করুন; সমস্যা থাকলে দায়িত্বশীলকে জানান।';
  }
  // বাংলা বার্তা: ভেতরে ইংরেজি কারিগরি অংশ থাকলে (যেমন "সমস্যা: Unexpected
  // token ...") সেই অংশ ফেলে বাংলা মাথাটুকু + সাধারণ নির্দেশনা থাকে;
  // শুধু SQL/ID জাতীয় ছোট শব্দ থাকলে বার্তাটি হুবহু থাকে।
  if (/[\u0980-\u09FF]/.test(msg)) {
    const latinWords = (msg.match(/[A-Za-z][A-Za-z_']*/g) || [])
      .filter(w => !/^(sql|id|ok)$/i.test(w));
    if (latinWords.length <= 1) return msg;
    const head = msg.slice(0, msg.search(/[A-Za-z]/)).replace(/[:：\-—(\[\s]+$/, '').trim();
    if (head && /[\u0980-\u09FF]/.test(head) && head.length >= 4 && !/^(সমস্যা|এরর|ত্রুটি)$/.test(head)) {
      return `${head} — আবার চেষ্টা করুন।`;
    }
    return fallback;
  }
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

export function paymentMethodLabel(v: string | null | undefined, bankName?: string | null): string {
  const label = PAYMENT_METHODS.find(m => m.value === v)?.label || 'বাকি';
  // মাধ্যম ব্যাংক হলে কোন ব্যাংক তাও দেখায় (2026-12-22)।
  return v === 'bank' && bankName?.trim() ? `${label} — ${bankName.trim()}` : label;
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

/** লাভের একটাই সূত্র (Hazrat, 2026-12-19): যেখানেই কেনা দামের চেয়ে
 *  বেশি দামে বিক্রি/পাঠানো হয়েছে, সেটাই লাভ —
 *    লাভ = Σ(বিক্রিমূল্য − কেনা দাম) − খরচ
 *  বিক্রিমূল্য আসে (ক) sales আইটেম (দোকান+ডিপো) ও (খ) ডিপো থেকে
 *  ডিলারে পাঠানো transfer ledger (ট্রান্সফার পেজ + ডিলার পেজ) থেকে।
 *  কোম্পানি থেকে সরাসরি ডিলারে ডেলিভারি বিক্রি নয় (দাম কেনা দামেই) —
 *  লাভে আসে না। ডিপো বিক্রির ledger row sales-এ আগেই আছে বলে বাদ
 *  (দ্বিগুণ নয়)। ডিলার রিটার্নে (ড্যামেজ নয়) ওই মালের margin উল্টো
 *  দিকে কমে। ডিপো-টু-ডিপো ট্রান্সফার ও ড্যামেজ রিটার্ন লাভে নয়।
 *  কেনা দাম = পণ্যের বর্তমান purchase_price × পরিমাণ — পুরনো ডাটায়
 *  purchase_price বদলে গেলে margin বর্তমান কেনা দামেই হিসাব হয়
 *  (রিপোর্টে এই কথা স্পষ্ট লেখা থাকে)। ছাড় margin থেকে বাদ যায়।
 *  পরিধি (দোকান/ডিপো/সব ব্যবসা, সময়কাল) কলার ঠিক করে ও লেবেলে
 *  স্পষ্ট লিখতে হবে — সূত্র সব জায়গায় এক। */
export function profitOf(grossMargin: number, totalExpenses: number): number {
  return toSignedMoney(grossMargin) - toSignedMoney(totalExpenses);
}

/** পণ্যের কেনা দামের ম্যাপ: product_id → purchase_price (null = জানা নেই)। */
export type PurchasePriceMap = Map<string, number | null | undefined>;

export interface SalesMarginResult {
  /** Σ(আইটেম বিক্রিমূল্য − কেনা দাম) − ছাড়। */
  margin: number;
  /** আইটেমের মোট বিক্রিমূল্য (ছাড়ের আগে, কেনা-দাম-জানা লাইনগুলোর)। */
  grossSaleValue: number;
  /** বাদ যাওয়া মোট ছাড়। */
  discount: number;
  /** বিক্রীত মালের মোট কেনা দাম। */
  costValue: number;
  /** কেনা দাম পাওয়া যায়নি বলে লাভে ধরা হয়নি এমন আইটেম লাইনের সংখ্যা। */
  missingCostLines: number;
  /** আইটেমই নেই বলে লাভে ধরা হয়নি এমন বিক্রির সংখ্যা। */
  noItemSales: number;
}

export interface DealerLedgerMarginResult {
  /** ডিলারে পাঠানোর margin − রিটার্নে ফেরত যাওয়া margin। */
  margin: number;
  /** ডিলারে পাঠানোর margin (কোম্পানি সরাসরি ও ডিপো বিক্রির row বাদে)। */
  dispatchMargin: number;
  /** রিটার্নে কমে যাওয়া margin (ধনাত্মক সংখ্যা; মোটে বিয়োগ হয়)। */
  returnMargin: number;
  /** ডিলারে পাঠানো মালের মোট বিক্রিমূল্য (ড্যাশবোর্ডের বিক্রির অঙ্কে যোগ হয়)। */
  dispatchValue: number;
  /** ডিলার রিটার্নের মোট মূল্য (ড্যামেজ বাদে)। */
  returnValue: number;
  /** পাঠানো মালের কেনা দাম − রিটার্ন মালের কেনা দাম। */
  costValue: number;
  /** কেনা দাম পাওয়া যায়নি বলে লাভে ধরা হয়নি এমন লেজার লাইনের সংখ্যা। */
  missingCostLines: number;
}

/** কোম্পানি থেকে সরাসরি ডিলারে ডেলিভারির ledger row কিনা (নোটের শুরু)। */
export function isCompanyDirectDeliveryNote(notes: unknown): boolean {
  return String(notes || '').trim().startsWith('কোম্পানি থেকে সরাসরি ডেলিভারি');
}

/** ডিপো বিক্রির ledger row কিনা — এই বিক্রি sales-এ আগেই আছে, তাই
 *  লাভ/ক্যাশবক্সে ledger থেকে আবার গোনা হয় না (CashboxPage-এর একই নিয়ম)। */
export function isDepotSaleLedgerNote(notes: unknown): boolean {
  return /^বিক্রি[\s(]/.test(String(notes || '').trim());
}

function purchasePriceOfItem(item: any, priceMap?: PurchasePriceMap): number | null {
  const candidates = [
    item?.product_id != null && priceMap?.has(String(item.product_id))
      ? priceMap.get(String(item.product_id))
      : undefined,
    item?.products?.purchase_price,
    item?.purchase_price,
    item?.purchasePrice,
  ];
  for (const c of candidates) {
    if (c === null || c === undefined || c === '') continue;
    const v = Number(c);
    if (Number.isFinite(v)) return v;
  }
  return null;
}

/**
 * sales আইটেম থেকে margin: Σ(আইটেম মোট − purchase_price × পরিমাণ) − ছাড়।
 * ছাড় sales.discount থেকে; কলামে না থাকলেও আইটেম-মোটের চেয়ে
 * total_amount কম হলে সেই পার্থক্যই ছাড় ধরা হয় (নীরবে বাদ নয়)।
 * কেনা দাম জানা না থাকলে ওই লাইন লাভে ধরা হয় না, কিন্তু
 * missingCostLines-এ গোনা থাকে যাতে রিপোর্টে সতর্কবার্তা দেখানো যায় —
 * কেনা দাম ০ ধরে পুরো বিক্রিমূল্য লাভ দেখানো হয় না। পণ্যের
 * purchase_price সত্যিই ০ হলে (ফ্রি/বোনাস মাল) পুরো দামই margin।
 */
export function salesMarginOf(sales: any[], priceMap?: PurchasePriceMap): SalesMarginResult {
  const out: SalesMarginResult = {
    margin: 0, grossSaleValue: 0, discount: 0, costValue: 0,
    missingCostLines: 0, noItemSales: 0,
  };
  for (const sale of sales || []) {
    if (!sale || sale.deleted_at) continue;
    const items = sale.sale_items || sale.items || [];
    if (!Array.isArray(items) || items.length === 0) {
      if (Number(sale.total_amount || 0) !== 0) out.noItemSales += 1;
      continue;
    }
    let itemsSum = 0;
    let knownItemsSum = 0;
    for (const item of items) {
      const qty = Number(item?.quantity) || 0;
      const lineTotal = item?.total !== null && item?.total !== undefined && item?.total !== ''
        ? Number(item.total) || 0
        : qty * (Number(item?.rate) || 0);
      itemsSum += lineTotal;
      const pp = purchasePriceOfItem(item, priceMap);
      if (pp === null || (qty <= 0 && lineTotal !== 0)) {
        out.missingCostLines += 1;
        continue;
      }
      knownItemsSum += lineTotal;
      out.grossSaleValue += lineTotal;
      out.costValue += pp * qty;
      out.margin += lineTotal - pp * qty;
    }
    // total_amount সত্যিই ০ থাকলে (পুরো ছাড়/ফ্রি) implied ছাড় =
    // আইটেম-মোট; ঘরটাই না থাকলে (null/undefined) ছাড় ধরা হয় না।
    const hasTotal = sale.total_amount !== null && sale.total_amount !== undefined && sale.total_amount !== '';
    const totalAmount = hasTotal ? Number(sale.total_amount) || 0 : itemsSum;
    const impliedDiscount = itemsSum - totalAmount;
    const discount = Math.min(
      Math.max(Number(sale.discount) || 0, impliedDiscount, 0),
      Math.max(itemsSum, 0),
    );
    // কেনা দাম না-পাওয়া লাইন margin-এ নেই — তার ভাগের ছাড়ও
    // margin থেকে বাদ যাবে না; ছাড় শুধু জানা লাইনের অনুপাতে বাদ।
    const effectiveDiscount = itemsSum > 0
      ? discount * Math.max(0, Math.min(knownItemsSum, itemsSum)) / itemsSum
      : discount;
    out.discount += effectiveDiscount;
    out.margin -= effectiveDiscount;
  }
  return out;
}

/**
 * ডিলার ledger থেকে margin: ডিপো থেকে ডিলারে পাঠানো transfer
 * (ট্রান্সফার পেজ + ডিলার পেজ) margin যোগ, ডিলার রিটার্নে (ড্যামেজ
 * নয়) margin বিয়োগ। কোম্পানি সরাসরি ডেলিভারি ও ডিপো বিক্রির row
 * বাদ; payment/adjustment/ড্যামেজ রিটার্ন লাভে আসে না। লেজারের
 * total_amount-এ ছাড় আগেই বণ্টন করা থাকে (ট্রান্সফার পেজ), তাই
 * আলাদা ছাড় বাদ দেওয়ার নেই। কেনা দাম জানা না থাকলে লাইনটি লাভে
 * ধরা হয় না, missingCostLines-এ গোনা থাকে (সৎ fallback)।
 */
export function dealerLedgerMarginOf(rows: any[], priceMap?: PurchasePriceMap): DealerLedgerMarginResult {
  const out: DealerLedgerMarginResult = {
    margin: 0, dispatchMargin: 0, returnMargin: 0,
    dispatchValue: 0, returnValue: 0, costValue: 0, missingCostLines: 0,
  };
  for (const row of rows || []) {
    if (!row || row.deleted_at) continue;
    const total = Number(row.total_amount) || 0;
    const qty = Number(row.quantity) || 0;
    if (row.entry_type === 'transfer') {
      if (isCompanyDirectDeliveryNote(row.notes) || isDepotSaleLedgerNote(row.notes)) continue;
      out.dispatchValue += total;
      const pp = purchasePriceOfItem(row, priceMap);
      if (pp === null || (qty <= 0 && total !== 0)) {
        out.missingCostLines += 1;
        continue;
      }
      out.dispatchMargin += total - pp * qty;
      out.costValue += pp * qty;
    } else if (row.entry_type === 'return' && !row.is_damaged) {
      out.returnValue += total;
      const pp = purchasePriceOfItem(row, priceMap);
      if (pp === null || (qty <= 0 && total !== 0)) {
        out.missingCostLines += 1;
        continue;
      }
      out.returnMargin += total - pp * qty;
      out.costValue -= pp * qty;
    }
  }
  out.margin = out.dispatchMargin - out.returnMargin;
  return out;
}

/** ডিলারে পাঠানো মালের মোট বিক্রিমূল্য (কোম্পানি সরাসরি ও ডিপো
 *  বিক্রির row বাদে) — ডিপো ড্যাশবোর্ডের বিক্রির অঙ্কে যোগ হয়। */
export function dealerDispatchValueOf(rows: any[]): number {
  return dealerLedgerMarginOf(rows).dispatchValue;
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

// পরিচিত ইংরেজি পদবী/রোলের বাংলা লেবেল (fix16) — ডাটাবেজে পুরনো
// ইংরেজি মান থাকলেও পর্দায় বাংলা দেখায়; অজানা নাম যেমন আছে তেমনই।
const ROLE_LABELS_BN: Record<string, string> = {
  'owner': 'মালিক',
  'manager': 'ম্যানেজার',
  'general manager': 'মহাব্যবস্থাপক',
  'managing director': 'ব্যবস্থাপনা পরিচালক',
  'marketing director': 'মার্কেটিং পরিচালক',
  'marketing manager': 'মার্কেটিং ম্যানেজার',
  'sales officer': 'সেলস অফিসার',
  'sales representative': 'বিক্রয় প্রতিনিধি',
  'sr': 'অফিসার', // পুরনো ডাটায় 'sr' থাকলে পর্দায় অফিসার দেখাবে
  'area manager': 'এরিয়া ম্যানেজার',
  'regional manager': 'আঞ্চলিক ম্যানেজার',
  'store manager': 'স্টোর ম্যানেজার',
  'default officer': 'ডিফল্ট অফিসার',
  'officer': 'অফিসার',
  'admin': 'অ্যাডমিন',
  'accountant': 'হিসাবরক্ষক',
  'cashier': 'ক্যাশিয়ার',
  'supervisor': 'সুপারভাইজার',
  'proprietor': 'প্রোপ্রাইটর',
  'partner': 'পার্টনার',
  'employee': 'কর্মচারী',
  'staff': 'স্টাফ',
  'driver': 'ড্রাইভার',
  'delivery man': 'ডেলিভারি কর্মী',
  'founder': 'প্রতিষ্ঠাতা',
  'co-founder': 'সহ-প্রতিষ্ঠাতা',
  'chairman': 'চেয়ারম্যান',
  'vice chairman': 'ভাইস চেয়ারম্যান',
  'director': 'পরিচালক',
  'executive director': 'নির্বাহী পরিচালক',
  'deputy director': 'উপ-পরিচালক',
  'assistant director': 'সহকারী পরিচালক',
  'ceo': 'প্রধান নির্বাহী',
  'chief executive officer': 'প্রধান নির্বাহী কর্মকর্তা',
  'general secretary': 'সাধারণ সম্পাদক',
  'treasurer': 'কোষাধ্যক্ষ',
  'member': 'সদস্য',
  'shareholder': 'শেয়ারহোল্ডার',
  'investor': 'বিনিয়োগকারী',
  'dealer': 'ডিলার',
  'distributor': 'পরিবেশক',
  'supplier': 'সাপ্লায়ার',
  'customer': 'কাস্টমার',
  'fish feed': 'মাছের খাদ্য',
  'poultry feed': 'মুরগির খাদ্য',
  'cattle feed': 'গবাদি পশুর খাদ্য',
  'feed': 'খাদ্য',
  'medicine': 'ওষুধ',
  'vaccine': 'টিকা',
  'general': 'সাধারণ',
  'others': 'অন্যান্য',
  'other': 'অন্যান্য',
};
export function roleLabelBn(role: string | null | undefined): string {
  const raw = String(role || '').trim();
  if (!raw) return '—';
  return ROLE_LABELS_BN[raw.toLowerCase()] || raw;
}
export function commissionTypeLabelBn(type: string | null | undefined): string {
  const raw = String(type || '').trim();
  if (!raw) return '—';
  const map: Record<string, string> = {
    'officer commission': 'অফিসার কমিশন',
    'fixed': 'নির্দিষ্ট পরিমাণ',
    'percentage': 'শতকরা হার',
    'percent': 'শতকরা হার',
  };
  return map[raw.toLowerCase()] || raw;
}

// রয়ে যাওয়া ইংরেজি লেবেল বাংলায় (2026-12-22): পদবী/ক্যাটাগরিতে পুরনো
// ইংরেজি মান থাকলে (founder, marketing director, fish feed জাতীয়)
// পর্দায় বাংলা দেখায়। পুরো মিল না হলে অংশ অংশ করে বদলায়
// (যেমন "Founder & Marketing Director" → "প্রতিষ্ঠাতা ও মার্কেটিং পরিচালক")।
// অজানা শব্দ যেমন আছে তেমনই থাকে — নামের ক্ষেত্রে এটি ব্যবহার হয় না।
const LABEL_WORDS_BN: Record<string, string> = {
  founder: 'প্রতিষ্ঠাতা', chairman: 'চেয়ারম্যান', director: 'পরিচালক',
  marketing: 'মার্কেটিং', sales: 'বিক্রয়', manager: 'ম্যানেজার',
  officer: 'অফিসার', executive: 'নির্বাহী', assistant: 'সহকারী',
  deputy: 'উপ', general: 'সাধারণ', chief: 'প্রধান', head: 'প্রধান',
  fish: 'মাছের', poultry: 'মুরগির', cattle: 'গবাদি পশুর', feed: 'খাদ্য',
  medicine: 'ওষুধ', vaccine: 'টিকা', owner: 'মালিক', partner: 'পার্টনার',
  proprietor: 'প্রোপ্রাইটর', member: 'সদস্য', secretary: 'সম্পাদক',
  treasurer: 'কোষাধ্যক্ষ', accountant: 'হিসাবরক্ষক', cashier: 'ক্যাশিয়ার',
  supervisor: 'সুপারভাইজার', staff: 'স্টাফ', employee: 'কর্মচারী',
  dealer: 'ডিলার', distributor: 'পরিবেশক', supplier: 'সাপ্লায়ার',
  area: 'এরিয়া', regional: 'আঞ্চলিক', store: 'স্টোর', warehouse: 'গুদাম',
  senior: 'সিনিয়র', junior: 'জুনিয়র', and: 'ও', '&': 'ও',
};
export function labelBn(raw: string | null | undefined): string {
  const text = String(raw || '').trim();
  if (!text) return text;
  const whole = ROLE_LABELS_BN[text.toLowerCase()];
  if (whole) return whole;
  if (!/[A-Za-z]/.test(text)) return text;
  // দুই শব্দের পরিচিত জোড়া আগে, তারপর এক শব্দ করে।
  let out = text;
  const pairs = Object.keys(ROLE_LABELS_BN).filter(k => k.includes(' '))
    .sort((a, b) => b.length - a.length);
  for (const pair of pairs) {
    out = out.replace(new RegExp(pair.replace(/[.*+?^${'{}'}()|[\]\\]/g, '\\$&'), 'gi'), ROLE_LABELS_BN[pair]);
  }
  return out.split(/(\s+)/).map(part => {
    const key = part.toLowerCase().replace(/[^a-z&]/g, '');
    const bn = LABEL_WORDS_BN[key];
    return bn ? part.replace(/[A-Za-z&]+/, bn) : part;
  }).join('');
}
