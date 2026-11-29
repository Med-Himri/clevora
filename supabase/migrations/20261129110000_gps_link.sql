-- GPS: the address of the agency's GPS tracking platform (e.g. GPS Master), opened from the app.
-- Only an http(s) address: a domain or an IP with an optional port. Never a login or password.
alter table public.agencies
  add column gps_name text check (char_length(gps_name) <= 60),
  add column gps_url  text check (
    gps_url is null or (
      char_length(gps_url) <= 300
      and gps_url ~* '^https?://[^/@\s]+(/[^\s]*)?$'
    )
  );
