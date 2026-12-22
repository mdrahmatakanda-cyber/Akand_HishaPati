import { useState, useEffect, useMemo, useCallback } from 'react';
import { Loader2, LogOut, Lock, Send, Plus, Trash2, Target } from 'lucide-react';
import { useAppContext } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { formatMoney, toBangla, formatDate, friendlyErrorMessage, PAYMENT_METHODS } from '../lib/utils';
import { showAppToast } from '../components/PremiumToast';
import { PageHeader, InfoTip } from '../components/ui';
import { getDemoIdentity, hasPermission, isMissingAccessTable, SQL17_HINT } from '../lib/access';
import {
  demoIdentityStaff, demoOfficers, demoOfficerOrders, demoOfficerCollections,
  demoOfficerTargetFor, demoDepotDealers, demoProducts, demoSubmitOfficerOrder,
} from '../lib/demoData';

const money = (v: any) => `৳${formatMoney(Math.round(Number(v) || 0))}`;
const statusBn = (s: string) => s === 'pending' ? 'পেন্ডিং — অনুমোদনের অপেক্ষায়'
  : s === 'approved' ? 'অনুমোদিত — ফাইনাল বিক্রি' : 'বাতিল';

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

interface OrderLine { product_id: string; quantity: string; rate: string; }

export default function OfficerPortalPage({ onBack }: { onBack?: () => void }) {
  const { isDemoMode, demoVersion } = useAppContext();
  const { activeBusiness, staffMember, signOut } = useAuth();
  const [real, setReal] = useState<any>(null);
  const [loading, setLoading] = useState(!isDemoMode);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [partyId, setPartyId] = useState('');
  const [lines, setLines] = useState<OrderLine[]>([{ product_id: '', quantity: '', rate: '' }]);
  const [paid, setPaid] = useState('');
  const [note, setNote] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('cash');

  const loadReal = useCallback(async () => {
    if (isDemoMode) return;
    setLoading(true); setError('');
    const { data, error: err } = await supabase.rpc('app_officer_portal');
    if (err) setError(isMissingAccessTable(err) ? SQL17_HINT : friendlyErrorMessage(err, 'তথ্য আনা যায়নি'));
    else setReal(data);
    setLoading(false);
  }, [isDemoMode]);
  useEffect(() => { loadReal(); }, [loadReal, activeBusiness?.id]);

  const demo = useMemo(() => {
    if (!isDemoMode) return null;
    const staff: any = demoIdentityStaff(getDemoIdentity());
    const officer: any = demoOfficers.find((o: any) => String(o.id) === String(staff?.officer_id));
    if (!staff || !officer) return { staff, officer: null };
    const orders = demoOfficerOrders.filter((o: any) => String(o.officer_id) === String(officer.id));
    const now = new Date();
    const inMonth = (t: number) => { const d = new Date(t); return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth(); };
    const approvedMonth = orders.filter((o: any) => o.status === 'approved' && inMonth(o.rawDate || Date.now()));
    return {
      staff, officer, orders,
      collections: demoOfficerCollections.filter((c: any) => String(c.officer_id) === String(officer.id)),
      target: demoOfficerTargetFor(String(officer.id)),
      achieved_month: approvedMonth.reduce((a: number, o: any) => a + Number(o.total_amount || 0), 0),
      commission_month: approvedMonth.reduce((a: number, o: any) => a + Number(o.commission_amount || 0), 0),
      commission_total: orders.filter((o: any) => o.status === 'approved')
        .reduce((a: number, o: any) => a + Number(o.commission_amount || 0), 0),
      dealers: demoDepotDealers.map((d: any) => ({ id: d.id, name: d.name })),
      products: demoProducts.filter((p: any) => p.is_depot)
        .map((p: any) => ({ id: String(p.id), name: p.name, rate: p.salePrice, stock: p.stock })),
      permissions: staff.permissions || {},
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDemoMode, demoVersion]);

  const data: any = isDemoMode ? demo : real;
  const staff: any = isDemoMode ? demo?.staff : staffMember;
  const permissions = data?.permissions || staff?.permissions || {};
  const can = (key: string) => hasPermission(permissions, 'OFFICER', key);
  const blocked = staff && !['active', 'approved', ''].includes(String(staff.status || '').trim().toLowerCase());
  const products: any[] = data?.products || [];
  const dealers: any[] = data?.dealers || data?.parties || [];
  const orderTotal = lines.reduce((a, l) => a + (Number(l.quantity) || 0) * (Number(l.rate) || 0), 0);

  const submit = async () => {
    const items = lines
      .filter(l => l.product_id && Number(l.quantity) > 0 && Number(l.rate) > 0)
      .map(l => ({
        product_id: l.product_id,
        name: products.find(p => String(p.id) === String(l.product_id))?.name || '',
        quantity: Math.round(Number(l.quantity)),
        rate: Math.round(Number(l.rate)),
      }));
    if (!partyId) return showAppToast('ডিলার সিলেক্ট করুন', 'error');
    if (items.length === 0) return showAppToast('অন্তত একটি পণ্য পরিমাণ ও দরসহ দিন', 'error');
    const paidNum = Math.round(Number(paid) || 0);
    const itemsTotal = items.reduce((a, i) => a + i.quantity * i.rate, 0);
    if (paidNum < 0 || paidNum > itemsTotal) {
      return showAppToast('জমার পরিমাণ ০ থেকে মোটের মধ্যে হতে হবে', 'error');
    }
    setSaving(true);
    try {
      if (isDemoMode) {
        demoSubmitOfficerOrder({
          staffId: staff.id, partyId,
          partyName: dealers.find(d => String(d.id) === String(partyId))?.name || '',
          items, paid: paidNum, paymentMethod, note,
        });
      } else {
        const { error: err } = await supabase.rpc('app_submit_officer_order', {
          p_party_id: partyId, p_items: items, p_paid: paidNum,
          p_discount: 0, p_delivery: 0, p_payment_method: paymentMethod, p_note: note,
        });
        if (err) throw new Error(isMissingAccessTable(err) ? SQL17_HINT : friendlyErrorMessage(err, 'অর্ডার পাঠানো যায়নি'));
        await loadReal();
      }
      setLines([{ product_id: '', quantity: '', rate: '' }]);
      setPaid(''); setNote('');
      showAppToast('অর্ডার পাঠানো হয়েছে — পেন্ডিং আছে। মালিক/ম্যানেজার অনুমোদন দিলে তবেই স্টক ও বাকিতে উঠবে।', 'success');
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
  if (error || !data?.officer) {
    return (
      <div className="h-[100dvh] bg-da-depotBg flex flex-col items-center justify-center p-5 text-center">
        <Lock size={36} className="text-amber-500 mb-3" />
        <h1 className="font-bold text-lg text-gray-800">অফিসারের হিসাব আনা যায়নি</h1>
        <p className="text-sm text-gray-500 mt-1 mb-5 max-w-md">{error || 'আপনার লগইনের সঙ্গে কোনো অফিসারের রেকর্ড যুক্ত নেই — মালিককে বলুন অ্যাপ অ্যাক্সেস থেকে যুক্ত করে দিতে।'}</p>
        <div className="flex gap-2">
          <button onClick={loadReal} className="bg-da-depotBlue text-white px-5 py-2.5 rounded-xl font-bold">আবার চেষ্টা</button>
          <button onClick={signOut} className="bg-white border border-gray-300 px-5 py-2.5 rounded-xl font-bold">লগআউট</button>
        </div>
      </div>
    );
  }

  const target = Number(data.target || 0);
  const achieved = Number(data.achieved_month || 0);
  const pct = target > 0 ? Math.min(100, achieved / target * 100) : 0;

  return (
    <div className="h-[100dvh] bg-da-depotBg flex flex-col overflow-hidden">
      <PageHeader title="আমার অফিসার হিসাব" subtitle={`${data.officer.name}${data.officer.area ? ` — ${data.officer.area}` : ''}`} onBack={onBack}
        right={<button onClick={signOut} aria-label="লগআউট" className="p-1.5 bg-white/10 rounded-lg hover:bg-white/20"><LogOut size={18} /></button>} />
      <main className="flex-1 overflow-y-auto p-2.5 flex flex-col gap-3 pb-24 w-full max-w-3xl mx-auto">
        <InfoTip text="আপনি শুধু নিজের অর্ডার, আদায়, কমিশন আর টার্গেট দেখতে পাবেন। অর্ডার কাটলে পেন্ডিং থাকবে — অনুমোদনেই ফাইনাল হবে।" />

        {can('officer_target') && (
          <Card title="মাসিক টার্গেট">
            <Row label="এই মাসের টার্গেট" value={money(target)} />
            <Row label="পূরণ হয়েছে (অনুমোদিত অর্ডার)" value={money(achieved)} bold />
            <Row label="বাকি" value={money(Math.max(0, target - achieved))} />
            <div className="h-2.5 bg-da-depotBg rounded-full mt-2 overflow-hidden">
              <div className="h-full bg-da-depotBlue rounded-full transition-all" style={{ width: `${pct}%` }} />
            </div>
            <p className="text-[11px] font-bold text-gray-500 mt-1 flex items-center gap-1">
              <Target size={12} /> পূরণ {toBangla(pct.toFixed(1))}%
            </p>
          </Card>
        )}

        {can('officer_commission') && (
          <Card title="আমার কমিশন">
            <Row label="কমিশন হার" value={`${toBangla(data.officer.commission_rate || 0)}%`} />
            <Row label="এই মাসের কমিশন" value={money(data.commission_month)} />
            <Row label="মোট কমিশন (অনুমোদিত অর্ডারে)" value={money(data.commission_total)} bold />
          </Card>
        )}

        {can('officer_create_order') ? (
          <Card title="নতুন অর্ডার কাটুন">
            <div className="flex flex-col gap-2">
              <select value={partyId} onChange={e => setPartyId(e.target.value)}
                className="w-full border border-gray-300 rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue bg-white">
                <option value="">ডিলার সিলেক্ট করুন</option>
                {dealers.map((d: any) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
              {lines.map((line, i) => (
                <div key={i} className="grid grid-cols-[1fr_70px_90px_32px] gap-1.5">
                  <select value={line.product_id}
                    onChange={e => {
                      const p = products.find(x => String(x.id) === e.target.value);
                      setLines(lines.map((l, j) => j === i ? { ...l, product_id: e.target.value, rate: l.rate || String(p?.rate || '') } : l));
                    }}
                    className="border border-gray-300 rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue bg-white min-w-0">
                    <option value="">পণ্য</option>
                    {products.map((p: any) => <option key={p.id} value={p.id}>{p.name} (স্টক {toBangla(p.stock ?? 0)})</option>)}
                  </select>
                  <input type="number" inputMode="numeric" placeholder="পরিমাণ" value={line.quantity}
                    onChange={e => setLines(lines.map((l, j) => j === i ? { ...l, quantity: e.target.value } : l))}
                    className="border border-gray-300 rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" />
                  <input type="number" inputMode="numeric" placeholder="দর" value={line.rate}
                    onChange={e => setLines(lines.map((l, j) => j === i ? { ...l, rate: e.target.value } : l))}
                    className="border border-gray-300 rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" />
                  <button aria-label="লাইন মুছুন" onClick={() => setLines(lines.length > 1 ? lines.filter((_, j) => j !== i) : lines)}
                    className="border border-red-200 text-red-500 rounded-lg flex items-center justify-center"><Trash2 size={15} /></button>
                </div>
              ))}
              <button onClick={() => setLines([...lines, { product_id: '', quantity: '', rate: '' }])}
                className="text-da-depotBlue font-bold text-xs flex items-center gap-1 self-start">
                <Plus size={14} /> আরেকটি পণ্য
              </button>
              <div className="grid grid-cols-2 gap-2">
                <input type="number" inputMode="numeric" placeholder="জমা টাকা (ঐচ্ছিক)" value={paid}
                  onChange={e => setPaid(e.target.value)}
                  className="border border-gray-300 rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" />
                <select value={paymentMethod} onChange={e => setPaymentMethod(e.target.value)}
                  className="border border-gray-300 rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue bg-white">
                  {PAYMENT_METHODS.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
                </select>
              </div>
              <input type="text" placeholder="নোট (ঐচ্ছিক)" value={note} onChange={e => setNote(e.target.value)}
                className="border border-gray-300 rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" />
              <Row label="অর্ডারের মোট" value={money(orderTotal)} bold />
              <button onClick={submit} disabled={saving}
                className="bg-da-depotBlue text-white py-2.5 rounded-xl font-bold flex items-center justify-center gap-2 active:scale-95 transition disabled:opacity-50">
                {saving ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />} অর্ডার পাঠান (পেন্ডিং)
              </button>
              <InfoTip text="পেন্ডিং অর্ডারে স্টক বা ডিলারের বাকি বদলায় না। মালিক/ম্যানেজার অনুমোদন দিলে তবেই ফাইনাল বিক্রি হবে; বাতিল হলে কারণসহ নিচে দেখা যাবে।" />
            </div>
          </Card>
        ) : (
          <Card title="নতুন অর্ডার"><p className="text-sm text-gray-500 font-bold flex gap-1.5"><Lock size={15} /> অর্ডার কাটার অনুমতি বন্ধ আছে।</p></Card>
        )}

        {can('officer_orders') && (
          <Card title="আমার অর্ডার">
            {(data.orders || []).length === 0
              ? <p className="text-sm text-gray-500">এখনো কোনো অর্ডার নেই।</p>
              : (data.orders || []).map((o: any) => (
                <div key={o.id} className="border border-gray-200 rounded-lg p-2.5 mb-2">
                  <div className="flex justify-between gap-2 text-sm">
                    <span className="font-bold text-gray-800">{o.party_name} — {money(o.total_amount)}</span>
                    <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full shrink-0 ${o.status === 'pending' ? 'bg-amber-100 text-amber-800' : o.status === 'approved' ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-700'}`}>{statusBn(o.status)}</span>
                  </div>
                  <p className="text-[11px] text-gray-500 mt-1">
                    {formatDate(o.created_at || '')} | জমা {money(o.paid_amount)} | বাকি {money(o.due_amount)}
                    {o.status === 'approved' ? ` | কমিশন ${money(o.commission_amount)}` : ''}
                    {(o.items || []).length ? ` | ${o.items.map((i: any) => `${i.name} ×${toBangla(i.quantity)}`).join(', ')}` : ''}
                    {o.status === 'rejected' && o.decision_reason ? ` | বাতিলের কারণ: ${o.decision_reason}` : ''}
                    {o.decided_by_name ? ` | সিদ্ধান্ত: ${o.decided_by_name}` : ''}
                  </p>
                </div>
              ))}
          </Card>
        )}

        {can('officer_collections') && (
          <Card title="আমার আদায়">
            {(data.collections || []).length === 0
              ? <p className="text-sm text-gray-500">এখনো কোনো আদায়ের রেকর্ড নেই।</p>
              : (data.collections || []).map((c: any) => (
                <Row key={c.id} label={`${formatDate(c.payment_date || c.created_at || '')} — ${c.party_name || ''}${c.note ? ` (${c.note})` : ''}`}
                  value={money(c.amount)} />
              ))}
            <Row label="মোট আদায়" value={money((data.collections || []).reduce((a: number, c: any) => a + Number(c.amount || 0), 0))} bold />
          </Card>
        )}
      </main>
    </div>
  );
}
