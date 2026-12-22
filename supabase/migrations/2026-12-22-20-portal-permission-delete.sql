-- ============================================================================
-- 2026-12-22-20-portal-permission-delete.sql — fix22 (2026-12-22)
-- SQL ১৭/১৮/১৯-এর পর চালান। idempotent, ডাটা মোছে না, enum তুলনা ::text-এ।
--   ১. পোর্টাল RPC-তে দেখার অনুমতি সার্ভারেই কার্যকর — বন্ধ অংশ ফেরত নয়।
--   ২. পার্টনার পোর্টালের লাভ মালিকের সূত্রে: ছাড় বাদ, কেনা দাম না পাওয়া
--      লাইন লাভে নয়, মোড-ছাঁকনি, ঢাকার তারিখ, ডিপো বিক্রিতে ডিলারে
--      পাঠানো (dispatch) যোগ, বাকি/অগ্রিম আলাদা।
--   ৩. দুই মোডে পার্টনার/অফিসার হলে জমা প্রোফাইলের (profiles.business_id)
--      ব্যবসার রেকর্ডই আগে।
--   ৪. অফিসার অর্ডারে paid ০..মোট, discount/delivery ঋণাত্মক নয় (SQL+trigger)।
--   ৫. বিনিয়োগ আবেদনে bank_name; অনুমোদনে লেনদেনেও ব্যাংকের নাম ওঠে।
--   ৬. banks-এ পার্টনার/অফিসার বাধা (restrictive RLS), audit insert সীমাবদ্ধ,
--      ম্যানেজারের টার্গেট পড়ায় manager_view_pending।
--   ৭. safe delete-এর ঘর: businesses/banks/officer_roles-এ deleted_at।
-- ============================================================================

-- ৭) safe delete-এর ঘর -------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['businesses','banks','officer_roles'] loop
    if to_regclass('public.' || t) is not null then
      execute format('alter table public.%I add column if not exists deleted_at timestamptz', t);
    else
      raise notice '% টেবিল নেই — deleted_at বাদ গেল।', t;
    end if;
  end loop;
  if to_regclass('public.partner_investment_requests') is not null then
    alter table public.partner_investment_requests add column if not exists bank_name text;
  end if;
  if to_regclass('public.partner_transactions') is not null then
    alter table public.partner_transactions add column if not exists bank_name text;
  end if;
  -- ডিলার আদায়ে কোন অফিসার আদায় করলেন (অফিসার পোর্টালের আদায় তালিকা)।
  if to_regclass('public.depot_dealer_ledger') is not null then
    alter table public.depot_dealer_ledger add column if not exists officer_id uuid;
  end if;
end $$;

-- ৬) banks: পার্টনার/অফিসার সরাসরি ঢুকতে পারবেন না ---------------------------
do $$
begin
  if to_regclass('public.banks') is null then
    raise notice 'banks টেবিল নেই (SQL 18 চলেনি) — RLS অংশ বাদ।';
    return;
  end if;
  execute 'alter table public.banks enable row level security';
  execute 'drop policy if exists hisabpati_partner_officer_block on public.banks';
  execute 'create policy hisabpati_partner_officer_block on public.banks '
       || 'as restrictive for all to authenticated '
       || 'using (not public.app_is_partner_or_officer(business_id)) '
       || 'with check (not public.app_is_partner_or_officer(business_id))';
end $$;

-- ৬) ম্যানেজারের টার্গেট পড়া: manager_view_pending লাগবে ----------------------
do $$
begin
  if to_regclass('public.officer_monthly_targets') is null then return; end if;
  execute 'drop policy if exists hisabpati_officer_targets_read on public.officer_monthly_targets';
  execute $p$create policy hisabpati_officer_targets_read on public.officer_monthly_targets
    for select to authenticated
    using (
      public.app_my_role(business_id) = 'OWNER'
      or (public.app_my_role(business_id) = 'MANAGER'
          and public.app_has_permission(business_id, 'manager_view_pending'))
      or (public.app_my_role(business_id) = 'OFFICER'
          and officer_id = public.app_my_officer_id(business_id))
    )$p$;
end $$;

-- ৬) audit insert: নিজের নামে, নিজের আসল রোলে, শুধু চেনা action ------------
do $$
begin
  if to_regclass('public.access_audit_log') is null then return; end if;
  execute 'drop policy if exists hisabpati_audit_insert_self on public.access_audit_log';
  execute $p$create policy hisabpati_audit_insert_self on public.access_audit_log
    for insert to authenticated
    with check (
      actor_user_id = auth.uid()
      and public.app_my_role(business_id) <> ''
      and coalesce(actor_role::text, '') = public.app_my_role(business_id)
      and action::text in ('login', 'staff_created', 'account_enabled',
        'account_disabled', 'permission_granted', 'permission_revoked',
        'officer_target_set', 'officer_target_deleted', 'pending_user_deleted',
        'business_deleted', 'business_restored')
    )$p$;
end $$;

-- ৪) অফিসার অর্ডারের অঙ্ক-পাহারা (পুরনো পেন্ডিং অর্ডারেও) ----------------------
create or replace function public.app_officer_order_guard()
returns trigger
language plpgsql set search_path = public
as $$
begin
  if coalesce(new.discount, 0) < 0 then
    raise exception 'ছাড় ঋণাত্মক হতে পারে না';
  end if;
  if coalesce(new.delivery_charge, 0) < 0 then
    raise exception 'ডেলিভারি চার্জ ঋণাত্মক হতে পারে না';
  end if;
  if coalesce(new.paid_amount, 0) < 0
     or coalesce(new.paid_amount, 0) > coalesce(new.total_amount, 0) then
    raise exception 'জমার পরিমাণ ০ থেকে মোটের মধ্যে হতে হবে';
  end if;
  return new;
end $$;
do $$
begin
  if to_regclass('public.officer_orders') is null then return; end if;
  execute 'drop trigger if exists hisabpati_officer_order_guard on public.officer_orders';
  execute 'create trigger hisabpati_officer_order_guard '
       || 'before insert or update on public.officer_orders '
       || 'for each row execute function public.app_officer_order_guard()';
end $$;

-- ১–৩) পার্টনার পোর্টাল -------------------------------------------------------
create or replace function public.app_partner_portal()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_staff public.staff_members;
  v_partner record;
  v_biz record;
  v_is_depot boolean;
  v_today date := (now() at time zone 'Asia/Dhaka')::date;
  v_month_start date := date_trunc('month', (now() at time zone 'Asia/Dhaka'))::date;
  v_can_own boolean; v_can_summary boolean; v_can_daily boolean;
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
  v_can_own := public.app_has_permission(v_staff.business_id, 'partner_own');
  v_can_summary := public.app_has_permission(v_staff.business_id, 'partner_summary');
  v_can_daily := public.app_has_permission(v_staff.business_id, 'partner_daily');

  if v_can_own then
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
     where p.business_id = v_staff.business_id and p.deleted_at is null
       and coalesce(p.is_depot, false) = v_is_depot;

    -- লাভ মালিকের সূত্রে: কেনা দাম পাওয়া লাইনের (বিক্রিমূল্য − কেনা দাম)
    -- − ওই লাইনের ভাগের ছাড় − খরচ। কেনা দাম না পাওয়া লাইন লাভে নয়।
    select coalesce(sum(per_sale.margin), 0) into v_margin
    from (
      select
        sum(si.total - pr.purchase_price * si.quantity)
          filter (where pr.purchase_price is not null)
        - coalesce(sa.discount, 0)
          * case when sum(si.total) > 0
              then least(greatest(coalesce(sum(si.total) filter (where pr.purchase_price is not null), 0), 0), sum(si.total)) / sum(si.total)
              else 1 end
          as margin
      from public.sales sa
      join public.sale_items si on si.sale_id = sa.id
      left join public.products pr on pr.id = si.product_id
     where sa.business_id = v_staff.business_id and sa.deleted_at is null
       and coalesce(sa.is_depot, false) = v_is_depot
     group by sa.id, sa.discount
    ) per_sale;
    begin
      select coalesce(sum(
        case
          when pr.purchase_price is null then 0
          when l.entry_type::text = 'transfer'
               and coalesce(l.notes, '') not like 'কোম্পানি থেকে সরাসরি ডেলিভারি%'
               and coalesce(l.notes, '') !~ '^বিক্রি[\s(]'
            then l.total_amount - pr.purchase_price * coalesce(l.quantity, 0)
          when l.entry_type::text = 'return' and coalesce(l.is_damaged, false) = false
            then -(l.total_amount - pr.purchase_price * coalesce(l.quantity, 0))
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
     where business_id = v_staff.business_id and deleted_at is null
       and coalesce(is_depot, false) = v_is_depot;
    v_profit := v_margin + (case when v_is_depot then v_ledger_margin else 0 end) - v_expenses;
    if v_partner_count <= 1 then
      v_ratio := 100; v_share := v_profit;
    elsif v_total_capital > 0 then
      v_ratio := v_capital / v_total_capital * 100;
      v_share := v_profit * v_capital / v_total_capital;
    end if;
  end if;

  return jsonb_build_object(
    'partner', jsonb_build_object('id', v_partner.id, 'name', v_partner.name, 'phone', v_partner.phone),
    'business', jsonb_build_object('id', v_biz.id, 'name', v_biz.name, 'type', v_biz.type),
    'permissions', coalesce(v_staff.permissions, '{}'::jsonb),
    'metrics', case when v_can_own then jsonb_build_object(
      'initial_capital', coalesce(v_partner.initial_capital, 0),
      'investment', v_investment, 'withdrawal', v_withdrawal,
      'capital', v_capital, 'total_capital', v_total_capital,
      'ratio_percent', v_ratio, 'profit_total', v_profit,
      'profit_share', v_share, 'balance', v_capital + v_share - v_withdrawal)
      else null end,
    'transactions', case when v_can_own then coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id, 'amount', t.amount, 'note', t.note,
        'transaction_date', coalesce(t.transaction_date, t.date),
        'payment_method', t.payment_method::text,
        'bank_name', t.bank_name) order by coalesce(t.transaction_date, t.date) desc)
      from public.partner_transactions t
      where t.partner_id = v_partner.id and t.deleted_at is null), '[]'::jsonb)
      else '[]'::jsonb end,
    'summary', case when v_can_summary then jsonb_build_object(
      'today', jsonb_build_object(
        'sales', coalesce((select sum(total_amount) from public.sales
          where business_id = v_staff.business_id and deleted_at is null
            and coalesce(is_depot, false) = v_is_depot
            and sale_date::date = v_today), 0)
          + case when v_is_depot then coalesce((select sum(total_amount)
              from public.depot_dealer_ledger
             where business_id = v_staff.business_id and deleted_at is null
               and entry_type::text = 'transfer'
               and coalesce(notes, '') not like 'কোম্পানি থেকে সরাসরি ডেলিভারি%'
               and coalesce(notes, '') !~ '^বিক্রি[\s(]'
               and entry_date::date = v_today), 0) else 0 end,
        'purchase', coalesce((select sum(total_amount) from public.purchases
          where business_id = v_staff.business_id and deleted_at is null
            and coalesce(is_depot, false) = v_is_depot
            and purchase_date::date = v_today), 0),
        'expense', coalesce((select sum(amount) from public.expenses
          where business_id = v_staff.business_id and deleted_at is null
            and coalesce(is_depot, false) = v_is_depot
            and date::date = v_today), 0)),
      'month', jsonb_build_object(
        'sales', coalesce((select sum(total_amount) from public.sales
          where business_id = v_staff.business_id and deleted_at is null
            and coalesce(is_depot, false) = v_is_depot
            and sale_date::date >= v_month_start), 0)
          + case when v_is_depot then coalesce((select sum(total_amount)
              from public.depot_dealer_ledger
             where business_id = v_staff.business_id and deleted_at is null
               and entry_type::text = 'transfer'
               and coalesce(notes, '') not like 'কোম্পানি থেকে সরাসরি ডেলিভারি%'
               and coalesce(notes, '') !~ '^বিক্রি[\s(]'
               and entry_date::date >= v_month_start), 0) else 0 end,
        'purchase', coalesce((select sum(total_amount) from public.purchases
          where business_id = v_staff.business_id and deleted_at is null
            and coalesce(is_depot, false) = v_is_depot
            and purchase_date::date >= v_month_start), 0),
        'expense', coalesce((select sum(amount) from public.expenses
          where business_id = v_staff.business_id and deleted_at is null
            and coalesce(is_depot, false) = v_is_depot
            and date::date >= v_month_start), 0)),
      'receivable', case when v_is_depot
        then coalesce((select sum(greatest(due_balance, 0)) from public.dealers
          where business_id = v_staff.business_id and deleted_at is null), 0)
        else coalesce((select sum(greatest(due_balance, 0)) from public.customers
          where business_id = v_staff.business_id and deleted_at is null), 0) end,
      'receivable_advance', case when v_is_depot
        then coalesce((select sum(greatest(-due_balance, 0)) from public.dealers
          where business_id = v_staff.business_id and deleted_at is null), 0)
        else coalesce((select sum(greatest(-due_balance, 0)) from public.customers
          where business_id = v_staff.business_id and deleted_at is null), 0) end,
      'payable', case when v_is_depot
        then coalesce((select sum(greatest(due_balance, 0)) from public.companies
          where business_id = v_staff.business_id and deleted_at is null), 0)
        else coalesce((select sum(greatest(due_balance, 0)) from public.suppliers
          where business_id = v_staff.business_id and deleted_at is null), 0) end,
      'payable_advance', case when v_is_depot
        then coalesce((select sum(greatest(-due_balance, 0)) from public.companies
          where business_id = v_staff.business_id and deleted_at is null), 0)
        else coalesce((select sum(greatest(-due_balance, 0)) from public.suppliers
          where business_id = v_staff.business_id and deleted_at is null), 0) end,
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
        where business_id = v_staff.business_id and deleted_at is null), '[]'::jsonb))
      else null end,
    'daily', case when v_can_daily then coalesce((
      select jsonb_agg(x order by (x ->> 'date') desc) from (
        select jsonb_build_object('date', d, 'label', label, 'amount', amount) as x
        from (
          select sale_date::date as d, 'বিক্রি' as label, total_amount as amount
            from public.sales
           where business_id = v_staff.business_id and deleted_at is null
             and coalesce(is_depot, false) = v_is_depot
          union all
          select entry_date::date, 'ডিলারে পাঠানো', total_amount
            from public.depot_dealer_ledger
           where v_is_depot and business_id = v_staff.business_id
             and deleted_at is null and entry_type::text = 'transfer'
             and coalesce(notes, '') not like 'কোম্পানি থেকে সরাসরি ডেলিভারি%'
             and coalesce(notes, '') !~ '^বিক্রি[\s(]'
          union all
          select purchase_date::date, 'মাল কেনা', -total_amount
            from public.purchases
           where business_id = v_staff.business_id and deleted_at is null
             and coalesce(is_depot, false) = v_is_depot
          union all
          select date::date, 'খরচ — ' || coalesce(expense_type::text, ''), -amount
            from public.expenses
           where business_id = v_staff.business_id and deleted_at is null
             and coalesce(is_depot, false) = v_is_depot
        ) rows_all
        order by d desc limit 30
      ) d), '[]'::jsonb) else '[]'::jsonb end,
    'requests', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.created_at desc)
      from public.partner_investment_requests r
      where r.partner_id = v_partner.id and r.business_id = v_staff.business_id), '[]'::jsonb)
  );
end $$;

-- ৫) বিনিয়োগ আবেদন: bank_nameসহ (পুরনো signature বাদ) -----------------------
drop function if exists public.app_submit_investment_request(numeric, text, text, date);
create or replace function public.app_submit_investment_request(
  p_amount numeric, p_payment_method text, p_note text, p_date date,
  p_bank_name text default null
) returns uuid
language plpgsql security definer set search_path = public
as $$
declare v_staff public.staff_members; v_id uuid; v_name text;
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
  if not public.app_has_permission(v_staff.business_id, 'partner_invest_request') then
    raise exception 'বিনিয়োগের আবেদনের অনুমতি বন্ধ আছে';
  end if;
  if coalesce(p_amount, 0) <= 0 then raise exception 'বিনিয়োগের পরিমাণ দিন'; end if;
  select name into v_name from public.partners where id = v_staff.partner_id;
  insert into public.partner_investment_requests
    (business_id, partner_id, partner_name, staff_member_id, amount,
     payment_method, bank_name, note, requested_date, status)
  values (v_staff.business_id, v_staff.partner_id, v_name, v_staff.id,
          round(p_amount), coalesce(nullif(p_payment_method, ''), 'cash'),
          nullif(trim(coalesce(p_bank_name, '')), ''),
          p_note, coalesce(p_date, (now() at time zone 'Asia/Dhaka')::date), 'pending')
  returning id into v_id;
  perform public.app_audit(v_staff.business_id, 'investment_request',
    'partner_investment_request', v_id::text,
    jsonb_build_object('amount', round(p_amount)));
  return v_id;
end $$;

-- ৫) অনুমোদনে ব্যাংকের নাম লেনদেনেও ওঠে ---------------------------------------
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
      (partner_id, business_id, type, amount, note, transaction_date, date, payment_method, bank_name)
    values (v_req.partner_id, v_req.business_id, 'investment', v_req.amount,
            'বিনিয়োগ আবেদন অনুমোদিত' || case when coalesce(v_req.note, '') <> ''
              then ' — ' || v_req.note else '' end,
            v_req.requested_date, v_req.requested_date, v_req.payment_method, v_req.bank_name)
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

-- ১,৩) অফিসার পোর্টাল ----------------------------------------------------------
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
  v_month_start timestamptz :=
    date_trunc('month', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka';
  v_can_orders boolean; v_can_create boolean; v_can_collections boolean;
  v_can_commission boolean; v_can_target boolean;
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
  v_can_orders := public.app_has_permission(v_staff.business_id, 'officer_orders');
  v_can_create := public.app_has_permission(v_staff.business_id, 'officer_create_order');
  v_can_collections := public.app_has_permission(v_staff.business_id, 'officer_collections');
  v_can_commission := public.app_has_permission(v_staff.business_id, 'officer_commission');
  v_can_target := public.app_has_permission(v_staff.business_id, 'officer_target');

  if v_can_target then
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
      'commission_rate', case when v_can_commission then coalesce(v_officer.commission_rate, 0) else null end,
      'target_amount', case when v_can_target then coalesce(v_officer.target_amount, 0) else null end),
    'business', jsonb_build_object('id', v_biz.id, 'name', v_biz.name, 'type', v_biz.type),
    'permissions', coalesce(v_staff.permissions, '{}'::jsonb),
    'target', case when v_can_target then v_target else null end,
    'achieved_month', case when v_can_target then coalesce((
      select sum(total_amount) from public.officer_orders
       where business_id = v_staff.business_id and officer_id = v_officer.id
         and status::text = 'approved'
         and decided_at >= v_month_start), 0) else null end,
    'commission_month', case when v_can_commission then coalesce((
      select sum(commission_amount) from public.officer_orders
       where business_id = v_staff.business_id and officer_id = v_officer.id
         and status::text = 'approved'
         and decided_at >= v_month_start), 0) else null end,
    'commission_total', case when v_can_commission then coalesce((
      select sum(commission_amount) from public.officer_orders
       where business_id = v_staff.business_id and officer_id = v_officer.id
         and status::text = 'approved'), 0) else null end,
    'orders', case when v_can_orders then coalesce((
      select jsonb_agg(to_jsonb(o) order by o.created_at desc)
      from public.officer_orders o
      where o.business_id = v_staff.business_id and o.officer_id = v_officer.id), '[]'::jsonb)
      else '[]'::jsonb end,
    'collections', case when v_can_collections then coalesce((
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
        union all
        select jsonb_build_object('id', l.id,
                 'party_name', coalesce((select name from public.dealers dl where dl.id = l.dealer_id), 'ডিলার'),
                 'amount', l.total_amount, 'payment_date', l.entry_date::date, 'note', l.notes)
          from public.depot_dealer_ledger l
         where l.business_id = v_staff.business_id and l.officer_id = v_officer.id
           and l.deleted_at is null and l.entry_type::text = 'payment'
           and l.total_amount > 0
      ) c), '[]'::jsonb) else '[]'::jsonb end,
    'dealers', case when not v_can_create then '[]'::jsonb
      when v_is_depot then coalesce((
        select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by name)
        from public.dealers
        where business_id = v_staff.business_id and deleted_at is null), '[]'::jsonb)
      else coalesce((
        select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by name)
        from public.customers
        where business_id = v_staff.business_id and deleted_at is null), '[]'::jsonb) end,
    'products', case when v_can_create then coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'name', name,
        'rate', coalesce(sale_price, 0),
        'stock', case when v_is_depot then coalesce(depot_stock_quantity, 0)
                      else coalesce(stock_quantity, 0) end) order by name)
      from public.products
      where business_id = v_staff.business_id and deleted_at is null), '[]'::jsonb)
      else '[]'::jsonb end
  );
end $$;

-- ৩,৪) অর্ডার কাটা: অঙ্ক যাচাই + প্রোফাইলের ব্যবসা আগে --------------------------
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
  v_discount numeric := coalesce(round(p_discount), 0);
  v_delivery numeric := coalesce(round(p_delivery), 0);
  v_paid numeric := coalesce(round(p_paid), 0);
  v_total numeric; v_id uuid; v_officer_name text;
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

grant execute on function public.app_partner_portal() to authenticated;
grant execute on function public.app_officer_portal() to authenticated;
grant execute on function public.app_submit_officer_order(uuid, jsonb, numeric, numeric, numeric, text, text) to authenticated;
grant execute on function public.app_submit_investment_request(numeric, text, text, date, text) to authenticated;
grant execute on function public.app_decide_investment_request(uuid, boolean, text) to authenticated;
