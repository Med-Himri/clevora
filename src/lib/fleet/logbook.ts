/**
 * Cahier de suivi (carnet d'entretien) of one car, in two lists, newest first:
 *  - Administratif: the papers (assurance, visite technique, vignette, carte grise…)
 *    with « du → au », plus the paper expenses recorded directly in Charges
 *  - Entretien: vidanges, upkeep lines (pneus, chaîne, freins…), immobilisations,
 *    plus the repairs recorded directly in Charges
 * Pure functions: the page loads the rows, these put them in order.
 */

export type PaperLine = {
  key: string;
  kind: string; // assurance | visite | vignette | carte_grise | autre | (from Charges) assurance | visite | taxe
  from: string;
  to: string | null;
  provider: string | null;
  reference: string | null;
  note: string | null;
  amount: number | null;
  /** The logbook line (can be deleted by admins); null for an expense from Charges */
  entryId: string | null;
  state: "current" | "expired" | "past" | "none";
};

export type UpkeepLine = {
  key: string;
  kind: string; // vidange | immobilisation | pneus | courroie | … | (from Charges) reparation
  date: string;
  until: string | null;
  km: number | null;
  provider: string | null;
  /** Vidange items (huile, filtres, courroie…) */
  items: string[];
  reason: string | null;
  note: string | null;
  amount: number | null;
  entryId: string | null;
};

export type LogbookRows = {
  today: string;
  entries: Array<{ id: string; section: string; kind: string; date: string; ends_on: string | null; km: number | null; provider: string | null; reference: string | null; note: string | null; charge_id: string | null }>;
  oil: Array<{ id: string; date: string; km: number; items: string[]; note: string | null }>;
  maintenance: Array<{ id: string; starts_on: string; expected_end_on: string | null; ended_on: string | null; reason: string; note: string | null }>;
  /** Admins only (staff never see money) */
  charges: Array<{ id: string; date: string; category: string; amount: number; note: string | null }> | null;
};

const PAPER_CHARGES = new Set(["assurance", "visite", "taxe"]);
const desc = <T extends { key: string }>(get: (x: T) => string) => (a: T, b: T) => (get(a) < get(b) ? 1 : get(a) > get(b) ? -1 : a.key.localeCompare(b.key));

export function buildPapers(rows: LogbookRows): PaperLine[] {
  const amountOf = new Map((rows.charges ?? []).map((c) => [c.id, c.amount]));
  const linked = new Set(rows.entries.map((e) => e.charge_id).filter(Boolean));
  const lines: PaperLine[] = rows.entries
    .filter((e) => e.section === "admin")
    .map((e) => ({
      key: `e-${e.id}`,
      kind: e.kind,
      from: e.date,
      to: e.ends_on,
      provider: e.provider,
      reference: e.reference,
      note: e.note,
      amount: e.charge_id ? (amountOf.get(e.charge_id) ?? null) : null,
      entryId: e.id,
      state: "none",
    }));
  for (const c of rows.charges ?? []) {
    if (!PAPER_CHARGES.has(c.category) || linked.has(c.id)) continue;
    lines.push({ key: `c-${c.id}`, kind: c.category, from: c.date, to: null, provider: null, reference: null, note: c.note, amount: c.amount, entryId: null, state: "none" });
  }
  lines.sort(desc((x) => x.from));
  // The newest paper of each kind is « en cours » (or « expiré »); the older ones are history
  const seen = new Set<string>();
  for (const l of lines) {
    if (!l.to) continue;
    const kind = l.kind === "taxe" ? "vignette" : l.kind;
    if (seen.has(kind)) l.state = "past";
    else {
      seen.add(kind);
      l.state = l.to >= rows.today ? "current" : "expired";
    }
  }
  return lines;
}

export function buildUpkeep(rows: LogbookRows): UpkeepLine[] {
  const amountOf = new Map((rows.charges ?? []).map((c) => [c.id, c.amount]));
  const linked = new Set(rows.entries.map((e) => e.charge_id).filter(Boolean));
  const lines: UpkeepLine[] = [
    ...rows.oil.map((o) => ({ key: `o-${o.id}`, kind: "vidange", date: o.date, until: null, km: o.km, provider: null, items: o.items, reason: null, note: o.note, amount: null, entryId: null })),
    ...rows.entries
      .filter((e) => e.section === "upkeep")
      .map((e) => ({
        key: `e-${e.id}`,
        kind: e.kind,
        date: e.date,
        until: null,
        km: e.km,
        provider: e.provider,
        items: [],
        reason: null,
        note: e.note,
        amount: e.charge_id ? (amountOf.get(e.charge_id) ?? null) : null,
        entryId: e.id,
      })),
    ...rows.maintenance.map((m) => ({
      key: `m-${m.id}`,
      kind: "immobilisation",
      date: m.starts_on,
      until: m.ended_on ?? m.expected_end_on,
      km: null,
      provider: null,
      items: [],
      reason: m.reason,
      note: m.note,
      amount: null,
      entryId: null,
    })),
    ...(rows.charges ?? [])
      .filter((c) => c.category === "reparation" && !linked.has(c.id))
      .map((c) => ({ key: `c-${c.id}`, kind: "reparation", date: c.date, until: null, km: null, provider: null, items: [], reason: null, note: c.note, amount: c.amount, entryId: null })),
  ];
  return lines.sort(desc((x) => x.date));
}
