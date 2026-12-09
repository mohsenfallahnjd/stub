import type { MediaKind } from "./types";

export function decodeText(value: string): string {
  return value
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

export function cleanCatalogTitle(title: string): string {
  return decodeText(title)
    .replace(/^دانلود\s+(انیمیشن\s+)?(سریال(?:ی)?|فیلم)\s+/u, "")
    .replace(/^دانلود\s+/u, "")
    .trim();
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

export function rankStatus(status: "queue" | "watching" | "paused" | "watched"): number {
  if (status === "watched") return 3;
  if (status === "paused") return 2;
  if (status === "watching") return 1;
  return 0;
}
