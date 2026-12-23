import { useState, useEffect, useMemo, useCallback } from 'react';
import { ModeBadge, storedAppMode, InfoTip } from '../components/ui';
import {
  ArrowLeft, HelpCircle, Search, Filter, Plus, UserPlus,
  Check, Calendar, Image as ImageIcon, Save,
  ChevronRight, Phone, Loader2, Lock, ShieldCheck, Mail, Ban, RotateCcw, Trash2, X, BadgeCheck, FileText, MessageCircle
} from 'lucide-react';
import { createClient } from '@supabase/supabase-js';
import { toBangla, friendlyErrorMessage, roleLabelBn, localDateStr, normalizeWaNumber } from '../lib/utils';
import { useAppContext } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { demoStaffMembers, demoRoles, demoDeleteStaffMember, demoDeleteRole, demoForMode, demoPartners, demoOfficers, demoSetStaffPermission, demoSetStaffAccessStatus, demoSetOfficerTarget, demoOfficerTargetFor, demoRolePermissions, demoSetRolePermission } from '../lib/demoData';
import { permissionDefsFor, hasPermission, auditReal, isMissingAccessTable, SQL17_HINT, getDemoIdentity } from '../lib/access';
import { showAppToast } from '../components/PremiumToast';
import { MIN_PASSWORD_LENGTH } from './AuthPage';
import PersonCardDocumentModal, { personIdNumber } from '../components/PersonCardDocument';

interface Props { onBack: () => void; onNavigate?: (screen: string) => void; }

// ধাপ ৪ (M-29): App.tsx-র ROLE_SCREEN_MAP-এর সাথে হুবহু একই বিভাগ —
// সব স্ক্রিনই কোনো না কোনো বিভাগে আছে (reports/cashbox/partners/
// recycle_bin/app_access সহ)। বিভাগের টগল বন্ধ = ওই স্ক্রিনগুলো বন্ধ।
const featureCategories = [
  { title: 'সাধারণ', items: ['ড্যাশবোর্ড', 'মেনু', 'সাহায্য', 'ইনবক্স', 'ক্যালকুলেটর'] },
  { title: 'কেনা', items: ['কার্ট এডিট', 'ডিসকাউন্ট', 'ডেলিভারি চার্জ'] },
  { title: 'বিক্রি করুন', items: ['দ্রুত বিক্রি', 'কার্ট এডিট', 'ডিসকাউন্ট', 'ডেলিভারি চার্জ'] },
  { title: 'কেনার খাতা', items: ['এডিট করুন', 'মুছে ফেলুন'] },
  { title: 'বিক্রির খাতা', items: ['এডিট করুন', 'মুছে ফেলুন'] },
  { title: 'বাকি', items: ['ইতিহাস', 'রিয়েলাইজ'] },
  { title: 'খরচ', items: ['অ্যাড', 'এডিট', 'ডিলিট'] },
  { title: 'যোগাযোগ', items: ['কাস্টমার', 'সাপ্লায়ার', 'কর্মচারী'] },
  { title: 'প্রোডাক্ট লিস্ট', items: ['অ্যাড', 'এডিট', 'ডিলিট'] },
  { title: 'স্টকের হিসাব', items: ['স্টক আপডেট', 'স্টক ইতিহাস'] },
  { title: 'মার্কেটিং', items: ['এসএমএস', 'নোটিফিকেশন'] },
  { title: 'রিপোর্ট', items: ['দোকান রিপোর্ট', 'ডিপো রিপোর্ট'] },
  { title: 'ক্যাশবক্স', items: ['ক্যাশ ব্যালেন্স', 'ক্যাশ এন্ট্রি'] },
  { title: 'ঋণ', items: ['ঋণ তালিকা', 'কিস্তি'] },
  { title: 'পার্টনার', items: ['পার্টনার তালিকা', 'লাভের হিসাব'] },
  { title: 'রিসাইকেল বিন', items: ['মোছা ডাটা ফেরত', 'চিরতরে মোছা'] },
  { title: 'প্রিন্টার', items: ['প্রিন্টার সেটিংস'] },
  { title: 'অ্যাপ অ্যাক্সেস', items: ['শুধু মালিক/OWNER — রোল দিয়ে খোলে না'] },
  { title: 'অনুমোদন', items: ['পেন্ডিং অর্ডার ও ইতিহাস'] },
];
const settingItems = ['Shop Reset', 'রিসাইকেল বিন', 'শপ এডিট', 'বিকাশ/নগদ কিউ আর'];

const normEmail = (v: any) => String(v || '').trim().toLowerCase();

// ইউজার তৈরি/আমন্ত্রণের এরর পরিষ্কার বাংলায় আসল কারণসহ — কাঁচা
// ইংরেজি এরর দেখানো হয় না; অচেনা এররে মূল বার্তাটাও জুড়ে দেওয়া
// হয় যাতে আসল কারণ হারিয়ে না যায়।
const banglaUserCreateError = (error: any): string => {
  const msg = String(error?.message || error || '').trim();
  const lower = msg.toLowerCase();
  if (!msg) return 'ইউজার তৈরি হয়নি — আবার চেষ্টা করুন।';
  if (/[\u0980-\u09FF]/.test(msg)) return msg;
  if (lower.includes('password should be at least') || lower.includes('weak password') || lower.includes('password is too weak')) {
    const n = msg.match(/at least (\d+)/i)?.[1];
    return `পাসওয়ার্ড দুর্বল — কমপক্ষে ${n ? toBangla(n) : toBangla(MIN_PASSWORD_LENGTH)} অক্ষরের শক্ত পাসওয়ার্ড দিন (অক্ষর ও সংখ্যা মিশিয়ে দিলে ভালো হয়)।`;
  }
  if (lower.includes('password should contain') || lower.includes('password must contain')) {
    return 'পাসওয়ার্ডে বড় হাতের অক্ষর, ছোট হাতের অক্ষর, সংখ্যা ও চিহ্ন মিশিয়ে দিন — সার্ভারের পাসওয়ার্ড নিয়মে আটকেছে।';
  }
  if (lower.includes('already registered') || lower.includes('already exists') || lower.includes('duplicate key') || lower.includes('unique constraint')) {
    return 'এই ইমেইলে আগেই অ্যাকাউন্ট/স্টাফ আছে — তিনি আগের পাসওয়ার্ড দিয়ে লগইন করবেন; পাসওয়ার্ড মনে না থাকলে "পাসওয়ার্ড ভুলে গেছেন" ব্যবহার করতে বলুন।';
  }
  if (lower.includes('invalid email') || lower.includes('unable to validate email') || lower.includes('email address') && lower.includes('invalid')) {
    return 'ইমেইল ঠিকানা সঠিক নয় — স্টাফের আসল ইমেইল ঠিকমতো লিখুন।';
  }
  if (lower.includes('rate limit') || lower.includes('too many') || lower.includes('over_email_send_rate_limit')) {
    return 'অল্প সময়ে অনেকবার চেষ্টা হয়েছে — কিছুক্ষণ অপেক্ষা করে আবার চেষ্টা করুন।';
  }
  if (lower.includes('signups not allowed') || lower.includes('signup is disabled') || lower.includes('signups are disabled')) {
    return 'সার্ভারে নতুন অ্যাকাউন্ট তৈরি বন্ধ আছে — সুপারবেসে Auth সেটিংসে সাইন-আপ চালু করতে হবে।';
  }
  if (lower.includes('row-level security') || lower.includes('permission denied') || lower.includes('not authorized')) {
    return 'ডাটাবেসের অনুমতি (RLS) আটকেছে — মালিকের অ্যাকাউন্টে লগইন আছেন কিনা দেখুন, সর্বশেষ SQL চালানো হয়েছে কিনা যাচাই করুন।';
  }
  if (/column .* does not exist|relation .* does not exist|schema cache|could not find the .* column/i.test(msg)) {
    return 'ডাটাবেসে দরকারি ঘর/টেবিল এখনো তৈরি হয়নি — সর্বশেষ SQL চালিয়ে আবার চেষ্টা করুন।';
  }
  if (lower.includes('invalid input value for enum') || lower.includes('violates check constraint')) {
    return 'ডাটাবেসের একটি মানের নিয়মে আটকেছে — সর্বশেষ SQL চালানো হয়েছে কিনা দেখে আবার চেষ্টা করুন।';
  }
  if (lower.includes('failed to fetch') || lower.includes('network') || lower.includes('timeout')) {
    return 'ইন্টারনেট সংযোগে সমস্যা — সংযোগ ঠিক করে আবার চেষ্টা করুন।';
  }
  if (lower.includes('email not confirmed')) {
    return 'স্টাফের ইমেইল কনফার্ম বাকি — তাকে ইমেইলের লিংকে ক্লিক করতে বলুন।';
  }
  return `ইউজার তৈরি হয়নি — আসল কারণ: ${msg}`;
};
const statusLabel = (s: any) => {
  const v = String(s || '').trim().toLowerCase();
  if (v === 'active' || v === 'approved') return 'সক্রিয়';
  if (v === 'invited') return 'আমন্ত্রিত — রেজিস্টার বাকি';
  if (v === 'pending') return 'অনুমোদনের অপেক্ষায়';
  if (v === 'blocked' || v === 'inactive') return 'বন্ধ';
  if (v === 'rejected') return 'প্রত্যাখ্যাত';
  return s ? String(s) : 'সক্রিয়';
};

export default function AppAccessPage({ onBack, onNavigate }: Props) {
  const { isDemoMode } = useAppContext();
  const { user, activeBusiness, businesses, ownedBusinessIds, canAccessAppAccess } = useAuth();
  const isDepotBiz = isDemoMode ? storedAppMode() === 'depot' : activeBusiness?.type === 'depot';

  const showToast = showAppToast; // ধাপ ৫: global toast একটাই

  const [view, setView] = useState<'list' | 'add_user' | 'responsibility' | 'add_role'>('list');
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const [users, setUsers] = useState<any[]>([]);
  const [roles, setRoles] = useState<any[]>([]);
  const [rolePerms, setRolePerms] = useState<Record<string, Record<string, boolean>>>({});
  const [rolePermTab, setRolePermTab] = useState<'OWNER' | 'MANAGER' | 'OFFICER' | 'PARTNER'>('OFFICER');
  const [loadError, setLoadError] = useState('');

  // অনুমোদনের অপেক্ষায় থাকা ইউজার — শুধু নিজের ব্যবসার পরিধিতে (C-9)
  const [pendingUsers, setPendingUsers] = useState<any[]>([]);
  const [pendingRole, setPendingRole] = useState<Record<string, string>>({});
  const [isApproving, setIsApproving] = useState(false);

  const [activeRoleTab, setActiveRoleTab] = useState('OWNER');
  const [deleteStaffTarget, setDeleteStaffTarget] = useState<any>(null);
  const [deleteRoleTarget, setDeleteRoleTarget] = useState<any>(null);
  // স্টাফের এডিট ফর্ম নেই — কার্ডে চাপ দিলে বিস্তারিত মোডাল, মুছুন ভিতরে।
  const [selectedStaff, setSelectedStaff] = useState<any>(null);
  const [staffDocView, setStaffDocView] = useState<null | 'document' | 'idcard'>(null);
  // ধাপ ৪ (M-26): দুই পথ — 'invite' স্টাফ নিজে রেজিস্টার করে pending হবে;
  // 'create' দ্বিতীয় Supabase client দিয়ে অ্যাকাউন্ট তৈরি, মালিকের সেশন অক্ষত।
  const [addMode, setAddMode] = useState<'invite' | 'create'>('invite');
  const [newUser, setNewUser] = useState({ name: '', phone: '', email: '', password: '', joinDate: '', role: 'MANAGER', partner_id: '', partner_id_other: '', officer_id: '', target_amount: '' });
  // SQL ১৭: লগইনের সঙ্গে যুক্ত করার পার্টনার/অফিসার তালিকা (চলতি মোডেরই)
  const [linkPartners, setLinkPartners] = useState<any[]>([]);
  // একই ব্যক্তি দুই মোডেই পার্টনার হলে অন্য মোডের পার্টনার তালিকা —
  // এক অ্যাকাউন্টেই দুই মোড যুক্ত হবে, দুইবার লগইন লাগবে না।
  const [linkPartnersOther, setLinkPartnersOther] = useState<any[]>([]);
  const [otherBusinessId, setOtherBusinessId] = useState<string | null>(null);
  const [linkOfficers, setLinkOfficers] = useState<any[]>([]);
  const [targetDraft, setTargetDraft] = useState('');
  const [newRoleName, setNewRoleName] = useState('');

  const [rolePermissions, setRolePermissions] = useState<Record<string, boolean>>({});
  const [roleSettings, setRoleSettings] = useState<Record<string, boolean>>({});

  const applyRoleData = useCallback((allRoles: any[], roleName: string) => {
    const currentRole = allRoles.find(r => r.name === roleName);
    setRolePermissions(currentRole?.permissions || {});
    setRoleSettings(currentRole?.settings || {});
  }, []);

  const fetchData = useCallback(async () => {
    setIsLoading(true);
    setLoadError('');
    try {
      if (isDemoMode) {
        const demoStaff = demoForMode(demoStaffMembers, isDepotBiz).filter((u: any) => !u.deleted_at);
        const demoRoleRows = demoForMode(demoRoles, isDepotBiz).filter((r: any) => !r.deleted_at);
        setUsers(demoStaff);
        setRoles(demoRoleRows);
        setLinkPartners(demoPartners.filter((x: any) => (x.is_depot !== false) === isDepotBiz));
        setLinkPartnersOther(demoPartners.filter((x: any) => (x.is_depot !== false) !== isDepotBiz));
        setOtherBusinessId(isDepotBiz ? 'demo-shop' : 'demo-depot');
        setLinkOfficers(isDepotBiz ? demoOfficers : []);
        setPendingUsers([]);
        applyRoleData(demoRoleRows, 'OWNER');
      } else {
        if (!activeBusiness?.id) { setIsLoading(false); return; }
        // fix16: স্টাফ শুধু সক্রিয় ব্যবসার — অন্য মোডের স্টাফ নয়।
        const [userRes, roleRes] = await Promise.all([
          supabase.from('staff_members').select('*').eq('business_id', activeBusiness.id),
          supabase.from('custom_roles').select('*').eq('business_id', activeBusiness.id),
        ]);
        if (userRes.error) throw new Error('স্টাফ তালিকা আনা যায়নি: ' + userRes.error.message);
        if (roleRes.error) throw new Error('পদবীর তালিকা আনা যায়নি: ' + roleRes.error.message);
        // safe delete করা স্টাফ/পদবী তালিকায় নয় — রিসাইকেল বিনে থাকে।
        const staffRows = (userRes.data || []).filter((r: any) => !r.deleted_at);
        const roleRows = (roleRes.data || []).filter((r: any) => !r.deleted_at);
        setUsers(staffRows);
        setRoles(roleRows);
        const [partnerRes, officerRes] = await Promise.all([
          supabase.from('partners').select('id, name, phone, is_depot').eq('business_id', activeBusiness.id).is('deleted_at', null),
          supabase.from('employees').select('id, name, phone, target_amount, commission_rate').eq('business_id', activeBusiness.id).is('deleted_at', null),
        ]);
        setLinkPartners(partnerRes.error ? [] : (partnerRes.data || []));
        const otherBiz = businesses.find(b => b.id !== activeBusiness.id && ownedBusinessIds.includes(b.id)
          && (b.type === 'depot') !== (activeBusiness.type === 'depot'));
        setOtherBusinessId(otherBiz?.id || null);
        if (otherBiz) {
          const otherRes = await supabase.from('partners').select('id, name, phone, is_depot')
            .eq('business_id', otherBiz.id).is('deleted_at', null);
          setLinkPartnersOther(otherRes.error ? [] : (otherRes.data || []));
        } else {
          setLinkPartnersOther([]);
        }
        setLinkOfficers(!isDepotBiz || officerRes.error ? [] : (officerRes.data || []));
        applyRoleData(roleRows, 'OWNER');
        setActiveRoleTab('OWNER');

        // ধাপ ৪ (C-9) + fix16: pending তালিকা শুধু সক্রিয় ব্যবসার পরিধিতে —
        // (ক) প্রোফাইলের business_id সক্রিয় ব্যবসা, অথবা
        // (খ) প্রোফাইলের id এই ব্যবসার স্টাফ তালিকার user_id, অথবা
        // (গ) প্রোফাইলের ইমেইল এই ব্যবসার স্টাফ তালিকার ইমেইল (আমন্ত্রিত স্টাফ)।
        // profiles.email কলাম না থাকলে (04 SQL-এর আগে) ইমেইল-মিল বাদ যাবে,
        // বাকি দুই পথে তালিকা আসবে — সব ব্যবসার pending আর দেখাবে না।
        let pending: any[] = [];
        const withEmail = await supabase
          .from('profiles')
          .select('id, name, phone, status, business_id, email')
          .eq('status', 'pending');
        if (!withEmail.error && withEmail.data) {
          pending = withEmail.data;
        } else {
          const withoutEmail = await supabase
            .from('profiles')
            .select('id, name, phone, status, business_id')
            .eq('status', 'pending');
          if (withoutEmail.error) throw new Error('অপেক্ষমাণ তালিকা আনা যায়নি: ' + withoutEmail.error.message);
          pending = withoutEmail.data || [];
        }
        const staffUserIds = new Set(staffRows.map(r => r.user_id).filter(Boolean));
        const staffEmails = new Set(staffRows.map(r => normEmail(r.email)).filter(Boolean));
        const scoped = pending.filter(p =>
          p.id !== user?.id && (
            (p.business_id && p.business_id === activeBusiness.id) ||
            staffUserIds.has(p.id) ||
            (p.email && staffEmails.has(normEmail(p.email)))
          )
        );
        setPendingUsers(scoped);
      }
    } catch (error: any) {
      setLoadError(friendlyErrorMessage(error, 'তথ্য আনা যায়নি'));
    } finally {
      setIsLoading(false);
    }
  }, [isDemoMode, activeBusiness?.id, businesses.length, ownedBusinessIds.join(','), user?.id, applyRoleData]);

  useEffect(() => { fetchData(); }, [fetchData]);

  // ভূমিকা অনুযায়ী অনুমতি (SQL ২২) — মালিক বদলাতে পারবেন।
  useEffect(() => {
    if (isDemoMode) { setRolePerms({ ...demoRolePermissions }); return; }
    if (!activeBusiness?.id) return;
    let cancelled = false;
    (async () => {
      const { data, error } = await supabase.rpc('app_get_role_permissions', { p_business_id: activeBusiness.id });
      if (!cancelled && !error && data) setRolePerms(data);
    })();
    return () => { cancelled = true; };
  }, [isDemoMode, activeBusiness?.id]);

  const handleToggleRolePermission = async (role: string, key: string, value: boolean) => {
    setIsSaving(true);
    try {
      if (isDemoMode) {
        demoSetRolePermission({ role, key, value, actorName: 'মালিক (ডেমো)' });
        setRolePerms({ ...demoRolePermissions });
      } else {
        const { error } = await supabase.rpc('app_set_role_permission', {
          p_business_id: activeBusiness?.id, p_role: role, p_key: key, p_value: value,
        });
        if (error) throw new Error(isMissingAccessTable(error)
          ? 'ভূমিকার অনুমতির টেবিল এখনো তৈরি হয়নি — Supabase SQL Editor-এ SQL ২২ চালিয়ে আবার চেষ্টা করুন।'
          : friendlyErrorMessage(error, 'অনুমতি সেভ হয়নি'));
        setRolePerms(prev => ({ ...prev, [role]: { ...(prev[role] || {}), [key]: value } }));
      }
      showToast(value ? 'ভূমিকার অনুমতি চালু হয়েছে।' : 'ভূমিকার অনুমতি বন্ধ হয়েছে — ওই ভূমিকার সবাই আর ওই কাজ করতে পারবেন না (ব্যক্তিগত অনুমতি আলাদা করে চালু থাকলে তিনি পারবেন)।', 'success');
    } catch (e: any) { showToast(e.message, 'error'); }
    finally { setIsSaving(false); }
  };

  const handleRoleTabChange = (roleName: string) => {
    setActiveRoleTab(roleName);
    applyRoleData(roles, roleName);
  };

  const openResponsibility = (roleName?: string) => {
    const target = roleName && roles.some(r => r.name === roleName)
      ? roleName
      : (roles.find(r => r.name !== 'OWNER')?.name || roles[0]?.name || 'OWNER');
    setActiveRoleTab(target);
    applyRoleData(roles, target);
    setView('responsibility');
  };

  const openAddRole = () => {
    // নতুন রোলের টগল আগের রোল থেকে ধার করা নয় — পরিষ্কার শুরু,
    // শুধু 'সাধারণ' চালু (M-29: টগল সেভে ফেলে দেওয়া হতো)।
    setNewRoleName('');
    setRolePermissions({ 'সাধারণ': true });
    setRoleSettings({});
    setView('add_role');
  };

  const handleToggle = (key: string, isSetting = false) => {
    if (isSetting) {
      setRoleSettings(prev => ({ ...prev, [key]: !prev[key] }));
      if (key === 'রিসাইকেল বিন') {
        setRolePermissions(prev => ({ ...prev, 'রিসাইকেল বিন': !roleSettings[key] }));
      }
    } else {
      setRolePermissions(prev => ({ ...prev, [key]: !prev[key] }));
      if (key === 'রিসাইকেল বিন') {
        setRoleSettings(prev => ({ ...prev, 'রিসাইকেল বিন': !rolePermissions[key] }));
      }
    }
  };

  // স্টাফ যোগ: OWNER রোল দেওয়া যায় না (C-9) — মালিক নিজেই OWNER।
  const assignableRoles = roles.filter(r => String(r.name).toUpperCase() !== 'OWNER');

  const handleSaveUser = async () => {
    if (!newUser.name.trim() || !newUser.phone.trim()) return showToast('নাম এবং মোবাইল নম্বর আবশ্যক', 'error');
    const finalEmail = normEmail(newUser.email);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(finalEmail)) return showToast('সঠিক ইমেইল আবশ্যক — যেমন: name@example.com', 'error');
    if (!isDemoMode && !activeBusiness?.id) return showToast('ব্যবসা লোড হয়নি — পেজটি আবার খুলে চেষ্টা করুন।', 'error');
    if (String(newUser.role).toUpperCase() === 'OWNER') return showToast('OWNER পদবী দেওয়া যায় না — ব্যবসার মালিকই OWNER', 'error');
    if (addMode === 'create' && (!newUser.password || newUser.password.length < MIN_PASSWORD_LENGTH)) {
      return showToast(`পাসওয়ার্ড আবশ্যক — কমপক্ষে ${MIN_PASSWORD_LENGTH} অক্ষরের হতে হবে`, 'error');
    }
    // একই ইমেইলের স্টাফ আগেই থাকলে (মোছা অবস্থাসহ) নতুন সারি
    // না বানিয়ে ওই সারিই হালনাগাদ/ফেরত আনা হয় — ডাটাবেসের
    // unique নিয়মে আটকে ইউজার তৈরি বন্ধ হবে না।
    const roleUpper = String(newUser.role).toUpperCase();
    if (roleUpper === 'PARTNER' && !newUser.partner_id) {
      return showToast('কোন পার্টনারের লগইন, তা সিলেক্ট করুন — নইলে তিনি নিজের হিসাব দেখতে পাবেন না', 'error');
    }
    if (roleUpper === 'OFFICER' && !newUser.officer_id) {
      return showToast('কোন অফিসারের লগইন, তা সিলেক্ট করুন — নইলে তিনি নিজের অর্ডার/টার্গেট দেখতে পাবেন না', 'error');
    }
    const linkFields: any = {
      partner_id: roleUpper === 'PARTNER' ? newUser.partner_id : null,
      officer_id: roleUpper === 'OFFICER' ? newUser.officer_id : null,
      permissions: {},
    };
    // SQL ১৭-এর কলাম না থাকলে ধাপে ধাপে বাদ দিয়ে সেভ — তবে পার্টনার/
    // অফিসার যোগসূত্র বাদ গেলে স্পষ্ট সতর্কবার্তা (নীরবে ভুল নয়)।
    const insertStaffRow = async (row: any) => {
      let payload = { ...row };
      // ঘর একে একে বাদ দিতে হতে পারে (partner_id/officer_id/
      // permissions/user_id/deleted_at) — চেষ্টার সীমা তার চেয়ে
      // বেশি, নইলে শেষ ধাপে পৌঁছানোর আগেই ভুয়া এরর আসত।
      for (let attempt = 0; attempt < 10; attempt++) {
        const { error } = await supabase.from('staff_members').insert([payload]);
        if (!error) return { error: null as any, stripped: Object.keys(row).filter(k => !(k in payload)) };
        const msg = String(error.message || '');
        const missing = msg.match(/Could not find the '([^']+)' column/i)?.[1]
          || msg.match(/column "?([a-z_]+)"? (?:of relation [^ ]+ )?does not exist/i)?.[1];
        if (missing && missing in payload) { delete payload[missing]; continue; }
        if (/column|schema cache/i.test(msg)) {
          const droppable = ['partner_id', 'officer_id', 'permissions', 'user_id', 'deleted_at'].filter(k => k in payload);
          if (droppable.length) { droppable.forEach(k => delete payload[k]); continue; }
        }
        // status-এর মান ডাটাবেসের নিয়মে (enum/check) আটকালে
        // প্রচলিত মানে বদলে আবার চেষ্টা।
        if (/invalid input value for enum|violates check constraint/i.test(msg) && 'status' in payload) {
          if (payload.status !== 'Pending') { payload = { ...payload, status: 'Pending' }; continue; }
          if (payload.status !== 'pending') { payload = { ...payload, status: 'pending' }; continue; }
        }
        return { error, stripped: [] as string[] };
      }
      return { error: new Error('স্টাফ তালিকায় সেভ হয়নি — আবার চেষ্টা করুন।'), stripped: [] as string[] };
    };
    // একই ব্যবসায় একই ইমেইলের সারি থাকলে (রিসাইকেল বিনে মোছা
    // অবস্থাসহ) সেটাই হালনাগাদ করে ফেরত আনা হয়; না থাকলে নতুন
    // সারি। এতে আগের আংশিক সফল চেষ্টার পর আবার চেষ্টা করলেও
    // unique নিয়মে আটকায় না।
    const upsertStaffRow = async (row: any) => {
      const escaped = String(row.email || '').replace(/[%_\\]/g, '\\$&');
      let existing: any = null;
      try {
        const { data } = await supabase.from('staff_members')
          .select('id, deleted_at').eq('business_id', row.business_id)
          .ilike('email', escaped).limit(1);
        existing = data?.[0] || null;
      } catch { /* খোঁজা না গেলে সরাসরি insert চেষ্টা */ }
      if (!existing) return insertStaffRow(row);
      let payload: any = { ...row, deleted_at: null };
      delete payload.business_id;
      for (let attempt = 0; attempt < 10; attempt++) {
        const { error } = await supabase.from('staff_members')
          .update(payload).eq('id', existing.id);
        if (!error) return { error: null as any, stripped: Object.keys(row).filter(k => !(k in payload) && k !== 'business_id') };
        const msg = String(error.message || '');
        const missing = msg.match(/Could not find the '([^']+)' column/i)?.[1]
          || msg.match(/column "?([a-z_]+)"? (?:of relation [^ ]+ )?does not exist/i)?.[1];
        if (missing && missing in payload) { delete payload[missing]; continue; }
        if (/column|schema cache/i.test(msg)) {
          const droppable = ['partner_id', 'officer_id', 'permissions', 'user_id', 'deleted_at'].filter(k => k in payload);
          if (droppable.length) { droppable.forEach(k => delete payload[k]); continue; }
        }
        if (/invalid input value for enum|violates check constraint/i.test(msg) && 'status' in payload) {
          if (payload.status !== 'Pending') { payload = { ...payload, status: 'Pending' }; continue; }
          if (payload.status !== 'pending') { payload = { ...payload, status: 'pending' }; continue; }
        }
        return { error, stripped: [] as string[] };
      }
      return { error: new Error('স্টাফ তালিকায় সেভ হয়নি — আবার চেষ্টা করুন।'), stripped: [] as string[] };
    };
    // দুই মোডের পার্টনার: একই অ্যাকাউন্ট অন্য মোডের ব্যবসাতেও যুক্ত —
    // লগইনে যেই মোড বাছবে সেই মোডের পার্টনার হিসাব দেখবে।
    const insertOtherModePartnerRow = async (status: string, userId: string | null) => {
      if (roleUpper !== 'PARTNER' || !newUser.partner_id_other || !otherBusinessId) return;
      if (isDemoMode) {
        demoStaffMembers.unshift({
          id: Date.now().toString() + '-other', is_depot: !isDepotBiz,
          name: newUser.name.trim(), phone: newUser.phone.trim(), email: finalEmail,
          status, join_date: newUser.joinDate || new Date().toISOString().split('T')[0],
          role: 'PARTNER', business_id: otherBusinessId,
          partner_id: newUser.partner_id_other, officer_id: null, permissions: {},
        } as any);
        return;
      }
      const { data: existing } = await supabase.from('staff_members')
        .select('id').eq('business_id', otherBusinessId).ilike('email', finalEmail);
      if (existing && existing.length > 0) {
        const upd: any = { partner_id: newUser.partner_id_other, role: 'PARTNER', status, deleted_at: null };
        if (userId) upd.user_id = userId;
        await supabase.from('staff_members').update(upd).eq('id', existing[0].id);
        return;
      }
      const row: any = {
        name: newUser.name.trim(), phone: newUser.phone.trim(), email: finalEmail,
        join_date: newUser.joinDate || new Date().toISOString().split('T')[0],
        role: 'PARTNER', status, business_id: otherBusinessId,
        partner_id: newUser.partner_id_other, officer_id: null, permissions: {},
      };
      if (userId) row.user_id = userId;
      const { error } = await upsertStaffRow(row);
      if (error) showToast('অন্য মোডের পার্টনার যোগসূত্র সেভ হয়নি: ' + banglaUserCreateError(error), 'error');
    };
    const saveOfficerTarget = async () => {
      const amount = Math.round(Number(newUser.target_amount) || 0);
      if (roleUpper !== 'OFFICER' || !newUser.officer_id || amount <= 0) return;
      if (isDemoMode) {
        demoSetOfficerTarget({ officerId: newUser.officer_id, month: localDateStr().slice(0, 7), amount, actorName: 'মালিক (ডেমো)' });
        return;
      }
      const month = `${localDateStr().slice(0, 7)}-01`;
      const { error } = await supabase.from('officer_monthly_targets').upsert(
        [{ business_id: activeBusiness?.id, officer_id: newUser.officer_id, month, target_amount: amount }],
        { onConflict: 'business_id,officer_id,month' });
      await supabase.from('employees').update({ target_amount: amount }).eq('id', newUser.officer_id);
      if (error && isMissingAccessTable(error)) showToast(SQL17_HINT, 'error');
      await auditReal({ businessId: activeBusiness?.id, action: 'officer_target_set', entityType: 'officer', entityId: newUser.officer_id, details: { actor_role: 'OWNER', month, amount } });
    };
    setIsSaving(true);
    try {
      if (isDemoMode) {
        const userObj = {
          id: Date.now().toString(),
          is_depot: isDepotBiz,
          name: newUser.name.trim(),
          phone: newUser.phone.trim(),
          email: finalEmail,
          status: addMode === 'invite' ? 'Invited' : 'Pending',
          join_date: newUser.joinDate || new Date().toISOString().split('T')[0],
          role: newUser.role,
          business_id: isDepotBiz ? 'demo-depot' : 'demo-shop',
          ...linkFields,
        };
        const demoExisting = (demoStaffMembers as any[]).find((u: any) =>
          normEmail(u.email) === finalEmail && String(u.business_id) === String(userObj.business_id));
        if (demoExisting) Object.assign(demoExisting, userObj, { id: demoExisting.id });
        else demoStaffMembers.unshift(userObj as any);
        await insertOtherModePartnerRow(userObj.status, null);
        setUsers(demoExisting
          ? (users.some(u => u.id === demoExisting.id)
              ? users.map(u => (u.id === demoExisting.id ? { ...demoExisting } : u))
              : [...users, { ...demoExisting }])
          : [...users, userObj]);
        await saveOfficerTarget();
        showToast(addMode === 'invite'
          ? 'আমন্ত্রণ তৈরি হয়েছে (ডেমো) — স্টাফ নিজে রেজিস্টার করলে অনুমোদনের তালিকায় আসবে।'
          : 'ইউজার যুক্ত হয়েছে! (ডেমো)', 'success');
      } else if (addMode === 'invite') {
        // আমন্ত্রণ-ভিত্তিক: শুধু staff_members এন্ট্রি। স্টাফ নিজে এই
        // ইমেইল দিয়ে রেজিস্টার করলে pending তালিকায় আসবে, মালিক
        // অনুমোদন করলেই এই ব্যবসায় যুক্ত হবে। মালিকের সেশন ছোঁয়া হয় না।
        const { error: staffErr, stripped } = await upsertStaffRow({
          name: newUser.name.trim(),
          phone: newUser.phone.trim(),
          email: finalEmail,
          join_date: newUser.joinDate || new Date().toISOString().split('T')[0],
          role: newUser.role,
          status: 'Invited',
          business_id: activeBusiness?.id,
          ...linkFields,
        });
        if (staffErr) throw new Error('আমন্ত্রণ সেভ হয়নি — ' + banglaUserCreateError(staffErr));
        await insertOtherModePartnerRow('Invited', null);
        if (stripped.some(k => k === 'partner_id' || k === 'officer_id')) {
          showToast(SQL17_HINT + ' যোগসূত্র ছাড়া আমন্ত্রণ সেভ হয়েছে — SQL চালিয়ে আবার যুক্ত করুন।', 'error');
        }
        await saveOfficerTarget();
        await auditReal({ businessId: activeBusiness?.id, action: 'staff_created', entityType: 'staff_member', details: { actor_role: 'OWNER', role: newUser.role, email: finalEmail } });
        await fetchData();
        showToast('আমন্ত্রণ তৈরি হয়েছে। স্টাফকে বলুন এই ইমেইল দিয়ে অ্যাপে রেজিস্টার করতে — তারপর এখান থেকে অনুমোদন করুন।', 'success');
      } else {
        // ধাপ ৪ (M-26): মালিকের ক্লায়েন্টে signUp নয় — দ্বিতীয় client
        // (persistSession বন্ধ) দিয়ে অ্যাকাউন্ট তৈরি, মালিকের সেশন অক্ষত।
        const ownerIdBefore = user?.id;
        const signupClient = createClient(
          import.meta.env.VITE_SUPABASE_URL,
          import.meta.env.VITE_SUPABASE_ANON_KEY,
          { auth: { persistSession: false, autoRefreshToken: false, storageKey: 'hisabpati-staff-signup' } }
        );
        const { data: signUpData, error: signUpError } = await signupClient.auth.signUp({
          email: finalEmail,
          password: newUser.password,
          options: {
            data: {
              name: newUser.name.trim(),
              phone: newUser.phone.trim(),
              role: newUser.role,
              business_id: activeBusiness?.id
            }
          }
        });
        if (signUpError) throw new Error(banglaUserCreateError(signUpError));
        if (!signUpData.user) throw new Error('অ্যাকাউন্ট তৈরি হয়নি — ইমেইল ও পাসওয়ার্ড ঠিক আছে কিনা দেখে আবার চেষ্টা করুন।');

        const identities = (signUpData.user as any)?.identities;
        const alreadyRegistered = Boolean(signUpData.user && Array.isArray(identities) && identities.length === 0);
        const newUserId = alreadyRegistered ? null : (signUpData.user?.id || null);

        const staffRow: any = {
          name: newUser.name.trim(),
          phone: newUser.phone.trim(),
          email: finalEmail,
          join_date: newUser.joinDate || new Date().toISOString().split('T')[0],
          role: newUser.role,
          status: alreadyRegistered ? 'Active' : 'Pending',
          business_id: activeBusiness?.id,
          ...linkFields,
        };
        if (newUserId) staffRow.user_id = newUserId;
        const { error: staffErr, stripped } = await upsertStaffRow(staffRow);
        if (staffErr) throw new Error('লগইন তৈরি হয়েছে, কিন্তু স্টাফ তালিকায় এন্ট্রি হয়নি — ' + banglaUserCreateError(staffErr) + ' একই তথ্য দিয়ে আবার চেষ্টা করলেই এন্ট্রি যুক্ত হয়ে যাবে।');
        await insertOtherModePartnerRow(alreadyRegistered ? 'Active' : 'Pending', newUserId);
        if (stripped.some(k => k === 'partner_id' || k === 'officer_id')) {
          showToast(SQL17_HINT + ' যোগসূত্র ছাড়া লগইন সেভ হয়েছে — SQL চালিয়ে আবার যুক্ত করুন।', 'error');
        }
        await saveOfficerTarget();
        await auditReal({ businessId: activeBusiness?.id, action: 'staff_created', entityType: 'staff_member', details: { actor_role: 'OWNER', role: newUser.role, email: finalEmail } });

        // মালিকের সেশন সত্যিই অক্ষত কিনা যাচাই
        const { data: sessionCheck } = await supabase.auth.getSession();
        if (sessionCheck.session?.user?.id !== ownerIdBefore) {
          throw new Error('সতর্কতা: মালিকের সেশন বদলে গেছে — লগআউট করে আবার মালিকের অ্যাকাউন্টে লগইন করুন।');
        }

        if (alreadyRegistered) {
          showToast('এই ইমেইলে আগেই অ্যাকাউন্ট আছে। স্টাফ তালিকায় যুক্ত করা হয়েছে — তিনি নিজের আগের পাসওয়ার্ড দিয়ে লগইন করবেন।', 'success');
        } else if (signUpData.session) {
          // কনফার্মেশন বন্ধ: অ্যাকাউন্ট তৈরি, এখন অনুমোদন বাকি।
          // মালিক নিজে তৈরি করেছেন বলে সরাসরি অনুমোদনের চেষ্টা; row না
          // বদলালে সৎভাবে অপেক্ষমাণ তালিকা থেকে অনুমোদন করতে বলা হয়।
          let approved = false;
          if (newUserId) {
            const { data: updated } = await supabase
              .from('profiles')
              .update({ status: 'approved', business_id: activeBusiness?.id })
              .eq('id', newUserId)
              .select('id');
            approved = Boolean(updated && updated.length > 0);
            if (approved) {
              await supabase.from('staff_members').update({ status: 'Active' })
                .in('business_id', ownedBusinessIds.length ? ownedBusinessIds : [activeBusiness?.id]).eq('email', finalEmail);
            }
          }
          showToast(approved
            ? 'স্টাফের অ্যাকাউন্ট তৈরি ও অনুমোদিত হয়েছে — তিনি এই ইমেইল ও পাসওয়ার্ড দিয়ে লগইন করতে পারবেন।'
            : 'স্টাফের অ্যাকাউন্ট তৈরি হয়েছে। নিচের অনুমোদনের তালিকা থেকে অনুমোদন করলেই তিনি লগইন করে ঢুকতে পারবেন।', 'success');
        } else {
          showToast('স্টাফের অ্যাকাউন্ট তৈরি হয়েছে, তবে ইমেইল কনফার্মেশন বাকি — স্টাফকে ইমেইলের লিংকে ক্লিক করতে বলুন। কনফার্মের পর এখান থেকে অনুমোদন করুন।', 'success');
        }
        await fetchData();
      }

      setView('list');
      setNewUser({ name: '', phone: '', email: '', password: '', joinDate: '', role: 'MANAGER', partner_id: '', partner_id_other: '', officer_id: '', target_amount: '' });
    } catch (error: any) {
      showToast(banglaUserCreateError(error), 'error');
    } finally {
      setIsSaving(false);
    }
  };

  // ধাপ ৪ (C-9, M-27): অনুমোদন শুধু নিজের পরিধির pending ইউজারকে;
  // অনুমোদনে প্রোফাইল মালিকের ব্যবসায় যুক্ত হয় ও staff row সক্রিয় হয়।
  // update সত্যিই row বদলালো কিনা select() দিয়ে যাচাই (Minor 15)।
  const handleApproveUser = async (target: any) => {
    if (target.id === user?.id) return showToast('নিজের স্ট্যাটাস এখান থেকে বদলানো যাবে না', 'error');
    if (!pendingUsers.some(p => p.id === target.id)) return showToast('এই ইউজার আপনার ব্যবসার পরিধিতে নেই — অনুমোদন করা যাবে না', 'error');
    const matchedStaff = users.find(u =>
      (u.user_id && u.user_id === target.id) ||
      (target.email && normEmail(u.email) === normEmail(target.email))
    );
    const chosenRole = matchedStaff?.role || pendingRole[target.id] || assignableRoles[0]?.name || 'MANAGER';
    if (String(chosenRole).toUpperCase() === 'OWNER') return showToast('OWNER পদবী দেওয়া যায় না', 'error');
    const targetBusinessId = matchedStaff?.business_id || target.business_id || activeBusiness?.id;
    setIsApproving(true);
    try {
      if (isDemoMode) {
        setPendingUsers(pendingUsers.filter(p => p.id !== target.id));
        showToast('ইউজার অনুমোদিত হয়েছে! (ডেমো)', 'success');
        return;
      }
      const { data: updated, error } = await supabase
        .from('profiles')
        .update({ status: 'approved', business_id: targetBusinessId })
        .eq('id', target.id)
        .eq('status', 'pending')
        .select('id');
      if (error) throw error;
      if (!updated || updated.length === 0) {
        throw new Error('অনুমোদন সেভ হয়নি — ইউজারটি হয়তো আগেই অনুমোদিত/বদলে গেছে, অথবা ডাটাবেসের অনুমতি (RLS) আটকেছে। তালিকা আবার লোড করে দেখুন।');
      }
      if (matchedStaff) {
        const staffUpdate: any = { status: 'Active', user_id: target.id };
        let { error: staffErr } = await supabase.from('staff_members').update(staffUpdate).eq('id', matchedStaff.id);
        if (staffErr && /user_id|column|schema cache/i.test(String(staffErr.message))) {
          ({ error: staffErr } = await supabase.from('staff_members').update({ status: 'Active' }).eq('id', matchedStaff.id));
        }
        if (staffErr) throw new Error('অনুমোদন হয়েছে, কিন্তু স্টাফ তালিকা সক্রিয় করা যায়নি: ' + staffErr.message);
        // দুই মোডের পার্টনার: অন্য মোডের যোগসূত্রও একই অনুমোদনে সক্রিয়।
        if (target.email && ownedBusinessIds.length > 0) {
          await supabase.from('staff_members')
            .update({ status: 'Active', user_id: target.id })
            .in('business_id', ownedBusinessIds).ilike('email', normEmail(target.email)).is('deleted_at', null);
        }
      } else {
        // প্রোফাইল সরাসরি ব্যবসায় যুক্ত ছিল — স্টাফ তালিকায় এন্ট্রি তৈরি
        const row: any = {
          name: target.name || 'নাম নেই',
          phone: target.phone || '',
          email: normEmail(target.email),
          join_date: new Date().toISOString().split('T')[0],
          role: chosenRole,
          status: 'Active',
          business_id: targetBusinessId,
          user_id: target.id,
        };
        let { error: staffErr } = await supabase.from('staff_members').insert([row]);
        if (staffErr && /user_id|column|schema cache/i.test(String(staffErr.message))) {
          const { user_id: _user_id, ...rest } = row;
          ({ error: staffErr } = await supabase.from('staff_members').insert([rest]));
        }
        if (staffErr) throw new Error('অনুমোদন হয়েছে, কিন্তু স্টাফ তালিকায় এন্ট্রি হয়নি: ' + staffErr.message);
      }
      showToast('ইউজার অনুমোদিত ও আপনার ব্যবসায় যুক্ত হয়েছে!', 'success');
      await fetchData();
    } catch (error: any) {
      showToast(error.message, 'error');
    } finally {
      setIsApproving(false);
    }
  };

  const handleRejectUser = async (target: any) => {
    if (target.id === user?.id) return showToast('নিজের স্ট্যাটাস এখান থেকে বদলানো যাবে না', 'error');
    if (!pendingUsers.some(p => p.id === target.id)) return showToast('এই ইউজার আপনার ব্যবসার পরিধিতে নেই', 'error');
    setIsApproving(true);
    try {
      if (isDemoMode) {
        setPendingUsers(pendingUsers.filter(p => p.id !== target.id));
        showToast('অনুরোধ প্রত্যাখ্যান করা হয়েছে (ডেমো)', 'success');
        return;
      }
      const { data: updated, error } = await supabase
        .from('profiles')
        .update({ status: 'rejected' })
        .eq('id', target.id)
        .eq('status', 'pending')
        .select('id');
      if (error) throw error;
      if (!updated || updated.length === 0) throw new Error('প্রত্যাখ্যান সেভ হয়নি — তালিকা আবার লোড করে দেখুন।');
      showToast('অনুরোধ প্রত্যাখ্যান করা হয়েছে।', 'success');
      await fetchData();
    } catch (error: any) {
      showToast(error.message, 'error');
    } finally {
      setIsApproving(false);
    }
  };

  // অপেক্ষমাণ ইউজার মোছা: প্রোফাইল + মিলে যাওয়া স্টাফ এন্ট্রি
  // safe delete। অবস্থা এর মধ্যে বদলে গেলেও মালিকের মোছা
  // আটকানো যাবে না (নিজেকে মোছার সুরক্ষা থাকে)।
  const handleDeletePendingUser = async (target: any) => {
    if (target.id === user?.id) return showToast('নিজেকে মোছা যাবে না', 'error');
    if (!pendingUsers.some(p => p.id === target.id)) return showToast('এই ইউজার আপনার ব্যবসার পরিধিতে নেই', 'error');
    if (!window.confirm(`"${target.name || target.email || 'অপেক্ষমাণ ইউজার'}"-এর অপেক্ষমাণ আবেদন মুছে ফেলবেন?`)) return;
    setIsApproving(true);
    try {
      if (isDemoMode) {
        setPendingUsers(pendingUsers.filter(p => p.id !== target.id));
        showToast('অপেক্ষমাণ আবেদন মোছা হয়েছে (ডেমো)', 'success');
        return;
      }
      const matchedStaff = users.find(u =>
        (u.user_id && u.user_id === target.id) ||
        (target.email && normEmail(u.email) === normEmail(target.email)));
      const { error } = await supabase.from('profiles')
        .delete().eq('id', target.id).select('id');
      if (error) throw error;
      // প্রোফাইল আগেই না থাকলেও স্টাফ এন্ট্রি বিনে যাবে।
      if (matchedStaff) {
        await supabase.from('staff_members')
          .update({ deleted_at: new Date().toISOString() }).eq('id', matchedStaff.id).is('deleted_at', null);
      }
      await auditReal({ businessId: activeBusiness?.id, action: 'pending_user_deleted', entityType: 'profile', entityId: target.id, details: { actor_role: 'OWNER', email: target.email || '' } });
      showToast('অপেক্ষমাণ আবেদন মোছা হয়েছে।', 'success');
      await fetchData();
    } catch (e: any) {
      showToast(e.message, 'error');
    } finally {
      setIsApproving(false);
    }
  };

  // স্টাফ বন্ধ/চালু: staff_members.status বদলালে ব্যবসার যোগসূত্র কাটে/জোড়ে।
  const handleToggleStaffBlock = async (staff: any) => {
    if (String(staff.role || '').toUpperCase() === 'OWNER') return showToast('মালিককে বন্ধ করা যায় না', 'error');
    const isBlocked = ['blocked', 'inactive', 'rejected'].includes(String(staff.status || '').toLowerCase());
    const nextStatus = isBlocked ? 'Active' : 'Blocked';
    setIsSaving(true);
    try {
      if (isDemoMode) {
        demoSetStaffAccessStatus({ staffId: staff.id, active: isBlocked, actorName: 'মালিক (ডেমো)' });
        setUsers(users.map(u => u.id === staff.id ? { ...u, status: nextStatus } : u));
      } else {
        const { data: updated, error } = await supabase
          .from('staff_members').update({ status: nextStatus }).eq('id', staff.id).select('id');
        if (error) throw error;
        if (!updated || updated.length === 0) throw new Error('অবস্থা বদলানো যায়নি — ডাটাবেসের অনুমতি (RLS) আটকাতে পারে।');
        await auditReal({ businessId: activeBusiness?.id, action: isBlocked ? 'account_enabled' : 'account_disabled', entityType: 'staff_member', entityId: staff.id, details: { actor_role: 'OWNER', staff: staff.name } });
        await fetchData();
      }
      setSelectedStaff((prev: any) => (prev && prev.id === staff.id ? { ...prev, status: nextStatus } : prev));
      showToast(isBlocked ? 'স্টাফ আবার সক্রিয় করা হয়েছে।' : 'স্টাফের অ্যাক্সেস বন্ধ করা হয়েছে।', 'success');
    } catch (error: any) {
      showToast(error.message, 'error');
    } finally {
      setIsSaving(false);
    }
  };


  // ব্যক্তিগত অনুমতি চালু/বন্ধ (পার্টনার/অফিসার/ম্যানেজার) — ইতিহাসসহ।
  const handleTogglePermission = async (staff: any, key: string, value: boolean) => {
    setIsSaving(true);
    try {
      if (isDemoMode) {
        demoSetStaffPermission({ staffId: staff.id, key, value, actorName: 'মালিক (ডেমো)' });
        const nextPerms = { ...(staff.permissions || {}), [key]: value };
        setUsers(users.map(u => u.id === staff.id ? { ...u, permissions: nextPerms } : u));
        setSelectedStaff((prev: any) => (prev && prev.id === staff.id ? { ...prev, permissions: nextPerms } : prev));
      } else {
        const nextPerms = { ...(staff.permissions || {}), [key]: value };
        const { data: updated, error } = await supabase
          .from('staff_members').update({ permissions: nextPerms }).eq('id', staff.id).select('id');
        if (error) throw new Error(isMissingAccessTable(error) ? SQL17_HINT : error.message);
        if (!updated?.length) throw new Error('অনুমতি সেভ হয়নি — ডাটাবেসের অনুমতি (RLS) আটকাতে পারে।');
        await auditReal({ businessId: activeBusiness?.id, action: value ? 'permission_granted' : 'permission_revoked', entityType: 'staff_member', entityId: staff.id, details: { actor_role: 'OWNER', staff: staff.name, key } });
        setUsers(users.map(u => u.id === staff.id ? { ...u, permissions: nextPerms } : u));
        setSelectedStaff((prev: any) => (prev && prev.id === staff.id ? { ...prev, permissions: nextPerms } : prev));
      }
      showToast(value ? 'অনুমতি চালু হয়েছে।' : 'অনুমতি বন্ধ হয়েছে — তিনি আর ওই অংশ দেখতে/করতে পারবেন না।', 'success');
    } catch (e: any) {
      showToast(e.message, 'error');
    } finally { setIsSaving(false); }
  };

  // অফিসারের মাসিক টার্গেট (মালিক) — চলতি মাসের জন্য।
  const handleSaveOfficerTarget = async (staff: any) => {
    const amount = Math.round(Number(targetDraft) || 0);
    if (!staff.officer_id) return showToast('এই লগইনের সঙ্গে অফিসার যুক্ত নেই', 'error');
    if (amount < 0) return showToast('টার্গেট ঋণাত্মক হতে পারে না — মুছতে ০ দিন', 'error');
    setIsSaving(true);
    try {
      if (isDemoMode) {
        demoSetOfficerTarget({ officerId: staff.officer_id, month: localDateStr().slice(0, 7), amount, actorName: 'মালিক (ডেমো)' });
      } else {
        const month = `${localDateStr().slice(0, 7)}-01`;
        if (amount === 0) {
          // ০ = এই মাসের টার্গেট মোছা।
          const { error } = await supabase.from('officer_monthly_targets').delete()
            .eq('business_id', activeBusiness?.id).eq('officer_id', staff.officer_id).eq('month', month);
          if (error) throw new Error(isMissingAccessTable(error) ? SQL17_HINT : error.message);
          await supabase.from('employees').update({ target_amount: 0 }).eq('id', staff.officer_id);
          await auditReal({ businessId: activeBusiness?.id, action: 'officer_target_deleted', entityType: 'officer', entityId: staff.officer_id, details: { actor_role: 'OWNER', month } });
        } else {
          const { error } = await supabase.from('officer_monthly_targets').upsert(
            [{ business_id: activeBusiness?.id, officer_id: staff.officer_id, month, target_amount: amount }],
            { onConflict: 'business_id,officer_id,month' });
          if (error) throw new Error(isMissingAccessTable(error) ? SQL17_HINT : error.message);
          await supabase.from('employees').update({ target_amount: amount }).eq('id', staff.officer_id);
          await auditReal({ businessId: activeBusiness?.id, action: 'officer_target_set', entityType: 'officer', entityId: staff.officer_id, details: { actor_role: 'OWNER', month, amount } });
        }
      }
      showToast(amount === 0 ? 'এই মাসের টার্গেট মোছা হয়েছে।' : 'এই মাসের টার্গেট সেট হয়েছে।', 'success');
    } catch (e: any) {
      showToast(e.message, 'error');
    } finally { setIsSaving(false); }
  };

  const sqlHintIfMissingDeletedAt = (err: any): string | null =>
    /deleted_at/.test(String(err?.message || '')) &&
    (err?.code === 'PGRST204' || err?.code === '42703' || /schema cache|column|does not exist/i.test(String(err?.message || '')))
      ? 'ডাটাবেসে safe delete-এর কলাম (deleted_at) এখনো তৈরি হয়নি — আগে SQL ১১ ও ১২ চালান, তারপর আবার চেষ্টা করুন।'
      : null;

  // স্টাফ অপসারণ (safe delete): deleted_at বসে রিসাইকেল বিনে যায়,
  // অ্যাক্সেস বন্ধ হয় (AuthContext/RLS মোছা row ধরে না)। মালিক
  // নিজেকে বা OWNER পদবীর কাউকে মুছতে পারবেন না।
  const handleDeleteStaff = async () => {
    const staff = deleteStaffTarget;
    if (!staff || isSaving) return;
    if (staff.isOwnerRow || String(staff.role || '').toUpperCase() === 'OWNER') {
      return showToast('মালিককে (OWNER) মোছা যায় না — ব্যবসার মালিক সবসময় থাকবেন।', 'error');
    }
    if ((staff.user_id && staff.user_id === user?.id) ||
        (staff.email && normEmail(staff.email) === normEmail(user?.email))) {
      return showToast('নিজেকে মোছা যায় না।', 'error');
    }
    setIsSaving(true);
    try {
      if (isDemoMode) {
        demoDeleteStaffMember(staff);
        setUsers(users.filter(u => u.id !== staff.id));
      } else {
        const { data: updated, error } = await supabase
          .from('staff_members').update({ deleted_at: new Date().toISOString() })
          .eq('id', staff.id).is('deleted_at', null).select('id');
        if (error) throw new Error(sqlHintIfMissingDeletedAt(error) || error.message);
        void updated; // আগেই মোছা থাকলে সেটাই কাঙ্ক্ষিত অবস্থা
        await fetchData();
      }
      showToast('স্টাফ রিসাইকেল বিনে সরানো হয়েছে — তার অ্যাক্সেস বন্ধ। বিন থেকে ফেরালে আবার চালু হবে।', 'success');
      setDeleteStaffTarget(null);
      setSelectedStaff(null);
    } catch (error: any) {
      showToast(friendlyErrorMessage(error, 'মোছা যায়নি — আবার চেষ্টা করুন।'), 'error');
    } finally {
      setIsSaving(false);
    }
  };

  // পদবী মোছা (safe delete): ওই পদবীতে স্টাফ থাকলেও মোছা যাবে —
  // স্টাফদের পদবী খালি/সাধারণ করে দিয়ে পদবী রিসাইকেল বিনে যায়।
  // শুধু OWNER পদবী (মালিকের নিজের) মোছা যায় না।
  const handleDeleteRole = async () => {
    const role = deleteRoleTarget;
    if (!role || isSaving) return;
    if (String(role.name || '').toUpperCase() === 'OWNER') {
      return showToast('OWNER পদবী মোছা যায় না — ব্যবসার মালিকই OWNER।', 'error');
    }
    setIsSaving(true);
    try {
      if (isDemoMode) {
        const using = users.filter(u =>
          String(u.role || '').toUpperCase() === String(role.name).toUpperCase() &&
          String(u.role || '').toUpperCase() !== 'OWNER');
        using.forEach(u => { u.role = ''; });
        (demoStaffMembers as any[]).forEach((u: any) => {
          if (String(u.role || '').toUpperCase() === String(role.name).toUpperCase()) u.role = '';
        });
        if (using.length) setUsers(users.map(u => ({ ...u })));
        demoDeleteRole(role);
        const remaining = roles.filter(r => r.id !== role.id);
        setRoles(remaining);
        const next = remaining.find(r => r.name !== 'OWNER')?.name || remaining[0]?.name || 'OWNER';
        setActiveRoleTab(next);
        applyRoleData(remaining, next);
        if (using.length) showToast(`"${role.name}" পদবীর ${toBangla(using.length)} জন স্টাফের পদবী খালি করে দেওয়া হয়েছে।`, 'success');
      } else {
        // ওই পদবীর স্টাফদের পদবী খালি/সাধারণ করা হয় — না পারলেও
        // (কলামের নিয়ম ইত্যাদি) পদবী মোছা আটকানো যাবে না।
        const bizId = role.business_id || activeBusiness?.id;
        let cleared = 0;
        try {
          const { data: staffRows } = await supabase.from('staff_members')
            .select('id, deleted_at').eq('business_id', bizId).eq('role', role.name);
          cleared = (staffRows || []).filter((r: any) => !r.deleted_at).length;
          let { error: clearErr } = await supabase.from('staff_members')
            .update({ role: '' }).eq('business_id', bizId).eq('role', role.name);
          if (clearErr) {
            ({ error: clearErr } = await supabase.from('staff_members')
              .update({ role: null }).eq('business_id', bizId).eq('role', role.name));
          }
          void clearErr;
        } catch { /* পদবী খালি করা না গেলেও মোছা এগোবে */ }
        const { error } = await supabase
          .from('custom_roles').update({ deleted_at: new Date().toISOString() })
          .eq('id', role.id).is('deleted_at', null).select('id');
        if (error) throw new Error(sqlHintIfMissingDeletedAt(error) || error.message);
        // আগেই মোছা থাকলে সেটাই কাঙ্ক্ষিত অবস্থা।
        await fetchData();
        setView('list');
        if (cleared) showToast(`"${role.name}" পদবীর ${toBangla(cleared)} জন স্টাফের পদবী খালি করে দেওয়া হয়েছে।`, 'success');
      }
      showToast('পদবী রিসাইকেল বিনে সরানো হয়েছে।', 'success');
      setDeleteRoleTarget(null);
    } catch (error: any) {
      showToast(friendlyErrorMessage(error, 'মোছা যায়নি — আবার চেষ্টা করুন।'), 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveRole = async () => {
    const upperName = newRoleName.trim().toUpperCase();
    if (!upperName) return showToast('পদবীর নাম আবশ্যক', 'error');
    if (upperName === 'OWNER') return showToast('OWNER পদবী তৈরি করা যায় না — ব্যবসার মালিকই OWNER', 'error');
    if (roles.some(r => String(r.name).toUpperCase() === upperName)) return showToast('এই পদবী আগে থেকেই আছে', 'error');

    setIsSaving(true);
    try {
      // ধাপ ৪ (M-29): নতুন রোলের টগল সত্যিই সেভ হয় (আগে permissions: {} বসত)।
      const newRole = {
        name: upperName,
        permissions: { ...rolePermissions },
        settings: { ...roleSettings },
        business_id: activeBusiness?.id
      };
      if (isDemoMode) {
        const demoRole = { id: Date.now().toString(), ...newRole, is_depot: isDepotBiz, business_id: isDepotBiz ? 'demo-depot' : 'demo-shop' };
        demoRoles.unshift(demoRole as any);
        setRoles([...roles, demoRole]);
        setActiveRoleTab(upperName);
        showToast('নতুন পদবী তৈরি হয়েছে! (ডেমো)', 'success');
      } else {
        const { data: inserted, error } = await supabase.from('custom_roles').insert([newRole]).select('*');
        if (error) throw error;
        if (!inserted || inserted.length === 0) throw new Error('পদবী সেভ হয়নি — ডাটাবেসের অনুমতি (RLS) আটকাতে পারে।');
        setRoles([...roles, inserted[0]]);
        setActiveRoleTab(upperName);
        showToast('নতুন পদবী তৈরি হয়েছে!', 'success');
      }
      setView('responsibility');
      setNewRoleName('');
    } catch (error: any) {
      showToast(error.message, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleUpdateRolePermissions = async () => {
    if (activeRoleTab === 'OWNER') {
      return showToast('OWNER-এর সব অনুমতি সবসময় চালু থাকে — বদলানোর দরকার নেই', 'error');
    }
    setIsSaving(true);
    try {
      if (isDemoMode) {
        setRoles(roles.map(r => r.name === activeRoleTab ? { ...r, permissions: rolePermissions, settings: roleSettings } : r));
      } else {
        const { data: updated, error } = await supabase
          .from('custom_roles')
          .update({ permissions: rolePermissions, settings: roleSettings })
          .eq('name', activeRoleTab)
          .eq('business_id', activeBusiness?.id)
          .select('id');
        if (error) throw error;
        if (!updated || updated.length === 0) {
          throw new Error('দায়িত্ব সেভ হয়নি — পদবীটি পাওয়া যায়নি অথবা ডাটাবেসের অনুমতি (RLS) আটকেছে।');
        }
        setRoles(roles.map(r => r.name === activeRoleTab ? { ...r, permissions: rolePermissions, settings: roleSettings } : r));
      }
      showToast('পদবীর দায়িত্ব আপডেট হয়েছে!', 'success');
    } catch (error: any) {
      showToast(error.message, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  // ইউজার তালিকায় মালিকসহ সবাই; নাম/ফোন null হলেও crash নয়।
  const allUsers = useMemo(() => {
    const list = [...users];
    const ownerEmail = normEmail(user?.email);
    const ownerInList = list.some(u =>
      String(u.role || '').toUpperCase() === 'OWNER' ||
      (ownerEmail && normEmail(u.email) === ownerEmail)
    );
    if (!ownerInList && user) {
      list.unshift({
        id: `owner-${user.id}`,
        name: user.user_metadata?.name || 'ব্যবসার মালিক',
        phone: user.user_metadata?.phone || '',
        email: user.email || '',
        role: 'OWNER',
        status: 'Active',
        business_id: activeBusiness?.id,
        isOwnerRow: true,
      });
    }
    return list;
  }, [users, user, activeBusiness?.id]);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return allUsers;
    return allUsers.filter(u =>
      String(u.name || '').toLowerCase().includes(q) ||
      String(u.phone || '').includes(searchQuery.trim()) ||
      normEmail(u.email).includes(q) ||
      String(u.role || '').toLowerCase().includes(q)
    );
  }, [allUsers, searchQuery]);

  const businessNameOf = (businessId: string) =>
    businesses.find(b => b.id === businessId)?.name || '';

  // ধাপ ৪ (C-9): পেজের ভেতরেও রোল-চেক — রুট পেরিয়ে এলেও খুলবে না।
  // ডেমোতেও শুধু মালিক পরিচয়েই খোলে (ম্যানেজার/পার্টনার/অফিসার নয়)।
  if ((isDemoMode && getDemoIdentity() !== 'owner') || (!isDemoMode && !canAccessAppAccess)) {
    return (
      <div className="h-[100dvh] bg-da-depotBg flex flex-col items-center justify-center p-5 text-center font-serif">
        <div className="w-16 h-16 bg-red-50 text-red-500 rounded-full flex items-center justify-center mb-4">
          <Lock size={32} />
        </div>
        <h1 className="text-lg font-bold text-gray-800 mb-2">এই পাতা শুধু মালিকের জন্য</h1>
        <InfoTip text="ইউজার ও অ্যাক্সেস ব্যবস্থাপনা শুধু ব্যবসার মালিকই করতে পারেন।" />
        <button onClick={onBack} className="bg-da-depotBlue text-white px-6 py-2.5 rounded-xl font-bold shadow-md active:scale-95 transition">ফিরে যান</button>
      </div>
    );
  }

  const goBackView = () => {
    if (view === 'list') onBack();
    else if (view === 'add_role') setView(roles.length > 0 ? 'responsibility' : 'list');
    else setView('list');
  };

  return (
    <div className="h-[100dvh] bg-da-depotBg text-da-textDark font-serif flex flex-col overflow-hidden w-full relative">

      <header className="bg-da-depotNavy text-white shadow-md shrink-0 z-40">
        <div className="px-3 py-2.5 flex items-center justify-between max-w-5xl mx-auto w-full">
          <div className="flex items-center gap-3">
            <button onClick={goBackView} className="p-1.5 bg-white/10 rounded-lg hover:bg-white/20 transition">
              <ArrowLeft size={20} />
            </button>
            <h1 className="font-bold text-lg">
              {view === 'list' && 'ইউজার লিস্ট'}
              {view === 'add_user' && 'নতুন ইউজার যুক্ত করুন'}
              {view === 'responsibility' && 'ইউজারের দায়িত্ব সেট করুন'}
              {view === 'add_role' && 'নতুন পদবী যোগ করুন'}
            </h1><ModeBadge mode={storedAppMode()} />
          </div>
          <button onClick={() => showToast('স্টাফ আমন্ত্রণ করুন বা অ্যাকাউন্ট তৈরি করুন; অপেক্ষমাণ স্টাফ এখান থেকেই অনুমোদন পাবে। পদবীর দায়িত্ব থেকে কোন স্ক্রিনে অনুমতি থাকবে তা ঠিক করুন।')} aria-label="সাহায্য" className="p-1.5 bg-white/10 rounded-lg hover:bg-white/20 transition"><HelpCircle size={18} /></button>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto p-2.5 flex flex-col gap-3 pb-24 relative w-full max-w-5xl mx-auto">

        {loadError && (
          <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-sm text-red-700 font-bold flex items-center justify-between gap-2">
            <span>{loadError}</span>
            <button onClick={fetchData} className="bg-red-600 text-white px-3 py-1.5 rounded-lg text-xs shrink-0 active:scale-95 transition">আবার চেষ্টা</button>
          </div>
        )}

        {isLoading ? (
          <div className="flex justify-center items-center mt-10"><Loader2 className="animate-spin text-da-depotBlue" size={32}/></div>
        ) : (
          <>
            {view === 'list' && (
              <div className="flex flex-col gap-3 animate-in fade-in duration-200">
                {/* অনুমোদনের অপেক্ষায় থাকা ইউজার (শুধু নিজের পরিধিতে, রিয়েল মোডে) */}
                {!isDemoMode && (
                  <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 shadow-sm">
                    <h3 className="font-bold text-sm text-amber-800">অনুমোদনের অপেক্ষায় ({toBangla(pendingUsers.length)})</h3>
                    {pendingUsers.length === 0 ? (
                      <InfoTip text="আপনার ব্যবসার জন্য কোনো ইউজার অনুমোদনের অপেক্ষায় নেই। স্টাফ আমন্ত্রণ করলে তিনি রেজিস্টার করার পর এখানে আসবেন।" />
                    ) : (
                      <div className="flex flex-col gap-2 mt-2">
                        {pendingUsers.map(p => {
                          const matched = users.find(u =>
                            (u.user_id && u.user_id === p.id) ||
                            (p.email && normEmail(u.email) === normEmail(p.email))
                          );
                          return (
                            <div key={p.id} className="bg-white border border-amber-200 rounded-lg p-2.5 flex flex-col gap-2">
                              <div className="flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="font-bold text-sm text-gray-800 truncate">{p.name || 'নাম নেই'}</p>
                                  {p.phone && <p className="text-[11px] text-gray-500">{toBangla(String(p.phone))}</p>}
                                  {p.email && <p className="text-[11px] text-gray-500 truncate">{p.email}</p>}
                                  <p className="text-[11px] text-amber-700 font-bold">
                                    {matched ? `পদবী: ${matched.role || '—'}` : 'সরাসরি রেজিস্টার করেছেন'}
                                  </p>
                                </div>
                              </div>
                              {!matched && assignableRoles.length > 0 && (
                                <select
                                  value={pendingRole[p.id] || assignableRoles[0].name}
                                  onChange={e => setPendingRole(prev => ({ ...prev, [p.id]: e.target.value }))}
                                  className="w-full bg-white border border-gray-300 rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue"
                                >
                                  {assignableRoles.map(r => <option key={r.id} value={r.name}>{roleLabelBn(r.name)}</option>)}
                                </select>
                              )}
                              <div className="flex gap-2">
                                <button onClick={() => handleApproveUser(p)} disabled={isApproving} className="flex-1 bg-green-600 text-white px-3 py-2 rounded-lg font-bold text-xs shadow-sm active:scale-95 transition disabled:opacity-50">অনুমোদন করুন</button>
                                <button onClick={() => handleRejectUser(p)} disabled={isApproving} className="flex-1 bg-white border border-red-300 text-red-600 px-3 py-2 rounded-lg font-bold text-xs shadow-sm active:scale-95 transition disabled:opacity-50">প্রত্যাখ্যান</button>
                                <button onClick={() => handleDeletePendingUser(p)} disabled={isApproving} className="bg-red-50 border border-red-200 text-red-600 px-3 py-2 rounded-lg font-bold text-xs shadow-sm active:scale-95 transition disabled:opacity-50">ডিলিট</button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                    <InfoTip text="অনুমোদন করলে ইউজারটি আপনার ব্যবসায় যুক্ত হয়ে অ্যাপে ঢুকতে পারবে। এখানে শুধু আপনার ব্যবসার জন্য অপেক্ষমাণ ইউজারই দেখায়।" />
                  </div>
                )}

                {onNavigate && (
                  <div className="bg-white border border-gray-200 rounded-xl p-3 shadow-sm flex items-center justify-between gap-2">
                    <div>
                      <h3 className="font-bold text-sm text-gray-800">অনুমোদন ও ইতিহাস</h3>
                      <p className="text-[11px] text-gray-500">{isDepotBiz ? 'অফিসারের পেন্ডিং অর্ডার, পার্টনারের বিনিয়োগ আবেদন, লগইন ও অনুমোদনের ইতিহাস' : 'পার্টনারের বিনিয়োগ আবেদন, লগইন ও অনুমোদনের ইতিহাস'}</p>
                    </div>
                    <button onClick={() => onNavigate('approvals')} className="bg-da-depotBlue text-white px-3 py-1.5 rounded-lg font-bold text-xs shadow-sm active:scale-95 transition shrink-0">খুলুন</button>
                  </div>
                )}

                {/* পদবীর দায়িত্বে যাওয়ার পথ (M-29: আগে পৌঁছানো যেত না) */}
                <div className="bg-white border border-gray-200 rounded-xl p-3 shadow-sm">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-bold text-sm text-gray-800 flex items-center gap-1.5"><ShieldCheck size={16} className="text-da-depotBlue" /> পদবী ও দায়িত্ব</h3>
                    <button onClick={() => openResponsibility()} className="bg-da-depotBlue text-white px-3 py-1.5 rounded-lg font-bold text-xs shadow-sm active:scale-95 transition shrink-0">দায়িত্ব সেট করুন</button>
                  </div>
                  {roles.length === 0 ? (
                    <InfoTip text="এখনো কোনো পদবী তৈরি হয়নি। &quot;দায়িত্ব সেট করুন&quot; থেকে নতুন পদবী যোগ করুন।" />
                  ) : (
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {roles.map(r => (
                        <button key={r.id} onClick={() => openResponsibility(r.name)} className="px-2.5 py-1 rounded-full bg-da-depotBg border border-gray-200 text-xs font-bold text-gray-700 active:scale-95 transition">
                          {roleLabelBn(r.name)}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* চার ভূমিকা আলাদা — প্রতিটা কাজের অনুমতি মালিক বদলাতে পারবেন */}
                <div className="bg-white border border-gray-200 rounded-xl p-3 shadow-sm">
                  <h3 className="font-bold text-sm text-gray-800 flex items-center gap-1.5"><ShieldCheck size={16} className="text-da-depotBlue" /> ভূমিকা অনুযায়ী অনুমতি</h3>
                  <InfoTip text="মালিক, অফিস ম্যানেজার, অফিসার ও পার্টনার — চার ভূমিকা আলাদা। প্রতিটা কাজের অনুমতি এখান থেকে চালু/বন্ধ করা যাবে; বন্ধ করলে ওই ভূমিকার সবাই আর ওই কাজ করতে পারবেন না, সার্ভারেও আটকাবে। কারো ব্যক্তিগত অনুমতি আলাদা করে সেট করা থাকলে সেটাই আগে চলবে। মালিকের সব অনুমতি সবসময় চালু।" />
                  <div className="flex gap-1.5 mt-2 flex-wrap">
                    {([['OWNER', 'মালিক'], ['MANAGER', 'অফিস ম্যানেজার'], ['OFFICER', 'অফিসার'], ['PARTNER', 'পার্টনার']] as const).map(([r, label]) => (
                      <button key={r} onClick={() => setRolePermTab(r)}
                        className={`px-2.5 py-1 rounded-full text-xs font-bold border active:scale-95 transition ${rolePermTab === r ? 'bg-da-depotBlue text-white border-da-depotBlue' : 'bg-da-depotBg text-gray-700 border-gray-200'}`}>
                        {label}
                      </button>
                    ))}
                  </div>
                  <div className="mt-2">
                    {permissionDefsFor(rolePermTab).map(def => {
                      const on = rolePermTab === 'OWNER'
                        ? true
                        : (rolePerms[rolePermTab] && def.key in rolePerms[rolePermTab]
                          ? rolePerms[rolePermTab][def.key] === true
                          : true);
                      return (
                        <div key={def.key} className="flex items-center justify-between gap-2 py-1.5 border-b border-slate-100 last:border-b-0">
                          <span className="text-xs font-bold text-gray-700">{def.label}</span>
                          <button
                            onClick={() => rolePermTab !== 'OWNER' && handleToggleRolePermission(rolePermTab, def.key, !on)}
                            disabled={isSaving || rolePermTab === 'OWNER'}
                            aria-label={def.label}
                            className={`w-10 h-5 rounded-full relative transition-colors shrink-0 disabled:opacity-60 ${on ? 'bg-da-depotBlue' : 'bg-gray-300'}`}
                          >
                            <div className={`w-4 h-4 bg-white rounded-full absolute top-0.5 transition-all shadow-sm ${on ? 'left-5' : 'left-0.5'}`}></div>
                          </button>
                        </div>
                      );
                    })}
                    {rolePermTab === 'OWNER' && (
                      <p className="text-[11px] text-gray-500 mt-1.5">মালিকের সব অনুমতি সবসময় চালু থাকে — বদলানো যায় না।</p>
                    )}
                  </div>
                </div>

                <div className="bg-white border border-gray-300 rounded-xl px-3 py-2 flex items-center gap-2 shadow-sm focus-within:border-da-depotBlue">
                  <Search size={18} className="text-gray-400" />
                  <input type="text" placeholder="ইউজার খুঁজুন" value={searchQuery} onChange={e => setSearchQuery(e.target.value)} className="w-full outline-none text-sm bg-transparent" />
                  <div className="h-4 w-[1px] bg-gray-300"></div>
                  <span className="text-gray-500 font-bold text-xs flex items-center gap-1"><Filter size={14} /> ফিল্টার</span>
                </div>

                <div className="flex justify-between items-center text-xs text-gray-600 font-bold px-1">
                  <span>ব্যবহারকারীর সংখ্যা: {toBangla(filteredUsers.length)}</span>
                  {activeBusiness?.name && <span className="truncate ml-2">{activeBusiness.name}</span>}
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
                  {filteredUsers.map(u => {
                    const isOwner = String(u.role || '').toUpperCase() === 'OWNER';
                    const isBlocked = ['blocked', 'inactive', 'rejected'].includes(String(u.status || '').toLowerCase());
                    return (
                      <div key={u.id} onClick={() => setSelectedStaff(u)} className="bg-white border border-gray-200 rounded-xl p-3 shadow-sm flex items-start gap-3 relative cursor-pointer active:scale-[0.99] transition">
                        <div className="w-12 h-12 bg-gray-100 rounded-full flex items-center justify-center shrink-0 border border-gray-200">
                          <UserPlus size={24} className="text-gray-400" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <h3 className="font-bold text-sm text-gray-800 truncate">{u.name || 'নাম নেই'}{isOwner ? ' (মালিক)' : ''}</h3>
                          <p className="text-[11px] font-bold text-gray-500 uppercase">{u.role ? roleLabelBn(u.role) : 'পদবী নেই'}</p>
                          {u.phone && (
                            <div className="flex items-center gap-1 text-[11px] text-gray-600 mt-1">
                              <Phone size={12} /> {toBangla(String(u.phone))}
                            </div>
                          )}
                          {u.email && (
                            <div className="flex items-center gap-1 text-[11px] text-gray-600 mt-0.5 truncate">
                              <Mail size={12} className="shrink-0" /> <span className="truncate">{u.email}</span>
                            </div>
                          )}
                          {u.business_id && businessNameOf(u.business_id) && (
                            <p className="text-[11px] text-gray-500 mt-0.5 truncate">{businessNameOf(u.business_id)}</p>
                          )}
                          <p className={`text-[11px] font-bold mt-1 ${isBlocked ? 'text-red-600' : 'text-green-600'}`}>{statusLabel(u.status)}</p>
                          <div className="flex gap-2 mt-2">
                            <button onClick={(e) => { e.stopPropagation(); openResponsibility(u.role); }} className="text-[11px] bg-da-depotBg border border-gray-200 text-da-depotBlue px-2.5 py-1 rounded-lg font-bold active:scale-95 transition">দায়িত্ব দেখুন</button>
                            {!isOwner && !u.isOwnerRow && (
                              <button onClick={(e) => { e.stopPropagation(); handleToggleStaffBlock(u); }} disabled={isSaving} className={`text-[11px] px-2.5 py-1 rounded-lg font-bold border active:scale-95 transition disabled:opacity-50 flex items-center gap-1 ${isBlocked ? 'bg-green-50 border-green-200 text-green-700' : 'bg-red-50 border-red-200 text-red-600'}`}>
                                {isBlocked ? <RotateCcw size={12} /> : <Ban size={12} />}
                                {isBlocked ? 'আবার চালু করুন' : 'অ্যাক্সেস বন্ধ করুন'}
                              </button>
                            )}
                          </div>
                        </div>
                        <ChevronRight size={20} className="text-gray-400 absolute right-3 top-3" />
                      </div>
                    );
                  })}
                </div>
                {filteredUsers.length === 0 && (
                  <div className="bg-white border border-gray-200 rounded-xl p-6 text-center shadow-sm">
                    <p className="font-bold text-sm text-gray-700">{searchQuery ? 'খোঁজে কোনো ইউজার পাওয়া যায়নি' : 'এখনো কোনো ইউজার নেই'}</p>
                    <p className="text-xs text-gray-500 mt-1">{searchQuery ? 'অন্য নাম বা নম্বর দিয়ে খুঁজুন।' : 'নিচের বোতাম থেকে স্টাফ আমন্ত্রণ করুন বা অ্যাকাউন্ট তৈরি করুন।'}</p>
                  </div>
                )}

                <div className="fixed bottom-0 left-0 w-full bg-white border-t border-gray-200 p-2.5 z-50">
                  <div className="max-w-5xl mx-auto">
                    <button onClick={() => setView('add_user')} className="w-full bg-da-depotBlue text-white py-3 rounded-xl font-bold shadow-md flex justify-center items-center gap-2 active:scale-95 transition">
                      <Plus size={18}/> নতুন ইউজার যুক্ত করুন
                    </button>
                  </div>
                </div>
              </div>
            )}

            {view === 'add_user' && (
              <div className="flex flex-col gap-3 animate-in slide-in-from-right duration-300 max-w-xl w-full mx-auto">
                {/* ধাপ ৪ (M-26): আমন্ত্রণ (সুপারিশকৃত) অথবা অ্যাকাউন্ট তৈরি */}
                <div className="grid grid-cols-2 gap-2">
                  <button onClick={() => setAddMode('invite')} className={`py-2.5 rounded-xl font-bold text-sm border transition active:scale-95 ${addMode === 'invite' ? 'bg-da-depotBlue text-white border-da-depotBlue shadow-md' : 'bg-white text-gray-600 border-gray-300'}`}>
                    আমন্ত্রণ করুন
                  </button>
                  <button onClick={() => setAddMode('create')} className={`py-2.5 rounded-xl font-bold text-sm border transition active:scale-95 ${addMode === 'create' ? 'bg-da-depotBlue text-white border-da-depotBlue shadow-md' : 'bg-white text-gray-600 border-gray-300'}`}>
                    অ্যাকাউন্ট তৈরি করুন
                  </button>
                </div>
                <p className="text-xs text-gray-600 bg-white border border-gray-200 rounded-xl p-3">
                  {addMode === 'invite'
                    ? 'স্টাফ নিজে এই ইমেইল দিয়ে অ্যাপে রেজিস্টার করবেন, তারপর এখান থেকে অনুমোদন করলেই তিনি আপনার ব্যবসায় যুক্ত হবেন। পাসওয়ার্ড তিনি নিজেই ঠিক করবেন — সবচেয়ে নিরাপদ পথ।'
                    : 'আপনি স্টাফের ইমেইল ও পাসওয়ার্ড দিয়ে অ্যাকাউন্ট তৈরি করে দেবেন। আপনার নিজের লগইন এতে বদলাবে না। ইমেইল কনফার্মেশন চালু থাকলে স্টাফকে ইমেইলের লিংকে ক্লিক করতে হবে।'}
                </p>

                <button onClick={async () => {
                    const nav: any = navigator;
                    if (nav.contacts?.select) {
                      try {
                        const picked = await nav.contacts.select(['name', 'tel', 'email'], { multiple: false });
                        const c = picked?.[0];
                        if (c) {
                          setNewUser(prev => ({ ...prev, name: c.name?.[0] || prev.name, phone: c.tel?.[0] || prev.phone, email: c.email?.[0] || prev.email }));
                          showToast('ফোনবুক থেকে তথ্য আনা হয়েছে!');
                        }
                      } catch { /* ব্যবহারকারী বাতিল করেছেন */ }
                    } else {
                      showToast('এই ব্রাউজারে ফোনবুক খোলা যায় না — নাম ও নম্বর হাতে লিখুন।', 'error');
                    }
                  }} className="w-full bg-white border border-da-depotBlue text-da-depotBlue py-2.5 rounded-lg font-bold text-sm shadow-sm flex items-center justify-center gap-2 active:scale-95 transition">
                  <Phone size={18}/> ফোনবুক থেকে আনুন
                </button>

                <div className="flex justify-center my-2">
                  <div className="w-20 h-20 bg-amber-50 border border-amber-200 rounded-xl flex items-center justify-center">
                    <ImageIcon size={28} className="text-amber-400" />
                  </div>
                </div>

                <div>
                  <label className="text-xs font-bold text-gray-700 mb-1 block">ব্যবহারকারীর নাম <span className="text-red-500">*</span></label>
                  <input type="text" value={newUser.name} onChange={e => setNewUser({...newUser, name: e.target.value})} placeholder="ব্যবহারকারীর নাম" className="w-full bg-white border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" />
                </div>

                <div>
                  <label className="text-xs font-bold text-gray-700 mb-1 block">মোবাইল নম্বর <span className="text-red-500">*</span></label>
                  <div className="flex bg-white border border-gray-300 rounded-lg overflow-hidden shadow-sm">
                    <div className="bg-gray-50 px-2 py-2.5 flex items-center gap-1 border-r text-sm font-bold text-gray-700">
                      <span className="text-red-500">●</span> +88
                    </div>
                    <input type="tel" value={newUser.phone} onChange={e => setNewUser({...newUser, phone: e.target.value})} placeholder="মোবাইল নম্বর" className="w-full p-2.5 outline-none text-sm" />
                  </div>
                </div>

                <div>
                  <label className="text-xs font-bold text-gray-700 mb-1 block">ইমেইল <span className="text-red-500">*</span></label>
                  <input type="email" value={newUser.email} onChange={e => setNewUser({...newUser, email: e.target.value})} placeholder="স্টাফের আসল ইমেইল দিন" className="w-full bg-white border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" />
                </div>

                {addMode === 'create' && (
                  <div>
                    <label className="text-xs font-bold text-gray-700 mb-1 flex items-center gap-1"><Lock size={12}/> পাসওয়ার্ড <span className="text-red-500">*</span></label>
                    <input type="password" value={newUser.password} onChange={e => setNewUser({...newUser, password: e.target.value})} placeholder={`কমপক্ষে ${MIN_PASSWORD_LENGTH} অক্ষর`} className="w-full bg-white border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" />
                    <InfoTip text="এই পাসওয়ার্ড স্টাফকে জানিয়ে দিন; তিনি পরে &quot;পাসওয়ার্ড ভুলে গেছেন&quot; দিয়ে বদলাতে পারবেন।" />
                  </div>
                )}

                <div>
                  <label className="text-xs font-bold text-gray-700 mb-1 block">পদবী সিলেক্ট করুন <span className="text-red-500">*</span></label>
                  <select value={newUser.role} onChange={e => setNewUser({...newUser, role: e.target.value})} className="w-full bg-white border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue">
                    <option value="PARTNER">পার্টনার (শুধু নিজের হিসাব দেখবেন)</option>
                    {isDepotBiz && <option value="OFFICER">অফিসার (অর্ডার পেন্ডিং থাকবে)</option>}
                    <option value="MANAGER">ম্যানেজার</option>
                    {assignableRoles
                      .filter(r => !['PARTNER', 'OFFICER', 'MANAGER'].includes(String(r.name).toUpperCase()))
                      .map(r => <option key={r.id} value={r.name}>{roleLabelBn(r.name)}</option>)}
                  </select>
                  <p className="text-[11px] text-gray-500 mt-1">OWNER পদবী দেওয়া যায় না — ব্যবসার মালিকই OWNER।</p>
                  {String(newUser.role).toUpperCase() === 'PARTNER' && (
                    <div className="mt-2">
                      <label className="text-xs font-bold text-gray-700 mb-1 block">কোন পার্টনার <span className="text-red-500">*</span></label>
                      <select value={newUser.partner_id} onChange={e => {
                          const partner = linkPartners.find((x: any) => String(x.id) === e.target.value);
                          setNewUser({ ...newUser, partner_id: e.target.value, name: partner?.name || newUser.name, phone: partner?.phone || newUser.phone });
                        }} className="w-full bg-white border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue">
                        <option value="">পার্টনার সিলেক্ট করুন (চলতি মোডের)</option>
                        {linkPartners.map((x: any) => <option key={x.id} value={x.id}>{x.name}</option>)}
                      </select>
                      {linkPartners.length === 0 && <p className="text-[11px] text-amber-700 font-bold mt-1">চলতি মোডে কোনো পার্টনার নেই — আগে পার্টনার পাতা থেকে পার্টনার যোগ করুন।</p>}
                      {linkPartnersOther.length > 0 && (
                        <div className="mt-2">
                          <label className="text-xs font-bold text-gray-700 mb-1 block">অন্য মোডের পার্টনার (ঐচ্ছিক)</label>
                          <select value={newUser.partner_id_other} onChange={e => setNewUser({ ...newUser, partner_id_other: e.target.value })} className="w-full bg-white border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue">
                            <option value="">শুধু এই মোডের পার্টনার</option>
                            {linkPartnersOther.map((x: any) => <option key={x.id} value={x.id}>{x.name} ({isDepotBiz ? 'দোকান' : 'ডিপো'})</option>)}
                          </select>
                          <InfoTip text="একই ব্যক্তি দোকান ও ডিপো দুই মোডেই পার্টনার হলে এখানে অন্য মোডের পার্টনারটাও বেছে দিন — এক অ্যাকাউন্টেই দুই মোড যুক্ত থাকবে, লগইনে যেই মোড বাছবেন সেই মোডের হিসাব দেখবেন। দুটো আলাদা অ্যাকাউন্ট লাগবে না।" />
                        </div>
                      )}
                      <InfoTip text="পার্টনার লগইন করে শুধু নিজের মূলধন/লাভ/ব্যালান্স আর এই মোডের সামষ্টিক হিসাব দেখবেন; বিনিয়োগের আবেদন পেন্ডিং থাকবে, আপনার অনুমোদনেই হিসাবে উঠবে।" />
                    </div>
                  )}
                  {String(newUser.role).toUpperCase() === 'OFFICER' && (
                    <div className="mt-2 flex flex-col gap-2">
                      <div>
                        <label className="text-xs font-bold text-gray-700 mb-1 block">কোন অফিসার <span className="text-red-500">*</span></label>
                        <select value={newUser.officer_id} onChange={e => {
                            const officer = linkOfficers.find((x: any) => String(x.id) === e.target.value);
                            setNewUser({ ...newUser, officer_id: e.target.value, name: officer?.name || newUser.name, phone: officer?.phone || newUser.phone, target_amount: officer?.target_amount ? String(officer.target_amount) : newUser.target_amount });
                          }} className="w-full bg-white border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue">
                          <option value="">অফিসার সিলেক্ট করুন</option>
                          {linkOfficers.map((x: any) => <option key={x.id} value={x.id}>{x.name}</option>)}
                        </select>
                        {linkOfficers.length === 0 && <p className="text-[11px] text-amber-700 font-bold mt-1">কোনো অফিসার নেই — আগে অফিসার পাতা থেকে অফিসার যোগ করুন (অফিসার ডিপো মোডে থাকে)।</p>}
                      </div>
                      <div>
                        <label className="text-xs font-bold text-gray-700 mb-1 block">এই মাসের টার্গেট (টাকা)</label>
                        <input type="number" inputMode="numeric" value={newUser.target_amount} onChange={e => setNewUser({...newUser, target_amount: e.target.value})} placeholder="যেমন: ১০০০০০" className="w-full bg-white border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" />
                      </div>
                      <InfoTip text="অফিসার নিজের অর্ডার, আদায়, কমিশন আর টার্গেট দেখবেন। অর্ডার কাটলে পেন্ডিং থাকবে — আপনি বা অনুমতিপ্রাপ্ত ম্যানেজার অনুমোদন দিলে তবেই স্টক ও বাকিতে উঠবে।" />
                    </div>
                  )}
                </div>

                <div>
                  <label className="text-xs font-bold text-gray-700 mb-1 block">যোগদানের তারিখ</label>
                  <div className="relative">
                    <input type="date" lang="bn-BD" value={newUser.joinDate} onChange={e => setNewUser({...newUser, joinDate: e.target.value})} className="w-full bg-white border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue appearance-none" />
                    <Calendar size={18} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 pointer-events-none" />
                  </div>
                </div>

                <div className="fixed bottom-0 left-0 w-full bg-white border-t border-gray-200 p-2.5 z-50">
                  <div className="max-w-5xl mx-auto">
                    <button onClick={handleSaveUser} disabled={isSaving} className="w-full bg-da-depotBlue text-white py-3 rounded-xl font-bold shadow-md active:scale-95 transition flex justify-center items-center gap-2 disabled:opacity-60">
                      {isSaving ? <Loader2 className="animate-spin" size={18} /> : <Save size={18} />}
                      {addMode === 'invite' ? 'আমন্ত্রণ সেভ করুন' : 'অ্যাকাউন্ট তৈরি করুন'}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {view === 'responsibility' && (
              <div className="flex flex-col gap-3 animate-in slide-in-from-right duration-300 max-w-3xl w-full mx-auto">
                <div className="flex justify-between items-center gap-2">
                  <InfoTip text="পদবী বেছে কোন স্ক্রিনে অনুমতি থাকবে ঠিক করুন। বন্ধ বিভাগের স্ক্রিন ওই পদবীর স্টাফ দেখতে পাবেন না।" />
                  <button onClick={openAddRole} className="flex items-center gap-1 text-sm font-bold text-da-depotBlue shrink-0">
                    <Plus size={16}/> নতুন পদবী যোগ করুন
                  </button>
                </div>

                {roles.length === 0 ? (
                  <div className="bg-white border border-gray-200 rounded-xl p-6 text-center shadow-sm">
                    <p className="font-bold text-sm text-gray-700">এখনো কোনো পদবী নেই</p>
                    <p className="text-xs text-gray-500 mt-1 mb-3">নতুন পদবী তৈরি করে তার দায়িত্ব ঠিক করুন।</p>
                    <button onClick={openAddRole} className="bg-da-depotBlue text-white px-4 py-2 rounded-xl font-bold text-sm shadow-md active:scale-95 transition">নতুন পদবী যোগ করুন</button>
                  </div>
                ) : (
                  <>
                    <div className="flex overflow-x-auto scrollbar-hide gap-2 pb-1">
                      {roles.map(role => (
                        <button
                          key={role.id}
                          onClick={() => handleRoleTabChange(role.name)}
                          className={`px-4 py-2 rounded-lg font-bold text-sm whitespace-nowrap border transition ${activeRoleTab === role.name ? 'bg-da-depotBlue text-white border-da-depotBlue shadow-md' : 'bg-white text-gray-600 border-gray-300'}`}
                        >
                          {roleLabelBn(role.name)}
                        </button>
                      ))}
                    </div>

                    {activeRoleTab === 'OWNER' && (
                      <p className="text-xs font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3">
                        মালিকের সব অনুমতি সবসময় চালু থাকে — এখানে বদলানো যায় না। অন্য পদবীর ট্যাবে গিয়ে দায়িত্ব ঠিক করুন।
                      </p>
                    )}

                    <div className="bg-white border border-gray-200 rounded-xl p-4 shadow-sm grid grid-cols-1 lg:grid-cols-2 gap-4">
                      {featureCategories.map((cat) => {
                        const isAppAccess = cat.title === 'অ্যাপ অ্যাক্সেস';
                        const checked = isAppAccess ? false : Boolean(rolePermissions[cat.title]);
                        const disabled = activeRoleTab === 'OWNER' || isAppAccess;
                        return (
                          <div key={cat.title} className="flex flex-col gap-2">
                            <div className="flex items-center justify-between border-b pb-1">
                              <h3 className="font-bold text-sm text-gray-800">{cat.title}</h3>
                              <button
                                onClick={() => !disabled && handleToggle(cat.title)}
                                disabled={disabled}
                                aria-label={`${cat.title} অনুমতি`}
                                className={`w-10 h-5 rounded-full relative transition-colors shrink-0 ${checked ? 'bg-da-depotBlue' : 'bg-gray-300'} ${disabled ? 'opacity-50' : ''}`}
                              >
                                <div className={`w-4 h-4 bg-white rounded-full absolute top-0.5 transition-all shadow-sm ${checked ? 'left-5' : 'left-0.5'}`}></div>
                              </button>
                            </div>
                            {(cat.title === 'যোগাযোগ'
                              ? [isDepotBiz ? 'ডিলার' : 'কাস্টমার', 'সাপ্লায়ার', isDepotBiz ? 'অফিসার' : 'কর্মচারী']
                              : cat.title === 'রিপোর্ট'
                                ? [isDepotBiz ? 'ডিপো রিপোর্ট' : 'দোকান রিপোর্ট']
                                : cat.title === 'অনুমোদন'
                                  ? [isDepotBiz ? 'অফিসারের পেন্ডিং অর্ডার ও ইতিহাস' : 'বিনিয়োগ আবেদন ও ইতিহাস']
                                  : cat.items).map(item => (
                              <label key={item} className={`flex items-center gap-2 ${disabled ? '' : 'cursor-pointer'}`} onClick={() => !disabled && handleToggle(cat.title)}>
                                <div className={`w-5 h-5 rounded flex items-center justify-center text-white shadow-sm border transition shrink-0 ${checked ? 'bg-green-500 border-green-500' : 'bg-white border-gray-400'}`}>
                                  {checked && <Check size={14} strokeWidth={3} />}
                                </div>
                                <span className="text-sm font-bold text-gray-700">{item}</span>
                              </label>
                            ))}
                          </div>
                        );
                      })}
                    </div>

                    <div className="bg-white border border-gray-200 rounded-xl p-4 shadow-sm">
                      <h3 className="font-bold text-sm text-gray-800 mb-2">সেটিংস</h3>
                      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                        {settingItems.map(item => (
                          <label key={item} className={`flex items-center gap-2 ${activeRoleTab === 'OWNER' ? '' : 'cursor-pointer'}`} onClick={() => activeRoleTab !== 'OWNER' && handleToggle(item, true)}>
                            <div className={`w-5 h-5 border-2 rounded flex items-center justify-center transition shrink-0 ${roleSettings[item] ? 'bg-da-depotBlue border-da-depotBlue' : 'border-gray-400 bg-white'}`}>
                              {roleSettings[item] && <Check size={14} strokeWidth={3} className="text-white" />}
                            </div>
                            <span className="text-xs font-bold text-gray-700">{item === 'Shop Reset' ? (isDepotBiz ? 'ডিপো রিসেট' : 'দোকান রিসেট') : item === 'শপ এডিট' ? (isDepotBiz ? 'ডিপো এডিট' : 'দোকান এডিট') : item}</span>
                          </label>
                        ))}
                      </div>
                      <InfoTip text="&quot;রিসাইকেল বিন&quot; সেটিং বন্ধ থাকলে ওই পদবীর স্টাফ রিসাইকেল বিন স্ক্রিনে ঢুকতে পারবেন না।" />
                    </div>

                    {/* পদবী মোছা — দায়িত্ব এডিটের ভিতরে, ফর্মের একদম নিচে */}
                    {activeRoleTab !== 'OWNER' && roles.some(r => r.name === activeRoleTab) && (
                      <div className="bg-white border border-red-200 rounded-xl p-4 shadow-sm">
                        <h3 className="font-bold text-sm text-red-600 mb-1">পদবী মুছুন</h3>
                        <p className="text-[11px] text-gray-500 mb-3">"{activeRoleTab}" পদবী রিসাইকেল বিনে যাবে। এই পদবীতে স্টাফ থাকলে তাদের পদবী খালি/সাধারণ হয়ে যাবে, তারপর পদবী মুছবে।</p>
                        <button
                          onClick={() => setDeleteRoleTarget(roles.find(r => r.name === activeRoleTab))}
                          disabled={isSaving}
                          className="text-xs px-3 py-2 rounded-lg font-bold border bg-red-50 border-red-200 text-red-600 active:scale-95 transition disabled:opacity-50 flex items-center gap-1"
                        >
                          <Trash2 size={14} /> "{activeRoleTab}" পদবী মুছুন
                        </button>
                      </div>
                    )}

                    <div className="fixed bottom-0 left-0 w-full bg-white border-t border-gray-200 p-2.5 z-50">
                      <div className="max-w-5xl mx-auto">
                        <button onClick={handleUpdateRolePermissions} disabled={isSaving || activeRoleTab === 'OWNER'} className="w-full bg-da-depotBlue text-white py-3 rounded-xl font-bold shadow-md active:scale-95 transition flex justify-center items-center gap-2 disabled:opacity-50">
                          {isSaving ? <Loader2 className="animate-spin" size={18} /> : <Save size={18} />} দায়িত্ব সেভ করুন
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}

            {view === 'add_role' && (
              <div className="flex flex-col gap-3 animate-in slide-in-from-right duration-300 max-w-3xl w-full mx-auto">
                <div>
                  <label className="text-xs font-bold text-gray-700 mb-1 block">পদবীর নাম <span className="text-red-500">*</span></label>
                  <input type="text" value={newRoleName} onChange={e => setNewRoleName(e.target.value)} placeholder="পদবীর নাম (যেমন: সেলস ম্যানেজার)" className="w-full bg-white border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" />
                </div>

                <h3 className="font-bold text-sm text-gray-800 mt-2">এই পদবীর অ্যাপের অনুমতি সেট করুন</h3>

                <div className="bg-white border border-gray-200 rounded-xl shadow-sm overflow-hidden grid grid-cols-1 lg:grid-cols-2">
                  {featureCategories.map((cat) => {
                    const isAppAccess = cat.title === 'অ্যাপ অ্যাক্সেস';
                    const checked = isAppAccess ? false : Boolean(rolePermissions[cat.title]);
                    return (
                      <div key={cat.title} className="flex justify-between items-center gap-2 p-3 border-b border-gray-100">
                        <span className="text-sm font-bold text-gray-700">{cat.title}{isAppAccess ? ' (শুধু মালিক)' : ''}</span>
                        <button
                          onClick={() => !isAppAccess && handleToggle(cat.title)}
                          disabled={isAppAccess}
                          aria-label={`${cat.title} অনুমতি`}
                          className={`w-10 h-5 rounded-full relative transition-colors shrink-0 ${checked ? 'bg-da-depotBlue' : 'bg-gray-300'} ${isAppAccess ? 'opacity-50' : ''}`}
                        >
                          <div className={`w-4 h-4 bg-white rounded-full absolute top-0.5 transition-all shadow-sm ${checked ? 'left-5' : 'left-0.5'}`}></div>
                        </button>
                      </div>
                    );
                  })}
                </div>

                <div className="bg-white border border-gray-200 rounded-xl p-3 shadow-sm mt-1">
                  <h3 className="font-bold text-sm text-gray-800 mb-2">সেটিংস</h3>
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    {settingItems.map(item => (
                      <label key={item} className="flex items-center gap-2 cursor-pointer" onClick={() => handleToggle(item, true)}>
                        <div className={`w-5 h-5 border-2 rounded flex items-center justify-center transition shrink-0 ${roleSettings[item] ? 'bg-da-depotBlue border-da-depotBlue' : 'border-gray-400 bg-white'}`}>
                          {roleSettings[item] && <Check size={14} strokeWidth={3} className="text-white" />}
                        </div>
                        <span className="text-xs font-bold text-gray-700">{item}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <div className="fixed bottom-0 left-0 w-full bg-white border-t border-gray-200 p-2.5 z-50">
                  <div className="max-w-5xl mx-auto">
                    <button onClick={handleSaveRole} disabled={isSaving} className="w-full bg-da-depotBlue text-white py-3 rounded-xl font-bold shadow-md active:scale-95 transition flex justify-center items-center gap-2 disabled:opacity-60">
                      {isSaving ? <Loader2 className="animate-spin" size={18} /> : <Save size={18} />} সেভ করুন
                    </button>
                  </div>
                </div>
              </div>
            )}
          </>
        )}

        {/* স্টাফের বিস্তারিত — মুছুন এই মোডালের ভিতরে */}
        {selectedStaff && (() => {
          const u = selectedStaff;
          const isOwner = String(u.role || '').toUpperCase() === 'OWNER';
          const isBlocked = ['blocked', 'inactive', 'rejected'].includes(String(u.status || '').toLowerCase());
          return (
            <div className="fixed inset-0 bg-da-depotBg z-[100]">
              <div className="bg-white w-full h-[100dvh] overflow-hidden flex flex-col animate-in slide-in-from-bottom duration-300">
                <div className="bg-da-depotNavy p-3 text-white shrink-0">
                  <div className="max-w-3xl mx-auto w-full flex justify-between items-center">
                    <h2 className="font-bold text-sm flex items-center gap-2"><ShieldCheck size={16} /> {String(u.role || '').toUpperCase() === 'MANAGER' ? 'ম্যানেজার প্রোফাইল' : 'স্টাফের বিস্তারিত'}</h2>
                    <button onClick={() => setSelectedStaff(null)} className="p-1 bg-white/20 rounded-full"><X size={16} /></button>
                  </div>
                </div>
                <div className="flex-1 overflow-y-auto p-4">
                 <div className="max-w-3xl mx-auto w-full flex flex-col gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 bg-gray-100 rounded-full flex items-center justify-center shrink-0 border border-gray-200">
                      <UserPlus size={24} className="text-gray-400" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="font-bold text-base text-gray-800 truncate">{u.name || 'নাম নেই'}{isOwner ? ' (মালিক)' : ''}</h3>
                      <p className="text-[11px] font-bold text-gray-500 uppercase">{u.role ? roleLabelBn(u.role) : 'পদবী নেই'}</p>
                      <p className={`text-[11px] font-bold mt-0.5 ${isBlocked ? 'text-red-600' : 'text-green-600'}`}>{statusLabel(u.status)}</p>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <button onClick={() => setStaffDocView('document')} className="bg-da-depotNavy text-white py-2 rounded-lg font-bold text-xs flex justify-center items-center gap-1.5 active:scale-95 transition"><FileText size={14} /> ডকুমেন্ট</button>
                    <button onClick={() => setStaffDocView('idcard')} className="bg-da-depotBlue text-white py-2 rounded-lg font-bold text-xs flex justify-center items-center gap-1.5 active:scale-95 transition"><BadgeCheck size={14} /> আইডি কার্ড</button>
                    <button onClick={() => { const n = normalizeWaNumber(u.phone); if (n) window.open(`https://wa.me/${n}`, '_blank'); else showToast('মোবাইল নম্বর দেওয়া হয়নি — WhatsApp পাঠানো যাবে না', 'error'); }} className="bg-green-600 text-white py-2 rounded-lg font-bold text-xs flex justify-center items-center gap-1.5 active:scale-95 transition"><MessageCircle size={14} /> WhatsApp</button>
                  </div>
                  <div className="bg-white rounded-xl border border-gray-200 p-3 space-y-2 text-xs">
                    {u.phone && (
                      <div className="flex justify-between gap-2 border-b pb-1.5">
                        <span className="text-gray-500 font-bold shrink-0 flex items-center gap-1"><Phone size={12} /> মোবাইল:</span>
                        <span className="font-bold text-gray-800 text-right">{toBangla(String(u.phone))}</span>
                      </div>
                    )}
                    {u.email && (
                      <div className="flex justify-between gap-2 border-b pb-1.5">
                        <span className="text-gray-500 font-bold shrink-0 flex items-center gap-1"><Mail size={12} /> ইমেইল:</span>
                        <span className="font-bold text-gray-800 text-right truncate">{u.email}</span>
                      </div>
                    )}
                    {u.business_id && businessNameOf(u.business_id) && (
                      <div className="flex justify-between gap-2 border-b pb-1.5">
                        <span className="text-gray-500 font-bold shrink-0">ব্যবসা:</span>
                        <span className="font-bold text-gray-800 text-right truncate">{businessNameOf(u.business_id)}</span>
                      </div>
                    )}
                    {u.join_date && (
                      <div className="flex justify-between gap-2">
                        <span className="text-gray-500 font-bold shrink-0">যোগদান:</span>
                        <span className="font-bold text-gray-800 text-right">{toBangla(String(u.join_date))}</span>
                      </div>
                    )}
                  </div>
                  {permissionDefsFor(u.role).length > 0 && !isOwner && (
                    <div className="bg-white rounded-xl border border-gray-200 p-3">
                      <h3 className="text-xs font-black text-gray-800 mb-2">ব্যক্তিগত অনুমতি — যেকোনো সময় বন্ধ/চালু করুন</h3>
                      {permissionDefsFor(u.role).map(def => {
                        const on = hasPermission(u.permissions, u.role, def.key);
                        return (
                          <div key={def.key} className="flex items-center justify-between gap-2 py-1.5 border-b border-slate-100 last:border-b-0">
                            <span className="text-xs font-bold text-gray-700">{def.label}</span>
                            <button
                              onClick={() => handleTogglePermission(u, def.key, !on)}
                              disabled={isSaving}
                              aria-label={def.label}
                              className={`w-10 h-5 rounded-full relative transition-colors shrink-0 disabled:opacity-50 ${on ? 'bg-da-depotBlue' : 'bg-gray-300'}`}
                            >
                              <div className={`w-4 h-4 bg-white rounded-full absolute top-0.5 transition-all shadow-sm ${on ? 'left-5' : 'left-0.5'}`}></div>
                            </button>
                          </div>
                        );
                      })}
                      {String(u.role).toUpperCase() === 'OFFICER' && u.officer_id && (
                        <div className="mt-3">
                          <label className="text-xs font-bold text-gray-700 mb-1 block">
                            এই মাসের টার্গেট (টাকা){isDemoMode ? ` — এখন ${toBangla(demoOfficerTargetFor(String(u.officer_id)))}` : ''}
                          </label>
                          <div className="flex gap-2">
                            <input type="number" inputMode="numeric" value={targetDraft} onChange={e => setTargetDraft(e.target.value)}
                              placeholder="টার্গেটের পরিমাণ" className="flex-1 min-w-0 border border-gray-300 rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" />
                            <button onClick={() => handleSaveOfficerTarget(u)} disabled={isSaving}
                              className="bg-da-depotBlue text-white px-3 py-2 rounded-lg font-bold text-xs active:scale-95 transition disabled:opacity-50 shrink-0">টার্গেট সেট</button>
                          </div>
                        </div>
                      )}
                      {(u.partner_id || u.officer_id) && (
                        <p className="text-[11px] text-gray-500 mt-2">
                          যুক্ত: {u.partner_id
                            ? (linkPartners.find((x: any) => String(x.id) === String(u.partner_id))?.name || 'পার্টনার')
                            : (linkOfficers.find((x: any) => String(x.id) === String(u.officer_id))?.name || 'অফিসার')}
                        </p>
                      )}
                    </div>
                  )}
                  <div className="flex gap-2">
                    <button onClick={() => { setSelectedStaff(null); openResponsibility(u.role); }} className="flex-1 text-xs bg-da-depotBg border border-gray-200 text-da-depotBlue px-2.5 py-2 rounded-lg font-bold active:scale-95 transition">দায়িত্ব দেখুন</button>
                    {!isOwner && !u.isOwnerRow && (
                      <button onClick={() => handleToggleStaffBlock(u)} disabled={isSaving} className={`flex-1 text-xs px-2.5 py-2 rounded-lg font-bold border active:scale-95 transition disabled:opacity-50 flex items-center justify-center gap-1 ${isBlocked ? 'bg-green-50 border-green-200 text-green-700' : 'bg-red-50 border-red-200 text-red-600'}`}>
                        {isBlocked ? <RotateCcw size={12} /> : <Ban size={12} />}
                        {isBlocked ? 'আবার চালু করুন' : 'অ্যাক্সেস বন্ধ করুন'}
                      </button>
                    )}
                  </div>
                 </div>
                </div>
                <div className="p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t bg-gray-50 shrink-0">
                  <div className="max-w-3xl mx-auto w-full flex gap-2">
                  {!isOwner && !u.isOwnerRow && (
                    <button onClick={() => setDeleteStaffTarget(u)} disabled={isSaving} className="bg-red-50 text-red-600 border border-red-200 px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1 active:scale-95 transition disabled:opacity-50">
                      <Trash2 size={14} /> মুছুন
                    </button>
                  )}
                  <button onClick={() => setSelectedStaff(null)} className="flex-1 bg-gray-800 text-white py-2 rounded-xl text-xs font-bold active:scale-95 transition">বন্ধ করুন</button>
                  </div>
                </div>
              </div>
            </div>
          );
        })()}

        {staffDocView && selectedStaff && (() => {
          const u = selectedStaff;
          const roleUpper = String(u.role || '').toUpperCase();
          const isManager = roleUpper === 'MANAGER';
          const roleBn = u.role ? roleLabelBn(u.role) : 'স্টাফ';
          const bizName = (u.business_id && businessNameOf(u.business_id)) || activeBusiness?.name || (isDemoMode ? 'ডেমো ব্যবসা' : '');
          return (
            <PersonCardDocumentModal
              title={`${roleBn} ডকুমেন্ট — ${u.name || 'নাম নেই'}`}
              docTitle={`${roleBn} ডকুমেন্ট`}
              cardTitle={`${roleBn} আইডি কার্ড`}
              footerLabel={roleBn}
              subtitle={`${roleBn}ের বিবরণী`}
              businessName={bizName}
              businessLogo={(activeBusiness as any)?.logo_url || null}
              initialView={staffDocView}
              fileBase={isManager ? 'manager' : 'staff'}
              onClose={() => setStaffDocView(null)}
              person={{
                name: u.name || 'নাম নেই',
                position: roleBn,
                positionEn: isManager ? 'Manager' : roleUpper === 'OFFICER' ? 'Officer' : roleUpper === 'PARTNER' ? 'Partner' : /^[A-Za-z]/.test(String(u.role || '')) ? String(u.role) : 'Staff',
                photoUrl: u.image_url || null,
                idNumber: personIdNumber(isManager ? 'MGR' : 'STF', u.id),
                phone: u.phone || null,
                rows: [
                  { label: 'মোবাইল নম্বর', value: u.phone ? toBangla(String(u.phone)) : null },
                  { label: 'ইমেইল', value: u.email },
                  { label: 'ব্যবসা', value: bizName },
                  { label: 'যোগদানের তারিখ', value: u.join_date ? toBangla(String(u.join_date)) : null },
                  { label: 'স্ট্যাটাস', value: statusLabel(u.status) },
                ],
                expiry: u.card_expiry || null,
                signatureUrl: u.director_signature_url || null,
              }}
              sections={[
                {
                  title: 'কাজের তথ্য',
                  rows: [
                    { label: 'পদবী', value: roleBn },
                    { label: 'ব্যবসা', value: bizName },
                    { label: 'যোগদানের তারিখ', value: u.join_date ? toBangla(String(u.join_date)) : null },
                    { label: 'স্ট্যাটাস', value: statusLabel(u.status) },
                  ],
                },
                ...(permissionDefsFor(u.role).length > 0 ? [{
                  title: 'অনুমতি',
                  rows: permissionDefsFor(u.role).map(def => ({
                    label: def.label,
                    value: hasPermission(u.permissions, u.role, def.key) ? 'চালু' : 'বন্ধ',
                  })),
                }] : []),
              ]}
            />
          );
        })()}

        {deleteStaffTarget && (
          <div className="fixed inset-0 bg-black/50 z-[110] flex items-center justify-center p-4 backdrop-blur-sm">
            <div className="bg-white w-full max-w-sm rounded-2xl overflow-hidden shadow-2xl">
              <div className="bg-red-600 p-3 flex justify-between items-center text-white">
                <h2 className="font-bold text-sm flex items-center gap-2"><Trash2 size={16} /> স্টাফ মুছুন</h2>
                <button onClick={() => setDeleteStaffTarget(null)} className="p-1 bg-white/20 rounded-full"><X size={16} /></button>
              </div>
              <div className="p-4 text-sm text-gray-700 flex flex-col gap-2">
                <p className="font-black text-gray-800">{deleteStaffTarget.name || 'নাম নেই'} <span className="text-xs text-gray-500">({deleteStaffTarget.role || 'পদবী নেই'})</span></p>
                <p className="text-xs leading-relaxed">স্টাফটি রিসাইকেল বিনে যাবেন এবং তার অ্যাপ অ্যাক্সেস বন্ধ হয়ে যাবে। বিন থেকে ফেরালে আবার আগের মতো চালু হবে। তার লগইন অ্যাকাউন্ট মুছবে না।</p>
                <div className="flex gap-2 mt-2">
                  <button onClick={() => setDeleteStaffTarget(null)} disabled={isSaving} className="flex-1 bg-white border border-gray-300 text-gray-600 py-2.5 rounded-xl font-bold text-sm active:scale-95 transition disabled:opacity-50">বাতিল</button>
                  <button onClick={handleDeleteStaff} disabled={isSaving} className="flex-1 bg-red-600 text-white py-2.5 rounded-xl font-bold text-sm shadow-md active:scale-95 transition disabled:opacity-50 flex items-center justify-center gap-2">
                    {isSaving ? <Loader2 size={16} className="animate-spin" /> : <Trash2 size={16} />} রিসাইকেল বিনে পাঠান
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {deleteRoleTarget && (
          <div className="fixed inset-0 bg-black/50 z-[100] flex items-center justify-center p-4 backdrop-blur-sm">
            <div className="bg-white w-full max-w-sm rounded-2xl overflow-hidden shadow-2xl">
              <div className="bg-red-600 p-3 flex justify-between items-center text-white">
                <h2 className="font-bold text-sm flex items-center gap-2"><Trash2 size={16} /> পদবী মুছুন</h2>
                <button onClick={() => setDeleteRoleTarget(null)} className="p-1 bg-white/20 rounded-full"><X size={16} /></button>
              </div>
              <div className="p-4 text-sm text-gray-700 flex flex-col gap-2">
                <p className="font-black text-gray-800">{deleteRoleTarget.name}</p>
                <p className="text-xs leading-relaxed">পদবীটি রিসাইকেল বিনে যাবে। এই পদবীতে স্টাফ থাকলে তাদের পদবী খালি/সাধারণ হয়ে যাবে। বিন থেকে ফেরালে পদবী ও তার দায়িত্ব আবার ফিরবে।</p>
                <div className="flex gap-2 mt-2">
                  <button onClick={() => setDeleteRoleTarget(null)} disabled={isSaving} className="flex-1 bg-white border border-gray-300 text-gray-600 py-2.5 rounded-xl font-bold text-sm active:scale-95 transition disabled:opacity-50">বাতিল</button>
                  <button onClick={handleDeleteRole} disabled={isSaving} className="flex-1 bg-red-600 text-white py-2.5 rounded-xl font-bold text-sm shadow-md active:scale-95 transition disabled:opacity-50 flex items-center justify-center gap-2">
                    {isSaving ? <Loader2 size={16} className="animate-spin" /> : <Trash2 size={16} />} রিসাইকেল বিনে পাঠান
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
