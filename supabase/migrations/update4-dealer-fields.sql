-- আপডেট ৪ (ডিলার) — dealers টেবিলে দোকানের নাম ও ট্রেড লাইসেন্স ঘর।
-- খসড়া: Hazrat-এর অনুমোদনের পর Supabase SQL Editor-এ একবার চালাতে হবে।
-- ডিলার আইডি বিদ্যমান dealer_code কলামই — নতুন আইডি কলাম যোগ করা হয়নি।
-- দুটি কলামই nullable text: পুরনো ডিলারদের জন্য খালি (NULL) থাকবে,
-- ফর্মে ঘর খালি রাখলেও NULL সেভ হয়। "if not exists" থাকায় আবার
-- চালালেও এরর হবে না। এই মাইগ্রেশন না চলা পর্যন্ত রিয়েল মোডে ডিলার
-- যোগ/এডিটে অ্যাপ স্পষ্ট এরর দেখাবে (ঘর নীরবে বাদ দেওয়া হয় না)।

alter table public.dealers
  add column if not exists shop_name text,
  add column if not exists trade_license text;

comment on column public.dealers.shop_name is 'ডিলারের দোকানের নাম (আপডেট ৪)';
comment on column public.dealers.trade_license is 'ডিলারের ট্রেড লাইসেন্স নম্বর (আপডেট ৪)';
