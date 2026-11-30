import "server-only";
import { lookup } from "node:dns/promises";
import { createAdminClient } from "@/lib/supabase/admin";
import { isPublicAddress } from "./net";
import { parseGpswox, parseTraccar, parseWialon, type GpsProvider, type GpsUnit } from "./providers";
import { normalizeGpsUrl } from "./url";

const TIMEOUT_MS = 8000;
const MAX_BYTES = 5 * 1024 * 1024;
const CACHE_MS = 30_000;

export type GpsError = "notConfigured" | "noKey" | "badAddress" | "unreachable" | "denied" | "badAnswer";
export type GpsResult = { ok: true; units: GpsUnit[]; at: string } | { ok: false; error: GpsError };

class GpsFailure extends Error {
  constructor(public code: GpsError) {
    super(code);
  }
}

/** Only for the automated tests (a fake GPS server on this machine). Never set it on Vercel. */
const allowPrivate = () => process.env.GPS_ALLOW_PRIVATE === "1" && process.env.VERCEL !== "1";

/** GET a JSON answer from the GPS platform: public addresses only, no redirects, 8 s, 5 MB at most. */
async function getJson(url: URL, headers: Record<string, string> = {}): Promise<unknown> {
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new GpsFailure("badAddress");
  if (!allowPrivate()) {
    let addresses: Array<{ address: string }>;
    try {
      addresses = await lookup(url.hostname, { all: true });
    } catch {
      throw new GpsFailure("unreachable");
    }
    if (!addresses.length || !addresses.every((a) => isPublicAddress(a.address))) throw new GpsFailure("badAddress");
  }
  let res: Response;
  try {
    res = await fetch(url, { headers: { Accept: "application/json", ...headers }, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  } catch {
    throw new GpsFailure("unreachable");
  }
  if (res.status === 401 || res.status === 403) throw new GpsFailure("denied");
  if (!res.ok) throw new GpsFailure(res.status >= 300 && res.status < 400 ? "badAddress" : "unreachable");
  const text = await res.text();
  if (text.length > MAX_BYTES) throw new GpsFailure("badAnswer");
  try {
    return JSON.parse(text);
  } catch {
    throw new GpsFailure("badAnswer");
  }
}

const join = (base: string, path: string) => new URL(path, base.endsWith("/") ? base : `${base}/`);

async function readProvider(provider: GpsProvider, base: string, username: string | null, key: string): Promise<GpsUnit[]> {
  if (provider === "traccar") {
    const auth = username ? `Basic ${Buffer.from(`${username}:${key}`).toString("base64")}` : `Bearer ${key}`;
    const [devices, positions] = await Promise.all([getJson(join(base, "api/devices"), { Authorization: auth }), getJson(join(base, "api/positions"), { Authorization: auth })]);
    if (!Array.isArray(devices)) throw new GpsFailure("badAnswer");
    return parseTraccar(devices, positions);
  }
  if (provider === "gpswox") {
    const url = join(base, "api/get_devices");
    url.searchParams.set("lang", "en");
    url.searchParams.set("user_api_hash", key);
    const body = await getJson(url);
    if (!Array.isArray(body)) throw new GpsFailure(body && typeof body === "object" && "status" in body ? "denied" : "badAnswer");
    return parseGpswox(body);
  }
  // Wialon: log in with the token, then list the units with their last position
  const login = join(base, "wialon/ajax.html");
  login.searchParams.set("svc", "token/login");
  login.searchParams.set("params", JSON.stringify({ token: key }));
  const session = (await getJson(login)) as { eid?: string; error?: number };
  if (!session?.eid) throw new GpsFailure(session?.error ? "denied" : "badAnswer");
  const search = join(base, "wialon/ajax.html");
  search.searchParams.set("svc", "core/search_items");
  search.searchParams.set("sid", session.eid);
  search.searchParams.set(
    "params",
    JSON.stringify({ spec: { itemsType: "avl_unit", propName: "sys_name", propValueMask: "*", sortType: "sys_name" }, force: 1, flags: 1 | 256 | 1024, from: 0, to: 0 }),
  );
  return parseWialon(await getJson(search));
}

const cache = new Map<string, { at: number; result: GpsResult }>();

/**
 * The GPS boxes of an agency with their last position. The caller has already
 * checked the user belongs to the agency. Uses the service role only to read the
 * key from the vault; the key never leaves the server.
 */
export async function loadGpsUnits(agencyId: string, options: { fresh?: boolean } = {}): Promise<GpsResult> {
  const hit = cache.get(agencyId);
  if (!options.fresh && hit && Date.now() - hit.at < CACHE_MS) return hit.result;

  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch {
    // Server key missing on this deployment: behave as "not connected" instead of crashing
    return { ok: false, error: "notConfigured" };
  }
  const { data: cfg } = await admin.from("gps_integrations").select("provider, api_url, username, secret_id").eq("agency_id", agencyId).maybeSingle();
  if (!cfg) return { ok: false, error: "notConfigured" };
  const base = normalizeGpsUrl(cfg.api_url);
  if (!base || base === "invalid") return { ok: false, error: "badAddress" };
  const { data: key } = cfg.secret_id ? await admin.rpc("gps_get_secret", { p_agency: agencyId }) : { data: null };
  if (!key) return { ok: false, error: "noKey" };

  let result: GpsResult;
  try {
    const units = await readProvider(cfg.provider as GpsProvider, base, cfg.username, key);
    result = { ok: true, units, at: new Date().toISOString() };
    await admin.from("gps_integrations").update({ last_ok_at: result.at, last_error: null }).eq("agency_id", agencyId);
  } catch (e) {
    const code: GpsError = e instanceof GpsFailure ? e.code : "badAnswer";
    result = { ok: false, error: code };
    await admin.from("gps_integrations").update({ last_error: code }).eq("agency_id", agencyId);
  }
  cache.set(agencyId, { at: Date.now(), result });
  return result;
}

/** Settings changed: forget the cached answer. */
export function forgetGpsCache(agencyId: string) {
  cache.delete(agencyId);
}
