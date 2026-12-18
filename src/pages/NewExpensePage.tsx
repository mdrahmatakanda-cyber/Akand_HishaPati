import { useState, useEffect } from 'react';
import { Calendar, Image as ImageIcon, CheckCircle, Loader2 } from 'lucide-react';
import { useAppContext } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { showAppToast } from '../components/PremiumToast';
import { toMoney } from '../lib/utils';
import { demoRecordExpense } from '../lib/demoData';
import { PageHeader } from '../components/ui';

interface Props {
  onBack: () => void;
}

export default function NewExpensePage({ onBack }: Props) {
  const { isDemoMode } = useAppContext();
  const { activeBusiness } = useAuth();
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [employee, setEmployee] = useState('');
  const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
  const [employees, setEmployees] = useState<any[]>([]);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (isDemoMode) return;
    if (!activeBusiness?.id) return;
    (async () => {
      try {
        const { data } = await supabase.from('employees').select('*').eq('business_id', activeBusiness.id).is('deleted_at', null);
        if (data) setEmployees(data);
      } catch (err) {
        console.error('Employee fetch error:', err);
      }
    })();
  }, [isDemoMode, activeBusiness?.id]);

  const handleSave = async () => {
    // Step 2 — MONEY: খরচের অঙ্ক পূর্ণ টাকায় গোল করা হয়।
    const amountNum = toMoney(amount);
    if (!reason.trim()) { showAppToast('খরচের কারণ লিখুন', 'error'); return; }
    if (!amount || amountNum <= 0) { showAppToast('সঠিক পরিমাণ লিখুন', 'error'); return; }

    if (isDemoMode) {
      // ডেমো store: খরচের খাতা, ক্যাশবক্স, ড্যাশবোর্ড ও রিপোর্টে প্রতিফলিত হয়।
      // কোন ক্যাশবক্সে যাবে তা বর্তমান UI মোড অনুযায়ী (App-এর appMode)।
      let isDepotMode = false;
      try { isDepotMode = localStorage.getItem('appMode') === 'depot'; } catch { /* ignore */ }
      demoRecordExpense({
        isDepot: isDepotMode,
        reason: reason.trim(),
        amount: amountNum,
        date,
        employeeName: employee === '1' ? 'রহিম' : employee === '2' ? 'করিম' : '',
      });
      showAppToast('খরচ সেভ হয়েছে! (ডেমো)', 'success');
      onBack();
      return;
    }

    if (!activeBusiness?.id) { showAppToast('ব্যবসা নির্বাচিত হয়নি', 'error'); return; }

    setIsSaving(true);
    try {
      const { error } = await supabase.from('expenses').insert([{
        business_id: activeBusiness.id,
        is_depot: activeBusiness.type === 'depot',
        expense_type: reason.trim(),
        reason: reason.trim(),
        amount: amountNum,
        note: '',
        date
      }]);
      if (error) throw error;
      showAppToast('খরচ সেভ হয়েছে!', 'success');
      onBack();
    } catch (error: any) {
      showAppToast('সমস্যা: ' + error.message, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="h-[100dvh] bg-da-depotBg text-da-textDark font-serif flex flex-col overflow-hidden w-full">
      <PageHeader title="নতুন খরচ" onBack={onBack} />

      <main className="flex-1 overflow-y-auto p-3 flex flex-col gap-3 pb-6">
        <div>
          <label className="text-xs font-bold text-gray-600 mb-1 block">কর্মচারী</label>
          <select value={employee} onChange={e => setEmployee(e.target.value)} className="w-full bg-white border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue">
            <option value="">--সিলেক্ট--</option>
            {isDemoMode ? (
              <>
                <option value="1">রহিম</option>
                <option value="2">করিম</option>
              </>
            ) : (
              employees.map(e => <option key={e.id} value={e.id}>{e.name}</option>)
            )}
          </select>
        </div>

        <div>
          <label className="text-xs font-bold text-gray-600 mb-1 block">খরচের পরিমাণ (টাকা) <span className="text-red-500">*</span></label>
          <input type="number" value={amount} onChange={e => setAmount(e.target.value)} placeholder="0" className="w-full bg-white border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" />
        </div>

        <div>
          <label className="text-xs font-bold text-gray-600 mb-1 block">খরচের কারণ <span className="text-red-500">*</span></label>
          <input type="text" value={reason} onChange={e => setReason(e.target.value)} placeholder="খরচের কারণ" className="w-full bg-white border border-gray-300 rounded-lg p-2.5 text-sm outline-none focus:border-da-depotBlue" />
        </div>

        <div className="flex gap-2">
          <button className="flex-1 bg-white border border-gray-300 rounded-lg p-2.5 flex items-center justify-center gap-2 text-sm font-bold text-gray-700 shadow-sm">
            <ImageIcon size={18} /> <span className="text-da-depotBlue font-black text-lg">+</span>
          </button>
          <div className="flex-1 bg-white border border-da-depotBlue rounded-lg p-2.5 flex items-center justify-center gap-2 text-sm font-bold text-gray-700 shadow-sm">
            <Calendar size={18} /> <input type="date" value={date} onChange={e => setDate(e.target.value)} className="outline-none bg-transparent w-full" />
          </div>
        </div>

        <button onClick={handleSave} disabled={isSaving} className="w-full bg-da-depotBlue text-white py-3 rounded-xl font-bold shadow-md flex justify-center items-center gap-2 mt-4 active:scale-95 transition disabled:opacity-60">
          {isSaving ? <Loader2 size={18} className="animate-spin" /> : <>সেভ করুন <CheckCircle size={18}/></>}
        </button>
      </main>
    </div>
  );
}
