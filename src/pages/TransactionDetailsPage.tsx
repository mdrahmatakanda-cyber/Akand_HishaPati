import { useState, useEffect } from 'react';
import { Image as ImageIcon, UserPlus, Printer, Share2, ArrowUpRight, Loader2, Trash2, Edit3, RotateCcw, X, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { toBangla, numberToWordsBn, toMoney, toSignedMoney, clampQty, clampDiscount, paymentMethodLabel, qtyInputError, moneyInputError, localDateStr, formatDate } from '../lib/utils';
import { useAppContext } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { PageHeader, InfoTip } from '../components/ui';
import { fetchPartyNameMaps, purchasePartyName, parseCompanyMarker as parseMarker } from '../lib/db';
import { ReceiptModal, type ReceiptData } from './ReceiptModal'; // নতুন ইম্পোর্ট

interface DetailsProps {
  onBack: () => void;
  type?: 'purchase' | 'sale';
  transactionId?: string | null;
}

export default function TransactionDetailsPage({ onBack, type = 'purchase', transactionId }: DetailsProps) {
  const { isDemoMode } = useAppContext();
  const { activeBusiness, user } = useAuth();
  
  const [data, setData] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(true);
  // ধাপ E — পার্টির নামের query ব্যর্থ হলে সতর্কবার্তা (নীরব নয়)।
  const [loadWarning, setLoadWarning] = useState<string | null>(null);

  // 📄 রিসিপ্ট মডালের স্টেট
  const [isReceiptOpen, setIsReceiptOpen] = useState(false);
  const [receiptData, setReceiptData] = useState<ReceiptData | null>(null);

  // ✅ এডিট, ডিলিট ও রিটার্ন স্টেট
  const [showEditModal, setShowEditModal] = useState(false);
  const [showReturnModal, setShowReturnModal] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [actionMsg, setActionMsg] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  const [editForm, setEditForm] = useState<{
    items: { id: string; productId: string; name: string; oldQty: number; qty: string; rate: string; stockQty: number }[];
    discount: string;
    deliveryCharge: string;
    paidAmount: string;
    note: string;
  }>({ items: [], discount: '0', deliveryCharge: '0', paidAmount: '0', note: '' });

  const [returnForm, setReturnForm] = useState({
    itemIndex: 0,
    quantity: '',
    amount: '',
    isDamaged: false,
    note: ''
  });

  const buildReceiptFromData = (mapped: any, partyData?: any, itemsList?: any[]): ReceiptData => {
    const items = (itemsList || mapped.items || []).map((i: any, idx: number) => ({
      id: String(i.id || idx),
      name: i.name || i.products?.name || 'পণ্য',
      category: i.category || i.products?.categories?.name || 'সাধারণ',
      companyName: i.companyName || i.products?.companies?.name || '',
      quantity: Number(i.qty ?? i.quantity ?? 0),
      unit: i.unit || i.products?.unit || 'পিস',
      unitPrice: Number(i.rate ?? 0),
      totalPrice: Number(i.total ?? (Number(i.qty ?? i.quantity ?? 0) * Number(i.rate ?? 0))),
    }));
    const totalQty = items.reduce((a: number, c: any) => a + c.quantity, 0);
    const totalBags = items.filter((i: any) => i.unit?.includes('বস্তা')).reduce((a: number, c: any) => a + c.quantity, 0);
    const subtotal = Number(mapped.amount) + Number(mapped.discount || 0);
    const paid = Number(mapped.paidAmount ?? mapped.amount ?? 0);

    return {
      type,
      invoiceNo: mapped.receiptNo,
      date: mapped.date,
      status: mapped.paymentStatus,
      shopName: activeBusiness?.name || 'আকন্দ হিসাবপাতি',
      shopAddress: (activeBusiness as any)?.address || '',
      shopPhone: (activeBusiness as any)?.phone || '',
      shopEmail: (activeBusiness as any)?.email || '',
      customerName: partyData?.name || mapped.partyName || 'সাধারণ',
      proprietor: partyData?.proprietor || 'N/A',
      customerPhone: partyData?.phone || 'N/A',
      customerAddress: partyData?.address || 'N/A',
      marketName: partyData?.market_name || 'N/A',
      officerName: user?.user_metadata?.name || user?.email || 'অফিসার',
      officerPhone: user?.user_metadata?.phone || 'N/A',
      officerEmail: user?.email || 'N/A',
      receiptTime: mapped.date,
      vehicleNo: mapped.vehicleNo || 'N/A',
      driverName: mapped.driverName || 'N/A',
      driverPhone: mapped.driverPhone || 'N/A',
      transportRent: Number(mapped.deliveryCharge) || 0,
      deliveryCharge: Number(mapped.deliveryCharge) || 0,
      items,
      totalBags,
      totalPieces: totalQty - totalBags,
      subtotal,
      discount: Number(mapped.discount) || 0,
      grandTotal: Number(mapped.amount),
      paidAmount: paid,
      dueAmount: Number(mapped.dueAmount ?? 0),
      paidInWords: numberToWordsBn(paid),
      note: mapped.note || ''
    };
  };

  const fetchDetails = async () => {
    if (!transactionId && !isDemoMode) {
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setLoadWarning(null);
    try {
      if (isDemoMode) {
        const demoData = {
          receiptNo: type === 'purchase' ? 'PUR-001' : 'INV-001',
          amount: type === 'purchase' ? 50000 : 5000,
          paidAmount: type === 'purchase' ? 50000 : 5000,
          dueAmount: 0,
          date: '17 November 2026 | 10:56 AM',
          paymentType: 'নগদ ক্যাশ (হাতে টাকা)',
          paymentStatus: 'পরিশোধিত',
          discount: 0,
          deliveryCharge: 0,
          partyId: null,
          partyName: type === 'purchase' ? 'নিউজা' : 'রহিম এন্টারপ্রাইজ',
          partyBalance: 0,
          note: 'ডেমো নোট',
          items: [
            { id: 'd1', productId: 'p1', name: type === 'purchase' ? 'স্টার্টার ফিড (৫০ কেজি)' : 'গ্রোয়ার ফিড', companyName: 'নিউজা', qty: 10, rate: type === 'purchase' ? 5000 : 500, unit: 'বস্তা', stockQty: 100, image_url: '' }
          ]
        };
        setData(demoData);
        setReceiptData(buildReceiptFromData(demoData));
      } else {
        const table = type === 'purchase' ? 'purchases' : 'sales';
        const itemsTable = type === 'purchase' ? 'purchase_items' : 'sale_items';
        const dateCol = type === 'purchase' ? 'purchase_date' : 'sale_date';

        // embed join নয় — supplier_id/company_id-তে FK না থাকায়
        // suppliers(*)/purchase_items(...) embed পুরো query ফেল করত,
        // বিস্তারিতে "কোনো তথ্য পাওয়া যায়নি" আসত। এখন plain row +
        // আলাদা items/products/পার্টি query, প্রতিটা নিজে fallbackসহ।
        const { data: dbData, error } = await supabase
          .from(table).select('*').eq('id', transactionId).single();
        if (error) throw error;

        if (dbData) {
          const isDepotTx = !!dbData.is_depot;
          const d = new Date(dbData[dateCol] || dbData.created_at);
          const formattedDate = `${formatDate(d)}, ${toBangla(d.getHours() % 12 || 12)}:${toBangla(String(d.getMinutes()).padStart(2, '0'))} ${d.getHours() < 12 ? 'পূর্বাহ্ণ' : 'অপরাহ্ণ'}`;
          const totalAmt = Number(dbData.total_amount ?? dbData.grand_total ?? 0);
          const paidAmt = Number(dbData.paid_amount ?? totalAmt);
          const dueAmt = Number(dbData.due_amount ?? Math.max(0, totalAmt - paidAmt));

          const fkCol = type === 'purchase' ? 'purchase_id' : 'sale_id';
          const [itemsRes, partyMaps] = await Promise.all([
            supabase.from(itemsTable).select('*').eq(fkCol, transactionId),
            fetchPartyNameMaps(activeBusiness?.id ? [activeBusiness.id] : []),
          ]);
          // নামের ম্যাপ শুধু ক্রয়ের পার্টি-নামে ব্যবহৃত হয় — বিক্রিতে
          // অপ্রাসঙ্গিক সতর্কতা দেখানো হয় না।
          if (type === 'purchase' && partyMaps.warning) setLoadWarning(partyMaps.warning);
          const rawItems = itemsRes.error ? [] : (itemsRes.data || []);
          const productIds = [...new Set(rawItems.map((i: any) => i.product_id).filter(Boolean))];
          const prodRes = productIds.length
            ? await supabase.from('products')
                .select('id, name, image_url, unit, stock_quantity, depot_stock_quantity, category_id, company_id')
                .in('id', productIds)
            : { data: [] as any[], error: null };
          const prodMap = new Map(((prodRes as any).data || []).map((r: any) => [String(r.id), r]));
          const compIds = [...new Set(((prodRes as any).data || []).map((r: any) => r.company_id).filter(Boolean))];
          const catIds = [...new Set(((prodRes as any).data || []).map((r: any) => r.category_id).filter(Boolean))];
          const [compRes, catRes] = await Promise.all([
            compIds.length ? supabase.from('companies').select('id, name').in('id', compIds) : Promise.resolve({ data: [] as any[] }),
            catIds.length ? supabase.from('categories').select('id, name').in('id', catIds) : Promise.resolve({ data: [] as any[] }),
          ]);
          const compNameMap = new Map(((compRes as any).data || []).map((r: any) => [String(r.id), r.name]));
          const catNameMap = new Map(((catRes as any).data || []).map((r: any) => [String(r.id), r.name]));

          // পার্টি: আইডি যে টেবিলেই থাকুক — supplier/company/customer
          // তিন জায়গাতেই খোঁজা হয়, নোটের কোম্পানি-মার্কারও ধরা হয়।
          let partyData: any = null;
          let partyKind = type === 'purchase' ? 'supplier' : 'customer';
          const marker = type === 'purchase' ? parseMarker(dbData.note) : null;
          const partyCandidates: { table: string; id: any; kind: string }[] = type === 'purchase'
            ? [
                { table: 'companies', id: dbData.company_id, kind: 'company' },
                { table: 'companies', id: marker?.id, kind: 'company' },
                { table: 'suppliers', id: dbData.supplier_id, kind: 'supplier' },
                { table: 'suppliers', id: dbData.company_id, kind: 'supplier' },
                { table: 'companies', id: dbData.supplier_id, kind: 'company' },
              ]
            : [
                { table: 'customers', id: dbData.customer_id, kind: 'customer' },
                { table: 'dealers', id: dbData.dealer_id, kind: 'dealer' },
              ];
          for (const cand of partyCandidates) {
            if (!cand.id) continue;
            const { data: row } = await supabase.from(cand.table).select('*').eq('id', cand.id).maybeSingle();
            if (row) { partyData = row; partyKind = cand.kind; break; }
          }
          const resolvedName = type === 'purchase'
            ? (partyData?.name || purchasePartyName(dbData, partyMaps, ''))
            : (partyData?.name || '');

          const mappedData = {
            receiptNo: dbData.receipt_no || dbData.challan_no || dbData.invoice_no || dbData.id.substring(0, 8).toUpperCase(),
            amount: totalAmt,
            paidAmount: paidAmt,
            dueAmount: dueAmt,
            date: formattedDate,
            paymentType: paymentMethodLabel(dbData.payment_method),
            paymentStatus: dueAmt <= 0 ? 'পরিশোধিত' : 'বাকি আছে',
            discount: Number(dbData.discount) || 0,
            deliveryCharge: Number(dbData.delivery_charge) || 0,
            partyId: type === 'purchase' ? dbData.supplier_id : dbData.customer_id,
            dealerId: dbData.dealer_id || null,
            companyId: dbData.company_id || marker?.id || null,
            partyKind,
            partyName: resolvedName || 'দেওয়া হয়নি',
            partyBalance: Number(partyData?.due_balance) || 0,
            vehicleNo: dbData.vehicle_no || 'N/A',
            driverName: dbData.driver_name || 'N/A',
            driverPhone: dbData.driver_phone || 'N/A',
            note: dbData.note || '',
            isDepot: isDepotTx,
            items: rawItems.map((i: any) => {
              const prod: any = prodMap.get(String(i.product_id)) || {};
              return {
                id: i.id,
                productId: i.product_id || prod.id || '',
                name: prod.name || i.name || 'পণ্য নেই',
                category: catNameMap.get(String(prod.category_id)) || '',
                companyName: compNameMap.get(String(prod.company_id)) || '',
                qty: Number(i.quantity),
                rate: Number(i.rate),
                unit: prod.unit || 'পিস',
                stockQty: Number(isDepotTx ? (prod.depot_stock_quantity ?? 0) : (prod.stock_quantity ?? 0)),
                image_url: prod.image_url || ''
              };
            })
          };
          setData(mappedData);
          setReceiptData(buildReceiptFromData(mappedData, partyData, mappedData.items));
        }
      }
    } catch (error) {
      console.error("Details fetch error:", error);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchDetails();
  }, [transactionId, type, isDemoMode, activeBusiness?.id, user]);

  const openEditModal = () => {
    if (!data) return;
    setEditForm({
      items: data.items.map((i: any) => ({
        id: i.id,
        productId: i.productId,
        name: i.name,
        oldQty: Number(i.qty),
        qty: String(i.qty),
        rate: String(i.rate),
        stockQty: Number(i.stockQty || 0),
      })),
      discount: String(data.discount || 0),
      deliveryCharge: String(data.deliveryCharge || 0),
      paidAmount: String(data.paidAmount ?? data.amount ?? 0),
      note: data.note || ''
    });
    setShowEditModal(true);
  };

  // ---- ধাপ ১: পার্টি নির্ধারণ (C-4/C-7) ----
  // ডিপো বিক্রি: dealer_id থাকলে তাই, নাহলে নোটের 'ডিলার: নাম' থেকে খোঁজা।
  // কোম্পানির মাল গ্রহণ: company_id বা নোটের কোম্পানি-মার্কার।
  // খুঁজে না পেলে/একাধিক মিললে নীরবে এগোনো নয় — স্পষ্ট এরর।
  const parseCompanyMarker = (note: string) => {
    const m = String(note || '').match(/\[কোম্পানি-হিসাব: id=([^;\]]+)(?:;name=([^;\]]*))?(?:;advance=(\d+);pawna=(\d+);excess=(\d+))?\]/);
    if (!m) return null;
    return {
      id: m[1], name: m[2] || '',
      advance: m[3] !== undefined ? Number(m[3]) : null,
      pawna: m[4] !== undefined ? Number(m[4]) : null,
      excess: m[5] !== undefined ? Number(m[5]) : null,
    };
  };

  const resolveParty = async (): Promise<{ table: string; id: string; kind: string; marker?: any } | null> => {
    if (type === 'sale' && data?.isDepot) {
      if (data.dealerId) return { table: 'dealers', id: data.dealerId, kind: 'dealer' };
      const m = String(data.note || '').match(/ডিলার:\s*([^|]+)/);
      const dealerName = m ? m[1].trim() : '';
      if (!dealerName) throw new Error('এই ডিপো বিক্রির ডিলার খুঁজে পাওয়া যাচ্ছে না (নোটে ডিলারের নাম নেই) — বাকি মেলানো ছাড়া এডিট/ডিলিট/রিটার্ন করা যাবে না।');
      if (!activeBusiness?.id) throw new Error('ব্যবসা লোড হয়নি।');
      const { data: rows, error } = await supabase.from('dealers').select('id, name')
        .eq('business_id', activeBusiness.id).eq('name', dealerName).is('deleted_at', null);
      if (error) throw error;
      if (!rows || rows.length === 0) throw new Error(`ডিলার "${dealerName}" খুঁজে পাওয়া যায়নি — বাকি মেলানো ছাড়া এগোনো যাবে না।`);
      if (rows.length > 1) throw new Error(`"${dealerName}" নামে একাধিক ডিলার আছে — কোনজনের বাকি বদলাবে তা নিশ্চিত নয় বলে আটকানো হলো।`);
      return { table: 'dealers', id: rows[0].id, kind: 'dealer' };
    }
    if (type === 'purchase') {
      const marker = parseCompanyMarker(data?.note || '');
      const companyId = data?.companyId || marker?.id;
      if (companyId) return { table: 'companies', id: companyId, kind: 'company', marker };
      if (data?.partyId) return { table: 'suppliers', id: data.partyId, kind: 'supplier' };
      return null;
    }
    if (data?.partyId) return { table: 'customers', id: data.partyId, kind: 'customer' };
    return null;
  };

  // তাজা ব্যালেন্স পড়ে সাইনসহ আপডেট (অগ্রিম মুছবে না — C-4/M-20)।
  const adjustPartyBalance = async (party: { table: string; id: string }, delta: number) => {
    if (delta === 0) return;
    const { data: row, error } = await supabase.from(party.table).select('due_balance').eq('id', party.id).single();
    if (error) throw error;
    const fresh = toSignedMoney((row as any)?.due_balance);
    const { error: updErr } = await supabase.from(party.table)
      .update({ due_balance: fresh + delta }).eq('id', party.id);
    if (updErr) throw updErr;
  };

  const insertAdjustmentLedger = async (party: { table: string; id: string; kind: string }, delta: number, notes: string) => {
    if (delta === 0 || !activeBusiness?.id) return;
    if (party.kind === 'dealer') {
      const { error } = await supabase.from('depot_dealer_ledger').insert([{
        business_id: activeBusiness.id, dealer_id: party.id, product_id: null,
        entry_type: 'adjustment', is_damaged: false, quantity: 0,
        total_amount: delta, paid_amount: 0, notes,
        entry_date: localDateStr(),
      }]);
      if (error) throw new Error('ডিলারের বাকি বদলেছে, কিন্তু লেজার এন্ট্রি লেখা যায়নি: ' + error.message);
    } else if (party.kind === 'company') {
      const { error } = await supabase.from('depot_company_ledger').insert([{
        business_id: activeBusiness.id, company_id: party.id, dealer_id: null, product_id: null,
        entry_type: 'adjustment', category: 'adjustment', quantity: 0,
        amount: delta, notes, entry_date: localDateStr(),
      }]);
      if (error) throw new Error('কোম্পানির বাকি বদলেছে, কিন্তু লেজার এন্ট্রি লেখা যায়নি: ' + error.message);
    }
  };

  const stockColumn = () => (data?.isDepot ? 'depot_stock_quantity' : 'stock_quantity');
  const freshStockOf = async (productId: string): Promise<number> => {
    const { data: row, error } = await supabase.from('products')
      .select(`id, ${stockColumn()}`).eq('id', productId).single();
    if (error) throw error;
    return Number((row as any)?.[stockColumn()] || 0);
  };
  const setStock = async (productId: string, value: number) => {
    const { error } = await supabase.from('products')
      .update({ [stockColumn()]: value }).eq('id', productId);
    if (error) throw error;
  };

  const handleSaveEdit = async () => {
    if (!data) return;
    // M-22: ভগ্নাংশ/ঋণাত্মক ইনপুট আটকানো।
    for (const i of editForm.items) {
      const qe = qtyInputError(i.qty); if (qe) return setActionMsg({ text: qe, type: 'error' });
      const re2 = moneyInputError(i.rate, 'দর'); if (re2) return setActionMsg({ text: re2, type: 'error' });
    }
    const paidErr = moneyInputError(editForm.paidAmount, 'জমা টাকা');
    if (paidErr) return setActionMsg({ text: paidErr, type: 'error' });
    setIsProcessing(true);
    try {
      const newSubtotal = toMoney(editForm.items.reduce((sum, i) => sum + (clampQty(i.qty) * toMoney(i.rate)), 0));
      const disc = clampDiscount(editForm.discount, newSubtotal);
      const deliv = toMoney(editForm.deliveryCharge);
      const paid = toMoney(editForm.paidAmount);
      // C-8: ডেলিভারি চার্জ বিলের বাইরে — এডিটেও যোগ হবে না।
      const newTotal = Math.max(0, newSubtotal - disc);
      const newDue = Math.max(0, newTotal - paid);
      const oldTotal = toMoney(data.amount);
      const oldPaid = toMoney(data.paidAmount);

      // ক্রয়ের নোটের কোম্পানি-মার্কার এডিটে হুবহু সংরক্ষিত থাকে —
      // মার্কার মুছে/বদলে গেলে পরের ডিলিট/রিটার্নে কোম্পানির হিসাব
      // মিলত না (advance/pawna/excess মার্কারেই থাকে)।
      const markerMatch = type === 'purchase'
        ? String(data.note || '').match(/\[কোম্পানি-হিসাব:[^\]]*\]/)
        : null;
      let finalNote = editForm.note;
      if (markerMatch) {
        finalNote = /\[কোম্পানি-হিসাব:[^\]]*\]/.test(finalNote)
          ? finalNote.replace(/\[কোম্পানি-হিসাব:[^\]]*\]/, markerMatch[0])
          : `${finalNote} ${markerMatch[0]}`.trim();
      }

      if (isDemoMode) {
        const updated = {
          ...data, amount: newTotal, paidAmount: paid, dueAmount: newDue,
          discount: disc, deliveryCharge: deliv,
          paymentStatus: newDue <= 0 ? 'পরিশোধিত' : 'বাকি আছে',
          note: finalNote,
          items: data.items.map((it: any, idx: number) => ({
            ...it,
            qty: Number(editForm.items[idx]?.qty) || 0,
            rate: Number(editForm.items[idx]?.rate) || 0,
          }))
        };
        setData(updated);
        setReceiptData(buildReceiptFromData(updated));
      } else {
        if (!activeBusiness?.id) throw new Error('ব্যবসা লোড হয়নি — এডিট করা যাবে না।');
        const table = type === 'purchase' ? 'purchases' : 'sales';
        const itemsTable = type === 'purchase' ? 'purchase_items' : 'sale_items';
        const party = await resolveParty();

        // স্টক যাচাই আগে (তাজা স্টক): বিক্রিতে পরিমাণ বাড়লে স্টক লাগবে,
        // ক্রয়ে পরিমাণ কমালে স্টকে ততটা থাকতে হবে।
        // একই পণ্যের একাধিক লাইন থাকলে পরিমাণের পার্থক্য আগে যোগ
        // করে তারপর একবারই স্টক আপডেট — লাইন ধরে আলাদা হিসাব করলে
        // প্রতিবার একই তাজা স্টক থেকে হিসাব হয়ে শেষ লাইনটাই টিকত।
        const diffByProduct = new Map<string, { diff: number; name: string }>();
        for (const it of editForm.items) {
          const qtyDiff = clampQty(it.qty) - it.oldQty;
          if (!it.productId || qtyDiff === 0) continue;
          const cur = diffByProduct.get(it.productId);
          diffByProduct.set(it.productId, { diff: (cur?.diff || 0) + qtyDiff, name: it.name });
        }
        const stockPlan: { productId: string; prev: number; next: number }[] = [];
        for (const [productId, { diff, name }] of diffByProduct) {
          if (diff === 0) continue;
          const fresh = await freshStockOf(productId);
          const next = type === 'sale' ? fresh - diff : fresh + diff;
          if (next < 0) throw new Error(`${name}: স্টকে আছে ${toBangla(fresh)}টি — এই এডিটে স্টক ঋণাত্মক হয়ে যেত, আটকানো হলো।`);
          stockPlan.push({ productId, prev: fresh, next });
        }
        for (const it of editForm.items) {
          const nQty = clampQty(it.qty);
          const nRate = toMoney(it.rate);
          if (it.id) {
            const { error: iErr } = await supabase.from(itemsTable)
              .update({ quantity: nQty, rate: nRate, total: nQty * nRate }).eq('id', it.id);
            if (iErr) throw iErr;
          }
        }
        for (const s of stockPlan) await setStock(s.productId, s.next);

        const { error: tErr } = await supabase.from(table).update({
          total_amount: newTotal, discount: disc, delivery_charge: deliv,
          paid_amount: paid, due_amount: newDue, note: finalNote
        }).eq('id', transactionId);
        if (tErr) throw tErr;

        // বাকির পার্থক্য সাইনসহ: বেশি জমা অগ্রিম হয়, অগ্রিম মুছে না।
        // কোম্পানির মালে paid সবসময় ০ ধরা হয় বলে শুধু মোটের পার্থক্য।
        const delta = party?.kind === 'company'
          ? newTotal - oldTotal
          : (newTotal - paid) - (oldTotal - oldPaid);
        if (party) {
          await adjustPartyBalance(party, delta);
          await insertAdjustmentLedger(party, delta,
            `লেনদেন এডিট সমন্বয় (${type === 'sale' ? 'বিক্রি' : 'ক্রয়'} ${data.receiptNo}): মোট ৳${oldTotal} → ৳${newTotal}, জমা ৳${oldPaid} → ৳${paid}`);
        }
        await fetchDetails();
      }
      setShowEditModal(false);
      setActionMsg({ text: 'তথ্য সফলভাবে আপডেট হয়েছে!', type: 'success' });
    } catch (err: any) {
      if (!isDemoMode) await fetchDetails();
      setActionMsg({ text: 'আপডেট করতে সমস্যা হয়েছে: ' + err.message + ' — কিছু অংশ সেভ হয়ে থাকতে পারে, তাজা তথ্য দেখানো হচ্ছে।', type: 'error' });
    } finally {
      setIsProcessing(false);
    }
  };

  const handleDeleteTransaction = async () => {
    if (!data) return;
    setIsProcessing(true);
    try {
      if (!isDemoMode && transactionId) {
        if (!activeBusiness?.id) throw new Error('ব্যবসা লোড হয়নি — ডিলিট করা যাবে না।');
        const table = type === 'purchase' ? 'purchases' : 'sales';
        const party = await resolveParty();

        // স্টক ফেরত/বাদ — তাজা স্টকে, ঋণাত্মক হতে দিলে আটকানো।
        // একই পণ্যের একাধিক লাইন: মোট পরিমাণ যোগ করে একবারই স্টক
        // সমন্বয় (লাইন ধরে করলে শেষ লাইনের হিসাবই টিকত)।
        const qtyByProduct = new Map<string, { qty: number; name: string }>();
        for (const it of data.items) {
          if (!it.productId || Number(it.qty) <= 0) continue;
          const cur = qtyByProduct.get(it.productId);
          qtyByProduct.set(it.productId, { qty: (cur?.qty || 0) + Number(it.qty), name: it.name });
        }
        const stockPlan: { productId: string; next: number }[] = [];
        for (const [productId, { qty, name }] of qtyByProduct) {
          const fresh = await freshStockOf(productId);
          const next = type === 'sale' ? fresh + qty : fresh - qty;
          if (next < 0) throw new Error(`${name}: স্টকে আছে ${toBangla(fresh)}টি — ক্রয় ডিলিট করলে স্টক ঋণাত্মক হয়ে যেত, আটকানো হলো।`);
          stockPlan.push({ productId, next });
        }
        for (const s of stockPlan) await setStock(s.productId, s.next);

        // বাকির পুরো অবদান উল্টে দেওয়া (সাইনসহ — পরিশোধিত বিক্রি
        // ডিলিট হলে অগ্রিম/ফেরত ব্যালেন্স তৈরি হয়, মুছে যায় না)।
        if (party) {
          let delta: number;
          if (party.kind === 'company') {
            const marker = party.marker;
            delta = marker && marker.advance !== null
              ? -(marker.advance + (marker.excess || 0))
              : -toMoney(data.amount);
            await adjustPartyBalance(party, delta);
            if (marker?.pawna) {
              const { error } = await supabase.from('depot_company_ledger').insert([{
                business_id: activeBusiness.id, company_id: party.id, dealer_id: null, product_id: null,
                entry_type: 'goods_receipt', category: 'goods_receipt', quantity: 0,
                amount: -marker.pawna,
                notes: `মাল গ্রহণ ডিলিট — পাওনা সমন্বয় ফেরত (ক্রয় ${data.receiptNo})`,
                entry_date: localDateStr(),
              }]);
              if (error) throw new Error('কোম্পানির বাকি ফেরত হয়েছে, কিন্তু পাওনা সমন্বয়ের লেজার লেখা যায়নি: ' + error.message);
            }
          } else {
            delta = -(toMoney(data.amount) - toMoney(data.paidAmount));
            await adjustPartyBalance(party, delta);
          }
          await insertAdjustmentLedger(party, delta,
            `লেনদেন ডিলিট সমন্বয় (${type === 'sale' ? 'বিক্রি' : 'ক্রয়'} ${data.receiptNo}): মোট ৳${toMoney(data.amount)}, জমা ৳${toMoney(data.paidAmount)}`);
        }

        const { error } = await supabase.from(table)
          .update({ deleted_at: new Date().toISOString() }).eq('id', transactionId);
        if (error) throw error;
      }
      setShowDeleteModal(false);
      onBack();
    } catch (err: any) {
      if (!isDemoMode) await fetchDetails();
      setActionMsg({ text: 'ডিলিট করতে সমস্যা হয়েছে: ' + err.message + ' — কিছু অংশ বদলে থাকতে পারে, তাজা তথ্য দেখানো হচ্ছে।', type: 'error' });
      setIsProcessing(false);
    }
  };

  const openReturnModal = () => {
    if (!data || !data.items.length) return;
    const first = data.items[0];
    setReturnForm({
      itemIndex: 0,
      quantity: '1',
      amount: String(first.rate || 0),
      isDamaged: false,
      note: ''
    });
    setShowReturnModal(true);
  };

  const handleSaveReturn = async () => {
    if (!data) return;
    const item = data.items[returnForm.itemIndex];
    const qe = qtyInputError(returnForm.quantity);
    if (qe) return setActionMsg({ text: qe, type: 'error' });
    const retQty = clampQty(returnForm.quantity);
    // ফেরতের অঙ্ক পরিমাণ × রেটে বাঁধা (M-18 ধাঁচে)।
    const maxAmt = toMoney(retQty * Number(item?.rate || 0));
    const retAmt = toMoney(returnForm.amount);
    if (!item || retQty <= 0 || retQty > Number(item.qty) || retAmt <= 0) {
      setActionMsg({ text: 'সঠিক রিটার্ন পরিমাণ ও টাকা দিন', type: 'error' });
      return;
    }
    if (retAmt > maxAmt) {
      setActionMsg({ text: `ফেরতের টাকা পরিমাণ × দরের (৳${toBangla(maxAmt)}) বেশি হতে পারবে না`, type: 'error' });
      return;
    }

    setIsProcessing(true);
    try {
      const returnLog = `[রিটার্ন: ${item.name} × ${retQty} = ৳${retAmt}${returnForm.isDamaged ? ' (ড্যামেজ)' : ''}${returnForm.note ? ` - ${returnForm.note}` : ''}]`;
      const updatedNote = [data.note, returnLog].filter(Boolean).join(' ');
      const newTotal = Math.max(0, Number(data.amount) - retAmt);
      const newDue = Math.max(0, Number(data.dueAmount || 0) - retAmt);

      if (isDemoMode) {
        const updatedItems = data.items.map((it: any, idx: number) => idx === returnForm.itemIndex ? { ...it, qty: Math.max(0, Number(it.qty) - retQty) } : it);
        const updated = { ...data, amount: newTotal, dueAmount: newDue, note: updatedNote, items: updatedItems };
        setData(updated);
        setReceiptData(buildReceiptFromData(updated));
      } else {
        if (!activeBusiness?.id) throw new Error('ব্যবসা লোড হয়নি — রিটার্ন করা যাবে না।');
        const table = type === 'purchase' ? 'purchases' : 'sales';
        const itemsTable = type === 'purchase' ? 'purchase_items' : 'sale_items';
        const party = await resolveParty();

        if (!returnForm.isDamaged && item.productId) {
          // রিটার্ন একটি লাইন থেকে হলেও স্টক সমন্বয় পণ্যপ্রতি একবারই
          // মোট ফেরত পরিমাণে — একই পণ্যের অন্য লাইনগুলো আবার গোনা নয়।
          const fresh = await freshStockOf(item.productId);
          const next = type === 'sale' ? fresh + retQty : fresh - retQty;
          if (next < 0) throw new Error(`${item.name}: স্টকে আছে ${toBangla(fresh)}টি — রিটার্নে স্টক ঋণাত্মক হয়ে যেত, আটকানো হলো।`);
          await setStock(item.productId, next);
        }
        const remainQty = Math.max(0, Number(item.qty) - retQty);
        if (item.id) {
          const { error: iErr } = await supabase.from(itemsTable)
            .update({ quantity: remainQty, total: remainQty * Number(item.rate) }).eq('id', item.id);
          if (iErr) throw iErr;
        }
        const { error: tErr } = await supabase.from(table).update({
          total_amount: newTotal, due_amount: newDue, note: updatedNote
        }).eq('id', transactionId);
        if (tErr) throw tErr;

        // পার্টির বাকি সাইনসহ কমে — পরিশোধিত মাল ফেরত দিলে অগ্রিম হয়।
        if (party) {
          await adjustPartyBalance(party, -retAmt);
          await insertAdjustmentLedger(party, -retAmt,
            `রিটার্ন সমন্বয় (${type === 'sale' ? 'বিক্রি' : 'ক্রয়'} ${data.receiptNo}): ${item.name} × ${retQty} = ৳${retAmt}${returnForm.isDamaged ? ' (ড্যামেজ)' : ''}`);
        }
        await fetchDetails();
      }
      setShowReturnModal(false);
      setActionMsg({ text: `${type === 'purchase' ? 'ক্রয়' : 'বিক্রি'} রিটার্ন সফলভাবে সম্পন্ন হয়েছে!`, type: 'success' });
    } catch (err: any) {
      if (!isDemoMode) await fetchDetails();
      setActionMsg({ text: 'রিটার্ন করতে সমস্যা হয়েছে: ' + err.message + ' — কিছু অংশ সেভ হয়ে থাকতে পারে, তাজা তথ্য দেখানো হচ্ছে।', type: 'error' });
    } finally {
      setIsProcessing(false);
    }
  };

  if (isLoading) {
    return (
      <div className="h-[100dvh] bg-da-depotBg flex items-center justify-center">
        <Loader2 className="animate-spin text-da-depotBlue" size={40} />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="h-[100dvh] bg-da-depotBg flex flex-col items-center justify-center">
        <p className="text-gray-500 font-bold mb-4">কোনো তথ্য পাওয়া যায়নি</p>
        <button onClick={onBack} className="bg-da-depotBlue text-white px-4 py-2 rounded-lg font-bold">ফিরে যান</button>
      </div>
    );
  }

  return (
    <div className="h-[100dvh] bg-da-depotBg text-da-textDark font-serif flex flex-col overflow-hidden w-full relative">
      
      <PageHeader title={type === 'purchase' ? 'ক্রয়ের বিবরণ' : 'বিক্রির বিবরণ'} onBack={onBack} />

      <main className="flex-1 overflow-y-auto p-2.5 flex flex-col gap-2.5 pb-6">
        {actionMsg && (
          <div className={`p-2.5 rounded-xl text-xs font-bold flex items-center justify-between ${actionMsg.type === 'success' ? 'bg-green-100 text-green-800 border border-green-200' : 'bg-red-100 text-red-700 border border-red-200'}`}>
            <span className="flex items-center gap-1.5"><CheckCircle2 size={15}/> {actionMsg.text}</span>
            <button onClick={() => setActionMsg(null)}><X size={14}/></button>
          </div>
        )}
        {loadWarning && (
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-2.5 shrink-0">
            <p className="text-[11px] font-bold text-amber-800">{loadWarning}</p>
          </div>
        )}

        <div className="bg-gray-100 border border-gray-200 rounded-xl p-3 flex justify-between items-start shadow-sm">
          <div>
            <h3 className="font-bold text-sm text-gray-800">{data.receiptNo}</h3>
            <p className="text-[11px] text-gray-600 mt-0.5">মূল্য পরিশোধ পদ্ধতি: {data.paymentType}</p>
            <p className="text-[11px] text-gray-500 mt-1">{toBangla(data.date)}</p>
          </div>
          <div className="flex flex-col items-end">
            <span className="font-black text-lg">{toBangla(data.amount)} ৳</span>
            <div className="w-8 h-8 bg-gray-200 rounded-md flex items-center justify-center mt-2">
              <ImageIcon size={16} className="text-gray-500" />
            </div>
          </div>
        </div>

        <div className="bg-gray-100 border border-gray-200 rounded-xl p-3 flex justify-between items-center shadow-sm">
          <span className="text-sm text-gray-600 font-medium">
            {type === 'purchase' ? (data.partyKind === 'company' ? 'কোম্পানি:' : 'সাপ্লায়ার:') : 'কাস্টমার:'} {data.partyName}
          </span>
          <button className="text-da-depotBlue"><UserPlus size={20} /></button>
        </div>

        <div className="bg-gray-100 border border-gray-200 rounded-xl p-3 shadow-sm">
          <h3 className="font-bold text-sm text-gray-800 mb-2">{type === 'purchase' ? 'ক্রয় করা' : 'বিক্রি করা'} পণ্যের লিস্ট</h3>
          
          {data.items.map((item: any, idx: number) => (
            <div key={idx} className="bg-white rounded-lg p-2 flex items-center justify-between border border-gray-200 mb-2 last:mb-0">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 bg-gray-100 rounded flex items-center justify-center overflow-hidden border border-gray-200">
                  {item.image_url ? (
                    <img src={item.image_url} alt={item.name} className="w-full h-full object-cover" />
                  ) : (
                    <ImageIcon size={14} className="text-gray-400" />
                  )}
                </div>
                <div>
                  <span className="font-bold text-sm block leading-tight">{item.name}</span>
                  {item.companyName && <span className="text-[11px] font-bold text-da-depotBlue">{item.companyName}</span>}
                </div>
              </div>
              <div className="flex items-center gap-4 text-sm font-bold">
                <span className="text-gray-500">X{toBangla(item.qty)}</span>
                <span>{toBangla(item.rate)} ৳</span>
              </div>
            </div>
          ))}

          <div className="flex gap-2 mt-3">
            <button onClick={openEditModal} className="flex-1 bg-da-depotBlue text-white font-bold py-2 rounded-lg text-sm shadow-sm flex items-center justify-center gap-1.5 active:scale-95 transition"><Edit3 size={15}/> এডিট করুন</button>
            <button onClick={openReturnModal} className="flex-1 bg-amber-600 text-white font-bold py-2 rounded-lg text-sm shadow-sm flex items-center justify-center gap-1.5 active:scale-95 transition"><RotateCcw size={15}/> {type === 'purchase' ? 'ক্রয় রিটার্ন' : 'বিক্রি রিটার্ন'}</button>
          </div>
        </div>

        <div className="bg-white rounded-xl p-3 shadow-sm border border-gray-100 flex flex-col gap-2 text-sm">
          <div className="flex justify-between text-gray-600">
            <span>মোট</span>
            <span>{toBangla(data.amount)} ৳</span>
          </div>
          <div className="flex justify-between text-gray-600">
            <span>ডেলিভারি চার্জ</span>
            <span>{toBangla(data.deliveryCharge)} ৳</span>
          </div>
          <div className="flex justify-between text-gray-600">
            <span>ডিসকাউন্ট</span>
            <span>{toBangla(data.discount)} ৳</span>
          </div>
          <hr className="my-1 border-gray-200" />
          <div className="flex justify-between font-black text-base text-gray-800">
            <span>সর্বমোট</span>
            <span>{toBangla(data.amount)} ৳</span>
          </div>
          <div className="flex justify-between font-bold text-sm">
            <span>পেমেন্ট অবস্থা</span>
            <span className={data.paymentStatus === 'পরিশোধিত' ? 'text-green-600' : 'text-red-500'}>{data.paymentStatus}</span>
          </div>
        </div>

        <div className="bg-white rounded-xl p-3 shadow-sm border border-gray-100 flex justify-between items-center">
          <span className="font-bold text-sm text-gray-800">{type === 'purchase' ? (data.partyKind === 'company' ? 'কোম্পানি' : 'সাপ্লায়ার') : 'কাস্টমার'} ব্যালেন্স</span>
          <div className="flex items-center gap-2 text-da-depotBlue font-bold">
            <span>{toBangla(data.partyBalance)}</span>
            <ArrowUpRight size={18} />
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-3 gap-2 mt-1">
          {/* ✅ প্রিন্ট বাটনে ক্লিক করলে মডাল ওপেন হবে */}
          <button 
            onClick={() => setIsReceiptOpen(true)}
            className="bg-gray-100 border border-gray-200 rounded-xl p-3 flex items-center justify-center gap-2 shadow-sm active:scale-95 transition hover:bg-gray-100"
          >
            <Printer size={20} className="text-gray-700" />
            <span className="font-bold text-xs text-gray-700">রিসিপ্ট প্রিন্ট করুন</span>
          </button>
          
          {/* ✅ শেয়ার বাটনে ক্লিক করলেও একই মডাল ওপেন হবে, যেখানে শেয়ার অপশন আছে */}
          <button 
            onClick={() => setIsReceiptOpen(true)}
            className="bg-gray-100 border border-gray-200 rounded-xl p-3 flex items-center justify-center gap-2 shadow-sm active:scale-95 transition hover:bg-gray-100"
          >
            <Share2 size={20} className="text-gray-700" />
            <span className="font-bold text-xs text-gray-700">রিসিপ্ট শেয়ার</span>
          </button>
        </div>

        {data.note && (
          <div className="bg-white border border-gray-300 rounded-xl p-2.5 shadow-sm mt-1">
            <label className="text-[11px] text-gray-500 font-bold mb-1 block">নোট</label>
            <p className="text-sm">{data.note}</p>
          </div>
        )}

      </main>

      {/* ✅ ৪. গ্লোবাল রিসিপ্ট মডাল (দেখা, প্রিন্ট, PDF ও শেয়ার) */}
      <ReceiptModal 
        isOpen={isReceiptOpen} 
        onClose={() => setIsReceiptOpen(false)} 
        onCancel={() => setIsReceiptOpen(false)}
        onFinalize={() => setIsReceiptOpen(false)} 
        isSaving={false}
        previewOnly={true}
        data={receiptData} 
      />

      {/* ================= এডিট মডাল ================= */}
      {showEditModal && (
        <div className="fixed inset-0 bg-black/60 z-[130] flex items-end sm:items-center justify-center backdrop-blur-sm">
          <div className="bg-white w-full sm:max-w-md lg:max-w-2xl sm:rounded-2xl rounded-t-2xl overflow-hidden flex flex-col max-h-[90dvh] shadow-2xl">
            <div className="bg-da-depotBlue p-3 text-white flex justify-between items-center shrink-0">
              <h2 className="font-bold text-sm flex items-center gap-2"><Edit3 size={16}/> পুরো তথ্য এডিট করুন</h2>
              <button onClick={() => setShowEditModal(false)} className="p-1 bg-white/20 rounded-full"><X size={16}/></button>
            </div>
            <div className="p-4 overflow-y-auto flex flex-col gap-3">
              {editForm.items.map((it, idx) => (
                <div key={idx} className="bg-gray-50 p-2.5 rounded-xl border border-gray-200 flex flex-col gap-2">
                  <p className="font-bold text-xs text-gray-800">{it.name}</p>
                  <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                    <div>
                      <label className="text-[11px] font-bold text-gray-500">পরিমাণ</label>
                      <input type="number" value={it.qty} onChange={e => setEditForm({ ...editForm, items: editForm.items.map((x, i) => i === idx ? { ...x, qty: e.target.value } : x) })} className="w-full border rounded-lg p-1.5 text-sm font-bold bg-white" />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-gray-500">দর (৳)</label>
                      <input type="number" value={it.rate} onChange={e => setEditForm({ ...editForm, items: editForm.items.map((x, i) => i === idx ? { ...x, rate: e.target.value } : x) })} className="w-full border rounded-lg p-1.5 text-sm font-bold bg-white" />
                    </div>
                  </div>
                </div>
              ))}
              <div className="grid grid-cols-3 lg:grid-cols-5 gap-2">
                <div><label className="text-[11px] font-bold text-gray-500">ডিসকাউন্ট</label><input type="number" value={editForm.discount} onChange={e => setEditForm({...editForm, discount: e.target.value})} className="w-full border rounded-lg p-2 text-sm" /></div>
                <div><label className="text-[11px] font-bold text-gray-500">ডেলিভারি/ভাড়া</label><input type="number" value={editForm.deliveryCharge} onChange={e => setEditForm({...editForm, deliveryCharge: e.target.value})} className="w-full border rounded-lg p-2 text-sm" /></div>
                <div><label className="text-[11px] font-bold text-gray-500">নগদ জমা</label><input type="number" value={editForm.paidAmount} onChange={e => setEditForm({...editForm, paidAmount: e.target.value})} className="w-full border rounded-lg p-2 text-sm font-bold text-green-700" /></div>
              </div>
              <div>
                <label className="text-[11px] font-bold text-gray-500">নোট</label>
                <input type="text" value={editForm.note} onChange={e => setEditForm({...editForm, note: e.target.value})} className="w-full border rounded-lg p-2 text-sm" />
              </div>
            </div>
            <div className="p-3 border-t bg-gray-50 flex gap-2 shrink-0">
              <button onClick={() => setShowDeleteModal(true)} disabled={isProcessing} className="flex items-center justify-center gap-1 border border-red-200 text-red-600 bg-red-50 px-3 py-2.5 rounded-xl font-bold active:scale-95 transition"><Trash2 size={14} /> ডিলিট</button>
              <button onClick={() => setShowEditModal(false)} className="flex-1 bg-white border py-2.5 rounded-xl font-bold text-sm">বাতিল</button>
              <button onClick={handleSaveEdit} disabled={isProcessing} className="flex-1 bg-da-depotBlue text-white py-2.5 rounded-xl font-bold text-sm flex justify-center items-center">{isProcessing ? <Loader2 size={16} className="animate-spin"/> : 'আপডেট সেভ করুন'}</button>
            </div>
          </div>
        </div>
      )}

      {/* ================= রিটার্ন মডাল ================= */}
      {showReturnModal && (
        <div className="fixed inset-0 bg-black/60 z-[130] flex items-end sm:items-center justify-center backdrop-blur-sm">
          <div className="bg-white w-full sm:max-w-md lg:max-w-2xl sm:rounded-2xl rounded-t-2xl overflow-hidden flex flex-col max-h-[90dvh] shadow-2xl">
            <div className="bg-amber-600 p-3 text-white flex justify-between items-center shrink-0">
              <h2 className="font-bold text-sm flex items-center gap-2"><RotateCcw size={16}/> {type === 'purchase' ? 'ক্রয় রিটার্ন' : 'বিক্রি রিটার্ন'}</h2>
              <button onClick={() => setShowReturnModal(false)} className="p-1 bg-white/20 rounded-full"><X size={16}/></button>
            </div>
            <div className="p-4 flex flex-col gap-3">
              <div>
                <label className="text-[11px] font-bold text-gray-600 mb-1 block">কোন পণ্যটি রিটার্ন হচ্ছে?</label>
                <select
                  value={returnForm.itemIndex}
                  onChange={e => {
                    const idx = Number(e.target.value);
                    const it = data.items[idx];
                    setReturnForm({ ...returnForm, itemIndex: idx, amount: String((Number(returnForm.quantity) || 1) * Number(it?.rate || 0)) });
                  }}
                  className="w-full border rounded-lg p-2 text-sm bg-white"
                >
                  {data.items.map((it: any, idx: number) => (
                    <option key={idx} value={idx}>{it.name} (আছে: {toBangla(it.qty)})</option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                <div>
                  <label className="text-[11px] font-bold text-gray-600 mb-1 block">রিটার্ন পরিমাণ</label>
                  <input
                    type="number"
                    value={returnForm.quantity}
                    onChange={e => {
                      const q = e.target.value;
                      const rate = Number(data.items[returnForm.itemIndex]?.rate || 0);
                      setReturnForm({ ...returnForm, quantity: q, amount: String((Number(q) || 0) * rate) });
                    }}
                    className="w-full border rounded-lg p-2 text-sm font-bold"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-gray-600 mb-1 block">রিটার্ন টাকা (৳)</label>
                  <input type="number" value={returnForm.amount} onChange={e => setReturnForm({...returnForm, amount: e.target.value})} className="w-full border rounded-lg p-2 text-sm font-bold" />
                </div>
              </div>
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                <button type="button" onClick={() => setReturnForm({...returnForm, isDamaged: false})} className={`py-2 rounded-lg text-xs font-bold border ${!returnForm.isDamaged ? 'bg-da-depotBlue text-white border-da-depotBlue' : 'bg-white text-gray-600'}`}>ভালো মাল (স্টকে সমন্বয়)</button>
                <button type="button" onClick={() => setReturnForm({...returnForm, isDamaged: true})} className={`py-2 rounded-lg text-xs font-bold border ${returnForm.isDamaged ? 'bg-red-600 text-white border-red-600' : 'bg-white text-gray-600'}`}>ড্যামেজ মাল</button>
              </div>
              <div>
                <label className="text-[11px] font-bold text-gray-600 mb-1 block">রিটার্নের কারণ / নোট</label>
                <input type="text" value={returnForm.note} onChange={e => setReturnForm({...returnForm, note: e.target.value})} placeholder="কারণ লিখুন..." className="w-full border rounded-lg p-2 text-sm" />
              </div>
            </div>
            <div className="p-3 border-t bg-gray-50 flex gap-2 shrink-0">
              <button onClick={() => setShowReturnModal(false)} className="flex-1 bg-white border py-2.5 rounded-xl font-bold text-sm">বাতিল</button>
              <button onClick={handleSaveReturn} disabled={isProcessing} className="flex-1 bg-amber-600 text-white py-2.5 rounded-xl font-bold text-sm flex justify-center items-center">{isProcessing ? <Loader2 size={16} className="animate-spin"/> : 'রিটার্ন সেভ করুন'}</button>
            </div>
          </div>
        </div>
      )}

      {/* ================= ডিলিট কনফার্মেশন মডাল ================= */}
      {showDeleteModal && (
        <div className="fixed inset-0 bg-black/60 z-[130] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-2xl w-full max-w-xs overflow-hidden shadow-2xl">
            <div className="p-5 text-center">
              <div className="w-12 h-12 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-3"><AlertTriangle size={24} className="text-red-600"/></div>
              <h3 className="font-bold text-base text-gray-800">লেনদেনটি ডিলিট করবেন?</h3>
              <InfoTip text="ডিলিট করলে এই চালানের স্টক ও বাকি ব্যালান্স পূর্বের অবস্থায় ফিরে যাবে।" />
            </div>
            <div className="p-3 border-t bg-gray-50 flex gap-2">
              <button onClick={() => setShowDeleteModal(false)} disabled={isProcessing} className="flex-1 bg-white border py-2 rounded-xl font-bold text-sm">বাতিল</button>
              <button onClick={handleDeleteTransaction} disabled={isProcessing} className="flex-1 bg-red-600 text-white py-2 rounded-xl font-bold text-sm flex justify-center items-center">{isProcessing ? <Loader2 size={16} className="animate-spin"/> : 'হ্যাঁ, ডিলিট করুন'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}