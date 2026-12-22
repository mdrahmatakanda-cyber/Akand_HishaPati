import { useState, useEffect, useRef } from 'react';
import { 
  ArrowLeft, Printer, 
  Plus, CheckCircle2, X, Settings, 
  Trash2, Star, Save,
  FileText, LayoutTemplate, ReceiptText, ChevronRight, Eye, Loader2, Image as ImageIcon
} from 'lucide-react';
import { toBangla, formatDate } from '../lib/utils';
import { useAuth } from '../context/AuthContext';
import { useAppContext } from '../context/AppContext';
import { supabase } from '../lib/supabase';
import { uploadImageToSupabase } from '../lib/upload';
import { showAppToast } from '../components/PremiumToast';
import { ReceiptModal, DEFAULT_RECEIPT_SETTINGS, getMergedReceiptSettings, formatReceiptNumber, type ReceiptSettings, type ReceiptTypeKey, type ReceiptData } from './ReceiptModal';
import { PageHeader, ModeBadge, storedAppMode, InfoTip } from '../components/ui';

interface Props {
  onBack: () => void;
  onNavigate?: (screen: string) => void;
}

interface PrinterDevice {
  id: number;
  name: string;
  isDefault: boolean;
  paperSize: '58mm' | '80mm';
}

export default function PrinterPage({ onBack, onNavigate }: Props) {
  const { activeBusiness } = useAuth();
  const { isDemoMode } = useAppContext();
  // ডেমো মোডে আসল DB-তে পড়া/লেখা সম্পূর্ণ বন্ধ — সেটিংস শুধু
  // এই ডিভাইসের local/demo সংরক্ষণে থাকে, লোগো আপলোডও হয় না।
  const demoSettingsKey = 'receipt_settings_demo';
  const [printers, setPrinters] = useState<PrinterDevice[]>([]);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [editingPrinterId, setEditingPrinterId] = useState<number | null>(null);

  // ✅ নতুন স্টেট সমূহ
  const showToast = showAppToast; // ধাপ ৫: global toast একটাই
  
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isSavingSettings, setIsSavingSettings] = useState(false);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<'common' | 'by_type'>('common');
  const [activeReceiptTab, setActiveReceiptTab] = useState<ReceiptTypeKey>('sale');
  const [invoiceFormat, setInvoiceFormat] = useState<'A4' | 'A5' | 'custom'>('A4');
  const [receiptSettings, setReceiptSettings] = useState<ReceiptSettings>(() => getMergedReceiptSettings(null, activeBusiness));
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreviewUrl, setLogoPreviewUrl] = useState<string>('');
  const logoInputRef = useRef<HTMLInputElement>(null);

  const normalizeFormat = (f: any): 'A4' | 'A5' | 'custom' => (f === 'A5' || f === 'custom' ? f : 'A4');

  useEffect(() => {
    if (isDemoMode) {
      try {
        const demoSaved = localStorage.getItem(demoSettingsKey);
        const merged = getMergedReceiptSettings(demoSaved ? JSON.parse(demoSaved) : null, activeBusiness);
        const fmt = normalizeFormat(merged.format);
        setReceiptSettings({ ...merged, format: fmt });
        setInvoiceFormat(fmt);
      } catch {
        setReceiptSettings(getMergedReceiptSettings(null, activeBusiness));
      }
      return;
    }
    if (!activeBusiness?.id) return;
    const loadFromSupabase = async () => {
      try {
        const localSaved = localStorage.getItem(`receipt_settings_${activeBusiness.id}`);
        if (localSaved) {
          const mergedLocal = getMergedReceiptSettings(JSON.parse(localSaved), activeBusiness);
          const safeLocalFmt = normalizeFormat(mergedLocal.format);
          setReceiptSettings({ ...mergedLocal, format: safeLocalFmt });
          setInvoiceFormat(safeLocalFmt);
        } else {
          setReceiptSettings(getMergedReceiptSettings(null, activeBusiness));
        }

        const { data, error } = await supabase
          .from('businesses')
          .select('receipt_settings')
          .eq('id', activeBusiness.id)
          .single();

        if (!error && data?.receipt_settings && Object.keys(data.receipt_settings).length > 0) {
          const mergedCloud = getMergedReceiptSettings(data.receipt_settings, activeBusiness);
          const safeCloudFmt = normalizeFormat(mergedCloud.format);
          setReceiptSettings({ ...mergedCloud, format: safeCloudFmt });
          setInvoiceFormat(safeCloudFmt);
          localStorage.setItem(`receipt_settings_${activeBusiness.id}`, JSON.stringify({ ...mergedCloud, format: safeCloudFmt }));
        }
      } catch (err) {
        console.error('Receipt settings load error:', err);
      }
    };
    loadFromSupabase();
  }, [activeBusiness?.id, isDemoMode]);

  const handleSaveSettings = async () => {
    if (isDemoMode) {
      // ডেমো: আপলোড/DB লেখা একদম নয় — শুধু local/demo state।
      // লোগোর object URL সংরক্ষণে রাখা হয় না (রিলোডে মরে যেত);
      // এই সেশনে প্রিভিউতে দেখা যাবে।
      const dataToSave: ReceiptSettings = {
        ...receiptSettings,
        shopLogoUrl: logoFile ? '' : (receiptSettings.shopLogoUrl || ''),
        format: invoiceFormat,
      };
      try { localStorage.setItem(demoSettingsKey, JSON.stringify(dataToSave)); } catch { /* ignore */ }
      setReceiptSettings(logoFile ? { ...dataToSave, shopLogoUrl: logoPreviewUrl } : dataToSave);
      setLogoFile(null);
      showToast('ডেমো মোডে সেটিংস শুধু এই ডিভাইসে সেভ হয়েছে — আসল ডাটাবেজে লেখা হয়নি।', 'success');
      setIsSettingsOpen(false);
      return;
    }
    if (!activeBusiness?.id) return showToast('বিজনেস পাওয়া যায়নি!', 'error');
    setIsSavingSettings(true);
    try {
      let finalLogoUrl = receiptSettings.shopLogoUrl || '';
      if (logoFile) {
        finalLogoUrl = await uploadImageToSupabase(logoFile, 'logos');
      }

      const dataToSave: ReceiptSettings = { ...receiptSettings, shopLogoUrl: finalLogoUrl, format: invoiceFormat };
      const { data: updRows, error } = await supabase
        .from('businesses')
        .update({ receipt_settings: dataToSave })
        .eq('id', activeBusiness.id)
        .select('id');
      if (error) throw error;
      if (!updRows || updRows.length === 0) throw new Error('সেটিংস সেভ হয়েছে কি না নিশ্চিত হওয়া যায়নি — আবার চেষ্টা করুন।');

      localStorage.setItem(`receipt_settings_${activeBusiness.id}`, JSON.stringify(dataToSave));
      setReceiptSettings(dataToSave);
      setLogoFile(null);
      setLogoPreviewUrl('');
      showToast('রিসিপ্ট সেটিংস ক্লাউডে সেভ হয়েছে!', 'success');
      setIsSettingsOpen(false);
    } catch (err: any) {
      showToast('সেভ করতে সমস্যা হয়েছে: ' + err.message, 'error');
    } finally {
      setIsSavingSettings(false);
    }
  };

  const updateTypeConfig = (key: keyof typeof DEFAULT_RECEIPT_SETTINGS.types.sale, val: any) => {
    setReceiptSettings(prev => ({
      ...prev,
      types: {
        ...prev.types,
        [activeReceiptTab]: { ...prev.types[activeReceiptTab], [key]: val }
      }
    }));
  };

  const getSampleReceiptData = (rType: ReceiptTypeKey): ReceiptData => {
    const cfg = receiptSettings.types[rType];
    const isExp = rType === 'expense';
    return {
      type: rType,
      invoiceNo: formatReceiptNumber(cfg, undefined, receiptSettings.badgeText),
      date: formatDate(new Date()),
      status: isExp ? 'পরিশোধিত' : 'আংশিক জমা',
      shopName: receiptSettings.shopName,
      shopAddress: receiptSettings.shopAddress,
      shopPhone: receiptSettings.shopPhone,
      shopEmail: receiptSettings.shopEmail,
      shopLogoUrl: receiptSettings.shopLogoUrl,
      shopDescription: receiptSettings.shopTagline,
      customerName: isExp ? 'অফিস ভাড়া ও স্টাফ খরচ' : rType === 'purchase' ? 'নিউজা এগ্রো কোম্পানি' : 'মেসার্স ভাই ভাই ট্রেডার্স',
      proprietor: 'মোঃ করিম মিয়া',
      customerPhone: '01711-000000',
      customerAddress: 'গাজীপুর সদর',
      marketName: 'চৌরাস্তা বাজার',
      officerName: 'রফিকুল ইসলাম',
      officerPhone: '01811-000000',
      officerEmail: 'officer@hishabpati.com',
      receiptTime: '১২:৩০ PM',
      vehicleNo: 'ঢাকা মেট্রো-ট ১১-২২৩৩',
      driverName: 'সোহেল রানা',
      driverPhone: '01911-000000',
      transportRent: isExp ? 0 : 1200,
      items: isExp
        ? [{ id: '1', name: 'গুদাম ভাড়া (মাসিক)', quantity: 1, unit: 'মাস', unitPrice: 15000, totalPrice: 15000 }]
        : [
            { id: '1', name: 'ব্রয়লার স্টার্টার ফিড (৫০ কেজি)', category: 'ফিড', companyName: 'নিউজা', quantity: 20, unit: 'বস্তা', unitPrice: 2800, totalPrice: 56000 },
            { id: '2', name: 'লেয়ার লে-১ ফিড (৫০ কেজি)', category: 'ফিড', companyName: 'প্যারাগন', quantity: 10, unit: 'বস্তা', unitPrice: 2600, totalPrice: 26000 },
          ],
      totalBags: isExp ? 0 : 30,
      totalPieces: 0,
      subtotal: isExp ? 15000 : 82000,
      discount: 0,
      grandTotal: isExp ? 15000 : 82000,
      paidAmount: isExp ? 15000 : 50000,
      dueAmount: isExp ? 0 : 32000,
      previousDue: 12000,
      paidInWords: isExp ? 'পনেরো হাজার টাকা মাত্র' : 'পঞ্চাশ হাজার টাকা মাত্র',
      note: 'নমুনা রিসিপ্ট প্রিভিউ',
      batch: 'B-204',
      challan: 'CH-889',
    };
  };

  const handleRemove = (id: number) => {
    if (!window.confirm('এই প্রিন্টার সরানো হবে। নিশ্চিত তো?')) return false;
    setPrinters(printers.filter(p => p.id !== id));
    showToast('প্রিন্টার ডিসকানেক্ট করা হয়েছে!', 'success');
  };

  const editingPrinter = printers.find(p => p.id === editingPrinterId) || null;
  const setDefault = (id: number) => setPrinters(printers.map(p => ({ ...p, isDefault: p.id === id })));
  const togglePaperSize = (id: number) => setPrinters(printers.map(p => p.id === id ? { ...p, paperSize: p.paperSize === '58mm' ? '80mm' : '58mm' } : p));

  return (
    <div className="h-[100dvh] bg-da-depotBg text-da-textDark font-serif flex flex-col overflow-hidden w-full relative">
      

      <PageHeader title="প্রিন্টার ও রিসিপ্ট" onBack={onBack} onHelp={() => onNavigate ? onNavigate('help') : showToast(isDemoMode ? 'ডেমো মোডে সেটিংস শুধু এই ডিভাইসে থাকে — আসল ডাটাবেজে লেখা হয় না।' : 'রিসিপ্ট সেটিংস এখান থেকেই বদলান — সেভ ক্লাউডে থাকে।')} />

      <main className="flex-1 overflow-y-auto p-3 flex flex-col gap-4 pb-24">
        
        {/* ✅ রিসিপ্ট সেটিংস ওপেন করার সুন্দর বাটন কার্ড */}
        <div 
          onClick={() => setIsSettingsOpen(true)}
          className="bg-white rounded-xl p-4 border border-gray-200 shadow-sm flex items-center justify-between cursor-pointer active:scale-[0.98] transition-transform"
        >
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 bg-da-depotBg text-da-depotBlue rounded-full flex items-center justify-center shrink-0">
              <ReceiptText size={24} />
            </div>
            <div>
              <h2 className="font-bold text-base text-gray-800">রিসিপ্ট সেটিংস</h2>
            </div>
          </div>
          <ChevronRight size={20} className="text-gray-400" />
        </div>

        {/* প্রিন্টার লিস্ট সেকশন */}
        <div className="flex justify-between items-center mt-2 border-b pb-2">
          <h2 className="font-bold text-sm text-gray-800">সংযুক্ত প্রিন্টারসমূহ</h2>
          {printers.length > 0 && (
            <button onClick={() => setIsAddModalOpen(true)} className="bg-da-depotBlue text-white px-3 py-1 rounded-lg font-bold text-xs flex items-center gap-1 active:scale-95 shadow-sm">
              <Plus size={14}/> নতুন
            </button>
          )}
        </div>
        
        {printers.length === 0 ? (
          <div className="bg-white border border-gray-200 rounded-xl p-6 shadow-sm flex flex-col items-center justify-center text-center">
            <div className="w-20 h-20 bg-gray-100 rounded-full flex items-center justify-center mb-4"><Printer size={40} className="text-gray-400" /></div>
            <h3 className="font-bold text-gray-700 mb-1">কোনো প্রিন্টার সংযুক্ত নেই</h3>
            <button onClick={() => setIsAddModalOpen(true)} className="mt-3 bg-da-depotBlue text-white px-6 py-2.5 rounded-lg font-bold text-sm shadow-md active:scale-95 transition">প্রিন্টার যোগ করুন</button>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {printers.map(printer => (
              <div key={printer.id} className="bg-white border border-gray-200 rounded-xl p-3 shadow-sm flex flex-col gap-3">
                <div className="flex justify-between items-start">
                  <div className="flex items-center gap-3">
                    <div className={`w-10 h-10 rounded-full flex items-center justify-center ${printer.isDefault ? 'bg-green-100 text-green-600' : 'bg-gray-100 text-gray-500'}`}><Printer size={20} /></div>
                    <div>
                      <h3 className="font-bold text-sm text-gray-800 flex items-center gap-2">{printer.name} {printer.isDefault && <span className="bg-green-500 text-white text-[11px] px-1.5 py-0.5 rounded">ডিফল্ট</span>}</h3>
                      <p className="text-[11px] text-green-600 font-bold flex items-center gap-1 mt-0.5"><CheckCircle2 size={12}/> কানেক্টেড</p>
                    </div>
                  </div>
                  <button onClick={() => setEditingPrinterId(printer.id)} className="flex items-center gap-1 text-da-depotBlue bg-da-depotBlue/10 px-2 py-1 rounded-md text-[11px] font-bold active:scale-95 transition"><Settings size={12}/> এডিট</button>
                </div>
                <div className="flex gap-2 border-t border-gray-100 pt-2">
                  {!printer.isDefault && <button onClick={() => setDefault(printer.id)} className="flex-1 border text-gray-600 py-1.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1"><Star size={14}/> ডিফল্ট</button>}
                  <button onClick={() => togglePaperSize(printer.id)} className="flex-1 border text-gray-600 py-1.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1"><Settings size={14}/> {toBangla(printer.paperSize === '58mm' ? '৫৮' : '৮০')} মিমি</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>

      {/* ================= মডাল: প্রিন্টার এডিট (ডিলিট/ডিসকানেক্ট ভিতরে) ================= */}
      {editingPrinter && (
        <div className="fixed inset-0 bg-black/50 z-[100] flex justify-center items-end sm:items-center backdrop-blur-sm">
          <div className="bg-white w-full sm:max-w-md sm:rounded-2xl rounded-t-2xl overflow-hidden flex flex-col shadow-2xl animate-in slide-in-from-bottom duration-300">
            <div className="bg-white p-4 flex justify-between items-center border-b shrink-0">
              <h2 className="font-bold text-base text-gray-800">প্রিন্টার এডিট</h2>
              <button onClick={() => setEditingPrinterId(null)} className="p-1 bg-gray-200 rounded-full hover:bg-gray-300"><X size={18}/></button>
            </div>
            <div className="p-4 flex flex-col gap-3">
              <div className="flex items-center gap-3">
                <div className={`w-10 h-10 rounded-full flex items-center justify-center ${editingPrinter.isDefault ? 'bg-green-100 text-green-600' : 'bg-gray-100 text-gray-500'}`}><Printer size={20} /></div>
                <div>
                  <h3 className="font-bold text-sm text-gray-800 flex items-center gap-2">{editingPrinter.name} {editingPrinter.isDefault && <span className="bg-green-500 text-white text-[11px] px-1.5 py-0.5 rounded">ডিফল্ট</span>}</h3>
                  <p className="text-[11px] text-green-600 font-bold flex items-center gap-1 mt-0.5"><CheckCircle2 size={12}/> কানেক্টেড</p>
                </div>
              </div>
              <div className="flex gap-2">
                {!editingPrinter.isDefault && <button onClick={() => setDefault(editingPrinter.id)} className="flex-1 border text-gray-600 py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1"><Star size={14}/> ডিফল্ট করুন</button>}
                <button onClick={() => togglePaperSize(editingPrinter.id)} className="flex-1 border text-gray-600 py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1"><Settings size={14}/> {toBangla(editingPrinter.paperSize === '58mm' ? '৫৮' : '৮০')} মিমি</button>
              </div>
            </div>
            <div className="p-3 bg-white border-t flex gap-2 shrink-0">
              <button onClick={() => { if (handleRemove(editingPrinter.id) !== false) setEditingPrinterId(null); }} className="flex items-center justify-center gap-1 border border-red-200 text-red-600 bg-red-50 px-3 py-2.5 rounded-xl font-bold active:scale-95 transition"><Trash2 size={14} /> ডিলিট</button>
              <button onClick={() => setEditingPrinterId(null)} className="flex-1 bg-gray-100 text-gray-700 py-2.5 rounded-xl font-bold shadow-sm text-sm">বন্ধ করুন</button>
            </div>
          </div>
        </div>
      )}

      {/* ================= মডাল: প্রিন্টার যোগ করুন ================= */}
      {isAddModalOpen && (
        <div className="fixed inset-0 bg-black/50 z-[100] flex justify-center items-end sm:items-center backdrop-blur-sm">
          <div className="bg-da-depotBg w-full h-[90dvh] sm:h-auto sm:max-h-[90vh] sm:max-w-md lg:max-w-2xl sm:rounded-2xl rounded-t-2xl overflow-hidden flex flex-col shadow-2xl animate-in slide-in-from-bottom duration-300">
            <div className="bg-white p-4 flex justify-between items-center border-b shrink-0">
              <h2 className="font-bold text-base text-gray-800">প্রিন্টার যোগ করুন</h2>
              <button onClick={() => setIsAddModalOpen(false)} className="p-1 bg-gray-200 rounded-full hover:bg-gray-300"><X size={18}/></button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3">
              {/* ব্রাউজার থেকে প্রিন্টার খোঁজার সুবিধা নেই — কোনো ভুয়া ডিভাইস দেখানো হয় না */}
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 shadow-sm flex gap-3">
                <Printer size={24} className="text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <h3 className="font-bold text-sm text-amber-800">প্রিন্টার খোঁজা যাবে না</h3>
<InfoTip text="ব্রাউজার থেকে Bluetooth/USB প্রিন্টার খোঁজার সুবিধা এখনো নেই, তাই এখানে কোনো প্রিন্টার দেখানো হচ্ছে না। প্রিন্টার সংযোগের ব্যবস্থা যুক্ত হলে এখান থেকে প্রিন্টার যোগ করা যাবে।" />
                </div>
              </div>
            </div>
            <div className="p-3 bg-white border-t flex gap-2 shrink-0">
              <button onClick={() => setIsAddModalOpen(false)} className="flex-1 bg-gray-100 text-gray-700 py-2.5 rounded-xl font-bold shadow-sm text-sm">বন্ধ করুন</button>
            </div>
          </div>
        </div>
      )}

      {/* ================= ফুল-স্ক্রিন পেজ: রিসিপ্ট সেটিংস ================= */}
      {isSettingsOpen && (
        <div className="fixed inset-0 bg-da-depotBg z-[120] flex flex-col overflow-hidden animate-in slide-in-from-right duration-200">
          
          {/* টপ হেডার ও ২টি মেইন ট্যাব */}
          <header className="bg-da-depotNavy text-white shadow-md shrink-0">
            <div className="max-w-3xl mx-auto px-3 py-2.5 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <button type="button" onClick={() => setIsSettingsOpen(false)} className="p-1.5 bg-white/10 rounded-lg hover:bg-white/20 transition">
                  <ArrowLeft size={20} />
                </button>
                <div>
                  <div className="flex items-center gap-2"><h2 className="font-bold text-base leading-tight">রিসিপ্ট সেটিংস</h2><ModeBadge mode={storedAppMode()} /></div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsPreviewOpen(true)}
                className="bg-white/15 hover:bg-white/25 text-white px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 active:scale-95 transition"
              >
                <Eye size={14}/> প্রিভিউ
              </button>
            </div>

            <div className="max-w-3xl mx-auto flex px-3 gap-2 pb-2">
              <button
                type="button"
                onClick={() => setSettingsTab('common')}
                className={`flex-1 py-2 rounded-xl text-xs font-bold transition ${settingsTab === 'common' ? 'bg-white text-da-depotBlue shadow-sm' : 'bg-white/10 text-white/85'}`}
              >
                সব রিসিপ্টের কমন তথ্য
              </button>
              <button
                type="button"
                onClick={() => setSettingsTab('by_type')}
                className={`flex-1 py-2 rounded-xl text-xs font-bold transition ${settingsTab === 'by_type' ? 'bg-white text-da-depotBlue shadow-sm' : 'bg-white/10 text-white/85'}`}
              >
                রিসিপ্টের ধরন অনুযায়ী
              </button>
            </div>
          </header>

          {/* মূল বডি */}
          <div className="flex-1 overflow-y-auto p-3 pb-24">
            <div className="max-w-3xl mx-auto flex flex-col gap-3">

              {/* ==================== ট্যাব ১: কমন তথ্য ==================== */}
              {settingsTab === 'common' && (
                <>
                  {/* কার্ড ১: পেপার ও প্রিন্ট */}
                  <div className="bg-white rounded-2xl p-3.5 border border-gray-200 shadow-sm flex flex-col gap-3">
                    <div className="flex items-center gap-2 border-b border-gray-100 pb-2">
                      <span className="w-1.5 h-4 bg-da-depotBlue rounded-full" />
                      <h3 className="text-xs font-bold text-da-textDark">পেপার সাইজ ও প্রিন্ট অপশন</h3>
                    </div>

                    <div className="grid grid-cols-3 lg:grid-cols-5 gap-2">
                      <button type="button" onClick={() => setInvoiceFormat('A4')} className={`p-2.5 rounded-xl border-2 flex flex-col items-center justify-center gap-1 transition ${invoiceFormat === 'A4' ? 'border-da-depotBlue bg-da-depotBg' : 'border-gray-200 bg-white'}`}>
                        <FileText size={20} className={invoiceFormat === 'A4' ? 'text-da-depotBlue' : 'text-gray-400'} />
                        <span className="text-[11px] font-bold text-gray-800">A4 পেজ</span>
                      </button>
                      <button type="button" onClick={() => setInvoiceFormat('A5')} className={`p-2.5 rounded-xl border-2 flex flex-col items-center justify-center gap-1 transition ${invoiceFormat === 'A5' ? 'border-da-depotBlue bg-da-depotBg' : 'border-gray-200 bg-white'}`}>
                        <LayoutTemplate size={20} className={invoiceFormat === 'A5' ? 'text-da-depotBlue' : 'text-gray-400'} />
                        <span className="text-[11px] font-bold text-gray-800">A5 পেজ</span>
                      </button>
                      <button type="button" onClick={() => setInvoiceFormat('custom')} className={`p-2.5 rounded-xl border-2 flex flex-col items-center justify-center gap-1 transition ${invoiceFormat === 'custom' ? 'border-da-depotBlue bg-da-depotBg' : 'border-gray-200 bg-white'}`}>
                        <ReceiptText size={20} className={invoiceFormat === 'custom' ? 'text-da-depotBlue' : 'text-gray-400'} />
                        <span className="text-[11px] font-bold text-gray-800">কাস্টম</span>
                      </button>
                    </div>

                    {invoiceFormat === 'custom' && (
                      <div className="grid grid-cols-2 lg:grid-cols-3 gap-2.5 bg-da-depotBg/60 p-2.5 rounded-xl border border-da-cardBorder">
                        <div>
                          <label className="text-[11px] font-bold text-gray-600 mb-1 block">প্রস্থ (mm)</label>
                          <input
                            type="number"
                            min={80}
                            max={350}
                            value={receiptSettings.customWidthMm ?? 148}
                            onChange={e => setReceiptSettings({ ...receiptSettings, customWidthMm: Number(e.target.value) || 148 })}
                            className="w-full border border-gray-300 rounded-lg p-1.5 text-sm font-bold bg-white outline-none focus:border-da-depotBlue"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-bold text-gray-600 mb-1 block">উচ্চতা (mm)</label>
                          <input
                            type="number"
                            min={100}
                            max={450}
                            value={receiptSettings.customHeightMm ?? 210}
                            onChange={e => setReceiptSettings({ ...receiptSettings, customHeightMm: Number(e.target.value) || 210 })}
                            className="w-full border border-gray-300 rounded-lg p-1.5 text-sm font-bold bg-white outline-none focus:border-da-depotBlue"
                          />
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-2 lg:grid-cols-3 gap-2.5 pt-1">
                      <div>
                        <label className="text-[11px] font-bold text-gray-500 mb-1 block">লেখার সাইজ</label>
                        <div className="grid grid-cols-3 gap-1">
                          {[{ k: 'small', l: 'ছোট' }, { k: 'medium', l: 'মাঝারি' }, { k: 'large', l: 'বড়' }].map(f => (
                            <button key={f.k} type="button" onClick={() => setReceiptSettings({ ...receiptSettings, fontSize: f.k as any })} className={`py-1.5 rounded-lg border text-[11px] font-bold ${receiptSettings.fontSize === f.k ? 'bg-da-depotBlue text-white border-da-depotBlue' : 'bg-gray-50 text-gray-600 border-gray-200'}`}>{f.l}</button>
                          ))}
                        </div>
                      </div>
                      <div>
                        <label className="text-[11px] font-bold text-gray-500 mb-1 block">প্রিন্ট কপি</label>
                        <div className="grid grid-cols-2 gap-1">
                          <button type="button" onClick={() => setReceiptSettings({ ...receiptSettings, copyMode: 'single' })} className={`py-1.5 rounded-lg border text-[11px] font-bold ${receiptSettings.copyMode === 'single' ? 'bg-da-depotBlue text-white border-da-depotBlue' : 'bg-gray-50 text-gray-600 border-gray-200'}`}>১ কপি</button>
                          <button type="button" onClick={() => setReceiptSettings({ ...receiptSettings, copyMode: 'double' })} className={`py-1.5 rounded-lg border text-[11px] font-bold ${receiptSettings.copyMode === 'double' ? 'bg-da-depotBlue text-white border-da-depotBlue' : 'bg-gray-50 text-gray-600 border-gray-200'}`}>২ কপি</button>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* কার্ড ২: প্রতিষ্ঠানের পরিচয় */}
                  <div className="bg-white rounded-2xl p-3.5 border border-gray-200 shadow-sm flex flex-col gap-2.5">
                    <div className="flex items-center gap-2 border-b border-gray-100 pb-2">
                      <span className="w-1.5 h-4 bg-da-depotBlue rounded-full" />
                      <h3 className="text-xs font-bold text-da-textDark">প্রতিষ্ঠানের পরিচয়</h3>
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-gray-600 mb-1 block">দোকান / প্রতিষ্ঠানের নাম</label>
                      <input type="text" value={receiptSettings.shopName} onChange={e => setReceiptSettings({...receiptSettings, shopName: e.target.value})} className="w-full border border-gray-300 rounded-xl p-2.5 text-sm outline-none focus:border-da-depotBlue" />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-gray-600 mb-1 block">ব্যবসার বিবরণ / ট্যাগলাইন</label>
                      <input type="text" value={receiptSettings.shopTagline} onChange={e => setReceiptSettings({...receiptSettings, shopTagline: e.target.value})} className="w-full border border-gray-300 rounded-xl p-2.5 text-sm outline-none focus:border-da-depotBlue" />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-gray-600 mb-1 block">ঠিকানা</label>
                      <input type="text" value={receiptSettings.shopAddress} onChange={e => setReceiptSettings({...receiptSettings, shopAddress: e.target.value})} className="w-full border border-gray-300 rounded-xl p-2.5 text-sm outline-none focus:border-da-depotBlue" />
                    </div>
                    <div className="grid grid-cols-2 lg:grid-cols-3 gap-2.5">
                      <div>
                        <label className="text-[11px] font-bold text-gray-600 mb-1 block">মোবাইল</label>
                        <input type="text" value={receiptSettings.shopPhone} onChange={e => setReceiptSettings({...receiptSettings, shopPhone: e.target.value})} className="w-full border border-gray-300 rounded-xl p-2.5 text-sm outline-none focus:border-da-depotBlue" />
                      </div>
                      <div>
                        <label className="text-[11px] font-bold text-gray-600 mb-1 block">ইমেইল</label>
                        <input type="text" value={receiptSettings.shopEmail} onChange={e => setReceiptSettings({...receiptSettings, shopEmail: e.target.value})} className="w-full border border-gray-300 rounded-xl p-2.5 text-sm outline-none focus:border-da-depotBlue" />
                      </div>
                    </div>
                  </div>

                  {/* কার্ড ৩: লোগো, ব্যাজ ও থিম কালার */}
                  <div className="bg-white rounded-2xl p-3.5 border border-gray-200 shadow-sm flex flex-col gap-2.5">
                    <div className="flex items-center gap-2 border-b border-gray-100 pb-2">
                      <span className="w-1.5 h-4 bg-da-gold rounded-full" />
                      <h3 className="text-xs font-bold text-da-textDark">লোগো ও রঙের ধরন</h3>
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-gray-600 mb-1.5 block">প্রতিষ্ঠানের লোগো (গ্যালারি থেকে আপলোড)</label>
                      <input
                        type="file"
                        ref={logoInputRef}
                        accept="image/*"
                        onChange={e => {
                          const file = e.target.files?.[0];
                          if (file) {
                            setLogoFile(file);
                            setLogoPreviewUrl(URL.createObjectURL(file));
                          }
                        }}
                        className="hidden"
                      />
                      {(logoPreviewUrl || receiptSettings.shopLogoUrl) ? (
                        <div className="flex items-center justify-between gap-3 p-2.5 rounded-xl border border-gray-200 bg-gray-50">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <img src={logoPreviewUrl || receiptSettings.shopLogoUrl} alt="Logo" className="w-12 h-12 rounded-full object-contain border border-gray-300 bg-white shrink-0" />
                            <span className="text-xs font-bold text-gray-700 truncate">{logoFile ? logoFile.name : 'লোগো যুক্ত করা হয়েছে'}</span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button type="button" onClick={() => logoInputRef.current?.click()} className="px-2.5 py-1.5 rounded-lg bg-da-depotBg text-da-depotBlue text-[11px] font-bold border border-da-depotBlue/20">পরিবর্তন</button>
                            <button
                              type="button"
                              onClick={() => {
                                setLogoFile(null);
                                setLogoPreviewUrl('');
                                setReceiptSettings({ ...receiptSettings, shopLogoUrl: '' });
                              }}
                              className="p-1.5 rounded-lg bg-red-50 text-red-600 border border-red-200"
                              title="লোগো সরান"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => logoInputRef.current?.click()}
                          className="w-full border-2 border-dashed border-gray-300 rounded-xl p-3 flex items-center justify-center gap-2 text-gray-600 hover:border-da-depotBlue hover:text-da-depotBlue transition"
                        >
                          <ImageIcon size={18} />
                          <span className="text-xs font-bold">গ্যালারি থেকে লোগো আপলোড করুন</span>
                        </button>
                      )}
                    </div>

                    {/* লোগো আপলোড না থাকলেই কেবল লোগো ব্যাজ অপশন দেখাবে */}
                    {!(logoPreviewUrl || receiptSettings.shopLogoUrl) && (
                      <div className="grid grid-cols-2 lg:grid-cols-3 gap-2.5">
                        <div>
                          <label className="text-[11px] font-bold text-gray-600 mb-1 block">লোগো ব্যাজ (উপরে)</label>
                          <input type="text" maxLength={4} value={receiptSettings.badgeText} onChange={e => setReceiptSettings({...receiptSettings, badgeText: e.target.value})} className="w-full border border-gray-300 rounded-xl p-2.5 text-sm outline-none focus:border-da-depotBlue" />
                        </div>
                        <div>
                          <label className="text-[11px] font-bold text-gray-600 mb-1 block">লোগো ব্যাজ (নিচে)</label>
                          <input type="text" maxLength={8} value={receiptSettings.badgeSubText} onChange={e => setReceiptSettings({...receiptSettings, badgeSubText: e.target.value})} className="w-full border border-gray-300 rounded-xl p-2.5 text-sm outline-none focus:border-da-depotBlue" />
                        </div>
                      </div>
                    )}
                    {/* ১. লেখার কালার */}
                    <div>
                      <div className="flex justify-between items-center mb-1.5">
                        <label className="text-[11px] font-bold text-gray-600">লেখার কালার</label>
                        <input
                          type="color"
                          value={receiptSettings.textColor || '#1B2A41'}
                          onChange={e => setReceiptSettings({ ...receiptSettings, textColor: e.target.value })}
                          className="w-7 h-6 rounded border border-gray-300 cursor-pointer p-0 bg-transparent"
                          title="কাস্টম লেখার কালার"
                        />
                      </div>
                      <div className="grid grid-cols-4 gap-1.5">
                        {[
                          { label: 'নেভি', color: '#1B2A41' },
                          { label: 'কালো', color: '#111827' },
                          { label: 'সবুজ', color: '#064E3B' },
                          { label: 'নীল', color: '#0D3B80' },
                        ].map(c => (
                          <button
                            key={c.color}
                            type="button"
                            onClick={() => setReceiptSettings({ ...receiptSettings, textColor: c.color })}
                            className={`py-1.5 rounded-xl border text-[10.5px] font-bold flex items-center justify-center gap-1.5 transition ${(receiptSettings.textColor || '#1B2A41') === c.color ? 'border-gray-900 bg-gray-100' : 'border-gray-200 bg-white'}`}
                          >
                            <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: c.color }} />
                            {c.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* ২. বর্ডার কালার */}
                    <div>
                      <div className="flex justify-between items-center mb-1.5">
                        <label className="text-[11px] font-bold text-gray-600">বর্ডার কালার</label>
                        <input
                          type="color"
                          value={receiptSettings.themeColor || '#C9A227'}
                          onChange={e => setReceiptSettings({ ...receiptSettings, themeColor: e.target.value })}
                          className="w-7 h-6 rounded border border-gray-300 cursor-pointer p-0 bg-transparent"
                          title="কাস্টম বর্ডার কালার"
                        />
                      </div>
                      <div className="grid grid-cols-4 gap-1.5">
                        {[
                          { label: 'সোনালী', color: '#C9A227' },
                          { label: 'সবুজ', color: '#1565C0' },
                          { label: 'নীল', color: '#1565C0' },
                          { label: 'নেভি', color: '#1B2A41' },
                        ].map(c => (
                          <button
                            key={c.color}
                            type="button"
                            onClick={() => setReceiptSettings({ ...receiptSettings, themeColor: c.color })}
                            className={`py-1.5 rounded-xl border text-[10.5px] font-bold flex items-center justify-center gap-1.5 transition ${receiptSettings.themeColor === c.color ? 'border-gray-900 bg-gray-100' : 'border-gray-200 bg-white'}`}
                          >
                            <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: c.color }} />
                            {c.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* ৩. ব্যাকগ্রাউন্ড কালার (শুধু রিসিপ্টের প্রধান অংশে, মূল কাগজ সাদাই থাকবে) */}
                    <div>
                      <div className="flex justify-between items-center mb-1.5">
                        <label className="text-[11px] font-bold text-gray-600">ব্যাকগ্রাউন্ড কালার (প্রধান অংশ)</label>
                        <input
                          type="color"
                          value={receiptSettings.bgColor && receiptSettings.bgColor !== 'none' ? receiptSettings.bgColor : '#1565C0'}
                          onChange={e => setReceiptSettings({ ...receiptSettings, bgColor: e.target.value })}
                          className="w-7 h-6 rounded border border-gray-300 cursor-pointer p-0 bg-transparent"
                          title="কাস্টম ব্যাকগ্রাউন্ড কালার"
                        />
                      </div>
                      <div className="grid grid-cols-5 gap-1.5">
                        {[
                          { label: 'সোনালী', color: '#C9A227' },
                          { label: 'সবুজ', color: '#1565C0' },
                          { label: 'নীল', color: '#1565C0' },
                          { label: 'ধূসর', color: '#64748B' },
                          { label: 'সাদা', color: 'none' },
                        ].map(c => (
                          <button
                            key={c.color}
                            type="button"
                            onClick={() => setReceiptSettings({ ...receiptSettings, bgColor: c.color })}
                            className={`py-1.5 rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1 transition ${(receiptSettings.bgColor || receiptSettings.themeColor) === c.color ? 'border-gray-900 bg-gray-100' : 'border-gray-200 bg-white'}`}
                          >
                            <span className="w-2.5 h-2.5 rounded-full shrink-0 border border-gray-300" style={{ backgroundColor: c.color === 'none' ? '#ffffff' : c.color }} />
                            {c.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* কার্ড ৪: শুভেচ্ছা বার্তা ও ফুটার ১ */}
                  <div className="bg-white rounded-2xl p-3.5 border border-gray-200 shadow-sm flex flex-col gap-3">
                    <div className="flex items-center gap-2 border-b border-gray-100 pb-2">
                      <span className="w-1.5 h-4 bg-emerald-600 rounded-full" />
                      <h3 className="text-xs font-bold text-da-textDark">শুভেচ্ছা বার্তা ও ফুটার</h3>
                    </div>

                    <div>
                      <label className="text-[11px] font-bold text-gray-600 mb-1 block">শুভেচ্ছা বার্তা (স্বাক্ষরের একটু উপরে)</label>
                      <textarea rows={2} value={receiptSettings.greetingText} onChange={e => setReceiptSettings({...receiptSettings, greetingText: e.target.value})} className="w-full border border-gray-300 rounded-xl p-2.5 text-sm outline-none focus:border-da-depotBlue" />
                    </div>

                    <div>
                      <label className="text-[11px] font-bold text-gray-600 mb-1 block">ফুটার ১ (নিচে সেন্টারে)</label>
                      <textarea rows={2} value={receiptSettings.footerText} onChange={e => setReceiptSettings({...receiptSettings, footerText: e.target.value})} className="w-full border border-gray-300 rounded-xl p-2.5 text-sm outline-none focus:border-da-depotBlue" />
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        {[
                          'সফটওয়্যার দ্বারা স্বয়ংক্রিয়ভাবে প্রস্তুতকৃত ডিজিটাল রিসিপ্ট।',
                          'ডিজিটাল পদ্ধতিতে প্রস্তুতকৃত রিসিপ্ট — যেকোনো প্রয়োজনে অফিসে যোগাযোগ করুন।',
                          'পণ্য ও হিসাব বুঝে নিয়ে স্বাক্ষর করুন। আপনার আস্থাই আমাদের মূলধন।',
                          'ডিজিটাল মেমো • দ্রুত, নির্ভুল ও নির্ভরযোগ্য হিসাব ব্যবস্থাপনা।',
                        ].map((preset, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => setReceiptSettings({ ...receiptSettings, footerText: preset })}
                            className={`text-[11px] px-2.5 py-1 rounded-lg border text-left transition ${receiptSettings.footerText === preset ? 'bg-da-depotBg border-da-depotBlue text-da-depotBlue font-bold' : 'bg-gray-50 border-gray-200 text-gray-600'}`}
                          >
                            প্রিসেট {toBangla(idx + 1)}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </>
              )}

              {/* ==================== ট্যাব ২: রিসিপ্টের ধরন অনুযায়ী ==================== */}
              {settingsTab === 'by_type' && (
                <>
                  {/* ৪টি রিসিপ্টের ধরন */}
                  <div className="bg-white rounded-2xl p-2 border border-gray-200 shadow-sm grid grid-cols-4 gap-1.5">
                    {[
                      { k: 'sale', l: 'বিক্রি' },
                      { k: 'purchase', l: 'ক্রয়' },
                      { k: 'transfer', l: 'ট্রান্সফার' },
                      { k: 'expense', l: 'খরচ' },
                    ].map(tab => (
                      <button
                        key={tab.k}
                        type="button"
                        onClick={() => setActiveReceiptTab(tab.k as ReceiptTypeKey)}
                        className={`py-2.5 rounded-xl text-xs font-bold transition ${activeReceiptTab === tab.k ? 'bg-da-depotBlue text-white shadow-sm' : 'bg-gray-50 text-gray-600'}`}
                      >
                        {tab.l}
                      </button>
                    ))}
                  </div>

                  {/* শিরোনাম ও প্রিফিক্স */}
                  <div className="bg-white rounded-2xl p-3.5 border border-gray-200 shadow-sm flex flex-col gap-3">
                    <div className="flex items-center gap-2 border-b border-gray-100 pb-2">
                      <span className="w-1.5 h-4 bg-da-depotBlue rounded-full" />
                      <h3 className="text-xs font-bold text-da-textDark">শিরোনাম ও নম্বর প্রিফিক্স</h3>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="text-[11px] font-bold text-gray-600 mb-1 block">শিরোনাম (বাংলা)</label>
                        <input type="text" value={receiptSettings.types[activeReceiptTab].title} onChange={e => updateTypeConfig('title', e.target.value)} className="w-full border border-gray-300 rounded-xl p-2 text-sm outline-none focus:border-da-depotBlue" />
                      </div>
                      <div>
                        <label className="text-[11px] font-bold text-gray-600 mb-1 block">সাবটাইটেল (ইংরেজি)</label>
                        <input type="text" value={receiptSettings.types[activeReceiptTab].subtitle} onChange={e => updateTypeConfig('subtitle', e.target.value)} className="w-full border border-gray-300 rounded-xl p-2 text-sm outline-none focus:border-da-depotBlue" />
                      </div>
                    </div>

                    {/* রিসিপ্ট নম্বর ফরম্যাট */}
                    <div className="pt-2.5 border-t border-gray-100 flex flex-col gap-2.5">
                      <div className="flex justify-between items-center">
                        <label className="text-[11px] font-bold text-gray-600">রিসিপ্ট নম্বর ফরম্যাট</label>
                        <span className="text-[11px] font-bold text-da-depotBlue bg-da-depotBg border border-da-depotBlue/20 px-2.5 py-0.5 rounded-md">
                          উদাহরণ: #{formatReceiptNumber(receiptSettings.types[activeReceiptTab], undefined, receiptSettings.badgeText)}
                        </span>
                      </div>

                      <div className="flex flex-col gap-2">
                        {[
                          {
                            k: 'brand_year_seq',
                            title: '[ব্র্যান্ড/কোম্পানির সংক্ষিপ্ত রূপ]-[সাল]-[ক্রমিক নম্বর]',
                            ex: 'DA-2026-0001',
                            defaultDigits: 4,
                            defaultStart: 1,
                          },
                          {
                            k: 'day_month_seq',
                            title: '[তারিখ/মাস]-[ক্রমিক নম্বর]',
                            ex: '1711-001 (১৭ নভেম্বর তারিখের ১ নম্বর রিসিপ্ট)',
                            defaultDigits: 3,
                            defaultStart: 1,
                          },
                          {
                            k: 'code_seq',
                            title: '[সংক্ষিপ্ত কোড]-[ক্রমিক নম্বর]',
                            ex: 'INV-1050 বা REC-501',
                            defaultDigits: 0,
                            defaultStart: 1050,
                          },
                          {
                            k: 'custom',
                            title: 'কাস্টম ফরম্যাট (নিজের মতো সাজান)',
                            ex: 'যেমন: DA/1711/001 অথবা INV-2026-501',
                            defaultDigits: 3,
                            defaultStart: 1,
                          },
                        ].map(fmt => {
                          const currentCfg = receiptSettings.types[activeReceiptTab];
                          const isSelected = (currentCfg.numberFormat || 'brand_year_seq') === fmt.k;
                          return (
                            <button
                              key={fmt.k}
                              type="button"
                              onClick={() => {
                                setReceiptSettings(prev => ({
                                  ...prev,
                                  types: {
                                    ...prev.types,
                                    [activeReceiptTab]: {
                                      ...prev.types[activeReceiptTab],
                                      numberFormat: fmt.k as any,
                                      seqDigits: fmt.defaultDigits,
                                      startSeq: prev.types[activeReceiptTab].startSeq ?? fmt.defaultStart,
                                    }
                                  }
                                }));
                              }}
                              className={`p-2.5 rounded-xl border text-left transition ${isSelected ? 'bg-da-depotBg border-da-depotBlue text-da-depotBlue' : 'bg-gray-50 border-gray-200 text-gray-700'}`}
                            >
                              <p className="text-[11.5px] font-bold">{fmt.title}</p>
                              <p className="text-[10.5px] opacity-85 mt-0.5">উদাহরণ: <span className="font-bold">{fmt.ex}</span></p>
                            </button>
                          );
                        })}
                      </div>

                      {/* নম্বর কাস্টমাইজেশন */}
                      <div className="bg-gray-50 p-2.5 rounded-xl border border-gray-200 flex flex-col gap-2.5">
                        <p className="text-[10.5px] font-bold text-da-depotBlue">নম্বর কাস্টমাইজেশন</p>
                        <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                          <div>
                            <label className="text-[11px] font-bold text-gray-600 mb-1 block">ব্র্যান্ড সংক্ষিপ্ত রূপ</label>
                            <input
                              type="text"
                              maxLength={6}
                              value={receiptSettings.types[activeReceiptTab].brandCode ?? receiptSettings.badgeText}
                              onChange={e => updateTypeConfig('brandCode', e.target.value.toUpperCase())}
                              placeholder="DA"
                              className="w-full border border-gray-300 rounded-lg p-1.5 text-xs font-bold bg-white outline-none focus:border-da-depotBlue"
                            />
                          </div>
                          <div>
                            <label className="text-[11px] font-bold text-gray-600 mb-1 block">সংক্ষিপ্ত কোড (INV / REC)</label>
                            <input
                              type="text"
                              maxLength={10}
                              value={(receiptSettings.types[activeReceiptTab].prefix || '').replace(/[-/]+$/g, '')}
                              onChange={e => updateTypeConfig('prefix', e.target.value.toUpperCase())}
                              placeholder="INV"
                              className="w-full border border-gray-300 rounded-lg p-1.5 text-xs font-bold bg-white outline-none focus:border-da-depotBlue"
                            />
                            <div className="flex flex-wrap gap-1 mt-1">
                              {['INV', 'REC', 'PUR', 'TRN', 'EXP'].map(code => (
                                <button
                                  key={code}
                                  type="button"
                                  onClick={() => updateTypeConfig('prefix', code)}
                                  className="text-[11px] px-1.5 py-0.5 rounded bg-white border border-gray-200 text-gray-600 font-bold hover:border-da-depotBlue"
                                >
                                  {code}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>

                        <div className="grid grid-cols-3 lg:grid-cols-5 gap-2">
                          <div>
                            <label className="text-[11px] font-bold text-gray-600 mb-1 block">শুরুর ক্রমিক নম্বর</label>
                            <input
                              type="number"
                              min={1}
                              value={receiptSettings.types[activeReceiptTab].startSeq ?? 1}
                              onChange={e => updateTypeConfig('startSeq', Math.max(1, Number(e.target.value) || 1))}
                              className="w-full border border-gray-300 rounded-lg p-1.5 text-xs font-bold bg-white outline-none focus:border-da-depotBlue"
                            />
                          </div>
                          <div>
                            <label className="text-[11px] font-bold text-gray-600 mb-1 block">ডিজিট (০ সহ)</label>
                            <select
                              value={receiptSettings.types[activeReceiptTab].seqDigits ?? (receiptSettings.types[activeReceiptTab].numberFormat === 'brand_year_seq' ? 4 : receiptSettings.types[activeReceiptTab].numberFormat === 'day_month_seq' ? 3 : 0)}
                              onChange={e => updateTypeConfig('seqDigits', Number(e.target.value))}
                              className="w-full border border-gray-300 rounded-lg p-1.5 text-xs font-bold bg-white outline-none focus:border-da-depotBlue"
                            >
                              <option value={0}>সাধারণ (1050)</option>
                              <option value={3}>৩ ডিজিট (001)</option>
                              <option value={4}>৪ ডিজিট (0001)</option>
                              <option value={5}>৫ ডিজিট (00001)</option>
                            </select>
                          </div>
                          <div>
                            <label className="text-[11px] font-bold text-gray-600 mb-1 block">মাঝের চিহ্ন</label>
                            <div className="grid grid-cols-2 gap-1">
                              {['-', '/'].map(s => (
                                <button
                                  key={s}
                                  type="button"
                                  onClick={() => updateTypeConfig('separator', s)}
                                  className={`py-1.5 rounded-lg border text-xs font-bold ${(receiptSettings.types[activeReceiptTab].separator || '-') === s ? 'bg-da-depotBlue text-white border-da-depotBlue' : 'bg-white text-gray-600 border-gray-300'}`}
                                >
                                  {s}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>

                        {receiptSettings.types[activeReceiptTab].numberFormat === 'custom' && (
                          <div>
                            <label className="text-[11px] font-bold text-gray-600 mb-1 block">কাস্টম প্যাটার্ন</label>
                            <input
                              type="text"
                              value={receiptSettings.types[activeReceiptTab].customTemplate || '{CODE}-{YYYY}-{SEQ}'}
                              onChange={e => updateTypeConfig('customTemplate', e.target.value)}
                              className="w-full border border-gray-300 rounded-lg p-1.5 text-xs font-bold bg-white outline-none focus:border-da-depotBlue"
                            />
                            <div className="flex flex-wrap gap-1 mt-1.5">
                              {[
                                { tag: '{BRAND}', label: 'ব্র্যান্ড' },
                                { tag: '{CODE}', label: 'কোড' },
                                { tag: '{YYYY}', label: 'সাল' },
                                { tag: '{DDMM}', label: 'তারিখ/মাস' },
                                { tag: '{SEQ}', label: 'ক্রমিক' },
                              ].map(t => (
                                <button
                                  key={t.tag}
                                  type="button"
                                  onClick={() => updateTypeConfig('customTemplate', (receiptSettings.types[activeReceiptTab].customTemplate || '') + t.tag)}
                                  className="text-[9.5px] px-2 py-0.5 rounded bg-white border border-gray-300 text-da-depotBlue font-bold"
                                >
                                  + {t.label}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* সেকশন শো/হাইড টগল */}
                  <div className="bg-white rounded-2xl p-3.5 border border-gray-200 shadow-sm flex flex-col gap-2">
                    <div className="flex items-center gap-2 border-b border-gray-100 pb-2 mb-1">
                      <span className="w-1.5 h-4 bg-da-depotBlue rounded-full" />
                      <h3 className="text-xs font-bold text-da-textDark">এই রিসিপ্টে যা যা দেখাবে</h3>
                    </div>

                    {[
                      { key: 'showPartyInfo', label: 'পার্টি / ক্রেতা / খরচের তথ্য দেখান' },
                      { key: 'showOfficer', label: 'অফিসারের তথ্য দেখান' },
                      ...(activeReceiptTab !== 'expense' ? [{ key: 'showTransport', label: 'পরিবহন (গাড়ি/ড্রাইভার) তথ্য দেখান' }] : []),
                      { key: 'showPriceAndTotals', label: activeReceiptTab === 'transfer' ? 'দর ও টাকার হিসাব দেখান (বন্ধ রাখলে শুধু পরিমাণ দেখাবে)' : 'দর ও মোট টাকার হিসাব দেখান' },
                      ...(activeReceiptTab === 'sale' || activeReceiptTab === 'purchase' ? [{ key: 'showPreviousDue', label: 'পূর্বের বাকি + সর্বমোট বাকি দেখান' }] : []),
                      { key: 'showInWords', label: 'টাকা কথায় দেখান' },
                      { key: 'showWatermark', label: 'মাঝখানে হালকা ওয়াটারমার্ক দেখান' },
                      { key: 'showSignatures', label: 'স্বাক্ষরের সারি দেখান' },
                    ].map(item => {
                      const checked = Boolean((receiptSettings.types[activeReceiptTab] as any)[item.key]);
                      return (
                        <div
                          key={item.key}
                          onClick={() => updateTypeConfig(item.key as any, !checked)}
                          className="flex justify-between items-center cursor-pointer py-2 px-2.5 rounded-xl bg-gray-50 border border-gray-100 active:scale-[0.99] transition"
                        >
                          <span className="text-xs font-bold text-gray-700 pr-2">{item.label}</span>
                          <div className={`w-10 h-5 rounded-full relative shrink-0 transition ${checked ? 'bg-da-depotBlue' : 'bg-gray-300'}`}>
                            <div className={`w-4 h-4 bg-white rounded-full absolute top-0.5 transition-all ${checked ? 'translate-x-5' : 'translate-x-0.5'}`} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}

            </div>
          </div>

          {/* বটম স্থির বাটন বার */}
          <div className="fixed bottom-0 left-0 w-full bg-white border-t border-gray-200 p-3 z-30 shadow-[0_-6px_20px_rgba(0,0,0,0.06)]">
            <div className="max-w-3xl mx-auto flex gap-2.5">
              <button
                type="button"
                onClick={() => setIsPreviewOpen(true)}
                className="flex-1 bg-da-depotBg text-da-depotBlue border border-da-depotBlue/30 py-3 rounded-xl font-bold shadow-sm flex justify-center items-center gap-1.5 text-xs active:scale-95 transition"
              >
                <Eye size={16}/> প্রিভিউ ({activeReceiptTab === 'sale' ? 'বিক্রি' : activeReceiptTab === 'purchase' ? 'ক্রয়' : activeReceiptTab === 'transfer' ? 'ট্রান্সফার' : 'খরচ'})
              </button>
              <button
                type="button"
                onClick={handleSaveSettings}
                disabled={isSavingSettings}
                className="flex-1 bg-da-depotBlue text-white py-3 rounded-xl font-bold shadow-md flex justify-center items-center gap-1.5 text-sm active:scale-95 transition disabled:opacity-60"
              >
                {isSavingSettings ? <Loader2 size={16} className="animate-spin"/> : <><Save size={16}/> সেভ করুন</>}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= লাইভ রিসিপ্ট প্রিভিউ ও টেস্ট প্রিন্ট ================= */}
      <ReceiptModal
        isOpen={isPreviewOpen}
        onClose={() => setIsPreviewOpen(false)}
        onCancel={() => setIsPreviewOpen(false)}
        onFinalize={() => setIsPreviewOpen(false)}
        isSaving={false}
        previewOnly={true}
        settingsOverride={{ ...receiptSettings, shopLogoUrl: logoPreviewUrl || receiptSettings.shopLogoUrl, format: invoiceFormat }}
        data={getSampleReceiptData(activeReceiptTab)}
      />

    </div>
  );
}