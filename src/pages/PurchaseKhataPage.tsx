import { useState, useMemo, useEffect } from 'react';
import { 
  FileText, Search, 
  ChevronLeft, ChevronRight, Tag, X, Check , ReceiptText
} from 'lucide-react';
import { toBangla, paymentMethodLabel, inPeriod, periodRangeLabel, formatMoney, friendlyErrorMessage, formatDate , labelBn } from '../lib/utils';
import { useAppContext } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { Pagination, EmptyState, usePagination } from '../components/ListHelpers';
import { queryWithFallbacks, fetchPartyNameMaps, purchasePartyName, fetchItemsByParentIds, fetchProductRelationMaps, attachItemsWithProducts } from '../lib/db';
import { PageHeader, InfoTip } from '../components/ui';
import { demoPurchases } from '../lib/demoData';

interface PurchaseKhataProps {
  onBack: () => void;
  onNavigate: (screen: string, id?: string) => void;
}

export default function PurchaseKhataPage({ onBack, onNavigate }: PurchaseKhataProps) {
  const { isDemoMode, demoVersion } = useAppContext();
  const { activeBusiness } = useAuth();
  // ধাপ ২: প্রোডাক্ট/ক্যাটাগরি/কোম্পানি কমন — মালিকের সব ব্যবসা
  // (আইডি-ম্যাপে নাম মেলাতে)।
  const allBizIds = activeBusiness?.id ? [activeBusiness.id] : []; // fix16: শপ/ডিপো সম্পূর্ণ আলাদা — শুধু সক্রিয় ব্যবসা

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

          // ধাপ E — embed প্রথম চেষ্টা বাদ: সরাসরি plain query + আইডি-ম্যাপ
          // (db.ts helper)। embed join (purchase_items(products(...)))
          // FK না থাকলে পুরো query ফেল করত। is_depot/deleted_at কলাম
          // না থাকলে সরল রূপে নেমে আসে — খাতা পুরোপুরি বন্ধ নয়;
          // সব রূপ ব্যর্থ হলে আসল এরর বার্তা দেখায়।
          const bizId = activeBusiness.id;
          const { data: plainData } = await queryWithFallbacks<any[]>([
            () => supabase.from('purchases')
              .select('id, challan_no, total_amount, payment_method, purchase_date, supplier_id, company_id, note')
              .eq('business_id', bizId)
              .or('is_depot.is.null,is_depot.eq.false')
              .is('deleted_at', null)
              .order('purchase_date', { ascending: false }),
            () => supabase.from('purchases')
              .select('id, challan_no, total_amount, payment_method, purchase_date, supplier_id, company_id, note')
              .eq('business_id', bizId)
              .or('is_depot.is.null,is_depot.eq.false')
              .order('purchase_date', { ascending: false }),
            () => supabase.from('purchases')
              .select('id, challan_no, total_amount, payment_method, purchase_date, supplier_id, company_id, note')
              .eq('business_id', bizId)
              .order('purchase_date', { ascending: false }),
          ]);
          // পণ্যের নাম/ক্যাটাগরি আইটেম query থেকে আইডি-ম্যাপে
          // (purchase_items plain + product/category/company ম্যাপ),
          // পার্টির নামও আইডি-ম্যাপে — supplier/company যেখানেই
          // আইডি থাকুক। নামের query ব্যর্থ হলে warning সতর্কবার্তা।
          const [maps, relationMaps, itemsByParent] = await Promise.all([
            fetchPartyNameMaps(allBizIds.length ? allBizIds : [bizId]),
            fetchProductRelationMaps(allBizIds.length ? allBizIds : [bizId]),
            fetchItemsByParentIds('purchase_items', 'purchase_id', (plainData || []).map((p: any) => p.id), 'purchase_id, product_id'),
          ]);
          if (maps.warning) setLoadWarning(maps.warning);
          const data = attachItemsWithProducts(plainData || [], itemsByParent, 'purchase_items', relationMaps);
          data.forEach((x: any) => { x.suppliers = { name: purchasePartyName(x, maps, '') || undefined }; });

          if (data) {
            const mapped = data.map((p: any) => {
              const d = new Date(p.purchase_date);
              return {
                id: p.id, // 👈 আইডি পাস করা হলো
                receiptNo: p.challan_no || p.id.substring(0, 8).toUpperCase(),
                amount: Number(p.total_amount) || 0, // 👈 String থেকে Number এ কনভার্ট
                itemNames: (p.purchase_items || []).map((i: any) => i.products?.name).filter(Boolean).join(', ') || 'পণ্য নেই',
                category: (p.purchase_items || []).find((i: any) => i.products?.categories?.name)?.products?.categories?.name || 'সাধারণ',
                company: p.suppliers?.name || 'অজানা সাপ্লায়ার',
                paymentType: paymentMethodLabel(p.payment_method),
                date: formatDate(d), rawDate: d.getTime(),
                time: `${toBangla(String(d.getHours()).padStart(2, '0'))}:${toBangla(String(d.getMinutes()).padStart(2, '0'))}`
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
      <PageHeader title="কেনার খাতা" onBack={onBack} right={<><InfoTip text="সব কেনার হিসাব এখানে — তারিখ/খোঁজা দিয়ে ছাঁকা যায়, কোনো সারিতে চাপ দিলে বিবরণ ও ডিলিট পাবেন।" /><button onClick={() => window.print()} className="p-1.5 bg-white/10 rounded-lg hover:bg-white/20 transition"><FileText size={18} /></button></>} />

      <main className="flex-1 overflow-y-auto flex flex-col pb-6 scrollbar-hide">
        <div className="bg-da-depotBlue text-white p-3 pb-4 rounded-2xl shadow-md mx-2 mt-2">
          <div className="flex justify-between items-center mb-1">
            <button aria-label="আগের পরিধি" onClick={() => { const order = ['day', 'month', 'year', 'all']; const i = order.indexOf(activeFilter); setActiveFilter(order[(i <= 0 ? order.length : i) - 1]); }} className="p-1 hover:bg-white/20 rounded-full transition"><ChevronLeft size={20} /></button>
            <span className="text-xs font-medium text-blue-100">{periodRangeLabel(activeFilter)}</span>
            <button aria-label="পরের পরিধি" onClick={() => { const order = ['day', 'month', 'year', 'all']; const i = order.indexOf(activeFilter); setActiveFilter(order[(i + 1) % order.length]); }} className="p-1 hover:bg-white/20 rounded-full transition"><ChevronRight size={20} /></button>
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
                      <span className="text-[11px] font-bold text-da-depotBlue bg-da-depotBg px-1.5 py-0.5 rounded border border-[#A5D6A7]">{labelBn(item.category)}</span>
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