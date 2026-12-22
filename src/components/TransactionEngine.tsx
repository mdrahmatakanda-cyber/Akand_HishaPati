import { useState, useMemo, useRef, useEffect } from 'react';
import { 
  ArrowLeft, Search, Trash2, 
  CheckCircle, Truck, X, 
  Filter, Tag, ShoppingBag, ChevronRight, Plus, Image as ImageIcon
} from 'lucide-react';
import { toBangla, numberToWordsBn, toMoney, clampQty, clampDiscount, PAYMENT_METHODS, moneyInputError, qtyInputError, formatMoney, formatDate, labelBn } from '../lib/utils';
import { BankSelect } from './FormKit';
import { useAuth } from '../context/AuthContext';
import { useAppContext } from '../context/AppContext';
import { showAppToast } from './PremiumToast';
import { ModeBadge, storedAppMode, InfoTip } from './ui';
import { supabase } from '../lib/supabase';
import { dedupeProducts, dedupeNamed } from '../lib/db';
import { ReceiptModal, getMergedReceiptSettings, formatReceiptNumber, type ReceiptData, type ReceiptTypeKey } from '../pages/ReceiptModal';

export interface EngineProduct { id: string | number; name: string; category: string; company: string; stockQty: number; rate: number; unit: string; image_url?: string; weightKg?: number; }
export interface EngineParty { id: string; name: string; phone: string; address: string; }
export interface TransferItem { id: string | number; name: string; category?: string; company?: string; quantity: number | ''; rate: number | ''; unit: string; weightKg?: number; } // quantity/rate খালি ঘরে '' থাকতে পারে

export async function fetchEngineData(
  businessId: string,
  partyTable: 'customers' | 'companies' | 'suppliers' | 'dealers',
  priceField: 'sale_price' | 'purchase_price' = 'sale_price',
  isDepot: boolean = false
): Promise<{ products: EngineProduct[]; parties: EngineParty[] }> {
  // fix16: পণ্য/ক্যাটাগরি/কোম্পানি শুধু সক্রিয় ব্যবসার — দোকান ও
  // ডিপো সম্পূর্ণ আলাদা, অন্য মোডের কিছুই আসে না।
  const prodBizIds = [businessId];
  const [prodRes, catRes, compRes, partyRes] = await Promise.all([
    supabase.from('products').select('*').in('business_id', prodBizIds),
    supabase.from('categories').select('*').in('business_id', prodBizIds),
    supabase.from('companies').select('*').in('business_id', prodBizIds),
    partyTable === 'companies' ? Promise.resolve({ data: null, error: null }) : supabase.from(partyTable).select('*').eq('business_id', businessId),
  ]);

  // fix round 8: কোনো query ব্যর্থ হলে নীরব খালি তালিকা নয় —
  // throw, caller নিজের loadError/বাংলা বার্তা দেখাবে।
  for (const res of [prodRes, catRes, compRes, partyRes]) {
    if ((res as any)?.error) throw (res as any).error;
  }

  const cats = catRes.data || [];
  const comps = compRes.data || [];
  const rawParties = partyTable === 'companies'
    ? dedupeNamed(comps, businessId)
    : (partyRes.data || []);

  const deduped = dedupeProducts((prodRes.data || []).map((p: any) => ({
    ...p,
    categories: { name: cats.find((c: any) => c.id === p.category_id)?.name || 'সাধারণ' },
    companies: { name: comps.find((c: any) => c.id === p.company_id)?.name || 'সাধারণ' },
  })), businessId);
  return {
    products: deduped.map((p: any) => ({
      id: p.id,
      name: p.name,
      category: cats.find((c: any) => c.id === p.category_id)?.name || 'সাধারণ',
      company: comps.find((c: any) => c.id === p.company_id)?.name || 'সাধারণ',
      stockQty: isDepot ? (p.depot_stock_quantity || 0) : (p.stock_quantity || 0),
      rate: p[priceField] || 0,
      unit: p.unit || 'পিস',
      image_url: p.image_url,
      weightKg: Number(p.weight_kg || 0),
    })),
    parties: rawParties.map((c: any) => ({
      id: c.id,
      name: c.name,
      phone: c.phone || '—',
      address: c.address || c.area || '—',
    })),
  };
}

// fix round 8 (ধাপ E) — ডিপো মাল গ্রহণের নিট হিসাব প্রিভিউ (ধাপ ৩)।
// হিসাবের সূত্র caller-এর (DepotStockInPage-এর সেভ-হিসাবের একই
// ফাংশন) — ইঞ্জিন শুধু finalTotal/ওজন দিয়ে compute ডেকে ফল দেখায়,
// নিজে দ্বিতীয় হিসাব করে না। pawnaNet null হলে (লোড হয়নি/এরর)
// প্রিভিউর বদলে সতর্কবার্তা দেখায়।
export interface DepotSettlementPreview {
  companyName: string;
  pawnaNet: number | null;
  compute?: (finalTotal: number, totalWeightKg: number) => {
    advanceUsed: number;
    receivableUsed: number;
    excess: number;
    dueNew: number;
    tonCommission: number;
    pawnaNetAfter: number;
    netAfter: number;
  };
}

// Transaction Engine
interface TransactionEngineProps {
  mode: 'sale' | 'purchase' | 'dealer_transfer' | 'depot_transfer';
  title: string;
  partyLabel: string;
  products: EngineProduct[];
  parties: EngineParty[];
  onBack: () => void;
  onNavigate?: (screen: string) => void;
  onFinalize: (data: any) => void | Promise<void>;
  // Wave 2 (7k): কোম্পানি/সাপ্লায়ার প্রোফাইল থেকে "মাল গ্রহণ"-এ এলে
  // পার্টি আগে থেকে সিলেক্ট থাকে / কোম্পানি ফিল্টার লাগানো থাকে।
  initialPartyId?: string;
  initialCompanyFilter?: string;
  // আপডেট ২ — ডিপো মাল গ্রহণ variant: তৃতীয় ধাপে গাড়ির নম্বর/ড্রাইভার/
  // টাকা দেওয়ার প্রশ্ন থাকে না (পুরো টাকাই বাকি হিসাবে যায়); shop
  // purchase ও অন্য mode অপরিবর্তিত।
  depotGoodsReceipt?: boolean;
  // ধাপ E: মাল গ্রহণ ধাপ ৩-এ নিট হিসাব প্রিভিউ (শুধু depotGoodsReceipt
  // প্রবাহে caller দেয়; অন্য প্রবাহে undefined — কিছুই বদলায় না)।
  depotSettlementPreview?: DepotSettlementPreview | null;
  // ডেমোতে টাইপ করা নামে নতুন পার্টি তৈরি হয় কিনা (দোকান বিক্রি/ক্রয়);
  // ডিপো বিক্রি/ট্রান্সফারে ডিলার সিলেক্টই আবশ্যক, সেখানে ইঙ্গিত নয়।
  allowTypedPartyCreate?: boolean;
}

export default function TransactionEngine({ 
  mode, title, partyLabel, products, parties, onBack, onNavigate, onFinalize,
  initialPartyId, initialCompanyFilter, depotGoodsReceipt, depotSettlementPreview, allowTypedPartyCreate
}: TransactionEngineProps) {
  const { user, activeBusiness } = useAuth();
  const { isDemoMode } = useAppContext();

  const [step, setStep] = useState<number>(1);
  const [cart, setCart] = useState<TransferItem[]>([]);
  
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('সব পণ্য');
  const [selectedCompany, setSelectedCompany] = useState('সব কোম্পানি');
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  
  const [hasDiscount, setHasDiscount] = useState(false);
  const [discountAmount, setDiscountAmount] = useState('');
  const [hasDelivery, setHasDelivery] = useState(false);
  const [deliveryCharge, setDeliveryCharge] = useState('');
  
  const [cashReceived, setCashReceived] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [bankName, setBankName] = useState('');
  const [remarks, setRemarks] = useState('');
  
  const [partyId, setPartyId] = useState('');
  const [partyName, setPartyName] = useState('');
  const [partyPhone, setPartyPhone] = useState('');
  const [partyAddress, setPartyAddress] = useState('');

  const [vehicleNo, setVehicleNo] = useState("");
  const [vDriverName, setVDriverName] = useState('');
  const [vDriverPhone, setVDriverPhone] = useState('');

  // পারচেজের জন্য বাড়তি ফিল্ড
  const [batch, setBatch] = useState('');
  const [challan, setChallan] = useState('');
  const [receiptImage, setReceiptImage] = useState<File | null>(null);
  const receiptInputRef = useRef<HTMLInputElement>(null);

  const [isGatePassReady, setIsGatePassReady] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  
  const receiptType: ReceiptTypeKey = mode === 'purchase' ? 'purchase' : (mode === 'dealer_transfer' || mode === 'depot_transfer') ? 'transfer' : 'sale';
  const currentDate = formatDate(new Date());
  const currentTime = (() => { const d = new Date(); const h = d.getHours(); return `${toBangla(h % 12 || 12)}:${toBangla(String(d.getMinutes()).padStart(2, '0'))} ${h < 12 ? 'পূর্বাহ্ণ' : 'অপরাহ্ণ'}`; })();

  useEffect(() => {
    if (partyId) {
      const p = parties.find(x => x.id === partyId);
      if (p) { setPartyName(p.name); setPartyPhone(p.phone); setPartyAddress(p.address); }
    }
  }, [partyId, parties]);

  // Wave 2 (7k): প্রোফাইল থেকে আসা পার্টি/কোম্পানি আগে থেকে বসানো হয়।
  useEffect(() => {
    if (initialPartyId && parties.some(x => x.id === initialPartyId)) setPartyId(initialPartyId);
  }, [initialPartyId, parties]);
  useEffect(() => {
    if (initialCompanyFilter && products.some(p => p.company === initialCompanyFilter)) setSelectedCompany(initialCompanyFilter);
  }, [initialCompanyFilter, products]);

  const allCategories = useMemo(() => ['সব পণ্য', ...Array.from(new Set(products.map(p => p.category)))], [products]);
  const allCompanies = useMemo(() => ['সব কোম্পানি', ...Array.from(new Set(products.map(p => p.company)))], [products]);
  const filteredProducts = useMemo(() => products.filter(p => 
    p.name.toLowerCase().includes(searchQuery.toLowerCase()) &&
    (selectedCategory === 'সব পণ্য' || p.category === selectedCategory) &&
    (selectedCompany === 'সব কোম্পানি' || p.company === selectedCompany)
  ), [searchQuery, selectedCategory, selectedCompany, products]);

  const addToCart = (product: EngineProduct) => {
    const existing = cart.find(item => item.id === product.id);
    const nextQty = (Number(existing?.quantity) || 0) + 1;
    // ক্রয় ছাড়া অন্য মোডে স্টকের বেশি নেওয়া যাবে না (ক্রয়ে স্টক বাড়ে, তাই ক্যাপ নেই)
    if (mode !== 'purchase' && nextQty > product.stockQty) {
      return showAppToast(`${product.name}: স্টকে আছে ${toBangla(product.stockQty)}টি`, 'error');
    }
    if (existing) setCart(cart.map(item => item.id === product.id ? { ...item, quantity: (Number(item.quantity) || 0) + 1 } : item));
    else setCart([...cart, { ...product, quantity: 1 }]);
  };

  const updateQty = (id: string | number, val: string) => {
    if (val === '') return setCart(cart.map(item => item.id === id ? { ...item, quantity: '' } : item));
    const num = Number(val);
    if (Number.isNaN(num)) return;
    // M-22: ভগ্নাংশ/ঋণাত্মক নীরবে বদলানো নয় — কাঁচা মান থাকে, finalize-এ স্পষ্ট এরর।
    let qty = num;
    const product = products.find(p => p.id === id);
    if (mode !== 'purchase' && product && qty > product.stockQty) {
      qty = product.stockQty;
      showAppToast(`${product.name}: স্টকে আছে ${toBangla(product.stockQty)}টি`, 'error');
    }
    setCart(cart.map(item => item.id === id ? { ...item, quantity: qty } : item));
  };
  const updateRate = (id: string | number, val: string) => setCart(cart.map(item => item.id === id ? { ...item, rate: val === '' ? '' : Number(val) } : item));
  const removeFromCart = (id: string | number) => setCart(cart.filter(item => item.id !== id));

  // Step 2 — MONEY: সেভের আগেই সব অঙ্ক পূর্ণ টাকায় গোল করা হয়; ডিসকাউন্ট সাবটোটালের বেশি নয়।
  const subTotal = toMoney(cart.reduce((acc, item) => acc + ((Number(item.quantity) || 0) * (Number(item.rate) || 0)), 0));
  const discountVal = hasDiscount ? clampDiscount(discountAmount, subTotal) : 0;
  const deliveryVal = hasDelivery ? toMoney(deliveryCharge) : 0;
  const finalTotal = Math.max(0, subTotal - discountVal);
  const dueAmount = depotGoodsReceipt ? finalTotal : finalTotal - toMoney(cashReceived);
  // আপডেট ২ — মাল গ্রহণে মোট ওজন (কেজি) ও টন সরাসরি দেখানো হয়।
  const totalWeightKg = cart.reduce((acc, item) => acc + (Number(item.quantity) || 0) * (Number(item.weightKg) || 0), 0);
  const totalTon = totalWeightKg / 1000;

  const handleProceedToGatePass = () => {
    if (!partyName.trim()) return showAppToast(`${partyLabel}-এর নাম আবশ্যক!`, 'error');
    setIsGatePassReady(true);
  };

  const { formattedNo, seqStorageKey, nextSeq } = useMemo(() => {
    const cached = activeBusiness?.id ? localStorage.getItem(`receipt_settings_${activeBusiness.id}`) : null;
    const merged = getMergedReceiptSettings(cached ? JSON.parse(cached) : null, activeBusiness);
    const cfg = merged.types[receiptType];
    const now = new Date();
    const ddmm = `${String(now.getDate()).padStart(2, '0')}${String(now.getMonth() + 1).padStart(2, '0')}`;
    const key = cfg?.numberFormat === 'day_month_seq'
      ? `receipt_seq_${activeBusiness?.id || 'default'}_${receiptType}_${ddmm}`
      : `receipt_seq_${activeBusiness?.id || 'default'}_${receiptType}`;
    const savedSeq = Number(localStorage.getItem(key) || 0);
    const startSeq = Number(cfg?.startSeq) || 1;
    const currentSeq = Math.max(startSeq, savedSeq || startSeq);
    return {
      formattedNo: formatReceiptNumber(cfg, currentSeq, merged.badgeText),
      seqStorageKey: key,
      nextSeq: currentSeq + 1,
    };
  }, [activeBusiness, receiptType, isGatePassReady]);

  const handleFinalize = async () => {
    if (cart.length === 0 || cart.every(item => (Number(item.quantity) || 0) <= 0)) {
      showAppToast('কার্ট খালি! প্রথমে পণ্য যোগ করুন।', 'error');
      return;
    }
    // M-22: ঋণাত্মক/ভগ্নাংশ পরিমাণ-দর-টাকা নীরবে গোল/clamp না করে স্পষ্ট এরর।
    for (const item of cart) {
      const qe = qtyInputError(item.quantity, `${item.name}-এর পরিমাণ`);
      if (qe || Number(item.quantity) < 1) { showAppToast(qe || `${item.name}: পরিমাণ অন্তত ১ হতে হবে।`, 'error'); return; }
      const re2 = moneyInputError(item.rate, `${item.name}-এর দর`);
      if (re2) { showAppToast(re2, 'error'); return; }
    }
    if (hasDiscount) {
      const de = moneyInputError(discountAmount, 'ডিসকাউন্ট');
      if (de) { showAppToast(de, 'error'); return; }
      if (Number(discountAmount || 0) > subTotal) { showAppToast('ডিসকাউন্ট মোট বিলের বেশি হতে পারে না।', 'error'); return; }
    }
    if (hasDelivery) {
      const de = moneyInputError(deliveryCharge, 'ডেলিভারি/ভাড়া');
      if (de) { showAppToast(de, 'error'); return; }
    }
    if (!depotGoodsReceipt) {
      const ce = moneyInputError(cashReceived, mode === 'purchase' ? 'নগদ প্রদান' : 'নগদ গ্রহণ');
      if (ce) { showAppToast(ce, 'error'); return; }
    }
    if (paymentMethod === 'bank' && toMoney(cashReceived) > 0 && !bankName.trim()) {
      showAppToast('কোন ব্যাংক তা বেছে নিন', 'error'); return;
    }
    setIsSaving(true);
    try {
      // Step 2 — MONEY: onFinalize-এ যাওয়ার আগেই কার্টের প্রতিটি লাইন স্যানিটাইজ করা হয়
      // (পরিমাণ >= ১, দর >= ০ পূর্ণ টাকা), যাতে RPC/সেভে ভগ্নাংশ না যায়।
      const cleanCart = cart.map((item) => ({
        ...item,
        quantity: clampQty(item.quantity),
        rate: toMoney(item.rate),
      }));
      await onFinalize({
        mode,
        cart: cleanCart,
        partyId,
        partyName: partyName.trim(),
        partyPhone: partyPhone.trim(),
        partyAddress: partyAddress.trim(),
        paymentMethod,
        bankName: paymentMethod === 'bank' ? bankName.trim() : '',
        cashReceived: depotGoodsReceipt ? 0 : toMoney(cashReceived),
        totalWeightKg,
        totalTon,
        subTotal,
        discountVal,
        deliveryVal,
        transportPaidBy: hasDelivery ? (mode === 'purchase' ? 'company' : 'depot') : 'receiver',
        finalTotal,
        dueAmount,
        remarks,
        batch,
        challan,
        receiptImage,
        // Wave 3 (12a): প্রিন্ট হওয়া রিসিপ্ট নম্বর — সেভের সময় DB-র
        // রেকর্ডে (ডিপো বিক্রিতে sales.receipt_no) এই নম্বরই লেখা হয়,
        // যাতে প্রিন্ট করা নম্বর আর সেভ করা রেকর্ড এক হয়। দোকানের
        // বিক্রি/ক্রয় RPC-তে receipt_no প্যারামিটার নেই (যাচাই হয়নি),
        // তাই সেখানে নম্বরটি এখনো শুধু প্রিন্টেই থাকে — SQL draft দেখুন।
        receiptNo: formattedNo
      });
      // সফল হলেই রিসিপ্ট নম্বর এগোবে, কার্ট পরিষ্কার হবে
      localStorage.setItem(seqStorageKey, String(nextSeq));
      setStep(1); setCart([]); setPartyId(''); setPartyName(''); setPartyPhone(''); setPartyAddress('');
      setCashReceived(''); setPaymentMethod('cash'); setBankName(''); setRemarks(''); setHasDiscount(false); setHasDelivery(false); setDeliveryCharge(''); setDiscountAmount('');
      setBatch(''); setChallan(''); setReceiptImage(null);
      setIsGatePassReady(false);
    } catch (err) {
      showAppToast('সেভ করতে সমস্যা: ' + (err instanceof Error ? err.message : 'আবার চেষ্টা করুন'), 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const receiptData: ReceiptData = useMemo(() => {
    const totalQty = cart.reduce((acc, item) => acc + (Number(item.quantity) || 0), 0);
    const totalBags = cart.filter(i => i.unit?.includes('বস্তা') || i.unit?.toLowerCase().includes('bag')).reduce((a, i) => a + (Number(i.quantity) || 0), 0);
    const totalPieces = totalQty - totalBags;
    const paid = depotGoodsReceipt ? 0 : (Number(cashReceived) || 0);

    return {
      type: receiptType,
      partyLabel,
      invoiceNo: formattedNo,
      date: currentDate,
      receiptTime: currentTime,
      status: dueAmount <= 0 ? 'পরিশোধিত' : paid > 0 ? 'আংশিক জমা' : 'বাকি',
      shopName: activeBusiness?.name || 'আকন্দ হিসাবপাতি',
      shopAddress: activeBusiness?.address || '',
      shopPhone: (activeBusiness as { phone?: string } | null)?.phone || '',
      shopEmail: (activeBusiness as { email?: string } | null)?.email || '',
      customerName: partyName || '—',
      proprietor: '—',
      customerPhone: partyPhone || '—',
      customerAddress: partyAddress || '—',
      marketName: '—',
      officerName: user?.user_metadata?.name || user?.email || 'অফিসার',
      officerPhone: user?.user_metadata?.phone || '—',
      officerEmail: user?.email || '—',
      vehicleNo: depotGoodsReceipt ? '' : vehicleNo,
      driverName: depotGoodsReceipt ? '' : vDriverName,
      driverPhone: depotGoodsReceipt ? '' : vDriverPhone,
      transportRent: deliveryVal,
      deliveryCharge: 0,
      items: cart.map((item, idx) => ({
        id: String(item.id || idx),
        name: item.name,
        category: item.category,
        companyName: item.company,
        quantity: Number(item.quantity) || 0,
        unit: item.unit,
        unitPrice: Number(item.rate) || 0,
        totalPrice: (Number(item.quantity) || 0) * (Number(item.rate) || 0),
      })),
      totalBags,
      totalPieces,
      subtotal: subTotal,
      discount: discountVal,
      grandTotal: finalTotal,
      paidAmount: paid,
      dueAmount: Math.max(0, dueAmount),
      paidInWords: numberToWordsBn(paid),
      note: remarks,
      batch,
      challan,
    };
  }, [activeBusiness, receiptType, partyLabel, formattedNo, currentDate, currentTime, dueAmount, cashReceived, partyName, partyPhone, partyAddress, user, vehicleNo, vDriverName, vDriverPhone, deliveryVal, cart, subTotal, discountVal, finalTotal, remarks, batch, challan, depotGoodsReceipt]);


  return (
    <div className="min-h-screen bg-da-depotBg text-da-textDark font-serif flex flex-col">

      <header className="bg-da-depotNavy text-white shadow-md sticky top-0 z-40 print:hidden">
        <div className="max-w-5xl mx-auto px-4 py-2.5 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button onClick={() => { if (isGatePassReady) setIsGatePassReady(false); else if (step > 1) setStep(step - 1); else onBack(); }} className="p-1.5 bg-white/10 rounded-xl hover:bg-white/20 transition">
              <ArrowLeft size={22} />
            </button>
            <div>
              <div className="flex items-center gap-2"><h2 className="font-bold text-base sm:text-lg">{isGatePassReady ? "রিসিপ্ট প্রিভিউ" : `${title} - ধাপ ${toBangla(step)}`}</h2><ModeBadge mode={storedAppMode()} /></div>
              <p className="text-[11px] text-white/75">আকন্দ হিসাবপাতি</p>
            </div>
          </div>
          
          {!isGatePassReady && step === 1 && mode === 'sale' && onNavigate && (
            <button onClick={() => onNavigate('product_list')} className="flex items-center gap-1 bg-white/10 px-2.5 py-1.5 rounded-lg text-xs font-bold active:scale-95 transition hover:bg-white/20">
              <Plus size={14} /> নতুন পণ্য
            </button>
          )}
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto p-2.5 sm:p-4 flex flex-col gap-3 pb-24 print:pb-0">
        {/* STEP 1: Product Selection */}
        {step === 1 && !isGatePassReady && (
          <>
            <div className="flex gap-1 shrink-0 mb-0.5">
              <div className="flex-1 bg-white border border-gray-300 rounded-lg px-2.5 py-1.5 flex items-center gap-1.5 shadow-sm">
                <Search size={14} className="text-gray-500" />
                <input type="text" placeholder="পণ্য খোজ করুন" value={searchQuery} onChange={e => setSearchQuery(e.target.value)} className="w-full outline-none text-xs bg-transparent" />
                <button onClick={() => setIsFilterOpen(true)} className="text-gray-500"><Filter size={16} /></button>
              </div>
            </div>
            <div className="flex gap-1 overflow-x-auto scrollbar-hide shrink-0">
              {allCategories.map(cat => <button key={cat} onClick={() => setSelectedCategory(cat)} className={`px-2 py-1 rounded-md text-[11px] font-bold border ${selectedCategory === cat ? 'bg-da-depotBlue text-white' : 'bg-white text-gray-500'}`}>{labelBn(cat)}</button>)}
            </div>
            <div className="flex gap-1 overflow-x-auto scrollbar-hide shrink-0">
              {allCompanies.map(comp => <button key={comp} onClick={() => setSelectedCompany(comp)} className={`px-2 py-1 rounded-md text-[11px] font-bold border ${selectedCompany === comp ? 'bg-da-depotNavy text-white' : 'bg-white text-gray-500'}`}>{comp}</button>)}
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-1.5 mt-1">
              {filteredProducts.map(prod => {
                const cartItem = cart.find(c => c.id === prod.id);
                return (
                  <div key={prod.id} onClick={() => addToCart(prod)} className="relative bg-white p-1.5 rounded-lg border border-gray-300 shadow-sm flex items-center gap-2 cursor-pointer min-h-[72px]">
                    {cartItem && <div className="absolute -top-1.5 -right-1.5 bg-red-500 text-white text-[11px] font-bold w-5 h-5 flex items-center justify-center rounded-full border-2 border-white">{toBangla(cartItem.quantity)}</div>}
                    <div className="w-12 h-12 bg-gray-100 rounded flex items-center justify-center text-gray-400 shrink-0">
                      {prod.image_url ? <img src={prod.image_url} alt={prod.name} className="w-full h-full object-cover rounded" /> : <ShoppingBag size={20} />}
                    </div>
                    <div className="flex-1 min-w-0 flex flex-col justify-between h-full py-0.5">
                      <div>
                        <h3 className="font-bold text-[11px] text-gray-800 line-clamp-1 leading-tight">{prod.name}</h3>
                        <p className="text-[11px] font-bold text-da-textDark truncate mt-0.5">{prod.company || 'সাধারণ'}</p>
                      </div>
                      <div className="flex justify-between items-end mt-1">
                        <span className="text-[11px] text-gray-500 font-bold">স্টক: {toBangla(prod.stockQty)}</span>
                        <span className="text-[11px] font-black text-da-depotBlue">৳{toBangla(prod.rate)}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {/* STEP 2: Cart */}
        {step === 2 && !isGatePassReady && (
          <>
            <div className="bg-white rounded-xl border border-gray-300 shadow-sm overflow-hidden mt-1 shrink-0">
              <div className="bg-gray-100 py-1.5 text-[11px] font-bold text-da-textDark text-center border-b border-gray-300">আইটেম {toBangla(cart.length)}টি | মোট পণ্য {toBangla(cart.reduce((acc, item) => acc + (Number(item.quantity) || 0), 0))}টি</div>
              <div className="grid grid-cols-[1fr_55px_65px_75px] gap-1 bg-da-depotNavy p-2 text-[11px] font-bold text-white text-center">
                <div className="text-left pl-1">পণ্য</div><div>পরিমাণ</div><div>দর</div><div className="text-right pr-1">মোট</div>
              </div>
              {cart.map((item, idx) => (
                <div key={idx} className="border-b border-gray-200 last:border-0 px-2 py-1.5">
                  <div className="grid grid-cols-[1fr_55px_65px_75px] gap-1 items-center">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <button onClick={() => removeFromCart(item.id)} className="text-red-500 p-1 bg-red-50 rounded shrink-0"><Trash2 size={14}/></button>
                      <div className="min-w-0">
                        <p className="text-[11px] font-bold text-gray-800 truncate">{item.name}</p>
                        {item.company && <p className="text-[11px] font-bold text-da-textDark truncate">{item.company}</p>}
                      </div>
                    </div>
                    <input type="number" value={item.quantity} onChange={(e) => updateQty(item.id, e.target.value)} className="w-full text-center border rounded py-1 text-[11px] font-bold" />
                    <input type="number" value={item.rate} onChange={(e) => updateRate(item.id, e.target.value)} className="w-full text-center border rounded py-1 text-[11px] font-bold text-da-textDark" />
                    <div className="text-right pr-1 font-bold text-xs">৳ {toBangla((Number(item.quantity) || 0) * (Number(item.rate) || 0))}</div>
                  </div>
                </div>
              ))}
            </div>
            <div className="bg-white rounded-xl border border-gray-300 shadow-sm p-2.5 mt-1 shrink-0">
              <div className="flex justify-between font-bold text-base text-gray-800 mb-2"><span>সাব টোটাল</span><span>৳{formatMoney(subTotal)}</span></div>
              <div className="flex flex-col gap-2">
                <div className="bg-gray-50 p-2 rounded-lg border border-gray-200">
                  <div className="flex justify-between items-center cursor-pointer" onClick={() => setHasDiscount(!hasDiscount)}>
                    <span className="font-bold text-xs flex items-center gap-1">ডিসকাউন্ট <Tag size={12}/></span>
                    <div className={`w-10 h-5 rounded-full relative ${hasDiscount ? 'bg-da-depotBlue' : 'bg-gray-300'}`}><div className={`w-4 h-4 bg-white rounded-full absolute top-0.5 transition-all ${hasDiscount ? 'translate-x-5' : 'translate-x-0.5'}`}></div></div>
                  </div>
                  {hasDiscount && <input type="number" placeholder="পরিমাণ" value={discountAmount} onChange={e => setDiscountAmount(e.target.value)} className="mt-1.5 w-full border rounded p-2 text-sm" />}
                </div>
                <div className="bg-gray-50 p-2 rounded-lg border border-gray-200">
                  <div className="flex justify-between items-center cursor-pointer" onClick={() => { setHasDelivery(!hasDelivery); if (hasDelivery) setDeliveryCharge(''); }}>
                    <span className="font-bold text-xs flex items-center gap-1">
                      {mode === 'purchase' ? 'কোম্পানি গাড়ি ভাড়া দিয়েছে?' : 'গাড়ি ভাড়া ডিপো দিচ্ছে?'} <Truck size={12}/>
                    </span>
                    <div className={`w-10 h-5 rounded-full relative ${hasDelivery ? 'bg-da-depotBlue' : 'bg-gray-300'}`}><div className={`w-4 h-4 bg-white rounded-full absolute top-0.5 transition-all ${hasDelivery ? 'translate-x-5' : 'translate-x-0.5'}`}></div></div>
                  </div>
                  {hasDelivery ? (
                    <div className="mt-1.5">
                      <input type="number" placeholder="গাড়ি ভাড়ার পরিমাণ (৳)" value={deliveryCharge} onChange={e => setDeliveryCharge(e.target.value)} className="w-full border rounded p-2 text-sm" />
                      <p className="text-[11px] text-gray-500 mt-1">
                        {mode === 'purchase'
                          ? '* এই টাকা ডিপোর ক্যাশে জমা হবে (পণ্যের বিলে যোগ হবে না)।'
                          : '* শুধু পরিবহন তথ্যে দেখাবে ও ডিপোর ক্যাশ/খরচে যাবে (ক্রেতার বিলে যোগ হবে না)।'}
                      </p>
                    </div>
                  ) : (
                    <InfoTip text="বন্ধ থাকলে: যে মাল নিচ্ছে সে নিজেই গাড়ি ভাড়া দিবে (রিসিপ্টে দেখাবে না)।" />
                  )}
                </div>
              </div>
              {depotGoodsReceipt && (
                <div className="flex justify-between font-bold text-sm text-gray-700 mt-2 border-t pt-2">
                  <span>মোট ওজন</span>
                  <span>{toBangla(Math.round(totalWeightKg * 100) / 100)} কেজি ({toBangla(Math.round(totalTon * 1000) / 1000)} টন)</span>
                </div>
              )}
              <div className="flex justify-between font-black text-lg text-da-textDark mt-2 border-t pt-2"><span>সর্বমোট</span><span>৳{formatMoney(finalTotal)}</span></div>
            </div>
          </>
        )}

        {/* STEP 3: Information */}
        {step === 3 && !isGatePassReady && (
          <>
            <div className="bg-da-depotNavy text-white rounded-xl p-3 flex justify-between items-center shadow-md mb-1">
              <span className="font-bold text-sm">সর্বমোট</span><span className="font-black text-xl">{toBangla(finalTotal)}</span>
            </div>
            
            {depotGoodsReceipt && (
              <div className="bg-white rounded-xl border border-gray-300 shadow-sm p-2.5 flex justify-between font-bold text-sm text-gray-700">
                <span>মোট ওজন</span>
                <span>{toBangla(Math.round(totalWeightKg * 100) / 100)} কেজি ({toBangla(Math.round(totalTon * 1000) / 1000)} টন)</span>
              </div>
            )}
            {depotGoodsReceipt && depotSettlementPreview && (
              <div className="bg-white rounded-xl border border-gray-300 shadow-sm p-2.5 flex flex-col gap-1">
                <p className="text-xs font-bold text-da-textDark border-b border-gray-200 pb-1">নিট হিসাব প্রিভিউ — {depotSettlementPreview.companyName} (বর্তমান হিসাব অনুযায়ী, সেভে এই নিয়মেই কাটবে)</p>
                {depotSettlementPreview.pawnaNet === null || !depotSettlementPreview.compute ? (
                  <InfoTip text="কোম্পানির পাওনা হিসাব লোড হয়নি — নিট প্রিভিউ দেখানো যাচ্ছে না। সেভের সময় তাজা হিসাব থেকে অগ্রিম/পাওনা কাটবে।" />
                ) : (() => {
                  const s = depotSettlementPreview.compute(finalTotal, totalWeightKg);
                  const row = (label: string, value: string, cls = 'text-gray-700') => (
                    <div className={`flex justify-between font-bold text-[11px] ${cls}`}><span>{label}</span><span>{value}</span></div>
                  );
                  return (<>
                    {row('সর্বমোট (মালের দাম)', `৳${formatMoney(finalTotal)}`)}
                    {row('অগ্রিম থেকে কাটবে', `৳${formatMoney(s.advanceUsed)}`)}
                    {row('পাওনা থেকে কাটবে', `৳${formatMoney(s.receivableUsed)}`)}
                    {row('বাকিতে যোগ হবে (অতিরিক্ত)', `৳${formatMoney(s.excess)}`, s.excess > 0 ? 'text-red-600' : 'text-gray-700')}
                    {row('সেভের পর মালের অবস্থা', s.dueNew > 0 ? `বাকি ৳${formatMoney(s.dueNew)}` : s.dueNew < 0 ? `অগ্রিম ৳${formatMoney(-s.dueNew)}` : 'বাকি/অগ্রিম নেই')}
                    {row('টন কমিশন পাওনায় যোগ হবে', `৳${formatMoney(s.tonCommission)}`)}
                    {row('সেভের পর পাওনা খাতের নিট', `৳${formatMoney(s.pawnaNetAfter)}`, s.pawnaNetAfter < 0 ? 'text-red-600' : 'text-emerald-700')}
                    <div className="flex justify-between font-black text-xs border-t border-gray-200 pt-1">
                      <span>নিট অবস্থা</span>
                      <span className={s.netAfter > 0 ? 'text-emerald-700' : s.netAfter < 0 ? 'text-red-600' : 'text-gray-700'}>
                        {s.netAfter > 0 ? `নিট পাওনা (আমি পাব) ৳${formatMoney(s.netAfter)}` : s.netAfter < 0 ? `নিট দেনা (আমাকে দিতে হবে) ৳${formatMoney(-s.netAfter)}` : 'নিট ব্যালান্স শূন্য'}
                      </span>
                    </div>
                  </>);
                })()}
              </div>
            )}
            {!depotGoodsReceipt && (<>
            <div className="flex flex-col gap-1 mt-1 shrink-0">
               <div className="flex justify-between items-center">
                 <label className="text-xs font-bold text-da-textDark">{mode === 'purchase' ? 'অগ্রিম দিয়েছি' : 'অ্যাডভান্স পেয়েছি'}</label>
                 <div className="flex gap-1.5">
                   <button onClick={() => setCashReceived(finalTotal.toString())} className="text-[11px] font-bold bg-green-100 text-green-700 px-2 py-1 rounded border">পুরো টাকা</button>
                   <button onClick={() => setCashReceived('0')} className="text-[11px] font-bold bg-red-100 text-red-700 px-2 py-1 rounded border">বাকি</button>
                 </div>
               </div>
               <input type="number" value={cashReceived} onChange={(e) => setCashReceived(e.target.value)} className="w-full bg-white border rounded-lg p-2.5 outline-none font-bold text-lg shadow-sm mt-1" placeholder="0" />
            </div>

            <div className="flex items-center justify-between px-1 mb-2 shrink-0">
               {mode === 'purchase'
                 ? <span className="text-sm font-bold text-gray-800">অগ্রিম জমা হবে: <span className="text-da-textDark">{toBangla(Math.max(0, (parseInt(cashReceived) || 0) - finalTotal))}</span></span>
                 : <span className="text-sm font-bold text-gray-800">ফেরত দিবেন: <span className="text-da-textDark">{toBangla(Math.max(0, (parseInt(cashReceived) || 0) - finalTotal))}</span></span>}
               {dueAmount > 0 && <span className="text-red-500 font-bold text-sm">{mode === 'purchase' ? 'বাকি থাকবে' : 'বাকি'}: ৳{formatMoney(dueAmount)}</span>}
            </div>

            </>)}
            {!depotGoodsReceipt && (mode === 'sale' || mode === 'purchase') && (
              <div className="flex flex-col gap-1 mt-1 shrink-0">
                <label className="text-xs font-bold text-da-textDark">পেমেন্ট মাধ্যম</label>
                <select value={paymentMethod} onChange={e => setPaymentMethod(e.target.value)} className="w-full bg-white border rounded-lg p-2.5 outline-none font-bold text-sm shadow-sm">
                  {PAYMENT_METHODS.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
                </select>
                {paymentMethod === 'bank' && (
                  <BankSelect value={bankName} onChange={setBankName}
                    businessId={activeBusiness?.id} isDemoMode={isDemoMode} />
                )}
              </div>
            )}

            <div className="bg-white p-3 rounded-xl border border-gray-300 shadow-sm flex flex-col gap-3 mt-1">
              <h3 className="text-sm font-bold text-da-textDark border-b pb-1">{partyLabel} তথ্য</h3>
              
              {parties.length > 0 && (
                <select value={partyId} onChange={e => setPartyId(e.target.value)} className="w-full bg-gray-50 border rounded-lg p-2 text-sm outline-none mb-1">
                  <option value="">-- সেভ করা {partyLabel} --</option>
                  {parties.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              )}

              {/* ধাপ E: সিলেক্ট করা পার্টির নাম বদলালে partyId clear — ডেমো ও
                  লাইভ দুটোতেই, নইলে বদলানো নামের বাকি পুরনো পার্টির
                  হিসাবে যেত। নাম হুবহু মিললে সিলেকশন থাকে। */}
              <input type="text" value={partyName} onChange={e => { setPartyName(e.target.value); if (partyId && e.target.value !== parties.find(x => x.id === partyId)?.name) setPartyId(''); }} placeholder="নাম *" className="w-full border rounded-lg p-2 text-sm outline-none" />
              {isDemoMode && allowTypedPartyCreate && !depotGoodsReceipt && dueAmount > 0 && !partyId && (mode === 'sale' || mode === 'purchase') && (
                <p className="text-[11px] font-bold text-da-textMuted flex items-center gap-1">বাকি <InfoTip title="বাকি" text={partyName.trim()
                  ? `বাকি আছে — “${partyName.trim()}” নামে নতুন ${partyLabel} তৈরি হয়ে তার হিসাবে বাকি যাবে।`
                  : `বাকি আছে — ${partyLabel} তালিকা থেকে সিলেক্ট করুন, অথবা নাম লিখুন (নতুন ${partyLabel} তৈরি হবে)।`} /></p>
              )}
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                <input type="text" value={partyPhone} onChange={e => setPartyPhone(e.target.value)} placeholder="মোবাইল" className="w-full border rounded-lg p-2 text-sm outline-none" />
                <input type="text" value={partyAddress} onChange={e => setPartyAddress(e.target.value)} placeholder="ঠিকানা" className="w-full border rounded-lg p-2 text-sm outline-none" />
              </div>

              {/* পারচেজের জন্য বাড়তি ফিল্ড */}
              {mode === 'purchase' && (
                <div className="flex gap-2 mt-1">
                  <div className="flex-1">
                    <label className="text-[11px] font-bold text-gray-500 mb-1 block">ব্যাচ</label>
                    <input type="text" value={batch} onChange={e => setBatch(e.target.value)} placeholder="ব্যাচ" className="w-full border rounded-lg p-2 text-sm outline-none" />
                  </div>
                  <div className="flex-1">
                    <label className="text-[11px] font-bold text-gray-500 mb-1 block">চালান নং</label>
                    <input type="text" value={challan} onChange={e => setChallan(e.target.value)} placeholder="চালান নং" className="w-full border rounded-lg p-2 text-sm outline-none" />
                  </div>
                </div>
              )}

              {!depotGoodsReceipt && (<>
              <h3 className="text-sm font-bold text-da-textDark border-b pb-1 mt-2">পরিবহন তথ্য</h3>
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                <input type="text" value={vehicleNo} onChange={e => setVehicleNo(e.target.value)} placeholder="গাড়ি নম্বর" className="w-full border rounded-lg p-2 text-sm outline-none" />
                <input type="text" value={vDriverName} onChange={e => setVDriverName(e.target.value)} placeholder="ড্রাইভার নাম" className="w-full border rounded-lg p-2 text-sm outline-none" />
              </div>
              <input type="text" value={vDriverPhone} onChange={e => setVDriverPhone(e.target.value)} placeholder="ড্রাইভার মোবাইল" className="w-full border rounded-lg p-2 text-sm outline-none" />
              </>)}

              {mode === 'purchase' && (
                <button onClick={() => receiptInputRef.current?.click()} className="w-full mt-2 border border-dashed border-gray-400 rounded-lg p-2 flex items-center justify-center gap-2 text-sm text-gray-600 hover:bg-gray-50 transition">
                  {receiptImage ? <span className="text-green-600 truncate">{receiptImage.name}</span> : <><ImageIcon size={16}/> রিসিপ্টের ছবি আপলোড করুন</>}
                </button>
              )}
              <input type="file" ref={receiptInputRef} onChange={(e) => setReceiptImage(e.target.files?.[0] || null)} accept="image/*" className="hidden" />

              <textarea value={remarks} onChange={e => setRemarks(e.target.value)} placeholder="মন্তব্য" className="w-full border rounded-lg p-2 text-sm outline-none mt-2" />
            </div>
          </>
        )}
      </main>

      {/* Fixed Bottom Buttons */}
      {!isGatePassReady && (
        <div className="fixed bottom-0 left-0 w-full bg-white border-t p-2.5 z-50 print:hidden">
          {step === 1 && (
            <div className="flex justify-between items-center bg-gradient-to-r from-da-depotBlue to-da-depotNavy text-white p-3 rounded-2xl shadow-lg">
              <div className="flex flex-col"><span className="text-[11px] opacity-80">মোট</span><span className="font-black text-xl">৳{formatMoney(finalTotal)}</span></div>
              <div className="flex items-center gap-3">
                <div className="text-right text-[11px] font-bold text-amber-200">আইটেম: {toBangla(cart.length)} | পণ্য: {toBangla(cart.reduce((a, i) => a + (Number(i.quantity) || 0), 0))}</div>
                <button onClick={() => setStep(2)} disabled={cart.length === 0} className="bg-white text-da-textDark px-5 py-2.5 rounded-xl font-black"><ChevronRight size={20}/></button>
              </div>
            </div>
          )}
          {step === 2 && <button onClick={() => setStep(3)} className="w-full bg-da-depotNavy text-white py-3 rounded-xl font-bold">এগিয়ে যান</button>}
          {step === 3 && <button onClick={handleProceedToGatePass} className="w-full bg-da-depotNavy text-white py-3 rounded-xl font-bold flex justify-center gap-2"><CheckCircle size={18}/> চালান কনফার্ম করুন</button>}
        </div>
      )}

      {/* Filter Modal */}
      {isFilterOpen && (
        <div className="fixed inset-0 bg-black/50 z-[100] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-2xl w-full max-w-xs overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="bg-da-depotBlue p-3 flex justify-between items-center text-white">
              <h2 className="font-bold text-sm flex items-center gap-2"><Filter size={16}/> ফিল্টার</h2>
              <button onClick={() => setIsFilterOpen(false)} className="p-1 bg-white/20 rounded-full"><X size={16}/></button>
            </div>
            <div className="p-3 flex flex-col gap-4 max-h-[60vh] overflow-y-auto">
              <div>
                <p className="text-xs font-bold text-gray-500 mb-2 border-b border-gray-200 pb-1">ক্যাটাগরি</p>
                <div className="flex flex-col gap-1.5">
                  {allCategories.map(cat => (
                    <button key={cat} onClick={() => setSelectedCategory(cat)} className={`flex justify-between items-center p-2 rounded-lg border text-sm ${selectedCategory === cat ? 'border-da-depotBlue bg-green-50 text-da-depotBlue font-bold' : 'border-gray-200 text-gray-500'}`}>
                      {labelBn(cat)} {selectedCategory === cat && <CheckCircle size={16}/>}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <p className="text-xs font-bold text-gray-500 mb-2 border-b border-gray-200 pb-1">কোম্পানি</p>
                <div className="flex flex-col gap-1.5">
                  {allCompanies.map(comp => (
                    <button key={comp} onClick={() => setSelectedCompany(comp)} className={`flex justify-between items-center p-2 rounded-lg border text-sm ${selectedCompany === comp ? 'border-da-depotNavy bg-da-depotBg text-da-textDark font-bold' : 'border-gray-200 text-gray-500'}`}>
                      {comp} {selectedCompany === comp && <CheckCircle size={16}/>}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <div className="p-3 border-t border-gray-200 bg-gray-50">
              <button onClick={() => setIsFilterOpen(false)} className="w-full bg-da-depotNavy text-white py-2.5 rounded-lg font-bold shadow-sm">অ্যাপ্লাই করুন</button>
            </div>
          </div>
        </div>
      )}

      <ReceiptModal
        isOpen={isGatePassReady}
        onClose={() => setIsGatePassReady(false)}
        onCancel={() => { setIsGatePassReady(false); setStep(1); setCart([]); }}
        onFinalize={handleFinalize}
        isSaving={isSaving}
        data={receiptData}
      />
    </div>
  );
}