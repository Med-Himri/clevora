"use server";

import { revalidatePath } from "next/cache";
import { fail, ok, zodFieldErrors, type ActionResult } from "@/lib/action-result";
import { dbErrorKey, requireActionContext } from "@/lib/auth/action";
import { forgetGpsCache, loadGpsUnits, type GpsError } from "@/lib/gps/server";
import { matchUnits } from "@/lib/gps/providers";
import { gpsApiSchema, type GpsApiInput } from "./schema";

function refresh() {
  revalidatePath("/[locale]/gps", "page");
  revalidatePath("/[locale]/settings", "page");
}

/** Save the GPS API connection (admins). The key goes to the vault and is never sent back. */
export async function saveGpsApiAction(input: GpsApiInput): Promise<ActionResult> {
  const parsed = gpsApiSchema.safeParse(input);
  if (!parsed.success) return fail("invalidForm", zodFieldErrors(parsed.error.issues));
  const guard = await requireActionContext({ roles: ["admin"] });
  if (!guard.ok) return guard;
  const { supabase, agency } = guard.ctx;
  const { key, ...values } = parsed.data;
  const { data: existing } = await supabase.from("gps_integrations").select("agency_id, secret_id").eq("agency_id", agency.id).maybeSingle();
  // A first connection needs its key
  if (!key && !existing?.secret_id) return fail("invalidForm", { key: "required" });
  const { error } = existing
    ? await supabase.from("gps_integrations").update(values).eq("agency_id", agency.id)
    : await supabase.from("gps_integrations").insert({ ...values, agency_id: agency.id });
  if (error) return fail(dbErrorKey(error));
  if (key) {
    const { error: keyError } = await supabase.rpc("gps_set_secret", { p_agency: agency.id, p_secret: key });
    if (keyError) return fail(dbErrorKey(keyError));
  }
  forgetGpsCache(agency.id);
  refresh();
  return ok();
}

/** Remove the connection and its key (admins). */
export async function removeGpsApiAction(): Promise<ActionResult> {
  const guard = await requireActionContext({ roles: ["admin"] });
  if (!guard.ok) return guard;
  const { supabase, agency } = guard.ctx;
  const { error } = await supabase.from("gps_integrations").delete().eq("agency_id", agency.id);
  if (error) return fail(dbErrorKey(error));
  forgetGpsCache(agency.id);
  refresh();
  return ok();
}

export type GpsTestResult = { ok: true; boxes: number; matched: number; withPosition: number; unmatched: string[] } | { ok: false; error: GpsError };

/** « Tester la connexion »: ask the GPS platform now and say what was found. */
export async function testGpsApiAction(): Promise<ActionResult<GpsTestResult>> {
  const guard = await requireActionContext({ roles: ["admin"], write: false });
  if (!guard.ok) return guard;
  const { supabase, agency } = guard.ctx;
  const result = await loadGpsUnits(agency.id, { fresh: true });
  refresh();
  if (!result.ok) return ok({ ok: false, error: result.error });
  const { data: cars } = await supabase.from("vehicles").select("id, plate, gps_device_id").eq("agency_id", agency.id).eq("status", "active");
  const matches = matchUnits(cars ?? [], result.units);
  const matchedIds = new Set([...matches.values()].map((u) => u.id));
  return ok({
    ok: true,
    boxes: result.units.length,
    matched: matches.size,
    withPosition: result.units.filter((u) => u.lat !== null).length,
    unmatched: result.units.filter((u) => !matchedIds.has(u.id)).map((u) => u.name).slice(0, 20),
  });
}
