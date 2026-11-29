-- GPS API: the agency's tracking platform (Traccar, GPSWox or Wialon), so Parcolia can
-- show where each car is. The API key is kept in Supabase Vault (encrypted): admins can
-- set or replace it but nobody can read it back; only the server (service role) uses it.

create table public.gps_integrations (
  agency_id   uuid primary key references public.agencies(id) on delete cascade,
  provider    text not null check (provider in ('traccar','gpswox','wialon')),
  api_url     text not null check (char_length(api_url) <= 300 and api_url ~* '^https?://[^/@\s]+(/[^\s]*)?$'),
  username    text check (char_length(username) <= 120),
  secret_id   uuid,               -- vault.secrets id (the key itself is never in this table)
  last_ok_at  timestamptz,
  last_error  text check (char_length(last_error) <= 300),
  updated_by  uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create trigger set_updated_at before update on public.gps_integrations
  for each row execute function public.set_updated_at(); -- also keeps agency_id immutable

alter table public.gps_integrations enable row level security;
-- Admins only (staff see the map through the server, never the settings)
create policy gps_integrations_select on public.gps_integrations
  for select to authenticated using (agency_id in (select public.current_agency_ids(array['admin'])));
create policy gps_integrations_insert on public.gps_integrations
  for insert to authenticated with check (agency_id in (select public.writable_agency_ids(array['admin'])));
create policy gps_integrations_update on public.gps_integrations
  for update to authenticated
  using      (agency_id in (select public.writable_agency_ids(array['admin'])))
  with check (agency_id in (select public.writable_agency_ids(array['admin'])));
create policy gps_integrations_delete on public.gps_integrations
  for delete to authenticated using (agency_id in (select public.writable_agency_ids(array['admin'])));
-- secret_id is set by gps_set_secret() only: the browser may write the other columns,
-- never point the settings at a vault secret (another agency's key)
revoke insert, update on public.gps_integrations from authenticated, anon;
grant insert (agency_id, provider, api_url, username) on public.gps_integrations to authenticated;
grant update (provider, api_url, username) on public.gps_integrations to authenticated;

-- ---------------------------------------------------------------------------
-- The API key: write-only for admins, readable by the server only
-- ---------------------------------------------------------------------------
create or replace function public.gps_set_secret(p_agency uuid, p_secret text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_agency is null or p_agency not in (select public.writable_agency_ids(array['admin'])) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select g.secret_id into v_id from public.gps_integrations g where g.agency_id = p_agency;
  if not found then
    raise exception 'no gps settings' using errcode = 'P0002';
  end if;
  if p_secret is null or btrim(p_secret) = '' then
    if v_id is not null then
      delete from vault.secrets where id = v_id;
      update public.gps_integrations set secret_id = null where agency_id = p_agency;
    end if;
    return;
  end if;
  if char_length(p_secret) > 500 then
    raise exception 'secret too long' using errcode = '22001';
  end if;
  if v_id is not null and exists (select 1 from vault.secrets s where s.id = v_id) then
    perform vault.update_secret(v_id, btrim(p_secret));
  else
    v_id := vault.create_secret(btrim(p_secret), 'gps:' || p_agency::text || ':' || gen_random_uuid()::text, 'Parcolia GPS API key');
    update public.gps_integrations set secret_id = v_id where agency_id = p_agency;
  end if;
end;
$$;
revoke execute on function public.gps_set_secret(uuid, text) from public, anon;
grant execute on function public.gps_set_secret(uuid, text) to authenticated;

create or replace function public.gps_get_secret(p_agency uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select d.decrypted_secret
  from public.gps_integrations g
  join vault.decrypted_secrets d on d.id = g.secret_id
  where g.agency_id = p_agency;
$$;
-- Server only (service role): never callable from the browser
revoke execute on function public.gps_get_secret(uuid) from public, anon, authenticated;
grant execute on function public.gps_get_secret(uuid) to service_role;

-- Removing the GPS settings also removes the key from the vault
create or replace function public.tg_gps_integrations_drop_secret()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.secret_id is not null then
    delete from vault.secrets where id = old.secret_id;
  end if;
  return old;
end;
$$;
revoke execute on function public.tg_gps_integrations_drop_secret() from public, anon, authenticated;
create trigger drop_secret after delete on public.gps_integrations
  for each row execute function public.tg_gps_integrations_drop_secret();

-- Each car: the number of its GPS box (IMEI or the name on the GPS platform), optional:
-- without it, Parcolia matches the box by the car's plate.
alter table public.vehicles add column gps_device_id text check (char_length(gps_device_id) <= 60);
