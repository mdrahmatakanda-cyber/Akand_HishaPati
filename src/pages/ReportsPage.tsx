import { useState, useEffect, useMemo } from 'react';
import { 
  FileText, ChevronLeft, ChevronRight, 
  CalendarDays, TrendingUp, ShoppingBag, Box, Users, 
  UserSquare2, ArrowDownUp, Wallet, Truck, Banknote, 
 ChevronDown, ChevronUp, PlusCircle, MinusCircle, Tag, X, Search, CheckCircle2, Building2, Loader2, Check
} from 'lucide-react';
import { toBangla, formatMoney, inPeriod, periodRangeLabel, stockValueOf, dueAdvanceTotals, profitOf, salesMarginOf, friendlyErrorMessage } from '../lib/utils';
import { useAppContext } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { dedupeProducts, buildProductRelationMaps, attachProductRelations, attachItemsWithProducts, fetchItemsByParentIds, fetchPartyNameMaps, purchasePartyName, fetchPurchasePriceMap, fetchAllPaged } from '../lib/db';
import { demoShopReportRaw } from '../lib/demoData';
import { showAppToast } from '../components/PremiumToast';
import { PageHeader, InfoTip } from '../components/ui';

interface Props {
  onBack: () => void;
  onNavigate: (screen: string) => void;
}

export default function ReportsPage({ onBack, onNavigate }: Props) {
  const { isDemoMode, demoVersion } = useAppContext();
  const { activeBusiness } = useAuth();
  const allBizIds = activeBusiness?.id ? [activeBusiness.id] : []; // fix16: শপ/ডিপো সম্পূর্ণ আলাদা — শুধু সক্রিয় ব্যবসা

  const [activeFilter, setActiveFilter] = useState('month');
  const [isCustomDateOpen, setIsCustomDateOpen] = useState(false);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  
  const [showAllReports, setShowAllReports] = useState(true);
  const [activeProfitTab, setActiveProfitTab] = useState<'category' | 'company'>('category');

  const [selectedReportType, setSelectedReportType] = useState<string | null>(null);
  const [modalSearchQuery, setModalSearchQuery] = useState('');
  const [modalData, setModalData] = useState<any[]>([]);

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [loadWarning, setLoadWarning] = useState('');
  const [retryTick, setRetryTick] = useState(0);
  const [rawData, setRawData] = useState<any>({ sales: [], purchases: [], expenses: [], products: [], customers: [], suppliers: [], partnerCapital: 0 });

  const reportTitles: Record<string, string> = {
    'sale': 'বিক্রির রিপোর্ট', 'purchase': 'ক্রয়ের রিপোর্ট', 'stock': 'স্টকের রিপোর্ট',
    'product': 'পণ্য রিপোর্ট', 'best_customer': 'সেরা কাস্টমার', 'best_employee': 'সেরা কর্মচারী',
    'profit_loss': 'লাভ ক্ষতি রিপোর্ট', 'expense': 'খরচের রিপোর্ট', 'supplier': 'সাপ্লায়ার রিপোর্ট',
    'income': 'আয়ের রিপোর্ট', 'sale_return': 'বেচার রিটাইল রিপোর্ট', 'purchase_return': 'কেনার রিটাইল রিপোর্ট',
  };

  const reportItems = [
    { title: 'বিক্রির রিপোর্ট', icon: TrendingUp, color: 'text-green-600', bg: 'bg-green-100', type: 'sale' },
    { title: 'ক্রয়ের রিপোর্ট', icon: ShoppingBag, color: 'text-da-depotNavy', bg: 'bg-da-depotBg', type: 'purchase' },
    { title: 'স্টকের রিপোর্ট', icon: Box, color: 'text-da-depotNavy', bg: 'bg-da-depotBg', type: 'stock' },
    { title: 'পণ্য রিপোর্ট', icon: Box, color: 'text-da-depotNavy', bg: 'bg-da-depotBg', type: 'product' },
    { title: 'সেরা কাস্টমার', icon: Users, color: 'text-da-depotNavy', bg: 'bg-da-depotBg', type: 'best_customer' },
    { title: 'সেরা কর্মচারী', icon: UserSquare2, color: 'text-da-depotNavy', bg: 'bg-da-depotBg', type: 'best_employee' },
    { title: 'লাভ ক্ষতি রিপোর্ট', icon: ArrowDownUp, color: 'text-red-600', bg: 'bg-red-100', type: 'profit_loss' },
    { title: 'খরচের রিপোর্ট', icon: Wallet, color: 'text-da-depotNavy', bg: 'bg-da-depotBg', type: 'expense' },
    { title: 'সাপ্লায়ার রিপোর্ট', icon: Truck, color: 'text-da-depotNavy', bg: 'bg-da-depotBg', type: 'supplier' },
    { title: 'আয়ের রিপোর্ট', icon: Banknote, color: 'text-emerald-600', bg: 'bg-emerald-100', type: 'income' },
  ];

  useEffect(() => {
    const fetchReportData = async () => {
      setIsLoading(true);
      setLoadError('');
      setLoadWarning('');
      try {
        if (isDemoMode) {
          // ডেমো store-এর ledger থেকে — রিয়েলের একই হিসাব-সূত্র চলে।
          setRawData(demoShopReportRaw());
        } else {
          if (!activeBusiness?.id) throw new Error('ব্যবসা লোড হয়নি — আবার লগইন করে চেষ্টা করুন।');

          // ধাপ ৩ (M-15): দোকান পরিধি (is_depot নয়), মোছা ডাটা বাদ।
          // fix round 8: embed join নয় (FK অপ্রমাণিত) — plain কলাম +
          // আইডি-ম্যাপ। customer_id/supplier_id অবশ্যই আনা হয়, নাহলে
          // সব বাকি "মালিকহীন" ধরে পার্টি ব্যালেন্সের সঙ্গে দ্বিগুণ গোনা হয়।
          const [salesRes, purchasesRes, expensesRes, productsRes, custRes, supRes, partnerRes, catRes, compRes, partyMaps] = await Promise.all([
            fetchAllPaged((f, t) => supabase.from('sales').select('id, customer_id, total_amount, paid_amount, due_amount, discount, sale_date, receipt_no').eq('business_id', activeBusiness.id).or('is_depot.is.null,is_depot.eq.false').is('deleted_at', null).order('id').range(f, t)),
            fetchAllPaged((f, t) => supabase.from('purchases').select('id, supplier_id, company_id, note, total_amount, paid_amount, due_amount, purchase_date, challan_no').eq('business_id', activeBusiness.id).or('is_depot.is.null,is_depot.eq.false').is('deleted_at', null).order('id').range(f, t)),
            fetchAllPaged((f, t) => supabase.from('expenses').select('id, amount, date, expense_type, note').eq('business_id', activeBusiness.id).or('is_depot.is.null,is_depot.eq.false').is('deleted_at', null).order('id').range(f, t)),
            fetchAllPaged((f, t) => supabase.from('products').select('id, name, category_id, company_id, description, image_url, stock_quantity, depot_stock_quantity, purchase_price, sale_price').in('business_id', allBizIds).order('id').range(f, t)),
            fetchAllPaged((f, t) => supabase.from('customers').select('id, name, phone, due_balance, deleted_at').eq('business_id', activeBusiness.id).order('id').range(f, t)),
            fetchAllPaged((f, t) => supabase.from('suppliers').select('id, name, due_balance, deleted_at').eq('business_id', activeBusiness.id).order('id').range(f, t)),
            fetchAllPaged((f, t) => supabase.from('partners').select('*').in('business_id', allBizIds).is('deleted_at', null).order('id').range(f, t)),
            fetchAllPaged((f, t) => supabase.from('categories').select('id, name').in('business_id', allBizIds).order('id').range(f, t)),
            fetchAllPaged((f, t) => supabase.from('companies').select('id, name').in('business_id', allBizIds).order('id').range(f, t)),
            fetchPartyNameMaps(allBizIds),
          ]);
          // সব query-র error চেক — ব্যর্থ হলে নীরব ০ নয়, loadError।
          for (const res of [salesRes, purchasesRes, expensesRes, productsRes, custRes, supRes, partnerRes, catRes, compRes]) {
            if ((res as any).error) throw (res as any).error;
          }
          if (partyMaps.warning) setLoadWarning(partyMaps.warning);

          const shopPartners = (partnerRes.data || []).filter((x: any) => x.is_depot === false);
          const partnerIds = shopPartners.map((x: any) => x.id);
          const partnerTxRes: any = partnerIds.length
            ? await fetchAllPaged((f, t) => supabase.from('partner_transactions').select('amount, transaction_date').in('partner_id', partnerIds).is('deleted_at', null).order('id').range(f, t))
            : { data: [] as any[], error: null };
          if (partnerTxRes.error) throw partnerTxRes.error;
          // মোট ইনভেস্ট = পার্টনার মূলধন (প্রারম্ভিক + পরের বিনিয়োগ) —
          // ডিপো রিপোর্ট/পার্টনার পেজের একই সংজ্ঞা; ক্রয়+স্টক নয়
          // (অবিক্রীত স্টক দুইবার গোনা হতো)।
          const partnerCapital = shopPartners.reduce((a: number, x: any) => a + Number(x.initial_capital || 0), 0)
            + (partnerTxRes.data || []).filter((t: any) => Number(t.amount) > 0).reduce((a: number, t: any) => a + Number(t.amount || 0), 0);

          // আইটেম আলাদা plain query-তে, পণ্যের ক্যাটাগরি/কোম্পানি
          // আইডি-ম্যাপে — আগের embed আকৃতিতেই বসানো হয়।
          const relationMaps = buildProductRelationMaps(productsRes.data || [], catRes.data || [], compRes.data || []);
          const [saleItemsByParent, purchaseItemsByParent] = await Promise.all([
            fetchItemsByParentIds('sale_items', 'sale_id', (salesRes.data || []).map((s: any) => s.id), 'sale_id, product_id, quantity, total'),
            fetchItemsByParentIds('purchase_items', 'purchase_id', (purchasesRes.data || []).map((p: any) => p.id), 'purchase_id, product_id, quantity, total'),
          ]);
          const customerNameById = new Map((custRes.data || []).map((c: any) => [String(c.id), c.name]));
          const sales = attachItemsWithProducts(salesRes.data || [], saleItemsByParent, 'sale_items', relationMaps)
            .map((s: any) => ({
              ...s,
              customers: s.customer_id && customerNameById.get(String(s.customer_id))
                ? { name: customerNameById.get(String(s.customer_id)) }
                : null,
            }));
          const purchases = attachItemsWithProducts(purchasesRes.data || [], purchaseItemsByParent, 'purchase_items', relationMaps)
            .map((p: any) => ({ ...p, suppliers: { name: purchasePartyName(p, partyMaps, 'অজানা') } }));

          // fix16: কেনা দামের ম্যাপ দরকারি product_id ধরে — ম্যাপে
          // নেই এমন আইডিরও (মোছা/পুরনো পণ্য) দাম ক্রয়ের দলিল থেকে
          // খোঁজা হয়; fallback ব্যর্থ হলে কারণ সতর্কবার্তায় দেখায়।
          const neededProductIds = (salesRes.data || []).flatMap((x: any) =>
            (saleItemsByParent.get(String(x.id)) || []).map((i: any) => i.product_id));
          const priceMap = await fetchPurchasePriceMap(activeBusiness.id, neededProductIds);
          // ক্যাশ ব্যালেন্স ক্যাশবক্সের একই নিয়মে (দোকান): ম্যানুয়াল
          // ক্যাশ ইন/আউট + বিক্রি/ক্রয়ের নগদ (আদায়ে প্রয়োগ বাদ) −
          // খরচ + বাকি আদায়/পরিশোধ (আদায়ের তারিখে) + পার্টনার
          // জমা/উত্তোলন + ঋণ/কিস্তি। আগে শুধু বিক্রি−ক্রয়−খরচ ছিল,
          // ক্যাশবক্সের সঙ্গে মিলত না।
          const shopScope = (q: any) => q.or('is_depot.is.null,is_depot.eq.false');
          const [manualCashRes, duePayRes, loanRes, loanPayRes] = await Promise.all([
            fetchAllPaged((f, t) => shopScope(supabase.from('cashbox_transactions').select('amount, is_income, tx_date, created_at').eq('business_id', activeBusiness.id)).is('deleted_at', null).order('id').range(f, t)),
            fetchAllPaged((f, t) => shopScope(supabase.from('due_payments').select('direction, amount, allocations, payment_date').eq('business_id', activeBusiness.id)).is('deleted_at', null).order('id').range(f, t)),
            fetchAllPaged((f, t) => supabase.from('loans').select('id, direction, amount, loan_date').eq('business_id', activeBusiness.id).is('deleted_at', null).order('id').range(f, t)),
            fetchAllPaged((f, t) => supabase.from('loan_payments').select('loan_id, amount, payment_date').eq('business_id', activeBusiness.id).is('deleted_at', null).order('id').range(f, t)),
          ]);
          const duePayments: any[] = duePayRes.error ? [] : (duePayRes.data || []);
          const allocatedByDoc = new Map<string, number>();
          duePayments.forEach((dp: any) => {
            (Array.isArray(dp.allocations) ? dp.allocations : []).forEach((a: any) => {
              const key = String(a?.doc_id || '');
              if (key) allocatedByDoc.set(key, (allocatedByDoc.get(key) || 0) + Number(a?.amount || 0));
            });
          });
          const cashRows: { date: any; amount: number }[] = [];
          (manualCashRes.data || []).forEach((m: any) => cashRows.push({ date: m.tx_date || m.created_at, amount: (m.is_income ? 1 : -1) * Number(m.amount || 0) }));
          (salesRes.data || []).forEach((s: any) => {
            const cash = Math.max(0, Number(s.paid_amount || 0) - (allocatedByDoc.get(String(s.id)) || 0));
            if (cash > 0) cashRows.push({ date: s.sale_date, amount: cash });
          });
          (purchasesRes.data || []).forEach((x: any) => {
            const cash = Math.max(0, Number(x.paid_amount || 0) - (allocatedByDoc.get(String(x.id)) || 0));
            if (cash > 0) cashRows.push({ date: x.purchase_date, amount: -cash });
          });
          (expensesRes.data || []).forEach((e: any) => cashRows.push({ date: e.date, amount: -Number(e.amount || 0) }));
          duePayments.forEach((dp: any) => cashRows.push({ date: dp.payment_date, amount: (dp.direction === 'out' ? -1 : 1) * Math.abs(Number(dp.amount || 0)) }));
          (partnerTxRes.data || []).forEach((t: any) => cashRows.push({ date: t.transaction_date, amount: Number(t.amount || 0) }));
          if (!loanRes.error && !loanPayRes.error) {
            const loanById = new Map((loanRes.data || []).map((l: any) => [String(l.id), l]));
            (loanRes.data || []).forEach((l: any) => cashRows.push({ date: l.loan_date, amount: (l.direction === 'taken' ? 1 : -1) * Number(l.amount || 0) }));
            (loanPayRes.data || []).forEach((pay: any) => {
              const loan: any = loanById.get(String(pay.loan_id));
              if (loan) cashRows.push({ date: pay.payment_date, amount: (loan.direction === 'taken' ? -1 : 1) * Number(pay.amount || 0) });
            });
          }
          setRawData({
            cashRows,
            sales,
            purchases,
            expenses: expensesRes.data || [],
            products: dedupeProducts(attachProductRelations((productsRes.data || []) as any, relationMaps), activeBusiness.id),
            customers: (custRes.data || []).filter((c: any) => !c.deleted_at),
            suppliers: (supRes.data || []).filter((c: any) => !c.deleted_at),
            partnerCapital,
            purchasePriceById: Object.fromEntries(priceMap.entries()),
            priceFallbackError: priceMap.fallbackError || '',
          });
        }
      } catch (error) {
        console.error("Report data fetch error:", error);
        setLoadError(friendlyErrorMessage(error, 'রিপোর্টের তথ্য লোড করা যায়নি — আবার চেষ্টা করুন।'));
      } finally {
        setIsLoading(false);
      }
    };
    fetchReportData();
  }, [isDemoMode, demoVersion, activeBusiness?.id, retryTick]);

  // ধাপ ৩ (M-15/M-16): তারিখ ফিল্টার সত্যিই কাজ করে — বিক্রি/ক্রয়/খরচ/
  // লাভ/ক্যাশ নির্বাচিত পরিধির; স্টক ও বাকি বর্তমান অবস্থা (পরিধি নয়)।
  const periodSales = useMemo(() => (rawData.sales || []).filter((x: any) => !x.deleted_at && inPeriod(x.sale_date, activeFilter, startDate, endDate)), [rawData.sales, activeFilter, startDate, endDate]);
  const periodPurchases = useMemo(() => (rawData.purchases || []).filter((x: any) => !x.deleted_at && inPeriod(x.purchase_date, activeFilter, startDate, endDate)), [rawData.purchases, activeFilter, startDate, endDate]);
  const periodExpenses = useMemo(() => (rawData.expenses || []).filter((x: any) => !x.deleted_at && inPeriod(x.date, activeFilter, startDate, endDate)), [rawData.expenses, activeFilter, startDate, endDate]);

  // লাভের জন্য কেনা দামের ম্যাপ (বর্তমান purchase_price)।
  const purchasePriceMap = useMemo(
    () => new Map<string, number | null>(Object.entries(rawData.purchasePriceById || {})),
    [rawData.purchasePriceById],
  );

  const summaryData = useMemo(() => {
    const totalSales = periodSales.reduce((acc: number, curr: any) => acc + Number(curr.total_amount || 0), 0);
    const totalPurchase = periodPurchases.reduce((acc: number, curr: any) => acc + Number(curr.total_amount || 0), 0);
    const totalExpense = periodExpenses.reduce((acc: number, curr: any) => acc + Number(curr.amount || 0), 0);
    const stockValue = stockValueOf(rawData.products || [], 'shop');
    // বাকি বাকির খাতার একই সংখ্যা: পার্টি ব্যালেন্স (অগ্রিম আলাদা,
    // মোছা বাদ) + মালিকহীন দলিলের বাকি।
    const custTotals = dueAdvanceTotals(rawData.customers || []);
    const supTotals = dueAdvanceTotals(rawData.suppliers || []);
    // মালিকহীন দলিল শুধু পার্টির আইডি না থাকলেই — আইডি থাকলে বাকি
    // পার্টি ব্যালেন্সেই ধরা, এখানে আবার যোগ করলে দ্বিগুণ গোনা হয়
    // (fix round 8; আগে select-এ আইডিই আসত না বলে সবই দ্বিগুণ হতো)।
    const unlinkedReceivable = (rawData.sales || [])
      .filter((x: any) => !x.deleted_at && Number(x.due_amount || 0) > 0 && !x.customer_id)
      .reduce((a: number, x: any) => a + Number(x.due_amount || 0), 0);
    const unlinkedPayable = (rawData.purchases || [])
      .filter((x: any) => !x.deleted_at && Number(x.due_amount || 0) > 0 && !x.supplier_id)
      .reduce((a: number, x: any) => a + Number(x.due_amount || 0), 0);
    const customerDue = custTotals.due + unlinkedReceivable;
    const supplierDue = supTotals.due + unlinkedPayable;
    // লাভের একটাই সূত্র: Σ(বিক্রিমূল্য − কেনা দাম) − ছাড় − খরচ।
    // মোট বিক্রি/মোট ক্রয় কার্ডের অঙ্ক আগের মতোই (sales/purchases মোট)।
    const salesMargin = salesMarginOf(periodSales, purchasePriceMap);
    const totalProfit = profitOf(salesMargin.margin, totalExpense);
    // ক্যাশবক্সের নিয়মে বানানো সারি থেকে নির্বাচিত সময়ের ক্যাশ।
    const actualCashBalance = (rawData.cashRows || [])
      .filter((r: any) => inPeriod(r.date, activeFilter, startDate, endDate))
      .reduce((a: number, r: any) => a + Number(r.amount || 0), 0);
    return {
      cashBalance: actualCashBalance,
      totalInvestment: Number(rawData.partnerCapital || 0),
      totalPurchase, totalSales, totalExpense, totalProfit, stockValue,
      customerDue, supplierDue,
      customerAdvance: custTotals.advance, supplierAdvance: supTotals.advance,
      profitMissingCostLines: salesMargin.missingCostLines,
      profitNoItemSales: salesMargin.noItemSales,
      profitMargin: salesMargin.margin,
      priceFallbackError: rawData.priceFallbackError || '',
    };
  }, [rawData, periodSales, periodPurchases, periodExpenses, purchasePriceMap, activeFilter, startDate, endDate]);

  // ক্যাটাগরি/কোম্পানি ভিত্তিক লাভও একই সূত্রে: বিক্রীত আইটেমের
  // বিক্রিমূল্য − ওই মালের কেনা দাম (purchase_price × পরিমাণ)।
  // "ক্রয়" কলামে এখন বিক্রীত মালের কেনা দাম — সময়ের মোট ক্রয় নয়।
  const groupMarginReports = (groupOf: (item: any) => string) => {
    const map = new Map<string, any>();
    periodSales.forEach((s: any) => {
      s.sale_items?.forEach((item: any) => {
        const name = groupOf(item) || 'অন্যান্য';
        if (!map.has(name)) map.set(name, { name, sales: 0, purchase: 0, profit: 0 });
        const row = map.get(name);
        const qty = Number(item.quantity) || 0;
        const lineTotal = Number(item.total || 0);
        row.sales += lineTotal;
        const ppRaw = item.product_id != null && purchasePriceMap.has(String(item.product_id))
          ? purchasePriceMap.get(String(item.product_id))
          : item.products?.purchase_price;
        if (ppRaw !== null && ppRaw !== undefined && Number.isFinite(Number(ppRaw)) && qty > 0) {
          row.purchase += Number(ppRaw) * qty;
          row.profit += lineTotal - Number(ppRaw) * qty;
        }
      });
    });
    return Array.from(map.values());
  };

  const categoryReports = useMemo(
    () => groupMarginReports((item: any) => item.products?.categories?.name),
    [periodSales, purchasePriceMap],
  );

  const companyReports = useMemo(
    () => groupMarginReports((item: any) => item.products?.companies?.name),
    [periodSales, purchasePriceMap],
  );

  // ক্যাটাগরি/কোম্পানি লাভ মূল লাভের সাথে মেলে: আইটেম-মোটে ছাড়/খরচ
  // থাকে না, তাই পার্থক্যটা "ছাড় ও খরচ সমন্বয়" সারিতে দেখানো হয়।
  const withReconciliation = (rows: any[]) => {
    const groupProfit = rows.reduce((acc, curr) => acc + curr.profit, 0);
    const adjustment = summaryData.totalProfit - groupProfit;
    return adjustment !== 0
      ? [...rows, { name: 'ছাড় ও খরচ সমন্বয়', sales: 0, purchase: 0, profit: adjustment }]
      : rows;
  };
  const categoryReportsReconciled = withReconciliation(categoryReports);
  const companyReportsReconciled = withReconciliation(companyReports);
  const totalCategoryProfit = categoryReportsReconciled.reduce((acc, curr) => acc + curr.profit, 0);
  const totalCompanyProfit = companyReportsReconciled.reduce((acc, curr) => acc + curr.profit, 0);

  const openReportModal = (type: string) => {
    setSelectedReportType(type);
    setModalSearchQuery('');
    
    let dataToSet: any[] = [];
    if (type === 'sale') dataToSet = periodSales;
    else if (type === 'purchase') dataToSet = periodPurchases;
    else if (type === 'expense' || type === 'income') dataToSet = periodExpenses;
    else if (type === 'stock' || type === 'product') dataToSet = rawData.products;
    else if (type === 'best_customer') dataToSet = rawData.customers;
    else if (type === 'supplier') dataToSet = rawData.suppliers;
    
    setModalData(dataToSet);
  };

  const filteredModalData = modalData.filter(item => 
    JSON.stringify(item).toLowerCase().includes(modalSearchQuery.toLowerCase())
  );

  const applyCustomDate = () => {
    if (!startDate || !endDate) return showAppToast('শুরু এবং শেষ তারিখ নির্বাচন করুন', 'error');
    setActiveFilter('custom');
    setIsCustomDateOpen(false);
  };

  return (
    <div className="h-[100dvh] bg-da-depotBg text-da-textDark font-serif flex flex-col overflow-hidden w-full relative">
      
      <style>{`
        @media print {
          @page { size: A4; margin: 10mm; }
          body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          .print-hidden { display: none !important; }
          .print-only { display: block !important; }
        }
      `}</style>

      <div className="flex flex-col h-full print-hidden">
        
        <PageHeader title="দোকান রিপোর্ট" onBack={onBack} onHelp={() => onNavigate('help')} right={<button onClick={() => window.print()} className="p-1.5 bg-white/10 rounded-lg hover:bg-white/20 transition flex items-center gap-1 text-xs font-bold px-2"><FileText size={16} /> প্রিন্ট</button>} />

        <main className="flex-1 overflow-y-auto flex flex-col pb-6 scrollbar-hide">
          
          <div className="bg-da-depotBlue text-white p-3 rounded-2xl shadow-md mx-2 mt-2 shrink-0">
            <div className="flex justify-between items-center mb-1">
              <button aria-label="আগের পরিধি" onClick={() => { const order = ['day', 'month', 'year', 'all']; const i = order.indexOf(activeFilter); setActiveFilter(order[(i <= 0 ? order.length : i) - 1]); }} className="p-1 hover:bg-white/20 rounded-full transition"><ChevronLeft size={20} /></button>
              <span className="text-xs font-medium text-blue-100">
                {activeFilter === 'day' ? 'আজকের রিপোর্ট' : activeFilter === 'month' ? 'এই মাসের রিপোর্ট' : activeFilter === 'year' ? 'এই বছরের রিপোর্ট' : activeFilter === 'custom' ? `${startDate} - ${endDate}` : 'সর্বকালের রিপোর্ট'} • {periodRangeLabel(activeFilter, startDate, endDate)}
              </span>
              <button aria-label="পরের পরিধি" onClick={() => { const order = ['day', 'month', 'year', 'all']; const i = order.indexOf(activeFilter); setActiveFilter(order[(i + 1) % order.length]); }} className="p-1 hover:bg-white/20 rounded-full transition"><ChevronRight size={20} /></button>
            </div>
          </div>

          <div className="flex gap-2 px-2 mt-3 overflow-x-auto scrollbar-hide py-1 flex-nowrap shrink-0">
            <FilterButton title="দিন" isActive={activeFilter === 'day'} onClick={() => setActiveFilter('day')} />
            <FilterButton title="মাস" isActive={activeFilter === 'month'} onClick={() => setActiveFilter('month')} />
            <FilterButton title="বছর" isActive={activeFilter === 'year'} onClick={() => setActiveFilter('year')} />
            <FilterButton title="সব সময়" isActive={activeFilter === 'all'} onClick={() => setActiveFilter('all')} />
            <button onClick={() => setIsCustomDateOpen(true)} className={`flex items-center gap-1 px-3 py-1.5 rounded-lg border text-xs font-bold whitespace-nowrap transition ${activeFilter === 'custom' ? 'bg-da-depotBlue text-white border-da-depotBlue' : 'bg-white text-gray-600 border-gray-300'}`}>
              <CalendarDays size={14} /> কাস্টম
            </button>
          </div>

          <div className="p-2 flex flex-col gap-3">
            
            {isLoading ? (
               <div className="flex justify-center items-center py-10"><Loader2 className="animate-spin text-da-depotBlue" size={32}/></div>
            ) : loadError ? (
              <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-center">
                <p className="text-sm font-bold text-red-700">{loadError}</p>
                <p className="text-[11px] text-red-600 mt-1">তথ্য লোড না হওয়ায় কোনো অঙ্ক দেখানো হচ্ছে না — ০ ধরে নেওয়া হয়নি।</p>
                <button onClick={() => setRetryTick(t => t + 1)} className="mt-3 bg-da-depotBlue text-white text-xs font-bold px-4 py-2 rounded-lg active:scale-95 transition">আবার চেষ্টা করুন</button>
              </div>
            ) : (
              <>
                {loadWarning && (
                  <p className="text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">{loadWarning}</p>
                )}
                <div className="grid grid-cols-3 lg:grid-cols-5 gap-1.5 shrink-0">
                  <SummaryCard title="ক্যাশ ব্যালেন্স (ক্যাশবক্সের নিয়মে)" value={summaryData.cashBalance} icon={Wallet} color="text-da-depotNavy" bg="bg-white" border="border-da-cardBorder" />
                  <SummaryCard title="মোট ইনভেস্ট (পার্টনার মূলধন)" value={summaryData.totalInvestment} icon={Box} color="text-da-depotNavy" bg="bg-white" border="border-da-cardBorder" />
                  <SummaryCard title="মোট ক্রয়" value={summaryData.totalPurchase} icon={ShoppingBag} color="text-da-depotNavy" bg="bg-white" border="border-da-cardBorder" />
                  <SummaryCard title="মোট বিক্রি" value={summaryData.totalSales} icon={TrendingUp} color="text-da-green" bg="bg-white" border="border-da-cardBorder" />
                  <SummaryCard title="মোট খরচ" value={summaryData.totalExpense} icon={Wallet} color="text-da-red" bg="bg-white" border="border-da-cardBorder" />
                  <SummaryCard title="মোট লাভ (বিক্রিমূল্য−কেনা দাম−খরচ)" value={summaryData.totalProfit} icon={CheckCircle2} color="text-da-green" bg="bg-white" border="border-da-cardBorder" />
                  <SummaryCard title="স্টক ভ্যালু (বর্তমান)" value={summaryData.stockValue} icon={Box} color="text-da-depotNavy" bg="bg-white" border="border-da-cardBorder" />
                  <SummaryCard title="কাস্টমার বাকি (বর্তমান)" value={summaryData.customerDue} icon={Users} color="text-da-red" bg="bg-white" border="border-da-cardBorder" />
                  <SummaryCard title="সাপ্লায়ার বাকি (বর্তমান)" value={summaryData.supplierDue} icon={Truck} color="text-da-red" bg="bg-white" border="border-da-cardBorder" />
                </div>

                {(summaryData.customerAdvance > 0 || summaryData.supplierAdvance > 0) && (
                  <p className="text-[11px] font-bold text-gray-500">অগ্রিম (বাকিতে মেশানো নয়): কাস্টমার ৳{formatMoney(summaryData.customerAdvance)} • সাপ্লায়ার ৳{formatMoney(summaryData.supplierAdvance)}</p>
                )}

                {(summaryData.profitMissingCostLines > 0 || summaryData.profitNoItemSales > 0
                  || summaryData.priceFallbackError
                  || (summaryData.totalSales > 0 && summaryData.profitMargin === 0)) && (
                  <p className="text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                    সতর্কতা: {summaryData.profitMissingCostLines > 0 ? `${formatMoney(summaryData.profitMissingCostLines)}টি আইটেমের কেনা দাম পাওয়া যায়নি। ` : ''}
                    {summaryData.profitNoItemSales > 0 ? `${formatMoney(summaryData.profitNoItemSales)}টি বিক্রিতে আইটেমের তথ্য নেই। ` : ''}
                    {summaryData.totalSales > 0 && summaryData.profitMargin === 0 ? 'বিক্রি আছে কিন্তু লাভের হিসাবের ইনপুট (কেনা দাম/আইটেম) পাওয়া যায়নি — লাভ কম দেখাতে পারে। ' : ''}
                    {summaryData.priceFallbackError ? `ক্রয়ের দলিল থেকে কেনা দাম খোঁজা যায়নি (${summaryData.priceFallbackError})। ` : ''}
                    পণ্য তালিকা থেকে ওই পণ্যের কেনা দাম বসিয়ে দিলে লাভে ধরা হবে।
                  </p>
                )}
                <InfoTip text="লাভ = বিক্রিমূল্য − কেনা দাম − ছাড় − খরচ। কেনা দাম পণ্যের বর্তমান ক্রয়মূল্য ধরে হিসাব করা — পুরনো বিক্রির ক্ষেত্রেও বর্তমান দামই প্রযোজ্য।" />

                <div className="grid grid-cols-2 lg:grid-cols-3 gap-2 shrink-0 mt-1">
                  <button onClick={() => onNavigate('cashbox')} className="border border-green-500 text-green-600 bg-green-50 py-2 rounded-lg font-bold text-sm flex items-center justify-center gap-1 active:scale-95 transition">
                    <PlusCircle size={16}/> আয় যোগ করুন
                  </button>
                  <button onClick={() => onNavigate('expense_khata')} className="border border-red-500 text-red-600 bg-red-50 py-2 rounded-lg font-bold text-sm flex items-center justify-center gap-1 active:scale-95 transition">
                    <MinusCircle size={16}/> ব্যয় যোগ করুন
                  </button>
                </div>

                <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden shrink-0">
                  <div className="bg-gray-100 p-2 flex justify-between items-center border-b border-gray-200">
                    <div className="flex bg-da-depotBg p-0.5 rounded-lg shadow-inner w-full">
                      <button
                        onClick={() => setActiveProfitTab('category')}
                        className={`flex-1 py-1.5 text-xs rounded-md font-bold transition flex items-center justify-center gap-1 ${
                          activeProfitTab === 'category' ? 'bg-white shadow-sm text-da-depotBlue' : 'text-gray-500'
                        }`}
                      >
                        <Tag size={14}/> ক্যাটাগরি ভিত্তিক
                      </button>
                      <button
                        onClick={() => setActiveProfitTab('company')}
                        className={`flex-1 py-1.5 text-xs rounded-md font-bold transition flex items-center justify-center gap-1 ${
                          activeProfitTab === 'company' ? 'bg-white shadow-sm text-da-depotBlue' : 'text-gray-500'
                        }`}
                      >
                        <Building2 size={14}/> কোম্পানি ভিত্তিক
                      </button>
                    </div>
                  </div>
                  
                  <div className="p-2 flex flex-col gap-2 animate-in fade-in duration-200">
                    {activeProfitTab === 'category' ? (
                      <>
                        {categoryReportsReconciled.map((cat, idx) => (
                          <div key={idx} className="bg-slate-50 border border-gray-200 rounded-lg p-2.5">
                            <div className="flex justify-between items-center mb-2">
                              <span className="font-bold text-sm text-gray-800 flex items-center gap-1.5"><Tag size={14} className="text-da-depotBlue"/> {cat.name}</span>
                              <span className={`text-xs font-black px-2 py-0.5 rounded ${cat.profit >= 0 ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
                                {cat.profit >= 0 ? 'লাভ' : 'লস'}: ৳{formatMoney(Math.abs(cat.profit))}
                              </span>
                            </div>
                            <div className="grid grid-cols-2 lg:grid-cols-3 gap-2 text-[11px] font-bold text-gray-600">
                              <div className="flex justify-between bg-white p-1.5 rounded border border-gray-100">
                                <span>বিক্রি:</span> <span className="text-green-600">৳{formatMoney(cat.sales)}</span>
                              </div>
                              <div className="flex justify-between bg-white p-1.5 rounded border border-gray-100">
                                <span>কেনা দাম:</span> <span className="text-red-600">৳{formatMoney(cat.purchase)}</span>
                              </div>
                            </div>
                          </div>
                        ))}
                        <div className="bg-da-depotBg border border-green-200 rounded-lg p-2.5 flex justify-between items-center mt-1">
                          <span className="font-bold text-sm text-gray-800">সর্বমোট ক্যাটাগরি লাভ/লস:</span>
                          <span className={`font-black text-base ${totalCategoryProfit >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                            ৳{formatMoney(Math.abs(totalCategoryProfit))}
                          </span>
                        </div>
                      </>
                    ) : (
                      <>
                        {companyReportsReconciled.map((comp, idx) => (
                          <div key={idx} className="bg-slate-50 border border-gray-200 rounded-lg p-2.5">
                            <div className="flex justify-between items-center mb-2">
                              <span className="font-bold text-sm text-gray-800 flex items-center gap-1.5"><Building2 size={14} className="text-da-depotBlue"/> {comp.name}</span>
                              <span className={`text-xs font-black px-2 py-0.5 rounded ${comp.profit >= 0 ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
                                {comp.profit >= 0 ? 'লাভ' : 'লস'}: ৳{formatMoney(Math.abs(comp.profit))}
                              </span>
                            </div>
                            <div className="grid grid-cols-2 lg:grid-cols-3 gap-2 text-[11px] font-bold text-gray-600">
                              <div className="flex justify-between bg-white p-1.5 rounded border border-gray-100">
                                <span>বিক্রি:</span> <span className="text-green-600">৳{formatMoney(comp.sales)}</span>
                              </div>
                              <div className="flex justify-between bg-white p-1.5 rounded border border-gray-100">
                                <span>কেনা দাম:</span> <span className="text-red-600">৳{formatMoney(comp.purchase)}</span>
                              </div>
                            </div>
                          </div>
                        ))}
                        <div className="bg-da-depotBg border border-da-depotBlue/30 rounded-lg p-2.5 flex justify-between items-center mt-1">
                          <span className="font-bold text-sm text-gray-800">সর্বমোট কোম্পানি লাভ/লস:</span>
                          <span className={`font-black text-base ${totalCompanyProfit >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                            ৳{formatMoney(Math.abs(totalCompanyProfit))}
                          </span>
                        </div>
                      </>
                    )}
                  </div>
                </div>

                <div className="bg-gray-100 rounded-xl border border-gray-200 shadow-sm overflow-hidden shrink-0">
                  <div onClick={() => setShowAllReports(!showAllReports)} className="p-2.5 flex justify-between items-center cursor-pointer">
                    <span className="font-bold text-base">সকল রিপোর্ট দেখুন</span>
                    {showAllReports ? <ChevronUp size={20} className="text-gray-600"/> : <ChevronDown size={20} className="text-gray-600"/>}
                  </div>
                  
                  {showAllReports && (
                    <div className="p-2.5 grid grid-cols-3 lg:grid-cols-5 gap-2 bg-white border-t border-gray-200">
                      {reportItems.map((item, idx) => (
                        <button key={idx} onClick={() => openReportModal(item.type)} className="flex flex-col items-center justify-center p-2 rounded-xl border border-gray-100 shadow-sm hover:shadow-md transition bg-white active:scale-95">
                          <div className={`w-10 h-10 rounded-full flex items-center justify-center ${item.bg} ${item.color} mb-1.5`}>
                             <item.icon size={20} />
                          </div>
                          <span className="text-[11px] font-bold text-gray-700 text-center leading-tight">{item.title}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <button onClick={() => window.print()} className="w-full bg-da-depotBlue text-white font-bold py-3 rounded-xl shadow-md flex justify-center items-center gap-2 active:scale-95 transition mt-2">
                   <FileText size={18}/> A4 সাইজে রিপোর্ট প্রিন্ট করুন
                </button>
              </>
            )}
          </div>
        </main>
      </div>

      <div className="hidden print-only w-full bg-white text-black font-serif text-[12px]">
        <div className="text-center border-b-2 border-black pb-2 mb-3">
          <h1 className="text-xl font-bold uppercase">আকন্দ হিসাবপাতি</h1>
          <p className="text-sm">দোকান রিপোর্ট</p>
          <p className="text-xs mt-1">রিপোর্টের সময়কাল: {periodRangeLabel(activeFilter, startDate, endDate)} (দোকান পরিধি; স্টক/বাকি বর্তমান)</p>
        </div>

        <table className="w-full border-collapse border border-black mb-4 text-center">
          <tbody>
            <tr>
              <td className="border border-black p-1 font-bold">ক্যাশ ব্যালেন্স (ক্যাশবক্সের নিয়মে)<br/>৳{formatMoney(summaryData.cashBalance)}</td>
              <td className="border border-black p-1 font-bold">মোট ইনভেস্ট<br/>৳{formatMoney(summaryData.totalInvestment)}</td>
              <td className="border border-black p-1 font-bold">মোট ক্রয়<br/>৳{formatMoney(summaryData.totalPurchase)}</td>
            </tr>
            <tr>
              <td className="border border-black p-1 font-bold">মোট বিক্রি<br/>৳{formatMoney(summaryData.totalSales)}</td>
              <td className="border border-black p-1 font-bold">মোট খরচ<br/>৳{formatMoney(summaryData.totalExpense)}</td>
              <td className="border border-black p-1 font-bold">মোট লাভ<br/>৳{formatMoney(summaryData.totalProfit)}</td>
            </tr>
            <tr>
              <td className="border border-black p-1 font-bold">স্টক ভ্যালু<br/>৳{formatMoney(summaryData.stockValue)}</td>
              <td className="border border-black p-1 font-bold">কাস্টমার বাকি<br/>৳{formatMoney(summaryData.customerDue)}</td>
              <td className="border border-black p-1 font-bold">সাপ্লায়ার বাকি<br/>৳{formatMoney(summaryData.supplierDue)}</td>
            </tr>
          </tbody>
        </table>

        <div className="flex flex-col gap-4">
          <div>
            <h3 className="font-bold border-b border-black mb-1 pb-0.5">ক্যাটাগরি ভিত্তিক লাভ-ক্ষতি</h3>
            <table className="w-full border-collapse border border-black text-left text-[11px]">
              <thead>
                <tr className="bg-gray-100">
                  <th className="border border-black p-1">ক্যাটাগরি</th>
                  <th className="border border-black p-1 text-right">বিক্রি</th>
                  <th className="border border-black p-1 text-right">কেনা দাম</th>
                  <th className="border border-black p-1 text-right">লাভ/লস</th>
                </tr>
              </thead>
              <tbody>
                {categoryReportsReconciled.map((cat, idx) => (
                  <tr key={idx}>
                    <td className="border border-black p-1">{cat.name}</td>
                    <td className="border border-black p-1 text-right">{toBangla(cat.sales)}</td>
                    <td className="border border-black p-1 text-right">{toBangla(cat.purchase)}</td>
                    <td className="border border-black p-1 text-right font-bold">{cat.profit >= 0 ? '+' : '-'}{toBangla(Math.abs(cat.profit))}</td>
                  </tr>
                ))}
                <tr className="font-bold bg-gray-50">
                  <td className="border border-black p-1 text-right" colSpan={3}>সর্বমোট:</td>
                  <td className="border border-black p-1 text-right">{toBangla(Math.abs(totalCategoryProfit))}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <p className="text-[11px] mt-2">লাভ = বিক্রিমূল্য − কেনা দাম − ছাড় − খরচ। কেনা দাম পণ্যের বর্তমান ক্রয়মূল্য ধরে হিসাব করা — পুরনো বিক্রির ক্ষেত্রেও বর্তমান দামই প্রযোজ্য।</p>
        <div className="mt-8 text-center text-[11px] text-gray-600">
          <p>এই রিপোর্টটি আকন্দ হিসাবপাতি থেকে তৈরি</p>
          <p>Printed on: {new Date().toLocaleString('bn-BD')}</p>
        </div>
      </div>

      {selectedReportType && (
        <div className="fixed inset-0 bg-black/60 z-[100] flex justify-center items-end sm:items-center backdrop-blur-sm print-hidden">
          <div className="bg-da-depotBg w-full h-[85dvh] sm:h-[80vh] sm:max-w-md lg:max-w-2xl sm:rounded-2xl rounded-t-2xl overflow-hidden flex flex-col shadow-2xl animate-in slide-in-from-bottom duration-300">
            <div className="bg-da-depotNavy p-3 flex justify-between items-center text-white shrink-0">
              <h2 className="font-bold text-base">{reportTitles[selectedReportType]}</h2>
              <button onClick={() => setSelectedReportType(null)} className="p-1 bg-white/20 rounded-full active:scale-90"><X size={18}/></button>
            </div>

            <div className="p-3 bg-white border-b border-gray-200 shrink-0">
              <div className="bg-gray-50 border border-gray-300 rounded-lg px-3 py-2 flex items-center gap-2">
                <Search size={16} className="text-gray-400" />
                <input type="text" placeholder="খুঁজুন..." value={modalSearchQuery} onChange={e => setModalSearchQuery(e.target.value)} className="w-full outline-none text-sm bg-transparent" />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-2">
              {filteredModalData.length === 0 ? (
                <div className="text-center text-gray-500 mt-10 text-sm">কোনো ডাটা পাওয়া যায়নি</div>
              ) : (
                filteredModalData.map((item, idx) => (
                  <div key={idx} className="bg-white border border-gray-200 rounded-xl p-3 shadow-sm">
                    {selectedReportType === 'sale' && (
                      <>
                        <div className="flex justify-between items-start mb-1">
                          <h3 className="font-bold text-sm text-gray-800">রিসিপ্ট #{item.id.substring(0,6).toUpperCase()}</h3>
                          <span className="font-black text-green-600">৳{formatMoney(item.total_amount)}</span>
                        </div>
                        <p className="text-xs text-gray-600">কাস্টমার: {item.customers?.name || 'সাধারণ কাস্টমার'}</p>
                        <div className="flex justify-between items-center mt-1 text-[11px] text-gray-500">
                          <span>{new Date(item.sale_date).toLocaleDateString('bn-BD')}</span>
                          <span className={`font-bold ${item.due_amount > 0 ? 'text-red-500' : 'text-green-500'}`}>{item.due_amount > 0 ? 'বাকি' : 'পরিশোধিত'}</span>
                        </div>
                      </>
                    )}
                    {selectedReportType === 'purchase' && (
                      <>
                        <div className="flex justify-between items-start mb-1">
                          <h3 className="font-bold text-sm text-gray-800">চালান #{item.challan_no || item.id.substring(0,6).toUpperCase()}</h3>
                          <span className="font-black text-red-600">৳{formatMoney(item.total_amount)}</span>
                        </div>
                        <p className="text-xs text-gray-600">সাপ্লায়ার: {item.suppliers?.name || 'অজানা'}</p>
                        <div className="flex justify-between items-center mt-1 text-[11px] text-gray-500">
                          <span>{new Date(item.purchase_date).toLocaleDateString('bn-BD')}</span>
                          <span className={`font-bold ${item.due_amount > 0 ? 'text-red-500' : 'text-green-500'}`}>{item.due_amount > 0 ? 'বাকি' : 'পরিশোধিত'}</span>
                        </div>
                      </>
                    )}
                    {(selectedReportType === 'stock' || selectedReportType === 'product') && (
                      <>
                        <div className="flex justify-between items-start mb-1">
                          <h3 className="font-bold text-sm text-gray-800">{item.name}</h3>
                          <span className="font-black text-da-depotBlue">৳{formatMoney(item.sale_price || 0)}</span>
                        </div>
                        <p className="text-xs text-gray-600">ক্যাটাগরি: {item.categories?.name} | স্টক: {toBangla(item.stock_quantity)}</p>
                        <div className="flex gap-2 text-xs font-bold mt-1">
                          <span className="text-green-600">বিক্রয়: ৳{formatMoney(item.sale_price || 0)}</span>
                          <span className="text-red-600">ক্রয়: ৳{formatMoney(item.purchase_price || 0)}</span>
                        </div>
                      </>
                    )}
                    {(selectedReportType === 'best_customer' || selectedReportType === 'supplier') && (
                      <>
                        <div className="flex justify-between items-start mb-1">
                          <h3 className="font-bold text-sm text-gray-800">{item.name}</h3>
                          <span className="font-black text-da-depotBlue">৳{formatMoney(item.due_balance || 0)}</span>
                        </div>
                        <p className="text-xs text-gray-600">{toBangla(item.phone || '')}</p>
                      </>
                    )}
                    {selectedReportType === 'expense' && (
                      <>
                        <div className="flex justify-between items-start mb-1">
                          <h3 className="font-bold text-sm text-gray-800">{item.reason}</h3>
                          <span className="font-black text-red-600">৳{formatMoney(item.amount)}</span>
                        </div>
                        <p className="text-xs text-gray-600">{item.note || 'নোট নেই'}</p>
                        <p className="text-[11px] text-gray-500 mt-1">{new Date(item.date).toLocaleDateString('bn-BD')}</p>
                      </>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {isCustomDateOpen && (
        <div className="fixed inset-0 bg-black/50 z-[100] flex items-center justify-center p-4 backdrop-blur-sm print-hidden">
          <div className="bg-white rounded-2xl w-full max-w-xs overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="bg-da-depotBlue p-3 flex justify-between items-center text-white">
              <h2 className="font-bold text-sm flex items-center gap-2"><CalendarDays size={16}/> তারিখ নির্বাচন</h2>
              <button onClick={() => setIsCustomDateOpen(false)} className="p-1 bg-white/20 rounded-full"><X size={16}/></button>
            </div>
            <div className="p-4 flex flex-col gap-3">
              <div>
                <label className="text-xs font-bold text-gray-600 mb-1 block">শুরুর তারিখ</label>
                <input type="date" lang="bn-BD" value={startDate} onChange={e => setStartDate(e.target.value)} className="w-full border border-gray-300 rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" />
              </div>
              <div>
                <label className="text-xs font-bold text-gray-600 mb-1 block">শেষ তারিখ</label>
                <input type="date" lang="bn-BD" value={endDate} onChange={e => setEndDate(e.target.value)} className="w-full border border-gray-300 rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" />
              </div>
            </div>
            <div className="p-3 border-t bg-gray-50 flex gap-2">
              <button onClick={() => setIsCustomDateOpen(false)} className="flex-1 bg-white border border-gray-300 text-gray-700 py-2 rounded-xl font-bold">বাতিল</button>
              <button onClick={applyCustomDate} className="flex-1 bg-da-depotBlue text-white py-2 rounded-xl font-bold shadow-md flex justify-center items-center gap-1"><Check size={16}/> অ্যাপ্লাই</button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}

function FilterButton({ title, isActive, onClick }: { title: string, isActive: boolean, onClick: () => void }) {
  return (
    <button onClick={onClick} className={`px-4 py-1.5 rounded-lg border text-xs font-bold whitespace-nowrap transition ${isActive ? 'bg-da-depotBlue text-white border-da-depotBlue' : 'bg-white text-gray-600 border-gray-300'}`}>
      {title}
    </button>
  );
}

function SummaryCard({ title, value, icon: Icon, color, bg, border }: { title: string, value: number, icon: any, color: string, bg: string, border: string }) {
  return (
    <div className={`${bg} border ${border} rounded-xl p-1.5 flex flex-col items-center justify-center min-w-0 shadow-sm`}>
      <span className={`flex items-center justify-center gap-0.5 w-full min-w-0 text-[11px] sm:text-[11px] font-bold ${color}`}>
        <Icon size={10} strokeWidth={2.5} className="shrink-0" /> <span className="truncate">{title}</span>
      </span>
      <span className={`text-[11px] sm:text-[12px] font-black ${color} truncate w-full text-center mt-0.5`}>৳{formatMoney(value)}</span>
    </div>
  );
}