import { useState, useMemo, useEffect, useRef } from 'react';
import { 
  FileText, Search, ScanBarcode, 
  Plus, X, Trash2, Edit2, Tag, Building2, 
  Layers, Package, Loader2, Image as ImageIcon, ChevronRight
} from 'lucide-react';
import { toBangla, moneyInputError, qtyInputError, formatMoney } from '../lib/utils';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { useAppContext } from '../context/AppContext';
import { fetchProductListData } from '../lib/db';
import type { Category, Company, Product } from '../lib/db';
import { showAppToast } from '../components/PremiumToast';
import { ConfirmDialog, PageHeader, ModeBadge, storedAppMode, type AppMode } from '../components/ui';
import { uploadImageToSupabase } from '../lib/upload'; // ✅ নতুন আপলোড ফাংশন
// html5-qrcode ভারী লাইব্রেরি — শুধু type import (runtime-এ আসে না);
// আসল লোড স্ক্যানার খোলার সময় dynamic import-এ (নিচের effect)।
import type { Html5Qrcode } from 'html5-qrcode';

interface Props {
  onBack: () => void;
  onNavigate?: (screen: string) => void;
  currentMode?: AppMode;
}

const UNITS = ['কেজি', 'পিস', 'লিটার', 'টি', 'ডজন', 'বস্তা', 'সেট', 'গজ', 'প্যাকেট', 'কার্টন', 'স্কোয়ার মিটার', 'স্কোয়ার ফিট', 'ফুট', 'ইঞ্চি', 'মিটার', 'অন্যান্য'];

export default function ProductListPage({ onBack, onNavigate, currentMode }: Props) {
  const { activeBusiness, businesses } = useAuth();
  // ধাপ ২: প্রোডাক্ট/ক্যাটাগরি/কোম্পানি কমন — মালিকের সব ব্যবসা।
  const allBizIds = businesses.length > 0 ? businesses.map(b => b.id) : (activeBusiness?.id ? [activeBusiness.id] : []);
  // স্টক কলাম বর্তমান মোড অনুযায়ী — activeBusiness.type অনুযায়ী নয়
  // (মোড বদলালেও ব্যবসা সুইচ দেরি হলে দোকান মোডে ডিপোর পরিমাণ
  // দেখাত)। সাধারণ মোডে এডিটের লক্ষ্য সক্রিয় ব্যবসার কলাম, তবে
  // তালিকায় দুই স্টকই আলাদা লেবেলে দেখায় বলে বিভ্রান্তি থাকে না।
  const mode: AppMode = currentMode ?? storedAppMode();
  const isDepotBiz = mode === 'depot' || (mode === 'general' && (activeBusiness as any)?.type === 'depot');
  const shopStockOf = (p: Product) => Number(p.stock_quantity || 0);
  const depotStockOf = (p: Product) => Number(p.depot_stock_quantity || 0);
  const stockOf = (p: Product) => isDepotBiz ? depotStockOf(p) : shopStockOf(p);
  const { isDemoMode } = useAppContext();

  const [categories, setCategories] = useState<Category[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<string | 'all'>('all');
  const [selectedCompanyFilter, setSelectedCompanyFilter] = useState<string | 'all'>('all');
  
  const [modalType, setModalType] = useState<'none' | 'add_product' | 'master_data'>(() => {
    if (localStorage.getItem('open_add_form') === 'true') return 'add_product';
    if (localStorage.getItem('edit_product_id')) return 'add_product';
    return 'none';
  });
  
  const [masterTab, setMasterTab] = useState<'category' | 'company'>('category');
  const [masterDetail, setMasterDetail] = useState<{ type: 'category' | 'company'; id: string; name: string } | null>(null);
  const [masterName, setMasterName] = useState('');
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);

  const [newCategoryName, setNewCategoryName] = useState('');
  const [newCompanyName, setNewCompanyName] = useState('');
  const [isUnitModalOpen, setIsUnitModalOpen] = useState(false);

  const [formData, setFormData] = useState({
    name: '', category_id: '', company_id: '', unit: 'বস্তা',
    sale_price: '', purchase_price: '', wholesale_price: '', dealer_price: '',
    stock_quantity: '0', weight_kg: '', description: '', image_url: '',
    is_online: false, is_wholesale: false, low_stock_alert: '10', is_vat: false, warranty: '', discount: ''
  });
  
  const [productImage, setProductImage] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [scannerError, setScannerError] = useState('');
  const showToast = showAppToast; // ধাপ ৫: global toast একটাই
  const [confirmDlg, setConfirmDlg] = useState<{ message: string; action: () => void } | null>(null);

  const fetchData = async () => {
    setIsLoading(true);
    try {
      // Shared data layer: demo-mode mapping + the 3 live queries live in db.ts
      const { categories, companies, products } = await fetchProductListData(allBizIds, isDemoMode, activeBusiness?.id);
      setCategories(categories);
      setCompanies(companies);
      setProducts(products);
    } catch (error: any) {
      console.error("Data load error:", error.message);
      showToast('ডাটা লোড করতে সমস্যা হয়েছে।', 'error');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => { fetchData(); }, [activeBusiness?.id, isDemoMode]);

  // ধাপ ২: স্ক্যানার কার্যকর (স্টক পেজের মতোই) — স্ক্যান করা কোড
  // প্রোডাক্টের id বা নামের সাথে মিললে সেই প্রোডাক্ট খোলে, না মিললে
  // কোডটি সার্চে বসে।
  useEffect(() => {
    if (!isScannerOpen) return;
    let cancelled = false;
    let html5QrCode: Html5Qrcode | null = null;
    // ভারী html5-qrcode শুধু স্ক্যানার খুললেই লোড হয় — পেজ খোলার
    // সময় নয়, তাই প্রোডাক্ট লিস্ট দ্রুত খোলে।
    (async () => {
      try {
        const { Html5Qrcode } = await import('html5-qrcode');
        if (cancelled) return;
        html5QrCode = new Html5Qrcode('product-reader');
        await html5QrCode.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 250, height: 250 } },
          (decodedText) => {
            const found = products.find(p => String(p.id) === decodedText)
              || products.find(p => p.name.toLowerCase() === decodedText.trim().toLowerCase());
            if (found) handleOpenEditProduct(found);
            else {
              setSearchQuery(decodedText);
              showToast('এই কোডের প্রোডাক্ট পাওয়া যায়নি — কোডটি সার্চে বসানো হয়েছে।', 'error');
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
        if (!cancelled) setScannerError('ক্যামেরা চালু করা যাচ্ছে না। পারমিশন চেক করুন।');
      }
    })();
    return () => {
      cancelled = true;
      if (html5QrCode && html5QrCode.isScanning) {
        html5QrCode.stop().then(() => html5QrCode?.clear()).catch(() => {});
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isScannerOpen, products]);

  useEffect(() => {
    if (isLoading) return;

    const editId = localStorage.getItem('edit_product_id');
    if (editId && products.length > 0) {
      const prodToEdit = products.find(p => p.id === editId);
      if (prodToEdit) {
        handleOpenEditProduct(prodToEdit);
      }
      localStorage.removeItem('edit_product_id');
    }

    if (localStorage.getItem('open_add_form') === 'true') {
      handleOpenAddProduct();
      localStorage.removeItem('open_add_form');
    }
  }, [products, isLoading]);

  const filteredProducts = useMemo(() => {
    return products.filter(prod => {
      const matchSearch = prod.name.toLowerCase().includes(searchQuery.toLowerCase());
      const matchCategory = selectedCategoryFilter === 'all' || prod.category_id === selectedCategoryFilter;
      const matchCompany = selectedCompanyFilter === 'all' || prod.company_id === selectedCompanyFilter;
      return matchSearch && matchCategory && matchCompany;
    });
  }, [products, searchQuery, selectedCategoryFilter, selectedCompanyFilter]);

  const handleAddCategory = async () => {
    if (!newCategoryName.trim()) return showToast('ক্যাটাগরির নাম লিখুন', 'error');
    if (categories.some(c => c.name.trim().toLowerCase() === newCategoryName.trim().toLowerCase())) return showToast('এই ক্যাটাগরি আগে থেকেই আছে', 'error');
    
    setIsSaving(true);
    try {
      if (isDemoMode) {
        setCategories([...categories, { id: newCategoryName.trim(), name: newCategoryName.trim() }]);
      } else {
        if (!activeBusiness?.id) return showToast('ব্যবসা লোড হয়নি', 'error');
        const { error } = await supabase.from('categories').insert([{ name: newCategoryName.trim(), business_id: activeBusiness.id }]);
        if (error) throw error;
        fetchData();
      }
      setNewCategoryName('');
      showToast('ক্যাটাগরি যোগ হয়েছে!', 'success');
    } catch (error: any) {
      showToast('ক্যাটাগরি সেভ করতে সমস্যা: ' + error.message, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteCategory = (id: string) => {
    const isUsed = products.some(p => p.category_id === id);
    if (isUsed) return showToast('এই ক্যাটাগরির অধীনে পণ্য আছে। আগে পণ্যগুলো মুছুন বা ক্যাটাগরি পরিবর্তন করুন।', 'error');
    
    setConfirmDlg({ message: 'ক্যাটাগরিটি রিসাইকেল বিনে যাবে — সেখান থেকে ফেরানো যাবে।', action: () => { void doDeleteCategory(id); } });
  };

  const doDeleteCategory = async (id: string) => {
      setIsSaving(true);
      try {
        if (isDemoMode) {
          setCategories(categories.filter(c => c.id !== id));
        } else {
          const { error } = await supabase.from('categories').update({ deleted_at: new Date().toISOString() }).eq('id', id).is('deleted_at', null);
          if (error) throw error;
          fetchData();
        }
        if (selectedCategoryFilter === id) setSelectedCategoryFilter('all');
        setMasterDetail(null);
        showToast('ক্যাটাগরি মুছে ফেলা হয়েছে!', 'success');
      } catch (error: any) {
        showToast('ডিলিট করতে সমস্যা: ' + error.message, 'error');
      } finally {
        setIsSaving(false);
      }
  };

  const handleAddCompany = async () => {
    if (!newCompanyName.trim()) return showToast('কোম্পানির নাম লিখুন', 'error');
    if (companies.some(c => c.name.trim().toLowerCase() === newCompanyName.trim().toLowerCase())) return showToast('এই কোম্পানি আগে থেকেই আছে', 'error');
    
    setIsSaving(true);
    try {
      if (isDemoMode) {
        setCompanies([...companies, { id: newCompanyName.trim(), name: newCompanyName.trim() }]);
      } else {
        if (!activeBusiness?.id) return showToast('ব্যবসা লোড হয়নি', 'error');
        const { error } = await supabase.from('companies').insert([{ name: newCompanyName.trim(), business_id: activeBusiness.id }]);
        if (error) throw error;
        fetchData();
      }
      setNewCompanyName('');
      showToast('কোম্পানি যোগ হয়েছে!', 'success');
    } catch (error: any) {
      showToast('কোম্পানি সেভ করতে সমস্যা: ' + error.message, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteCompany = (id: string) => {
    const isUsed = products.some(p => p.company_id === id);
    if (isUsed) return showToast('এই কোম্পানির অধীনে পণ্য আছে। আগে পণ্যগুলো মুছুন বা কোম্পানি পরিবর্তন করুন।', 'error');
    
    setConfirmDlg({ message: 'কোম্পানিটি রিসাইকেল বিনে যাবে — সেখান থেকে ফেরানো যাবে।', action: () => { void doDeleteCompany(id); } });
  };

  const doDeleteCompany = async (id: string) => {
      setIsSaving(true);
      try {
        if (isDemoMode) {
          setCompanies(companies.filter(c => c.id !== id));
        } else {
          const { error } = await supabase.from('companies').update({ deleted_at: new Date().toISOString() }).eq('id', id).is('deleted_at', null);
          if (error) throw error;
          fetchData();
        }
        if (selectedCompanyFilter === id) setSelectedCompanyFilter('all');
        setMasterDetail(null);
        showToast('কোম্পানি মুছে ফেলা হয়েছে!', 'success');
      } catch (error: any) {
        showToast('ডিলিট করতে সমস্যা: ' + error.message, 'error');
      } finally {
        setIsSaving(false);
      }
  };

  // ক্যাটাগরি/কোম্পানি নাম এডিট (ডিলিটও এই এডিট মোডালের ভিতরে)
  const handleRenameMaster = async () => {
    if (!masterDetail) return;
    const name = masterName.trim();
    if (!name) return showToast('নাম লিখুন', 'error');
    const list = masterDetail.type === 'category' ? categories : companies;
    if (list.some((x: any) => x.id !== masterDetail.id && x.name.trim().toLowerCase() === name.toLowerCase()))
      return showToast(masterDetail.type === 'category' ? 'এই ক্যাটাগরি আগে থেকেই আছে' : 'এই কোম্পানি আগে থেকেই আছে', 'error');
    setIsSaving(true);
    try {
      if (isDemoMode) {
        if (masterDetail.type === 'category') setCategories(categories.map(c => c.id === masterDetail.id ? { ...c, name } : c));
        else setCompanies(companies.map(c => c.id === masterDetail.id ? { ...c, name } : c));
      } else {
        const { error } = await supabase.from(masterDetail.type === 'category' ? 'categories' : 'companies')
          .update({ name }).eq('id', masterDetail.id);
        if (error) throw error;
        fetchData();
      }
      setMasterDetail(null);
      showToast('নাম আপডেট হয়েছে!', 'success');
    } catch (error: any) {
      showToast('নাম সেভ করতে সমস্যা: ' + error.message, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleOpenAddProduct = () => {
    setSelectedProduct(null);
    setProductImage(null);
    setFormData({ 
      name: '', category_id: categories[0]?.id || '', company_id: companies[0]?.id || '', unit: 'বস্তা',
      sale_price: '', purchase_price: '', wholesale_price: '', dealer_price: '',
      stock_quantity: '0', weight_kg: '', description: '', image_url: '',
      is_online: false, is_wholesale: false, low_stock_alert: '10', is_vat: false, warranty: '', discount: ''
    });
    setModalType('add_product');
  };

  const handleOpenEditProduct = (prod: Product) => {
    setSelectedProduct(prod);
    setProductImage(null);
    setFormData({
      name: prod.name, category_id: prod.category_id || '', company_id: prod.company_id || '', unit: prod.unit || 'বস্তা',
      sale_price: prod.sale_price.toString(), purchase_price: prod.purchase_price.toString(), wholesale_price: prod.wholesale_price?.toString() || '', dealer_price: prod.dealer_price?.toString() || '',
      stock_quantity: stockOf(prod).toString(), weight_kg: prod.weight_kg?.toString() || '', description: prod.description || '', image_url: prod.image_url || '',
      is_online: prod.is_online || false, is_wholesale: prod.is_wholesale || false, low_stock_alert: prod.low_stock_alert?.toString() || '10', is_vat: prod.is_vat || false, warranty: prod.warranty || '', discount: prod.discount?.toString() || ''
    });
    setModalType('add_product');
  };

  const handleImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) setProductImage(e.target.files[0]);
  };

  const handleSaveProduct = async () => {
    if (!formData.name.trim() || !formData.category_id || !formData.company_id || !formData.sale_price.trim()) {
      return showToast('পণ্যের নাম, ক্যাটাগরি, কোম্পানি এবং খুচরা মূল্য আবশ্যক', 'error');
    }
    
    // M-22: ঋণাত্মক/ভগ্নাংশ দাম-স্টক আটকানো (নীরব গোল/শূন্য নয়)।
    for (const [label, val] of [['খুচরা মূল্য', formData.sale_price], ['ক্রয়মূল্য', formData.purchase_price], ['পাইকারি মূল্য', formData.wholesale_price], ['ডিলার মূল্য', formData.dealer_price], ['ডিসকাউন্ট', formData.discount]] as const) {
      const e = moneyInputError(val, label); if (e) return showToast(e, 'error');
    }
    // ধাপ ২: একই নাম+কোম্পানির প্রোডাক্ট আগে থাকলে ডুপ্লিকেট নয় —
    // কমন তালিকায় সেটাই দুই মোডে কাজ করে।
    if (!selectedProduct && products.some(p =>
      p.name.trim().toLowerCase() === formData.name.trim().toLowerCase() &&
      String(p.company_id) === String(formData.company_id))) {
      return showToast('এই নামে ও কোম্পানিতে প্রোডাক্ট আগে থেকেই আছে — তালিকা থেকে সেটাই এডিট করুন।', 'error');
    }
    const stockErr = qtyInputError(formData.stock_quantity, isDepotBiz ? 'ডিপো স্টক' : 'স্টক');
    if (stockErr) return showToast(stockErr, 'error');
    const alertErr = qtyInputError(formData.low_stock_alert, 'কম-স্টক সতর্কতা');
    if (alertErr) return showToast(alertErr, 'error');
    if (formData.weight_kg !== '' && !(Number(formData.weight_kg) >= 0)) return showToast('ওজন ঋণাত্মক হতে পারে না', 'error');

    setIsSaving(true);
    try {
      let uploadedImageUrl = formData.image_url;

      // ✅ নতুন আপলোড লজিক (অটো WebP কনভার্শন)
      if (productImage && !isDemoMode && activeBusiness?.id) {
        uploadedImageUrl = await uploadImageToSupabase(productImage, 'products');
      }

      const productData = {
        name: formData.name.trim(), category_id: formData.category_id, company_id: formData.company_id, unit: formData.unit,
        sale_price: Number(formData.sale_price) || 0, purchase_price: Number(formData.purchase_price) || 0, wholesale_price: Number(formData.wholesale_price) || 0, dealer_price: Number(formData.dealer_price) || 0,
        // M-21: শুধু চলতি মোডের স্টক কলাম লেখা হয়; অন্য কলাম ছোঁয়া হয় না।
        ...(isDepotBiz
          ? { depot_stock_quantity: Number(formData.stock_quantity) || 0 }
          : { stock_quantity: Number(formData.stock_quantity) || 0 }),
        // আপডেট ২ — প্রতি এককে ওজন (কেজি); খালি রাখলে null (হার্ডকোড ওজন নয়)।
        weight_kg: formData.weight_kg === '' ? null : Math.max(0, Number(formData.weight_kg) || 0),
        description: formData.description, image_url: uploadedImageUrl,
        is_online: formData.is_online, is_wholesale: formData.is_wholesale, low_stock_alert: Number(formData.low_stock_alert) || 0, is_vat: formData.is_vat, warranty: formData.warranty, discount: Number(formData.discount) || 0,
      };

      if (isDemoMode) {
        if (selectedProduct) setProducts(products.map(p => p.id === selectedProduct.id ? { ...p, ...productData } : p));
        else setProducts([{ id: Date.now().toString(), stock_quantity: 0, depot_stock_quantity: 0, ...productData } as Product, ...products]);
      } else {
        if (!activeBusiness?.id) return showToast('ব্যবসা লোড হয়নি', 'error');
        // ধাপ ২: এডিটে business_id বদলানো হয় না (row যেখানে আছে সেখানেই
        // থাকে, তালিকা কমন বলে দুই মোডেই দেখা যায়); নতুন প্রোডাক্ট
        // সক্রিয় ব্যবসায় তৈরি হয়, তবু দুই মোডেই দেখা যাবে।
        const dbProductData = selectedProduct ? productData : { ...productData, business_id: activeBusiness.id };

        // আপডেট ২ — weight_kg কলাম না থাকলে (SQL না চললে) স্পষ্ট এরর;
        // ওজন নীরবে বাদ দিয়ে সেভ করা হয় না।
        const productSaveError = (error: any) => {
          const msg = String(error?.message || error || '');
          if (/weight_kg/.test(msg) || error?.code === 'PGRST204' || error?.code === '42703') {
            return new Error('ডাটাবেজে পণ্যের ওজন (weight_kg) কলাম এখনো যোগ হয়নি — supabase/migrations/update2-company.sql চালানোর পর আবার চেষ্টা করুন। মূল এরর: ' + msg);
          }
          return error;
        };
        if (selectedProduct) {
          const { error } = await supabase.from('products').update(dbProductData).eq('id', selectedProduct.id);
          if (error) throw productSaveError(error);
          const otherIds = (selectedProduct._mergedIds || []).filter(id => id !== selectedProduct.id);
          if (otherIds.length) {
            const { error: mergedError } = await supabase.from('products')
              .update(isDepotBiz ? { depot_stock_quantity: 0 } : { stock_quantity: 0 })
              .in('id', otherIds);
            // নীরবে গিলে ফেলা নয়: ডুপ্লিকেটের স্টক শূন্য না হলে মোট
            // স্টক দ্বিগুণ দেখাত — ব্যবহারকারীকে জানিয়ে আবার সেভ করতে বলা।
            if (mergedError) throw new Error('মূল পণ্য সেভ হয়েছে, কিন্তু ডুপ্লিকেট পণ্যের স্টক শূন্য করা যায়নি — আবার সেভ করে দেখুন।');
          }
        } else {
          const { error } = await supabase.from('products').insert([dbProductData]);
          if (error) throw productSaveError(error);
        }
        fetchData();
      }

      setModalType('none');
      showToast(selectedProduct ? 'পণ্য আপডেট হয়েছে!' : 'নতুন পণ্য যোগ হয়েছে!', 'success');
    } catch (error: any) {
      showToast('প্রোডাক্ট সেভ করতে সমস্যা: ' + error.message, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteProduct = (id: string) => {
    setConfirmDlg({ message: 'পণ্যটি রিসাইকেল বিনে যাবে — সেখান থেকে ফেরানো যাবে।', action: () => { void doDeleteProduct(id); } });
  };

  const doDeleteProduct = async (id: string) => {
      setIsSaving(true);
      try {
        if (isDemoMode) {
          setProducts(products.filter(p => p.id !== id));
        } else {
          const mergedIds = products.find(p => p.id === id)?._mergedIds || [id];
          const { error } = await supabase.from('products').update({ deleted_at: new Date().toISOString() }).in('id', mergedIds).is('deleted_at', null);
          if (error) throw error;
          fetchData();
        }
        setSelectedProduct(null);
        setModalType('none');
        showToast('পণ্যটি মুছে ফেলা হয়েছে!', 'success');
      } catch (error: any) {
        showToast('ডিলিট করতে সমস্যা: ' + error.message, 'error');
      } finally {
        setIsSaving(false);
      }
  };

  return (
    <div className="h-[100dvh] bg-da-depotBg text-da-textDark font-serif flex flex-col overflow-hidden w-full relative">
      {confirmDlg && <ConfirmDialog message={confirmDlg.message} onCancel={() => setConfirmDlg(null)} onConfirm={() => { const a = confirmDlg.action; setConfirmDlg(null); a(); }} />}
      

      <PageHeader title="প্রোডাক্ট লিস্ট" mode={mode} onBack={onBack} onHelp={() => onNavigate ? onNavigate('help') : showToast('প্রোডাক্ট লিস্ট দোকান ও ডিপো দুই মোডেই একই; স্টক মোড অনুযায়ী আলাদা।')} right={<button onClick={() => window.print()} className="p-1.5 bg-white/10 rounded-lg hover:bg-white/20 transition"><FileText size={18} /></button>} />

      <main className="flex-1 overflow-y-auto p-2.5 flex flex-col gap-3 pb-24">
        <div className="flex flex-col gap-2 shrink-0">
          <div className="flex gap-2">
            <div className="flex-1 bg-white border border-gray-300 rounded-xl px-3 py-2 flex items-center gap-2 shadow-sm focus-within:border-da-depotBlue">
              <Search size={18} className="text-gray-400" />
              <input type="text" placeholder="পণ্য খোঁজ করুন" value={searchQuery} onChange={e => setSearchQuery(e.target.value)} className="w-full outline-none text-sm bg-transparent" />
            </div>
            <button onClick={() => { setScannerError(''); setIsScannerOpen(true); }} aria-label="বারকোড স্ক্যান" className="bg-white border border-gray-300 rounded-xl px-2.5 shadow-sm text-da-depotBlue"><ScanBarcode size={22}/></button>
          </div>
          
          <div className="flex flex-col gap-1.5">
            <div className="flex gap-1.5 overflow-x-auto scrollbar-hide py-0.5">
              <button onClick={() => setSelectedCategoryFilter('all')} className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition border flex items-center gap-1 ${selectedCategoryFilter === 'all' ? 'bg-da-depotBlue text-white border-da-depotBlue' : 'bg-white text-gray-600 border-gray-300'}`}><Tag size={12}/> সব ক্যাটাগরি</button>
              {categories.map(cat => <button key={cat.id} onClick={() => setSelectedCategoryFilter(cat.id)} className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition border ${selectedCategoryFilter === cat.id ? 'bg-da-depotBlue text-white border-da-depotBlue' : 'bg-white text-gray-600 border-gray-300'}`}>{cat.name}</button>)}
            </div>
            <div className="flex gap-1.5 overflow-x-auto scrollbar-hide py-0.5">
              <button onClick={() => setSelectedCompanyFilter('all')} className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition border flex items-center gap-1 ${selectedCompanyFilter === 'all' ? 'bg-da-depotBlue text-white border-da-depotBlue' : 'bg-white text-gray-600 border-gray-300'}`}><Building2 size={12}/> সব কোম্পানি</button>
              {companies.map(comp => <button key={comp.id} onClick={() => setSelectedCompanyFilter(comp.id)} className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition border ${selectedCompanyFilter === comp.id ? 'bg-da-depotBlue text-white border-da-depotBlue' : 'bg-white text-gray-600 border-gray-300'}`}>{comp.name}</button>)}
            </div>
          </div>
        </div>

        <div className="flex justify-between items-center shrink-0 mt-1">
          <div className="font-bold text-sm text-gray-700">মোট পণ্য: {toBangla(filteredProducts.length)}</div>
          <button onClick={() => setModalType('master_data')} className="flex items-center gap-1 text-xs font-bold text-da-depotBlue bg-da-depotBg px-2 py-1 rounded-lg border border-[#A5D6A7] active:scale-95 transition"><Layers size={14}/> ক্যাটাগরি ও কোম্পানি</button>
        </div>

        {isLoading ? (
          <div className="flex-1 flex flex-col items-center justify-center mt-10"><Loader2 size={40} className="text-da-depotBlue animate-spin mb-4" /><p className="text-sm font-bold text-gray-500">ডাটা লোড হচ্ছে...</p></div>
        ) : (
          <div className="flex flex-col gap-2 lg:grid lg:grid-cols-2 xl:grid-cols-3 lg:items-start">
            {filteredProducts.length === 0 ? (
               <div className="border-2 border-dashed border-gray-300 rounded-xl p-8 flex flex-col items-center justify-center text-center mt-2 bg-white/50"><Package size={32} className="text-gray-300 mb-2"/><p className="text-sm text-gray-500 font-bold">কোনো পণ্য পাওয়া যায়নি</p></div>
            ) : (
              filteredProducts.map(prod => {
                const catName = categories.find(c => c.id === prod.category_id)?.name || 'অনির্ধারিত';
                const compName = companies.find(c => c.id === prod.company_id)?.name || 'অনির্ধারিত';
                return (
                  <div key={prod.id} onClick={() => setSelectedProduct(prod)} className="bg-white p-3 rounded-xl border border-gray-200 shadow-sm flex items-center justify-between cursor-pointer active:scale-[0.98] transition-transform">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 bg-gray-100 rounded-lg flex items-center justify-center text-gray-400 shrink-0 border overflow-hidden">
                        {prod.image_url ? <img src={prod.image_url} alt={prod.name} className="w-full h-full object-cover" /> : <Package size={20} />}
                      </div>
                      <div className="min-w-0">
                        <h3 className="font-bold text-sm text-gray-800 truncate">{prod.name}</h3>
                        <div className="flex flex-wrap gap-1 mt-1">
                          <span className="text-[11px] font-bold text-da-depotBlue bg-da-depotBg px-1.5 py-0.5 rounded border border-[#A5D6A7]">{catName}</span>
                          <span className="text-[11px] font-bold text-da-depotBlue bg-da-depotBg px-1.5 py-0.5 rounded border border-da-cardBorder">{compName}</span>
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-black text-sm text-gray-800">৳{formatMoney(prod.sale_price)}</p>
                      <p className={`text-[11px] mt-0.5 ${mode === 'shop' ? 'font-black text-da-depotBlue' : 'font-bold text-gray-500'}`}>দোকান স্টক: {toBangla(shopStockOf(prod))} {prod.unit}</p>
                      <p className={`text-[11px] mt-0.5 ${mode === 'depot' ? 'font-black text-da-depotBlue' : 'font-bold text-gray-500'}`}>ডিপো স্টক: {toBangla(depotStockOf(prod))} {prod.unit}</p>
                      {Number(prod.weight_kg) > 0 && <p className="text-[11px] font-bold text-gray-500 mt-0.5">ওজন: {toBangla(prod.weight_kg as number)} কেজি/একক</p>}
                    </div>
                  </div>
                )
              })
            )}
          </div>
        )}
      </main>

      <div className="fixed bottom-0 left-0 w-full bg-white border-t border-gray-200 p-2.5 z-50">
        <button onClick={handleOpenAddProduct} className="w-full bg-da-depotBlue text-white py-3 rounded-xl font-bold shadow-md flex justify-center items-center gap-2 active:scale-95 transition"><Plus size={18}/> নতুন প্রোডাক্ট যুক্ত করুন</button>
      </div>

      {modalType === 'master_data' && (
        <div className="fixed inset-0 bg-black/50 z-[100] flex justify-center items-end sm:items-center backdrop-blur-sm">
          <div className="bg-white w-full h-[85dvh] sm:h-auto sm:max-h-[85vh] sm:max-w-md lg:max-w-2xl sm:rounded-2xl rounded-t-2xl overflow-hidden flex flex-col shadow-2xl animate-in slide-in-from-bottom duration-300">
            <div className="bg-da-depotBlue text-white p-3 flex justify-between items-center shrink-0">
              <h2 className="font-bold text-base flex items-center gap-2"><Layers size={18}/> মাস্টার ডাটা</h2>
              <button onClick={() => setModalType('none')} className="p-1 bg-white/10 rounded-full hover:bg-white/20"><X size={18}/></button>
            </div>
            
            <div className="flex border-b border-gray-200 shrink-0">
              <button onClick={() => setMasterTab('category')} className={`flex-1 py-2.5 text-sm font-bold border-b-2 transition ${masterTab === 'category' ? 'border-da-depotBlue text-da-depotBlue' : 'border-transparent text-gray-500'}`}>ক্যাটাগরি</button>
              <button onClick={() => setMasterTab('company')} className={`flex-1 py-2.5 text-sm font-bold border-b-2 transition ${masterTab === 'company' ? 'border-da-depotBlue text-da-depotBlue' : 'border-transparent text-gray-500'}`}>কোম্পানি</button>
            </div>
            
            <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3">
              {masterTab === 'category' && (
                <>
                  <div className="flex gap-2">
                    <input type="text" value={newCategoryName} onChange={e => setNewCategoryName(e.target.value)} placeholder="নতুন ক্যাটাগরির নাম..." className="flex-1 border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" />
                    <button onClick={handleAddCategory} disabled={isSaving} className="bg-da-depotBlue text-white px-4 rounded-lg font-bold flex items-center gap-1 active:scale-95 transition">{isSaving ? <Loader2 size={16} className="animate-spin"/> : <><Plus size={16}/> যোগ</>}</button>
                  </div>
                  <div className="flex flex-col gap-2 mt-2">
                    {categories.map((cat, idx) => (
                      <div key={cat.id} onClick={() => { setMasterDetail({ type: 'category', id: cat.id, name: cat.name }); setMasterName(cat.name); }} className="flex justify-between items-center bg-gray-50 border border-gray-200 p-3 rounded-lg cursor-pointer active:scale-[0.99] transition">
                        <span className="font-bold text-sm text-gray-800">{toBangla(idx+1)}. {cat.name}</span>
                        <span className="flex items-center gap-1 text-da-depotBlue bg-da-depotBlue/10 px-2 py-1 rounded-md text-[11px] font-bold"><Edit2 size={12}/> এডিট</span>
                      </div>
                    ))}
                  </div>
                </>
              )}
              {masterTab === 'company' && (
                <>
                  <div className="flex gap-2">
                    <input type="text" value={newCompanyName} onChange={e => setNewCompanyName(e.target.value)} placeholder="নতুন কোম্পানির নাম..." className="flex-1 border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" />
                    <button onClick={handleAddCompany} disabled={isSaving} className="bg-da-depotBlue text-white px-4 rounded-lg font-bold flex items-center gap-1 active:scale-95 transition">{isSaving ? <Loader2 size={16} className="animate-spin"/> : <><Plus size={16}/> যোগ</>}</button>
                  </div>
                  <div className="flex flex-col gap-2 mt-2">
                    {companies.map((comp, idx) => (
                      <div key={comp.id} onClick={() => { setMasterDetail({ type: 'company', id: comp.id, name: comp.name }); setMasterName(comp.name); }} className="flex justify-between items-center bg-gray-50 border border-gray-200 p-3 rounded-lg cursor-pointer active:scale-[0.99] transition">
                        <span className="font-bold text-sm text-gray-800">{toBangla(idx+1)}. {comp.name}</span>
                        <span className="flex items-center gap-1 text-da-depotBlue bg-da-depotBlue/10 px-2 py-1 rounded-md text-[11px] font-bold"><Edit2 size={12}/> এডিট</span>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {modalType === 'add_product' && (
        <div className="fixed inset-0 bg-black/50 z-[100] flex justify-center items-end sm:items-center backdrop-blur-sm">
          <div className="bg-da-depotBg w-full h-[90dvh] sm:h-auto sm:max-h-[90vh] sm:max-w-md lg:max-w-2xl sm:rounded-2xl rounded-t-2xl overflow-hidden flex flex-col shadow-2xl animate-in slide-in-from-bottom duration-300">
            <div className="bg-da-depotBlue text-white p-3 flex justify-between items-center shrink-0">
              <h2 className="font-bold text-base">{selectedProduct ? 'প্রোডাক্ট এডিট' : 'প্রোডাক্ট যুক্ত করুন'}</h2>
              <button onClick={() => setModalType('none')} className="p-1 bg-white/10 rounded-full hover:bg-white/20"><X size={18}/></button>
            </div>
            
            <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-4">
              <div className="flex flex-col items-center mb-1">
                <div onClick={() => fileInputRef.current?.click()} className="relative w-24 h-24 bg-gray-100 rounded-xl border-2 border-dashed border-gray-400 flex items-center justify-center overflow-hidden cursor-pointer hover:bg-gray-200 transition">
                  {productImage ? <img src={URL.createObjectURL(productImage)} alt="Preview" className="w-full h-full object-cover" /> : formData.image_url ? <img src={formData.image_url} alt="Current" className="w-full h-full object-cover" /> : <ImageIcon size={30} className="text-gray-400" />}
                  <div className="absolute bottom-0 inset-x-0 bg-black/60 py-1 flex justify-center text-white"><Plus size={14} /></div>
                </div>
                <input type="file" ref={fileInputRef} onChange={handleImageSelect} accept="image/*" className="hidden" />
                <p className="text-[11px] text-gray-500 font-bold mt-1">ছবি যুক্ত করুন</p>
              </div>

              <div>
                <label className="text-xs font-bold text-gray-600 mb-1 block">পণ্যের নাম <span className="text-red-500">*</span></label>
                <input type="text" value={formData.name} onChange={e => setFormData({...formData, name: e.target.value})} placeholder="পণ্যের নাম" className="w-full border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" />
              </div>
              
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                <div>
                  <div className="flex justify-between items-center mb-1"><label className="text-xs font-bold text-gray-600">ক্যাটাগরি <span className="text-red-500">*</span></label><button onClick={() => { setModalType('master_data'); setMasterTab('category'); }} className="text-[11px] font-bold text-da-depotBlue bg-da-depotBg px-1.5 py-0.5 rounded border border-[#A5D6A7] flex items-center gap-0.5"><Plus size={10}/> নতুন</button></div>
                  <select value={formData.category_id} onChange={e => setFormData({...formData, category_id: e.target.value})} className="w-full border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue"><option value="">সিলেক্ট করুন</option>{categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
                </div>
                <div>
                  <div className="flex justify-between items-center mb-1"><label className="text-xs font-bold text-gray-600">কোম্পানি <span className="text-red-500">*</span></label><button onClick={() => { setModalType('master_data'); setMasterTab('company'); }} className="text-[11px] font-bold text-da-depotBlue bg-da-depotBg px-1.5 py-0.5 rounded border border-da-cardBorder flex items-center gap-0.5"><Plus size={10}/> নতুন</button></div>
                  <select value={formData.company_id} onChange={e => setFormData({...formData, company_id: e.target.value})} className="w-full border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue"><option value="">সিলেক্ট করুন</option>{companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
                </div>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                <div>
                  <label className="text-xs font-bold text-gray-600 mb-1 block">পণ্যের একক <span className="text-red-500">*</span></label>
                  <div onClick={() => setIsUnitModalOpen(true)} className="w-full border border-gray-300 rounded-lg p-2.5 text-sm bg-white flex justify-between items-center cursor-pointer"><span>{formData.unit || 'সিলেক্ট করুন'}</span><ChevronRight size={16} className="text-gray-400" /></div>
                </div>
                <div>
                  <label className="text-xs font-bold text-gray-600 mb-1 block">ওজন (কেজি/একক)</label>
                  <input type="number" inputMode="decimal" min="0" step="any" value={formData.weight_kg} onChange={e => setFormData({...formData, weight_kg: e.target.value})} placeholder="যেমন: ৫০" className="w-full border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" />
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-gray-600 mb-1 block">{isDepotBiz ? 'ডিপো স্টক (প্রাথমিক/বর্তমান)' : 'দোকান স্টক (প্রাথমিক/বর্তমান)'}</label>
                <input type="number" inputMode="numeric" min="0" step="1" value={formData.stock_quantity} onChange={e => setFormData({...formData, stock_quantity: e.target.value})} placeholder="0" className="w-full border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" />
              </div>

              <div className="bg-white border border-gray-200 rounded-xl p-3 shadow-sm">
                <h3 className="text-xs font-bold text-da-depotBlue mb-2 border-b pb-1">মূল্য নির্ধারণ</h3>
                <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                  <div><label className="text-[11px] font-bold text-gray-600 mb-1 block">খুচরা মূল্য <span className="text-red-500">*</span></label><input type="number" value={formData.sale_price} onChange={e => setFormData({...formData, sale_price: e.target.value})} placeholder="৳ 0" className="w-full border border-gray-300 rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
                  <div><label className="text-[11px] font-bold text-gray-600 mb-1 block">ক্রয়মূল্য</label><input type="number" value={formData.purchase_price} onChange={e => setFormData({...formData, purchase_price: e.target.value})} placeholder="৳ 0" className="w-full border border-gray-300 rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
                  <div><label className="text-[11px] font-bold text-gray-600 mb-1 block">পাইকারি মূল্য</label><input type="number" value={formData.wholesale_price} onChange={e => setFormData({...formData, wholesale_price: e.target.value})} placeholder="৳ 0" className="w-full border border-gray-300 rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
                  <div><label className="text-[11px] font-bold text-gray-600 mb-1 block">ডিলার মূল্য</label><input type="number" value={formData.dealer_price} onChange={e => setFormData({...formData, dealer_price: e.target.value})} placeholder="৳ 0" className="w-full border border-gray-300 rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-gray-600 mb-1 block">বিস্তারিত (ঐচ্ছিক)</label>
                <textarea value={formData.description} onChange={e => setFormData({...formData, description: e.target.value})} placeholder="পণ্যের বিস্তারিত..." className="w-full border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue min-h-[60px]" />
              </div>
            </div>

            <div className="p-3 bg-white border-t border-gray-200 shrink-0 flex gap-2">
              {selectedProduct && <button onClick={() => handleDeleteProduct(selectedProduct.id)} className="flex items-center justify-center gap-1 border border-red-200 text-red-600 bg-red-50 px-3 py-2.5 rounded-xl font-bold active:scale-95 transition"><Trash2 size={14}/> ডিলিট</button>}
              <button onClick={() => setModalType('none')} className="flex-1 bg-gray-200 text-gray-700 py-2.5 rounded-xl font-bold">বাতিল</button>
              <button onClick={handleSaveProduct} disabled={isSaving} className="flex-1 bg-da-depotBlue text-white py-2.5 rounded-xl font-bold shadow-md flex justify-center items-center gap-2">{isSaving ? <><Loader2 size={18} className="animate-spin"/> সেভ হচ্ছে...</> : 'সেভ করুন'}</button>
            </div>
          </div>
        </div>
      )}

      {masterDetail && (
        <div className="fixed inset-0 bg-black/50 z-[110] flex justify-center items-end sm:items-center backdrop-blur-sm">
          <div className="bg-white w-full sm:max-w-md sm:rounded-2xl rounded-t-2xl overflow-hidden flex flex-col shadow-2xl animate-in slide-in-from-bottom duration-300">
            <div className="bg-da-depotBlue text-white p-3 flex justify-between items-center shrink-0">
              <h2 className="font-bold text-base">{masterDetail.type === 'category' ? 'ক্যাটাগরি' : 'কোম্পানি'} এডিট</h2>
              <button onClick={() => setMasterDetail(null)} className="p-1 bg-white/10 rounded-full hover:bg-white/20"><X size={18}/></button>
            </div>
            <div className="p-4 flex flex-col gap-2">
              <label className="text-xs font-bold text-gray-600">নাম</label>
              <input type="text" value={masterName} onChange={e => setMasterName(e.target.value)} className="w-full border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" />
              <p className="text-xs text-gray-500 font-bold">এই {masterDetail.type === 'category' ? 'ক্যাটাগরির' : 'কোম্পানির'} অধীনে পণ্য: {toBangla(products.filter(p => masterDetail.type === 'category' ? p.category_id === masterDetail.id : p.company_id === masterDetail.id).length)}টি</p>
            </div>
            <div className="p-3 bg-white border-t border-gray-200 shrink-0 flex gap-2">
              <button onClick={() => masterDetail.type === 'category' ? handleDeleteCategory(masterDetail.id) : handleDeleteCompany(masterDetail.id)} className="flex items-center justify-center gap-1 border border-red-200 text-red-600 bg-red-50 px-3 py-2.5 rounded-xl font-bold active:scale-95 transition"><Trash2 size={14}/> ডিলিট</button>
              <button onClick={() => setMasterDetail(null)} className="flex-1 bg-gray-200 text-gray-700 py-2.5 rounded-xl font-bold">বাতিল</button>
              <button onClick={handleRenameMaster} disabled={isSaving} className="flex-1 bg-da-depotBlue text-white py-2.5 rounded-xl font-bold flex justify-center items-center">{isSaving ? <Loader2 size={16} className="animate-spin"/> : 'সেভ করুন'}</button>
            </div>
          </div>
        </div>
      )}

      {isUnitModalOpen && (
        <div className="fixed inset-0 bg-black/50 z-[110] flex justify-center items-end backdrop-blur-sm">
          <div className="bg-white w-full sm:max-w-md lg:max-w-2xl sm:rounded-2xl rounded-t-2xl overflow-hidden flex flex-col shadow-2xl animate-in slide-in-from-bottom duration-300 max-h-[80vh]">
            <div className="flex flex-col items-center pt-3 pb-2 shrink-0 border-b border-gray-100"><div className="w-12 h-1.5 bg-gray-300 rounded-full mb-3"></div><h2 className="font-bold text-lg text-da-textDark">প্রোডাক্ট এর ইউনিট সিলেক্ট করি</h2></div>
            <div className="flex-1 overflow-y-auto px-4 pb-6">
              {UNITS.map((unit) => (
                <div key={unit} onClick={() => { setFormData({ ...formData, unit }); setIsUnitModalOpen(false); }} className="flex justify-between items-center py-3.5 border-b border-gray-100 last:border-0 cursor-pointer active:bg-gray-50 transition"><span className="text-base font-medium text-da-textDark">{unit}</span><ChevronRight size={20} className="text-gray-400" /></div>
              ))}
            </div>
          </div>
        </div>
      )}

      {selectedProduct && modalType === 'none' && (
        <div className="fixed inset-0 bg-black/50 z-[100] flex justify-center items-end sm:items-center backdrop-blur-sm">
          <div className="bg-da-depotBg w-full h-[80dvh] sm:h-auto sm:max-h-[85vh] sm:max-w-md lg:max-w-2xl sm:rounded-2xl rounded-t-2xl overflow-hidden flex flex-col shadow-2xl animate-in slide-in-from-bottom duration-300">
            <div className="bg-da-depotBlue text-white p-3 flex justify-between items-center shrink-0"><h2 className="font-bold text-base">পণ্যের বিস্তারিত</h2><button onClick={() => setSelectedProduct(null)} className="p-1 bg-white/10 rounded-full hover:bg-white/20"><X size={18}/></button></div>
            <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3">
              <div className="flex gap-3 items-start">
                <div className="w-16 h-16 bg-white rounded-xl shadow-sm border flex items-center justify-center shrink-0 overflow-hidden">{selectedProduct.image_url ? <img src={selectedProduct.image_url} alt={selectedProduct.name} className="w-full h-full object-cover" /> : <Package size={32} className="text-amber-500" />}</div>
                <div className="flex-1">
                  <h3 className="font-bold text-base text-gray-800">{selectedProduct.name}</h3>
                  <p className="text-sm font-bold text-gray-700 mt-1">৳{formatMoney(selectedProduct.sale_price)} / {selectedProduct.unit || ''}</p>
                  <div className="flex gap-2 mt-2"><button onClick={() => handleOpenEditProduct(selectedProduct)} className="flex-1 border border-da-depotBlue text-da-depotBlue bg-white rounded shadow-sm flex items-center justify-center gap-1 text-xs font-bold py-1"><Edit2 size={14}/> এডিট করুন</button></div>
                </div>
              </div>
              <hr className="border-gray-300"/>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="bg-white border border-gray-200 rounded-xl p-2 flex flex-col items-center justify-center text-center shadow-sm"><span className="font-black text-da-depotBlue text-sm">{toBangla(shopStockOf(selectedProduct))}</span><span className="text-[11px] text-gray-600 font-bold mt-0.5">দোকান স্টক</span></div>
                <div className="bg-white border border-gray-200 rounded-xl p-2 flex flex-col items-center justify-center text-center shadow-sm"><span className="font-black text-da-depotBlue text-sm">{toBangla(depotStockOf(selectedProduct))}</span><span className="text-[11px] text-gray-600 font-bold mt-0.5">ডিপো স্টক</span></div>
                <div className="bg-white border border-gray-200 rounded-xl p-2 flex flex-col items-center justify-center text-center shadow-sm"><span className="font-black text-gray-700 text-sm">{toBangla(selectedProduct.purchase_price)} ৳</span><span className="text-[11px] text-gray-600 font-bold mt-0.5">ক্রয়মূল্য</span></div>
                <div className="bg-white border border-gray-200 rounded-xl p-2 flex flex-col items-center justify-center text-center shadow-sm"><span className="font-black text-green-600 text-sm">{toBangla(selectedProduct.sale_price - selectedProduct.purchase_price)} ৳</span><span className="text-[11px] text-gray-600 font-bold mt-0.5">লাভ</span></div>
              </div>
              {Number(selectedProduct.weight_kg) > 0 && <p className="text-xs font-bold text-gray-700">ওজন: {toBangla(selectedProduct.weight_kg as number)} কেজি/একক</p>}
              <div className="bg-transparent border border-gray-300 rounded-lg p-2 mt-1 relative"><span className="absolute -top-2 left-2 bg-da-depotBg px-1 text-[11px] text-gray-500">পণ্য সম্পর্কে বিস্তারিত</span><p className="text-sm text-gray-700">{selectedProduct.description || '[দেওয়া হয়নি]'}</p></div>
            </div>
          </div>
        </div>
      )}
      {isScannerOpen && (
        <div className="fixed inset-0 bg-black/80 z-[130] flex flex-col items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-sm overflow-hidden">
            <div className="bg-da-depotNavy text-white p-3 flex justify-between items-center">
              <div className="flex items-center gap-2"><h2 className="font-bold text-sm">বারকোড স্ক্যানার</h2><ModeBadge mode={storedAppMode()} /></div>
              <button onClick={() => setIsScannerOpen(false)} className="p-1 bg-white/20 rounded-full"><X size={18}/></button>
            </div>
            <div className="relative">
              <div id="product-reader" className="w-full"></div>
              {scannerError && <div className="p-4 text-center text-sm font-bold text-red-600">{scannerError}</div>}
            </div>
            <p className="p-3 text-[11px] text-da-textMuted text-center">প্রোডাক্টের বারকোড/QR ক্যামেরার সামনে ধরুন।</p>
          </div>
        </div>
      )}

    </div>
  );
}