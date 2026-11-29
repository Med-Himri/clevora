import type * as React from "react";
import {
  ArrowLeftIcon,
  BadgeCheckIcon,
  BookOpenTextIcon,
  CalendarCheckIcon,
  CarIcon,
  DropletIcon,
  FileBadgeIcon,
  HandCoinsIcon,
  LandmarkIcon,
  ListIcon,
  ReceiptIcon,
  ShieldCheckIcon,
  WalletIcon,
  WrenchIcon,
  type LucideIcon,
} from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ExcelExport } from "@/components/app/excel-export";
import { Arrow, Ltr } from "@/components/app/ltr";
import { PageHeader } from "@/components/app/page-header";
import { SegmentTabs } from "@/components/app/segment-tabs";
import { StatTile } from "@/components/app/stat-tile";
import { Badge } from "@/components/ui/badge";
import { Link } from "@/i18n/navigation";
import { requireAgency } from "@/lib/auth/session";
import { buildLogbook, logbookTotals, type LogbookGroup, type LogbookItem } from "@/lib/fleet/logbook";
import { dayKey, formatDate, formatMoney } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("logbook");
  return { title: t("title") };
}

const TONE = {
  info: "bg-info-soft text-info",
  success: "bg-success-soft text-success",
  warning: "bg-warning-soft text-warning",
  danger: "bg-danger-soft text-destructive",
  neutral: "bg-muted text-muted-foreground",
  brand: "bg-brand/10 text-brand dark:bg-brand/25 dark:text-[color-mix(in_oklab,var(--brand)_45%,white)]",
} as const;

/**
 * Cahier de suivi: one car's whole story, from its purchase — rentals, vidanges,
 * repairs, insurance, taxes, credit — newest first, with the papers coming due.
 * Staff see everything except money (RLS hides charges and finance from them too).
 */
export default async function LogbookPage({ params, searchParams }: PageProps<"/[locale]/fleet/[id]/logbook">) {
  const { id } = await params;
  const sp = await searchParams;
  const { agency } = await requireAgency();
  const isAdmin = agency.role === "admin";
  const t = await getTranslations("logbook");
  const tf = await getTranslations("fleet");
  const to = await getTranslations("oil");
  const supabase = await createClient();

  const { data: v } = await supabase
    .from("vehicles")
    .select("id, brand_model, plate, created_at, first_registration_date, insurance_expires_on, technical_visit_expires_on, insurer, current_km")
    .eq("agency_id", agency.id)
    .eq("id", id)
    .maybeSingle();
  if (!v) notFound();

  const [{ data: oil }, { data: maintenance }, { data: rentals }, charges, finance] = await Promise.all([
    supabase.from("oil_changes").select("id, date, km, next_km, items, note").eq("agency_id", agency.id).eq("vehicle_id", id).order("date", { ascending: false }),
    supabase.from("maintenance_periods").select("id, starts_on, expected_end_on, ended_on, reason, note").eq("agency_id", agency.id).eq("vehicle_id", id),
    supabase
      .from("reservations")
      .select("id, start_at, end_at, actual_return_at, contract_number, status, km_out, km_in, damage_fee, client:clients!reservations_agency_id_client_id_fkey(full_name)")
      .eq("agency_id", agency.id)
      .eq("vehicle_id", id)
      .neq("status", "cancelled")
      .order("start_at", { ascending: false })
      .limit(1000),
    isAdmin ? supabase.from("charges").select("id, date, category, amount, note").eq("agency_id", agency.id).eq("vehicle_id", id).then((r) => r.data ?? []) : Promise.resolve(null),
    isAdmin
      ? supabase
          .from("vehicle_finance")
          .select("purchase_date, purchase_price, mode, down_payment, monthly_payment, months, first_payment_on, lender")
          .eq("agency_id", agency.id)
          .eq("vehicle_id", id)
          .maybeSingle()
          .then((r) => r.data)
      : Promise.resolve(null),
  ]);
  // Money of each rental (admins only)
  const totals = isAdmin && rentals?.length ? ((await supabase.from("reservation_totals").select("id, total").in("id", rentals.map((r) => r.id))).data ?? []) : [];
  const totalOf = new Map(totals.map((x) => [x.id, Number(x.total)]));

  const input = {
    today: dayKey(new Date()),
    vehicle: v,
    finance: finance
      ? { ...finance, purchase_price: Number(finance.purchase_price), down_payment: finance.down_payment === null ? null : Number(finance.down_payment), monthly_payment: finance.monthly_payment === null ? null : Number(finance.monthly_payment) }
      : null,
    oil: oil ?? [],
    maintenance: maintenance ?? [],
    rentals: (rentals ?? []).map((r) => ({ ...r, client: r.client?.full_name ?? null, total: isAdmin ? (totalOf.get(r.id) ?? null) : null, damage_fee: isAdmin && r.damage_fee !== null ? Number(r.damage_fee) : null })),
    charges: charges ? charges.map((c) => ({ ...c, amount: Number(c.amount) })) : null,
  };
  const all = buildLogbook(input);
  const sum = logbookTotals(input);
  const GROUPS: Array<{ key: "all" | LogbookGroup; icon: LucideIcon }> = [
    { key: "all", icon: ListIcon },
    { key: "rentals", icon: CalendarCheckIcon },
    { key: "upkeep", icon: WrenchIcon },
    { key: "papers", icon: ShieldCheckIcon },
    ...(isAdmin ? [{ key: "money" as const, icon: WalletIcon }] : []),
  ];
  const group = GROUPS.find((g) => g.key === sp.type)?.key ?? "all";
  const items = group === "all" ? all : all.filter((i) => i.groups.includes(group));
  const km = (n: number) => `${n.toLocaleString("fr-FR").replace(/\s/g, " ")} km`;

  /** How each event reads: icon, colour, title, details, amount. */
  const view = (e: LogbookItem): { icon: LucideIcon; tone: keyof typeof TONE; title: React.ReactNode; detail?: React.ReactNode; amount?: number | null; href?: string } => {
    switch (e.kind) {
      case "purchase":
        return {
          icon: LandmarkIcon,
          tone: "brand",
          title: t("purchase"),
          detail:
            e.mode === "credit"
              ? t("purchaseCredit", { down: formatMoney(e.downPayment ?? 0), monthly: formatMoney(e.monthly ?? 0), months: e.months ?? 0 }) + (e.lender ? ` · ${e.lender}` : "")
              : t("purchaseCash"),
          amount: e.price,
        };
      case "creditEnd":
        return { icon: HandCoinsIcon, tone: e.done ? "success" : "info", title: e.done ? t("creditDone") : t("creditEnds") };
      case "registration":
        return { icon: FileBadgeIcon, tone: "neutral", title: t("registration") };
      case "added":
        return { icon: CarIcon, tone: "neutral", title: t("added") };
      case "oil":
        return {
          icon: DropletIcon,
          tone: "warning",
          title: t("oil", { km: km(e.km) }),
          detail: [e.items.map((i) => (to.has(`items.${i}`) ? to(`items.${i}`) : i)).join(", "), e.nextKm ? t("nextOil", { km: km(e.nextKm) }) : null, e.note].filter(Boolean).join(" · "),
        };
      case "maintenance":
        return {
          icon: WrenchIcon,
          tone: e.open ? "danger" : "neutral",
          title: `${t("maintenance")} · ${tf.has(`reasons.${e.reason}`) ? tf(`reasons.${e.reason}`) : e.reason}`,
          detail: (
            <>
              {e.until ? (
                <>
                  <Ltr>{formatDate(e.date)}</Ltr>
                  <Arrow />
                  <Ltr>{formatDate(e.until)}</Ltr>
                </>
              ) : null}
              {e.note ? ` · ${e.note}` : ""}
            </>
          ),
        };
      case "rental":
        return {
          icon: CalendarCheckIcon,
          tone: "info",
          title: (
            <>
              {t("rental")} <Ltr>{e.contract}</Ltr>
              {e.client ? ` · ${e.client}` : ""}
            </>
          ),
          detail: (
            <>
              <Ltr>{formatDate(e.date)}</Ltr>
              <Arrow />
              <Ltr>{formatDate(e.until)}</Ltr>
              {e.kmOut !== null && e.kmIn !== null && e.kmIn >= e.kmOut ? ` · ${km(e.kmIn - e.kmOut)}` : ""}
              {e.damageFee ? ` · ${t("damageFee", { amount: formatMoney(e.damageFee) })}` : ""}
            </>
          ),
          amount: e.total,
          href: `/reservations/${e.reservationId}`,
        };
      case "charge":
        return {
          icon: e.category === "assurance" ? ShieldCheckIcon : e.category === "visite" ? BadgeCheckIcon : e.category === "taxe" ? FileBadgeIcon : e.category === "reparation" ? WrenchIcon : ReceiptIcon,
          tone: e.category === "reparation" ? "danger" : ["assurance", "visite", "taxe"].includes(e.category) ? "success" : "neutral",
          title: tf.has(`chargeCategories.${e.category}`) ? tf(`chargeCategories.${e.category}`) : e.category,
          detail: e.note,
          amount: -e.amount,
        };
      case "insuranceDue":
        return { icon: ShieldCheckIcon, tone: e.future ? "warning" : "danger", title: e.future ? t("insuranceEnds") : t("insuranceEnded"), detail: e.insurer };
      case "visitDue":
        return { icon: BadgeCheckIcon, tone: e.future ? "warning" : "danger", title: e.future ? t("visitEnds") : t("visitEnded") };
    }
  };

  // By year, newest first
  const years = new Map<string, LogbookItem[]>();
  for (const i of items) years.set(i.date.slice(0, 4), [...(years.get(i.date.slice(0, 4)) ?? []), i]);

  const exportRows = all.map((e) => {
    const w = view(e);
    const plain = (n: React.ReactNode) => (typeof n === "string" ? n : "");
    return [formatDate(e.date.slice(0, 10)), t(`kinds.${e.kind}`), plain(w.title) || (e.kind === "rental" ? `${e.contract} ${e.client ?? ""}` : ""), plain(w.detail ?? ""), isAdmin && w.amount !== undefined && w.amount !== null ? w.amount : null];
  });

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
            header={[t("date"), t("type"), t("what"), t("details"), ...(isAdmin ? [t("amount")] : [])]}
            rows={exportRows.map((r) => (isAdmin ? r : r.slice(0, 4)))}
          />
        }
      />

      <ul className={cn("mb-4 grid grid-cols-2 gap-3", isAdmin ? "lg:grid-cols-5" : "lg:grid-cols-4")} data-testid="logbook-totals">
        <li>
          <StatTile label={t("tiles.rentals")} value={sum.rentals} icon={CalendarCheckIcon} tone="info" />
        </li>
        <li>
          <StatTile label={t("tiles.km")} value={<Ltr>{km(sum.kmRented)}</Ltr>} hint={t("tiles.kmNow", { km: km(v.current_km) })} icon={CarIcon} />
        </li>
        <li>
          <StatTile label={t("tiles.oil")} value={sum.oilChanges} icon={DropletIcon} tone="warning" />
        </li>
        {isAdmin ? (
          <>
            <li>
              <StatTile label={t("tiles.revenue")} value={<Ltr>{formatMoney(sum.revenue)}</Ltr>} icon={WalletIcon} tone="success" />
            </li>
            <li>
              <StatTile label={t("tiles.charges")} value={<Ltr>{formatMoney(sum.charges)}</Ltr>} icon={ReceiptIcon} tone="danger" />
            </li>
          </>
        ) : (
          <li>
            <StatTile label={t("tiles.maintenance")} value={sum.maintenance} icon={WrenchIcon} />
          </li>
        )}
      </ul>

      <SegmentTabs
        className="mb-4"
        label={t("filter")}
        active={group}
        items={GROUPS.map((g) => ({ key: g.key, href: g.key === "all" ? `/fleet/${v.id}/logbook` : `/fleet/${v.id}/logbook?type=${g.key}`, label: t(`groups.${g.key}`), icon: g.icon }))}
      />

      {items.length === 0 ? (
        <p className="rounded-xl border border-dashed px-4 py-8 text-center text-muted-foreground">{t("empty")}</p>
      ) : (
        <div className="flex flex-col gap-6" data-testid="logbook">
          {[...years.entries()].map(([year, list]) => (
            <section key={year} aria-labelledby={`y-${year}`}>
              <h2 id={`y-${year}`} className="mb-2 text-lg font-bold tabular-nums">
                {year}
              </h2>
              <ol className="relative flex flex-col overflow-hidden rounded-xl border bg-card shadow-xs">
                {list.map((e) => {
                  const w = view(e);
                  const Icon = w.icon;
                  const body = (
                    <>
                      <span className={cn("inline-flex size-9 shrink-0 items-center justify-center rounded-full", TONE[w.tone])} aria-hidden>
                        <Icon className="size-4" />
                      </span>
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 font-semibold leading-snug">
                          {w.title}
                          {e.future ? <Badge variant="info">{t("coming")}</Badge> : null}
                        </span>
                        {w.detail ? <span className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{w.detail}</span> : null}
                      </span>
                      <span className="flex shrink-0 flex-col items-end gap-0.5 text-end">
                        <Ltr className="text-sm font-medium tabular-nums">{formatDate(e.date.slice(0, 10))}</Ltr>
                        {isAdmin && w.amount !== undefined && w.amount !== null && w.amount !== 0 ? (
                          <Ltr className={cn("text-sm font-bold tabular-nums", w.amount < 0 ? "text-destructive" : "text-success")}>
                            {w.amount < 0 ? `− ${formatMoney(-w.amount)}` : formatMoney(w.amount)}
                          </Ltr>
                        ) : null}
                      </span>
                    </>
                  );
                  return (
                    <li key={e.key} className="border-b last:border-b-0" data-testid="logbook-item" data-kind={e.kind}>
                      {w.href ? (
                        <Link href={w.href} className="flex items-start gap-3 px-3 py-3 hover:bg-accent/60">
                          {body}
                        </Link>
                      ) : (
                        <div className="flex items-start gap-3 px-3 py-3">{body}</div>
                      )}
                    </li>
                  );
                })}
              </ol>
            </section>
          ))}
        </div>
      )}
    </>
  );
}
