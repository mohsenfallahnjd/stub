export type WatchStatus = "candidate" | "queue" | "watching" | "paused" | "watched";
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
  pageUrl?: string;
  status: WatchStatus;
  favorite?: boolean;
  season?: number;
  episode?: number;
  progressPercent?: number;
  /** Playback position in seconds, from Bamabin. */
  progressSeconds?: number;
  /** Title runtime in seconds, from Bamabin playback. */
  durationSeconds?: number;
  watchedAt?: string;
  updatedAt: string;
  episodes?: EpisodeProgress[];
};

export type EpisodeProgress = {
  season: number;
  episode: number;
  state: "watched" | "viewing";
  progressPercent?: number;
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
  bamabinUsername: string;
  bamabinDbPath: string;
  /** Bamabin post ids removed from Filmmark; shelves/sync must not re-import them. */
  dismissedBamabinIds?: number[];
};

export type BamabinDevice = {
  type: string;
  name: string;
  isCurrent: boolean;
  label: string;
};

export type CatalogTitle = {
  bamabinId?: number;
  kind: MediaKind;
  title: string;
  year?: number;
  posterUrl?: string;
  overview?: string;
  imdbRating?: number;
  pageUrl?: string;
};

export type CastMember = {
  id: number;
  name: string;
  avatarUrl?: string;
  pageUrl?: string;
};

export type PersonDetail = {
  id: number;
  name: string;
  avatarUrl?: string;
  pageUrl?: string;
  filmography: CatalogTitle[];
};

export type TitleDetail = {
  id: number;
  kind: MediaKind;
  title: string;
  faTitle?: string;
  year?: number;
  posterUrl?: string;
  backdropUrl?: string;
  overview?: string;
  overviewFa?: string;
  imdbId?: string;
  imdbRating?: number;
  imdbVotes?: number;
  rotten?: string;
  metacritic?: string;
  runtime?: string;
  age?: string;
  statusText?: string;
  updateText?: string;
  countries: string[];
  languages: string[];
  networks: string[];
  cast: CastMember[];
  related: CatalogTitle[];
  likePercent?: number;
  pageUrl?: string;
  season?: number;
  episode?: number;
  watchProgress?: number;
  watchSeconds?: number;
  durationSeconds?: number;
  seasons: { season: number; episodes: number[] }[];
  accessLimited?: boolean;
  catalogSize?: string;
};
