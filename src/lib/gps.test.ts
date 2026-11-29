import { describe, expect, it } from "vitest";
import { normalizeGpsUrl } from "./gps";

describe("normalizeGpsUrl", () => {
  it("accepts an IP address with a port (http)", () => {
    expect(normalizeGpsUrl("41.92.3.4:8080")).toBe("http://41.92.3.4:8080/");
    expect(normalizeGpsUrl("http://41.92.3.4:8080/login")).toBe("http://41.92.3.4:8080/login");
  });
  it("accepts a domain (https by default)", () => {
    expect(normalizeGpsUrl("gpsmaster.ma")).toBe("https://gpsmaster.ma/");
    expect(normalizeGpsUrl(" https://track.example.com/#/login ")).toBe("https://track.example.com/#/login");
  });
  it("is empty when nothing is typed", () => {
    expect(normalizeGpsUrl("   ")).toBeNull();
  });
  it("refuses logins, passwords and other schemes", () => {
    expect(normalizeGpsUrl("http://admin:secret@41.92.3.4:8080")).toBe("invalid");
    expect(normalizeGpsUrl("javascript:alert(1)")).toBe("invalid");
    expect(normalizeGpsUrl("ftp://41.92.3.4")).toBe("invalid");
    expect(normalizeGpsUrl("not a url")).toBe("invalid");
    expect(normalizeGpsUrl("gpsmaster")).toBe("invalid");
  });
});
