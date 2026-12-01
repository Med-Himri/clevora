import { z } from "zod";

export const ADMIN_KINDS = ["assurance", "visite", "vignette", "carte_grise", "autre"] as const;
export const UPKEEP_KINDS = ["pneus", "courroie", "freins", "batterie", "embrayage", "amortisseurs", "carrosserie", "reparation", "autre"] as const;
export type AdminKind = (typeof ADMIN_KINDS)[number];
export type UpkeepKind = (typeof UPKEEP_KINDS)[number];

/** The expense a line creates in Charges (when an amount is given, admins only). */
export const CHARGE_CATEGORY: Record<string, string> = {
  "admin:assurance": "assurance",
  "admin:visite": "visite",
  "admin:vignette": "taxe",
  "admin:carte_grise": "taxe",
  "admin:autre": "autre",
};
export const chargeCategoryFor = (section: "admin" | "upkeep", kind: string) => (section === "upkeep" ? "reparation" : (CHARGE_CATEGORY[`admin:${kind}`] ?? "autre"));

const optionalDate = z.union([z.literal(""), z.iso.date({ error: "date" })]).transform((v) => v || null);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, { error: "tooLong" })
    .default("")
    .transform((v) => v || null);

/** One line of the cahier de suivi: a paper (du → au) or an upkeep job (date, km). */
export const logbookEntrySchema = z
  .object({
    vehicle_id: z.uuid(),
    section: z.enum(["admin", "upkeep"]),
    kind: z.string().min(1, { error: "required" }),
    date: z.iso.date({ error: "date" }),
    ends_on: optionalDate,
    km: z
      .union([z.literal(""), z.coerce.number({ error: "number" }).int({ error: "number" }).min(0, { error: "number" }).max(5_000_000, { error: "number" })])
      .default("")
      .transform((v) => (v === "" ? null : v)),
    provider: optionalText(120),
    reference: optionalText(80),
    note: optionalText(500),
    amount: z.number({ error: "number" }).min(0, { error: "number" }).max(10_000_000, { error: "number" }).nullable().default(null),
  })
  .refine((v) => (v.section === "admin" ? (ADMIN_KINDS as readonly string[]).includes(v.kind) : (UPKEEP_KINDS as readonly string[]).includes(v.kind)), {
    error: "required",
    path: ["kind"],
  })
  .refine((v) => v.ends_on === null || v.ends_on >= v.date, { error: "endBeforeStart", path: ["ends_on"] })
  .transform((v) => ({ ...v, ends_on: v.section === "admin" ? v.ends_on : null, km: v.section === "upkeep" ? v.km : null }));
export type LogbookEntryInput = z.input<typeof logbookEntrySchema>;
