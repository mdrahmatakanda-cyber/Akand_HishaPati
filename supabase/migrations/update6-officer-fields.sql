-- আপডেট ৬ (অফিসার): employees টেবিলে পদবী, Gmail ও এনআইডি কলাম।
-- খসড়া — হযরতের অনুমোদন ছাড়া চালানো হয়নি। Supabase SQL Editor-এ চালাতে হবে।
-- সব কলাম nullable text; বিদ্যমান ডাটা/কলাম (van_stock_value, cash_in_hand সহ) অপরিবর্তিত থাকে।

alter table public.employees
  add column if not exists designation text,
  add column if not exists email text,
  add column if not exists nid text;
