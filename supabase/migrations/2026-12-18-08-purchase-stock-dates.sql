-- 2026-12-18-08 — কেনার খাতা/স্টক ইতিহাসের তারিখ কলাম নিশ্চিত করা
-- কোড এখন purchase_date/sale_date ব্যবহার করে; এই SQL শুধু কলাম
-- না থাকলে যোগ করে ও পুরনো সারিতে তারিখ বসায় (idempotent)।
alter table public.purchases add column if not exists purchase_date timestamptz default now();
alter table public.sales add column if not exists sale_date timestamptz default now();
update public.purchases set purchase_date = now() where purchase_date is null;
update public.sales set sale_date = now() where sale_date is null;
create index if not exists purchases_business_date_idx on public.purchases (business_id, purchase_date desc);
create index if not exists sales_business_date_idx on public.sales (business_id, sale_date desc);
