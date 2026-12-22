import { useState, useEffect, useMemo } from 'react';
import { FileText, Search, Clock, Plus, Loader2, X, Check, CalendarDays, Trash2, ChevronRight } from 'lucide-react';
import { toBangla, toMoney, toSignedMoney, moneyInputError, inPeriod, formatMoney, formatDate, friendlyErrorMessage, localDateStr, PAYMENT_METHODS, paymentMethodLabel } from '../lib/utils';
import { BankSelect } from '../components/FormKit';
import { useAppContext } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { showAppToast } from '../components/PremiumToast';
import { demoDepotDealers, demoCustomers, demoSuppliers, demoCompaniesList, demoCollectOrPayDue, demoAddManualDue, demoRecordCash, demoForMode, demoOfficers } from '../lib/demoData';
import { fetchCompaniesWithDue, isMissingColumnError, insertDuePayment, fetchAllPaged } from '../lib/db';
import { PageHeader, InfoTip } from '../components/ui';

interface Props {
  onBack: () => void;
  onNavigate: (screen: string, id?: string) => void;
}

export default function DueKhataPage({ onBack, onNavigate }: Props) {
  const { isDemoMode, demoVersion } = useAppContext();
  const { activeBusiness } = useAuth();
  const allBizIds = activeBusiness?.id ? [activeBusiness.id] : []; // fix16: শপ/ডিপো সম্পূর্ণ আলাদা — শুধু সক্রিয় ব্যবসা
  
  const [searchQuery, setSearchQuery] = useState('');
  const [dueList, setDueList] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadWarnings, setLoadWarnings] = useState<string[]>([]);
  
  // Date Filter States
  // ধাপ ৩: বাকি বর্তমান ব্যালেন্স — ডিফল্ট "সব সময়" যাতে মোট ড্যাশবোর্ড/
  // রিপোর্টের সাথে মেলে; তারিখ বাছলে সেই সময়ের সারি।
  const [activeFilter, setActiveFilter] = useState('all');
  const [isCustomDateOpen, setIsCustomDateOpen] = useState(false);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  
  // Add Due Modal States
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [newDueForm, setNewDueForm] = useState({ type: 'receivable', name: '', phone: '', amount: '' });

  // Pay / Collect Modal States
  const [payItem, setPayItem] = useState<any | null>(null);
  const [recentPayments, setRecentPayments] = useState<any[]>([]);
  // আদায়/পরিশোধের এডিট নেই — লাইনে চাপ দিলে বিস্তারিত মোডাল, ডিলিট ভিতরে।
  const [selectedPayment, setSelectedPayment] = useState<any | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('cash');
  const [payBank, setPayBank] = useState('');
  const [isPaying, setIsPaying] = useState(false);
  const [payOfficerId, setPayOfficerId] = useState('');
  const [officers, setOfficers] = useState<any[]>([]);

  // fix16: ডিপোর বাকি ডিলার/কোম্পানি/সাপ্লায়ারের — কাস্টমার নয়;
  // দোকানের বাকি কাস্টমার/সাপ্লায়ারের। মোড লাইভে সক্রিয় ব্যবসা
  // থেকে, ডেমোতে সংরক্ষিত মোড থেকে।
  const isDepotBiz = isDemoMode
    ? (() => { try { return localStorage.getItem('appMode') === 'depot'; } catch { return false; } })()
    : activeBusiness?.type === 'depot';

  const fetchDues = async () => {
    setIsLoading(true);
    setLoadWarnings([]);
    try {
      if (isDemoMode) {
        // ডেমো store-এর পার্টি ব্যালেন্স থেকে — আসল মোডের একই নিয়ম:
        // প্রতিটি পার্টি একবারই, due_balance থেকে (বাকি/অগ্রিম আলাদা)।
        // তাই আদায়/পরিশোধ/ম্যানুয়াল বাকি store-এ লিখলেই তালিকা,
        // ক্যাশবক্স ও ড্যাশবোর্ড একসাথে মেলে।
        const todayStr = formatDate(new Date());
        const partyRow = (kind: string, p: any, type: string, nameSuffix = '') => ({
          id: `${kind}-${p.id}`, recordId: String(p.id), source: 'party', partyKind: kind,
          name: `${p.name || 'অজানা'}${nameSuffix}`, phone: p.phone || '',
          amount: Math.abs(toSignedMoney(p.due_balance)),
          isAdvance: toSignedMoney(p.due_balance) < 0,
          type, date: todayStr, rawDate: Date.now(),
        });
        setDueList([
          ...(!isDepotBiz ? demoForMode(demoCustomers, false).filter((c: any) => toSignedMoney(c.due_balance) !== 0)
            .map((c: any) => partyRow('customer', c, 'receivable')) : []),
          ...demoForMode(demoSuppliers, isDepotBiz).filter((s: any) => toSignedMoney(s.due_balance) !== 0)
            .map((s: any) => partyRow('supplier', s, 'payable')),
          ...(isDepotBiz ? demoDepotDealers.filter((d: any) => toSignedMoney(d.due_balance) !== 0)
            .map((d: any) => partyRow('dealer', d, 'receivable')) : []),
          ...(isDepotBiz ? demoForMode(demoCompaniesList, true).filter((c: any) => toSignedMoney(c.due_balance) !== 0)
            .map((c: any) => partyRow('company', c, 'payable', ' (কোম্পানি)')) : []),
        ]);
      } else {
        if (!activeBusiness?.id) throw new Error('ব্যবসা লোড হয়নি।');
        const [salesRes, purchasesRes, customersRes, suppliersRes, dealersRes, companiesRes] = await Promise.all([
          fetchAllPaged((f, t) => supabase.from('sales').select('id, customer_id, due_amount, paid_amount, sale_date, is_depot').eq('business_id', activeBusiness.id).is('deleted_at', null).gt('due_amount', 0).order('id').range(f, t)),
          fetchAllPaged((f, t) => supabase.from('purchases').select('id, supplier_id, due_amount, paid_amount, purchase_date, note').eq('business_id', activeBusiness.id).is('deleted_at', null).gt('due_amount', 0).order('id').range(f, t)),
          // fix16: ডিপোতে কাস্টমার আনা হয় না — ডিলারই পাওনার পার্টি।
          isDepotBiz
            ? Promise.resolve({ data: [] as any[] })
            : fetchAllPaged((f, t) => supabase.from('customers').select('id, name, phone, due_balance, created_at, deleted_at').eq('business_id', activeBusiness.id).neq('due_balance', 0).order('id').range(f, t)),
          fetchAllPaged((f, t) => supabase.from('suppliers').select('id, name, phone, due_balance, created_at, deleted_at').eq('business_id', activeBusiness.id).neq('due_balance', 0).order('id').range(f, t)),
          isDepotBiz
            ? fetchAllPaged((f, t) => supabase.from('dealers').select('id, name, phone, due_balance, created_at, deleted_at').eq('business_id', activeBusiness.id).neq('due_balance', 0).order('id').range(f, t))
            : Promise.resolve({ data: [] as any[] }),
          // C-5: ডিপোতে কোম্পানির দায় বাকির খাতায় দেখা যায়।
          // companies.due_balance কলাম না থাকলে (SQL 06-এর আগে) helper
          // ledger থেকে আনুমানিক হিসাব দেয় — পুরো খাতা ভাঙে না।
          isDepotBiz
            ? fetchCompaniesWithDue(allBizIds)
                .then(r => ({ data: r.rows.filter((c: any) => c.due_balance !== 0), warning: r.warning }))
                .catch((error: any) => ({ data: [] as any[], error }))
            : Promise.resolve({ data: [] as any[] })
        ]);
        // এক অংশ ব্যর্থ হলে পুরো খাতা খালি/০ নয় — বাকি অংশ আসল
        // তথ্য দেখাবে, ব্যর্থ অংশের আসল এরর সতর্কবার্তায় থাকবে।
        const partErrors: [string, any][] = [
          ['বিক্রির বাকি', salesRes], ['ক্রয়ের বাকি', purchasesRes],
          ['কাস্টমার', customersRes], ['সাপ্লায়ার', suppliersRes],
          ['ডিলার', dealersRes], ['কোম্পানি', companiesRes],
        ];
        const warnings = partErrors
          .filter(([, r]) => (r as any)?.error)
          .map(([label, r]) => `${label} লোড হয়নি — ${friendlyErrorMessage((r as any).error, 'আবার চেষ্টা করুন।')}`);
        // db.ts-এর সতর্কবার্তায় কাঁচা কলামের নাম থাকে — বাংলায় নিজের ভাষায়।
        if ((companiesRes as any)?.warning) warnings.push('কোম্পানির বাকি লেজার থেকে আনুমানিক হিসাব করা হয়েছে — আসল ব্যালেন্সের ঘর ডাটাবেজে এখনো তৈরি হয়নি।');
        if (warnings.length === partErrors.length) throw new Error(warnings.join(' | '));
        setLoadWarnings(warnings);

        // SINGLE SOURCE OF TRUTH: a party's due_balance already includes
        // their sale/purchase dues AND manually added / opening dues
        // (Hazrat confirmed 2026-12-10: a due sale raises due_balance).
        // So each party shows ONCE, from due_balance — sales.due_amount
        // is NEVER added on top of it. Only dues with NO linked party
        // (walk-in sale / unknown supplier) get their own row.
        let combined: any[] = [];
        // পার্টি সারির তারিখ = সর্বশেষ বাকি দলিলের তারিখ (না থাকলে
        // পার্টি তৈরির তারিখ) — আজকের তারিখ বসালে তারিখ-ফিল্টার মিথ্যা হয়।
        const latestSaleByCustomer = new Map<string, number>();
        (salesRes.data || []).forEach((x: any) => {
          if (!x.customer_id) return;
          const t = new Date(x.sale_date).getTime();
          if (!latestSaleByCustomer.has(x.customer_id) || t > latestSaleByCustomer.get(x.customer_id)!) latestSaleByCustomer.set(x.customer_id, t);
        });
        const latestPurchaseBySupplier = new Map<string, number>();
        (purchasesRes.data || []).forEach((x: any) => {
          if (!x.supplier_id) return;
          const t = new Date(x.purchase_date).getTime();
          if (!latestPurchaseBySupplier.has(x.supplier_id) || t > latestPurchaseBySupplier.get(x.supplier_id)!) latestPurchaseBySupplier.set(x.supplier_id, t);
        });
        const partyDate = (latest: number | undefined, createdAt: any) => {
          const t = latest ?? (createdAt ? new Date(createdAt).getTime() : Date.now());
          return { date: formatDate(new Date(t).toISOString()), rawDate: t };
        };

        // Party rows — one per party, total due = due_balance.
        const customerIds = new Set<string>();
        if (customersRes.data) {
          combined.push(...customersRes.data.filter((c: any) => !c.deleted_at).map((c: any) => {
            customerIds.add(c.id);
            return {
              id: `customer-${c.id}`,
              recordId: c.id,
              source: 'party',
              partyKind: 'customer',
              name: c.name || 'সাধারণ কাস্টমার',
              phone: c.phone || '',
              amount: Math.abs(toSignedMoney(c.due_balance)),
              isAdvance: toSignedMoney(c.due_balance) < 0,
              type: 'receivable',
              ...partyDate(latestSaleByCustomer.get(c.id), c.created_at)
            };
          }));
        }

        const supplierIds = new Set<string>();
        if (suppliersRes.data) {
          combined.push(...suppliersRes.data.filter((sp: any) => !sp.deleted_at).map((sp: any) => {
            supplierIds.add(sp.id);
            return {
              id: `supplier-${sp.id}`,
              recordId: sp.id,
              source: 'party',
              partyKind: 'supplier',
              name: sp.name || 'অজানা সাপ্লায়ার',
              phone: sp.phone || '',
              amount: Math.abs(toSignedMoney(sp.due_balance)),
              isAdvance: toSignedMoney(sp.due_balance) < 0,
              type: 'payable',
              ...partyDate(latestPurchaseBySupplier.get(sp.id), sp.created_at)
            };
          }));
        }

        // ডিপো মোডে ডিলার — একই নিয়ম: পার্টি একবারই, due_balance থেকে।
        if (dealersRes.data) {
          combined.push(...dealersRes.data.filter((d: any) => !d.deleted_at).map((d: any) => ({
            id: `dealer-${d.id}`,
            recordId: d.id,
            source: 'party',
            partyKind: 'dealer',
            name: d.name || 'অজানা ডিলার',
            phone: d.phone || '',
            amount: Math.abs(toSignedMoney(d.due_balance)),
            isAdvance: toSignedMoney(d.due_balance) < 0,
            type: 'receivable',
            ...partyDate(undefined, d.created_at)
          })));
        }

        // কোম্পানির দায়/অগ্রিম (ডিপো) — একটাই দায়, purchase due নয়।
        if (companiesRes.data) {
          combined.push(...companiesRes.data.map((co: any) => ({
            id: `company-${co.id}`,
            recordId: co.id,
            source: 'party',
            partyKind: 'company',
            name: `${co.name || 'কোম্পানি'} (কোম্পানি)`,
            phone: co.phone || '',
            amount: Math.abs(toSignedMoney(co.due_balance)),
            isAdvance: toSignedMoney(co.due_balance) < 0,
            type: 'payable',
            ...partyDate(undefined, co.created_at)
          })));
        }

        // Unlinked dues only: a sale/purchase whose party is NOT covered
        // by a due_balance row (no customer/supplier, or the party record
        // is gone / has zero balance) — otherwise that due would vanish
        // from the list entirely. Linked dues live inside due_balance.
        if (salesRes.data) {
          combined.push(...salesRes.data
            // ডিপো বিক্রির বাকি ডিলারের due_balance-এ থাকে — sales রো-টি
            // আলাদা দেখালে দুইবার গোনা হতো। দোকানে শুধু দোকানের বিক্রি।
            .filter((s: any) => !isDepotBiz && !s.is_depot)
            .filter((s: any) => !s.customer_id || !customerIds.has(s.customer_id))
            .map((s: any) => {
              const d = new Date(s.sale_date);
              return {
                id: `sale-${s.id}`,
                recordId: s.id,
                source: 'sale',
                name: 'সাধারণ কাস্টমার',
                phone: '',
                amount: Number(s.due_amount),
                paidAmount: Number(s.paid_amount || 0),
                type: 'receivable',
                date: formatDate(d),
                rawDate: d.getTime()
              };
            }));
        }

        if (purchasesRes.data) {
          combined.push(...purchasesRes.data
            // কোম্পানির মালের দায় কোম্পানি ব্যালেন্সে — purchase row আলাদা দায় নয়।
            .filter((p: any) => !String(p.note || '').includes('[কোম্পানি-হিসাব:'))
            .filter((p: any) => !p.supplier_id || !supplierIds.has(p.supplier_id))
            .map((p: any) => {
              const d = new Date(p.purchase_date);
              return {
                id: `purchase-${p.id}`,
                recordId: p.id,
                source: 'purchase',
                name: 'অজানা সাপ্লায়ার',
                phone: '',
                amount: Number(p.due_amount),
                paidAmount: Number(p.paid_amount || 0),
                type: 'payable',
                date: formatDate(d),
                rawDate: d.getTime()
              };
            }));
        }

        setDueList(combined.sort((a, b) => b.rawDate - a.rawDate));
        const { data: payData } = await supabase.from('due_payments').select('*')
          .eq('business_id', activeBusiness.id).is('deleted_at', null)
          .order('payment_date', { ascending: false }).limit(20);
        setRecentPayments(payData || []);
      }
    } catch (error: any) {
      console.error("Due fetch error:", error);
      showAppToast(friendlyErrorMessage(error, 'বাকির খাতা লোড করা যায়নি — আবার চেষ্টা করুন।'), 'error');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchDues();
  }, [isDemoMode, demoVersion, activeBusiness?.id]);

  // ডিলার আদায়ে অফিসার বাছাই — অফিসারের পোর্টালে আদায় দেখা যাবে।
  useEffect(() => {
    if (!isDepotBiz) { setOfficers([]); return; }
    if (isDemoMode) { setOfficers(demoOfficers as any[]); return; }
    if (!activeBusiness?.id) return;
    supabase.from('employees').select('id, name').eq('business_id', activeBusiness.id)
      .is('deleted_at', null).order('name')
      .then(({ data }) => setOfficers(data || []));
  }, [isDemoMode, demoVersion, activeBusiness?.id, isDepotBiz]);

  const filteredList = useMemo(() => {
    return dueList.filter(item => {
      const matchSearch = item.name.toLowerCase().includes(searchQuery.toLowerCase()) || (item.phone && item.phone.includes(searchQuery));
      
      const matchDate = inPeriod(item.rawDate, activeFilter, startDate, endDate);
      
      return matchSearch && matchDate;
    });
  }, [dueList, searchQuery, activeFilter, startDate, endDate]);

  const totalReceivable = filteredList.filter(item => item.type === 'receivable' && !item.isAdvance).reduce((acc, curr) => acc + curr.amount, 0);
  const totalPayable = filteredList.filter(item => item.type === 'payable' && !item.isAdvance).reduce((acc, curr) => acc + curr.amount, 0);
  const totalReceivableAdvance = filteredList.filter(item => item.type === 'receivable' && item.isAdvance).reduce((acc, curr) => acc + curr.amount, 0);
  const totalPayableAdvance = filteredList.filter(item => item.type === 'payable' && item.isAdvance).reduce((acc, curr) => acc + curr.amount, 0);
  // নিট হিসাবে অগ্রিমও ধরা হয়: পাওয়ার দিকের অগ্রিম ফেরত দিতে হবে,
  // দেওয়ার দিকের অগ্রিম ফেরত পাব — নইলে নিট অঙ্ক ভুল হতো।
  const netBalance = (totalReceivable - totalReceivableAdvance) - (totalPayable - totalPayableAdvance);

  const handleAddDue = async () => {
    if (!newDueForm.name || !newDueForm.amount) return showAppToast('নাম এবং টাকার পরিমাণ আবশ্যক', 'error');
    const amtErr = moneyInputError(newDueForm.amount);
    if (amtErr) return showAppToast(amtErr, 'error');
    
    setIsSaving(true);
    try {
      // Step 2 — MONEY: বাকির অঙ্ক পূর্ণ টাকায় গোল করা হয়; ০/ঋণাত্মক চলে না।
      // Manual due goes straight into the party's due_balance — DueKhata
      // shows each party once from due_balance (single source of truth),
      // so a manual due is never double-counted with a sale/purchase due.
      const amountNum = toMoney(newDueForm.amount);
      if (amountNum <= 0) { setIsSaving(false); return showAppToast('টাকার পরিমাণ ০-এর বেশি হতে হবে', 'error'); }
      if (isDemoMode) {
        // store-এর পার্টি ব্যালেন্সে যোগ (নাম মিললে বিদ্যমান পার্টি,
        // না মিললে নতুন) — তারপর তালিকা store থেকেই আবার পড়া হয়।
        demoAddManualDue({
          // ডিপোতে পাওনা ডিলারের, দোকানে কাস্টমারের।
          kind: newDueForm.type === 'receivable' ? (isDepotBiz ? 'dealer' : 'customer') : 'supplier',
          name: newDueForm.name, phone: newDueForm.phone, amount: amountNum, isDepot: isDepotBiz,
        });
        await fetchDues();
      } else {
        if (!activeBusiness?.id) throw new Error('ব্যবসা লোড হয়নি — বাকি যোগ করা যাবে না।');
        // Minor 8: একই পার্টি বারবার নতুন row হলে বাকি ছড়িয়ে যায় —
        // ফোন (অঙ্ক মিলিয়ে) বা নাম মিললে বিদ্যমান পার্টির ব্যালেন্সেই যোগ।
        const table = newDueForm.type === 'receivable' ? (isDepotBiz ? 'dealers' : 'customers') : 'suppliers';
        const { data: existingRows, error: existErr } = await supabase.from(table)
          .select('id, name, phone, due_balance, deleted_at').eq('business_id', activeBusiness.id);
        if (existErr) throw existErr;
        const digits = (v: any) => String(v || '').replace(/[^0-9]/g, '');
        const normName = (v: any) => String(v || '').trim().replace(/\s+/g, ' ').toLowerCase();
        const match = (existingRows || []).filter((r: any) => !r.deleted_at).find((r: any) =>
          (digits(newDueForm.phone) && digits(r.phone) === digits(newDueForm.phone)) ||
          normName(r.name) === normName(newDueForm.name));
        if (match) {
          const { error } = await supabase.from(table)
            .update({ due_balance: toSignedMoney(match.due_balance) + amountNum }).eq('id', match.id);
          if (error) throw error;
          showAppToast(`বিদ্যমান পার্টি "${match.name}"-এর বাকিতে যোগ হয়েছে (নতুন পার্টি তৈরি হয়নি)।`, 'success');
        } else {
          const { error } = await supabase.from(table).insert([{
            business_id: activeBusiness.id, name: newDueForm.name, phone: newDueForm.phone, due_balance: amountNum
          }]);
          if (error) throw error;
        }
        fetchDues();
      }
      setIsAddModalOpen(false);
      setNewDueForm({ type: 'receivable', name: '', phone: '', amount: '' });
    } catch (error: any) {
      showAppToast(friendlyErrorMessage(error), 'error');
    } finally {
      setIsSaving(false);
    }
  };

  // Party's unpaid sales/purchases, oldest first — same pattern as
  // DepotCompanyPage.fetchSupplierPurchases (purchases via supplier_id);
  // sales link via customer_id (evidenced in TransactionDetailsPage).
  const fetchPartyDocs = async (partyKind: string, partyId: string) => {
    if (!activeBusiness?.id) return [];
    if (partyKind === 'supplier') {
      const { data, error } = await supabase.from('purchases')
        .select('id, paid_amount, due_amount, purchase_date')
        .eq('business_id', activeBusiness.id)
        .eq('supplier_id', partyId)
        .is('deleted_at', null)
        .gt('due_amount', 0)
        .order('purchase_date', { ascending: true });
      if (error) throw error;
      return data || [];
    }
    const { data, error } = await supabase.from('sales')
      .select('id, paid_amount, due_amount, sale_date')
      .eq('business_id', activeBusiness.id)
      .eq('customer_id', partyId)
      .is('deleted_at', null)
      .gt('due_amount', 0)
      .order('sale_date', { ascending: true });
    if (error) throw error;
    return data || [];
  };

  const handlePayDue = async () => {
    if (!payItem) return;
    // Step 2 — MONEY: আদায়/পরিশোধের অঙ্ক পূর্ণ টাকায় গোল করা হয়।
    const payNum = toMoney(payAmount);
    if (!payAmount || payNum <= 0) return showAppToast('সঠিক পরিমাণ লিখুন', 'error');
    const payErr = moneyInputError(payAmount);
    if (payMethod === 'bank' && !payBank.trim()) return showAppToast('কোন ব্যাংক তা বেছে নিন', 'error');
    if (payErr) return showAppToast(payErr, 'error');
    // M-19: পার্টি/কোম্পানি/ডিলারে বাকির বেশি দিলে বাড়তি অগ্রিম হয়।
    // শুধু মালিকহীন দলিলে (sale/purchase row) বেশি দেওয়া যাবে না।
    if (payItem.source !== 'party' && payNum > toMoney(payItem.amount)) {
      return showAppToast('পরিমাণ বাকির চেয়ে বেশি হতে পারবে না', 'error');
    }

    setIsPaying(true);
    // আংশিক সতর্কবার্তা থাকলে (যেমন কোম্পানির ব্যালেন্স কলাম নেই)
    // success toast দেখানো হবে না — শুধু সতর্কবার্তাটাই।
    let warningMsg: string | null = null;
    try {
      if (isDemoMode) {
        if (payItem.isAdvance) {
          // অগ্রিম সারি: দিক উল্টো — ফেরত/সমন্বয়ে ব্যালেন্স শূন্যের
          // দিকে যায় (+), আরও ঋণাত্মক নয়। ক্যাশও উল্টো দিকে
          // (কাস্টমার/ডিলারের অগ্রিম ফেরত = ক্যাশ আউট, সাপ্লায়ারের
          // অগ্রিম ফেরত পাওয়া = ক্যাশ ইন); কোম্পানি ক্যাশবক্সে নয়।
          demoAddManualDue({ kind: payItem.partyKind, partyId: String(payItem.recordId), amount: payNum, isDepot: isDepotBiz });
          if (payItem.partyKind !== 'company') {
            demoRecordCash({
              isDepot: isDepotBiz || payItem.partyKind === 'dealer',
              isIncome: payItem.type === 'payable',
              amount: payNum,
              title: `অগ্রিম ফেরত (${payItem.name})`,
              note: payItem.type === 'payable' ? 'অগ্রিম ফেরত পাওয়া' : 'অগ্রিম ফেরত দেওয়া',
            });
          }
        } else {
          // store-এ আদায়/পরিশোধ — পার্টির বাকি কমে (বেশি দিলে অগ্রিম),
          // ক্যাশবক্সে ওঠে; কোম্পানি পেমেন্ট ক্যাশবক্সে যায় না (নিয়ম)।
          demoCollectOrPayDue({
            kind: payItem.partyKind, partyId: String(payItem.recordId),
            amount: payNum, isDepot: isDepotBiz,
            officerId: payItem.partyKind === 'dealer' && payOfficerId ? payOfficerId : undefined,
          });
        }
        await fetchDues();
      } else {
        if (!activeBusiness?.id) throw new Error('ব্যবসা লোড হয়নি — পরিশোধ করা যাবে না।');
        const today = localDateStr();
        // দিক সবসময় তাজা ব্যালেন্সের চিহ্ন থেকে: ধনাত্মক বাকি হলে
        // আদায়/পরিশোধে কমে (−), ঋণাত্মক অগ্রিম হলে ফেরতে বাড়ে
        // শূন্যের দিকে (+)। তালিকার পুরনো isAdvance-এর ওপর ভরসা নয়।
        if (payItem.source === 'party' && payItem.partyKind === 'company') {
          // C-5: বাকির খাতা থেকে কোম্পানিকে পরিশোধে কোম্পানির বাকি কমে
          // (বেশি দিলে অগ্রিম); অগ্রিম থাকলে ফেরত পাওয়ায় বাকি শূন্যের
          // দিকে বাড়ে। ক্যাশবক্সে লেখা হয় না।
          let ledgerId: string | null = null;
          let dueColumnMissing = false;
          try {
            const { data: coRow, error: coErr } = await supabase.from('companies')
              .select('due_balance').eq('id', payItem.recordId).single();
            // কলাম না থাকলে (SQL 06-এর আগে) পেমেন্ট ledger-এই লেখা হয় —
            // আনুমানিক হিসাব ledger থেকেই বদলাবে; ব্যালেন্স কলাম আপডেট বাদ।
            if (coErr && isMissingColumnError(coErr, 'due_balance')) dueColumnMissing = true;
            else if (coErr) throw coErr;
            const freshDue = toSignedMoney((coRow as any)?.due_balance);
            const isAdvance = dueColumnMissing ? !!payItem.isAdvance : freshDue < 0;
            const delta = isAdvance ? payNum : -payNum;
            const ledPayload: Record<string, any> = {
              business_id: activeBusiness.id, company_id: payItem.recordId,
              dealer_id: null, product_id: null,
              entry_type: 'payment', category: 'payment', payment_method: payMethod,
              bank_name: payMethod === 'bank' ? payBank.trim() : null,
              // লেজারের payment ধনাত্মক = বাকি কমে; অগ্রিম ফেরতে ঋণাত্মক
              // যাতে আনুমানিক হিসাবেও ব্যালেন্স শূন্যের দিকে যায়।
              quantity: 0, amount: -delta,
              notes: isAdvance ? `বাকির খাতা থেকে অগ্রিম ফেরত: ৳${payNum}` : `বাকির খাতা থেকে পরিশোধ: ৳${payNum}`,
              entry_date: today,
            };
            let { data: ledData, error: ledErr } = await supabase.from('depot_company_ledger').insert([ledPayload]).select('id').single();
            if (ledErr && /bank_name/i.test(String(ledErr.message || ''))) {
              delete ledPayload.bank_name;
              ({ data: ledData, error: ledErr } = await supabase.from('depot_company_ledger').insert([ledPayload]).select('id').single());
            }
            if (ledErr) throw ledErr;
            ledgerId = (ledData as any)?.id ?? null;
            if (!dueColumnMissing) {
              const { data: updRows, error: updErr } = await supabase.from('companies')
                .update({ due_balance: freshDue + delta })
                .eq('id', payItem.recordId).eq('due_balance', freshDue).select('id');
              if (updErr && isMissingColumnError(updErr, 'due_balance')) dueColumnMissing = true;
              else if (updErr) throw updErr;
              else if (!updRows || updRows.length === 0) throw new Error('কোম্পানির ব্যালেন্স এর মধ্যে বদলে গেছে — তালিকা রিফ্রেশ করে আবার চেষ্টা করুন।');
            }
            if (dueColumnMissing) {
              warningMsg = 'পেমেন্ট লেজারে লেখা হয়েছে, কিন্তু কোম্পানির ব্যালেন্সের ঘর ডাটাবেজে নেই বলে ব্যালেন্স হালনাগাদ হয়নি — সর্বশেষ SQL চালানো হয়েছে কিনা দেখুন।';
            }
          } catch (stepErr: any) {
            if (ledgerId) await supabase.from('depot_company_ledger').delete().eq('id', ledgerId);
            throw stepErr;
          }
        } else if (payItem.source === 'party' && payItem.partyKind === 'dealer') {
          // ডিলারের বাকি আদায় (Wave 3): ডিপো বিক্রির sales রো-তে
          // dealer_id কলাম নেই, তাই কোন বিক্রিতে টাকা প্রয়োগ হলো তা
          // sales রো থেকে মেলানো যায় না — আদায় depot_dealer_ledger-এ
          // 'payment' এন্ট্রি + dealers.due_balance আপডেটেই লেখা হয়
          // (DepotDealerPage-র পেমেন্ট-ফ্লোর মতো)। অগ্রিম থাকলে
          // ফেরত: ব্যালেন্স শূন্যের দিকে, লেজারে ঋণাত্মক payment
          // (ক্যাশবক্সে ক্যাশ আউট হিসাবে ওঠে)। বাকি আপডেট ফেল
          // করলে লেজার এন্ট্রিটা মুছে ফেলা হয়।
          let ledgerId: string | null = null;
          try {
            const { data: dlrRow, error: dlrErr } = await supabase.from('dealers')
              .select('due_balance').eq('id', payItem.recordId).single();
            if (dlrErr) throw dlrErr;
            const freshDue = toSignedMoney((dlrRow as any)?.due_balance);
            const isAdvance = freshDue < 0;
            const delta = isAdvance ? payNum : -payNum;
            const ledPayload: Record<string, any> = {
              business_id: activeBusiness.id,
              dealer_id: payItem.recordId,
              entry_type: 'payment',
              total_amount: -delta,
              officer_id: !isAdvance && payOfficerId ? payOfficerId : null,
              notes: `${isAdvance ? `অগ্রিম ফেরত (বাকির খাতা): ৳${payNum}` : `বাকি আদায় (বাকির খাতা): ৳${payNum}`} | মাধ্যম: ${paymentMethodLabel(payMethod, payBank)}`,
              entry_date: today
            };
            let { data: ledData, error: ledErr } = await supabase.from('depot_dealer_ledger').insert([ledPayload]).select('id').single();
            if (ledErr && /officer_id/i.test(String(ledErr.message || ''))) {
              // SQL ২০ চালানো না থাকলে অফিসারের ঘর ছাড়াই আদায় থাকে।
              delete ledPayload.officer_id;
              ({ data: ledData, error: ledErr } = await supabase.from('depot_dealer_ledger').insert([ledPayload]).select('id').single());
            }
            if (ledErr) throw ledErr;
            ledgerId = (ledData as any)?.id ?? null;
            const { data: updRows, error: partyErr } = await supabase.from('dealers')
              .update({ due_balance: freshDue + delta })
              .eq('id', payItem.recordId).eq('due_balance', freshDue).select('id');
            if (partyErr) throw partyErr;
            if (!updRows || updRows.length === 0) throw new Error('ডিলারের ব্যালেন্স এর মধ্যে বদলে গেছে — তালিকা রিফ্রেশ করে আবার চেষ্টা করুন।');
          } catch (stepErr: any) {
            if (ledgerId) await supabase.from('depot_dealer_ledger').delete().eq('id', ledgerId);
            throw stepErr;
          }
        } else if (payItem.source === 'party') {
          // Oldest-first apply to the party's unpaid sales/purchases,
          // then reduce the party's due_balance (the single source of
          // truth). অগ্রিম সারিতে দলিলে প্রয়োগ নয় — ব্যালেন্স শূন্যের
          // দিকে বাড়ে আর ক্যাশ উল্টো দিকে যায় (ম্যানুয়াল ক্যাশ এন্ট্রি)।
          // Same compensating-rollback pattern as
          // DepotCompanyPage.handleSaveSupplierPayment.
          const table = payItem.partyKind === 'supplier' ? 'purchases' : 'sales';
          const partyTable = payItem.partyKind === 'supplier' ? 'suppliers' : 'customers';
          const { data: partyRow, error: partyRowErr } = await supabase.from(partyTable)
            .select('due_balance').eq('id', payItem.recordId).single();
          if (partyRowErr) throw partyRowErr;
          const freshDue = toSignedMoney((partyRow as any)?.due_balance);
          const isAdvance = freshDue < 0;
          const delta = isAdvance ? payNum : -payNum;
          const applied: { id: string; paid: number; due: number }[] = [];
          const allocations: { doc_id: string; amount: number }[] = [];
          try {
            if (!isAdvance) {
              const docs = await fetchPartyDocs(payItem.partyKind, payItem.recordId);
              let remaining = payNum;
              for (const doc of docs) {
                if (remaining <= 0) break;
                const due = toMoney(doc.due_amount);
                if (due <= 0) continue;
                const pay = Math.min(remaining, due);
                const prevPaid = toMoney(doc.paid_amount);
                const { data: docRows, error: docErr } = await supabase.from(table).update({
                  paid_amount: prevPaid + pay,
                  due_amount: due - pay,
                }).eq('id', doc.id).eq('due_amount', doc.due_amount).select('id');
                if (docErr) throw docErr;
                if (!docRows || docRows.length === 0) throw new Error('একটি দলিলের বাকি এর মধ্যে বদলে গেছে — তালিকা রিফ্রেশ করে আবার চেষ্টা করুন।');
                applied.push({ id: doc.id, paid: prevPaid, due });
                allocations.push({ doc_id: String(doc.id), amount: pay });
                remaining -= pay;
              }
            }
            const { data: updRows, error: partyErr } = await supabase.from(partyTable)
              .update({ due_balance: freshDue + delta })
              .eq('id', payItem.recordId).eq('due_balance', freshDue).select('id');
            if (partyErr) throw partyErr;
            if (!updRows || updRows.length === 0) throw new Error('পার্টির ব্যালেন্স এর মধ্যে বদলে গেছে — তালিকা রিফ্রেশ করে আবার চেষ্টা করুন।');
            if (!isAdvance) {
              // আদায়ের রেকর্ড (SQL 10): ক্যাশবক্সে টাকা আদায়ের
              // তারিখে উঠবে। রেকর্ড ফেল করলে পুরো আদায় ফেরত যায়
              // (নিচের catch); টেবিল না থাকলে আদায় থাকে, শুধু
              // ক্যাশবক্সে দলিলের তারিখে ওঠে — সতর্কবার্তা দেওয়া হয়।
              const recId = await insertDuePayment({
                businessId: activeBusiness.id,
                isDepot: isDepotBiz,
                partyKind: payItem.partyKind === 'supplier' ? 'supplier' : 'customer',
                partyId: payItem.recordId,
                partyName: payItem.name,
                direction: payItem.type === 'receivable' ? 'in' : 'out',
                amount: payNum,
                allocations,
                paymentDate: today,
                note: payItem.type === 'receivable' ? 'বাকি আদায় (বাকির খাতা)' : 'বাকি পরিশোধ (বাকির খাতা)',
                paymentMethod: payMethod, bankName: payBank,
              });
              if (!recId) {
                warningMsg = 'আদায় হয়েছে, কিন্তু আদায়ের রেকর্ডের টেবিল ডাটাবেজে নেই বলে ক্যাশবক্সে টাকাটা মূল দলিলের তারিখে উঠবে — সর্বশেষ SQL (১০) চালানো হয়েছে কিনা দেখুন।';
              }
            }
          } catch (stepErr: any) {
            for (const a of applied) {
              await supabase.from(table).update({ paid_amount: a.paid, due_amount: a.due }).eq('id', a.id);
            }
            // ব্যালেন্স বদলে থাকলে তাও ফেরত (শর্তসহ — এর মধ্যে আবার
            // বদলে গেলে ছোঁয়া হয় না)।
            await supabase.from(partyTable).update({ due_balance: freshDue })
              .eq('id', payItem.recordId).eq('due_balance', freshDue + delta);
            throw stepErr;
          }
          if (isAdvance) {
            // অগ্রিম ফেরতের ক্যাশ প্রবাহ: কাস্টমারকে ফেরত = ক্যাশ আউট,
            // সাপ্লায়ারের কাছ থেকে ফেরত = ক্যাশ ইন। এন্ট্রি ফেল করলে
            // ব্যালেন্স আগের অবস্থায় ফিরিয়ে দেওয়া হয়।
            const isIncome = payItem.type === 'payable';
            const cashPayload: Record<string, any> = {
              business_id: activeBusiness.id,
              is_depot: isDepotBiz,
              tx_type: isIncome ? 'manual_in' : 'manual_out',
              title: `অগ্রিম ফেরত (${payItem.name})`,
              amount: payNum,
              is_income: isIncome,
              note: isIncome ? 'অগ্রিম ফেরত পাওয়া (বাকির খাতা)' : 'অগ্রিম ফেরত দেওয়া (বাকির খাতা)',
              payment_method: payMethod,
              bank_name: payMethod === 'bank' ? payBank.trim() : null,
              tx_date: today,
            };
            let { error: cashErr } = await supabase.from('cashbox_transactions').insert([cashPayload]);
            if (cashErr && /bank_name|payment_method/i.test(String(cashErr.message || ''))) {
              delete cashPayload.bank_name; delete cashPayload.payment_method;
              ({ error: cashErr } = await supabase.from('cashbox_transactions').insert([cashPayload]));
            }
            if (cashErr) {
              await supabase.from(partyTable).update({ due_balance: freshDue })
                .eq('id', payItem.recordId).eq('due_balance', freshDue + delta);
              throw new Error('অগ্রিম ফেরতের ক্যাশ এন্ট্রি লেখা যায়নি — ব্যালেন্স আগের অবস্থায় ফেরানো হয়েছে, আবার চেষ্টা করুন।');
            }
          }
        } else if (payItem.source === 'sale' || payItem.source === 'purchase') {
          // Unlinked (walk-in) দলিল — পেমেন্টের আগে তাজা row পড়ে
          // যাচাই: দলিল আছে কি না, বাকি কত আছে; পুরনো তালিকার
          // অঙ্কে টাকা বসানো হয় না। শর্তসহ আপডেটে দ্বিগুণ আদায় আটকায়।
          const table = payItem.source === 'sale' ? 'sales' : 'purchases';
          const { data: freshRow, error: freshErr } = await supabase.from(table)
            .select('id, paid_amount, due_amount, deleted_at').eq('id', payItem.recordId).maybeSingle();
          if (freshErr) throw freshErr;
          if (!freshRow || (freshRow as any).deleted_at) throw new Error('এই দলিলটি আর পাওয়া যাচ্ছে না — তালিকা রিফ্রেশ করে দেখুন।');
          const freshDue = toMoney((freshRow as any).due_amount);
          if (freshDue <= 0) throw new Error('এই দলিলের বাকি আগেই মিটে গেছে — তালিকা রিফ্রেশ করে দেখুন।');
          if (payNum > freshDue) throw new Error(`এই দলিলের বাকি এখন ${formatMoney(freshDue)} ৳ — তার বেশি দেওয়া যাবে না। তালিকা রিফ্রেশ করে দেখুন।`);
          const { data: updRows, error } = await supabase.from(table).update({
            due_amount: freshDue - payNum,
            paid_amount: toMoney((freshRow as any).paid_amount) + payNum
          }).eq('id', payItem.recordId).eq('due_amount', (freshRow as any).due_amount).is('deleted_at', null).select('id');
          if (error) throw error;
          if (!updRows || updRows.length === 0) throw new Error('দলিলের বাকি এর মধ্যে বদলে গেছে — তালিকা রিফ্রেশ করে আবার চেষ্টা করুন।');
          // আদায়ের রেকর্ড (SQL 10) — ক্যাশবক্সে আদায়ের তারিখে উঠবে।
          try {
            const recId = await insertDuePayment({
              businessId: activeBusiness.id,
              isDepot: isDepotBiz,
              partyKind: payItem.source === 'purchase' ? 'supplier' : 'customer',
              partyId: null,
              partyName: payItem.name,
              direction: payItem.source === 'sale' ? 'in' : 'out',
              amount: payNum,
              allocations: [{ doc_id: String(payItem.recordId), amount: payNum }],
              paymentDate: today,
              note: payItem.source === 'sale' ? 'বাকি আদায় (বাকির খাতা)' : 'বাকি পরিশোধ (বাকির খাতা)',
              paymentMethod: payMethod, bankName: payBank,
            });
            if (!recId) {
              warningMsg = 'আদায় হয়েছে, কিন্তু আদায়ের রেকর্ডের টেবিল ডাটাবেজে নেই বলে ক্যাশবক্সে টাকাটা মূল দলিলের তারিখে উঠবে — সর্বশেষ SQL (১০) চালানো হয়েছে কিনা দেখুন।';
            }
          } catch (recErr: any) {
            await supabase.from(table).update({
              due_amount: freshDue,
              paid_amount: toMoney((freshRow as any).paid_amount),
            }).eq('id', payItem.recordId);
            throw recErr;
          }
        }
        await fetchDues();
      }
      if (warningMsg) {
        showAppToast(warningMsg, 'error');
      } else if (payItem.isAdvance) {
        showAppToast(payItem.type === 'receivable' ? 'অগ্রিম ফেরত দেওয়া হয়েছে!' : 'অগ্রিম ফেরত পাওয়া গেছে!', 'success');
      } else {
        showAppToast(payItem.type === 'receivable' ? 'টাকা আদায় হয়েছে!' : 'টাকা পরিশোধ হয়েছে!', 'success');
      }
      setPayItem(null);
      setPayAmount(''); setPayMethod('cash'); setPayBank(''); setPayOfficerId('');
    } catch (error: any) {
      showAppToast(friendlyErrorMessage(error), 'error');
    } finally {
      setIsPaying(false);
    }
  };

  const handleDeletePayment = async (pay: any) => {
    if (!window.confirm('এই আদায়/পরিশোধ রিসাইকেল বিনে যাবে — দলিলের বাকি ও পার্টির ব্যালান্স যতটা সম্ভব আগের অবস্থায় ফিরবে, ক্যাশ থেকে বাদ যাবে। ডিলিট করবেন?')) return;
    try {
      const amount = toMoney(pay.amount);
      const allocations: { doc_id: string; amount: number }[] = Array.isArray(pay.allocations) ? pay.allocations : [];
      const docTable = pay.direction === 'in' ? 'sales' : 'purchases';
      const applied: { id: string; paid: number; due: number }[] = [];
      let partyPrev: number | null = null;
      const partyTable = pay.party_kind === 'supplier' ? 'suppliers' : 'customers';
      try {
        // মালিকের ডিলিট আটকানো যাবে না: মূল দলিল না পেলে সেই অংশ
        // বাদ, জমা বদলে গেলে ঋণাত্মক জমাসহ হিসাব উল্টাবে, পক্ষ
        // না পেলে ব্যালান্সের অংশ বাদ — মূল এন্ট্রি বিনে যাবেই।
        for (const a of allocations) {
          const alloc = toMoney(a.amount);
          const { data: doc } = await supabase.from(docTable)
            .select('id, paid_amount, due_amount, deleted_at').eq('id', a.doc_id).maybeSingle();
          if (!doc) continue;
          const paid = toMoney((doc as any).paid_amount); const due = toMoney((doc as any).due_amount);
          let { data: rows, error } = await supabase.from(docTable)
            .update({ paid_amount: paid - alloc, due_amount: due + alloc })
            .eq('id', a.doc_id).eq('paid_amount', (doc as any).paid_amount).select('id');
          if (!error && (!rows || rows.length === 0)) {
            // এর মধ্যে জমা বদলেছে — তাজা মানে আবার উল্টানো হয়।
            const { data: freshDoc } = await supabase.from(docTable)
              .select('paid_amount, due_amount').eq('id', a.doc_id).maybeSingle();
            if (freshDoc) {
              const fp = toMoney((freshDoc as any).paid_amount); const fd = toMoney((freshDoc as any).due_amount);
              ({ data: rows, error } = await supabase.from(docTable)
                .update({ paid_amount: fp - alloc, due_amount: fd + alloc })
                .eq('id', a.doc_id).select('id'));
              if (!error && rows?.length) { applied.push({ id: a.doc_id, paid: fp, due: fd }); continue; }
            }
          }
          if (!error && rows?.length) applied.push({ id: a.doc_id, paid, due });
        }
        if (pay.party_id) {
          const { data: party } = await supabase.from(partyTable)
            .select('due_balance').eq('id', pay.party_id).maybeSingle();
          if (party) {
            const fresh = toSignedMoney((party as any).due_balance);
            let { data: rows, error } = await supabase.from(partyTable)
              .update({ due_balance: fresh + amount }).eq('id', pay.party_id).eq('due_balance', (party as any).due_balance).select('id');
            if (!error && (!rows || rows.length === 0)) {
              const { data: freshParty } = await supabase.from(partyTable)
                .select('due_balance').eq('id', pay.party_id).maybeSingle();
              if (freshParty) {
                const fb = toSignedMoney((freshParty as any).due_balance);
                ({ data: rows, error } = await supabase.from(partyTable)
                  .update({ due_balance: fb + amount }).eq('id', pay.party_id).select('id'));
                if (!error && rows?.length) partyPrev = fb;
              }
            } else if (!error && rows?.length) partyPrev = fresh;
          }
        }
        const { error: delErr } = await supabase.from('due_payments')
          .update({ deleted_at: new Date().toISOString() }).eq('id', pay.id).is('deleted_at', null);
        if (delErr) throw delErr;
      } catch (stepErr) {
        // মূল এন্ট্রি বিনে না গেলে উল্টানো অংশ ফেরত — নইলে আবার
        // চেষ্টায় হিসাব দুইবার উল্টাত।
        for (const a of applied) await supabase.from(docTable).update({ paid_amount: a.paid, due_amount: a.due }).eq('id', a.id);
        if (partyPrev !== null && pay.party_id) {
          await supabase.from(partyTable).update({ due_balance: partyPrev }).eq('id', pay.party_id);
        }
        throw stepErr;
      }
      showAppToast('আদায়/পরিশোধ রিসাইকেল বিনে সরানো হয়েছে', 'success');
      setSelectedPayment(null);
      await fetchDues();
    } catch (e: any) { showAppToast(friendlyErrorMessage(e, 'ডিলিট হয়নি — আবার চেষ্টা করুন।'), 'error'); }
  };

  const applyCustomDate = () => {
    if (!startDate || !endDate) return showAppToast('শুরু এবং শেষ তারিখ নির্বাচন করুন', 'error');
    setActiveFilter('custom');
    setIsCustomDateOpen(false);
  };

  return (
    <div className="h-[100dvh] bg-da-depotBg text-da-textDark font-serif flex flex-col overflow-hidden w-full">
      <PageHeader title="বাকির খাতা" onBack={onBack} onHelp={() => onNavigate('help')} right={<button onClick={() => window.print()} className="p-1.5 bg-white/10 rounded-lg hover:bg-white/20 transition"><FileText size={18} /></button>} />

      <main className="flex-1 overflow-y-auto p-2.5 flex flex-col gap-2.5 pb-24">
        {loadWarnings.length > 0 && !isLoading && (
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-2.5 shrink-0">
            {loadWarnings.map((w, i) => <p key={i} className="text-[11px] font-bold text-amber-800">{w}</p>)}
          </div>
        )}

        {/* Summary Card */}
        <div className="bg-white border border-gray-200 rounded-xl p-3 shadow-sm flex flex-col gap-2">
          {isLoading ? (
            <div className="flex justify-center items-center py-4"><Loader2 className="animate-spin text-da-depotBlue" size={24}/></div>
          ) : (
            <>
              <div className="flex gap-2">
                <div className="flex-1 bg-white border border-da-cardBorder rounded-lg p-2 flex flex-col items-center justify-center">
                  <span className="text-[11px] font-bold text-red-600 text-center leading-tight">পাবো ({isDepotBiz ? 'ডিলার' : 'কাস্টমার'})</span>
                  <span className="font-black text-red-600 mt-1">{formatMoney(totalReceivable)} ৳</span>
                </div>
                <div className="flex-1 bg-white border border-da-cardBorder rounded-lg p-2 flex flex-col items-center justify-center">
                  <span className="text-[11px] font-bold text-green-600 text-center leading-tight">দিবো ({isDepotBiz ? 'কোম্পানি/সাপ্লায়ার' : 'সাপ্লায়ার'})</span>
                  <span className="font-black text-green-600 mt-1">{formatMoney(totalPayable)} ৳</span>
                </div>
              </div>
              {(totalReceivableAdvance > 0 || totalPayableAdvance > 0) && (
                <p className="text-[11px] font-bold text-gray-500 text-center">অগ্রিম (নিট হিসাবে ধরা হয়েছে): পাওয়ার দিকে {formatMoney(totalReceivableAdvance)} ৳ • দেওয়ার দিকে {formatMoney(totalPayableAdvance)} ৳</p>
              )}
              <div className="text-center text-sm font-bold text-gray-700 mt-2 border-t pt-2 border-gray-100">
                {netBalance > 0 ? (
                  <>সর্বমোট জমা হবে: <span className="text-red-500">{formatMoney(netBalance)} ৳</span></>
                ) : netBalance < 0 ? (
                  <>ক্যাশ থেকে দিতে হবে: <span className="text-green-600">{formatMoney(Math.abs(netBalance))} ৳</span></>
                ) : (
                  <>হিসাব সমান আছে: <span className="text-gray-600">০ ৳</span></>
                )}
              </div>
            </>
          )}
        </div>

        {/* Date Filters */}
        <div className="flex gap-2 overflow-x-auto scrollbar-hide py-1 flex-nowrap shrink-0">
          <FilterButton title="দিন" isActive={activeFilter === 'day'} onClick={() => setActiveFilter('day')} />
          <FilterButton title="মাস" isActive={activeFilter === 'month'} onClick={() => setActiveFilter('month')} />
          <FilterButton title="বছর" isActive={activeFilter === 'year'} onClick={() => setActiveFilter('year')} />
          <FilterButton title="সব সময়" isActive={activeFilter === 'all'} onClick={() => setActiveFilter('all')} />
          <button onClick={() => setIsCustomDateOpen(true)} className={`flex items-center gap-1 px-3 py-1.5 rounded-lg border text-xs font-bold whitespace-nowrap transition ${activeFilter === 'custom' ? 'bg-da-depotBlue text-white border-da-depotBlue' : 'bg-white text-gray-600 border-gray-300'}`}>
            <CalendarDays size={14} /> কাস্টম
          </button>
        </div>

        {/* Search */}
        <div className="flex gap-2 items-center">
          <div className="flex-1 bg-white border border-gray-300 rounded-lg px-2.5 py-2 flex items-center gap-2 shadow-sm focus-within:border-da-depotBlue">
            <Search size={18} className="text-gray-400" />
            <input type="text" placeholder="খুঁজুন (নাম, মোবাইল)" value={searchQuery} onChange={e => setSearchQuery(e.target.value)} className="w-full outline-none text-sm bg-transparent" />
          </div>
        </div>

        <div className="flex justify-between text-xs font-bold text-gray-600 px-1">
          <span>মোট লেনদেন: {toBangla(filteredList.length)} টি</span>
          <span className="text-red-500">পাবো / দিবো</span>
        </div>

        {/* List */}
        {isLoading ? (
          <div className="flex flex-col gap-2" aria-label="লোড হচ্ছে">
            {[0, 1, 2, 3].map(i => <div key={i} className="bg-white rounded-xl p-3 border border-gray-200 animate-pulse"><div className="h-3.5 w-1/3 bg-gray-200 rounded" /><div className="h-3 w-1/2 bg-gray-100 rounded mt-2" /></div>)}
          </div>
        ) : filteredList.length > 0 ? (
          <div className="flex flex-col gap-2 lg:grid lg:grid-cols-2 xl:grid-cols-3 lg:items-start">
            {filteredList.map((item) => (
              <div key={item.id} onClick={() => { setPayItem(item); setPayAmount(''); setPayMethod('cash'); setPayBank(''); }} className="bg-white rounded-xl p-3 border border-gray-200 shadow-sm flex justify-between items-center cursor-pointer active:scale-[0.98] transition-transform">
                <div>
                  <h3 className="font-bold text-sm text-gray-800">{item.name}</h3>
                  <p className="text-[11px] text-gray-500 mt-0.5">{item.phone || 'মোবাইল নেই'} | {item.date}</p>
                </div>
                <div className="text-right">
                  <p className={`font-black ${item.type === 'receivable' ? 'text-red-500' : 'text-green-600'}`}>
                    {formatMoney(item.amount)} ৳
                  </p>
                  <span className={`text-[11px] font-bold px-2 py-0.5 rounded mt-1 inline-block ${item.type === 'receivable' ? 'bg-red-50 text-red-600' : 'bg-green-50 text-green-600'}`}>
                    {item.isAdvance ? (item.type === 'receivable' ? 'অগ্রিম — ফেরত দিবো' : 'অগ্রিম — ফেরত পাবো') : item.type === 'receivable' ? 'পাবো' : 'দিবো'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-gray-400 mt-10">
            <Clock size={48} className="mb-2 opacity-50" />
            <p className="text-sm font-bold">কোনো বাকি লেনদেন পাওয়া যায়নি</p>
          </div>
        )}
        {!isDemoMode && recentPayments.length > 0 && (
          <div className="flex flex-col gap-2 mt-2">
            <h2 className="font-bold text-sm text-gray-700 px-1">সাম্প্রতিক আদায়/পরিশোধ</h2>
            {recentPayments.map((pay) => (
              <div key={pay.id} onClick={() => setSelectedPayment(pay)} className="bg-white rounded-xl p-3 border border-gray-200 shadow-sm flex justify-between items-center gap-2 cursor-pointer active:scale-[0.98] transition">
                <div className="min-w-0">
                  <h3 className="font-bold text-sm text-gray-800 truncate">{pay.party_name || 'অজানা'}</h3>
                  <p className="text-[11px] text-gray-500 mt-0.5">{pay.direction === 'in' ? 'আদায়' : 'পরিশোধ'} | {formatDate(pay.payment_date)}</p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <p className={`font-black ${pay.direction === 'in' ? 'text-green-600' : 'text-red-500'}`}>{formatMoney(pay.amount)} ৳</p>
                  <ChevronRight size={16} className="text-gray-400" />
                </div>
              </div>
            ))}
          </div>
        )}
      </main>

      <div className="fixed bottom-0 left-0 w-full bg-white border-t border-gray-200 p-2.5 z-50">
        <button onClick={() => setIsAddModalOpen(true)} className="w-full bg-da-depotBlue text-white py-3 rounded-xl font-bold shadow-md flex justify-center items-center gap-2 active:scale-95 transition">
          <Plus size={18}/> নতুন বাকি যোগ করুন
        </button>
      </div>

      {/* Custom Date Modal */}
      {isCustomDateOpen && (
        <div className="fixed inset-0 bg-black/50 z-[100] flex items-center justify-center p-4 backdrop-blur-sm">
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

      {/* Add Due Modal */}
      {isAddModalOpen && (
        <div className="fixed inset-0 bg-black/60 z-[100] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-2xl w-full max-w-sm overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="bg-da-depotBlue p-3 flex justify-between items-center text-white">
              <h2 className="font-bold text-sm flex items-center gap-2"><Plus size={16}/> নতুন বাকি যোগ করুন</h2>
              <button onClick={() => setIsAddModalOpen(false)} className="p-1 bg-white/20 rounded-full"><X size={16}/></button>
            </div>
            <div className="p-4 flex flex-col gap-3">
              <div className="flex gap-2">
                <button onClick={() => setNewDueForm({...newDueForm, type: 'receivable'})} className={`flex-1 py-2 rounded-lg border text-sm font-bold ${newDueForm.type === 'receivable' ? 'bg-red-50 border-red-500 text-red-600' : 'border-gray-300 text-gray-600'}`}>আমি পাবো</button>
                <button onClick={() => setNewDueForm({...newDueForm, type: 'payable'})} className={`flex-1 py-2 rounded-lg border text-sm font-bold ${newDueForm.type === 'payable' ? 'bg-green-50 border-green-500 text-green-600' : 'border-gray-300 text-gray-600'}`}>আমি দিবো</button>
              </div>
              <div>
                <label className="text-xs font-bold text-gray-600 mb-1 block">নাম <span className="text-red-500">*</span></label>
                <input type="text" value={newDueForm.name} onChange={e => setNewDueForm({...newDueForm, name: e.target.value})} className="w-full border border-gray-300 rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" />
              </div>
              <div>
                <label className="text-xs font-bold text-gray-600 mb-1 block">মোবাইল</label>
                <input type="text" value={newDueForm.phone} onChange={e => setNewDueForm({...newDueForm, phone: e.target.value})} className="w-full border border-gray-300 rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" />
              </div>
              <div>
                <label className="text-xs font-bold text-gray-600 mb-1 block">টাকার পরিমাণ <span className="text-red-500">*</span></label>
                <input type="number" value={newDueForm.amount} onChange={e => setNewDueForm({...newDueForm, amount: e.target.value})} className="w-full border border-gray-300 rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" />
              </div>
            </div>
            <div className="p-3 border-t bg-gray-50 flex gap-2">
              <button onClick={() => setIsAddModalOpen(false)} className="flex-1 bg-white border border-gray-300 text-gray-700 py-2 rounded-xl font-bold">বাতিল</button>
              <button onClick={handleAddDue} disabled={isSaving} className="flex-1 bg-da-depotBlue text-white py-2 rounded-xl font-bold shadow-md flex justify-center items-center">{isSaving ? <Loader2 size={16} className="animate-spin"/> : 'সেভ করুন'}</button>
            </div>
          </div>
        </div>
      )}
      {/* আদায়/পরিশোধের বিস্তারিত — ডিলিট এই মোডালের ভিতরে
          (দলিলের বাকি ও পার্টির ব্যালান্স উল্টে আগের অবস্থায় ফেরে) */}
      {selectedPayment && (
        <div className="fixed inset-0 bg-black/50 z-[100] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-2xl w-full max-w-sm overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="bg-da-depotBlue p-3 flex justify-between items-center text-white">
              <h2 className="font-bold text-sm">{selectedPayment.direction === 'in' ? 'আদায়ের বিস্তারিত' : 'পরিশোধের বিস্তারিত'}</h2>
              <button onClick={() => setSelectedPayment(null)} className="p-1 bg-white/20 rounded-full"><X size={16} /></button>
            </div>
            <div className="p-4 flex flex-col gap-3">
              <div className="text-center p-3 rounded-2xl bg-gray-50 border border-gray-100">
                <p className="font-bold text-sm text-gray-800">{selectedPayment.party_name || 'অজানা'}</p>
                <p className={`text-2xl font-black mt-1 ${selectedPayment.direction === 'in' ? 'text-green-600' : 'text-red-500'}`}>{formatMoney(selectedPayment.amount)} ৳</p>
              </div>
              <div className="bg-white rounded-xl border border-gray-200 p-3 space-y-2 text-xs">
                <div className="flex justify-between gap-2 border-b pb-1.5">
                  <span className="text-gray-500 font-bold shrink-0">ধরন:</span>
                  <span className="font-bold text-gray-800 text-right">{selectedPayment.direction === 'in' ? 'আদায়' : 'পরিশোধ'}</span>
                </div>
                <div className="flex justify-between gap-2 border-b pb-1.5">
                  <span className="text-gray-500 font-bold shrink-0">তারিখ:</span>
                  <span className="font-bold text-gray-800 text-right">{formatDate(selectedPayment.payment_date)}</span>
                </div>
                {selectedPayment.payment_method && (
                  <div className="flex justify-between gap-2 border-b pb-1.5">
                    <span className="text-gray-500 font-bold shrink-0">মাধ্যম:</span>
                    <span className="font-bold text-gray-800 text-right">{paymentMethodLabel(selectedPayment.payment_method, selectedPayment.bank_name)}</span>
                  </div>
                )}
                <div className="flex justify-between gap-2">
                  <span className="text-gray-500 font-bold shrink-0">নোট:</span>
                  <span className="font-bold text-gray-800 text-right">{selectedPayment.note || 'কোনো নোট নেই'}</span>
                </div>
              </div>
              <p className="text-[11px] text-gray-500 leading-relaxed">ডিলিট করলে এই আদায়/পরিশোধ রিসাইকেল বিনে যাবে — দলিলের বাকি ও পার্টির ব্যালান্স আগের অবস্থায় ফিরবে, ক্যাশ থেকে বাদ যাবে।</p>
            </div>
            <div className="p-3 border-t bg-gray-50 flex gap-2">
              <button onClick={() => handleDeletePayment(selectedPayment)} className="bg-red-50 text-red-600 border border-red-200 px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1 active:scale-95 transition">
                <Trash2 size={14} /> ডিলিট
              </button>
              <button onClick={() => setSelectedPayment(null)} className="flex-1 bg-gray-800 text-white py-2 rounded-xl text-xs font-bold active:scale-95 transition">বন্ধ করুন</button>
            </div>
          </div>
        </div>
      )}

      {/* Pay / Collect Modal */}
      {payItem && (
        <div className="fixed inset-0 bg-black/60 z-[100] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-2xl w-full max-w-sm overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="bg-da-depotBlue p-3 flex justify-between items-center text-white">
              <h2 className="font-bold text-sm">{payItem.isAdvance ? (payItem.type === 'receivable' ? 'অগ্রিম ফেরত দিন' : 'অগ্রিম ফেরত নিন') : payItem.type === 'receivable' ? 'টাকা আদায় করুন' : 'টাকা পরিশোধ করুন'}</h2>
              <button onClick={() => setPayItem(null)} className="p-1 bg-white/20 rounded-full"><X size={16}/></button>
            </div>
            <div className="p-4 flex flex-col gap-3">
              <div className="text-center">
                <p className="font-bold text-sm text-gray-800">{payItem.name}</p>
                <p className="text-xs text-gray-500 mt-0.5">{payItem.phone || 'মোবাইল নেই'}</p>
                <p className="text-sm font-bold mt-2">{payItem.isAdvance ? 'অগ্রিম' : 'বাকি'}: <span className={payItem.type === 'receivable' ? 'text-red-500' : 'text-green-600'}>{formatMoney(payItem.amount)} ৳</span></p>
                {payItem.source === 'party' && (payItem.isAdvance
                  ? <InfoTip text="ফেরত দিলে/নিলে অগ্রিম কমে ব্যালেন্স শূন্যের দিকে যাবে; অগ্রিমের বেশি হলে বাড়তি অংশ বাকি হিসাবে থাকবে।" />
                  : <InfoTip text="বাকির বেশি দিলে বাড়তি টাকা অগ্রিম হিসাবে জমা হবে।" />)}
              </div>
              <div>
                <label className="text-xs font-bold text-gray-600 mb-1 block">পরিমাণ (টাকা) <span className="text-red-500">*</span></label>
                <input type="number" value={payAmount} onChange={e => setPayAmount(e.target.value)} placeholder="0" className="w-full border border-gray-300 rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" />
              </div>
              <div>
                <label className="text-xs font-bold text-gray-600 mb-1 block">মাধ্যম</label>
                <select value={payMethod} onChange={e => setPayMethod(e.target.value)} className="w-full border border-gray-300 rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue bg-white">
                  {PAYMENT_METHODS.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
                </select>
              </div>
              {payMethod === 'bank' && (
                <BankSelect value={payBank} onChange={setPayBank}
                  businessId={activeBusiness?.id} isDemoMode={isDemoMode} />
              )}
              {payItem.partyKind === 'dealer' && !payItem.isAdvance && officers.length > 0 && (
                <div>
                  <label className="text-xs font-bold text-gray-600 mb-1 block">কোন অফিসার আদায় করলেন (ঐচ্ছিক)</label>
                  <select value={payOfficerId} onChange={e => setPayOfficerId(e.target.value)}
                    className="w-full border border-gray-300 rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue bg-white">
                    <option value="">অফিসার নয় / জানা নেই</option>
                    {officers.map((o: any) => <option key={o.id} value={o.id}>{o.name}</option>)}
                  </select>
                </div>
              )}
            </div>
            <div className="p-3 border-t bg-gray-50 flex gap-2">
              <button onClick={() => setPayItem(null)} className="flex-1 bg-white border border-gray-300 text-gray-700 py-2 rounded-xl font-bold">বাতিল</button>
              <button onClick={handlePayDue} disabled={isPaying} className="flex-1 bg-da-depotBlue text-white py-2 rounded-xl font-bold shadow-md flex justify-center items-center">{isPaying ? <Loader2 size={16} className="animate-spin"/> : (payItem.isAdvance ? (payItem.type === 'receivable' ? 'ফেরত দিন' : 'ফেরত নিন') : payItem.type === 'receivable' ? 'আদায় করুন' : 'পরিশোধ করুন')}</button>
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