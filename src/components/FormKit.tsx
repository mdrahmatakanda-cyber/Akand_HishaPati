// src/components/FormKit.tsx — সব ফর্মের যৌথ অংশ (2026-12-22, Hazrat):
//  • নিজের ছবি ফর্মের সবার উপরে প্রথমে (PersonPhotoField)
//  • সবার নিচে ডকুমেন্ট ছবি/PDF, একাধিক ফাইল (DocumentFilesField)
//  • মাধ্যম ব্যাংক হলে ব্যাংক বাছাই + নতুন ব্যাংক যোগ (BankSelect)
//  • এনআইডি কার্ড স্ক্যান করে ঘরে বসানো (NidScanField)
// ফর্মে শুধু অপশনের নাম — ব্যাখ্যা/সতর্কবার্তা ⓘ (InfoTip)-এর ভিতরে।
import { useEffect, useRef, useState } from 'react';
import { Camera, FileText, Image as ImageIcon, Loader2, Plus, ScanLine, Trash2, User, X } from 'lucide-react';
import { InfoTip } from './ui';
import { showAppToast } from './PremiumToast';
import { addBankName, fetchBankNames, mergeBankNames, isDefaultBank, renameBankName, deleteBankName } from '../lib/banks';
import { scanNidCard, type NidScanResult } from '../lib/nidScan';
import { toBangla } from '../lib/utils';

export const formInputClass = 'w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue bg-white';
export const formLabelClass = 'text-[11px] font-bold text-da-textMuted mb-1 flex items-center gap-1';

/** লেবেল + প্রয়োজনে ⓘ — ব্যাখ্যা সরাসরি ফর্মে নয়। */
export function FormLabel({ children, info, infoTitle }: {
  children: React.ReactNode; info?: string; infoTitle?: string;
}) {
  return (
    <label className={formLabelClass}>
      <span>{children}</span>
      {info && <InfoTip title={infoTitle || 'তথ্য'} text={info} />}
    </label>
  );
}

/** নিজের ছবি — ফর্মের সবার উপরে। */
export function PersonPhotoField({ label, file, existingUrl, onChange, onRemoveExisting }: {
  label: string;
  file: File | null;
  existingUrl?: string | null;
  onChange: (file: File | null) => void;
  onRemoveExisting?: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const preview = file ? URL.createObjectURL(file) : (existingUrl || '');
  return (
    <div className="flex flex-col items-center gap-1.5">
      <button type="button" onClick={() => inputRef.current?.click()}
        className="relative w-24 h-24 rounded-full border-2 border-dashed border-da-cardBorder bg-da-depotBg overflow-hidden flex items-center justify-center text-da-textMuted active:scale-95 transition"
        aria-label={label}>
        {preview
          ? <img src={preview} alt="" className="w-full h-full object-cover" />
          : <User size={40} />}
        <span className="absolute bottom-0 inset-x-0 bg-black/45 text-white text-[11px] font-bold py-0.5 flex items-center justify-center gap-1">
          <Camera size={11} /> ছবি
        </span>
      </button>
      <span className="text-[11px] font-bold text-da-textMuted">{label}</span>
      {(file || existingUrl) && (
        <button type="button" className="text-[11px] font-bold text-da-red flex items-center gap-1"
          onClick={() => { if (file) onChange(null); else onRemoveExisting?.(); }}>
          <Trash2 size={11} /> ছবি সরান
        </button>
      )}
      <input type="file" ref={inputRef} accept="image/*" className="hidden"
        onChange={e => { onChange(e.target.files?.[0] || null); e.target.value = ''; }} />
    </div>
  );
}

/** ডকুমেন্ট ছবি/PDF — ফর্মের সবার নিচে, একাধিক ফাইল যোগ করা যায়। */
export function DocumentFilesField({ label = 'ডকুমেন্ট (ছবি / PDF)', files, existingCount = 0, existingDocs, onRemoveExisting, onChange, info }: {
  label?: string;
  files: File[];
  existingCount?: number;
  existingDocs?: string[];
  onRemoveExisting?: (doc: string) => void;
  onChange: (files: File[]) => void;
  info?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div>
      <FormLabel info={info || 'একাধিক ছবি বা PDF একসাথে যোগ করা যাবে। আগের আপলোড করা ডকুমেন্ট মুছে যাবে না — নতুনগুলো তার সঙ্গে যোগ হবে।'}>
        {label}
      </FormLabel>
      <button type="button" onClick={() => inputRef.current?.click()}
        className="w-full border border-dashed border-da-cardBorder rounded-lg p-2.5 flex items-center justify-center gap-1.5 text-da-textMuted active:scale-[0.99] transition">
        <Plus size={16} />
        <span className="text-[11px] font-bold">
          ডকুমেন্ট যোগ করুন{(existingDocs ? existingDocs.length : existingCount) > 0 ? ` (আগের ${toBangla(existingDocs ? existingDocs.length : existingCount)}টি আছে)` : ''}
        </span>
      </button>
      <input type="file" ref={inputRef} accept=".pdf,image/*" multiple className="hidden"
        onChange={e => {
          const picked = Array.from(e.target.files || []);
          if (picked.length) onChange([...files, ...picked]);
          e.target.value = '';
        }} />
      {existingDocs && existingDocs.length > 0 && (
        <div className="flex flex-col gap-1 mt-1.5">
          {existingDocs.map((doc, i) => (
            <div key={`${doc}-${i}`} className="flex items-center gap-1.5 bg-da-depotBg border border-da-cardBorder rounded-lg px-2 py-1.5">
              <FileText size={14} className="text-da-depotBlue shrink-0" />
              <span className="text-[11px] font-bold text-da-textDark truncate flex-1">আগের ডকুমেন্ট {toBangla(i + 1)}</span>
              {onRemoveExisting && (
                <button type="button" aria-label="আগের ডকুমেন্ট সরান"
                  onClick={() => { if (window.confirm('এই ডকুমেন্ট সরানো হবে — সেভ করলে আর থাকবে না। সরাবেন?')) onRemoveExisting(doc); }}
                  className="p-0.5 text-da-red shrink-0"><Trash2 size={14} /></button>
              )}
            </div>
          ))}
        </div>
      )}
      {files.length > 0 && (
        <div className="flex flex-col gap-1 mt-1.5">
          {files.map((f, i) => (
            <div key={`${f.name}-${i}`} className="flex items-center gap-1.5 bg-da-depotBg border border-da-cardBorder rounded-lg px-2 py-1.5">
              {f.type === 'application/pdf'
                ? <FileText size={14} className="text-da-depotBlue shrink-0" />
                : <ImageIcon size={14} className="text-da-depotBlue shrink-0" />}
              <span className="text-[11px] font-bold text-da-textDark truncate flex-1">{f.name}</span>
              <button type="button" aria-label="বাদ দিন"
                onClick={() => onChange(files.filter((_, j) => j !== i))}
                className="p-0.5 text-da-red shrink-0"><Trash2 size={14} /></button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** মাধ্যম ব্যাংক হলে: ব্যাংক বাছাই, নতুন ব্যাংক যোগ (তালিকায় থেকে যায়)। */
export function BankSelect({ value, onChange, businessId, isDemoMode = false }: {
  value: string;
  onChange: (bankName: string) => void;
  businessId?: string | null;
  isDemoMode?: boolean;
}) {
  const [banks, setBanks] = useState<string[]>([]);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(false);
  const [newName, setNewName] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    fetchBankNames(businessId, isDemoMode).then(list => { if (alive) setBanks(list); });
    return () => { alive = false; };
  }, [businessId, isDemoMode]);

  const options = value && !banks.some(b => b.toLowerCase() === value.toLowerCase())
    ? mergeBankNames(banks, [value])
    : banks;

  const handleAdd = async () => {
    const name = newName.trim();
    if (!name) return showAppToast('ব্যাংকের নাম লিখুন', 'error');
    setSaving(true);
    try {
      if (editing && value) {
        await renameBankName(value, name, businessId, isDemoMode);
        setBanks(prev => mergeBankNames(prev.filter(b => b.toLowerCase() !== value.toLowerCase()), [name]));
        onChange(name);
        setNewName(''); setAdding(false); setEditing(false);
        showAppToast('ব্যাংকের নাম বদলেছে');
        return;
      }
      const where = await addBankName(name, businessId, isDemoMode);
      setBanks(prev => mergeBankNames(prev, [name]));
      onChange(name);
      setNewName('');
      setAdding(false);
      showAppToast(where === 'db'
        ? 'ব্যাংক তালিকায় যোগ হয়েছে'
        : 'ব্যাংক এই ডিভাইসের তালিকায় যোগ হয়েছে — SQL ১৮ চালালে ডাটাবেসেও থাকবে');
    } catch (e: any) {
      showAppToast(e.message || 'সেভ করা যায়নি', 'error');
    } finally { setSaving(false); }
  };

  const handleDeleteBank = async () => {
    if (!value || isDefaultBank(value)) return;
    if (!window.confirm(`"${value}" ব্যাংকটি তালিকা থেকে মুছবেন? রিসাইকেল বিন থেকে ফেরানো যাবে।`)) return;
    setSaving(true);
    try {
      await deleteBankName(value, businessId, isDemoMode);
      setBanks(prev => prev.filter(b => b.toLowerCase() !== value.toLowerCase()));
      onChange('');
      showAppToast('ব্যাংক মুছে ফেলা হয়েছে — রিসাইকেল বিনে আছে');
    } catch (e: any) {
      showAppToast(e.message || 'মোছা যায়নি', 'error');
    } finally { setSaving(false); }
  };

  return (
    <div>
      <FormLabel info="মাধ্যম ব্যাংক হলে কোন ব্যাংকে টাকা গেল/এল তা বেছে নিন। তালিকায় না থাকলে নতুন ব্যাংক যোগ করুন — যোগ করাটা তালিকায় থেকে যাবে। নিজের যোগ করা ব্যাংকের নাম বদলানো/মোছাও যায়।">
        ব্যাংক *
      </FormLabel>
      <div className="flex gap-1.5">
        <select value={value} onChange={e => onChange(e.target.value)} className={`${formInputClass} flex-1`}>
          <option value="">ব্যাংক বেছে নিন</option>
          {options.map(b => <option key={b} value={b}>{b}</option>)}
        </select>
        <button type="button" onClick={() => { setEditing(false); setNewName(''); setAdding(v => !v); }}
          className="shrink-0 bg-da-depotBg border border-da-cardBorder rounded-lg px-2.5 text-[11px] font-bold text-da-depotBlue flex items-center gap-1 active:scale-95 transition">
          {adding && !editing ? <X size={14} /> : <Plus size={14} />} নতুন ব্যাংক
        </button>
        {value && !isDefaultBank(value) && (
          <>
            <button type="button" aria-label="ব্যাংকের নাম বদলান"
              onClick={() => { setEditing(true); setNewName(value); setAdding(true); }}
              className="shrink-0 bg-da-depotBg border border-da-cardBorder rounded-lg px-2 text-[11px] font-bold text-da-depotBlue active:scale-95 transition">নাম বদলান</button>
            <button type="button" aria-label="ব্যাংক মুছুন" onClick={() => void handleDeleteBank()} disabled={saving}
              className="shrink-0 bg-red-50 border border-red-200 rounded-lg px-2 text-[11px] font-bold text-red-600 active:scale-95 transition disabled:opacity-60">মুছুন</button>
          </>
        )}
      </div>
      {adding && (
        <div className="flex gap-1.5 mt-1.5">
          <input type="text" value={newName} onChange={e => setNewName(e.target.value)}
            placeholder="ব্যাংকের নাম" className={`${formInputClass} flex-1`}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void handleAdd(); } }} />
          <button type="button" onClick={() => void handleAdd()} disabled={saving}
            className="shrink-0 bg-da-depotBlue text-white rounded-lg px-3 text-[11px] font-bold flex items-center gap-1 active:scale-95 transition disabled:opacity-60">
            {saving ? <Loader2 size={14} className="animate-spin" /> : editing ? 'বদলান' : 'যোগ করুন'}
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * এনআইডি কার্ড স্ক্যান: ছবি দিলে পড়ে নাম/ঠিকানা/এনআইডি ঘরে বসায়।
 * সেভের আগে ঘরগুলো দেখে ঠিক করা যায় — নিজে থেকে সেভ হয় না।
 */
export function NidScanField({ onResult }: {
  onResult: (result: NidScanResult) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);

  const handleFile = async (file: File | null) => {
    if (!file || busy) return;
    setBusy(true);
    setProgress(null);
    try {
      const result = await scanNidCard(file, setProgress);
      const found = [result.name, result.nid, result.address].filter(Boolean).length;
      if (found === 0) {
        showAppToast('কার্ড থেকে তথ্য পড়া যায়নি — পরিষ্কার ও সোজা ছবি দিন, অথবা হাতে লিখুন।', 'error');
        return;
      }
      onResult(result);
      showAppToast('কার্ড থেকে তথ্য ঘরে বসেছে — সেভের আগে মিলিয়ে ঠিক করে নিন।');
    } catch (e: any) {
      showAppToast(e?.message || 'স্ক্যান করা যায়নি — তথ্য হাতে লিখুন।', 'error');
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  return (
    <div>
      <FormLabel info="এনআইডি কার্ডের ছবি দিলে ব্রাউজারেই পড়ে নাম, ঠিকানা ও এনআইডি নম্বর ঘরে বসিয়ে দেবে। প্রথমবার ইন্টারনেট থেকে স্ক্যানের ফাইল নামবে, সময় লাগতে পারে। ছবি ঝাপসা/বাঁকা হলে ভুল পড়তে পারে — তাই সেভের আগে প্রতিটি ঘর মিলিয়ে ঠিক করে নিন। কার্ডের পেছনের দিক দিলে ঠিকানা পাওয়া সহজ হয়।">
        এনআইডি কার্ড স্ক্যান
      </FormLabel>
      <button type="button" disabled={busy} onClick={() => inputRef.current?.click()}
        className="w-full border border-dashed border-da-depotBlue/50 bg-da-depotBg rounded-lg p-2.5 flex items-center justify-center gap-1.5 text-da-depotBlue active:scale-[0.99] transition disabled:opacity-60">
        {busy ? <Loader2 size={16} className="animate-spin" /> : <ScanLine size={16} />}
        <span className="text-[11px] font-bold">
          {busy
            ? `কার্ড পড়া হচ্ছে${progress !== null ? ` — ${toBangla(progress)}%` : '…'}`
            : 'কার্ডের ছবি দিয়ে তথ্য বসান'}
        </span>
      </button>
      <input type="file" ref={inputRef} accept="image/*" className="hidden"
        onChange={e => { void handleFile(e.target.files?.[0] || null); e.target.value = ''; }} />
    </div>
  );
}
