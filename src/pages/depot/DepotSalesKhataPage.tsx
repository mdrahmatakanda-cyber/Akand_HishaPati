import { useState, useEffect } from 'react';
import { ArrowLeft, PlusCircle, Clock, Search, Loader2, ReceiptText } from 'lucide-react';
import SalePage from '../SalePage';
import TransactionDetailsPage from '../TransactionDetailsPage';
import { useAppContext } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';
import { fetchCustomerNameMap } from '../../lib/db';
import { formatMoney, formatDate, inPeriod, periodRangeLabel, dueAdvanceTotals } from '../../lib/utils';
import { Pagination, EmptyState, LoadErrorState, usePagination } from '../../components/ListHelpers';
import { ModeBadge } from '../../components/ui';
import { demoSales, demoDepotDealers } from '../../lib/demoData';

// sales-এ dealer_id কলাম কোডে প্রমাণিত নেই — ডিপো বিক্রির ডিলারের নাম
// note-এ "ডিলার: নাম | ..." আকারে লেখা হয় (SalePage); খাতায় নামটা
// সেই note থেকেই পড়া হয়। sales.dealer_id যোগ হলে (SQL draft, Wave 3)
// এই পার্সিংয়ের দরকার থাকবে না।
export function dealerNameFromSaleNote(note: string | null | undefined): string | null {
  if (!note) return null;
  const m = note.match(/ডিলার:\s*([^|]+)/);
  return m ? m[1].trim() : null;
}

interface Props { onBack: () => void; onNavigate: (screen: string) => void; }

export default function DepotSalesKhataPage({ onBack, onNavigate }: Props) {
  const { isDemoMode, demoVersion } = useAppContext();
  const { activeBusiness } = useAuth();
  const [activeTab, setActiveTab] = useState<'new' | 'history'>('history');
  
  const [sales, setSales] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSaleId, setSelectedSaleId] = useState<string | null>(null);
  // ধাপ ৩: খাতার তারিখ ডিফল্ট চলতি মাস, "সব সময়" দিলে সব।
  const [activeFilter, setActiveFilter] = useState('month');
  const [dealerTotals, setDealerTotals] = useState({ due: 0, advance: 0 });
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    if (activeTab !== 'history') return;

    const fetchSales = async () => {
      setIsLoading(true);
      setLoadError(false);
      if (isDemoMode) {
        // ডেমো store-এর ডিপো বিক্রি ledger — নতুন ডিলার বিক্রি/বাকি
        // আদায় সঙ্গে সঙ্গে খাতায় ওঠে (demoVersion dep)। বাকির মোট
        // আসল মোডের মতোই ডিলার ব্যালেন্স থেকে (M-17)।
        setSales(demoSales
          .filter((s: any) => s.is_depot)
          .slice()
          .sort((a: any, b: any) => b.rawDate - a.rawDate)
          .map((s: any) => ({ ...s })));
        setDealerTotals(dueAdvanceTotals(demoDepotDealers as any[]));
        setIsLoading(false);
        return;
      }
      // ব্যবসা না থাকলে অনন্ত লোডিং নয় — লোডিং থামিয়ে খালি অবস্থা দেখানো হয়।
      if (!activeBusiness?.id) { setIsLoading(false); return; }

      // embed customers(name) নয় — plain sales + কাস্টমার নামের ম্যাপ।
      let salesRes: any; let dealersRes: any; let paymentsRes: any; let customerNames: Map<string, string>;
      try {
        [salesRes, dealersRes, paymentsRes, customerNames] = await Promise.all([
          supabase.from('sales')
            .select('*')
            .eq('business_id', activeBusiness.id)
            .eq('is_depot', true)
            .is('deleted_at', null)
            .order('sale_date', { ascending: false }),
          supabase.from('dealers').select('id, name, due_balance, deleted_at').eq('business_id', activeBusiness.id),
          (async () => {
            let res: any = await supabase.from('depot_dealer_ledger').select('dealer_id, total_amount')
              .eq('business_id', activeBusiness.id).eq('entry_type', 'payment').is('deleted_at', null);
            if (res.error && /deleted_at/.test(String(res.error.message || ''))) {
              res = await supabase.from('depot_dealer_ledger').select('dealer_id, total_amount')
                .eq('business_id', activeBusiness.id).eq('entry_type', 'payment');
            }
            return res;
          })(),
          fetchCustomerNameMap(activeBusiness.id),
        ]);
      } catch (err) {
        console.error('Depot sales fetch error:', err);
        setLoadError(true);
        setIsLoading(false);
        return;
      }

      // dealers/payments ব্যর্থ হলে বাকি/জমার হিসাব ভুল (নীরব ০) হবে —
      // তাই যেকোনো query ব্যর্থ হলেই loadError, আংশিক হিসাব নয়।
      if (salesRes.error || dealersRes.error || paymentsRes.error) {
        console.error('Depot sales fetch error:', salesRes.error || dealersRes.error || paymentsRes.error);
        setLoadError(true);
        setIsLoading(false);
        return;
      }
      // M-17: ডিলার পেমেন্ট sales row বদলায় না — তাই সারির জমা/বাকি
      // লেজারের পেমেন্ট সবচেয়ে পুরনো বাকি বিক্রিতে আগে বণ্টন করে
      // দেখানো হয় (সাপ্লায়ার পেমেন্টের oldest-first নিয়মের মতোই)।
      // মোট বাকি আসে পার্টি ব্যালেন্স থেকে — পুরনো sales.due_amount নয়।
      const dealers = (dealersRes.data || []).filter((d: any) => !d.deleted_at);
      setDealerTotals(dueAdvanceTotals(dealers));
      const paidByDealer = new Map<string, number>();
      (paymentsRes.data || []).forEach((r: any) => {
        if (r.dealer_id) paidByDealer.set(r.dealer_id, (paidByDealer.get(r.dealer_id) || 0) + Number(r.total_amount || 0));
      });
      const dealerIdOf = (sale: any): string | null => {
        if (sale.dealer_id) return sale.dealer_id;
        const name = dealerNameFromSaleNote(sale.note);
        return dealers.find((d: any) => d.name === name)?.id || null;
      };
      const rows = [...(salesRes.data || [])].sort(
        (a: any, b: any) => new Date(a.sale_date || a.created_at).getTime() - new Date(b.sale_date || b.created_at).getTime());
      const allocated = new Map<string, number>();
      rows.forEach((sale: any) => {
        const dealerId = dealerIdOf(sale);
        const due = Number(sale.due_amount || 0);
        if (!dealerId || due <= 0) { allocated.set(sale.id, 0); return; }
        const left = paidByDealer.get(dealerId) || 0;
        const apply = Math.min(left, due);
        allocated.set(sale.id, apply);
        paidByDealer.set(dealerId, left - apply);
      });
      setSales((salesRes.data || []).map((sale: any) => {
        const apply = allocated.get(sale.id) || 0;
        return {
          ...sale,
          customers: sale.customer_id && customerNames.get(String(sale.customer_id))
            ? { name: customerNames.get(String(sale.customer_id)) }
            : null,
          paid_amount: Number(sale.paid_amount || 0) + apply,
          due_amount: Math.max(0, Number(sale.due_amount || 0) - apply),
        };
      }));
      setIsLoading(false);
    };
    fetchSales();
  }, [isDemoMode, demoVersion, activeBusiness, activeTab, refreshKey]);

  const filteredSales = sales.filter(s => {
    const no = s.receipt_no || s.challan_no || s.invoice_no || '';
    const party = dealerNameFromSaleNote(s.note) || s.customers?.name || '';
    const matchSearch = no.toLowerCase().includes(searchQuery.toLowerCase()) ||
      party.toLowerCase().includes(searchQuery.toLowerCase());
    return matchSearch && inPeriod(s.sale_date || s.created_at, activeFilter);
  });

  const { page, setPage, totalPages, pagedItems: pagedSales } = usePagination(filteredSales, `${searchQuery}|${activeFilter}`);

  // ফিল্টার করা তালিকার মোট (সব পেজ মিলিয়ে, শুধু বর্তমান পেজ নয়)।
  // বাকির মোট পার্টি ব্যালেন্স থেকে (বর্তমান, সব সময়ের) — M-17।
  const totalSalesAmount = filteredSales.reduce((a, s) => a + Number(s.total_amount ?? s.grand_total ?? 0), 0);
  const totalPaidAmount = filteredSales.reduce((a, s) => a + Number(s.paid_amount ?? 0), 0);
  const totalDueAmount = dealerTotals.due;

  if (selectedSaleId) {
    return (
      <TransactionDetailsPage
        type="sale"
        transactionId={selectedSaleId}
        onBack={() => {
          setSelectedSaleId(null);
          setRefreshKey(k => k + 1);
        }}
      />
    );
  }

  return (
    <div className="h-[100dvh] bg-da-depotBg flex flex-col overflow-hidden w-full font-serif">
      <header className="bg-da-depotNavy text-white shadow-md shrink-0 z-40">
        <div className="px-3 lg:px-6 py-2.5 flex items-center gap-3 max-w-7xl mx-auto w-full">
          <button onClick={onBack} aria-label="ফিরে যান" className="p-1.5 bg-white/10 rounded-lg hover:bg-white/20 transition"><ArrowLeft size={20} /></button>
          <h1 className="font-bold text-lg">বিক্রির খাতা</h1>
          <ModeBadge mode="depot" />
        </div>
        <div className="flex px-2 bg-white/5 max-w-7xl mx-auto w-full">
          <button onClick={() => setActiveTab('new')} className={`flex-1 py-2.5 text-sm font-bold border-b-2 transition flex justify-center items-center gap-1.5 ${activeTab === 'new' ? 'border-white text-white' : 'border-transparent text-white/60'}`}>
            <PlusCircle size={16}/> নতুন বিক্রি
          </button>
          <button onClick={() => setActiveTab('history')} className={`flex-1 py-2.5 text-sm font-bold border-b-2 transition flex justify-center items-center gap-1.5 ${activeTab === 'history' ? 'border-white text-white' : 'border-transparent text-white/60'}`}>
            <Clock size={16}/> বিক্রির ইতিহাস
          </button>
        </div>
      </header>

      <div className="flex-1 overflow-hidden relative">
        {activeTab === 'new' ? (
          <div className="h-full">
            <SalePage
              isDepot={true}
              onBack={() => {
                setRefreshKey(k => k + 1);
                setActiveTab('history');
              }}
              onNavigate={onNavigate}
            />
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
              <input type="text" placeholder="রিসিপ্ট বা ডিলার খুঁজুন..." value={searchQuery} onChange={e => setSearchQuery(e.target.value)} className="w-full outline-none text-sm bg-transparent" />
            </div>

            {(filteredSales.length > 0 || totalDueAmount > 0) && (
              <div className="bg-white border border-da-cardBorder rounded-xl px-3 py-2 shadow-sm shrink-0 flex justify-between items-center text-[11px] font-bold">
                <span className="text-da-textMuted">মোট বিক্রি: <span className="text-da-greenDeep">৳{formatMoney(totalSalesAmount)}</span></span>
                <span className="text-da-textMuted">জমা: <span className="text-da-textDark">৳{formatMoney(totalPaidAmount)}</span></span>
                <span className="text-da-textMuted">বর্তমান বাকি (ডিলার ব্যালেন্স): <span className="text-da-red">৳{formatMoney(totalDueAmount)}</span>{dealerTotals.advance > 0 ? ` • অগ্রিম ৳${formatMoney(dealerTotals.advance)}` : ''}</span>
              </div>
            )}

            {isLoading ? (
              <div className="flex justify-center mt-10"><Loader2 className="animate-spin text-da-depotBlue" size={32}/></div>
            ) : loadError ? (
              <LoadErrorState onRetry={() => setRefreshKey(k => k + 1)} />
            ) : filteredSales.length === 0 ? (
              <EmptyState icon={<ReceiptText size={40} />} title="কোনো বিক্রির ইতিহাস পাওয়া যায়নি" />
            ) : (
              <>
                <div className="flex flex-col gap-2 lg:grid lg:grid-cols-2 xl:grid-cols-3 lg:items-start">
                  {pagedSales.map(sale => {
                  const invNo = sale.receipt_no || sale.challan_no || sale.invoice_no || sale.id.slice(0, 8).toUpperCase();
                  const totalAmt = Number(sale.total_amount ?? sale.grand_total ?? 0);
                  const paidAmt = Number(sale.paid_amount ?? 0);
                  const dueAmt = Number(sale.due_amount ?? Math.max(0, totalAmt - paidAmt));
                  const partyName = dealerNameFromSaleNote(sale.note) || sale.customers?.name || 'ডিলার';
                  return (
                    <div key={sale.id} onClick={() => setSelectedSaleId(sale.id)} className="bg-white p-3 rounded-xl border border-da-cardBorder shadow-sm flex justify-between items-center cursor-pointer active:scale-[0.98] transition-transform">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 bg-da-depotBg rounded-lg flex items-center justify-center text-da-depotBlue"><ReceiptText size={20} /></div>
                        <div>
                          <h3 className="font-bold text-sm text-da-textDark">{invNo}</h3>
                          <p className="text-[11px] text-da-textMuted mt-0.5">{partyName} | {formatDate(sale.sale_date || sale.created_at)}</p>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="font-black text-[14px] text-da-greenDeep">৳{formatMoney(totalAmt)}</p>
                        <p className="text-[11px] font-bold text-da-textMuted mt-0.5">জমা ৳{formatMoney(paidAmt)}{dueAmt > 0 ? ` • বাকি ৳${formatMoney(dueAmt)}` : ' • পরিশোধিত'}</p>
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