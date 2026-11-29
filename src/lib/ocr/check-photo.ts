/**
 * An ID photo must really be a photo before it is read: allowed type, a sane
 * size, and the first bytes of the file match an image format (a renamed PDF,
 * a script or a huge file is refused before anything else touches it).
 */
export const ID_PHOTO_MAX_BYTES = 20 * 1024 * 1024;
const MIN_BYTES = 2 * 1024;

const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", ""]);

function startsWith(bytes: Uint8Array, sig: number[], offset = 0): boolean {
  return sig.every((b, i) => bytes[offset + i] === b);
}

/** Which image format the bytes are, or null. */
export function sniffImage(bytes: Uint8Array): "jpeg" | "png" | "webp" | "heic" | null {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "jpeg";
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "png";
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)) return "webp";
  // ISO base media "ftyp" box with a HEIF brand (iPhone photos)
  if (startsWith(bytes, [0x66, 0x74, 0x79, 0x70], 4)) {
    const brand = String.fromCharCode(...bytes.slice(8, 12));
    if (["heic", "heix", "hevc", "heim", "heis", "mif1", "msf1"].includes(brand)) return "heic";
  }
  return null;
}

export type PhotoCheck = { ok: true } | { ok: false; reason: "type" | "size" };

export async function checkIdPhoto(file: Blob): Promise<PhotoCheck> {
  if (!ALLOWED_TYPES.has(file.type)) return { ok: false, reason: "type" };
  if (file.size < MIN_BYTES || file.size > ID_PHOTO_MAX_BYTES) return { ok: false, reason: "size" };
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  return sniffImage(head) ? { ok: true } : { ok: false, reason: "type" };
}
