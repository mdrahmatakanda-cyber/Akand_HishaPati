import { useState, useEffect, useMemo, useRef } from 'react';
import { 
  Search, X, Loader2, 
  User, Phone, MapPin, Mail, Briefcase, Hash,
  Clock, CheckCircle2, AlertTriangle,
  Image as ImageIcon, FileText, Edit3,
  Map, Table, Users, Shield, Trash2,
  ChevronDown, ChevronRight, CheckSquare, Square, UserPlus, ExternalLink, BadgeCheck, MessageCircle
} from 'lucide-react';
import { toBangla, toMoney, formatMoney, formatDate, friendlyErrorMessage, roleLabelBn, commissionTypeLabelBn, labelBn, normalizeWaNumber } from '../../lib/utils';
import { useAppContext } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';
import { demoOfficers, demoOfficerTxRows, demoDeleteOfficerTx } from '../../lib/demoData';
import { uploadImageToSupabase, uploadDocumentFiles, getUpstashFileUrl } from '../../lib/upload';
import { PersonPhotoField, DocumentFilesField, NidScanField } from '../../components/FormKit';
import { showAppToast } from '../../components/PremiumToast';
import { Pagination, usePagination } from '../../components/ListHelpers';
import { PageHeader, InfoTip } from '../../components/ui';
import PersonCardDocumentModal, { personIdNumber } from '../../components/PersonCardDocument';

interface Props {
  onBack: () => void;
  onNavigate: (screen: string) => void;
}

const featureList = [
  "Dashboard", "Companies", "Products", "Markets", "Shops / Customer",
  "Officer Team", "Sale", "Payment", "Damage", "Return",
  "Stock", "Purchase", "Suppliers", "Reports", "Transactions",
  "Expenses", "Business Finance", "Referral", "Subscription",
  "Support", "Profile"
];
const FEATURE_LABELS: Record<string, string> = {
  Dashboard: 'ড্যাশবোর্ড', Companies: 'কোম্পানি', Products: 'প্রোডাক্ট', Markets: 'মার্কেট',
  'Shops / Customer': 'দোকান / কাস্টমার', 'Officer Team': 'অফিসার টিম', Sale: 'বিক্রি',
  Payment: 'পেমেন্ট', Damage: 'ড্যামেজ', Return: 'রিটার্ন', Stock: 'স্টক', Purchase: 'ক্রয়',
  Suppliers: 'সাপ্লায়ার', Reports: 'রিপোর্ট', Transactions: 'লেনদেন', Expenses: 'খরচ',
  'Business Finance': 'ব্যবসায়িক অর্থ', Referral: 'রেফারেল', Subscription: 'সাবস্ক্রিপশন',
  Support: 'সাপোর্ট', Profile: 'প্রোফাইল',
};

// আপডেট ৬: অফিসার প্রোফাইল থেকে বিক্রি বোতাম সরানো হয়েছে, তাই onNavigate আর ব্যবহৃত হয় না (Props-এ রাখা হয়েছে কলার সামঞ্জস্যের জন্য)।
export default function DepotOfficerPage({ onBack }: Props) {
  const { isDemoMode } = useAppContext();
  const { activeBusiness } = useAuth();

  const [officers, setOfficers] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('All Status');
  const [loadingDocKey, setLoadingDocKey] = useState<string | null>(null);
  
  const [selectedOfficer, setSelectedOfficer] = useState<any>(null);
  const [activeTab, setActiveTab] = useState<'table' | 'map'>('table');

  // মডাল স্টেট
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isRoleModalOpen, setIsRoleModalOpen] = useState(false);
  const [isViewRolesModalOpen, setIsViewRolesModalOpen] = useState(false);
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [officerDocView, setOfficerDocView] = useState<null | 'document' | 'idcard'>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteTxTarget, setDeleteTxTarget] = useState<any>(null);
  const [selectedTx, setSelectedTx] = useState<any>(null);
  const [isDeletingTx, setIsDeletingTx] = useState(false);
  
  // রোল স্টেট
  const [rolesList, setRolesList] = useState<any[]>([]);
  const [roleName, setRoleName] = useState('');
  const [permissions, setPermissions] = useState<Record<string, any>>({});

  // অফিসার ফর্ম স্টেট (Wave 2 (6e): পাসওয়ার্ড ফিল্ডটি ডেড ছিল — ইনসার্টে
  // কখনো যেত না, মডালেও ইনপুট ছিল না — তাই সরানো হয়েছে।)
  const [newOfficer, setNewOfficer] = useState({ 
    name: '', phone: '', phone_2: '', designation: '', email: '', nid: '', address: '', area: '', target_amount: '', commission_rate: '', 
    status: 'Active', commission_type: 'Officer Commission', role: 'Default Officer', 
    isAdvanced: false, company_access: 'All Companies', market_access: 'All Markets'
  });

  const [editOfficerData, setEditOfficerData] = useState<any>({});
  
  // আপলোড স্টেট
  const [officerImage, setOfficerImage] = useState<File | null>(null);
  const [officerDocs, setOfficerDocs] = useState<File[]>([]);

  const [editOfficerImage, setEditOfficerImage] = useState<File | null>(null);
  const [editOfficerDocs, setEditOfficerDocs] = useState<File[]>([]);
  const [removedOfficerDocs, setRemovedOfficerDocs] = useState<string[]>([]);
  const editImageInputRef = useRef<HTMLInputElement>(null);
  
  const showToast = showAppToast; // ধাপ ৫: global toast একটাই

  // আপডেট ৬: রিয়েল ডাটাবেসে designation/email/nid কলাম না থাকলে
  // (SQL খসড়া এখনো চালানো হয়নি) অস্পষ্ট PostgREST এররের বদলে পরিষ্কার বার্তা।
  const officerSaveError = (error: any): string => {
    const msg = String(error?.message || error || '');
    const code = String(error?.code || '');
    if (/designation|\bemail\b|\bnid\b/i.test(msg) && (code === 'PGRST204' || code === '42703' || /schema cache|column/i.test(msg))) {
      return 'ডাটাবেসে পদবী/Gmail/NID কলাম (designation/email/nid) এখনো তৈরি হয়নি। আগে supabase/migrations/update6-officer-fields.sql চালান, তারপর আবার চেষ্টা করুন। মূল এরর: ' + msg;
    }
    return msg;
  };
  const isValidEmail = (v: string) => !v.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());

  const fetchOfficers = async () => {
    setIsLoading(true);
    try {
      if (isDemoMode) {
        setOfficers(demoOfficers);
      } else {
        if (!activeBusiness?.id) return;
        
        const { data: empData, error: empError } = await supabase
          .from('employees')
          .select('*')
          .eq('business_id', activeBusiness.id)
          .is('deleted_at', null)
          .order('created_at', { ascending: false });
        
        if (empError) throw empError;
        setOfficers(empData || []);

        let roleRes: any = await supabase
          .from('officer_roles')
          .select('*')
          .eq('business_id', activeBusiness.id)
          .is('deleted_at', null);
        if (roleRes.error && /deleted_at/i.test(String(roleRes.error.message || ''))) {
          roleRes = await supabase.from('officer_roles').select('*').eq('business_id', activeBusiness.id);
        }
        if (!roleRes.error && roleRes.data) setRolesList(roleRes.data);
      }
    } catch {
      showToast('ডাটা লোড করতে সমস্যা হয়েছে', 'error');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchOfficers();
  }, [isDemoMode, activeBusiness?.id]);

  const filteredOfficers = useMemo(() => {
    return officers.filter(o => {
      const q = searchQuery.toLowerCase();
      const matchSearch = o.name.toLowerCase().includes(q) || (o.phone && o.phone.includes(searchQuery)) || (o.designation && o.designation.toLowerCase().includes(q)) || (o.email && o.email.toLowerCase().includes(q)) || (o.nid && String(o.nid).includes(searchQuery));
      const matchStatus = statusFilter === 'All Status' || o.status === statusFilter;
      return matchSearch && matchStatus;
    });
  }, [officers, searchQuery, statusFilter]);

  // Wave 2 (6f) — অফিসার লিস্টে পেজিনেশন (২০টি করে)।
  const { page, setPage, totalPages, pagedItems: pagedOfficers } = usePagination(filteredOfficers, `${searchQuery}|${statusFilter}`);

  // Wave 2 (6a) — অফিসারের লেনদেনের ইতিহাস officer_transactions থেকে আসে।
  const [officerTxns, setOfficerTxns] = useState<any[]>([]);
  const [txnsLoading, setTxnsLoading] = useState(false);

  const fetchOfficerTxns = async (officerId: string) => {
    if (isDemoMode) { setOfficerTxns(demoOfficerTxRows(officerId)); return; }
    if (!activeBusiness?.id) return;
    setTxnsLoading(true);
    try {
      const { data, error } = await supabase.from('officer_transactions').select('*')
        .eq('business_id', activeBusiness.id).eq('employee_id', officerId)
        .is('deleted_at', null).order('created_at', { ascending: false });
      if (!error) setOfficerTxns(data || []);
    } catch (err) {
      console.error('Officer transactions fetch error:', err);
    } finally {
      setTxnsLoading(false);
    }
  };

  useEffect(() => {
    if (selectedOfficer) fetchOfficerTxns(selectedOfficer.id);
    else setOfficerTxns([]);
  }, [selectedOfficer?.id, isDemoMode, activeBusiness?.id]);

  // Wave 2 (6a/6f) — লেনদেনের ইতিহাসেও পেজিনেশন (২০টি করে)।
  const { page: txnPage, setPage: setTxnPage, totalPages: txnTotalPages, pagedItems: pagedTxns } = usePagination(officerTxns, selectedOfficer?.id || '');

  // আপডেট ৬: ভ্যান লোডিং/ক্যাশ জমার অ্যাকশন বাদ, তবে পুরনো লেনদেনের ইতিহাস পড়ার জন্য লেবেল রাখা হয়েছে।
  const txnLabel = (type: string) => type === 'van_load' ? 'ভ্যান লোডিং (পুরনো এন্ট্রি)' : type === 'cash_deposit' ? 'ক্যাশ জমা (পুরনো এন্ট্রি)' : type;

  const handleViewDocument = async (fileKey: string) => {
    try {
      setLoadingDocKey(fileKey);
      let url = fileKey;
      
      if (!fileKey.startsWith('http')) {
        url = await getUpstashFileUrl(fileKey);
      }

      // ✅ নতুন ট্যাবে ফাইল ওপেন করার জন্য (ডাউনলোড হবে না)
      const link = document.createElement('a');
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.click();
      
    } catch (error: any) {
      showToast('ফাইল দেখতে সমস্যা হয়েছে: ' + error.message, 'error');
    } finally {
      setLoadingDocKey(null);
    }
  };

  const handlePermissionChange = (feature: string, type: string) => {
    setPermissions(prev => ({
      ...prev,
      [feature]: { ...prev[feature], [type]: !prev[feature]?.[type] }
    }));
  };

  const handleSaveRole = async () => {
    if (!roleName) return showToast('রোলের নাম আবশ্যক', 'error');
    setIsSaving(true);
    try {
      if (isDemoMode) {
        setRolesList([...rolesList, { id: Date.now().toString(), name: roleName, permissions }]);
      } else {
        if (!activeBusiness?.id) throw new Error('ব্যবসা লোড হয়নি — রোল সেভ করা যাবে না।');
        const { error } = await supabase.from('officer_roles').insert([{
          business_id: activeBusiness.id, name: roleName, permissions
        }]);
        if (error) throw error;
        await fetchOfficers();
      }
      setIsRoleModalOpen(false);
      setRoleName(''); setPermissions({});
      showToast('নতুন রোল তৈরি হয়েছে!');
    } catch (error: any) {
      showToast(error.message, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleAddOfficer = async () => {
    if (!newOfficer.name || !newOfficer.phone) return showToast('নাম এবং মোবাইল নম্বর আবশ্যক', 'error');
    if (!isValidEmail(newOfficer.email)) return showToast('সঠিক Gmail ঠিকানা দিন', 'error');
    setIsSaving(true);
    try {
      let imageUrl = '';
      let docKeys: string[] = [];
      if (!isDemoMode && !activeBusiness?.id) throw new Error('ব্যবসা লোড হয়নি — অফিসার সেভ করা যাবে না।');
      if (!isDemoMode && activeBusiness?.id) {
        if (officerImage) imageUrl = await uploadImageToSupabase(officerImage, 'officers');
        // ডকুমেন্ট একাধিক (2026-12-22) — প্রোফাইল ছবি বদলাবে না।
        if (officerDocs.length) docKeys = await uploadDocumentFiles(officerDocs, 'officer_docs');

        const payload: Record<string, any> = {
          business_id: activeBusiness.id,
          name: newOfficer.name,
          phone: newOfficer.phone,
          phone_2: newOfficer.phone_2,
          designation: newOfficer.designation.trim() || null,
          email: newOfficer.email.trim() || null,
          nid: newOfficer.nid.trim() || null,
          address: newOfficer.address.trim() || null,
          // আগে এখানে সবসময় পুরনো নাম লেখা হতো — এখন সিলেক্ট করা
          // রোলটাই সেভ হয়। ডেমো ডাটায় রোলের মান 'Default Officer'-এর মতো
          // নামই থাকে; employees.role-এ অন্য কোনো সীমা থাকলে insert-এর
          // error দেখা যাবে — সাকসেস দেখানো হবে না।
          role: newOfficer.role,
          area: newOfficer.area,
          target_amount: toMoney(newOfficer.target_amount),
          commission_rate: Math.min(100, Math.max(0, Number(newOfficer.commission_rate) || 0)),
          commission_type: newOfficer.commission_type,
          status: newOfficer.status,
          image_url: imageUrl,
          documents: docKeys,
          company_access: newOfficer.company_access,
          market_access: newOfficer.market_access,
          is_advanced: newOfficer.isAdvanced
        };
        let { error } = await supabase.from('employees').insert([payload]);
        if (error && /address/i.test(String(error.message || ''))) {
          // SQL ১৮ চালানো না থাকলে ঠিকানার ঘর ছাড়াই সেভ।
          delete payload.address;
          ({ error } = await supabase.from('employees').insert([payload]));
          if (!error) showToast('অফিসার সেভ হয়েছে, তবে ঠিকানা রাখতে SQL ১৮ চালাতে হবে।', 'error');
        }
        if (error) throw error;
        await fetchOfficers();
      } else {
        const newO = {
          id: Date.now().toString(), ...newOfficer,
          target_amount: toMoney(newOfficer.target_amount),
          commission_rate: Math.min(100, Math.max(0, Number(newOfficer.commission_rate) || 0)),
          designation: newOfficer.designation.trim(), email: newOfficer.email.trim(), nid: newOfficer.nid.trim(),
          image_url: officerImage ? URL.createObjectURL(officerImage) : '',
          documents: officerDocs.map(f => f.name)
        };
        setOfficers([newO, ...officers]);
      }
      setIsAddModalOpen(false);
      setNewOfficer({ name: '', phone: '', phone_2: '', designation: '', email: '', nid: '', address: '', area: '', target_amount: '', commission_rate: '', status: 'Active', commission_type: 'Officer Commission', role: 'Default Officer', isAdvanced: false, company_access: 'All Companies', market_access: 'All Markets' });
      setOfficerImage(null); setOfficerDocs([]);
      showToast('নতুন অফিসার যোগ হয়েছে!');
    } catch (error: any) {
      showToast(officerSaveError(error), 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const openProfileModal = (officer: any, e?: React.MouseEvent, startEditing = false) => {
    if (e) e.stopPropagation();
    setSelectedOfficer(officer);
    setEditOfficerData({ ...officer });
    setEditOfficerImage(null); setEditOfficerDocs([]);
    setIsEditingProfile(startEditing);
    setIsProfileModalOpen(true);
  };

  const handleUpdateOfficer = async () => {
    if (!editOfficerData.name || !editOfficerData.phone) return showToast('নাম এবং মোবাইল আবশ্যক', 'error');
    if (!isValidEmail(editOfficerData.email || '')) return showToast('সঠিক Gmail ঠিকানা দিন', 'error');
    setIsSaving(true);
    try {
      let imageUrl = selectedOfficer.image_url || '';
      // আগের ডকুমেন্টের সঙ্গে নতুনগুলো যোগ হয় (2026-12-22)।
      let docKeys: string[] = (Array.isArray(selectedOfficer.documents) ? [...selectedOfficer.documents] : []).filter((d: string) => !removedOfficerDocs.includes(d));
      if (!isDemoMode && !activeBusiness?.id) throw new Error('ব্যবসা লোড হয়নি — অফিসার আপডেট করা যাবে না।');
      if (!isDemoMode && activeBusiness?.id) {
        if (editOfficerImage) imageUrl = await uploadImageToSupabase(editOfficerImage, 'officers');
        if (editOfficerDocs.length) {
          docKeys = [...docKeys, ...(await uploadDocumentFiles(editOfficerDocs, 'officer_docs'))];
        }

        const payload: Record<string, any> = {
          name: editOfficerData.name,
          phone: editOfficerData.phone,
          phone_2: editOfficerData.phone_2,
          designation: (editOfficerData.designation || '').trim() || null,
          email: (editOfficerData.email || '').trim() || null,
          nid: (editOfficerData.nid || '').trim() || null,
          address: (editOfficerData.address || '').trim() || null,
          area: editOfficerData.area,
          target_amount: toMoney(editOfficerData.target_amount),
          commission_rate: Math.min(100, Math.max(0, Number(editOfficerData.commission_rate) || 0)),
          // Wave 2 (6d): এডিটে রোল/স্ট্যাটাস/কমিশন টাইপও বদলানো যায়
          // (Inactive করা সহ) — আগে এগুলো আপডেটে যেত না।
          role: editOfficerData.role,
          status: editOfficerData.status,
          commission_type: editOfficerData.commission_type,
          image_url: imageUrl,
          documents: docKeys
        };
        let { error } = await supabase.from('employees').update(payload).eq('id', selectedOfficer.id);
        if (error && /address/i.test(String(error.message || ''))) {
          delete payload.address;
          ({ error } = await supabase.from('employees').update(payload).eq('id', selectedOfficer.id));
          if (!error) showToast('আপডেট হয়েছে, তবে ঠিকানা রাখতে SQL ১৮ চালাতে হবে।', 'error');
        }
        if (error) throw error;
        await fetchOfficers();
        setSelectedOfficer({ ...selectedOfficer, ...editOfficerData, image_url: imageUrl, documents: docKeys });
      } else {
        const updated = officers.map(o => o.id === selectedOfficer.id ? {
          ...o, ...editOfficerData,
          target_amount: toMoney(editOfficerData.target_amount),
          commission_rate: Math.min(100, Math.max(0, Number(editOfficerData.commission_rate) || 0)),
          image_url: editOfficerImage ? URL.createObjectURL(editOfficerImage) : o.image_url,
          documents: [...(o.documents || []).filter((d: string) => !removedOfficerDocs.includes(d)), ...editOfficerDocs.map(f => f.name)]
        } : o);
        setOfficers(updated); setSelectedOfficer(updated.find(o => o.id === selectedOfficer.id));
      }
      setIsEditingProfile(false);
      showToast('অফিসারের তথ্য আপডেট হয়েছে!');
    } catch (error: any) { showToast(officerSaveError(error), 'error'); } finally { setIsSaving(false); }
  };

  const handleDeleteOfficer = async () => {
    if (!selectedOfficer) return;
    setIsDeleting(true);
    try {
      const now = new Date().toISOString();
      if (isDemoMode) {
        setOfficers(prev => prev.filter(o => o.id !== selectedOfficer.id));
      } else {
        // Step 2 item 4: আগে দুই ধাপের error একটাও চেক করা হতো না — ফেল করলেও
        // 'ডিলিট হয়েছে' দেখাত। এখন প্রথম ধাপ ফেল করলে দ্বিতীয় ধাপ চলবে না।
        const { error: txDelErr } = await supabase.from('officer_transactions').update({ deleted_at: now }).eq('employee_id', selectedOfficer.id);
        if (txDelErr) throw txDelErr;
        const { error: empDelErr } = await supabase.from('employees').update({ deleted_at: now }).eq('id', selectedOfficer.id);
        if (empDelErr) throw empDelErr;
        await fetchOfficers();
      }
      setIsDeleteModalOpen(false); setIsProfileModalOpen(false); setSelectedOfficer(null);
      showToast('অফিসার এবং তার লেনদেনসমূহ রিসাইকেল বিনে সরানো হয়েছে!');
    } catch (error: any) { showToast('ডিলিট করতে সমস্যা: ' + error.message, 'error'); } finally { setIsDeleting(false); }
  };

  // অফিসার একক লেনদেন safe delete: এগুলো পুরনো ইতিহাস এন্ট্রি
  // (ভ্যান লোডিং/ক্যাশ জমা) — বর্তমান সিস্টেমে স্টক/বাকি/ক্যাশবক্সে
  // এদের কোনো প্রভাব নেই, তাই শুধু এন্ট্রিটি রিসাইকেল বিনে যায়।
  const handleDeleteOfficerTx = async () => {
    if (!deleteTxTarget || isDeletingTx) return;
    setIsDeletingTx(true);
    try {
      if (isDemoMode) {
        demoDeleteOfficerTx(deleteTxTarget.id);
      } else {
        if (!activeBusiness?.id) throw new Error('ব্যবসা লোড হয়নি — মোছা যাবে না।');
        const { data: updated, error } = await supabase.from('officer_transactions')
          .update({ deleted_at: new Date().toISOString() })
          .eq('id', deleteTxTarget.id).eq('business_id', activeBusiness.id)
          .is('deleted_at', null).select('id');
        if (error) {
          if (/deleted_at/.test(String(error.message || '')) &&
              (error.code === 'PGRST204' || error.code === '42703' || /schema cache|column/i.test(String(error.message || '')))) {
            throw new Error('ডাটাবেসে safe delete-এর কলাম (deleted_at) এখনো তৈরি হয়নি — আগে SQL ১১ ও ১২ চালান।');
          }
          throw error;
        }
        if (!updated?.length) throw new Error('লেনদেনটি আগেই মোছা হয়েছে — তালিকা রিফ্রেশ করে দেখুন।');
      }
      setOfficerTxns(prev => prev.filter(t => t.id !== deleteTxTarget.id));
      showToast('লেনদেন রিসাইকেল বিনে সরানো হয়েছে।');
      setDeleteTxTarget(null); setSelectedTx(null);
    } catch (error: any) {
      showToast(friendlyErrorMessage(error, 'মোছা যায়নি — আবার চেষ্টা করুন।'), 'error');
    } finally {
      setIsDeletingTx(false);
    }
  };

  return (
    <div className="h-[100dvh] bg-da-depotBg text-da-textDark font-serif flex flex-col overflow-hidden w-full relative">
      

      <PageHeader title={selectedOfficer ? 'অফিসার বিস্তারিত' : 'অফিসার ম্যানেজমেন্ট'} onBack={selectedOfficer ? () => setSelectedOfficer(null) : onBack} right={selectedOfficer ? <button onClick={() => openProfileModal(selectedOfficer)} className="flex items-center gap-1.5 bg-white/10 hover:bg-white/20 px-2.5 py-1.5 rounded-lg transition active:scale-95"><User size={16} /><span className="text-xs font-bold">প্রোফাইল</span></button> : undefined} />

      <main className="flex-1 overflow-y-auto p-2.5 flex flex-col gap-2.5 pb-24">
        
        {/* ==================== লিস্ট ও ম্যানেজমেন্ট ভিউ ==================== */}
        {!selectedOfficer && (
          <>

            <div className="flex flex-col gap-1.5 shrink-0 mt-1">
              <div className="flex gap-1.5 items-center">
                <div className="flex bg-white p-0.5 rounded-lg shrink-0 border border-da-cardBorder shadow-sm">
                  <button onClick={() => setActiveTab('table')} className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-bold transition ${activeTab === 'table' ? 'bg-da-depotNavy text-white shadow-sm' : 'text-da-textMuted'}`}>
                    <Table size={12}/> টেবিল
                  </button>
                  <button onClick={() => setActiveTab('map')} className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-bold transition ${activeTab === 'map' ? 'bg-da-depotNavy text-white shadow-sm' : 'text-da-textMuted'}`}>
                    <Map size={12}/> ম্যাপ
                  </button>
                </div>
                <button onClick={() => setIsViewRolesModalOpen(true)} className="flex-1 bg-white border border-da-cardBorder text-da-textDark rounded-lg py-1.5 text-[11px] font-bold shadow-sm active:scale-95 transition">রোল দেখুন</button>
              </div>

              <div className="flex gap-1.5">
                <button onClick={() => setIsRoleModalOpen(true)} className="flex-1 bg-white border border-da-cardBorder text-da-textDark py-1.5 rounded-lg font-bold text-[11px] shadow-sm flex items-center justify-center gap-1 active:scale-95 transition">
                  <Shield size={14}/> রোল যোগ
                </button>
                <button onClick={() => setIsAddModalOpen(true)} className="flex-1 bg-da-depotBlue text-white py-1.5 rounded-lg font-bold text-[11px] shadow-sm flex items-center justify-center gap-1 active:scale-95 transition">
                  <UserPlus size={14}/> নতুন অফিসার
                </button>
              </div>
            </div>

            {activeTab === 'table' && (
              <div className="flex flex-col gap-2 animate-in fade-in duration-200">
                <div className="bg-white border border-da-cardBorder rounded-lg p-2 shadow-sm flex flex-wrap gap-1.5 shrink-0">
                  <div className="flex items-center gap-1 bg-da-depotBg px-1.5 py-0.5 rounded text-[11px] font-bold text-da-textDark"><Users size={10}/> {toBangla(officers.length)} মোট</div>
                  <div className="flex items-center gap-1 bg-green-50 px-1.5 py-0.5 rounded text-[11px] font-bold text-green-700"><div className="w-1.5 h-1.5 bg-green-500 rounded-full"></div> {toBangla(officers.filter(o=>o.status==='Active').length)} সক্রিয়</div>
                  <div className="flex items-center gap-1 bg-red-50 px-1.5 py-0.5 rounded text-[11px] font-bold text-red-700"><div className="w-1.5 h-1.5 bg-red-500 rounded-full"></div> {toBangla(officers.filter(o=>o.status==='Inactive').length)} নিষ্ক্রিয়</div>
                </div>

                <div className="bg-white border border-da-cardBorder rounded-lg p-2 flex flex-col gap-1.5 shadow-sm shrink-0">
                  <div className="relative">
                    <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-da-textMuted" />
                    <input type="text" placeholder="নাম বা ফোন দিয়ে খুঁজুন..." value={searchQuery} onChange={e => setSearchQuery(e.target.value)} className="w-full bg-da-depotBg border border-da-cardBorder rounded-md pl-8 pr-2 py-1.5 text-xs outline-none focus:border-da-depotBlue" />
                  </div>
                  <div className="flex gap-1.5">
                    <div className="relative flex-1">
                      <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} className="w-full bg-da-depotBg border border-da-cardBorder rounded-md px-2 py-1.5 text-xs outline-none appearance-none font-bold text-da-textDark">
                        <option value="All Status">সব স্ট্যাটাস</option><option value="Active">সক্রিয়</option><option value="Inactive">নিষ্ক্রিয়</option>
                      </select>
                      <ChevronDown size={14} className="absolute right-2 top-1/2 -translate-y-1/2 text-da-textMuted" />
                    </div>
                  </div>
                </div>

                {isLoading ? (
                  <div className="flex justify-center items-center mt-10"><Loader2 className="animate-spin text-da-depotBlue" size={32}/></div>
                ) : filteredOfficers.length === 0 ? (
                  <div className="border border-dashed border-da-cardBorder rounded-lg p-6 flex flex-col items-center justify-center text-center bg-white/50 mt-1">
                    <Users size={32} className="text-da-textMuted/50 mb-2" />
                    <h3 className="font-bold text-da-textDark text-sm">কোনো অফিসার পাওয়া যায়নি</h3>
                  </div>
                ) : (
                  <>
                    <div className="flex flex-col gap-1.5">
                      {pagedOfficers.map(officer => (
                      <div key={officer.id} onClick={() => setSelectedOfficer(officer)} className="bg-white px-2.5 py-2 rounded-xl border border-da-cardBorder shadow-sm flex items-center justify-between cursor-pointer active:scale-[0.98] transition-transform">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-9 h-9 bg-da-depotBg rounded-full flex items-center justify-center text-da-depotBlue shrink-0 border border-da-cardBorder overflow-hidden" onClick={(e) => openProfileModal(officer, e)}>
                            {officer.image_url ? <img src={officer.image_url} alt="" className="w-full h-full object-cover" /> : <User size={18} />}
                          </div>
                          <div className="min-w-0" onClick={(e) => openProfileModal(officer, e)}>
                            <div className="flex items-center gap-1.5">
                              <h3 className="font-bold text-[13px] text-da-textDark truncate">{officer.name}</h3>
                              <span className={`text-[11px] font-bold px-1 rounded border ${officer.status === 'Active' ? 'bg-green-50 text-green-700 border-green-200' : 'bg-red-50 text-red-700 border-red-200'}`}>{officer.status === 'Active' ? 'সক্রিয়' : officer.status === 'Inactive' ? 'নিষ্ক্রিয়' : officer.status}</span>
                            </div>
                            <p className="text-[11px] text-da-textMuted truncate flex items-center gap-1.5 mt-0.5">
                              <Phone size={10} /> {officer.phone} {officer.phone_2 ? ` / ${officer.phone_2}` : ''} | {roleLabelBn(officer.role)}
                            </p>
                          </div>
                        </div>
                        <div className="text-right shrink-0 pl-2 max-w-[35%]">
                          {officer.designation && <p className="font-bold text-[11px] text-da-depotBlue truncate">{labelBn(officer.designation)}</p>}
                          {officer.area && <p className="font-bold text-[11px] text-da-textMuted truncate">{officer.area}</p>}
                        </div>
                      </div>
                    ))}
                    </div>
                    <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
                  </>
                )}
              </div>
            )}

            {activeTab === 'map' && (
              // Wave 2 (6b): ভুয়া ম্যাপ সরানো হয়েছে — লোকেশন ট্র্যাকিং চালু
              // নেই, তাই সৎভাবে সেটাই জানানো হয়। কোনো ম্যাপ লাইব্রেরি যোগ করা হয়নি।
              <div className="flex-1 bg-white rounded-lg border border-da-cardBorder flex flex-col items-center justify-center min-h-[250px] p-6 text-center animate-in fade-in duration-200 mt-1">
                <Map size={32} className="text-da-textMuted/50 mb-2" />
                <h3 className="font-bold text-da-textDark text-sm">লোকেশন ট্র্যাকিং চালু নেই</h3>
                <InfoTip text="অফিসারদের লাইভ লোকেশন সংগ্রহ করা হয় না, তাই ম্যাপে দেখানো যাবে না।" />
              </div>
            )}
          </>
        )}

        {/* ==================== বিস্তারিত ভিউ ==================== */}
        {selectedOfficer && (
          <>
            <div className="bg-white p-4 rounded-xl border border-da-cardBorder shadow-sm flex flex-col items-center text-center shrink-0">
              <div onClick={() => openProfileModal(selectedOfficer)} className="flex flex-col items-center cursor-pointer group active:scale-95 transition-transform">
                <div className="w-16 h-16 bg-da-depotBg rounded-full flex items-center justify-center text-da-depotBlue mb-2 border border-da-cardBorder overflow-hidden group-hover:ring-2 group-hover:ring-da-depotBlue/50 transition-all">
                  {selectedOfficer.image_url ? <img src={selectedOfficer.image_url} alt="" className="w-full h-full object-cover" /> : <User size={32} />}
                </div>
                <h2 className="font-black text-lg text-da-textDark group-hover:text-da-depotBlue transition-colors">{selectedOfficer.name}</h2>
              </div>
              {selectedOfficer.designation && <p className="text-sm font-bold text-da-depotBlue flex items-center gap-1 mt-1"><Briefcase size={12}/> {labelBn(selectedOfficer.designation)}</p>}
              <p className="text-sm text-da-textMuted flex items-center gap-1 mt-1"><Phone size={12}/> {selectedOfficer.phone} {selectedOfficer.phone_2 ? ` / ${selectedOfficer.phone_2}` : ''}</p>
              {selectedOfficer.email && <p className="text-xs text-da-textMuted flex items-center gap-1 mt-1 break-all"><Mail size={12}/> {selectedOfficer.email}</p>}
              {selectedOfficer.nid && <p className="text-xs text-da-textMuted flex items-center gap-1 mt-1"><Hash size={12}/> এনআইডি: {selectedOfficer.nid}</p>}
              {selectedOfficer.address && <p className="text-xs text-da-textMuted flex items-center gap-1 mt-1"><MapPin size={12}/> {selectedOfficer.address}</p>}
              {selectedOfficer.area && <p className="text-xs text-da-textMuted flex items-center gap-1 mt-1"><MapPin size={12}/> {selectedOfficer.area}</p>}
              <div className="mt-3 flex flex-wrap justify-center gap-2">
                <button onClick={() => openProfileModal(selectedOfficer, undefined, true)} className="bg-da-depotBlue text-white px-4 py-2 rounded-lg font-bold text-xs flex items-center gap-1.5 shadow-sm active:scale-95 transition"><Edit3 size={14}/> সম্পাদনা করুন</button>
                <button onClick={() => setOfficerDocView('document')} className="bg-da-depotNavy text-white px-4 py-2 rounded-lg font-bold text-xs flex items-center gap-1.5 shadow-sm active:scale-95 transition"><FileText size={14}/> ডকুমেন্ট দেখুন</button>
                <button onClick={() => setOfficerDocView('idcard')} className="bg-da-depotBlue text-white px-4 py-2 rounded-lg font-bold text-xs flex items-center gap-1.5 shadow-sm active:scale-95 transition"><BadgeCheck size={14}/> আইডি কার্ড</button>
              </div>
              
              <div className="w-full mt-3 pt-3 border-t border-da-cardBorder grid grid-cols-2 lg:grid-cols-3 gap-2">
                <div className="bg-da-depotBg rounded-lg p-2 flex flex-col items-center border border-da-cardBorder">
                  <span className="text-[11px] font-bold text-da-textMuted">স্ট্যাটাস / রোল</span>
                  <span className="font-black text-sm text-da-depotBlue">{selectedOfficer.status === 'Active' ? 'সক্রিয়' : selectedOfficer.status === 'Inactive' ? 'নিষ্ক্রিয়' : (selectedOfficer.status || '—')}{selectedOfficer.role ? ` • ${roleLabelBn(selectedOfficer.role)}` : ''}</span>
                </div>
                <div className="bg-da-depotBg rounded-lg p-2 flex flex-col items-center border border-da-cardBorder">
                  <span className="text-[11px] font-bold text-da-textMuted">মাসিক টার্গেট</span>
                  <span className="font-black text-sm text-da-depotBlue">৳{formatMoney(selectedOfficer.target_amount || 0)}</span>
                </div>
                <div className="col-span-2 bg-da-depotBg rounded-lg p-1.5 flex justify-between items-center px-3 border border-da-cardBorder">
                  <span className="text-[11px] font-bold text-da-depotNavy">কমিশন: {toBangla(selectedOfficer.commission_rate || 0)}%</span>
                  <span className="text-[11px] font-bold text-da-depotNavy">{commissionTypeLabelBn(selectedOfficer.commission_type)}</span>
                </div>
              </div>

              {selectedOfficer.documents && selectedOfficer.documents.length > 0 && (
                <div className="w-full mt-2 bg-da-depotBg px-2 py-1.5 rounded-lg border border-da-cardBorder text-left flex items-start gap-1.5">
                  <FileText size={14} className="text-da-depotNavy shrink-0 mt-0.5" />
                  <div className="flex flex-wrap gap-1.5 overflow-x-auto">
                    {selectedOfficer.documents.map((doc: string, idx: number) => (
                      <button key={idx} onClick={() => handleViewDocument(doc)} disabled={loadingDocKey === doc} className="text-[11px] font-bold text-da-depotBlue bg-white px-2 py-1 rounded border border-da-cardBorder whitespace-nowrap flex items-center gap-1 active:scale-95 transition">
                        {loadingDocKey === doc ? <Loader2 size={10} className="animate-spin" /> : <ExternalLink size={10} />} ডকুমেন্ট দেখুন
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Wave 2 (6a) — লেনদেনের ইতিহাস officer_transactions থেকে লোড হয়। */}
            <div className="bg-white rounded-xl border border-da-cardBorder shadow-sm p-3 shrink-0 mt-1">
              <h3 className="font-bold text-sm text-da-textDark mb-2 flex items-center gap-2 border-b border-da-cardBorder pb-2">
                <Clock size={16} className="text-da-depotBlue"/> লেনদেনের ইতিহাস
                {!txnsLoading && officerTxns.length > 0 && <span className="text-[11px] font-bold text-da-textMuted">মোট {toBangla(officerTxns.length)}টি</span>}
              </h3>
              {txnsLoading ? (
                <div className="flex justify-center py-6"><Loader2 className="animate-spin text-da-depotBlue" size={24}/></div>
              ) : officerTxns.length === 0 ? (
                <div className="flex flex-col items-center py-6">
                  <p className="text-xs text-da-textMuted font-bold">এই অফিসারের কোনো লেনদেন পাওয়া যায়নি।</p>
                </div>
              ) : (
                <>
                  <div className="flex flex-col gap-1.5">
                    {pagedTxns.map(txn => (
                      <div key={txn.id} onClick={() => setSelectedTx(txn)} className="bg-da-depotBg border border-da-cardBorder rounded-lg p-2 flex justify-between items-center cursor-pointer active:scale-[0.99] transition">
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="w-7 h-7 rounded-full bg-white border border-da-cardBorder flex items-center justify-center shrink-0">
                            <Clock size={13} className="text-da-depotBlue"/>
                          </div>
                          <div className="min-w-0">
                            <p className="font-bold text-[11px] text-da-textDark truncate">{txnLabel(txn.type)}</p>
                            <p className="text-[11px] text-da-textMuted truncate">{txn.created_at ? formatDate(txn.created_at) : ''}{txn.note ? ` • ${txn.note}` : ''}</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 pl-2">
                          <p className="font-black text-[11px] text-da-textDark">৳{formatMoney(txn.amount || 0)}</p>
                          <ChevronRight size={14} className="text-da-textMuted shrink-0" />
                        </div>
                      </div>
                    ))}
                  </div>
                  <Pagination page={txnPage} totalPages={txnTotalPages} onPageChange={setTxnPage} />
                </>
              )}
            </div>
          </>
        )}

      </main>

      {/* Add Officer Modal */}
      {isAddModalOpen && (
        <div className="fixed inset-0 bg-black/50 z-[100] flex justify-center items-end sm:items-center backdrop-blur-sm">
          <div className="bg-white w-full h-[90dvh] sm:h-auto sm:max-h-[90vh] sm:max-w-md lg:max-w-2xl sm:rounded-2xl rounded-t-2xl overflow-hidden flex flex-col shadow-2xl animate-in slide-in-from-bottom duration-300">
            <div className="bg-da-depotNavy px-3 py-2 flex justify-between items-center text-white shrink-0">
              <h2 className="font-bold text-sm">নতুন অফিসার তৈরি করুন</h2>
              <button onClick={() => setIsAddModalOpen(false)} className="p-1 bg-white/20 rounded-full"><X size={16}/></button>
            </div>
            
            <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-2.5">
              <PersonPhotoField label="অফিসারের ছবি" file={officerImage} onChange={setOfficerImage} />
              <NidScanField onResult={r => setNewOfficer(prev => ({
                ...prev,
                name: r.name || prev.name,
                nid: r.nid || prev.nid,
                address: r.address || prev.address,
              }))} />
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">নাম <span className="text-da-red">*</span></label><input type="text" value={newOfficer.name} onChange={e => setNewOfficer({...newOfficer, name: e.target.value})} className="w-full bg-white border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
                <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">ফোন ১ <span className="text-da-red">*</span></label><input type="tel" inputMode="numeric" value={newOfficer.phone} onChange={e => setNewOfficer({...newOfficer, phone: e.target.value})} className="w-full bg-white border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
              </div>
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">ফোন ২</label><input type="tel" inputMode="numeric" value={newOfficer.phone_2} onChange={e => setNewOfficer({...newOfficer, phone_2: e.target.value})} className="w-full bg-white border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
                <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">মাসিক টার্গেট</label><input type="number" value={newOfficer.target_amount} onChange={e => setNewOfficer({...newOfficer, target_amount: e.target.value})} className="w-full bg-white border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
              </div>
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">পদবী</label><input type="text" placeholder="উদাহরণ: সেলস অফিসার" value={newOfficer.designation} onChange={e => setNewOfficer({...newOfficer, designation: e.target.value})} className="w-full bg-white border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
                <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">এনআইডি (NID)</label><input type="text" inputMode="numeric" value={newOfficer.nid} onChange={e => setNewOfficer({...newOfficer, nid: e.target.value})} className="w-full bg-white border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
              </div>
              <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">Gmail</label><input type="email" inputMode="email" placeholder="name@gmail.com" value={newOfficer.email} onChange={e => setNewOfficer({...newOfficer, email: e.target.value})} className="w-full bg-white border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
              <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">ঠিকানা</label><input type="text" value={newOfficer.address} onChange={e => setNewOfficer({...newOfficer, address: e.target.value})} className="w-full bg-white border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">স্ট্যাটাস</label><select value={newOfficer.status} onChange={e => setNewOfficer({...newOfficer, status: e.target.value})} className="w-full bg-white border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue"><option value="Active">সক্রিয়</option><option value="Inactive">নিষ্ক্রিয়</option></select></div>
                <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">কমিশন রেট (%)</label><input type="number" value={newOfficer.commission_rate} onChange={e => setNewOfficer({...newOfficer, commission_rate: e.target.value})} className="w-full bg-white border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
              </div>
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">কমিশন টাইপ</label><select value={newOfficer.commission_type} onChange={e => setNewOfficer({...newOfficer, commission_type: e.target.value})} className="w-full bg-white border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue"><option value="Officer Commission">অফিসার কমিশন</option><option value="Fixed">নির্দিষ্ট পরিমাণ</option></select></div>
                <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">রোল</label><select value={newOfficer.role} onChange={e => setNewOfficer({...newOfficer, role: e.target.value})} className="w-full bg-white border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue"><option value="Default Officer">ডিফল্ট অফিসার</option>{rolesList.map(r => <option key={r.id} value={r.name}>{roleLabelBn(r.name)}</option>)}</select></div>
              </div>
              <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">এলাকা / রুট</label><input type="text" value={newOfficer.area} onChange={e => setNewOfficer({...newOfficer, area: e.target.value})} className="w-full bg-white border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>

              <div className="border border-da-cardBorder rounded-lg p-2 bg-da-depotBg mt-1">
                <div onClick={() => setNewOfficer({...newOfficer, isAdvanced: !newOfficer.isAdvanced})} className="flex items-center gap-1.5 cursor-pointer select-none">
                  {newOfficer.isAdvanced ? <CheckSquare size={16} className="text-da-depotBlue"/> : <Square size={16} className="text-da-textMuted"/>}
                  <span className="font-bold text-xs text-da-textDark">অ্যাডভান্সড অ্যাক্সেস</span>
                </div>
                {newOfficer.isAdvanced && (
                  <div className="mt-2 flex flex-col gap-2 animate-in slide-in-from-top-1 duration-200">
                    <div><label className="text-[11px] font-bold text-da-textDark mb-1 block">কোম্পানি অ্যাক্সেস</label><select value={newOfficer.company_access} onChange={e => setNewOfficer({...newOfficer, company_access: e.target.value})} className="w-full bg-white border border-da-depotBlue/30 rounded-lg px-2 py-1.5 text-[11px] font-bold text-da-depotBlue outline-none"><option value="All Companies">সব কোম্পানি</option><option value="Specific Companies">নির্দিষ্ট কোম্পানি</option></select></div>
                    <div><label className="text-[11px] font-bold text-da-textDark mb-1 block">রোড ও মার্কেট</label><select value={newOfficer.market_access} onChange={e => setNewOfficer({...newOfficer, market_access: e.target.value})} className="w-full bg-white border border-da-depotBlue/30 rounded-lg px-2 py-1.5 text-[11px] font-bold text-da-depotBlue outline-none"><option value="All Markets">সব মার্কেট</option><option value="Specific Markets">নির্দিষ্ট মার্কেট</option></select></div>
                  </div>
                )}
              </div>

              <DocumentFilesField files={officerDocs} onChange={setOfficerDocs} />
            </div>

            <div className="p-2.5 bg-da-depotBg border-t border-da-cardBorder flex gap-2 shrink-0">
              <button onClick={() => setIsAddModalOpen(false)} className="flex-1 bg-white border border-da-cardBorder text-da-textMuted py-2 rounded-lg font-bold text-xs">বাতিল</button>
              <button onClick={handleAddOfficer} disabled={isSaving} className="flex-1 bg-da-depotBlue text-white py-2 rounded-lg font-bold text-xs shadow-md flex justify-center items-center">{isSaving ? <Loader2 size={16} className="animate-spin"/> : 'সেভ করুন'}</button>
            </div>
          </div>
        </div>
      )}

      {/* Profile Modal (View & Edit & Delete) */}
      {isProfileModalOpen && selectedOfficer && (
        <div className="fixed inset-0 bg-da-depotBg z-[100]">
          <div className="bg-white w-full h-[100dvh] overflow-hidden flex flex-col animate-in slide-in-from-bottom duration-300">
            <div className="bg-da-depotNavy p-3 flex justify-between items-center text-white shrink-0">
              <h2 className="font-bold text-sm flex items-center gap-2"><User size={16}/> অফিসার প্রোফাইল <span className="text-[11px] font-bold text-white/75">(সারসংক্ষেপ)</span></h2>
              <div className="flex items-center gap-2">
                {!isEditingProfile ? (
                  <button onClick={() => setIsEditingProfile(true)} className="flex items-center gap-1 bg-white/20 hover:bg-white/30 px-2 py-1 rounded text-xs font-bold transition">
                    <Edit3 size={12}/> এডিট
                  </button>
                ) : (
                  <button onClick={() => setIsEditingProfile(false)} className="flex items-center gap-1 bg-white/20 hover:bg-white/30 px-2 py-1 rounded text-xs font-bold transition">
                    <X size={12}/> বাতিল
                  </button>
                )}
                <button onClick={() => setIsProfileModalOpen(false)} className="p-1 bg-white/20 rounded-full"><X size={16}/></button>
              </div>
            </div>
            
            <div className="p-5 flex flex-col items-center overflow-y-auto">
             <div className="max-w-3xl mx-auto w-full flex flex-col items-center">
              
              <div onClick={() => isEditingProfile && editImageInputRef.current?.click()} className="w-24 h-24 bg-da-depotBg rounded-full flex items-center justify-center text-da-depotBlue mb-3 border-4 border-da-depotNavy/10 overflow-hidden shadow-inner relative group cursor-pointer">
                {editOfficerImage ? <img src={URL.createObjectURL(editOfficerImage)} alt="" className="w-full h-full object-cover" /> : selectedOfficer.image_url ? <img src={selectedOfficer.image_url} alt={selectedOfficer.name} className="w-full h-full object-cover" /> : <User size={48} />}
                {isEditingProfile && <div className="absolute inset-0 bg-black/40 flex items-center justify-center"><ImageIcon size={24} className="text-white" /></div>}
              </div>
              <input type="file" ref={editImageInputRef} onChange={e => setEditOfficerImage(e.target.files?.[0] || null)} accept="image/*" className="hidden" />

              {!isEditingProfile ? (
                <>
                  <h2 className="font-black text-xl text-da-textDark">{selectedOfficer.name}</h2>
                  <div className="w-full grid grid-cols-3 gap-2 mt-3">
                    <button onClick={() => setOfficerDocView('document')} className="bg-da-depotNavy text-white py-2 rounded-lg font-bold text-xs flex justify-center items-center gap-1.5 active:scale-95 transition"><FileText size={14}/> ডকুমেন্ট</button>
                    <button onClick={() => setOfficerDocView('idcard')} className="bg-da-depotBlue text-white py-2 rounded-lg font-bold text-xs flex justify-center items-center gap-1.5 active:scale-95 transition"><BadgeCheck size={14}/> আইডি কার্ড</button>
                    <button onClick={() => { const n = normalizeWaNumber(selectedOfficer.phone); if (n) window.open(`https://wa.me/${n}`, '_blank'); else showToast('মোবাইল নম্বর দেওয়া হয়নি — WhatsApp পাঠানো যাবে না', 'error'); }} className="bg-green-600 text-white py-2 rounded-lg font-bold text-xs flex justify-center items-center gap-1.5 active:scale-95 transition"><MessageCircle size={14}/> WhatsApp</button>
                  </div>
                  <div className="w-full mt-5 flex flex-col gap-3">
                    <div className="flex items-center gap-3 bg-da-depotBg p-3 rounded-lg border border-da-cardBorder">
                      <Phone className="text-da-depotNavy" size={18} />
                      <div>
                        <p className="text-[11px] text-da-textMuted font-bold">মোবাইল নম্বর</p>
                        <p className="text-sm font-bold text-da-textDark">{selectedOfficer.phone} {selectedOfficer.phone_2 ? ` / ${selectedOfficer.phone_2}` : ''}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 bg-da-depotBg p-3 rounded-lg border border-da-cardBorder">
                      <Briefcase className="text-da-depotNavy" size={18} />
                      <div>
                        <p className="text-[11px] text-da-textMuted font-bold">পদবী</p>
                        <p className="text-sm font-bold text-da-textDark">{selectedOfficer.designation ? labelBn(selectedOfficer.designation) : '—'}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 bg-da-depotBg p-3 rounded-lg border border-da-cardBorder">
                      <Mail className="text-da-depotNavy" size={18} />
                      <div className="min-w-0">
                        <p className="text-[11px] text-da-textMuted font-bold">Gmail</p>
                        <p className="text-sm font-bold text-da-textDark break-all">{selectedOfficer.email || '—'}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 bg-da-depotBg p-3 rounded-lg border border-da-cardBorder">
                      <Hash className="text-da-depotNavy" size={18} />
                      <div>
                        <p className="text-[11px] text-da-textMuted font-bold">এনআইডি (NID)</p>
                        <p className="text-sm font-bold text-da-textDark">{selectedOfficer.nid || '—'}</p>
                      </div>
                    </div>
                    {selectedOfficer.address && (
                      <div className="flex items-center gap-3 bg-da-depotBg p-3 rounded-lg border border-da-cardBorder">
                        <MapPin className="text-da-depotNavy" size={18} />
                        <div>
                          <p className="text-[11px] text-da-textMuted font-bold">ঠিকানা</p>
                          <p className="text-sm font-bold text-da-textDark">{selectedOfficer.address}</p>
                        </div>
                      </div>
                    )}
                    {selectedOfficer.area && (
                      <div className="flex items-center gap-3 bg-da-depotBg p-3 rounded-lg border border-da-cardBorder">
                        <MapPin className="text-da-depotNavy" size={18} />
                        <div>
                          <p className="text-[11px] text-da-textMuted font-bold">এলাকা / রুট</p>
                          <p className="text-sm font-bold text-da-textDark">{selectedOfficer.area}</p>
                        </div>
                      </div>
                    )}
                    
                    <div className="bg-da-depotBg p-3 rounded-lg border border-da-cardBorder flex flex-col gap-1.5">
                      <div className="flex justify-between items-center text-[11px] font-bold"><span className="text-da-textMuted">রোল:</span><span className="text-da-textDark">{roleLabelBn(selectedOfficer.role)}</span></div>
                      <div className="flex justify-between items-center text-[11px] font-bold"><span className="text-da-textMuted">স্ট্যাটাস:</span><span className={selectedOfficer.status === 'Active' ? 'text-green-600' : 'text-red-600'}>{selectedOfficer.status === 'Active' ? 'সক্রিয়' : selectedOfficer.status === 'Inactive' ? 'নিষ্ক্রিয়' : selectedOfficer.status}</span></div>
                      <div className="flex justify-between items-center text-[11px] font-bold"><span className="text-da-textMuted">টার্গেট:</span><span className="text-da-depotBlue">৳{formatMoney(selectedOfficer.target_amount || 0)}</span></div>
                      <div className="flex justify-between items-center text-[11px] font-bold"><span className="text-da-textMuted">কমিশন:</span><span className="text-da-green">{toBangla(selectedOfficer.commission_rate || 0)}% ({commissionTypeLabelBn(selectedOfficer.commission_type)})</span></div>
                      <div className="flex justify-between items-center text-[11px] font-bold"><span className="text-da-textMuted">লেনদেন ইতিহাস:</span><span className="text-da-textDark">{txnsLoading ? 'লোড হচ্ছে…' : officerTxns.length > 0 ? `মোট ${toBangla(officerTxns.length)}টি লেনদেন` : 'কোনো লেনদেন নেই'}</span></div>
                    </div>

                    <div className="bg-da-depotBg p-3 rounded-lg border border-da-cardBorder">
                      <p className="text-[11px] text-da-textMuted font-bold mb-2 flex items-center gap-1"><FileText size={12}/> সংযুক্ত ডকুমেন্টস</p>
                      {selectedOfficer.documents && selectedOfficer.documents.length > 0 ? (
                        <div className="flex flex-col gap-1.5">
                          {selectedOfficer.documents.map((doc: string, idx: number) => (
                            <button key={idx} onClick={() => handleViewDocument(doc)} disabled={loadingDocKey === doc} className="flex items-center justify-between bg-white px-2 py-1.5 rounded border border-gray-200 active:scale-95 transition">
                              <span className="text-xs font-bold text-da-depotBlue truncate flex items-center gap-1">
                                {loadingDocKey === doc ? <Loader2 size={10} className="animate-spin" /> : <ExternalLink size={10} />} ডকুমেন্ট দেখুন
                              </span>
                              <span className="text-[11px] text-gray-400">PDF</span>
                            </button>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs text-gray-400 italic">কোনো ডকুমেন্ট আপলোড করা হয়নি।</p>
                      )}
                    </div>
                  </div>
                </>
              ) : (
                <div className="w-full mt-2 flex flex-col gap-3">
                  <NidScanField onResult={r => setEditOfficerData((prev: any) => ({
                    ...prev,
                    name: r.name || prev.name,
                    nid: r.nid || prev.nid,
                    address: r.address || prev.address,
                  }))} />
                  <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">অফিসারের নাম</label><input type="text" value={editOfficerData.name || ''} onChange={e => setEditOfficerData({...editOfficerData, name: e.target.value})} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
                  <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                    <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">ফোন ১</label><input type="tel" inputMode="numeric" value={editOfficerData.phone || ''} onChange={e => setEditOfficerData({...editOfficerData, phone: e.target.value})} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
                    <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">ফোন ২</label><input type="tel" inputMode="numeric" value={editOfficerData.phone_2 || ''} onChange={e => setEditOfficerData({...editOfficerData, phone_2: e.target.value})} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
                  </div>
                  <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                    <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">পদবী</label><input type="text" placeholder="উদাহরণ: সেলস অফিসার" value={editOfficerData.designation || ''} onChange={e => setEditOfficerData({...editOfficerData, designation: e.target.value})} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
                    <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">এনআইডি (NID)</label><input type="text" inputMode="numeric" value={editOfficerData.nid || ''} onChange={e => setEditOfficerData({...editOfficerData, nid: e.target.value})} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
                  </div>
                  <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">Gmail</label><input type="email" inputMode="email" placeholder="name@gmail.com" value={editOfficerData.email || ''} onChange={e => setEditOfficerData({...editOfficerData, email: e.target.value})} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
                  <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">ঠিকানা</label><input type="text" value={editOfficerData.address || ''} onChange={e => setEditOfficerData({...editOfficerData, address: e.target.value})} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
                  <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                    <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">এলাকা / রুট</label><input type="text" value={editOfficerData.area || ''} onChange={e => setEditOfficerData({...editOfficerData, area: e.target.value})} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
                    <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">মাসিক টার্গেট</label><input type="number" value={editOfficerData.target_amount || ''} onChange={e => setEditOfficerData({...editOfficerData, target_amount: e.target.value})} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
                  </div>
                  <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">কমিশন (%)</label><input type="number" value={editOfficerData.commission_rate || ''} onChange={e => setEditOfficerData({...editOfficerData, commission_rate: e.target.value})} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" /></div>
                  {/* Wave 2 (6d): এডিটে রোল/স্ট্যাটাস/কমিশন টাইপ বদলানো যায় */}
                  <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                    <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">রোল</label><select value={editOfficerData.role || 'Default Officer'} onChange={e => setEditOfficerData({...editOfficerData, role: e.target.value})} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue bg-white"><option value="Default Officer">ডিফল্ট অফিসার</option>{rolesList.map(r => <option key={r.id} value={r.name}>{roleLabelBn(r.name)}</option>)}</select></div>
                    <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">স্ট্যাটাস</label><select value={editOfficerData.status || 'Active'} onChange={e => setEditOfficerData({...editOfficerData, status: e.target.value})} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue bg-white"><option value="Active">সক্রিয়</option><option value="Inactive">নিষ্ক্রিয়</option></select></div>
                  </div>
                  <div><label className="text-[11px] font-bold text-da-textMuted mb-1 block">কমিশন টাইপ</label><select value={editOfficerData.commission_type || 'Officer Commission'} onChange={e => setEditOfficerData({...editOfficerData, commission_type: e.target.value})} className="w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue bg-white"><option value="Officer Commission">অফিসার কমিশন</option><option value="Fixed">নির্দিষ্ট পরিমাণ</option></select></div>

                  <DocumentFilesField files={editOfficerDocs} onChange={setEditOfficerDocs}
                    existingDocs={(Array.isArray(selectedOfficer.documents) ? selectedOfficer.documents : []).filter((d: string) => !removedOfficerDocs.includes(d))}
                    onRemoveExisting={d => setRemovedOfficerDocs(prev => [...prev, d])} />
                </div>
              )}
             </div>
            </div>

            <div className="p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t border-da-cardBorder bg-da-depotBg shrink-0">
             <div className="max-w-3xl mx-auto w-full flex gap-2">
              {isEditingProfile ? (
                <>
                <button onClick={() => setIsDeleteModalOpen(true)} className="flex items-center justify-center gap-1 border border-red-200 text-red-600 bg-red-50 px-3 py-2.5 rounded-xl font-bold active:scale-95 transition"><Trash2 size={14}/> ডিলিট</button>
                <button onClick={handleUpdateOfficer} disabled={isSaving} className="flex-1 bg-da-green text-white py-2.5 rounded-xl font-bold shadow-md flex justify-center items-center gap-2">
                  {isSaving ? <Loader2 size={16} className="animate-spin"/> : <><CheckCircle2 size={16}/> সেভ করুন</>}
                </button>
                </>
              ) : (
                <button onClick={() => setIsProfileModalOpen(false)} className="w-full bg-da-depotNavy text-white py-2.5 rounded-xl font-bold shadow-md">বন্ধ করুন</button>
              )}
             </div>
            </div>
          </div>
        </div>
      )}

      {/* ============ ডিলিট কনফার্মেশন মডাল ============ */}
      {isDeleteModalOpen && selectedOfficer && (
        <div className="fixed inset-0 bg-black/70 z-[120] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-2xl w-full max-w-xs overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="p-5 text-center">
              <div className="w-14 h-14 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-3">
                <AlertTriangle size={26} className="text-red-600" />
              </div>
              <h3 className="font-bold text-base text-da-textDark mb-1">অফিসার ডিলিট করবেন?</h3>
              <p className="text-xs text-da-textMuted">"{selectedOfficer.name}" এবং তার সব লেনদেন রিসাইকেল বিনে জমা হবে। সেখান থেকে যেকোনো সময় ফিরিয়ে আনা যাবে।</p>
            </div>
            <div className="p-3 border-t border-da-cardBorder bg-da-depotBg flex gap-2">
              <button onClick={() => setIsDeleteModalOpen(false)} disabled={isDeleting} className="flex-1 bg-white border border-da-cardBorder text-da-textMuted py-2 rounded-xl font-bold disabled:opacity-50">বাতিল</button>
              <button onClick={handleDeleteOfficer} disabled={isDeleting} className="flex-1 bg-red-500 text-white py-2 rounded-xl font-bold shadow-md flex justify-center items-center gap-1.5 disabled:opacity-60">
                {isDeleting ? <Loader2 size={14} className="animate-spin"/> : <Trash2 size={14}/>} ডিলিট
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Role Modal */}
      {isRoleModalOpen && (
        <div className="fixed inset-0 bg-black/50 z-[100] flex justify-center items-end sm:items-center backdrop-blur-sm">
          <div className="bg-white w-full h-[85dvh] sm:h-auto sm:max-h-[85vh] sm:max-w-md lg:max-w-2xl sm:rounded-2xl rounded-t-2xl overflow-hidden flex flex-col shadow-2xl animate-in slide-in-from-bottom duration-300">
            <div className="bg-da-depotBg px-3 py-2 flex justify-between items-center border-b border-da-cardBorder shrink-0">
              <h2 className="font-bold text-sm text-da-textDark">রোল যোগ করুন</h2>
              <button onClick={() => setIsRoleModalOpen(false)} className="p-1 bg-white border border-da-cardBorder rounded-full hover:bg-gray-100"><X size={16}/></button>
            </div>
            
            <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-3">
              <div>
                <label className="text-[11px] font-bold text-da-textDark mb-1 block">রোলের নাম <span className="text-da-red">*</span></label>
                <input type="text" placeholder="উদাহরণ: স্টোর ম্যানেজার" value={roleName} onChange={e => setRoleName(e.target.value)} className="w-full bg-white border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" />
              </div>

              <div><InfoTip text="এই অফিসার রোলের জন্য শুধুমাত্র প্রয়োজনীয় অনুমতিগুলো টেবিল থেকে দিন।" /></div>

              <div className="border border-da-cardBorder rounded-lg overflow-hidden">
                <div className="grid grid-cols-12 bg-da-depotBg p-1.5 text-[11px] font-bold text-da-textMuted border-b border-da-cardBorder">
                  <div className="col-span-4">ফিচার</div>
                  <div className="col-span-2 text-center">ভিউ</div>
                  <div className="col-span-2 text-center">সব</div>
                  <div className="col-span-2 text-center">অ্যাড</div>
                  <div className="col-span-2 text-center">অ্যাকশন</div>
                </div>
                
                <div className="divide-y divide-da-cardBorder/50 max-h-[35vh] overflow-y-auto">
                  {featureList.map(feature => (
                    <div key={feature} className="grid grid-cols-12 items-center p-1.5 text-[11px] font-bold text-da-textDark hover:bg-da-depotBg/50">
                      <div className="col-span-4 truncate pr-1">{FEATURE_LABELS[feature] || feature}</div>
                      <div className="col-span-2 flex justify-center">
                        <ToggleSwitch checked={permissions[feature]?.view || false} onChange={() => handlePermissionChange(feature, 'view')} />
                      </div>
                      <div className="col-span-2 flex justify-center">
                         <ToggleSwitch checked={permissions[feature]?.viewAll || false} onChange={() => handlePermissionChange(feature, 'viewAll')} />
                      </div>
                      <div className="col-span-2 flex justify-center">
                         <ToggleSwitch checked={permissions[feature]?.add || false} onChange={() => handlePermissionChange(feature, 'add')} />
                      </div>
                      <div className="col-span-2 flex justify-center text-gray-400">
                        <div className="w-3.5 h-3.5 border border-gray-300 rounded"></div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="p-2.5 bg-da-depotBg border-t border-da-cardBorder flex gap-2 shrink-0">
              <button onClick={() => setIsRoleModalOpen(false)} className="flex-1 bg-white border border-da-cardBorder text-da-textMuted py-2 rounded-lg font-bold text-xs">বাতিল</button>
              <button onClick={handleSaveRole} disabled={isSaving} className="flex-1 bg-da-depotBlue text-white py-2 rounded-lg font-bold text-xs shadow-md flex justify-center items-center">
                 {isSaving ? <Loader2 size={16} className="animate-spin"/> : 'রোল তৈরি করুন'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* View Roles Modal */}
      {isViewRolesModalOpen && (
        <div className="fixed inset-0 bg-black/50 z-[100] flex justify-center items-end sm:items-center backdrop-blur-sm">
          <div className="bg-white w-full h-[60dvh] sm:h-auto sm:max-h-[60vh] sm:max-w-md lg:max-w-2xl sm:rounded-2xl rounded-t-2xl overflow-hidden flex flex-col shadow-2xl animate-in slide-in-from-bottom duration-300">
            <div className="bg-da-depotBg px-3 py-2 flex justify-between items-center border-b border-da-cardBorder shrink-0">
              <h2 className="font-bold text-sm text-da-textDark">রোল তালিকা</h2>
              <button onClick={() => setIsViewRolesModalOpen(false)} className="p-1 bg-white border border-da-cardBorder rounded-full hover:bg-gray-100"><X size={16}/></button>
            </div>
            <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-1.5">
               {rolesList.length === 0 ? (
                 <div className="text-center text-da-textMuted mt-10 text-xs font-bold">কোনো রোল তৈরি করা হয়নি</div>
               ) : (
                 rolesList.map(r => (
                   <div key={r.id} className="bg-white border border-da-cardBorder p-2 rounded-lg shadow-sm flex items-center gap-2">
                     <Shield size={16} className="text-da-depotBlue" />
                     <span className="font-bold text-xs text-da-textDark flex-1">{roleLabelBn(r.name)}</span>
                     <button aria-label="পদবী মুছুন" onClick={async () => {
                       if (!window.confirm(`"${roleLabelBn(r.name)}" পদবীটি রিসাইকেল বিনে যাবে — ফেরানো যাবে। মুছবেন?`)) return;
                       try {
                         if (!isDemoMode) {
                           const { error } = await supabase.from('officer_roles')
                             .update({ deleted_at: new Date().toISOString() }).eq('id', r.id).is('deleted_at', null);
                           if (error) {
                             if (/deleted_at/i.test(String(error.message || ''))) throw new Error('পদবী মোছার ব্যবস্থা চালু হয়নি — আগে SQL ২০ চালান।');
                             throw error;
                           }
                         }
                         setRolesList(prev => prev.filter(x => x.id !== r.id));
                         showToast('পদবী রিসাইকেল বিনে গেছে', 'success');
                       } catch (e: any) { showToast(e.message || 'মোছা যায়নি', 'error'); }
                     }} className="shrink-0 bg-red-50 border border-red-200 rounded-lg px-2 py-1 text-[11px] font-bold text-red-600 flex items-center gap-1 active:scale-95 transition"><Trash2 size={12}/> ডিলিট</button>
                   </div>
                 ))
               )}
            </div>
          </div>
        </div>
      )}

      {/* অফিসার লেনদেন বিস্তারিত (এডিট নেই — ডিলিট এখানে) */}
      {selectedTx && (
        <div className="fixed inset-0 bg-black/50 z-[110] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white w-full max-w-sm rounded-2xl overflow-hidden shadow-2xl">
            <div className="bg-da-depotNavy p-3 flex justify-between items-center text-white">
              <h2 className="font-bold text-sm">লেনদেনের বিস্তারিত</h2>
              <button onClick={() => setSelectedTx(null)} className="p-1 bg-white/20 rounded-full"><X size={16} /></button>
            </div>
            <div className="p-4 flex flex-col gap-1.5">
              <p className="font-black text-da-textDark">{txnLabel(selectedTx.type)}</p>
              <p className="text-xs text-da-textMuted font-bold">{selectedTx.created_at ? formatDate(selectedTx.created_at) : ''}</p>
              {selectedTx.note && <p className="text-xs text-da-textMuted font-bold">{selectedTx.note}</p>}
              <p className="font-black text-lg text-da-textDark">৳{formatMoney(selectedTx.amount || 0)}</p>
            </div>
            <div className="p-3 border-t border-da-cardBorder bg-da-depotBg flex gap-2">
              <button onClick={() => setDeleteTxTarget(selectedTx)} className="flex items-center justify-center gap-1 border border-red-200 text-red-600 bg-red-50 px-3 py-2.5 rounded-xl font-bold active:scale-95 transition"><Trash2 size={14} /> ডিলিট</button>
              <button onClick={() => setSelectedTx(null)} className="flex-1 bg-da-depotNavy text-white py-2.5 rounded-xl font-bold text-sm">বন্ধ করুন</button>
            </div>
          </div>
        </div>
      )}

      {/* অফিসার একক লেনদেন ডিলিট কনফার্মেশন */}
      {deleteTxTarget && (
        <div className="fixed inset-0 bg-black/50 z-[120] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white w-full max-w-sm rounded-2xl overflow-hidden shadow-2xl">
            <div className="bg-red-600 p-3 flex justify-between items-center text-white">
              <h2 className="font-bold text-sm flex items-center gap-2"><Trash2 size={16} /> লেনদেন মুছুন</h2>
              <button onClick={() => setDeleteTxTarget(null)} className="p-1 bg-white/20 rounded-full"><X size={16} /></button>
            </div>
            <div className="p-4 text-sm text-gray-700 flex flex-col gap-2">
              <p className="font-black text-gray-800">{txnLabel(deleteTxTarget.type)} — ৳{formatMoney(deleteTxTarget.amount || 0)}</p>
              {deleteTxTarget.note && <p className="text-xs text-gray-500 font-bold">{deleteTxTarget.note}</p>}
              <p className="text-xs leading-relaxed">এটি পুরনো ইতিহাসের এন্ট্রি — স্টক, বাকি বা ক্যাশবক্সে এর প্রভাব নেই। এন্ট্রিটি রিসাইকেল বিনে যাবে, সেখান থেকে ফেরানো যাবে।</p>
              <div className="flex gap-2 mt-2">
                <button onClick={() => setDeleteTxTarget(null)} disabled={isDeletingTx} className="flex-1 bg-white border border-gray-300 text-gray-600 py-2.5 rounded-xl font-bold text-sm active:scale-95 transition disabled:opacity-50">বাতিল</button>
                <button onClick={handleDeleteOfficerTx} disabled={isDeletingTx} className="flex-1 bg-red-600 text-white py-2.5 rounded-xl font-bold text-sm shadow-md active:scale-95 transition disabled:opacity-50 flex items-center justify-center gap-2">
                  {isDeletingTx ? <Loader2 size={16} className="animate-spin" /> : <Trash2 size={16} />} রিসাইকেল বিনে পাঠান
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {officerDocView && selectedOfficer && (
        <PersonCardDocumentModal
          title={`অফিসার ডকুমেন্ট — ${selectedOfficer.name}`}
          docTitle="অফিসার ডকুমেন্ট"
          cardTitle="অফিসার আইডি কার্ড • ডিপো"
          footerLabel="ডিপো অফিসার"
          subtitle="অফিসারের বিবরণী • ডিপো মোড"
          businessName={activeBusiness?.name || (isDemoMode ? 'ডেমো ব্যবসা' : '')}
          businessLogo={(activeBusiness as any)?.logo_url || null}
          initialView={officerDocView}
          fileBase="officer"
          onClose={() => setOfficerDocView(null)}
          person={{
            name: selectedOfficer.name || '',
            position: selectedOfficer.designation ? labelBn(selectedOfficer.designation) : 'অফিসার',
            positionEn: selectedOfficer.designation && /^[A-Za-z]/.test(selectedOfficer.designation) ? selectedOfficer.designation : 'Officer',
            photoUrl: selectedOfficer.image_url || null,
            idNumber: personIdNumber('OFC', selectedOfficer.id),
            phone: selectedOfficer.phone || null,
            rows: [
              { label: 'এনআইডি নম্বর', value: selectedOfficer.nid },
              { label: 'মোবাইল নম্বর ১', value: selectedOfficer.phone },
              ...(selectedOfficer.phone_2 ? [{ label: 'মোবাইল নম্বর ২', value: selectedOfficer.phone_2 }] : []),
              { label: 'ইমেইল', value: selectedOfficer.email },
              { label: 'ঠিকানা', value: selectedOfficer.address },
              { label: 'এলাকা / রুট', value: selectedOfficer.area },
            ],
            expiry: selectedOfficer.card_expiry || null,
            signatureUrl: selectedOfficer.director_signature_url || null,
          }}
          sections={[
            {
              title: 'কাজের তথ্য',
              rows: [
                { label: 'পদবী', value: selectedOfficer.designation ? labelBn(selectedOfficer.designation) : null },
                { label: 'রোল', value: roleLabelBn(selectedOfficer.role) },
                { label: 'স্ট্যাটাস', value: selectedOfficer.status === 'Active' ? 'সক্রিয়' : selectedOfficer.status === 'Inactive' ? 'নিষ্ক্রিয়' : selectedOfficer.status },
                { label: 'এলাকা / রুট', value: selectedOfficer.area },
                { label: 'মাসিক টার্গেট', value: `৳${formatMoney(selectedOfficer.target_amount || 0)}` },
                { label: 'কমিশন', value: `${toBangla(selectedOfficer.commission_rate || 0)}% (${commissionTypeLabelBn(selectedOfficer.commission_type)})` },
              ],
            },
          ]}
        />
      )}
    </div>
  );
}

function ToggleSwitch({ checked, onChange }: { checked: boolean, onChange: () => void }) {
  return (
    <button onClick={onChange} className={`w-7 h-4 rounded-full relative transition-colors ${checked ? 'bg-da-depotBlue' : 'bg-gray-300'}`}>
      <div className={`w-3 h-3 bg-white rounded-full absolute top-0.5 transition-all shadow-sm ${checked ? 'left-3.5' : 'left-0.5'}`}></div>
    </button>
  );
}