-- New prices (MAD). Yearly = 12 months minus 15 %, rounded to the dirham.
--   Essentiel  199 / month  ·  2 030 / year  (199 × 12 = 2 388 − 15 %)
--   Pro        299 / month  ·  3 050 / year  (3 588 − 15 %)
--   Illimité   499 / month  ·  5 090 / year  (5 988 − 15 %)
-- Payments already made keep their amount; the new prices apply to the next payments.
update public.plans set price_mad_month = 199, price_mad_year = 2030 where code = 'essentiel';
update public.plans set price_mad_month = 299, price_mad_year = 3050 where code = 'pro';
update public.plans set price_mad_month = 499, price_mad_year = 5090 where code = 'illimite';
