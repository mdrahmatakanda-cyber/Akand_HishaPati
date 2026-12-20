import { useState, useEffect, useRef } from 'react';
import {
  // হেডার
  RefreshCcw, Headset, Mail,
  // সামারি
  ShoppingBasket,
  // কুইক অ্যাকশন
  PackagePlus, ReceiptText,
  // খাতা সমূহ
  BadgeDollarSign, HandCoins, Banknote,
  // আপনার ব্যবসার জন্য
  Contact, PackageSearch, ClipboardList, TrendingUp,
  // ডিপো ও ডিস্ট্রিবিউশন
  Warehouse, Truck, Store, Building2,
  // অন্যান্য ফিচার
  WalletCards, Handshake, Megaphone, Hourglass, ShieldCheck, // কুইক অ্যাকশন ও নেভিগেশন
  Calculator, X, Home, BookOpenText, Boxes, LayoutGrid, Plus,
  // ড্যাশবোর্ড এডিট (কার্ড/অংশ দেখানো-লুকানো)
  Pencil, Eye, EyeOff
} from 'lucide-react';
import { cleanBusinessName, formatMoney, friendlyErrorMessage } from '../lib/utils';
import { ModeBadge } from '../components/ui';
import { useAppContext } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { demoDashboardStatsFor } from '../lib/demoData';

type TimePeriod = 'TODAY' | 'WEEK' | 'MONTH';

interface DashboardProps {
  onNavigate: (screen: string) => void;
  currentMode: 'shop' | 'depot' | 'general';
  modeConfig: any;
  onToggleMode: () => void;
}

// fix round 8 (F): ড্যাশবোর্ড এডিট — কোন কার্ড/অংশ দেখাবে, পছন্দ
// localStorage-এ থাকে (ডিফল্ট সব দেখায়)। শুধু দেখানো/লুকানো বদলায়,
// কোনো হিসাব বদলায় না।
const DASHBOARD_HIDDEN_KEY = 'dashboard_hidden_shop_v1';

interface DashboardEditItem { key: string; label: string; }
interface DashboardEditGroup { title: string; items: DashboardEditItem[]; }

function loadHiddenCards(): string[] {
  try {
    const raw = localStorage.getItem(DASHBOARD_HIDDEN_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch { return []; }
}

// রঙ গাঢ় করার সহায়ক ফাংশন
function shade(hex: string, amount: number): string {
  const n = parseInt(hex.replace('#', ''), 16);
  const r = Math.round(((n >> 16) & 255) * (1 - amount));
  const g = Math.round(((n >> 8) & 255) * (1 - amount));
  const b = Math.round((n & 255) * (1 - amount));
  return `rgb(${r}, ${g}, ${b})`;
}

export default function DashboardPage({ onNavigate, currentMode, modeConfig, onToggleMode }: DashboardProps) {
  const { isDemoMode, demoVersion, t } = useAppContext();
  const { activeBusiness, canAccessAppAccess } = useAuth();
  const showAppAccess = isDemoMode || canAccessAppAccess;

  const [selectedPeriod, setSelectedPeriod] = useState<TimePeriod>('TODAY');
  const [selectedNavIndex, setSelectedNavIndex] = useState(0);
  const [isQuickActionOpen, setIsQuickActionOpen] = useState<boolean>(false);
  // ড্যাশবোর্ড এডিট: লুকানো কার্ড/অংশের key তালিকা (খালি = সব দেখায়)।
  const [hiddenCards, setHiddenCards] = useState<string[]>(loadHiddenCards);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const isShown = (key: string) => !hiddenCards.includes(key);
  const persistHidden = (next: string[]) => {
    setHiddenCards(next);
    try { localStorage.setItem(DASHBOARD_HIDDEN_KEY, JSON.stringify(next)); } catch { /* সংরক্ষণ না হলেও এই সেশনে কাজ করবে */ }
  };
  const toggleCard = (key: string) =>
    persistHidden(hiddenCards.includes(key) ? hiddenCards.filter(k => k !== key) : [...hiddenCards, key]);
  const showAllCards = () => persistHidden([]);

  const editGroups: DashboardEditGroup[] = [
    {
      title: 'উপরের অংশ',
      items: [
        { key: 'summary', label: 'হিসাব বিবরণী কার্ড' },
        { key: 'banner', label: 'ব্যানার' },
      ],
    },
    {
      title: 'খাতা সমূহ',
      items: [
        { key: 'khata', label: 'পুরো বিভাগ' },
        { key: 'khata.purchase_khata', label: 'ক্রয়ের খাতা' },
        { key: 'khata.sale_khata', label: 'বিক্রির খাতা' },
        { key: 'khata.due_khata', label: 'বাকির খাতা' },
        { key: 'khata.expense_khata', label: 'খরচের খাতা' },
      ],
    },
    {
      title: 'আপনার ব্যবসার জন্য',
      items: [
        { key: 'business', label: 'পুরো বিভাগ' },
        { key: 'business.contacts', label: 'যোগাযোগ' },
        { key: 'business.product_list', label: 'প্রোডাক্ট লিস্ট' },
        { key: 'business.stock', label: 'স্টকের হিসাব' },
        { key: 'business.reports', label: 'দোকান রিপোর্ট' },
      ],
    },
    {
      title: 'ডিপো ও ডিস্ট্রিবিউশন',
      items: [
        { key: 'depot', label: 'পুরো বিভাগ' },
        { key: 'depot.depot', label: 'ডিপো' },
        { key: 'depot.sr', label: 'এসআর' },
        { key: 'depot.market', label: 'মার্কেট' },
        { key: 'depot.company', label: 'কোম্পানি' },
      ],
    },
    {
      title: 'অন্যান্য ফিচার',
      items: [
        { key: 'others', label: 'পুরো বিভাগ' },
        { key: 'others.cashbox', label: 'ক্যাশবক্স' },
        { key: 'others.loans', label: 'ঋণ' },
        { key: 'others.partners', label: 'পার্টনার' },
        { key: 'others.marketing', label: 'মার্কেটিং' },
        ...(showAppAccess ? [{ key: 'others.app_access', label: 'অ্যাপ অ্যাক্সেস' }] : []),
        { key: 'others.expired', label: 'মেয়াদোত্তীর্ণ' },
        { key: 'others.warranty', label: 'ওয়ারেন্টি' },
      ],
    },
  ];
  
  // ডাটা স্টেট
  const [dashboardStats, setDashboardStats] = useState<any>(null);
  const [isDataLoading, setIsDataLoading] = useState<boolean>(true);
  // RPC/query ব্যর্থ হলে নীরব ০ নয় — বাংলা এরর ব্যানার + আবার চেষ্টা।
  const [statsError, setStatsError] = useState<string | null>(null);
  const [statsReloadKey, setStatsReloadKey] = useState(0);

  const mainRef = useRef<HTMLElement>(null);

  // ১. স্ক্রল পজিশন রিস্টোর এবং সেভ করার লজিক
  useEffect(() => {
    const savedScroll = sessionStorage.getItem('dashboard_scroll_y');
    if (savedScroll && mainRef.current) {
      mainRef.current.scrollTop = parseInt(savedScroll, 10);
    }
    
    const mainEl = mainRef.current;
    const handleScroll = () => {
      if (mainEl) {
        sessionStorage.setItem('dashboard_scroll_y', mainEl.scrollTop.toString());
      }
    };
    
    if (mainEl) {
      mainEl.addEventListener('scroll', handleScroll);
    }
    
    return () => {
      if (mainEl) {
        mainEl.removeEventListener('scroll', handleScroll);
      }
    };
  }, []);

  // ২. ডাটা ফেচিং লজিক (ডেমু ও রিয়েল)
  useEffect(() => {
    const fetchStats = async () => {
      if (!isDemoMode && !activeBusiness?.id) {
        setIsDataLoading(false);
        return;
      }

      setIsDataLoading(true);
      setStatsError(null);
      try {
        if (isDemoMode) {
          // ডেমো store-এর ledger থেকে হিসাব — বিক্রি/খরচ/বাকি বদলালেই বদলায়।
          setDashboardStats(demoDashboardStatsFor(selectedPeriod));
        } else {
          // রিয়েল মোড: Supabase RPC কল
          const { data, error } = await supabase.rpc('get_dashboard_stats', {
            p_period: selectedPeriod,
            p_business_id: activeBusiness?.id
          });
          if (error) throw error;
          setDashboardStats(data);
        }
      } catch (error) {
        console.error("Dashboard data fetch error:", error);
        setStatsError(friendlyErrorMessage(error, 'হিসাবের তথ্য আনা যায়নি — ইন্টারনেট চেক করে আবার চেষ্টা করুন।'));
      } finally {
        setIsDataLoading(false);
      }
    };

    fetchStats();
  }, [isDemoMode, demoVersion, selectedPeriod, activeBusiness?.id, statsReloadKey]);

  const isSectionVisible = (sectionKey: string) => {
    if (!modeConfig[sectionKey]) return true;
    return modeConfig[sectionKey][currentMode] ?? true;
  };


  const prefix = selectedPeriod === 'TODAY' ? 'আজকের' : selectedPeriod === 'WEEK' ? 'সাপ্তাহিক' : 'এই মাসের';

  return (
    <div className="h-[100dvh] bg-da-depotBg text-da-textDark font-serif flex flex-col overflow-hidden w-full relative">
      
      {/* ============================================================== */}
      {/* ১. প্রিমিয়াম টপ হেডার */}
      {/* ============================================================== */}
      <header className="bg-da-shopNavy text-white shadow-md rounded-b-[22px] shrink-0 z-40 relative overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-b from-white/10 to-transparent pointer-events-none"></div>
        <div className="absolute -top-10 -right-8 w-36 h-36 rounded-full bg-white/10 blur-2xl pointer-events-none"></div>
        <div className="absolute -bottom-12 -left-6 w-32 h-32 rounded-full bg-da-depotBlue/40 blur-2xl pointer-events-none"></div>
        <div className="absolute bottom-0 inset-x-0 h-[2px] bg-gradient-to-r from-da-depotBlue via-white/50 to-da-depotBlue pointer-events-none"></div>

        <div className="max-w-7xl mx-auto px-3 py-2.5 flex items-center justify-between relative z-10">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 bg-white/95 backdrop-blur-sm rounded-xl flex items-center justify-center shadow-[0_4px_14px_rgba(0,0,0,0.3)] ring-2 ring-white/30 border border-white/50 overflow-hidden p-0.5 shrink-0">
              <img 
                src="/logo.png" 
                alt="Logo" 
                className="w-full h-full object-contain"
                onError={(e) => {
                  e.currentTarget.style.display = 'none';
                  e.currentTarget.parentElement!.innerHTML = '<div class="w-full h-full bg-da-depotBlue rounded-lg flex items-center justify-center text-white font-black text-[11px]">DA</div>';
                }}
              />
            </div>
            <div>
              <div className="flex items-center gap-1.5 leading-none">
                <span className="font-black text-[17px] tracking-wide text-white drop-shadow-md truncate max-w-[128px] sm:max-w-[180px] lg:max-w-xs">{cleanBusinessName(activeBusiness?.name) || 'আকন্দ হিসাবপাতি'}</span>
              </div>
              <div className="flex items-center gap-1.5 mt-1">
                <div className="w-5 h-[1px] bg-gradient-to-r from-transparent to-white/60"></div>
<ModeBadge mode={currentMode} />
                <div className="w-5 h-[1px] bg-gradient-to-l from-transparent to-white/60"></div>
              </div>
            </div>
          </div>

          {/* ৪টি আইকন: এডিট, মোড, সাহায্য, ইনবক্স */}
          <div className="flex items-center gap-3">
            <button onClick={() => setIsEditOpen(true)} className="flex flex-col items-center text-white/90 hover:text-white transition cursor-pointer group">
              <span className="w-[30px] h-[30px] rounded-xl bg-white/10 ring-1 ring-white/20 backdrop-blur-sm flex items-center justify-center group-active:scale-90 transition">
                <Pencil size={16} className="drop-shadow-sm group-hover:scale-110 transition-transform" />
              </span>
              <span className="text-[11px] font-medium mt-0.5 drop-shadow-sm">এডিট</span>
            </button>

            <button onClick={onToggleMode} className="flex flex-col items-center text-white/90 hover:text-white transition cursor-pointer group">
              <span className="w-[30px] h-[30px] rounded-xl bg-white/10 ring-1 ring-white/20 backdrop-blur-sm flex items-center justify-center group-active:scale-90 transition">
                <RefreshCcw size={18} className="drop-shadow-sm group-hover:scale-110 transition-transform" />
              </span>
              <span className="text-[11px] font-medium mt-0.5 drop-shadow-sm">{currentMode === 'depot' ? 'দোকান' : 'ডিপো'}</span>
            </button>

            <button onClick={() => onNavigate('help')} className="flex flex-col items-center text-white/90 hover:text-white transition cursor-pointer group">
              <span className="w-[30px] h-[30px] rounded-xl bg-white/10 ring-1 ring-white/20 backdrop-blur-sm flex items-center justify-center group-active:scale-90 transition">
                <Headset size={18} className="drop-shadow-sm group-hover:scale-110 transition-transform" />
              </span>
              <span className="text-[11px] font-medium mt-0.5 drop-shadow-sm">সাহায্য</span>
            </button>
            
            <div 
              onClick={() => onNavigate('inbox')} 
              className="relative flex flex-col items-center cursor-pointer text-white/90 hover:text-white transition group"
            >
              <span className="relative w-[30px] h-[30px] rounded-xl bg-white/10 ring-1 ring-white/20 backdrop-blur-sm flex items-center justify-center group-active:scale-90 transition">
                <Mail size={18} className="drop-shadow-sm group-hover:scale-110 transition-transform" />
              </span>
              <span className="text-[11px] font-medium mt-0.5 drop-shadow-sm">ইনবক্স</span>
            </div>
          </div>
        </div>
      </header>

      {/* ============================================================== */}
      {/* মেইন বডি */}
      {/* ============================================================== */}
      <main ref={mainRef} className="flex-1 min-h-0 overflow-y-auto w-full max-w-7xl mx-auto p-2.5 lg:p-6 flex flex-col gap-2.5 pb-28 lg:pb-8 scrollbar-hide">
        
        {/* ২. সামারি সেকশন */}
        {statsError && (
          <div className="bg-red-50 border border-red-200 rounded-2xl px-3 py-2.5 flex items-center gap-2 shrink-0" role="alert">
            <p className="flex-1 min-w-0 text-[12px] font-bold text-red-700 leading-snug">
              হিসাবের তথ্য আনা যায়নি — {statsError}
            </p>
            <button
              onClick={() => setStatsReloadKey(k => k + 1)}
              disabled={isDataLoading}
              className="shrink-0 bg-da-depotNavy text-white text-[12px] font-bold px-3 py-1.5 rounded-lg active:scale-95 transition disabled:opacity-60"
            >
              {isDataLoading ? 'চেষ্টা চলছে...' : 'আবার চেষ্টা'}
            </button>
          </div>
        )}

        {isShown('summary') && (
        <div className="bg-white rounded-[18px] border border-da-cardBorder p-2 shadow-[0_8px_22px_-10px_rgba(10,37,64,0.35)] shrink-0">
          
          {/* দৈনিক / সাপ্তাহিক / মাসিক টগল */}
          <div className="flex justify-between items-center py-2">
            <span className="text-[12px] font-bold text-da-textDark">
              {prefix} হিসাব বিবরণী
            </span>
            <div className="bg-da-depotBg p-0.5 rounded-full flex items-center shadow-inner">
              <button
                onClick={() => setSelectedPeriod('TODAY')}
                className={`px-3 py-1 text-[11px] rounded-full font-bold transition cursor-pointer ${
                  selectedPeriod === 'TODAY' ? 'bg-da-depotBlue text-white shadow-md' : 'text-da-textMuted'
                }`}
              >
                দৈনিক
              </button>
              <button
                onClick={() => setSelectedPeriod('WEEK')}
                className={`px-3 py-1 text-[11px] rounded-full font-bold transition cursor-pointer ${
                  selectedPeriod === 'WEEK' ? 'bg-da-depotBlue text-white shadow-md' : 'text-da-textMuted'
                }`}
              >
                সাপ্তাহিক
              </button>
              <button
                onClick={() => setSelectedPeriod('MONTH')}
                className={`px-3 py-1 text-[11px] rounded-full font-bold transition cursor-pointer ${
                  selectedPeriod === 'MONTH' ? 'bg-da-depotBlue text-white shadow-md' : 'text-da-textMuted'
                }`}
              >
                মাসিক
              </button>
            </div>
          </div>

          {/* বিক্রি, খরচ ও বাকি বক্স */}
          <div className="grid grid-cols-3 w-full gap-1.5">
            <div className="min-w-0 bg-white border border-da-cardBorder rounded-xl p-1.5 flex flex-col items-center justify-center shadow-sm">
              <span className="text-[11px] text-da-textDark font-bold mb-0.5 whitespace-nowrap">{prefix} বিক্রি</span>
              <span className="text-[13px] font-black text-da-depotBlue whitespace-nowrap">
                ৳{isDataLoading ? "..." : statsError && !dashboardStats ? "—" : formatMoney(dashboardStats?.sales || 0)}
              </span>
            </div>

            <div className="min-w-0 bg-white border border-da-cardBorder rounded-xl p-1.5 flex flex-col items-center justify-center shadow-sm">
              <span className="text-[11px] text-da-textDark font-bold mb-0.5 whitespace-nowrap">{prefix} খরচ</span>
              <span className="text-[13px] font-black text-da-red whitespace-nowrap">
                ৳{isDataLoading ? "..." : statsError && !dashboardStats ? "—" : formatMoney(dashboardStats?.expense || 0)}
              </span>
            </div>

            <div className="min-w-0 bg-white border border-da-cardBorder rounded-xl p-1.5 flex flex-col items-center justify-center shadow-sm">
              <span className="text-[11px] text-da-textDark font-bold mb-1 whitespace-nowrap text-center w-full">{prefix} বাকি</span>
              <div className="flex flex-row w-full gap-1">
                <div className="flex-1 min-w-0 bg-white text-da-green font-bold text-[10px] py-0.5 px-0.5 rounded-md text-center whitespace-nowrap overflow-hidden text-ellipsis ring-1 ring-da-cardBorder">
                  দিয়েছি: {isDataLoading ? "..." : statsError && !dashboardStats ? "—" : formatMoney(dashboardStats?.due_received || 0)}
                </div>
                <div className="flex-1 min-w-0 bg-white text-da-red font-bold text-[10px] py-0.5 px-0.5 rounded-md text-center whitespace-nowrap overflow-hidden text-ellipsis ring-1 ring-da-cardBorder">
                  নিয়েছি: {isDataLoading ? "..." : statsError && !dashboardStats ? "—" : formatMoney(dashboardStats?.due_given || 0)}
                </div>
              </div>
            </div>
          </div>
        </div>

        )}

        {/* ৪. স্লাইডার — আলাদা component, interval-এ পুরো পেজ re-render হয় না */}
        {isShown('banner') && <BannerSlider onNavigate={onNavigate} showAppAccess={showAppAccess} />}

        {/* ================= ৫. বিভাগ ১: খাতা সমূহ ================= */}
        {isSectionVisible('khata') && isShown('khata') && ['khata.purchase_khata', 'khata.sale_khata', 'khata.due_khata', 'khata.expense_khata'].some(isShown) && (
          <DepartmentSection title="খাতা সমূহ">
            {isShown('khata.purchase_khata') && <GridFeatureButton title="ক্রয়ের খাতা" icon={ShoppingBasket} color="#1565C0" onClick={() => onNavigate('purchase_khata')} />}
            {isShown('khata.sale_khata') && <GridFeatureButton title="বিক্রির খাতা" icon={BadgeDollarSign} color="#0A2540" onClick={() => onNavigate('sale_khata')} />}
            {isShown('khata.due_khata') && <GridFeatureButton title="বাকির খাতা" icon={HandCoins} color="#0E3A5D" onClick={() => onNavigate('due_khata')} />}
            {isShown('khata.expense_khata') && <GridFeatureButton title="খরচের খাতা" icon={Banknote} color="#D32F2F" onClick={() => onNavigate('expense_khata')} />}
          </DepartmentSection>
        )}

        {/* ================= ৬. বিভাগ ২: আপনার ব্যবসার জন্য ================= */}
        {isSectionVisible('business') && isShown('business') && ['business.contacts', 'business.product_list', 'business.stock', 'business.reports'].some(isShown) && (
          <DepartmentSection title="আপনার ব্যবসার জন্য">
            {isShown('business.contacts') && <GridFeatureButton title="যোগাযোগ" icon={Contact} color="#1565C0" onClick={() => onNavigate('contacts')} />}
            {isShown('business.product_list') && <GridFeatureButton title="প্রোডাক্ট লিস্ট" icon={PackageSearch} color="#0B2F6B" onClick={() => onNavigate('product_list')} />}
            {isShown('business.stock') && <GridFeatureButton title="স্টকের হিসাব" icon={ClipboardList} color="#0A2540" onClick={() => onNavigate('stock')} />}
            {isShown('business.reports') && <GridFeatureButton title="দোকান রিপোর্ট" icon={TrendingUp} color="#1E88E5" onClick={() => onNavigate('reports')} />}
          </DepartmentSection>
        )}

        {/* ================= ৭. বিভাগ ৩: ডিপো ও ডিস্ট্রিবিউশন ================= */}
        {isSectionVisible('depot') && isShown('depot') && ['depot.depot', 'depot.sr', 'depot.market', 'depot.company'].some(isShown) && (
          <DepartmentSection title="ডিপো ও ডিস্ট্রিবিউশন">
            {isShown('depot.depot') && <GridFeatureButton title="ডিপো" icon={Warehouse} color="#0A2540" onClick={() => onNavigate('depot')} />}
            {isShown('depot.sr') && <GridFeatureButton title="এসআর" icon={Truck} color="#1565C0" onClick={() => onNavigate('sr')} />}
            {isShown('depot.market') && <GridFeatureButton title="মার্কেট" icon={Store} color="#EF6C00" onClick={() => onNavigate('market')} />}
            {isShown('depot.company') && <GridFeatureButton title="কোম্পানি" icon={Building2} color="#455A64" onClick={() => onNavigate('company')} />}
          </DepartmentSection>
        )}

        {/* ================= ৮. বিভাগ ৪: অন্যান্য ফিচার ================= */}
        {isSectionVisible('others') && isShown('others') && (['others.cashbox', 'others.loans', 'others.partners', 'others.marketing', 'others.expired', 'others.warranty'].some(isShown)) && (
          <DepartmentSection title="অন্যান্য ফিচার">
            {isShown('others.cashbox') && <GridFeatureButton title="ক্যাশবক্স" icon={WalletCards} color="#0E3A5D" onClick={() => onNavigate('cashbox')} />}
            {isShown('others.loans') && <GridFeatureButton title="ঋণ" icon={HandCoins} color="#0E3A5D" onClick={() => onNavigate('loans')} />}
            {isShown('others.partners') && <GridFeatureButton title="পার্টনার" icon={Handshake} color="#1565C0" onClick={() => onNavigate('partners')} />}
            {isShown('others.marketing') && <GridFeatureButton title="মার্কেটিং" icon={Megaphone} color="#1E88E5" onClick={() => onNavigate('marketing')} />}
            {isShown('others.expired') && <GridFeatureButton title="মেয়াদোত্তীর্ণ" icon={Hourglass} color="#E53935" onClick={() => onNavigate('expired')} />}
            {isShown('others.warranty') && <GridFeatureButton title="ওয়ারেন্টি" icon={ShieldCheck} color="#0A2540" onClick={() => onNavigate('warranty')} />}
          </DepartmentSection>
        )}

        <div className="h-2"></div>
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

      {/* ============================================================== */}
      {/* কুইক অ্যাকশন মেনু (Popup) */}
      {/* ============================================================== */}
      {isQuickActionOpen && (
        <>
          <div 
            className="fixed inset-0 bg-da-depotNavy/40 z-[60] backdrop-blur-sm transition-opacity"
            onClick={() => setIsQuickActionOpen(false)}
          ></div>
          
          <div className="fixed bottom-24 left-1/2 -translate-x-1/2 w-[90%] max-w-sm bg-white rounded-3xl shadow-[0_20px_50px_-12px_rgba(6,45,94,0.6)] z-[70] p-4 border border-da-cardBorder overflow-hidden animate-in slide-in-from-bottom-5 duration-200">
            <div className="absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-da-depotBlue via-white/50 to-da-depotBlue"></div>
            <div className="flex justify-between items-center mb-4">
              <div className="flex items-center gap-2">
                <div className="w-1.5 h-4 bg-gradient-to-b from-da-depotNavy to-da-depotBlue rounded-full"></div>
                <h3 className="font-bold text-sm text-da-textDark">কুইক অ্যাকশন</h3>
              </div>
              <button onClick={() => setIsQuickActionOpen(false)} className="text-da-textMuted hover:text-da-textDark bg-[#E8ECEB] rounded-full p-1 transition active:scale-90">
                <X size={16} />
              </button>
            </div>
            
            <div className="grid grid-cols-4 gap-2">
              <QuickActionButton title="ক্রয়" icon={PackagePlus} color="#1E88E5" onClick={() => { setIsQuickActionOpen(false); onNavigate('purchase'); }} />
              <QuickActionButton title="বিক্রয়" icon={ReceiptText} color="#0A2540" onClick={() => { setIsQuickActionOpen(false); onNavigate('sale'); }} />
              <QuickActionButton title="খরচ" icon={Banknote} color="#D32F2F" onClick={() => { setIsQuickActionOpen(false); onNavigate('expense_khata'); }} />
              <QuickActionButton title="ক্যালকুলেটর" icon={Calculator} color="#455A64" onClick={() => { setIsQuickActionOpen(false); onNavigate('calculator'); }} />
            </div>
          </div>
        </>
      )}

      {/* ============================================================== */}
      {/* বটম নেভিগেশন বার */}
      {/* ============================================================== */}
      <div className="fixed bottom-0 left-0 w-full bg-white/95 backdrop-blur-xl shadow-[0_-12px_30px_-8px_rgba(6,45,94,0.3)] rounded-t-[26px] border-t border-white z-[80] shrink-0 lg:hidden">
        <div className="absolute top-0 inset-x-10 h-[2px] rounded-full bg-gradient-to-r from-da-depotBlue via-da-depotNavy to-da-depotBlue"></div>

        <div className="max-w-7xl mx-auto px-4 py-1 flex justify-between items-center relative pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          <BottomNavItem icon={Home} label={t('home')} isSelected={selectedNavIndex === 0} onClick={() => { setSelectedNavIndex(0); onNavigate('dashboard'); }} />
          <BottomNavItem icon={BookOpenText} label={t('accounts')} isSelected={selectedNavIndex === 1} onClick={() => { setSelectedNavIndex(1); onNavigate('reports'); }} />
          
          <div className="relative flex justify-center w-14">
            <button 
              onClick={() => setIsQuickActionOpen(!isQuickActionOpen)}
              className={`absolute -top-7 w-14 h-14 bg-gradient-to-br from-da-depotBlue to-da-depotNavy rounded-full flex items-center justify-center shadow-[0_10px_22px_-6px_rgba(21,101,192,0.75)] border-4 border-da-depotBg text-white transition-transform duration-300 cursor-pointer z-[90] ${isQuickActionOpen ? 'rotate-45 scale-110' : 'active:scale-95'}`}
            >
              <Plus size={28} strokeWidth={2.4} />
            </button>
          </div>

          <BottomNavItem icon={Boxes} label={t('products')} isSelected={selectedNavIndex === 3} onClick={() => { setSelectedNavIndex(3); onNavigate('product_list'); }} />
          <BottomNavItem icon={LayoutGrid} label={t('menu')} isSelected={selectedNavIndex === 4} onClick={() => { setSelectedNavIndex(4); onNavigate('menu'); }} />
        </div>
      </div>
    </div>
  );
}

// ==============================================================
// 🧩 রি-ইউজেবল কম্পোনেন্টস
// ==============================================================

// ব্যানার স্লাইডার আলাদা component: নিজের state/interval নিজের ভিতরে,
// তাই প্রতি ৩.৫ সেকেন্ডে শুধু স্লাইডারটাই re-render হয়, পুরো
// ড্যাশবোর্ড নয়। প্রথম ছবি eager, বাকিগুলো lazy।
function BannerSlider({ onNavigate, showAppAccess }: { onNavigate: (screen: string) => void; showAppAccess: boolean }) {
  const bannerImages = ['/banners/slide1.jpg', '/banners/slide2.jpg', '/banners/slide3.jpg'];
  const [currentSlide, setCurrentSlide] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentSlide((prev) => (prev + 1) % bannerImages.length);
    }, 3500);
    return () => clearInterval(timer);
  }, [bannerImages.length]);

  return (
    <div className="relative w-full h-20 sm:h-24 rounded-2xl overflow-hidden shadow-[0_8px_20px_-10px_rgba(10,37,64,0.6)] ring-1 ring-da-cardBorder bg-gradient-to-r from-da-depotNavy via-da-depotBlue to-da-depotNavy shrink-0">
      {bannerImages.map((img, idx) => (
        <div
          key={idx}
          className={`absolute inset-0 transition-opacity duration-1000 cursor-pointer ${currentSlide === idx ? 'opacity-100 z-10' : 'opacity-0 z-0 pointer-events-none'}`}
          onClick={() => idx === 0 ? onNavigate('reports') : idx === 1 ? onNavigate(showAppAccess ? 'app_access' : 'help') : onNavigate('help')}
        >
          <img
            src={img}
            alt={`Banner ${idx + 1}`}
            loading={idx === 0 ? 'eager' : 'lazy'}
            decoding="async"
            className="w-full h-full object-cover"
            onError={(e) => { e.currentTarget.style.display = 'none'; }}
          />
        </div>
      ))}

      <div className="absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-da-depotNavy/50 to-transparent z-10 pointer-events-none"></div>

      <div className="absolute bottom-1 left-1/2 -translate-x-1/2 flex items-center gap-1 z-20 bg-da-depotNavy/40 backdrop-blur-sm px-1.5 py-0.5 rounded-full">
        {bannerImages.map((_, idx) => (
          <div key={idx} className={`h-1 rounded-full transition-all duration-300 ${currentSlide === idx ? 'w-4 bg-white' : 'w-1 bg-white/50'}`} />
        ))}
      </div>
    </div>
  );
}

function DepartmentSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="bg-white rounded-2xl border border-da-cardBorder shadow-[0_6px_18px_-10px_rgba(10,37,64,0.35)] overflow-hidden shrink-0">
      <div className="bg-gradient-to-r from-da-depotBg to-da-depotBg px-3 py-2 flex items-center gap-2 border-b border-da-cardBorder">
        <div className="w-1.5 h-4 bg-gradient-to-b from-da-depotNavy to-da-depotBlue rounded-full"></div>
        <h3 className="font-bold text-[12px] text-da-textDark">{title}</h3>
      </div>
      <div className="p-3 grid grid-cols-4 sm:grid-cols-6 lg:grid-cols-8 gap-y-4 gap-x-1 bg-gradient-to-b from-white to-da-depotBg">
        {children}
      </div>
    </div>
  );
}

function GridFeatureButton({ title, icon: Icon, color, onClick }: { title: string; icon: any; color: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="flex flex-col items-center justify-start group cursor-pointer w-full">
      <div 
        className="relative overflow-hidden w-12 h-12 rounded-[16px] flex items-center justify-center border border-white/30 transition-transform active:scale-90"
        style={{
          background: `linear-gradient(145deg, ${color}, ${shade(color, 0.32)})`,
          boxShadow: `0 6px 12px -4px ${color}99, inset 0 1px 0 rgba(255,255,255,0.35)`
        }}
      >
        <span className="absolute -top-3 -right-3 w-8 h-8 rounded-full bg-white/15"></span>
        <Icon className="relative text-white drop-shadow-sm" size={24} strokeWidth={1.9} />
      </div>
      <span className="mt-1.5 text-[11px] font-bold text-da-textDark text-center leading-tight whitespace-normal break-words w-full px-0.5">
        {title}
      </span>
    </button>
  );
}

function QuickActionButton({ title, icon: Icon, color, onClick }: { title: string; icon: any; color: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="flex flex-col items-center justify-center gap-1.5 p-1 rounded-xl hover:bg-da-depotBg active:bg-da-depotBg transition cursor-pointer">
      <div 
        className="relative overflow-hidden w-11 h-11 rounded-2xl flex items-center justify-center border border-white/30"
        style={{
          background: `linear-gradient(145deg, ${color}, ${shade(color, 0.32)})`,
          boxShadow: `0 6px 12px -4px ${color}99, inset 0 1px 0 rgba(255,255,255,0.35)`
        }}
      >
        <span className="absolute -top-3 -right-3 w-7 h-7 rounded-full bg-white/15"></span>
        <Icon className="relative text-white drop-shadow-sm" size={20} strokeWidth={2} />
      </div>
      <span className="text-[11px] font-bold text-da-textDark">{title}</span>
    </button>
  );
}

function BottomNavItem({ icon: Icon, label, isSelected, onClick }: { icon: any; label: string; isSelected: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} className="flex flex-col items-center gap-0.5 cursor-pointer w-12 pt-1">
      <div className={`p-1.5 rounded-full transition-all duration-300 ${isSelected ? 'bg-gradient-to-br from-da-depotBlue to-da-depotNavy shadow-[0_6px_12px_-4px_rgba(10,37,64,0.75)] -translate-y-0.5' : 'bg-transparent'}`}>
        <Icon size={18} className={`transition-colors duration-300 ${isSelected ? 'text-white' : 'text-da-textMuted'}`} />
      </div>
      <span className={`text-[11px] ${isSelected ? 'font-bold text-da-depotBlue' : 'font-medium text-da-textMuted'}`}>
        {label}
      </span>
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
