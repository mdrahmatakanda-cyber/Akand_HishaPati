import { useState, useEffect } from 'react';
import {
  Printer, TrendingUp, ShoppingBag, Banknote, Truck,
  Target, CalendarDays, X, ChevronRight, Check, Loader2, Wallet
} from 'lucide-react';
import { formatMoney, formatDate, numberToWordsBn, friendlyErrorMessage, salesMarginOf, dealerLedgerMarginOf, profitOf } from '../../lib/utils';
import { useAppContext } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';
import { dedupeNamed, fetchPartyNameMaps, purchasePartyName, purchaseMatchesCompany, fetchCustomerNameMap, fetchItemsByParentIds, fetchProductRelationMaps, attachItemsWithProducts, fetchDealerLedgerForProfit, fetchPurchasePriceMap, fetchAllPaged } from '../../lib/db';
import { demoCompaniesList, demoCategories, demoDepotReportFor, demoForMode, demoOfficers, demoOfficerOrders, demoOfficerTargetFor } from '../../lib/demoData';
import { showAppToast } from '../../components/PremiumToast';
import TransactionDetailsPage from '../TransactionDetailsPage';
import { ReceiptModal, type ReceiptData } from '../ReceiptModal';
import { PageHeader, InfoTip } from '../../components/ui';

interface Props {
  onBack: () => void;
  onNavigate?: (screen: string) => void;
}

export default function DepotReportsPage({ onBack, onNavigate }: Props) {
  const { isDemoMode, demoVersion } = useAppContext();
  const { activeBusiness } = useAuth();

  const [isLoading, setIsLoading] = useState(true);
  const [loadWarning, setLoadWarning] = useState('');
  const [reportData, setReportData] = useState<any>({
    totalSales: 0, totalPurchases: 0, totalExpenses: 0,
    totalInvestment: 0, transportIn: 0, transportOut: 0, transportSurplus: 0, totalProfit: 0,
    profitBreakdown: null,
  });

  const [selectedPeriod, setSelectedPeriod] = useState<'TODAY' | 'WEEK' | 'MONTH' | 'CUSTOM'>('MONTH');
  const [isCustomDateOpen, setIsCustomDateOpen] = useState(false);
  const [tempStartDate, setTempStartDate] = useState('');
  const [tempEndDate, setTempEndDate] = useState('');

  const [companies, setCompanies] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [selectedCompany, setSelectedCompany] = useState('All');
  const [selectedCategory, setSelectedCategory] = useState('All');

  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [detailType, setDetailType] = useState<{ key: string; title: string } | null>(null);
  // বিস্তারিত লিস্ট স্টেট
  const [detailListData, setDetailListData] = useState<any[]>([]);
  const [detailTotalCount, setDetailTotalCount] = useState<number | null>(null);
  const [isDetailLoading, setIsDetailLoading] = useState(false);
  
  // মূল পেজের সাম্প্রতিক লেনদেন স্টেট
  const [recentTransactions, setRecentTransactions] = useState<any[]>([]);
  // অফিসারভিত্তিক সারাংশ: টার্গেট, অনুমোদিত অর্ডার (নির্বাচিত সময়), পেন্ডিং।
  const [officerSummary, setOfficerSummary] = useState<any[]>([]);

  // ✅ যেকোনো লেনদেনের পূর্ণাঙ্গ বিস্তারিত দেখার স্টেট
  const [selectedTx, setSelectedTx] = useState<{ id: string; type: 'sale' | 'purchase' } | null>(null);
  const [selectedExpenseReceipt, setSelectedExpenseReceipt] = useState<ReceiptData | null>(null);

  // Wave 3 (10g) — সময়ের সীমা স্থানীয় (local) তারিখে, UTC toISOString
  // নয়: toISOString() UTC-তে নিয়ে যায় বলে ঢাকার ভোরের লেনদেন আগের
  // দিনে পড়ে যেত। একই রেঞ্জ মূল রিপোর্ট ও বিস্তারিত—দুটোতেই চলে।
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const localDateStr = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const localDateTimeStr = (d: Date) => `${localDateStr(d)}T${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
  const getPeriodRange = (): { start: Date; end: Date } => {
    const now = new Date();
    const start = new Date(now);
    const end = new Date(now);
    if (selectedPeriod === 'TODAY') start.setHours(0, 0, 0, 0);
    else if (selectedPeriod === 'WEEK') { start.setDate(start.getDate() - 6); start.setHours(0, 0, 0, 0); } // আজসহ মোট ৭ দিন — ড্যাশবোর্ডের একই সংজ্ঞা
    else if (selectedPeriod === 'MONTH') { start.setDate(1); start.setHours(0, 0, 0, 0); }
    else if (selectedPeriod === 'CUSTOM' && tempStartDate && tempEndDate) {
      start.setTime(new Date(tempStartDate + 'T00:00:00').getTime());
      end.setTime(new Date(tempEndDate + 'T23:59:59').getTime());
    }
    return { start, end };
  };
  // 10e — লেবেল সংজ্ঞার সাথে সৎ: WEEK = গত ৭ দিন, MONTH = চলতি মাস।
  const periodLabel = selectedPeriod === 'TODAY' ? 'আজ' : selectedPeriod === 'WEEK' ? 'গত ৭ দিন' : selectedPeriod === 'MONTH' ? 'চলতি মাস' : `${formatDate(tempStartDate)} - ${formatDate(tempEndDate)}`;

  const openExpenseReceipt = (item: any) => {
    const d = item.date || item.created_at || new Date().toISOString();
    const formattedDate = typeof d === 'string' && d.includes('/') ? d : formatDate(d);
    const amt = Number(item.amount || item.total_amount || 0);

    const rData: ReceiptData = {
      type: 'expense',
      invoiceNo: `EXP-${String(item.id || '001').slice(-5).toUpperCase()}`,
      date: formattedDate,
      status: 'পরিশোধিত',
      shopName: activeBusiness?.name || 'আকন্দ হিসাবপাতি',
      shopAddress: (activeBusiness as any)?.address || '',
      shopPhone: (activeBusiness as any)?.phone || '',
      shopEmail: (activeBusiness as any)?.email || '',
      customerName: item.for_whom || item.title || 'ডিপো খরচ',
      proprietor: '—',
      customerPhone: '—',
      customerAddress: '—',
      marketName: '—',
      officerName: item.employee_name || 'ম্যানেজার',
      officerPhone: '—',
      officerEmail: '—',
      receiptTime: formattedDate,
      vehicleNo: '—',
      driverName: '—',
      driverPhone: '—',
      transportRent: 0,
      items: [{
        id: '1',
        name: item.expense_type || item.title || 'ডিপো খরচ',
        category: 'খরচ',
        quantity: 1,
        unit: 'টি',
        unitPrice: amt,
        totalPrice: amt
      }],
      totalBags: 0,
      totalPieces: 1,
      subtotal: amt,
      discount: 0,
      grandTotal: amt,
      paidAmount: amt,
      dueAmount: 0,
      paidInWords: numberToWordsBn(amt),
      note: item.note || ''
    };
    setSelectedExpenseReceipt(rData);
  };

  const allBizIds = activeBusiness?.id ? [activeBusiness.id] : []; // fix16: শপ/ডিপো সম্পূর্ণ আলাদা — শুধু সক্রিয় ব্যবসা

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { start, end } = getPeriodRange();
        let officers: any[] = [];
        let orders: any[] = [];
        if (isDemoMode) {
          officers = demoOfficers.map((o: any) => ({ id: o.id, name: o.name, target_amount: demoOfficerTargetFor(String(o.id)) }));
          orders = demoOfficerOrders;
        } else if (activeBusiness?.id) {
          const [empRes, ordRes] = await Promise.all([
            fetchAllPaged((f, t) => supabase.from('employees').select('id, name, target_amount').eq('business_id', activeBusiness.id).is('deleted_at', null).order('id').range(f, t)),
            fetchAllPaged((f, t) => supabase.from('officer_orders').select('officer_id, officer_name, total_amount, status, created_at').eq('business_id', activeBusiness.id).order('id').range(f, t)),
          ]);
          officers = empRes.error ? [] : (empRes.data || []);
          orders = ordRes.error ? [] : (ordRes.data || []);
        }
        const rows = officers.map((o: any) => {
          const mine = orders.filter((x: any) => String(x.officer_id) === String(o.id));
          const approved = mine.filter((x: any) => x.status === 'approved'
            && new Date(x.created_at).getTime() >= start.getTime()
            && new Date(x.created_at).getTime() <= end.getTime())
            .reduce((a: number, x: any) => a + Number(x.total_amount || 0), 0);
          const pending = mine.filter((x: any) => x.status === 'pending').length;
          const target = Number(o.target_amount || 0);
          return { id: o.id, name: o.name, target, approved, pending, pct: target > 0 ? Math.round((approved / target) * 100) : null };
        });
        if (!cancelled) setOfficerSummary(rows);
      } catch { if (!cancelled) setOfficerSummary([]); }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDemoMode, demoVersion, activeBusiness?.id, selectedPeriod, tempStartDate, tempEndDate]);

  // বিস্তারিত মডাল ডাটা লোড
  useEffect(() => {
    if (!isDetailModalOpen || !detailType) return;
    const fetchDetails = async () => {
      setIsDetailLoading(true);
      try {
        if (detailType.key === 'profit') {
          // লাভ = বিক্রিমূল্য − কেনা দাম − খরচ; ভাঙনটা সেইভাবেই দেখানো হয়।
          const bd = reportData.profitBreakdown || {};
          setDetailListData([
            { id: 'pr1', label: 'ডিপো বিক্রির লাভ (বিক্রিমূল্য − কেনা দাম − ছাড়) (+)', value: bd.salesMargin ?? 0 },
            { id: 'pr6', label: 'ডিলারে পাঠানো মালের লাভ (বিক্রিমূল্য − কেনা দাম) (+)', value: bd.dispatchMargin ?? 0 },
            { id: 'pr7', label: 'ডিলার রিটার্নে কমে যাওয়া লাভ (-)', value: -(bd.returnMargin ?? 0) },
            { id: 'pr3', label: (selectedCompany !== 'All' || selectedCategory !== 'All') ? 'মোট ডিপো খরচ (অনির্বাচিত মোট — খরচে কোম্পানি/ক্যাটাগরি ফিল্টার প্রযোজ্য নয়) (-)' : 'মোট ডিপো খরচ (-)', value: -reportData.totalExpenses },
            { id: 'pr5', label: 'নিট লাভ (ডিপো পরিধি, নির্বাচিত সময়)', value: reportData.totalProfit },
            { id: 'pr4', label: 'গাড়ি ভাড়া উদ্বৃত্ত (আলাদা হিসাব — লাভে যোগ হয় না)', value: reportData.transportSurplus },
            ...((bd.missingCostLines > 0 || bd.noItemSales > 0 || bd.priceFallbackError
              || (((reportData.totalSales || 0) > 0 || (bd.dispatchValue || 0) > 0)
                && (bd.salesMargin || 0) === 0 && (bd.dispatchMargin || 0) === 0)) ? [{
              id: 'pr8',
              label: `সতর্কতা: ${bd.missingCostLines > 0 ? `${bd.missingCostLines}টি লাইনের কেনা দাম পাওয়া যায়নি। ` : ''}${bd.noItemSales > 0 ? `${bd.noItemSales}টি বিক্রিতে আইটেমের তথ্য নেই। ` : ''}${bd.priceFallbackError ? `ক্রয়ের দলিল থেকে কেনা দাম খোঁজা যায়নি (${bd.priceFallbackError})। ` : ''}লাভ কম দেখাতে পারে — পণ্য তালিকা থেকে ওই পণ্যের কেনা দাম বসিয়ে দিলে লাভে ধরা হবে।`,
              value: 0,
            }] : []),
          ]);
          return;
        }

        if (isDemoMode) {
          const { start, end } = getPeriodRange();
          const compName = companies.find(c => String(c.id) === String(selectedCompany))?.name;
          const catName = categories.find(c => String(c.id) === String(selectedCategory))?.name;
          const demoReport = demoDepotReportFor({
            start: start.getTime(), end: end.getTime(),
            companyName: selectedCompany === 'All' ? 'All' : compName,
            categoryName: selectedCategory === 'All' ? 'All' : catName,
          });
          const demoRows = (demoReport.details as any)[detailType.key] || [];
          setDetailTotalCount(demoRows.length);
          setDetailListData(demoRows);
          return;
        }
        if (!activeBusiness?.id) return;

        // Wave 3 (10b) — বিস্তারিত তালিকাও নির্বাচিত সময়ের ভেতরেই
        // থাকে (আগে সব সময়ের ডাটা আসত)। ইনভেস্ট সর্বমোট, তাই তার
        // কোনো সময়-ফিল্টার নেই।
        const { start, end } = getPeriodRange();
        const startLocal = localDateTimeStr(start);
        const endLocal = localDateTimeStr(end);
        const startDay = localDateStr(start);
        const endDay = localDateStr(end);

        if (detailType.key === 'investment') {
          const { data: allPartnerRows, error } = await fetchAllPaged((f, t) => supabase.from('partners').select('*').in('business_id', allBizIds).is('deleted_at', null).order('created_at', { ascending: false }).order('id').range(f, t));
          const data = (allPartnerRows || []).filter((x: any) => x.is_depot !== false);
          if (error) throw error;
          const ids = (data || []).map((x: any) => x.id);
          const txRes: any = ids.length
            ? await fetchAllPaged((f, t) => supabase.from('partner_transactions').select('partner_id, amount').in('partner_id', ids).is('deleted_at', null).order('id').range(f, t))
            : { data: [] as any[], error: null };
          if (txRes.error) throw txRes.error;
          const laterByPartner = new Map<string, number>();
          (txRes.data || []).filter((t: any) => Number(t.amount) > 0).forEach((t: any) =>
            laterByPartner.set(t.partner_id, (laterByPartner.get(t.partner_id) || 0) + Number(t.amount || 0)));
          setDetailTotalCount((data || []).length);
          setDetailListData((data || []).map((x: any) => ({
            ...x,
            later_capital: laterByPartner.get(x.id) || 0,
            initial_capital: Number(x.initial_capital || 0) + (laterByPartner.get(x.id) || 0),
          })));
        } else if (detailType.key === 'sales') {
          // embed customers(name) নয় — plain customer_id + নামের ম্যাপ।
          const [{ data, error, count }, customerNames] = await Promise.all([
            supabase.from('sales').select('id, receipt_no, total_amount, sale_date, customer_id, note', { count: 'exact' }).eq('business_id', activeBusiness.id).eq('is_depot', true).is('deleted_at', null).gte('sale_date', startLocal).lte('sale_date', endLocal).order('sale_date', { ascending: false }).limit(50),
            fetchCustomerNameMap(activeBusiness.id),
          ]);
          if (error) throw error;
          setDetailTotalCount(count ?? (data || []).length);
          setDetailListData((data || []).map((r: any) => ({
            ...r,
            customers: r.customer_id && customerNames.get(String(r.customer_id))
              ? { name: customerNames.get(String(r.customer_id)) }
              : null,
          })));
        } else if (detailType.key === 'purchases') {
          // embed join নয় (FK নেই বলে ফেল করে) — plain কলাম + নামের ম্যাপ।
          const [{ data, error, count }, maps] = await Promise.all([
            supabase.from('purchases').select('id, challan_no, total_amount, purchase_date, company_id, supplier_id, note', { count: 'exact' }).eq('business_id', activeBusiness.id).eq('is_depot', true).is('deleted_at', null).gte('purchase_date', startLocal).lte('purchase_date', endLocal).order('purchase_date', { ascending: false }).limit(50),
            fetchPartyNameMaps(allBizIds.length ? allBizIds : [activeBusiness.id]),
          ]);
          if (error) throw error;
          if (maps.warning) showAppToast(maps.warning, 'error');
          const selComp = selectedCompany === 'All' ? null : companies.find(c => String(c.id) === String(selectedCompany));
          const rows = (data || [])
            .filter((r: any) => !selComp || purchaseMatchesCompany(r, selComp, maps))
            .map((r: any) => ({ ...r, party_name: purchasePartyName(r, maps) }));
          setDetailTotalCount(selComp ? rows.length : (count ?? rows.length));
          setDetailListData(rows);
        } else if (detailType.key === 'expenses') {
          const { data, error, count } = await supabase.from('expenses').select('id, expense_type, amount, date, note', { count: 'exact' }).eq('business_id', activeBusiness.id).eq('is_depot', true).is('deleted_at', null).gte('date', startDay).lte('date', endDay).order('date', { ascending: false }).limit(50);
          if (error) throw error;
          setDetailTotalCount(count ?? (data || []).length);
          setDetailListData(data || []);
        } else if (detailType.key === 'transport') {
          const [tInRes, tOutRes] = await Promise.all([
            supabase.from('cashbox_transactions').select('id, title, amount, tx_date, note').eq('business_id', activeBusiness.id).eq('is_depot', true).eq('tx_type', 'transport_in').is('deleted_at', null).gte('tx_date', startDay).lte('tx_date', endDay).order('tx_date', { ascending: false }).limit(50),
            supabase.from('expenses').select('id, expense_type, amount, date, note').eq('business_id', activeBusiness.id).eq('is_depot', true).eq('expense_type', 'পরিবহন খরচ').is('deleted_at', null).gte('date', startDay).lte('date', endDay).order('date', { ascending: false }).limit(50)
          ]);
          if (tInRes.error) throw tInRes.error;
          if (tOutRes.error) throw tOutRes.error;
          const combined = [
            ...(tInRes.data || []).map((x: any) => ({ id: x.id, title: `${x.title} (প্রাপ্ত)`, amount: x.amount, date: x.tx_date, note: x.note })),
            ...(tOutRes.data || []).map((x: any) => ({ id: x.id, title: `${x.expense_type} (খরচ)`, amount: -Number(x.amount), date: x.date, note: x.note })),
          ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
          setDetailTotalCount(combined.length);
          setDetailListData(combined);
        }
      } catch (error: any) {
        console.error('Depot report detail fetch error:', error);
        showAppToast(friendlyErrorMessage(error, 'বিস্তারিত তথ্য আনা যায়নি — আবার চেষ্টা করুন।'), 'error');
        setDetailListData([]);
      } finally {
        setIsDetailLoading(false);
      }
    };
    fetchDetails();
  }, [isDetailModalOpen, detailType, isDemoMode, activeBusiness?.id, selectedPeriod, tempStartDate, tempEndDate]);

  // কোম্পানি ও শেয়ার্ড ক্যাটাগরি লোড
  useEffect(() => {
    const fetchFilters = async () => {
      if (isDemoMode) {
        setCompanies(demoForMode(demoCompaniesList, true) || []);
        setCategories(demoForMode(demoCategories, true) || []);
      } else if (activeBusiness?.id) {
        const [compRes, catRes] = await Promise.all([
          supabase.from('companies').select('id, name, business_id').in('business_id', allBizIds).is('deleted_at', null),
          supabase.from('categories').select('id, name, business_id').in('business_id', allBizIds)
        ]);
        if (compRes.error || catRes.error) {
          console.error('Depot report filters fetch error:', compRes.error || catRes.error);
          setLoadWarning('কোম্পানি/ক্যাটাগরির তালিকা লোড হয়নি — ফিল্টার এখন ব্যবহার করা যাবে না। আবার চেষ্টা করুন।');
        }
        if (compRes.data) setCompanies(dedupeNamed(compRes.data, activeBusiness.id));
        if (catRes.data) setCategories(dedupeNamed(catRes.data, activeBusiness.id));
      }
    };
    fetchFilters();
  }, [isDemoMode, activeBusiness?.id]);

  // মূল রিপোর্ট ও সাম্প্রতিক লেনদেন লোড
  useEffect(() => {
    const fetchReport = async () => {
      setIsLoading(true);
      try {
        if (isDemoMode) {
          // ডেমো store-এর ledger থেকে নির্বাচিত সময়ের হিসাব;
          // লাভের একটাই সংজ্ঞা: বিক্রিমূল্য − কেনা দাম − খরচ।
          const { start, end } = getPeriodRange();
          const compName = companies.find(c => String(c.id) === String(selectedCompany))?.name;
          const catName = categories.find(c => String(c.id) === String(selectedCategory))?.name;
          const demoReport = demoDepotReportFor({
            start: start.getTime(), end: end.getTime(),
            companyName: selectedCompany === 'All' ? 'All' : compName,
            categoryName: selectedCategory === 'All' ? 'All' : catName,
          });
          setReportData(demoReport.data);
          setRecentTransactions(demoReport.recent);
          return;
        }
        if (!activeBusiness?.id) return;

        const { start, end } = getPeriodRange();
        // স্থানীয় তারিখ (10g) — UTC toISOString নয়।
        const startIso = localDateTimeStr(start);
        const endIso = localDateTimeStr(end);
        const startDay = localDateStr(start);
        const endDay = localDateStr(end);

        // fix16: কার্ডের অঙ্কও লাভের একই ছাঁকা query থেকে ক্লায়েন্টেই
        // হিসাব হয় — RPC-র অঙ্কের সঙ্গে লাভের ইনপুট না মিললে নীরবে
        // লাভ ০ দেখাত, সেই পথ বন্ধ।
        const [invRes, saleRes, purRes, expRes, transInRes] = await Promise.all([
          fetchAllPaged((f, t) => supabase.from('partners').select('*').in('business_id', allBizIds).is('deleted_at', null).order('id').range(f, t)),
          // আইটেমের কোম্পানি/ক্যাটাগরিও আনা হয় — ক্লায়েন্টেই
          // কোম্পানি/ক্যাটাগরি ফিল্টার প্রয়োগের জন্য।
          // fix round 8: embed sale_items/purchase_items নয় — plain
          // row, আইটেম ও পণ্যের নাম আলাদা query/ম্যাপে নিচে বসানো হয়।
          fetchAllPaged((f, t) => supabase.from('sales').select('id, receipt_no, total_amount, discount, sale_date').eq('business_id', activeBusiness.id).eq('is_depot', true).is('deleted_at', null).gte('sale_date', startIso).lte('sale_date', endIso).order('sale_date', { ascending: false }).order('id').range(f, t)),
          fetchAllPaged((f, t) => supabase.from('purchases').select('id, challan_no, total_amount, purchase_date, company_id, supplier_id, note').eq('business_id', activeBusiness.id).eq('is_depot', true).is('deleted_at', null).gte('purchase_date', startIso).lte('purchase_date', endIso).order('purchase_date', { ascending: false }).order('id').range(f, t)),
          fetchAllPaged((f, t) => supabase.from('expenses').select('id, expense_type, amount, date').eq('business_id', activeBusiness.id).eq('is_depot', true).is('deleted_at', null).gte('date', startDay).lte('date', endDay).order('date', { ascending: false }).order('id').range(f, t)),
          fetchAllPaged((f, t) => supabase.from('cashbox_transactions').select('amount').eq('business_id', activeBusiness.id).eq('is_depot', true).eq('tx_type', 'transport_in').is('deleted_at', null).gte('tx_date', startDay).lte('tx_date', endDay).order('id').range(f, t))
        ]);

        // সব মূল query-র error চেক। ব্যর্থ হলে toast-এ
        // বাংলা বার্তা, আগের অঙ্ক নতুন বলে দেখানো হয় না।
        for (const res of [invRes, saleRes, purRes, expRes, transInRes]) {
          if ((res as any).error) throw (res as any).error;
        }

        // মোট ইনভেস্ট = প্রারম্ভিক মূলধন + পরের বিনিয়োগ (ধনাত্মক
        // partner_transactions) — পার্টনার পেজের একই সংজ্ঞা।
        const depotPartners = (invRes.data || []).filter((c: any) => c.is_depot !== false);
        const invPartnerIds = depotPartners.map((c: any) => c.id);
        const invTxRes: any = invPartnerIds.length
          ? await fetchAllPaged((f, t) => supabase.from('partner_transactions').select('amount').in('partner_id', invPartnerIds).is('deleted_at', null).order('id').range(f, t))
          : { data: [] as any[], error: null };
        if (invTxRes.error) throw invTxRes.error;
        const totalInv = (depotPartners.reduce((a: number, c: any) => a + Number(c.initial_capital || 0), 0) || 0)
          + ((invTxRes.data || []).filter((t: any) => Number(t.amount) > 0).reduce((a: number, t: any) => a + Number(t.amount || 0), 0));
        // Wave 3 (10a) — RPC না থাকলে/ফেল করলে ফলব্যাক হিসাবেও
        // কোম্পানি/ক্যাটাগরি ফিল্টার প্রযোজ্য হয়: বিক্রি/ক্রয়ের কোনো
        // আইটেমের পণ্য নির্বাচিত কোম্পানি/ক্যাটাগরির হলে সেই লেনদেন
        // ধরা হয়। খরচের রো-তে কোম্পানি/ক্যাটাগরি কলাম নেই, তাই খরচে
        // এই দুই ফিল্টার প্রযোজ্য হয় না (শুধু সময়ের ফিল্টার)।
        const selComp = selectedCompany === 'All' ? null : companies.find(c => String(c.id) === String(selectedCompany));
        const [partyMaps, relationMaps, saleItemsByParent, purchaseItemsByParent, dealerLedgerRows] = await Promise.all([
          fetchPartyNameMaps(allBizIds.length ? allBizIds : [activeBusiness.id]),
          fetchProductRelationMaps(allBizIds.length ? allBizIds : [activeBusiness.id]),
          fetchItemsByParentIds('sale_items', 'sale_id', (saleRes.data || []).map((s: any) => s.id), 'sale_id, product_id, quantity, rate, total'),
          fetchItemsByParentIds('purchase_items', 'purchase_id', (purRes.data || []).map((p: any) => p.id), 'purchase_id, product_id'),
          // লাভের জন্য ডিলারে পাঠানো/রিটার্নের ledger (নির্বাচিত সময়)।
          // ব্যর্থ হলে পুরো লোডই এরর দেখায় — নীরব ০ লাভ নয়।
          fetchDealerLedgerForProfit(activeBusiness.id, startDay, endDay),
        ]);
        // দরকারি product_id জানার পর কেনা দামের ম্যাপ — ম্যাপে নেই
        // এমন আইডিরও (মোছা/পুরনো পণ্য) দাম ক্রয়ের দলিল থেকে খোঁজা
        // হয়; fallback ব্যর্থ হলে কারণ সতর্কবার্তায় দেখায় (fix16)।
        const neededProductIds = [
          ...(saleRes.data || []).flatMap((x: any) => (saleItemsByParent.get(String(x.id)) || []).map((i: any) => i.product_id)),
          ...(dealerLedgerRows || []).map((r: any) => r.product_id),
        ];
        const purchasePriceMap = await fetchPurchasePriceMap(activeBusiness.id, neededProductIds);
        // পার্টি-নামের সতর্কতা সফল লোডে মুছে যায়; ফিল্টার-তালিকার
        // সতর্কতা (আলাদা effect) এখানে মোছা হয় না।
        setLoadWarning(prev => partyMaps.warning || (prev.includes('পার্টির নাম') ? '' : prev));
        const salesWithItems = attachItemsWithProducts(saleRes.data || [], saleItemsByParent, 'sale_items', relationMaps);
        const purchasesWithItems = attachItemsWithProducts(purRes.data || [], purchaseItemsByParent, 'purchase_items', relationMaps);
        const rowMatchesFilters = (row: any, itemsKey: string) => {
          if (selectedCompany === 'All' && selectedCategory === 'All') return true;
          const items = row[itemsKey] || [];
          const productCompanyNames = items.map((it: any) => it.products?.companies?.name).filter(Boolean);
          const compOk = !selComp
            || items.some((it: any) => String(it.products?.companies?.id || '') === String(selectedCompany))
            || purchaseMatchesCompany(row, selComp, partyMaps, productCompanyNames);
          const catOk = selectedCategory === 'All'
            || items.some((it: any) => String(it.products?.categories?.id || '') === String(selectedCategory)
              || (categories.find(c => String(c.id) === String(selectedCategory))?.name
                && it.products?.categories?.name === categories.find(c => String(c.id) === String(selectedCategory))?.name));
          return compOk && catOk;
        };
        const filteredSales = salesWithItems.filter((s: any) => rowMatchesFilters(s, 'sale_items'));
        const filteredPurchases = purchasesWithItems.filter((p: any) => rowMatchesFilters(p, 'purchase_items'));
        const calcSales = filteredSales.reduce((a, c) => a + Number(c.total_amount || 0), 0) || 0;
        const calcPurchases = filteredPurchases.reduce((a, c) => a + Number(c.total_amount || 0), 0) || 0;
        const calcExpenses = expRes.data?.reduce((a, c) => a + Number(c.amount || 0), 0) || 0;
        const transIn = transInRes.data?.reduce((a, c) => a + Number(c.amount || 0), 0) || 0;
        const transOut = expRes.data?.filter((e: any) => e.expense_type === 'পরিবহন খরচ').reduce((a, c) => a + Number(c.amount || 0), 0) || 0;
        const transportSurplus = transIn - transOut;

        const filterActive = selectedCompany !== 'All' || selectedCategory !== 'All';
        // কার্ড ও লাভ একই ছাঁকা ডাটা থেকে — অঙ্কে অমিলের সুযোগ নেই।
        // মোট বিক্রির সংজ্ঞা ড্যাশবোর্ডের একই: ডিপো বিক্রি + ডিলারে
        // পাঠানো (dispatch) — নিচে ledgerMargin পাওয়ার পর যোগ হয়।
        const totalPurchases = calcPurchases;
        // খরচের রো-তে কোম্পানি/ক্যাটাগরির তথ্য নেই — ফিল্টার চালু
        // থাকলেও খরচ অনির্বাচিত (সব) মোটই ধরা হয়, লেবেলে তা স্পষ্ট
        // লেখা থাকে (কার্ড/নোট/প্রিন্ট)।
        const totalExpenses = calcExpenses;
        // লাভের একটাই সংজ্ঞা (দোকান রিপোর্টের মতো): বিক্রিমূল্য −
        // কেনা দাম − খরচ। ডিপো বিক্রির margin + ডিলারে পাঠানোর
        // margin − ডিলার রিটার্নের margin − খরচ। কোম্পানি থেকে
        // সরাসরি ডেলিভারি ও ডিপো বিক্রির ledger row বাদ (utils)।
        // পরিবহন উদ্বৃত্ত লাভে যোগ হয় না — আলাদা লাইন হিসেবে দেখানো হয়।
        // কোম্পানি/ক্যাটাগরি ফিল্টারে ledger লাইন পণ্যের কোম্পানি/
        // ক্যাটাগরি দিয়ে মেলানো হয়; পণ্য চেনা না গেলে ওই লাইন
        // ফিল্টার করা লাভে আসে না।
        const ledgerRowsForProfit = !filterActive ? dealerLedgerRows : dealerLedgerRows.filter((r: any) => {
          const prod = r.product_id ? relationMaps.products.get(String(r.product_id)) : undefined;
          if (!prod) return false;
          const compOk = !selComp
            || String(prod.companies?.id || '') === String(selectedCompany)
            || prod.companies?.name === selComp.name;
          const catOk = selectedCategory === 'All'
            || String(prod.categories?.id || '') === String(selectedCategory)
            || prod.categories?.name === categories.find(c => String(c.id) === String(selectedCategory))?.name;
          return compOk && catOk;
        });
        const salesMargin = salesMarginOf(filteredSales, purchasePriceMap);
        const ledgerMargin = dealerLedgerMarginOf(ledgerRowsForProfit, purchasePriceMap);
        const totalSales = calcSales + ledgerMargin.dispatchValue;
        const totalProfit = profitOf(salesMargin.margin + ledgerMargin.margin, totalExpenses);
        const profitBreakdown = {
          salesMargin: salesMargin.margin,
          dispatchMargin: ledgerMargin.dispatchMargin,
          returnMargin: ledgerMargin.returnMargin,
          dispatchValue: ledgerMargin.dispatchValue,
          returnValue: ledgerMargin.returnValue,
          discount: salesMargin.discount,
          missingCostLines: salesMargin.missingCostLines + ledgerMargin.missingCostLines,
          noItemSales: salesMargin.noItemSales,
          priceFallbackError: purchasePriceMap.fallbackError || '',
        };

        setReportData({
          totalSales,
          totalPurchases,
          totalExpenses,
          totalInvestment: totalInv,
          transportIn: transIn,
          transportOut: transOut,
          transportSurplus,
          totalProfit,
          profitBreakdown
        });

        const combined = [
          ...filteredSales.slice(0, 3).map((s: any) => ({ ...s, type: 'sale', date: s.sale_date, amount: s.total_amount, title: s.receipt_no || 'ডিপো বিক্রি' })),
          ...filteredPurchases.slice(0, 2).map((p: any) => ({ ...p, type: 'purchase', date: p.purchase_date, amount: p.total_amount, title: p.challan_no ? `${p.challan_no} | ${purchasePartyName(p, partyMaps)}` : purchasePartyName(p, partyMaps, 'ডিপো ক্রয়') })),
          ...(expRes.data || []).slice(0, 3).map((e: any) => ({ ...e, type: 'expense', date: e.date, amount: e.amount, title: e.expense_type }))
        ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()).slice(0, 6);

        setRecentTransactions(combined);
      } catch (error: any) {
        console.error('Depot report fetch error:', error);
        showAppToast(friendlyErrorMessage(error, 'রিপোর্ট লোড করা যায়নি — আবার চেষ্টা করুন।'), 'error');
      } finally {
        setIsLoading(false);
      }
    };
    fetchReport();
  }, [isDemoMode, demoVersion, activeBusiness?.id, selectedPeriod, tempStartDate, tempEndDate, selectedCompany, selectedCategory, companies, categories]);


  // ✅ লেনদেনে ট্যাপ করলে পুরো বিস্তারিত পেজ চালু হবে
  if (selectedTx) {
    return (
      <TransactionDetailsPage
        type={selectedTx.type}
        transactionId={selectedTx.id}
        onBack={() => setSelectedTx(null)}
      />
    );
  }

  return (
    <div className="h-[100dvh] bg-da-depotBg text-da-textDark font-serif flex flex-col overflow-hidden w-full">
      <PageHeader title="ডিপো রিপোর্ট" onBack={onBack} className="print:hidden" right={<button onClick={() => window.print()} className="flex items-center gap-1.5 bg-da-depotBlue px-3 py-1.5 rounded-lg text-xs font-bold active:scale-95 transition"><Printer size={16} /> প্রিন্ট</button>} />

      <main className="flex-1 overflow-y-auto p-2.5 flex flex-col gap-3 pb-24 print:hidden">
        {loadWarning && (
          <p className="text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 shrink-0">{loadWarning}</p>
        )}
        <div className="bg-white border border-da-cardBorder rounded-xl p-2.5 shadow-sm flex flex-col gap-2 shrink-0">
          <div className="flex gap-1.5 overflow-x-auto scrollbar-hide">
            {[{ k: 'TODAY', l: 'আজ' }, { k: 'WEEK', l: 'গত ৭ দিন' }, { k: 'MONTH', l: 'চলতি মাস' }].map(p => (
              <button key={p.k} onClick={() => setSelectedPeriod(p.k as any)} className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition ${selectedPeriod === p.k ? 'bg-da-depotNavy text-white shadow-sm' : 'bg-da-depotBg text-da-textMuted'}`}>{p.l}</button>
            ))}
            <button onClick={() => setIsCustomDateOpen(true)} className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition ${selectedPeriod === 'CUSTOM' ? 'bg-da-depotNavy text-white shadow-sm' : 'bg-da-depotBg text-da-textMuted'}`}>
              <CalendarDays size={14} /> কাস্টম
            </button>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
            <div>
              <label className="text-[11px] font-bold text-da-textMuted mb-1 block">কোম্পানি</label>
              <select value={selectedCompany} onChange={e => setSelectedCompany(e.target.value)} className="w-full border border-da-cardBorder rounded-lg p-1.5 text-xs font-bold bg-da-depotBg outline-none">
                <option value="All">সব কোম্পানি</option>
                {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div>
              <label className="text-[11px] font-bold text-da-textMuted mb-1 block">ক্যাটাগরি</label>
              <select value={selectedCategory} onChange={e => setSelectedCategory(e.target.value)} className="w-full border border-da-cardBorder rounded-lg p-1.5 text-xs font-bold bg-da-depotBg outline-none">
                <option value="All">সব ক্যাটাগরি</option>
                {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
          </div>
          {(selectedCompany !== 'All' || selectedCategory !== 'All') && (
            <p className="text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 flex items-center gap-1">খরচ অনির্বাচিত মোট ধরা হয়েছে <InfoTip text="খরচে কোম্পানি/ক্যাটাগরির তথ্য থাকে না — তাই মোট খরচ ও লাভে খরচ অনির্বাচিত (সব) মোট ধরা হয়েছে; বিক্রি/ক্রয়েই শুধু এই ফিল্টার প্রযোজ্য।" /></p>
          )}
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-3 gap-2 shrink-0">
          <SummaryCard title="মোট ইনভেস্ট (প্রারম্ভিক+পরের, সর্বমোট)" value={reportData.totalInvestment} icon={Wallet} color="#0A2540" bg="bg-white" border="border-da-cardBorder" textColor="text-da-depotNavy" isLoading={isLoading} onClick={() => { setDetailType({ key: 'investment', title: 'মোট ইনভেস্টের বিস্তারিত (সর্বমোট)' }); setIsDetailModalOpen(true); }} />
          <SummaryCard title="মোট ক্রয়" value={reportData.totalPurchases} icon={ShoppingBag} color="#0A2540" bg="bg-white" border="border-da-cardBorder" textColor="text-da-depotNavy" isLoading={isLoading} onClick={() => { setDetailType({ key: 'purchases', title: 'মোট ক্রয়ের বিস্তারিত' }); setIsDetailModalOpen(true); }} />
          <SummaryCard title="মোট বিক্রি (ডিলারে পাঠানোসহ)" value={reportData.totalSales} icon={TrendingUp} color="#0A2540" bg="bg-white" border="border-da-cardBorder" textColor="text-da-green" isLoading={isLoading} onClick={() => { setDetailType({ key: 'sales', title: 'মোট বিক্রির বিস্তারিত' }); setIsDetailModalOpen(true); }} />
          <SummaryCard title={(selectedCompany !== 'All' || selectedCategory !== 'All') ? 'মোট খরচ (অনির্বাচিত মোট)' : 'মোট খরচ'} value={reportData.totalExpenses} icon={Banknote} color="#0A2540" bg="bg-white" border="border-da-cardBorder" textColor="text-da-red" isLoading={isLoading} onClick={() => { setDetailType({ key: 'expenses', title: (selectedCompany !== 'All' || selectedCategory !== 'All') ? 'মোট খরচের বিস্তারিত (অনির্বাচিত মোট)' : 'মোট খরচের বিস্তারিত' }); setIsDetailModalOpen(true); }} />
          <SummaryCard title="গাড়ি ভাড়া উদ্বৃত্ত" value={reportData.transportSurplus} icon={Truck} color="#0A2540" bg="bg-white" border="border-da-cardBorder" textColor="text-da-depotNavy" isLoading={isLoading} onClick={() => { setDetailType({ key: 'transport', title: 'গাড়ি ভাড়ার হিসাব' }); setIsDetailModalOpen(true); }} />
          <SummaryCard title="মোট লাভ (বিক্রিমূল্য−কেনা দাম−খরচ)" value={reportData.totalProfit} icon={Target} color="#0A2540" bg="bg-white" border="border-da-cardBorder" textColor="text-da-green" isLoading={isLoading} onClick={() => { setDetailType({ key: 'profit', title: 'লাভ-ক্ষতির হিসাব' }); setIsDetailModalOpen(true); }} />
        </div>

        {(() => {
          const b = reportData.profitBreakdown;
          if (!b) return null;
          const marginEmpty = (b.salesMargin || 0) === 0 && (b.dispatchMargin || 0) === 0 && (b.returnMargin || 0) === 0;
          const hasSales = (reportData.totalSales || 0) > 0 || (b.dispatchValue || 0) > 0;
          if (!(b.missingCostLines > 0 || b.noItemSales > 0 || b.priceFallbackError || (hasSales && marginEmpty))) return null;
          return (
            <p className="text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 shrink-0">
              সতর্কতা: {b.missingCostLines > 0 ? `${formatMoney(b.missingCostLines)}টি লাইনের কেনা দাম পাওয়া যায়নি। ` : ''}
              {b.noItemSales > 0 ? `${formatMoney(b.noItemSales)}টি বিক্রিতে আইটেমের তথ্য নেই। ` : ''}
              {hasSales && marginEmpty ? 'বিক্রি/ডিলারে পাঠানো আছে কিন্তু লাভের হিসাবের ইনপুট (কেনা দাম/আইটেম) পাওয়া যায়নি — লাভ কম দেখাতে পারে। ' : ''}
              {b.priceFallbackError ? `ক্রয়ের দলিল থেকে কেনা দাম খোঁজা যায়নি (${b.priceFallbackError})। ` : ''}
              পণ্য তালিকা থেকে ওই পণ্যের কেনা দাম বসিয়ে দিলে লাভে ধরা হবে।
            </p>
          );
        })()}
        <InfoTip text="লাভ = বিক্রিমূল্য − কেনা দাম − খরচ। ডিপো থেকে ডিলারে পাঠানো মালের লাভ ধরা হয়; কোম্পানি থেকে সরাসরি ডিলারে পাঠানো মালে লাভ ধরা হয় না। কেনা দাম পণ্যের বর্তমান ক্রয়মূল্য ধরে হিসাব করা — পুরনো লেনদেনের ক্ষেত্রেও বর্তমান দামই প্রযোজ্য।" />

        <div className="bg-white rounded-xl border border-da-cardBorder shadow-sm p-3 shrink-0 mt-1">
          <div className="flex items-center justify-between gap-2 mb-2 border-b border-da-cardBorder pb-2">
            <h3 className="font-bold text-sm text-da-depotNavy">অফিসারভিত্তিক সারাংশ ({periodLabel})</h3>
            {onNavigate && <button onClick={() => onNavigate('officer')} className="shrink-0 bg-da-depotBlue text-white px-3 py-1.5 rounded-lg font-bold text-xs shadow-sm active:scale-95 transition">অফিসার ও টার্গেট</button>}
          </div>
          {officerSummary.length === 0 ? (
            <p className="text-[11px] font-bold text-da-textMuted">কোনো অফিসার নেই — অফিসার পাতা থেকে যোগ করে মাসিক টার্গেট সেট করুন।</p>
          ) : officerSummary.map((o: any) => (
            <div key={o.id} className="flex items-center justify-between gap-2 py-1.5 border-b border-slate-100 last:border-b-0">
              <div className="min-w-0">
                <p className="font-bold text-[12px] text-da-textDark truncate">{o.name}</p>
                <p className="text-[11px] text-da-textMuted">টার্গেট ৳{formatMoney(o.target)} • পেন্ডিং অর্ডার {formatMoney(o.pending)}টি</p>
              </div>
              <div className="text-right shrink-0">
                <p className="font-black text-[12px] text-da-green">৳{formatMoney(o.approved)}</p>
                <p className="text-[11px] font-bold text-da-textMuted">{o.pct === null ? 'টার্গেট সেট নেই' : `টার্গেটের ${formatMoney(o.pct)}%`}</p>
              </div>
            </div>
          ))}
          <InfoTip text="অনুমোদিত অর্ডারের মোট নির্বাচিত সময়ের; টার্গেট অফিসারের মাসিক টার্গেট। পেন্ডিং অর্ডার হিসাবে ওঠেনি।" />
        </div>

        <div className="bg-white rounded-xl border border-da-cardBorder shadow-sm p-3 shrink-0 mt-1">
          <h3 className="font-bold text-sm text-da-depotNavy mb-2 border-b border-da-cardBorder pb-2">সাম্প্রতিক ডিপো লেনদেন</h3>
          <div className="flex flex-col gap-2">
            {isLoading ? (
              <div className="flex justify-center items-center py-4"><Loader2 className="animate-spin text-da-depotBlue" size={24} /></div>
            ) : recentTransactions.length === 0 ? (
              <div className="text-center py-4 text-da-textMuted text-xs font-bold">কোনো লেনদেন পাওয়া যায়নি</div>
            ) : (
              recentTransactions.map((tx, idx) => (
                <div
                  key={idx}
                  onClick={() => {
                    // আসল id না থাকলে ট্যাপে কিছু হয় না — তালিকার ইনডেক্স
                    // কখনো id হিসাবে পাঠানো হয় না (10f)।
                    if (!tx.id) return;
                    if (isDemoMode) { showAppToast(`ডেমো লেনদেন: ${tx.title || ''} — ৳${formatMoney(tx.amount)}`, 'success'); return; }
                    if (tx.type === 'sale') setSelectedTx({ id: String(tx.id), type: 'sale' });
                    else if (tx.type === 'purchase') setSelectedTx({ id: String(tx.id), type: 'purchase' });
                    else openExpenseReceipt(tx);
                  }}
                  className="flex justify-between items-center bg-da-depotBg hover:bg-da-depotBg/40 p-2 rounded-xl border border-da-cardBorder cursor-pointer active:scale-[0.98] transition-all"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <div className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${tx.type === 'sale' ? 'bg-green-100 text-green-600' : tx.type === 'purchase' ? 'bg-da-depotBg text-da-depotNavy' : 'bg-red-100 text-red-600'}`}>
                      {tx.type === 'sale' ? <TrendingUp size={14} /> : tx.type === 'purchase' ? <ShoppingBag size={14} /> : <Banknote size={14} />}
                    </div>
                    <div className="min-w-0">
                      <p className="font-bold text-[11px] text-da-textDark truncate">{tx.title || tx.type}</p>
                      <p className="text-[11px] text-da-textMuted mt-0.5">{tx.date ? formatDate(tx.date) : ''}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 pl-2">
                    <span className={`font-black text-[12px] ${tx.type === 'sale' ? 'text-green-600' : tx.type === 'purchase' ? 'text-da-depotNavy' : 'text-red-600'}`}>
                      {tx.type === 'sale' ? '+' : '-'} ৳ {formatMoney(tx.amount)}
                    </span>
                    <ChevronRight size={14} className="text-gray-400" />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </main>

      {/* প্রিন্ট ভিউ */}
      <div className="hidden print:block w-full bg-white text-black font-serif text-[12px] p-6">
        <div className="text-center border-b-2 border-black pb-2 mb-3">
          <h1 className="text-xl font-bold uppercase">{activeBusiness?.name || 'আকন্দ হিসাবপাতি'}</h1>
          <p className="text-sm font-bold">ডিপো আর্থিক রিপোর্ট</p>
          <p className="text-xs mt-1">সময়কাল: {periodLabel}</p>
        </div>
        <table className="w-full border-collapse border border-black mb-4">
          <tbody>
            <tr>
              <td className="border border-black p-2 font-bold">মোট বিক্রি</td>
              <td className="border border-black p-2 font-bold text-right">৳ {formatMoney(reportData.totalSales)}</td>
              <td className="border border-black p-2 font-bold">মোট ক্রয়</td>
              <td className="border border-black p-2 font-bold text-right">৳ {formatMoney(reportData.totalPurchases)}</td>
            </tr>
            <tr>
              <td className="border border-black p-2 font-bold">{(selectedCompany !== 'All' || selectedCategory !== 'All') ? 'মোট খরচ (অনির্বাচিত মোট)' : 'মোট খরচ'}</td>
              <td className="border border-black p-2 font-bold text-right">৳ {formatMoney(reportData.totalExpenses)}</td>
              <td className="border border-black p-2 font-bold">গাড়ি ভাড়া উদ্বৃত্ত</td>
              <td className="border border-black p-2 font-bold text-right">৳ {formatMoney(reportData.transportSurplus)}</td>
            </tr>
            <tr>
              <td className="border border-black p-2 font-bold">মোট ইনভেস্ট (সর্বমোট)</td>
              <td className="border border-black p-2 font-bold text-right">৳ {formatMoney(reportData.totalInvestment)}</td>
              <td className="border border-black p-2 font-bold">নিট লাভ (বিক্রিমূল্য − কেনা দাম − খরচ)</td>
              <td className="border border-black p-2 font-bold text-right">৳ {formatMoney(reportData.totalProfit)}</td>
            </tr>
          </tbody>
        </table>
        <p className="text-[11px] mt-2">ডিপো থেকে ডিলারে পাঠানো মালের লাভ ধরা হয়েছে; কোম্পানি থেকে সরাসরি ডিলারে পাঠানো মালে লাভ ধরা হয়নি। কেনা দাম পণ্যের বর্তমান ক্রয়মূল্য ধরে হিসাব করা — পুরনো লেনদেনের ক্ষেত্রেও বর্তমান দামই প্রযোজ্য।</p>
        <div className="mt-8 text-center text-[11px] text-gray-600 border-t pt-2">
          <p>সফ্টওয়্যার তৈরিতে Akand Smart Solutions | WhatsApp: 01752005057</p>
          <p>প্রিন্টের সময়: {new Date().toLocaleString('bn-BD')}</p>
        </div>
      </div>

      {/* কাস্টম ডেট মডাল */}
      {isCustomDateOpen && (
        <div className="fixed inset-0 bg-black/60 z-[100] flex items-center justify-center p-4 backdrop-blur-sm print:hidden">
          <div className="bg-white rounded-2xl w-full max-w-xs overflow-hidden shadow-2xl">
            <div className="bg-da-depotNavy p-3 flex justify-between items-center text-white">
              <h2 className="font-bold text-sm flex items-center gap-2"><CalendarDays size={16} /> তারিখ নির্বাচন</h2>
              <button onClick={() => setIsCustomDateOpen(false)} className="p-1 bg-white/20 rounded-full"><X size={16} /></button>
            </div>
            <div className="p-4 flex flex-col gap-3">
              <div><label className="text-xs font-bold text-da-textMuted mb-1 block">শুরুর তারিখ</label><input type="date" lang="bn-BD" value={tempStartDate} onChange={e => setTempStartDate(e.target.value)} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm" /></div>
              <div><label className="text-xs font-bold text-da-textMuted mb-1 block">শেষ তারিখ</label><input type="date" lang="bn-BD" value={tempEndDate} onChange={e => setTempEndDate(e.target.value)} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm" /></div>
            </div>
            <div className="p-3 border-t border-da-cardBorder bg-da-depotBg flex gap-2">
              <button onClick={() => setIsCustomDateOpen(false)} className="flex-1 bg-white border border-da-cardBorder text-da-textMuted py-2 rounded-xl font-bold">বাতিল</button>
              <button onClick={() => { if (tempStartDate && tempEndDate) { setSelectedPeriod('CUSTOM'); setIsCustomDateOpen(false); } else showAppToast('শুরু ও শেষ তারিখ নির্বাচন করুন', 'error'); }} className="flex-1 bg-da-depotBlue text-white py-2 rounded-xl font-bold shadow-md flex justify-center items-center gap-1"><Check size={16} /> অ্যাপ্লাই</button>
            </div>
          </div>
        </div>
      )}

      {/* ডিটেইলস মডাল */}
      {isDetailModalOpen && detailType && (
        <div className="fixed inset-0 bg-black/60 z-[100] flex justify-end sm:justify-center items-end sm:items-center backdrop-blur-sm print:hidden">
          <div className="bg-da-depotBg w-full h-[80dvh] sm:h-auto sm:max-h-[80vh] sm:max-w-md lg:max-w-2xl sm:rounded-2xl rounded-t-2xl overflow-hidden flex flex-col shadow-2xl">
            <div className="bg-da-depotNavy p-3 flex justify-between items-center text-white shrink-0">
              <h2 className="font-bold text-sm">{detailType.title}</h2>
              <button onClick={() => setIsDetailModalOpen(false)} className="p-1 bg-white/20 rounded-full"><X size={16} /></button>
            </div>
            <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-2">
              {detailTotalCount !== null && detailTotalCount > detailListData.length && (
                <p className="text-[11px] font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">মোট {formatMoney(detailTotalCount)}টির মধ্যে প্রথম {formatMoney(detailListData.length)}টি দেখানো হচ্ছে — মোট অঙ্ক কার্ডেরটাই, তালিকার যোগফল নয়।</p>
              )}
              {isDetailLoading ? (
                <div className="flex justify-center items-center py-10"><Loader2 className="animate-spin text-da-depotBlue" size={28} /></div>
              ) : detailListData.length === 0 ? (
                <div className="text-center text-xs text-da-textMuted mt-10">কোনো বিস্তারিত তথ্য পাওয়া যায়নি।</div>
              ) : detailType.key === 'profit' ? (
                detailListData.map((row: any) => (
                  <div
                    key={row.id}
                    onClick={() => {
                      if (row.id === 'pr1') setDetailType({ key: 'sales', title: 'মোট বিক্রির বিস্তারিত' });
                      else if (row.id === 'pr3') setDetailType({ key: 'expenses', title: 'মোট খরচের বিস্তারিত' });
                      else if (row.id === 'pr4') setDetailType({ key: 'transport', title: 'গাড়ি ভাড়ার হিসাব' });
                    }}
                    className={`bg-white p-3 rounded-xl border border-da-cardBorder flex justify-between items-center font-bold text-sm ${['pr1', 'pr3', 'pr4'].includes(row.id) ? 'cursor-pointer hover:bg-da-depotBg/40 active:scale-[0.98]' : row.id === 'pr5' ? 'bg-da-depotBg/60 border-da-cardBorder' : ''} transition-all`}
                  >
                    <span className="flex items-center gap-1.5">{row.label} {['pr1', 'pr3', 'pr4'].includes(row.id) && <ChevronRight size={14} className="text-gray-400" />}</span>
                    <span className={row.id === 'pr5' ? 'text-emerald-700 font-black' : 'text-da-depotBlue'}>৳ {formatMoney(row.value)}</span>
                  </div>
                ))
              ) : (
                detailListData.map((item, idx) => (
                  <div
                    key={item.id || idx}
                    onClick={() => {
                      // আসল id না থাকলে ট্যাপে কিছু হয় না (10f)।
                      if (!item.id) return;
                      if (isDemoMode && (detailType.key === 'sales' || detailType.key === 'purchases')) {
                        showAppToast(`ডেমো লেনদেন: ${item.receipt_no || item.challan_no || ''} — ৳${formatMoney(item.total_amount ?? item.amount ?? 0)}`, 'success');
                        return;
                      }
                      if (detailType.key === 'sales') {
                        setIsDetailModalOpen(false);
                        setSelectedTx({ id: String(item.id), type: 'sale' });
                      } else if (detailType.key === 'purchases') {
                        setIsDetailModalOpen(false);
                        setSelectedTx({ id: String(item.id), type: 'purchase' });
                      } else if (detailType.key === 'expenses') {
                        openExpenseReceipt(item);
                      }
                    }}
                    className={`bg-white p-3 rounded-xl border border-da-cardBorder shadow-sm flex justify-between items-center ${detailType.key !== 'investment' ? 'cursor-pointer hover:bg-da-depotBg/40 active:scale-[0.98]' : ''} transition-all`}
                  >
                    <div className="min-w-0 pr-2">
                      <p className="font-bold text-sm text-da-textDark truncate">{item.title || item.receipt_no || item.challan_no || item.expense_type || item.name || 'লেনদেন'}</p>
                      <p className="text-[11px] text-da-textMuted mt-0.5 truncate">
                        {item.sale_date || item.purchase_date || item.date || item.created_at ? formatDate(item.sale_date || item.purchase_date || item.date || item.created_at) : ''}
                        {item.customers?.name ? ` | ${item.customers.name}` : ''}
                        {item.party_name ? ` | ${item.party_name}` : ''}
                        {item.note && String(item.note).replace(/\[কোম্পানি-হিসাব:[^\]]*\]/, '').trim() ? ` | ${String(item.note).replace(/\[কোম্পানি-হিসাব:[^\]]*\]/, '').trim()}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0 pl-2">
                      <p className="font-black text-sm text-da-depotBlue">৳ {formatMoney(item.total_amount ?? item.amount ?? item.initial_capital ?? 0)}</p>
                      {detailType.key !== 'investment' && <ChevronRight size={14} className="text-gray-400" />}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* খরচের রিসিট দেখার মডাল */}
      <ReceiptModal
        isOpen={Boolean(selectedExpenseReceipt)}
        onClose={() => setSelectedExpenseReceipt(null)}
        onCancel={() => setSelectedExpenseReceipt(null)}
        onFinalize={() => setSelectedExpenseReceipt(null)}
        isSaving={false}
        previewOnly={true}
        data={selectedExpenseReceipt}
      />
    </div>
  );
}

function SummaryCard({ title, value, icon: Icon, color, bg, border, textColor, onClick, isLoading }: any) {
  return (
    <div onClick={onClick} className={`${bg} ${border} border rounded-xl p-2.5 shadow-sm flex flex-col justify-between cursor-pointer active:scale-[0.97] transition-transform relative overflow-hidden`}>
      <div className="flex items-center justify-between mb-1">
        <div className="flex items-center gap-1.5">
          <div className="p-1.5 rounded-lg bg-white shadow-sm"><Icon size={16} style={{ color }} /></div>
          <span className={`text-[11px] font-bold ${textColor} truncate max-w-[85px]`}>{title}</span>
        </div>
        <ChevronRight size={14} className="text-gray-400" />
      </div>
      {isLoading ? <Loader2 size={18} className={`animate-spin mt-1 ${textColor}`} /> : <span className={`font-black text-[15px] ${textColor} mt-1`}>৳ {formatMoney(value)}</span>}
    </div>
  );
}