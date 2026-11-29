import { describe, expect, it } from "vitest";
import { matchUnits, parseGpswox, parseTraccar, parseWialon } from "./providers";

describe("GPS platforms", () => {
  it("Traccar: devices + positions, knots to km/h", () => {
    const units = parseTraccar(
      [
        { id: 7, name: "Dacia Logan 12345-A-6", uniqueId: "359633100000001", status: "online", lastUpdate: "2026-11-29T10:00:00Z" },
        { id: 8, name: "Clio", uniqueId: "359633100000002", status: "offline" },
      ],
      [{ deviceId: 7, latitude: 33.5731, longitude: -7.5898, speed: 27, course: 90, fixTime: "2026-11-29T10:00:00.000+00:00" }],
    );
    expect(units[0]).toMatchObject({ id: "7", imei: "359633100000001", lat: 33.5731, lng: -7.5898, speedKmh: 50, online: true, at: "2026-11-29T10:00:00.000Z" });
    expect(units[1]).toMatchObject({ id: "8", lat: null, lng: null, online: false });
  });

  it("GPSWox: groups of items, imei and plate in device_data", () => {
    const units = parseGpswox([
      { id: 0, title: "Groupe", items: [{ id: 15, name: "Logan", online: "online", lat: "34.0209", lng: "-6.8416", speed: 62, course: 180, time: "29-11-2026 10:22:33", device_data: { imei: "8612", plate_number: "12345-A-6" } }] },
    ]);
    expect(units).toEqual([
      { id: "15", name: "Logan", imei: "8612", plate: "12345-A-6", lat: 34.0209, lng: -6.8416, speedKmh: 62, course: 180, at: "2026-11-29T10:22:33.000Z", online: true },
    ]);
  });

  it("Wialon: last position in pos (x = longitude, y = latitude, t = seconds)", () => {
    const units = parseWialon({ items: [{ id: 401, nm: "23456-B-6 Sandero", uid: "777", netconn: 0, pos: { x: -9.598, y: 30.427, s: 0, c: 10, t: 1795000000 } }] });
    expect(units[0]).toMatchObject({ id: "401", name: "23456-B-6 Sandero", imei: "777", lat: 30.427, lng: -9.598, speedKmh: 0, online: false });
    expect(units[0].at).toBe(new Date(1795000000 * 1000).toISOString());
  });

  it("ignores junk and 0,0 positions", () => {
    expect(parseTraccar("nope", null)).toEqual([]);
    expect(parseGpswox([{ items: [{ id: 1, lat: 0, lng: 0 }] }])[0]).toMatchObject({ lat: null, lng: null });
  });

  it("matches boxes to cars: the box number first, then the plate", () => {
    const units = parseGpswox([{ items: [
      { id: 1, name: "Logan 12345-A-6", device_data: { imei: "111" } },
      { id: 2, name: "Box 2", device_data: { imei: "222", plate_number: "23456 B 6" } },
      { id: 3, name: "Box 3", device_data: { imei: "333" } },
    ] }]);
    const m = matchUnits(
      [
        { id: "logan", plate: "12345-A-6", gps_device_id: null },
        { id: "sandero", plate: "23456-B-6", gps_device_id: null },
        { id: "clio", plate: "34567-A-1", gps_device_id: "333" },
        { id: "kia", plate: "66778-B-1", gps_device_id: null },
      ],
      units,
    );
    expect(m.get("logan")?.id).toBe("1");
    expect(m.get("sandero")?.id).toBe("2");
    expect(m.get("clio")?.id).toBe("3");
    expect(m.has("kia")).toBe(false);
  });
});
