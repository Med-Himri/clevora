"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { fail, ok, zodFieldErrors, type ActionResult } from "@/lib/action-result";
import { dbErrorKey, requireActionContext } from "@/lib/auth/action";
import { blacklistSchema, normalizeIdNumber, type BlacklistInput, type BlacklistReason } from "./schema";

function refresh() {
  revalidatePath("/[locale]/blacklist", "page");
  revalidatePath("/[locale]/clients/[id]", "page");
}

/** Add someone to the liste noire (anyone in the agency: the problem is often seen at the desk). */
export async function addToBlacklistAction(input: BlacklistInput): Promise<ActionResult<{ id: string }>> {
  const parsed = blacklistSchema.safeParse(input);
  if (!parsed.success) return fail("invalidForm", zodFieldErrors(parsed.error.issues));
  const guard = await requireActionContext();
  if (!guard.ok) return guard;
  const { supabase, agency } = guard.ctx;
  const { data, error } = await supabase
    .from("blacklist")
    .insert({ ...parsed.data, agency_id: agency.id })
    .select("id")
    .single();
  if (error?.code === "23505") return fail("alreadyBlacklisted");
  if (error || !data) return fail(dbErrorKey(error));
  refresh();
  return ok({ id: data.id });
}

/** Take someone off the list (admins only; RLS refuses it for staff too). */
export async function removeFromBlacklistAction(id: string): Promise<ActionResult<null>> {
  if (!z.uuid().safeParse(id).success) return fail("notFound");
  const guard = await requireActionContext({ roles: ["admin"] });
  if (!guard.ok) return guard;
  const { supabase, agency } = guard.ctx;
  const { data, error } = await supabase.from("blacklist").delete().eq("id", id).eq("agency_id", agency.id).select("id");
  if (error) return fail(dbErrorKey(error));
  if (!data?.length) return fail("notFound");
  refresh();
  return ok(null);
}

export type BlacklistHit = {
  full_name: string;
  reason: BlacklistReason;
  details: string | null;
  incident_on: string | null;
  created_at: string;
};

/** Reservations: is this CIN / passport on the list? Called as soon as the number is typed or scanned. */
export async function checkBlacklistAction(idNumber: string): Promise<ActionResult<BlacklistHit | null>> {
  const norm = normalizeIdNumber(String(idNumber ?? ""));
  if (norm.length < 3 || norm.length > 40) return ok(null);
  const guard = await requireActionContext({ write: false });
  if (!guard.ok) return guard;
  const { supabase, agency } = guard.ctx;
  const { data } = await supabase
    .from("blacklist")
    .select("full_name, reason, details, incident_on, created_at")
    .eq("agency_id", agency.id)
    .eq("id_number_norm", norm)
    .maybeSingle();
  return ok(data ? { ...data, reason: data.reason as BlacklistReason } : null);
}
