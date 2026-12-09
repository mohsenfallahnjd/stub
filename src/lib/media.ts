import type { MediaKind, WatchStatus } from "./types";

export function decodeText(value: string): string {
  return value
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

const catalogTypePrefix = /^(?:انیمه|انیمیشن|مستند|تئاتر|سریال|فیلم)\s+/u;

export function cleanCatalogTitle(title: string): string {
  const decoded = decodeText(title)
    .replace(/^دانلود\s+(انیمیشن\s+)?(سریال(?:ی)?|فیلم)\s+/u, "")
    .replace(/^دانلود\s+/u, "")
    .trim();
  const stripped = decoded.replace(catalogTypePrefix, "").trim();
  if (stripped && /[A-Za-z]/.test(stripped)) return stripped;
  return decoded;
}

export function asKind(value: string | undefined): MediaKind {
  return value === "series" || value === "tv" ? "series" : "movie";
}

export const IMAGE_HOSTS = new Set([
  "image.tmdb.org",
  "bamabin.com",
  "www.bamabin.com",
  "api.teamworlkapi.top",
]);

export function posterProxy(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    if (!IMAGE_HOSTS.has(new URL(url).hostname)) return undefined;
  } catch {
    return undefined;
  }
  return `/api/image?url=${encodeURIComponent(url)}`;
}

export function publicPageUrl(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    const parsed = new URL(url);
    if (parsed.hostname !== "bamabin.com" && parsed.hostname !== "www.bamabin.com") return undefined;
    if (parsed.pathname.startsWith("/movies/") || parsed.pathname.startsWith("/series/")) {
      return parsed.toString();
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export function rankStatus(status: WatchStatus): number {
  if (status === "watched") return 4;
  if (status === "paused") return 3;
  if (status === "watching") return 2;
  if (status === "candidate") return 1;
  return 0;
}
