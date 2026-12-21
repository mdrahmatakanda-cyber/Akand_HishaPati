-- ============================================================================
-- 2026-12-20-13-partner-transactions-fix.sql
-- পার্টনার বিনিয়োগ/উত্তোলন সেভ না হওয়ার ডাটাবেস অংশ
-- ============================================================================
-- সমস্যা: পার্টনারের বিনিয়োগ (ব্যাংক মাধ্যমে) সেভ হচ্ছিল না, অ্যাপে শুধু
-- "তথ্যের মধ্যে অমিল আছে" বার্তা আসত — অর্থাৎ ডাটাবেজ constraint-এ
-- আটকাচ্ছিল। লাইভ partner_transactions টেবিলে business_id / type /
-- date কলাম NOT NULL থাকতে পারে, অথবা payment_method / type-এ পুরনো
-- check constraint থাকতে পারে যার অনুমোদিত মান অ্যাপের মানের
-- (cash/bkash/nagad/bank, investment/withdrawal) সঙ্গে মেলে না।
-- অ্যাপ (fix13) এখন business_id, type, date ও transaction_date সবই
-- পাঠায় এবং কলাম না থাকলে বাদ দিয়ে পুনঃচেষ্টা করে; এই SQL লাইভ
-- টেবিলটাকেই ঠিক আকারে আনে, যাতে মাধ্যমসহ সব তথ্য সংরক্ষণ হয়।
--
-- কী করে:
--   ১) partner_transactions-এ business_id, type, payment_method,
--      transaction_date, date, deleted_at কলাম নিশ্চিত করে।
--   ২) business_id পার্টনারের business_id থেকে backfill করে;
--      type amount-এর চিহ্ন থেকে (ধনাত্মক=investment,
--      ঋণাত্মক=withdrawal); date ও transaction_date একে অপর থেকে।
--   ৩) ওই কলামগুলোতে NOT NULL থাকলে নিরাপদভাবে শিথিল করে
--      (default বসিয়ে), যাতে পুরনো আকারের insert-ও আটকায় না।
--   ৪) payment_method / type-এর পুরনো check constraint সরিয়ে
--      সঠিক মানসহ পুনঃস্থাপন করে (আগে পুরনো অমিল মান স্বাভাবিক
--      করে, যাতে নতুন constraint বসাতে গিয়ে এরর না হয়)।
--   ৫) RLS: parent (partners) ভিত্তিক policy বহাল/নিশ্চিত করে,
--      যাতে insert আটকায় না; business_id থাকলেও একই অনুমতি।
--   ৬) একই ধরনের বাধা loans / loan_payments-এর payment_method-এ
--      থাকলে তাও শিথিল করে (টেবিল থাকলেই)।
--
-- নিয়ম: পুরোপুরি idempotent — আবার চালালেও এরর হবে না, কোনো ডাটা
-- মুছবে না। SQL ১০ → ১১ → ১২-এর পর চালাতে হবে (হিসাবপাতির
-- Supabase প্রজেক্টে আছেন কিনা আগে দেখে নিন)।
-- ============================================================================

create table if not exists public.partner_transactions (
  id uuid primary key default gen_random_uuid()
);

-- ১) কলাম নিশ্চিতকরণ ---------------------------------------------------------
alter table public.partner_transactions add column if not exists partner_id uuid;
alter table public.partner_transactions add column if not exists business_id uuid;
alter table public.partner_transactions add column if not exists type text;
alter table public.partner_transactions add column if not exists amount numeric default 0;
alter table public.partner_transactions add column if not exists note text;
alter table public.partner_transactions add column if not exists payment_method text;
alter table public.partner_transactions add column if not exists transaction_date date;
alter table public.partner_transactions add column if not exists date date;
alter table public.partner_transactions add column if not exists created_at timestamptz default now();
alter table public.partner_transactions add column if not exists deleted_at timestamptz;

-- ১খ) type / payment_method enum (যেমন transaction_type) হলে text-এ রূপান্তর।
-- লাইভ টেবিলে type enum থাকায় btrim(type) এরর দিয়েছিল (42883) এবং
-- অ্যাপের মান (investment/withdrawal) enum লেবেলের সঙ্গে না মিললে
-- insert-ও আটকাত। মানগুলো হুবহু text হয়ে থাকে, ডাটা হারায় না।
-- আগে ওই দুই কলামের check constraint সরানো হয় (ধাপ ৪-এ সঠিক
-- মানসহ আবার বসবে)।
do $$
declare
  r record;
  c text;
  udt text;
begin
  for r in
    select con.conname
      from pg_constraint con
      join pg_class rel on rel.oid = con.conrelid
      join pg_namespace nsp on nsp.oid = rel.relnamespace
     where nsp.nspname = 'public'
       and rel.relname = 'partner_transactions'
       and con.contype = 'c'
       and pg_get_constraintdef(con.oid) ~* '(payment_method|type)'
  loop
    execute format('alter table public.partner_transactions drop constraint if exists %I', r.conname);
  end loop;
  foreach c in array array['type', 'payment_method'] loop
    select udt_name into udt
      from information_schema.columns
     where table_schema = 'public' and table_name = 'partner_transactions'
       and column_name = c;
    if udt is not null and udt <> 'text' then
      execute format('alter table public.partner_transactions alter column %I drop default', c);
      execute format('alter table public.partner_transactions alter column %I type text using %I::text', c, c);
      raise notice 'partner_transactions.% % থেকে text-এ রূপান্তর হলো।', c, udt;
    end if;
  end loop;
end $$;

-- ২) backfill (শুধু খালি ঘর; বিদ্যমান মান ছোঁয়া হয় না) ----------------------
do $$
begin
  if to_regclass('public.partners') is not null
     and exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'partners'
                   and column_name = 'business_id') then
    update public.partner_transactions pt
       set business_id = p.business_id
      from public.partners p
     where pt.partner_id = p.id
       and pt.business_id is null
       and p.business_id is not null;
  end if;
end $$;

update public.partner_transactions
   set type = case when coalesce(amount, 0) < 0 then 'withdrawal' else 'investment' end
 where type is null or btrim(type::text) = '';

update public.partner_transactions
   set transaction_date = date
 where transaction_date is null and date is not null;

update public.partner_transactions
   set date = transaction_date
 where date is null and transaction_date is not null;

-- পুরনো অমিল মান স্বাভাবিক করা (নতুন check constraint বসানোর আগে):
-- মাধ্যমের পরিচিত রূপগুলো অ্যাপের মানে আনা হয়; অচেনা মান NULL করা হয়
-- (লেনদেনের অঙ্ক/নোট অক্ষত থাকে, শুধু মাধ্যমের ঘর খালি হয়)।
update public.partner_transactions
   set payment_method = case lower(btrim(payment_method::text))
     when 'cash' then 'cash'
     when 'bkash' then 'bkash'
     when 'b-kash' then 'bkash'
     when 'nagad' then 'nagad'
     when 'bank' then 'bank'
     when 'bank_transfer' then 'bank'
     when 'bank transfer' then 'bank'
     else null
   end
 where payment_method is not null
   and payment_method::text not in ('cash', 'bkash', 'nagad', 'bank');

update public.partner_transactions
   set type = case lower(btrim(type::text))
     when 'investment' then 'investment'
     when 'deposit' then 'investment'
     when 'withdrawal' then 'withdrawal'
     when 'withdraw' then 'withdrawal'
     else case when coalesce(amount, 0) < 0 then 'withdrawal' else 'investment' end
   end
 where type::text not in ('investment', 'withdrawal');

-- ৩) NOT NULL শিথিল + default (যাতে কোনো আকারের insert-ই না আটকায়) --------
do $$
declare
  c text;
begin
  foreach c in array array['business_id', 'type', 'payment_method', 'transaction_date', 'date'] loop
    begin
      execute format('alter table public.partner_transactions alter column %I drop not null', c);
    exception when others then
      raise notice 'partner_transactions.% NOT NULL শিথিল বাদ: %', c, sqlerrm;
    end;
  end loop;
  execute 'alter table public.partner_transactions alter column type set default ''investment''';
  execute 'alter table public.partner_transactions alter column payment_method set default ''cash''';
  execute 'alter table public.partner_transactions alter column transaction_date set default current_date';
  execute 'alter table public.partner_transactions alter column date set default current_date';
end $$;

-- ৪) payment_method / type-এর পুরনো check constraint সরিয়ে সঠিক মানসহ
--    পুনঃস্থাপন। শুধু ওই দুই কলামের check constraint-ই ছোঁয়া হয়;
--    অন্য constraint (যেমন amount) অক্ষত থাকে।
do $$
declare
  r record;
begin
  for r in
    select con.conname
      from pg_constraint con
      join pg_class rel on rel.oid = con.conrelid
      join pg_namespace nsp on nsp.oid = rel.relnamespace
     where nsp.nspname = 'public'
       and rel.relname = 'partner_transactions'
       and con.contype = 'c'
       and pg_get_constraintdef(con.oid) ~* '(payment_method|type)'
  loop
    execute format('alter table public.partner_transactions drop constraint if exists %I', r.conname);
  end loop;

  begin
    execute 'alter table public.partner_transactions
             add constraint partner_transactions_payment_method_check
             check (payment_method is null or payment_method in (''cash'', ''bkash'', ''nagad'', ''bank''))';
  exception when others then
    raise notice 'payment_method check constraint বসেনি (তবু insert আটকাবে না): %', sqlerrm;
  end;

  begin
    execute 'alter table public.partner_transactions
             add constraint partner_transactions_type_check
             check (type is null or type in (''investment'', ''withdrawal''))';
  exception when others then
    raise notice 'type check constraint বসেনি (তবু insert আটকাবে না): %', sqlerrm;
  end;
end $$;

create index if not exists partner_transactions_partner_date_idx
  on public.partner_transactions (partner_id, transaction_date);
create index if not exists partner_transactions_business_date_idx
  on public.partner_transactions (business_id, transaction_date);

-- ৫) RLS: parent-ভিত্তিক policy নিশ্চিত (SQL ০২/০৯-এর pattern) -------------
-- permissive policy OR হয়, তাই এটি যোগ করলে আগের অনুমতি কমে না;
-- মালিক/অনুমোদিত স্টাফ নিজের ব্যবসার পার্টনারের লেনদেন insert করতে
-- পারবেন, অন্যেরটা নয়।
do $$
begin
  execute 'alter table public.partner_transactions enable row level security';
  if to_regprocedure('public.app_is_approved()') is not null
     and to_regprocedure('public.app_accessible_business_ids()') is not null
     and to_regclass('public.partners') is not null then
    execute 'drop policy if exists hisabpati_parent_scope_all on public.partner_transactions';
    execute
      'create policy hisabpati_parent_scope_all on public.partner_transactions '
      'for all to authenticated '
      'using (public.app_is_approved() and ('
      '  partner_id in (select id from public.partners '
      '                 where business_id in (select public.app_accessible_business_ids()))'
      '  or business_id in (select public.app_accessible_business_ids()))) '
      'with check (public.app_is_approved() and ('
      '  partner_id in (select id from public.partners '
      '                 where business_id in (select public.app_accessible_business_ids()))'
      '  or business_id in (select public.app_accessible_business_ids())))';
  elsif to_regclass('public.partners') is not null
        and to_regclass('public.businesses') is not null then
    execute 'drop policy if exists partner_transactions_owner_any_business on public.partner_transactions';
    execute
      'create policy partner_transactions_owner_any_business on public.partner_transactions '
      'for all to authenticated '
      'using (partner_id in (select p.id from public.partners p '
      '        join public.businesses b on b.id = p.business_id '
      '        where b.owner_id = auth.uid())) '
      'with check (partner_id in (select p.id from public.partners p '
      '        join public.businesses b on b.id = p.business_id '
      '        where b.owner_id = auth.uid()))';
  else
    raise notice 'partners/businesses টেবিল বা RLS function নেই — partner_transactions-এর RLS বাদ গেল; আগের SQL চালিয়ে এই ফাইল আবার চালান।';
  end if;
end $$;

-- ৬) একই ধরনের বাধা: loans / loan_payments-এর payment_method ---------------
do $$
declare
  t text;
  r record;
begin
  foreach t in array array['loans', 'loan_payments'] loop
    if to_regclass('public.' || t) is null then
      continue;
    end if;
    if not exists (select 1 from information_schema.columns
                   where table_schema = 'public' and table_name = t
                     and column_name = 'payment_method') then
      continue;
    end if;
    -- payment_method enum হলে আগে text (btrim এরর এড়াতে);
    -- আগে ওই কলামের check constraint সরানো হয় (নিচে আবার বসবে)
    for r in
      select con.conname
        from pg_constraint con
        join pg_class rel on rel.oid = con.conrelid
        join pg_namespace nsp on nsp.oid = rel.relnamespace
       where nsp.nspname = 'public'
         and rel.relname = t
         and con.contype = 'c'
         and pg_get_constraintdef(con.oid) ~* 'payment_method'
    loop
      execute format('alter table public.%I drop constraint if exists %I', t, r.conname);
    end loop;
    begin
      if exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = t
                   and column_name = 'payment_method' and udt_name <> 'text') then
        execute format('alter table public.%I alter column payment_method drop default', t);
        execute format('alter table public.%I alter column payment_method type text using payment_method::text', t);
      end if;
    end;
    execute format(
      'update public.%I set payment_method = case lower(btrim(payment_method::text)) '
      'when ''cash'' then ''cash'' when ''bkash'' then ''bkash'' '
      'when ''b-kash'' then ''bkash'' when ''nagad'' then ''nagad'' '
      'when ''bank'' then ''bank'' when ''bank_transfer'' then ''bank'' '
      'when ''bank transfer'' then ''bank'' else null end '
      'where payment_method is not null '
      'and payment_method::text not in (''cash'', ''bkash'', ''nagad'', ''bank'')', t);
    for r in
      select con.conname
        from pg_constraint con
        join pg_class rel on rel.oid = con.conrelid
        join pg_namespace nsp on nsp.oid = rel.relnamespace
       where nsp.nspname = 'public'
         and rel.relname = t
         and con.contype = 'c'
         and pg_get_constraintdef(con.oid) ~* 'payment_method'
    loop
      execute format('alter table public.%I drop constraint if exists %I', t, r.conname);
    end loop;
    begin
      execute format('alter table public.%I add constraint %I '
                     'check (payment_method is null or payment_method in (''cash'', ''bkash'', ''nagad'', ''bank''))',
                     t, t || '_payment_method_check');
    exception when others then
      raise notice '%.payment_method check constraint বসেনি: %', t, sqlerrm;
    end;
  end loop;
end $$;

-- ============================================================================
-- চালানোর পর যাচাই (হাতে পরীক্ষা করুন)
--  ১) কোনো এরর ছাড়া শেষ হয়েছে কিনা (notice থাকলে পড়ে দেখুন)।
--  ২) অ্যাপে পার্টনারের বিনিয়োগ ব্যাংক মাধ্যমে সেভ হয় কিনা, মাধ্যম
--     "ব্যাংক" দেখায় কিনা; উত্তোলনও সেভ হয় কিনা।
--  ৩) ডিপো মোডে পার্টনার পেজে "ডিপো মোডের লাভ" আর সাধারণ মোডে
--     "সাধারণ মোডের লাভ" আলাদা অঙ্ক দেখায় কিনা।
-- ============================================================================
