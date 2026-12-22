import { useEffect, useMemo, useState } from 'react';
import { HandCoins, Plus, Search, Trash2, Phone, X, Loader2, ChevronRight } from 'lucide-react';
import { useAppContext } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { formatMoney, formatDate, toBangla, toMoney, friendlyErrorMessage, localDateStr, paymentMethodLabel } from '../lib/utils';
import { showAppToast } from '../components/PremiumToast';
import { PageHeader, ConfirmDialog, InfoTip } from '../components/ui';
import { BankSelect } from '../components/FormKit';
import {
  demoLoans, demoLoanPayments, demoAddLoan, demoAddLoanPayment,
  demoDeleteLoan, demoDeleteLoanPayment, demoForMode,
} from '../lib/demoData';

interface Props { onBack: () => void; }

const METHODS = [
  { value: 'cash', label: 'নগদ' },
  { value: 'bkash', label: 'বিকাশ' },
  { value: 'nagad', label: 'নগদ (মোবাইল)' },
  { value: 'bank', label: 'ব্যাংক' },
];

export default function LoanPage({ onBack }: Props) {
  const { isDemoMode, demoVersion } = useAppContext();
  const { activeBusiness } = useAuth();
  const allBizIds = activeBusiness?.id ? [activeBusiness.id] : []; // fix16: শুধু সক্রিয় ব্যবসা
  const isDepotBiz = isDemoMode
    ? (() => { try { return localStorage.getItem('appMode') === 'depot'; } catch { return false; } })()
    : activeBusiness?.type === 'depot';
  const [loans, setLoans] = useState<any[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<'all' | 'taken' | 'given'>('all');
  const [selected, setSelected] = useState<any>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [showPay, setShowPay] = useState(false);
  const [deleteLoan, setDeleteLoan] = useState<any>(null);
  const [deletePay, setDeletePay] = useState<any>(null);
  const [selectedPay, setSelectedPay] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ direction: 'taken', party_name: '', party_phone: '', amount: '', loan_date: localDateStr(new Date()), payment_method: 'cash', bank_name: '', note: '' });
  const [payForm, setPayForm] = useState({ amount: '', payment_date: localDateStr(new Date()), payment_method: 'cash', bank_name: '', note: '' });

  const load = async () => {
    setIsLoading(true); setLoadError('');
    try {
      if (isDemoMode) {
        setLoans(demoForMode(demoLoans, isDepotBiz).filter((l) => !l.deleted_at));
        setPayments(demoForMode(demoLoanPayments, isDepotBiz).filter((p) => !p.deleted_at));
        return;
      }
      if (!allBizIds.length) { setLoans([]); setPayments([]); return; }
      const [loanRes, payRes] = await Promise.all([
        supabase.from('loans').select('*').in('business_id', allBizIds).is('deleted_at', null).order('loan_date', { ascending: false }),
        supabase.from('loan_payments').select('*').in('business_id', allBizIds).is('deleted_at', null).order('payment_date', { ascending: false }),
      ]);
      if (loanRes.error) throw loanRes.error;
      if (payRes.error) throw payRes.error;
      setLoans(loanRes.data || []);
      setPayments(payRes.data || []);
    } catch (err: any) {
      setLoadError(friendlyErrorMessage(err, 'ঋণের হিসাব লোড করা যায়নি। SQL ১১ চালানো হয়েছে কিনা দেখুন।'));
    } finally { setIsLoading(false); }
  };

  useEffect(() => { load(); }, [isDemoMode, demoVersion, activeBusiness?.id]);

  const paidOf = (loanId: string) => payments.filter((p) => String(p.loan_id) === String(loanId))
    .reduce((a, p) => a + toMoney(p.amount), 0);
  const dueOf = (loan: any) => Math.max(0, toMoney(loan.amount) - paidOf(loan.id));

  const summary = useMemo(() => {
    const taken = loans.filter((l) => l.direction === 'taken');
    const given = loans.filter((l) => l.direction === 'given');
    return {
      takenTotal: taken.reduce((a, l) => a + toMoney(l.amount), 0),
      givenTotal: given.reduce((a, l) => a + toMoney(l.amount), 0),
      takenDue: taken.reduce((a, l) => a + dueOf(l), 0),
      givenDue: given.reduce((a, l) => a + dueOf(l), 0),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loans, payments]);

  const visible = loans.filter((l) =>
    (tab === 'all' || l.direction === tab) &&
    (!search.trim() || String(l.party_name || '').toLowerCase().includes(search.trim().toLowerCase()) ||
      String(l.party_phone || '').includes(search.trim())));

  const selectedPayments = selected ? payments.filter((p) => String(p.loan_id) === String(selected.id)) : [];
  const selectedFresh = selected ? loans.find((l) => String(l.id) === String(selected.id)) || selected : null;

  const addLoan = async () => {
    const amount = toMoney(form.amount);
    if (!form.party_name.trim()) { showAppToast('নাম দিন।', 'error'); return; }
    if (amount <= 0) { showAppToast('পরিমাণ দিন।', 'error'); return; }
    if (!form.loan_date) { showAppToast('তারিখ দিন।', 'error'); return; }
    if (form.payment_method === 'bank' && !form.bank_name.trim()) { showAppToast('কোন ব্যাংক তা বেছে নিন।', 'error'); return; }
    setSaving(true);
    try {
      if (isDemoMode) {
        demoAddLoan({ ...form, party_name: form.party_name.trim(), amount, is_depot: isDepotBiz });
      } else {
        if (!activeBusiness?.id) throw new Error('ব্যবসা লোড হয়নি।');
        const payload: Record<string, any> = {
          business_id: activeBusiness.id, direction: form.direction,
          party_name: form.party_name.trim(), party_phone: form.party_phone.trim(),
          amount, loan_date: form.loan_date, payment_method: form.payment_method,
          bank_name: form.payment_method === 'bank' ? form.bank_name.trim() : null,
          note: form.note.trim(),
        };
        let { error } = await supabase.from('loans').insert([payload]);
        if (error && /bank_name/i.test(String(error.message || ''))) {
          delete payload.bank_name;
          ({ error } = await supabase.from('loans').insert([payload]));
          if (!error) showAppToast('সেভ হয়েছে, তবে ব্যাংকের নাম রাখতে SQL ১৮ চালাতে হবে।', 'error');
        }
        if (error) throw error;
      }
      showAppToast(form.direction === 'taken' ? 'ঋণ নেওয়া সেভ হয়েছে — ক্যাশে যোগ হয়েছে।' : 'ঋণ দেওয়া সেভ হয়েছে — ক্যাশ থেকে বাদ গেছে।', 'success');
      setShowAdd(false);
      setForm({ direction: 'taken', party_name: '', party_phone: '', amount: '', loan_date: localDateStr(new Date()), payment_method: 'cash', bank_name: '', note: '' });
      await load();
    } catch (err: any) {
      showAppToast(friendlyErrorMessage(err, 'সেভ করা যায়নি।'), 'error');
    } finally { setSaving(false); }
  };

  const addPayment = async () => {
    if (!selectedFresh) return;
    const amount = toMoney(payForm.amount);
    if (amount <= 0) { showAppToast('পরিমাণ দিন।', 'error'); return; }
    if (amount > dueOf(selectedFresh)) { showAppToast('বাকির বেশি পরিশোধ করা যাবে না।', 'error'); return; }
    if (payForm.payment_method === 'bank' && !payForm.bank_name.trim()) { showAppToast('কোন ব্যাংক তা বেছে নিন।', 'error'); return; }
    setSaving(true);
    try {
      if (isDemoMode) {
        demoAddLoanPayment({ loan_id: selectedFresh.id, amount, payment_date: payForm.payment_date, payment_method: payForm.payment_method, bank_name: payForm.payment_method === 'bank' ? payForm.bank_name.trim() : null, note: payForm.note.trim() });
      } else {
        const payload: Record<string, any> = {
          business_id: selectedFresh.business_id || activeBusiness?.id,
          loan_id: selectedFresh.id, amount, payment_date: payForm.payment_date,
          payment_method: payForm.payment_method,
          bank_name: payForm.payment_method === 'bank' ? payForm.bank_name.trim() : null,
          note: payForm.note.trim(),
        };
        let { error } = await supabase.from('loan_payments').insert([payload]);
        if (error && /bank_name/i.test(String(error.message || ''))) {
          delete payload.bank_name;
          ({ error } = await supabase.from('loan_payments').insert([payload]));
          if (!error) showAppToast('সেভ হয়েছে, তবে ব্যাংকের নাম রাখতে SQL ১৮ চালাতে হবে।', 'error');
        }
        if (error) throw error;
      }
      showAppToast(selectedFresh.direction === 'taken' ? 'পরিশোধ সেভ হয়েছে — ক্যাশ থেকে বাদ গেছে।' : 'ফেরত সেভ হয়েছে — ক্যাশে যোগ হয়েছে।', 'success');
      setShowPay(false);
      setPayForm({ amount: '', payment_date: localDateStr(new Date()), payment_method: 'cash', bank_name: '', note: '' });
      await load();
    } catch (err: any) {
      showAppToast(friendlyErrorMessage(err, 'সেভ করা যায়নি।'), 'error');
    } finally { setSaving(false); }
  };

  const doDeleteLoan = async () => {
    if (!deleteLoan) return;
    try {
      if (isDemoMode) demoDeleteLoan(deleteLoan.id);
      else {
        // কিস্তিসহ একই সময়ে safe delete — নইলে ক্যাশবক্সে কিস্তির
        // লাইন থেকে যেত। ফেরালে একই সময়ের কিস্তিই ফিরবে।
        const now = new Date().toISOString();
        const { error: payErr } = await supabase.from('loan_payments')
          .update({ deleted_at: now }).eq('loan_id', deleteLoan.id).is('deleted_at', null);
        if (payErr) throw payErr;
        const { error } = await supabase.from('loans')
          .update({ deleted_at: now }).eq('id', deleteLoan.id).is('deleted_at', null);
        if (error) throw error;
      }
      showAppToast('ঋণটি রিসাইকেল বিনে গেছে — ক্যাশের হিসাব উল্টে গেছে।', 'success');
      setDeleteLoan(null); setSelected(null);
      await load();
    } catch (err: any) { showAppToast(friendlyErrorMessage(err, 'ডিলিট করা যায়নি।'), 'error'); }
  };

  const doDeletePay = async () => {
    if (!deletePay) return;
    try {
      if (isDemoMode) demoDeleteLoanPayment(deletePay.id);
      else {
        const { error } = await supabase.from('loan_payments')
          .update({ deleted_at: new Date().toISOString() }).eq('id', deletePay.id).is('deleted_at', null);
        if (error) throw error;
      }
      showAppToast('কিস্তিটি রিসাইকেল বিনে গেছে — ক্যাশের হিসাব উল্টে গেছে।', 'success');
      setDeletePay(null); setSelectedPay(null);
      await load();
    } catch (err: any) { showAppToast(friendlyErrorMessage(err, 'ডিলিট করা যায়নি।'), 'error'); }
  };

  const inputCls = 'w-full border border-da-cardBorder rounded-xl px-3 py-2.5 text-sm bg-white';
  const labelCls = 'text-xs font-bold text-da-textMuted mb-1 block';

  return (
    <div className="h-full flex flex-col bg-da-depotBg">
      <PageHeader title="ঋণ" onBack={onBack} right={
        <span className="flex items-center gap-1">
          <InfoTip title="ঋণ" text={'ঋণ নিলে টাকা ক্যাশে যোগ হয়, পরিশোধে ক্যাশ থেকে বাদ যায়।\nঋণ দিলে ক্যাশ থেকে বাদ যায়, ফেরত পেলে যোগ হয়।\nমাধ্যম যাই হোক, সব ক্যাশেই গোনা হয়।'} />
          <button onClick={() => setShowAdd(true)} className="flex items-center gap-1 bg-white text-da-depotNavy text-sm font-bold px-3 py-1.5 rounded-lg">
            <Plus size={16} /> নতুন ঋণ
          </button>
        </span>
      } />
      <div className="flex-1 overflow-y-auto p-3 lg:p-6 max-w-5xl mx-auto w-full">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 mb-3">
          {[
            { label: 'মোট ঋণ নিয়েছি', value: summary.takenTotal, cls: 'text-da-depotNavy' },
            { label: 'নেওয়া ঋণের বাকি', value: summary.takenDue, cls: 'text-da-red' },
            { label: 'মোট ঋণ দিয়েছি', value: summary.givenTotal, cls: 'text-da-depotNavy' },
            { label: 'দেওয়া ঋণের বাকি', value: summary.givenDue, cls: 'text-da-green' },
          ].map((c) => (
            <div key={c.label} className="bg-white rounded-xl border border-da-cardBorder shadow-soft p-3">
              <p className="text-[11px] font-bold text-da-textMuted">{c.label}</p>
              <p className={`text-lg font-black ${c.cls}`}>৳{formatMoney(c.value)}</p>
            </div>
          ))}
        </div>

        <div className="flex gap-2 mb-3">
          <div className="relative flex-1">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-da-textMuted" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="নাম বা মোবাইল দিয়ে খুঁজুন"
              className="w-full border border-da-cardBorder rounded-xl pl-9 pr-3 py-2.5 text-sm bg-white" />
          </div>
          {(['all', 'taken', 'given'] as const).map((t) => (
            <button key={t} onClick={() => setTab(t)}
              className={`px-3 py-2 rounded-xl text-sm font-bold border ${tab === t ? 'bg-da-depotNavy text-white border-da-depotNavy' : 'bg-white border-da-cardBorder text-da-textMuted'}`}>
              {t === 'all' ? 'সব' : t === 'taken' ? 'নিয়েছি' : 'দিয়েছি'}
            </button>
          ))}
        </div>

        {isLoading ? (
          <div className="flex justify-center py-16"><Loader2 className="animate-spin text-da-depotNavy" size={32} /></div>
        ) : loadError ? (
          <div className="bg-white rounded-xl border border-da-cardBorder p-4 text-center">
            <p className="text-sm text-da-red font-bold mb-3">{loadError}</p>
            <button onClick={load} className="bg-da-depotNavy text-white font-bold px-4 py-2 rounded-xl text-sm">আবার চেষ্টা করুন</button>
          </div>
        ) : visible.length === 0 ? (
          <div className="bg-white rounded-xl border border-da-cardBorder p-8 text-center text-da-textMuted">
            <HandCoins size={36} className="mx-auto mb-2 opacity-50" />
            <p className="font-bold text-sm">কোনো ঋণ নেই</p>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {visible.map((loan) => {
              const due = dueOf(loan);
              const taken = loan.direction === 'taken';
              return (
                <button key={loan.id} onClick={() => setSelected(loan)}
                  className="bg-white rounded-xl border border-da-cardBorder shadow-soft p-3 text-left flex items-center gap-3">
                  <span className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${taken ? 'bg-red-50 text-da-red' : 'bg-green-50 text-da-green'}`}>
                    <HandCoins size={19} />
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block font-bold text-sm truncate">{loan.party_name}</span>
                    <span className="block text-[11px] text-da-textMuted">
                      {taken ? 'ঋণ নিয়েছি' : 'ঋণ দিয়েছি'} • {formatDate(loan.loan_date)} • {paymentMethodLabel(loan.payment_method, loan.bank_name)}
                      {loan.party_phone ? ` • ${toBangla(loan.party_phone)}` : ''}
                    </span>
                  </span>
                  <span className="text-right shrink-0">
                    <span className="block font-black text-sm">৳{formatMoney(toMoney(loan.amount))}</span>
                    <span className={`block text-[11px] font-bold ${due > 0 ? (taken ? 'text-da-red' : 'text-da-green') : 'text-da-textMuted'}`}>
                      {due > 0 ? `বাকি ৳${formatMoney(due)}` : 'শোধ হয়েছে'}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {selectedFresh && (
        <div className="fixed inset-0 bg-black/50 z-[120] flex justify-center items-end sm:items-center backdrop-blur-sm p-0 sm:p-4">
          <div className="bg-da-depotBg w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl overflow-hidden flex flex-col max-h-[92dvh] shadow-2xl">
            <div className="bg-da-depotNavy text-white p-4 flex justify-between items-start shrink-0">
              <div>
                <h2 className="font-bold">{selectedFresh.party_name}</h2>
                <p className="text-[11px] text-white/75">
                  {selectedFresh.direction === 'taken' ? 'ঋণ নিয়েছি' : 'ঋণ দিয়েছি'} • {formatDate(selectedFresh.loan_date)} • {paymentMethodLabel(selectedFresh.payment_method, selectedFresh.bank_name)}
                </p>
                {selectedFresh.party_phone && (
                  <a href={`tel:${selectedFresh.party_phone}`} className="text-[11px] text-white/90 flex items-center gap-1 mt-0.5">
                    <Phone size={11} /> {toBangla(selectedFresh.party_phone)}
                  </a>
                )}
              </div>
              <button onClick={() => setSelected(null)} aria-label="বন্ধ করুন" className="p-1 bg-white/20 rounded-full"><X size={18} /></button>
            </div>
            <div className="flex-1 overflow-y-auto p-4">
              <div className="grid grid-cols-3 gap-2 mb-3">
                <div className="bg-white rounded-xl border border-da-cardBorder p-2.5 text-center">
                  <p className="text-[11px] font-bold text-da-textMuted">মোট</p>
                  <p className="font-black">৳{formatMoney(toMoney(selectedFresh.amount))}</p>
                </div>
                <div className="bg-white rounded-xl border border-da-cardBorder p-2.5 text-center">
                  <p className="text-[11px] font-bold text-da-textMuted">{selectedFresh.direction === 'taken' ? 'পরিশোধ' : 'ফেরত'}</p>
                  <p className="font-black text-da-green">৳{formatMoney(paidOf(selectedFresh.id))}</p>
                </div>
                <div className="bg-white rounded-xl border border-da-cardBorder p-2.5 text-center">
                  <p className="text-[11px] font-bold text-da-textMuted">বাকি</p>
                  <p className="font-black text-da-red">৳{formatMoney(dueOf(selectedFresh))}</p>
                </div>
              </div>
              {selectedFresh.note && <p className="text-sm bg-white border border-da-cardBorder rounded-xl p-3 mb-3">{selectedFresh.note}</p>}
              <h3 className="font-bold text-sm mb-2">কিস্তি / পরিশোধের রেকর্ড</h3>
              {selectedPayments.length === 0 ? (
                <p className="text-sm text-da-textMuted bg-white border border-da-cardBorder rounded-xl p-3">এখনো কোনো কিস্তি নেই।</p>
              ) : (
                <div className="flex flex-col gap-2">
                  {selectedPayments.map((p) => (
                    <div key={p.id} onClick={() => setSelectedPay(p)} className="bg-white border border-da-cardBorder rounded-xl p-3 flex items-center gap-2 cursor-pointer active:scale-[0.99] transition">
                      <div className="flex-1 min-w-0">
                        <p className="font-bold text-sm">৳{formatMoney(toMoney(p.amount))}</p>
                        <p className="text-[11px] text-da-textMuted">
                          {formatDate(p.payment_date)} • {paymentMethodLabel(p.payment_method, p.bank_name)}
                          {p.note ? ` • ${p.note}` : ''}
                        </p>
                      </div>
                      <ChevronRight size={17} className="text-da-textMuted shrink-0" />
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="p-3 bg-white border-t border-da-cardBorder flex gap-2 shrink-0">
              <button onClick={() => setDeleteLoan(selectedFresh)}
                className="flex items-center gap-1 border border-red-200 text-da-red font-bold px-3 py-2.5 rounded-xl text-sm">
                <Trash2 size={16} /> ডিলিট
              </button>
              {dueOf(selectedFresh) > 0 && (
                <button onClick={() => setShowPay(true)} className="flex-1 bg-da-depotNavy text-white font-bold py-2.5 rounded-xl text-sm">
                  {selectedFresh.direction === 'taken' ? 'কিস্তি পরিশোধ করুন' : 'ফেরত নিন'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {showAdd && (
        <div className="fixed inset-0 bg-black/50 z-[125] flex justify-center items-end sm:items-center backdrop-blur-sm p-0 sm:p-4">
          <div className="bg-da-depotBg w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl overflow-hidden flex flex-col max-h-[92dvh] shadow-2xl">
            <div className="bg-da-depotNavy text-white p-4 flex justify-between items-center shrink-0">
              <h2 className="font-bold">নতুন ঋণ</h2>
              <button onClick={() => setShowAdd(false)} aria-label="বন্ধ করুন" className="p-1 bg-white/20 rounded-full"><X size={18} /></button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3">
              <div className="grid grid-cols-2 gap-2">
                {(['taken', 'given'] as const).map((d) => (
                  <button key={d} onClick={() => setForm({ ...form, direction: d })}
                    className={`py-2.5 rounded-xl font-bold text-sm border ${form.direction === d ? 'bg-da-depotNavy text-white border-da-depotNavy' : 'bg-white border-da-cardBorder text-da-textMuted'}`}>
                    {d === 'taken' ? 'ঋণ নিয়েছি' : 'ঋণ দিয়েছি'}
                  </button>
                ))}
              </div>
              <div><label className={labelCls}>{form.direction === 'taken' ? 'কার কাছ থেকে *' : 'কাকে *'}</label>
                <input value={form.party_name} onChange={(e) => setForm({ ...form, party_name: e.target.value })} className={inputCls} placeholder="নাম" /></div>
              <div><label className={labelCls}>মোবাইল</label>
                <input value={form.party_phone} onChange={(e) => setForm({ ...form, party_phone: e.target.value })} className={inputCls} placeholder="01XXXXXXXXX" inputMode="tel" /></div>
              <div className="grid grid-cols-2 gap-2">
                <div><label className={labelCls}>পরিমাণ (টাকা) *</label>
                  <input value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} className={inputCls} inputMode="numeric" placeholder="০" /></div>
                <div><label className={labelCls}>তারিখ *</label>
                  <input type="date" lang="bn-BD" value={form.loan_date} onChange={(e) => setForm({ ...form, loan_date: e.target.value })} className={inputCls} /></div>
              </div>
              <div><label className={labelCls}>মাধ্যম</label>
                <select value={form.payment_method} onChange={(e) => setForm({ ...form, payment_method: e.target.value })} className={inputCls}>
                  {METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                </select></div>
              {form.payment_method === 'bank' && (
                <BankSelect value={form.bank_name} onChange={(bank_name) => setForm({ ...form, bank_name })}
                  businessId={activeBusiness?.id} isDemoMode={isDemoMode} />
              )}
              <div><label className={labelCls}>নোট</label>
                <input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} className={inputCls} /></div>
            </div>
            <div className="p-3 bg-white border-t border-da-cardBorder shrink-0">
              <button onClick={addLoan} disabled={saving} className="w-full bg-da-depotNavy text-white font-bold py-3 rounded-xl disabled:opacity-60">
                {saving ? 'সেভ হচ্ছে…' : 'সেভ করুন'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showPay && selectedFresh && (
        <div className="fixed inset-0 bg-black/50 z-[125] flex justify-center items-end sm:items-center backdrop-blur-sm p-0 sm:p-4">
          <div className="bg-da-depotBg w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl overflow-hidden shadow-2xl">
            <div className="bg-da-depotNavy text-white p-4 flex justify-between items-center">
              <h2 className="font-bold">{selectedFresh.direction === 'taken' ? 'কিস্তি পরিশোধ' : 'ঋণ ফেরত'} — বাকি ৳{formatMoney(dueOf(selectedFresh))}</h2>
              <button onClick={() => setShowPay(false)} aria-label="বন্ধ করুন" className="p-1 bg-white/20 rounded-full"><X size={18} /></button>
            </div>
            <div className="p-4 flex flex-col gap-3">
              <div className="grid grid-cols-2 gap-2">
                <div><label className={labelCls}>পরিমাণ (টাকা) *</label>
                  <input value={payForm.amount} onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })} className={inputCls} inputMode="numeric" placeholder="০" /></div>
                <div><label className={labelCls}>তারিখ *</label>
                  <input type="date" lang="bn-BD" value={payForm.payment_date} onChange={(e) => setPayForm({ ...payForm, payment_date: e.target.value })} className={inputCls} /></div>
              </div>
              <div><label className={labelCls}>মাধ্যম</label>
                <select value={payForm.payment_method} onChange={(e) => setPayForm({ ...payForm, payment_method: e.target.value })} className={inputCls}>
                  {METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                </select></div>
              {payForm.payment_method === 'bank' && (
                <BankSelect value={payForm.bank_name} onChange={(bank_name) => setPayForm({ ...payForm, bank_name })}
                  businessId={activeBusiness?.id} isDemoMode={isDemoMode} />
              )}
              <div><label className={labelCls}>নোট</label>
                <input value={payForm.note} onChange={(e) => setPayForm({ ...payForm, note: e.target.value })} className={inputCls} /></div>
              <button onClick={addPayment} disabled={saving} className="w-full bg-da-depotNavy text-white font-bold py-3 rounded-xl disabled:opacity-60">
                {saving ? 'সেভ হচ্ছে…' : 'সেভ করুন'}
              </button>
            </div>
          </div>
        </div>
      )}

      {selectedPay && (
        <div className="fixed inset-0 bg-black/50 z-[125] flex justify-center items-end sm:items-center backdrop-blur-sm p-0 sm:p-4">
          <div className="bg-da-depotBg w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl overflow-hidden shadow-2xl">
            <div className="bg-da-depotNavy text-white p-4 flex justify-between items-center">
              <h2 className="font-bold">কিস্তির বিস্তারিত</h2>
              <button onClick={() => setSelectedPay(null)} aria-label="বন্ধ করুন" className="p-1 bg-white/20 rounded-full"><X size={18} /></button>
            </div>
            <div className="p-4 flex flex-col gap-1.5">
              <p className="font-black text-lg">৳{formatMoney(toMoney(selectedPay.amount))}</p>
              <p className="text-xs text-da-textMuted font-bold">{formatDate(selectedPay.payment_date)} • {paymentMethodLabel(selectedPay.payment_method, selectedPay.bank_name)}</p>
              {selectedPay.note && <p className="text-sm bg-white border border-da-cardBorder rounded-xl p-3 mt-1">{selectedPay.note}</p>}
            </div>
            <div className="p-3 bg-white border-t border-da-cardBorder flex gap-2">
              <button onClick={() => setDeletePay(selectedPay)} className="flex items-center justify-center gap-1 border border-red-200 text-da-red bg-red-50 px-3 py-2.5 rounded-xl font-bold active:scale-95 transition"><Trash2 size={15} /> ডিলিট</button>
              <button onClick={() => setSelectedPay(null)} className="flex-1 bg-da-depotNavy text-white font-bold py-2.5 rounded-xl text-sm">বন্ধ করুন</button>
            </div>
          </div>
        </div>
      )}

      {deleteLoan && (
        <ConfirmDialog
          message={`"${deleteLoan.party_name}"-এর ঋণটি রিসাইকেল বিনে যাবে, ক্যাশের হিসাব উল্টে যাবে। রিসাইকেল বিন থেকে ফেরানো যাবে।`}
          onCancel={() => setDeleteLoan(null)} onConfirm={doDeleteLoan} />
      )}
      {deletePay && (
        <ConfirmDialog
          message="এই কিস্তিটি রিসাইকেল বিনে যাবে, ক্যাশের হিসাব উল্টে যাবে। রিসাইকেল বিন থেকে ফেরানো যাবে।"
          onCancel={() => setDeletePay(null)} onConfirm={doDeletePay} />
      )}
    </div>
  );
}
