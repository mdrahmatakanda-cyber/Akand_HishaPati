import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Building, Download, Image as ImageIcon, Loader2, MessageCircle, Share2, User, X } from 'lucide-react';
import { formatDate, normalizeWaNumber, toBangla } from '../lib/utils';
import { showAppToast } from './PremiumToast';
import { InfoTip } from './ui';

// সবার জন্য আইডি কার্ড ও ডকুমেন্ট (2026-12-22, Hazrat-এর নির্দেশ):
// পার্টনারের মতো অফিসার ও ম্যানেজারেরও সুন্দর ডিজাইনের আইডি কার্ড
// (দুই ডিজাইন, দুই পাশ, লোগো সামনে-পিছে) ও A4 ডকুমেন্ট — প্রিভিউ
// পর্দায় ফিট, PDF/PNG/শেয়ার/WhatsApp। রপ্তানির সময় প্রিভিউর ছোট
// করা সরিয়ে আসল মাপে ধরা হয়, তাই ফাইল A4/কার্ড মাপেই থাকে।

export interface PersonInfoRow {
  label: string;
  value?: string | null;
}

export interface PersonCardData {
  name: string;
  nameEn?: string;
  position: string;
  positionEn?: string;
  photoUrl?: string | null;
  idNumber: string;
  phone?: string | null;
  rows: PersonInfoRow[];
  terms?: string;
  expiry?: string | null;
  emergency?: string | null;
  signatureUrl?: string | null;
}

export interface PersonDocSection {
  title: string;
  rows: PersonInfoRow[];
}

export function personIdNumber(prefix: string, id: unknown): string {
  const raw = String(id || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  const code = (raw.slice(0, 6) || '000000').padStart(6, '0');
  return `${prefix}-${code}`;
}

function bnBusinessName(name: string): string {
  if (/dream\s*agro/i.test(name || '')) return 'ড্রিম এগ্রো এন্ড ফিসারিজ';
  return name || '';
}

function todayLocalDate(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// প্রিভিউ পর্দায় ফিট: আসল মাপ পর্দার চওড়া অনুযায়ী ছোট করে পুরোটা
// দেখানো হয় — কেটে যায় না, পাশে স্ক্রল লাগে না।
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

const DEFAULT_TERMS = 'কার্ডটি সব সময় সঙ্গে রাখুন ও প্রয়োজনে দেখান। কার্ড হারিয়ে গেলে বা নষ্ট হলে সঙ্গে সঙ্গে ব্যবসার দায়িত্বশীলকে জানান। এই কার্ড অন্য কাউকে ব্যবহার করতে দেওয়া যাবে না। কার্ড পেয়ে থাকলে সামনের মোবাইল নম্বরে যোগাযোগ করুন।';

function IdCardView({ person, businessName, businessLogo, cardTitle, footerLabel, design, docRef }: {
  person: PersonCardData;
  businessName: string;
  businessLogo?: string | null;
  cardTitle: string;
  footerLabel: string;
  design: 1 | 2;
  docRef: RefObject<HTMLDivElement | null>;
}) {
  const navy = design === 1;
  const headStyle = navy
    ? { background: 'linear-gradient(135deg,#0a1f44 0%,#123a7d 55%,#1d5cb8 100%)' }
    : { background: 'linear-gradient(135deg,#04382a 0%,#065f46 55%,#0a8a5f 100%)' };
  const accent = navy ? '#123a7d' : '#065f46';
  const gold = '#d9a521';
  const photo = person.photoUrl
    ? <img src={person.photoUrl} alt="" crossOrigin="anonymous" className="w-full h-full object-cover" />
    : <User size={48} className="text-slate-400" />;
  const logo = (size: number) => businessLogo
    ? <img src={businessLogo} alt="" crossOrigin="anonymous" style={{ width: size, height: size }} className="rounded-full object-cover bg-white border-2 border-white/80 shadow shrink-0" />
    : (
      <div style={{ width: size, height: size, background: gold }} className="rounded-full border-2 border-white/80 shadow shrink-0 flex items-center justify-center text-white font-black">
        <span style={{ fontSize: size * 0.42 }}>{(bnBusinessName(businessName) || 'ব্য').slice(0, 1)}</span>
      </div>
    );
  const cardClass = 'relative w-[300px] min-h-[478px] shrink-0 bg-white text-slate-900 rounded-[20px] overflow-hidden border border-slate-300 shadow-lg flex flex-col';
  const row = (label: string, value?: string | null) => (
    <p key={label} className="flex justify-between items-start gap-3 border-b border-slate-100 pb-1">
      <span className="font-bold text-slate-500 shrink-0">{label}</span>
      <span className="font-bold text-right break-words min-w-0 [overflow-wrap:anywhere]">{value || 'দেওয়া হয়নি'}</span>
    </p>
  );
  const nameEn = person.nameEn?.trim() || person.name;
  const positionEn = person.positionEn?.trim() || person.position;
  return (
    <div ref={docRef} className="bg-white w-full flex flex-wrap justify-center gap-4 p-3" style={{ fontFamily: 'inherit' }}>
      {/* সামনের পাশ */}
      <div className={cardClass}>
        <div className="text-white px-4 pt-3.5 pb-7 text-center relative overflow-hidden" style={headStyle}>
          <div className="absolute -right-8 -top-10 w-28 h-28 rounded-full bg-white/10" />
          <div className="absolute -left-10 -bottom-14 w-28 h-28 rounded-full bg-white/10" />
          <div className="relative flex flex-col items-center">
            {logo(46)}
            <p className="text-[15px] font-black leading-tight break-words mt-1.5">{businessName || 'ব্যবসার নাম দেওয়া হয়নি'}</p>
            <p className="text-[10px] font-bold mt-1 px-2.5 py-0.5 rounded-full" style={{ background: gold, color: '#1a1a1a' }}>
              {cardTitle}
            </p>
          </div>
        </div>
        <div className="flex flex-col items-center px-4 -mt-5 relative">
          <div className="w-[104px] h-[122px] rounded-2xl bg-slate-50 overflow-hidden flex items-center justify-center shadow-md" style={{ border: `3px solid ${accent}` }}>
            {photo}
          </div>
          <h3 className="text-[18px] font-black leading-tight text-center mt-2 break-words" lang="en">{nameEn}</h3>
          <p className="text-[12px] font-bold text-center mt-0.5 break-words" style={{ color: accent }} lang="en">{positionEn}</p>
          <p className="mt-1.5 px-3 py-0.5 rounded-md text-[12px] font-black tracking-widest text-white" style={{ background: accent }}>
            {person.idNumber}
          </p>
        </div>
        <div className="px-5 mt-3 flex flex-col gap-1 text-[11px]">
          {person.rows.map(r => row(r.label, r.value))}
        </div>
        <div className="mt-auto">
          <div className="h-1.5" style={{ background: `linear-gradient(90deg, ${accent}, ${gold}, ${accent})` }} />
          <p className="text-center text-[11px] font-black py-2" style={{ color: accent }}>{footerLabel}</p>
        </div>
      </div>

      {/* পেছনের পাশ */}
      <div className={cardClass}>
        <div className="text-white px-4 py-3 text-center relative overflow-hidden" style={headStyle}>
          <div className="absolute -right-8 -top-10 w-28 h-28 rounded-full bg-white/10" />
          <div className="absolute -left-10 -bottom-14 w-28 h-28 rounded-full bg-white/10" />
          <div className="relative flex flex-col items-center">
            {logo(44)}
            <p className="text-[16px] font-black leading-tight break-words mt-1.5">{bnBusinessName(businessName) || 'ব্যবসার নাম দেওয়া হয়নি'}</p>
            <p className="text-[10px] font-bold text-white/85 mt-0.5">{cardTitle}</p>
          </div>
        </div>
        <div className="px-5 py-3.5 flex flex-col gap-3 text-[11.5px] leading-relaxed">
          <div className="rounded-xl border p-3" style={{ borderColor: `${accent}33`, background: `${accent}0d` }}>
            <p className="font-black text-[12px] mb-1" style={{ color: accent }}>শর্ত ও দিকনির্দেশনা</p>
            <p className="font-bold text-slate-700 break-words whitespace-pre-line">{person.terms?.trim() || DEFAULT_TERMS}</p>
          </div>
          {person.emergency && (
            <div>
              <p className="font-black text-[12px] mb-0.5" style={{ color: accent }}>জরুরি যোগাযোগ</p>
              <p className="font-bold text-slate-700 break-words">{person.emergency}</p>
            </div>
          )}
          <div className="flex justify-between items-center gap-3 rounded-xl px-3 py-2 text-white" style={{ background: accent }}>
            <span className="font-bold text-[11px]">কার্ডের মেয়াদ</span>
            <span className="font-black text-[12px]">{person.expiry ? formatDate(person.expiry) : 'দেওয়া হয়নি'}</span>
          </div>
        </div>
        <div className="mt-auto px-5 pb-5 flex justify-between items-end gap-4">
          <div className="shrink-0">{logo(40)}</div>
          <div className="text-center shrink-0 min-w-[130px]">
            {person.signatureUrl
              ? <img src={person.signatureUrl} alt="" crossOrigin="anonymous" className="h-10 mx-auto object-contain" />
              : <div className="h-10" />}
            <div className="border-t border-slate-400 pt-1 text-[11px] font-bold text-slate-600 px-2">পরিচালকের স্বাক্ষর</div>
          </div>
        </div>
        <div className="h-1.5" style={{ background: `linear-gradient(90deg, ${accent}, ${gold}, ${accent})` }} />
      </div>
    </div>
  );
}

function InfoRow({ label, value }: PersonInfoRow) {
  return (
    <p className="flex justify-between items-start gap-3 border-b border-slate-100 py-1.5">
      <span className="font-bold text-slate-500 shrink-0">{label}</span>
      <span className="font-bold text-right break-words min-w-0 [overflow-wrap:anywhere]">{value || 'দেওয়া হয়নি'}</span>
    </p>
  );
}

function DocumentView({ person, sections, businessName, businessLogo, docTitle, subtitle, docRef }: {
  person: PersonCardData;
  sections: PersonDocSection[];
  businessName: string;
  businessLogo?: string | null;
  docTitle: string;
  subtitle: string;
  docRef: RefObject<HTMLDivElement | null>;
}) {
  const navy = '#0a1f44';
  const blue = '#123a7d';
  const emerald = '#065f46';
  const gold = '#d9a521';
  const sectionTitle = (text: string, color: string) => (
    <h4 className="text-[15px] font-black text-white px-4 py-2 rounded-t-xl" style={{ background: `linear-gradient(90deg, ${color}, ${color}cc)` }}>{text}</h4>
  );
  const documentDate = todayLocalDate();
  return (
    <div ref={docRef} className="bg-white text-slate-900 overflow-hidden flex flex-col"
      style={{ fontFamily: 'inherit', width: 794, minHeight: 1123 }}>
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
            <p className="text-[13px] font-bold tracking-wide" style={{ color: gold }}>{subtitle}</p>
            <h2 className="text-[32px] font-black leading-tight mt-1 break-words">{bnBusinessName(businessName) || 'ব্যবসার নাম দেওয়া হয়নি'}</h2>
            <p className="text-[15px] font-bold text-white/90 mt-1">{docTitle}</p>
          </div>
          <div className="ml-auto text-right shrink-0">
            <p className="text-[12px] font-bold text-white/80">তারিখ</p>
            <p className="text-[15px] font-black">{formatDate(documentDate)}</p>
            <p className="text-[12px] font-bold text-white/80 mt-2">আইডি নম্বর</p>
            <p className="text-[15px] font-black tracking-wider">{person.idNumber}</p>
          </div>
        </div>
      </div>
      <div className="h-2" style={{ background: `linear-gradient(90deg, ${blue}, ${gold}, ${emerald})` }} />

      <div className="px-10 py-7 flex flex-col gap-6 flex-1">
        <div className="border border-slate-200 rounded-xl overflow-hidden shadow-sm">
          {sectionTitle('ব্যক্তিগত তথ্য', blue)}
          <div className="flex gap-6 p-5">
            <div className="w-[130px] shrink-0 text-center">
              <div className="w-[130px] h-[150px] rounded-xl overflow-hidden flex items-center justify-center text-slate-400 bg-slate-50" style={{ border: `3px solid ${blue}` }}>
                {person.photoUrl
                  ? <img src={person.photoUrl} alt="" crossOrigin="anonymous" className="w-full h-full object-cover" />
                  : <User size={52} />}
              </div>
              <p className="text-[12px] font-bold text-slate-500 mt-1.5">ছবি</p>
            </div>
            <div className="flex-1 min-w-0">
              <h3 className="text-[24px] font-black leading-tight">{person.name}</h3>
              <p className="text-[14px] font-bold mt-0.5" style={{ color: emerald }}>{person.position}</p>
              <div className="mt-3 text-[13px]">
                {person.rows.map(r => <InfoRow key={r.label} label={r.label} value={r.value} />)}
              </div>
            </div>
          </div>
        </div>

        {sections.map((section, i) => (
          <div key={section.title} className="border border-slate-200 rounded-xl overflow-hidden shadow-sm">
            {sectionTitle(section.title, i % 2 ? emerald : navy)}
            <div className="p-5 text-[13px]">
              {section.rows.map(r => <InfoRow key={r.label} label={r.label} value={r.value} />)}
            </div>
          </div>
        ))}

        <div className="grid grid-cols-2 gap-16 mt-auto pt-10 text-center">
          <div>
            <div className="h-12" />
            <div className="border-t-2 border-slate-400 pt-2 text-[13px] font-bold text-slate-700">স্বাক্ষর</div>
            <p className="text-[12px] text-slate-500 mt-0.5">{person.name}</p>
          </div>
          <div>
            {person.signatureUrl
              ? <img src={person.signatureUrl} alt="" crossOrigin="anonymous" className="h-12 mx-auto object-contain" />
              : <div className="h-12" />}
            <div className="border-t-2 border-slate-400 pt-2 text-[13px] font-bold text-slate-700">পরিচালকের স্বাক্ষর</div>
            <p className="text-[12px] text-slate-500 mt-0.5">{bnBusinessName(businessName)}</p>
          </div>
        </div>
      </div>

      <div className="h-2" style={{ background: `linear-gradient(90deg, ${emerald}, ${gold}, ${blue})` }} />
      <div className="text-white text-center py-3 px-10 flex items-center justify-between text-[12px] font-bold" style={{ background: navy }}>
        <span>{bnBusinessName(businessName) || 'ব্যবসা'}</span>
        <span>{docTitle} • {formatDate(documentDate)}</span>
      </div>
    </div>
  );
}

export default function PersonCardDocumentModal({ title, docTitle, cardTitle, footerLabel, subtitle, businessName, businessLogo, person, sections, initialView = 'document', fileBase, onClose }: {
  title: string;
  docTitle: string;
  cardTitle: string;
  footerLabel: string;
  subtitle: string;
  businessName: string;
  businessLogo?: string | null;
  person: PersonCardData;
  sections: PersonDocSection[];
  initialView?: 'document' | 'idcard';
  fileBase: string;
  onClose: () => void;
}) {
  const [view, setView] = useState<'document' | 'idcard'>(initialView);
  const [design, setDesign] = useState<1 | 2>(1);
  const [exportBusy, setExportBusy] = useState<string | null>(null);
  const docRef = useRef<HTMLDivElement>(null);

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

  const exportFile = async (kind: 'pdf' | 'png', mode: 'download' | 'share' = 'download') => {
    const element = docRef.current;
    if (!element || exportBusy) return;
    setExportBusy(`${kind}-${mode}`);
    try {
      try { await document.fonts?.ready; } catch { /* ফন্ট অপেক্ষা ব্যর্থ হলেও এগিয়ে যাওয়া যায় */ }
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
        onclone: (clonedDoc) => {
          clonedDoc.querySelectorAll<HTMLElement>('[data-fit-preview], [data-fit-inner]').forEach(el => {
            el.style.transform = 'none';
            el.style.height = 'auto';
            el.style.overflow = 'visible';
            el.style.position = 'static';
          });
        },
      });

      const baseName = `${view === 'idcard' ? `${fileBase}-id-card` : fileBase}-${todayLocalDate()}`;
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
        const margin = view === 'document' ? 0 : 10;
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
            await nav.share({ files: [file], title, text: businessName ? `${businessName} — ${docTitle}` : docTitle });
            return;
          } catch (shareError: any) {
            if (shareError?.name === 'AbortError') return;
          }
        }
        downloadBlob(blob, filename);
        showAppToast('এই ডিভাইসে ফাইল শেয়ার সাপোর্ট নেই — ফাইল ডাউনলোড হয়েছে');
        return;
      }
      downloadBlob(blob, filename);
      showAppToast(kind === 'pdf' ? 'PDF ডাউনলোড হয়েছে' : 'PNG ডাউনলোড হয়েছে', 'success');
    } catch (error: any) {
      if (error?.name !== 'AbortError') {
        showAppToast('ফাইল তৈরি করতে সমস্যা: ' + (error?.message || error), 'error');
      }
    } finally {
      setExportBusy(null);
    }
  };

  const openWhatsApp = () => {
    const number = normalizeWaNumber(person.phone);
    if (!number) {
      showAppToast('মোবাইল নম্বর দেওয়া হয়নি — WhatsApp পাঠানো যাবে না', 'error');
      return;
    }
    const text = [
      businessName ? `${bnBusinessName(businessName)} থেকে আপনার ${docTitle} সংক্রান্ত তথ্য:` : `আপনার ${docTitle} সংক্রান্ত তথ্য:`,
      `নাম: ${person.name}`,
      `পদবী: ${person.position}`,
      `আইডি নম্বর: ${person.idNumber}`,
    ].join('\n');
    window.open(`https://wa.me/${number}?text=${encodeURIComponent(text)}`, '_blank');
  };

  const exportButton = (kind: 'pdf' | 'png', mode: 'download' | 'share', label: string, primary = false) => (
    <button
      onClick={() => exportFile(kind, mode)}
      disabled={!!exportBusy}
      className={`${primary ? 'bg-da-depotBlue text-white' : 'bg-white text-da-depotNavy'} py-2 rounded-lg font-bold text-[11px] flex justify-center items-center gap-1 active:scale-95 transition disabled:opacity-60`}
    >
      {exportBusy === `${kind}-${mode}`
        ? <Loader2 size={13} className="animate-spin" />
        : mode === 'share' ? <Share2 size={13} /> : kind === 'pdf' ? <Download size={13} /> : <ImageIcon size={13} />}
      {label}
    </button>
  );

  return (
    <div className="fixed inset-0 bg-black/70 z-[140] flex justify-center items-end sm:items-center backdrop-blur-sm">
      <div className="bg-white w-full h-[100dvh] sm:h-auto sm:max-h-[94vh] sm:max-w-4xl sm:rounded-2xl overflow-hidden flex flex-col shadow-2xl animate-in slide-in-from-bottom duration-300">
        <div className="bg-da-depotNavy p-3 text-white shrink-0">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-bold text-sm flex items-center gap-2 min-w-0">
              <Building size={16} className="shrink-0" />
              <span className="truncate">{title}</span>
            </h2>
            <button onClick={onClose} className="p-1 bg-white/20 rounded-full shrink-0"><X size={16} /></button>
          </div>
          <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5 mt-2.5">
            {exportButton('pdf', 'download', 'PDF')}
            {exportButton('png', 'download', 'PNG')}
            {exportButton('pdf', 'share', 'PDF শেয়ার', true)}
            {exportButton('png', 'share', 'PNG শেয়ার', true)}
            <button onClick={openWhatsApp} className="bg-green-600 text-white py-2 rounded-lg font-bold text-[11px] flex justify-center items-center gap-1 active:scale-95 transition">
              <MessageCircle size={13} /> WhatsApp
            </button>
          </div>
          <div className="grid grid-cols-2 gap-1.5 mt-2">
            <button onClick={() => setView('document')} className={`py-1.5 rounded-lg font-bold text-[11px] ${view === 'document' ? 'bg-white text-da-depotNavy' : 'bg-white/20 text-white'}`}>ডকুমেন্ট</button>
            <button onClick={() => setView('idcard')} className={`py-1.5 rounded-lg font-bold text-[11px] ${view === 'idcard' ? 'bg-white text-da-depotNavy' : 'bg-white/20 text-white'}`}>আইডি কার্ড</button>
          </div>
          {view === 'idcard' && (
            <div className="grid grid-cols-2 gap-1.5 mt-1.5">
              {([1, 2] as const).map(d => (
                <button key={d} onClick={() => setDesign(d)} className={`py-1.5 rounded-lg font-bold text-[11px] ${design === d ? 'bg-amber-400 text-da-depotNavy' : 'bg-white/20 text-white'}`}>ডিজাইন {toBangla(d)}</button>
              ))}
            </div>
          )}
          <InfoTip text="আইডি কার্ডে সামনে ও পেছনে — দুই পাশই একসাথে আসে; ডিজাইন ১ বা ২ বেছে PDF/PNG/শেয়ার করুন, প্রিন্ট করে দুই পাশ মিলিয়ে বুকে লাগানো যাবে। ডকুমেন্ট A4 সাইজের; প্রিভিউ পর্দায় ফিট করে দেখায়, PDF পুরো A4 পেজ জুড়ে আসবে। WhatsApp-এ অ্যাপ নিজে পাঠায় না — তৈরি বার্তাসহ WhatsApp খুলবে।" />
        </div>
        <div className="flex-1 overflow-y-auto overflow-x-hidden bg-slate-100 p-2 sm:p-4">
          <FitToScreen naturalWidth={view === 'document' ? 794 : 640}>
            {view === 'idcard' ? (
              <IdCardView person={person} businessName={businessName} businessLogo={businessLogo} cardTitle={cardTitle} footerLabel={footerLabel} design={design} docRef={docRef} />
            ) : (
              <DocumentView person={person} sections={sections} businessName={businessName} businessLogo={businessLogo} docTitle={docTitle} subtitle={subtitle} docRef={docRef} />
            )}
          </FitToScreen>
        </div>
      </div>
    </div>
  );
}
