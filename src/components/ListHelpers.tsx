// Step 4 — তালিকার পেজগুলোর জন্য শেয়ার্ড হেল্পার: পেজিনেশন, খালি অবস্থা ও
// লোড-এরর অবস্থা। নতুন কোনো ডাটা ফ্লো নয় — শুধু ইতিমধ্যে ফেচ করা অ্যারের
// ওপর ক্লায়েন্ট-সাইড পেজিনেশন/সার্চের UI। খালি অবস্থার ডিজাইনটি
// ContactsPage-এর বিদ্যমান কার্ড-প্যাটার্ন থেকে নেওয়া, যাতে সব পেজে একরকম দেখায়।
import { useEffect, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, RotateCcw, AlertTriangle, Inbox } from 'lucide-react';
import { toBangla } from '../lib/utils';

export const PAGE_SIZE = 20;

// পেজিনেশন হুক: ইতিমধ্যে ফিল্টার করা অ্যারে থেকে বর্তমান পেজের আইটেম দেয়।
// resetKey বদলালে (সার্চ/ট্যাব/ফিল্টার বদল) পেজ ১-এ ফিরে যায়।
export function usePagination<T>(items: T[], resetKey: string = '') {
  const [page, setPage] = useState(1);

  useEffect(() => {
    setPage(1);
  }, [resetKey]);

  const totalPages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedItems = items.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  return { page: safePage, setPage, totalPages, pagedItems };
}

// আগের/পরের বাটন + পেজ নির্দেশক। এক পেজের বেশি না হলে কিছু দেখায় না।
export function Pagination({
  page,
  totalPages,
  onPageChange,
}: {
  page: number;
  totalPages: number;
  onPageChange: (page: number) => void;
}) {
  if (totalPages <= 1) return null;
  return (
    <div className="flex items-center justify-center gap-2 mt-3 shrink-0">
      <button
        onClick={() => onPageChange(page - 1)}
        disabled={page <= 1}
        className="flex items-center gap-1 bg-white border border-gray-300 rounded-lg px-3 py-1.5 text-xs font-bold text-gray-700 shadow-sm disabled:opacity-40 active:scale-95 transition"
      >
        <ChevronLeft size={14} /> আগের
      </button>
      <span className="text-xs font-bold text-gray-600 px-1">
        পৃষ্ঠা {toBangla(page)} / {toBangla(totalPages)}
      </span>
      <button
        onClick={() => onPageChange(page + 1)}
        disabled={page >= totalPages}
        className="flex items-center gap-1 bg-white border border-gray-300 rounded-lg px-3 py-1.5 text-xs font-bold text-gray-700 shadow-sm disabled:opacity-40 active:scale-95 transition"
      >
        পরের <ChevronRight size={14} />
      </button>
    </div>
  );
}

// একরকম খালি অবস্থা (ContactsPage-এর কার্ড-প্যাটার্ন): আইকন + শিরোনাম + ইঙ্গিত।
export function EmptyState({
  icon,
  title,
  hint,
}: {
  icon?: ReactNode;
  title: string;
  hint?: string;
}) {
  return (
    <div className="flex-1 flex flex-col items-center justify-center p-4 mt-5">
      <div className="w-full max-w-sm bg-white border border-gray-200 rounded-xl p-8 shadow-sm flex flex-col items-center text-center">
        <div className="w-20 h-20 bg-gray-100 rounded-full flex items-center justify-center mb-4 text-gray-400">
          {icon ?? <Inbox size={40} />}
        </div>
        <h3 className="font-bold text-gray-600 text-base mb-1">{title}</h3>
        {hint && <p className="text-sm text-gray-400">{hint}</p>}
      </div>
    </div>
  );
}

// ফেচ ব্যর্থ হলে: বাংলা এরর + আবার চেষ্টা বাটন (বিদ্যমান ফেচ ফাংশনটিই চালায়)।
export function LoadErrorState({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="flex-1 flex flex-col items-center justify-center p-4 mt-5">
      <div className="w-full max-w-sm bg-white border border-red-200 rounded-xl p-8 shadow-sm flex flex-col items-center text-center">
        <div className="w-20 h-20 bg-red-50 rounded-full flex items-center justify-center mb-4 text-red-400">
          <AlertTriangle size={40} />
        </div>
        <h3 className="font-bold text-gray-600 text-base mb-1">তথ্য লোড করা যায়নি</h3>
        <p className="text-sm text-gray-400 mb-4">ইন্টারনেট সংযোগ চেক করে আবার চেষ্টা করুন।</p>
        <button
          onClick={onRetry}
          className="flex items-center gap-2 bg-da-depotBlue text-white px-4 py-2.5 rounded-xl font-bold text-sm shadow-md active:scale-95 transition"
        >
          <RotateCcw size={16} /> আবার চেষ্টা করুন
        </button>
      </div>
    </div>
  );
}
