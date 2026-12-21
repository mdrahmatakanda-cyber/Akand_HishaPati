import { useState, useEffect } from 'react';
import { 
  History, Phone, User, Users, 
  Truck, Contact, Search, X, Check, MessageSquare, 
  Info, Loader2
} from 'lucide-react';
import { toBangla, normalizeWaNumber, friendlyErrorMessage } from '../lib/utils';
import { useAppContext } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { showAppToast } from '../components/PremiumToast';
import { PageHeader, ModeBadge, storedAppMode, InfoTip } from '../components/ui';
import { demoCustomers, demoSuppliers, demoEmployees, demoDepotDealers, demoCompaniesList, demoForMode } from '../lib/demoData';

interface Props {
  onBack: () => void;
}

// ডেমো কন্টাক্ট ডেমো store থেকেই, মোড অনুযায়ী (fix16):
// ডিপোতে ডিলার/কোম্পানি/সাপ্লায়ার/কর্মচারী, দোকানে
// কাস্টমার/সাপ্লায়ার/কর্মচারী।
const demoContactsFor = (isDepot: boolean) => {
  const map = (rows: any[]) => rows.map((c: any) => ({ id: c.id, name: c.name || '', phone: c.phone || '' }));
  return {
    customer: isDepot ? [] : map(demoForMode(demoCustomers, false)),
    dealer: isDepot ? map(demoDepotDealers as any[]) : [],
    company: isDepot ? map(demoForMode(demoCompaniesList, true)) : [],
    employee: map(demoForMode(demoEmployees, isDepot)),
    supplier: map(demoForMode(demoSuppliers, isDepot)),
    phonebook: [] as any[],
  };
};

const templates = [
  "আসসালামু আলাইকুম, আপনার কাছে বাকি টাকা {due} রয়ে গেছে। অনুগ্রহ করে পরিশোধ করুন।",
  "নতুন স্টক এসেছে! আজই কিনুন।",
  "ঈদ মোবারক! আপনার ব্যবসা দিন দিন বৃদ্ধি পাক।"
];

export default function MarketingPage({ onBack }: Props) {
  const { isDemoMode } = useAppContext();
  const { activeBusiness } = useAuth();
  const isDepotBiz = isDemoMode ? storedAppMode() === 'depot' : activeBusiness?.type === 'depot';
  const [mobileNumber, setMobileNumber] = useState('');
  const [message, setMessage] = useState('');
  const [selectedContacts, setSelectedContacts] = useState<any[]>([]);

  // আসল মোডে Supabase থেকে কন্টাক্ট (ডেমু মোডে শুধু ডেমু ডাটা)
  const [realContacts, setRealContacts] = useState<Record<'customer' | 'dealer' | 'company' | 'employee' | 'supplier' | 'phonebook', any[]>>({
    customer: [], dealer: [], company: [], employee: [], supplier: [], phonebook: [],
  });

  const [contactsLoading, setContactsLoading] = useState(false);
  const [contactsError, setContactsError] = useState<string | null>(null);

  const fetchRealContacts = async () => {
    if (isDemoMode) { setContactsLoading(false); setContactsError(null); return; }
    if (!activeBusiness?.id) {
      setContactsLoading(false);
      setContactsError('ব্যবসা লোড হয়নি — কন্টাক্ট দেখানো যাচ্ছে না।');
      return;
    }
    setContactsLoading(true);
    setContactsError(null);
    try {
      // fix16: ডিপোতে ডিলার/কোম্পানি/সাপ্লায়ার/কর্মচারী; দোকানে
      // কাস্টমার/সাপ্লায়ার/কর্মচারী — সবই সক্রিয় ব্যবসার।
      const empty = Promise.resolve({ data: [] as any[], error: null });
      const [customers, dealers, companies, suppliers, employees] = await Promise.all([
        isDepotBiz ? empty : supabase.from('customers').select('*').eq('business_id', activeBusiness.id).is('deleted_at', null).order('created_at', { ascending: false }),
        isDepotBiz ? supabase.from('dealers').select('*').eq('business_id', activeBusiness.id).is('deleted_at', null).order('created_at', { ascending: false }) : empty,
        isDepotBiz ? supabase.from('companies').select('*').eq('business_id', activeBusiness.id).is('deleted_at', null).order('created_at', { ascending: false }) : empty,
        supabase.from('suppliers').select('*').eq('business_id', activeBusiness.id).is('deleted_at', null).order('created_at', { ascending: false }),
        supabase.from('employees').select('*').eq('business_id', activeBusiness.id).is('deleted_at', null).order('created_at', { ascending: false }),
      ]);
      const firstErr = [customers, dealers, companies, suppliers, employees].find((r: any) => r.error)?.error;
      if (firstErr) throw firstErr;
      const mapContact = (c: any) => ({ id: c.id, name: c.name || '', phone: c.phone || '' });
      setRealContacts({
        customer: ((customers as any).data || []).map(mapContact),
        dealer: ((dealers as any).data || []).map(mapContact),
        company: ((companies as any).data || []).map(mapContact),
        supplier: (suppliers.data || []).map(mapContact),
        employee: (employees.data || []).map(mapContact),
        phonebook: [], // ফোনবুকের কোনো আসল সোর্স নেই
      });
    } catch (error) {
      console.error('Marketing contacts fetch error:', error);
      setContactsError(friendlyErrorMessage(error, 'কন্টাক্ট লোড করা যায়নি — আবার চেষ্টা করুন।'));
    } finally {
      setContactsLoading(false);
    }
  };

  useEffect(() => {
    void fetchRealContacts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDemoMode, activeBusiness?.id]);

  // মডাল স্টেট
  const [isContactModalOpen, setIsContactModalOpen] = useState(false);
  const [isHistoryModalOpen, setIsHistoryModalOpen] = useState(false);
  const [contactType, setContactType] = useState<'customer' | 'dealer' | 'company' | 'employee' | 'supplier' | 'phonebook'>('customer');
  const [searchQuery, setSearchQuery] = useState('');

  const showError = (message: string) => showAppToast(message, 'error'); // ধাপ ৫: global toast

  // WhatsApp কিউ — একবারে একজন করে খোলা হয়
  const [waQueue, setWaQueue] = useState<string[]>([]);
  const [waOpened, setWaOpened] = useState(0);

  // ক্যারেক্টার কাউন্ট
  const charCount = message.length;

  // কন্টাক্ট সিলেক্ট হ্যান্ডলার
  const openContactModal = (type: typeof contactType) => {
    setContactType(type);
    setSearchQuery('');
    setIsContactModalOpen(true);
  };

  const toggleContact = (contact: any) => {
    const isSelected = selectedContacts.find(c => c.phone === contact.phone);
    if (isSelected) {
      setSelectedContacts(selectedContacts.filter(c => c.phone !== contact.phone));
    } else {
      setSelectedContacts([...selectedContacts, contact]);
    }
  };

  const handleConfirmContacts = () => {
    // সিলেক্ট করা কন্টাক্টের ফোন নম্বরগুলো কমা দিয়ে মোবাইল নম্বর বক্সে বসিয়ে দেওয়া
    const numbers = selectedContacts.map(c => c.phone).join(', ');
    setMobileNumber(prev => prev ? `${prev}, ${numbers}` : numbers);
    setIsContactModalOpen(false);
  };


  const openWaChat = (waNumber: string) => {
    window.open(`https://wa.me/${waNumber}?text=${encodeURIComponent(message)}`, '_blank');
  };

  // WhatsApp দিয়ে পাঠানো — অ্যাপ নিজে কিছু পাঠায় না, শুধু WhatsApp খুলে দেয়;
  // মেসেজ পাঠাতে হয় ব্যবহারকারীকে, WhatsApp-এর ভেতরে
  const handleSendWhatsApp = () => {
    const rawNumbers = [
      ...mobileNumber.split(',').map(s => s.trim()).filter(Boolean),
      ...selectedContacts.map(c => c.phone),
    ];
    const numbers = Array.from(new Set(rawNumbers.map(normalizeWaNumber).filter((n): n is string => !!n)));
    if (numbers.length === 0) return showError('মোবাইল নম্বর দিন অথবা কন্টাক্ট সিলেক্ট করুন');
    if (!message.trim()) return showError('মেসেজ লিখুন');

    setWaQueue(numbers);
    setWaOpened(1);
    openWaChat(numbers[0]);
    // মেসেজ মোছা হয় না — সব নম্বর শেষ না হওয়া পর্যন্ত মেসেজটি থাকবে
  };

  const openNextWa = () => {
    const next = waQueue[waOpened];
    if (!next) return;
    openWaChat(next);
    setWaOpened(prev => prev + 1);
  };

  const insertTemplate = (text: string) => {
    setMessage(text);
  };

  // ডেমু মোডে ডেমু কন্টাক্ট, আসল মোডে Supabase থেকে আসা কন্টাক্ট
  const contactSource = isDemoMode ? demoContactsFor(isDepotBiz) : realContacts;
  const filteredContacts = contactSource[contactType].filter(c => 
    c.name.includes(searchQuery) || c.phone.includes(searchQuery)
  );

  return (
    <div className="h-[100dvh] bg-da-depotBg text-da-textDark font-serif flex flex-col overflow-hidden w-full relative">
      
      {/* হেডার */}
      <PageHeader title="WhatsApp মার্কেটিং" onBack={onBack} onHelp={() => showAppToast('বার্তা তৈরি করে WhatsApp-এ পাঠানোর জন্য খুলবে — অ্যাপ নিজে পাঠায় না, পাঠানো বোতাম আপনাকেই চাপতে হবে।', 'success')} right={<button onClick={() => setIsHistoryModalOpen(true)} className="flex items-center gap-1.5 px-3 py-1.5 border border-white/30 rounded-lg text-xs font-bold bg-white/10 hover:bg-white/20 transition"><History size={14} /> হিস্ট্রি</button>} />

      <main className="flex-1 overflow-y-auto p-2.5 flex flex-col gap-3 pb-8">
        
        {/* মোবাইল নম্বর ইনপুট */}
        <div className="relative">
          <label className="absolute -top-2 left-3 bg-da-depotBg px-1 text-[11px] font-bold text-gray-600">মোবাইল নম্বর</label>
          <div className="flex items-center bg-white border-2 border-gray-800 rounded-lg px-3 py-2">
            <Phone size={18} className="text-gray-500 mr-2" />
            <input 
              type="text" 
              value={mobileNumber}
              onChange={(e) => setMobileNumber(e.target.value)}
              placeholder="একাধিক নম্বরের জন্য কমা (,) ব্যবহার করুন" 
              className="w-full outline-none text-sm font-bold text-gray-800 placeholder-gray-400 bg-transparent" 
            />
          </div>
        </div>

        {/* কন্টাক্ট ক্যাটাগরি বাটন */}
        <div>
          <p className="text-xs font-bold text-gray-700 mb-1.5">নম্বর নির্বাচন করুন</p>
          <div className="grid grid-cols-4 gap-2">
            {isDepotBiz ? (<>
            <ContactButton icon={User} label="ডিলার" onClick={() => openContactModal('dealer')} />
            <ContactButton icon={Users} label="কোম্পানি" onClick={() => openContactModal('company')} />
            <ContactButton icon={Truck} label="সাপ্লায়ার" onClick={() => openContactModal('supplier')} />
            <ContactButton icon={Contact} label="কর্মচারী" onClick={() => openContactModal('employee')} />
            </>) : (<>
            <ContactButton icon={User} label="কাস্টমার" onClick={() => openContactModal('customer')} />
            <ContactButton icon={Users} label="কর্মচারী" onClick={() => openContactModal('employee')} />
            <ContactButton icon={Truck} label="সাপ্লায়ার" onClick={() => openContactModal('supplier')} />
            <ContactButton icon={Contact} label="ফোনবুক" onClick={() => openContactModal('phonebook')} />
            </>)}
          </div>
        </div>

        {/* কুইক টেমপ্লেট */}
        <div className="mt-1">
          <p className="text-xs font-bold text-gray-700 mb-1.5">কুইক টেমপ্লেট</p>
          <div className="flex overflow-x-auto scrollbar-hide gap-2 pb-1">
            {templates.map((t, idx) => (
              <button 
                key={idx} 
                onClick={() => insertTemplate(t)}
                className="bg-white border border-gray-300 text-gray-600 px-3 py-1 rounded-full text-[11px] font-bold whitespace-nowrap shadow-sm active:scale-95 transition hover:border-da-depotBlue"
              >
                {t.substring(0, 20)}...
              </button>
            ))}
          </div>
        </div>

        {/* মেসেজ বক্স */}
        <div className="relative mt-1">
          <textarea 
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="আপনার মেসেজ লিখুন..." 
            className="w-full bg-white border border-gray-300 rounded-lg p-3 text-sm outline-none focus:border-da-depotBlue min-h-[120px] shadow-sm pb-10"
          ></textarea>
          
          <div className="absolute bottom-2 right-3 text-right">
            <p className="text-[11px] text-gray-500 font-bold">- আকন্দ হিসাবপাতি</p>
            <p className="text-[11px] text-gray-500">({toBangla('01774188741')})</p>
          </div>
        </div>

        {/* ক্যারেক্টার কাউন্ট */}
        <div className="flex justify-between items-center text-[11px] text-gray-500 font-bold px-1">
          <span>({toBangla(charCount)} ক্যারেক্টার)</span>
          {selectedContacts.length > 0 && (
            <span className="text-da-depotBlue">{toBangla(selectedContacts.length)} জন সিলেক্টেড</span>
          )}
        </div>

        {/* WhatsApp নোটিস */}
        <div className="flex items-center gap-1 text-xs font-bold text-green-800">
          <span>WhatsApp-এ পাঠানো হবে</span>
          <InfoTip text="নম্বর খুললে WhatsApp-এ মেসেজটি তৈরি থাকবে, পাঠাতে হবে আপনাকেই।" />
        </div>

        {/* অ্যাকশন বাটন */}
        <div className="flex gap-2 mt-1">
          <button 
            onClick={handleSendWhatsApp}
            className="flex-1 bg-[#25D366] text-white py-2.5 rounded-xl font-bold text-sm shadow-md flex items-center justify-center gap-2 active:scale-95 transition"
          >
            <MessageSquare size={18} /> WhatsApp-এ পাঠান
          </button>
        </div>

        {/* WhatsApp কিউ — একবারে একজন করে */}
        {waQueue.length > 0 && (
          <div className="bg-green-50 border border-green-200 rounded-xl p-3 shadow-sm">
            <p className="text-xs font-bold text-green-800">
              WhatsApp খোলা হয়েছে — {toBangla(waOpened)} / {toBangla(waQueue.length)} নম্বর
            </p>
            <InfoTip text="WhatsApp-এ মেসেজটি পাঠিয়ে দিন, তারপর পরের নম্বর খুলুন। মেসেজ পাঠানো হয়েছে কি না, তা অ্যাপটি জানে না।" />
            <div className="flex gap-2 mt-2">
              {waOpened < waQueue.length ? (
                <button onClick={openNextWa} className="flex-1 bg-[#25D366] text-white py-2 rounded-xl font-bold text-sm active:scale-95 transition">
                  পরের নম্বর খুলুন ({toBangla(waQueue.length - waOpened)} বাকি)
                </button>
              ) : (
                <p className="flex-1 text-xs font-bold text-green-800 py-2 text-center">সব নম্বর খোলা হয়েছে।</p>
              )}
              <button onClick={() => { setWaQueue([]); setWaOpened(0); }} className="px-3 py-2 bg-white border border-gray-300 rounded-xl font-bold text-sm text-gray-700">শেষ করুন</button>
            </div>
          </div>
        )}

      </main>

      {/* ================= মডাল: কন্টাক্ট সিলেক্ট ================= */}
      {isContactModalOpen && (
        <div className="fixed inset-0 bg-black/50 z-[100] flex justify-center items-end sm:items-center backdrop-blur-sm">
          <div className="bg-white w-full h-[85dvh] sm:h-[80vh] sm:max-w-md lg:max-w-2xl sm:rounded-2xl rounded-t-2xl overflow-hidden flex flex-col shadow-2xl animate-in slide-in-from-bottom duration-300">
            
            <div className="p-4 border-b border-gray-100 flex justify-between items-center shrink-0">
              <h2 className="font-bold text-gray-700 text-base">কন্টাক্ট সিলেক্ট করুন</h2>
              <button onClick={() => setIsContactModalOpen(false)} className="p-1 bg-gray-100 rounded-full text-gray-500"><X size={18}/></button>
            </div>

            {/* সার্চ */}
            <div className="p-3 shrink-0">
              <div className="flex items-center bg-white border border-gray-300 rounded-lg px-3 py-2">
                <Search size={18} className="text-gray-400 mr-2" />
                <input 
                  type="text" 
                  placeholder="খোঁজ করুন..." 
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full outline-none text-sm bg-transparent" 
                />
              </div>
            </div>

            {/* লিস্ট */}
            <div className="flex-1 overflow-y-auto px-3 pb-3 flex flex-col gap-1">
              {!isDemoMode && contactsLoading ? (
                <div className="flex flex-col items-center justify-center text-gray-400 mt-10 gap-2">
                  <Loader2 size={28} className="animate-spin text-da-depotBlue" />
                  <p className="text-sm font-bold">কন্টাক্ট লোড হচ্ছে...</p>
                </div>
              ) : !isDemoMode && contactsError ? (
                <div className="text-center mt-10 px-4">
                  <p className="text-sm font-bold text-red-600">{contactsError}</p>
                  <button onClick={() => void fetchRealContacts()} className="mt-3 bg-da-depotBlue text-white px-4 py-2 rounded-xl font-bold text-sm active:scale-95 transition">আবার চেষ্টা করুন</button>
                </div>
              ) : filteredContacts.length === 0 ? (
                <div className="text-center text-gray-400 mt-10 text-sm">কোনো কন্টাক্ট পাওয়া যায়নি</div>
              ) : (
                filteredContacts.map(contact => {
                  const isSelected = selectedContacts.some(c => c.phone === contact.phone);
                  return (
                    <div 
                      key={contact.id} 
                      onClick={() => toggleContact(contact)}
                      className={`flex items-center justify-between p-2.5 rounded-lg cursor-pointer border transition ${isSelected ? 'bg-da-depotBg border-da-depotBlue' : 'bg-white border-gray-200 hover:bg-gray-50'}`}
                    >
                      <div>
                        <p className="font-bold text-sm text-gray-800">{contact.name}</p>
                        <p className="text-xs text-gray-500">{toBangla(contact.phone)}</p>
                      </div>
                      <div className={`w-5 h-5 rounded border flex items-center justify-center ${isSelected ? 'bg-da-depotBlue border-da-depotBlue' : 'border-gray-300'}`}>
                        {isSelected && <Check size={14} className="text-white" />}
                      </div>
                    </div>
                  )
                })
              )}
            </div>

            {/* লিমিট ওয়ার্নিং (স্ক্রিনশট ১ এর মতো) */}
            {selectedContacts.length >= 10 && (
              <div className="mx-3 mb-2 p-2 border-2 border-dashed border-da-depotBlue rounded-lg bg-da-depotBg text-center flex flex-col items-center justify-center gap-1">
                <p className="text-xs font-bold text-red-500 flex items-center gap-1"><Info size={14}/> আপনি ১০ জনের লিমিট অতিক্রম করেছেন!</p>
                <p className="text-[11px] text-da-depotBlue font-bold">সাবস্ক্রিপশন আপগ্রেড করুন ➔</p>
              </div>
            )}

            {/* বাটন */}
            <div className="p-3 border-t border-gray-100 flex gap-2 shrink-0">
              <button onClick={() => setIsContactModalOpen(false)} className="flex-1 bg-white border border-gray-300 text-gray-700 py-2.5 rounded-xl font-bold shadow-sm">বন্ধ করুন</button>
              <button onClick={handleConfirmContacts} className="flex-1 bg-da-depotBlue text-white py-2.5 rounded-xl font-bold shadow-md">
                নিশ্চিত করুন ({toBangla(selectedContacts.length)})
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= মডাল: মেসেজ হিস্ট্রি ================= */}
      {isHistoryModalOpen && (
        <div className="fixed inset-0 bg-black/50 z-[100] flex justify-center items-end sm:items-center backdrop-blur-sm">
          <div className="bg-white w-full h-[70dvh] sm:h-[60vh] sm:max-w-md lg:max-w-2xl sm:rounded-2xl rounded-t-2xl overflow-hidden flex flex-col shadow-2xl animate-in slide-in-from-bottom duration-300">
            <div className="p-4 border-b border-gray-100 flex justify-between items-center bg-da-depotNavy text-white shrink-0">
              <h2 className="font-bold text-base flex items-center gap-2"><History size={18}/> মেসেজ হিস্ট্রি <ModeBadge mode={storedAppMode()} /></h2>
              <button onClick={() => setIsHistoryModalOpen(false)} className="p-1 bg-white/20 rounded-full"><X size={18}/></button>
            </div>
            
            <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-2">
              <div className="text-center text-gray-400 mt-10 text-sm">এখনো কোনো বার্তার ইতিহাস নেই</div>
            </div>
          </div>
        </div>
      )}


    </div>
  );
}

// কন্টাক্ট ক্যাটাগরি বাটন কম্পোনেন্ট
function ContactButton({ icon: Icon, label, onClick }: { icon: any, label: string, onClick: () => void }) {
  return (
    <button onClick={onClick} className="bg-white border border-gray-300 rounded-xl p-2 flex flex-col items-center justify-center gap-1.5 shadow-sm active:scale-95 transition hover:border-da-depotBlue">
      <div className="w-10 h-10 bg-gray-50 rounded-full flex items-center justify-center">
        <Icon size={20} className="text-gray-600" />
      </div>
      <span className="text-[11px] font-bold text-gray-700">{label}</span>
    </button>
  );
}