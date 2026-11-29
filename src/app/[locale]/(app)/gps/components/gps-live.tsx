"use client";

import "leaflet/dist/leaflet.css";
import type { Map as LeafletMap, Marker } from "leaflet";
import { CrosshairIcon, MapPinIcon, NavigationIcon, RefreshCwIcon, TriangleAlertIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { Ltr } from "@/components/app/ltr";
import { StatusPill, type StatusTone } from "@/components/app/status-pill";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Link } from "@/i18n/navigation";
import { formatDateTime, formatTime } from "@/lib/format";
import type { CarPosition, FleetPositions } from "@/lib/gps/fleet";
import { cn } from "@/lib/utils";

const REFRESH_MS = 60_000;
/** No signal for 30 minutes: shown as "pas de signal". */
const STALE_MS = 30 * 60_000;

type State = "moving" | "stopped" | "noSignal";
function stateOf(c: CarPosition, now: number): State {
  if (c.lat === null || !c.at || now - Date.parse(c.at) > STALE_MS || c.online === false) return "noSignal";
  return (c.speedKmh ?? 0) >= 3 ? "moving" : "stopped";
}
const TONE: Record<State, StatusTone> = { moving: "success", stopped: "info", noSignal: "neutral" };
const PIN: Record<State, string> = { moving: "#16a34a", stopped: "#2563eb", noSignal: "#6b7280" };

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

/**
 * The live GPS map: every car with its position (green moving, blue stopped,
 * grey no signal), refreshed every minute, and the list underneath.
 */
export function GpsLive({ isAdmin }: { isAdmin: boolean }) {
  const t = useTranslations("gps.live");
  const te = useTranslations("gps.api.errors");
  const locale = useLocale();
  const [data, setData] = useState<FleetPositions | null>(null);
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState(() => Date.now());
  const mapEl = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const markers = useRef(new Map<string, Marker>());
  const fitted = useRef(false);

  // Only sets state after the answer (never synchronously inside the effect)
  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/gps/positions", { cache: "no-store" });
      const body = (await res.json()) as FleetPositions;
      setData(body);
    } catch {
      setData({ ok: false, error: "unreachable" });
    } finally {
      setLoading(false);
      setNow(Date.now());
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    const timer = setInterval(() => void load(), REFRESH_MS);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [load]);

  const cars = data?.ok ? data.cars : [];

  // Draw / move the markers
  useEffect(() => {
    if (!data?.ok || !mapEl.current) return;
    const placed = data.cars.filter((c) => c.lat !== null && c.lng !== null);
    let cancelled = false;
    void (async () => {
      const L = (await import("leaflet")).default;
      if (cancelled || !mapEl.current) return;
      if (!map.current) {
        map.current = L.map(mapEl.current, { zoomControl: true, attributionControl: true }).setView([31.79, -7.09], 6);
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(map.current);
      }
      const m = map.current;
      const seen = new Set<string>();
      for (const c of placed) {
        seen.add(c.carId);
        const st = stateOf(c, Date.now());
        const icon = L.divIcon({
          className: "",
          iconSize: [1, 1],
          html: `<div style="transform:translate(-50%,-100%)" class="flex flex-col items-center"><span style="background:${PIN[st]}" class="whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-bold text-white shadow-md" dir="ltr">${esc(c.plate)}</span><span style="border-top-color:${PIN[st]}" class="h-0 w-0 border-x-[6px] border-t-[7px] border-x-transparent"></span></div>`,
        });
        const popup = `<strong>${esc(c.brand_model)}</strong><br><span dir="ltr">${esc(c.plate)}</span>${c.client ? `<br>${esc(c.client)}` : ""}${c.speedKmh !== null && st === "moving" ? `<br>${c.speedKmh} km/h` : ""}${c.at ? `<br><span dir="ltr">${esc(formatDateTime(c.at))}</span>` : ""}`;
        const existing = markers.current.get(c.carId);
        if (existing) existing.setLatLng([c.lat!, c.lng!]).setIcon(icon).setPopupContent(popup);
        else markers.current.set(c.carId, L.marker([c.lat!, c.lng!], { icon, title: `${c.brand_model} ${c.plate}` }).bindPopup(popup).addTo(m));
      }
      for (const [id, mk] of markers.current) {
        if (!seen.has(id)) {
          mk.remove();
          markers.current.delete(id);
        }
      }
      if (!fitted.current && placed.length) {
        fitted.current = true;
        m.fitBounds(L.latLngBounds(placed.map((c) => [c.lat!, c.lng!] as [number, number])), { padding: [40, 40], maxZoom: 14 });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [data]);

  useEffect(
    () => () => {
      map.current?.remove();
      map.current = null;
      markers.current.clear();
    },
    [],
  );

  const focus = (c: CarPosition) => {
    if (!map.current || c.lat === null || c.lng === null) return;
    map.current.setView([c.lat, c.lng], 15);
    markers.current.get(c.carId)?.openPopup();
    mapEl.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  if (data && !data.ok) {
    // Not connected yet: say so, and how (admins), without an empty map
    if (data.error === "notConfigured") {
      return isAdmin ? (
        <p className="rounded-xl border border-dashed px-4 py-4 text-sm text-muted-foreground" data-testid="gps-live-off">
          {t("notConnected")}{" "}
          <Link href="/settings?section=gps" className="font-semibold text-primary underline-offset-2 hover:underline dark:text-ring">
            {t("connect")}
          </Link>
        </p>
      ) : null;
    }
    return (
      <Alert variant="warning" data-testid="gps-live-error">
        <TriangleAlertIcon aria-hidden />
        <span>
          {te(data.error)}{" "}
          {isAdmin ? (
            <Link href="/settings?section=gps" className="font-semibold underline underline-offset-2">
              {t("checkSettings")}
            </Link>
          ) : null}
        </span>
      </Alert>
    );
  }

  return (
    <section aria-labelledby="gps-live-title" className="flex flex-col gap-3" data-testid="gps-live">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="gps-live-title" className="flex items-center gap-2 text-xl font-bold">
          <MapPinIcon className="size-5 text-muted-foreground" aria-hidden />
          {t("title")}
        </h2>
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          {data?.ok ? <span>{t("updated", { time: formatTime(data.at) })}</span> : null}
          <Button
            variant="outline"
            size="icon"
            onClick={() => {
              setLoading(true);
              void load();
            }}
            disabled={loading} aria-label={t("refresh")} title={t("refresh")}>
            <RefreshCwIcon className={cn(loading && "animate-spin")} aria-hidden />
          </Button>
        </div>
      </div>

      {/* isolate: the map's own layers stay under the app's header and menus */}
      <div className="relative isolate overflow-hidden rounded-xl border bg-muted shadow-xs">
        <div ref={mapEl} className="h-[52vh] min-h-72 w-full md:h-[460px]" role="region" aria-label={t("mapLabel")} data-testid="gps-map" />
        {!data ? <Skeleton className="absolute inset-0 rounded-none" /> : null}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {(["moving", "stopped", "noSignal"] as const).map((s) => (
          <span key={s} className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-full" style={{ background: PIN[s] }} aria-hidden />
            {t(`states.${s}`)}
          </span>
        ))}
      </div>

      {data?.ok ? (
        cars.length ? (
          <ul className="divide-y overflow-hidden rounded-xl border bg-card shadow-xs" data-testid="gps-cars">
            {cars.map((c) => {
              const st = stateOf(c, now);
              return (
                <li key={c.carId} className="flex items-center gap-3 px-3 py-3" data-testid="gps-car">
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="font-semibold leading-snug">
                      {c.brand_model} <Ltr className="text-xs font-normal tracking-wide text-muted-foreground">{c.plate}</Ltr>
                    </span>
                    <StatusPill
                      tone={TONE[st]}
                      label={st === "moving" && c.speedKmh !== null ? t("movingAt", { speed: c.speedKmh }) : t(`states.${st}`)}
                      detail={c.at ? <Ltr>{t("lastSignal", { date: formatDateTime(c.at) })}</Ltr> : t("never")}
                    />
                    {c.client ? <span className="text-xs text-muted-foreground">{t("withClient", { name: c.client })}</span> : null}
                  </div>
                  {c.lat !== null && c.lng !== null ? (
                    <div className="flex shrink-0 items-center gap-1">
                      <Button variant="outline" size="icon" onClick={() => focus(c)} aria-label={t("showOnMap", { car: c.plate })} title={t("showOnMap", { car: c.plate })}>
                        <CrosshairIcon aria-hidden />
                      </Button>
                      <Button variant="outline" size="icon" asChild>
                        <a
                          href={`https://www.google.com/maps/search/?api=1&query=${c.lat},${c.lng}&hl=${locale}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={t("openMaps", { car: c.plate })}
                          title={t("openMaps", { car: c.plate })}
                        >
                          <NavigationIcon aria-hidden />
                        </a>
                      </Button>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="rounded-xl border border-dashed px-4 py-4 text-sm text-muted-foreground">{t("noCars")}</p>
        )
      ) : null}
      {data?.ok && data.unmatched > 0 && isAdmin ? <p className="text-sm text-muted-foreground">{t("unmatched", { count: data.unmatched })}</p> : null}
    </section>
  );
}
