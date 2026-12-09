import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { promisify } from "node:util";
import { asKind, cleanCatalogTitle, decodeText, publicPageUrl } from "./media";
import type { LibraryItem, MediaKind, SearchHit, WatchStatus } from "./types";

type LocalWatch = {
  id: number;
  season?: number;
  episode?: number;
  progressPercent?: number;
  watchedAt?: string;
  movieMarked: boolean;
  seriesTouched: boolean;
};

type BamabinPost = {
  id?: number;
  title?: string;
  fa_title?: string;
  years?: number[];
  imdb_rate?: string;
  imdb_id?: string;
  type?: string;
  thumbnail?: string;
  en_summary?: string;
  summary?: string;
  link?: string;
  movie_status?: string;
};

function stamp(ms: number | undefined): string | undefined {
  if (!ms || ms < 1_000_000_000_000) return undefined;
  const date = new Date(ms);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

const execFileAsync = promisify(execFile);

async function sqliteJson<T>(dbPath: string, sql: string): Promise<T[]> {
  const { stdout } = await execFileAsync("sqlite3", ["-json", dbPath, sql]);
  if (!stdout.trim()) return [];
  return JSON.parse(stdout) as T[];
}

export async function readLocalWatches(dbPath: string): Promise<LocalWatch[]> {
  if (!existsSync(dbPath)) return [];
  try {
    const movies = await sqliteJson<{ id: number; time: number }>(
      dbPath,
      "SELECT id, time FROM WatchedMovie",
    );
    const episodes = await sqliteJson<{ id: number; season: number; episode: number; time: number }>(
      dbPath,
      "SELECT id, season, episode, time FROM WatchedEpisode",
    );
    const watching = await sqliteJson<{
      id: number;
      season: number;
      episode: number;
      time: number;
      duration: number;
    }>(dbPath, "SELECT id, season, episode, time, duration FROM WatchingEpisode");

    const map = new Map<number, LocalWatch>();
    const touch = (id: number) => {
      const row = map.get(id) ?? { id, movieMarked: false, seriesTouched: false };
      map.set(id, row);
      return row;
    };

    for (const movie of movies) {
      const row = touch(movie.id);
      row.movieMarked = true;
      const at = stamp(movie.time);
      if (at && (!row.watchedAt || at > row.watchedAt)) row.watchedAt = at;
    }

    for (const episode of episodes) {
      const row = touch(episode.id);
      row.seriesTouched = true;
      const at = stamp(episode.time);
      if (at && (!row.watchedAt || at > row.watchedAt)) row.watchedAt = at;
      if (episode.season > 0 || episode.episode > 0) {
        const newer =
          (episode.season ?? 0) > (row.season ?? 0) ||
          ((episode.season ?? 0) === (row.season ?? 0) && (episode.episode ?? 0) >= (row.episode ?? 0));
        if (newer) {
          row.season = episode.season;
          row.episode = episode.episode;
          row.progressPercent = 100;
        }
      }
    }

    for (const row of watching) {
      const item = touch(row.id);
      item.seriesTouched = true;
      const percent =
        row.duration > 0 ? Math.max(0, Math.min(100, Math.round((row.time / row.duration) * 100))) : undefined;
      const newer =
        (row.season ?? 0) > (item.season ?? 0) ||
        ((row.season ?? 0) === (item.season ?? 0) && (row.episode ?? 0) >= (item.episode ?? 0));
      if (newer || item.season == null) {
        if (row.season > 0 || row.episode > 0) {
          item.season = row.season;
          item.episode = row.episode;
        }
        if (percent != null) item.progressPercent = percent;
      }
    }

    return [...map.values()];
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not read Bamabin database";
    throw new Error(message);
  }
}

async function fetchPost(apiBase: string, id: number, token: string): Promise<BamabinPost | null> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${apiBase.replace(/\/$/, "")}/post/${id}`, {
    headers,
    cache: "no-store",
  });
  if (!response.ok) return null;
  const body = (await response.json()) as { status?: boolean; result?: BamabinPost };
  if (!body.status || !body.result?.id) return null;
  return body.result;
}

function toItem(post: BamabinPost, local: LocalWatch | undefined, now: string): LibraryItem {
  const kind: MediaKind = asKind(post.type);
  const finished = post.movie_status === "finished" || post.movie_status === "ended";
  let status: WatchStatus = "watching";
  if (kind === "movie" && local?.movieMarked) status = "watched";
  else if (kind === "series" && finished && (local?.progressPercent ?? 0) >= 95) status = "watched";
  else if (!local) status = "queue";

  const rating = Number.parseFloat(post.imdb_rate ?? "");
  const overview = decodeText((post.en_summary || post.summary || "").replace(/<[^>]+>/g, "")).trim();

  return {
    id: `bamabin:${post.id}`,
    kind,
    title: cleanCatalogTitle(post.title || post.fa_title || "Untitled"),
    faTitle: post.fa_title || undefined,
    year: post.years?.[0],
    posterUrl: post.thumbnail,
    overview: overview.slice(0, 280) || undefined,
    imdbId: post.imdb_id || undefined,
    imdbRating: Number.isFinite(rating) && rating > 0 ? rating : undefined,
    bamabinId: post.id,
    pageUrl: publicPageUrl(post.link),
    status,
    season: kind === "series" ? local?.season : undefined,
    episode: kind === "series" ? local?.episode : undefined,
    progressPercent: local?.progressPercent,
    watchedAt: local?.watchedAt,
    updatedAt: local?.watchedAt || now,
  };
}

export async function syncBamabinLibrary(options: {
  apiBase: string;
  token: string;
  dbPath: string;
}): Promise<{ items: LibraryItem[]; missing: number[] }> {
  const local = await readLocalWatches(options.dbPath);
  const now = new Date().toISOString();
  const items: LibraryItem[] = [];
  const missing: number[] = [];

  for (const watch of local) {
    const post = await fetchPost(options.apiBase, watch.id, options.token);
    if (!post) {
      missing.push(watch.id);
      continue;
    }
    items.push(toItem(post, watch, now));
  }

  return { items, missing };
}

type SearchRow = {
  id: number;
  title?: string;
  fa_title?: string;
  years?: number[];
  imdb_rate?: string;
  imdb_id?: string;
  type?: string;
  thumbnail?: string;
  summary?: string;
  link?: string;
};

export async function searchBamabin(apiBase: string, query: string): Promise<SearchHit[]> {
  const url = new URL(`${apiBase.replace(/\/$/, "")}/search`);
  url.searchParams.set("s", query);
  const response = await fetch(url, { headers: { Accept: "application/json" }, cache: "no-store" });
  if (!response.ok) return [];
  const body = (await response.json()) as { status?: boolean; result?: SearchRow[] };
  if (!body.status || !Array.isArray(body.result)) return [];

  return body.result.slice(0, 8).map((row) => {
    const rating = Number.parseFloat(row.imdb_rate ?? "");
    return {
      key: `bamabin:${row.id}`,
      kind: asKind(row.type),
      title: cleanCatalogTitle(row.title || row.fa_title || "Untitled"),
      faTitle: row.fa_title || undefined,
      year: row.years?.[0],
      posterUrl: row.thumbnail,
      overview: row.summary ? decodeText(row.summary.replace(/<[^>]+>/g, "")).slice(0, 160) : undefined,
      imdbId: row.imdb_id || undefined,
      imdbRating: Number.isFinite(rating) && rating > 0 ? rating : undefined,
      bamabinId: row.id,
      pageUrl: publicPageUrl(row.link),
      source: "bamabin" as const,
    };
  });
}
