-- Akand HisabPati ধাপ-৩ (সংখ্যার মিল + হিসাব-ফ্লো যাচাই)
-- তারিখ: 2026-12-18
-- অবস্থা: খসড়া — Hazrat-এর অনুমতি ছাড়া চালানো হয়নি।
--
-- উদ্দেশ্য: কোড এখন customers/suppliers/dealers/companies/expenses-এ
-- deleted_at ধরে মোছা পার্টি/খরচ বাদ দেয়। কোনো টেবিলে কলামটি না
-- থাকলে query error হবে — তাই if-not-exists দিয়ে নিশ্চিত করা।
-- কোনো ডাটা বদলানো হয় না।

alter table public.customers add column if not exists deleted_at timestamptz;
alter table public.suppliers add column if not exists deleted_at timestamptz;
alter table public.dealers   add column if not exists deleted_at timestamptz;
alter table public.companies add column if not exists deleted_at timestamptz;
alter table public.expenses  add column if not exists deleted_at timestamptz;
alter table public.expenses  add column if not exists is_depot boolean;
alter table public.expenses  add column if not exists expense_type text;
alter table public.expenses  add column if not exists reason text;

-- ------------------------------------------------------------------
-- যাচাই query (শুধু পড়া — চালালে ডাটা বদলাবে না; দরকার হলে আলাদা করে চালান)
-- ------------------------------------------------------------------
-- ১) ঋণাত্মক স্টক কোন পণ্যে:
-- select id, business_id, name, stock_quantity, depot_stock_quantity, purchase_price
-- from public.products
-- where coalesce(stock_quantity,0) < 0 or coalesce(depot_stock_quantity,0) < 0;
--
-- ২) ডিলার বাকি বনাম লেজার মিল (পূর্বের বাকি/অন্যান্য = পার্থক্য):
-- select d.id, d.name, d.due_balance,
--   coalesce(sum(l.total_amount) filter (where l.entry_type='transfer'),0) as transferred,
--   coalesce(sum(case when l.entry_type='payment' then l.total_amount
--                     when l.entry_type='transfer' then coalesce(l.paid_amount,0)
--                     else 0 end),0) as paid,
--   coalesce(sum(l.total_amount) filter (where l.entry_type='return'),0) as returned,
--   coalesce(sum(l.total_amount) filter (where l.entry_type='adjustment'),0) as adjustment,
--   d.due_balance
--     - (coalesce(sum(l.total_amount) filter (where l.entry_type='transfer'),0)
--        - coalesce(sum(case when l.entry_type='payment' then l.total_amount
--                            when l.entry_type='transfer' then coalesce(l.paid_amount,0)
--                            else 0 end),0)
--        - coalesce(sum(l.total_amount) filter (where l.entry_type='return'),0)
--        + coalesce(sum(l.total_amount) filter (where l.entry_type='adjustment'),0))
--     as opening_or_other
-- from public.dealers d
-- left join public.depot_dealer_ledger l on l.dealer_id = d.id
-- group by d.id, d.name, d.due_balance;
--
-- ৩) ডুপ্লিকেট প্রোডাক্ট row (একই নামের পণ্য একাধিক ব্যবসায়/row-তে,
--    দাম আলাদা হলে স্টক মূল্যের পুরনো গরমিলের কারণ হতে পারে):
-- select lower(trim(name)) as name_key, count(*) as rows,
--        count(distinct purchase_price) as distinct_prices,
--        sum(depot_stock_quantity) as depot_qty, sum(stock_quantity) as shop_qty
-- from public.products
-- group by lower(trim(name))
-- having count(*) > 1
-- order by rows desc;
