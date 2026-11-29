import { describe, expect, it } from "vitest";
import { checkIdPhoto, ID_PHOTO_MAX_BYTES, sniffImage } from "./check-photo";

const pad = (head: number[], size = 4096) => {
  const b = new Uint8Array(size);
  b.set(head);
  return b;
};

describe("ID photo check", () => {
  it("recognises real image formats from their first bytes", () => {
    expect(sniffImage(pad([0xff, 0xd8, 0xff, 0xe0]))).toBe("jpeg");
    expect(sniffImage(pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe("png");
    expect(sniffImage(pad([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]))).toBe("webp");
    expect(sniffImage(pad([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63]))).toBe("heic");
    expect(sniffImage(pad([0x25, 0x50, 0x44, 0x46]))).toBeNull(); // %PDF
  });

  it("accepts a photo", async () => {
    expect(await checkIdPhoto(new Blob([pad([0xff, 0xd8, 0xff, 0xe0])], { type: "image/jpeg" }))).toEqual({ ok: true });
  });

  it("refuses a file renamed as a photo, another type, or a bad size", async () => {
    expect(await checkIdPhoto(new Blob([pad([0x25, 0x50, 0x44, 0x46])], { type: "image/jpeg" }))).toEqual({ ok: false, reason: "type" });
    expect(await checkIdPhoto(new Blob([pad([0xff, 0xd8, 0xff])], { type: "application/pdf" }))).toEqual({ ok: false, reason: "type" });
    expect(await checkIdPhoto(new Blob([new Uint8Array(100)], { type: "image/jpeg" }))).toEqual({ ok: false, reason: "size" });
    const huge = { type: "image/jpeg", size: ID_PHOTO_MAX_BYTES + 1, slice: () => new Blob() } as unknown as Blob;
    expect(await checkIdPhoto(huge)).toEqual({ ok: false, reason: "size" });
  });
});
