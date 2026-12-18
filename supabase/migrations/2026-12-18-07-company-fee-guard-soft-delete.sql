-- 2026-12-18-07 — কোম্পানি মাসিক ফি ডুপ্লিকেট গার্ড + ওয়ারেন্টি/মার্কেট/দোকান soft-delete
-- Hazrat-এর অনুমোদনের পর Supabase SQL Editor-এ একবার চালাতে হবে (এজেন্ট চালায়নি)।
-- সব "if not exists" — আবার চালালেও এরর হবে না (নিচের dedupe ছাড়া, সেটাও
-- ডুপ্লিকেট না থাকলে কিছুই মোছে না)।
--
-- ১) মাসিক ফি: একই কোম্পানির একই খাতের ফি এক মাসে একবারই বসবে।
--    অ্যাপ এখন নিশ্চিতকরণ নিয়ে বসায় ও বসানোর আগে existing চেক করে,
--    এই unique index ডাটাবেজ স্তরে শেষ গার্ড (দুই ট্যাব/ডিভাইস একসঙ্গে
--    বসাতে গেলেও দ্বিতীয়টা 23505 এররে আটকাবে, অ্যাপ সেটা "আগেই
--    বসেছে" বলে বাদ দেবে)।
--    সতর্কতা: index বসানোর আগে পুরনো ডুপ্লিকেট ফি থাকলে index তৈরি
--    ফেল করত, তাই নিচে ডুপ্লিকেট সারি (সবচেয়ে আগেরটা রেখে বাকিগুলো)
--    মোছা হয় — এতে দ্বিগুণ বসা ফির পরিমাণে পাওনা কমবে, যা-ই সঠিক হিসাব।
--    চালানোর আগে ডুপ্লিকেট আছে কিনা দেখতে চাইলে এই query চালান:
--      select company_id, category, period_key, count(*), sum(amount)
--      from public.depot_company_ledger
--      where period_key is not null
--      group by company_id, category, period_key having count(*) > 1;

alter table public.depot_company_ledger
  add column if not exists category text,
  add column if not exists payment_method text,
  add column if not exists period_key text;

delete from public.depot_company_ledger d
using (
  select id,
         row_number() over (
           partition by company_id, category, period_key
           order by created_at nulls last, ctid
         ) as rn
  from public.depot_company_ledger
  where period_key is not null
) dup
where d.id = dup.id and dup.rn > 1;

create unique index if not exists depot_company_ledger_period_unique_idx
  on public.depot_company_ledger (company_id, category, period_key)
  where period_key is not null;

-- ২) ওয়ারেন্টি/মার্কেট/দোকান soft-delete (deleted_at)।
--    এই SQL চলার আগ পর্যন্ত অ্যাপ ওই পেজগুলোতে মুছতে গেলে স্থায়ীভাবে
--    মুছে বার্তায় তা স্পষ্ট বলে দেয়; SQL চলার পর মুছা soft-delete হবে
--    (তালিকা থেকে সরে যাবে, ডাটা থাকবে)। কোম্পানি/সাপ্লায়ারের কলামও
--    নিরাপত্তার জন্য আবার নিশ্চিত করা হলো।
alter table public.warranty_records add column if not exists deleted_at timestamptz;
alter table public.markets          add column if not exists deleted_at timestamptz;
alter table public.market_shops     add column if not exists deleted_at timestamptz;
alter table public.companies        add column if not exists deleted_at timestamptz;
alter table public.suppliers        add column if not exists deleted_at timestamptz;
