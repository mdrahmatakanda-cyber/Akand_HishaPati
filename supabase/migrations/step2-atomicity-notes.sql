-- ============================================================================
-- ⚠️ SUPERSEDED (2026-12-18): এই ফাইলটি আর চালাবেন না। এর দরকারি অংশ
-- পর্যালোচনা করে পরিষ্কার নতুন ফাইলে আনা হয়েছে:
--   supabase/migrations/2026-12-18-05-atomicity.sql
-- (অগ্রিম greatest(0) দিয়ে মোছার ভুল সংশোধিত, adjustment entry_type
-- যোগ, officer RPC বাদ)। ইতিহাসের জন্য ফাইলটি রাখা হলো, মোছা হয়নি।
-- ============================================================================

-- ============================================================================
-- step2-atomicity-notes.sql — DRAFT, UNTESTED
-- ============================================================================
-- সতর্কতা: এই ফাইলটি একটি খসড়া (DRAFT) এবং পরীক্ষিত নয় (UNTESTED)।
-- এটি Supabase-এ APPLY করা হয়নি এবং সরাসরি চালানো যাবে না।
-- Hazrat-কে প্রথমে Supabase Dashboard-এর SQL Editor-এ এটি পর্যালোচনা
-- (review) করে, প্রয়োজনে সংশোধন করে, তারপর চালাতে হবে।
-- স্যান্ডবক্সে লাইভ Supabase সংযোগ নেই বলে এখানে কিছুই যাচাই করা যায়নি।
--
-- উদ্দেশ্য: Step 2 Item 4 — অ্যাপ কোডে একের পর এক (multi-step) লেখা
-- লেনদেনগুলো (লেজার insert -> স্টক update -> বাকি update) মাঝপথে ফেল
-- করলে অর্ধেক-সেভ অবস্থা তৈরি হয়। এই RPC-গুলো সেই ধাপগুলোকে একটি
-- একক ডাটাবেজ ট্রানজ্যাকশনে নিয়ে আসে: কোনো ধাপ ফেল করলে পুরোটা
-- বাতিল (rollback) হয়, আংশিক সেভ থাকে না।
--
-- নাম/কলাম: শুধুমাত্র কোডে প্রমাণিত (evidenced) টেবিল ও কলাম ব্যবহার
-- করা হয়েছে — নতুন কোনো টেবিল/কলামের নাম আবিষ্কার করা হয়নি।
-- প্যারামিটারের ধরন (p_business_id, p_total_amount, p_items ইত্যাদি)
-- কোডে থাকা create_sale / create_purchase RPC-এর ধরন অনুসরণ করে।
--
-- NOTE: create_sale / create_purchase RPC-এর সোর্স কোড রিপোতে নেই,
-- তাই বিক্রি/ক্রয়ের ভেতরের atomicity কোড থেকে যাচাই করা যায় না।
-- ============================================================================

-- --------------------------------------------------------------------------
-- (a) ডিলার ট্রান্সফার / রিটার্ন — একটি ট্রানজ্যাকশনে:
--     depot_dealer_ledger insert + products.depot_stock_quantity update
--     + dealers.due_balance update
--     entry_type: 'transfer' | 'return' | 'payment'
--     transfer: স্টক কমে, বাকি বাড়ে (total - paid)
--     return (ভালো মাল): স্টক বাড়ে, বাকি কমে
--     return (ড্যামেজ): স্টক বাড়ে না, বাকি কমে
--     payment: স্টক বদলায় না, বাকি কমে
--     প্রমাণিত কলাম: depot_dealer_ledger(business_id, dealer_id,
--     product_id, entry_type, is_damaged, quantity, total_amount,
--     paid_amount, notes, entry_date), products(depot_stock_quantity),
--     dealers(due_balance)
-- --------------------------------------------------------------------------
create or replace function dealer_transfer_atomic(
  p_business_id uuid,
  p_dealer_id uuid,
  p_product_id uuid,
  p_entry_type text,
  p_is_damaged boolean,
  p_quantity integer,
  p_total_amount numeric,
  p_paid_amount numeric,
  p_notes text,
  p_entry_date date
)
returns uuid
language plpgsql
as $$
declare
  v_ledger_id uuid;
  v_stock integer;
  v_due numeric;
  v_new_due numeric;
begin
  -- পুরো ফাংশন বডি একটিই ট্রানজ্যাকশন: যেকোনো RAISE / error হলে
  -- আগের সব ধাপ আপনা-আপনি বাতিল হয়।
  if p_entry_type not in ('transfer', 'return', 'payment') then
    raise exception 'invalid entry_type: %', p_entry_type;
  end if;
  if p_total_amount < 0 or p_paid_amount < 0 or p_quantity < 0 then
    raise exception 'negative amount/quantity not allowed';
  end if;

  insert into depot_dealer_ledger
    (business_id, dealer_id, product_id, entry_type, is_damaged,
     quantity, total_amount, paid_amount, notes, entry_date)
  values
    (p_business_id, p_dealer_id, p_product_id, p_entry_type, p_is_damaged,
     p_quantity, p_total_amount, p_paid_amount, p_notes, p_entry_date)
  returning id into v_ledger_id;

  -- স্টক: transfer হলে কমবে; ভালো মাল return হলে বাড়বে।
  if p_product_id is not null and p_quantity > 0 then
    if p_entry_type = 'transfer' then
      select depot_stock_quantity into v_stock
        from products where id = p_product_id for update;
      if v_stock is null then
        raise exception 'product not found: %', p_product_id;
      end if;
      if v_stock < p_quantity then
        raise exception 'insufficient depot stock: have %, need %', v_stock, p_quantity;
      end if;
      update products
        set depot_stock_quantity = v_stock - p_quantity
        where id = p_product_id;
    elsif p_entry_type = 'return' and not p_is_damaged then
      update products
        set depot_stock_quantity = coalesce(depot_stock_quantity, 0) + p_quantity
        where id = p_product_id;
    end if;
  end if;

  -- বাকি: transfer-এ (total - paid) বাড়ে; return/payment-এ total কমে।
  select due_balance into v_due from dealers where id = p_dealer_id for update;
  if v_due is null then
    raise exception 'dealer not found: %', p_dealer_id;
  end if;
  if p_entry_type = 'transfer' then
    v_new_due := v_due + (p_total_amount - p_paid_amount);
  else
    v_new_due := greatest(0, v_due - p_total_amount);
  end if;
  update dealers set due_balance = v_new_due where id = p_dealer_id;

  return v_ledger_id;
end;
$$;

-- --------------------------------------------------------------------------
-- (b) অফিসার ভ্যান-লোড / ক্যাশ-জমা — একটি ট্রানজ্যাকশনে:
--     employees update + officer_transactions insert
--     type: 'van_load' (van_stock_value বাড়ে) | 'cash_deposit'
--     (cash_in_hand কমে; হাতে থাকা ক্যাশের বেশি জমা দেওয়া যাবে না)
--     প্রমাণিত কলাম: employees(van_stock_value, cash_in_hand),
--     officer_transactions(business_id, employee_id, type, amount, note)
-- --------------------------------------------------------------------------
create or replace function officer_atomic(
  p_business_id uuid,
  p_employee_id uuid,
  p_type text,
  p_amount numeric,
  p_note text
)
returns uuid
language plpgsql
as $$
declare
  v_tx_id uuid;
  v_van numeric;
  v_cash numeric;
begin
  if p_type not in ('van_load', 'cash_deposit') then
    raise exception 'invalid type: %', p_type;
  end if;
  if p_amount <= 0 then
    raise exception 'amount must be greater than 0';
  end if;

  select van_stock_value, cash_in_hand into v_van, v_cash
    from employees where id = p_employee_id for update;
  if v_van is null then
    raise exception 'employee not found: %', p_employee_id;
  end if;

  if p_type = 'van_load' then
    update employees
      set van_stock_value = coalesce(v_van, 0) + p_amount
      where id = p_employee_id;
  else
    if coalesce(v_cash, 0) < p_amount then
      raise exception 'cash deposit exceeds cash in hand: have %, need %', v_cash, p_amount;
    end if;
    update employees
      set cash_in_hand = coalesce(v_cash, 0) - p_amount
      where id = p_employee_id;
  end if;

  insert into officer_transactions
    (business_id, employee_id, type, amount, note)
  values
    (p_business_id, p_employee_id, p_type, p_amount, p_note)
  returning id into v_tx_id;

  return v_tx_id;
end;
$$;

-- --------------------------------------------------------------------------
-- (c) কোম্পানি সাপ্লায়ার পেমেন্ট — একটি ট্রানজ্যাকশনে:
--     সবচেয়ে পুরনো বাকি ক্রয়ে আগে প্রয়োগ (purchase_date অনুযায়ী),
--     তারপর suppliers.due_balance update
--     প্রমাণিত কলাম: purchases(business_id, supplier_id, total_amount,
--     paid_amount, due_amount, purchase_date, deleted_at),
--     suppliers(due_balance)
--     ফেরত: প্রয়োগ হওয়া মোট টাকা (applied) — বাকি থাকলে তা পেমেন্টের
--     চেয়ে কম হবে; অতিরিক্ত টাকা কোনো ক্রয়ে প্রয়োগ হয় না (আগের মতোই)।
-- --------------------------------------------------------------------------
create or replace function supplier_payment_atomic(
  p_business_id uuid,
  p_supplier_id uuid,
  p_amount numeric
)
returns numeric
language plpgsql
as $$
declare
  r record;
  v_remaining numeric := p_amount;
  v_pay numeric;
  v_applied numeric := 0;
  v_due numeric;
begin
  if p_amount <= 0 then
    raise exception 'amount must be greater than 0';
  end if;

  -- পুরনো বাকি আগে (purchase_date অনুযায়ী সাজানো)।
  for r in
    select id, paid_amount, due_amount
      from purchases
      where business_id = p_business_id
        and supplier_id = p_supplier_id
        and deleted_at is null
        and due_amount > 0
      order by purchase_date asc
      for update
  loop
    exit when v_remaining <= 0;
    v_pay := least(v_remaining, r.due_amount);
    update purchases
      set paid_amount = coalesce(r.paid_amount, 0) + v_pay,
          due_amount = r.due_amount - v_pay
      where id = r.id;
    v_remaining := v_remaining - v_pay;
    v_applied := v_applied + v_pay;
  end loop;

  select due_balance into v_due from suppliers where id = p_supplier_id for update;
  if v_due is null then
    raise exception 'supplier not found: %', p_supplier_id;
  end if;
  update suppliers
    set due_balance = greatest(0, v_due - v_applied)
    where id = p_supplier_id;

  return v_applied;
end;
$$;

-- ============================================================================
-- (d) সিদ্ধান্তের জন্য নোট — STATEMENT হিসাবে অন্তর্ভুক্ত করা হয়নি
-- ============================================================================
-- 1) স্টক-কলাম একীকরণ (merge depot_stock_quantity into one field):
--    Wave A-তে দেখা গেছে products-এ stock_quantity ও depot_stock_quantity
--    দুটি আলাদা কলাম আছে। একটিমাত্র স্টক ফিল্ডে নিয়ে আসা একটি DB
--    migration — কোন কলামটি থাকবে, পুরনো মান কীভাবে মিলিয়ে নেওয়া হবে,
--    এবং কোন পেজগুলো বদলাতে হবে, তা Hazrat-এর সিদ্ধান্ত ছাড়া করা যায়
--    না। তাই এখানে কোনো ALTER TABLE লেখা হয়নি।
-- 2) পয়সা-ইন্টিজার (paisa-integer) money migration:
--    Step 2 Item 3-এ টাকার অঙ্ক শুধু সেভের সময় পূর্ণ টাকায় গোল
--    (Math.round) করা হয়েছে; DB কলাম এখনো numeric/float-ই আছে।
--    সব টাকার কলামকে পয়সায় (integer paisa) বদলানো একটি বড় DB
--    migration — সব লেখা/পড়া, RPC, রিপোর্ট বদলাতে হবে। এটাও Hazrat-এর
--    সিদ্ধান্তের বিষয়; এখানে কোনো ALTER TABLE লেখা হয়নি।
-- 3) create_sale / create_purchase RPC-এর ভেতরের atomicity যাচাই করা
--    যায়নি (সোর্স রিপোতে নেই)। বিক্রি/ক্রয় সেভের পর আলাদা ধাপে
--    পরিবহন খরচ/ক্যাশ এন্ট্রি লেখা হয় (SalePage, DepotStockInPage) —
--    সেগুলোও এই ধরনের atomic RPC-তে নেওয়া উচিত কি না, তা Hazrat-এর
--    সিদ্ধান্তের বিষয়।
-- ============================================================================

-- ============================================================================
-- WAVE 1 (2026-12-10) — (e) depot_transfer_items টেবিল — DRAFT, UNTESTED
-- ============================================================================
-- সতর্কতা: এই অংশটিও খসড়া (DRAFT) এবং পরীক্ষিত নয় (UNTESTED)।
-- Supabase-এ APPLY করা হয়নি; Hazrat-কে প্রথমে Dashboard-এর SQL Editor-এ
-- পর্যালোচনা করে, তারপর চালাতে হবে।
--
-- প্রসঙ্গ: depot_transfers টেবিলে কোনো items কলাম নেই, আর
-- depot_transfer_items নামে কোনো টেবিল রিপোতে প্রমাণিত ছিল না — তাই
-- ডিপো ট্রান্সফারের লাইন আইটেম এতদিন কোথাও সেভ হতো না।
-- DepotTransferPage.tsx-এ items insert গার্ড করা আছে: টেবিল না থাকলে
-- insert ফেল করবে, কিন্তু ট্রান্সফার (ও স্টক কমানো) তবু সফল হবে, আর
-- ব্যবহারকারীকে স্পষ্ট জানানো হবে যে আইটেমের তালিকা সেভ হয়নি।
-- এই টেবিল তৈরি হয়ে গেলে গার্ড করা insert আপনা-আপনি সফল হতে শুরু করবে;
-- কোডে আর কিছু বদলাতে হবে না। টেবিল তৈরি না হওয়া পর্যন্ত স্টক ইতিহাসের
-- ট্রান্সফার বিবরণীতে আইটেমের তালিকা দেখানো হয় না (খালি টেবিলও নয়)।
--
-- কলাম: শুধু কোডে ব্যবহৃত মানগুলোই আছে — transfer_id, product_id,
-- product_name, quantity, rate, total_amount।
-- ============================================================================
create table if not exists depot_transfer_items (
  id uuid primary key default gen_random_uuid(),
  transfer_id uuid not null references depot_transfers(id) on delete cascade,
  product_id uuid references products(id) on delete set null,
  product_name text not null,
  quantity integer not null check (quantity > 0),
  rate numeric not null default 0,
  total_amount numeric not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists depot_transfer_items_transfer_id_idx
  on depot_transfer_items (transfer_id);

-- ============================================================================
-- WAVE 2 (2026-12-10) — DRAFT, UNTESTED
-- ============================================================================
-- সতর্কতা: এই অংশটিও খসড়া (DRAFT) এবং পরীক্ষিত নয় (UNTESTED)।
-- Supabase-এ APPLY করা হয়নি; Hazrat-কে প্রথমে Dashboard-এর SQL Editor-এ
-- পর্যালোচনা করে, তারপর চালাতে হবে। স্যান্ডবক্সে লাইভ Supabase সংযোগ নেই
-- বলে এখানে কিছুই যাচাই করা যায়নি।
--
-- (f) depot_company_ledger-এ supplier_id কলাম — সাপ্লায়ার পেমেন্টের
--     হিস্ট্রি (7d) ও সাপ্লায়ার পূর্বের-বাকি সমন্বয় (7h) লিখতে হলে এই
--     কলাম লাগবে। কোডে depot_company_ledger-এ supplier_id প্রমাণিত ছিল
--     না (শুধু company_id / dealer_id / product_id আছে), তাই অ্যাপ কোড
--     এখনো সাপ্লায়ারের লেজার এন্ট্রি লেখে না — সাপ্লায়ার পেমেন্টের
--     হিস্ট্রি আপাতত purchases-এর paid/due আপডেট থেকেই দেখা যায়
--     ("সাম্প্রতিক কাজ"-এ ক্রয়ের তালিকা)। এই কলাম তৈরি হলে কোডে
--     handleSaveSupplierPayment ও handleSaveSupplier-এ ledger insert
--     যোগ করতে হবে; এখনো যোগ করা হয়নি।
-- ============================================================================
alter table if exists depot_company_ledger
  add column if not exists supplier_id uuid references suppliers(id) on delete set null;

create index if not exists depot_company_ledger_supplier_id_idx
  on depot_company_ledger (supplier_id);

-- --------------------------------------------------------------------------
-- (g) 'adjustment' entry_type — ডিলারের পূর্বের বাকি বদলালে (5d) অ্যাপ
--     কোড depot_dealer_ledger-এ entry_type='adjustment' এন্ট্রি লেখার
--     চেষ্টা করে। এই খসড়ার dealer_transfer_atomic ফাংশনে শুধু
--     transfer/return/payment অনুমোদিত আছে; depot_dealer_ledger
--     টেবিলে entry_type-এর CHECK সীমা আছে কি না, তা রিপো থেকে যাচাই
--     করা যায়নি। লাইভে insert ফেল করলে অ্যাপ প্রোফাইল সেভ রাখবে,
--     কিন্তু "লেজার এন্ট্রি লেখা যায়নি" বলে স্পষ্ট জানাবে। সমন্বয়
--     এন্ট্রিকে প্রথম শ্রেণির নাগরিক করতে হলে নিচের মতো অনুমোদিত
--     তালিকায় 'adjustment' যোগ করতে হবে (এবং টেবিলের CHECK থাকলে
--     সেটাও বদলাতে হবে) — এটা শুধু নোট, চালানো হয়নি:
--       if p_entry_type not in ('transfer', 'return', 'payment',
--                               'adjustment') then raise exception ...;
-- --------------------------------------------------------------------------

-- --------------------------------------------------------------------------
-- (h) খোলা সিদ্ধান্ত — স্টক-ইন করলে কোম্পানির বাকি বাড়বে (7a), কিন্তু
--     purchases টেবিলে company_id কলাম কোডে প্রমাণিত নেই, আর
--     create_purchase RPC শুধু p_supplier_id নেয়। তাই স্টক-ইন থেকে
--     কোন কোম্পানির বাকি বাড়বে, তা কোড থেকে নির্ধারণ করা যায় না —
--     এখানে কোনো DDL প্রস্তাব করা হয়নি। সিদ্ধান্ত লাগবে: purchases-এ
--     company_id যোগ করা, নাকি suppliers-কে কোম্পানির সাথে যুক্ত করা,
--     নাকি স্টক-ইনের বাকি শুধু সাপ্লায়ারেরই থাকবে।
-- --------------------------------------------------------------------------

-- ============================================================================
-- WAVE 3 (2026-12-10) — DRAFT, UNTESTED
-- ============================================================================
-- সতর্কতা: এই অংশটিও খসড়া (DRAFT) এবং পরীক্ষিত নয় (UNTESTED)।
-- Supabase-এ APPLY করা হয়নি; Hazrat-কে প্রথমে Dashboard-এর SQL Editor-এ
-- পর্যালোচনা করে, তারপর চালাতে হবে। স্যান্ডবক্সে লাইভ Supabase সংযোগ নেই
-- বলে এখানে কিছুই যাচাই করা যায়নি।
--
-- (i) sales.dealer_id — ডিপো বিক্রির ডিলার-লিংক। Wave 3-এ ডিপো বিক্রি
--     আর create_sale RPC দিয়ে হয় না (RPC শুধু p_customer_id নেয়);
--     অ্যাপ কোড sales রো-তে customer_id = null লিখে আর ডিলারের নাম
--     note-এ লেখে ("ডিলার: নাম | রিসিপ্ট ..."), ডিলারের বাকি
--     dealers.due_balance + depot_dealer_ledger-এ যায়। এই কলাম তৈরি
--     হলে SalePage.tsx-র ডিপো-বিক্রি insert-এ dealer_id লেখা যাবে, আর
--     DueKhataPage-তে ডিলারের বাকি আদায় কোন বিক্রিতে প্রয়োগ হলো তা
--     sales রো থেকে সরাসরি মেলানো যাবে (এখন তা সম্ভব নয় — বাকি আদায়
--     শুধু লেজার + due_balance-এ লেখা হয়, sales.due_amount আপডেট হয়
--     না; সেটাই একমাত্র সত্য — dealers.due_balance)।
-- ============================================================================
alter table if exists sales
  add column if not exists dealer_id uuid references dealers(id) on delete set null;

create index if not exists sales_dealer_id_idx
  on sales (dealer_id);

-- --------------------------------------------------------------------------
-- (j) রিসিপ্ট নম্বর সেভ করা (12a) — NEEDS-SQL / RPC CHANGE, এখানে কোনো
--     DDL লেখা হয়নি, কারণ create_sale / create_purchase RPC-এর সোর্স
--     রিপোতে নেই। বর্তমান অবস্থা:
--     - ডিপো বিক্রি (সরাসরি insert): প্রিন্ট হওয়া রিসিপ্ট নম্বর
--       sales.receipt_no-তে সেভ হয় — প্রিন্ট আর সেভ করা রেকর্ড এক।
--     - দোকানের বিক্রি/ক্রয় (RPC): create_sale / create_purchase-এর
--       প্যারামিটারে receipt_no নেই (কোডে প্রমাণিত প্যারামিটার তালিকায়
--       নেই), আর RPC কিছু ফেরত দেয় কি না তাও যাচাই হয়নি। তাই
--       প্রিন্ট করা রিসিপ্ট নম্বরটি এখনো শুধু প্রিন্টেই থাকে, DB-র
--       রেকর্ডের সাথে মেলানো যায় না।
--     করণীয় (লাইভে যাচাই করে): RPC দুটিতে p_receipt_no text
--     প্যারামিটার যোগ করা + তৈরি হওয়া রো-র id/receipt_no ফেরত
--     দেওয়া; তারপর SalePage/PurchasePage সেই ফেরত মান দিয়ে প্রিন্ট
--     নম্বর মেলাবে। RPC না বদলালে অ্যাপ কোডে নম্বরটি সেভ করার কোনো
--     সৎ উপায় নেই — ভুল নম্বর দেখানো যাবে না।
-- --------------------------------------------------------------------------

-- --------------------------------------------------------------------------
-- (k) বেশি জমা = অগ্রিম (12b) — NEEDS-SQL / RPC VERIFICATION।
--     ডিপো বিক্রিতে বেশি জমা dealers.due_balance-এ ঋণাত্মক বাকি
--     (অগ্রিম) হিসাবে লেখা হয় — অ্যাপ কোডেই করা হয়েছে। দোকানের
--     বিক্রি/ক্রয় RPC-তে p_paid_amount মোটের বেশি গেলে RPC সেটা
--     কী করে, তা যাচাই হয়নি (অগ্রিম হিসাবে রাখে, ফেরত ধরে, নাকি
--     চুপচাপ ফেলে দেয়)। লাইভে যাচাই করে RPC-তে অগ্রিম-নিয়ম
--     (negative due_balance) নিশ্চিত করতে হবে; না হলে দোকানের
--     বেশি জমা এখনো চুপচাপ হারিয়ে যাওয়ার ঝুঁকি আছে।
-- --------------------------------------------------------------------------

-- --------------------------------------------------------------------------
-- (l) ডেলিভারি চার্জ ও মোট (12c) — যাচাই হয়নি, কোড বদলানো হয়নি।
--     ইঞ্জিন finalTotal-এ deliveryVal যোগ করে না — UI-তেই লেখা আছে
--     গাড়ি ভাড়া ক্রেতার বিলে যোগ হয় না (ডিপো/কোম্পানি দেয়), আর
--     SalePage/PurchasePage p_total_amount ও p_delivery_charge
--     আলাদা প্যারামিটার হিসাবে RPC-তে পাঠায়। RPC ভেতরে মোটে
--     ডেলিভারি যোগ করে কি না, তা সোর্স ছাড়া যাচাই করা যায় না।
--     লাইভে যাচাই না করে finalTotal-এ ডেলিভারি যোগ করা হয়নি —
--     যোগ করলে ডিলারকে ডিপোর দেওয়া ভাড়ার টাকাও বিল করা হতো।
-- --------------------------------------------------------------------------

-- --------------------------------------------------------------------------
-- (m) depot_dealer_ledger entry_type 'sale' — প্রয়োজন নেই (নোট)।
--     ডিপো বিক্রির লেজার এন্ট্রি entry_type='transfer' দিয়ে লেখা হয়
--     (ডিলারের কাছে মাল গেল, বাকি বাড়ল — ট্রান্সফারের মতোই), যাতে
--     ডিলারের সারাংশে (মোট পাঠানো/বাকি) বিক্রিও ঠিকমতো ধরা পড়ে।
--     আলাদা 'sale' টাইপ চাইলে টেবিলের CHECK (যদি থাকে) ও
--     dealer_transfer_atomic-এর অনুমোদিত তালিকা বদলাতে হবে — এখনো
--     সিদ্ধান্ত হয়নি, তাই এখানে কিছু লেখা হয়নি।
-- --------------------------------------------------------------------------
