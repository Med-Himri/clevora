-- GPS: only the link to the agency's platform is kept (agencies.gps_name / gps_url).
-- The API connection (positions on a map) is removed: its settings, its vault key
-- and the per-car GPS box number.

-- Delete row by row first, so the trigger also removes any saved key from the vault
delete from public.gps_integrations;
drop table public.gps_integrations;
drop function if exists public.gps_set_secret(uuid, text);
drop function if exists public.gps_get_secret(uuid);
drop function if exists public.tg_gps_integrations_drop_secret();

alter table public.vehicles drop column if exists gps_device_id;
