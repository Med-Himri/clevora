import { z } from "zod";
import { GPS_PROVIDERS } from "@/lib/gps/providers";
import { normalizeGpsUrl } from "@/lib/gps/url";

/** Paramètres → GPS → Connexion API. The key is optional: empty keeps the saved one. */
export const gpsApiSchema = z.object({
  provider: z.enum(GPS_PROVIDERS, { error: "required" }),
  api_url: z
    .string()
    .max(300, "tooLong")
    .transform((v) => normalizeGpsUrl(v))
    .refine((v) => v !== null && v !== "invalid", "gpsUrl")
    .transform((v) => v as string),
  username: z
    .string()
    .trim()
    .max(120, "tooLong")
    .default("")
    .transform((v) => v || null),
  key: z.string().trim().max(500, "tooLong").default(""),
});
export type GpsApiInput = z.input<typeof gpsApiSchema>;
