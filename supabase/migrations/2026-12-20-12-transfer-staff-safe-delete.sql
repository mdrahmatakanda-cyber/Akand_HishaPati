-- ============================================================================
-- 2026-12-20-12-transfer-staff-safe-delete.sql
-- ট্রান্সফার ইতিহাস + স্টাফ/পদবী safe delete-এর ডাটাবেস অংশ
-- ============================================================================
-- কী: ১) সংশ্লিষ্ট টেবিলে deleted_at নিশ্চিত করা (SQL ১১-এ বেশিরভাগ
--        এসেছে; এখানে আবার idempotentভাবে — ১১ বাদ গেলেও চলবে)।
--     ২) app_staff_business_ids(): মোছা (deleted_at) স্টাফের ব্যবসা
--        পরিধি বন্ধ — স্টাফ মুছলেই RLS স্তরেও অ্যাক্সেস কাটবে।
--     ৩) স্টাফ ইমেইলের unique index partial করা (শুধু সক্রিয় row):
--        মোছা স্টাফের ইমেইল দিয়ে আবার স্টাফ যোগ করা যাবে, আর
--        সক্রিয়দের মধ্যে ডুপ্লিকেট আগের মতোই আটকাবে।
--     ৪) পদবীর নামের partial unique index (সক্রিয় row-তে একই
--        ব্যবসায় একই নাম দুইবার নয়; মোছা পদবীর নাম আবার নেওয়া যাবে)।
-- নিয়ম: পুরোপুরি idempotent, কোনো ডাটা মুছবে না। SQL ০১–১১-এর পর
-- চালাতে হবে (হিসাবপাতির প্রজেক্টে আছেন কিনা আগে দেখে নিন)।
-- ============================================================================

-- ১) deleted_at নিশ্চিতকরণ (টেবিল থাকলেই)
do $$
declare
  t text;
begin
  foreach t in array array[
    'staff_members','custom_roles','depot_dealer_ledger',
    'depot_transfers','depot_transfer_items','officer_transactions'
  ] loop
    if to_regclass('public.' || t) is not null then
      execute format('alter table public.%I add column if not exists deleted_at timestamptz', t);
    else
      raise notice '% টেবিল নেই — deleted_at বাদ গেল (আগের SQL চালিয়ে আবার চালান)।', t;
    end if;
  end loop;
end $$;

-- ২) মোছা স্টাফের ব্যবসা-পরিধি বন্ধ (SQL ০৪-এর function হালনাগাদ)
do $$
begin
  if to_regclass('public.staff_members') is null then
    raise notice 'staff_members টেবিল নেই — app_staff_business_ids হালনাগাদ বাদ গেল।';
    return;
  end if;
  execute $fn$
    create or replace function public.app_staff_business_ids()
    returns setof uuid
    language sql stable security definer set search_path = public
    as $body$
      select business_id from public.staff_members
      where business_id is not null
        and deleted_at is null
        and coalesce(lower(trim(status::text)), '') in ('active', 'approved', '')
        and (
          user_id = auth.uid()
          or (email is not null and lower(email::text) = lower(coalesce(auth.jwt() ->> 'email', '')))
        )
    $body$
  $fn$;
  execute 'revoke all on function public.app_staff_business_ids() from public';
  execute 'grant execute on function public.app_staff_business_ids() to authenticated';
end $$;

-- ৩) স্টাফ ইমেইল unique index partial করা।
--    আগে নতুন partial index, সফল হলে পুরনো full index বাদ —
--    ব্যর্থ হলে (সক্রিয় ডুপ্লিকেট থাকলে) পুরনোটাই বহাল থাকে।
do $$
begin
  if to_regclass('public.staff_members') is null then
    raise notice 'staff_members টেবিল নেই — ইমেইল index বাদ গেল।';
    return;
  end if;
  begin
    execute 'create unique index if not exists staff_members_business_email_active_unique_idx
             on public.staff_members (business_id, lower(email::text))
             where email is not null and email <> '''' and deleted_at is null';
    execute 'drop index if exists public.staff_members_business_email_unique_idx';
  exception when others then
    raise notice 'স্টাফ ইমেইলের partial unique index তৈরি হয়নি (সম্ভবত সক্রিয় ডুপ্লিকেট ইমেইল আছে): %', sqlerrm;
  end;
end $$;

-- ৪) পদবীর নাম partial unique (সক্রিয় row-তে)
do $$
begin
  if to_regclass('public.custom_roles') is null then
    raise notice 'custom_roles টেবিল নেই — পদবী index বাদ গেল।';
    return;
  end if;
  begin
    execute 'create unique index if not exists custom_roles_business_name_active_unique_idx
             on public.custom_roles (business_id, upper(name::text))
             where name is not null and deleted_at is null';
  exception when others then
    raise notice 'পদবীর partial unique index তৈরি হয়নি (সম্ভবত একই নামে দুটি সক্রিয় পদবী আছে): %', sqlerrm;
  end;
end $$;
