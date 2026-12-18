import { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { Building2, Mail, Lock, User, Loader2, Phone } from 'lucide-react';
import { showAppToast } from '../components/PremiumToast';

// ধাপ ৪ (Minor 14): সব জায়গায় একই পাসওয়ার্ড নিয়ম — কমপক্ষে ৮ অক্ষর।
export const MIN_PASSWORD_LENGTH = 8;

// Supabase-এর কাঁচা ইংরেজি এরর বাংলায় বোঝানো (M-24)।
function banglaAuthError(error: any): string {
  const msg = String(error?.message || error || '');
  const lower = msg.toLowerCase();
  if (lower.includes('invalid login credentials')) return 'ইমেইল বা পাসওয়ার্ড ভুল। আবার চেষ্টা করুন।';
  if (lower.includes('email not confirmed')) return 'ইমেইল কনফার্ম করা হয়নি। আপনার ইমেইলে পাঠানো কনফার্মেশন লিংকে ক্লিক করুন।';
  if (lower.includes('already registered') || lower.includes('already exists')) return 'এই ইমেইলে আগেই অ্যাকাউন্ট আছে। লগইন করুন, পাসওয়ার্ড মনে না থাকলে "পাসওয়ার্ড ভুলে গেছেন" ব্যবহার করুন।';
  if (lower.includes('password should be at least') || lower.includes('weak password')) return `পাসওয়ার্ড কমপক্ষে ${MIN_PASSWORD_LENGTH} অক্ষরের হতে হবে।`;
  if (lower.includes('session') && (lower.includes('missing') || lower.includes('expired') || lower.includes('invalid') || lower.includes('not found'))) {
    return 'রিসেট লিংকটির মেয়াদ শেষ হয়ে গেছে বা লিংকটি আগেই ব্যবহার হয়েছে। নিচে থেকে নতুন রিসেট লিংক চান।';
  }
  if (lower.includes('rate limit') || lower.includes('too many')) return 'অনেকবার চেষ্টা হয়েছে। কিছুক্ষণ অপেক্ষা করে আবার চেষ্টা করুন।';
  if (lower.includes('invalid email') || lower.includes('unable to validate email')) return 'সঠিক ইমেইল দিন।';
  if (lower.includes('network') || lower.includes('fetch')) return 'ইন্টারনেট সংযোগে সমস্যা। সংযোগ চেক করে আবার চেষ্টা করুন।';
  return msg || 'কিছু একটা সমস্যা হয়েছে। আবার চেষ্টা করুন।';
}

export default function AuthPage() {
  const { isPasswordRecovery, clearPasswordRecovery, authLinkError, clearAuthLinkError } = useAuth();
  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>('login');
  const isLogin = mode === 'login';
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // ফর্ম স্টেট
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');


  const showToast = showAppToast; // ধাপ ৫: global toast একটাই

  // ধাপ ৪ (M-25): একই ট্যাবে forgot মোডে থাকা অবস্থায় রিসেট লিংক খুললেও
  // recovery ফর্ম ঠিকমতো আসবে — মোড forgot থেকে সরিয়ে পাসওয়ার্ডের ঘর দেখানো।
  useEffect(() => {
    if (isPasswordRecovery) {
      setMode('login');
      setErrorMsg('');
      setPassword('');
      setConfirmPassword('');
    }
  }, [isPasswordRecovery]);

  // recovery থেকে বের হওয়ার পথ (M-24): আটকে থাকা নয় — লগইন অথবা
  // নতুন লিংক চাওয়া। recovery সেশন দিয়ে অ্যাপে ঢুকে যাওয়া ঠেকাতে
  // বের হওয়ার সময় সাইন-আউট করা হয়।
  const exitRecovery = async (nextMode: 'login' | 'forgot') => {
    clearPasswordRecovery();
    clearAuthLinkError();
    setErrorMsg('');
    setPassword('');
    setConfirmPassword('');
    window.history.replaceState(null, '', window.location.pathname);
    try { await supabase.auth.signOut(); } catch { /* ignore */ }
    setMode(nextMode);
  };

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setErrorMsg('');
    const cleanEmail = email.trim();

    try {
      if (isPasswordRecovery) {
        // ইমেইলের রিসেট লিংক থেকে এসেছে — নতুন পাসওয়ার্ড সেট করা
        if (password.length < MIN_PASSWORD_LENGTH) throw new Error(`পাসওয়ার্ড কমপক্ষে ${MIN_PASSWORD_LENGTH} অক্ষরের হতে হবে`);
        if (password !== confirmPassword) throw new Error('পাসওয়ার্ড দুইটি মিলছে না!');
        const { error } = await supabase.auth.updateUser({ password });
        if (error) throw error;
        await supabase.auth.signOut();
        clearPasswordRecovery();
        window.history.replaceState(null, '', window.location.pathname);
        setMode('login');
        setPassword('');
        setConfirmPassword('');
        showToast('নতুন পাসওয়ার্ড সেট হয়েছে! এখন নতুন পাসওয়ার্ড দিয়ে লগইন করুন।', 'success');
      } else if (mode === 'forgot') {
        if (!cleanEmail) throw new Error('ইমেইল দিন');
        const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
          redirectTo: window.location.origin + window.location.pathname,
        });
        if (error) throw error;
        showToast('এই ইমেইলে অ্যাকাউন্ট থাকলে রিসেট লিংক পাঠানো হয়েছে। ইমেইল চেক করুন।', 'success');
        setMode('login');
      } else if (isLogin) {
        const { error } = await supabase.auth.signInWithPassword({ email: cleanEmail, password });
        if (error) throw error;
        // লগইন সফল হলে App.tsx অটোমেটিক ড্যাশবোর্ড বা পেন্ডিং স্ক্রিনে পাঠাবে
      } else {
        if (!name.trim()) throw new Error('নাম আবশ্যক');
        if (!phone.trim()) throw new Error('মোবাইল নম্বর আবশ্যক');
        if (password.length < MIN_PASSWORD_LENGTH) throw new Error(`পাসওয়ার্ড কমপক্ষে ${MIN_PASSWORD_LENGTH} অক্ষরের হতে হবে`);
        if (password !== confirmPassword) throw new Error('পাসওয়ার্ড দুইটি মিলছে না!');

        // রেজিস্ট্রেশন
        const { data, error } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            data: { name: name.trim(), phone: phone.trim() }
          }
        });
        if (error) throw error;

        // ধাপ ৪ (Minor 14): আগে থেকে থাকা ইমেইলে Supabase ভুয়া সাফল্য
        // ফেরত দেয় (user থাকে, identities খালি) — তখন "অনুমোদনের
        // অপেক্ষায়" ভুয়া বার্তা নয়, আসল অবস্থা জানানো হয়।
        const identities = (data.user as any)?.identities;
        if (data.user && Array.isArray(identities) && identities.length === 0) {
          setErrorMsg('এই ইমেইলে আগেই অ্যাকাউন্ট আছে। লগইন করুন, পাসওয়ার্ড মনে না থাকলে "পাসওয়ার্ড ভুলে গেছেন" ব্যবহার করুন।');
          setMode('login');
          setPassword('');
          setConfirmPassword('');
          return;
        }

        if (data.session) {
          // ইমেইল কনফার্মেশন বন্ধ থাকলে সরাসরি সেশন আসে; অ্যাকাউন্ট
          // এখন অ্যাডমিনের অনুমোদনের অপেক্ষায় (pending গেট দেখাবে)।
          showToast('রেজিস্ট্রেশন সফল হয়েছে! অ্যাডমিনের অনুমোদনের অপেক্ষায় আছে।', 'success');
        } else {
          // কনফার্মেশন চালু: আগে ইমেইলের লিংকে কনফার্ম, তারপর অনুমোদন।
          showToast('রেজিস্ট্রেশন হয়েছে! আপনার ইমেইলে কনফার্মেশন লিংক পাঠানো হয়েছে — লিংকে ক্লিক করে কনফার্ম করুন, তারপর অ্যাডমিনের অনুমোদনের অপেক্ষা করুন।', 'success');
        }

        // ২.৫ সেকেন্ড পর লগইন স্ক্রিনে ফিরে যাবে
        setTimeout(() => {
          setMode('login');
          setPassword('');
          setConfirmPassword('');
        }, 2500);
      }
    } catch (error: any) {
      setErrorMsg(banglaAuthError(error));
    } finally {
      setIsLoading(false);
    }
  };

  const subtitle = isPasswordRecovery
    ? 'নতুন পাসওয়ার্ড সেট করুন'
    : mode === 'forgot'
      ? 'পাসওয়ার্ড রিসেট করুন'
      : isLogin ? 'আপনার অ্যাকাউন্টে লগইন করুন' : 'নতুন অ্যাকাউন্ট তৈরি করুন';

  const submitLabel = isPasswordRecovery
    ? 'নতুন পাসওয়ার্ড সেট করুন'
    : mode === 'forgot'
      ? 'রিসেট লিংক পাঠান'
      : isLogin ? 'লগইন করুন' : 'রেজিস্টার করুন';

  return (
    <div className="min-h-[100dvh] bg-gradient-to-br from-da-depotBlue via-da-depotNavy to-da-depotNavy flex items-center justify-center p-4 relative overflow-x-hidden overflow-y-auto font-serif">

      {/* ✅ প্রিমিয়াম টোস্ট কম্পোনেন্ট */}

      <div className="absolute top-0 left-0 w-full h-full overflow-hidden pointer-events-none">
        <div className="absolute -top-20 -left-20 w-64 h-64 bg-da-greenBright/20 rounded-full blur-3xl"></div>
        <div className="absolute bottom-0 -right-20 w-80 h-80 bg-da-depotBlue/20 rounded-full blur-3xl"></div>
      </div>

      <div className="w-full max-w-sm lg:max-w-md bg-white/95 backdrop-blur-xl p-6 rounded-[24px] shadow-2xl border border-white/40 z-10 my-4">

        <div className="flex flex-col items-center mb-6">
          <div className="w-16 h-16 bg-gradient-to-br from-da-depotBlue to-da-depotBlue text-white rounded-2xl flex items-center justify-center mb-3 shadow-lg">
            <Building2 size={32} />
          </div>
          <h1 className="text-2xl font-black text-da-textDark">আকন্দ হিসাবপাতি</h1>
          <p className="text-sm text-gray-500 mt-1 font-medium">
            {subtitle}
          </p>
        </div>

        {/* ধাপ ৪ (M-24): মেয়াদোত্তীর্ণ/ভুল লিংকের স্পষ্ট বার্তা + বের হওয়ার পথ */}
        {authLinkError && !isPasswordRecovery && (
          <div className="bg-amber-50 text-amber-800 text-xs font-bold p-3 rounded-lg mb-4 border border-amber-200 text-center">
            <p>{authLinkError}</p>
            <div className="flex gap-2 mt-2.5">
              <button type="button" onClick={() => { clearAuthLinkError(); setMode('forgot'); setErrorMsg(''); }} className="flex-1 bg-da-depotBlue text-white py-2 rounded-lg font-bold active:scale-95 transition">নতুন রিসেট লিংক চান</button>
              <button type="button" onClick={() => { clearAuthLinkError(); setMode('login'); setErrorMsg(''); }} className="flex-1 bg-white border border-amber-300 text-amber-800 py-2 rounded-lg font-bold active:scale-95 transition">লগইনে যান</button>
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="bg-red-50 text-red-500 text-xs font-bold p-3 rounded-lg mb-4 border border-red-200 text-center">
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleAuth} className="flex flex-col gap-3">
          {!isLogin && !isPasswordRecovery && mode === 'register' && (
            <>
              <div className="relative">
                <User className="absolute left-3 top-3.5 text-gray-400" size={18} />
                <input type="text" placeholder="আপনার নাম" value={name} onChange={e => setName(e.target.value)} required className="w-full pl-10 pr-3 py-3 bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-da-depotBlue focus:bg-white transition text-sm font-medium" />
              </div>
              <div className="relative">
                <Phone className="absolute left-3 top-3.5 text-gray-400" size={18} />
                <input type="tel" placeholder="মোবাইল নম্বর" value={phone} onChange={e => setPhone(e.target.value)} required className="w-full pl-10 pr-3 py-3 bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-da-depotBlue focus:bg-white transition text-sm font-medium" />
              </div>
            </>
          )}

          {!isPasswordRecovery && (
            <div className="relative">
              <Mail className="absolute left-3 top-3.5 text-gray-400" size={18} />
              <input type="email" placeholder="ইমেইল" value={email} onChange={e => setEmail(e.target.value)} required className="w-full pl-10 pr-3 py-3 bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-da-depotBlue focus:bg-white transition text-sm font-medium" />
            </div>
          )}

          {(isPasswordRecovery || mode !== 'forgot') && (
            <div className="relative">
              <Lock className="absolute left-3 top-3.5 text-gray-400" size={18} />
              <input type="password" placeholder={isPasswordRecovery ? `নতুন পাসওয়ার্ড (কমপক্ষে ${MIN_PASSWORD_LENGTH} অক্ষর)` : mode === 'register' ? `পাসওয়ার্ড (কমপক্ষে ${MIN_PASSWORD_LENGTH} অক্ষর)` : 'পাসওয়ার্ড'} value={password} onChange={e => setPassword(e.target.value)} required className="w-full pl-10 pr-3 py-3 bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-da-depotBlue focus:bg-white transition text-sm font-medium" />
            </div>
          )}

          {(mode === 'register' || isPasswordRecovery) && (
            <div className="relative">
              <Lock className="absolute left-3 top-3.5 text-gray-400" size={18} />
              <input type="password" placeholder="পাসওয়ার্ড নিশ্চিত করুন" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} required className="w-full pl-10 pr-3 py-3 bg-gray-50 border border-gray-200 rounded-xl outline-none focus:border-da-depotBlue focus:bg-white transition text-sm font-medium" />
            </div>
          )}

          {isLogin && !isPasswordRecovery && (
            <button type="button" onClick={() => { setMode('forgot'); setErrorMsg(''); }} className="self-end text-xs text-da-depotBlue font-bold hover:underline -mt-1">
              পাসওয়ার্ড ভুলে গেছেন?
            </button>
          )}

          <button type="submit" disabled={isLoading} className="w-full bg-da-depotBlue hover:bg-da-depotBlue text-white py-3.5 rounded-xl font-bold shadow-md flex justify-center items-center gap-2 mt-2 transition active:scale-95">
            {isLoading ? <Loader2 className="animate-spin" size={20} /> : submitLabel}
          </button>
        </form>

        {isPasswordRecovery ? (
          <div className="flex flex-col gap-2 mt-5">
            <button onClick={() => exitRecovery('forgot')} className="w-full text-center text-sm text-da-depotBlue font-bold hover:underline">
              লিংক কাজ করছে না? নতুন রিসেট লিংক চান
            </button>
            <button onClick={() => exitRecovery('login')} className="w-full text-center text-sm text-gray-500 font-bold hover:underline">
              লগইনে ফিরে যান
            </button>
          </div>
        ) : (
          <button onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setErrorMsg(''); }} className="w-full text-center text-sm text-da-depotBlue font-bold mt-5 hover:underline">
            {mode === 'login' ? 'নতুন অ্যাকাউন্ট খুলুন' : mode === 'forgot' ? 'লগইনে ফিরে যান' : 'আগে থেকেই অ্যাকাউন্ট আছে? লগইন করুন'}
          </button>
        )}
      </div>
    </div>
  );
}
