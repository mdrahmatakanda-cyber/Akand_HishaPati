import { useState, useEffect, useMemo } from 'react';
import { 
  Search, Mic, Plus, X, 
  UserPlus, User, Phone, Loader2, Trash2, ChevronRight
} from 'lucide-react';
import { useAppContext } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { fetchContactsByKind } from '../lib/db';
import { friendlyErrorMessage } from '../lib/utils';
import { showAppToast } from '../components/PremiumToast';
import { Pagination, EmptyState, LoadErrorState, usePagination } from '../components/ListHelpers';
import { PageHeader, ConfirmDialog, ModeBadge, storedAppMode } from '../components/ui';
import { demoCustomers, demoSuppliers, demoEmployees, demoDepotDealers } from '../lib/demoData';

interface Props {
  onBack: () => void;
}

export default function ContactsPage({ onBack }: Props) {
  const { isDemoMode } = useAppContext();
  const { activeBusiness } = useAuth();
  // fix16: ডিপোর যোগাযোগে ডিলার — কাস্টমার দোকানের।
  const isDepotBiz = isDemoMode ? storedAppMode() === 'depot' : activeBusiness?.type === 'depot';
  const firstTab = isDepotBiz ? 'dealer' : 'customer';

  const [activeTab, setActiveTab] = useState<'customer' | 'dealer' | 'supplier' | 'employee'>(firstTab);
  const [searchQuery, setSearchQuery] = useState('');
  
  const [contacts, setContacts] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  // যোগাযোগের এডিট নেই — কার্ডে চাপ দিলে বিস্তারিত মোডাল, ডিলিট ভিতরে।
  const [selectedContact, setSelectedContact] = useState<any | null>(null);
  const [confirmDlg, setConfirmDlg] = useState<{ message: string; action: () => void } | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  
  // ফর্ম স্টেট
  const [formData, setFormData] = useState({ name: '', address: '', mobile: '' });

  const getTabTitle = () => {
    if (activeTab === 'customer') return 'কাস্টমার';
    if (activeTab === 'dealer') return 'ডিলার';
    if (activeTab === 'supplier') return 'সাপ্লায়ার';
    return 'কর্মচারী';
  };
  const tableForTab = () => activeTab === 'customer' ? 'customers'
    : activeTab === 'dealer' ? 'dealers'
    : activeTab === 'supplier' ? 'suppliers' : 'employees';

  const fetchContacts = async () => {
    setIsLoading(true);
    setLoadError(false);
    try {
      // Shared data layer: demo-mode rows + the live query live in db.ts
      const data = await fetchContactsByKind(activeBusiness?.id, isDemoMode, activeTab);
      setContacts(data);
    } catch (error) {
      console.error("Contacts fetch error:", error);
      setLoadError(true);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchContacts();
  }, [activeTab, isDemoMode, activeBusiness?.id]);

  const filteredContacts = useMemo(() => {
    return contacts.filter(c => 
      c.name.toLowerCase().includes(searchQuery.toLowerCase()) || 
      (c.phone && c.phone.includes(searchQuery))
    );
  }, [contacts, searchQuery]);

  const { page, setPage, totalPages, pagedItems: pagedContacts } = usePagination(filteredContacts, `${activeTab}|${searchQuery}`);

  const handleSave = async () => {
    if (!formData.name || !formData.mobile) return showAppToast('নাম এবং মোবাইল নম্বর দিন', 'error');
    
    setIsSaving(true);
    try {
      if (isDemoMode) {
        const newItem: any = {
          id: Date.now().toString(),
          is_depot: isDepotBiz,
          name: formData.name,
          phone: formData.mobile,
          address: formData.address,
          area: formData.address,
          due_balance: 0,
        };
        const store = activeTab === 'customer' ? demoCustomers
          : activeTab === 'dealer' ? demoDepotDealers
          : activeTab === 'supplier' ? demoSuppliers : demoEmployees;
        (store as any[]).unshift(newItem);
        setContacts([newItem, ...contacts]);
      } else {
        if (!activeBusiness?.id) throw new Error('ব্যবসা লোড হয়নি — সেভ করা যাবে না।');
        
        const tableName = tableForTab();
        
        const insertData: any = {
          business_id: activeBusiness.id,
          name: formData.name,
          phone: formData.mobile
        };
        
        if (activeTab !== 'employee') {
          insertData.address = formData.address;
        }

        const { error } = await supabase.from(tableName).insert([insertData]);
        if (error) throw error;
        fetchContacts();
      }
      
      showAppToast(isDemoMode ? 'যোগাযোগ সেভ হয়েছে (ডেমো)!' : 'যোগাযোগ সেভ হয়েছে!', 'success');
      setIsAddModalOpen(false);
      setFormData({ name: '', address: '', mobile: '' });
    } catch (error: any) {
      showAppToast('সেভ করতে সমস্যা: ' + error.message, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = (id: string) => {
    setConfirmDlg({ message: 'আপনি কি এই তথ্যটি মুছে ফেলতে চান?', action: () => { void doDelete(id); } });
  };

  const doDelete = async (id: string) => {
    if (deletingId) return; // দ্বিগুণ ক্লিকে দ্বিতীয়বার নয়
    setDeletingId(id);
    try {
      if (isDemoMode) {
        if (!contacts.some(c => String(c.id) === String(id))) throw new Error('তথ্যটি আর পাওয়া যাচ্ছে না — তালিকা রিফ্রেশ করে দেখুন।');
        const store = activeTab === 'customer' ? demoCustomers
          : activeTab === 'dealer' ? demoDepotDealers
          : activeTab === 'supplier' ? demoSuppliers : demoEmployees;
        const idx = (store as any[]).findIndex((c: any) => String(c.id) === String(id));
        if (idx >= 0) (store as any[]).splice(idx, 1);
        setContacts(contacts.filter(c => c.id !== id));
      } else {
        if (!activeBusiness?.id) throw new Error('ব্যবসা লোড হয়নি — ডিলিট করা যাবে না।');
        const tableName = tableForTab();
        // স্থায়ী মুছা নয় — soft-delete, যাতে বাকি/ইতিহাস না হারায়
        // আর রিসাইকেল বিন থেকে ফেরানো যায়। affected row যাচাইসহ।
        const { data: delRows, error } = await supabase.from(tableName)
          .update({ deleted_at: new Date().toISOString() })
          .eq('id', id).eq('business_id', activeBusiness.id).is('deleted_at', null)
          .select('id');
        if (error) throw error;
        if (!delRows || delRows.length === 0) throw new Error('তথ্যটি আগেই মুছে গেছে বা পাওয়া যাচ্ছে না — তালিকা রিফ্রেশ করে দেখুন।');
        fetchContacts();
      }
      showAppToast('ডিলিট হয়েছে — রিসাইকেল বিন থেকে ফেরানো যাবে।', 'success');
      setSelectedContact(null);
    } catch (error: any) {
      showAppToast(friendlyErrorMessage(error, 'ডিলিট করা যায়নি — আবার চেষ্টা করুন।'), 'error');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="h-[100dvh] bg-da-depotBg text-da-textDark font-serif flex flex-col overflow-hidden w-full relative">
      {confirmDlg && <ConfirmDialog message={confirmDlg.message} onCancel={() => setConfirmDlg(null)} onConfirm={() => { const a = confirmDlg.action; setConfirmDlg(null); a(); }} />}
      
      <PageHeader title="যোগাযোগ" onBack={onBack} onHelp={() => showAppToast(isDepotBiz ? 'ডিলার, সাপ্লায়ার ও কর্মচারীর যোগাযোগ এখানে রাখুন; বাকি থাকলে তা বাকির খাতায়ও দেখাবে।' : 'কাস্টমার, সাপ্লায়ার ও কর্মচারীর যোগাযোগ এখানে রাখুন; বাকি থাকলে তা বাকির খাতায়ও দেখাবে।', 'success')} />

      <main className="flex-1 overflow-y-auto flex flex-col pb-24">
        
        <div className="bg-white shadow-sm border-b border-gray-200 shrink-0">
          <div className="flex text-sm font-bold text-gray-500">
            <button onClick={() => setActiveTab(firstTab)} className={`flex-1 py-3 border-b-2 transition ${activeTab === firstTab ? 'border-da-depotBlue text-da-depotBlue' : 'border-transparent'}`}>{isDepotBiz ? 'ডিলার' : 'কাস্টমার'}</button>
            <button onClick={() => setActiveTab('supplier')} className={`flex-1 py-3 border-b-2 transition ${activeTab === 'supplier' ? 'border-da-depotBlue text-da-depotBlue' : 'border-transparent'}`}>সাপ্লায়ার</button>
            <button onClick={() => setActiveTab('employee')} className={`flex-1 py-3 border-b-2 transition ${activeTab === 'employee' ? 'border-da-depotBlue text-da-depotBlue' : 'border-transparent'}`}>কর্মচারী</button>
          </div>
        </div>

        <div className="p-2.5 shrink-0">
          <div className="bg-white border border-gray-300 rounded-xl px-3 py-2 flex items-center gap-2 shadow-sm focus-within:border-da-depotBlue">
            <Search size={18} className="text-gray-400" />
            <input type="text" placeholder={`${getTabTitle()} খোঁজ করুন...`} value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} className="w-full outline-none text-sm bg-transparent placeholder-gray-400" />
            <button aria-label="মুখে বলে খুঁজুন" onClick={() => {
              const SR: any = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
              if (!SR) { showAppToast('এই ব্রাউজারে মুখে বলে খোঁজা যায় না — লিখে খুঁজুন।', 'error'); return; }
              const rec = new SR();
              rec.lang = 'bn-BD';
              rec.onresult = (e: any) => setSearchQuery(e.results?.[0]?.[0]?.transcript || '');
              rec.onerror = () => showAppToast('শোনা যায়নি — আবার চেষ্টা করুন।', 'error');
              rec.start();
            }} className="shrink-0 active:scale-90 transition"><Mic size={18} className="text-gray-400" /></button>
          </div>
        </div>

        {/* লিস্ট সেকশন */}
        {isLoading ? (
          <div className="flex-1 flex justify-center items-center mt-10"><Loader2 className="animate-spin text-da-depotBlue" size={32}/></div>
        ) : loadError ? (
          <LoadErrorState onRetry={fetchContacts} />
        ) : filteredContacts.length > 0 ? (
          <>
            <div className="px-2.5 flex flex-col gap-2">
              {pagedContacts.map((contact) => (
              <div key={contact.id} onClick={() => setSelectedContact(contact)} className="bg-white p-3 rounded-xl border border-gray-200 shadow-sm flex items-center justify-between cursor-pointer active:scale-[0.98] transition">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 bg-da-depotBg rounded-full flex items-center justify-center text-da-depotBlue shrink-0">
                    <User size={20} />
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-bold text-sm text-gray-800 truncate">{contact.name}</h3>
                    <p className="text-[11px] text-gray-500 mt-0.5 truncate">
                      {contact.phone || 'মোবাইল নেই'} {contact.address ? `| ${contact.address}` : ''}
                    </p>
                  </div>
                </div>
                <ChevronRight size={18} className="text-gray-400 shrink-0" />
              </div>
            ))}
            </div>
            <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
          </>
        ) : (
          <EmptyState
            icon={activeTab === firstTab ? <User size={40} /> : <UserPlus size={40} />}
            title={`কোন ${getTabTitle()} পাওয়া যায়নি`}
            hint={`নিচের বাটনে ক্লিক করে নতুন ${getTabTitle()} যুক্ত করুন।`}
          />
        )}
      </main>

      <div className="fixed bottom-0 left-0 w-full bg-white border-t border-gray-200 p-2.5 z-50">
        <button onClick={() => setIsAddModalOpen(true)} className="w-full bg-da-depotBlue text-white py-3 rounded-xl font-bold shadow-md flex justify-center items-center gap-2 active:scale-95 transition">
          <Plus size={18}/> নতুন {getTabTitle()} যুক্ত করুন
        </button>
      </div>

      {/* Add Contact Modal */}
      {isAddModalOpen && (
        <div className="fixed inset-0 bg-black/50 z-[100] flex justify-center items-end sm:items-center backdrop-blur-sm">
          <div className="bg-da-depotBg w-full h-[85dvh] sm:h-auto sm:max-h-[90vh] sm:max-w-md lg:max-w-2xl sm:rounded-2xl rounded-t-2xl overflow-hidden flex flex-col shadow-2xl animate-in slide-in-from-bottom duration-300">
            <div className="bg-da-depotNavy text-white p-3 flex justify-between items-center shrink-0">
              <div className="flex items-center gap-2"><h2 className="font-bold text-lg">{getTabTitle()} যুক্ত করুন</h2><ModeBadge mode={storedAppMode()} /></div>
              <button onClick={() => setIsAddModalOpen(false)} className="p-1 bg-white/10 rounded-full hover:bg-white/20"><X size={20}/></button>
            </div>
            
            <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3">
              
              <button onClick={async () => {
                const nav: any = navigator as any;
                if (!nav.contacts?.select) {
                  showAppToast('এই ব্রাউজারে ফোনবুক থেকে আনা যায় না — নাম ও নম্বর হাতে লিখুন।', 'error');
                  return;
                }
                try {
                  const picked = await nav.contacts.select(['name', 'tel'], { multiple: false });
                  const c = picked?.[0];
                  if (c) setFormData((f) => ({ ...f, name: c.name?.[0] || f.name, mobile: String(c.tel?.[0] || '').replace(/[^0-9+]/g, '') || f.mobile }));
                } catch { /* ব্যবহারকারী বাতিল করেছেন */ }
              }} className="w-full bg-white border border-da-depotBlue text-da-depotBlue py-2.5 rounded-xl font-bold text-sm shadow-sm flex items-center justify-center gap-2 active:scale-95 transition">
                <Phone size={18}/> ফোনবুক থেকে আনুন
              </button>

              <div>
                <label className="text-xs font-bold text-gray-600 mb-1 block">{getTabTitle()}র নাম <span className="text-red-500">*</span></label>
                <input type="text" value={formData.name} onChange={e => setFormData({...formData, name: e.target.value})} placeholder={`${getTabTitle()}র নাম`} className="w-full border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" />
              </div>

              <div>
                <label className="text-xs font-bold text-gray-600 mb-1 block">মোবাইল নং <span className="text-red-500">*</span></label>
                <div className="flex bg-white border border-gray-300 rounded-lg overflow-hidden shadow-sm">
                  <div className="bg-gray-50 px-2 py-2 flex items-center gap-1 border-r text-sm font-bold text-gray-700">
                    <span className="text-red-500">●</span> +88
                  </div>
                  <input type="tel" value={formData.mobile} onChange={e => setFormData({...formData, mobile: e.target.value})} placeholder="মোবাইল নং" className="w-full p-2.5 outline-none text-sm" />
                </div>
              </div>

              {activeTab !== 'employee' && (
                <div>
                  <label className="text-xs font-bold text-gray-600 mb-1 block">ঠিকানা</label>
                  <input type="text" value={formData.address} onChange={e => setFormData({...formData, address: e.target.value})} placeholder="ঠিকানা" className="w-full border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" />
                </div>
              )}
            </div>

            <div className="p-3 bg-white border-t border-gray-200 shrink-0">
              <button onClick={handleSave} disabled={isSaving} className="w-full bg-da-depotBlue text-white py-3 rounded-xl font-bold shadow-md active:scale-95 transition flex justify-center items-center">
                {isSaving ? <Loader2 size={20} className="animate-spin" /> : 'সেভ করুন'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* যোগাযোগের বিস্তারিত — ডিলিট এই মোডালের ভিতরে */}
      {selectedContact && (
        <div className="fixed inset-0 bg-black/50 z-[100] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-2xl w-full max-w-sm overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="bg-da-depotNavy text-white p-3 flex justify-between items-center">
              <h2 className="font-bold text-sm flex items-center gap-2"><User size={16} /> {getTabTitle()}র বিস্তারিত</h2>
              <button onClick={() => setSelectedContact(null)} className="p-1 bg-white/20 rounded-full"><X size={16} /></button>
            </div>
            <div className="p-4 flex flex-col gap-3">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 bg-da-depotBg rounded-full flex items-center justify-center text-da-depotBlue shrink-0"><User size={24} /></div>
                <div className="min-w-0">
                  <h3 className="font-bold text-base text-gray-800 truncate">{selectedContact.name}</h3>
                  <p className="text-[11px] font-bold text-gray-500">{getTabTitle()}</p>
                </div>
              </div>
              <div className="bg-white rounded-xl border border-gray-200 p-3 space-y-2 text-xs">
                <div className={`flex justify-between gap-2 ${activeTab !== 'employee' ? 'border-b pb-1.5' : ''}`}>
                  <span className="text-gray-500 font-bold shrink-0">মোবাইল:</span>
                  <span className="font-bold text-gray-800 text-right">{selectedContact.phone || 'মোবাইল নেই'}</span>
                </div>
                {activeTab !== 'employee' && (
                  <div className="flex justify-between gap-2">
                    <span className="text-gray-500 font-bold shrink-0">ঠিকানা:</span>
                    <span className="font-bold text-gray-800 text-right">{selectedContact.address || 'ঠিকানা নেই'}</span>
                  </div>
                )}
              </div>
            </div>
            <div className="p-3 border-t bg-gray-50 flex gap-2">
              <button onClick={() => handleDelete(selectedContact.id)} disabled={deletingId !== null} className="bg-red-50 text-red-600 border border-red-200 px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1 active:scale-95 transition disabled:opacity-40">
                <Trash2 size={14} /> ডিলিট
              </button>
              <button onClick={() => setSelectedContact(null)} className="flex-1 bg-gray-800 text-white py-2 rounded-xl text-xs font-bold active:scale-95 transition">বন্ধ করুন</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}