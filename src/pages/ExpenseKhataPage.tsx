import { useState, useEffect, } from 'react';
import { FileText, Plus, Loader2, X, Clock, Banknote, Trash2, ChevronRight } from 'lucide-react';
import { toBangla, toMoney, formatDate } from '../lib/utils';
import { useAppContext } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { demoExpenses, demoRecordExpense } from '../lib/demoData';
import { showAppToast } from '../components/PremiumToast';
import { PageHeader } from '../components/ui';

interface Props {
  onBack: () => void;
  onNavigate: (screen: string) => void;
}

export default function ExpenseKhataPage({ onBack, onNavigate }: Props) {
  const { isDemoMode, demoVersion } = useAppContext();
  const { activeBusiness } = useAuth();
  
  const [expenses, setExpenses] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  // খরচের এডিট নেই — কার্ডে চাপ দিলে বিস্তারিত মোডাল, ডিলিট ভিতরে।
  const [selectedExpense, setSelectedExpense] = useState<any | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [newExpenseForm, setNewExpenseForm] = useState({ reason: '', amount: '', note: '', date: new Date().toISOString().split('T')[0] });

  const fetchExpenses = async () => {
    setIsLoading(true);
    try {
      if (isDemoMode) {
        // ডেমো store-এর খরচ (কপি, তারিখ অনুযায়ী সাজানো) — নতুন
        // ডেমো খরচ সঙ্গে সঙ্গে ওঠে (demoVersion dep)।
        setExpenses([...demoExpenses].sort((a: any, b: any) => b.rawDate - a.rawDate));
      } else {
        if (!activeBusiness?.id) throw new Error('ব্যবসা লোড হয়নি — খরচ সেভ করা যাবে না।');
        const { data, error } = await supabase
          .from('expenses')
          .select('*')
          .eq('business_id', activeBusiness.id)
          .or('is_depot.is.null,is_depot.eq.false')
          .is('deleted_at', null)
          .order('date', { ascending: false });

        if (error) throw error;
        
        if (data) {
          setExpenses(data.map((e: any) => {
            const d = new Date(e.date);
            return {
              id: e.id,
              reason: e.reason || e.expense_type || 'খরচ',
              amount: Number(e.amount),
              note: e.note || '',
              date: formatDate(d),
              rawDate: d.getTime()
            };
          }));
        }
      }
    } catch (error) {
      console.error("Expense fetch error:", error);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchExpenses();
  }, [isDemoMode, demoVersion, activeBusiness?.id]);

  const totalExpense = expenses.reduce((acc, curr) => acc + Number(curr.amount), 0);
  const recentExpenses = expenses.slice(0, 3);

  const handleAddExpense = async () => {
    if (!newExpenseForm.reason || !newExpenseForm.amount) return showAppToast('খরচের কারণ এবং পরিমাণ আবশ্যক', 'error');
    
    setIsSaving(true);
    try {
      // Step 2 — MONEY: খরচের অঙ্ক পূর্ণ টাকায় গোল করা হয়; ০/ঋণাত্মক চলে না।
      const amountNum = toMoney(newExpenseForm.amount);
      if (amountNum <= 0) { setIsSaving(false); return showAppToast('টাকার পরিমাণ ০-এর বেশি হতে হবে', 'error'); }
      if (isDemoMode) {
        // store-এ লেখা হয় — ক্যাশবক্স/ড্যাশবোর্ডেও প্রতিফলিত হয়।
        demoRecordExpense({
          isDepot: false, reason: newExpenseForm.reason, amount: amountNum,
          date: newExpenseForm.date, note: newExpenseForm.note,
        });
        setExpenses([...demoExpenses].sort((a: any, b: any) => b.rawDate - a.rawDate));
      } else {
        if (!activeBusiness?.id) return;
        const { error } = await supabase.from('expenses').insert([{
          business_id: activeBusiness.id,
          is_depot: false,
          expense_type: newExpenseForm.reason,
          reason: newExpenseForm.reason,
          amount: amountNum,
          note: newExpenseForm.note,
          date: newExpenseForm.date
        }]);
        if (error) throw error;
        fetchExpenses();
      }
      setIsAddModalOpen(false);
      setNewExpenseForm({ reason: '', amount: '', note: '', date: new Date().toISOString().split('T')[0] });
    } catch (error: any) {
      showAppToast("সমস্যা: " + error.message, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  // ডিলিট (safe delete → রিসাইকেল বিন) — বিস্তারিত মোডালের ভিতর থেকে।
  const handleDeleteExpense = async (item: any) => {
    if (!window.confirm('এই খরচ রিসাইকেল বিনে যাবে — সেখান থেকে ফেরানো যাবে। ডিলিট করবেন?')) return;
    try {
      if (isDemoMode) { const i = demoExpenses.findIndex((e: any) => String(e.id) === String(item.id)); if (i >= 0) demoExpenses.splice(i, 1); }
      else { const { error } = await supabase.from('expenses').update({ deleted_at: new Date().toISOString() }).eq('id', item.id).is('deleted_at', null); if (error) throw error; }
      showAppToast('খরচ রিসাইকেল বিনে সরানো হয়েছে', 'success');
      setSelectedExpense(null);
      fetchExpenses();
    } catch (e: any) { showAppToast('ডিলিট হয়নি: ' + e.message, 'error'); }
  };

  return (
    <div className="h-[100dvh] bg-da-depotBg text-da-textDark font-serif flex flex-col overflow-hidden w-full">
      <PageHeader title="খরচের খাতা" onBack={onBack} onHelp={() => onNavigate('help')} right={<button onClick={() => window.print()} className="p-1.5 bg-white/10 rounded-lg hover:bg-white/20 transition"><FileText size={18} /></button>} />

      <main className="flex-1 overflow-y-auto p-2.5 flex flex-col gap-3 pb-24">
        
        {/* Summary Card */}
        <div className="bg-gradient-to-br from-da-depotNavy to-da-depotBlue border border-da-cardBorder rounded-2xl p-5 shadow-lg flex flex-col items-center justify-center text-white relative overflow-hidden">
          <div className="absolute -top-10 -right-10 w-32 h-32 bg-white/10 rounded-full blur-2xl"></div>
          <span className="text-sm font-bold text-white/75 mb-1">এখন পর্যন্ত সর্বমোট খরচ</span>
          {isLoading ? (
            <Loader2 className="animate-spin text-white mt-1" size={32}/>
          ) : (
            <span className="font-black text-4xl">{toBangla(totalExpense)} ৳</span>
          )}
          <button onClick={() => onNavigate('expense_history')} className="mt-4 flex items-center gap-1 bg-white/20 hover:bg-white/30 text-white px-4 py-1.5 rounded-full text-xs font-bold transition">
            <Clock size={14}/> সম্পূর্ণ ব্যয়ের তালিকা দেখুন
          </button>
        </div>

        {/* Recent Expenses Preview */}
        <div className="flex justify-between items-center px-1 mt-2">
          <h2 className="font-bold text-sm text-gray-700">সাম্প্রতিক খরচসমূহ</h2>
        </div>

        {isLoading ? (
          <div className="flex justify-center items-center mt-5"><Loader2 className="animate-spin text-da-depotBlue" size={24}/></div>
        ) : recentExpenses.length > 0 ? (
          <div className="flex flex-col gap-2 lg:grid lg:grid-cols-2 xl:grid-cols-3 lg:items-start">
            {recentExpenses.map((item) => (
              <div key={item.id} onClick={() => setSelectedExpense(item)} className="bg-white rounded-xl p-3 border border-gray-200 shadow-sm flex justify-between items-center cursor-pointer active:scale-[0.98] transition">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-red-50 rounded-full flex items-center justify-center text-red-500 shrink-0">
                    <Banknote size={20} />
                  </div>
                  <div>
                    <h3 className="font-bold text-sm text-gray-800">{item.reason}</h3>
                    <p className="text-[11px] text-gray-500 mt-0.5">{item.date}</p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <p className="font-black text-red-500">{toBangla(item.amount)} ৳</p>
                  <ChevronRight size={16} className="text-gray-400" />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-gray-400 mt-5">
            <FileText size={48} className="mb-2 opacity-50" />
            <p className="text-sm font-bold">কোনো খরচের তথ্য পাওয়া যায়নি</p>
          </div>
        )}
      </main>

      <div className="fixed bottom-0 left-0 w-full bg-white border-t border-gray-200 p-2.5 z-50">
        <button onClick={() => setIsAddModalOpen(true)} className="w-full bg-da-depotBlue text-white py-3 rounded-xl font-bold shadow-md flex justify-center items-center gap-2 active:scale-95 transition">
          <Plus size={18}/> নতুন খরচ যোগ করুন
        </button>
      </div>

      {/* খরচের বিস্তারিত — ডিলিট এই মোডালের ভিতরে */}
      {selectedExpense && (
        <div className="fixed inset-0 bg-black/50 z-[100] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-2xl w-full max-w-sm overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="bg-da-depotBlue p-3 flex justify-between items-center text-white">
              <h2 className="font-bold text-sm flex items-center gap-2"><Banknote size={16} /> খরচের বিস্তারিত</h2>
              <button onClick={() => setSelectedExpense(null)} className="p-1 bg-white/20 rounded-full"><X size={16} /></button>
            </div>
            <div className="p-4 flex flex-col gap-3">
              <div className="text-center p-3 rounded-2xl bg-red-50 border border-red-100">
                <p className="font-bold text-sm text-gray-800">{selectedExpense.reason}</p>
                <p className="text-2xl font-black text-red-500 mt-1">{toBangla(selectedExpense.amount)} ৳</p>
              </div>
              <div className="bg-white rounded-xl border border-gray-200 p-3 space-y-2 text-xs">
                <div className="flex justify-between gap-2 border-b pb-1.5">
                  <span className="text-gray-500 font-bold shrink-0">তারিখ:</span>
                  <span className="font-bold text-gray-800 text-right">{selectedExpense.date}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-gray-500 font-bold shrink-0">নোট:</span>
                  <span className="font-bold text-gray-800 text-right">{selectedExpense.note || 'কোনো নোট নেই'}</span>
                </div>
              </div>
            </div>
            <div className="p-3 border-t bg-gray-50 flex gap-2">
              <button onClick={() => handleDeleteExpense(selectedExpense)} className="bg-red-50 text-red-600 border border-red-200 px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1 active:scale-95 transition">
                <Trash2 size={14} /> ডিলিট
              </button>
              <button onClick={() => setSelectedExpense(null)} className="flex-1 bg-gray-800 text-white py-2 rounded-xl text-xs font-bold active:scale-95 transition">বন্ধ করুন</button>
            </div>
          </div>
        </div>
      )}

      {/* Add Expense Modal */}
      {isAddModalOpen && (
        <div className="fixed inset-0 bg-black/60 z-[100] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-2xl w-full max-w-sm overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="bg-da-depotBlue p-3 flex justify-between items-center text-white">
              <h2 className="font-bold text-sm flex items-center gap-2"><Plus size={16}/> নতুন খরচ যোগ করুন</h2>
              <button onClick={() => setIsAddModalOpen(false)} className="p-1 bg-white/20 rounded-full"><X size={16}/></button>
            </div>
            <div className="p-4 flex flex-col gap-3">
              <div>
                <label className="text-xs font-bold text-gray-600 mb-1 block">খরচের কারণ <span className="text-red-500">*</span></label>
                <input type="text" value={newExpenseForm.reason} onChange={e => setNewExpenseForm({...newExpenseForm, reason: e.target.value})} className="w-full border border-gray-300 rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" placeholder="যেমন: বিদ্যুৎ বিল" />
              </div>
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                <div>
                  <label className="text-xs font-bold text-gray-600 mb-1 block">টাকার পরিমাণ <span className="text-red-500">*</span></label>
                  <input type="number" value={newExpenseForm.amount} onChange={e => setNewExpenseForm({...newExpenseForm, amount: e.target.value})} className="w-full border border-gray-300 rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" placeholder="৳ 0" />
                </div>
                <div>
                  <label className="text-xs font-bold text-gray-600 mb-1 block">তারিখ</label>
                  <input type="date" lang="bn-BD" value={newExpenseForm.date} onChange={e => setNewExpenseForm({...newExpenseForm, date: e.target.value})} className="w-full border border-gray-300 rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" />
                </div>
              </div>
              <div>
                <label className="text-xs font-bold text-gray-600 mb-1 block">নোট (ঐচ্ছিক)</label>
                <input type="text" value={newExpenseForm.note} onChange={e => setNewExpenseForm({...newExpenseForm, note: e.target.value})} className="w-full border border-gray-300 rounded-lg p-2 text-sm outline-none focus:border-da-depotBlue" placeholder="বিস্তারিত লিখুন..." />
              </div>
            </div>
            <div className="p-3 border-t bg-gray-50 flex gap-2">
              <button onClick={() => setIsAddModalOpen(false)} className="flex-1 bg-white border border-gray-300 text-gray-700 py-2 rounded-xl font-bold">বাতিল</button>
              <button onClick={handleAddExpense} disabled={isSaving} className="flex-1 bg-da-depotBlue text-white py-2 rounded-xl font-bold shadow-md flex justify-center items-center">{isSaving ? <Loader2 size={16} className="animate-spin"/> : 'সেভ করুন'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}