-- ============================================================================
-- 2026-12-20-11-loans-safe-delete.sql — ঋণ + সব জায়গায় safe delete
-- ============================================================================
-- কী: ১) loans ও loan_payments টেবিল (ঋণ নেওয়া/দেওয়া ও কিস্তি)।
--     ২) যেসব টেবিলে deleted_at ছিল না, সেখানে যোগ — যাতে সব ডিলিট
--        রিসাইকেল বিনে যায়, সরাসরি স্থায়ীভাবে না মোছে।
-- নিয়ম: পুরোপুরি idempotent, ডাটা মুছবে না। SQL 01–10-এর পর চালাতে
-- হবে (হিসাবপাতির প্রজেক্টে আছেন কিনা আগে দেখে নিন)।
-- ============================================================================

create table if not exists public.loans (
  id uuid primary key default gen_random_uuid()
);
alter table public.loans add column if not exists business_id uuid;
alter table public.loans add column if not exists direction text;
alter table public.loans add column if not exists party_name text;
alter table public.loans add column if not exists party_phone text;
alter table public.loans add column if not exists amount numeric default 0;
alter table public.loans add column if not exists loan_date date;
alter table public.loans add column if not exists payment_method text default 'cash';
alter table public.loans add column if not exists note text;
alter table public.loans add column if not exists created_at timestamptz default now();
alter table public.loans add column if not exists deleted_at timestamptz;

create table if not exists public.loan_payments (
  id uuid primary key default gen_random_uuid()
);
alter table public.loan_payments add column if not exists business_id uuid;
alter table public.loan_payments add column if not exists loan_id uuid;
alter table public.loan_payments add column if not exists amount numeric default 0;
alter table public.loan_payments add column if not exists payment_date date;
alter table public.loan_payments add column if not exists payment_method text default 'cash';
alter table public.loan_payments add column if not exists note text;
alter table public.loan_payments add column if not exists created_at timestamptz default now();
alter table public.loan_payments add column if not exists deleted_at timestamptz;

create index if not exists loans_business_date_idx on public.loans (business_id, loan_date);
create index if not exists loan_payments_loan_idx on public.loan_payments (loan_id, payment_date);

-- safe delete-এর জন্য বাকি টেবিলে deleted_at (টেবিল থাকলেই)
do $$
declare
  t text;
begin
  foreach t in array array[
    'categories','depot_company_ledger','depot_dealer_ledger','expired_items',
    'notifications','officer_roles','custom_roles','staff_members',
    'bonus_items','depot_transfer_items','sale_items','purchase_items'
  ] loop
    if to_regclass('public.' || t) is not null then
      execute format('alter table public.%I add column if not exists deleted_at timestamptz', t);
    end if;
  end loop;
end $$;

-- RLS (SQL 04/09/10-এর pattern)
do $$
declare
  t text;
begin
  if to_regprocedure('public.app_is_approved()') is null
     or to_regprocedure('public.app_accessible_business_ids()') is null then
    raise notice 'app_is_approved/app_accessible_business_ids নেই (SQL 04 চলেনি) — loans-এর RLS বাদ গেল; SQL 04 চালিয়ে এই ফাইল আবার চালান।';
    return;
  end if;
  foreach t in array array['loans','loan_payments'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists hisabpati_business_scope_all on public.%I', t);
    execute format(
      'create policy hisabpati_business_scope_all on public.%I '
      'for all to authenticated '
      'using (public.app_is_approved() and business_id in (select public.app_accessible_business_ids())) '
      'with check (public.app_is_approved() and business_id in (select public.app_accessible_business_ids()))', t);
  end loop;
end $$;
