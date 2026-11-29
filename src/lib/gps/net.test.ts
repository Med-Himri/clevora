import { describe, expect, it } from "vitest";
import { isPublicAddress } from "./net";

describe("isPublicAddress", () => {
  it("allows public addresses", () => {
    expect(isPublicAddress("41.92.3.4")).toBe(true);
    expect(isPublicAddress("2a01:4f8::1")).toBe(true);
  });
  it("refuses the local network, loopback and cloud metadata", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.1.10", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "not-an-ip"]) {
      expect(isPublicAddress(ip), ip).toBe(false);
    }
  });
});
