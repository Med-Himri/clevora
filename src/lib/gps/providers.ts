/**
 * GPS platforms Parcolia can read: Traccar, GPSWox and Wialon (the systems most
 * white-label GPS platforms such as « GPS Master » are built on). Each answer is
 * turned into the same simple list of units (one per GPS box).
 * Pure parsing here; the network calls are in ./server.ts.
 */

export const GPS_PROVIDERS = ["traccar", "gpswox", "wialon"] as const;
export type GpsProvider = (typeof GPS_PROVIDERS)[number];

export type GpsUnit = {
  /** The platform's own id for the box */
  id: string;
  name: string;
  imei: string | null;
  plate: string | null;
  lat: number | null;
  lng: number | null;
  speedKmh: number | null;
  course: number | null;
  /** Time of the last position (ISO) */
  at: string | null;
  online: boolean | null;
};

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : typeof v === "number" ? String(v) : null);
const num = (v: unknown): number | null => {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};
const coord = (lat: unknown, lng: unknown): { lat: number | null; lng: number | null } => {
  const a = num(lat);
  const b = num(lng);
  // 0,0 means "no position yet" on these platforms
  if (a === null || b === null || Math.abs(a) > 90 || Math.abs(b) > 180 || (a === 0 && b === 0)) return { lat: null, lng: null };
  return { lat: a, lng: b };
};
const iso = (v: unknown): string | null => {
  if (typeof v === "number" && v > 0) return new Date(v < 1e12 ? v * 1000 : v).toISOString();
  const s = str(v);
  if (!s) return null;
  // "29-11-2026 10:22:33" (day first)
  const m = /^(\d{2})-(\d{2})-(\d{4})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(s);
  if (m) return new Date(`${m[3]}-${m[2]}-${m[1]}T${m[4]}:${m[5]}:${m[6] ?? "00"}Z`).toISOString();
  const t = Date.parse(s.includes("T") || s.includes("Z") ? s : s.replace(" ", "T") + "Z");
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
};

/** Traccar: GET /api/devices + GET /api/positions (speed in knots). */
export function parseTraccar(devices: unknown, positions: unknown): GpsUnit[] {
  const byDevice = new Map<string, Obj>();
  for (const p of arr(positions)) {
    const o = obj(p);
    const id = str(o.deviceId);
    if (id) byDevice.set(id, o);
  }
  return arr(devices).flatMap((d) => {
    const o = obj(d);
    const id = str(o.id);
    if (!id) return [];
    const p = byDevice.get(id) ?? {};
    const knots = num(p.speed);
    const attrs = obj(o.attributes);
    return [
      {
        id,
        name: str(o.name) ?? id,
        imei: str(o.uniqueId),
        plate: str(attrs.plate) ?? str(attrs.licensePlate),
        ...coord(p.latitude, p.longitude),
        speedKmh: knots === null ? null : Math.round(knots * 1.852),
        course: num(p.course),
        at: iso(p.fixTime ?? p.deviceTime ?? o.lastUpdate),
        online: o.status === "online" ? true : o.status === "offline" ? false : null,
      },
    ];
  });
}

/** GPSWox: GET /api/get_devices?user_api_hash=… → groups with items. */
export function parseGpswox(body: unknown): GpsUnit[] {
  const groups = arr(body);
  const items = groups.flatMap((g) => {
    const o = obj(g);
    return Array.isArray(o.items) ? o.items : [g];
  });
  return items.flatMap((it) => {
    const o = obj(it);
    const id = str(o.id);
    if (!id) return [];
    const data = obj(o.device_data);
    return [
      {
        id,
        name: str(o.name) ?? id,
        imei: str(data.imei) ?? str(o.imei),
        plate: str(data.plate_number) ?? str(o.plate_number),
        ...coord(o.lat, o.lng),
        speedKmh: num(o.speed),
        course: num(o.course),
        at: iso(o.timestamp ?? o.time),
        online: o.online === "online" || o.online === true ? true : o.online === "offline" || o.online === false ? false : null,
      },
    ];
  });
}

/** Wialon: core/search_items (flags base + unique id + last position). */
export function parseWialon(body: unknown): GpsUnit[] {
  return arr(obj(body).items).flatMap((it) => {
    const o = obj(it);
    const id = str(o.id);
    if (!id) return [];
    const pos = obj(o.pos);
    return [
      {
        id,
        name: str(o.nm) ?? id,
        imei: str(o.uid),
        plate: null,
        ...coord(pos.y, pos.x),
        speedKmh: num(pos.s),
        course: num(pos.c),
        at: iso(pos.t),
        online: typeof o.netconn === "number" ? o.netconn === 1 : null,
      },
    ];
  });
}

/** Plates and box numbers compared the same way: letters and digits only, uppercase. */
export function normKey(v: string | null | undefined): string {
  return (v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/**
 * Which GPS box is in which car: the box number typed on the car (IMEI, id or
 * name on the platform) first, otherwise the car's plate found in the box's name or plate.
 */
export function matchUnits<C extends { id: string; plate: string; gps_device_id: string | null }>(cars: C[], units: GpsUnit[]): Map<string, GpsUnit> {
  const out = new Map<string, GpsUnit>();
  const used = new Set<string>();
  for (const c of cars) {
    const want = normKey(c.gps_device_id);
    if (!want) continue;
    const u = units.find((x) => !used.has(x.id) && [x.imei, x.id, x.name].some((k) => normKey(k) === want));
    if (u) {
      out.set(c.id, u);
      used.add(u.id);
    }
  }
  for (const c of cars) {
    if (out.has(c.id)) continue;
    const plate = normKey(c.plate);
    if (plate.length < 4) continue;
    const u = units.find((x) => !used.has(x.id) && (normKey(x.plate) === plate || normKey(x.name).includes(plate)));
    if (u) {
      out.set(c.id, u);
      used.add(u.id);
    }
  }
  return out;
}
