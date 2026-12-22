import { useState, useEffect } from 'react';
import { Loader2 } from 'lucide-react';
import TransactionEngine, { fetchEngineData, type EngineProduct, type EngineParty } from '../components/TransactionEngine';
import { useAppContext } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { demoProducts, demoCustomers, demoDepotDealers, demoRecordSale, demoRecordExpense, demoForMode } from '../lib/demoData';
import { showAppToast } from '../components/PremiumToast';
import { toMoney, toSignedMoney, clampQty, toBangla, formatMoney, localDateStr } from '../lib/utils';

interface SaleProps {
  onBack: () => void;
  onNavigate: (screen: string) => void;
  isDepot?: boolean;
}

export default function SalePage({ onBack, onNavigate, isDepot = false }: SaleProps) {
  const { isDemoMode } = useAppContext();
  const { activeBusiness } = useAuth();

  const [isDataLoading, setIsDataLoading] = useState(true);
  const [products, setProducts] = useState<EngineProduct[]>([]);
  const [customers, setCustomers] = useState<EngineParty[]>([]);

  useEffect(() => {
    const fetchData = async () => {
      const bizId = activeBusiness?.id;
      if (!isDemoMode && !bizId) return;
      setIsDataLoading(true);

      try {
        if (isDemoMode) {
          setProducts(demoForMode(demoProducts, isDepot).map(p => ({
            id: p.id.toString(),
            name: p.name,
            category: p.category,
            company: p.company,
            stockQty: p.stock,
            rate: p.salePrice,
            unit: 'পিস',
            image_url: p.image_url
          })));
          // ডিপো বিক্রির পার্টি ডিলার — কাস্টমার নয়। ডেমোতেও ডিলার
          // তালিকাই দেখানো হয় (demoDepotDealers)।
          setCustomers(isDepot
            ? demoDepotDealers.map((d: any) => ({ id: d.id, name: d.name, phone: d.phone || '', address: d.area || '' }))
            : demoForMode(demoCustomers, false).map((c: any) => ({
              id: c.id,
              name: c.name,
              phone: c.phone || '',
              address: c.address || c.market_name || ''
            })));
        } else if (bizId) {
          const res = await fetchEngineData(
            bizId,
            // ডিপো বিক্রি ডিলারের কাছে যায় — পার্টি dealers টেবিল।
            isDepot ? 'dealers' : 'customers',
            'sale_price',
            isDepot
          );
          setProducts(res.products);
          setCustomers(res.parties);
        }
      } catch (error) {
        console.error("Data fetch error:", error);
      } finally {
        setIsDataLoading(false);
      }
    };
    fetchData();
  }, [isDemoMode, activeBusiness?.id, isDepot]);

  // Wave 3 (11) — ডিপো বিক্রি: create_sale RPC নয়। ডিপো বিক্রি ডিলারের
  // কাছে যায়, তাই বাকি customers.due_balance-এ নয়, dealers.due_balance
  // + depot_dealer_ledger-এ যায় (DepotDealerPage-র ট্রান্সফার-ফ্লোর মতো
  // একই ধাপ: sales + sale_items + ledger + ডিপো স্টক কমানো + ডিলারের
  // বাকি আপডেট, ক্ষতিপূরণমূলক রোলব্যাকসহ)। sales-এ dealer_id কলাম কোডে
  // প্রমাণিত নেই, তাই ডিলারের নাম note-এ লেখা হয় ("ডিলার: নাম | ...") —
  // খাতা/স্টক ইতিহাস সেই note থেকেই ডিলারের নাম দেখায়। sales.dealer_id
  // যোগ হলে (SQL draft, Wave 3) লিংকটি সরাসরি হবে।
  const handleFinalizeDepotSale = async (data: any) => {
    const dealerId = data.partyId;
    const dealerName = customers.find(c => c.id === dealerId)?.name || data.partyName || 'ডিলার';
    const paid = toMoney(data.cashReceived);
    const total = toMoney(data.finalTotal);
    // due ধনাত্মক = বাকি, ঋণাত্মক = অগ্রিম (বেশি জমা চুপচাপ ফেলা হয় না)।
    const due = total - paid;
    const today = localDateStr();

    // তাজা ডিলার বাকি + তাজা স্টক যাচাই (ইঞ্জিনের ক্যাপের ওপর ভরসা নয়)।
    const { data: dealerRow, error: dealerErr } = await supabase.from('dealers').select('due_balance').eq('id', dealerId).single();
    if (dealerErr || !dealerRow) throw new Error('ডিলারের তথ্য পাওয়া যায়নি: ' + (dealerErr?.message || ''));
    const prevDue = toSignedMoney((dealerRow as any).due_balance);

    const freshStock = new Map<string, number>();
    const qtyByProduct = new Map<string, number>();
    data.cart.forEach((item: any) => qtyByProduct.set(String(item.id), (qtyByProduct.get(String(item.id)) || 0) + clampQty(item.quantity)));
    for (const item of data.cart) {
      if (freshStock.has(String(item.id))) continue;
      const { data: prod, error: prodErr } = await supabase.from('products').select('depot_stock_quantity').eq('id', item.id).single();
      if (prodErr || !prod) throw new Error('পণ্যের স্টক পাওয়া যায়নি: ' + item.name);
      const avail = Number((prod as any).depot_stock_quantity || 0);
      const need = qtyByProduct.get(String(item.id)) || 0;
      if (need > avail) {
        showAppToast(`${item.name}: স্টকে আছে ${toBangla(avail)}টি — ${toBangla(need)}টি বিক্রি করা যাবে না`, 'error');
        throw new Error('insufficient depot stock');
      }
      freshStock.set(String(item.id), avail);
    }

    let saleId: string | null = null;
    let ledgerId: string | null = null;
    const changedStock: { id: string | number; prev: number }[] = [];
    try {
      // C-7: sales.dealer_id থাকলে সরাসরি লিংক; কলাম না থাকলে guard —
      // নোটের 'ডিলার: নাম' থেকেই পরে ডিলার খোঁজা হয় (SQL চালালে কলাম আসবে)।
      const saleRow: any = {
        business_id: activeBusiness?.id,
        is_depot: true,
        customer_id: null,
        dealer_id: dealerId,
        receipt_no: data.receiptNo || null,
        total_amount: total,
        discount: toMoney(data.discountVal),
        delivery_charge: toMoney(data.deliveryVal),
        paid_amount: paid,
        due_amount: Math.max(0, due),
        payment_method: data.paymentMethod || 'cash',
        bank_name: data.bankName || null,
        note: `ডিলার: ${dealerName} | রিসিপ্ট ${data.receiptNo || ''}`,
        sale_date: today
      };
      let { data: saleData, error: saleErr } = await supabase.from('sales').insert([saleRow]).select('id').single();
      if (saleErr && /dealer_id|bank_name|column|schema cache/i.test(String(saleErr.message))) {
        const { dealer_id: _dealer_id, bank_name: _bank_name, ...rest } = saleRow;
        ({ data: saleData, error: saleErr } = await supabase.from('sales').insert([rest]).select('id').single());
      }
      if (saleErr) throw saleErr;
      saleId = (saleData as any)?.id;

      const { error: itemsErr } = await supabase.from('sale_items').insert(
        data.cart.map((item: any) => ({
          sale_id: saleId,
          product_id: item.id,
          quantity: clampQty(item.quantity),
          rate: toMoney(item.rate),
          total: clampQty(item.quantity) * toMoney(item.rate)
        }))
      );
      if (itemsErr) throw itemsErr;

      const totalQty = data.cart.reduce((s: number, i: any) => s + clampQty(i.quantity), 0);
      const { data: ledData, error: ledErr } = await supabase.from('depot_dealer_ledger').insert([{
        business_id: activeBusiness?.id,
        dealer_id: dealerId,
        product_id: null,
        entry_type: 'transfer',
        is_damaged: false,
        quantity: totalQty,
        total_amount: total,
        paid_amount: paid,
        notes: `বিক্রি (${data.receiptNo || 'রিসিপ্ট'}) — ${data.cart.map((i: any) => i.name).join(', ')}`,
        entry_date: today
      }]).select('id').single();
      if (ledErr) throw ledErr;
      ledgerId = (ledData as any)?.id ?? null;

      for (const [prodId, need] of qtyByProduct) {
        const prev = freshStock.get(prodId) ?? 0;
        const { error: pErr } = await supabase.from('products').update({ depot_stock_quantity: prev - need }).eq('id', prodId);
        if (pErr) throw pErr;
        changedStock.push({ id: prodId, prev });
      }

      const newDue = prevDue + due;
      const { error: dErr } = await supabase.from('dealers').update({ due_balance: newDue }).eq('id', dealerId);
      if (dErr) throw dErr;
    } catch (stepErr: any) {
      if (ledgerId) await supabase.from('depot_dealer_ledger').delete().eq('id', ledgerId);
      if (saleId) {
        await supabase.from('sale_items').delete().eq('sale_id', saleId);
        await supabase.from('sales').delete().eq('id', saleId);
      }
      for (const s of changedStock) {
        await supabase.from('products').update({ depot_stock_quantity: s.prev }).eq('id', s.id);
      }
      throw stepErr;
    }

    // পরিবহন খরচ — আগের মতোই আলাদা ধাপ; ফেল করলে বিক্রি ফেরানো যায় না
    // বলে স্পষ্ট এরর, সাকসেস নয়। নোটে রিসিপ্টের রেফারেন্স থাকে (12e)।
    let transportExpenseFailed = false;
    if (data.transportPaidBy === 'depot' && Number(data.deliveryVal) > 0 && activeBusiness?.id) {
      const { error: expErr } = await supabase.from('expenses').insert([{
        business_id: activeBusiness.id,
        is_depot: true,
        expense_type: 'পরিবহন খরচ',
        for_whom: 'ড্রাইভার / গাড়ি ভাড়া',
        amount: toMoney(data.deliveryVal),
        note: `বিক্রির গাড়ি ভাড়া (রিসিপ্ট ${data.receiptNo || ''}, ডিলার: ${dealerName})${data.remarks ? ` — ${data.remarks}` : ''}`,
        date: today
      }]);
      if (expErr) transportExpenseFailed = true;
    }
    if (transportExpenseFailed) {
      showAppToast('বিক্রি সেভ হয়েছে, কিন্তু গাড়ি ভাড়ার খরচ সেভ হয়নি — খরচের খাতায় আবার যোগ করুন।', 'error');
    } else if (due < 0) {
      showAppToast(`বিক্রি সফল হয়েছে! বেশি ${formatMoney(-due)} অগ্রিম হিসাবে ডিলারের হিসাবে জমা হয়েছে।`, 'success');
    } else {
      showAppToast('বিক্রি সফলভাবে সম্পন্ন হয়েছে!', 'success');
    }
    onBack();
  };

  const handleFinalizeSale = async (data: any) => {
    // ডিপো বিক্রিতে ডিলার তালিকা থেকে বাছাই আবশ্যক — শুধু নাম টাইপ
    // করলে partyId থাকে না, আর তখন বাকি কার হিসাবে যাবে তা জানা যায় না।
    if (isDepot && !data.partyId) {
      throw new Error('ডিলার সিলেক্ট করুন — নাম টাইপ করলে চলবে না, তালিকা থেকে বাছুন।');
    }
    // বাকি বিক্রি: রিয়েলে কাস্টমার সিলেক্ট আবশ্যক (আচরণ অপরিবর্তিত);
    // ডেমোতে টাইপ করা নামে নতুন কাস্টমার তৈরি হয়। এরর বাংলায় —
    // আগে ইংরেজি "customer not selected for due sale" দেখাত।
    if (!isDepot && Number(data.dueAmount) > 0 && !data.partyId && !(isDemoMode && String(data.partyName || '').trim())) {
      throw new Error(isDemoMode
        ? 'বাকি আছে — কাস্টমার তালিকা থেকে সিলেক্ট করুন, অথবা নাম লিখুন (নতুন কাস্টমার তৈরি হবে)।'
        : 'বাকি আছে — কাস্টমার তালিকা থেকে সিলেক্ট করুন।');
    }
    if (!isDemoMode && !activeBusiness?.id) {
      throw new Error('ব্যবসা লোড হয়নি — বিক্রি সেভ করা যাবে না।');
    }
    if (isDemoMode) {
      // ডেমো store-এ সত্যিই লেখা হয়: স্টক কমে, বাকি/অগ্রিম পার্টির
      // হিসাবে যায়, নগদ ক্যাশবক্সে ওঠে, খাতা/ড্যাশবোর্ড/রিপোর্ট বদলায়।
      demoRecordSale({
        isDepot,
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
        remarks: data.remarks || '',
        transportPaidBy: data.transportPaidBy,
      });
      // দোকান বিক্রির পরিবহন খরচ ডেমোতেও খরচ হিসাবে ওঠে
      // (demoRecordSale শুধু ডিপোর পরিবহন লেখে)।
      if (!isDepot && data.transportPaidBy === 'depot' && toMoney(data.deliveryVal) > 0) {
        demoRecordExpense({
          isDepot: false, reason: 'পরিবহন খরচ', amount: toMoney(data.deliveryVal),
          forWhom: 'ড্রাইভার / গাড়ি ভাড়া',
          note: `বিক্রির গাড়ি ভাড়া (রিসিপ্ট ${data.receiptNo || ''})${data.remarks ? ` (${data.remarks})` : ''}`,
        });
      }
      showAppToast('বিক্রি সফলভাবে সম্পন্ন হয়েছে (ডেমো)!', 'success');
      onBack();
      return;
    }
    if (isDepot) {
      await handleFinalizeDepotSale(data);
      return;
    }
    let transportExpenseFailed = false;
    {
      // Step 2 — MONEY: RPC-তে যাওয়ার আগে সব অঙ্ক পূর্ণ টাকায় গোল করা হয়।
      const itemsJson = data.cart.map((item: any) => {
        const quantity = clampQty(item.quantity);
        const rate = toMoney(item.rate);
        return { product_id: item.id, quantity, rate, total: quantity * rate };
      });

      const { error } = await supabase.rpc('create_sale', {
        p_business_id: activeBusiness?.id,
        p_customer_id: data.partyId || null,
        p_total_amount: toMoney(data.finalTotal),
        p_discount: toMoney(data.discountVal),
        p_delivery_charge: toMoney(data.deliveryVal),
        p_paid_amount: toMoney(data.cashReceived),
        p_due_amount: toMoney(data.dueAmount > 0 ? data.dueAmount : 0),
        p_payment_method: data.paymentMethod || 'cash',
        p_note: [data.remarks, data.bankName ? `(ব্যাংক: ${data.bankName})` : ''].filter(Boolean).join(' '),
        p_items: itemsJson,
        p_is_depot: isDepot
      });

      if (error) {
        showAppToast("সেভ করতে সমস্যা: " + error.message, 'error');
        throw error;
      }

      // Step 2 item 4: দ্বিতীয় ধাপ (পরিবহন খরচ) ফেল করলে সাকসেস দেখানো যাবে না।
      // বিক্রি RPC-তে ইতিমধ্যে সেভ হয়েছে — সেটা ফেরানো যায় না; তাই ভুল টোস্টের বদলে
      // স্পষ্ট এরর দেখিয়ে জানানো হয় যে খরচের এন্ট্রিটা হয়নি।
      // এই পথে পৌঁছানো মানেই দোকান বিক্রি (ডিপো আগেই আলাদা হ্যান্ডলারে
      // গেছে) — শর্তে isDepot থাকায় দোকানের পরিবহন খরচ কখনোই সেভ
      // হতো না। ইঞ্জিন বিক্রিতে ভাড়া থাকলে transportPaidBy='depot' দেয়।
      if (!isDepot && data.transportPaidBy === 'depot' && Number(data.deliveryVal) > 0 && activeBusiness?.id) {
        const { error: expErr } = await supabase.from('expenses').insert([{
          business_id: activeBusiness.id,
          is_depot: false,
          expense_type: 'পরিবহন খরচ',
          for_whom: 'ড্রাইভার / গাড়ি ভাড়া',
          amount: toMoney(data.deliveryVal),
          note: `বিক্রির গাড়ি ভাড়া (রিসিপ্ট ${data.receiptNo || ''})${data.remarks ? ` (${data.remarks})` : ''}`,
          date: localDateStr()
        }]);
        if (expErr) transportExpenseFailed = true;
      }
    }
    if (transportExpenseFailed) {
      showAppToast('বিক্রি সেভ হয়েছে, কিন্তু গাড়ি ভাড়ার খরচ সেভ হয়নি — খরচের খাতায় আবার যোগ করুন।', 'error');
    } else {
      showAppToast('বিক্রি সফলভাবে সম্পন্ন হয়েছে!', 'success');
    }
    onBack();
  };

  if (isDataLoading) {
    return (
      <div className="h-[100dvh] flex flex-col items-center justify-center bg-da-bg">
        <Loader2 className="animate-spin text-da-green mb-3" size={32} />
        <p className="font-bold text-da-textMuted">ডেটা লোড হচ্ছে...</p>
      </div>
    );
  }

  return (
    <TransactionEngine
      mode="sale"
      title="বিক্রয়"
      partyLabel={isDepot ? 'ডিলার' : 'কাস্টমার'}
      products={products}
      parties={customers}
      onBack={onBack}
      onNavigate={onNavigate}
      onFinalize={handleFinalizeSale}
      allowTypedPartyCreate={!isDepot}
    />
  );
}