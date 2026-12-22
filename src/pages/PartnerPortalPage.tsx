import { useState, useEffect, useMemo, useCallback } from 'react';
import { Loader2, LogOut, Lock, Send, Wallet, TrendingUp, CalendarDays, Boxes, HandCoins, Store, Warehouse } from 'lucide-react';
import { useAppContext } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { formatMoney, toBangla, formatDate, friendlyErrorMessage, PAYMENT_METHODS, localDateStr, paymentMethodLabel } from '../lib/utils';
import { BankSelect } from '../components/FormKit';
import { showAppToast } from '../components/PremiumToast';
import { PageHeader, InfoTip } from '../components/ui';
import { getDemoIdentity, hasPermission, isMissingAccessTable, SQL17_HINT } from '../lib/access';
import {
  demoIdentityStaff, demoPartners, demoPartnerTransactions, demoBusinessProfitNow,
  demoSales, demoPurchases, demoExpenses, demoDepotExpenses, demoDepotDealers,
  demoCustomers, demoSuppliers, demoCompaniesList, demoProducts, demoStockValue,
  demoInvestmentRequests, demoSubmitInvestmentRequest,
} from '../lib/demoData';

const money = (v: any) => `${Number(v) < 0 ? '-' : ''}৳${formatMoney(Math.abs(Math.round(Number(v) || 0)))}`;
const statusBn = (s: string) => s === 'pending' ? 'পেন্ডিং — মালিকের অনুমোদনের অপেক্ষায়'
  : s === 'approved' ? 'অনুমোদিত — হিসাবে উঠেছে' : 'বাতিল';

function Card({ title, children }: { title: string; children: any }) {
  return (
    <section className="bg-white border border-gray-200 rounded-xl p-3 shadow-sm">
      <h3 className="font-bold text-sm text-da-depotNavy mb-2">{title}</h3>
      {children}
    </section>
  );
}
function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <div className="flex justify-between gap-3 py-1 border-b border-slate-100 last:border-b-0 text-sm">
      <span className="text-gray-500 font-bold">{label}</span>
      <span className={bold ? 'font-black text-da-depotNavy' : 'font-bold text-gray-800'}>{value}</span>
    </div>
  );
}

export default function PartnerPortalPage({ onBack }: { onBack?: () => void }) {
  const { isDemoMode, demoVersion } = useAppContext();
  const { activeBusiness, businesses, staffMember, signOut, switchBusiness } = useAuth();
  const [real, setReal] = useState<any>(null);
  const [loading, setLoading] = useState(!isDemoMode);
  const [error, setError] = useState('');
  const [form, setForm] = useState({ amount: '', payment_method: 'cash', bank_name: '', note: '', date: localDateStr() });
  const [saving, setSaving] = useState(false);
  const [demoModeTick, setDemoModeTick] = useState(0);

  const loadReal = useCallback(async () => {
    if (isDemoMode) return;
    setLoading(true); setError('');
    const { data, error: err } = await supabase.rpc('app_partner_portal');
    if (err) setError(isMissingAccessTable(err) ? SQL17_HINT : friendlyErrorMessage(err, 'তথ্য আনা যায়নি'));
    else setReal(data);
    setLoading(false);
  }, [isDemoMode]);
  useEffect(() => { loadReal(); }, [loadReal, activeBusiness?.id]);

  const demo = useMemo(() => {
    if (!isDemoMode) return null;
    const staff: any = demoIdentityStaff(getDemoIdentity());
    const partner: any = demoPartners.find((p: any) => String(p.id) === String(staff?.partner_id));
    if (!staff || !partner) return { staff, partner: null };
    const isDepot = partner.is_depot !== false;
    const txs = demoPartnerTransactions.filter((t: any) => String(t.partner_id) === String(partner.id));
    const investment = txs.filter((t: any) => Number(t.amount) > 0).reduce((a: number, t: any) => a + Number(t.amount), 0);
    const withdrawal = txs.filter((t: any) => Number(t.amount) < 0).reduce((a: number, t: any) => a + Math.abs(Number(t.amount)), 0);
    const capital = Number(partner.initial_capital || 0) + investment;
    const modePartners = demoPartners.filter((p: any) => (p.is_depot !== false) === isDepot);
    const totalCapital = modePartners.reduce((a: number, p: any) => a + Number(p.initial_capital || 0)
      + demoPartnerTransactions.filter((t: any) => String(t.partner_id) === String(p.id) && Number(t.amount) > 0)
        .reduce((x: number, t: any) => x + Number(t.amount), 0), 0);
    const profitTotal = demoBusinessProfitNow(isDepot);
    const ratio = modePartners.length <= 1 ? 100 : (totalCapital > 0 ? capital / totalCapital * 100 : 0);
    const profitShare = modePartners.length <= 1 ? profitTotal : (totalCapital > 0 ? profitTotal * capital / totalCapital : 0);
    const startToday = new Date(); startToday.setHours(0, 0, 0, 0);
    const startMonth = new Date(); startMonth.setDate(1); startMonth.setHours(0, 0, 0, 0);
    const sum = (rows: any[], from: number) => rows.filter(r => (r.rawDate || 0) >= from)
      .reduce((a, r) => a + Number(r.total_amount ?? r.amount ?? 0), 0);
    const sales = demoSales.filter((s: any) => Boolean(s.is_depot) === isDepot);
    const purchases = demoPurchases.filter((s: any) => Boolean(s.is_depot) === isDepot);
    const expenses = (isDepot ? demoDepotExpenses : demoExpenses) as any[];
    const daily = [
      ...sales.map((s: any) => ({ rawDate: s.rawDate, label: `বিক্রি — ${s.party_name || ''}`, amount: Number(s.total_amount || 0) })),
      ...purchases.map((s: any) => ({ rawDate: s.rawDate, label: `মাল কেনা — ${s.party_name || ''}`, amount: -Number(s.total_amount || 0) })),
      ...expenses.map((s: any) => ({ rawDate: s.rawDate, label: `খরচ — ${s.reason || s.expense_type || ''}`, amount: -Number(s.amount || 0) })),
    ].sort((a, b) => b.rawDate - a.rawDate).slice(0, 30);
    return {
      staff, partner, isDepot, txs,
      metrics: {
        initial_capital: Number(partner.initial_capital || 0), investment, withdrawal, capital,
        total_capital: totalCapital, ratio_percent: ratio, profit_total: profitTotal,
        profit_share: profitShare, balance: capital + profitShare - withdrawal,
      },
      summary: {
        today: { sales: sum(sales, startToday.getTime()), purchase: sum(purchases, startToday.getTime()), expense: sum(expenses, startToday.getTime()) },
        month: { sales: sum(sales, startMonth.getTime()), purchase: sum(purchases, startMonth.getTime()), expense: sum(expenses, startMonth.getTime()) },
        receivable: isDepot
          ? demoDepotDealers.reduce((a: number, d: any) => a + Number(d.due_balance || 0), 0)
          : demoCustomers.filter((c: any) => !c.is_depot).reduce((a: number, c: any) => a + Number(c.due_balance || 0), 0),
        payable: isDepot
          ? demoCompaniesList.filter((c: any) => c.is_depot).reduce((a: number, c: any) => a + Number(c.due_balance || 0), 0)
          : demoSuppliers.filter((c: any) => !c.is_depot).reduce((a: number, c: any) => a + Number(c.due_balance || 0), 0),
        stock_value: demoStockValue(isDepot),
        stock_items: demoProducts.filter((p: any) => Boolean(p.is_depot) === isDepot)
          .map((p: any) => ({ name: p.name, stock: p.stock })),
      },
      daily,
      requests: demoInvestmentRequests.filter((r: any) => String(r.partner_id) === String(partner.id)),
      permissions: staff.permissions || {},
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDemoMode, demoVersion, demoModeTick]);

  const data: any = isDemoMode ? demo : real;
  const staff: any = isDemoMode ? demo?.staff : staffMember;
  const permissions = data?.permissions || staff?.permissions || {};
  const can = (key: string) => hasPermission(permissions, 'PARTNER', key);
  const blocked = staff && !['active', 'approved', ''].includes(String(staff.status || '').trim().toLowerCase());

  const submit = async () => {
    const amount = Math.round(Number(form.amount) || 0);
    if (amount <= 0) return showAppToast('বিনিয়োগের পরিমাণ দিন', 'error');
    if (form.payment_method === 'bank' && !form.bank_name.trim()) return showAppToast('কোন ব্যাংক তা বেছে নিন', 'error');
    setSaving(true);
    try {
      if (isDemoMode) {
        demoSubmitInvestmentRequest({ staffId: staff.id, amount, paymentMethod: form.payment_method, bankName: form.bank_name, note: form.note, date: form.date });
      } else {
        const { error: err } = await supabase.rpc('app_submit_investment_request', {
          p_amount: amount, p_payment_method: form.payment_method, p_note: form.note, p_date: form.date,
          p_bank_name: form.payment_method === 'bank' ? form.bank_name.trim() : null,
        });
        if (err) throw new Error(isMissingAccessTable(err) ? SQL17_HINT : friendlyErrorMessage(err, 'আবেদন পাঠানো যায়নি'));
        await loadReal();
      }
      setForm({ amount: '', payment_method: 'cash', bank_name: '', note: '', date: localDateStr() });
      showAppToast('বিনিয়োগের আবেদন পাঠানো হয়েছে — মালিক অনুমোদন দিলে তবেই হিসাবে উঠবে।', 'success');
    } catch (e: any) {
      showAppToast(e.message, 'error');
    } finally { setSaving(false); }
  };

  if (loading) return <div className="h-[100dvh] flex items-center justify-center bg-da-depotBg"><Loader2 className="animate-spin text-da-depotBlue" size={32} /></div>;
  if (blocked) {
    return (
      <div className="h-[100dvh] bg-da-depotBg flex flex-col items-center justify-center p-5 text-center">
        <Lock size={36} className="text-red-500 mb-3" />
        <h1 className="font-bold text-lg text-gray-800">আপনার অ্যাকাউন্ট বন্ধ আছে</h1>
        <p className="text-sm text-gray-500 mt-1 mb-5">মূল মালিকের সঙ্গে যোগাযোগ করুন।</p>
        <button onClick={signOut} className="bg-da-depotBlue text-white px-6 py-2.5 rounded-xl font-bold">লগআউট করুন</button>
      </div>
    );
  }
  if (error || !data?.partner) {
    return (
      <div className="h-[100dvh] bg-da-depotBg flex flex-col items-center justify-center p-5 text-center">
        <Lock size={36} className="text-amber-500 mb-3" />
        <h1 className="font-bold text-lg text-gray-800">পার্টনারের হিসাব আনা যায়নি</h1>
        <p className="text-sm text-gray-500 mt-1 mb-5 max-w-md">{error || 'আপনার লগইনের সঙ্গে কোনো পার্টনারের রেকর্ড যুক্ত নেই — মালিককে বলুন অ্যাপ অ্যাক্সেস থেকে যুক্ত করে দিতে।'}</p>
        <div className="flex gap-2">
          <button onClick={loadReal} className="bg-da-depotBlue text-white px-5 py-2.5 rounded-xl font-bold">আবার চেষ্টা</button>
          <button onClick={signOut} className="bg-white border border-gray-300 px-5 py-2.5 rounded-xl font-bold">লগআউট</button>
        </div>
      </div>
    );
  }

  const m = data.metrics || {};
  const s = data.summary || {};
  const modeLabel = (data.isDepot ?? data.business?.type === 'depot') ? 'ডিপো' : 'দোকান';

  return (
    <div className="h-[100dvh] bg-da-depotBg flex flex-col overflow-hidden">
      <PageHeader title="আমার পার্টনার হিসাব" subtitle={`${data.partner.name} — ${modeLabel} মোড`} mode={(data.isDepot ?? data.business?.type === 'depot') ? 'depot' : 'shop'} onBack={onBack}
        right={<button onClick={signOut} aria-label="লগআউট" className="p-1.5 bg-white/10 rounded-lg hover:bg-white/20"><LogOut size={18} /></button>} />
      <main className="flex-1 overflow-y-auto p-2.5 flex flex-col gap-3 pb-24 w-full max-w-3xl mx-auto">
        <InfoTip text={`আপনি শুধু নিজের হিসাব আর ${modeLabel} মোডের সামষ্টিক হিসাব দেখতে পাবেন — অন্য পার্টনারের ব্যক্তিগত হিসাব নয়।`} />
        {(() => {
          // দুই মোডেই পার্টনার হলে মোড বদলের বোতাম — এক অ্যাকাউন্টেই
          // দুই দিকের হিসাব; এক মোডের পার্টনার হলে বোতামই আসবে না।
          const demoBoth = isDemoMode && getDemoIdentity() === 'partner-both';
          const shopBiz = businesses.find(b => b.type === 'shop');
          const depotBiz = businesses.find(b => b.type === 'depot');
          if (!demoBoth && !(shopBiz && depotBiz)) return null;
          const current = modeLabel === 'ডিপো' ? 'depot' : 'shop';
          const go = async (mode: 'shop' | 'depot') => {
            if (mode === current) return;
            try { localStorage.setItem('appMode', mode); } catch { /* ignore */ }
            if (isDemoMode) { setDemoModeTick(t => t + 1); return; }
            const target = mode === 'depot' ? depotBiz : shopBiz;
            if (target) await switchBusiness(target.id);
          };
          return (
            <div className="grid grid-cols-2 gap-2">
              <button onClick={() => go('shop')} className={`flex items-center justify-center gap-2 py-2.5 rounded-xl border-2 font-bold transition active:scale-95 ${current === 'shop' ? 'border-da-depotBlue bg-da-depotBlue text-white shadow-md' : 'border-gray-200 bg-white text-gray-600'}`}>
                <Store size={18} /> দোকান মোড
              </button>
              <button onClick={() => go('depot')} className={`flex items-center justify-center gap-2 py-2.5 rounded-xl border-2 font-bold transition active:scale-95 ${current === 'depot' ? 'border-da-depotBlue bg-da-depotBlue text-white shadow-md' : 'border-gray-200 bg-white text-gray-600'}`}>
                <Warehouse size={18} /> ডিপো মোড
              </button>
            </div>
          );
        })()}

        {can('partner_own') ? (
          <Card title="আমার মূলধন ও ব্যালান্স">
            <Row label="প্রারম্ভিক মূলধন" value={money(m.initial_capital)} />
            <Row label="পরবর্তী বিনিয়োগ" value={money(m.investment)} />
            <Row label="মোট মূলধন" value={money(m.capital)} bold />
            <Row label="মূলধন-অনুপাত" value={`${toBangla(Number(m.ratio_percent || 0).toFixed(2))}%`} />
            <Row label={`${modeLabel} মোডের মোট লাভ`} value={money(m.profit_total)} />
            <Row label="আমার লাভের ভাগ" value={money(m.profit_share)} />
            <Row label="মোট উত্তোলন" value={money(m.withdrawal)} />
            <Row label="বর্তমান ব্যালান্স" value={money(m.balance)} bold />
            {(data.txs || data.transactions || []).length > 0 && (
              <div className="mt-2">
                {(data.txs || data.transactions).map((t: any) => (
                  <Row key={t.id} label={`${formatDate(t.transaction_date || t.date || '')} — ${t.note || (Number(t.amount) > 0 ? 'বিনিয়োগ' : 'উত্তোলন')}`}
                    value={`${Number(t.amount) > 0 ? '+' : '-'}${money(Math.abs(Number(t.amount)))}`} />
                ))}
              </div>
            )}
          </Card>
        ) : <Card title="আমার মূলধন ও ব্যালান্স"><p className="text-sm text-gray-500 font-bold flex gap-1.5"><Lock size={15} /> এই অংশ দেখার অনুমতি বন্ধ আছে।</p></Card>}

        {can('partner_summary') && (
          <Card title={`${modeLabel} মোডের সামষ্টিক হিসাব`}>
            <div className="grid grid-cols-3 gap-2 text-center">
              {[
                ['আজকের বিক্রি', s.today?.sales], ['আজ মাল কেনা', s.today?.purchase], ['আজকের খরচ', s.today?.expense],
                ['মাসের বিক্রি', s.month?.sales], ['মাসে মাল কেনা', s.month?.purchase], ['মাসের খরচ', s.month?.expense],
              ].map(([label, v]: any) => (
                <div key={label} className="bg-da-depotBg rounded-lg p-2">
                  <p className="text-[11px] font-bold text-gray-500">{label}</p>
                  <p className="font-black text-da-depotNavy text-sm">{money(v)}</p>
                </div>
              ))}
            </div>
            <div className="mt-2">
              <Row label="বাকি পাওনা (মোট)" value={money(s.receivable)} />
              {Number(s.receivable_advance || 0) > 0 && <Row label="পাওয়ার দিকের অগ্রিম" value={money(s.receivable_advance)} />}
              <Row label="দেনা (মোট)" value={money(s.payable)} />
              {Number(s.payable_advance || 0) > 0 && <Row label="দেওয়ার দিকের অগ্রিম" value={money(s.payable_advance)} />}
              <Row label="স্টকের মূল্য" value={money(s.stock_value)} bold />
            </div>
            {(s.stock_items || []).length > 0 && (
              <p className="text-xs text-gray-600 mt-2 flex flex-wrap gap-1.5">
                <Boxes size={14} className="text-da-depotBlue" />
                {s.stock_items.map((i: any) => <span key={i.name} className="bg-da-depotBg rounded-full px-2 py-0.5 font-bold">{i.name}: {toBangla(i.stock)}</span>)}
              </p>
            )}
          </Card>
        )}

        {can('partner_daily') && (
          <Card title="প্রতিদিনের আপডেট">
            {(data.daily || []).length === 0
              ? <p className="text-sm text-gray-500">এখনো কোনো আপডেট নেই।</p>
              : (data.daily || []).map((d: any, i: number) => (
                <Row key={i} label={`${formatDate(d.date || new Date(d.rawDate).toISOString())} — ${d.label}`}
                  value={`${Number(d.amount) < 0 ? '-' : '+'}${money(Math.abs(Number(d.amount)))}`} />
              ))}
          </Card>
        )}

        <Card title="বিনিয়োগের আবেদন">
          {(data.requests || []).map((r: any) => (
            <div key={r.id} className="border border-gray-200 rounded-lg p-2.5 mb-2">
              <div className="flex justify-between gap-2 text-sm">
                <span className="font-black text-da-depotNavy">{money(r.amount)}</span>
                <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${r.status === 'pending' ? 'bg-amber-100 text-amber-800' : r.status === 'approved' ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-700'}`}>{statusBn(r.status)}</span>
              </div>
              <p className="text-[11px] text-gray-500 mt-1">
                {formatDate(r.requested_date || r.created_at || '')} | মাধ্যম: {paymentMethodLabel(r.payment_method, r.bank_name)}
                {r.note ? ` — ${r.note}` : ''}
                {r.status === 'rejected' && r.decision_reason ? ` | বাতিলের কারণ: ${r.decision_reason}` : ''}
                {r.decided_by_name ? ` | সিদ্ধান্ত: ${r.decided_by_name}` : ''}
              </p>
            </div>
          ))}
          {can('partner_invest_request') ? (
            <div className="flex flex-col gap-2">
              <div className="grid grid-cols-2 gap-2">
                <input type="number" inputMode="numeric" placeholder="পরিমাণ (টাকা)" value={form.amount}
                  onChange={e => setForm({ ...form, amount: e.target.value })}
                  className="border border-gray-300 rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" />
                <input type="date" value={form.date} onChange={e => setForm({ ...form, date: e.target.value })}
                  className="border border-gray-300 rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" />
              </div>
              <select value={form.payment_method} onChange={e => setForm({ ...form, payment_method: e.target.value })}
                className="border border-gray-300 rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue bg-white">
                {PAYMENT_METHODS.map(mth => <option key={mth.value} value={mth.value}>{mth.label}</option>)}
              </select>
              {form.payment_method === 'bank' && (
                <BankSelect value={form.bank_name} onChange={(v: string) => setForm({ ...form, bank_name: v })}
                  businessId={activeBusiness?.id} isDemoMode={isDemoMode} />
              )}
              <input type="text" placeholder="নোট (ঐচ্ছিক)" value={form.note}
                onChange={e => setForm({ ...form, note: e.target.value })}
                className="border border-gray-300 rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" />
              <button onClick={submit} disabled={saving}
                className="bg-da-depotBlue text-white py-2.5 rounded-xl font-bold flex items-center justify-center gap-2 active:scale-95 transition disabled:opacity-50">
                {saving ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />} আবেদন পাঠান
              </button>
              <InfoTip text="আবেদন পেন্ডিং থাকবে। মূল মালিক অনুমোদন দিলে তবেই বিনিয়োগ হিসাবে উঠবে; বাতিল হলে কারণসহ এখানে দেখা যাবে।" />
            </div>
          ) : <p className="text-sm text-gray-500 font-bold flex gap-1.5"><Lock size={15} /> বিনিয়োগের আবেদনের অনুমতি বন্ধ আছে।</p>}
        </Card>

        <p className="text-[11px] text-gray-400 flex items-center gap-1 px-1">
          <Wallet size={12} /> <TrendingUp size={12} /> <CalendarDays size={12} /> <HandCoins size={12} />
          হিসাব শুধু দেখার জন্য — বদলাতে হলে মূল মালিকের সঙ্গে যোগাযোগ করুন।
        </p>
      </main>
    </div>
  );
}
