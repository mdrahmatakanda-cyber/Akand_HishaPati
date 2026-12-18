-- ============================================================================
-- 2026-12-18-04-staff-rls.sql — ধাপ ৪ (লগইন/স্টাফ/নিরাপত্তা: C-9, M-27, M-28)
-- ============================================================================
-- সতর্কতা: এটি প্রস্তাবিত খসড়া — Supabase-এ এখনো চালানো হয়নি।
-- লাইভ RLS policy স্যান্ডবক্স থেকে দেখা যায়নি, তাই চালানোর আগে নিচের
-- "আগে যাচাই" query-গুলো চালিয়ে বর্তমান অবস্থা দেখে নিতে হবে।
-- Hazrat-এর অনুমতির পর Supabase Dashboard-এর SQL Editor-এ চালাতে হবে।
--
-- ⚠️ সবচেয়ে গুরুত্বপূর্ণ ঝুঁকি: Postgres-এ permissive policy গুলো OR হয়।
-- লাইভে যদি আগের কোনো ঢিলা policy থাকে (যেমন using (true) বা
-- "Enable all access for authenticated users"), তাহলে এই ফাইলের কড়া
-- policy যোগ হলেও ঢিলাটা দিয়ে সবাই সব দেখতে পারবে। তাই:
--   ১) আগে যাচাই query (ক) চালিয়ে সব policy দেখুন।
--   ২) ঢিলা policy থাকলে সেগুলো drop করতে হবে (নিচে মন্তব্যে উদাহরণ)।
--   ৩) তারপর এই ফাইল চালান, তারপর মালিক ও একজন স্টাফ দিয়ে লগইন করে
--      পরীক্ষা করুন (মালিক সব দেখেন, স্টাফ শুধু নিজের ব্যবসা)।
-- এই ফাইল নিজে কোনো পুরনো policy drop করে না (নাম জানা নেই বলে),
-- শুধু নিজের hisabpati_* policy গুলো drop-if-exists করে আবার বানায় —
-- অর্থাৎ ফাইলটি আবার চালালেও এরর হবে না (idempotent), ডাটা মুছবে না।
--
-- ক্রম: 01 → 02 → 03 → 04 (এই ফাইল) → 05। 02-এর owner policy-গুলোর
-- পাশাপাশি এগুলো চলবে (OR) — মালিকের অ্যাক্সেস কমবে না, স্টাফের বাড়বে।
-- ============================================================================

-- ----------------------------------------------------------------------------
-- আগে যাচাই (শুধু পড়া — আলাদা করে চালান, ফলাফল দেখুন)
-- ----------------------------------------------------------------------------
-- (ক) বর্তমান সব RLS policy:
-- select schemaname, tablename, policyname, cmd, roles, qual, with_check
-- from pg_policies where schemaname = 'public' order by tablename, policyname;
--
-- (খ) কোন টেবিলে RLS চালু/বন্ধ:
-- select relname, relrowsecurity from pg_class
-- where relnamespace = 'public'::regnamespace and relkind = 'r' order by relname;
--
-- (গ) profiles / staff_members-এর বর্তমান কলাম:
-- select table_name, column_name, data_type from information_schema.columns
-- where table_schema = 'public' and table_name in ('profiles','staff_members','custom_roles')
-- order by table_name, ordinal_position;
--
-- (ঘ) একই ব্যবসায় একই ইমেইলের স্টাফ ডুপ্লিকেট আছে কিনা:
-- select business_id, lower(email), count(*) from public.staff_members
-- where email is not null group by 1, 2 having count(*) > 1;
--
-- (ঙ) status-এর বর্তমান মানগুলো:
-- select status, count(*) from public.profiles group by 1;
-- select status, count(*) from public.staff_members group by 1;
--
-- ঢিলা policy পেলে drop-এর উদাহরণ (নাম মিলিয়ে, সাবধানে):
-- drop policy if exists "Enable all access for authenticated users" on public.profiles;
-- ============================================================================

-- ----------------------------------------------------------------------------
-- ০) টেবিল না থাকলে তৈরি (লাইভে staff_members/custom_roles ছিল না —
--    2026-12-18 এরর 42P01-এর পর যোগ করা; থাকলে কিছু বদলাবে না)
-- ----------------------------------------------------------------------------
create table if not exists public.staff_members (
  id uuid primary key default gen_random_uuid(),
  business_id uuid references public.businesses(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  name text,
  phone text,
  email text,
  role text,
  status text default 'Pending',
  join_date date,
  created_at timestamptz default now()
);
create table if not exists public.custom_roles (
  id uuid primary key default gen_random_uuid(),
  business_id uuid references public.businesses(id) on delete cascade,
  name text,
  permissions jsonb not null default '{}'::jsonb,
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz default now()
);

-- ----------------------------------------------------------------------------
-- ১) যোগসূত্রের কলাম: staff_members.user_id, profiles.email
--    কোড দুটো ছাড়াও চলে (ইমেইল-মিল fallback), থাকলে যোগসূত্র শক্ত হয়।
-- ----------------------------------------------------------------------------
alter table public.staff_members
  add column if not exists user_id uuid references auth.users(id) on delete set null;
alter table public.profiles
  add column if not exists email text;
alter table public.custom_roles
  add column if not exists permissions jsonb not null default '{}'::jsonb,
  add column if not exists settings jsonb not null default '{}'::jsonb;

-- পুরনো row-তে ইমেইল/user_id পূরণ (শুধু খালি থাকলে)
update public.profiles p
set email = u.email
from auth.users u
where u.id = p.id and (p.email is null or p.email = '');

update public.staff_members s
set user_id = u.id
from auth.users u
where s.user_id is null
  and s.email is not null
  and lower(s.email) = lower(u.email);

create index if not exists staff_members_user_id_idx
  on public.staff_members (user_id);
create index if not exists staff_members_business_email_idx
  on public.staff_members (business_id, lower(email));

-- একই ব্যবসায় একই ইমেইল দুইবার নয় — ডুপ্লিকেট থাকলে index তৈরি ব্যর্থ
-- হবে বলে DO block-এ সতর্কবার্তা দিয়ে এগিয়ে যাওয়া হয় (আগে যাচাই (ঘ))।
do $$
begin
  create unique index if not exists staff_members_business_email_unique_idx
    on public.staff_members (business_id, lower(email))
    where email is not null and email <> '';
exception when others then
  raise notice 'staff_members unique email index তৈরি হয়নি (সম্ভবত ডুপ্লিকেট ইমেইল আছে): %', sqlerrm;
end $$;

-- ----------------------------------------------------------------------------
-- ২) সাহায্যকারী function (security definer — RLS recursion এড়াতে।
--    এগুলো শুধু বর্তমান ইউজারের নিজের পরিধি ফেরত দেয়, অন্যের তথ্য নয়।)
-- ----------------------------------------------------------------------------
create or replace function public.app_owned_business_ids()
returns setof uuid
language sql stable security definer set search_path = public
as $$
  select id from public.businesses where owner_id = auth.uid()
$$;

create or replace function public.app_staff_business_ids()
returns setof uuid
language sql stable security definer set search_path = public
as $$
  select business_id from public.staff_members
  where business_id is not null
    and coalesce(lower(trim(status)), '') in ('active', 'approved', '')
    and (
      user_id = auth.uid()
      or (email is not null and lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')))
    )
$$;

create or replace function public.app_accessible_business_ids()
returns setof uuid
language sql stable security definer set search_path = public
as $$
  select public.app_owned_business_ids()
  union
  select public.app_staff_business_ids()
$$;

create or replace function public.app_is_business_owner(p_business_id uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.businesses
    where id = p_business_id and owner_id = auth.uid()
  )
$$;

-- অনুমোদিত কিনা: প্রোফাইল approved, অথবা নিজের ব্যবসা আছে (মালিক),
-- অথবা সক্রিয় স্টাফ যোগসূত্র আছে। rejected/blocked হলে অনুমোদিত নয়।
create or replace function public.app_is_approved()
returns boolean
language sql stable security definer set search_path = public
as $$
  select case
    when exists (
      select 1 from public.profiles
      where id = auth.uid()
        and lower(coalesce(status, '')) in ('rejected', 'blocked')
    ) then false
    else
      exists (select 1 from public.profiles
              where id = auth.uid() and lower(coalesce(status, '')) = 'approved')
      or exists (select 1 from public.app_owned_business_ids())
      or exists (select 1 from public.app_staff_business_ids())
  end
$$;

-- নিজের বর্তমান status (profiles policy-র ভেতরে profiles query করলে
-- RLS recursion হয় বলে security definer function দিয়ে পড়া হয়)
create or replace function public.app_my_profile_status()
returns text
language sql stable security definer set search_path = public
as $$
  select lower(coalesce(status, '')) from public.profiles where id = auth.uid()
$$;

revoke all on function public.app_my_profile_status() from public;
grant execute on function public.app_my_profile_status() to authenticated;
revoke all on function public.app_owned_business_ids() from public;
revoke all on function public.app_staff_business_ids() from public;
revoke all on function public.app_accessible_business_ids() from public;
revoke all on function public.app_is_business_owner(uuid) from public;
revoke all on function public.app_is_approved() from public;
grant execute on function public.app_owned_business_ids() to authenticated;
grant execute on function public.app_staff_business_ids() to authenticated;
grant execute on function public.app_accessible_business_ids() to authenticated;
grant execute on function public.app_is_business_owner(uuid) to authenticated;
grant execute on function public.app_is_approved() to authenticated;

-- ----------------------------------------------------------------------------
-- ৩) businesses: মালিক সব; স্টাফ শুধু নিজের যুক্ত ব্যবসা দেখতে (read) পারবে,
--    বদলাতে/মুছতে পারবে না। নতুন ব্যবসা তৈরি শুধু নিজের নামে ও অনুমোদিত হলে।
-- ----------------------------------------------------------------------------
alter table public.businesses enable row level security;

drop policy if exists hisabpati_businesses_owner_all on public.businesses;
create policy hisabpati_businesses_owner_all on public.businesses
  for all to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

drop policy if exists hisabpati_businesses_staff_read on public.businesses;
create policy hisabpati_businesses_staff_read on public.businesses
  for select to authenticated
  using (id in (select public.app_staff_business_ids()));

-- ----------------------------------------------------------------------------
-- ৪) profiles:
--    - নিজের প্রোফাইল: দেখা ও সাধারণ তথ্য বদলানো যায়, কিন্তু নিজের
--      status নিজে 'approved' করা যায় না (with check-এ status আগেরটাই
--      থাকতে হবে — trigger ছাড়া কলাম-ভিত্তিক বাধা RLS-এ এভাবেই হয়:
--      status বদলাতে হলে মালিকের policy লাগবে)।
--      নোট: এই বাধা থাকলে প্রোফাইল এডিটে status পাঠানো যাবে না —
--      অ্যাপের কোড status পাঠায় না (শুধু name/phone/address/business_id)।
--    - মালিক: নিজের পরিধির pending প্রোফাইল দেখা ও অনুমোদন/প্রত্যাখ্যান
--      (business_id নিজের ব্যবসা, অথবা স্টাফ তালিকার ইমেইল/user_id মিল)।
--    - insert: শুধু নিজের id দিয়ে (সাইনআপ trigger থাকলে সেটা
--      security definer হলে এই policy-র বাইরে চলবে)।
-- ----------------------------------------------------------------------------
alter table public.profiles enable row level security;

drop policy if exists hisabpati_profiles_self_read on public.profiles;
create policy hisabpati_profiles_self_read on public.profiles
  for select to authenticated
  using (id = auth.uid());

drop policy if exists hisabpati_profiles_self_insert on public.profiles;
create policy hisabpati_profiles_self_insert on public.profiles
  for insert to authenticated
  with check (id = auth.uid() and lower(coalesce(status, 'pending')) = 'pending');

drop policy if exists hisabpati_profiles_self_update on public.profiles;
create policy hisabpati_profiles_self_update on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (
    id = auth.uid()
    and lower(coalesce(status, '')) = coalesce(public.app_my_profile_status(), '')
    and (
      business_id is null
      or business_id in (select public.app_accessible_business_ids())
    )
  );

drop policy if exists hisabpati_profiles_owner_scope_read on public.profiles;
create policy hisabpati_profiles_owner_scope_read on public.profiles
  for select to authenticated
  using (
    business_id in (select public.app_owned_business_ids())
    or id in (
      select s.user_id from public.staff_members s
      where s.user_id is not null
        and s.business_id in (select public.app_owned_business_ids())
    )
    or (
      email is not null
      and lower(email) in (
        select lower(s.email) from public.staff_members s
        where s.email is not null
          and s.business_id in (select public.app_owned_business_ids())
      )
    )
  );

drop policy if exists hisabpati_profiles_owner_approve on public.profiles;
create policy hisabpati_profiles_owner_approve on public.profiles
  for update to authenticated
  using (
    id <> auth.uid()
    and (
      business_id in (select public.app_owned_business_ids())
      or id in (
        select s.user_id from public.staff_members s
        where s.user_id is not null
          and s.business_id in (select public.app_owned_business_ids())
      )
      or (
        email is not null
        and lower(email) in (
          select lower(s.email) from public.staff_members s
          where s.email is not null
            and s.business_id in (select public.app_owned_business_ids())
        )
      )
    )
  )
  with check (
    id <> auth.uid()
    and lower(coalesce(status, '')) in ('approved', 'rejected', 'blocked', 'pending')
    and (
      business_id is null
      or business_id in (select public.app_owned_business_ids())
    )
  );

-- ----------------------------------------------------------------------------
-- ৫) staff_members ও custom_roles: শুধু ব্যবসার মালিক বদলাতে পারবেন;
--    স্টাফ নিজের row ও নিজের ব্যবসার রোল দেখতে পারবেন (রোল পড়ার জন্য)।
--    OWNER রোলের স্টাফ row অন্য কেউ বানাতে পারবে না (মালিকও UI থেকে
--    দিতে পারেন না — কোডে আটকানো; এখানে মালিকের জন্য খোলা রাখা হলো
--    যাতে দরকারে SQL দিয়ে সহ-মালিক করা যায়)।
-- ----------------------------------------------------------------------------
alter table public.staff_members enable row level security;

drop policy if exists hisabpati_staff_owner_all on public.staff_members;
create policy hisabpati_staff_owner_all on public.staff_members
  for all to authenticated
  using (business_id in (select public.app_owned_business_ids()))
  with check (business_id in (select public.app_owned_business_ids()));

drop policy if exists hisabpati_staff_self_read on public.staff_members;
create policy hisabpati_staff_self_read on public.staff_members
  for select to authenticated
  using (
    user_id = auth.uid()
    or (email is not null and lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')))
  );

alter table public.custom_roles enable row level security;

drop policy if exists hisabpati_roles_owner_all on public.custom_roles;
create policy hisabpati_roles_owner_all on public.custom_roles
  for all to authenticated
  using (business_id in (select public.app_owned_business_ids()))
  with check (business_id in (select public.app_owned_business_ids()));

drop policy if exists hisabpati_roles_staff_read on public.custom_roles;
create policy hisabpati_roles_staff_read on public.custom_roles
  for select to authenticated
  using (business_id in (select public.app_staff_business_ids()));

-- ----------------------------------------------------------------------------
-- ৬) ব্যবসা-ভিত্তিক মূল টেবিল: অনুমোদিত মালিক/স্টাফ শুধু নিজের পরিধির
--    ব্যবসার row দেখতে/লিখতে পারবে। টেবিল বা business_id কলাম না থাকলে
--    ওই টেবিল বাদ যাবে (notice আসবে) — ফাইল থামবে না।
--    নোট: রোল-ভিত্তিক স্ক্রিন-অনুমতি (কোন স্টাফ রিপোর্ট দেখবে) অ্যাপের
--    UI স্তরে; RLS স্তরে পরিধি হলো ব্যবসা। টেবিল-ভিত্তিক রোল বাধা
--    চাইলে পরে আলাদা policy লাগবে।
-- ----------------------------------------------------------------------------
do $$
declare
  t text;
  tables text[] := array[
    'products','categories','companies','customers','suppliers','dealers',
    'employees','sales','purchases','expenses','cashbox_transactions',
    'partners','depots','depot_transfers','dealer_transfers',
    'internal_transfers','depot_dealer_ledger','depot_company_ledger',
    'bonus_entries','officer_transactions','officer_roles',
    'expired_items','warranty_records','markets','market_shops',
    'notifications'
  ];
begin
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
end $$;

-- ----------------------------------------------------------------------------
-- ৭) parent-এর মাধ্যমে যুক্ত টেবিল (নিজের business_id নেই):
--    partner_transactions → partners, sale_items → sales,
--    bonus_items → bonus_entries, depot_transfer_items → depot_transfers
--    (শেষেরটি 05 ফাইলে তৈরি হয়; টেবিল না থাকলে বাদ যাবে)।
-- ----------------------------------------------------------------------------
do $$
declare
  r record;
begin
  for r in
    select * from (values
      ('partner_transactions', 'partner_id', 'partners'),
      ('sale_items', 'sale_id', 'sales'),
      ('purchase_items', 'purchase_id', 'purchases'),
      ('bonus_items', 'bonus_entry_id', 'bonus_entries'),
      ('depot_transfer_items', 'transfer_id', 'depot_transfers')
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
      raise notice 'parent-এ business_id নেই, বাদ: % (05 ফাইলে আলাদা policy আছে)', r.child;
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
end $$;

-- ----------------------------------------------------------------------------
-- চালানোর পর যাচাই (মন্তব্য — হাতে পরীক্ষা করুন)
-- ----------------------------------------------------------------------------
-- ১) মালিক লগইন: সব ব্যবসা/ডাটা আগের মতো দেখা যায় কিনা।
-- ২) স্টাফ লগইন: শুধু মালিকের যুক্ত ব্যবসা; অন্য ব্যবসার ডাটা নয়;
--    অ্যাপ অ্যাক্সেস পেজ খোলে না; নিজের status বদলানো যায় না।
-- ৩) pending ইউজার: কোনো ব্যবসার ডাটা পড়তে পারে না।
-- ৪) Supabase Auth সেটিংস: Site URL ও Redirect URL-এ লাইভ ঠিকানা
--    (https://akand-hishapati.pages.dev/) আছে কিনা — রিসেট লিংকের জন্য
--    আবশ্যক, এই SQL দিয়ে তা বদলানো যায় না।
-- ============================================================================
