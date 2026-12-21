import { useState, useEffect } from 'react';
import { ArrowLeft, PlusCircle, Clock, Search, ShoppingBag } from 'lucide-react';
import DepotStockInPage from './DepotStockInPage';
import TransactionDetailsPage from '../TransactionDetailsPage';
import { useAppContext } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';
import { formatMoney, formatDate, inPeriod, periodRangeLabel, dueAdvanceTotals, friendlyErrorMessage } from '../../lib/utils';
import { Pagination, EmptyState, usePagination } from '../../components/ListHelpers';
import { ModeBadge } from '../../components/ui';
import { fetchPayableTotals, queryWithFallbacks, fetchPartyNameMaps, purchasePartyName as resolvePartyName, parseCompanyMarker, type PayableTotals, type PartyNameMaps } from '../../lib/db';
import { demoPurchases, demoSuppliers, demoCompaniesList, demoForMode } from '../../lib/demoData';

interface Props { onBack: () => void; }

// পার্টির নাম embed join দিয়ে নয় (supplier_id/company_id-তে FK নেই
// বলে join ফেল করে) — আইডি-ম্যাপ দিয়ে মেলানো হয় (db.purchasePartyName)।
let partyMaps: PartyNameMaps | null = null;
const purchasePartyName = (p: any): string => resolvePartyName(p, partyMaps);

export default function DepotPurchaseKhataPage({ onBack }: Props) {
  const { isDemoMode, demoVersion } = useAppContext();
  const { activeBusiness } = useAuth();
  const allBizIds = activeBusiness?.id ? [activeBusiness.id] : []; // fix16: শপ/ডিপো সম্পূর্ণ আলাদা — শুধু সক্রিয় ব্যবসা
  const [activeTab, setActiveTab] = useState<'new' | 'history'>('history');
  
  const [purchases, setPurchases] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadWarnings, setLoadWarnings] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPurchaseId, setSelectedPurchaseId] = useState<string | null>(null);
  const [activeFilter, setActiveFilter] = useState('month');
  const [partyTotals, setPartyTotals] = useState<PayableTotals>({ supplierDue: 0, companyDue: 0, goodsDue: 0, due: 0, advance: 0 });
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    if (activeTab !== 'history') return;

    const fetchPurchases = async () => {
      setIsLoading(true);
      if (isDemoMode) {
        // ডেমো store-এর ডিপো ক্রয়/মাল-গ্রহণ ledger — নতুন স্টক-ইন/
        // কোম্পানি পেমেন্ট সঙ্গে সঙ্গে খাতায় ওঠে (demoVersion dep)।
        // বাকির মোট আসল মোডের মতোই পার্টি ব্যালেন্স থেকে (M-17):
        // সাপ্লায়ার + কোম্পানি।
        setPurchases(demoPurchases
          .filter((p: any) => p.is_depot)
          .slice()
          .sort((a: any, b: any) => b.rawDate - a.rawDate)
          .map((p: any) => ({ ...p })));
        const sup = dueAdvanceTotals(demoForMode(demoSuppliers, true) as any[]);
        const comp = dueAdvanceTotals(demoForMode(demoCompaniesList, true) as any[]);
        setPartyTotals({ supplierDue: sup.due, companyDue: comp.due, goodsDue: 0, due: sup.due + comp.due, advance: sup.advance + comp.advance, supplierIdsWithBalance: (demoForMode(demoSuppliers, true) as any[]).filter((x: any) => Number(x.due_balance || 0) !== 0).map((x: any) => String(x.id)) });
        setIsLoading(false);
        return;
      }
      // ব্যবসা না থাকলে অনন্ত লোডিং নয় — লোডিং থামিয়ে খালি অবস্থা দেখানো হয়।
      if (!activeBusiness?.id) { setIsLoading(false); return; }

      setLoadError(null);
      setLoadWarnings([]);
      const bizId = activeBusiness.id;
      // select('*') নয় (ধীর); receipt_no/invoice_no/company_id কলাম না
      // থাকলে সরল রূপ। কোম্পানির বাকি helper দিয়ে — due_balance কলাম
      // না থাকলে ledger-ভিত্তিক আনুমানিক হিসাব, খাতা ভাঙে না।
      const [purPart, payablePart] = await Promise.all([
        Promise.all([
          queryWithFallbacks<any[]>([
            () => supabase.from('purchases')
              .select('id, receipt_no, challan_no, invoice_no, total_amount, paid_amount, due_amount, purchase_date, note, company_id, supplier_id')
              .eq('business_id', bizId).eq('is_depot', true).is('deleted_at', null)
              .order('purchase_date', { ascending: false }),
            () => supabase.from('purchases')
              .select('id, challan_no, total_amount, paid_amount, due_amount, purchase_date, note, company_id, supplier_id')
              .eq('business_id', bizId).eq('is_depot', true)
              .order('purchase_date', { ascending: false }),
            () => supabase.from('purchases')
              .select('id, challan_no, total_amount, paid_amount, due_amount, purchase_date, note, supplier_id')
              .eq('business_id', bizId).eq('is_depot', true)
              .order('purchase_date', { ascending: false }),
          ]),
          fetchPartyNameMaps(allBizIds.length ? allBizIds : [bizId]),
        ]).then(([r, maps]) => { partyMaps = maps; return { value: r.data, warning: maps.warning }; }).catch((error: any) => ({ error })),
        // দেনা ড্যাশবোর্ডের একই নিয়মে (db.fetchPayableTotals) —
        // মালের বাকিসহ, যাতে কার্ডের সংখ্যা ড্যাশবোর্ডের সঙ্গে মেলে।
        fetchPayableTotals(bizId, allBizIds)
          .then(r => ({ value: r, warning: r.warning })).catch((error: any) => ({ error })),
      ]);

      const warnings: string[] = [];
      if ((purPart as any).error) {
        console.error('Depot purchases fetch error:', (purPart as any).error);
        setLoadError(friendlyErrorMessage((purPart as any).error));
      }
      // ধাপ E — পার্টির নামের query ব্যর্থ হলে সতর্কবার্তা (নীরব নয়)।
      if ((purPart as any).warning) warnings.push((purPart as any).warning);
      if ((payablePart as any).error) warnings.push('দেনা লোড হয়নি — ' + friendlyErrorMessage((payablePart as any).error));
      if ((payablePart as any).warning) warnings.push((payablePart as any).warning);
      setLoadWarnings(warnings);
      if ((payablePart as any).value) setPartyTotals((payablePart as any).value);
      setPurchases((purPart as any).value || []);
      setIsLoading(false);
    };
    fetchPurchases();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDemoMode, demoVersion, activeBusiness?.id, activeTab, refreshKey]);

  const filteredPurchases = purchases.filter(p => {
    const no = p.receipt_no || p.challan_no || p.invoice_no || '';
    const q = searchQuery.toLowerCase();
    const matchSearch = no.toLowerCase().includes(q) ||
      purchasePartyName(p).toLowerCase().includes(q) ||
      (p.suppliers?.name || '').toLowerCase().includes(q) ||
      (p.companies?.name || '').toLowerCase().includes(q);
    return matchSearch && inPeriod(p.purchase_date, activeFilter);
  });

  const { page, setPage, totalPages, pagedItems: pagedPurchases } = usePagination(filteredPurchases, `${searchQuery}|${activeFilter}`);

  const totalPurchaseAmount = filteredPurchases.reduce((a, p) => a + Number(p.total_amount ?? p.grand_total ?? 0), 0);
  const totalPaidAmount = filteredPurchases.reduce((a, p) => a + Number(p.paid_amount ?? 0), 0);
  const totalDueAmount = partyTotals.due;

  if (selectedPurchaseId) {
    return (
      <TransactionDetailsPage
        type="purchase"
        transactionId={selectedPurchaseId}
        onBack={() => {
          setSelectedPurchaseId(null);
          setRefreshKey(k => k + 1);
        }}
      />
    );
  }

  return (
    <div className="h-[100dvh] bg-da-depotBg flex flex-col overflow-hidden w-full font-serif">
      <header className="bg-da-depotNavy text-white shadow-md shrink-0 z-40">
        <div className="px-3 py-2.5 flex items-center gap-3">
          <button onClick={onBack} className="p-1.5 bg-white/10 rounded-lg hover:bg-white/20 transition"><ArrowLeft size={20} /></button>
          <h1 className="font-bold text-lg">ক্রয়ের খাতা</h1><ModeBadge mode="depot" />
        </div>
        <div className="flex px-2 bg-white/5">
          <button onClick={() => setActiveTab('new')} className={`flex-1 py-2.5 text-sm font-bold border-b-2 transition flex justify-center items-center gap-1.5 ${activeTab === 'new' ? 'border-white text-white' : 'border-transparent text-white/60'}`}>
            <PlusCircle size={16}/> নতুন ক্রয়
          </button>
          <button onClick={() => setActiveTab('history')} className={`flex-1 py-2.5 text-sm font-bold border-b-2 transition flex justify-center items-center gap-1.5 ${activeTab === 'history' ? 'border-white text-white' : 'border-transparent text-white/60'}`}>
            <Clock size={16}/> ক্রয়ের ইতিহাস
          </button>
        </div>
      </header>

      <div className="flex-1 overflow-hidden relative">
        {activeTab === 'new' ? (
          <div className="h-full">
            <DepotStockInPage onBack={() => { setRefreshKey(k => k + 1); setActiveTab('history'); }} />
          </div>
        ) : (
          <div className="h-full overflow-y-auto p-3 flex flex-col gap-3">
            <div className="flex gap-1.5 overflow-x-auto scrollbar-hide shrink-0">
              {[['day', 'দিন'], ['month', 'মাস'], ['year', 'বছর'], ['all', 'সব সময়']].map(([k, label]) => (
                <button key={k} onClick={() => setActiveFilter(k)} className={`px-3.5 py-1.5 rounded-lg border text-xs font-bold whitespace-nowrap transition ${activeFilter === k ? 'bg-da-depotNavy text-white border-da-depotNavy' : 'bg-white text-da-textMuted border-da-cardBorder'}`}>{label}</button>
              ))}
              <span className="text-[11px] font-bold text-da-textMuted self-center whitespace-nowrap">{periodRangeLabel(activeFilter)}</span>
            </div>
            <div className="bg-white border border-da-cardBorder rounded-xl px-3 py-2 flex items-center gap-2 shadow-sm shrink-0">
              <Search size={18} className="text-da-textMuted" />
              <input type="text" placeholder="চালান, কোম্পানি বা সাপ্লায়ার খুঁজুন..." value={searchQuery} onChange={e => setSearchQuery(e.target.value)} className="w-full outline-none text-sm bg-transparent" />
            </div>

            {(filteredPurchases.length > 0 || totalDueAmount > 0) && (
              <div className="bg-white border border-da-cardBorder rounded-xl px-3 py-2 shadow-sm shrink-0 flex justify-between items-center text-[11px] font-bold">
                <span className="text-da-textMuted">মোট ক্রয়: <span className="text-da-red">৳{formatMoney(totalPurchaseAmount)}</span></span>
                <span className="text-da-textMuted">জমা: <span className="text-da-textDark">৳{formatMoney(totalPaidAmount)}</span></span>
                <span className="text-da-textMuted">মোট দেনা: <span className="text-da-red">৳{formatMoney(totalDueAmount)}</span> <span className="font-normal">(সাপ্লায়ার ৳{formatMoney(partyTotals.supplierDue)} + কোম্পানি ৳{formatMoney(partyTotals.companyDue)} + মালের বাকি ৳{formatMoney(partyTotals.goodsDue)} — ড্যাশবোর্ডের দেনার মতোই)</span>{partyTotals.advance > 0 ? ` • অগ্রিম ৳${formatMoney(partyTotals.advance)}` : ''}</span>
              </div>
            )}

            {loadWarnings.length > 0 && !isLoading && (
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-2.5 shrink-0">
                {loadWarnings.map((w, i) => <p key={i} className="text-[11px] font-bold text-amber-800">{w}</p>)}
              </div>
            )}
            {isLoading ? (
              <div className="flex flex-col gap-2" aria-label="লোড হচ্ছে">
                {[0, 1, 2, 3].map(i => <div key={i} className="bg-white rounded-xl p-3 border border-da-cardBorder animate-pulse"><div className="h-3.5 w-1/3 bg-gray-200 rounded" /><div className="h-3 w-1/2 bg-gray-100 rounded mt-2" /></div>)}
              </div>
            ) : loadError ? (
              <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex flex-col items-center gap-2 text-center">
                <p className="text-sm font-bold text-red-700">ক্রয়ের খাতা লোড করা যায়নি</p>
                <p className="text-[11px] font-bold text-red-600 break-all">{loadError}</p>
                <button onClick={() => setRefreshKey(k => k + 1)} className="bg-red-600 text-white text-xs font-bold px-4 py-2 rounded-lg active:scale-95 transition">আবার চেষ্টা করুন</button>
              </div>
            ) : filteredPurchases.length === 0 ? (
              <EmptyState icon={<ShoppingBag size={40} />} title="কোনো ক্রয়ের ইতিহাস পাওয়া যায়নি" />
            ) : (
              <>
                <div className="flex flex-col gap-2 lg:grid lg:grid-cols-2 xl:grid-cols-3 lg:items-start">
                  {pagedPurchases.map(purchase => {
                  const invNo = purchase.receipt_no || purchase.challan_no || purchase.invoice_no || purchase.id.slice(0, 8).toUpperCase();
                  const totalAmt = Number(purchase.total_amount ?? purchase.grand_total ?? 0);
                  const paidAmt = Number(purchase.paid_amount ?? 0);
                  const dueAmt = Number(purchase.due_amount ?? Math.max(0, totalAmt - paidAmt));
                  // বাকি কোন খাতে ধরা — ভাঙনের (fetchPayableTotals)
                  // একই নিয়মে, যাতে এন্ট্রি ও মোটের ভাঙন মেলে:
                  // কোম্পানি-হিসাবের এন্ট্রি কোম্পানির ব্যালেন্সে,
                  // ব্যালেন্সওয়ালা সাপ্লায়ারেরটা তার ব্যালেন্সে,
                  // বাকি সব মালের বাকিতে।
                  const dueHead = (parseCompanyMarker(purchase.note) || purchase.company_id)
                    ? 'কোম্পানির হিসাবে ধরা'
                    : (purchase.supplier_id && (partyTotals.supplierIdsWithBalance || []).includes(String(purchase.supplier_id)))
                      ? 'সাপ্লায়ারের হিসাবে ধরা'
                      : 'মালের বাকিতে ধরা';
                  return (
                    <div key={purchase.id} onClick={() => setSelectedPurchaseId(purchase.id)} className="bg-white p-3 rounded-xl border border-da-cardBorder shadow-sm flex justify-between items-center cursor-pointer active:scale-[0.98] transition-transform">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 bg-da-depotBg rounded-lg flex items-center justify-center text-da-depotBlue"><ShoppingBag size={20} /></div>
                        <div>
                          <h3 className="font-bold text-sm text-da-textDark">{invNo}</h3>
                          <p className="text-[11px] text-da-textMuted mt-0.5">{purchasePartyName(purchase)} | {formatDate(purchase.purchase_date)}</p>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="font-black text-[14px] text-da-red">৳{formatMoney(totalAmt)}</p>
                        <p className="text-[11px] font-bold text-da-textMuted mt-0.5">জমা ৳{formatMoney(paidAmt)}{dueAmt > 0 ? ` • বাকি ৳${formatMoney(dueAmt)} (${dueHead})` : (String(purchase.note || '').includes('[কোম্পানি-হিসাব:') || purchase.company_id ? ' • কোম্পানি হিসাবে' : ' • পরিশোধিত')}</p>
                      </div>
                    </div>
                  );
                })}
                </div>
                <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}