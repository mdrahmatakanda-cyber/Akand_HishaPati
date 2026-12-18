-- ============================================================================
-- 2026-12-18-01-step1-safety.sql — ধাপ ১ (হিসাবের নিরাপত্তা)
-- ============================================================================
-- সতর্কতা: এটি খসড়া — Supabase-এ এখনো চালানো হয়নি। Hazrat-এর অনুমতির পর
-- Supabase Dashboard-এর SQL Editor-এ একবার চালাতে হবে। সব statement
-- "if not exists" ধাঁচের — আবার চালালেও এরর হবে না, পুরনো ডাটা মুছবে না।
--
-- কেন দরকার:
--  1) expired_items / warranty_records / markets / market_shops — এই চার
--     পেজ এতদিন ভুয়া/লোকাল ছিল (C-1)। এখন আসল টেবিলে সেভ হবে।
--     এই SQL না চলা পর্যন্ত রিয়েল মোডে ওই পেজগুলো স্পষ্ট এরর দেখাবে
--     (ভুয়া সফল বার্তা নয়)।
--  2) products.expiry_date / batch_no — প্রোডাক্টের মেয়াদ থাকলে মেয়াদোত্তীর্ণ
--     পেজ আসল প্রোডাক্ট থেকেই দেখাবে।
--  3) purchases.company_id (C-5) — মাল গ্রহণে কোম্পানি সিলেক্ট থাকলে
--     purchase কোন কোম্পানির তা সরাসরি লিংক। কোডে guard আছে: কলাম না
--     থাকলেও অ্যাপ ভাঙবে না (নোটের মার্কার + due_amount=0 দিয়ে একটাই
--     দায় রাখা হয়), তবে পরিষ্কার লিংকের জন্য এই SQL চালানো আবশ্যক।
--  4) sales.dealer_id (C-7) — ডিপো বিক্রির ডিলার লিংক। কোডে guard আছে
--     (কলাম না থাকলে নোট থেকে ডিলার খোঁজা হয়), তবু চালানো আবশ্যক।
--  5) employees-এ SR ফিল্ড (target/commission/status/access) — দোকান
--     মোডের SR পেজ employees টেবিলেই সেভ করে (C-1); ডিপো অফিসার পেজে
--     target_amount/commission_rate/commission_type/status/company_access/
--     market_access/is_advanced ইতিমধ্যে ব্যবহৃত, তবু if-not-exists দিয়ে
--     নিশ্চিত করা হলো।
--  6) depot_company_ledger.reference_key + unique index (M-8) — একই
--     মাল গ্রহণের টন কমিশন দুইবার বসা ডাটাবেজ স্তরে আটকায়।
-- ============================================================================

-- ১) মেয়াদোত্তীর্ণ পণ্যের রেকর্ড --------------------------------------------
create table if not exists public.expired_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  product_name text not null,
  batch_no text,
  quantity integer not null check (quantity > 0),
  expiry_date date,
  -- কোন স্টক কলাম থেকে বাদ যাবে: stock_quantity (দোকান) / depot_stock_quantity
  stock_column text not null default 'stock_quantity'
    check (stock_column in ('stock_quantity', 'depot_stock_quantity')),
  status text not null default 'pending' check (status in ('pending', 'disposed')),
  disposed_at timestamptz,
  notes text,
  created_at timestamptz not null default now()
);
create index if not exists expired_items_business_idx
  on public.expired_items (business_id, status);

-- ২) ওয়ারেন্টি রেকর্ড -------------------------------------------------------
create table if not exists public.warranty_records (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  product_name text not null,
  customer_name text not null,
  phone text,
  purchase_date date not null,
  expiry_date date not null,
  notes text,
  created_at timestamptz not null default now()
);
create index if not exists warranty_records_business_idx
  on public.warranty_records (business_id, expiry_date);

-- ৩) মার্কেট ও মার্কেটের দোকান ----------------------------------------------
create table if not exists public.markets (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null,
  address text,
  created_at timestamptz not null default now()
);
create index if not exists markets_business_idx
  on public.markets (business_id);

create table if not exists public.market_shops (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  market_id uuid not null references public.markets(id) on delete cascade,
  name text not null,
  owner_name text,
  phone text,
  due_limit numeric not null default 0 check (due_limit >= 0),
  previous_due numeric not null default 0,
  address text,
  notes text,
  created_at timestamptz not null default now()
);
create index if not exists market_shops_business_idx
  on public.market_shops (business_id, market_id);

-- ৪) প্রোডাক্টের মেয়াদ/ব্যাচ -------------------------------------------------
alter table public.products
  add column if not exists expiry_date date,
  add column if not exists batch_no text;

-- ৫) মাল গ্রহণে কোম্পানি লিংক (C-5) ------------------------------------------
alter table public.purchases
  add column if not exists company_id uuid references public.companies(id) on delete set null;
create index if not exists purchases_company_id_idx
  on public.purchases (company_id);

-- ৬) ডিপো বিক্রিতে ডিলার লিংক (C-7) ------------------------------------------
alter table public.sales
  add column if not exists dealer_id uuid references public.dealers(id) on delete set null;
create index if not exists sales_dealer_id_idx
  on public.sales (dealer_id);

-- ৭) SR/অফিসার ফিল্ড (employees) --------------------------------------------
alter table public.employees
  add column if not exists target_amount numeric,
  add column if not exists commission_rate numeric,
  add column if not exists commission_type text,
  add column if not exists status text,
  add column if not exists company_access text,
  add column if not exists market_access text,
  add column if not exists is_advanced boolean default false;

-- ৮) টন কমিশন ডুপ্লিকেট আটকানো (M-8) ----------------------------------------
alter table public.depot_company_ledger
  add column if not exists reference_key text;
create unique index if not exists depot_company_ledger_reference_unique_idx
  on public.depot_company_ledger (company_id, category, reference_key)
  where reference_key is not null;

-- ৯) নতুন টেবিলে RLS: শুধু ব্যবসার মালিক (owner_id = auth.uid()) ------------
-- নোট: স্টাফ অ্যাক্সেসের পূর্ণ ব্যবস্থা ধাপ ৪-এ; তখন এই policy বাড়াতে হবে।
alter table public.expired_items enable row level security;
alter table public.warranty_records enable row level security;
alter table public.markets enable row level security;
alter table public.market_shops enable row level security;

drop policy if exists expired_items_owner_all on public.expired_items;
create policy expired_items_owner_all on public.expired_items
  for all to authenticated
  using (business_id in (select id from public.businesses where owner_id = auth.uid()))
  with check (business_id in (select id from public.businesses where owner_id = auth.uid()));

drop policy if exists warranty_records_owner_all on public.warranty_records;
create policy warranty_records_owner_all on public.warranty_records
  for all to authenticated
  using (business_id in (select id from public.businesses where owner_id = auth.uid()))
  with check (business_id in (select id from public.businesses where owner_id = auth.uid()));

drop policy if exists markets_owner_all on public.markets;
create policy markets_owner_all on public.markets
  for all to authenticated
  using (business_id in (select id from public.businesses where owner_id = auth.uid()))
  with check (business_id in (select id from public.businesses where owner_id = auth.uid()));

drop policy if exists market_shops_owner_all on public.market_shops;
create policy market_shops_owner_all on public.market_shops
  for all to authenticated
  using (business_id in (select id from public.businesses where owner_id = auth.uid()))
  with check (business_id in (select id from public.businesses where owner_id = auth.uid()));
