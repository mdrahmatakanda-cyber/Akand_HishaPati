-- আপডেট ৩ (পার্টনার) — partners টেবিলে পদ, ইমেইল, এনআইডি ও নমিনির ঘর;
-- partner_transactions টেবিলে লেনদেনের মাধ্যম (payment_method) ঘর।
-- খসড়া: Hazrat-এর অনুমোদনের পর Supabase SQL Editor-এ একবার চালাতে হবে।
-- সব কলাম nullable text: পুরনো পার্টনার/লেনদেনের জন্য খালি (NULL) থাকবে,
-- ফর্মে ঘর খালি রাখলেও NULL সেভ হয়। "if not exists" থাকায় আবার
-- চালালেও এরর হবে না। এই মাইগ্রেশন না চলা পর্যন্ত রিয়েল মোডে পার্টনার
-- যোগ/এডিট বা বিনিয়োগ/উত্তোলনে অ্যাপ স্পষ্ট এরর দেখাবে (ঘর নীরবে
-- বাদ দেওয়া হয় না) এবং এই ফাইলটি চালাতে বলবে।
-- share_percentage কলাম মুছা হয়নি: অ্যাপ এখন সেখানে হিসাব করা
-- মূলধন-অনুপাত লেখে, কিন্তু UI সবসময় মূলধন থেকে লাইভ হিসাব দেখায়।

alter table public.partners
  add column if not exists position text,
  add column if not exists email text,
  add column if not exists nid text,
  add column if not exists nominee_name text,
  add column if not exists nominee_mobile text,
  add column if not exists nominee_address text,
  add column if not exists nominee_nid text,
  add column if not exists nominee_photo_url text;

alter table public.partner_transactions
  add column if not exists payment_method text;

comment on column public.partners.position is 'পার্টনারের পদ (আপডেট ৩, হাতে লেখা)';
comment on column public.partners.email is 'পার্টনারের ইমেইল (আপডেট ৩)';
comment on column public.partners.nid is 'পার্টনারের এনআইডি নম্বর (আপডেট ৩)';
comment on column public.partners.nominee_name is 'নমিনির নাম (আপডেট ৩)';
comment on column public.partners.nominee_mobile is 'নমিনির মোবাইল নম্বর (আপডেট ৩)';
comment on column public.partners.nominee_address is 'নমিনির ঠিকানা (আপডেট ৩)';
comment on column public.partners.nominee_nid is 'নমিনির এনআইডি নম্বর (আপডেট ৩)';
comment on column public.partners.nominee_photo_url is 'নমিনির ছবির URL (আপডেট ৩)';
comment on column public.partner_transactions.payment_method is 'লেনদেনের মাধ্যম: cash/bkash/nagad/bank (আপডেট ৩)';
