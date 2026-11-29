-- GPS API: admins write the settings and the key, nobody reads the key back except
-- the server (service role); staff and other agencies see nothing.
begin;
set local search_path = public, extensions, tests;
select plan(12);

select tests.create_fixture();

select tests.authenticate_as(tests.id('a_admin'));
select lives_ok($$ update public.gps_integrations set provider = 'gpswox', api_url = 'http://41.92.3.4:8080', username = 'agence'
                    where agency_id = tests.id('a_agency') $$, 'admins change the GPS platform');
select throws_ok($$ update public.gps_integrations set secret_id = gen_random_uuid() where agency_id = tests.id('a_agency') $$,
  '42501', null, 'the vault reference cannot be written from the app');
select throws_ok($$ update public.gps_integrations set api_url = 'javascript:alert(1)' where agency_id = tests.id('a_agency') $$,
  '23514', null, 'only an http(s) address');
select lives_ok($$ select public.gps_set_secret(tests.id('a_agency'), '  secret-key-123  ') $$, 'admins save the API key');
select isnt((select secret_id from public.gps_integrations where agency_id = tests.id('a_agency')), null, 'the key is in the vault');
select throws_ok($$ select public.gps_get_secret(tests.id('a_agency')) $$, '42501', null, 'admins cannot read the key back');

select tests.authenticate_as(tests.id('a_staff'));
select is((select count(*)::int from public.gps_integrations), 0, 'staff do not see the GPS settings');
select throws_ok($$ select public.gps_set_secret(tests.id('a_agency'), 'x') $$, '42501', null, 'staff cannot change the key');

select tests.authenticate_as(tests.id('b_admin'));
select throws_ok($$ select public.gps_set_secret(tests.id('a_agency'), 'x') $$, '42501', null, 'another agency cannot change it');

-- The server (service role) uses it
reset role;
set local role service_role;
select is(public.gps_get_secret(tests.id('a_agency')), 'secret-key-123', 'the server reads the key (trimmed)');

-- Removing the settings removes the key from the vault
reset role;
select tests.authenticate_as(tests.id('a_admin'));
create temp table gone as select secret_id from public.gps_integrations where agency_id = tests.id('a_agency');
grant select on gone to authenticated;
select is(tests.delete_rows('gps_integrations', 'agency_id', tests.id('a_agency')), 1, 'admins remove the GPS settings');
reset role;
select is((select count(*)::int from vault.secrets where id = (select secret_id from gone)), 0, 'and the key is deleted');

select * from finish();
rollback;
