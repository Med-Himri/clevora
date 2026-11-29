/**
 * Cahier de suivi: everything that happened to one car, from its purchase to
 * today (and the papers coming due), as one list of dated events, newest first.
 * Pure function: the page loads the rows, this puts them in order.
 */

export type LogbookGroup = "rentals" | "upkeep" | "papers" | "money";

export type LogbookEvent =
  | { kind: "purchase"; date: string; price: number; mode: string; downPayment: number | null; monthly: number | null; months: number | null; lender: string | null }
  | { kind: "creditEnd"; date: string; done: boolean }
  | { kind: "registration"; date: string }
  | { kind: "added"; date: string }
  | { kind: "oil"; date: string; km: number; nextKm: number | null; items: string[]; note: string | null }
  | { kind: "maintenance"; date: string; until: string | null; reason: string; note: string | null; open: boolean }
  | { kind: "rental"; date: string; until: string; contract: string; client: string | null; status: string; kmOut: number | null; kmIn: number | null; total: number | null; damageFee: number | null; reservationId: string }
  | { kind: "charge"; date: string; category: string; amount: number; note: string | null }
  | { kind: "insuranceDue"; date: string; insurer: string | null }
  | { kind: "visitDue"; date: string };

export type LogbookItem = LogbookEvent & { key: string; groups: LogbookGroup[]; future: boolean };

export type LogbookInput = {
  today: string;
  vehicle: {
    created_at: string;
    first_registration_date: string | null;
    insurance_expires_on: string | null;
    technical_visit_expires_on: string | null;
    insurer: string | null;
  };
  finance?: { purchase_date: string; purchase_price: number; mode: string; down_payment: number | null; monthly_payment: number | null; months: number | null; first_payment_on: string | null; lender: string | null } | null;
  oil: Array<{ id: string; date: string; km: number; next_km: number | null; items: string[]; note: string | null }>;
  maintenance: Array<{ id: string; starts_on: string; expected_end_on: string | null; ended_on: string | null; reason: string; note: string | null }>;
  rentals: Array<{ id: string; start_at: string; end_at: string; actual_return_at: string | null; contract_number: string; status: string; km_out: number | null; km_in: number | null; client: string | null; total: number | null; damage_fee: number | null }>;
  /** Admins only (staff never see money). */
  charges?: Array<{ id: string; date: string; category: string; amount: number; note: string | null }> | null;
};

const PAPER_CATEGORIES = new Set(["assurance", "visite", "taxe"]);

/** Adds n months to a yyyy-mm-dd day. */
export function addMonths(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(d, last));
  return date.toISOString().slice(0, 10);
}

export function buildLogbook(input: LogbookInput): LogbookItem[] {
  const out: LogbookItem[] = [];
  const day = (v: string) => v.slice(0, 10);
  const push = (e: LogbookEvent, key: string, groups: LogbookGroup[]) => out.push({ ...e, key, groups, future: day(e.date) > input.today });
  const v = input.vehicle;

  if (input.finance) {
    const f = input.finance;
    push({ kind: "purchase", date: f.purchase_date, price: f.purchase_price, mode: f.mode, downPayment: f.down_payment, monthly: f.monthly_payment, months: f.months, lender: f.lender }, "purchase", ["money"]);
    if (f.mode === "credit" && f.first_payment_on && f.months) {
      const end = addMonths(f.first_payment_on, f.months - 1);
      push({ kind: "creditEnd", date: end, done: end <= input.today }, "credit-end", ["money"]);
    }
  }
  if (v.first_registration_date) push({ kind: "registration", date: v.first_registration_date }, "registration", ["papers"]);
  push({ kind: "added", date: day(v.created_at) }, "added", []);

  for (const o of input.oil) push({ kind: "oil", date: o.date, km: o.km, nextKm: o.next_km, items: o.items, note: o.note }, `oil-${o.id}`, ["upkeep"]);
  for (const m of input.maintenance)
    push({ kind: "maintenance", date: m.starts_on, until: m.ended_on ?? m.expected_end_on, reason: m.reason, note: m.note, open: m.ended_on === null }, `mt-${m.id}`, ["upkeep"]);
  for (const r of input.rentals)
    push(
      { kind: "rental", date: r.start_at, until: r.actual_return_at ?? r.end_at, contract: r.contract_number, client: r.client, status: r.status, kmOut: r.km_out, kmIn: r.km_in, total: r.total, damageFee: r.damage_fee, reservationId: r.id },
      `rent-${r.id}`,
      ["rentals"],
    );
  for (const c of input.charges ?? []) {
    // Vidange charges are already shown with their vidange
    if (c.category === "vidange") continue;
    push({ kind: "charge", date: c.date, category: c.category, amount: c.amount, note: c.note }, `ch-${c.id}`, PAPER_CATEGORIES.has(c.category) ? ["papers", "money"] : ["upkeep", "money"]);
  }
  if (v.insurance_expires_on) push({ kind: "insuranceDue", date: v.insurance_expires_on, insurer: v.insurer }, "insurance-due", ["papers"]);
  if (v.technical_visit_expires_on) push({ kind: "visitDue", date: v.technical_visit_expires_on }, "visit-due", ["papers"]);

  // Newest first (by full date-time when there is one), coming dates on top
  return out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.key.localeCompare(b.key)));
}

/** The totals shown above the list. */
export function logbookTotals(input: LogbookInput) {
  const rentals = input.rentals.filter((r) => r.status !== "cancelled");
  const kms = rentals.map((r) => (r.km_in !== null && r.km_out !== null && r.km_in >= r.km_out ? r.km_in - r.km_out : 0));
  return {
    rentals: rentals.length,
    kmRented: kms.reduce((s, k) => s + k, 0),
    oilChanges: input.oil.length,
    maintenance: input.maintenance.length,
    revenue: rentals.reduce((s, r) => s + (r.total ?? 0), 0),
    charges: (input.charges ?? []).reduce((s, c) => s + c.amount, 0),
  };
}
