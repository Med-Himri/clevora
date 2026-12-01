-- Cahier de suivi: staff add papers and upkeep, only admins correct or delete;
-- a new assurance / visite paper becomes the car's current paper.
begin;
set local search_path = public, extensions, tests;
select plan(9);

select tests.create_fixture();
select tests.authenticate_as(tests.id('a_staff'));

select lives_ok($$
  insert into public.vehicle_logbook (agency_id, vehicle_id, section, kind, date, ends_on, provider, reference)
  values (tests.id('a_agency'), tests.id('a_vehicle'), 'admin', 'assurance', '2030-01-01', '2030-12-31', 'Wafa Assurance', 'POL-777')
$$, 'staff add an insurance paper (du → au)');
reset role;
select is((select insurance_expires_on::text || ' ' || insurer || ' ' || policy_number from public.vehicles where id = tests.id('a_vehicle')),
          '2030-12-31 Wafa Assurance POL-777', 'it becomes the car''s current insurance');

select tests.authenticate_as(tests.id('a_staff'));
select lives_ok($$
  insert into public.vehicle_logbook (agency_id, vehicle_id, section, kind, date, ends_on)
  values (tests.id('a_agency'), tests.id('a_vehicle'), 'admin', 'assurance', '2029-01-01', '2029-12-31')
$$, 'an older paper can be added to the history');
reset role;
select is((select insurance_expires_on::text from public.vehicles where id = tests.id('a_vehicle')), '2030-12-31', 'an older paper does not replace the current one');

select tests.authenticate_as(tests.id('a_staff'));
select throws_ok($$
  insert into public.vehicle_logbook (agency_id, vehicle_id, section, kind) values (tests.id('a_agency'), tests.id('a_vehicle'), 'upkeep', 'assurance')
$$, '23514', null, 'an upkeep line cannot be a paper kind');
select throws_ok($$
  insert into public.vehicle_logbook (agency_id, vehicle_id, section, kind, date, ends_on) values (tests.id('a_agency'), tests.id('a_vehicle'), 'admin', 'visite', '2030-05-01', '2030-01-01')
$$, '23514', null, '« au » cannot be before « du »');
select is(tests.delete_rows('vehicle_logbook', 'agency_id', tests.id('a_agency')), 0, 'staff cannot delete');

select tests.authenticate_as(tests.id('b_admin'));
select is((select count(*)::int from public.vehicle_logbook where agency_id = tests.id('a_agency')), 0, 'another agency sees nothing');

select tests.authenticate_as(tests.id('a_admin'));
select is(tests.delete_rows('vehicle_logbook', 'agency_id', tests.id('a_agency')), 3, 'admins delete');

select * from finish();
rollback;
