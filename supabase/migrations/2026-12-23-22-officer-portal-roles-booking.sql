-- ============================================================================
-- 2026-12-23-22-officer-portal-roles-booking.sql — SQL ২২ (2026-12-23)
-- SQL ১৭/২০/২১-এর পর চালান। Idempotent, ডাটা মোছে না, enum তুলনা ::text-এ।
--   ১. রোলভিত্তিক অনুমতি (role_permissions) + app_has_permission নতুন নিয়ম:
--      OWNER সবসময় সব; ব্যক্তিগত অনুমতি থাকলে সেটাই; না থাকলে রোলের
--      অনুমতি; না থাকলে নিচের চূড়ান্ত তালিকায় ওই রোলের key হলেই true।
--   ২. অফিসার: দিন শুরু, লোকেশন, পণ্য বুকিং (৩ দিন, এক পণ্যে একজনেরই
--      active বুকিং), আদায় আবেদন, রিটার্ন/ড্যামেজ আবেদন, ড্যাশবোর্ড।
--   ৩. মালিক/অনুমতিপ্রাপ্ত ম্যানেজারের সিদ্ধান্তেই আদায়/রিটার্ন হিসাবে ওঠে।
--   ৪. অফিসার পোর্টাল বাড়তি তথ্যসহ; অর্ডারে অন্যের বুকিং থাকলে আটকায়,
--      অর্ডার অনুমোদনে নিজের বুকিং consumed হয়।
-- সব লেখা RPC দিয়ে; নতুন টেবিলে অফিসার/পার্টনার সরাসরি ঢুকতে পারবেন না।
-- ============================================================================

-- অনুমতির চূড়ান্ত key তালিকা (রোল অনুযায়ী) ----------------------------------
create or replace function public.app_default_permission_keys(p_role text)
returns text[]
language sql immutable set search_path = public
as $$
  select case upper(coalesce(p_role, ''))
    when 'OFFICER' then array[
      'officer_dashboard','officer_dealers','officer_products',
      'officer_companies','officer_day_start','officer_location',
      'officer_booking','officer_orders','officer_create_order',
      'officer_collections','officer_create_collection','officer_returns',
      'officer_create_return','officer_damage','officer_commission',
      'officer_target']
    when 'MANAGER' then array[
      'manager_view_pending','manager_approve_orders',
      'manager_approve_collections','manager_approve_returns',
      'manager_cancel_booking','manager_view_locations',
      'manager_view_audit','manager_set_target']
    when 'PARTNER' then array[
      'partner_own','partner_summary','partner_daily',
      'partner_invest_request','partner_document','partner_id_card']
    else array[]::text[]
  end
$$;
revoke all on function public.app_default_permission_keys(text) from public;

-- ১) রোলভিত্তিক অনুমতির টেবিল -------------------------------------------------
create table if not exists public.role_permissions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  role text not null,
  permissions jsonb not null default '{}'::jsonb,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  deleted_at timestamptz
);
alter table public.role_permissions
  add column if not exists permissions jsonb not null default '{}'::jsonb,
  add column if not exists created_at timestamptz default now(),
  add column if not exists updated_at timestamptz default now(),
  add column if not exists deleted_at timestamptz;
do $$
begin
  create unique index if not exists role_permissions_business_role_idx
    on public.role_permissions (business_id, (upper(role::text)))
    where deleted_at is null;
exception when others then
  raise notice 'role_permissions unique index হয়নি (ডুপ্লিকেট থাকতে পারে): %', sqlerrm;
end $$;

-- ১) app_has_permission: ব্যক্তিগত > রোলের > চূড়ান্ত তালিকার default --------
create or replace function public.app_has_permission(p_business_id uuid, p_key text)
returns boolean
language plpgsql stable security definer set search_path = public
as $$
declare
  v_staff public.staff_members;
  v_role text;
  v_role_perms jsonb;
begin
  if public.app_my_role(p_business_id) = 'OWNER' then return true; end if;
  v_staff := public.app_my_staff(p_business_id);
  if v_staff.id is null then return false; end if;
  v_role := upper(coalesce(v_staff.role::text, ''));
  -- ব্যক্তিগত অনুমতিতে key থাকলে সেটাই চূড়ান্ত।
  if coalesce(v_staff.permissions, '{}'::jsonb) ? p_key
     and jsonb_typeof(v_staff.permissions -> p_key) = 'boolean' then
    return (v_staff.permissions ->> p_key)::boolean;
  end if;
  -- রোলের অনুমতিতে key থাকলে সেটাই।
  select rp.permissions into v_role_perms
    from public.role_permissions rp
   where rp.business_id = p_business_id
     and upper(rp.role::text) = v_role
     and rp.deleted_at is null
   order by rp.updated_at desc nulls last, rp.created_at desc nulls last
   limit 1;
  if v_role_perms is not null and v_role_perms ? p_key
     and jsonb_typeof(v_role_perms -> p_key) = 'boolean' then
    return (v_role_perms ->> p_key)::boolean;
  end if;
  -- না থাকলে চূড়ান্ত তালিকায় ওই রোলের key হলেই true, অন্য key false।
  return p_key = any (public.app_default_permission_keys(v_role));
end $$;
revoke all on function public.app_has_permission(uuid, text) from public;
grant execute on function public.app_has_permission(uuid, text) to authenticated;

-- ২) রোলের অনুমতি পড়া (মালিক/ম্যানেজার) ও বসানো (শুধু মালিক) ----------------
create or replace function public.app_get_role_permissions(p_business_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_role text;
  v_key text;
  v_stored jsonb;
  v_one jsonb;
  v_result jsonb := '{}'::jsonb;
begin
  if public.app_my_role(p_business_id) not in ('OWNER', 'MANAGER') then
    raise exception 'রোলের অনুমতি শুধু মালিক বা ম্যানেজার দেখতে পারবেন';
  end if;
  foreach v_role in array array['OFFICER', 'MANAGER', 'PARTNER'] loop
    select rp.permissions into v_stored
      from public.role_permissions rp
     where rp.business_id = p_business_id
       and upper(rp.role::text) = v_role
       and rp.deleted_at is null
     order by rp.updated_at desc nulls last, rp.created_at desc nulls last
     limit 1;
    v_one := '{}'::jsonb;
    foreach v_key in array public.app_default_permission_keys(v_role) loop
      v_one := v_one || jsonb_build_object(v_key,
        case when v_stored is not null and v_stored ? v_key
                  and jsonb_typeof(v_stored -> v_key) = 'boolean'
             then (v_stored ->> v_key)::boolean else true end);
    end loop;
    v_result := v_result || jsonb_build_object(v_role, v_one);
  end loop;
  return v_result;
end $$;

create or replace function public.app_set_role_permission(
  p_business_id uuid, p_role text, p_key text, p_value boolean
) returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_role text := upper(trim(coalesce(p_role, '')));
  v_id uuid;
begin
  if public.app_my_role(p_business_id) <> 'OWNER' then
    raise exception 'রোলের অনুমতি শুধু মূল মালিকই বদলাতে পারবেন';
  end if;
  if v_role not in ('OFFICER', 'MANAGER', 'PARTNER') then
    raise exception 'রোল ঠিক দিন (OFFICER/MANAGER/PARTNER)';
  end if;
  if not (p_key = any (public.app_default_permission_keys(v_role))) then
    raise exception 'এই অনুমতিটি % রোলের নয়', v_role;
  end if;
  update public.role_permissions
     set permissions = coalesce(permissions, '{}'::jsonb)
                       || jsonb_build_object(p_key, coalesce(p_value, false)),
         updated_at = now()
   where id = (select id from public.role_permissions
                where business_id = p_business_id
                  and upper(role::text) = v_role and deleted_at is null
                order by updated_at desc nulls last, created_at desc nulls last
                limit 1)
  returning id into v_id;
  if v_id is null then
    insert into public.role_permissions (business_id, role, permissions)
    values (p_business_id, v_role,
            jsonb_build_object(p_key, coalesce(p_value, false)))
    returning id into v_id;
  end if;
  perform public.app_audit(p_business_id, 'role_permission_set',
    'role_permission', v_id::text,
    jsonb_build_object('role', v_role, 'key', p_key,
                       'value', coalesce(p_value, false)));
end $$;

-- অফিসার শনাক্তকরণ: SQL ২১-এর মতো যুক্ত রেকর্ড আগে ---------------------------
create or replace function public.app_my_officer_staff()
returns public.staff_members
language plpgsql stable security definer set search_path = public
as $$
declare v_staff public.staff_members;
begin
  select s.* into v_staff
  from public.staff_members s
  left join public.profiles pr on pr.id = auth.uid()
  where s.deleted_at is null
    and upper(coalesce(s.role::text, '')) = 'OFFICER'
    and coalesce(lower(trim(s.status::text)), '') in ('active', 'approved', '')
    and (s.user_id = auth.uid()
         or (s.email is not null and lower(s.email::text) = lower(coalesce(auth.jwt() ->> 'email', ''))))
  order by (s.partner_id is not null or s.officer_id is not null) desc,
           (s.user_id = auth.uid()) desc,
           (s.business_id = pr.business_id) desc,
           s.created_at desc nulls last
  limit 1;
  if v_staff.id is null or v_staff.officer_id is null then
    raise exception 'অফিসারের রেকর্ড যুক্ত নেই';
  end if;
  return v_staff;
end $$;
revoke all on function public.app_my_officer_staff() from public;

-- আদায় অনুমোদনে লাগবে এমন ঘর (টেবিল থাকলে) ----------------------------------
do $$
begin
  if to_regclass('public.due_payments') is not null then
    alter table public.due_payments
      add column if not exists officer_id uuid,
      add column if not exists payment_method text,
      add column if not exists bank_name text;
  end if;
  if to_regclass('public.depot_dealer_ledger') is not null then
    alter table public.depot_dealer_ledger
      add column if not exists officer_id uuid,
      add column if not exists payment_method text,
      add column if not exists bank_name text;
  end if;
end $$;

-- ৩) নতুন টেবিল ----------------------------------------------------------------
create table if not exists public.officer_day_logs (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  officer_id uuid not null,
  officer_name text,
  staff_member_id uuid,
  log_date date not null default (now() at time zone 'Asia/Dhaka')::date,
  started_at timestamptz not null default now(),
  note text,
  created_at timestamptz default now(),
  deleted_at timestamptz
);

create table if not exists public.officer_locations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  officer_id uuid not null,
  officer_name text,
  staff_member_id uuid,
  latitude numeric,
  longitude numeric,
  address text,
  dealer_id uuid,
  dealer_name text,
  note text,
  created_at timestamptz default now(),
  deleted_at timestamptz
);

create table if not exists public.officer_collections (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  officer_id uuid not null,
  officer_name text,
  staff_member_id uuid,
  dealer_id uuid not null,
  dealer_name text,
  amount numeric not null default 0,
  payment_method text default 'cash',
  bank_name text,
  note text,
  payment_date date not null default (now() at time zone 'Asia/Dhaka')::date,
  status text not null default 'pending',
  decision_reason text,
  decided_by uuid, decided_by_name text, decided_by_role text,
  decided_at timestamptz,
  due_payment_id uuid,
  created_at timestamptz default now(),
  deleted_at timestamptz
);

create table if not exists public.officer_returns (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  officer_id uuid not null,
  officer_name text,
  staff_member_id uuid,
  dealer_id uuid not null,
  dealer_name text,
  kind text not null default 'return',
  items jsonb not null default '[]'::jsonb,
  total_amount numeric not null default 0,
  note text,
  status text not null default 'pending',
  decision_reason text,
  decided_by uuid, decided_by_name text, decided_by_role text,
  decided_at timestamptz,
  created_at timestamptz default now(),
  deleted_at timestamptz
);

create table if not exists public.officer_bookings (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  officer_id uuid not null,
  officer_name text,
  staff_member_id uuid,
  product_id uuid not null,
  product_name text,
  quantity numeric not null default 0,
  dealer_id uuid,
  dealer_name text,
  status text not null default 'active',
  expires_at timestamptz not null default (now() + interval '3 days'),
  decision_reason text,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  deleted_at timestamptz
);

create index if not exists officer_day_logs_business_officer_date_idx
  on public.officer_day_logs (business_id, officer_id, log_date);
do $$
begin
  create unique index if not exists officer_day_logs_one_per_day_idx
    on public.officer_day_logs (business_id, officer_id, log_date)
    where deleted_at is null;
exception when others then
  raise notice 'officer_day_logs unique index হয়নি (একই দিনে ডুপ্লিকেট থাকতে পারে): %', sqlerrm;
end $$;
create index if not exists officer_locations_business_officer_idx
  on public.officer_locations (business_id, officer_id, created_at desc);
create index if not exists officer_collections_business_status_idx
  on public.officer_collections (business_id, (status::text), created_at desc);
create index if not exists officer_returns_business_status_idx
  on public.officer_returns (business_id, (status::text), created_at desc);
create index if not exists officer_bookings_business_status_idx
  on public.officer_bookings (business_id, (status::text), expires_at);
-- এক পণ্যে একটাই active বুকিং (মেয়াদ শেষ হলে RPC আগে expired করে দেয়)।
do $$
begin
  create unique index if not exists officer_bookings_active_product_idx
    on public.officer_bookings (business_id, product_id)
    where status::text = 'active' and deleted_at is null;
exception when others then
  raise notice 'officer_bookings active unique index হয়নি (ডুপ্লিকেট active বুকিং থাকতে পারে): %', sqlerrm;
end $$;

-- ৪) RLS: অফিসার/পার্টনার সরাসরি নয়; মালিক ও অনুমতিপ্রাপ্ত ম্যানেজার পড়বেন।
--    সব লেখা RPC দিয়ে (কোনো insert/update/delete policy নেই)।
do $$
declare
  r record;
begin
  for r in
    select * from (values
      ('role_permissions',    'manager_view_pending'),
      ('officer_day_logs',    'manager_view_locations'),
      ('officer_locations',   'manager_view_locations'),
      ('officer_collections', 'manager_approve_collections'),
      ('officer_returns',     'manager_approve_returns'),
      ('officer_bookings',    'manager_cancel_booking')
    ) as v(tbl, manager_key)
  loop
    execute format('alter table public.%I enable row level security', r.tbl);
    execute format('drop policy if exists hisabpati_partner_officer_block on public.%I', r.tbl);
    execute format(
      'create policy hisabpati_partner_officer_block on public.%I '
      'as restrictive for all to authenticated '
      'using (not public.app_is_partner_or_officer(business_id)) '
      'with check (not public.app_is_partner_or_officer(business_id))', r.tbl);
    execute format('drop policy if exists hisabpati_officer_portal_read on public.%I', r.tbl);
    execute format(
      'create policy hisabpati_officer_portal_read on public.%I '
      'for select to authenticated using ('
      '  public.app_my_role(business_id) = ''OWNER'''
      '  or (public.app_my_role(business_id) = ''MANAGER'''
      '      and public.app_has_permission(business_id, %L)))',
      r.tbl, r.manager_key);
  end loop;
end $$;

-- ৫) দিন শুরু ------------------------------------------------------------------
create or replace function public.app_officer_start_day()
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_staff public.staff_members := public.app_my_officer_staff();
  v_today date := (now() at time zone 'Asia/Dhaka')::date;
  v_name text;
  v_id uuid;
begin
  if not public.app_has_permission(v_staff.business_id, 'officer_day_start') then
    raise exception 'দিন শুরুর অনুমতি বন্ধ আছে';
  end if;
  select id into v_id from public.officer_day_logs
   where business_id = v_staff.business_id and officer_id = v_staff.officer_id
     and log_date = v_today and deleted_at is null
   order by started_at limit 1;
  if v_id is not null then return v_id; end if;
  select coalesce(name, v_staff.name) into v_name
    from public.employees where id = v_staff.officer_id;
  begin
    insert into public.officer_day_logs
      (business_id, officer_id, officer_name, staff_member_id, log_date, started_at)
    values (v_staff.business_id, v_staff.officer_id, v_name, v_staff.id,
            v_today, now())
    returning id into v_id;
  exception when unique_violation then
    select id into v_id from public.officer_day_logs
     where business_id = v_staff.business_id and officer_id = v_staff.officer_id
       and log_date = v_today and deleted_at is null
     order by started_at limit 1;
    return v_id;
  end;
  perform public.app_audit(v_staff.business_id, 'officer_day_started',
    'officer_day_log', v_id::text, jsonb_build_object('log_date', v_today));
  return v_id;
end $$;

-- ৫) লোকেশন পাঠানো -------------------------------------------------------------
create or replace function public.app_officer_post_location(
  p_latitude numeric, p_longitude numeric, p_address text,
  p_dealer_id uuid, p_note text
) returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_staff public.staff_members := public.app_my_officer_staff();
  v_name text;
  v_dealer_name text;
  v_id uuid;
begin
  if not public.app_has_permission(v_staff.business_id, 'officer_location') then
    raise exception 'লোকেশন পাঠানোর অনুমতি বন্ধ আছে';
  end if;
  if p_latitude is not null and (p_latitude < -90 or p_latitude > 90) then
    raise exception 'লোকেশনের অক্ষাংশ ঠিক নয়';
  end if;
  if p_longitude is not null and (p_longitude < -180 or p_longitude > 180) then
    raise exception 'লোকেশনের দ্রাঘিমাংশ ঠিক নয়';
  end if;
  if p_dealer_id is not null then
    select name into v_dealer_name from public.dealers
     where id = p_dealer_id and business_id = v_staff.business_id
       and deleted_at is null;
    if v_dealer_name is null then raise exception 'ডিলার এই ব্যবসার নয়'; end if;
  end if;
  select coalesce(name, v_staff.name) into v_name
    from public.employees where id = v_staff.officer_id;
  insert into public.officer_locations
    (business_id, officer_id, officer_name, staff_member_id, latitude,
     longitude, address, dealer_id, dealer_name, note)
  values (v_staff.business_id, v_staff.officer_id, v_name, v_staff.id,
          p_latitude, p_longitude, nullif(trim(coalesce(p_address, '')), ''),
          p_dealer_id, v_dealer_name, p_note)
  returning id into v_id;
  return v_id;
end $$;

-- ৫) পণ্য বুকিং: মেয়াদ ৩ দিন, এক পণ্যে একজনেরই active বুকিং -----------------
create or replace function public.app_book_product(
  p_product_id uuid, p_quantity numeric, p_dealer_id uuid
) returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_staff public.staff_members := public.app_my_officer_staff();
  v_name text;
  v_product_name text;
  v_dealer_name text;
  v_existing record;
  v_has_existing boolean := false;
  v_qty numeric := round(coalesce(p_quantity, 0));
  v_id uuid;
begin
  if not public.app_has_permission(v_staff.business_id, 'officer_booking') then
    raise exception 'পণ্য বুকিংয়ের অনুমতি বন্ধ আছে';
  end if;
  if v_qty <= 0 then raise exception 'বুকিংয়ের পরিমাণ দিন'; end if;
  select name into v_product_name from public.products
   where id = p_product_id and business_id = v_staff.business_id
     and deleted_at is null;
  if v_product_name is null then raise exception 'পণ্যটি এই ব্যবসার নয়'; end if;
  if p_dealer_id is not null then
    select name into v_dealer_name from public.dealers
     where id = p_dealer_id and business_id = v_staff.business_id
       and deleted_at is null;
    if v_dealer_name is null then raise exception 'ডিলার এই ব্যবসার নয়'; end if;
  end if;
  -- মেয়াদ শেষ active বুকিং আগে expired (unique index-এর জায়গা খালি হয়)।
  update public.officer_bookings
     set status = 'expired', updated_at = now()
   where business_id = v_staff.business_id and status::text = 'active'
     and expires_at < now() and deleted_at is null;
  select * into v_existing from public.officer_bookings
   where business_id = v_staff.business_id and product_id = p_product_id
     and status::text = 'active' and deleted_at is null
   for update;
  v_has_existing := found;
  if v_has_existing and v_existing.officer_id <> v_staff.officer_id then
    raise exception '% পণ্যটি % -এর নামে বুকিং করা আছে (মেয়াদ % পর্যন্ত) — মেয়াদ শেষ বা বাতিল না হলে বুকিং করা যাবে না',
      v_product_name, coalesce(v_existing.officer_name, 'অন্য অফিসার'),
      to_char(v_existing.expires_at at time zone 'Asia/Dhaka', 'DD-MM-YYYY');
  end if;
  select coalesce(name, v_staff.name) into v_name
    from public.employees where id = v_staff.officer_id;
  if v_has_existing then
    -- নিজের বুকিং থাকলে সেটাই হালনাগাদ, মেয়াদ আবার ৩ দিন।
    update public.officer_bookings
       set quantity = v_qty, dealer_id = p_dealer_id,
           dealer_name = v_dealer_name, officer_name = v_name,
           staff_member_id = v_staff.id,
           expires_at = now() + interval '3 days', updated_at = now()
     where id = v_existing.id
    returning id into v_id;
  else
    begin
      insert into public.officer_bookings
        (business_id, officer_id, officer_name, staff_member_id, product_id,
         product_name, quantity, dealer_id, dealer_name, status, expires_at)
      values (v_staff.business_id, v_staff.officer_id, v_name, v_staff.id,
              p_product_id, v_product_name, v_qty, p_dealer_id, v_dealer_name,
              'active', now() + interval '3 days')
      returning id into v_id;
    exception when unique_violation then
      raise exception '% পণ্যটি অন্য অফিসারের নামে বুকিং করা আছে — মেয়াদ শেষ বা বাতিল না হলে বুকিং করা যাবে না',
        v_product_name;
    end;
  end if;
  perform public.app_audit(v_staff.business_id, 'officer_booking_created',
    'officer_booking', v_id::text,
    jsonb_build_object('product', v_product_name, 'quantity', v_qty,
                       'dealer', v_dealer_name));
  return v_id;
end $$;

-- ৫) বুকিং বাতিল: মালিক সবসময়, ম্যানেজার অনুমতি থাকলে, অফিসার নিজেরটা -------
create or replace function public.app_cancel_booking(
  p_booking_id uuid, p_reason text
) returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_booking record;
  v_role text;
  v_staff public.staff_members;
begin
  select * into v_booking from public.officer_bookings
   where id = p_booking_id and deleted_at is null for update;
  if not found then raise exception 'বুকিংটি পাওয়া যাচ্ছে না'; end if;
  if v_booking.status::text <> 'active' then
    raise exception 'বুকিংটি আর active নেই';
  end if;
  v_role := public.app_my_role(v_booking.business_id);
  if v_role = 'OWNER' then
    null;
  elsif v_role = 'MANAGER'
        and public.app_has_permission(v_booking.business_id, 'manager_cancel_booking') then
    null;
  elsif v_role = 'OFFICER' then
    v_staff := public.app_my_officer_staff();
    if v_staff.business_id <> v_booking.business_id
       or v_staff.officer_id <> v_booking.officer_id then
      raise exception 'শুধু নিজের বুকিংই বাতিল করতে পারবেন';
    end if;
  else
    raise exception 'বুকিং বাতিলের অনুমতি আপনার নেই/বন্ধ আছে';
  end if;
  update public.officer_bookings
     set status = 'cancelled',
         decision_reason = nullif(trim(coalesce(p_reason, '')), ''),
         updated_at = now()
   where id = p_booking_id;
  perform public.app_audit(v_booking.business_id, 'officer_booking_cancelled',
    'officer_booking', p_booking_id::text,
    jsonb_build_object('product', v_booking.product_name,
                       'officer', v_booking.officer_name,
                       'reason', coalesce(p_reason, '')));
end $$;

-- ৫) আদায় আবেদন: পেন্ডিং — সিদ্ধান্তের আগে হিসাবে ওঠে না ---------------------
create or replace function public.app_submit_officer_collection(
  p_dealer_id uuid, p_amount numeric, p_payment_method text,
  p_note text, p_date date
) returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_staff public.staff_members := public.app_my_officer_staff();
  v_name text;
  v_dealer_name text;
  v_amount numeric := round(coalesce(p_amount, 0));
  v_id uuid;
begin
  if not public.app_has_permission(v_staff.business_id, 'officer_create_collection') then
    raise exception 'আদায় জমা দেওয়ার অনুমতি বন্ধ আছে';
  end if;
  if v_amount <= 0 then raise exception 'আদায়ের পরিমাণ দিন'; end if;
  select name into v_dealer_name from public.dealers
   where id = p_dealer_id and business_id = v_staff.business_id
     and deleted_at is null;
  if v_dealer_name is null then raise exception 'ডিলার এই ব্যবসার নয়'; end if;
  select coalesce(name, v_staff.name) into v_name
    from public.employees where id = v_staff.officer_id;
  insert into public.officer_collections
    (business_id, officer_id, officer_name, staff_member_id, dealer_id,
     dealer_name, amount, payment_method, note, payment_date, status)
  values (v_staff.business_id, v_staff.officer_id, v_name, v_staff.id,
          p_dealer_id, v_dealer_name, v_amount,
          coalesce(nullif(trim(coalesce(p_payment_method, '')), ''), 'cash'),
          p_note,
          coalesce(p_date, (now() at time zone 'Asia/Dhaka')::date), 'pending')
  returning id into v_id;
  perform public.app_audit(v_staff.business_id, 'officer_collection_submitted',
    'officer_collection', v_id::text,
    jsonb_build_object('amount', v_amount, 'dealer', v_dealer_name));
  return v_id;
end $$;

-- ৫) আদায়ের সিদ্ধান্ত: অনুমোদনে due_payments (ক্যাশবক্স এখান থেকে ওঠে,
--    আলাদা cashbox entry নয়) + ডিলার লেজারে payment + ডিলারের বাকি কমে।
--    ক্যাশবক্স due_payments থেকে গোনে; একই আদায়ের লেজার payment
--    (নোট 'অফিসার আদায় অনুমোদিত…') ক্যাশবক্স পেজ বাদ দেয় — দ্বিগুণ নয়।
create or replace function public.app_decide_officer_collection(
  p_id uuid, p_approve boolean, p_reason text
) returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_row record;
  v_role text;
  v_due_payment_id uuid;
  v_note text;
begin
  select * into v_row from public.officer_collections
   where id = p_id and deleted_at is null for update;
  if not found then raise exception 'আদায়ের আবেদনটি পাওয়া যাচ্ছে না'; end if;
  v_role := public.app_my_role(v_row.business_id);
  if v_role = 'MANAGER' then
    if not public.app_has_permission(v_row.business_id, 'manager_approve_collections') then
      raise exception 'আদায় অনুমোদনের অনুমতি আপনার নেই/বন্ধ আছে';
    end if;
  elsif v_role <> 'OWNER' then
    raise exception 'আদায় শুধু মালিক বা অনুমতিপ্রাপ্ত ম্যানেজারই অনুমোদন/বাতিল করতে পারবেন';
  end if;
  if v_row.status::text <> 'pending' then
    raise exception 'আবেদনটি আগেই সিদ্ধান্ত হয়েছে';
  end if;
  if not p_approve and coalesce(trim(p_reason), '') = '' then
    raise exception 'বাতিলের কারণ লিখুন';
  end if;

  if p_approve then
    v_note := 'অফিসার আদায় অনুমোদিত — ' || coalesce(v_row.officer_name, '')
      || case when coalesce(trim(v_row.note), '') <> ''
              then ' — ' || trim(v_row.note) else '' end;
    insert into public.due_payments
      (business_id, is_depot, party_kind, party_id, party_name, direction,
       amount, allocations, payment_date, note, officer_id, payment_method,
       bank_name)
    values (v_row.business_id, true, 'dealer', v_row.dealer_id,
            v_row.dealer_name, 'in', v_row.amount, '[]'::jsonb,
            v_row.payment_date, v_note, v_row.officer_id,
            v_row.payment_method, v_row.bank_name)
    returning id into v_due_payment_id;
    insert into public.depot_dealer_ledger
      (business_id, dealer_id, product_id, entry_type, is_damaged, quantity,
       total_amount, paid_amount, notes, entry_date, officer_id,
       payment_method, bank_name)
    values (v_row.business_id, v_row.dealer_id, null, 'payment', false, 0,
            v_row.amount, 0, v_note, v_row.payment_date, v_row.officer_id,
            v_row.payment_method, v_row.bank_name);
    update public.dealers
       set due_balance = coalesce(due_balance, 0) - v_row.amount
     where id = v_row.dealer_id and business_id = v_row.business_id;
  end if;

  update public.officer_collections
     set status = case when p_approve then 'approved' else 'rejected' end,
         decision_reason = case when p_approve then decision_reason
                                else trim(p_reason) end,
         due_payment_id = coalesce(v_due_payment_id, due_payment_id),
         decided_by = auth.uid(), decided_by_role = v_role,
         decided_by_name = coalesce(
           (public.app_my_staff(v_row.business_id)).name,
           auth.jwt() ->> 'email', v_role),
         decided_at = now()
   where id = p_id;
  perform public.app_audit(v_row.business_id,
    case when p_approve then 'officer_collection_approved'
         else 'officer_collection_rejected' end,
    'officer_collection', p_id::text,
    jsonb_build_object('amount', v_row.amount, 'dealer', v_row.dealer_name,
                       'officer', v_row.officer_name,
                       'reason', coalesce(p_reason, '')));
end $$;

-- ৫) রিটার্ন/ড্যামেজ আবেদন: পেন্ডিং, মোট সার্ভারেই হিসাব -----------------------
create or replace function public.app_submit_officer_return(
  p_dealer_id uuid, p_kind text, p_items jsonb, p_note text
) returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_staff public.staff_members := public.app_my_officer_staff();
  v_kind text := lower(trim(coalesce(p_kind, '')));
  v_name text;
  v_dealer_name text;
  v_items jsonb := '[]'::jsonb;
  v_item jsonb;
  v_product record;
  v_qty numeric;
  v_rate numeric;
  v_total numeric := 0;
  v_id uuid;
begin
  if v_kind not in ('return', 'damage') then
    raise exception 'ধরন ঠিক দিন (return/damage)';
  end if;
  if v_kind = 'return'
     and not public.app_has_permission(v_staff.business_id, 'officer_create_return') then
    raise exception 'রিটার্ন জমা দেওয়ার অনুমতি বন্ধ আছে';
  end if;
  if v_kind = 'damage'
     and not public.app_has_permission(v_staff.business_id, 'officer_damage') then
    raise exception 'ড্যামেজ জমা দেওয়ার অনুমতি বন্ধ আছে';
  end if;
  select name into v_dealer_name from public.dealers
   where id = p_dealer_id and business_id = v_staff.business_id
     and deleted_at is null;
  if v_dealer_name is null then raise exception 'ডিলার এই ব্যবসার নয়'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'অন্তত একটি পণ্য দিন';
  end if;
  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := round(coalesce((v_item ->> 'quantity')::numeric, 0));
    if v_qty <= 0 then raise exception 'পণ্যের পরিমাণ ঠিক দিন'; end if;
    select id, name, coalesce(sale_price, 0) as sale_price into v_product
      from public.products
     where id = (v_item ->> 'product_id')::uuid
       and business_id = v_staff.business_id and deleted_at is null;
    if not found then raise exception 'পণ্যটি এই ব্যবসার নয়'; end if;
    -- দর না দিলে পণ্যের বিক্রিমূল্য; মোট সবসময় সার্ভারের হিসাব।
    v_rate := round(coalesce(nullif((v_item ->> 'rate')::numeric, 0),
                             v_product.sale_price, 0));
    if v_rate < 0 then raise exception 'পণ্যের দর ঋণাত্মক হতে পারে না'; end if;
    v_total := v_total + v_qty * v_rate;
    v_items := v_items || jsonb_build_object(
      'product_id', v_product.id, 'name', v_product.name,
      'quantity', v_qty, 'rate', v_rate, 'total', v_qty * v_rate);
  end loop;
  select coalesce(name, v_staff.name) into v_name
    from public.employees where id = v_staff.officer_id;
  insert into public.officer_returns
    (business_id, officer_id, officer_name, staff_member_id, dealer_id,
     dealer_name, kind, items, total_amount, note, status)
  values (v_staff.business_id, v_staff.officer_id, v_name, v_staff.id,
          p_dealer_id, v_dealer_name, v_kind, v_items, v_total, p_note,
          'pending')
  returning id into v_id;
  perform public.app_audit(v_staff.business_id, 'officer_return_submitted',
    'officer_return', v_id::text,
    jsonb_build_object('kind', v_kind, 'total', v_total,
                       'dealer', v_dealer_name));
  return v_id;
end $$;

-- ৫) রিটার্ন/ড্যামেজের সিদ্ধান্ত ----------------------------------------------
-- ডিলার লেজারে আগের কোডের ধরনই: entry_type='return', ড্যামেজ হলে
-- is_damaged=true ('damage_return' কোম্পানি লেজারের category, ডিলারের নয়)।
-- ভালো রিটার্নে ডিপো স্টক বাড়ে, ড্যামেজে বাড়ে না; দুই ক্ষেত্রেই বাকি কমে।
create or replace function public.app_decide_officer_return(
  p_id uuid, p_approve boolean, p_reason text
) returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_row record;
  v_role text;
  v_item jsonb;
  v_today date := (now() at time zone 'Asia/Dhaka')::date;
  v_note text;
begin
  select * into v_row from public.officer_returns
   where id = p_id and deleted_at is null for update;
  if not found then raise exception 'রিটার্নের আবেদনটি পাওয়া যাচ্ছে না'; end if;
  v_role := public.app_my_role(v_row.business_id);
  if v_role = 'MANAGER' then
    if not public.app_has_permission(v_row.business_id, 'manager_approve_returns') then
      raise exception 'রিটার্ন অনুমোদনের অনুমতি আপনার নেই/বন্ধ আছে';
    end if;
  elsif v_role <> 'OWNER' then
    raise exception 'রিটার্ন শুধু মালিক বা অনুমতিপ্রাপ্ত ম্যানেজারই অনুমোদন/বাতিল করতে পারবেন';
  end if;
  if v_row.status::text <> 'pending' then
    raise exception 'আবেদনটি আগেই সিদ্ধান্ত হয়েছে';
  end if;
  if not p_approve and coalesce(trim(p_reason), '') = '' then
    raise exception 'বাতিলের কারণ লিখুন';
  end if;

  if p_approve then
    v_note := case when v_row.kind::text = 'damage'
                   then 'অফিসার ড্যামেজ অনুমোদিত — '
                   else 'অফিসার রিটার্ন অনুমোদিত — ' end
      || coalesce(v_row.officer_name, '')
      || case when coalesce(trim(v_row.note), '') <> ''
              then ' — ' || trim(v_row.note) else '' end;
    for v_item in select * from jsonb_array_elements(v_row.items) loop
      insert into public.depot_dealer_ledger
        (business_id, dealer_id, product_id, entry_type, is_damaged, quantity,
         total_amount, paid_amount, notes, entry_date, officer_id)
      values (v_row.business_id, v_row.dealer_id,
              (v_item ->> 'product_id')::uuid, 'return',
              v_row.kind::text = 'damage',
              coalesce((v_item ->> 'quantity')::numeric, 0),
              coalesce((v_item ->> 'total')::numeric, 0), 0,
              v_note, v_today, v_row.officer_id);
      if v_row.kind::text = 'return' then
        update public.products
           set depot_stock_quantity = coalesce(depot_stock_quantity, 0)
                                      + coalesce((v_item ->> 'quantity')::numeric, 0)
         where id = (v_item ->> 'product_id')::uuid
           and business_id = v_row.business_id;
      end if;
    end loop;
    update public.dealers
       set due_balance = coalesce(due_balance, 0) - v_row.total_amount
     where id = v_row.dealer_id and business_id = v_row.business_id;
  end if;

  update public.officer_returns
     set status = case when p_approve then 'approved' else 'rejected' end,
         decision_reason = case when p_approve then decision_reason
                                else trim(p_reason) end,
         decided_by = auth.uid(), decided_by_role = v_role,
         decided_by_name = coalesce(
           (public.app_my_staff(v_row.business_id)).name,
           auth.jwt() ->> 'email', v_role),
         decided_at = now()
   where id = p_id;
  perform public.app_audit(v_row.business_id,
    case when p_approve then 'officer_return_approved'
         else 'officer_return_rejected' end,
    'officer_return', p_id::text,
    jsonb_build_object('kind', v_row.kind::text, 'total', v_row.total_amount,
                       'dealer', v_row.dealer_name,
                       'officer', v_row.officer_name,
                       'reason', coalesce(p_reason, '')));
end $$;

-- ৫) অফিসার ড্যাশবোর্ড: তারিখ পরিসরে অনুমোদিত অর্ডার/আদায়/রিটার্ন ----------
create or replace function public.app_officer_dashboard(
  p_from date, p_to date
) returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_staff public.staff_members := public.app_my_officer_staff();
  v_from date := coalesce(p_from, (now() at time zone 'Asia/Dhaka')::date);
  v_to date;
begin
  if not public.app_has_permission(v_staff.business_id, 'officer_dashboard') then
    raise exception 'ড্যাশবোর্ড দেখার অনুমতি বন্ধ আছে';
  end if;
  v_to := coalesce(p_to, v_from);
  if v_from > v_to then raise exception 'তারিখের পরিসর ঠিক দিন'; end if;
  return jsonb_build_object(
    'sales', coalesce((select sum(total_amount) from public.officer_orders
      where business_id = v_staff.business_id
        and officer_id = v_staff.officer_id and status::text = 'approved'
        and (decided_at at time zone 'Asia/Dhaka')::date between v_from and v_to), 0),
    'collections', coalesce((select sum(amount) from public.officer_collections
      where business_id = v_staff.business_id
        and officer_id = v_staff.officer_id and status::text = 'approved'
        and deleted_at is null and payment_date between v_from and v_to), 0),
    'returns', coalesce((select sum(total_amount) from public.officer_returns
      where business_id = v_staff.business_id
        and officer_id = v_staff.officer_id and status::text = 'approved'
        and kind::text = 'return' and deleted_at is null
        and (decided_at at time zone 'Asia/Dhaka')::date between v_from and v_to), 0),
    'damage', coalesce((select sum(total_amount) from public.officer_returns
      where business_id = v_staff.business_id
        and officer_id = v_staff.officer_id and status::text = 'approved'
        and kind::text = 'damage' and deleted_at is null
        and (decided_at at time zone 'Asia/Dhaka')::date between v_from and v_to), 0),
    'orders_count', coalesce((select count(*) from public.officer_orders
      where business_id = v_staff.business_id
        and officer_id = v_staff.officer_id and status::text = 'approved'
        and (decided_at at time zone 'Asia/Dhaka')::date between v_from and v_to), 0)
  );
end $$;

-- ৬) অফিসার পোর্টাল: SQL ২১-এর ভিত্তিতে বাড়তি field --------------------------
-- অনুমতি বন্ধ থাকলে সংশ্লিষ্ট field খালি/null। permissions এখন কার্যকর
-- অনুমতির map (ব্যক্তিগত > রোলের > default), আগের কাঁচা jsonb নয়।
create or replace function public.app_officer_portal()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_staff public.staff_members := public.app_my_officer_staff();
  v_officer record;
  v_biz record;
  v_is_depot boolean;
  v_target numeric := 0;
  v_today date := (now() at time zone 'Asia/Dhaka')::date;
  v_month_start timestamptz :=
    date_trunc('month', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka';
  v_perm jsonb := '{}'::jsonb;
  v_key text;
begin
  select * into v_officer from public.employees
   where id = v_staff.officer_id
   order by (business_id = v_staff.business_id) desc limit 1;
  if not found then raise exception 'অফিসারের রেকর্ড পাওয়া যায়নি'; end if;
  select id, name, type::text as type into v_biz
    from public.businesses where id = v_staff.business_id;
  v_is_depot := v_biz.type = 'depot';
  foreach v_key in array public.app_default_permission_keys('OFFICER') loop
    v_perm := v_perm || jsonb_build_object(v_key,
      public.app_has_permission(v_staff.business_id, v_key));
  end loop;

  if (v_perm ->> 'officer_target')::boolean then
    select coalesce(
      (select target_amount from public.officer_monthly_targets
        where business_id = v_staff.business_id and officer_id = v_officer.id
          and month = date_trunc('month', (now() at time zone 'Asia/Dhaka'))::date),
      v_officer.target_amount, 0) into v_target;
  end if;

  return jsonb_build_object(
    'officer', jsonb_build_object(
      'id', v_officer.id, 'name', v_officer.name, 'phone', v_officer.phone,
      'area', v_officer.area,
      'commission_rate', case when (v_perm ->> 'officer_commission')::boolean
        then coalesce(v_officer.commission_rate, 0) else null end,
      'target_amount', case when (v_perm ->> 'officer_target')::boolean
        then coalesce(v_officer.target_amount, 0) else null end),
    'business', jsonb_build_object('id', v_biz.id, 'name', v_biz.name, 'type', v_biz.type),
    'permissions', v_perm,
    'dashboard', case when (v_perm ->> 'officer_dashboard')::boolean
      then jsonb_build_object(
        'today_sales', coalesce((select sum(total_amount)
          from public.officer_orders
          where business_id = v_staff.business_id and officer_id = v_officer.id
            and status::text = 'approved'
            and (decided_at at time zone 'Asia/Dhaka')::date = v_today), 0),
        'today_collections', coalesce((select sum(amount)
          from public.officer_collections
          where business_id = v_staff.business_id and officer_id = v_officer.id
            and status::text = 'approved' and deleted_at is null
            and payment_date = v_today), 0),
        'today_returns', coalesce((select sum(total_amount)
          from public.officer_returns
          where business_id = v_staff.business_id and officer_id = v_officer.id
            and status::text = 'approved' and kind::text = 'return'
            and deleted_at is null
            and (decided_at at time zone 'Asia/Dhaka')::date = v_today), 0),
        'today_damage', coalesce((select sum(total_amount)
          from public.officer_returns
          where business_id = v_staff.business_id and officer_id = v_officer.id
            and status::text = 'approved' and kind::text = 'damage'
            and deleted_at is null
            and (decided_at at time zone 'Asia/Dhaka')::date = v_today), 0))
      else null end,
    'target', case when (v_perm ->> 'officer_target')::boolean
      then v_target else null end,
    'achieved_month', case when (v_perm ->> 'officer_target')::boolean
      then coalesce((select sum(total_amount) from public.officer_orders
        where business_id = v_staff.business_id and officer_id = v_officer.id
          and status::text = 'approved' and decided_at >= v_month_start), 0)
      else null end,
    'commission_month', case when (v_perm ->> 'officer_commission')::boolean
      then coalesce((select sum(commission_amount) from public.officer_orders
        where business_id = v_staff.business_id and officer_id = v_officer.id
          and status::text = 'approved' and decided_at >= v_month_start), 0)
      else null end,
    'commission_total', case when (v_perm ->> 'officer_commission')::boolean
      then coalesce((select sum(commission_amount) from public.officer_orders
        where business_id = v_staff.business_id and officer_id = v_officer.id
          and status::text = 'approved'), 0)
      else null end,
    'orders', case when (v_perm ->> 'officer_orders')::boolean
      then coalesce((select jsonb_agg(to_jsonb(o) order by o.created_at desc)
        from public.officer_orders o
        where o.business_id = v_staff.business_id
          and o.officer_id = v_officer.id), '[]'::jsonb)
      else '[]'::jsonb end,
    -- অনুমোদিত আদায়ের তালিকা (আগের মতো)। লেজারের payment-এর সঙ্গে একই
    -- আদায়ের due_payment থাকলে লেজারেরটা বাদ — একই টাকা দুইবার নয়।
    'collections', case when (v_perm ->> 'officer_collections')::boolean
      then coalesce((
        select jsonb_agg(x order by x ->> 'payment_date' desc) from (
          select jsonb_build_object('id', o.id, 'party_name', o.party_name,
                   'amount', o.paid_amount, 'payment_date', o.decided_at::date,
                   'note', 'অনুমোদিত অর্ডারের জমা') as x
            from public.officer_orders o
           where o.business_id = v_staff.business_id and o.officer_id = v_officer.id
             and o.status::text = 'approved' and o.paid_amount > 0
          union all
          select jsonb_build_object('id', d.id, 'party_name', d.party_name,
                   'amount', d.amount, 'payment_date', d.payment_date,
                   'note', d.note)
            from public.due_payments d
           where d.business_id = v_staff.business_id and d.officer_id = v_officer.id
             and d.deleted_at is null and d.direction::text in ('in', 'received')
          union all
          select jsonb_build_object('id', l.id,
                   'party_name', coalesce((select name from public.dealers dl
                                            where dl.id = l.dealer_id), 'ডিলার'),
                   'amount', l.total_amount,
                   'payment_date', l.entry_date::date, 'note', l.notes)
            from public.depot_dealer_ledger l
           where l.business_id = v_staff.business_id and l.officer_id = v_officer.id
             and l.deleted_at is null and l.entry_type::text = 'payment'
             and l.total_amount > 0
             and not exists (select 1 from public.due_payments d2
                              where d2.business_id = l.business_id
                                and d2.officer_id = l.officer_id
                                and d2.party_id = l.dealer_id
                                and d2.amount = l.total_amount
                                and d2.payment_date = l.entry_date::date
                                and d2.deleted_at is null)
        ) c), '[]'::jsonb)
      else '[]'::jsonb end,
    'collection_requests', case when (v_perm ->> 'officer_collections')::boolean
        or (v_perm ->> 'officer_create_collection')::boolean
      then coalesce((select jsonb_agg(to_jsonb(c) order by c.created_at desc)
        from public.officer_collections c
        where c.business_id = v_staff.business_id
          and c.officer_id = v_officer.id and c.deleted_at is null
          and c.status::text in ('pending', 'rejected')), '[]'::jsonb)
      else '[]'::jsonb end,
    'returns', case when (v_perm ->> 'officer_returns')::boolean
        or (v_perm ->> 'officer_create_return')::boolean
        or (v_perm ->> 'officer_damage')::boolean
      then coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at desc)
        from public.officer_returns r
        where r.business_id = v_staff.business_id
          and r.officer_id = v_officer.id and r.deleted_at is null), '[]'::jsonb)
      else '[]'::jsonb end,
    'bookings', case when (v_perm ->> 'officer_booking')::boolean
        or (v_perm ->> 'officer_create_order')::boolean
      then coalesce((select jsonb_agg(jsonb_build_object(
              'id', b.id, 'product_id', b.product_id,
              'product_name', b.product_name, 'quantity', b.quantity,
              'officer_id', b.officer_id, 'officer_name', b.officer_name,
              'mine', b.officer_id = v_officer.id,
              'dealer_id', b.dealer_id, 'dealer_name', b.dealer_name,
              'expires_at', b.expires_at) order by b.expires_at)
        from public.officer_bookings b
        where b.business_id = v_staff.business_id
          and b.status::text = 'active' and b.expires_at > now()
          and b.deleted_at is null), '[]'::jsonb)
      else '[]'::jsonb end,
    'day_log', case when (v_perm ->> 'officer_day_start')::boolean
      then (select to_jsonb(d) from public.officer_day_logs d
             where d.business_id = v_staff.business_id
               and d.officer_id = v_officer.id and d.log_date = v_today
               and d.deleted_at is null
             order by d.started_at limit 1)
      else null end,
    'locations', case when (v_perm ->> 'officer_location')::boolean
      then coalesce((select jsonb_agg(x order by x ->> 'created_at' desc)
        from (select to_jsonb(l) as x from public.officer_locations l
               where l.business_id = v_staff.business_id
                 and l.officer_id = v_officer.id and l.deleted_at is null
               order by l.created_at desc limit 50) last50), '[]'::jsonb)
      else '[]'::jsonb end,
    'dealers', case when not ((v_perm ->> 'officer_dealers')::boolean
        or (v_perm ->> 'officer_create_order')::boolean
        or (v_perm ->> 'officer_create_collection')::boolean
        or (v_perm ->> 'officer_create_return')::boolean
        or (v_perm ->> 'officer_damage')::boolean
        or (v_perm ->> 'officer_booking')::boolean
        or (v_perm ->> 'officer_location')::boolean)
      then '[]'::jsonb
      when v_is_depot then coalesce((
        select jsonb_agg(jsonb_build_object(
                 'id', d.id, 'name', d.name, 'phone', d.phone, 'area', d.area,
                 'due_balance', coalesce(d.due_balance, 0),
                 'last_visit', (select max(l.created_at)
                                  from public.officer_locations l
                                 where l.business_id = v_staff.business_id
                                   and l.officer_id = v_officer.id
                                   and l.dealer_id = d.id
                                   and l.deleted_at is null))
               order by d.name)
        from public.dealers d
        where d.business_id = v_staff.business_id and d.deleted_at is null),
        '[]'::jsonb)
      else coalesce((
        select jsonb_agg(jsonb_build_object(
                 'id', c.id, 'name', c.name, 'phone', c.phone, 'area', null,
                 'due_balance', coalesce(c.due_balance, 0),
                 'last_visit', null) order by c.name)
        from public.customers c
        where c.business_id = v_staff.business_id and c.deleted_at is null),
        '[]'::jsonb) end,
    'products', case when (v_perm ->> 'officer_products')::boolean
        or (v_perm ->> 'officer_create_order')::boolean
        or (v_perm ->> 'officer_booking')::boolean
        or (v_perm ->> 'officer_create_return')::boolean
        or (v_perm ->> 'officer_damage')::boolean
      then coalesce((
        select jsonb_agg(jsonb_build_object(
                 'id', p.id, 'name', p.name,
                 'rate', coalesce(p.sale_price, 0),
                 'stock', case when v_is_depot
                               then coalesce(p.depot_stock_quantity, 0)
                               else coalesce(p.stock_quantity, 0) end,
                 'company_id', p.company_id,
                 'company_name', co.name) order by p.name)
        from public.products p
        left join public.companies co on co.id = p.company_id
        where p.business_id = v_staff.business_id and p.deleted_at is null),
        '[]'::jsonb)
      else '[]'::jsonb end,
    'companies', case when (v_perm ->> 'officer_companies')::boolean
      then coalesce((
        select jsonb_agg(jsonb_build_object(
                 'id', id, 'name', name, 'phone', phone,
                 'contact_name', contact_person) order by name)
        from public.companies
        where business_id = v_staff.business_id and deleted_at is null),
        '[]'::jsonb)
      else '[]'::jsonb end
  );
end $$;

-- ৭) অর্ডার কাটা: SQL ২১-এর কপি + অন্য অফিসারের বুকিং থাকলে আটকায় ----------
create or replace function public.app_submit_officer_order(
  p_party_id uuid, p_items jsonb, p_paid numeric,
  p_discount numeric, p_delivery numeric, p_payment_method text, p_note text
) returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_staff public.staff_members := public.app_my_officer_staff();
  v_biz_type text; v_is_depot boolean;
  v_party_name text; v_party_type text;
  v_items jsonb := '[]'::jsonb;
  v_item jsonb; v_product record;
  v_booking record;
  v_qty numeric; v_rate numeric; v_subtotal numeric := 0;
  v_discount numeric := coalesce(round(p_discount), 0);
  v_delivery numeric := coalesce(round(p_delivery), 0);
  v_paid numeric := coalesce(round(p_paid), 0);
  v_total numeric; v_id uuid; v_officer_name text;
begin
  if not public.app_has_permission(v_staff.business_id, 'officer_create_order') then
    raise exception 'অর্ডার কাটার অনুমতি বন্ধ আছে';
  end if;
  if v_discount < 0 then raise exception 'ছাড় ঋণাত্মক হতে পারে না'; end if;
  if v_delivery < 0 then raise exception 'ডেলিভারি চার্জ ঋণাত্মক হতে পারে না'; end if;
  if v_paid < 0 then raise exception 'জমার পরিমাণ ঋণাত্মক হতে পারে না'; end if;
  select type::text into v_biz_type from public.businesses where id = v_staff.business_id;
  v_is_depot := v_biz_type = 'depot';
  if v_is_depot then
    v_party_type := 'dealer';
    select name into v_party_name from public.dealers
     where id = p_party_id and business_id = v_staff.business_id and deleted_at is null;
  else
    v_party_type := 'customer';
    select name into v_party_name from public.customers
     where id = p_party_id and business_id = v_staff.business_id and deleted_at is null;
  end if;
  if v_party_name is null then raise exception 'ডিলার/কাস্টমার এই ব্যবসার নয়'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'অর্ডারে অন্তত একটি পণ্য দিন';
  end if;
  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := coalesce((v_item ->> 'quantity')::numeric, 0);
    v_rate := coalesce((v_item ->> 'rate')::numeric, 0);
    if v_qty <= 0 or v_rate <= 0 then raise exception 'পণ্যের পরিমাণ ও দর ঠিক দিন'; end if;
    select id, name into v_product from public.products
     where id = (v_item ->> 'product_id')::uuid
       and business_id = v_staff.business_id and deleted_at is null;
    if not found then raise exception 'পণ্যটি এই ব্যবসার নয়'; end if;
    -- অন্য অফিসারের active (মেয়াদ বাকি) বুকিং থাকলে অর্ডার আটকায়।
    select officer_name, expires_at into v_booking
      from public.officer_bookings
     where business_id = v_staff.business_id and product_id = v_product.id
       and status::text = 'active' and expires_at > now()
       and deleted_at is null and officer_id <> v_staff.officer_id
     limit 1;
    if found then
      raise exception '% পণ্যটি % -এর নামে বুকিং করা আছে (মেয়াদ % পর্যন্ত) — এই পণ্যে অর্ডার কাটা যাবে না',
        v_product.name, coalesce(v_booking.officer_name, 'অন্য অফিসার'),
        to_char(v_booking.expires_at at time zone 'Asia/Dhaka', 'DD-MM-YYYY');
    end if;
    v_subtotal := v_subtotal + round(v_qty) * round(v_rate);
    v_items := v_items || jsonb_build_object(
      'product_id', v_product.id, 'name', v_product.name,
      'quantity', round(v_qty), 'rate', round(v_rate),
      'total', round(v_qty) * round(v_rate));
  end loop;
  v_total := greatest(0, v_subtotal - v_discount + v_delivery);
  if v_paid > v_total then
    raise exception 'জমার পরিমাণ মোটের বেশি হতে পারে না';
  end if;
  select name into v_officer_name from public.employees where id = v_staff.officer_id;
  insert into public.officer_orders
    (business_id, officer_id, officer_name, staff_member_id, party_type,
     party_id, party_name, items, total_amount, paid_amount, due_amount,
     discount, delivery_charge, payment_method, note, status)
  values (v_staff.business_id, v_staff.officer_id, v_officer_name, v_staff.id,
          v_party_type, p_party_id, v_party_name, v_items, v_total,
          v_paid, greatest(0, v_total - v_paid),
          v_discount, v_delivery,
          coalesce(nullif(p_payment_method, ''), 'cash'), p_note, 'pending')
  returning id into v_id;
  perform public.app_audit(v_staff.business_id, 'officer_order_submitted',
    'officer_order', v_id::text,
    jsonb_build_object('total', v_total, 'party', v_party_name));
  return v_id;
end $$;

-- ৭) অর্ডারের সিদ্ধান্ত: SQL ১৭-এর কপি + অনুমোদনে নিজের বুকিং consumed ------
--    (বাতিলে বুকিং যেমন আছে তেমনই থাকে।)
create or replace function public.app_decide_officer_order(
  p_order_id uuid, p_approve boolean, p_reason text
) returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_order record;
  v_role text;
  v_biz_type text; v_is_depot boolean;
  v_item jsonb; v_product record;
  v_stock numeric; v_need numeric;
  v_sale_id uuid; v_commission numeric := 0; v_rate numeric := 0;
  v_due numeric;
begin
  select * into v_order from public.officer_orders
   where id = p_order_id for update;
  if not found then raise exception 'অর্ডারটি পাওয়া যাচ্ছে না'; end if;
  v_role := public.app_my_role(v_order.business_id);
  if v_role = 'MANAGER' then
    if not public.app_has_permission(v_order.business_id, 'manager_approve_orders') then
      raise exception 'অর্ডার অনুমোদনের অনুমতি আপনার নেই/বন্ধ আছে';
    end if;
  elsif v_role <> 'OWNER' then
    raise exception 'অর্ডার শুধু মালিক বা অনুমতিপ্রাপ্ত ম্যানেজারই অনুমোদন/বাতিল করতে পারবেন';
  end if;
  if v_order.status::text <> 'pending' then raise exception 'অর্ডারটি আগেই সিদ্ধান্ত হয়েছে'; end if;
  if not p_approve and coalesce(trim(p_reason), '') = '' then
    raise exception 'বাতিলের কারণ লিখুন';
  end if;

  if not p_approve then
    update public.officer_orders
       set status = 'rejected', decision_reason = trim(p_reason),
           decided_by = auth.uid(), decided_by_role = v_role,
           decided_by_name = coalesce(
             (public.app_my_staff(v_order.business_id)).name,
             auth.jwt() ->> 'email', v_role),
           decided_at = now()
     where id = p_order_id;
    perform public.app_audit(v_order.business_id, 'officer_order_rejected',
      'officer_order', p_order_id::text,
      jsonb_build_object('total', v_order.total_amount, 'reason', trim(p_reason)));
    return;
  end if;

  select type::text into v_biz_type from public.businesses where id = v_order.business_id;
  v_is_depot := v_biz_type = 'depot';
  v_due := v_order.total_amount - v_order.paid_amount;

  -- তাজা স্টক যাচাই (সব লাইন মিলিয়ে)
  for v_item in
    select jsonb_build_object('product_id', product_id, 'quantity', sum(quantity)) as x
    from (
      select (e ->> 'product_id')::uuid as product_id,
             (e ->> 'quantity')::numeric as quantity
      from jsonb_array_elements(v_order.items) e
    ) lines group by product_id
  loop
    select * into v_product from public.products
     where id = (v_item ->> 'product_id')::uuid
       and business_id = v_order.business_id for update;
    if not found then raise exception 'পণ্য পাওয়া যাচ্ছে না'; end if;
    v_stock := case when v_is_depot then coalesce(v_product.depot_stock_quantity, 0)
                    else coalesce(v_product.stock_quantity, 0) end;
    v_need := (v_item ->> 'quantity')::numeric;
    if v_need > v_stock then
      raise exception '%: স্টকে আছে %টি — %টি দেওয়া যাবে না', v_product.name, v_stock, v_need;
    end if;
  end loop;

  insert into public.sales
    (business_id, is_depot, customer_id, dealer_id, officer_id, receipt_no,
     total_amount, discount, delivery_charge, paid_amount, due_amount,
     payment_method, note, sale_date)
  values (v_order.business_id, v_is_depot,
          case when v_is_depot then null else v_order.party_id end,
          case when v_is_depot then v_order.party_id else null end,
          v_order.officer_id,
          'ORD-' || upper(right(p_order_id::text, 6)),
          v_order.total_amount, v_order.discount, v_order.delivery_charge,
          v_order.paid_amount, greatest(0, v_due), v_order.payment_method,
          case when v_is_depot
            then 'ডিলার: ' || coalesce(v_order.party_name, '') || ' | অফিসার অর্ডার অনুমোদিত'
            else 'অফিসার অর্ডার অনুমোদিত' end,
          current_date)
  returning id into v_sale_id;

  insert into public.sale_items (sale_id, product_id, quantity, rate, total)
  select v_sale_id, (e ->> 'product_id')::uuid,
         (e ->> 'quantity')::numeric, (e ->> 'rate')::numeric,
         (e ->> 'total')::numeric
  from jsonb_array_elements(v_order.items) e;

  for v_item in select * from jsonb_array_elements(v_order.items) loop
    if v_is_depot then
      update public.products
         set depot_stock_quantity = coalesce(depot_stock_quantity, 0)
                                    - (v_item ->> 'quantity')::numeric
       where id = (v_item ->> 'product_id')::uuid;
    else
      update public.products
         set stock_quantity = coalesce(stock_quantity, 0)
                              - (v_item ->> 'quantity')::numeric
       where id = (v_item ->> 'product_id')::uuid;
    end if;
  end loop;

  if v_is_depot then
    insert into public.depot_dealer_ledger
      (business_id, dealer_id, product_id, entry_type, is_damaged, quantity,
       total_amount, paid_amount, notes, entry_date)
    values (v_order.business_id, v_order.party_id, null, 'transfer', false,
            (select coalesce(sum((e ->> 'quantity')::numeric), 0)
               from jsonb_array_elements(v_order.items) e),
            v_order.total_amount, v_order.paid_amount,
            'বিক্রি (ORD-' || upper(right(p_order_id::text, 6)) || ') — অফিসার অর্ডার',
            current_date);
    update public.dealers
       set due_balance = coalesce(due_balance, 0) + v_due
     where id = v_order.party_id and business_id = v_order.business_id;
  else
    update public.customers
       set due_balance = coalesce(due_balance, 0) + v_due
     where id = v_order.party_id and business_id = v_order.business_id;
  end if;

  select coalesce(commission_rate, 0) into v_rate
    from public.employees where id = v_order.officer_id;
  v_commission := round(v_order.total_amount * coalesce(v_rate, 0) / 100);

  update public.officer_orders
     set status = 'approved', sale_id = v_sale_id,
         commission_amount = v_commission,
         decided_by = auth.uid(), decided_by_role = v_role,
         decided_by_name = coalesce(
           (public.app_my_staff(v_order.business_id)).name,
           auth.jwt() ->> 'email', v_role),
         decided_at = now()
   where id = p_order_id;

  -- অনুমোদিত অর্ডারের পণ্যগুলোতে ওই অফিসারের active বুকিং consumed।
  update public.officer_bookings
     set status = 'consumed', updated_at = now()
   where business_id = v_order.business_id
     and officer_id = v_order.officer_id
     and status::text = 'active' and deleted_at is null
     and product_id in (select (e ->> 'product_id')::uuid
                          from jsonb_array_elements(v_order.items) e);

  perform public.app_audit(v_order.business_id, 'officer_order_approved',
    'officer_order', p_order_id::text,
    jsonb_build_object('total', v_order.total_amount, 'sale_id', v_sale_id));
end $$;

-- অনুমতি: public নয়, শুধু authenticated --------------------------------------
revoke all on function public.app_get_role_permissions(uuid) from public;
revoke all on function public.app_set_role_permission(uuid, text, text, boolean) from public;
revoke all on function public.app_officer_start_day() from public;
revoke all on function public.app_officer_post_location(numeric, numeric, text, uuid, text) from public;
revoke all on function public.app_book_product(uuid, numeric, uuid) from public;
revoke all on function public.app_cancel_booking(uuid, text) from public;
revoke all on function public.app_submit_officer_collection(uuid, numeric, text, text, date) from public;
revoke all on function public.app_decide_officer_collection(uuid, boolean, text) from public;
revoke all on function public.app_submit_officer_return(uuid, text, jsonb, text) from public;
revoke all on function public.app_decide_officer_return(uuid, boolean, text) from public;
revoke all on function public.app_officer_dashboard(date, date) from public;
revoke all on function public.app_officer_portal() from public;
revoke all on function public.app_submit_officer_order(uuid, jsonb, numeric, numeric, numeric, text, text) from public;
revoke all on function public.app_decide_officer_order(uuid, boolean, text) from public;

grant execute on function public.app_get_role_permissions(uuid) to authenticated;
grant execute on function public.app_set_role_permission(uuid, text, text, boolean) to authenticated;
grant execute on function public.app_officer_start_day() to authenticated;
grant execute on function public.app_officer_post_location(numeric, numeric, text, uuid, text) to authenticated;
grant execute on function public.app_book_product(uuid, numeric, uuid) to authenticated;
grant execute on function public.app_cancel_booking(uuid, text) to authenticated;
grant execute on function public.app_submit_officer_collection(uuid, numeric, text, text, date) to authenticated;
grant execute on function public.app_decide_officer_collection(uuid, boolean, text) to authenticated;
grant execute on function public.app_submit_officer_return(uuid, text, jsonb, text) to authenticated;
grant execute on function public.app_decide_officer_return(uuid, boolean, text) to authenticated;
grant execute on function public.app_officer_dashboard(date, date) to authenticated;
grant execute on function public.app_officer_portal() to authenticated;
grant execute on function public.app_submit_officer_order(uuid, jsonb, numeric, numeric, numeric, text, text) to authenticated;
grant execute on function public.app_decide_officer_order(uuid, boolean, text) to authenticated;
