// src/lib/demoData.ts
import { useSyncExternalStore } from 'react';
import { salesMarginOf, dealerLedgerMarginOf, dealerDispatchValueOf, profitOf } from './utils';
import { PERMISSION_DEFS } from './access';

// fix16: ডেমো মোডের বর্তমান পাশ (দোকান/ডিপো) — App.tsx localStorage
// 'appMode'-এ রাখে; 'general'/অজানা মান দোকান ধরা হয়।
export function demoIsDepotMode(): boolean {
  try { return localStorage.getItem('appMode') === 'depot'; } catch { return false; }
}
/** শুধু নির্দিষ্ট মোডের ডেমো রেকর্ড (is_depot মিলিয়ে)। */
export function demoForMode<T extends { is_depot?: boolean | null }>(rows: T[], isDepot: boolean = demoIsDepotMode()): T[] {
  return (rows || []).filter((r) => Boolean(r.is_depot) === isDepot);
}

// fix16: ডেমোতেও দোকান ও ডিপো সম্পূর্ণ আলাদা — প্রতিটি রেকর্ডে
// is_depot আছে; দোকানের পণ্য/কোম্পানি/ক্যাটাগরি ডিপোতে দেখা যায় না,
// ডিপোরটা দোকানে নয়। একই নামের পণ্য দুই মোডে আলাদা রেকর্ড ও স্টক।
export const demoProducts = [
  { id: 1, is_depot: false, name: 'গ্রোয়ার ফিড', category: 'মাছের খাদ্য', company: 'নিউজা', stock: 50, purchasePrice: 1900, salePrice: 2050, image_url: '' },
  { id: 2, is_depot: false, name: 'ক্যালসিয়াম পাউডার', category: 'ঔষধ ও ভিটামিন', company: 'স্কয়ার', stock: 100, purchasePrice: 280, salePrice: 350, image_url: '' },
  { id: 3, is_depot: false, name: 'অক্সিজেন পাম্প', category: 'যন্ত্রপাতি', company: 'নিপ্রো', stock: 5, purchasePrice: 4000, salePrice: 4500, image_url: '' },
  { id: 4, is_depot: false, name: 'রুই পোনা খাদ্য', category: 'মাছের খাদ্য', company: 'প্যারাগন', stock: 30, purchasePrice: 800, salePrice: 950, image_url: '' },
  { id: 5, is_depot: false, name: 'প্লাস্টিকের ড্রাম', category: 'প্যাকেজিং', company: 'নিউজা', stock: 20, purchasePrice: 500, salePrice: 650, image_url: '' },
  { id: 101, is_depot: true, name: 'গ্রোয়ার ফিড', category: 'মাছের খাদ্য', company: 'নিউজা', stock: 400, purchasePrice: 1850, salePrice: 2000, image_url: '' },
  { id: 102, is_depot: true, name: 'ক্যালসিয়াম পাউডার', category: 'ঔষধ ও ভিটামিন', company: 'স্কয়ার', stock: 600, purchasePrice: 270, salePrice: 330, image_url: '' },
  { id: 103, is_depot: true, name: 'লেয়ার ফিড', category: 'মুরগির খাদ্য', company: 'প্যারাগন', stock: 250, purchasePrice: 2100, salePrice: 2250, image_url: '' },
];

export const demoCategories = [
  { id: 1, is_depot: false, name: 'মাছের খাদ্য' },
  { id: 2, is_depot: false, name: 'ঔষধ ও ভিটামিন' },
  { id: 3, is_depot: false, name: 'যন্ত্রপাতি' },
  { id: 4, is_depot: false, name: 'প্যাকেজিং' },
  { id: 101, is_depot: true, name: 'মাছের খাদ্য' },
  { id: 102, is_depot: true, name: 'ঔষধ ও ভিটামিন' },
  { id: 103, is_depot: true, name: 'মুরগির খাদ্য' },
];

export const demoCompanies = [
  { id: 1, is_depot: false, name: 'নিউজা' },
  { id: 2, is_depot: false, name: 'প্যারাগন' },
  { id: 3, is_depot: false, name: 'স্কয়ার' },
  { id: 4, is_depot: false, name: 'নিপ্রো' },
  { id: 101, is_depot: true, name: 'নিউজা' },
  { id: 102, is_depot: true, name: 'প্যারাগন' },
  { id: 103, is_depot: true, name: 'স্কয়ার' },
];

// ডিলার শুধু ডিপোর — দোকানে ডিলার তালিকা/বাকি নেই (fix16)।
export const demoDealers = [
  { id: 1, is_depot: true, name: "ভাই ভাই এগ্রো", phone: "01711000001", area: "গাজীপুর", due_balance: 15000, total_paid: 50000 },
  { id: 2, is_depot: true, name: "মোল্লা পোল্ট্রি", phone: "01711000002", area: "সাভার", due_balance: 8000, total_paid: 120000 },
];

export const demoCustomers = [
  { id: 'c1', is_depot: false, name: 'করিম মিয়া', phone: '01711223344', due_balance: 0 },
  { id: 'c2', is_depot: false, name: 'রহিম উদ্দিন', phone: '01811223344', due_balance: 1500 },
];

export const demoReportData = {
  cashBalance: 180000,
  totalInvestment: 500000,
  totalPurchase: 320000,
  totalSales: 245000,
  totalExpense: 34500,
  totalProfit: 210500,
  stockValue: 155000,
  customerDue: 15000,
  supplierDue: 8000
};

export const demoDashboardStats = {
  TODAY: { 
    sales: 8500, 
    expense: 1200, 
    due_received: 500, 
    due_given: 200,
    unread_inbox: 2 
  },
  WEEK: { 
    sales: 45000, 
    expense: 6500, 
    due_received: 3000, 
    due_given: 1500,
    unread_inbox: 5
  },
  MONTH: { 
    sales: 245000, 
    expense: 34500, 
    due_received: 15000, 
    due_given: 8000,
    unread_inbox: 12
  },
};

export const demoExpenses = [
  { id: '1', reason: 'গোডাউন ভাড়া', expense_type: 'গোডাউন ভাড়া', for_whom: 'ম্যানেজার', employee_name: 'রফিক', amount: 15000, date: '10 Nov 2026', rawDate: new Date('2026-11-10').getTime(), note: 'নভেম্বর মাসের ভাড়া' },
  { id: '2', reason: 'বিদ্যুৎ বিল', expense_type: 'বিদ্যুৎ বিল', for_whom: 'দোকান', employee_name: 'সজীব', amount: 1200, date: '09 Nov 2026', rawDate: new Date('2026-11-09').getTime(), note: 'অক্টোবর মাসের বিল' },
  { id: '3', reason: 'লোডিং খরচ', expense_type: 'পরিবহন', for_whom: 'ড্রাইভার', employee_name: '', amount: 5000, date: '05 Nov 2026', rawDate: new Date('2026-11-05').getTime(), note: '' }
];

export const demoEmployeesList = [
  { id: 'de1', is_depot: true, name: 'রফিকুল ইসলাম' },
  { id: 'de2', is_depot: true, name: 'সজীব আহমেদ' }
];

export const demoDepotStats = {
  stockValue: 155000,
  marketDue: 45000,
  companyPayable: 35000,
  todaySale: 12500,
  todayExpense: 2500,
};

export const demoSuppliers = [
  { id: 's1', is_depot: false, name: 'মোল্লা পোল্ট্রি', phone: '01811223344', address: 'সাভার', due_balance: 2000 },
  { id: 's2', is_depot: false, name: 'ভাই ভাই এগ্রো', phone: '01711223344', address: 'গাজীপুর', due_balance: 5000 },
  { id: 'ds1', is_depot: true, name: 'আল-আমিন ট্রেডার্স', phone: '01911223344', address: 'টঙ্গী', due_balance: 12000 },
  { id: 'ds2', is_depot: true, name: 'জনতা এগ্রো সাপ্লাই', phone: '01611223344', address: 'নারায়ণগঞ্জ', due_balance: 0 }
];

export const demoEmployees = [
  { id: 'e1', is_depot: false, name: 'রফিকুল ইসলাম', phone: '01911223344' },
  { id: 'de1', is_depot: true, name: 'সজীব আহমেদ', phone: '01811223355' }
];

export const demoReportRawData = {
  sales: [
    { id: '1', total_amount: 50000, due_amount: 5000, sale_date: new Date().toISOString(), customer_id: 'c1', customers: { name: 'রহিম স্টোর' } },
    { id: '2', total_amount: 30000, due_amount: 0, sale_date: new Date().toISOString(), customer_id: 'c2', customers: { name: 'করিম এন্টারপ্রাইজ' } }
  ],
  purchases: [
    { id: '1', total_amount: 40000, due_amount: 2000, purchase_date: new Date().toISOString(), challan_no: 'CH-001' }
  ],
  expenses: [
    { id: '1', amount: 1200, reason: 'দোকান ভাড়া', date: new Date().toISOString(), note: 'নভেম্বর মাস' },
    { id: '2', amount: 800, reason: 'বিদ্যুৎ বিল', date: new Date().toISOString(), note: '' }
  ],
  products: [
    { id: 'p1', name: 'গ্রোয়ার ফিড', stock_quantity: 50, purchase_price: 1900, sale_price: 2050, categories: { name: 'মাছের খাদ্য' }, companies: { name: 'নিউজা' } },
    { id: 'p2', name: 'ক্যালসিয়াম', stock_quantity: 100, purchase_price: 280, sale_price: 350, categories: { name: 'ঔষধ' }, companies: { name: 'স্কয়ার' } }
  ],
  customers: [
    { id: 'c1', name: 'রহিম স্টোর', due_balance: 15000, phone: '01711000001' }
  ],
  suppliers: [
    { id: 's1', name: 'ভাই ভাই এগ্রো', due_balance: 5000, phone: '01811000001' }
  ]
};

export const demoDepotDealers = [
  { id: 'd1', is_depot: true, dealer_code: 'DLR-001', name: "ভাই ভাই এগ্রো", phone: "01711000001", area: "গাজীপুর", due_balance: 15000, previous_due: 20000, image_url: '', documents: [] },
  { id: 'd2', is_depot: true, dealer_code: 'DLR-002', name: "মোল্লা পোল্ট্রি", phone: "01711000002", area: "সাভার", due_balance: 8000, previous_due: 8000, image_url: '', documents: [] },
];

export const demoOfficers = [
  { 
    id: 'o1', is_depot: true, name: "রফিকুল ইসলাম", phone: "01911000001", area: "উত্তর বাজার", 
    target_amount: 100000, commission_rate: 5, commission_type: 'Officer Commission',
    status: 'Active', role: 'Default Officer', van_stock_value: 45000, cash_in_hand: 12000, 
    image_url: '', documents: [] 
  },
  { 
    id: 'o2', is_depot: true, name: "সজীব আহমেদ", phone: "01911000002", area: "দক্ষিণ বাজার", 
    target_amount: 80000, commission_rate: 4, commission_type: 'Fixed',
    status: 'Active', role: 'Default Officer', van_stock_value: 38000, cash_in_hand: 8500, 
    image_url: '', documents: [] 
  },
];

export const demoInternalTransfers = [
  {
    id: 'TR-1001',
    source_depot: "কেন্দ্রীয় গুদাম",
    destination_depot: "গাজীপুর ডিপো",
    vehicle_no: "ঢাকা-ট ১১-১২৩৪",
    date: "০৭ নভেম্বর, ২০২৬",
    status: 'In-Transit',
    items: [
      { id: 'p1', name: "গ্রোয়ার ফিড (২৫ কেজি)", quantity: 50, unit: "বস্তা" },
      { id: 'p2', name: "রুই পোনা খাদ্য (১০ কেজি)", quantity: 20, unit: "ব্যাগ" }
    ]
  }
];

export const demoCompanyStats = {
  currentStockValue: 150000,
  companyPayable: 35000,
};

export const demoCompanyActivities = [
  { id: 'a1', type: 'মাল গ্রহণ', date: '10 Nov 2026', amount: 50000, details: 'চালান #CH-102, ৫০ বস্তা গ্রোয়ার ফিড' },
  { id: 'a2', type: 'মাল ট্রান্সফার', date: '09 Nov 2026', amount: 20000, details: 'গাজীপুর ডিপোতে ২০ বস্তা পাঠানো হয়েছে' },
  { id: 'a3', type: 'লেনদেন', date: '08 Nov 2026', amount: 30000, details: 'ব্যাংক ট্রান্সফার এর মাধ্যমে পেমেন্ট' },
];

export const demoSupplierStats = {
  totalDue: 15000,
  totalPurchased: 250000,
};

export const demoSupplierActivities = [
  { id: 'sa1', type: 'মাল গ্রহণ', date: '11 Nov 2026', amount: 40000, details: 'চালান #CH-105, ৩০ বস্তা মাছের খাদ্য' },
  { id: 'sa2', type: 'পেমেন্ট', date: '10 Nov 2026', amount: 25000, details: 'বিকাশের মাধ্যমে পেমেন্ট' },
  { id: 'sa3', type: 'মাল গ্রহণ', date: '08 Nov 2026', amount: 60000, details: 'চালান #CH-098, ৫০ বস্তা গ্রোয়ার ফিড' },
];

export const demoCompaniesList = [
  { id: 'sc1', is_depot: false, name: 'নিউজা', due_balance: 8000, commission: 3, max_discount: 1, contact_person: 'করিম', phone: '01711223344', address: 'ঢাকা', notes: '', commission_rate_upto_100: 0, commission_rate_above_100: 0, loading_unloading_rate_per_ton: 0, delivery_rent_per_ton: 0, transport_allowance_per_ton: 0, default_warehouse_rent: 0, default_manager_salary: 0, image_url: '', documents: [] },
  { id: 'sc2', is_depot: false, name: 'স্কয়ার', due_balance: 0, commission: 2, max_discount: 1, contact_person: 'রহিম', phone: '01811223344', address: 'সাভার', notes: '', commission_rate_upto_100: 0, commission_rate_above_100: 0, loading_unloading_rate_per_ton: 0, delivery_rent_per_ton: 0, transport_allowance_per_ton: 0, default_warehouse_rent: 0, default_manager_salary: 0, image_url: '', documents: [] },
  { id: 'c1', is_depot: true, name: 'নিউজা', due_balance: 35000, commission: 5, max_discount: 2, contact_person: 'রফিক', phone: '01711223344', address: 'ঢাকা', notes: '', commission_rate_upto_100: 1000, commission_rate_above_100: 1300, loading_unloading_rate_per_ton: 500, delivery_rent_per_ton: 1000, transport_allowance_per_ton: 0, default_warehouse_rent: 15000, default_manager_salary: 10000, image_url: '', documents: ['trade_license.pdf'] },
  { id: 'c2', is_depot: true, name: 'প্যারাগন', due_balance: 20000, commission: 4, max_discount: 1, contact_person: 'সজীব', phone: '01811223344', address: 'গাজীপুর', notes: '', commission_rate_upto_100: 800, commission_rate_above_100: 1000, loading_unloading_rate_per_ton: 400, delivery_rent_per_ton: 800, transport_allowance_per_ton: 0, default_warehouse_rent: 15000, default_manager_salary: 10000, image_url: '', documents: [] }
];

export const demoPartners = [
  { id: 'p1', is_depot: true, name: 'আব্দুর রহিম', phone: '01711223344', phone_2: '01811223344', address: 'ঢাকা', share_percentage: 60, initial_capital: 500000, image_url: '', document_url: '', father_name: 'মোঃ করিম উদ্দিন', date_of_birth: '1990-01-15', card_expiry: '2028-12-31', card_terms: '', director_signature_url: '' },
  { id: 'p2', is_depot: false, name: 'করিম মিয়া', phone: '01811223344', address: 'গাজীপুর', share_percentage: 40, initial_capital: 300000, image_url: '', document_url: '' }
];

export const demoPartnerTransactions = [
  { id: 't1', partner_id: 'p1', amount: 50000, transaction_date: '2026-11-10', note: 'অতিরিক্ত বিনিয়োগ' },
  { id: 't2', partner_id: 'p1', amount: -20000, transaction_date: '2026-11-12', note: 'ব্যক্তিগত উত্তোলন' },
  { id: 't3', partner_id: 'p2', amount: 30000, transaction_date: '2026-11-11', note: 'অতিরিক্ত বিনিয়োগ' }
];

export let demoBusinessProfit = 250000; // store sync-এ হালনাগাদ হয় (নিচে দেখুন)

export const demoDepotExpenses = [
  { id: '1', reason: 'গোডাউন ভাড়া', expense_type: 'গোডাউন ভাড়া', for_whom: 'ম্যানেজার', employee_name: 'রফিকুল ইসলাম', amount: 15000, date: '10 Nov 2026', rawDate: new Date('2026-11-10').getTime(), note: 'নভেম্বর মাসের ভাড়া' },
  { id: '2', reason: 'বিদ্যুৎ বিল', expense_type: 'বিদ্যুৎ বিল', for_whom: 'দোকান', employee_name: 'সজীব আহমেদ', amount: 1200, date: '09 Nov 2026', rawDate: new Date('2026-11-09').getTime(), note: 'অক্টোবর মাসের বিল' },
  { id: '3', reason: 'লোডিং খরচ', expense_type: 'পরিবহন', for_whom: 'ড্রাইভার', employee_name: '', amount: 5000, date: '05 Nov 2026', rawDate: new Date('2026-11-05').getTime(), note: '' }
];

export const demoDepotReportData = {
  totalSales: 125000,
  totalPurchases: 85000,
  totalExpenses: 15000,
  transportSurplus: 5000, // (-) হলে ঘাটতি, (+) হলে উদ্বৃত্ত
  totalProfit: 30000,
  partnerProfit: 30000, // পার্টনারদের মোট শেয়ার (৬০%+৪০%=১০০%) অনুযায়ী — sync-এ হিসাব হয়
};

export const demoDepotReportDetails = {
  sales: [
    { id: 's1', receipt_no: 'INV-1001', date: '12 Nov 2026', amount: 12500, party: 'ভাই ভাই এগ্রো' },
    { id: 's2', receipt_no: 'INV-1002', date: '11 Nov 2026', amount: 8000, party: 'সাধারণ কাস্টমার' },
  ],
  purchases: [
    { id: 'p1', challan_no: 'CH-501', date: '10 Nov 2026', amount: 45000, party: 'নিউজা' },
    { id: 'p2', challan_no: 'CH-502', date: '09 Nov 2026', amount: 20000, party: 'স্কয়ার' },
  ],
  expenses: [
    { id: 'e1', type: 'গোডাউন ভাড়া', date: '05 Nov 2026', amount: 15000, note: 'নভেম্বর মাসের ভাড়া' },
    { id: 'e2', type: 'বিদ্যুৎ বিল', date: '04 Nov 2026', amount: 2000, note: 'অক্টোবর মাসের বিল' },
  ],
  transport: [
    { id: 't1', challan_no: 'CH-501', date: '10 Nov 2026', amount: 5000, party: 'নিউজা (উদ্বৃত্ত)' },
  ],
  profit: [
    { id: 'pr1', month: 'নভেম্বর ২০২৬', date: '30 Nov 2026', amount: 30000, note: 'মোট লাভ' },
  ],
  partner_profit: [
    { id: 'pp1', name: 'আব্দুর রহিম', date: '30 Nov 2026', amount: 18000, note: '৬০% শেয়ার' },
    { id: 'pp2', name: 'করিম মিয়া', date: '30 Nov 2026', amount: 12000, note: '৪০% শেয়ার' },
  ]
};

export const demoBonusEntries = [
  {
    id: 'b1',
    company_name: 'নিউজা',
    date: '12 Nov 2026',
    note: 'গাড়িপ্রতি ১০ বস্তা ফ্রি',
    items: [
      { product_name: 'গ্রোয়ার ফিড', quantity: 10 }
    ]
  },
  {
    id: 'b2',
    company_name: 'স্কয়ার',
    date: '10 Nov 2026',
    note: 'ঔষধ কোম্পানির বোনাস',
    items: [
      { product_name: 'ক্যালসিয়াম পাউডার', quantity: 20 }
    ]
  }
];

// 🚀 রিসিপ্টের জন্য সম্পূর্ণ ডেমু ডেটা
export const demoReceiptDefaults = {
  shopDescription: 'প্রোপ্রাইটর্রি ও পরিবেশক: উন্নতমানের পোল্ট্রি, ফিশ ফিড ও এগ্রো সলিউশনস',
  tableNote: '* ডেলিভারির সময় পণ্যের বস্তা ও ওজন সঠিকভাবে বুঝে নেওয়া হলো।',
  footerText1: 'আমাদের সাথে ব্যবসা পরিচালনার জন্য ধন্যবাদ!',
  footerText2: 'সফটওয়্যার তৈরিতে Akand Smart Solutions',
  defaultNote: 'AGM Mob No: 01774401252 বিল পরিশোধ কোম্পানির কাছে।',
  
  // অফিসার তথ্য
  srName: 'মো: রহমতুল্লাহ আকন্দ',
  srPhone: '০১৭১১২২৩৩৪৪',
  
  // গাড়ি ও ড্রাইভার তথ্য
  vehicleNo: 'ঢাকা মেট্রো-ট ১১-৮৬২৩',
  driverName: 'মো: মিজানুর ইসলাম',
  driverPhone: '০১৭৫৫-৮০৬৯২০',
  transportRent: 500,

  // কথায় টাকা (ইন-ওয়ার্ডস)
  inWords: 'দুই হাজার সাতশত নব্বই টাকা মাত্র',
};

// কাস্টমার ডেমু ডেটা (যদি আগের ফাইলে না থাকে তবে এগুলো ব্যবহার হবে)
export const demoCustomersDetailed = [
  { 
    id: 'c1', 
    name: 'AlHira poultry and fish feed', 
    proprietor: 'Md. Amran Hossain', 
    phone: '০১৭৩৩৩৮৮৮০৫', 
    address: 'খানপাড়া, শ্রী মতি বাজার, হাজীপুর', 
    market_name: 'বাজার: খানপাড়া, শ্রী মতি বাজার, হাজীপুর', 
    due_balance: 15000 
  },
  { 
    id: 'c2', 
    name: 'মেসার্স ভাই ভাই এগ্রো', 
    proprietor: 'আব্দুর রহিম', 
    phone: '০১৮২২৩৩৪৪৫৫', 
    address: 'নতুন বাজার, মিরপুর', 
    market_name: 'বাজার: মিরপুর ১১', 
    due_balance: 0 
  }
];

// ডিপো ট্রান্সফারের জন্য ডেমু ডাটা
export const demoDepots = [
  { id: 'dep1', name: 'সেন্ট্রাল ডিপো', depot_code: 'DP-001', owner_name: 'আব্দুর রহিম', owner_phone: '01711111111', owner_phone_2: '01811111111', phone: '01711111111', address: 'ঢাকা', image_url: '', documents: [] as string[] },
  { id: 'dep2', name: 'গাজীপুর ডিপো', depot_code: 'DP-002', owner_name: 'করিম মিয়া', owner_phone: '01822222222', owner_phone_2: '', phone: '01822222222', address: 'গাজীপুর', image_url: '', documents: [] as string[] }
];

export const demoDepotStockHistory = [
  {
    id: 'h1',
    type: 'stock_in',
    date: '14 Nov 2026, 10:30 AM',
    reference_no: 'PUR-10023',
    party_name: 'ACI Limited',
    amount: 25000,
    items: [
      { name: 'গ্রোয়ার ফিড', qty: 10, unit: 'বস্তা' },
      { name: 'ক্যালসিয়াম পাউডার', qty: 5, unit: 'পিস' }
    ]
  },
  {
    id: 'h2',
    type: 'sale',
    date: '13 Nov 2026, 04:15 PM',
    reference_no: 'INV-8821',
    party_name: 'মোল্লা পোল্ট্রি',
    amount: 8500,
    items: [
      { name: 'গ্রোয়ার ফিড', qty: 4, unit: 'বস্তা' }
    ]
  },
  {
    id: 'h3',
    type: 'transfer',
    date: '12 Nov 2026, 11:00 AM',
    reference_no: 'TRN-5521',
    party_name: 'গাজীপুর ডিপো',
    amount: 15000,
    items: [
      { name: 'রুই পোনা খাদ্য', qty: 15, unit: 'ব্যাগ' }
    ]
  },
  {
    id: 'h4',
    type: 'stock_in',
    date: '10 Nov 2026, 09:00 AM',
    reference_no: 'PUR-10022',
    party_name: 'স্কয়ার ফিড',
    amount: 40000,
    items: [
      { name: 'লেয়ার ফিড', qty: 20, unit: 'বস্তা' }
    ]
  }
];

// ইউজার ও রোল ম্যানেজমেন্টের ডেমু ডাটা
export const demoUsers = [
  { id: 'u1', name: 'মিওয়ান', role: 'OWNER', phone: '01752005057', status: 'Active', address: 'ঢাকা', email: 'owner@example.com', joinDate: '2026-01-01' },
  { id: 'u2', name: 'রফিকুল ইসলাম', role: 'MANAGER', phone: '01911000001', status: 'Active', address: 'গাজীপুর', email: 'rafiq@example.com', joinDate: '2026-05-15' },
];

export const demoRoles = [
  { 
    id: 'r1', is_depot: false,
    name: 'OWNER', 
    permissions: { 'সাধারণ': true, 'কেনা': true, 'বিক্রি করুন': true, 'কেনার খাতা': true, 'বিক্রির খাতা': true, 'বাকি': true, 'খরচ': true, 'যোগাযোগ': true, 'প্রোডাক্ট লিস্ট': true, 'স্টকের হিসাব': true, 'মার্কেটিং': true, 'রিপোর্ট': true, 'ক্যাশবক্স': true, 'পার্টনার': true, 'রিসাইকেল বিন': true, 'প্রিন্টার': true, 'অ্যাপ অ্যাক্সেস': true },
    settings: { 'Shop Reset': true, 'রিসাইকেল বিন': true, 'শপ এডিট': true, 'বিকাশ/নগদ কিউ আর': true }
  },
  { 
    id: 'r2', is_depot: false,
    name: 'MANAGER', 
    permissions: { 'সাধারণ': true, 'কেনা': true, 'বিক্রি করুন': true, 'কেনার খাতা': true, 'বিক্রির খাতা': true, 'বাকি': true, 'খরচ': true, 'যোগাযোগ': true, 'প্রোডাক্ট লিস্ট': true, 'স্টকের হিসাব': true, 'মার্কেটিং': false, 'রিপোর্ট': true, 'ক্যাশবক্স': true, 'পার্টনার': false, 'রিসাইকেল বিন': true, 'প্রিন্টার': true, 'অ্যাপ অ্যাক্সেস': false },
    settings: { 'Shop Reset': false, 'রিসাইকেল বিন': true, 'শপ এডিট': false, 'বিকাশ/নগদ কিউ আর': true }
  },
  {
    id: 'r3', is_depot: true,
    name: 'OWNER',
    permissions: { 'সাধারণ': true, 'কেনা': true, 'বিক্রি করুন': true, 'কেনার খাতা': true, 'বিক্রির খাতা': true, 'বাকি': true, 'খরচ': true, 'যোগাযোগ': true, 'প্রোডাক্ট লিস্ট': true, 'স্টকের হিসাব': true, 'মার্কেটিং': true, 'রিপোর্ট': true, 'ক্যাশবক্স': true, 'পার্টনার': true, 'রিসাইকেল বিন': true, 'প্রিন্টার': true, 'অ্যাপ অ্যাক্সেস': true },
    settings: { 'Shop Reset': true, 'রিসাইকেল বিন': true, 'শপ এডিট': true, 'বিকাশ/নগদ কিউ আর': true }
  },
  {
    id: 'r4', is_depot: true,
    name: 'MANAGER',
    permissions: { 'সাধারণ': true, 'কেনা': true, 'বিক্রি করুন': true, 'কেনার খাতা': true, 'বিক্রির খাতা': true, 'বাকি': true, 'খরচ': true, 'যোগাযোগ': true, 'প্রোডাক্ট লিস্ট': true, 'স্টকের হিসাব': true, 'মার্কেটিং': false, 'রিপোর্ট': true, 'ক্যাশবক্স': true, 'পার্টনার': false, 'রিসাইকেল বিন': true, 'প্রিন্টার': true, 'অ্যাপ অ্যাক্সেস': false },
    settings: { 'Shop Reset': false, 'রিসাইকেল বিন': true, 'শপ এডিট': false, 'বিকাশ/নগদ কিউ আর': true }
  }
];

export const demoStaffMembers = [
  { id: 's1', is_depot: false, name: 'মিওয়ান', role: 'OWNER', phone: '01752005057', email: 'owner@demo.com', status: 'Active', join_date: '2026-01-01', business_id: 'demo-shop' },
  { id: 's2', is_depot: false, name: 'রফিকুল ইসলাম', role: 'MANAGER', phone: '01911000001', email: 'rafiq@demo.com', status: 'Active', join_date: '2026-05-15', business_id: 'demo-shop' },
  { id: 's3', is_depot: true, name: 'মিওয়ান', role: 'OWNER', phone: '01752005057', email: 'owner@demo.com', status: 'Active', join_date: '2026-01-01', business_id: 'demo-depot' },
  { id: 's4', is_depot: true, name: 'সজীব আহমেদ', role: 'MANAGER', phone: '01811223355', email: 'sajib@demo.com', status: 'Active', join_date: '2026-05-15', business_id: 'demo-depot' },
];

export const demoDeletedItems = [
  { id: 'del-sale-1',  is_depot: false, type: 'Sale',     name: 'রিসিপ্ট # GVMTQX7S4WGR89W', amount: 100,  deletedAt: '2026-11-07T10:30:00' },
  { id: 'del-pur-1',   is_depot: true, type: 'Purchase', name: 'রিসিপ্ট # JTMPBC953J7J20P', amount: 280,  deletedAt: '2026-11-06T16:15:00' },
  { id: 'del-prod-1',  is_depot: false, type: 'Product',  name: 'টেস্ট প্রোডাক্ট',           amount: 0,    deletedAt: '2026-11-05T11:20:00' },
  { id: 'del-cust-1',  is_depot: false, type: 'Customer', name: 'রহিম এন্টারপ্রাইজ',         amount: 0,    deletedAt: '2026-11-04T09:45:00' },
  { id: 'del-sup-1',   is_depot: true, type: 'Supplier', name: 'মোল্লা পোল্ট্রি',           amount: 0,    deletedAt: '2026-11-03T14:10:00' },
  { id: 'del-exp-1',   is_depot: true, type: 'Expense',  name: 'গোডাউন ভাড়া',              amount: 5000, deletedAt: '2026-11-02T10:00:00' },
  { id: 'del-trn-1',   is_depot: true, type: 'Transfer', name: 'ট্রান্সফার # TR-2026-011',  amount: 0,    deletedAt: '2026-11-01T13:00:00' },
];

export const demoShopCashbox = [
  { id: 'sc1', source: 'sale', type: 'নগদ বিক্রি', title: 'বিক্রি #INV-1001 (করিম)', amount: 4500, isIncome: true, rawDate: Date.now() - 3600000, date: 'আজ | ১১:৩০ AM', note: 'দোকান নগদ বিক্রি' },
  { id: 'sc2', source: 'purchase', type: 'নগদ ক্রয়', title: 'ক্রয় #PUR-201 (ভাই ভাই এগ্রো)', amount: 2200, isIncome: false, rawDate: Date.now() - 7200000, date: 'আজ | ১০:১৫ AM', note: 'দোকান নগদ ক্রয়' },
  { id: 'sc3', source: 'expense', type: 'খরচ', title: 'বিদ্যুৎ বিল', amount: 650, isIncome: false, rawDate: Date.now() - 86400000, date: 'গতকাল', note: 'দোকান খরচ' },
];

export const demoDepotCashbox = [
  { id: 'dc1', source: 'manual', type: 'কোম্পানি গাড়ি ভাড়া', title: 'কোম্পানি থেকে প্রাপ্ত গাড়ি ভাড়া', amount: 2500, isIncome: true, rawDate: Date.now() - 3600000, date: 'আজ | ১২:০০ PM', note: 'নিউজা মাল পৌঁছানো বাবদ' },
  { id: 'dc2', source: 'sale', type: 'নগদ বিক্রি', title: 'ডিপো বিক্রি #DA-2026-0001', amount: 35000, isIncome: true, rawDate: Date.now() - 7200000, date: 'আজ | ১০:৩০ AM', note: 'ডিলার নগদ জমা' },
  { id: 'dc3', source: 'expense', type: 'পরিবহন খরচ', title: 'গাড়ি ভাড়া (ড্রাইভার সোহেল)', amount: 1200, isIncome: false, rawDate: Date.now() - 10800000, date: 'আজ | ০৯:১৫ AM', note: 'ডিলার ডেলিভারি ভাড়া' },
  { id: 'dc4', source: 'purchase', type: 'নগদ ক্রয়', title: 'ডিপো স্টক-ইন পেমেন্ট', amount: 18000, isIncome: false, rawDate: Date.now() - 86400000, date: 'গতকাল', note: 'নগদ পরিশোধ' },
];
// ধাপ ১ — ভুয়া পেজগুলোর ডেমো ডাটা (শুধু ডেমো মোডে; রিয়েলে আসল টেবিল)।
export const demoExpiredItems = [
  { id: 'de1', is_depot: false, product_id: null, product_name: 'ক্যালসিয়াম পাউডার', batch_no: 'B-1023', quantity: 5, expiry_date: '2026-10-15', status: 'pending', stock_column: 'stock_quantity' },
  { id: 'de2', is_depot: false, product_id: null, product_name: 'ফিশ ফিড (২৫ কেজি)', batch_no: 'FF-809', quantity: 12, expiry_date: '2026-09-01', status: 'pending', stock_column: 'stock_quantity' },
  { id: 'de3', is_depot: false, product_id: null, product_name: 'ভিটামিন সিরাপ', batch_no: 'V-44', quantity: 24, expiry_date: '2026-11-20', status: 'pending', stock_column: 'stock_quantity' },
  { id: 'de4', is_depot: true, product_id: null, product_name: 'গ্রোয়ার ফিড', batch_no: 'GF-77', quantity: 15, expiry_date: '2026-10-01', status: 'pending', stock_column: 'depot_stock_quantity' },
  { id: 'de5', is_depot: true, product_id: null, product_name: 'লেয়ার ফিড', batch_no: 'LF-31', quantity: 8, expiry_date: '2026-11-05', status: 'pending', stock_column: 'depot_stock_quantity' },
];
export const demoWarrantyRecords = [
  { id: 'dw1', is_depot: false, product_name: 'গ্রোয়ার ফিড মেশিন (মোটর)', customer_name: 'রহিম মিয়া', phone: '01711000001', purchase_date: '2026-01-10', expiry_date: '2027-01-10', notes: '' },
  { id: 'dw2', is_depot: false, product_name: 'সাবমার্সিবল পাম্প', customer_name: 'করিম উদ্দিন', phone: '01811000002', purchase_date: '2025-05-15', expiry_date: '2026-05-15', notes: '' },
  { id: 'dw3', is_depot: true, product_name: 'অক্সিজেন সিলিন্ডার', customer_name: 'সজীব আহমেদ', phone: '01911000003', purchase_date: '2026-06-01', expiry_date: '2027-06-01', notes: '' },
];
export const demoMarkets = [
  { id: 'dm1', is_depot: false, name: 'মধ্য বাড্ডা বাজার', address: 'মধ্য বাড্ডা, ঢাকা' },
  { id: 'dm2', is_depot: false, name: 'উত্তর বাড্ডা রোড', address: 'উত্তর বাড্ডা, ঢাকা' },
];
export const demoMarketShops = [
  { id: 'ds1', is_depot: false, market_id: 'dm1', name: 'আল-মদিনা স্টোর', owner_name: 'রহিম উদ্দিন', phone: '01711000001', due_limit: 50000, previous_due: 12000, address: '', notes: '' },
  { id: 'ds2', is_depot: false, market_id: 'dm2', name: 'ভাই ভাই এগ্রো', owner_name: 'করিম উদ্দিন', phone: '01811000002', due_limit: 30000, previous_due: 0, address: '', notes: '' },
];

// =====================================================================
// ডেমো store (সেশন-ভিতরের সত্যিকারের হিসাব)
// ---------------------------------------------------------------------
// আগে ডেমোতে ক্রয়/বিক্রয়/ট্রান্সফার শুধু সফল বার্তা দিত, কিছুই সেভ হতো
// না; ক্যাশবক্স/ড্যাশবোর্ড/রিপোর্ট ছিল static seeded সংখ্যা। এখন:
//  * উপরের সব বিদ্যমান export-ই store-এর অংশ — একই array/object
//    reference-এ in-place mutation হয়, তাই যেসব পেজ demoData থেকে
//    পড়ে (খাতা, স্টক, ডিপো ড্যাশবোর্ড, কোম্পানি…) তারা পেজ বদলে
//    এলেই হালনাগাদ মান পায়। export নাম/আকার বদলানো হয়নি।
//  * বিক্রি/ক্রয়ের canonical ledger নিচে demoSales/demoPurchases
//    (Supabase row-এর আকার + খাতা পেজের ফিল্ড একসাথে), ট্রান্সফার
//    demoTransfers, কোম্পানি পাওনা demoCompanyLedger, ডিলার লেজার
//    demoDealerLedger।
//  * প্রতিটি লেখার পর version বাড়ে ও subscriber-রা খবর পায়
//    (AppContext demoVersion দেয়; useDemoStoreVersion হুকও আছে) এবং
//    legacy aggregate object-গুলো (demoDashboardStats, demoDepotStats,
//    demoReportData, demoDepotReportData/Details, demoReportRawData,
//    demoCompanyStats, demoSupplierStats, demoBusinessProfit) ledger
//    থেকে আবার হিসাব করে বসানো হয় — static সংখ্যা নয়।
//  * ডাটা শুধু এই সেশনে থাকে; reload-এ seed অবস্থায় ফেরে।
//  * fix16: ডেমোতেও দোকান/ডিপো সম্পূর্ণ আলাদা — প্রতিটি রেকর্ডে
//    is_depot; পণ্যের stock শুধু নিজের মোডের স্টক।
// =====================================================================

type AnyRow = Record<string, any>;

let demoVersion = 0;
const demoListeners = new Set<() => void>();
export function getDemoVersion(): number { return demoVersion; }
export function subscribeDemoStore(fn: () => void): () => void {
  demoListeners.add(fn);
  return () => { demoListeners.delete(fn); };
}
export function useDemoStoreVersion(): number {
  return useSyncExternalStore(subscribeDemoStore, getDemoVersion, getDemoVersion);
}
function notifyDemoStore(): void {
  syncDemoDerived();
  demoVersion += 1;
  demoListeners.forEach((fn) => { try { fn(); } catch { /* subscriber-এর ভুল store আটকাবে না */ } });
}

const money = (v: any): number => Math.round(Number(v) || 0);
const signedMoney = (v: any): number => Math.round(Number(v) || 0);
let demoSeq = 1000;
const nextId = (prefix: string): string => `${prefix}-${Date.now().toString(36)}-${(demoSeq += 1)}`;
const atDaysAgo = (days: number, hour = 11): number => {
  const d = new Date();
  d.setDate(d.getDate() - days);
  d.setHours(hour, 30, 0, 0);
  return d.getTime();
};
const fmtDay = (t: number): string =>
  new Date(t).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
const fmtTime = (t: number): string =>
  new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
const isoOf = (t: number): string => new Date(t).toISOString();
const dayStrOf = (t: number): string => {
  const d = new Date(t);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const inRange = (t: number, start: number, end: number): boolean => t >= start && t <= end;
function periodBounds(period: string): { start: number; end: number } {
  const now = new Date();
  const end = new Date(now); end.setHours(23, 59, 59, 999);
  const start = new Date(now);
  const p = String(period || 'MONTH').toUpperCase();
  if (p === 'TODAY' || p === 'DAY') start.setHours(0, 0, 0, 0);
  else if (p === 'WEEK') { start.setDate(start.getDate() - 6); start.setHours(0, 0, 0, 0); }
  else if (p === 'YEAR') { start.setMonth(0, 1); start.setHours(0, 0, 0, 0); }
  else if (p === 'ALL') return { start: 0, end: end.getTime() };
  else { start.setDate(1); start.setHours(0, 0, 0, 0); } // MONTH = চলতি মাস
  return { start: start.getTime(), end: end.getTime() };
}

// ---- party/product খোঁজা ও বাকি সমন্বয় --------------------------------
const products = demoProducts as AnyRow[];
const customers = demoCustomers as AnyRow[];
const suppliers = demoSuppliers as AnyRow[];
const companiesList = demoCompaniesList as AnyRow[];
const depotDealers = demoDepotDealers as AnyRow[];
const partners = demoPartners as AnyRow[];
const partnerTxs = demoPartnerTransactions as AnyRow[];
const shopExpenses = demoExpenses as AnyRow[];
const depotExpenses = demoDepotExpenses as AnyRow[];
const shopCashbox = demoShopCashbox as AnyRow[];
const depotCashbox = demoDepotCashbox as AnyRow[];
const bonusEntries = demoBonusEntries as AnyRow[];

export function demoProductById(id: string | number): AnyRow | undefined {
  return products.find((p) => String(p.id) === String(id));
}
function adjustStock(productId: string | number, delta: number): void {
  const p = demoProductById(productId);
  if (p) p.stock = Math.max(0, (Number(p.stock) || 0) + delta);
}
// Hazrat-এর নিয়ম: মালিকের ডিলিট/পুনরুদ্ধার কোথাও আটকানো যাবে না —
// হিসাব উল্টাতে স্টক ঋণাত্মক হলেও হবে। পণ্য না থাকলে সেই অংশ বাদ।
function adjustStockAllowNegative(productId: string | number | null | undefined, delta: number): void {
  if (productId === null || productId === undefined || productId === '' || !delta) return;
  const p = demoProductById(productId);
  if (p) p.stock = (Number(p.stock) || 0) + delta;
}
function assertStock(cart: AnyRow[]): void {
  const need = new Map<string, number>();
  (cart || []).forEach((i) => need.set(String(i.id), (need.get(String(i.id)) || 0) + (Number(i.quantity) || 0)));
  for (const [id, qty] of need) {
    const p = demoProductById(id);
    const avail = Number(p?.stock || 0);
    if (qty > avail) throw new Error(`${p?.name || 'পণ্য'}: স্টকে আছে ${avail}টি — ${qty}টি দেওয়া যাবে না।`);
  }
}
// fix16: ডিলার শুধু ডিপোর — বাকি শুধু ডিপো ডিলারের রেকর্ডেই বদলায়,
// দোকানের কোনো তালিকায় মিরর হয় না।
function adjustDealerDue(dealerId: string, delta: number): AnyRow | undefined {
  const d = depotDealers.find((x) => String(x.id) === String(dealerId));
  if (d) d.due_balance = signedMoney(d.due_balance) + delta;
  return d;
}
export function demoFindOrCreateCustomer(name: string, phone = '', address = ''): AnyRow {
  const clean = String(name || '').trim();
  const found = customers.find((c) => !c.is_depot && String(c.name).trim().toLowerCase() === clean.toLowerCase());
  if (found) return found;
  const row: AnyRow = {
    id: nextId('cust'), is_depot: false, name: clean, phone: phone || '', address: address || '',
    proprietor: '', market_name: address ? `বাজার: ${address}` : '', due_balance: 0,
  };
  customers.unshift(row);
  (demoCustomersDetailed as AnyRow[]).unshift(row);
  return row;
}
export function demoFindOrCreateSupplier(name: string, phone = '', address = '', isDepot = false): AnyRow {
  const clean = String(name || '').trim();
  const found = suppliers.find((s) => Boolean(s.is_depot) === isDepot && String(s.name).trim().toLowerCase() === clean.toLowerCase());
  if (found) return found;
  const row: AnyRow = { id: nextId('sup'), is_depot: isDepot, name: clean, phone: phone || '', address: address || '', due_balance: 0 };
  suppliers.unshift(row);
  return row;
}

// ---- ক্যাশবক্স লেখা -----------------------------------------------------
function pushCash(isDepot: boolean, row: Partial<AnyRow> & { amount: number; isIncome: boolean }): void {
  const amt = money(row.amount);
  if (amt <= 0) return;
  const t = row.rawDate || Date.now();
  const entry: AnyRow = {
    id: row.id || nextId('cash'),
    rawId: row.rawId,
    source: row.source || 'manual',
    type: row.type || (row.isIncome ? 'ক্যাশ ইন' : 'ক্যাশ আউট'),
    title: row.title || '',
    amount: amt,
    isIncome: row.isIncome,
    rawDate: t,
    date: row.date || fmtDay(t),
    note: row.note || '',
  };
  (isDepot ? depotCashbox : shopCashbox).unshift(entry);
}
export function demoCashboxRows(isDepot: boolean): AnyRow[] {
  return [...(isDepot ? depotCashbox : shopCashbox)].sort((a, b) => b.rawDate - a.rawDate);
}
export function demoCashBalance(isDepot: boolean): number {
  return (isDepot ? depotCashbox : shopCashbox)
    .reduce((a, c) => a + (c.isIncome ? money(c.amount) : -money(c.amount)), 0);
}
export function demoRecordCash(input: {
  isDepot: boolean; isIncome: boolean; amount: number; title?: string; note?: string;
}): void {
  pushCash(input.isDepot, {
    source: 'manual',
    type: input.isIncome ? 'ক্যাশ ইন' : 'ক্যাশ আউট',
    title: input.title || input.note || (input.isIncome ? 'নগদ জমা' : 'নগদ উত্তোলন / খরচ'),
    amount: input.amount, isIncome: input.isIncome, note: input.note || '',
  });
  notifyDemoStore();
}
export function demoDeleteCash(isDepot: boolean, id: string): void {
  const arr = isDepot ? depotCashbox : shopCashbox;
  const idx = arr.findIndex((c) => c.id === id);
  if (idx >= 0) arr.splice(idx, 1);
  notifyDemoStore();
}

// ---- canonical ledger (বিক্রি/ক্রয়/ট্রান্সফার/লেজার) --------------------
function cartItems(cart: AnyRow[]): AnyRow[] {
  return (cart || []).map((i) => {
    const p = demoProductById(i.id);
    const qty = Math.max(0, Math.round(Number(i.quantity) || 0));
    const rate = money(i.rate);
    return {
      product_id: String(i.id), name: i.name || p?.name || '',
      category: i.category || p?.category || '', company: i.company || p?.company || '',
      quantity: qty, rate, total: qty * rate,
    };
  });
}
const itemsForReport = (items: AnyRow[]): AnyRow[] => items.map((i) => ({
  quantity: i.quantity, rate: i.rate, total: i.total, product_id: i.product_id,
  products: {
    name: i.name,
    // লাভের হিসাবের জন্য বর্তমান কেনা দাম (রিয়েলের products.purchase_price-এর মতো)।
    purchase_price: demoProductById(i.product_id) ? money(demoProductById(i.product_id)!.purchasePrice) : null,
    categories: { name: i.category || 'অন্যান্য' }, companies: { name: i.company || 'অন্যান্য' },
  },
}));
/** ডেমো পণ্যের কেনা দামের ম্যাপ — লাভের একটাই সূত্র (utils) ডেমোতেও চলে। */
const demoPriceMap = (): Map<string, number | null> =>
  new Map(products.map((p) => [String(p.id), money(p.purchasePrice)]));
function makeSaleRow(input: AnyRow): AnyRow {
  const t = input.rawDate || Date.now();
  const total = money(input.total_amount);
  const paid = money(input.paid_amount);
  const items = input.items as AnyRow[];
  return {
    id: input.id || nextId('sale'),
    receipt_no: input.receipt_no || '', receiptNo: input.receipt_no || '',
    is_depot: Boolean(input.is_depot),
    customer_id: input.customer_id || null, dealer_id: input.dealer_id || null,
    party_name: input.party_name || '',
    customers: { name: input.party_name || 'সাধারণ কাস্টমার' },
    total_amount: total, amount: total, paid_amount: paid,
    due_amount: Math.max(0, total - paid),
    discount: money(input.discount), delivery_charge: money(input.delivery_charge),
    payment_method: input.payment_method || 'cash',
    paymentType: total - paid > 0 ? (paid > 0 ? 'আংশিক বাকি' : 'বাকি') : 'নগদ ক্যাশ (হাতে টাকা)',
    note: input.note || '',
    sale_date: isoOf(t), created_at: isoOf(t), rawDate: t,
    date: fmtDay(t), time: fmtTime(t),
    itemNames: items.map((i) => i.name).join(', '),
    category: items[0]?.category || '', company: items[0]?.company || '',
    items, sale_items: itemsForReport(items),
  };
}
function makePurchaseRow(input: AnyRow): AnyRow {
  const t = input.rawDate || Date.now();
  const total = money(input.total_amount);
  const paid = money(input.paid_amount);
  const items = input.items as AnyRow[];
  return {
    id: input.id || nextId('pur'),
    receipt_no: input.receipt_no || input.challan_no || '', receiptNo: input.receipt_no || input.challan_no || '',
    challan_no: input.challan_no || '', batch_no: input.batch_no || '',
    is_depot: Boolean(input.is_depot),
    supplier_id: input.supplier_id || null, company_id: input.company_id || null,
    party_name: input.party_name || '',
    suppliers: { name: input.party_name || 'অজানা' },
    total_amount: total, amount: total, paid_amount: paid,
    due_amount: Math.max(0, total - paid),
    discount: money(input.discount), delivery_charge: money(input.delivery_charge),
    payment_method: input.payment_method || 'cash',
    paymentType: total - paid > 0 ? (paid > 0 ? 'আংশিক বাকি' : 'বাকি') : 'নগদ ক্যাশ (হাতে টাকা)',
    note: input.note || '',
    purchase_date: isoOf(t), created_at: isoOf(t), rawDate: t,
    date: fmtDay(t), time: fmtTime(t),
    itemNames: items.map((i) => i.name).join(', '),
    category: items[0]?.category || '', company: items[0]?.company || '',
    items, purchase_items: itemsForReport(items),
  };
}
const seedItem = (id: number, qty: number, rate: number): AnyRow => {
  const p = demoProductById(id);
  return {
    product_id: String(id), name: p?.name || '', category: p?.category || '',
    company: p?.company || '', quantity: qty, rate, total: qty * rate,
  };
};

// Seed লেনদেন: পার্টির seeded due_balance-এর সঙ্গে মিলিয়ে বসানো
// (রহিম উদ্দিন বাকি ১৫০০, ভাই ভাই সাপ্লায়ার ৫০০০, মোল্লা সাপ্লায়ার ২০০০,
// ডিলার ভাই ভাই ১৫০০০ / মোল্লা ৮০০০, কোম্পানি নিউজা ৩৫০০০ / প্যারাগন ২০০০০)।
export const demoSales: AnyRow[] = [
  makeSaleRow({ id: 'demo-sale-1', receipt_no: 'INV-1001', party_name: 'করিম মিয়া', customer_id: 'c1', total_amount: 4100, paid_amount: 4100, rawDate: atDaysAgo(0, 11), items: [seedItem(1, 2, 2050)] }),
  makeSaleRow({ id: 'demo-sale-2', receipt_no: 'INV-1002', party_name: 'রহিম উদ্দিন', customer_id: 'c2', total_amount: 3500, paid_amount: 2000, rawDate: atDaysAgo(0, 12), items: [seedItem(2, 10, 350)] }),
  makeSaleRow({ id: 'demo-sale-3', receipt_no: 'INV-0998', party_name: 'করিম মিয়া', customer_id: 'c1', total_amount: 19000, paid_amount: 19000, rawDate: atDaysAgo(3), items: [seedItem(4, 20, 950)] }),
  makeSaleRow({ id: 'demo-sale-4', receipt_no: 'INV-0990', party_name: 'রহিম উদ্দিন', customer_id: 'c2', total_amount: 20500, paid_amount: 20500, rawDate: atDaysAgo(10), items: [seedItem(1, 10, 2050)] }),
  makeSaleRow({ id: 'demo-sale-5', receipt_no: 'INV-0992', party_name: 'করিম মিয়া', customer_id: 'c1', total_amount: 30750, paid_amount: 30750, rawDate: atDaysAgo(6), items: [seedItem(1, 15, 2050)] }),
  makeSaleRow({ id: 'demo-depot-sale-1', receipt_no: 'DA-1001', is_depot: true, party_name: 'ভাই ভাই এগ্রো', dealer_id: 'd1', total_amount: 50000, paid_amount: 35000, rawDate: atDaysAgo(0, 10), note: 'ডিলার: ভাই ভাই এগ্রো | রিসিপ্ট DA-1001', items: [seedItem(1, 25, 2000)] }),
  makeSaleRow({ id: 'demo-depot-sale-2', receipt_no: 'DA-0995', is_depot: true, party_name: 'মোল্লা পোল্ট্রি', dealer_id: 'd2', total_amount: 28000, paid_amount: 20000, rawDate: atDaysAgo(3), note: 'ডিলার: মোল্লা পোল্ট্রি | রিসিপ্ট DA-0995', items: [seedItem(4, 28, 1000)] }),
];
export const demoPurchases: AnyRow[] = [
  makePurchaseRow({ id: 'demo-pur-1', challan_no: 'PUR-201', party_name: 'ভাই ভাই এগ্রো', supplier_id: 's2', total_amount: 19000, paid_amount: 14000, rawDate: atDaysAgo(0, 9), items: [seedItem(1, 10, 1900)] }),
  makePurchaseRow({ id: 'demo-pur-2', challan_no: 'PUR-198', party_name: 'মোল্লা পোল্ট্রি', supplier_id: 's1', total_amount: 14000, paid_amount: 12000, rawDate: atDaysAgo(2), items: [seedItem(2, 50, 280)] }),
  makePurchaseRow({ id: 'demo-pur-3', challan_no: 'PUR-190', party_name: 'ভাই ভাই এগ্রো', supplier_id: 's2', total_amount: 16000, paid_amount: 16000, rawDate: atDaysAgo(8), items: [seedItem(4, 20, 800)] }),
  makePurchaseRow({ id: 'demo-depot-pur-1', challan_no: 'CH-501', is_depot: true, party_name: 'নিউজা', company_id: 'c1', total_amount: 35000, paid_amount: 0, rawDate: atDaysAgo(2), note: '[কোম্পানি-হিসাব: id=c1;name=নিউজা]', items: [seedItem(101, 20, 1750)] }),
  makePurchaseRow({ id: 'demo-depot-pur-2', challan_no: 'CH-495', is_depot: true, party_name: 'প্যারাগন', company_id: 'c2', total_amount: 20000, paid_amount: 0, rawDate: atDaysAgo(9), note: '[কোম্পানি-হিসাব: id=c2;name=প্যারাগন]', items: [seedItem(103, 25, 2100)] }),
];
export const demoTransfers: AnyRow[] = [];
export const demoDealerLedger: AnyRow[] = [
  { id: 'demo-dl-1', dealer_id: 'd1', product_id: '101', is_damaged: false, entry_type: 'transfer', quantity: 25, total_amount: 50000, paid_amount: 35000, notes: 'বিক্রি (DA-1001) — গ্রোয়ার ফিড', entry_date: dayStrOf(atDaysAgo(0)), rawDate: atDaysAgo(0, 10) },
  { id: 'demo-dl-2', dealer_id: 'd2', product_id: '103', is_damaged: false, entry_type: 'transfer', quantity: 28, total_amount: 28000, paid_amount: 20000, notes: 'বিক্রি (DA-0995) — রুই পোনা খাদ্য', entry_date: dayStrOf(atDaysAgo(3)), rawDate: atDaysAgo(3) },
];
// কোম্পানি পাওনা খাত (DepotCompanyPage/DepotStockInPage-এর একই মডেল)।
export const demoCompanyLedger: AnyRow[] = [
  { id: 'demo-cl-1', company_id: 'c1', entry_type: 'commission', category: 'ton_commission', quantity: 5, amount: 5000, notes: 'টন কমিশন: ৫ টন × ৳১০০০/টন', entry_date: dayStrOf(atDaysAgo(2)), rawDate: atDaysAgo(2) },
];
const PAWNA_CATEGORIES = ['ton_commission', 'fixed_commission', 'rent', 'depot_rent', 'loading', 'manager_salary', 'damage_return'];
export function demoCompanyPawnaNet(companyId: string): number {
  let pawna = 0; let offset = 0;
  demoCompanyLedger.filter((r) => String(r.company_id) === String(companyId) && !r.deleted_at).forEach((r) => {
    const cat = r.category || (r.entry_type === 'commission' ? 'ton_commission' : r.entry_type);
    if (PAWNA_CATEGORIES.includes(cat)) pawna += money(r.amount);
    else if (cat === 'goods_receipt') offset += money(r.amount);
  });
  return pawna - offset;
}

// ---- স্টক ইতিহাস / কোম্পানি-সাপ্লায়ার কার্যক্রম -------------------------
function pushStockHistory(type: string, partyName: string, amount: number, items: AnyRow[], ref: string): void {
  (demoDepotStockHistory as AnyRow[]).unshift({
    id: nextId('hist'), type,
    date: `${fmtDay(Date.now())}, ${fmtTime(Date.now())}`,
    reference_no: ref || '', party_name: partyName, amount: money(amount),
    items: items.map((i) => ({ name: i.name, qty: i.quantity, unit: 'পিস' })),
  });
}
function pushActivity(list: AnyRow[], type: string, amount: number, details: string): void {
  list.unshift({ id: nextId('act'), type, date: fmtDay(Date.now()), amount: money(amount), details });
}

// ---- বিক্রয় (দোকান নগদ/বাকি + ডিপো ডিলার বিক্রয়) -----------------------
export function demoRecordSale(input: {
  isDepot: boolean; partyId?: string; partyName?: string; partyPhone?: string; partyAddress?: string;
  cart: AnyRow[]; total: number; paid: number; discount?: number; delivery?: number;
  paymentMethod?: string; bankName?: string; receiptNo?: string; remarks?: string; transportPaidBy?: string;
}): AnyRow {
  const total = money(input.total);
  const paid = money(input.paid);
  const due = total - paid; // ধনাত্মক = বাকি, ঋণাত্মক = অগ্রিম
  assertStock(input.cart);
  const items = cartItems(input.cart);
  let partyName = String(input.partyName || '').trim();
  let customerId: string | null = null;
  let dealerId: string | null = null;

  if (input.isDepot) {
    const dealer = depotDealers.find((d) => String(d.id) === String(input.partyId || ''));
    if (!dealer) throw new Error('ডিলার তালিকা থেকে সিলেক্ট করুন — শুধু নাম টাইপ করলে ডিলারের বাকি হিসাবে যাবে না।');
    dealerId = String(dealer.id);
    partyName = dealer.name;
    adjustDealerDue(dealerId, due);
    if (paid > 0) dealer.total_paid = money(dealer.total_paid) + paid;
    demoDealerLedger.unshift({
      id: nextId('dl'), dealer_id: dealerId, entry_type: 'transfer',
      quantity: items.reduce((a, i) => a + i.quantity, 0),
      total_amount: total, paid_amount: paid,
      notes: `বিক্রি (${input.receiptNo || 'রিসিপ্ট'}) — ${items.map((i) => i.name).join(', ')}`,
      entry_date: dayStrOf(Date.now()), rawDate: Date.now(),
    });
  } else if (input.partyId && customers.some((c) => String(c.id) === String(input.partyId))) {
    const c = customers.find((x) => String(x.id) === String(input.partyId))!;
    customerId = String(c.id);
    partyName = partyName || c.name;
    c.due_balance = signedMoney(c.due_balance) + due;
  } else if (partyName) {
    // টাইপ করা নাম: বাকি/অগ্রিম থাকলে নতুন কাস্টমার তৈরি হয় (ডেমো),
    // পুরো নগদ হলেও নামে কাস্টমার থাকে যাতে খাতায় দেখা যায়।
    const c = demoFindOrCreateCustomer(partyName, input.partyPhone || '', input.partyAddress || '');
    customerId = String(c.id);
    c.due_balance = signedMoney(c.due_balance) + due;
  } else if (due > 0) {
    throw new Error('বাকি আছে — কাস্টমার তালিকা থেকে সিলেক্ট করুন, অথবা নাম লিখুন (নতুন কাস্টমার তৈরি হবে)।');
  }

  items.forEach((i) => adjustStock(i.product_id, -i.quantity));
  const row = makeSaleRow({
    receipt_no: input.receiptNo || '', is_depot: input.isDepot,
    customer_id: customerId, dealer_id: dealerId,
    party_name: partyName || 'সাধারণ কাস্টমার',
    total_amount: total, paid_amount: paid,
    discount: input.discount, delivery_charge: input.delivery,
    payment_method: input.paymentMethod, bank_name: input.bankName || null,
    note: input.isDepot
      ? `ডিলার: ${partyName} | রিসিপ্ট ${input.receiptNo || ''}${input.remarks ? ` | ${input.remarks}` : ''}`
      : (input.remarks || ''),
    items,
  });
  demoSales.unshift(row);
  if (paid > 0) {
    pushCash(input.isDepot, {
      rawId: row.id, source: 'sale', type: 'নগদ বিক্রি',
      title: `${input.isDepot ? 'ডিপো বিক্রি' : 'বিক্রি'} #${input.receiptNo || row.id.slice(-6).toUpperCase()}${partyName ? ` (${partyName})` : ''}`,
      amount: paid, isIncome: true, note: input.remarks || '',
    });
  }
  if (input.isDepot && input.transportPaidBy === 'depot' && money(input.delivery) > 0) {
    recordExpenseRow(true, 'পরিবহন খরচ', money(input.delivery), {
      forWhom: 'ড্রাইভার / গাড়ি ভাড়া',
      note: `বিক্রির গাড়ি ভাড়া (রিসিপ্ট ${input.receiptNo || ''}, ডিলার: ${partyName})`,
    });
  }
  if (input.isDepot) pushStockHistory('sale', partyName, total, items, input.receiptNo || '');
  notifyDemoStore();
  return row;
}

// ---- ক্রয় (দোকান) / মাল গ্রহণ (ডিপো) ------------------------------------
export function demoRecordPurchase(input: {
  isDepot: boolean; partyId?: string; partyName?: string; partyPhone?: string; partyAddress?: string;
  companyId?: string; companyName?: string;
  cart: AnyRow[]; total: number; paid: number; discount?: number; delivery?: number;
  paymentMethod?: string; bankName?: string; receiptNo?: string; challan?: string; batch?: string;
  remarks?: string; transportPaidBy?: string; tonCommission?: number; totalTon?: number;
}): AnyRow {
  const total = money(input.total);
  const paid = money(input.paid);
  const due = total - paid;
  const items = cartItems(input.cart);
  let partyName = String(input.partyName || '').trim();
  let supplierId: string | null = null;
  let companyId: string | null = null;
  let note = input.remarks || '';

  const company = input.companyId
    ? companiesList.find((c) => String(c.id) === String(input.companyId) && Boolean(c.is_depot) === input.isDepot)
    : undefined;
  if (input.isDepot && company) {
    // রিয়েল মডেলই: মালের দাম প্রথমে অগ্রিম, তারপর পাওনা থেকে কাটে;
    // বাকিটা কোম্পানির বাকিতে যোগ হয় (দ্বিগুণ দায় নয়)।
    companyId = String(company.id);
    partyName = company.name;
    const compDue = signedMoney(company.due_balance);
    const pawnaNet = demoCompanyPawnaNet(companyId);
    const advanceUsed = Math.min(total, Math.max(-compDue, 0));
    const receivableUsed = Math.min(total - advanceUsed, Math.max(pawnaNet, 0));
    const excess = total - advanceUsed - receivableUsed;
    company.due_balance = compDue + advanceUsed + excess;
    demoCompanyLedger.unshift({
      id: nextId('cl'), company_id: companyId, entry_type: 'goods_receipt', category: 'goods_receipt',
      quantity: 0, amount: receivableUsed,
      notes: `মাল গ্রহণ: মোট দাম ৳${total} | অগ্রিম থেকে ৳${advanceUsed} | পাওনা থেকে ৳${receivableUsed} | অতিরিক্ত বাকি ৳${excess}${input.challan ? ` | চালান ${input.challan}` : ''}`,
      entry_date: dayStrOf(Date.now()), rawDate: Date.now(),
    });
    if (money(input.tonCommission) > 0) {
      demoCompanyLedger.unshift({
        id: nextId('cl'), company_id: companyId, entry_type: 'commission', category: 'ton_commission',
        quantity: Math.round((Number(input.totalTon) || 0) * 1000) / 1000, amount: money(input.tonCommission),
        notes: `টন কমিশন (মাল গ্রহণ${input.challan ? `, চালান ${input.challan}` : ''})`,
        entry_date: dayStrOf(Date.now()), rawDate: Date.now(),
      });
    }
    note = `${note} [কোম্পানি-হিসাব: id=${company.id};name=${company.name};advance=${advanceUsed};pawna=${receivableUsed};excess=${excess}]`.trim();
    pushActivity(demoCompanyActivities as AnyRow[], 'মাল গ্রহণ', total,
      `চালান #${input.challan || input.receiptNo || ''}, ${items.map((i) => `${i.quantity} ${i.name}`).join(', ')}`);
  } else if (input.partyId && suppliers.some((s) => String(s.id) === String(input.partyId) && Boolean(s.is_depot) === input.isDepot)) {
    const s = suppliers.find((x) => String(x.id) === String(input.partyId))!;
    supplierId = String(s.id);
    partyName = partyName || s.name;
    s.due_balance = signedMoney(s.due_balance) + due;
  } else if (partyName) {
    const s = demoFindOrCreateSupplier(partyName, input.partyPhone || '', input.partyAddress || '', input.isDepot);
    supplierId = String(s.id);
    s.due_balance = signedMoney(s.due_balance) + due;
  } else if (due > 0) {
    throw new Error('বাকি আছে — সাপ্লায়ার তালিকা থেকে সিলেক্ট করুন, অথবা নাম লিখুন (নতুন সাপ্লায়ার তৈরি হবে)।');
  }
  if (!input.isDepot || !company) {
    pushActivity(demoSupplierActivities as AnyRow[], 'মাল গ্রহণ', total,
      `চালান #${input.challan || input.receiptNo || ''}, ${items.map((i) => `${i.quantity} ${i.name}`).join(', ')}`);
  }

  items.forEach((i) => adjustStock(i.product_id, i.quantity));
  const row = makePurchaseRow({
    receipt_no: input.receiptNo || '', challan_no: input.challan || '', batch_no: input.batch || '',
    is_depot: input.isDepot, supplier_id: supplierId, company_id: companyId,
    party_name: partyName || 'অজানা সাপ্লায়ার',
    total_amount: total, paid_amount: paid,
    discount: input.discount, delivery_charge: input.delivery,
    payment_method: input.paymentMethod, bank_name: input.bankName || null, note, items,
  });
  demoPurchases.unshift(row);
  if (paid > 0) {
    pushCash(input.isDepot, {
      rawId: row.id, source: 'purchase', type: 'নগদ ক্রয়',
      title: `${input.isDepot ? 'ডিপো স্টক-ইন পেমেন্ট' : 'ক্রয়'} ${input.challan ? `#${input.challan}` : ''}${partyName ? ` (${partyName})` : ''}`.trim(),
      amount: paid, isIncome: false, note: input.remarks || '',
    });
  }
  if (input.transportPaidBy === 'company' && money(input.delivery) > 0) {
    pushCash(true, {
      source: 'manual', type: 'কোম্পানি গাড়ি ভাড়া', title: 'কোম্পানি থেকে প্রাপ্ত গাড়ি ভাড়া',
      amount: money(input.delivery), isIncome: true,
      note: `স্টক-ইন পরিবহন ভাড়া${input.challan ? ` (চালান ${input.challan})` : ''}`,
    });
  }
  if (input.isDepot) pushStockHistory('stock_in', partyName, total, items, input.challan || input.receiptNo || '');
  notifyDemoStore();
  return row;
}

// ---- ডিলার পাঠানো / ডিপো ট্রান্সফার ---------------------------------------
export function demoRecordDealerTransfer(input: {
  dealerId: string; cart: AnyRow[]; total: number; paid: number;
  discount?: number; delivery?: number; receiptNo?: string; remarks?: string; transportPaidBy?: string;
}): AnyRow {
  const dealer = depotDealers.find((d) => String(d.id) === String(input.dealerId || ''));
  if (!dealer) throw new Error('ডিলার তালিকা থেকে সিলেক্ট করুন।');
  assertStock(input.cart);
  const total = money(input.total);
  const paid = money(input.paid);
  const items = cartItems(input.cart);
  items.forEach((i) => adjustStock(i.product_id, -i.quantity));
  adjustDealerDue(String(dealer.id), total - paid);
  if (paid > 0) dealer.total_paid = money(dealer.total_paid) + paid;
  // রিয়েল ট্রান্সফার পেজের মতোই প্রতি আইটেমে আলাদা ledger row
  // (product_idসহ, ছাড় লাইন ধরে বণ্টন) — নইলে লাভের হিসাবে কোন
  // পণ্যের কেনা দাম বাদ যাবে তা জানা যেত না।
  const grossTotal = items.reduce((a, i) => a + i.total, 0);
  const discountTotal = Math.max(0, grossTotal - total);
  let discountLeft = discountTotal;
  let paidLeft = Math.min(paid, total);
  const ledgerRows = items.map((item, idx) => {
    const share = idx === items.length - 1
      ? discountLeft
      : Math.min(discountLeft, grossTotal > 0 ? Math.round(discountTotal * item.total / grossTotal) : 0);
    discountLeft -= share;
    const lineTotal = Math.max(0, item.total - share);
    const linePaid = Math.min(paidLeft, lineTotal);
    paidLeft -= linePaid;
    return {
      id: nextId('dl'), dealer_id: String(dealer.id), product_id: item.product_id,
      entry_type: 'transfer', is_damaged: false,
      quantity: item.quantity,
      total_amount: lineTotal, paid_amount: linePaid,
      notes: [`পণ্য: ${item.name}`, `পরিমাণ: ${item.quantity}`,
        discountTotal > 0 ? `ছাড়সহ মোট বিল ৳${total}` : '', input.remarks || '']
        .filter(Boolean).join(' | '),
      entry_date: dayStrOf(Date.now()), rawDate: Date.now(),
    };
  });
  [...ledgerRows].reverse().forEach((r) => demoDealerLedger.unshift(r));
  let advanceRow: AnyRow | null = null;
  if (paid > total) {
    advanceRow = {
      id: nextId('dl'), dealer_id: String(dealer.id), entry_type: 'payment', quantity: 0,
      total_amount: paid - total, paid_amount: 0, notes: 'ট্রান্সফারে বেশি নগদ — অগ্রিম জমা',
      entry_date: dayStrOf(Date.now()), rawDate: Date.now(),
    };
    demoDealerLedger.unshift(advanceRow);
  }
  const row: AnyRow = {
    id: nextId('trn'), kind: 'dealer_transfer', dealer_id: String(dealer.id), party_name: dealer.name,
    total_amount: total, paid_amount: paid, due_amount: Math.max(0, total - paid),
    receipt_no: input.receiptNo || '', rawDate: Date.now(), date: fmtDay(Date.now()),
    items, itemNames: items.map((i) => i.name).join(', '), note: input.remarks || '',
  };
  demoTransfers.unshift(row);
  // ক্যাশ লাইন ধরে (rawId = ledger row) — একটি লাইন মুছলে শুধু
  // ওই লাইনের নগদ ক্যাশবক্স থেকে সরে, মোট একই থাকে।
  ledgerRows.forEach((r) => {
    if (money(r.paid_amount) > 0) {
      pushCash(true, {
        rawId: r.id, source: 'dealer', type: 'ডিলার জমা',
        title: `ডিলার ট্রান্সফার (${dealer.name})`, amount: money(r.paid_amount), isIncome: true, note: input.remarks || '',
      });
    }
  });
  if (advanceRow) {
    pushCash(true, {
      rawId: advanceRow.id, source: 'dealer', type: 'ডিলার জমা',
      title: `ডিলার ট্রান্সফার (${dealer.name})`, amount: money(advanceRow.total_amount), isIncome: true, note: input.remarks || '',
    });
  }
  if (input.transportPaidBy === 'depot' && money(input.delivery) > 0) {
    recordExpenseRow(true, 'পরিবহন খরচ', money(input.delivery), {
      forWhom: 'ড্রাইভার / গাড়ি ভাড়া', note: `ডিলার ট্রান্সফারের গাড়ি ভাড়া (${dealer.name})`,
    });
  }
  pushStockHistory('transfer', dealer.name, total, items, input.receiptNo || '');
  notifyDemoStore();
  return row;
}

export function demoRecordDepotTransfer(input: {
  depotId: string; depotName?: string; cart: AnyRow[]; total: number; paid?: number;
  receiptNo?: string; remarks?: string;
}): AnyRow {
  if (!input.depotId) throw new Error('গন্তব্য ডিপো সিলেক্ট করুন।');
  assertStock(input.cart);
  const total = money(input.total);
  const items = cartItems(input.cart);
  const destName = input.depotName
    || (demoDepots as AnyRow[]).find((d) => String(d.id) === String(input.depotId))?.name
    || 'অন্য ডিপো';
  items.forEach((i) => adjustStock(i.product_id, -i.quantity));
  const row: AnyRow = {
    id: nextId('TR'), kind: 'depot_transfer', from_depot_id: 'dep1', to_depot_id: input.depotId, party_name: destName,
    total_amount: total, paid_amount: 0, due_amount: 0,
    receipt_no: input.receiptNo || '', rawDate: Date.now(), date: fmtDay(Date.now()),
    items, itemNames: items.map((i) => i.name).join(', '), note: input.remarks || '',
  };
  demoTransfers.unshift(row);
  // রিয়েল আচরণই: ডিপো-টু-ডিপোতে শুধু উৎসের স্টক কমে, ক্যাশ/বাকি নয়।
  (demoInternalTransfers as AnyRow[]).unshift({
    id: row.id, source_depot: 'কেন্দ্রীয় গুদাম', destination_depot: destName,
    vehicle_no: '', date: fmtDay(Date.now()), status: 'In-Transit',
    items: items.map((i) => ({ id: i.product_id, name: i.name, quantity: i.quantity, unit: 'পিস' })),
  });
  pushStockHistory('transfer', destName, total, items, input.receiptNo || row.id);
  pushActivity(demoCompanyActivities as AnyRow[], 'মাল ট্রান্সফার', total, `${destName}-তে মাল পাঠানো হয়েছে`);
  notifyDemoStore();
  return row;
}

// ---- বোনাস ---------------------------------------------------------------
export function demoRecordBonus(input: {
  entryType: 'inward' | 'outward';
  companyId?: string; companyName?: string; dealerId?: string; dealerName?: string;
  items: { productId: string | number; quantity: number }[];
  note?: string; date?: string;
}): AnyRow {
  // একই পণ্য একাধিক লাইনে এলে এক লাইনে যোগ হয় — ডিলিটে স্টক ফেরতের
  // হিসাব তখন লাইন ধরে নয়, মোট পরিমাণ ধরে মেলে।
  const lineMap = new Map<string, number>();
  (input.items || []).filter((l) => l.productId && Number(l.quantity) > 0)
    .forEach((l) => lineMap.set(String(l.productId), (lineMap.get(String(l.productId)) || 0) + Math.round(Number(l.quantity))));
  const lines = [...lineMap.entries()].map(([productId, quantity]) => ({ productId, quantity }));
  if (lines.length === 0) throw new Error('অন্তত একটি বোনাস পণ্য যোগ করুন।');
  const partyName = input.entryType === 'inward'
    ? (input.companyName || companiesList.find((c) => String(c.id) === String(input.companyId))?.name || '')
    : (input.dealerName || depotDealers.find((d) => String(d.id) === String(input.dealerId))?.name || '');
  if (!partyName) {
    throw new Error(input.entryType === 'inward'
      ? 'বোনাসের জন্য কোম্পানি সিলেক্ট করুন।'
      : 'বোনাস বিতরণের জন্য ডিলার সিলেক্ট করুন।');
  }
  if (input.entryType === 'outward') {
    assertStock(lines.map((l) => ({ id: l.productId, quantity: l.quantity })));
  }
  lines.forEach((l) => adjustStock(l.productId, input.entryType === 'inward' ? l.quantity : -l.quantity));
  const t = input.date ? new Date(`${input.date}T11:30:00`).getTime() : Date.now();
  const entry: AnyRow = {
    id: nextId('bonus'), entry_type: input.entryType,
    company_id: input.entryType === 'inward' ? (input.companyId || null) : null,
    dealer_id: input.entryType === 'outward' ? (input.dealerId || null) : null,
    company_name: input.entryType === 'inward' ? partyName : '',
    party_name: partyName,
    date: fmtDay(t), rawDate: t, note: input.note || '',
    items: lines.map((l) => ({
      product_id: l.productId,
      product_name: demoProductById(l.productId)?.name || 'পণ্য',
      quantity: l.quantity,
    })),
  };
  bonusEntries.unshift(entry);
  notifyDemoStore();
  return entry;
}
// বোনাসের পণ্যভিত্তিক মোট পরিমাণ (ডুপ্লিকেট লাইন থাকলেও মোট ধরে)।
function bonusQtyByProduct(entry: AnyRow): Map<string, number> {
  const qtyByProduct = new Map<string, number>();
  (entry.items || []).forEach((i: AnyRow) => {
    const pid = String(i.product_id ?? i.id ?? '');
    if (pid) qtyByProduct.set(pid, (qtyByProduct.get(pid) || 0) + Number(i.quantity || 0));
  });
  return qtyByProduct;
}
export function demoDeleteBonus(entryId: string): void {
  const idx = bonusEntries.findIndex((e) => String(e.id) === String(entryId));
  if (idx < 0) return; // আগেই বিনে/নেই — আটকানো নয়
  const entry = bonusEntries[idx];
  // মালের অংশ বিক্রি/ব্যবহার হয়ে গেলেও ডিলিট হবে — স্টক ঋণাত্মক
  // হলেও হিসাব উল্টাবে; পণ্য না থাকলে সেই অংশ বাদ।
  const reverse = entry.entry_type === 'outward' ? 1 : -1;
  for (const [pid, qty] of bonusQtyByProduct(entry)) {
    adjustStockAllowNegative(pid, reverse * qty);
  }
  bonusEntries.splice(idx, 1);
  entry.deleted_at = new Date().toISOString();
  demoDeletedItems.unshift({
    id: entry.id, is_depot: true, type: 'Bonus',
    name: entry.party_name || entry.company_name || 'বোনাস',
    amount: 0, deletedAt: entry.deleted_at, row: entry,
  } as any);
  notifyDemoStore();
}
export function demoRestoreBonus(entryId: string): void {
  if (bonusEntries.some((e) => String(e.id) === String(entryId))) return;
  const i = demoDeletedItems.findIndex((d: any) => String(d.id) === String(entryId) && d.type === 'Bonus');
  const entry = i >= 0 ? (demoDeletedItems[i] as any).row : undefined;
  if (i >= 0) demoDeletedItems.splice(i, 1);
  if (!entry) { notifyDemoStore(); return; }
  const apply = entry.entry_type === 'outward' ? -1 : 1;
  for (const [pid, qty] of bonusQtyByProduct(entry)) {
    adjustStockAllowNegative(pid, apply * qty);
  }
  entry.deleted_at = null;
  bonusEntries.unshift(entry);
  notifyDemoStore();
}

// ---- খরচ ------------------------------------------------------------------
function recordExpenseRow(isDepot: boolean, reason: string, amount: number, opts: AnyRow = {}): AnyRow {
  const t = opts.rawDate || Date.now();
  const row: AnyRow = {
    id: nextId('exp'), reason, expense_type: opts.expenseType || reason,
    for_whom: opts.forWhom || '', employee_name: opts.employeeName || '',
    amount: money(amount), date: fmtDay(t), rawDate: t, note: opts.note || '',
    is_depot: isDepot,
  };
  (isDepot ? depotExpenses : shopExpenses).unshift(row);
  pushCash(isDepot, {
    rawId: row.id, source: 'expense',
    type: row.expense_type === 'পরিবহন খরচ' ? 'গাড়ি ভাড়া' : 'খরচ',
    title: row.expense_type, amount: row.amount, isIncome: false,
    rawDate: t, note: [row.for_whom, row.note].filter(Boolean).join(' • '),
  });
  return row;
}
export function demoRecordExpense(input: {
  isDepot: boolean; reason: string; amount: number; date?: string;
  employeeName?: string; forWhom?: string; note?: string;
}): AnyRow {
  const t = input.date ? new Date(`${input.date}T11:30:00`).getTime() : Date.now();
  const row = recordExpenseRow(input.isDepot, input.reason, input.amount, {
    rawDate: Number.isFinite(t) ? t : Date.now(),
    employeeName: input.employeeName || '', forWhom: input.forWhom || '', note: input.note || '',
  });
  notifyDemoStore();
  return row;
}

// ---- পার্টনার ---------------------------------------------------------------
export function demoPartnerCapitalTotal(isDepot?: boolean): number {
  const scoped = isDepot === undefined ? partners : partners.filter((p) => (p.is_depot !== false) === isDepot);
  const ids = new Set(scoped.map((p) => String(p.id)));
  return scoped.reduce((a, p) => a + money(p.initial_capital), 0)
    + partnerTxs.filter((t) => ids.has(String(t.partner_id)) && Number(t.amount) > 0).reduce((a, t) => a + money(t.amount), 0);
}
export function demoRecordPartnerTx(input: {
  partnerId: string; amount: number; note?: string; date?: string;
  paymentMethod?: string; bankName?: string; isDepot?: boolean;
}): AnyRow {
  const partner = partners.find((p) => String(p.id) === String(input.partnerId));
  if (!partner) throw new Error('পার্টনার পাওয়া যায়নি।');
  const amt = signedMoney(input.amount);
  const t = input.date ? new Date(`${input.date}T11:30:00`).getTime() : Date.now();
  const row: AnyRow = {
    id: nextId('ptx'), partner_id: String(partner.id), amount: amt,
    transaction_date: input.date || dayStrOf(Date.now()), rawDate: t,
    // নোট নোটের জায়গাতেই (2026-12-22): না দিলে খালি, শিরোনাম হয় না।
    note: input.note || '',
    payment_method: input.paymentMethod || 'cash', bank_name: input.bankName || null,
  };
  partnerTxs.unshift(row);
  pushCash(input.isDepot ?? (partner.is_depot !== false), {
    rawId: row.id, source: 'partner',
    type: amt >= 0 ? 'পার্টনার জমা' : 'পার্টনার উত্তোলন',
    title: `${amt >= 0 ? 'পার্টনার বিনিয়োগ' : 'পার্টনার উত্তোলন'} (${partner.name})`,
    amount: Math.abs(amt), isIncome: amt >= 0, rawDate: t, note: row.note,
  });
  notifyDemoStore();
  return row;
}
export function demoUpsertPartner(input: AnyRow, isDepot = false): AnyRow {
  const existing = input.id ? partners.find((p) => String(p.id) === String(input.id)) : undefined;
  if (existing) {
    const capitalDelta = money(input.initial_capital) - money(existing.initial_capital);
    Object.assign(existing, input, { id: existing.id, is_depot: input.is_depot ?? isDepot });
    if (capitalDelta !== 0) {
      pushCash(isDepot, {
        source: 'partner', type: capitalDelta > 0 ? 'পার্টনার জমা' : 'পার্টনার উত্তোলন',
        title: `পার্টনার মূলধন সমন্বয় (${existing.name})`,
        amount: Math.abs(capitalDelta), isIncome: capitalDelta > 0, note: 'প্রাথমিক মূলধন বদল',
      });
    }
    notifyDemoStore();
    return existing;
  }
  const row: AnyRow = { ...input, is_depot: input.is_depot ?? isDepot, id: input.id || nextId('partner') };
  partners.unshift(row);
  if (money(row.initial_capital) > 0) {
    pushCash(isDepot, {
      source: 'partner', type: 'পার্টনার জমা',
      title: `পার্টনার মূলধন জমা (${row.name})`,
      amount: money(row.initial_capital), isIncome: true, note: 'প্রাথমিক মূলধন',
    });
  }
  notifyDemoStore();
  return row;
}
export function demoDeletePartner(partnerId: string): void {
  const idx = partners.findIndex((p) => String(p.id) === String(partnerId));
  if (idx >= 0) partners.splice(idx, 1);
  for (let i = partnerTxs.length - 1; i >= 0; i -= 1) {
    if (String(partnerTxs[i].partner_id) === String(partnerId)) partnerTxs.splice(i, 1);
  }
  notifyDemoStore();
}

// ---- বাকি আদায় / পরিশোধ / ম্যানুয়াল বাকি -----------------------------------
// খাতা/কোম্পানি পেজ (অন্য worker) এই API দিয়ে লিখলে বাকি, ক্যাশবক্স ও
// ড্যাশবোর্ড একসাথে বদলাবে। কোম্পানি পেমেন্ট ক্যাশবক্সে যায় না
// (হযরতের সিদ্ধান্ত — CashboxPage-এর মন্তব্য দেখুন)।
export type DemoPartyKind = 'customer' | 'dealer' | 'supplier' | 'company';
function partyRow(kind: DemoPartyKind, id: string): AnyRow | undefined {
  if (kind === 'customer') return customers.find((c) => String(c.id) === String(id));
  if (kind === 'supplier') return suppliers.find((s) => String(s.id) === String(id));
  if (kind === 'company') return companiesList.find((c) => String(c.id) === String(id));
  return depotDealers.find((d) => String(d.id) === String(id));
}
function reduceLedgerDue(rows: AnyRow[], key: string, id: string, amount: number): number {
  let left = amount;
  [...rows].reverse().forEach((r) => {
    if (left <= 0 || String(r[key] || '') !== String(id)) return;
    const cut = Math.min(left, money(r.due_amount));
    if (cut > 0) {
      r.due_amount = money(r.due_amount) - cut;
      r.paid_amount = money(r.paid_amount) + cut;
      left -= cut;
    }
  });
  return amount - left;
}
// ম্যানুয়াল বাকি (বাকির খাতা থেকে যোগ করা) — বিক্রি/ক্রয়ের দলিলে নেই
// বলে ড্যাশবোর্ডের বাকি মোটে আলাদা করে ধরা হয়; আদায়/পরিশোধে দলিলের
// বাকির পর বাকি অংশ এখান থেকে কমে, যাতে মোট = পার্টির due_balance থাকে।
export const demoManualDues: AnyRow[] = [];
function reduceManualDue(kind: DemoPartyKind, partyId: string, amount: number): void {
  let left = amount;
  [...demoManualDues].reverse().forEach((r) => {
    if (left <= 0 || r.kind !== kind || String(r.party_id) !== String(partyId)) return;
    const cut = Math.min(left, money(r.due_amount));
    if (cut > 0) { r.due_amount = money(r.due_amount) - cut; left -= cut; }
  });
}
export function demoCollectOrPayDue(input: {
  kind: DemoPartyKind; partyId: string; amount: number; isDepot?: boolean; note?: string; entryDate?: string; officerId?: string;
}): void {
  const party = partyRow(input.kind, input.partyId);
  if (!party) throw new Error('পার্টি পাওয়া যায়নি।');
  const amt = money(input.amount);
  if (amt <= 0) throw new Error('সঠিক টাকার পরিমাণ দিন।');
  const receivable = input.kind === 'customer' || input.kind === 'dealer';
  if (input.kind === 'dealer') adjustDealerDue(input.partyId, -amt);
  else party.due_balance = signedMoney(party.due_balance) - amt;
  let appliedToDocs = 0;
  if (input.kind === 'customer') appliedToDocs = reduceLedgerDue(demoSales, 'customer_id', input.partyId, amt);
  if (input.kind === 'dealer') appliedToDocs = reduceLedgerDue(demoSales, 'dealer_id', input.partyId, amt);
  if (input.kind === 'supplier') appliedToDocs = reduceLedgerDue(demoPurchases, 'supplier_id', input.partyId, amt);
  if (input.kind === 'company') appliedToDocs = reduceLedgerDue(demoPurchases, 'company_id', input.partyId, amt);
  if (amt > appliedToDocs) reduceManualDue(input.kind, input.partyId, amt - appliedToDocs);
  if (input.kind === 'dealer') {
    demoDealerLedger.unshift({
      id: nextId('dl'), dealer_id: input.partyId, entry_type: 'payment', quantity: 0,
      officer_id: input.officerId || null,
      total_amount: amt, paid_amount: 0, notes: input.note || 'বাকি আদায়',
      entry_date: input.entryDate || dayStrOf(Date.now()), rawDate: Date.now(),
    });
  }
  if (input.kind !== 'company') {
    pushCash(Boolean(input.isDepot) || input.kind === 'dealer', {
      source: 'due', type: receivable ? 'বাকি আদায়' : 'বাকি পরিশোধ',
      title: `${receivable ? 'বাকি আদায়' : 'বাকি পরিশোধ'} (${party.name})`,
      amount: amt, isIncome: receivable, note: input.note || '',
    });
  } else {
    // কোম্পানি পেমেন্টের ledger row এখানেই বসে — কোম্পানি প্রোফাইল/
    // বাকির খাতা যেখান থেকেই পেমেন্ট হোক, পাওনা-নিটের হিসাব এক থাকে।
    demoCompanyLedger.unshift({
      id: nextId('cl'), company_id: input.partyId, entry_type: 'payment', category: 'payment',
      quantity: 0, amount: amt, notes: input.note || 'কোম্পানিকে পেমেন্ট',
      entry_date: input.entryDate || dayStrOf(Date.now()), rawDate: Date.now(),
    });
    pushActivity(demoCompanyActivities as AnyRow[], 'লেনদেন', amt, `কোম্পানিকে পেমেন্ট (${party.name})`);
  }
  if (input.kind === 'supplier') {
    pushActivity(demoSupplierActivities as AnyRow[], 'পেমেন্ট', amt, input.note || `সাপ্লায়ার পেমেন্ট (${party.name})`);
  }
  notifyDemoStore();
}
export function demoAddManualDue(input: {
  kind: DemoPartyKind; partyId?: string; name?: string; phone?: string; amount: number; note?: string; isDepot?: boolean;
}): AnyRow {
  const amt = money(input.amount);
  let party = input.partyId ? partyRow(input.kind, input.partyId) : undefined;
  if (!party && input.name) {
    if (input.kind === 'customer') party = demoFindOrCreateCustomer(input.name, input.phone || '');
    else if (input.kind === 'supplier') party = demoFindOrCreateSupplier(input.name, input.phone || '', '', Boolean(input.isDepot));
    else if (input.kind === 'dealer') { party = { id: nextId('dealer'), is_depot: true, name: input.name, phone: input.phone || '', area: '', due_balance: 0, previous_due: 0, image_url: '', documents: [] }; depotDealers.unshift(party); }
  }
  if (!party) throw new Error('পার্টি সিলেক্ট করুন অথবা নাম লিখুন।');
  if (amt <= 0) throw new Error('সঠিক টাকার পরিমাণ দিন।');
  if (input.kind === 'dealer') adjustDealerDue(String(party.id), amt);
  else party.due_balance = signedMoney(party.due_balance) + amt;
  demoManualDues.unshift({
    id: nextId('mdue'), is_depot: Boolean(input.isDepot) || input.kind === 'dealer' || input.kind === 'company', kind: input.kind, party_id: String(party.id),
    amount: amt, due_amount: amt, note: input.note || 'ম্যানুয়াল বাকি',
    entry_date: dayStrOf(Date.now()), rawDate: Date.now(),
  });
  notifyDemoStore();
  return party;
}


// ---- কোম্পানি/সাপ্লায়ার/ডিলার/ডিপো পেজের store লেখা ---------------------
// DepotCompanyPage/DepotDealerPage ডেমোতে পেজ-লোকাল ledger/তালিকা না
// রেখে এই function-গুলো দিয়ে store-এ লেখে — পেজ বদলে এলেও হিসাব থাকে,
// ড্যাশবোর্ড/খাতার সঙ্গে মেলে।
export function demoDepotProductRows(): AnyRow[] {
  return products.filter((p) => p.is_depot).map((p) => ({
    id: String(p.id), name: p.name,
    category_id: '', company_id: String(companiesList.find((c) => c.is_depot && c.name === p.company)?.id || ''),
    categories: { name: p.category || '' }, companies: { name: p.company || '' },
    stock_quantity: 0, depot_stock_quantity: Number(p.stock) || 0,
    purchase_price: money(p.purchasePrice), sale_price: money(p.salePrice),
    image_url: p.image_url || '',
  }));
}
export function demoCompanyStockValue(companyName: string): number {
  const key = String(companyName || '').trim().toLowerCase();
  return products.filter((p) => p.is_depot && String(p.company || '').trim().toLowerCase() === key)
    .reduce((a, p) => a + (Number(p.stock) || 0) * money(p.purchasePrice), 0);
}
export function demoCompanyLedgerRows(companyId: string): AnyRow[] {
  // store-এ নতুন এন্ট্রি সামনে বসে (unshift) — সেই ক্রমই নতুন→পুরনো।
  return demoCompanyLedger.filter((r) => String(r.company_id) === String(companyId) && !r.deleted_at);
}
export function demoAddCompanyLedgerRows(rows: AnyRow[]): { added: AnyRow[]; skipped: AnyRow[] } {
  const added: AnyRow[] = [];
  const skipped: AnyRow[] = [];
  [...rows].reverse().forEach((row) => {
    // মাসিক ফি: একই কোম্পানি+খাত+মাস দুইবার বসবে না (store-স্তরেই গার্ড)।
    if (row.period_key && demoCompanyLedger.some((r) =>
      String(r.company_id) === String(row.company_id)
      && (r.category || r.entry_type) === (row.category || row.entry_type)
      && r.period_key === row.period_key)) {
      skipped.push(row);
      return;
    }
    const entry: AnyRow = {
      id: row.id || nextId('cl'), rawDate: row.rawDate || Date.now(),
      entry_date: row.entry_date || dayStrOf(Date.now()), ...row,
    };
    demoCompanyLedger.unshift(entry);
    added.push(entry);
  });
  if (added.length > 0) notifyDemoStore();
  return { added, skipped };
}
export function demoRecordCompanyAction(input: {
  companyId: string;
  type: 'direct_delivery' | 'damage_return' | 'payment' | 'commission';
  lines?: { productId: string; name: string; quantity: number; rate: number; total: number }[];
  dealerId?: string; destinationLabel?: string;
  amount?: number; quantity?: number; rate?: number;
  notes?: string; paymentMethod?: string; entryDate?: string;
}): { newDue: number } {
  const company = companiesList.find((c) => String(c.id) === String(input.companyId));
  if (!company) throw new Error('কোম্পানি পাওয়া যায়নি।');
  const today = input.entryDate || dayStrOf(Date.now());
  if (input.type === 'payment') {
    // ledger row + বাকি কমা demoCollectOrPayDue-তেই (একটাই পথ)।
    demoCollectOrPayDue({
      kind: 'company', partyId: String(company.id), amount: money(input.amount), isDepot: true,
      note: input.notes || 'কোম্পানিকে পেমেন্ট', entryDate: today,
    });
    return { newDue: signedMoney(company.due_balance) };
  }
  if (input.type === 'commission') {
    const qty = Math.round((Number(input.quantity) || 0) * 1000) / 1000;
    demoAddCompanyLedgerRows([{
      company_id: String(company.id), dealer_id: null, product_id: null,
      entry_type: 'commission', category: 'ton_commission',
      quantity: qty, amount: money(input.amount),
      notes: input.notes || `টন কমিশন: ${qty} টন × ৳${money(input.rate)}/টন`,
      entry_date: today,
    }]);
    return { newDue: signedMoney(company.due_balance) };
  }
  const lines = input.lines || [];
  if (lines.length === 0) throw new Error('অন্তত একটি পণ্য যোগ করুন।');
  assertStock(lines.map((l) => ({ id: l.productId, quantity: l.quantity })));
  const total = lines.reduce((a, l) => a + money(l.total), 0);
  const dealer = input.type === 'direct_delivery' && input.dealerId
    ? depotDealers.find((d) => String(d.id) === String(input.dealerId)) : undefined;
  if (input.type === 'direct_delivery' && input.dealerId && !dealer) {
    throw new Error('ডিলার পাওয়া যায়নি।');
  }
  lines.forEach((l) => adjustStock(l.productId, -l.quantity));
  demoAddCompanyLedgerRows(lines.map((l) => ({
    company_id: String(company.id),
    dealer_id: dealer ? String(dealer.id) : null,
    product_id: l.productId,
    entry_type: input.type, category: input.type,
    return_source: input.type === 'damage_return' ? 'depot' : null,
    quantity: l.quantity, amount: money(l.total),
    notes: [input.destinationLabel, `পণ্য: ${l.name}`, `পরিমাণ: ${l.quantity} × ৳${l.rate}`, input.notes]
      .filter(Boolean).join(' | '),
    entry_date: today,
  })));
  if (dealer) {
    adjustDealerDue(String(dealer.id), total);
    lines.forEach((l) => demoDealerLedger.unshift({
      id: nextId('dl'), dealer_id: String(dealer.id), product_id: l.productId,
      entry_type: 'transfer', is_damaged: false, quantity: l.quantity,
      total_amount: money(l.total), paid_amount: 0,
      notes: `কোম্পানি থেকে সরাসরি ডেলিভারি (${company.name}) | পণ্য: ${l.name} | পরিমাণ: ${l.quantity} × ৳${l.rate}`,
      entry_date: today, rawDate: Date.now(),
    }));
    notifyDemoStore();
  }
  return { newDue: signedMoney(company.due_balance) };
}
export function demoUpsertCompany(input: AnyRow): AnyRow {
  const existing = input.id ? companiesList.find((c) => String(c.id) === String(input.id)) : undefined;
  if (existing) { Object.assign(existing, input, { id: existing.id, is_depot: input.is_depot ?? existing.is_depot ?? demoIsDepotMode() }); notifyDemoStore(); return existing; }
  const row: AnyRow = { ...input, is_depot: input.is_depot ?? demoIsDepotMode(), id: input.id || nextId('comp') };
  companiesList.unshift(row);
  notifyDemoStore();
  return row;
}
export function demoDeleteCompany(companyId: string): void {
  const idx = companiesList.findIndex((c) => String(c.id) === String(companyId));
  if (idx >= 0) companiesList.splice(idx, 1);
  for (let i = demoCompanyLedger.length - 1; i >= 0; i -= 1) {
    if (String(demoCompanyLedger[i].company_id) === String(companyId)) demoCompanyLedger.splice(i, 1);
  }
  notifyDemoStore();
}
export function demoUpsertSupplier(input: AnyRow): AnyRow {
  const existing = input.id ? suppliers.find((x) => String(x.id) === String(input.id)) : undefined;
  if (existing) { Object.assign(existing, input, { id: existing.id, is_depot: input.is_depot ?? existing.is_depot ?? demoIsDepotMode() }); notifyDemoStore(); return existing; }
  const row: AnyRow = { ...input, is_depot: input.is_depot ?? demoIsDepotMode(), id: input.id || nextId('sup') };
  suppliers.unshift(row);
  notifyDemoStore();
  return row;
}
export function demoDeleteSupplier(supplierId: string): void {
  const idx = suppliers.findIndex((x) => String(x.id) === String(supplierId));
  if (idx >= 0) suppliers.splice(idx, 1);
  notifyDemoStore();
}
export function demoSupplierPurchases(supplierId: string): AnyRow[] {
  return demoPurchases
    .filter((p) => String(p.supplier_id || '') === String(supplierId))
    .sort((a, b) => (a.rawDate || 0) - (b.rawDate || 0));
}
export function demoDealerLedgerRows(dealerId: string): AnyRow[] {
  return demoDealerLedger.filter((r) => String(r.dealer_id) === String(dealerId) && !r.deleted_at);
}
export function demoRecordDealerLedgerAction(input: {
  dealerId: string;
  entryType: 'transfer' | 'return' | 'adjustment';
  productId?: string; quantity?: number; totalAmount: number; paidAmount?: number;
  isDamaged?: boolean; notes?: string;
}): { newDue: number } {
  const dealer = depotDealers.find((d) => String(d.id) === String(input.dealerId));
  if (!dealer) throw new Error('ডিলার পাওয়া যায়নি।');
  const qty = Math.max(0, Math.round(Number(input.quantity) || 0));
  const total = input.entryType === 'adjustment' ? signedMoney(input.totalAmount) : money(input.totalAmount);
  const paid = input.entryType === 'transfer' ? money(input.paidAmount) : 0;
  if (input.entryType === 'transfer') {
    if (input.productId) {
      assertStock([{ id: input.productId, quantity: qty }]);
      adjustStock(input.productId, -qty);
    }
    adjustDealerDue(String(dealer.id), total - paid);
    if (paid > 0) {
      pushCash(true, {
        source: 'dealer', type: 'ডিলার জমা', title: `ডিলার ট্রান্সফার (${dealer.name})`,
        amount: paid, isIncome: true, note: input.notes || '',
      });
    }
  } else if (input.entryType === 'return') {
    if (input.productId && qty > 0 && !input.isDamaged) adjustStock(input.productId, qty);
    adjustDealerDue(String(dealer.id), -total);
  } else {
    adjustDealerDue(String(dealer.id), total);
  }
  demoDealerLedger.unshift({
    id: nextId('dl'), dealer_id: String(dealer.id), product_id: input.productId || null,
    entry_type: input.entryType,
    is_damaged: input.entryType === 'return' ? Boolean(input.isDamaged) : false,
    quantity: qty, total_amount: total, paid_amount: paid,
    notes: input.notes || '', entry_date: dayStrOf(Date.now()), rawDate: Date.now(),
  });
  notifyDemoStore();
  return { newDue: signedMoney(dealer.due_balance) };
}
export function demoUpsertDealer(input: AnyRow): AnyRow {
  const existing = input.id ? depotDealers.find((d) => String(d.id) === String(input.id)) : undefined;
  if (existing) {
    Object.assign(existing, input, { id: existing.id, is_depot: true });
    notifyDemoStore();
    return existing;
  }
  const row: AnyRow = { ...input, is_depot: true, id: input.id || nextId('dealer') };
  depotDealers.unshift(row);
  notifyDemoStore();
  return row;
}
export function demoDeleteDealer(dealerId: string): void {
  const idx = depotDealers.findIndex((d) => String(d.id) === String(dealerId));
  if (idx >= 0) depotDealers.splice(idx, 1);
  notifyDemoStore();
}
export function demoUpsertDepot(input: AnyRow): AnyRow {
  const depots = demoDepots as AnyRow[];
  const existing = input.id ? depots.find((d) => String(d.id) === String(input.id)) : undefined;
  if (existing) { Object.assign(existing, input, { id: existing.id }); notifyDemoStore(); return existing; }
  const row: AnyRow = { ...input, id: input.id || nextId('depot') };
  depots.unshift(row);
  notifyDemoStore();
  return row;
}
export function demoDeleteDepot(depotId: string): void {
  const depots = demoDepots as AnyRow[];
  const idx = depots.findIndex((d) => String(d.id) === String(depotId));
  if (idx >= 0) depots.splice(idx, 1);
  notifyDemoStore();
}

// ---- derived হিসাব (ড্যাশবোর্ড/রিপোর্ট/legacy aggregate) -------------------
const sumRows = (rows: AnyRow[], field: string): number =>
  rows.reduce((a, r) => a + money(r[field]), 0);
const shopSales = (): AnyRow[] => demoSales.filter((s) => !s.is_depot && !s.deleted_at);
const depotSales = (): AnyRow[] => demoSales.filter((s) => s.is_depot && !s.deleted_at);
const shopPurchases = (): AnyRow[] => demoPurchases.filter((p) => !p.is_depot && !p.deleted_at);
const depotPurchases = (): AnyRow[] => demoPurchases.filter((p) => p.is_depot && !p.deleted_at);
export function demoStockValue(isDepot: boolean = demoIsDepotMode()): number {
  return products.filter((p) => Boolean(p.is_depot) === isDepot)
    .reduce((a, p) => a + (Number(p.stock) || 0) * money(p.purchasePrice), 0);
}
export function demoBusinessProfitNow(isDepot?: boolean): number {
  // পার্টনার পেজের সংজ্ঞা — লাভের একটাই সূত্র: Σ(বিক্রিমূল্য − কেনা
  // দাম) − খরচ। Hazrat-এর সিদ্ধান্ত (2026-12-20): ডিপো ও দোকানের লাভ
  // আলাদা — isDepot দিলে শুধু ওই মোডের লাভ (ডিপোতে ডিলারে পাঠানোর
  // marginসহ, কোম্পানি সরাসরি পাঠালে লাভ নয়; দোকানে শুধু দোকানের
  // বিক্রি/খরচ)। isDepot না দিলে পুরনো মিলিত মোট (legacy aggregate)।
  const priceMap = demoPriceMap();
  if (isDepot === undefined) {
    const margin = salesMarginOf(demoSales, priceMap).margin
      + dealerLedgerMarginOf(demoDealerLedger.filter((r) => !r.deleted_at), priceMap).margin;
    return profitOf(margin, sumRows(shopExpenses, 'amount') + sumRows(depotExpenses, 'amount'));
  }
  const margin = salesMarginOf(isDepot ? depotSales() : shopSales(), priceMap).margin
    + (isDepot
      ? dealerLedgerMarginOf(demoDealerLedger.filter((r) => !r.deleted_at), priceMap).margin
      : 0);
  return profitOf(margin, sumRows(isDepot ? depotExpenses : shopExpenses, 'amount'));
}
export function demoDashboardStatsFor(period: 'TODAY' | 'WEEK' | 'MONTH'): AnyRow {
  const { start, end } = periodBounds(period);
  const sales = shopSales().filter((s) => inRange(s.rawDate, start, end));
  const purchases = shopPurchases().filter((p) => inRange(p.rawDate, start, end));
  const expenses = shopExpenses.filter((e) => inRange(e.rawDate, start, end));
  // ম্যানুয়াল বাকিও মোটে ধরা হয় (দলিলের বাকির বাইরে) — নইলে বাকির
  // খাতায় যোগ করা বাকি ড্যাশবোর্ডে দেখা যেত না।
  const manualInRange = demoManualDues.filter((r) => !r.is_depot && inRange(r.rawDate, start, end));
  return {
    sales: sumRows(sales, 'total_amount'),
    expense: sumRows(expenses, 'amount'),
    // কার্ডের লেবেল অনুযায়ী: "দিয়েছি" = কাস্টমারকে দেওয়া বাকি,
    // "নিয়েছি" = সাপ্লায়ারের কাছ থেকে নেওয়া বাকি।
    due_received: sumRows(sales, 'due_amount')
      + sumRows(manualInRange.filter((r) => r.kind === 'customer'), 'due_amount'),
    due_given: sumRows(purchases, 'due_amount')
      + sumRows(manualInRange.filter((r) => r.kind === 'supplier'), 'due_amount'),
    unread_inbox: 2,
  };
}
export function demoShopReportRaw(): AnyRow {
  return {
    sales: shopSales(),
    purchases: shopPurchases(),
    expenses: shopExpenses.map((e) => ({ ...e, date: isoOf(e.rawDate) })),
    products: products.filter((p) => !p.is_depot).map((p) => ({
      id: String(p.id), name: p.name, stock_quantity: Number(p.stock) || 0,
      depot_stock_quantity: 0,
      purchase_price: money(p.purchasePrice), sale_price: money(p.salePrice),
      categories: { name: p.category }, companies: { name: p.company },
    })),
    customers: customers.filter((c) => !c.is_depot),
    suppliers: suppliers.filter((x) => !x.is_depot),
    partnerCapital: demoPartnerCapitalTotal(false),
    purchasePriceById: Object.fromEntries(demoPriceMap()),
    // ক্যাশবক্সের সারিই রিপোর্টের ক্যাশ — একই নিয়ম।
    cashRows: shopCashbox.map((c) => ({ date: isoOf(c.rawDate), amount: c.isIncome ? money(c.amount) : -money(c.amount) })),
  };
}
export function demoDepotReportFor(input: {
  start: number; end: number; companyName?: string; categoryName?: string;
}): AnyRow {
  const matchItems = (row: AnyRow): boolean => {
    const compOk = !input.companyName || input.companyName === 'All'
      || (row.items || []).some((i: AnyRow) => i.company === input.companyName);
    const catOk = !input.categoryName || input.categoryName === 'All'
      || (row.items || []).some((i: AnyRow) => i.category === input.categoryName);
    return compOk && catOk;
  };
  const sales = depotSales().filter((s) => inRange(s.rawDate, input.start, input.end) && matchItems(s));
  const purchases = depotPurchases().filter((p) => inRange(p.rawDate, input.start, input.end) && matchItems(p));
  const expenses = depotExpenses.filter((e) => inRange(e.rawDate, input.start, input.end));
  const transportInRows = depotCashbox.filter((c) => c.type === 'কোম্পানি গাড়ি ভাড়া' && inRange(c.rawDate, input.start, input.end));
  const transportOutRows = expenses.filter((e) => e.expense_type === 'পরিবহন খরচ');
  const totalSales = sumRows(sales, 'total_amount');
  const totalPurchases = sumRows(purchases, 'total_amount');
  const totalExpenses = sumRows(expenses, 'amount');
  // লাভের একটাই সূত্র: ডিপো বিক্রির margin + ডিলারে পাঠানোর margin
  // − রিটার্ন margin − খরচ। কোম্পানি/ক্যাটাগরি ফিল্টারে ledger লাইন
  // পণ্যের কোম্পানি/ক্যাটাগরি দিয়ে মেলানো হয় (রিয়েলের একই নিয়ম)।
  const priceMap = demoPriceMap();
  const salesMargin = salesMarginOf(sales, priceMap);
  const ledgerRows = demoDealerLedger.filter((r) => {
    if (r.deleted_at) return false;
    if (!inRange(r.rawDate, input.start, input.end)) return false;
    if ((!input.companyName || input.companyName === 'All')
      && (!input.categoryName || input.categoryName === 'All')) return true;
    const p = r.product_id ? demoProductById(r.product_id) : undefined;
    if (!p) return false;
    const compOk = !input.companyName || input.companyName === 'All' || p.company === input.companyName;
    const catOk = !input.categoryName || input.categoryName === 'All' || p.category === input.categoryName;
    return compOk && catOk;
  });
  const ledgerMargin = dealerLedgerMarginOf(ledgerRows, priceMap);
  const totalProfit = profitOf(salesMargin.margin + ledgerMargin.margin, totalExpenses);
  const transportIn = sumRows(transportInRows, 'amount');
  const transportOut = sumRows(transportOutRows, 'amount');
  const detailRow = (r: AnyRow, party: string): AnyRow => ({
    id: r.id, receipt_no: r.receipt_no, challan_no: r.challan_no,
    date: fmtDay(r.rawDate), sale_date: r.sale_date, purchase_date: r.purchase_date,
    amount: money(r.total_amount), total_amount: money(r.total_amount),
    party, note: r.note || '', customers: r.customers, suppliers: r.suppliers,
  });
  return {
    data: {
      // মোট বিক্রি = ডিপো বিক্রি + ডিলারে পাঠানো — ড্যাশবোর্ড/রিয়েল রিপোর্টের একই সংজ্ঞা।
      totalSales: totalSales + ledgerMargin.dispatchValue, totalPurchases, totalExpenses,
      totalInvestment: demoPartnerCapitalTotal(true),
      transportIn, transportOut, transportSurplus: transportIn - transportOut,
      totalProfit,
      profitBreakdown: {
        salesMargin: salesMargin.margin,
        dispatchMargin: ledgerMargin.dispatchMargin,
        returnMargin: ledgerMargin.returnMargin,
        dispatchValue: ledgerMargin.dispatchValue,
        returnValue: ledgerMargin.returnValue,
        discount: salesMargin.discount,
        missingCostLines: salesMargin.missingCostLines + ledgerMargin.missingCostLines,
        noItemSales: salesMargin.noItemSales,
      },
      // পার্টনারদের মোট লাভ = নিট লাভ × মোট শেয়ার% (আগে অর্ধেক ধরা হতো,
      // শেয়ার ৬০/৪০ হলেও)। শেয়ার সেট না থাকলে পুরো লাভই পার্টনারদের।
      partnerProfit: Math.round(totalProfit
        * (partners.filter((p) => p.is_depot !== false).reduce((a, p) => a + (Number(p.share_percentage) || 0), 0) > 0
          ? Math.min(100, partners.filter((p) => p.is_depot !== false).reduce((a, p) => a + (Number(p.share_percentage) || 0), 0)) / 100
          : 1)),
    },
    details: {
      sales: sales.map((s) => detailRow(s, s.party_name)),
      purchases: purchases.map((p) => detailRow(p, p.party_name)),
      expenses: expenses.map((e) => ({
        id: e.id, type: e.expense_type, expense_type: e.expense_type,
        date: fmtDay(e.rawDate), amount: money(e.amount), note: e.note || '',
        for_whom: e.for_whom, employee_name: e.employee_name,
      })),
      transport: [
        ...transportInRows.map((c) => ({ id: c.id, challan_no: '', date: fmtDay(c.rawDate), amount: money(c.amount), party: 'কোম্পানি (উদ্বৃত্ত)', title: `${c.title} (প্রাপ্ত)`, note: c.note || '' })),
        ...transportOutRows.map((e) => ({ id: e.id, challan_no: '', date: fmtDay(e.rawDate), amount: -money(e.amount), party: 'পরিবহন খরচ', title: `${e.expense_type} (খরচ)`, note: e.note || '' })),
      ].sort((a, b) => String(b.date).localeCompare(String(a.date))),
      investment: partners.filter((p) => p.is_depot !== false).map((p) => ({
        id: p.id, name: p.name,
        initial_capital: money(p.initial_capital)
          + partnerTxs.filter((t) => String(t.partner_id) === String(p.id) && Number(t.amount) > 0)
            .reduce((a, t) => a + money(t.amount), 0),
      })),
    },
    recent: [
      ...sales.slice(0, 3).map((s) => ({ ...detailRow(s, s.party_name), type: 'sale', title: s.receipt_no || 'ডিপো বিক্রি', date: s.sale_date })),
      ...purchases.slice(0, 2).map((p) => ({ ...detailRow(p, p.party_name), type: 'purchase', title: p.challan_no || 'ডিপো ক্রয়', date: p.purchase_date })),
      ...expenses.slice(0, 3).map((e) => ({ id: e.id, type: 'expense', title: e.expense_type, date: isoOf(e.rawDate), amount: money(e.amount), note: e.note || '' })),
    ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()).slice(0, 6),
  };
}

function replaceArrayContents(target: AnyRow[], rows: AnyRow[]): void {
  target.length = 0;
  target.push(...rows);
}
function syncDemoDerived(): void {
  // ড্যাশবোর্ড (দোকান)
  (['TODAY', 'WEEK', 'MONTH'] as const).forEach((period) => {
    Object.assign((demoDashboardStats as AnyRow)[period], demoDashboardStatsFor(period));
  });
  // ডিপো ড্যাশবোর্ড / কোম্পানি পেজের aggregate
  const today = periodBounds('TODAY');
  const depotStats = demoDepotStats as AnyRow;
  depotStats.stockValue = demoStockValue(true);
  depotStats.marketDue = depotDealers.reduce((a, d) => a + Math.max(0, signedMoney(d.due_balance)), 0);
  depotStats.companyPayable = companiesList.filter((c) => c.is_depot).reduce((a, c) => a + Math.max(0, signedMoney(c.due_balance)), 0);
  // ডিপো ড্যাশবোর্ডের বিক্রির অঙ্কে ডিলারে পাঠানোও যোগ হয় (কোম্পানি
  // সরাসরি ডেলিভারি ও ডিপো বিক্রির ledger row বাদে) — রিয়েলের একই নিয়ম।
  depotStats.todaySale = sumRows(depotSales().filter((s) => inRange(s.rawDate, today.start, today.end)), 'total_amount')
    + dealerDispatchValueOf(demoDealerLedger.filter((r) => !r.deleted_at && inRange(r.rawDate, today.start, today.end)));
  depotStats.todayExpense = sumRows(depotExpenses.filter((e) => inRange(e.rawDate, today.start, today.end)), 'amount');
  const companyStats = demoCompanyStats as AnyRow;
  companyStats.currentStockValue = demoStockValue(true);
  companyStats.companyPayable = depotStats.companyPayable;
  const supplierStats = demoSupplierStats as AnyRow;
  supplierStats.totalDue = suppliers.filter((x) => !x.is_depot).reduce((a, s) => a + Math.max(0, signedMoney(s.due_balance)), 0);
  supplierStats.totalPurchased = sumRows(shopPurchases(), 'total_amount');
  // দোকান রিপোর্ট aggregate (সর্বমোট)
  const report = demoReportData as AnyRow;
  report.cashBalance = demoCashBalance(false);
  report.totalInvestment = demoPartnerCapitalTotal(false);
  report.totalPurchase = sumRows(shopPurchases(), 'total_amount');
  report.totalSales = sumRows(shopSales(), 'total_amount');
  report.totalExpense = sumRows(shopExpenses, 'amount');
  // দোকান লাভ: বিক্রিমূল্য − কেনা দাম − খরচ (ডিলারে পাঠানো ডিপোর হিসাব)।
  report.totalProfit = profitOf(salesMarginOf(shopSales(), demoPriceMap()).margin, report.totalExpense);
  report.stockValue = demoStockValue(false);
  report.customerDue = customers.filter((c) => !c.is_depot).reduce((a, c) => a + Math.max(0, signedMoney(c.due_balance)), 0);
  report.supplierDue = supplierStats.totalDue;
  // রিপোর্ট raw (legacy reader-দের জন্য একই আকারে)
  const raw = demoShopReportRaw();
  const rawTarget = demoReportRawData as AnyRow;
  replaceArrayContents(rawTarget.sales, raw.sales);
  replaceArrayContents(rawTarget.purchases, raw.purchases);
  replaceArrayContents(rawTarget.expenses, raw.expenses);
  replaceArrayContents(rawTarget.products, raw.products);
  replaceArrayContents(rawTarget.customers, raw.customers);
  replaceArrayContents(rawTarget.suppliers, raw.suppliers);
  rawTarget.partnerCapital = raw.partnerCapital;
  rawTarget.purchasePriceById = raw.purchasePriceById;
  // ডিপো রিপোর্ট aggregate (চলতি মাস) + বিস্তারিত (সর্বমোট তালিকা)
  const month = periodBounds('MONTH');
  const depotMonth = demoDepotReportFor({ start: month.start, end: month.end });
  Object.assign(demoDepotReportData as AnyRow, depotMonth.data);
  const depotAll = demoDepotReportFor({ start: 0, end: Date.now() + DAY_MS });
  const details = demoDepotReportDetails as AnyRow;
  replaceArrayContents(details.sales, depotAll.details.sales);
  replaceArrayContents(details.purchases, depotAll.details.purchases);
  replaceArrayContents(details.expenses, depotAll.details.expenses);
  replaceArrayContents(details.transport, depotAll.details.transport);
  replaceArrayContents(details.profit, [{
    id: 'pr1', month: 'চলতি মাস', date: fmtDay(Date.now()),
    amount: depotMonth.data.totalProfit, note: 'মোট লাভ (বিক্রিমূল্য − কেনা দাম − খরচ)',
  }]);
  // পার্টনারভিত্তিক লাভ share_percentage অনুযায়ী — partnerProfit
  // (মোট) ও এই ভাঙনের যোগফল একই ভিত্তিতে মেলে।
  replaceArrayContents(details.partner_profit, partners.filter((p) => p.is_depot !== false).map((p) => {
    const sharePct = Number(p.share_percentage) || 0;
    return {
      id: `pp-${p.id}`, name: p.name, date: fmtDay(Date.now()),
      amount: Math.round(depotMonth.data.totalProfit * sharePct / 100),
      note: `${Math.round(sharePct)}% শেয়ার`,
    };
  }));
  demoBusinessProfit = demoBusinessProfitNow();
}
const DAY_MS = 86400000;

// ---- seed স্বাভাবিকীকরণ (একবার, মডিউল লোডে) -------------------------------
// খরচের তারিখ আপেক্ষিক করা হয় যাতে ড্যাশবোর্ড/রিপোর্টের "আজ/মাস"
// হিসাব seeded খরচ থেকেই আসে (আগে নভেম্বর ২০২৬-এ আটকে ছিল)।
function normalizeExpenseSeeds(rows: AnyRow[], plan: { days: number; amount?: number; reason?: string }[]): void {
  rows.forEach((row, idx) => {
    const p = plan[idx] || { days: idx + 1 };
    row.rawDate = atDaysAgo(p.days, 10 + idx);
    row.date = fmtDay(row.rawDate);
    if (p.amount !== undefined) row.amount = p.amount;
    if (p.reason) { row.reason = p.reason; row.expense_type = p.reason; }
  });
}
normalizeExpenseSeeds(shopExpenses, [
  { days: 4 },                       // গোডাউন ভাড়া ১৫০০০
  { days: 0, amount: 650 },          // আজ বিদ্যুৎ বিল
  { days: 6 },                       // লোডিং খরচ ৫০০০
]);
normalizeExpenseSeeds(depotExpenses, [
  { days: 4 },                                   // গোডাউন ভাড়া ১৫০০০
  { days: 6 },                                   // বিদ্যুৎ বিল ১২০০
  { days: 0, amount: 1200, reason: 'পরিবহন খরচ' }, // আজ গাড়ি ভাড়া
]);
depotExpenses[2].for_whom = 'ড্রাইভার';
depotExpenses[2].note = 'ডিলার ডেলিভারি ভাড়া';
// কাস্টমারের দুই তালিকা একই object reference — বাকি বদলালে দুটোতেই দেখা যায়।
customers.forEach((c) => {
  if (!c.address) c.address = c.id === 'c1' ? 'মিরপুর' : 'সাভার';
  if (!c.proprietor) c.proprietor = c.name;
  if (!c.market_name) c.market_name = `বাজার: ${c.address}`;
});
replaceArrayContents(demoCustomersDetailed as AnyRow[], [...customers]);
// বোনাস seed-এ entry_type/party_name স্পষ্ট (আগে পেজ index দিয়ে অনুমান করত)।
bonusEntries.forEach((e, idx) => {
  e.entry_type = 'inward';
  e.party_name = e.company_name || 'কোম্পানি';
  e.rawDate = atDaysAgo(idx === 0 ? 1 : 5);
  e.date = fmtDay(e.rawDate);
  (e.items || []).forEach((i: AnyRow) => {
    const p = products.find((x) => x.is_depot && x.name === i.product_name);
    if (p && !i.product_id) i.product_id = String(p.id);
  });
});
// ক্যাশবক্স seed ledger থেকে তৈরি — seeded বিক্রি/ক্রয়/খরচের নগদ অংশই
// ক্যাশবক্সে থাকে, তার ওপর পার্টনার মূলধনের প্রারম্ভিক জমা।
function seedCashbox(): void {
  shopCashbox.length = 0;
  depotCashbox.length = 0;
  // পার্টনার মূলধনের নগদ seed অঙ্ক থেকে হিসাব করে বসে: প্রারম্ভিক
  // মূলধন + জমা − উত্তোলন, মোড অনুযায়ী আলাদা ক্যাশবক্সে।
  // fix16: মূলধনের নগদ মোড অনুযায়ী — দোকানের পার্টনারের টাকা
  // দোকানের ক্যাশবক্সে, ডিপোর পার্টনারের টাকা ডিপোর ক্যাশবক্সে।
  const partnerNetFor = (isDepot: boolean): number => {
    const scoped = partners.filter((p) => (p.is_depot !== false) === isDepot);
    const ids = new Set(scoped.map((p) => String(p.id)));
    return scoped.reduce((a, p) => a + money(p.initial_capital), 0)
      + partnerTxs.filter((t) => ids.has(String(t.partner_id))).reduce((a, t) => a + signedMoney(t.amount), 0);
  };
  const shopCapital = partnerNetFor(false);
  const depotCapital = partnerNetFor(true);
  pushCash(false, {
    id: 'sc-capital', source: 'partner', type: 'পার্টনার জমা',
    title: 'পার্টনার মূলধন জমা', amount: Math.abs(shopCapital), isIncome: shopCapital >= 0,
    rawDate: atDaysAgo(12), note: 'দোকানের পার্টনার মূলধন + জমা − উত্তোলন (ডেমো)',
  });
  pushCash(true, {
    id: 'dc-capital', source: 'partner', type: 'পার্টনার জমা',
    title: 'পার্টনার মূলধন জমা', amount: Math.abs(depotCapital), isIncome: depotCapital >= 0,
    rawDate: atDaysAgo(12), note: 'ডিপোর পার্টনার মূলধন + জমা − উত্তোলন (ডেমো)',
  });
  [...demoSales].reverse().forEach((s) => {
    if (money(s.paid_amount) > 0) {
      pushCash(Boolean(s.is_depot), {
        id: `cash-${s.id}`, rawId: s.id, source: 'sale', type: 'নগদ বিক্রি',
        title: `${s.is_depot ? 'ডিপো বিক্রি' : 'বিক্রি'} #${s.receipt_no} (${s.party_name})`,
        amount: s.paid_amount, isIncome: true, rawDate: s.rawDate,
      });
    }
  });
  [...demoPurchases].reverse().forEach((p) => {
    if (money(p.paid_amount) > 0) {
      pushCash(Boolean(p.is_depot), {
        id: `cash-${p.id}`, rawId: p.id, source: 'purchase', type: 'নগদ ক্রয়',
        title: `ক্রয় #${p.challan_no} (${p.party_name})`,
        amount: p.paid_amount, isIncome: false, rawDate: p.rawDate,
      });
    }
  });
  [...shopExpenses].reverse().forEach((e) => pushCash(false, {
    id: `cash-${e.id}`, rawId: e.id, source: 'expense', type: 'খরচ', title: e.expense_type,
    amount: e.amount, isIncome: false, rawDate: e.rawDate, note: e.note || '',
  }));
  [...depotExpenses].reverse().forEach((e) => pushCash(true, {
    id: `cash-${e.id}`, rawId: e.id, source: 'expense',
    type: e.expense_type === 'পরিবহন খরচ' ? 'গাড়ি ভাড়া' : 'খরচ', title: e.expense_type,
    amount: e.amount, isIncome: false, rawDate: e.rawDate, note: e.note || '',
  }));
  pushCash(true, {
    id: 'dc-transport-in', source: 'manual', type: 'কোম্পানি গাড়ি ভাড়া',
    title: 'কোম্পানি থেকে প্রাপ্ত গাড়ি ভাড়া', amount: 2500, isIncome: true,
    rawDate: atDaysAgo(0, 12), note: 'নিউজা মাল পৌঁছানো বাবদ',
  });
  shopCashbox.sort((a, b) => b.rawDate - a.rawDate);
  depotCashbox.sort((a, b) => b.rawDate - a.rawDate);
}
seedCashbox();
syncDemoDerived();

// ---- ঋণ (নেওয়া/দেওয়া) -------------------------------------------------
// fix16: ঋণও মোড অনুযায়ী আলাদা — যে মোডে নেওয়া, সেই মোডের তালিকা ও ক্যাশবক্সেই থাকে।
export const demoLoans: AnyRow[] = [];
export const demoLoanPayments: AnyRow[] = [];

function loanCash(loan: AnyRow, amount: number, isIncome: boolean, title: string, dateStr: string, refId: string): void {
  const t = dateStr ? new Date(`${dateStr}T12:00:00`).getTime() : Date.now();
  pushCash(Boolean(loan.is_depot), {
    id: `loan-${refId}`, rawId: loan.id, source: 'loan',
    type: 'ঋণ', title, amount, isIncome, rawDate: t, note: loan.note || '',
  });
}
function removeLoanCash(refId: string): void {
  [shopCashbox, depotCashbox].forEach((arr) => {
    const i = arr.findIndex((c) => c.id === `loan-${refId}`);
    if (i >= 0) arr.splice(i, 1);
  });
}
export function demoAddLoan(input: AnyRow): AnyRow {
  const row: AnyRow = {
    id: nextId('loan'), is_depot: input.is_depot ?? demoIsDepotMode(), direction: input.direction, party_name: input.party_name,
    party_phone: input.party_phone || '', amount: money(input.amount),
    loan_date: input.loan_date, payment_method: input.payment_method || 'cash',
    note: input.note || '', deleted_at: null,
  };
  demoLoans.unshift(row);
  const taken = row.direction === 'taken';
  loanCash(row, row.amount, taken, taken ? `ঋণ নিয়েছি (${row.party_name})` : `ঋণ দিয়েছি (${row.party_name})`, row.loan_date, row.id);
  notifyDemoStore();
  return row;
}
export function demoAddLoanPayment(input: AnyRow): AnyRow {
  const loan = demoLoans.find((l) => String(l.id) === String(input.loan_id) && !l.deleted_at);
  if (!loan) throw new Error('ঋণটি পাওয়া যাচ্ছে না।');
  const paid = demoLoanPayments.filter((p) => String(p.loan_id) === String(loan.id) && !p.deleted_at)
    .reduce((a, p) => a + money(p.amount), 0);
  const amount = money(input.amount);
  if (amount <= 0) throw new Error('পরিমাণ দিন।');
  if (paid + amount > money(loan.amount)) throw new Error('বাকির বেশি পরিশোধ করা যাবে না।');
  const row: AnyRow = {
    id: nextId('loanpay'), is_depot: Boolean(loan.is_depot), loan_id: loan.id, amount,
    payment_date: input.payment_date, payment_method: input.payment_method || 'cash',
    note: input.note || '', deleted_at: null,
  };
  demoLoanPayments.unshift(row);
  const taken = loan.direction === 'taken';
  loanCash(loan, amount, !taken, taken ? `ঋণ পরিশোধ (${loan.party_name})` : `ঋণ ফেরত পেয়েছি (${loan.party_name})`, row.payment_date, row.id);
  notifyDemoStore();
  return row;
}
export function demoDeleteLoan(loanId: string): void {
  const loan = demoLoans.find((l) => String(l.id) === String(loanId));
  if (!loan || loan.deleted_at) return;
  loan.deleted_at = new Date().toISOString();
  removeLoanCash(loan.id);
  demoLoanPayments.filter((p) => String(p.loan_id) === String(loan.id) && !p.deleted_at)
    .forEach((p) => { p.deleted_at = loan.deleted_at; removeLoanCash(p.id); });
  demoDeletedItems.unshift({
    id: loan.id, is_depot: Boolean(loan.is_depot), type: 'Loan', name: `${loan.direction === 'taken' ? 'ঋণ নিয়েছি' : 'ঋণ দিয়েছি'} — ${loan.party_name}`,
    amount: money(loan.amount), deletedAt: loan.deleted_at,
  } as any);
  notifyDemoStore();
}
export function demoDeleteLoanPayment(paymentId: string): void {
  const p = demoLoanPayments.find((x) => String(x.id) === String(paymentId));
  if (!p || p.deleted_at) return;
  p.deleted_at = new Date().toISOString();
  removeLoanCash(p.id);
  const loan = demoLoans.find((l) => String(l.id) === String(p.loan_id));
  demoDeletedItems.unshift({
    id: p.id, is_depot: Boolean(p.is_depot), type: 'LoanPayment', name: `ঋণের কিস্তি — ${loan?.party_name || ''}`,
    amount: money(p.amount), deletedAt: p.deleted_at,
  } as any);
  notifyDemoStore();
}
// fix22 (২২): ক্যাশবক্স auto লাইনের ডেমো ডিলিট — মূল রেকর্ডও
// soft-delete হয়, শুধু ক্যাশ লাইন নয়।
export function demoDeleteExpenseLine(expenseId: string): void {
  const row = [...shopExpenses, ...depotExpenses].find((e) => String(e.id) === String(expenseId));
  if (!row || row.deleted_at) return; // আগেই বিনে/নেই — আটকানো নয়
  row.deleted_at = new Date().toISOString();
  [shopCashbox, depotCashbox].forEach((arr) => {
    const i = arr.findIndex((c) => String(c.rawId) === String(expenseId) && c.source === 'expense');
    if (i >= 0) arr.splice(i, 1);
  });
  demoDeletedItems.unshift({
    id: row.id, is_depot: Boolean(row.is_depot), type: 'Expense',
    name: String(row.expense_type || 'খরচ'), amount: money(row.amount), deletedAt: row.deleted_at,
  } as any);
  notifyDemoStore();
}
export function demoDeletePartnerTxLine(txId: string): void {
  const row = partnerTxs.find((t) => String(t.id) === String(txId));
  if (!row || row.deleted_at) return; // আগেই বিনে/নেই — আটকানো নয়
  row.deleted_at = new Date().toISOString();
  [shopCashbox, depotCashbox].forEach((arr) => {
    const i = arr.findIndex((c) => String(c.rawId) === String(txId) && c.source === 'partner');
    if (i >= 0) arr.splice(i, 1);
  });
  demoDeletedItems.unshift({
    id: row.id, is_depot: Boolean(row.is_depot), type: 'PartnerTx',
    name: String(row.note || 'পার্টনার লেনদেন'), amount: Math.abs(money(row.amount)), deletedAt: row.deleted_at,
  } as any);
  notifyDemoStore();
}
export function demoDeleteLoanCashLine(cashTxId: string): void {
  const refId = cashTxId.replace(/^loan-/, '');
  if (demoLoanPayments.some((x) => String(x.id) === refId && !x.deleted_at)) { demoDeleteLoanPayment(refId); return; }
  if (demoLoans.some((x) => String(x.id) === refId && !x.deleted_at)) { demoDeleteLoan(refId); return; }
  // আগেই মোছা/নেই — আটকানো নয়
}
export function demoRestoreLoan(loanId: string): void {
  const loan = demoLoans.find((l) => String(l.id) === String(loanId));
  if (!loan || !loan.deleted_at) return;
  const deletedAt = loan.deleted_at;
  loan.deleted_at = null;
  demoLoanPayments.filter((p) => String(p.loan_id) === String(loan.id) && p.deleted_at === deletedAt)
    .forEach((p) => { p.deleted_at = null; });
  const taken = loan.direction === 'taken';
  loanCash(loan, money(loan.amount), taken, taken ? `ঋণ নিয়েছি (${loan.party_name})` : `ঋণ দিয়েছি (${loan.party_name})`, loan.loan_date, loan.id);
  demoLoanPayments.filter((p) => String(p.loan_id) === String(loan.id) && !p.deleted_at)
    .forEach((p) => loanCash(loan, money(p.amount), !taken,
      taken ? `ঋণ পরিশোধ (${loan.party_name})` : `ঋণ ফেরত পেয়েছি (${loan.party_name})`, p.payment_date, p.id));
  const i = demoDeletedItems.findIndex((d: any) => String(d.id) === String(loan.id) && d.type === 'Loan');
  if (i >= 0) demoDeletedItems.splice(i, 1);
  notifyDemoStore();
}
export function demoRestoreLoanPayment(paymentId: string): void {
  const p = demoLoanPayments.find((x) => String(x.id) === String(paymentId));
  if (!p || !p.deleted_at) return;
  const loan = demoLoans.find((l) => String(l.id) === String(p.loan_id));
  // মূল ঋণ বিনে থাকলে সেটিও ফিরবে; ঋণই না থাকলে কিস্তি একাই ফিরবে।
  if (loan && loan.deleted_at) {
    loan.deleted_at = null;
    const li = demoDeletedItems.findIndex((d: any) => String(d.id) === String(loan.id) && d.type === 'Loan');
    if (li >= 0) demoDeletedItems.splice(li, 1);
    const loanTaken = loan.direction === 'taken';
    loanCash(loan, money(loan.amount), loanTaken,
      loanTaken ? `ঋণ নিয়েছি (${loan.party_name})` : `ঋণ দিয়েছি (${loan.party_name})`, loan.loan_date, loan.id);
  }
  p.deleted_at = null;
  if (loan) {
    const taken = loan.direction === 'taken';
    loanCash(loan, money(p.amount), !taken,
      taken ? `ঋণ পরিশোধ (${loan.party_name})` : `ঋণ ফেরত পেয়েছি (${loan.party_name})`, p.payment_date, p.id);
  }
  const i = demoDeletedItems.findIndex((d: any) => String(d.id) === String(p.id) && d.type === 'LoanPayment');
  if (i >= 0) demoDeletedItems.splice(i, 1);
  notifyDemoStore();
}

// ---- ট্রান্সফার / স্টাফ / রোল / অফিসার লেনদেন delete (ডেমো) ----
// রিয়েলের transferDelete.ts-এর একই নিয়ম ডেমো store-এ: মালিকের
// ডিলিট/পুনরুদ্ধার কোথাও আটকানো যাবে না — স্টক ঋণাত্মক হলেও,
// হিসাব উল্টে গেলেও, পণ্য/ডিলার/কোম্পানি না থাকলেও, আইটেম তালিকা
// না থাকলেও, সরাসরি ডেলিভারি/মাল গ্রহণ/বিক্রির লাইন হলেও ডিলিট
// হবে, রিসাইকেল বিনে যাবে, ফেরত আনা যাবে। যেখানে হিসাব উল্টানো
// যায় উল্টায়; পণ্য/পক্ষ না থাকলে সেই অংশ বাদ দিয়ে মূল এন্ট্রি
// soft-delete/restore হয়। সঙ্গী লাইন (কোম্পানি ↔ ডিলার, বিক্রির
// দলিল) মিললে একই অবস্থায় যায়, হিসাব একবারই উল্টায়।
const demoAdvanceNote = 'ট্রান্সফারে বেশি নগদ — অগ্রিম জমা';
function demoLedgerKind(row: AnyRow): string {
  const notes = String(row?.notes || '');
  if (row?.entry_type === 'transfer') {
    if (/^বিক্রি[\s(]/.test(notes)) return 'sale';
    if (notes.startsWith('কোম্পানি থেকে সরাসরি ডেলিভারি')) return 'direct';
    return 'transfer';
  }
  if (row?.entry_type === 'payment' && notes === demoAdvanceNote) return 'advance';
  if (row?.entry_type === 'payment') return 'payment';
  if (row?.entry_type === 'return') return 'return';
  if (row?.entry_type === 'adjustment') return 'adjustment';
  return 'other';
}
function removeDemoCashByRawId(rawId: string): void {
  const i = depotCashbox.findIndex((c) => String(c.rawId) === String(rawId));
  if (i >= 0) depotCashbox.splice(i, 1);
}
function demoDealerName(dealerId: string): string {
  return depotDealers.find((d) => String(d.id) === String(dealerId))?.name || 'ডিলার';
}
const demoNumEq = (a: any, b: any) => Math.abs(Number(a || 0) - Number(b || 0)) < 0.001;
// সঙ্গী প্রার্থী: বদলানো বাকি যেটি সেটি আগে; সবই কাঙ্ক্ষিত অবস্থায়
// থাকলে alreadyDesired (হিসাব আগেই উল্টানো — দ্বিগুণ নয়)।
function demoPickCompanion(
  candidates: AnyRow[], direction: 'delete' | 'restore',
): { row: AnyRow; alreadyDesired: boolean } | null {
  if (!candidates.length) return null;
  const needsChange = candidates.find((r) => direction === 'delete' ? !r.deleted_at : Boolean(r.deleted_at));
  if (needsChange) return { row: needsChange, alreadyDesired: false };
  return { row: candidates[0], alreadyDesired: true };
}
function demoDealerDueContribution(kind: string, row: AnyRow): number {
  return kind === 'advance' ? -money(row.total_amount)
    : kind === 'payment' || kind === 'return' ? -signedMoney(row.total_amount)
    : kind === 'adjustment' ? signedMoney(row.total_amount)
    : money(row.total_amount) - money(row.paid_amount);
}

export function demoTransferHistory(): AnyRow[] {
  const entries: AnyRow[] = [];
  demoDealerLedger.filter((r) => !r.deleted_at).forEach((r) => {
    const kind = demoLedgerKind(r);
    entries.push({
      kind: kind === 'advance' ? 'advance' : kind === 'direct' ? 'direct' : 'dealer',
      id: r.id, date: r.entry_date || '', rawDate: r.rawDate || 0,
      title: kind === 'advance'
        ? `${demoDealerName(r.dealer_id)} — বেশি নগদ অগ্রিম`
        : kind === 'direct' ? `${demoDealerName(r.dealer_id)} — কোম্পানি সরাসরি ডেলিভারি`
        : kind === 'sale' ? `${demoDealerName(r.dealer_id)} — বিক্রি`
        : kind === 'payment' ? `${demoDealerName(r.dealer_id)} — জমা`
        : `${demoDealerName(r.dealer_id)} — মাল ট্রান্সফার`,
      subtitle: String(r.notes || ''),
      total: money(r.total_amount),
      paid: kind === 'advance' ? money(r.total_amount) : money(r.paid_amount),
      // blockedReason আর বসে না — সব এন্ট্রিই মোছা যায়
    });
  });
  demoTransfers
    .filter((t) => t.kind === 'depot_transfer' && !t.deleted_at)
    .forEach((t) => entries.push({
      kind: 'depot_out', id: t.id, date: String(t.date || ''), rawDate: t.rawDate || 0,
      title: `${t.party_name || 'অন্য ডিপো'}-তে ডিপো ট্রান্সফার`,
      subtitle: t.itemNames || '', total: money(t.total_amount), paid: 0,
    }));
  return entries.sort((a, b) => b.rawDate - a.rawDate).slice(0, 50);
}

function applyDemoDealerLine(id: string, direction: 'delete' | 'restore'): void {
  const row = demoDealerLedger.find((r) => String(r.id) === String(id));
  if (!row) return; // মূল এন্ট্রিই নেই — আটকানোর কিছু নেই
  if (direction === 'delete' && row.deleted_at) return;
  if (direction === 'restore' && !row.deleted_at) return;
  const kind = demoLedgerKind(row);
  const qty = Math.max(0, Number(row.quantity || 0));
  const sign = direction === 'delete' ? 1 : -1;
  const now = new Date().toISOString();

  let companionAlready = false;
  const stockByProduct = new Map<string, number>();
  let saleRow: AnyRow | undefined;

  if (kind === 'direct' && row.dealer_id) {
    const companion = demoPickCompanion(demoCompanyLedger.filter((r) =>
      (r.category === 'direct_delivery' || r.entry_type === 'direct_delivery')
      && String(r.dealer_id) === String(row.dealer_id)
      && (!row.product_id || String(r.product_id) === String(row.product_id))
      && demoNumEq(r.quantity, row.quantity)
      && demoNumEq(r.amount, row.total_amount)), direction);
    if (companion?.alreadyDesired) companionAlready = true;
    else if (companion) companion.row.deleted_at = direction === 'delete' ? now : null;
  }
  if (kind === 'sale') {
    const receipt = String(row.notes || '').match(/^বিক্রি\s*\(([^)]+)\)/)?.[1]?.trim();
    const companion = receipt && receipt !== 'রিসিপ্ট'
      ? demoPickCompanion(demoSales.filter((s) => s.is_depot
        && String(s.receipt_no || '') === receipt
        && demoNumEq(s.total_amount, row.total_amount)
        && demoNumEq(s.paid_amount, row.paid_amount)
        && (!s.dealer_id || !row.dealer_id || String(s.dealer_id) === String(row.dealer_id))), direction)
      : null;
    if (companion?.alreadyDesired) {
      companionAlready = true;
    } else if (companion) {
      saleRow = companion.row;
      saleRow.deleted_at = direction === 'delete' ? now : null;
      (saleRow.items || []).forEach((i: AnyRow) => {
        if (!i.product_id) return;
        // seed বিক্রির আইটেমে দোকানের পণ্য-আইডি থাকতে পারে — ডিপো
        // বিক্রি হলে একই নামের ডিপো পণ্যের স্টকই উল্টাবে।
        let pid = String(i.product_id);
        const itemProduct = demoProductById(pid);
        if (itemProduct && !itemProduct.is_depot) {
          const depotTwin = products.find((p) => p.is_depot && p.name === itemProduct.name);
          if (depotTwin) pid = String(depotTwin.id);
        }
        stockByProduct.set(pid, (stockByProduct.get(pid) || 0) + sign * Number(i.quantity || 0));
      });
    }
  }
  if (!stockByProduct.size) {
    const deltaOnDelete = kind === 'transfer' || kind === 'direct' || kind === 'sale' ? qty
      : kind === 'return' && !row.is_damaged ? -qty : 0;
    if (deltaOnDelete && row.product_id) {
      stockByProduct.set(String(row.product_id), sign * deltaOnDelete);
    }
    // পণ্যের যোগসূত্র না থাকলে স্টকের অংশ বাদ — মূল লাইন তবু যাবে/ফিরবে
  }

  if (!companionAlready) {
    stockByProduct.forEach((delta, pid) => adjustStockAllowNegative(pid, delta));
    if (row.dealer_id) adjustDealerDue(String(row.dealer_id), -sign * demoDealerDueContribution(kind, row));
  }

  if (direction === 'delete') {
    removeDemoCashByRawId(row.id);
    if (saleRow) removeDemoCashByRawId(saleRow.id);
    row.deleted_at = now;
    demoDeletedItems.unshift({
      id: row.id, is_depot: true, type: 'DealerLedger',
      name: `${demoDealerName(row.dealer_id)} — ${kind === 'advance' ? 'বেশি নগদ অগ্রিম' : kind === 'sale' ? 'বিক্রি' : kind === 'direct' ? 'কোম্পানি সরাসরি ডেলিভারি' : 'মাল ট্রান্সফার'}`,
      amount: money(row.total_amount), deletedAt: row.deleted_at,
    } as any);
  } else {
    row.deleted_at = null;
    const cashAmt = kind === 'advance' || kind === 'payment' ? money(row.total_amount)
      : kind === 'transfer' || kind === 'sale' ? money(row.paid_amount) : 0;
    if (cashAmt > 0 && !companionAlready) {
      pushCash(true, {
        rawId: saleRow ? saleRow.id : row.id, source: saleRow ? 'sale' : 'dealer',
        type: saleRow ? 'নগদ বিক্রি' : 'ডিলার জমা',
        title: `ডিলার ট্রান্সফার (${demoDealerName(row.dealer_id)})`,
        amount: cashAmt, isIncome: true, note: '', rawDate: row.rawDate || Date.now(),
      });
    }
    const i = demoDeletedItems.findIndex((d: any) => String(d.id) === String(row.id) && d.type === 'DealerLedger');
    if (i >= 0) demoDeletedItems.splice(i, 1);
  }
  notifyDemoStore();
}
export function demoDeleteDealerTransferLine(id: string): void {
  applyDemoDealerLine(id, 'delete');
}
export function demoRestoreDealerTransferLine(id: string): void {
  applyDemoDealerLine(id, 'restore');
}

// কোম্পানি লেজার লাইন ডিলিট/restore (ডেমো) — আসল helper-এর একই
// নিয়ম: পাওনা খাত derived, পেমেন্টে বাকি উল্টে, ড্যামেজ ফেরত/
// সরাসরি ডেলিভারিতে স্টক (ও ডিলার বাকি) উল্টে, মাল গ্রহণে
// অগ্রিম+অতিরিক্ত বাকির অংশ উল্টে। কোনো ধরনই আটকানো নয়।
function demoGoodsReceiptDuePart(row: AnyRow): number {
  const notes = String(row?.notes || '');
  const num = (m: RegExpMatchArray | null) =>
    (m ? Math.round(Number(m[1].replace(/,/g, '')) || 0) : 0);
  return num(notes.match(/অগ্রিম থেকে ৳\s*([0-9][0-9,]*)/))
    + num(notes.match(/অতিরিক্ত বাকি ৳\s*([0-9][0-9,]*)/));
}
function applyDemoCompanyLine(id: string, direction: 'delete' | 'restore'): void {
  const row = demoCompanyLedger.find((r) => String(r.id) === String(id));
  if (!row) return;
  if (direction === 'delete' && row.deleted_at) return;
  if (direction === 'restore' && !row.deleted_at) return;
  const cat = String(row.category || (row.entry_type === 'commission' ? 'ton_commission' : row.entry_type || ''));
  const qty = Math.max(0, Number(row.quantity || 0));
  const sign = direction === 'delete' ? 1 : -1;
  const now = new Date().toISOString();

  let companionAlready = false;
  if ((cat === 'direct_delivery' || cat === 'transfer') && row.dealer_id) {
    const companion = demoPickCompanion(demoDealerLedger.filter((r) =>
      String(r.notes || '').startsWith('কোম্পানি থেকে সরাসরি ডেলিভারি')
      && String(r.dealer_id) === String(row.dealer_id)
      && (!row.product_id || String(r.product_id) === String(row.product_id))
      && demoNumEq(r.quantity, row.quantity)
      && demoNumEq(r.total_amount, row.amount)), direction);
    if (companion?.alreadyDesired) companionAlready = true;
    else if (companion) companion.row.deleted_at = direction === 'delete' ? now : null;
  }

  if (!companionAlready) {
    if ((cat === 'damage_return' || cat === 'direct_delivery' || cat === 'transfer') && qty > 0) {
      adjustStockAllowNegative(row.product_id, sign * qty);
    }
    if ((cat === 'direct_delivery' || cat === 'transfer') && row.dealer_id) {
      adjustDealerDue(String(row.dealer_id), -sign * money(row.amount));
    }
    const comp = row.company_id
      ? companiesList.find((c) => String(c.id) === String(row.company_id)) : undefined;
    if (comp && cat === 'payment') {
      comp.due_balance = signedMoney(comp.due_balance) + sign * money(row.amount);
    } else if (comp && cat === 'goods_receipt') {
      comp.due_balance = signedMoney(comp.due_balance) - sign * demoGoodsReceiptDuePart(row);
    }
    // পাওনা খাত ও অন্যান্য: derived/অজানা — লাইনটাই যাবে/ফিরবে
  }

  if (direction === 'delete') {
    row.deleted_at = now;
    demoDeletedItems.unshift({
      id: row.id, is_depot: true, type: 'CompanyLedger',
      name: String(row.notes || 'কোম্পানি লেজার এন্ট্রি'),
      amount: money(row.amount), deletedAt: row.deleted_at,
    } as any);
  } else {
    row.deleted_at = null;
    const i = demoDeletedItems.findIndex((d: any) => String(d.id) === String(row.id) && d.type === 'CompanyLedger');
    if (i >= 0) demoDeletedItems.splice(i, 1);
  }
  notifyDemoStore();
}
export const demoDeleteCompanyLedgerLine = (id: string): void => applyDemoCompanyLine(id, 'delete');
export const demoRestoreCompanyLedgerLine = (id: string): void => applyDemoCompanyLine(id, 'restore');

function applyDemoDepotTransfer(id: string, direction: 'delete' | 'restore'): void {
  const row = demoTransfers.find((t) => String(t.id) === String(id) && t.kind === 'depot_transfer');
  if (!row) return;
  if (direction === 'delete' && row.deleted_at) return;
  if (direction === 'restore' && !row.deleted_at) return;
  const sign = direction === 'delete' ? 1 : -1;
  const now = new Date().toISOString();
  // আইটেম তালিকা না থাকলেও মূল ট্রান্সফার যাবে/ফিরবে; পণ্য না
  // থাকলে সেই আইটেম বাদ; স্টক ঋণাত্মক হলেও পুনরুদ্ধার হবে।
  const qtyByProduct = new Map<string, number>();
  (Array.isArray(row.items) ? row.items : []).forEach((i: AnyRow) => {
    if (!i.product_id || Number(i.quantity || 0) <= 0) return;
    const pid = String(i.product_id);
    qtyByProduct.set(pid, (qtyByProduct.get(pid) || 0) + Number(i.quantity || 0));
  });
  qtyByProduct.forEach((qty, pid) => adjustStockAllowNegative(pid, sign * qty));
  row.deleted_at = direction === 'delete' ? now : null;
  const internal = (demoInternalTransfers as AnyRow[]).find((t) => String(t.id) === String(id));
  if (internal) internal.deleted_at = row.deleted_at;
  if (direction === 'delete') {
    demoDeletedItems.unshift({
      id: row.id, is_depot: true, type: 'Transfer',
      name: `${row.party_name || 'অন্য ডিপো'}-তে ডিপো ট্রান্সফার`,
      amount: money(row.total_amount), deletedAt: row.deleted_at,
    } as any);
  } else {
    const i = demoDeletedItems.findIndex((d: any) => String(d.id) === String(row.id) && d.type === 'Transfer');
    if (i >= 0) demoDeletedItems.splice(i, 1);
  }
  notifyDemoStore();
}
export function demoDeleteDepotTransfer(id: string): void {
  applyDemoDepotTransfer(id, 'delete');
}
export function demoRestoreDepotTransfer(id: string): void {
  applyDemoDepotTransfer(id, 'restore');
}

// অফিসার একক লেনদেন (পুরনো ইতিহাস এন্ট্রি — স্টক/বাকি/ক্যাশে প্রভাব নেই)
export const demoOfficerTransactions: AnyRow[] = [
  { id: 'demo-otx-1', employee_id: 'o1', type: 'van_load', amount: 45000, note: 'ভ্যানে মাল তোলা', created_at: new Date(Date.now() - 86400000).toISOString(), deleted_at: null },
  { id: 'demo-otx-2', employee_id: 'o1', type: 'cash_deposit', amount: 12000, note: 'ক্যাশ জমা', created_at: new Date(Date.now() - 43200000).toISOString(), deleted_at: null },
];
export function demoOfficerTxRows(officerId: string): AnyRow[] {
  return demoOfficerTransactions.filter((t) => String(t.employee_id) === String(officerId) && !t.deleted_at);
}
export function demoDeleteOfficerTx(id: string): void {
  const row = demoOfficerTransactions.find((t) => String(t.id) === String(id));
  if (!row || row.deleted_at) return; // আগেই বিনে/নেই — আটকানো নয়
  row.deleted_at = new Date().toISOString();
  const officer = demoOfficers.find((o: any) => String(o.id) === String(row.employee_id));
  demoDeletedItems.unshift({
    id: row.id, is_depot: true, type: 'OfficerTx',
    name: `${officer?.name || 'অফিসার'} — ${row.note || row.type}`,
    amount: money(row.amount), deletedAt: row.deleted_at,
  } as any);
  notifyDemoStore();
}
export function demoRestoreOfficerTx(id: string): void {
  const row = demoOfficerTransactions.find((t) => String(t.id) === String(id));
  if (!row || !row.deleted_at) return; // আগেই ফেরত/নেই — আটকানো নয়
  row.deleted_at = null;
  const i = demoDeletedItems.findIndex((d: any) => String(d.id) === String(row.id) && d.type === 'OfficerTx');
  if (i >= 0) demoDeletedItems.splice(i, 1);
  notifyDemoStore();
}

// স্টাফ / পদবী (snapshotসহ — ডেমোতে যোগ করা স্টাফও ফেরত আসে)
export function demoDeleteStaffMember(snapshot: AnyRow): void {
  const i = demoStaffMembers.findIndex((s: any) => String(s.id) === String(snapshot.id));
  if (i >= 0) demoStaffMembers.splice(i, 1);
  demoDeletedItems.unshift({
    id: snapshot.id, is_depot: Boolean(snapshot.is_depot), type: 'Staff', name: snapshot.name || 'স্টাফ',
    amount: 0, deletedAt: new Date().toISOString(), row: { ...snapshot },
  } as any);
  notifyDemoStore();
}
export function demoRestoreStaffMember(id: string): void {
  const i = demoDeletedItems.findIndex((d: any) => String(d.id) === String(id) && d.type === 'Staff');
  if (i < 0) return; // বিনে নেই — আটকানো নয়
  const row = (demoDeletedItems[i] as any).row;
  if (row && !demoStaffMembers.some((s: any) => String(s.id) === String(id))) {
    demoStaffMembers.push(row);
  }
  demoDeletedItems.splice(i, 1);
  notifyDemoStore();
}
export function demoDeleteRole(snapshot: AnyRow): void {
  const i = demoRoles.findIndex((r: any) => String(r.id) === String(snapshot.id));
  if (i >= 0) demoRoles.splice(i, 1);
  demoDeletedItems.unshift({
    id: snapshot.id, is_depot: Boolean(snapshot.is_depot), type: 'Role', name: snapshot.name || 'পদবী',
    amount: 0, deletedAt: new Date().toISOString(), row: { ...snapshot },
  } as any);
  notifyDemoStore();
}
export function demoRestoreRole(id: string): void {
  const i = demoDeletedItems.findIndex((d: any) => String(d.id) === String(id) && d.type === 'Role');
  if (i < 0) return; // বিনে নেই — আটকানো নয়
  const row = (demoDeletedItems[i] as any).row;
  // একই নামের পদবী থাকলেও ফেরত আসবে — মালিকের পুনরুদ্ধার আটকানো নয়
  if (row && !demoRoles.some((r: any) => String(r.id) === String(id))) demoRoles.push(row);
  demoDeletedItems.splice(i, 1);
  notifyDemoStore();
}

// রিসাইকেল বিন থেকে স্থায়ী মোছা (ডেমো store থেকেও সরানো)
export function demoPermanentDelete(type: string, id: string): void {
  const spliceFrom = (arr: AnyRow[]) => {
    const i = arr.findIndex((r) => String(r.id) === String(id));
    if (i >= 0) arr.splice(i, 1);
  };
  if (type === 'DealerLedger') spliceFrom(demoDealerLedger);
  else if (type === 'CompanyLedger') spliceFrom(demoCompanyLedger);
  else if (type === 'Transfer') { spliceFrom(demoTransfers); spliceFrom(demoInternalTransfers as AnyRow[]); }
  else if (type === 'OfficerTx') spliceFrom(demoOfficerTransactions);
  else if (type === 'Bonus') spliceFrom(bonusEntries);
  else if (type === 'Expense') { spliceFrom(shopExpenses); spliceFrom(depotExpenses); }
  else if (type === 'PartnerTx') spliceFrom(partnerTxs);
  else if (type === 'Loan') spliceFrom(demoLoans);
  else if (type === 'LoanPayment') spliceFrom(demoLoanPayments);
  const bi = demoDeletedItems.findIndex((d: any) => String(d.id) === String(id) && d.type === type);
  if (bi >= 0) demoDeletedItems.splice(bi, 1);
  notifyDemoStore();
}

// ---- পণ্য / ক্যাটাগরি / কোম্পানি (মাস্টার ডাটা) ডেমো লেখা -----------------
// fix16: ডেমোতে যোগ করা পণ্য/ক্যাটাগরি/কোম্পানি শুধু চলতি মোডেই থাকে।
export function demoUpsertProduct(input: AnyRow, isDepot: boolean = demoIsDepotMode()): AnyRow {
  const existing = input.id ? products.find((x) => String(x.id) === String(input.id)) : undefined;
  if (existing) {
    Object.assign(existing, input, { id: existing.id, is_depot: existing.is_depot ?? isDepot });
    notifyDemoStore();
    return existing;
  }
  const row: AnyRow = { ...input, is_depot: isDepot, id: input.id || nextId('prod') };
  products.unshift(row);
  notifyDemoStore();
  return row;
}
export function demoDeleteProduct(productId: string): void {
  const i = products.findIndex((x) => String(x.id) === String(productId));
  if (i >= 0) products.splice(i, 1);
  notifyDemoStore();
}
export function demoAddMasterData(kind: 'category' | 'company', name: string, isDepot: boolean = demoIsDepotMode()): AnyRow {
  const list = (kind === 'category' ? demoCategories : demoCompanies) as AnyRow[];
  const clean = String(name || '').trim();
  const existing = list.find((x) => Boolean(x.is_depot) === isDepot
    && String(x.name).trim().toLowerCase() === clean.toLowerCase());
  if (existing) return existing;
  const row: AnyRow = { id: nextId(kind === 'category' ? 'cat' : 'comp'), is_depot: isDepot, name: clean };
  list.unshift(row);
  notifyDemoStore();
  return row;
}
export function demoDeleteMasterData(kind: 'category' | 'company', name: string, isDepot: boolean = demoIsDepotMode()): void {
  const list = (kind === 'category' ? demoCategories : demoCompanies) as AnyRow[];
  const i = list.findIndex((x) => Boolean(x.is_depot) === isDepot && String(x.name) === String(name));
  if (i >= 0) list.splice(i, 1);
  notifyDemoStore();
}
export function demoRenameMasterData(kind: 'category' | 'company', oldName: string, newName: string, isDepot: boolean = demoIsDepotMode()): void {
  const list = (kind === 'category' ? demoCategories : demoCompanies) as AnyRow[];
  const row = list.find((x) => Boolean(x.is_depot) === isDepot && String(x.name) === String(oldName));
  if (row) row.name = newName;
  // ওই মোডের পণ্যের ক্যাটাগরি/কোম্পানি নামও মিলিয়ে বদলায়।
  products.filter((x) => Boolean(x.is_depot) === isDepot).forEach((x) => {
    if (kind === 'category' && x.category === oldName) x.category = newName;
    if (kind === 'company' && x.company === oldName) x.company = newName;
  });
  notifyDemoStore();
}

// ---- লগইন ও অনুমতি (পার্টনার/অফিসার/ম্যানেজার) ডেমো -----------------------
// SQL ১৭-এর রিয়েল কাঠামোরই ডেমো রূপ: staff_members-এ PARTNER/OFFICER
// রোল + partner_id/officer_id যোগসূত্র + ব্যক্তিগত permissions;
// বিনিয়োগ আবেদন ও অফিসার অর্ডার পেন্ডিং থাকে — অনুমোদনেই হিসাবে ওঠে।
/** ভূমিকাভিত্তিক অনুমতি (মালিক রোল ধরে সেট করেন) — শুরুতে খালি,
 *  অর্থাৎ সব রোলের ডিফল্টই কার্যকর। key: রোল (OWNER/MANAGER/…)। */
export const demoRolePermissions: Record<string, Record<string, boolean>> = {};

/** অনুমতি যাচাই — ক্রম: ব্যক্তিগত > ভূমিকা (demoRolePermissions) >
 *  ডিফল্ট (access.ts PERMISSION_DEFS-এ ওই রোলের তালিকায় key থাকলে
 *  চালু)। OWNER সবসময় true। access.ts demoData import করে না,
 *  তাই circular নয় — তালিকা একটাই জায়গায় (access.ts) থাকে। */
export const demoPerm = (staff: AnyRow | undefined, key: string): boolean => {
  if (!staff) return false;
  const role = String(staff.role || '').trim().toUpperCase();
  if (role === 'OWNER') return true;
  const p = staff.permissions;
  if (p && typeof p === 'object' && key in p) return p[key] === true;
  const rp = demoRolePermissions[role];
  if (rp && key in rp) return rp[key] === true;
  return (PERMISSION_DEFS[role] || []).some((d) => d.key === key);
};
const demoStaffActive = (staff: AnyRow | undefined): boolean =>
  Boolean(staff) && !staff!.deleted_at &&
  ['active', 'approved', ''].includes(String(staff!.status || '').trim().toLowerCase());

function ensureDemoAccessStaff(): void {
  const rows: AnyRow[] = [
    { id: 's-partner-depot', is_depot: true, name: 'আব্দুর রহিম', role: 'PARTNER', partner_id: 'p1', officer_id: null, phone: '01711223344', email: 'partner@demo.com', status: 'Active', join_date: '2026-01-01', business_id: 'demo-depot', permissions: {} },
    { id: 's-partner-shop', is_depot: false, name: 'করিম মিয়া', role: 'PARTNER', partner_id: 'p2', officer_id: null, phone: '01811223344', email: 'partner-shop@demo.com', status: 'Active', join_date: '2026-01-01', business_id: 'demo-shop', permissions: {} },
    { id: 's-partner-both-depot', is_depot: true, name: 'আব্দুর রহিম', role: 'PARTNER', partner_id: 'p1', officer_id: null, phone: '01711223344', email: 'partner-both@demo.com', status: 'Active', join_date: '2026-01-01', business_id: 'demo-depot', permissions: {} },
    { id: 's-partner-both-shop', is_depot: false, name: 'আব্দুর রহিম', role: 'PARTNER', partner_id: 'p2', officer_id: null, phone: '01711223344', email: 'partner-both@demo.com', status: 'Active', join_date: '2026-01-01', business_id: 'demo-shop', permissions: {} },
    { id: 's-officer', is_depot: true, name: 'রফিকুল ইসলাম', role: 'OFFICER', partner_id: null, officer_id: 'o1', phone: '01911000001', email: 'officer@demo.com', status: 'Active', join_date: '2026-05-15', business_id: 'demo-depot', permissions: {} },
    { id: 's-officer2', is_depot: true, name: 'সজীব আহমেদ', role: 'OFFICER', partner_id: null, officer_id: 'o2', phone: '01911000002', email: 'officer2@demo.com', status: 'Active', join_date: '2026-05-15', business_id: 'demo-depot', permissions: {} },
  ];
  rows.forEach((r) => {
    if (!demoStaffMembers.some((s: any) => String(s.id) === String(r.id))) {
      demoStaffMembers.push(r as any);
    }
  });
  // বিদ্যমান ডেমো ম্যানেজারদের ব্যক্তিগত অনুমতির ঘর
  demoStaffMembers.forEach((s: any) => {
    if (String(s.role || '').toUpperCase() === 'MANAGER' && !s.permissions) s.permissions = {};
  });
}
ensureDemoAccessStaff();

export function demoStaffById(id: string): AnyRow | undefined {
  ensureDemoAccessStaff();
  return demoStaffMembers.find((s: any) => String(s.id) === String(id)) as AnyRow | undefined;
}
/** ডেমো পরিচয় → staff row (owner হলে OWNER row)। */
export function demoIdentityStaff(identity: string): AnyRow | undefined {
  ensureDemoAccessStaff();
  if (identity === 'partner-depot') return demoStaffById('s-partner-depot');
  if (identity === 'partner-shop') return demoStaffById('s-partner-shop');
  if (identity === 'partner-both') {
    // একই অ্যাকাউন্ট দুই মোডের পার্টনার: চলতি মোডের staff row-ই
    // কার্যকর — লগইনে যেই মোড বাছবে সেই মোডের হিসাব দেখবে।
    let mode = 'depot';
    try { mode = localStorage.getItem('appMode') === 'shop' ? 'shop' : 'depot'; } catch { /* ignore */ }
    return demoStaffById(mode === 'shop' ? 's-partner-both-shop' : 's-partner-both-depot');
  }
  if (identity === 'officer') return demoStaffById('s-officer');
  if (identity === 'officer2') return demoStaffById('s-officer2');
  if (identity === 'manager') return demoStaffMembers.find((s: any) => String(s.id) === 's4') as AnyRow;
  return demoStaffMembers.find((s: any) => String(s.id) === 's3') as AnyRow;
}

export const demoAuditLog: AnyRow[] = [
  { id: 'demo-audit-1', business_id: 'demo-depot', is_depot: true, actor_name: 'মিওয়ান', actor_role: 'OWNER', action: 'login', entity_type: null, entity_id: null, details: {}, created_at: new Date(Date.now() - 3600000).toISOString(), rawDate: Date.now() - 3600000 },
];
export function demoAudit(input: {
  isDepot: boolean; actorName: string; actorRole: string; action: string;
  entityType?: string; entityId?: string; details?: AnyRow;
}): AnyRow {
  const row: AnyRow = {
    id: nextId('audit'), is_depot: input.isDepot,
    business_id: input.isDepot ? 'demo-depot' : 'demo-shop',
    actor_name: input.actorName, actor_role: input.actorRole,
    action: input.action, entity_type: input.entityType || null,
    entity_id: input.entityId || null, details: input.details || {},
    created_at: new Date().toISOString(), rawDate: Date.now(),
  };
  demoAuditLog.unshift(row);
  return row;
}

// পার্টনারের বিনিয়োগ আবেদন — পেন্ডিং; মালিক অনুমোদন দিলেই
// partner_transactions-এ ওঠে, তার আগে মূলধন/ব্যালান্সে নয়।
export const demoInvestmentRequests: AnyRow[] = [
  {
    id: 'demo-invreq-1', is_depot: true, business_id: 'demo-depot', partner_id: 'p1',
    partner_name: 'আব্দুর রহিম', staff_member_id: 's-partner-depot', amount: 100000,
    payment_method: 'bank', note: 'নতুন মাল কেনার জন্য বিনিয়োগ', requested_date: dayStrOf(Date.now()),
    status: 'pending', decision_reason: '', decided_by_name: '', created_at: new Date().toISOString(), rawDate: Date.now(),
  },
];
export function demoSubmitInvestmentRequest(input: {
  staffId: string; amount: number; paymentMethod?: string; bankName?: string; note?: string; date?: string;
}): AnyRow {
  const staff = demoStaffById(input.staffId);
  if (!demoStaffActive(staff)) throw new Error('আপনার অ্যাকাউন্ট বন্ধ আছে — আবেদন করা যাবে না। মালিকের সঙ্গে যোগাযোগ করুন।');
  if (String(staff!.role).toUpperCase() !== 'PARTNER' || !staff!.partner_id) throw new Error('শুধু পার্টনারই বিনিয়োগের আবেদন করতে পারবেন।');
  if (!demoPerm(staff, 'partner_invest_request')) throw new Error('বিনিয়োগের আবেদনের অনুমতি বন্ধ আছে — মালিকের সঙ্গে যোগাযোগ করুন।');
  const amount = money(input.amount);
  if (amount <= 0) throw new Error('বিনিয়োগের পরিমাণ দিন।');
  const partner = partners.find((p) => String(p.id) === String(staff!.partner_id));
  if (!partner) throw new Error('পার্টনারের রেকর্ড পাওয়া যায়নি।');
  const row: AnyRow = {
    id: nextId('invreq'), is_depot: Boolean(staff!.is_depot),
    business_id: staff!.business_id, partner_id: String(staff!.partner_id),
    partner_name: partner.name, staff_member_id: staff!.id, amount,
    payment_method: input.paymentMethod || 'cash', bank_name: input.bankName || null, note: input.note || '',
    requested_date: input.date || dayStrOf(Date.now()),
    status: 'pending', decision_reason: '', decided_by_name: '',
    created_at: new Date().toISOString(), rawDate: Date.now(),
  };
  demoInvestmentRequests.unshift(row);
  demoAudit({ isDepot: row.is_depot, actorName: staff!.name, actorRole: 'PARTNER', action: 'investment_request', entityType: 'partner_investment_request', entityId: row.id, details: { amount } });
  notifyDemoStore();
  return row;
}
export function demoDecideInvestmentRequest(input: {
  id: string; approve: boolean; reason?: string; actorName: string; actorRole: string;
}): AnyRow {
  if (String(input.actorRole).toUpperCase() !== 'OWNER') throw new Error('বিনিয়োগের আবেদন শুধু মূল মালিকই অনুমোদন/বাতিল করতে পারবেন।');
  const row = demoInvestmentRequests.find((r) => String(r.id) === String(input.id));
  if (!row) throw new Error('আবেদনটি পাওয়া যাচ্ছে না।');
  if (row.status !== 'pending') throw new Error('আবেদনটি আগেই সিদ্ধান্ত হয়েছে।');
  if (!input.approve && !String(input.reason || '').trim()) throw new Error('বাতিলের কারণ লিখুন।');
  if (input.approve) {
    const tx = demoRecordPartnerTx({
      partnerId: String(row.partner_id), amount: money(row.amount),
      note: row.note ? `বিনিয়োগ আবেদন অনুমোদিত — ${row.note}` : 'বিনিয়োগ আবেদন অনুমোদিত',
      date: row.requested_date, paymentMethod: row.payment_method, bankName: row.bank_name, isDepot: row.is_depot,
    });
    row.partner_transaction_id = tx.id;
    row.status = 'approved';
  } else {
    row.status = 'rejected';
    row.decision_reason = String(input.reason).trim();
  }
  row.decided_by_name = input.actorName;
  row.decided_at = new Date().toISOString();
  demoAudit({ isDepot: row.is_depot, actorName: input.actorName, actorRole: input.actorRole, action: input.approve ? 'investment_approved' : 'investment_rejected', entityType: 'partner_investment_request', entityId: row.id, details: { amount: row.amount, reason: row.decision_reason || '' } });
  notifyDemoStore();
  return row;
}

// অফিসারের অর্ডার — পেন্ডিং; স্টক/বাকি/লেজারে ওঠে না। মালিক বা
// অনুমতিপ্রাপ্ত ম্যানেজার অনুমোদন দিলেই বিক্রি ফাইনাল হয়।
export const demoOfficerOrders: AnyRow[] = [
  {
    id: 'demo-order-1', is_depot: true, business_id: 'demo-depot', officer_id: 'o1',
    officer_name: 'রফিকুল ইসলাম', staff_member_id: 's-officer', party_type: 'dealer',
    party_id: 'd1', party_name: 'ভাই ভাই এগ্রো',
    items: [{ product_id: '101', name: 'গ্রোয়ার ফিড', quantity: 10, rate: 2000, total: 20000 }],
    total_amount: 20000, paid_amount: 5000, due_amount: 15000, discount: 0, delivery_charge: 0,
    payment_method: 'cash', note: '', status: 'pending', decision_reason: '',
    decided_by_name: '', commission_amount: 0, sale_id: null,
    created_at: new Date().toISOString(), rawDate: Date.now(),
  },
];
export const demoOfficerCollections: AnyRow[] = [
  { id: 'demo-col-1', officer_id: 'o1', party_name: 'ভাই ভাই এগ্রো', amount: 35000, payment_date: dayStrOf(atDaysAgo(0)), note: 'বিক্রি DA-1001-এর জমা', rawDate: atDaysAgo(0, 12) },
  { id: 'demo-col-2', officer_id: 'o1', party_name: 'মোল্লা পোল্ট্রি', amount: 20000, payment_date: dayStrOf(atDaysAgo(3)), note: 'বিক্রি DA-0995-এর জমা', rawDate: atDaysAgo(3, 12) },
];
// অফিসারের আদায় আবেদন — পেন্ডিং; অনুমোদনেই ডিলারের বাকি কমে ও
// demoOfficerCollections-এ approved row ওঠে।
export const demoOfficerCollectionRequests: AnyRow[] = [
  {
    id: 'demo-colreq-1', is_depot: true, business_id: 'demo-depot',
    officer_id: 'o1', officer_name: 'রফিকুল ইসলাম', staff_member_id: 's-officer',
    dealer_id: 'd2', dealer_name: 'মোল্লা পোল্ট্রি', party_id: 'd2', party_name: 'মোল্লা পোল্ট্রি',
    amount: 5000, payment_method: 'cash', note: 'ডিলারের কাছ থেকে নগদ আদায়',
    payment_date: dayStrOf(Date.now()), requested_date: dayStrOf(Date.now()), collection_date: dayStrOf(Date.now()),
    status: 'pending', decision_reason: '', decided_by_name: '',
    created_at: new Date().toISOString(), rawDate: Date.now(),
  },
];
// অফিসারের রিটার্ন/ড্যামেজ — পেন্ডিং; অনুমোদনে ভালো মাল (return)
// স্টকে ফেরে, ড্যামেজ ফেরে না; দুই ক্ষেত্রেই ডিলারের বাকি কমে।
export const demoOfficerReturns: AnyRow[] = [
  {
    id: 'demo-return-1', is_depot: true, business_id: 'demo-depot',
    officer_id: 'o1', officer_name: 'রফিকুল ইসলাম', staff_member_id: 's-officer',
    dealer_id: 'd1', dealer_name: 'ভাই ভাই এগ্রো', party_id: 'd1', party_name: 'ভাই ভাই এগ্রো',
    kind: 'return',
    items: [{ product_id: '102', name: 'ক্যালসিয়াম পাউডার', quantity: 2, rate: 330, total: 660 }],
    total_amount: 660, total: 660, note: 'ডিলার ভালো মাল ফেরত দিয়েছেন',
    status: 'pending', decision_reason: '', decided_by_name: '',
    created_at: new Date().toISOString(), rawDate: Date.now(),
  },
];
// মাল বুকিং — এক পণ্যে এক অফিসারেরই active বুকিং; মেয়াদ ৩ দিন,
// মেয়াদ শেষে expired। অনুমোদিত অর্ডারে নিজের বুকিং consumed হয়।
export const demoOfficerBookings: AnyRow[] = [
  {
    id: 'demo-booking-1', is_depot: true, business_id: 'demo-depot',
    officer_id: 'o1', officer_name: 'রফিকুল ইসলাম', staff_member_id: 's-officer',
    product_id: '103', product_name: 'লেয়ার ফিড', quantity: 20,
    dealer_id: 'd1', dealer_name: 'ভাই ভাই এগ্রো',
    status: 'active', cancel_reason: '', cancelled_by_name: '',
    booked_at: new Date().toISOString(), created_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString(),
    rawDate: Date.now(),
  },
];
// অফিসারের দিন শুরু — প্রতিদিন অফিসারপ্রতি একটাই log।
export const demoOfficerDayLogs: AnyRow[] = [
  {
    id: 'demo-daylog-1', is_depot: true, business_id: 'demo-depot',
    officer_id: 'o1', officer_name: 'রফিকুল ইসলাম', staff_member_id: 's-officer',
    date: dayStrOf(Date.now()), log_date: dayStrOf(Date.now()), day: dayStrOf(Date.now()),
    start_date: dayStrOf(Date.now()), started_at: new Date(atDaysAgo(0, 9)).toISOString(),
    ended_at: null, status: 'active',
    created_at: new Date(atDaysAgo(0, 9)).toISOString(), rawDate: atDaysAgo(0, 9),
  },
];
// অফিসারের পাঠানো অবস্থান।
export const demoOfficerLocations: AnyRow[] = [
  {
    id: 'demo-loc-1', is_depot: true, business_id: 'demo-depot',
    officer_id: 'o1', officer_name: 'রফিকুল ইসলাম', staff_member_id: 's-officer',
    latitude: 23.8103, longitude: 90.4125, address: 'ঢাকা',
    dealer_id: 'd1', dealer_name: 'ভাই ভাই এগ্রো', note: 'ডিলারের দোকানে',
    date: dayStrOf(Date.now()), recorded_at: new Date().toISOString(),
    created_at: new Date().toISOString(), rawDate: Date.now(),
  },
];
export const demoOfficerTargets: AnyRow[] = [
  { id: 'demo-target-1', officer_id: 'o1', month: `${dayStrOf(Date.now()).slice(0, 7)}-01`, target_amount: 100000 },
  { id: 'demo-target-2', officer_id: 'o2', month: `${dayStrOf(Date.now()).slice(0, 7)}-01`, target_amount: 80000 },
];
export function demoOfficerTargetFor(officerId: string, month?: string): number {
  const m = month || `${dayStrOf(Date.now()).slice(0, 7)}-01`;
  const row = demoOfficerTargets.find((t) => String(t.officer_id) === String(officerId) && String(t.month) === m);
  if (row) return money(row.target_amount);
  const officer = demoOfficers.find((o: any) => String(o.id) === String(officerId));
  return money((officer as any)?.target_amount);
}
export function demoSetOfficerTarget(input: { officerId: string; month: string; amount: number; actorName: string }): AnyRow {
  const month = `${String(input.month).slice(0, 7)}-01`;
  let row: AnyRow | undefined = demoOfficerTargets.find((t) => String(t.officer_id) === String(input.officerId) && String(t.month) === month);
  if (money(input.amount) === 0) {
    if (row) demoOfficerTargets.splice(demoOfficerTargets.indexOf(row), 1);
    row = { id: '', officer_id: input.officerId, month, target_amount: 0 };
  } else if (row) row.target_amount = money(input.amount);
  else { row = { id: nextId('target'), officer_id: input.officerId, month, target_amount: money(input.amount) }; demoOfficerTargets.unshift(row); }
  const officer = demoOfficers.find((o: any) => String(o.id) === String(input.officerId)) as AnyRow | undefined;
  if (officer && month === `${dayStrOf(Date.now()).slice(0, 7)}-01`) officer.target_amount = money(input.amount);
  demoAudit({ isDepot: true, actorName: input.actorName, actorRole: 'OWNER', action: 'officer_target_set', entityType: 'officer', entityId: input.officerId, details: { month, amount: money(input.amount) } });
  notifyDemoStore();
  return row;
}
export function demoSubmitOfficerOrder(input: {
  staffId: string; partyId: string; partyName: string;
  items: { product_id: string; name: string; quantity: number; rate: number }[];
  paid: number; discount?: number; delivery?: number; paymentMethod?: string; bankName?: string; note?: string;
}): AnyRow {
  const staff = demoStaffById(input.staffId);
  if (!demoStaffActive(staff)) throw new Error('আপনার অ্যাকাউন্ট বন্ধ আছে — অর্ডার কাটা যাবে না। মালিকের সঙ্গে যোগাযোগ করুন।');
  if (String(staff!.role).toUpperCase() !== 'OFFICER' || !staff!.officer_id) throw new Error('শুধু অফিসারই অর্ডার কাটতে পারবেন।');
  if (!demoPerm(staff, 'officer_create_order')) throw new Error('অর্ডার কাটার অনুমতি বন্ধ আছে — মালিকের সঙ্গে যোগাযোগ করুন।');
  const items = (input.items || []).filter((i) => Number(i.quantity) > 0 && Number(i.rate) > 0)
    .map((i) => ({ product_id: String(i.product_id), name: i.name, quantity: Math.round(Number(i.quantity)), rate: money(i.rate), total: Math.round(Number(i.quantity)) * money(i.rate) }));
  if (items.length === 0) throw new Error('অর্ডারে অন্তত একটি পণ্য দিন।');
  if (!input.partyId) throw new Error('ডিলার সিলেক্ট করুন।');
  if (Number(input.discount || 0) < 0) throw new Error('ছাড় ঋণাত্মক হতে পারে না।');
  if (Number(input.delivery || 0) < 0) throw new Error('ডেলিভারি চার্জ ঋণাত্মক হতে পারে না।');
  // অন্য অফিসারের active বুকিং থাকা পণ্যে অর্ডার কাটা যাবে না।
  demoExpireOfficerBookings();
  for (const item of items) {
    const other = demoOfficerBookings.find((b) => b.status === 'active'
      && String(b.product_id) === String(item.product_id)
      && String(b.officer_id) !== String(staff!.officer_id));
    if (other) {
      throw new Error(`${item.name || other.product_name || 'এই পণ্য'} ${other.officer_name || 'অন্য অফিসার'}-এর নামে বুকিং আছে — এই পণ্যে অর্ডার কাটা যাবে না।`);
    }
  }
  const subtotal = items.reduce((a, i) => a + i.total, 0);
  const total = Math.max(0, subtotal - money(input.discount) + money(input.delivery));
  const paid = money(input.paid);
  if (Number(input.paid || 0) < 0 || paid > total) throw new Error('জমার পরিমাণ ০ থেকে মোটের মধ্যে হতে হবে।');
  const row: AnyRow = {
    id: nextId('order'), is_depot: true, business_id: 'demo-depot',
    officer_id: String(staff!.officer_id), officer_name: staff!.name, staff_member_id: staff!.id,
    party_type: 'dealer', party_id: input.partyId, party_name: input.partyName,
    items, total_amount: total, paid_amount: paid, due_amount: Math.max(0, total - paid),
    discount: money(input.discount), delivery_charge: money(input.delivery),
    payment_method: input.paymentMethod || 'cash', bank_name: input.bankName || null, note: input.note || '',
    status: 'pending', decision_reason: '', decided_by_name: '',
    commission_amount: 0, sale_id: null,
    created_at: new Date().toISOString(), rawDate: Date.now(),
  };
  demoOfficerOrders.unshift(row);
  demoAudit({ isDepot: true, actorName: staff!.name, actorRole: 'OFFICER', action: 'officer_order_submitted', entityType: 'officer_order', entityId: row.id, details: { total, party: input.partyName } });
  notifyDemoStore();
  return row;
}
export function demoDecideOfficerOrder(input: {
  id: string; approve: boolean; reason?: string;
  actorName: string; actorRole: string; actorStaffId?: string;
}): AnyRow {
  const role = String(input.actorRole).toUpperCase();
  if (role === 'MANAGER') {
    const staff = input.actorStaffId ? demoStaffById(input.actorStaffId) : undefined;
    if (!demoStaffActive(staff) || !demoPerm(staff, 'manager_approve_orders')) {
      throw new Error('অর্ডার অনুমোদনের অনুমতি আপনার নেই/বন্ধ আছে।');
    }
  } else if (role !== 'OWNER') {
    throw new Error('অর্ডার শুধু মালিক বা অনুমতিপ্রাপ্ত ম্যানেজারই অনুমোদন/বাতিল করতে পারবেন।');
  }
  const row = demoOfficerOrders.find((r) => String(r.id) === String(input.id));
  if (!row) throw new Error('অর্ডারটি পাওয়া যাচ্ছে না।');
  if (row.status !== 'pending') throw new Error('অর্ডারটি আগেই সিদ্ধান্ত হয়েছে।');
  if (!input.approve && !String(input.reason || '').trim()) throw new Error('বাতিলের কারণ লিখুন।');
  if (input.approve) {
    // ফাইনাল বিক্রি: এখানেই স্টক কমে, ডিলারের বাকি ও লেজার ওঠে।
    const sale = demoRecordSale({
      isDepot: true, partyId: String(row.party_id), partyName: row.party_name,
      cart: (row.items || []).map((i: AnyRow) => ({ id: i.product_id, name: i.name, quantity: i.quantity, rate: i.rate })),
      total: money(row.total_amount), paid: money(row.paid_amount),
      discount: money(row.discount), delivery: money(row.delivery_charge),
      paymentMethod: row.payment_method, receiptNo: `ORD-${String(row.id).slice(-6).toUpperCase()}`,
      remarks: `অফিসার অর্ডার অনুমোদিত (${row.officer_name})`,
    });
    row.sale_id = sale.id;
    const officer = demoOfficers.find((o: any) => String(o.id) === String(row.officer_id)) as AnyRow | undefined;
    const rate = Number(officer?.commission_rate || 0);
    row.commission_amount = Math.round(money(row.total_amount) * rate / 100);
    if (money(row.paid_amount) > 0) {
      demoOfficerCollections.unshift({
        id: nextId('col'), officer_id: String(row.officer_id), party_name: row.party_name,
        amount: money(row.paid_amount), payment_date: dayStrOf(Date.now()),
        note: 'অনুমোদিত অর্ডারের জমা', rawDate: Date.now(),
      });
    }
    row.status = 'approved';
    // নিজের ওই পণ্যগুলোর active বুকিং consumed (মেয়াদ শেষগুলো আগে expired)।
    demoExpireOfficerBookings();
    const orderedIds = new Set((row.items || []).map((i: AnyRow) => String(i.product_id)));
    demoOfficerBookings.forEach((b) => {
      if (b.status === 'active' && String(b.officer_id) === String(row.officer_id) && orderedIds.has(String(b.product_id))) {
        b.status = 'consumed';
        b.consumed_at = new Date().toISOString();
        b.consumed_order_id = row.id;
      }
    });
  } else {
    row.status = 'rejected';
    row.decision_reason = String(input.reason).trim();
  }
  row.decided_by_name = input.actorName;
  row.decided_by_role = role;
  row.decided_at = new Date().toISOString();
  demoAudit({ isDepot: true, actorName: input.actorName, actorRole: role, action: input.approve ? 'officer_order_approved' : 'officer_order_rejected', entityType: 'officer_order', entityId: row.id, details: { total: row.total_amount, reason: row.decision_reason || '' } });
  notifyDemoStore();
  return row;
}

// ---- অফিসারের বুকিং/আদায়/রিটার্ন/দিন/অবস্থান (SQL ২২-এর ডেমো রূপ) ----
function requireDemoOfficer(staffId: string, permKey: string, permMsg: string): AnyRow {
  const staff = demoStaffById(staffId);
  if (!demoStaffActive(staff)) throw new Error('আপনার অ্যাকাউন্ট বন্ধ আছে — এই কাজ করা যাবে না। মালিকের সঙ্গে যোগাযোগ করুন।');
  if (String(staff!.role).toUpperCase() !== 'OFFICER' || !staff!.officer_id) throw new Error('শুধু অফিসারই এই কাজ করতে পারবেন।');
  if (!demoPerm(staff, permKey)) throw new Error(permMsg);
  return staff!;
}
function requireDemoDecider(input: { actorRole: string; actorStaffId?: string }, permKey: string, permMsg: string): string {
  const role = String(input.actorRole || '').toUpperCase();
  if (role === 'MANAGER') {
    const staff = input.actorStaffId ? demoStaffById(input.actorStaffId) : undefined;
    if (!demoStaffActive(staff) || !demoPerm(staff, permKey)) throw new Error(permMsg);
  } else if (role !== 'OWNER') {
    throw new Error(permMsg);
  }
  return role;
}
/** মেয়াদ শেষ active বুকিং expired করে দেয়। */
export function demoExpireOfficerBookings(now: number = Date.now()): void {
  demoOfficerBookings.forEach((b) => {
    if (b.status === 'active' && b.expires_at && new Date(b.expires_at).getTime() <= now) {
      b.status = 'expired';
      b.expired_at = new Date(now).toISOString();
    }
  });
}
export function demoBookProduct(input: {
  staffId: string; productId: string | number; productName?: string;
  quantity: number; dealerId?: string; dealerName?: string;
}): AnyRow {
  const staff = requireDemoOfficer(input.staffId, 'officer_booking', 'মাল বুকিংয়ের অনুমতি বন্ধ আছে — মালিকের সঙ্গে যোগাযোগ করুন।');
  const quantity = Math.round(Number(input.quantity) || 0);
  if (!input.productId) throw new Error('পণ্য সিলেক্ট করুন।');
  if (quantity <= 0) throw new Error('বুকিংয়ের পরিমাণ দিন।');
  const productName = input.productName || demoProductById(input.productId)?.name || '';
  demoExpireOfficerBookings();
  const other = demoOfficerBookings.find((b) => b.status === 'active'
    && String(b.product_id) === String(input.productId)
    && String(b.officer_id) !== String(staff.officer_id));
  if (other) {
    throw new Error(`${productName || other.product_name || 'এই পণ্য'} ${other.officer_name || 'অন্য অফিসার'}-এর নামে বুকিং আছে — মেয়াদ শেষ বা বাতিল না হলে বুকিং করা যাবে না।`);
  }
  const expiresAt = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();
  const own = demoOfficerBookings.find((b) => b.status === 'active'
    && String(b.product_id) === String(input.productId)
    && String(b.officer_id) === String(staff.officer_id));
  if (own) {
    own.quantity = quantity;
    if (productName) own.product_name = productName;
    own.dealer_id = input.dealerId || null;
    own.dealer_name = input.dealerName || '';
    own.expires_at = expiresAt;
    own.updated_at = new Date().toISOString();
    demoAudit({ isDepot: true, actorName: staff.name, actorRole: 'OFFICER', action: 'officer_booking_updated', entityType: 'officer_booking', entityId: own.id, details: { product: own.product_name, quantity } });
    notifyDemoStore();
    return own;
  }
  const row: AnyRow = {
    id: nextId('booking'), is_depot: true, business_id: 'demo-depot',
    officer_id: String(staff.officer_id), officer_name: staff.name, staff_member_id: staff.id,
    product_id: String(input.productId), product_name: productName, quantity,
    dealer_id: input.dealerId || null, dealer_name: input.dealerName || '',
    status: 'active', cancel_reason: '', cancelled_by_name: '',
    booked_at: new Date().toISOString(), created_at: new Date().toISOString(),
    expires_at: expiresAt, rawDate: Date.now(),
  };
  demoOfficerBookings.unshift(row);
  demoAudit({ isDepot: true, actorName: staff.name, actorRole: 'OFFICER', action: 'officer_booking_created', entityType: 'officer_booking', entityId: row.id, details: { product: productName, quantity, dealer: row.dealer_name } });
  notifyDemoStore();
  return row;
}
export function demoCancelBooking(input: {
  id: string; reason?: string; actorName: string; actorRole: string; actorStaffId?: string;
}): AnyRow {
  demoExpireOfficerBookings();
  const row = demoOfficerBookings.find((b) => String(b.id) === String(input.id));
  if (!row) throw new Error('বুকিংটি পাওয়া যাচ্ছে না।');
  if (row.status !== 'active') throw new Error('বুকিংটি আর সক্রিয় নেই।');
  const role = String(input.actorRole || '').toUpperCase();
  if (role === 'MANAGER') {
    const staff = input.actorStaffId ? demoStaffById(input.actorStaffId) : undefined;
    if (!demoStaffActive(staff) || !demoPerm(staff, 'manager_cancel_booking')) {
      throw new Error('বুকিং বাতিলের অনুমতি আপনার নেই/বন্ধ আছে।');
    }
  } else if (role === 'OFFICER') {
    const staff = input.actorStaffId ? demoStaffById(input.actorStaffId) : undefined;
    const own = Boolean(staff) && (String(staff!.officer_id || '') === String(row.officer_id)
      || String(staff!.id) === String(row.staff_member_id));
    if (!demoStaffActive(staff) || !own) throw new Error('শুধু নিজের বুকিংই বাতিল করতে পারবেন।');
  } else if (role !== 'OWNER') {
    throw new Error('বুকিং শুধু মালিক, অনুমতিপ্রাপ্ত ম্যানেজার বা বুকিংকারী অফিসারই বাতিল করতে পারবেন।');
  }
  row.status = 'cancelled';
  row.cancel_reason = String(input.reason || '').trim();
  row.decision_reason = row.cancel_reason;
  row.cancelled_by_name = input.actorName;
  row.cancelled_by_role = role;
  row.cancelled_at = new Date().toISOString();
  demoAudit({ isDepot: true, actorName: input.actorName, actorRole: role, action: 'officer_booking_cancelled', entityType: 'officer_booking', entityId: row.id, details: { product: row.product_name, officer: row.officer_name, reason: row.cancel_reason } });
  notifyDemoStore();
  return row;
}
export function demoSubmitOfficerCollection(input: {
  staffId: string; dealerId: string; dealerName: string; amount: number;
  paymentMethod?: string; note?: string; date?: string;
}): AnyRow {
  const staff = requireDemoOfficer(input.staffId, 'officer_create_collection', 'আদায় লেখার অনুমতি বন্ধ আছে — মালিকের সঙ্গে যোগাযোগ করুন।');
  const amount = money(input.amount);
  if (!input.dealerId) throw new Error('ডিলার সিলেক্ট করুন।');
  if (amount <= 0) throw new Error('আদায়ের পরিমাণ দিন।');
  const date = input.date || dayStrOf(Date.now());
  const row: AnyRow = {
    id: nextId('colreq'), is_depot: true, business_id: 'demo-depot',
    officer_id: String(staff.officer_id), officer_name: staff.name, staff_member_id: staff.id,
    dealer_id: input.dealerId, dealer_name: input.dealerName,
    party_id: input.dealerId, party_name: input.dealerName,
    amount, payment_method: input.paymentMethod || 'cash', note: input.note || '',
    payment_date: date, requested_date: date, collection_date: date,
    status: 'pending', decision_reason: '', decided_by_name: '',
    created_at: new Date().toISOString(), rawDate: Date.now(),
  };
  demoOfficerCollectionRequests.unshift(row);
  demoAudit({ isDepot: true, actorName: staff.name, actorRole: 'OFFICER', action: 'officer_collection_submitted', entityType: 'officer_collection_request', entityId: row.id, details: { amount, dealer: input.dealerName } });
  notifyDemoStore();
  return row;
}
export function demoDecideOfficerCollection(input: {
  id: string; approve: boolean; reason?: string;
  actorName: string; actorRole: string; actorStaffId?: string;
}): AnyRow {
  const role = requireDemoDecider(input, 'manager_approve_collections', 'আদায় শুধু মালিক বা অনুমতিপ্রাপ্ত ম্যানেজারই অনুমোদন/বাতিল করতে পারবেন।');
  const row = demoOfficerCollectionRequests.find((r) => String(r.id) === String(input.id));
  if (!row) throw new Error('আদায়ের আবেদনটি পাওয়া যাচ্ছে না।');
  if (row.status !== 'pending') throw new Error('আদায়ের আবেদনটি আগেই সিদ্ধান্ত হয়েছে।');
  if (!input.approve && !String(input.reason || '').trim()) throw new Error('বাতিলের কারণ লিখুন।');
  if (input.approve) {
    adjustDealerDue(String(row.dealer_id), -money(row.amount));
    demoOfficerCollections.unshift({
      id: nextId('col'), officer_id: String(row.officer_id), officer_name: row.officer_name,
      dealer_id: row.dealer_id, party_name: row.dealer_name,
      amount: money(row.amount), payment_date: row.payment_date || dayStrOf(Date.now()),
      note: row.note || 'অফিসারের আদায় অনুমোদিত', status: 'approved',
      collection_request_id: row.id, rawDate: Date.now(),
    });
    row.status = 'approved';
  } else {
    row.status = 'rejected';
    row.decision_reason = String(input.reason).trim();
  }
  row.decided_by_name = input.actorName;
  row.decided_by_role = role;
  row.decided_at = new Date().toISOString();
  demoAudit({ isDepot: true, actorName: input.actorName, actorRole: role, action: input.approve ? 'officer_collection_approved' : 'officer_collection_rejected', entityType: 'officer_collection_request', entityId: row.id, details: { amount: row.amount, dealer: row.dealer_name, reason: row.decision_reason || '' } });
  notifyDemoStore();
  return row;
}
export function demoSubmitOfficerReturn(input: {
  staffId: string; dealerId: string; dealerName: string;
  kind: string;
  items: { product_id?: string | number; productId?: string | number; id?: string | number; name?: string; product_name?: string; quantity: number; rate?: number; price?: number }[];
  note?: string;
}): AnyRow {
  const kind = String(input.kind || '').trim().toLowerCase();
  if (kind !== 'return' && kind !== 'damage') throw new Error('রিটার্ন না ড্যামেজ — ধরন সিলেক্ট করুন।');
  const staff = requireDemoOfficer(
    input.staffId,
    kind === 'damage' ? 'officer_damage' : 'officer_create_return',
    kind === 'damage'
      ? 'ড্যামেজ মাল লেখার অনুমতি বন্ধ আছে — মালিকের সঙ্গে যোগাযোগ করুন।'
      : 'রিটার্ন লেখার অনুমতি বন্ধ আছে — মালিকের সঙ্গে যোগাযোগ করুন।',
  );
  if (!input.dealerId) throw new Error('ডিলার সিলেক্ট করুন।');
  const items = (input.items || [])
    .map((i) => {
      const productId = i.product_id ?? i.productId ?? i.id ?? '';
      const product = productId !== '' ? demoProductById(productId) : undefined;
      const quantity = Math.round(Number(i.quantity) || 0);
      const rate = money(i.rate ?? i.price ?? product?.salePrice ?? 0);
      return {
        product_id: String(productId), name: i.name || i.product_name || product?.name || '',
        quantity, rate, total: quantity * rate,
      };
    })
    .filter((i) => i.quantity > 0);
  if (items.length === 0) throw new Error('অন্তত একটি পণ্য দিন।');
  const total = items.reduce((a, i) => a + i.total, 0);
  const row: AnyRow = {
    id: nextId(kind === 'damage' ? 'damage' : 'return'), is_depot: true, business_id: 'demo-depot',
    officer_id: String(staff.officer_id), officer_name: staff.name, staff_member_id: staff.id,
    dealer_id: input.dealerId, dealer_name: input.dealerName,
    party_id: input.dealerId, party_name: input.dealerName,
    kind, items, total_amount: total, total, note: input.note || '',
    status: 'pending', decision_reason: '', decided_by_name: '',
    created_at: new Date().toISOString(), rawDate: Date.now(),
  };
  demoOfficerReturns.unshift(row);
  demoAudit({ isDepot: true, actorName: staff.name, actorRole: 'OFFICER', action: kind === 'damage' ? 'officer_damage_submitted' : 'officer_return_submitted', entityType: 'officer_return', entityId: row.id, details: { kind, total, dealer: input.dealerName } });
  notifyDemoStore();
  return row;
}
export function demoDecideOfficerReturn(input: {
  id: string; approve: boolean; reason?: string;
  actorName: string; actorRole: string; actorStaffId?: string;
}): AnyRow {
  const role = requireDemoDecider(input, 'manager_approve_returns', 'রিটার্ন/ড্যামেজ শুধু মালিক বা অনুমতিপ্রাপ্ত ম্যানেজারই অনুমোদন/বাতিল করতে পারবেন।');
  const row = demoOfficerReturns.find((r) => String(r.id) === String(input.id));
  if (!row) throw new Error('রিটার্ন/ড্যামেজের আবেদনটি পাওয়া যাচ্ছে না।');
  if (row.status !== 'pending') throw new Error('আবেদনটি আগেই সিদ্ধান্ত হয়েছে।');
  if (!input.approve && !String(input.reason || '').trim()) throw new Error('বাতিলের কারণ লিখুন।');
  if (input.approve) {
    // ভালো মাল স্টকে ফেরে (demoProducts-এর stock ঘর); ড্যামেজ ফেরে না।
    if (row.kind === 'return') {
      (row.items || []).forEach((i: AnyRow) => adjustStockAllowNegative(i.product_id, Math.round(Number(i.quantity) || 0)));
    }
    adjustDealerDue(String(row.dealer_id), -money(row.total_amount ?? row.total));
    row.status = 'approved';
  } else {
    row.status = 'rejected';
    row.decision_reason = String(input.reason).trim();
  }
  row.decided_by_name = input.actorName;
  row.decided_by_role = role;
  row.decided_at = new Date().toISOString();
  demoAudit({ isDepot: true, actorName: input.actorName, actorRole: role, action: input.approve ? 'officer_return_approved' : 'officer_return_rejected', entityType: 'officer_return', entityId: row.id, details: { kind: row.kind, total: row.total_amount, dealer: row.dealer_name, reason: row.decision_reason || '' } });
  notifyDemoStore();
  return row;
}
export function demoOfficerStartDay(input: { staffId: string }): AnyRow {
  const staff = requireDemoOfficer(input.staffId, 'officer_day_start', 'দিন শুরুর অনুমতি বন্ধ আছে — মালিকের সঙ্গে যোগাযোগ করুন।');
  const today = dayStrOf(Date.now());
  const existing = demoOfficerDayLogs.find((l) => String(l.officer_id) === String(staff.officer_id)
    && String(l.log_date || l.date || l.day) === today);
  if (existing) { notifyDemoStore(); return existing; }
  const row: AnyRow = {
    id: nextId('daylog'), is_depot: true, business_id: 'demo-depot',
    officer_id: String(staff.officer_id), officer_name: staff.name, staff_member_id: staff.id,
    date: today, log_date: today, day: today, start_date: today,
    started_at: new Date().toISOString(), ended_at: null, status: 'active',
    created_at: new Date().toISOString(), rawDate: Date.now(),
  };
  demoOfficerDayLogs.unshift(row);
  demoAudit({ isDepot: true, actorName: staff.name, actorRole: 'OFFICER', action: 'officer_day_started', entityType: 'officer_day_log', entityId: row.id, details: { date: today } });
  notifyDemoStore();
  return row;
}
export function demoOfficerPostLocation(input: {
  staffId: string; latitude: number; longitude: number;
  address?: string; dealerId?: string; dealerName?: string; note?: string;
}): AnyRow {
  const staff = requireDemoOfficer(input.staffId, 'officer_location', 'অবস্থান পাঠানোর অনুমতি বন্ধ আছে — মালিকের সঙ্গে যোগাযোগ করুন।');
  const latitude = Number(input.latitude);
  const longitude = Number(input.longitude);
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90
    || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    throw new Error('সঠিক অবস্থান পাওয়া যায়নি — আবার চেষ্টা করুন।');
  }
  const row: AnyRow = {
    id: nextId('loc'), is_depot: true, business_id: 'demo-depot',
    officer_id: String(staff.officer_id), officer_name: staff.name, staff_member_id: staff.id,
    latitude, longitude, address: input.address || '',
    dealer_id: input.dealerId || null, dealer_name: input.dealerName || '',
    note: input.note || '', date: dayStrOf(Date.now()),
    recorded_at: new Date().toISOString(), created_at: new Date().toISOString(),
    rawDate: Date.now(),
  };
  demoOfficerLocations.unshift(row);
  demoAudit({ isDepot: true, actorName: staff.name, actorRole: 'OFFICER', action: 'officer_location_posted', entityType: 'officer_location', entityId: row.id, details: { latitude, longitude, dealer: row.dealer_name } });
  notifyDemoStore();
  return row;
}
/** ভূমিকাভিত্তিক অনুমতি সেট (মালিক) — ইতিহাসসহ। */
export function demoSetRolePermission(input: {
  role: string; key: string; value: boolean; actorName: string;
}): AnyRow {
  const role = String(input.role || '').trim().toUpperCase();
  if (!role || !input.key) throw new Error('ভূমিকা ও অনুমতি সিলেক্ট করুন।');
  demoRolePermissions[role] = { ...(demoRolePermissions[role] || {}), [input.key]: input.value };
  demoAudit({ isDepot: demoIsDepotMode(), actorName: input.actorName, actorRole: 'OWNER', action: input.value ? 'role_permission_granted' : 'role_permission_revoked', entityType: 'role', entityId: role, details: { role, key: input.key, value: input.value } });
  notifyDemoStore();
  return { role, key: input.key, value: input.value, permissions: demoRolePermissions[role] };
}

// অনুমতি/অ্যাকাউন্ট বন্ধ-চালু (মালিক) — ইতিহাসসহ।
export function demoSetStaffPermission(input: { staffId: string; key: string; value: boolean; actorName: string }): AnyRow {
  const staff = demoStaffById(input.staffId);
  if (!staff) throw new Error('ইউজার পাওয়া যাচ্ছে না।');
  staff.permissions = { ...(staff.permissions || {}), [input.key]: input.value };
  demoAudit({ isDepot: Boolean(staff.is_depot), actorName: input.actorName, actorRole: 'OWNER', action: input.value ? 'permission_granted' : 'permission_revoked', entityType: 'staff_member', entityId: staff.id, details: { staff: staff.name, key: input.key } });
  notifyDemoStore();
  return staff;
}
export function demoSetStaffAccessStatus(input: { staffId: string; active: boolean; actorName: string }): AnyRow {
  const staff = demoStaffById(input.staffId);
  if (!staff) throw new Error('ইউজার পাওয়া যাচ্ছে না।');
  staff.status = input.active ? 'Active' : 'Blocked';
  demoAudit({ isDepot: Boolean(staff.is_depot), actorName: input.actorName, actorRole: 'OWNER', action: input.active ? 'account_enabled' : 'account_disabled', entityType: 'staff_member', entityId: staff.id, details: { staff: staff.name } });
  notifyDemoStore();
  return staff;
}
export function demoRecordLogin(identity: string): void {
  const staff = demoIdentityStaff(identity);
  if (!staff) return;
  demoAudit({
    isDepot: Boolean(staff.is_depot), actorName: staff.name,
    actorRole: String(staff.role || '').toUpperCase(), action: 'login',
  });
  notifyDemoStore();
}
