import { describe, expect, it } from "vitest";
import { buildPapers, buildUpkeep, type LogbookRows } from "./logbook";

const rows: LogbookRows = {
  today: "2026-12-01",
  entries: [
    { id: "a1", section: "admin", kind: "assurance", date: "2026-03-01", ends_on: "2027-02-28", km: null, provider: "Wafa", reference: "P-1", note: null, charge_id: "c1" },
    { id: "a0", section: "admin", kind: "assurance", date: "2025-03-01", ends_on: "2026-02-28", km: null, provider: "Wafa", reference: "P-0", note: null, charge_id: null },
    { id: "v1", section: "admin", kind: "visite", date: "2025-06-01", ends_on: "2026-05-31", km: null, provider: null, reference: null, note: null, charge_id: null },
    { id: "u1", section: "upkeep", kind: "pneus", date: "2026-09-10", ends_on: null, km: 52000, provider: "Pneu Plus", reference: null, note: "4 pneus Michelin", charge_id: "c2" },
  ],
  oil: [{ id: "o1", date: "2026-10-01", km: 55000, items: ["huile", "courroie"], note: null }],
  maintenance: [{ id: "m1", starts_on: "2026-05-02", expected_end_on: null, ended_on: "2026-05-04", reason: "panne", note: null }],
  charges: [
    { id: "c1", date: "2026-03-01", category: "assurance", amount: 4500, note: null },
    { id: "c2", date: "2026-09-10", category: "reparation", amount: 2400, note: null },
    { id: "c3", date: "2026-01-15", category: "taxe", amount: 700, note: "Vignette" },
    { id: "c4", date: "2026-07-01", category: "reparation", amount: 900, note: "Freins" },
    { id: "c5", date: "2026-07-02", category: "carburant", amount: 300, note: null },
  ],
};

describe("cahier de suivi", () => {
  it("Administratif: papers du → au, newest first, current / expired / history", () => {
    const p = buildPapers(rows);
    expect(p.map((x) => x.key)).toEqual(["e-a1", "c-c3", "e-v1", "e-a0"]);
    expect(p[0]).toMatchObject({ kind: "assurance", from: "2026-03-01", to: "2027-02-28", amount: 4500, state: "current" });
    expect(p[1]).toMatchObject({ kind: "taxe", amount: 700, entryId: null }); // vignette paid in Charges
    expect(p[2]).toMatchObject({ kind: "visite", state: "expired" });
    expect(p[3]).toMatchObject({ state: "past" });
  });

  it("Entretien: vidanges, upkeep, immobilisations and repairs, newest first; no fuel; no double expense", () => {
    const u = buildUpkeep(rows);
    expect(u.map((x) => x.kind)).toEqual(["vidange", "pneus", "reparation", "immobilisation"]);
    expect(u[0]).toMatchObject({ km: 55000, items: ["huile", "courroie"] });
    expect(u[1]).toMatchObject({ amount: 2400, provider: "Pneu Plus" });
    expect(u[3]).toMatchObject({ until: "2026-05-04", reason: "panne" });
  });

  it("staff: no money at all", () => {
    const staff = { ...rows, charges: null };
    expect(buildPapers(staff).every((x) => x.amount === null)).toBe(true);
    expect(buildUpkeep(staff).some((x) => x.kind === "reparation")).toBe(false);
  });
});
