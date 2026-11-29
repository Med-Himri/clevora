import { z } from "zod";

/** Why someone is on the liste noire. */
export const BLACKLIST_REASONS = ["accident", "damage", "unpaid", "theft", "behavior", "other"] as const;
export type BlacklistReason = (typeof BLACKLIST_REASONS)[number];

/** CIN / passport written the same way the database compares them: uppercase, no spaces, dashes or dots. */
export function normalizeIdNumber(value: string): string {
  return value.toUpperCase().replace(/[\s\-.]/g, "");
}

export const blacklistSchema = z
  .object({
    id_type: z.enum(["cin", "passport"], { error: "required" }),
    id_number: z.string().trim().min(2, { error: "idNumberMin" }).max(40, { error: "tooLong" }),
    full_name: z.string().trim().min(1, { error: "required" }).max(160, { error: "nameMax" }),
    phone: z.string().trim().max(40, { error: "tooLong" }).default(""),
    reason: z.enum(BLACKLIST_REASONS, { error: "required" }),
    incident_on: z.union([z.literal(""), z.iso.date({ error: "date" })]).default(""),
    details: z.string().trim().max(1000, { error: "tooLong" }).default(""),
    client_id: z.union([z.literal(""), z.uuid()]).default(""),
  })
  .transform((v) => ({
    ...v,
    phone: v.phone || null,
    incident_on: v.incident_on || null,
    details: v.details || null,
    client_id: v.client_id || null,
  }));
export type BlacklistInput = z.input<typeof blacklistSchema>;
