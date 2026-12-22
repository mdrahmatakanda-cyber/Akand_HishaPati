import { useState, useEffect, useMemo, useRef } from 'react';
import { 
  ArrowLeft, Search, Clock, 
  X, ScanBarcode, Tag, Building2, Package, Loader2, List, Truck, ReceiptText, Plus, Edit2, Printer, Share2, Download, ShieldCheck, Percent, AlignLeft, AlertCircle, Trash2
} from 'lucide-react';
// html5-qrcode ভারী লাইব্রেরি — শুধু type import (runtime-এ আসে না);
// আসল লোড স্ক্যানার খোলার সময় dynamic import-এ (নিচের effect)।
import type { Html5Qrcode } from 'html5-qrcode';
import { toBangla, qtyInputError, moneyInputError, formatMoney, stockValueOf, hasNegativeStock, friendlyErrorMessage, formatDate , labelBn } from '../../lib/utils';
import { useAppContext } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';
import { fetchProductListData, queryWithFallbacks, fetchPartyNameMaps, purchasePartyName } from '../../lib/db';
import { demoProducts, demoDepotStockHistory, demoForMode, demoUpsertProduct, demoDeleteProduct } from '../../lib/demoData';
import { dealerNameFromSaleNote } from './DepotSalesKhataPage';
import { showAppToast } from '../../components/PremiumToast';
import { Pagination, EmptyState, usePagination } from '../../components/ListHelpers';
import { ModeBadge, InfoTip } from '../../components/ui';

interface Props {
  onBack: () => void;
  onNavigate: (screen: string) => void;
}

type ViewMode = 'list' | 'category' | 'company';

export default function DepotStockPage({ onBack, onNavigate }: Props) {
  const { isDemoMode } = useAppContext();
  const { activeBusiness } = useAuth();
  // ধাপ ২: প্রোডাক্ট/ক্যাটাগরি/কোম্পানি কমন — মালিকের সব ব্যবসা।
  const allBizIds = activeBusiness?.id ? [activeBusiness.id] : []; // fix16: শপ/ডিপো সম্পূর্ণ আলাদা — শুধু সক্রিয় ব্যবসা

  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [selectedGroup, setSelectedGroup] = useState<string | null>(null);
  
  const [products, setProducts] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [companies, setCompanies] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [historyWarning, setHistoryWarning] = useState<string | null>(null);
  
  const [isSaving, setIsSaving] = useState(false);

  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [scannerError, setScannerError] = useState('');

  const [selectedProductDetails, setSelectedProductDetails] = useState<any>(null);
  const [editForm, setEditForm] = useState<any>(null);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [historyData, setHistoryData] = useState<any[]>([]);
  const [selectedHistoryItem, setSelectedHistoryItem] = useState<any>(null);
  
  const historyPrintRef = useRef<HTMLDivElement>(null);


  const showToast = showAppToast; // ধাপ ৫: global toast একটাই

  const fetchData = async () => {
    setIsLoading(true);
    setLoadError(null);
    setHistoryWarning(null);
    try {
      if (isDemoMode) {
        setProducts(demoForMode(demoProducts, true).map(p => ({
          ...p,
          category: p.category,
          company: p.company,
          depot_stock_quantity: p.stock,
          purchase_price: p.purchasePrice,
          sale_price: p.salePrice,
          image_url: p.image_url || '',
          unit: 'বস্তা',
          wholesale_price: p.salePrice - 50,
          dealer_price: p.salePrice - 100,
          low_stock_alert: 10,
          warranty: '—',
          discount: 0,
          is_vat: false,
          description: 'উন্নতমানের গ্রোয়ার ফিড।'
        })));
        setHistoryData(demoDepotStockHistory || []);
        setCategories(Array.from(new Set(demoForMode(demoProducts, true).map(p => p.category))).map(c => ({ id: c, name: c })));
        setCompanies(Array.from(new Set(demoForMode(demoProducts, true).map(p => p.company))).map(c => ({ id: c, name: c })));
        setIsLoading(false);
        return;
      }
      if (!activeBusiness?.id) { setIsLoading(false); return; }
      const bizId = activeBusiness.id;

      // স্টক তালিকা আর ইতিহাস সমান্তরাল — আগে ইতিহাসের query ব্যর্থ
      // হলে (বা ধীর হলে) তালিকা আটকে থাকত/এরর দেখাত, অথচ মোট আসত।
      // এখন তালিকা এলেই দেখায়; ইতিহাস ব্যর্থ হলে শুধু সতর্কবার্তা।
      const historyPromise = (async () => {
        const [purPart, salePart, trnPart, supRes, custRes, bizRes] = await Promise.all([
          queryWithFallbacks<any[]>([
            // কোম্পানির মাল-গ্রহণে supplier_id থাকে না — companies
            // join ছাড়া ইতিহাসে শুধু "সাপ্লায়ার" দেখাত (fix round 6)।
            () => supabase.from('purchases').select('id, supplier_id, company_id, total_amount, challan_no, purchase_date, note')
              .eq('business_id', bizId).eq('is_depot', true).is('deleted_at', null)
              .order('purchase_date', { ascending: false }).limit(50),
            () => supabase.from('purchases').select('id, supplier_id, total_amount, challan_no, purchase_date, note')
              .eq('business_id', bizId).eq('is_depot', true).is('deleted_at', null)
              .order('purchase_date', { ascending: false }).limit(50),
            () => supabase.from('purchases').select('id, supplier_id, total_amount, challan_no, purchase_date, note')
              .eq('business_id', bizId).order('purchase_date', { ascending: false }).limit(50),
          ]).then(r => ({ value: r.data })).catch((error: any) => ({ error })),
          queryWithFallbacks<any[]>([
            () => supabase.from('sales').select('id, customer_id, total_amount, receipt_no, sale_date, note')
              .eq('business_id', bizId).eq('is_depot', true).is('deleted_at', null)
              .order('sale_date', { ascending: false }).limit(50),
            () => supabase.from('sales').select('id, customer_id, total_amount, receipt_no, sale_date, note')
              .eq('business_id', bizId).order('sale_date', { ascending: false }).limit(50),
          ]).then(r => ({ value: r.data })).catch((error: any) => ({ error })),
          // to_depot_id কলাম না থাকলে সরল রূপ (আগে এরর নীরবে গিলে ফেলা হতো)।
          queryWithFallbacks<any[]>([
            () => supabase.from('depot_transfers').select('id, from_depot_id, destination_depot_id, to_depot_id, total_amount, created_at, deleted_at')
              .or(`from_depot_id.eq.${bizId},destination_depot_id.eq.${bizId}`)
              .order('created_at', { ascending: false }).limit(50),
            () => supabase.from('depot_transfers').select('id, from_depot_id, destination_depot_id, total_amount, created_at, deleted_at')
              .or(`from_depot_id.eq.${bizId},destination_depot_id.eq.${bizId}`)
              .order('created_at', { ascending: false }).limit(50),
            // destination_depot_id কলাম না থাকলে (SQL 09-এর আগে) to_depot_id দিয়ে,
            // তাও না থাকলে শুধু এই ডিপো থেকে পাঠানো ট্রান্সফার — ইতিহাস ভাঙবে না।
            () => supabase.from('depot_transfers').select('id, from_depot_id, to_depot_id, total_amount, created_at, deleted_at')
              .or(`from_depot_id.eq.${bizId},to_depot_id.eq.${bizId}`)
              .order('created_at', { ascending: false }).limit(50),
            () => supabase.from('depot_transfers').select('*')
              .eq('from_depot_id', bizId).limit(50),
          ]).then(r => ({ value: r.data })).catch((error: any) => ({ error })),
          fetchPartyNameMaps(allBizIds.length ? allBizIds : [bizId]),
          supabase.from('customers').select('id, name').eq('business_id', bizId),
          supabase.from('businesses').select('id, name').in('id', allBizIds.length ? allBizIds : [bizId]),
        ]);

        const failed = [purPart, salePart, trnPart].filter((x: any) => x.error) as any[];
        // ধাপ E — পার্টির নামের query ব্যর্থ হলে (fetchPartyNameMaps
        // warning) ইতিহাসের সতর্কবার্তায় যোগ হয়, নীরবে গেলা নয়।
        const historyWarnings = [
          ...(failed.length ? ['স্টক ইতিহাসের কিছু অংশ লোড হয়নি — ' + friendlyErrorMessage(failed[0].error)] : []),
          ...((supRes as any)?.warning ? [(supRes as any).warning as string] : []),
        ];
        if (historyWarnings.length) setHistoryWarning(historyWarnings.join(' '));
        const custMap = new Map((custRes.data || []).map((x: any) => [x.id, x.name]));
        const bizMap = new Map((bizRes.data || []).map((x: any) => [x.id, x.name]));

        const combined = [
          ...((purPart as any).value || []).map((d: any) => ({ ...d, type: 'stock_in', party_name: purchasePartyName(d, supRes as any, 'সাপ্লায়ার'), amount: d.total_amount, date: d.purchase_date, reference_no: d.challan_no || 'PUR' })),
          ...((salePart as any).value || []).map((d: any) => ({ ...d, type: 'sale', party_name: custMap.get(d.customer_id) || dealerNameFromSaleNote(d.note) || 'ডিলার', amount: d.total_amount, date: d.sale_date, reference_no: d.receipt_no || 'INV' })),
          ...(((trnPart as any).value || []).filter((d: any) => !d.deleted_at)).map((d: any) => {
            const isOut = d.from_depot_id === bizId;
            const otherId = isOut ? (d.destination_depot_id || d.to_depot_id) : d.from_depot_id;
            return { ...d, type: isOut ? 'transfer_out' : 'transfer_in', party_name: bizMap.get(otherId) || 'ডিপো', amount: d.total_amount || 0, date: d.created_at, reference_no: String(d.id).substring(0, 8) };
          })
        ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

        setHistoryData(combined);
      })().catch((error: any) => {
        setHistoryWarning('স্টক ইতিহাস লোড হয়নি — ' + friendlyErrorMessage(error));
      });

      // ধাপ ৫: db.ts helper — শূন্য-স্টকের পণ্যও আসে (ফিল্টার নেই),
      // ডুপ্লিকেট একবার, category/company id canonical-এ মেলানো।
      const { categories: cats, companies: comps, products: prods } =
        await fetchProductListData(allBizIds, false, bizId);
      setCategories(cats);
      setCompanies(comps);
      setProducts(prods.map((p: any) => ({
        ...p,
        category: cats.find((c: any) => c.id === p.category_id)?.name || p.categories?.name || 'আনক্যাটাগরি',
        company: comps.find((c: any) => c.id === p.company_id)?.name || p.companies?.name || 'আননোন',
        depot_stock_quantity: Number(p.depot_stock_quantity) || 0,
        purchase_price: Number(p.purchase_price) || 0,
        sale_price: Number(p.sale_price) || 0,
        image_url: p.image_url || ''
      })));
      // তালিকা তৈরি — ইতিহাসের জন্য অপেক্ষা নয়।
      setIsLoading(false);
      void historyPromise;
    } catch (error: any) {
      console.error("Stock fetch error:", error);
      setLoadError(friendlyErrorMessage(error));
      setIsLoading(false);
    }
  };

  useEffect(() => { fetchData(); }, [isDemoMode, activeBusiness?.id]);

  useEffect(() => {
    if (!isScannerOpen) return;
    let cancelled = false;
    let html5QrCode: Html5Qrcode | null = null;
    // ভারী html5-qrcode শুধু স্ক্যানার খুললেই লোড হয় — পেজ খোলার
    // সময় নয়, তাই স্টক পেজ দ্রুত খোলে।
    (async () => {
      try {
        const { Html5Qrcode } = await import('html5-qrcode');
        if (cancelled) return;
        html5QrCode = new Html5Qrcode("reader");
        await html5QrCode.start(
          { facingMode: "environment" },
          { fps: 10, qrbox: { width: 250, height: 250 } },
          (decodedText) => {
            // পণ্যের কোনো বারকোড/কোড কলাম নেই — তাই স্ক্যান করা লেখাটি পণ্যের
            // নামের সাথে মিলিয়ে খোঁজা হয়, আইডির সাথে নয়।
            const q = decodedText.trim().toLowerCase();
            const matches = products.filter(p => p.name.toLowerCase().includes(q));
            if (matches.length === 1) {
              setSelectedProductDetails(matches[0]);
            } else if (matches.length > 1) {
              setSearchQuery(decodedText.trim());
              showToast(`${toBangla(matches.length)}টি পণ্য মিলেছে — তালিকা থেকে বেছে নিন`, 'success');
            } else {
              showToast('এই কোডের কোনো পণ্য পাওয়া যায়নি। পণ্যের নাম দিয়ে খুঁজুন।', 'error');
            }
            html5QrCode?.stop().catch(() => {});
            setIsScannerOpen(false);
          },
          () => { }
        );
        // লোড/চালু হওয়ার আগেই স্ক্যানার বন্ধ হয়ে গেলে ক্যামেরা বন্ধ রাখা।
        if (cancelled && html5QrCode.isScanning) {
          await html5QrCode.stop().catch(() => {});
          html5QrCode.clear();
        }
      } catch {
        if (!cancelled) setScannerError("ক্যামেরা চালু করা যাচ্ছে না। পারমিশন চেক করুন।");
      }
    })();
    return () => {
      cancelled = true;
      if (html5QrCode && html5QrCode.isScanning) {
        html5QrCode.stop().then(() => html5QrCode?.clear()).catch(() => {});
      }
    };
  }, [isScannerOpen, products]);

  const categoryData = useMemo(() => {
    const map = new Map();
    products.forEach(p => {
      const cat = p.category || 'আনক্যাটাগরি';
      if (!map.has(cat)) map.set(cat, { name: cat, totalQty: 0, totalValue: 0, image_url: p.image_url });
      const curr = map.get(cat);
      curr.totalQty += p.depot_stock_quantity;
      curr.totalValue += (p.depot_stock_quantity * p.purchase_price);
      if (!curr.image_url && p.image_url) curr.image_url = p.image_url;
    });
    return Array.from(map.values());
  }, [products]);

  const companyData = useMemo(() => {
    const map = new Map();
    products.forEach(p => {
      const comp = p.company || 'আননোন';
      if (!map.has(comp)) map.set(comp, { name: comp, totalQty: 0, totalValue: 0, image_url: p.image_url });
      const curr = map.get(comp);
      curr.totalQty += p.depot_stock_quantity;
      curr.totalValue += (p.depot_stock_quantity * p.purchase_price);
      if (!curr.image_url && p.image_url) curr.image_url = p.image_url;
    });
    return Array.from(map.values());
  }, [products]);

  const filteredProducts = useMemo(() => {
    return products.filter(p => {
      const matchSearch = p.name.toLowerCase().includes(searchQuery.toLowerCase());
      let matchGroup = true;
      if (selectedGroup) {
        if (viewMode === 'category') matchGroup = p.category === selectedGroup;
        else if (viewMode === 'company') matchGroup = p.company === selectedGroup;
      }
      return matchSearch && matchGroup;
    });
  }, [products, searchQuery, selectedGroup, viewMode]);

  const { page, setPage, totalPages, pagedItems: pagedProducts } = usePagination(filteredProducts, `${searchQuery}|${viewMode}|${selectedGroup}`);
  const { page: historyPage, setPage: setHistoryPage, totalPages: historyTotalPages, pagedItems: pagedHistory } = usePagination(historyData, '');

  // মোট মজুদ/মূল্য সবসময় পুরো স্টকের — সার্চ/ফিল্টার করা তালিকার নয়।
  // ধাপ ৩: মূল্যের একটাই সংজ্ঞা (utils.stockValueOf) — ড্যাশবোর্ড/কোম্পানি/
  // রিপোর্টের সাথে একই সংখ্যা। ঋণাত্মক স্টক সৎভাবে দেখানো হয়।
  const totalStock = products.reduce((acc, curr) => acc + curr.depot_stock_quantity, 0);
  const totalValue = stockValueOf(products, 'depot');
  const negativeStock = hasNegativeStock(products, 'depot');

  const handleUpdateStock = async (id: string, newQty: string) => {
    const qErr = qtyInputError(newQty, 'স্টক পরিমাণ');
    if (qErr) return showToast(qErr, 'error');
    setIsSaving(true);
    try {
      const qtyNum = Number(newQty);
      if (isDemoMode) {
        demoUpsertProduct({ id, stock: qtyNum }, true);
        setProducts(products.map(p => p.id === id ? { ...p, depot_stock_quantity: qtyNum } : p));
        setSelectedProductDetails((prev: any) => ({ ...prev, depot_stock_quantity: qtyNum }));
      } else {
        const { error } = await supabase.from('products').update({ depot_stock_quantity: qtyNum }).eq('id', id);
        if (error) throw error;
        fetchData();
        setSelectedProductDetails((prev: any) => ({ ...prev, depot_stock_quantity: qtyNum }));
      }
      showToast('স্টক আপডেট হয়েছে!', 'success');
    } catch (error: any) {
      showToast("আপডেট করতে সমস্যা: " + error.message, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  // ডিপো এডিটর: এই পেজেই খুলবে — দোকানের ProductListPage-এ পাঠানো যাবে না,
  // কারণ সেখানকার এডিটর stock_quantity লেখে, depot_stock_quantity নয়।
  const openDepotEditor = (product: any) => {
    setEditForm({
      id: product.id,
      name: product.name || '',
      category_id: product.category_id || '',
      company_id: product.company_id || '',
      unit: product.unit || 'পিস',
      purchase_price: String(product.purchase_price ?? ''),
      sale_price: String(product.sale_price ?? ''),
      wholesale_price: String(product.wholesale_price ?? ''),
      dealer_price: String(product.dealer_price ?? ''),
      depot_stock_quantity: String(product.depot_stock_quantity ?? 0),
      low_stock_alert: String(product.low_stock_alert ?? 10),
      description: product.description || '',
    });
  };

  const handleSaveDepotEdit = async () => {
    if (!editForm || !String(editForm.name || '').trim()) return showToast('পণ্যের নাম দিন', 'error');
    const qtyErr = qtyInputError(editForm.depot_stock_quantity, 'ডিপো স্টক');
    if (qtyErr) return showToast(qtyErr, 'error');
    for (const [label, val] of [['ক্রয়মূল্য', editForm.purchase_price], ['খুচরা মূল্য', editForm.sale_price], ['পাইকারি মূল্য', editForm.wholesale_price], ['ডিলার মূল্য', editForm.dealer_price]] as const) {
      const e = moneyInputError(val, label); if (e) return showToast(e, 'error');
    }
    const qty = Number(editForm.depot_stock_quantity);
    const payload = {
      name: editForm.name.trim(),
      category_id: editForm.category_id || null,
      company_id: editForm.company_id || null,
      unit: editForm.unit || 'পিস',
      purchase_price: Number(editForm.purchase_price) || 0,
      sale_price: Number(editForm.sale_price) || 0,
      wholesale_price: Number(editForm.wholesale_price) || 0,
      dealer_price: Number(editForm.dealer_price) || 0,
      depot_stock_quantity: qty,
      low_stock_alert: Number(editForm.low_stock_alert) || 0,
      description: editForm.description || '',
    };
    setIsSaving(true);
    try {
      if (isDemoMode) {
        setProducts(products.map(p => p.id === editForm.id ? { ...p, ...payload, category: categories.find(c => c.id === payload.category_id)?.name || p.category, company: companies.find(c => c.id === payload.company_id)?.name || p.company } : p));
      } else {
        const { error } = await supabase.from('products').update(payload).eq('id', editForm.id);
        if (error) throw error;
        fetchData();
      }
      setSelectedProductDetails((prev: any) => (prev && prev.id === editForm.id ? { ...prev, ...payload } : prev));
      setEditForm(null);
      showToast('পণ্যের তথ্য আপডেট হয়েছে!', 'success');
    } catch (error: any) {
      showToast('আপডেট করতে সমস্যা: ' + error.message, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleCardClick = (name: string, mode: ViewMode) => {
    setSelectedGroup(name);
    setViewMode(mode);
  };

  const getTypeIcon = (type: string) => {
    if (type === 'stock_in') return <Package size={20} className="text-green-600" />;
    if (type === 'sale') return <ReceiptText size={20} className="text-da-depotNavy" />;
    if (type === 'transfer_in') return <Truck size={20} className="text-teal-600" />;
    return <Truck size={20} className="text-orange-600" />;
  };

  const getTypeLabel = (type: string) => {
    if (type === 'stock_in') return 'স্টক ইন';
    if (type === 'sale') return 'বিক্রি';
    if (type === 'transfer_in') return 'ট্রান্সফার (পাওয়া)';
    if (type === 'transfer_out') return 'ট্রান্সফার (পাঠানো)';
    return 'ট্রান্সফার';
  };

  const getTypeColor = (type: string) => {
    if (type === 'stock_in') return 'bg-green-50 text-green-700 border-green-200';
    if (type === 'sale') return 'bg-da-depotBg text-da-depotNavy border-da-cardBorder';
    if (type === 'transfer_in') return 'bg-da-depotBg text-da-depotNavy border-da-cardBorder';
    return 'bg-white text-da-textMuted border-da-cardBorder';
  };

  const handleShareHistory = async () => {
    if (!selectedHistoryItem) return;
    const text = [
      'লেনদেনের বিবরণী — আকন্দ হিসাবপাতি',
      `রেফারেন্স: ${selectedHistoryItem.reference_no}`,
      `ধরন: ${getTypeLabel(selectedHistoryItem.type)}`,
      `পার্টি: ${selectedHistoryItem.party_name}`,
      `তারিখ: ${formatDate(selectedHistoryItem.date)}`,
      `মোট: ৳${toBangla(selectedHistoryItem.amount)}`,
    ].join('\n');
    try {
      if (navigator.share) {
        await navigator.share({ title: 'লেনদেনের বিবরণী', text });
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        showToast('বিবরণ কপি হয়েছে!', 'success');
      } else {
        showToast('এই ব্রাউজারে শেয়ার করা যাচ্ছে না', 'error');
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      showToast('শেয়ার করা যায়নি', 'error');
    }
  };

  const handlePrintHistory = () => window.print();
  
  const handleDownloadHistory = async () => {
    if (!historyPrintRef.current) return;
    try {
      const { default: html2canvas } = await import('html2canvas');
      const canvas = await html2canvas(historyPrintRef.current, { scale: 2, backgroundColor: '#ffffff' });
      const imgData = canvas.toDataURL('image/png');
      const { default: jsPDF } = await import('jspdf');
      const pdf = new jsPDF('p', 'mm', 'a4');
      const pdfWidth = pdf.internal.pageSize.getWidth();
      const pdfHeight = (canvas.height * pdfWidth) / canvas.width;
      pdf.addImage(imgData, 'PNG', 0, 0, pdfWidth, pdfHeight);
      pdf.save(`History-${selectedHistoryItem.reference_no}.pdf`);
      showToast('PDF ডাউনলোড হয়েছে!', 'success');
    } catch {
      showToast('ডাউনলোডে সমস্যা হয়েছে!', 'error');
    }
  };

  // ==========================================
  // 📌 FULL PAGE: History Details
  // ==========================================
  if (selectedHistoryItem) {
    return (
      <div className="fixed inset-0 z-[100] bg-da-depotBg flex flex-col print:bg-white print:block">
        <header className="bg-da-depotNavy text-white p-3 flex justify-between items-center shadow-md print:hidden">
          <div className="flex items-center gap-3">
            <button onClick={() => setSelectedHistoryItem(null)} className="p-1.5 bg-white/10 rounded-lg hover:bg-white/20">
              <ArrowLeft size={20} />
            </button>
            <h1 className="font-bold text-lg">লেনদেনের বিস্তারিত</h1><ModeBadge mode="depot" />
          </div>
        </header>

        <div className="flex-1 overflow-y-auto p-4 flex justify-center print:p-0">
          <div ref={historyPrintRef} className="bg-white w-full max-w-2xl rounded-xl shadow-lg p-6 border border-gray-200 print:shadow-none print:border-none print:max-w-none">
            
            <div className="text-center border-b pb-4 mb-4">
              <h2 className="text-2xl font-black text-da-textDark">আকন্দ হিসাবপাতি</h2>
              <p className="text-sm text-gray-600 mt-1">লেনদেনের বিবরণী</p>
            </div>

            <div className="grid grid-cols-2 gap-4 mb-6 text-sm">
              <div>
                <p className="text-gray-500">রেফারেন্স নং:</p>
                <p className="font-bold text-lg">{selectedHistoryItem.reference_no}</p>
                <p className="text-gray-500 mt-2">তারিখ:</p>
                <p className="font-bold">{formatDate(selectedHistoryItem.date)}</p>
              </div>
              <div className="text-right">
                <p className="text-gray-500">ধরন:</p>
                <p className={`font-bold px-2 py-0.5 rounded border inline-block mt-1 ${getTypeColor(selectedHistoryItem.type)}`}>
                  {getTypeLabel(selectedHistoryItem.type)}
                </p>
                <p className="text-gray-500 mt-2">পার্টি:</p>
                <p className="font-bold">{selectedHistoryItem.party_name}</p>
              </div>
            </div>

            {selectedHistoryItem.items && selectedHistoryItem.items.length > 0 && (
            <table className="w-full text-sm border-collapse mb-6">
              <thead>
                <tr className="bg-gray-100 text-gray-700">
                  <th className="py-2 px-3 border text-left">পণ্যের নাম</th>
                  <th className="py-2 px-3 border text-center">পরিমাণ</th>
                </tr>
              </thead>
              <tbody>
                {selectedHistoryItem.items.map((item: any, idx: number) => (
                  <tr key={idx}>
                    <td className="py-2 px-3 border font-bold">{item.name}</td>
                    <td className="py-2 px-3 border text-center">{toBangla(item.qty)} {item.unit}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            )}

            <div className="flex justify-end mb-8">
              <div className="w-64 border-t-2 border-gray-800 pt-2">
                <div className="flex justify-between font-black text-lg text-da-textDark">
                  <span>মোট মূল্য:</span>
                  <span>৳{formatMoney(selectedHistoryItem.amount)}</span>
                </div>
              </div>
            </div>

            <div className="text-center text-xs text-gray-400 mt-10">
              এটি একটি সিস্টেম জেনারেটেড রিপোর্ট।
            </div>
          </div>
        </div>

        <div className="bg-white border-t p-3 flex gap-2 justify-center print:hidden shadow-[0_-4px_6px_-1px_rgba(0,0,0,0.1)]">
          <button onClick={handlePrintHistory} className="flex-1 max-w-[150px] bg-gray-100 text-gray-800 py-3 rounded-xl font-bold flex items-center justify-center gap-2 hover:bg-gray-200 transition">
            <Printer size={18} /> প্রিন্ট
          </button>
          <button onClick={handleDownloadHistory} className="flex-1 max-w-[150px] bg-da-depotBg text-da-depotNavy py-3 rounded-xl font-bold flex items-center justify-center gap-2 hover:bg-da-depotBg border border-da-cardBorder transition">
            <Download size={18} /> PDF
          </button>
          <button onClick={handleShareHistory} className="flex-1 max-w-[150px] bg-green-50 text-green-700 py-3 rounded-xl font-bold flex items-center justify-center gap-2 hover:bg-green-100 border border-green-200 transition">
            <Share2 size={18} /> শেয়ার
          </button>
        </div>
      </div>
    );
  }

  // ==========================================
  // 📌 FULL PAGE: Product Details
  // ==========================================
  if (selectedProductDetails) {
    return (
      <div className="fixed inset-0 z-[100] bg-da-depotBg flex flex-col">
        <header className="bg-da-depotNavy text-white p-3 flex justify-between items-center shadow-md shrink-0">
          <div className="flex items-center gap-3">
            <button onClick={() => setSelectedProductDetails(null)} className="p-1.5 bg-white/10 rounded-lg hover:bg-white/20">
              <ArrowLeft size={20} />
            </button>
            <h1 className="font-bold text-lg">পণ্যের বিস্তারিত</h1><ModeBadge mode="depot" />
          </div>
        </header>

        <div className="flex-1 overflow-y-auto p-3 flex flex-col items-center">
          <div className="bg-white w-full max-w-lg rounded-xl shadow-sm border border-gray-200 p-4 mb-6">
            
            <div className="flex gap-3 items-start border-b border-gray-200 pb-3">
              <div className="w-16 h-16 bg-gray-100 rounded-lg border border-gray-200 flex items-center justify-center overflow-hidden shrink-0">
                {selectedProductDetails.image_url ? (
                  <img src={selectedProductDetails.image_url} alt="Product" className="w-full h-full object-cover" />
                ) : (
                  <Package size={28} className="text-gray-400" />
                )}
              </div>
              <div className="flex-1">
                <h2 className="font-bold text-lg text-gray-800 leading-tight">{selectedProductDetails.name}</h2>
                <div className="flex gap-1.5 mt-2 flex-wrap">
                  <span className="text-[11px] font-bold bg-da-depotBg text-da-depotNavy px-2 py-0.5 rounded border border-da-cardBorder">{labelBn(selectedProductDetails.category)}</span>
                  <span className="text-[11px] font-bold bg-da-depotBg text-da-depotNavy px-2 py-0.5 rounded border border-da-cardBorder">{selectedProductDetails.company}</span>
                  <span className="text-[11px] font-bold bg-gray-100 text-gray-700 px-2 py-0.5 rounded border border-gray-300">একক: {selectedProductDetails.unit || 'পিস'}</span>
                </div>
              </div>
            </div>

            <div className="bg-da-depotBg border border-da-cardBorder p-3 rounded-lg mt-3">
              <label className="text-xs font-bold text-da-depotNavy mb-1.5 flex items-center gap-1"><AlertCircle size={14}/> স্টক আপডেট</label>
              <div className="flex gap-2">
                <input 
                  type="number" 
                  value={selectedProductDetails.depot_stock_quantity} 
                  onChange={(e) => setSelectedProductDetails({ ...selectedProductDetails, depot_stock_quantity: e.target.value })} 
                  className="flex-1 border border-blue-300 rounded-lg p-2 text-base font-bold outline-none focus:border-blue-500" 
                />
                <button 
                  onClick={() => handleUpdateStock(selectedProductDetails.id, selectedProductDetails.depot_stock_quantity)}
                  disabled={isSaving}
                  className="bg-da-depotBlue text-white px-4 rounded-lg font-bold shadow-sm hover:bg-blue-700 transition"
                >
                  {isSaving ? <Loader2 size={18} className="animate-spin" /> : 'আপডেট'}
                </button>
              </div>
            </div>

            <h3 className="text-xs font-black text-gray-500 uppercase tracking-wider mt-4 mb-2">মূল্য বিবরণী</h3>
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
              <div className="bg-gray-50 p-2 rounded-lg border border-gray-200">
                <p className="text-[11px] text-gray-500 font-bold">ক্রয় মূল্য</p>
                <p className="font-bold text-sm text-gray-800">৳{formatMoney(selectedProductDetails.purchase_price)}</p>
              </div>
              <div className="bg-gray-50 p-2 rounded-lg border border-gray-200">
                <p className="text-[11px] text-gray-500 font-bold">বিক্রয় মূল্য</p>
                <p className="font-bold text-sm text-green-600">৳{formatMoney(selectedProductDetails.sale_price)}</p>
              </div>
              <div className="bg-gray-50 p-2 rounded-lg border border-gray-200">
                <p className="text-[11px] text-gray-500 font-bold">পাইকারি মূল্য</p>
                <p className="font-bold text-sm text-gray-800">৳{formatMoney(selectedProductDetails.wholesale_price || 0)}</p>
              </div>
              <div className="bg-gray-50 p-2 rounded-lg border border-gray-200">
                <p className="text-[11px] text-gray-500 font-bold">ডিলার মূল্য</p>
                <p className="font-bold text-sm text-gray-800">৳{formatMoney(selectedProductDetails.dealer_price || 0)}</p>
              </div>
            </div>

            <h3 className="text-xs font-black text-gray-500 uppercase tracking-wider mt-4 mb-2">অন্যান্য তথ্য</h3>
            <div className="bg-white border border-gray-200 rounded-lg divide-y divide-gray-100">
              <div className="flex justify-between p-2 text-sm">
                <span className="text-gray-600 flex items-center gap-1"><AlertCircle size={14}/> লো-স্টক অ্যালার্ট</span>
                <span className="font-bold">{toBangla(selectedProductDetails.low_stock_alert || 0)}</span>
              </div>
              <div className="flex justify-between p-2 text-sm">
                <span className="text-gray-600 flex items-center gap-1"><Percent size={14}/> ডিসকাউন্ট</span>
                <span className="font-bold">{toBangla(selectedProductDetails.discount || 0)} %</span>
              </div>
              <div className="flex justify-between p-2 text-sm">
                <span className="text-gray-600 flex items-center gap-1"><ShieldCheck size={14}/> ওয়ারেন্টি</span>
                <span className="font-bold">{selectedProductDetails.warranty || '—'}</span>
              </div>
              <div className="flex justify-between p-2 text-sm">
                <span className="text-gray-600">ভ্যাট প্রযোজ্য</span>
                <span className="font-bold">{selectedProductDetails.is_vat ? 'হ্যাঁ' : 'না'}</span>
              </div>
            </div>

            <h3 className="text-xs font-black text-gray-500 uppercase tracking-wider mt-4 mb-2">বিস্তারিত</h3>
            <div className="bg-gray-50 p-2 rounded-lg border border-gray-200 text-sm text-gray-700">
              <p className="flex items-start gap-1"><AlignLeft size={16} className="mt-0.5 shrink-0"/>{selectedProductDetails.description || 'কোনো বিবরণ দেওয়া হয়নি।'}</p>
            </div>
            
            <button 
              onClick={() => openDepotEditor(selectedProductDetails)} 
              className="w-full mt-5 bg-white border-2 border-da-depotBlue text-da-depotBlue py-2.5 rounded-xl font-bold flex justify-center items-center gap-2"
            >
              <Edit2 size={16} /> সম্পূর্ণ তথ্য এডিট করুন
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ==========================================
  // 📌 FULL PAGE: History List
  // ==========================================
  if (isHistoryOpen) {
    return (
      <div className="h-[100dvh] bg-da-depotBg text-da-textDark font-serif flex flex-col overflow-hidden w-full relative">
        <header className="bg-da-depotNavy text-white shadow-md shrink-0 z-40">
          <div className="px-3 py-2.5 flex items-center gap-3">
            <button onClick={() => setIsHistoryOpen(false)} className="p-1.5 bg-white/10 rounded-lg hover:bg-white/20 transition">
              <ArrowLeft size={20} />
            </button>
            <h1 className="font-bold text-lg">স্টক ইতিহাস</h1><ModeBadge mode="depot" />
          </div>
        </header>

        <main className="flex-1 overflow-y-auto p-2.5 flex flex-col gap-2 pb-6">
          {historyWarning && !isLoading && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-2.5 shrink-0">
              <p className="text-[11px] font-bold text-amber-800">{historyWarning}</p>
            </div>
          )}
          {isLoading ? (
            <div className="flex justify-center items-center mt-10"><Loader2 className="animate-spin text-da-depotBlue" size={32}/></div>
          ) : loadError ? (
            <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex flex-col items-center gap-2 text-center">
              <p className="text-sm font-bold text-red-700">স্টক লোড করা যায়নি</p>
              <p className="text-[11px] font-bold text-red-600 break-all">{loadError}</p>
              <button onClick={fetchData} className="bg-red-600 text-white text-xs font-bold px-4 py-2 rounded-lg active:scale-95 transition">আবার চেষ্টা করুন</button>
            </div>
          ) : historyData.length === 0 ? (
            <EmptyState icon={<Clock size={40} />} title="কোনো ইতিহাস পাওয়া যায়নি" />
          ) : (
            <>
              {pagedHistory.map((item) => (
              <div 
                key={item.id} 
                onClick={() => setSelectedHistoryItem(item)}
                className="bg-white rounded-xl p-3 border border-da-cardBorder shadow-sm flex items-center justify-between cursor-pointer active:scale-[0.98] transition-transform"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 border ${getTypeColor(item.type)}`}>
                    {getTypeIcon(item.type)}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className={`text-[11px] font-bold px-1.5 py-0.5 rounded border ${getTypeColor(item.type)}`}>
                        {getTypeLabel(item.type)}
                      </span>
                      <span className="text-[11px] font-bold text-gray-800 truncate">{item.reference_no}</span>
                    </div>
                    <p className="text-[11px] text-gray-600 truncate mt-1">{item.party_name}</p>
                    <p className="text-[11px] text-gray-400 mt-0.5">{formatDate(item.date)}</p>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <p className="font-black text-sm text-gray-800">৳{formatMoney(item.amount)}</p>
                </div>
              </div>
              ))}
              <Pagination page={historyPage} totalPages={historyTotalPages} onPageChange={setHistoryPage} />
            </>
          )}
        </main>
      </div>
    );
  }

  // ==========================================
  // 📌 MAIN: Stock Page
  // ==========================================
  return (
    <div className="h-[100dvh] bg-da-depotBg text-da-textDark font-serif flex flex-col overflow-hidden w-full relative">
      

      <header className="bg-da-depotNavy text-white shadow-md shrink-0 z-40">
        <div className="px-3 py-2.5 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button onClick={selectedGroup ? () => setSelectedGroup(null) : onBack} className="p-1.5 bg-white/10 rounded-lg hover:bg-white/20 transition">
              <ArrowLeft size={20} />
            </button>
            <h1 className="font-bold text-lg">
              {selectedGroup ? `${selectedGroup} (স্টক)` : 'স্টকের হিসাব'}
            </h1><ModeBadge mode="depot" />
          </div>
          <div className="flex gap-2">
            <button onClick={() => setIsHistoryOpen(true)} className="flex items-center gap-1 px-2.5 py-1.5 border border-white/30 rounded-lg text-xs font-bold bg-white/10 hover:bg-white/20 transition">
              <Clock size={14} /> ইতিহাস
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto p-2.5 flex flex-col gap-2.5 pb-24">
        <div className="bg-gradient-to-r from-da-depotNavy to-da-depotBlue text-white p-3 rounded-xl shadow-md flex justify-between items-center shrink-0">
          <div className="flex-1 text-center border-r border-white/20">
            <p className="text-xs font-bold text-blue-100">মোট মজুদ</p>
            <p className="text-xl font-black mt-1">{isLoading ? '...' : toBangla(totalStock)}</p>
          </div>
          <div className="flex-1 text-center">
            <p className="text-xs font-bold text-blue-100">মজুদ মূল্য (ক্রয়মূল্যে)</p>
            <p className="text-xl font-black mt-1">{isLoading ? '...' : formatMoney(totalValue)} ৳</p>
            {negativeStock && <p className="text-[11px] font-bold text-red-200 mt-0.5">ঋণাত্মক স্টক আছে — স্টক মিলিয়ে নিন</p>}
          </div>
        </div>

        {!selectedGroup && (
          <div className="flex flex-col gap-2 shrink-0">
            <div className="bg-white border border-da-cardBorder rounded-xl px-3 py-2 flex items-center gap-2 shadow-sm focus-within:border-da-blue">
              <Search size={18} className="text-da-textMuted" />
              <input type="text" placeholder="পণ্য খোঁজ করুন" value={searchQuery} onChange={e => setSearchQuery(e.target.value)} className="w-full outline-none text-sm bg-transparent" />
              <button onClick={() => setIsScannerOpen(true)} className="text-da-depotBlue font-bold text-xs flex items-center gap-1 active:scale-90 transition">
                <ScanBarcode size={16} /> স্ক্যান
              </button>
            </div>

            <div className="bg-da-depotBg p-0.5 rounded-lg flex items-center shadow-inner">
              <button onClick={() => setViewMode('list')} className={`flex-1 py-1.5 text-xs rounded-md font-bold transition flex items-center justify-center gap-1 ${viewMode === 'list' ? 'bg-white shadow-sm text-da-depotNavy' : 'text-da-textMuted'}`}>
                <List size={14}/> লিস্ট
              </button>
              <button onClick={() => setViewMode('category')} className={`flex-1 py-1.5 text-xs rounded-md font-bold transition flex items-center justify-center gap-1 ${viewMode === 'category' ? 'bg-white shadow-sm text-da-depotNavy' : 'text-da-textMuted'}`}>
                <Tag size={14}/> ক্যাটাগরি
              </button>
              <button onClick={() => setViewMode('company')} className={`flex-1 py-1.5 text-xs rounded-md font-bold transition flex items-center justify-center gap-1 ${viewMode === 'company' ? 'bg-white shadow-sm text-da-depotNavy' : 'text-da-textMuted'}`}>
                <Building2 size={14}/> কোম্পানি
              </button>
            </div>
          </div>
        )}

        {historyWarning && !isLoading && (
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-2.5 shrink-0">
            <p className="text-[11px] font-bold text-amber-800">{historyWarning}</p>
          </div>
        )}
        {isLoading ? (
          <div className="flex flex-col gap-1.5" aria-label="লোড হচ্ছে">
            {[0, 1, 2, 3, 4].map(i => <div key={i} className="bg-white px-2.5 py-2.5 rounded-lg border border-da-cardBorder animate-pulse"><div className="h-3.5 w-1/3 bg-gray-200 rounded" /><div className="h-3 w-1/2 bg-gray-100 rounded mt-2" /></div>)}
          </div>
        ) : loadError ? (
          <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex flex-col items-center gap-2 text-center">
              <p className="text-sm font-bold text-red-700">স্টক লোড করা যায়নি</p>
              <p className="text-[11px] font-bold text-red-600 break-all">{loadError}</p>
              <button onClick={fetchData} className="bg-red-600 text-white text-xs font-bold px-4 py-2 rounded-lg active:scale-95 transition">আবার চেষ্টা করুন</button>
            </div>
        ) : (
          <>
            {!selectedGroup && viewMode !== 'list' && (
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-2 mt-1">
                {(viewMode === 'category' ? categoryData : companyData).map((group, idx) => (
                  <div key={idx} onClick={() => handleCardClick(group.name, viewMode)} className="bg-white p-2.5 rounded-xl border border-da-cardBorder shadow-sm flex flex-col cursor-pointer active:scale-[0.98] transition-transform">
                    <div className="flex items-center gap-2 mb-2">
                      <div className="w-10 h-10 rounded-lg bg-da-depotBg flex items-center justify-center overflow-hidden border border-da-cardBorder shrink-0">
                        {group.image_url ? <img src={group.image_url} alt={group.name} className="w-full h-full object-cover" /> : <span className="font-black text-da-depotBlue text-lg">{group.name.charAt(0)}</span>}
                      </div>
                      <h3 className="font-bold text-[13px] text-da-textDark line-clamp-2 leading-tight">{group.name}</h3>
                    </div>
                    <div className="flex justify-between items-center mt-auto pt-2 border-t border-da-cardBorder/50">
                      <div className="flex flex-col"><span className="text-[11px] text-da-textMuted">স্টক</span><span className="font-bold text-[11px] text-da-textDark">{toBangla(group.totalQty)}</span></div>
                      <div className="flex flex-col items-end"><span className="text-[11px] text-da-textMuted">মূল্য</span><span className="font-black text-[11px] text-da-depotBlue">৳{formatMoney(group.totalValue)}</span></div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {(viewMode === 'list' || selectedGroup) && (
              <div className="flex flex-col gap-1.5 mt-1">
                {filteredProducts.length === 0 ? (
                  <EmptyState icon={<Package size={40} />} title="কোনো পণ্য পাওয়া যায়নি" />
                ) : (
                  <>
                    {pagedProducts.map(item => (
                    <div key={item.id} className="bg-white px-2.5 py-1.5 rounded-lg border border-da-cardBorder shadow-sm flex items-center justify-between cursor-pointer active:scale-[0.98] transition-transform" onClick={() => setSelectedProductDetails(item)}>
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="w-8 h-8 bg-da-depotBg rounded-md flex items-center justify-center shrink-0 border border-da-cardBorder overflow-hidden">
                          {item.image_url ? <img src={item.image_url} alt={item.name} className="w-full h-full object-cover" /> : <Package size={16} className="text-da-depotBlue" />}
                        </div>
                        <div className="min-w-0">
                          <h3 className="font-bold text-[12px] text-da-textDark truncate">{item.name}</h3>
                          <div className="flex items-center gap-1.5 mt-0.5">
                            <span className="text-[11px] font-bold text-da-teal bg-da-teal/10 px-1 rounded border border-da-teal/20 whitespace-nowrap truncate max-w-[60px]">{labelBn(item.category)}</span>
                            <span className="text-[11px] font-bold text-da-depotBlue bg-da-depotBlue/10 px-1 rounded border border-da-depotBlue/20 whitespace-nowrap truncate max-w-[60px]">{item.company}</span>
                            <span className={`text-[11px] font-bold ml-1 whitespace-nowrap ${item.depot_stock_quantity < 0 ? 'text-da-red' : 'text-da-textMuted'}`}>স্টক: {toBangla(item.depot_stock_quantity)}{item.depot_stock_quantity < 0 ? ' (ঋণাত্মক!)' : ''}</span>
                          </div>
                        </div>
                      </div>
                      <div className={`font-black text-[13px] shrink-0 pl-2 ${item.depot_stock_quantity < 0 ? 'text-da-red' : 'text-da-textDark'}`}>৳{formatMoney(item.depot_stock_quantity * item.purchase_price)}</div>
                    </div>
                    ))}
                    <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
                  </>
                )}
              </div>
            )}
          </>
        )}
      </main>

      {!selectedGroup && (
        <div className="fixed bottom-0 left-0 w-full bg-white border-t border-da-cardBorder p-2.5 z-50 flex gap-2">
          <button onClick={() => { localStorage.setItem('open_add_form', 'true'); onNavigate('product_list'); }} className="flex-1 bg-da-depotBlue text-white py-2.5 rounded-xl font-bold shadow-md active:scale-95 transition flex justify-center items-center gap-1"><Plus size={16}/> নতুন পণ্য যোগ করুন</button>
        </div>
      )}

      {editForm && (
        <div className="fixed inset-0 bg-black/60 z-[110] flex items-end sm:items-center justify-center p-3 backdrop-blur-sm">
          <div className="bg-white rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto shadow-2xl">
            <div className="bg-da-depotNavy text-white p-3 flex justify-between items-center sticky top-0 z-10">
              <h2 className="font-bold text-base">পণ্যের তথ্য এডিট (ডিপো)</h2>
              <button onClick={() => setEditForm(null)} className="p-1.5 bg-white/10 rounded-full"><X size={18}/></button>
            </div>
            <div className="p-3 flex flex-col gap-3">
              <div>
                <label className="text-[11px] font-bold text-gray-600 mb-1 block">পণ্যের নাম <span className="text-red-500">*</span></label>
                <input type="text" value={editForm.name} onChange={e => setEditForm({ ...editForm, name: e.target.value })} className="w-full border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" />
              </div>
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                <div>
                  <label className="text-[11px] font-bold text-gray-600 mb-1 block">ক্যাটাগরি</label>
                  <select value={editForm.category_id} onChange={e => setEditForm({ ...editForm, category_id: e.target.value })} className="w-full border border-gray-300 rounded-lg p-2.5 text-sm outline-none bg-white">
                    <option value="">সিলেক্ট করুন</option>
                    {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-[11px] font-bold text-gray-600 mb-1 block">কোম্পানি</label>
                  <select value={editForm.company_id} onChange={e => setEditForm({ ...editForm, company_id: e.target.value })} className="w-full border border-gray-300 rounded-lg p-2.5 text-sm outline-none bg-white">
                    <option value="">সিলেক্ট করুন</option>
                    {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label className="text-[11px] font-bold text-gray-600 mb-1 block">একক</label>
                <input type="text" value={editForm.unit} onChange={e => setEditForm({ ...editForm, unit: e.target.value })} className="w-full border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" />
              </div>
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                <div>
                  <label className="text-[11px] font-bold text-gray-600 mb-1 block">ক্রয় মূল্য</label>
                  <input type="number" value={editForm.purchase_price} onChange={e => setEditForm({ ...editForm, purchase_price: e.target.value })} className="w-full border border-gray-300 rounded-lg p-2 text-sm outline-none" />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-gray-600 mb-1 block">বিক্রয় মূল্য</label>
                  <input type="number" value={editForm.sale_price} onChange={e => setEditForm({ ...editForm, sale_price: e.target.value })} className="w-full border border-gray-300 rounded-lg p-2 text-sm outline-none" />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-gray-600 mb-1 block">পাইকারি মূল্য</label>
                  <input type="number" value={editForm.wholesale_price} onChange={e => setEditForm({ ...editForm, wholesale_price: e.target.value })} className="w-full border border-gray-300 rounded-lg p-2 text-sm outline-none" />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-gray-600 mb-1 block">ডিলার মূল্য</label>
                  <input type="number" value={editForm.dealer_price} onChange={e => setEditForm({ ...editForm, dealer_price: e.target.value })} className="w-full border border-gray-300 rounded-lg p-2 text-sm outline-none" />
                </div>
              </div>
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                <div>
                  <label className="text-[11px] font-bold text-gray-600 mb-1 block">ডিপো স্টক</label>
                  <input type="number" value={editForm.depot_stock_quantity} onChange={e => setEditForm({ ...editForm, depot_stock_quantity: e.target.value })} className="w-full border border-gray-300 rounded-lg p-2 text-sm outline-none font-bold" />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-gray-600 mb-1 block">লো-স্টক অ্যালার্ট</label>
                  <input type="number" value={editForm.low_stock_alert} onChange={e => setEditForm({ ...editForm, low_stock_alert: e.target.value })} className="w-full border border-gray-300 rounded-lg p-2 text-sm outline-none" />
                </div>
              </div>
              <div>
                <label className="text-[11px] font-bold text-gray-600 mb-1 block">বিস্তারিত</label>
                <textarea value={editForm.description} onChange={e => setEditForm({ ...editForm, description: e.target.value })} className="w-full border border-gray-300 rounded-lg p-2.5 text-sm outline-none min-h-[60px]" />
              </div>
              <div className="flex gap-2 pt-1">
                <button onClick={async () => {
                  if (!window.confirm(`"${editForm.name}" প্রোডাক্টটি রিসাইকেল বিনে যাবে — ফেরানো যাবে। মুছবেন?`)) return;
                  try {
                    if (isDemoMode) demoDeleteProduct(String(editForm.id));
                    else {
                      const { error } = await supabase.from('products')
                        .update({ deleted_at: new Date().toISOString() }).eq('id', editForm.id).is('deleted_at', null);
                      if (error) throw error;
                    }
                    setEditForm(null);
                    setSelectedProductDetails(null);
                    showToast('প্রোডাক্ট রিসাইকেল বিনে গেছে', 'success');
                    fetchData();
                  } catch (e: any) { showToast(friendlyErrorMessage(e, 'ডিলিট করা যায়নি।'), 'error'); }
                }} className="flex items-center justify-center gap-1 border border-red-200 text-red-600 bg-red-50 px-3 py-2.5 rounded-xl font-bold active:scale-95 transition"><Trash2 size={14}/> ডিলিট</button>
                <button onClick={() => setEditForm(null)} className="flex-1 bg-gray-100 text-gray-800 py-2.5 rounded-xl font-bold">বাতিল</button>
                <button onClick={handleSaveDepotEdit} disabled={isSaving} className="flex-1 bg-da-depotBlue text-white py-2.5 rounded-xl font-bold flex items-center justify-center gap-2">
                  {isSaving ? <Loader2 size={18} className="animate-spin" /> : 'সেভ করুন'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {isScannerOpen && (
        <div className="fixed inset-0 bg-black/90 z-[100] flex flex-col items-center justify-center p-4 backdrop-blur-md">
          <div className="w-full max-w-sm flex flex-col items-center">
            <div className="w-full flex justify-between items-center text-white mb-4">
              <h2 className="font-bold text-lg">বারকোড স্ক্যানার</h2>
              <button onClick={() => setIsScannerOpen(false)} className="p-1.5 bg-white/20 rounded-full"><X size={20}/></button>
            </div>
            <div id="reader" className="w-full aspect-square max-w-[280px] bg-black rounded-3xl border-2 border-gray-700 overflow-hidden shadow-2xl relative">
              {scannerError && <div className="absolute inset-0 flex items-center justify-center text-center p-4 bg-red-900/80 text-white z-20"><p>{scannerError}</p></div>}
            </div>
            <InfoTip text="কোডটি ফ্রেমের মধ্যে রাখুন — পণ্যের নাম দিয়ে মিলিয়ে খোঁজা হবে" />
          </div>
        </div>
      )}
    </div>
  );
}