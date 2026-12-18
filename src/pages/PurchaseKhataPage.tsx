import { useState, useMemo, useEffect } from 'react';
import { 
  FileText, Search, 
  ChevronLeft, ChevronRight, Tag, X, Check , ReceiptText
} from 'lucide-react';
import { toBangla, paymentMethodLabel, inPeriod, periodRangeLabel, formatMoney, friendlyErrorMessage } from '../lib/utils';
import { useAppContext } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { showAppToast } from '../components/PremiumToast';
import { Pagination, EmptyState, usePagination } from '../components/ListHelpers';
import { queryWithFallbacks } from '../lib/db';
import { PageHeader } from '../components/ui';
import { demoPurchases } from '../lib/demoData';

interface PurchaseKhataProps {
  onBack: () => void;
  onNavigate: (screen: string, id?: string) => void;
}

export default function PurchaseKhataPage({ onBack, onNavigate }: PurchaseKhataProps) {
  const { isDemoMode, demoVersion } = useAppContext();
  const { activeBusiness } = useAuth();

  const [activeFilter, setActiveFilter] = useState('month');
  const [searchQuery, setSearchQuery] = useState('');
  
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [selectedCompany, setSelectedCompany] = useState<string | null>(null);
  const [isFilterModalOpen, setIsFilterModalOpen] = useState(false);

  const [purchases, setPurchases] = useState<any[]>([]);
  const [allCategories, setAllCategories] = useState<string[]>([]);
  const [allCompanies, setAllCompanies] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadWarning, setLoadWarning] = useState<string | null>(null);

  const fetchData = async () => {
    setIsLoading(true);
    setLoadError(null);
    setLoadWarning(null);
    try {
        if (isDemoMode) {
          // ডেমো store-এর ক্রয় ledger (দোকানেরগুলো) — নতুন ডেমো
          // ক্রয়/বাকি পরিশোধ সঙ্গে সঙ্গে খাতায় ওঠে (demoVersion dep)।
          // company ফিল্ডে আসল মোডের মতোই সাপ্লায়ারের নাম।
          const mapped = demoPurchases
            .filter((p: any) => !p.is_depot)
            .slice()
            .sort((a: any, b: any) => b.rawDate - a.rawDate)
            .map((p: any) => ({
              id: p.id,
              receiptNo: p.challan_no || p.receipt_no || String(p.id).substring(0, 8).toUpperCase(),
              amount: Number(p.total_amount) || 0,
              itemNames: p.itemNames || 'পণ্য নেই',
              category: p.category || 'সাধারণ',
              company: p.party_name || 'অজানা সাপ্লায়ার',
              paymentType: Number(p.due_amount || 0) > 0
                ? (Number(p.paid_amount || 0) > 0 ? 'আংশিক বাকি' : 'বাকি')
                : paymentMethodLabel(p.payment_method),
              date: p.date, rawDate: p.rawDate, time: p.time,
            }));
          setPurchases(mapped);
          setAllCategories(Array.from(new Set(mapped.map(m => m.category).filter(c => c !== 'সাধারণ'))) as string[]);
          setAllCompanies(Array.from(new Set(mapped.map(m => m.company).filter(c => c !== 'অজানা সাপ্লায়ার'))) as string[]);
        } else {
          if (!activeBusiness?.id) return;

          // join/কলাম (purchase_items সম্পর্ক, is_depot, deleted_at) না
          // থাকলে সরল query-তে নেমে আসে — খাতা পুরোপুরি বন্ধ নয়।
          // সব রূপ ব্যর্থ হলে আসল এরর বার্তা দেখায়।
          const bizId = activeBusiness.id;
          const { data, usedFallback } = await queryWithFallbacks<any[]>([
            () => supabase.from('purchases')
              .select('id, challan_no, total_amount, payment_method, purchase_date, suppliers(name), purchase_items(products(name, categories(name)))')
              .eq('business_id', bizId)
              .or('is_depot.is.null,is_depot.eq.false')
              .is('deleted_at', null)
              .order('purchase_date', { ascending: false }),
            () => supabase.from('purchases')
              .select('id, challan_no, total_amount, payment_method, purchase_date, supplier_id')
              .eq('business_id', bizId)
              .or('is_depot.is.null,is_depot.eq.false')
              .order('purchase_date', { ascending: false }),
            () => supabase.from('purchases')
              .select('id, challan_no, total_amount, payment_method, purchase_date, supplier_id')
              .eq('business_id', bizId)
              .order('purchase_date', { ascending: false }),
          ]);
          if (usedFallback) {
            // পণ্যের নাম ছাড়া বাকি সব তথ্য ঠিক আছে — অযথা সতর্কবার্তা নয়।
            // সাপ্লায়ারের নাম আলাদা query-তে (join ছাড়া)।
            const supplierIds = [...new Set((data || []).map((x: any) => x.supplier_id).filter(Boolean))];
            if (supplierIds.length) {
              const { data: supRows } = await supabase.from('suppliers').select('id, name').in('id', supplierIds);
              const nameById = new Map((supRows || []).map((x: any) => [x.id, x.name]));
              (data || []).forEach((x: any) => { x.suppliers = x.supplier_id ? { name: nameById.get(x.supplier_id) } : null; });
            }
          }

          if (data) {
            const mapped = data.map((p: any) => {
              const d = new Date(p.purchase_date);
              return {
                id: p.id, // 👈 আইডি পাস করা হলো
                receiptNo: p.challan_no || p.id.substring(0, 8).toUpperCase(),
                amount: Number(p.total_amount) || 0, // 👈 String থেকে Number এ কনভার্ট
                itemNames: p.purchase_items?.map((i: any) => i.products?.name).join(', ') || 'পণ্য নেই',
                category: p.purchase_items?.[0]?.products?.categories?.name || 'সাধারণ',
                company: p.suppliers?.name || 'অজানা সাপ্লায়ার',
                paymentType: paymentMethodLabel(p.payment_method),
                date: d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }), rawDate: d.getTime(),
                time: d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false })
              };
            });
            setPurchases(mapped);

            const cats = Array.from(new Set(mapped.map(m => m.category).filter(c => c !== 'সাধারণ')));
            const comps = Array.from(new Set(mapped.map(m => m.company).filter(c => c !== 'অজানা সাপ্লায়ার')));
            setAllCategories(cats as string[]);
            setAllCompanies(comps as string[]);
          }
        }
      } catch (error: any) {
        console.error(error);
        setLoadError(friendlyErrorMessage(error));
      } finally {
        setIsLoading(false);
      }
  };

  useEffect(() => {
    fetchData();
  }, [isDemoMode, demoVersion, activeBusiness?.id]);

  const filteredData = useMemo(() => {
    return purchases.filter(item => {
      const matchSearch = item.receiptNo.toLowerCase().includes(searchQuery.toLowerCase()) || 
                          item.itemNames.includes(searchQuery) ||
                          item.amount.toString().includes(searchQuery);
      const matchCategory = !selectedCategory || item.category === selectedCategory;
      const matchCompany = !selectedCompany || item.company === selectedCompany;
      
      // ধাপ ৩: তারিখের একটাই সংজ্ঞা — ডিফল্ট চলতি মাস, "সব সময়" দিলে সব।
      // (আগে নভেম্বর ২০২৬ হার্ডকোড ছিল বলে খাতা নভেম্বরে আটকে থাকত।)
      const matchDate = inPeriod(item.rawDate ?? item.date, activeFilter);
      
      return matchSearch && matchCategory && matchCompany && matchDate;
    });
  }, [searchQuery, selectedCategory, selectedCompany, activeFilter, purchases]);

  const { page, setPage, totalPages, pagedItems: pagedData } = usePagination(filteredData, `${searchQuery}|${selectedCategory}|${selectedCompany}|${activeFilter}`);

  // 👈 Number() নিশ্চিত করা হলো যাতে স্ট্রিং কনক্যাটিনেশন না হয়
  const totalPurchase = filteredData.reduce((acc, curr) => acc + (Number(curr.amount) || 0), 0);

  const clearFilters = () => {
    setSelectedCategory(null);
    setSelectedCompany(null);
    setIsFilterModalOpen(false);
  };

  return (
    <div className="h-[100dvh] bg-da-depotBg text-da-textDark font-serif flex flex-col overflow-hidden w-full relative">
      <PageHeader title="কেনার খাতা" onBack={onBack} onHelp={() => showAppToast('সাহায্য', 'success')} right={<button onClick={() => window.print()} className="p-1.5 bg-white/10 rounded-lg hover:bg-white/20 transition"><FileText size={18} /></button>} />

      <main className="flex-1 overflow-y-auto flex flex-col pb-6 scrollbar-hide">
        <div className="bg-da-depotBlue text-white p-3 pb-4 rounded-2xl shadow-md mx-2 mt-2">
          <div className="flex justify-between items-center mb-1">
            <button className="p-1 hover:bg-white/20 rounded-full transition"><ChevronLeft size={20} /></button>
            <span className="text-xs font-medium text-blue-100">{periodRangeLabel(activeFilter)}</span>
            <button className="p-1 hover:bg-white/20 rounded-full transition"><ChevronRight size={20} /></button>
          </div>
          <div className="text-center mt-2">
            <p className="text-sm font-bold text-blue-100">মোট কেনা</p>
            <p className="text-2xl font-black mt-1">{isLoading ? '...' : `${formatMoney(totalPurchase)} ৳`}</p>
          </div>
        </div>

        <div className="flex gap-2 px-2 mt-3 overflow-x-auto scrollbar-hide py-1 flex-nowrap shrink-0">
          <FilterButton title="দিন" isActive={activeFilter === 'day'} onClick={() => setActiveFilter('day')} />
          <FilterButton title="মাস" isActive={activeFilter === 'month'} onClick={() => setActiveFilter('month')} />
          <FilterButton title="বছর" isActive={activeFilter === 'year'} onClick={() => setActiveFilter('year')} />
          <FilterButton title="সব সময়" isActive={activeFilter === 'all'} onClick={() => setActiveFilter('all')} />
        </div>

        <div className="px-2 mt-2 flex gap-2 shrink-0">
          <div className="flex-1 bg-white border border-gray-300 rounded-xl px-3 py-2 flex items-center gap-2 shadow-sm focus-within:border-da-depotBlue transition-colors">
            <Search size={20} className="text-gray-400" />
            <input 
              type="text" 
              placeholder="অনুসন্ধান করুন (নাম, রিসিপ্ট)" 
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full outline-none text-sm bg-transparent placeholder-gray-400" 
            />
          </div>
          <button 
            onClick={() => setIsFilterModalOpen(true)}
            className={`px-3 border rounded-xl shadow-sm flex items-center justify-center transition ${(selectedCategory || selectedCompany) ? 'bg-da-depotBg border-da-depotBlue text-da-depotBlue' : 'bg-white border-gray-300 text-gray-600'}`}
          >
            <Tag size={18}/>
          </button>
        </div>

        {loadWarning && !isLoading && (
          <div className="mx-2 mt-2 bg-amber-50 border border-amber-200 rounded-xl p-2.5 shrink-0">
            <p className="text-[11px] font-bold text-amber-800">{loadWarning}</p>
          </div>
        )}
        <div className="p-2 flex flex-col gap-2 mt-1">
          {isLoading ? (
            <div className="flex flex-col gap-2" aria-label="লোড হচ্ছে">
              {[0, 1, 2, 3].map(i => <div key={i} className="bg-gray-100 rounded-xl p-3 border border-gray-200 animate-pulse"><div className="h-3.5 w-1/3 bg-gray-300 rounded" /><div className="h-3 w-1/2 bg-gray-200 rounded mt-2" /></div>)}
            </div>
          ) : loadError ? (
            <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex flex-col items-center gap-2 text-center">
              <p className="text-sm font-bold text-red-700">কেনার খাতা লোড করা যায়নি</p>
              <p className="text-[11px] font-bold text-red-600 break-all">{loadError}</p>
              <button onClick={fetchData} className="bg-red-600 text-white text-xs font-bold px-4 py-2 rounded-lg active:scale-95 transition">আবার চেষ্টা করুন</button>
            </div>
          ) : filteredData.length > 0 ? (
            <>
              {pagedData.map((item) => (
              <div 
                key={item.id} 
                onClick={() => onNavigate('purchase_details', item.id)} // 👈 নির্দিষ্ট আইডি পাস করা হলো
                className="bg-gray-100 rounded-xl p-3 border border-gray-200 shadow-sm relative cursor-pointer active:scale-[0.98] transition-transform"
              >
                <div className="flex justify-between items-start">
                  <div className="min-w-0 pr-2">
                    <h3 className="font-bold text-sm text-gray-800">রিসিপ্ট #{item.receiptNo}</h3>
                    <p className="text-[11px] text-gray-600 truncate mt-0.5">{item.itemNames}</p>
                    <div className="flex gap-1 mt-1">
                      <span className="text-[11px] font-bold text-da-depotBlue bg-da-depotBg px-1.5 py-0.5 rounded border border-[#A5D6A7]">{item.category}</span>
                      <span className="text-[11px] font-bold text-da-depotBlue bg-da-depotBg px-1.5 py-0.5 rounded border border-da-cardBorder">{item.company}</span>
                    </div>
                  </div>
                  <div className="text-right flex flex-col items-end shrink-0">
                    <p className="font-black text-lg text-gray-800">{toBangla(item.amount)} ৳</p>
                    <span className={`text-[11px] font-bold px-2 py-0.5 rounded mt-1 ${item.paymentType === 'নগদ ক্যাশ (হাতে টাকা)' ? 'bg-da-depotBlue text-white' : 'bg-red-100 text-red-600'}`}>
                      {item.paymentType}
                    </span>
                  </div>
                </div>
                <div className="text-right mt-1">
                  <p className="text-[11px] text-gray-500 font-medium">{item.date} | {item.time}</p>
                </div>
              </div>
            ))}
              <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
            </>
          ) : (
            <EmptyState icon={<ReceiptText size={40} />} title="কোনো রিসিপ্ট পাওয়া যায়নি" hint="এই সময়ে কোনো কেনার তথ্য পাওয়া যায়নি।" />
          )}
        </div>
      </main>

      {/* ফিল্টার মডাল (আগের মতোই থাকবে) */}
      {isFilterModalOpen && (
        <div className="fixed inset-0 bg-black/50 z-[100] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-2xl w-full max-w-xs overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="bg-da-depotBlue p-3 flex justify-between items-center text-white">
              <h2 className="font-bold text-sm flex items-center gap-2"><Tag size={16}/> ফিল্টার</h2>
              <button onClick={() => setIsFilterModalOpen(false)} className="p-1 bg-white/20 rounded-full"><X size={16}/></button>
            </div>
            <div className="p-3 flex flex-col gap-4 max-h-[60vh] overflow-y-auto">
              <div>
                <p className="text-xs font-bold text-gray-600 mb-2 border-b pb-1">ক্যাটাগরি</p>
                <div className="flex flex-col gap-1.5">
                  <button onClick={() => setSelectedCategory(null)} className={`flex justify-between items-center p-2 rounded-lg border text-sm ${!selectedCategory ? 'border-da-depotBlue bg-da-depotBg text-da-depotBlue' : 'border-gray-200 text-gray-700'}`}>সব ক্যাটাগরি {!selectedCategory && <Check size={16}/>}</button>
                  {allCategories.map(cat => (
                    <button key={cat} onClick={() => setSelectedCategory(cat)} className={`flex justify-between items-center p-2 rounded-lg border text-sm ${selectedCategory === cat ? 'border-da-depotBlue bg-da-depotBg text-da-depotBlue' : 'border-gray-200 text-gray-700'}`}>{cat} {selectedCategory === cat && <Check size={16}/>}</button>
                  ))}
                </div>
              </div>
              <div>
                <p className="text-xs font-bold text-gray-600 mb-2 border-b pb-1">কোম্পানি</p>
                <div className="flex flex-col gap-1.5">
                  <button onClick={() => setSelectedCompany(null)} className={`flex justify-between items-center p-2 rounded-lg border text-sm ${!selectedCompany ? 'border-da-depotBlue bg-da-depotBg text-da-depotBlue' : 'border-gray-200 text-gray-700'}`}>সব কোম্পানি {!selectedCompany && <Check size={16}/>}</button>
                  {allCompanies.map(comp => (
                    <button key={comp} onClick={() => setSelectedCompany(comp)} className={`flex justify-between items-center p-2 rounded-lg border text-sm ${selectedCompany === comp ? 'border-da-depotBlue bg-da-depotBg text-da-depotBlue' : 'border-gray-200 text-gray-700'}`}>{comp} {selectedCompany === comp && <Check size={16}/>}</button>
                  ))}
                </div>
              </div>
            </div>
            <div className="p-3 border-t bg-gray-50 flex gap-2">
              <button onClick={clearFilters} className="flex-1 bg-white border border-gray-300 text-gray-700 py-2 rounded-lg font-bold shadow-sm">রিসেট</button>
              <button onClick={() => setIsFilterModalOpen(false)} className="flex-1 bg-da-depotBlue text-white py-2 rounded-lg font-bold shadow-md">অ্যাপ্লাই</button>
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