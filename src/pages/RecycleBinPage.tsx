import { useState, useEffect, useMemo } from 'react';
import {
  Search, Trash2,
  RotateCcw, AlertTriangle, FileText, ShoppingBag,
  Package, Users, Truck, ChevronDown, Loader2,
  Banknote, X, ArrowRightLeft, RefreshCw, Info, Building2,
} from 'lucide-react';
import { toBangla, formatMoney, toMoney, toSignedMoney, friendlyErrorMessage, localDateStr } from '../lib/utils';
import { useAppContext } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { demoDeletedItems, demoRestoreLoan, demoRestoreLoanPayment, demoLoans, demoLoanPayments, demoRestoreDealerTransferLine, demoRestoreCompanyLedgerLine, demoRestoreDepotTransfer, demoRestoreOfficerTx, demoRestoreStaffMember, demoRestoreRole, demoPermanentDelete, demoStaffMembers, demoForMode } from '../lib/demoData';
import { restoreDealerTransferLine, restoreCompanyLedgerLine, restoreDepotTransfer } from '../lib/transferDelete';
import { showAppToast } from '../components/PremiumToast';
import { PageHeader, InfoTip } from '../components/ui';

interface Props {
  onBack: () => void;
}

export const RECYCLE_TYPES: Record<
  string,
  { label: string; icon: any; table: string; nameField: string; amountField?: string }
> = {
  Sale:      { label: 'বিক্রি',      icon: FileText,        table: 'sales',     nameField: 'receipt_no',   amountField: 'total_amount' },
  Purchase:  { label: 'ক্রয়',         icon: ShoppingBag,     table: 'purchases', nameField: 'challan_no',   amountField: 'total_amount' },
  Product:   { label: 'প্রোডাক্ট',   icon: Package,         table: 'products',  nameField: 'name' },
  Customer:  { label: 'কাস্টমার',   icon: Users,           table: 'customers', nameField: 'name' },
  Supplier:  { label: 'সাপ্লায়ার',   icon: Truck,           table: 'suppliers', nameField: 'name' },
  Expense:   { label: 'খরচ',         icon: Banknote,        table: 'expenses',  nameField: 'expense_type', amountField: 'amount' },
  Dealer:    { label: 'ডিলার',       icon: Users,           table: 'dealers',   nameField: 'name' },
  Depot:     { label: 'ডিপো',         icon: Building2,       table: 'depots',    nameField: 'name' },
  Company:   { label: 'কোম্পানি',    icon: Building2,       table: 'companies', nameField: 'name' },
  Transfer:  { label: 'ট্রান্সফার',   icon: ArrowRightLeft, table: '', nameField: '' },
  Partner:   { label: 'পার্টনার',     icon: Users,           table: 'partners',  nameField: 'name' },
  Officer:   { label: 'অফিসার',       icon: Users,           table: 'employees', nameField: 'name' },
  Cashbox:   { label: 'ক্যাশবক্স এন্ট্রি', icon: Banknote,    table: 'cashbox_transactions', nameField: 'title', amountField: 'amount' },
  Bonus:     { label: 'বোনাস',         icon: Package,         table: 'bonus_entries', nameField: 'party_name' },
  Warranty:  { label: 'ওয়ারেন্টি',    icon: FileText,        table: 'warranty_records', nameField: 'product_name' },
  Market:    { label: 'মার্কেট',       icon: Building2,       table: 'markets',   nameField: 'name' },
  MarketShop:{ label: 'মার্কেটের দোকান', icon: Building2,     table: 'market_shops', nameField: 'name' },
  Category:  { label: 'ক্যাটাগরি',     icon: Package,         table: 'categories', nameField: 'name' },
  Loan:      { label: 'ঋণ',            icon: Banknote,        table: 'loans',     nameField: 'party_name', amountField: 'amount' },
  LoanPayment:{ label: 'ঋণের কিস্তি',  icon: Banknote,        table: 'loan_payments', nameField: 'note', amountField: 'amount' },
  DuePayment:{ label: 'বাকি আদায়/পরিশোধ', icon: Banknote,    table: 'due_payments', nameField: 'party_name', amountField: 'amount' },
  DealerLedger:{ label: 'ডিলার লেজার', icon: FileText,        table: 'depot_dealer_ledger', nameField: 'notes', amountField: 'total_amount' },
  CompanyLedger:{ label: 'কোম্পানি লেজার', icon: FileText,    table: 'depot_company_ledger', nameField: 'notes', amountField: 'amount' },
  PartnerTx: { label: 'পার্টনার লেনদেন', icon: Banknote,      table: 'partner_transactions', nameField: 'note', amountField: 'amount' },
  OfficerTx: { label: 'অফিসার লেনদেন', icon: Banknote,       table: 'officer_transactions', nameField: 'note', amountField: 'amount' },
  Expired:   { label: 'মেয়াদোত্তীর্ণ', icon: Package,         table: 'expired_items', nameField: 'product_name' },
  Notification:{ label: 'নোটিফিকেশন', icon: FileText,        table: 'notifications', nameField: 'title' },
  Role:      { label: 'পদবী',          icon: Users,           table: 'custom_roles', nameField: 'name' },
  Staff:     { label: 'স্টাফ',          icon: Users,           table: 'staff_members', nameField: 'name' },
  Business:  { label: 'ব্যবসা',         icon: Building2,       table: 'businesses',    nameField: 'name' },
  Bank:      { label: 'ব্যাংক',         icon: Banknote,        table: 'banks',         nameField: 'name' },
  OfficerRole:{ label: 'অফিসার পদবী',  icon: Users,           table: 'officer_roles', nameField: 'name' },
};

// ধরন মোড অনুযায়ী আলাদা: ডিপোর ধরন (ডিলার/ট্রান্সফার/বোনাস/
// লেজার) দোকানে নয়, দোকানের ধরন (কাস্টমার/ওয়ারেন্টি/মার্কেট)
// ডিপোতে নয়। অফিসার/কর্মচারী দুই মোডেই নিজের নামে থাকে।
// মার্কেট ও কোম্পানি ডিপোর অংশ, দোকানে নয়।
const DEPOT_ONLY_TYPES = new Set(['Dealer', 'Depot', 'Transfer', 'Bonus', 'DealerLedger', 'CompanyLedger', 'OfficerTx', 'Market', 'MarketShop', 'Company', 'OfficerRole']);
const SHOP_ONLY_TYPES = new Set(['Customer', 'Warranty']);
const typeAllowedInMode = (type: string, isDepot: boolean) =>
  isDepot ? !SHOP_ONLY_TYPES.has(type) : !DEPOT_ONLY_TYPES.has(type);
const typeLabelForMode = (type: string, isDepot: boolean) =>
  type === 'Officer' && !isDepot ? 'কর্মচারী' : (RECYCLE_TYPES[type]?.label || type);

type TransferCfg = {
  nameFn: (row: any) => string;
  fetchRows: (bizId: string) => Promise<any[]>;
};

const TRANSFER_TABLES: Record<string, TransferCfg> = {
  dealer_transfers: {
    nameFn: (r) =>
      r.challan_no
        ? `চালান # ${r.challan_no}`
        : `ডিলার ট্রান্সফার #${String(r.id).slice(0, 6).toUpperCase()}`,
    fetchRows: async (bizId) => {
      const { data } = await supabase
        .from('dealer_transfers')
        .select('*')
        .eq('business_id', bizId)
        .not('deleted_at', 'is', null);
      return data || [];
    },
  },
  internal_transfers: {
    nameFn: (r) =>
      r.vehicle_no
        ? `অভ্যন্তরীণ ট্রান্সফার (গাড়ি: ${r.vehicle_no})`
        : `অভ্যন্তরীণ ট্রান্সফার #${String(r.id).slice(0, 6).toUpperCase()}`,
    fetchRows: async (bizId) => {
      const { data } = await supabase
        .from('internal_transfers')
        .select('*')
        .eq('business_id', bizId)
        .not('deleted_at', 'is', null);
      return data || [];
    },
  },
  depot_transfers: {
    nameFn: (r) =>
      r.driver_name
        ? `ডিপো ট্রান্সফার (ড্রাইভার: ${r.driver_name})`
        : `ডিপো ট্রান্সফার #${String(r.id).slice(0, 6).toUpperCase()}`,
    fetchRows: async (bizId) => {
      // from/to/destination-এ ব্যবসার id-ই থাকে (depots টেবিলের id নয়)।
      const attempts = [
        () => supabase.from('depot_transfers').select('*')
          .or(`from_depot_id.eq.${bizId},destination_depot_id.eq.${bizId},to_depot_id.eq.${bizId}`)
          .not('deleted_at', 'is', null),
        () => supabase.from('depot_transfers').select('*')
          .or(`from_depot_id.eq.${bizId},to_depot_id.eq.${bizId}`)
          .not('deleted_at', 'is', null),
        () => supabase.from('depot_transfers').select('*')
          .eq('from_depot_id', bizId).not('deleted_at', 'is', null),
      ];
      for (const attempt of attempts) {
        const { data, error } = await attempt();
        if (!error) return data || [];
        if (!/does not exist|schema cache/i.test(String(error.message || ''))) return [];
      }
      return [];
    },
  },
};

export default function RecycleBinPage({ onBack }: Props) {
  const { isDemoMode } = useAppContext();
  const { activeBusiness, user } = useAuth();
  const allBizIds = activeBusiness?.id ? [activeBusiness.id] : []; // fix16: শপ/ডিপো সম্পূর্ণ আলাদা — শুধু সক্রিয় ব্যবসা
  const isDepotBiz = isDemoMode
    ? (() => { try { return localStorage.getItem('appMode') === 'depot'; } catch { return false; } })()
    : activeBusiness?.type === 'depot';

  const showToast = showAppToast; // ধাপ ৫: global toast একটাই

  const [items, setItems] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isProcessing, setIsProcessing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterType, setFilterType] = useState('All');
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const [loadWarning, setLoadWarning] = useState('');

  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [isRestoreModalOpen, setIsRestoreModalOpen] = useState(false);
  const [isClearAllModalOpen, setIsClearAllModalOpen] = useState(false);
  const [selectedItem, setSelectedItem] = useState<any>(null);

  /* ============== FETCH ============== */
  const fetchDeletedItems = async () => {
    setIsLoading(true);
    try {
      if (isDemoMode) {
        setItems(
          demoForMode(demoDeletedItems, isDepotBiz)
            .filter((it: any) => typeAllowedInMode(it.type, isDepotBiz))
            .map((it: any) => ({
            ...it,
            rawDeletedAt: new Date(it.deletedAt).getTime(),
          }))
        );
      } else {
        if (!activeBusiness?.id) { setItems([]); return; }
        const bizId = activeBusiness.id;
        setLoadWarning('');
        const failedTypes: string[] = [];
        const simpleTypes = Object.entries(RECYCLE_TYPES).filter(([type, c]) => c.table && type !== 'Business' && typeAllowedInMode(type, isDepotBiz));

        const results = await Promise.all([
          ...simpleTypes.map(async ([type, cfg]) => {
            try {
              // fix16: শুধু সক্রিয় ব্যবসা — business_id কলাম না থাকলে
              // ওই ধরন খালি থাকবে, ছাঁকনি ছাড়া সব ব্যবসার মোছা
              // ডাটা কখনো আনা হবে না।
              const res: any = await supabase
                .from(cfg.table)
                .select('*')
                .in('business_id', allBizIds.length ? allBizIds : [bizId])
                .not('deleted_at', 'is', null);
              const { data, error } = res;
              if (error) { failedTypes.push(typeLabelForMode(type, isDepotBiz)); return []; }
              return (data || []).map((row: any) => ({
                id: row.id,
                type,
                sourceTable: cfg.table,
                // নাম/অঙ্ক আসল field থেকে: বিক্রি receipt_no, ক্রয়
                // challan_no, অঙ্ক total_amount (invoice_no/grand_total
                // নামে কোনো কলাম নেই — আগে নাম/অঙ্ক ফাঁকা আসত)।
                name: type === 'Sale'
                  ? (row.receipt_no ? `বিক্রি রসিদ #${row.receipt_no}` : `বিক্রি #${String(row.id).slice(0, 6).toUpperCase()}`)
                  : type === 'Purchase'
                    ? (row.challan_no ? `ক্রয় চালান #${row.challan_no}` : row.receipt_no ? `ক্রয় রসিদ #${row.receipt_no}` : `ক্রয় #${String(row.id).slice(0, 6).toUpperCase()}`)
                    : row[cfg.nameField] || row.name || row.title || `${cfg.label} (নাম দেওয়া হয়নি)`,
                amount: cfg.amountField ? Number(row[cfg.amountField] || 0) : 0,
                deletedAt: row.deleted_at,
                rawDeletedAt: new Date(row.deleted_at).getTime(),
              }));
            } catch { failedTypes.push(typeLabelForMode(type, isDepotBiz)); return []; }
          }),
          // ব্যবসা: নিজের মোছা ব্যবসা (owner) — business_id নয়, id দিয়ে।
          (async () => {
            if (!user?.id) return [];
            const { data, error } = await supabase.from('businesses').select('*')
              .eq('owner_id', user.id).not('deleted_at', 'is', null);
            if (error) { failedTypes.push('ব্যবসা'); return []; }
            return (data || [])
              .filter((row: any) => (String(row.type) === 'depot') === isDepotBiz)
              .map((row: any) => ({
                id: row.id, type: 'Business', sourceTable: 'businesses',
                name: row.name || 'ব্যবসা (নাম দেওয়া হয়নি)', amount: 0,
                deletedAt: row.deleted_at, rawDeletedAt: new Date(row.deleted_at).getTime(),
              }));
          })(),
          ...(isDepotBiz ? Object.entries(TRANSFER_TABLES) : []).map(async ([tbl, cfg]) => {
            try {
              const rows = await cfg.fetchRows(bizId);
              return rows.map((row: any) => ({
                id: row.id,
                type: 'Transfer',
                sourceTable: tbl,
                name: cfg.nameFn(row),
                amount: Number(row.total_amount || 0),
                deletedAt: row.deleted_at,
                rawDeletedAt: new Date(row.deleted_at).getTime(),
              }));
            } catch { return []; }
          }),
        ]);
        if (failedTypes.length) {
          setLoadWarning(`কিছু ধরন লোড হয়নি (${[...new Set(failedTypes)].join(', ')}) — ওই ধরনের মোছা ডাটা এই তালিকায় নেই। SQL চালানো হয়েছে কিনা দেখে আবার চেষ্টা করুন।`);
        }
        setItems(results.flat().sort((a, b) => b.rawDeletedAt - a.rawDeletedAt));
      }
    } catch (err: any) {
      showToast(friendlyErrorMessage(err, 'ডাটা লোড করা যায়নি — আবার চেষ্টা করুন।'), 'error');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchDeletedItems();
  }, [isDemoMode, activeBusiness?.id]);

  /* ============== FILTER ============== */
  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      const cfg = RECYCLE_TYPES[item.type];
      const q = searchQuery.trim().toLowerCase();
      const matchSearch =
        !q ||
        String(item.name).toLowerCase().includes(q) ||
        (cfg?.label || '').toLowerCase().includes(q) ||
        (item.type || '').toLowerCase().includes(q);
      const matchFilter = filterType === 'All' || item.type === filterType;
      return matchSearch && matchFilter;
    });
  }, [items, searchQuery, filterType]);

  const typeCounts = useMemo(() => {
    const c: Record<string, number> = {};
    items.forEach((i) => { c[i.type] = (c[i.type] || 0) + 1; });
    return c;
  }, [items]);

  const formatDate = (val: string | number) => {
    const d = new Date(val);
    if (isNaN(d.getTime())) return String(val);
    const months = ['জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'];
    const h = d.getHours();
    return `${toBangla(d.getDate())} ${months[d.getMonth()]} ${toBangla(d.getFullYear())}, ${toBangla(h % 12 || 12)}:${toBangla(String(d.getMinutes()).padStart(2, '0'))} ${h < 12 ? 'পূর্বাহ্ণ' : 'অপরাহ্ণ'}`;
  };

  /* ============== ACTIONS ============== */

  const parseCompanyMarker = (note: string) => {
    const m = String(note || '').match(/\[কোম্পানি-হিসাব: id=([^;\]]+)(?:;name=([^;\]]*))?(?:;advance=(\d+);pawna=(\d+);excess=(\d+))?\]/);
    if (!m) return null;
    return {
      id: m[1], name: m[2] || '',
      advance: m[3] !== undefined ? Number(m[3]) : null,
      pawna: m[4] !== undefined ? Number(m[4]) : null,
      excess: m[5] !== undefined ? Number(m[5]) : null,
    };
  };

  // বিক্রি/ক্রয় পুনরুদ্ধার: ডিলিটের (TransactionDetailsPage) ঠিক
  // বিপরীত হিসাব আবার প্রয়োগ হয় — items থেকে স্টক (একই পণ্যের
  // লাইন যোগ করে), পার্টি/ডিলার/কোম্পানির ব্যালেন্স, আর ডিলার/
  // কোম্পানির adjustment লেজার। কোনো ধাপে অনিশ্চয়তা থাকলে
  // (ডিলার খুঁজে না পাওয়া/একাধিক, পার্টি নেই, স্টক ঋণাত্মক হতো)
  // পুনরুদ্ধার বন্ধ করে স্পষ্ট কারণ দেখানো হয় — ভুল হিসাব নয়।
  // মাঝপথে ব্যর্থ হলে প্রয়োগ করা ধাপগুলো উল্টে আগের অবস্থায়
  // ফেরানো হয় (deleted_at-সহ)।
  const restoreSalePurchase = async (item: any) => {
    const isSale = item.type === 'Sale';
    const table = isSale ? 'sales' : 'purchases';
    const itemsTable = isSale ? 'sale_items' : 'purchase_items';
    const fkCol = isSale ? 'sale_id' : 'purchase_id';
    const label = isSale ? 'বিক্রি' : 'ক্রয়';

    const { data: row, error: rowErr } = await supabase.from(table).select('*').eq('id', item.id).maybeSingle();
    if (rowErr) throw rowErr;
    if (!row) throw new Error(`এই ${label}টি আর পাওয়া যাচ্ছে না — তালিকা রিফ্রেশ করে দেখুন।`);
    if (!(row as any).deleted_at) throw new Error(`এই ${label}টি আগেই পুনরুদ্ধার হয়েছে — তালিকা রিফ্রেশ করে দেখুন।`);
    const bizId = (row as any).business_id || activeBusiness?.id;
    const isDepotTx = !!(row as any).is_depot;
    const total = toMoney((row as any).total_amount);
    const paid = toMoney((row as any).paid_amount);
    const receiptLabel = (row as any).receipt_no || (row as any).challan_no || String(item.id).slice(0, 6).toUpperCase();

    const { data: itemRows, error: itemsErr } = await supabase.from(itemsTable).select('*').eq(fkCol, item.id);
    if (itemsErr) throw itemsErr;
    const qtyByProduct = new Map<string, number>();
    (itemRows || []).forEach((it: any) => {
      if (!it.product_id || Number(it.quantity) <= 0) return;
      qtyByProduct.set(String(it.product_id), (qtyByProduct.get(String(it.product_id)) || 0) + Number(it.quantity));
    });

    // পার্টি নির্ধারণ — TransactionDetailsPage.resolveParty-র একই নিয়ম।
    let party: { table: string; id: string; kind: string; marker?: any } | null = null;
    if (isSale && isDepotTx) {
      if ((row as any).dealer_id) {
        party = { table: 'dealers', id: (row as any).dealer_id, kind: 'dealer' };
      } else {
        const m = String((row as any).note || '').match(/ডিলার:\s*([^|]+)/);
        const dealerName = m ? m[1].trim() : '';
        if (!dealerName) throw new Error('এই ডিপো বিক্রির ডিলার খুঁজে পাওয়া যাচ্ছে না (নোটে ডিলারের নাম নেই) — হিসাব মেলানো ছাড়া পুনরুদ্ধার বন্ধ রাখা হলো।');
        const { data: dealerRows, error: dealerErr } = await supabase.from('dealers').select('id, name')
          .eq('business_id', bizId).eq('name', dealerName).is('deleted_at', null);
        if (dealerErr) throw dealerErr;
        if (!dealerRows || dealerRows.length === 0) throw new Error(`ডিলার "${dealerName}" খুঁজে পাওয়া যায়নি — হিসাব মেলানো ছাড়া পুনরুদ্ধার বন্ধ রাখা হলো।`);
        if (dealerRows.length > 1) throw new Error(`"${dealerName}" নামে একাধিক ডিলার আছে — কোনজনের বাকি বদলাবে তা নিশ্চিত নয় বলে পুনরুদ্ধার বন্ধ রাখা হলো।`);
        party = { table: 'dealers', id: dealerRows[0].id, kind: 'dealer' };
      }
    } else if (!isSale) {
      const marker = parseCompanyMarker((row as any).note || '');
      const companyId = (row as any).company_id || marker?.id;
      if (companyId) party = { table: 'companies', id: companyId, kind: 'company', marker };
      else if ((row as any).supplier_id) party = { table: 'suppliers', id: (row as any).supplier_id, kind: 'supplier' };
    } else if ((row as any).customer_id) {
      party = { table: 'customers', id: (row as any).customer_id, kind: 'customer' };
    }

    // ব্যালেন্সের delta: ডিলিটে যা কমেছিল, পুনরুদ্ধারে তাই বাড়ে।
    let delta = 0;
    if (party) {
      delta = party.kind === 'company'
        ? (party.marker && party.marker.advance !== null
            ? party.marker.advance + (party.marker.excess || 0)
            : total)
        : total - paid;
      // পার্টি সত্যিই আছে কি না আগেই যাচাই — না থাকলে বন্ধ।
      const { data: partyRow, error: partyErr } = await supabase.from(party.table)
        .select('id, due_balance').eq('id', party.id).maybeSingle();
      if (partyErr) throw partyErr;
      if (!partyRow) throw new Error('এই লেনদেনের পার্টি আর পাওয়া যাচ্ছে না — হিসাব মেলানো ছাড়া পুনরুদ্ধার বন্ধ রাখা হলো।');
    }

    // স্টক পরিকল্পনা (তাজা স্টকে): বিক্রি ফিরলে স্টক কমে, ক্রয়
    // ফিরলে স্টক বাড়ে। ঋণাত্মক হলে বন্ধ।
    const stockCol = isDepotTx ? 'depot_stock_quantity' : 'stock_quantity';
    const stockPlan: { productId: string; prev: number; next: number }[] = [];
    for (const [productId, qty] of qtyByProduct) {
      const { data: prod, error: prodErr } = await supabase.from('products')
        .select(`id, name, ${stockCol}`).eq('id', productId).maybeSingle();
      if (prodErr) throw prodErr;
      if (!prod) throw new Error('এই লেনদেনের একটি পণ্য আর পাওয়া যাচ্ছে না — স্টক মেলানো ছাড়া পুনরুদ্ধার বন্ধ রাখা হলো।');
      const prev = Number((prod as any)[stockCol] || 0);
      const next = isSale ? prev - qty : prev + qty;
      if (next < 0) throw new Error(`${(prod as any).name || 'পণ্য'}: স্টকে আছে ${toBangla(prev)}টি — এই ${label} পুনরুদ্ধার করলে স্টক ঋণাত্মক হয়ে যেত, বন্ধ রাখা হলো।`);
      stockPlan.push({ productId, prev, next });
    }

    // প্রয়োগ — প্রথমে deleted_at শর্তসহ দাবি (দ্বিগুণ পুনরুদ্ধার
    // আটকাতে), তারপর স্টক/ব্যালেন্স/লেজার; ব্যর্থ হলে সব উল্টো।
    const appliedStock: { productId: string; prev: number }[] = [];
    let appliedBalance: { prev: number } | null = null;
    const appliedLedgers: { table: string; id: string }[] = [];
    let claimed = false;
    try {
      const { data: claimRows, error: claimErr } = await supabase.from(table)
        .update({ deleted_at: null }).eq('id', item.id).not('deleted_at', 'is', null).select('id');
      if (claimErr) throw claimErr;
      if (!claimRows || claimRows.length === 0) throw new Error(`এই ${label}টি আগেই পুনরুদ্ধার হয়েছে — তালিকা রিফ্রেশ করে দেখুন।`);
      claimed = true;

      for (const sp of stockPlan) {
        const { data: updRows, error: stockErr } = await supabase.from('products')
          .update({ [stockCol]: sp.next }).eq('id', sp.productId).select('id');
        if (stockErr) throw stockErr;
        if (!updRows || updRows.length === 0) throw new Error('পণ্যের স্টক আপডেট হয়নি — পুনরুদ্ধার বাতিল করা হলো।');
        appliedStock.push({ productId: sp.productId, prev: sp.prev });
      }

      if (party && delta !== 0) {
        const { data: freshRow, error: freshErr } = await supabase.from(party.table)
          .select('due_balance').eq('id', party.id).single();
        if (freshErr) throw freshErr;
        const freshDue = toSignedMoney((freshRow as any)?.due_balance);
        const { data: updRows, error: balErr } = await supabase.from(party.table)
          .update({ due_balance: freshDue + delta })
          .eq('id', party.id).eq('due_balance', freshDue).select('id');
        if (balErr) throw balErr;
        if (!updRows || updRows.length === 0) throw new Error('পার্টির ব্যালেন্স এর মধ্যে বদলে গেছে — পুনরুদ্ধার বাতিল করা হলো, আবার চেষ্টা করুন।');
        appliedBalance = { prev: freshDue };

        if (party.kind === 'dealer') {
          const { data: ledData, error: ledErr } = await supabase.from('depot_dealer_ledger').insert([{
            business_id: bizId, dealer_id: party.id, product_id: null,
            entry_type: 'adjustment', is_damaged: false, quantity: 0,
            total_amount: delta, paid_amount: 0,
            notes: `লেনদেন পুনরুদ্ধার সমন্বয় (${label} ${receiptLabel}): মোট ৳${total}, জমা ৳${paid}`,
            entry_date: localDateStr(),
          }]).select('id').single();
          if (ledErr) throw ledErr;
          if ((ledData as any)?.id) appliedLedgers.push({ table: 'depot_dealer_ledger', id: (ledData as any).id });
        } else if (party.kind === 'company') {
          const { data: ledData, error: ledErr } = await supabase.from('depot_company_ledger').insert([{
            business_id: bizId, company_id: party.id, dealer_id: null, product_id: null,
            entry_type: 'adjustment', category: 'adjustment', quantity: 0,
            amount: delta,
            notes: `লেনদেন পুনরুদ্ধার সমন্বয় (${label} ${receiptLabel}): মোট ৳${total}, জমা ৳${paid}`,
            entry_date: localDateStr(),
          }]).select('id').single();
          if (ledErr) throw ledErr;
          if ((ledData as any)?.id) appliedLedgers.push({ table: 'depot_company_ledger', id: (ledData as any).id });
          if (party.marker?.pawna) {
            const { data: pawnaData, error: pawnaErr } = await supabase.from('depot_company_ledger').insert([{
              business_id: bizId, company_id: party.id, dealer_id: null, product_id: null,
              entry_type: 'goods_receipt', category: 'goods_receipt', quantity: 0,
              amount: party.marker.pawna,
              notes: `মাল গ্রহণ পুনরুদ্ধার — পাওনা সমন্বয় ফেরত (ক্রয় ${receiptLabel})`,
              entry_date: localDateStr(),
            }]).select('id').single();
            if (pawnaErr) throw pawnaErr;
            if ((pawnaData as any)?.id) appliedLedgers.push({ table: 'depot_company_ledger', id: (pawnaData as any).id });
          }
        }
      }
    } catch (applyErr: any) {
      // ক্ষতিপূরণমূলক rollback — প্রয়োগ করা ধাপ উল্টে, deleted_at ফেরত।
      for (const l of appliedLedgers.reverse()) {
        await supabase.from(l.table).delete().eq('id', l.id);
      }
      if (party && appliedBalance) {
        await supabase.from(party.table).update({ due_balance: appliedBalance.prev }).eq('id', party.id);
      }
      for (const sp of appliedStock.reverse()) {
        await supabase.from('products').update({ [stockCol]: sp.prev }).eq('id', sp.productId);
      }
      if (claimed) {
        await supabase.from(table).update({ deleted_at: (row as any).deleted_at }).eq('id', item.id);
      }
      throw new Error(`পুনরুদ্ধার হয়নি — হিসাব আগের অবস্থায় ফেরানো হয়েছে। ${friendlyErrorMessage(applyErr, 'আবার চেষ্টা করুন।')}`);
    }
  };

  const handleRestore = async () => {
    if (!selectedItem || isProcessing) return;
    setIsProcessing(true);
    try {
      if (!isDemoMode && !activeBusiness?.id) throw new Error('ব্যবসা লোড হয়নি।');
      if (!isDemoMode && activeBusiness?.id) {
        if (selectedItem.type === 'Sale' || selectedItem.type === 'Purchase') {
          await restoreSalePurchase(selectedItem);
        } else if (selectedItem.type === 'Bonus') {
          // বোনাস ডিলিটে স্টক উল্টেছিল — ফেরালে আবার প্রয়োগ।
          const { data: entry, error: entryErr } = await supabase.from('bonus_entries')
            .select('*').eq('id', selectedItem.id).maybeSingle();
          if (entryErr) throw entryErr;
          if (!entry || !(entry as any).deleted_at) throw new Error('বোনাস এন্ট্রিটি আগেই পুনরুদ্ধার হয়েছে — তালিকা রিফ্রেশ করে দেখুন।');
          const { data: bonusItems, error: itemsErr } = await supabase.from('bonus_items')
            .select('*').eq('bonus_entry_id', selectedItem.id);
          const items = itemsErr ? [] : (bonusItems || []);
          const qtyByProduct = new Map<string, number>();
          items.forEach((it: any) => {
            if (!it.product_id) return;
            qtyByProduct.set(String(it.product_id), (qtyByProduct.get(String(it.product_id)) || 0) + Number(it.quantity || 0));
          });
          const applied: { id: string; prev: number }[] = [];
          try {
            const { data: claimRows, error: claimErr } = await supabase.from('bonus_entries')
              .update({ deleted_at: null }).eq('id', selectedItem.id).not('deleted_at', 'is', null).select('id');
            if (claimErr) throw claimErr;
            if (!claimRows?.length) throw new Error('বোনাস এন্ট্রিটি আগেই পুনরুদ্ধার হয়েছে।');
            for (const [productId, qty] of qtyByProduct) {
              const { data: prod, error: prodErr } = await supabase.from('products')
                .select('id, depot_stock_quantity').eq('id', productId).maybeSingle();
              if (prodErr) throw prodErr;
              if (!prod) throw new Error('বোনাসের একটি পণ্য আর পাওয়া যাচ্ছে না — পুনরুদ্ধার বন্ধ রাখা হলো।');
              const prev = Number((prod as any).depot_stock_quantity || 0);
              const next = (entry as any).entry_type === 'inward' ? prev + qty : prev - qty;
              if (next < 0) throw new Error('স্টক ঋণাত্মক হয়ে যেত বলে বোনাস পুনরুদ্ধার বন্ধ রাখা হলো।');
              const { error: stockErr } = await supabase.from('products')
                .update({ depot_stock_quantity: next }).eq('id', productId);
              if (stockErr) throw stockErr;
              applied.push({ id: productId, prev });
            }
          } catch (bonusErr) {
            for (const a of applied.reverse()) {
              await supabase.from('products').update({ depot_stock_quantity: a.prev }).eq('id', a.id);
            }
            await supabase.from('bonus_entries')
              .update({ deleted_at: (entry as any).deleted_at }).eq('id', selectedItem.id);
            throw bonusErr;
          }
        } else if (selectedItem.type === 'DuePayment') {
          // আদায় ডিলিটে দলিল/ব্যালান্স উল্টেছিল — ফেরালে আবার প্রয়োগ।
          const { data: pay, error: payErr } = await supabase.from('due_payments')
            .select('*').eq('id', selectedItem.id).maybeSingle();
          if (payErr) throw payErr;
          if (!pay || !(pay as any).deleted_at) throw new Error('আদায়টি আগেই পুনরুদ্ধার হয়েছে — তালিকা রিফ্রেশ করে দেখুন।');
          const amount = Math.round(Number((pay as any).amount || 0));
          const allocations: { doc_id: string; amount: number }[] =
            Array.isArray((pay as any).allocations) ? (pay as any).allocations : [];
          const docTable = (pay as any).direction === 'in' ? 'sales' : 'purchases';
          const applied: { id: string; paid: number; due: number }[] = [];
          let partyPrev: number | null = null;
          const partyTable = (pay as any).party_kind === 'supplier' ? 'suppliers' : 'customers';
          try {
            for (const a of allocations) {
              const alloc = Math.round(Number(a.amount || 0));
              const { data: doc, error: docErr } = await supabase.from(docTable)
                .select('id, paid_amount, due_amount, deleted_at').eq('id', a.doc_id).maybeSingle();
              if (docErr) throw docErr;
              if (!doc || (doc as any).deleted_at) throw new Error('মূল দলিল পাওয়া যাচ্ছে না — পুনরুদ্ধার বন্ধ রাখা হলো।');
              const paid = Math.round(Number((doc as any).paid_amount || 0));
              const due = Math.round(Number((doc as any).due_amount || 0));
              if (due < alloc) throw new Error('দলিলের বাকি এর মধ্যে বদলে গেছে — পুনরুদ্ধার বন্ধ রাখা হলো।');
              const { data: rows, error } = await supabase.from(docTable)
                .update({ paid_amount: paid + alloc, due_amount: due - alloc })
                .eq('id', a.doc_id).eq('due_amount', (doc as any).due_amount).select('id');
              if (error) throw error;
              if (!rows?.length) throw new Error('দলিল এর মধ্যে বদলে গেছে — আবার চেষ্টা করুন।');
              applied.push({ id: a.doc_id, paid, due });
            }
            if ((pay as any).party_id) {
              const { data: party, error: pErr } = await supabase.from(partyTable)
                .select('due_balance').eq('id', (pay as any).party_id).single();
              if (pErr) throw pErr;
              partyPrev = Math.round(Number((party as any).due_balance || 0));
              const { data: rows, error } = await supabase.from(partyTable)
                .update({ due_balance: partyPrev - amount })
                .eq('id', (pay as any).party_id).eq('due_balance', (party as any).due_balance).select('id');
              if (error) throw error;
              if (!rows?.length) throw new Error('পার্টির ব্যালান্স এর মধ্যে বদলে গেছে — আবার চেষ্টা করুন।');
            }
            const { data: claimRows, error: claimErr } = await supabase.from('due_payments')
              .update({ deleted_at: null }).eq('id', selectedItem.id).not('deleted_at', 'is', null).select('id');
            if (claimErr) throw claimErr;
            if (!claimRows?.length) throw new Error('আদায়টি আগেই পুনরুদ্ধার হয়েছে।');
          } catch (restoreErr) {
            for (const a of applied.reverse()) {
              await supabase.from(docTable).update({ paid_amount: a.paid, due_amount: a.due }).eq('id', a.id);
            }
            if (partyPrev !== null && (pay as any).party_id) {
              await supabase.from(partyTable).update({ due_balance: partyPrev }).eq('id', (pay as any).party_id);
            }
            throw restoreErr;
          }
        } else if (selectedItem.type === 'DealerLedger') {
          // ট্রান্সফার লাইন/অগ্রিম হলে স্টক+বাকি আবার প্রয়োগ হয়;
          // অন্য লেজার এন্ট্রি (পেমেন্ট/রিটার্ন/সমন্বয়) বন্ধ থাকে।
          await restoreDealerTransferLine(selectedItem.id);
        } else if (selectedItem.type === 'CompanyLedger') {
          // fix22 (২১): পাওনা/পেমেন্ট/ড্যামেজ ফেরত হিসাবসহ ফেরে;
          // মাল গ্রহণ/সরাসরি ডেলিভারি কারণসহ বন্ধ।
          await restoreCompanyLedgerLine(selectedItem.id);
        } else if (selectedItem.type === 'Transfer') {
          if (selectedItem.sourceTable === 'depot_transfers') {
            await restoreDepotTransfer(selectedItem.id, allBizIds);
          } else {
            throw new Error('এটি পুরনো ধরনের ট্রান্সফার এন্ট্রি — এর স্টক/বাকির হিসাব জানা নেই বলে সরাসরি ফেরানো বন্ধ রাখা হলো। হিসাব মেলাতে নতুন ট্রান্সফার এন্ট্রি দিন।');
          }
        } else if (selectedItem.type === 'Staff' || selectedItem.type === 'Role') {
          // ফেরানোর আগে দ্বন্দ্ব যাচাই: একই ইমেইলের সক্রিয় স্টাফ /
          // একই নামের সক্রিয় পদবী থাকলে ফেরালে দ্বিগুণ হয়ে যেত।
          const table = selectedItem.type === 'Staff' ? 'staff_members' : 'custom_roles';
          const { data: row, error: rowErr } = await supabase.from(table)
            .select('*').eq('id', selectedItem.id).maybeSingle();
          if (rowErr) throw rowErr;
          if (!row || !(row as any).deleted_at) throw new Error('ডাটাটি আগেই পুনরুদ্ধার হয়েছে — তালিকা রিফ্রেশ করে দেখুন।');
          if (selectedItem.type === 'Staff' && (row as any).email) {
            const escaped = String((row as any).email).replace(/[%_\\]/g, '\\$&');
            const { data: dup, error: dupErr } = await supabase.from('staff_members')
              .select('id').eq('business_id', (row as any).business_id)
              .ilike('email', escaped).is('deleted_at', null).neq('id', selectedItem.id);
            if (dupErr) throw dupErr;
            if (dup?.length) throw new Error(`এই ইমেইলের স্টাফ এখন আছেই — আগে তাকে মুছুন, তারপর এই স্টাফ ফেরান।`);
          }
          if (selectedItem.type === 'Role') {
            const { data: dup, error: dupErr } = await supabase.from('custom_roles')
              .select('id').eq('business_id', (row as any).business_id)
              .eq('name', (row as any).name).is('deleted_at', null).neq('id', selectedItem.id);
            if (dupErr) throw dupErr;
            if (dup?.length) throw new Error(`"${(row as any).name}" নামে পদবী এখন আছেই — আগে সেটির নাম বদলান বা মুছুন, তারপর ফেরান।`);
          }
          const { data: updRows, error } = await supabase.from(table)
            .update({ deleted_at: null }).eq('id', selectedItem.id).not('deleted_at', 'is', null).select('id');
          if (error) throw error;
          if (!updRows?.length) throw new Error('ডাটাটি আগেই পুনরুদ্ধার হয়েছে — তালিকা রিফ্রেশ করে দেখুন।');
        } else {
          const table = selectedItem.sourceTable || RECYCLE_TYPES[selectedItem.type]?.table;
          if (!table) throw new Error('এই ধরনের ডাটা পুনরুদ্ধার করা যাচ্ছে না।');
          const { data: updRows, error } = await supabase.from(table)
            .update({ deleted_at: null }).eq('id', selectedItem.id).not('deleted_at', 'is', null).select('id');
          if (error) throw error;
          if (!updRows || updRows.length === 0) throw new Error('ডাটাটি আগেই পুনরুদ্ধার হয়েছে বা পাওয়া যাচ্ছে না — তালিকা রিফ্রেশ করে দেখুন।');

          // যদি টাইপ 'Partner' হয়, তবে তার লেনদেনগুলোও রিস্টোর করুন
          if (selectedItem.type === 'Partner') {
            // শুধু পার্টনারের সঙ্গে একই সময়ে মোছা লেনদেন ফিরবে —
            // আগে আলাদা মোছা লেনদেন বিনেই থাকবে।
            const { error: childErr } = await supabase
              .from('partner_transactions')
              .update({ deleted_at: null })
              .eq('partner_id', selectedItem.id)
              .eq('deleted_at', selectedItem.deletedAt);
            if (childErr) throw new Error('মূল তথ্য ফিরেছে, কিন্তু পার্টনার লেনদেন ফেরেনি: ' + friendlyErrorMessage(childErr, 'আবার চেষ্টা করুন।'));
          }

          // অফিসার ফেরালে শুধু অফিসারের সাথে একই সময়ে মোছা
          // লেনদেন ফেরে — আগে আলাদাভাবে মোছা লেনদেন বিনেই থাকে।
          if (selectedItem.type === 'Market') {
            // মার্কেটের সঙ্গে মোছা দোকানও ফিরবে (একই সময়; পুরনো
            // মোছায় এক মিনিটের মধ্যে মোছা দোকান)।
            const from = new Date(new Date(selectedItem.deletedAt).getTime() - 60000).toISOString();
            const { error: childErr } = await supabase
              .from('market_shops')
              .update({ deleted_at: null })
              .eq('market_id', selectedItem.id)
              .gte('deleted_at', from)
              .lte('deleted_at', selectedItem.deletedAt);
            if (childErr) throw new Error('মার্কেট ফিরেছে, কিন্তু তার দোকান ফেরেনি: ' + friendlyErrorMessage(childErr, 'আবার চেষ্টা করুন।'));
          }
          if (selectedItem.type === 'Loan') {
            const { error: childErr } = await supabase
              .from('loan_payments')
              .update({ deleted_at: null })
              .eq('loan_id', selectedItem.id)
              .eq('deleted_at', selectedItem.deletedAt);
            if (childErr) throw new Error('ঋণ ফিরেছে, কিন্তু কিস্তি ফেরেনি: ' + friendlyErrorMessage(childErr, 'আবার চেষ্টা করুন।'));
          }
          if (selectedItem.type === 'Officer') {
            const { error: childErr } = await supabase
              .from('officer_transactions')
              .update({ deleted_at: null })
              .eq('employee_id', selectedItem.id)
              .eq('deleted_at', selectedItem.deletedAt);
            if (childErr) throw new Error('মূল তথ্য ফিরেছে, কিন্তু অফিসার লেনদেন ফেরেনি: ' + friendlyErrorMessage(childErr, 'আবার চেষ্টা করুন।'));
          }
        }
      }
      if (isDemoMode && selectedItem.type === 'Loan') demoRestoreLoan(selectedItem.id);
      if (isDemoMode && selectedItem.type === 'LoanPayment') demoRestoreLoanPayment(selectedItem.id);
      if (isDemoMode && selectedItem.type === 'DealerLedger') demoRestoreDealerTransferLine(selectedItem.id);
      if (isDemoMode && selectedItem.type === 'CompanyLedger') demoRestoreCompanyLedgerLine(selectedItem.id);
      if (isDemoMode && selectedItem.type === 'Transfer') demoRestoreDepotTransfer(selectedItem.id);
      if (isDemoMode && selectedItem.type === 'OfficerTx') demoRestoreOfficerTx(selectedItem.id);
      if (isDemoMode && selectedItem.type === 'Staff') {
        const snap = (demoDeletedItems.find((d: any) => String(d.id) === String(selectedItem.id) && d.type === 'Staff') as any)?.row;
        if (snap?.email && demoStaffMembers.some((u: any) =>
          String(u.email || '').toLowerCase() === String(snap.email).toLowerCase() &&
          String(u.business_id) === String(snap.business_id))) {
          throw new Error('এই ইমেইলের স্টাফ এখন আছেই — আগে তাকে মুছুন, তারপর এই স্টাফ ফেরান।');
        }
        demoRestoreStaffMember(selectedItem.id);
      }
      if (isDemoMode && selectedItem.type === 'Role') demoRestoreRole(selectedItem.id);
      setItems((prev) => prev.filter((i) => !(i.id === selectedItem.id && i.type === selectedItem.type)));
      showToast(`"${selectedItem.name}" সম্পূর্ণ তথ্যসহ পুনরুদ্ধার হয়েছে!`, 'success');
      setIsRestoreModalOpen(false);
      setSelectedItem(null);
    } catch (err: any) {
      showToast(friendlyErrorMessage(err), 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleDelete = async () => {
    if (!selectedItem || isProcessing) return;
    setIsProcessing(true);
    try {
      if (!isDemoMode && !activeBusiness?.id) throw new Error('ব্যবসা লোড হয়নি।');
      if (!isDemoMode && activeBusiness?.id) {
        if (selectedItem.type === 'Business') {
          throw new Error('ব্যবসা স্থায়ীভাবে মোছা যাবে না — ফেরাতে চাইলে পুনরুদ্ধার করুন।');
        }
        const table = selectedItem.sourceTable || RECYCLE_TYPES[selectedItem.type]?.table;
        if (!table) throw new Error('এই ধরনের ডাটা মুছা যাচ্ছে না।');
        // যদি পার্টনার হয়, তবে তার ট্রানজেকশন আগে ডিলিট করুন
        if (selectedItem.type === 'Partner') {
          const { error: childErr } = await supabase
            .from('partner_transactions')
            .delete()
            .eq('partner_id', selectedItem.id);
          if (childErr) throw childErr;
        }

        // ✅ যদি অফিসার হয়, তবে তার ট্রানজেকশন আগে ডিলিট করুন
        if (selectedItem.type === 'Officer') {
          const { error: childErr } = await supabase
            .from('officer_transactions')
            .delete()
            .eq('employee_id', selectedItem.id);
          if (childErr) throw childErr;
        }

        // child row আগে — FK-তে মূল row আটকাবে না, orphan-ও থাকবে না।
        const childMap: Record<string, [string, string]> = {
          Sale: ['sale_items', 'sale_id'], Purchase: ['purchase_items', 'purchase_id'],
          Loan: ['loan_payments', 'loan_id'], Bonus: ['bonus_items', 'bonus_entry_id'],
          Market: ['market_shops', 'market_id'],
        };
        if (selectedItem.sourceTable === 'depot_transfers') {
          const { error: childErr } = await supabase.from('depot_transfer_items')
            .delete().eq('transfer_id', selectedItem.id);
          if (childErr && !/does not exist|schema cache/i.test(String(childErr.message || ''))) throw childErr;
        }
        const child = childMap[selectedItem.type];
        if (child) {
          const { error: childErr } = await supabase.from(child[0]).delete().eq(child[1], selectedItem.id);
          if (childErr && !/does not exist|schema cache/i.test(String(childErr.message || ''))) throw childErr;
        }
        const { data: delRows, error } = await supabase.from(table)
          .delete().eq('id', selectedItem.id).not('deleted_at', 'is', null).select('id');
        if (error) throw error;
        if (!delRows || delRows.length === 0) throw new Error('ডাটাটি আগেই মুছে গেছে বা পাওয়া যাচ্ছে না — তালিকা রিফ্রেশ করে দেখুন।');
      }
      if (isDemoMode && selectedItem.type === 'Loan') {
        const li = demoLoans.findIndex((l) => String(l.id) === String(selectedItem.id));
        if (li >= 0) demoLoans.splice(li, 1);
        for (let i = demoLoanPayments.length - 1; i >= 0; i--) {
          if (String(demoLoanPayments[i].loan_id) === String(selectedItem.id)) demoLoanPayments.splice(i, 1);
        }
      }
      if (isDemoMode && selectedItem.type === 'LoanPayment') {
        const pi = demoLoanPayments.findIndex((x) => String(x.id) === String(selectedItem.id));
        if (pi >= 0) demoLoanPayments.splice(pi, 1);
      }
      if (isDemoMode) {
        demoPermanentDelete(selectedItem.type, selectedItem.id);
        const di = demoDeletedItems.findIndex((d: any) => String(d.id) === String(selectedItem.id) && d.type === selectedItem.type);
        if (di >= 0) demoDeletedItems.splice(di, 1);
      }
      setItems((prev) => prev.filter((i) => !(i.id === selectedItem.id && i.type === selectedItem.type)));
      showToast('ডাটা স্থায়ীভাবে মুছে ফেলা হয়েছে!', 'success');
      setIsDeleteModalOpen(false);
      setSelectedItem(null);
    } catch (err: any) {
      showToast(friendlyErrorMessage(err), 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleClearAll = async () => {
    if (isProcessing) return;
    setIsProcessing(true);
    try {
      if (!isDemoMode && !activeBusiness?.id) throw new Error('ব্যবসা লোড হয়নি।');
      if (!isDemoMode && activeBusiness?.id) {
        // ব্যবসা সব-মোছায় যাবে না — শুধু পুনরুদ্ধার।
        const groups = items.filter((it) => it.type !== 'Business').reduce<Record<string, string[]>>((acc, it) => {
          const t = it.sourceTable || RECYCLE_TYPES[it.type]?.table;
          if (t) (acc[t] = acc[t] || []).push(it.id);
          return acc;
        }, {});
        const expected = Object.values(groups).reduce((a, ids) => a + ids.length, 0);
        // পার্টনার/অফিসারের লেনদেন আগে — নাহলে FK-তে মূল row মুছত না।
        if (groups['partners']?.length) {
          const { error: childErr } = await supabase.from('partner_transactions').delete().in('partner_id', groups['partners']);
          if (childErr) throw childErr;
        }
        if (groups['employees']?.length) {
          const { error: childErr } = await supabase.from('officer_transactions').delete().in('employee_id', groups['employees']);
          if (childErr) throw childErr;
        }
        if (groups['depot_transfers']?.length) {
          const { error: childErr } = await supabase.from('depot_transfer_items').delete().in('transfer_id', groups['depot_transfers']);
          if (childErr && !/does not exist|schema cache/i.test(String(childErr.message || ''))) throw childErr;
        }
        // sale/purchase/loan/bonus/market-এর child row আগে
        const clearChildMap: Record<string, [string, string]> = {
          sales: ['sale_items', 'sale_id'], purchases: ['purchase_items', 'purchase_id'],
          loans: ['loan_payments', 'loan_id'], bonus_entries: ['bonus_items', 'bonus_entry_id'],
          markets: ['market_shops', 'market_id'],
        };
        for (const [table, [childTable, fk]] of Object.entries(clearChildMap)) {
          if (!groups[table]?.length) continue;
          const { error: childErr } = await supabase.from(childTable).delete().in(fk, groups[table]);
          if (childErr && !/does not exist|schema cache/i.test(String(childErr.message || ''))) throw childErr;
        }
        let deletedCount = 0;
        for (const [table, ids] of Object.entries(groups)) {
          if (!ids.length) continue;
          const { data: delRows, error } = await supabase.from(table)
            .delete().in('id', ids).not('deleted_at', 'is', null).select('id');
          if (error) {
            await fetchDeletedItems();
            throw new Error(`আংশিক মুছেছে (${toBangla(deletedCount)}টি), বাকিগুলো রয়ে গেছে — ${friendlyErrorMessage(error, 'আবার চেষ্টা করুন।')}`);
          }
          deletedCount += (delRows || []).length;
        }
        if (deletedCount < expected) {
          await fetchDeletedItems();
          throw new Error(`সব মুছেনি — ${toBangla(deletedCount)}টি মুছেছে, ${toBangla(expected - deletedCount)}টি রয়ে গেছে (আগেই মুছে/ফিরে গিয়ে থাকতে পারে)। তালিকা রিফ্রেশ করা হয়েছে।`);
        }
      }
      if (isDemoMode) {
        // শুধু চলতি মোডের আইটেম মুছবে — অন্য মোডের বিন অক্ষত।
        items.forEach((it) => demoPermanentDelete(it.type, it.id));
        const clearIds = new Set(items.map((it) => `${it.type}:${it.id}`));
        for (let i = demoDeletedItems.length - 1; i >= 0; i--) {
          const d: any = demoDeletedItems[i];
          if (clearIds.has(`${d.type}:${d.id}`)) demoDeletedItems.splice(i, 1);
        }
      }
      setItems((prev) => prev.filter((i) => i.type === 'Business'));
      showToast('রিসাইকেল বিন খালি করা হয়েছে (ব্যবসা থাকলে তা রয়ে গেছে — শুধু ফেরানো যাবে)!', 'success');
      setIsClearAllModalOpen(false);
    } catch (err: any) {
      showToast(friendlyErrorMessage(err), 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  /* ============== RENDER ============== */
  return (
    <div className="h-[100dvh] bg-da-depotBg text-da-textDark font-serif flex flex-col overflow-hidden w-full relative">

      {/* হেডার */}
      <PageHeader title="রিসাইকেল বিন" onBack={onBack} onHelp={() => setIsHelpOpen(true)} right={<button onClick={fetchDeletedItems} disabled={isLoading} className="p-1.5 bg-white/10 rounded-lg hover:bg-white/20 transition disabled:opacity-50"><RefreshCw size={18} className={isLoading ? 'animate-spin' : ''} /></button>} />

      <main className="flex-1 overflow-y-auto p-2.5 flex flex-col gap-3 pb-8">
        {loadWarning && (
          <p className="text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">{loadWarning}</p>
        )}
        {/* কন্ট্রোল প্যানেল */}
        <div className="bg-white border border-gray-200 rounded-xl p-2.5 shadow-sm flex flex-col gap-2 shrink-0">
          <div className="flex items-center bg-gray-100 border border-gray-300 rounded-lg px-3 py-2">
            <Search size={18} className="text-gray-400 mr-2" />
            <input
              type="text"
              placeholder="ডিলিট করা ডাটা খুঁজুন..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full outline-none text-sm bg-transparent text-gray-700"
            />
            {searchQuery && (
              <button onClick={() => setSearchQuery('')} className="text-gray-400 hover:text-gray-700"><X size={14} /></button>
            )}
          </div>

          <div className="flex gap-2">
            <div className="relative flex-1">
              <select
                value={filterType}
                onChange={(e) => setFilterType(e.target.value)}
                className="w-full bg-gray-100 border border-gray-300 rounded-lg px-3 py-2 text-sm outline-none appearance-none font-bold text-gray-700 pr-8"
              >
                <option value="All">সব ডাটা ({toBangla(items.length)})</option>
                {Object.entries(RECYCLE_TYPES).filter(([key]) => typeAllowedInMode(key, isDepotBiz)).map(([key]) => (
                  <option key={key} value={key}>
                    {typeLabelForMode(key, isDepotBiz)} ({toBangla(typeCounts[key] || 0)})
                  </option>
                ))}
              </select>
              <ChevronDown size={16} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-500 pointer-events-none" />
            </div>

            {items.length > 0 && (
              <button
                onClick={() => setIsClearAllModalOpen(true)}
                className="bg-red-50 text-red-600 border border-red-200 px-3 rounded-lg font-bold text-xs shadow-sm active:scale-95 transition flex items-center gap-1 shrink-0"
              >
                <Trash2 size={14} /> সব মুছুন
              </button>
            )}
          </div>
        </div>

        {/* স্ট্যাটাস */}
        <div className="flex justify-between items-center px-1 text-xs font-bold text-gray-500">
          <span>দেখানো হচ্ছে: {toBangla(filteredItems.length)} / {toBangla(items.length)} টি</span>
          {filterType !== 'All' && (
            <button onClick={() => setFilterType('All')} className="text-da-depotBlue underline text-[11px]">ফিল্টার রিসেট</button>
          )}
        </div>

        {/* লিস্ট */}
        {isLoading ? (
          <div className="flex flex-col items-center justify-center mt-16 text-gray-400">
            <Loader2 size={32} className="animate-spin text-da-depotBlue" />
            <p className="text-xs font-bold mt-2">লোড হচ্ছে...</p>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="border-2 border-dashed border-gray-300 rounded-xl p-10 flex flex-col items-center justify-center text-center mt-6 bg-white/50">
            <div className="w-20 h-20 bg-gray-100 rounded-full flex items-center justify-center mb-4">
              <Trash2 size={40} className="text-gray-300" />
            </div>
            <h3 className="font-bold text-gray-700 text-base">
              {items.length === 0 ? 'রিসাইকেল বিন খালি' : 'কোনো মিল পাওয়া যায়নি'}
            </h3>
            <p className="text-xs text-gray-500 mt-1">
              {items.length === 0
                ? 'আপনার কোনো ডিলিট করা ডাটা এখানে নেই।'
                : 'সার্চ বা ফিল্টার পরিবর্তন করে দেখুন।'}
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-2 lg:grid lg:grid-cols-2 xl:grid-cols-3 lg:items-start">
            {filteredItems.map((item) => {
              const cfg = RECYCLE_TYPES[item.type];
              const Icon = cfg?.icon || FileText;
              return (
                <div key={`${item.sourceTable || item.type}-${item.id}`} className="bg-white border border-gray-200 rounded-xl p-3 shadow-sm flex flex-col gap-2.5">
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 bg-gray-100 rounded-lg flex items-center justify-center text-gray-600 shrink-0">
                        <Icon size={20} />
                      </div>
                      <div className="min-w-0">
                        <h3 className="font-bold text-sm text-gray-800 truncate">{item.name}</h3>
                        <p className="text-[11px] font-bold text-gray-500 mt-0.5 uppercase tracking-wide">
                          {typeLabelForMode(item.type, isDepotBiz)}
                        </p>
                      </div>
                    </div>
                    {item.amount > 0 && (
                      <span className="font-bold text-sm text-gray-700 shrink-0 pl-2">৳{formatMoney(item.amount)}</span>
                    )}
                  </div>

                  <div className="flex items-center justify-between border-t border-gray-100 pt-2">
                    <span className="text-[11px] text-gray-500 font-medium">ডিলিট: {formatDate(item.deletedAt)}</span>
                    <div className="flex gap-1.5">
                      <button
                        onClick={() => { setSelectedItem(item); setIsRestoreModalOpen(true); }}
                        className="bg-da-depotBg text-da-depotBlue border border-da-depotBlue px-2.5 py-1 rounded text-[11px] font-bold flex items-center gap-1 active:scale-95 transition"
                      >
                        <RotateCcw size={12} /> পুনরুদ্ধার
                      </button>
                      <button
                        onClick={() => { setSelectedItem(item); setIsDeleteModalOpen(true); }}
                        className="bg-red-50 text-red-600 border border-red-200 px-2.5 py-1 rounded text-[11px] font-bold flex items-center gap-1 active:scale-95 transition"
                      >
                        <Trash2 size={12} /> মুছুন
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>

      {/* ========== হেল্প মডাল ========== */}
      {isHelpOpen && (
        <div className="fixed inset-0 bg-black/50 z-[100] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white w-full max-w-sm rounded-2xl overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="bg-da-depotNavy p-3 flex justify-between items-center text-white">
              <h2 className="font-bold text-sm flex items-center gap-2"><Info size={16} /> রিসাইকেল বিন — সাহায্য</h2>
              <button onClick={() => setIsHelpOpen(false)} className="p-1 bg-white/20 rounded-full"><X size={16} /></button>
            </div>
            <div className="p-4 text-xs text-gray-700 flex flex-col gap-2.5 leading-relaxed">
              <p><strong>রিসাইকেল বিন কী?</strong> অন্যান্য পেজ থেকে ডিলিট করা ডাটা (বিক্রি, ক্রয়, প্রোডাক্ট ইত্যাদি) সাময়িকভাবে এখানে জমা থাকে।</p>
              <p><strong>পুনরুদ্ধার:</strong> ডাটাটি আবার মূল জায়গায় ফিরিয়ে আনা হয়।</p>
              <p><strong>স্থায়ীভাবে মুছুন:</strong> ডাটাবেস থেকে চিরতরে মুছে যায় — আর ফেরানো যাবে না।</p>
              <p><strong>সব মুছুন:</strong> রিসাইকেল বিনের সব ডাটা একবারে স্থায়ীভাবে মুছে ফেলে।</p>
              <InfoTip text="টিপস: সার্চ ও ফিল্টার দিয়ে দ্রুত নির্দিষ্ট ডাটা খুঁজে বের করুন।" />
            </div>
            <div className="p-3 border-t bg-gray-50">
              <button onClick={() => setIsHelpOpen(false)} className="w-full bg-da-depotBlue text-white py-2 rounded-xl font-bold text-sm">বুঝেছি</button>
            </div>
          </div>
        </div>
      )}

      {/* ========== পুনরুদ্ধার কনফার্মেশন ========== */}
      {isRestoreModalOpen && selectedItem && (
        <div className="fixed inset-0 bg-black/50 z-[100] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white w-full max-w-xs rounded-2xl overflow-hidden flex flex-col shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="p-5 flex flex-col items-center text-center">
              <div className="w-14 h-14 bg-green-100 rounded-full flex items-center justify-center text-green-600 mb-3">
                <RotateCcw size={28} />
              </div>
              <h2 className="font-bold text-lg text-gray-800">পুনরুদ্ধার করবেন?</h2>
              <p className="text-xs text-gray-600 mt-1">
                আপনি কি <strong>{selectedItem.name}</strong> ডাটাটি পুনরুদ্ধার করতে চান?
                {(selectedItem.type === 'Sale' || selectedItem.type === 'Purchase') && ' স্টক ও পার্টির বাকিও ডিলিটের আগের হিসাবে ফিরে যাবে।'}
                {(selectedItem.type === 'Transfer' || selectedItem.type === 'DealerLedger') && ' স্টক ও ডিলারের বাকিও ডিলিটের আগের হিসাবে ফিরে যাবে।'}
                {selectedItem.type === 'Staff' && ' স্টাফের অ্যাপ অ্যাক্সেস আবার চালু হবে।'}
              </p>
            </div>
            <div className="p-3 border-t bg-gray-50 flex gap-2">
              <button
                onClick={() => { setIsRestoreModalOpen(false); setSelectedItem(null); }}
                disabled={isProcessing}
                className="flex-1 bg-white border border-gray-300 text-gray-700 py-2 rounded-xl font-bold shadow-sm text-sm disabled:opacity-50"
              >বাতিল</button>
              <button
                onClick={handleRestore}
                disabled={isProcessing}
                className="flex-1 bg-da-depotBlue text-white py-2 rounded-xl font-bold shadow-md text-sm flex justify-center items-center gap-1.5 disabled:opacity-60"
              >
                {isProcessing ? <Loader2 size={14} className="animate-spin" /> : <RotateCcw size={14} />} হ্যাঁ, করুন
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========== স্থায়ী ডিলিট কনফার্মেশন ========== */}
      {isDeleteModalOpen && selectedItem && (
        <div className="fixed inset-0 bg-black/50 z-[100] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white w-full max-w-xs rounded-2xl overflow-hidden flex flex-col shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="p-5 flex flex-col items-center text-center">
              <div className="w-14 h-14 bg-red-100 rounded-full flex items-center justify-center text-red-600 mb-3 animate-pulse">
                <AlertTriangle size={28} />
              </div>
              <h2 className="font-bold text-lg text-red-600">স্থায়ীভাবে মুছবেন?</h2>
              <p className="text-xs text-gray-600 mt-1">
                <strong>{selectedItem.name}</strong> ডাটাটি চিরতরে মুছে যাবে এবং আর কখনো ফিরিয়ে আনা যাবে না।
              </p>
            </div>
            <div className="p-3 border-t bg-gray-50 flex gap-2">
              <button
                onClick={() => { setIsDeleteModalOpen(false); setSelectedItem(null); }}
                disabled={isProcessing}
                className="flex-1 bg-white border border-gray-300 text-gray-700 py-2 rounded-xl font-bold shadow-sm text-sm disabled:opacity-50"
              >বাতিল</button>
              <button
                onClick={handleDelete}
                disabled={isProcessing}
                className="flex-1 bg-red-500 text-white py-2 rounded-xl font-bold shadow-md text-sm flex justify-center items-center gap-1.5 disabled:opacity-60"
              >
                {isProcessing ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />} মুছুন
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========== সব মুছুন কনফার্মেশন ========== */}
      {isClearAllModalOpen && (
        <div className="fixed inset-0 bg-black/50 z-[100] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white w-full max-w-xs rounded-2xl overflow-hidden flex flex-col shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="p-5 flex flex-col items-center text-center">
              <div className="w-14 h-14 bg-red-100 rounded-full flex items-center justify-center text-red-600 mb-3 animate-pulse">
                <Trash2 size={28} />
              </div>
              <h2 className="font-bold text-lg text-red-600">সব মুছে ফেলবেন?</h2>
              <p className="text-xs text-gray-600 mt-1">
                রিসাইকেল বিনের সব ডাটা (মোট {toBangla(items.length)} টি) স্থায়ীভাবে মুছে ফেলা হবে।
              </p>
            </div>
            <div className="p-3 border-t bg-gray-50 flex gap-2">
              <button
                onClick={() => setIsClearAllModalOpen(false)}
                disabled={isProcessing}
                className="flex-1 bg-white border border-gray-300 text-gray-700 py-2 rounded-xl font-bold shadow-sm text-sm disabled:opacity-50"
              >বাতিল</button>
              <button
                onClick={handleClearAll}
                disabled={isProcessing}
                className="flex-1 bg-red-500 text-white py-2 rounded-xl font-bold shadow-md text-sm flex justify-center items-center gap-1.5 disabled:opacity-60"
              >
                {isProcessing ? <Loader2 size={14} className="animate-spin" /> : 'হ্যাঁ, সব মুছুন'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}