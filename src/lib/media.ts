import type { LibraryItem, MediaKind, TitleDetail, WatchStatus } from "./types";

export function hasPersian(value: string): boolean {
  return /[\u0600-\u06FF]/.test(value);
}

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

/** Bamabin sometimes serves cast art from irantel.top; the same path works on bamabin.com. */
export function normalizeBamabinImageUrl(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    const parsed = new URL(url);
    if (parsed.hostname === "irantel.top" || parsed.hostname === "www.irantel.top") {
      parsed.hostname = "bamabin.com";
      return parsed.toString();
    }
    return url;
  } catch {
    return undefined;
  }
}

export function posterProxy(url: string | undefined): string | undefined {
  const normalized = normalizeBamabinImageUrl(url);
  if (!normalized) return undefined;
  try {
    if (!IMAGE_HOSTS.has(new URL(normalized).hostname)) return undefined;
  } catch {
    return undefined;
  }
  return `/api/image?url=${encodeURIComponent(normalized)}`;
}

function isBamabinSite(hostname: string): boolean {
  return hostname === "bamabin.com" || hostname === "www.bamabin.com";
}

export function publicPageUrl(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    const parsed = new URL(url);
    if (!isBamabinSite(parsed.hostname)) return undefined;
    if (parsed.pathname.startsWith("/movies/") || parsed.pathname.startsWith("/series/")) {
      return parsed.toString();
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export function actorPageUrl(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    const parsed = new URL(url);
    if (!isBamabinSite(parsed.hostname)) return undefined;
    if (parsed.pathname.startsWith("/actor/")) return parsed.toString();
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

export function formatDeviceLabel(type: string, name: string): string {
  const clean = name.trim().replace(/^,\s*/, "");
  const kind =
    type === "tV"
      ? "Android TV"
      : type === "android"
        ? "Android"
        : type === "web"
          ? "Browser"
          : type === "unknown" || !type
            ? "Device"
            : type;
  if (clean) return `${clean} · ${kind}`;
  return kind;
}

export function formatCatalogSize(
  detail: Pick<TitleDetail, "kind" | "seasons" | "runtime" | "accessLimited">,
): string | undefined {
  if (detail.kind === "movie") {
    return detail.runtime ? `Film · ${detail.runtime}` : "Film";
  }
  if (detail.seasons.length > 0) {
    const episodes = detail.seasons.reduce((sum, season) => sum + season.episodes.length, 0);
    const seasons =
      detail.seasons.length === 1
        ? "1 season"
        : `${detail.seasons.length} seasons`;
    return `${seasons} · ${episodes} episodes`;
  }
  if (detail.accessLimited) {
    return detail.runtime
      ? `Series · ~${detail.runtime} per episode (full list after device limit)`
      : "Series · episode list unlocks after clearing the device limit";
  }
  return detail.runtime ? `Series · ~${detail.runtime} per episode` : "Series";
}

export function libraryWatchProof(item: LibraryItem): boolean {
  if (item.status === "candidate") return true;
  if (item.status === "paused") return true;
  if (item.status === "watched") return true;
  if (item.status !== "watching") return false;
  if (item.kind === "movie") {
    return item.progressPercent != null && item.progressPercent < 100;
  }
  if (item.episodes?.some((episode) => episode.state === "viewing" || episode.state === "watched")) {
    return true;
  }
  if (item.progressPercent != null && item.progressPercent < 95) return true;
  return false;
}
