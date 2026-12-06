-- Late return: the person doing the « Retour » chooses what the client pays for
-- the lateness: nothing, extra hours (an amount) or extra days.
--   billed_days : days charged (null = automatic: each started 24 h up to the real return)
--   late_fee    : amount charged for the late hours
-- Older returned rentals keep billed_days null, so their totals do not change.

alter table public.reservations
  add column billed_days int check (billed_days between 1 and 3650),
  add column late_fee numeric(12,2) not null default 0 check (late_fee >= 0 and late_fee <= 10000000);

/** Days charged for a reservation (same rule everywhere: totals, statistics, profitability). */
create or replace function public.charged_days(p_start timestamptz, p_end timestamptz, p_actual timestamptz, p_status text, p_billed int)
returns int
language sql
immutable
set search_path = ''
as $$
  select case
    when p_status = 'returned' and p_billed is not null then p_billed
    else public.rental_days(p_start, case when p_status = 'returned' and p_actual is not null then p_actual else p_end end)
  end;
$$;

create or replace view public.reservation_totals
with (security_invoker = true)
as
select
  r.id,
  r.agency_id,
  public.rental_days(r.start_at, r.end_at) as planned_days,
  public.charged_days(r.start_at, r.end_at, r.actual_return_at, r.status, r.billed_days) as days,
  (public.charged_days(r.start_at, r.end_at, r.actual_return_at, r.status, r.billed_days)
    * r.daily_price + r.delivery_fee + r.damage_fee + r.late_fee)::numeric(12,2) as total,
  coalesce((select sum(p.amount) from public.reservation_payments p
            where p.reservation_id = r.id and p.kind in ('advance', 'balance', 'extra')), 0)::numeric(12,2) as paid,
  ((public.charged_days(r.start_at, r.end_at, r.actual_return_at, r.status, r.billed_days)
    * r.daily_price + r.delivery_fee + r.damage_fee + r.late_fee)
   - coalesce((select sum(p.amount) from public.reservation_payments p
               where p.reservation_id = r.id and p.kind in ('advance', 'balance', 'extra')), 0))::numeric(12,2) as balance,
  r.damage_fee,
  r.late_fee
from public.reservations r;

grant select on public.reservation_totals to authenticated;

-- Statistics: one row per charged day; the late hours fee goes on the last day.
create or replace function public.rental_day_rows(p_agency uuid, p_from date, p_to date)
returns table (reservation_id uuid, vehicle_id uuid, day date, revenue numeric)
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  perform public._assert_admin(p_agency);
  return query
  select r.id, r.vehicle_id,
         ((r.start_at at time zone 'Africa/Casablanca')::date + g.i)::date as day,
         r.daily_price
           + case when g.i = 0 then r.delivery_fee else 0 end
           + case when g.i = n.days - 1 then r.late_fee else 0 end as revenue
  from public.reservations r
  cross join lateral (select public.charged_days(r.start_at, r.end_at, r.actual_return_at, r.status, r.billed_days) as days) n
  cross join lateral generate_series(0, n.days - 1) as g(i)
  where r.agency_id = p_agency
    and r.status <> 'cancelled'
    and r.start_at < (p_to + 1)::timestamp at time zone 'Africa/Casablanca'
    and greatest(coalesce(r.actual_return_at, r.end_at), r.start_at + make_interval(days => n.days - 1)) > (p_from - 1)::timestamp at time zone 'Africa/Casablanca'
    and ((r.start_at at time zone 'Africa/Casablanca')::date + g.i) between p_from and p_to;
end;
$$;

-- Return: same as before, plus p.late = { mode: none | hours | days, days, amount }
-- used only when the car comes back after the planned end.
create or replace function public.return_reservation(p_agency uuid, p_reservation uuid, p jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_vehicle uuid;
  v_km int := nullif(p ->> 'km_in', '')::int;
  v_fee numeric := round(coalesce((p -> 'damage' ->> 'amount')::numeric, 0), 2);
  v_refund numeric := coalesce((p -> 'deposit_refund' ->> 'amount')::numeric, 0);
  v_actual timestamptz := coalesce((p ->> 'actual_return_at')::timestamptz, now());
  v_mode text := coalesce(p -> 'late' ->> 'mode', 'auto');
  v_billed int;
  v_late numeric := 0;
  v_res record;
  v_kept numeric;
  v_method text;
begin
  select franchise, deposit_taken, deposit_amount, start_at, end_at into v_res
    from public.reservations where id = p_reservation and agency_id = p_agency and status = 'on_rental';
  if not found then
    raise exception 'Cette location n''est pas en cours' using errcode = 'P0001', hint = 'reservation_not_on_rental';
  end if;
  if v_fee < 0 or v_fee > v_res.franchise then
    raise exception 'Les frais de dégâts ne peuvent pas dépasser la franchise' using errcode = 'P0001', hint = 'damage_over_franchise';
  end if;
  v_kept := least(v_fee, case when v_res.deposit_taken then v_res.deposit_amount else 0 end);
  if v_refund > 0 and v_refund > (case when v_res.deposit_taken then v_res.deposit_amount else 0 end) - v_kept then
    raise exception 'La caution rendue dépasse ce qui reste de la caution' using errcode = 'P0001', hint = 'refund_too_high';
  end if;

  if v_actual > v_res.end_at then
    case v_mode
      when 'none' then
        v_billed := public.rental_days(v_res.start_at, v_res.end_at);
      when 'hours' then
        v_billed := public.rental_days(v_res.start_at, v_res.end_at);
        v_late := round(coalesce((p -> 'late' ->> 'amount')::numeric, 0), 2);
      when 'days' then
        v_billed := public.rental_days(v_res.start_at, v_res.end_at) + coalesce((p -> 'late' ->> 'days')::int, 0);
      else
        v_billed := null; -- automatic: each started 24 h
    end case;
    if v_late < 0 or (v_billed is not null and v_billed < 1) then
      raise exception 'Retard invalide' using errcode = 'P0001', hint = 'late_invalid';
    end if;
  end if;

  update public.reservations set
    status = 'returned',
    actual_return_at = v_actual,
    km_in = v_km,
    fuel_in = nullif(p ->> 'fuel_in', '')::smallint,
    notes = coalesce(nullif(p ->> 'notes', ''), notes),
    damage_fee = v_fee,
    damage_note = case when v_fee > 0 then nullif(p -> 'damage' ->> 'note', '') else null end,
    billed_days = v_billed,
    late_fee = v_late
  where id = p_reservation and agency_id = p_agency and status = 'on_rental'
  returning vehicle_id into v_vehicle;

  if v_km is not null then
    update public.vehicles set current_km = greatest(current_km, v_km) where id = v_vehicle;
  end if;

  if v_kept > 0 then
    select method into v_method from public.reservation_payments
      where reservation_id = p_reservation and kind = 'deposit' order by paid_at desc limit 1;
    insert into public.reservation_payments (agency_id, reservation_id, amount, method, kind, note)
    values (p_agency, p_reservation, v_kept, coalesce(v_method, 'cash'), 'extra', 'Retenu sur la caution (dégâts)');
  end if;
  if coalesce((p -> 'balance' ->> 'amount')::numeric, 0) > 0 then
    insert into public.reservation_payments (agency_id, reservation_id, amount, method, kind)
    values (p_agency, p_reservation, (p -> 'balance' ->> 'amount')::numeric, p -> 'balance' ->> 'method', 'balance');
  end if;
  if v_refund > 0 then
    insert into public.reservation_payments (agency_id, reservation_id, amount, method, kind, note)
    values (p_agency, p_reservation, v_refund, p -> 'deposit_refund' ->> 'method', 'deposit_refund', 'Caution rendue');
  end if;
end;
$$;
