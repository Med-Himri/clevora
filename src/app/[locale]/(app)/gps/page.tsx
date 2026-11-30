import { ExternalLinkIcon, MapPinnedIcon, PhoneIcon, SettingsIcon } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/app/empty-state";
import { Ltr } from "@/components/app/ltr";
import { PageHeader } from "@/components/app/page-header";
import { ResponsiveList, type Column } from "@/components/app/responsive-list";
import { StatusPill } from "@/components/app/status-pill";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { requireAgency } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/format";
import { normalizeGpsUrl } from "@/lib/gps/url";
import { formatPhone } from "@/lib/phone";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { GpsLive } from "./components/gps-live";

async function apiConnected(agencyId: string): Promise<{ data: boolean }> {
  try {
    const { data } = await createAdminClient().from("gps_integrations").select("agency_id").eq("agency_id", agencyId).maybeSingle();
    return { data: Boolean(data) };
  } catch {
    return { data: false };
  }
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("nav");
  return { title: t("gps") };
}

/**
 * GPS: one tap to the agency's tracking platform (GPS Master or other), opened
 * in a new tab with the agency's own GPS login, and beside it the cars that are
 * out right now with who has them — what you look for on the map.
 */
export default async function GpsPage() {
  const { agency } = await requireAgency();
  const isAdmin = agency.role === "admin";
  const t = await getTranslations("gps");
  const supabase = await createClient();
  const [{ data: a }, { data: out }, { data: api }] = await Promise.all([
    supabase.from("agencies").select("gps_name, gps_url").eq("id", agency.id).single(),
    supabase
      .from("reservations")
      .select("id, end_at, vehicle:vehicles!reservations_agency_id_vehicle_id_fkey(brand_model, plate), client:clients!reservations_agency_id_client_id_fkey(full_name, phone)")
      .eq("agency_id", agency.id)
      .eq("status", "on_rental")
      .order("end_at"),
    // Is the API connected? (the settings row itself is admins-only; only its existence is read here).
    // Never breaks the page: without the server key or the table, it is simply "not connected".
    apiConnected(agency.id),
  ]);
  const name = a?.gps_name || "GPS";
  // Re-checked here too: only a plain http(s) address is ever turned into a link
  const checked = a?.gps_url ? normalizeGpsUrl(a.gps_url) : null;
  const url = checked && checked !== "invalid" ? checked : null;
  const now = new Date();
  type Row = NonNullable<typeof out>[number];

  const columns: Column<Row>[] = [
    {
      key: "car",
      header: t("car"),
      priority: "primary",
      cell: (r) => (
        <span className="flex flex-col leading-tight">
          <span className="font-semibold">{r.vehicle?.brand_model}</span>
          <Ltr className="text-xs font-normal tracking-wide text-muted-foreground">{r.vehicle?.plate}</Ltr>
        </span>
      ),
    },
    {
      key: "client",
      header: t("client"),
      priority: "high",
      cell: (r) => (
        <span className="flex flex-col leading-tight">
          <span>{r.client?.full_name}</span>
          {r.client?.phone ? (
            <a href={`tel:${r.client.phone}`} className="relative z-10 inline-flex items-center gap-1 text-xs font-semibold text-primary underline-offset-2 hover:underline dark:text-ring">
              <PhoneIcon className="size-3" aria-hidden />
              <Ltr>{formatPhone(r.client.phone)}</Ltr>
            </a>
          ) : null}
        </span>
      ),
    },
    {
      key: "back",
      header: t("back"),
      priority: "high",
      phone: "column",
      cell: (r) => {
        const late = new Date(r.end_at) < now;
        return <StatusPill tone={late ? "danger" : "info"} label={late ? t("late") : t("onRental")} detail={<Ltr>{formatDateTime(r.end_at)}</Ltr>} />;
      },
    },
  ];

  return (
    <>
      <PageHeader icon={MapPinnedIcon} title={t("title")} subtitle={t("subtitle")} />

      {url ? (
        <section className="mb-6 overflow-hidden rounded-2xl border bg-card shadow-xs" aria-labelledby="gps-open" data-testid="gps-card">
          <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-3">
              <span className="inline-flex size-12 shrink-0 items-center justify-center rounded-2xl bg-brand text-brand-foreground" aria-hidden>
                <MapPinnedIcon className="size-6" />
              </span>
              <div className="min-w-0">
                <h2 id="gps-open" className="text-lg font-bold">
                  {name}
                </h2>
                <Ltr className="block truncate text-sm text-muted-foreground">{url}</Ltr>
              </div>
            </div>
            <Button size="lg" asChild className="w-full sm:w-auto">
              <a href={url} target="_blank" rel="noopener noreferrer" data-testid="gps-open">
                <ExternalLinkIcon aria-hidden />
                {t("open", { name })}
              </a>
            </Button>
          </div>
          <p className="border-t bg-muted/40 px-5 py-3 text-sm text-muted-foreground">{t("openHint")}</p>
        </section>
      ) : api ? null : (
        <div className="mb-6">
          <EmptyState
            icon={MapPinnedIcon}
            title={t("notSet")}
            description={isAdmin ? t("notSetAdmin") : t("notSetStaff")}
            action={
              isAdmin ? (
                <Button size="lg" asChild>
                  <Link href="/settings?section=gps">
                    <SettingsIcon aria-hidden />
                    {t("setUp")}
                  </Link>
                </Button>
              ) : null
            }
          />
        </div>
      )}

      {/* The live map, when the GPS platform's API is connected (Paramètres → GPS) */}
      <div className="mb-8">
        <GpsLive isAdmin={isAdmin} />
      </div>

      <section aria-labelledby="gps-out">
        <h2 id="gps-out" className="mb-1 text-xl font-bold">
          {t("outTitle", { count: out?.length ?? 0 })}
        </h2>
        <p className="mb-3 text-sm text-muted-foreground">{t("outHint")}</p>
        {out?.length ? (
          <ResponsiveList rows={out} columns={columns} rowKey={(r) => r.id} rowHref={(r) => `/reservations/${r.id}`} caption={t("outTitle", { count: out.length })} testId="gps-out" />
        ) : (
          <p className="rounded-xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">{t("noneOut")}</p>
        )}
      </section>
    </>
  );
}
