-- 1. Corrections: a rental already out (on_rental) can still be corrected
--    (client name, dates, price…), not only a reservation not started yet.
-- 2. Prolongation at another price: price_adjustment (negative = remise) is
--    added to the total; it is set when the extra days have their own price.
-- 3. Admins can delete any contract (the delete policy is admin-only); the
--    activity log keeps a trace of it.

-- 1 -------------------------------------------------------------------------
create or replace function public.save_reservation(p_agency uuid, p_reservation uuid, p jsonb)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_client uuid;
  v_driver2 uuid;
  v_id uuid;
begin
  v_client := public._upsert_client(p_agency, p -> 'driver1');
  if jsonb_typeof(p -> 'driver2') = 'object' then
    v_driver2 := public._upsert_client(p_agency, p -> 'driver2');
  end if;

  if p_reservation is null then
    insert into public.reservations (
      agency_id, contract_number, vehicle_id, client_id, second_driver_id,
      start_at, end_at, delivery, delivery_place, return_place, delivery_fee,
      daily_price, franchise, deposit_taken, deposit_amount,
      km_out, fuel_out, equipment, documents_given, notes
    ) values (
      p_agency, coalesce(p ->> 'contract_number', ''), (p ->> 'vehicle_id')::uuid, v_client, v_driver2,
      (p ->> 'start_at')::timestamptz, (p ->> 'end_at')::timestamptz,
      coalesce((p ->> 'delivery')::boolean, false), nullif(p ->> 'delivery_place', ''), nullif(p ->> 'return_place', ''),
      coalesce((p ->> 'delivery_fee')::numeric, 0),
      (p ->> 'daily_price')::numeric, coalesce((p ->> 'franchise')::numeric, 0),
      coalesce((p ->> 'deposit_taken')::boolean, false), coalesce((p ->> 'deposit_amount')::numeric, 0),
      nullif(p ->> 'km_out', '')::int, nullif(p ->> 'fuel_out', '')::smallint,
      coalesce(array(select jsonb_array_elements_text(p -> 'equipment')), '{}'),
      coalesce(array(select jsonb_array_elements_text(p -> 'documents_given')), '{}'),
      nullif(p ->> 'notes', '')
    )
    returning id into v_id;

    if coalesce((p -> 'advance' ->> 'amount')::numeric, 0) > 0 then
      insert into public.reservation_payments (agency_id, reservation_id, amount, method, kind)
      values (p_agency, v_id, (p -> 'advance' ->> 'amount')::numeric, p -> 'advance' ->> 'method', 'advance');
    end if;
    if coalesce((p ->> 'deposit_taken')::boolean, false) and coalesce((p ->> 'deposit_amount')::numeric, 0) > 0 then
      insert into public.reservation_payments (agency_id, reservation_id, amount, method, kind, note)
      values (p_agency, v_id, (p ->> 'deposit_amount')::numeric, coalesce(p ->> 'deposit_method', 'cash'), 'deposit', 'Caution');
    end if;
  else
    update public.reservations set
      contract_number = coalesce(nullif(p ->> 'contract_number', ''), contract_number),
      vehicle_id = (p ->> 'vehicle_id')::uuid,
      client_id = v_client,
      second_driver_id = v_driver2,
      start_at = (p ->> 'start_at')::timestamptz,
      end_at = (p ->> 'end_at')::timestamptz,
      delivery = coalesce((p ->> 'delivery')::boolean, false),
      delivery_place = nullif(p ->> 'delivery_place', ''),
      return_place = nullif(p ->> 'return_place', ''),
      delivery_fee = coalesce((p ->> 'delivery_fee')::numeric, 0),
      daily_price = (p ->> 'daily_price')::numeric,
      franchise = coalesce((p ->> 'franchise')::numeric, 0),
      deposit_taken = coalesce((p ->> 'deposit_taken')::boolean, false),
      deposit_amount = coalesce((p ->> 'deposit_amount')::numeric, 0),
      km_out = nullif(p ->> 'km_out', '')::int,
      fuel_out = nullif(p ->> 'fuel_out', '')::smallint,
      equipment = coalesce(array(select jsonb_array_elements_text(p -> 'equipment')), '{}'),
      documents_given = coalesce(array(select jsonb_array_elements_text(p -> 'documents_given')), '{}'),
      notes = nullif(p ->> 'notes', '')
    where id = p_reservation and agency_id = p_agency and status in ('reserved', 'on_rental')
    returning id into v_id;
    if v_id is null then
      raise exception 'Seule une réservation pas encore rendue peut être modifiée'
        using errcode = 'P0001', hint = 'reservation_not_editable';
    end if;
  end if;
  return v_id;
end;
$$;

-- 2 -------------------------------------------------------------------------
alter table public.reservations
  add column price_adjustment numeric(12,2) not null default 0
    check (price_adjustment between -10000000 and 10000000);

create or replace view public.reservation_totals
with (security_invoker = true)
as
select
  r.id,
  r.agency_id,
  public.rental_days(r.start_at, r.end_at) as planned_days,
  public.charged_days(r.start_at, r.end_at, r.actual_return_at, r.status, r.billed_days) as days,
  greatest(0, public.charged_days(r.start_at, r.end_at, r.actual_return_at, r.status, r.billed_days)
    * r.daily_price + r.delivery_fee + r.damage_fee + r.late_fee + r.price_adjustment)::numeric(12,2) as total,
  coalesce((select sum(p.amount) from public.reservation_payments p
            where p.reservation_id = r.id and p.kind in ('advance', 'balance', 'extra')), 0)::numeric(12,2) as paid,
  (greatest(0, public.charged_days(r.start_at, r.end_at, r.actual_return_at, r.status, r.billed_days)
    * r.daily_price + r.delivery_fee + r.damage_fee + r.late_fee + r.price_adjustment)
   - coalesce((select sum(p.amount) from public.reservation_payments p
               where p.reservation_id = r.id and p.kind in ('advance', 'balance', 'extra')), 0))::numeric(12,2) as balance,
  r.damage_fee,
  r.late_fee,
  r.price_adjustment
from public.reservations r;

grant select on public.reservation_totals to authenticated;

-- Statistics: the price adjustment goes on the last charged day (like the late fee).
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
           + case when g.i = n.days - 1 then r.late_fee + r.price_adjustment else 0 end as revenue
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

-- 3 -------------------------------------------------------------------------
drop trigger if exists reservation_delete_guard on public.reservations;
drop function if exists public.reservation_delete_guard();
