import { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Loader2, LogOut, Lock, Send, Plus, Trash2, Target, LayoutDashboard,
  Store, ClipboardList, HandCoins, MoreHorizontal, Play, MapPin, Phone,
  Bookmark, Undo2, PackageX, Search,
} from 'lucide-react';
import { useAppContext } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { formatMoney, toBangla, formatDate, friendlyErrorMessage, PAYMENT_METHODS, localDateStr } from '../lib/utils';
import { showAppToast } from '../components/PremiumToast';
import { PageHeader, InfoTip } from '../components/ui';
import { getDemoIdentity, isMissingAccessTable, SQL17_HINT } from '../lib/access';
import {
  demoIdentityStaff, demoOfficers, demoOfficerOrders, demoOfficerCollections,
  demoOfficerTargetFor, demoDepotDealers, demoProducts, demoCompanies,
  demoSubmitOfficerOrder, demoOfficerCollectionRequests, demoOfficerReturns,
  demoOfficerBookings, demoOfficerDayLogs, demoOfficerLocations,
  demoBookProduct, demoCancelBooking, demoSubmitOfficerCollection,
  demoSubmitOfficerReturn, demoOfficerStartDay, demoOfficerPostLocation,
  demoRolePermissions,
} from '../lib/demoData';

const money = (v: any) => `৳${formatMoney(Math.round(Number(v) || 0))}`;
const statusBn = (s: string) => s === 'pending' ? 'পেন্ডিং — অনুমোদনের অপেক্ষায়'
  : s === 'approved' ? 'অনুমোদিত — ফাইনাল' : 'বাতিল';
const inputCls = 'w-full border border-gray-300 rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue bg-white';
const btnCls = 'bg-da-depotBlue text-white py-2.5 px-4 rounded-xl font-bold flex items-center justify-center gap-2 active:scale-95 transition disabled:opacity-50 text-sm';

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
function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-white border border-gray-200 rounded-xl p-3 shadow-sm">
      <p className="text-[11px] font-bold text-gray-500">{label}</p>
      <p className="text-lg font-black text-da-depotNavy">{value}</p>
    </div>
  );
}
function StatusBadge({ status }: { status: string }) {
  return (
    <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full shrink-0 ${status === 'pending' ? 'bg-amber-100 text-amber-800' : status === 'approved' ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-700'}`}>
      {statusBn(status)}
    </span>
  );
}
function Locked({ text }: { text: string }) {
  return <Card title={text}><p className="text-sm text-gray-500 font-bold flex gap-1.5"><Lock size={15} /> এই অনুমতি বন্ধ আছে — মালিকের সঙ্গে যোগাযোগ করুন।</p></Card>;
}

type Tab = 'dashboard' | 'dealers' | 'order' | 'collection' | 'more';
interface OrderLine { product_id: string; quantity: string; rate: string; }

export default function OfficerPortalPage({ onBack }: { onBack?: () => void }) {
  const { isDemoMode, demoVersion } = useAppContext();
  const { activeBusiness, staffMember, signOut } = useAuth();
  const [tab, setTab] = useState<Tab>('dashboard');
  const [real, setReal] = useState<any>(null);
  const [rolePerms, setRolePerms] = useState<any>({});
  const [loading, setLoading] = useState(!isDemoMode);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  // অর্ডার ফর্ম
  const [partyId, setPartyId] = useState('');
  const [lines, setLines] = useState<OrderLine[]>([{ product_id: '', quantity: '', rate: '' }]);
  const [paid, setPaid] = useState('');
  const [note, setNote] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [orderFilter, setOrderFilter] = useState('all');
  // আদায় ফর্ম
  const [colDealer, setColDealer] = useState('');
  const [colAmount, setColAmount] = useState('');
  const [colMethod, setColMethod] = useState('cash');
  const [colNote, setColNote] = useState('');
  // রিটার্ন/ড্যামেজ
  const [retKind, setRetKind] = useState<'return' | 'damage'>('return');
  const [retDealer, setRetDealer] = useState('');
  const [retLines, setRetLines] = useState<OrderLine[]>([{ product_id: '', quantity: '', rate: '' }]);
  const [retNote, setRetNote] = useState('');
  // বুকিং
  const [bookProduct, setBookProduct] = useState('');
  const [bookQty, setBookQty] = useState('');
  const [bookDealer, setBookDealer] = useState('');
  // খোঁজা ও তারিখ
  const [dealerSearch, setDealerSearch] = useState('');
  const [productSearch, setProductSearch] = useState('');
  const [fromDate, setFromDate] = useState(localDateStr());
  const [toDate, setToDate] = useState(localDateStr());
  const [rangeStats, setRangeStats] = useState<any>(null);

  const loadReal = useCallback(async () => {
    if (isDemoMode) return;
    setLoading(true); setError('');
    const { data, error: err } = await supabase.rpc('app_officer_portal');
    if (err) setError(isMissingAccessTable(err) ? SQL17_HINT : friendlyErrorMessage(err, 'তথ্য আনা যায়নি'));
    else {
      setReal(data);
      if (data?.business?.id) {
        const rp = await supabase.rpc('app_get_role_permissions', { p_business_id: data.business.id });
        if (!rp.error) setRolePerms(rp.data || {});
      }
    }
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
    const isToday = (t: number) => { const d = new Date(t); return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate(); };
    const approvedMonth = orders.filter((o: any) => o.status === 'approved' && inMonth(o.rawDate || Date.now()));
    const collections = demoOfficerCollections.filter((c: any) => String(c.officer_id) === String(officer.id));
    const returns = demoOfficerReturns.filter((r: any) => String(r.officer_id) === String(officer.id));
    const sum = (rows: any[], f: (r: any) => number) => rows.reduce((a, r) => a + f(r), 0);
    return {
      staff, officer, orders, collections, returns,
      collection_requests: demoOfficerCollectionRequests.filter((c: any) => String(c.officer_id) === String(officer.id)),
      bookings: demoOfficerBookings.filter((b: any) => b.status === 'active')
        .map((b: any) => ({ ...b, mine: String(b.officer_id) === String(officer.id) })),
      day_log: demoOfficerDayLogs.find((l: any) => String(l.officer_id) === String(officer.id)
        && String(l.log_date || '').slice(0, 10) === localDateStr()) || null,
      locations: demoOfficerLocations.filter((l: any) => String(l.officer_id) === String(officer.id)),
      target: demoOfficerTargetFor(String(officer.id)),
      achieved_month: sum(approvedMonth, (o: any) => Number(o.total_amount || 0)),
      commission_month: sum(approvedMonth, (o: any) => Number(o.commission_amount || 0)),
      commission_total: sum(orders.filter((o: any) => o.status === 'approved'), (o: any) => Number(o.commission_amount || 0)),
      dashboard: {
        today_sales: sum(orders.filter((o: any) => o.status === 'approved' && isToday(o.rawDate || 0)), (o: any) => Number(o.total_amount || 0)),
        today_collections: sum(collections.filter((c: any) => isToday(c.rawDate || 0)), (c: any) => Number(c.amount || 0)),
        today_returns: sum(returns.filter((r: any) => r.kind === 'return' && r.status === 'approved' && isToday(r.rawDate || 0)), (r: any) => Number(r.total_amount || 0)),
        today_damage: sum(returns.filter((r: any) => r.kind === 'damage' && r.status === 'approved' && isToday(r.rawDate || 0)), (r: any) => Number(r.total_amount || 0)),
      },
      dealers: demoDepotDealers.map((d: any) => ({
        id: d.id, name: d.name, phone: d.phone, area: d.area, due_balance: d.due_balance,
        last_visit: orders.filter((o: any) => String(o.party_id) === String(d.id))
          .map((o: any) => o.created_at).sort().reverse()[0] || null,
      })),
      products: demoProducts.filter((p: any) => p.is_depot)
        .map((p: any) => ({ id: String(p.id), name: p.name, rate: p.salePrice, stock: p.stock, company_name: p.company })),
      companies: demoCompanies.filter((c: any) => c.is_depot)
        .map((c: any) => ({ id: String(c.id), name: c.name })),
      permissions: staff.permissions || {},
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDemoMode, demoVersion]);

  const data: any = isDemoMode ? demo : real;
  const staff: any = isDemoMode ? demo?.staff : staffMember;
  const permissions = data?.permissions || staff?.permissions || {};
  const rolePermissions = isDemoMode ? (demoRolePermissions?.OFFICER || {}) : (rolePerms?.OFFICER || {});
  const can = (key: string) => {
    if (permissions && key in permissions) return permissions[key] === true;
    if (rolePermissions && key in rolePermissions) return rolePermissions[key] === true;
    return true;
  };
  const blocked = staff && !['active', 'approved', ''].includes(String(staff.status || '').trim().toLowerCase());
  const products: any[] = data?.products || [];
  const dealers: any[] = data?.dealers || data?.parties || [];
  const companies: any[] = data?.companies || [];
  const bookings: any[] = data?.bookings || [];
  const bookingOf = (pid: string) => bookings.find((b: any) => String(b.product_id) === String(pid));
  const orderTotal = lines.reduce((a, l) => a + (Number(l.quantity) || 0) * (Number(l.rate) || 0), 0);
  const retTotal = retLines.reduce((a, l) => a + (Number(l.quantity) || 0) * (Number(l.rate) || 0), 0);

  const run = async (fn: () => Promise<void> | void, okMsg: string) => {
    setSaving(true);
    try {
      await fn();
      if (!isDemoMode) await loadReal();
      showAppToast(okMsg, 'success');
    } catch (e: any) {
      showAppToast(isMissingAccessTable(e) ? SQL17_HINT : (e.message || 'কাজটি হয়নি'), 'error');
    } finally { setSaving(false); }
  };
  const rpc = async (name: string, args?: any) => {
    const { data: d, error: err } = await supabase.rpc(name, args);
    if (err) throw new Error(isMissingAccessTable(err) ? SQL17_HINT : friendlyErrorMessage(err, 'কাজটি হয়নি'));
    return d;
  };

  const submitOrder = () => {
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
    if (paidNum < 0 || paidNum > itemsTotal) return showAppToast('জমার পরিমাণ ০ থেকে মোটের মধ্যে হতে হবে', 'error');
    run(async () => {
      if (isDemoMode) {
        demoSubmitOfficerOrder({
          staffId: staff.id, partyId,
          partyName: dealers.find(d => String(d.id) === String(partyId))?.name || '',
          items, paid: paidNum, paymentMethod, note,
        });
      } else {
        await rpc('app_submit_officer_order', {
          p_party_id: partyId, p_items: items, p_paid: paidNum,
          p_discount: 0, p_delivery: 0, p_payment_method: paymentMethod, p_note: note,
        });
      }
      setLines([{ product_id: '', quantity: '', rate: '' }]);
      setPaid(''); setNote('');
    }, 'অর্ডার পাঠানো হয়েছে — পেন্ডিং আছে। অনুমোদন দিলে তবেই স্টক ও বাকিতে উঠবে।');
  };

  const submitCollection = () => {
    const amount = Math.round(Number(colAmount) || 0);
    if (!colDealer) return showAppToast('ডিলার সিলেক্ট করুন', 'error');
    if (amount <= 0) return showAppToast('আদায়ের পরিমাণ দিন', 'error');
    run(async () => {
      if (isDemoMode) {
        demoSubmitOfficerCollection({
          staffId: staff.id, dealerId: colDealer,
          dealerName: dealers.find(d => String(d.id) === String(colDealer))?.name || '',
          amount, paymentMethod: colMethod, note: colNote, date: localDateStr(),
        });
      } else {
        await rpc('app_submit_officer_collection', {
          p_dealer_id: colDealer, p_amount: amount,
          p_payment_method: colMethod, p_note: colNote, p_date: localDateStr(),
        });
      }
      setColAmount(''); setColNote('');
    }, 'আদায় লেখা হয়েছে — পেন্ডিং আছে। অনুমোদন দিলে ডিলারের বাকি কমবে ও ক্যাশবক্সে উঠবে।');
  };

  const submitReturn = () => {
    const items = retLines
      .filter(l => l.product_id && Number(l.quantity) > 0 && Number(l.rate) > 0)
      .map(l => ({
        product_id: l.product_id,
        name: products.find(p => String(p.id) === String(l.product_id))?.name || '',
        quantity: Math.round(Number(l.quantity)),
        rate: Math.round(Number(l.rate)),
      }));
    if (!retDealer) return showAppToast('ডিলার সিলেক্ট করুন', 'error');
    if (items.length === 0) return showAppToast('অন্তত একটি পণ্য পরিমাণ ও দরসহ দিন', 'error');
    run(async () => {
      if (isDemoMode) {
        demoSubmitOfficerReturn({
          staffId: staff.id, dealerId: retDealer,
          dealerName: dealers.find(d => String(d.id) === String(retDealer))?.name || '',
          kind: retKind, items, note: retNote,
        });
      } else {
        await rpc('app_submit_officer_return', {
          p_dealer_id: retDealer, p_kind: retKind, p_items: items, p_note: retNote,
        });
      }
      setRetLines([{ product_id: '', quantity: '', rate: '' }]);
      setRetNote('');
    }, retKind === 'damage'
      ? 'ড্যামেজ লেখা হয়েছে — পেন্ডিং আছে। অনুমোদন দিলে ডিলারের বাকি কমবে।'
      : 'রিটার্ন লেখা হয়েছে — পেন্ডিং আছে। অনুমোদন দিলে স্টকে ফিরবে ও বাকি কমবে।');
  };

  const startDay = () => run(async () => {
    if (isDemoMode) demoOfficerStartDay({ staffId: staff.id });
    else await rpc('app_officer_start_day');
  }, 'দিন শুরু হয়েছে।');

  const postLocation = () => {
    if (!navigator.geolocation) return showAppToast('এই ডিভাইসে অবস্থান পাওয়া যাচ্ছে না', 'error');
    setSaving(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        run(async () => {
          const lat = pos.coords.latitude; const lng = pos.coords.longitude;
          if (isDemoMode) demoOfficerPostLocation({ staffId: staff.id, latitude: lat, longitude: lng });
          else await rpc('app_officer_post_location', {
            p_latitude: lat, p_longitude: lng, p_address: null, p_dealer_id: null, p_note: null,
          });
        }, 'অবস্থান পাঠানো হয়েছে।');
      },
      () => { setSaving(false); showAppToast('অবস্থান পাওয়া যায়নি — লোকেশন অনুমতি চালু করুন', 'error'); },
      { timeout: 15000 },
    );
  };

  const book = () => {
    if (!bookProduct) return showAppToast('পণ্য সিলেক্ট করুন', 'error');
    const qty = Math.round(Number(bookQty) || 0);
    if (qty <= 0) return showAppToast('বুকিংয়ের পরিমাণ দিন', 'error');
    run(async () => {
      if (isDemoMode) {
        demoBookProduct({
          staffId: staff.id, productId: bookProduct,
          productName: products.find(p => String(p.id) === String(bookProduct))?.name || '',
          quantity: qty, dealerId: bookDealer || undefined,
          dealerName: dealers.find(d => String(d.id) === String(bookDealer))?.name || undefined,
        });
      } else {
        await rpc('app_book_product', {
          p_product_id: bookProduct, p_quantity: qty, p_dealer_id: bookDealer || null,
        });
      }
      setBookQty('');
    }, 'মাল বুকিং হয়েছে — এই মাল এখন আপনার নামে বুকিং থাকবে।');
  };

  const cancelBooking = (b: any) => run(async () => {
    if (isDemoMode) demoCancelBooking({ id: b.id, actorName: staff.name, actorRole: 'OFFICER', actorStaffId: staff.id });
    else await rpc('app_cancel_booking', { p_booking_id: b.id, p_reason: null });
  }, 'বুকিং বাতিল হয়েছে।');

  const applyRange = () => run(async () => {
    if (isDemoMode) {
      const from = new Date(`${fromDate}T00:00:00`).getTime();
      const to = new Date(`${toDate}T23:59:59`).getTime();
      const inRange = (t: number) => t >= from && t <= to;
      const sum = (rows: any[], f: (r: any) => number) => rows.reduce((a, r) => a + f(r), 0);
      setRangeStats({
        sales: sum((data.orders || []).filter((o: any) => o.status === 'approved' && inRange(o.rawDate || 0)), (o: any) => Number(o.total_amount || 0)),
        collections: sum((data.collections || []).filter((c: any) => inRange(c.rawDate || 0)), (c: any) => Number(c.amount || 0)),
        returns: sum((data.returns || []).filter((r: any) => r.kind === 'return' && r.status === 'approved' && inRange(r.rawDate || 0)), (r: any) => Number(r.total_amount || 0)),
        damage: sum((data.returns || []).filter((r: any) => r.kind === 'damage' && r.status === 'approved' && inRange(r.rawDate || 0)), (r: any) => Number(r.total_amount || 0)),
      });
    } else {
      setRangeStats(await rpc('app_officer_dashboard', { p_from: fromDate, p_to: toDate }));
    }
  }, 'হিসাব আনা হয়েছে।');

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
  const dash = data.dashboard || {};
  const orders: any[] = data.orders || [];
  const shownOrders = orderFilter === 'all' ? orders : orders.filter((o: any) => o.status === orderFilter);
  const shownDealers = dealers.filter((d: any) => !dealerSearch
    || String(d.name || '').includes(dealerSearch) || String(d.phone || '').includes(dealerSearch));
  const shownProducts = products.filter((p: any) => !productSearch
    || String(p.name || '').includes(productSearch) || String(p.company_name || '').includes(productSearch));

  const lineEditor = (
    ls: OrderLine[], setLs: (v: OrderLine[]) => void,
  ) => (
    <>
      {ls.map((line, i) => {
        const bk = line.product_id ? bookingOf(line.product_id) : null;
        return (
          <div key={i}>
            <div className="grid grid-cols-[1fr_70px_90px_32px] gap-1.5">
              <select value={line.product_id}
                onChange={e => {
                  const p = products.find(x => String(x.id) === e.target.value);
                  setLs(ls.map((l, j) => j === i ? { ...l, product_id: e.target.value, rate: l.rate || String(p?.rate || '') } : l));
                }}
                className={`${inputCls} min-w-0`}>
                <option value="">পণ্য</option>
                {products.map((p: any) => <option key={p.id} value={p.id}>{p.name} (স্টক {toBangla(p.stock ?? 0)})</option>)}
              </select>
              <input type="number" inputMode="numeric" placeholder="পরিমাণ" value={line.quantity}
                onChange={e => setLs(ls.map((l, j) => j === i ? { ...l, quantity: e.target.value } : l))}
                className={inputCls} />
              <input type="number" inputMode="numeric" placeholder="দর" value={line.rate}
                onChange={e => setLs(ls.map((l, j) => j === i ? { ...l, rate: e.target.value } : l))}
                className={inputCls} />
              <button aria-label="লাইন মুছুন" onClick={() => setLs(ls.length > 1 ? ls.filter((_, j) => j !== i) : ls)}
                className="border border-red-200 text-red-500 rounded-lg flex items-center justify-center"><Trash2 size={15} /></button>
            </div>
            {bk && (
              <p className={`text-[11px] font-bold mt-1 ${bk.mine ? 'text-green-700' : 'text-red-600'}`}>
                {bk.mine ? 'এই মাল আপনার নামে বুকিং আছে।' : `এই মাল ${bk.officer_name || 'অন্য অফিসার'}-এর নামে বুকিং আছে — অর্ডার করা যাবে না।`}
              </p>
            )}
          </div>
        );
      })}
      <button onClick={() => setLs([...ls, { product_id: '', quantity: '', rate: '' }])}
        className="text-da-depotBlue font-bold text-xs flex items-center gap-1 self-start">
        <Plus size={14} /> আরেকটি পণ্য
      </button>
    </>
  );

  const dealerSelect = (value: string, setValue: (v: string) => void) => (
    <select value={value} onChange={e => setValue(e.target.value)} className={inputCls}>
      <option value="">ডিলার সিলেক্ট করুন</option>
      {dealers.map((d: any) => (
        <option key={d.id} value={d.id}>{d.name}{d.due_balance != null ? ` (বাকি ${money(d.due_balance)})` : ''}</option>
      ))}
    </select>
  );

  const dashboardTab = (
    <>
      <div className="flex gap-2">
        {can('officer_day_start') && (
          <button onClick={startDay} disabled={saving || Boolean(data.day_log)} className={`${btnCls} flex-1`}>
            <Play size={16} /> {data.day_log ? 'দিন শুরু হয়েছে' : 'দিন শুরু'}
          </button>
        )}
        {can('officer_location') && (
          <button onClick={postLocation} disabled={saving} className={`${btnCls} flex-1 !bg-da-depotNavy`}>
            <MapPin size={16} /> অবস্থান পাঠান
          </button>
        )}
      </div>
      {can('officer_dashboard') ? (
        <>
          <div className="grid grid-cols-2 gap-2.5">
            <Stat label="আজকের বিক্রি (অনুমোদিত)" value={money(dash.today_sales)} />
            <Stat label="আজকের আদায়" value={money(dash.today_collections)} />
            <Stat label="আজকের রিটার্ন" value={money(dash.today_returns)} />
            <Stat label="আজকের ড্যামেজ" value={money(dash.today_damage)} />
          </div>
          <Card title="তারিখ দিয়ে হিসাব">
            <div className="grid grid-cols-2 gap-2">
              <label className="text-[11px] font-bold text-gray-500">শুরু তারিখ
                <input type="date" lang="bn-BD" value={fromDate} onChange={e => setFromDate(e.target.value)} className={inputCls} />
              </label>
              <label className="text-[11px] font-bold text-gray-500">শেষ তারিখ
                <input type="date" lang="bn-BD" value={toDate} onChange={e => setToDate(e.target.value)} className={inputCls} />
              </label>
            </div>
            <button onClick={applyRange} disabled={saving} className={`${btnCls} w-full mt-2`}>
              <Search size={15} /> হিসাব দেখুন
            </button>
            {rangeStats && (
              <div className="mt-2">
                <Row label="বিক্রি" value={money(rangeStats.sales)} bold />
                <Row label="আদায়" value={money(rangeStats.collections)} />
                <Row label="রিটার্ন" value={money(rangeStats.returns)} />
                <Row label="ড্যামেজ" value={money(rangeStats.damage)} />
              </div>
            )}
          </Card>
        </>
      ) : <Locked text="ড্যাশবোর্ড" />}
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
      {(data.locations || []).length > 0 && (
        <Card title="আমার পাঠানো অবস্থান">
          {(data.locations || []).slice(0, 10).map((l: any) => (
            <Row key={l.id}
              label={`${formatDate(l.created_at || '')}${l.dealer_name ? ` — ${l.dealer_name}` : ''}${l.address ? ` (${l.address})` : ''}`}
              value={l.latitude != null ? `${toBangla(Number(l.latitude).toFixed(4))}, ${toBangla(Number(l.longitude).toFixed(4))}` : '—'} />
          ))}
        </Card>
      )}
    </>
  );

  const dealersTab = !can('officer_dealers') ? <Locked text="ডিলার তালিকা" /> : (
    <Card title="ডিলার তালিকা">
      <input type="text" placeholder="নাম বা মোবাইল দিয়ে খুঁজুন" value={dealerSearch}
        onChange={e => setDealerSearch(e.target.value)} className={`${inputCls} mb-2`} />
      {shownDealers.length === 0
        ? <p className="text-sm text-gray-500">কোনো ডিলার পাওয়া যায়নি।</p>
        : shownDealers.map((d: any) => (
          <div key={d.id} className="border border-gray-200 rounded-lg p-2.5 mb-2">
            <div className="flex justify-between gap-2 text-sm">
              <span className="font-bold text-gray-800">{d.name}</span>
              <span className="font-black text-da-depotNavy">বাকি {money(d.due_balance)}</span>
            </div>
            <p className="text-[11px] text-gray-500 mt-0.5">
              {d.area ? `${d.area} | ` : ''}{d.phone || ''}
              {d.last_visit ? ` | শেষ অর্ডার: ${formatDate(d.last_visit)}` : ' | এখনো অর্ডার হয়নি'}
            </p>
            <div className="flex gap-2 mt-2">
              {d.phone && (
                <a href={`tel:${d.phone}`} className="flex-1 border border-gray-300 rounded-lg py-1.5 text-xs font-bold flex items-center justify-center gap-1">
                  <Phone size={13} /> কল
                </a>
              )}
              {can('officer_create_order') && (
                <button onClick={() => { setPartyId(String(d.id)); setTab('order'); }}
                  className="flex-1 bg-da-depotBlue text-white rounded-lg py-1.5 text-xs font-bold">অর্ডার কাটুন</button>
              )}
              {can('officer_create_collection') && (
                <button onClick={() => { setColDealer(String(d.id)); setTab('collection'); }}
                  className="flex-1 bg-da-depotNavy text-white rounded-lg py-1.5 text-xs font-bold">আদায় লিখুন</button>
              )}
            </div>
          </div>
        ))}
    </Card>
  );

  const orderTab = (
    <>
      {can('officer_create_order') ? (
        <Card title="নতুন অর্ডার কাটুন">
          <div className="flex flex-col gap-2">
            {dealerSelect(partyId, setPartyId)}
            {lineEditor(lines, setLines)}
            <div className="grid grid-cols-2 gap-2">
              <input type="number" inputMode="numeric" placeholder="জমা টাকা (ঐচ্ছিক)" value={paid}
                onChange={e => setPaid(e.target.value)} className={inputCls} />
              <select value={paymentMethod} onChange={e => setPaymentMethod(e.target.value)} className={inputCls}>
                {PAYMENT_METHODS.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
              </select>
            </div>
            <input type="text" placeholder="নোট (ঐচ্ছিক)" value={note} onChange={e => setNote(e.target.value)} className={inputCls} />
            <Row label="অর্ডারের মোট" value={money(orderTotal)} bold />
            <button onClick={submitOrder} disabled={saving} className={btnCls}>
              {saving ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />} অর্ডার পাঠান (পেন্ডিং)
            </button>
            <InfoTip text="পেন্ডিং অর্ডারে স্টক বা ডিলারের বাকি বদলায় না। মালিক/ম্যানেজার অনুমোদন দিলে তবেই ফাইনাল বিক্রি হবে; বাতিল হলে কারণসহ নিচে দেখা যাবে। অন্য অফিসারের বুকিং করা মাল অর্ডার করা যাবে না।" />
          </div>
        </Card>
      ) : <Locked text="নতুন অর্ডার" />}
      {can('officer_orders') && (
        <Card title="আমার অর্ডার">
          <div className="flex gap-1.5 mb-2 flex-wrap">
            {[['all', 'সব'], ['pending', 'পেন্ডিং'], ['approved', 'পৌঁছেছে/অনুমোদিত'], ['rejected', 'বাতিল']].map(([v, label]) => (
              <button key={v} onClick={() => setOrderFilter(v)}
                className={`text-[11px] font-bold px-2.5 py-1 rounded-full border ${orderFilter === v ? 'bg-da-depotBlue text-white border-da-depotBlue' : 'bg-white text-gray-600 border-gray-300'}`}>
                {label}
              </button>
            ))}
          </div>
          {shownOrders.length === 0
            ? <p className="text-sm text-gray-500">এই অবস্থায় কোনো অর্ডার নেই।</p>
            : shownOrders.map((o: any) => (
              <div key={o.id} className="border border-gray-200 rounded-lg p-2.5 mb-2">
                <div className="flex justify-between gap-2 text-sm">
                  <span className="font-bold text-gray-800">{o.party_name} — {money(o.total_amount)}</span>
                  <StatusBadge status={o.status} />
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
    </>
  );

  const collectionTab = (
    <>
      {can('officer_create_collection') ? (
        <Card title="আদায় লিখুন">
          <div className="flex flex-col gap-2">
            {dealerSelect(colDealer, setColDealer)}
            <div className="grid grid-cols-2 gap-2">
              <input type="number" inputMode="numeric" placeholder="আদায়ের পরিমাণ" value={colAmount}
                onChange={e => setColAmount(e.target.value)} className={inputCls} />
              <select value={colMethod} onChange={e => setColMethod(e.target.value)} className={inputCls}>
                {PAYMENT_METHODS.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
              </select>
            </div>
            <input type="text" placeholder="নোট (ঐচ্ছিক)" value={colNote} onChange={e => setColNote(e.target.value)} className={inputCls} />
            <button onClick={submitCollection} disabled={saving} className={btnCls}>
              {saving ? <Loader2 size={16} className="animate-spin" /> : <HandCoins size={16} />} আদায় পাঠান (পেন্ডিং)
            </button>
            <InfoTip text="আদায় পেন্ডিং থাকবে — মালিক/ম্যানেজার অনুমোদন দিলে ডিলারের বাকি কমবে ও ক্যাশবক্সে উঠবে।" />
          </div>
        </Card>
      ) : <Locked text="আদায় লেখা" />}
      {can('officer_collections') && (
        <Card title="আমার আদায়">
          {(data.collection_requests || []).map((c: any) => (
            <div key={c.id} className="border border-gray-200 rounded-lg p-2.5 mb-2">
              <div className="flex justify-between gap-2 text-sm">
                <span className="font-bold text-gray-800">{c.dealer_name || c.party_name} — {money(c.amount)}</span>
                <StatusBadge status={c.status} />
              </div>
              <p className="text-[11px] text-gray-500 mt-1">
                {formatDate(c.payment_date || c.created_at || '')}
                {c.note ? ` | ${c.note}` : ''}
                {c.status === 'rejected' && c.decision_reason ? ` | বাতিলের কারণ: ${c.decision_reason}` : ''}
              </p>
            </div>
          ))}
          {(data.collections || []).length === 0 && (data.collection_requests || []).length === 0
            ? <p className="text-sm text-gray-500">এখনো কোনো আদায়ের রেকর্ড নেই।</p>
            : (data.collections || []).map((c: any) => (
              <Row key={c.id} label={`${formatDate(c.payment_date || c.created_at || '')} — ${c.party_name || ''}${c.note ? ` (${c.note})` : ''}`}
                value={money(c.amount)} />
            ))}
          <Row label="মোট আদায় (অনুমোদিত)" value={money((data.collections || []).reduce((a: number, c: any) => a + Number(c.amount || 0), 0))} bold />
        </Card>
      )}
    </>
  );

  const moreTab = (
    <>
      {(can('officer_create_return') || can('officer_damage')) ? (
        <Card title="রিটার্ন / ড্যামেজ লিখুন">
          <div className="flex flex-col gap-2">
            <div className="grid grid-cols-2 gap-2">
              <button onClick={() => setRetKind('return')} disabled={!can('officer_create_return')}
                className={`py-2 rounded-xl text-sm font-bold border flex items-center justify-center gap-1.5 disabled:opacity-40 ${retKind === 'return' ? 'bg-da-depotBlue text-white border-da-depotBlue' : 'bg-white text-gray-600 border-gray-300'}`}>
                <Undo2 size={15} /> ভালো মাল রিটার্ন
              </button>
              <button onClick={() => setRetKind('damage')} disabled={!can('officer_damage')}
                className={`py-2 rounded-xl text-sm font-bold border flex items-center justify-center gap-1.5 disabled:opacity-40 ${retKind === 'damage' ? 'bg-red-600 text-white border-red-600' : 'bg-white text-gray-600 border-gray-300'}`}>
                <PackageX size={15} /> ড্যামেজ মাল
              </button>
            </div>
            {dealerSelect(retDealer, setRetDealer)}
            {lineEditor(retLines, setRetLines)}
            <input type="text" placeholder="নোট (ঐচ্ছিক)" value={retNote} onChange={e => setRetNote(e.target.value)} className={inputCls} />
            <Row label="মোট মূল্য" value={money(retTotal)} bold />
            <button onClick={submitReturn} disabled={saving} className={btnCls}>
              {saving ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
              {retKind === 'damage' ? 'ড্যামেজ পাঠান (পেন্ডিং)' : 'রিটার্ন পাঠান (পেন্ডিং)'}
            </button>
            <InfoTip text="রিটার্ন/ড্যামেজ পেন্ডিং থাকবে — অনুমোদন দিলে ভালো মাল স্টকে ফিরবে, ড্যামেজ স্টকে উঠবে না; দুই ক্ষেত্রেই ডিলারের বাকি কমবে।" />
          </div>
        </Card>
      ) : <Locked text="রিটার্ন / ড্যামেজ" />}
      {can('officer_returns') && (data.returns || []).length > 0 && (
        <Card title="আমার রিটার্ন / ড্যামেজ">
          {(data.returns || []).map((r: any) => (
            <div key={r.id} className="border border-gray-200 rounded-lg p-2.5 mb-2">
              <div className="flex justify-between gap-2 text-sm">
                <span className="font-bold text-gray-800">
                  {r.kind === 'damage' ? 'ড্যামেজ' : 'রিটার্ন'} — {r.dealer_name || r.party_name} — {money(r.total_amount)}
                </span>
                <StatusBadge status={r.status} />
              </div>
              <p className="text-[11px] text-gray-500 mt-1">
                {formatDate(r.created_at || '')}
                {(r.items || []).length ? ` | ${r.items.map((i: any) => `${i.name} ×${toBangla(i.quantity)}`).join(', ')}` : ''}
                {r.status === 'rejected' && r.decision_reason ? ` | বাতিলের কারণ: ${r.decision_reason}` : ''}
              </p>
            </div>
          ))}
        </Card>
      )}
      {can('officer_booking') ? (
        <Card title="মাল বুকিং">
          <div className="flex flex-col gap-2">
            <select value={bookProduct} onChange={e => setBookProduct(e.target.value)} className={inputCls}>
              <option value="">পণ্য সিলেক্ট করুন</option>
              {products.map((p: any) => {
                const bk = bookingOf(String(p.id));
                return (
                  <option key={p.id} value={p.id}>
                    {p.name} (স্টক {toBangla(p.stock ?? 0)}){bk ? (bk.mine ? ' — আপনার বুকিং' : ` — ${bk.officer_name || 'অন্য অফিসার'}-এর বুকিং`) : ''}
                  </option>
                );
              })}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <input type="number" inputMode="numeric" placeholder="পরিমাণ" value={bookQty}
                onChange={e => setBookQty(e.target.value)} className={inputCls} />
              <select value={bookDealer} onChange={e => setBookDealer(e.target.value)} className={inputCls}>
                <option value="">ডিলার (ঐচ্ছিক)</option>
                {dealers.map((d: any) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </div>
            <button onClick={book} disabled={saving} className={btnCls}>
              {saving ? <Loader2 size={16} className="animate-spin" /> : <Bookmark size={16} />} বুকিং করুন
            </button>
            <InfoTip text="যে অফিসার আগে বুকিং করবেন মাল তাঁর নামেই বুকিং থাকবে — অন্য অফিসার ওই মাল বুকিং বা অর্ডার করতে পারবেন না। বুকিং বাতিল বা মেয়াদ শেষ হলে আবার খুলবে।" />
          </div>
          {bookings.length > 0 && (
            <div className="mt-3">
              <p className="text-xs font-black text-gray-700 mb-1.5">চলমান বুকিং</p>
              {bookings.map((b: any) => (
                <div key={b.id} className="border border-gray-200 rounded-lg p-2.5 mb-2">
                  <div className="flex justify-between gap-2 text-sm">
                    <span className="font-bold text-gray-800">{b.product_name} ×{toBangla(b.quantity)}</span>
                    <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${b.mine ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-700'}`}>
                      {b.mine ? 'আমার বুকিং' : `${b.officer_name || 'অন্য অফিসার'}-এর বুকিং`}
                    </span>
                  </div>
                  <p className="text-[11px] text-gray-500 mt-1">
                    {b.dealer_name ? `ডিলার: ${b.dealer_name} | ` : ''}
                    {b.expires_at ? `মেয়াদ: ${formatDate(b.expires_at)} পর্যন্ত` : ''}
                  </p>
                  {b.mine && (
                    <button onClick={() => cancelBooking(b)} disabled={saving}
                      className="mt-2 border border-red-200 text-red-600 rounded-lg py-1.5 px-3 text-xs font-bold">
                      বুকিং বাতিল করুন
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>
      ) : <Locked text="মাল বুকিং" />}
      {can('officer_products') && (
        <Card title="পণ্য তালিকা (দামসহ)">
          <input type="text" placeholder="পণ্য বা কোম্পানি দিয়ে খুঁজুন" value={productSearch}
            onChange={e => setProductSearch(e.target.value)} className={`${inputCls} mb-2`} />
          {shownProducts.length === 0
            ? <p className="text-sm text-gray-500">কোনো পণ্য পাওয়া যায়নি।</p>
            : shownProducts.map((p: any) => {
              const bk = bookingOf(String(p.id));
              return (
                <Row key={p.id}
                  label={`${p.name}${p.company_name ? ` (${p.company_name})` : ''} — স্টক ${toBangla(p.stock ?? 0)}${bk ? (bk.mine ? ' — আমার বুকিং' : ` — ${bk.officer_name || 'অন্য অফিসার'}-এর বুকিং`) : ''}`}
                  value={money(p.rate)} />
              );
            })}
        </Card>
      )}
      {can('officer_companies') && companies.length > 0 && (
        <Card title="কোম্পানি তালিকা">
          {companies.map((c: any) => (
            <Row key={c.id} label={c.name} value={c.phone || c.contact_name || '—'} />
          ))}
        </Card>
      )}
    </>
  );

  const tabs: { key: Tab; label: string; icon: any }[] = [
    { key: 'dashboard', label: 'ড্যাশবোর্ড', icon: LayoutDashboard },
    { key: 'dealers', label: 'ডিলার', icon: Store },
    { key: 'order', label: 'অর্ডার', icon: ClipboardList },
    { key: 'collection', label: 'আদায়', icon: HandCoins },
    { key: 'more', label: 'আরো', icon: MoreHorizontal },
  ];

  return (
    <div className="h-[100dvh] bg-da-depotBg flex flex-col overflow-hidden">
      <PageHeader title="আমার অফিসার হিসাব" subtitle={`${data.officer.name}${data.officer.area ? ` — ${data.officer.area}` : ''}`} mode="depot" onBack={onBack}
        right={<button onClick={signOut} aria-label="লগআউট" className="p-1.5 bg-white/10 rounded-lg hover:bg-white/20"><LogOut size={18} /></button>} />
      <main className="flex-1 overflow-y-auto p-2.5 flex flex-col gap-3 pb-24 w-full max-w-3xl mx-auto">
        <InfoTip text="আপনি শুধু নিজের হিসাব দেখতে পাবেন। অর্ডার, আদায়, রিটার্ন ও ড্যামেজ পেন্ডিং থাকবে — মালিক/ম্যানেজার অনুমোদন দিলে তবেই হিসাবে উঠবে। স্টক ও কেনা মালিকের কাজ।" />
        {tab === 'dashboard' && dashboardTab}
        {tab === 'dealers' && dealersTab}
        {tab === 'order' && orderTab}
        {tab === 'collection' && collectionTab}
        {tab === 'more' && moreTab}
      </main>
      <nav className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 shadow-[0_-2px_10px_rgba(0,0,0,0.06)] z-40">
        <div className="max-w-3xl mx-auto grid grid-cols-5">
          {tabs.map(t => {
            const Icon = t.icon;
            const active = tab === t.key;
            return (
              <button key={t.key} onClick={() => setTab(t.key)}
                className={`py-2 flex flex-col items-center gap-0.5 text-[11px] font-bold ${active ? 'text-da-depotBlue' : 'text-gray-500'}`}>
                <Icon size={20} />
                {t.label}
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
