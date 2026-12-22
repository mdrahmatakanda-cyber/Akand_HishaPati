-- ============================================================================
-- 2026-12-22-18-bank-note-idcard.sql — ব্যাংক তালিকা, পার্টনার নোট/ইংরেজি
-- নাম-পদবি/একাধিক ডকুমেন্ট, অফিসার ঠিকানা, লেনদেনে ব্যাংকের নাম (2026-12-22)
-- ============================================================================
-- Hazrat-এর নির্দেশ 2026-12-22 (আইডি কার্ড, ফর্ম, ব্যাংক, নোট, স্ক্যান):
--   ১. public.banks — ব্যবসা অনুযায়ী ব্যাংকের তালিকা; ফর্মে নতুন ব্যাংক
--      যোগ করলে এখানে থাকে (দোকান-ডিপো আলাদা, business_id অনুযায়ী)।
--   ২. partners: name_en, position_en (আইডি কার্ডে ইংরেজি নাম/পদবি),
--      note (নোট বক্স — কার্ডে আসে না), documents (একাধিক ডকুমেন্ট)।
--   ৩. employees: address (এনআইডি স্ক্যানে ঠিকানা বসে) + designation/
--      email/nid নিশ্চিত করা (update6-এ ছিল)।
--   ৪. bank_name: মাধ্যম ব্যাংক হলে কোন ব্যাংক — partner_transactions,
--      sales, purchases, loans, loan_payments, depot_company_ledger,
--      depot_dealer_ledger, due_payments, cashbox_transactions।
--      payment_method যেখানে নেই সেখানেও যোগ (due_payments,
--      cashbox_transactions, depot_dealer_ledger)।
--
-- নিয়ম: পুরোপুরি idempotent — আবার চালালেও এরর হবে না, ডাটা মুছবে না।
-- enum-সুরক্ষা: কোনো enum তুলনা/বসানো নেই; সব নতুন কলাম text/jsonb।
-- কোনো টেবিল না থাকলে সেই অংশ notice দিয়ে বাদ যাবে, ফাইল ভাঙবে না।
-- SQL ১৬ ও ১৭-এর পর চালান। Supabase Dashboard-এর SQL Editor-এ,
-- হিসাবপাতির প্রজেক্টে আছেন কিনা আগে দেখে নিন।
-- ============================================================================

-- ১) ব্যাংকের তালিকা -------------------------------------------------------
create table if not exists public.banks (
  id uuid primary key default gen_random_uuid(),
  business_id uuid,
  name text not null,
  created_at timestamptz default now()
);

do $$
begin
  if to_regclass('public.businesses') is not null
     and not exists (
       select 1 from pg_constraint
        where conname = 'banks_business_id_fkey'
          and conrelid = 'public.banks'::regclass) then
    begin
      alter table public.banks
        add constraint banks_business_id_fkey
        foreign key (business_id) references public.businesses(id)
        on delete cascade;
    exception when others then
      raise notice 'banks.business_id foreign key বসানো গেল না (%) — তালিকা তবু চলবে।', sqlerrm;
    end;
  end if;
end $$;

alter table public.banks
  add column if not exists business_id uuid,
  add column if not exists name text;
do $$
begin
  create unique index if not exists banks_business_name_unique
    on public.banks (business_id, lower(name));
exception when others then
  raise notice 'banks unique index হয়নি (ডুপ্লিকেট থাকতে পারে): %', sqlerrm;
end $$;

-- RLS: SQL ০৯-এর ধরনে — helper function থাকলে ব্যবসা-ভিত্তিক policy,
-- না থাকলে notice দিয়ে বাদ (SQL ০৪ চালিয়ে এই ফাইল আবার চালালে বসবে)।
do $$
begin
  if to_regprocedure('public.app_is_approved()') is null
     or to_regprocedure('public.app_accessible_business_ids()') is null then
    raise notice 'app_is_approved/app_accessible_business_ids নেই (SQL 04 চলেনি) — banks-এর RLS অংশ বাদ গেল; SQL 04 চালিয়ে এই ফাইল আবার চালান।';
    return;
  end if;
  execute 'alter table public.banks enable row level security';
  if not exists (
    select 1 from pg_policies
     where schemaname = 'public' and tablename = 'banks'
       and policyname = 'hisabpati_business_scope_all') then
    execute 'create policy hisabpati_business_scope_all on public.banks '
         || 'for all to authenticated '
         || 'using (public.app_is_approved() and business_id in (select public.app_accessible_business_ids())) '
         || 'with check (public.app_is_approved() and business_id in (select public.app_accessible_business_ids()))';
  end if;
end $$;

-- ২–৪) কলাম যোগ — টেবিল থাকলেই, না থাকলে notice দিয়ে বাদ -----------------
do $$
declare
  item record;
begin
  for item in
    select * from (values
      ('partners',              'name_en',        'text'),
      ('partners',              'position_en',    'text'),
      ('partners',              'note',           'text'),
      ('partners',              'documents',      'jsonb default ''[]''::jsonb'),
      ('employees',             'address',        'text'),
      ('employees',             'designation',    'text'),
      ('employees',             'email',          'text'),
      ('employees',             'nid',            'text'),
      ('partner_transactions',  'bank_name',      'text'),
      ('sales',                 'bank_name',      'text'),
      ('purchases',             'bank_name',      'text'),
      ('loans',                 'bank_name',      'text'),
      ('loan_payments',         'bank_name',      'text'),
      ('depot_company_ledger',  'bank_name',      'text'),
      ('depot_dealer_ledger',   'bank_name',      'text'),
      ('depot_dealer_ledger',   'payment_method', 'text'),
      ('due_payments',          'bank_name',      'text'),
      ('due_payments',          'payment_method', 'text'),
      ('cashbox_transactions',  'bank_name',      'text'),
      ('cashbox_transactions',  'payment_method', 'text')
    ) as t(tbl, col, typ)
  loop
    if to_regclass('public.' || item.tbl) is null then
      raise notice '%.% — টেবিল নেই, বাদ গেল।', item.tbl, item.col;
    else
      execute format('alter table public.%I add column if not exists %I %s',
                     item.tbl, item.col, item.typ);
    end if;
  end loop;
end $$;
