import { useState, useEffect, useMemo } from 'react';
import {
  Filter, X, Plus, Minus, CalendarDays, Search,
  Loader2, WalletCards, ArrowDownLeft, ArrowUpRight, Trash2, ChevronRight, FileText
} from 'lucide-react';
import { toBangla, numberToWordsBn, toMoney, toSignedMoney, inPeriod, periodRangeLabel, formatMoney, friendlyErrorMessage, localDateStr, paymentMethodLabel, formatDate, PAYMENT_METHODS } from '../lib/utils';
import { BankSelect } from '../components/FormKit';
import { useAppContext } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { demoCashboxRows, demoRecordCash, demoDeleteCash, demoDeleteExpenseLine, demoDeletePartnerTxLine, demoDeleteLoanCashLine, demoDeleteDealerTransferLine, demoDealerLedger, demoDeletedItems } from '../lib/demoData';
import { showAppToast } from '../components/PremiumToast';
import TransactionDetailsPage from './TransactionDetailsPage';
import { ReceiptModal, type ReceiptData } from './ReceiptModal';
import { PageHeader, ConfirmDialog } from '../components/ui';
import { fetchAllPaged } from '../lib/db';
import { deleteDealerTransferLine } from '../lib/transferDelete';

interface Props {
  onBack: () => void;
  isDepot?: boolean;
}

interface CashTx {
  id: string;
  rawId?: string;
  source: 'manual' | 'sale' | 'purchase' | 'expense' | 'dealer' | 'company' | 'partner' | 'due' | 'loan';
  type: string;
  title: string;
  amount: number;
  isIncome: boolean;
  rawDate: number;
  date: string;
  note?: string;
}

export default function CashboxPage({ onBack, isDepot = false }: Props) {
  const { isDemoMode, demoVersion } = useAppContext();
  const { activeBusiness } = useAuth();
  const allBizIds = activeBusiness?.id ? [activeBusiness.id] : []; // fix16: শুধু সক্রিয় ব্যবসা

  const [transactions, setTransactions] = useState<CashTx[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  // ✅ বিস্তারিত দেখার স্টেট
  const [selectedTx, setSelectedTx] = useState<{ id: string; type: 'sale' | 'purchase' } | null>(null);
  const [selectedExpenseReceipt, setSelectedExpenseReceipt] = useState<ReceiptData | null>(null);
  const [selectedManualTx, setSelectedManualTx] = useState<CashTx | null>(null);

  const [activeFilter, setActiveFilter] = useState<'day' | 'week' | 'month' | 'year' | 'all' | 'custom'>('month');
  const [isCustomDateOpen, setIsCustomDateOpen] = useState(false);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [isFilterModalOpen, setIsFilterModalOpen] = useState(false);
  const [filterType, setFilterType] = useState('সব');

  const [cashModalMode, setCashModalMode] = useState<'in' | 'out' | null>(null);
  const [deleteConfirmTx, setDeleteConfirmTx] = useState<CashTx | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [cashAmount, setCashAmount] = useState('');
  const [cashMethod, setCashMethod] = useState('cash');
  const [cashBank, setCashBank] = useState('');
  const [note, setNote] = useState('');

  const fetchCashboxData = async () => {
    setIsLoading(true);
    try {
      if (isDemoMode) {
        // ডেমো store-এর ক্যাশ লেজার — সব ফ্লোর নগদ এখানেই ওঠে।
        setTransactions(demoCashboxRows(isDepot) as CashTx[]);
        return;
      }
      if (!activeBusiness?.id) {
        showAppToast('ব্যবসা লোড হয়নি — ক্যাশবক্স দেখানো যাচ্ছে না।', 'error');
        setTransactions([]);
        return;
      }
      const bizId = activeBusiness.id;

      // দোকান পরিধিতে পুরনো null is_depot সারিও দোকানেরই।
      const scope = (q: any) => isDepot ? q.eq('is_depot', true) : q.or('is_depot.is.null,is_depot.eq.false');
      // ১০০০ সারির নীরব কাটা নয় — range দিয়ে সব সারি আনা হয়।
      const queries: any[] = [
        fetchAllPaged((f, t) => scope(supabase.from('cashbox_transactions').select('*').eq('business_id', bizId)).is('deleted_at', null).order('id').range(f, t)),
        fetchAllPaged((f, t) => scope(supabase.from('sales').select('id, receipt_no, paid_amount, sale_date, note').eq('business_id', bizId)).is('deleted_at', null).gt('paid_amount', 0).order('id').range(f, t)),
        fetchAllPaged((f, t) => scope(supabase.from('purchases').select('id, challan_no, paid_amount, purchase_date, note').eq('business_id', bizId)).is('deleted_at', null).gt('paid_amount', 0).order('id').range(f, t)),
        fetchAllPaged((f, t) => scope(supabase.from('expenses').select('id, expense_type, reason, for_whom, amount, date, note').eq('business_id', bizId)).is('deleted_at', null).order('id').range(f, t)),
        // বাকি আদায়/পরিশোধের রেকর্ড (SQL 10) — আদায়ের তারিখে ওঠে।
        fetchAllPaged((f, t) => scope(supabase.from('due_payments').select('id, party_kind, party_name, direction, amount, allocations, payment_date, note').eq('business_id', bizId)).is('deleted_at', null).order('id').range(f, t)),
      ];

      if (isDepot) {
        // হযরতের সিদ্ধান্ত: কোম্পানি পেমেন্ট ক্যাশবক্সে লেখা/দেখানো হবে না।
        queries.push((async () => {
          // safe delete করা ট্রান্সফার লাইনের নগদ ক্যাশবক্সে থাকে না।
          let res: any = await fetchAllPaged((f, t) => supabase.from('depot_dealer_ledger')
            .select('id, entry_type, total_amount, paid_amount, entry_date, notes')
            .eq('business_id', bizId).is('deleted_at', null).order('id').range(f, t));
          if (res.error && /deleted_at/.test(String(res.error.message || ''))) {
            res = await fetchAllPaged((f, t) => supabase.from('depot_dealer_ledger')
              .select('id, entry_type, total_amount, paid_amount, entry_date, notes')
              .eq('business_id', bizId).order('id').range(f, t));
          }
          return res;
        })());
      }

      const [manualRes, saleRes, purRes, expRes, duePayRes, dealLedRes] = await Promise.all(queries);
      // due_payments টেবিল না থাকলে (SQL 10 চলেনি) ক্যাশবক্স ভাঙে না —
      // আদায় আগের মতো দলিলের তারিখেই ওঠে (নিরাপদ fallback)।
      const duePayments: any[] = duePayRes?.error ? [] : (duePayRes?.data || []);
      const firstErr = [manualRes, saleRes, purRes, expRes, dealLedRes].find((r: any) => r?.error)?.error;
      if (firstErr) throw firstErr;
      const list: CashTx[] = [];

      (manualRes?.data || []).forEach((m: any) => {
        const d = new Date(m.tx_date || m.created_at);
        list.push({
          id: m.id,
          rawId: m.id,
          source: 'manual',
          type: m.tx_type === 'transport_in' ? 'কোম্পানি গাড়ি ভাড়া' : m.is_income ? 'ক্যাশ ইন' : 'ক্যাশ আউট',
          title: m.title || (m.is_income ? 'নগদ জমা' : 'নগদ খরচ'),
          amount: Number(m.amount || 0),
          isIncome: Boolean(m.is_income),
          rawDate: d.getTime(),
          date: formatDate(d),
          note: m.note || ''
        });
      });

      // কোন দলিলে আদায়/পরিশোধে কত প্রয়োগ হয়েছে — দলিলের নগদ
      // থেকে ওই অংশ বাদ, নইলে একই টাকা দুইবার (দলিলের তারিখে ও
      // আদায়ের তারিখে) গোনা হতো।
      const allocatedByDoc = new Map<string, number>();
      duePayments.forEach((dp: any) => {
        (Array.isArray(dp.allocations) ? dp.allocations : []).forEach((a: any) => {
          const key = String(a?.doc_id || '');
          if (key) allocatedByDoc.set(key, (allocatedByDoc.get(key) || 0) + Number(a?.amount || 0));
        });
      });

      (saleRes?.data || []).forEach((s: any) => {
        const cashAtSale = Math.max(0, Number(s.paid_amount || 0) - (allocatedByDoc.get(String(s.id)) || 0));
        if (cashAtSale <= 0) return;
        const d = new Date(s.sale_date);
        list.push({
          id: `sale_${s.id}`,
          rawId: s.id,
          source: 'sale',
          type: 'নগদ বিক্রি',
          title: `বিক্রি #${s.receipt_no || s.id.slice(0, 6).toUpperCase()}`,
          amount: cashAtSale,
          isIncome: true,
          rawDate: d.getTime(),
          date: formatDate(d),
          note: s.note || ''
        });
      });

      (purRes?.data || []).forEach((p: any) => {
        const cashAtPurchase = Math.max(0, Number(p.paid_amount || 0) - (allocatedByDoc.get(String(p.id)) || 0));
        if (cashAtPurchase <= 0) return;
        const d = new Date(p.purchase_date);
        list.push({
          id: `pur_${p.id}`,
          rawId: p.id,
          source: 'purchase',
          type: 'নগদ ক্রয়',
          title: `ক্রয় ${p.challan_no ? `#${p.challan_no}` : ''}`.trim(),
          amount: cashAtPurchase,
          isIncome: false,
          rawDate: d.getTime(),
          date: formatDate(d),
          note: p.note || ''
        });
      });

      (expRes?.data || []).forEach((e: any) => {
        const d = new Date(e.date);
        list.push({
          id: `exp_${e.id}`,
          rawId: e.id,
          source: 'expense',
          type: e.expense_type === 'পরিবহন খরচ' ? 'গাড়ি ভাড়া' : 'খরচ',
          title: e.expense_type || 'খরচ',
          amount: Number(e.amount || 0),
          isIncome: false,
          rawDate: d.getTime(),
          date: formatDate(d),
          note: [e.for_whom, e.note].filter(Boolean).join(' • ')
        });
      });

      duePayments.forEach((dp: any) => {
        const amt = Number(dp.amount || 0);
        if (!amt) return;
        const isIncome = dp.direction !== 'out';
        const dateStr = String(dp.payment_date || '');
        const d = /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? new Date(`${dateStr}T00:00:00`) : new Date(dateStr);
        if (isNaN(d.getTime())) return;
        const label = isIncome ? 'বাকি আদায়' : 'বাকি পরিশোধ';
        list.push({
          id: `duepay_${dp.id}`,
          rawId: dp.id,
          source: 'due',
          type: label,
          title: dp.party_name ? `${label} (${dp.party_name})` : label,
          amount: Math.abs(amt),
          isIncome,
          rawDate: d.getTime(),
          date: formatDate(d),
          note: dp.note || ''
        });
      });

      if (isDepot) {
        (dealLedRes?.data || []).forEach((dl: any) => {
          // C-6: ডিপো বিক্রির নগদ sales.paid_amount-এ ইতিমধ্যে গোনা হয়;
        // একই বিক্রির ডিলার-লেজার row (নোটে 'বিক্রি') আবার গুনলে দ্বিগুণ।
        // শুধু ডিলার ট্রান্সফারের নগদ ও পেমেন্ট এখানে গোনা হয়।
        const isDepotSaleRow = dl.entry_type === 'transfer' && /^বিক্রি[\s(]/.test(String(dl.notes || ''));
        if (isDepotSaleRow) return;
        // অফিসার আদায় অনুমোদনে due_payments-এও ওঠে (ক্যাশবক্স সেখান
        // থেকে গোনে) — একই আদায়ের লেজার payment আবার গুনলে দ্বিগুণ।
        if (dl.entry_type === 'payment' && /^অফিসার আদায় অনুমোদিত/.test(String(dl.notes || ''))) return;
        // payment ধনাত্মক = ডিলার জমা (ক্যাশ ইন), ঋণাত্মক = ডিলারের
        // অগ্রিম ফেরত (ক্যাশ আউট) — DueKhataPage অগ্রিম ফেরতে ঋণাত্মক
        // payment লেখে। transfer-এর নগদ সবসময় ক্যাশ ইন।
        const signedAmt = dl.entry_type === 'payment' ? Number(dl.total_amount || 0) : dl.entry_type === 'transfer' ? Number(dl.paid_amount || 0) : 0;
          if (signedAmt === 0 || (dl.entry_type === 'transfer' && signedAmt < 0)) return;
          const d = new Date(dl.entry_date);
          list.push({
            id: `dl_${dl.id}`,
            rawId: dl.id,
            source: 'dealer',
            type: signedAmt > 0 ? 'ডিলার জমা' : 'ডিলারকে অগ্রিম ফেরত',
            title: signedAmt > 0 ? 'ডিলার থেকে নগদ প্রাপ্তি' : 'ডিলারকে অগ্রিম ফেরত',
            amount: Math.abs(signedAmt),
            isIncome: signedAmt > 0,
            rawDate: d.getTime(),
            date: formatDate(d),
            note: dl.notes || ''
          });
        });

      }

      // পার্টনার জমা/উত্তোলন ক্যাশ প্রবাহে: partner_transactions-এর
      // সাইনসহ amount (ধনাত্মক জমা = ক্যাশ ইন, ঋণাত্মক উত্তোলন =
      // ক্যাশ আউট), transaction_date অনুযায়ী। পার্টনার এই ব্যবসার
      // (partners.business_id) হলেই এই ক্যাশবক্সে — দোকান/ডিপোতে
      // দ্বিগুণ গোনা নয়। কোম্পানি পেমেন্ট আগের মতোই ক্যাশবক্সে নয়।
      const { data: partnerRows, error: partnerErr } = await fetchAllPaged((f, t) => supabase
        .from('partners').select('*').eq('business_id', bizId).is('deleted_at', null).order('id').range(f, t));
      if (partnerErr) throw partnerErr;
      const partnerNameById = new Map((partnerRows || []).filter((r: any) => (r.is_depot !== false) === isDepot).map((r: any) => [String(r.id), r.name || 'পার্টনার']));
      if (partnerNameById.size > 0) {
        let { data: partnerTxs, error: partnerTxErr }: { data: any[] | null; error: any } = await fetchAllPaged((f, t) => supabase
          .from('partner_transactions')
          .select('id, partner_id, amount, transaction_date, note, payment_method, bank_name')
          .in('partner_id', [...partnerNameById.keys()])
          .is('deleted_at', null).order('id').range(f, t));
        if (partnerTxErr && /bank_name/i.test(String(partnerTxErr.message || ''))) {
          // SQL ১৮ চালানো না থাকলে ব্যাংকের ঘর ছাড়াই পড়া হয়।
          ({ data: partnerTxs, error: partnerTxErr } = await fetchAllPaged((f, t) => supabase
            .from('partner_transactions')
            .select('id, partner_id, amount, transaction_date, note, payment_method')
            .in('partner_id', [...partnerNameById.keys()])
            .is('deleted_at', null).order('id').range(f, t)));
        }
        if (partnerTxErr) throw partnerTxErr;
        (partnerTxs || []).forEach((pt: any) => {
          const signed = Number(pt.amount || 0);
          if (!signed) return;
          const isIncome = signed > 0;
          const dateStr = String(pt.transaction_date || '');
          const d = /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? new Date(`${dateStr}T00:00:00`) : new Date(dateStr);
          if (isNaN(d.getTime())) return;
          const label = isIncome ? 'পার্টনার জমা' : 'পার্টনার উত্তোলন';
          list.push({
            id: `ptx_${pt.id}`,
            rawId: pt.id,
            source: 'partner',
            type: label,
            title: `${label} (${partnerNameById.get(String(pt.partner_id)) || 'পার্টনার'})`,
            amount: Math.abs(signed),
            isIncome,
            rawDate: d.getTime(),
            date: formatDate(d),
            note: [pt.note, pt.payment_method && pt.payment_method !== 'cash' ? paymentMethodLabel(pt.payment_method, pt.bank_name) : ''].filter(Boolean).join(' • ')
          });
        });
      }

      // ঋণ: ব্যবসার সামগ্রিক — দুই মোডের ক্যাশবক্সেই ওঠে। নিলে যোগ,
      // পরিশোধে বাদ; দিলে বাদ, ফেরত পেলে যোগ। মাধ্যম যাই হোক ক্যাশে।
      // টেবিল না থাকলে (SQL ১১ চলেনি) ক্যাশবক্স ভাঙে না।
      try {
        const [loanRes, loanPayRes] = await Promise.all([
          fetchAllPaged((f, t) => supabase.from('loans').select('*').in('business_id', allBizIds.length ? allBizIds : [bizId]).is('deleted_at', null).order('id').range(f, t)),
          fetchAllPaged((f, t) => supabase.from('loan_payments').select('*').in('business_id', allBizIds.length ? allBizIds : [bizId]).is('deleted_at', null).order('id').range(f, t)),
        ]);
        if (!loanRes.error && !loanPayRes.error) {
          const loanById = new Map((loanRes.data || []).map((l: any) => [String(l.id), l]));
          const pushLoan = (id: string, title: string, amount: number, isIncome: boolean, dateStr: string, note: string, method: string, bankName?: string) => {
            const d = /^\d{4}-\d{2}-\d{2}$/.test(String(dateStr).slice(0, 10))
              ? new Date(`${String(dateStr).slice(0, 10)}T00:00:00`) : new Date(dateStr);
            if (isNaN(d.getTime()) || amount <= 0) return;
            list.push({
              id, source: 'loan', type: 'ঋণ', title, amount, isIncome,
              rawDate: d.getTime(),
              date: formatDate(d),
              note: [note, method && method !== 'cash' ? paymentMethodLabel(method, bankName) : ''].filter(Boolean).join(' • '),
            });
          };
          (loanRes.data || []).forEach((l: any) => {
            const taken = l.direction === 'taken';
            pushLoan(`loan_${l.id}`, taken ? `ঋণ নিয়েছি (${l.party_name})` : `ঋণ দিয়েছি (${l.party_name})`,
              Number(l.amount || 0), taken, l.loan_date, l.note || '', l.payment_method || '', l.bank_name || '');
          });
          (loanPayRes.data || []).forEach((pay: any) => {
            const loan = loanById.get(String(pay.loan_id));
            if (!loan) return;
            const taken = loan.direction === 'taken';
            pushLoan(`loanpay_${pay.id}`, taken ? `ঋণ পরিশোধ (${loan.party_name})` : `ঋণ ফেরত পেয়েছি (${loan.party_name})`,
              Number(pay.amount || 0), !taken, pay.payment_date, pay.note || '', pay.payment_method || '', pay.bank_name || '');
          });
        }
      } catch { /* ঋণের টেবিল না থাকলে বাকি ক্যাশবক্স ঠিক থাকে */ }

      setTransactions(list.sort((a, b) => b.rawDate - a.rawDate));
    } catch (error: any) {
      showAppToast(friendlyErrorMessage(error, 'ক্যাশবক্স লোড করা যায়নি — আবার চেষ্টা করুন।'), 'error');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchCashboxData();
  }, [isDemoMode, demoVersion, activeBusiness?.id, isDepot]);

  const filteredList = useMemo(() => {
    return transactions.filter(tx => {
      const q = searchQuery.toLowerCase();
      const matchSearch = !q || tx.title.toLowerCase().includes(q) || tx.type.toLowerCase().includes(q) || (tx.note && tx.note.toLowerCase().includes(q));
      const matchDate = inPeriod(tx.rawDate, activeFilter, startDate, endDate);

      let matchType = true;
      if (filterType === 'ক্যাশ ইন (সব জমা)') matchType = tx.isIncome;
      else if (filterType === 'ক্যাশ আউট (সব খরচ)') matchType = !tx.isIncome;
      else if (filterType === 'নগদ বিক্রি') matchType = tx.source === 'sale';
      else if (filterType === 'নগদ ক্রয়') matchType = tx.source === 'purchase';
      else if (filterType === 'খরচ ও গাড়ি ভাড়া') matchType = tx.source === 'expense' || tx.type === 'কোম্পানি গাড়ি ভাড়া';
      else if (filterType === 'ম্যানুয়াল লেনদেন') matchType = tx.source === 'manual';

      return matchSearch && matchDate && matchType;
    });
  }, [transactions, searchQuery, activeFilter, startDate, endDate, filterType]);

  const cashInTotal = filteredList.filter(t => t.isIncome).reduce((a, c) => a + c.amount, 0);
  const cashOutTotal = filteredList.filter(t => !t.isIncome).reduce((a, c) => a + c.amount, 0);
  const balance = cashInTotal - cashOutTotal;
  const allTimeBalance = transactions.reduce((a, c) => a + (c.isIncome ? c.amount : -c.amount), 0);

  const handleCashSubmit = async () => {
    // Step 2 — MONEY: ম্যানুয়াল ক্যাশ এন্ট্রির অঙ্ক পূর্ণ টাকায় গোল করা হয়।
    const amt = toMoney(cashAmount);
    if (!amt || amt <= 0) return showAppToast('সঠিক টাকার পরিমাণ দিন', 'error');
    if (cashMethod === 'bank' && !cashBank.trim()) return showAppToast('কোন ব্যাংক তা বেছে নিন', 'error');
    const isIncome = cashModalMode === 'in';
    setIsSaving(true);

    try {
      if (isDemoMode) {
        demoRecordCash({
          isDepot, isIncome, amount: amt,
          // নোট শিরোনাম নয় — শিরোনাম ধরন থেকে, নোট নোটের জায়গায়।
          title: isIncome ? 'নগদ জমা' : 'নগদ উত্তোলন / খরচ',
          note: [note, cashMethod !== 'cash' ? paymentMethodLabel(cashMethod, cashBank) : ''].filter(Boolean).join(' • '),
        });
        setTransactions(demoCashboxRows(isDepot) as CashTx[]);
      } else if (!activeBusiness?.id) {
        throw new Error('ব্যবসা লোড হয়নি — ক্যাশ এন্ট্রি সেভ করা যাবে না।');
      } else {
        const payload: Record<string, any> = {
          business_id: activeBusiness.id,
          is_depot: isDepot,
          tx_type: isIncome ? 'manual_in' : 'manual_out',
          title: isIncome ? 'নগদ জমা' : 'নগদ উত্তোলন / খরচ',
          amount: amt,
          is_income: isIncome,
          note,
          payment_method: cashMethod,
          bank_name: cashMethod === 'bank' ? cashBank.trim() : null,
          tx_date: localDateStr()
        };
        let { error } = await supabase.from('cashbox_transactions').insert([payload]);
        if (error && /bank_name|payment_method/i.test(String(error.message || ''))) {
          delete payload.bank_name; delete payload.payment_method;
          ({ error } = await supabase.from('cashbox_transactions').insert([payload]));
          if (!error) showAppToast('সেভ হয়েছে, তবে মাধ্যম/ব্যাংকের নাম রাখতে SQL ১৮ চালাতে হবে।', 'error');
        }
        if (error) throw error;
        await fetchCashboxData();
      }

      showAppToast(`${isIncome ? 'ক্যাশ ইন' : 'ক্যাশ আউট'} সফল হয়েছে${isDemoMode ? ' (ডেমো)' : ''}!`, 'success');
      setCashModalMode(null);
      setCashAmount('');
      setNote('');
      setCashMethod('cash'); setCashBank('');
    } catch (error: any) {
      showAppToast(friendlyErrorMessage(error), 'error');
    } finally {
      setIsSaving(false);
    }
  };

  // detail থেকে ডিলিট — সব ধরনের লাইনই এখান থেকে মোছা যাবে,
  // বাকি আদায়ের লাইনসহ। হিসাব যতটা উল্টানো যায় উল্টানো হয়
  // (ঋণাত্মকসহ); পণ্য/পক্ষ/মূল দলিল না পেলে সেই অংশ বাদ দিয়ে
  // মূল এন্ট্রি রিসাইকেল বিনে যায় — মালিকের ডিলিট আটকানো নয়।
  const handleDeleteManual = async (tx: CashTx) => {
    if (isDeleting) return; // দ্বিগুণ ক্লিকে দ্বিতীয়বার নয়
    setIsDeleting(true);
    const now = new Date().toISOString();
    const softDelete = async (table: string, rowId: string) => {
      if (!rowId) return;
      const { error } = await supabase.from(table)
        .update({ deleted_at: now }).eq('id', rowId).is('deleted_at', null).select('id');
      if (error) throw error;
      // আগেই মোছা থাকলে সেটাই কাঙ্ক্ষিত অবস্থা — এরর নয়।
    };
    // ডিলার লেজার লাইন: প্রথমে হিসাবসহ মোছার চেষ্টা; কোনো বাধায়
    // (বিক্রি/সরাসরি ডেলিভারি, স্টক ঋণাত্মক, পণ্য/ডিলার নেই)
    // আটকালে যতটা উল্টানো যায় উল্টে মূল লাইন বিনে যায়।
    const deleteDealerLine = async (rowId: string) => {
      try {
        await deleteDealerTransferLine(rowId);
        return;
      } catch { /* নিচে fallback */ }
      const { data: row } = await supabase.from('depot_dealer_ledger')
        .select('*').eq('id', rowId).maybeSingle();
      if (!row || (row as any).deleted_at) return;
      const notes = String((row as any).notes || '');
      const isSaleOrDirect = ((row as any).entry_type === 'transfer'
        && (/^বিক্রি[\s(]/.test(notes) || notes.startsWith('কোম্পানি থেকে সরাসরি ডেলিভারি')));
      if (!isSaleOrDirect) {
        const qty = Math.max(0, Number((row as any).quantity || 0));
        const stockDelta = (row as any).entry_type === 'transfer' ? qty
          : (row as any).entry_type === 'return' && !(row as any).is_damaged ? -qty : 0;
        if (stockDelta !== 0 && (row as any).product_id) {
          const { data: prod } = await supabase.from('products')
            .select('id, depot_stock_quantity').eq('id', (row as any).product_id).maybeSingle();
          if (prod) {
            await supabase.from('products')
              .update({ depot_stock_quantity: Number((prod as any).depot_stock_quantity || 0) + stockDelta })
              .eq('id', (row as any).product_id);
          }
        }
        if ((row as any).dealer_id) {
          const contribution = (row as any).entry_type === 'payment' && notes === 'ট্রান্সফারে বেশি নগদ — অগ্রিম জমা'
            ? -toMoney((row as any).total_amount)
            : (row as any).entry_type === 'payment' || (row as any).entry_type === 'return'
              ? -toSignedMoney((row as any).total_amount)
              : (row as any).entry_type === 'adjustment'
                ? toSignedMoney((row as any).total_amount)
                : toMoney((row as any).total_amount) - toMoney((row as any).paid_amount);
          const { data: dealer } = await supabase.from('dealers')
            .select('id, due_balance').eq('id', (row as any).dealer_id).maybeSingle();
          if (dealer && contribution !== 0) {
            await supabase.from('dealers')
              .update({ due_balance: toSignedMoney((dealer as any).due_balance) - contribution })
              .eq('id', (row as any).dealer_id);
          }
        }
      }
      await softDelete('depot_dealer_ledger', rowId);
    };
    // বাকি আদায়/পরিশোধ: দলিল ও পক্ষের হিসাব যতটা যায় উল্টে
    // মূল আদায় বিনে (DueKhataPage-এর একই নিয়ম)।
    const deleteDueLine = async (rowId: string) => {
      const { data: pay } = await supabase.from('due_payments')
        .select('*').eq('id', rowId).maybeSingle();
      if (!pay || (pay as any).deleted_at) return;
      const amount = toMoney((pay as any).amount);
      const allocations: { doc_id: string; amount: number }[] =
        Array.isArray((pay as any).allocations) ? (pay as any).allocations : [];
      const docTable = (pay as any).direction === 'in' ? 'sales' : 'purchases';
      for (const a of allocations) {
        const alloc = toMoney(a.amount);
        const { data: doc } = await supabase.from(docTable)
          .select('id, paid_amount, due_amount').eq('id', a.doc_id).maybeSingle();
        if (!doc) continue;
        await supabase.from(docTable)
          .update({
            paid_amount: toMoney((doc as any).paid_amount) - alloc,
            due_amount: toMoney((doc as any).due_amount) + alloc,
          }).eq('id', a.doc_id);
      }
      if ((pay as any).party_id) {
        const partyTable = (pay as any).party_kind === 'supplier' ? 'suppliers' : 'customers';
        const { data: party } = await supabase.from(partyTable)
          .select('due_balance').eq('id', (pay as any).party_id).maybeSingle();
        if (party) {
          await supabase.from(partyTable)
            .update({ due_balance: toSignedMoney((party as any).due_balance) + amount })
            .eq('id', (pay as any).party_id);
        }
      }
      await softDelete('due_payments', rowId);
    };
    let skipRefetch = false;
    try {
      if (isDemoMode) {
        if (tx.source === 'manual') demoDeleteCash(isDepot, tx.id);
        else if (tx.source === 'expense') demoDeleteExpenseLine(String(tx.rawId || ''));
        else if (tx.source === 'partner') demoDeletePartnerTxLine(String(tx.rawId || ''));
        else if (tx.source === 'loan') demoDeleteLoanCashLine(tx.id);
        else if (tx.source === 'dealer') {
          try {
            demoDeleteDealerTransferLine(String(tx.rawId || ''));
          } catch {
            const row: any = (demoDealerLedger as any[]).find((r: any) => String(r.id) === String(tx.rawId || ''));
            if (row && !row.deleted_at) {
              row.deleted_at = now;
              (demoDeletedItems as any[]).unshift({
                id: row.id, is_depot: true, type: 'DealerLedger',
                name: row.notes || 'ডিলার লেজার', amount: Number(row.total_amount || 0),
                deletedAt: now, row: { ...row },
              });
            }
          }
        } else {
          // বাকি আদায়/বিক্রি/ক্রয়সহ বাকি সব লাইন ডেমোতেও মোছা যাবে।
          skipRefetch = true;
          setTransactions(prev => prev.filter(t => t.id !== tx.id));
        }
      } else if (tx.source === 'manual') {
        await softDelete('cashbox_transactions', tx.id);
      } else if (tx.source === 'expense') {
        await softDelete('expenses', String(tx.rawId || ''));
      } else if (tx.source === 'partner') {
        await softDelete('partner_transactions', String(tx.rawId || ''));
      } else if (tx.source === 'dealer') {
        await deleteDealerLine(String(tx.rawId || ''));
      } else if (tx.source === 'due') {
        await deleteDueLine(String(tx.rawId || ''));
      } else if (tx.source === 'sale') {
        await softDelete('sales', String(tx.rawId || ''));
      } else if (tx.source === 'purchase') {
        await softDelete('purchases', String(tx.rawId || ''));
      } else if (tx.source === 'company') {
        await softDelete('depot_company_ledger', String(tx.rawId || ''));
      } else if (tx.source === 'loan') {
        if (tx.id.startsWith('loanpay_')) {
          await softDelete('loan_payments', tx.id.replace('loanpay_', ''));
        } else {
          const loanId = tx.id.replace('loan_', '');
          await softDelete('loans', loanId);
          // কিস্তিও একই সময়ে বিনে (ঋণের পেজের একই নিয়ম)।
          await supabase.from('loan_payments')
            .update({ deleted_at: now }).eq('loan_id', loanId).is('deleted_at', null);
        }
      }
      showAppToast('এন্ট্রি রিসাইকেল বিনে সরানো হয়েছে!', 'success');
      setSelectedManualTx(null);
      setDeleteConfirmTx(null);
      if (!skipRefetch) await fetchCashboxData();
    } catch (err: any) {
      showAppToast(friendlyErrorMessage(err, 'ডিলিট করা যায়নি — আবার চেষ্টা করুন।'), 'error');
    } finally {
      setIsDeleting(false);
    }
  };

  const openExpenseReceipt = (tx: CashTx) => {
      const rData: ReceiptData = {
        type: 'expense',
        invoiceNo: `EXP-${String(tx.rawId || tx.id).slice(-5).toUpperCase()}`,
        date: tx.date,
        status: 'পরিশোধিত',
        shopName: activeBusiness?.name || (isDepot ? 'ডিপো' : 'দোকান'),
        shopAddress: (activeBusiness as any)?.address || '',
        shopPhone: (activeBusiness as any)?.phone || '',
        shopEmail: (activeBusiness as any)?.email || '',
        customerName: tx.title || 'খরচ',
        proprietor: '—',
        customerPhone: '—',
        customerAddress: '—',
        marketName: '—',
        officerName: 'ম্যানেজার / ক্যাশিয়ার',
        officerPhone: '—',
        officerEmail: '—',
        receiptTime: tx.date,
        vehicleNo: '—',
        driverName: '—',
        driverPhone: '—',
        transportRent: 0,
        items: [{
          id: '1',
          name: tx.title || 'ক্যাশ খরচ',
          category: 'ক্যাশবক্স খরচ',
          quantity: 1,
          unit: 'টি',
          unitPrice: tx.amount,
          totalPrice: tx.amount
        }],
        totalBags: 0,
        totalPieces: 1,
        subtotal: tx.amount,
        discount: 0,
        grandTotal: tx.amount,
        paidAmount: tx.amount,
        dueAmount: 0,
        paidInWords: numberToWordsBn(tx.amount),
        note: tx.note || ''
      };
      setSelectedExpenseReceipt(rData);
  };

  const handleTxClick = (tx: CashTx) => {
    if (isDemoMode && (tx.source === 'sale' || tx.source === 'purchase')) {
      setSelectedManualTx(tx);
    } else if (tx.source === 'sale') {
      setSelectedTx({ id: tx.rawId || tx.id.replace('sale_', ''), type: 'sale' });
    } else if (tx.source === 'purchase') {
      setSelectedTx({ id: tx.rawId || tx.id.replace('pur_', ''), type: 'purchase' });
    } else {
      // খরচসহ বাকি সব detail modal-এ — ভেতরে ডিলিট (fix22, ২২)।
      setSelectedManualTx(tx);
    }
  };

  // ✅ বিক্রি বা ক্রয়ে ক্লিক করলে পূর্ণাঙ্গ বিস্তারিত পেজ চালু হবে
  if (selectedTx) {
    return (
      <TransactionDetailsPage
        type={selectedTx.type}
        transactionId={selectedTx.id}
        onBack={() => {
          setSelectedTx(null);
          fetchCashboxData();
        }}
      />
    );
  }

  return (
    <div className={`h-[100dvh] ${isDepot ? 'bg-da-depotBg' : 'bg-da-depotBg'} text-da-textDark font-serif flex flex-col overflow-hidden w-full relative`}>
      <PageHeader title={isDepot ? 'ডিপো ক্যাশবক্স' : 'দোকান ক্যাশবক্স'} onBack={onBack} tone={isDepot ? 'depot' : 'shop'} right={<WalletCards size={20} className="text-white/80" />} />
      {deleteConfirmTx && (
        <ConfirmDialog
          message={`"${deleteConfirmTx.title}" (${formatMoney(deleteConfirmTx.amount)} ৳) এন্ট্রিটি ডিলিট করবেন? ক্যাশ ব্যালেন্স থেকে এটি বাদ যাবে।`}
          onCancel={() => { if (!isDeleting) setDeleteConfirmTx(null); }}
          onConfirm={() => { void handleDeleteManual(deleteConfirmTx); }}
        />
      )}

      <main className="flex-1 overflow-y-auto p-2.5 flex flex-col gap-2.5 pb-24">
        {/* ব্যালেন্স ও ইন/আউট কার্ড */}
        <div className={`${isDepot ? 'bg-gradient-to-br from-da-depotNavy to-da-depotBlue' : 'bg-gradient-to-br from-da-depotBlue to-da-depotBlue'} text-white p-4 rounded-2xl shadow-lg shrink-0`}>
          <p className="text-xs font-bold text-white/80 text-center">হাতে থাকা ক্যাশ ব্যালেন্স (সব সময়)</p>
          <p className={`text-3xl font-black text-center mt-1 ${allTimeBalance < 0 ? 'text-amber-300' : 'text-white'}`}>
            {isLoading ? '...' : `${formatMoney(allTimeBalance)} ৳`}
          </p>
          <p className="text-[11px] font-bold text-white/75 text-center mt-1">{periodRangeLabel(activeFilter, startDate, endDate)}: নিট {formatMoney(balance)} ৳</p>
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-2 mt-3 pt-3 border-t border-white/15">
            <div className="bg-white/10 rounded-xl p-2 flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-emerald-400/20 text-emerald-300 flex items-center justify-center shrink-0"><ArrowDownLeft size={16} /></div>
              <div className="min-w-0">
                <p className="text-[11px] text-white/75">মোট ক্যাশ ইন</p>
                <p className="font-black text-sm text-emerald-200 truncate">+{formatMoney(cashInTotal)} ৳</p>
              </div>
            </div>
            <div className="bg-white/10 rounded-xl p-2 flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-red-400/20 text-red-300 flex items-center justify-center shrink-0"><ArrowUpRight size={16} /></div>
              <div className="min-w-0">
                <p className="text-[11px] text-white/75">মোট ক্যাশ আউট</p>
                <p className="font-black text-sm text-red-200 truncate">-{formatMoney(cashOutTotal)} ৳</p>
              </div>
            </div>
          </div>
        </div>

        {/* সময় ফিল্টার */}
        <div className="flex gap-1.5 overflow-x-auto scrollbar-hide py-0.5 flex-nowrap shrink-0">
          {[
            { k: 'day', l: 'আজ' },
            { k: 'week', l: 'সপ্তাহ' },
            { k: 'month', l: 'মাস' },
            { k: 'year', l: 'বছর' },
            { k: 'all', l: 'সব সময়' },
          ].map(f => (
            <button key={f.k} onClick={() => setActiveFilter(f.k as any)} className={`px-3.5 py-1.5 rounded-xl border text-xs font-bold whitespace-nowrap transition ${activeFilter === f.k ? (isDepot ? 'bg-da-depotNavy text-white border-da-depotNavy' : 'bg-da-depotBlue text-white border-da-depotBlue') : 'bg-white text-gray-600 border-gray-200'}`}>
              {f.l}
            </button>
          ))}
          <button onClick={() => setIsCustomDateOpen(true)} className={`flex items-center gap-1 px-3 py-1.5 rounded-xl border text-xs font-bold whitespace-nowrap transition ${activeFilter === 'custom' ? 'bg-da-depotBlue text-white border-da-depotBlue' : 'bg-white text-gray-600 border-gray-200'}`}>
            <CalendarDays size={14} /> কাস্টম
          </button>
        </div>

        {/* সার্চ ও টাইপ ফিল্টার */}
        <div className="flex gap-2 shrink-0">
          <div className="flex-1 bg-white border border-gray-200 rounded-xl px-3 py-2 flex items-center gap-2 shadow-sm">
            <Search size={16} className="text-gray-400" />
            <input type="text" placeholder="লেনদেন বা নোট খুঁজুন..." value={searchQuery} onChange={e => setSearchQuery(e.target.value)} className="w-full outline-none text-xs bg-transparent" />
          </div>
          <button onClick={() => setIsFilterModalOpen(true)} className={`flex items-center gap-1 px-3 rounded-xl border text-xs font-bold shadow-sm ${filterType !== 'সব' ? 'bg-da-depotBg border-blue-400 text-da-depotNavy' : 'bg-white border-gray-200 text-gray-700'}`}>
            <Filter size={14} /> {filterType === 'সব' ? 'ফিল্টার' : filterType}
          </button>
        </div>

        {/* লেনদেন লিস্ট */}
        {isLoading ? (
          <div className="flex justify-center mt-10"><Loader2 className="animate-spin text-da-depotBlue" size={32} /></div>
        ) : filteredList.length === 0 ? (
          <div className="text-center text-gray-400 mt-10 text-xs font-bold">কোনো ক্যাশ লেনদেন পাওয়া যায়নি</div>
        ) : (
          <div className="flex flex-col gap-2 lg:grid lg:grid-cols-2 xl:grid-cols-3 lg:items-start">
            {filteredList.map(tx => (
              <div
                key={tx.id}
                onClick={() => handleTxClick(tx)}
                className="bg-white hover:bg-da-depotBg/40 p-3 rounded-xl border border-gray-200/80 shadow-sm flex justify-between items-center gap-2 cursor-pointer active:scale-[0.98] transition-all"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${tx.isIncome ? 'bg-emerald-50 text-emerald-600' : 'bg-red-50 text-red-600'}`}>
                    {tx.isIncome ? <ArrowDownLeft size={18} /> : <ArrowUpRight size={18} />}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className={`text-[11px] font-bold px-1.5 py-0.5 rounded ${tx.isIncome ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>{tx.type}</span>
                      {tx.source !== 'manual' && <span className="text-[8.5px] font-bold px-1.5 py-0.5 rounded bg-gray-100 text-gray-500">অটো</span>}
                    </div>
                    <p className="text-xs font-bold text-gray-800 truncate mt-0.5">{tx.title}</p>
                    <p className="text-[11px] text-gray-400 truncate">{tx.date}{tx.note ? ` • ${tx.note}` : ''}</p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className={`font-black text-sm ${tx.isIncome ? 'text-emerald-600' : 'text-red-600'}`}>
                    {tx.isIncome ? '+' : '-'}{toBangla(tx.amount)} ৳
                  </span>
                  {/* ডিলিট আলাদা বোতামে নয় — লাইনে চাপ দিলে বিস্তারিত
                      মোডাল খোলে, ম্যানুয়াল এন্ট্রির ডিলিট সেখানেই আছে। */}
                  <ChevronRight size={14} className="text-gray-400" />
                </div>
              </div>
            ))}
          </div>
        )}
      </main>

      {/* বটম বার */}
      <div className="fixed bottom-0 left-0 w-full bg-white border-t border-gray-200 p-2.5 z-50 flex gap-2">
        <button onClick={() => setCashModalMode('in')} className="flex-1 bg-emerald-600 text-white py-2.5 rounded-xl font-bold shadow-md active:scale-95 transition flex justify-center items-center gap-1 text-sm">
          <Plus size={18} /> ক্যাশ ইন
        </button>
        <button onClick={() => setCashModalMode('out')} className="flex-1 bg-red-500 text-white py-2.5 rounded-xl font-bold shadow-md active:scale-95 transition flex justify-center items-center gap-1 text-sm">
          <Minus size={18} /> ক্যাশ আউট
        </button>
      </div>

      {/* টাইপ ফিল্টার মডাল */}
      {isFilterModalOpen && (
        <div className="fixed inset-0 bg-black/50 z-[100] flex justify-end flex-col sm:justify-center sm:items-center backdrop-blur-sm">
          <div className="bg-white w-full sm:w-96 sm:rounded-2xl rounded-t-2xl max-h-[80vh] flex flex-col">
            <div className="p-3 border-b flex justify-between items-center">
              <span className="flex items-center gap-2 font-bold text-sm text-gray-700"><Filter size={16} /> ধরন অনুযায়ী ফিল্টার</span>
              <button onClick={() => setIsFilterModalOpen(false)} className="p-1 bg-gray-100 rounded-full"><X size={16} /></button>
            </div>
            <div className="p-3 overflow-y-auto flex flex-col gap-1 text-sm">
              {['সব', 'ক্যাশ ইন (সব জমা)', 'ক্যাশ আউট (সব খরচ)', 'নগদ বিক্রি', 'নগদ ক্রয়', 'খরচ ও গাড়ি ভাড়া', 'ম্যানুয়াল লেনদেন'].map(item => (
                <label key={item} className="flex items-center gap-3 p-2 hover:bg-gray-50 rounded-xl cursor-pointer">
                  <input type="radio" name="filter" checked={filterType === item} onChange={() => setFilterType(item)} className="w-4 h-4 text-da-depotBlue" />
                  <span className="font-bold text-xs text-gray-700">{item}</span>
                </label>
              ))}
            </div>
            <div className="p-3 border-t bg-gray-50">
              <button onClick={() => setIsFilterModalOpen(false)} className="w-full bg-da-depotBlue text-white py-2.5 rounded-xl font-bold text-sm">অ্যাপ্লাই</button>
            </div>
          </div>
        </div>
      )}

      {/* কাস্টম ডেট মডাল */}
      {isCustomDateOpen && (
        <div className="fixed inset-0 bg-black/50 z-[100] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-2xl w-full max-w-xs overflow-hidden shadow-2xl">
            <div className="bg-da-depotBlue p-3 text-white flex justify-between items-center">
              <span className="font-bold text-sm flex items-center gap-1.5"><CalendarDays size={16} /> তারিখ নির্বাচন</span>
              <button onClick={() => setIsCustomDateOpen(false)} className="p-1 bg-white/20 rounded-full"><X size={16} /></button>
            </div>
            <div className="p-4 flex flex-col gap-3">
              <div><label className="text-xs font-bold text-gray-600 mb-1 block">শুরুর তারিখ</label><input type="date" lang="bn-BD" value={startDate} onChange={e => setStartDate(e.target.value)} className="w-full border rounded-lg p-2 text-sm" /></div>
              <div><label className="text-xs font-bold text-gray-600 mb-1 block">শেষ তারিখ</label><input type="date" lang="bn-BD" value={endDate} onChange={e => setEndDate(e.target.value)} className="w-full border rounded-lg p-2 text-sm" /></div>
            </div>
            <div className="p-3 border-t bg-gray-50 flex gap-2">
              <button onClick={() => setIsCustomDateOpen(false)} className="flex-1 bg-white border py-2 rounded-xl font-bold text-xs">বাতিল</button>
              <button onClick={() => { if (startDate && endDate) { setActiveFilter('custom'); setIsCustomDateOpen(false); } else showAppToast('তারিখ নির্বাচন করুন', 'error'); }} className="flex-1 bg-da-depotBlue text-white py-2 rounded-xl font-bold text-xs">অ্যাপ্লাই</button>
            </div>
          </div>
        </div>
      )}

      {/* ক্যাশ ইন/আউট মডাল */}
      {cashModalMode && (
        <div className="fixed inset-0 bg-black/50 z-[100] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-2xl w-full max-w-sm overflow-hidden shadow-2xl">
            <div className={`${cashModalMode === 'in' ? 'bg-emerald-600' : 'bg-red-500'} p-3 flex justify-between items-center text-white`}>
              <h2 className="font-bold text-base">{cashModalMode === 'in' ? 'নতুন ক্যাশ ইন' : 'নতুন ক্যাশ আউট'}</h2>
              <button onClick={() => setCashModalMode(null)} className="p-1 bg-white/20 rounded-full"><X size={18} /></button>
            </div>
            <div className="p-4 flex flex-col gap-3">
              <div className="bg-da-depotBg border border-da-cardBorder rounded-xl p-2.5 text-center">
                <p className="text-xs text-da-depotNavy font-bold">বর্তমান ব্যালেন্স</p>
                <p className="text-lg font-black text-da-depotNavy">{toBangla(balance)} ৳</p>
              </div>
              <div>
                <label className="text-xs font-bold text-gray-600 mb-1 block">টাকার পরিমাণ *</label>
                <input type="number" value={cashAmount} onChange={e => setCashAmount(e.target.value)} placeholder="0" className="w-full border border-gray-300 rounded-xl p-2.5 text-lg font-bold outline-none focus:border-da-depotBlue" />
              </div>
              <div>
                <label className="text-xs font-bold text-gray-600 mb-1 block">মাধ্যম</label>
                <select value={cashMethod} onChange={e => setCashMethod(e.target.value)} className="w-full border border-gray-300 rounded-xl p-2.5 text-sm outline-none focus:border-da-depotBlue bg-white">
                  {PAYMENT_METHODS.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
                </select>
              </div>
              {cashMethod === 'bank' && (
                <BankSelect value={cashBank} onChange={setCashBank}
                  businessId={activeBusiness?.id} isDemoMode={isDemoMode} />
              )}
              <div>
                <label className="text-xs font-bold text-gray-600 mb-1 block">নোট</label>
                <input type="text" value={note} onChange={e => setNote(e.target.value)} placeholder="যেমন: মালিকের জমা / ব্যাংক থেকে উত্তোলন" className="w-full border border-gray-300 rounded-xl p-2.5 text-sm outline-none focus:border-da-depotBlue" />
              </div>
            </div>
            <div className="p-3 border-t bg-gray-50 flex gap-2">
              <button onClick={() => setCashModalMode(null)} className="flex-1 bg-white border py-2.5 rounded-xl font-bold text-sm">বাতিল</button>
              <button onClick={handleCashSubmit} disabled={isSaving} className={`flex-1 ${cashModalMode === 'in' ? 'bg-emerald-600' : 'bg-red-500'} text-white py-2.5 rounded-xl font-bold shadow-md flex justify-center items-center text-sm`}>
                {isSaving ? <Loader2 size={16} className="animate-spin" /> : 'নিশ্চিত করুন'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ✅ ম্যানুয়াল ও অন্যান্য ক্যাশ লেনদেনের পূর্ণাঙ্গ বিবরণ পপআপ */}
      {selectedManualTx && (
        <div className="fixed inset-0 bg-black/60 z-[120] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-2xl w-full max-w-sm overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200">
            <div className={`${selectedManualTx.isIncome ? 'bg-emerald-600' : 'bg-red-500'} p-3.5 text-white flex justify-between items-center`}>
              <span className="font-bold text-sm flex items-center gap-1.5"><FileText size={16} /> ক্যাশ লেনদেনের বিস্তারিত</span>
              <button onClick={() => setSelectedManualTx(null)} className="p-1 bg-white/20 rounded-full"><X size={16} /></button>
            </div>
            <div className="p-4 flex flex-col gap-3">
              <div className="text-center p-3 rounded-2xl bg-gray-50 border border-gray-100">
                <span className={`inline-block text-[11px] font-bold px-2 py-0.5 rounded-full mb-1 ${selectedManualTx.isIncome ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>
                  {selectedManualTx.type}
                </span>
                <p className={`text-2xl font-black ${selectedManualTx.isIncome ? 'text-emerald-600' : 'text-red-600'}`}>
                  {selectedManualTx.isIncome ? '+' : '-'}{toBangla(selectedManualTx.amount)} ৳
                </p>
                <p className="text-[11px] font-bold text-gray-500 mt-1">
                  কথায়: {numberToWordsBn(selectedManualTx.amount)}
                </p>
              </div>

              <div className="bg-white rounded-xl border border-gray-200 p-3 space-y-2 text-xs">
                <div className="flex justify-between border-b pb-1.5">
                  <span className="text-gray-500 font-bold">বিবরণ / খাত:</span>
                  <span className="font-bold text-gray-800 text-right">{selectedManualTx.title}</span>
                </div>
                <div className="flex justify-between border-b pb-1.5">
                  <span className="text-gray-500 font-bold">তারিখ:</span>
                  <span className="font-bold text-gray-800">{selectedManualTx.date}</span>
                </div>
                <div className="flex justify-between border-b pb-1.5">
                  <span className="text-gray-500 font-bold">উৎস:</span>
                  <span className="font-bold text-gray-800">{selectedManualTx.source === 'manual' ? 'সরাসরি এন্ট্রি' : 'সিস্টেম অটো'}</span>
                </div>
                {selectedManualTx.note && (
                  <div className="pt-1">
                    <span className="text-gray-500 font-bold block mb-0.5">নোট:</span>
                    <p className="bg-gray-50 p-2 rounded-lg text-gray-700 font-medium">{selectedManualTx.note}</p>
                  </div>
                )}
              </div>
            </div>
            {selectedManualTx.source === 'due' && (
              <p className="px-4 pb-2 text-[11px] font-bold text-da-textMuted">মুছলে বাকি আদায়/পরিশোধের হিসাব যতটা সম্ভব উল্টে এন্ট্রি রিসাইকেল বিনে যাবে — সেখান থেকে ফেরানো যাবে।</p>
            )}
            <div className="p-3 border-t bg-gray-50 flex gap-2">
              {['manual', 'expense', 'partner', 'loan', 'dealer', 'due', 'sale', 'purchase', 'company'].includes(selectedManualTx.source) && (
                <button
                  onClick={() => setDeleteConfirmTx(selectedManualTx)}
                  className="bg-red-50 text-red-600 border border-red-200 px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1 active:scale-95 transition"
                >
                  <Trash2 size={14} /> ডিলিট
                </button>
              )}
              {selectedManualTx.source === 'expense' && (
                <button
                  onClick={() => openExpenseReceipt(selectedManualTx)}
                  className="bg-white text-da-depotBlue border border-da-cardBorder px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1 active:scale-95 transition"
                >
                  <FileText size={14} /> রিসিট
                </button>
              )}
              <button
                onClick={() => setSelectedManualTx(null)}
                className="flex-1 bg-gray-800 text-white py-2 rounded-xl text-xs font-bold active:scale-95 transition"
              >
                বন্ধ করুন
              </button>
            </div>
          </div>
        </div>
      )}

      {/* খরচের রিসিপ্ট দেখার মডাল */}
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