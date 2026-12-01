-- Cahier de suivi (carnet d'entretien): the papers of a car (assurance, visite technique,
-- vignette, carte grise… with « du → au ») and its upkeep (pneus, chaîne/courroie, freins,
-- batterie, réparations…). Vidanges stay in oil_changes and immobilisations in maintenance_periods.

-- So a logbook line can point to its expense within the same agency only
alter table public.charges add constraint charges_agency_id_id_key unique (agency_id, id);

create table public.vehicle_logbook (
  id          uuid primary key default gen_random_uuid(),
  agency_id   uuid not null references public.agencies(id) on delete cascade,
  vehicle_id  uuid not null,
  section     text not null check (section in ('admin','upkeep')),
  kind        text not null check (
                (section = 'admin'  and kind in ('assurance','visite','vignette','carte_grise','autre')) or
                (section = 'upkeep' and kind in ('pneus','courroie','freins','batterie','embrayage','amortisseurs','carrosserie','reparation','autre'))),
  date        date not null default current_date,  -- papers: « du »; upkeep: the day it was done
  ends_on     date,                                -- papers: « au »
  km          integer check (km between 0 and 5000000),
  provider    text check (char_length(provider) <= 120),   -- assureur, organisme, garage
  reference   text check (char_length(reference) <= 80),   -- n° de police, de facture…
  note        text check (char_length(note) <= 500),
  charge_id   uuid,                                -- the expense recorded with it (admins)
  created_by  uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (ends_on is null or ends_on >= date),
  unique (agency_id, id),
  foreign key (agency_id, vehicle_id) references public.vehicles (agency_id, id) on delete cascade,
  foreign key (agency_id, charge_id) references public.charges (agency_id, id) on delete set null (charge_id)
);
create index vehicle_logbook_vehicle_idx on public.vehicle_logbook (agency_id, vehicle_id, section, date desc);
create trigger set_updated_at before update on public.vehicle_logbook
  for each row execute function public.set_updated_at(); -- also keeps agency_id immutable

alter table public.vehicle_logbook enable row level security;
-- Everyone in the agency reads and adds (papers and repairs are handled at the desk);
-- corrections and deletions: admins only.
create policy vehicle_logbook_select on public.vehicle_logbook
  for select to authenticated using (agency_id in (select public.current_agency_ids()));
create policy vehicle_logbook_insert on public.vehicle_logbook
  for insert to authenticated with check (agency_id in (select public.writable_agency_ids()));
create policy vehicle_logbook_update on public.vehicle_logbook
  for update to authenticated
  using      (agency_id in (select public.writable_agency_ids(array['admin'])))
  with check (agency_id in (select public.writable_agency_ids(array['admin'])));
create policy vehicle_logbook_delete on public.vehicle_logbook
  for delete to authenticated using (agency_id in (select public.writable_agency_ids(array['admin'])));

-- The most recent assurance / visite technique paper (by its « du » date) is the car's
-- current paper: its end date (and insurer, policy number) go to the car, so the alerts
-- and the Assurance page follow. Adding an older paper to the history changes nothing.
create or replace function public.tg_vehicle_logbook_papers()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.section <> 'admin' or new.ends_on is null or new.kind not in ('assurance', 'visite') then
    return new;
  end if;
  if exists (
    select 1 from public.vehicle_logbook l
    where l.agency_id = new.agency_id and l.vehicle_id = new.vehicle_id and l.section = 'admin'
      and l.kind = new.kind and l.id <> new.id and l.ends_on is not null and l.date > new.date
  ) then
    return new;
  end if;
  if new.kind = 'assurance' then
    update public.vehicles v
       set insurance_expires_on = new.ends_on,
           insurer = coalesce(nullif(btrim(new.provider), ''), v.insurer),
           policy_number = coalesce(nullif(btrim(new.reference), ''), v.policy_number)
     where v.agency_id = new.agency_id and v.id = new.vehicle_id;
  else
    update public.vehicles v
       set technical_visit_expires_on = new.ends_on
     where v.agency_id = new.agency_id and v.id = new.vehicle_id;
  end if;
  return new;
end;
$$;
revoke execute on function public.tg_vehicle_logbook_papers() from public, anon, authenticated;
create trigger papers_to_vehicle after insert or update of date, ends_on, kind, provider, reference on public.vehicle_logbook
  for each row execute function public.tg_vehicle_logbook_papers();
