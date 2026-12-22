import { useState, useEffect } from 'react';
import { ModeBadge, storedAppMode, InfoTip } from '../components/ui';
import { 
  ArrowLeft, HelpCircle, Plus, Search, Building2, Truck, 
  Users, ShoppingBag, CheckCircle, FileText, X, 
  Box, AlertTriangle, Loader2, Edit3, Trash2, Phone, MessageCircle
} from 'lucide-react';
import { toBangla, toSignedMoney, normalizeWaNumber } from '../lib/utils';
import { useAppContext } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { demoCompaniesList, demoSuppliers, demoForMode } from '../lib/demoData';
import { supabase } from '../lib/supabase'; // Supabase ইমপোর্ট
import { fetchBusinessRows } from '../lib/db';
import { showAppToast } from '../components/PremiumToast';
import CompanyUploads, { emptyCompanyUploads, parseCompanyDocuments, buildCompanyDocuments, type CompanyUploadState } from '../components/CompanyUploads';
import { PersonPhotoField, DocumentFilesField } from '../components/FormKit';
import { uploadImageToSupabase, uploadPdfToUpstash, getUpstashFileUrl , uploadDocumentFiles } from '../lib/upload';

interface Props {
  onBack: () => void;
  onNavigate?: (screen: string) => void;
}

// ডাটাবেসের কলাম অনুযায়ী ইন্টারফেস
interface Company {
  id: string;
  name: string;
  commission: number;
  max_discount: number;
  contact_person: string;
  phone: string;
  phone_2?: string;
  address: string;
  notes: string;
  image_url?: string;
  documents?: string[];
}

interface Supplier {
  id: string;
  name: string;
  phone: string;
  phone_2?: string;
  address: string;
  due_balance: number; // ডাটাবেসে previous_due এর বদলে due_balance আছে
  notes: string;
}

// একজনের দুই নম্বর: নম্বর ১ (phone) ও নম্বর ২ (phone_2) আলাদা ঘরে।
// পুরনো ডাটায় এক ঘরে দুই নম্বর থাকলে (কমা/স্ল্যাশ/সেমিকোলন/স্পেস দিয়ে)
// এডিট খোলা ও কার্ড/প্রোফাইল দেখানোর সময় দুই নম্বরে ভাগ হয় — ডাটা ভাঙে না,
// দুইয়ের বেশি থাকলে বাড়তিগুলো নম্বর ২-এর ঘরেই থেকে যায়।
const splitPhones = (phone?: string | null, phone2?: string | null): { phone: string; phone_2: string } => {
  const p1 = String(phone || '').trim();
  const p2 = String(phone2 || '').trim();
  if (p2) return { phone: p1, phone_2: p2 };
  const parts = p1.split(/[,;/|\n]+/).map(x => x.trim()).filter(Boolean);
  if (parts.length > 1) return { phone: parts[0], phone_2: parts.slice(1).join(', ') };
  const found = p1.match(/(?:\+?880|0)1[3-9]\d{8}/g);
  if (found && found.length > 1) return { phone: found[0], phone_2: found.slice(1).join(', ') };
  return { phone: p1, phone_2: '' };
};
const phonesOf = (row: { phone?: string | null; phone_2?: string | null }): string[] => {
  const { phone, phone_2 } = splitPhones(row?.phone, row?.phone_2);
  return [phone, phone_2].filter(Boolean);
};
// খোঁজ: নাম/যোগাযোগকারী/নম্বর ১/নম্বর ২ — যেকোনোটা মিললেই পাওয়া যাবে।
const matchesSearch = (q: string, ...fields: (string | null | undefined)[]): boolean => {
  const query = q.trim().toLowerCase();
  if (!query) return true;
  const qDigits = query.replace(/\D/g, '');
  return fields.some(f => {
    const v = String(f || '');
    return v.toLowerCase().includes(query) || (!!qDigits && v.replace(/\D/g, '').includes(qDigits));
  });
};
// SQL ১৪ না চললে phone_2 কলাম না-ও থাকতে পারে — তখন সেভ ভাঙবে না:
// দুই নম্বর এক ঘরে (কমা দিয়ে) রেখে আবার সেভ হয়, পরে এডিটে ভাগ হয়ে আসে।
const isPhone2ColumnError = (error: any): boolean =>
  /phone_2/.test(String(error?.message || '')) && (error?.code === 'PGRST204' || error?.code === '42703' || /column/i.test(String(error?.message || '')));
const saveRowWithPhone2 = async (table: string, payload: any, editingId: string | null, businessId: string) => {
  const run = (data: any) => editingId
    ? supabase.from(table).update(data).eq('id', editingId).select('id')
    : supabase.from(table).insert([{ business_id: businessId, ...data }]).select('id');
  const first = await run(payload);
  if (!first.error) return { data: first.data, phone2Fallback: false };
  if (!isPhone2ColumnError(first.error)) throw first.error;
  const { phone_2, ...rest } = payload;
  const merged = { ...rest, phone: [payload.phone, phone_2].filter(Boolean).join(', ') };
  const second = await run(merged);
  if (second.error) throw second.error;
  return { data: second.data, phone2Fallback: true };
};


export default function CompanyPage({ onBack, onNavigate }: Props) {
  const { isDemoMode } = useAppContext();
  const { activeBusiness } = useAuth();
  // ধাপ ২: প্রোডাক্ট/ক্যাটাগরি/কোম্পানি কমন — মালিকের সব ব্যবসা।
  const allBizIds = activeBusiness?.id ? [activeBusiness.id] : []; // fix16: শপ/ডিপো সম্পূর্ণ আলাদা — শুধু সক্রিয় ব্যবসা
  const [activeTab, setActiveTab] = useState<'companies' | 'suppliers'>('companies');
  
  // ডাটাবেস ডাটা স্টেট
  const [companies, setCompanies] = useState<Company[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  
  // লোডিং স্টেট
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  
  // সার্চ স্টেট
  const [searchCompany, setSearchCompany] = useState('');
  const [searchSupplier, setSearchSupplier] = useState('');

  // মডাল স্টেট
  const [showCompanyModal, setShowCompanyModal] = useState(false);
  const [showSupplierModal, setShowSupplierModal] = useState(false);
  const [editingCompany, setEditingCompany] = useState<Company | null>(null);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ type: 'company' | 'supplier'; id: string; name: string } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // ফর্ম স্টেট
  const [companyForm, setCompanyForm] = useState({ name: '', commission: '', maxDiscount: '0', contactPerson: '', phone: '', phone_2: '', address: '', notes: '' });
  const [companyUploads, setCompanyUploads] = useState<CompanyUploadState>(emptyCompanyUploads());
  const [supplierForm, setSupplierForm] = useState({ name: '', phone: '', phone_2: '', address: '', previousDue: '0', notes: '' });
  const [supplierPhoto, setSupplierPhoto] = useState<File | null>(null);
  const [supplierDocs, setSupplierDocs] = useState<File[]>([]);

  // ==========================================
  // ১. ডাটাবেস থেকে ডাটা লোড করা
  // ==========================================
  const fetchData = async () => {
    setIsLoading(true);
    try {
      if (isDemoMode) {
        setCompanies(demoForMode(demoCompaniesList, false).map((c: any) => ({
          id: c.id, name: c.name, commission: Number(c.commission || 0),
          max_discount: Number(c.max_discount || 0), contact_person: c.contact_person || '',
          phone: c.phone || '', phone_2: c.phone_2 || '', address: c.address || '', notes: c.notes || '',
          image_url: c.image_url || '', documents: c.documents || [],
        })));
        setSuppliers(demoForMode(demoSuppliers, false).map((s: any) => ({
          id: s.id, name: s.name, phone: s.phone || '', phone_2: s.phone_2 || '', address: s.address || '',
          due_balance: Number((s as any).due_balance || 0), notes: '',
        })));
        return;
      }
      if (!activeBusiness?.id) throw new Error('ব্যবসা লোড হয়নি — আবার লগইন করে চেষ্টা করুন।');
      // ধাপ ৫: db.ts helper (একই ফিল্টার/ক্রম)।
      const [companyRows, supplierRows] = await Promise.all([
        fetchBusinessRows<any>('companies', allBizIds, { excludeDeleted: true, orderBy: 'created_at' }),
        fetchBusinessRows<any>('suppliers', activeBusiness.id, { excludeDeleted: true, orderBy: 'created_at' }),
      ]);
      setCompanies(companyRows);
      setSuppliers(supplierRows);
    } catch (error: any) {
      showAppToast('ডাটা লোড করতে সমস্যা: ' + error.message, 'error');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDemoMode, activeBusiness?.id]);

  // ==========================================
  // ২. নতুন কোম্পানি সেভ
  // ==========================================
  const openAddCompany = () => { setEditingCompany(null); setCompanyUploads(emptyCompanyUploads()); setCompanyForm({ name: '', commission: '', maxDiscount: '0', contactPerson: '', phone: '', phone_2: '', address: '', notes: '' }); setShowCompanyModal(true); };
  const openEditCompany = (c: Company) => {
    setEditingCompany(c);
    const phones = splitPhones(c.phone, c.phone_2);
    setCompanyForm({ name: c.name, commission: String(c.commission ?? ''), maxDiscount: String(c.max_discount ?? 0), contactPerson: c.contact_person || '', phone: phones.phone, phone_2: phones.phone_2, address: c.address || '', notes: c.notes || '' });
    const parsedDocs = parseCompanyDocuments(c.documents);
    setCompanyUploads({ ...emptyCompanyUploads(), existingLogo: c.image_url || '', existingDocImage: parsedDocs.docImage, existingDoc: parsedDocs.doc, existingExtraDocs: parsedDocs.extraDocs });
    setShowCompanyModal(true);
  };
  const openAddSupplier = () => { setEditingSupplier(null); setSupplierPhoto(null); setSupplierDocs([]); setSupplierForm({ name: '', phone: '', phone_2: '', address: '', previousDue: '0', notes: '' }); setShowSupplierModal(true); };
  const openEditSupplier = (sup: Supplier) => {
    setEditingSupplier(sup);
    const phones = splitPhones(sup.phone, sup.phone_2);
    setSupplierForm({ name: sup.name, phone: phones.phone, phone_2: phones.phone_2, address: sup.address || '', previousDue: String(sup.due_balance ?? 0), notes: sup.notes || '' });
    setSupplierPhoto(null); setSupplierDocs([]);
    setShowSupplierModal(true);
  };

  const handleSaveCompany = async () => {
    if (!companyForm.name.trim() || !companyForm.commission) return showAppToast('কোম্পানির নাম এবং কমিশন % আবশ্যক', 'error');
    const commission = Number(companyForm.commission);
    if (!Number.isFinite(commission) || commission < 0 || commission > 100) return showAppToast('কমিশন % ০–১০০-এর মধ্যে দিন', 'error');
    setIsSaving(true);
    try {
      let imageUrl = companyUploads.existingLogo;
      let docImage = companyUploads.existingDocImage;
      let docKey = companyUploads.existingDoc;
      let extraDocs = [...(companyUploads.existingExtraDocs || [])];
      if (isDemoMode) {
        if (companyUploads.logoFile) imageUrl = URL.createObjectURL(companyUploads.logoFile);
        if (companyUploads.docImageFile) docImage = URL.createObjectURL(companyUploads.docImageFile);
        if (companyUploads.docFile) docKey = URL.createObjectURL(companyUploads.docFile);
        extraDocs = [...extraDocs, ...(companyUploads.extraDocFiles || []).map(f => URL.createObjectURL(f))];
      } else {
        if (companyUploads.logoFile) imageUrl = await uploadImageToSupabase(companyUploads.logoFile, 'companies');
        if (companyUploads.docImageFile) docImage = await uploadImageToSupabase(companyUploads.docImageFile, 'companies_docs');
        if (companyUploads.docFile) docKey = (await uploadPdfToUpstash(companyUploads.docFile)).fileKey;
        if ((companyUploads.extraDocFiles || []).length) {
          extraDocs = [...extraDocs, ...(await uploadDocumentFiles(companyUploads.extraDocFiles, 'companies_docs'))];
        }
      }
      const phones = splitPhones(companyForm.phone, companyForm.phone_2);
      const payload = {
        image_url: imageUrl,
        documents: buildCompanyDocuments(docImage, docKey, extraDocs),
        name: companyForm.name.trim(),
        commission,
        max_discount: Math.min(100, Math.max(0, Number(companyForm.maxDiscount) || 0)),
        contact_person: companyForm.contactPerson,
        phone: phones.phone,
        phone_2: phones.phone_2,
        address: companyForm.address,
        notes: companyForm.notes
      };
      let phone2Fallback = false;
      if (isDemoMode) {
        const row: Company = { id: editingCompany ? editingCompany.id : Date.now().toString(), ...payload };
        setCompanies(prev => editingCompany ? prev.map(c => c.id === editingCompany.id ? row : c) : [row, ...prev]);
        // এই পেজে আলাদা কোম্পানি-পেমেন্ট UI নেই (পেমেন্ট ডিপো
        // কোম্পানি পেজে/বাকির খাতায়) — তাই ডেমো সেভ store-এ
        // write-through করা হয়, যাতে কোম্পানির বাকি/পেমেন্টের
        // হিসাব সব পেজে একই থাকে। বাকি (due_balance) এডিটে বদলায় না।
        const storeCompany: any = demoCompaniesList.find((c: any) => String(c.id) === String(row.id));
        if (storeCompany) Object.assign(storeCompany, row);
        else demoCompaniesList.unshift({ ...row, is_depot: false, due_balance: 0 } as any);
      } else {
        if (!activeBusiness?.id) throw new Error('ব্যবসা লোড হয়নি — সেভ করা যাবে না।');
        const saved = await saveRowWithPhone2('companies', payload, editingCompany?.id || null, activeBusiness.id);
        phone2Fallback = saved.phone2Fallback;
        if (!saved.data || saved.data.length === 0) throw new Error('সেভ হয়নি — রেকর্ড পাওয়া যায়নি বা অনুমতি নেই।');
        await fetchData();
      }
      showAppToast((editingCompany ? 'কোম্পানি এডিট সেভ হয়েছে!' : (isDemoMode ? 'কোম্পানি সেভ হয়েছে (ডেমো)!' : 'কোম্পানি সফলভাবে সেভ হয়েছে!')) + (phone2Fallback ? ' তবে নম্বর ২ আলাদা ঘরে সেভ হতে SQL ১৪ চালান — আপাতত দুই নম্বর এক ঘরেই রাখা হয়েছে, হারায়নি।' : ''), 'success');
      setShowCompanyModal(false); setEditingCompany(null);
      setCompanyForm({ name: '', commission: '', maxDiscount: '0', contactPerson: '', phone: '', phone_2: '', address: '', notes: '' });
    } catch (error: any) {
      showAppToast('সেভ করতে সমস্যা হয়েছে: ' + error.message, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  // ==========================================
  const handleSaveSupplier = async () => {
    if (!supplierForm.name.trim()) return showAppToast('সাপ্লায়ারের নাম আবশ্যক', 'error');
    setIsSaving(true);
    try {
      const phones = splitPhones(supplierForm.phone, supplierForm.phone_2);
      let imageUrl = (editingSupplier as any)?.image_url || '';
      let documents: string[] = Array.isArray((editingSupplier as any)?.documents) ? [...(editingSupplier as any).documents] : [];
      if (isDemoMode) {
        if (supplierPhoto) imageUrl = URL.createObjectURL(supplierPhoto);
        documents = [...documents, ...supplierDocs.map(f => f.name)];
      } else {
        if (supplierPhoto) imageUrl = await uploadImageToSupabase(supplierPhoto, 'suppliers');
        if (supplierDocs.length) documents = [...documents, ...(await uploadDocumentFiles(supplierDocs, 'suppliers_docs'))];
      }
      const payload = {
        name: supplierForm.name.trim(),
        phone: phones.phone,
        phone_2: phones.phone_2,
        address: supplierForm.address,
        due_balance: toSignedMoney(supplierForm.previousDue),
        notes: supplierForm.notes,
        image_url: imageUrl,
        documents,
      };
      let phone2Fallback = false;
      if (isDemoMode) {
        const row: Supplier = { id: editingSupplier ? editingSupplier.id : Date.now().toString(), ...payload };
        setSuppliers(prev => editingSupplier ? prev.map(x => x.id === editingSupplier.id ? row : x) : [row, ...prev]);
        // store-এ write-through (উপরের কোম্পানি সেভের মতোই) —
        // সাপ্লায়ারের বাকি বাকির খাতা/ক্যাশবক্সের হিসাবের সঙ্গে মেলে।
        const storeSupplier: any = demoSuppliers.find((s: any) => String(s.id) === String(row.id));
        if (storeSupplier) Object.assign(storeSupplier, row);
        else demoSuppliers.unshift({ ...row, is_depot: false } as any);
      } else {
        if (!activeBusiness?.id) throw new Error('ব্যবসা লোড হয়নি — সেভ করা যাবে না।');
        const saved = await saveRowWithPhone2('suppliers', payload, editingSupplier?.id || null, activeBusiness.id);
        phone2Fallback = saved.phone2Fallback;
        if (!saved.data || saved.data.length === 0) throw new Error('সেভ হয়নি — রেকর্ড পাওয়া যায়নি বা অনুমতি নেই।');
        await fetchData();
      }
      showAppToast((editingSupplier ? 'সাপ্লায়ার এডিট সেভ হয়েছে!' : (isDemoMode ? 'সাপ্লায়ার সেভ হয়েছে (ডেমো)!' : 'সাপ্লায়ার সফলভাবে সেভ হয়েছে!')) + (phone2Fallback ? ' তবে নম্বর ২ আলাদা ঘরে সেভ হতে SQL ১৪ চালান — আপাতত দুই নম্বর এক ঘরেই রাখা হয়েছে, হারায়নি।' : ''), 'success');
      setShowSupplierModal(false); setEditingSupplier(null);
      setSupplierPhoto(null); setSupplierDocs([]);
      setSupplierForm({ name: '', phone: '', phone_2: '', address: '', previousDue: '0', notes: '' });
    } catch (error: any) {
      showAppToast('সেভ করতে সমস্যা হয়েছে: ' + error.message, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  // মুছা: soft-delete (deleted_at) — তালিকা fetch-এ বাদ পড়ে সঙ্গে
  // সঙ্গে সরে যায়। কলাম এখনো না থাকলে (SQL চলেনি) স্থায়ী মুছা,
  // যাতে টেস্ট এন্ট্রি আটকে না থাকে; বার্তায় স্পষ্ট বলা হয়।
  const handleDelete = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setIsDeleting(true);
    try {
      let soft = true;
      if (isDemoMode) {
        if (target.type === 'company') {
          setCompanies(prev => prev.filter(c => c.id !== target.id));
          const idx = demoCompaniesList.findIndex((c: any) => String(c.id) === String(target.id));
          if (idx >= 0) demoCompaniesList.splice(idx, 1);
        } else {
          setSuppliers(prev => prev.filter(x => x.id !== target.id));
          const idx = demoSuppliers.findIndex((s: any) => String(s.id) === String(target.id));
          if (idx >= 0) demoSuppliers.splice(idx, 1);
        }
      } else {
        if (!activeBusiness?.id) throw new Error('ব্যবসা লোড হয়নি — মোছা যাবে না।');
        const table = target.type === 'company' ? 'companies' : 'suppliers';
        const { data, error } = await supabase.from(table).update({ deleted_at: new Date().toISOString() }).eq('id', target.id).select('id');
        if (!error && (!data || data.length === 0)) throw new Error('রেকর্ডটি মোছা যায়নি — হয় আগেই মোছা, নয় অনুমতি নেই।');
        if (error) {
          if (/deleted_at/.test(String(error.message || '')) || error.code === 'PGRST204' || error.code === '42703') {
            throw new Error('রিসাইকেল বিনের ব্যবস্থা এখনো চালু হয়নি — SQL ১১ চালান, তারপর ডিলিট হবে। স্থায়ীভাবে মোছা হয়নি।');
          } else throw error;
        }
        if (target.type === 'company') setCompanies(prev => prev.filter(c => c.id !== target.id));
        else setSuppliers(prev => prev.filter(x => x.id !== target.id));
      }
      setDeleteTarget(null);
      // ডিলিট এডিট ফর্মের ভিতর থেকে হয় — মুছা শেষে এডিট মোডালও বন্ধ।
      if (target.type === 'company') { setShowCompanyModal(false); setEditingCompany(null); }
      else { setShowSupplierModal(false); setEditingSupplier(null); }
      showAppToast(soft ? `"${target.name}" মুছে ফেলা হয়েছে — তালিকা থেকে সরে গেছে।` : `"${target.name}" রিসাইকেল বিনে গেছে।`, 'success');
    } catch (error: any) {
      showAppToast('মুছতে সমস্যা: ' + error.message, 'error');
    } finally { setIsDeleting(false); }
  };

  const viewDoc = async (doc: string) => {
    try {
      const url = doc.startsWith('http') || doc.startsWith('blob:') ? doc : await getUpstashFileUrl(doc);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err: any) { showAppToast('ফাইল দেখতে সমস্যা হয়েছে: ' + err.message, 'error'); }
  };

  // ফিল্টার
  const filteredCompanies = companies.filter(c => matchesSearch(searchCompany, c.name, c.contact_person, c.phone, c.phone_2));
  const filteredSuppliers = suppliers.filter(s => matchesSearch(searchSupplier, s.name, s.phone, s.phone_2));

  return (
    <div className="h-[100dvh] bg-da-depotBg text-da-textDark font-serif flex flex-col overflow-hidden w-full relative">
      
      {/* হেডার */}
      <header className="bg-da-depotNavy text-white shadow-md shrink-0 z-40">
        <div className="px-3 py-2.5 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button onClick={onBack} className="p-1.5 bg-white/10 rounded-lg hover:bg-white/20 transition"><ArrowLeft size={20} /></button>
            <div>
              <div className="flex items-center gap-2"><h1 className="font-bold text-lg leading-tight">কোম্পানি ও সাপ্লায়ার</h1><ModeBadge mode={storedAppMode()} /></div>
              
            </div>
          </div>
          <button onClick={() => showAppToast('কোম্পানি ও সাপ্লায়ার এখানে পরিচালনা করুন।', 'success')} className="p-1.5 bg-white/10 rounded-lg hover:bg-white/20 transition"><HelpCircle size={18} /></button>
        </div>

        {/* ট্যাবসমূহ */}
        <div className="flex px-2 pt-1">
          <button onClick={() => setActiveTab('companies')} className={`flex-1 py-2 text-sm font-bold border-b-2 transition flex justify-center items-center gap-1.5 ${activeTab === 'companies' ? 'border-white text-white' : 'border-transparent text-white/60'}`}>
            <Building2 size={16}/> কোম্পানি
          </button>
          <button onClick={() => setActiveTab('suppliers')} className={`flex-1 py-2 text-sm font-bold border-b-2 transition flex justify-center items-center gap-1.5 ${activeTab === 'suppliers' ? 'border-white text-white' : 'border-transparent text-white/60'}`}>
            <Truck size={16}/> সাপ্লায়ার
          </button>
          <button onClick={() => onNavigate?.('stock')} className="flex-1 py-2 text-sm font-bold border-b-2 border-transparent text-white/60 transition flex justify-center items-center gap-1.5">
            <Box size={16}/> স্টক
          </button>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto p-3 flex flex-col gap-3 pb-6 max-w-3xl w-full mx-auto">
        
        {/* গ্লোবাল লোডিং স্টেট */}
        {isLoading && (
          <div className="flex-1 flex flex-col items-center justify-center mt-20">
            <Loader2 size={40} className="text-da-depotBlue animate-spin mb-4" />
            <p className="text-sm font-bold text-gray-500">ডাটা লোড হচ্ছে...</p>
          </div>
        )}

        {!isLoading && (
          <>
            {/* ================= ১. কোম্পানি ট্যাব ================= */}
            {activeTab === 'companies' && (
              <div className="flex flex-col gap-3 animate-in fade-in duration-200">
                <div className="flex justify-between items-center">
                  <div className="flex items-center gap-1">
                    <h2 className="font-black text-xl text-da-textDark">কোম্পানি</h2>
                    <InfoTip text="ডিলার কোম্পানি এবং কমিশন নিয়মাবলী পরিচালনা করুন।" />
                  </div>
                </div>

                <button onClick={openAddCompany} className="w-fit bg-da-depotBlue text-white px-4 py-2 rounded-lg font-bold text-sm shadow-md flex items-center gap-1.5 active:scale-95 transition">
                  <Plus size={16}/> নতুন কোম্পানি
                </button>

                <div className="relative mt-2">
                  <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input type="text" placeholder="কোম্পানি খুঁজুন..." value={searchCompany} onChange={e => setSearchCompany(e.target.value)} className="w-full bg-white border border-gray-300 rounded-xl pl-9 pr-3 py-2.5 text-sm outline-none focus:border-da-depotBlue shadow-sm" />
                </div>

                {filteredCompanies.length === 0 ? (
                  <div className="border-2 border-dashed border-gray-300 rounded-xl p-8 flex flex-col items-center justify-center text-center mt-4">
                    <Building2 size={40} className="text-gray-300 mb-3" />
                    <h3 className="font-bold text-gray-700 text-base">কোনো কোম্পানি যুক্ত করা হয়নি</h3>
                    <button onClick={openAddCompany} className="mt-4 bg-da-depotBlue text-white px-5 py-2 rounded-lg font-bold text-sm shadow-md active:scale-95 transition">নতুন কোম্পানি</button>
                  </div>
                ) : (
                  <div className="flex flex-col gap-2 mt-2">
                    {filteredCompanies.map(c => (
                      <div key={c.id} className="bg-white border border-gray-200 rounded-xl p-3 shadow-sm">
                        <div className="flex items-center gap-2">
                          {c.image_url && <img src={c.image_url} alt={`${c.name} লোগো`} className="w-10 h-10 object-cover rounded-lg border border-gray-200" />}
                          <h3 className="font-bold text-sm text-gray-800">{c.name}</h3>
                        </div>
                        {(c.documents || []).length > 0 && (
                          <div className="flex gap-1.5 mt-2 flex-wrap">
                            {(c.documents || []).map((doc, idx) => {
                              const isImg = String(doc).startsWith('img:');
                              const value = String(doc).replace(/^(img|doc):/, '');
                              return isImg
                                ? <button key={idx} onClick={() => viewDoc(value)}><img src={value} alt="কাগজপত্রের ছবি" className="w-12 h-12 object-cover rounded-lg border border-gray-200" /></button>
                                : <button key={idx} onClick={() => viewDoc(value)} className="text-[11px] font-bold text-da-depotBlue bg-da-depotBlue/10 px-2 py-1 rounded-md">ডকুমেন্ট দেখুন</button>;
                            })}
                          </div>
                        )}
                        <div className="flex gap-4 mt-1 text-xs text-gray-600">
                          <span>কমিশন: {toBangla(c.commission || 0)}%</span>
                          <span>সর্বোচ্চ ডিসকাউন্ট: {toBangla(c.max_discount || 0)}%</span>
                        </div>
                        {/* যোগাযোগকারীর নামসহ দুই নম্বর — দুটোতেই কল/WhatsApp */}
                        {phonesOf(c).length > 0 ? (
                          <div className="flex flex-col gap-1 mt-2">
                            {phonesOf(c).map((num, idx) => {
                              const wa = normalizeWaNumber(num);
                              return (
                                <div key={idx} className="flex items-center gap-1.5 text-xs text-gray-700">
                                  <Phone size={12} className="text-da-depotBlue shrink-0" />
                                  <span className="flex-1 min-w-0 truncate font-bold">{c.contact_person ? `${c.contact_person} — ` : ''}{num}</span>
                                  <a href={`tel:${num}`} className="flex items-center gap-1 text-[11px] font-bold text-white bg-da-green px-2 py-1 rounded-md shrink-0 active:scale-95 transition"><Phone size={11}/> কল</a>
                                  {wa && <a href={`https://wa.me/${wa}`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-[11px] font-bold text-white bg-emerald-600 px-2 py-1 rounded-md shrink-0 active:scale-95 transition"><MessageCircle size={11}/> WhatsApp</a>}
                                </div>
                              );
                            })}
                          </div>
                        ) : c.contact_person ? <p className="text-xs text-gray-600 mt-1">যোগাযোগকারী: {c.contact_person}</p> : null}
                        <div className="flex gap-1.5 mt-2">
                          <button onClick={() => openEditCompany(c)} className="flex items-center gap-1 text-da-depotBlue bg-da-depotBlue/10 px-2 py-1 rounded-md text-[11px] font-bold active:scale-95 transition"><Edit3 size={12}/> এডিট</button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* ================= ২. সাপ্লায়ার ট্যাব ================= */}
            {activeTab === 'suppliers' && (
              <div className="flex flex-col gap-3 animate-in fade-in duration-200">
                <div className="flex justify-between items-center">
                  <div>
                    <h2 className="font-black text-xl text-da-textDark">সাপ্লায়ার</h2>
                    <InfoTip text="সাপ্লায়ার প্রোফাইল, ক্রয়, বাকি এবং পেমেন্ট পরিচালনা করুন।" />
                  </div>
                </div>

                <div className="flex gap-2">
                  <button onClick={() => onNavigate?.('stock')} className="flex-1 bg-white border border-gray-300 text-gray-700 py-2 rounded-lg font-bold text-sm shadow-sm flex items-center justify-center gap-1 active:scale-95 transition">
                    <Box size={16}/> স্টক দেখুন
                  </button>
                  <button onClick={openAddSupplier} className="flex-1 bg-da-depotBlue text-white py-2 rounded-lg font-bold text-sm shadow-md flex items-center justify-center gap-1 active:scale-95 transition">
                    <Plus size={16}/> সাপ্লায়ার যোগ করুন
                  </button>
                </div>

                {/* স্ট্যাটাস গ্রিড */}
                <div className="grid grid-cols-2 lg:grid-cols-3 gap-2 mt-1">
                  <div className="bg-white border border-gray-200 rounded-xl p-2.5 shadow-sm flex flex-col gap-1">
                    <div className="flex items-center gap-1.5 text-xs text-gray-600 font-bold"><Users size={14} className="text-da-depotBlue"/> মোট সাপ্লায়ার</div>
                    <span className="font-black text-lg text-gray-800">{toBangla(suppliers.length)}</span>
                  </div>
                  <div className="bg-white border border-gray-200 rounded-xl p-2.5 shadow-sm flex flex-col gap-1">
                    <div className="flex items-center gap-1.5 text-xs text-gray-600 font-bold"><ShoppingBag size={14} className="text-da-depotBlue"/> মোট ক্রয়</div>
                    <span className="font-black text-lg text-gray-800">৳ {toBangla(0)}</span>
                  </div>
                  <div className="bg-white border border-gray-200 rounded-xl p-2.5 shadow-sm flex flex-col gap-1">
                    <div className="flex items-center gap-1.5 text-xs text-gray-600 font-bold"><CheckCircle size={14} className="text-green-500"/> মোট পরিশোধ</div>
                    <span className="font-black text-lg text-green-600">৳ {toBangla(0)}</span>
                  </div>
                  <div className="bg-white border border-gray-200 rounded-xl p-2.5 shadow-sm flex flex-col gap-1">
                    <div className="flex items-center gap-1.5 text-xs text-gray-600 font-bold"><FileText size={14} className="text-red-500"/> মোট বাকি</div>
                    <span className="font-black text-lg text-red-600">৳ {toBangla(0)}</span>
                  </div>
                </div>

                <div className="relative mt-1">
                  <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input type="text" placeholder="সাপ্লায়ারের নাম বা ফোন দিয়ে খুঁজুন..." value={searchSupplier} onChange={e => setSearchSupplier(e.target.value)} className="w-full bg-white border border-gray-300 rounded-xl pl-9 pr-3 py-2.5 text-sm outline-none focus:border-da-depotBlue shadow-sm" />
                </div>

                {filteredSuppliers.length === 0 ? (
                  <div className="border-2 border-dashed border-gray-300 rounded-xl p-8 flex flex-col items-center justify-center text-center mt-2">
                    <Truck size={40} className="text-gray-300 mb-3" />
                    <h3 className="font-bold text-gray-700 text-base">কোনো সাপ্লায়ার পাওয়া যায়নি</h3>
                    <p className="text-xs text-gray-500 mt-1 mb-4">ক্রয় এবং বাকির হিসাব রাখতে সাপ্লায়ার যুক্ত করুন।</p>
                    <button onClick={openAddSupplier} className="bg-da-depotBlue text-white px-5 py-2 rounded-lg font-bold text-sm shadow-md active:scale-95 transition flex items-center gap-1"><Plus size={16}/> প্রথম সাপ্লায়ার যোগ করুন</button>
                  </div>
                ) : (
                  <div className="flex flex-col gap-2 mt-1">
                    {filteredSuppliers.map(s => (
                      <div key={s.id} className="bg-white border border-gray-200 rounded-xl p-3 shadow-sm">
                        <h3 className="font-bold text-sm text-gray-800">{s.name}</h3>
                        {Number(s.due_balance) !== 0 && <p className="text-xs text-gray-600 mt-1">{Number(s.due_balance) > 0 ? `বাকি: ৳${toBangla(Number(s.due_balance))}` : `অগ্রিম: ৳${toBangla(Math.abs(Number(s.due_balance)))}`}</p>}
                        {/* দুই নম্বরই — দুটোতেই কল/WhatsApp */}
                        {phonesOf(s).length > 0 ? (
                          <div className="flex flex-col gap-1 mt-2">
                            {phonesOf(s).map((num, idx) => {
                              const wa = normalizeWaNumber(num);
                              return (
                                <div key={idx} className="flex items-center gap-1.5 text-xs text-gray-700">
                                  <Phone size={12} className="text-da-depotBlue shrink-0" />
                                  <span className="flex-1 min-w-0 truncate font-bold">{s.name} — {num}</span>
                                  <a href={`tel:${num}`} className="flex items-center gap-1 text-[11px] font-bold text-white bg-da-green px-2 py-1 rounded-md shrink-0 active:scale-95 transition"><Phone size={11}/> কল</a>
                                  {wa && <a href={`https://wa.me/${wa}`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-[11px] font-bold text-white bg-emerald-600 px-2 py-1 rounded-md shrink-0 active:scale-95 transition"><MessageCircle size={11}/> WhatsApp</a>}
                                </div>
                              );
                            })}
                          </div>
                        ) : <p className="text-xs text-gray-600 mt-1">ফোন নেই</p>}
                        <div className="flex gap-1.5 mt-2">
                          <button onClick={() => openEditSupplier(s)} className="flex items-center gap-1 text-da-depotBlue bg-da-depotBlue/10 px-2 py-1 rounded-md text-[11px] font-bold active:scale-95 transition"><Edit3 size={12}/> এডিট</button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

          </>
        )}
      </main>

      {/* ================= মডাল: নতুন কোম্পানি ================= */}
      {showCompanyModal && (
        <div className="fixed inset-0 bg-black/50 z-[100] flex justify-center items-end sm:items-center backdrop-blur-sm">
          <div className="bg-da-depotBg w-full h-[85dvh] sm:h-auto sm:max-h-[90vh] sm:max-w-md lg:max-w-2xl sm:rounded-2xl rounded-t-2xl overflow-hidden flex flex-col shadow-2xl animate-in slide-in-from-bottom duration-300">
            <div className="bg-da-depotNavy p-4 flex justify-between items-center text-white shrink-0">
              <h2 className="font-bold text-base">{editingCompany ? 'কোম্পানি এডিট করুন' : 'নতুন কোম্পানি যুক্ত করুন'}</h2>
              <button onClick={() => setShowCompanyModal(false)} className="p-1 bg-white/10 rounded-full hover:bg-white/20"><X size={18}/></button>
            </div>
            
            <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3">
              <CompanyUploads part="logo" value={companyUploads} onChange={setCompanyUploads} onViewDoc={viewDoc} />
              <div>
                <label className="text-xs font-bold text-gray-700 mb-1 block">কোম্পানির নাম <span className="text-red-500">*</span></label>
                <input type="text" value={companyForm.name} onChange={e => setCompanyForm({...companyForm, name: e.target.value})} className="w-full bg-white border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" />
              </div>
              <div>
                <label className="text-xs font-bold text-gray-700 mb-1 block">যোগাযোগকারীর নাম</label>
                <input type="text" value={companyForm.contactPerson} onChange={e => setCompanyForm({...companyForm, contactPerson: e.target.value})} className="w-full bg-white border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-bold text-gray-700 mb-1 block">যোগাযোগকারীর মোবাইল নম্বর ১</label>
                  <input type="tel" inputMode="numeric" value={companyForm.phone} onChange={e => setCompanyForm({...companyForm, phone: e.target.value})} placeholder="017XXXXXXXX" className="w-full bg-white border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" />
                </div>
                <div>
                  <label className="text-xs font-bold text-gray-700 mb-1 block">যোগাযোগকারীর মোবাইল নম্বর ২</label>
                  <input type="tel" inputMode="numeric" value={companyForm.phone_2} onChange={e => setCompanyForm({...companyForm, phone_2: e.target.value})} placeholder="018XXXXXXXX" className="w-full bg-white border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" />
                </div>
              </div>
              <div>
                <label className="text-xs font-bold text-gray-700 mb-1 block">কমিশন শতাংশ (%) <span className="text-red-500">*</span></label>
                <input type="number" value={companyForm.commission} onChange={e => setCompanyForm({...companyForm, commission: e.target.value})} className="w-full bg-white border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" />
              </div>
              <div>
                <label className="text-xs font-bold text-gray-700 mb-1 block">সর্বোচ্চ ডিসকাউন্ট শতাংশ (%)</label>
                <input type="number" value={companyForm.maxDiscount} onChange={e => setCompanyForm({...companyForm, maxDiscount: e.target.value})} className="w-full bg-white border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" />
              </div>
              <div>
                <label className="text-xs font-bold text-gray-700 mb-1 block">ঠিকানা</label>
                <input type="text" value={companyForm.address} onChange={e => setCompanyForm({...companyForm, address: e.target.value})} className="w-full bg-white border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" />
              </div>
              <div>
                <label className="text-xs font-bold text-gray-700 mb-1 block">নোট</label>
                <textarea value={companyForm.notes} onChange={e => setCompanyForm({...companyForm, notes: e.target.value})} className="w-full bg-white border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue min-h-[60px]" />
              </div>
              <CompanyUploads part="docs" value={companyUploads} onChange={setCompanyUploads} onViewDoc={viewDoc} />
            </div>

            <div className="p-3 bg-white border-t border-gray-200 shrink-0 flex gap-2">
              {editingCompany && <button onClick={() => setDeleteTarget({ type: 'company', id: editingCompany.id, name: editingCompany.name })} className="flex-1 bg-red-50 text-red-600 py-2.5 rounded-xl font-bold flex justify-center items-center gap-1.5 active:scale-95 transition"><Trash2 size={15}/> মুছুন</button>}
              <button onClick={() => setShowCompanyModal(false)} className="flex-1 bg-gray-200 text-gray-700 py-2.5 rounded-xl font-bold">বাতিল</button>
              <button onClick={handleSaveCompany} disabled={isSaving} className="flex-1 bg-da-depotBlue text-white py-2.5 rounded-xl font-bold shadow-md flex justify-center items-center gap-2">
                {isSaving ? <><Loader2 size={18} className="animate-spin"/> সেভ হচ্ছে...</> : 'সেভ করুন'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= মডাল: নতুন সাপ্লায়ার ================= */}
      {showSupplierModal && (
        <div className="fixed inset-0 bg-black/50 z-[100] flex justify-center items-end sm:items-center backdrop-blur-sm">
          <div className="bg-da-depotBg w-full h-[85dvh] sm:h-auto sm:max-h-[90vh] sm:max-w-md lg:max-w-2xl sm:rounded-2xl rounded-t-2xl overflow-hidden flex flex-col shadow-2xl animate-in slide-in-from-bottom duration-300">
            <div className="bg-da-depotNavy p-4 flex justify-between items-center text-white shrink-0">
              <h2 className="font-bold text-base">{editingSupplier ? 'সাপ্লায়ার এডিট করুন' : 'সাপ্লায়ার যুক্ত করুন'}</h2>
              <button onClick={() => setShowSupplierModal(false)} className="p-1 bg-white/10 rounded-full hover:bg-white/20"><X size={18}/></button>
            </div>
            
            <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3">
              <PersonPhotoField label="সাপ্লায়ারের ছবি" file={supplierPhoto}
                existingUrl={(editingSupplier as any)?.image_url || ''} onChange={setSupplierPhoto} />
              <div>
                <label className="text-xs font-bold text-gray-700 mb-1 block">সাপ্লায়ারের নাম <span className="text-red-500">*</span></label>
                <input type="text" value={supplierForm.name} onChange={e => setSupplierForm({...supplierForm, name: e.target.value})} placeholder="যেমন: রহিম এন্টারপ্রাইজ" className="w-full bg-white border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-bold text-gray-700 mb-1 block">মোবাইল নম্বর ১</label>
                  <input type="tel" inputMode="numeric" value={supplierForm.phone} onChange={e => setSupplierForm({...supplierForm, phone: e.target.value})} placeholder="017XXXXXXXX" className="w-full bg-white border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" />
                </div>
                <div>
                  <label className="text-xs font-bold text-gray-700 mb-1 block">মোবাইল নম্বর ২</label>
                  <input type="tel" inputMode="numeric" value={supplierForm.phone_2} onChange={e => setSupplierForm({...supplierForm, phone_2: e.target.value})} placeholder="018XXXXXXXX" className="w-full bg-white border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" />
                </div>
              </div>
              <div>
                <label className="text-xs font-bold text-gray-700 mb-1 block">ঠিকানা</label>
                <input type="text" value={supplierForm.address} onChange={e => setSupplierForm({...supplierForm, address: e.target.value})} placeholder="এলাকা / মার্কেট / শহর" className="w-full bg-white border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" />
              </div>
              <div>
                <label className="text-xs font-bold text-gray-700 mb-1 block">পূর্বের বাকি / প্রারম্ভিক ব্যালেন্স</label>
                <input type="number" value={supplierForm.previousDue} onChange={e => setSupplierForm({...supplierForm, previousDue: e.target.value})} className="w-full bg-white border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" />
              </div>
              <div>
                <label className="text-xs font-bold text-gray-700 mb-1 block">নোট</label>
                <textarea value={supplierForm.notes} onChange={e => setSupplierForm({...supplierForm, notes: e.target.value})} placeholder="অতিরিক্ত বিবরণ বা নোট" className="w-full bg-white border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue min-h-[60px]" />
              </div>
              <DocumentFilesField files={supplierDocs} onChange={setSupplierDocs}
                existingCount={Array.isArray((editingSupplier as any)?.documents) ? (editingSupplier as any).documents.length : 0} />
            </div>

            <div className="p-3 bg-white border-t border-gray-200 shrink-0 flex gap-2">
              {editingSupplier && <button onClick={() => setDeleteTarget({ type: 'supplier', id: editingSupplier.id, name: editingSupplier.name })} className="flex-1 bg-red-50 text-red-600 py-2.5 rounded-xl font-bold flex justify-center items-center gap-1.5 active:scale-95 transition"><Trash2 size={15}/> মুছুন</button>}
              <button onClick={() => setShowSupplierModal(false)} className="flex-1 bg-gray-200 text-gray-700 py-2.5 rounded-xl font-bold">বাতিল</button>
              <button onClick={handleSaveSupplier} disabled={isSaving} className="flex-1 bg-da-depotBlue text-white py-2.5 rounded-xl font-bold shadow-md flex justify-center items-center gap-2">
                {isSaving ? <><Loader2 size={18} className="animate-spin"/> সেভ হচ্ছে...</> : 'সাপ্লায়ার তৈরি করুন'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= মডাল: মুছা নিশ্চিতকরণ ================= */}
      {deleteTarget && (
        <div className="fixed inset-0 bg-black/60 z-[110] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-2xl w-full max-w-xs overflow-hidden shadow-2xl">
            <div className="p-5 text-center">
              <div className="w-14 h-14 bg-red-50 rounded-full flex items-center justify-center mx-auto mb-3">
                <AlertTriangle size={26} className="text-red-600" />
              </div>
              <h3 className="font-bold text-base text-gray-800 mb-1">{deleteTarget.type === 'company' ? 'কোম্পানি মুছবেন?' : 'সাপ্লায়ার মুছবেন?'}</h3>
              <p className="text-xs text-gray-500">"{deleteTarget.name}" তালিকা থেকে সরে যাবে। নিশ্চিত হলে মুছুন চাপুন।</p>
            </div>
            <div className="p-3 border-t bg-gray-50 flex gap-2">
              <button onClick={() => setDeleteTarget(null)} disabled={isDeleting} className="flex-1 bg-white border border-gray-300 text-gray-700 py-2 rounded-xl font-bold disabled:opacity-50">বাতিল</button>
              <button onClick={handleDelete} disabled={isDeleting} className="flex-1 bg-red-600 text-white py-2 rounded-xl font-bold shadow-md flex justify-center items-center gap-1.5 disabled:opacity-60">
                {isDeleting ? <Loader2 size={14} className="animate-spin"/> : <Trash2 size={14}/>} মুছুন
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}