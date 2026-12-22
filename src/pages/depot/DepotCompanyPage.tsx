import { useState, useEffect, useRef } from 'react';
import { ModeBadge, InfoTip } from '../../components/ui';
import { BankSelect, PersonPhotoField, DocumentFilesField } from '../../components/FormKit';
import { 
  ArrowLeft, HelpCircle, Plus, Search, Building2, Truck, 
  X, Loader2, Phone, MapPin, FileText, Edit3,
  Clock, PackagePlus, Wallet, Trash2, AlertTriangle, ExternalLink,
  RotateCcw, Percent, Send, LayoutGrid, List, MessageCircle, Printer, Share2
} from 'lucide-react';
import { toBangla, toMoney, toSignedMoney, clampQty, normalizeWaNumber, PAYMENT_METHODS, paymentMethodLabel, formatMoney, ledgerCategoryLabel, stockValueOf, localDateStr, formatDate } from '../../lib/utils';
import { supabase } from '../../lib/supabase';
import { dedupeProducts, normalizeNameKey, insertDuePayment } from '../../lib/db';
import { useAuth } from '../../context/AuthContext';
import { useAppContext } from '../../context/AppContext';
import {
  demoCompaniesList, demoSuppliers, demoCollectOrPayDue, demoDepots, demoDepotDealers,
  demoDepotProductRows, demoCompanyStockValue, demoCompanyLedger, demoCompanyLedgerRows,
  demoCompanyPawnaNet, demoAddCompanyLedgerRows, demoRecordCompanyAction,
  demoUpsertCompany, demoDeleteCompany, demoUpsertSupplier, demoDeleteSupplier, demoForMode, demoDeleteCompanyLedgerLine,
  demoSupplierPurchases,
} from '../../lib/demoData';
import { showAppToast } from '../../components/PremiumToast';
import { Pagination, usePagination } from '../../components/ListHelpers';
import CompanyUploads, { emptyCompanyUploads, parseCompanyDocuments, buildCompanyDocuments, type CompanyUploadState } from '../../components/CompanyUploads';
import { uploadImageToSupabase, uploadPdfToUpstash, getUpstashFileUrl , uploadDocumentFiles } from '../../lib/upload';
import { deleteCompanyLedgerLine } from '../../lib/transferDelete';

interface Props {
  onBack: () => void;
  onNavigate: (screen: string) => void;
}

interface Company {
  id: string;
  name: string;
  commission: number;
  max_discount: number;
  contact_person: string;
  phone: string;
  phone_2?: string;
  address: string;
  notes: string;
  // Wave 2 (7a): companies.due_balance আসল কলাম — পেমেন্ট/ডেলিভারিতে
  // এটাই বদলায়; আগে শুধু (as any) দিয়ে পড়া হতো।
  due_balance?: number;
  commission_rate_upto_100: number;
  commission_rate_above_100: number;
  loading_unloading_rate_per_ton: number;
  delivery_rent_per_ton: number;
  transport_allowance_per_ton: number;
  default_warehouse_rent: number;
  default_manager_salary: number;
  // আপডেট ২ — মাসিক নির্ধারিত ফি (ব্যবহারকারী সেট করেন; হার্ডকোড নয়)।
  monthly_fixed_commission?: number;
  monthly_rent?: number;
  monthly_loading_fee?: number;
  image_url?: string;
  documents?: string[];
  created_at?: string;
  business_id?: string;
  // একই কোম্পানির ডুপ্লিকেট row (অন্য ব্যবসা/একই নাম-ফোন) মিলিয়ে
  // canonical row-তে রাখা সব আইডি — ফি/পাওনা দ্বিগুণ ধরা আটকায়।
  _mergedIds?: string[];
}

interface Supplier {
  id: string;
  name: string;
  phone: string;
  phone_2?: string;
  address: string;
  due_balance: number;
  notes: string;
  image_url?: string;
  documents?: string[];
}

// একজনের দুই নম্বর: নম্বর ১ (phone) ও নম্বর ২ (phone_2) আলাদা ঘরে।
// পুরনো ডাটায় এক ঘরে দুই নম্বর থাকলে (কমা/স্ল্যাশ/সেমিকোলন/স্পেস দিয়ে)
// এডিট খোলা ও কার্ড/প্রোফাইল দেখানোর সময় দুই নম্বরে ভাগ হয় — ডাটা ভাঙে না,
// দুইয়ের বেশি থাকলে বাড়তিগুলো নম্বর ২-এর ঘরেই থেকে যায়।
const splitPhones = (phone?: string | null, phone2?: string | null): { phone: string; phone_2: string } => {
  const p1 = String(phone || '').trim();
  const p2 = String(phone2 || '').trim();
  if (p2) return { phone: p1, phone_2: p2 };
  const parts = p1.split(/[,;/|\n]+/).map(x => x.trim()).filter(Boolean);
  if (parts.length > 1) return { phone: parts[0], phone_2: parts.slice(1).join(', ') };
  const found = p1.match(/(?:\+?880|0)1[3-9]\d{8}/g);
  if (found && found.length > 1) return { phone: found[0], phone_2: found.slice(1).join(', ') };
  return { phone: p1, phone_2: '' };
};
const phonesOf = (row: { phone?: string | null; phone_2?: string | null }): string[] => {
  const { phone, phone_2 } = splitPhones(row?.phone, row?.phone_2);
  return [phone, phone_2].filter(Boolean);
};
// খোঁজ: নাম/যোগাযোগকারী/নম্বর ১/নম্বর ২ — যেকোনোটা মিললেই পাওয়া যাবে।
const matchesSearch = (q: string, ...fields: (string | null | undefined)[]): boolean => {
  const query = q.trim().toLowerCase();
  if (!query) return true;
  const qDigits = query.replace(/\D/g, '');
  return fields.some(f => {
    const v = String(f || '');
    return v.toLowerCase().includes(query) || (!!qDigits && v.replace(/\D/g, '').includes(qDigits));
  });
};
// SQL ১৪ না চললে phone_2 কলাম না-ও থাকতে পারে — তখন সেভ ভাঙবে না:
// দুই নম্বর এক ঘরে (কমা দিয়ে) রেখে আবার সেভ হয়, পরে এডিটে ভাগ হয়ে আসে।
const isPhone2ColumnError = (error: any): boolean =>
  /phone_2/.test(String(error?.message || '')) && (error?.code === 'PGRST204' || error?.code === '42703' || /column/i.test(String(error?.message || '')));
const saveRowWithPhone2 = async (table: string, payload: any, editingId: string | null) => {
  const run = (data: any) => editingId
    ? supabase.from(table).update(data).eq('id', editingId).select().single()
    : supabase.from(table).insert([data]).select().single();
  const first = await run(payload);
  if (!first.error) return { data: first.data, phone2Fallback: false };
  if (!isPhone2ColumnError(first.error)) throw first.error;
  const { phone_2, ...rest } = payload;
  const merged = { ...rest, phone: [payload.phone, phone_2].filter(Boolean).join(', ') };
  const second = await run(merged);
  if (second.error) throw second.error;
  return { data: second.data, phone2Fallback: true };
};

// আপডেট ২ — হিসাবের মডেল:
// companies.due_balance: ধনাত্মক = কোম্পানিকে বাকি দিতে হবে,
// ঋণাত্মক = অগ্রিম পেমেন্ট জমা। পাওনা খাত ledger-এর category দিয়ে:
// ton_commission, fixed_commission, rent, depot_rent, loading,
// manager_salary, damage_return (legacy entry_type commission =
// ton_commission, direct_delivery/payment নিজের category)। পাওনা মোট =
// পাওনা খাতের যোগফল − goods_receipt offset।
const PAWNA_CATEGORIES = ['ton_commission', 'fixed_commission', 'rent', 'depot_rent', 'loading', 'manager_salary', 'damage_return'];
const CATEGORY_LABELS: Record<string, string> = {
  ton_commission: 'টন কমিশন',
  fixed_commission: 'নির্ধারিত মাসিক কমিশন',
  rent: 'ভাড়া',
  depot_rent: 'ডিপো ভাড়া',
  loading: 'লোডিং',
  manager_salary: 'ম্যানেজার বেতন',
  damage_return: 'ড্যামেজ মাল রিটার্ন',
  direct_delivery: 'কোম্পানির অধীনে মাল পাঠানো',
  goods_receipt: 'মাল গ্রহণ (পাওনা/অগ্রিম সমন্বয়)',
  payment: 'কোম্পানিকে পেমেন্ট',
};
const ledgerCategory = (row: any): string => {
  if (row?.category) return String(row.category);
  if (row?.entry_type === 'commission') return 'ton_commission';
  return String(row?.entry_type || '');
};
const pawnaBreakdownOf = (rows: any[]) => {
  const byCategory: Record<string, number> = {};
  PAWNA_CATEGORIES.forEach(c => { byCategory[c] = 0; });
  let goodsReceiptOffset = 0;
  (rows || []).forEach((r: any) => {
    const cat = ledgerCategory(r);
    if (PAWNA_CATEGORIES.includes(cat)) byCategory[cat] += Number(r.amount || 0);
    else if (cat === 'goods_receipt') goodsReceiptOffset += Number(r.amount || 0);
  });
  const gross = PAWNA_CATEGORIES.reduce((sum, c) => sum + byCategory[c], 0);
  return { byCategory, goodsReceiptOffset, gross, net: gross - goodsReceiptOffset };
};
// আপডেট ২-এর কলাম (SQL) না থাকলে স্পষ্ট এরর — ঘর নীরবে বাদ নয়।
const update2ColumnError = (error: any): string => {
  const msg = String(error?.message || error || '');
  if (/category|payment_method|period_key|monthly_fixed_commission|monthly_rent|monthly_loading_fee/.test(msg) || error?.code === 'PGRST204' || error?.code === '42703') {
    return 'ডাটাবেজে আপডেট ২-এর কলাম এখনো যোগ হয়নি — supabase/migrations/update2-company.sql চালানোর পর আবার চেষ্টা করুন। মূল এরর: ' + msg;
  }
  return msg;
};
const currentPeriodKey = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
};
// কোম্পানির মাসিক ফি খাত অনুযায়ী (ডিপো ভাড়া/ম্যানেজার বেতন বিদ্যমান কলাম)।
const monthlyFeesOf = (c: any): { category: string; amount: number }[] => [
  { category: 'fixed_commission', amount: toMoney(c?.monthly_fixed_commission) },
  { category: 'rent', amount: toMoney(c?.monthly_rent) },
  { category: 'depot_rent', amount: toMoney(c?.default_warehouse_rent) },
  { category: 'loading', amount: toMoney(c?.monthly_loading_fee) },
  { category: 'manager_salary', amount: toMoney(c?.default_manager_salary) },
].filter(f => f.amount > 0);

// নিট ব্যালান্স একটাই হিসাব থেকে: নিট = পাওনা খাত (ledger) − মালের বাকি
// (companies.due_balance; ঋণাত্মক বাকি = অগ্রিম, তাই নিটে যোগ হয়)।
// কার্ডে আগে পাওনা ও বাকি দুই আলাদা হিসাব পাশাপাশি দেখাত বলে
// "পাওনা ৭০,০০০ কিন্তু বাকি দিতে হবে ০" অসঙ্গত লাগত — এখন একটাই নিট
// সংখ্যা (পাওনা/দেনা/অগ্রিম) + নিচে ভাঙন লাইন।
const companyNetDisplay = (pawnaNet: number, dueRaw: number) => {
  const net = Math.round(Number(pawnaNet || 0)) - Math.round(Number(dueRaw || 0));
  if (net > 0) return { net, value: net, cls: 'text-emerald-700',
    label: (pawnaNet <= 0 && dueRaw < 0) ? 'অগ্রিম (নিট — আমি পাব)' : 'নিট পাওনা (আমি পাব)' };
  if (net < 0) return { net, value: -net, cls: 'text-da-red', label: 'নিট দেনা (বাকি দিতে হবে)' };
  return { net: 0, value: 0, cls: 'text-da-green', label: 'নিট ব্যালান্স (শূন্য)' };
};
const netBreakdownText = (pawnaNet: number, dueRaw: number): string => {
  const due = Math.round(Number(dueRaw || 0));
  return due < 0
    ? `পাওনা খাত ৳${formatMoney(pawnaNet)} + অগ্রিম ৳${formatMoney(-due)}`
    : `পাওনা খাত ৳${formatMoney(pawnaNet)} − মালের বাকি ৳${formatMoney(due)}`;
};
const BN_MONTHS = ['জানুয়ারি','ফেব্রুয়ারি','মার্চ','এপ্রিল','মে','জুন','জুলাই','আগস্ট','সেপ্টেম্বর','অক্টোবর','নভেম্বর','ডিসেম্বর'];
const periodLabel = (period: string): string => {
  const [y, m] = String(period).split('-');
  return `${BN_MONTHS[Number(m) - 1] || m} ${toBangla(y)}`;
};
interface MonthlyFeeCandidate { companyId: string; companyName: string; category: string; period: string; amount: number; }
const feeDetailText = (rows: MonthlyFeeCandidate[]): string =>
  rows.map(r => `${r.companyName}: ${periodLabel(r.period)} — ${CATEGORY_LABELS[r.category] || r.category} ৳${formatMoney(r.amount)}`).join('؛ ');

// embed join (categories(name)/companies(name)) FK না থাকলে পুরো query
// ফেল করে — plain কলাম এনে আইডি-ম্যাপে নাম বসানো হয়।
const attachProductNames = (rows: any[], categories: any[], companies: any[]): any[] => {
  const catName = new Map((categories || []).map((c: any) => [String(c.id), c.name || '']));
  const compName = new Map<string, string>();
  (companies || []).forEach((c: any) => {
    compName.set(String(c.id), c.name || '');
    (c._mergedIds || []).forEach((id: string) => compName.set(String(id), c.name || ''));
  });
  return (rows || []).map((r: any) => ({
    ...r,
    categories: { name: catName.get(String(r.category_id || '')) || r.categories?.name || '' },
    companies: { name: compName.get(String(r.company_id || '')) || r.companies?.name || '' },
  }));
};

// fix16: কোম্পানি আর মেলানো হয় না — দোকান ও ডিপোর কোম্পানি
// সম্পূর্ণ আলাদা রেকর্ড; একই নামের দুটি থাকলে দুটোই দেখা যায়।
// _mergedIds শুধু নিজের আইডি (পুরনো কোডের আকৃতি রাখতে)।
const dedupeCompanies = (rows: Company[], _activeBusinessId?: string | null): Company[] =>
  (rows || []).map((row) => ({ ...row, _mergedIds: [String(row.id)] }));

export default function DepotCompanyPage({ onBack, onNavigate }: Props) {
  const { activeBusiness } = useAuth();
  const allBizIds = activeBusiness?.id ? [activeBusiness.id] : []; // fix16: শপ/ডিপো সম্পূর্ণ আলাদা — শুধু সক্রিয় ব্যবসা
  const { isDemoMode } = useAppContext();

  const [activeTab, setActiveTab] = useState<'companies' | 'suppliers'>('companies');
  const [companies, setCompanies] = useState<Company[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [loadingDocKey, setLoadingDocKey] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{ type: 'company' | 'supplier'; id: string; name: string } | null>(null);
  const [editingCompany, setEditingCompany] = useState<Company | null>(null);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  
  const [searchQuery, setSearchQuery] = useState('');
  // আপডেট ২ — কোম্পানি লিস্ট/কার্ড টগল (একই search/pagination/data)।
  const [companyView, setCompanyView] = useState<'list' | 'card'>('list');
  const [companyPawnaMap, setCompanyPawnaMap] = useState<Record<string, number>>({});
  const [depots, setDepots] = useState<any[]>([]);
  // আংশিক লোড ব্যর্থ হলে বাংলা সতর্কবার্তা (নীরবে উপেক্ষা নয়)।
  const [loadWarning, setLoadWarning] = useState<string | null>(null);
  // মাসিক ফি: নীরবে auto-post নয় — বাদ পড়া ফির তালিকা দেখিয়ে
  // নিশ্চিতকরণ নেওয়া হয়; "এখন নয়" দিলে এই সেশনে একই তালিকা আর
  // জিজ্ঞেস করা হয় না (sessionStorage), পরের বার পেজ খুললে আবার আসবে।
  const [pendingFees, setPendingFees] = useState<MonthlyFeeCandidate[]>([]);
  const [pendingFeeSig, setPendingFeeSig] = useState('');
  const [feeNotice, setFeeNotice] = useState<string | null>(null);
  const [isPostingFees, setIsPostingFees] = useState(false);
  const feeCheckSigRef = useRef('');
  const feePostingRef = useRef(false);
  const dismissedFeeSigsRef = useRef<Set<string>>((() => {
    try { return new Set(JSON.parse(sessionStorage.getItem('dismissed_monthly_fees') || '[]')); } catch { return new Set<string>(); }
  })());
  
  // ডিটেইলস ভিউ স্টেট
  const [selectedCompany, setSelectedCompany] = useState<Company | null>(null);
  const [selectedSupplier, setSelectedSupplier] = useState<Supplier | null>(null);
  const [selectedActivity, setSelectedActivity] = useState<any>(null);

  // মডাল স্টেট
  const [showCompanyModal, setShowCompanyModal] = useState(false);
  const [showSupplierModal, setShowSupplierModal] = useState(false);
  const [isEditingCompany, setIsEditingCompany] = useState(false);
  const [isEditingSupplier, setIsEditingSupplier] = useState(false);

  // ✅ কোম্পানি অ্যাকশন ও লেজার স্টেট
  const [actionModal, setActionModal] = useState<'direct_delivery' | 'damage_return' | 'payment' | 'commission' | null>(null);
  const [isSavingAction, setIsSavingAction] = useState(false);
  const [commissionDupConfirmed, setCommissionDupConfirmed] = useState(false);
  const [companyLedger, setCompanyLedger] = useState<any[]>([]);
  // ধাপ E — প্রোফাইলের সাম্প্রতিক কাজে খাত-ফিল্টার (কোম্পানির অধীনে
  // মাল পাঠানোর লিস্ট আলাদা করে দেখা যায়)। কোম্পানি বদলালে 'সব'।
  const [ledgerFilter, setLedgerFilter] = useState<'all' | 'goods_receipt' | 'direct_delivery' | 'payment' | 'other'>('all');
  useEffect(() => { setLedgerFilter('all'); }, [selectedCompany?.id]);
  const [depotProducts, setDepotProducts] = useState<any[]>([]);
  const [depotDealers, setDepotDealers] = useState<any[]>([]);
  const [actionForm, setActionForm] = useState({
    dealerId: '',
    productId: '',
    quantity: '',
    amount: '',
    notes: ''
  });
  // আপডেট ২ — মাল পাঠানো/ড্যামেজ রিটার্নের কার্ট (একাধিক পণ্য+পরিমাণ),
  // গন্তব্য (ডিলার/অন্য ডিপো), পেমেন্ট মাধ্যম ও তারিখ, রিসিট মডাল।
  const [cartLines, setCartLines] = useState<{ productId: string; quantity: string }[]>([{ productId: '', quantity: '1' }]);
  const [destType, setDestType] = useState<'dealer' | 'depot'>('dealer');
  const [destDepotId, setDestDepotId] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [paymentBank, setPaymentBank] = useState('');
  const [paymentDate, setPaymentDate] = useState(new Date().toISOString().split('T')[0]);
  const [receipt, setReceipt] = useState<{ title: string; companyName: string; destination?: string; lines: { name: string; quantity: number; rate: number; total: number }[]; total: number; date: string; notes?: string } | null>(null);

  const showToast = showAppToast; // ধাপ ৫: global toast একটাই

  // ✅ সাপ্লায়ারের ক্রয় হিসাব ও পেমেন্ট স্টেট
  const [supplierPurchases, setSupplierPurchases] = useState<any[]>([]);
  const [showSupplierPaymentModal, setShowSupplierPaymentModal] = useState(false);
  const [supplierPaymentAmount, setSupplierPaymentAmount] = useState('');
  const [supplierPayMethod, setSupplierPayMethod] = useState('cash');
  const [supplierPayBank, setSupplierPayBank] = useState('');
  const [isSavingSupplierPayment, setIsSavingSupplierPayment] = useState(false);

  // Wave 2 (7e) — বাকি ঋণাত্মক হলে সেটা অগ্রিম। toMoney() ঋণাত্মক অঙ্ক 0-তে
  // ক্ল্যাম্প করে বলে বাকি সব জায়গায় কাঁচা Number() দিয়ে পড়া হয়।
  const dueDisplay = (due: number | string | null | undefined) => {
    const v = Math.round(Number(due || 0));
    return v < 0
      ? { label: 'অগ্রিম', value: Math.abs(v), cls: 'text-da-green' }
      : { label: 'বাকি', value: v, cls: v > 0 ? 'text-da-red' : 'text-da-green' };
  };

  // Wave 2 (7b) — লিস্টে কোম্পানিভিত্তিক আসল স্টক ভ্যালু (products থেকে)।
  const [companyStockMap, setCompanyStockMap] = useState<Record<string, number>>({});

  // Wave 2 (7g) — সাহায্য মডাল।
  const [showHelpModal, setShowHelpModal] = useState(false);

  // ফর্ম স্টেট (Wave 2 (7j): নতুন কোম্পানি ফর্মে কোনো হার্ডকোড করা ডিফল্ট
  // মান নেই — সব ফিল্ড খালি থাকে, ব্যবহারকারী নিজে ভরবেন।)
  const [companyForm, setCompanyForm] = useState({ 
    name: '', commission: '', maxDiscount: '', contactPerson: '', phone: '', phone_2: '', address: '', notes: '',
    commission_upto_100: '', commission_above_100: '',
    loading_rate: '', delivery_rate: '', transport_allowance: '',
    warehouse_rent: '', manager_salary: '',
    monthly_fixed_commission: '', monthly_rent: '', monthly_loading_fee: ''
  });
  const [supplierForm, setSupplierForm] = useState({ name: '', phone: '', phone_2: '', address: '', previousDue: '', notes: '' });

  // আপলোড স্টেট
  const [companyUploads, setCompanyUploads] = useState<CompanyUploadState>(emptyCompanyUploads());

  const [supplierImage, setSupplierImage] = useState<File | null>(null);
  const [supplierDocs, setSupplierDocs] = useState<File[]>([]);

  const fetchData = async () => {
    setIsLoading(true);
    try {
      if (isDemoMode) {
        // ডেমো store-ই সত্যের উৎস — প্রতিবার store থেকে পড়া হয়,
        // পেমেন্ট/এডিট/মুছা store-এ লেখা বলে হারায় না।
        setLoadWarning(null);
        setCompanies(dedupeCompanies(demoForMode(demoCompaniesList, true).map((c: any) => ({
          ...c, phone_2: c.phone_2 || '',
          monthly_fixed_commission: c.monthly_fixed_commission || 0,
          monthly_rent: c.monthly_rent || 0,
          monthly_loading_fee: c.monthly_loading_fee || 0,
          documents: c.documents?.length ? c.documents : [],
        })), activeBusiness?.id));
        setSuppliers(demoForMode(demoSuppliers, true).map((x: any) => ({
          ...x, phone_2: x.phone_2 || '', notes: x.notes || '',
          image_url: x.image_url || '', documents: x.documents || [],
        })));
        setDepots([...demoDepots]);
      } else {
        if (!activeBusiness?.id) return;

        const [compRes, supRes, prodRes, catRes, depotRes, ledgerRes] = await Promise.all([
          supabase.from('companies').select('*').in('business_id', allBizIds).is('deleted_at', null).order('created_at', { ascending: false }),
          supabase.from('suppliers').select('*').eq('business_id', activeBusiness.id).is('deleted_at', null).order('created_at', { ascending: false }),
          // embed join নয় — plain পণ্য + ক্যাটাগরি আইডি-ম্যাপ (কোম্পানির
          // নাম compRes থেকেই ম্যাপ হয়)।
          supabase.from('products').select('*').in('business_id', allBizIds),
          supabase.from('categories').select('id, name').in('business_id', allBizIds),
          supabase.from('depots').select('id, name').eq('business_id', activeBusiness.id).is('deleted_at', null).order('name'),
          // আপডেট ২: লিস্ট/কার্ডে কোম্পানিভিত্তিক পাওনা (নিট) দেখানোর জন্য।
          supabase.from('depot_company_ledger').select('*').eq('business_id', activeBusiness.id)
        ]);

        if (compRes.error) throw compRes.error;
        if (supRes.error) throw supRes.error;

        // আংশিক ব্যর্থতা নীরবে নয় — কোন অংশ আসেনি স্পষ্ট সতর্কবার্তা।
        const warnings: string[] = [];
        if (depotRes.error) warnings.push(`ডিপো তালিকা লোড হয়নি (${depotRes.error.message})`);
        if (ledgerRes.error) warnings.push(`কোম্পানির পাওনা খাত লোড হয়নি — নিট ব্যালান্স ভুল দেখাতে পারে (${ledgerRes.error.message})`);
        if (prodRes.error) warnings.push(`পণ্য তালিকা লোড হয়নি — স্টক মূল্য দেখানো যাবে না (${prodRes.error.message})`);
        if (catRes.error) warnings.push(`ক্যাটাগরি তালিকা লোড হয়নি (${catRes.error.message})`);
        setLoadWarning(warnings.length ? 'সতর্কতা: ' + warnings.join('؛ ') + '। পেজ আবার খুলে দেখুন।' : null);

        const dedupedCompanies = dedupeCompanies(compRes.data || [], activeBusiness.id);
        setCompanies(dedupedCompanies);
        setSuppliers(supRes.data || []);
        if (!depotRes.error) setDepots(depotRes.data || []);
        if (!ledgerRes.error) {
          const byCompany: Record<string, any[]> = {};
          (ledgerRes.data || []).forEach((r: any) => {
            if (!r.company_id) return;
            (byCompany[r.company_id] = byCompany[r.company_id] || []).push(r);
          });
          const pawnaMap: Record<string, number> = {};
          // ডুপ্লিকেট row-এর আইডিতে বসা ledger-ও canonical কোম্পানির
          // পাওনায় ধরা হয় (বাদ গেলে নিট কম দেখাত)।
          dedupedCompanies.forEach((c) => {
            const rows = (c._mergedIds || [c.id]).flatMap((id) => byCompany[id] || []);
            pawnaMap[c.id] = pawnaBreakdownOf(rows).net;
          });
          setCompanyPawnaMap(pawnaMap);
        }
        if (!prodRes.error) {
          // ধাপ ৩: স্টক মূল্যের একটাই সংজ্ঞা — dedupeProducts-এর canonical
          // তালিকা থেকে কোম্পানির নাম ধরে (ডুপ্লিকেট কোম্পানি row থাকলেও
          // একটাই সংখ্যা, তালিকায় কোম্পানিও একবারই)।
          const attached = attachProductNames(prodRes.data || [], catRes.data || [], compRes.data || []);
          // স্টক মূল্য canonical কোম্পানি আইডি ধরে — একই নামের আলাদা
          // কোম্পানি থাকলেও একজনের স্টক অন্যজনের কার্ডে দ্বিগুণ নয়।
          const byCompanyId: Record<string, any[]> = {};
          dedupeProducts(attached as any, activeBusiness.id).forEach((prod: any) => {
            const owner = dedupedCompanies.find(c =>
              String(c.id) === String(prod.company_id || '')
              || (c._mergedIds || []).includes(String(prod.company_id || '')));
            const key = owner ? String(owner.id) : normalizeNameKey(prod.companies?.name);
            if (!key) return;
            (byCompanyId[key] = byCompanyId[key] || []).push(prod);
          });
          const map: Record<string, number> = {};
          Object.entries(byCompanyId).forEach(([key, rows]) => { map[key] = stockValueOf(rows, 'depot'); });
          setCompanyStockMap(map);
        }
      }
    } catch (error: any) {
      showToast("ডাটা লোড করতে সমস্যা হয়েছে: " + error.message, 'error');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [isDemoMode, activeBusiness?.id]);

  // আপডেট ২ — ট্রান্সফার পেজ থেকে এলে sessionStorage-এর কোম্পানি আইডি
  // একবার পড়ে (মুছে) সরাসরি ওই কোম্পানির প্রোফাইল খোলা হয়।
  const [transferCompanyId] = useState<string | null>(() => {
    try {
      const v = sessionStorage.getItem('transfer_company_profile_id');
      if (v) sessionStorage.removeItem('transfer_company_profile_id');
      return v;
    } catch { return null; }
  });
  useEffect(() => {
    if (!transferCompanyId || companies.length === 0) return;
    const found = companies.find(c => String(c.id) === String(transferCompanyId));
    if (found) { setActiveTab('companies'); setSelectedCompany(found); }
  }, [transferCompanyId, companies]);

  // আপডেট ২ — নির্ধারিত মাসিক ফি: পেজ খুললেই নীরবে বসে না। বাদ পড়া
  // মাসের (কোম্পানি তৈরির মাস থেকে চলতি মাস, সর্বোচ্চ ২৪ মাস) ফির
  // তালিকা — কোন মাসের কোন খাতে কত টাকা — দেখিয়ে নিশ্চিতকরণ নেওয়া
  // হয়; Hazrat "ফি বসান" চাপলেই পাওনা খাতে বসে। একই মাসে দুইবার
  // বসা আটকায়: (১) বসানোর আগে ও বসানোর মুহূর্তে আবার existing চেক
  // (company+category+period_key, business নির্বিশেষে), (২) DB partial
  // unique index (update2-company.sql / 2026-12-18-07 SQL) — 23505
  // এলে "আগেই বসেছে" ধরে বাদ, (৩) ডাবল-ক্লিক গার্ড, (৪) ডেমোতে
  // লোকাল ledger-এ একই চেক।
  const periodsForCompany = (c: any): string[] => {
    const now = new Date();
    let start = new Date(now.getFullYear(), now.getMonth(), 1);
    const created = c?.created_at ? new Date(c.created_at) : null;
    if (created && !isNaN(created.getTime())) {
      start = new Date(created.getFullYear(), created.getMonth(), 1);
      const cap = new Date(now.getFullYear(), now.getMonth() - 23, 1);
      if (start < cap) start = cap;
    }
    const out: string[] = [];
    const cur = new Date(start);
    while (cur <= new Date(now.getFullYear(), now.getMonth(), 1)) {
      out.push(`${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, '0')}`);
      cur.setMonth(cur.getMonth() + 1);
    }
    return out.length ? out : [currentPeriodKey()];
  };

  useEffect(() => {
    if (companies.length === 0) return;
    const withFees = companies.filter(c => monthlyFeesOf(c).length > 0);
    if (withFees.length === 0) { setPendingFees([]); return; }
    // signature শুধু ফি-সেটিং/কোম্পানি/মাস দিয়ে — পেমেন্টে due বদলালে
    // আবার জিজ্ঞেস হয় না, ফি এডিট করলে হয়।
    const sig = `${isDemoMode ? 'demo' : activeBusiness?.id || ''}|${currentPeriodKey()}|` +
      withFees.map(c => `${c.id}:${monthlyFeesOf(c).map(f => `${f.category}=${f.amount}`).join(',')}:${String(c.created_at || '').slice(0, 7)}`).join(';');
    if (feeCheckSigRef.current === sig || dismissedFeeSigsRef.current.has(sig)) return;
    feeCheckSigRef.current = sig;
    const allCandidates: MonthlyFeeCandidate[] = withFees.flatMap(c =>
      periodsForCompany(c).flatMap(period =>
        monthlyFeesOf(c).map(fee => ({ companyId: String(c.id), companyName: c.name, category: fee.category, period, amount: fee.amount }))));
    let cancelled = false;
    (async () => {
      try {
        let missing = allCandidates;
        if (isDemoMode) {
          missing = allCandidates.filter(cand =>
            !demoCompanyLedger.some((r: any) => String(r.company_id) === cand.companyId
              && ledgerCategory(r) === cand.category && r.period_key === cand.period));
        } else {
          if (!activeBusiness?.id) { feeCheckSigRef.current = ''; return; }
          // ডুপ্লিকেট row-এর আইডিতে ফি বসে থাকলেও canonical কোম্পানির
          // ফি বসেছে ধরা হয় — দ্বিগুণ ফি নয়।
          const canonicalOf = new Map<string, string>();
          withFees.forEach(c => (c._mergedIds || [c.id]).forEach(id => canonicalOf.set(String(id), String(c.id))));
          const { data: existing, error: existErr } = await supabase.from('depot_company_ledger')
            .select('company_id, category, period_key')
            .in('company_id', [...canonicalOf.keys()])
            .not('period_key', 'is', null);
          if (existErr) throw existErr;
          const done = new Set((existing || []).map((r: any) =>
            `${canonicalOf.get(String(r.company_id)) || r.company_id}|${r.category}|${r.period_key}`));
          missing = allCandidates.filter(cand => !done.has(`${cand.companyId}|${cand.category}|${cand.period}`));
        }
        if (cancelled) return;
        setPendingFeeSig(sig);
        setPendingFees(missing);
      } catch (err: any) {
        if (!cancelled) setFeeNotice('মাসিক ফি বাদ পড়েছে কিনা যাচাই করা যায়নি: ' + update2ColumnError(err));
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companies, isDemoMode, activeBusiness?.id]);

  const dismissPendingFees = () => {
    if (pendingFeeSig) {
      dismissedFeeSigsRef.current.add(pendingFeeSig);
      try { sessionStorage.setItem('dismissed_monthly_fees', JSON.stringify([...dismissedFeeSigsRef.current])); } catch { /* ignore */ }
    }
    setFeeNotice(`মাসিক ফি এখন বসানো হয়নি (${toBangla(pendingFees.length)}টি এন্ট্রি বাকি)। পেজ আবার খুললে আবার জিজ্ঞেস করা হবে।`);
    setPendingFees([]);
  };

  const postPendingFees = async () => {
    if (feePostingRef.current || pendingFees.length === 0) return;
    feePostingRef.current = true;
    setIsPostingFees(true);
    const posted: MonthlyFeeCandidate[] = [];
    const already: MonthlyFeeCandidate[] = [];
    const failed: { cand: MonthlyFeeCandidate; error: string }[] = [];
    try {
      if (isDemoMode) {
        const { added, skipped } = demoAddCompanyLedgerRows(pendingFees.map(cand => ({
          company_id: cand.companyId,
          entry_type: cand.category, category: cand.category, period_key: cand.period,
          quantity: 0, amount: cand.amount,
          notes: `${CATEGORY_LABELS[cand.category]} — ${cand.period} মাসের নির্ধারিত ফি`,
          entry_date: `${cand.period}-01`,
        })));
        const keyOf = (companyId: string, category: string, period: string) => `${companyId}|${category}|${period}`;
        const addedKeys = new Set(added.map((r: any) => keyOf(String(r.company_id), r.category, r.period_key)));
        const skippedKeys = new Set(skipped.map((r: any) => keyOf(String(r.company_id), r.category, r.period_key)));
        pendingFees.forEach(cand => {
          const k = keyOf(cand.companyId, cand.category, cand.period);
          if (addedKeys.has(k)) posted.push(cand);
          else if (skippedKeys.has(k)) already.push(cand);
        });
        if (selectedCompany) setCompanyLedger(demoCompanyLedgerRows(selectedCompany.id));
      } else {
        if (!activeBusiness?.id) throw new Error('ব্যবসা লোড হয়নি — ফি বসানো যাবে না।');
        // বসানোর মুহূর্তে আবার চেক (অন্য ট্যাব/ডিভাইসে বসে গিয়ে থাকলে
        // দ্বিগুণ হবে না; DB unique index-ও আছে)।
        const canonicalOf = new Map<string, string>();
        companies.forEach(c => (c._mergedIds || [c.id]).forEach(id => canonicalOf.set(String(id), String(c.id))));
        const feeCompanyIds = [...new Set(pendingFees.flatMap(f =>
          companies.find(c => String(c.id) === f.companyId)?._mergedIds || [f.companyId]))];
        const { data: existing, error: existErr } = await supabase.from('depot_company_ledger')
          .select('company_id, category, period_key')
          .in('company_id', feeCompanyIds)
          .not('period_key', 'is', null);
        if (existErr) throw existErr;
        const done = new Set((existing || []).map((r: any) =>
          `${canonicalOf.get(String(r.company_id)) || r.company_id}|${r.category}|${r.period_key}`));
        for (const cand of pendingFees) {
          const key = `${cand.companyId}|${cand.category}|${cand.period}`;
          if (done.has(key)) { already.push(cand); continue; }
          const { error: insErr } = await supabase.from('depot_company_ledger').insert([{
            business_id: activeBusiness.id,
            company_id: cand.companyId,
            dealer_id: null,
            product_id: null,
            entry_type: cand.category,
            category: cand.category,
            period_key: cand.period,
            quantity: 0,
            amount: cand.amount,
            notes: `${CATEGORY_LABELS[cand.category]} — ${cand.period} মাসের নির্ধারিত ফি`,
            entry_date: `${cand.period}-01`,
          }]);
          if (!insErr) { posted.push(cand); done.add(key); }
          else if (insErr.code === '23505') already.push(cand);
          else failed.push({ cand, error: update2ColumnError(insErr) });
        }
      }
    } catch (err: any) {
      failed.push(...pendingFees.filter(c => !posted.includes(c) && !already.includes(c)).map(cand => ({ cand, error: update2ColumnError(err) })));
    } finally {
      feePostingRef.current = false;
      setIsPostingFees(false);
    }
    const totalPosted = posted.reduce((sum, r) => sum + r.amount, 0);
    const parts: string[] = [];
    if (posted.length > 0) parts.push(`মাসিক ফি পাওনা খাতে যোগ হয়েছে — ${feeDetailText(posted)}। মোট ৳${formatMoney(totalPosted)}।`);
    if (already.length > 0) parts.push(`${toBangla(already.length)}টি ফি আগেই বসানো ছিল, দ্বিগুণ বসানো হয়নি (${feeDetailText(already)})।`);
    if (failed.length > 0) parts.push(`${toBangla(failed.length)}টি ফি বসেনি: ${failed[0].error}`);
    setFeeNotice(parts.join(' ') || null);
    if (posted.length > 0) showToast(`মাসিক ফি যোগ হয়েছে: মোট ৳${formatMoney(totalPosted)} (${toBangla(posted.length)}টি এন্ট্রি)`);
    if (failed.length > 0) showToast(`কিছু মাসিক ফি বসেনি (${toBangla(failed.length)}টি)`, 'error');
    // ব্যর্থগুলো তালিকায় থাকে যাতে আবার চেষ্টা করা যায়; বাকিগুলো সরে যায়।
    setPendingFees(failed.map(f => f.cand));
    if (!isDemoMode && posted.length > 0) {
      fetchData();
      if (selectedCompany) fetchCompanyDetailsData(selectedCompany.id);
    }
  };


  // ✅ নির্বাচিত কোম্পানির লেজার, পণ্য ও ডিলার লোড করা
  const fetchCompanyDetailsData = async (companyId: string) => {
    try {
      if (isDemoMode) {
        setDepotProducts(demoDepotProductRows());
        setDepotDealers(demoDepotDealers.map((d: any) => ({ ...d })));
        setCompanyLedger(demoCompanyLedgerRows(companyId));
        return;
      }
      if (!activeBusiness?.id) return;

      const company = companies.find(c => String(c.id) === String(companyId));
      const ledgerCompanyIds = company?._mergedIds || [companyId];
      const [ledgerRes, prodRes, catRes, dealRes] = await Promise.all([
        supabase.from('depot_company_ledger').select('*').eq('business_id', activeBusiness.id).in('company_id', ledgerCompanyIds).order('created_at', { ascending: false }),
        // embed join নয় — plain পণ্য/ক্যাটাগরি, নাম আইডি-ম্যাপে।
        supabase.from('products').select('*').in('business_id', allBizIds).order('name'),
        supabase.from('categories').select('id, name').in('business_id', allBizIds),
        supabase.from('dealers').select('id, name, due_balance').eq('business_id', activeBusiness.id).order('name')
      ]);

      const warnings: string[] = [];
      if (ledgerRes.error) warnings.push(`কোম্পানির লেজার লোড হয়নি (${ledgerRes.error.message})`);
      else setCompanyLedger(ledgerRes.data || []);
      if (prodRes.error) warnings.push(`পণ্য তালিকা লোড হয়নি (${prodRes.error.message})`);
      else {
        if (catRes.error) warnings.push(`ক্যাটাগরি তালিকা লোড হয়নি (${catRes.error.message})`);
        setDepotProducts(dedupeProducts(
          attachProductNames(prodRes.data || [], catRes.data || [], companies) as any,
          activeBusiness.id,
        ));
      }
      if (dealRes.error) warnings.push(`ডিলার তালিকা লোড হয়নি (${dealRes.error.message})`);
      else setDepotDealers(dealRes.data || []);
      if (warnings.length) {
        setLoadWarning('সতর্কতা: ' + warnings.join('؛ ') + '। পেজ আবার খুলে দেখুন।');
      }
    } catch (err: any) {
      setLoadWarning('সতর্কতা: কোম্পানির বিস্তারিত লোড হয়নি (' + (err?.message || err) + ')। পেজ আবার খুলে দেখুন।');
    }
  };

  useEffect(() => {
    if (selectedCompany) {
      fetchCompanyDetailsData(selectedCompany.id);
    } else {
      setCompanyLedger([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCompany?.id, isDemoMode, activeBusiness?.id]);

  // ✅ নির্বাচিত সাপ্লায়ারের ক্রয় (বাকিসহ) লোড করা — পুরনো বাকি আগে
  const fetchSupplierPurchases = async (supplierId: string) => {
    try {
      if (isDemoMode) { setSupplierPurchases(demoSupplierPurchases(supplierId)); return; }
      if (!activeBusiness?.id) return;
      const { data, error } = await supabase.from('purchases')
        .select('id, total_amount, paid_amount, due_amount, purchase_date')
        .eq('business_id', activeBusiness.id)
        .eq('supplier_id', supplierId)
        .is('deleted_at', null)
        .order('purchase_date', { ascending: true });
      if (error) {
        setLoadWarning(`সতর্কতা: সাপ্লায়ারের ক্রয় তালিকা লোড হয়নি (${error.message})। পেজ আবার খুলে দেখুন।`);
        return;
      }
      setSupplierPurchases(data || []);
    } catch (err: any) {
      setLoadWarning('সতর্কতা: সাপ্লায়ারের ক্রয় তালিকা লোড হয়নি (' + (err?.message || err) + ')।');
    }
  };

  useEffect(() => {
    if (selectedSupplier) {
      fetchSupplierPurchases(selectedSupplier.id);
    } else {
      setSupplierPurchases([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSupplier?.id, isDemoMode, activeBusiness?.id]);

  const openActionModal = (type: 'direct_delivery' | 'damage_return' | 'payment' | 'commission') => {
    setActionForm({ dealerId: '', productId: '', quantity: '', amount: '', notes: '' });
    setCartLines([{ productId: '', quantity: '1' }]);
    setDestType('dealer');
    setDestDepotId('');
    setPaymentMethod('cash');
    setPaymentDate(new Date().toISOString().split('T')[0]);
    setCommissionDupConfirmed(false);
    setActionModal(type);
  };

  const getEntryLabel = (rowOrType: any) => {
    const cat = typeof rowOrType === 'string'
      ? (rowOrType === 'commission' ? 'ton_commission' : rowOrType)
      : ledgerCategory(rowOrType);
    return CATEGORY_LABELS[cat] || ledgerCategoryLabel(cat);
  };

  // কার্ট লাইনগুলো পণ্যের purchase_price দরে মূল্যায়ন (হাতে টাকার ঘর নয়)।
  const cartPricedLines = cartLines
    .filter(l => l.productId)
    .map(l => {
      const prod = depotProducts.find((x: any) => String(x.id) === String(l.productId));
      const quantity = clampQty(l.quantity);
      const rate = toMoney(prod?.purchase_price);
      return { productId: l.productId, name: prod?.name || 'পণ্য', quantity, rate, total: quantity * rate, stock: Number(prod?.depot_stock_quantity || 0) };
    });
  const cartTotal = cartPricedLines.reduce((sum, l) => sum + l.total, 0);

  const handleSaveCompanyAction = async () => {
    if (!selectedCompany || !actionModal) return;
    if (actionModal === 'payment' && paymentMethod === 'bank' && !paymentBank.trim()) {
      return showToast('কোন ব্যাংক তা বেছে নিন', 'error');
    }
    const today = new Date().toISOString().split('T')[0];

    // --- যাচাই ---
    let lines: typeof cartPricedLines = [];
    let total = 0;
    let destinationLabel = '';
    if (actionModal === 'direct_delivery' || actionModal === 'damage_return') {
      lines = cartPricedLines;
      if (lines.length === 0) return showToast('অন্তত একটি পণ্য যোগ করুন', 'error');
      // একই পণ্য একাধিক লাইনে থাকলে মোট পরিমাণ স্টকের বেশি হলে ব্লক।
      const qtyByProduct = new Map<string, number>();
      lines.forEach(l => qtyByProduct.set(l.productId, (qtyByProduct.get(l.productId) || 0) + l.quantity));
      for (const l of lines) {
        if ((qtyByProduct.get(l.productId) || 0) > l.stock) {
          return showToast(`${l.name}: স্টকে আছে ${toBangla(l.stock)}টি — তার বেশি দেওয়া যাবে না`, 'error');
        }
        // M-6: অন্য কোম্পানির পণ্য এই কোম্পানির নামে যাবে না।
        const prodRow = depotProducts.find((x: any) => String(x.id) === String(l.productId));
        const sameCompany = prodRow && (String(prodRow.company_id || '') === String(selectedCompany.id)
          || (selectedCompany._mergedIds || []).includes(String(prodRow.company_id || ''))
          || normalizeNameKey(prodRow.companies?.name) === normalizeNameKey(selectedCompany.name));
        if (prodRow && !sameCompany) {
          return showToast(`${l.name} এই কোম্পানির পণ্য নয় — অন্য কোম্পানির পণ্য এই কোম্পানির নামে পাঠানো/ফেরত দেওয়া যাবে না`, 'error');
        }
        // M-7: ক্রয়মূল্য ০ হলে মাল ফ্রি বেরিয়ে যেত — আটকানো হলো।
        if (l.rate <= 0) {
          return showToast(`${l.name}-এর ক্রয়মূল্য সেট করা নেই (৳০) — আগে প্রোডাক্টে দাম দিন, তারপর পাঠান/ফেরত দিন`, 'error');
        }
      }
      total = cartTotal;
      if (actionModal === 'direct_delivery') {
        if (destType === 'dealer') {
          const dealer = depotDealers.find(d => d.id === actionForm.dealerId);
          if (!dealer) return showToast('ডিলার নির্বাচন করুন', 'error');
          destinationLabel = `ডিলার: ${dealer.name}`;
        } else {
          const depot = depots.find(d => String(d.id) === String(destDepotId));
          if (!depot) return showToast('গন্তব্য ডিপো নির্বাচন করুন', 'error');
          destinationLabel = `ডিপো: ${depot.name}`;
        }
      } else {
        // ড্যামেজ রিটার্ন শুধু ডিপো থেকে — ডিলার উৎস অপশন নেই।
        destinationLabel = 'ডিপো স্টক থেকে';
      }
    }

    // ম্যানুয়াল কমিশনেও মাল গ্রহণের একই নিয়ম: ভগ্নাংশ টন চলবে
    // (৩ দশমিক পর্যন্ত), floor নয়।
    const commissionQty = Math.max(0, Math.round((Number(actionForm.quantity) || 0) * 1000) / 1000);
    const commissionRate = actionModal === 'commission'
      ? (commissionQty <= 100 ? Number(selectedCompany.commission_rate_upto_100 || 0) : Number(selectedCompany.commission_rate_above_100 || 0))
      : 0;
    const amt = actionModal === 'commission' ? toMoney(commissionQty * commissionRate) : toMoney(actionForm.amount);

    if (actionModal === 'commission') {
      if (commissionQty <= 0) return showToast('কমিশনের জন্য সঠিক পরিমাণ (টন) দিন', 'error');
      if (commissionRate <= 0) return showToast('এই কোম্পানির কমিশন রেট সেভ করা নেই — প্রোফাইল থেকে রেট দিন', 'error');
      // M-8: একই দিনে একই টনের কমিশন ইতিমধ্যে থাকলে দ্বিগুণ বসার
      // সতর্কবার্তা — নিশ্চিত হলে আবার সেভ চাপলে তবেই বসবে।
      const dup = companyLedger.some((r: any) =>
        ledgerCategory(r) === 'ton_commission' &&
        String(r.entry_date || '').slice(0, 10) === today &&
        Math.round(Number(r.quantity || 0) * 1000) / 1000 === commissionQty &&
        toMoney(r.amount) === amt);
      if (dup && !commissionDupConfirmed) {
        setCommissionDupConfirmed(true);
        return showToast('সতর্কতা: আজ একই টনের একই অঙ্কের টন কমিশন ইতিমধ্যে বসেছে — দ্বিগুণ হয়ে যেতে পারে। নিশ্চিত হলে আবার সেভ চাপুন।', 'error');
      }
    }
    if (actionModal === 'payment' && amt <= 0) return showToast('সঠিক টাকার পরিমাণ দিন', 'error');
    // ধাপ ৫: ভবিষ্যৎ তারিখে পেমেন্ট বসবে না।
    if (actionModal === 'payment' && paymentDate && paymentDate > today) return showToast('ভবিষ্যৎ তারিখে পেমেন্ট দেওয়া যাবে না — আজ বা আগের তারিখ দিন', 'error');

    setIsSavingAction(true);
    let paymentNewDue: number | null = null;
    try {
      if (!isDemoMode && !activeBusiness?.id) throw new Error('ব্যবসা লোড হয়নি — সেভ করা যাবে না।');
      if (!isDemoMode && activeBusiness?.id) {
        // ক্ষতিপূরণমূলক rollback: ledger rows -> স্টক -> ডিলার বাকি /
        // কোম্পানি বাকি; পরের ধাপ ফেল করলে আগেরগুলো ফিরিয়ে নেওয়া হয়।
        const ledgerIds: string[] = [];
        const dealerLedgerIds: string[] = [];
        const stockPrev = new Map<string, number>();
        let dealerPrevDue: number | null = null;
        let companyPrevDue: number | null = null;
        let newCompanyDue: number | null = null;
        try {
          // স্টক/বাকির তাজা মান DB থেকে (লোকাল স্টেট পুরনো হতে পারে)।
          if (lines.length > 0) {
            const { data: freshRows, error: freshErr } = await supabase.from('products')
              .select('id, depot_stock_quantity, company_id, purchase_price').in('id', lines.map(l => l.productId));
            if (freshErr) throw freshErr;
            const freshMap = new Map<string, number>((freshRows || []).map((r: any) => [String(r.id), Number(r.depot_stock_quantity || 0)]));
            const qtyByProduct = new Map<string, number>();
            lines.forEach(l => qtyByProduct.set(l.productId, (qtyByProduct.get(l.productId) || 0) + l.quantity));
            const freshRowsById = new Map<string, any>((freshRows || []).map((r: any) => [String(r.id), r]));
            for (const l of lines) {
              const fr = freshRowsById.get(String(l.productId));
              const freshCompanyName = companies.find(c =>
                String(c.id) === String(fr?.company_id || '')
                || (c._mergedIds || []).includes(String(fr?.company_id || '')))?.name;
              if (fr && String(fr.company_id || '') !== String(selectedCompany.id)
                && !(selectedCompany._mergedIds || []).includes(String(fr.company_id || ''))
                && normalizeNameKey(freshCompanyName) !== normalizeNameKey(selectedCompany.name)) {
                throw new Error(`${l.name} এই কোম্পানির পণ্য নয় — পাঠানো/ফেরত দেওয়া যাবে না`);
              }
              if (fr && toMoney(fr.purchase_price) <= 0) {
                throw new Error(`${l.name}-এর ক্রয়মূল্য সেট করা নেই (৳০) — আগে দাম দিন`);
              }
              const avail = freshMap.get(String(l.productId)) ?? l.stock;
              if ((qtyByProduct.get(l.productId) || 0) > avail) {
                throw new Error(`${l.name}: স্টকে আছে ${toBangla(avail)}টি — তার বেশি দেওয়া যাবে না`);
              }
              if (!stockPrev.has(String(l.productId))) stockPrev.set(String(l.productId), avail);
            }
          }
          if (actionModal === 'payment') {
            const { data: compRow, error: compErr } = await supabase.from('companies').select('due_balance').eq('id', selectedCompany.id).single();
            if (compErr) throw compErr;
            companyPrevDue = Math.round(Number((compRow as any)?.due_balance || 0));
          }
          const dealer = actionModal === 'direct_delivery' && destType === 'dealer'
            ? depotDealers.find(d => d.id === actionForm.dealerId) : null;
          if (dealer) {
            const { data: dlrRow, error: dlrErr } = await supabase.from('dealers').select('due_balance').eq('id', dealer.id).single();
            if (dlrErr) throw dlrErr;
            dealerPrevDue = Math.round(Number((dlrRow as any)?.due_balance || 0));
          }

          const insertLedger = async (row: any) => {
            let { data, error } = await supabase.from('depot_company_ledger').insert([row]).select('id').single();
            if (error && /bank_name/i.test(String(error.message || ''))) {
              const { bank_name: _b, ...rest } = row;
              ({ data, error } = await supabase.from('depot_company_ledger').insert([rest]).select('id').single());
            }
            if (error) throw error;
            if ((data as any)?.id) ledgerIds.push((data as any).id);
          };

          if (actionModal === 'direct_delivery' || actionModal === 'damage_return') {
            // প্রতি লাইনে ledger row, category অনুযায়ী।
            for (const l of lines) {
              await insertLedger({
                business_id: activeBusiness.id,
                company_id: selectedCompany.id,
                dealer_id: actionModal === 'direct_delivery' && destType === 'dealer' ? actionForm.dealerId : null,
                product_id: l.productId,
                entry_type: actionModal,
                category: actionModal,
                return_source: actionModal === 'damage_return' ? 'depot' : null,
                quantity: l.quantity,
                amount: l.total,
                notes: [destinationLabel, `পণ্য: ${l.name}`, `পরিমাণ: ${l.quantity} × ৳${l.rate}`, actionForm.notes].filter(Boolean).join(' | '),
                entry_date: today,
              });
            }
            // উৎস (ডিপো) স্টক কমে। গন্তব্য ডিপোর হিসাব এখানে হয় না
            // (Hazrat-এর পুরোনো সিদ্ধান্ত)।
            const qtyByProduct = new Map<string, number>();
            lines.forEach(l => qtyByProduct.set(l.productId, (qtyByProduct.get(l.productId) || 0) + l.quantity));
            for (const [prodId, qty] of qtyByProduct) {
              const { error: prodErr } = await supabase.from('products')
                .update({ depot_stock_quantity: (stockPrev.get(String(prodId)) ?? 0) - qty }).eq('id', prodId);
              if (prodErr) throw prodErr;
            }
            // M-18: ডিলার গন্তব্য হলে ডিলার-লেজারেও row পড়ে (প্রতি লাইন),
            // যাতে ডিলার প্রোফাইলের মোট-পাঠানো/ফেরতের হিসাব মেলে।
            if (actionModal === 'direct_delivery' && dealer) {
              for (const l of lines) {
                const { data: dlData, error: dlErr } = await supabase.from('depot_dealer_ledger').insert([{
                  business_id: activeBusiness.id,
                  dealer_id: dealer.id,
                  product_id: l.productId,
                  entry_type: 'transfer',
                  is_damaged: false,
                  quantity: l.quantity,
                  total_amount: l.total,
                  paid_amount: 0,
                  notes: `কোম্পানি থেকে সরাসরি ডেলিভারি (${selectedCompany.name}) | পণ্য: ${l.name} | পরিমাণ: ${l.quantity} × ৳${l.rate}`,
                  entry_date: today,
                }]).select('id').single();
                if (dlErr) throw dlErr;
                if ((dlData as any)?.id) dealerLedgerIds.push((dlData as any).id);
              }
            }
            // ডিলার গন্তব্য হলে ডিলারের বাকি মোট মূল্যে বাড়ে।
            if (dealer && dealerPrevDue !== null) {
              const { error: dealErr } = await supabase.from('dealers')
                .update({ due_balance: dealerPrevDue + total }).eq('id', dealer.id);
              if (dealErr) throw dealErr;
            }
          } else if (actionModal === 'payment') {
            // পেমেন্ট: due_balance -= amount; ক্যাশবক্সে লেখা হয় না।
            await insertLedger({
              business_id: activeBusiness.id,
              company_id: selectedCompany.id,
              dealer_id: null,
              product_id: null,
              entry_type: 'payment',
              category: 'payment',
              payment_method: paymentMethod,
              bank_name: paymentMethod === 'bank' ? paymentBank.trim() : null,
              quantity: 0,
              amount: amt,
              notes: [`মাধ্যম: ${paymentMethodLabel(paymentMethod, paymentBank)}`, actionForm.notes].filter(Boolean).join(' | '),
              entry_date: paymentDate || today,
            });
            newCompanyDue = (companyPrevDue ?? 0) - amt;
            const { error: compUpdErr } = await supabase.from('companies')
              .update({ due_balance: newCompanyDue }).eq('id', selectedCompany.id);
            if (compUpdErr) throw compUpdErr;
          } else if (actionModal === 'commission') {
            await insertLedger({
              business_id: activeBusiness.id,
              company_id: selectedCompany.id,
              dealer_id: null,
              product_id: null,
              entry_type: 'commission',
              category: 'ton_commission',
              quantity: commissionQty,
              amount: amt,
              notes: [`টন কমিশন: ${commissionQty} টন × ৳${commissionRate}/টন`, actionForm.notes].filter(Boolean).join(' | '),
              entry_date: today,
            });
          }
        } catch (stepErr: any) {
          for (const id of ledgerIds) await supabase.from('depot_company_ledger').delete().eq('id', id);
          for (const id of dealerLedgerIds) await supabase.from('depot_dealer_ledger').delete().eq('id', id);
          for (const [prodId, prev] of stockPrev) {
            await supabase.from('products').update({ depot_stock_quantity: prev }).eq('id', prodId);
          }
          if (dealerPrevDue !== null && actionForm.dealerId) {
            await supabase.from('dealers').update({ due_balance: dealerPrevDue }).eq('id', actionForm.dealerId);
          }
          if (companyPrevDue !== null && newCompanyDue !== null) {
            await supabase.from('companies').update({ due_balance: companyPrevDue }).eq('id', selectedCompany.id);
          }
          throw stepErr;
        }

        await fetchCompanyDetailsData(selectedCompany.id);
        if (newCompanyDue !== null) {
          paymentNewDue = newCompanyDue;
          setSelectedCompany({ ...selectedCompany, due_balance: newCompanyDue });
          setCompanies(prev => prev.map(c => c.id === selectedCompany.id ? { ...c, due_balance: newCompanyDue } : c));
        }
        fetchData();
      } else {
        // ডেমো: সব লেখা store-এ (ledger/স্টক/ডিলার বাকি/কোম্পানি বাকি)
        // — পেজ-লোকাল ledger নয়।
        const result = demoRecordCompanyAction({
          companyId: String(selectedCompany.id),
          type: actionModal,
          lines: lines.map(l => ({ productId: l.productId, name: l.name, quantity: l.quantity, rate: l.rate, total: l.total })),
          dealerId: actionModal === 'direct_delivery' && destType === 'dealer' ? actionForm.dealerId : undefined,
          destinationLabel,
          amount: amt,
          quantity: commissionQty,
          rate: commissionRate,
          notes: actionModal === 'payment'
            ? [`মাধ্যম: ${paymentMethodLabel(paymentMethod, paymentBank)}`, actionForm.notes].filter(Boolean).join(' | ')
            : actionModal === 'commission'
              ? [`টন কমিশন: ${commissionQty} টন × ৳${commissionRate}/টন`, actionForm.notes].filter(Boolean).join(' | ')
              : actionForm.notes,
          paymentMethod,
          entryDate: actionModal === 'payment' ? (paymentDate || today) : today,
        });
        if (actionModal === 'payment') paymentNewDue = result.newDue;
        const storeCompany = demoCompaniesList.find((c: any) => String(c.id) === String(selectedCompany.id));
        if (storeCompany) setSelectedCompany({ ...selectedCompany, due_balance: result.newDue });
        setCompanies(dedupeCompanies(demoForMode(demoCompaniesList, true).map((c: any) => ({ ...c })), activeBusiness?.id));
        setDepotProducts(demoDepotProductRows());
        setDepotDealers(demoDepotDealers.map((d: any) => ({ ...d })));
        setCompanyLedger(demoCompanyLedgerRows(selectedCompany.id));
      }

      if (actionModal === 'payment' && paymentNewDue !== null) {
        const netAfter = companyNetDisplay(pawna.net, paymentNewDue);
        showToast(`পেমেন্ট সেভ হয়েছে${isDemoMode ? ' (ডেমো)' : ''} — মোট পেমেন্ট এখন ৳${formatMoney(totalPaidToCompany + amt)}, ${netAfter.label} ৳${formatMoney(netAfter.value)}। কোম্পানি পেমেন্ট ক্যাশবক্সে যায় না।`);
      } else {
        showToast(`${getEntryLabel(actionModal)} সফলভাবে সেভ হয়েছে!`);
      }
      setActionModal(null);
      if (actionModal === 'direct_delivery' || actionModal === 'damage_return') {
        setReceipt({
          title: getEntryLabel(actionModal),
          companyName: selectedCompany.name,
          destination: destinationLabel,
          lines: lines.map(l => ({ name: l.name, quantity: l.quantity, rate: l.rate, total: l.total })),
          total,
          date: today,
          notes: actionForm.notes || undefined,
        });
      }
    } catch (error: any) {
      if (!isDemoMode && activeBusiness?.id) await fetchCompanyDetailsData(selectedCompany.id);
      showToast('সেভ করতে সমস্যা হয়েছে: ' + update2ColumnError(error), 'error');
    } finally {
      setIsSavingAction(false);
    }
  };

  // ✅ কোম্পানির সংক্ষিপ্ত হিসাব
  // Wave 2 (7b): শুধু এই কোম্পানির পণ্যই ধরা হয় — কোম্পানি ছাড়া পণ্য
  // (company_id খালি) আগে ভুল করে সব কোম্পানির ভ্যালুতে যোগ হতো।
  const companyStockValue = isDemoMode
    ? demoCompanyStockValue(selectedCompany?.name || '')
    : stockValueOf(
        depotProducts.filter(p => String(p.company_id || '') === String(selectedCompany?.id || '')
          || (selectedCompany?._mergedIds || []).includes(String(p.company_id || ''))
          || (!p.company_id && normalizeNameKey(p.companies?.name) === normalizeNameKey(selectedCompany?.name))),
        'depot',
      );

  // আপডেট ২ — পাওনা ভাঙন (খাত অনুযায়ী) ও নিট অবস্থা।
  const pawna = pawnaBreakdownOf(companyLedger);
  const totalCommission = pawna.byCategory['ton_commission'] || 0;
  const totalPaidToCompany = companyLedger
    .filter(l => ledgerCategory(l) === 'payment')
    .reduce((sum, l) => sum + Number(l.amount || 0), 0);
  const totalDirectDelivery = companyLedger
    .filter(l => ledgerCategory(l) === 'direct_delivery')
    .reduce((sum, l) => sum + Number(l.amount || 0), 0);
  const receivableFromCompany = pawna.net;
  const companyDueRaw = Math.round(Number(selectedCompany?.due_balance || 0));
  // নিট অবস্থা: পাওনা − বাকি (অগ্রিম থাকলে due ঋণাত্মক, নিট বাড়ে)।
  const netPosition = pawna.net - companyDueRaw;

  // ✅ সাপ্লায়ারের সংক্ষিপ্ত হিসাব — মোট ক্রয় দলিল থেকে (ডেমোতেও store-এর
  // ক্রয়), কিন্তু মোট বাকি সবসময় due_balance থেকে: দলিলের due_amount
  // যোগ করলে পূর্বের বাকি/অগ্রিম/ম্যানুয়াল বাকি বাদ পড়ে বা দ্বিগুণ হয়।
  const supplierTotalPurchased = supplierPurchases.reduce((sum, p) => sum + Number(p.total_amount || 0), 0);
  const supplierDueRaw = Math.round(Number(selectedSupplier?.due_balance || 0));

  // Wave 2 (7f): কমিশন মডালে দেখানো স্বয়ংক্রিয় হিসাব (সেভ করা রেট থেকে)।
  const commissionQtyShown = Math.max(0, Math.round((Number(actionForm.quantity) || 0) * 1000) / 1000);
  const commissionRateShown = commissionQtyShown <= 100
    ? Number(selectedCompany?.commission_rate_upto_100 || 0)
    : Number(selectedCompany?.commission_rate_above_100 || 0);
  const commissionAmtShown = toMoney(commissionQtyShown * commissionRateShown);

  // ✅ ফাইল দেখার ফাংশন
  const handleViewDocument = async (fileKey: string) => {
    try {
      setLoadingDocKey(fileKey);
      let url = fileKey;
      
      if (!fileKey.startsWith('http')) {
        url = await getUpstashFileUrl(fileKey);
      }

      // ✅ নতুন ট্যাবে ফাইল ওপেন করার জন্য (ডাউনলোড হবে না)
      const link = document.createElement('a');
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.click();
      
    } catch (error: any) {
      showToast('ফাইল দেখতে সমস্যা হয়েছে: ' + error.message, 'error');
    } finally {
      setLoadingDocKey(null);
    }
  };

  // ✅ সাপ্লায়ার পেমেন্ট — সবচেয়ে পুরনো বাকি ক্রয়ে আগে প্রয়োগ
  const handleSaveSupplierPayment = async () => {
    if (!selectedSupplier) return;
    // Step 2 — MONEY: পেমেন্টের অঙ্ক পূর্ণ টাকায় গোল করা হয়।
    const amt = toMoney(supplierPaymentAmount);
    if (amt <= 0) return showToast('সঠিক টাকার পরিমাণ দিন', 'error');
    if (supplierPayMethod === 'bank' && !supplierPayBank.trim()) return showToast('কোন ব্যাংক তা বেছে নিন', 'error');

    setIsSavingSupplierPayment(true);
    try {
      if (!isDemoMode && !activeBusiness?.id) throw new Error('ব্যবসা লোড হয়নি — সেভ করা যাবে না।');
      if (!isDemoMode && activeBusiness?.id) {
        // Step 2 item 4: এটি একটি লুপে অনেকগুলো purchases আপডেট করে, তারপর
        // supplier-এর বাকি আপডেট করে। মাঝপথে কোনো ধাপ ফেল করলে ইতিমধ্যে
        // প্রয়োগ হওয়া পেমেন্টগুলো আগের paid/due-তে ফিরিয়ে নেওয়া হয়
        // (প্রতিটি ফেরতই এই ফাইলে আগেই থাকা একটিমাত্র update)।
        const applied: { id: string; paid: number; due: number }[] = [];
        const allocations: { doc_id: string; amount: number }[] = [];
        let supplierPrevDue: number | null = null;
        try {
          // M-20: তাজা বাকি + তাজা ক্রয় তালিকা পড়ে তারপর প্রয়োগ।
          const [{ data: supRow, error: supRowErr }, { data: freshPurs, error: freshPurErr }] = await Promise.all([
            supabase.from('suppliers').select('due_balance').eq('id', selectedSupplier.id).single(),
            supabase.from('purchases').select('id, paid_amount, due_amount, purchase_date')
              .eq('business_id', activeBusiness.id).eq('supplier_id', selectedSupplier.id)
              .is('deleted_at', null).gt('due_amount', 0).order('purchase_date', { ascending: true }),
          ]);
          if (supRowErr) throw supRowErr;
          if (freshPurErr) throw freshPurErr;
          const freshDue = toSignedMoney((supRow as any)?.due_balance);
          let remaining = amt;
          for (const pur of (freshPurs || [])) {
            if (remaining <= 0) break;
            const due = toMoney(pur.due_amount);
            if (due <= 0) continue;
            const pay = Math.min(remaining, due);
            const prevPaid = toMoney(pur.paid_amount);
            const { error: purErr } = await supabase.from('purchases').update({
              paid_amount: prevPaid + pay,
              due_amount: due - pay,
            }).eq('id', pur.id);
            if (purErr) throw purErr;
            applied.push({ id: pur.id, paid: prevPaid, due });
            allocations.push({ doc_id: String(pur.id), amount: pay });
            remaining -= pay;
          }

          // Wave 2 (7e): বাকির বেশি দিলে বাড়তি টাকা অগ্রিম থাকে (ঋণাত্মক বাকি);
          // ক্রয়ের বাকিতে শুধু বাকি পর্যন্তই প্রয়োগ হয়, বাড়তি অগ্রিমে যায়।
          const newDue = freshDue - amt;
          supplierPrevDue = freshDue;
          const { error: supErr } = await supabase.from('suppliers').update({ due_balance: newDue }).eq('id', selectedSupplier.id);
          if (supErr) throw supErr;

          // পরিশোধের রেকর্ড (SQL 10): ক্যাশবক্সে টাকা পরিশোধের
          // তারিখেই উঠবে, মূল ক্রয়ের তারিখে নয়। টেবিল না থাকলে
          // পেমেন্ট থাকে, শুধু ক্যাশবক্সে ক্রয়ের তারিখে ওঠে।
          const recId = await insertDuePayment({
            businessId: activeBusiness.id,
            isDepot: true,
            partyKind: 'supplier',
            partyId: selectedSupplier.id,
            partyName: selectedSupplier.name,
            direction: 'out',
            amount: amt,
            allocations,
            paymentDate: localDateStr(),
            note: 'সাপ্লায়ার পেমেন্ট (কোম্পানি পেজ)',
            paymentMethod: supplierPayMethod,
            bankName: supplierPayBank,
          });
          if (!recId) {
            showToast('পেমেন্ট হয়েছে, কিন্তু পরিশোধের রেকর্ডের টেবিল ডাটাবেজে নেই বলে ক্যাশবক্সে টাকাটা মূল ক্রয়ের তারিখে উঠবে — সর্বশেষ SQL (১০) চালানো হয়েছে কিনা দেখুন।', 'error');
          }

          await fetchSupplierPurchases(selectedSupplier.id);
          await fetchData();
          setSelectedSupplier({ ...selectedSupplier, due_balance: newDue });
        } catch (stepErr: any) {
          for (const a of applied) {
            await supabase.from('purchases').update({ paid_amount: a.paid, due_amount: a.due }).eq('id', a.id);
          }
          if (supplierPrevDue !== null) {
            await supabase.from('suppliers').update({ due_balance: supplierPrevDue }).eq('id', selectedSupplier.id);
          }
          throw stepErr;
        }
      } else {
        // ডেমো store-এ পরিশোধ (বাকির বেশি দিলে বাড়তি অগ্রিম থাকে);
        // ডিপো ক্যাশবক্সে ওঠে। পেজের তালিকা store থেকেই তাজা হয়।
        if (!demoSuppliers.some((x: any) => String(x.id) === String(selectedSupplier.id))) {
          demoUpsertSupplier({ ...selectedSupplier, is_depot: true });
        }
        demoCollectOrPayDue({ kind: 'supplier', partyId: String(selectedSupplier.id), amount: amt, isDepot: true });
        const fresh = demoSuppliers.find((x: any) => String(x.id) === String(selectedSupplier.id));
        setSuppliers(demoForMode(demoSuppliers, true).map((x: any) => ({ ...x })));
        if (fresh) setSelectedSupplier({ ...selectedSupplier, due_balance: Math.round(Number(fresh.due_balance || 0)) });
        setSupplierPurchases(demoSupplierPurchases(selectedSupplier.id));
      }

      showToast('পেমেন্ট সফলভাবে সেভ হয়েছে!');
      setShowSupplierPaymentModal(false);
      setSupplierPaymentAmount('');
    } catch (error: any) {
      // Step 2 item 4: আংশিক প্রয়োগ হয়ে থাকলে তাজা অবস্থা আবার টানা হয়; সাকসেস নয়।
      if (!isDemoMode && activeBusiness?.id) {
        await fetchSupplierPurchases(selectedSupplier.id);
        await fetchData();
      }
      showToast('পেমেন্ট সেভ করতে সমস্যা হয়েছে: ' + error.message, 'error');
    } finally {
      setIsSavingSupplierPayment(false);
    }
  };

  // --- কোম্পানি সেভ ---
  const handleSaveCompany = async () => {
    if (!companyForm.name) return showToast('কোম্পানির নাম আবশ্যক', 'error');
    let phone2Fallback = false;
    setIsSaving(true);
    try {
      const editing = editingCompany;
      let uploadedImageUrl = companyUploads.existingLogo;
      let uploadedDocImage = companyUploads.existingDocImage;
      let uploadedDocKey = companyUploads.existingDoc;
      let uploadedExtraDocs = [...(companyUploads.existingExtraDocs || [])];

      if (!isDemoMode && !activeBusiness?.id) throw new Error('ব্যবসা লোড হয়নি — সেভ করা যাবে না।');
      if (!isDemoMode && activeBusiness?.id) {
        if (companyUploads.logoFile) uploadedImageUrl = await uploadImageToSupabase(companyUploads.logoFile, 'companies');
        if (companyUploads.docImageFile) uploadedDocImage = await uploadImageToSupabase(companyUploads.docImageFile, 'companies_docs');
        if (companyUploads.docFile) {
          const { fileKey } = await uploadPdfToUpstash(companyUploads.docFile);
          uploadedDocKey = fileKey;
        }
        if ((companyUploads.extraDocFiles || []).length) {
          uploadedExtraDocs = [...uploadedExtraDocs, ...(await uploadDocumentFiles(companyUploads.extraDocFiles, 'companies_docs'))];
        }

        const phones = splitPhones(companyForm.phone, companyForm.phone_2);
        const companyData = {
          business_id: activeBusiness.id,
          name: companyForm.name,
          // Step 2 — MONEY: কমিশন/ডিসকাউন্ট % ০–১০০-এ ক্ল্যাম্প; টাকার রেট পূর্ণ টাকায় গোল।
          commission: Math.min(100, Math.max(0, Number(companyForm.commission) || 0)),
          max_discount: Math.min(100, Math.max(0, Number(companyForm.maxDiscount) || 0)),
          contact_person: companyForm.contactPerson,
          phone: phones.phone,
          phone_2: phones.phone_2,
          address: companyForm.address,
          notes: companyForm.notes,
          // Wave 2 (7j): খালি ফিল্ড খালিই সেভ হয় (0) — কোনো হার্ডকোড ডিফল্ট নয়।
          commission_rate_upto_100: toMoney(companyForm.commission_upto_100),
          commission_rate_above_100: toMoney(companyForm.commission_above_100),
          loading_unloading_rate_per_ton: toMoney(companyForm.loading_rate),
          delivery_rent_per_ton: toMoney(companyForm.delivery_rate),
          transport_allowance_per_ton: toMoney(companyForm.transport_allowance),
          default_warehouse_rent: toMoney(companyForm.warehouse_rent),
          default_manager_salary: toMoney(companyForm.manager_salary),
          // আপডেট ২ — মাসিক নির্ধারিত ফি (ব্যবহারকারীর সেট করা; খালি = 0)।
          monthly_fixed_commission: toMoney(companyForm.monthly_fixed_commission),
          monthly_rent: toMoney(companyForm.monthly_rent),
          monthly_loading_fee: toMoney(companyForm.monthly_loading_fee),
          image_url: uploadedImageUrl,
          documents: buildCompanyDocuments(uploadedDocImage, uploadedDocKey, uploadedExtraDocs)
        };

        let savedCompany: { data: any; phone2Fallback: boolean };
        try {
          savedCompany = await saveRowWithPhone2('companies', companyData, editing?.id || null);
        } catch (err: any) { throw new Error(update2ColumnError(err)); }
        const data = savedCompany.data;
        phone2Fallback = savedCompany.phone2Fallback;
        if (data && editing) setCompanies(prev => prev.map(c => c.id === editing.id ? { ...c, ...data } : c));
        fetchData();
        // লিস্ট থেকে এডিট করলে লিস্টেই থাকা হয়; প্রোফাইল থেকে করলে প্রোফাইলে।
        if (data && (!editing || selectedCompany?.id === editing.id)) setSelectedCompany(data);
      } else {
        // Demo: আসল DB/স্টোরেজে লেখা নয় — শুধু এই সেশনের preview।
        if (companyUploads.logoFile) uploadedImageUrl = URL.createObjectURL(companyUploads.logoFile);
        if (companyUploads.docImageFile) uploadedDocImage = URL.createObjectURL(companyUploads.docImageFile);
        if (companyUploads.docFile) uploadedDocKey = URL.createObjectURL(companyUploads.docFile);
        uploadedExtraDocs = [...uploadedExtraDocs, ...(companyUploads.extraDocFiles || []).map(f => URL.createObjectURL(f))];
        const demoPhones = splitPhones(companyForm.phone, companyForm.phone_2);
        const newC: Company = {
          ...(editing || {}),
          ...companyForm,
          phone: demoPhones.phone, phone_2: demoPhones.phone_2,
          // এডিটে id ও বাকি আগেরটাই থাকে — আগে নতুন id তৈরি হয়ে
          // লোকাল ledger (পাওনা/পেমেন্ট) হারিয়ে যেত।
          due_balance: editing ? editing.due_balance : 0,
          id: editing ? editing.id : Date.now().toString(),
          commission: Number(companyForm.commission) || 0, 
          max_discount: Number(companyForm.maxDiscount) || 0, 
          contact_person: companyForm.contactPerson, 
          commission_rate_upto_100: Number(companyForm.commission_upto_100), 
          commission_rate_above_100: Number(companyForm.commission_above_100), 
          loading_unloading_rate_per_ton: Number(companyForm.loading_rate), 
          delivery_rent_per_ton: Number(companyForm.delivery_rate), 
          transport_allowance_per_ton: Number(companyForm.transport_allowance), 
          default_warehouse_rent: Number(companyForm.warehouse_rent), 
          default_manager_salary: Number(companyForm.manager_salary),
          monthly_fixed_commission: toMoney(companyForm.monthly_fixed_commission),
          monthly_rent: toMoney(companyForm.monthly_rent),
          monthly_loading_fee: toMoney(companyForm.monthly_loading_fee),
          image_url: uploadedImageUrl, 
          documents: buildCompanyDocuments(uploadedDocImage, uploadedDocKey, uploadedExtraDocs) 
        };
        if (editing) {
          setCompanies(prev => prev.map(c => c.id === editing.id ? newC : c));
          if (selectedCompany?.id === editing.id) setSelectedCompany(newC);
        } else {
          setCompanies([newC, ...companies]);
          setSelectedCompany(newC);
        }
        // store-এ লেখা হয় (notifyসহ), যাতে পরে এই কোম্পানির
        // পেমেন্ট/বাকি/ফি store-এর হিসাবেই যায়; তালিকা dedupe করে তাজা।
        demoUpsertCompany({ ...newC, is_depot: true });
        setCompanies(dedupeCompanies(demoForMode(demoCompaniesList, true).map((c: any) => ({ ...c })), activeBusiness?.id));
      }
      
      showToast((editingCompany ? 'কোম্পানি এডিট সেভ হয়েছে!' : 'কোম্পানি সফলভাবে সেভ হয়েছে!') + (phone2Fallback ? ' তবে নম্বর ২ আলাদা ঘরে সেভ হতে SQL ১৪ চালান — আপাতত দুই নম্বর এক ঘরেই রাখা হয়েছে, হারায়নি।' : ''));
      setShowCompanyModal(false);
      setIsEditingCompany(false); setEditingCompany(null);
      setCompanyUploads(emptyCompanyUploads());
    } catch (error: any) {
      showToast('সেভ করতে সমস্যা হয়েছে: ' + error.message, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  // --- সাপ্লায়ার সেভ ---
  const handleSaveSupplier = async () => {
    if (!supplierForm.name) return showToast('সাপ্লায়ারের নাম আবশ্যক', 'error');
    let phone2Fallback = false;
    setIsSaving(true);
    try {
      const editing = editingSupplier;
      let uploadedImageUrl = editing ? (editing.image_url || '') : '';
      // আগের ডকুমেন্ট থাকে, নতুনগুলো যোগ হয়।
      let uploadedDocs: string[] = Array.isArray(editing?.documents) ? [...editing.documents] : [];

      if (!isDemoMode && !activeBusiness?.id) throw new Error('ব্যবসা লোড হয়নি — সেভ করা যাবে না।');
      if (!isDemoMode && activeBusiness?.id) {
        if (supplierImage) uploadedImageUrl = await uploadImageToSupabase(supplierImage, 'suppliers');
        if (supplierDocs.length) {
          uploadedDocs = [...uploadedDocs, ...(await uploadDocumentFiles(supplierDocs, 'suppliers_docs'))];
        }

        const phones = splitPhones(supplierForm.phone, supplierForm.phone_2);
        const supplierData = {
          business_id: activeBusiness.id,
          name: supplierForm.name,
          phone: phones.phone,
          phone_2: phones.phone_2,
          address: supplierForm.address,
          due_balance: toSignedMoney(supplierForm.previousDue),
          notes: supplierForm.notes,
          image_url: uploadedImageUrl,
          documents: uploadedDocs
        };

        const savedSupplier = await saveRowWithPhone2('suppliers', supplierData, editing?.id || null);
        const data = savedSupplier.data;
        phone2Fallback = savedSupplier.phone2Fallback;
        if (data && editing) setSuppliers(prev => prev.map(x => x.id === editing.id ? { ...x, ...data } : x));
        fetchData();
        if (data && (!editing || selectedSupplier?.id === editing.id)) setSelectedSupplier(data);
      } else {
        const demoPhones = splitPhones(supplierForm.phone, supplierForm.phone_2);
        const newS: Supplier = { ...(editing || {}), ...supplierForm, phone: demoPhones.phone, phone_2: demoPhones.phone_2, id: editing ? editing.id : Date.now().toString(), due_balance: toSignedMoney(supplierForm.previousDue), image_url: supplierImage ? URL.createObjectURL(supplierImage) : uploadedImageUrl, documents: [...uploadedDocs, ...supplierDocs.map(f => f.name)] };
        if (editing) {
          setSuppliers(prev => prev.map(x => x.id === editing.id ? newS : x));
          if (selectedSupplier?.id === editing.id) setSelectedSupplier(newS);
        } else {
          setSuppliers([newS, ...suppliers]);
          setSelectedSupplier(newS);
        }
        demoUpsertSupplier({ ...newS, is_depot: true });
        setSuppliers(demoForMode(demoSuppliers, true).map((x: any) => ({ ...x })));
      }
      
      showToast((editingSupplier ? 'সাপ্লায়ার এডিট সেভ হয়েছে!' : 'সাপ্লায়ার সফলভাবে সেভ হয়েছে!') + (phone2Fallback ? ' তবে নম্বর ২ আলাদা ঘরে সেভ হতে SQL ১৪ চালান — আপাতত দুই নম্বর এক ঘরেই রাখা হয়েছে, হারায়নি।' : ''));
      setShowSupplierModal(false);
      setIsEditingSupplier(false); setEditingSupplier(null);
      setSupplierImage(null); setSupplierDocs([]);
    } catch (error: any) {
      showToast('সেভ করতে সমস্যা হয়েছে: ' + error.message, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const openEditCompany = (c: Company) => {
    const phones = splitPhones(c.phone, c.phone_2);
    setCompanyForm({
      name: c.name, commission: c.commission.toString(), maxDiscount: c.max_discount.toString(),
      contactPerson: c.contact_person || '', phone: phones.phone, phone_2: phones.phone_2, address: c.address || '', notes: c.notes || '',
      commission_upto_100: c.commission_rate_upto_100.toString(), commission_above_100: c.commission_rate_above_100.toString(),
      loading_rate: c.loading_unloading_rate_per_ton.toString(), delivery_rate: c.delivery_rent_per_ton.toString(),
      transport_allowance: (c.transport_allowance_per_ton ?? '').toString(),
      warehouse_rent: (c.default_warehouse_rent ?? '').toString(),
      manager_salary: (c.default_manager_salary ?? '').toString(),
      monthly_fixed_commission: (c.monthly_fixed_commission ?? '').toString(),
      monthly_rent: (c.monthly_rent ?? '').toString(),
      monthly_loading_fee: (c.monthly_loading_fee ?? '').toString()
    });
    setIsEditingCompany(true); setEditingCompany(c);
    const parsedDocs = parseCompanyDocuments(c.documents);
    setCompanyUploads({ ...emptyCompanyUploads(), existingLogo: c.image_url || '', existingDocImage: parsedDocs.docImage, existingDoc: parsedDocs.doc, existingExtraDocs: parsedDocs.extraDocs });
    setShowCompanyModal(true);
  };

  const openEditSupplier = (s: Supplier) => {
    const phones = splitPhones(s.phone, s.phone_2);
    setSupplierForm({ name: s.name, phone: phones.phone, phone_2: phones.phone_2, address: s.address || '', previousDue: s.due_balance.toString(), notes: s.notes || '' });
    setIsEditingSupplier(true); setEditingSupplier(s);
    setSupplierImage(null); setSupplierDocs([]);
    setShowSupplierModal(true);
  };

  // মুছা: soft-delete (deleted_at) — তালিকা fetch-এ deleted_at null
  // ফিল্টার থাকায় সঙ্গে সঙ্গে সরে যায়। কলাম এখনো না থাকলে (SQL চলেনি)
  // স্থায়ী মুছা, যাতে টেস্ট এন্ট্রি আটকে না থাকে; বার্তায় স্পষ্ট বলা হয়।
  const softDeleteRow = async (table: string, id: string): Promise<boolean> => {
    const { data, error } = await supabase.from(table).update({ deleted_at: new Date().toISOString() }).eq('id', id).select('id');
    if (!error) {
      if (!data || data.length === 0) throw new Error('রেকর্ডটি মোছা যায়নি — হয় আগেই মোছা, নয় অনুমতি নেই। পেজ রিফ্রেশ করে দেখুন।');
      return true;
    }
    const msg = String(error.message || '');
    if (/deleted_at/.test(msg) || error.code === 'PGRST204' || error.code === '42703') {
      throw new Error('রিসাইকেল বিনের ব্যবস্থা এখনো চালু হয়নি — SQL ১১ চালান, তারপর ডিলিট হবে। স্থায়ীভাবে মোছা হয়নি।');
    }
    throw error;
  };

  const handleDeleteCompany = async () => {
    if (!deleteTarget || deleteTarget.type !== 'company') return;
    const target = deleteTarget;
    setIsDeleting(true);
    try {
      if (!isDemoMode && !activeBusiness?.id) throw new Error('ব্যবসা লোড হয়নি।');
      let soft = true;
      if (isDemoMode) {
        demoDeleteCompany(target.id);
        setCompanies(dedupeCompanies(demoForMode(demoCompaniesList, true).map((c: any) => ({ ...c })), activeBusiness?.id));
      } else {
        soft = await softDeleteRow('companies', target.id);
        setCompanies(prev => prev.filter(c => c.id !== target.id));
        fetchData();
      }
      if (selectedCompany?.id === target.id) setSelectedCompany(null);
      setShowCompanyModal(false); setIsEditingCompany(false); setEditingCompany(null);
      setPendingFees(prev => prev.filter(f => f.companyId !== target.id));
      setDeleteTarget(null);
      showToast(soft ? `"${target.name}" মুছে ফেলা হয়েছে — তালিকা থেকে সরে গেছে।` : `"${target.name}" রিসাইকেল বিনে গেছে।`);
    } catch (error: any) { showToast('মুছতে সমস্যা: ' + error.message, 'error'); } finally { setIsDeleting(false); }
  };

  const handleDeleteSupplier = async () => {
    if (!deleteTarget || deleteTarget.type !== 'supplier') return;
    const target = deleteTarget;
    setIsDeleting(true);
    try {
      if (!isDemoMode && !activeBusiness?.id) throw new Error('ব্যবসা লোড হয়নি।');
      let soft = true;
      if (isDemoMode) {
        demoDeleteSupplier(target.id);
        setSuppliers(demoForMode(demoSuppliers, true).map((x: any) => ({ ...x })));
      }
      else {
        soft = await softDeleteRow('suppliers', target.id);
        setSuppliers(prev => prev.filter(x => x.id !== target.id));
        fetchData();
      }
      if (selectedSupplier?.id === target.id) setSelectedSupplier(null);
      setShowSupplierModal(false); setIsEditingSupplier(false); setEditingSupplier(null);
      setDeleteTarget(null);
      showToast(soft ? `"${target.name}" মুছে ফেলা হয়েছে — তালিকা থেকে সরে গেছে।` : `"${target.name}" রিসাইকেল বিনে গেছে।`);
    } catch (error: any) { showToast('মুছতে সমস্যা: ' + error.message, 'error'); } finally { setIsDeleting(false); }
  };

  const filteredCompanies = companies.filter(c => matchesSearch(searchQuery, c.name, c.contact_person, c.phone, c.phone_2));
  const filteredSuppliers = suppliers.filter(s => matchesSearch(searchQuery, s.name, s.phone, s.phone_2));

  // Wave 2 (7i) — তালিকাগুলোতে পেজিনেশন (২০টি করে)।
  const { page: compPage, setPage: setCompPage, totalPages: compTotalPages, pagedItems: pagedCompanies } = usePagination(filteredCompanies, `${activeTab}|${searchQuery}`);
  const { page: supPage, setPage: setSupPage, totalPages: supTotalPages, pagedItems: pagedSuppliers } = usePagination(filteredSuppliers, `${activeTab}|${searchQuery}`);
  // ধাপ E — খাত-ফিল্টার: মাল গ্রহণ / মাল পাঠানো / পেমেন্ট আলাদা,
  // বাকি সব খাত (কমিশন/ভাড়া/বেতন/ড্যামেজ/সমন্বয় ইত্যাদি) 'অন্যান্য'।
  const filteredCompanyLedger = companyLedger.filter(item => {
    if (ledgerFilter === 'all') return true;
    const cat = ledgerCategory(item);
    if (ledgerFilter === 'other') return !['goods_receipt', 'direct_delivery', 'payment'].includes(cat);
    return cat === ledgerFilter;
  });
  const { page: ledgerPage, setPage: setLedgerPage, totalPages: ledgerTotalPages, pagedItems: pagedCompanyLedger } = usePagination(filteredCompanyLedger, `${selectedCompany?.id || ''}|${ledgerFilter}`);
  const { page: purPage, setPage: setPurPage, totalPages: purTotalPages, pagedItems: pagedPurchases } = usePagination(supplierPurchases, selectedSupplier?.id || '');

  return (
    <div className="h-[100dvh] bg-da-depotBg text-da-textDark font-serif flex flex-col overflow-hidden w-full relative">
      

      <header className="bg-da-depotNavy text-white shadow-md shrink-0 z-40">
        <div className="px-3 py-2.5 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button 
              onClick={() => {
                if (selectedCompany) setSelectedCompany(null);
                else if (selectedSupplier) setSelectedSupplier(null);
                else onBack();
              }} 
              className="p-1.5 bg-white/10 rounded-lg hover:bg-white/20 transition"
            >
              <ArrowLeft size={20} />
            </button>
            <div>
              <h1 className="font-bold text-lg leading-tight">
                {selectedCompany ? 'কোম্পানি প্রোফাইল' : selectedSupplier ? 'সাপ্লায়ার প্রোফাইল' : 'কোম্পানি ও সাপ্লায়ার'}
              </h1><ModeBadge mode="depot" />
            </div>
          </div>
          {!selectedCompany && !selectedSupplier && (
            <button onClick={() => setShowHelpModal(true)} className="p-1.5 bg-white/10 rounded-lg hover:bg-white/20 transition"><HelpCircle size={18} /></button>
          )}
        </div>

        {!selectedCompany && !selectedSupplier && (
          <div className="flex px-2 pt-1">
            <button onClick={() => { setActiveTab('companies'); setSearchQuery(''); }} className={`flex-1 py-2 text-sm font-bold border-b-2 transition flex justify-center items-center gap-1.5 ${activeTab === 'companies' ? 'border-white text-white' : 'border-transparent text-white/60'}`}>
              <Building2 size={16}/> কোম্পানি
            </button>
            <button onClick={() => { setActiveTab('suppliers'); setSearchQuery(''); }} className={`flex-1 py-2 text-sm font-bold border-b-2 transition flex justify-center items-center gap-1.5 ${activeTab === 'suppliers' ? 'border-white text-white' : 'border-transparent text-white/60'}`}>
              <Truck size={16}/> সাপ্লায়ার
            </button>
          </div>
        )}
      </header>

      <main className="flex-1 overflow-y-auto p-2.5 flex flex-col gap-2.5 pb-24">
        {feeNotice && (
          <div className="bg-amber-50 border border-amber-300 rounded-xl px-3 py-2 flex items-start gap-2 shrink-0">
            <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5"/>
            <p className="flex-1 text-[11px] font-bold text-amber-900 leading-relaxed">{feeNotice}</p>
            <button onClick={() => setFeeNotice(null)} className="p-0.5 text-amber-700 shrink-0" aria-label="বন্ধ করুন"><X size={14}/></button>
          </div>
        )}

        {loadWarning && (
          <div className="bg-red-50 border border-red-300 rounded-xl px-3 py-2 flex items-start gap-2 shrink-0">
            <AlertTriangle size={16} className="text-red-600 shrink-0 mt-0.5"/>
            <p className="flex-1 text-[11px] font-bold text-red-900 leading-relaxed">{loadWarning}</p>
            <button onClick={() => setLoadWarning(null)} className="p-0.5 text-red-700 shrink-0" aria-label="বন্ধ করুন"><X size={14}/></button>
          </div>
        )}

        {/* ==================== লিস্ট ভিউ ==================== */}
        {!selectedCompany && !selectedSupplier && (
          <>
            <div className="bg-white border border-da-cardBorder rounded-xl px-3 py-2 flex items-center gap-2 shadow-sm shrink-0 mt-1">
              <Search size={18} className="text-da-textMuted" />
              <input 
                type="text" 
                placeholder={activeTab === 'companies' ? "কোম্পানি খুঁজুন..." : "সাপ্লায়ার খুঁজুন..."} 
                value={searchQuery} 
                onChange={e => setSearchQuery(e.target.value)} 
                className="w-full outline-none text-sm bg-transparent" 
              />
            </div>

            {activeTab === 'companies' && (
              <div className="flex justify-end gap-1 shrink-0">
                <button onClick={() => setCompanyView('list')} className={`p-1.5 rounded-lg border ${companyView === 'list' ? 'bg-da-depotNavy text-white border-da-depotNavy' : 'bg-white text-da-textMuted border-da-cardBorder'}`} aria-label="লিস্ট ভিউ"><List size={16}/></button>
                <button onClick={() => setCompanyView('card')} className={`p-1.5 rounded-lg border ${companyView === 'card' ? 'bg-da-depotNavy text-white border-da-depotNavy' : 'bg-white text-da-textMuted border-da-cardBorder'}`} aria-label="কার্ড ভিউ"><LayoutGrid size={16}/></button>
              </div>
            )}

            {isLoading ? (
              <div className="flex justify-center items-center mt-10"><Loader2 className="animate-spin text-da-depotBlue" size={32}/></div>
            ) : activeTab === 'companies' ? (
              <>
                {companyView === 'list' ? (
                <div className="flex flex-col gap-1.5">
                  {pagedCompanies.map(c => {
                    const pawnaNet = isDemoMode ? demoCompanyPawnaNet(c.id) : (companyPawnaMap[c.id] || 0);
                    const dueRaw = Math.round(Number(c.due_balance || 0));
                    const net = companyNetDisplay(pawnaNet, dueRaw);
                    return (
                  <div key={c.id} onClick={() => setSelectedCompany(c)} className="bg-white border border-da-cardBorder rounded-xl p-2.5 shadow-sm cursor-pointer active:scale-[0.98] transition-transform flex gap-2.5">
                    <div className="w-12 h-12 rounded-lg bg-da-depotBg flex items-center justify-center text-da-depotBlue shrink-0 overflow-hidden border border-da-cardBorder" title="কোম্পানির লোগো">
                      {c.image_url ? <img src={c.image_url} alt={`${c.name} লোগো`} className="w-full h-full object-cover"/> : <Building2 size={24}/>}
                    </div>
                    <div className="flex-1 min-w-0">
                      <h3 className="font-bold text-sm text-da-textDark truncate">{c.name}</h3>
                      <p className="text-[11px] text-da-textMuted truncate mt-0.5">যোগাযোগ: {c.contact_person || 'নেই'}{phonesOf(c).length ? ` • ${phonesOf(c).join(' / ')}` : ''}</p>
                      {phonesOf(c).map((num, idx) => {
                        const wa = normalizeWaNumber(num);
                        return (
                          <div key={idx} className="flex items-center gap-1.5 mt-1 text-[11px] font-bold text-da-textDark">
                            <Phone size={10} className="text-da-depotBlue shrink-0" />
                            <span className="flex-1 min-w-0 truncate">{c.contact_person ? `${c.contact_person} — ` : ''}{num}</span>
                            <a href={`tel:${num}`} onClick={e => e.stopPropagation()} className="flex items-center gap-1 text-[11px] font-bold text-white bg-da-green px-2 py-1 rounded-md shrink-0 active:scale-95 transition"><Phone size={11}/> কল</a>
                            {wa && <a href={`https://wa.me/${wa}`} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()} className="flex items-center gap-1 text-[11px] font-bold text-white bg-emerald-600 px-2 py-1 rounded-md shrink-0 active:scale-95 transition"><MessageCircle size={11}/> WhatsApp</a>}
                          </div>
                        );
                      })}
                      <div className="grid grid-cols-2 gap-1 mt-1.5 border-t border-da-cardBorder/50 pt-1.5 text-[11px] font-bold">
                        <div className="flex flex-col"><span className="text-da-textMuted">{net.label}</span><span className={net.cls}>৳{formatMoney(net.value)}</span></div>
                        <div className="flex flex-col"><span className="text-da-textMuted">স্টক মূল্য</span><span className="text-da-textDark">৳{formatMoney(isDemoMode ? demoCompanyStockValue(c.name) : (companyStockMap[c.id] || 0))}</span></div>
                        <p className="col-span-2 text-[10px] font-normal text-da-textMuted flex items-center gap-1">হিসাব: {netBreakdownText(pawnaNet, dueRaw)} = নিট ৳{formatMoney(net.value)} <InfoTip text="ড্যাশবোর্ডের দেনা মালের বাকির মোট; এখানে পাওনা মিলিয়ে নিট দেখানো হয়। নিট ধনাত্মক হলে আমি পাব, বাকি দিতে হবে না; ঋণাত্মক হলে আমাকে দিতে হবে।" /></p>
                      </div>
                      <div className="flex gap-1.5 mt-1.5">
                        <button onClick={(e) => { e.stopPropagation(); openEditCompany(c); }} className="flex items-center gap-1 text-da-depotBlue bg-da-depotBlue/10 px-2 py-1 rounded-md text-[11px] font-bold active:scale-95 transition"><Edit3 size={12}/> এডিট</button>
                      </div>
                    </div>
                  </div>
                    );
                  })}
                </div>
                ) : (
                <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                  {pagedCompanies.map(c => {
                    const pawnaNet = isDemoMode ? demoCompanyPawnaNet(c.id) : (companyPawnaMap[c.id] || 0);
                    const dueRaw = Math.round(Number(c.due_balance || 0));
                    const net = companyNetDisplay(pawnaNet, dueRaw);
                    return (
                  <div key={c.id} onClick={() => setSelectedCompany(c)} className="bg-white border border-da-cardBorder rounded-xl p-3 shadow-sm cursor-pointer active:scale-[0.98] transition-transform flex flex-col items-center text-center gap-1.5">
                    <div className="w-16 h-16 rounded-xl bg-da-depotBg flex items-center justify-center text-da-depotBlue shrink-0 overflow-hidden border border-da-cardBorder" title="কোম্পানির লোগো">
                      {c.image_url ? <img src={c.image_url} alt={`${c.name} লোগো`} className="w-full h-full object-cover"/> : <Building2 size={32}/>}
                    </div>
                    <h3 className="font-bold text-sm text-da-textDark truncate w-full">{c.name}</h3>
                    <p className="text-[11px] text-da-textMuted truncate w-full">যোগাযোগ: {c.contact_person || 'নেই'}{phonesOf(c).length ? ` • ${phonesOf(c).join(' / ')}` : ''}</p>
                    {phonesOf(c).map((num, idx) => {
                      const wa = normalizeWaNumber(num);
                      return (
                        <div key={idx} className="flex items-center gap-1.5 w-full text-[11px] font-bold text-da-textDark">
                          <Phone size={10} className="text-da-depotBlue shrink-0" />
                          <span className="flex-1 min-w-0 truncate text-left">{c.contact_person ? `${c.contact_person} — ` : ''}{num}</span>
                          <a href={`tel:${num}`} onClick={e => e.stopPropagation()} className="flex items-center gap-1 text-[11px] font-bold text-white bg-da-green px-2 py-1 rounded-md shrink-0 active:scale-95 transition"><Phone size={11}/> কল</a>
                          {wa && <a href={`https://wa.me/${wa}`} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()} className="flex items-center gap-1 text-[11px] font-bold text-white bg-emerald-600 px-2 py-1 rounded-md shrink-0 active:scale-95 transition"><MessageCircle size={11}/> WhatsApp</a>}
                        </div>
                      );
                    })}
                    <div className="w-full border-t border-da-cardBorder/50 pt-1.5 flex flex-col gap-0.5 text-[11px] font-bold">
                      <div className="flex justify-between"><span className="text-da-textMuted">{net.label}</span><span className={net.cls}>৳{formatMoney(net.value)}</span></div>
                      <div className="flex justify-between"><span className="text-da-textMuted">স্টক মূল্য</span><span className="text-da-textDark">৳{formatMoney(isDemoMode ? demoCompanyStockValue(c.name) : (companyStockMap[c.id] || 0))}</span></div>
                      <p className="text-[10px] font-normal text-da-textMuted text-left">হিসাব: {netBreakdownText(pawnaNet, dueRaw)} = নিট ৳{formatMoney(net.value)}</p>
                    </div>
                    <div className="flex gap-1.5 w-full">
                      <button onClick={(e) => { e.stopPropagation(); openEditCompany(c); }} className="flex-1 flex items-center justify-center gap-1 text-da-depotBlue bg-da-depotBlue/10 px-2 py-1 rounded-md text-[11px] font-bold active:scale-95 transition"><Edit3 size={12}/> এডিট</button>
                    </div>
                  </div>
                    );
                  })}
                </div>
                )}
                <Pagination page={compPage} totalPages={compTotalPages} onPageChange={setCompPage} />
              </>
            ) : (
              <>
                <div className="flex flex-col gap-1.5">
                  {pagedSuppliers.map(s => (
                  <div key={s.id} onClick={() => setSelectedSupplier(s)} className="bg-white border border-da-cardBorder rounded-xl p-2.5 shadow-sm flex items-center justify-between cursor-pointer active:scale-[0.98] transition-transform">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded-full bg-da-depotBg flex items-center justify-center text-da-depotBlue overflow-hidden shrink-0">
                        {s.image_url ? <img src={s.image_url} alt="" className="w-full h-full object-cover"/> : <Truck size={14}/>}
                      </div>
                      <div>
                        <h3 className="font-bold text-sm text-da-textDark">{s.name}</h3>
                        <p className="text-[11px] text-da-textMuted mt-0.5 flex items-center gap-1"><Phone size={10}/> {phonesOf(s).length ? phonesOf(s).join(' / ') : 'ফোন নেই'}</p>
                        {phonesOf(s).map((num, idx) => {
                          const wa = normalizeWaNumber(num);
                          return (
                            <div key={idx} className="flex items-center gap-1.5 mt-1 text-[11px] font-bold text-da-textDark">
                              <span className="truncate">{s.name} — {num}</span>
                              <a href={`tel:${num}`} onClick={e => e.stopPropagation()} className="flex items-center gap-1 text-[11px] font-bold text-white bg-da-green px-2 py-1 rounded-md shrink-0 active:scale-95 transition"><Phone size={11}/> কল</a>
                              {wa && <a href={`https://wa.me/${wa}`} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()} className="flex items-center gap-1 text-[11px] font-bold text-white bg-emerald-600 px-2 py-1 rounded-md shrink-0 active:scale-95 transition"><MessageCircle size={11}/> WhatsApp</a>}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <p className={`font-black text-[13px] ${dueDisplay(s.due_balance).cls}`}>৳{formatMoney(dueDisplay(s.due_balance).value)}</p>
                      <span className="text-[11px] font-bold text-da-textMuted">{dueDisplay(s.due_balance).label}</span>
                      <div className="flex gap-1 mt-1 justify-end">
                        <button onClick={(e) => { e.stopPropagation(); openEditSupplier(s); }} className="flex items-center gap-1 text-da-depotBlue bg-da-depotBlue/10 px-1.5 py-0.5 rounded text-[10px] font-bold active:scale-95 transition"><Edit3 size={11}/> এডিট</button>
                      </div>
                    </div>
                  </div>
                ))}
                </div>
                <Pagination page={supPage} totalPages={supTotalPages} onPageChange={setSupPage} />
              </>
            )}
          </>
        )}

        {/* ==================== কোম্পানি প্রোফাইল ভিউ ==================== */}
        {selectedCompany && (
          <div className="flex flex-col gap-2 animate-in zoom-in-95 duration-200">
            <div className="bg-white p-3 rounded-xl border border-da-cardBorder shadow-sm relative">
              <div className="absolute top-3 right-3 flex items-center gap-1.5">
                <button onClick={() => openEditCompany(selectedCompany)} className="flex items-center gap-1 text-da-depotBlue bg-da-depotBlue/10 px-2 py-1 rounded-md text-[11px] font-bold active:scale-95 transition"><Edit3 size={12}/> এডিট</button>
              </div>

              <div className="flex items-center gap-3 mb-2.5 pr-24">
                <div className="w-20 h-20 bg-da-depotBg rounded-xl flex items-center justify-center text-da-depotBlue border border-da-cardBorder overflow-hidden shrink-0" title="কোম্পানির লোগো">
                  {selectedCompany.image_url ? <img src={selectedCompany.image_url} alt={`${selectedCompany.name} লোগো`} className="w-full h-full object-cover"/> : <Building2 size={40}/>}
                </div>
                <div className="min-w-0">
                  <h2 className="font-black text-base text-da-textDark truncate">{selectedCompany.name}</h2>
                  <p className="text-[11px] text-da-textMuted truncate">যোগাযোগকারী: {selectedCompany.contact_person || 'নেই'}</p>
                </div>
              </div>

              {/* যোগাযোগকারীর প্রতিটি নম্বর আলাদা সারিতে — কল ও WhatsApp */}
              <div className="flex flex-col gap-1.5 mb-1.5">
                {phonesOf(selectedCompany).map((num, idx) => {
                  const wa = normalizeWaNumber(num as string);
                  return (
                    <div key={idx} className="flex items-center gap-1.5 bg-da-depotBg px-2 py-1.5 rounded-lg border border-da-cardBorder">
                      <Phone className="text-da-depotNavy shrink-0" size={12} />
                      <p className="flex-1 min-w-0 text-[11px] font-bold text-da-textDark truncate">{selectedCompany.contact_person ? `${selectedCompany.contact_person} — ` : ''}{num}</p>
                      <a href={`tel:${num}`} className="flex items-center gap-1 text-[11px] font-bold text-white bg-da-green px-2 py-1 rounded-md shrink-0 active:scale-95 transition"><Phone size={11}/> কল</a>
                      {wa && <a href={`https://wa.me/${wa}`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-[11px] font-bold text-white bg-emerald-600 px-2 py-1 rounded-md shrink-0 active:scale-95 transition"><MessageCircle size={11}/> WhatsApp</a>}
                    </div>
                  );
                })}
                {phonesOf(selectedCompany).length === 0 && (
                  <div className="flex items-center gap-1.5 bg-da-depotBg px-2 py-1.5 rounded-lg border border-da-cardBorder">
                    <Phone className="text-da-depotNavy shrink-0" size={12} />
                    <p className="text-[11px] font-bold text-da-textDark">ফোন নেই</p>
                  </div>
                )}
                {selectedCompany.address && (
                  <div className="flex items-center gap-1.5 bg-da-depotBg px-2 py-1.5 rounded-lg border border-da-cardBorder text-left">
                    <MapPin className="text-da-depotNavy shrink-0" size={12} />
                    <p className="text-[11px] font-bold text-da-textDark truncate">{selectedCompany.address}</p>
                  </div>
                )}
              </div>
              
              <div className="bg-da-depotBg px-2 py-1.5 rounded-lg border border-da-cardBorder text-left mb-1.5">
                <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-[11px] font-bold text-da-textDark">
                  <p>কমিশন (১০০টন): <span className="text-da-depotBlue">৳{formatMoney(selectedCompany.commission_rate_upto_100)}</span></p>
                  <p>কমিশন (১০০+): <span className="text-da-depotBlue">৳{formatMoney(selectedCompany.commission_rate_above_100)}</span></p>
                  <p>ভাড়া/টন (তথ্য): <span className="text-da-depotBlue">৳{formatMoney(selectedCompany.delivery_rent_per_ton)}</span></p>
                  <p>লোডিং/টন (তথ্য): <span className="text-da-depotBlue">৳{toBangla(selectedCompany.loading_unloading_rate_per_ton)}</span></p>
                  <p>ডিপো ভাড়া (মাসিক): <span className="text-da-depotBlue">৳{formatMoney(selectedCompany.default_warehouse_rent ?? 0)}</span></p>
                  <p>ম্যানেজার বেতন (মাসিক): <span className="text-da-depotBlue">৳{formatMoney(selectedCompany.default_manager_salary ?? 0)}</span></p>
                </div>
              </div>

              {selectedCompany.documents && selectedCompany.documents.length > 0 && (
                <div className="bg-da-depotBg px-2 py-1.5 rounded-lg border border-da-cardBorder text-left flex items-start gap-1.5">
                  <FileText size={14} className="text-da-depotNavy shrink-0 mt-0.5" />
                  <div className="flex flex-wrap gap-1.5 overflow-x-auto">
                    {selectedCompany.documents.map((doc, idx) => {
                      const isImg = String(doc).startsWith('img:');
                      const value = String(doc).replace(/^(img|doc):/, '');
                      return isImg ? (
                        <button key={idx} onClick={() => handleViewDocument(value)} className="block">
                          <img src={value} alt="কাগজপত্রের ছবি" className="w-16 h-16 object-cover rounded-lg border border-da-cardBorder" />
                        </button>
                      ) : (
                        <button key={idx} onClick={() => handleViewDocument(value)} disabled={loadingDocKey === value} className="text-[11px] font-bold text-da-depotBlue bg-white px-2 py-1 rounded border border-da-cardBorder whitespace-nowrap flex items-center gap-1 active:scale-95 transition">
                          {loadingDocKey === value ? <Loader2 size={10} className="animate-spin" /> : <ExternalLink size={10} />} ডকুমেন্ট দেখুন
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-3 gap-2 shrink-0">
              {/* Wave 2 (7k): কোম্পানির নামসহ স্টক-ইন স্ক্রিনে যাওয়া হয় — সেখানে
                  এই কোম্পানির পণ্যগুলো ফিল্টার করে দেখানো হয়। */}
              <button onClick={() => { try { sessionStorage.setItem('depot_stockin_ctx', JSON.stringify({ companyId: selectedCompany.id, companyName: selectedCompany.name })); } catch { /* ignore */ } onNavigate('purchase'); }} className="bg-da-depotBlue text-white py-2.5 px-2 rounded-lg font-bold shadow-sm flex items-center justify-center gap-1.5 active:scale-95 transition"><PackagePlus size={16}/> <span className="text-[11px]">মাল গ্রহণ</span></button>
              <button onClick={() => openActionModal('payment')} className="bg-da-green text-white py-2.5 px-2 rounded-lg font-bold shadow-sm flex items-center justify-center gap-1.5 active:scale-95 transition"><Wallet size={16}/> <span className="text-[11px]">পেমেন্ট</span></button>
              <button onClick={() => openActionModal('direct_delivery')} className="bg-da-depotAmber text-da-depotNavy py-2.5 px-2 rounded-lg font-bold shadow-sm flex items-center justify-center gap-1.5 active:scale-95 transition"><Send size={15}/> <span className="text-[10.5px] leading-tight">কোম্পানির অধীনে পাঠানো</span></button>
              <button onClick={() => openActionModal('damage_return')} className="bg-red-600 text-white py-2.5 px-2 rounded-lg font-bold shadow-sm flex items-center justify-center gap-1.5 active:scale-95 transition"><RotateCcw size={15}/> <span className="text-[11px]">ড্যামেজ মাল রিটার্ন</span></button>
            </div>

            <div className="bg-white rounded-xl border border-da-cardBorder shadow-sm p-2.5 shrink-0 mt-1">
              <h3 className="font-bold text-[11px] text-da-textDark mb-2 flex items-center gap-1.5 border-b border-da-cardBorder pb-1.5"><Clock size={14} className="text-da-depotBlue"/> লেনদেনের সংক্ষিপ্ত তথ্য</h3>
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                <div className="bg-white p-2 rounded-lg border border-da-cardBorder flex flex-col items-center text-center">
                  <span className="text-[11px] font-bold text-da-textMuted mb-0.5">বর্তমান স্টক মূল্য</span>
                  <span className="font-black text-sm text-da-depotBlue">৳{formatMoney(companyStockValue)}</span>
                </div>
                <div className="bg-white p-2 rounded-lg border border-da-cardBorder flex flex-col items-center text-center">
                  <span className="text-[11px] font-bold text-red-600 mb-0.5">{companyDueRaw < 0 ? 'অগ্রিম (কোম্পানিকে দেওয়া)' : 'মালের বাকি (কোম্পানিকে দিতে হবে)'}</span>
                  <span className={`font-black text-sm ${companyDueRaw < 0 ? 'text-da-green' : 'text-red-600'}`}>৳{formatMoney(Math.abs(companyDueRaw))}</span>
                </div>
                <div className="bg-white p-2 rounded-lg border border-da-cardBorder flex flex-col items-center text-center">
                  <span className="text-[11px] font-bold text-emerald-700 mb-0.5">{receivableFromCompany < 0 ? 'পাওনা খাত (সমন্বয় বেশি — ঋণাত্মক)' : 'পাওনা খাত (কমিশন/ভাড়া/বেতন ইত্যাদি)'}</span>
                  <span className={`font-black text-sm ${receivableFromCompany < 0 ? 'text-da-red' : 'text-emerald-700'}`}>৳{formatMoney(receivableFromCompany)}</span>
                </div>
                <div className="bg-white p-2 rounded-lg border border-da-cardBorder flex flex-col items-center text-center">
                  <span className="text-[11px] font-bold text-da-depotNavy mb-0.5">মোট পেমেন্ট করেছি</span>
                  <span className="font-black text-sm text-da-depotNavy">৳{formatMoney(totalPaidToCompany)}</span>
                </div>
                <div className="bg-white p-2 rounded-lg border border-da-cardBorder flex flex-col items-center text-center">
                  <span className="text-[11px] font-bold text-da-textMuted mb-0.5">ডিলার/ডিপোতে পাঠানো পণ্যের মোট মূল্য</span>
                  <span className="font-black text-sm text-da-textDark">৳{formatMoney(totalDirectDelivery)}</span>
                </div>
                <div className={`p-2 rounded-lg border flex flex-col items-center text-center border-da-cardBorder bg-white`}>
                  <span className={`text-[11px] font-bold mb-0.5 ${netPosition >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>{companyNetDisplay(receivableFromCompany, companyDueRaw).label}</span>
                  <span className={`font-black text-sm ${netPosition >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>৳ {toBangla(Math.abs(netPosition))}</span>
                </div>
                <p className="col-span-2 lg:col-span-3 text-[11px] font-bold text-da-textMuted bg-da-depotBg border border-da-cardBorder rounded-lg px-2 py-1.5 flex items-center gap-1">হিসাব: {netBreakdownText(receivableFromCompany, companyDueRaw)} = নিট ৳{formatMoney(Math.abs(netPosition))} <InfoTip text="নিট ধনাত্মক হলে আমি পাব, আলাদা করে বাকি দিতে হবে না; ঋণাত্মক হলে আমাকে দিতে হবে। কোম্পানি পেমেন্ট ক্যাশবক্সে যায় না; পেমেন্টে মালের বাকি কমে/অগ্রিম বাড়ে বলে নিট সঙ্গে সঙ্গে বদলায়।" /></p>
                {/* পাওনা খাত অনুযায়ী ভাঙন */}
                <div className="col-span-2 bg-da-depotBg p-2.5 rounded-lg border border-da-cardBorder">
                  <p className="text-[11px] font-bold text-da-depotNavy mb-1.5 border-b border-da-cardBorder pb-1">পাওনা ভাঙন (খাত অনুযায়ী)</p>
                  <div className="flex flex-col gap-1 text-[11px] font-bold text-da-textDark">
                    {PAWNA_CATEGORIES.map(cat => (
                      <div key={cat} className="flex justify-between">
                        <span className="text-da-textMuted">{CATEGORY_LABELS[cat]}</span>
                        <span>৳{formatMoney(pawna.byCategory[cat] || 0)}</span>
                      </div>
                    ))}
                    <div className="flex justify-between border-t border-da-cardBorder pt-1">
                      <span className="text-da-textMuted">পাওনা মোট (সমন্বয়ের আগে)</span>
                      <span>৳{formatMoney(pawna.gross)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-da-textMuted">মাল গ্রহণে সমন্বয় (বাদ)</span>
                      <span className="text-da-red">− ৳{formatMoney(pawna.goodsReceiptOffset)}</span>
                    </div>
                    <div className="flex justify-between border-t border-da-cardBorder pt-1">
                      <span>{pawna.net < 0 ? 'পাওনা খাতের নিট (ঋণাত্মক)' : 'পাওনা খাতের নিট'}</span>
                      <span className={pawna.net < 0 ? 'text-da-red' : 'text-emerald-700'}>৳{formatMoney(pawna.net)}</span>
                    </div>
                  </div>
                </div>
                <div className="col-span-2 bg-white p-2 rounded-lg border border-da-cardBorder flex items-center justify-between px-3">
                  <div className="flex flex-col text-left">
                    <span className="text-[11px] font-bold text-da-textMuted">মোট টন কমিশন (কোম্পানি থেকে)</span>
                    <span className="font-black text-sm text-da-depotNavy">৳{formatMoney(totalCommission)}</span>
                  </div>
                  <button onClick={() => openActionModal('commission')} className="bg-da-depotNavy text-white text-[11px] font-bold px-2.5 py-1.5 rounded-lg flex items-center gap-1 active:scale-95 transition">
                    <Percent size={12}/> + কমিশন যোগ
                  </button>
                </div>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-da-cardBorder shadow-sm p-2.5 shrink-0 mt-1">
              <h3 className="font-bold text-[11px] text-da-textDark mb-2 flex items-center gap-1.5 border-b border-da-cardBorder pb-1.5"><Clock size={14} className="text-da-depotBlue"/> সাম্প্রতিক কাজ</h3>
              <div className="flex gap-1.5 overflow-x-auto scrollbar-hide mb-2">
                {([['all', 'সব'], ['goods_receipt', 'মাল গ্রহণ'], ['direct_delivery', 'মাল পাঠানো'], ['payment', 'পেমেন্ট'], ['other', 'অন্যান্য']] as const).map(([key, label]) => (
                  <button key={key} onClick={() => setLedgerFilter(key)} className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold whitespace-nowrap transition ${ledgerFilter === key ? 'bg-da-depotNavy text-white border-da-depotNavy' : 'bg-white text-da-textMuted border-da-cardBorder'}`}>{label}</button>
                ))}
              </div>
              <div className="flex flex-col gap-1.5">
                {filteredCompanyLedger.length > 0 ? pagedCompanyLedger.map(item => (
                  <div
                    key={item.id}
                    onClick={() => setSelectedActivity({
                      rawId: item.id,
                      type: getEntryLabel(item),
                      date: formatDate(item.entry_date || item.created_at || ''),
                      amount: item.amount || 0,
                      details: item.notes || 'বিস্তারিত তথ্য নেই'
                    })}
                    className="bg-da-depotBg border border-da-cardBorder rounded-lg p-2 flex justify-between items-center cursor-pointer active:scale-[0.98] transition-transform"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-7 h-7 rounded-full bg-white border border-da-cardBorder flex items-center justify-center shrink-0">
                        {ledgerCategory(item) === 'direct_delivery' ? <Send size={13} className="text-da-depotAmber"/> : ledgerCategory(item) === 'damage_return' ? <RotateCcw size={13} className="text-red-600"/> : ledgerCategory(item) === 'ton_commission' ? <Percent size={13} className="text-amber-600"/> : <Wallet size={13} className="text-da-green"/>}
                      </div>
                      <div className="min-w-0">
                        <p className="font-bold text-[11px] text-da-textDark truncate">{getEntryLabel(item)}</p>
                        <p className="text-[11px] text-da-textMuted truncate mt-0.5">{item.entry_date ? formatDate(item.entry_date) : ''} {item.notes ? `• ${String(item.notes).replace(/manager_salary/g, 'ম্যানেজার বেতন').replace(/depot_rent/g, 'ডিপো ভাড়া').replace(/ton_commission/g, 'টন কমিশন').replace(/fixed_commission/g, 'নির্ধারিত মাসিক কমিশন').replace(/damage_return/g, 'ড্যামেজ মাল রিটার্ন')}` : ''}</p>
                      </div>
                    </div>
                    <div className="text-right shrink-0 pl-2 flex items-center gap-1.5">
                      <p className="font-black text-[11px] text-da-depotNavy">৳{formatMoney(item.amount || 0)}</p>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          const prodName = depotProducts.find((x: any) => String(x.id) === String(item.product_id))?.name;
                          setReceipt({
                            title: getEntryLabel(item),
                            companyName: selectedCompany.name,
                            lines: prodName || item.quantity ? [{ name: prodName || 'পণ্য', quantity: Number(item.quantity || 0), rate: Number(item.quantity) > 0 ? Math.round(Number(item.amount || 0) / Number(item.quantity)) : Number(item.amount || 0), total: Number(item.amount || 0) }] : [],
                            total: Number(item.amount || 0),
                            date: formatDate(item.entry_date || item.created_at || ''),
                            notes: item.notes || undefined,
                          });
                        }}
                        className="text-[11px] font-bold text-da-depotBlue bg-da-depotBlue/10 px-1.5 py-1 rounded active:scale-95 transition"
                      >রিসিট</button>
                    </div>
                  </div>
                )) : <div className="text-center text-[11px] text-da-textMuted py-4">{ledgerFilter === 'all' ? 'কোনো সাম্প্রতিক কাজ পাওয়া যায়নি।' : 'এই খাতে কোনো কাজ পাওয়া যায়নি।'}</div>}
              </div>
              {filteredCompanyLedger.length > 0 && <Pagination page={ledgerPage} totalPages={ledgerTotalPages} onPageChange={setLedgerPage} />}
            </div>
          </div>
        )}

        {/* ==================== সাপ্লায়ার প্রোফাইল ভিউ ==================== */}
        {selectedSupplier && (
          <div className="flex flex-col gap-2 animate-in zoom-in-95 duration-200">
            <div className="bg-white p-3 rounded-xl border border-da-cardBorder shadow-sm relative">
              <div className="absolute top-3 right-3 flex items-center gap-1.5">
                <button onClick={() => openEditSupplier(selectedSupplier)} className="flex items-center gap-1 text-da-depotBlue bg-da-depotBlue/10 px-2 py-1 rounded-md text-[11px] font-bold active:scale-95 transition"><Edit3 size={12}/> এডিট</button>
              </div>

              <div className="flex items-center gap-2.5 mb-2.5 pr-24">
                <div className="w-10 h-10 bg-da-depotBg rounded-full flex items-center justify-center text-da-depotBlue border border-da-cardBorder overflow-hidden shrink-0">
                  {selectedSupplier.image_url ? <img src={selectedSupplier.image_url} alt="" className="w-full h-full object-cover"/> : <Truck size={20}/>}
                </div>
                <div className="min-w-0"><h2 className="font-black text-base text-da-textDark truncate">{selectedSupplier.name}</h2></div>
              </div>

              {/* প্রতিটি নম্বর আলাদা সারিতে — কল ও WhatsApp */}
              <div className="flex flex-col gap-1.5 mb-1.5">
                {phonesOf(selectedSupplier).map((num, idx) => {
                  const wa = normalizeWaNumber(num);
                  return (
                    <div key={idx} className="flex items-center gap-1.5 bg-da-depotBg px-2 py-1.5 rounded-lg border border-da-cardBorder">
                      <Phone className="text-da-depotNavy shrink-0" size={12} />
                      <p className="flex-1 min-w-0 text-[11px] font-bold text-da-textDark truncate">{selectedSupplier.name} — {num}</p>
                      <a href={`tel:${num}`} className="flex items-center gap-1 text-[11px] font-bold text-white bg-da-green px-2 py-1 rounded-md shrink-0 active:scale-95 transition"><Phone size={11}/> কল</a>
                      {wa && <a href={`https://wa.me/${wa}`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-[11px] font-bold text-white bg-emerald-600 px-2 py-1 rounded-md shrink-0 active:scale-95 transition"><MessageCircle size={11}/> WhatsApp</a>}
                    </div>
                  );
                })}
                {phonesOf(selectedSupplier).length === 0 && (
                  <div className="flex items-center gap-1.5 bg-da-depotBg px-2 py-1.5 rounded-lg border border-da-cardBorder">
                    <Phone className="text-da-depotNavy shrink-0" size={12} />
                    <p className="text-[11px] font-bold text-da-textDark">ফোন নেই</p>
                  </div>
                )}
                {selectedSupplier.address && (
                  <div className="flex items-center gap-1.5 bg-da-depotBg px-2 py-1.5 rounded-lg border border-da-cardBorder text-left">
                    <MapPin className="text-da-depotNavy shrink-0" size={12} />
                    <p className="text-[11px] font-bold text-da-textDark truncate">{selectedSupplier.address}</p>
                  </div>
                )}
              </div>

              {selectedSupplier.documents && selectedSupplier.documents.length > 0 && (
                <div className="bg-da-depotBg px-2 py-1.5 rounded-lg border border-da-cardBorder text-left flex items-start gap-1.5">
                  <FileText size={14} className="text-da-depotNavy shrink-0 mt-0.5" />
                  <div className="flex flex-wrap gap-1.5 overflow-x-auto">
                    {selectedSupplier.documents.map((doc, idx) => (
                      <button key={idx} onClick={() => handleViewDocument(doc)} disabled={loadingDocKey === doc} className="text-[11px] font-bold text-da-depotBlue bg-white px-2 py-1 rounded border border-da-cardBorder whitespace-nowrap flex items-center gap-1 active:scale-95 transition">
                        {loadingDocKey === doc ? <Loader2 size={10} className="animate-spin" /> : <ExternalLink size={10} />} ডকুমেন্ট দেখুন
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-3 lg:grid-cols-5 gap-2 shrink-0">
              {/* Wave 2 (7k): সাপ্লায়ারসহ স্টক-ইন স্ক্রিনে যাওয়া হয় — সেখানে
                  এই সাপ্লায়ার আগেই সিলেক্ট করা থাকবে। */}
              <button onClick={() => { try { sessionStorage.setItem('depot_stockin_ctx', JSON.stringify({ supplierId: selectedSupplier.id })); } catch { /* ignore */ } onNavigate('purchase'); }} className="bg-da-depotBlue text-white py-2.5 rounded-lg font-bold shadow-sm flex items-center justify-center gap-1.5 active:scale-95 transition"><PackagePlus size={16}/> <span className="text-[11px]">মাল গ্রহণ</span></button>
              <button onClick={() => { setSupplierPaymentAmount(''); setShowSupplierPaymentModal(true); }} className="bg-da-green text-white py-2.5 rounded-lg font-bold shadow-sm flex items-center justify-center gap-1.5 active:scale-95 transition"><Wallet size={16}/> <span className="text-[11px]">পেমেন্ট</span></button>
            </div>

            <div className="bg-white rounded-xl border border-da-cardBorder shadow-sm p-2.5 shrink-0 mt-1">
              <h3 className="font-bold text-[11px] text-da-textDark mb-2 flex items-center gap-1.5 border-b border-da-cardBorder pb-1.5"><Clock size={14} className="text-da-depotBlue"/> লেনদেনের সংক্ষিপ্ত তথ্য</h3>
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                <div className="bg-white p-2 rounded-lg border border-da-cardBorder flex flex-col items-center text-center"><span className="text-[11px] font-bold text-da-textMuted mb-0.5">মোট ক্রয়</span><span className="font-black text-sm text-da-depotBlue">৳{formatMoney(supplierTotalPurchased)}</span></div>
                <div className="bg-white p-2 rounded-lg border border-da-cardBorder flex flex-col items-center text-center"><span className="text-[11px] font-bold text-red-600 mb-0.5">{supplierDueRaw < 0 ? 'অগ্রিম (সাপ্লায়ারকে)' : 'মোট বাকি'}</span><span className={`font-black text-sm ${supplierDueRaw < 0 ? 'text-da-green' : 'text-red-600'}`}>৳{formatMoney(Math.abs(supplierDueRaw))}</span></div>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-da-cardBorder shadow-sm p-2.5 shrink-0 mt-1">
              <h3 className="font-bold text-[11px] text-da-textDark mb-2 flex items-center gap-1.5 border-b border-da-cardBorder pb-1.5"><Clock size={14} className="text-da-depotBlue"/> সাম্প্রতিক কাজ</h3>
              <div className="flex flex-col gap-1.5">
                {supplierPurchases.length > 0 ? pagedPurchases.map(pur => (
                  <div
                    key={pur.id}
                    onClick={() => setSelectedActivity({
                      type: 'মাল গ্রহণ',
                      date: pur.purchase_date || '',
                      amount: pur.total_amount || 0,
                      details: `মোট: ৳${toBangla(pur.total_amount || 0)} • জমা: ৳${toBangla(pur.paid_amount || 0)} • বাকি: ৳${toBangla(pur.due_amount || 0)}`
                    })}
                    className="bg-da-depotBg border border-da-cardBorder rounded-lg p-2 flex justify-between items-center cursor-pointer active:scale-[0.98] transition-transform"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-7 h-7 rounded-full bg-white border border-da-cardBorder flex items-center justify-center shrink-0"><PackagePlus size={14} className="text-da-depotBlue"/></div>
                      <div className="min-w-0">
                        <p className="font-bold text-[11px] text-da-textDark truncate">মাল গ্রহণ</p>
                        <p className="text-[11px] text-da-textMuted truncate mt-0.5">{pur.purchase_date || ''} • জমা ৳{formatMoney(pur.paid_amount || 0)}</p>
                      </div>
                    </div>
                    <div className="text-right shrink-0 pl-2">
                      <p className="font-black text-[11px] text-da-depotNavy">৳{formatMoney(pur.total_amount || 0)}</p>
                      <p className="text-[11px] font-bold text-da-red">বাকি ৳{formatMoney(pur.due_amount || 0)}</p>
                    </div>
                  </div>
                )) : <div className="text-center text-[11px] text-da-textMuted py-4">কোনো সাম্প্রতিক কাজ পাওয়া যায়নি।</div>}
              </div>
              {supplierPurchases.length > 0 && <Pagination page={purPage} totalPages={purTotalPages} onPageChange={setPurPage} />}
            </div>
          </div>
        )}

      </main>

      {/* বটম বার */}
      {!selectedCompany && !selectedSupplier && (
        <div className="fixed bottom-0 left-0 w-full bg-white border-t border-da-cardBorder p-2.5 z-50">
          <button 
            onClick={() => {
              if (activeTab === 'companies') {
                setCompanyForm({ name: '', commission: '', maxDiscount: '', contactPerson: '', phone: '', phone_2: '', address: '', notes: '', commission_upto_100: '', commission_above_100: '', loading_rate: '', delivery_rate: '', transport_allowance: '', warehouse_rent: '', manager_salary: '', monthly_fixed_commission: '', monthly_rent: '', monthly_loading_fee: '' });
                setIsEditingCompany(false); setEditingCompany(null);
                setCompanyUploads(emptyCompanyUploads());
                setShowCompanyModal(true);
              } else {
                setSupplierForm({ name: '', phone: '', phone_2: '', address: '', previousDue: '', notes: '' });
                setIsEditingSupplier(false); setEditingSupplier(null);
                setSupplierImage(null); setSupplierDocs([]);
                setShowSupplierModal(true);
              }
            }} 
            className="w-full bg-da-depotBlue text-white py-3 rounded-xl font-bold shadow-blue-soft flex justify-center items-center gap-2 active:scale-95 transition"
          >
            <Plus size={18}/> নতুন {activeTab === 'companies' ? 'কোম্পানি' : 'সাপ্লায়ার'} যোগ করুন
          </button>
        </div>
      )}

      {/* ================= মডাল: কোম্পানি ================= */}
      {showCompanyModal && (
        <div className="fixed inset-0 bg-black/60 z-[100] flex justify-center items-end sm:items-center backdrop-blur-sm">
          <div className="bg-white w-full h-[90dvh] sm:h-auto sm:max-h-[90vh] sm:max-w-md lg:max-w-2xl sm:rounded-2xl rounded-t-2xl overflow-hidden flex flex-col shadow-2xl animate-in slide-in-from-bottom duration-300">
            <div className="bg-da-depotNavy p-3 flex justify-between items-center text-white shrink-0">
              <h2 className="font-bold text-sm">{isEditingCompany ? 'কোম্পানি এডিট করুন' : 'নতুন কোম্পানি যোগ করুন'}</h2>
              <button onClick={() => setShowCompanyModal(false)} className="p-1 bg-white/20 rounded-full"><X size={16}/></button>
            </div>
            
            <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3">
              <CompanyUploads part="logo" value={companyUploads} onChange={setCompanyUploads} onViewDoc={handleViewDocument} />
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">কোম্পানির নাম *</label><input type="text" value={companyForm.name} onChange={e => setCompanyForm({...companyForm, name: e.target.value})} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
                <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">যোগাযোগকারীর নাম</label><input type="text" value={companyForm.contactPerson} onChange={e => setCompanyForm({...companyForm, contactPerson: e.target.value})} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
              </div>
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">যোগাযোগকারীর মোবাইল নম্বর ১</label><input type="tel" inputMode="numeric" value={companyForm.phone} onChange={e => setCompanyForm({...companyForm, phone: e.target.value})} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
                <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">যোগাযোগকারীর মোবাইল নম্বর ২</label><input type="tel" inputMode="numeric" value={companyForm.phone_2} onChange={e => setCompanyForm({...companyForm, phone_2: e.target.value})} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
              </div>
              <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">ঠিকানা</label><input type="text" value={companyForm.address} onChange={e => setCompanyForm({...companyForm, address: e.target.value})} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>

              <div className="bg-da-depotBg p-2.5 rounded-xl border border-da-cardBorder mt-1">
                <h3 className="text-[11px] font-bold text-da-depotNavy mb-2 border-b border-da-cardBorder pb-1">কমিশন সেটআপ (৳)</h3>
                <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                  <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">১০০ টন পর্যন্ত</label><input type="number" inputMode="decimal" value={companyForm.commission_upto_100} onChange={e => setCompanyForm({...companyForm, commission_upto_100: e.target.value})} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
                  <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">১০০ টনের বেশি</label><input type="number" inputMode="decimal" value={companyForm.commission_above_100} onChange={e => setCompanyForm({...companyForm, commission_above_100: e.target.value})} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
                </div>
              </div>

              <div className="bg-da-depotBg p-2.5 rounded-xl border border-da-cardBorder mt-1">
                <h3 className="text-[11px] font-bold text-da-depotNavy mb-2 border-b border-da-cardBorder pb-1">পরিবহন খরচ (প্রতি টন)</h3>
                <div className="grid grid-cols-3 lg:grid-cols-5 gap-2">
                  <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">লোডিং</label><input type="number" inputMode="decimal" value={companyForm.loading_rate} onChange={e => setCompanyForm({...companyForm, loading_rate: e.target.value})} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
                  <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">ডেলিভারি</label><input type="number" inputMode="decimal" value={companyForm.delivery_rate} onChange={e => setCompanyForm({...companyForm, delivery_rate: e.target.value})} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
                  <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">কোম্পানির</label><input type="number" inputMode="decimal" value={companyForm.transport_allowance} onChange={e => setCompanyForm({...companyForm, transport_allowance: e.target.value})} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
                </div>
              </div>

              {/* ✅ মাসিক ডিপো ভাড়া ও ম্যানেজার বেতন */}
              <div className="bg-da-depotBg p-2.5 rounded-xl border border-da-cardBorder mt-1">
                <h3 className="text-[11px] font-bold text-da-depotNavy mb-2 border-b border-da-cardBorder pb-1 flex items-center gap-1">মাসিক ডিপো ভাতা ও বেতন (৳) <InfoTip text="ডিপো ভাড়া ও ম্যানেজার বেতন প্রতি মাসে একবার পাওনা খাতে বসবে — পেজ খুললে কোন মাসের কত টাকা তা দেখিয়ে নিশ্চিতকরণ চাওয়া হবে, নীরবে বসবে না।" /></h3>
                <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                  <div>
                    <label className="text-[11px] font-bold text-da-textMuted mb-1 block">ডিপো ভাড়া (মাসিক)</label>
                    <input type="number" inputMode="decimal" value={companyForm.warehouse_rent} onChange={e => setCompanyForm({...companyForm, warehouse_rent: e.target.value})} placeholder="15000" className="w-full border border-da-cardBorder rounded-lg p-2 text-sm font-bold outline-none focus:border-da-depotBlue bg-white" />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-da-textMuted mb-1 block">ম্যানেজার বেতন (মাসিক)</label>
                    <input type="number" inputMode="decimal" value={companyForm.manager_salary} onChange={e => setCompanyForm({...companyForm, manager_salary: e.target.value})} placeholder="10000" className="w-full border border-da-cardBorder rounded-lg p-2 text-sm font-bold outline-none focus:border-da-depotBlue bg-white" />
                  </div>
                </div>
              </div>

              <CompanyUploads part="docs" value={companyUploads} onChange={setCompanyUploads} onViewDoc={handleViewDocument} />
            </div>

            <div className="p-3 border-t border-da-cardBorder bg-da-depotBg flex gap-2 shrink-0">
              {isEditingCompany && editingCompany && <button onClick={() => setDeleteTarget({ type: 'company', id: editingCompany.id, name: editingCompany.name })} className="flex-1 bg-da-red/10 text-da-red py-2 rounded-xl font-bold flex justify-center items-center gap-1.5 active:scale-95 transition"><Trash2 size={15}/> মুছুন</button>}
              <button onClick={() => setShowCompanyModal(false)} className="flex-1 bg-white border border-da-cardBorder text-da-textMuted py-2 rounded-xl font-bold">বাতিল</button>
              <button onClick={handleSaveCompany} disabled={isSaving} className="flex-1 bg-da-depotBlue text-white py-2 rounded-xl font-bold shadow-md flex justify-center items-center">
                {isSaving ? <Loader2 size={16} className="animate-spin"/> : 'সেভ করুন'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= মডাল: সাপ্লায়ার ================= */}
      {showSupplierModal && (
        <div className="fixed inset-0 bg-black/60 z-[100] flex justify-center items-end sm:items-center backdrop-blur-sm">
          <div className="bg-white w-full h-[80dvh] sm:h-auto sm:max-h-[90vh] sm:max-w-md lg:max-w-2xl sm:rounded-2xl rounded-t-2xl overflow-hidden flex flex-col shadow-2xl animate-in slide-in-from-bottom duration-300">
            <div className="bg-da-depotNavy p-3 flex justify-between items-center text-white shrink-0">
              <h2 className="font-bold text-sm">{isEditingSupplier ? 'সাপ্লায়ার এডিট করুন' : 'নতুন সাপ্লায়ার যোগ করুন'}</h2>
              <button onClick={() => setShowSupplierModal(false)} className="p-1 bg-white/20 rounded-full"><X size={16}/></button>
            </div>
            
            <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3">
              <PersonPhotoField label="সাপ্লায়ারের ছবি" file={supplierImage}
                existingUrl={editingSupplier?.image_url || ''} onChange={setSupplierImage} />
              <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">সাপ্লায়ারের নাম *</label><input type="text" value={supplierForm.name} onChange={e => setSupplierForm({...supplierForm, name: e.target.value})} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">মোবাইল নম্বর ১</label><input type="tel" inputMode="numeric" value={supplierForm.phone} onChange={e => setSupplierForm({...supplierForm, phone: e.target.value})} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
                <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">মোবাইল নম্বর ২</label><input type="tel" inputMode="numeric" value={supplierForm.phone_2} onChange={e => setSupplierForm({...supplierForm, phone_2: e.target.value})} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
              </div>
              <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">ঠিকানা</label><input type="text" value={supplierForm.address} onChange={e => setSupplierForm({...supplierForm, address: e.target.value})} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
              <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">পূর্বের বাকি (অগ্রিম থাকলে ঋণাত্মক, যেমন -5000)</label><input type="number" value={supplierForm.previousDue} onChange={e => setSupplierForm({...supplierForm, previousDue: e.target.value})} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>

              <DocumentFilesField files={supplierDocs} onChange={setSupplierDocs}
                existingCount={editingSupplier?.documents?.length || 0} />
            </div>

            <div className="p-3 border-t border-da-cardBorder bg-da-depotBg flex gap-2 shrink-0">
              {isEditingSupplier && editingSupplier && <button onClick={() => setDeleteTarget({ type: 'supplier', id: editingSupplier.id, name: editingSupplier.name })} className="flex-1 bg-da-red/10 text-da-red py-2 rounded-xl font-bold flex justify-center items-center gap-1.5 active:scale-95 transition"><Trash2 size={15}/> মুছুন</button>}
              <button onClick={() => setShowSupplierModal(false)} className="flex-1 bg-white border border-da-cardBorder text-da-textMuted py-2 rounded-xl font-bold">বাতিল</button>
              <button onClick={handleSaveSupplier} disabled={isSaving} className="flex-1 bg-da-depotBlue text-white py-2 rounded-xl font-bold shadow-md flex justify-center items-center">
                {isSaving ? <Loader2 size={16} className="animate-spin"/> : 'সেভ করুন'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= মডাল: সাম্প্রতিক কাজের বিস্তারিত ================= */}
      {selectedActivity && (
        <div className="fixed inset-0 bg-black/60 z-[100] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-2xl w-full max-w-sm overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="bg-da-depotNavy p-3 flex justify-between items-center text-white">
              <h2 className="font-bold text-sm flex items-center gap-2"><Clock size={16}/> কাজের বিস্তারিত</h2>
              <button onClick={() => setSelectedActivity(null)} className="p-1 bg-white/20 rounded-full"><X size={16}/></button>
            </div>
            <div className="p-4 flex flex-col gap-3">
              <div><p className="text-[11px] font-bold text-da-textMuted mb-0.5">কাজের ধরন</p><p className="font-bold text-sm text-da-textDark">{selectedActivity.type}</p></div>
              <div><p className="text-[11px] font-bold text-da-textMuted mb-0.5">তারিখ</p><p className="font-bold text-sm text-da-textDark">{selectedActivity.date}</p></div>
              <div><p className="text-[11px] font-bold text-da-textMuted mb-0.5">পরিমাণ / বিবরণ</p><p className="font-bold text-sm text-da-depotBlue">৳{formatMoney(selectedActivity.amount)}</p><p className="text-xs text-da-textDark mt-1 bg-da-depotBg p-2 rounded-lg border border-da-cardBorder">{selectedActivity.details}</p></div>
            </div>
            <div className="p-3 border-t border-da-cardBorder bg-da-depotBg flex gap-2">
              {selectedActivity.rawId && (
                <button onClick={async () => {
                  if (!window.confirm('এই লেজার এন্ট্রি রিসাইকেল বিনে যাবে, সংশ্লিষ্ট হিসাব (পাওনা/বাকি/স্টক) উল্টে যাবে। ডিলিট করবেন?')) return;
                  try {
                    if (isDemoMode) demoDeleteCompanyLedgerLine(String(selectedActivity.rawId));
                    else await deleteCompanyLedgerLine(String(selectedActivity.rawId));
                    showAppToast('এন্ট্রি রিসাইকেল বিনে সরানো হয়েছে', 'success');
                    setSelectedActivity(null);
                    if (selectedCompany) await fetchCompanyDetailsData(selectedCompany.id);
                    fetchData();
                  } catch (e: any) { showAppToast(e?.message || 'ডিলিট হয়নি — আবার চেষ্টা করুন।', 'error'); }
                }} className="flex items-center justify-center gap-1 border border-red-200 text-red-600 bg-red-50 px-3 py-2 rounded-xl font-bold active:scale-95 transition"><Trash2 size={14}/> ডিলিট</button>
              )}
              <button onClick={() => setSelectedActivity(null)} className="flex-1 bg-da-depotNavy text-white py-2 rounded-xl font-bold">বন্ধ করুন</button>
            </div>
          </div>
        </div>
      )}

      {/* ================= মডাল: কোম্পানি অ্যাকশন (পাঠানো / রিটার্ন / পেমেন্ট / কমিশন) ================= */}
      {actionModal && selectedCompany && (
        <div className="fixed inset-0 bg-black/60 z-[105] flex justify-center items-end sm:items-center backdrop-blur-sm">
          <div className="bg-white w-full sm:max-w-md lg:max-w-2xl sm:rounded-2xl rounded-t-2xl overflow-hidden flex flex-col shadow-2xl animate-in slide-in-from-bottom duration-300 max-h-[90dvh]">
            <div className="bg-da-depotNavy p-3 flex justify-between items-center text-white shrink-0">
              <h2 className="font-bold text-sm">{getEntryLabel(actionModal)}</h2>
              <button onClick={() => setActionModal(null)} className="p-1 bg-white/20 rounded-full"><X size={16}/></button>
            </div>

            <div className="p-4 flex flex-col gap-3 overflow-y-auto">
              <div className="bg-da-depotBg p-2 rounded-lg border border-da-cardBorder text-xs font-bold text-da-depotNavy">
                কোম্পানি: {selectedCompany.name}
              </div>

              {/* ধাপ E — মাল পাঠানো/ড্যামেজ মডালে কোম্পানির কাছে পাওনা ও
                  নিট হিসাব: প্রোফাইলের হিসাব করা মানই (receivableFromCompany/
                  netPosition), নতুন হিসাব নয়। */}
              {(actionModal === 'direct_delivery' || actionModal === 'damage_return') && (
                <div className="bg-white p-2.5 rounded-lg border border-da-cardBorder flex flex-col gap-1">
                  <div className="flex justify-between text-[11px] font-bold">
                    <span className="text-da-textMuted">কোম্পানির কাছে পাওনা (পাওনা খাতের নিট)</span>
                    <span className={receivableFromCompany < 0 ? 'text-da-red' : 'text-emerald-700'}>৳{formatMoney(receivableFromCompany)}</span>
                  </div>
                  <div className="flex justify-between text-[11px] font-bold">
                    <span className="text-da-textMuted">{companyNetDisplay(receivableFromCompany, companyDueRaw).label}</span>
                    <span className={companyNetDisplay(receivableFromCompany, companyDueRaw).cls}>৳{formatMoney(Math.abs(netPosition))}</span>
                  </div>
                  <p className="text-[11px] font-bold text-da-textMuted">হিসাব: {netBreakdownText(receivableFromCompany, companyDueRaw)} = নিট ৳{formatMoney(Math.abs(netPosition))}{netPosition > 0 ? ' — আমি পাব' : netPosition < 0 ? ' — আমাকে দিতে হবে' : ''}।</p>
                </div>
              )}

              {actionModal === 'damage_return' && (
                <div className="bg-red-50 p-2 rounded-lg border border-red-200 text-[11px] font-bold text-red-700">
                  ড্যামেজ রিটার্ন শুধু ডিপো স্টক থেকে হবে — স্টক কমবে, মূল্য ক্রয়মূল্য দিয়ে পাওনা খাতে যোগ হবে।
                </div>
              )}

              {actionModal === 'direct_delivery' && (
                <>
                  <div>
                    <label className="text-[11px] font-bold text-da-textMuted mb-1 block">গন্তব্য *</label>
                    <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                      <button type="button" onClick={() => setDestType('dealer')} className={`py-2 rounded-lg text-xs font-bold border ${destType === 'dealer' ? 'bg-da-depotNavy text-white border-da-depotNavy' : 'bg-white text-da-textDark border-da-cardBorder'}`}>ডিলার</button>
                      <button type="button" onClick={() => setDestType('depot')} className={`py-2 rounded-lg text-xs font-bold border ${destType === 'depot' ? 'bg-da-depotNavy text-white border-da-depotNavy' : 'bg-white text-da-textDark border-da-cardBorder'}`}>অন্য ডিপো</button>
                    </div>
                  </div>
                  {destType === 'dealer' ? (
                    <div>
                      <label className="text-[11px] font-bold text-da-textMuted mb-1 block">ডিলার নির্বাচন করুন *</label>
                      <select value={actionForm.dealerId} onChange={e => setActionForm({...actionForm, dealerId: e.target.value})} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue bg-white">
                        <option value="">-- ডিলার সিলেক্ট করুন --</option>
                        {depotDealers.map(d => (
                          <option key={d.id} value={d.id}>{d.name} (বাকি: ৳{toBangla(Math.abs(Number(d.due_balance || 0)))})</option>
                        ))}
                      </select>
                      <InfoTip text="মোট মূল্য ডিলারের বাকিতে যোগ হবে।" />
                    </div>
                  ) : (
                    <div>
                      <label className="text-[11px] font-bold text-da-textMuted mb-1 block">গন্তব্য ডিপো নির্বাচন করুন *</label>
                      <select value={destDepotId} onChange={e => setDestDepotId(e.target.value)} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue bg-white">
                        <option value="">-- ডিপো সিলেক্ট করুন --</option>
                        {depots.map(d => (
                          <option key={d.id} value={d.id}>{d.name}</option>
                        ))}
                      </select>
                      <InfoTip text="শুধু এই ডিপোর স্টক কমবে; গন্তব্য ডিপোর হিসাব এখানে হবে না।" />
                    </div>
                  )}
                </>
              )}

              {(actionModal === 'direct_delivery' || actionModal === 'damage_return') && (
                <div className="flex flex-col gap-2">
                  <label className="text-[11px] font-bold text-da-textMuted block">পণ্য ও পরিমাণ (দর = ক্রয়মূল্য) *</label>
                  {cartLines.map((line, idx) => {
                    const prod = depotProducts.find((x: any) => String(x.id) === String(line.productId));
                    const qty = clampQty(line.quantity);
                    const rate = toMoney(prod?.purchase_price);
                    return (
                      <div key={idx} className="border border-da-cardBorder rounded-lg p-2 flex flex-col gap-1.5">
                        <div className="flex gap-2 items-center">
                          <select
                            value={line.productId}
                            onChange={e => setCartLines(cartLines.map((l, i) => i === idx ? { ...l, productId: e.target.value } : l))}
                            className="flex-1 min-w-0 border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue bg-white"
                          >
                            <option value="">-- পণ্য সিলেক্ট করুন --</option>
                            {depotProducts.filter((p: any) => String(p.company_id || '') === String(selectedCompany.id) || (selectedCompany._mergedIds || []).includes(String(p.company_id || '')) || normalizeNameKey(p.companies?.name) === normalizeNameKey(selectedCompany.name)).map((prodOption: any) => (
                              <option key={prodOption.id} value={prodOption.id}>{prodOption.name} (স্টক: {toBangla(prodOption.depot_stock_quantity || 0)}, দর: ৳{formatMoney(toMoney(prodOption.purchase_price))})</option>
                            ))}
                          </select>
                          <input
                            type="number" inputMode="numeric" min="1" value={line.quantity}
                            onChange={e => setCartLines(cartLines.map((l, i) => i === idx ? { ...l, quantity: e.target.value } : l))}
                            className="w-20 text-center border border-da-cardBorder rounded-lg p-2 text-sm font-bold outline-none focus:border-da-depotBlue"
                          />
                          <button type="button" onClick={() => setCartLines(cartLines.filter((_, i) => i !== idx))} className="text-da-red p-1 shrink-0"><Trash2 size={16}/></button>
                        </div>
                        {prod && (
                          <p className={`text-[11px] font-bold ${qty > Number(prod.depot_stock_quantity || 0) ? 'text-da-red' : 'text-da-textMuted'}`}>
                            {toBangla(qty)} × ৳{toBangla(rate)} = ৳{toBangla(qty * rate)}
                            {qty > Number(prod.depot_stock_quantity || 0) ? ` — স্টকে আছে মাত্র ${toBangla(prod.depot_stock_quantity || 0)}টি!` : ''}
                          </p>
                        )}
                      </div>
                    );
                  })}
                  <button type="button" onClick={() => setCartLines([...cartLines, { productId: '', quantity: '1' }])} className="text-xs font-bold text-da-depotBlue bg-da-depotBlue/10 rounded-lg py-2">+ আরেকটি পণ্য যোগ করুন</button>
                  <div className="flex justify-between font-black text-sm text-da-depotNavy border-t border-da-cardBorder pt-2">
                    <span>{actionModal === 'damage_return' ? 'রিটার্ন মূল্য' : 'সর্বমোট'}</span><span>৳{formatMoney(cartTotal)}</span>
                  </div>
                </div>
              )}

              {actionModal === 'commission' && (
                <div>
                  <label className="text-[11px] font-bold text-da-textMuted mb-1 block">পরিমাণ (টন) *</label>
                  <input type="number" inputMode="decimal" step="0.001" min="0" value={actionForm.quantity} onChange={e => setActionForm({...actionForm, quantity: e.target.value})} placeholder="যেমন: 10.5" className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" />
                  <p className="text-[11px] font-bold text-da-textMuted mt-1 flex items-center gap-1">হার: ৳{formatMoney(commissionRateShown)}/টন <InfoTip title="কমিশনের হার" text={`${commissionQtyShown <= 100 ? '১০০ টন পর্যন্ত' : '১০০ টনের বেশি'} — ভগ্নাংশ টনসহ কোম্পানির সেভ করা রেট থেকে হিসাব হয়।`} /></p>
                </div>
              )}

              {(actionModal === 'payment' || actionModal === 'commission') && (
                <div>
                  <label className="text-[11px] font-bold text-da-textMuted mb-1 block">
                    {actionModal === 'commission' ? 'কমিশন (স্বয়ংক্রিয় হিসাব) (৳)' : 'পেমেন্টের পরিমাণ (৳) *'}
                  </label>
                  <input type="number" inputMode="decimal" value={actionModal === 'commission' ? String(commissionAmtShown) : actionForm.amount} onChange={e => setActionForm({...actionForm, amount: e.target.value})} placeholder="0" readOnly={actionModal === 'commission'} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue read-only:bg-da-depotBg" />
                </div>
              )}

              {actionModal === 'payment' && (
                <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                  <div>
                    <label className="text-[11px] font-bold text-da-textMuted mb-1 block">পেমেন্ট মাধ্যম</label>
                    <select value={paymentMethod} onChange={e => setPaymentMethod(e.target.value)} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue bg-white">
                      {PAYMENT_METHODS.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-da-textMuted mb-1 block">তারিখ</label>
                    <input type="date" lang="bn-BD" max={new Date().toISOString().split('T')[0]} value={paymentDate} onChange={e => setPaymentDate(e.target.value)} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue bg-white" />
                  </div>
                  <InfoTip text="পেমেন্টে কোম্পানির বাকি কমবে; বেশি দিলে বাড়তি অগ্রিম থাকবে। ক্যাশবক্সে আলাদা এন্ট্রি হবে না।" />
                </div>
              )}
              {actionModal === 'payment' && paymentMethod === 'bank' && (
                <BankSelect value={paymentBank} onChange={setPaymentBank}
                  businessId={activeBusiness?.id} isDemoMode={isDemoMode} />
              )}

              <div>
                <label className="text-[11px] font-bold text-da-textMuted mb-1 block">নোট / বিবরণ</label>
                <input type="text" value={actionForm.notes} onChange={e => setActionForm({...actionForm, notes: e.target.value})} placeholder="প্রয়োজনীয় নোট লিখুন..." className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" />
              </div>
            </div>

            <div className="p-3 border-t border-da-cardBorder bg-da-depotBg flex gap-2 shrink-0">
              <button onClick={() => setActionModal(null)} disabled={isSavingAction} className="flex-1 bg-white border border-da-cardBorder text-da-textMuted py-2 rounded-xl font-bold">বাতিল</button>
              <button onClick={handleSaveCompanyAction} disabled={isSavingAction} className="flex-1 bg-da-depotBlue text-white py-2 rounded-xl font-bold shadow-md flex justify-center items-center">
                {isSavingAction ? <Loader2 size={16} className="animate-spin"/> : 'সেভ করুন'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= মডাল: রিসিট ================= */}
      {receipt && (
        <div className="fixed inset-0 bg-black/60 z-[115] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-2xl w-full max-w-sm overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200 flex flex-col max-h-[90dvh]">
            <div className="bg-da-depotNavy p-3 flex justify-between items-center text-white shrink-0 print:hidden">
              <h2 className="font-bold text-sm flex items-center gap-2"><FileText size={16}/> রিসিট</h2>
              <button onClick={() => setReceipt(null)} className="p-1 bg-white/20 rounded-full"><X size={16}/></button>
            </div>
            <div className="p-4 flex flex-col gap-2 overflow-y-auto print-area">
              <div className="text-center border-b border-da-cardBorder pb-2">
                <p className="font-black text-base text-da-textDark">{receipt.title}</p>
                <p className="text-[11px] font-bold text-da-textMuted">কোম্পানি: {receipt.companyName}</p>
                {receipt.destination && <p className="text-[11px] font-bold text-da-textMuted">গন্তব্য: {receipt.destination}</p>}
                <p className="text-[11px] font-bold text-da-textMuted">তারিখ: {receipt.date}</p>
              </div>
              {receipt.lines.length > 0 && (
                <div className="flex flex-col gap-1">
                  {receipt.lines.map((l, idx) => (
                    <div key={idx} className="flex justify-between items-center text-[11px] font-bold text-da-textDark border-b border-da-cardBorder/50 pb-1">
                      <span className="min-w-0 truncate pr-2">{l.name}<span className="text-da-textMuted"> — {toBangla(l.quantity)} × ৳{toBangla(l.rate)}</span></span>
                      <span className="shrink-0">৳{formatMoney(l.total)}</span>
                    </div>
                  ))}
                </div>
              )}
              <div className="flex justify-between font-black text-sm text-da-depotNavy border-t border-da-cardBorder pt-2">
                <span>সর্বমোট</span><span>৳{formatMoney(receipt.total)}</span>
              </div>
              {receipt.notes && <p className="text-[11px] text-da-textDark bg-da-depotBg p-2 rounded-lg border border-da-cardBorder">{receipt.notes}</p>}
            </div>
            <div className="p-3 border-t border-da-cardBorder bg-da-depotBg flex gap-2 shrink-0 print:hidden">
              <button onClick={() => window.print()} className="flex-1 bg-white border border-da-cardBorder text-da-textDark py-2 rounded-xl font-bold flex items-center justify-center gap-1.5"><Printer size={14}/> প্রিন্ট</button>
              <button
                onClick={async () => {
                  const text = [
                    receipt.title,
                    `কোম্পানি: ${receipt.companyName}`,
                    receipt.destination ? `গন্তব্য: ${receipt.destination}` : '',
                    `তারিখ: ${receipt.date}`,
                    ...receipt.lines.map(l => `${l.name} — ${l.quantity} × ৳${l.rate} = ৳${l.total}`),
                    `সর্বমোট: ৳${receipt.total}`,
                    receipt.notes || '',
                  ].filter(Boolean).join('\n');
                  try {
                    if ((navigator as any).share) await (navigator as any).share({ text });
                    else { await navigator.clipboard.writeText(text); showToast('রিসিটের লেখা কপি হয়েছে — যেখানে খুশি শেয়ার করুন।'); }
                  } catch { /* ব্যবহারকারী শেয়ার বাতিল করেছেন */ }
                }}
                className="flex-1 bg-da-depotBlue text-white py-2 rounded-xl font-bold flex items-center justify-center gap-1.5"
              ><Share2 size={14}/> শেয়ার</button>
              <button onClick={() => setReceipt(null)} className="flex-1 bg-da-depotNavy text-white py-2 rounded-xl font-bold">বন্ধ করুন</button>
            </div>
          </div>
        </div>
      )}

      {/* ================= মডাল: সাপ্লায়ার পেমেন্ট ================= */}
      {showSupplierPaymentModal && selectedSupplier && (
        <div className="fixed inset-0 bg-black/60 z-[105] flex justify-center items-end sm:items-center backdrop-blur-sm">
          <div className="bg-white w-full sm:max-w-md lg:max-w-2xl sm:rounded-2xl rounded-t-2xl overflow-hidden flex flex-col shadow-2xl animate-in slide-in-from-bottom duration-300 max-h-[90dvh]">
            <div className="bg-da-depotNavy p-3 flex justify-between items-center text-white shrink-0">
              <h2 className="font-bold text-sm">সাপ্লায়ার পেমেন্ট</h2>
              <button onClick={() => setShowSupplierPaymentModal(false)} className="p-1 bg-white/20 rounded-full"><X size={16}/></button>
            </div>

            <div className="p-4 flex flex-col gap-3 overflow-y-auto">
              <div className="bg-da-depotBg p-2 rounded-lg border border-da-cardBorder text-xs font-bold text-da-depotNavy">
                সাপ্লায়ার: {selectedSupplier.name}
              </div>
              <div className="bg-white p-2 rounded-lg border border-da-cardBorder flex items-center justify-between px-3">
                <span className={`text-[11px] font-bold ${supplierDueRaw < 0 ? 'text-da-green' : 'text-red-600'}`}>{supplierDueRaw < 0 ? 'অগ্রিম জমা' : 'মোট বাকি'}</span>
                <span className={`font-black text-sm ${supplierDueRaw < 0 ? 'text-da-green' : 'text-red-600'}`}>৳{formatMoney(Math.abs(supplierDueRaw))}</span>
              </div>
              <div>
                <label className="text-[11px] font-bold text-da-textMuted mb-1 block">পেমেন্টের পরিমাণ (৳) *</label>
                <input type="number" inputMode="decimal" value={supplierPaymentAmount} onChange={e => setSupplierPaymentAmount(e.target.value)} placeholder="0" className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" />
              </div>
              <div>
                <label className="text-[11px] font-bold text-da-textMuted mb-1 block">মাধ্যম</label>
                <select value={supplierPayMethod} onChange={e => setSupplierPayMethod(e.target.value)} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue bg-white">
                  {PAYMENT_METHODS.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
                </select>
              </div>
              {supplierPayMethod === 'bank' && (
                <BankSelect value={supplierPayBank} onChange={setSupplierPayBank}
                  businessId={activeBusiness?.id} isDemoMode={isDemoMode} />
              )}
              <InfoTip text="পেমেন্টটি সবচেয়ে পুরনো বাকি ক্রয়ে আগে প্রয়োগ হবে। বাকির বেশি দিলে বাড়তি টাকা অগ্রিম হিসাবে থাকবে।" />
            </div>

            <div className="p-3 border-t border-da-cardBorder bg-da-depotBg flex gap-2 shrink-0">
              <button onClick={() => setShowSupplierPaymentModal(false)} disabled={isSavingSupplierPayment} className="flex-1 bg-white border border-da-cardBorder text-da-textMuted py-2 rounded-xl font-bold">বাতিল</button>
              <button onClick={handleSaveSupplierPayment} disabled={isSavingSupplierPayment} className="flex-1 bg-da-depotBlue text-white py-2 rounded-xl font-bold shadow-md flex justify-center items-center">
                {isSavingSupplierPayment ? <Loader2 size={16} className="animate-spin"/> : 'সেভ করুন'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= মডাল: সাহায্য ================= */}
      {showHelpModal && (
        <div className="fixed inset-0 bg-black/60 z-[100] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-2xl w-full max-w-sm overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="bg-da-depotNavy p-3 flex justify-between items-center text-white">
              <h2 className="font-bold text-sm flex items-center gap-2"><HelpCircle size={16}/> কোম্পানি ও সাপ্লায়ার — সাহায্য</h2>
              <button onClick={() => setShowHelpModal(false)} className="p-1 bg-white/20 rounded-full"><X size={16}/></button>
            </div>
            <div className="p-4 flex flex-col gap-2.5 text-xs text-da-textDark leading-relaxed">
              <p><b>কোম্পানি:</b> যেসব কোম্পানি থেকে মাল আসে। কোম্পানির প্রোফাইল থেকে পেমেন্ট, কমিশন, ড্যামেজ রিটার্ন ও ডিলারকে মাল পাঠানো যায়। কোম্পানিকে পেমেন্ট করলে তার বাকি কমে; বেশি দিলে বাড়তি টাকা অগ্রিম হিসাবে থাকে।</p>
              <p><b>কমিশন:</b> পরিমাণ (টন) দিলে কোম্পানির সেভ করা রেট থেকে কমিশন নিজে হিসাব হয় — ১০০ টন পর্যন্ত এক রেট, তার বেশি অন্য রেট।</p>
              <p><b>সাপ্লায়ার:</b> যাদের কাছ থেকে ক্রয় (স্টক ইন) করা হয়। সাপ্লায়ার পেমেন্ট সবচেয়ে পুরনো বাকি ক্রয়ে আগে প্রয়োগ হয়; বাকির বেশি দিলে বাড়তি টাকা অগ্রিম হিসাবে থাকে।</p>
              <p><b>বাকি ও অগ্রিম:</b> বাকি ধনাত্মক হলে লাল রঙে বাকি দেখায়; ঋণাত্মক হলে সবুজ রঙে অগ্রিম দেখায়।</p>
            </div>
            <div className="p-3 border-t border-da-cardBorder bg-da-depotBg">
              <button onClick={() => setShowHelpModal(false)} className="w-full bg-da-depotNavy text-white py-2 rounded-xl font-bold">বন্ধ করুন</button>
            </div>
          </div>
        </div>
      )}

      {/* ============ মাসিক ফি নিশ্চিতকরণ মডাল ============ */}
      {pendingFees.length > 0 && (
        <div className="fixed inset-0 bg-black/60 z-[115] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-2xl w-full max-w-sm max-h-[85dvh] overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200 flex flex-col">
            <div className="p-4 pb-2">
              <h3 className="font-bold text-base text-da-textDark mb-1">মাসিক ফি বসাবেন?</h3>
              <InfoTip text="নিচের বাদ পড়া মাসিক ফি পাওনা খাতে যোগ হবে। একই মাসের একই খাতের ফি দুইবার বসবে না। নিশ্চিত না হলে &quot;এখন নয়&quot; চাপুন — কিছুই বসবে না।" />
            </div>
            <div className="px-4 overflow-y-auto flex flex-col gap-1">
              {pendingFees.map((f, idx) => (
                <div key={`${f.companyId}-${f.category}-${f.period}-${idx}`} className="flex justify-between gap-2 bg-da-depotBg border border-da-cardBorder rounded-lg px-2.5 py-1.5 text-[11px] font-bold text-da-textDark">
                  <span>{f.companyName} — {periodLabel(f.period)}<br/><span className="text-da-textMuted font-normal">{CATEGORY_LABELS[f.category] || f.category}</span></span>
                  <span className="shrink-0">৳{formatMoney(f.amount)}</span>
                </div>
              ))}
              <div className="flex justify-between px-2.5 py-1.5 text-xs font-black text-da-depotNavy border-t border-da-cardBorder mt-1">
                <span>মোট ({toBangla(pendingFees.length)}টি এন্ট্রি)</span>
                <span>৳{formatMoney(pendingFees.reduce((sum, f) => sum + f.amount, 0))}</span>
              </div>
            </div>
            <div className="p-3 border-t border-da-cardBorder bg-da-depotBg flex gap-2 shrink-0">
              <button onClick={dismissPendingFees} disabled={isPostingFees} className="flex-1 bg-white border border-da-cardBorder text-da-textMuted py-2 rounded-xl font-bold disabled:opacity-50">এখন নয়</button>
              <button onClick={postPendingFees} disabled={isPostingFees} className="flex-1 bg-da-depotBlue text-white py-2 rounded-xl font-bold shadow-md flex justify-center items-center gap-1.5 disabled:opacity-60">
                {isPostingFees ? <Loader2 size={14} className="animate-spin"/> : <Wallet size={14}/>} ফি বসান
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============ ডিলিট কনফার্মেশন মডাল ============ */}
      {deleteTarget && (
        <div className="fixed inset-0 bg-black/60 z-[110] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-2xl w-full max-w-xs overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="p-5 text-center">
              <div className="w-14 h-14 bg-da-red/10 rounded-full flex items-center justify-center mx-auto mb-3">
                <AlertTriangle size={26} className="text-da-red" />
              </div>
              <h3 className="font-bold text-base text-da-textDark mb-1">
                {deleteTarget.type === 'company' ? 'কোম্পানি মুছবেন?' : 'সাপ্লায়ার মুছবেন?'}
              </h3>
              <p className="text-xs text-da-textMuted">
                {`"${deleteTarget.name}" তালিকা থেকে সরে যাবে। নিশ্চিত হলে মুছুন চাপুন।`}
              </p>
            </div>
            <div className="p-3 border-t border-da-cardBorder bg-da-depotBg flex gap-2">
              <button onClick={() => setDeleteTarget(null)} disabled={isDeleting} className="flex-1 bg-white border border-da-cardBorder text-da-textMuted py-2 rounded-xl font-bold disabled:opacity-50">বাতিল</button>
              <button onClick={deleteTarget.type === 'company' ? handleDeleteCompany : handleDeleteSupplier} disabled={isDeleting} className="flex-1 bg-da-red text-white py-2 rounded-xl font-bold shadow-md flex justify-center items-center gap-1.5 disabled:opacity-60">
                {isDeleting ? <Loader2 size={14} className="animate-spin"/> : <Trash2 size={14}/>} মুছুন
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}