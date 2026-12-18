import { useState, useEffect } from 'react';
import { ArrowLeft, PlusCircle, Clock, Search, Loader2, ShoppingBag } from 'lucide-react';
import DepotStockInPage from './DepotStockInPage';
import TransactionDetailsPage from '../TransactionDetailsPage';
import { useAppContext } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';
import { formatMoney, formatDate, inPeriod, periodRangeLabel, dueAdvanceTotals } from '../../lib/utils';
import { Pagination, EmptyState, LoadErrorState, usePagination } from '../../components/ListHelpers';

interface Props { onBack: () => void; }

export default function DepotPurchaseKhataPage({ onBack }: Props) {
  const { isDemoMode } = useAppContext();
  const { activeBusiness, businesses } = useAuth();
  const allBizIds = businesses.length > 0 ? businesses.map(b => b.id) : (activeBusiness?.id ? [activeBusiness.id] : []);
  const [activeTab, setActiveTab] = useState<'new' | 'history'>('history');
  
  const [purchases, setPurchases] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPurchaseId, setSelectedPurchaseId] = useState<string | null>(null);
  const [activeFilter, setActiveFilter] = useState('month');
  const [partyTotals, setPartyTotals] = useState({ due: 0, advance: 0 });
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    if (activeTab !== 'history') return;

    const fetchPurchases = async () => {
      setIsLoading(true);
      setLoadError(false);
      if (isDemoMode) {
        // 'নিউজা' কোম্পানির নাম — সাপ্লায়ার নয়। ডেমো সাপ্লায়ার
        // (demoSuppliers) থেকে নেওয়া: 'মোল্লা পোল্ট্রি', 'ভাই ভাই এগ্রো'।
        setPurchases([
          { id: '1', receipt_no: 'PUR-001', total_amount: 50000, paid_amount: 50000, due_amount: 0, purchase_date: new Date().toISOString(), created_at: new Date().toISOString(), suppliers: { name: 'মোল্লা পোল্ট্রি' } },
          { id: '2', receipt_no: 'PUR-002', total_amount: 12000, paid_amount: 2000, due_amount: 10000, purchase_date: new Date().toISOString(), created_at: new Date().toISOString(), suppliers: { name: 'ভাই ভাই এগ্রো' } }
        ]);
        setPartyTotals({ due: 10000, advance: 0 });
        setIsLoading(false);
        return;
      }
      // ব্যবসা না থাকলে অনন্ত লোডিং নয় — লোডিং থামিয়ে খালি অবস্থা দেখানো হয়।
      if (!activeBusiness?.id) { setIsLoading(false); return; }

      const [purRes, supRes, compRes] = await Promise.all([
        supabase.from('purchases')
          .select('*, suppliers(name)')
          .eq('business_id', activeBusiness.id)
          .eq('is_depot', true)
          .is('deleted_at', null)
          .order('purchase_date', { ascending: false }),
        supabase.from('suppliers').select('due_balance, deleted_at').eq('business_id', activeBusiness.id),
        supabase.from('companies').select('due_balance, deleted_at').in('business_id', allBizIds),
      ]);

      if (purRes.error) {
        console.error('Depot purchases fetch error:', purRes.error.message);
        setLoadError(true);
      }
      // M-17: বাকির মোট পার্টি ব্যালেন্স থেকে (সাপ্লায়ার + কোম্পানি) —
      // purchase.due_amount কোম্পানির মালে ০ থাকে, তাই সারির যোগফল
      // আসল দেনা দেখাত না। অগ্রিম আলাদা।
      const sup = dueAdvanceTotals(supRes.data || []);
      const comp = dueAdvanceTotals(compRes.data || []);
      setPartyTotals({ due: sup.due + comp.due, advance: sup.advance + comp.advance });
      setPurchases(purRes.data || []);
      setIsLoading(false);
    };
    fetchPurchases();
  }, [isDemoMode, activeBusiness, activeTab, refreshKey]);

  const filteredPurchases = purchases.filter(p => {
    const no = p.receipt_no || p.challan_no || p.invoice_no || '';
    const matchSearch = no.toLowerCase().includes(searchQuery.toLowerCase()) ||
      p.suppliers?.name?.toLowerCase().includes(searchQuery.toLowerCase());
    return matchSearch && inPeriod(p.purchase_date || p.created_at, activeFilter);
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
          <h1 className="font-bold text-lg">ক্রয়ের খাতা</h1>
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
              <input type="text" placeholder="চালান বা সাপ্লায়ার খুঁজুন..." value={searchQuery} onChange={e => setSearchQuery(e.target.value)} className="w-full outline-none text-sm bg-transparent" />
            </div>

            {(filteredPurchases.length > 0 || totalDueAmount > 0) && (
              <div className="bg-white border border-da-cardBorder rounded-xl px-3 py-2 shadow-sm shrink-0 flex justify-between items-center text-[11px] font-bold">
                <span className="text-da-textMuted">মোট ক্রয়: <span className="text-da-red">৳{formatMoney(totalPurchaseAmount)}</span></span>
                <span className="text-da-textMuted">জমা: <span className="text-da-textDark">৳{formatMoney(totalPaidAmount)}</span></span>
                <span className="text-da-textMuted">বর্তমান দেনা (সাপ্লায়ার+কোম্পানি): <span className="text-da-red">৳{formatMoney(totalDueAmount)}</span>{partyTotals.advance > 0 ? ` • অগ্রিম ৳${formatMoney(partyTotals.advance)}` : ''}</span>
              </div>
            )}

            {isLoading ? (
              <div className="flex justify-center mt-10"><Loader2 className="animate-spin text-da-depotBlue" size={32}/></div>
            ) : loadError ? (
              <LoadErrorState onRetry={() => setRefreshKey(k => k + 1)} />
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
                  return (
                    <div key={purchase.id} onClick={() => setSelectedPurchaseId(purchase.id)} className="bg-white p-3 rounded-xl border border-da-cardBorder shadow-sm flex justify-between items-center cursor-pointer active:scale-[0.98] transition-transform">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 bg-da-depotBg rounded-lg flex items-center justify-center text-da-depotBlue"><ShoppingBag size={20} /></div>
                        <div>
                          <h3 className="font-bold text-sm text-da-textDark">{invNo}</h3>
                          <p className="text-[11px] text-da-textMuted mt-0.5">{purchase.suppliers?.name || 'সাধারণ সাপ্লায়ার'} | {formatDate(purchase.purchase_date || purchase.created_at)}</p>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="font-black text-[14px] text-da-red">৳{formatMoney(totalAmt)}</p>
                        <p className="text-[11px] font-bold text-da-textMuted mt-0.5">জমা ৳{formatMoney(paidAmt)}{dueAmt > 0 ? ` • বাকি ৳${formatMoney(dueAmt)}` : (String(purchase.note || '').includes('[কোম্পানি-হিসাব:') || purchase.company_id ? ' • কোম্পানি হিসাবে' : ' • পরিশোধিত')}</p>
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