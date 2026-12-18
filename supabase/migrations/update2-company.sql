-- আপডেট ২ (কোম্পানি) — পণ্যের ওজন, মাসিক নির্ধারিত ফি ও কোম্পানি লেজারের
-- খাত (category) / পেমেন্ট মাধ্যম / মাসের period_key।
-- খসড়া: Hazrat-এর অনুমোদনের পর Supabase SQL Editor-এ একবার চালাতে হবে।
-- সব কলাম "if not exists" — আবার চালালেও এরর হবে না।
-- এই মাইগ্রেশন না চলা পর্যন্ত রিয়েল মোডে সংশ্লিষ্ট সেভ (ওজনসহ পণ্য,
-- মাসিক ফিসহ কোম্পানি, categoryসহ লেজার এন্ট্রি, মাসিক ফি auto-post)
-- অ্যাপ স্পষ্ট এরর দেখিয়ে আটকাবে — ঘর নীরবে বাদ দেওয়া হয় না।

-- পণ্যের প্রতি এককে ওজন (কেজি) — টন কমিশন = মোট ওজন(কেজি)/১০০০ × রেট।
alter table public.products
  add column if not exists weight_kg numeric;

-- কোম্পানির মাসিক নির্ধারিত ফি (ব্যবহারকারী প্রোফাইল/ফর্মে সেট করেন;
-- ডিপো ভাড়া = বিদ্যমান default_warehouse_rent, ম্যানেজার বেতন =
-- বিদ্যমান default_manager_salary — নতুন কলাম নয়)।
alter table public.companies
  add column if not exists monthly_fixed_commission numeric default 0,
  add column if not exists monthly_rent numeric default 0,
  add column if not exists monthly_loading_fee numeric default 0;

-- কোম্পানি লেজারের খাত: ton_commission / fixed_commission / rent /
-- depot_rent / loading / manager_salary / damage_return / direct_delivery /
-- goods_receipt / payment (legacy commission সরাসরি ton_commission হিসাবে
-- পড়া হয়)। payment_method শুধু payment এন্ট্রিতে; period_key শুধু
-- মাসিক ফি auto-post-এ ('YYYY-MM')।
alter table public.depot_company_ledger
  add column if not exists category text,
  add column if not exists payment_method text,
  add column if not exists period_key text;

-- একই কোম্পানির একই খাতের মাসিক ফি এক মাসে একবারই পোস্ট হবে —
-- duplicate auto-post ডাটাবেজ স্তরেই আটকায়।
create unique index if not exists depot_company_ledger_period_unique_idx
  on public.depot_company_ledger (company_id, category, period_key)
  where period_key is not null;

comment on column public.products.weight_kg is 'প্রতি এককে ওজন (কেজি) — আপডেট ২, টন কমিশনের জন্য';
comment on column public.companies.monthly_fixed_commission is 'মাসিক নির্ধারিত কমিশন (৳) — আপডেট ২';
comment on column public.companies.monthly_rent is 'মাসিক ভাড়া (৳) — আপডেট ২';
comment on column public.companies.monthly_loading_fee is 'মাসিক লোডিং ফি (৳) — আপডেট ২';
comment on column public.depot_company_ledger.category is 'পাওনা/লেনদেনের খাত — আপডেট ২';
comment on column public.depot_company_ledger.payment_method is 'পেমেন্ট মাধ্যম (cash/bkash/nagad/bank) — আপডেট ২';
comment on column public.depot_company_ledger.period_key is 'মাসিক ফির মাস YYYY-MM — আপডেট ২';
