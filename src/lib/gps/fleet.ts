import "server-only";
import type { ServerSupabase } from "@/lib/supabase/server";
import { matchUnits } from "./providers";
import { loadGpsUnits, type GpsError } from "./server";

export type CarPosition = {
  carId: string;
  plate: string;
  brand_model: string;
  lat: number | null;
  lng: number | null;
  speedKmh: number | null;
  at: string | null;
  online: boolean | null;
  /** On rental now: who has it (and until when) */
  client: string | null;
  until: string | null;
  reservationId: string | null;
};

export type FleetPositions = { ok: true; cars: CarPosition[]; unmatched: number; at: string } | { ok: false; error: GpsError };

/**
 * Where each car of the agency is: the GPS boxes matched to the cars, with the
 * client who has it when it is on rental. `supabase` is the user's own client
 * (RLS), so only this agency's cars are ever listed.
 */
export async function fleetPositions(supabase: ServerSupabase, agencyId: string): Promise<FleetPositions> {
  const [result, { data: cars }, { data: out }] = await Promise.all([
    loadGpsUnits(agencyId),
    supabase.from("vehicles").select("id, plate, brand_model, gps_device_id").eq("agency_id", agencyId).eq("status", "active").order("brand_model"),
    supabase
      .from("reservations")
      .select("id, vehicle_id, end_at, client:clients!reservations_agency_id_client_id_fkey(full_name)")
      .eq("agency_id", agencyId)
      .eq("status", "on_rental"),
  ]);
  if (!result.ok) return result;
  const list = cars ?? [];
  const matches = matchUnits(list, result.units);
  const rental = new Map((out ?? []).map((r) => [r.vehicle_id, r]));
  const positions: CarPosition[] = list.flatMap((c) => {
    const u = matches.get(c.id);
    if (!u) return [];
    const r = rental.get(c.id);
    return [
      {
        carId: c.id,
        plate: c.plate,
        brand_model: c.brand_model,
        lat: u.lat,
        lng: u.lng,
        speedKmh: u.speedKmh,
        at: u.at,
        online: u.online,
        client: r?.client?.full_name ?? null,
        until: r?.end_at ?? null,
        reservationId: r?.id ?? null,
      },
    ];
  });
  return { ok: true, cars: positions, unmatched: result.units.length - matches.size, at: result.at };
}
