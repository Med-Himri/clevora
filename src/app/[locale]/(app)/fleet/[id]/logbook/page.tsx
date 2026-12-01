import type * as React from "react";
import { ArrowLeftIcon, BadgeCheckIcon, BookOpenTextIcon, DropletIcon, FileBadgeIcon, GaugeIcon, ShieldCheckIcon, StickerIcon, WrenchIcon, type LucideIcon } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ExcelExport } from "@/components/app/excel-export";
import { Arrow, Ltr } from "@/components/app/ltr";
import { PageHeader } from "@/components/app/page-header";
import { ResponsiveList, type Column } from "@/components/app/responsive-list";
import { SegmentTabs } from "@/components/app/segment-tabs";
import { StatusPill, type StatusTone } from "@/components/app/status-pill";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { requireAgency } from "@/lib/auth/session";
import { buildPapers, buildUpkeep, type PaperLine, type UpkeepLine } from "@/lib/fleet/logbook";
import { dayKey, daysBetween, formatDate, formatMoney } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";
import { LogbookDelete } from "./components/logbook-delete";
import { LogbookEntrySheet } from "./components/logbook-entry-sheet";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("logbook");
  return { title: t("title") };
}

const nf = (n: number) => `${n.toLocaleString("fr-FR").replace(/\s/g, " ")} km`;

/**
 * Cahier de suivi (carnet d'entretien) of one car, like the paper booklet:
 * the car's identity, then two tabs — Administratif (papers « du → au ») and
 * Entretien (vidanges, pneus, chaîne, freins, réparations…). Staff see no money.
 */
export default async function LogbookPage({ params, searchParams }: PageProps<"/[locale]/fleet/[id]/logbook">) {
  const { id } = await params;
  const sp = await searchParams;
  const tab = sp.tab === "upkeep" ? "upkeep" : "admin";
  const { agency } = await requireAgency();
  const isAdmin = agency.role === "admin";
  const t = await getTranslations("logbook");
  const tf = await getTranslations("fleet");
  const to = await getTranslations("oil");
  const supabase = await createClient();

  const { data: v } = await supabase
    .from("vehicles")
    .select("id, brand_model, plate, first_registration_date, fuel, gearbox, current_km, insurance_expires_on, technical_visit_expires_on, insurer, oil_last_km, oil_last_date, oil_next_km")
    .eq("agency_id", agency.id)
    .eq("id", id)
    .maybeSingle();
  if (!v) notFound();

  const [{ data: entries }, { data: oil }, { data: maintenance }, charges] = await Promise.all([
    supabase.from("vehicle_logbook").select("id, section, kind, date, ends_on, km, provider, reference, note, charge_id").eq("agency_id", agency.id).eq("vehicle_id", id),
    supabase.from("oil_changes").select("id, date, km, items, note").eq("agency_id", agency.id).eq("vehicle_id", id),
    supabase.from("maintenance_periods").select("id, starts_on, expected_end_on, ended_on, reason, note").eq("agency_id", agency.id).eq("vehicle_id", id),
    isAdmin
      ? supabase
          .from("charges")
          .select("id, date, category, amount, note")
          .eq("agency_id", agency.id)
          .eq("vehicle_id", id)
          .in("category", ["assurance", "visite", "taxe", "reparation"])
          .then((r) => (r.data ?? []).map((c) => ({ ...c, amount: Number(c.amount) })))
      : Promise.resolve(null),
  ]);
  const today = dayKey(new Date());
  const rows = { today, entries: entries ?? [], oil: oil ?? [], maintenance: maintenance ?? [], charges };
  const papers = buildPapers(rows);
  const upkeep = buildUpkeep(rows);

  const paperLabel = (k: string) => t(`papers.${k}` as "papers.assurance");
  const upkeepLabel = (k: string) => t(`upkeep.${k}` as "upkeep.pneus");
  const money = (n: number | null) => (n === null ? null : <Ltr className="font-semibold tabular-nums">{formatMoney(n)}</Ltr>);

  // ---- The papers in force (from the car itself, kept in sync by the logbook) ----
  const due = (d: string | null): { tone: StatusTone; label: string } => {
    if (!d) return { tone: "neutral", label: t("unknown") };
    const left = daysBetween(today, d);
    if (left < 0) return { tone: "danger", label: t("expired") };
    if (left <= agency.alerts.days) return { tone: "warning", label: t("inDays", { days: left }) };
    return { tone: "success", label: t("inDays", { days: left }) };
  };
  const vignette = papers.find((p) => p.kind === "vignette" || p.kind === "taxe");
  const current: Array<{ key: string; icon: LucideIcon; label: string; date: string | null; sub: string | null; state: { tone: StatusTone; label: string } }> = [
    { key: "assurance", icon: ShieldCheckIcon, label: paperLabel("assurance"), date: v.insurance_expires_on, sub: v.insurer, state: due(v.insurance_expires_on) },
    { key: "visite", icon: BadgeCheckIcon, label: paperLabel("visite"), date: v.technical_visit_expires_on, sub: null, state: due(v.technical_visit_expires_on) },
    {
      key: "vignette",
      icon: StickerIcon,
      label: paperLabel("vignette"),
      date: vignette?.to ?? null,
      sub: vignette && !vignette.to ? t("paidOn", { date: formatDate(vignette.from) }) : null,
      state: vignette?.to ? due(vignette.to) : vignette ? { tone: "success", label: t("paid") } : { tone: "neutral", label: t("unknown") },
    },
  ];

  const stateOf = (p: PaperLine) =>
    p.state === "current" ? (
      <StatusPill tone="success" label={t("state.current")} />
    ) : p.state === "expired" ? (
      <StatusPill tone="danger" label={t("state.expired")} />
    ) : p.state === "past" ? (
      <StatusPill tone="neutral" label={t("state.past")} />
    ) : (
      <span className="text-muted-foreground">—</span>
    );

  const paperColumns: Column<PaperLine>[] = [
    {
      key: "paper",
      header: t("paper"),
      priority: "primary",
      cell: (p) => (
        <span className="flex flex-col leading-tight">
          <span className="font-semibold">{paperLabel(p.kind)}</span>
          {p.provider || p.reference ? (
            <span className="text-xs font-normal text-muted-foreground">
              {[p.provider, p.reference].filter(Boolean).join(" · ")}
            </span>
          ) : null}
          {p.note ? <span className="text-xs font-normal text-muted-foreground" dir="auto">{p.note}</span> : null}
        </span>
      ),
    },
    {
      key: "period",
      header: t("period"),
      priority: "high",
      phone: "column",
      nowrap: true,
      cell: (p) =>
        p.to ? (
          <span className="flex flex-col leading-tight">
            <Ltr>{formatDate(p.from)}</Ltr>
            <span className="text-muted-foreground">
              <Arrow />
              <Ltr>{formatDate(p.to)}</Ltr>
            </span>
          </span>
        ) : (
          <span className="flex flex-col leading-tight">
            <Ltr>{formatDate(p.from)}</Ltr>
            <span className="text-xs text-muted-foreground">{t("paidOnShort")}</span>
          </span>
        ),
    },
    { key: "state", header: t("stateTitle"), priority: "high", phone: "column", hideLabelInCard: true, cell: stateOf },
    ...(isAdmin ? [{ key: "amount", header: t("amount"), priority: "low" as const, align: "end" as const, cell: (p: PaperLine) => money(p.amount) ?? <span className="text-muted-foreground">—</span>, phoneCell: (p: PaperLine) => money(p.amount) }] : []),
  ];

  const upkeepTitle = (u: UpkeepLine) => {
    if (u.kind === "immobilisation") return `${upkeepLabel("immobilisation")} · ${tf.has(`reasons.${u.reason}`) ? tf(`reasons.${u.reason}`) : u.reason}`;
    return upkeepLabel(u.kind);
  };
  const upkeepColumns: Column<UpkeepLine>[] = [
    {
      key: "job",
      header: t("job"),
      priority: "primary",
      cell: (u) => (
        <span className="flex flex-col leading-tight">
          <span className="font-semibold">{upkeepTitle(u)}</span>
          {u.items.length ? (
            <span className="text-xs font-normal text-muted-foreground">{u.items.map((i) => (to.has(`items.${i}`) ? to(`items.${i}`) : i)).join(", ")}</span>
          ) : null}
          {u.provider || u.note ? (
            <span className="text-xs font-normal text-muted-foreground" dir="auto">
              {[u.provider, u.note].filter(Boolean).join(" · ")}
            </span>
          ) : null}
        </span>
      ),
    },
    {
      key: "date",
      header: t("date"),
      priority: "high",
      phone: "column",
      nowrap: true,
      cell: (u) =>
        u.until ? (
          <span className="flex flex-col leading-tight">
            <Ltr>{formatDate(u.date)}</Ltr>
            <span className="text-muted-foreground">
              <Arrow />
              <Ltr>{formatDate(u.until)}</Ltr>
            </span>
          </span>
        ) : (
          <Ltr>{formatDate(u.date)}</Ltr>
        ),
    },
    { key: "km", header: t("km"), priority: "high", phone: "column", align: "end", cell: (u) => (u.km !== null ? <Ltr className="tabular-nums">{nf(u.km)}</Ltr> : <span className="text-muted-foreground">—</span>) },
    ...(isAdmin ? [{ key: "amount", header: t("amount"), priority: "low" as const, align: "end" as const, cell: (u: UpkeepLine) => money(u.amount) ?? <span className="text-muted-foreground">—</span>, phoneCell: (u: UpkeepLine) => money(u.amount) }] : []),
  ];

  const identity: Array<[string, React.ReactNode]> = [
    [t("identity.car"), v.brand_model],
    [t("identity.plate"), <Ltr key="p" className="font-bold tracking-wide">{v.plate}</Ltr>],
    [t("identity.firstRegistration"), v.first_registration_date ? <Ltr key="f">{formatDate(v.first_registration_date)}</Ltr> : "—"],
    [t("identity.fuel"), `${tf(`fuels.${v.fuel}`)} · ${tf(`gearboxes.${v.gearbox}`)}`],
    [t("identity.km"), <Ltr key="k" className="tabular-nums">{nf(v.current_km)}</Ltr>],
  ];

  const exportRows = [
    ...papers.map((p) => [t("tabs.admin"), paperLabel(p.kind), formatDate(p.from), p.to ? formatDate(p.to) : "", [p.provider, p.reference, p.note].filter(Boolean).join(" · "), null, ...(isAdmin ? [p.amount] : [])]),
    ...upkeep.map((u) => [t("tabs.upkeep"), upkeepTitle(u), formatDate(u.date), u.until ? formatDate(u.until) : "", [u.items.join(", "), u.provider, u.note].filter(Boolean).join(" · "), u.km, ...(isAdmin ? [u.amount] : [])]),
  ];
  const tile = (icon: LucideIcon, label: string, value: React.ReactNode, sub?: React.ReactNode, tone?: StatusTone) => {
    const Icon = icon;
    return (
      <li className="flex min-w-0 items-start gap-3 rounded-xl border bg-card p-3 shadow-xs">
        <span className={cn("inline-flex size-9 shrink-0 items-center justify-center rounded-lg", tone === "danger" ? "bg-danger-soft text-destructive" : tone === "warning" ? "bg-warning-soft text-warning" : "bg-brand/10 text-brand dark:bg-brand/25 dark:text-[color-mix(in_oklab,var(--brand)_45%,white)]")} aria-hidden>
          <Icon className="size-5" />
        </span>
        <span className="flex min-w-0 flex-col gap-0.5 leading-tight">
          <span className="text-xs font-medium text-muted-foreground">{label}</span>
          <span className="font-bold">{value}</span>
          {sub ? <span className="text-xs text-muted-foreground">{sub}</span> : null}
        </span>
      </li>
    );
  };

  return (
    <>
      <Link href={`/fleet/${v.id}`} className="mb-2 inline-flex min-h-11 items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeftIcon className="size-4 rtl:rotate-180" aria-hidden />
        {v.brand_model}
      </Link>
      <PageHeader
        icon={BookOpenTextIcon}
        title={t("title")}
        subtitle={
          <>
            {v.brand_model} · <Ltr>{v.plate}</Ltr>
          </>
        }
        action={
          <ExcelExport
            fileName={`cahier-${v.plate}.xlsx`}
            label={t("export")}
            header={[t("tab"), t("what"), t("from"), t("to"), t("details"), t("km"), ...(isAdmin ? [t("amount")] : [])]}
            rows={exportRows}
          />
        }
      />

      {/* The booklet's front page: who the car is */}
      <section className="mb-4 rounded-xl border bg-card p-4 shadow-xs" aria-labelledby="carnet-title" data-testid="logbook-identity">
        <h2 id="carnet-title" className="mb-3 text-sm font-bold tracking-wide text-muted-foreground uppercase">
          {t("identity.title")}
        </h2>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 lg:grid-cols-5">
          {identity.map(([label, value]) => (
            <div key={label} className="flex min-w-0 flex-col gap-0.5">
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="font-semibold [overflow-wrap:anywhere]">{value}</dd>
            </div>
          ))}
        </dl>
      </section>

      <SegmentTabs
        className="mb-4"
        label={t("title")}
        active={tab}
        items={[
          { key: "admin", href: `/fleet/${v.id}/logbook`, label: t("tabs.admin"), icon: FileBadgeIcon, count: papers.length, testId: "tab-admin" },
          { key: "upkeep", href: `/fleet/${v.id}/logbook?tab=upkeep`, label: t("tabs.upkeep"), icon: WrenchIcon, count: upkeep.length, testId: "tab-upkeep" },
        ]}
      />

      {tab === "admin" ? (
        <div className="flex flex-col gap-4" data-testid="logbook-admin">
          <ul className="grid gap-3 sm:grid-cols-3">
            {current.map((c) =>
              tile(
                c.icon,
                c.label,
                c.date ? (
                  <>
                    {t("until")} <Ltr>{formatDate(c.date)}</Ltr>
                  </>
                ) : (
                  c.sub ?? t("unknown")
                ),
                c.date || c.sub ? (
                  <span className="flex flex-wrap items-center gap-x-2">
                    <StatusPill tone={c.state.tone} label={c.state.label} className="[&_span]:text-xs" />
                    {c.date && c.sub ? <span>{c.sub}</span> : null}
                  </span>
                ) : null,
                c.state.tone,
              ),
            )}
          </ul>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-bold">{t("history")}</h2>
            <LogbookEntrySheet vehicleId={v.id} section="admin" currentKm={v.current_km} />
          </div>
          {papers.length ? (
            <ResponsiveList
              rows={papers}
              columns={paperColumns}
              rowKey={(p) => p.key}
              caption={t("tabs.admin")}
              testId="papers-list"
              rowTestId="paper-row"
              phoneActions="column"
              actions={isAdmin ? (p) => (p.entryId ? <LogbookDelete id={p.entryId} label={paperLabel(p.kind)} /> : null) : undefined}
            />
          ) : (
            <p className="rounded-xl border border-dashed px-4 py-8 text-center text-muted-foreground">{t("emptyPapers")}</p>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-4" data-testid="logbook-upkeep">
          <ul className="grid gap-3 sm:grid-cols-3">
            {tile(DropletIcon, t("lastOil"), v.oil_last_date ? <Ltr>{formatDate(v.oil_last_date)}</Ltr> : t("unknown"), v.oil_last_km !== null ? <Ltr>{nf(v.oil_last_km)}</Ltr> : null)}
            {tile(
              DropletIcon,
              t("nextOil"),
              v.oil_next_km !== null ? <Ltr>{nf(v.oil_next_km)}</Ltr> : t("unknown"),
              v.oil_next_km !== null ? (v.oil_next_km - v.current_km <= 0 ? t("oilDue") : t("oilLeft", { km: nf(v.oil_next_km - v.current_km) })) : null,
              v.oil_next_km !== null && v.oil_next_km - v.current_km <= agency.alerts.km ? (v.oil_next_km - v.current_km <= 0 ? "danger" : "warning") : undefined,
            )}
            {tile(GaugeIcon, t("identity.km"), <Ltr>{nf(v.current_km)}</Ltr>)}
          </ul>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-bold">{t("history")}</h2>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="lg" asChild>
                <Link href={`/oil?q=${encodeURIComponent(v.plate)}`}>
                  <DropletIcon aria-hidden />
                  {t("oilDone")}
                </Link>
              </Button>
              <LogbookEntrySheet vehicleId={v.id} section="upkeep" currentKm={v.current_km} />
            </div>
          </div>
          {upkeep.length ? (
            <ResponsiveList
              rows={upkeep}
              columns={upkeepColumns}
              rowKey={(u) => u.key}
              caption={t("tabs.upkeep")}
              testId="upkeep-list"
              rowTestId="upkeep-row"
              phoneActions="column"
              actions={isAdmin ? (u) => (u.entryId ? <LogbookDelete id={u.entryId} label={upkeepTitle(u)} /> : null) : undefined}
            />
          ) : (
            <p className="rounded-xl border border-dashed px-4 py-8 text-center text-muted-foreground">{t("emptyUpkeep")}</p>
          )}
        </div>
      )}
    </>
  );
}
