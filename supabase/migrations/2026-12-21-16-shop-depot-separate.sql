-- ============================================================================
-- 2026-12-21-16-shop-depot-separate.sql — দোকান ও ডিপো সম্পূর্ণ আলাদা (fix16)
-- ============================================================================
-- Hazrat-এর সিদ্ধান্ত 2026-12-21: দোকান ও ডিপোর কোনো ডাটা ভাগাভাগি হবে না।
-- অ্যাপ এখন শুধু সক্রিয় ব্যবসার ডাটা আনে; এই SQL পুরনো ডাটা দুই ব্যবসায়
-- আলাদা রেকর্ডে সাজিয়ে দেয়, যাতে কোনো মোডেই কিছু হারিয়ে না যায়।
--
-- enum-সুরক্ষা: businesses.type (business_mode) সহ সব তুলনা ::text-এ,
-- বসানোর সময় আসল টাইপে cast — enum/text দুই ক্ষেত্রেই চলবে।
-- নিয়ম: পুরোপুরি idempotent — আবার চালালেও এরর হবে না, ডাটা মুছবে না।
-- কোনো টেবিল/কলাম না থাকলে সেই অংশ বাদ যাবে, পুরো ফাইল ভাঙবে না।
-- Supabase Dashboard-এর SQL Editor-এ চালাতে হবে (হিসাবপাতির প্রজেক্টে
-- আছেন কিনা আগে দেখে নিন)। SQL ১০–১৫-এর পর চালানোই ভালো।
--
-- যা যা হয়:
--  ১. প্রতিটি মালিকের দোকান ও ডিপো — দুই ব্যবসাই নিশ্চিত করা হয়
--     (একটা না থাকলে একই নামে তৈরি হয়; শুধু 'general' ব্যবসা থাকলে
--     সেটাই দোকান হয়ে যায়)।
--  ২. ক্যাটাগরি/কোম্পানি/পণ্য অন্য মোডের ব্যবসায় একই নামে না থাকলে
--     আলাদা রেকর্ডে কপি হয় (কোম্পানির কপিতে বাকি ০; পণ্যের কপিতে
--     শুধু ওই মোডের স্টক — মূল রেকর্ড অক্ষত থাকে, স্টক দ্বিগুণ হয় না)।
--  ৩. বিক্রি/ক্রয়/খরচ/ক্যাশবক্স/বাকি আদায়ের business_id নিজের মোডের
--     (is_depot) ব্যবসায় বসে।
--  ৪. পার্টনার নিজের মোডের ব্যবসায় যান (পুরনো পার্টনার, যাদের মোড
--     বসানো নেই, ডিপোতে থাকেন); পার্টনার লেনদেনও সঙ্গে যায়।
--  ৫. ডিলার ও বোনাস ডিপোতে, মার্কেট দোকানে বসে। কাস্টমার/কর্মচারী/
--     সাপ্লায়ার/ঋণ/ওয়ারেন্টি/নোটিফিকেশন যে ব্যবসায় আছে সেখানেই থাকে
--     (শুধু পুরনো 'general' ব্যবসারগুলো দোকানে আসে, নইলে দেখা যেত না)।
--  ৬. SQL ০২-এর "মালিকের যেকোনো ব্যবসা" RLS policy সরানো হয় — তবে
--     শুধু তখনই, যখন ওই টেবিলে অন্য policy-ও আছে (নইলে মালিক নিজেই
--     ডাটা থেকে আটকে যেতেন; সেক্ষেত্রে policy থেকে যায়, অ্যাপ তবু
--     শুধু সক্রিয় ব্যবসার ডাটাই আনে)।
-- ============================================================================

do $$
declare
  r record;
  tbl text;
  cols text;
  exprs text;
  id_col text := '';
  id_expr text := '';
  deleted_filter text;
  unit_match text;
  biz_cols text;
  biz_exprs text;
  type_cast text := '::text';
  can_shop boolean := true;
  can_depot boolean := true;
begin
  if to_regclass('public.businesses') is null then
    raise notice 'businesses টেবিল নেই — SQL ১৬ বাদ গেল।';
    return;
  end if;

  -- ------------------------------------------------------------------
  -- ১) প্রতিটি মালিকের দোকান + ডিপো ব্যবসা নিশ্চিত করা
  -- ------------------------------------------------------------------
  -- businesses.type enum (business_mode) হতে পারে — সব তুলনা type::text-এ,
  -- বসানোর সময় আসল টাইপে cast। enum-এ 'shop'/'depot' লেবেল না থাকলে
  -- সেই ধরনের ব্যবসা তৈরি বাদ যাবে, এরর হবে না।
  select '::' || format_type(a.atttypid, a.atttypmod)
    into type_cast
    from pg_attribute a
   where a.attrelid = 'public.businesses'::regclass
     and a.attname = 'type' and not a.attisdropped;
  if type_cast is null then
    raise notice 'businesses.type কলাম নেই — SQL ১৬ বাদ গেল।';
    return;
  end if;
  select not exists (
           select 1 from pg_attribute a
             join pg_type t on t.oid = a.atttypid
            where a.attrelid = 'public.businesses'::regclass
              and a.attname = 'type' and t.typtype = 'e')
         or exists (
           select 1 from pg_attribute a
             join pg_enum e on e.enumtypid = a.atttypid
            where a.attrelid = 'public.businesses'::regclass
              and a.attname = 'type' and e.enumlabel = 'shop')
    into can_shop;
  select not exists (
           select 1 from pg_attribute a
             join pg_type t on t.oid = a.atttypid
            where a.attrelid = 'public.businesses'::regclass
              and a.attname = 'type' and t.typtype = 'e')
         or exists (
           select 1 from pg_attribute a
             join pg_enum e on e.enumtypid = a.atttypid
            where a.attrelid = 'public.businesses'::regclass
              and a.attname = 'type' and e.enumlabel = 'depot')
    into can_depot;
  if not can_shop then
    raise notice 'businesses.type enum-এ shop লেবেল নেই — দোকান ব্যবসা তৈরি বাদ গেল।';
  end if;
  if not can_depot then
    raise notice 'businesses.type enum-এ depot লেবেল নেই — ডিপো ব্যবসা তৈরি বাদ গেল।';
  end if;

  -- শুধু 'general' থাকলে (দোকান নেই) প্রথম general ব্যবসাটাই দোকান হয় —
  -- ওর ডাটা দোকানেরই ছিল, সরাতে হয় না।
  if can_shop then
    execute format(
      'update public.businesses b
          set type = ''shop''%s
        where b.id in (
                select distinct on (owner_id) id
                  from public.businesses
                 where type::text = ''general'' and owner_id is not null
                 order by owner_id, id)
          and not exists (
                select 1 from public.businesses s
                 where s.owner_id = b.owner_id and s.type::text = ''shop'')',
      type_cast);
  end if;

  -- নেই এমন ধরনের ব্যবসা তৈরি (নাম/মালিক কপি; ঐচ্ছিক কলাম থাকলে তবেই)
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position),
         string_agg(
           case column_name
             when 'type' then 'missing.missing_type'
             else 'src.' || quote_ident(column_name)
           end, ', ' order by ordinal_position)
    into biz_cols, biz_exprs
    from information_schema.columns
   where table_schema = 'public' and table_name = 'businesses'
     and column_name in ('name', 'owner_id', 'type', 'owner_name',
                         'address', 'logo_url', 'receipt_settings');

  for r in
    select o.owner_id, t.missing_type
      from (select distinct owner_id from public.businesses
             where owner_id is not null) o
      cross join (values ('shop'), ('depot')) as t(missing_type)
     where not exists (
             select 1 from public.businesses b
              where b.owner_id = o.owner_id and b.type::text = t.missing_type)
       and ((t.missing_type = 'shop' and can_shop)
            or (t.missing_type = 'depot' and can_depot))
  loop
    execute format(
      'insert into public.businesses (%s)
       select %s from public.businesses src
        where src.owner_id = %L order by src.id limit 1',
      biz_cols,
      replace(biz_exprs, 'missing.missing_type',
              quote_literal(r.missing_type) || type_cast),
      r.owner_id);
  end loop;

  -- মালিক অনুযায়ী দোকান/ডিপো ব্যবসার আইডি (একই ধরনের একাধিক থাকলে
  -- আইডির ক্রমে প্রথমটাই লক্ষ্য — আবার চালালেও একই ফল)।
  drop table if exists pg_temp.fix16_owner_biz;
  create temp table fix16_owner_biz (
    owner_id uuid primary key, shop_id uuid, depot_id uuid
  ) on commit drop;
  insert into fix16_owner_biz (owner_id, shop_id, depot_id)
  select o.owner_id,
         (select b.id from public.businesses b
           where b.owner_id = o.owner_id and b.type::text = 'shop'
           order by b.id limit 1),
         (select b.id from public.businesses b
           where b.owner_id = o.owner_id and b.type::text = 'depot'
           order by b.id limit 1)
    from (select distinct owner_id from public.businesses
           where owner_id is not null) o;

  -- ------------------------------------------------------------------
  -- ২) ক্যাটাগরি / কোম্পানি / পণ্য অন্য মোডে কপি (একই নামে না থাকলে)
  -- ------------------------------------------------------------------
  foreach tbl in array array['categories', 'companies', 'products']
  loop
    if to_regclass('public.' || tbl) is null then
      raise notice '% টেবিল নেই — কপি বাদ গেল।', tbl;
      continue;
    end if;
    if not exists (select 1 from information_schema.columns
                    where table_schema = 'public' and table_name = tbl
                      and column_name in ('business_id', 'name')
                    having count(*) = 2) then
      raise notice '%.business_id/name কলাম নেই — কপি বাদ গেল।', tbl;
      continue;
    end if;

    -- id কলামে default/identity না থাকলে নিজে আইডি বসানো হয়
    select case
             when column_default is null and is_identity = 'NO'
               then ', id' else '' end,
           case
             when column_default is null and is_identity = 'NO'
               then ', gen_random_uuid()' ||
                    case when data_type = 'text' then '::text' else '' end
             else '' end
      into id_col, id_expr
      from information_schema.columns
     where table_schema = 'public' and table_name = tbl
       and column_name = 'id';
    id_col := coalesce(id_col, '');
    id_expr := coalesce(id_expr, '');

    select string_agg(quote_ident(column_name), ', ' order by ordinal_position),
           string_agg(
             case
               when column_name = 'business_id' then 'tgt.target_id'
               when column_name = 'deleted_at' then 'null'
               when tbl = 'companies' and column_name = 'due_balance' then '0'
               when tbl = 'products' and column_name = 'stock_quantity'
                 then 'case when tgt.target_type = ''shop'' then src.stock_quantity else 0 end'
               when tbl = 'products' and column_name = 'depot_stock_quantity'
                 then 'case when tgt.target_type = ''depot'' then src.depot_stock_quantity else 0 end'
               when tbl = 'products' and column_name = 'category_id'
                    and to_regclass('public.categories') is not null
                 then '(select c.id from public.categories c
                         where c.business_id = tgt.target_id
                           and lower(trim(coalesce(c.name::text, ''''))) =
                               (select lower(trim(coalesce(sc.name::text, '''')))
                                  from public.categories sc
                                 where sc.id = src.category_id)
                         order by c.id limit 1)'
               when tbl = 'products' and column_name = 'company_id'
                    and to_regclass('public.companies') is not null
                 then '(select c.id from public.companies c
                         where c.business_id = tgt.target_id
                           and lower(trim(coalesce(c.name::text, ''''))) =
                               (select lower(trim(coalesce(sc.name::text, '''')))
                                  from public.companies sc
                                 where sc.id = src.company_id)
                         order by c.id limit 1)'
               else 'src.' || quote_ident(column_name)
             end, ', ' order by ordinal_position)
      into cols, exprs
      from information_schema.columns
     where table_schema = 'public' and table_name = tbl
       and column_name not in ('id', 'created_at', 'updated_at');

    deleted_filter := case when exists (
        select 1 from information_schema.columns
         where table_schema = 'public' and table_name = tbl
           and column_name = 'deleted_at')
      then ' and src.deleted_at is null' else '' end;
    unit_match := case when tbl = 'products' and exists (
        select 1 from information_schema.columns
         where table_schema = 'public' and table_name = tbl
           and column_name = 'unit')
      then ' and lower(trim(coalesce(x.unit::text, ''''))) = lower(trim(coalesce(src.unit::text, '''')))'
      else '' end;

    execute format(
      'insert into public.%I (%s%s)
       select %s%s
         from public.%I src
         join public.businesses sb on sb.id = src.business_id
         join fix16_owner_biz o on o.owner_id = sb.owner_id
         cross join lateral (values (o.shop_id, ''shop''), (o.depot_id, ''depot''))
           as tgt(target_id, target_type)
        where tgt.target_id is not null
          and tgt.target_id <> src.business_id
          and (sb.type::text = ''general'' or sb.type::text <> tgt.target_type)
          %s
          and not exists (
                select 1 from public.%I x
                 where x.business_id = tgt.target_id
                   and lower(trim(coalesce(x.name::text, ''''))) =
                       lower(trim(coalesce(src.name::text, '''')))
                   %s %s)',
      tbl, cols, id_col, exprs, id_expr, tbl, deleted_filter, tbl,
      unit_match,
      case when deleted_filter <> '' then 'and x.deleted_at is null' else '' end);
  end loop;

  -- ------------------------------------------------------------------
  -- ৩) লেনদেনের business_id নিজের মোডের ব্যবসায়
  -- ------------------------------------------------------------------
  foreach tbl in array array['sales', 'purchases', 'expenses',
                             'cashbox_transactions', 'due_payments']
  loop
    if to_regclass('public.' || tbl) is null then
      raise notice '% টেবিল নেই — বাদ গেল।', tbl;
      continue;
    end if;
    if not exists (select 1 from information_schema.columns
                    where table_schema = 'public' and table_name = tbl
                      and column_name in ('business_id', 'is_depot')
                    having count(*) = 2) then
      raise notice '%.business_id/is_depot কলাম নেই — বাদ গেল।', tbl;
      continue;
    end if;
    -- মোড বসানো না থাকলে বর্তমান ব্যবসার ধরন থেকে ধরা হয়
    execute format(
      'update public.%I x set is_depot = (b.type::text = ''depot'')
         from public.businesses b
        where b.id = x.business_id and x.is_depot is null', tbl);
    execute format(
      'update public.%I x
          set business_id = case when x.is_depot then o.depot_id else o.shop_id end
         from public.businesses b
         join fix16_owner_biz o on o.owner_id = b.owner_id
        where b.id = x.business_id
          and case when x.is_depot then o.depot_id else o.shop_id end is not null
          and x.business_id is distinct from
              case when x.is_depot then o.depot_id else o.shop_id end', tbl);
  end loop;

  -- ------------------------------------------------------------------
  -- ৪) পার্টনার নিজের মোডের ব্যবসায়; লেনদেন পার্টনারের সঙ্গে
  -- ------------------------------------------------------------------
  if to_regclass('public.partners') is not null then
    execute 'alter table public.partners add column if not exists is_depot boolean';
    -- পুরনো পার্টনার (মোড বসানো নেই) ডিপোতে থাকেন — SQL ১৫-এর নিয়ম
    execute 'update public.partners set is_depot = true where is_depot is null';
    if exists (select 1 from information_schema.columns
                where table_schema = 'public' and table_name = 'partners'
                  and column_name = 'business_id') then
      execute
        'update public.partners x
            set business_id = case when x.is_depot then o.depot_id else o.shop_id end
           from public.businesses b
           join fix16_owner_biz o on o.owner_id = b.owner_id
          where b.id = x.business_id
            and case when x.is_depot then o.depot_id else o.shop_id end is not null
            and x.business_id is distinct from
                case when x.is_depot then o.depot_id else o.shop_id end';
    end if;
    -- এখন থেকে নতুন পার্টনারের ডিফল্ট মোড দোকান (ফর্মে মোড বেছে দেওয়া হয়)
    execute 'alter table public.partners alter column is_depot set default false';
  end if;

  if to_regclass('public.partner_transactions') is not null
     and to_regclass('public.partners') is not null
     and exists (select 1 from information_schema.columns
                  where table_schema = 'public'
                    and table_name = 'partner_transactions'
                    and column_name in ('business_id', 'partner_id')
                  having count(*) = 2) then
    execute
      'update public.partner_transactions x
          set business_id = p.business_id
         from public.partners p
        where p.id = x.partner_id
          and p.business_id is not null
          and x.business_id is distinct from p.business_id';
  end if;

  -- ------------------------------------------------------------------
  -- ৫) ডিলার/বোনাস → ডিপো, মার্কেট → দোকান;
  --    'general' ব্যবসার বাকি ডাটা → দোকান (নইলে দেখা যেত না)
  -- ------------------------------------------------------------------
  foreach tbl in array array['dealers', 'bonus_entries']
  loop
    if to_regclass('public.' || tbl) is not null
       and exists (select 1 from information_schema.columns
                    where table_schema = 'public' and table_name = tbl
                      and column_name = 'business_id') then
      execute format(
        'update public.%I x set business_id = o.depot_id
           from public.businesses b
           join fix16_owner_biz o on o.owner_id = b.owner_id
          where b.id = x.business_id and o.depot_id is not null
            and x.business_id is distinct from o.depot_id', tbl);
    end if;
  end loop;

  foreach tbl in array array['markets', 'market_shops', 'customers',
                             'employees', 'suppliers', 'loans',
                             'loan_payments', 'warranty_records',
                             'notifications', 'staff_members',
                             'custom_roles']
  loop
    if to_regclass('public.' || tbl) is not null
       and exists (select 1 from information_schema.columns
                    where table_schema = 'public' and table_name = tbl
                      and column_name = 'business_id') then
      if tbl in ('markets', 'market_shops') then
        -- মার্কেট দোকানেরই — যে ব্যবসাতেই থাকুক দোকানে বসে
        execute format(
          'update public.%I x set business_id = o.shop_id
             from public.businesses b
             join fix16_owner_biz o on o.owner_id = b.owner_id
            where b.id = x.business_id and o.shop_id is not null
              and x.business_id is distinct from o.shop_id', tbl);
      else
        -- বাকিগুলো যে মোডের ব্যবসায় আছে সেখানেই থাকে; শুধু পুরনো
        -- 'general' ব্যবসারগুলো দোকানে আসে।
        execute format(
          'update public.%I x set business_id = o.shop_id
             from public.businesses b
             join fix16_owner_biz o on o.owner_id = b.owner_id
            where b.id = x.business_id and b.type::text = ''general''
              and o.shop_id is not null
              and x.business_id is distinct from o.shop_id', tbl);
      end if;
    end if;
  end loop;

  -- মেয়াদোত্তীর্ণ: 'general' ব্যবসারগুলো স্টক কলাম অনুযায়ী মোডে যায়
  if to_regclass('public.expired_items') is not null
     and exists (select 1 from information_schema.columns
                  where table_schema = 'public'
                    and table_name = 'expired_items'
                    and column_name in ('business_id', 'stock_column')
                  having count(*) = 2) then
    execute
      'update public.expired_items x
          set business_id = case when x.stock_column::text = ''depot_stock_quantity''
                                 then o.depot_id else o.shop_id end
         from public.businesses b
         join fix16_owner_biz o on o.owner_id = b.owner_id
        where b.id = x.business_id and b.type::text = ''general''
          and case when x.stock_column::text = ''depot_stock_quantity''
                   then o.depot_id else o.shop_id end is not null
          and x.business_id is distinct from
              case when x.stock_column::text = ''depot_stock_quantity''
                   then o.depot_id else o.shop_id end';
  end if;

  -- ------------------------------------------------------------------
  -- ৬) SQL ০২-এর "যেকোনো ব্যবসা" RLS policy সরানো (অন্য policy থাকলে)
  -- ------------------------------------------------------------------
  for r in
    select * from (values
      ('partners', 'partners_owner_any_business'),
      ('partner_transactions', 'partner_transactions_owner_any_business'),
      ('products', 'products_owner_any_business'),
      ('categories', 'categories_owner_any_business'),
      ('companies', 'companies_owner_any_business')
    ) as v(tbl, pol)
  loop
    if to_regclass('public.' || r.tbl) is null then
      continue;
    end if;
    if exists (select 1 from pg_policies
                where schemaname = 'public' and tablename = r.tbl
                  and policyname = r.pol) then
      if (select count(*) from pg_policies
           where schemaname = 'public' and tablename = r.tbl) > 1 then
        execute format('drop policy %I on public.%I', r.pol, r.tbl);
      else
        raise notice '%.% policy-ই একমাত্র policy — মালিক আটকে যাবেন বলে রাখা হলো; অ্যাপ তবু শুধু সক্রিয় ব্যবসার ডাটা আনে।',
          r.tbl, r.pol;
      end if;
    end if;
  end loop;

  raise notice 'SQL ১৬ শেষ — দোকান ও ডিপো আলাদা সাজানো হয়েছে।';
end $$;
