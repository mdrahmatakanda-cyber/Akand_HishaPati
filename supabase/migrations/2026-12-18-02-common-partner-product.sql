-- ============================================================================
-- 2026-12-18-02-common-partner-product.sql — ধাপ ২ (পার্টনার/প্রোডাক্ট কমন)
-- ============================================================================
-- সতর্কতা: এটি খসড়া — Supabase-এ এখনো চালানো হয়নি। Hazrat-এর অনুমতির পর
-- Supabase Dashboard-এর SQL Editor-এ একবার চালাতে হবে। আবার চালালেও
-- এরর হবে না, কোনো ডাটা মুছবে না/সরবে না।
--
-- পটভূমি: কোড এখন মালিকের সব ব্যবসা (দোকান+ডিপো) মিলিয়ে পার্টনার,
-- প্রোডাক্ট, ক্যাটাগরি ও কোম্পানি আনে — তাই বিদ্যমান ডিপো প্রোডাক্ট
-- দোকানেও দেখাতে ডাটা সরানোর দরকার নেই, কোড-পথই যথেষ্ট।
-- কিন্তু লাইভে দেখা গেছে দোকান মোডে পার্টনার খালি, ডিপোতে ১ জন —
-- কোড সব ব্যবসা দিয়েই খুঁজত, তাই সম্ভাব্য মূল কারণ RLS policy:
-- policy যদি শুধু সক্রিয় ব্যবসা (profiles.business_id) অনুমতি দেয়,
-- অন্য ব্যবসার row কোড চাইলেও আসবে না।
--
-- এই SQL সেই policy-র পাশাপাশি "মালিকের যেকোনো ব্যবসা" অনুমতির
-- permissive policy যোগ করে (Postgres-এ permissive policy OR হয়,
-- তাই পুরনো policy না মুছলেও মালিক নিজের সব ব্যবসার ডাটা পাবেন;
-- অন্য মালিকের ডাটা পাবেন না — owner_id = auth.uid() শর্তে বাঁধা)।
--
-- নোট: স্টাফ অ্যাক্সেসের পূর্ণ ব্যবস্থা ধাপ ৪-এ; তখন এই policy
-- staff_members অনুযায়ী বাড়াতে হবে।
-- ============================================================================

-- ১) পার্টনার: মালিকের সব ব্যবসায় কমন ---------------------------------------
alter table public.partners enable row level security;
drop policy if exists partners_owner_any_business on public.partners;
create policy partners_owner_any_business on public.partners
  for all to authenticated
  using (business_id in (select id from public.businesses where owner_id = auth.uid()))
  with check (business_id in (select id from public.businesses where owner_id = auth.uid()));

-- পার্টনার লেনদেন: পার্টনারের মাধ্যমে মালিক যাচাই
alter table public.partner_transactions enable row level security;
drop policy if exists partner_transactions_owner_any_business on public.partner_transactions;
create policy partner_transactions_owner_any_business on public.partner_transactions
  for all to authenticated
  using (partner_id in (
    select p.id from public.partners p
    join public.businesses b on b.id = p.business_id
    where b.owner_id = auth.uid()))
  with check (partner_id in (
    select p.id from public.partners p
    join public.businesses b on b.id = p.business_id
    where b.owner_id = auth.uid()));

-- ২) প্রোডাক্ট/ক্যাটাগরি/কোম্পানি: মালিকের সব ব্যবসায় কমন -------------------
-- স্টক আলাদাই থাকে: products.stock_quantity (দোকান) ও
-- products.depot_stock_quantity (ডিপো) — এই SQL স্টক ছোঁয় না।
alter table public.products enable row level security;
drop policy if exists products_owner_any_business on public.products;
create policy products_owner_any_business on public.products
  for all to authenticated
  using (business_id in (select id from public.businesses where owner_id = auth.uid()))
  with check (business_id in (select id from public.businesses where owner_id = auth.uid()));

alter table public.categories enable row level security;
drop policy if exists categories_owner_any_business on public.categories;
create policy categories_owner_any_business on public.categories
  for all to authenticated
  using (business_id in (select id from public.businesses where owner_id = auth.uid()))
  with check (business_id in (select id from public.businesses where owner_id = auth.uid()));

alter table public.companies enable row level security;
drop policy if exists companies_owner_any_business on public.companies;
create policy companies_owner_any_business on public.companies
  for all to authenticated
  using (business_id in (select id from public.businesses where owner_id = auth.uid()))
  with check (business_id in (select id from public.businesses where owner_id = auth.uid()));

-- ৩) ডুপ্লিকেট যাচাই (শুধু দেখার জন্য — চালালে ফলাফল দেখাবে, বদলাবে না) --
-- একই মোবাইলের পার্টনার একাধিক রেকর্ডে আছে কি না:
-- select phone, count(*) from public.partners
--  where deleted_at is null and coalesce(phone,'') <> ''
--  group by phone having count(*) > 1;
-- একই নামের প্রোডাক্ট একাধিক ব্যবসায় আছে কি না (কোডে একবার দেখায়,
-- স্টক যোগ করে; চাইলে পরে হাতে মিলিয়ে এক row করা যাবে):
-- select lower(trim(name)) as product_name, count(*) as rows
--  from public.products group by 1 having count(*) > 1;
