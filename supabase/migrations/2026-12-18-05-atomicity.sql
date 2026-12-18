-- ============================================================================
-- 2026-12-18-05-atomicity.sql — ধাপ ৪ (পুরনো step2-atomicity-notes.sql-এর
-- পর্যালোচিত, পরিষ্কার সংস্করণ)
-- ============================================================================
-- সতর্কতা: প্রস্তাবিত খসড়া — Supabase-এ এখনো চালানো হয়নি। Hazrat-এর
-- অনুমতির পর SQL Editor-এ চালাতে হবে। সব statement idempotent
-- (if-not-exists / create-or-replace) — আবার চালালেও এরর হবে না।
-- ক্রম: 01 → 02 → 03 → 04 (staff RLS) → 05 (এই ফাইল)।
-- RPC-গুলো 04-এর app_accessible_business_ids() ব্যবহার করে, তাই 04 আগে।
--
-- পুরনো ফাইল থেকে যা রাখা হলো / বদলানো হলো:
--  ✅ depot_transfer_items টেবিল (কোডে guard আছে — টেবিল হলেই আইটেম
--     সেভ হতে শুরু করবে, কোড বদল লাগবে না)
--  ✅ sales.dealer_id (01-এও আছে; এখানে আবার if-not-exists)
--  ✅ depot_company_ledger.supplier_id (সাপ্লায়ার পেমেন্টের লেজার ইতিহাস)
--  ✅ 'adjustment' entry_type (কোড এখনই লেখে: ডিলার/কোম্পানির বাকি
--     সমন্বয়ে signed total_amount/amount — ঋণাত্মকও হতে পারে)
--  ✅ atomic RPC, কিন্তু সংশোধিত: অগ্রিম (advance) greatest(0, ...) দিয়ে
--     মুছে ফেলা হয় না — due_balance সাইনসহ থাকে (ঋণাত্মক = অগ্রিম),
--     ধাপ ১-এর C-4 নিয়মের সাথে মিলিয়ে।
--  ❌ officer_atomic বাদ — অফিসার ভ্যান-লোড/ক্যাশ-জমা UI আর নেই
--     (Hazrat-এর সিদ্ধান্তে summary-only), RPC-র দরকার নেই।
--  ❌ স্টক-কলাম একীকরণ ও পয়সা-ইন্টিজার — সিদ্ধান্ত হয়নি, আগের মতোই বাদ।
--
-- কোডের বর্তমান অবস্থা (guard): অ্যাপ এখনো এই RPC-গুলো ডাকে না —
-- ডিলার ট্রান্সফার/সাপ্লায়ার পেমেন্ট বহু-ধাপে লেখা হয়, মাঝপথে ব্যর্থ
-- হলে কোড নিজে rollback করে। এই SQL চালানোর পর লাইভে RPC পরীক্ষা
-- করে তারপর কোড RPC-তে নেওয়া যাবে; ততদিন কোডের guard-ই ভরসা।
-- ============================================================================

-- ----------------------------------------------------------------------------
-- ১) depot_transfer_items — ডিপো-টু-ডিপো ট্রান্সফারের লাইন আইটেম
--    কোড (DepotTransferPage) insert করে: transfer_id, product_id,
--    product_name, quantity, rate, total_amount। টেবিল না থাকলে কোড
--    সৎ এরর বার্তা দেয় ("আইটেমের তালিকা সেভ হয়নি")।
-- ----------------------------------------------------------------------------
create table if not exists public.depot_transfer_items (
  id uuid primary key default gen_random_uuid(),
  transfer_id uuid not null references public.depot_transfers(id) on delete cascade,
  business_id uuid references public.businesses(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  product_name text not null,
  quantity numeric not null default 0 check (quantity >= 0),
  rate numeric not null default 0,
  total_amount numeric not null default 0,
  created_at timestamptz not null default now()
);
alter table public.depot_transfer_items
  add column if not exists business_id uuid references public.businesses(id) on delete cascade;
create index if not exists depot_transfer_items_transfer_id_idx
  on public.depot_transfer_items (transfer_id);

-- RLS: 04-এর parent-ভিত্তিক policy-র সাথে মিলিয়ে (04 আগে চালালে সেখানেও
-- তৈরি হয়; এখানে আবার নিশ্চিত করা হলো যাতে টেবিল নতুন তৈরি হলেও খোলা না থাকে)
alter table public.depot_transfer_items enable row level security;
drop policy if exists hisabpati_parent_scope_all on public.depot_transfer_items;
create policy hisabpati_parent_scope_all on public.depot_transfer_items
  for all to authenticated
  using (
    public.app_is_approved()
    and transfer_id in (
      select id from public.depot_transfers
      where from_depot_id in (select public.app_accessible_business_ids())
         or to_depot_id in (select public.app_accessible_business_ids())
    )
  )
  with check (
    public.app_is_approved()
    and transfer_id in (
      select id from public.depot_transfers
      where from_depot_id in (select public.app_accessible_business_ids())
         or to_depot_id in (select public.app_accessible_business_ids())
    )
  );

-- ----------------------------------------------------------------------------
-- ২) sales.dealer_id — ডিপো বিক্রির ডিলার লিংক (01-এও আছে)
--    কোডে guard: কলাম না থাকলে নোটের "ডিলার: নাম" থেকে ডিলার খোঁজা হয়।
-- ----------------------------------------------------------------------------
alter table public.sales
  add column if not exists dealer_id uuid references public.dealers(id) on delete set null;
create index if not exists sales_dealer_id_idx
  on public.sales (dealer_id);

-- ----------------------------------------------------------------------------
-- ৩) depot_company_ledger.supplier_id — সাপ্লায়ার পেমেন্টের লেজার ইতিহাস
--    নোট: কোড এখনো সাপ্লায়ার পেমেন্টে এই লেজারে লেখে না (ইতিহাস
--    purchases-এর paid/due থেকেই দেখা যায়)। কলাম তৈরি হলে কোডে
--    ledger insert যোগ করা যাবে — তখনই ইতিহাস সম্পূর্ণ হবে।
-- ----------------------------------------------------------------------------
alter table public.depot_company_ledger
  add column if not exists supplier_id uuid references public.suppliers(id) on delete set null;
create index if not exists depot_company_ledger_supplier_id_idx
  on public.depot_company_ledger (supplier_id);

-- ----------------------------------------------------------------------------
-- ৪) 'adjustment' entry_type ও signed অঙ্ক
--    কোড এখনই লেখে:
--      depot_dealer_ledger  entry_type='adjustment', total_amount = ±পার্থক্য
--      depot_company_ledger entry_type='adjustment', amount = ±পার্থক্য
--    টেবিলে entry_type-এর CHECK থাকলে তাতে 'adjustment' না থাকলে insert
--    ব্যর্থ হয় (কোড তখন সৎ এরর দেখায়)। নিচে: এমন CHECK থাকলে তা সরিয়ে
--    কোডে ব্যবহৃত সব মানসহ নতুন CHECK বসানো হয়। total_amount/amount-এ
--    ">= 0" CHECK থাকলে signed adjustment আটকাবে বলে তা সরানো হয়।
--    কোনোটা ব্যর্থ হলে notice দিয়ে এগিয়ে যাবে — তখন হাতে দেখতে হবে।
--    আগে দেখতে চাইলে:
--    select conname, pg_get_constraintdef(oid) from pg_constraint
--    where conrelid in ('public.depot_dealer_ledger'::regclass,
--                       'public.depot_company_ledger'::regclass)
--      and contype = 'c';
-- ----------------------------------------------------------------------------
do $$
declare
  r record;
begin
  for r in
    select c.conname, c.conrelid::regclass::text as tbl,
           pg_get_constraintdef(c.oid) as def
    from pg_constraint c
    where c.conrelid in ('public.depot_dealer_ledger'::regclass,
                         'public.depot_company_ledger'::regclass)
      and c.contype = 'c'
  loop
    begin
      if r.def ilike '%entry_type%' and r.def not ilike '%adjustment%' then
        execute format('alter table %s drop constraint %I', r.tbl, r.conname);
        execute format(
          'alter table %s add constraint %I check (entry_type in '
          '(''transfer'',''return'',''payment'',''adjustment'',''commission'','
          '''goods_receipt'',''inward'',''sale'',''delivery'',''damage_return'','
          '''bonus'',''expense'',''opening''))',
          r.tbl, r.conname);
        raise notice 'entry_type CHECK হালনাগাদ: %.%', r.tbl, r.conname;
      elsif (r.def ilike '%total_amount%' or r.def ilike '%amount%')
            and (r.def like '%>= 0%' or r.def like '%>=0%') then
        execute format('alter table %s drop constraint %I', r.tbl, r.conname);
        raise notice 'signed অঙ্কের জন্য >=0 CHECK সরানো হলো: %.%', r.tbl, r.conname;
      end if;
    exception when others then
      raise notice 'CHECK বদলানো যায়নি (%.%): % — হাতে যাচাই করুন', r.tbl, r.conname, sqlerrm;
    end;
  end loop;
end $$;

-- ----------------------------------------------------------------------------
-- ৫) dealer_transfer_atomic — ডিলার ট্রান্সফার/রিটার্ন/পেমেন্ট/সমন্বয়
--    এক ট্রানজ্যাকশনে: লেজার insert + স্টক + বাকি (সাইনসহ)।
--    transfer:   স্টক কমে, বাকি += (total - paid)  [বেশি দিলে অগ্রিম]
--    return:     ভালো মাল হলে স্টক বাড়ে, বাকি -= total [অগ্রিম হতে পারে]
--    payment:    বাকি -= total                      [অগ্রিম হতে পারে]
--    adjustment: বাকি += total (total সাইনসহ, ঋণাত্মকও হয়), স্টক অপরিবর্তিত
--    ⚠️ পুরনো খসড়ায় return/payment-এ greatest(0, due - total) ছিল —
--    অগ্রিম মুছে যেত। এখানে তা নেই।
-- ----------------------------------------------------------------------------
create or replace function public.dealer_transfer_atomic(
  p_business_id uuid,
  p_dealer_id uuid,
  p_product_id uuid,
  p_entry_type text,
  p_is_damaged boolean,
  p_quantity numeric,
  p_total_amount numeric,
  p_paid_amount numeric,
  p_notes text,
  p_entry_date date
)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_ledger_id uuid;
  v_stock numeric;
  v_due numeric;
begin
  if not (p_business_id in (select public.app_accessible_business_ids())) then
    raise exception 'এই ব্যবসায় আপনার অ্যাক্সেস নেই';
  end if;
  if p_entry_type not in ('transfer', 'return', 'payment', 'adjustment') then
    raise exception 'invalid entry_type: %', p_entry_type;
  end if;
  if p_entry_type <> 'adjustment' and (p_total_amount < 0 or p_paid_amount < 0) then
    raise exception 'negative amount not allowed';
  end if;
  if p_quantity < 0 then
    raise exception 'negative quantity not allowed';
  end if;

  -- ডিলার এই ব্যবসারই কিনা + বাকি lock
  select due_balance into v_due
  from public.dealers
  where id = p_dealer_id and business_id = p_business_id
  for update;
  if not found then
    raise exception 'dealer not found in this business: %', p_dealer_id;
  end if;

  insert into public.depot_dealer_ledger
    (business_id, dealer_id, product_id, entry_type, is_damaged,
     quantity, total_amount, paid_amount, notes, entry_date)
  values
    (p_business_id, p_dealer_id, p_product_id, p_entry_type, coalesce(p_is_damaged, false),
     p_quantity, p_total_amount, coalesce(p_paid_amount, 0), p_notes,
     coalesce(p_entry_date, current_date))
  returning id into v_ledger_id;

  if p_product_id is not null and p_quantity > 0 then
    if p_entry_type = 'transfer' then
      select depot_stock_quantity into v_stock
      from public.products where id = p_product_id for update;
      if not found then
        raise exception 'product not found: %', p_product_id;
      end if;
      if coalesce(v_stock, 0) < p_quantity then
        raise exception 'insufficient depot stock: have %, need %', v_stock, p_quantity;
      end if;
      update public.products
      set depot_stock_quantity = coalesce(depot_stock_quantity, 0) - p_quantity
      where id = p_product_id;
    elsif p_entry_type = 'return' and not coalesce(p_is_damaged, false) then
      update public.products
      set depot_stock_quantity = coalesce(depot_stock_quantity, 0) + p_quantity
      where id = p_product_id;
      if not found then
        raise exception 'product not found: %', p_product_id;
      end if;
    end if;
  end if;

  -- বাকি সাইনসহ — অগ্রিম (ঋণাত্মক) মুছবে না
  update public.dealers
  set due_balance = coalesce(v_due, 0) + case
    when p_entry_type = 'transfer' then (p_total_amount - coalesce(p_paid_amount, 0))
    when p_entry_type = 'adjustment' then p_total_amount
    else -p_total_amount
  end
  where id = p_dealer_id;

  return v_ledger_id;
end;
$$;

-- ----------------------------------------------------------------------------
-- ৬) supplier_payment_atomic — সাপ্লায়ার পেমেন্ট এক ট্রানজ্যাকশনে:
--    পুরনো বাকি ক্রয়ে আগে প্রয়োগ, তারপর suppliers.due_balance সাইনসহ।
--    বাকির বেশি দিলে বাড়তি অগ্রিম (ঋণাত্মক due_balance) থাকে।
--    ফেরত: ক্রয়ে প্রয়োগ হওয়া অঙ্ক (applied); অগ্রিম = p_amount - applied।
--    ⚠️ পুরনো খসড়ায় greatest(0, due - applied) ছিল — অগ্রিম মুছত এবং
--    পেমেন্টের বাড়তি অংশ হারাত। এখানে পুরো p_amount বাকি থেকে কমে।
-- ----------------------------------------------------------------------------
create or replace function public.supplier_payment_atomic(
  p_business_id uuid,
  p_supplier_id uuid,
  p_amount numeric
)
returns numeric
language plpgsql
security invoker
set search_path = public
as $$
declare
  r record;
  v_remaining numeric := p_amount;
  v_pay numeric;
  v_applied numeric := 0;
  v_due numeric;
begin
  if not (p_business_id in (select public.app_accessible_business_ids())) then
    raise exception 'এই ব্যবসায় আপনার অ্যাক্সেস নেই';
  end if;
  if p_amount <= 0 then
    raise exception 'amount must be greater than 0';
  end if;

  select due_balance into v_due
  from public.suppliers
  where id = p_supplier_id and business_id = p_business_id
  for update;
  if not found then
    raise exception 'supplier not found in this business: %', p_supplier_id;
  end if;

  for r in
    select id, paid_amount, due_amount
    from public.purchases
    where business_id = p_business_id
      and supplier_id = p_supplier_id
      and deleted_at is null
      and due_amount > 0
    order by purchase_date asc, created_at asc
    for update
  loop
    exit when v_remaining <= 0;
    v_pay := least(v_remaining, r.due_amount);
    update public.purchases
    set paid_amount = coalesce(r.paid_amount, 0) + v_pay,
        due_amount = r.due_amount - v_pay
    where id = r.id;
    v_remaining := v_remaining - v_pay;
    v_applied := v_applied + v_pay;
  end loop;

  update public.suppliers
  set due_balance = coalesce(v_due, 0) - p_amount
  where id = p_supplier_id;

  return v_applied;
end;
$$;

revoke all on function public.dealer_transfer_atomic(uuid, uuid, uuid, text, boolean, numeric, numeric, numeric, text, date) from public;
revoke all on function public.supplier_payment_atomic(uuid, uuid, numeric) from public;
grant execute on function public.dealer_transfer_atomic(uuid, uuid, uuid, text, boolean, numeric, numeric, numeric, text, date) to authenticated;
grant execute on function public.supplier_payment_atomic(uuid, uuid, numeric) to authenticated;

-- ----------------------------------------------------------------------------
-- ৭) receipt_no — কলাম নিশ্চিত করা, RPC নোট স্পষ্ট
--    ডিপো বিক্রি (সরাসরি insert): প্রিন্টের রিসিপ্ট নম্বর sales.receipt_no-তে
--    সেভ হয়। দোকানের বিক্রি/ক্রয় create_sale/create_purchase RPC দিয়ে হয়,
--    যার সোর্স রিপোতে নেই এবং প্যারামিটারে receipt_no নেই — তাই দোকানের
--    প্রিন্ট নম্বর এখনো DB রেকর্ডে সেভ হয় না (কোডে guard/নোট আছে)।
--    করণীয় (লাইভ RPC সোর্স দেখে): RPC দুটিতে p_receipt_no text যোগ +
--    তৈরি row-র id/receipt_no ফেরত; তারপর SalePage/PurchasePage মেলাবে।
--    এই ফাইলে RPC বদলানো হয়নি — সোর্স ছাড়া বদলানো যাবে না।
-- ----------------------------------------------------------------------------
alter table public.sales
  add column if not exists receipt_no text;
alter table public.purchases
  add column if not exists receipt_no text;

-- ----------------------------------------------------------------------------
-- ৮) অগ্রিম RPC নোট (create_sale / create_purchase) — যাচাই বাকি
--    দোকানের বিক্রি/ক্রয়ে p_paid_amount মোটের বেশি গেলে RPC অগ্রিম রাখে
--    কিনা (customers/suppliers.due_balance ঋণাত্মক হয় কিনা) সোর্স ছাড়া
--    জানা যায়নি। লাইভে পরীক্ষা: ছোট অঙ্কের টেস্ট বিক্রিতে বেশি পেমেন্ট
--    দিয়ে due_balance দেখুন; অগ্রিম না থাকলে RPC-তে নিয়ম যোগ করতে হবে:
--      due_balance = due_balance + (total - paid)   -- সাইনসহ, greatest(0) নয়
--    একইভাবে RPC ভেতরে ডেলিভারি চার্জ মোটে যোগ হয় কিনা যাচাই বাকি
--    (কোডে ডেলিভারি বিলের বাইরে — RPC যোগ করলে দ্বিগুণ হবে)।
--    RPC-র বর্তমান সংজ্ঞা দেখতে:
--    select pg_get_functiondef(oid) from pg_proc
--    where proname in ('create_sale', 'create_purchase');
-- ============================================================================
