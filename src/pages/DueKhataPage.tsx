import { useState, useEffect, useMemo } from 'react';
import { FileText, Search, Clock, Plus, Loader2, X, Check, CalendarDays } from 'lucide-react';
import { toBangla, toMoney, toSignedMoney, moneyInputError, inPeriod, formatMoney, formatDate } from '../lib/utils';
import { useAppContext } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { showAppToast } from '../components/PremiumToast';
import { demoDepotDealers, demoCustomers, demoSuppliers, demoCompaniesList, demoCollectOrPayDue, demoAddManualDue } from '../lib/demoData';
import { fetchCompaniesWithDue, isMissingColumnError } from '../lib/db';
import { PageHeader } from '../components/ui';

interface Props {
  onBack: () => void;
  onNavigate: (screen: string, id?: string) => void;
}

export default function DueKhataPage({ onBack, onNavigate }: Props) {
  const { isDemoMode, demoVersion } = useAppContext();
  const { activeBusiness, businesses } = useAuth();
  // ধাপ ২: প্রোডাক্ট/ক্যাটাগরি/কোম্পানি কমন — মালিকের সব ব্যবসা।
  const allBizIds = businesses.length > 0 ? businesses.map(b => b.id) : (activeBusiness?.id ? [activeBusiness.id] : []);
  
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
  const [payAmount, setPayAmount] = useState('');
  const [isPaying, setIsPaying] = useState(false);

  // ডিপো মোডে ডিলার/কোম্পানির বাকিও এখানে দেখা যায়
  // (dealers/companies.due_balance) — ডিপো বিক্রির বাকি ডিলারের
  // হিসাবেই জমা হয় (SalePage, Wave 3)।
  const isDepotBiz = activeBusiness?.type === 'depot';

  const fetchDues = async () => {
    setIsLoading(true);
    setLoadWarnings([]);
    try {
      if (isDemoMode) {
        // ডেমো store-এর পার্টি ব্যালেন্স থেকে — আসল মোডের একই নিয়ম:
        // প্রতিটি পার্টি একবারই, due_balance থেকে (বাকি/অগ্রিম আলাদা)।
        // তাই আদায়/পরিশোধ/ম্যানুয়াল বাকি store-এ লিখলেই তালিকা,
        // ক্যাশবক্স ও ড্যাশবোর্ড একসাথে মেলে।
        const todayStr = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
        const partyRow = (kind: string, p: any, type: string, nameSuffix = '') => ({
          id: `${kind}-${p.id}`, recordId: String(p.id), source: 'party', partyKind: kind,
          name: `${p.name || 'অজানা'}${nameSuffix}`, phone: p.phone || '',
          amount: Math.abs(toSignedMoney(p.due_balance)),
          isAdvance: toSignedMoney(p.due_balance) < 0,
          type, date: todayStr, rawDate: Date.now(),
        });
        setDueList([
          ...demoCustomers.filter((c: any) => toSignedMoney(c.due_balance) !== 0)
            .map((c: any) => partyRow('customer', c, 'receivable')),
          ...demoSuppliers.filter((s: any) => toSignedMoney(s.due_balance) !== 0)
            .map((s: any) => partyRow('supplier', s, 'payable')),
          ...(isDepotBiz ? demoDepotDealers.filter((d: any) => toSignedMoney(d.due_balance) !== 0)
            .map((d: any) => partyRow('dealer', d, 'receivable')) : []),
          ...(isDepotBiz ? demoCompaniesList.filter((c: any) => toSignedMoney(c.due_balance) !== 0)
            .map((c: any) => partyRow('company', c, 'payable', ' (কোম্পানি)')) : []),
        ]);
      } else {
        if (!activeBusiness?.id) throw new Error('ব্যবসা লোড হয়নি।');
        const [salesRes, purchasesRes, customersRes, suppliersRes, dealersRes, companiesRes] = await Promise.all([
          supabase.from('sales').select('id, customer_id, due_amount, paid_amount, sale_date, is_depot').eq('business_id', activeBusiness.id).is('deleted_at', null).gt('due_amount', 0),
          supabase.from('purchases').select('id, supplier_id, due_amount, paid_amount, purchase_date, note').eq('business_id', activeBusiness.id).is('deleted_at', null).gt('due_amount', 0),
          supabase.from('customers').select('id, name, phone, due_balance, created_at, deleted_at').eq('business_id', activeBusiness.id).neq('due_balance', 0),
          supabase.from('suppliers').select('id, name, phone, due_balance, created_at, deleted_at').eq('business_id', activeBusiness.id).neq('due_balance', 0),
          isDepotBiz
            ? supabase.from('dealers').select('id, name, phone, due_balance, created_at, deleted_at').eq('business_id', activeBusiness.id).neq('due_balance', 0)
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
          .map(([label, r]) => `${label} লোড হয়নি: ${(r as any).error.message || (r as any).error}`);
        if ((companiesRes as any)?.warning) warnings.push((companiesRes as any).warning);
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
            // এখানে আলাদা "সাধারণ কাস্টমার" হিসাবে দেখালে দুইবার গোনা হতো।
            .filter((s: any) => !(isDepotBiz && s.is_depot))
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
                date: d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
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
                date: d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
                rawDate: d.getTime()
              };
            }));
        }

        setDueList(combined.sort((a, b) => b.rawDate - a.rawDate));
      }
    } catch (error: any) {
      console.error("Due fetch error:", error);
      showAppToast('বাকির খাতা লোড করতে সমস্যা: ' + error.message, 'error');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchDues();
  }, [isDemoMode, demoVersion, activeBusiness?.id]);

  const filteredList = useMemo(() => {
    return dueList.filter(item => {
      const matchSearch = item.name.toLowerCase().includes(searchQuery.toLowerCase()) || (item.phone && item.phone.includes(searchQuery));
      
      const matchDate = inPeriod(item.rawDate, activeFilter, startDate, endDate);
      
      return matchSearch && matchDate;
    });
  }, [dueList, searchQuery, activeFilter, startDate, endDate]);

  const totalReceivable = filteredList.filter(item => item.type === 'receivable' && !item.isAdvance).reduce((acc, curr) => acc + curr.amount, 0);
  const totalPayable = filteredList.filter(item => item.type === 'payable' && !item.isAdvance).reduce((acc, curr) => acc + curr.amount, 0);
  const netBalance = totalReceivable - totalPayable;
  const totalReceivableAdvance = filteredList.filter(item => item.type === 'receivable' && item.isAdvance).reduce((acc, curr) => acc + curr.amount, 0);
  const totalPayableAdvance = filteredList.filter(item => item.type === 'payable' && item.isAdvance).reduce((acc, curr) => acc + curr.amount, 0);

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
          kind: newDueForm.type === 'receivable' ? 'customer' : 'supplier',
          name: newDueForm.name, phone: newDueForm.phone, amount: amountNum,
        });
        await fetchDues();
      } else {
        if (!activeBusiness?.id) throw new Error('ব্যবসা লোড হয়নি — বাকি যোগ করা যাবে না।');
        // Minor 8: একই পার্টি বারবার নতুন row হলে বাকি ছড়িয়ে যায় —
        // ফোন (অঙ্ক মিলিয়ে) বা নাম মিললে বিদ্যমান পার্টির ব্যালেন্সেই যোগ।
        const table = newDueForm.type === 'receivable' ? 'customers' : 'suppliers';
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
      showAppToast("সমস্যা: " + error.message, 'error');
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
    if (payErr) return showAppToast(payErr, 'error');
    // M-19: পার্টি/কোম্পানি/ডিলারে বাকির বেশি দিলে বাড়তি অগ্রিম হয়।
    // শুধু মালিকহীন দলিলে (sale/purchase row) বেশি দেওয়া যাবে না।
    if (payItem.source !== 'party' && payNum > toMoney(payItem.amount)) {
      return showAppToast('পরিমাণ বাকির চেয়ে বেশি হতে পারবে না', 'error');
    }

    setIsPaying(true);
    try {
      if (isDemoMode) {
        // store-এ আদায়/পরিশোধ — পার্টির বাকি কমে (বেশি দিলে অগ্রিম),
        // ক্যাশবক্সে ওঠে; কোম্পানি পেমেন্ট ক্যাশবক্সে যায় না (নিয়ম)।
        demoCollectOrPayDue({
          kind: payItem.partyKind, partyId: String(payItem.recordId),
          amount: payNum, isDepot: isDepotBiz,
        });
        await fetchDues();
      } else {
        if (!activeBusiness?.id) throw new Error('ব্যবসা লোড হয়নি — পরিশোধ করা যাবে না।');
        if (payItem.source === 'party' && payItem.partyKind === 'company') {
          // C-5: বাকির খাতা থেকে কোম্পানিকে পরিশোধে কোম্পানির বাকি কমে
          // (বেশি দিলে অগ্রিম); ক্যাশবক্সে লেখা হয় না।
          let ledgerId: string | null = null;
          let dueColumnMissing = false;
          try {
            const { data: coRow, error: coErr } = await supabase.from('companies')
              .select('due_balance').eq('id', payItem.recordId).single();
            // কলাম না থাকলে (SQL 06-এর আগে) পেমেন্ট ledger-এই লেখা হয় —
            // আনুমানিক হিসাব ledger থেকেই কমবে; ব্যালেন্স কলাম আপডেট বাদ।
            if (coErr && isMissingColumnError(coErr, 'due_balance')) dueColumnMissing = true;
            else if (coErr) throw coErr;
            const freshDue = toSignedMoney((coRow as any)?.due_balance);
            const { data: ledData, error: ledErr } = await supabase.from('depot_company_ledger').insert([{
              business_id: activeBusiness.id, company_id: payItem.recordId,
              dealer_id: null, product_id: null,
              entry_type: 'payment', category: 'payment', payment_method: 'cash',
              quantity: 0, amount: payNum,
              notes: `বাকির খাতা থেকে পরিশোধ: ৳${payNum}`,
              entry_date: new Date().toISOString().split('T')[0],
            }]).select('id').single();
            if (ledErr) throw ledErr;
            ledgerId = (ledData as any)?.id ?? null;
            if (!dueColumnMissing) {
              const { error: updErr } = await supabase.from('companies')
                .update({ due_balance: freshDue - payNum }).eq('id', payItem.recordId);
              if (updErr && isMissingColumnError(updErr, 'due_balance')) dueColumnMissing = true;
              else if (updErr) throw updErr;
            }
            if (dueColumnMissing) {
              showAppToast('পেমেন্ট লেজারে লেখা হয়েছে। companies.due_balance কলাম নেই — SQL 06 চালান।', 'error');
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
          // (DepotDealerPage-র পেমেন্ট-ফ্লোর মতো)। বাকি আপডেট ফেল
          // করলে লেজার এন্ট্রিটা মুছে ফেলা হয়।
          let ledgerId: string | null = null;
          try {
            const { data: ledData, error: ledErr } = await supabase.from('depot_dealer_ledger').insert([{
              business_id: activeBusiness.id,
              dealer_id: payItem.recordId,
              entry_type: 'payment',
              total_amount: payNum,
              notes: `বাকি আদায় (বাকির খাতা): ৳${payNum}`,
              entry_date: new Date().toISOString().split('T')[0]
            }]).select('id').single();
            if (ledErr) throw ledErr;
            ledgerId = (ledData as any)?.id ?? null;
            const { data: dlrRow, error: dlrErr } = await supabase.from('dealers')
              .select('due_balance').eq('id', payItem.recordId).single();
            if (dlrErr) throw dlrErr;
            const newDue = toSignedMoney((dlrRow as any)?.due_balance) - payNum;
            const { error: partyErr } = await supabase.from('dealers').update({ due_balance: newDue }).eq('id', payItem.recordId);
            if (partyErr) throw partyErr;
          } catch (stepErr: any) {
            if (ledgerId) await supabase.from('depot_dealer_ledger').delete().eq('id', ledgerId);
            throw stepErr;
          }
        } else if (payItem.source === 'party') {
          // Oldest-first apply to the party's unpaid sales/purchases,
          // then reduce the party's due_balance (the single source of
          // truth). Same compensating-rollback pattern as
          // DepotCompanyPage.handleSaveSupplierPayment: if the balance
          // update fails, already-applied docs are restored.
          const table = payItem.partyKind === 'supplier' ? 'purchases' : 'sales';
          const docs = await fetchPartyDocs(payItem.partyKind, payItem.recordId);
          const applied: { id: string; paid: number; due: number }[] = [];
          try {
            let remaining = payNum;
            for (const doc of docs) {
              if (remaining <= 0) break;
              const due = toMoney(doc.due_amount);
              if (due <= 0) continue;
              const pay = Math.min(remaining, due);
              const prevPaid = toMoney(doc.paid_amount);
              const { error: docErr } = await supabase.from(table).update({
                paid_amount: prevPaid + pay,
                due_amount: due - pay,
              }).eq('id', doc.id);
              if (docErr) throw docErr;
              applied.push({ id: doc.id, paid: prevPaid, due });
              remaining -= pay;
            }
            const partyTable = payItem.partyKind === 'supplier' ? 'suppliers' : 'customers';
            const { data: partyRow, error: partyRowErr } = await supabase.from(partyTable)
              .select('due_balance').eq('id', payItem.recordId).single();
            if (partyRowErr) throw partyRowErr;
            const newDue = toSignedMoney((partyRow as any)?.due_balance) - payNum;
            const { error: partyErr } = await supabase.from(partyTable).update({ due_balance: newDue }).eq('id', payItem.recordId);
            if (partyErr) throw partyErr;
          } catch (stepErr: any) {
            for (const a of applied) {
              await supabase.from(table).update({ paid_amount: a.paid, due_amount: a.due }).eq('id', a.id);
            }
            throw stepErr;
          }
        } else if (payItem.source === 'sale') {
          // Unlinked (walk-in) sale due — no party balance covers it.
          const newDue = Math.max(0, toMoney(payItem.amount) - payNum);
          const { error } = await supabase.from('sales').update({
            due_amount: newDue,
            paid_amount: Number(payItem.paidAmount || 0) + payNum
          }).eq('id', payItem.recordId);
          if (error) throw error;
        } else if (payItem.source === 'purchase') {
          // Unlinked purchase due — no party balance covers it.
          const newDue = Math.max(0, toMoney(payItem.amount) - payNum);
          const { error } = await supabase.from('purchases').update({
            due_amount: newDue,
            paid_amount: Number(payItem.paidAmount || 0) + payNum
          }).eq('id', payItem.recordId);
          if (error) throw error;
        }
        await fetchDues();
      }
      showAppToast(payItem.type === 'receivable' ? 'টাকা আদায় হয়েছে!' : 'টাকা পরিশোধ হয়েছে!', 'success');
      setPayItem(null);
      setPayAmount('');
    } catch (error: any) {
      showAppToast('সমস্যা: ' + error.message, 'error');
    } finally {
      setIsPaying(false);
    }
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
                  <span className="text-[11px] font-bold text-red-600 text-center leading-tight">পাবো (কাস্টমার/ডিলার)</span>
                  <span className="font-black text-red-600 mt-1">{formatMoney(totalReceivable)} ৳</span>
                </div>
                <div className="flex-1 bg-white border border-da-cardBorder rounded-lg p-2 flex flex-col items-center justify-center">
                  <span className="text-[11px] font-bold text-green-600 text-center leading-tight">দিবো (সাপ্লায়ার/কোম্পানি)</span>
                  <span className="font-black text-green-600 mt-1">{formatMoney(totalPayable)} ৳</span>
                </div>
              </div>
              {(totalReceivableAdvance > 0 || totalPayableAdvance > 0) && (
                <p className="text-[11px] font-bold text-gray-500 text-center">অগ্রিম (বাকির মোটে মেশানো নয়): পাওয়ার দিকে {formatMoney(totalReceivableAdvance)} ৳ • দেওয়ার দিকে {formatMoney(totalPayableAdvance)} ৳</p>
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
              <div key={item.id} onClick={() => { setPayItem(item); setPayAmount(''); }} className="bg-white rounded-xl p-3 border border-gray-200 shadow-sm flex justify-between items-center cursor-pointer active:scale-[0.98] transition-transform">
                <div>
                  <h3 className="font-bold text-sm text-gray-800">{item.name}</h3>
                  <p className="text-[11px] text-gray-500 mt-0.5">{item.phone || 'মোবাইল নেই'} | {item.date}</p>
                </div>
                <div className="text-right">
                  <p className={`font-black ${item.type === 'receivable' ? 'text-red-500' : 'text-green-600'}`}>
                    {formatMoney(item.amount)} ৳
                  </p>
                  <span className={`text-[11px] font-bold px-2 py-0.5 rounded mt-1 inline-block ${item.type === 'receivable' ? 'bg-red-50 text-red-600' : 'bg-green-50 text-green-600'}`}>
                    {item.isAdvance ? 'অগ্রিম' : item.type === 'receivable' ? 'পাবো' : 'দিবো'}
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
                <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} className="w-full border border-gray-300 rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" />
              </div>
              <div>
                <label className="text-xs font-bold text-gray-600 mb-1 block">শেষ তারিখ</label>
                <input type="date" value={endDate} onChange={e => setEndDate(e.target.value)} className="w-full border border-gray-300 rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" />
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
      {/* Pay / Collect Modal */}
      {payItem && (
        <div className="fixed inset-0 bg-black/60 z-[100] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-2xl w-full max-w-sm overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="bg-da-depotBlue p-3 flex justify-between items-center text-white">
              <h2 className="font-bold text-sm">{payItem.type === 'receivable' ? 'টাকা আদায় করুন' : 'টাকা পরিশোধ করুন'}</h2>
              <button onClick={() => setPayItem(null)} className="p-1 bg-white/20 rounded-full"><X size={16}/></button>
            </div>
            <div className="p-4 flex flex-col gap-3">
              <div className="text-center">
                <p className="font-bold text-sm text-gray-800">{payItem.name}</p>
                <p className="text-xs text-gray-500 mt-0.5">{payItem.phone || 'মোবাইল নেই'}</p>
                <p className="text-sm font-bold mt-2">{payItem.isAdvance ? 'অগ্রিম' : 'বাকি'}: <span className={payItem.type === 'receivable' ? 'text-red-500' : 'text-green-600'}>{formatMoney(payItem.amount)} ৳</span></p>
                {payItem.source === 'party' && <p className="text-[11px] text-gray-500 mt-1">বাকির বেশি দিলে বাড়তি টাকা অগ্রিম হিসাবে জমা হবে।</p>}
              </div>
              <div>
                <label className="text-xs font-bold text-gray-600 mb-1 block">পরিমাণ (টাকা) <span className="text-red-500">*</span></label>
                <input type="number" value={payAmount} onChange={e => setPayAmount(e.target.value)} placeholder="0" className="w-full border border-gray-300 rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" />
              </div>
            </div>
            <div className="p-3 border-t bg-gray-50 flex gap-2">
              <button onClick={() => setPayItem(null)} className="flex-1 bg-white border border-gray-300 text-gray-700 py-2 rounded-xl font-bold">বাতিল</button>
              <button onClick={handlePayDue} disabled={isPaying} className="flex-1 bg-da-depotBlue text-white py-2 rounded-xl font-bold shadow-md flex justify-center items-center">{isPaying ? <Loader2 size={16} className="animate-spin"/> : (payItem.type === 'receivable' ? 'আদায় করুন' : 'পরিশোধ করুন')}</button>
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