-- ============================================================================
-- 2026-12-19-10-due-payments.sql — বাকি আদায়ের রেকর্ড টেবিল
-- ============================================================================
-- কী: due_payments টেবিল — কাস্টমারের বাকি আদায় ও সাপ্লায়ারকে বাকি
-- পরিশোধের প্রতিটি লেনদেন তারিখসহ এখানে থাকে, যাতে ক্যাশবক্সে টাকাটা
-- আদায়ের তারিখেই ওঠে (Hazrat-এর সিদ্ধান্ত 2026-12-19), মূল বিক্রি/ক্রয়
-- দলিলের তারিখে নয়। কোন দলিলে কত টাকা প্রয়োগ হলো তা allocations
-- (jsonb: [{doc_id, amount}]) ঘরে থাকে — ক্যাশবক্স দলিলের paid_amount
-- থেকে ওই অংশ বাদ দিয়ে দ্বিগুণ গোনা আটকায়। বাকির বেশি আদায় হলে
-- বাড়তি (অগ্রিম) অংশও amount-এ থাকে, allocations-এ শুধু দলিলে
-- প্রয়োগ হওয়া অংশ।
-- ডিলার আদায় depot_dealer_ledger-এই তারিখসহ থাকে; কোম্পানি পেমেন্ট
-- ক্যাশবক্সে যায় না — দুটোই এই টেবিলে আসে না।
--
-- নিয়ম: পুরোপুরি idempotent — আবার চালালেও এরর হবে না, ডাটা মুছবে
-- না। SQL 01–09 চালানোর পর Supabase SQL Editor-এ চালাতে হবে
-- (হিসাবপাতির প্রজেক্টে আছেন কিনা আগে দেখে নিন)। এই SQL না চললেও
-- অ্যাপ ভাঙবে না — আদায় আগের মতোই হবে, শুধু ক্যাশবক্সে টাকাটা মূল
-- দলিলের তারিখে উঠবে আর অ্যাপ সতর্কবার্তা দেখাবে।
-- RLS: SQL 04/09-এর একই pattern; function না থাকলে RLS অংশ notice
-- দিয়ে বাদ যাবে, ফাইল ভাঙবে না।
-- ============================================================================

create table if not exists public.due_payments (
  id uuid primary key default gen_random_uuid()
);

alter table public.due_payments add column if not exists business_id uuid;
alter table public.due_payments add column if not exists is_depot boolean default false;
alter table public.due_payments add column if not exists party_kind text;
alter table public.due_payments add column if not exists party_id uuid;
alter table public.due_payments add column if not exists party_name text;
alter table public.due_payments add column if not exists direction text;
alter table public.due_payments add column if not exists amount numeric default 0;
alter table public.due_payments add column if not exists allocations jsonb default '[]'::jsonb;
alter table public.due_payments add column if not exists payment_date date;
alter table public.due_payments add column if not exists note text;
alter table public.due_payments add column if not exists created_at timestamptz default now();
alter table public.due_payments add column if not exists deleted_at timestamptz;

create index if not exists due_payments_business_date_idx
  on public.due_payments (business_id, payment_date);

-- RLS (SQL 04-এর pattern)
do $$
begin
  if to_regprocedure('public.app_is_approved()') is null
     or to_regprocedure('public.app_accessible_business_ids()') is null then
    raise notice 'app_is_approved/app_accessible_business_ids নেই (SQL 04 চলেনি) — due_payments-এর RLS বাদ গেল; SQL 04 চালিয়ে এই ফাইল আবার চালান।';
    return;
  end if;
  execute 'alter table public.due_payments enable row level security';
  execute 'drop policy if exists hisabpati_business_scope_all on public.due_payments';
  execute
    'create policy hisabpati_business_scope_all on public.due_payments '
    'for all to authenticated '
    'using (public.app_is_approved() and business_id in (select public.app_accessible_business_ids())) '
    'with check (public.app_is_approved() and business_id in (select public.app_accessible_business_ids()))';
end $$;
