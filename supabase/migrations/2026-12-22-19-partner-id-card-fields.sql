-- SQL 19: পার্টনার আইডি কার্ডের নতুন ঘর (2026-12-22)
-- পিতার নাম, জন্ম তারিখ, কার্ডের মেয়াদ, শর্তের নোট, পরিচালকের স্বাক্ষর।
-- Idempotent — বারবার চালানো যাবে, ডাটা মুছবে না।
alter table public.partners add column if not exists father_name text;
alter table public.partners add column if not exists date_of_birth date;
alter table public.partners add column if not exists card_expiry date;
alter table public.partners add column if not exists card_terms text;
alter table public.partners add column if not exists director_signature_url text;
