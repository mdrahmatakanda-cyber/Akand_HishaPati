// src/lib/nidScan.ts — এনআইডি কার্ডের ছবি থেকে তথ্য পড়া (2026-12-22)।
//
// ব্যবস্থা: tesseract.js ব্রাউজারেই চলে, শুধু স্ক্যান চাপলেই CDN থেকে
// lazy-load হয় (অ্যাপের বান্ডলে ভারী কিছু যোগ হয়নি)। বাংলা+ইংরেজি
// দুই ভাষাই পড়ার চেষ্টা করে। ইন্টারনেট লাগবে (লাইব্রেরি ও ভাষার ফাইল
// নামাতে) — না থাকলে স্পষ্ট বার্তা যাবে, ভান করা হবে না।
//
// সীমা (সৎভাবে): ছবি ঝাপসা/বাঁকা/আলো কম হলে ভুল পড়তে পারে, বিশেষ
// করে বাংলা নাম ও ঠিকানা। তাই পড়া তথ্য শুধু ফর্মের ঘরে বসে — সেভের
// আগে দেখে ঠিক করে নেওয়ার সুযোগ থাকে, নিজে থেকে সেভ হয় না।

export interface NidScanResult {
  name?: string;
  nameEn?: string;
  nid?: string;
  dateOfBirth?: string;
  fatherName?: string;
  address?: string;
  rawText: string;
}

const BN_DIGITS = '০১২৩৪৫৬৭৮৯';
export function bnDigitsToEn(text: string): string {
  return String(text || '').replace(/[০-৯]/g, d => String(BN_DIGITS.indexOf(d)));
}

declare global {
  interface Window { Tesseract?: any }
}

let tesseractPromise: Promise<any> | null = null;

function loadTesseract(): Promise<any> {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  if (!tesseractPromise) {
    tesseractPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
      script.async = true;
      script.onload = () => {
        if (window.Tesseract) resolve(window.Tesseract);
        else reject(new Error('স্ক্যানের লাইব্রেরি লোড হয়নি'));
      };
      script.onerror = () => {
        tesseractPromise = null;
        reject(new Error('স্ক্যানের লাইব্রেরি নামানো যায়নি — ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন, অথবা তথ্য হাতে লিখুন।'));
      };
      document.head.appendChild(script);
    });
  }
  return tesseractPromise;
}

/** কার্ডের ছবি পড়ে নাম/এনআইডি/জন্মতারিখ/ঠিকানা বের করার চেষ্টা। */
export async function scanNidCard(
  file: File,
  onProgress?: (percent: number) => void,
): Promise<NidScanResult> {
  const Tesseract = await loadTesseract();
  let result: any;
  try {
    result = await Tesseract.recognize(file, 'ben+eng', {
      logger: (m: any) => {
        if (m?.status === 'recognizing text' && typeof m.progress === 'number') {
          onProgress?.(Math.round(m.progress * 100));
        }
      },
    });
  } catch (e: any) {
    throw new Error('ছবি পড়া যায়নি — পরিষ্কার, সোজা ও আলোতে তোলা ছবি দিন, অথবা তথ্য হাতে লিখুন।'
      + (e?.message ? ` (${e.message})` : ''));
  }
  const rawText = String(result?.data?.text || '');
  return { ...parseNidText(rawText), rawText };
}

export function parseNidText(rawText: string): Omit<NidScanResult, 'rawText'> {
  const text = String(rawText || '');
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const enDigits = bnDigitsToEn(text);

  // এনআইডি নম্বর: ১০, ১৩ বা ১৭ অঙ্কের ধারাবাহিক সংখ্যা (মাঝে স্পেস/ড্যাশ থাকতে পারে)।
  let nid = '';
  const nidCandidates = enDigits.match(/\d[\d\s-]{8,24}\d/g) || [];
  for (const candidate of nidCandidates) {
    const digits = candidate.replace(/\D/g, '');
    if ([10, 13, 17].includes(digits.length)) { nid = digits; break; }
  }
  if (!nid) {
    // জন্মসালসহ পুরনো ১৭ অঙ্কের নম্বর ভেঙে পড়লে সবচেয়ে লম্বা সংখ্যাটা নেওয়া হয়।
    const all = enDigits.match(/\d{9,17}/g) || [];
    nid = all.sort((a, b) => b.length - a.length)[0] || '';
  }

  // জন্মতারিখ: dd/mm/yyyy বা 01 Jan 1990 জাতীয়।
  const dobMatch = enDigits.match(/\b(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})\b/);
  let dateOfBirth = dobMatch
    ? `${dobMatch[3]}-${dobMatch[2].padStart(2, '0')}-${dobMatch[1].padStart(2, '0')}`
    : '';
  if (!dateOfBirth) {
    const months: Record<string, string> = {
      jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
      jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
    };
    const m = enDigits.match(/\b(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(\d{4})\b/i);
    if (m) dateOfBirth = `${m[3]}-${months[m[2].slice(0, 3).toLowerCase()]}-${m[1].padStart(2, '0')}`;
  }

  // নাম: 'নাম'/'Name' লেখা লাইনের পরের অংশ বা পরের লাইন।
  let name = '';
  let nameEn = '';
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const bnName = line.match(/নাম\s*[:ঃ]?\s*(.+)$/);
    if (bnName && /[\u0980-\u09FF]/.test(bnName[1]) && bnName[1].trim().length >= 3) {
      name = bnName[1].trim();
      break;
    }
    if (/^নাম\s*[:ঃ]?$/.test(line) && lines[i + 1]) { name = lines[i + 1].trim(); break; }
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const enName = line.match(/name\s*[:.]?\s*([A-Za-z][A-Za-z .'-]{2,})$/i);
    if (enName) { nameEn = enName[1].trim(); break; }
  }
  if (!nameEn) {
    // কার্ডে ইংরেজি নাম সাধারণত বড় হাতের অক্ষরে থাকে।
    const upper = lines.find(l => /^[A-Z][A-Z .'-]{4,}$/.test(l)
      && !/BANGLADESH|NATIONAL|IDENTITY|CARD|REPUBLIC|PEOPLE|GOVERNMENT/.test(l));
    if (upper) nameEn = upper.trim();
  }
  if (!name && nameEn) name = nameEn;

  // ঠিকানা: 'ঠিকানা'/'Address' থেকে পরের কয়েক লাইন (অন্য শিরোনাম এলে থামে)।
  let address = '';
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/(?:ঠিকানা|address)\s*[:ঃ.]?\s*(.*)$/i);
    if (m) {
      const parts: string[] = [];
      if (m[1].trim()) parts.push(m[1].trim());
      for (let j = i + 1; j < Math.min(lines.length, i + 4); j++) {
        if (/নাম|name|পিতা|মাতা|father|mother|জন্ম|date|nid|এনআইডি/i.test(lines[j])) break;
        parts.push(lines[j]);
      }
      address = parts.join(', ').replace(/\s+/g, ' ').trim();
      break;
    }
  }

  // পিতার নাম: 'পিতা'/'Father' লেখা লাইন থেকে।
  let fatherName = '';
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/(?:পিতা|father)\s*[:ঃ.]?\s*(.+)$/i);
    if (m && m[1].trim().length >= 3) { fatherName = m[1].trim(); break; }
    if (/^(?:পিতা|father)\s*[:ঃ.]?$/i.test(lines[i]) && lines[i + 1]) { fatherName = lines[i + 1].trim(); break; }
  }

  return {
    name: name || undefined,
    nameEn: nameEn || undefined,
    nid: nid || undefined,
    dateOfBirth: dateOfBirth || undefined,
    fatherName: fatherName || undefined,
    address: address || undefined,
  };
}
