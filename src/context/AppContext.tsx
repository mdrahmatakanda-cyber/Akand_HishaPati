// src/context/AppContext.tsx
import { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from 'react';
import { useDemoStoreVersion } from '../lib/demoData';

export type AppLanguage = 'bn' | 'en';

// ধাপ ২: ভাষা অপশন কার্যকর — নেভিগেশন/মেনুর মূল লেবেল বাংলা/English
// দুই ভাষাতেই আসে, পছন্দ localStorage-এ স্থায়ী থাকে। পেজের ভেতরের
// হিসাবের লেখা বাংলাতেই থাকে (হিসাবের পরিভাষা), এটা UI লেবেলের স্তর।
const LABELS: Record<string, { bn: string; en: string }> = {
  home: { bn: 'হোম', en: 'Home' },
  accounts: { bn: 'হিসাব', en: 'Accounts' },
  products: { bn: 'পণ্য', en: 'Products' },
  menu: { bn: 'মেনু', en: 'Menu' },
  shop: { bn: 'দোকান', en: 'Shop' },
  depot: { bn: 'ডিপো', en: 'Depot' },
  sale: { bn: 'বিক্রি', en: 'Sale' },
  purchase: { bn: 'ক্রয়', en: 'Purchase' },
  goods_receipt: { bn: 'মাল গ্রহণ', en: 'Goods Receipt' },
  due_khata: { bn: 'বাকির খাতা', en: 'Due Ledger' },
  sale_khata: { bn: 'বিক্রির খাতা', en: 'Sales Ledger' },
  purchase_khata: { bn: 'কেনার খাতা', en: 'Purchase Ledger' },
  expense_khata: { bn: 'খরচের খাতা', en: 'Expense Ledger' },
  contacts: { bn: 'যোগাযোগ', en: 'Contacts' },
  product_list: { bn: 'প্রোডাক্ট লিস্ট', en: 'Product List' },
  stock: { bn: 'স্টক', en: 'Stock' },
  reports: { bn: 'রিপোর্ট', en: 'Reports' },
  transfer: { bn: 'ট্রান্সফার', en: 'Transfer' },
  dealer: { bn: 'ডিলার', en: 'Dealer' },
  market: { bn: 'মার্কেট', en: 'Market' },
  officer: { bn: 'অফিসার', en: 'Officer' },
  sr: { bn: 'এসআর', en: 'SR' },
  company: { bn: 'কোম্পানি', en: 'Company' },
  cashbox: { bn: 'ক্যাশবক্স', en: 'Cashbox' },
  partners: { bn: 'পার্টনার', en: 'Partners' },
  marketing: { bn: 'মার্কেটিং', en: 'Marketing' },
  app_access: { bn: 'অ্যাপ অ্যাক্সেস', en: 'App Access' },
  expired: { bn: 'মেয়াদোত্তীর্ণ', en: 'Expired' },
  warranty: { bn: 'ওয়ারেন্টি', en: 'Warranty' },
  printer: { bn: 'প্রিন্টার', en: 'Printer' },
  recycle_bin: { bn: 'রিসাইকেল বিন', en: 'Recycle Bin' },
  calculator: { bn: 'ক্যালকুলেটর', en: 'Calculator' },
  bonus: { bn: 'বোনাস', en: 'Bonus' },
  help: { bn: 'সাহায্য', en: 'Help' },
  inbox: { bn: 'ইনবক্স', en: 'Inbox' },
  language: { bn: 'ভাষা (Language)', en: 'Language (ভাষা)' },
  share_app: { bn: 'এই অ্যাপটি শেয়ার করুন', en: 'Share this app' },
  rate_app: { bn: 'এই অ্যাপ রেট করুন', en: 'Rate this app' },
  help_support: { bn: 'সাহায্য ও সাপোর্ট', en: 'Help & Support' },
  mode_control: { bn: 'মোড নিয়ন্ত্রণ', en: 'Mode Control' },
  settings: { bn: 'সেটিংস', en: 'Settings' },
};

interface AppContextType {
  isDemoMode: boolean;
  // ডেমো store-এর version — ডেমোতে কিছু লিখলেই বাড়ে; পেজগুলো effect
  // dependency-তে রাখলে ক্যাশবক্স/ড্যাশবোর্ড/রিপোর্ট সঙ্গে সঙ্গে বদলায়।
  demoVersion: number;
  toggleDemoMode: () => void;
  language: AppLanguage;
  setLanguage: (lang: AppLanguage) => void;
  t: (key: string) => string;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

export function AppProvider({ children }: { children: ReactNode }) {
  // ধাপ ১ (M-1): ডেমো মোড ডিফল্ট বন্ধ — শুধু আগে স্পষ্টভাবে চালু করা থাকলেই চালু।
  const [isDemoMode, setIsDemoMode] = useState<boolean>(() => {
    const saved = localStorage.getItem('isDemoMode');
    return saved === 'true';
  });
  const demoVersion = useDemoStoreVersion();
  const [language, setLanguageState] = useState<AppLanguage>(() =>
    localStorage.getItem('appLanguage') === 'en' ? 'en' : 'bn'
  );

  useEffect(() => {
    localStorage.setItem('isDemoMode', JSON.stringify(isDemoMode));
  }, [isDemoMode]);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  const setLanguage = useCallback((lang: AppLanguage) => {
    setLanguageState(lang);
    localStorage.setItem('appLanguage', lang);
  }, []);

  const t = useCallback(
    (key: string) => LABELS[key]?.[language] || LABELS[key]?.bn || key,
    [language]
  );

  // লগআউটে ডেমো মোড রিসেট (AuthContext 'hisabpati:logout' ইভেন্ট পাঠায়)।
  useEffect(() => {
    const onLogout = () => setIsDemoMode(false);
    window.addEventListener('hisabpati:logout', onLogout);
    return () => window.removeEventListener('hisabpati:logout', onLogout);
  }, []);

  const toggleDemoMode = () => {
    setIsDemoMode((prev) => !prev);
  };

  return (
    <AppContext.Provider value={{ isDemoMode, demoVersion, toggleDemoMode, language, setLanguage, t }}>
      {children}
    </AppContext.Provider>
  );
}

export function useAppContext() {
  const context = useContext(AppContext);
  if (context === undefined) {
    throw new Error('useAppContext must be used within an AppProvider');
  }
  return context;
}
