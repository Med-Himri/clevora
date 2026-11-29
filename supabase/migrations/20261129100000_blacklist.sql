-- Liste noire: people the agency will not rent to again (accident, damage, unpaid, theft…).
-- Kept in its own table so someone who was never a client can be added too.
-- Matched on the normalised CIN / passport number. The database refuses a new
-- reservation (or a driver change) for a listed person: the screen warning is not the only guard.

create table public.blacklist (
  id              uuid primary key default gen_random_uuid(),
  agency_id       uuid not null references public.agencies(id) on delete cascade,
  id_type         text not null check (id_type in ('cin','passport')),
  id_number       text not null check (char_length(btrim(id_number)) between 2 and 40),
  id_number_norm  text generated always as (upper(regexp_replace(id_number, '[\s\-.]', '', 'g'))) stored,
  full_name       text not null check (char_length(btrim(full_name)) between 1 and 160),
  phone           text check (char_length(phone) <= 40),
  reason          text not null check (reason in ('accident','damage','unpaid','theft','behavior','other')),
  incident_on     date,
  details         text check (char_length(details) <= 1000),
  client_id       uuid,
  created_by      uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (agency_id, id_number_norm),
  foreign key (agency_id, client_id) references public.clients (agency_id, id) on delete set null (client_id)
);
create index blacklist_agency_created_idx on public.blacklist (agency_id, created_at desc);
create trigger set_updated_at before update on public.blacklist
  for each row execute function public.set_updated_at(); -- also keeps agency_id immutable

alter table public.blacklist enable row level security;
-- Everyone in the agency sees the list (staff need the warning at the desk) and can add someone;
-- only admins correct or remove an entry.
create policy blacklist_select on public.blacklist
  for select to authenticated using (agency_id in (select public.current_agency_ids()));
create policy blacklist_insert on public.blacklist
  for insert to authenticated with check (agency_id in (select public.writable_agency_ids()));
create policy blacklist_update on public.blacklist
  for update to authenticated
  using      (agency_id in (select public.writable_agency_ids(array['admin'])))
  with check (agency_id in (select public.writable_agency_ids(array['admin'])));
create policy blacklist_delete on public.blacklist
  for delete to authenticated using (agency_id in (select public.writable_agency_ids(array['admin'])));

-- Journal d'activité
create trigger activity_log after insert or update or delete on public.blacklist
  for each row execute function public.tg_activity_log();

-- ---------------------------------------------------------------------------
-- Guard: no new reservation (and no driver change) for a listed person
-- ---------------------------------------------------------------------------
create or replace function public.tg_reservations_blacklist_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
begin
  if new.status not in ('reserved', 'on_rental') then
    return new;
  end if;
  -- Checked when the drivers are set or changed, and when a booked rental starts
  -- (the person may have been listed since). A running rental can still be returned.
  if tg_op = 'UPDATE'
     and new.client_id is not distinct from old.client_id
     and new.second_driver_id is not distinct from old.second_driver_id
     and not (old.status = 'reserved' and new.status = 'on_rental') then
    return new;
  end if;
  select b.full_name into v_name
  from public.clients c
  join public.blacklist b on b.agency_id = c.agency_id and b.id_number_norm = c.id_number_norm
  where c.agency_id = new.agency_id
    and c.id in (new.client_id, new.second_driver_id)
  limit 1;
  if found then
    raise exception '% est sur la liste noire de l''agence', v_name
      using errcode = 'P0001', hint = 'client_blacklisted';
  end if;
  return new;
end;
$$;
revoke execute on function public.tg_reservations_blacklist_guard() from public, anon, authenticated;

create trigger blacklist_guard
  before insert or update of client_id, second_driver_id, status on public.reservations
  for each row execute function public.tg_reservations_blacklist_guard();
