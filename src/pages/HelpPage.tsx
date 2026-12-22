import { useState } from 'react';
import {
  HelpCircle, MessageCircle, Mail, Printer, ChevronDown,
  Store, Warehouse, PackageSearch, HandCoins, Handshake, ReceiptText,
} from 'lucide-react';
import { PageHeader, Card, storedAppMode } from '../components/ui';

interface Props {
  onBack: () => void;
  onNavigate?: (screen: string) => void;
}

// ধাপ ২: আসল সাহায্য পেজ। আগে এই পেজটি প্রিন্টার পেজের কপি ছিল —
// সাহায্য চাপলে প্রিন্টার খুলত, আর রিসিপ্ট সেটিংসের দ্বিতীয় উৎস
// (শুধু localStorage) এখানেই ছিল (M-4)। এখন রিসিপ্ট সেটিংসের একমাত্র
// উৎস প্রিন্টার পেজ (ক্লাউডে সেভ হয়); এখানে শুধু নির্দেশনা ও সাপোর্ট।
const GUIDES: { icon: any; title: string; body: string; mode?: 'shop' | 'depot' }[] = [
  {
    icon: Store,
    title: 'দোকান ও ডিপো মোড',
    body: 'উপরের মোড বোতাম বা মেনুর "মোড নিয়ন্ত্রণ" থেকে দোকান/ডিপো বদলানো যায়। সবকিছু সম্পূর্ণ আলাদা — পণ্য, ক্যাটাগরি, কোম্পানি, পার্টনার, স্টক, ক্যাশবক্স, ঋণ, খাতা ও অপশন; এক মোডের কিছু অন্য মোডে দেখা যায় না। ডিলার/অফিসার/বোনাস/ট্রান্সফার/মার্কেট/কোম্পানি শুধু ডিপোতে, ওয়ারেন্টি শুধু দোকানে।',
  },
  {
    icon: PackageSearch,
    title: 'প্রোডাক্ট ও স্টক',
    body: 'প্রোডাক্ট, ক্যাটাগরি ও কোম্পানি মোড অনুযায়ী আলাদা — যে মোডে যোগ করবেন শুধু সেই মোডেই দেখা যাবে, স্টকও সেই মোডেরই। অন্য মোডের জন্য সেই মোডে গিয়ে আলাদা করে যোগ করুন।',
  },
  {
    icon: ReceiptText,
    title: 'বিক্রি, ক্রয় ও বাকি',
    body: 'বিক্রি/ক্রয়ের সময় নগদ যত দেবেন বাকি তত কমবে; বিলের বেশি দিলে বাকিটা অগ্রিম হিসেবে জমবে। বাকির খাতায় প্রতিটি পার্টির মোট বাকি/অগ্রিম এক জায়গায় দেখা যায়, সেখান থেকে পরিশোধও নেওয়া যায়।',
  },
  {
    icon: Warehouse,
    mode: 'depot',
    title: 'ডিপো: মাল গ্রহণ, ডিলার, অফিসার',
    body: 'কোম্পানি থেকে মাল এলে "মাল গ্রহণ" দিয়ে স্টকে তুলুন — দায় এক জায়গাতেই বসবে। ডিলারের কাছে মাল পাঠালে ট্রান্সফার/বিক্রি থেকে ডিলারের বাকি বাড়বে। অফিসার ও তাঁর মাসিক টার্গেট ড্যাশবোর্ড/মেনুর "অফিসার ও টার্গেট" থেকে সেট করা যায়; অফিসারের অর্ডার অনুমোদন পাতায় পেন্ডিং থাকে। কোম্পানির পাওনা (কমিশন, ভাড়া, বেতন) কোম্পানি প্রোফাইলে দেখা যায়।',
  },
  {
    icon: Handshake,
    title: 'পার্টনার',
    body: 'পার্টনার মোড অনুযায়ী সম্পূর্ণ আলাদা — দোকানের পার্টনার দোকানে, ডিপোর পার্টনার ডিপোতে; মূলধন ও লাভের ভাগও শুধু চলতি মোডের হিসাব থেকে হয়।',
  },
  {
    icon: HandCoins,
    title: 'ক্যাশবক্স',
    body: 'নগদ আসা-যাওয়া ক্যাশবক্সে দেখা যায়। কোম্পানিকে পেমেন্ট ক্যাশবক্সে ধরা হয় না — সেটা কোম্পানির হিসাবে থাকে।',
  },
  {
    icon: Printer,
    title: 'প্রিন্টার ও রিসিপ্ট',
    body: 'রিসিপ্টের নাম, ঠিকানা, ফরম্যাট — সব সেটিংস প্রিন্টার পেজ থেকে বদলান; সেভ ক্লাউডে থাকে, তাই অন্য ডিভাইসেও একই সেটিংস পাবেন।',
  },
];

export default function HelpPage({ onBack, onNavigate }: Props) {
  const [openIndex, setOpenIndex] = useState<number | null>(0);
  const waText = encodeURIComponent('আসসালামু আলাইকুম, আকন্দ হিসাবপাতি অ্যাপে আমার একটি সমস্যা/প্রশ্ন আছে: ');

  return (
    <div className="h-[100dvh] bg-da-depotBg text-da-textDark font-serif flex flex-col overflow-hidden w-full relative">
      <PageHeader title="সাহায্য ও সাপোর্ট" onBack={onBack} />

      <main className="flex-1 overflow-y-auto p-3 lg:p-6 pb-10">
        <div className="grid gap-3 lg:grid-cols-2 lg:items-start max-w-7xl mx-auto w-full">
          <div className="flex flex-col gap-3">
            {GUIDES.filter(g => !g.mode || g.mode === storedAppMode()).map((guide, idx) => {
              const Icon = guide.icon;
              const open = openIndex === idx;
              return (
                <Card key={guide.title} className="p-0 overflow-hidden">
                  <button
                    onClick={() => setOpenIndex(open ? null : idx)}
                    className="w-full flex items-center gap-3 p-3.5 text-left"
                  >
                    <span className="w-9 h-9 rounded-full bg-da-depotBg text-da-depotBlue flex items-center justify-center shrink-0">
                      <Icon size={18} />
                    </span>
                    <span className="flex-1 font-bold text-sm text-da-textDark">{guide.title}</span>
                    <ChevronDown size={18} className={`text-da-textMuted transition-transform ${open ? 'rotate-180' : ''}`} />
                  </button>
                  {open && (
                    <p className="px-3.5 pb-3.5 pt-0 text-sm leading-relaxed text-da-textMuted">{guide.body}</p>
                  )}
                </Card>
              );
            })}
          </div>

          <div className="flex flex-col gap-3">
            <Card>
              <h2 className="font-bold text-base flex items-center gap-2 mb-1">
                <HelpCircle size={18} className="text-da-depotBlue" /> সরাসরি সাপোর্ট
              </h2>
              <p className="text-sm text-da-textMuted mb-3">
                সমস্যাটি লিখে পাঠান — কোন পেজে, কী করতে গিয়ে সমস্যা হলো জানালে দ্রুত সমাধান পাবেন।
              </p>
              <div className="flex flex-col gap-2">
                <a
                  href={`https://wa.me/8801752005057?text=${waText}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full bg-[#25D366] text-white py-3 rounded-xl font-bold shadow-md flex justify-center items-center gap-2 active:scale-95 transition"
                >
                  <MessageCircle size={18} /> হোয়াটসঅ্যাপে মেসেজ দিন
                </a>
                <a
                  href="mailto:mdrahmatakanda@gmail.com?subject=Akand%20HisabPati%20Support"
                  className="w-full bg-white border-2 border-da-depotBlue text-da-depotBlue py-3 rounded-xl font-bold shadow-sm flex justify-center items-center gap-2 active:scale-95 transition"
                >
                  <Mail size={18} /> ইমেইল করুন
                </a>
                {onNavigate && (
                  <button
                    onClick={() => onNavigate('printer')}
                    className="w-full bg-da-depotNavy text-white py-3 rounded-xl font-bold shadow-sm flex justify-center items-center gap-2 active:scale-95 transition"
                  >
                    <Printer size={18} /> প্রিন্টার ও রিসিপ্ট সেটিংস
                  </button>
                )}
              </div>
            </Card>
            <Card>
              <h2 className="font-bold text-sm mb-1">মনে রাখুন</h2>
              <ul className="text-sm text-da-textMuted leading-relaxed list-disc pl-5 flex flex-col gap-1">
                <li>ডেমো মোড চালু থাকলে উপরে লাল ব্যানার দেখাবে — ডেমোতে সেভ করা হিসাব আসল হিসাবে যায় না।</li>
                <li>ইন্টারনেট না থাকলে আগের তথ্য দেখানো হয়; নতুন কিছু সেভ হবে না।</li>
                <li>ভুল করে মুছে ফেললে রিসাইকেল বিন থেকে ফেরত আনা যায়।</li>
              </ul>
            </Card>
          </div>
        </div>
      </main>
    </div>
  );
}
