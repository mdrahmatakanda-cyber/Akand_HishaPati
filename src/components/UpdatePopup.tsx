import { useState } from 'react';
import { Check, Sparkles } from 'lucide-react';
import { APP_VERSION, UPDATE_NOTES, UPDATE_SEEN_STORAGE_KEY } from '../lib/appUpdate';
import { toBangla } from '../lib/utils';

// নতুন আপডেটের খবর: এই ভার্সন আগে না দেখে থাকলে অ্যাপ খোলার পর
// একবারই দেখায়। "বুঝেছি" চাপলে ভার্সন মনে রাখা হয়, তাই একই
// ভার্সনে আর দেখায় না। পরের ভার্সনে (appUpdate.ts-এ APP_VERSION
// বদলালে) আবার একবার দেখাবে।
// শুধু লগইন করা ও ব্যবসা তৈরি অবস্থায় App.tsx থেকে বসানো হয় —
// লগইন/সেটআপ স্ক্রিনে দেখায় না।
export default function UpdatePopup() {
  const [isOpen, setIsOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem(UPDATE_SEEN_STORAGE_KEY) !== APP_VERSION;
    } catch {
      // localStorage পড়া না গেলে এই সেশনে একবার দেখানোই ভালো।
      return true;
    }
  });

  if (!isOpen) return null;

  const handleClose = () => {
    try {
      localStorage.setItem(UPDATE_SEEN_STORAGE_KEY, APP_VERSION);
    } catch {
      // মনে রাখা না গেলেও পপআপ বন্ধ হবে; পরের বার আবার দেখাতে পারে।
    }
    setIsOpen(false);
  };

  return (
    <div className="fixed inset-0 bg-da-depotNavy/50 z-[1000] flex items-center justify-center p-4 backdrop-blur-sm animate-in fade-in duration-200">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="নতুন আপডেটে যা যা হয়েছে"
        className="bg-white rounded-2xl w-full max-w-sm max-h-[85dvh] overflow-hidden shadow-2xl flex flex-col animate-in zoom-in-95 duration-200"
      >
        <div className="bg-da-depotNavy text-white p-4 shrink-0">
          <div className="flex items-center gap-2.5">
            <span className="w-10 h-10 rounded-xl bg-white/10 ring-1 ring-white/20 flex items-center justify-center shrink-0">
              <Sparkles size={20} />
            </span>
            <div className="min-w-0">
              <h2 className="font-black text-base leading-tight">নতুন আপডেটে যা যা হয়েছে</h2>
              <p className="text-[11px] font-bold text-white/70 mt-0.5">
                আকন্দ হিসাবপাতি · ভার্সন {toBangla(APP_VERSION)}
              </p>
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          <ul className="flex flex-col gap-2.5">
            {UPDATE_NOTES.map((note) => (
              <li key={note} className="flex items-start gap-2.5">
                <span className="w-5 h-5 rounded-full bg-da-depotBg text-da-depotBlue flex items-center justify-center shrink-0 mt-0.5">
                  <Check size={13} strokeWidth={3} />
                </span>
                <span className="text-sm font-medium leading-snug text-da-textDark">{note}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="p-3 border-t border-da-cardBorder bg-white shrink-0">
          <button
            onClick={handleClose}
            className="w-full bg-da-depotNavy text-white py-3 rounded-xl font-bold shadow-md active:scale-95 transition"
          >
            বুঝেছি
          </button>
        </div>
      </div>
    </div>
  );
}
