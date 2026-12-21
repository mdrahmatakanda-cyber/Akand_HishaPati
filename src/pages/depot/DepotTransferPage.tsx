import { useState, useEffect } from 'react';
import { Truck, ArrowRightLeft, Loader2, ArrowLeft, Search, Building2, Users, Warehouse, Phone, MapPin, ChevronRight, AlertTriangle, User, Trash2, Clock, X } from 'lucide-react';
import TransactionEngine from '../../components/TransactionEngine';
import type { EngineProduct, EngineParty } from '../../components/TransactionEngine';
import { useAuth } from '../../context/AuthContext';
import { useAppContext } from '../../context/AppContext';
import { supabase } from '../../lib/supabase';
import { dedupeProducts, dedupeNamed, buildProductRelationMaps, attachProductRelations } from '../../lib/db';
import { toMoney, toSignedMoney, toBangla, formatMoney, friendlyErrorMessage } from '../../lib/utils';
import { demoProducts, demoDepotDealers, demoDepots, demoCompaniesList, demoRecordDealerTransfer, demoRecordDepotTransfer, demoTransferHistory, demoDeleteDealerTransferLine, demoDeleteDepotTransfer, demoForMode } from '../../lib/demoData';
import { fetchTransferHistory, deleteDealerTransferLine, deleteDepotTransfer, type TransferHistoryEntry } from '../../lib/transferDelete';
import { showAppToast } from '../../components/PremiumToast';
import { ModeBadge } from '../../components/ui';

interface PageProps { onBack: () => void; onNavigate?: (screen: string, id?: string) => void; }

// আপডেট ৫ — ট্রান্সফার খুললেই প্রোফাইল-কার্ড: কোম্পানি / ডিলার / অন্যান্য ডিপো।
// কার্ডের জন্য দরকারি সব ফিল্ড রাখা হয় (due_balance, dealer_code, shop_name,
// ছবি/লোগো ইত্যাদি ফেলে দেওয়া হয় না); due_balance না থাকলে (ডেমো কোম্পানি)
// ভুয়া ০ না দেখিয়ে '—' দেখানো হয়।
interface CompanyCard {
  id: string; name: string; phone?: string; phone_2?: string; address?: string;
  contact_person?: string; image_url?: string; due_balance?: number | null;
}
interface DealerCard {
  id: string; name: string; phone?: string; phone_2?: string; area?: string; address?: string;
  dealer_code?: string; shop_name?: string; image_url?: string; due_balance?: number | null;
}
interface DepotCard {
  id: string; name: string; phone?: string; address?: string; image_url?: string;
}

type View = 'cards' | 'dealer_profile' | 'depot_profile' | 'dealer_engine' | 'depot_engine';

// due_balance-এর অর্থ (DepotCompanyPage/DepotDealerPage-এর dueDisplay-এর মতো):
// ধনাত্মক = বাকি/পাওনা, ঋণাত্মক = অগ্রিম, null/undefined = জানা নেই ('—')।
function dueInfo(due: number | null | undefined, positiveLabel: string) {
  if (due === null || due === undefined || !Number.isFinite(Number(due))) {
    return { label: positiveLabel, text: '—', cls: 'text-gray-400' };
  }
  const v = Math.round(Number(due));
  if (v < 0) return { label: 'অগ্রিম', text: `৳${formatMoney(Math.abs(v))}`, cls: 'text-emerald-600' };
  return { label: positiveLabel, text: `৳${formatMoney(v)}`, cls: v > 0 ? 'text-red-600' : 'text-emerald-600' };
}

function Avatar({ imageUrl, name, icon }: { imageUrl?: string; name: string; icon: React.ReactNode }) {
  if (imageUrl) {
    return <img src={imageUrl} alt={name} className="w-12 h-12 rounded-xl object-cover shrink-0 border border-gray-100" />;
  }
  return (
    <div className="w-12 h-12 rounded-xl bg-da-depotBlue/10 text-da-depotBlue flex items-center justify-center shrink-0">
      {icon}
    </div>
  );
}

export default function DepotTransferPage({ onBack, onNavigate }: PageProps) {
  const { activeBusiness } = useAuth();
  // ধাপ ২: প্রোডাক্ট/ক্যাটাগরি/কোম্পানি কমন — মালিকের সব ব্যবসা।
  const allBizIds = activeBusiness?.id ? [activeBusiness.id] : []; // fix16: শপ/ডিপো সম্পূর্ণ আলাদা — শুধু সক্রিয় ব্যবসা
  const { isDemoMode } = useAppContext();

  const [isLoading, setIsLoading] = useState(true);
  const [noBusiness, setNoBusiness] = useState(false);
  const [view, setView] = useState<View>('cards');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDealer, setSelectedDealer] = useState<DealerCard | null>(null);
  const [selectedDepot, setSelectedDepot] = useState<DepotCard | null>(null);
  // প্রতি-সেকশন এরর: fetch ফেল করলে খালি/০ না দেখিয়ে পরিষ্কার এরর দেখানো হয়।
  const [sectionErrors, setSectionErrors] = useState<{ companies?: string; dealers?: string; depots?: string; products?: string }>({});

  const [products, setProducts] = useState<EngineProduct[]>([]);
  // ট্রান্সফার ইতিহাস (safe delete-সহ): ডিলার লাইন + ডিপো-টু-ডিপো।
  const [history, setHistory] = useState<TransferHistoryEntry[]>([]);
  const [historyError, setHistoryError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<TransferHistoryEntry | null>(null);
  const [selectedHistory, setSelectedHistory] = useState<TransferHistoryEntry | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [companies, setCompanies] = useState<CompanyCard[]>([]);
  const [dealerCards, setDealerCards] = useState<DealerCard[]>([]);
  const [depotCards, setDepotCards] = useState<DepotCard[]>([]);

  // ইঞ্জিনের পার্টি-তালিকা কার্ড-ডেটা থেকেই তৈরি (আলাদা fetch নয়)।
  const dealers: EngineParty[] = dealerCards.map(d => ({
    id: d.id, name: d.name, phone: d.phone || '—', address: d.address || d.area || '—',
  }));
  const depots: EngineParty[] = depotCards.map(d => ({
    id: d.id, name: d.name, phone: d.phone || '—', address: d.address || '—',
  }));

  // হার্ডওয়্যার/ব্রাউজার back: ইঞ্জিন → প্রোফাইল → কার্ড; কার্ডে থাকলে মূল back আগের মতো।
  useEffect(() => {
    if (view === 'cards') return;
    const handler = (e: Event) => {
      e.preventDefault();
      setView(view === 'dealer_engine' ? 'dealer_profile' : view === 'depot_engine' ? 'depot_profile' : 'cards');
    };
    window.addEventListener('appBack', handler);
    return () => window.removeEventListener('appBack', handler);
  }, [view]);

  const loadHistory = async (dealerList: DealerCard[], depotList: DepotCard[]) => {
    try {
      setHistoryError('');
      if (isDemoMode) {
        setHistory(demoTransferHistory() as TransferHistoryEntry[]);
      } else if (activeBusiness?.id) {
        const dealerMap = new Map(dealerList.map(d => [String(d.id), d.name]));
        const depotMap = new Map(depotList.map(d => [String(d.id), d.name]));
        setHistory(await fetchTransferHistory(
          activeBusiness.id,
          (id) => dealerMap.get(id) || '',
          (id) => depotMap.get(id) || '',
        ));
      }
    } catch (err: any) {
      setHistory([]);
      setHistoryError(friendlyErrorMessage(err, 'ট্রান্সফার ইতিহাস লোড করা যায়নি — আবার চেষ্টা করুন।'));
    }
  };

  const fetchData = async (silent = false) => {
      // ব্যবসা না থাকলে অনন্ত লোডিং নয় — লোডিং থামিয়ে খালি অবস্থা দেখানো হয়।
      if (!isDemoMode && !activeBusiness?.id) { setIsLoading(false); setNoBusiness(true); return; }
      if (!silent) setIsLoading(true);
      setNoBusiness(false);
      setSectionErrors({});

      try {
        if (isDemoMode) {
          setProducts(demoForMode(demoProducts, true).map(p => ({
            id: p.id, name: p.name, category: p.category, company: p.company,
            stockQty: p.stock, rate: p.salePrice, unit: 'পিস'
          })));
          setCompanies(demoForMode(demoCompaniesList, true).map((c: any) => ({
            id: String(c.id), name: c.name, phone: c.phone, address: c.address,
            contact_person: c.contact_person, image_url: c.image_url,
            due_balance: c.due_balance === null || c.due_balance === undefined ? null : Number(c.due_balance),
          })));
          setDealerCards(demoDepotDealers.map((d: any) => ({
            id: String(d.id), name: d.name, phone: d.phone, area: d.area,
            dealer_code: d.dealer_code, shop_name: d.shop_name, image_url: d.image_url,
            due_balance: d.due_balance,
          })));
          setDepotCards(demoDepots.map((d: any) => ({
            id: String(d.id), name: d.name, phone: d.phone, address: d.address, image_url: d.image_url,
          })));
          await loadHistory([], []);
        } else {
          if (!activeBusiness) return;
          const bizId = activeBusiness.id; // ✅ লোকাল ভ্যারিয়েবল তৈরি করে নাল-চেক এড়ানো হলো

          const [prodRes, catRes, compRes, dealRes, bizRes] = await Promise.all([
            // embed join নয় — plain product, নাম cat/comp ম্যাপে নিচে।
            supabase.from('products').select('*').in('business_id', allBizIds.length ? allBizIds : [bizId]).gt('depot_stock_quantity', 0),
            supabase.from('categories').select('*').in('business_id', allBizIds.length ? allBizIds : [bizId]),
            // কোম্পানি কার্ড: DepotCompanyPage-এর মতোই নিজের ব্যবসার, মুছে-ফেলা বাদে।
            supabase.from('companies').select('*').in('business_id', allBizIds.length ? allBizIds : [bizId]).is('deleted_at', null).order('created_at', { ascending: false }),
            supabase.from('dealers').select('*').eq('business_id', bizId).is('deleted_at', null).order('created_at', { ascending: false }),
            supabase.from('businesses').select('*').eq('type', 'depot')
          ]);

          // section error বাংলায় — কাঁচা ইংরেজি DB বার্তা নয়।
          const errors: typeof sectionErrors = {};
          if (prodRes.error) errors.products = friendlyErrorMessage(prodRes.error, 'পণ্যের তালিকা লোড করা যায়নি — আবার চেষ্টা করুন।');
          else if (catRes.error) errors.products = friendlyErrorMessage(catRes.error, 'ক্যাটাগরির তালিকা লোড হয়নি — পণ্যের ক্যাটাগরি দেখানো যাবে না। আবার চেষ্টা করুন।');
          if (compRes.error) errors.companies = friendlyErrorMessage(compRes.error, 'কোম্পানির তালিকা লোড করা যায়নি — আবার চেষ্টা করুন।');
          if (dealRes.error) errors.dealers = friendlyErrorMessage(dealRes.error, 'ডিলারের তালিকা লোড করা যায়নি — আবার চেষ্টা করুন।');
          if (bizRes.error) errors.depots = friendlyErrorMessage(bizRes.error, 'ডিপোর তালিকা লোড করা যায়নি — আবার চেষ্টা করুন।');
          if (prodRes.error || catRes.error || compRes.error || dealRes.error || bizRes.error) {
            console.error('Depot transfer fetch error:', prodRes.error || catRes.error || compRes.error || dealRes.error || bizRes.error);
          }
          setSectionErrors(errors);

          if (prodRes.data) {
            const cats = catRes.data || [];
            const comps = compRes.data || [];
            const relationMaps = buildProductRelationMaps(prodRes.data, cats, comps);
            setProducts(dedupeProducts(attachProductRelations(prodRes.data as any, relationMaps), bizId).map((p: any) => ({
              id: p.id,
              name: p.name,
              category: cats.find((c: any) => c.id === p.category_id)?.name || 'সাধারণ',
              company: comps.find((c: any) => c.id === p.company_id)?.name || 'সাধারণ',
              stockQty: p.depot_stock_quantity || 0,
              rate: p.sale_price || 0,
              unit: p.unit || 'পিস',
              image_url: p.image_url
            })));
          }
          if (compRes.data) {
            setCompanies(dedupeNamed(compRes.data, bizId).map((c: any) => ({
              id: c.id, name: c.name, phone: c.phone, phone_2: c.phone_2, address: c.address,
              contact_person: c.contact_person, image_url: c.image_url || c.logo_url,
              due_balance: c.due_balance === null || c.due_balance === undefined ? null : Number(c.due_balance),
            })));
          }
          if (dealRes.data) {
            setDealerCards(dealRes.data.map((d: any) => ({
              id: d.id, name: d.name, phone: d.phone, phone_2: d.phone_2,
              area: d.area, address: d.address, dealer_code: d.dealer_code,
              shop_name: d.shop_name, image_url: d.image_url || d.logo_url,
              due_balance: d.due_balance === null || d.due_balance === undefined ? null : Number(d.due_balance),
            })));
          }
          if (bizRes.data) {
            // নিজের ডিপো গন্তব্য হতে পারবে না — তালিকা থেকেই বাদ।
            setDepotCards(bizRes.data.filter((b: any) => b.id !== bizId).map((b: any) => ({
              id: b.id, name: b.name, phone: b.phone, address: b.address,
              image_url: b.image_url || b.logo_url,
            })));
          }
          await loadHistory(
            (dealRes.data || []).map((d: any) => ({ id: d.id, name: d.name })),
            (bizRes.data || []).map((b: any) => ({ id: b.id, name: b.name })),
          );
        }
      } catch (error: any) {
        console.error(error);
        const msg = friendlyErrorMessage(error, 'তথ্য লোড করা যায়নি — আবার চেষ্টা করুন।');
        setSectionErrors({ companies: msg, dealers: msg, depots: msg, products: msg });
      } finally {
        setIsLoading(false);
      }
  };

  useEffect(() => { fetchData(); }, [isDemoMode, activeBusiness?.id]);

  // কোম্পানি কার্ড: প্রোফাইল এই পেজে নয় — কোম্পানি পেজে গিয়ে সেখানকার
  // সিস্টেম (মাল গ্রহণ/পাঠানোসহ) চলবে। কোন কোম্পানি, তা sessionStorage-এ
  // রেখে দেওয়া হয়; কোম্পানি পেজ এই key পড়ার কাজ পরের ধাপে হবে।
  const openCompany = (company: CompanyCard) => {
    try { sessionStorage.setItem('transfer_company_profile_id', String(company.id)); } catch { /* ignore */ }
    onNavigate?.('company');
  };

  // ডিলার পূর্ণ প্রোফাইল: ডিলার পেজ (market) এই key পড়ে প্রোফাইল খুলবে (পরের ধাপ)।
  const openDealerFullProfile = (dealer: DealerCard) => {
    try { sessionStorage.setItem('transfer_dealer_profile_id', String(dealer.id)); } catch { /* ignore */ }
    onNavigate?.('market');
  };

  const handleFinalize = async (data: any) => {
    if (isDemoMode) {
      // ডেমো store-এ সত্যিই লেখা হয়: স্টক কমে; ডিলার পাঠানোতে
      // ডিলারের বাকি বদলায় ও নগদ ডিপো ক্যাশবক্সে ওঠে।
      if (data.mode === 'dealer_transfer') {
        demoRecordDealerTransfer({
          dealerId: data.partyId,
          cart: data.cart,
          total: toMoney(data.finalTotal),
          paid: toMoney(data.cashReceived),
          discount: toMoney(data.discountVal),
          delivery: toMoney(data.deliveryVal),
          receiptNo: data.receiptNo || '',
          remarks: data.remarks || '',
          transportPaidBy: data.transportPaidBy,
        });
      } else {
        demoRecordDepotTransfer({
          depotId: data.partyId,
          depotName: data.partyName || '',
          cart: data.cart,
          total: toMoney(data.finalTotal),
          paid: toMoney(data.cashReceived),
          receiptNo: data.receiptNo || '',
          remarks: data.remarks || '',
        });
      }
      // এই পেজের কার্ড/প্রোফাইল/ইঞ্জিন স্টক তাজা থাকে (পেজ বদল ছাড়াই)।
      setProducts(demoForMode(demoProducts, true).map(p2 => ({
        id: p2.id, name: p2.name, category: p2.category, company: p2.company,
        stockQty: p2.stock, rate: p2.salePrice, unit: 'পিস',
      })));
      setDealerCards(demoDepotDealers.map((d: any) => ({
        id: String(d.id), name: d.name, phone: d.phone, area: d.area,
        dealer_code: d.dealer_code, shop_name: d.shop_name, image_url: d.image_url,
        due_balance: d.due_balance,
      })));
      setSelectedDealer(prev => {
        if (!prev) return prev;
        const fresh = demoDepotDealers.find((d: any) => String(d.id) === String(prev.id));
        return fresh ? { ...prev, due_balance: (fresh as any).due_balance } : prev;
      });
      await loadHistory([], []);
      showAppToast('সফলভাবে সম্পন্ন হয়েছে (ডেমো)!', 'success');
      return;
    }
    if (!activeBusiness?.id) throw new Error('ব্যবসা নির্বাচিত হয়নি');
    const bizId = activeBusiness.id;
    const cart = (data.cart || []) as { id: string | number; name: string; quantity: number; rate: number }[];
    const total = toMoney(data.finalTotal);
    const paidCash = toMoney(data.cashReceived);
    // সাইনসহ বাকি: বেশি নগদ দিলে ঋণাত্মক = অগ্রিম (C-4/M-19)।
    const dueAmount = total - paidCash;
    const today = new Date().toISOString().split('T')[0];

    // M-20: তাজা স্টক যাচাই (পেজ-লোডের স্ন্যাপশট নয়), ডুপ্লিকেট লাইন যোগ করে।
    const qtyByProduct = new Map<string, number>();
    cart.forEach(item => qtyByProduct.set(String(item.id), (qtyByProduct.get(String(item.id)) || 0) + (Number(item.quantity) || 0)));
    const freshStock = new Map<string, number>();
    {
      const { data: freshRows, error: freshErr } = await supabase.from('products')
        .select('id, depot_stock_quantity').in('id', [...qtyByProduct.keys()]);
      if (freshErr) throw freshErr;
      (freshRows || []).forEach((r: any) => freshStock.set(String(r.id), Number(r.depot_stock_quantity || 0)));
      for (const item of cart) {
        const avail = freshStock.get(String(item.id));
        if (avail === undefined) throw new Error(`${item.name}: পণ্য খুঁজে পাওয়া যায়নি`);
        const need = qtyByProduct.get(String(item.id)) || 0;
        if (need > avail) {
          throw new Error(`${item.name}: স্টকে আছে ${toBangla(avail)}টি, ${toBangla(need)}টি দেওয়া যাবে না`);
        }
      }
    }

    // ছাড় বণ্টন: লেজারের লাইন-মোটের যোগফল = ছাড়-সহ মোট বিল (M-19)।
    const grossTotal = cart.reduce((s, item) => s + toMoney((Number(item.quantity) || 0) * toMoney(item.rate)), 0);
    const discountTotal = Math.max(0, grossTotal - total);
    let discountLeft = discountTotal;
    const lineTotals = cart.map((item, idx) => {
      const gross = toMoney((Number(item.quantity) || 0) * toMoney(item.rate));
      const share = idx === cart.length - 1
        ? discountLeft
        : Math.min(discountLeft, grossTotal > 0 ? Math.round(discountTotal * gross / grossTotal) : 0);
      discountLeft -= share;
      return Math.max(0, gross - share);
    });

    let itemsWarning = false;
    try {
      if (data.mode === 'dealer_transfer') {
        if (!data.partyId) throw new Error('ডিলার নির্বাচন করুন');
        const { data: dealerRow, error: dealerErr } = await supabase.from('dealers')
          .select('due_balance').eq('id', data.partyId).single();
        if (dealerErr) throw dealerErr;
        const prevDue = toSignedMoney(dealerRow?.due_balance);
        const newDue = prevDue + dueAmount;
        const insertedLedgerIds: string[] = [];
        const changedStock: { id: string; prev: number }[] = [];
        try {
          let paidLeft = paidCash;
          for (let idx = 0; idx < cart.length; idx++) {
            const item = cart[idx];
            const qty = Number(item.quantity) || 0;
            const itemTotal = lineTotals[idx];
            const itemPaid = Math.min(paidLeft, itemTotal);
            paidLeft -= itemPaid;
            const { data: ledData, error: ledErr } = await supabase.from('depot_dealer_ledger').insert([{
              business_id: bizId,
              dealer_id: data.partyId,
              product_id: item.id || null,
              entry_type: 'transfer',
              is_damaged: false,
              quantity: qty,
              total_amount: itemTotal,
              paid_amount: itemPaid,
              notes: [`পণ্য: ${item.name}`, qty > 0 ? `পরিমাণ: ${qty}` : '', discountTotal > 0 ? `ছাড়সহ মোট বিল ৳${total}` : '', data.remarks || ''].filter(Boolean).join(' | '),
              entry_date: today,
            }]).select('id').single();
            if (ledErr) throw ledErr;
            if ((ledData as any)?.id) insertedLedgerIds.push((ledData as any).id);
          }
          // বেশি নগদ অগ্রিম হিসাবে লেজারেও থাকে (শেষ লাইনের paid বাড়িয়ে
          // নয় — আলাদা payment row, যাতে ক্যাশবক্সে একবারই গোনা হয়)।
          if (paidLeft > 0) {
            const { data: ledData, error: ledErr } = await supabase.from('depot_dealer_ledger').insert([{
              business_id: bizId, dealer_id: data.partyId, product_id: null,
              entry_type: 'payment', is_damaged: false, quantity: 0,
              total_amount: paidLeft, paid_amount: 0,
              notes: 'ট্রান্সফারে বেশি নগদ — অগ্রিম জমা',
              entry_date: today,
            }]).select('id').single();
            if (ledErr) throw ledErr;
            if ((ledData as any)?.id) insertedLedgerIds.push((ledData as any).id);
          }
          for (const [prodId, qty] of qtyByProduct) {
            const prev = freshStock.get(prodId) ?? 0;
            const { error: pErr } = await supabase.from('products')
              .update({ depot_stock_quantity: prev - qty }).eq('id', prodId);
            if (pErr) throw pErr;
            changedStock.push({ id: prodId, prev });
          }
          const { error: dErr } = await supabase.from('dealers')
            .update({ due_balance: newDue }).eq('id', data.partyId);
          if (dErr) throw dErr;
        } catch (stepErr) {
          for (const id of insertedLedgerIds) {
            await supabase.from('depot_dealer_ledger').delete().eq('id', id);
          }
          for (const s of changedStock) {
            await supabase.from('products').update({ depot_stock_quantity: s.prev }).eq('id', s.id);
          }
          throw stepErr;
        }
      } else {
        // ডিপো-টু-ডিপো: শুধু উৎস ডিপোর স্টক কমে (source-only minus)।
        if (!data.partyId) throw new Error('গন্তব্য ডিপো নির্বাচন করুন');
        if (data.partyId === bizId) throw new Error('নিজের ডিপোতে ট্রান্সফার করা যাবে না');
        // destination/to কলামের যেকোনোটি না থাকলে (SQL 09-এর আগে) বাদ দিয়ে
        // আবার চেষ্টা — ট্রান্সফার আটকাবে না।
        let trnData: any = null; let trnErr: any = null;
        const trnPayloads: any[] = [
          { from_depot_id: bizId, to_depot_id: data.partyId, destination_depot_id: data.partyId, total_amount: total },
          { from_depot_id: bizId, to_depot_id: data.partyId, total_amount: total },
          { from_depot_id: bizId, destination_depot_id: data.partyId, total_amount: total },
          { from_depot_id: bizId, total_amount: total },
        ];
        for (const payload of trnPayloads) {
          const res = await supabase.from('depot_transfers').insert([payload]).select('id').single();
          trnData = res.data; trnErr = res.error;
          if (!trnErr) break;
          if (!/does not exist|schema cache/i.test(String(trnErr.message || ''))) break;
        }
        if (trnErr) throw trnErr;
        const transferId = (trnData as any)?.id;
        const changedStock: { id: string; prev: number }[] = [];
        try {
          if (transferId) {
            const { error: itemsErr } = await supabase.from('depot_transfer_items').insert(
              cart.map((item, idx) => ({
                transfer_id: transferId,
                product_id: item.id || null,
                product_name: item.name,
                quantity: Number(item.quantity) || 0,
                rate: toMoney(item.rate),
                total_amount: lineTotals[idx],
              }))
            );
            if (itemsErr) {
              if (/depot_transfer_items|relation|schema cache/i.test(String(itemsErr.message))) {
                itemsWarning = true;
              } else {
                throw itemsErr;
              }
            }
          }
          for (const [prodId, qty] of qtyByProduct) {
            const prev = freshStock.get(prodId) ?? 0;
            const { error: pErr } = await supabase.from('products')
              .update({ depot_stock_quantity: prev - qty }).eq('id', prodId);
            if (pErr) throw pErr;
            changedStock.push({ id: prodId, prev });
          }
        } catch (stepErr) {
          // M-20 rollback: স্টক ফেরত + ট্রান্সফার row মুছে ফেলা।
          for (const s of changedStock) {
            await supabase.from('products').update({ depot_stock_quantity: s.prev }).eq('id', s.id);
          }
          if (transferId) {
            await supabase.from('depot_transfer_items').delete().eq('transfer_id', transferId);
            await supabase.from('depot_transfers').delete().eq('id', transferId);
          }
          throw stepErr;
        }
      }
      await fetchData(true);
      if (itemsWarning) {
        showAppToast('ট্রান্সফার সেভ হয়েছে ও স্টক কমেছে, কিন্তু আইটেমের তালিকা সেভ হয়নি — depot_transfer_items টেবিল এখনো তৈরি হয়নি।', 'error');
      } else {
        showAppToast('সফলভাবে সম্পন্ন হয়েছে!', 'success');
      }
    } catch (error: any) {
      // ধাপ ৫: এরর বার্তা একবারই — TransactionEngine-এর catch দেখাবে;
      // এখানেও toast দিলে এরর+এরর দুই বার্তা একসাথে আসত।
      throw error;
    }
  };


  // ইতিহাস এন্ট্রি safe delete: স্টক/ডিলার বাকি/ক্যাশ উল্টে
  // রিসাইকেল বিনে যায়; হিসাব অনিশ্চিত হলে বাংলা কারণে বন্ধ।
  const handleDeleteHistory = async () => {
    if (!deleteTarget || isDeleting) return;
    setIsDeleting(true);
    try {
      if (isDemoMode) {
        if (deleteTarget.kind === 'depot_out') demoDeleteDepotTransfer(deleteTarget.id);
        else demoDeleteDealerTransferLine(deleteTarget.id);
        setProducts(demoForMode(demoProducts, true).map(p2 => ({
          id: p2.id, name: p2.name, category: p2.category, company: p2.company,
          stockQty: p2.stock, rate: p2.salePrice, unit: 'পিস',
        })));
        setDealerCards(demoDepotDealers.map((d: any) => ({
          id: String(d.id), name: d.name, phone: d.phone, area: d.area,
          dealer_code: d.dealer_code, shop_name: d.shop_name, image_url: d.image_url,
          due_balance: d.due_balance,
        })));
        await loadHistory([], []);
      } else {
        if (!activeBusiness?.id) throw new Error('ব্যবসা নির্বাচিত হয়নি');
        if (deleteTarget.kind === 'depot_out') await deleteDepotTransfer(deleteTarget.id, activeBusiness.id);
        else await deleteDealerTransferLine(deleteTarget.id);
        // কার্ডের স্টক/বাকি তাজা করতে পুরো পেজের ডাটা আবার আনা হয়
        // (ইতিহাসসহ — loadHistory fetchData-র ভেতরেই চলে)।
        await fetchData(true);
      }
      showAppToast('এন্ট্রি রিসাইকেল বিনে সরানো হয়েছে — স্টক ও বাকি উল্টে দেওয়া হয়েছে।', 'success');
      setDeleteTarget(null); setSelectedHistory(null);
    } catch (err: any) {
      showAppToast(friendlyErrorMessage(err, 'মোছা যায়নি — আবার চেষ্টা করুন।'), 'error');
    } finally {
      setIsDeleting(false);
    }
  };

  if (isLoading) {
    return (
      <div className="h-screen flex flex-col items-center justify-center bg-da-depotBg">
        <Loader2 className="animate-spin text-da-textDark mb-3" size={32}/>
        <p className="font-bold text-gray-600">ডেটা লোড হচ্ছে...</p>
      </div>
    );
  }

  if (noBusiness) {
    return (
      <div className="h-screen flex flex-col items-center justify-center bg-da-depotBg p-4">
        <p className="font-bold text-gray-800 mb-1">কোনো ব্যবসা নির্বাচিত হয়নি</p>
        <p className="text-sm text-gray-500 mb-4 text-center">ট্রান্সফার করতে প্রথমে একটি ডিপো ব্যবসা নির্বাচন করুন।</p>
        <button onClick={onBack} className="bg-da-depotNavy text-white px-5 py-2.5 rounded-xl font-bold active:scale-95 transition">ফিরে যান</button>
      </div>
    );
  }

  // ইঞ্জিন: back দিলে প্রোফাইল সামারিতে ফেরে, মূল পেজ থেকে বের হয় না।
  if (view === 'dealer_engine' && selectedDealer) {
    return (
      <div className="flex flex-col h-screen">
        <div className="flex-1 overflow-hidden">
          <TransactionEngine
            mode="dealer_transfer"
            title="ডিলার ট্রান্সফার"
            partyLabel="ডিলার"
            products={products}
            parties={dealers}
            initialPartyId={selectedDealer.id}
            onBack={() => setView('dealer_profile')}
            onFinalize={handleFinalize}
          />
        </div>
      </div>
    );
  }
  if (view === 'depot_engine' && selectedDepot) {
    return (
      <div className="flex flex-col h-screen">
        <div className="flex-1 overflow-hidden">
          <TransactionEngine
            mode="depot_transfer"
            title="ডিপো ট্রান্সফার"
            partyLabel="গন্তব্য ডিপো"
            products={products}
            parties={depots}
            initialPartyId={selectedDepot.id}
            onBack={() => setView('depot_profile')}
            onFinalize={handleFinalize}
          />
        </div>
      </div>
    );
  }

  const q = searchQuery.trim().toLowerCase();
  const matches = (...fields: (string | undefined)[]) =>
    !q || fields.some(f => f && f.toLowerCase().includes(q));
  const filteredCompanies = companies.filter(c => matches(c.name, c.phone, c.address, c.contact_person));
  const filteredDealers = dealerCards.filter(d => matches(d.name, d.phone, d.area, d.address, d.dealer_code, d.shop_name));
  const filteredDepots = depotCards.filter(d => matches(d.name, d.phone, d.address));

  const sectionErrorBox = (msg: string) => (
    <div className="bg-red-50 border border-red-200 text-red-700 rounded-2xl p-4 flex items-start gap-2 text-sm font-bold">
      <AlertTriangle size={18} className="shrink-0 mt-0.5" />
      <span>তালিকা লোড করা যায়নি। {msg}</span>
    </div>
  );
  const emptyBox = (text: string) => (
    <div className="bg-white border border-dashed border-gray-300 text-gray-500 rounded-2xl p-4 text-center text-sm font-bold">{text}</div>
  );

  // ডিলার / ডিপো প্রোফাইল সামারি (এই পেজের ভেতরেই)।
  if ((view === 'dealer_profile' && selectedDealer) || (view === 'depot_profile' && selectedDepot)) {
    const isDealer = view === 'dealer_profile';
    const party: any = isDealer ? selectedDealer : selectedDepot;
    const due = isDealer ? dueInfo(selectedDealer!.due_balance, 'বাকি') : null;
    return (
      <div className="flex flex-col h-screen bg-da-depotBg">
        <div className="bg-da-depotBlue text-white p-3 flex items-center gap-2 shadow-md">
          <button onClick={() => setView('cards')} className="p-1.5 bg-white/10 hover:bg-white/20 rounded-lg active:scale-95 transition" aria-label="ফিরে যান">
            <ArrowLeft size={18} />
          </button>
          <h1 className="font-black text-base">{isDealer ? 'ডিলার প্রোফাইল' : 'ডিপো প্রোফাইল'}</h1>
        </div>
        <div className="flex-1 overflow-y-auto p-4">
          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5 max-w-xl mx-auto">
            <div className="flex items-center gap-4 mb-4">
              <Avatar imageUrl={party.image_url} name={party.name} icon={isDealer ? <User size={24} /> : <Warehouse size={24} />} />
              <div className="min-w-0">
                <h2 className="font-black text-lg text-gray-800 truncate">{party.name}</h2>
                {isDealer && selectedDealer!.shop_name && <p className="text-sm text-gray-500 truncate">{selectedDealer!.shop_name}</p>}
                {isDealer && selectedDealer!.dealer_code && (
                  <span className="inline-block mt-1 bg-da-depotBlue/10 text-da-depotBlue text-[11px] font-black px-2 py-0.5 rounded-full">{selectedDealer!.dealer_code}</span>
                )}
              </div>
            </div>
            <div className="space-y-2 text-sm">
              {party.phone && <p className="flex items-center gap-2 text-gray-700 font-bold"><Phone size={15} className="text-gray-400" /> {toBangla(party.phone)}{party.phone_2 ? `, ${toBangla(party.phone_2)}` : ''}</p>}
              {(party.address || party.area) && <p className="flex items-center gap-2 text-gray-700 font-bold"><MapPin size={15} className="text-gray-400" /> {party.address || party.area}</p>}
              {due && (
                <div className="flex items-center justify-between bg-gray-50 rounded-xl px-4 py-3 mt-3">
                  <span className="font-bold text-gray-500">{due.label}</span>
                  <span className={`font-black text-lg ${due.cls}`}>{due.text}</span>
                </div>
              )}
            </div>
            <div className="flex flex-col gap-2 mt-5">
              <button
                onClick={() => setView(isDealer ? 'dealer_engine' : 'depot_engine')}
                className="w-full bg-da-depotBlue text-white py-3 rounded-xl font-black flex items-center justify-center gap-2 shadow-md active:scale-95 transition"
              >
                {isDealer ? <Truck size={18} /> : <ArrowRightLeft size={18} />} মাল ট্রান্সফার
              </button>
              {isDealer && (
                <button
                  onClick={() => openDealerFullProfile(selectedDealer!)}
                  className="w-full bg-white border-2 border-da-depotBlue text-da-depotBlue py-3 rounded-xl font-black flex items-center justify-center gap-2 active:scale-95 transition"
                >
                  <User size={18} /> পূর্ণ প্রোফাইল
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-screen bg-da-depotBg">
      <div className="bg-da-depotBlue text-white p-3 shadow-md">
        <div className="flex items-center gap-2 mb-3">
          <button onClick={onBack} className="p-1.5 bg-white/10 hover:bg-white/20 rounded-lg active:scale-95 transition" aria-label="ফিরে যান">
            <ArrowLeft size={18} />
          </button>
          <h1 className="font-black text-base flex items-center gap-2"><ArrowRightLeft size={18} /> ট্রান্সফার</h1><ModeBadge mode="depot" />
        </div>
        <div className="relative">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="কোম্পানি, ডিলার বা ডিপো খুঁজুন..."
            className="w-full bg-white text-gray-800 rounded-xl pl-9 pr-3 py-2.5 text-sm font-bold outline-none placeholder:text-gray-400"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-6 max-w-3xl w-full mx-auto">
        {sectionErrors.products && sectionErrorBox(`পণ্যের তালিকা লোড হয়নি — ${sectionErrors.products}`)}

        <section>
          <h2 className="font-black text-gray-800 flex items-center gap-2 mb-2"><Building2 size={18} className="text-da-depotBlue" /> কোম্পানি <span className="text-gray-400 text-sm">({toBangla(filteredCompanies.length)})</span></h2>
          {sectionErrors.companies ? sectionErrorBox(sectionErrors.companies)
            : filteredCompanies.length === 0 ? emptyBox(q ? 'খোঁজে কোনো কোম্পানি মেলেনি' : 'কোনো কোম্পানি নেই')
            : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {filteredCompanies.map(c => {
                  const due = dueInfo(c.due_balance, 'কোম্পানি পাওনা');
                  return (
                    <button key={c.id} onClick={() => openCompany(c)} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 text-left flex items-center gap-3 active:scale-[0.98] transition hover:border-da-depotBlue/40">
                      <Avatar imageUrl={c.image_url} name={c.name} icon={<Building2 size={24} />} />
                      <div className="flex-1 min-w-0">
                        <p className="font-black text-gray-800 truncate">{c.name}</p>
                        {(c.contact_person || c.phone) && <p className="text-xs text-gray-500 font-bold truncate">{[c.contact_person, c.phone ? toBangla(c.phone) : ''].filter(Boolean).join(' • ')}</p>}
                        {c.address && <p className="text-xs text-gray-500 font-bold truncate flex items-center gap-1"><MapPin size={11} /> {c.address}</p>}
                        <p className="text-xs font-bold mt-1"><span className="text-gray-400">{due.label}: </span><span className={`font-black ${due.cls}`}>{due.text}</span></p>
                      </div>
                      <ChevronRight size={18} className="text-gray-300 shrink-0" />
                    </button>
                  );
                })}
              </div>
            )}
        </section>

        <section>
          <h2 className="font-black text-gray-800 flex items-center gap-2 mb-2"><Users size={18} className="text-da-depotBlue" /> ডিলার <span className="text-gray-400 text-sm">({toBangla(filteredDealers.length)})</span></h2>
          {sectionErrors.dealers ? sectionErrorBox(sectionErrors.dealers)
            : filteredDealers.length === 0 ? emptyBox(q ? 'খোঁজে কোনো ডিলার মেলেনি' : 'কোনো ডিলার নেই')
            : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {filteredDealers.map(d => {
                  const due = dueInfo(d.due_balance, 'বাকি');
                  return (
                    <button key={d.id} onClick={() => { setSelectedDealer(d); setView('dealer_profile'); }} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 text-left flex items-center gap-3 active:scale-[0.98] transition hover:border-da-depotBlue/40">
                      <Avatar imageUrl={d.image_url} name={d.name} icon={<User size={24} />} />
                      <div className="flex-1 min-w-0">
                        <p className="font-black text-gray-800 truncate">{d.name}</p>
                        {(d.dealer_code || d.shop_name) && <p className="text-xs text-gray-500 font-bold truncate">{[d.dealer_code, d.shop_name].filter(Boolean).join(' • ')}</p>}
                        {(d.phone || d.area || d.address) && <p className="text-xs text-gray-500 font-bold truncate">{[d.phone ? toBangla(d.phone) : '', d.area || d.address || ''].filter(Boolean).join(' • ')}</p>}
                        <p className="text-xs font-bold mt-1"><span className="text-gray-400">{due.label}: </span><span className={`font-black ${due.cls}`}>{due.text}</span></p>
                      </div>
                      <ChevronRight size={18} className="text-gray-300 shrink-0" />
                    </button>
                  );
                })}
              </div>
            )}
        </section>

        <section>
          <h2 className="font-black text-gray-800 flex items-center gap-2 mb-2"><Warehouse size={18} className="text-da-depotBlue" /> অন্যান্য ডিপো <span className="text-gray-400 text-sm">({toBangla(filteredDepots.length)})</span></h2>
          {sectionErrors.depots ? sectionErrorBox(sectionErrors.depots)
            : filteredDepots.length === 0 ? emptyBox(q ? 'খোঁজে কোনো ডিপো মেলেনি' : 'অন্য কোনো ডিপো নেই')
            : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {filteredDepots.map(d => (
                  <button key={d.id} onClick={() => { setSelectedDepot(d); setView('depot_profile'); }} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 text-left flex items-center gap-3 active:scale-[0.98] transition hover:border-da-depotBlue/40">
                    <Avatar imageUrl={d.image_url} name={d.name} icon={<Warehouse size={24} />} />
                    <div className="flex-1 min-w-0">
                      <p className="font-black text-gray-800 truncate">{d.name}</p>
                      {d.address && <p className="text-xs text-gray-500 font-bold truncate flex items-center gap-1"><MapPin size={11} /> {d.address}</p>}
                      {d.phone && <p className="text-xs text-gray-500 font-bold truncate flex items-center gap-1"><Phone size={11} /> {toBangla(d.phone)}</p>}
                    </div>
                    <ChevronRight size={18} className="text-gray-300 shrink-0" />
                  </button>
                ))}
              </div>
            )}
        </section>

        <section>
          <h2 className="font-black text-gray-800 flex items-center gap-2 mb-2"><Clock size={18} className="text-da-depotBlue" /> ট্রান্সফার ইতিহাস <span className="text-gray-400 text-sm">({toBangla(history.filter(h => matches(h.title, h.subtitle)).length)})</span></h2>
          {historyError ? sectionErrorBox(historyError)
            : history.filter(h => matches(h.title, h.subtitle)).length === 0
              ? emptyBox(q ? 'খোঁজে কোনো ট্রান্সফার মেলেনি' : 'এখনো কোনো ট্রান্সফার হয়নি')
              : (
              <div className="flex flex-col gap-2">
                {history.filter(h => matches(h.title, h.subtitle)).map(h => (
                  <div key={`${h.kind}-${h.id}`} onClick={() => setSelectedHistory(h)} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-3 flex items-start gap-3 cursor-pointer active:scale-[0.99] transition">
                    <div className="flex-1 min-w-0">
                      <p className="font-black text-sm text-gray-800 truncate">{h.title}</p>
                      {h.subtitle && <p className="text-xs text-gray-500 font-bold truncate">{h.subtitle}</p>}
                      <p className="text-[11px] text-gray-400 font-bold mt-0.5">
                        {h.date ? toBangla(h.date) : ''} • মোট ৳{formatMoney(h.total)}
                        {h.paid > 0 ? ` • নগদ ৳${formatMoney(h.paid)}` : ''}
                      </p>
                      {h.blockedReason && <p className="text-[11px] text-amber-700 font-bold mt-1">{h.blockedReason}</p>}
                    </div>
                    <ChevronRight size={16} className="text-gray-300 shrink-0 mt-0.5" />
                  </div>
                ))}
              </div>
            )}
        </section>
      </div>

      {selectedHistory && (
        <div className="fixed inset-0 bg-black/50 z-[95] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white w-full max-w-sm rounded-2xl overflow-hidden shadow-2xl">
            <div className="bg-da-depotNavy p-3 flex justify-between items-center text-white">
              <h2 className="font-bold text-sm">ট্রান্সফারের বিস্তারিত</h2>
              <button onClick={() => setSelectedHistory(null)} className="p-1 bg-white/20 rounded-full"><X size={16} /></button>
            </div>
            <div className="p-4 flex flex-col gap-1.5">
              <p className="font-black text-gray-800">{selectedHistory.title}</p>
              {selectedHistory.subtitle && <p className="text-xs text-gray-500 font-bold">{selectedHistory.subtitle}</p>}
              <p className="text-xs text-gray-500 font-bold">
                {selectedHistory.date ? toBangla(selectedHistory.date) : ''} • মোট ৳{formatMoney(selectedHistory.total)}
                {selectedHistory.paid > 0 ? ` • নগদ ৳${formatMoney(selectedHistory.paid)}` : ''}
              </p>
              {selectedHistory.blockedReason && <p className="text-[11px] text-amber-700 font-bold">{selectedHistory.blockedReason}</p>}
            </div>
            <div className="p-3 border-t bg-gray-50 flex gap-2">
              {!selectedHistory.blockedReason && (
                <button onClick={() => setDeleteTarget(selectedHistory)} className="flex items-center justify-center gap-1 border border-red-200 text-red-600 bg-red-50 px-3 py-2.5 rounded-xl font-bold active:scale-95 transition"><Trash2 size={14} /> মুছুন</button>
              )}
              <button onClick={() => setSelectedHistory(null)} className="flex-1 bg-da-depotNavy text-white py-2.5 rounded-xl font-bold text-sm">বন্ধ করুন</button>
            </div>
          </div>
        </div>
      )}

      {deleteTarget && (
        <div className="fixed inset-0 bg-black/50 z-[100] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white w-full max-w-sm rounded-2xl overflow-hidden shadow-2xl">
            <div className="bg-red-600 p-3 flex justify-between items-center text-white">
              <h2 className="font-bold text-sm flex items-center gap-2"><Trash2 size={16} /> ট্রান্সফার এন্ট্রি মুছুন</h2>
              <button onClick={() => setDeleteTarget(null)} className="p-1 bg-white/20 rounded-full"><X size={16} /></button>
            </div>
            <div className="p-4 text-sm text-gray-700 flex flex-col gap-2">
              <p className="font-black text-gray-800">{deleteTarget.title}</p>
              {deleteTarget.subtitle && <p className="text-xs text-gray-500 font-bold">{deleteTarget.subtitle}</p>}
              <p className="text-xs leading-relaxed">
                {deleteTarget.kind === 'depot_out'
                  ? 'মুছলে পাঠানো মালের পরিমাণ স্টকে ফেরত যাবে। এন্ট্রিটি রিসাইকেল বিনে থাকবে — সেখান থেকে ফেরালে স্টক আবার কমবে।'
                  : deleteTarget.kind === 'advance'
                    ? 'মুছলে এই অগ্রিম জমা বাতিল হবে: ডিলারের বাকি বেড়ে যাবে এবং ক্যাশবক্স থেকে এই নগদ জমা সরে যাবে (টাকা ডিলারকে ফেরত দেওয়া হয়েছে ধরে)। এন্ট্রিটি রিসাইকেল বিনে থাকবে।'
                    : 'মুছলে এই লাইনের মাল স্টকে ফেরত যাবে, ডিলারের বাকি এই লাইনের বাকি অংশ কমে যাবে এবং ক্যাশবক্স থেকে এই লাইনের নগদ জমা সরে যাবে (টাকা ফেরত দেওয়া হয়েছে ধরে)। এন্ট্রিটি রিসাইকেল বিনে থাকবে — সেখান থেকে ফেরালে হিসাব আবার আগের মতো হবে।'}
              </p>
              <div className="flex gap-2 mt-2">
                <button onClick={() => setDeleteTarget(null)} disabled={isDeleting} className="flex-1 bg-white border border-gray-300 text-gray-600 py-2.5 rounded-xl font-bold text-sm active:scale-95 transition disabled:opacity-50">বাতিল</button>
                <button onClick={handleDeleteHistory} disabled={isDeleting} className="flex-1 bg-red-600 text-white py-2.5 rounded-xl font-bold text-sm shadow-md active:scale-95 transition disabled:opacity-50 flex items-center justify-center gap-2">
                  {isDeleting ? <Loader2 size={16} className="animate-spin" /> : <Trash2 size={16} />} রিসাইকেল বিনে পাঠান
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
