import { useState, useEffect, useCallback } from 'react';
import { 
  ArrowLeft, HelpCircle, Plus, Search, Store, 
  MapPin, Layers, X, ChevronDown, FileText, CheckCircle
} from 'lucide-react';
import { toBangla, toMoney, toSignedMoney, moneyInputError } from '../lib/utils';
import { useAppContext } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { demoMarkets, demoMarketShops } from '../lib/demoData';
import { showAppToast } from '../components/PremiumToast';

interface Props {
  onBack: () => void;
}

interface Market {
  id: string;
  name: string;
  address: string;
}

interface Shop {
  id: string;
  name: string;
  marketId: string;
  ownerName: string;
  phone: string;
  dueLimit: string;
  previousDue: string;
  address: string;
  notes: string;
}

const SQL_HINT = 'ডাটাবেসে markets/market_shops টেবিল এখনো তৈরি হয়নি — supabase/migrations/2026-12-18-01-step1-safety.sql চালানোর পর আবার চেষ্টা করুন।';
const isTableMissing = (e: any) => /markets|market_shops|relation|schema cache/i.test(String(e?.message || e));

export default function MarketPage({ onBack }: Props) {
  const { isDemoMode } = useAppContext();
  const { activeBusiness } = useAuth();
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [activeTab, setActiveTab] = useState<'markets' | 'shops'>('markets');
  
  // ডাটা স্টেট
  const [markets, setMarkets] = useState<Market[]>([]);
  const [shops, setShops] = useState<Shop[]>([]);
  
  // সার্চ স্টেট
  const [searchMarket, setSearchMarket] = useState('');
  const [searchShop, setSearchShop] = useState('');
  const [filterMarket, setFilterMarket] = useState<string>('all');
  
  // মডাল স্টেট
  const [isMarketModalOpen, setIsMarketModalOpen] = useState(false);
  const [isShopModalOpen, setIsShopModalOpen] = useState(false);
  const [isBulkModalOpen, setIsBulkModalOpen] = useState(false);

  // ফর্ম স্টেট - মার্কেট
  const [marketForm, setMarketForm] = useState({ name: '', address: '' });

  // ফর্ম স্টেট - শপ
  const [shopForm, setShopForm] = useState({ 
    name: '', marketId: '', ownerName: '', phone: '', 
    dueLimit: '', previousDue: '', address: '', notes: '' 
  });

  // বাল্ক অ্যাড স্টেট
  const [bulkRows, setBulkRows] = useState([{ name: '', marketId: '' }]);
  const [defaultBulkMarket, setDefaultBulkMarket] = useState('');

  const load = useCallback(async () => {
    setIsLoading(true); setLoadError('');
    try {
      if (isDemoMode) {
        setMarkets(demoMarkets.map((m: any) => ({ id: m.id, name: m.name, address: m.address || '' })));
        setShops(demoMarketShops.map((s: any) => ({
          id: s.id, name: s.name, marketId: s.market_id, ownerName: s.owner_name || '',
          phone: s.phone || '', dueLimit: String(s.due_limit ?? ''), previousDue: String(s.previous_due ?? ''),
          address: s.address || '', notes: s.notes || '',
        })));
        return;
      }
      if (!activeBusiness?.id) { setLoadError('ব্যবসা লোড হয়নি — আবার লগইন করে চেষ্টা করুন।'); return; }
      const [mRes, sRes] = await Promise.all([
        supabase.from('markets').select('*').eq('business_id', activeBusiness.id).order('name'),
        supabase.from('market_shops').select('*').eq('business_id', activeBusiness.id).order('name'),
      ]);
      if (mRes.error) throw mRes.error;
      if (sRes.error) throw sRes.error;
      setMarkets((mRes.data || []).map((m: any) => ({ id: m.id, name: m.name, address: m.address || '' })));
      setShops((sRes.data || []).map((s: any) => ({
        id: s.id, name: s.name, marketId: s.market_id, ownerName: s.owner_name || '',
        phone: s.phone || '', dueLimit: String(s.due_limit ?? ''), previousDue: String(s.previous_due ?? ''),
        address: s.address || '', notes: s.notes || '',
      })));
    } catch (err: any) {
      setLoadError(isTableMissing(err) ? SQL_HINT : 'ডাটা লোড করতে সমস্যা: ' + err.message);
    } finally { setIsLoading(false); }
  }, [isDemoMode, activeBusiness?.id]);

  useEffect(() => { load(); }, [load]);

  const requireBusiness = () => {
    if (!isDemoMode && !activeBusiness?.id) throw new Error('ব্যবসা লোড হয়নি — সেভ করা যাবে না।');
  };

  // মার্কেট সেভ
  const handleSaveMarket = async () => {
    if (!marketForm.name.trim()) return showAppToast('মার্কেট বা রোডের নাম আবশ্যক', 'error');
    setIsSaving(true);
    try {
      requireBusiness();
      if (isDemoMode) {
        setMarkets(prev => [{ id: Date.now().toString(), name: marketForm.name.trim(), address: marketForm.address }, ...prev]);
      } else {
        const { error } = await supabase.from('markets').insert([{
          business_id: activeBusiness!.id, name: marketForm.name.trim(), address: marketForm.address || null,
        }]);
        if (error) throw error;
        await load();
      }
      showAppToast(isDemoMode ? 'মার্কেট যোগ হয়েছে (ডেমো)!' : 'মার্কেট যোগ হয়েছে!', 'success');
      setIsMarketModalOpen(false);
      setMarketForm({ name: '', address: '' });
    } catch (err: any) {
      showAppToast('সেভ করতে সমস্যা: ' + (isTableMissing(err) ? SQL_HINT : err.message), 'error');
    } finally { setIsSaving(false); }
  };

  // শপ সেভ
  const handleSaveShop = async () => {
    if (!shopForm.name.trim() || !shopForm.marketId) return showAppToast('দোকানের নাম এবং মার্কেট আবশ্যক', 'error');
    const limitErr = moneyInputError(shopForm.dueLimit, 'বাকির লিমিট');
    if (limitErr) return showAppToast(limitErr, 'error');
    setIsSaving(true);
    try {
      requireBusiness();
      const row = {
        name: shopForm.name.trim(), marketId: shopForm.marketId, ownerName: shopForm.ownerName,
        phone: shopForm.phone, dueLimit: String(toMoney(shopForm.dueLimit)),
        previousDue: String(toSignedMoney(shopForm.previousDue)),
        address: shopForm.address, notes: shopForm.notes,
      };
      if (isDemoMode) {
        setShops(prev => [{ id: Date.now().toString(), ...row }, ...prev]);
      } else {
        const { error } = await supabase.from('market_shops').insert([{
          business_id: activeBusiness!.id, market_id: shopForm.marketId, name: row.name,
          owner_name: shopForm.ownerName || null, phone: shopForm.phone || null,
          due_limit: toMoney(shopForm.dueLimit), previous_due: toSignedMoney(shopForm.previousDue),
          address: shopForm.address || null, notes: shopForm.notes || null,
        }]);
        if (error) throw error;
        await load();
      }
      showAppToast(isDemoMode ? 'দোকান যোগ হয়েছে (ডেমো)!' : 'দোকান যোগ হয়েছে!', 'success');
      setIsShopModalOpen(false);
      setShopForm({ name: '', marketId: '', ownerName: '', phone: '', dueLimit: '', previousDue: '', address: '', notes: '' });
    } catch (err: any) {
      showAppToast('সেভ করতে সমস্যা: ' + (isTableMissing(err) ? SQL_HINT : err.message), 'error');
    } finally { setIsSaving(false); }
  };

  // বাল্ক শপ সেভ
  const handleSaveBulkShops = async () => {
    const validRows = bulkRows
      .map(r => ({ name: r.name.trim(), marketId: r.marketId || defaultBulkMarket }))
      .filter(r => r.name && r.marketId);
    if (validRows.length === 0) return showAppToast('কমপক্ষে একটি দোকানের নাম এবং মার্কেট নির্বাচন করুন', 'error');
    setIsSaving(true);
    try {
      requireBusiness();
      if (isDemoMode) {
        setShops(prev => [...validRows.map((r, idx) => ({
          id: `${Date.now()}-${idx}`, name: r.name, marketId: r.marketId,
          ownerName: '', phone: '', dueLimit: '0', previousDue: '0', address: '', notes: '',
        })), ...prev]);
      } else {
        const { error } = await supabase.from('market_shops').insert(validRows.map(r => ({
          business_id: activeBusiness!.id, market_id: r.marketId, name: r.name,
        })));
        if (error) throw error;
        await load();
      }
      showAppToast(isDemoMode ? `${toBangla(validRows.length)}টি দোকান যোগ হয়েছে (ডেমো)!` : `${toBangla(validRows.length)}টি দোকান যোগ হয়েছে!`, 'success');
      setIsBulkModalOpen(false);
      setBulkRows([{ name: '', marketId: '' }]);
      setDefaultBulkMarket('');
    } catch (err: any) {
      showAppToast('সেভ করতে সমস্যা: ' + (isTableMissing(err) ? SQL_HINT : err.message), 'error');
    } finally { setIsSaving(false); }
  };

  // ফিল্টার লজিক
  const filteredMarkets = markets.filter(m => m.name.toLowerCase().includes(searchMarket.toLowerCase()));
  
  const filteredShops = shops.filter(s => {
    const matchSearch = s.name.toLowerCase().includes(searchShop.toLowerCase()) || s.phone.includes(searchShop);
    const matchMarket = filterMarket === 'all' || s.marketId === filterMarket;
    return matchSearch && matchMarket;
  });

  return (
    <div className="h-[100dvh] bg-da-depotBg text-da-textDark font-serif flex flex-col overflow-hidden w-full relative">
      
      {/* হেডার */}
      <header className="bg-da-depotNavy text-white shadow-md shrink-0 z-40">
        <div className="px-3 py-2.5 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button onClick={onBack} className="p-1.5 bg-white/10 rounded-lg hover:bg-white/20 transition"><ArrowLeft size={20} /></button>
            <div>
              <h1 className="font-bold text-lg leading-tight">মার্কেট ও ডিস্ট্রিবিউশন</h1>
              <p className="text-[11px] text-cyan-200">Manage markets, roads and shops</p>
            </div>
          </div>
          <button onClick={() => showAppToast('মার্কেট/রোড ও তার দোকান এখানে পরিচালনা করুন।', 'success')} className="p-1.5 bg-white/10 rounded-lg hover:bg-white/20 transition"><HelpCircle size={18} /></button>
        </div>

        {/* ট্যাবসমূহ */}
        <div className="flex px-2 pt-1">
          <button onClick={() => setActiveTab('markets')} className={`flex-1 py-2 text-sm font-bold border-b-2 transition flex justify-center items-center gap-1.5 ${activeTab === 'markets' ? 'border-white text-white' : 'border-transparent text-white/60'}`}>
            <MapPin size={16}/> মার্কেট ও রোড
          </button>
          <button onClick={() => setActiveTab('shops')} className={`flex-1 py-2 text-sm font-bold border-b-2 transition flex justify-center items-center gap-1.5 ${activeTab === 'shops' ? 'border-white text-white' : 'border-transparent text-white/60'}`}>
            <Store size={16}/> দোকান / কাস্টমার
          </button>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto p-3 flex flex-col gap-3 pb-6 max-w-3xl w-full mx-auto">
        {isLoading && <div className="text-center text-gray-500 mt-6 text-sm font-bold">লোড হচ্ছে...</div>}
        {!isLoading && loadError && <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl p-4 text-sm font-bold">{loadError}</div>}
        
        {/* ================= ১. মার্কেট ট্যাব ================= */}
        {activeTab === 'markets' && (
          <div className="flex flex-col gap-3 animate-in fade-in duration-200">
            <div>
              <h2 className="font-black text-xl text-da-textDark">মার্কেট ও রোড</h2>
              <p className="text-xs text-gray-500 mt-0.5">দোকান এবং কভারেজ রিপোর্টিংয়ের জন্য মার্কেট ও রোড পরিচালনা করুন।</p>
            </div>

            <button onClick={() => setIsMarketModalOpen(true)} className="w-fit bg-da-depotBlue text-white px-4 py-2 rounded-lg font-bold text-sm shadow-md flex items-center gap-1.5 active:scale-95 transition">
              <Plus size={16}/> নতুন মার্কেট ও রোড
            </button>

            <div className="relative mt-2">
              <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input type="text" placeholder="মার্কেট ও রোড খুঁজুন..." value={searchMarket} onChange={e => setSearchMarket(e.target.value)} className="w-full bg-white border border-gray-300 rounded-xl pl-9 pr-3 py-2.5 text-sm outline-none focus:border-da-depotBlue shadow-sm" />
            </div>

            {filteredMarkets.length === 0 ? (
              <div className="border-2 border-dashed border-gray-300 rounded-xl p-8 flex flex-col items-center justify-center text-center mt-2 bg-white/50">
                <MapPin size={40} className="text-gray-300 mb-3" />
                <h3 className="font-bold text-gray-700 text-base">কোনো মার্কেট বা রোড যুক্ত করা হয়নি</h3>
                <button onClick={() => setIsMarketModalOpen(true)} className="mt-4 bg-da-depotBlue text-white px-5 py-2 rounded-lg font-bold text-sm shadow-md active:scale-95 transition">নতুন মার্কেট ও রোড</button>
              </div>
            ) : (
              <div className="flex flex-col gap-2 mt-1">
                {filteredMarkets.map(m => (
                  <div key={m.id} className="bg-white border border-gray-200 rounded-xl p-3 shadow-sm flex items-center gap-3">
                    <div className="w-10 h-10 bg-blue-50 rounded-lg flex items-center justify-center text-da-depotBlue shrink-0">
                      <MapPin size={20}/>
                    </div>
                    <div>
                      <h3 className="font-bold text-sm text-gray-800">{m.name}</h3>
                      <p className="text-xs text-gray-500 mt-0.5">{m.address || 'ঠিকানা দেওয়া হয়নি'}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ================= ২. শপ ট্যাব ================= */}
        {activeTab === 'shops' && (
          <div className="flex flex-col gap-3 animate-in fade-in duration-200">
            <div>
              <h2 className="font-black text-xl text-da-textDark">দোকান / কাস্টমার</h2>
              <p className="text-xs text-gray-500 mt-0.5">দোকান, বাকির লিমিট, মার্কেট ফিল্টার এবং ব্যালেন্স পরিচালনা করুন।</p>
            </div>

            <div className="flex gap-2">
              <button onClick={() => setIsBulkModalOpen(true)} className="flex-1 bg-white border border-gray-300 text-gray-700 py-2 rounded-lg font-bold text-sm shadow-sm flex items-center justify-center gap-1 active:scale-95 transition">
                <Layers size={16}/> বাল্ক অ্যাড
              </button>
              <button onClick={() => setIsShopModalOpen(true)} className="flex-1 bg-da-depotBlue text-white py-2 rounded-lg font-bold text-sm shadow-md flex items-center justify-center gap-1 active:scale-95 transition">
                <Plus size={16}/> নতুন দোকান
              </button>
            </div>

            {/* সার্চ ও ফিল্টার */}
            <div className="bg-white border border-gray-200 rounded-xl p-2.5 flex flex-col gap-2 shadow-sm">
              <div className="relative">
                <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input type="text" placeholder="দোকান খুঁজুন..." value={searchShop} onChange={e => setSearchShop(e.target.value)} className="w-full bg-gray-100 border border-gray-200 rounded-lg pl-9 pr-3 py-2 text-sm outline-none focus:border-da-depotBlue" />
              </div>
              <div className="relative">
                <select value={filterMarket} onChange={e => setFilterMarket(e.target.value)} className="w-full bg-gray-100 border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none appearance-none font-bold text-gray-700">
                  <option value="all">সব মার্কেট</option>
                  {markets.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
                <ChevronDown size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500" />
              </div>
              <div className="relative">
                <select className="w-full bg-gray-100 border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none appearance-none font-bold text-gray-700">
                  <option>সব দোকান (ডিফল্ট)</option>
                </select>
                <ChevronDown size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500" />
              </div>
            </div>

            {filteredShops.length === 0 ? (
              <div className="border-2 border-dashed border-gray-300 rounded-xl p-8 flex flex-col items-center justify-center text-center mt-1 bg-white/50">
                <Store size={40} className="text-gray-300 mb-3" />
                <h3 className="font-bold text-gray-700 text-base">কোনো দোকান যুক্ত করা হয়নি</h3>
                <button onClick={() => setIsShopModalOpen(true)} className="mt-4 bg-da-depotBlue text-white px-5 py-2 rounded-lg font-bold text-sm shadow-md active:scale-95 transition">নতুন দোকান</button>
              </div>
            ) : (
              <div className="flex flex-col gap-2 mt-1">
                {filteredShops.map(s => {
                  const marketName = markets.find(m => m.id === s.marketId)?.name || 'অজানা মার্কেট';
                  return (
                    <div key={s.id} className="bg-white border border-gray-200 rounded-xl p-3 shadow-sm">
                      <div className="flex justify-between items-start">
                        <div>
                          <h3 className="font-bold text-sm text-gray-800">{s.name}</h3>
                          <p className="text-[11px] text-da-depotBlue font-bold mt-0.5">{marketName}</p>
                        </div>
                        {s.phone && <span className="text-[11px] bg-gray-100 text-gray-600 px-2 py-0.5 rounded">{s.phone}</span>}
                      </div>
                      {s.ownerName && <p className="text-[11px] text-gray-500 mt-1">মালিক: {s.ownerName}</p>}
                      {(Number(s.previousDue) !== 0 || Number(s.dueLimit) > 0) && <p className="text-[11px] font-bold mt-1 text-gray-600">{Number(s.previousDue) > 0 ? `পূর্বের বাকি: ৳${toBangla(Number(s.previousDue))}` : Number(s.previousDue) < 0 ? `অগ্রিম: ৳${toBangla(Math.abs(Number(s.previousDue)))}` : ''}{Number(s.dueLimit) > 0 ? ` | বাকির লিমিট: ৳${toBangla(Number(s.dueLimit))}` : ''}</p>}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

      </main>

      {/* ================= মডাল: নতুন মার্কেট ================= */}
      {isMarketModalOpen && (
        <div className="fixed inset-0 bg-black/50 z-[100] flex justify-center items-end sm:items-center backdrop-blur-sm">
          <div className="bg-white w-full sm:max-w-md lg:max-w-2xl sm:rounded-2xl rounded-t-2xl overflow-hidden flex flex-col shadow-2xl animate-in slide-in-from-bottom duration-300">
            <div className="bg-gray-50 p-4 flex justify-between items-center border-b shrink-0">
              <h2 className="font-bold text-base text-gray-800">নতুন মার্কেট ও রোড</h2>
              <button onClick={() => setIsMarketModalOpen(false)} className="p-1 bg-gray-200 rounded-full hover:bg-gray-300"><X size={18}/></button>
            </div>
            
            <div className="p-4 flex flex-col gap-3">
              <div>
                <label className="text-xs font-bold text-gray-700 mb-1 block">মার্কেট / রোডের নাম <span className="text-red-500">*</span></label>
                <input type="text" value={marketForm.name} onChange={e => setMarketForm({...marketForm, name: e.target.value})} className="w-full bg-white border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" />
              </div>
              <div>
                <label className="text-xs font-bold text-gray-700 mb-1 block">ঠিকানা</label>
                <textarea value={marketForm.address} onChange={e => setMarketForm({...marketForm, address: e.target.value})} className="w-full bg-white border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue min-h-[80px]" />
              </div>
            </div>

            <div className="p-3 bg-gray-50 border-t flex gap-2 shrink-0">
              <button onClick={() => setIsMarketModalOpen(false)} className="flex-1 bg-white border border-gray-300 text-gray-700 py-2.5 rounded-xl font-bold shadow-sm">বাতিল</button>
              <button onClick={handleSaveMarket} disabled={isSaving} className="flex-1 bg-da-depotBlue text-white py-2.5 rounded-xl font-bold shadow-md">সেভ করুন</button>
            </div>
          </div>
        </div>
      )}

      {/* ================= মডাল: নতুন দোকান ================= */}
      {isShopModalOpen && (
        <div className="fixed inset-0 bg-black/50 z-[100] flex justify-center items-end sm:items-center backdrop-blur-sm">
          <div className="bg-white w-full h-[90dvh] sm:h-auto sm:max-h-[90vh] sm:max-w-md lg:max-w-2xl sm:rounded-2xl rounded-t-2xl overflow-hidden flex flex-col shadow-2xl animate-in slide-in-from-bottom duration-300">
            <div className="bg-gray-50 p-4 flex justify-between items-center border-b shrink-0">
              <h2 className="font-bold text-base text-gray-800">নতুন দোকান যুক্ত করুন</h2>
              <button onClick={() => setIsShopModalOpen(false)} className="p-1 bg-gray-200 rounded-full hover:bg-gray-300"><X size={18}/></button>
            </div>
            
            <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3">
              <div>
                <label className="text-xs font-bold text-gray-700 mb-1 block">দোকানের নাম <span className="text-red-500">*</span></label>
                <input type="text" value={shopForm.name} onChange={e => setShopForm({...shopForm, name: e.target.value})} className="w-full bg-white border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" />
              </div>
              <div>
                <label className="text-xs font-bold text-gray-700 mb-1 block">মার্কেট <span className="text-red-500">*</span></label>
                <select value={shopForm.marketId} onChange={e => setShopForm({...shopForm, marketId: e.target.value})} className="w-full bg-white border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue">
                  <option value="">সিলেক্ট করুন</option>
                  {markets.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
                {markets.length === 0 && <p className="text-[11px] text-red-500 mt-1">কোনো মার্কেট পাওয়া যায়নি। আগে মার্কেট তৈরি করুন।</p>}
              </div>
              
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                <div>
                  <label className="text-xs font-bold text-gray-700 mb-1 block">মালিকের নাম</label>
                  <input type="text" value={shopForm.ownerName} onChange={e => setShopForm({...shopForm, ownerName: e.target.value})} className="w-full bg-white border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" />
                </div>
                <div>
                  <label className="text-xs font-bold text-gray-700 mb-1 block">ফোন নম্বর</label>
                  <input type="text" value={shopForm.phone} onChange={e => setShopForm({...shopForm, phone: e.target.value})} className="w-full bg-white border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" />
                </div>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                <div>
                  <label className="text-xs font-bold text-gray-700 mb-1 block">বাকির লিমিট</label>
                  <input type="number" value={shopForm.dueLimit} onChange={e => setShopForm({...shopForm, dueLimit: e.target.value})} className="w-full bg-white border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" />
                </div>
                <div>
                  <label className="text-xs font-bold text-gray-700 mb-1 block">পূর্বের বাকি</label>
                  <input type="number" value={shopForm.previousDue} onChange={e => setShopForm({...shopForm, previousDue: e.target.value})} className="w-full bg-white border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" />
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-gray-700 mb-1 block">ঠিকানা</label>
                <textarea value={shopForm.address} onChange={e => setShopForm({...shopForm, address: e.target.value})} className="w-full bg-white border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue min-h-[60px]" />
              </div>
              <div>
                <label className="text-xs font-bold text-gray-700 mb-1 block">নোট</label>
                <textarea value={shopForm.notes} onChange={e => setShopForm({...shopForm, notes: e.target.value})} className="w-full bg-white border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue min-h-[60px]" />
              </div>
            </div>

            <div className="p-3 bg-gray-50 border-t flex gap-2 shrink-0">
              <button onClick={() => setIsShopModalOpen(false)} className="flex-1 bg-white border border-gray-300 text-gray-700 py-2.5 rounded-xl font-bold shadow-sm">বাতিল</button>
              <button onClick={handleSaveShop} disabled={isSaving} className="flex-1 bg-da-depotBlue text-white py-2.5 rounded-xl font-bold shadow-md">সেভ করুন</button>
            </div>
          </div>
        </div>
      )}

      {/* ================= মডাল: বাল্ক শপ অ্যাড ================= */}
      {isBulkModalOpen && (
        <div className="fixed inset-0 bg-black/50 z-[100] flex justify-center items-end sm:items-center backdrop-blur-sm">
          <div className="bg-gray-100 w-full h-[90dvh] sm:h-auto sm:max-h-[90vh] sm:max-w-lg sm:rounded-2xl rounded-t-2xl overflow-hidden flex flex-col shadow-2xl animate-in slide-in-from-bottom duration-300">
            <div className="bg-white p-4 flex justify-between items-center border-b shrink-0">
              <div className="flex items-center gap-3">
                <h2 className="font-bold text-base text-gray-800">একসাথে অনেক দোকান যুক্ত করুন</h2>
                <button className="flex items-center gap-1 border border-green-500 text-green-600 px-2 py-1 rounded text-xs font-bold"><FileText size={14}/> Excel / CSV</button>
              </div>
              <button onClick={() => setIsBulkModalOpen(false)} className="p-1 bg-gray-200 rounded-full hover:bg-gray-300"><X size={18}/></button>
            </div>
            
            <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-3">
              
              {/* ডিফল্ট মার্কেট */}
              <div className="bg-white border border-gray-200 rounded-xl p-3 shadow-sm">
                <label className="text-xs font-bold text-gray-700 mb-1 block">ডিফল্ট মার্কেট (অপশনাল)</label>
                <div className="relative">
                  <select value={defaultBulkMarket} onChange={e => setDefaultBulkMarket(e.target.value)} className="w-full bg-white border border-gray-300 rounded-lg px-3 py-2 text-sm outline-none appearance-none font-bold text-gray-700">
                    <option value="">-- ডিফল্ট মার্কেট সিলেক্ট করুন --</option>
                    {markets.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </select>
                  <ChevronDown size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500" />
                </div>
                <p className="text-[11px] text-gray-500 mt-1">আপনি চাইলে উপরে ডিফল্ট মার্কেট সেট করতে পারেন অথবা প্রতিটি দোকানের জন্য আলাদা মার্কেট সিলেক্ট করতে পারেন।</p>
              </div>

              {/* রো টেবিল */}
              <div className="bg-white border border-gray-200 rounded-xl shadow-sm overflow-hidden flex flex-col">
                <div className="grid grid-cols-12 bg-gray-100 p-2 text-xs font-bold text-gray-700 border-b">
                  <div className="col-span-1 text-center">#</div>
                  <div className="col-span-6">দোকানের নাম <span className="text-red-500">*</span></div>
                  <div className="col-span-5 pl-1">মার্কেট <span className="text-red-500">*</span></div>
                </div>
                
                <div className="divide-y divide-gray-100 max-h-[40vh] overflow-y-auto">
                  {bulkRows.map((row, idx) => (
                    <div key={idx} className="grid grid-cols-12 p-2 gap-1 items-center">
                      <div className="col-span-1 text-center text-xs font-bold text-gray-500">{toBangla(idx + 1)}</div>
                      <div className="col-span-6 pr-1">
                        <input type="text" placeholder="যেমন: আল-মদিনা স্টোর" value={row.name} onChange={e => {
                          const newRows = [...bulkRows];
                          newRows[idx].name = e.target.value;
                          setBulkRows(newRows);
                        }} className="w-full border border-gray-300 rounded p-1.5 text-xs outline-none focus:border-da-depotBlue" />
                      </div>
                      <div className="col-span-5 pl-1">
                        <select value={row.marketId || defaultBulkMarket} onChange={e => {
                          const newRows = [...bulkRows];
                          newRows[idx].marketId = e.target.value;
                          setBulkRows(newRows);
                        }} className="w-full border border-gray-300 rounded p-1.5 text-xs outline-none focus:border-da-depotBlue bg-white">
                          <option value="">-- মার্কেট --</option>
                          {markets.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                        </select>
                      </div>
                    </div>
                  ))}
                </div>
                
                <div className="p-2 border-t bg-gray-50 flex justify-between items-center">
                  <button onClick={() => setBulkRows([...bulkRows, { name: '', marketId: '' }])} className="flex items-center gap-1 text-xs font-bold text-gray-700 bg-white border border-gray-300 px-3 py-1.5 rounded shadow-sm active:scale-95">
                    <Plus size={14}/> রো যোগ করুন
                  </button>
                  <span className="text-xs text-gray-500 font-bold">{toBangla(bulkRows.length)} টি রো</span>
                </div>
              </div>

            </div>

            <div className="p-3 bg-white border-t flex gap-2 shrink-0">
              <button onClick={() => setIsBulkModalOpen(false)} className="flex-1 bg-white border border-gray-300 text-gray-700 py-2.5 rounded-xl font-bold shadow-sm">বাতিল</button>
              <button onClick={handleSaveBulkShops} disabled={isSaving} className="flex-1 bg-da-depotBlue text-white py-2.5 rounded-xl font-bold shadow-md flex items-center justify-center gap-1">
                <CheckCircle size={16}/> সব দোকান সেভ করুন
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}