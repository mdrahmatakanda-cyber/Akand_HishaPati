import { useState, useEffect } from 'react';
import { Loader2 } from 'lucide-react';
import TransactionEngine from '../components/TransactionEngine';
import type { EngineProduct, EngineParty } from '../components/TransactionEngine';
import { useAppContext } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { dedupeProducts, buildProductRelationMaps, attachProductRelations } from '../lib/db';
import { demoProducts, demoSuppliers, demoRecordPurchase, demoForMode } from '../lib/demoData';
import { showAppToast } from '../components/PremiumToast';
import { LoadErrorState } from '../components/ListHelpers';
import { toMoney, clampQty, friendlyErrorMessage } from '../lib/utils';

interface PurchaseProps {
  onBack: () => void;
}

export default function PurchasePage({ onBack }: PurchaseProps) {
  const { isDemoMode } = useAppContext();
  const { activeBusiness } = useAuth();
  // ধাপ ২: প্রোডাক্ট/ক্যাটাগরি/কোম্পানি কমন — মালিকের সব ব্যবসা।
  const allBizIds = activeBusiness?.id ? [activeBusiness.id] : []; // fix16: শপ/ডিপো সম্পূর্ণ আলাদা — শুধু সক্রিয় ব্যবসা

  const [isDataLoading, setIsDataLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [retryTick, setRetryTick] = useState(0);
  const [products, setProducts] = useState<EngineProduct[]>([]);
  const [suppliers, setSuppliers] = useState<EngineParty[]>([]);

  useEffect(() => {
    const fetchData = async () => {
      const bizId = activeBusiness?.id;
      setIsDataLoading(true);
      setLoadError('');

      try {
        if (isDemoMode) {
          setProducts(demoForMode(demoProducts, false).map(p => ({ 
            id: p.id.toString(), 
            name: p.name, 
            category: p.category, 
            company: p.company, 
            stockQty: p.stock, 
            rate: p.purchasePrice || p.salePrice,
            unit: 'পিস',
            image_url: p.image_url
          })));
          setSuppliers(demoForMode(demoSuppliers, false).map(s2 => ({ id: s2.id, name: s2.name, phone: s2.phone || '', address: s2.address || '' })));
        } else {
          if (!bizId) throw new Error('ব্যবসা লোড হয়নি — আবার লগইন করে চেষ্টা করুন।');
          // embed join নয় — plain product + category/company আইডি-ম্যাপ।
          const prodBizIds = allBizIds.length ? allBizIds : [bizId];
          const [prodRes, supRes, catRes, compRes] = await Promise.all([
            supabase.from('products').select('*').in('business_id', prodBizIds),
            supabase.from('suppliers').select('*').eq('business_id', bizId),
            supabase.from('categories').select('id, name').in('business_id', prodBizIds),
            supabase.from('companies').select('id, name').in('business_id', prodBizIds)
          ]);
          for (const res of [prodRes, supRes, catRes, compRes]) {
            if ((res as any).error) throw (res as any).error;
          }

          const relationMaps = buildProductRelationMaps(prodRes.data || [], catRes.data || [], compRes.data || []);
          setProducts(dedupeProducts(attachProductRelations((prodRes.data || []) as any, relationMaps), bizId).map((p: any) => ({
            id: p.id,
            name: p.name,
            category: p.categories?.name || 'আনক্যাটাগরি',
            company: p.companies?.name || 'আননোন',
            stockQty: p.stock_quantity,
            rate: p.purchase_price,
            unit: p.unit || 'পিস',
            image_url: p.image_url
          })));
          setSuppliers((supRes.data || []).map(s => ({
            id: s.id,
            name: s.name,
            phone: s.phone || '—',
            address: s.address || '—'
          })));
        }
      } catch (error) {
        console.error("Error fetching purchase data:", error);
        setLoadError(friendlyErrorMessage(error, 'ক্রয়ের তথ্য লোড করা যায়নি — আবার চেষ্টা করুন।'));
      } finally {
        setIsDataLoading(false);
      }
    };
    fetchData();
  }, [isDemoMode, activeBusiness?.id, retryTick]);

  const handleFinalizePurchase = async (data: any) => {
    // বাকি থাকলে সাপ্লায়ার তালিকা থেকে বাছাই আবশ্যক — নাহলে বাকি
    // মালিকহীন হয়ে যায়; পুরো নগদ হলে নাম ছাড়াও চলবে। ডেমোতে টাইপ
    // করা নামে নতুন সাপ্লায়ার তৈরি হয়; এরর বাংলায়।
    if (Number(data.dueAmount) > 0 && !data.partyId && !(isDemoMode && String(data.partyName || '').trim())) {
      throw new Error(isDemoMode
        ? 'বাকি আছে — সাপ্লায়ার তালিকা থেকে সিলেক্ট করুন, অথবা নাম লিখুন (নতুন সাপ্লায়ার তৈরি হবে)।'
        : 'বাকি আছে — সাপ্লায়ার তালিকা থেকে সিলেক্ট করুন।');
    }
    if (!isDemoMode && !activeBusiness?.id) throw new Error('ব্যবসা লোড হয়নি — ক্রয় সেভ করা যাবে না।');
    if (isDemoMode) {
      // ডেমো store: স্টক বাড়ে, বাকি সাপ্লায়ারের হিসাবে, নগদ ক্যাশবক্স থেকে যায়।
      demoRecordPurchase({
        isDepot: false,
        partyId: data.partyId || undefined,
        partyName: data.partyName || '',
        partyPhone: data.partyPhone || '',
        partyAddress: data.partyAddress || '',
        cart: data.cart,
        total: toMoney(data.finalTotal),
        paid: toMoney(data.cashReceived),
        discount: toMoney(data.discountVal),
        delivery: toMoney(data.deliveryVal),
        paymentMethod: data.paymentMethod || 'cash',
        bankName: data.bankName || '',
        receiptNo: data.receiptNo || '',
        challan: data.challan || '',
        batch: data.batch || '',
        remarks: data.remarks || '',
        transportPaidBy: data.transportPaidBy,
      });
      showAppToast('ক্রয় সম্পন্ন হয়েছে (ডেমো)!', 'success');
      onBack();
      return;
    }
    {
      let uploadedReceiptUrl = '';
      
           if (data.receiptImage) {
        const fileExt = data.receiptImage.name.split('.').pop();
        const fileName = `receipt-${activeBusiness?.id}-${Date.now()}.${fileExt}`;
        const { error: uploadError } = await supabase.storage.from('avatars').upload(fileName, data.receiptImage);
        // Step 2 item 4: রিসিপ্ট আপলোড ফেল করলে চুপচাপ এগিয়ে যাওয়া যাবে না —
        // ক্রয় RPC-এর আগেই থামা হয়, যাতে ছবি ছাড়া ক্রয় সেভ হয়ে সাকসেস না দেখায়।
        if (uploadError) {
          showAppToast(friendlyErrorMessage(uploadError, 'রিসিপ্টের ছবি আপলোড হয়নি — আবার চেষ্টা করুন।'), 'error');
          throw uploadError;
        }
        const { data: urlData } = supabase.storage.from('avatars').getPublicUrl(fileName);
        uploadedReceiptUrl = urlData.publicUrl; // এখানে urlData.publicUrl হবে
      }
      // Step 2 — MONEY: RPC-তে যাওয়ার আগে সব অঙ্ক পূর্ণ টাকায় গোল করা হয়।
      const itemsJson = data.cart.map((item: any) => {
        const quantity = clampQty(item.quantity);
        const rate = toMoney(item.rate);
        return { product_id: item.id, quantity, rate, total: quantity * rate };
      });

      const { error } = await supabase.rpc('create_purchase', {
        p_business_id: activeBusiness?.id,
        p_supplier_id: data.partyId || null,
        p_challan_no: data.challan,
        p_batch_no: data.batch,
        p_total_amount: toMoney(data.finalTotal),
        p_discount: toMoney(data.discountVal),
        p_delivery_charge: toMoney(data.deliveryVal),
        p_paid_amount: toMoney(data.cashReceived),
        p_due_amount: toMoney(data.dueAmount > 0 ? data.dueAmount : 0),
        p_payment_method: data.paymentMethod || 'cash',
        p_note: [data.remarks, data.bankName ? `(ব্যাংক: ${data.bankName})` : ''].filter(Boolean).join(' '),
        p_receipt_image_url: uploadedReceiptUrl,
        p_items: itemsJson
      });

      if (error) {
        showAppToast(friendlyErrorMessage(error, 'ক্রয় সেভ করা যায়নি — আবার চেষ্টা করুন।'), 'error');
        throw error;
      }
    }
    
    showAppToast('ক্রয় সফলভাবে সম্পন্ন হয়েছে!', 'success');
    onBack();
  };

  if (isDataLoading) {
    return (
      <div className="h-[100dvh] flex flex-col items-center justify-center bg-da-bg">
        <Loader2 className="animate-spin text-da-green mb-3" size={32}/>
        <p className="font-bold text-da-textMuted">ডেটা লোড হচ্ছে...</p>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="h-[100dvh] flex flex-col items-center justify-center bg-da-bg p-4">
        <p className="text-sm font-bold text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2 text-center max-w-sm">{loadError}</p>
        <LoadErrorState onRetry={() => setRetryTick(t => t + 1)} />
        <button onClick={onBack} className="mt-2 text-sm font-bold text-da-textMuted underline">ফিরে যান</button>
      </div>
    );
  }

  return (
    <TransactionEngine 
      mode="purchase"
      title="ক্রয়"
      partyLabel="সাপ্লায়ার"
      products={products}
      parties={suppliers}
      onBack={onBack}
      onFinalize={handleFinalizePurchase}
      allowTypedPartyCreate
    />
  );
}