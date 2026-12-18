-- ============================================================================
-- 2026-12-18-06-companies-due-balance.sql
-- ============================================================================
-- লাইভ এরর: "column companies.due_balance does not exist"
--
-- কোড (DepotCompanyPage / DepotStockInPage / DueKhataPage) কোম্পানির
-- বাকি companies.due_balance কলামে পড়ে/লেখে (ধনাত্মক = কোম্পানিকে
-- বাকি দিতে হবে, ঋণাত্মক = অগ্রিম), কিন্তু SQL 01–05-এর কোনোটিতেই
-- কলামটি তৈরি হয়নি। deleted_at SQL 03-এ আছে — তবু if-not-exists
-- দিয়ে আবার নিশ্চিত করা হলো।
--
-- Backfill: শুধু কলামটি এই SQL-এই নতুন তৈরি হলে depot_company_ledger
-- থেকে হিসাব বসানো হয় —
--   payment       → বাকি কমে (amount বাদ)
--   goods_receipt → নোটের "অগ্রিম থেকে ৳X | অতিরিক্ত বাকি ৳Y" থেকে
--                   বাকি বাড়ে X+Y (DepotStockInPage-এর সূত্র:
--                   dueNew = due + advanceUsed + excess)
-- পাওনা খাত (কমিশন/ভাড়া/লোডিং/বেতন/damage_return) ও
-- direct_delivery due_balance বদলায় না — তাই backfill-এ নেই।
-- সতর্কতা: খোলা/ম্যানুয়াল বাকি ledger-এ না থাকলে backfill তা ধরতে
-- পারবে না — SQL চালানোর পর কোম্পানি প্রোফাইলে ব্যালেন্স মিলিয়ে নিন।
-- কলাম আগে থেকেই থাকলে কোনো ডাটা বদলানো হয় না (আবার চালানো নিরাপদ)।
-- ============================================================================

do $$
declare
  v_had_due_balance boolean;
begin
  select exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'companies'
      and column_name = 'due_balance'
  ) into v_had_due_balance;

  alter table public.companies
    add column if not exists due_balance numeric not null default 0;
  alter table public.companies
    add column if not exists deleted_at timestamptz;

  if not v_had_due_balance then
    update public.companies c
    set due_balance = coalesce(l.ledger_due, 0)
    from (
      select
        company_id,
        sum(
          case
            when coalesce(category, entry_type) = 'payment'
              then -coalesce(amount, 0)
            when coalesce(category, entry_type) = 'goods_receipt'
              then coalesce(nullif(regexp_replace(
                     coalesce((regexp_match(coalesce(notes, ''), 'অগ্রিম থেকে ৳\s*([0-9][0-9,]*)'))[1], '0'),
                     ',', '', 'g'), '')::numeric, 0)
                 + coalesce(nullif(regexp_replace(
                     coalesce((regexp_match(coalesce(notes, ''), 'অতিরিক্ত বাকি ৳\s*([0-9][0-9,]*)'))[1], '0'),
                     ',', '', 'g'), '')::numeric, 0)
            else 0
          end
        ) as ledger_due
      from public.depot_company_ledger
      where company_id is not null
      group by company_id
    ) l
    where l.company_id = c.id;
  end if;
end $$;

comment on column public.companies.due_balance is
  'কোম্পানির বাকি: ধনাত্মক = দিতে হবে, ঋণাত্মক = অগ্রিম (SQL 06, 2026-12-18)';
