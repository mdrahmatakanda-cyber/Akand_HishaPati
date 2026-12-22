import { useRef } from 'react';
import { Image as ImageIcon, FileText, Trash2, ExternalLink } from 'lucide-react';

// কোম্পানি ফর্মের তিন আপলোড: উপরে লোগো, নিচে কাগজপত্রের ছবি ও ডকুমেন্ট।
export interface CompanyUploadState {
  existingLogo: string;
  existingDocImage: string;
  existingDoc: string;
  existingExtraDocs: string[];
  logoFile: File | null;
  docImageFile: File | null;
  docFile: File | null;
  extraDocFiles: File[];
}

export const emptyCompanyUploads = (): CompanyUploadState => ({
  existingLogo: '', existingDocImage: '', existingDoc: '', existingExtraDocs: [],
  logoFile: null, docImageFile: null, docFile: null, extraDocFiles: [],
});

// documents কলামে সংরক্ষণের আকার: ['img:<url>', 'doc:<key/url>']।
// পুরনো একক এন্ট্রি (prefix ছাড়া) ডকুমেন্ট হিসেবে ধরা হয়।
export function parseCompanyDocuments(documents?: string[] | null): { docImage: string; doc: string; extraDocs: string[] } {
  let docImage = '';
  let doc = '';
  const extraDocs: string[] = [];
  (documents || []).forEach((d) => {
    const v = String(d || '');
    if (!v) return;
    if (v.startsWith('img:') && !docImage) docImage = v.slice(4);
    else if (v.startsWith('doc:') && !doc) doc = v.slice(4);
    else if (!doc && !v.startsWith('img:') && !v.startsWith('doc:')) doc = v;
    else extraDocs.push(v.startsWith('img:') || v.startsWith('doc:') ? v.slice(4) : v);
  });
  return { docImage, doc, extraDocs };
}

export function buildCompanyDocuments(docImage: string, doc: string, extraDocs: string[] = []): string[] {
  const out: string[] = [];
  if (docImage) out.push(`img:${docImage}`);
  if (doc) out.push(`doc:${doc}`);
  (extraDocs || []).forEach((d) => { if (d) out.push(`doc:${d}`); });
  return out;
}

export default function CompanyUploads({ value, onChange, onViewDoc, part = 'all' }: {
  value: CompanyUploadState;
  onChange: (v: CompanyUploadState) => void;
  onViewDoc?: (doc: string) => void;
  // 'logo' = শুধু লোগো (ফর্মের সবার উপরে), 'docs' = শুধু কাগজপত্র (সবার নিচে)
  part?: 'all' | 'logo' | 'docs';
}) {
  const logoRef = useRef<HTMLInputElement>(null);
  const docImageRef = useRef<HTMLInputElement>(null);
  const docRef = useRef<HTMLInputElement>(null);
  const extraRef = useRef<HTMLInputElement>(null);
  const logoPreview = value.logoFile ? URL.createObjectURL(value.logoFile) : value.existingLogo;
  const docImagePreview = value.docImageFile ? URL.createObjectURL(value.docImageFile) : value.existingDocImage;

  const box = 'border border-dashed border-da-cardBorder rounded-xl p-3 flex flex-col items-center gap-1 text-da-textMuted bg-white w-full';
  const removeBtn = 'flex items-center gap-1 text-[11px] font-bold text-da-red bg-red-50 px-2 py-1 rounded-md';

  return (
    <div className="flex flex-col gap-3">
      {/* উপরে: লোগো */}
      {part !== 'docs' && (
      <div>
        <label className="text-[11px] font-bold text-da-textMuted mb-1 block">কোম্পানির লোগো</label>
        <button type="button" onClick={() => logoRef.current?.click()} className={box}>
          {logoPreview
            ? <img src={logoPreview} alt="কোম্পানির লোগো" className="w-20 h-20 object-cover rounded-xl border border-da-cardBorder" />
            : <ImageIcon size={28} />}
          <span className="text-[11px] font-bold truncate w-full text-center">
            {value.logoFile ? value.logoFile.name : value.existingLogo ? 'লোগো বদলান' : 'লোগো আপলোড করুন'}
          </span>
        </button>
        <input type="file" ref={logoRef} accept="image/*" className="hidden"
          onChange={(e) => onChange({ ...value, logoFile: e.target.files?.[0] || null })} />
        {(value.logoFile || value.existingLogo) && (
          <button type="button" className={`${removeBtn} mt-1`}
            onClick={() => onChange({ ...value, logoFile: null, existingLogo: '' })}>
            <Trash2 size={12} /> লোগো মুছুন
          </button>
        )}
      </div>
      )}

      {/* নিচে: কাগজপত্র — ছবি ও ডকুমেন্ট */}
      {part !== 'logo' && (
      <div>
        <label className="text-[11px] font-bold text-da-textMuted mb-1 block">কাগজপত্র</label>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <button type="button" onClick={() => docImageRef.current?.click()} className={box}>
              {docImagePreview
                ? <img src={docImagePreview} alt="কাগজপত্রের ছবি" className="w-full h-20 object-cover rounded-lg border border-da-cardBorder" />
                : <ImageIcon size={24} className={value.docImageFile ? 'text-da-green' : ''} />}
              <span className="text-[11px] font-bold truncate w-full text-center">
                {value.docImageFile ? value.docImageFile.name : value.existingDocImage ? 'ছবি বদলান' : 'ছবি আপলোড'}
              </span>
            </button>
            <input type="file" ref={docImageRef} accept="image/*" className="hidden"
              onChange={(e) => onChange({ ...value, docImageFile: e.target.files?.[0] || null })} />
            {(value.docImageFile || value.existingDocImage) && (
              <button type="button" className={`${removeBtn} mt-1`}
                onClick={() => onChange({ ...value, docImageFile: null, existingDocImage: '' })}>
                <Trash2 size={12} /> ছবি মুছুন
              </button>
            )}
          </div>
          <div>
            <button type="button" onClick={() => docRef.current?.click()} className={box}>
              <FileText size={24} className={value.docFile || value.existingDoc ? 'text-da-green' : ''} />
              <span className="text-[11px] font-bold truncate w-full text-center">
                {value.docFile ? value.docFile.name : value.existingDoc ? 'ডকুমেন্ট বদলান' : 'ডকুমেন্ট আপলোড (PDF)'}
              </span>
            </button>
            <input type="file" ref={docRef} accept=".pdf,application/pdf" className="hidden"
              onChange={(e) => onChange({ ...value, docFile: e.target.files?.[0] || null })} />
            <div className="flex gap-1 mt-1">
              {value.existingDoc && !value.docFile && onViewDoc && (
                <button type="button" className="flex items-center gap-1 text-[11px] font-bold text-da-depotBlue bg-da-depotBlue/10 px-2 py-1 rounded-md"
                  onClick={() => onViewDoc(value.existingDoc)}>
                  <ExternalLink size={12} /> দেখুন
                </button>
              )}
              {(value.docFile || value.existingDoc) && (
                <button type="button" className={removeBtn}
                  onClick={() => onChange({ ...value, docFile: null, existingDoc: '' })}>
                  <Trash2 size={12} /> ডকুমেন্ট মুছুন
                </button>
              )}
            </div>
          </div>
        </div>
        {/* একাধিক অতিরিক্ত কাগজপত্র (ছবি/PDF) */}
        <button type="button" onClick={() => extraRef.current?.click()}
          className="mt-2 w-full border border-dashed border-da-cardBorder rounded-xl p-2.5 text-[11px] font-bold text-da-textMuted bg-white">
          আরও কাগজপত্র যোগ করুন (ছবি/PDF, একাধিক)
        </button>
        <input type="file" ref={extraRef} accept="image/*,.pdf,application/pdf" multiple className="hidden"
          onChange={(e) => {
            const picked = Array.from(e.target.files || []);
            if (picked.length) onChange({ ...value, extraDocFiles: [...(value.extraDocFiles || []), ...picked] });
            e.target.value = '';
          }} />
        {((value.existingExtraDocs || []).length > 0 || (value.extraDocFiles || []).length > 0) && (
          <div className="mt-2 flex flex-col gap-1">
            {(value.existingExtraDocs || []).map((d, i) => (
              <div key={`old-${i}`} className="flex items-center justify-between gap-2 text-[11px] font-bold text-gray-700 bg-gray-50 rounded-lg px-2 py-1.5">
                <span className="truncate">আগের কাগজ {i + 1}</span>
                <span className="flex gap-1 shrink-0">
                  {onViewDoc && <button type="button" className="text-da-depotBlue" onClick={() => onViewDoc(d)}>দেখুন</button>}
                  <button type="button" className="text-da-red" onClick={() => onChange({ ...value, existingExtraDocs: value.existingExtraDocs.filter((_, j) => j !== i) })}>বাদ</button>
                </span>
              </div>
            ))}
            {(value.extraDocFiles || []).map((f, i) => (
              <div key={`new-${i}`} className="flex items-center justify-between gap-2 text-[11px] font-bold text-gray-700 bg-gray-50 rounded-lg px-2 py-1.5">
                <span className="truncate">{f.name}</span>
                <button type="button" className="text-da-red shrink-0" onClick={() => onChange({ ...value, extraDocFiles: value.extraDocFiles.filter((_, j) => j !== i) })}>বাদ</button>
              </div>
            ))}
          </div>
        )}
      </div>
      )}
    </div>
  );
}
