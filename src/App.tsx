import { useState, useEffect, useRef, lazy, Suspense, Component, type ComponentType, type ReactNode, type ErrorInfo } from 'react';
import { WifiOff, LogOut, X, AlertTriangle, Loader2, MessageCircle, Mail,
  Home, BookOpenText, Boxes, LayoutGrid, Store, Warehouse, ReceiptText, PackagePlus,
  HandCoins, Banknote, Contact, PackageSearch, ClipboardList, TrendingUp, Truck,
  Building2, WalletCards, Handshake, Megaphone, KeyRound, Hourglass, ShieldCheck,
  Printer, Recycle, Calculator, HelpCircle, Inbox, ArrowRightLeft, Gift, Repeat } from 'lucide-react';

// পাতাগুলো lazy-load করা: প্রতিটি পাতা আলাদা chunk হিসেবে লোড হয়, প্রথম
// লোডে শুধু দরকারি কোড আসে। barrel ('./pages') দিয়ে import করা হয়নি —
// barrel দিয়ে করলে সব পাতা এক chunk-এ জড়ো হয়ে splitting নষ্ট হতো।
// AuthPage / SetupBusinessPage ইচ্ছাকৃতভাবে eager: এগুলো লগইন/সেটআপের
// গেট-স্ক্রিন, প্রথম পেইন্টেই লাগে, আর ছোট।

// নতুন deploy-এর পর পুরনো ক্যাশের chunk চাইলে import ব্যর্থ হয়
// ("Failed to fetch dynamically imported module")। তখন session-এ
// একবার নিজে থেকে reload করে নতুন build নেওয়া হয় — ব্যবহারকারী
// এরর পেজ দেখে না, অসীম reload-ও হয় না (sessionStorage পতাকা)।
const CHUNK_RELOAD_KEY = 'hisabpati-chunk-reloaded';
export function isChunkLoadError(error: unknown): boolean {
  const msg = String((error as any)?.message || error || '');
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|ChunkLoadError/i.test(msg);
}
export function reloadOnceForNewBuild(): boolean {
  try {
    if (sessionStorage.getItem(CHUNK_RELOAD_KEY)) return false;
    sessionStorage.setItem(CHUNK_RELOAD_KEY, '1');
  } catch { return false; }
  window.location.reload();
  return true;
}
function lazyWithRetry<T extends ComponentType<any>>(load: () => Promise<{ default: T }>) {
  return lazy(async () => {
    try {
      return await load();
    } catch (error) {
      if (isChunkLoadError(error) && reloadOnceForNewBuild()) {
        // reload হচ্ছে — ততক্ষণ লোডিং অবস্থায় থাকুক, এরর নয়।
        return new Promise<{ default: T }>(() => {});
      }
      throw error;
    }
  });
}

const DashboardPage = lazyWithRetry(() => import('./pages/DashboardPage'));
const DepotDashboardPage = lazyWithRetry(() => import('./pages/depot/DepotDashboardPage'));
const DepotStockPage = lazyWithRetry(() => import('./pages/depot/DepotStockPage'));
const DepotDealerPage = lazyWithRetry(() => import('./pages/depot/DepotDealerPage'));
const DepotOfficerPage = lazyWithRetry(() => import('./pages/depot/DepotOfficerPage'));
const DepotBonusPage = lazyWithRetry(() => import('./pages/depot/DepotBonusPage'));
const DepotCompanyPage = lazyWithRetry(() => import('./pages/depot/DepotCompanyPage'));
const DepotStockInPage = lazyWithRetry(() => import('./pages/depot/DepotStockInPage'));
const DepotExpensePage = lazyWithRetry(() => import('./pages/depot/DepotExpensePage'));
const DepotReportsPage = lazyWithRetry(() => import('./pages/depot/DepotReportsPage'));
const DepotTransferPage = lazyWithRetry(() => import('./pages/depot/DepotTransferPage'));
const DepotSalesKhataPage = lazyWithRetry(() => import('./pages/depot/DepotSalesKhataPage'));
const DepotPurchaseKhataPage = lazyWithRetry(() => import('./pages/depot/DepotPurchaseKhataPage'));

const PurchasePage = lazyWithRetry(() => import('./pages/PurchasePage'));
const SalePage = lazyWithRetry(() => import('./pages/SalePage'));
const PurchaseKhataPage = lazyWithRetry(() => import('./pages/PurchaseKhataPage'));
const SaleKhataPage = lazyWithRetry(() => import('./pages/SaleKhataPage'));
const DueKhataPage = lazyWithRetry(() => import('./pages/DueKhataPage'));
const ExpenseKhataPage = lazyWithRetry(() => import('./pages/ExpenseKhataPage'));
const ContactsPage = lazyWithRetry(() => import('./pages/ContactsPage'));
const ProductListPage = lazyWithRetry(() => import('./pages/ProductListPage'));
const StockPage = lazyWithRetry(() => import('./pages/StockPage'));
const ReportsPage = lazyWithRetry(() => import('./pages/ReportsPage'));
const MarketPage = lazyWithRetry(() => import('./pages/MarketPage'));
const CompanyPage = lazyWithRetry(() => import('./pages/CompanyPage'));
const CashboxPage = lazyWithRetry(() => import('./pages/CashboxPage'));
const PartnersPage = lazyWithRetry(() => import('./pages/PartnersPage'));
const MarketingPage = lazyWithRetry(() => import('./pages/MarketingPage'));
const AppAccessPage = lazyWithRetry(() => import('./pages/AppAccessPage'));
const ExpiredPage = lazyWithRetry(() => import('./pages/ExpiredPage'));
const WarrantyPage = lazyWithRetry(() => import('./pages/WarrantyPage'));
const PrinterPage = lazyWithRetry(() => import('./pages/PrinterPage'));
const RecycleBinPage = lazyWithRetry(() => import('./pages/RecycleBinPage'));
const LoanPage = lazyWithRetry(() => import('./pages/LoanPage'));
const PartnerPortalPage = lazyWithRetry(() => import('./pages/PartnerPortalPage'));
const OfficerPortalPage = lazyWithRetry(() => import('./pages/OfficerPortalPage'));
const ApprovalsPage = lazyWithRetry(() => import('./pages/ApprovalsPage'));

const InboxPage = lazyWithRetry(() => import('./pages/InboxPage'));
const HelpPage = lazyWithRetry(() => import('./pages/HelpPage'));
const MenuPage = lazyWithRetry(() => import('./pages/MenuPage'));
const CalculatorPage = lazyWithRetry(() => import('./pages/CalculatorPage'));
const TransactionDetailsPage = lazyWithRetry(() => import('./pages/TransactionDetailsPage'));
const ExpenseHistoryPage = lazyWithRetry(() => import('./pages/ExpenseHistoryPage'));
import AuthPage from './pages/AuthPage';
import SetupBusinessPage from './pages/SetupBusinessPage';

// Lazy chunk লোড ব্যর্থ হলে (নেটওয়ার্ক সমস্যা / পুরনো ক্যাশ) ফাঁকা স্ক্রিনের
// বদলে বাংলা ফলব্যাক + আবার চেষ্টা করার বোতাম দেখায়। রিট্রাইয়ে পাতা রিলোড
// হয়, কারণ ব্যর্থ lazy import-এর promise React ক্যাশ করে রাখে — শুধু
// state রিসেট করলে একই ব্যর্থতাই আবার ছুড়ে দিত।
class PageErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('পাতা লোড করতে সমস্যা:', error, info.componentStack);
    // পুরনো ক্যাশের chunk — session-এ একবার নিজে reload করে সেরে ওঠা।
    if (isChunkLoadError(error)) reloadOnceForNewBuild();
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="h-[100dvh] bg-da-depotBg flex flex-col items-center justify-center p-6 text-center">
          <AlertTriangle size={40} className="text-amber-500 mb-4" />
          <p className="text-base font-bold text-gray-800 mb-1">পাতাটি লোড করা যায়নি</p>
          <p className="text-sm text-gray-500 mb-5">ইন্টারনেট কানেকশন চেক করে আবার চেষ্টা করুন।</p>
          <button
            onClick={() => window.location.reload()}
            className="bg-da-depotBlue text-white px-6 py-2.5 rounded-xl font-bold text-sm shadow-md active:scale-95 transition"
          >
            আবার চেষ্টা করুন
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

// Lazy পাতা লোড হওয়ার সময় দেখানো ফলব্যাক (অ্যাপের লোডিং স্টাইলের সাথে মিলিয়ে)।
function PageLoadingFallback() {
  return (
    <div className="h-[100dvh] bg-da-depotBg flex flex-col items-center justify-center">
      <Loader2 size={40} className="text-da-depotBlue animate-spin mb-4" />
      <p className="text-sm font-bold text-gray-500">লোড হচ্ছে...</p>
    </div>
  );
}

// ধাপ ১ (M-1): ডেমো মোড চালু থাকলে সব স্ক্রিনে স্পষ্ট ব্যানার —
// লগইন/অপেক্ষমাণ/সেটআপসহ। এখান থেকে সরাসরি বন্ধও করা যায়।
function DemoBanner() {
  const { isDemoMode, toggleDemoMode } = useAppContext();
  const [identity, setIdentity] = useState<DemoIdentity>(() => getDemoIdentity());
  useEffect(() => {
    const onChange = () => setIdentity(getDemoIdentity());
    window.addEventListener(DEMO_IDENTITY_EVENT, onChange);
    return () => window.removeEventListener(DEMO_IDENTITY_EVENT, onChange);
  }, []);
  if (!isDemoMode) return null;
  return (
    <div className="bg-red-600 text-white text-xs py-2 px-3 flex flex-wrap items-center justify-center gap-2 shadow sticky top-0 z-[200] text-center">
      <AlertTriangle size={14} className="shrink-0" />
      <span className="font-bold">ডেমো মোড চালু আছে — এখানে যা সেভ করবেন তা আসল হিসাবে যাবে না।</span>
      <label className="font-bold flex items-center gap-1">ডেমো পরিচয়:
        <select
          value={identity}
          onChange={(e) => {
            const next = e.target.value as DemoIdentity;
            setDemoIdentity(next);
            demoRecordLogin(next);
          }}
          className="bg-white text-red-700 font-bold px-2 py-0.5 rounded-lg outline-none"
        >
          <option value="owner">মূল মালিক</option>
          <option value="partner-depot">ডিপো পার্টনার</option>
          <option value="partner-shop">দোকান পার্টনার</option>
          <option value="partner-both">দুই মোডের পার্টনার</option>
          <option value="officer">অফিসার</option>
          <option value="officer2">অফিসার ২</option>
          <option value="manager">ম্যানেজার</option>
        </select>
      </label>
      <button onClick={toggleDemoMode} className="bg-white text-red-700 font-bold px-2.5 py-0.5 rounded-lg shrink-0 active:scale-95 transition">ডেমো বন্ধ করুন</button>
    </div>
  );
}

import { AppProvider, useAppContext } from './context/AppContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { supabase } from './lib/supabase';
import { demoRoles, demoIdentityStaff, demoRecordLogin } from './lib/demoData';
import { getDemoIdentity, setDemoIdentity, hasPermission, DEMO_IDENTITY_EVENT, type DemoIdentity } from './lib/access';
import InstallPWA from './components/InstallPWA';
import { GlobalToast } from './components/PremiumToast';
import UpdatePopup from './components/UpdatePopup';

export type ScreenKey =
  | 'dashboard' | 'purchase' | 'sale'
  | 'purchase_khata' | 'sale_khata' | 'due_khata' | 'expense_khata'
  | 'purchase_details' | 'sale_details'
  | 'expense_history'
  | 'contacts' | 'product_list' | 'stock' | 'reports'
  | 'depot' | 'officer' | 'market' | 'company'
  | 'cashbox' | 'partners' | 'marketing' | 'app_access'
  | 'expired' | 'warranty' | 'printer' | 'recycle_bin'
  | 'inbox' | 'help' | 'menu' | 'calculator' | 'bonus' | 'depot_sales_khata' | 'depot_purchase_khata' | 'loans'
  | 'partner_portal' | 'officer_portal' | 'approvals';

// fix16: দোকান ও ডিপো সম্পূর্ণ আলাদা — 'general' মোড নেই (পুরনো সেভ দোকান ধরা হয়)।
export type BusinessMode = 'shop' | 'depot';

export interface ModeConfig {
  [key: string]: { shop: boolean; depot: boolean; general: boolean; }
}

const defaultModeConfig: ModeConfig = {
  khata: { shop: true, depot: true, general: true },
  business: { shop: true, depot: true, general: true },
  // ডিপো বিভাগ শুধু ডিপো মোডে — দোকানে ডিপোর কোনো অপশন নয়
  // (মার্কেট/কোম্পানি দোকান ড্যাশবোর্ডে নিজের বিভাগে আছে)।
  depot: { shop: false, depot: true, general: false },
  others: { shop: true, depot: true, general: true },
};

// AppAccessPage-র দায়িত্বের বিভাগ → App.tsx-র স্ক্রিন। ধাপ ৪ (M-29):
// সব স্ক্রিনই ম্যাপে আছে — reports/cashbox/partners/recycle_bin/app_access
// সহ কোনো স্ক্রিন রোল-ব্যবস্থার বাইরে খোলা নয়। 'সাধারণ' (ড্যাশবোর্ড/মেনু/
// সাহায্য) পুরনো রোলে key না থাকলে খোলা থাকে যাতে স্টাফ লগআউটের পথ না
// হারায়; বাকি বিভাগে key না থাকলে স্টাফের জন্য বন্ধ (fail-closed)।
// মালিকের জন্য সবসময় সব খোলা — মালিক কখনো আটকাবেন না।
const ROLE_SCREEN_MAP: Record<string, ScreenKey[]> = {
  'সাধারণ': ['dashboard', 'menu', 'help', 'inbox', 'calculator'],
  'কেনা': ['purchase', 'company'],
  'বিক্রি করুন': ['sale'],
  'কেনার খাতা': ['purchase_khata', 'depot_purchase_khata', 'purchase_details'],
  'বিক্রির খাতা': ['sale_khata', 'depot_sales_khata', 'sale_details'],
  'বাকি': ['due_khata'],
  'খরচ': ['expense_khata', 'expense_history'],
  'যোগাযোগ': ['contacts', 'market', 'officer', 'company'],
  'প্রোডাক্ট লিস্ট': ['product_list'],
  'স্টকের হিসাব': ['stock', 'depot', 'bonus', 'expired', 'warranty'],
  'মার্কেটিং': ['marketing'],
  'রিপোর্ট': ['reports'],
  'ক্যাশবক্স': ['cashbox'],
  'ঋণ': ['loans'],
  'পার্টনার': ['partners'],
  'রিসাইকেল বিন': ['recycle_bin'],
  'প্রিন্টার': ['printer'],
  'অ্যাপ অ্যাক্সেস': ['app_access'],
  'অনুমোদন': ['approvals'],
};

// স্টাফের রোল/পারমিশন পড়া না গেলে সীমিত অবস্থা: শুধু সাধারণ স্ক্রিন।
const KNOWN_SCREENS: ScreenKey[] = [
  'dashboard', 'purchase', 'sale', 'purchase_khata', 'sale_khata', 'due_khata',
  'expense_khata', 'purchase_details', 'sale_details', 'expense_history',
  'contacts', 'product_list', 'stock', 'reports', 'depot', 'officer', 'market',
  'company', 'cashbox', 'partners', 'marketing', 'app_access', 'expired',
  'warranty', 'printer', 'recycle_bin', 'inbox', 'help', 'menu', 'calculator',
  'bonus', 'depot_sales_khata', 'depot_purchase_khata', 'loans',
  'partner_portal', 'officer_portal', 'approvals',
];
const LIMITED_DENIED: ScreenKey[] = Object.entries(ROLE_SCREEN_MAP)
  .filter(([category]) => category !== 'সাধারণ')
  .flatMap(([, screens]) => screens);

function AppContent() {
  const { user, userStatus, activeBusiness, isLoading, businesses, switchBusiness, signOut, isPasswordRecovery, profileLoadError, accessKind, isOwnerOfActiveBusiness, ownedBusinessIds, staffRole, staffMember, canAccessAppAccess, refreshAuth } = useAuth();
  const { isDemoMode } = useAppContext();
  const [demoIdentity, setDemoIdentityState] = useState<DemoIdentity>(() => getDemoIdentity());
  useEffect(() => {
    const onChange = () => setDemoIdentityState(getDemoIdentity());
    window.addEventListener(DEMO_IDENTITY_EVENT, onChange);
    return () => window.removeEventListener(DEMO_IDENTITY_EVENT, onChange);
  }, []);
  // কার্যকর রোল: ডেমোতে পরিচয় অনুযায়ী, রিয়েলে staff_members.role।
  const demoStaff: any = isDemoMode ? demoIdentityStaff(demoIdentity) : null;
  const effectiveRole = isDemoMode
    ? String(demoStaff?.role || 'OWNER').toUpperCase()
    : (isOwnerOfActiveBusiness || ownedBusinessIds.length > 0 ? 'OWNER' : String(staffRole || '').toUpperCase());
  const isPartnerUser = effectiveRole === 'PARTNER';
  const isOfficerUser = effectiveRole === 'OFFICER';
  const canApproveOrders = effectiveRole === 'OWNER'
    || (effectiveRole === 'MANAGER' && hasPermission(
      isDemoMode ? demoStaff?.permissions : staffMember?.permissions, 'MANAGER', 'manager_approve_orders'));

  // রোল-ভিত্তিক বাধা: null = এখনো যাচাই চলছে। ধাপ ৪ (M-29): fail-open
  // শুধু মালিকের জন্য; স্টাফের ক্ষেত্রে এরর/তথ্য না থাকলে সীমিত।
  const [deniedScreens, setDeniedScreens] = useState<Set<ScreenKey> | null>(null);
  const [roleLoading, setRoleLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);

  // বর্তমান ইউজারের রোল পড়া: staff_members.role → custom_roles.permissions
  // (+ settings: 'রিসাইকেল বিন' সেটিং বন্ধ থাকলে ওই স্ক্রিনও বন্ধ)।
  useEffect(() => {
    let cancelled = false;
    const loadRole = async () => {
      if (!user?.email || !activeBusiness?.id) {
        if (!cancelled) { setDeniedScreens(null); setRoleLoading(false); }
        return;
      }
      if (!cancelled) setRoleLoading(true);
      try {
        // পার্টনার/অফিসার: শুধু নিজের পোর্টাল (+ সাহায্য) — বাকি সব স্ক্রিন
        // বন্ধ, custom_roles দিয়ে খোলে না (SQL ১৭-এ RLS-ও একই বাধা দেয়)।
        if (isPartnerUser || isOfficerUser) {
          const allowed: ScreenKey[] = isPartnerUser ? ['partner_portal', 'help'] : ['officer_portal', 'help'];
          const all = Object.values(ROLE_SCREEN_MAP).flat();
          const denied = new Set<ScreenKey>(all.filter(sc => !allowed.includes(sc)));
          if (!cancelled) { setDeniedScreens(denied); setRoleLoading(false); }
          return;
        }
        // মালিক: সবসময় সব খোলা, কোনো query-ই লাগে না।
        if (!isDemoMode && isOwnerOfActiveBusiness) {
          if (!cancelled) { setDeniedScreens(new Set()); setRoleLoading(false); }
          return;
        }
        let roleName: string | null = null;
        let permissions: Record<string, boolean> | null = null;
        let settings: Record<string, boolean> | null = null;
        if (isDemoMode) {
          // ডেমো পরিচয়ই রোল ঠিক করে (মালিক/ম্যানেজার; পার্টনার/অফিসার উপরে)।
          roleName = effectiveRole;
          if (roleName !== 'OWNER') {
            const demoRole = demoRoles.find(r => r.name === roleName && Boolean((r as any).is_depot))
              || demoRoles.find(r => r.name === roleName);
            permissions = demoRole?.permissions || null;
            settings = (demoRole as any)?.settings || null;
          }
        } else {
          roleName = staffRole;
          if (roleName && roleName !== 'OWNER') {
            // নেট ঝুলে থাকলে স্টাফ অনির্দিষ্টকাল লোডিংয়ে আটকাবে না —
            // ৮ সেকেন্ডে উত্তর না এলে সীমিত অবস্থা (আবার ঢুকলে যাচাই হবে)।
            // মোছা পদবীর অনুমতি চলবে না — deleted_atসহ পড়ে যাচাই
            // (কলাম না থাকলে পুরনো select-এ fallback)।
            const roleQuery = (async () => {
              let res: any = await supabase
                .from('custom_roles').select('permissions, settings, deleted_at')
                .eq('business_id', activeBusiness.id).eq('name', roleName).maybeSingle();
              if (res.error && /deleted_at/.test(String(res.error.message || ''))) {
                res = await supabase
                  .from('custom_roles').select('permissions, settings')
                  .eq('business_id', activeBusiness.id).eq('name', roleName).maybeSingle();
              }
              if (res.data?.deleted_at) return { ...res, data: null };
              return res;
            })();
            const timeout = new Promise<null>(resolve => setTimeout(() => resolve(null), 8000));
            const result: any = await Promise.race([roleQuery, timeout]);
            if (result && !result.error && result.data) {
              permissions = result.data.permissions || null;
              settings = result.data.settings || null;
            }
          }
        }
        if (roleName === 'OWNER') {
          if (!cancelled) { setDeniedScreens(new Set()); setRoleLoading(false); }
          return;
        }
        // স্টাফ কিন্তু রোল/পারমিশন নেই বা পড়া যায়নি → সীমিত (M-29)।
        if (!roleName || !permissions) {
          if (!cancelled) { setDeniedScreens(new Set(LIMITED_DENIED)); setRoleLoading(false); }
          return;
        }
        const denied = new Set<ScreenKey>();
        for (const [category, screens] of Object.entries(ROLE_SCREEN_MAP)) {
          if (category === 'সাধারণ') {
            if (permissions[category] === false) screens.forEach(s => denied.add(s));
          } else if (!permissions[category]) {
            screens.forEach(s => denied.add(s));
          }
        }
        // roleSettings সত্যিই পড়া হয়: রিসাইকেল বিন সেটিং বন্ধ = স্ক্রিন বন্ধ।
        if (settings && settings['রিসাইকেল বিন'] === false) denied.add('recycle_bin');
        // অ্যাপ অ্যাক্সেস রোল-পারমিশন দিয়েও খোলে না — শুধু মালিক/OWNER (C-9)।
        denied.add('app_access');
        // ম্যানেজারের ব্যক্তিগত অনুমতি থাকলে অনুমোদন পাতা খোলে,
        // পদবীর 'অনুমোদন' বিভাগ বন্ধ থাকলেও।
        if (canApproveOrders) denied.delete('approvals');
        if (!cancelled) { setDeniedScreens(denied); setRoleLoading(false); }
      } catch {
        if (!cancelled) {
          setDeniedScreens(isOwnerOfActiveBusiness ? new Set() : new Set(LIMITED_DENIED));
          setRoleLoading(false);
        }
      }
    };
    loadRole();
    return () => { cancelled = true; };
  }, [user?.email, activeBusiness?.id, isDemoMode, isOwnerOfActiveBusiness, staffRole, demoIdentity, effectiveRole, isPartnerUser, isOfficerUser, canApproveOrders]);

  const handleRetryAuth = async () => {
    setRetrying(true);
    try { await refreshAuth(); } finally { setRetrying(false); }
  };

  const [currentScreen, setCurrentScreen] = useState<ScreenKey>(() => {
    // অজানা/পুরনো সেভ করা স্ক্রিনে ফাঁকা পেজ নয় — ড্যাশবোর্ড।
    const saved = localStorage.getItem('currentScreen') as ScreenKey | null;
    return saved && KNOWN_SCREENS.includes(saved) ? saved : 'dashboard';
  });

  useEffect(() => {
    localStorage.setItem('currentScreen', currentScreen);
  }, [currentScreen]);

  // পার্টনার/অফিসার সবসময় নিজের পোর্টালে; ডেমো পরিচয় বদলালে মোডও
  // ওই পরিচয়ের মোডে যায় (অন্য মোডের কিছু দেখা যাবে না)।
  useEffect(() => {
    if (isPartnerUser) setCurrentScreen('partner_portal');
    else if (isOfficerUser) setCurrentScreen('officer_portal');
    else if ((currentScreen === 'partner_portal' || currentScreen === 'officer_portal')
      && (isDemoMode || isOwnerOfActiveBusiness || !roleLoading)) {
      // মালিক/ম্যানেজার ঢুকলে আগের সেভ করা portal স্ক্রিনে আটকে থাকা নয়।
      setCurrentScreen('dashboard');
    }
    if (isDemoMode && demoIdentity !== 'owner' && demoIdentity !== 'partner-both') {
      setCurrentMode(demoIdentity === 'partner-shop' ? 'shop' : 'depot');
    }
    if (!isDemoMode && (isPartnerUser || isOfficerUser) && activeBusiness?.type) {
      setCurrentMode(activeBusiness.type === 'depot' ? 'depot' : 'shop');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demoIdentity, isPartnerUser, isOfficerUser, isDemoMode, activeBusiness?.type, isOwnerOfActiveBusiness, roleLoading]);

  const [isOnline, setIsOnline] = useState<boolean>(navigator.onLine);
  const [showExitModal, setShowExitModal] = useState<boolean>(false);

  const [currentMode, setCurrentMode] = useState<BusinessMode>(() => {
    // পুরনো 'general' সেভ থাকলে দোকান মোড — দোকানের ডাটা ডিপো
    // ব্যবসার নিচে লেখা আর হবে না (নিচের effect ব্যবসাও বদলে দেয়)।
    return localStorage.getItem('appMode') === 'depot' ? 'depot' : 'shop';
  });

  useEffect(() => {
    localStorage.setItem('appMode', currentMode);
  }, [currentMode]);

  // ধাপ ২ (M-3): মোড সেটিংস localStorage-এ স্থায়ী — রিলোডে আগের অবস্থা নয়।
  const [modeConfig, setModeConfig] = useState<ModeConfig>(() => {
    try {
      const saved = localStorage.getItem('modeConfig');
      if (saved) {
        const parsed = JSON.parse(saved);
        const merged: ModeConfig = { ...defaultModeConfig };
        for (const key of Object.keys(defaultModeConfig)) {
          merged[key] = { ...defaultModeConfig[key], ...(parsed[key] || {}) };
        }
        // পুরনো সেভ যাই থাকুক, ডিপো বিভাগ দোকানে কখনো খুলবে না।
        merged.depot = { shop: false, depot: true, general: false };
        return merged;
      }
    } catch { /* ignore */ }
    return defaultModeConfig;
  });
  useEffect(() => {
    try { localStorage.setItem('modeConfig', JSON.stringify(modeConfig)); } catch { /* ignore */ }
  }, [modeConfig]);

  const [selectedTransactionId, setSelectedTransactionId] = useState<string | null>(() => {
    return localStorage.getItem('selectedTransactionId') || null;
  });

  useEffect(() => {
    if (selectedTransactionId) {
      localStorage.setItem('selectedTransactionId', selectedTransactionId);
    } else {
      localStorage.removeItem('selectedTransactionId');
    }
  }, [selectedTransactionId]);

  // রিলোডে মাঝের পেজে থাকলে back ড্যাশবোর্ডে যাবে — stack-এর
  // গোড়ায় সবসময় ড্যাশবোর্ড থাকে।
  const historyStackRef = useRef<ScreenKey[]>(
    currentScreen === 'dashboard' ? ['dashboard'] : ['dashboard', currentScreen],
  );
  const currentScreenRef = useRef<ScreenKey>(currentScreen);
  const isExitingRef = useRef<boolean>(false);
  const historyCount = useRef<number>(0);

  useEffect(() => {
    currentScreenRef.current = currentScreen;
  }, [currentScreen]);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    if (!businesses.length) return;
    if (currentMode === 'depot' && activeBusiness?.type !== 'depot') {
      const depotBiz = businesses.find(b => b.type === 'depot' && b.name.includes('Dream')) || businesses.find(b => b.type === 'depot');
      if (depotBiz) switchBusiness(depotBiz.id);
    } else if (currentMode === 'shop' && activeBusiness?.type !== 'shop') {
      const shopBiz = businesses.find(b => b.type === 'shop');
      if (shopBiz) switchBusiness(shopBiz.id);
    }
  }, [currentMode, businesses, activeBusiness?.id, activeBusiness?.type]);

  const handleToggleMode = async () => {
    // পার্টনার/অফিসার নিজের মোডেই থাকবেন — তবে যেই পার্টনার দুই
    // মোডেই পার্টনার, তিনি মোড বদলে দুই দিকের হিসাবই দেখতে পারবেন।
    const partnerBothModes = isPartnerUser && (isDemoMode
      ? demoIdentity === 'partner-both'
      : businesses.some(b => b.type === 'shop') && businesses.some(b => b.type === 'depot'));
    if ((isPartnerUser && !partnerBothModes) || isOfficerUser) return;
    if (currentMode === 'depot') {
      const shopBiz = businesses.find(b => b.type === 'shop');
      if (shopBiz && activeBusiness?.id !== shopBiz.id) await switchBusiness(shopBiz.id);
      setCurrentMode('shop');
    } else {
      const depotBiz = businesses.find(b => b.type === 'depot' && b.name.includes('Dream')) || businesses.find(b => b.type === 'depot');
      if (depotBiz && activeBusiness?.type !== 'depot') await switchBusiness(depotBiz.id);
      setCurrentMode('depot');
    }
    // মোড বদলালে আগের মোডের ঘোরা পেজ back-এ ফিরবে না।
    historyStackRef.current = currentScreen === 'dashboard' ? ['dashboard'] : ['dashboard', currentScreen];
  };

  // মোড-নির্দিষ্ট পেজের বাধা: সরাসরি/পুরনো সেভ থেকে এলেও অন্য
  // মোডের পেজ খুলবে না — চলতি মোডের ড্যাশবোর্ডে ফিরে যাবে।
  // ডিপোর পেজ (ট্রান্সফার/বোনাস/অফিসার/ডিপো খাতা) দোকানে নয়,
  // দোকানের ওয়ারেন্টি ডিপোতে নয়। মার্কেট/কোম্পানি দুই মোডেই
  // নিজ নিজ রূপে (ডিলার/মার্কেট) আছে বলে বাধার বাইরে।
  useEffect(() => {
    const depotOnly: ScreenKey[] = ['depot', 'bonus', 'officer', 'market', 'company', 'depot_sales_khata', 'depot_purchase_khata'];
    const shopOnly: ScreenKey[] = ['warranty'];
    const blocked = currentMode === 'shop' ? depotOnly.includes(currentScreen) : shopOnly.includes(currentScreen);
    if (blocked) {
      historyStackRef.current = ['dashboard'];
      setCurrentScreen('dashboard');
    }
  }, [currentMode, currentScreen]);

  // Back-navigation-এর নিয়ম (loop বন্ধ):
  //  * ড্যাশবোর্ডে গেলে stack নতুন করে শুরু — আগের ঘোরা পেজগুলো
  //    back-এ আর ফিরে আসবে না।
  //  * মেনুতে গেলে stack = [ড্যাশবোর্ড, মেনু] — back ড্যাশবোর্ডে।
  //  * stack-এ আগে থেকে থাকা পেজে আবার গেলে সেখানেই কেটে
  //    ছোট হয় — একই পেজ দুইবার জমে না, ঘূর্ণি হয় না।
  //  * sidebar (কম্পিউটার) থেকে যেকোনো পেজে গেলে সেটা মূল
  //    পেজ হিসেবে খোলে (navigateRoot) — back সরাসরি ড্যাশবোর্ডে,
  //    আগে দেখা পেজগুলো ঘুরিয়ে আনে না।
  //  * পেজের ভিতর থেকে গেলে (খাতা → বিস্তারিত) স্বাভাবিক push —
  //    back আগের মূল পেজেই ফেরে।
  const navigateTo = (screen: string, id?: string) => {
    // পুরনো 'sr' নাম এলে অফিসার পেজেই যাবে (এসআর বলে আলাদা কিছু নেই)।
    const target = (screen === 'sr' ? 'officer' : screen) as ScreenKey;
    if (target === currentScreen) return;
    if (id) setSelectedTransactionId(id);
    if (target === 'dashboard') {
      historyStackRef.current = ['dashboard'];
    } else if (target === 'menu') {
      historyStackRef.current = ['dashboard', 'menu'];
    } else {
      const stack = historyStackRef.current;
      const existing = stack.indexOf(target);
      if (existing >= 0) {
        historyStackRef.current = stack.slice(0, existing + 1);
      } else {
        stack.push(target);
      }
    }
    setCurrentScreen(target);
  };

  const navigateRoot = (screen: string) => {
    const target = screen as ScreenKey;
    if (target === currentScreen) return;
    historyStackRef.current = target === 'dashboard' ? ['dashboard'] : ['dashboard', target];
    setCurrentScreen(target);
  };

  const goBack = () => {
    const stack = historyStackRef.current;
    // বর্তমান পেজটাই stack-এর মাথায় না থাকলে (মোড বদল/রিলোড)
    // stack মিলিয়ে নেওয়া হয়, যাতে back ভুল জায়গায় না যায়।
    while (stack.length > 1 && stack[stack.length - 1] !== currentScreenRef.current) {
      stack.pop();
    }
    if (stack.length > 1) {
      stack.pop();
      setCurrentScreen(stack[stack.length - 1]);
    } else {
      historyStackRef.current = ['dashboard'];
      setCurrentScreen('dashboard');
    }
  };

  useEffect(() => {
    window.history.pushState(null, '', window.location.href);
    historyCount.current = 1;

    const handlePopState = () => {
      if (isExitingRef.current) return;
      setTimeout(() => {
        window.history.pushState(null, '', window.location.href);
        historyCount.current += 1;
        if (currentScreenRef.current === 'dashboard') {
          setShowExitModal(true);
        } else {
          const event = new CustomEvent('appBack', { cancelable: true });
          const notPrevented = window.dispatchEvent(event);
          if (notPrevented) {
            goBack();
          }
        }
      }, 0);
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const handleConfirmExit = () => {
    isExitingRef.current = true;
    setShowExitModal(false);
    window.history.go(-historyCount.current);
  };

  if (isLoading) {
    return (
      <div className="h-[100dvh] bg-da-depotBg flex flex-col items-center justify-center">
        <Loader2 size={40} className="text-da-depotBlue animate-spin mb-4" />
        <p className="text-sm font-bold text-gray-500">লোড হচ্ছে...</p>
      </div>
    );
  }

  if (isPasswordRecovery) return <><DemoBanner /><AuthPage /><GlobalToast /></>;

  if (!user) return <><DemoBanner /><AuthPage /><GlobalToast /></>;

  // ধাপ ৪ (M-27, Minor 15): শুধু approved ইউজারই অ্যাপে ঢুকবে।
  // pending / rejected / blocked / অজানা স্ট্যাটাস — প্রতিটির স্পষ্ট
  // স্ক্রিন, আবার-চেষ্টা বোতাম ও লগআউটের পথ আছে; কেউ আটকে থাকবে না।
  if (user && userStatus !== 'approved') {
    const userName = user.user_metadata?.name || 'ইউজার';
    const userPhone = user.user_metadata?.phone || '';
    const userEmail = user.email || '';
    const isPending = userStatus === 'pending';
    const isRejected = userStatus === 'rejected';
    const isBlocked = userStatus === 'blocked';

    const whatsappMessage = encodeURIComponent(`আসসালামু আলাইকুম, আমি ${userName} (${userPhone})। আমি আকন্দ হিসাবপাতি অ্যাপে রেজিস্ট্রেশন করেছি। অনুগ্রহ করে আমার অ্যাকাউন্টটি অনুমোদন করুন।`);
    const emailSubject = encodeURIComponent(`Akand HisabPati Account Approval Request - ${userName}`);
    const emailBody = encodeURIComponent(`আসসালামু আলাইকুম,\n\nআমি ${userName} (${userPhone})।\nআমার ইমেইল: ${userEmail}\n\nআমি আকন্দ হিসাবপাতি অ্যাপে রেজিস্ট্রেশন করেছি। অনুগ্রহ করে আমার অ্যাকাউন্টটি অনুমোদন করুন।\n\nধন্যবাদ।`);

    const title = profileLoadError || userStatus === 'unknown'
      ? 'তথ্য লোড করা যায়নি'
      : isPending ? 'অনুমোদনের অপেক্ষায়!'
      : isRejected ? 'অনুরোধ গ্রহণ করা হয়নি'
      : isBlocked ? 'অ্যাকাউন্ট বন্ধ আছে'
      : 'অনুমোদনের অপেক্ষায়!';
    const message = profileLoadError || userStatus === 'unknown'
      ? 'ইন্টারনেট বা সার্ভারের সমস্যায় আপনার তথ্য আনা যায়নি। আবার চেষ্টা করুন।'
      : isPending
        ? 'আপনার অ্যাকাউন্টটি বর্তমানে অ্যাডমিনের অনুমোদনের জন্য অপেক্ষা করছে। অনুমোদন পেলে নিচের "আবার চেষ্টা করুন" বোতামে চাপ দিন। দ্রুত অনুমোদন পেতে নিচের বাটনগুলো ব্যবহার করে যোগাযোগ করুন।'
        : isRejected
          ? 'আপনার অ্যাকাউন্টের অনুরোধটি অ্যাডমিন গ্রহণ করেননি। প্রয়োজনে অ্যাডমিনের সাথে যোগাযোগ করুন।'
          : isBlocked
            ? 'আপনার অ্যাকাউন্টটি অ্যাডমিন বন্ধ করে রেখেছেন। প্রয়োজনে অ্যাডমিনের সাথে যোগাযোগ করুন।'
            : 'আপনার অ্যাকাউন্টের অবস্থা যাচাই করা যাচ্ছে না। আবার চেষ্টা করুন, না হলে অ্যাডমিনের সাথে যোগাযোগ করুন।';

    return (
      <div className="min-h-[100dvh] flex flex-col bg-da-depotBg text-center">
        <DemoBanner />
        <div className="flex-1 flex flex-col items-center justify-center p-5">
        <div className="w-20 h-20 bg-da-depotBlue/10 text-da-depotBlue rounded-full flex items-center justify-center mb-4">
          <AlertTriangle size={40} />
        </div>
        <h1 className="text-xl font-bold text-da-depotNavy mb-2">{title}</h1>
        <p className="text-gray-600 mb-6 text-sm px-4 max-w-md">{message}</p>

        <div className="flex flex-col gap-3 w-full max-w-xs mb-6">
          <button
            onClick={handleRetryAuth}
            disabled={retrying}
            className="w-full bg-da-depotBlue text-white py-3 rounded-xl font-bold shadow-md flex justify-center items-center gap-2 active:scale-95 transition disabled:opacity-60"
          >
            {retrying ? <Loader2 size={18} className="animate-spin" /> : null} আবার চেষ্টা করুন
          </button>
          {/* হোয়াটসঅ্যাপ বাটন */}
          <a
            href={`https://wa.me/8801752005057?text=${whatsappMessage}`}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full bg-[#25D366] text-white py-3 rounded-xl font-bold shadow-md flex justify-center items-center gap-2 active:scale-95 transition"
          >
            <MessageCircle size={18} /> হোয়াটসঅ্যাপে মেসেজ দিন
          </a>

          {/* ইমেইল বাটন */}
          <a
            href={`mailto:mdrahmatakanda@gmail.com?subject=${emailSubject}&body=${emailBody}`}
            className="w-full bg-white border-2 border-da-depotBlue text-da-depotBlue py-3 rounded-xl font-bold shadow-sm flex justify-center items-center gap-2 active:scale-95 transition"
          >
            <Mail size={18} /> ইমেইল করুন
          </a>
        </div>

        <button onClick={signOut} className="text-gray-500 font-bold text-sm hover:underline mt-2">
          অথবা লগআউট করুন
        </button>
        </div>
      </div>
    );
  }

  // ধাপ ৪ (M-27): স্টাফ হিসেবে যুক্ত কিন্তু ব্যবসা লোড হয়নি — নিজের নতুন
  // দোকান বানানোর স্ক্রিনে পড়বে না; আবার-চেষ্টা + মালিককে জানানোর পথ।
  if (user && !activeBusiness && accessKind === 'staff_unlinked') {
    return (
      <div className="min-h-[100dvh] flex flex-col bg-da-depotBg text-center">
        <DemoBanner />
        <div className="flex-1 flex flex-col items-center justify-center p-5">
          <div className="w-20 h-20 bg-da-depotBlue/10 text-da-depotBlue rounded-full flex items-center justify-center mb-4">
            <AlertTriangle size={40} />
          </div>
          <h1 className="text-xl font-bold text-da-depotNavy mb-2">ব্যবসার সাথে যুক্ত হওয়া যায়নি</h1>
          <p className="text-gray-600 mb-6 text-sm px-4 max-w-md">
            আপনাকে স্টাফ হিসেবে যুক্ত করা হয়েছে, কিন্তু মালিকের ব্যবসার তথ্য এখনো লোড হয়নি।
            ইন্টারনেট চেক করে আবার চেষ্টা করুন। তবু না হলে মালিককে বলুন অ্যাপ অ্যাক্সেস থেকে
            আপনার অনুমোদন ও ইমেইল ঠিক আছে কিনা দেখতে।
          </p>
          <div className="flex flex-col gap-3 w-full max-w-xs">
            <button onClick={handleRetryAuth} disabled={retrying} className="w-full bg-da-depotBlue text-white py-3 rounded-xl font-bold shadow-md flex justify-center items-center gap-2 active:scale-95 transition disabled:opacity-60">
              {retrying ? <Loader2 size={18} className="animate-spin" /> : null} আবার চেষ্টা করুন
            </button>
            <button onClick={signOut} className="text-gray-500 font-bold text-sm hover:underline">লগআউট করুন</button>
          </div>
        </div>
      </div>
    );
  }

  if (user && !activeBusiness) return <><DemoBanner /><SetupBusinessPage /></>;

  const renderScreen = () => {
    // ধাপ ৪ (C-9): অ্যাপ অ্যাক্সেস রুট-স্তরেও শুধু মালিক/OWNER-এর জন্য —
    // মেনু লুকানো থাকলেও সরাসরি স্ক্রিনে এলেও খুলবে না (ডেমোতে খোলা)।
    if (currentScreen === 'app_access' && !isDemoMode && !canAccessAppAccess) {
      return (
        <div className="h-[100dvh] bg-da-depotBg flex flex-col items-center justify-center p-5 text-center">
          <div className="w-16 h-16 bg-red-50 text-red-500 rounded-full flex items-center justify-center mb-4">
            <AlertTriangle size={32} />
          </div>
          <h1 className="text-lg font-bold text-gray-800 mb-2">এই পাতা শুধু মালিকের জন্য</h1>
          <p className="text-gray-600 mb-6 text-sm">ইউজার ও অ্যাক্সেস ব্যবস্থাপনা শুধু ব্যবসার মালিকই করতে পারেন।</p>
          <button onClick={goBack} className="bg-da-depotBlue text-white px-6 py-2.5 rounded-xl font-bold shadow-md active:scale-95 transition">ফিরে যান</button>
        </div>
      );
    }
    // রোল যাচাই চলাকালে স্টাফের স্ক্রিন আগেভাগে খুলে যাবে না।
    if (roleLoading && !isDemoMode && !isOwnerOfActiveBusiness && currentScreen !== 'dashboard') {
      return <PageLoadingFallback />;
    }
    // রোল-ভিত্তিক বাধা (UI-স্তর): অনুমতি নেই এমন স্ক্রিন খুললে অস্বীকৃতি দেখানো হয়।
    if (deniedScreens?.has(currentScreen)) {
      return (
        <div className="h-[100dvh] bg-da-depotBg flex flex-col items-center justify-center p-5 text-center">
          <div className="w-16 h-16 bg-red-50 text-red-500 rounded-full flex items-center justify-center mb-4">
            <AlertTriangle size={32} />
          </div>
          <h1 className="text-lg font-bold text-gray-800 mb-2">এই পাতার অনুমতি আপনার নেই</h1>
          <p className="text-gray-600 mb-6 text-sm">আপনার পদবীতে এই স্ক্রিনের অনুমতি দেওয়া হয়নি। প্রয়োজন হলে অ্যাডমিনের সাথে যোগাযোগ করুন।</p>
          <button onClick={goBack} className="bg-da-depotBlue text-white px-6 py-2.5 rounded-xl font-bold shadow-md active:scale-95 transition">ফিরে যান</button>
        </div>
      );
    }

    if (currentScreen === 'partner_portal') return <PartnerPortalPage onBack={isPartnerUser ? undefined : goBack} />;
    if (currentScreen === 'officer_portal') return <OfficerPortalPage onBack={isOfficerUser ? undefined : goBack} />;
    if (currentScreen === 'approvals') return <ApprovalsPage onBack={goBack} onNavigate={navigateTo} />;

    if (currentScreen === 'dashboard') {
      return (
        <>
          {currentMode === 'depot' ? (
            <DepotDashboardPage onNavigate={navigateTo} onToggleMode={handleToggleMode} />
          ) : (
            <DashboardPage onNavigate={navigateTo} currentMode={currentMode} modeConfig={modeConfig} onToggleMode={handleToggleMode} />
          )}
        </>
      );
    }

    if (currentScreen === 'inbox') return <InboxPage onBack={goBack} />;
    if (currentScreen === 'help') return <HelpPage onBack={goBack} onNavigate={navigateTo} />;
    if (currentScreen === 'menu') {
      return (
        <MenuPage
          onBack={goBack}
          onNavigate={navigateTo}
          currentMode={currentMode}
          setCurrentMode={setCurrentMode}
          modeConfig={modeConfig}
          setModeConfig={setModeConfig}
        />
      );
    }
    if (currentScreen === 'calculator') return <CalculatorPage onBack={goBack} />;

    if (currentScreen === 'purchase') {
      return currentMode === 'depot'
        ? <DepotStockInPage onBack={goBack} />
        : <PurchasePage onBack={goBack} />;
    }
    if (currentScreen === 'sale') return <SalePage isDepot={currentMode === 'depot'} onBack={goBack} onNavigate={navigateTo} />;

    if (currentScreen === 'purchase_khata') {
      return currentMode === 'depot'
        ? <DepotPurchaseKhataPage onBack={goBack} />
        : <PurchaseKhataPage onBack={goBack} onNavigate={navigateTo} />;
    }
    if (currentScreen === 'sale_khata') {
      return currentMode === 'depot'
        ? <DepotSalesKhataPage onBack={goBack} onNavigate={navigateTo} />
        : <SaleKhataPage onBack={goBack} onNavigate={navigateTo} />;
    }
    if (currentScreen === 'due_khata') return <DueKhataPage onBack={goBack} onNavigate={navigateTo} />;
    if (currentScreen === 'expense_khata') {
      return currentMode === 'depot'
        ? <DepotExpensePage onBack={goBack} onNavigate={navigateTo} />
        : <ExpenseKhataPage onBack={goBack} onNavigate={navigateTo} />;
    }

    // ✅ ডিপো ক্রয় ও বিক্রয় খাতা রাউটিং
    if (currentScreen === 'depot_sales_khata') return <DepotSalesKhataPage onBack={goBack} onNavigate={navigateTo} />;
    if (currentScreen === 'depot_purchase_khata') return <DepotPurchaseKhataPage onBack={goBack} />;

    if (currentScreen === 'expense_history') return <ExpenseHistoryPage onBack={goBack} />;

    if (currentScreen === 'purchase_details') return <TransactionDetailsPage onBack={goBack} type="purchase" transactionId={selectedTransactionId} />;
    if (currentScreen === 'sale_details') return <TransactionDetailsPage onBack={goBack} type="sale" transactionId={selectedTransactionId} />;

    if (currentScreen === 'contacts') return <ContactsPage onBack={goBack} />;
    if (currentScreen === 'product_list') return <ProductListPage onBack={goBack} onNavigate={navigateTo} currentMode={currentMode} />;
    if (currentScreen === 'stock') {
      return currentMode === 'depot'
        ? <DepotStockPage onBack={goBack} onNavigate={navigateTo} />
        : <StockPage onBack={goBack} onNavigate={navigateTo} />;
    }

    if (currentScreen === 'market') {
      return currentMode === 'depot'
        ? <DepotDealerPage onBack={goBack} onNavigate={navigateTo} />
        : <MarketPage onBack={goBack} />;
    }
    if (currentScreen === 'reports') {
      return currentMode === 'depot'
        ? <DepotReportsPage onBack={goBack} onNavigate={navigateTo} />
        : <ReportsPage onBack={goBack} onNavigate={navigateTo} />;
    }

    if (currentScreen === 'depot') {
      return <DepotTransferPage onBack={goBack} onNavigate={navigateTo} />;
    }

    if (currentScreen === 'bonus') return currentMode === 'depot' ? <DepotBonusPage onBack={goBack} /> : <DashboardPage onNavigate={navigateTo} currentMode={currentMode} modeConfig={modeConfig} onToggleMode={handleToggleMode} />;
    if (currentScreen === 'officer') {
      // অফিসার মডিউল একটাই (আগের এসআর পেজ এখানেই মিলেছে) — শুধু ডিপো মোডে।
      return <DepotOfficerPage onBack={goBack} onNavigate={navigateTo} />;
    }
    if (currentScreen === 'company') {
      return currentMode === 'depot'
        ? <DepotCompanyPage onBack={goBack} onNavigate={navigateTo} />
        : <CompanyPage onBack={goBack} onNavigate={navigateTo} />;
    }

    if (currentScreen === 'cashbox') return <CashboxPage isDepot={currentMode === 'depot'} onBack={goBack} />;
    if (currentScreen === 'loans') return <LoanPage onBack={goBack} />;
    if (currentScreen === 'partners') return <PartnersPage onBack={goBack} />;
    if (currentScreen === 'marketing') return <MarketingPage onBack={goBack} />;
    if (currentScreen === 'app_access') return <AppAccessPage onBack={goBack} onNavigate={navigateTo} />;
    if (currentScreen === 'expired') return <ExpiredPage onBack={goBack} />;
    if (currentScreen === 'warranty') return <WarrantyPage onBack={goBack} />;
    if (currentScreen === 'printer') return <PrinterPage onBack={goBack} onNavigate={navigateTo} />;
    if (currentScreen === 'recycle_bin') return <RecycleBinPage onBack={goBack} />;

    // অজানা স্ক্রিনে ফাঁকা পেজ নয় — ড্যাশবোর্ড।
    return currentMode === 'depot'
      ? <DepotDashboardPage onNavigate={navigateTo} onToggleMode={handleToggleMode} />
      : <DashboardPage onNavigate={navigateTo} currentMode={currentMode} modeConfig={modeConfig} onToggleMode={handleToggleMode} />;
  };

  // অফলাইন ব্যানার: সব স্ক্রিনের ওপরে একটাই ব্যানার (আগে শুধু ড্যাশবোর্ডে
  // ছিল)। লগইন/অপেক্ষমাণ/সেটআপ স্ক্রিনে দেখায় না — ওগুলো early return-এর পরে।
  return (
    <>
      <DemoBanner />
      {!isOnline && (
        <div className="bg-amber-600 text-white text-xs py-1.5 px-4 text-center flex items-center justify-center gap-2 shadow sticky top-0 z-50">
          <WifiOff size={14} />
          <span>ইন্টারনেট নেই — আগের তথ্য দেখানো হচ্ছে। নতুন কিছু সেভ হবে না।</span>
        </div>
      )}
      {/* ধাপ ২: desktop-এ বামে sidebar নেভিগেশন (সব অপশন), মোবাইলে
          আগের মতো bottom nav (ড্যাশবোর্ডে) — একই অপশন দুই জায়গাতেই। */}
      <div className="has-sidebar flex h-[100dvh] w-full overflow-hidden bg-da-depotBg">
        {!isPartnerUser && !isOfficerUser && (
        <DesktopSidebar
          currentScreen={currentScreen}
          currentMode={currentMode}
          businessName={activeBusiness?.name || ''}
          onNavigate={navigateRoot}
          onToggleMode={handleToggleMode}
          deniedScreens={roleLoading && !isDemoMode && !isOwnerOfActiveBusiness ? new Set(LIMITED_DENIED) : deniedScreens}
          showAppAccess={(isDemoMode && effectiveRole === 'OWNER') || canAccessAppAccess}
          showApprovals={canApproveOrders}
        />
        )}
        <div className="flex-1 min-w-0 h-full">
          <PageErrorBoundary>
            <Suspense fallback={<PageLoadingFallback />}>
              {renderScreen()}
            </Suspense>
          </PageErrorBoundary>
        </div>
      </div>

      <InstallPWA />
      <GlobalToast />
      {/* নতুন আপডেটের খবর — এই জায়গায় পৌঁছানো মানেই লগইন করা ও
          ব্যবসা তৈরি (Auth/Setup/অনুমোদন স্ক্রিন আগেই early return),
          তাই পপআপ শুধু মূল অ্যাপেই একবার দেখায়। Demo mode-এও দেখায়। */}
      <UpdatePopup />

      {showExitModal && (
        <div className="fixed inset-0 bg-black/50 z-[999] flex items-center justify-center p-4 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl w-full max-w-xs overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="bg-da-depotNavy p-4 flex flex-col items-center justify-center relative">
              <button onClick={() => setShowExitModal(false)} className="absolute top-2 right-2 p-1 bg-white/10 hover:bg-white/20 rounded-full text-white transition"><X size={16} /></button>
              <div className="w-12 h-12 bg-white/10 rounded-full flex items-center justify-center mb-2 border border-white/20"><AlertTriangle size={24} className="text-amber-300" /></div>
              <h2 className="text-white font-bold text-lg text-center">বের হতে চান?</h2>
            </div>
            <div className="p-4 text-center">
              <p className="text-sm text-gray-600 mb-5">আপনি কি সত্যিই <strong className="text-da-depotBlue">আকন্দ হিসাবপাতি</strong> অ্যাপ থেকে বের হতে চান?</p>
              <div className="flex gap-2 w-full">
                <button onClick={() => setShowExitModal(false)} className="flex-1 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold py-2.5 rounded-xl transition active:scale-95 text-sm">থাকুন</button>
                <button onClick={handleConfirmExit} className="flex-1 bg-red-500 hover:bg-red-600 text-white font-bold py-2.5 rounded-xl transition active:scale-95 flex items-center justify-center gap-1.5 text-sm shadow-md shadow-red-500/30"><LogOut size={16} /> বের হোন</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}


// Desktop sidebar (lg+): মোবাইলের bottom nav-এর একই অপশন প্রশস্ত
// layout-এ। মোড অনুযায়ী লেবেল বদলায় (ডিলার/মার্কেট)।
function DesktopSidebar({ currentScreen, currentMode, businessName, onNavigate, onToggleMode, deniedScreens, showAppAccess, showApprovals }: {
  currentScreen: ScreenKey;
  currentMode: BusinessMode;
  businessName: string;
  onNavigate: (screen: string) => void;
  onToggleMode: () => void;
  deniedScreens: Set<ScreenKey> | null;
  showAppAccess: boolean;
  showApprovals: boolean;
}) {
  const { t } = useAppContext();
  const isDepot = currentMode === 'depot';
  const items: { screen: ScreenKey; label: string; icon: any }[] = [
    { screen: 'dashboard', label: t('home'), icon: Home },
    { screen: 'sale', label: t('sale'), icon: ReceiptText },
    ...(isDepot ? [] : [{ screen: 'purchase' as ScreenKey, label: t('purchase'), icon: PackagePlus }]),
    { screen: 'sale_khata', label: t('sale_khata'), icon: BookOpenText },
    { screen: 'purchase_khata', label: t('purchase_khata'), icon: ClipboardList },
    { screen: 'due_khata', label: t('due_khata'), icon: HandCoins },
    { screen: 'expense_khata', label: t('expense_khata'), icon: Banknote },
    { screen: 'contacts', label: t('contacts'), icon: Contact },
    { screen: 'product_list', label: t('product_list'), icon: PackageSearch },
    { screen: 'stock', label: t('stock'), icon: Boxes },
    { screen: 'reports', label: t('reports'), icon: TrendingUp },
    ...(isDepot ? [{ screen: 'depot' as ScreenKey, label: t('transfer'), icon: ArrowRightLeft }] : []),
    ...(isDepot ? [{ screen: 'market' as ScreenKey, label: t('dealer'), icon: Store }] : []),
    ...(isDepot ? [{ screen: 'officer' as ScreenKey, label: t('officer'), icon: Truck }] : []),
    ...(isDepot ? [{ screen: 'company' as ScreenKey, label: t('company'), icon: Building2 }] : []),
    { screen: 'cashbox', label: t('cashbox'), icon: WalletCards },
    { screen: 'loans', label: 'ঋণ', icon: HandCoins },
    { screen: 'partners', label: t('partners'), icon: Handshake },
    ...(isDepot ? [{ screen: 'bonus' as ScreenKey, label: t('bonus'), icon: Gift }] : []),
    { screen: 'marketing', label: t('marketing'), icon: Megaphone },
    { screen: 'expired', label: t('expired'), icon: Hourglass },
    ...(isDepot ? [] : [{ screen: 'warranty' as ScreenKey, label: t('warranty'), icon: ShieldCheck }]),
    { screen: 'printer', label: t('printer'), icon: Printer },
    { screen: 'calculator', label: t('calculator'), icon: Calculator },
    ...(showApprovals ? [{ screen: 'approvals' as ScreenKey, label: 'অনুমোদন ও ইতিহাস', icon: ShieldCheck }] : []),
    { screen: 'app_access', label: t('app_access'), icon: KeyRound },
    { screen: 'recycle_bin', label: t('recycle_bin'), icon: Recycle },
    { screen: 'inbox', label: t('inbox'), icon: Inbox },
    { screen: 'help', label: t('help'), icon: HelpCircle },
    { screen: 'menu', label: t('menu'), icon: LayoutGrid },
  ];
  // ধাপ ৪: অনুমতি নেই এমন স্ক্রিন মেনুতেও দেখাবে না; অ্যাপ অ্যাক্সেস
  // শুধু মালিক/OWNER দেখবেন (C-9)।
  const visibleItems = items.filter(item =>
    (item.screen !== 'app_access' || showAppAccess) &&
    !(deniedScreens?.has(item.screen))
  );
  return (
    <aside className="hidden lg:flex w-64 shrink-0 flex-col bg-da-depotNavy text-white h-full">
      <div className="p-4 border-b border-white/10">
        <h1 className="font-black text-lg leading-tight">আকন্দ হিসাবপাতি</h1>
        <p className="text-[11px] text-white/70 truncate mt-0.5">{businessName.replace(/\s*[—–-]\s*\d+\s*$/, '')}</p>
        <button
          onClick={onToggleMode}
          className="mt-3 w-full flex items-center justify-center gap-2 bg-white/10 hover:bg-white/20 rounded-xl py-2 text-sm font-bold transition"
        >
          {isDepot ? <Warehouse size={16} /> : <Store size={16} />}
          {isDepot ? t('depot') : t('shop')}
          <Repeat size={14} className="opacity-70" />
        </button>
      </div>
      <nav className="flex-1 overflow-y-auto p-2 flex flex-col gap-0.5">
        {visibleItems.map(item => {
          const Icon = item.icon;
          const active = currentScreen === item.screen;
          return (
            <button
              key={item.screen + item.label}
              onClick={() => onNavigate(item.screen)}
              className={`flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-bold text-left transition ${active ? 'bg-da-depotBlue text-white' : 'text-white/85 hover:bg-white/10'}`}
            >
              <Icon size={17} className="shrink-0" /> {item.label}
            </button>
          );
        })}
      </nav>
    </aside>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppProvider>
        <AppContent />
      </AppProvider>
    </AuthProvider>
  );
}