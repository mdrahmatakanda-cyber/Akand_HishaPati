// src/components/ui.tsx — ধাপ ২: shared PageHeader / Card / EmptyState /
// Modal / ModeBadge। এক থিম (ডিপো থিম) সব পেজে একই রকম রাখার ভিত্তি;
// ধাপ ৫-এ আরও পেজ এখানে আসবে।
import { useState, type ReactNode } from 'react';
import { ArrowLeft, HelpCircle, Info, Layers, Store, Warehouse, X } from 'lucide-react';

export type AppMode = 'shop' | 'depot' | 'general';

// App.tsx বর্তমান মোড localStorage 'appMode'-এ রাখে — PageHeader সেখান
// থেকে পড়লে mode prop না দেওয়া সব সাবপেজেই সঠিক ব্যাজ আসে।
export function storedAppMode(): AppMode {
  try {
    const saved = localStorage.getItem('appMode');
    if (saved === 'shop' || saved === 'depot' || saved === 'general') return saved;
  } catch { /* ignore */ }
  return 'general';
}

export function ModeBadge({ mode }: { mode: AppMode }) {
  const style = mode === 'depot'
    ? 'bg-da-depotAmber text-da-depotNavy'
    : mode === 'shop'
      ? 'bg-da-green text-white'
      : 'bg-white text-da-depotNavy';
  return (
    <span className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full shrink-0 whitespace-nowrap ${style}`}>
      {mode === 'depot' ? <Warehouse size={12} /> : mode === 'shop' ? <Store size={12} /> : <Layers size={12} />}
      {mode === 'depot' ? 'ডিপো মোড' : mode === 'shop' ? 'দোকান মোড' : 'সাধারণ মোড'}
    </span>
  );
}

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  onHelp?: () => void;
  mode?: AppMode; // না দিলে সংরক্ষিত বর্তমান মোড (storedAppMode)
  tone?: 'shop' | 'depot'; // পুরনো prop — থিম এখন সব পেজে এক (ডিপো নেভি)
  right?: ReactNode;
  className?: string;
}

export function PageHeader({ title, subtitle, onBack, onHelp, mode, right, className = '' }: PageHeaderProps) {
  const resolvedMode = mode ?? storedAppMode();
  return (
    <header className={`bg-da-depotNavy text-white shadow-md shrink-0 z-40 ${className}`}>
      <div className="px-3 lg:px-6 py-2.5 flex items-center justify-between gap-2 max-w-7xl mx-auto w-full">
        <div className="flex items-center gap-3 min-w-0">
          {onBack && (
            <button onClick={onBack} aria-label="ফিরে যান" className="p-1.5 bg-white/10 rounded-lg hover:bg-white/20 transition shrink-0">
              <ArrowLeft size={20} />
            </button>
          )}
          <div className="min-w-0">
            <h1 className="font-bold text-lg leading-tight truncate">{title}</h1>
            {subtitle && <p className="text-[11px] text-white/75 truncate">{subtitle}</p>}
          </div>
          <ModeBadge mode={resolvedMode} />
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {right}
          {onHelp && (
            <button onClick={onHelp} aria-label="সাহায্য" className="p-1.5 bg-white/10 rounded-lg hover:bg-white/20 transition">
              <HelpCircle size={18} />
            </button>
          )}
        </div>
      </div>
    </header>
  );
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className={`bg-white rounded-xl border border-da-cardBorder shadow-soft p-3 h-full ${className}`}>{children}</div>
  );
}

// EmptyState-এর একটাই সংজ্ঞা ListHelpers.tsx-এ (ধাপ ৫: এখানকার অব্যবহৃত দ্বৈতটা বাদ)।

// ধাপ ৫: window.confirm-এর বদলে অ্যাপের নিজের নিশ্চিতকরণ ডায়ালগ —
// সব পেজে একই চেহারা/আচরণ (বাতিল / হ্যাঁ, মুছুন)।
export function ConfirmDialog({ message, confirmLabel = 'হ্যাঁ, মুছুন', onCancel, onConfirm }: {
  message: string; confirmLabel?: string; onCancel: () => void; onConfirm: () => void;
}) {
  return (
    <div className="fixed inset-0 bg-black/50 z-[130] flex items-center justify-center backdrop-blur-sm p-4" role="alertdialog" aria-modal="true">
      <div className="bg-white w-full max-w-sm rounded-2xl overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200">
        <div className="p-4">
          <h2 className="font-bold text-base text-da-textDark mb-1">নিশ্চিত করুন</h2>
          <p className="text-sm text-da-textMuted">{message}</p>
        </div>
        <div className="p-3 bg-da-depotBg border-t border-da-cardBorder flex gap-2">
          <button onClick={onCancel} className="flex-1 bg-white border border-da-cardBorder text-da-textMuted py-2.5 rounded-xl font-bold">বাতিল</button>
          <button onClick={onConfirm} className="flex-1 bg-da-red text-white py-2.5 rounded-xl font-bold shadow-md">{confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}

export function Modal({ title, onClose, children, footer }: {
  title: string; onClose: () => void; children: ReactNode; footer?: ReactNode;
}) {
  return (
    <div className="fixed inset-0 bg-black/50 z-[120] flex justify-center items-end sm:items-center backdrop-blur-sm p-0 sm:p-4">
      <div className="bg-da-depotBg w-full h-[90dvh] sm:h-auto sm:max-h-[90vh] sm:max-w-md lg:max-w-2xl lg:max-w-2xl sm:rounded-2xl rounded-t-2xl overflow-hidden flex flex-col shadow-2xl">
        <div className="bg-da-depotNavy text-white p-4 flex justify-between items-center shrink-0">
          <h2 className="font-bold text-base">{title}</h2>
          <button onClick={onClose} aria-label="বন্ধ করুন" className="p-1 bg-white/20 rounded-full hover:bg-white/30"><X size={18} /></button>
        </div>
        <div className="flex-1 overflow-y-auto p-4">{children}</div>
        {footer && <div className="p-3 bg-white border-t border-da-cardBorder flex gap-2 shrink-0">{footer}</div>}
      </div>
    </div>
  );
}


// তথ্য-চিহ্ন (ⓘ): ব্যাখ্যামূলক লেখা প্যারাগ্রাফ আকারে পেজে না রেখে
// এই ছোট বোতামে — চাপ দিলে সংক্ষেপে কাজের কথা পপআপে দেখায়।
// সব পেজে একই ব্যবস্থা; text এক লাইন বা কয়েক লাইন হতে পারে।
export function InfoTip({ title = 'তথ্য', text, className = '' }: {
  title?: string; text: string; className?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={(e) => { e.stopPropagation(); setOpen(true); }}
        aria-label={title} title={title}
        className={`inline-flex items-center justify-center w-5 h-5 rounded-full text-da-depotNavy/60 hover:text-da-depotNavy hover:bg-da-depotNavy/10 transition shrink-0 align-middle ${className}`}>
        <Info size={15} />
      </button>
      {open && (
        <div className="fixed inset-0 bg-black/50 z-[140] flex items-center justify-center backdrop-blur-sm p-4"
          role="dialog" aria-modal="true" onClick={() => setOpen(false)}>
          <div className="bg-white w-full max-w-sm rounded-2xl overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}>
            <div className="bg-da-depotNavy text-white px-4 py-3 flex items-center justify-between">
              <h2 className="font-bold text-sm flex items-center gap-2"><Info size={16} />{title}</h2>
              <button onClick={() => setOpen(false)} aria-label="বন্ধ করুন" className="p-1 bg-white/20 rounded-full hover:bg-white/30"><X size={16} /></button>
            </div>
            <div className="p-4 text-sm text-da-textDark whitespace-pre-line leading-relaxed">{text}</div>
            <div className="p-3 bg-da-depotBg border-t border-da-cardBorder">
              <button onClick={() => setOpen(false)} className="w-full bg-da-depotNavy text-white py-2.5 rounded-xl font-bold">বুঝেছি</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
