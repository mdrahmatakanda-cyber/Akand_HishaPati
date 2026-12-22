import { useState, useRef } from 'react';
import { 
  Globe, Calculator, HelpCircle, Share2, Star, LogOut, 
  ChevronRight, ShieldCheck, Trash2, Printer, AlertTriangle, Bell, 
  Sun, Moon, Lock, Store, Building2, Settings, Check, X,
  Database, Edit2, Loader2, Plus, User, Camera, Mail, HandCoins, Truck } from 'lucide-react';
import { toBangla, formatPhoneBn, cleanBusinessName } from '../lib/utils';
import { Modal, PageHeader, InfoTip } from '../components/ui';
import type { BusinessMode, ModeConfig } from '../App'; 
import { showAppToast } from '../components/PremiumToast';
import { useAppContext } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { APP_VERSION } from '../lib/appUpdate';
import { getDemoIdentity, hasPermission } from '../lib/access';
import { demoIdentityStaff } from '../lib/demoData';

interface Props {
  onBack: () => void;
  onNavigate: (screen: string) => void;
  currentMode: BusinessMode;
  setCurrentMode: (mode: BusinessMode) => void;
  modeConfig: ModeConfig;
  setModeConfig: (config: ModeConfig) => void;
}

export default function MenuPage({ 
  onBack, onNavigate, currentMode, setCurrentMode, modeConfig, setModeConfig 
}: Props) {
  const { isDemoMode, toggleDemoMode, language, setLanguage, t } = useAppContext();
  const { user, businesses, activeBusiness, refreshBusinesses, switchBusiness, signOut, canAccessAppAccess, ownedBusinessIds, staffRole, staffMember, isOwnerOfActiveBusiness } = useAuth();
  const showAppAccess = isDemoMode ? getDemoIdentity() === 'owner' : canAccessAppAccess;
  // অনুমোদন ও ইতিহাস: মালিক, অথবা অনুমতিপ্রাপ্ত ম্যানেজার (ডেমো পরিচয়সহ)
  const demoStaff: any = isDemoMode ? demoIdentityStaff(getDemoIdentity()) : null;
  const effectiveRole = isDemoMode
    ? String(demoStaff?.role || 'OWNER').toUpperCase()
    : (isOwnerOfActiveBusiness ? 'OWNER' : String(staffRole || '').toUpperCase());
  const showApprovals = effectiveRole === 'OWNER'
    || (effectiveRole === 'MANAGER' && hasPermission(
      isDemoMode ? demoStaff?.permissions : staffMember?.permissions, 'MANAGER', 'manager_approve_orders'));

  // স্টেট
  // টগলগুলোর পছন্দ স্থায়ী (localStorage) — রিলোডে হারায় না।
  const [isDarkMode, setIsDarkMode] = useState(() => localStorage.getItem('prefDarkMode') === 'true');
  const [isNotificationsOn, setIsNotificationsOn] = useState(() => localStorage.getItem('prefNotifications') !== 'false');
  const [isAppLockOn, setIsAppLockOn] = useState(() => localStorage.getItem('prefAppLock') === 'true');
  const [isLanguageModalOpen, setIsLanguageModalOpen] = useState(false);
  const [isRateModalOpen, setIsRateModalOpen] = useState(false);
  const [rating, setRating] = useState(() => Number(localStorage.getItem('appRating') || 0));
  const [isLogoutModalOpen, setIsLogoutModalOpen] = useState(false);
  const [shareFallbackUrl, setShareFallbackUrl] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  
  const [confirmModal, setConfirmModal] = useState<{ show: boolean, title: string, message: string, action: () => void }>({ show: false, title: '', message: '', action: () => {} });

  // মডাল স্টেট
  const [isShopModalOpen, setIsShopModalOpen] = useState(false);
  const [isEditProfileModalOpen, setIsEditProfileModalOpen] = useState(false);
  const [isEditShopModalOpen, setIsEditShopModalOpen] = useState(false);
  const [isAddShopModalOpen, setIsAddShopModalOpen] = useState(false);
  const [isCustomizeModalOpen, setIsCustomizeModalOpen] = useState(false);
  const [tempConfig, setTempConfig] = useState<ModeConfig>(modeConfig);

  // ফাইল রেফ
  const fileInputRef = useRef<HTMLInputElement>(null);
  const shopLogoInputRef = useRef<HTMLInputElement>(null);

  // ফর্ম স্টেট
  const [profileForm, setProfileForm] = useState({
    name: user?.user_metadata?.name || '',
    phone: user?.user_metadata?.phone || '',
    address: user?.user_metadata?.address || '',
    email: user?.email || '',
    avatar_url: user?.user_metadata?.avatar_url || ''
  });

  const [editShopForm, setEditShopForm] = useState({
    id: '', name: '', ownerName: '', address: '', type: 'shop', logo_url: ''
  });

  const [newShopForm, setNewShopForm] = useState({
    name: '', ownerName: '', address: '', type: 'shop' as 'shop' | 'depot', logo_url: ''
  });

  const userName = user?.user_metadata?.name || 'ইউজার';
  const userPhone = user?.user_metadata?.phone || '';
  const userAvatar = user?.user_metadata?.avatar_url || '';

  // 🎨 মোড অনুযায়ী অ্যাক্টিভ কার্ড লজিক
  const currentShop = businesses.find(b => b.type === 'shop');
  const currentDepot = businesses.find(b => b.type === 'depot');

  // ডাইনামিক প্রোফাইল স্ট্যাটাস
  const profileFields = [user?.user_metadata?.name, user?.user_metadata?.phone, user?.user_metadata?.address, user?.user_metadata?.avatar_url];
  const filledFields = profileFields.filter(f => f && f.trim() !== '').length;
  const completionPercentage = Math.round((filledFields / profileFields.length) * 100);

  let barColor = 'bg-red-500', textColor = 'text-red-500';
  if (completionPercentage === 100) { barColor = 'bg-green-500'; textColor = 'text-green-500'; }
  else if (completionPercentage >= 60) { barColor = 'bg-da-depotBlue'; textColor = 'text-da-depotBlue'; }
  else if (completionPercentage >= 30) { barColor = 'bg-amber-500'; textColor = 'text-amber-500'; }

  const showToast = showAppToast; // ধাপ ৫: global toast একটাই

  // 🔄 মোড চেঞ্জ লজিক
  const handleModeChange = async (mode: BusinessMode) => {
    if (mode === 'shop' && !currentShop) { showToast('কোনো দোকান নেই — আগে দোকান যোগ করুন।', 'error'); return; }
    if (mode === 'depot' && !currentDepot) { showToast('কোনো ডিপো নেই — আগে ডিপো যোগ করুন।', 'error'); return; }
    setCurrentMode(mode);
    // ডেমো মোডে switchBusiness ডাকা হয় না — ওটা profiles টেবিলে
    // business_id লিখে আসল DB বদলে দিত; ডেমোতে শুধু local মোড বদলায়।
    if (mode === 'shop' && currentShop) { if (!isDemoMode) await switchBusiness(currentShop.id); showToast('দোকান মোড সচল!'); }
    else if (mode === 'depot' && currentDepot) { if (!isDemoMode) await switchBusiness(currentDepot.id); showToast('ডিপো মোড সচল!'); }
  };

  // 📸 ইমেজ আপলোড হেল্পার
  const uploadImage = async (file: File, folder: string) => {
    if (isDemoMode) throw new Error('ডেমো মোডে ছবি আপলোড করা যাবে না — আসল হিসাবে কিছু যাবে না। ডেমো বন্ধ করে চেষ্টা করুন।');
    if (file.size > 2 * 1024 * 1024) throw new Error('ছবির সাইজ ২MB এর কম হতে হবে।');
    const fileExt = file.name.split('.').pop();
    const fileName = `${folder}-${user.id}-${Math.random()}.${fileExt}`;
    const { error } = await supabase.storage.from('avatars').upload(fileName, file);
    if (error) throw error;
    const { data } = await supabase.storage.from('avatars').getPublicUrl(fileName);
    return data.publicUrl;
  };

  const handleProfileImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsSaving(true);
    try {
      const url = await uploadImage(file, 'user');
      setProfileForm(prev => ({ ...prev, avatar_url: url }));
      showToast('ছবি আপলোড সফল! সেভ করুন।');
    } catch (error: any) { showToast(error.message, 'error'); }
    finally { setIsSaving(false); }
  };

  const handleShopLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>, isEdit: boolean) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsSaving(true);
    try {
      const url = await uploadImage(file, 'shop');
      if (isEdit) setEditShopForm(prev => ({ ...prev, logo_url: url }));
      else setNewShopForm(prev => ({ ...prev, logo_url: url }));
      showToast('লোগো আপলোড সফল!');
    } catch (error: any) { showToast(error.message, 'error'); }
    finally { setIsSaving(false); }
  };

  // 💾 প্রোফাইল এডিট
  const handleEditProfile = async () => {
    if (isDemoMode) return showToast('ডেমো মোডে প্রোফাইল বদলানো যাবে না — আসল হিসাবে কিছু যাবে না। ডেমো বন্ধ করে চেষ্টা করুন।', 'error');
    if (!profileForm.name.trim()) return showToast('নাম আবশ্যক', 'error');
    setIsSaving(true);
    try {
      const { error: authErr } = await supabase.auth.updateUser({ data: { name: profileForm.name, phone: profileForm.phone, address: profileForm.address, avatar_url: profileForm.avatar_url }});
      if (authErr) throw authErr;
      const { error: profErr } = await supabase.from('profiles').update({ name: profileForm.name, phone: profileForm.phone, address: profileForm.address, avatar_url: profileForm.avatar_url }).eq('id', user.id);
      if (profErr) throw profErr;
      setIsEditProfileModalOpen(false);
      showToast('প্রোফাইল সেভ হয়েছে!');
      setTimeout(() => window.location.reload(), 1500);
    } catch (error: any) { showToast('সমস্যা: ' + error.message, 'error'); }
    finally { setIsSaving(false); }
  };

  // 💾 দোকান এডিট
  const handleEditShop = async () => {
    if (isDemoMode) return showToast('ডেমো মোডে দোকানের তথ্য বদলানো যাবে না — আসল হিসাবে কিছু যাবে না। ডেমো বন্ধ করে চেষ্টা করুন।', 'error');
    if (!ownedBusinessIds.includes(editShopForm.id)) return showToast('শুধু ব্যবসার মালিকই দোকানের তথ্য বদলাতে পারেন', 'error');
    if (!editShopForm.name.trim() || !editShopForm.id) return showToast('দোকানের নাম আবশ্যক', 'error');
    setIsSaving(true);
    try {
      const { error: shopErr } = await supabase.from('businesses').update({
        name: editShopForm.name.trim(), owner_name: editShopForm.ownerName, address: editShopForm.address, type: editShopForm.type, logo_url: editShopForm.logo_url
      }).eq('id', editShopForm.id);
      if (shopErr) throw shopErr;
      await refreshBusinesses();
      setIsEditShopModalOpen(false);
      showToast('দোকান আপডেট হয়েছে!');
    } catch (error: any) { showToast('সমস্যা: ' + error.message, 'error'); }
    finally { setIsSaving(false); }
  };

  // 💾 নতুন দোকান
  const handleAddNewShop = async () => {
    if (isDemoMode) return showToast('ডেমো মোডে নতুন দোকান/ডিপো যোগ করা যাবে না — আসল হিসাবে কিছু যাবে না। ডেমো বন্ধ করে চেষ্টা করুন।', 'error');
    if (ownedBusinessIds.length === 0) return showToast('স্টাফ হিসেবে নতুন দোকান যোগ করা যাবে না — মালিকের সাথে যোগাযোগ করুন', 'error');
    if (!newShopForm.name.trim()) return showToast('দোকানের নাম আবশ্যক', 'error');
    setIsSaving(true);
    try {
      const { data: newBiz, error: bizError } = await supabase.from('businesses').insert([{
        name: newShopForm.name.trim(), owner_name: newShopForm.ownerName, address: newShopForm.address, type: newShopForm.type, logo_url: newShopForm.logo_url, owner_id: user.id
      }]).select().single();
      if (bizError) throw bizError;

      await refreshBusinesses();
      await switchBusiness(newBiz.id);
      setIsAddShopModalOpen(false);
      setIsShopModalOpen(false);
      showToast('নতুন দোকান যোগ হয়েছে!');
    } catch (error: any) { showToast('সমস্যা: ' + error.message, 'error'); }
    finally { setIsSaving(false); }
  };

  // 🗑️ দোকান ডিলিট (সম্পূর্ণ ঠিক করা লজিক)
  const confirmDeleteShop = (id: string, name: string) => {
    if (isDemoMode) return showToast('ডেমো মোডে দোকান/ডিপো মুছা যাবে না — আসল হিসাবে কিছু যাবে না। ডেমো বন্ধ করে চেষ্টা করুন।', 'error');
    setConfirmModal({
      show: true,
      title: 'দোকান ডিলিট করবেন?',
      message: `"${name}" ব্যবসাটি রিসাইকেল বিনে যাবে — সব ডাটা থাকবে, বিন থেকে ফেরানো যাবে। মুছবেন?`,
      action: async () => {
        setConfirmModal(prev => ({ ...prev, show: false }));
        setIsSaving(true);
        try {
          if (activeBusiness?.id === id) {
            const { error: profileError } = await supabase.from('profiles').update({ business_id: null }).eq('id', user.id);
            if (profileError) throw new Error("প্রোফাইল আপডেট ব্যর্থ: " + profileError.message);
          }

          // safe delete — চিরতরে নয়, রিসাইকেল বিনে যাবে।
          const { data: deletedData, error: deleteError } = await supabase
            .from('businesses')
            .update({ deleted_at: new Date().toISOString() })
            .eq('id', id)
            .is('deleted_at', null)
            .select();

          if (deleteError) {
            if (/deleted_at/i.test(String(deleteError.message || ''))) {
              throw new Error('ব্যবসা মোছার ব্যবস্থা চালু হয়নি — আগে SQL ২০ চালান। কিছুই মোছা হয়নি।');
            }
            throw new Error(deleteError.message);
          }
          if (!deletedData || deletedData.length === 0) {
             throw new Error('ডিলিট করা সম্ভব হয়নি — ব্যবসাটি আগেই মোছা থাকতে পারে, তালিকা রিফ্রেশ করে দেখুন।');
          }
          
          await refreshBusinesses();
          setIsEditShopModalOpen(false);
          showToast('ব্যবসা রিসাইকেল বিনে গেছে — সেখান থেকে ফেরানো যাবে।');
        } catch (error: any) { 
          showToast(error.message, 'error'); 
        } finally { 
          setIsSaving(false); 
        }
      }
    });
  };

  // ⚙️ কাস্টমাইজেশন ফাংশন
  const handleConfigToggle = (section: string, mode: 'shop' | 'depot' | 'general') => {
    setTempConfig(prev => ({ ...prev, [section]: { ...prev[section], [mode]: !prev[section][mode] } }));
  };

  const saveCustomization = () => {
    // ডিপো বিভাগ কাস্টমাইজেশনের বাইরে: ডিপোর অপশন শুধু ডিপো
    // মোডেই থাকবে, দোকানে কোনোভাবেই আসবে না (App.tsx-ও নিশ্চিত করে)।
    setModeConfig({ ...tempConfig, depot: { shop: false, depot: true, general: false } });
    setIsCustomizeModalOpen(false);
    showToast('মোড সেটিংস সেভ হয়েছে — রিলোডেও থাকবে!');
  };

  // শেয়ার: চাপ দিলেই সঙ্গে সঙ্গে মোডাল খোলে (লিংক + কপি + শেয়ার বোতাম)।
  // আগে navigator.share/clipboard promise ঝুলে থাকলে কোনো প্রতিক্রিয়াই
  // দেখা যেত না (লাইভে দুই রাউন্ডে নীরব) — এখন দৃশ্যমান প্রতিক্রিয়া নিশ্চিত,
  // আর প্রতিটি চেষ্টায় timeout আছে যাতে promise ঝুলে না থাকে।
  const shareUrl = () => window.location.origin + window.location.pathname;
  const withTimeout = <T,>(promise: Promise<T>, ms: number): Promise<T> =>
    Promise.race([promise, new Promise<T>((_, reject) => setTimeout(() => reject(new Error('timeout')), ms))]);

  const handleShareApp = () => {
    setShareFallbackUrl(shareUrl());
  };

  const handleNativeShare = async () => {
    const url = shareFallbackUrl || shareUrl();
    const text = 'আকন্দ হিসাবপাতি — দোকান ও ডিপোর হিসাব এক জায়গায়';
    if (!navigator.share) {
      showToast('এই ব্রাউজারে সরাসরি শেয়ার নেই — লিংক কপি করে পাঠান।', 'error');
      return;
    }
    try {
      await withTimeout(navigator.share({ title: 'আকন্দ হিসাবপাতি', text, url }), 15000);
      showToast('শেয়ার করা হয়েছে!');
      setShareFallbackUrl('');
    } catch (error: any) {
      if (error?.name === 'AbortError') return; // ইউজার নিজে বাতিল করেছেন
      showToast('শেয়ার করা যায়নি — লিংক কপি করে পাঠান।', 'error');
    }
  };

  const handleCopyShareLink = async () => {
    const url = shareFallbackUrl || shareUrl();
    try {
      if (navigator.clipboard?.writeText) {
        await withTimeout(navigator.clipboard.writeText(url), 3000);
      } else {
        const ta = document.createElement('textarea');
        ta.value = url; ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(ta);
        if (!ok) throw new Error('copy failed');
      }
      showToast('লিংক কপি হয়েছে!');
      setShareFallbackUrl('');
    } catch {
      showToast('স্বয়ংক্রিয়ভাবে কপি করা যায়নি — লিংকটি সিলেক্ট করে ম্যানুয়ালি কপি করুন।', 'error');
    }
  };

  const handleRate = (stars: number) => {
    setRating(stars);
    localStorage.setItem('appRating', String(stars));
  };

  const toggleDarkMode = () => {
    const next = !isDarkMode;
    setIsDarkMode(next);
    localStorage.setItem('prefDarkMode', String(next));
    showToast(next
      ? 'ডার্ক মোডের পছন্দ সেভ হয়েছে — থিম এখনো তৈরি হচ্ছে, আপাতত হালকা থিমই চলবে।'
      : 'হালকা থিম চালু আছে।');
  };

  const toggleNotifications = async () => {
    const next = !isNotificationsOn;
    if (next && 'Notification' in window && Notification.permission === 'default') {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        showToast('ব্রাউজারে নোটিফিকেশনের অনুমতি দেওয়া হয়নি।', 'error');
        return;
      }
    }
    setIsNotificationsOn(next);
    localStorage.setItem('prefNotifications', String(next));
    showToast(next ? 'নোটিফিকেশন চালু!' : 'নোটিফিকেশন বন্ধ।');
  };

  const toggleAppLock = () => {
    const next = !isAppLockOn;
    setIsAppLockOn(next);
    localStorage.setItem('prefAppLock', String(next));
    showToast(next
      ? 'অ্যাপ লকের পছন্দ সেভ হয়েছে — PIN সেটআপ এখনো তৈরি হচ্ছে।'
      : 'অ্যাপ লক বন্ধ।');
  };

  return (
    <div className="h-[100dvh] bg-da-depotBg text-da-textDark font-serif flex flex-col overflow-hidden w-full relative">
      

      <PageHeader title="মেনু ও সেটিংস" onBack={onBack} mode={currentMode} />

      <main className="flex-1 overflow-y-auto p-2.5 flex flex-col gap-2 pb-8 scrollbar-hide">
        
        {/* প্রোফাইল কার্ড */}
        <div className="bg-white rounded-2xl border border-gray-200 p-3 shadow-sm flex flex-col gap-2.5 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-14 h-14 bg-gradient-to-br from-da-depotBlue to-da-depotBlue rounded-full flex items-center justify-center text-white shadow-md shrink-0 text-xl font-bold overflow-hidden border-2 border-white">
              {userAvatar ? <img src={userAvatar} alt="প্রোফাইল" className="w-full h-full object-cover" /> : userName.charAt(0)}
            </div>
            <div className="flex-1 min-w-0">
              <h2 className="font-black text-base text-gray-800 truncate">{userName}</h2>
              <p className="text-[11px] font-bold text-gray-500 mt-0.5 truncate">মালিক</p>
              <p className="text-[11px] font-bold text-gray-600 mt-0.5 truncate">{formatPhoneBn(userPhone)}</p>
            </div>
            <button onClick={() => setIsEditProfileModalOpen(true)} className="px-3 py-1.5 border border-da-depotBlue text-da-depotBlue rounded-lg text-xs font-bold active:scale-95 transition shrink-0">এডিট</button>
          </div>
          
          <div>
            <div className="flex justify-between text-[11px] font-bold text-gray-600 mb-1">
              <span>প্রোফাইল স্ট্যাটাস</span>
              <span className={`${textColor}`}>{toBangla(completionPercentage)}%</span>
            </div>
            <div className="w-full bg-gray-200 rounded-full h-1.5">
              <div className={`${barColor} h-1.5 rounded-full transition-all duration-500`} style={{ width: `${completionPercentage}%` }}></div>
            </div>
          </div>

          {/* মোড অনুযায়ী অ্যাক্টিভ কার্ড */}
          <div className="flex flex-col gap-2 mt-1">
            {(currentMode === 'shop'
                ? [currentShop || currentDepot]
                : [currentDepot || currentShop]
            ).filter(Boolean).map((biz: any) => (
              <ActiveCard
                key={biz.id}
                business={biz}
                isActive={activeBusiness?.id === biz.id && currentMode === biz.type}
                onManage={() => setIsShopModalOpen(true)}
              />
            ))}
            {!currentShop && !currentDepot && (
              <div className="text-center p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-500 font-bold">
                কোনো দোকান বা ডিপো নেই! ম্যানেজ করে যোগ করুন।
              </div>
            )}
          </div>
        </div>

        {/* ধাপ ২: মোড নিয়ন্ত্রণ এক জায়গায় — সুইচার, কাস্টমাইজেশন ও
            দোকান/ডিপো ম্যানেজ সব এখানে (কাজ সব আগের মতোই আছে)। */}
        <SectionTitle title={t('mode_control')} />
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden shrink-0">
        <div className="p-1.5 flex gap-1 border-b border-gray-100">
          <button onClick={() => handleModeChange('shop')} className={`flex-1 py-2 rounded-xl text-xs font-bold flex flex-col items-center gap-1 transition ${currentMode === 'shop' ? 'bg-da-depotBg text-da-depotBlue border border-da-depotBlue/30 shadow-sm' : 'text-gray-500 hover:bg-gray-50'}`}><Store size={16}/> দোকান</button>
          <button onClick={() => handleModeChange('depot')} className={`flex-1 py-2 rounded-xl text-xs font-bold flex flex-col items-center gap-1 transition ${currentMode === 'depot' ? 'bg-da-depotBg text-da-depotBlue border border-da-depotBlue/30 shadow-sm' : 'text-gray-500 hover:bg-gray-50'}`}><Building2 size={16}/> ডিপো</button>
        </div>
          <MenuItem icon={Settings} color="text-da-depotNavy" bg="bg-da-depotBg" label="মোড কাস্টমাইজেশন" onClick={() => { setTempConfig(modeConfig); setIsCustomizeModalOpen(true); }} />
          <MenuItem icon={Store} color="text-da-depotBlue" bg="bg-da-depotBg" label="দোকান/ডিপো ম্যানেজ" onClick={() => setIsShopModalOpen(true)} />
        </div>

        {/* অ্যাপ সেটিংস */}
        <SectionTitle title="অ্যাপ সেটিংস" />
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden shrink-0">
          <MenuItem icon={Globe} color="text-da-depotNavy" bg="bg-da-depotBg" label={t('language')} value={language === 'bn' ? 'বাংলা' : 'English'} onClick={() => setIsLanguageModalOpen(true)} />
          <div className="flex items-center justify-between p-3 border-b border-gray-100">
            <div className="flex items-center gap-3"><div className="w-8 h-8 rounded-full bg-gray-100 text-gray-600 flex items-center justify-center shrink-0">{isDarkMode ? <Moon size={16}/> : <Sun size={16}/>}</div><span className="text-sm font-bold text-gray-700">ডার্ক মোড</span></div>
            <button onClick={toggleDarkMode} className={`w-10 h-5 rounded-full relative transition-colors shrink-0 ${isDarkMode ? 'bg-da-depotBlue' : 'bg-gray-300'}`}><div className={`w-4 h-4 bg-white rounded-full absolute top-0.5 transition-all shadow-sm ${isDarkMode ? 'left-5' : 'left-0.5'}`}></div></button>
          </div>
          <div className="flex items-center justify-between p-3 border-b border-gray-100">
            <div className="flex items-center gap-3"><div className="w-8 h-8 rounded-full bg-amber-50 text-amber-500 flex items-center justify-center shrink-0"><Bell size={16}/></div><span className="text-sm font-bold text-gray-700">নোটিফিকেশন</span></div>
            <button onClick={toggleNotifications} className={`w-10 h-5 rounded-full relative transition-colors shrink-0 ${isNotificationsOn ? 'bg-da-depotBlue' : 'bg-gray-300'}`}><div className={`w-4 h-4 bg-white rounded-full absolute top-0.5 transition-all shadow-sm ${isNotificationsOn ? 'left-5' : 'left-0.5'}`}></div></button>
          </div>
          <div className="flex items-center justify-between p-3 border-b border-gray-100">
            <div className="flex items-center gap-3"><div className="w-8 h-8 rounded-full bg-red-50 text-red-600 flex items-center justify-center shrink-0"><Lock size={16}/></div><span className="text-sm font-bold text-gray-700">অ্যাপ লক</span></div>
            <button onClick={toggleAppLock} className={`w-10 h-5 rounded-full relative transition-colors shrink-0 ${isAppLockOn ? 'bg-da-depotBlue' : 'bg-gray-300'}`}><div className={`w-4 h-4 bg-white rounded-full absolute top-0.5 transition-all shadow-sm ${isAppLockOn ? 'left-5' : 'left-0.5'}`}></div></button>
          </div>
          <div className="flex items-center justify-between p-3">
            <div className="flex items-center gap-3"><div className="w-8 h-8 rounded-full bg-da-depotBg text-da-depotNavy flex items-center justify-center shrink-0"><Database size={16}/></div><div><span className="text-sm font-bold text-gray-700 block">ডেমো ডাটা</span><span className="text-[11px] text-gray-500 block">চালু করলে সব জায়গায় ডেমো তথ্য দেখাবে</span></div></div>
            <button onClick={toggleDemoMode} className={`w-10 h-5 rounded-full relative transition-colors shrink-0 ${isDemoMode ? 'bg-da-depotBlue' : 'bg-gray-300'}`}><div className={`w-4 h-4 bg-white rounded-full absolute top-0.5 transition-all shadow-sm ${isDemoMode ? 'left-5' : 'left-0.5'}`}></div></button>
          </div>
        </div>

        <SectionTitle title="হিসাব" />
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden shrink-0">
          <MenuItem icon={HandCoins} color="text-da-depotNavy" bg="bg-da-depotBg" label="ঋণ" onClick={() => onNavigate('loans')} />
          {currentMode === 'depot' && <MenuItem icon={Truck} color="text-da-depotBlue" bg="bg-da-depotBg" label="অফিসার ও টার্গেট" onClick={() => onNavigate('officer')} />}
        </div>

        {/* সিস্টেম টুলস */}
        <SectionTitle title="সিস্টেম টুলস" />
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden shrink-0">
          <MenuItem icon={Printer} color="text-da-depotNavy" bg="bg-da-depotBg" label="প্রিন্টার সেটিংস" onClick={() => onNavigate('printer')} />
          {showAppAccess && <MenuItem icon={ShieldCheck} color="text-green-600" bg="bg-green-50" label="ইউজার ও অ্যাক্সেস ম্যানেজমেন্ট" onClick={() => onNavigate('app_access')} />}
          {showApprovals && <MenuItem icon={ShieldCheck} color="text-da-depotBlue" bg="bg-da-depotBg" label="অনুমোদন ও ইতিহাস" onClick={() => onNavigate('approvals')} />}
          <MenuItem icon={Trash2} color="text-red-600" bg="bg-red-50" label="রিসাইকেল বিন" onClick={() => onNavigate('recycle_bin')} />
          <MenuItem icon={Calculator} color="text-da-depotNavy" bg="bg-da-depotBg" label="ক্যালকুলেটর" onClick={() => onNavigate('calculator')} />
        </div>

        {/* সাহায্য ও তথ্য */}
        <SectionTitle title="সাহায্য ও তথ্য" />
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden shrink-0">
          <MenuItem icon={HelpCircle} color="text-da-depotBlue" bg="bg-da-depotBg" label={t('help_support')} onClick={() => onNavigate('help')} />
          <MenuItem icon={Share2} color="text-da-depotNavy" bg="bg-da-depotBg" label={t('share_app')} onClick={handleShareApp} />
          <MenuItem icon={Star} color="text-da-depotNavy" bg="bg-da-depotBg" label={t('rate_app')} value={rating ? `${toBangla(rating)}★` : undefined} onClick={() => setIsRateModalOpen(true)} />
        </div>

        <div className="text-center text-[11px] font-bold text-gray-400 mt-1 shrink-0">আকন্দ হিসাবপাতি · ভার্সন {toBangla(APP_VERSION)}</div>
        <button onClick={() => setIsLogoutModalOpen(true)} className="w-full bg-red-500 text-white font-bold py-3 rounded-2xl shadow-md flex items-center justify-center gap-2 active:scale-95 transition mb-2 shrink-0"><LogOut size={18} /> লগ আউট করুন</button>

      </main>

      {/* ================= কাস্টম কনফার্মেশন মডাল ================= */}
      {confirmModal.show && (
        <div className="fixed inset-0 bg-black/60 z-[200] flex items-center justify-center p-4 backdrop-blur-sm animate-in zoom-in-95 duration-200">
          <div className="bg-white w-full max-w-xs rounded-2xl overflow-hidden flex flex-col shadow-2xl">
            <div className="p-5 flex flex-col items-center text-center">
              <div className="w-16 h-16 bg-red-100 rounded-full flex items-center justify-center text-red-600 mb-4"><AlertTriangle size={32} /></div>
              <h2 className="font-bold text-lg text-gray-800">{confirmModal.title}</h2>
              <p className="text-xs text-gray-600 mt-2 leading-relaxed">{confirmModal.message}</p>
            </div>
            <div className="p-3 border-t bg-gray-50 flex gap-2">
              <button onClick={() => setConfirmModal(prev => ({ ...prev, show: false }))} className="flex-1 bg-white border border-gray-300 text-gray-700 py-2.5 rounded-xl font-bold shadow-sm active:scale-95 transition">বাতিল</button>
              <button onClick={confirmModal.action} className="flex-1 bg-red-500 text-white py-2.5 rounded-xl font-bold shadow-md active:scale-95 transition">হ্যাঁ, ডিলিট</button>
            </div>
          </div>
        </div>
      )}

      {/* ================= মডাল: প্রোফাইল এডিট ================= */}
      {isEditProfileModalOpen && (
        <div className="fixed inset-0 bg-black/60 z-[100] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-2xl w-full max-w-sm overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="bg-da-depotBlue p-3 flex justify-between items-center text-white">
              <h2 className="font-bold text-sm flex items-center gap-2"><User size={16}/> প্রোফাইল এডিট</h2>
              <button onClick={() => setIsEditProfileModalOpen(false)} className="p-1 bg-white/20 rounded-full"><X size={16}/></button>
            </div>
            <div className="p-4 flex flex-col gap-3 max-h-[70vh] overflow-y-auto">
              <div className="flex flex-col items-center mb-2">
                <div onClick={() => fileInputRef.current?.click()} className="relative w-24 h-24 bg-gray-100 rounded-full border-2 border-dashed border-da-depotBlue flex items-center justify-center overflow-hidden group cursor-pointer hover:bg-gray-200 transition">
                  {isSaving ? <Loader2 size={30} className="text-da-depotBlue animate-spin" /> : profileForm.avatar_url ? <img src={profileForm.avatar_url} alt="Avatar" className="w-full h-full object-cover" /> : <User size={40} className="text-gray-400 group-hover:scale-110 transition" />}
                  {!isSaving && <div className="absolute bottom-0 inset-x-0 bg-black/60 py-1 flex justify-center text-white"><Camera size={14} /></div>}
                </div>
                <input type="file" ref={fileInputRef} onChange={handleProfileImageUpload} accept="image/*" className="hidden" />
                <p className="text-[11px] text-gray-500 font-bold mt-2">ছবি পরিবর্তন করতে ক্লিক করুন</p>
              </div>
              <div><label className="text-xs font-bold text-gray-600 mb-1 block">নাম <span className="text-red-500">*</span></label><input type="text" value={profileForm.name} onChange={e => setProfileForm({...profileForm, name: e.target.value})} className="w-full border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" /></div>
              <div><label className="text-xs font-bold text-gray-600 mb-1 flex items-center gap-1"><Mail size={12}/> ইমেইল</label><input type="email" value={profileForm.email} disabled className="w-full border border-gray-200 bg-gray-50 text-gray-500 rounded-lg p-2.5 text-sm outline-none cursor-not-allowed" /></div>
              <div><label className="text-xs font-bold text-gray-600 mb-1 block">মোবাইল নম্বর</label><input type="text" value={profileForm.phone} onChange={e => setProfileForm({...profileForm, phone: e.target.value})} className="w-full border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" /></div>
              <div><label className="text-xs font-bold text-gray-600 mb-1 block">ঠিকানা</label><input type="text" value={profileForm.address} onChange={e => setProfileForm({...profileForm, address: e.target.value})} className="w-full border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" /></div>
            </div>
            <div className="p-3 border-t bg-gray-50 flex gap-2">
              <button onClick={() => setIsEditProfileModalOpen(false)} className="flex-1 bg-white border border-gray-300 text-gray-700 py-2.5 rounded-xl font-bold">বাতিল</button>
              <button onClick={handleEditProfile} disabled={isSaving} className="flex-1 bg-da-depotBlue text-white py-2.5 rounded-xl font-bold shadow-md flex justify-center items-center gap-1">{isSaving ? <Loader2 size={18} className="animate-spin"/> : 'সেভ করুন'}</button>
            </div>
          </div>
        </div>
      )}

      {/* ================= মডাল: আমার দোকান/ডিপো লিস্ট ================= */}
      {isShopModalOpen && (
        <div className="fixed inset-0 bg-black/60 z-[100] flex justify-center items-end sm:items-center backdrop-blur-sm">
          <div className="bg-da-depotBg w-full h-[85dvh] sm:h-[80vh] sm:max-w-md lg:max-w-2xl sm:rounded-2xl rounded-t-2xl overflow-hidden flex flex-col shadow-2xl animate-in slide-in-from-bottom duration-300">
            <div className="bg-da-depotNavy p-3 flex justify-between items-center text-white shrink-0">
              <h2 className="font-bold text-base flex items-center gap-2"><Store size={18}/> আমার সব দোকান/ডিপো</h2>
              <button onClick={() => setIsShopModalOpen(false)} className="p-1 bg-white/20 rounded-full"><X size={18}/></button>
            </div>
            
            <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3">
              {businesses.map((biz) => { const bizActive = activeBusiness?.id === biz.id && currentMode === biz.type; return (
                <div key={biz.id} className={`bg-white border rounded-xl p-3 shadow-sm flex items-center justify-between transition ${bizActive ? 'border-2 border-da-depotBlue' : 'border-gray-200'}`}>
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-12 h-12 bg-gray-100 rounded-xl flex items-center justify-center shrink-0 overflow-hidden border">
                      {biz.logo_url ? <img src={biz.logo_url} className="w-full h-full object-cover" /> : <Store size={20} className="text-gray-400" />}
                    </div>
                    <div className="min-w-0">
                      <h3 className="font-bold text-sm text-gray-800 truncate">{cleanBusinessName(biz.name)}</h3>
                      <p className="text-[11px] text-gray-500 mt-0.5 font-bold">{biz.type === 'depot' ? 'ডিস্ট্রিবিউশন ডিপো' : 'রিটেইল দোকান'}</p>
                      {bizActive && <span className="text-[11px] text-green-600 font-bold bg-green-50 px-1.5 py-0.5 rounded mt-1 inline-block">✓ অ্যাক্টিভ</span>}
                    </div>
                  </div>
                  
                  <div className="flex flex-col gap-1.5 shrink-0 items-end">
                    {!bizActive && (
                      <button onClick={() => { if (biz.type === 'shop' || biz.type === 'depot') setCurrentMode(biz.type); if (!isDemoMode) switchBusiness(biz.id); setIsShopModalOpen(false); showToast(isDemoMode ? 'ডেমো মোডে শুধু মোড বদলেছে — আসল ব্যবসা বদলায়নি।' : 'দোকান পরিবর্তন হয়েছে!'); }} className="text-[11px] bg-da-depotBg text-da-depotBlue px-3 py-1 rounded-lg font-bold border border-da-depotBlue/30 active:scale-95 transition">সুইচ করুন</button>
                    )}
                    {(isDemoMode || ownedBusinessIds.includes(biz.id)) && (
                    <div className="flex gap-1">
                      <button onClick={() => { setEditShopForm({ id: biz.id, name: biz.name, ownerName: biz.owner_name || '', address: biz.address || '', type: biz.type === 'depot' ? 'depot' : 'shop', logo_url: biz.logo_url || '' }); setIsEditShopModalOpen(true); }} className="p-1.5 border border-gray-200 text-gray-600 bg-gray-50 rounded-lg shadow-sm active:scale-90"><Edit2 size={14}/></button>
                    </div>
                    )}
                  </div>
                </div>
              ); })}

              {businesses.length === 0 && (
                <div className="text-center text-gray-400 text-sm mt-10">আপনার কোনো দোকান নেই। নতুন দোকান যুক্ত করুন।</div>
              )}
              
              {(isDemoMode || ownedBusinessIds.length > 0) && (
              <button onClick={() => { setNewShopForm({ name: '', ownerName: userName, address: '', type: 'shop', logo_url: '' }); setIsAddShopModalOpen(true); }} className="w-full bg-da-depotBlue text-white py-3 rounded-xl font-bold shadow-md flex items-center justify-center gap-1 mt-4 active:scale-95 transition"><Plus size={18}/> নতুন দোকান/ডিপো যোগ করুন</button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================= মডাল: দোকান এডিট ================= */}
      {isEditShopModalOpen && (
        <div className="fixed inset-0 bg-black/60 z-[110] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-2xl w-full max-w-sm overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="bg-da-depotBlue p-3 flex justify-between items-center text-white">
              <h2 className="font-bold text-sm flex items-center gap-2"><Edit2 size={16}/> দোকান এডিট করুন</h2>
              <button onClick={() => setIsEditShopModalOpen(false)} className="p-1 bg-white/20 rounded-full"><X size={16}/></button>
            </div>
            <div className="p-4 flex flex-col gap-3 max-h-[60vh] overflow-y-auto">
              <div className="flex flex-col items-center mb-2">
                <div onClick={() => shopLogoInputRef.current?.click()} className="relative w-20 h-20 bg-gray-100 rounded-2xl border-2 border-dashed border-gray-400 flex items-center justify-center overflow-hidden group cursor-pointer hover:bg-gray-200 transition">
                  {isSaving ? <Loader2 size={24} className="text-gray-500 animate-spin" /> : editShopForm.logo_url ? <img src={editShopForm.logo_url} alt="Logo" className="w-full h-full object-cover" /> : <Store size={28} className="text-gray-400 group-hover:scale-110 transition" />}
                  {!isSaving && <div className="absolute bottom-0 inset-x-0 bg-black/50 py-1 flex justify-center text-white"><Camera size={12} /></div>}
                </div>
                <input type="file" ref={shopLogoInputRef} onChange={(e) => handleShopLogoUpload(e, true)} accept="image/*" className="hidden" />
                <p className="text-[11px] text-gray-500 font-bold mt-1">লোগো পরিবর্তন করুন</p>
              </div>
              <div><label className="text-xs font-bold text-gray-600 mb-1 block">দোকানের নাম <span className="text-red-500">*</span></label><input type="text" value={editShopForm.name} onChange={e => setEditShopForm({...editShopForm, name: e.target.value})} className="w-full border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" /></div>
              <div><label className="text-xs font-bold text-gray-600 mb-1 block">মালিকের নাম</label><input type="text" value={editShopForm.ownerName} onChange={e => setEditShopForm({...editShopForm, ownerName: e.target.value})} className="w-full border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" /></div>
              <div><label className="text-xs font-bold text-gray-600 mb-1 block">ঠিকানা</label><input type="text" value={editShopForm.address} onChange={e => setEditShopForm({...editShopForm, address: e.target.value})} className="w-full border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" /></div>
              <div><label className="text-xs font-bold text-gray-600 mb-1 block">ধরন</label><select value={editShopForm.type} onChange={e => setEditShopForm({...editShopForm, type: e.target.value as any})} className="w-full border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue"><option value="shop">রিটেইল দোকান</option><option value="depot">ডিস্ট্রিবিউশন ডিপো</option></select></div>
            </div>
            <div className="p-3 border-t bg-gray-50 flex gap-2">
              <button onClick={() => confirmDeleteShop(editShopForm.id, editShopForm.name)} disabled={isSaving} className="flex items-center justify-center gap-1 border border-red-200 text-red-600 bg-red-50 px-3 py-2.5 rounded-xl font-bold active:scale-95 transition">{isSaving ? <Loader2 size={14} className="animate-spin"/> : <Trash2 size={14}/>} ডিলিট</button>
              <button onClick={() => setIsEditShopModalOpen(false)} className="flex-1 bg-white border border-gray-300 text-gray-700 py-2.5 rounded-xl font-bold">বাতিল</button>
              <button onClick={handleEditShop} disabled={isSaving} className="flex-1 bg-da-depotBlue text-white py-2.5 rounded-xl font-bold shadow-md flex justify-center items-center gap-1">{isSaving ? <Loader2 size={18} className="animate-spin"/> : 'সেভ করুন'}</button>
            </div>
          </div>
        </div>
      )}

      {/* ================= মডাল: নতুন দোকান ================= */}
      {isAddShopModalOpen && (
        <div className="fixed inset-0 bg-black/60 z-[110] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-2xl w-full max-w-sm overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="bg-da-depotBlue p-3 flex justify-between items-center text-white">
              <h2 className="font-bold text-sm flex items-center gap-2"><Plus size={16}/> নতুন দোকান যোগ করুন</h2>
              <button onClick={() => setIsAddShopModalOpen(false)} className="p-1 bg-white/20 rounded-full"><X size={16}/></button>
            </div>
            <div className="p-4 flex flex-col gap-3 max-h-[60vh] overflow-y-auto">
              <div className="flex flex-col items-center mb-2">
                <div onClick={() => shopLogoInputRef.current?.click()} className="relative w-20 h-20 bg-gray-100 rounded-2xl border-2 border-dashed border-gray-400 flex items-center justify-center overflow-hidden group cursor-pointer hover:bg-gray-200 transition">
                  {isSaving ? <Loader2 size={24} className="text-gray-500 animate-spin" /> : newShopForm.logo_url ? <img src={newShopForm.logo_url} alt="Logo" className="w-full h-full object-cover" /> : <Store size={28} className="text-gray-400 group-hover:scale-110 transition" />}
                  {!isSaving && <div className="absolute bottom-0 inset-x-0 bg-black/50 py-1 flex justify-center text-white"><Camera size={12} /></div>}
                </div>
                <input type="file" ref={shopLogoInputRef} onChange={(e) => handleShopLogoUpload(e, false)} accept="image/*" className="hidden" />
                <p className="text-[11px] text-gray-500 font-bold mt-1">লোগো যুক্ত করুন</p>
              </div>
              <div><label className="text-xs font-bold text-gray-600 mb-1 block">দোকানের নাম <span className="text-red-500">*</span></label><input type="text" placeholder="যেমন: আমার দোকান" value={newShopForm.name} onChange={e => setNewShopForm({...newShopForm, name: e.target.value})} className="w-full border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" /></div>
              <div><label className="text-xs font-bold text-gray-600 mb-1 block">মালিকের নাম</label><input type="text" value={newShopForm.ownerName} onChange={e => setNewShopForm({...newShopForm, ownerName: e.target.value})} className="w-full border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" /></div>
              <div><label className="text-xs font-bold text-gray-600 mb-1 block">ঠিকানা</label><input type="text" value={newShopForm.address} onChange={e => setNewShopForm({...newShopForm, address: e.target.value})} className="w-full border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" /></div>
              <div><label className="text-xs font-bold text-gray-600 mb-1 block">ধরন</label><select value={newShopForm.type} onChange={e => setNewShopForm({...newShopForm, type: e.target.value as any})} className="w-full border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue"><option value="shop">রিটেইল দোকান</option><option value="depot">ডিস্ট্রিবিউশন ডিপো</option></select></div>
            </div>
            <div className="p-3 border-t bg-gray-50 flex gap-2">
              <button onClick={() => setIsAddShopModalOpen(false)} className="flex-1 bg-white border border-gray-300 text-gray-700 py-2.5 rounded-xl font-bold">বাতিল</button>
              <button onClick={handleAddNewShop} disabled={isSaving} className="flex-1 bg-da-depotBlue text-white py-2.5 rounded-xl font-bold shadow-md flex justify-center items-center gap-1">{isSaving ? <Loader2 size={18} className="animate-spin"/> : 'তৈরি করুন'}</button>
            </div>
          </div>
        </div>
      )}

      {/* ================= মডাল: মোড কাস্টমাইজেশন ================= */}
      {isCustomizeModalOpen && (
        <div className="fixed inset-0 bg-black/60 z-[100] flex justify-center items-end sm:items-center backdrop-blur-sm">
          <div className="bg-da-depotBg w-full h-[85dvh] sm:h-[80vh] sm:max-w-md lg:max-w-2xl sm:rounded-2xl rounded-t-2xl overflow-hidden flex flex-col shadow-2xl animate-in slide-in-from-bottom duration-300">
            <div className="bg-da-depotNavy p-3 flex justify-between items-center text-white shrink-0">
              <h2 className="font-bold text-base flex items-center gap-2"><Settings size={18}/> মোড কাস্টমাইজেশন</h2>
              <button onClick={() => setIsCustomizeModalOpen(false)} className="p-1 bg-white/20 rounded-full"><X size={18}/></button>
            </div>
            <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-3">
              {[{ key: 'khata', title: 'খাতা সমূহ' },{ key: 'business', title: 'আপনার ব্যবসার জন্য' },{ key: 'others', title: 'অন্যান্য ফিচার' }].map(section => (
                <div key={section.key} className="bg-white border border-gray-200 rounded-xl p-3 shadow-sm">
                  <h3 className="font-bold text-sm text-gray-800 mb-2 border-b pb-1">{section.title}</h3>
                  <div className="grid grid-cols-3 lg:grid-cols-5 gap-2">
                    <label className="flex flex-col items-center justify-center p-2 border rounded-lg cursor-pointer hover:bg-gray-50 transition"><input type="checkbox" checked={tempConfig[section.key]?.shop || false} onChange={() => handleConfigToggle(section.key, 'shop')} className="w-4 h-4 mb-1 accent-da-depotBlue" /><span className="text-[11px] font-bold text-gray-600">দোকান</span></label>
                    <label className="flex flex-col items-center justify-center p-2 border rounded-lg cursor-pointer hover:bg-gray-50 transition"><input type="checkbox" checked={tempConfig[section.key]?.depot || false} onChange={() => handleConfigToggle(section.key, 'depot')} className="w-4 h-4 mb-1 accent-da-depotBlue" /><span className="text-[11px] font-bold text-gray-600">ডিপো</span></label>
                  </div>
                </div>
              ))}
            </div>
            <div className="p-3 bg-white border-t border-gray-200 shrink-0 flex gap-2">
              <button onClick={() => setIsCustomizeModalOpen(false)} className="flex-1 bg-gray-200 text-gray-700 py-2.5 rounded-xl font-bold">বাতিল</button>
              <button onClick={saveCustomization} className="flex-1 bg-da-depotBlue text-white py-2.5 rounded-xl font-bold shadow-md flex items-center justify-center gap-1"><Check size={18}/> সেভ করুন</button>
            </div>
          </div>
        </div>
      )}

      {/* ভাষা বাছাই — নেভিগেশন/মেনুর লেবেল বদলায়, পছন্দ স্থায়ী */}
      {isLanguageModalOpen && (
        <Modal title="ভাষা বাছুন / Choose Language" onClose={() => setIsLanguageModalOpen(false)}>
          <div className="flex flex-col gap-2">
            {([['bn', 'বাংলা'], ['en', 'English']] as const).map(([code, label]) => (
              <button
                key={code}
                onClick={() => { setLanguage(code); setIsLanguageModalOpen(false); showToast(code === 'bn' ? 'ভাষা: বাংলা' : 'Language: English'); }}
                className={`w-full flex items-center justify-between p-3.5 rounded-xl border-2 font-bold text-sm bg-white ${language === code ? 'border-da-depotBlue text-da-depotBlue' : 'border-da-cardBorder text-da-textDark'}`}
              >
                {label}
                {language === code && <Check size={18} />}
              </button>
            ))}
            <InfoTip text="নেভিগেশন ও মেনুর লেবেল বদলাবে; হিসাবের লেখা বাংলাতেই থাকবে।" />
          </div>
        </Modal>
      )}

      {/* শেয়ার/কপি ব্যর্থ হলে ম্যানুয়াল কপির লিংক */}
      {shareFallbackUrl && (
        <Modal title="অ্যাপটি শেয়ার করুন" onClose={() => setShareFallbackUrl('')}>
          <div className="flex flex-col gap-3">
            <InfoTip text="নিচের লিংকটি কপি করে পাঠান, অথবা শেয়ার বোতামে চাপ দিন:" />
            <input
              readOnly
              autoFocus
              value={shareFallbackUrl}
              onFocus={(e) => e.currentTarget.select()}
              onClick={(e) => e.currentTarget.select()}
              className="w-full border border-da-cardBorder rounded-lg p-2.5 text-sm bg-da-depotBg outline-none"
            />
            <button
              onClick={handleCopyShareLink}
              className="w-full bg-da-depotNavy text-white py-3 rounded-xl font-bold active:scale-95 transition"
            >
              লিংক কপি করুন
            </button>
            <button
              onClick={handleNativeShare}
              className="w-full bg-white border border-da-cardBorder text-da-depotNavy py-3 rounded-xl font-bold active:scale-95 transition"
            >
              শেয়ার করুন
            </button>
          </div>
        </Modal>
      )}

      {/* রেট — ভুয়া স্টোর লিংক নয়: তারা দিয়ে মতামত, চাইলে WhatsApp-এ পাঠানো */}
      {isRateModalOpen && (
        <Modal title="এই অ্যাপ রেট করুন" onClose={() => setIsRateModalOpen(false)}>
          <div className="flex flex-col items-center gap-3 text-center">
            <p className="text-sm text-da-textMuted">আকন্দ হিসাবপাতি আপনার কেমন লাগছে?</p>
            <div className="flex gap-1">
              {[1, 2, 3, 4, 5].map(star => (
                <button key={star} onClick={() => handleRate(star)} aria-label={`${star} তারা`} className="p-1 active:scale-90 transition">
                  <Star size={34} className={star <= rating ? 'text-amber-500 fill-amber-500' : 'text-gray-300'} />
                </button>
              ))}
            </div>
            {rating > 0 && <p className="text-sm font-bold text-da-textDark">আপনার রেটিং: {toBangla(rating)} তারা — ধন্যবাদ!</p>}
            <a
              href={`https://wa.me/8801752005057?text=${encodeURIComponent(`আসসালামু আলাইকুম, আকন্দ হিসাবপাতি অ্যাপে আমার রেটিং ${rating || '-'} তারা। আমার মতামত: `)}`}
              target="_blank" rel="noopener noreferrer"
              className="w-full bg-[#25D366] text-white py-3 rounded-xl font-bold flex justify-center items-center gap-2 active:scale-95 transition"
            >
              হোয়াটসঅ্যাপে মতামত পাঠান
            </a>
            <button onClick={handleShareApp} className="w-full bg-da-depotNavy text-white py-3 rounded-xl font-bold active:scale-95 transition">
              অ্যাপটি শেয়ার করুন
            </button>
          </div>
        </Modal>
      )}

      {/* ================= মডাল: লগ আউট কনফার্মেশন ================= */}
      {isLogoutModalOpen && (
        <div className="fixed inset-0 bg-black/50 z-[100] flex items-center justify-center p-4 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white w-full max-w-xs rounded-2xl overflow-hidden flex flex-col shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="p-5 flex flex-col items-center text-center">
              <div className="w-14 h-14 bg-red-100 rounded-full flex items-center justify-center text-red-600 mb-3"><AlertTriangle size={28} /></div>
              <h2 className="font-bold text-lg text-gray-800">লগ আউট করবেন?</h2>
              <p className="text-xs text-gray-600 mt-1">আপনি কি নিশ্চিতভাবে লগ আউট করতে চান?</p>
            </div>
            <div className="p-3 border-t bg-gray-50 flex gap-2">
              <button onClick={() => setIsLogoutModalOpen(false)} className="flex-1 bg-white border border-gray-300 text-gray-700 py-2.5 rounded-xl font-bold shadow-sm">বাতিল</button>
              <button onClick={signOut} className="flex-1 bg-red-500 text-white py-2.5 rounded-xl font-bold shadow-md">হ্যাঁ, লগ আউট</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// 🌟 অ্যাক্টিভ কার্ড কম্পোনেন্ট
function ActiveCard({ business, isActive, onManage }: { business: any, isActive?: boolean, onManage: () => void }) {
  return (
    <div className="w-full relative overflow-hidden rounded-2xl bg-gradient-to-br from-da-depotBlue to-da-depotNavy p-3.5 shadow-lg text-white">
      <div className="absolute top-0 right-0 w-32 h-32 bg-white/10 rounded-full blur-2xl -mr-10 -mt-10"></div>
      <div className="absolute bottom-0 left-0 w-24 h-24 bg-black/10 rounded-full blur-xl -ml-10 -mb-10"></div>
      
      <div className="flex justify-between items-center relative z-10">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 bg-white/20 rounded-xl flex items-center justify-center border border-white/30 backdrop-blur-md shrink-0 shadow-inner">
            {business.logo_url ? <img src={business.logo_url} className="w-full h-full object-cover rounded-xl" /> : <Store size={24} className="text-white" />}
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-bold text-blue-100 uppercase tracking-wider">
              {isActive
                ? (business.type === 'shop' ? '✓ অ্যাক্টিভ দোকান' : business.type === 'depot' ? '✓ অ্যাক্টিভ ডিপো' : '✓ অ্যাক্টিভ ব্যবসা')
                : (business.type === 'shop' ? 'দোকান' : business.type === 'depot' ? 'ডিপো' : 'ব্যবসা')}
            </p>
            <h2 className="text-base font-black truncate">{cleanBusinessName(business.name)}</h2>
            <span className="text-[11px] bg-white/20 px-2 py-0.5 rounded-md font-bold inline-block mt-0.5">
              {business.type === 'shop' ? 'রিটেইল দোকান' : business.type === 'depot' ? 'ডিস্ট্রিবিউশন ডিপো' : 'সাধারণ'}
            </span>
          </div>
        </div>
        <button onClick={onManage} className="bg-white text-da-depotBlue px-3.5 py-1.5 rounded-xl text-xs font-bold shadow-sm active:scale-95 transition shrink-0">
          ম্যানেজ
        </button>
      </div>
    </div>
  );
}

function SectionTitle({ title }: { title: string }) {
  return <h3 className="text-[11px] font-bold text-gray-500 mb-1 px-2 uppercase tracking-wider mt-1.5 shrink-0">{title}</h3>;
}

function MenuItem({ icon: Icon, color, bg, label, value, onClick }: { icon: any, color: string, bg: string, label: string, value?: string, onClick: () => void }) {
  return (
    <button onClick={onClick} className="w-full flex items-center justify-between p-3 border-b border-gray-100 hover:bg-gray-50 transition last:border-0 text-left shrink-0">
      <div className="flex items-center gap-3"><div className={`w-8 h-8 rounded-full ${bg} ${color} flex items-center justify-center shrink-0`}><Icon size={16} /></div><span className="text-sm font-bold text-gray-700">{label}</span></div>
      <div className="flex items-center gap-1 shrink-0">{value && <span className="text-[11px] font-bold text-gray-400">{value}</span>}<ChevronRight size={16} className="text-gray-400" /></div>
    </button>
  );
}