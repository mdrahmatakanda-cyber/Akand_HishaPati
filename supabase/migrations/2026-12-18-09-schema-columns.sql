-- ============================================================================
-- 2026-12-18-09-schema-columns.sql — কোডে ব্যবহৃত সব টেবিল/কলাম নিশ্চিত করা
-- ============================================================================
-- কী: src/ পুরো কোড grep করে (select কলাম, eq/order/is/in/gt/not/or ফিল্টার,
-- insert/update payload-এর key — variable payload-এর সংজ্ঞা ধরে, join select-এর
-- ভেতরের কলাম, dynamic table নাম, create_sale/create_purchase RPC-র item/মূল
-- কলাম, আর select('*')-এর row থেকে পড়া কলাম) ব্যবহৃত প্রতিটি টেবিল/কলামের
-- তালিকা বের করে, supabase/migrations-এর SQL 01–08 ও update*.sql-এ
-- create table / add column দিয়ে প্রমাণিত কলাম বাদ দিয়ে, বাকি অপ্রমাণিত
-- কলামগুলোই এখানে যোগ করা হয়েছে। প্রমাণিত কলাম আবার যোগ করা হয়নি।
--
-- সতর্কতা ও নিয়ম:
--  ১) এটি খসড়া — এখনো চালানো হয়নি। Hazrat-এর অনুমতির পর, SQL 01–08 ও
--     update*.sql চালানোর পরে Supabase Dashboard-এর SQL Editor-এ চালাতে হবে।
--  ২) পুরোপুরি idempotent: create table if not exists / add column if not
--     exists — আবার চালালেও এরর হবে না, কোনো ডাটা মুছবে না, কোনো কলামের
--     টাইপ বদলাবে না। কলাম আগে থেকে থাকলে তার বর্তমান টাইপই বহাল থাকবে
--     (নিচের টাইপ শুধু নতুন কলামের জন্য অনুমান: *_id = plain uuid (কোনো FK
--     reference নয়), *_at = timestamptz, date-only কলাম (date, tx_date,
--     entry_date, transaction_date, join_date) = date, টাকা/পরিমাণ/rate/
--     price/balance/amount/quantity/stock = numeric, is_* = boolean,
--     documents/permissions/settings/receipt_settings = jsonb, বাকি = text)।
--  ৩) নতুন numeric কলামে default 0, boolean-এ default false, created_at-এ
--     default now() দেওয়া হয়েছে — পুরনো row-তে নতুন কলাম এই মান পাবে।
--  ৪) created_at / deleted_at শুধু যেসব টেবিলে কোড সত্যিই ব্যবহার করে
--     (order/is/update) সেখানেই নিশ্চিত করা হয়েছে; যেখানে কোড ব্যবহার করে
--     না (যেমন profiles/custom_roles/staff_members/businesses-এর deleted_at,
--     categories/products-এর created_at) সেখানে অযথা যোগ করা হয়নি।
--  ৫) টেবিলই না থাকতে পারে এমনগুলোসহ (dealer_transfers, internal_transfers,
--     notifications, officer_roles, bonus_items, sale_items, purchase_items,
--     depot_transfers ইত্যাদি) সব ব্যবহৃত টেবিলের জন্য প্রথমে শুধু id দিয়ে
--     create table if not exists করা হয়েছে, যাতে কোনো টেবিল অনুপস্থিত
--     থাকলেও ফাইলটি মাঝপথে না ভাঙে; বিদ্যমান টেবিলে এতে কোনো বদল হয় না।
--     depot_transfers-এ destination_depot_id, to_depot_id, from_depot_id,
--     total_amount ও created_at অবশ্যই আছে (নিচে দেখুন)।
--  ৬) RLS: SQL 04-এর pattern অনুসরণ করে business_id-ওয়ালা টেবিলে
--     hisabpati_business_scope_all, parent-যুক্ত টেবিলে (partner_transactions,
--     sale_items, purchase_items, bonus_items, depot_transfer_items)
--     hisabpati_parent_scope_all policy দেওয়া হয়েছে। app_is_approved() /
--     app_accessible_business_ids() function দুটি না থাকলে (SQL 04 না চললে)
--     RLS অংশটি notice দিয়ে বাদ যাবে — ফাইল ভাঙবে না, তবে তখন নতুন টেবিলে
--     RLS বসবে না, তাই SQL 04 চালানোর পর এই ফাইল আবার চালাতে হবে।
--     profiles / businesses / staff_members / custom_roles-এর বিশেষ policy
--     SQL 04-এরই — এখানে সেগুলো ছোঁয়া হয়নি।
--  ৭) avatars ও hishabpati-files টেবিল নয়, Storage bucket — এখানে নেই।
--     create_sale / create_purchase RPC function এখানে তৈরি হয় না (SQL 05)।
-- ============================================================================

-- ১) টেবিল না থাকলে তৈরি (শুধু id; বাকি কলাম পরের ধাপে) -------------------
create table if not exists public.bonus_entries (
  id uuid primary key default gen_random_uuid()
);
create table if not exists public.bonus_items (
  id uuid primary key default gen_random_uuid()
);
create table if not exists public.businesses (
  id uuid primary key default gen_random_uuid()
);
create table if not exists public.cashbox_transactions (
  id uuid primary key default gen_random_uuid()
);
create table if not exists public.categories (
  id uuid primary key default gen_random_uuid()
);
create table if not exists public.companies (
  id uuid primary key default gen_random_uuid()
);
create table if not exists public.custom_roles (
  id uuid primary key default gen_random_uuid()
);
create table if not exists public.customers (
  id uuid primary key default gen_random_uuid()
);
create table if not exists public.dealer_transfers (
  id uuid primary key default gen_random_uuid()
);
create table if not exists public.dealers (
  id uuid primary key default gen_random_uuid()
);
create table if not exists public.depot_company_ledger (
  id uuid primary key default gen_random_uuid()
);
create table if not exists public.depot_dealer_ledger (
  id uuid primary key default gen_random_uuid()
);
create table if not exists public.depot_transfer_items (
  id uuid primary key default gen_random_uuid()
);
create table if not exists public.depot_transfers (
  id uuid primary key default gen_random_uuid()
);
create table if not exists public.depots (
  id uuid primary key default gen_random_uuid()
);
create table if not exists public.employees (
  id uuid primary key default gen_random_uuid()
);
create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid()
);
create table if not exists public.expired_items (
  id uuid primary key default gen_random_uuid()
);
create table if not exists public.internal_transfers (
  id uuid primary key default gen_random_uuid()
);
create table if not exists public.market_shops (
  id uuid primary key default gen_random_uuid()
);
create table if not exists public.markets (
  id uuid primary key default gen_random_uuid()
);
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid()
);
create table if not exists public.officer_roles (
  id uuid primary key default gen_random_uuid()
);
create table if not exists public.officer_transactions (
  id uuid primary key default gen_random_uuid()
);
create table if not exists public.partner_transactions (
  id uuid primary key default gen_random_uuid()
);
create table if not exists public.partners (
  id uuid primary key default gen_random_uuid()
);
create table if not exists public.products (
  id uuid primary key default gen_random_uuid()
);
create table if not exists public.profiles (
  id uuid primary key default gen_random_uuid()
);
create table if not exists public.purchase_items (
  id uuid primary key default gen_random_uuid()
);
create table if not exists public.purchases (
  id uuid primary key default gen_random_uuid()
);
create table if not exists public.sale_items (
  id uuid primary key default gen_random_uuid()
);
create table if not exists public.sales (
  id uuid primary key default gen_random_uuid()
);
create table if not exists public.staff_members (
  id uuid primary key default gen_random_uuid()
);
create table if not exists public.suppliers (
  id uuid primary key default gen_random_uuid()
);
create table if not exists public.warranty_records (
  id uuid primary key default gen_random_uuid()
);

-- ২) অপ্রমাণিত কলাম যোগ (প্রমাণিত কলাম SQL 01–08/update*.sql-এই আছে) ------

alter table public.bonus_entries
  add column if not exists id uuid,
  add column if not exists business_id uuid,
  add column if not exists company_id uuid,
  add column if not exists dealer_id uuid,
  add column if not exists entry_type text,
  add column if not exists date date,
  add column if not exists note text,
  add column if not exists deleted_at timestamptz;

alter table public.bonus_items
  add column if not exists id uuid,
  add column if not exists bonus_entry_id uuid,
  add column if not exists product_id uuid,
  add column if not exists quantity numeric default 0;

alter table public.businesses
  add column if not exists id uuid,
  add column if not exists name text,
  add column if not exists owner_id uuid,
  add column if not exists owner_name text,
  add column if not exists address text,
  add column if not exists type text,
  add column if not exists logo_url text,
  add column if not exists receipt_settings jsonb default '{}'::jsonb,
  add column if not exists created_at timestamptz default now();

alter table public.cashbox_transactions
  add column if not exists id uuid,
  add column if not exists business_id uuid,
  add column if not exists tx_type text,
  add column if not exists title text,
  add column if not exists amount numeric default 0,
  add column if not exists is_income boolean default false,
  add column if not exists is_depot boolean default false,
  add column if not exists note text,
  add column if not exists tx_date date,
  add column if not exists deleted_at timestamptz;

alter table public.categories
  add column if not exists id uuid,
  add column if not exists business_id uuid,
  add column if not exists name text;

alter table public.companies
  add column if not exists id uuid,
  add column if not exists business_id uuid,
  add column if not exists name text,
  add column if not exists phone text,
  add column if not exists phone_2 text,
  add column if not exists address text,
  add column if not exists notes text,
  add column if not exists commission numeric default 0,
  add column if not exists max_discount numeric default 0,
  add column if not exists contact_person text,
  add column if not exists commission_rate_upto_100 numeric default 0,
  add column if not exists commission_rate_above_100 numeric default 0,
  add column if not exists loading_unloading_rate_per_ton numeric default 0,
  add column if not exists delivery_rent_per_ton numeric default 0,
  add column if not exists transport_allowance_per_ton numeric default 0,
  add column if not exists default_warehouse_rent numeric default 0,
  add column if not exists default_manager_salary numeric default 0,
  add column if not exists image_url text,
  add column if not exists documents jsonb default '[]'::jsonb,
  add column if not exists created_at timestamptz default now();

-- custom_roles: সব কলামই আগের SQL-এ প্রমাণিত, নতুন কিছু নেই।

alter table public.customers
  add column if not exists id uuid,
  add column if not exists business_id uuid,
  add column if not exists name text,
  add column if not exists phone text,
  add column if not exists address text,
  add column if not exists due_balance numeric default 0,
  add column if not exists created_at timestamptz default now();

alter table public.dealer_transfers
  add column if not exists id uuid,
  add column if not exists business_id uuid,
  add column if not exists challan_no text,
  add column if not exists deleted_at timestamptz;

alter table public.dealers
  add column if not exists id uuid,
  add column if not exists business_id uuid,
  add column if not exists name text,
  add column if not exists phone text,
  add column if not exists phone_2 text,
  add column if not exists area text,
  add column if not exists dealer_code text,
  add column if not exists due_balance numeric default 0,
  add column if not exists image_url text,
  add column if not exists documents jsonb default '[]'::jsonb,
  add column if not exists created_at timestamptz default now();

alter table public.depot_company_ledger
  add column if not exists id uuid,
  add column if not exists business_id uuid,
  add column if not exists company_id uuid,
  add column if not exists dealer_id uuid,
  add column if not exists product_id uuid,
  add column if not exists entry_type text,
  add column if not exists return_source text,
  add column if not exists quantity numeric default 0,
  add column if not exists amount numeric default 0,
  add column if not exists notes text,
  add column if not exists entry_date date,
  add column if not exists created_at timestamptz default now();

alter table public.depot_dealer_ledger
  add column if not exists id uuid,
  add column if not exists business_id uuid,
  add column if not exists dealer_id uuid,
  add column if not exists product_id uuid,
  add column if not exists entry_type text,
  add column if not exists is_damaged boolean default false,
  add column if not exists quantity numeric default 0,
  add column if not exists total_amount numeric default 0,
  add column if not exists paid_amount numeric default 0,
  add column if not exists notes text,
  add column if not exists entry_date date,
  add column if not exists created_at timestamptz default now();

-- depot_transfer_items: সব কলামই আগের SQL-এ প্রমাণিত, নতুন কিছু নেই।

alter table public.depot_transfers
  add column if not exists id uuid,
  add column if not exists from_depot_id uuid,
  add column if not exists to_depot_id uuid,
  add column if not exists destination_depot_id uuid,
  add column if not exists total_amount numeric default 0,
  add column if not exists driver_name text,
  add column if not exists created_at timestamptz default now(),
  add column if not exists deleted_at timestamptz;

alter table public.depots
  add column if not exists id uuid,
  add column if not exists business_id uuid,
  add column if not exists name text,
  add column if not exists depot_code text,
  add column if not exists owner_name text,
  add column if not exists owner_phone text,
  add column if not exists owner_phone_2 text,
  add column if not exists address text,
  add column if not exists image_url text,
  add column if not exists documents jsonb default '[]'::jsonb,
  add column if not exists created_at timestamptz default now(),
  add column if not exists deleted_at timestamptz;

alter table public.employees
  add column if not exists id uuid,
  add column if not exists business_id uuid,
  add column if not exists name text,
  add column if not exists phone text,
  add column if not exists phone_2 text,
  add column if not exists area text,
  add column if not exists role text,
  add column if not exists image_url text,
  add column if not exists documents jsonb default '[]'::jsonb,
  add column if not exists created_at timestamptz default now(),
  add column if not exists deleted_at timestamptz;

alter table public.expenses
  add column if not exists id uuid,
  add column if not exists business_id uuid,
  add column if not exists for_whom text,
  add column if not exists employee_id uuid,
  add column if not exists amount numeric default 0,
  add column if not exists note text,
  add column if not exists receipt_url text,
  add column if not exists date date;

-- expired_items: সব কলামই আগের SQL-এ প্রমাণিত, নতুন কিছু নেই।

alter table public.internal_transfers
  add column if not exists id uuid,
  add column if not exists business_id uuid,
  add column if not exists vehicle_no text,
  add column if not exists deleted_at timestamptz;

-- market_shops: সব কলামই আগের SQL-এ প্রমাণিত, নতুন কিছু নেই।

-- markets: সব কলামই আগের SQL-এ প্রমাণিত, নতুন কিছু নেই।

alter table public.notifications
  add column if not exists id uuid,
  add column if not exists business_id uuid,
  add column if not exists title text,
  add column if not exists message text,
  add column if not exists type text,
  add column if not exists is_read boolean default false,
  add column if not exists created_at timestamptz default now();

alter table public.officer_roles
  add column if not exists id uuid,
  add column if not exists business_id uuid,
  add column if not exists name text,
  add column if not exists permissions jsonb default '{}'::jsonb;

alter table public.officer_transactions
  add column if not exists id uuid,
  add column if not exists business_id uuid,
  add column if not exists employee_id uuid,
  add column if not exists type text,
  add column if not exists amount numeric default 0,
  add column if not exists note text,
  add column if not exists created_at timestamptz default now(),
  add column if not exists deleted_at timestamptz;

alter table public.partner_transactions
  add column if not exists id uuid,
  add column if not exists partner_id uuid,
  add column if not exists amount numeric default 0,
  add column if not exists note text,
  add column if not exists transaction_date date,
  add column if not exists date date,
  add column if not exists deleted_at timestamptz;

alter table public.partners
  add column if not exists id uuid,
  add column if not exists business_id uuid,
  add column if not exists name text,
  add column if not exists phone text,
  add column if not exists phone_2 text,
  add column if not exists address text,
  add column if not exists share_percentage numeric default 0,
  add column if not exists initial_capital numeric default 0,
  add column if not exists image_url text,
  add column if not exists document_url text,
  add column if not exists created_at timestamptz default now(),
  add column if not exists deleted_at timestamptz;

alter table public.products
  add column if not exists id uuid,
  add column if not exists business_id uuid,
  add column if not exists name text,
  add column if not exists category_id uuid,
  add column if not exists company_id uuid,
  add column if not exists unit text,
  add column if not exists sale_price numeric default 0,
  add column if not exists purchase_price numeric default 0,
  add column if not exists wholesale_price numeric default 0,
  add column if not exists dealer_price numeric default 0,
  add column if not exists stock_quantity numeric default 0,
  add column if not exists depot_stock_quantity numeric default 0,
  add column if not exists description text,
  add column if not exists image_url text,
  add column if not exists is_online boolean default false,
  add column if not exists is_wholesale boolean default false,
  add column if not exists low_stock_alert numeric default 0,
  add column if not exists is_vat boolean default false,
  add column if not exists warranty text,
  add column if not exists discount numeric default 0,
  add column if not exists deleted_at timestamptz;

alter table public.profiles
  add column if not exists id uuid,
  add column if not exists business_id uuid,
  add column if not exists name text,
  add column if not exists phone text,
  add column if not exists address text,
  add column if not exists avatar_url text,
  add column if not exists status text;

alter table public.purchase_items
  add column if not exists id uuid,
  add column if not exists purchase_id uuid,
  add column if not exists product_id uuid,
  add column if not exists quantity numeric default 0,
  add column if not exists rate numeric default 0,
  add column if not exists total numeric default 0;

alter table public.purchases
  add column if not exists id uuid,
  add column if not exists business_id uuid,
  add column if not exists supplier_id uuid,
  add column if not exists dealer_id uuid,
  add column if not exists challan_no text,
  add column if not exists invoice_no text,
  add column if not exists batch_no text,
  add column if not exists total_amount numeric default 0,
  add column if not exists grand_total numeric default 0,
  add column if not exists discount numeric default 0,
  add column if not exists delivery_charge numeric default 0,
  add column if not exists paid_amount numeric default 0,
  add column if not exists due_amount numeric default 0,
  add column if not exists payment_method text,
  add column if not exists note text,
  add column if not exists receipt_image_url text,
  add column if not exists is_depot boolean default false,
  add column if not exists vehicle_no text,
  add column if not exists driver_name text,
  add column if not exists driver_phone text,
  add column if not exists created_at timestamptz default now(),
  add column if not exists deleted_at timestamptz;

alter table public.sale_items
  add column if not exists id uuid,
  add column if not exists sale_id uuid,
  add column if not exists product_id uuid,
  add column if not exists quantity numeric default 0,
  add column if not exists rate numeric default 0,
  add column if not exists total numeric default 0;

alter table public.sales
  add column if not exists id uuid,
  add column if not exists business_id uuid,
  add column if not exists customer_id uuid,
  add column if not exists company_id uuid,
  add column if not exists challan_no text,
  add column if not exists invoice_no text,
  add column if not exists total_amount numeric default 0,
  add column if not exists grand_total numeric default 0,
  add column if not exists discount numeric default 0,
  add column if not exists delivery_charge numeric default 0,
  add column if not exists paid_amount numeric default 0,
  add column if not exists due_amount numeric default 0,
  add column if not exists payment_method text,
  add column if not exists note text,
  add column if not exists is_depot boolean default false,
  add column if not exists vehicle_no text,
  add column if not exists driver_name text,
  add column if not exists driver_phone text,
  add column if not exists created_at timestamptz default now(),
  add column if not exists deleted_at timestamptz;

-- staff_members: সব কলামই আগের SQL-এ প্রমাণিত, নতুন কিছু নেই।

alter table public.suppliers
  add column if not exists id uuid,
  add column if not exists business_id uuid,
  add column if not exists name text,
  add column if not exists phone text,
  add column if not exists phone_2 text,
  add column if not exists address text,
  add column if not exists notes text,
  add column if not exists due_balance numeric default 0,
  add column if not exists image_url text,
  add column if not exists documents jsonb default '[]'::jsonb,
  add column if not exists created_at timestamptz default now();

-- warranty_records: সব কলামই আগের SQL-এ প্রমাণিত, নতুন কিছু নেই।

-- ৩) RLS (SQL 04-এর pattern; function না থাকলে notice দিয়ে বাদ) -------------
do $$
declare
  t text;
  r record;
  tables text[] := array['bonus_entries',
    'cashbox_transactions',
    'categories',
    'companies',
    'customers',
    'dealer_transfers',
    'dealers',
    'depot_company_ledger',
    'depot_dealer_ledger',
    'depots',
    'employees',
    'expenses',
    'expired_items',
    'internal_transfers',
    'market_shops',
    'markets',
    'notifications',
    'officer_roles',
    'officer_transactions',
    'partners',
    'products',
    'purchases',
    'sales',
    'suppliers',
    'warranty_records'];
begin
  if to_regprocedure('public.app_is_approved()') is null
     or to_regprocedure('public.app_accessible_business_ids()') is null then
    raise notice 'app_is_approved/app_accessible_business_ids নেই (SQL 04 চলেনি) — RLS অংশ বাদ গেল; SQL 04 চালিয়ে এই ফাইল আবার চালান।';
    return;
  end if;

  -- ৩ক) business_id-ওয়ালা টেবিল
  foreach t in array tables loop
    if to_regclass('public.' || t) is null then
      raise notice 'টেবিল নেই, বাদ: %', t;
      continue;
    end if;
    if not exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = t and column_name = 'business_id'
    ) then
      raise notice 'business_id কলাম নেই, বাদ: %', t;
      continue;
    end if;
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists hisabpati_business_scope_all on public.%I', t);
    execute format(
      'create policy hisabpati_business_scope_all on public.%I '
      'for all to authenticated '
      'using (public.app_is_approved() and business_id in (select public.app_accessible_business_ids())) '
      'with check (public.app_is_approved() and business_id in (select public.app_accessible_business_ids()))',
      t
    );
  end loop;

  -- ৩খ) depot_transfers: business_id নেই, from/to/destination-ই ব্যবসার পরিধি
  if to_regclass('public.depot_transfers') is not null then
    execute 'alter table public.depot_transfers enable row level security';
    execute 'drop policy if exists hisabpati_business_scope_all on public.depot_transfers';
    execute
      'create policy hisabpati_business_scope_all on public.depot_transfers '
      'for all to authenticated '
      'using (public.app_is_approved() and ('
      '  from_depot_id in (select public.app_accessible_business_ids())'
      '  or to_depot_id in (select public.app_accessible_business_ids())'
      '  or destination_depot_id in (select public.app_accessible_business_ids()))) '
      'with check (public.app_is_approved() and ('
      '  from_depot_id in (select public.app_accessible_business_ids())'
      '  or to_depot_id in (select public.app_accessible_business_ids())'
      '  or destination_depot_id in (select public.app_accessible_business_ids())))';
  end if;

  -- ৩গ) parent-এর মাধ্যমে যুক্ত টেবিল (নিজের business_id নেই)
  for r in
    select * from (values
      ('partner_transactions', 'partner_id', 'partners'),
      ('sale_items', 'sale_id', 'sales'),
      ('purchase_items', 'purchase_id', 'purchases'),
      ('bonus_items', 'bonus_entry_id', 'bonus_entries')
    ) as v(child, fk, parent)
  loop
    if to_regclass('public.' || r.child) is null or to_regclass('public.' || r.parent) is null then
      raise notice 'টেবিল নেই, বাদ: % / %', r.child, r.parent;
      continue;
    end if;
    if not exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = r.child and column_name = r.fk
    ) then
      raise notice 'কলাম নেই, বাদ: %.%', r.child, r.fk;
      continue;
    end if;
    if not exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = r.parent and column_name = 'business_id'
    ) then
      raise notice 'parent-এ business_id নেই, বাদ: %', r.child;
      continue;
    end if;
    execute format('alter table public.%I enable row level security', r.child);
    execute format('drop policy if exists hisabpati_parent_scope_all on public.%I', r.child);
    execute format(
      'create policy hisabpati_parent_scope_all on public.%I '
      'for all to authenticated '
      'using (public.app_is_approved() and %I in ('
      '  select id from public.%I '
      '  where business_id in (select public.app_accessible_business_ids()))) '
      'with check (public.app_is_approved() and %I in ('
      '  select id from public.%I '
      '  where business_id in (select public.app_accessible_business_ids())))',
      r.child, r.fk, r.parent, r.fk, r.parent
    );
  end loop;

  -- ৩ঘ) depot_transfer_items: parent depot_transfers-এর business_id নেই,
  --     তাই from/to/destination দিয়ে পরিধি (SQL 05-এর policy-র মতোই)
  if to_regclass('public.depot_transfer_items') is not null
     and to_regclass('public.depot_transfers') is not null then
    execute 'alter table public.depot_transfer_items enable row level security';
    execute 'drop policy if exists hisabpati_parent_scope_all on public.depot_transfer_items';
    execute
      'create policy hisabpati_parent_scope_all on public.depot_transfer_items '
      'for all to authenticated '
      'using (public.app_is_approved() and transfer_id in ('
      '  select id from public.depot_transfers where'
      '    from_depot_id in (select public.app_accessible_business_ids())'
      '    or to_depot_id in (select public.app_accessible_business_ids())'
      '    or destination_depot_id in (select public.app_accessible_business_ids()))) '
      'with check (public.app_is_approved() and transfer_id in ('
      '  select id from public.depot_transfers where'
      '    from_depot_id in (select public.app_accessible_business_ids())'
      '    or to_depot_id in (select public.app_accessible_business_ids())'
      '    or destination_depot_id in (select public.app_accessible_business_ids())))';
  end if;
end $$;

-- ============================================================================
-- চালানোর পর যাচাই (হাতে পরীক্ষা করুন)
--  ১) কোনো এরর ছাড়া শেষ হয়েছে কিনা; notice-এ RLS বাদ যাওয়ার কথা থাকলে
--     SQL 04 চালিয়ে এই ফাইল আবার চালান।
--  ২) মালিক লগইনে ডিপো ট্রান্সফার, নোটিফিকেশন, বোনাস, অফিসার রোল পেজ খোলে
--     কিনা এবং আগের সব ডাটা আগের মতোই দেখা যায় কিনা।
-- ============================================================================

-- ============================================================================
-- ৪) গতির জন্য index (idempotent; কলাম/টেবিল না থাকলে ওইটি বাদ)
-- ড্যাশবোর্ড/রিপোর্ট/খাতার মূল query: business_id + তারিখ + deleted_at।
-- ============================================================================
do $$
declare
  r record;
begin
  for r in
    select * from (values
      ('sales', 'business_id, sale_date'),
      ('sales', 'business_id, deleted_at, due_amount'),
      ('purchases', 'business_id, purchase_date'),
      ('purchases', 'business_id, deleted_at, due_amount'),
      ('expenses', 'business_id, date'),
      ('products', 'business_id, company_id'),
      ('products', 'business_id, category_id'),
      ('dealers', 'business_id, deleted_at'),
      ('customers', 'business_id, deleted_at'),
      ('suppliers', 'business_id, deleted_at'),
      ('companies', 'business_id, deleted_at'),
      ('depot_dealer_ledger', 'business_id, dealer_id, entry_date'),
      ('depot_company_ledger', 'business_id, company_id, entry_date'),
      ('cashbox_transactions', 'business_id, tx_date'),
      ('partner_transactions', 'partner_id, transaction_date'),
      ('bonus_entries', 'business_id, date'),
      ('depot_transfers', 'from_depot_id, created_at'),
      ('depot_transfers', 'destination_depot_id, created_at'),
      ('sale_items', 'sale_id'),
      ('purchase_items', 'purchase_id'),
      ('bonus_items', 'bonus_entry_id'),
      ('depot_transfer_items', 'transfer_id'),
      ('staff_members', 'business_id, email'),
      ('notifications', 'business_id, created_at')
    ) as v(tbl, cols)
  loop
    begin
      execute format(
        'create index if not exists %I on public.%I (%s)',
        'idx_' || r.tbl || '_' || md5(r.cols), r.tbl, r.cols
      );
    exception when others then
      raise notice 'index বাদ (টেবিল/কলাম নেই): %.% — %', r.tbl, r.cols, sqlerrm;
    end;
  end loop;
end $$;
