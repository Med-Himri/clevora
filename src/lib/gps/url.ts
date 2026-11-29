/**
 * The GPS platform address typed in Paramètres, made safe to open:
 *   "41.92.3.4:8080"          → "http://41.92.3.4:8080/"
 *   "gpsmaster.ma/login"      → "https://gpsmaster.ma/login"
 *   "http://user:pw@host"     → "invalid" (never a login or password in the address)
 *   "javascript:…", "ftp://…" → "invalid"
 * Returns null when empty.
 */
export function normalizeGpsUrl(input: string): string | null | "invalid" {
  const raw = input.trim();
  if (!raw) return null;
  if (raw.length > 300 || /\s/.test(raw)) return "invalid";
  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw);
  if (/^[a-z][a-z0-9+.-]*:(?!\/\/|\d)/i.test(raw)) return "invalid"; // javascript:, data:, mailto:…
  // An IP address is usually served without https
  const isIp = /^(\d{1,3}\.){3}\d{1,3}(:\d+)?(\/|$)/.test(raw);
  let url: URL;
  try {
    url = new URL(hasScheme ? raw : `${isIp ? "http" : "https"}://${raw}`);
  } catch {
    return "invalid";
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return "invalid";
  if (url.username || url.password) return "invalid";
  if (!url.hostname || !/^[a-z0-9.-]+$/i.test(url.hostname) || !url.hostname.includes(".") && url.hostname !== "localhost") return "invalid";
  return url.toString();
}
