alter table public.partners add column if not exists is_depot boolean;
update public.partners set is_depot = true where is_depot is null;
alter table public.partners alter column is_depot set default true;
create index if not exists partners_business_mode_idx on public.partners (business_id, is_depot);
