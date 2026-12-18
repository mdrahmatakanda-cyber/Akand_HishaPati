import { useState, useEffect } from 'react';
import { 
  Headset, Mail, Store,
  Warehouse, HandCoins, Building2, 
  Boxes, Handshake, Truck, ArrowRightLeft, ReceiptText, Banknote, Gift, BarChart3,
  Loader2, History, KeyRound, Recycle,
  LayoutDashboard, BookOpenText, PackageSearch, LayoutGrid, ShoppingBag, WalletCards,
  Plus, X, Contact, Calculator, Megaphone, Hourglass, ShieldCheck, Printer, PackagePlus
} from 'lucide-react';
import { formatMoney, cleanBusinessName, stockValueOf, hasNegativeStock, dueAdvanceTotals, periodRange, localDateStr } from '../../lib/utils';
import { dedupeProducts } from '../../lib/db';
import { ModeBadge } from '../../components/ui';
import { useAppContext } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';
import { demoDepotStats } from '../../lib/demoData';

interface Props {
  onNavigate: (screen: string, id?: string) => void;
  onToggleMode: () => void;
}

function shade(hex: string, amount: number): string {
  const n = parseInt(hex.replace('#', ''), 16);
  const r = Math.round(((n >> 16) & 255) * (1 - amount));
  const g = Math.round(((n >> 8) & 255) * (1 - amount));
  const b = Math.round((n & 255) * (1 - amount));
  return `rgb(${r}, ${g}, ${b})`;
}

export default function DepotDashboardPage({ onNavigate, onToggleMode }: Props) {
  const { isDemoMode, t } = useAppContext();
  const { activeBusiness, businesses, canAccessAppAccess } = useAuth();
  const showAppAccess = isDemoMode || canAccessAppAccess;
  // ধাপ ২: প্রোডাক্ট/ক্যাটাগরি/কোম্পানি কমন — মালিকের সব ব্যবসা।
  const allBizIds = businesses.length > 0 ? businesses.map(b => b.id) : (activeBusiness?.id ? [activeBusiness.id] : []);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [retryTick, setRetryTick] = useState(0);
  const [selectedPeriod, setSelectedPeriod] = useState<'TODAY' | 'WEEK' | 'MONTH'>('TODAY');
  
  const [stats, setStats] = useState({
    stockValue: 0, marketDue: 0, companyPayable: 0,
    receivableAdvance: 0, payableAdvance: 0, negativeStock: false,
    periodSale: 0, periodExpense: 0
  });
  const [recentActivities, setRecentActivities] = useState<any[]>([]);
  const [isQuickActionOpen, setIsQuickActionOpen] = useState(false);

  useEffect(() => {
    const fetchDepotStats = async () => {
      setIsLoading(true);
      setLoadError(false);
      try {
        if (isDemoMode) {
          setStats({
            stockValue: demoDepotStats.stockValue,
            marketDue: demoDepotStats.marketDue,
            companyPayable: demoDepotStats.companyPayable,
            receivableAdvance: 0, payableAdvance: 0, negativeStock: false,
            periodSale: selectedPeriod === 'TODAY' ? demoDepotStats.todaySale : selectedPeriod === 'WEEK' ? demoDepotStats.todaySale * 5 : demoDepotStats.todaySale * 20,
            periodExpense: selectedPeriod === 'TODAY' ? demoDepotStats.todayExpense : selectedPeriod === 'WEEK' ? demoDepotStats.todayExpense * 4 : demoDepotStats.todayExpense * 15
          });
          setRecentActivities([
            { id: '1', type: 'sale', title: 'বিক্রি #DA-2026-0001', date: new Date().toISOString(), amount: 35000 },
            { id: '2', type: 'purchase', title: 'ক্রয় #CH-501', date: new Date(Date.now() - 86400000).toISOString(), amount: 18000 },
            { id: '3', type: 'expense', title: 'গোডাউন ভাড়া', date: new Date(Date.now() - 172800000).toISOString(), amount: 15000 },
          ]);
        } else {
          if (!activeBusiness?.id) return;
          const bizId = activeBusiness.id;
          
          // ধাপ ৩: পরিধির একটাই সংজ্ঞা (utils.periodRange, স্থানীয় তারিখ)।
          const { start: periodStart } = periodRange(selectedPeriod);
          const startDate = periodStart ? localDateStr(periodStart) : localDateStr();

          const [prodRes, dealRes, supRes, saleRes, expRes, recSaleRes, recPurRes, recExpRes, custRes, compRes, unlinkedSaleRes, unlinkedPurRes] = await Promise.all([
            // ধাপ ৩: স্টক মূল্যের একটাই সংজ্ঞা — dedupeProducts-এর canonical
            // তালিকায় depot_stock_quantity × purchase_price (স্টক পেজের মতোই)।
            // কাঁচা row যোগ করলে ডুপ্লিকেট প্রোডাক্টের আলাদা দামে মোট বদলে যেত।
            supabase.from('products').select('*, categories(name), companies(name)').in('business_id', allBizIds.length ? allBizIds : [bizId]),
            supabase.from('dealers').select('due_balance, deleted_at').eq('business_id', bizId),
            supabase.from('suppliers').select('due_balance, deleted_at').eq('business_id', bizId),
            supabase.from('sales').select('total_amount').eq('business_id', bizId).eq('is_depot', true).is('deleted_at', null).gte('sale_date', startDate),
            supabase.from('expenses').select('amount').eq('business_id', bizId).eq('is_depot', true).is('deleted_at', null).gte('date', startDate),
            supabase.from('sales').select('id, receipt_no, total_amount, sale_date').eq('business_id', bizId).eq('is_depot', true).is('deleted_at', null).order('sale_date', { ascending: false }).limit(3),
            supabase.from('purchases').select('id, challan_no, total_amount, purchase_date').eq('business_id', bizId).eq('is_depot', true).is('deleted_at', null).order('purchase_date', { ascending: false }).limit(3),
            supabase.from('expenses').select('id, expense_type, amount, date').eq('business_id', bizId).eq('is_depot', true).is('deleted_at', null).order('date', { ascending: false }).limit(3),
            // ধাপ ৩ (M-14): পাওনা/দেনা বাকির খাতার একই সংখ্যা — কাস্টমার ও
            // কোম্পানিসহ, অগ্রিম আলাদা, মোছা পার্টি বাদ, মালিকহীন দলিলসহ।
            supabase.from('customers').select('id, due_balance, deleted_at').eq('business_id', bizId),
            supabase.from('companies').select('id, due_balance, deleted_at').in('business_id', allBizIds.length ? allBizIds : [bizId]),
            supabase.from('sales').select('id, customer_id, due_amount, is_depot').eq('business_id', bizId).is('deleted_at', null).gt('due_amount', 0),
            supabase.from('purchases').select('id, supplier_id, due_amount, note').eq('business_id', bizId).is('deleted_at', null).gt('due_amount', 0)
          ]);

          // কোনো কোয়েরি ফেল করলে চুপচাপ ৳০ দেখানো যাবে না — এরর জানাতে হবে।
          for (const r of [prodRes, dealRes, supRes, saleRes, expRes, recSaleRes, recPurRes, recExpRes, custRes, compRes, unlinkedSaleRes, unlinkedPurRes]) {
            if ((r as any).error) throw (r as any).error;
          }

          const canonicalProducts = dedupeProducts((prodRes.data || []) as any, bizId);
          const stockVal = stockValueOf(canonicalProducts, 'depot');
          const dealerTotals = dueAdvanceTotals(dealRes.data || []);
          const customerTotals = dueAdvanceTotals(custRes.data || []);
          const supplierTotals = dueAdvanceTotals(supRes.data || []);
          const companyTotals = dueAdvanceTotals(compRes.data || []);
          // মালিকহীন দলিল (পার্টি ব্যালেন্সে নেই) — বাকির খাতার একই নিয়ম:
          // ডিপো বিক্রির বাকি ডিলার ব্যালেন্সে, কোম্পানির মাল কোম্পানি ব্যালেন্সে।
          const customerIds = new Set((custRes.data || []).filter((c: any) => !c.deleted_at && Number(c.due_balance || 0) !== 0).map((c: any) => c.id));
          const supplierIds = new Set((supRes.data || []).filter((c: any) => !c.deleted_at && Number(c.due_balance || 0) !== 0).map((c: any) => c.id));
          const unlinkedReceivable = (unlinkedSaleRes.data || [])
            .filter((x: any) => !x.is_depot && (!x.customer_id || !customerIds.has(x.customer_id)))
            .reduce((a: number, x: any) => a + Number(x.due_amount || 0), 0);
          const unlinkedPayable = (unlinkedPurRes.data || [])
            .filter((x: any) => !String(x.note || '').includes('[কোম্পানি-হিসাব:') && (!x.supplier_id || !supplierIds.has(x.supplier_id)))
            .reduce((a: number, x: any) => a + Number(x.due_amount || 0), 0);
          const dealDue = dealerTotals.due + customerTotals.due + unlinkedReceivable;
          const supDue = supplierTotals.due + companyTotals.due + unlinkedPayable;
          const periodSale = saleRes.data?.reduce((acc, curr) => acc + Number(curr.total_amount || 0), 0) || 0;
          const periodExpense = expRes.data?.reduce((acc, curr) => acc + Number(curr.amount || 0), 0) || 0;

          setStats({
            stockValue: stockVal,
            marketDue: dealDue,
            companyPayable: supDue,
            receivableAdvance: dealerTotals.advance + customerTotals.advance,
            payableAdvance: supplierTotals.advance + companyTotals.advance,
            negativeStock: hasNegativeStock(canonicalProducts, 'depot'),
            periodSale,
            periodExpense
          });

          const combined = [
            ...(recSaleRes.data || []).map((s: any) => ({ id: s.id, type: 'sale', title: `বিক্রি #${s.receipt_no || s.id.slice(0, 6)}`, date: s.sale_date, amount: Number(s.total_amount || 0) })),
            ...(recPurRes.data || []).map((p: any) => ({ id: p.id, type: 'purchase', title: `ক্রয় ${p.challan_no ? `#${p.challan_no}` : ''}`.trim(), date: p.purchase_date, amount: Number(p.total_amount || 0) })),
            ...(recExpRes.data || []).map((e: any) => ({ id: e.id, type: 'expense', title: e.expense_type || 'খরচ', date: e.date, amount: Number(e.amount || 0) }))
          ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()).slice(0, 5);

          setRecentActivities(combined);
        }
      } catch (error) {
        console.error("Depot stats fetch error:", error);
        setLoadError(true);
      } finally {
        setIsLoading(false);
      }
    };
    fetchDepotStats();
  }, [isDemoMode, activeBusiness?.id, selectedPeriod, retryTick]);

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
              <span className="font-bold text-[16px] text-white truncate max-w-[170px] lg:max-w-xs leading-tight">{cleanBusinessName(activeBusiness?.name) || 'সেন্ট্রাল ডিপো'}</span>
              <span className="mt-1"><ModeBadge mode="depot" /></span>
            </div>
          </div>
          <div className="flex items-center gap-2.5">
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
        {loadError && !isLoading && (
          <div className="bg-red-50 border border-red-200 rounded-xl p-3 flex items-center justify-between gap-2 shrink-0">
            <p className="text-[11px] font-bold text-red-700">তথ্য লোড করতে সমস্যা হয়েছে — নিচের হিসাব সঠিক নাও হতে পারে।</p>
            <button onClick={() => setRetryTick(t => t + 1)} className="bg-red-600 text-white text-[11px] font-bold px-3 py-1.5 rounded-lg shrink-0 active:scale-95 transition">আবার চেষ্টা করুন</button>
          </div>
        )}
        
        {/* দৈনিক / সাপ্তাহিক / মাসিক টগল */}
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

        {/* সামারি কার্ড (৫টি) */}
        <div className="grid grid-cols-6 gap-1.5 shrink-0">
          <div className="col-span-2"><SummaryCard title="স্টক মূল্য" subtitle={stats.negativeStock ? 'ঋণাত্মক স্টক আছে!' : undefined} icon={Warehouse} color="#1565C0" valueClass={stats.negativeStock ? 'text-da-red' : 'text-da-depotBlue'} cardClass="from-[#DDEAFB] to-white border-da-cardBorder" isLoading={isLoading} value={stats.stockValue} /></div>
          <div className="col-span-2"><SummaryCard title="পাওনা" subtitle={stats.receivableAdvance > 0 ? `অগ্রিম ৳${formatMoney(stats.receivableAdvance)}` : undefined} icon={HandCoins} color="#D97706" valueClass="text-[#B45309]" cardClass="from-[#FDEFD0] to-white border-[#F5D69A]" isLoading={isLoading} value={stats.marketDue} /></div>
          <div className="col-span-2"><SummaryCard title="দেনা" subtitle={stats.payableAdvance > 0 ? `অগ্রিম ৳${formatMoney(stats.payableAdvance)}` : undefined} icon={Building2} color="#D32F2F" valueClass="text-da-red" cardClass="from-[#FCE2E2] to-white border-[#F3BDBD]" isLoading={isLoading} value={stats.companyPayable} /></div>
          
          {/* আজকের বিক্রি (হরাইজন্টাল কার্ড) */}
          <div className="col-span-3 bg-gradient-to-r from-[#DCFCE7] to-white border border-[#86EFAC] rounded-xl p-2.5 shadow-sm flex items-center gap-3">
            <div className="w-11 h-11 rounded-full flex items-center justify-center shrink-0 bg-green-100 text-green-700 shadow-inner">
              <ReceiptText size={24} className="drop-shadow-sm" />
            </div>
            <div className="flex flex-col">
              <span className="text-[11px] font-bold text-da-textMuted">{selectedPeriod === 'TODAY' ? 'আজকের' : selectedPeriod === 'WEEK' ? 'সাপ্তাহিক' : 'এই মাসের'} বিক্রি</span>
              {isLoading ? <Loader2 size={18} className="animate-spin text-da-green mt-0.5" /> : <span className="font-black text-lg text-da-green leading-none mt-0.5">৳{formatMoney(stats.periodSale)}</span>}
            </div>
          </div>

          {/* আজকের খরচ (হরাইজন্টাল কার্ড) */}
          <div className="col-span-3 bg-gradient-to-r from-[#FEE2E2] to-white border border-[#FCA5A5] rounded-xl p-2.5 shadow-sm flex items-center gap-3">
            <div className="w-11 h-11 rounded-full flex items-center justify-center shrink-0 bg-red-100 text-red-600 shadow-inner">
              <Banknote size={24} className="drop-shadow-sm" />
            </div>
            <div className="flex flex-col">
              <span className="text-[11px] font-bold text-da-textMuted">{selectedPeriod === 'TODAY' ? 'আজকের' : selectedPeriod === 'WEEK' ? 'সাপ্তাহিক' : 'এই মাসের'} খরচ</span>
              {isLoading ? <Loader2 size={18} className="animate-spin text-da-red mt-0.5" /> : <span className="font-black text-lg text-da-red leading-none mt-0.5">৳{formatMoney(stats.periodExpense)}</span>}
            </div>
          </div>
        </div>

        {/* বিক্রির খাতা ও ক্রয়ের খাতা বাটন */}
        <div className="grid grid-cols-3 lg:grid-cols-5 gap-2 shrink-0 mt-1">
          <button
            onClick={() => onNavigate('depot_sales_khata')}
            className="bg-gradient-to-r from-[#059669] to-[#047857] text-white py-2.5 px-2 rounded-xl shadow-sm flex items-center justify-center gap-2 active:scale-95 transition"
          >
            <BookOpenText size={18} />
            <span className="text-[13px] font-bold">বিক্রির খাতা</span>
          </button>
          <button
            onClick={() => onNavigate('due_khata')}
            className="bg-da-depotNavy text-white py-2.5 px-2 rounded-xl shadow-sm flex items-center justify-center gap-2 active:scale-95 transition"
          >
            <HandCoins size={18} />
            <span className="text-[13px] font-bold">বাকির খাতা</span>
          </button>
          <button
            onClick={() => onNavigate('depot_purchase_khata')}
            className="bg-gradient-to-r from-[#2563EB] to-[#1D4ED8] text-white py-2.5 px-2 rounded-xl shadow-sm flex items-center justify-center gap-2 active:scale-95 transition"
          >
            <ShoppingBag size={18} />
            <span className="text-[13px] font-bold">ক্রয়ের খাতা</span>
          </button>
        </div>

        {/* মূল মডিউল গ্রিড (১৩টি) */}
        <div className="bg-white rounded-xl border border-da-cardBorder shadow-sm overflow-hidden shrink-0 mt-1">
          <div className="bg-gradient-to-r from-blue-50 to-white px-3 py-2 border-b border-da-cardBorder flex items-center gap-2">
            <div className="w-1.5 h-4 bg-gradient-to-b from-da-depotAmber to-da-depotBlue rounded-full"></div>
            <h3 className="font-bold text-[12px] text-da-depotNavy">ডিপো অপারেশনস</h3>
          </div>
          <div className="p-2.5 grid grid-cols-4 sm:grid-cols-6 lg:grid-cols-8 gap-y-3 gap-x-1 bg-gradient-to-b from-white to-blue-50">
            <DepotModuleButton title="স্টক" icon={Boxes} color="#1565C0" onClick={() => onNavigate('stock')} />
            <DepotModuleButton title="ডিলার" icon={Handshake} color="#D97706" onClick={() => onNavigate('market')} />
            <DepotModuleButton title="অফিসার" icon={Truck} color="#12386B" onClick={() => onNavigate('sr')} />
            <DepotModuleButton title="ট্রান্সফার" icon={ArrowRightLeft} color="#0891B2" onClick={() => onNavigate('depot')} />
            
            <DepotModuleButton title="বিক্রি" icon={ReceiptText} color="#2E7D32" onClick={() => onNavigate('sale')} />
            <DepotModuleButton title="খরচ" icon={Banknote} color="#D32F2F" onClick={() => onNavigate('expense_khata')} />
            <DepotModuleButton title="ক্যাশবক্স" icon={WalletCards} color="#059669" onClick={() => onNavigate('cashbox')} />
            <DepotModuleButton title="বোনাস" icon={Gift} color="#E65100" onClick={() => onNavigate('bonus')} />
            <DepotModuleButton title="রিপোর্টস" icon={BarChart3} color="#00796B" onClick={() => onNavigate('reports')} />
            
            <DepotModuleButton title="পার্টনার" icon={Handshake} color="#1565C0" onClick={() => onNavigate('partners')} />
            <DepotModuleButton title="কোম্পানি" icon={Building2} color="#455A64" onClick={() => onNavigate('company')} />
            {showAppAccess && <DepotModuleButton title="অ্যাপ এক্সেস" icon={KeyRound} color="#1E88E5" onClick={() => onNavigate('app_access')} />}
            
            <DepotModuleButton title="রিসাইকেল বিন" icon={Recycle} color="#C62828" onClick={() => onNavigate('recycle_bin')} />
            {/* ধাপ ২: দোকানের দরকারি অপশন ডিপোতেও */}
            <DepotModuleButton title="মাল গ্রহণ" icon={PackagePlus} color="#1565C0" onClick={() => onNavigate('purchase')} />
            <DepotModuleButton title="প্রোডাক্ট লিস্ট" icon={PackageSearch} color="#0B2F6B" onClick={() => onNavigate('product_list')} />
            <DepotModuleButton title="যোগাযোগ" icon={Contact} color="#00796B" onClick={() => onNavigate('contacts')} />
            <DepotModuleButton title="ক্যালকুলেটর" icon={Calculator} color="#455A64" onClick={() => onNavigate('calculator')} />
            <DepotModuleButton title="মার্কেটিং" icon={Megaphone} color="#1E88E5" onClick={() => onNavigate('marketing')} />
            <DepotModuleButton title="মেয়াদোত্তীর্ণ" icon={Hourglass} color="#E53935" onClick={() => onNavigate('expired')} />
            <DepotModuleButton title="ওয়ারেন্টি" icon={ShieldCheck} color="#00796B" onClick={() => onNavigate('warranty')} />
            <DepotModuleButton title="প্রিন্টার" icon={Printer} color="#455A64" onClick={() => onNavigate('printer')} />
          </div>
        </div>

        {/* সাম্প্রতিক অ্যাক্টিভিটি */}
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
              <div className="w-12 h-12 rounded-full bg-blue-50 flex items-center justify-center mb-2">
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
                  className="flex justify-between items-center bg-da-depotBg hover:bg-blue-50/50 p-2 rounded-xl border border-da-cardBorder cursor-pointer active:scale-[0.98] transition-all"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${act.type === 'sale' ? 'bg-emerald-100 text-emerald-700' : act.type === 'purchase' ? 'bg-blue-100 text-blue-700' : 'bg-red-100 text-red-700'}`}>
                      {act.type === 'sale' ? <ReceiptText size={16} /> : act.type === 'purchase' ? <ShoppingBag size={16} /> : <Banknote size={16} />}
                    </div>
                    <div className="min-w-0">
                      <p className="font-bold text-[11px] text-da-textDark truncate">{act.title}</p>
                      <p className="text-[11px] text-da-textMuted mt-0.5">{act.date ? new Date(act.date).toLocaleDateString('en-GB') : ''}</p>
                    </div>
                  </div>
                  <span className={`font-black text-[12px] shrink-0 pl-2 ${act.type === 'sale' ? 'text-emerald-700' : act.type === 'purchase' ? 'text-blue-700' : 'text-red-700'}`}>
                    {act.type === 'sale' ? '+' : '-'} ৳{formatMoney(act.amount)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </main>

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
                { title: 'মাল গ্রহণ', icon: PackagePlus, screen: 'purchase' },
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
  title: string; subtitle?: string; icon: any; color: string; valueClass: string; cardClass: string; isLoading: boolean; value: number;
}) {
  return (
    <div className={`relative overflow-hidden bg-gradient-to-b rounded-lg border px-1 py-1.5 flex flex-col justify-center items-center text-center min-w-0 ${cardClass}`}>
      <div className="absolute top-0 inset-x-0 h-[2px]" style={{ background: `linear-gradient(90deg, ${color}, ${shade(color, 0.25)})` }}></div>
      <div className="relative overflow-hidden w-7 h-7 rounded-md flex items-center justify-center mb-0.5 border border-white/30" style={{ background: `linear-gradient(145deg, ${color}, ${shade(color, 0.32)})`, boxShadow: `0 4px 8px -3px ${color}99` }}>
        <Icon size={14} strokeWidth={2.2} className="relative text-white drop-shadow-sm" />
      </div>
      <span className="text-[11px] font-bold text-da-textMuted whitespace-nowrap truncate w-full">{title}</span>
      {isLoading ? (
        <Loader2 size={12} className={`animate-spin mt-0.5 ${valueClass}`} />
      ) : (
        <span className={`font-black text-[11px] mt-0.5 truncate w-full ${valueClass}`}>৳{formatMoney(value)}</span>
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