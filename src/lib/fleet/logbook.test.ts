import { describe, expect, it } from "vitest";
import { addMonths, buildLogbook, logbookTotals, type LogbookInput } from "./logbook";

const base: LogbookInput = {
  today: "2026-11-29",
  vehicle: { created_at: "2025-01-10T09:00:00Z", first_registration_date: "2024-12-20", insurance_expires_on: "2027-01-15", technical_visit_expires_on: "2026-06-01", insurer: "Wafa" },
  finance: { purchase_date: "2024-12-15", purchase_price: 150000, mode: "credit", down_payment: 30000, monthly_payment: 3000, months: 48, first_payment_on: "2025-01-15", lender: "Banque" },
  oil: [{ id: "o1", date: "2026-03-01", km: 20000, next_km: 30000, items: ["huile"], note: null }],
  maintenance: [{ id: "m1", starts_on: "2026-05-02", expected_end_on: null, ended_on: "2026-05-04", reason: "repair", note: "Freins" }],
  rentals: [
    { id: "r1", start_at: "2026-10-01T09:00:00Z", end_at: "2026-10-05T09:00:00Z", actual_return_at: "2026-10-05T10:00:00Z", contract_number: "C-1", status: "returned", km_out: 25000, km_in: 25800, client: "Karim", total: 1200, damage_fee: null },
    { id: "r2", start_at: "2026-11-01T09:00:00Z", end_at: "2026-11-03T09:00:00Z", actual_return_at: null, contract_number: "C-2", status: "cancelled", km_out: null, km_in: null, client: "Sara", total: 0, damage_fee: null },
  ],
  charges: [
    { id: "c1", date: "2026-01-20", category: "assurance", amount: 4500, note: null },
    { id: "c2", date: "2026-03-01", category: "vidange", amount: 450, note: null },
    { id: "c3", date: "2026-04-10", category: "taxe", amount: 700, note: "Vignette" },
    { id: "c4", date: "2026-05-03", category: "reparation", amount: 900, note: null },
  ],
};

describe("cahier de suivi", () => {
  it("lists everything from the purchase, newest first, coming papers on top", () => {
    const items = buildLogbook(base);
    expect(items[0].kind).toBe("creditEnd"); // 2028-12-15
    expect(items[0].future).toBe(true);
    expect(items[1].kind).toBe("insuranceDue");
    expect(items.at(-1)?.kind).toBe("purchase");
    expect(items.map((i) => i.kind)).toContain("oil");
    expect(items.filter((i) => i.kind === "charge").map((i) => (i.kind === "charge" ? i.category : ""))).toEqual(["reparation", "taxe", "assurance"]); // vidange charge shown with its vidange
  });

  it("puts each event in its groups", () => {
    const items = buildLogbook(base);
    const tax = items.find((i) => i.kind === "charge" && i.category === "taxe")!;
    expect(tax.groups).toEqual(["papers", "money"]);
    expect(items.find((i) => i.kind === "rental")!.groups).toEqual(["rentals"]);
  });

  it("without money (staff): no purchase, no credit, no charges", () => {
    const items = buildLogbook({ ...base, finance: null, charges: null });
    expect(items.some((i) => i.kind === "purchase" || i.kind === "creditEnd" || i.kind === "charge")).toBe(false);
  });

  it("totals: rentals (not cancelled), km driven, vidanges, money", () => {
    expect(logbookTotals(base)).toEqual({ rentals: 1, kmRented: 800, oilChanges: 1, maintenance: 1, revenue: 1200, charges: 6550 });
  });

  it("adds months on the last day of short months", () => {
    expect(addMonths("2025-01-31", 1)).toBe("2025-02-28");
    expect(addMonths("2025-01-15", 47)).toBe("2028-12-15");
  });
});
