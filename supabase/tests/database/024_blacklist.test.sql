-- Liste noire: everyone in the agency sees it and can add someone, only admins remove;
-- other agencies never see it; a listed person cannot be booked (nor start a booked rental).
begin;
set local search_path = public, extensions, tests;
select plan(9);

select tests.create_fixture();
select tests.authenticate_as(tests.id('a_staff'));

select lives_ok($$
  insert into public.blacklist (agency_id, id_type, id_number, full_name, reason, details)
  values (tests.id('a_agency'), 'cin', 'tta 1001', 'Client a', 'accident', 'Accident, voiture rendue cassée')
$$, 'staff add someone to the list (number written with a space, in lower case)');

select throws_ok($$
  insert into public.blacklist (agency_id, id_type, id_number, full_name, reason)
  values (tests.id('a_agency'), 'cin', 'TTA-1001', 'Client a', 'unpaid')
$$, '23505', null, 'the same number cannot be listed twice');

select throws_ok($$
  insert into public.reservations (agency_id, vehicle_id, client_id, start_at, end_at, daily_price)
  values (tests.id('a_agency'), tests.id('a_vehicle'), tests.id('a_client'),
          now() + interval '40 days', now() + interval '42 days', 300)
$$, 'P0001', null, 'a listed person cannot be booked');

select throws_ok($$
  insert into public.reservations (agency_id, vehicle_id, client_id, second_driver_id, start_at, end_at, daily_price)
  values (tests.id('a_agency'), tests.id('a_vehicle'), tests.id('a_client2'), tests.id('a_client'),
          now() + interval '50 days', now() + interval '52 days', 300)
$$, 'P0001', null, 'nor be the second driver');

select throws_ok($$
  update public.reservations set status = 'on_rental' where id = tests.id('a_reservation')
$$, 'P0001', null, 'a rental booked before the listing cannot start');

select is(tests.delete_rows('blacklist', 'agency_id', tests.id('a_agency')), 0, 'staff cannot remove someone');

select tests.authenticate_as(tests.id('b_admin'));
select is((select count(*)::int from public.blacklist where agency_id = tests.id('a_agency')), 0, 'another agency does not see the list');

select tests.authenticate_as(tests.id('a_admin'));
select is(tests.delete_rows('blacklist', 'agency_id', tests.id('a_agency')), 2, 'admins remove people from the list');
select lives_ok($$
  insert into public.reservations (agency_id, vehicle_id, client_id, start_at, end_at, daily_price)
  values (tests.id('a_agency'), tests.id('a_vehicle'), tests.id('a_client'),
          now() + interval '40 days', now() + interval '42 days', 300)
$$, 'once removed, the person can be booked again');

select * from finish();
rollback;
