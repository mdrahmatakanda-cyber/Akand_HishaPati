import { useState, useEffect, useCallback } from 'react';
import { 
  Search, Plus, ShieldCheck, 
  Clock, CheckCircle2, AlertTriangle, X, Phone, 
  User, Calendar, ChevronDown, Edit3, Trash2, Loader2
} from 'lucide-react';
import { toBangla } from '../lib/utils';
import { useAppContext } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { demoWarrantyRecords, demoForMode } from '../lib/demoData';
import { showAppToast } from '../components/PremiumToast';
import { PageHeader } from '../components/ui';

interface Props {
  onBack: () => void;
}

interface WarrantyItem {
  id: string;
  productName: string;
  customerName: string;
  phone: string;
  purchaseDate: string;
  expiryDate: string;
  status: 'Active' | 'Expired';
}


export default function WarrantyPage({ onBack }: Props) {
  const { isDemoMode } = useAppContext();
  const { activeBusiness } = useAuth();
  const isDepotBiz = isDemoMode
    ? (() => { try { return localStorage.getItem('appMode') === 'depot'; } catch { return false; } })()
    : activeBusiness?.type === 'depot';
  const [items, setItems] = useState<WarrantyItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [editingItem, setEditingItem] = useState<WarrantyItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<WarrantyItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true); setLoadError('');
    try {
      const mapRow = (r: any): WarrantyItem => ({
        id: String(r.id), productName: r.product_name, customerName: r.customer_name,
        phone: r.phone || '', purchaseDate: r.purchase_date, expiryDate: r.expiry_date,
        status: new Date(r.expiry_date) >= new Date(new Date().toISOString().split('T')[0]) ? 'Active' : 'Expired',
      });
      if (isDemoMode) { setItems(demoForMode(demoWarrantyRecords, isDepotBiz).map(mapRow)); return; }
      if (!activeBusiness?.id) { setLoadError('ব্যবসা লোড হয়নি — আবার লগইন করে চেষ্টা করুন।'); return; }
      const { data, error } = await supabase.from('warranty_records').select('*')
        .eq('business_id', activeBusiness.id).order('expiry_date', { ascending: true });
      if (error) throw error;
      setItems((data || []).filter((r: any) => !r.deleted_at).map(mapRow));
    } catch (err: any) {
      const msg = String(err?.message || err);
      setLoadError(/warranty_records|relation|schema cache/i.test(msg)
        ? 'ডাটাবেসে warranty_records টেবিল এখনো তৈরি হয়নি — supabase/migrations/2026-12-18-01-step1-safety.sql চালানোর পর আবার চেষ্টা করুন।'
        : 'ডাটা লোড করতে সমস্যা: ' + msg);
    } finally { setIsLoading(false); }
  }, [isDemoMode, activeBusiness?.id]);

  useEffect(() => { load(); }, [load]);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterStatus, setFilterStatus] = useState('All');
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);

  // ফর্ম স্টেট
  const [form, setForm] = useState({ productName: '', customerName: '', phone: '', purchaseDate: '', months: '12' });

  const openAdd = () => {
    setEditingItem(null);
    setForm({ productName: '', customerName: '', phone: '', purchaseDate: '', months: '12' });
    setIsAddModalOpen(true);
  };
  const openEdit = (item: WarrantyItem) => {
    const p = new Date(item.purchaseDate); const e = new Date(item.expiryDate);
    const diff = Math.max(1, (e.getFullYear() - p.getFullYear()) * 12 + (e.getMonth() - p.getMonth()));
    setEditingItem(item);
    setForm({ productName: item.productName, customerName: item.customerName, phone: item.phone, purchaseDate: item.purchaseDate, months: String(diff) });
    setIsAddModalOpen(true);
  };

  const handleSave = async () => {
    if (!form.productName || !form.customerName || !form.purchaseDate) return showAppToast('প্রয়োজনীয় ঘরগুলো পূরণ করুন', 'error');
    const pDate = new Date(form.purchaseDate);
    const eDate = new Date(pDate);
    eDate.setMonth(eDate.getMonth() + Number(form.months));
    const expiryDate = eDate.toISOString().split('T')[0];
    setIsSaving(true);
    try {
      if (isDemoMode) {
        const row: WarrantyItem = {
          id: editingItem ? editingItem.id : Date.now().toString(), productName: form.productName, customerName: form.customerName,
          phone: form.phone, purchaseDate: form.purchaseDate, expiryDate,
          status: eDate >= new Date(new Date().toISOString().split('T')[0]) ? 'Active' : 'Expired',
        };
        const storeRow: any = { id: row.id, is_depot: isDepotBiz, product_name: row.productName, customer_name: row.customerName, phone: row.phone, purchase_date: row.purchaseDate, expiry_date: row.expiryDate };
        const idx = demoWarrantyRecords.findIndex((x: any) => String(x.id) === String(row.id));
        if (idx >= 0) demoWarrantyRecords[idx] = { ...demoWarrantyRecords[idx], ...storeRow };
        else demoWarrantyRecords.unshift(storeRow);
        setItems(prev => editingItem ? prev.map(x => x.id === editingItem.id ? row : x) : [row, ...prev]);
      } else {
        if (!activeBusiness?.id) throw new Error('ব্যবসা লোড হয়নি — সেভ করা যাবে না।');
        const payload = {
          product_name: form.productName,
          customer_name: form.customerName, phone: form.phone || null,
          purchase_date: form.purchaseDate, expiry_date: expiryDate,
        };
        const { data, error } = editingItem
          ? await supabase.from('warranty_records').update(payload).eq('id', editingItem.id).select('id')
          : await supabase.from('warranty_records').insert([{ business_id: activeBusiness.id, ...payload }]).select('id');
        if (error) throw error;
        if (!data || data.length === 0) throw new Error('সেভ হয়নি — রেকর্ড পাওয়া যায়নি বা অনুমতি নেই।');
        await load();
      }
      showAppToast(editingItem ? 'ওয়ারেন্টি এডিট সেভ হয়েছে!' : (isDemoMode ? 'ওয়ারেন্টি যোগ হয়েছে (ডেমো)!' : 'ওয়ারেন্টি যোগ হয়েছে!'), 'success');
      setIsAddModalOpen(false); setEditingItem(null);
      setForm({ productName: '', customerName: '', phone: '', purchaseDate: '', months: '12' });
    } catch (err: any) {
      showAppToast('সেভ করতে সমস্যা: ' + (/warranty_records|relation|schema cache/i.test(String(err?.message))
        ? 'warranty_records টেবিল এখনো তৈরি হয়নি — 2026-12-18-01-step1-safety.sql চালান।' : err.message), 'error');
    } finally { setIsSaving(false); }
  };

  // মুছা: soft-delete (deleted_at); কলাম এখনো না থাকলে (SQL চলেনি)
  // স্থায়ী মুছা — টেস্ট এন্ট্রি আটকে থাকবে না, বার্তায় স্পষ্ট বলা হয়।
  const handleDelete = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setIsDeleting(true);
    try {
      let soft = true;
      if (isDemoMode) {
        const idx = demoWarrantyRecords.findIndex((x: any) => String(x.id) === String(target.id));
        if (idx >= 0) demoWarrantyRecords.splice(idx, 1);
        setItems(prev => prev.filter(x => x.id !== target.id));
      } else {
        if (!activeBusiness?.id) throw new Error('ব্যবসা লোড হয়নি — মোছা যাবে না।');
        const { data, error } = await supabase.from('warranty_records')
          .update({ deleted_at: new Date().toISOString() }).eq('id', target.id).select('id');
        if (!error && (!data || data.length === 0)) throw new Error('রেকর্ডটি মোছা যায়নি — হয় আগেই মোছা, নয় অনুমতি নেই।');
        if (error) {
          if (/deleted_at/.test(String(error.message || '')) || error.code === 'PGRST204' || error.code === '42703') {
            throw new Error('রিসাইকেল বিনের ব্যবস্থা এখনো চালু হয়নি — SQL ১১ চালান, তারপর ডিলিট হবে। স্থায়ীভাবে মোছা হয়নি।');
          } else throw error;
        }
        setItems(prev => prev.filter(x => x.id !== target.id));
      }
      setDeleteTarget(null);
      setIsAddModalOpen(false); setEditingItem(null);
      showAppToast(soft ? `"${target.productName}" মুছে ফেলা হয়েছে — তালিকা থেকে সরে গেছে।` : `"${target.productName}" রিসাইকেল বিনে গেছে।`, 'success');
    } catch (err: any) {
      showAppToast('মুছতে সমস্যা: ' + err.message, 'error');
    } finally { setIsDeleting(false); }
  };

  const filteredItems = items.filter(item => {
    const matchSearch = item.productName.includes(searchQuery) || item.customerName.includes(searchQuery) || item.phone.includes(searchQuery);
    const matchStatus = filterStatus === 'All' || item.status === filterStatus;
    return matchSearch && matchStatus;
  });

  const activeCount = items.filter(i => i.status === 'Active').length;
  const expiredCount = items.filter(i => i.status === 'Expired').length;

  return (
    <div className="h-[100dvh] bg-da-depotBg text-da-textDark font-serif flex flex-col overflow-hidden w-full relative">
      {/* হেডার */}
      <PageHeader title="ওয়ারেন্টি ট্র্যাকিং" onBack={onBack} onHelp={() => showAppToast('ওয়ারেন্টির মেয়াদ এখানে ট্র্যাক করুন — মেয়াদ শেষ হলে লাল দেখাবে।', 'success')} />

      <main className="flex-1 overflow-y-auto p-3 flex flex-col gap-3 pb-24 max-w-3xl w-full mx-auto">
        
        {/* সামারি কার্ড */}
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-2 shrink-0">
          <div className="bg-white border border-gray-200 rounded-xl p-2.5 shadow-sm flex items-center gap-2">
            <div className="w-8 h-8 rounded-full bg-green-100 flex items-center justify-center text-green-600"><CheckCircle2 size={16}/></div>
            <div>
              <p className="text-[11px] text-gray-500 font-bold">অ্যাক্টিভ</p>
              <p className="font-black text-sm text-gray-800">{toBangla(activeCount)} টি</p>
            </div>
          </div>
          <div className="bg-white border border-gray-200 rounded-xl p-2.5 shadow-sm flex items-center gap-2">
            <div className="w-8 h-8 rounded-full bg-red-100 flex items-center justify-center text-red-600"><AlertTriangle size={16}/></div>
            <div>
              <p className="text-[11px] text-gray-500 font-bold">এক্সপায়ার্ড</p>
              <p className="font-black text-sm text-gray-800">{toBangla(expiredCount)} টি</p>
            </div>
          </div>
        </div>

        {/* সার্চ ও ফিল্টার */}
        <div className="flex gap-2 shrink-0 mt-1">
          <div className="flex-1 bg-white border border-gray-300 rounded-xl px-3 py-2 flex items-center gap-2 shadow-sm">
            <Search size={18} className="text-gray-400" />
            <input type="text" placeholder="পণ্য বা কাস্টমার খুঁজুন..." value={searchQuery} onChange={e => setSearchQuery(e.target.value)} className="w-full outline-none text-sm bg-transparent" />
          </div>
          <div className="relative w-24">
            <select value={filterStatus} onChange={e => setFilterStatus(e.target.value)} className="w-full h-full bg-white border border-gray-300 rounded-xl px-2 text-xs font-bold text-gray-700 outline-none appearance-none shadow-sm">
              <option value="All">সব</option>
              <option value="Active">অ্যাক্টিভ</option>
              <option value="Expired">এক্সপায়ার্ড</option>
            </select>
            <ChevronDown size={14} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-500 pointer-events-none"/>
          </div>
        </div>

        {/* লিস্ট */}
        <div className="flex flex-col gap-2 mt-1">
          {isLoading ? (<div className="text-center text-gray-500 mt-10 text-sm font-bold">লোড হচ্ছে...</div>) : loadError ? (<div className="bg-red-50 border border-red-200 text-red-700 rounded-xl p-4 text-sm font-bold">{loadError}</div>) : filteredItems.length === 0 ? (
            <div className="text-center text-gray-500 mt-10 text-sm">কোনো ওয়ারেন্টি ডাটা পাওয়া যায়নি</div>
          ) : (
            filteredItems.map(item => (
              <div key={item.id} className="bg-white border border-gray-200 rounded-xl p-3 shadow-sm">
                <div className="flex justify-between items-start">
                  <div className="flex items-center gap-2">
                    <ShieldCheck size={18} className={item.status === 'Active' ? 'text-green-600' : 'text-gray-400'} />
                    <h3 className="font-bold text-sm text-gray-800">{item.productName}</h3>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <span className={`text-[11px] font-bold px-2 py-0.5 rounded ${item.status === 'Active' ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
                      {item.status === 'Active' ? 'অ্যাক্টিভ' : 'এক্সপায়ার্ড'}
                    </span>
                    <button onClick={() => openEdit(item)} className="flex items-center gap-1 text-da-depotBlue bg-da-depotBlue/10 px-2 py-1 rounded-md text-[11px] font-bold active:scale-95 transition"><Edit3 size={12}/> এডিট</button>
                  </div>
                </div>
                <div className="grid grid-cols-2 lg:grid-cols-3 gap-2 mt-2 pt-2 border-t border-gray-100 text-xs text-gray-600">
                  <div className="flex items-center gap-1.5"><User size={12}/> {item.customerName}</div>
                  <div className="flex items-center gap-1.5"><Phone size={12}/> {toBangla(item.phone)}</div>
                  <div className="flex items-center gap-1.5"><Calendar size={12}/> ক্রয়: {toBangla(item.purchaseDate)}</div>
                  <div className="flex items-center gap-1.5 font-bold text-da-depotBlue"><Clock size={12}/> মেয়াদ: {toBangla(item.expiryDate)}</div>
                </div>
              </div>
            ))
          )}
        </div>
      </main>

      {/* বটম বাটন */}
      <div className="fixed bottom-0 left-0 w-full bg-white border-t border-gray-200 p-2.5 z-50">
        <button onClick={openAdd} className="w-full bg-da-depotBlue text-white py-3 rounded-xl font-bold shadow-md flex justify-center items-center gap-2 active:scale-95 transition">
          <Plus size={18}/> নতুন ওয়ারেন্টি যোগ করুন
        </button>
      </div>

      {/* ================= মডাল: নতুন ওয়ারেন্টি ================= */}
      {isAddModalOpen && (
        <div className="fixed inset-0 bg-black/50 z-[100] flex justify-center items-end sm:items-center backdrop-blur-sm">
          <div className="bg-white w-full h-auto max-h-[90dvh] sm:max-w-md lg:max-w-2xl sm:rounded-2xl rounded-t-2xl overflow-hidden flex flex-col shadow-2xl animate-in slide-in-from-bottom duration-300">
            <div className="bg-gray-50 p-4 flex justify-between items-center border-b shrink-0">
              <h2 className="font-bold text-base text-gray-800">{editingItem ? 'ওয়ারেন্টি এডিট করুন' : 'নতুন ওয়ারেন্টি যোগ করুন'}</h2>
              <button onClick={() => setIsAddModalOpen(false)} className="p-1 bg-gray-200 rounded-full hover:bg-gray-300"><X size={18}/></button>
            </div>
            
            <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3">
              <div>
                <label className="text-xs font-bold text-gray-700 mb-1 block">পণ্যের নাম <span className="text-red-500">*</span></label>
                <input type="text" value={form.productName} onChange={e => setForm({...form, productName: e.target.value})} className="w-full bg-white border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" />
              </div>
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                <div>
                  <label className="text-xs font-bold text-gray-700 mb-1 block">কাস্টমারের নাম <span className="text-red-500">*</span></label>
                  <input type="text" value={form.customerName} onChange={e => setForm({...form, customerName: e.target.value})} className="w-full bg-white border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" />
                </div>
                <div>
                  <label className="text-xs font-bold text-gray-700 mb-1 block">মোবাইল নম্বর</label>
                  <input type="text" value={form.phone} onChange={e => setForm({...form, phone: e.target.value})} className="w-full bg-white border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" />
                </div>
              </div>
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                <div>
                  <label className="text-xs font-bold text-gray-700 mb-1 block">ক্রয়ের তারিখ <span className="text-red-500">*</span></label>
                  <input type="date" lang="bn-BD" value={form.purchaseDate} onChange={e => setForm({...form, purchaseDate: e.target.value})} className="w-full bg-white border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" />
                </div>
                <div>
                  <label className="text-xs font-bold text-gray-700 mb-1 block">ওয়ারেন্টি সময় (মাস)</label>
                  <select value={form.months} onChange={e => setForm({...form, months: e.target.value})} className="w-full bg-white border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue">
                    {!['3','6','12','24'].includes(form.months) && <option value={form.months}>{toBangla(form.months)} মাস</option>}
                    <option value="3">৩ মাস</option>
                    <option value="6">৬ মাস</option>
                    <option value="12">১ বছর</option>
                    <option value="24">২ বছর</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="p-3 bg-gray-50 border-t flex gap-2 shrink-0">
              {editingItem && <button onClick={() => setDeleteTarget(editingItem)} className="flex items-center justify-center gap-1 border border-red-200 text-red-600 bg-red-50 px-3 py-2.5 rounded-xl font-bold active:scale-95 transition"><Trash2 size={14}/> মুছুন</button>}
              <button onClick={() => setIsAddModalOpen(false)} className="flex-1 bg-white border border-gray-300 text-gray-700 py-2.5 rounded-xl font-bold shadow-sm">বাতিল</button>
              <button onClick={handleSave} disabled={isSaving} className="flex-1 bg-da-depotBlue text-white py-2.5 rounded-xl font-bold shadow-md disabled:opacity-60">{isSaving ? 'সেভ হচ্ছে...' : 'সেভ করুন'}</button>
            </div>
          </div>
        </div>
      )}

      {/* ================= মডাল: মুছা নিশ্চিতকরণ ================= */}
      {deleteTarget && (
        <div className="fixed inset-0 bg-black/60 z-[110] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-2xl w-full max-w-xs overflow-hidden shadow-2xl">
            <div className="p-5 text-center">
              <div className="w-14 h-14 bg-red-50 rounded-full flex items-center justify-center mx-auto mb-3">
                <AlertTriangle size={26} className="text-red-600" />
              </div>
              <h3 className="font-bold text-base text-gray-800 mb-1">ওয়ারেন্টি মুছবেন?</h3>
              <p className="text-xs text-gray-500">"{deleteTarget.productName}" ({deleteTarget.customerName}) তালিকা থেকে সরে যাবে। নিশ্চিত হলে মুছুন চাপুন।</p>
            </div>
            <div className="p-3 border-t bg-gray-50 flex gap-2">
              <button onClick={() => setDeleteTarget(null)} disabled={isDeleting} className="flex-1 bg-white border border-gray-300 text-gray-700 py-2 rounded-xl font-bold disabled:opacity-50">বাতিল</button>
              <button onClick={handleDelete} disabled={isDeleting} className="flex-1 bg-red-600 text-white py-2 rounded-xl font-bold shadow-md flex justify-center items-center gap-1.5 disabled:opacity-60">
                {isDeleting ? <Loader2 size={14} className="animate-spin"/> : <Trash2 size={14}/>} মুছুন
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}