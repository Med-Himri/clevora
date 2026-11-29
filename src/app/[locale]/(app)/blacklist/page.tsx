import { SearchXIcon, ShieldBanIcon, ShieldCheckIcon } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/app/empty-state";
import { Ltr } from "@/components/app/ltr";
import { PageHeader } from "@/components/app/page-header";
import { ResponsiveList, type Column } from "@/components/app/responsive-list";
import { SearchBar } from "@/components/app/search-bar";
import { StatusPill } from "@/components/app/status-pill";
import { Link } from "@/i18n/navigation";
import { requireAgency } from "@/lib/auth/session";
import { formatDate } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { createClient } from "@/lib/supabase/server";
import { BlacklistRemove } from "./components/blacklist-remove";
import { BlacklistSheet } from "./components/blacklist-sheet";
import { normalizeIdNumber, type BlacklistReason } from "./schema";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav");
  return { title: t("blacklist") };
}

/** Liste noire: the people the agency does not rent to any more. Everyone adds, admins remove. */
export default async function BlacklistPage({ searchParams }: PageProps<"/[locale]/blacklist">) {
  const { agency } = await requireAgency();
  const isAdmin = agency.role === "admin";
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const t = await getTranslations("blacklist");
  const td = await getTranslations("reservations.driver");
  const supabase = await createClient();
  const { data } = await supabase
    .from("blacklist")
    .select("id, id_type, id_number, id_number_norm, full_name, phone, reason, incident_on, details, client_id, created_at")
    .eq("agency_id", agency.id)
    .order("created_at", { ascending: false })
    .limit(1000);
  const all = data ?? [];
  const needle = q.toLowerCase();
  const normQ = normalizeIdNumber(q);
  const digits = q.replace(/\D/g, "");
  // Search by name, CIN / passport, or phone
  const rows = q
    ? all.filter(
        (r) =>
          r.full_name.toLowerCase().includes(needle) ||
          (normQ.length >= 2 && (r.id_number_norm ?? "").includes(normQ)) ||
          (digits.length >= 3 && (r.phone ?? "").replace(/\D/g, "").includes(digits)),
      )
    : all;
  type Row = (typeof all)[number];

  const columns: Column<Row>[] = [
    {
      key: "person",
      header: t("person"),
      priority: "primary",
      cell: (r) => (
        <span className="flex flex-col leading-tight">
          <span className="font-semibold">{r.full_name}</span>
          <span className="text-xs font-normal text-muted-foreground">
            {r.id_type === "cin" ? td("cin") : td("passport")} <Ltr className="font-semibold tracking-wide text-foreground">{r.id_number}</Ltr>
          </span>
          {r.phone ? <Ltr className="text-xs font-normal text-muted-foreground">{formatPhone(r.phone)}</Ltr> : null}
        </span>
      ),
    },
    {
      key: "reason",
      header: t("reason"),
      priority: "high",
      phone: "column",
      cell: (r) => <StatusPill tone="danger" label={t(`reasons.${r.reason as BlacklistReason}`)} />,
    },
    {
      key: "date",
      header: t("date"),
      priority: "high",
      phone: "column",
      nowrap: true,
      cell: (r) => <Ltr>{formatDate(r.incident_on ?? r.created_at)}</Ltr>,
    },
    {
      key: "details",
      header: t("details"),
      priority: "high",
      cell: (r) =>
        r.details || r.client_id ? (
          <span className="flex flex-col gap-0.5 font-normal">
            {r.details ? <span dir="auto">{r.details}</span> : null}
            {r.client_id ? (
              <Link href={`/clients/${r.client_id}`} className="relative z-10 text-xs font-semibold text-primary underline-offset-2 hover:underline dark:text-ring">
                {t("openClient")}
              </Link>
            ) : null}
          </span>
        ) : null,
    },
  ];

  return (
    <>
      <PageHeader icon={ShieldBanIcon} title={t("title")} subtitle={t("subtitle")} action={<BlacklistSheet />} />
      {all.length ? (
        <div className="mb-4 lg:max-w-sm">
          <SearchBar placeholder={t("search")} />
        </div>
      ) : null}
      {all.length === 0 ? (
        <EmptyState icon={ShieldCheckIcon} title={t("empty")} description={t("emptyBody")} />
      ) : rows.length === 0 ? (
        <EmptyState icon={SearchXIcon} title={t("noResult")} />
      ) : (
        <ResponsiveList
          rows={rows}
          columns={columns}
          rowKey={(r) => r.id}
          caption={t("title")}
          testId="blacklist-list"
          rowTestId="blacklist-row"
          phoneActions="column"
          actions={isAdmin ? (r) => <BlacklistRemove id={r.id} name={r.full_name} /> : undefined}
          footer={<span className="font-semibold">{t("count", { count: rows.length })}</span>}
        />
      )}
    </>
  );
}
