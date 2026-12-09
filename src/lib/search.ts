import { tmdbFetch, tmdbPoster, yearFrom } from "./tmdb";
import type { SearchHit } from "./types";

type MovieRow = {
  id: number;
  title?: string;
  original_title?: string;
  overview?: string;
  poster_path?: string | null;
  release_date?: string;
  vote_average?: number;
};

type SeriesRow = {
  id: number;
  name?: string;
  original_name?: string;
  overview?: string;
  poster_path?: string | null;
  first_air_date?: string;
  vote_average?: number;
};

function rating(value?: number): number | undefined {
  if (value == null || value <= 0) return undefined;
  return Math.round(value * 10) / 10;
}

export async function searchTmdb(query: string): Promise<SearchHit[]> {
  const [moviesRes, seriesRes] = await Promise.all([
    tmdbFetch("search/movie", { query }),
    tmdbFetch("search/tv", { query }),
  ]);

  const hits: SearchHit[] = [];

  if (moviesRes?.ok) {
    const data = (await moviesRes.json()) as { results?: MovieRow[] };
    for (const row of (data.results ?? []).slice(0, 6)) {
      hits.push({
        key: `tmdb:movie:${row.id}`,
        kind: "movie",
        title: row.title || "Untitled",
        faTitle: row.original_title && row.original_title !== row.title ? row.original_title : undefined,
        year: yearFrom(row.release_date),
        posterUrl: tmdbPoster(row.poster_path),
        overview: row.overview?.slice(0, 160),
        imdbRating: rating(row.vote_average),
        tmdbId: row.id,
        source: "tmdb",
      });
    }
  }

  if (seriesRes?.ok) {
    const data = (await seriesRes.json()) as { results?: SeriesRow[] };
    for (const row of (data.results ?? []).slice(0, 6)) {
      hits.push({
        key: `tmdb:series:${row.id}`,
        kind: "series",
        title: row.name || "Untitled",
        faTitle: row.original_name && row.original_name !== row.name ? row.original_name : undefined,
        year: yearFrom(row.first_air_date),
        posterUrl: tmdbPoster(row.poster_path),
        overview: row.overview?.slice(0, 160),
        imdbRating: rating(row.vote_average),
        tmdbId: row.id,
        source: "tmdb",
      });
    }
  }

  return hits;
}
