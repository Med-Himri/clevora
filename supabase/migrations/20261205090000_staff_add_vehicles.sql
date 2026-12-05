-- Staff can add cars too (not delete them; price and plate changes stay admin-only
-- through tg_vehicles_staff_guard). The plan limit trigger still applies.
drop policy if exists vehicles_insert on public.vehicles;
create policy vehicles_insert on public.vehicles
  for insert to authenticated
  with check (agency_id in (select public.writable_agency_ids()));
