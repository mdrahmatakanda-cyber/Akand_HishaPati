import { useState, useEffect, useMemo } from 'react';
import { 
  Search, Clock, 
  Plus, Edit3, X, ScanBarcode, Tag, Building2, Package, Loader2, Trash2
} from 'lucide-react';
import { toBangla, qtyInputError, formatMoney, stockValueOf, hasNegativeStock, friendlyErrorMessage , labelBn } from '../lib/utils';
import { useAppContext } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { dedupeProducts, buildProductRelationMaps, attachProductRelations } from '../lib/db';
import { demoProducts, demoCategories, demoCompanies, demoForMode, demoDeleteProduct } from '../lib/demoData';
import { showAppToast } from '../components/PremiumToast';
import { Pagination, EmptyState, LoadErrorState, usePagination } from '../components/ListHelpers';
import { PageHeader } from '../components/ui';

interface Props {
  onBack: () => void;
  onNavigate: (screen: string) => void;
}

export default function StockPage({ onBack, onNavigate }: Props) {
  const { isDemoMode } = useAppContext();
  const { activeBusiness } = useAuth();
  // ধাপ ২: প্রোডাক্ট/ক্যাটাগরি/কোম্পানি কমন — মালিকের সব ব্যবসা।
  const allBizIds = activeBusiness?.id ? [activeBusiness.id] : []; // fix16: শপ/ডিপো সম্পূর্ণ আলাদা — শুধু সক্রিয় ব্যবসা

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('সব ক্যাটাগরি');
  const [selectedCompany, setSelectedCompany] = useState('সব কোম্পানি');
  
  const [products, setProducts] = useState<any[]>([]);
  const [allCategories, setAllCategories] = useState<string[]>([]);
  const [allCompanies, setAllCompanies] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  
  // মডাল স্টেট
  const [isUpdateModalOpen, setIsUpdateModalOpen] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<any>(null);
  const [newQty, setNewQty] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  // স্ক্যানার স্টেট
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [scannerError, setScannerError] = useState('');

  const fetchData = async () => {
    setIsLoading(true);
    setLoadError(false);
    try {
      if (isDemoMode) {
        setProducts(demoForMode(demoProducts, false).map(p => ({
          ...p,
          category: p.category,
          company: p.company,
          stock: p.stock,
          purchasePrice: p.purchasePrice,
          value: p.stock * p.purchasePrice,
          image_url: p.image_url || ''
        })));
        setAllCategories(demoForMode(demoCategories, false).map(c => c.name));
        setAllCompanies(demoForMode(demoCompanies, false).map(c => c.name));
      } else {
        if (!activeBusiness?.id) throw new Error('ব্যবসা লোড হয়নি — আবার লগইন করে চেষ্টা করুন।');

        // embed join নয় — plain product + category/company আইডি-ম্যাপ।
        const [prodRes, catRes, compRes] = await Promise.all([
          supabase.from('products').select('*').in('business_id', allBizIds),
          supabase.from('categories').select('id, name').in('business_id', allBizIds),
          supabase.from('companies').select('id, name').in('business_id', allBizIds)
        ]);
        for (const res of [prodRes, catRes, compRes]) {
          if ((res as any).error) throw (res as any).error;
        }

        const relationMaps = buildProductRelationMaps(prodRes.data || [], catRes.data || [], compRes.data || []);
        setProducts(dedupeProducts(attachProductRelations((prodRes.data || []) as any, relationMaps), activeBusiness.id).map((p: any) => ({
          id: p.id,
          name: p.name,
          category: p.categories?.name || 'আনক্যাটাগরি',
          company: p.companies?.name || 'আননোন',
          stock: Number(p.stock_quantity),
          _mergedIds: p._mergedIds || [p.id],
          purchasePrice: Number(p.purchase_price),
          value: Number(p.stock_quantity) * Number(p.purchase_price),
          image_url: p.image_url || ''
        })));
        setAllCategories(Array.from(new Set((catRes.data || []).map(c => c.name))));
        setAllCompanies(Array.from(new Set((compRes.data || []).map(c => c.name))));
      }
    } catch (error) {
      console.error("Stock fetch error:", error);
      setLoadError(true);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [isDemoMode, activeBusiness?.id]);

  useEffect(() => {
    if (!isScannerOpen) return;
    // fix round 8: html5-qrcode static import নয় — স্ক্যান খোলার
    // সময়ই dynamic import, যাতে পেজের মূল বান্ডল ভারী না হয়।
    let html5QrCode: any = null;
    let cancelled = false;
    (async () => {
      try {
        const { Html5Qrcode } = await import('html5-qrcode');
        if (cancelled) return;
        html5QrCode = new Html5Qrcode("reader");
        await html5QrCode.start(
          { facingMode: "environment" },
          { fps: 10, qrbox: { width: 250, height: 250 } },
          (decodedText: string) => {
            const scannedProduct = products.find(p => p.id.toString() === decodedText);
            if (scannedProduct) {
              handleOpenUpdate(scannedProduct);
            } else {
              showAppToast('এই বারকোডের কোনো পণ্য পাওয়া যায়নি।', 'error');
            }
            html5QrCode?.stop().catch(() => { /* বন্ধের এরর দেখানোর নয় */ });
            setIsScannerOpen(false);
          },
          () => { }
        );
        // start চলার মধ্যে মডাল বন্ধ হলে ক্যামেরা চালু রেখে দেওয়া নয়।
        if (cancelled && html5QrCode?.isScanning) {
          await html5QrCode.stop().catch(() => { /* বন্ধের এরর দেখানোর নয় */ });
        }
      } catch {
        if (!cancelled) setScannerError("ক্যামেরা চালু করা যাচ্ছে না। পারমিশন চেক করুন।");
      }
    })();
    return () => {
      cancelled = true;
      if (html5QrCode && html5QrCode.isScanning) {
        html5QrCode.stop().then(() => html5QrCode?.clear()).catch(console.error);
      }
    };
  }, [isScannerOpen, products]);

  const filteredData = useMemo(() => {
    return products.filter(item => {
      const matchSearch = item.name.toLowerCase().includes(searchQuery.toLowerCase());
      const matchCategory = selectedCategory === 'সব ক্যাটাগরি' || item.category === selectedCategory;
      const matchCompany = selectedCompany === 'সব কোম্পানি' || item.company === selectedCompany;
      return matchSearch && matchCategory && matchCompany;
    });
  }, [products, searchQuery, selectedCategory, selectedCompany]);

  const { page, setPage, totalPages, pagedItems: pagedData } = usePagination(filteredData, `${searchQuery}|${selectedCategory}|${selectedCompany}`);

  // ধাপ ৩: মোট সবসময় পুরো স্টকের (ডিপো স্টক পেজের মতোই) — সার্চ/ফিল্টারে
  // মোট বদলায় না; ফিল্টার করা অংশের মূল্য আলাদা লেবেলে দেখানো হয়।
  const totalStock = products.reduce((acc, curr) => acc + curr.stock, 0);
  const totalValue = stockValueOf(products.map((x: any) => ({ stock_quantity: x.stock, purchase_price: x.purchasePrice })), 'shop');
  const filteredValue = filteredData.reduce((acc, curr) => acc + curr.value, 0);
  const isFiltered = filteredData.length !== products.length;
  const negativeStock = hasNegativeStock(products.map((x: any) => ({ stock_quantity: x.stock })), 'shop');

  const handleOpenUpdate = (prod: any) => {
    setSelectedProduct(prod);
    setNewQty(prod.stock.toString());
    setIsUpdateModalOpen(true);
  };

  const handleUpdateStock = async () => {
    const qErr = qtyInputError(newQty, 'স্টক পরিমাণ');
    if (qErr) return showAppToast(qErr, 'error');
    
    setIsSaving(true);
    try {
      const qtyNum = Number(newQty);
      if (isDemoMode) {
        setProducts(products.map(p => 
          p.id === selectedProduct.id ? { ...p, stock: qtyNum, value: qtyNum * p.purchasePrice } : p
        ));
      } else {
        if (!activeBusiness?.id) throw new Error('ব্যবসা লোড হয়নি — স্টক আপডেট করা যাবে না।');
        const { error } = await supabase.from('products').update({ stock_quantity: qtyNum }).eq('id', selectedProduct.id);
        if (error) throw error;
        // ধাপ ২: ডুপ্লিকেট row থাকলে তার দোকান-স্টক শূন্য — মোট যেন
        // দুইবার না গোনা হয় (দেখানো মোটটাই canonical row-তে বসেছে)।
        const otherIds = (selectedProduct._mergedIds || []).filter((id: string) => id !== selectedProduct.id);
        if (otherIds.length) {
          const { error: dupErr } = await supabase.from('products').update({ stock_quantity: 0 }).in('id', otherIds);
          if (dupErr) {
            console.error('Stock duplicate zeroing error:', dupErr);
            showAppToast('স্টক আপডেট হয়েছে, কিন্তু ডুপ্লিকেট পণ্যের স্টক শূন্য করা যায়নি — মোট স্টক মিলিয়ে নিন।', 'error');
          }
        }
        fetchData();
      }
      setIsUpdateModalOpen(false);
    } catch (error: any) {
      showAppToast(friendlyErrorMessage(error, 'স্টক আপডেট করা যায়নি — আবার চেষ্টা করুন।'), 'error');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="h-[100dvh] bg-da-depotBg text-da-textDark font-serif flex flex-col overflow-hidden w-full relative">
      <PageHeader title="স্টকের হিসাব" onBack={onBack} right={<><button onClick={() => onNavigate('purchase_khata')} className="flex items-center gap-1 px-2.5 py-1.5 border border-white/30 rounded-lg text-xs font-bold bg-white/10 hover:bg-white/20 transition"><Clock size={14} /> স্টকের ইতিহাস</button></>} />

      <main className="flex-1 overflow-y-auto p-2.5 flex flex-col gap-3 pb-24">
        
        <div className="bg-gradient-to-r from-da-depotBlue to-da-depotBlue text-white p-3 rounded-xl shadow-md flex justify-between items-center shrink-0">
          <div className="flex-1 text-center border-r border-white/20">
            <p className="text-xs font-bold text-blue-100">মোট মজুদ</p>
            <p className="text-xl font-black mt-1">{isLoading ? '...' : toBangla(totalStock)}</p>
          </div>
          <div className="flex-1 text-center">
            <p className="text-xs font-bold text-blue-100">মজুদ মূল্য (ক্রয়মূল্যে)</p>
            <p className="text-xl font-black mt-1">{isLoading ? '...' : formatMoney(totalValue)} ৳</p>
            {isFiltered && <p className="text-[11px] font-bold text-blue-100 mt-0.5">ফিল্টার করা অংশ: {formatMoney(filteredValue)} ৳</p>}
            {negativeStock && <p className="text-[11px] font-bold text-red-200 mt-0.5">ঋণাত্মক স্টক আছে — স্টক মিলিয়ে নিন</p>}
          </div>
        </div>

        <div className="bg-white border border-gray-300 rounded-xl px-3 py-2 flex items-center gap-2 shadow-sm focus-within:border-da-depotBlue shrink-0">
          <Search size={18} className="text-gray-400" />
          <input type="text" placeholder="পণ্য খোঁজ করুন" value={searchQuery} onChange={e => setSearchQuery(e.target.value)} className="w-full outline-none text-sm bg-transparent" />
          <div className="h-4 w-[1px] bg-gray-300"></div>
          <button onClick={() => setIsScannerOpen(true)} className="text-gray-500 font-bold text-xs flex items-center gap-1 active:scale-90 transition">
            <ScanBarcode size={16} /> স্ক্যান
          </button>
        </div>

        <div className="flex gap-1.5 overflow-x-auto scrollbar-hide py-0.5 shrink-0">
          <button 
            onClick={() => setSelectedCategory('সব ক্যাটাগরি')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition border flex items-center gap-1 ${selectedCategory === 'সব ক্যাটাগরি' ? 'bg-da-depotBlue text-white border-da-depotBlue' : 'bg-white text-gray-600 border-gray-300'}`}
          >
            <Tag size={12}/> সব ক্যাটাগরি
          </button>
          {allCategories.map(cat => (
            <button 
              key={cat}
              onClick={() => setSelectedCategory(cat)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition border ${selectedCategory === cat ? 'bg-da-depotBlue text-white border-da-depotBlue' : 'bg-white text-gray-600 border-gray-300'}`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="flex gap-1.5 overflow-x-auto scrollbar-hide py-0.5 shrink-0">
          <button 
            onClick={() => setSelectedCompany('সব কোম্পানি')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition border flex items-center gap-1 ${selectedCompany === 'সব কোম্পানি' ? 'bg-da-depotBlue text-white border-da-depotBlue' : 'bg-white text-gray-600 border-gray-300'}`}
          >
            <Building2 size={12}/> সব কোম্পানি
          </button>
          {allCompanies.map(comp => (
            <button 
              key={comp}
              onClick={() => setSelectedCompany(comp)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition border ${selectedCompany === comp ? 'bg-da-depotBlue text-white border-da-depotBlue' : 'bg-white text-gray-600 border-gray-300'}`}
            >
              {comp}
            </button>
          ))}
        </div>

        <div className="flex flex-col gap-2 mt-1">
          {isLoading ? (
            <div className="flex justify-center items-center mt-10"><Loader2 className="animate-spin text-da-depotBlue" size={32}/></div>
          ) : loadError ? (
            <LoadErrorState onRetry={fetchData} />
          ) : filteredData.length === 0 ? (
            <EmptyState icon={<Package size={40} />} title="কোনো স্টক পাওয়া যায়নি" />
          ) : (
            <>
              {pagedData.map(item => (
              <div key={item.id} className="bg-gray-100 p-3 rounded-xl border border-gray-200 shadow-sm flex items-center justify-between cursor-pointer active:scale-[0.98] transition-transform" onClick={() => handleOpenUpdate(item)}>
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-12 h-12 bg-white rounded-lg flex items-center justify-center shrink-0 border border-gray-100 overflow-hidden">
                    {item.image_url ? (
                      <img src={item.image_url} alt={item.name} className="w-full h-full object-cover" />
                    ) : (
                      <Package size={24} className="text-amber-500" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-bold text-sm text-gray-800 truncate">{item.name}</h3>
                    <div className="flex flex-wrap gap-1 mt-1">
                      <span className="text-[11px] font-bold text-da-depotBlue bg-da-depotBg px-1.5 py-0.5 rounded border border-[#A5D6A7]">{labelBn(item.category)}</span>
                      <span className="text-[11px] font-bold text-da-depotBlue bg-da-depotBg px-1.5 py-0.5 rounded border border-da-cardBorder">{item.company}</span>
                    </div>
                    <p className="text-[11px] text-gray-500 font-bold mt-1">স্টক সংখ্যা: {toBangla(item.stock)}</p>
                  </div>
                </div>
                <div className="font-black text-sm text-gray-800 shrink-0">{toBangla(item.value)} ৳</div>
              </div>
            ))}
              <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
            </>
          )}
        </div>
      </main>

      <div className="fixed bottom-0 left-0 w-full bg-white border-t border-gray-200 p-2.5 z-50 flex gap-2">
        <button onClick={() => { if(filteredData.length > 0) handleOpenUpdate(filteredData[0]) }} className="flex-1 bg-white border border-da-depotBlue text-da-depotBlue py-2.5 rounded-xl font-bold shadow-sm active:scale-95 transition flex justify-center items-center gap-1">
          <Edit3 size={16}/> পণ্য সংখ্যা আপডেট
        </button>
        <button onClick={() => onNavigate('product_list')} className="flex-1 bg-da-depotBlue text-white py-2.5 rounded-xl font-bold shadow-md active:scale-95 transition flex justify-center items-center gap-1">
          <Plus size={16}/> প্রোডাক্ট যুক্ত করুন
        </button>
      </div>

      {/* আপডেট স্টক মডাল */}
      {isUpdateModalOpen && selectedProduct && (
        <div className="fixed inset-0 bg-black/50 z-[100] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-2xl w-full max-w-sm overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="bg-da-depotNavy p-4 flex justify-between items-center text-white">
              <h2 className="font-bold text-base">স্টক আপডেট করুন</h2>
              <button onClick={() => setIsUpdateModalOpen(false)} className="p-1 bg-white/10 rounded-full hover:bg-white/20"><X size={18}/></button>
            </div>
            <div className="p-4 flex flex-col gap-3">
              <div>
                <p className="text-sm font-bold text-gray-800">{selectedProduct.name}</p>
                <p className="text-xs text-gray-500">বর্তমান স্টক: {toBangla(selectedProduct.stock)}</p>
              </div>
              <div>
                <label className="text-xs font-bold text-gray-600 mb-1 block">নতুন স্টকের পরিমাণ</label>
                <input type="number" value={newQty} onChange={e => setNewQty(e.target.value)} className="w-full border border-gray-300 rounded-lg p-2.5 text-lg font-bold outline-none focus:border-da-depotBlue" />
              </div>
              <button onClick={() => { setIsUpdateModalOpen(false); setIsScannerOpen(true); }} className="w-full border border-gray-300 text-gray-700 bg-gray-50 py-2 rounded-lg font-bold text-sm flex items-center justify-center gap-2">
                <ScanBarcode size={18}/> বারকোড স্ক্যান করুন
              </button>
            </div>
            <div className="p-3 border-t bg-gray-50 flex gap-2">
              <button onClick={async () => {
                if (!window.confirm(`"${selectedProduct.name}" প্রোডাক্টটি রিসাইকেল বিনে যাবে — ফেরানো যাবে। মুছবেন?`)) return;
                try {
                  if (isDemoMode) demoDeleteProduct(String(selectedProduct.id));
                  else {
                    const { error } = await supabase.from('products')
                      .update({ deleted_at: new Date().toISOString() }).eq('id', selectedProduct.id).is('deleted_at', null);
                    if (error) throw error;
                  }
                  setIsUpdateModalOpen(false);
                  showAppToast('প্রোডাক্ট রিসাইকেল বিনে গেছে', 'success');
                  fetchData();
                } catch (e: any) { showAppToast(friendlyErrorMessage(e, 'ডিলিট করা যায়নি।'), 'error'); }
              }} className="flex items-center justify-center gap-1 border border-red-200 text-red-600 bg-red-50 px-3 py-2.5 rounded-lg font-bold active:scale-95 transition"><Trash2 size={14}/> ডিলিট</button>
              <button onClick={handleUpdateStock} disabled={isSaving} className="flex-1 bg-da-depotBlue text-white py-2.5 rounded-lg font-bold flex justify-center items-center">
                {isSaving ? <Loader2 size={18} className="animate-spin" /> : 'আপডেট করুন'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* স্ক্যানার মডাল */}
      {isScannerOpen && (
        <div className="fixed inset-0 bg-black/90 z-[100] flex flex-col items-center justify-center p-4 backdrop-blur-md">
          <div className="w-full max-w-sm flex flex-col items-center">
            <div className="w-full flex justify-between items-center text-white mb-4">
              <h2 className="font-bold text-lg">বারকোড স্ক্যানার</h2>
              <button onClick={() => setIsScannerOpen(false)} className="p-1.5 bg-white/20 rounded-full"><X size={20}/></button>
            </div>
            <div id="reader" className="w-full aspect-square max-w-[280px] bg-black rounded-3xl border-2 border-gray-700 overflow-hidden shadow-2xl relative">
              {scannerError && (
                <div className="absolute inset-0 flex items-center justify-center text-center p-4 bg-red-900/80 text-white z-20">
                  <p>{scannerError}</p>
                </div>
              )}
            </div>
            <p className="text-white/80 text-sm mt-6 text-center">বারকোডটি ফ্রেমের মধ্যে রাখুন</p>
          </div>
        </div>
      )}
    </div>
  );
}