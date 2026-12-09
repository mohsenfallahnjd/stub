export type WatchStatus = "queue" | "watching" | "watched";
export type MediaKind = "movie" | "series";

export type LibraryItem = {
  id: string;
  kind: MediaKind;
  title: string;
  faTitle?: string;
  year?: number;
  posterUrl?: string;
  overview?: string;
  imdbId?: string;
  imdbRating?: number;
  tmdbId?: number;
  bamabinId?: number;
  funMunId?: string;
  pageUrl?: string;
  status: WatchStatus;
  season?: number;
  episode?: number;
  progressPercent?: number;
  watchedAt?: string;
  updatedAt: string;
};

export type SearchHit = {
  key: string;
  kind: MediaKind;
  title: string;
  faTitle?: string;
  year?: number;
  posterUrl?: string;
  overview?: string;
  imdbId?: string;
  imdbRating?: number;
  tmdbId?: number;
  bamabinId?: number;
  pageUrl?: string;
  source: "tmdb" | "bamabin";
};

export type AppSettings = {
  bamabinApiBase: string;
  bamabinToken: string;
  bamabinDbPath: string;
  funMunUrl: string;
  funMunToken: string;
};
