const TMDB_BASE = "https://api.themoviedb.org/3";

function token(): string | undefined {
  const value = process.env.TMDB_API_KEY?.trim();
  return value || undefined;
}

export function hasTmdbKey(): boolean {
  return Boolean(token());
}

export async function tmdbFetch(path: string, params: Record<string, string> = {}) {
  const key = token();
  if (!key) return null;
  const search = new URLSearchParams({ language: "en-US", ...params });
  const headers: Record<string, string> = { Accept: "application/json" };
  if (key.startsWith("eyJ")) headers.Authorization = `Bearer ${key}`;
  else search.set("api_key", key);
  return fetch(`${TMDB_BASE}/${path}?${search}`, { headers, cache: "no-store" });
}

export function tmdbPoster(path: string | null | undefined, size = "w342"): string | undefined {
  return path ? `https://image.tmdb.org/t/p/${size}${path}` : undefined;
}

export function yearFrom(date?: string | null): number | undefined {
  if (!date) return undefined;
  const year = Number.parseInt(date.slice(0, 4), 10);
  return Number.isNaN(year) ? undefined : year;
}
