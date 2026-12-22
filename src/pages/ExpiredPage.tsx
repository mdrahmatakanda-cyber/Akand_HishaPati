import { useState, useEffect, useCallback } from 'react';
import {
  Search, AlertTriangle, Trash2, Package, Clock,
  CheckCircle2, Plus, X, Loader2
} from 'lucide-react';
import { toBangla, qtyInputError, friendlyErrorMessage } from '../lib/utils';
import { showAppToast } from '../components/PremiumToast';
import { useAppContext } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { dedupeProducts, buildProductRelationMaps, attachProductRelations } from '../lib/db';
import { demoExpiredItems, demoProducts, demoForMode } from '../lib/demoData';
import { PageHeader } from '../components/ui';

interface Props { onBack: () => void; }

interface ExpiredItem {
  id: string;
  product_id: string | null;
  productName: string;
  batchNo: string;
  quantity: number;
  expiryDate: string;
  stockColumn: 'stock_quantity' | 'depot_stock_quantity';
  fromProduct?: boolean;
}

const SQL_HINT = 'ডাটাবেসে expired_items টেবিল এখনো তৈরি হয়নি — supabase/migrations/2026-12-18-01-step1-safety.sql চালানোর পর আবার চেষ্টা করুন।';

export default function ExpiredPage({ onBack }: Props) {
  const { isDemoMode } = useAppContext();
  const { activeBusiness } = useAuth();
  const allBizIds = activeBusiness?.id ? [activeBusiness.id] : []; // fix16: শপ/ডিপো সম্পূর্ণ আলাদা — শুধু সক্রিয় ব্যবসা
  const isDepot = isDemoMode
    ? (() => { try { return localStorage.getItem('appMode') === 'depot'; } catch { return false; } })()
    : activeBusiness?.type === 'depot';
  const stockColumn = isDepot ? 'depot_stock_quantity' : 'stock_quantity';

  const [items, setItems] = useState<ExpiredItem[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [isDisposeModalOpen, setIsDisposeModalOpen] = useState(false);
  const [selectedItem, setSelectedItem] = useState<ExpiredItem | null>(null);
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [form, setForm] = useState({ productId: '', productName: '', batchNo: '', quantity: '', expiryDate: '' });

  const load = useCallback(async () => {
    setIsLoading(true); setLoadError('');
    try {
      if (isDemoMode) {
        // fix16: মেয়াদোত্তীর্ণও মোড অনুযায়ী — stock_column মিলিয়ে।
        setItems(demoForMode(demoExpiredItems, isDepot)
          .filter((d: any) => (d.stock_column || stockColumn) === stockColumn)
          .map((d: any) => ({
            id: d.id, product_id: d.product_id, productName: d.product_name, batchNo: d.batch_no || '',
            quantity: d.quantity, expiryDate: d.expiry_date || '', stockColumn: d.stock_column,
          })));
        setProducts(demoForMode(demoProducts, isDepot).map((pr: any) => ({
          id: String(pr.id), name: pr.name,
          stock_quantity: pr.is_depot ? 0 : pr.stock,
          depot_stock_quantity: pr.is_depot ? pr.stock : 0,
        })));
        return;
      }
      if (!activeBusiness?.id) { setLoadError('ব্যবসা লোড হয়নি — আবার লগইন করে চেষ্টা করুন।'); return; }
      const today = new Date().toISOString().split('T')[0];
      // embed join নয় — plain product + category/company আইডি-ম্যাপ;
      // products query ব্যর্থ হলেও নীরব খালি নয়, loadError।
      const [expRes, prodRes, catRes, compRes] = await Promise.all([
        supabase.from('expired_items').select('*').eq('business_id', activeBusiness.id).eq('stock_column', stockColumn).eq('status', 'pending').is('deleted_at', null).order('expiry_date'),
        supabase.from('products').select('*').in('business_id', allBizIds).order('name'),
        supabase.from('categories').select('id, name').in('business_id', allBizIds),
        supabase.from('companies').select('id, name').in('business_id', allBizIds),
      ]);
      if (expRes.error) throw expRes.error;
      if (prodRes.error) throw prodRes.error;
      if (catRes.error) throw catRes.error;
      if (compRes.error) throw compRes.error;
      const rows: ExpiredItem[] = (expRes.data || []).map((r: any) => ({
        id: r.id, product_id: r.product_id, productName: r.product_name, batchNo: r.batch_no || '',
        quantity: Number(r.quantity || 0), expiryDate: r.expiry_date || '',
        stockColumn: r.stock_column === 'depot_stock_quantity' ? 'depot_stock_quantity' : 'stock_quantity',
      }));
      const relationMaps = buildProductRelationMaps(prodRes.data || [], catRes.data || [], compRes.data || []);
      const prods = dedupeProducts(attachProductRelations((prodRes.data || []) as any, relationMaps), activeBusiness.id);
      setProducts(prods);
      // আসল প্রোডাক্টে মেয়াদ (expiry_date) থাকলে মেয়াদ শেষ ও স্টক থাকা
      // পণ্যও এখানে আসে — আলাদা রেকর্ড না থাকলে।
      const recordedProductIds = new Set(rows.map(r => r.product_id).filter(Boolean));
      prods.forEach((p: any) => {
        const stock = Number(p[stockColumn] || 0);
        if (p.expiry_date && p.expiry_date <= today && stock > 0 && !recordedProductIds.has(p.id)) {
          rows.push({
            id: `product-${p.id}`, product_id: p.id, productName: p.name, batchNo: p.batch_no || '',
            quantity: stock, expiryDate: p.expiry_date, stockColumn, fromProduct: true,
          });
        }
      });
      setItems(rows.sort((a, b) => (a.expiryDate || '').localeCompare(b.expiryDate || '')));
    } catch (err: any) {
      const msg = String(err?.message || err);
      console.error('Expired items fetch error:', err);
      setLoadError(/expired_items|relation|does not exist|schema cache/i.test(msg)
        ? SQL_HINT
        : friendlyErrorMessage(err, 'মেয়াদোত্তীর্ণ পণ্যের তথ্য লোড করা যায়নি — আবার চেষ্টা করুন।'));
    } finally { setIsLoading(false); }
  }, [isDemoMode, activeBusiness?.id, stockColumn]);

  useEffect(() => { load(); }, [load]);

  const handleAdd = async () => {
    const prod = products.find(p => String(p.id) === form.productId);
    const name = prod?.name || form.productName.trim();
    if (!name) return showAppToast('পণ্য সিলেক্ট করুন বা নাম লিখুন', 'error');
    const qErr = qtyInputError(form.quantity);
    if (qErr) return showAppToast(qErr, 'error');
    const qty = Number(form.quantity);
    if (!qty || qty <= 0) return showAppToast('পরিমাণ দিন', 'error');
    if (prod && qty > Number(prod[stockColumn] || 0)) {
      return showAppToast(`${name}: স্টকে আছে ${toBangla(Number(prod[stockColumn] || 0))}টি — তার বেশি মেয়াদোত্তীর্ণ ধরা যাবে না`, 'error');
    }
    setIsSaving(true);
    try {
      if (isDemoMode) {
        const row = { id: Date.now().toString(), is_depot: isDepot, product_id: prod?.id || null, product_name: name, batch_no: form.batchNo, quantity: qty, expiry_date: form.expiryDate, stock_column: stockColumn };
        demoExpiredItems.unshift(row as any);
        setItems(prev => [{ id: row.id, product_id: row.product_id, productName: name, batchNo: form.batchNo, quantity: qty, expiryDate: form.expiryDate, stockColumn }, ...prev]);
      } else {
        if (!activeBusiness?.id) throw new Error('ব্যবসা লোড হয়নি — সেভ করা যাবে না।');
        const { error } = await supabase.from('expired_items').insert([{
          business_id: activeBusiness.id, product_id: prod?.id || null, product_name: name,
          batch_no: form.batchNo || null, quantity: qty, expiry_date: form.expiryDate || null,
          stock_column: stockColumn, status: 'pending',
        }]);
        if (error) throw error;
        await load();
      }
      showAppToast(isDemoMode ? 'মেয়াদোত্তীর্ণ রেকর্ড যোগ হয়েছে (ডেমো)!' : 'মেয়াদোত্তীর্ণ রেকর্ড যোগ হয়েছে!', 'success');
      setIsAddOpen(false);
      setForm({ productId: '', productName: '', batchNo: '', quantity: '', expiryDate: '' });
    } catch (err: any) {
      showAppToast(/expired_items|relation|schema cache/i.test(String(err?.message)) ? SQL_HINT : friendlyErrorMessage(err, 'রেকর্ড সেভ করা যায়নি — আবার চেষ্টা করুন।'), 'error');
    } finally { setIsSaving(false); }
  };

  const handleDispose = async () => {
    if (!selectedItem) return;
    setIsSaving(true);
    try {
      if (isDemoMode) {
        setItems(prev => prev.filter(i => i.id !== selectedItem.id));
      } else {
        if (!activeBusiness?.id) throw new Error('ব্যবসা লোড হয়নি — ডিসপোজ করা যাবে না।');
        // স্টক সমন্বয়: তাজা স্টক পড়ে যাচাই, তারপর কমানো। মাঝপথে ফেল
        // করলে স্টক আগের মানে ফেরত।
        let prevStock: number | null = null;
        if (selectedItem.product_id) {
          const { data: prod, error: pErr } = await supabase.from('products')
            .select(`id, ${selectedItem.stockColumn}`).eq('id', selectedItem.product_id).single();
          if (pErr) throw pErr;
          prevStock = Number((prod as any)?.[selectedItem.stockColumn] || 0);
          if (selectedItem.quantity > prevStock) {
            throw new Error(`স্টকে এখন ${toBangla(prevStock)}টি আছে — ${toBangla(selectedItem.quantity)}টি ডিসপোজ করা যাবে না। রেকর্ডটি মিলিয়ে নিন।`);
          }
          const { error: updErr } = await supabase.from('products')
            .update({ [selectedItem.stockColumn]: prevStock - selectedItem.quantity })
            .eq('id', selectedItem.product_id);
          if (updErr) throw updErr;
        }
        try {
          if (selectedItem.fromProduct) {
            const { error } = await supabase.from('expired_items').insert([{
              business_id: activeBusiness.id, product_id: selectedItem.product_id,
              product_name: selectedItem.productName, batch_no: selectedItem.batchNo || null,
              quantity: selectedItem.quantity, expiry_date: selectedItem.expiryDate || null,
              stock_column: selectedItem.stockColumn, status: 'disposed',
              disposed_at: new Date().toISOString(),
            }]);
            if (error) throw error;
          } else {
            const { error } = await supabase.from('expired_items')
              .update({ status: 'disposed', disposed_at: new Date().toISOString() })
              .eq('id', selectedItem.id).eq('business_id', activeBusiness.id);
            if (error) throw error;
          }
        } catch (stepErr) {
          if (selectedItem.product_id && prevStock !== null) {
            await supabase.from('products').update({ [selectedItem.stockColumn]: prevStock }).eq('id', selectedItem.product_id);
          }
          throw stepErr;
        }
        await load();
      }
      setIsDisposeModalOpen(false);
      showAppToast(isDemoMode ? 'পণ্যটি ডিসপোজ করা হয়েছে (ডেমো)!' : 'পণ্যটি ডিসপোজ করা হয়েছে — স্টক থেকে বাদ গেছে!', 'success');
    } catch (err: any) {
      showAppToast(friendlyErrorMessage(err, 'ডিসপোজ করা যায়নি — আবার চেষ্টা করুন।'), 'error');
    } finally { setIsSaving(false); }
  };

  // রেকর্ড ডিলিট (safe delete → রিসাইকেল বিন, স্টকে বদল নয়) —
  // কার্ডে আলাদা বোতাম নয়, ডিসপোজ মোডালের ভিতরে থাকে।
  const handleDeleteRecord = async (item: ExpiredItem) => {
    // fix22 (২৫): প্রোডাক্টের মেয়াদ থেকে আসা রেকর্ডের আলাদা সারি নেই —
    // মোছা মানে প্রোডাক্টের মেয়াদের তারিখ সরানো (স্টকে বদল নয়)।
    if (item.fromProduct) {
      if (!window.confirm('এই রেকর্ড প্রোডাক্টের মেয়াদের তারিখ থেকে এসেছে। মুছলে প্রোডাক্টের মেয়াদের তারিখ সরিয়ে দেওয়া হবে — স্টকে কোনো বদল হবে না। মুছবেন?')) return;
      try {
        if (isDemoMode) {
          const prod: any = demoProducts.find((d: any) => String(d.id) === String(item.product_id));
          if (prod) prod.expiry_date = null;
          setItems(prev => prev.filter(i => i.id !== item.id));
        } else {
          const { error } = await supabase.from('products').update({ expiry_date: null }).eq('id', item.product_id);
          if (error) throw error;
          await load();
        }
        showAppToast('মেয়াদের তারিখ সরানো হয়েছে', 'success');
        setIsDisposeModalOpen(false);
        setSelectedItem(null);
      } catch (e: any) { showAppToast(friendlyErrorMessage(e, 'মোছা যায়নি — আবার চেষ্টা করুন।'), 'error'); }
      return;
    }
    if (!window.confirm('এই রেকর্ড রিসাইকেল বিনে যাবে — স্টকে কোনো বদল হবে না। ডিলিট করবেন?')) return;
    try {
      if (isDemoMode) { const i = demoExpiredItems.findIndex((d: any) => String(d.id) === String(item.id)); if (i >= 0) demoExpiredItems.splice(i, 1); }
      else { const { error } = await supabase.from('expired_items').update({ deleted_at: new Date().toISOString() }).eq('id', item.id).is('deleted_at', null); if (error) throw error; }
      showAppToast('রেকর্ড রিসাইকেল বিনে সরানো হয়েছে', 'success');
      setIsDisposeModalOpen(false);
      setSelectedItem(null);
      load();
    } catch (e: any) { showAppToast('ডিলিট হয়নি — সর্বশেষ SQL (১১) চালানো হয়েছে কিনা দেখুন।', 'error'); }
  };

  const filteredItems = items.filter(item =>
    item.productName.includes(searchQuery) || item.batchNo.includes(searchQuery));
  // সতর্ক ব্যানার শুধু সত্যিই মেয়াদোত্তীর্ণ বা আসন্ন (৩০ দিনের মধ্যে)
  // রেকর্ড থাকলে — ০ রেকর্ডে লাল সতর্কতা নয়।
  const todayStr = new Date().toISOString().split('T')[0];
  const soonStr = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
  const expiredItems = items.filter(i => !i.expiryDate || i.expiryDate <= todayStr);
  const upcomingItems = items.filter(i => i.expiryDate && i.expiryDate > todayStr && i.expiryDate <= soonStr);
  const showWarning = !isLoading && !loadError && (expiredItems.length > 0 || upcomingItems.length > 0);

  return (
    <div className="h-[100dvh] bg-da-depotBg text-da-textDark font-serif flex flex-col overflow-hidden w-full relative">
      <PageHeader title="মেয়াদ উত্তীর্ণ পণ্য" onBack={onBack} onHelp={() => showAppToast('মেয়াদ শেষ পণ্যের রেকর্ড যোগ করুন; ডিসপোজ করলে স্টক থেকে বাদ যাবে।', 'success')} />

      <main className="flex-1 overflow-y-auto p-3 flex flex-col gap-3 pb-24 max-w-3xl w-full mx-auto">
        {showWarning && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-3 shadow-sm flex items-center gap-3 shrink-0">
          <div className="w-10 h-10 bg-red-100 rounded-full flex items-center justify-center text-red-600 shrink-0">
            <AlertTriangle size={20} />
          </div>
          <div>
            <h3 className="font-bold text-red-700 text-sm">সতর্কতা!</h3>
            <p className="text-xs text-red-600 font-medium mt-0.5">
              {expiredItems.length > 0 && <>মোট {toBangla(expiredItems.reduce((a, i) => a + i.quantity, 0))}টি পণ্যের মেয়াদ শেষ হয়ে গেছে ({toBangla(expiredItems.length)}টি রেকর্ড)।</>}
              {upcomingItems.length > 0 && <> {toBangla(upcomingItems.length)}টি রেকর্ডের মেয়াদ ৩০ দিনের মধ্যে শেষ হবে।</>}
            </p>
          </div>
        </div>
        )}

        <div className="flex gap-2 shrink-0">
          <div className="flex-1 bg-white border border-gray-300 rounded-xl px-3 py-2 flex items-center gap-2 shadow-sm">
            <Search size={18} className="text-gray-400" />
            <input type="text" placeholder="পণ্য বা ব্যাচ নম্বর খুঁজুন..." value={searchQuery} onChange={e => setSearchQuery(e.target.value)} className="w-full outline-none text-sm bg-transparent" />
          </div>
          <button onClick={() => setIsAddOpen(true)} className="bg-da-depotBlue text-white px-3 rounded-xl font-bold text-sm shadow-md flex items-center gap-1 active:scale-95 transition shrink-0">
            <Plus size={16} /> রেকর্ড
          </button>
        </div>

        {isLoading ? (
          <div className="flex justify-center mt-10"><Loader2 className="animate-spin text-da-depotBlue" size={32} /></div>
        ) : loadError ? (
          <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl p-4 text-sm font-bold text-center">
            <p>{loadError}</p>
            <button onClick={load} className="mt-3 bg-da-depotBlue text-white text-xs font-bold px-4 py-2 rounded-lg active:scale-95 transition">আবার চেষ্টা করুন</button>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="border-2 border-dashed border-gray-300 rounded-xl p-10 flex flex-col items-center justify-center text-center mt-2 bg-white/50">
            <CheckCircle2 size={40} className="text-green-400 mb-3" />
            <h3 className="font-bold text-gray-700 text-base">কোনো মেয়াদ উত্তীর্ণ পণ্য নেই</h3>
            <p className="text-xs text-gray-500 mt-1">মেয়াদ শেষ হলে উপরের “রেকর্ড” বোতামে যোগ করুন।</p>
          </div>
        ) : (
          <div className="flex flex-col gap-2 lg:grid lg:grid-cols-2 xl:grid-cols-3 lg:items-start">
            {filteredItems.map(item => (
              <div key={item.id} className="bg-white border border-gray-200 rounded-xl p-3 shadow-sm">
                <div className="flex justify-between items-start gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-8 h-8 bg-amber-50 rounded-lg flex items-center justify-center text-amber-600 shrink-0"><Package size={16} /></div>
                    <div className="min-w-0">
                      <h3 className="font-bold text-sm text-gray-800 truncate">{item.productName}</h3>
                      <p className="text-[11px] text-gray-500 font-bold mt-0.5">ব্যাচ: {item.batchNo || '—'}{item.fromProduct ? ' | প্রোডাক্টের মেয়াদ থেকে' : ''}</p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-black text-sm text-gray-800">{toBangla(item.quantity)} পিস</p>
                    <p className="text-[11px] font-bold text-red-500 flex items-center justify-end gap-1 mt-0.5"><Clock size={10} /> {item.expiryDate ? toBangla(item.expiryDate) : 'তারিখ নেই'}</p>
                  </div>
                </div>
                <div className="flex justify-end gap-2 mt-2 pt-2 border-t border-gray-100">
                  <button onClick={() => { setSelectedItem(item); setIsDisposeModalOpen(true); }}
                    className="bg-red-50 text-red-600 border border-red-200 px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 active:scale-95 transition">
                    <Trash2 size={12} /> ডিসপোজ করুন
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>

      {isAddOpen && (
        <div className="fixed inset-0 bg-black/50 z-[100] flex justify-center items-end sm:items-center backdrop-blur-sm">
          <div className="bg-white w-full sm:max-w-md lg:max-w-2xl sm:rounded-2xl rounded-t-2xl overflow-hidden flex flex-col shadow-2xl">
            <div className="bg-gray-50 p-4 flex justify-between items-center border-b shrink-0">
              <h2 className="font-bold text-base text-gray-800">মেয়াদোত্তীর্ণ রেকর্ড যোগ করুন</h2>
              <button onClick={() => setIsAddOpen(false)} className="p-1 bg-gray-200 rounded-full"><X size={18} /></button>
            </div>
            <div className="p-4 flex flex-col gap-3 overflow-y-auto">
              <div>
                <label className="text-xs font-bold text-gray-700 mb-1 block">পণ্য (তালিকা থেকে)</label>
                <select value={form.productId} onChange={e => setForm({ ...form, productId: e.target.value })} className="w-full border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue bg-white">
                  <option value="">-- পণ্য সিলেক্ট করুন --</option>
                  {products.map(p => <option key={p.id} value={p.id}>{p.name} (স্টক {toBangla(Number(p[stockColumn] || 0))})</option>)}
                </select>
              </div>
              {!form.productId && (
                <div>
                  <label className="text-xs font-bold text-gray-700 mb-1 block">অথবা পণ্যের নাম</label>
                  <input type="text" value={form.productName} onChange={e => setForm({ ...form, productName: e.target.value })} className="w-full border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" />
                </div>
              )}
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                <div>
                  <label className="text-xs font-bold text-gray-700 mb-1 block">পরিমাণ <span className="text-red-500">*</span></label>
                  <input type="number" min="1" step="1" value={form.quantity} onChange={e => setForm({ ...form, quantity: e.target.value })} className="w-full border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" />
                </div>
                <div>
                  <label className="text-xs font-bold text-gray-700 mb-1 block">ব্যাচ নম্বর</label>
                  <input type="text" value={form.batchNo} onChange={e => setForm({ ...form, batchNo: e.target.value })} className="w-full border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" />
                </div>
              </div>
              <div>
                <label className="text-xs font-bold text-gray-700 mb-1 block">মেয়াদ শেষের তারিখ</label>
                <input type="date" lang="bn-BD" value={form.expiryDate} onChange={e => setForm({ ...form, expiryDate: e.target.value })} className="w-full border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" />
              </div>
            </div>
            <div className="p-3 bg-gray-50 border-t flex gap-2 shrink-0">
              <button onClick={() => setIsAddOpen(false)} className="flex-1 bg-white border border-gray-300 text-gray-700 py-2.5 rounded-xl font-bold shadow-sm">বাতিল</button>
              <button onClick={handleAdd} disabled={isSaving} className="flex-1 bg-da-depotBlue text-white py-2.5 rounded-xl font-bold shadow-md flex justify-center">{isSaving ? <Loader2 size={16} className="animate-spin" /> : 'সেভ করুন'}</button>
            </div>
          </div>
        </div>
      )}

      {isDisposeModalOpen && selectedItem && (
        <div className="fixed inset-0 bg-black/50 z-[100] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white w-full max-w-xs rounded-2xl overflow-hidden flex flex-col shadow-2xl">
            <div className="p-5 flex flex-col items-center text-center">
              <div className="w-14 h-14 bg-red-100 rounded-full flex items-center justify-center text-red-600 mb-3"><Trash2 size={28} /></div>
              <h2 className="font-bold text-lg text-red-600">ডিসপোজ করবেন?</h2>
              <p className="text-xs text-gray-600 mt-1"><strong>{selectedItem.productName}</strong> ({toBangla(selectedItem.quantity)} পিস) স্টক থেকে বাদ যাবে।</p>
              <p className="text-[11px] text-gray-500 font-bold mt-1">ব্যাচ: {selectedItem.batchNo || '—'} | মেয়াদ: {selectedItem.expiryDate ? toBangla(selectedItem.expiryDate) : 'তারিখ নেই'}</p>
              <button onClick={() => handleDeleteRecord(selectedItem)} disabled={isSaving} className="mt-3 bg-white text-red-600 border border-red-200 px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 active:scale-95 transition disabled:opacity-50">
                <Trash2 size={12} /> {selectedItem.fromProduct ? 'শুধু মেয়াদের তারিখ সরান (স্টকে বদল হবে না)' : 'শুধু রেকর্ড মুছুন (স্টকে বদল হবে না)'}
              </button>
            </div>
            <div className="p-3 border-t bg-gray-50 flex gap-2">
              <button onClick={() => setIsDisposeModalOpen(false)} className="flex-1 bg-white border border-gray-300 text-gray-700 py-2 rounded-xl font-bold shadow-sm text-sm">বাতিল</button>
              <button onClick={handleDispose} disabled={isSaving} className="flex-1 bg-red-500 text-white py-2 rounded-xl font-bold shadow-md text-sm flex justify-center">{isSaving ? <Loader2 size={16} className="animate-spin" /> : 'হ্যাঁ, ডিসপোজ'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
