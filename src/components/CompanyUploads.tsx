import { useRef } from 'react';
import { Image as ImageIcon, FileText, Trash2, ExternalLink } from 'lucide-react';

// কোম্পানি ফর্মের তিন আপলোড: উপরে লোগো, নিচে কাগজপত্রের ছবি ও ডকুমেন্ট।
export interface CompanyUploadState {
  existingLogo: string;
  existingDocImage: string;
  existingDoc: string;
  logoFile: File | null;
  docImageFile: File | null;
  docFile: File | null;
}

export const emptyCompanyUploads = (): CompanyUploadState => ({
  existingLogo: '', existingDocImage: '', existingDoc: '',
  logoFile: null, docImageFile: null, docFile: null,
});

// documents কলামে সংরক্ষণের আকার: ['img:<url>', 'doc:<key/url>']।
// পুরনো একক এন্ট্রি (prefix ছাড়া) ডকুমেন্ট হিসেবে ধরা হয়।
export function parseCompanyDocuments(documents?: string[] | null): { docImage: string; doc: string } {
  let docImage = '';
  let doc = '';
  (documents || []).forEach((d) => {
    const v = String(d || '');
    if (v.startsWith('img:')) docImage = v.slice(4);
    else if (v.startsWith('doc:')) doc = v.slice(4);
    else if (v && !doc) doc = v;
  });
  return { docImage, doc };
}

export function buildCompanyDocuments(docImage: string, doc: string): string[] {
  const out: string[] = [];
  if (docImage) out.push(`img:${docImage}`);
  if (doc) out.push(`doc:${doc}`);
  return out;
}

export default function CompanyUploads({ value, onChange, onViewDoc }: {
  value: CompanyUploadState;
  onChange: (v: CompanyUploadState) => void;
  onViewDoc?: (doc: string) => void;
}) {
  const logoRef = useRef<HTMLInputElement>(null);
  const docImageRef = useRef<HTMLInputElement>(null);
  const docRef = useRef<HTMLInputElement>(null);
  const logoPreview = value.logoFile ? URL.createObjectURL(value.logoFile) : value.existingLogo;
  const docImagePreview = value.docImageFile ? URL.createObjectURL(value.docImageFile) : value.existingDocImage;

  const box = 'border border-dashed border-da-cardBorder rounded-xl p-3 flex flex-col items-center gap-1 text-da-textMuted bg-white w-full';
  const removeBtn = 'flex items-center gap-1 text-[11px] font-bold text-da-red bg-red-50 px-2 py-1 rounded-md';

  return (
    <div className="flex flex-col gap-3">
      {/* উপরে: লোগো */}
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

      {/* নিচে: কাগজপত্র — ছবি ও ডকুমেন্ট */}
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
      </div>
    </div>
  );
}
