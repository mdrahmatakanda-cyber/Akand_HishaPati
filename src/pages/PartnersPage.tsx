import { useState, useEffect, useRef, useMemo, type ReactNode, type RefObject } from 'react';
import {
  Plus, Search, UserPlus,
  X, TrendingUp, TrendingDown, Percent, FileText,
  Image as ImageIcon, Edit3, Loader2, Trash2, AlertTriangle, ExternalLink,
  Mail, MapPin, Phone, Share2, Download, MessageCircle, Eye,
  Building, CalendarDays, Wallet, CircleCheck, User, Users, BadgeCheck, ChevronRight
} from 'lucide-react';
import { toBangla, toMoney, formatMoney, formatDate, moneyInputError, normalizeWaNumber, PAYMENT_METHODS, salesMarginOf, dealerLedgerMarginOf, profitOf, friendlyErrorMessage, labelBn } from '../lib/utils';
import { useAppContext } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { demoPartners, demoPartnerTransactions, demoBusinessProfitNow, demoRecordPartnerTx, demoUpsertPartner, demoDeletePartner } from '../lib/demoData';
import { showAppToast } from '../components/PremiumToast';
import { fetchDealerLedgerForProfit, fetchPurchasePriceMap, fetchItemsByParentIds, fetchAllPaged } from '../lib/db';
import { uploadImageToSupabase, uploadDocumentFiles, getUpstashFileUrl } from '../lib/upload';
import { PersonPhotoField, DocumentFilesField, BankSelect, NidScanField, FormLabel } from '../components/FormKit';
import { PageHeader, InfoTip } from '../components/ui';

interface Props { onBack: () => void; }

interface Transaction {
  id: string;
  amount: number;
  date: string;
  note: string;
  payment_method?: string | null;
  bank_name?: string | null;
}

interface Partner {
  id: string;
  business_id?: string | null;
  is_depot?: boolean | null;
  created_at?: string | null;
  name: string;
  phone: string;
  phone_2?: string | null;
  address: string;
  // পুরনো DB কলাম: ফর্মে হাতে বসানো হয় না। সেভের সময় হিসাব করা
  // মূলধন-অনুপাত এখানে লেখা হয়, কিন্তু UI সবসময় লাইভ হিসাব দেখায়।
  share_percentage: number;
  initial_capital: number;
  position?: string | null;
  name_en?: string | null;
  position_en?: string | null;
  note?: string | null;
  documents?: string[] | string | null;
  email?: string | null;
  nid?: string | null;
  nominee_name?: string | null;
  nominee_mobile?: string | null;
  nominee_address?: string | null;
  nominee_nid?: string | null;
  nominee_photo_url?: string | null;
  father_name?: string | null;
  date_of_birth?: string | null;
  card_expiry?: string | null;
  card_terms?: string | null;
  director_signature_url?: string | null;
  image_url?: string | null;
  document_url?: string | null;
  transactions?: Transaction[];
}

interface PartnerMetrics {
  initialCapital: number;
  investmentTotal: number;
  capital: number;
  totalCapital: number;
  ratioPercent: number;
  profitShare: number;
  withdrawalTotal: number;
  balance: number;
}

interface PartnerSnapshot {
  partner: Partner;
  partners: Partner[];
}

// fix round 8 (F): বিনিয়োগ/উত্তোলন সেভের পর WhatsApp আপডেটের প্রম্পটের
// জন্য ওই লেনদেনের বিবরণ + সেভ-পরবর্তী পার্টনার/তালিকা (ব্যালান্স লাইভ
// হিসাব হবে এই স্ন্যাপশট থেকে)।
interface TxConfirmation extends PartnerSnapshot {
  type: TxType;
  amount: number;
  date: string;
  paymentMethod: string;
  bankName?: string;
  note: string;
}

type TxType = 'investment' | 'withdrawal';
type ExportKind = 'pdf' | 'png';

// ধাপ ৫: মাধ্যমের তালিকা utils-এর একটাই সংজ্ঞা (নগদ ক্যাশ বনাম Nagad স্পষ্ট)।

const NEW_PARTNER_COLUMNS = [
  'position', 'name_en', 'position_en', 'note', 'documents', 'email', 'nid',
  'nominee_name', 'nominee_mobile', 'nominee_address', 'nominee_nid', 'nominee_photo_url',
  'father_name', 'date_of_birth', 'card_expiry', 'card_terms', 'director_signature_url',
];

const inputClass = 'w-full border border-da-cardBorder rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue bg-white';
const labelClass = 'text-[11px] font-bold text-da-textMuted mb-1 block';

function paymentMethodLabel(value?: string | null, bankName?: string | null): string {
  if (!value) return 'মাধ্যম দেওয়া হয়নি';
  const label = PAYMENT_METHODS.find(m => m.value === value)?.label || value;
  return value === 'bank' && bankName?.trim() ? `${label} — ${bankName.trim()}` : label;
}

// পুরনো ডকুমেন্ট একটাই ছিল (document_url), এখন একাধিক (documents) —
// দুটোই এক তালিকায় পড়া হয়, ডুপ্লিকেট বাদে।
function partnerDocuments(partner: Partner): string[] {
  const list: string[] = [];
  const raw: any = (partner as any).documents;
  if (Array.isArray(raw)) list.push(...raw.filter(Boolean).map(String));
  else if (typeof raw === 'string' && raw.trim()) {
    try { const parsed = JSON.parse(raw); if (Array.isArray(parsed)) list.push(...parsed.filter(Boolean).map(String)); else list.push(raw); }
    catch { list.push(raw); }
  }
  if (partner.document_url && !list.includes(partner.document_url)) list.unshift(partner.document_url);
  return list;
}

// আইডি কার্ডে ছবির নিচে ইংরেজি নাম/পদবি: ফর্মে ইংরেজি ঘর থাকলে সেটাই,
// না থাকলে নাম/পদবি নিজেই ইংরেজি হলে সেটা, পরিচিত বাংলা পদবির ইংরেজি
// রূপ জানা থাকলে তা — অনুমান করে নাম বানানো হয় না।
const POSITION_EN: Record<string, string> = {
  'প্রতিষ্ঠাতা': 'Founder', 'সহ-প্রতিষ্ঠাতা': 'Co-Founder', 'চেয়ারম্যান': 'Chairman',
  'ব্যবস্থাপনা পরিচালক': 'Managing Director', 'মার্কেটিং পরিচালক': 'Marketing Director',
  'পরিচালক': 'Director', 'মালিক': 'Owner', 'পার্টনার': 'Partner',
  'প্রোপ্রাইটর': 'Proprietor', 'মহাব্যবস্থাপক': 'General Manager',
  'ম্যানেজার': 'Manager', 'হিসাবরক্ষক': 'Accountant',
};
function englishNameOf(partner: Partner): string {
  if (partner.name_en?.trim()) return partner.name_en.trim();
  if (/^[A-Za-z]/.test(partner.name || '')) return partner.name;
  return partner.name || '';
}
function englishPositionOf(partner: Partner): string {
  if (partner.position_en?.trim()) return partner.position_en.trim();
  const pos = (partner.position || '').trim();
  if (/^[A-Za-z]/.test(pos)) return pos;
  return POSITION_EN[pos] || pos || 'Partner';
}

function todayLocalDate(): string {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().split('T')[0];
}

function safeNumber(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function investmentOf(partner: Partner): number {
  return (partner.transactions || [])
    .filter(tx => safeNumber(tx.amount) > 0)
    .reduce((sum, tx) => sum + safeNumber(tx.amount), 0);
}

function withdrawalOf(partner: Partner): number {
  return (partner.transactions || [])
    .filter(tx => safeNumber(tx.amount) < 0)
    .reduce((sum, tx) => sum + Math.abs(safeNumber(tx.amount)), 0);
}

// লাভের ভিত্তি: মোট বিনিয়োগকৃত মূলধন = প্রারম্ভিক মূলধন + বিনিয়োগ লেনদেন।
// উত্তোলন মূলধনের ভিত্তি থেকে বাদ যায় না; উত্তোলন শুধু ব্যালান্স থেকে বাদ যায়।
function capitalOf(partner: Partner): number {
  return safeNumber(partner.initial_capital) + investmentOf(partner);
}

function computeMetrics(partner: Partner, allPartners: Partner[], totalBusinessProfit: number): PartnerMetrics {
  const initialCapital = safeNumber(partner.initial_capital);
  const investmentTotal = investmentOf(partner);
  const capital = initialCapital + investmentTotal;
  let totalCapital = allPartners.reduce((sum, p) => sum + capitalOf(p), 0);
  if (!allPartners.some(p => p.id === partner.id)) totalCapital += capital;

  // ধাপ ২: একজনই পার্টনার থাকলে শেয়ার ১০০% (মূলধন ঘরে ০ থাকলেও ০% নয়)।
  const solePartner = allPartners.length <= 1;
  const ratioPercent = solePartner ? 100 : (totalCapital > 0 ? (capital / totalCapital) * 100 : 0);
  const profitShare = solePartner ? totalBusinessProfit : (totalCapital > 0 ? totalBusinessProfit * (capital / totalCapital) : 0);
  const withdrawalTotal = withdrawalOf(partner);
  const balance = capital + profitShare - withdrawalTotal;

  return {
    initialCapital,
    investmentTotal,
    capital,
    totalCapital,
    ratioPercent,
    profitShare,
    withdrawalTotal,
    balance,
  };
}

function moneyText(value: number): string {
  const rounded = Math.round(value);
  return `${rounded < 0 ? '-' : ''}৳${formatMoney(Math.abs(rounded))}`;
}

// Hazrat-এর সিদ্ধান্ত (2026-12-20 সন্ধ্যা): পার্টনার মোড অনুযায়ী আলাদা —
// দোকানের পার্টনার দোকানে, ডিপোর পার্টনার ডিপোতে। is_depot খালি
// (পুরনো রেকর্ড, SQL ১৫ চালানোর আগের) থাকলে ডিপোর ধরা হয়, কারণ
// বিদ্যমান পার্টনাররা ডিপোরই ছিলেন; এডিট থেকে মোড বদলে সরানো যাবে।
function partnerIsDepot(partner: { is_depot?: boolean | null }): boolean {
  return partner.is_depot !== false;
}
function partnerIdNumber(partner: Partner): string {
  const raw = String(partner.id || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  const code = (raw.slice(0, 6) || '000000').padStart(6, '0');
  return `${partnerIsDepot(partner) ? 'DEP' : 'SHP'}-${code}`;
}

function percentText(value: number): string {
  return `${toBangla(value.toFixed(2))}%`;
}

function normalizeTx(raw: any): Transaction {
  return {
    id: String(raw.id),
    amount: safeNumber(raw.amount),
    date: raw.transaction_date || raw.date || '',
    note: raw.note || '',
    payment_method: raw.payment_method || null,
    bank_name: raw.bank_name || null,
  };
}

// শিরোনাম সবসময় ধরন থেকে; নোট আলাদা ঘরে (2026-12-22)। পুরনো রেকর্ডে
// নোটে ডিফল্ট শিরোনাম ('মূলধন বিনিয়োগ'/'ব্যক্তিগত উত্তোলন') থাকলে
// সেটা নোট হিসেবে দেখানো হয় না।
function txTitle(tx: { amount: number }): string {
  return tx.amount > 0 ? 'বিনিয়োগ' : 'উত্তোলন';
}
function txNote(tx: { note?: string | null }): string {
  const note = (tx.note || '').trim();
  return ['মূলধন বিনিয়োগ', 'ব্যক্তিগত উত্তোলন'].includes(note) ? '' : note;
}

function sortTransactions(txs: Transaction[]): Transaction[] {
  return [...txs].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
}


function isMissingColumnError(error: any, columns: string[]): boolean {
  const message = String(error?.message || error || '').toLowerCase();
  return columns.some(column => message.includes(column.toLowerCase()))
    && (
      message.includes('column')
      || message.includes('schema cache')
      || error?.code === 'PGRST204'
      || error?.code === '42703'
    );
}

function friendlyDbError(error: any, columns: string[]): string {
  // আসল কারণ বাংলায় (utils-এর একটাই পথ) — কারিগরি ইংরেজি সরাসরি নয়,
  // যাতে কোন ঘরে/কী কারণে আটকেছে তা বোঝা যায়।
  if (isMissingColumnError(error, columns)) {
    return 'ডাটাবেসে দরকারি ঘর এখনো তৈরি হয়নি — Supabase SQL Editor-এ সর্বশেষ SQL (SQL ১৩ পর্যন্ত) চালিয়ে আবার চেষ্টা করুন।';
  }
  return friendlyErrorMessage(error, 'সেভ করা যায়নি — আবার চেষ্টা করুন; সমস্যা থাকলে দায়িত্বশীলকে জানান।');
}

function safeFileName(name: string): string {
  const cleaned = name.trim().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '');
  return cleaned || 'partner';
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <label className={labelClass}>{label}</label>
      {children}
    </div>
  );
}

function InfoRow({ label, value }: { label: string; value?: string | null }) {
  return (
    <div className="flex justify-between gap-3 py-1 border-b border-slate-100 last:border-b-0">
      <span className="text-[11px] font-bold text-slate-500 shrink-0">{label}</span>
      <span className="text-[11px] font-bold text-slate-800 text-right break-words">{value || 'দেওয়া হয়নি'}</span>
    </div>
  );
}

interface PartnerDocumentProps {
  partner: Partner;
  metrics: PartnerMetrics;
  totalBusinessProfit: number;
  modeLabel: string;
  businessName: string;
  businessLogo?: string | null;
  documentDate: string;
  docRef: RefObject<HTMLDivElement | null>;
}

// ব্যবসার নাম বাংলায় (ক্লায়েন্টের নির্দেশ 2026-12-22): কার্ডের পেছনে
// ও ডকুমেন্টে "ড্রিম এগ্রো এন্ড ফিসারিজ" বাংলায় আসবে।
function bnBusinessName(name: string): string {
  if (/dream\s*agro/i.test(name || '')) return 'ড্রিম এগ্রো এন্ড ফিসারিজ';
  return name || '';
}
const DEFAULT_CARD_TERMS = 'কার্ডটি সব সময় সঙ্গে রাখুন ও প্রয়োজনে দেখান। কার্ড হারিয়ে গেলে বা নষ্ট হলে সঙ্গে সঙ্গে ব্যবসার দায়িত্বশীলকে জানান। এই কার্ড অন্য কাউকে ব্যবহার করতে দেওয়া যাবে না। কার্ড পেয়ে থাকলে সামনের মোবাইল নম্বরে যোগাযোগ করুন।';

// ডকুমেন্ট/আইডি কার্ড প্রিভিউ পর্দায় ফিট (2026-12-22): আসল মাপ
// (ডকুমেন্ট A4 ৭৯৪px, আইডি কার্ড দুই পাশ ৬৪০px) পর্দার চওড়া
// অনুযায়ী ছোট করে পুরোটা দেখানো হয় — কেটে যায় না, পাশে স্ক্রল
// লাগে না। PDF/PNG রপ্তানির সময় ক্লোন থেকে এই ছোট করা সরিয়ে
// আসল মাপেই ধরা হয় (exportDocument-এর onclone), তাই ফাইল আগের
// A4/কার্ড মাপেই থাকে।
function FitToScreen({ naturalWidth, children }: { naturalWidth: number; children: ReactNode }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(() =>
    typeof window !== 'undefined' ? Math.min(1, Math.max(0.1, (window.innerWidth - 24) / naturalWidth)) : 1);
  const [contentHeight, setContentHeight] = useState(0);

  useEffect(() => {
    const container = containerRef.current;
    const content = contentRef.current;
    if (!container || !content) return;
    const measure = () => {
      const available = container.clientWidth;
      if (available > 0) setScale(Math.min(1, available / naturalWidth));
      setContentHeight(content.offsetHeight);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    observer.observe(content);
    return () => observer.disconnect();
  }, [naturalWidth]);

  return (
    <div ref={containerRef} data-fit-preview="1" className="relative w-full overflow-hidden"
      style={{ height: contentHeight ? contentHeight * scale : undefined }}>
      <div
        ref={contentRef}
        data-fit-inner="1"
        className="absolute top-0 left-1/2 shadow-md"
        style={{
          width: naturalWidth,
          transform: `translateX(-50%) scale(${scale})`,
          transformOrigin: 'top center',
        }}
      >
        {children}
      </div>
    </div>
  );
}

// পার্টনার আইডি কার্ড (2026-12-22): বুকে লাগানোর লম্বা খাড়া কার্ড
// (CR80 খাড়া অনুপাত ৫৪×৮৬), দুইটা ডিজাইন — যেকোনো একটা বেছে প্রিন্ট।
// দুই পাশ একসাথে আসে: সামনে মৌলিক পরিচয়, পেছনে দিকনির্দেশনা ও
// প্রয়োজনীয় তথ্য। ছবির নিচে নাম ও পদবি ইংরেজিতে। আইডি নম্বর
// পুরো কার্ডে একবারই। নোট কার্ডে আসে না। PDF/PNG/শেয়ার আগের মতোই
// এই পুরো অংশটা (দুই পাশ) ধরে হয়।
export type IdCardDesign = 1 | 2;

function PartnerIdCard({ partner, businessName, businessLogo, design, docRef }: {
  partner: Partner; businessName: string; businessLogo?: string | null; design: IdCardDesign;
  docRef: RefObject<HTMLDivElement | null>;
}) {
  const depot = partnerIsDepot(partner);
  const navy = design === 1;
  // ডিজাইন ১: গাঢ় নেভি + সোনালি; ডিজাইন ২: গাঢ় সবুজ + সোনালি।
  const headStyle = navy
    ? { background: 'linear-gradient(135deg,#0a1f44 0%,#123a7d 55%,#1d5cb8 100%)' }
    : { background: 'linear-gradient(135deg,#04382a 0%,#065f46 55%,#0a8a5f 100%)' };
  const accent = navy ? '#123a7d' : '#065f46';
  const gold = '#d9a521';
  const photo = partner.image_url
    ? <img src={partner.image_url} alt="" crossOrigin="anonymous" className="w-full h-full object-cover" />
    : <User size={48} className="text-slate-400" />;
  const logo = (size: number) => businessLogo
    ? <img src={businessLogo} alt="" crossOrigin="anonymous" style={{ width: size, height: size }} className="rounded-full object-cover bg-white border-2 border-white/80 shadow shrink-0" />
    : (
      <div style={{ width: size, height: size, background: gold }} className="rounded-full border-2 border-white/80 shadow shrink-0 flex items-center justify-center text-white font-black">
        <span style={{ fontSize: size * 0.42 }}>{(bnBusinessName(businessName) || 'ব্য').slice(0, 1)}</span>
      </div>
    );
  // লম্বা লেখায় কার্ড কাটবে না — উচ্চতা বাড়তে পারে (সর্বনিম্ন ৪৭৮)।
  const cardClass = 'relative w-[300px] min-h-[478px] shrink-0 bg-white text-slate-900 rounded-[20px] overflow-hidden border border-slate-300 shadow-lg flex flex-col';
  const row = (label: string, value?: string | null) => (
    <p className="flex justify-between items-start gap-3 border-b border-slate-100 pb-1">
      <span className="font-bold text-slate-500 shrink-0">{label}</span>
      <span className="font-bold text-right break-words min-w-0 [overflow-wrap:anywhere]">{value || 'দেওয়া হয়নি'}</span>
    </p>
  );
  return (
    <div ref={docRef} className="bg-white w-full flex flex-wrap justify-center gap-4 p-3" style={{ fontFamily: 'inherit' }}>
      {/* ===== সামনের পাশ: লোগো, ছবি, ঠিকানা, এনআইডি, পিতার নাম, জন্ম তারিখ, নম্বর উপরে-নিচে ===== */}
      <div className={cardClass}>
        <div className="text-white px-4 pt-3.5 pb-7 text-center relative overflow-hidden" style={headStyle}>
          <div className="absolute -right-8 -top-10 w-28 h-28 rounded-full bg-white/10" />
          <div className="absolute -left-10 -bottom-14 w-28 h-28 rounded-full bg-white/10" />
          <div className="relative flex flex-col items-center">
            {logo(46)}
            <p className="text-[15px] font-black leading-tight break-words mt-1.5">{businessName || 'ব্যবসার নাম দেওয়া হয়নি'}</p>
            <p className="text-[10px] font-bold mt-1 px-2.5 py-0.5 rounded-full" style={{ background: gold, color: '#1a1a1a' }}>
              পার্টনার আইডি কার্ড • {depot ? 'ডিপো' : 'দোকান'}
            </p>
          </div>
        </div>
        <div className="flex flex-col items-center px-4 -mt-5 relative">
          <div className="w-[104px] h-[122px] rounded-2xl bg-slate-50 overflow-hidden flex items-center justify-center shadow-md" style={{ border: `3px solid ${accent}` }}>
            {photo}
          </div>
          <h3 className="text-[18px] font-black leading-tight text-center mt-2 break-words" lang="en">{englishNameOf(partner)}</h3>
          <p className="text-[12px] font-bold text-center mt-0.5 break-words" style={{ color: accent }} lang="en">{englishPositionOf(partner)}</p>
          <p className="mt-1.5 px-3 py-0.5 rounded-md text-[12px] font-black tracking-widest text-white" style={{ background: accent }}>
            {partnerIdNumber(partner)}
          </p>
        </div>
        <div className="px-5 mt-3 flex flex-col gap-1 text-[11px]">
          {row('পিতার নাম', partner.father_name)}
          {row('জন্ম তারিখ', partner.date_of_birth ? formatDate(partner.date_of_birth) : null)}
          {row('এনআইডি নম্বর', partner.nid)}
          {row('মোবাইল নম্বর ১', partner.phone)}
          {partner.phone_2 ? row('মোবাইল নম্বর ২', partner.phone_2) : null}
          {row('ঠিকানা', partner.address)}
        </div>
        <div className="mt-auto">
          <div className="h-1.5" style={{ background: `linear-gradient(90deg, ${accent}, ${gold}, ${accent})` }} />
          <p className="text-center text-[11px] font-black py-2" style={{ color: accent }}>{depot ? 'ডিপো' : 'দোকান'} পার্টনার</p>
        </div>
      </div>

      {/* ===== পেছনের পাশ: লোগো, বাংলা নাম, শর্তের নোট, মেয়াদ, পরিচালকের স্বাক্ষর ===== */}
      <div className={cardClass}>
        <div className="text-white px-4 py-3 text-center relative overflow-hidden" style={headStyle}>
          <div className="absolute -right-8 -top-10 w-28 h-28 rounded-full bg-white/10" />
          <div className="absolute -left-10 -bottom-14 w-28 h-28 rounded-full bg-white/10" />
          <div className="relative flex flex-col items-center">
            {logo(44)}
            <p className="text-[16px] font-black leading-tight break-words mt-1.5">{bnBusinessName(businessName) || 'ব্যবসার নাম দেওয়া হয়নি'}</p>
            <p className="text-[10px] font-bold text-white/85 mt-0.5">পার্টনার আইডি কার্ড • {depot ? 'ডিপো' : 'দোকান'}</p>
          </div>
        </div>
        <div className="px-5 py-3.5 flex flex-col gap-3 text-[11.5px] leading-relaxed">
          <div className="rounded-xl border p-3" style={{ borderColor: `${accent}33`, background: `${accent}0d` }}>
            <p className="font-black text-[12px] mb-1" style={{ color: accent }}>পার্টনার শর্ত</p>
            <p className="font-bold text-slate-700 break-words whitespace-pre-line">{partner.card_terms?.trim() || DEFAULT_CARD_TERMS}</p>
          </div>
          {(partner.nominee_name || partner.nominee_mobile) && (
            <div>
              <p className="font-black text-[12px] mb-0.5" style={{ color: accent }}>জরুরি যোগাযোগ</p>
              <p className="font-bold text-slate-700 break-words">
                {[partner.nominee_name, partner.nominee_mobile].filter(Boolean).join(' • ')}
              </p>
            </div>
          )}
          <div className="flex justify-between items-center gap-3 rounded-xl px-3 py-2 text-white" style={{ background: accent }}>
            <span className="font-bold text-[11px]">কার্ডের মেয়াদ</span>
            <span className="font-black text-[12px]">{partner.card_expiry ? formatDate(partner.card_expiry) : 'দেওয়া হয়নি'}</span>
          </div>
        </div>
        <div className="mt-auto px-5 pb-5 flex justify-between items-end gap-4">
          <div className="shrink-0">{logo(40)}</div>
          <div className="text-center shrink-0 min-w-[130px]">
            {partner.director_signature_url
              ? <img src={partner.director_signature_url} alt="" crossOrigin="anonymous" className="h-10 mx-auto object-contain" />
              : <div className="h-10" />}
            <div className="border-t border-slate-400 pt-1 text-[11px] font-bold text-slate-600 px-2">পরিচালকের স্বাক্ষর</div>
          </div>
        </div>
        <div className="h-1.5" style={{ background: `linear-gradient(90deg, ${accent}, ${gold}, ${accent})` }} />
      </div>
    </div>
  );
}

function PartnerDocument({ partner, metrics, totalBusinessProfit, modeLabel, businessName, businessLogo, documentDate, docRef }: PartnerDocumentProps) {
  const txs = sortTransactions(partner.transactions || []);
  const navy = '#0a1f44';
  const blue = '#123a7d';
  const emerald = '#065f46';
  const gold = '#d9a521';
  const sectionTitle = (text: string, color: string) => (
    <h4 className="text-[15px] font-black text-white px-4 py-2 rounded-t-xl" style={{ background: `linear-gradient(90deg, ${color}, ${color}cc)` }}>{text}</h4>
  );
  return (
    <div ref={docRef} className="bg-white text-slate-900 overflow-hidden flex flex-col"
      style={{ fontFamily: 'inherit', width: 794, minHeight: 1123 }}>
      {/* A4 মাথা: রঙিন ব্যান্ড, লোগো, বাংলা নাম */}
      <div className="text-white px-10 pt-8 pb-6 relative overflow-hidden"
        style={{ background: `linear-gradient(120deg, ${navy} 0%, ${blue} 55%, ${emerald} 115%)` }}>
        <div className="absolute -right-10 -top-16 w-52 h-52 rounded-full bg-white/10" />
        <div className="absolute right-28 -bottom-24 w-52 h-52 rounded-full bg-white/10" />
        <div className="relative flex items-center gap-5">
          {businessLogo
            ? <img src={businessLogo} alt="" crossOrigin="anonymous" className="w-[84px] h-[84px] rounded-full object-cover bg-white border-4 border-white/80 shadow shrink-0" />
            : (
              <div className="w-[84px] h-[84px] rounded-full border-4 border-white/80 shadow shrink-0 flex items-center justify-center text-white font-black text-4xl" style={{ background: gold }}>
                {(bnBusinessName(businessName) || 'ব্য').slice(0, 1)}
              </div>
            )}
          <div className="min-w-0">
            <p className="text-[13px] font-bold tracking-wide" style={{ color: gold }}>অংশীদারিত্বের বিবরণী • {modeLabel} মোড</p>
            <h2 className="text-[32px] font-black leading-tight mt-1 break-words">{bnBusinessName(businessName) || 'ব্যবসার নাম দেওয়া হয়নি'}</h2>
            <p className="text-[15px] font-bold text-white/90 mt-1">পার্টনার ডকুমেন্ট</p>
          </div>
          <div className="ml-auto text-right shrink-0">
            <p className="text-[12px] font-bold text-white/80">তারিখ</p>
            <p className="text-[15px] font-black">{formatDate(documentDate)}</p>
            <p className="text-[12px] font-bold text-white/80 mt-2">পার্টনার আইডি</p>
            <p className="text-[15px] font-black tracking-wider">{partnerIdNumber(partner)}</p>
          </div>
        </div>
      </div>
      <div className="h-2" style={{ background: `linear-gradient(90deg, ${blue}, ${gold}, ${emerald})` }} />

      <div className="px-10 py-7 flex flex-col gap-6 flex-1">
        {/* পার্টনারের তথ্য */}
        <div className="border border-slate-200 rounded-xl overflow-hidden shadow-sm">
          {sectionTitle('পার্টনারের তথ্য', blue)}
          <div className="flex gap-6 p-5">
            <div className="w-[130px] shrink-0 text-center">
              <div className="w-[130px] h-[150px] rounded-xl overflow-hidden flex items-center justify-center text-slate-400 bg-slate-50" style={{ border: `3px solid ${blue}` }}>
                {partner.image_url
                  ? <img src={partner.image_url} alt="" crossOrigin="anonymous" className="w-full h-full object-cover" />
                  : <User size={52} />}
              </div>
              <p className="text-[12px] font-bold text-slate-500 mt-1.5">পার্টনারের ছবি</p>
            </div>
            <div className="flex-1 min-w-0">
              <h3 className="text-[24px] font-black leading-tight">{partner.name}</h3>
              <p className="text-[14px] font-bold mt-0.5" style={{ color: emerald }}>{partner.position ? labelBn(partner.position) : 'পদ দেওয়া হয়নি'}</p>
              <div className="mt-3 text-[13px]">
                <InfoRow label="পিতার নাম" value={partner.father_name} />
                <InfoRow label="জন্ম তারিখ" value={partner.date_of_birth ? formatDate(partner.date_of_birth) : null} />
                <InfoRow label="মোবাইল নম্বর ১" value={partner.phone} />
                <InfoRow label="মোবাইল নম্বর ২" value={partner.phone_2} />
                <InfoRow label="ইমেইল" value={partner.email} />
                <InfoRow label="ঠিকানা" value={partner.address} />
                <InfoRow label="এনআইডি" value={partner.nid} />
              </div>
            </div>
          </div>
        </div>

        {/* নমিনির তথ্য */}
        <div className="border border-slate-200 rounded-xl overflow-hidden shadow-sm">
          {sectionTitle('নমিনির তথ্য', emerald)}
          <div className="flex gap-6 p-5">
            <div className="flex-1 min-w-0 text-[13px]">
              <InfoRow label="নমিনির নাম" value={partner.nominee_name} />
              <InfoRow label="নমিনির মোবাইল" value={partner.nominee_mobile} />
              <InfoRow label="নমিনির ঠিকানা" value={partner.nominee_address} />
              <InfoRow label="নমিনির এনআইডি" value={partner.nominee_nid} />
            </div>
            <div className="w-[110px] shrink-0 text-center">
              <div className="w-[110px] h-[110px] rounded-xl overflow-hidden flex items-center justify-center text-slate-400 bg-slate-50" style={{ border: `3px solid ${emerald}` }}>
                {partner.nominee_photo_url
                  ? <img src={partner.nominee_photo_url} alt="" crossOrigin="anonymous" className="w-full h-full object-cover" />
                  : <User size={42} />}
              </div>
              <p className="text-[12px] font-bold text-slate-500 mt-1.5">নমিনির ছবি</p>
            </div>
          </div>
        </div>

        {/* মূলধন ও লাভ */}
        <div className="border border-slate-200 rounded-xl overflow-hidden shadow-sm">
          {sectionTitle('মূলধন ও লাভের হিসাব', navy)}
          <div className="p-5 text-[13px]">
            <InfoRow label="প্রারম্ভিক মূলধন" value={moneyText(metrics.initialCapital)} />
            <InfoRow label="পরবর্তী বিনিয়োগ" value={moneyText(metrics.investmentTotal)} />
            <InfoRow label="মোট বিনিয়োগকৃত মূলধন" value={moneyText(metrics.capital)} />
            <InfoRow label="এই মোডের সবার মোট মূলধন" value={moneyText(metrics.totalCapital)} />
            <InfoRow label="মূলধন-অনুপাত" value={percentText(metrics.ratioPercent)} />
            <InfoRow label={`মোট ব্যবসায়িক লাভ (${modeLabel} মোড, সব সময়)`} value={moneyText(totalBusinessProfit)} />
            <InfoRow label={`${modeLabel} মোডের লাভের ভাগ`} value={moneyText(metrics.profitShare)} />
            <InfoRow label="মোট উত্তোলন" value={moneyText(metrics.withdrawalTotal)} />
            <div className="flex justify-between items-center gap-3 mt-3 rounded-xl px-4 py-3 text-white" style={{ background: `linear-gradient(90deg, ${blue}, ${emerald})` }}>
              <span className="font-bold text-[13px]">বর্তমান ব্যালান্স ({modeLabel} মোডের লাভসহ)</span>
              <span className="font-black text-[20px]">{moneyText(metrics.balance)}</span>
            </div>
            <div className="mt-3 text-[12px] leading-relaxed text-slate-700 border border-emerald-100 bg-emerald-50/60 rounded-lg p-3">
              <p><b>লাভের সূত্র:</b> মোট ব্যবসায়িক লাভ ({modeLabel} মোড, সব সময়) (বিক্রিমূল্য − কেনা দাম − খরচ) × (নিজের মূলধন ÷ এই মোডের সবার মোট মূলধন)। ডিপো ও দোকানের পার্টনার, মূলধন ও লাভ সব আলাদা আলাদা হিসাব হয়।</p>
              <p>= {moneyText(totalBusinessProfit)} × ({moneyText(metrics.capital)} ÷ {moneyText(metrics.totalCapital)}) = <b>{moneyText(metrics.profitShare)}</b> ({percentText(metrics.ratioPercent)})</p>
              <p className="mt-1"><b>ব্যালান্সের সূত্র:</b> মূলধন + {modeLabel} মোডের লাভের ভাগ − উত্তোলন = {moneyText(metrics.capital)} + {moneyText(metrics.profitShare)} − {moneyText(metrics.withdrawalTotal)} = <b>{moneyText(metrics.balance)}</b></p>
            </div>
          </div>
        </div>

        {/* লেনদেন তালিকা */}
        <div className="border border-slate-200 rounded-xl overflow-hidden shadow-sm">
          {sectionTitle('লেনদেন তালিকা', blue)}
          <div className="p-5">
            {txs.length === 0 ? (
              <p className="text-[13px] text-slate-500 border border-dashed border-slate-200 rounded-lg p-4 text-center">কোনো বিনিয়োগ/উত্তোলন লেনদেন নেই</p>
            ) : (
              <table className="w-full text-[12.5px] border-collapse">
                <thead>
                  <tr className="text-white" style={{ background: blue }}>
                    <th className="border border-slate-200 p-2 text-left">তারিখ</th>
                    <th className="border border-slate-200 p-2 text-left">বিবরণ</th>
                    <th className="border border-slate-200 p-2 text-left">মাধ্যম</th>
                    <th className="border border-slate-200 p-2 text-right">পরিমাণ</th>
                  </tr>
                </thead>
                <tbody>
                  {txs.map((tx, i) => (
                    <tr key={tx.id} style={{ background: i % 2 ? '#f1f5f9' : '#ffffff' }}>
                      <td className="border border-slate-200 p-2 whitespace-nowrap">{tx.date ? formatDate(tx.date) : 'তারিখ নেই'}</td>
                      <td className="border border-slate-200 p-2">{txTitle(tx)}{txNote(tx) ? <span className="block text-slate-500">নোট: {txNote(tx)}</span> : null}</td>
                      <td className="border border-slate-200 p-2">{paymentMethodLabel(tx.payment_method, tx.bank_name)}</td>
                      <td className={`border border-slate-200 p-2 text-right font-bold ${tx.amount > 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                        {tx.amount > 0 ? '+' : '-'}{moneyText(Math.abs(tx.amount))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>

        {/* স্বাক্ষর */}
        <div className="grid grid-cols-2 gap-16 mt-auto pt-10 text-center">
          <div>
            <div className="h-12" />
            <div className="border-t-2 border-slate-400 pt-2 text-[13px] font-bold text-slate-700">পার্টনারের স্বাক্ষর</div>
            <p className="text-[12px] text-slate-500 mt-0.5">{partner.name}</p>
          </div>
          <div>
            {partner.director_signature_url
              ? <img src={partner.director_signature_url} alt="" crossOrigin="anonymous" className="h-12 mx-auto object-contain" />
              : <div className="h-12" />}
            <div className="border-t-2 border-slate-400 pt-2 text-[13px] font-bold text-slate-700">পরিচালকের স্বাক্ষর</div>
            <p className="text-[12px] text-slate-500 mt-0.5">{bnBusinessName(businessName)}</p>
          </div>
        </div>
      </div>

      <div className="h-2" style={{ background: `linear-gradient(90deg, ${emerald}, ${gold}, ${blue})` }} />
      <div className="text-white text-center py-3 px-10 flex items-center justify-between text-[12px] font-bold" style={{ background: navy }}>
        <span>{bnBusinessName(businessName) || 'ব্যবসা'}</span>
        <span>পার্টনার ডকুমেন্ট • {formatDate(documentDate)}</span>
      </div>
    </div>
  );
}

export default function PartnersPage({ onBack }: Props) {
  const { isDemoMode, demoVersion } = useAppContext();
  const { activeBusiness, businesses, user } = useAuth();

  const [partners, setPartners] = useState<Partner[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [totalBusinessProfit, setTotalBusinessProfit] = useState(0);
  const [profitWarning, setProfitWarning] = useState('');
  const [loadingDocKey, setLoadingDocKey] = useState<string | null>(null);
  const [exportBusy, setExportBusy] = useState<string | null>(null);

  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isDetailsModalOpen, setIsDetailsModalOpen] = useState(false);
  const [isTxModalOpen, setIsTxModalOpen] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [selectedTx, setSelectedTx] = useState<Transaction | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const [selectedPartner, setSelectedPartner] = useState<Partner | null>(null);
  const [confirmation, setConfirmation] = useState<PartnerSnapshot | null>(null);
  const [txConfirmation, setTxConfirmation] = useState<TxConfirmation | null>(null);
  const [documentSnapshot, setDocumentSnapshot] = useState<PartnerSnapshot | null>(null);
  const [docView, setDocView] = useState<'document' | 'idcard'>('document');
  const [idCardDesign, setIdCardDesign] = useState<IdCardDesign>(1);
  const [pendingExport, setPendingExport] = useState<ExportKind | null>(null);
  const [txType, setTxType] = useState<TxType>('investment');

  const emptyPartnerForm = {
    name: '', name_en: '', phone: '', phone_2: '', address: '', initialInvestment: '',
    position: '', position_en: '', email: '', nid: '', note: '',
    father_name: '', date_of_birth: '', card_expiry: '', card_terms: '',
    nominee_name: '', nominee_mobile: '', nominee_address: '', nominee_nid: '', partnerMode: 'depot' as 'depot' | 'shop',
  };
  const [partnerForm, setPartnerForm] = useState(emptyPartnerForm);
  const [txForm, setTxForm] = useState({ amount: '', date: todayLocalDate(), payment_method: 'cash', bank_name: '', note: '' });
  const [partnerImage, setPartnerImage] = useState<File | null>(null);
  const [nomineeImage, setNomineeImage] = useState<File | null>(null);
  const [signatureImage, setSignatureImage] = useState<File | null>(null);
  const [partnerDocs, setPartnerDocs] = useState<File[]>([]);
  const [removedPartnerDocs, setRemovedPartnerDocs] = useState<string[]>([]);
  const [partnerPhotoRemoved, setPartnerPhotoRemoved] = useState(false);
  const nomineeImageInputRef = useRef<HTMLInputElement>(null);
  const signatureInputRef = useRef<HTMLInputElement>(null);
  const documentRef = useRef<HTMLDivElement | null>(null);
  const duplicateWarnedRef = useRef<string>('');

  const showToast = showAppToast; // ধাপ ৫: global toast একটাই

  const businessName = activeBusiness?.name || (isDemoMode ? 'ডেমো ব্যবসা' : '');
  const businessLogo = (activeBusiness as any)?.logo_url || null;
  // fix16: মোডের একটাই উৎস — লাইভে সক্রিয় ব্যবসার ধরন; ডেমোতে
  // সংরক্ষিত মোড (ডেমোতে ব্যবসা বদলায় না, শুধু মোড বদলায়)।
  const currentUiMode: 'shop' | 'depot' = isDemoMode
    ? (() => { try { return localStorage.getItem('appMode') === 'depot' ? 'depot' : 'shop'; } catch { return 'shop'; } })()
    : ((activeBusiness as any)?.type === 'depot' ? 'depot' : 'shop');
  // Hazrat-এর সিদ্ধান্ত (2026-12-20 সন্ধ্যা): পার্টনারই মোড অনুযায়ী
  // আলাদা — দোকানের পার্টনার দোকানে, ডিপোর পার্টনার ডিপোতে।
  // মূলধন/লাভের ভাগ/ব্যালান্স শুধু ওই মোডের পার্টনারদের মধ্যে হিসাব।
  const isDepotMode = currentUiMode === 'depot';
  const modeLabel = isDepotMode ? 'ডিপো' : 'দোকান';

  const fetchData = async () => {
    setIsLoading(true);
    try {
      if (isDemoMode) {
        const mappedPartners: Partner[] = demoPartners.filter((p: any) => partnerIsDepot(p) === isDepotMode).map((p: any) => ({
          ...p,
          phone_2: p.phone_2 || '',
          position: p.position || '',
          name_en: p.name_en || '',
          position_en: p.position_en || '',
          note: p.note || '',
          documents: p.documents || [],
          email: p.email || '',
          nid: p.nid || '',
          nominee_name: p.nominee_name || '',
          nominee_mobile: p.nominee_mobile || '',
          nominee_address: p.nominee_address || '',
          nominee_nid: p.nominee_nid || '',
          nominee_photo_url: p.nominee_photo_url || '',
          father_name: p.father_name || '',
          date_of_birth: p.date_of_birth || '',
          card_expiry: p.card_expiry || '',
          card_terms: p.card_terms || '',
          director_signature_url: p.director_signature_url || '',
          transactions: sortTransactions(
            demoPartnerTransactions
              .filter((t: any) => t.partner_id === p.id)
              .map((t: any) => normalizeTx(t))
          ),
        }));
        setPartners(mappedPartners);
        setTotalBusinessProfit(demoBusinessProfitNow(isDepotMode));
      } else {
        if (!user || !activeBusiness?.id) return;

        // fix16: পার্টনার শুধু সক্রিয় ব্যবসার (SQL 16 পার্টনারের
        // business_id মোডের ব্যবসায় বসিয়ে দেয়; is_depot ছাঁকনি
        // বাড়তি পাহারা হিসেবে থাকে)।
        const bizIds = [activeBusiness.id];

        const partnerRes = await fetchAllPaged((f, t) => supabase.from('partners').select('*').in('business_id', bizIds).is('deleted_at', null).order('id').range(f, t));
        if (partnerRes.error) throw partnerRes.error;
        const partnerIds = (partnerRes.data || []).map((p: any) => p.id);
        const txRes = partnerIds.length
          ? await fetchAllPaged((f, t) => supabase.from('partner_transactions').select('*').in('partner_id', partnerIds).is('deleted_at', null).order('id').range(f, t))
          : { data: [] as any[], error: null };
        if (txRes.error) throw txRes.error;

        const merged: Partner[] = (partnerRes.data || [])
          .filter((p: any) => partnerIsDepot(p) === isDepotMode)
          .map((p: any) => ({
          ...p,
          transactions: sortTransactions((txRes.data || []).filter((t: any) => t.partner_id === p.id).map(normalizeTx)),
        }));
        setPartners(merged);

        // মোট ব্যবসায়িক লাভ — মোড অনুযায়ী আলাদা (Hazrat 2026-12-20):
        // ডিপো মোডে শুধু ডিপোর বিক্রি (is_depot) + ডিলারে পাঠানোর
        // margin (কোম্পানি সরাসরি ও ডিপো বিক্রির ledger row বাদে)
        // − ডিপোর খরচ; দোকান মোডে শুধু দোকানের বিক্রি − দোকানের
        // খরচ (সক্রিয় ব্যবসারই)। লাভের সূত্র একটাই: Σ(বিক্রিমূল্য − কেনা দাম) − খরচ।
        // মোছা (soft-deleted) ডাটা বাদ; is_depot/deleted_at কলাম না
        // থাকলে ফিল্টার ছাড়া আবার চেষ্টা (নীরবে ০ ধরা নয়)।
        const sumModeExpenses = async () => {
          const attempts = [
            () => fetchAllPaged((f, t) => supabase.from('expenses').select('id, amount, is_depot').in('business_id', bizIds).is('deleted_at', null).order('id').range(f, t)),
            () => fetchAllPaged((f, t) => supabase.from('expenses').select('id, amount, is_depot').in('business_id', bizIds).order('id').range(f, t)),
            () => fetchAllPaged((f, t) => supabase.from('expenses').select('id, amount').in('business_id', bizIds).is('deleted_at', null).order('id').range(f, t)),
            () => fetchAllPaged((f, t) => supabase.from('expenses').select('id, amount').in('business_id', bizIds).order('id').range(f, t)),
          ];
          let lastError: any = null;
          for (const attempt of attempts) {
            const res = await attempt();
            if (!res.error) {
              const rows = (res.data || []) as any[];
              const scoped = rows.some(r => 'is_depot' in r)
                ? rows.filter(r => Boolean(r.is_depot) === isDepotMode)
                : rows;
              return scoped.reduce((a: number, c: any) => a + Number(c.amount || 0), 0);
            }
            lastError = res.error;
          }
          throw lastError;
        };
        const fetchModeSales = async () => {
          const attempts = [
            () => fetchAllPaged((f, t) => supabase.from('sales').select('id, total_amount, discount, is_depot, deleted_at').in('business_id', bizIds).is('deleted_at', null).order('id').range(f, t)),
            () => fetchAllPaged((f, t) => supabase.from('sales').select('id, total_amount, discount, is_depot').in('business_id', bizIds).order('id').range(f, t)),
            () => fetchAllPaged((f, t) => supabase.from('sales').select('id, total_amount, discount, deleted_at').in('business_id', bizIds).is('deleted_at', null).order('id').range(f, t)),
            () => fetchAllPaged((f, t) => supabase.from('sales').select('id, total_amount, discount').in('business_id', bizIds).order('id').range(f, t)),
          ];
          let lastError: any = null;
          for (const attempt of attempts) {
            const res = await attempt();
            if (!res.error) {
              const rows = (res.data || []) as any[];
              return rows.some(r => 'is_depot' in r)
                ? rows.filter(r => Boolean(r.is_depot) === isDepotMode)
                : rows;
            }
            lastError = res.error;
          }
          throw lastError;
        };
        const [allSales, tExp, dealerLedgerRows] = await Promise.all([
          fetchModeSales(),
          sumModeExpenses(),
          isDepotMode ? fetchDealerLedgerForProfit(bizIds) : Promise.resolve([] as any[]),
        ]);
        const saleItemsByParent = await fetchItemsByParentIds(
          'sale_items', 'sale_id', allSales.map((x: any) => x.id),
          'sale_id, product_id, quantity, rate, total',
        );
        const salesWithItems = allSales.map((x: any) => ({
          ...x, sale_items: saleItemsByParent.get(String(x.id)) || [],
        }));
        // দরকারি product_id জানার পর কেনা দামের ম্যাপ — ম্যাপে নেই
        // এমন আইডিরও দাম ক্রয়ের দলিল থেকে খোঁজা হয় (fix16)।
        const neededIds = [
          ...salesWithItems.flatMap((x: any) => (x.sale_items || []).map((i: any) => i.product_id)),
          ...(dealerLedgerRows || []).map((r: any) => r.product_id),
        ];
        const purchasePriceMap = await fetchPurchasePriceMap(bizIds, neededIds);
        const salesMargin = salesMarginOf(salesWithItems, purchasePriceMap);
        const ledgerMargin = dealerLedgerMarginOf(dealerLedgerRows, purchasePriceMap);
        setTotalBusinessProfit(profitOf(salesMargin.margin + ledgerMargin.margin, tExp));
        const missingLines = salesMargin.missingCostLines + ledgerMargin.missingCostLines;
        const salesTotal = allSales.reduce((a: number, x: any) => a + Number(x.total_amount || 0), 0);
        const marginEmpty = salesMargin.margin === 0 && ledgerMargin.margin === 0;
        setProfitWarning(missingLines > 0 || salesMargin.noItemSales > 0 || purchasePriceMap.fallbackError
            || (salesTotal > 0 && marginEmpty)
          ? `সতর্কতা: ${missingLines > 0 ? `${formatMoney(missingLines)}টি লাইনের কেনা দাম পাওয়া যায়নি। ` : ''}${salesMargin.noItemSales > 0 ? `${formatMoney(salesMargin.noItemSales)}টি বিক্রিতে আইটেমের তথ্য নেই। ` : ''}${salesTotal > 0 && marginEmpty ? 'বিক্রি আছে কিন্তু লাভের হিসাবের ইনপুট (কেনা দাম/আইটেম) পাওয়া যায়নি — লাভ কম দেখাতে পারে। ' : ''}${purchasePriceMap.fallbackError ? `ক্রয়ের দলিল থেকে কেনা দাম খোঁজা যায়নি (${purchasePriceMap.fallbackError})। ` : ''}পণ্য তালিকা থেকে ওই পণ্যের কেনা দাম বসিয়ে দিলে লাভে ধরা হবে।`
          : '');
      }
    } catch (error: any) {
      showToast('ডাটা লোডে সমস্যা: ' + (error?.message || error), 'error');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => { fetchData(); }, [isDemoMode, demoVersion, activeBusiness?.id, currentUiMode]);

  const totalCapitalAll = useMemo(
    () => partners.reduce((sum, p) => sum + capitalOf(p), 0),
    [partners]
  );

  const metricsOf = (partner: Partner, list: Partner[] = partners) =>
    computeMetrics(partner, list, totalBusinessProfit);

  // ফর্মে হিসাব করা অনুপাত: এডিটের সময় আগের বিনিয়োগ লেনদেনও মূলধনে থাকে।
  const prospective = useMemo(() => {
    const initial = toMoney(partnerForm.initialInvestment);
    const editingPartner = isEditing && selectedPartner
      ? partners.find(p => p.id === selectedPartner.id) || selectedPartner
      : null;
    const existingInvestment = editingPartner ? investmentOf(editingPartner) : 0;
    const capital = initial + existingInvestment;
    const otherCapital = partners
      .filter(p => !editingPartner || p.id !== editingPartner.id)
      .reduce((sum, p) => sum + capitalOf(p), 0);
    const totalCapital = otherCapital + capital;
    // একমাত্র পার্টনার হলে ১০০% (অন্য কারো মূলধন না থাকলে)।
    const ratioPercent = otherCapital === 0 ? 100 : (totalCapital > 0 ? (capital / totalCapital) * 100 : 0);
    return { initial, existingInvestment, capital, totalCapital, ratioPercent };
  }, [partnerForm.initialInvestment, isEditing, selectedPartner, partners]);

  const handleViewDocument = async (fileKey: string) => {
    try {
      setLoadingDocKey(fileKey);
      let url = fileKey;
      if (!fileKey.startsWith('http') && !fileKey.startsWith('blob:')) {
        url = await getUpstashFileUrl(fileKey);
      }
      const link = document.createElement('a');
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.click();
    } catch (error: any) {
      showToast('ফাইল দেখতে সমস্যা হয়েছে: ' + (error?.message || error), 'error');
    } finally {
      setLoadingDocKey(null);
    }
  };

  const openAddPartner = () => {
    setIsEditing(false);
    setSelectedPartner(null);
    setPartnerForm({ ...emptyPartnerForm, partnerMode: isDepotMode ? 'depot' : 'shop' });
    setPartnerImage(null);
    setNomineeImage(null);
    setSignatureImage(null);
    setPartnerDocs([]); setRemovedPartnerDocs([]); setPartnerPhotoRemoved(false);
    setIsAddModalOpen(true);
  };

  const openEditPartner = (partner: Partner) => {
    setSelectedPartner(partner);
    setPartnerForm({
      name: partner.name || '',
      name_en: partner.name_en || '',
      phone: partner.phone || '',
      phone_2: partner.phone_2 || '',
      address: partner.address || '',
      initialInvestment: partner.initial_capital?.toString() || '0',
      position: partner.position || '',
      position_en: partner.position_en || '',
      email: partner.email || '',
      nid: partner.nid || '',
      note: partner.note || '',
      father_name: partner.father_name || '',
      date_of_birth: partner.date_of_birth || '',
      card_expiry: partner.card_expiry || '',
      card_terms: partner.card_terms || '',
      nominee_name: partner.nominee_name || '',
      nominee_mobile: partner.nominee_mobile || '',
      nominee_address: partner.nominee_address || '',
      nominee_nid: partner.nominee_nid || '',
      partnerMode: partnerIsDepot(partner) ? 'depot' : 'shop',
    });
    setIsEditing(true);
    setPartnerImage(null);
    setNomineeImage(null);
    setSignatureImage(null);
    setPartnerDocs([]); setRemovedPartnerDocs([]); setPartnerPhotoRemoved(false);
    setIsAddModalOpen(true);
  };

  const handleSavePartner = async () => {
    if (!partnerForm.name.trim()) return showToast('পার্টনারের নাম আবশ্যক', 'error');
    // fix round 8 (F): নতুন পার্টনারে এনআইডি বাধ্যতামূলক (ক্লায়েন্ট-নোট)।
    // এডিটে পুরনো পার্টনারের এনআইডি খালি থাকলে আটকায় না — ফর্মে শুধু
    // সতর্ক লেখা দেখায়। নমিনি ঐচ্ছিকই থাকে।
    if (!isEditing && !partnerForm.nid.trim()) return showToast('নতুন পার্টনারের এনআইডি নম্বর আবশ্যক', 'error');
    // ধাপ ২: ডুপ্লিকেট সতর্কতা — একই মোবাইল বা একই নামের পার্টনার
    // আগে থাকলে প্রথমবার সতর্ক করে থামে (মূলধন দুই রেকর্ডে ভাগ হওয়া
    // ঠেকাতে); সত্যিই আলাদা ব্যক্তি হলে আবার সেভ চাপলে যোগ হবে।
    if (!isEditing) {
      const phoneKey = partnerForm.phone.replace(/\D/g, '').slice(-11);
      const nameKey = partnerForm.name.trim().toLowerCase().replace(/\s+/g, ' ');
      const dup = partners.find(p =>
        (phoneKey.length >= 10 && String(p.phone || '').replace(/\D/g, '').slice(-11) === phoneKey) ||
        String(p.name || '').trim().toLowerCase().replace(/\s+/g, ' ') === nameKey
      );
      const warnKey = `${nameKey}|${phoneKey}`;
      if (dup && duplicateWarnedRef.current !== warnKey) {
        duplicateWarnedRef.current = warnKey;
        return showToast(`"${dup.name}" নামে/নম্বরে পার্টনার আগে থেকেই আছেন — একই ব্যক্তি হলে তাঁর রেকর্ডেই বিনিয়োগ যোগ করুন। আলাদা ব্যক্তি হলে আবার সেভ চাপুন।`, 'error');
      }
    }
    if (partnerForm.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(partnerForm.email.trim())) {
      return showToast('সঠিক ইমেইল ঠিকানা লিখুন', 'error');
    }
    // ধাপ ৫: ফর্ম যাচাই — নম্বর দিলে ব্যবহারযোগ্য হতে হবে (WhatsApp-এর জন্যও),
    // প্রাথমিক বিনিয়োগ পূর্ণ টাকায়।
    if (partnerForm.phone.trim() && !normalizeWaNumber(partnerForm.phone)) return showToast('সঠিক মোবাইল নম্বর দিন (যেমন 017xxxxxxxx)', 'error');
    if (partnerForm.phone_2.trim() && !normalizeWaNumber(partnerForm.phone_2)) return showToast('দ্বিতীয় মোবাইল নম্বর সঠিক নয়', 'error');
    if (partnerForm.nominee_mobile.trim() && !normalizeWaNumber(partnerForm.nominee_mobile)) return showToast('নমিনির মোবাইল নম্বর সঠিক নয়', 'error');
    const invErr = moneyInputError(partnerForm.initialInvestment, 'প্রাথমিক বিনিয়োগ');
    if (invErr) return showToast(invErr, 'error');

    const wasEditing = isEditing && !!selectedPartner;
    // সিদ্ধান্ত: share_percentage কলাম মুছা হয়নি; payload-এ হিসাব করা
    // মূলধন-অনুপাত (২ দশমিক) পাঠানো হয়, যাতে পুরনো রিপোর্ট/কলাম অর্থবহ থাকে।
    // তবে UI কখনো এই মান পড়ে না — সবসময় মূলধন থেকে লাইভ হিসাব করে।
    const calculatedShare = Math.round(prospective.ratioPercent * 100) / 100;
    const initialCapital = toMoney(partnerForm.initialInvestment);

    setIsSaving(true);
    try {
      let savedPartner: Partner;
      let snapshotPartners: Partner[];

      if (!isDemoMode) {
        if (!activeBusiness?.id) throw new Error('সক্রিয় ব্যবসা পাওয়া যায়নি — আবার লগইন করে চেষ্টা করুন');

        let uploadedImageUrl = partnerPhotoRemoved ? '' : (selectedPartner?.image_url || '');
        let uploadedNomineePhotoUrl = selectedPartner?.nominee_photo_url || '';
        // ডকুমেন্ট একাধিক (2026-12-22): আগেরগুলোর সঙ্গে নতুনগুলো যোগ হয়।
        const existingDocs = (wasEditing && selectedPartner ? partnerDocuments(selectedPartner) : []).filter(d => !removedPartnerDocs.includes(d));
        let allDocs = existingDocs;

        if (partnerImage) uploadedImageUrl = await uploadImageToSupabase(partnerImage, 'partners');
        if (nomineeImage) uploadedNomineePhotoUrl = await uploadImageToSupabase(nomineeImage, 'partner_nominees');
        let uploadedSignatureUrl = selectedPartner?.director_signature_url || '';
        if (signatureImage) uploadedSignatureUrl = await uploadImageToSupabase(signatureImage, 'partner_signatures');
        if (partnerDocs.length) {
          const newKeys = await uploadDocumentFiles(partnerDocs, 'partner_docs');
          allDocs = [...existingDocs, ...newKeys];
        }
        const uploadedDocKey = allDocs[0] || '';

        const partnerData: Record<string, any> = {
          name: partnerForm.name.trim(),
          phone: partnerForm.phone.trim(),
          phone_2: partnerForm.phone_2.trim(),
          address: partnerForm.address.trim(),
          position: partnerForm.position.trim() || null,
          name_en: partnerForm.name_en.trim() || null,
          position_en: partnerForm.position_en.trim() || null,
          note: partnerForm.note.trim() || null,
          documents: allDocs,
          email: partnerForm.email.trim() || null,
          nid: partnerForm.nid.trim() || null,
          nominee_name: partnerForm.nominee_name.trim() || null,
          nominee_mobile: partnerForm.nominee_mobile.trim() || null,
          nominee_address: partnerForm.nominee_address.trim() || null,
          nominee_nid: partnerForm.nominee_nid.trim() || null,
          nominee_photo_url: uploadedNomineePhotoUrl || null,
          father_name: partnerForm.father_name.trim() || null,
          date_of_birth: partnerForm.date_of_birth || null,
          card_expiry: partnerForm.card_expiry || null,
          card_terms: partnerForm.card_terms.trim() || null,
          director_signature_url: uploadedSignatureUrl || null,
          share_percentage: calculatedShare,
          initial_capital: initialCapital,
          image_url: uploadedImageUrl,
          document_url: uploadedDocKey,
          is_depot: partnerForm.partnerMode === 'depot',
          // fix16: পার্টনার যে মোডের, সেই মোডের ব্যবসাতেই থাকবেন —
          // মোড বদলে সেভ করলে business_id-ও সেই ব্যবসায় যায়,
          // নইলে কোনো তালিকাতেই দেখাতেন না।
          business_id: (businesses.find(b => b.type === partnerForm.partnerMode)?.id) || activeBusiness.id,
        };

        // insert/update-এর returned row-ই আসল পরিচয় — fake id
        // (new-<timestamp>) দিয়ে পরে লেনদেন বসালে তা কোনো আসল
        // পার্টনারের সঙ্গে মিলত না। 0 row ফিরলে সেভ হয়নি ধরা হয়।
        // SQL ১৬/১৭ চালানো না থাকলে ওই ঘরগুলো বাদ দিয়ে সেভ — পার্টনার
        // হারাবে না; কোন ঘর বাদ গেল তা বার্তায় জানানো হয়।
        const droppableCols = ['is_depot', 'name_en', 'position_en', 'note', 'documents', 'father_name', 'date_of_birth', 'card_expiry', 'card_terms', 'director_signature_url'];
        const payload: Record<string, any> = { ...partnerData };
        const droppedCols: string[] = [];
        let saveAttempt: any = null;
        for (let attempt = 0; attempt < droppableCols.length + 1; attempt++) {
          saveAttempt = wasEditing && selectedPartner
            ? await supabase.from('partners').update(payload).eq('id', selectedPartner.id).select('*')
            : await supabase.from('partners').insert([payload]).select('*');
          if (!saveAttempt.error) break;
          const missing = droppableCols.find(c => c in payload && isMissingColumnError(saveAttempt.error, [c]));
          if (!missing) break;
          droppedCols.push(missing);
          delete payload[missing];
        }
        if (!saveAttempt.error && droppedCols.length) {
          showToast(`পার্টনার সেভ হয়েছে, তবে ${droppedCols.includes('is_depot') ? 'মোড আলাদা করতে SQL ১৬' : 'আইডি কার্ডের নতুন তথ্য (পিতার নাম, জন্ম তারিখ, মেয়াদ, শর্ত, স্বাক্ষর) রাখতে SQL ১৯'} চালাতে হবে।`, 'error');
        }
        const { data: savedRows, error: saveErr } = saveAttempt;
        if (saveErr) throw saveErr;
        const savedRow = (savedRows || [])[0];
        if (!savedRow?.id) throw new Error('পার্টনার সেভ হয়েছে কি না নিশ্চিত হওয়া যায়নি — তালিকা রিফ্রেশ করে দেখুন, আবার সেভ চাপবেন না।');

        savedPartner = {
          ...(wasEditing && selectedPartner ? selectedPartner : { transactions: [] as Transaction[] }),
          ...savedRow,
          id: savedRow.id,
          name: partnerData.name,
          phone: partnerData.phone,
          phone_2: partnerData.phone_2,
          address: partnerData.address,
          position: partnerData.position,
          name_en: partnerData.name_en,
          position_en: partnerData.position_en,
          note: partnerData.note,
          documents: allDocs,
          email: partnerData.email,
          nid: partnerData.nid,
          nominee_name: partnerData.nominee_name,
          nominee_mobile: partnerData.nominee_mobile,
          nominee_address: partnerData.nominee_address,
          nominee_nid: partnerData.nominee_nid,
          nominee_photo_url: partnerData.nominee_photo_url,
          father_name: partnerData.father_name,
          date_of_birth: partnerData.date_of_birth,
          card_expiry: partnerData.card_expiry,
          card_terms: partnerData.card_terms,
          director_signature_url: partnerData.director_signature_url,
          share_percentage: calculatedShare,
          initial_capital: initialCapital,
          image_url: uploadedImageUrl,
          document_url: uploadedDocKey,
          is_depot: partnerForm.partnerMode === 'depot',
          transactions: wasEditing && selectedPartner ? selectedPartner.transactions || [] : [],
        };
        snapshotPartners = (partnerForm.partnerMode === 'depot') !== isDepotMode
          ? partners.filter(p => p.id !== savedPartner.id)
          : wasEditing
            ? partners.map(p => p.id === savedPartner.id ? savedPartner : p)
            : [savedPartner, ...partners];
        void fetchData();
      } else {
        // ডেমো: সব নতুন ঘর লোকাল স্টেটেই সেভ হয়, ডেমো ডাটা ভাঙে না।
        const base: Partner = {
          ...(wasEditing && selectedPartner ? selectedPartner : { transactions: [] as Transaction[] }),
          id: wasEditing && selectedPartner ? selectedPartner.id : Date.now().toString(),
          name: partnerForm.name.trim(),
          phone: partnerForm.phone.trim(),
          phone_2: partnerForm.phone_2.trim(),
          address: partnerForm.address.trim(),
          position: partnerForm.position.trim(),
          name_en: partnerForm.name_en.trim(),
          position_en: partnerForm.position_en.trim(),
          note: partnerForm.note.trim(),
          email: partnerForm.email.trim(),
          nid: partnerForm.nid.trim(),
          nominee_name: partnerForm.nominee_name.trim(),
          nominee_mobile: partnerForm.nominee_mobile.trim(),
          nominee_address: partnerForm.nominee_address.trim(),
          nominee_nid: partnerForm.nominee_nid.trim(),
          nominee_photo_url: nomineeImage
            ? URL.createObjectURL(nomineeImage)
            : (wasEditing && selectedPartner ? selectedPartner.nominee_photo_url || '' : ''),
          father_name: partnerForm.father_name.trim(),
          date_of_birth: partnerForm.date_of_birth,
          card_expiry: partnerForm.card_expiry,
          card_terms: partnerForm.card_terms.trim(),
          director_signature_url: signatureImage
            ? URL.createObjectURL(signatureImage)
            : (wasEditing && selectedPartner ? selectedPartner.director_signature_url || '' : ''),
          share_percentage: calculatedShare,
          initial_capital: initialCapital,
          image_url: partnerImage
            ? URL.createObjectURL(partnerImage)
            : (partnerPhotoRemoved ? '' : (wasEditing && selectedPartner ? selectedPartner.image_url || '' : '')),
          documents: [
            ...(wasEditing && selectedPartner ? partnerDocuments(selectedPartner).filter(d => !removedPartnerDocs.includes(d)) : []),
            ...partnerDocs.map(f => f.type === 'application/pdf' ? 'dummy-pdf-key' : URL.createObjectURL(f)),
          ],
          document_url: (wasEditing && selectedPartner ? selectedPartner.document_url || '' : '')
            || (partnerDocs[0] ? (partnerDocs[0].type === 'application/pdf' ? 'dummy-pdf-key' : URL.createObjectURL(partnerDocs[0])) : ''),
          is_depot: partnerForm.partnerMode === 'depot',
          transactions: wasEditing && selectedPartner ? selectedPartner.transactions || [] : [],
        };
        savedPartner = base;
        demoUpsertPartner({
          id: base.id, name: base.name, phone: base.phone, phone_2: base.phone_2,
          address: base.address, position: base.position, name_en: base.name_en,
          position_en: base.position_en, note: base.note, documents: base.documents,
          email: base.email, nid: base.nid,
          nominee_name: base.nominee_name, nominee_mobile: base.nominee_mobile,
          nominee_address: base.nominee_address, nominee_nid: base.nominee_nid,
          nominee_photo_url: base.nominee_photo_url,
          father_name: base.father_name, date_of_birth: base.date_of_birth,
          card_expiry: base.card_expiry, card_terms: base.card_terms,
          director_signature_url: base.director_signature_url,
          share_percentage: base.share_percentage, initial_capital: base.initial_capital,
          image_url: base.image_url, document_url: base.document_url, is_depot: base.is_depot,
        }, partnerForm.partnerMode === 'depot');
        snapshotPartners = (partnerForm.partnerMode === 'depot') !== isDepotMode
          ? partners.filter(p => p.id !== base.id)
          : wasEditing
            ? partners.map(p => p.id === base.id ? base : p)
            : [base, ...partners];
        setPartners(snapshotPartners);
        if (wasEditing) setSelectedPartner(base);
      }

      setIsAddModalOpen(false);
      if (!wasEditing) {
        setConfirmation({ partner: savedPartner, partners: snapshotPartners });
      }
      showToast(wasEditing ? 'আপডেট হয়েছে!' : 'পার্টনার যোগ হয়েছে!');
    } catch (error: any) {
      showToast(friendlyDbError(error, NEW_PARTNER_COLUMNS), 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const openTxModal = (type: TxType) => {
    setTxType(type);
    setTxForm({ amount: '', date: todayLocalDate(), payment_method: 'cash', bank_name: '', note: '' });
    setIsTxModalOpen(true);
  };

  const handleSaveTx = async () => {
    if (isSaving) return; // M-30: দ্বিগুণ ক্লিকে ডুপ্লিকেট নয়
    const amtErr = moneyInputError(txForm.amount, 'পরিমাণ');
    if (amtErr) return showToast(amtErr, 'error');
    const txAmount = toMoney(txForm.amount);
    if (!selectedPartner) return;
    if (!txForm.amount || txAmount <= 0) return showToast('সঠিক পরিমাণ লিখুন', 'error');
    if (!txForm.date) return showToast('তারিখ দিন', 'error');
    if (txForm.date > todayLocalDate()) return showToast('ভবিষ্যৎ তারিখে লেনদেন বসানো যাবে না', 'error');
    if (!txForm.payment_method) return showToast('মাধ্যম বেছে নিন', 'error');
    if (txForm.payment_method === 'bank' && !txForm.bank_name.trim()) return showToast('কোন ব্যাংক তা বেছে নিন', 'error');

    const currentMetrics = metricsOf(selectedPartner);
    if (txType === 'withdrawal' && txAmount > currentMetrics.balance) {
      return showToast(
        `উত্তোলন ব্যালান্সের বেশি হতে পারবে না। বর্তমান ব্যালান্স (${modeLabel} মোডের লাভসহ) ${moneyText(currentMetrics.balance)} — সর্বোচ্চ ${moneyText(Math.max(0, Math.floor(currentMetrics.balance)))} উত্তোলন করা যাবে।`,
        'error'
      );
    }

    setIsSaving(true);
    try {
      const finalAmount = txType === 'investment' ? txAmount : -txAmount;
      // নোট নোটের জায়গাতেই থাকে (2026-12-22): না দিলে খালি —
      // শিরোনাম সবসময় লেনদেনের ধরন (বিনিয়োগ/উত্তোলন) থেকে আসে।
      const noteText = txForm.note.trim();
      const bankName = txForm.payment_method === 'bank' ? txForm.bank_name.trim() : '';
      // সেভ-পরবর্তী অবস্থা — WhatsApp প্রম্পটের ব্যালান্স এখান থেকে হিসাব হবে।
      let savedPartner: Partner | null = null;
      let savedPartners: Partner[] = partners;
      let paymentMethodUnsaved = false;
      let bankNameUnsaved = false;

      if (isDemoMode) {
        const savedTx = demoRecordPartnerTx({
          partnerId: selectedPartner.id,
          amount: finalAmount,
          note: noteText,
          date: txForm.date,
          paymentMethod: txForm.payment_method,
          bankName,
          isDepot: currentUiMode === 'depot',
        });
        const newTx: Transaction = {
          id: savedTx.id,
          amount: finalAmount,
          date: txForm.date,
          note: noteText,
          payment_method: txForm.payment_method,
          bank_name: bankName || null,
        };
        const updatedPartner = {
          ...selectedPartner,
          transactions: sortTransactions([newTx, ...(selectedPartner.transactions || [])]),
        };
        savedPartner = updatedPartner;
        savedPartners = partners.map(p => p.id === selectedPartner.id ? updatedPartner : p);
        setPartners(savedPartners);
        setSelectedPartner(updatedPartner);
      } else {
        // fix13: লাইভ টেবিলে business_id/type/date NOT NULL থাকতে পারে
        // (মূল schema রিপোতে নেই) — তাই সবগুলোই পাঠানো হয়। কোনো কলাম
        // লাইভে না থাকলে (PGRST204/42703/schema cache) সেই কলাম বাদ
        // দিয়ে, check constraint-এ আটকালে মাধ্যম বাদ দিয়ে (মাধ্যম নোটে
        // লিখে) / ধরনের বিকল্প মানে ধাপে ধাপে পুনঃচেষ্টা — মূল লেনদেন
        // যেন সেভ হয়। insert সফল হলেই থামে, দ্বিগুণ সেভ হয় না।
        const payload: Record<string, any> = {
          partner_id: selectedPartner.id,
          business_id: selectedPartner.business_id || activeBusiness?.id || null,
          type: txType,
          amount: finalAmount,
          note: noteText,
          transaction_date: txForm.date,
          date: txForm.date,
          payment_method: txForm.payment_method,
          bank_name: bankName || null,
        };
        if (!payload.business_id) delete payload.business_id;
        if (!payload.bank_name) delete payload.bank_name;
        const droppable = ['bank_name', 'business_id', 'type', 'date', 'transaction_date', 'payment_method'];
        let txErr: any = null;
        let checkStage = 0;
        for (let attempt = 0; attempt < 10; attempt++) {
          const res = await supabase.from('partner_transactions').insert([{ ...payload }]);
          txErr = res.error;
          if (!txErr) break;
          const msg = String(txErr.message || '');
          const probe = `${msg} ${String(txErr.details || '')} ${String(txErr.code || '')}`;
          const missingCol = msg.match(/Could not find the '([^']+)' column/i)?.[1]
            || msg.match(/column "?([a-z_]+)"? (?:of relation [^ ]+ )?does not exist/i)?.[1]
            || msg.match(/'([a-z_]+)' column/i)?.[1];
          if (missingCol && droppable.includes(missingCol) && missingCol in payload) {
            if (missingCol === 'payment_method') paymentMethodUnsaved = true;
            if (missingCol === 'bank_name') bankNameUnsaved = true;
            delete payload[missingCol];
            continue;
          }
          if ((txErr.code === 'PGRST204' || txErr.code === '42703' || /schema cache/i.test(probe))
            && droppable.some(c => c in payload)) {
            // কোন কলাম তা বোঝা যায়নি — ঐচ্ছিক কলাম একে একে বাদ।
            const col = droppable.find(c => c in payload)!;
            if (col === 'payment_method') paymentMethodUnsaved = true;
            if (col === 'bank_name') bankNameUnsaved = true;
            delete payload[col];
            continue;
          }
          if (/foreign key|23503/i.test(probe) && 'business_id' in payload
            && /business_id/.test(probe)) {
            delete payload.business_id;
            continue;
          }
          if (/check constraint|23514/i.test(probe)) {
            checkStage += 1;
            if (checkStage === 1 && 'payment_method' in payload) {
              // মাধ্যমের মান অনুমোদিত তালিকায় নেই — মাধ্যম বাদ দিয়ে
              // সেভ, তবে তথ্য হারাবে না: মাধ্যম নোটে লিখে দেওয়া হয়
              // এবং সেভের পর বার্তায় জানানো হয়।
              paymentMethodUnsaved = true;
              delete payload.payment_method;
              payload.note = `${noteText} (মাধ্যম: ${paymentMethodLabel(txForm.payment_method)})`;
              continue;
            }
            if (checkStage === 2 && 'type' in payload) {
              payload.type = txType === 'investment' ? 'deposit' : 'withdraw';
              continue;
            }
            if (checkStage === 3 && 'type' in payload) {
              delete payload.type;
              continue;
            }
          }
          break;
        }
        if (txErr) throw txErr;

        const { data: newTxs, error: reloadErr } = await supabase
          .from('partner_transactions')
          .select('*')
          .eq('partner_id', selectedPartner.id)
          .is('deleted_at', null);
        if (reloadErr) {
          // M-30: লেনদেন সেভ হয়ে গেছে — reload ব্যর্থ হলেও মোডাল বন্ধ,
          // যাতে আবার সেভ চেপে ডুপ্লিকেট না হয়। WhatsApp প্রম্পটের
          // ব্যালান্সের জন্য সেভ হওয়া লেনদেনটা লোকালি যোগ করে ধরা হয়।
          const localPartner = {
            ...selectedPartner,
            transactions: sortTransactions([
              { id: `saved-${Date.now()}`, amount: finalAmount, date: txForm.date, note: noteText, payment_method: txForm.payment_method, bank_name: bankName || null },
              ...(selectedPartner.transactions || []),
            ]),
          };
          setIsTxModalOpen(false);
          setTxForm({ amount: '', date: todayLocalDate(), payment_method: 'cash', bank_name: '', note: '' });
          showToast(`লেনদেন সেভ হয়েছে${paymentMethodUnsaved ? `, তবে মাধ্যম (${paymentMethodLabel(txForm.payment_method)}) আলাদা ঘরে সংরক্ষণ হয়নি — নোটে লেখা আছে; SQL ১৩ চালালে ঠিক হবে` : ''}, তবে তালিকা রিফ্রেশ হয়নি — পেজ আবার খুলুন। আবার সেভ চাপবেন না।`, 'error');
          if (normalizeWaNumber(localPartner.phone) || normalizeWaNumber(localPartner.phone_2)) {
            setTxConfirmation({
              partner: localPartner,
              partners: partners.map(p => p.id === localPartner.id ? localPartner : p),
              type: txType, amount: txAmount, date: txForm.date,
              paymentMethod: txForm.payment_method, bankName, note: noteText,
            });
          }
          void fetchData();
          return;
        }

        const updatedPartner = {
          ...selectedPartner,
          transactions: sortTransactions((newTxs || []).map(normalizeTx)),
        };
        savedPartner = updatedPartner;
        savedPartners = partners.map(p => p.id === selectedPartner.id ? updatedPartner : p);
        setPartners(savedPartners);
        setSelectedPartner(updatedPartner);
        void fetchData();
      }
      setIsTxModalOpen(false);
      setTxForm({ amount: '', date: todayLocalDate(), payment_method: 'cash', bank_name: '', note: '' });
      showToast(`${txType === 'investment' ? 'বিনিয়োগ সেভ হয়েছে!' : 'উত্তোলন সেভ হয়েছে!'}${bankNameUnsaved ? ' তবে ব্যাংকের নাম সংরক্ষণ হয়নি — SQL ১৮ চালালে থাকবে।' : ''}${paymentMethodUnsaved ? ` তবে মাধ্যম (${paymentMethodLabel(txForm.payment_method, bankName)}) আলাদা ঘরে সংরক্ষণ হয়নি — নোটে লেখা আছে; SQL ১৩ চালালে ঠিক হবে।` : ''}`);
      // fix round 8 (F): মোবাইল নম্বর থাকলে WhatsApp আপডেটের প্রম্পট;
      // না থাকলে শুধু উপরের success বার্তাই যথেষ্ট (বোতাম নয়)।
      if (savedPartner && (normalizeWaNumber(savedPartner.phone) || normalizeWaNumber(savedPartner.phone_2))) {
        setTxConfirmation({
          partner: savedPartner, partners: savedPartners,
          type: txType, amount: txAmount, date: txForm.date,
          paymentMethod: txForm.payment_method, bankName, note: noteText,
        });
      }
    } catch (error: any) {
      showToast(friendlyDbError(error, ['payment_method']), 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteTx = async (tx: Transaction) => {
    if (!window.confirm('এই লেনদেন রিসাইকেল বিনে যাবে — মূলধন/ব্যালান্স/ক্যাশ থেকে বাদ যাবে, সেখান থেকে ফেরানো যাবে। ডিলিট করবেন?')) return false;
    try {
      if (isDemoMode) {
        const i = demoPartnerTransactions.findIndex((t: any) => String(t.id) === String(tx.id));
        if (i >= 0) demoPartnerTransactions.splice(i, 1);
      } else {
        const { error } = await supabase.from('partner_transactions').update({ deleted_at: new Date().toISOString() }).eq('id', tx.id).is('deleted_at', null);
        if (error) throw error;
      }
      if (selectedPartner) {
        const updated = { ...selectedPartner, transactions: (selectedPartner.transactions || []).filter(t => t.id !== tx.id) };
        setSelectedPartner(updated);
        setPartners(prev => prev.map(p => p.id === updated.id ? updated : p));
      }
      showToast('লেনদেন রিসাইকেল বিনে সরানো হয়েছে!');
      return true;
    } catch (e: any) { showToast('ডিলিট হয়নি: ' + (e?.message || e), 'error'); return false; }
  };

  const handleDeletePartner = async () => {
    if (!selectedPartner) return;
    setIsDeleting(true);
    try {
      const now = new Date().toISOString();
      if (isDemoMode) {
        demoDeletePartner(selectedPartner.id);
        setPartners(prev => prev.filter(p => p.id !== selectedPartner.id));
      } else {
        const { error: txDelErr } = await supabase.from('partner_transactions').update({ deleted_at: now }).eq('partner_id', selectedPartner.id);
        if (txDelErr) throw txDelErr;
        const { error: partnerDelErr } = await supabase.from('partners').update({ deleted_at: now }).eq('id', selectedPartner.id);
        if (partnerDelErr) {
          await supabase.from('partner_transactions').update({ deleted_at: null }).eq('partner_id', selectedPartner.id);
          throw partnerDelErr;
        }
        void fetchData();
      }
      setSelectedPartner(null);
      setIsDeleteModalOpen(false);
      setIsDetailsModalOpen(false);
      setIsAddModalOpen(false);
      showToast('পার্টনার এবং তার লেনদেনসমূহ রিসাইকেল বিনে সরানো হয়েছে!');
    } catch (error: any) {
      showToast('ডিলিট করতে সমস্যা: ' + (error?.message || error), 'error');
    } finally {
      setIsDeleting(false);
    }
  };

  const openWhatsApp = (partner: Partner, list: Partner[] = partners) => {
    const waNumber = normalizeWaNumber(partner.phone) || normalizeWaNumber(partner.phone_2);
    if (!waNumber) return showToast('পার্টনারের সঠিক মোবাইল নম্বর নেই — WhatsApp খোলা যাচ্ছে না', 'error');
    const m = metricsOf(partner, list);
    const lines = [
      `আসসালামু আলাইকুম ${partner.name},`,
      businessName ? `${businessName} থেকে আপনার পার্টনার হিসাবের আপডেট:` : 'আপনার পার্টনার হিসাবের আপডেট:',
      partner.position ? `পদ: ${labelBn(partner.position)}` : '',
      `মোট বিনিয়োগকৃত মূলধন: ${moneyText(m.capital)}`,
      `মূলধন-অনুপাত: ${percentText(m.ratioPercent)} (এই মোডের সবার মোট মূলধন ${moneyText(m.totalCapital)})`,
      `মোট ব্যবসায়িক লাভ (${modeLabel} মোড, সব সময়): ${moneyText(totalBusinessProfit)}`,
      `আপনার ${modeLabel} মোডের লাভের ভাগ: ${moneyText(m.profitShare)}`,
      `মোট উত্তোলন: ${moneyText(m.withdrawalTotal)}`,
      `বর্তমান ব্যালান্স (${modeLabel} মোডের লাভসহ): ${moneyText(m.balance)}`,
      `সূত্র: ${modeLabel} মোডের লাভের ভাগ = ওই মোডের মোট লাভ × (নিজের মূলধন ÷ এই মোডের সবার মোট মূলধন); ব্যালান্স = মূলধন + {modeLabel} মোডের লাভের ভাগ − উত্তোলন। ডিপো ও দোকান মোডের লাভ আলাদা হিসাব হয়।`,
      `তারিখ: ${formatDate(todayLocalDate())}`,
    ].filter(Boolean);
    // অ্যাপ নিজে বার্তা পাঠায় না — তৈরি বার্তাসহ WhatsApp খুলে দেয়।
    window.open(`https://wa.me/${waNumber}?text=${encodeURIComponent(lines.join('\n'))}`, '_blank', 'noopener,noreferrer');
  };

  // fix round 8 (F): সদ্য সেভ হওয়া বিনিয়োগ/উত্তোলনের WhatsApp আপডেট —
  // ওই লেনদেনের বিবরণ (ধরন, পরিমাণ, তারিখ, মাধ্যম) + বর্তমান ব্যালান্স।
  // আগের ধাঁচেই অ্যাপ নিজে পাঠায় না, তৈরি বার্তাসহ WhatsApp খুলে দেয়।
  const openTxWhatsApp = (conf: TxConfirmation) => {
    const waNumber = normalizeWaNumber(conf.partner.phone) || normalizeWaNumber(conf.partner.phone_2);
    if (!waNumber) return showToast('পার্টনারের সঠিক মোবাইল নম্বর নেই — WhatsApp খোলা যাচ্ছে না', 'error');
    const m = metricsOf(conf.partner, conf.partners);
    const isInvestment = conf.type === 'investment';
    const lines = [
      `আসসালামু আলাইকুম ${conf.partner.name},`,
      businessName ? `${businessName} থেকে আপনার পার্টনার হিসাবের আপডেট:` : 'আপনার পার্টনার হিসাবের আপডেট:',
      `লেনদেনের ধরন: ${isInvestment ? 'বিনিয়োগ' : 'উত্তোলন'}`,
      `পরিমাণ: ${moneyText(conf.amount)}`,
      `তারিখ: ${formatDate(conf.date)}`,
      `মাধ্যম: ${paymentMethodLabel(conf.paymentMethod, conf.bankName)}`,
      conf.note ? `নোট: ${conf.note}` : '',
      `বর্তমান ব্যালান্স (${modeLabel} মোডের লাভসহ): ${moneyText(m.balance)}`,
    ].filter(Boolean);
    window.open(`https://wa.me/${waNumber}?text=${encodeURIComponent(lines.join('\n'))}`, '_blank', 'noopener,noreferrer');
  };

  const openDocument = (snapshot: PartnerSnapshot, exportKind?: ExportKind) => {
    setDocumentSnapshot(snapshot);
    setPendingExport(exportKind || null);
  };

  const downloadBlob = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const exportDocument = async (kind: ExportKind, mode: 'download' | 'share' = 'download') => {
    if (!documentSnapshot || exportBusy) return;
    const element = documentRef.current;
    if (!element) return showToast('ডকুমেন্ট তৈরি হয়নি — আবার চেষ্টা করুন', 'error');

    setExportBusy(`${kind}-${mode}`);
    try {
      try { await document.fonts?.ready; } catch { /* ফন্ট অপেক্ষা ব্যর্থ হলেও এগিয়ে যাওয়া যায় */ }
      // ছবি লোড শেষ না হলে ক্যাপচারে ফাঁকা জায়গা আসতে পারে — সর্বোচ্চ ৩ সেকেন্ড অপেক্ষা।
      const images = Array.from(element.querySelectorAll('img'));
      await Promise.race([
        Promise.all(images.map(img => img.complete
          ? Promise.resolve()
          : new Promise<void>(resolve => {
              img.addEventListener('load', () => resolve(), { once: true });
              img.addEventListener('error', () => resolve(), { once: true });
            }))),
        new Promise<void>(resolve => window.setTimeout(resolve, 3000)),
      ]);
      const { default: html2canvas } = await import('html2canvas');
      const canvas = await html2canvas(element, {
        scale: 2,
        useCORS: true,
        allowTaint: false,
        backgroundColor: '#ffffff',
        logging: false,
        width: element.scrollWidth,
        height: element.scrollHeight,
        windowWidth: element.scrollWidth,
        windowHeight: element.scrollHeight,
        // প্রিভিউ পর্দায় ফিট করতে ছোট করা (FitToScreen) — রপ্তানির
        // ক্লোনে সেই ছোট করা সরিয়ে আসল মাপে (A4/কার্ড) ধরা হয়।
        onclone: (clonedDoc) => {
          clonedDoc.querySelectorAll<HTMLElement>('[data-fit-preview], [data-fit-inner]').forEach(el => {
            el.style.transform = 'none';
            el.style.height = 'auto';
            el.style.overflow = 'visible';
            el.style.position = 'static';
          });
        },
      });

      const baseName = `${docView === 'idcard' ? 'partner-id-card' : 'partner'}-${safeFileName(documentSnapshot.partner.name)}-${todayLocalDate()}`;
      let blob: Blob;
      let filename: string;
      let mimeType: string;

      if (kind === 'png') {
        blob = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob(b => b ? resolve(b) : reject(new Error('PNG তৈরি করা যায়নি')), 'image/png');
        });
        filename = `${baseName}.png`;
        mimeType = 'image/png';
      } else {
        const { default: jsPDF } = await import('jspdf');
        const pdf = new jsPDF({ orientation: 'p', unit: 'mm', format: 'a4', compress: true });
        const pageWidth = pdf.internal.pageSize.getWidth();
        const pageHeight = pdf.internal.pageSize.getHeight();
        // ধাপ ৫: পেজ-কাটা — পুরো ছবি অফসেট করে বসানোর বদলে ক্যানভাসকে
        // পেজ অনুযায়ী টুকরো করে কাটা হয় (চারপাশে মার্জিনসহ), যাতে
        // শেষে ফাঁকা পেজ না আসে ও প্রতি পেজের ছবি আলাদা/পরিষ্কার থাকে।
        const margin = docView === 'document' ? 0 : 10; // ডকুমেন্ট A4 পুরো পেজ জুড়ে (ক্লায়েন্টের নির্দেশ)
        const contentWidth = pageWidth - margin * 2;
        const contentHeight = pageHeight - margin * 2;
        const sliceHeightPx = Math.floor((canvas.width * contentHeight) / contentWidth);
        let offsetY = 0;
        let firstPage = true;
        while (offsetY < canvas.height) {
          const sliceH = Math.min(sliceHeightPx, canvas.height - offsetY);
          const slice = document.createElement('canvas');
          slice.width = canvas.width;
          slice.height = sliceH;
          const ctx = slice.getContext('2d');
          if (!ctx) throw new Error('PDF তৈরি করা যায়নি');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, slice.width, slice.height);
          ctx.drawImage(canvas, 0, offsetY, canvas.width, sliceH, 0, 0, canvas.width, sliceH);
          if (!firstPage) pdf.addPage();
          firstPage = false;
          pdf.addImage(slice.toDataURL('image/jpeg', 0.92), 'JPEG', margin, margin, contentWidth, (sliceH * contentWidth) / canvas.width, undefined, 'MEDIUM');
          offsetY += sliceH;
        }
        blob = pdf.output('blob');
        filename = `${baseName}.pdf`;
        mimeType = 'application/pdf';
      }

      if (mode === 'share') {
        const file = new File([blob], filename, { type: mimeType });
        const nav = navigator as Navigator & {
          canShare?: (data: { files: File[] }) => boolean;
          share?: (data: { files: File[]; title?: string; text?: string }) => Promise<void>;
        };
        if (nav.share && nav.canShare && nav.canShare({ files: [file] })) {
          try {
            await nav.share({
              files: [file],
              title: `পার্টনার ডকুমেন্ট — ${documentSnapshot.partner.name}`,
              text: businessName ? `${businessName} — পার্টনার ডকুমেন্ট` : 'পার্টনার ডকুমেন্ট',
            });
            return;
          } catch (shareError: any) {
            if (shareError?.name === 'AbortError') return;
            // শেয়ার ব্যর্থ হলে ডাউনলোড ফলব্যাক।
          }
        }
        downloadBlob(blob, filename);
        showToast('এই ডিভাইসে ফাইল শেয়ার সাপোর্ট নেই — ডকুমেন্ট ডাউনলোড হয়েছে');
        return;
      }

      downloadBlob(blob, filename);
      showToast(kind === 'pdf' ? 'PDF ডাউনলোড হয়েছে' : 'PNG ডাউনলোড হয়েছে');
    } catch (error: any) {
      if (error?.name !== 'AbortError') {
        showToast('ডকুমেন্ট তৈরি করতে সমস্যা: ' + (error?.message || error), 'error');
      }
    } finally {
      setExportBusy(null);
    }
  };

  // কনফার্মেশন থেকে PDF/PNG চাপলে ডকুমেন্ট খুলে রেন্ডার হওয়ার পর অটো-এক্সপোর্ট।
  useEffect(() => {
    if (!documentSnapshot || !pendingExport) return;
    const kind = pendingExport;
    const timer = window.setTimeout(() => {
      setPendingExport(null);
      void exportDocument(kind, 'download');
    }, 450);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [documentSnapshot, pendingExport]);

  const filteredPartners = useMemo(() => {
    const q = searchQuery.trim();
    if (!q) return partners;
    return partners.filter(p =>
      p.name.includes(q)
      || (p.phone && p.phone.includes(q))
      || (p.position && p.position.includes(q))
      || (p.email && p.email.includes(q))
      || (p.nominee_name && p.nominee_name.includes(q))
    );
  }, [partners, searchQuery]);

  const selectedMetrics = selectedPartner ? metricsOf(selectedPartner) : null;
  const confirmationMetrics = confirmation ? metricsOf(confirmation.partner, confirmation.partners) : null;
  const documentMetrics = documentSnapshot ? metricsOf(documentSnapshot.partner, documentSnapshot.partners) : null;

  return (
    <div className="h-[100dvh] bg-da-bg text-da-textDark font-serif flex flex-col overflow-hidden w-full relative">

      <PageHeader title="পার্টনার ম্যানেজমেন্ট" onBack={onBack} mode={currentUiMode} onHelp={() => showToast('লাভ মূলধনের অনুপাতে হিসাব হয়: মোট লাভ × (নিজের মূলধন ÷ এই মোডের সবার মোট মূলধন)', 'success')} />

      <main className="flex-1 overflow-y-auto p-2.5 flex flex-col gap-2.5 pb-24">
        <div className="flex gap-2 shrink-0">
          <div className="flex-1 bg-white border border-da-cardBorder rounded-xl px-3 py-2 flex items-center gap-2 shadow-sm focus-within:border-da-depotBlue">
            <Search size={18} className="text-da-textMuted" />
            <input type="text" placeholder="পার্টনার খুঁজুন..." value={searchQuery} onChange={e => setSearchQuery(e.target.value)} className="w-full outline-none text-sm bg-transparent" />
          </div>
          <button onClick={openAddPartner} className="bg-da-depotBlue text-white px-4 rounded-xl font-bold text-sm shadow-md flex items-center gap-1.5 active:scale-95 transition shrink-0">
            <Plus size={18} /> নতুন
          </button>
        </div>

        {!isLoading && partners.length > 0 && (
          <div className="relative bg-da-depotNavy rounded-2xl px-4 py-3 shadow-sm shrink-0 text-white">
            <div className="grid grid-cols-2 gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-bold text-cyan-200 flex items-center gap-1"><Users size={12} /> মোট মূলধন</p>
                <p className="font-black text-lg leading-snug truncate">{moneyText(totalCapitalAll)}</p>
              </div>
              <div className="min-w-0 border-l border-white/20 pl-3">
                <p className="text-[11px] font-bold text-cyan-200 flex items-center gap-1"><Wallet size={12} /> মোট লাভ ({modeLabel})</p>
                <p className={`font-black text-lg leading-snug truncate ${totalBusinessProfit >= 0 ? 'text-emerald-300' : 'text-red-300'}`}>{moneyText(totalBusinessProfit)}</p>
              </div>
            </div>
            <div className="absolute top-2 right-2 flex items-center gap-1">
              {profitWarning && <InfoTip title="সতর্কতা" text={profitWarning} />}
              <InfoTip title="লাভের হিসাব" text={`এই মোডের সবার মোট মূলধন ও ${modeLabel} মোডের মোট ব্যবসায়িক লাভ (সব সময়)। ডিপো ও দোকান মোডের লাভ আলাদা হিসাব হয় — এখানে শুধু ${modeLabel} মোডের লাভ। ${modeLabel} মোডের লাভের ভাগ = ওই মোডের মোট লাভ (বিক্রিমূল্য − কেনা দাম − খরচ) × (নিজের মূলধন ÷ এই মোডের সবার মোট মূলধন)। ব্যালান্স = মূলধন + ${modeLabel} মোডের লাভের ভাগ − উত্তোলন; পার্টনার, মূলধন ও লাভ দুই মোডে সম্পূর্ণ আলাদা। কেনা দাম পণ্যের বর্তমান ক্রয়মূল্য ধরে হিসাব করা — পুরনো লেনদেনের ক্ষেত্রেও বর্তমান দামই প্রযোজ্য।`} />
            </div>
          </div>
        )}

        {isLoading ? (
          <div className="flex justify-center items-center mt-10"><Loader2 className="animate-spin text-da-depotBlue" size={32} /></div>
        ) : filteredPartners.length === 0 ? (
          <div className="border-2 border-dashed border-da-cardBorder rounded-xl p-8 flex flex-col items-center justify-center text-center mt-4 bg-white/50">
            <UserPlus size={40} className="text-da-textMuted mb-3" />
            <h3 className="font-bold text-da-textDark text-base">কোনো পার্টনার যুক্ত করা হয়নি</h3>
            <button onClick={openAddPartner} className="mt-4 bg-da-depotBlue text-white px-5 py-2 rounded-lg font-bold text-sm shadow-md">নতুন পার্টনার</button>
          </div>
        ) : (
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-2 mt-1">
            {filteredPartners.map(partner => {
              const m = metricsOf(partner);
              return (
                <div key={partner.id} onClick={() => { setSelectedPartner(partner); setIsDetailsModalOpen(true); }} className="bg-white border border-da-cardBorder rounded-2xl px-3 pt-4 pb-3 shadow-sm flex flex-col items-center text-center cursor-pointer active:scale-[0.97] transition-transform overflow-hidden">
                  <div className="w-20 h-20 bg-da-depotBg rounded-full flex items-center justify-center text-da-depotBlue shrink-0 overflow-hidden border-2 border-da-depotBlue/20 mb-2">
                    {partner.image_url ? <img src={partner.image_url} alt="" className="w-full h-full object-cover" /> : <UserPlus size={36} />}
                  </div>
                  <h3 className="font-bold text-[15px] text-da-textDark w-full leading-snug break-words">{partner.name}</h3>
                  <p className="text-[11px] font-bold text-da-depotBlue w-full mt-0.5 break-words flex items-center justify-center gap-1.5 flex-wrap">
                    <span>{partner.position ? labelBn(partner.position) : 'পদ দেওয়া হয়নি'}</span>
                    <span className="text-[10px] font-black bg-da-depotBg border border-da-depotBlue/25 text-da-depotBlue rounded-full px-1.5 py-px leading-tight">{percentText(m.ratioPercent)}</span>
                  </p>
                  <div className="w-full mt-3 pt-2.5 border-t border-da-cardBorder/60 flex flex-col gap-1.5">
                    <div className="flex justify-between items-center w-full gap-2">
                      <span className="text-[11px] text-da-textMuted font-bold shrink-0">মূলধন</span>
                      <span className="text-[13px] font-bold text-da-textDark truncate">{moneyText(m.capital)}</span>
                    </div>
                    <div className="flex justify-between items-center w-full gap-2">
                      <span className="text-[11px] text-da-textMuted font-bold shrink-0">ব্যালান্স</span>
                      <span className={`text-[15px] font-black truncate ${m.balance >= 0 ? 'text-da-greenDeep' : 'text-da-red'}`}>{moneyText(m.balance)}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>

      {/* মডাল: পার্টনার প্রোফাইল ও লেজার */}
      {isDetailsModalOpen && selectedPartner && selectedMetrics && (
        <div className="fixed inset-0 bg-da-depotBg z-[100]">
          <div className="bg-da-depotBg w-full h-[100dvh] overflow-hidden flex flex-col animate-in slide-in-from-bottom duration-300">
            <div className="bg-da-depotNavy p-4 text-white shrink-0">
              <div className="max-w-3xl mx-auto w-full flex items-center gap-3">
                <div className="w-12 h-12 bg-white/20 rounded-full flex items-center justify-center overflow-hidden shrink-0">
                  {selectedPartner.image_url ? <img src={selectedPartner.image_url} alt="" className="w-full h-full object-cover" /> : <UserPlus size={24} />}
                </div>
                <div className="min-w-0 flex-1">
                  <h2 className="font-bold text-lg leading-tight break-words">{selectedPartner.name}</h2>
                  <p className="text-xs font-bold text-cyan-200 truncate">{selectedPartner.position ? labelBn(selectedPartner.position) : 'পদ দেওয়া হয়নি'}</p>
                  <p className="text-[11px] text-cyan-100 truncate">
                    {selectedPartner.phone}{selectedPartner.phone_2 ? ` / ${selectedPartner.phone_2}` : ''}
                  </p>
                </div>
                <div className="flex gap-1.5 shrink-0 self-start">
                  <button onClick={() => { setIsDetailsModalOpen(false); openEditPartner(selectedPartner); }} className="bg-white/20 px-2 py-1 rounded-md text-[11px] font-bold flex items-center gap-1 whitespace-nowrap"><Edit3 size={12} /> এডিট</button>
                  <button onClick={() => setIsDetailsModalOpen(false)} className="p-1 bg-white/20 rounded-full shrink-0"><X size={18} /></button>
                </div>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3">
             <div className="max-w-3xl mx-auto w-full flex flex-col gap-2">
              <div className="bg-white rounded-xl p-3 border border-da-cardBorder shadow-sm">
                <div className="flex justify-between items-start gap-2">
                  <div>
                    <p className="text-[11px] font-bold text-da-textMuted mb-0.5">বর্তমান ব্যালান্স ({modeLabel} মোডের লাভসহ)</p>
                    <p className={`font-black text-[26px] leading-tight ${selectedMetrics.balance >= 0 ? 'text-da-depotBlue' : 'text-da-red'}`}>{moneyText(selectedMetrics.balance)}</p>
                  </div>
                  <span className="text-[11px] font-bold text-da-depotBlue bg-da-depotBlue/10 px-2.5 py-1 rounded-full border border-da-depotBlue/20 flex items-center gap-1">
                    <Percent size={12} /> {percentText(selectedMetrics.ratioPercent)}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-x-3 gap-y-1 mt-2 text-[11px] font-bold">
                  <span className="text-da-textMuted">মোট মূলধন</span><span className="text-right">{moneyText(selectedMetrics.capital)}</span>
                  {selectedMetrics.profitShare !== 0 && (
                    <>
                      <span className="text-da-textMuted">{modeLabel} মোডের লাভের ভাগ</span><span className={`text-right ${selectedMetrics.profitShare >= 0 ? 'text-green-600' : 'text-da-red'}`}>{moneyText(selectedMetrics.profitShare)}</span>
                    </>
                  )}
                  {selectedMetrics.withdrawalTotal !== 0 && (
                    <>
                      <span className="text-da-textMuted">মোট উত্তোলন</span><span className="text-right text-da-red">{moneyText(selectedMetrics.withdrawalTotal)}</span>
                    </>
                  )}
                </div>
                <div className="flex items-center gap-1 mt-1.5">
                  <span className="text-[11px] font-bold text-da-textMuted">হিসাবের বিবরণ</span>
                  <InfoTip title="হিসাবের বিবরণ" text={`${modeLabel} মোডের লাভের ভাগ = ${moneyText(totalBusinessProfit)} × (${moneyText(selectedMetrics.capital)} ÷ ${moneyText(selectedMetrics.totalCapital)}) = ${moneyText(selectedMetrics.profitShare)}\nব্যালান্স = মূলধন ${moneyText(selectedMetrics.capital)} + ${modeLabel} মোডের লাভের ভাগ ${moneyText(selectedMetrics.profitShare)} − উত্তোলন ${moneyText(selectedMetrics.withdrawalTotal)} = ${moneyText(selectedMetrics.balance)}`} />
                </div>
                <div className="grid grid-cols-2 lg:grid-cols-3 gap-2 mt-2">
                  <button onClick={() => { setDocView('document'); openDocument({ partner: selectedPartner, partners }); }} className="bg-da-depotNavy text-white py-2 rounded-lg font-bold text-xs flex justify-center items-center gap-1.5 active:scale-95 transition">
                    <FileText size={14} /> ডকুমেন্ট দেখুন
                  </button>
                  <button onClick={() => { setDocView('idcard'); openDocument({ partner: selectedPartner, partners }); }} className="bg-da-depotBlue text-white py-2 rounded-lg font-bold text-xs flex justify-center items-center gap-1.5 active:scale-95 transition">
                    <BadgeCheck size={14} /> আইডি কার্ড
                  </button>
                  <button onClick={() => openWhatsApp(selectedPartner)} className="bg-green-600 text-white py-2 rounded-lg font-bold text-xs flex justify-center items-center gap-1.5 active:scale-95 transition">
                    <MessageCircle size={14} /> WhatsApp আপডেট
                  </button>
                </div>
              </div>

              <div className="bg-white rounded-xl p-3 border border-da-cardBorder shadow-sm">
                <h3 className="font-bold text-xs text-da-textDark mb-1 flex items-center gap-1.5"><User size={14} /> পার্টনারের তথ্য</h3>
                <div className="text-[11px] flex flex-col gap-1">
                  <p className="flex items-center gap-1.5"><BadgeCheck size={13} className="text-da-textMuted" /> পদ: <b>{selectedPartner.position ? labelBn(selectedPartner.position) : 'দেওয়া হয়নি'}</b></p>
                  <p className="flex items-center gap-1.5"><FileText size={13} className="text-da-textMuted" /> পার্টনার আইডি: <b>{partnerIdNumber(selectedPartner)}</b></p>
                  <p className="flex items-center gap-1.5 break-all"><Mail size={13} className="text-da-textMuted shrink-0" /> ইমেইল: <b>{selectedPartner.email || 'দেওয়া হয়নি'}</b></p>
                  <p className="flex items-center gap-1.5"><FileText size={13} className="text-da-textMuted" /> এনআইডি: <b>{selectedPartner.nid || 'দেওয়া হয়নি'}</b></p>
                  <p className="flex items-center gap-1.5"><MapPin size={13} className="text-da-textMuted shrink-0" /> ঠিকানা: <b>{selectedPartner.address || 'দেওয়া হয়নি'}</b></p>
                  <p className="flex items-center gap-1.5"><User size={13} className="text-da-textMuted shrink-0" /> পিতার নাম: <b>{selectedPartner.father_name || 'দেওয়া হয়নি'}</b></p>
                  <p className="flex items-center gap-1.5"><CalendarDays size={13} className="text-da-textMuted shrink-0" /> জন্ম তারিখ: <b>{selectedPartner.date_of_birth ? formatDate(selectedPartner.date_of_birth) : 'দেওয়া হয়নি'}</b></p>
                  <p className="flex items-center gap-1.5"><CalendarDays size={13} className="text-da-textMuted shrink-0" /> কার্ডের মেয়াদ: <b>{selectedPartner.card_expiry ? formatDate(selectedPartner.card_expiry) : 'দেওয়া হয়নি'}</b></p>
                </div>
                {selectedPartner.note && (
                  <p className="flex items-start gap-1.5 mt-1.5"><FileText size={13} className="text-da-textMuted shrink-0 mt-0.5" /> নোট: <b className="break-words">{selectedPartner.note}</b></p>
                )}
                {partnerDocuments(selectedPartner).length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {partnerDocuments(selectedPartner).map((doc, i) => (
                      <button key={`${doc}-${i}`} onClick={() => handleViewDocument(doc)} disabled={loadingDocKey === doc} className="text-[11px] font-bold text-da-depotBlue bg-da-depotBg px-2 py-1.5 rounded border border-da-cardBorder flex items-center gap-1 active:scale-95 transition">
                        {loadingDocKey === doc ? <Loader2 size={10} className="animate-spin" /> : <ExternalLink size={10} />} ডকুমেন্ট {toBangla(i + 1)}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="bg-white rounded-xl p-3 border border-da-cardBorder shadow-sm">
                <h3 className="font-bold text-xs text-da-textDark mb-2 flex items-center gap-1.5"><Users size={14} /> নমিনির তথ্য</h3>
                <div className="flex gap-3">
                  <div className="w-16 h-16 rounded-xl border border-da-cardBorder bg-da-depotBg overflow-hidden flex items-center justify-center text-da-textMuted shrink-0">
                    {selectedPartner.nominee_photo_url
                      ? <img src={selectedPartner.nominee_photo_url} alt="" className="w-full h-full object-cover" />
                      : <User size={28} />}
                  </div>
                  <div className="text-[11px] flex flex-col gap-1 min-w-0">
                    <p>নাম: <b>{selectedPartner.nominee_name || 'দেওয়া হয়নি'}</b></p>
                    <p className="flex items-center gap-1"><Phone size={12} className="text-da-textMuted" /> মোবাইল: <b>{selectedPartner.nominee_mobile || 'দেওয়া হয়নি'}</b></p>
                    <p>ঠিকানা: <b>{selectedPartner.nominee_address || 'দেওয়া হয়নি'}</b></p>
                    <p>এনআইডি: <b>{selectedPartner.nominee_nid || 'দেওয়া হয়নি'}</b></p>
                  </div>
                </div>
              </div>

              <h3 className="font-bold text-[11px] text-da-textDark mt-1">লেনদেনের ইতিহাস</h3>
              {(!selectedPartner.transactions || selectedPartner.transactions.length === 0) ? (
                <div className="text-center text-da-textMuted mt-4 text-xs flex flex-col items-center"><FileText size={32} className="mb-2 opacity-50" /> কোনো লেনদেন পাওয়া যায়নি</div>
              ) : (
                sortTransactions(selectedPartner.transactions).map(tx => (
                  <div key={tx.id} onClick={() => setSelectedTx(tx)} className="bg-white border border-da-cardBorder p-2.5 rounded-lg shadow-sm flex justify-between items-center gap-2 cursor-pointer active:scale-[0.99] transition">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${tx.amount > 0 ? 'bg-green-100 text-green-600' : 'bg-red-100 text-red-600'}`}>{tx.amount > 0 ? <TrendingUp size={16} /> : <TrendingDown size={16} />}</div>
                      <div className="min-w-0">
                        <p className="font-bold text-[11px] text-da-textDark truncate">{txTitle(tx)}</p>
                        {txNote(tx) && <p className="text-[11px] text-da-textMuted truncate">নোট: {txNote(tx)}</p>}
                        <p className="text-[11px] text-da-textMuted mt-0.5 flex items-center gap-1">
                          <CalendarDays size={10} /> {tx.date ? formatDate(tx.date) : 'তারিখ নেই'} • {paymentMethodLabel(tx.payment_method, tx.bank_name)}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <div className={`font-black text-sm ${tx.amount > 0 ? 'text-green-600' : 'text-red-600'}`}>{tx.amount > 0 ? '+' : '-'}{moneyText(Math.abs(tx.amount))}</div>
                      <ChevronRight size={16} className="text-da-textMuted shrink-0" />
                    </div>
                  </div>
                ))
              )}
             </div>
            </div>

            <div className="p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-white border-t shrink-0">
              <div className="max-w-3xl mx-auto w-full flex gap-2">
                <button onClick={() => openTxModal('withdrawal')} className="flex-1 bg-white border border-da-red text-da-red py-2.5 rounded-xl font-bold shadow-sm text-sm flex justify-center items-center gap-1"><TrendingDown size={16} /> টাকা উত্তোলন</button>
                <button onClick={() => openTxModal('investment')} className="flex-1 bg-da-depotBlue text-white py-2.5 rounded-xl font-bold shadow-md text-sm flex justify-center items-center gap-1"><TrendingUp size={16} /> নতুন বিনিয়োগ</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* মডাল: লেনদেন বিস্তারিত (এডিট নেই — ডিলিট এখানে) */}
      {selectedTx && (
        <div className="fixed inset-0 bg-black/60 z-[110] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-2xl w-full max-w-xs overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="bg-da-depotNavy p-3 flex justify-between items-center text-white">
              <h2 className="font-bold text-sm">লেনদেনের বিস্তারিত</h2>
              <button onClick={() => setSelectedTx(null)} className="p-1 bg-white/20 rounded-full"><X size={16} /></button>
            </div>
            <div className="p-4 flex flex-col gap-1.5 text-sm">
              <p className="font-bold text-da-textDark">{txTitle(selectedTx)}</p>
              {txNote(selectedTx) && <p className="text-xs text-da-textMuted">নোট: {txNote(selectedTx)}</p>}
              <p className="text-xs text-da-textMuted">{selectedTx.date ? formatDate(selectedTx.date) : 'তারিখ নেই'} • {paymentMethodLabel(selectedTx.payment_method, selectedTx.bank_name)}</p>
              <p className={`font-black text-lg ${selectedTx.amount > 0 ? 'text-green-600' : 'text-red-600'}`}>{selectedTx.amount > 0 ? '+' : '-'}{moneyText(Math.abs(selectedTx.amount))}</p>
            </div>
            <div className="p-3 border-t bg-gray-50 flex gap-2">
              <button onClick={async () => { if (await handleDeleteTx(selectedTx)) setSelectedTx(null); }} className="flex items-center justify-center gap-1 border border-red-200 text-red-600 bg-red-50 px-3 py-2.5 rounded-xl font-bold active:scale-95 transition"><Trash2 size={14} /> ডিলিট</button>
              <button onClick={() => setSelectedTx(null)} className="flex-1 bg-white border py-2.5 rounded-xl font-bold text-sm">বন্ধ করুন</button>
            </div>
          </div>
        </div>
      )}

      {/* মডাল: ডিলিট কনফার্মেশন */}
      {isDeleteModalOpen && selectedPartner && (
        <div className="fixed inset-0 bg-black/70 z-[120] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-2xl w-full max-w-xs overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="p-5 text-center">
              <div className="w-14 h-14 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-3"><AlertTriangle size={26} className="text-red-600" /></div>
              <h3 className="font-bold text-base text-da-textDark mb-1">পার্টনার ডিলিট করবেন?</h3>
              <p className="text-xs text-da-textMuted">"{selectedPartner.name}" এবং তার সব লেনদেন রিসাইকেল বিনে জমা হবে। সেখান থেকে যেকোনো সময় ফিরিয়ে আনা যাবে।</p>
            </div>
            <div className="p-3 border-t bg-gray-50 flex gap-2">
              <button onClick={() => setIsDeleteModalOpen(false)} disabled={isDeleting} className="flex-1 bg-white border py-2 rounded-xl font-bold text-sm">বাতিল</button>
              <button onClick={handleDeletePartner} disabled={isDeleting} className="flex-1 bg-red-500 text-white py-2 rounded-xl font-bold shadow-md flex justify-center items-center gap-1.5 text-sm">{isDeleting ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />} ডিলিট</button>
            </div>
          </div>
        </div>
      )}

      {/* মডাল: নতুন/এডিট পার্টনার */}
      {isAddModalOpen && (
        <div className="fixed inset-0 bg-black/60 z-[100] flex justify-center items-end sm:items-center backdrop-blur-sm">
          <div className="bg-white w-full h-auto max-h-[92dvh] sm:max-w-md lg:max-w-2xl sm:rounded-2xl rounded-t-2xl overflow-hidden flex flex-col shadow-2xl animate-in slide-in-from-bottom duration-300">
            <div className="bg-da-depotNavy p-3 flex justify-between items-center text-white shrink-0">
              <h2 className="font-bold text-sm">{isEditing ? 'পার্টনার এডিট করুন' : 'নতুন পার্টনার যুক্ত করুন'}</h2>
              <button onClick={() => setIsAddModalOpen(false)} className="p-1 bg-white/20 rounded-full"><X size={16} /></button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3">
              {/* নিজের ছবি সবার উপরে প্রথমে (2026-12-22) */}
              <PersonPhotoField label="পার্টনারের ছবি" file={partnerImage}
                existingUrl={isEditing && !partnerPhotoRemoved ? selectedPartner?.image_url : null}
                onChange={f => { setPartnerImage(f); if (f) setPartnerPhotoRemoved(false); }}
                onRemoveExisting={() => setPartnerPhotoRemoved(true)} />

              <NidScanField onResult={r => setPartnerForm(prev => ({
                ...prev,
                name: r.name || prev.name,
                name_en: r.nameEn || prev.name_en,
                nid: r.nid || prev.nid,
                address: r.address || prev.address,
                father_name: r.fatherName || prev.father_name,
                date_of_birth: r.dateOfBirth || prev.date_of_birth,
              }))} />

              <div className="grid grid-cols-2 gap-2">
                <Field label="পার্টনারের নাম *">
                  <input type="text" value={partnerForm.name} onChange={e => setPartnerForm({ ...partnerForm, name: e.target.value })} className={inputClass} />
                </Field>
                <div>
                  <FormLabel info="আইডি কার্ডে ছবির নিচে এই ইংরেজি নাম আসবে।">নাম (ইংরেজিতে)</FormLabel>
                  <input type="text" lang="en" placeholder="e.g. Md. Rahmatullah" value={partnerForm.name_en} onChange={e => setPartnerForm({ ...partnerForm, name_en: e.target.value })} className={inputClass} />
                </div>
              </div>

              <div>
                <FormLabel info={isEditing && ((partnerForm.partnerMode === 'depot') !== isDepotMode)
                  ? `সেভ করলে এই পার্টনার ${partnerForm.partnerMode === 'depot' ? 'ডিপো' : 'দোকান'} মোডে চলে যাবেন — মূলধন ও লেনদেনসহ। দোকান ও ডিপোর পার্টনার, মূলধন ও লাভ সম্পূর্ণ আলাদা হিসাব হয়।`
                  : 'দোকান ও ডিপোর পার্টনার, মূলধন ও লাভ সম্পূর্ণ আলাদা হিসাব হয়।'}>
                  পার্টনার কোন মোডের?
                </FormLabel>
                <div className="grid grid-cols-2 gap-2">
                  {([['depot', 'ডিপোর পার্টনার'], ['shop', 'দোকানের পার্টনার']] as const).map(([value, label]) => (
                    <button key={value} type="button" onClick={() => setPartnerForm({ ...partnerForm, partnerMode: value })}
                      className={`py-2 rounded-lg font-bold text-sm border ${partnerForm.partnerMode === value ? 'bg-da-depotBlue text-white border-da-depotBlue' : 'bg-white text-da-textDark border-da-cardBorder'}`}>
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <Field label="পদ">
                  <input type="text" placeholder="যেমন: ব্যবস্থাপনা পরিচালক" value={partnerForm.position} onChange={e => setPartnerForm({ ...partnerForm, position: e.target.value })} className={inputClass} />
                </Field>
                <div>
                  <FormLabel info="আইডি কার্ডে ছবির নিচে এই ইংরেজি পদবি আসবে।">পদবি (ইংরেজিতে)</FormLabel>
                  <input type="text" lang="en" placeholder="e.g. Managing Director" value={partnerForm.position_en} onChange={e => setPartnerForm({ ...partnerForm, position_en: e.target.value })} className={inputClass} />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 items-end">
                <Field label="প্রারম্ভিক মূলধন (৳)">
                  <input type="number" inputMode="decimal" value={partnerForm.initialInvestment} onChange={e => setPartnerForm({ ...partnerForm, initialInvestment: e.target.value })} className={inputClass} />
                </Field>
                <div>
                  <FormLabel info={`নিজের মূলধন ${moneyText(prospective.capital)}${prospective.existingInvestment > 0 ? ` (প্রারম্ভিক ${moneyText(prospective.initial)} + আগের বিনিয়োগ ${moneyText(prospective.existingInvestment)})` : ''} ÷ এই মোডের সবার মোট মূলধন ${moneyText(prospective.totalCapital)}। ${modeLabel} মোডের লাভের ভাগ = ওই মোডের মোট ব্যবসায়িক লাভ × এই অনুপাত। অনুপাত হিসাব করা — হাতে বসাতে হয় না।`}>
                    মূলধন-অনুপাত
                  </FormLabel>
                  <p className="font-black text-lg text-da-depotBlue border border-da-cardBorder bg-da-depotBg rounded-lg px-2 py-1">{percentText(prospective.ratioPercent)}</p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <Field label="মোবাইল নম্বর ১">
                  <input type="tel" inputMode="numeric" placeholder="01XXXXXXXXX" value={partnerForm.phone} onChange={e => setPartnerForm({ ...partnerForm, phone: e.target.value })} className={inputClass} />
                </Field>
                <Field label="মোবাইল নম্বর ২">
                  <input type="tel" inputMode="numeric" placeholder="01XXXXXXXXX" value={partnerForm.phone_2} onChange={e => setPartnerForm({ ...partnerForm, phone_2: e.target.value })} className={inputClass} />
                </Field>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <Field label="ইমেইল">
                  <input type="email" inputMode="email" placeholder="name@example.com" value={partnerForm.email} onChange={e => setPartnerForm({ ...partnerForm, email: e.target.value })} className={inputClass} />
                </Field>
                <div>
                  <FormLabel info={isEditing && !partnerForm.nid.trim()
                    ? 'এই পুরনো পার্টনারের এনআইডি দেওয়া হয়নি — সেভ আটকাবে না, তবে এনআইডি যোগ করে দেওয়া ভালো। নতুন পার্টনারের ক্ষেত্রে এনআইডি আবশ্যক।'
                    : 'নতুন পার্টনারের ক্ষেত্রে এনআইডি নম্বর আবশ্যক।'}>
                    {isEditing ? 'এনআইডি নম্বর' : 'এনআইডি নম্বর *'}
                  </FormLabel>
                  <input type="text" inputMode="numeric" value={partnerForm.nid} onChange={e => setPartnerForm({ ...partnerForm, nid: e.target.value })} className={inputClass} />
                </div>
              </div>

              <Field label="ঠিকানা">
                <input type="text" value={partnerForm.address} onChange={e => setPartnerForm({ ...partnerForm, address: e.target.value })} className={inputClass} />
              </Field>

              <div className="grid grid-cols-2 gap-2">
                <Field label="পিতার নাম">
                  <input type="text" value={partnerForm.father_name} onChange={e => setPartnerForm({ ...partnerForm, father_name: e.target.value })} className={inputClass} />
                </Field>
                <Field label="জন্ম তারিখ">
                  <input type="date" lang="bn-BD" value={partnerForm.date_of_birth} onChange={e => setPartnerForm({ ...partnerForm, date_of_birth: e.target.value })} className={inputClass} />
                </Field>
              </div>

              <div className="grid grid-cols-2 gap-2 items-end">
                <div>
                  <FormLabel info="আইডি কার্ডের পেছনে এই মেয়াদ দেখাবে।">কার্ডের মেয়াদ</FormLabel>
                  <input type="date" lang="bn-BD" value={partnerForm.card_expiry} onChange={e => setPartnerForm({ ...partnerForm, card_expiry: e.target.value })} className={inputClass} />
                </div>
                <div>
                  <FormLabel info="আইডি কার্ড ও ডকুমেন্টে পরিচালকের স্বাক্ষরের ছবি বসবে। না দিলে হাতে স্বাক্ষরের ফাঁকা জায়গা থাকবে।">পরিচালকের স্বাক্ষর (ছবি)</FormLabel>
                  <button type="button" onClick={() => signatureInputRef.current?.click()} className="w-full border border-dashed border-da-cardBorder rounded-lg p-2 flex items-center justify-center gap-1.5 text-da-textMuted bg-white">
                    {signatureImage || (isEditing && selectedPartner?.director_signature_url)
                      ? <img src={signatureImage ? URL.createObjectURL(signatureImage) : selectedPartner!.director_signature_url!} alt="" className="h-6 object-contain" />
                      : <ImageIcon size={16} />}
                    <span className="text-[11px] font-bold truncate">{signatureImage ? signatureImage.name : 'স্বাক্ষরের ছবি দিন'}</span>
                  </button>
                  <input type="file" ref={signatureInputRef} onChange={e => setSignatureImage(e.target.files?.[0] || null)} accept="image/*" className="hidden" />
                </div>
              </div>

              <div>
                <FormLabel info="আইডি কার্ডের পেছনে শর্ত হিসেবে এই লেখা আসবে। খালি রাখলে সাধারণ শর্ত বসবে।">পার্টনার শর্তের নোট</FormLabel>
                <textarea rows={3} value={partnerForm.card_terms} onChange={e => setPartnerForm({ ...partnerForm, card_terms: e.target.value })} className={inputClass} />
              </div>

              <div>
                <FormLabel info="নোট শুধু প্রোফাইলে থাকবে — আইডি কার্ডে আসবে না।">নোট</FormLabel>
                <textarea rows={2} value={partnerForm.note} onChange={e => setPartnerForm({ ...partnerForm, note: e.target.value })} className={inputClass} />
              </div>

              <div className="border border-da-cardBorder rounded-xl p-3 flex flex-col gap-3 bg-da-depotBg/40">
                <h3 className="font-bold text-xs text-da-textDark flex items-center gap-1.5"><Users size={14} /> নমিনির তথ্য</h3>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="নমিনির নাম">
                    <input type="text" value={partnerForm.nominee_name} onChange={e => setPartnerForm({ ...partnerForm, nominee_name: e.target.value })} className={inputClass} />
                  </Field>
                  <Field label="নমিনির মোবাইল">
                    <input type="tel" inputMode="numeric" placeholder="01XXXXXXXXX" value={partnerForm.nominee_mobile} onChange={e => setPartnerForm({ ...partnerForm, nominee_mobile: e.target.value })} className={inputClass} />
                  </Field>
                </div>
                <Field label="নমিনির ঠিকানা">
                  <input type="text" value={partnerForm.nominee_address} onChange={e => setPartnerForm({ ...partnerForm, nominee_address: e.target.value })} className={inputClass} />
                </Field>
                <div className="grid grid-cols-2 gap-2 items-end">
                  <Field label="নমিনির এনআইডি">
                    <input type="text" inputMode="numeric" value={partnerForm.nominee_nid} onChange={e => setPartnerForm({ ...partnerForm, nominee_nid: e.target.value })} className={inputClass} />
                  </Field>
                  <button type="button" onClick={() => nomineeImageInputRef.current?.click()} className="border border-dashed border-da-cardBorder rounded-lg p-2 flex items-center justify-center gap-1.5 text-da-textMuted bg-white">
                    {nomineeImage || (isEditing && selectedPartner?.nominee_photo_url)
                      ? <img src={nomineeImage ? URL.createObjectURL(nomineeImage) : selectedPartner!.nominee_photo_url!} alt="" className="w-6 h-6 rounded-full object-cover" />
                      : <ImageIcon size={16} />}
                    <span className="text-[11px] font-bold truncate">{nomineeImage ? nomineeImage.name : 'নমিনির ছবি'}</span>
                  </button>
                  <input type="file" ref={nomineeImageInputRef} onChange={e => setNomineeImage(e.target.files?.[0] || null)} accept="image/*" className="hidden" />
                </div>
              </div>

              {/* ডকুমেন্ট সবার নিচে, একাধিক ফাইল (2026-12-22) */}
              <DocumentFilesField files={partnerDocs} onChange={setPartnerDocs}
                existingDocs={isEditing && selectedPartner ? partnerDocuments(selectedPartner).filter(d => !removedPartnerDocs.includes(d)) : []}
                onRemoveExisting={d => setRemovedPartnerDocs(prev => [...prev, d])} />
            </div>
            <div className="p-3 border-t border-da-cardBorder bg-da-depotBg flex gap-2 shrink-0">
              {isEditing && selectedPartner && <button onClick={() => setIsDeleteModalOpen(true)} className="flex items-center justify-center gap-1 border border-red-200 text-red-600 bg-red-50 px-3 py-2.5 rounded-xl font-bold active:scale-95 transition"><Trash2 size={14} /> ডিলিট</button>}
              <button onClick={() => setIsAddModalOpen(false)} className="flex-1 bg-white border py-2 rounded-xl font-bold text-sm">বাতিল</button>
              <button onClick={handleSavePartner} disabled={isSaving} className="flex-1 bg-da-depotBlue text-white py-2 rounded-xl font-bold shadow-md text-sm flex justify-center items-center">{isSaving ? <Loader2 size={16} className="animate-spin" /> : 'সেভ করুন'}</button>
            </div>
          </div>
        </div>
      )}

      {/* মডাল: বিনিয়োগ / উত্তোলন */}
      {isTxModalOpen && selectedPartner && selectedMetrics && (
        <div className="fixed inset-0 bg-black/60 z-[110] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white w-full max-w-xs rounded-2xl overflow-hidden flex flex-col shadow-2xl animate-in zoom-in-95 duration-200">
            <div className={`p-3 text-white flex justify-between items-center ${txType === 'investment' ? 'bg-da-depotBlue' : 'bg-da-red'}`}>
              <h2 className="font-bold text-sm">{txType === 'investment' ? 'নতুন বিনিয়োগ যুক্ত করুন' : 'টাকা উত্তোলন করুন'}</h2>
              <button onClick={() => setIsTxModalOpen(false)} className="p-1 bg-white/20 rounded-full"><X size={16} /></button>
            </div>
            <div className="p-4 flex flex-col gap-3">
              <div className="bg-da-depotBg border border-da-cardBorder p-2 text-center rounded-lg">
                <p className="text-[11px] text-da-textMuted font-bold">পার্টনার: {selectedPartner.name}</p>
                <p className="text-[11px] font-black text-da-depotBlue mt-0.5 flex items-center justify-center gap-1">
                  বর্তমান ব্যালান্স: {moneyText(selectedMetrics.balance)}
                  <InfoTip title="ব্যালান্স" text={`ব্যালান্সে ${modeLabel} মোডের লাভের ভাগ ধরা আছে।${txType === 'withdrawal' ? ` সর্বোচ্চ উত্তোলন: ${moneyText(Math.max(0, Math.floor(selectedMetrics.balance)))} — ব্যালান্সের বেশি উত্তোলন করা যাবে না।` : ''}`} />
                </p>
              </div>
              <Field label="টাকার পরিমাণ *">
                <input type="number" inputMode="decimal" value={txForm.amount} onChange={e => setTxForm({ ...txForm, amount: e.target.value })} placeholder="0" className="w-full bg-white border border-da-cardBorder rounded-lg p-2.5 text-lg font-bold outline-none focus:border-da-depotBlue" />
              </Field>
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                <Field label="তারিখ *">
                  <input type="date" lang="bn-BD" value={txForm.date} onChange={e => setTxForm({ ...txForm, date: e.target.value })} className={inputClass} />
                </Field>
                <Field label="মাধ্যম *">
                  <select value={txForm.payment_method} onChange={e => setTxForm({ ...txForm, payment_method: e.target.value })} className={inputClass}>
                    {PAYMENT_METHODS.map(method => (
                      <option key={method.value} value={method.value}>{method.label}</option>
                    ))}
                  </select>
                </Field>
              </div>
              {txForm.payment_method === 'bank' && (
                <BankSelect value={txForm.bank_name}
                  onChange={bank_name => setTxForm({ ...txForm, bank_name })}
                  businessId={activeBusiness?.id} isDemoMode={isDemoMode} />
              )}
              <Field label="নোট">
                <input type="text" value={txForm.note} onChange={e => setTxForm({ ...txForm, note: e.target.value })} placeholder="লেনদেনের কারণ..." className="w-full bg-white border border-da-cardBorder rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" />
              </Field>
            </div>
            <div className="p-3 border-t border-da-cardBorder bg-da-depotBg">
              <button onClick={handleSaveTx} disabled={isSaving} className={`w-full ${txType === 'investment' ? 'bg-da-depotBlue' : 'bg-da-red'} text-white py-2.5 rounded-lg font-bold shadow-md flex justify-center items-center`}>{isSaving ? <Loader2 size={16} className="animate-spin" /> : 'নিশ্চিত করুন'}</button>
            </div>
          </div>
        </div>
      )}

      {/* মডাল: লেনদেন সেভ — WhatsApp আপডেটের প্রম্পট (শুধু নম্বর থাকলে) */}
      {txConfirmation && (
        <div className="fixed inset-0 bg-black/70 z-[150] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-2xl w-full max-w-sm overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="p-5 text-center">
              <div className="w-14 h-14 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-3">
                <CircleCheck size={30} className="text-green-600" />
              </div>
              <h3 className="font-black text-base text-da-textDark">
                {txConfirmation.type === 'investment' ? 'বিনিয়োগ সেভ হয়েছে' : 'উত্তোলন সেভ হয়েছে'}
              </h3>
              <p className="text-sm font-bold text-da-depotBlue mt-1">{txConfirmation.partner.name}</p>
              <div className="bg-da-depotBg border border-da-cardBorder rounded-xl p-3 mt-3 text-left text-[11px] font-bold flex flex-col gap-1">
                <p className="flex justify-between"><span className="text-da-textMuted">ধরন</span><span>{txConfirmation.type === 'investment' ? 'বিনিয়োগ' : 'উত্তোলন'}</span></p>
                <p className="flex justify-between"><span className="text-da-textMuted">পরিমাণ</span><span>{moneyText(txConfirmation.amount)}</span></p>
                <p className="flex justify-between"><span className="text-da-textMuted">তারিখ</span><span>{formatDate(txConfirmation.date)}</span></p>
                <p className="flex justify-between"><span className="text-da-textMuted">মাধ্যম</span><span>{paymentMethodLabel(txConfirmation.paymentMethod, txConfirmation.bankName)}</span></p>
                <p className="flex justify-between gap-2"><span className="text-da-textMuted">বর্তমান ব্যালান্স ({modeLabel} মোডের লাভসহ)</span><span className="text-da-depotBlue">{moneyText(metricsOf(txConfirmation.partner, txConfirmation.partners).balance)}</span></p>
              </div>
              <p className="text-[11px] text-da-textMuted font-bold mt-2.5 leading-relaxed">
                পার্টনারকে WhatsApp-এ এই আপডেট পাঠাবেন? অ্যাপ নিজে পাঠাবে না — তৈরি বার্তাসহ WhatsApp খুলে দেবে।
              </p>
            </div>
            <div className="px-4 pb-4 flex flex-col gap-2">
              <button onClick={() => { openTxWhatsApp(txConfirmation); setTxConfirmation(null); }} className="w-full bg-green-600 text-white py-2.5 rounded-xl font-bold text-sm flex justify-center items-center gap-1.5 active:scale-95 transition">
                <MessageCircle size={16} /> WhatsApp-এ আপডেট পাঠান
              </button>
              <button onClick={() => setTxConfirmation(null)} className="w-full bg-da-depotBg border border-da-cardBorder py-2.5 rounded-xl font-bold text-sm">এখন নয়</button>
            </div>
          </div>
        </div>
      )}

      {/* মডাল: যোগ সফল — কনফার্মেশন */}
      {confirmation && confirmationMetrics && (
        <div className="fixed inset-0 bg-black/70 z-[130] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-2xl w-full max-w-sm overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="p-5 text-center">
              <div className="w-14 h-14 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-3">
                <CircleCheck size={30} className="text-green-600" />
              </div>
              <h3 className="font-black text-base text-da-textDark">পার্টনার যোগ হয়েছে</h3>
              <p className="text-sm font-bold text-da-depotBlue mt-1">{confirmation.partner.name}</p>
              <p className="text-[11px] text-da-textMuted font-bold">{confirmation.partner.position ? labelBn(confirmation.partner.position) : 'পদ দেওয়া হয়নি'}{confirmation.partner.phone ? ` • ${confirmation.partner.phone}` : ''}</p>

              <div className="bg-da-depotBg border border-da-cardBorder rounded-xl p-3 mt-3 text-left text-[11px] font-bold flex flex-col gap-1">
                <p className="flex justify-between"><span className="text-da-textMuted">মূলধন</span><span>{moneyText(confirmationMetrics.capital)}</span></p>
                <p className="flex justify-between"><span className="text-da-textMuted">মূলধন-অনুপাত</span><span>{percentText(confirmationMetrics.ratioPercent)}</span></p>
                <p className="flex justify-between gap-2"><span className="text-da-textMuted">{modeLabel} মোডের লাভের ভাগ</span><span className={confirmationMetrics.profitShare >= 0 ? 'text-green-600' : 'text-da-red'}>{moneyText(confirmationMetrics.profitShare)}</span></p>
                <p className="flex justify-between gap-2"><span className="text-da-textMuted">ব্যালান্স ({modeLabel} মোডের লাভসহ)</span><span className="text-da-depotBlue">{moneyText(confirmationMetrics.balance)}</span></p>
                <p className="text-[11px] text-da-textMuted leading-relaxed mt-1">
                  {modeLabel} মোডের লাভের ভাগ = ওই মোডের মোট লাভ {moneyText(totalBusinessProfit)} × ({moneyText(confirmationMetrics.capital)} ÷ {moneyText(confirmationMetrics.totalCapital)})।
                  ব্যালান্স = মূলধন + লাভের ভাগ − উত্তোলন।
                </p>
              </div>
            </div>
            <div className="px-4 pb-4 flex flex-col gap-2">
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                <button onClick={() => openDocument(confirmation)} className="bg-da-depotNavy text-white py-2.5 rounded-xl font-bold text-xs flex justify-center items-center gap-1.5 active:scale-95 transition">
                  <Eye size={15} /> ডকুমেন্ট দেখুন
                </button>
                <button onClick={() => openWhatsApp(confirmation.partner, confirmation.partners)} className="bg-green-600 text-white py-2.5 rounded-xl font-bold text-xs flex justify-center items-center gap-1.5 active:scale-95 transition">
                  <MessageCircle size={15} /> WhatsApp
                </button>
                <button onClick={() => openDocument(confirmation, 'pdf')} className="bg-white border border-da-cardBorder text-da-textDark py-2.5 rounded-xl font-bold text-xs flex justify-center items-center gap-1.5 active:scale-95 transition">
                  <Download size={15} /> PDF ডাউনলোড
                </button>
                <button onClick={() => openDocument(confirmation, 'png')} className="bg-white border border-da-cardBorder text-da-textDark py-2.5 rounded-xl font-bold text-xs flex justify-center items-center gap-1.5 active:scale-95 transition">
                  <ImageIcon size={15} /> PNG ডাউনলোড
                </button>
              </div>
              <button onClick={() => setConfirmation(null)} className="w-full bg-da-depotBg border border-da-cardBorder py-2.5 rounded-xl font-bold text-sm">বন্ধ করুন</button>
            </div>
          </div>
        </div>
      )}

      {/* মডাল: পার্টনার ডকুমেন্ট */}
      {documentSnapshot && documentMetrics && (
        <div className="fixed inset-0 bg-black/70 z-[140] flex justify-center items-end sm:items-center backdrop-blur-sm">
          <div className="bg-white w-full h-[100dvh] sm:h-auto sm:max-h-[94vh] sm:max-w-4xl sm:rounded-2xl overflow-hidden flex flex-col shadow-2xl animate-in slide-in-from-bottom duration-300">
            <div className="bg-da-depotNavy p-3 text-white shrink-0">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-bold text-sm flex items-center gap-2 min-w-0">
                  <Building size={16} className="shrink-0" />
                  <span className="truncate">পার্টনার ডকুমেন্ট — {documentSnapshot.partner.name}</span>
                </h2>
                <button onClick={() => { setDocumentSnapshot(null); setPendingExport(null); }} className="p-1 bg-white/20 rounded-full shrink-0"><X size={16} /></button>
              </div>
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5 mt-2.5">
                <button onClick={() => exportDocument('pdf', 'download')} disabled={!!exportBusy} className="bg-white text-da-depotNavy py-2 rounded-lg font-bold text-[11px] flex justify-center items-center gap-1 active:scale-95 transition disabled:opacity-60">
                  {exportBusy === 'pdf-download' ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />} PDF
                </button>
                <button onClick={() => exportDocument('png', 'download')} disabled={!!exportBusy} className="bg-white text-da-depotNavy py-2 rounded-lg font-bold text-[11px] flex justify-center items-center gap-1 active:scale-95 transition disabled:opacity-60">
                  {exportBusy === 'png-download' ? <Loader2 size={13} className="animate-spin" /> : <ImageIcon size={13} />} PNG
                </button>
                <button onClick={() => exportDocument('pdf', 'share')} disabled={!!exportBusy} className="bg-da-depotBlue text-white py-2 rounded-lg font-bold text-[11px] flex justify-center items-center gap-1 active:scale-95 transition disabled:opacity-60">
                  {exportBusy === 'pdf-share' ? <Loader2 size={13} className="animate-spin" /> : <Share2 size={13} />} PDF শেয়ার
                </button>
                <button onClick={() => exportDocument('png', 'share')} disabled={!!exportBusy} className="bg-da-depotBlue text-white py-2 rounded-lg font-bold text-[11px] flex justify-center items-center gap-1 active:scale-95 transition disabled:opacity-60">
                  {exportBusy === 'png-share' ? <Loader2 size={13} className="animate-spin" /> : <Share2 size={13} />} PNG শেয়ার
                </button>
                <button onClick={() => openWhatsApp(documentSnapshot.partner, documentSnapshot.partners)} className="bg-green-600 text-white py-2 rounded-lg font-bold text-[11px] flex justify-center items-center gap-1 active:scale-95 transition">
                  <MessageCircle size={13} /> WhatsApp
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1.5 mt-2">
                <button onClick={() => setDocView('document')} className={`py-1.5 rounded-lg font-bold text-[11px] ${docView === 'document' ? 'bg-white text-da-depotNavy' : 'bg-white/20 text-white'}`}>ডকুমেন্ট</button>
                <button onClick={() => setDocView('idcard')} className={`py-1.5 rounded-lg font-bold text-[11px] ${docView === 'idcard' ? 'bg-white text-da-depotNavy' : 'bg-white/20 text-white'}`}>আইডি কার্ড</button>
              </div>
              {docView === 'idcard' && (
                <div className="grid grid-cols-2 gap-1.5 mt-1.5">
                  {([1, 2] as IdCardDesign[]).map(d => (
                    <button key={d} onClick={() => setIdCardDesign(d)} className={`py-1.5 rounded-lg font-bold text-[11px] ${idCardDesign === d ? 'bg-amber-400 text-da-depotNavy' : 'bg-white/20 text-white'}`}>ডিজাইন {toBangla(d)}</button>
                  ))}
                </div>
              )}
              <InfoTip text="আইডি কার্ডে সামনে ও পেছনে — দুই পাশই একসাথে আসে; ডিজাইন ১ বা ২ বেছে PDF/PNG/শেয়ার করুন, প্রিন্ট করে দুই পাশ মিলিয়ে বুকে লাগানো যাবে। শেয়ার বোতামে ডিভাইস সাপোর্ট করলে ফাইল শেয়ার হবে, না হলে ওই ফরম্যাটেই (PDF/PNG) ডাউনলোড হবে। WhatsApp-এ অ্যাপ নিজে পাঠায় না — তৈরি বার্তাসহ WhatsApp খুলবে।" />
            </div>
            <div className="flex-1 overflow-y-auto overflow-x-hidden bg-slate-100 p-2 sm:p-4">
              <FitToScreen naturalWidth={docView === 'document' ? 794 : 640}>
                {docView === 'idcard' ? (
                  <PartnerIdCard partner={documentSnapshot.partner} businessName={businessName} businessLogo={businessLogo} design={idCardDesign} docRef={documentRef} />
                ) : (
                <PartnerDocument
                  partner={documentSnapshot.partner}
                  metrics={documentMetrics}
                  totalBusinessProfit={totalBusinessProfit}
                  modeLabel={modeLabel}
                  businessName={businessName}
                  businessLogo={businessLogo}
                  documentDate={todayLocalDate()}
                  docRef={documentRef}
                />
                )}
              </FitToScreen>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
