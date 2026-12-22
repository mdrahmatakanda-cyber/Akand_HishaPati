import { useState, useEffect, useMemo, useRef } from 'react';
import { ModeBadge, InfoTip } from '../../components/ui';
import { PersonPhotoField, DocumentFilesField, BankSelect } from '../../components/FormKit';
import { 
  ArrowLeft, Search, Plus, X, Loader2, 
  User, Phone, MapPin, Wallet, 
  ReceiptText, Clock, CheckCircle2, AlertTriangle, ArrowRightLeft,
  Image as ImageIcon, FileText, Truck, Edit3, Store, Building2, Trash2, ExternalLink,
  RotateCcw, LayoutGrid, List, Hash
} from 'lucide-react';
import { toBangla, toMoney, toSignedMoney, clampQty, moneyInputError, qtyInputError, formatMoney, dueAdvanceTotals, formatDate , PAYMENT_METHODS, paymentMethodLabel } from '../../lib/utils';
import { useAppContext } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';
import { fetchDealers, fetchProducts, DEALERS_CACHE_NAME, isServingStaleCache } from '../../lib/db';
import {
  demoDepotDealers, demoDepots, demoTransfers, demoDepotProductRows,
  demoDealerLedgerRows, demoRecordDealerLedgerAction, demoCollectOrPayDue,
  demoUpsertDealer, demoDeleteDealer, demoUpsertDepot, demoDeleteDepot, demoDeleteDealerTransferLine,
  demoDealerLedger, demoDeletedItems,
} from '../../lib/demoData';
import { uploadImageToSupabase, getUpstashFileUrl , uploadDocumentFiles } from '../../lib/upload';
import { showAppToast } from '../../components/PremiumToast';
import { Pagination, EmptyState, LoadErrorState, usePagination } from '../../components/ListHelpers';
import { deleteDealerTransferLine } from '../../lib/transferDelete';

interface Props {
  onBack: () => void;
  onNavigate: (screen: string) => void;
}

export default function DepotDealerPage({ onBack, onNavigate }: Props) {
  const { isDemoMode } = useAppContext();
  const { activeBusiness } = useAuth();
  // ধাপ ২: প্রোডাক্ট/ক্যাটাগরি/কোম্পানি কমন — মালিকের সব ব্যবসা।
  const allBizIds = activeBusiness?.id ? [activeBusiness.id] : []; // fix16: শপ/ডিপো সম্পূর্ণ আলাদা — শুধু সক্রিয় ব্যবসা

  const [activeTab, setActiveTab] = useState<'dealer' | 'depot'>('dealer');
  // আপডেট ৪ — ডিলার তালিকা/কার্ড ভিউ টগল (একই search/pagination/data)।
  const [dealerView, setDealerView] = useState<'list' | 'card'>('list');
  const [searchQuery, setSearchQuery] = useState('');
  
  const [dealers, setDealers] = useState<any[]>([]);
  const [depots, setDepots] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  // ক্যাশ থেকে পুরনো তথ্য দেখানো হচ্ছে কি না (db.ts, TTL ৭ দিন)।
  const [isStaleData, setIsStaleData] = useState(false);
  const [loadWarning, setLoadWarning] = useState<string | null>(null);
  const [loadingDocKey, setLoadingDocKey] = useState<string | null>(null);
  
  const [selectedDealer, setSelectedDealer] = useState<any>(null);
  const [selectedDepot, setSelectedDepot] = useState<any>(null);

  // ডিলার মডাল স্টেট
  const [isAddDealerModalOpen, setIsAddDealerModalOpen] = useState(false);
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  
  // ডিপো মডাল স্টেট
  const [isAddDepotModalOpen, setIsAddDepotModalOpen] = useState(false);
  const [newDepotForm, setNewDepotForm] = useState({ name: '', depot_code: '', owner_name: '', owner_phone: '', owner_phone_2: '', address: '' });
  
  // ডিপো আপলোড স্টেট
  const [depotImage, setDepotImage] = useState<File | null>(null);
  const [depotDocs, setDepotDocs] = useState<File[]>([]);

  // ডিলার ফর্ম স্টেট
  const [newDealer, setNewDealer] = useState({ name: '', phone: '', phone_2: '', area: '', dealer_code: '', previous_due: '', shop_name: '', trade_license: '' });
  const [dealerImage, setDealerImage] = useState<File | null>(null);
  const [dealerDocs, setDealerDocs] = useState<File[]>([]);
  
  // ডিলার এডিট স্টেট
  const [editDealerImage, setEditDealerImage] = useState<File | null>(null);
  const [editDealerDocs, setEditDealerDocs] = useState<File[]>([]);
  const [removedDealerDocs, setRemovedDealerDocs] = useState<string[]>([]);
  const editImageInputRef = useRef<HTMLInputElement>(null);

  const [editDealerData, setEditDealerData] = useState({ name: '', phone: '', phone_2: '', area: '', dealer_code: '', previous_due: '', shop_name: '', trade_license: '' });
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [paymentBank, setPaymentBank] = useState('');
  const [deleteConfirmType, setDeleteConfirmType] = useState<'dealer' | 'depot' | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // ✅ ডিলার ট্রান্সফার, রিটার্ন ও লেজার স্টেট
  const [dealerLedger, setDealerLedger] = useState<any[]>([]);
  // fix22 (২১): লেজার লাইনে চাপ দিলে detail, ভেতরে ডিলিট।
  const [selectedLedgerLine, setSelectedLedgerLine] = useState<any | null>(null);
  const [depotProducts, setDepotProducts] = useState<any[]>([]);
  // Wave 2 (5g) — ডিপো বিস্তারিত ভিউয়ের লেনদেন সারাংশ (depot_transfers থেকে)।
  const [depotTransfers, setDepotTransfers] = useState<any[]>([]);
  const [depotSummaryLoading, setDepotSummaryLoading] = useState(false);
  const [ledgerTab, setLedgerTab] = useState<'all' | 'transfer' | 'payment_return'>('all');
  const [dealerActionModal, setDealerActionModal] = useState<'transfer' | 'return' | null>(null);
  const [isSavingAction, setIsSavingAction] = useState(false);
  const [dealerActionForm, setDealerActionForm] = useState({
    productId: '',
    quantity: '',
    unitPrice: '',
    totalAmount: '',
    paidNow: '',
    isDamaged: true,
    notes: ''
  });
  
  const showToast = showAppToast; // ধাপ ৫: global toast একটাই

  // Wave 2 (5c) — বাকি ঋণাত্মক হলে সেটা অগ্রিম। toMoney() ঋণাত্মক অঙ্ক 0-তে
  // ক্ল্যাম্প করে বলে বাকি সব জায়গায় কাঁচা Number() দিয়ে পড়া হয়।
  const dueDisplay = (due: number | string | null | undefined) => {
    const v = Math.round(Number(due || 0));
    return v < 0
      ? { label: 'অগ্রিম', value: Math.abs(v), cls: 'text-da-green' }
      : { label: 'বাকি', value: v, cls: v > 0 ? 'text-da-red' : 'text-da-green' };
  };

  // আপডেট ৪ — রিয়েল মোডে shop_name/trade_license কলাম না থাকলে (SQL
  // মাইগ্রেশন update4-dealer-fields.sql এখনো না চললে) এরর স্পষ্টভাবে
  // দেখানো হয়; ঘর দুটি নীরবে বাদ দিয়ে সেভ করা হয় না।
  const dealerSaveError = (error: any) => {
    const msg = String(error?.message || error || '');
    if (/shop_name|trade_license/.test(msg) || error?.code === 'PGRST204' || error?.code === '42703') {
      return 'ডাটাবেজে দোকানের নাম / ট্রেড লাইসেন্স কলাম এখনো যোগ হয়নি — supabase/migrations/update4-dealer-fields.sql চালানোর পর আবার চেষ্টা করুন। মূল এরর: ' + msg;
    }
    return msg;
  };

  const fetchData = async () => {
    setIsLoading(true);
    setLoadError(false);
    setIsStaleData(false);
    try {
      if (isDemoMode) {
        // ডেমো store-এর তালিকাই — যোগ/এডিট/মুছা store-এ লেখা হয়।
        setLoadWarning(null);
        setDealers(demoDepotDealers.map((d: any) => ({ ...d })));
        setDepots(demoDepots.map((d: any) => ({ ...d, documents: d.documents || [] })));
      } else {
        if (!activeBusiness?.id) return;

        // ডিলার তালিকা db.ts হেলপার থেকে (Wave 3, 12g) — লাইভ ফেচ
        // ব্যর্থ হলে শেষ ক্যাশ (৭ দিনের মধ্যে) ফেরে, আর তখন
        // "পুরনো তথ্য" ব্যাজ দেখানো হয়।
        const [dealerList, depRes] = await Promise.all([
          fetchDealers(activeBusiness.id, false),
          supabase.from('depots').select('*').eq('business_id', activeBusiness.id).is('deleted_at', null).order('created_at', { ascending: false })
        ]);

        if (depRes.error) throw depRes.error;

        setIsStaleData(isServingStaleCache(DEALERS_CACHE_NAME, activeBusiness.id));
        setDealers(dealerList || []);
        setDepots(depRes.data || []);
      }
    } catch {
      showToast('ডাটা লোড করতে সমস্যা হয়েছে', 'error');
      setLoadError(true);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [isDemoMode, activeBusiness?.id]);

  // আপডেট ২ — ট্রান্সফার পেজ থেকে এলে sessionStorage-এর ডিলার আইডি
  // একবার পড়ে (মুছে) সরাসরি ওই ডিলারের প্রোফাইল/বিস্তারিত খোলা হয়।
  const [transferDealerId] = useState<string | null>(() => {
    try {
      const v = sessionStorage.getItem('transfer_dealer_profile_id');
      if (v) sessionStorage.removeItem('transfer_dealer_profile_id');
      return v;
    } catch { return null; }
  });
  useEffect(() => {
    if (!transferDealerId || dealers.length === 0) return;
    const found = dealers.find((d: any) => String(d.id) === String(transferDealerId));
    if (found) { setActiveTab('dealer'); setSelectedDealer(found); }
  }, [transferDealerId, dealers]);

  const fetchDealerDetailsData = async (dealerId: string) => {
    try {
      if (isDemoMode) {
        setDepotProducts(demoDepotProductRows());
        setDealerLedger(demoDealerLedgerRows(dealerId));
        return;
      }
      if (!activeBusiness?.id) return;

      const [ledgerRes, prodList] = await Promise.all([
        supabase.from('depot_dealer_ledger').select('*').eq('business_id', activeBusiness.id).eq('dealer_id', dealerId).order('created_at', { ascending: false }),
        // পণ্য তালিকা db.ts হেলপার থেকে (Wave 3, 12g)।
        fetchProducts(allBizIds, false, activeBusiness.id)
      ]);

      if (ledgerRes.error) {
        setLoadWarning(`সতর্কতা: ডিলারের লেজার লোড হয়নি (${ledgerRes.error.message}) — মোট হিসাব ভুল দেখাতে পারে। পেজ আবার খুলে দেখুন।`);
      } else setDealerLedger((ledgerRes.data || []).filter((r: any) => !r.deleted_at));
      setDepotProducts((prodList as any[]) || []);
    } catch (err: any) {
      setLoadWarning('সতর্কতা: ডিলারের বিস্তারিত লোড হয়নি (' + (err?.message || err) + ')। পেজ আবার খুলে দেখুন।');
    }
  };

  useEffect(() => {
    if (selectedDealer) {
      fetchDealerDetailsData(selectedDealer.id);
      setLedgerTab('all');
    } else {
      setDealerLedger([]);
    }
  }, [selectedDealer?.id, isDemoMode, activeBusiness?.id]);

  // Wave 2 (5g) — নির্বাচিত ডিপোর ট্রান্সফার সারাংশ: এই ডিপো থেকে পাঠানো
  // ও এই ডিপোতে পাওয়া ট্রান্সফার (depot_transfers-এর from/destination)।
  // পণ্যের স্টক ডিপোভিত্তিক আলাদা করে রাখা হয় না (products-এ একটাই
  // depot_stock_quantity), তাই ডিপোভিত্তিক স্টক দেখানো যায় না।
  const fetchDepotSummary = async (depotId: string) => {
    if (isDemoMode) {
      setDepotTransfers(demoTransfers
        .filter((t: any) => !t.deleted_at && t.kind === 'depot_transfer'
          && (String(t.from_depot_id || 'dep1') === String(depotId) || String(t.to_depot_id) === String(depotId)))
        .slice(0, 10)
        .map((t: any) => ({ ...t, from_depot_id: t.from_depot_id || 'dep1', created_at: new Date(t.rawDate).toISOString() })));
      return;
    }
    if (!activeBusiness?.id) return;
    setDepotSummaryLoading(true);
    try {
      // destination/to কলাম না থাকলে (SQL 09-এর আগে) সরল রূপে fallback —
      // সারাংশ খালি দেখাবে না, অন্তত এই ডিপো থেকে পাঠানো ট্রান্সফার আসবে।
      const attempts = [
        () => supabase.from('depot_transfers').select('*')
          .or(`from_depot_id.eq.${depotId},destination_depot_id.eq.${depotId},to_depot_id.eq.${depotId}`)
          .order('created_at', { ascending: false }).limit(10),
        () => supabase.from('depot_transfers').select('*')
          .or(`from_depot_id.eq.${depotId},to_depot_id.eq.${depotId}`).limit(10),
        () => supabase.from('depot_transfers').select('*')
          .eq('from_depot_id', depotId).limit(10),
      ];
      let lastError: any = null;
      for (const attempt of attempts) {
        const { data, error } = await attempt();
        if (!error) { setDepotTransfers((data || []).filter((t: any) => !t.deleted_at)); lastError = null; break; }
        lastError = error;
        if (!/does not exist|schema cache/i.test(String(error.message || ''))) break;
      }
      if (lastError) {
        setLoadWarning(`সতর্কতা: ডিপোর ট্রান্সফার সারাংশ লোড হয়নি (${lastError.message})। পেজ আবার খুলে দেখুন।`);
      }
    } catch (err: any) {
      setLoadWarning('সতর্কতা: ডিপোর ট্রান্সফার সারাংশ লোড হয়নি (' + (err?.message || err) + ')।');
    } finally {
      setDepotSummaryLoading(false);
    }
  };

  useEffect(() => {
    if (selectedDepot) fetchDepotSummary(selectedDepot.id);
    else setDepotTransfers([]);
  }, [selectedDepot?.id, isDemoMode, activeBusiness?.id]);

  const depotOutTransfers = depotTransfers.filter(t => t.from_depot_id === selectedDepot?.id);
  const depotInTransfers = depotTransfers.filter(t => t.from_depot_id !== selectedDepot?.id);
  const depotOutTotal = depotOutTransfers.reduce((s, t) => s + Number(t.total_amount || 0), 0);
  const depotInTotal = depotInTransfers.reduce((s, t) => s + Number(t.total_amount || 0), 0);

  const openDealerActionModal = (type: 'transfer' | 'return') => {
    setDealerActionForm({ productId: '', quantity: '', unitPrice: '', totalAmount: '', paidNow: '', isDamaged: true, notes: '' });
    setDealerActionModal(type);
  };

  const handleSaveDealerAction = async () => {
    if (!selectedDealer || !dealerActionModal) return;
    // Step 2 — MONEY: পরিমাণ >= ১ (ট্রান্সফারে), সব টাকার অঙ্ক পূর্ণ টাকায় গোল;
    // ট্রান্সফারে এখনই দেওয়া টাকা মোটের বেশি হতে পারবে না।
    const qErr = qtyInputError(dealerActionForm.quantity);
    if (qErr) return showToast(qErr, 'error');
    const qtyRaw = Number(dealerActionForm.quantity) || 0;
    const qty = dealerActionModal === 'transfer' ? clampQty(qtyRaw) : Math.max(0, Math.floor(qtyRaw));
    const rate = Number(dealerActionForm.unitPrice) || 0;
    // Wave 2 (5b) — ট্রান্সফারে মোট বিল qty × rate থেকে হিসাব হয়; ফিল্ডটি
    // read-only, তবু সেভের আগে হিসাবের সাথে মিলিয়ে নেওয়া হয়।
    const expectedTotal = toMoney(qty * rate);
    const total = expectedTotal;
    // M-19: বেশি নগদ কেটে ফেলা নয় — বাড়তি অগ্রিম হয়।
    const paid = dealerActionModal === 'transfer' ? toMoney(dealerActionForm.paidNow) : 0;

    if (dealerActionModal === 'transfer') {
      if (!dealerActionForm.productId || qtyRaw <= 0 || rate <= 0 || total <= 0) {
        return showToast('পণ্য, পরিমাণ এবং একক দর দিন', 'error');
      }
      if (toMoney(dealerActionForm.totalAmount) !== expectedTotal) {
        return showToast('মোট বিল পরিমাণ × দরের সাথে মিলছে না', 'error');
      }
    } else {
      // M-18: ফেরতে পণ্য/পরিমাণ/দর আবশ্যক, অঙ্ক পরিমাণ × দরে বাঁধা।
      if (!dealerActionForm.productId || qty <= 0 || rate <= 0 || total <= 0) {
        return showToast('ফেরতের জন্য পণ্য, পরিমাণ এবং একক দর দিন', 'error');
      }
      if (dealerActionForm.totalAmount && toMoney(dealerActionForm.totalAmount) !== expectedTotal) {
        return showToast('ফেরতের মোট পরিমাণ × দরের সাথে মিলছে না', 'error');
      }
      {
        // রিটার্ন দেওয়া মালের বেশি হতে পারবে না (লেজার থেকে; কোম্পানি
        // সরাসরি ডেলিভারি ও ডিপো বিক্রির লেজার row-ও এতে ধরা পড়ে)।
        const delivered = dealerLedger.filter(l => l.entry_type === 'transfer' && l.product_id === dealerActionForm.productId).reduce((s, l) => s + Number(l.quantity || 0), 0);
        const alreadyReturned = dealerLedger.filter(l => l.entry_type === 'return' && l.product_id === dealerActionForm.productId).reduce((s, l) => s + Number(l.quantity || 0), 0);
        const outstanding = delivered - alreadyReturned;
        if (qty > outstanding) return showToast(`এই পণ্য মোট ${toBangla(outstanding)}টি দেওয়া হয়েছে — এর বেশি রিটার্ন করা যাবে না`, 'error');
      }
    }

    setIsSavingAction(true);
    try {
      const prod = depotProducts.find(p => p.id === dealerActionForm.productId);
      const autoNote = [
        prod ? `পণ্য: ${prod.name}` : '',
        qty > 0 ? `পরিমাণ: ${qty}` : '',
        dealerActionModal === 'return' ? (dealerActionForm.isDamaged ? 'ড্যামেজ রিটার্ন' : 'ভালো মাল রিটার্ন') : '',
        dealerActionForm.notes
      ].filter(Boolean).join(' | ');

      // Wave 2 (5a) — স্টক DB থেকে তাজা পড়ে যাচাই করা হয়: স্টকের বেশি
      // ট্রান্সফার চুপচাপ ক্ল্যাম্প নয়, সরাসরি ব্লক। তাজা পড়া না গেলে
      // লোড করা মানটাই ব্যবহার হয়।
      let availableStock = prod ? Number(prod.depot_stock_quantity || 0) : 0;
      if (!isDemoMode && activeBusiness?.id && dealerActionModal === 'transfer' && dealerActionForm.productId) {
        const { data: freshProd } = await supabase.from('products').select('depot_stock_quantity').eq('id', dealerActionForm.productId).single();
        if (freshProd) availableStock = Number((freshProd as any).depot_stock_quantity || 0);
      }
      if (dealerActionModal === 'transfer' && qty > availableStock) {
        return showToast(`স্টকে আছে ${toBangla(availableStock)}টি — ${toBangla(qty)}টি দেওয়া যাবে না`, 'error');
      }

      // Wave 2 (5c) — বাকি কাঁচা পড়া হয় (toMoney ঋণাত্মককে 0 করে); বেশি
      // জমা বা বেশি রিটার্ন হলে বাকি ঋণাত্মক থাকে, অর্থাৎ অগ্রিম।
      let prevDue = toSignedMoney(selectedDealer.due_balance);
      if (!isDemoMode && activeBusiness?.id) {
        const { data: dlrRow, error: dlrErr } = await supabase.from('dealers')
          .select('due_balance').eq('id', selectedDealer.id).single();
        if (dlrErr) throw dlrErr;
        prevDue = toSignedMoney((dlrRow as any)?.due_balance);
      }
      const newDue = dealerActionModal === 'transfer'
        ? prevDue + (total - paid)
        : prevDue - total;

      if (!isDemoMode && !activeBusiness?.id) throw new Error('ব্যবসা লোড হয়নি — সেভ করা যাবে না।');
      if (!isDemoMode && activeBusiness?.id) {
        // Step 2 item 4 — ক্ষতিপূরণমূলক রোলব্যাক: লেজার insert -> স্টক update ->
        // বাকি update। পরের কোনো ধাপ ফেল করলে আগের ধাপগুলো ফিরিয়ে নেওয়া হয়
        // (লেজার রো ডিলিট, স্টক আগের মানে ফেরত), যাতে অর্ধেক-সেভ না থাকে।
        // প্রতিটি বিপরীত ধাপই এই ফাইলে আগে থেকে থাকা একটিমাত্র update/delete।
        const prevStock = prod ? availableStock : null;
        let ledgerId: string | null = null;
        let stockChanged = false;
        try {
          const { data: ledData, error: ledErr } = await supabase.from('depot_dealer_ledger').insert([{
            business_id: activeBusiness.id,
            dealer_id: selectedDealer.id,
            product_id: dealerActionForm.productId || null,
            entry_type: dealerActionModal,
            is_damaged: dealerActionModal === 'return' ? dealerActionForm.isDamaged : false,
            quantity: qty,
            total_amount: total,
            paid_amount: dealerActionModal === 'transfer' ? paid : 0,
            notes: autoNote,
            entry_date: new Date().toISOString().split('T')[0],
          }]).select('id').single();
          if (ledErr) throw ledErr;
          ledgerId = (ledData as any)?.id ?? null;

          // স্টক আপডেট: ট্রান্সফার হলে কমবে, ভালো মাল রিটার্ন হলে বাড়বে (ড্যামেজ রিটার্নে ভালো স্টক বাড়বে না)
          if (prod && qty > 0) {
            if (dealerActionModal === 'transfer') {
              // Wave 2 (5a): qty <= availableStock আগেই যাচাই করা হয়েছে।
              const newQty = availableStock - qty;
              const { error: pErr } = await supabase.from('products').update({ depot_stock_quantity: newQty }).eq('id', prod.id);
              if (pErr) throw pErr;
              stockChanged = true;
            } else if (dealerActionModal === 'return' && !dealerActionForm.isDamaged) {
              const { data: freshProd2 } = await supabase.from('products')
                .select('depot_stock_quantity').eq('id', prod.id).single();
              const baseStock = freshProd2 ? Number((freshProd2 as any).depot_stock_quantity || 0) : Number(prod.depot_stock_quantity || 0);
              const newQty = baseStock + qty;
              const { error: pErr } = await supabase.from('products').update({ depot_stock_quantity: newQty }).eq('id', prod.id);
              if (pErr) throw pErr;
              stockChanged = true;
            }
          }

          // ডিলারের বাকি আপডেট
          const { error: dErr } = await supabase.from('dealers').update({ due_balance: newDue }).eq('id', selectedDealer.id);
          if (dErr) throw dErr;
        } catch (stepErr: any) {
          // ক্ষতিপূরণ: লেজার রো মুছে ফেলা + স্টক আগের মানে ফেরত। বাকি আপডেট
          // হয়নি বা ফেল করেছে — সেটা আর ছোঁয়া হয় না (আগের মানই বহাল থাকে)।
          if (ledgerId) await supabase.from('depot_dealer_ledger').delete().eq('id', ledgerId);
          if (stockChanged && prod && prevStock !== null) {
            await supabase.from('products').update({ depot_stock_quantity: prevStock }).eq('id', prod.id);
          }
          throw stepErr;
        }

        await fetchDealerDetailsData(selectedDealer.id);
        fetchData();
      } else {
        // ডেমো store-এ লেখা: স্টক, ডিলার বাকি, লেজার (product_idসহ)।
        const result = demoRecordDealerLedgerAction({
          dealerId: String(selectedDealer.id),
          entryType: dealerActionModal,
          productId: dealerActionForm.productId || undefined,
          quantity: qty,
          totalAmount: total,
          paidAmount: paid,
          isDamaged: dealerActionForm.isDamaged,
          notes: autoNote,
        });
        setDealerLedger(demoDealerLedgerRows(selectedDealer.id));
        setDepotProducts(demoDepotProductRows());
        setDealers(demoDepotDealers.map((d: any) => ({ ...d })));
        setSelectedDealer({ ...selectedDealer, due_balance: result.newDue });
      }

      setSelectedDealer({ ...selectedDealer, due_balance: newDue });
      showToast(dealerActionModal === 'transfer' ? 'মাল ট্রান্সফার সফল হয়েছে!' : 'রিটার্ন সফলভাবে সেভ হয়েছে!');
      setDealerActionModal(null);
    } catch (error: any) {
      // Step 2 item 4: আংশিক সেভ হয়ে থাকলে সার্ভারের তাজা অবস্থা আবার টানা হয়,
      // যাতে UI-তে ভুল বাকি/স্টক দেখা না যায়। সাকসেস দেখানো হয় না।
      if (!isDemoMode && activeBusiness?.id) {
        await fetchDealerDetailsData(selectedDealer.id);
        fetchData();
      }
      showToast('সেভ করতে সমস্যা হয়েছে: ' + error.message, 'error');
    } finally {
      setIsSavingAction(false);
    }
  };

  // ✅ ডিলারের সংক্ষিপ্ত হিসাব
  const totalTransferred = dealerLedger.filter(l => l.entry_type === 'transfer').reduce((s, l) => s + Number(l.total_amount || 0), 0);
  const totalDealerPaid = dealerLedger.reduce((s, l) => {
    if (l.entry_type === 'payment') return s + Number(l.total_amount || 0);
    if (l.entry_type === 'transfer') return s + Number(l.paid_amount || 0);
    return s;
  }, 0);
  const totalDealerReturned = dealerLedger.filter(l => l.entry_type === 'return').reduce((s, l) => s + Number(l.total_amount || 0), 0);
  // ধাপ ৩ (১৩,০০০ অমিলের ব্যাখ্যা): বাকি = পূর্বের বাকি/অন্যান্য
  // + ট্রান্সফার − পেমেন্ট − রিটার্ন + সমন্বয়। ট্রান্সফার মোটের সাথে
  // বাকি সরাসরি মিলবে না — পূর্বের বাকি/পেমেন্ট/রিটার্ন বাদ দিতে হয়।
  const totalDealerAdjustment = dealerLedger.filter(l => l.entry_type === 'adjustment').reduce((s, l) => s + Number(l.total_amount || 0), 0);
  const dealerOpeningOther = selectedDealer
    ? toSignedMoney(selectedDealer.due_balance) - (totalTransferred - totalDealerPaid - totalDealerReturned + totalDealerAdjustment)
    : 0;

  const filteredDealerLedger = useMemo(() => {
    if (ledgerTab === 'transfer') return dealerLedger.filter(l => l.entry_type === 'transfer');
    if (ledgerTab === 'payment_return') return dealerLedger.filter(l => l.entry_type === 'payment' || l.entry_type === 'return');
    return dealerLedger;
  }, [dealerLedger, ledgerTab]);

  const filteredList = useMemo(() => {
    if (activeTab === 'dealer') {
      const q = searchQuery.toLowerCase();
      return dealers.filter(d => d.name.toLowerCase().includes(q) || (d.phone && d.phone.includes(searchQuery)) || (d.dealer_code && d.dealer_code.toLowerCase().includes(q)) || (d.shop_name && d.shop_name.toLowerCase().includes(q)) || (d.trade_license && d.trade_license.toLowerCase().includes(q)));
    } else {
      return depots.filter(d => d.name.toLowerCase().includes(searchQuery.toLowerCase()) || (d.depot_code && d.depot_code.toLowerCase().includes(searchQuery.toLowerCase())));
    }
  }, [activeTab, dealers, depots, searchQuery]);

  const dealerDueTotals = dueAdvanceTotals(dealers);
  const totalDealerDue = dealerDueTotals.due;

  // Step 4 — ডিলার/ডিপো লিস্ট ও ডিলার লেজার: ২০টি করে পেজিনেশন।
  const { page, setPage, totalPages, pagedItems: pagedList } = usePagination(filteredList, `${activeTab}|${searchQuery}`);
  const { page: ledgerPage, setPage: setLedgerPage, totalPages: ledgerTotalPages, pagedItems: pagedLedger } = usePagination(filteredDealerLedger, `${ledgerTab}|${selectedDealer?.id}`);

  // ✅ ফাইল দেখার ফাংশন
  const handleViewDocument = async (fileKey: string) => {
    try {
      setLoadingDocKey(fileKey);
      let url = fileKey;
      
      if (!fileKey.startsWith('http')) {
        url = await getUpstashFileUrl(fileKey);
      }

      // ✅ নতুন ট্যাবে ফাইল ওপেন করার জন্য (ডাউনলোড হবে না)
      const link = document.createElement('a');
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.click();
      
    } catch (error: any) {
      showToast('ফাইল দেখতে সমস্যা হয়েছে: ' + error.message, 'error');
    } finally {
      setLoadingDocKey(null);
    }
  };

  // --- ডিলার ফাংশন ---
  const handleAddDealer = async () => {
    if (!newDealer.name || !newDealer.phone) return showToast('নাম এবং মোবাইল নম্বর আবশ্যক', 'error');
    // ধাপ ৫: ডিলার কোড আবশ্যক ও অনন্য (একই কোড দুই ডিলারের নয়)।
    if (!newDealer.dealer_code.trim()) return showToast('ডিলার কোড আবশ্যক (যেমন DLR-001)', 'error');
    if (dealers.some(d => String(d.dealer_code || '').trim().toLowerCase() === newDealer.dealer_code.trim().toLowerCase()))
      return showToast('এই ডিলার কোড আগে থেকেই আছে — অন্য কোড দিন', 'error');
    setIsSaving(true);
    try {
      if (!isDemoMode && !activeBusiness?.id) throw new Error('ব্যবসা লোড হয়নি — সেভ করা যাবে না।');
      let uploadedImageUrl = '';
      let uploadedDocs: string[] = [];
      if (!isDemoMode && !activeBusiness?.id) throw new Error('ব্যবসা লোড হয়নি — ডিপো সেভ করা যাবে না।');
      if (!isDemoMode && activeBusiness?.id) {
        if (dealerImage) uploadedImageUrl = await uploadImageToSupabase(dealerImage, 'dealers');
        if (dealerDocs.length) uploadedDocs = await uploadDocumentFiles(dealerDocs, 'dealer_docs');

        const { error } = await supabase.from('dealers').insert([{
          business_id: activeBusiness.id,
          dealer_code: newDealer.dealer_code,
          name: newDealer.name,
          shop_name: newDealer.shop_name.trim() || null,
          trade_license: newDealer.trade_license.trim() || null,
          phone: newDealer.phone,
          phone_2: newDealer.phone_2,
          area: newDealer.area,
          due_balance: toSignedMoney(newDealer.previous_due),
          image_url: uploadedImageUrl,
          documents: uploadedDocs
        }]);
        if (error) throw error;
        fetchData();
      } else {
        const newD = {
          id: Date.now().toString(), ...newDealer,
          shop_name: newDealer.shop_name.trim(), trade_license: newDealer.trade_license.trim(),
          due_balance: toSignedMoney(newDealer.previous_due),
          image_url: dealerImage ? URL.createObjectURL(dealerImage) : '',
          documents: dealerDocs.map(f => f.name)
        };
        demoUpsertDealer(newD);
        setDealers(demoDepotDealers.map((d: any) => ({ ...d })));
      }
      
      setIsAddDealerModalOpen(false);
      setNewDealer({ name: '', phone: '', phone_2: '', area: '', dealer_code: '', previous_due: '', shop_name: '', trade_license: '' });
      setDealerImage(null); setDealerDocs([]);
      showToast('নতুন ডিলার যোগ হয়েছে!');
    } catch (error: any) { showToast(dealerSaveError(error), 'error'); } finally { setIsSaving(false); }
  };

  const openProfileModal = (dealer: any, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setSelectedDealer(dealer);
    setEditDealerData({
      name: dealer.name || '', phone: dealer.phone || '', phone_2: dealer.phone_2 || '', area: dealer.area || '',
      dealer_code: dealer.dealer_code || '', previous_due: dealer.due_balance ? dealer.due_balance.toString() : '0',
      shop_name: dealer.shop_name || '', trade_license: dealer.trade_license || ''
    });
    setEditDealerImage(null);
    setEditDealerDocs([]);
    setIsEditingProfile(false);
    setIsProfileModalOpen(true);
  };

  const handleUpdateDealer = async () => {
    if (!editDealerData.name || !editDealerData.phone) return showToast('নাম এবং মোবাইল আবশ্যক', 'error');
    if (!editDealerData.dealer_code.trim()) return showToast('ডিলার কোড আবশ্যক (যেমন DLR-001)', 'error');
    if (dealers.some(d => String(d.id) !== String(selectedDealer?.id) && String(d.dealer_code || '').trim().toLowerCase() === editDealerData.dealer_code.trim().toLowerCase()))
      return showToast('এই ডিলার কোড অন্য ডিলারের আছে — অন্য কোড দিন', 'error');
    setIsSaving(true);
    try {
      if (!isDemoMode && !activeBusiness?.id) throw new Error('ব্যবসা লোড হয়নি — সেভ করা যাবে না।');
      let uploadedImageUrl = selectedDealer.image_url || '';
      // আগের ডকুমেন্ট থাকে, নতুনগুলো যোগ হয়।
      let uploadedDocs: string[] = (Array.isArray(selectedDealer.documents) ? [...selectedDealer.documents] : []).filter((d: string) => !removedDealerDocs.includes(d));

      if (!isDemoMode && activeBusiness?.id) {
        if (editDealerImage) uploadedImageUrl = await uploadImageToSupabase(editDealerImage, 'dealers');
        if (editDealerDocs.length) {
          uploadedDocs = [...uploadedDocs, ...(await uploadDocumentFiles(editDealerDocs, 'dealer_docs'))];
        }

        const { error } = await supabase.from('dealers').update({
          name: editDealerData.name, phone: editDealerData.phone, phone_2: editDealerData.phone_2, area: editDealerData.area,
          shop_name: editDealerData.shop_name.trim() || null, trade_license: editDealerData.trade_license.trim() || null,
          dealer_code: editDealerData.dealer_code, due_balance: toSignedMoney(editDealerData.previous_due),
          image_url: uploadedImageUrl, documents: uploadedDocs
        }).eq('id', selectedDealer.id);

        if (error) throw error;
        fetchData();
        setSelectedDealer({ ...selectedDealer, name: editDealerData.name, phone: editDealerData.phone, phone_2: editDealerData.phone_2, area: editDealerData.area, shop_name: editDealerData.shop_name.trim(), trade_license: editDealerData.trade_license.trim(), dealer_code: editDealerData.dealer_code, due_balance: toSignedMoney(editDealerData.previous_due), image_url: uploadedImageUrl, documents: uploadedDocs });
        // Wave 2 (5d): পূর্বের বাকি বদলে থাকলে পার্থক্যটা লেজারে 'adjustment'
        // এন্ট্রি হিসাবে লেখা হয় — চুপচাপ due_balance বদলানো হয় না।
        // 'adjustment' ধরনটি ডাটাবেজে গৃহীত কি না, তা লাইভে যাচাই হয়নি
        // (খসড়া RPC-তে শুধু transfer/return/payment আছে); লেখা না গেলে
        // প্রোফাইল সেভ থাকবে, কিন্তু সেটা স্পষ্ট জানানো হবে — ভুল সাকসেস নয়।
        const dueDiff = toSignedMoney(editDealerData.previous_due) - Math.round(Number(selectedDealer.due_balance || 0));
        if (dueDiff !== 0) {
          const { error: adjErr } = await supabase.from('depot_dealer_ledger').insert([{
            business_id: activeBusiness.id,
            dealer_id: selectedDealer.id,
            product_id: null,
            entry_type: 'adjustment',
            is_damaged: false,
            quantity: 0,
            total_amount: dueDiff,
            paid_amount: 0,
            notes: `পূর্বের বাকি সমন্বয়: ৳${toBangla(selectedDealer.due_balance || 0)} → ৳${toBangla(editDealerData.previous_due || 0)}`,
            entry_date: new Date().toISOString().split('T')[0],
          }]);
          await fetchDealerDetailsData(selectedDealer.id);
          setIsEditingProfile(false);
          if (adjErr) {
            showToast('প্রোফাইল সেভ হয়েছে, কিন্তু বাকি সমন্বয়ের লেজার এন্ট্রি লেখা যায়নি: ' + adjErr.message, 'error');
            return;
          }
          showToast('ডিলারের তথ্য আপডেট হয়েছে!');
          return;
        }
      } else {
        // ডেমো store-এ এডিট; বাকি বদলে থাকলে সমন্বয় লেজারও store-এ।
        const demoDiff = toSignedMoney(editDealerData.previous_due) - Math.round(Number(selectedDealer.due_balance || 0));
        if (demoDiff !== 0) {
          demoRecordDealerLedgerAction({
            dealerId: String(selectedDealer.id), entryType: 'adjustment',
            totalAmount: demoDiff,
            notes: `পূর্বের বাকি সমন্বয়: ৳${toBangla(selectedDealer.due_balance || 0)} → ৳${toBangla(editDealerData.previous_due || 0)}`,
          });
        }
        const updatedRow = demoUpsertDealer({
          ...selectedDealer,
          name: editDealerData.name, phone: editDealerData.phone, phone_2: editDealerData.phone_2,
          area: editDealerData.area, shop_name: editDealerData.shop_name.trim(),
          trade_license: editDealerData.trade_license.trim(),
          dealer_code: editDealerData.dealer_code,
          due_balance: toSignedMoney(editDealerData.previous_due),
          image_url: editDealerImage ? URL.createObjectURL(editDealerImage) : selectedDealer.image_url,
          documents: [...(selectedDealer.documents || []).filter((d: string) => !removedDealerDocs.includes(d)), ...editDealerDocs.map(f => f.name)],
        });
        setDealers(demoDepotDealers.map((d: any) => ({ ...d })));
        setSelectedDealer({ ...updatedRow });
        setDealerLedger(demoDealerLedgerRows(selectedDealer.id));
      }
      setIsEditingProfile(false);
      showToast('ডিলারের তথ্য আপডেট হয়েছে!');
    } catch (error: any) { showToast(dealerSaveError(error), 'error'); } finally { setIsSaving(false); }
  };

  const handlePayment = async () => {
    // Step 2 — MONEY: পেমেন্টের অঙ্ক পূর্ণ টাকায় গোল করা হয়।
    const amount = toMoney(paymentAmount);
    if (!paymentAmount || amount <= 0) return showToast('সঠিক টাকার পরিমাণ দিন', 'error');
    if (paymentMethod === 'bank' && !paymentBank.trim()) return showToast('কোন ব্যাংক তা বেছে নিন', 'error');
    const payErr = moneyInputError(paymentAmount);
    if (payErr) return showToast(payErr, 'error');
    setIsSaving(true);
    try {
      if (!isDemoMode && !activeBusiness?.id) throw new Error('ব্যবসা লোড হয়নি — সেভ করা যাবে না।');
      // তাজা বাকি পড়ে তারপর কমানো; বেশি জমা অগ্রিম থাকে।
      let prevDue = toSignedMoney(selectedDealer.due_balance);
      if (!isDemoMode) {
        const { data: dlrRow, error: dlrErr } = await supabase.from('dealers')
          .select('due_balance').eq('id', selectedDealer.id).single();
        if (dlrErr) throw dlrErr;
        prevDue = toSignedMoney((dlrRow as any)?.due_balance);
      }
      const newDue = prevDue - amount;

      if (isDemoMode) {
        if (!demoDepotDealers.some((d: any) => String(d.id) === String(selectedDealer.id))) {
          demoUpsertDealer({ ...selectedDealer });
        }
        demoCollectOrPayDue({
          kind: 'dealer', partyId: String(selectedDealer.id), amount, isDepot: true,
          note: `ডিলার পেমেন্ট জমা | মাধ্যম: ${paymentMethodLabel(paymentMethod, paymentBank)}`,
        });
        const fresh = demoDepotDealers.find((d: any) => String(d.id) === String(selectedDealer.id));
        setDealers(demoDepotDealers.map((d: any) => ({ ...d })));
        setDealerLedger(demoDealerLedgerRows(selectedDealer.id));
        setSelectedDealer({ ...selectedDealer, due_balance: fresh ? Math.round(Number(fresh.due_balance || 0)) : newDue });
      } else {
        // Step 2 item 4: লেজার insert -> বাকি update। বাকি আপডেট ফেল করলে
        // এইমাত্র ঢোকানো লেজার রোটি মুছে ফেলা হয় (ক্ষতিপূরণমূলক রোলব্যাক)।
        let ledgerId: string | null = null;
        try {
          const ledPayload: Record<string, any> = {
            business_id: activeBusiness?.id,
            dealer_id: selectedDealer.id,
            entry_type: 'payment',
            total_amount: amount,
            payment_method: paymentMethod,
            bank_name: paymentMethod === 'bank' ? paymentBank.trim() : null,
            notes: `ডিলার পেমেন্ট জমা | মাধ্যম: ${paymentMethodLabel(paymentMethod, paymentBank)}`,
            entry_date: new Date().toISOString().split('T')[0]
          };
          let { data: ledData, error: ledErr } = await supabase.from('depot_dealer_ledger').insert([ledPayload]).select('id').single();
          if (ledErr && /bank_name|payment_method/i.test(String(ledErr.message || ''))) {
            delete ledPayload.bank_name; delete ledPayload.payment_method;
            ({ data: ledData, error: ledErr } = await supabase.from('depot_dealer_ledger').insert([ledPayload]).select('id').single());
          }
          if (ledErr) throw ledErr;
          ledgerId = (ledData as any)?.id ?? null;

          const { error } = await supabase.from('dealers').update({ due_balance: newDue }).eq('id', selectedDealer.id);
          if (error) throw error;
        } catch (stepErr: any) {
          if (ledgerId) await supabase.from('depot_dealer_ledger').delete().eq('id', ledgerId);
          throw stepErr;
        }
        fetchData();
        fetchDealerDetailsData(selectedDealer.id);
        setSelectedDealer({ ...selectedDealer, due_balance: newDue });
      }
      setIsPaymentModalOpen(false); setPaymentAmount(''); setPaymentMethod('cash'); setPaymentBank(''); showToast('টাকা জমা সফল হয়েছে!');
    } catch (error: any) {
      // Step 2 item 4: আংশিক সেভ হয়ে থাকলে তাজা অবস্থা আবার টানা হয়; সাকসেস নয়।
      if (!isDemoMode && activeBusiness?.id) {
        await fetchDealerDetailsData(selectedDealer.id);
        fetchData();
      }
      showToast(error.message, 'error');
    } finally { setIsSaving(false); }
  };

  const handleDeleteDealer = async () => {
    if (!selectedDealer) return;
    setIsDeleting(true);
    try {
      if (isDemoMode) {
        demoDeleteDealer(selectedDealer.id);
        setDealers(demoDepotDealers.map((d: any) => ({ ...d })));
      }
      else if (!activeBusiness?.id) throw new Error('ব্যবসা লোড হয়নি।');
      else {
        const { error } = await supabase.from('dealers').update({ deleted_at: new Date().toISOString() }).eq('id', selectedDealer.id);
        if (error) throw error;
        fetchData();
      }
      setIsProfileModalOpen(false); setSelectedDealer(null); setDeleteConfirmType(null); showToast('ডিলার ডিলিট হয়েছে!');
    } catch (error: any) { showToast(error.message, 'error'); } finally { setIsDeleting(false); }
  };

  const handleDeleteDepot = async () => {
    if (!selectedDepot) return;
    setIsDeleting(true);
    try {
      if (isDemoMode) {
        demoDeleteDepot(selectedDepot.id);
        setDepots(demoDepots.map((d: any) => ({ ...d, documents: d.documents || [] })));
      }
      else if (!activeBusiness?.id) throw new Error('ব্যবসা লোড হয়নি।');
      else {
        const { error } = await supabase.from('depots').update({ deleted_at: new Date().toISOString() }).eq('id', selectedDepot.id);
        if (error) throw error;
        fetchData();
      }
      setSelectedDepot(null); setDeleteConfirmType(null); showToast('ডিপো ডিলিট হয়েছে!');
    } catch (error: any) { showToast(error.message, 'error'); } finally { setIsDeleting(false); }
  };

  // --- ডিপো ফাংশন ---
  const handleAddDepot = async () => {
    if (!newDepotForm.name) return showToast('ডিপোর নাম আবশ্যক', 'error');
    setIsSaving(true);
    try {
      let uploadedImageUrl = '';
      let uploadedDocs: string[] = [];
      if (!isDemoMode && !activeBusiness?.id) throw new Error('ব্যবসা লোড হয়নি — ডিপো সেভ করা যাবে না।');
      if (!isDemoMode && activeBusiness?.id) {
        if (depotImage) uploadedImageUrl = await uploadImageToSupabase(depotImage, 'depots');
        if (depotDocs.length) uploadedDocs = await uploadDocumentFiles(depotDocs, 'depot_docs');

        const { error } = await supabase.from('depots').insert([{
          business_id: activeBusiness.id,
          name: newDepotForm.name,
          depot_code: newDepotForm.depot_code,
          owner_name: newDepotForm.owner_name,
          owner_phone: newDepotForm.owner_phone,
          owner_phone_2: newDepotForm.owner_phone_2,
          address: newDepotForm.address,
          image_url: uploadedImageUrl,
          documents: uploadedDocs
        }]);
        if (error) throw error;
        fetchData();
      } else {
        const newD = {
          id: Date.now().toString(),
          ...newDepotForm,
          phone: newDepotForm.owner_phone,
          image_url: depotImage ? URL.createObjectURL(depotImage) : '',
          documents: depotDocs.map(f => f.name)
        };
        demoUpsertDepot(newD);
        setDepots(demoDepots.map((d: any) => ({ ...d, documents: d.documents || [] })));
      }
      
      setIsAddDepotModalOpen(false);
      setNewDepotForm({ name: '', depot_code: '', owner_name: '', owner_phone: '', owner_phone_2: '', address: '' });
      setDepotImage(null); setDepotDocs([]);
      showToast('নতুন ডিপো যোগ হয়েছে!');
    } catch (error: any) { showToast(error.message, 'error'); } finally { setIsSaving(false); }
  };

  return (
    <div className="h-[100dvh] bg-da-depotBg text-da-textDark font-serif flex flex-col overflow-hidden w-full relative">
      

      <header className="bg-da-depotNavy text-white shadow-md shrink-0 z-40">
        <div className="px-3 py-2.5 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button onClick={selectedDealer ? () => setSelectedDealer(null) : selectedDepot ? () => setSelectedDepot(null) : onBack} className="p-1.5 bg-white/10 rounded-lg hover:bg-white/20 transition">
              <ArrowLeft size={20} />
            </button>
            <h1 className="font-bold text-lg">
              {selectedDealer ? 'ডিলার বিস্তারিত' : selectedDepot ? 'ডিপো বিস্তারিত' : 'ডিলার ও ডিপো'}
            </h1><ModeBadge mode="depot" />
          </div>
          {selectedDealer && (
            <button onClick={() => openProfileModal(selectedDealer)} className="flex items-center gap-1.5 bg-white/10 hover:bg-white/20 px-2.5 py-1.5 rounded-lg transition active:scale-95">
              <User size={16} />
              <span className="text-xs font-bold">প্রোফাইল</span>
            </button>
          )}
        </div>

        {/* টগল বার (ডিলার / ডিপো) */}
        {!selectedDealer && !selectedDepot && (
          <div className="flex px-3 pb-2 gap-2">
            <button onClick={() => setActiveTab('dealer')} className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 ${activeTab === 'dealer' ? 'bg-white text-da-depotNavy shadow-sm' : 'bg-white/10 text-white/80'}`}>
              <User size={14}/> ডিলার
            </button>
            <button onClick={() => setActiveTab('depot')} className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 ${activeTab === 'depot' ? 'bg-white text-da-depotNavy shadow-sm' : 'bg-white/10 text-white/80'}`}>
              <Building2 size={14}/> ডিপো
            </button>
          </div>
        )}
      </header>

      <main className="flex-1 overflow-y-auto p-2.5 flex flex-col gap-2.5 pb-24">
        {loadWarning && (
          <div className="bg-red-50 border border-red-300 rounded-xl px-3 py-2 flex items-start gap-2 shrink-0">
            <AlertTriangle size={16} className="text-red-600 shrink-0 mt-0.5"/>
            <p className="flex-1 text-[11px] font-bold text-red-900 leading-relaxed">{loadWarning}</p>
            <button onClick={() => setLoadWarning(null)} className="p-0.5 text-red-700 shrink-0" aria-label="বন্ধ করুন"><X size={14}/></button>
          </div>
        )}
        
        {/* ==================== ডিলার ভিউ ==================== */}
        {!selectedDealer && !selectedDepot && activeTab === 'dealer' && (
          <>
            <div className="bg-gradient-to-r from-da-depotNavy to-da-depotBlue text-white p-3 rounded-xl shadow-md flex justify-between items-center shrink-0">
              <div className="flex-1 text-center border-r border-white/20">
                <p className="text-xs font-bold text-blue-100">মোট ডিলার</p>
                <p className="text-xl font-black mt-1">{isLoading ? '...' : toBangla(dealers.length)} জন</p>
              </div>
              <div className="flex-1 text-center">
                <p className="text-xs font-bold text-blue-100">মোট বাকি</p>
                <p className="text-xl font-black mt-1 text-da-depotAmber">{isLoading ? '...' : formatMoney(totalDealerDue)} ৳</p>
                {dealerDueTotals.advance > 0 && <p className="text-[11px] font-bold text-blue-100">অগ্রিম {formatMoney(dealerDueTotals.advance)} ৳ (আলাদা)</p>}
              </div>
            </div>
            {isStaleData && <div className="bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-bold px-3 py-2 rounded-xl shrink-0">পুরনো তথ্য — ইন্টারনেট নেই, শেষ সেভ করা ডিলার তালিকা দেখানো হচ্ছে</div>}

            <div className="flex items-center gap-2 shrink-0">
              <div className="flex-1 min-w-0 bg-white border border-da-cardBorder rounded-xl px-3 py-2 flex items-center gap-2 shadow-sm focus-within:border-da-blue">
                <Search size={18} className="text-da-textMuted shrink-0" />
                <input type="text" placeholder="নাম, আইডি, দোকান বা মোবাইল খুঁজুন" value={searchQuery} onChange={e => setSearchQuery(e.target.value)} className="w-full min-w-0 outline-none text-sm bg-transparent" />
              </div>
              <div className="flex bg-white border border-da-cardBorder rounded-xl p-1 shadow-sm shrink-0" role="group" aria-label="ডিলার ভিউ">
                <button type="button" onClick={() => setDealerView('list')} aria-pressed={dealerView === 'list'} className={`flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-bold transition ${dealerView === 'list' ? 'bg-da-depotNavy text-white shadow-sm' : 'text-da-textMuted'}`}><List size={14}/> তালিকা</button>
                <button type="button" onClick={() => setDealerView('card')} aria-pressed={dealerView === 'card'} className={`flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-bold transition ${dealerView === 'card' ? 'bg-da-depotNavy text-white shadow-sm' : 'text-da-textMuted'}`}><LayoutGrid size={14}/> কার্ড</button>
              </div>
            </div>

            {isLoading ? (
              <div className="flex justify-center items-center mt-10"><Loader2 className="animate-spin text-da-depotBlue" size={32}/></div>
            ) : loadError ? (
              <LoadErrorState onRetry={fetchData} />
            ) : filteredList.length === 0 ? (
              <EmptyState icon={<User size={40} />} title="কোনো ডিলার পাওয়া যায়নি" hint="নিচের বাটনে ক্লিক করে নতুন ডিলার যোগ করুন।" />
            ) : (
              <>
                {dealerView === 'card' ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {pagedList.map(dealer => (
                  <div key={dealer.id} onClick={() => setSelectedDealer(dealer)} className="bg-white p-3 rounded-xl border border-da-cardBorder shadow-sm cursor-pointer active:scale-[0.98] transition-transform flex flex-col gap-1.5 min-w-0">
                    <div className="flex items-start justify-between gap-1.5">
                      <div className="w-10 h-10 bg-da-depotBg rounded-full flex items-center justify-center text-da-depotBlue shrink-0 border border-da-cardBorder overflow-hidden">
                        {dealer.image_url ? <img src={dealer.image_url} alt="" className="w-full h-full object-cover" /> : <User size={20} />}
                      </div>
                      <button type="button" onClick={(e) => openProfileModal(dealer, e)} aria-label="ডিলার প্রোফাইল" className="p-1.5 bg-da-depotBlue/10 text-da-depotBlue rounded-lg border border-da-depotBlue/20 active:scale-95 transition shrink-0"><User size={13}/></button>
                    </div>
                    <div className="min-w-0">
                      <h3 className="font-bold text-[13px] text-da-textDark truncate">{dealer.name}</h3>
                      {dealer.dealer_code && <span className="inline-block text-[11px] font-bold bg-da-depotBlue/10 text-da-depotBlue px-1.5 py-0.5 rounded border border-da-depotBlue/20 mt-0.5">আইডি: {dealer.dealer_code}</span>}
                    </div>
                    <p className="text-[11px] font-bold text-da-depotBlue truncate flex items-center gap-1"><Store size={11} className="shrink-0" /> {dealer.shop_name || 'দোকানের নাম দেওয়া হয়নি'}</p>
                    <p className="text-[11px] text-da-textMuted truncate flex items-center gap-1"><Phone size={10} className="shrink-0" /> {dealer.phone}{dealer.phone_2 ? ` / ${dealer.phone_2}` : ''}</p>
                    <p className="text-[11px] text-da-textMuted truncate flex items-center gap-1"><MapPin size={10} className="shrink-0" /> {dealer.area || 'এলাকা দেওয়া হয়নি'}</p>
                    <div className="mt-auto pt-2 border-t border-da-cardBorder flex items-center justify-between">
                      <span className="text-[11px] font-bold text-da-textMuted uppercase">{dueDisplay(dealer.due_balance).label}</span>
                      <span className={`font-black text-[13px] ${dueDisplay(dealer.due_balance).cls}`}>৳{formatMoney(dueDisplay(dealer.due_balance).value)}</span>
                    </div>
                  </div>
                  ))}
                </div>
                ) : (
                <div className="flex flex-col gap-1.5">
                  {pagedList.map(dealer => (
                  <div key={dealer.id} onClick={() => setSelectedDealer(dealer)} className="bg-white px-2.5 py-2 rounded-xl border border-da-cardBorder shadow-sm flex items-center justify-between cursor-pointer active:scale-[0.98] transition-transform">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 bg-da-depotBg rounded-full flex items-center justify-center text-da-depotBlue shrink-0 border border-da-cardBorder overflow-hidden" onClick={(e) => openProfileModal(dealer, e)}>
                        {dealer.image_url ? <img src={dealer.image_url} alt="" className="w-full h-full object-cover" /> : <User size={18} />}
                      </div>
                      <div className="min-w-0" onClick={(e) => openProfileModal(dealer, e)}>
                        <div className="flex items-center gap-1.5">
                          <h3 className="font-bold text-[13px] text-da-textDark truncate">{dealer.name}</h3>
                          {dealer.dealer_code && <span className="text-[11px] bg-da-depotBlue/10 text-da-depotBlue px-1 rounded border border-da-depotBlue/20">{dealer.dealer_code}</span>}
                        </div>
                        {dealer.shop_name && <p className="text-[11px] font-bold text-da-depotBlue truncate flex items-center gap-1 mt-0.5"><Store size={10} /> {dealer.shop_name}</p>}
                        <p className="text-[11px] text-da-textMuted truncate flex items-center gap-1.5 mt-0.5">
                          <Phone size={10} /> {dealer.phone} {dealer.phone_2 ? ` / ${dealer.phone_2}` : ''} {dealer.area ? `| ${dealer.area}` : ''}
                        </p>
                      </div>
                    </div>
                    <div className="text-right shrink-0 pl-2">
                      <p className={`font-black text-[13px] ${dueDisplay(dealer.due_balance).cls}`}>৳{formatMoney(dueDisplay(dealer.due_balance).value)}</p>
                      <span className="text-[11px] font-bold text-da-textMuted uppercase">{dueDisplay(dealer.due_balance).label}</span>
                    </div>
                  </div>
                  ))}
                </div>
                )}
                <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
              </>
            )}
          </>
        )}

        {/* ==================== ডিপো ভিউ (লিস্ট) ==================== */}
        {!selectedDealer && !selectedDepot && activeTab === 'depot' && (
          <>
            <div className="bg-gradient-to-r from-da-depotNavy to-da-depotBlue text-white p-3 rounded-xl shadow-md flex justify-center items-center shrink-0">
              <div className="text-center">
                <p className="text-xs font-bold text-blue-100">মোট ডিপো</p>
                <p className="text-xl font-black mt-1">{isLoading ? '...' : toBangla(depots.length)} টি</p>
              </div>
            </div>

            <div className="bg-white border border-da-cardBorder rounded-xl px-3 py-2 flex items-center gap-2 shadow-sm focus-within:border-da-blue shrink-0">
              <Search size={18} className="text-da-textMuted" />
              <input type="text" placeholder="ডিপোর নাম বা কোড খুঁজুন" value={searchQuery} onChange={e => setSearchQuery(e.target.value)} className="w-full outline-none text-sm bg-transparent" />
            </div>

            {isLoading ? (
              <div className="flex justify-center items-center mt-10"><Loader2 className="animate-spin text-da-depotBlue" size={32}/></div>
            ) : loadError ? (
              <LoadErrorState onRetry={fetchData} />
            ) : filteredList.length === 0 ? (
              <EmptyState icon={<Building2 size={40} />} title="কোনো ডিপো পাওয়া যায়নি" hint="নিচের বাটনে ক্লিক করে নতুন ডিপো যোগ করুন।" />
            ) : (
              <>
                <div className="flex flex-col gap-1.5">
                  {pagedList.map(depot => (
                  <div 
                    key={depot.id} 
                    onClick={() => setSelectedDepot(depot)}
                    className="bg-white px-2.5 py-2 rounded-xl border border-da-cardBorder shadow-sm flex items-center justify-between cursor-pointer active:scale-[0.98] transition-transform"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 bg-da-depotBg rounded-lg flex items-center justify-center text-da-depotBlue shrink-0 overflow-hidden border border-da-cardBorder">
                        {depot.image_url ? <img src={depot.image_url} alt="" className="w-full h-full object-cover" /> : <Building2 size={18}/>}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <h3 className="font-bold text-[13px] text-da-textDark truncate">{depot.name}</h3>
                          {depot.depot_code && <span className="text-[11px] bg-da-depotBlue/10 text-da-depotBlue px-1 rounded border border-da-depotBlue/20">{depot.depot_code}</span>}
                        </div>
                        <p className="text-[11px] text-da-textMuted truncate flex items-center gap-1.5 mt-0.5">
                          <User size={10} /> {depot.owner_name || 'মালিক নেই'} | <Phone size={10} /> {depot.owner_phone} {depot.owner_phone_2 ? ` / ${depot.owner_phone_2}` : ''}
                        </p>
                      </div>
                    </div>
                    <ArrowRightLeft size={16} className="text-da-textMuted shrink-0" />
                  </div>
                  ))}
                </div>
                <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
              </>
            )}
          </>
        )}

        {/* ==================== ডিলার লেজার ভিউ ==================== */}
        {selectedDealer && (
          <>
            <div className="bg-white p-4 rounded-xl border border-da-cardBorder shadow-sm flex flex-col items-center text-center shrink-0">
              <div onClick={() => openProfileModal(selectedDealer)} className="flex flex-col items-center cursor-pointer group active:scale-95 transition-transform">
                <div className="w-16 h-16 bg-da-depotBg rounded-full flex items-center justify-center text-da-depotBlue mb-2 border border-da-cardBorder overflow-hidden group-hover:ring-2 group-hover:ring-da-depotBlue/50 transition-all">
                  {selectedDealer.image_url ? <img src={selectedDealer.image_url} alt="" className="w-full h-full object-cover" /> : <User size={32} />}
                </div>
                <h2 className="font-black text-lg text-da-textDark group-hover:text-da-depotBlue transition-colors">{selectedDealer.name}</h2>
              </div>
              {selectedDealer.shop_name && <p className="text-sm font-bold text-da-depotBlue flex items-center gap-1 mt-1"><Store size={13}/> {selectedDealer.shop_name}</p>}
              <p className="text-sm text-da-textMuted flex items-center gap-1 mt-1"><Phone size={12}/> {selectedDealer.phone} {selectedDealer.phone_2 ? ` / ${selectedDealer.phone_2}` : ''}</p>
              {selectedDealer.area && <p className="text-xs text-da-textMuted flex items-center gap-1 mt-1"><MapPin size={12}/> {selectedDealer.area}</p>}
              {selectedDealer.trade_license && <p className="text-xs text-da-textMuted flex items-center gap-1 mt-1"><FileText size={12}/> ট্রেড লাইসেন্স: {selectedDealer.trade_license}</p>}
              
              <div className="w-full mt-3 pt-3 border-t border-da-cardBorder flex justify-between items-center">
                <span className="text-sm font-bold text-da-textDark">{dueDisplay(selectedDealer.due_balance).label === 'অগ্রিম' ? 'অগ্রিম (ডিলারের কাছে)' : 'বর্তমান বাকি'}</span>
                <span className={`font-black text-xl ${dueDisplay(selectedDealer.due_balance).cls}`}>৳{formatMoney(dueDisplay(selectedDealer.due_balance).value)}</span>
              </div>

              {selectedDealer.documents && selectedDealer.documents.length > 0 && (
                <div className="w-full mt-2 bg-da-depotBg px-2 py-1.5 rounded-lg border border-da-cardBorder text-left flex items-start gap-1.5">
                  <FileText size={14} className="text-da-depotNavy shrink-0 mt-0.5" />
                  <div className="flex flex-wrap gap-1.5 overflow-x-auto">
                    {selectedDealer.documents.map((doc: string, idx: number) => (
                      <button key={idx} onClick={() => handleViewDocument(doc)} disabled={loadingDocKey === doc} className="text-[11px] font-bold text-da-depotBlue bg-white px-2 py-1 rounded border border-da-cardBorder whitespace-nowrap flex items-center gap-1 active:scale-95 transition">
                        {loadingDocKey === doc ? <Loader2 size={10} className="animate-spin" /> : <ExternalLink size={10} />} ডকুমেন্ট দেখুন
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-3 lg:grid-cols-5 gap-1.5 shrink-0">
              <button onClick={() => openDealerActionModal('transfer')} className="bg-da-depotBlue text-white py-2.5 rounded-lg font-bold shadow-sm flex flex-col items-center justify-center gap-1 active:scale-95 transition">
                <Truck size={16}/> <span className="text-[11px]">মাল ট্রান্সফার</span>
              </button>
              <button onClick={() => setIsPaymentModalOpen(true)} className="bg-da-green text-white py-2.5 rounded-lg font-bold shadow-sm flex flex-col items-center justify-center gap-1 active:scale-95 transition">
                <Wallet size={16}/> <span className="text-[11px]">পেমেন্ট</span>
              </button>
              <button onClick={() => openDealerActionModal('return')} className="bg-red-600 text-white py-2.5 rounded-lg font-bold shadow-sm flex flex-col items-center justify-center gap-1 active:scale-95 transition">
                <RotateCcw size={16}/> <span className="text-[11px]">রিটার্ন</span>
              </button>
            </div>

            {/* ডিলারের সংক্ষিপ্ত হিসাব */}
            <div className="bg-white rounded-xl border border-da-cardBorder shadow-sm p-2.5 shrink-0 mt-1">
              <h3 className="font-bold text-[11px] text-da-textDark mb-2 flex items-center gap-1.5 border-b border-da-cardBorder pb-1.5">
                <ReceiptText size={14} className="text-da-depotBlue"/> সংক্ষিপ্ত হিসাব {selectedDealer.dealer_code ? `(${selectedDealer.dealer_code})` : ''}
              </h3>
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                <div className="bg-white p-2 rounded-lg border border-da-cardBorder flex flex-col items-center text-center">
                  <span className="text-[11px] font-bold text-da-depotNavy mb-0.5">মোট মাল ট্রান্সফার</span>
                  <span className="font-black text-sm text-da-depotNavy">৳{formatMoney(totalTransferred)}</span>
                </div>
                <div className="bg-white p-2 rounded-lg border border-da-cardBorder flex flex-col items-center text-center">
                  <span className="text-[11px] font-bold text-emerald-700 mb-0.5">মোট পেমেন্ট / জমা</span>
                  <span className="font-black text-sm text-emerald-700">৳{formatMoney(totalDealerPaid)}</span>
                </div>
                <div className="bg-white p-2 rounded-lg border border-da-cardBorder flex flex-col items-center text-center">
                  <span className="text-[11px] font-bold text-da-textMuted mb-0.5">মোট রিটার্ন</span>
                  <span className="font-black text-sm text-da-depotNavy">৳{formatMoney(totalDealerReturned)}</span>
                </div>
                <div className="bg-white p-2 rounded-lg border border-da-cardBorder flex flex-col items-center text-center">
                  <span className="text-[11px] font-bold text-red-600 mb-0.5">{dueDisplay(selectedDealer.due_balance).label === 'অগ্রিম' ? 'অগ্রিম' : 'বর্তমান বাকি'}</span>
                  <span className={`font-black text-sm ${dueDisplay(selectedDealer.due_balance).cls}`}>৳{formatMoney(dueDisplay(selectedDealer.due_balance).value)}</span>
                </div>
              </div>
              <p className="text-[11px] font-bold text-da-textMuted mt-2 leading-relaxed">
                মিলিয়ে দেখুন: পূর্বের বাকি/অন্যান্য ৳{formatMoney(dealerOpeningOther)} + ট্রান্সফার ৳{formatMoney(totalTransferred)} − পেমেন্ট ৳{formatMoney(totalDealerPaid)} − রিটার্ন ৳{formatMoney(totalDealerReturned)}{totalDealerAdjustment !== 0 ? ` + সমন্বয় ৳${formatMoney(totalDealerAdjustment)}` : ''} = {dueDisplay(selectedDealer.due_balance).label} ৳{formatMoney(dueDisplay(selectedDealer.due_balance).value)}
              </p>
            </div>

            {/* লেনদেনের ইতিহাস (বিক্রির খাতা ও পেমেন্ট/রিটার্ন ট্যাব) */}
            <div className="bg-white rounded-xl border border-da-cardBorder shadow-sm p-3 shrink-0 mt-1">
              <h3 className="font-bold text-sm text-da-textDark mb-2 flex items-center gap-2 border-b border-da-cardBorder pb-2">
                <Clock size={16} className="text-da-depotBlue"/> লেনদেনের ইতিহাস
              </h3>
              <div className="grid grid-cols-3 gap-1 bg-da-depotBg p-1 rounded-lg mb-2.5">
                <button onClick={() => setLedgerTab('all')} className={`py-1 rounded text-[11px] font-bold transition ${ledgerTab === 'all' ? 'bg-da-depotNavy text-white' : 'text-da-textMuted'}`}>সব ({toBangla(dealerLedger.length)})</button>
                <button onClick={() => setLedgerTab('transfer')} className={`py-1 rounded text-[11px] font-bold transition ${ledgerTab === 'transfer' ? 'bg-da-depotBlue text-white' : 'text-da-textMuted'}`}>বিক্রির খাতা</button>
                <button onClick={() => setLedgerTab('payment_return')} className={`py-1 rounded text-[11px] font-bold transition ${ledgerTab === 'payment_return' ? 'bg-da-green text-white' : 'text-da-textMuted'}`}>জমা ও রিটার্ন</button>
              </div>

              {filteredDealerLedger.length === 0 ? (
                <EmptyState icon={<ArrowRightLeft size={40} />} title="কোনো লেনদেন পাওয়া যায়নি" hint="এই ডিলারের এখনো কোনো লেনদেন হয়নি।" />
              ) : (
                <>
                  <div className="flex flex-col gap-1.5">
                    {pagedLedger.map(item => (
                    <div key={item.id} onClick={() => setSelectedLedgerLine(item)} className="bg-da-depotBg border border-da-cardBorder rounded-lg p-2 flex justify-between items-center cursor-pointer active:scale-[0.99] transition">
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="w-7 h-7 rounded-full bg-white border border-da-cardBorder flex items-center justify-center shrink-0">
                          {item.entry_type === 'transfer' ? <Truck size={13} className="text-da-depotBlue"/> : item.entry_type === 'return' ? <RotateCcw size={13} className="text-red-600"/> : item.entry_type === 'adjustment' ? <Edit3 size={13} className="text-amber-600"/> : <Wallet size={13} className="text-da-green"/>}
                        </div>
                        <div className="min-w-0">
                          <p className="font-bold text-[11px] text-da-textDark truncate">
                            {item.entry_type === 'transfer' ? 'মাল ট্রান্সফার / বিক্রি' : item.entry_type === 'return' ? 'মাল রিটার্ন' : item.entry_type === 'adjustment' ? 'পূর্বের বাকি সমন্বয়' : 'পেমেন্ট জমা'}
                          </p>
                          <p className="text-[11px] text-da-textMuted truncate">{formatDate(item.entry_date)} {item.notes ? `• ${item.notes}` : ''}</p>
                        </div>
                      </div>
                      <div className="text-right shrink-0 pl-2">
                        <p className={`font-black text-[11px] ${item.entry_type === 'transfer' ? 'text-da-depotBlue' : item.entry_type === 'return' ? 'text-red-600' : item.entry_type === 'adjustment' ? 'text-amber-600' : 'text-da-green'}`}>
                          ৳{formatMoney(item.total_amount || 0)}
                        </p>
                        {item.entry_type === 'transfer' && Number(item.paid_amount) > 0 && (
                          <p className="text-[11px] font-bold text-da-green">জমা: ৳{formatMoney(item.paid_amount)}</p>
                        )}
                      </div>
                    </div>
                    ))}
                  </div>
                  <Pagination page={ledgerPage} totalPages={ledgerTotalPages} onPageChange={setLedgerPage} />
                </>
              )}
            </div>
          </>
        )}

        {/* ==================== ডিপো বিস্তারিত ভিউ ==================== */}
        {selectedDepot && (
          <>
            <div className="bg-white p-4 rounded-xl border border-da-cardBorder shadow-sm flex flex-col items-center text-center shrink-0">
              <div className="w-16 h-16 bg-da-depotBg rounded-lg flex items-center justify-center text-da-depotBlue mb-2 border border-da-cardBorder overflow-hidden">
                {selectedDepot.image_url ? <img src={selectedDepot.image_url} alt="" className="w-full h-full object-cover" /> : <Building2 size={32}/>}
              </div>
              <h2 className="font-black text-lg text-da-textDark">{selectedDepot.name}</h2>
              {selectedDepot.depot_code && <span className="text-xs font-bold text-da-depotBlue bg-da-depotBlue/10 px-2 py-0.5 rounded-full mt-1 border border-da-depotBlue/20">{selectedDepot.depot_code}</span>}
              
              <div className="w-full mt-4 flex flex-col gap-2">
                <div className="flex items-center gap-3 bg-da-depotBg p-2.5 rounded-lg border border-da-cardBorder text-left">
                  <User className="text-da-depotNavy" size={18} />
                  <div>
                    <p className="text-[11px] text-da-textMuted font-bold">ডিপো মালিক</p>
                    <p className="text-sm font-bold text-da-textDark">{selectedDepot.owner_name || 'দেওয়া হয়নি'}</p>
                  </div>
                </div>
                <div className="flex items-center gap-3 bg-da-depotBg p-2.5 rounded-lg border border-da-cardBorder text-left">
                  <Phone className="text-da-depotNavy" size={18} />
                  <div>
                    <p className="text-[11px] text-da-textMuted font-bold">মোবাইল নম্বর</p>
                    <p className="text-sm font-bold text-da-textDark">
                      {selectedDepot.owner_phone || 'দেওয়া হয়নি'} 
                      {selectedDepot.owner_phone_2 ? ` / ${selectedDepot.owner_phone_2}` : ''}
                    </p>
                  </div>
                </div>
                {selectedDepot.address && (
                  <div className="flex items-center gap-3 bg-da-depotBg p-2.5 rounded-lg border border-da-cardBorder text-left">
                    <MapPin className="text-da-depotNavy" size={18} />
                    <div>
                      <p className="text-[11px] text-da-textMuted font-bold">ঠিকানা</p>
                      <p className="text-sm font-bold text-da-textDark">{selectedDepot.address}</p>
                    </div>
                  </div>
                )}
              </div>

              {selectedDepot.documents && selectedDepot.documents.length > 0 && (
                <div className="w-full mt-2 bg-da-depotBg px-2 py-1.5 rounded-lg border border-da-cardBorder text-left flex items-start gap-1.5">
                  <FileText size={14} className="text-da-depotNavy shrink-0 mt-0.5" />
                  <div className="flex flex-wrap gap-1.5 overflow-x-auto">
                    {selectedDepot.documents.map((doc: string, idx: number) => (
                      <button key={idx} onClick={() => handleViewDocument(doc)} disabled={loadingDocKey === doc} className="text-[11px] font-bold text-da-depotBlue bg-white px-2 py-1 rounded border border-da-cardBorder whitespace-nowrap flex items-center gap-1 active:scale-95 transition">
                        {loadingDocKey === doc ? <Loader2 size={10} className="animate-spin" /> : <ExternalLink size={10} />} ডকুমেন্ট দেখুন
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Wave 2 (5g) — এই ডিপোর লেনদেন সারাংশ */}
            <div className="bg-white rounded-xl border border-da-cardBorder shadow-sm p-3 shrink-0 mt-1">
              <h3 className="font-bold text-sm text-da-textDark mb-2 flex items-center gap-2 border-b border-da-cardBorder pb-2">
                <ArrowRightLeft size={16} className="text-da-depotBlue"/> ডিপোর হিসাব
              </h3>
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                <div className="bg-white p-2 rounded-lg border border-da-cardBorder flex flex-col items-center text-center">
                  <span className="text-[11px] font-bold text-da-depotNavy mb-0.5">এই ডিপো থেকে পাঠানো (শেষ ১০টি ট্রান্সফারের মধ্যে)</span>
                  <span className="font-black text-sm text-da-depotNavy">{toBangla(depotOutTransfers.length)} বার • ৳{formatMoney(depotOutTotal)}</span>
                </div>
                <div className="bg-white p-2 rounded-lg border border-da-cardBorder flex flex-col items-center text-center">
                  <span className="text-[11px] font-bold text-emerald-700 mb-0.5">এই ডিপোতে পাওয়া (শেষ ১০টি ট্রান্সফারের মধ্যে)</span>
                  <span className="font-black text-sm text-emerald-700">{toBangla(depotInTransfers.length)} বার • ৳{formatMoney(depotInTotal)}</span>
                </div>
              </div>
              <InfoTip text="উপরের পাঠানো/পাওয়া মোট শেষ ১০টি ট্রান্সফারের হিসাব — সর্বমোট নয়। পণ্যের স্টক ডিপোভিত্তিক আলাদা করে রাখা হয় না — স্টক কেন্দ্রীয় ডিপোর হিসাবে থাকে।" />
              {depotSummaryLoading ? (
                <div className="flex justify-center py-4"><Loader2 className="animate-spin text-da-depotBlue" size={20}/></div>
              ) : depotTransfers.length === 0 ? (
                <p className="text-[11px] text-da-textMuted text-center py-3 font-bold">এই ডিপোর কোনো ট্রান্সফার পাওয়া যায়নি।</p>
              ) : (
                <div className="flex flex-col gap-1.5 mt-2">
                  {depotTransfers.map(t => {
                    const isOut = t.from_depot_id === selectedDepot?.id;
                    return (
                      <div key={t.id} className="bg-da-depotBg border border-da-cardBorder rounded-lg p-2 flex justify-between items-center">
                        <div className="min-w-0">
                          <p className="font-bold text-[11px] text-da-textDark">{isOut ? 'পাঠানো হয়েছে' : 'পাওয়া গেছে'}</p>
                          <p className="text-[11px] text-da-textMuted">{t.created_at ? formatDate(t.created_at) : ''}</p>
                        </div>
                        <p className={`font-black text-[11px] shrink-0 ${isOut ? 'text-da-depotBlue' : 'text-da-green'}`}>৳{formatMoney(t.total_amount || 0)}</p>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-3 gap-2 shrink-0 mt-1">
              <button onClick={() => onNavigate('depot')} className="bg-da-depotBlue text-white py-3 rounded-lg font-bold shadow-sm flex flex-col items-center justify-center gap-1 active:scale-95 transition">
                <ArrowRightLeft size={20}/> <span className="text-xs">মাল ট্রান্সফার</span>
              </button>
              <button onClick={() => onNavigate('stock')} className="bg-da-depotNavy text-white py-3 rounded-lg font-bold shadow-sm flex flex-col items-center justify-center gap-1 active:scale-95 transition">
                <Store size={20}/> <span className="text-xs">স্টক দেখুন</span>
              </button>
            </div>
            <button onClick={() => setDeleteConfirmType('depot')} className="mt-2 bg-red-50 text-da-red border border-da-red/30 py-2.5 rounded-lg font-bold shadow-sm flex items-center justify-center gap-2 active:scale-95 transition shrink-0">
              <Trash2 size={16}/> ডিপো ডিলিট করুন
            </button>
          </>
        )}

      </main>

      {/* বটম বার */}
      {!selectedDealer && !selectedDepot && (
        <div className="fixed bottom-0 left-0 w-full bg-white border-t border-da-cardBorder p-2.5 z-50">
          {activeTab === 'dealer' ? (
            <button onClick={() => setIsAddDealerModalOpen(true)} className="w-full bg-da-depotBlue text-white py-3 rounded-xl font-bold shadow-md flex justify-center items-center gap-2 active:scale-95 transition">
              <Plus size={18}/> নতুন ডিলার যোগ করুন
            </button>
          ) : (
            <button onClick={() => setIsAddDepotModalOpen(true)} className="w-full bg-da-depotBlue text-white py-3 rounded-xl font-bold shadow-md flex justify-center items-center gap-2 active:scale-95 transition">
              <Plus size={18}/> নতুন ডিপো যোগ করুন
            </button>
          )}
        </div>
      )}

      {/* ==================== নতুন ডিলার মডাল ==================== */}
      {isAddDealerModalOpen && (
        <div className="fixed inset-0 bg-black/50 z-[100] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-2xl w-full max-w-sm overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200 max-h-[90dvh] flex flex-col">
            <div className="bg-da-depotNavy p-3 flex justify-between items-center text-white shrink-0">
              <h2 className="font-bold text-sm flex items-center gap-2"><Plus size={16}/> নতুন ডিলার</h2>
              <button onClick={() => setIsAddDealerModalOpen(false)} className="p-1 bg-white/20 rounded-full"><X size={16}/></button>
            </div>
            <div className="p-4 flex flex-col gap-3 overflow-y-auto">
              <PersonPhotoField label="ডিলারের ছবি" file={dealerImage} onChange={setDealerImage} />
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">ডিলারের নাম *</label><input type="text" value={newDealer.name} onChange={e => setNewDealer({...newDealer, name: e.target.value})} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
                <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">ডিলার আইডি <span className="text-da-red">*</span></label><input type="text" value={newDealer.dealer_code} onChange={e => setNewDealer({...newDealer, dealer_code: e.target.value})} placeholder="DLR-001" className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
              </div>
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">দোকানের নাম</label><input type="text" value={newDealer.shop_name} onChange={e => setNewDealer({...newDealer, shop_name: e.target.value})} placeholder="দোকানের নাম" className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
                <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">ট্রেড লাইসেন্স নম্বর</label><input type="text" value={newDealer.trade_license} onChange={e => setNewDealer({...newDealer, trade_license: e.target.value})} placeholder="ট্রেড লাইসেন্স নং" className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
              </div>
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">ফোন ১ *</label><input type="tel" inputMode="numeric" value={newDealer.phone} onChange={e => setNewDealer({...newDealer, phone: e.target.value})} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
                <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">ফোন ২</label><input type="tel" inputMode="numeric" value={newDealer.phone_2} onChange={e => setNewDealer({...newDealer, phone_2: e.target.value})} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
              </div>
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">পূর্বের বাকি</label><input type="number" value={newDealer.previous_due} onChange={e => setNewDealer({...newDealer, previous_due: e.target.value})} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
                <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">ঠিকানা / এলাকা</label><input type="text" value={newDealer.area} onChange={e => setNewDealer({...newDealer, area: e.target.value})} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
              </div>
              
              <DocumentFilesField files={dealerDocs} onChange={setDealerDocs} />
            </div>
            <div className="p-3 border-t border-da-cardBorder bg-da-depotBg flex gap-2 shrink-0">
              <button onClick={() => setIsAddDealerModalOpen(false)} className="flex-1 bg-white border border-da-cardBorder text-da-textMuted py-2 rounded-xl font-bold">বাতিল</button>
              <button onClick={handleAddDealer} disabled={isSaving} className="flex-1 bg-da-depotBlue text-white py-2 rounded-xl font-bold shadow-md flex justify-center items-center">{isSaving ? <Loader2 size={16} className="animate-spin"/> : 'সেভ করুন'}</button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== নতুন ডিপো মডাল ==================== */}
      {isAddDepotModalOpen && (
        <div className="fixed inset-0 bg-black/50 z-[100] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-2xl w-full max-w-sm overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200 max-h-[90dvh] flex flex-col">
            <div className="bg-da-depotNavy p-3 flex justify-between items-center text-white shrink-0">
              <h2 className="font-bold text-sm flex items-center gap-2"><Building2 size={16}/> নতুন ডিপো</h2>
              <button onClick={() => setIsAddDepotModalOpen(false)} className="p-1 bg-white/20 rounded-full"><X size={16}/></button>
            </div>
            <div className="p-4 flex flex-col gap-3 overflow-y-auto">
              <PersonPhotoField label="ডিপোর ছবি" file={depotImage} onChange={setDepotImage} />
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">ডিপোর নাম *</label><input type="text" value={newDepotForm.name} onChange={e => setNewDepotForm({...newDepotForm, name: e.target.value})} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
                <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">ডিপো কোড</label><input type="text" value={newDepotForm.depot_code} onChange={e => setNewDepotForm({...newDepotForm, depot_code: e.target.value})} placeholder="DP-001" className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
              </div>
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">মালিকের নাম</label><input type="text" value={newDepotForm.owner_name} onChange={e => setNewDepotForm({...newDepotForm, owner_name: e.target.value})} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
                <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">মালিকের ফোন ১</label><input type="tel" inputMode="numeric" value={newDepotForm.owner_phone} onChange={e => setNewDepotForm({...newDepotForm, owner_phone: e.target.value})} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
                <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">মালিকের ফোন ২</label><input type="tel" inputMode="numeric" value={newDepotForm.owner_phone_2} onChange={e => setNewDepotForm({...newDepotForm, owner_phone_2: e.target.value})} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
                <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">ঠিকানা</label><input type="text" value={newDepotForm.address} onChange={e => setNewDepotForm({...newDepotForm, address: e.target.value})} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
              </div>
              
              <DocumentFilesField files={depotDocs} onChange={setDepotDocs} />
            </div>
            <div className="p-3 border-t border-da-cardBorder bg-da-depotBg flex gap-2 shrink-0">
              <button onClick={() => setIsAddDepotModalOpen(false)} className="flex-1 bg-white border border-da-cardBorder text-da-textMuted py-2 rounded-xl font-bold">বাতিল</button>
              <button onClick={handleAddDepot} disabled={isSaving} className="flex-1 bg-da-depotBlue text-white py-2 rounded-xl font-bold shadow-md flex justify-center items-center">{isSaving ? <Loader2 size={16} className="animate-spin"/> : 'সেভ করুন'}</button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== ডিলার প্রোফাইল মডাল ==================== */}
      {isProfileModalOpen && selectedDealer && (
        <div className="fixed inset-0 bg-black/60 z-[100] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-2xl w-full max-w-sm overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200 max-h-[90dvh] flex flex-col">
            <div className="bg-da-depotNavy p-3 flex justify-between items-center text-white shrink-0">
              <h2 className="font-bold text-sm flex items-center gap-2"><User size={16}/> ডিলার প্রোফাইল</h2>
              <div className="flex items-center gap-2">
                {!isEditingProfile ? (
                  <button onClick={() => setIsEditingProfile(true)} className="flex items-center gap-1 bg-white/20 hover:bg-white/30 px-2 py-1 rounded text-xs font-bold transition"><Edit3 size={12}/> এডিট</button>
                ) : (
                  <button onClick={() => setIsEditingProfile(false)} className="flex items-center gap-1 bg-white/20 hover:bg-white/30 px-2 py-1 rounded text-xs font-bold transition"><X size={12}/> বাতিল</button>
                )}
                <button onClick={() => setIsProfileModalOpen(false)} className="p-1 bg-white/20 rounded-full"><X size={16}/></button>
              </div>
            </div>
            <div className="p-5 flex flex-col items-center overflow-y-auto">
              
              <div onClick={() => isEditingProfile && editImageInputRef.current?.click()} className="w-24 h-24 bg-da-depotBg rounded-full flex items-center justify-center text-da-depotBlue mb-3 border-4 border-da-depotNavy/10 overflow-hidden shadow-inner relative group cursor-pointer">
                {editDealerImage ? <img src={URL.createObjectURL(editDealerImage)} alt="" className="w-full h-full object-cover" /> : selectedDealer.image_url ? <img src={selectedDealer.image_url} alt={selectedDealer.name} className="w-full h-full object-cover" /> : <User size={48} />}
                {isEditingProfile && <div className="absolute inset-0 bg-black/40 flex items-center justify-center"><ImageIcon size={24} className="text-white" /></div>}
              </div>
              <input type="file" ref={editImageInputRef} onChange={e => setEditDealerImage(e.target.files?.[0] || null)} accept="image/*" className="hidden" />

              {!isEditingProfile ? (
                <>
                  <h2 className="font-black text-xl text-da-textDark">{selectedDealer.name}</h2>
                  {selectedDealer.dealer_code && (
                    <span className="text-xs font-bold text-da-depotBlue bg-da-depotBlue/10 px-2 py-0.5 rounded-full mt-1 border border-da-depotBlue/20">
                      {selectedDealer.dealer_code}
                    </span>
                  )}
                  {selectedDealer.shop_name && <p className="text-sm font-bold text-da-depotBlue flex items-center gap-1.5 mt-1.5"><Store size={14}/> {selectedDealer.shop_name}</p>}
                  <div className="w-full mt-5 flex flex-col gap-2.5 text-left">
                    <div className="flex items-center justify-between gap-3 bg-gradient-to-r from-da-depotNavy to-da-depotBlue text-white p-3 rounded-xl shadow-sm">
                      <span className="text-xs font-bold flex items-center gap-1.5"><Wallet size={15}/> {dueDisplay(selectedDealer.due_balance).label === 'অগ্রিম' ? 'অগ্রিম (ডিলারের কাছে)' : 'বর্তমান বাকি'}</span>
                      <span className="font-black text-lg">৳{formatMoney(dueDisplay(selectedDealer.due_balance).value)}</span>
                    </div>
                    <div className="grid grid-cols-2 lg:grid-cols-3 gap-2.5">
                      <div className="flex items-center gap-2.5 bg-da-depotBg p-3 rounded-lg border border-da-cardBorder min-w-0">
                        <Store className="text-da-depotNavy shrink-0" size={17} />
                        <div className="min-w-0">
                          <p className="text-[11px] text-da-textMuted font-bold">দোকানের নাম</p>
                          <p className="text-sm font-bold text-da-textDark break-words">{selectedDealer.shop_name || 'দেওয়া হয়নি'}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2.5 bg-da-depotBg p-3 rounded-lg border border-da-cardBorder min-w-0">
                        <Hash className="text-da-depotNavy shrink-0" size={17} />
                        <div className="min-w-0">
                          <p className="text-[11px] text-da-textMuted font-bold">ডিলার আইডি</p>
                          <p className="text-sm font-bold text-da-textDark break-words">{selectedDealer.dealer_code || 'দেওয়া হয়নি'}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2.5 bg-da-depotBg p-3 rounded-lg border border-da-cardBorder min-w-0">
                        <FileText className="text-da-depotNavy shrink-0" size={17} />
                        <div className="min-w-0">
                          <p className="text-[11px] text-da-textMuted font-bold">ট্রেড লাইসেন্স</p>
                          <p className="text-sm font-bold text-da-textDark break-words">{selectedDealer.trade_license || 'দেওয়া হয়নি'}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2.5 bg-da-depotBg p-3 rounded-lg border border-da-cardBorder min-w-0">
                        <MapPin className="text-da-depotNavy shrink-0" size={17} />
                        <div className="min-w-0">
                          <p className="text-[11px] text-da-textMuted font-bold">ঠিকানা / এলাকা</p>
                          <p className="text-sm font-bold text-da-textDark break-words">{selectedDealer.area || 'দেওয়া হয়নি'}</p>
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 bg-da-depotBg p-3 rounded-lg border border-da-cardBorder">
                      <Phone className="text-da-depotNavy shrink-0" size={18} />
                      <div>
                        <p className="text-[11px] text-da-textMuted font-bold">যোগাযোগ (মোবাইল)</p>
                        <p className="text-sm font-bold text-da-textDark">{selectedDealer.phone} {selectedDealer.phone_2 ? ` / ${selectedDealer.phone_2}` : ''}</p>
                      </div>
                    </div>
                    <div className="bg-white rounded-xl border border-da-cardBorder p-2.5">
                      <h3 className="font-bold text-[11px] text-da-textDark mb-2 flex items-center gap-1.5 border-b border-da-cardBorder pb-1.5"><ReceiptText size={14} className="text-da-depotBlue"/> সংক্ষিপ্ত হিসাব</h3>
                      <div className="grid grid-cols-3 lg:grid-cols-5 gap-2 text-center">
                        <div className="bg-da-depotBg p-2 rounded-lg border border-da-cardBorder">
                          <span className="block text-[11px] font-bold text-da-depotNavy mb-0.5">মোট ট্রান্সফার</span>
                          <span className="font-black text-xs text-da-depotNavy">৳{formatMoney(totalTransferred)}</span>
                        </div>
                        <div className="bg-white p-2 rounded-lg border border-da-cardBorder">
                          <span className="block text-[11px] font-bold text-emerald-700 mb-0.5">মোট পেমেন্ট</span>
                          <span className="font-black text-xs text-emerald-700">৳{formatMoney(totalDealerPaid)}</span>
                        </div>
                        <div className="bg-white p-2 rounded-lg border border-da-cardBorder">
                          <span className="block text-[11px] font-bold text-da-textMuted mb-0.5">মোট রিটার্ন</span>
                          <span className="font-black text-xs text-da-depotNavy">৳{formatMoney(totalDealerReturned)}</span>
                        </div>
                      </div>
                      <p className="text-[11px] font-bold text-da-textMuted mt-2 leading-relaxed">
                        মিলিয়ে দেখুন: পূর্বের বাকি/অন্যান্য ৳{formatMoney(dealerOpeningOther)} + ট্রান্সফার ৳{formatMoney(totalTransferred)} − পেমেন্ট ৳{formatMoney(totalDealerPaid)} − রিটার্ন ৳{formatMoney(totalDealerReturned)}{totalDealerAdjustment !== 0 ? ` + সমন্বয় ৳${formatMoney(totalDealerAdjustment)}` : ''} = {dueDisplay(selectedDealer.due_balance).label} ৳{formatMoney(dueDisplay(selectedDealer.due_balance).value)}
                      </p>
                    </div>
                    {Array.isArray(selectedDealer.documents) && selectedDealer.documents.length > 0 && (
                      <div className="bg-da-depotBg p-3 rounded-lg border border-da-cardBorder flex items-start gap-2.5">
                        <FileText className="text-da-depotNavy shrink-0 mt-0.5" size={18} />
                        <div className="flex-1 text-left">
                          <p className="text-[11px] text-da-textMuted font-bold mb-1">সংযুক্ত ডকুমেন্ট</p>
                          <div className="flex flex-wrap gap-1.5">
                            {selectedDealer.documents.map((doc: string, idx: number) => (
                              <button
                                key={idx}
                                type="button"
                                onClick={() => handleViewDocument(doc)}
                                disabled={loadingDocKey === doc}
                                className="text-xs font-bold text-da-depotBlue bg-white px-2.5 py-1 rounded border border-da-cardBorder flex items-center gap-1 active:scale-95 transition"
                              >
                                {loadingDocKey === doc ? <Loader2 size={12} className="animate-spin" /> : <ExternalLink size={12} />} ডকুমেন্ট দেখুন
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <div className="w-full mt-2 flex flex-col gap-3">
                  <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">ডিলারের নাম</label><input type="text" value={editDealerData.name} onChange={e => setEditDealerData({...editDealerData, name: e.target.value})} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
                  <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                    <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">ডিলার আইডি <span className="text-da-red">*</span></label><input type="text" value={editDealerData.dealer_code} onChange={e => setEditDealerData({...editDealerData, dealer_code: e.target.value})} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
                    <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">ফোন ১</label><input type="tel" inputMode="numeric" value={editDealerData.phone} onChange={e => setEditDealerData({...editDealerData, phone: e.target.value})} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
                  </div>
                  <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                    <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">দোকানের নাম</label><input type="text" value={editDealerData.shop_name} onChange={e => setEditDealerData({...editDealerData, shop_name: e.target.value})} placeholder="দোকানের নাম" className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
                    <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">ট্রেড লাইসেন্স নম্বর</label><input type="text" value={editDealerData.trade_license} onChange={e => setEditDealerData({...editDealerData, trade_license: e.target.value})} placeholder="ট্রেড লাইসেন্স নং" className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
                  </div>
                  <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                    <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">ফোন ২</label><input type="tel" inputMode="numeric" value={editDealerData.phone_2} onChange={e => setEditDealerData({...editDealerData, phone_2: e.target.value})} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
                    <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">পূর্বের বাকি</label><input type="number" value={editDealerData.previous_due} onChange={e => setEditDealerData({...editDealerData, previous_due: e.target.value})} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
                  </div>
                  <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">ঠিকানা</label><input type="text" value={editDealerData.area} onChange={e => setEditDealerData({...editDealerData, area: e.target.value})} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>

                  <div className="text-left w-full">
                    <DocumentFilesField files={editDealerDocs} onChange={setEditDealerDocs}
                      existingDocs={(Array.isArray(selectedDealer.documents) ? selectedDealer.documents : []).filter((d: string) => !removedDealerDocs.includes(d))}
                      onRemoveExisting={d => setRemovedDealerDocs(prev => [...prev, d])} />
                  </div>
                </div>
              )}
            </div>
            <div className="p-3 border-t border-da-cardBorder bg-da-depotBg flex gap-2 shrink-0">
              {isEditingProfile && (
              <button
                onClick={() => setDeleteConfirmType('dealer')}
                disabled={isSaving}
                className="bg-red-50 text-da-red border border-da-red/30 px-3 py-2.5 rounded-xl font-bold shadow-sm flex items-center gap-1 active:scale-95 transition disabled:opacity-50"
              >
                <Trash2 size={16} /> ডিলিট
              </button>
              )}
              {isEditingProfile ? (
                <button onClick={handleUpdateDealer} disabled={isSaving} className="flex-1 bg-da-green text-white py-2.5 rounded-xl font-bold shadow-md flex justify-center items-center gap-2">{isSaving ? <Loader2 size={16} className="animate-spin"/> : <><CheckCircle2 size={16}/> সেভ করুন</>}</button>
              ) : (
                <button onClick={() => setIsProfileModalOpen(false)} className="flex-1 bg-da-depotNavy text-white py-2.5 rounded-xl font-bold shadow-md">বন্ধ করুন</button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* পেমেন্ট মডাল */}
      {isPaymentModalOpen && (
        <div className="fixed inset-0 bg-black/50 z-[100] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-2xl w-full max-w-sm overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="bg-da-green p-3 flex justify-between items-center text-white">
              <h2 className="font-bold text-sm flex items-center gap-2"><Wallet size={16}/> টাকা জমা নিন</h2>
              <button onClick={() => setIsPaymentModalOpen(false)} className="p-1 bg-white/20 rounded-full"><X size={16}/></button>
            </div>
            <div className="p-4 flex flex-col gap-3">
              <div className="text-center mb-2">
                <p className="text-sm font-bold text-da-textDark">{selectedDealer?.name}</p>
                <p className="text-xs text-da-textMuted">বর্তমান {dueDisplay(selectedDealer?.due_balance).label}: ৳{formatMoney(dueDisplay(selectedDealer?.due_balance).value)}</p>
              </div>
              <div>
                <label className="text-xs font-bold text-da-textMuted mb-1 block">টাকার পরিমাণ</label>
                <input type="number" value={paymentAmount} onChange={e => setPaymentAmount(e.target.value)} className="w-full border border-da-cardBorder rounded-lg p-2.5 text-lg font-bold outline-none focus:border-da-green" placeholder="৳ 0" />
              </div>
              <div>
                <label className="text-xs font-bold text-da-textMuted mb-1 block">মাধ্যম</label>
                <select value={paymentMethod} onChange={e => setPaymentMethod(e.target.value)} className="w-full border border-da-cardBorder rounded-lg p-2.5 text-sm outline-none focus:border-da-green bg-white">
                  {PAYMENT_METHODS.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
                </select>
              </div>
              {paymentMethod === 'bank' && (
                <BankSelect value={paymentBank} onChange={setPaymentBank}
                  businessId={activeBusiness?.id} isDemoMode={isDemoMode} />
              )}
              <div className="flex gap-2">
                <button onClick={() => setPaymentAmount(selectedDealer?.due_balance.toString() || '0')} className="flex-1 py-1.5 bg-da-green/10 text-da-green text-xs font-bold rounded border border-da-green/30">পুরো বাকি</button>
                <button onClick={() => setPaymentAmount('')} className="flex-1 py-1.5 bg-gray-100 text-gray-600 text-xs font-bold rounded border border-gray-300">রিসেট</button>
              </div>
            </div>
            <div className="p-3 border-t border-da-cardBorder bg-da-depotBg flex gap-2">
              <button onClick={() => setIsPaymentModalOpen(false)} className="flex-1 bg-white border border-da-cardBorder text-da-textMuted py-2 rounded-xl font-bold">বাতিল</button>
              <button onClick={handlePayment} disabled={isSaving} className="flex-1 bg-da-green text-white py-2 rounded-xl font-bold shadow-md flex justify-center items-center">{isSaving ? <Loader2 size={16} className="animate-spin"/> : 'জমা করুন'}</button>
            </div>
          </div>
        </div>
      )}

      {/* ডিলার মাল ট্রান্সফার ও রিটার্ন মডাল */}
      {dealerActionModal && selectedDealer && (
        <div className="fixed inset-0 bg-black/60 z-[105] flex justify-center items-end sm:items-center backdrop-blur-sm">
          <div className="bg-white w-full sm:max-w-md lg:max-w-2xl sm:rounded-2xl rounded-t-2xl overflow-hidden flex flex-col shadow-2xl animate-in slide-in-from-bottom duration-300 max-h-[90dvh]">
            <div className={`${dealerActionModal === 'transfer' ? 'bg-da-depotNavy' : 'bg-red-600'} p-3 flex justify-between items-center text-white shrink-0`}>
              <h2 className="font-bold text-sm flex items-center gap-2">
                {dealerActionModal === 'transfer' ? <><Truck size={16}/> মাল ট্রান্সফার (ডিলার)</> : <><RotateCcw size={16}/> মাল রিটার্ন (ডিলার)</>}
              </h2>
              <button onClick={() => setDealerActionModal(null)} className="p-1 bg-white/20 rounded-full"><X size={16}/></button>
            </div>

            <div className="p-4 flex flex-col gap-3 overflow-y-auto">
              <div className="bg-da-depotBg p-2.5 rounded-lg border border-da-cardBorder flex justify-between items-center text-xs font-bold">
                <span className="text-da-depotNavy">{selectedDealer.name} {selectedDealer.dealer_code ? `(${selectedDealer.dealer_code})` : ''}</span>
                <span className={dueDisplay(selectedDealer.due_balance).cls}>{dueDisplay(selectedDealer.due_balance).label}: ৳{formatMoney(dueDisplay(selectedDealer.due_balance).value)}</span>
              </div>

              {dealerActionModal === 'return' && (
                <div>
                  <label className="text-[11px] font-bold text-da-textMuted mb-1 block">রিটার্নের ধরন</label>
                  <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                    <button type="button" onClick={() => setDealerActionForm({...dealerActionForm, isDamaged: true})} className={`py-2 rounded-lg text-xs font-bold border ${dealerActionForm.isDamaged ? 'bg-red-600 text-white border-red-600' : 'bg-white text-da-textDark border-da-cardBorder'}`}>ড্যামেজ মাল</button>
                    <button type="button" onClick={() => setDealerActionForm({...dealerActionForm, isDamaged: false})} className={`py-2 rounded-lg text-xs font-bold border ${!dealerActionForm.isDamaged ? 'bg-da-depotBlue text-white border-da-depotBlue' : 'bg-white text-da-textDark border-da-cardBorder'}`}>ভালো মাল ফেরত</button>
                  </div>
                </div>
              )}

              <div>
                <label className="text-[11px] font-bold text-da-textMuted mb-1 block">পণ্য *</label>
                <select
                  value={dealerActionForm.productId}
                  onChange={e => {
                    const pid = e.target.value;
                    const p = depotProducts.find(item => item.id === pid);
                    const rate = p ? String(p.sale_price || p.purchase_price || '') : '';
                    const qty = Number(dealerActionForm.quantity) || 0;
                    setDealerActionForm({
                      ...dealerActionForm,
                      productId: pid,
                      unitPrice: rate,
                      totalAmount: qty > 0 && rate ? String(qty * Number(rate)) : dealerActionForm.totalAmount
                    });
                  }}
                  className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue bg-white"
                >
                  <option value="">-- পণ্য সিলেক্ট করুন --</option>
                  {depotProducts.map(p => (
                    <option key={p.id} value={p.id}>{p.name} (স্টক: {toBangla(p.depot_stock_quantity || 0)})</option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                <div>
                  <label className="text-[11px] font-bold text-da-textMuted mb-1 block">পরিমাণ *</label>
                  <input
                    type="number"
                    inputMode="decimal"
                    value={dealerActionForm.quantity}
                    onChange={e => {
                      const q = e.target.value;
                      const rate = Number(dealerActionForm.unitPrice) || 0;
                      setDealerActionForm({
                        ...dealerActionForm,
                        quantity: q,
                        totalAmount: rate > 0 && Number(q) > 0 ? String(Number(q) * rate) : dealerActionForm.totalAmount
                      });
                    }}
                    placeholder="0"
                    className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-da-textMuted mb-1 block">একক দর (৳)</label>
                  <input
                    type="number"
                    inputMode="decimal"
                    value={dealerActionForm.unitPrice}
                    onChange={e => {
                      const r = e.target.value;
                      const q = Number(dealerActionForm.quantity) || 0;
                      setDealerActionForm({
                        ...dealerActionForm,
                        unitPrice: r,
                        totalAmount: q > 0 && Number(r) > 0 ? String(q * Number(r)) : dealerActionForm.totalAmount
                      });
                    }}
                    placeholder="0"
                    className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue"
                  />
                </div>
              </div>

              <div className={dealerActionModal === 'transfer' ? 'grid grid-cols-2 lg:grid-cols-3 gap-2' : ''}>
                <div>
                  <label className="text-[11px] font-bold text-da-textMuted mb-1 block">{dealerActionModal === 'transfer' ? 'মোট বিল (৳) * — পরিমাণ × দর' : 'রিটার্ন মূল্য (৳) * — পরিমাণ × দর'}</label>
                  <input type="number" inputMode="decimal" value={dealerActionForm.totalAmount} onChange={e => setDealerActionForm({...dealerActionForm, totalAmount: e.target.value})} placeholder="0" readOnly className="w-full border border-da-cardBorder rounded-lg p-2 text-sm font-bold outline-none focus:border-da-depotBlue read-only:bg-da-depotBg" />
                </div>
                {dealerActionModal === 'transfer' && (
                  <div>
                    <label className="text-[11px] font-bold text-da-textMuted mb-1 block">নগদ জমা (৳)</label>
                    <input type="number" inputMode="decimal" value={dealerActionForm.paidNow} onChange={e => setDealerActionForm({...dealerActionForm, paidNow: e.target.value})} placeholder="0" className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-green" />
                  </div>
                )}
              </div>

              <div>
                <label className="text-[11px] font-bold text-da-textMuted mb-1 block">নোট / বিবরণ</label>
                <input type="text" value={dealerActionForm.notes} onChange={e => setDealerActionForm({...dealerActionForm, notes: e.target.value})} placeholder="প্রয়োজনীয় নোট..." className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" />
              </div>
            </div>

            <div className="p-3 border-t border-da-cardBorder bg-da-depotBg flex gap-2 shrink-0">
              <button onClick={() => setDealerActionModal(null)} disabled={isSavingAction} className="flex-1 bg-white border border-da-cardBorder text-da-textMuted py-2 rounded-xl font-bold">বাতিল</button>
              <button onClick={handleSaveDealerAction} disabled={isSavingAction} className={`flex-1 ${dealerActionModal === 'transfer' ? 'bg-da-depotBlue' : 'bg-red-600'} text-white py-2 rounded-xl font-bold shadow-md flex justify-center items-center`}>
                {isSavingAction ? <Loader2 size={16} className="animate-spin"/> : 'সেভ করুন'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* fix22 (২১): লেজার লাইনের detail — ভেতরে ডিলিট (ব্যালান্স/স্টক উল্টে, রিসাইকেল বিনে) */}
      {selectedLedgerLine && (
        <div className="fixed inset-0 bg-black/60 z-[110] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-2xl w-full max-w-xs overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="p-4">
              <h3 className="font-bold text-base text-da-textDark mb-1">
                {selectedLedgerLine.entry_type === 'transfer' ? 'মাল ট্রান্সফার / বিক্রি' : selectedLedgerLine.entry_type === 'return' ? 'মাল রিটার্ন' : selectedLedgerLine.entry_type === 'adjustment' ? 'পূর্বের বাকি সমন্বয়' : 'পেমেন্ট জমা'}
              </h3>
              <p className="text-xs text-da-textMuted">{formatDate(selectedLedgerLine.entry_date)}{selectedLedgerLine.notes ? ` • ${selectedLedgerLine.notes}` : ''}</p>
              <p className="font-black text-lg text-da-textDark mt-2">৳{formatMoney(selectedLedgerLine.total_amount || 0)}</p>
              {Number(selectedLedgerLine.paid_amount) > 0 && <p className="text-xs font-bold text-da-green">জমা: ৳{formatMoney(selectedLedgerLine.paid_amount)}</p>}
              {Number(selectedLedgerLine.quantity) > 0 && <p className="text-xs font-bold text-da-textMuted">পরিমাণ: {toBangla(selectedLedgerLine.quantity)}টি{selectedLedgerLine.is_damaged ? ' (ড্যামেজ)' : ''}</p>}
              <p className="text-[11px] text-da-textMuted mt-2">মুছলে এই এন্ট্রির বাকি/স্টকের হিসাব যতটা সম্ভব উল্টে রিসাইকেল বিনে যাবে — সেখান থেকে ফেরানো যাবে। বিক্রি/সরাসরি ডেলিভারির এন্ট্রিও এখান থেকে মোছা যাবে।</p>
            </div>
            <div className="p-3 border-t border-da-cardBorder bg-da-depotBg flex gap-2">
              <button onClick={async () => {
                if (!window.confirm('এই লেজার এন্ট্রি রিসাইকেল বিনে যাবে, বাকি/স্টকের হিসাব উল্টে যাবে। ডিলিট করবেন?')) return;
                try {
                  if (isDemoMode) {
                    try {
                      demoDeleteDealerTransferLine(String(selectedLedgerLine.id));
                    } catch {
                      // ডেমোতেও ডিলিট আটকানো নয় — মূল লাইন বিনে যায়।
                      const row: any = (demoDealerLedger as any[]).find((r: any) => String(r.id) === String(selectedLedgerLine.id));
                      if (row && !row.deleted_at) {
                        row.deleted_at = new Date().toISOString();
                        (demoDeletedItems as any[]).unshift({
                          id: row.id, is_depot: true, type: 'DealerLedger',
                          name: row.notes || 'ডিলার লেজার', amount: Number(row.total_amount || 0),
                          deletedAt: row.deleted_at, row: { ...row },
                        });
                      }
                    }
                  } else {
                    try {
                      await deleteDealerTransferLine(String(selectedLedgerLine.id));
                    } catch {
                      // বিক্রি/সরাসরি ডেলিভারি, স্টক ঋণাত্মক, পণ্য/ডিলার
                      // না পাওয়া — কোনো কারণেই ডিলিট আটকানো যাবে না।
                      // যতটা হিসাব উল্টানো যায় উল্টে মূল লাইন বিনে যায়।
                      const rowId = String(selectedLedgerLine.id);
                      const { data: row } = await supabase.from('depot_dealer_ledger')
                        .select('*').eq('id', rowId).maybeSingle();
                      if (row && !(row as any).deleted_at) {
                        const notes = String((row as any).notes || '');
                        const isSaleOrDirect = (row as any).entry_type === 'transfer'
                          && (/^বিক্রি[\s(]/.test(notes) || notes.startsWith('কোম্পানি থেকে সরাসরি ডেলিভারি'));
                        if (!isSaleOrDirect) {
                          const qty = Math.max(0, Number((row as any).quantity || 0));
                          const stockDelta = (row as any).entry_type === 'transfer' ? qty
                            : (row as any).entry_type === 'return' && !(row as any).is_damaged ? -qty : 0;
                          if (stockDelta !== 0 && (row as any).product_id) {
                            const { data: prod } = await supabase.from('products')
                              .select('id, depot_stock_quantity').eq('id', (row as any).product_id).maybeSingle();
                            if (prod) {
                              await supabase.from('products')
                                .update({ depot_stock_quantity: Number((prod as any).depot_stock_quantity || 0) + stockDelta })
                                .eq('id', (row as any).product_id);
                            }
                          }
                          if ((row as any).dealer_id) {
                            const contribution = (row as any).entry_type === 'payment' && notes === 'ট্রান্সফারে বেশি নগদ — অগ্রিম জমা'
                              ? -toMoney((row as any).total_amount)
                              : (row as any).entry_type === 'payment' || (row as any).entry_type === 'return'
                                ? -toSignedMoney((row as any).total_amount)
                                : (row as any).entry_type === 'adjustment'
                                  ? toSignedMoney((row as any).total_amount)
                                  : toMoney((row as any).total_amount) - toMoney((row as any).paid_amount);
                            const { data: dealer } = await supabase.from('dealers')
                              .select('id, due_balance').eq('id', (row as any).dealer_id).maybeSingle();
                            if (dealer && contribution !== 0) {
                              await supabase.from('dealers')
                                .update({ due_balance: toSignedMoney((dealer as any).due_balance) - contribution })
                                .eq('id', (row as any).dealer_id);
                            }
                          }
                        }
                        const { error: delErr } = await supabase.from('depot_dealer_ledger')
                          .update({ deleted_at: new Date().toISOString() }).eq('id', rowId).is('deleted_at', null);
                        if (delErr) throw delErr;
                      }
                    }
                  }
                  showToast('এন্ট্রি রিসাইকেল বিনে সরানো হয়েছে');
                  setSelectedLedgerLine(null);
                  if (selectedDealer) await fetchDealerDetailsData(selectedDealer.id);
                  fetchData();
                } catch (e: any) { showToast(e?.message || 'ডিলিট হয়নি — আবার চেষ্টা করুন।', 'error'); }
              }} className="flex items-center justify-center gap-1 border border-red-200 text-red-600 bg-red-50 px-3 py-2 rounded-xl font-bold active:scale-95 transition"><Trash2 size={14}/> ডিলিট</button>
              <button onClick={() => setSelectedLedgerLine(null)} className="flex-1 bg-white border border-da-cardBorder text-da-textMuted py-2 rounded-xl font-bold">বন্ধ করুন</button>
            </div>
          </div>
        </div>
      )}

      {/* ডিলিট কনফার্মেশন মডাল */}
      {deleteConfirmType && (
        <div className="fixed inset-0 bg-black/60 z-[110] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-2xl w-full max-w-xs overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="p-5 text-center">
              <div className="w-14 h-14 bg-da-red/10 rounded-full flex items-center justify-center mx-auto mb-3">
                <AlertTriangle size={26} className="text-da-red" />
              </div>
              <h3 className="font-bold text-base text-da-textDark mb-1">
                {deleteConfirmType === 'dealer' ? 'ডিলার ডিলিট করবেন?' : 'ডিপো ডিলিট করবেন?'}
              </h3>
              <p className="text-xs text-da-textMuted">
                {deleteConfirmType === 'dealer'
                  ? `"${selectedDealer?.name}" রিসাইকেল বিনে যাবে। সেখান থেকে ফিরিয়ে আনা যাবে।`
                  : `"${selectedDepot?.name}" রিসাইকেল বিনে যাবে। সেখান থেকে ফিরিয়ে আনা যাবে।`}
              </p>
            </div>
            <div className="p-3 border-t border-da-cardBorder bg-da-depotBg flex gap-2">
              <button onClick={() => setDeleteConfirmType(null)} disabled={isDeleting} className="flex-1 bg-white border border-da-cardBorder text-da-textMuted py-2 rounded-xl font-bold disabled:opacity-50">বাতিল</button>
              <button onClick={deleteConfirmType === 'dealer' ? handleDeleteDealer : handleDeleteDepot} disabled={isDeleting} className="flex-1 bg-da-red text-white py-2 rounded-xl font-bold shadow-md flex justify-center items-center gap-1.5 disabled:opacity-60">
                {isDeleting ? <Loader2 size={14} className="animate-spin"/> : <Trash2 size={14}/>} ডিলিট
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}