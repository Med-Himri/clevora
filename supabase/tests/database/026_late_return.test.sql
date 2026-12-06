-- Late return: nothing, hours or days, chosen at the « Retour ».
-- Rental 02/12 12:30 → 06/12 12:30 (4 days × 250), back at 15:30 (3 h late).
begin;
set local search_path = public, extensions, tests;
select plan(10);

select tests.create_fixture();
update public.reservations
   set status = 'on_rental', signed_at = now(),
       start_at = '2026-12-02 12:30+01', end_at = '2026-12-06 12:30+01'
 where id = tests.id('a_reservation');
select tests.authenticate_as(tests.id('a_staff'));

-- 1. "Rien": the contract price only (4 days)
savepoint s1;
select lives_ok($$ select public.return_reservation(tests.id('a_agency'), tests.id('a_reservation'),
  '{"actual_return_at": "2026-12-06T15:30:00+01:00", "km_in": 100, "fuel_in": 4, "late": {"mode": "none"}}'::jsonb) $$, 'return 3 h late, delay offered');
select is((select days from public.reservation_totals where id = tests.id('a_reservation')), 4, 'nothing: 4 days charged');
select is((select total from public.reservation_totals where id = tests.id('a_reservation')), 1000.00, 'nothing: 4 × 250');
rollback to savepoint s1;

-- 2. "Les heures": 3 h × 40 = 120
savepoint s2;
select lives_ok($$ select public.return_reservation(tests.id('a_agency'), tests.id('a_reservation'),
  '{"actual_return_at": "2026-12-06T15:30:00+01:00", "km_in": 100, "fuel_in": 4, "late": {"mode": "hours", "amount": 120}}'::jsonb) $$, 'return 3 h late, hours charged');
select is((select total from public.reservation_totals where id = tests.id('a_reservation')), 1120.00, 'hours: 4 × 250 + 120');
reset role;
select is((select sum(revenue) from public.rental_day_rows(tests.id('a_agency'), '2026-12-01', '2026-12-31')), 1120.00, 'statistics count the late hours too');
select tests.authenticate_as(tests.id('a_staff'));
rollback to savepoint s2;

-- 3. "Des jours": 2 extra days
savepoint s3;
select lives_ok($$ select public.return_reservation(tests.id('a_agency'), tests.id('a_reservation'),
  '{"actual_return_at": "2026-12-06T15:30:00+01:00", "km_in": 100, "fuel_in": 4, "late": {"mode": "days", "days": 2}}'::jsonb) $$, 'return 3 h late, 2 days charged');
select is((select total from public.reservation_totals where id = tests.id('a_reservation')), 1500.00, 'days: 6 × 250');
rollback to savepoint s3;

-- 4. No choice sent (older screens): automatic, each started 24 h = 5 days
select lives_ok($$ select public.return_reservation(tests.id('a_agency'), tests.id('a_reservation'),
  '{"actual_return_at": "2026-12-06T15:30:00+01:00", "km_in": 100, "fuel_in": 4}'::jsonb) $$, 'return without a choice');
select is((select total from public.reservation_totals where id = tests.id('a_reservation')), 1250.00, 'automatic: 5 × 250');

select * from finish();
rollback;
