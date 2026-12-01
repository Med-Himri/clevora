"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { fail, ok, zodFieldErrors, type ActionResult } from "@/lib/action-result";
import { dbErrorKey, requireActionContext } from "@/lib/auth/action";
import { chargeCategoryFor, logbookEntrySchema, type LogbookEntryInput } from "./schema";

function refresh(vehicleId: string) {
  revalidatePath("/[locale]/fleet/[id]/logbook", "page");
  revalidatePath("/[locale]/fleet/[id]", "page");
  revalidatePath("/[locale]/insurance", "page");
  revalidatePath("/[locale]/charges", "page");
  void vehicleId;
}

/**
 * Add a paper or an upkeep line. Everyone in the agency can; the amount (which
 * becomes an expense in Charges) is taken from admins only — staff never handle money.
 */
export async function addLogbookEntryAction(input: LogbookEntryInput): Promise<ActionResult<{ id: string }>> {
  const parsed = logbookEntrySchema.safeParse(input);
  if (!parsed.success) return fail("invalidForm", zodFieldErrors(parsed.error.issues));
  const guard = await requireActionContext();
  if (!guard.ok) return guard;
  const { supabase, agency } = guard.ctx;
  const { amount, ...line } = parsed.data;

  let chargeId: string | null = null;
  if (amount && amount > 0 && agency.role === "admin") {
    const { data: charge, error } = await supabase
      .from("charges")
      .insert({
        agency_id: agency.id,
        vehicle_id: line.vehicle_id,
        date: line.date,
        category: chargeCategoryFor(line.section, line.kind),
        amount,
        note: [line.provider, line.reference, line.note].filter(Boolean).join(" · ") || null,
      })
      .select("id")
      .single();
    if (error || !charge) return fail(dbErrorKey(error));
    chargeId = charge.id;
  }

  const { data, error } = await supabase
    .from("vehicle_logbook")
    .insert({ ...line, agency_id: agency.id, charge_id: chargeId })
    .select("id")
    .single();
  if (error || !data) {
    if (chargeId) await supabase.from("charges").delete().eq("id", chargeId);
    return fail(dbErrorKey(error));
  }
  refresh(line.vehicle_id);
  return ok({ id: data.id });
}

/** Delete a line (admins), and the expense it created. */
export async function deleteLogbookEntryAction(id: string): Promise<ActionResult> {
  if (!z.uuid().safeParse(id).success) return fail("notFound");
  const guard = await requireActionContext({ roles: ["admin"] });
  if (!guard.ok) return guard;
  const { supabase, agency } = guard.ctx;
  const { data, error } = await supabase.from("vehicle_logbook").delete().eq("id", id).eq("agency_id", agency.id).select("vehicle_id, charge_id");
  if (error) return fail(dbErrorKey(error));
  const row = data?.[0];
  if (!row) return fail("notFound");
  if (row.charge_id) await supabase.from("charges").delete().eq("id", row.charge_id).eq("agency_id", agency.id);
  refresh(row.vehicle_id);
  return ok();
}
