-- SQL ১৭: পার্টনার/অফিসার লগইন, অনুমতি, পেন্ডিং অর্ডার ও আবেদন, ইতিহাস।
-- SQL ০৪ ও ১৬-এর পর চালান। Idempotent — আবার চালালেও এরর/ডাটা ক্ষতি নয়।
-- enum-সুরক্ষা: সব তুলনা ::text-এ।

create table if not exists public.staff_members (
  id uuid primary key default gen_random_uuid(),
  business_id uuid, user_id uuid, name text, phone text, email text,
  role text, status text default 'Pending', join_date date,
  created_at timestamptz default now()
);
alter table public.staff_members
  add column if not exists user_id uuid,
  add column if not exists partner_id uuid,
  add column if not exists officer_id uuid,
  add column if not exists permissions jsonb not null default '{}'::jsonb,
  add column if not exists deleted_at timestamptz;

create table if not exists public.partner_investment_requests (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  partner_id uuid not null,
  partner_name text,
  staff_member_id uuid,
  amount numeric not null default 0,
  payment_method text default 'cash',
  bank_name text,
  note text,
  requested_date date default current_date,
  status text not null default 'pending',
  decision_reason text,
  decided_by uuid, decided_by_name text, decided_at timestamptz,
  partner_transaction_id uuid,
  created_at timestamptz default now()
);
alter table public.partner_investment_requests
  add column if not exists bank_name text,
  add column if not exists partner_name text;

create table if not exists public.officer_orders (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  officer_id uuid not null,
  officer_name text,
  staff_member_id uuid,
  party_type text not null default 'dealer',
  party_id uuid not null,
  party_name text,
  items jsonb not null default '[]'::jsonb,
  total_amount numeric not null default 0,
  paid_amount numeric not null default 0,
  due_amount numeric not null default 0,
  discount numeric not null default 0,
  delivery_charge numeric not null default 0,
  payment_method text default 'cash',
  bank_name text,
  note text,
  status text not null default 'pending',
  decision_reason text,
  decided_by uuid, decided_by_name text, decided_by_role text, decided_at timestamptz,
  commission_amount numeric not null default 0,
  sale_id uuid,
  created_at timestamptz default now()
);
alter table public.officer_orders
  add column if not exists bank_name text,
  add column if not exists officer_name text,
  add column if not exists decided_by_role text;

create table if not exists public.officer_monthly_targets (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  officer_id uuid not null,
  month date not null,
  target_amount numeric not null default 0,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
do $$
begin
  create unique index if not exists officer_monthly_targets_unique_idx
    on public.officer_monthly_targets (business_id, officer_id, month);
exception when others then
  raise notice 'officer_monthly_targets unique index হয়নি (ডুপ্লিকেট থাকতে পারে): %', sqlerrm;
end $$;

create table if not exists public.access_audit_log (
  id uuid primary key default gen_random_uuid(),
  business_id uuid,
  actor_user_id uuid,
  actor_name text,
  actor_role text,
  action text not null,
  entity_type text,
  entity_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz default now()
);

create index if not exists staff_members_partner_idx on public.staff_members (partner_id);
create index if not exists staff_members_officer_idx on public.staff_members (officer_id);
create index if not exists officer_orders_business_status_idx on public.officer_orders (business_id, (status::text), created_at desc);
create index if not exists partner_inv_req_business_status_idx on public.partner_investment_requests (business_id, (status::text), created_at desc);
create index if not exists access_audit_business_idx on public.access_audit_log (business_id, created_at desc);

-- অনুমোদিত বিক্রির যোগসূত্রের কলাম
do $$
declare t text;
begin
  foreach t in array array['sales','purchases','expenses','products'] loop
    if to_regclass('public.' || t) is not null then
      execute format('alter table public.%I add column if not exists deleted_at timestamptz', t);
      execute format('alter table public.%I add column if not exists is_depot boolean', t);
    end if;
  end loop;
  if to_regclass('public.sales') is not null then
    alter table public.sales
      add column if not exists dealer_id uuid,
      add column if not exists officer_id uuid;
  end if;
  if to_regclass('public.due_payments') is not null then
    alter table public.due_payments add column if not exists officer_id uuid;
  end if;
  if to_regclass('public.products') is not null then
    alter table public.products
      add column if not exists stock_quantity numeric default 0,
      add column if not exists depot_stock_quantity numeric default 0,
      add column if not exists sale_price numeric default 0,
      add column if not exists purchase_price numeric default 0;
  end if;
  foreach t in array array['partners','partner_transactions','employees','dealers','customers','suppliers','companies','depot_dealer_ledger','due_payments'] loop
    if to_regclass('public.' || t) is not null then
      execute format('alter table public.%I add column if not exists deleted_at timestamptz', t);
      execute format('alter table public.%I add column if not exists business_id uuid', t);
    end if;
  end loop;
  if to_regclass('public.partners') is not null then
    alter table public.partners add column if not exists initial_capital numeric default 0;
  end if;
  if to_regclass('public.employees') is not null then
    alter table public.employees
      add column if not exists area text,
      add column if not exists target_amount numeric default 0,
      add column if not exists commission_rate numeric default 0;
  end if;
  foreach t in array array['dealers','customers','suppliers','companies'] loop
    if to_regclass('public.' || t) is not null then
      execute format('alter table public.%I add column if not exists due_balance numeric default 0', t);
    end if;
  end loop;
end $$;

-- সাহায্যকারী function -------------------------------------------------------
create or replace function public.app_my_staff(p_business_id uuid)
returns public.staff_members
language sql stable security definer set search_path = public
as $$
  select s.* from public.staff_members s
  where s.business_id = p_business_id
    and s.deleted_at is null
    and coalesce(lower(trim(s.status::text)), '') in ('active', 'approved', '')
    and (
      s.user_id = auth.uid()
      or (s.email is not null and lower(s.email::text) = lower(coalesce(auth.jwt() ->> 'email', '')))
    )
  order by s.created_at nulls last
  limit 1
$$;

-- plpgsql (sql নয়): sql function inline হয়ে ভেতরের app_my_staff-এর
-- EXECUTE অনুমতি authenticated-এর নামে যাচাই হতো ও আটকে যেত।
create or replace function public.app_my_role(p_business_id uuid)
returns text
language plpgsql stable security definer set search_path = public
as $$
begin
  if exists (select 1 from public.businesses b
             where b.id = p_business_id and b.owner_id = auth.uid()) then
    return 'OWNER';
  end if;
  return upper(coalesce((public.app_my_staff(p_business_id)).role::text, ''));
end $$;

create or replace function public.app_has_permission(p_business_id uuid, p_key text)
returns boolean
language plpgsql stable security definer set search_path = public
as $$
declare v_staff public.staff_members;
begin
  if public.app_my_role(p_business_id) = 'OWNER' then return true; end if;
  v_staff := public.app_my_staff(p_business_id);
  if v_staff.id is null then return false; end if;
  if coalesce(v_staff.permissions, '{}'::jsonb) ? p_key then
    return coalesce((v_staff.permissions ->> p_key)::boolean, false);
  end if;
  return true;
end $$;

create or replace function public.app_is_partner_or_officer(p_business_id uuid)
returns boolean
language plpgsql stable security definer set search_path = public
as $$
begin
  return public.app_my_role(p_business_id) in ('PARTNER', 'OFFICER');
end $$;

create or replace function public.app_audit(
  p_business_id uuid, p_action text, p_entity_type text, p_entity_id text, p_details jsonb
) returns void
language plpgsql security definer set search_path = public
as $$
declare v_staff public.staff_members;
begin
  v_staff := public.app_my_staff(p_business_id);
  insert into public.access_audit_log
    (business_id, actor_user_id, actor_name, actor_role, action, entity_type, entity_id, details)
  values (
    p_business_id, auth.uid(),
    coalesce(v_staff.name, auth.jwt() ->> 'email', ''),
    public.app_my_role(p_business_id),
    p_action, p_entity_type, p_entity_id, coalesce(p_details, '{}'::jsonb)
  );
end $$;

-- policy-তে সরাসরি app_my_staff নয় (authenticated-এর EXECUTE নেই বলে
-- আটকে যেত) — এই দুই সাহায্যকারী দিয়ে নিজের যোগসূত্রের id মাত্র।
create or replace function public.app_my_partner_id(p_business_id uuid)
returns uuid
language plpgsql stable security definer set search_path = public
as $$
begin
  return (public.app_my_staff(p_business_id)).partner_id;
end $$;
create or replace function public.app_my_officer_id(p_business_id uuid)
returns uuid
language plpgsql stable security definer set search_path = public
as $$
begin
  return (public.app_my_staff(p_business_id)).officer_id;
end $$;

revoke all on function public.app_my_staff(uuid) from public;
revoke all on function public.app_my_partner_id(uuid) from public;
revoke all on function public.app_my_officer_id(uuid) from public;
grant execute on function public.app_my_partner_id(uuid) to authenticated;
grant execute on function public.app_my_officer_id(uuid) to authenticated;
revoke all on function public.app_my_role(uuid) from public;
revoke all on function public.app_has_permission(uuid, text) from public;
revoke all on function public.app_is_partner_or_officer(uuid) from public;
revoke all on function public.app_audit(uuid, text, text, text, jsonb) from public;
grant execute on function public.app_my_role(uuid) to authenticated;
grant execute on function public.app_has_permission(uuid, text) to authenticated;
grant execute on function public.app_is_partner_or_officer(uuid) to authenticated;

-- RLS: পার্টনার/অফিসার সরাসরি ব্যবসার টেবিল পড়তে/লিখতে পারবেন না।
-- Restrictive policy permissive-এর সঙ্গে AND হয় — পুরনো ঢিলা policy
-- থাকলেও এই বাধা কাজ করে। তথ্য আসে শুধু নিচের RPC দিয়ে (নিজের/সামষ্টিক)।
do $$
declare
  t text;
  tables text[] := array[
    'products','categories','companies','customers','suppliers','dealers',
    'employees','sales','purchases','expenses','cashbox_transactions',
    'partners','depots','depot_transfers','dealer_transfers',
    'internal_transfers','depot_dealer_ledger','depot_company_ledger',
    'bonus_entries','officer_transactions','officer_roles','custom_roles',
    'expired_items','warranty_records','markets','market_shops',
    'notifications','due_payments','loans','loan_payments'
  ];
begin
  foreach t in array tables loop
    if to_regclass('public.' || t) is null then continue; end if;
    if not exists (select 1 from information_schema.columns
                   where table_schema = 'public' and table_name = t
                     and column_name = 'business_id') then continue; end if;
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists hisabpati_partner_officer_block on public.%I', t);
    execute format(
      'create policy hisabpati_partner_officer_block on public.%I '
      'as restrictive for all to authenticated '
      'using (not public.app_is_partner_or_officer(business_id)) '
      'with check (not public.app_is_partner_or_officer(business_id))', t);
  end loop;
end $$;

do $$
declare r record;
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
    if to_regclass('public.' || r.child) is null or to_regclass('public.' || r.parent) is null then continue; end if;
    if not exists (select 1 from information_schema.columns
                   where table_schema = 'public' and table_name = r.child and column_name = r.fk) then continue; end if;
    if not exists (select 1 from information_schema.columns
                   where table_schema = 'public' and table_name = r.parent and column_name = 'business_id') then continue; end if;
    execute format('alter table public.%I enable row level security', r.child);
    execute format('drop policy if exists hisabpati_partner_officer_block on public.%I', r.child);
    execute format(
      'create policy hisabpati_partner_officer_block on public.%I '
      'as restrictive for all to authenticated '
      'using (not exists (select 1 from public.%I p where p.id = %I '
      '        and public.app_is_partner_or_officer(p.business_id))) '
      'with check (not exists (select 1 from public.%I p where p.id = %I '
      '        and public.app_is_partner_or_officer(p.business_id)))',
      r.child, r.parent, r.fk, r.parent, r.fk);
  end loop;
end $$;

-- নতুন টেবিলের RLS -----------------------------------------------------------
alter table public.officer_orders enable row level security;
drop policy if exists hisabpati_officer_orders_read on public.officer_orders;
create policy hisabpati_officer_orders_read on public.officer_orders
  for select to authenticated
  using (
    public.app_my_role(business_id) = 'OWNER'
    or (public.app_my_role(business_id) = 'MANAGER'
        and public.app_has_permission(business_id, 'manager_view_pending'))
    or (public.app_my_role(business_id) = 'OFFICER'
        and officer_id = public.app_my_officer_id(business_id))
  );

alter table public.partner_investment_requests enable row level security;
drop policy if exists hisabpati_inv_req_read on public.partner_investment_requests;
create policy hisabpati_inv_req_read on public.partner_investment_requests
  for select to authenticated
  using (
    public.app_my_role(business_id) = 'OWNER'
    or (public.app_my_role(business_id) = 'MANAGER'
        and public.app_has_permission(business_id, 'manager_view_pending'))
    or (public.app_my_role(business_id) = 'PARTNER'
        and partner_id = public.app_my_partner_id(business_id))
  );

alter table public.officer_monthly_targets enable row level security;
drop policy if exists hisabpati_officer_targets_read on public.officer_monthly_targets;
create policy hisabpati_officer_targets_read on public.officer_monthly_targets
  for select to authenticated
  using (
    public.app_my_role(business_id) in ('OWNER', 'MANAGER')
    or (public.app_my_role(business_id) = 'OFFICER'
        and officer_id = public.app_my_officer_id(business_id))
  );
drop policy if exists hisabpati_officer_targets_owner_write on public.officer_monthly_targets;
create policy hisabpati_officer_targets_owner_write on public.officer_monthly_targets
  for all to authenticated
  using (public.app_my_role(business_id) = 'OWNER')
  with check (public.app_my_role(business_id) = 'OWNER');

alter table public.access_audit_log enable row level security;
drop policy if exists hisabpati_audit_read on public.access_audit_log;
create policy hisabpati_audit_read on public.access_audit_log
  for select to authenticated
  using (
    public.app_my_role(business_id) = 'OWNER'
    or (public.app_my_role(business_id) = 'MANAGER'
        and public.app_has_permission(business_id, 'manager_view_audit'))
  );
drop policy if exists hisabpati_audit_insert_self on public.access_audit_log;
create policy hisabpati_audit_insert_self on public.access_audit_log
  for insert to authenticated
  with check (
    actor_user_id = auth.uid()
    and public.app_my_role(business_id) <> ''
  );

-- পার্টনার পোর্টাল: শুধু নিজের হিসাব + নিজের মোডের সামষ্টিক হিসাব ----------
create or replace function public.app_partner_portal()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_staff public.staff_members;
  v_partner record;
  v_biz record;
  v_is_depot boolean;
  v_investment numeric := 0; v_withdrawal numeric := 0;
  v_capital numeric := 0; v_total_capital numeric := 0;
  v_partner_count int := 0;
  v_profit numeric := 0; v_margin numeric := 0; v_ledger_margin numeric := 0;
  v_expenses numeric := 0; v_ratio numeric := 0; v_share numeric := 0;
begin
  select s.* into v_staff
  from public.staff_members s
  left join public.profiles pr on pr.id = auth.uid()
  where s.deleted_at is null
    and upper(coalesce(s.role::text, '')) = 'PARTNER'
    and coalesce(lower(trim(s.status::text)), '') in ('active', 'approved', '')
    and (s.user_id = auth.uid()
         or (s.email is not null and lower(s.email::text) = lower(coalesce(auth.jwt() ->> 'email', ''))))
  order by (s.business_id = pr.business_id) desc, s.created_at nulls last
  limit 1;
  if v_staff.id is null or v_staff.partner_id is null then
    raise exception 'পার্টনারের রেকর্ড যুক্ত নেই';
  end if;

  select * into v_partner from public.partners
   where id = v_staff.partner_id and business_id = v_staff.business_id;
  if not found then raise exception 'পার্টনারের রেকর্ড পাওয়া যায়নি'; end if;
  select id, name, type::text as type into v_biz
    from public.businesses where id = v_staff.business_id;
  v_is_depot := v_biz.type = 'depot';

  select coalesce(sum(amount) filter (where amount > 0), 0),
         coalesce(sum(abs(amount)) filter (where amount < 0), 0)
    into v_investment, v_withdrawal
    from public.partner_transactions
   where partner_id = v_partner.id and deleted_at is null;
  v_capital := coalesce(v_partner.initial_capital, 0) + v_investment;

  select count(*), coalesce(sum(coalesce(p.initial_capital, 0) + coalesce(tx.inv, 0)), 0)
    into v_partner_count, v_total_capital
    from public.partners p
    left join (
      select partner_id, sum(amount) filter (where amount > 0) as inv
      from public.partner_transactions where deleted_at is null group by partner_id
    ) tx on tx.partner_id = p.id
   where p.business_id = v_staff.business_id and p.deleted_at is null;

  -- লাভ: বিক্রিমূল্য − কেনা দাম − খরচ (পার্টনার পাতার একই সূত্র;
  -- ডিপোতে ডিলারে পাঠানোর marginসহ, কোম্পানি সরাসরি পাঠালে লাভ নয়)
  select coalesce(sum(si.total - coalesce(pr.purchase_price, 0) * si.quantity), 0)
    into v_margin
    from public.sale_items si
    join public.sales sa on sa.id = si.sale_id
    left join public.products pr on pr.id = si.product_id
   where sa.business_id = v_staff.business_id and sa.deleted_at is null;
  begin
    select coalesce(sum(
      case
        when l.entry_type::text = 'transfer'
             and coalesce(l.notes, '') not like 'কোম্পানি থেকে সরাসরি ডেলিভারি%'
             and coalesce(l.notes, '') !~ '^বিক্রি[\s(]'
          then l.total_amount - coalesce(pr.purchase_price, 0) * coalesce(l.quantity, 0)
        when l.entry_type::text = 'return' and coalesce(l.is_damaged, false) = false
          then -(l.total_amount - coalesce(pr.purchase_price, 0) * coalesce(l.quantity, 0))
        else 0 end), 0)
      into v_ledger_margin
      from public.depot_dealer_ledger l
      left join public.products pr on pr.id = l.product_id
     where l.business_id = v_staff.business_id and l.deleted_at is null;
  exception when undefined_table or undefined_column then
    v_ledger_margin := 0;
  end;
  select coalesce(sum(amount), 0) into v_expenses
    from public.expenses
   where business_id = v_staff.business_id and deleted_at is null;
  v_profit := v_margin + (case when v_is_depot then v_ledger_margin else 0 end) - v_expenses;

  if v_partner_count <= 1 then
    v_ratio := 100; v_share := v_profit;
  elsif v_total_capital > 0 then
    v_ratio := v_capital / v_total_capital * 100;
    v_share := v_profit * v_capital / v_total_capital;
  end if;

  return jsonb_build_object(
    'partner', jsonb_build_object('id', v_partner.id, 'name', v_partner.name, 'phone', v_partner.phone),
    'business', jsonb_build_object('id', v_biz.id, 'name', v_biz.name, 'type', v_biz.type),
    'permissions', coalesce(v_staff.permissions, '{}'::jsonb),
    'metrics', jsonb_build_object(
      'initial_capital', coalesce(v_partner.initial_capital, 0),
      'investment', v_investment, 'withdrawal', v_withdrawal,
      'capital', v_capital, 'total_capital', v_total_capital,
      'ratio_percent', v_ratio, 'profit_total', v_profit,
      'profit_share', v_share, 'balance', v_capital + v_share - v_withdrawal),
    'transactions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id, 'amount', t.amount, 'note', t.note,
        'transaction_date', coalesce(t.transaction_date, t.date),
        'payment_method', t.payment_method::text) order by coalesce(t.transaction_date, t.date) desc)
      from public.partner_transactions t
      where t.partner_id = v_partner.id and t.deleted_at is null), '[]'::jsonb),
    'summary', jsonb_build_object(
      'today', jsonb_build_object(
        'sales', coalesce((select sum(total_amount) from public.sales
          where business_id = v_staff.business_id and deleted_at is null
            and sale_date::date = current_date), 0),
        'purchase', coalesce((select sum(total_amount) from public.purchases
          where business_id = v_staff.business_id and deleted_at is null
            and purchase_date::date = current_date), 0),
        'expense', coalesce((select sum(amount) from public.expenses
          where business_id = v_staff.business_id and deleted_at is null
            and date::date = current_date), 0)),
      'month', jsonb_build_object(
        'sales', coalesce((select sum(total_amount) from public.sales
          where business_id = v_staff.business_id and deleted_at is null
            and sale_date::date >= date_trunc('month', current_date)::date), 0),
        'purchase', coalesce((select sum(total_amount) from public.purchases
          where business_id = v_staff.business_id and deleted_at is null
            and purchase_date::date >= date_trunc('month', current_date)::date), 0),
        'expense', coalesce((select sum(amount) from public.expenses
          where business_id = v_staff.business_id and deleted_at is null
            and date::date >= date_trunc('month', current_date)::date), 0)),
      'receivable',
        coalesce((select sum(due_balance) from public.dealers
          where business_id = v_staff.business_id and deleted_at is null), 0)
        + coalesce((select sum(due_balance) from public.customers
          where business_id = v_staff.business_id and deleted_at is null), 0),
      'payable',
        coalesce((select sum(due_balance) from public.suppliers
          where business_id = v_staff.business_id and deleted_at is null), 0)
        + coalesce((select sum(due_balance) from public.companies
          where business_id = v_staff.business_id and deleted_at is null), 0),
      'stock_value', coalesce((select sum(
          (case when v_is_depot then coalesce(depot_stock_quantity, 0)
                else coalesce(stock_quantity, 0) end) * coalesce(purchase_price, 0))
        from public.products
        where business_id = v_staff.business_id and deleted_at is null), 0),
      'stock_items', coalesce((
        select jsonb_agg(jsonb_build_object('name', name,
          'stock', case when v_is_depot then coalesce(depot_stock_quantity, 0)
                        else coalesce(stock_quantity, 0) end) order by name)
        from public.products
        where business_id = v_staff.business_id and deleted_at is null), '[]'::jsonb)),
    'daily', coalesce((
      select jsonb_agg(x order by x ->> 'date' desc) from (
        select jsonb_build_object('date', sale_date::date, 'label', 'বিক্রি', 'amount', total_amount) as x
          from public.sales where business_id = v_staff.business_id and deleted_at is null
        union all
        select jsonb_build_object('date', purchase_date::date, 'label', 'মাল কেনা', 'amount', -total_amount)
          from public.purchases where business_id = v_staff.business_id and deleted_at is null
        union all
        select jsonb_build_object('date', date::date,
                 'label', 'খরচ — ' || coalesce(expense_type::text, ''), 'amount', -amount)
          from public.expenses where business_id = v_staff.business_id and deleted_at is null
        order by 1 desc limit 30
      ) d), '[]'::jsonb),
    'requests', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.created_at desc)
      from public.partner_investment_requests r
      where r.partner_id = v_partner.id and r.business_id = v_staff.business_id), '[]'::jsonb)
  );
end $$;

-- বিনিয়োগ আবেদন: পেন্ডিং; মালিকের অনুমোদনেই হিসাবে ওঠে -------------------
create or replace function public.app_submit_investment_request(
  p_amount numeric, p_payment_method text, p_note text, p_date date
) returns uuid
language plpgsql security definer set search_path = public
as $$
declare v_staff public.staff_members; v_id uuid; v_name text;
begin
  select s.* into v_staff from public.staff_members s
  where s.deleted_at is null
    and upper(coalesce(s.role::text, '')) = 'PARTNER'
    and coalesce(lower(trim(s.status::text)), '') in ('active', 'approved', '')
    and (s.user_id = auth.uid()
         or (s.email is not null and lower(s.email::text) = lower(coalesce(auth.jwt() ->> 'email', ''))))
  order by s.created_at nulls last limit 1;
  if v_staff.id is null or v_staff.partner_id is null then
    raise exception 'পার্টনারের রেকর্ড যুক্ত নেই';
  end if;
  if not public.app_has_permission(v_staff.business_id, 'partner_invest_request') then
    raise exception 'বিনিয়োগের আবেদনের অনুমতি বন্ধ আছে';
  end if;
  if coalesce(p_amount, 0) <= 0 then raise exception 'বিনিয়োগের পরিমাণ দিন'; end if;
  select name into v_name from public.partners where id = v_staff.partner_id;
  insert into public.partner_investment_requests
    (business_id, partner_id, partner_name, staff_member_id, amount,
     payment_method, note, requested_date, status)
  values (v_staff.business_id, v_staff.partner_id, v_name, v_staff.id,
          round(p_amount), coalesce(nullif(p_payment_method, ''), 'cash'),
          p_note, coalesce(p_date, current_date), 'pending')
  returning id into v_id;
  perform public.app_audit(v_staff.business_id, 'investment_request',
    'partner_investment_request', v_id::text,
    jsonb_build_object('amount', round(p_amount)));
  return v_id;
end $$;

create or replace function public.app_decide_investment_request(
  p_request_id uuid, p_approve boolean, p_reason text
) returns void
language plpgsql security definer set search_path = public
as $$
declare v_req record; v_tx_id uuid;
begin
  select * into v_req from public.partner_investment_requests
   where id = p_request_id for update;
  if not found then raise exception 'আবেদনটি পাওয়া যাচ্ছে না'; end if;
  if public.app_my_role(v_req.business_id) <> 'OWNER' then
    raise exception 'বিনিয়োগের আবেদন শুধু মূল মালিকই অনুমোদন/বাতিল করতে পারবেন';
  end if;
  if v_req.status::text <> 'pending' then raise exception 'আবেদনটি আগেই সিদ্ধান্ত হয়েছে'; end if;
  if not p_approve and coalesce(trim(p_reason), '') = '' then
    raise exception 'বাতিলের কারণ লিখুন';
  end if;
  if p_approve then
    insert into public.partner_transactions
      (partner_id, business_id, type, amount, note, transaction_date, date, payment_method)
    values (v_req.partner_id, v_req.business_id, 'investment', v_req.amount,
            'বিনিয়োগ আবেদন অনুমোদিত' || case when coalesce(v_req.note, '') <> ''
              then ' — ' || v_req.note else '' end,
            v_req.requested_date, v_req.requested_date, v_req.payment_method)
    returning id into v_tx_id;
    update public.partner_investment_requests
       set status = 'approved', partner_transaction_id = v_tx_id,
           decided_by = auth.uid(),
           decided_by_name = coalesce(auth.jwt() ->> 'email', 'মালিক'),
           decided_at = now()
     where id = p_request_id;
  else
    update public.partner_investment_requests
       set status = 'rejected', decision_reason = trim(p_reason),
           decided_by = auth.uid(),
           decided_by_name = coalesce(auth.jwt() ->> 'email', 'মালিক'),
           decided_at = now()
     where id = p_request_id;
  end if;
  perform public.app_audit(v_req.business_id,
    case when p_approve then 'investment_approved' else 'investment_rejected' end,
    'partner_investment_request', p_request_id::text,
    jsonb_build_object('amount', v_req.amount, 'reason', coalesce(p_reason, '')));
end $$;

-- অফিসার পোর্টাল: শুধু নিজের অর্ডার/আদায়/কমিশন/টার্গেট --------------------
create or replace function public.app_officer_portal()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_staff public.staff_members;
  v_officer record;
  v_biz record;
  v_is_depot boolean;
  v_target numeric := 0;
begin
  select s.* into v_staff
  from public.staff_members s
  left join public.profiles pr on pr.id = auth.uid()
  where s.deleted_at is null
    and upper(coalesce(s.role::text, '')) = 'OFFICER'
    and coalesce(lower(trim(s.status::text)), '') in ('active', 'approved', '')
    and (s.user_id = auth.uid()
         or (s.email is not null and lower(s.email::text) = lower(coalesce(auth.jwt() ->> 'email', ''))))
  order by (s.business_id = pr.business_id) desc, s.created_at nulls last
  limit 1;
  if v_staff.id is null or v_staff.officer_id is null then
    raise exception 'অফিসারের রেকর্ড যুক্ত নেই';
  end if;
  select * into v_officer from public.employees
   where id = v_staff.officer_id and business_id = v_staff.business_id;
  if not found then raise exception 'অফিসারের রেকর্ড পাওয়া যায়নি'; end if;
  select id, name, type::text as type into v_biz
    from public.businesses where id = v_staff.business_id;
  v_is_depot := v_biz.type = 'depot';

  select coalesce(
    (select target_amount from public.officer_monthly_targets
      where business_id = v_staff.business_id and officer_id = v_officer.id
        and month = date_trunc('month', current_date)::date),
    v_officer.target_amount, 0) into v_target;

  return jsonb_build_object(
    'officer', jsonb_build_object(
      'id', v_officer.id, 'name', v_officer.name, 'phone', v_officer.phone,
      'area', v_officer.area, 'commission_rate', coalesce(v_officer.commission_rate, 0),
      'target_amount', coalesce(v_officer.target_amount, 0)),
    'business', jsonb_build_object('id', v_biz.id, 'name', v_biz.name, 'type', v_biz.type),
    'permissions', coalesce(v_staff.permissions, '{}'::jsonb),
    'target', v_target,
    'achieved_month', coalesce((
      select sum(total_amount) from public.officer_orders
       where business_id = v_staff.business_id and officer_id = v_officer.id
         and status::text = 'approved'
         and decided_at >= date_trunc('month', current_date)), 0),
    'commission_month', coalesce((
      select sum(commission_amount) from public.officer_orders
       where business_id = v_staff.business_id and officer_id = v_officer.id
         and status::text = 'approved'
         and decided_at >= date_trunc('month', current_date)), 0),
    'commission_total', coalesce((
      select sum(commission_amount) from public.officer_orders
       where business_id = v_staff.business_id and officer_id = v_officer.id
         and status::text = 'approved'), 0),
    'orders', coalesce((
      select jsonb_agg(to_jsonb(o) order by o.created_at desc)
      from public.officer_orders o
      where o.business_id = v_staff.business_id and o.officer_id = v_officer.id), '[]'::jsonb),
    'collections', coalesce((
      select jsonb_agg(x order by x ->> 'payment_date' desc) from (
        select jsonb_build_object('id', o.id, 'party_name', o.party_name,
                 'amount', o.paid_amount, 'payment_date', o.decided_at::date,
                 'note', 'অনুমোদিত অর্ডারের জমা') as x
          from public.officer_orders o
         where o.business_id = v_staff.business_id and o.officer_id = v_officer.id
           and o.status::text = 'approved' and o.paid_amount > 0
        union all
        select jsonb_build_object('id', d.id, 'party_name', d.party_name,
                 'amount', d.amount, 'payment_date', d.payment_date, 'note', d.note)
          from public.due_payments d
         where d.business_id = v_staff.business_id and d.officer_id = v_officer.id
           and d.deleted_at is null and d.direction::text in ('in', 'received')
      ) c), '[]'::jsonb),
    'dealers', case when v_is_depot then coalesce((
        select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by name)
        from public.dealers
        where business_id = v_staff.business_id and deleted_at is null), '[]'::jsonb)
      else coalesce((
        select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by name)
        from public.customers
        where business_id = v_staff.business_id and deleted_at is null), '[]'::jsonb) end,
    'products', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'name', name,
        'rate', coalesce(sale_price, 0),
        'stock', case when v_is_depot then coalesce(depot_stock_quantity, 0)
                      else coalesce(stock_quantity, 0) end) order by name)
      from public.products
      where business_id = v_staff.business_id and deleted_at is null), '[]'::jsonb)
  );
end $$;

-- অর্ডার কাটা: পেন্ডিং — স্টক/বাকি/লেজারে ওঠে না ---------------------------
create or replace function public.app_submit_officer_order(
  p_party_id uuid, p_items jsonb, p_paid numeric,
  p_discount numeric, p_delivery numeric, p_payment_method text, p_note text
) returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_staff public.staff_members;
  v_biz_type text; v_is_depot boolean;
  v_party_name text; v_party_type text;
  v_items jsonb := '[]'::jsonb;
  v_item jsonb; v_product record;
  v_qty numeric; v_rate numeric; v_subtotal numeric := 0;
  v_total numeric; v_id uuid; v_officer_name text;
begin
  select s.* into v_staff from public.staff_members s
  where s.deleted_at is null
    and upper(coalesce(s.role::text, '')) = 'OFFICER'
    and coalesce(lower(trim(s.status::text)), '') in ('active', 'approved', '')
    and (s.user_id = auth.uid()
         or (s.email is not null and lower(s.email::text) = lower(coalesce(auth.jwt() ->> 'email', ''))))
  order by s.created_at nulls last limit 1;
  if v_staff.id is null or v_staff.officer_id is null then
    raise exception 'অফিসারের রেকর্ড যুক্ত নেই';
  end if;
  if not public.app_has_permission(v_staff.business_id, 'officer_create_order') then
    raise exception 'অর্ডার কাটার অনুমতি বন্ধ আছে';
  end if;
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
    v_subtotal := v_subtotal + round(v_qty) * round(v_rate);
    v_items := v_items || jsonb_build_object(
      'product_id', v_product.id, 'name', v_product.name,
      'quantity', round(v_qty), 'rate', round(v_rate),
      'total', round(v_qty) * round(v_rate));
  end loop;
  v_total := greatest(0, v_subtotal - coalesce(round(p_discount), 0)
                          + coalesce(round(p_delivery), 0));
  select name into v_officer_name from public.employees where id = v_staff.officer_id;
  insert into public.officer_orders
    (business_id, officer_id, officer_name, staff_member_id, party_type,
     party_id, party_name, items, total_amount, paid_amount, due_amount,
     discount, delivery_charge, payment_method, note, status)
  values (v_staff.business_id, v_staff.officer_id, v_officer_name, v_staff.id,
          v_party_type, p_party_id, v_party_name, v_items, v_total,
          coalesce(round(p_paid), 0), greatest(0, v_total - coalesce(round(p_paid), 0)),
          coalesce(round(p_discount), 0), coalesce(round(p_delivery), 0),
          coalesce(nullif(p_payment_method, ''), 'cash'), p_note, 'pending')
  returning id into v_id;
  perform public.app_audit(v_staff.business_id, 'officer_order_submitted',
    'officer_order', v_id::text,
    jsonb_build_object('total', v_total, 'party', v_party_name));
  return v_id;
end $$;

-- অনুমোদন: তখনই ফাইনাল বিক্রি (স্টক/বাকি/লেজার একসাথে, atomic) -------------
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

  perform public.app_audit(v_order.business_id, 'officer_order_approved',
    'officer_order', p_order_id::text,
    jsonb_build_object('total', v_order.total_amount, 'sale_id', v_sale_id));
end $$;

revoke all on function public.app_partner_portal() from public;
revoke all on function public.app_officer_portal() from public;
revoke all on function public.app_submit_investment_request(numeric, text, text, date) from public;
revoke all on function public.app_decide_investment_request(uuid, boolean, text) from public;
revoke all on function public.app_submit_officer_order(uuid, jsonb, numeric, numeric, numeric, text, text) from public;
revoke all on function public.app_decide_officer_order(uuid, boolean, text) from public;
grant execute on function public.app_partner_portal() to authenticated;
grant execute on function public.app_officer_portal() to authenticated;
grant execute on function public.app_submit_investment_request(numeric, text, text, date) to authenticated;
grant execute on function public.app_decide_investment_request(uuid, boolean, text) to authenticated;
grant execute on function public.app_submit_officer_order(uuid, jsonb, numeric, numeric, numeric, text, text) to authenticated;
grant execute on function public.app_decide_officer_order(uuid, boolean, text) to authenticated;
