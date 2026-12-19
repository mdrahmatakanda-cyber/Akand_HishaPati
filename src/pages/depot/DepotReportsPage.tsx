import { useState, useEffect } from 'react';
import {
  Printer, TrendingUp, ShoppingBag, Banknote, Truck,
  Target, CalendarDays, X, ChevronRight, Check, Loader2, Wallet
} from 'lucide-react';
import { formatMoney, formatDate, numberToWordsBn } from '../../lib/utils';
import { useAppContext } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';
import { dedupeNamed } from '../../lib/db';
import { demoCompaniesList, demoCategories, demoDepotReportFor } from '../../lib/demoData';
import { showAppToast } from '../../components/PremiumToast';
import TransactionDetailsPage from '../TransactionDetailsPage';
import { ReceiptModal, type ReceiptData } from '../ReceiptModal';
import { PageHeader } from '../../components/ui';

interface Props {
  onBack: () => void;
}

export default function DepotReportsPage({ onBack }: Props) {
  const { isDemoMode, demoVersion } = useAppContext();
  const { activeBusiness, businesses } = useAuth();

  const [isLoading, setIsLoading] = useState(true);
  const [reportData, setReportData] = useState<any>({
    totalSales: 0, totalPurchases: 0, totalExpenses: 0,
    totalInvestment: 0, transportIn: 0, transportOut: 0, transportSurplus: 0, totalProfit: 0,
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
  const periodLabel = selectedPeriod === 'TODAY' ? 'আজ' : selectedPeriod === 'WEEK' ? 'গত ৭ দিন' : selectedPeriod === 'MONTH' ? 'চলতি মাস' : `${tempStartDate} - ${tempEndDate}`;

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
      proprietor: 'N/A',
      customerPhone: 'N/A',
      customerAddress: 'N/A',
      marketName: 'N/A',
      officerName: item.employee_name || 'ম্যানেজার',
      officerPhone: 'N/A',
      officerEmail: 'N/A',
      receiptTime: formattedDate,
      vehicleNo: 'N/A',
      driverName: 'N/A',
      driverPhone: 'N/A',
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

  const allBizIds = businesses.length > 0 ? businesses.map(b => b.id) : (activeBusiness?.id ? [activeBusiness.id] : []);

  // বিস্তারিত মডাল ডাটা লোড
  useEffect(() => {
    if (!isDetailModalOpen || !detailType) return;
    const fetchDetails = async () => {
      setIsDetailLoading(true);
      try {
        if (detailType.key === 'profit') {
          setDetailListData([
            { id: 'pr1', label: 'মোট বিক্রি (+)', value: reportData.totalSales },
            { id: 'pr2', label: 'মোট ক্রয় (-)', value: reportData.totalPurchases },
            { id: 'pr3', label: 'মোট ডিপো খরচ (-)', value: reportData.totalExpenses },
            { id: 'pr5', label: 'নিট লাভ (ডিপো পরিধি, নির্বাচিত সময়)', value: reportData.totalProfit },
            { id: 'pr4', label: 'গাড়ি ভাড়া উদ্বৃত্ত (আলাদা হিসাব — লাভে যোগ হয় না)', value: reportData.transportSurplus },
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
          const { data, error } = await supabase.from('partners').select('id, name, initial_capital, created_at').in('business_id', allBizIds).is('deleted_at', null).order('created_at', { ascending: false });
          if (error) throw error;
          const ids = (data || []).map((x: any) => x.id);
          const txRes = ids.length
            ? await supabase.from('partner_transactions').select('partner_id, amount').in('partner_id', ids).is('deleted_at', null)
            : { data: [] as any[] };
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
          const { data, error, count } = await supabase.from('sales').select('id, receipt_no, total_amount, sale_date, customers(name)', { count: 'exact' }).eq('business_id', activeBusiness.id).eq('is_depot', true).is('deleted_at', null).gte('sale_date', startLocal).lte('sale_date', endLocal).order('sale_date', { ascending: false }).limit(50);
          if (error) throw error;
          setDetailTotalCount(count ?? (data || []).length);
          setDetailListData(data || []);
        } else if (detailType.key === 'purchases') {
          const { data, error, count } = await supabase.from('purchases').select('id, challan_no, total_amount, purchase_date, company_id, note, suppliers(name), companies(name)', { count: 'exact' }).eq('business_id', activeBusiness.id).eq('is_depot', true).is('deleted_at', null).gte('purchase_date', startLocal).lte('purchase_date', endLocal).order('purchase_date', { ascending: false }).limit(50);
          if (error) throw error;
          setDetailTotalCount(count ?? (data || []).length);
          setDetailListData(data || []);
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
          const combined = [
            ...(tInRes.data || []).map((x: any) => ({ id: x.id, title: `${x.title} (প্রাপ্ত)`, amount: x.amount, date: x.tx_date, note: x.note })),
            ...(tOutRes.data || []).map((x: any) => ({ id: x.id, title: `${x.expense_type} (খরচ)`, amount: -Number(x.amount), date: x.date, note: x.note })),
          ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
          setDetailTotalCount(combined.length);
          setDetailListData(combined);
        }
      } catch (error: any) {
        showAppToast('বিস্তারিত আনতে সমস্যা: ' + error.message, 'error');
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
        setCompanies(demoCompaniesList || []);
        setCategories(demoCategories || []);
      } else if (activeBusiness?.id) {
        const [compRes, catRes] = await Promise.all([
          supabase.from('companies').select('id, name, business_id').in('business_id', allBizIds).is('deleted_at', null),
          supabase.from('categories').select('id, name, business_id').in('business_id', allBizIds)
        ]);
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
          // লাভের একটাই সংজ্ঞা: বিক্রি − ক্রয় − খরচ।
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

        const [rpcRes, invRes, saleRes, purRes, expRes, transInRes] = await Promise.all([
          supabase.rpc('get_depot_report_stats', {
            p_business_id: activeBusiness.id,
            p_start_date: startIso,
            p_end_date: endIso,
            p_company_id: selectedCompany === 'All' ? null : selectedCompany,
            p_category_id: selectedCategory === 'All' ? null : selectedCategory
          }),
          supabase.from('partners').select('id, initial_capital').in('business_id', allBizIds).is('deleted_at', null),
          // ফলব্যাক হিসাবের জন্য আইটেমের কোম্পানি/ক্যাটাগরিও আনা হয় —
          // RPC ফেল করলে ক্লায়েন্টেই একই ফিল্টার প্রয়োগ করা যায় (10a)।
          supabase.from('sales').select('id, receipt_no, total_amount, sale_date, sale_items(products(companies(id, name), categories(id, name)))').eq('business_id', activeBusiness.id).eq('is_depot', true).is('deleted_at', null).gte('sale_date', startIso).lte('sale_date', endIso).order('sale_date', { ascending: false }),
          supabase.from('purchases').select('id, challan_no, total_amount, purchase_date, purchase_items(products(companies(id, name), categories(id, name)))').eq('business_id', activeBusiness.id).eq('is_depot', true).is('deleted_at', null).gte('purchase_date', startIso).lte('purchase_date', endIso).order('purchase_date', { ascending: false }),
          supabase.from('expenses').select('id, expense_type, amount, date').eq('business_id', activeBusiness.id).eq('is_depot', true).is('deleted_at', null).gte('date', startDay).lte('date', endDay).order('date', { ascending: false }),
          supabase.from('cashbox_transactions').select('amount').eq('business_id', activeBusiness.id).eq('is_depot', true).eq('tx_type', 'transport_in').is('deleted_at', null).gte('tx_date', startDay).lte('tx_date', endDay)
        ]);

        // মোট ইনভেস্ট = প্রারম্ভিক মূলধন + পরের বিনিয়োগ (ধনাত্মক
        // partner_transactions) — পার্টনার পেজের একই সংজ্ঞা।
        const invPartnerIds = (invRes.data || []).map((c: any) => c.id);
        const invTxRes = invPartnerIds.length
          ? await supabase.from('partner_transactions').select('amount').in('partner_id', invPartnerIds).is('deleted_at', null)
          : { data: [] as any[] };
        const totalInv = (invRes.data?.reduce((a, c) => a + Number(c.initial_capital || 0), 0) || 0)
          + ((invTxRes.data || []).filter((t: any) => Number(t.amount) > 0).reduce((a: number, t: any) => a + Number(t.amount || 0), 0));
        // Wave 3 (10a) — RPC না থাকলে/ফেল করলে ফলব্যাক হিসাবেও
        // কোম্পানি/ক্যাটাগরি ফিল্টার প্রযোজ্য হয়: বিক্রি/ক্রয়ের কোনো
        // আইটেমের পণ্য নির্বাচিত কোম্পানি/ক্যাটাগরির হলে সেই লেনদেন
        // ধরা হয়। খরচের রো-তে কোম্পানি/ক্যাটাগরি কলাম নেই, তাই খরচে
        // এই দুই ফিল্টার প্রযোজ্য হয় না (শুধু সময়ের ফিল্টার)।
        const rowMatchesFilters = (row: any, itemsKey: string) => {
          if (selectedCompany === 'All' && selectedCategory === 'All') return true;
          const items = row[itemsKey] || [];
          return items.some((it: any) => {
            const compId = it.products?.companies?.id;
            const catId = it.products?.categories?.id;
            const compOk = selectedCompany === 'All' || compId === selectedCompany;
            const catOk = selectedCategory === 'All' || catId === selectedCategory;
            return compOk && catOk;
          });
        };
        const filteredSales = (saleRes.data || []).filter((s: any) => rowMatchesFilters(s, 'sale_items'));
        const filteredPurchases = (purRes.data || []).filter((p: any) => rowMatchesFilters(p, 'purchase_items'));
        const calcSales = filteredSales.reduce((a, c) => a + Number(c.total_amount || 0), 0) || 0;
        const calcPurchases = filteredPurchases.reduce((a, c) => a + Number(c.total_amount || 0), 0) || 0;
        const calcExpenses = expRes.data?.reduce((a, c) => a + Number(c.amount || 0), 0) || 0;
        const transIn = transInRes.data?.reduce((a, c) => a + Number(c.amount || 0), 0) || 0;
        const transOut = expRes.data?.filter((e: any) => e.expense_type === 'পরিবহন খরচ').reduce((a, c) => a + Number(c.amount || 0), 0) || 0;
        const transportSurplus = transIn - transOut;

        const rpcData = (!rpcRes.error && rpcRes.data) ? rpcRes.data : {};
        const totalSales = Number(rpcData.totalSales ?? calcSales);
        const totalPurchases = Number(rpcData.totalPurchases ?? calcPurchases);
        const totalExpenses = Number(rpcData.totalExpenses ?? calcExpenses);
        // লাভের একটাই সংজ্ঞা (দোকান রিপোর্টের মতো): মোট বিক্রি − মোট ক্রয় − মোট খরচ।
        // RPC-র totalProfit ব্যবহার করা হয় না — রিপোতে RPC-র SQL নেই, তাই এর সংজ্ঞা
        // যাচাই করা যায় না; আগের কোড এতে পরিবহন উদ্বৃত্ত যোগ করত, ফলে RPC যদি
        // তা আগেই ধরে থাকে তবে দুইবার যোগ হওয়ার ঝুঁকি ছিল।
        // পরিবহন উদ্বৃত্ত লাভে যোগ হয় না — এটি আলাদা লাইন হিসেবে দেখানো হয়।
        const totalProfit = totalSales - totalPurchases - totalExpenses;

        setReportData({
          totalSales,
          totalPurchases,
          totalExpenses,
          totalInvestment: totalInv,
          transportIn: transIn,
          transportOut: transOut,
          transportSurplus,
          totalProfit
        });

        const combined = [
          ...filteredSales.slice(0, 3).map((s: any) => ({ ...s, type: 'sale', date: s.sale_date, amount: s.total_amount, title: s.receipt_no || 'ডিপো বিক্রি' })),
          ...filteredPurchases.slice(0, 2).map((p: any) => ({ ...p, type: 'purchase', date: p.purchase_date, amount: p.total_amount, title: p.challan_no || 'ডিপো ক্রয়' })),
          ...(expRes.data || []).slice(0, 3).map((e: any) => ({ ...e, type: 'expense', date: e.date, amount: e.amount, title: e.expense_type }))
        ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()).slice(0, 6);

        setRecentTransactions(combined);
      } catch (error: any) {
        showAppToast('রিপোর্ট লোড করতে সমস্যা: ' + error.message, 'error');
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
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-3 gap-2 shrink-0">
          <SummaryCard title="মোট ইনভেস্ট (প্রারম্ভিক+পরের, সর্বমোট)" value={reportData.totalInvestment} icon={Wallet} color="#0A2540" bg="bg-white" border="border-da-cardBorder" textColor="text-da-depotNavy" isLoading={isLoading} onClick={() => { setDetailType({ key: 'investment', title: 'মোট ইনভেস্টের বিস্তারিত (সর্বমোট)' }); setIsDetailModalOpen(true); }} />
          <SummaryCard title="মোট ক্রয়" value={reportData.totalPurchases} icon={ShoppingBag} color="#0A2540" bg="bg-white" border="border-da-cardBorder" textColor="text-da-depotNavy" isLoading={isLoading} onClick={() => { setDetailType({ key: 'purchases', title: 'মোট ক্রয়ের বিস্তারিত' }); setIsDetailModalOpen(true); }} />
          <SummaryCard title="মোট বিক্রি" value={reportData.totalSales} icon={TrendingUp} color="#0A2540" bg="bg-white" border="border-da-cardBorder" textColor="text-da-green" isLoading={isLoading} onClick={() => { setDetailType({ key: 'sales', title: 'মোট বিক্রির বিস্তারিত' }); setIsDetailModalOpen(true); }} />
          <SummaryCard title="মোট খরচ" value={reportData.totalExpenses} icon={Banknote} color="#0A2540" bg="bg-white" border="border-da-cardBorder" textColor="text-da-red" isLoading={isLoading} onClick={() => { setDetailType({ key: 'expenses', title: 'মোট খরচের বিস্তারিত' }); setIsDetailModalOpen(true); }} />
          <SummaryCard title="গাড়ি ভাড়া উদ্বৃত্ত" value={reportData.transportSurplus} icon={Truck} color="#0A2540" bg="bg-white" border="border-da-cardBorder" textColor="text-da-depotNavy" isLoading={isLoading} onClick={() => { setDetailType({ key: 'transport', title: 'গাড়ি ভাড়ার হিসাব' }); setIsDetailModalOpen(true); }} />
          <SummaryCard title="মোট লাভ (ডিপো, নির্বাচিত সময়)" value={reportData.totalProfit} icon={Target} color="#0A2540" bg="bg-white" border="border-da-cardBorder" textColor="text-da-green" isLoading={isLoading} onClick={() => { setDetailType({ key: 'profit', title: 'লাভ-ক্ষতির হিসাব' }); setIsDetailModalOpen(true); }} />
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
              <td className="border border-black p-2 font-bold">মোট খরচ</td>
              <td className="border border-black p-2 font-bold text-right">৳ {formatMoney(reportData.totalExpenses)}</td>
              <td className="border border-black p-2 font-bold">গাড়ি ভাড়া উদ্বৃত্ত</td>
              <td className="border border-black p-2 font-bold text-right">৳ {formatMoney(reportData.transportSurplus)}</td>
            </tr>
            <tr>
              <td className="border border-black p-2 font-bold">মোট ইনভেস্ট (সর্বমোট)</td>
              <td className="border border-black p-2 font-bold text-right">৳ {formatMoney(reportData.totalInvestment)}</td>
              <td className="border border-black p-2 font-bold">নিট লাভ</td>
              <td className="border border-black p-2 font-bold text-right">৳ {formatMoney(reportData.totalProfit)}</td>
            </tr>
          </tbody>
        </table>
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
              <div><label className="text-xs font-bold text-da-textMuted mb-1 block">শুরুর তারিখ</label><input type="date" value={tempStartDate} onChange={e => setTempStartDate(e.target.value)} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm" /></div>
              <div><label className="text-xs font-bold text-da-textMuted mb-1 block">শেষ তারিখ</label><input type="date" value={tempEndDate} onChange={e => setTempEndDate(e.target.value)} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm" /></div>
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
                      else if (row.id === 'pr2') setDetailType({ key: 'purchases', title: 'মোট ক্রয়ের বিস্তারিত' });
                      else if (row.id === 'pr3') setDetailType({ key: 'expenses', title: 'মোট খরচের বিস্তারিত' });
                      else if (row.id === 'pr4') setDetailType({ key: 'transport', title: 'গাড়ি ভাড়ার হিসাব' });
                    }}
                    className={`bg-white p-3 rounded-xl border border-da-cardBorder flex justify-between items-center font-bold text-sm ${row.id !== 'pr5' ? 'cursor-pointer hover:bg-da-depotBg/40 active:scale-[0.98]' : 'bg-da-depotBg/60 border-da-cardBorder'} transition-all`}
                  >
                    <span className="flex items-center gap-1.5">{row.label} {row.id !== 'pr5' && <ChevronRight size={14} className="text-gray-400" />}</span>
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
                        {item.companies?.name || String(item.note || '').match(/\[কোম্পানি-হিসাব: id=[^;\]]+;name=([^;\]]*)\]/)?.[1]?.trim() || item.suppliers?.name ? ` | ${item.companies?.name || String(item.note || '').match(/\[কোম্পানি-হিসাব: id=[^;\]]+;name=([^;\]]*)\]/)?.[1]?.trim() || item.suppliers?.name}` : ''}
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