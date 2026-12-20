import { useState, useEffect } from 'react';
import { 
  Headset, Mail, Store,
  Warehouse, HandCoins, Building2, 
  Boxes, Handshake, Truck, ArrowRightLeft, ReceiptText, Banknote, Gift, BarChart3,
  Loader2, History, LayoutDashboard, BookOpenText, PackageSearch, LayoutGrid, ShoppingBag, WalletCards,
  Plus, X, Contact, Megaphone, Hourglass, ShieldCheck, Pencil, Eye, EyeOff
} from 'lucide-react';
import { formatMoney, cleanBusinessName, stockValueOf, hasNegativeStock, dueAdvanceTotals, periodRange, localDateStr, inPeriod, friendlyErrorMessage, dealerDispatchValueOf } from '../../lib/utils';
import { dedupeProducts, fetchPayableTotals, buildProductRelationMaps, attachProductRelations, fetchDealerLedgerForProfit } from '../../lib/db';
import { ModeBadge } from '../../components/ui';
import { useAppContext } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';
import { demoDepotStats, demoSales, demoPurchases, demoDepotExpenses, demoDealerLedger } from '../../lib/demoData';

interface Props {
  onNavigate: (screen: string, id?: string) => void;
  onToggleMode: () => void;
}

// fix round 8 (F): ড্যাশবোর্ড এডিট — কোন কার্ড/অংশ দেখাবে, পছন্দ
// localStorage-এ থাকে (ডিফল্ট সব দেখায়, দোকান থেকে আলাদা পছন্দ)।
// শুধু দেখানো/লুকানো বদলায়, কোনো হিসাব বদলায় না।
const DEPOT_DASHBOARD_HIDDEN_KEY = 'dashboard_hidden_depot_v1';

interface DashboardEditItem { key: string; label: string; }
interface DashboardEditGroup { title: string; items: DashboardEditItem[]; }

function loadHiddenCards(): string[] {
  try {
    const raw = localStorage.getItem(DEPOT_DASHBOARD_HIDDEN_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch { return []; }
}

function shade(hex: string, amount: number): string {
  const n = parseInt(hex.replace('#', ''), 16);
  const r = Math.round(((n >> 16) & 255) * (1 - amount));
  const g = Math.round(((n >> 8) & 255) * (1 - amount));
  const b = Math.round((n & 255) * (1 - amount));
  return `rgb(${r}, ${g}, ${b})`;
}

export default function DepotDashboardPage({ onNavigate, onToggleMode }: Props) {
  const { isDemoMode, demoVersion, t } = useAppContext();
  const { activeBusiness, businesses, canAccessAppAccess } = useAuth();
  const showAppAccess = isDemoMode || canAccessAppAccess;
  // ধাপ ২: প্রোডাক্ট/ক্যাটাগরি/কোম্পানি কমন — মালিকের সব ব্যবসা।
  const allBizIds = businesses.length > 0 ? businesses.map(b => b.id) : (activeBusiness?.id ? [activeBusiness.id] : []);
  const [isLoading, setIsLoading] = useState(true);
  const [sectionErrors, setSectionErrors] = useState<string[]>([]);
  const [retryTick, setRetryTick] = useState(0);
  const [selectedPeriod, setSelectedPeriod] = useState<'TODAY' | 'WEEK' | 'MONTH'>('TODAY');
  
  // null = ওই অংশ লোড হয়নি (০ নয় — ভুল সংখ্যা দেখানো যাবে না)।
  const [stats, setStats] = useState<{
    stockValue: number | null; marketDue: number | null; companyPayable: number | null;
    receivableAdvance: number; payableAdvance: number; negativeStock: boolean;
    periodSale: number | null; periodExpense: number | null;
  }>({
    stockValue: null, marketDue: null, companyPayable: null,
    receivableAdvance: 0, payableAdvance: 0, negativeStock: false,
    periodSale: null, periodExpense: null
  });
  const [recentActivities, setRecentActivities] = useState<any[]>([]);
  const [isQuickActionOpen, setIsQuickActionOpen] = useState(false);
  // ড্যাশবোর্ড এডিট: লুকানো কার্ড/অংশের key তালিকা (খালি = সব দেখায়)।
  const [hiddenCards, setHiddenCards] = useState<string[]>(loadHiddenCards);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const isShown = (key: string) => !hiddenCards.includes(key);
  const persistHidden = (next: string[]) => {
    setHiddenCards(next);
    try { localStorage.setItem(DEPOT_DASHBOARD_HIDDEN_KEY, JSON.stringify(next)); } catch { /* সংরক্ষণ না হলেও এই সেশনে কাজ করবে */ }
  };
  const toggleCard = (key: string) =>
    persistHidden(hiddenCards.includes(key) ? hiddenCards.filter(k => k !== key) : [...hiddenCards, key]);
  const showAllCards = () => persistHidden([]);

  const editGroups: DashboardEditGroup[] = [
    {
      title: 'সামারি কার্ড',
      items: [
        { key: 'summary', label: 'পুরো সামারি অংশ' },
        { key: 'summary.stock_value', label: 'স্টক মূল্য' },
        { key: 'summary.receivable', label: 'পাওনা' },
        { key: 'summary.payable', label: 'দেনা' },
        { key: 'summary.period_sale', label: 'বিক্রি (দৈনিক/সাপ্তাহিক/মাসিক)' },
        { key: 'summary.period_expense', label: 'খরচ (দৈনিক/সাপ্তাহিক/মাসিক)' },
      ],
    },
    {
      title: 'খাতা বোতাম',
      items: [
        { key: 'khata_buttons', label: 'পুরো অংশ' },
        { key: 'khata_buttons.depot_sales_khata', label: 'বিক্রির খাতা' },
        { key: 'khata_buttons.due_khata', label: 'বাকির খাতা' },
        { key: 'khata_buttons.depot_purchase_khata', label: 'ক্রয়ের খাতা' },
      ],
    },
    {
      title: 'ডিপো অপারেশনস',
      items: [
        { key: 'operations', label: 'পুরো বিভাগ' },
        { key: 'operations.stock', label: 'স্টক' },
        { key: 'operations.market', label: 'ডিলার' },
        { key: 'operations.sr', label: 'অফিসার' },
        { key: 'operations.depot', label: 'ট্রান্সফার' },
        { key: 'operations.sale', label: 'বিক্রি' },
        { key: 'operations.expense_khata', label: 'খরচ' },
        { key: 'operations.cashbox', label: 'ক্যাশবক্স' },
        { key: 'operations.loans', label: 'ঋণ' },
        { key: 'operations.bonus', label: 'বোনাস' },
        { key: 'operations.reports', label: 'রিপোর্টস' },
        { key: 'operations.partners', label: 'পার্টনার' },
        { key: 'operations.company', label: 'কোম্পানি' },
        ...(showAppAccess ? [{ key: 'operations.app_access', label: 'অ্যাপ এক্সেস' }] : []),
        { key: 'operations.product_list', label: 'প্রোডাক্ট লিস্ট' },
        { key: 'operations.contacts', label: 'যোগাযোগ' },
        { key: 'operations.marketing', label: 'মার্কেটিং' },
        { key: 'operations.expired', label: 'মেয়াদোত্তীর্ণ' },
        { key: 'operations.warranty', label: 'ওয়ারেন্টি' },
      ],
    },
    {
      title: 'অন্যান্য অংশ',
      items: [
        { key: 'period_toggle', label: 'দৈনিক/সাপ্তাহিক/মাসিক বাছাই' },
        { key: 'recent_activities', label: 'সাম্প্রতিক অ্যাক্টিভিটি' },
      ],
    },
  ];

  useEffect(() => {
    const fetchDepotStats = async () => {
      setIsLoading(true);
      setSectionErrors([]);
      try {
        if (isDemoMode) {
          // ডেমো store-এর ledger থেকে আসল period হিসাব (আগে আজকের
          // অঙ্ক ×৫/×২০ গুণ করে সপ্তাহ/মাস বানানো হতো — ভুয়া সংখ্যা)।
          const periodKey = selectedPeriod.toLowerCase();
          // ঊর্ধ্বসীমা আজ পর্যন্ত — ভবিষ্যৎ তারিখের এন্ট্রি "এই মাস/আজ"-এ নয়।
          const endOfToday = new Date();
          endOfToday.setHours(23, 59, 59, 999);
          const depotSaleRows = demoSales.filter((s: any) => s.is_depot);
          const depotPurchaseRows = demoPurchases.filter((p: any) => p.is_depot);
          setStats({
            stockValue: demoDepotStats.stockValue,
            marketDue: demoDepotStats.marketDue,
            companyPayable: demoDepotStats.companyPayable,
            receivableAdvance: 0, payableAdvance: 0, negativeStock: false,
            // বিক্রির অঙ্কে ডিলারে পাঠানোও যোগ হয় (কোম্পানি সরাসরি
            // ডেলিভারি ও ডিপো বিক্রির ledger row বাদে) — রিপোর্টের
            // লাভের ভিত্তির সঙ্গে মেলে।
            periodSale: depotSaleRows
              .filter((s: any) => inPeriod(s.rawDate, periodKey) && Number(s.rawDate) <= endOfToday.getTime())
              .reduce((a: number, s: any) => a + Number(s.total_amount || 0), 0)
              + dealerDispatchValueOf(demoDealerLedger.filter((r: any) =>
                inPeriod(r.rawDate, periodKey) && Number(r.rawDate) <= endOfToday.getTime())),
            periodExpense: demoDepotExpenses
              .filter((e: any) => inPeriod(e.rawDate, periodKey) && Number(e.rawDate) <= endOfToday.getTime())
              .reduce((a: number, e: any) => a + Number(e.amount || 0), 0),
          });
          setRecentActivities([
            ...depotSaleRows.slice(0, 3).map((s: any) => ({
              id: s.id, type: 'sale', title: `বিক্রি #${s.receipt_no || ''}`.trim(),
              date: s.sale_date, amount: Number(s.total_amount || 0),
            })),
            ...depotPurchaseRows.slice(0, 3).map((p: any) => ({
              id: p.id, type: 'purchase', title: `ক্রয় ${p.challan_no ? `#${p.challan_no}` : ''}`.trim(),
              date: p.purchase_date, amount: Number(p.total_amount || 0),
            })),
            ...demoDepotExpenses.slice(0, 3).map((e: any) => ({
              id: e.id, type: 'expense', title: e.expense_type || 'খরচ',
              date: new Date(e.rawDate).toISOString(), amount: Number(e.amount || 0),
            })),
          ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()).slice(0, 5));
        } else {
          if (!activeBusiness?.id) return;
          const bizId = activeBusiness.id;
          
          // ধাপ ৩: পরিধির একটাই সংজ্ঞা (utils.periodRange, স্থানীয় তারিখ)।
          // fix round 8: ঊর্ধ্বসীমাও periodRange অনুযায়ী, তবে আজকের
          // পরে নয় — "এই মাস" মানে মাসের শেষ পর্যন্ত ভবিষ্যৎ তারিখের
          // এন্ট্রি নয়, আজ পর্যন্ত। আগে শুধু gte ছিল বলে ভবিষ্যৎ
          // তারিখের বিক্রি/খরচও আজ/এই মাসে ঢুকে যেত।
          const { start: periodStart, end: periodEnd } = periodRange(selectedPeriod);
          const startDate = periodStart ? localDateStr(periodStart) : localDateStr();
          const now = new Date();
          const cappedEnd = periodEnd && periodEnd.getTime() > now.getTime() ? now : (periodEnd || now);
          const endDate = localDateStr(cappedEnd);

          // প্রতিটি অংশ আলাদা — একটা query ব্যর্থ হলে (যেমন
          // companies.due_balance কলাম না থাকা) পুরো ড্যাশবোর্ড ০ নয়;
          // বাকি অংশ আসল সংখ্যা দেখায়, ব্যর্থ অংশে "—" + সতর্কতা।
          const settle = async <T,>(label: string, run: () => Promise<T>): Promise<{ label: string; value?: T; error?: string }> => {
            try { return { label, value: await run() }; }
            catch (e: any) {
              console.error(`Depot dashboard ${label} fetch error:`, e);
              // section error বাংলায় — কাঁচা ইংরেজি DB বার্তা নয়।
              return { label, error: `${label} লোড হয়নি — ${friendlyErrorMessage(e, 'আবার চেষ্টা করুন।')}` };
            }
          };
          const must = (r: any) => { if (r?.error) throw r.error; return r?.data || []; };

          const [stockPart, receivablePart, payablePart, periodPart, recentPart] = await Promise.all([
            settle('স্টক মূল্য', async () => {
              // select('*') নয় — ছবি/বিবরণসহ পুরো row টানলে লোড ধীর হয়।
              // embed categories/companies নয় — plain কলাম + নামের ম্যাপ
              // (dedupe-এর চাবিতে ক্যাটাগরি/কোম্পানির নাম লাগে)।
              const prodBizIds = allBizIds.length ? allBizIds : [bizId];
              const [prodRes, catRes, compRes] = await Promise.all([
                supabase.from('products')
                  .select('id, business_id, name, category_id, company_id, unit, stock_quantity, depot_stock_quantity, purchase_price')
                  .in('business_id', prodBizIds),
                supabase.from('categories').select('id, name').in('business_id', prodBizIds),
                supabase.from('companies').select('id, name').in('business_id', prodBizIds),
              ]);
              const rows = must(prodRes);
              const relationMaps = buildProductRelationMaps(rows, must(catRes), must(compRes));
              const canonical = dedupeProducts(attachProductRelations(rows as any, relationMaps), bizId);
              return { stockValue: stockValueOf(canonical, 'depot'), negativeStock: hasNegativeStock(canonical, 'depot') };
            }),
            settle('পাওনা', async () => {
              const [dealRes, custRes, unlinkedSaleRes] = await Promise.all([
                supabase.from('dealers').select('due_balance, deleted_at').eq('business_id', bizId),
                supabase.from('customers').select('id, due_balance, deleted_at').eq('business_id', bizId),
                supabase.from('sales').select('id, customer_id, due_amount, is_depot').eq('business_id', bizId).is('deleted_at', null).gt('due_amount', 0),
              ]);
              const dealers = must(dealRes); const customers = must(custRes); const unlinked = must(unlinkedSaleRes);
              const dealerTotals = dueAdvanceTotals(dealers);
              const customerTotals = dueAdvanceTotals(customers);
              const customerIds = new Set(customers.filter((c: any) => !c.deleted_at && Number(c.due_balance || 0) !== 0).map((c: any) => c.id));
              // মালিকহীন দলিল — বাকির খাতার একই নিয়ম (ডিপো বিক্রির বাকি ডিলার ব্যালেন্সে)।
              const unlinkedReceivable = unlinked
                .filter((x: any) => !x.is_depot && (!x.customer_id || !customerIds.has(x.customer_id)))
                .reduce((a: number, x: any) => a + Number(x.due_amount || 0), 0);
              return { due: dealerTotals.due + customerTotals.due + unlinkedReceivable, advance: dealerTotals.advance + customerTotals.advance };
            }),
            // দেনা: ক্রয়ের খাতার সঙ্গে একই নিয়ম (db.fetchPayableTotals)।
            settle('দেনা', () => fetchPayableTotals(bizId, allBizIds)),
            settle('বিক্রি/খরচ', async () => {
              const [saleRes, expRes, dealerLedgerRows] = await Promise.all([
                supabase.from('sales').select('total_amount').eq('business_id', bizId).eq('is_depot', true).is('deleted_at', null).gte('sale_date', startDate).lte('sale_date', `${endDate}T23:59:59`),
                supabase.from('expenses').select('amount').eq('business_id', bizId).eq('is_depot', true).is('deleted_at', null).gte('date', startDate).lte('date', endDate),
                // বিক্রির অঙ্কে ডিলারে পাঠানোও যোগ হয় (কোম্পানি সরাসরি
                // ডেলিভারি ও ডিপো বিক্রির ledger row বাদে) — রিপোর্টের
                // লাভের ভিত্তির সঙ্গে মেলে।
                fetchDealerLedgerForProfit(bizId, startDate, endDate),
              ]);
              return {
                periodSale: must(saleRes).reduce((acc: number, curr: any) => acc + Number(curr.total_amount || 0), 0)
                  + dealerDispatchValueOf(dealerLedgerRows),
                periodExpense: must(expRes).reduce((acc: number, curr: any) => acc + Number(curr.amount || 0), 0),
              };
            }),
            settle('সাম্প্রতিক অ্যাক্টিভিটি', async () => {
              const [recSaleRes, recPurRes, recExpRes] = await Promise.all([
                supabase.from('sales').select('id, receipt_no, total_amount, sale_date').eq('business_id', bizId).eq('is_depot', true).is('deleted_at', null).order('sale_date', { ascending: false }).limit(3),
                supabase.from('purchases').select('id, challan_no, total_amount, purchase_date').eq('business_id', bizId).eq('is_depot', true).is('deleted_at', null).order('purchase_date', { ascending: false }).limit(3),
                supabase.from('expenses').select('id, expense_type, amount, date').eq('business_id', bizId).eq('is_depot', true).is('deleted_at', null).order('date', { ascending: false }).limit(3),
              ]);
              return [
                ...must(recSaleRes).map((x: any) => ({ id: x.id, type: 'sale', title: `বিক্রি #${x.receipt_no || x.id.slice(0, 6)}`, date: x.sale_date, amount: Number(x.total_amount || 0) })),
                ...must(recPurRes).map((x: any) => ({ id: x.id, type: 'purchase', title: `ক্রয় ${x.challan_no ? `#${x.challan_no}` : ''}`.trim(), date: x.purchase_date, amount: Number(x.total_amount || 0) })),
                ...must(recExpRes).map((x: any) => ({ id: x.id, type: 'expense', title: x.expense_type || 'খরচ', date: x.date, amount: Number(x.amount || 0) })),
              ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()).slice(0, 5);
            }),
          ]);

          const errors = [stockPart, receivablePart, payablePart, periodPart, recentPart]
            .map(part => part.error).filter(Boolean) as string[];
          if (payablePart.value?.warning) errors.push(payablePart.value.warning);
          setSectionErrors(errors);
          setStats({
            stockValue: stockPart.value?.stockValue ?? null,
            marketDue: receivablePart.value?.due ?? null,
            companyPayable: payablePart.value?.due ?? null,
            receivableAdvance: receivablePart.value?.advance ?? 0,
            payableAdvance: payablePart.value?.advance ?? 0,
            negativeStock: stockPart.value?.negativeStock ?? false,
            periodSale: periodPart.value?.periodSale ?? null,
            periodExpense: periodPart.value?.periodExpense ?? null,
          });
          setRecentActivities(recentPart.value || []);
        }
      } catch (error: any) {
        console.error("Depot stats fetch error:", error);
        setSectionErrors([friendlyErrorMessage(error, 'তথ্য লোড করা যায়নি — আবার চেষ্টা করুন।')]);
      } finally {
        setIsLoading(false);
      }
    };
    fetchDepotStats();
  }, [isDemoMode, demoVersion, activeBusiness?.id, selectedPeriod, retryTick]);

  return (
    <div className="h-[100dvh] bg-da-depotBg text-da-textDark font-serif flex flex-col overflow-hidden w-full relative">
      <div className="absolute inset-x-0 top-0 h-44 bg-gradient-to-b from-da-depotNavy/10 to-transparent pointer-events-none"></div>

      {/* হেডার */}
      <header className="relative bg-da-depotNavy text-white shadow-[0_12px_28px_-10px_rgba(10,37,64,0.75)] shrink-0 z-40 rounded-b-xl">
        <div className="px-3 py-2.5 flex items-center justify-between relative z-10">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 bg-white rounded-lg flex items-center justify-center shrink-0 p-1 overflow-hidden">
              <img src="/logo.png" alt="Logo" className="w-full h-full object-contain" />
            </div>
            <div className="flex flex-col justify-center">
              <span className="font-bold text-[16px] text-white truncate max-w-[122px] sm:max-w-[170px] lg:max-w-xs leading-tight">{cleanBusinessName(activeBusiness?.name) || 'সেন্ট্রাল ডিপো'}</span>
              <span className="mt-1"><ModeBadge mode="depot" /></span>
            </div>
          </div>
          <div className="flex items-center gap-2.5">
            <button onClick={() => setIsEditOpen(true)} className="flex flex-col items-center text-white/90 hover:text-white transition group">
              <span className="w-9 h-9 rounded-xl bg-white/10 flex items-center justify-center group-active:scale-90 transition"><Pencil size={16} /></span>
              <span className="text-[11px] mt-0.5 font-medium">এডিট</span>
            </button>
            <button onClick={onToggleMode} className="flex flex-col items-center text-white/90 hover:text-white transition group">
              <span className="w-9 h-9 rounded-xl bg-white/10 flex items-center justify-center group-active:scale-90 transition"><Store size={18} /></span>
              <span className="text-[11px] mt-0.5 font-medium">দোকান</span>
            </button>
            <button onClick={() => onNavigate('help')} className="flex flex-col items-center text-white/90 hover:text-white transition group">
              <span className="w-9 h-9 rounded-xl bg-white/10 flex items-center justify-center group-active:scale-90 transition"><Headset size={18} /></span>
              <span className="text-[11px] mt-0.5 font-medium">সাহায্য</span>
            </button>
            <button onClick={() => onNavigate('inbox')} className="flex flex-col items-center text-white/90 hover:text-white transition relative group">
              <span className="w-9 h-9 rounded-xl bg-white/10 flex items-center justify-center group-active:scale-90 transition"><Mail size={18} /></span>
              <span className="text-[11px] mt-0.5 font-medium">ইনবক্স</span>
            </button>
          </div>
        </div>
      </header>

      {/* মেইন বডি */}
      <main className="flex-1 overflow-y-auto p-2.5 lg:p-6 flex flex-col gap-2.5 pb-28 lg:pb-8 scrollbar-hide relative z-10">
        {sectionErrors.length > 0 && !isLoading && (
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 flex items-start justify-between gap-2 shrink-0">
            <div>{sectionErrors.map((e, i) => <p key={i} className="text-[11px] font-bold text-amber-800">{e}</p>)}</div>
            <button onClick={() => setRetryTick(t => t + 1)} className="bg-amber-600 text-white text-[11px] font-bold px-3 py-1.5 rounded-lg shrink-0 active:scale-95 transition">আবার চেষ্টা করুন</button>
          </div>
        )}
        
        {/* দৈনিক / সাপ্তাহিক / মাসিক টগল */}
        {isShown('period_toggle') && (
        <div className="flex justify-between items-center bg-white border border-da-cardBorder rounded-xl p-1.5 shadow-sm shrink-0">
          <span className="text-[11px] font-bold text-da-depotNavy pl-1">
            {selectedPeriod === 'TODAY' ? 'আজকের' : selectedPeriod === 'WEEK' ? 'সাপ্তাহিক' : 'এই মাসের'} হিসাব
          </span>
          <div className="bg-da-depotBg p-0.5 rounded-lg flex items-center shadow-inner">
            <button
              onClick={() => setSelectedPeriod('TODAY')}
              className={`px-3 py-1 text-[11px] rounded-md font-bold transition ${selectedPeriod === 'TODAY' ? 'bg-da-depotNavy text-white shadow-sm' : 'text-da-textMuted'}`}
            >
              দৈনিক
            </button>
            <button
              onClick={() => setSelectedPeriod('WEEK')}
              className={`px-3 py-1 text-[11px] rounded-md font-bold transition ${selectedPeriod === 'WEEK' ? 'bg-da-depotNavy text-white shadow-sm' : 'text-da-textMuted'}`}
            >
              সাপ্তাহিক
            </button>
            <button
              onClick={() => setSelectedPeriod('MONTH')}
              className={`px-3 py-1 text-[11px] rounded-md font-bold transition ${selectedPeriod === 'MONTH' ? 'bg-da-depotNavy text-white shadow-sm' : 'text-da-textMuted'}`}
            >
              মাসিক
            </button>
          </div>
        </div>

        )}

        {/* সামারি কার্ড (৫টি) */}
        {isShown('summary') && ['summary.stock_value', 'summary.receivable', 'summary.payable', 'summary.period_sale', 'summary.period_expense'].some(isShown) && (
        <div className="grid grid-cols-6 gap-1.5 shrink-0">
          {isShown('summary.stock_value') && <div className="col-span-2"><SummaryCard title="স্টক মূল্য" subtitle={stats.negativeStock ? 'ঋণাত্মক স্টক আছে!' : undefined} icon={Warehouse} color="#0A2540" valueClass={stats.negativeStock ? 'text-da-red' : 'text-da-depotNavy'} cardClass="from-white to-white border-da-cardBorder" isLoading={isLoading} value={stats.stockValue} /></div>}
          {isShown('summary.receivable') && <div className="col-span-2"><SummaryCard title="পাওনা" subtitle={stats.receivableAdvance > 0 ? `অগ্রিম ৳${formatMoney(stats.receivableAdvance)}` : undefined} icon={HandCoins} color="#0A2540" valueClass="text-da-green" cardClass="from-white to-white border-da-cardBorder" isLoading={isLoading} value={stats.marketDue} /></div>}
          {isShown('summary.payable') && <div className="col-span-2"><SummaryCard title="দেনা" subtitle={stats.payableAdvance > 0 ? `অগ্রিম ৳${formatMoney(stats.payableAdvance)}` : undefined} icon={Building2} color="#0A2540" valueClass="text-da-red" cardClass="from-white to-white border-da-cardBorder" isLoading={isLoading} value={stats.companyPayable} /></div>}
          
          {/* আজকের বিক্রি (হরাইজন্টাল কার্ড) */}
          {isShown('summary.period_sale') && (
          <div className="col-span-3 bg-white border border-da-cardBorder rounded-xl p-2.5 shadow-sm flex items-center gap-3">
            <div className="w-11 h-11 rounded-full flex items-center justify-center shrink-0 bg-da-depotBg text-da-depotNavy shadow-inner">
              <ReceiptText size={24} className="drop-shadow-sm" />
            </div>
            <div className="flex flex-col">
              <span className="text-[11px] font-bold text-da-textMuted">{selectedPeriod === 'TODAY' ? 'আজকের' : selectedPeriod === 'WEEK' ? 'সাপ্তাহিক' : 'এই মাসের'} বিক্রি</span>
              {isLoading ? <Loader2 size={18} className="animate-spin text-da-green mt-0.5" /> : <span className="font-black text-lg text-da-green leading-none mt-0.5">{stats.periodSale === null ? '—' : `৳${formatMoney(stats.periodSale)}`}</span>}
            </div>
          </div>

          )}

          {/* আজকের খরচ (হরাইজন্টাল কার্ড) */}
          {isShown('summary.period_expense') && (
          <div className="col-span-3 bg-white border border-da-cardBorder rounded-xl p-2.5 shadow-sm flex items-center gap-3">
            <div className="w-11 h-11 rounded-full flex items-center justify-center shrink-0 bg-da-depotBg text-da-depotNavy shadow-inner">
              <Banknote size={24} className="drop-shadow-sm" />
            </div>
            <div className="flex flex-col">
              <span className="text-[11px] font-bold text-da-textMuted">{selectedPeriod === 'TODAY' ? 'আজকের' : selectedPeriod === 'WEEK' ? 'সাপ্তাহিক' : 'এই মাসের'} খরচ</span>
              {isLoading ? <Loader2 size={18} className="animate-spin text-da-red mt-0.5" /> : <span className="font-black text-lg text-da-red leading-none mt-0.5">{stats.periodExpense === null ? '—' : `৳${formatMoney(stats.periodExpense)}`}</span>}
            </div>
          </div>
          )}
        </div>
        )}

        {/* বিক্রির খাতা ও ক্রয়ের খাতা বাটন */}
        {isShown('khata_buttons') && ['khata_buttons.depot_sales_khata', 'khata_buttons.due_khata', 'khata_buttons.depot_purchase_khata'].some(isShown) && (
        <div className="grid grid-cols-3 lg:grid-cols-5 gap-2 shrink-0 mt-1">
          {isShown('khata_buttons.depot_sales_khata') && (
          <button
            onClick={() => onNavigate('depot_sales_khata')}
            className="bg-da-depotNavy text-white py-2.5 px-2 rounded-xl shadow-sm flex items-center justify-center gap-2 active:scale-95 transition"
          >
            <BookOpenText size={18} />
            <span className="text-[13px] font-bold">বিক্রির খাতা</span>
          </button>
          )}
          {isShown('khata_buttons.due_khata') && (
          <button
            onClick={() => onNavigate('due_khata')}
            className="bg-da-depotNavy text-white py-2.5 px-2 rounded-xl shadow-sm flex items-center justify-center gap-2 active:scale-95 transition"
          >
            <HandCoins size={18} />
            <span className="text-[13px] font-bold">বাকির খাতা</span>
          </button>
          )}
          {isShown('khata_buttons.depot_purchase_khata') && (
          <button
            onClick={() => onNavigate('depot_purchase_khata')}
            className="bg-da-depotNavy text-white py-2.5 px-2 rounded-xl shadow-sm flex items-center justify-center gap-2 active:scale-95 transition"
          >
            <ShoppingBag size={18} />
            <span className="text-[13px] font-bold">ক্রয়ের খাতা</span>
          </button>
          )}
        </div>
        )}

        {/* মূল মডিউল গ্রিড */}
        {isShown('operations') && (['operations.stock', 'operations.market', 'operations.sr', 'operations.depot', 'operations.sale', 'operations.expense_khata', 'operations.cashbox', 'operations.bonus', 'operations.reports', 'operations.partners', 'operations.company', 'operations.loans', 'operations.product_list', 'operations.contacts', 'operations.marketing', 'operations.expired', 'operations.warranty'].some(isShown)) && (
        <div className="bg-white rounded-xl border border-da-cardBorder shadow-sm overflow-hidden shrink-0 mt-1">
          <div className="bg-gradient-to-r from-da-depotBg to-white px-3 py-2 border-b border-da-cardBorder flex items-center gap-2">
            <div className="w-1.5 h-4 bg-gradient-to-b from-da-depotAmber to-da-depotBlue rounded-full"></div>
            <h3 className="font-bold text-[12px] text-da-depotNavy">ডিপো অপারেশনস</h3>
          </div>
          <div className="p-2.5 grid grid-cols-4 sm:grid-cols-6 lg:grid-cols-8 gap-y-3 gap-x-1 bg-gradient-to-b from-white to-da-depotBg">
            {isShown('operations.stock') && <DepotModuleButton title="স্টক" icon={Boxes} color="#1565C0" onClick={() => onNavigate('stock')} />}
            {isShown('operations.market') && <DepotModuleButton title="ডিলার" icon={Handshake} color="#D97706" onClick={() => onNavigate('market')} />}
            {isShown('operations.sr') && <DepotModuleButton title="অফিসার" icon={Truck} color="#12386B" onClick={() => onNavigate('sr')} />}
            {isShown('operations.depot') && <DepotModuleButton title="ট্রান্সফার" icon={ArrowRightLeft} color="#0891B2" onClick={() => onNavigate('depot')} />}
            
            {isShown('operations.sale') && <DepotModuleButton title="বিক্রি" icon={ReceiptText} color="#2E7D32" onClick={() => onNavigate('sale')} />}
            {isShown('operations.expense_khata') && <DepotModuleButton title="খরচ" icon={Banknote} color="#D32F2F" onClick={() => onNavigate('expense_khata')} />}
            {isShown('operations.cashbox') && <DepotModuleButton title="ক্যাশবক্স" icon={WalletCards} color="#059669" onClick={() => onNavigate('cashbox')} />}
            {isShown('operations.loans') && <DepotModuleButton title="ঋণ" icon={HandCoins} color="#0E3A5D" onClick={() => onNavigate('loans')} />}
            {isShown('operations.bonus') && <DepotModuleButton title="বোনাস" icon={Gift} color="#E65100" onClick={() => onNavigate('bonus')} />}
            {isShown('operations.reports') && <DepotModuleButton title="রিপোর্টস" icon={BarChart3} color="#00796B" onClick={() => onNavigate('reports')} />}
            
            {isShown('operations.partners') && <DepotModuleButton title="পার্টনার" icon={Handshake} color="#1565C0" onClick={() => onNavigate('partners')} />}
            {isShown('operations.company') && <DepotModuleButton title="কোম্পানি" icon={Building2} color="#455A64" onClick={() => onNavigate('company')} />}
            {/* ধাপ ২: দোকানের দরকারি অপশন ডিপোতেও */}
            {isShown('operations.product_list') && <DepotModuleButton title="প্রোডাক্ট লিস্ট" icon={PackageSearch} color="#0B2F6B" onClick={() => onNavigate('product_list')} />}
            {isShown('operations.contacts') && <DepotModuleButton title="যোগাযোগ" icon={Contact} color="#00796B" onClick={() => onNavigate('contacts')} />}
            {isShown('operations.marketing') && <DepotModuleButton title="মার্কেটিং" icon={Megaphone} color="#1E88E5" onClick={() => onNavigate('marketing')} />}
            {isShown('operations.expired') && <DepotModuleButton title="মেয়াদোত্তীর্ণ" icon={Hourglass} color="#E53935" onClick={() => onNavigate('expired')} />}
            {isShown('operations.warranty') && <DepotModuleButton title="ওয়ারেন্টি" icon={ShieldCheck} color="#00796B" onClick={() => onNavigate('warranty')} />}
          </div>
        </div>

        )}

        {/* সাম্প্রতিক অ্যাক্টিভিটি */}
        {isShown('recent_activities') && (
        <div className="bg-white rounded-xl border border-da-cardBorder shadow-sm p-3 shrink-0 mt-1">
          <div className="flex items-center justify-between mb-2 border-b border-da-cardBorder pb-2">
            <div className="flex items-center gap-2">
              <span className="w-7 h-7 rounded-lg bg-gradient-to-br from-da-depotNavy to-da-depotBlue flex items-center justify-center">
                <History size={15} className="text-white" />
              </span>
              <h3 className="font-bold text-[12px] text-da-depotNavy">সাম্প্রতিক অ্যাক্টিভিটি</h3>
            </div>
            {recentActivities.length > 0 && (
              <button onClick={() => onNavigate('reports')} className="text-[11px] font-bold text-da-depotBlue hover:underline">
                সব দেখুন
              </button>
            )}
          </div>

          {isLoading ? (
            <div className="flex justify-center py-5">
              <Loader2 size={24} className="animate-spin text-da-depotBlue" />
            </div>
          ) : recentActivities.length === 0 ? (
            <div className="flex flex-col items-center py-4">
              <div className="w-12 h-12 rounded-full bg-da-depotBg flex items-center justify-center mb-2">
                <ReceiptText size={22} className="text-da-depotBlue/60" />
              </div>
              <div className="text-center text-[11px] text-da-textMuted font-bold">
                ডিপোতে কোনো সাম্প্রতিক লেনদেন পাওয়া যায়নি।
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {recentActivities.map((act) => (
                <div
                  key={act.id}
                  onClick={() => {
                    if (act.type === 'sale') onNavigate('sale_details', act.id);
                    else if (act.type === 'purchase') onNavigate('purchase_details', act.id);
                    else onNavigate('expense_khata');
                  }}
                  className="flex justify-between items-center bg-da-depotBg hover:bg-da-depotBg/50 p-2 rounded-xl border border-da-cardBorder cursor-pointer active:scale-[0.98] transition-all"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${act.type === 'sale' ? 'bg-emerald-100 text-emerald-700' : act.type === 'purchase' ? 'bg-da-depotBg text-da-depotNavy' : 'bg-red-100 text-red-700'}`}>
                      {act.type === 'sale' ? <ReceiptText size={16} /> : act.type === 'purchase' ? <ShoppingBag size={16} /> : <Banknote size={16} />}
                    </div>
                    <div className="min-w-0">
                      <p className="font-bold text-[11px] text-da-textDark truncate">{act.title}</p>
                      <p className="text-[11px] text-da-textMuted mt-0.5">{act.date ? new Date(act.date).toLocaleDateString('en-GB') : ''}</p>
                    </div>
                  </div>
                  <span className={`font-black text-[12px] shrink-0 pl-2 ${act.type === 'sale' ? 'text-emerald-700' : act.type === 'purchase' ? 'text-da-depotNavy' : 'text-red-700'}`}>
                    {act.type === 'sale' ? '+' : '-'} ৳{formatMoney(act.amount)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
        )}
      </main>

      {/* ড্যাশবোর্ড এডিট প্যানেল: কার্ড/অংশ দেখানো-লুকানো */}
      {isEditOpen && (
        <DashboardEditPanel
          groups={editGroups}
          isShown={isShown}
          onToggle={toggleCard}
          onShowAll={showAllCards}
          onClose={() => setIsEditOpen(false)}
        />
      )}

      {/* কুইক অ্যাকশন (মাঝের + বোতাম) */}
      {isQuickActionOpen && (
        <>
          <div className="fixed inset-0 bg-da-depotNavy/40 z-[60] backdrop-blur-sm lg:hidden" onClick={() => setIsQuickActionOpen(false)}></div>
          <div className="fixed bottom-24 left-1/2 -translate-x-1/2 w-[90%] max-w-sm bg-white rounded-3xl shadow-2xl z-[70] p-4 border border-da-cardBorder lg:hidden">
            <div className="flex justify-between items-center mb-4">
              <h3 className="font-bold text-sm text-da-textDark">কুইক অ্যাকশন</h3>
              <button onClick={() => setIsQuickActionOpen(false)} className="text-da-textMuted bg-da-depotBg rounded-full p-1 active:scale-90 transition"><X size={16} /></button>
            </div>
            <div className="grid grid-cols-4 gap-2">
              {[
                { title: 'কোম্পানি', icon: Building2, screen: 'company' },
                { title: 'বিক্রি', icon: ReceiptText, screen: 'sale' },
                { title: 'খরচ', icon: Banknote, screen: 'expense_khata' },
                { title: 'ট্রান্সফার', icon: ArrowRightLeft, screen: 'depot' },
              ].map(a => (
                <button key={a.screen} onClick={() => { setIsQuickActionOpen(false); onNavigate(a.screen); }} className="flex flex-col items-center gap-1.5 p-1 rounded-xl hover:bg-da-depotBg active:scale-95 transition">
                  <span className="w-11 h-11 rounded-2xl bg-da-depotBlue text-white flex items-center justify-center"><a.icon size={20} /></span>
                  <span className="text-[11px] font-bold text-da-textDark">{a.title}</span>
                </button>
              ))}
            </div>
          </div>
        </>
      )}

      {/* বটম নেভিগেশন বার */}
      <div className="fixed bottom-0 left-0 w-full bg-white/95 backdrop-blur-xl shadow-[0_-12px_30px_-8px_rgba(10,37,64,0.35)] rounded-t-[26px] border-t border-white z-50 shrink-0 lg:hidden">
        <div className="absolute top-0 inset-x-10 h-[2px] rounded-full bg-gradient-to-r from-da-depotNavy via-da-depotBlue to-da-depotAmber"></div>
        <div className="max-w-7xl mx-auto px-4 py-1.5 flex justify-between items-center pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          <DepotNavItem icon={LayoutDashboard} label={t('home')} isSelected={true} onClick={() => onNavigate('dashboard')} />
          <DepotNavItem icon={BookOpenText} label={t('accounts')} isSelected={false} onClick={() => onNavigate('reports')} />
          <div className="relative flex justify-center w-14">
            <button
              onClick={() => setIsQuickActionOpen(!isQuickActionOpen)}
              aria-label="কুইক অ্যাকশন"
              className={`absolute -top-7 w-14 h-14 bg-da-depotBlue rounded-full flex items-center justify-center shadow-lg border-4 border-da-depotBg text-white transition-transform duration-300 z-[90] ${isQuickActionOpen ? 'rotate-45 scale-110' : 'active:scale-95'}`}
            >
              <Plus size={28} strokeWidth={2.4} />
            </button>
          </div>
          <DepotNavItem icon={PackageSearch} label={t('products')} isSelected={false} onClick={() => onNavigate('stock')} />
          <DepotNavItem icon={LayoutGrid} label={t('menu')} isSelected={false} onClick={() => onNavigate('menu')} />
        </div>
      </div>
    </div>
  );
}

function SummaryCard({ title, subtitle, icon: Icon, color, valueClass, cardClass, isLoading, value }: {
  title: string; subtitle?: string; icon: any; color: string; valueClass: string; cardClass: string; isLoading: boolean; value: number | null;
}) {
  return (
    <div className={`relative overflow-hidden bg-gradient-to-b rounded-lg border px-1 py-1.5 flex flex-col justify-center items-center text-center min-w-0 ${cardClass}`}>
      <div className="absolute top-0 inset-x-0 h-[2px]" style={{ background: `linear-gradient(90deg, ${color}, ${shade(color, 0.25)})` }}></div>
      <div className="relative overflow-hidden w-7 h-7 rounded-md flex items-center justify-center mb-0.5 border border-white/30" style={{ background: `linear-gradient(145deg, ${color}, ${shade(color, 0.32)})`, boxShadow: `0 4px 8px -3px ${color}99` }}>
        <Icon size={14} strokeWidth={2.2} className="relative text-white drop-shadow-sm" />
      </div>
      <span className="text-[11px] font-bold text-da-textMuted whitespace-nowrap truncate w-full">{title}</span>
      {isLoading ? (
        <span className="h-3.5 w-12 bg-gray-200 rounded animate-pulse mt-1" aria-label="লোড হচ্ছে" />
      ) : (
        <span className={`font-black text-[11px] mt-0.5 truncate w-full ${valueClass}`}>{value === null ? '—' : `৳${formatMoney(value)}`}</span>
      )}
      {subtitle && <span className="text-[10px] font-bold text-da-textMuted truncate w-full">{subtitle}</span>}
    </div>
  );
}

function DepotModuleButton({ title, icon: Icon, color, onClick }: { title: string, icon: any, color: string, onClick: () => void }) {
  return (
    <button onClick={onClick} className="flex flex-col items-center justify-start cursor-pointer w-full active:scale-95 transition">
      <div className="relative overflow-hidden w-14 h-14 rounded-2xl flex items-center justify-center mb-1.5 border border-white/30" style={{ background: `linear-gradient(145deg, ${color}, ${shade(color, 0.35)})`, boxShadow: `0 8px 14px -6px ${color}AA` }}>
        <span className="absolute -top-4 -right-4 w-10 h-10 rounded-full bg-white/15"></span>
        <Icon size={28} strokeWidth={1.9} className="relative text-white drop-shadow" />
      </div>
      <span className="text-[11px] font-bold text-da-textDark text-center leading-tight">{title}</span>
    </button>
  );
}

function DepotNavItem({ icon: Icon, label, isSelected, onClick }: { icon: any, label: string, isSelected: boolean, onClick: () => void }) {
  return (
    <button onClick={onClick} className="relative flex flex-col items-center gap-0.5 cursor-pointer w-14 pt-1 pb-1">
      <div className={`p-1.5 rounded-xl transition-all duration-300 ${isSelected ? 'bg-gradient-to-br from-da-depotNavy to-da-depotBlue shadow-[0_6px_12px_-4px_rgba(21,101,192,0.75)] -translate-y-0.5' : 'bg-transparent'}`}>
        <Icon size={20} className={`transition-colors duration-300 ${isSelected ? 'text-white' : 'text-da-textMuted'}`} />
      </div>
      <span className={`text-[11px] ${isSelected ? 'font-bold text-da-depotNavy' : 'font-medium text-da-textMuted'}`}>{label}</span>
    </button>
  );
}
// ড্যাশবোর্ড এডিট প্যানেল (সাদা-নেভি): প্রতিটি কার্ড/অংশের পাশে
// দেখানো/লুকানো টগল; বদল সঙ্গে সঙ্গে কার্যকর ও localStorage-এ সেভ।
function DashboardEditPanel({ groups, isShown, onToggle, onShowAll, onClose }: {
  groups: DashboardEditGroup[];
  isShown: (key: string) => boolean;
  onToggle: (key: string) => void;
  onShowAll: () => void;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 bg-da-depotNavy/50 z-[100] flex justify-center items-end sm:items-center backdrop-blur-sm" onClick={onClose}>
      <div
        className="bg-white w-full max-h-[88dvh] sm:max-w-md sm:rounded-2xl rounded-t-2xl overflow-hidden flex flex-col shadow-2xl animate-in slide-in-from-bottom duration-300"
        onClick={e => e.stopPropagation()}
        role="dialog"
        aria-label="ড্যাশবোর্ড এডিট"
      >
        <div className="bg-da-depotNavy text-white px-4 py-3 flex items-center justify-between shrink-0">
          <h3 className="font-bold text-sm flex items-center gap-2"><Pencil size={15} /> ড্যাশবোর্ড এডিট</h3>
          <button onClick={onClose} className="p-1 bg-white/20 rounded-full active:scale-90 transition" aria-label="বন্ধ করুন"><X size={16} /></button>
        </div>
        <p className="px-4 pt-3 text-[11px] font-bold text-da-textMuted leading-relaxed shrink-0">
          কোন কার্ড/অংশ ড্যাশবোর্ডে দেখাবে বেছে নিন। শুধু দেখানো-লুকানো বদলায় — কোনো হিসাব বদলায় না। পছন্দ এই ডিভাইসেই সেভ থাকে।
        </p>
        <div className="flex-1 overflow-y-auto px-4 py-3 flex flex-col gap-3">
          {groups.map(group => (
            <div key={group.title} className="border border-da-cardBorder rounded-xl overflow-hidden shrink-0">
              <div className="bg-da-depotBg px-3 py-1.5 border-b border-da-cardBorder">
                <h4 className="font-bold text-[12px] text-da-depotNavy">{group.title}</h4>
              </div>
              <div className="divide-y divide-da-cardBorder/60">
                {group.items.map(item => {
                  const shown = isShown(item.key);
                  return (
                    <div key={item.key} className="flex items-center justify-between gap-3 px-3 py-2">
                      <span className={`text-[12px] font-bold ${shown ? 'text-da-textDark' : 'text-da-textMuted'}`}>{item.label}</span>
                      <button
                        onClick={() => onToggle(item.key)}
                        aria-pressed={shown}
                        aria-label={`${item.label} ${shown ? 'লুকান' : 'দেখান'}`}
                        className={`shrink-0 flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1.5 rounded-full border active:scale-95 transition ${shown ? 'bg-da-depotNavy text-white border-da-depotNavy' : 'bg-white text-da-textMuted border-da-cardBorder'}`}
                      >
                        {shown ? <Eye size={13} /> : <EyeOff size={13} />}
                        {shown ? 'দেখাচ্ছে' : 'লুকানো'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
        <div className="p-3 border-t border-da-cardBorder bg-da-depotBg flex gap-2 shrink-0">
          <button onClick={onShowAll} className="flex-1 bg-white border border-da-cardBorder text-da-depotNavy py-2.5 rounded-xl font-bold text-sm active:scale-95 transition">সব দেখান</button>
          <button onClick={onClose} className="flex-1 bg-da-depotNavy text-white py-2.5 rounded-xl font-bold text-sm shadow-md active:scale-95 transition">সম্পন্ন</button>
        </div>
      </div>
    </div>
  );
}
