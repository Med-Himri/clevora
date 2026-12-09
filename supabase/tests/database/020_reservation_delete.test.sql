-- Deleting contracts: admins only (any state: signed, started, paid); the payments go
-- with it and the Journal d'activité keeps a trace. Staff and other agencies cannot.
begin;
set local search_path = public, extensions, tests;
select plan(8);

select tests.create_fixture();

insert into public.reservations (id, agency_id, vehicle_id, client_id, start_at, end_at, daily_price, contract_number)
values ('aaaaaaaa-0000-4000-8000-0000000020a1', tests.id('a_agency'), tests.id('a_vehicle'), tests.id('a_client'), now() + interval '60 days', now() + interval '62 days', 300, 'DEL-1'),
       ('aaaaaaaa-0000-4000-8000-0000000020a2', tests.id('a_agency'), tests.id('a_vehicle'), tests.id('a_client'), now() + interval '70 days', now() + interval '72 days', 300, 'DEL-2');
insert into public.reservation_payments (agency_id, reservation_id, amount, method, kind)
values (tests.id('a_agency'), 'aaaaaaaa-0000-4000-8000-0000000020a2', 200, 'cash', 'advance');

select tests.authenticate_as(tests.id('a_staff'));
delete from public.reservations where id = 'aaaaaaaa-0000-4000-8000-0000000020a1';
select tests.authenticate_as(tests.id('a_admin'));
select is((select count(*)::int from public.reservations where id = 'aaaaaaaa-0000-4000-8000-0000000020a1'), 1, 'staff cannot delete a reservation');

select tests.authenticate_as(tests.id('b_admin'));
delete from public.reservations where id = 'aaaaaaaa-0000-4000-8000-0000000020a1';
select tests.authenticate_as(tests.id('a_admin'));
select is((select count(*)::int from public.reservations where id = 'aaaaaaaa-0000-4000-8000-0000000020a1'), 1, 'another agency cannot delete it');

select lives_ok($$ delete from public.reservations where id = 'aaaaaaaa-0000-4000-8000-0000000020a1' $$, 'an admin deletes a reservation that never started');
select lives_ok($$ delete from public.reservations where id = 'aaaaaaaa-0000-4000-8000-0000000020a2' $$, 'an admin deletes a contract with money received');
select is((select count(*)::int from public.reservation_payments where reservation_id = 'aaaaaaaa-0000-4000-8000-0000000020a2'), 0, 'its payments go with it');
update public.reservations set status = 'on_rental', signed_at = now() where id = tests.id('a_reservation');
select lives_ok($$ delete from public.reservations where id = tests.id('a_reservation') $$, 'an admin deletes a signed contract already out');
reset role;
select ok(exists (select 1 from public.activity_log where entity_id = tests.id('a_reservation') and action = 'reservation.deleted'), 'the Journal d''activité keeps a trace of the deletion');

-- Prolongation at another price: price_adjustment (remise < 0) changes the total
insert into public.reservations (id, agency_id, vehicle_id, client_id, start_at, end_at, daily_price, contract_number, price_adjustment)
values ('aaaaaaaa-0000-4000-8000-0000000020a3', tests.id('a_agency'), tests.id('a_vehicle'), tests.id('a_client'), now() + interval '80 days', now() + interval '84 days', 300, 'DEL-3', -200);
select is((select total from public.reservation_totals where id = 'aaaaaaaa-0000-4000-8000-0000000020a3'), 1000.00, '4 days × 300 with a 200 remise = 1 000');

select * from finish();
rollback;
