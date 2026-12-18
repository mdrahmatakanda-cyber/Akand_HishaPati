// src/components/ui.tsx — ধাপ ২: shared PageHeader / Card / EmptyState /
// Modal / ModeBadge। এক থিম (ডিপো থিম) সব পেজে একই রকম রাখার ভিত্তি;
// ধাপ ৫-এ আরও পেজ এখানে আসবে।
import type { ReactNode } from 'react';
import { ArrowLeft, HelpCircle, Store, Warehouse, X } from 'lucide-react';

export function ModeBadge({ mode }: { mode: 'shop' | 'depot' | 'general' }) {
  const isDepot = mode === 'depot';
  return (
    <span className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full ${isDepot ? 'bg-da-depotAmber text-da-depotNavy' : 'bg-da-green text-white'}`}>
      {isDepot ? <Warehouse size={12} /> : <Store size={12} />}
      {isDepot ? 'ডিপো মোড' : 'দোকান মোড'}
    </span>
  );
}

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  onHelp?: () => void;
  mode?: 'shop' | 'depot' | 'general';
  tone?: 'shop' | 'depot'; // শুধু হেডারের রঙ, ব্যাজ ছাড়া
  right?: ReactNode;
  className?: string;
}

export function PageHeader({ title, subtitle, onBack, onHelp, mode, right, className = '', tone }: PageHeaderProps) {
  return (
    <header className={`${(tone ?? mode) === 'shop' ? 'bg-da-shopNavy' : 'bg-da-depotNavy'} text-white shadow-md shrink-0 z-40 ${className}`}>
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
          {mode && <ModeBadge mode={mode} />}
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
    <div className={`bg-white rounded-xl border border-da-cardBorder shadow-soft p-3 ${className}`}>{children}</div>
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
