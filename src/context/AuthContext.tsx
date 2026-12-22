import { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from 'react';
import { supabase } from '../lib/supabase';
import { auditReal } from '../lib/access';

interface Business {
  id: string;
  name: string;
  type: 'shop' | 'depot' | 'general';
  owner_id?: string;
  owner_name?: string;
  address?: string;
  logo_url?: string;
}

// ধাপ ৪: ইউজারের ব্যবসার সাথে সম্পর্ক —
//  owner: নিজের ব্যবসা আছে; staff: staff_members দিয়ে মালিকের ব্যবসায় যুক্ত;
//  staff_unlinked: স্টাফ হিসেবে যুক্ত/প্রোফাইলে ব্যবসা আছে কিন্তু ব্যবসা লোড হয়নি
//  (নতুন দোকান বানানোর স্ক্রিনে পাঠানো যাবে না); none: একেবারে নতুন ইউজার।
export type AccessKind = 'owner' | 'staff' | 'staff_unlinked' | 'none';

interface AuthContextType {
  user: any | null;
  userStatus: string | null;
  businesses: Business[];
  activeBusiness: Business | null;
  business: Business | null;
  isLoading: boolean;
  isPasswordRecovery: boolean;
  clearPasswordRecovery: () => void;
  // ধাপ ৪ (M-24): মেয়াদোত্তীর্ণ/ভুল লিংকের error hash থেকে পড়া বাংলা বার্তা
  authLinkError: string | null;
  clearAuthLinkError: () => void;
  // ধাপ ৪ (Minor 15): প্রোফাইল/ব্যবসা লোডে এরর হলে আবার চেষ্টার পথ
  profileLoadError: boolean;
  accessKind: AccessKind;
  ownedBusinessIds: string[];
  staffRole: string | null;
  // SQL ১৭: সক্রিয় ব্যবসায় নিজের staff row (PARTNER/OFFICER যোগসূত্রসহ)
  staffMember: any | null;
  isOwnerOfActiveBusiness: boolean;
  canAccessAppAccess: boolean;
  refreshBusinesses: () => Promise<void>;
  refreshBusiness: () => Promise<void>;
  refreshAuth: () => Promise<void>;
  switchBusiness: (id: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

// URL hash থেকে auth error / recovery তথ্য পড়া। Supabase মেয়াদোত্তীর্ণ
// লিংকে #error=access_denied&error_code=otp_expired&error_description=...
// পাঠায় — আগে কেউ এটা পড়ত না, ইউজার নীরবে লগইন পেজে পড়ত (M-24)।
function parseAuthHash(): { error: string | null; recovery: boolean } {
  if (typeof window === 'undefined') return { error: null, recovery: false };
  const hash = window.location.hash.replace(/^#/, '');
  if (!hash) return { error: null, recovery: false };
  const params = new URLSearchParams(hash);
  const errorCode = params.get('error_code') || '';
  const error = params.get('error') || '';
  const description = params.get('error_description') || '';
  if (error || errorCode) {
    const text = `${errorCode} ${error} ${description}`.toLowerCase();
    const message = text.includes('expired') || text.includes('otp')
      ? 'এই লিংকটির মেয়াদ শেষ হয়ে গেছে। নিচে থেকে নতুন রিসেট লিংক চান।'
      : 'লিংকটি কাজ করেনি — হয়তো আগেই ব্যবহার হয়েছে বা ভুল লিংক। নিচে থেকে নতুন রিসেট লিংক চান।';
    return { error: message, recovery: false };
  }
  return { error: null, recovery: params.get('type') === 'recovery' };
}

const ACTIVE_STAFF_STATUSES = ['active', 'approved', ''];

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<any | null>(null);
  const [userStatus, setUserStatus] = useState<string | null>(null);
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [activeBusiness, setActiveBusiness] = useState<Business | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [profileLoadError, setProfileLoadError] = useState(false);
  const [accessKind, setAccessKind] = useState<AccessKind>('none');
  const [ownedBusinessIds, setOwnedBusinessIds] = useState<string[]>([]);
  const [staffRole, setStaffRole] = useState<string | null>(null);
  const [staffMember, setStaffMember] = useState<any | null>(null);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(() => parseAuthHash().recovery);
  const [authLinkError, setAuthLinkError] = useState<string | null>(() => parseAuthHash().error);

  const fetchData = useCallback(async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();

      if (!session?.user) {
        setUser(null);
        setUserStatus(null);
        setBusinesses([]);
        setActiveBusiness(null);
        setOwnedBusinessIds([]);
        setStaffRole(null);
        setStaffMember(null);
        setAccessKind('none');
        setProfileLoadError(false);
        setIsLoading(false);
        return;
      }

      setUser(session.user);
      const email = (session.user.email || '').trim().toLowerCase();

      // প্রোফাইল: maybeSingle — row না থাকা আর query এরর আলাদা করা যায়।
      // এরর হলে আগের স্ট্যাটাস মুছে 'pending' ধরা হয় না (Minor 15):
      // অনুমোদিত ইউজার নেট এররে pending স্ক্রিনে আটকাবে না, বরং
      // profileLoadError স্ক্রিনে আবার-চেষ্টা বোতাম পাবে।
      const { data: profile, error: profileError } = await supabase
        .from('profiles')
        .select('business_id, status')
        .eq('id', session.user.id)
        .maybeSingle();

      // নিজের ব্যবসা (মালিক)
      const { data: ownedBiz, error: ownedError } = await supabase
        .from('businesses')
        .select('*')
        .eq('owner_id', session.user.id)
        .order('created_at', { ascending: true });

      // ধাপ ৪ (M-27): staff_members যোগসূত্রে মালিকের ব্যবসা।
      // user_id কলাম থাকলে তা দিয়েও, না থাকলে শুধু ইমেইল দিয়ে খোঁজা হয়
      // (কলামটি 2026-12-18-04 SQL-এ যোগের প্রস্তাব আছে)।
      let staffRows: any[] = [];
      let staffQueryError = false;
      // safe delete করা স্টাফের অ্যাক্সেস বন্ধ — deleted_at থাকলে
      // ওই row ধরা হয় না (কলাম না থাকলে পুরনো select-এ fallback)।
      // SQL ১৭-এর কলাম (partner_id/officer_id/permissions) থাকলে পড়া হয়;
      // না থাকলে ধাপে ধাপে পুরনো select — লগইন কখনো আটকায় না।
      const staffCols = [
        'id, business_id, role, status, email, user_id, deleted_at, partner_id, officer_id, permissions, name, phone',
        'id, business_id, role, status, email, user_id, deleted_at, name, phone',
        'business_id, role, status, email, user_id, deleted_at',
        'business_id, role, status, email, user_id',
      ];
      let staffByUser: any = null;
      for (const cols of staffCols) {
        staffByUser = await supabase.from('staff_members').select(cols).eq('user_id', session.user.id);
        if (!staffByUser.error) break;
        if (!/column|schema cache|does not exist/i.test(String(staffByUser.error.message || ''))) break;
      }
      if (!staffByUser.error && staffByUser.data) staffRows = staffByUser.data;
      if (email) {
        // ইমেইল-মিল case-insensitive (পুরনো row-তে বড় হাতের অক্ষর থাকতে পারে)
        const escaped = email.replace(/[%_\\]/g, '\\$&');
        let staffByEmail: any = null;
        for (const cols of staffCols) {
          staffByEmail = await supabase.from('staff_members').select(cols).ilike('email', escaped);
          if (!staffByEmail.error) break;
          if (!/column|schema cache|does not exist/i.test(String(staffByEmail.error.message || ''))) break;
        }
        if (!staffByEmail.error && staffByEmail.data) {
          for (const row of staffByEmail.data) {
            if (!staffRows.some(r => (r.id && row.id && r.id === row.id)
              || (r.business_id === row.business_id && String(r.role||'').toUpperCase() === String(row.role||'').toUpperCase()
                && String(r.email||'').toLowerCase() === String(row.email||'').toLowerCase()))) staffRows.push(row);
          }
        } else if (staffRows.length === 0) {
          staffQueryError = true;
        }
      }
      const activeStaffRows = staffRows.filter(
        r => r.business_id && !r.deleted_at && ACTIVE_STAFF_STATUSES.includes(String(r.status || '').trim().toLowerCase())
      );
      const staffBusinessIds = [...new Set(activeStaffRows.map(r => r.business_id as string))];

      let staffBiz: Business[] = [];
      if (staffBusinessIds.length > 0) {
        const { data, error } = await supabase
          .from('businesses')
          .select('*')
          .in('id', staffBusinessIds)
          .order('created_at', { ascending: true });
        if (!error && data) staffBiz = data;
      }

      // safe delete করা ব্যবসা তালিকায় নয় (রিসাইকেল বিন থেকে ফেরানো যাবে)।
      const owned = ((ownedBiz || []) as Business[]).filter((b: any) => !b.deleted_at);
      staffBiz = staffBiz.filter((b: any) => !b.deleted_at);
      const merged: Business[] = [];
      for (const b of [...owned, ...staffBiz]) {
        if (!merged.some(x => x.id === b.id)) merged.push(b);
      }
      setBusinesses(merged);
      setOwnedBusinessIds(owned.map(b => b.id));

      const loadFailed = Boolean(profileError || ownedError || staffQueryError);
      setProfileLoadError(loadFailed && merged.length === 0 && !profile);

      // স্ট্যাটাস: মালিকের নিজের ব্যবসা থাকলে তিনি মালিকই — প্রোফাইলের
      // status pending/খালি হলেও আটকাবেন না (মালিক কখনো লক হবে না);
      // তবে rejected/blocked হলে গেট কার্যকর থাকবে।
      const rawStatus = String(profile?.status || '').trim().toLowerCase();
      let status: string;
      if (rawStatus === 'rejected' || rawStatus === 'blocked') status = rawStatus;
      else if (owned.length > 0 || staffBiz.length > 0) status = 'approved';
      else if (profileError) status = 'unknown';
      else status = rawStatus || 'pending';
      setUserStatus(status);

      // সক্রিয় ব্যবসা: প্রোফাইলের পছন্দ (মালিকের হোক বা স্টাফ-যুক্ত),
      // না মিললে প্রথম ব্যবসা। স্টাফের প্রোফাইল ব্যবসা মালিকের তালিকায়
      // না থাকায় আগের কোড তা মুছে নিজের দোকান বানাতে পাঠাত (M-27)।
      let active: Business | null = null;
      // মালিক-প্রথম নিয়ম: নিজের ব্যবসা থাকলে তিনি মালিকই — কোনো
      // staff রেকর্ড (পার্টনার/অফিসার) থাকলেও পোর্টালে যাবেন না,
      // সক্রিয় ব্যবসাও নিজের ব্যবসাগুলোর মধ্য থেকেই হবে।
      if (owned.length > 0) {
        active = owned.find(b => b.id === profile?.business_id) || owned[0];
      } else {
        if (profile?.business_id) active = merged.find(b => b.id === profile.business_id) || null;
        if (!active && merged.length > 0) active = merged[0];
      }
      setActiveBusiness(active);
      if (active && profile && profile.business_id !== active.id) {
        await supabase.from('profiles').update({ business_id: active.id }).eq('id', session.user.id);
      }

      // ভূমিকা: মালিক হলে OWNER-ই। নইলে সক্রিয় ব্যবসার রেকর্ডগুলোর
      // মধ্যে যুক্ত (partner_id/officer_id আছে) ও নিজের user_id-মেলা
      // রেকর্ড আগে — পুরনো অযুক্ত রেকর্ড ভূমিকা দখল করবে না।
      const rankedStaffRows = [...activeStaffRows].sort((a, b) => {
        const score = (r: any) =>
          (active && r.business_id === active.id ? 8 : 0)
          + (r.partner_id || r.officer_id ? 4 : 0)
          + (r.user_id === session.user.id ? 2 : 0)
          + (['PARTNER', 'OFFICER'].includes(String(r.role || '').trim().toUpperCase()) ? 1 : 0);
        return score(b) - score(a);
      });
      const roleRow = owned.length > 0 ? null : (rankedStaffRows[0] || null);
      setStaffRole(owned.length > 0 ? 'OWNER'
        : roleRow?.role ? String(roleRow.role).trim().toUpperCase() : null);
      setStaffMember(roleRow || null);
      // লগইন ইতিহাস (SQL ১৭): সেশনে একবার; টেবিল না থাকলে নীরবে বাদ।
      if (active && (roleRow || owned.length > 0)) {
        try {
          const key = `hisabpati-login-audit:${session.user.id}:${active.id}`;
          if (!sessionStorage.getItem(key)) {
            sessionStorage.setItem(key, '1');
            await auditReal({
              businessId: active.id, action: 'login',
              details: { actor_role: roleRow?.role ? String(roleRow.role).trim().toUpperCase() : 'OWNER' },
            });
          }
        } catch { /* ইতিহাস না লিখলেও লগইন চলবে */ }
      }

      if (owned.length > 0) setAccessKind('owner');
      else if (staffBiz.length > 0) setAccessKind('staff');
      else if (staffRows.length > 0 || profile?.business_id || loadFailed) setAccessKind('staff_unlinked');
      else setAccessKind('none');
    } catch (error) {
      console.error("Auth Error:", error);
      setProfileLoadError(true);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    // error hash থাকলে বার্তা দেখিয়ে hash পরিষ্কার করা — রিলোডে আবার
    // একই জালে ফিরবে না (M-24)।
    if (parseAuthHash().error) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    fetchData();
    const { data: authListener } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') {
        setAuthLinkError(null);
        setIsPasswordRecovery(true);
      }
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') fetchData();
    });
    // একই ট্যাবে রিসেট লিংক খুললে (hash বদল, রিলোড ছাড়া) ফর্ম ঠিক আসা (M-25)
    const onHashChange = () => {
      const parsed = parseAuthHash();
      if (parsed.error) {
        setAuthLinkError(parsed.error);
        setIsPasswordRecovery(false);
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      } else if (parsed.recovery) {
        setAuthLinkError(null);
        setIsPasswordRecovery(true);
        fetchData();
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => {
      authListener.subscription.unsubscribe();
      window.removeEventListener('hashchange', onHashChange);
    };
  }, [fetchData]);

  const switchBusiness = async (id: string) => {
    const target = businesses.find(b => b.id === id);
    if (!target || !user) return;
    setActiveBusiness(target);
    // স্টাফের রোল সক্রিয় ব্যবসা অনুযায়ী বদলায় — আবার লোড করে মেলানো হয়।
    await supabase.from('profiles').update({ business_id: id }).eq('id', user.id);
    await fetchData();
  };

  const refreshBusinesses = async () => {
    await fetchData();
  };

  const signOut = async () => {
    // ধাপ ১ (M-1): লগআউটে ডেমো মোড বন্ধ + লোকাল ক্যাশ পরিষ্কার, যাতে
    // পরের ইউজার আগের জনের ডেমো/ক্যাশ করা তথ্য না দেখে।
    localStorage.removeItem('currentScreen');
    localStorage.removeItem('appMode');
    localStorage.removeItem('selectedTransactionId');
    localStorage.setItem('isDemoMode', 'false');
    try {
      Object.keys(localStorage)
        .filter(k => k.startsWith('hishabpati:cache:'))
        .forEach(k => localStorage.removeItem(k));
    } catch { /* ignore */ }
    try {
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map(k => caches.delete(k)));
      }
    } catch { /* ignore */ }
    window.dispatchEvent(new Event('hisabpati:logout'));
    setIsPasswordRecovery(false);
    setAuthLinkError(null);
    await supabase.auth.signOut();
  };

  const isOwnerOfActiveBusiness = Boolean(
    activeBusiness && ownedBusinessIds.includes(activeBusiness.id)
  );
  // ধাপ ৪ (C-9): অ্যাপ অ্যাক্সেস শুধু ব্যবসার মালিক অথবা OWNER রোলের স্টাফ।
  const canAccessAppAccess = isOwnerOfActiveBusiness || staffRole === 'OWNER';

  return (
    <AuthContext.Provider value={{
      user, userStatus, businesses, activeBusiness, business: activeBusiness,
      isLoading, isPasswordRecovery, clearPasswordRecovery: () => setIsPasswordRecovery(false),
      authLinkError, clearAuthLinkError: () => setAuthLinkError(null),
      profileLoadError, accessKind, ownedBusinessIds, staffRole, staffMember,
      isOwnerOfActiveBusiness, canAccessAppAccess,
      refreshBusinesses, refreshBusiness: refreshBusinesses, refreshAuth: fetchData,
      switchBusiness, signOut
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) throw new Error('useAuth must be used within an AuthProvider');
  return context;
}
