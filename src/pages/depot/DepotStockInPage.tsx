import { useState, useEffect } from 'react';
import { Loader2, X, Gift, Trash2 } from 'lucide-react';
import TransactionEngine, { fetchEngineData, type EngineProduct, type EngineParty } from '../../components/TransactionEngine';
import { useAppContext } from '../../context/AppContext';
import { showAppToast } from '../../components/PremiumToast';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';
import { dedupeNamed } from '../../lib/db';
import { toBangla, toMoney, toSignedMoney, clampQty, formatMoney } from '../../lib/utils';
import { demoProducts, demoCompaniesList, demoRecordPurchase, demoRecordBonus, demoCompanyPawnaNet } from '../../lib/demoData';

interface Props { onBack: () => void; }

// আপডেট ২ — পাওনা খাতের category ম্যাপ (DepotCompanyPage-এর একই মডেল):
// legacy entry_type 'commission' = ton_commission, 'direct_delivery' ও
// 'payment' নিজের category-তেই পড়ে। পাওনা মোট = পাওনা খাতের যোগফল
// − goods_receipt offset।
const PAWNA_CATEGORIES = ['ton_commission', 'fixed_commission', 'rent', 'depot_rent', 'loading', 'manager_salary', 'damage_return'];
const ledgerCategory = (row: any): string => {
  if (row?.category) return String(row.category);
  if (row?.entry_type === 'commission') return 'ton_commission';
  return String(row?.entry_type || '');
};
const pawnaNetOf = (rows: any[]): number => {
  let pawna = 0;
  let offset = 0;
  (rows || []).forEach((r: any) => {
    const cat = ledgerCategory(r);
    if (PAWNA_CATEGORIES.includes(cat)) pawna += Number(r.amount || 0);
    else if (cat === 'goods_receipt') offset += Number(r.amount || 0);
  });
  return pawna - offset;
};

const columnMissingError = (error: any): string => {
  const msg = String(error?.message || error || '');
  if (/category|payment_method|period_key|monthly_|weight_kg/.test(msg) || error?.code === 'PGRST204' || error?.code === '42703') {
    return 'ডাটাবেজে আপডেট ২-এর কলাম এখনো যোগ হয়নি — supabase/migrations/update2-company.sql চালানোর পর আবার চেষ্টা করুন। মূল এরর: ' + msg;
  }
  return msg;
};

export default function DepotStockInPage({ onBack }: Props) {
  const { isDemoMode } = useAppContext();
  const { activeBusiness, businesses } = useAuth();
  // ধাপ ২: প্রোডাক্ট/ক্যাটাগরি/কোম্পানি কমন — মালিকের সব ব্যবসা।
  const allBizIds = businesses.length > 0 ? businesses.map(b => b.id) : (activeBusiness?.id ? [activeBusiness.id] : []);

  const [isDataLoading, setIsDataLoading] = useState(true);
  const [noBusiness, setNoBusiness] = useState(false);
  const [products, setProducts] = useState<EngineProduct[]>([]);
  const [suppliers, setSuppliers] = useState<EngineParty[]>([]);
  // আপডেট ২ — মাল গ্রহণে কোম্পানি বাছাই (ব্যালান্স/কমিশন ledger-এর জন্য)।
  const [companies, setCompanies] = useState<any[]>([]);
  const [companyId, setCompanyId] = useState('');
  const [companyPawnaNet, setCompanyPawnaNet] = useState<number | null>(null);

  // বোনাস ধাপ (মাল গ্রহণ সফল হলে)।
  const [bonusStep, setBonusStep] = useState<'ask' | 'cart' | null>(null);
  const [bonusCart, setBonusCart] = useState<{ productId: string; quantity: string }[]>([{ productId: '', quantity: '1' }]);
  const [isSavingBonus, setIsSavingBonus] = useState(false);
  // M-10: বোনাস কোন কোম্পানির — মাল গ্রহণের কোম্পানিতেই আটকানো থাকে।
  const [bonusCompanyId, setBonusCompanyId] = useState('');
  const [bonusCompanyName, setBonusCompanyName] = useState('');

  // Wave 2 (7k) + আপডেট ২: কোম্পানি/সাপ্লায়ার প্রোফাইলের "মাল গ্রহণ"
  // বাটন থেকে আসা কনটেক্সট (sessionStorage, একবারই পড়া হয়) — companyId
  // থাকলে সেটা, না হলে পুরোনো companyName মিলিয়ে কোম্পানি preselect হয়।
  const [stockInCtx] = useState<{ supplierId?: string; companyId?: string; companyName?: string } | null>(() => {
    try {
      const raw = sessionStorage.getItem('depot_stockin_ctx');
      if (raw) { sessionStorage.removeItem('depot_stockin_ctx'); return JSON.parse(raw); }
    } catch { /* ignore */ }
    return null;
  });

  useEffect(() => {
    const load = async () => {
      if (!isDemoMode && !activeBusiness?.id) { setIsDataLoading(false); setNoBusiness(true); return; }
      setIsDataLoading(true);
      setNoBusiness(false);
      try {
        if (isDemoMode) {
          setProducts(demoProducts.map(p => ({ id: p.id.toString(), name: p.name, category: p.category, company: p.company, stockQty: p.stock, rate: p.purchasePrice, unit: 'পিস', image_url: p.image_url, weightKg: Number((p as any).weight_kg || 0) })));
          setSuppliers(demoCompaniesList.map(c => ({ id: c.id, name: c.name, phone: c.phone || '', address: c.address || '' })));
          setCompanies(demoCompaniesList as any[]);
        } else if (activeBusiness?.id) {
          const [res, compRes] = await Promise.all([
            fetchEngineData(activeBusiness.id, 'suppliers', 'purchase_price', allBizIds, true),
            supabase.from('companies').select('*').in('business_id', allBizIds).is('deleted_at', null).order('name'),
          ]);
          setProducts(res.products);
          setSuppliers(res.parties);
          if (compRes.error) throw compRes.error;
          setCompanies(dedupeNamed(compRes.data || [], activeBusiness.id));
        }
      } catch (error) { console.error(error); } finally { setIsDataLoading(false); }
    };
    load();
  }, [isDemoMode, activeBusiness?.id]);

  // প্রোফাইল থেকে আসা কোম্পানি preselect (companyId আগে, তারপর নাম)।
  useEffect(() => {
    if (companyId || companies.length === 0) return;
    const byId = stockInCtx?.companyId ? companies.find(c => String(c.id) === String(stockInCtx.companyId)) : null;
    const byName = !byId && stockInCtx?.companyName ? companies.find(c => c.name === stockInCtx.companyName) : null;
    const found = byId || byName;
    if (found) setCompanyId(String(found.id));
  }, [companies, stockInCtx, companyId]);

  const selectedCompany = companies.find(c => String(c.id) === String(companyId)) || null;

  // নির্বাচিত কোম্পানির বর্তমান পাওনা (preview) — রিয়েলে ledger থেকে।
  useEffect(() => {
    let cancelled = false;
    const loadPawna = async () => {
      if (!companyId) { setCompanyPawnaNet(null); return; }
      if (isDemoMode) { setCompanyPawnaNet(demoCompanyPawnaNet(companyId)); return; }
      if (!activeBusiness?.id) return;
      const { data, error } = await supabase.from('depot_company_ledger').select('*')
        .eq('business_id', activeBusiness.id).eq('company_id', companyId);
      if (!cancelled) setCompanyPawnaNet(error ? null : pawnaNetOf(data || []));
    };
    loadPawna();
    return () => { cancelled = true; };
  }, [companyId, isDemoMode, activeBusiness?.id]);

  const handleFinalizeStockIn = async (data: any) => {
    const finalTotal = toMoney(data.finalTotal);
    const totalWeightKg = Number(data.totalWeightKg || 0);
    const totalTon = totalWeightKg / 1000;
    // টন কমিশন: দুই ধাপের বিদ্যমান rate, পুরো টনের ওপর, পূর্ণ টাকা।
    const commissionRate = selectedCompany
      ? (totalTon <= 100 ? Number(selectedCompany.commission_rate_upto_100 || 0) : Number(selectedCompany.commission_rate_above_100 || 0))
      : 0;
    const tonCommission = toMoney(totalTon * commissionRate);

    if (selectedCompany && tonCommission <= 0) {
      // M-8: টন কমিশন নীরবে ০ হবে না — কারণসহ সতর্কবার্তা।
      const reason = totalWeightKg <= 0
        ? 'পণ্যের ওজন (weight_kg) সেট করা নেই'
        : 'কোম্পানির টন কমিশন রেট সেট করা নেই';
      showAppToast(`সতর্কতা: ${reason} — এই মাল গ্রহণে টন কমিশন ৳০ বসবে।`, 'error');
    }
    if (isDemoMode) {
      // ডেমোতে পার্টি তালিকাই কোম্পানি তালিকা — ওখান থেকে বাছলেও
      // সেটা কোম্পানির হিসাবেই যাবে, আলাদা সাপ্লায়ার তৈরি হবে না।
      const effectiveCompany = selectedCompany
        || companies.find(c => String(c.id) === String(data.partyId || ''))
        || null;
      setBonusCompanyId(effectiveCompany ? String(effectiveCompany.id) : '');
      setBonusCompanyName(effectiveCompany?.name || '');
      // ডেমো store-এ সত্যিই লেখা হয়: স্টক বাড়ে, কোম্পানি/সাপ্লায়ারের
      // বাকি ও পাওনা (টন কমিশনসহ) বদলায়, পরিবহন ভাড়া ক্যাশে ওঠে।
      demoRecordPurchase({
        isDepot: true,
        partyId: data.partyId || undefined,
        partyName: data.partyName || '',
        partyPhone: data.partyPhone || '',
        partyAddress: data.partyAddress || '',
        companyId: effectiveCompany ? String(effectiveCompany.id) : undefined,
        companyName: effectiveCompany?.name || '',
        cart: data.cart,
        total: finalTotal,
        paid: 0,
        discount: toMoney(data.discountVal),
        delivery: toMoney(data.deliveryVal),
        receiptNo: data.receiptNo || '',
        challan: data.challan || '',
        batch: data.batch || '',
        remarks: data.remarks || '',
        transportPaidBy: data.transportPaidBy,
        tonCommission,
        totalTon,
      });
      // বোনাস ধাপের পণ্য-তালিকা ও কোম্পানি ব্যালান্স তাজা থাকে।
      setProducts(demoProducts.map(p2 => ({ id: p2.id.toString(), name: p2.name, category: p2.category, company: p2.company, stockQty: p2.stock, rate: p2.purchasePrice, unit: 'পিস', image_url: p2.image_url, weightKg: Number((p2 as any).weight_kg || 0) })));
      setCompanies([...(demoCompaniesList as any[])]);
      if (effectiveCompany) setCompanyPawnaNet(demoCompanyPawnaNet(String(effectiveCompany.id)));
      showAppToast(
        selectedCompany
          ? `স্টক ইন সফল (ডেমো)! মোট ৳${toBangla(finalTotal)} — ওজন ${toBangla(Math.round(totalWeightKg * 100) / 100)} কেজি (${toBangla(Math.round(totalTon * 1000) / 1000)} টন), সম্ভাব্য টন কমিশন ৳${toBangla(tonCommission)}।`
          : 'স্টক ইন সফলভাবে সম্পন্ন হয়েছে (ডেমো)!',
        'success',
      );
      setBonusStep('ask');
      return;
    }

    if (!activeBusiness?.id) throw new Error('ব্যবসা নির্বাচিত হয়নি');

    const itemsJson = data.cart.map((item: any) => {
      const quantity = clampQty(item.quantity);
      const rate = toMoney(item.rate);
      return { product_id: item.id, quantity, rate, total: quantity * rate };
    });

    // C-5: কোম্পানি সিলেক্ট থাকলে দায় একটাই — কোম্পানি ব্যালেন্স।
    // সাপ্লায়ারও সিলেক্ট থাকলেও purchase-এ supplier বসে না (দ্বিগুণ দায়
    // নয়); নোটে কোম্পানি-মার্কার থাকে যাতে পরে purchase খুঁজে
    // due_amount=0 + company_id বসানো যায় (কলাম না থাকলেও মার্কারই
    // লিংক)। কোম্পানি না থাকলে আগের মতো সাপ্লায়ার বাকি।
    const companyMarker = selectedCompany
      ? ` [কোম্পানি-হিসাব: id=${selectedCompany.id};name=${selectedCompany.name}]`
      : '';
    const { error } = await supabase.rpc('create_purchase', {
      p_business_id: activeBusiness.id,
      p_supplier_id: selectedCompany ? null : (data.partyId || null),
      p_total_amount: finalTotal,
      p_discount: toMoney(data.discountVal),
      p_delivery_charge: toMoney(data.deliveryVal),
      p_paid_amount: 0,
      p_due_amount: finalTotal,
      p_payment_method: 'cash',
      p_note: `${data.remarks || ''}${companyMarker}`.trim() || null,
      p_items: itemsJson,
      p_challan_no: data.challan || null,
      p_batch_no: data.batch || null,
      p_receipt_image_url: null,
      p_is_depot: true
    });

    if (error) {
      showAppToast("সেভ করতে সমস্যা: " + error.message, 'error');
      throw error;
    }

    // C-5: কোম্পানির মাল হলে purchase-এর due দ্বিতীয় দায় নয় — মার্কার
    // দিয়ে row খুঁজে due_amount=0 করা হয়; company_id কলাম থাকলে তাও
    // বসে (না থাকলে guard — মার্কারই লিংক, SQL চালালে কলাম আসবে)।
    let purchaseLinkFailed = false;
    let linkedPurchaseId: string | null = null;
    if (selectedCompany) {
      try {
        const { data: purRows, error: purErr } = await supabase.from('purchases')
          .select('id, note, total_amount, created_at')
          .eq('business_id', activeBusiness.id)
          .ilike('note', `%[কোম্পানি-হিসাব: id=${selectedCompany.id}%`)
          .order('created_at', { ascending: false })
          .limit(5);
        if (purErr) throw purErr;
        const pur = (purRows || []).find((r: any) => toMoney(r.total_amount) === finalTotal) || (purRows || [])[0];
        if (!pur) throw new Error('purchase রেকর্ড খুঁজে পাওয়া যায়নি');
        linkedPurchaseId = pur.id;
        const { error: dueErr } = await supabase.from('purchases')
          .update({ due_amount: 0 }).eq('id', pur.id);
        if (dueErr) throw dueErr;
        const { error: compColErr } = await supabase.from('purchases')
          .update({ company_id: selectedCompany.id }).eq('id', pur.id);
        if (compColErr && !/company_id|column|schema cache/i.test(String(compColErr.message))) {
          throw compColErr;
        }
      } catch (linkErr) {
        console.error('purchase-company link failed:', linkErr);
        purchaseLinkFailed = true;
      }
    }

    // RPC সফল — এরপরের ধাপ (পরিবহন ক্যাশ / কোম্পানি ledger) ফেল করলে
    // পুরো সাফল্য দাবি করা হয় না; স্পষ্ট এরর দেখিয়ে ফিরে যাওয়া হয়
    // (RPC-র স্টক-ইন ফেরানো যায় না, আবার সেভ করলে ডুপ্লিকেট হতো)।
    let transportCashFailed = false;
    if (data.transportPaidBy === 'company' && Number(data.deliveryVal) > 0) {
      const { error: cbErr } = await supabase.from('cashbox_transactions').insert([{
        business_id: activeBusiness.id,
        is_depot: true,
        tx_type: 'transport_in',
        title: 'কোম্পানি থেকে প্রাপ্ত গাড়ি ভাড়া',
        amount: toMoney(data.deliveryVal),
        is_income: true,
        note: data.challan
          ? `স্টক-ইন পরিবহন ভাড়া (চালান ${data.challan}${data.receiptNo ? `, রিসিপ্ট ${data.receiptNo}` : ''})${data.remarks ? ` — ${data.remarks}` : ''}`
          : (data.receiptNo ? `স্টক-ইন পরিবহন ভাড়া (রিসিপ্ট ${data.receiptNo})${data.remarks ? ` — ${data.remarks}` : ''}` : (data.remarks || 'স্টক-ইন পরিবহন ভাড়া')),
        tx_date: new Date().toISOString().split('T')[0]
      }]);
      if (cbErr) transportCashFailed = true;
    }

    // কোম্পানি নির্বাচিত থাকলে মালের দাম প্রথমে অগ্রিম থেকে, তারপর
    // পাওনা থেকে কাটে; বাকিটা কোম্পানির বাকিতে যোগ হয়।
    let ledgerFailed: string | null = null;
    if (selectedCompany) {
      try {
        const [{ data: compRow, error: compErr }, { data: ledgerRows, error: ledErr }] = await Promise.all([
          supabase.from('companies').select('due_balance').eq('id', selectedCompany.id).single(),
          supabase.from('depot_company_ledger').select('*').eq('business_id', activeBusiness.id).eq('company_id', selectedCompany.id),
        ]);
        if (compErr) throw compErr;
        if (ledErr) throw ledErr;
        const due = toSignedMoney((compRow as any)?.due_balance);
        const pawnaNet = pawnaNetOf(ledgerRows || []);
        const advanceUsed = Math.min(finalTotal, Math.max(-due, 0));
        const receivableUsed = Math.min(finalTotal - advanceUsed, Math.max(pawnaNet, 0));
        const excess = finalTotal - advanceUsed - receivableUsed;
        const dueNew = due + advanceUsed + excess;
        const today = new Date().toISOString().split('T')[0];

        const { error: grErr } = await supabase.from('depot_company_ledger').insert([{
          business_id: activeBusiness.id,
          company_id: selectedCompany.id,
          dealer_id: null,
          product_id: null,
          entry_type: 'goods_receipt',
          category: 'goods_receipt',
          quantity: 0,
          amount: receivableUsed,
          notes: `মাল গ্রহণ: মোট দাম ৳${finalTotal} | অগ্রিম থেকে ৳${advanceUsed} | পাওনা থেকে ৳${receivableUsed} | অতিরিক্ত বাকি ৳${excess}${data.challan ? ` | চালান ${data.challan}` : ''}`,
          entry_date: today,
        }]);
        if (grErr) throw grErr;

        if (tonCommission > 0) {
          const tcRow: any = {
            business_id: activeBusiness.id,
            company_id: selectedCompany.id,
            dealer_id: null,
            product_id: null,
            entry_type: 'commission',
            category: 'ton_commission',
            quantity: Math.round(totalTon * 1000) / 1000,
            amount: tonCommission,
            notes: `টন কমিশন: ${Math.round(totalWeightKg * 100) / 100} কেজি (${Math.round(totalTon * 1000) / 1000} টন) × ৳${commissionRate}/টন`,
            entry_date: today,
            reference_key: `stockin:${data.challan || ''}:${finalTotal}:${Math.round(totalWeightKg * 100) / 100}`,
          };
          let { error: tcErr } = await supabase.from('depot_company_ledger').insert([tcRow]);
          if (tcErr && /reference_key|column|schema cache/i.test(String(tcErr.message))) {
            // SQL (reference_key) এখনো চলেনি — কলাম ছাড়া বসে, তবে
            // ডুপ্লিকেট আটকানো তখন শুধু ম্যানুয়াল সতর্কবার্তায়।
            const { reference_key: _reference_key, ...rest } = tcRow;
            ({ error: tcErr } = await supabase.from('depot_company_ledger').insert([rest]));
          }
          if (tcErr && tcErr.code !== '23505') throw tcErr;
          if (tcErr?.code === '23505') {
            showAppToast('এই মাল গ্রহণের টন কমিশন আগেই বসেছে — দ্বিগুণ বসানো হয়নি।', 'error');
          }
        }

        const { error: updErr } = await supabase.from('companies').update({ due_balance: dueNew }).eq('id', selectedCompany.id);
        if (updErr) throw updErr;
        // এডিট/ডিলিটে সঠিক উল্টো হিসাবের জন্য অঙ্কগুলো purchase নোটের
        // মার্কারে লিখে রাখা হয় (অগ্রিম/পাওনা/অতিরিক্ত বাকি)।
        if (linkedPurchaseId) {
          const { data: purRow } = await supabase.from('purchases').select('note').eq('id', linkedPurchaseId).single();
          const baseNote = String((purRow as any)?.note || '').replace(/;advance=\d+;pawna=\d+;excess=\d+/, '');
          await supabase.from('purchases').update({
            note: baseNote.replace(']', `;advance=${advanceUsed};pawna=${receivableUsed};excess=${excess}]`),
          }).eq('id', linkedPurchaseId);
        }
        setCompanies(prev => prev.map(c => String(c.id) === String(selectedCompany.id) ? { ...c, due_balance: dueNew } : c));
      } catch (err: any) {
        ledgerFailed = columnMissingError(err);
      }
    }

    setBonusCompanyId(selectedCompany ? String(selectedCompany.id) : '');
    setBonusCompanyName(selectedCompany?.name || '');
    if (transportCashFailed || ledgerFailed || purchaseLinkFailed) {
      const parts: string[] = [];
      if (ledgerFailed) parts.push(`কোম্পানি ব্যালান্স/কমিশন ledger হয়নি (${ledgerFailed}) — কোম্পানি প্রোফাইল থেকে হিসাব মিলিয়ে নিন`);
      if (transportCashFailed) parts.push('পরিবহন ভাড়ার ক্যাশ এন্ট্রি হয়নি — ক্যাশবক্সে আবার যোগ করুন');
      if (purchaseLinkFailed) parts.push('purchase-এর বাকি কোম্পানির হিসাবে মেলানো যায়নি — বাকির খাতায় দুইবার দেখালে কোম্পানি প্রোফাইল থেকে মিলিয়ে নিন');
      showAppToast('স্টক ইন সেভ হয়েছে, কিন্তু ' + parts.join('; ') + '।', 'error');
      // M-10: মাঝপথে ব্যর্থ হলেও বোনাসের সুযোগ বাদ যাবে না।
      setBonusStep('ask');
      return;
    }

    showAppToast('স্টক ইন সফলভাবে সম্পন্ন হয়েছে!', 'success');
    setBonusStep('ask');
  };

  // বোনাস গ্রহণ: bonus_entries inward (company_id) + bonus_items +
  // ডিপো স্টক বাড়ে; মাঝপথে ফেল করলে ক্ষতিপূরণমূলক rollback।
  const handleSaveBonus = async () => {
    const lines = bonusCart
      .filter(l => l.productId)
      .map(l => ({ productId: l.productId, quantity: clampQty(l.quantity) }));
    if (lines.length === 0) return showAppToast('অন্তত একটি বোনাস পণ্য যোগ করুন', 'error');
    const bonusCompany = bonusCompanyId || companyId;
    if (!bonusCompany) return showAppToast('বোনাসের জন্য কোম্পানি নির্বাচন করুন (মাল গ্রহণে কোম্পানি বাছাই করুন)', 'error');

    setIsSavingBonus(true);
    let entryId: string | null = null;
    const insertedItemIds: string[] = [];
    const prevStocks = new Map<string, number>();
    try {
      if (isDemoMode) {
        const bonusComp = companies.find(c => String(c.id) === String(bonusCompany));
        demoRecordBonus({
          entryType: 'inward',
          companyId: String(bonusCompany),
          companyName: bonusCompanyName || bonusComp?.name || '',
          items: lines.map(l => ({ productId: l.productId, quantity: l.quantity })),
          note: 'মাল গ্রহণের সঙ্গে বোনাস',
        });
        showAppToast('বোনাস গ্রহণ সফল হয়েছে (ডেমো)!', 'success');
        setBonusStep(null);
        onBack();
        return;
      }
      if (!activeBusiness?.id) throw new Error('ব্যবসা নির্বাচিত হয়নি');

      const { data: freshRows, error: freshErr } = await supabase.from('products')
        .select('id, depot_stock_quantity').in('id', lines.map(l => l.productId));
      if (freshErr) throw freshErr;
      const freshMap = new Map<string, number>((freshRows || []).map((r: any) => [String(r.id), Number(r.depot_stock_quantity || 0)]));

      const { data: newEntry, error: entryErr } = await supabase.from('bonus_entries').insert([{
        business_id: activeBusiness.id,
        entry_type: 'inward',
        company_id: bonusCompany,
        dealer_id: null,
        date: new Date().toISOString().split('T')[0],
        note: 'মাল গ্রহণের সঙ্গে বোনাস',
      }]).select().single();
      if (entryErr) throw entryErr;
      entryId = (newEntry as any)?.id ?? null;

      for (const line of lines) {
        const { data: itData, error: itErr } = await supabase.from('bonus_items').insert([{
          bonus_entry_id: entryId,
          product_id: line.productId,
          quantity: line.quantity,
        }]).select('id').single();
        if (itErr) throw itErr;
        if ((itData as any)?.id) insertedItemIds.push((itData as any).id);

        const prevStock = freshMap.get(String(line.productId)) ?? 0;
        if (!prevStocks.has(String(line.productId))) prevStocks.set(String(line.productId), prevStock);
        const { error: pErr } = await supabase.from('products')
          .update({ depot_stock_quantity: prevStock + line.quantity }).eq('id', line.productId);
        if (pErr) throw pErr;
        freshMap.set(String(line.productId), prevStock + line.quantity);
      }

      showAppToast('বোনাস গ্রহণ সফল হয়েছে!', 'success');
      setBonusStep(null);
      onBack();
    } catch (err: any) {
      for (const id of insertedItemIds) await supabase.from('bonus_items').delete().eq('id', id);
      if (entryId) await supabase.from('bonus_entries').delete().eq('id', entryId);
      for (const [prodId, prev] of prevStocks) {
        await supabase.from('products').update({ depot_stock_quantity: prev }).eq('id', prodId);
      }
      showAppToast('বোনাস সেভ করতে সমস্যা: ' + (err?.message || err), 'error');
    } finally {
      setIsSavingBonus(false);
    }
  };

  if (isDataLoading) {
    return <div className="h-[100dvh] flex flex-col items-center justify-center bg-da-depotBg"><Loader2 className="animate-spin text-da-depotBlue mb-3" size={32}/><p className="font-bold text-da-textMuted">ডেটা লোড হচ্ছে...</p></div>;
  }

  if (noBusiness) {
    return (
      <div className="h-[100dvh] flex flex-col items-center justify-center bg-da-depotBg p-4">
        <p className="font-bold text-da-textDark mb-1">কোনো ব্যবসা নির্বাচিত হয়নি</p>
        <p className="text-sm text-da-textMuted mb-4 text-center">স্টক ইন করতে প্রথমে একটি ডিপো ব্যবসা নির্বাচন করুন।</p>
        <button onClick={onBack} className="bg-da-depotNavy text-white px-5 py-2.5 rounded-xl font-bold active:scale-95 transition">ফিরে যান</button>
      </div>
    );
  }

  const companyDue = Math.round(Number(selectedCompany?.due_balance || 0));

  return (
    <div className="bg-da-depotBg">
      {/* আপডেট ২ — কোম্পানি বাছাই + ওজন/কমিশন preview (হার ও পাওনা) */}
      <div className="max-w-5xl mx-auto px-2.5 sm:px-4 pt-2.5">
        <div className="bg-white border border-gray-300 rounded-xl shadow-sm p-2.5 flex flex-col gap-1.5">
          <label className="text-[11px] font-bold text-gray-500">কোম্পানি (মাল যার কাছ থেকে এসেছে)</label>
          <select value={companyId} onChange={e => setCompanyId(e.target.value)} className="w-full border border-gray-300 rounded-lg p-2 text-sm outline-none focus:border-da-depotNavy bg-white">
            <option value="">-- কোম্পানি ছাড়া (শুধু স্টক ইন) --</option>
            {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          {selectedCompany && (
            <p className="text-[11px] font-bold text-gray-600">
              {companyDue < 0 ? `অগ্রিম জমা: ৳${toBangla(Math.abs(companyDue))}` : `কোম্পানিকে বাকি: ৳${toBangla(companyDue)}`}
              {companyPawnaNet !== null && <> | পাওনা (নিট{companyPawnaNet < 0 ? ' ঋণাত্মক' : ''}): ৳{formatMoney(companyPawnaNet)}</>}
              {' '}| টন কমিশন হার: ১০০ টন পর্যন্ত ৳{formatMoney(Number(selectedCompany.commission_rate_upto_100 || 0))}/টন, বেশি হলে ৳{formatMoney(Number(selectedCompany.commission_rate_above_100 || 0))}/টন
              {' '}| মালের দাম প্রথমে অগ্রিম, তারপর পাওনা থেকে কাটবে
            </p>
          )}
        </div>
      </div>

      <TransactionEngine
        mode="purchase"
        title="স্টক ইন"
        partyLabel="সাপ্লায়ার"
        products={products}
        parties={suppliers}
        onBack={onBack}
        onFinalize={handleFinalizeStockIn}
        initialPartyId={stockInCtx?.supplierId}
        initialCompanyFilter={stockInCtx?.companyName || selectedCompany?.name}
        depotGoodsReceipt
      />

      {/* বোনাস ধাপ */}
      {bonusStep && (
        <div className="fixed inset-0 bg-black/60 z-[120] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-2xl w-full max-w-md overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200 flex flex-col max-h-[90dvh]">
            <div className="bg-da-depotNavy p-3 flex justify-between items-center text-white shrink-0">
              <h2 className="font-bold text-sm flex items-center gap-2"><Gift size={16}/> বোনাস</h2>
              <button onClick={() => { setBonusStep(null); onBack(); }} className="p-1 bg-white/20 rounded-full"><X size={16}/></button>
            </div>
            {bonusStep === 'ask' ? (
              <div className="p-4 flex flex-col gap-3">
                <p className="font-bold text-sm text-da-textDark text-center">বোনাস গ্রহণ করবেন?</p>
                <div className="flex gap-2">
                  <button onClick={() => { setBonusStep(null); onBack(); }} className="flex-1 bg-white border border-da-cardBorder text-da-textMuted py-2.5 rounded-xl font-bold">না</button>
                  <button onClick={() => setBonusStep('cart')} className="flex-1 bg-da-depotBlue text-white py-2.5 rounded-xl font-bold">হ্যাঁ</button>
                </div>
              </div>
            ) : (
              <>
                <div className="p-4 flex flex-col gap-2 overflow-y-auto">
                  <p className="text-[11px] font-bold text-da-textMuted">বোনাস পণ্য ও পরিমাণ যোগ করুন</p>
                  {bonusCompanyId ? (
                    <div className="w-full border border-da-cardBorder rounded-lg p-2 text-sm font-bold bg-da-depotBg text-da-depotNavy">
                      কোম্পানি: {bonusCompanyName || companies.find(c => String(c.id) === bonusCompanyId)?.name || ''} (মাল গ্রহণের কোম্পানি — বদলানো যাবে না)
                    </div>
                  ) : (
                    <select value={companyId} onChange={e => setCompanyId(e.target.value)} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue bg-white">
                      <option value="">-- বোনাসের কোম্পানি সিলেক্ট করুন --</option>
                      {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  )}
                  {bonusCart.map((line, idx) => (
                    <div key={idx} className="flex gap-2 items-center">
                      <select
                        value={line.productId}
                        onChange={e => setBonusCart(bonusCart.map((l, i) => i === idx ? { ...l, productId: e.target.value } : l))}
                        className="flex-1 min-w-0 border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue bg-white"
                      >
                        <option value="">-- পণ্য সিলেক্ট করুন --</option>
                        {products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                      </select>
                      <input
                        type="number" inputMode="numeric" min="1" value={line.quantity}
                        onChange={e => setBonusCart(bonusCart.map((l, i) => i === idx ? { ...l, quantity: e.target.value } : l))}
                        className="w-20 text-center border border-da-cardBorder rounded-lg p-2 text-sm font-bold outline-none focus:border-da-depotBlue"
                      />
                      <button onClick={() => setBonusCart(bonusCart.filter((_, i) => i !== idx))} className="text-da-red p-1 shrink-0"><Trash2 size={16}/></button>
                    </div>
                  ))}
                  <button onClick={() => setBonusCart([...bonusCart, { productId: '', quantity: '1' }])} className="text-xs font-bold text-da-depotBlue bg-da-depotBlue/10 rounded-lg py-2">+ আরেকটি পণ্য যোগ করুন</button>
                </div>
                <div className="p-3 border-t border-da-cardBorder bg-da-depotBg flex gap-2 shrink-0">
                  <button onClick={() => { setBonusStep(null); onBack(); }} disabled={isSavingBonus} className="flex-1 bg-white border border-da-cardBorder text-da-textMuted py-2 rounded-xl font-bold">বাদ দিন</button>
                  <button onClick={handleSaveBonus} disabled={isSavingBonus} className="flex-1 bg-da-depotBlue text-white py-2 rounded-xl font-bold flex justify-center items-center">
                    {isSavingBonus ? <Loader2 size={16} className="animate-spin"/> : 'বোনাস সেভ করুন'}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
