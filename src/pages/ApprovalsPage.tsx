import { useState, useEffect, useMemo, useCallback } from 'react';
import { Loader2, Lock, Check, X, History } from 'lucide-react';
import { useAppContext } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { formatMoney, toBangla, formatDate, friendlyErrorMessage, paymentMethodLabel } from '../lib/utils';
import { showAppToast } from '../components/PremiumToast';
import { PageHeader, InfoTip, storedAppMode } from '../components/ui';
import { getDemoIdentity, hasPermission, isMissingAccessTable, SQL17_HINT } from '../lib/access';
import {
  demoIdentityStaff, demoOfficerOrders, demoInvestmentRequests, demoAuditLog,
  demoDecideOfficerOrder, demoDecideInvestmentRequest,
} from '../lib/demoData';

const money = (v: any) => `৳${formatMoney(Math.round(Number(v) || 0))}`;
const ACTION_BN: Record<string, string> = {
  login: 'লগইন করেছেন',
  investment_request: 'বিনিয়োগের আবেদন করেছেন',
  investment_approved: 'বিনিয়োগের আবেদন অনুমোদন দিয়েছেন',
  investment_rejected: 'বিনিয়োগের আবেদন বাতিল করেছেন',
  officer_order_submitted: 'অর্ডার কেটেছেন (পেন্ডিং)',
  officer_order_approved: 'অর্ডার অনুমোদন দিয়েছেন',
  officer_order_rejected: 'অর্ডার বাতিল করেছেন',
  permission_granted: 'একটি অনুমতি চালু করেছেন',
  permission_revoked: 'একটি অনুমতি বন্ধ করেছেন',
  account_enabled: 'একটি অ্যাকাউন্ট চালু করেছেন',
  account_disabled: 'একটি অ্যাকাউন্ট বন্ধ করেছেন',
  officer_target_set: 'অফিসারের মাসিক টার্গেট সেট করেছেন',
  staff_created: 'লগইন তৈরি করেছেন',
};

export default function ApprovalsPage({ onBack, onNavigate }: { onBack: () => void; onNavigate?: (screen: string) => void }) {
  const { isDemoMode, demoVersion } = useAppContext();
  const { activeBusiness, staffMember, staffRole, isOwnerOfActiveBusiness, user } = useAuth();
  const [orders, setOrders] = useState<any[]>([]);
  const [requests, setRequests] = useState<any[]>([]);
  const [audit, setAudit] = useState<any[]>([]);
  const [loading, setLoading] = useState(!isDemoMode);
  const [error, setError] = useState('');
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState('');

  // অফিসার শুধু ডিপোর — দোকান মোডে অফিসার অর্ডারের বিভাগই নয়।
  const isDepotBiz = isDemoMode ? storedAppMode() === 'depot' : activeBusiness?.type === 'depot';
  const demoStaff: any = isDemoMode ? demoIdentityStaff(getDemoIdentity()) : null;
  const actorRole = isDemoMode
    ? String(demoStaff?.role || 'OWNER').toUpperCase()
    : (isOwnerOfActiveBusiness ? 'OWNER' : String(staffRole || '').toUpperCase());
  const actorName = isDemoMode ? (demoStaff?.name || 'মালিক') : (user?.user_metadata?.name || user?.email || 'মালিক');
  const isOwner = actorRole === 'OWNER';
  const canApproveOrders = isOwner
    || (actorRole === 'MANAGER' && hasPermission(isDemoMode ? demoStaff?.permissions : staffMember?.permissions, 'MANAGER', 'manager_approve_orders'));
  const canViewAudit = isOwner
    || (actorRole === 'MANAGER' && hasPermission(isDemoMode ? demoStaff?.permissions : staffMember?.permissions, 'MANAGER', 'manager_view_audit'));

  const loadReal = useCallback(async () => {
    if (isDemoMode || !activeBusiness?.id) return;
    setLoading(true); setError('');
    try {
      const [o, r, a] = await Promise.all([
        supabase.from('officer_orders').select('*').eq('business_id', activeBusiness.id)
          .order('created_at', { ascending: false }).limit(100),
        supabase.from('partner_investment_requests').select('*').eq('business_id', activeBusiness.id)
          .order('created_at', { ascending: false }).limit(100),
        supabase.from('access_audit_log').select('*').eq('business_id', activeBusiness.id)
          .order('created_at', { ascending: false }).limit(100),
      ]);
      const firstErr = o.error || r.error;
      if (firstErr) throw new Error(isMissingAccessTable(firstErr) ? SQL17_HINT : friendlyErrorMessage(firstErr, 'তথ্য আনা যায়নি'));
      setOrders(o.data || []);
      setRequests(r.data || []);
      setAudit(a.error ? [] : (a.data || []));
    } catch (e: any) {
      setError(e.message);
    } finally { setLoading(false); }
  }, [isDemoMode, activeBusiness?.id]);
  useEffect(() => { loadReal(); }, [loadReal]);

  const view = useMemo(() => {
    if (!isDemoMode) return { orders, requests, audit };
    // ডেমোতেও মোড-ছাঁকনি: অন্য মোডের অর্ডার/আবেদন/ইতিহাস নয়।
    return {
      orders: demoOfficerOrders.filter((o: any) => Boolean(o.is_depot) === isDepotBiz),
      requests: demoInvestmentRequests.filter((r: any) => Boolean(r.is_depot) === isDepotBiz),
      audit: demoAuditLog.filter((a: any) => Boolean(a.is_depot) === isDepotBiz),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDemoMode, demoVersion, orders, requests, audit]);

  const decideOrder = async (order: any, approve: boolean) => {
    const reason = (reasons[order.id] || '').trim();
    if (!approve && !reason) return showAppToast('বাতিলের কারণ লিখুন', 'error');
    setBusyId(order.id);
    try {
      if (isDemoMode) {
        demoDecideOfficerOrder({ id: order.id, approve, reason, actorName, actorRole, actorStaffId: demoStaff?.id });
      } else {
        const { error: err } = await supabase.rpc('app_decide_officer_order', {
          p_order_id: order.id, p_approve: approve, p_reason: reason || null,
        });
        if (err) throw new Error(isMissingAccessTable(err) ? SQL17_HINT : friendlyErrorMessage(err, 'সিদ্ধান্ত সেভ হয়নি'));
        await loadReal();
      }
      showAppToast(approve ? 'অর্ডার অনুমোদিত — স্টক, বাকি ও লেজারে উঠেছে।' : 'অর্ডার বাতিল হয়েছে — কারণ অফিসার দেখতে পাবেন।', 'success');
    } catch (e: any) { showAppToast(e.message, 'error'); }
    finally { setBusyId(''); }
  };

  const decideRequest = async (req: any, approve: boolean) => {
    const reason = (reasons[req.id] || '').trim();
    if (!approve && !reason) return showAppToast('বাতিলের কারণ লিখুন', 'error');
    setBusyId(req.id);
    try {
      if (isDemoMode) {
        demoDecideInvestmentRequest({ id: req.id, approve, reason, actorName, actorRole });
      } else {
        const { error: err } = await supabase.rpc('app_decide_investment_request', {
          p_request_id: req.id, p_approve: approve, p_reason: reason || null,
        });
        if (err) throw new Error(isMissingAccessTable(err) ? SQL17_HINT : friendlyErrorMessage(err, 'সিদ্ধান্ত সেভ হয়নি'));
        await loadReal();
      }
      showAppToast(approve ? 'বিনিয়োগ অনুমোদিত — পার্টনারের হিসাবে উঠেছে।' : 'আবেদন বাতিল হয়েছে — কারণ পার্টনার দেখতে পাবেন।', 'success');
    } catch (e: any) { showAppToast(e.message, 'error'); }
    finally { setBusyId(''); }
  };

  const pendingOrders = view.orders.filter((o: any) => o.status === 'pending');
  const pendingRequests = view.requests.filter((r: any) => r.status === 'pending');
  const decided = [
    ...(isDepotBiz ? view.orders : []).filter((o: any) => o.status !== 'pending').map((o: any) => ({ ...o, kind: 'অর্ডার', title: `${o.officer_name || 'অফিসার'} → ${o.party_name}`, amount: o.total_amount })),
    ...view.requests.filter((r: any) => r.status !== 'pending').map((r: any) => ({ ...r, kind: 'বিনিয়োগ আবেদন', title: r.partner_name || 'পার্টনার', amount: r.amount })),
  ].slice(0, 20);

  const decisionButtons = (item: any, onDecide: (approve: boolean) => void) => (
    <div className="flex flex-col gap-1.5 mt-2">
      <input type="text" placeholder="বাতিল করলে কারণ লিখুন (আবশ্যক)" value={reasons[item.id] || ''}
        onChange={e => setReasons({ ...reasons, [item.id]: e.target.value })}
        className="border border-gray-300 rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" />
      <div className="flex gap-2">
        <button onClick={() => onDecide(true)} disabled={busyId === item.id}
          className="flex-1 bg-green-600 text-white py-2 rounded-lg font-bold text-sm flex items-center justify-center gap-1 active:scale-95 transition disabled:opacity-50">
          <Check size={15} /> অনুমোদন
        </button>
        <button onClick={() => onDecide(false)} disabled={busyId === item.id}
          className="flex-1 bg-white border border-red-300 text-red-600 py-2 rounded-lg font-bold text-sm flex items-center justify-center gap-1 active:scale-95 transition disabled:opacity-50">
          <X size={15} /> কারণসহ বাতিল
        </button>
      </div>
    </div>
  );

  return (
    <div className="h-[100dvh] bg-da-depotBg flex flex-col overflow-hidden">
      <PageHeader title="অনুমোদন ও ইতিহাস" subtitle={isDepotBiz ? `পেন্ডিং অর্ডার ${toBangla(pendingOrders.length)}টি, বিনিয়োগ আবেদন ${toBangla(pendingRequests.length)}টি` : `বিনিয়োগ আবেদন ${toBangla(pendingRequests.length)}টি`} onBack={onBack} />
      <main className="flex-1 overflow-y-auto p-2.5 flex flex-col gap-3 pb-24 w-full max-w-3xl mx-auto">
        {error && <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-sm text-red-700 font-bold">{error}</div>}
        {loading ? <div className="flex justify-center mt-10"><Loader2 className="animate-spin text-da-depotBlue" size={32} /></div> : (
          <>
            {isDepotBiz && (
            <section className="bg-white border border-gray-200 rounded-xl p-3 shadow-sm">
              <div className="flex items-center justify-between gap-2 mb-2">
                <h3 className="font-bold text-sm text-da-depotNavy">অফিসারের পেন্ডিং অর্ডার ({toBangla(pendingOrders.length)})</h3>
                {onNavigate && <button onClick={() => onNavigate('officer')} className="shrink-0 bg-da-depotBlue text-white px-3 py-1.5 rounded-lg font-bold text-xs shadow-sm active:scale-95 transition">অফিসার ও টার্গেট</button>}
              </div>
              {!canApproveOrders && <p className="text-sm text-gray-500 font-bold flex gap-1.5 mb-2"><Lock size={15} /> অর্ডার অনুমোদনের অনুমতি আপনার নেই/বন্ধ আছে — শুধু দেখতে পাবেন।</p>}
              {pendingOrders.length === 0 ? <p className="text-sm text-gray-500">কোনো পেন্ডিং অর্ডার নেই।</p>
                : pendingOrders.map((o: any) => (
                  <div key={o.id} className="border border-amber-200 bg-amber-50/50 rounded-lg p-2.5 mb-2">
                    <p className="text-sm font-bold text-gray-800">{o.officer_name || 'অফিসার'} → {o.party_name} — {money(o.total_amount)}</p>
                    <p className="text-[11px] text-gray-500 mt-0.5">
                      {formatDate(o.created_at || '')} | জমা {money(o.paid_amount)} | বাকি হবে {money(o.due_amount)}
                      {(o.items || []).length ? ` | ${o.items.map((i: any) => `${i.name} ×${toBangla(i.quantity)} @${money(i.rate)}`).join(', ')}` : ''}
                      {o.note ? ` | ${o.note}` : ''}
                    </p>
                    <InfoTip text="অনুমোদন দিলেই স্টক কমবে, ডিলারের বাকি ও লেজার উঠবে। এখনো কিছুই হিসাবে ওঠেনি।" />
                    {canApproveOrders && decisionButtons(o, (a) => decideOrder(o, a))}
                  </div>
                ))}
            </section>
            )}

            <section className="bg-white border border-gray-200 rounded-xl p-3 shadow-sm">
              <h3 className="font-bold text-sm text-da-depotNavy mb-2">পার্টনারের বিনিয়োগ আবেদন ({toBangla(pendingRequests.length)})</h3>
              {!isOwner && <p className="text-sm text-gray-500 font-bold flex gap-1.5 mb-2"><Lock size={15} /> বিনিয়োগের আবেদন শুধু মূল মালিকই অনুমোদন/বাতিল করতে পারবেন।</p>}
              {pendingRequests.length === 0 ? <p className="text-sm text-gray-500">কোনো পেন্ডিং আবেদন নেই।</p>
                : pendingRequests.map((r: any) => (
                  <div key={r.id} className="border border-amber-200 bg-amber-50/50 rounded-lg p-2.5 mb-2">
                    <p className="text-sm font-bold text-gray-800">{r.partner_name || 'পার্টনার'} — {money(r.amount)}</p>
                    <p className="text-[11px] text-gray-500 mt-0.5">
                      {formatDate(r.requested_date || r.created_at || '')} | মাধ্যম: {paymentMethodLabel(r.payment_method, r.bank_name)}{r.note ? ` | ${r.note}` : ''}
                    </p>
                    {isOwner && decisionButtons(r, (a) => decideRequest(r, a))}
                  </div>
                ))}
            </section>

            {decided.length > 0 && (
              <section className="bg-white border border-gray-200 rounded-xl p-3 shadow-sm">
                <h3 className="font-bold text-sm text-da-depotNavy mb-2">সিদ্ধান্ত হয়ে গেছে</h3>
                {decided.map((d: any) => (
                  <p key={d.kind + d.id} className="text-sm py-1 border-b border-slate-100 last:border-b-0">
                    <span className="font-bold">{d.kind}:</span> {d.title} — {money(d.amount)}{' '}
                    <span className={d.status === 'approved' ? 'text-green-700 font-bold' : 'text-red-600 font-bold'}>
                      {d.status === 'approved' ? 'অনুমোদিত' : 'বাতিল'}
                    </span>
                    {d.decided_by_name ? <span className="text-gray-500"> ({d.decided_by_name})</span> : null}
                    {d.status === 'rejected' && d.decision_reason ? <span className="text-gray-500"> — কারণ: {d.decision_reason}</span> : null}
                  </p>
                ))}
              </section>
            )}

            <section className="bg-white border border-gray-200 rounded-xl p-3 shadow-sm">
              <h3 className="font-bold text-sm text-da-depotNavy mb-2 flex items-center gap-1.5"><History size={15} /> লগইন ও অনুমোদনের ইতিহাস</h3>
              {!canViewAudit
                ? <p className="text-sm text-gray-500 font-bold flex gap-1.5"><Lock size={15} /> ইতিহাস দেখার অনুমতি বন্ধ আছে।</p>
                : view.audit.length === 0
                  ? <p className="text-sm text-gray-500">এখনো কোনো ইতিহাস নেই।</p>
                  : view.audit.slice(0, 50).map((a: any) => (
                    <p key={a.id} className="text-sm py-1 border-b border-slate-100 last:border-b-0">
                      <span className="font-bold">{a.actor_name || 'অজানা'}</span>
                      {a.actor_role ? <span className="text-gray-500"> ({a.actor_role})</span> : null}{' '}
                      {ACTION_BN[a.action] || a.action}
                      <span className="text-gray-400 text-[11px]"> — {formatDate(a.created_at || '')}</span>
                      {a.details?.reason ? <span className="text-gray-500"> | কারণ: {a.details.reason}</span> : null}
                      {a.details?.amount ? <span className="text-gray-500"> | {money(a.details.amount)}</span> : null}
                    </p>
                  ))}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
