import "server-only";
import { z } from "zod";

/**
 * Read a "Tableau d'amortissement" photo (bank / Wafasalaf…) and pull out the
 * credit: usual monthly payment, number of months, first due date, lender.
 * The admin always checks the numbers before saving. Groq vision (GROQ_API_KEY);
 * AI_PROVIDER=mock (tests, never on Vercel production) returns a fixed answer.
 */
export type ScheduleFields = {
  monthly_payment: number | null;
  months: number | null;
  first_payment_on: string | null;
  lender: string | null;
  financed: number | null;
};
export type ScheduleResult = { ok: true; fields: ScheduleFields } | { ok: false; error: "busy" | "unavailable" | "notConfigured" | "unreadable" };

export const SCHEDULE_PROMPT = [
  "Cette photo est un tableau d'amortissement d'un crédit voiture au Maroc (banque, Wafasalaf, Eqdom, Sofac…).",
  "Donne : monthly_payment = la mensualité habituelle (celle qui revient le plus souvent, en MAD, nombre sans espace ni virgule de milliers),",
  "months = le nombre total d'échéances (le dernier numéro de ligne), first_payment_on = la date de la 1re échéance au format AAAA-MM-JJ (les dates du tableau sont JJ/MM/AAAA),",
  "lender = le nom de l'organisme de crédit s'il est visible (sinon null), financed = le montant financé = capital restant dû de la 1re ligne + capital remboursé de la 1re ligne (sinon null).",
  'Réponds seulement en JSON : {"monthly_payment":6213,"months":36,"first_payment_on":"2025-06-10","lender":"Wafasalaf","financed":180000}. Si ce n\'est pas un tableau d\'amortissement : {"error":"unreadable"}.',
].join("\n");

const num = (max: number) =>
  z
    .union([z.number(), z.string()])
    .transform((v) => (typeof v === "number" ? v : Number(v.replace(/[\s ]/g, "").replace(/,(?=\d{3}(\D|$))/g, "").replace(",", "."))))
    .pipe(z.number().positive().max(max))
    .nullable()
    .catch(null);

const answer = z.object({
  monthly_payment: num(10_000_000),
  months: num(120).transform((v) => (v === null ? null : Number.isInteger(v) ? v : null)).catch(null),
  first_payment_on: z.iso.date().nullable().catch(null),
  lender: z.string().trim().max(120).transform((s) => s || null).nullable().catch(null),
  financed: num(100_000_000),
});

/** Pull the first {...} JSON object out of a model answer and validate it. */
export function parseSchedule(text: string): ScheduleFields | null {
  const clean = text.replace(/<think>[\s\S]*?<\/think>/g, "");
  const start = clean.indexOf("{");
  const end = clean.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(clean.slice(start, end + 1));
  } catch {
    return null;
  }
  if (raw && typeof raw === "object" && "error" in raw) return null;
  const parsed = answer.safeParse(raw);
  if (!parsed.success) return null;
  const f = parsed.data;
  return f.monthly_payment || f.months || f.first_payment_on ? f : null;
}

export async function readSchedule(image: Uint8Array, mime: string): Promise<ScheduleResult> {
  if (process.env.AI_PROVIDER === "mock" && process.env.VERCEL_ENV !== "production") {
    return { ok: true, fields: { monthly_payment: 6213, months: 36, first_payment_on: "2025-06-10", lender: "Wafasalaf", financed: 180000 } };
  }
  const key = process.env.GROQ_API_KEY;
  if (!key) return { ok: false, error: "notConfigured" };
  const model = process.env.VISION_MODEL || "qwen/qwen3.8-27b";
  let res: Response;
  try {
    res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        temperature: 0,
        max_completion_tokens: 400,
        ...(model.startsWith("qwen/") ? { reasoning_format: "hidden" } : {}),
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: SCHEDULE_PROMPT },
              { type: "image_url", image_url: { url: `data:${mime};base64,${Buffer.from(image).toString("base64")}` } },
            ],
          },
        ],
      }),
      signal: AbortSignal.timeout(45_000),
    });
  } catch {
    return { ok: false, error: "unavailable" };
  }
  if (res.status === 429) return { ok: false, error: "busy" };
  if (!res.ok) return { ok: false, error: "unavailable" };
  const data = (await res.json().catch(() => null)) as { choices?: Array<{ message?: { content?: string } }> } | null;
  const fields = parseSchedule(data?.choices?.[0]?.message?.content ?? "");
  return fields ? { ok: true, fields } : { ok: false, error: "unreadable" };
}
