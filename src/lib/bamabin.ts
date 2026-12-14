import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { promisify } from "node:util";
import {
	asKind,
	cleanCatalogTitle,
	decodeText,
	formatCatalogSize,
	formatDeviceLabel,
	actorPageUrl,
	normalizeBamabinImageUrl,
	publicPageUrl,
	rankStatus,
} from "./media";

function bamabinImage(value: unknown): string | undefined {
	return typeof value === "string" ? normalizeBamabinImageUrl(value) : undefined;
}
import type {
	BamabinDevice,
	CastMember,
	CatalogTitle,
	EpisodeProgress,
	LibraryItem,
	MediaKind,
	PersonDetail,
	SearchHit,
	WatchStatus,
} from "./types";

type LocalWatch = {
	id: number;
	season?: number;
	episode?: number;
	progressPercent?: number;
	watchedAt?: string;
	movieMarked: boolean;
	seriesTouched: boolean;
	episodes: EpisodeProgress[];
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

function rememberEpisode(row: LocalWatch, mark: EpisodeProgress) {
	const index = row.episodes.findIndex(
		(episode) =>
			episode.season === mark.season && episode.episode === mark.episode,
	);
	if (index < 0) row.episodes.push(mark);
	else row.episodes[index] = mark;
}

function normalizeWatch(row: LocalWatch): LocalWatch {
	if (!row.episodes.length) return row;
	row.episodes = row.episodes.map((episode) => {
		const current =
			episode.season === row.season && episode.episode === row.episode;
		const percent = row.progressPercent ?? episode.progressPercent ?? 100;
		if (current && percent < 95) {
			return { ...episode, state: "viewing", progressPercent: percent };
		}
		return { ...episode, state: "watched", progressPercent: 100 };
	});
	return row;
}

export async function readLocalWatches(dbPath: string): Promise<LocalWatch[]> {
	if (!existsSync(dbPath)) return [];
	try {
		const movies = await sqliteJson<{ id: number; time: number }>(
			dbPath,
			"SELECT id, time FROM WatchedMovie",
		);
		const episodes = await sqliteJson<{
			id: number;
			season: number;
			episode: number;
			time: number;
		}>(dbPath, "SELECT id, season, episode, time FROM WatchedEpisode");
		const watching = await sqliteJson<{
			id: number;
			season: number;
			episode: number;
			time: number;
			duration: number;
		}>(
			dbPath,
			"SELECT id, season, episode, time, duration FROM WatchingEpisode",
		);

		const map = new Map<number, LocalWatch>();
		const touch = (id: number) => {
			const row = map.get(id) ?? {
				id,
				movieMarked: false,
				seriesTouched: false,
				episodes: [],
			};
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
				rememberEpisode(row, {
					season: episode.season,
					episode: episode.episode,
					state: "watched",
					progressPercent: 100,
				});
				const newer =
					(episode.season ?? 0) > (row.season ?? 0) ||
					((episode.season ?? 0) === (row.season ?? 0) &&
						(episode.episode ?? 0) >= (row.episode ?? 0));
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
				row.duration > 0
					? Math.max(
							0,
							Math.min(100, Math.round((row.time / row.duration) * 100)),
						)
					: undefined;
			const newer =
				(row.season ?? 0) > (item.season ?? 0) ||
				((row.season ?? 0) === (item.season ?? 0) &&
					(row.episode ?? 0) >= (item.episode ?? 0));
			if (row.season > 0 || row.episode > 0) {
				rememberEpisode(item, {
					season: row.season,
					episode: row.episode,
					state: percent != null && percent < 95 ? "viewing" : "watched",
					progressPercent: percent,
				});
			}
			if (newer || item.season == null) {
				if (row.season > 0 || row.episode > 0) {
					item.season = row.season;
					item.episode = row.episode;
				}
				if (percent != null) item.progressPercent = percent;
			}
		}

		return [...map.values()].map(normalizeWatch);
	} catch (error) {
		const message =
			error instanceof Error
				? error.message
				: "Could not read Bamabin database";
		throw new Error(message);
	}
}

async function fetchPost(
	apiBase: string,
	id: number,
	token: string,
): Promise<BamabinPost | null> {
	const response = await fetch(`${apiBase.replace(/\/$/, "")}/post/${id}`, {
		headers: authHeaders(token),
		cache: "no-store",
	});
	if (!response.ok) return null;
	const body = (await response.json()) as {
		status?: boolean;
		result?: BamabinPost;
	};
	if (!body.status || !body.result?.id) return null;
	return body.result;
}

function episodeAtLeast(
	season?: number,
	episode?: number,
	otherSeason?: number,
	otherEpisode?: number,
): boolean {
	if (season == null || season <= 0) return false;
	if (otherSeason == null || otherEpisode == null) return true;
	return (
		season > otherSeason ||
		(season === otherSeason && (episode ?? 0) >= (otherEpisode ?? 0))
	);
}

function remoteIsActive(remote: RemoteWatch): boolean {
	return Boolean(
		remote.watched ||
			remote.paused ||
			remote.activelyWatching ||
			(remote.progressPercent != null && remote.progressPercent < 100),
	);
}

function localHasWatchActivity(local: LocalWatch): boolean {
	if (local.movieMarked) return false;
	if (local.episodes.some((episode) => episode.state === "viewing"))
		return true;
	if (local.progressPercent != null && local.progressPercent < 95) return true;
	return false;
}

function localFromRemote(remote: RemoteWatch): LocalWatch | undefined {
	if (!remoteIsActive(remote)) return undefined;
	const row: LocalWatch = {
		id: remote.id,
		movieMarked: Boolean(remote.watched),
		seriesTouched: Boolean(
			remote.season ||
				remote.episode ||
				remote.activelyWatching ||
				remote.paused,
		),
		episodes: [],
		season: remote.season,
		episode: remote.episode,
		progressPercent: remote.progressPercent,
	};
	if (remote.season && remote.episode) {
		rememberEpisode(row, {
			season: remote.season,
			episode: remote.episode,
			state:
				remote.watched && remote.progressPercent == null
					? "watched"
					: remote.progressPercent != null && remote.progressPercent < 95
						? "viewing"
						: "watched",
			progressPercent: remote.progressPercent,
		});
	}
	return normalizeWatch(row);
}

function statusFromRemote(
	remote: RemoteWatch | undefined,
): WatchStatus | undefined {
	if (!remote || !remoteIsActive(remote))
		return remote?.queued ? "queue" : undefined;
	if (remote.watched) return "watched";
	if (remote.paused) return "paused";
	if (
		remote.activelyWatching ||
		(remote.progressPercent != null && remote.progressPercent < 95)
	) {
		return "watching";
	}
	if (remote.queued) return "queue";
	return undefined;
}

function clearSeriesProgress(item: LibraryItem) {
	item.season = undefined;
	item.episode = undefined;
	item.progressPercent = undefined;
	item.episodes = undefined;
}

function toItem(
	post: BamabinPost,
	local: LocalWatch | undefined,
	now: string,
): LibraryItem {
	const kind: MediaKind = asKind(post.type);
	const finished =
		post.movie_status === "finished" || post.movie_status === "ended";
	let status: WatchStatus = "queue";
	if (local) {
		if (kind === "movie" && local.movieMarked) status = "watched";
		else if (
			kind === "series" &&
			finished &&
			(local.progressPercent ?? 0) >= 95
		)
			status = "watched";
		else if (localHasWatchActivity(local)) status = "watching";
	}

	const rating = Number.parseFloat(post.imdb_rate ?? "");
	const overview = decodeText(
		(post.en_summary || post.summary || "").replace(/<[^>]+>/g, ""),
	).trim();

	return {
		id: `bamabin:${post.id}`,
		kind,
		title: cleanCatalogTitle(post.title || post.fa_title || "Untitled"),
		faTitle: post.fa_title || undefined,
		year: post.years?.[0],
		posterUrl: bamabinImage(post.thumbnail),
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
		episodes:
			kind === "series" && local?.episodes?.length ? local.episodes : undefined,
	};
}

type RemoteWatch = {
	id: number;
	season?: number;
	episode?: number;
	watched?: boolean;
	queued?: boolean;
	paused?: boolean;
	activelyWatching?: boolean;
	progressPercent?: number;
};

function asNumber(value: unknown): number | undefined {
	const number =
		typeof value === "number"
			? value
			: typeof value === "string"
				? Number(value)
				: Number.NaN;
	return Number.isFinite(number) ? number : undefined;
}

function walkWatches(
	node: unknown,
	found: Map<number, RemoteWatch>,
	depth = 0,
) {
	if (depth > 7 || node == null) return;
	if (Array.isArray(node)) {
		for (const item of node) walkWatches(item, found, depth + 1);
		return;
	}
	if (typeof node !== "object") return;
	const obj = node as Record<string, unknown>;
	const id = asNumber(obj.id);
	const title =
		typeof obj.title === "string"
			? obj.title
			: typeof obj.fa_title === "string"
				? obj.fa_title
				: "";
	if (id && id > 100 && title && !title.startsWith("http")) {
		const prev = found.get(id) ?? { id };
		const season = asNumber(
			obj.watch_season_id ?? obj.season ?? obj.watch_season,
		);
		const episode = asNumber(
			obj.watch_episode_id ?? obj.episode ?? obj.watch_episode,
		);
		const status =
			typeof obj.watch_status === "string"
				? obj.watch_status.toLowerCase()
				: "";
		if (status === "watched" || status === "done" || status === "complete")
			prev.watched = true;
		if (status === "pause" || status === "paused" || status === "pausing")
			prev.paused = true;
		if (status === "watching" || status === "continue") {
			prev.activelyWatching = true;
			prev.paused = false;
		}
		if (obj.is_in_watchlist === true) prev.queued = true;

		const progress = asNumber(
			obj.watch_percent ?? obj.progress_percent ?? obj.watch_progress,
		);
		const watchTime = asNumber(obj.watch_time ?? obj.watch_progress_time);
		const duration = asNumber(obj.watch_duration ?? obj.duration);
		const hasActivity =
			Boolean(prev.watched || prev.paused || prev.activelyWatching) ||
			progress != null ||
			(watchTime != null && duration != null && duration > 0);

		if (hasActivity) {
			if (season && season > 0) prev.season = season;
			if (episode && episode > 0) prev.episode = episode;
		}
		if (progress != null && progress >= 0 && progress <= 100 && hasActivity) {
			prev.progressPercent = Math.max(prev.progressPercent ?? 0, progress);
		}
		if (watchTime != null && duration != null && duration > 0 && hasActivity) {
			const percent = Math.max(
				0,
				Math.min(100, Math.round((watchTime / duration) * 100)),
			);
			prev.progressPercent = Math.max(prev.progressPercent ?? 0, percent);
		}
		found.set(id, prev);
	}
	for (const value of Object.values(obj)) {
		if (value && typeof value === "object")
			walkWatches(value, found, depth + 1);
	}
}

async function bamabinJson(apiBase: string, path: string, token: string) {
	const response = await fetch(`${apiBase.replace(/\/$/, "")}${path}`, {
		headers: authHeaders(token),
		cache: "no-store",
	});
	const text = await response.text();
	try {
		return JSON.parse(text) as unknown;
	} catch {
		return null;
	}
}

export function readBamabinTokenAccess(token: string): string | undefined {
	const part = token.split(".")[1];
	if (!part) return undefined;
	try {
		const payload = JSON.parse(Buffer.from(part, "base64url").toString()) as {
			access?: unknown;
		};
		return typeof payload.access === "string" ? payload.access : undefined;
	} catch {
		return undefined;
	}
}

function collectPosts(
	node: unknown,
	found: Map<number, BamabinPost>,
	depth = 0,
) {
	if (depth > 6 || node == null) return;
	if (Array.isArray(node)) {
		for (const item of node) collectPosts(item, found, depth + 1);
		return;
	}
	if (typeof node !== "object") return;
	const obj = node as BamabinPost & Record<string, unknown>;
	const id = asNumber(obj.id);
	const title =
		typeof obj.title === "string"
			? obj.title
			: typeof obj.fa_title === "string"
				? obj.fa_title
				: "";
	if (id && id > 100 && title && !title.startsWith("http")) found.set(id, obj);
	for (const value of Object.values(obj)) {
		if (value && typeof value === "object")
			collectPosts(value, found, depth + 1);
	}
}

function shelfItem(
	post: BamabinPost,
	status: WatchStatus,
	favorite: boolean,
): LibraryItem | null {
	if (!post.id) return null;
	return {
		id: `bamabin:${post.id}`,
		kind: asKind(post.type),
		title: cleanCatalogTitle(post.title || post.fa_title || "Untitled"),
		faTitle: post.fa_title || undefined,
		year: post.years?.[0],
		posterUrl: bamabinImage(post.thumbnail),
		bamabinId: post.id,
		pageUrl: publicPageUrl(post.link),
		status,
		favorite,
		updatedAt: new Date().toISOString(),
	};
}

async function readShelf(
	apiBase: string,
	token: string,
	path: string,
): Promise<{ items: LibraryItem[]; complete: boolean }> {
	const items: LibraryItem[] = [];
	const seen = new Set<number>();
	for (let page = 1; page <= 5; page += 1) {
		const body = await bamabinJson(apiBase, `${path}?page=${page}`, token);
		if (!body || typeof body !== "object") return { items, complete: false };
		const record = body as {
			message?: string;
			result?: unknown;
			data?: unknown;
		};
		if (record.message === "Unauthorized") return { items, complete: false };
		const found = new Map<number, BamabinPost>();
		collectPosts(record.result ?? record.data ?? record, found);
		let added = 0;
		for (const post of found.values()) {
			const item = shelfItem(post, "queue", false);
			if (!item?.bamabinId || seen.has(item.bamabinId)) continue;
			seen.add(item.bamabinId);
			items.push(item);
			added += 1;
		}
		if (added < 12) return { items, complete: true };
	}
	return { items, complete: false };
}

type RawBamabinDevice = {
	type?: string;
	name?: string;
	is_current?: boolean;
};

function normalizeDevice(row: RawBamabinDevice): BamabinDevice | null {
	const type = typeof row.type === "string" ? row.type : "unknown";
	const name = typeof row.name === "string" ? row.name : "";
	if (!name.trim() && type === "unknown") return null;
	return {
		type,
		name,
		isCurrent: Boolean(row.is_current),
		label: formatDeviceLabel(type, name),
	};
}

export async function fetchBamabinDevices(
	apiBase: string,
	token: string,
): Promise<{
	devices: BamabinDevice[];
	accessLimited: boolean;
}> {
	if (!token) return { devices: [], accessLimited: false };
	const body = await bamabinJson(apiBase, "/devices", token);
	const accessLimited = readBamabinTokenAccess(token) === "device_limit";
	const result =
		body && typeof body === "object"
			? (body as { result?: unknown }).result
			: undefined;
	const devices: BamabinDevice[] = [];
	if (Array.isArray(result)) {
		for (const row of result) {
			if (!row || typeof row !== "object") continue;
			const device = normalizeDevice(row as RawBamabinDevice);
			if (device) devices.push(device);
		}
	}
	return { devices, accessLimited };
}

export async function removeBamabinDevice(
	apiBase: string,
	token: string,
	device: Pick<BamabinDevice, "type" | "name">,
) {
	if (!token) throw new Error("Bamabin is not signed in.");
	const base = apiBase.replace(/\/$/, "");
	const payload = JSON.stringify({ type: device.type, name: device.name });
	const attempts: { url: string; init: RequestInit }[] = [
		{
			url: `${base}/devices/delete`,
			init: {
				method: "POST",
				headers: authHeaders(token),
				body: (() => {
					const form = new FormData();
					form.append("type", device.type);
					form.append("name", device.name);
					return form;
				})(),
			},
		},
		{
			url: `${base}/devices/remove`,
			init: {
				method: "POST",
				headers: { ...authHeaders(token), "Content-Type": "application/json" },
				body: payload,
			},
		},
		{
			url: `${base}/devices/`,
			init: {
				method: "DELETE",
				headers: { ...authHeaders(token), "Content-Type": "application/json" },
				body: payload,
			},
		},
	];

	let lastError = "Bamabin did not remove that device.";
	for (const attempt of attempts) {
		const response = await fetch(attempt.url, {
			...attempt.init,
			cache: "no-store",
		});
		const text = await response.text();
		let body: { status?: boolean; message?: string };
		try {
			body = JSON.parse(text) as { status?: boolean; message?: string };
		} catch {
			if (response.ok) return;
			lastError = "Bamabin did not remove that device.";
			continue;
		}
		if (body.status) return;
		lastError = body.message || lastError;
	}
	throw new Error(lastError);
}

export async function setSavedVideo(
	apiBase: string,
	token: string,
	postId: number,
	saved: boolean,
) {
	if (!token) throw new Error("Bamabin is not signed in.");
	const url = `${apiBase.replace(/\/$/, "")}/saved-videos-update`;
	for (let attempt = 0; attempt < 2; attempt += 1) {
		const form = new FormData();
		form.append("post_id", String(postId));
		const response = await fetch(url, {
			method: "POST",
			headers: authHeaders(token),
			body: form,
			cache: "no-store",
		});
		const text = await response.text();
		let body: { status?: boolean; result?: unknown; message?: string };
		try {
			body = JSON.parse(text) as {
				status?: boolean;
				result?: unknown;
				message?: string;
			};
		} catch {
			throw new Error("Bamabin did not update the favorite.");
		}
		if (!body.status || typeof body.result !== "boolean") {
			throw new Error(body.message || "Bamabin did not update the favorite.");
		}
		if (body.result === saved) return;
	}
	throw new Error("Bamabin did not update the favorite.");
}

export async function fetchAccountShelves(
	apiBase: string,
	token: string,
): Promise<{
	favorites: LibraryItem[];
	favoritesComplete: boolean;
	notWatched: LibraryItem[];
	limited: boolean;
	devices: BamabinDevice[];
}> {
	const { devices, accessLimited } = await fetchBamabinDevices(apiBase, token);
	if (!token || accessLimited) {
		return {
			favorites: [],
			favoritesComplete: false,
			notWatched: [],
			limited: Boolean(token) && accessLimited,
			devices,
		};
	}

	const [favorites, notWatched] = await Promise.all([
		readShelf(apiBase, token, "/saved-videos"),
		readShelf(apiBase, token, "/watch_status_posts/not_watched"),
	]);
	return {
		favorites: favorites.items.map((item) => ({ ...item, favorite: true })),
		favoritesComplete: favorites.complete,
		notWatched: notWatched.items,
		limited: false,
		devices,
	};
}

export async function fetchRemoteWatches(
	apiBase: string,
	token: string,
): Promise<RemoteWatch[]> {
	if (!token) return [];
	const paths = [
		"/user/data",
		"/watchlist/list?page=1",
		"/watchlist/list?page=2",
		"/watchlist/list?page=3",
		"/watch-status-posts?page=1",
		"/watch_status_posts/watching?page=1",
		"/watch_status_posts/watching?page=2",
		"/watch_status_posts/paused?page=1",
		"/watch_status_posts/watched?page=1",
	];
	const bodies = await Promise.all(
		paths.map((path) => bamabinJson(apiBase, path, token).catch(() => null)),
	);
	const found = new Map<number, RemoteWatch>();
	for (const body of bodies) {
		if (!body || typeof body !== "object") continue;
		const record = body as {
			message?: string;
			result?: unknown;
			data?: unknown;
		};
		if (record.message === "Unauthorized") continue;
		walkWatches(record.result ?? record.data ?? record, found);
	}
	return [...found.values()].slice(0, 80);
}

function findToken(value: unknown, depth = 0): string | undefined {
	if (depth > 5 || !value || typeof value !== "object") return undefined;
	const obj = value as Record<string, unknown>;
	for (const key of ["api_key", "access_token", "token", "new_token"]) {
		const found = obj[key];
		if (typeof found === "string" && found.length > 12 && !found.includes(" "))
			return found;
	}
	for (const child of Object.values(obj)) {
		const found = findToken(child, depth + 1);
		if (found) return found;
	}
	return undefined;
}

function findName(value: unknown, depth = 0): string | undefined {
	if (depth > 4 || !value || typeof value !== "object") return undefined;
	const obj = value as Record<string, unknown>;
	for (const key of ["user_name", "username", "name", "display_name"]) {
		const found = obj[key];
		if (typeof found === "string" && found.trim()) return found.trim();
	}
	for (const child of Object.values(obj)) {
		const found = findName(child, depth + 1);
		if (found) return found;
	}
	return undefined;
}

function authHeaders(token?: string): Record<string, string> {
	const headers: Record<string, string> = {
		Accept: "application/json",
		"User-Agent": "BAMABIN-DESKTOP",
	};
	if (token) {
		headers.Authorization = `Bearer ${token}`;
		headers["BAMABIN-API-KEY"] = token;
	}
	return headers;
}

async function postLogin(apiBase: string, username: string, password: string) {
	const response = await fetch(`${apiBase.replace(/\/$/, "")}/login`, {
		method: "POST",
		headers: { ...authHeaders(), "Content-Type": "application/json" },
		body: JSON.stringify({ username, password }),
		cache: "no-store",
	});
	const text = await response.text();
	try {
		return JSON.parse(text) as { status?: boolean; message?: string };
	} catch {
		return { status: false, message: "Bamabin rejected the login." };
	}
}

export async function loginBamabin(
	apiBase: string,
	username: string,
	password: string,
) {
	const body = await postLogin(apiBase, username, password);
	const token = findToken(body);
	if (!token)
		throw new Error(
			body.message || "Those Bamabin credentials were not accepted.",
		);
	return { token, username: findName(body) || username };
}

function namesOf(value: unknown): string[] {
	if (!Array.isArray(value)) return [];
	return value
		.map((item) =>
			item && typeof item === "object"
				? (item as { name?: string }).name
				: undefined,
		)
		.filter((name): name is string => Boolean(name))
		.slice(0, 12);
}

function plain(value: unknown): string | undefined {
	if (typeof value !== "string") return undefined;
	const text = decodeText(value.replace(/<[^>]+>/g, " "))
		.replace(/\s+/g, " ")
		.trim();
	return text || undefined;
}

type RawCatalogPost = {
	id?: number;
	title?: string;
	fa_title?: string;
	years?: number[];
	imdb_rate?: string;
	thumbnail?: string;
	link?: string;
	type?: string;
	post_type?: string;
	summary?: string;
	en_summary?: string;
};

function catalogFromPosts(value: unknown, limit = 12): CatalogTitle[] {
	if (!Array.isArray(value)) return [];
	const titles: CatalogTitle[] = [];
	for (const row of value) {
		if (!row || typeof row !== "object") continue;
		const raw = row as RawCatalogPost;
		const id = asNumber(raw.id);
		if (!id || id <= 0) continue;
		const rating = Number.parseFloat(String(raw.imdb_rate ?? ""));
		titles.push({
			bamabinId: id,
			kind: asKind(raw.type || raw.post_type),
			title: cleanCatalogTitle(raw.title || raw.fa_title || "Untitled"),
			year: raw.years?.[0],
			posterUrl: bamabinImage(raw.thumbnail),
			overview: plain(raw.en_summary) || plain(raw.summary),
			imdbRating: Number.isFinite(rating) && rating > 0 ? rating : undefined,
			pageUrl: publicPageUrl(typeof raw.link === "string" ? raw.link : undefined),
		});
		if (titles.length >= limit) break;
	}
	return titles;
}

function castFromAgents(value: unknown, limit = 24): CastMember[] {
	if (!Array.isArray(value)) return [];
	const cast: CastMember[] = [];
	for (const row of value) {
		if (!row || typeof row !== "object") continue;
		const raw = row as {
			id?: unknown;
			name?: string;
			link?: string;
			avatar?: string;
		};
		const id = asNumber(raw.id);
		if (!id || id <= 0 || !raw.name?.trim()) continue;
		cast.push({
			id,
			name: raw.name.trim(),
			avatarUrl: bamabinImage(raw.avatar),
			pageUrl: actorPageUrl(typeof raw.link === "string" ? raw.link : undefined),
		});
		if (cast.length >= limit) break;
	}
	return cast;
}

export async function resolveBamabinIdFromPageUrl(
	pageUrl: string,
): Promise<number | undefined> {
	try {
		const response = await fetch(pageUrl, {
			headers: {
				Accept: "text/html",
				"User-Agent": "Mozilla/5.0 (compatible; Filmmark/1.0)",
			},
			cache: "no-store",
			signal: AbortSignal.timeout(15_000),
		});
		if (!response.ok) return undefined;
		const html = await response.text();
		const match =
			html.match(/name="post_id"\s+value="(\d+)"/) ??
			html.match(/post_id"\s+value="(\d+)"/);
		const id = match ? asNumber(match[1]) : undefined;
		return id && id > 0 ? id : undefined;
	} catch {
		return undefined;
	}
}

async function filmographyFromActorPage(pageUrl: string): Promise<CatalogTitle[]> {
	try {
		const response = await fetch(pageUrl, {
			headers: {
				Accept: "text/html",
				"User-Agent": "Mozilla/5.0 (compatible; Filmmark/1.0)",
			},
			cache: "no-store",
			signal: AbortSignal.timeout(20_000),
		});
		if (!response.ok) return [];
		const html = await response.text();
		const draft: CatalogTitle[] = [];
		const seen = new Set<string>();
		for (const match of html.matchAll(
			/<a href="(https:\/\/bamabin\.com\/(?:movies|series)\/[^"]+)"[^>]*class="[^"]*movie-card[^"]*"[\s\S]*?<img[^>]*data-src="([^"]*)"[^>]*alt="([^"]*)"/g,
		)) {
			const link = match[1];
			if (seen.has(link)) continue;
			seen.add(link);
			const page = publicPageUrl(link);
			if (!page) continue;
			const path = new URL(page).pathname;
			const kind: MediaKind = path.startsWith("/series/") ? "series" : "movie";
			const title = cleanCatalogTitle(
				decodeText(match[3])
					.replace(/^دانلود\s+(انیمیشن\s+)?(سریال(?:ی)?|فیلم)\s+/u, "")
					.trim(),
			);
			draft.push({
				kind,
				title: title || "Untitled",
				posterUrl: bamabinImage(match[2]),
				pageUrl: page,
			});
		}
		const resolved = await Promise.all(
			draft.map(async (row) => {
				if (!row.pageUrl) return row;
				const bamabinId = await resolveBamabinIdFromPageUrl(row.pageUrl);
				return bamabinId ? { ...row, bamabinId } : row;
			}),
		);
		return resolved;
	} catch {
		return [];
	}
}

function personFromActorHtml(
	html: string,
	fallback: Pick<PersonDetail, "id" | "name" | "avatarUrl" | "pageUrl">,
): Pick<PersonDetail, "name" | "avatarUrl"> {
	let name = fallback.name;
	let avatarUrl = fallback.avatarUrl;
	const ld = html.match(
		/<script type="application\/ld\+json">([\s\S]*?)<\/script>/,
	);
	if (ld) {
		try {
			const data = JSON.parse(ld[1]) as { name?: string; image?: string };
			if (data.name?.trim()) name = data.name.trim();
			if (typeof data.image === "string" && data.image.trim()) {
				avatarUrl = bamabinImage(data.image.trim());
			}
		} catch {
			/* ignore bad JSON-LD */
		}
	}
	const heading = html.match(/<h1[^>]*>([^<]+)/);
	if (heading?.[1]?.trim()) name = decodeText(heading[1]).trim();
	return { name, avatarUrl };
}

export async function getPersonDetail(
	member: Pick<CastMember, "id" | "name" | "avatarUrl" | "pageUrl">,
): Promise<PersonDetail | null> {
	const pageUrl = member.pageUrl ? actorPageUrl(member.pageUrl) ?? member.pageUrl : undefined;
	if (!pageUrl) {
		return {
			id: member.id,
			name: member.name,
			avatarUrl: member.avatarUrl,
			pageUrl: member.pageUrl,
			filmography: [],
		};
	}
	try {
		const response = await fetch(pageUrl, {
			headers: {
				Accept: "text/html",
				"User-Agent": "Mozilla/5.0 (compatible; Filmmark/1.0)",
			},
			cache: "no-store",
			signal: AbortSignal.timeout(20_000),
		});
		const profile = response.ok ? await response.text() : "";
		const identity = profile
			? personFromActorHtml(profile, member)
			: { name: member.name, avatarUrl: member.avatarUrl };
		const filmography = await filmographyFromActorPage(pageUrl);
		return {
			id: member.id,
			name: identity.name,
			avatarUrl: identity.avatarUrl ?? member.avatarUrl,
			pageUrl,
			filmography,
		};
	} catch {
		return {
			id: member.id,
			name: member.name,
			avatarUrl: member.avatarUrl,
			pageUrl,
			filmography: [],
		};
	}
}

export async function getTitleDetail(
	apiBase: string,
	id: number,
	token: string,
) {
	const post = await fetchPost(apiBase, id, token);
	if (!post?.id) return null;
	const raw = post as BamabinPost & Record<string, unknown>;
	const accessLimited = readBamabinTokenAccess(token) === "device_limit";
	const rating = Number.parseFloat(String(raw.imdb_rate ?? ""));
	const votes = asNumber(raw.imdb_votes);
	const minutes = asNumber(raw.time);
	const runtime =
		minutes && minutes > 0
			? `${Math.max(1, Math.round(minutes > 400 ? minutes / 60 : minutes))} min`
			: undefined;
	const likes = raw.like_info as { like_percent?: number } | undefined;
	const season = accessLimited ? undefined : asNumber(raw.watch_season_id);
	const episode = accessLimited ? undefined : asNumber(raw.watch_episode_id);
	const kind = asKind(typeof raw.type === "string" ? raw.type : undefined);
	let seasons = seasonsFrom(raw.series_dlbox);
	const pageUrl = publicPageUrl(
		typeof raw.link === "string" ? raw.link : undefined,
	);
	if (kind === "series" && !seasons.length && pageUrl) {
		seasons = await seasonsFromPublicPage(pageUrl);
	}
	const catalogSize = formatCatalogSize({
		kind,
		seasons,
		runtime,
		accessLimited,
	});
	return {
		id: post.id,
		kind,
		title: cleanCatalogTitle(post.title || post.fa_title || "Untitled"),
		faTitle: post.fa_title || undefined,
		year: post.years?.[0],
		posterUrl: bamabinImage(raw.thumbnail),
		backdropUrl: bamabinImage(raw.bg_thumbnail),
		overview: plain(raw.en_summary),
		overviewFa: plain(raw.summary),
		imdbId: post.imdb_id || undefined,
		imdbRating: Number.isFinite(rating) && rating > 0 ? rating : undefined,
		imdbVotes: votes,
		rotten: plain(raw.rotten_tomatometer),
		metacritic: plain(raw.metacritic),
		runtime,
		age: plain(raw.age_rate),
		statusText: plain(raw.status),
		updateText: plain(raw.update_text),
		countries: namesOf(raw.countries),
		languages: namesOf(raw.languages),
		networks: namesOf(raw.networks),
		cast: castFromAgents(raw.agents),
		related: catalogFromPosts(raw.related_posts),
		likePercent: likes?.like_percent,
		pageUrl,
		season: season && season > 0 ? season : undefined,
		episode: episode && episode > 0 ? episode : undefined,
		seasons,
		accessLimited,
		catalogSize,
	};
}

async function seasonsFromPublicPage(
	pageUrl: string,
): Promise<{ season: number; episodes: number[] }[]> {
	try {
		const response = await fetch(pageUrl, {
			headers: {
				Accept: "text/html",
				"User-Agent": "Mozilla/5.0 (compatible; Filmmark/1.0)",
			},
			cache: "no-store",
			signal: AbortSignal.timeout(20_000),
		});
		if (!response.ok) return [];
		const html = await response.text();
		const bySeason = new Map<number, number>();
		for (const match of html.matchAll(
			/<h3[^>]*>\s*فصل\s*(\d+)\s*<\/h3>([\s\S]*?)(?=<h3|<footer|$)/g,
		)) {
			const season = asNumber(match[1]);
			if (!season || season <= 0) continue;
			const block = match[2];
			const counts: number[] = [];
			for (const countMatch of block.matchAll(
				/تعداد\s*قسمت:\s*<\/span>\s*<span[^>]*>\s*(\d+)\s*<\/span>/g,
			)) {
				const count = asNumber(countMatch[1]);
				if (count && count > 0) counts.push(count);
			}
			if (!counts.length) continue;
			const maxEp = Math.max(...counts);
			bySeason.set(season, Math.max(bySeason.get(season) ?? 0, maxEp));
		}
		return [...bySeason.entries()]
			.sort(([a], [b]) => a - b)
			.map(([season, count]) => ({
				season,
				episodes: Array.from({ length: count }, (_, index) => index + 1),
			}));
	} catch {
		return [];
	}
}

function seasonsFrom(value: unknown): { season: number; episodes: number[] }[] {
	if (!Array.isArray(value)) return [];
	const seasons: { season: number; episodes: number[] }[] = [];
	for (const season of value) {
		if (!season || typeof season !== "object") continue;
		const record = season as { name?: unknown; items?: unknown };
		const seasonNo = asNumber(record.name);
		if (
			!seasonNo ||
			seasonNo <= 0 ||
			!record.items ||
			typeof record.items !== "object"
		)
			continue;
		let episodes: number[] = [];
		for (const group of Object.values(
			record.items as Record<string, unknown>,
		)) {
			if (!Array.isArray(group)) continue;
			for (const pack of group) {
				if (!pack || typeof pack !== "object") continue;
				const list = (pack as { episodes?: unknown }).episodes;
				if (!Array.isArray(list)) continue;
				const numbers = list
					.map((episode) =>
						episode && typeof episode === "object"
							? asNumber((episode as { name?: unknown }).name)
							: undefined,
					)
					.filter(
						(episode): episode is number => episode != null && episode > 0,
					);
				if (numbers.length > episodes.length) episodes = numbers;
			}
		}
		if (episodes.length) seasons.push({ season: seasonNo, episodes });
	}
	return seasons;
}

export async function syncBamabinLibrary(options: {
	apiBase: string;
	token: string;
	dbPath: string;
	library?: LibraryItem[];
}): Promise<{ items: LibraryItem[]; missing: number[] }> {
	const local = await readLocalWatches(options.dbPath);
	const remote = await fetchRemoteWatches(options.apiBase, options.token);
	const now = new Date().toISOString();
	const byId = new Map<number, { local?: LocalWatch; remote?: RemoteWatch }>();
	for (const watch of local) byId.set(watch.id, { local: watch });
	for (const watch of remote) {
		const row = byId.get(watch.id) ?? {};
		row.remote = watch;
		byId.set(watch.id, row);
	}

	const items: LibraryItem[] = [];
	const missing: number[] = [];
	for (const [id, row] of byId) {
		const post = await fetchPost(options.apiBase, id, options.token);
		if (!post) {
			missing.push(id);
			continue;
		}
		const kind = asKind(post.type);
		const remoteLocal = row.remote ? localFromRemote(row.remote) : undefined;
		const effectiveLocal = row.local ?? remoteLocal;
		const item = toItem(post, effectiveLocal, now);

		if (
			row.remote &&
			remoteIsActive(row.remote) &&
			kind === "series" &&
			episodeAtLeast(
				row.remote.season,
				row.remote.episode,
				item.season,
				item.episode,
			)
		) {
			if (row.remote.season) item.season = row.remote.season;
			if (row.remote.episode) item.episode = row.remote.episode;
			if (row.remote.progressPercent != null)
				item.progressPercent = row.remote.progressPercent;
		}

		const remoteStatus = statusFromRemote(row.remote);
		if (!row.local && remoteStatus) item.status = remoteStatus;
		else if (
			row.local &&
			row.remote &&
			remoteStatus &&
			remoteStatus !== "queue"
		) {
			item.status =
				rankStatus(remoteStatus) > rankStatus(item.status)
					? remoteStatus
					: item.status;
		}

		if (kind === "movie") clearSeriesProgress(item);
		if (item.status === "watching") {
			const fromLocal = row.local ? localHasWatchActivity(row.local) : false;
			const fromRemote = row.remote ? remoteIsActive(row.remote) : false;
			if (!fromLocal && !fromRemote) item.status = "queue";
		}

		items.push(item);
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

export async function searchBamabin(
	apiBase: string,
	query: string,
): Promise<SearchHit[]> {
	const url = new URL(`${apiBase.replace(/\/$/, "")}/search`);
	url.searchParams.set("s", query);
	const response = await fetch(url, {
		headers: { Accept: "application/json" },
		cache: "no-store",
	});
	if (!response.ok) return [];
	const body = (await response.json()) as {
		status?: boolean;
		result?: SearchRow[];
	};
	if (!body.status || !Array.isArray(body.result)) return [];

	return body.result.slice(0, 8).map((row) => {
		const rating = Number.parseFloat(row.imdb_rate ?? "");
		return {
			key: `bamabin:${row.id}`,
			kind: asKind(row.type),
			title: cleanCatalogTitle(row.title || row.fa_title || "Untitled"),
			faTitle: row.fa_title || undefined,
			year: row.years?.[0],
			posterUrl: bamabinImage(row.thumbnail),
			overview: row.summary
				? decodeText(row.summary.replace(/<[^>]+>/g, "")).slice(0, 160)
				: undefined,
			imdbId: row.imdb_id || undefined,
			imdbRating: Number.isFinite(rating) && rating > 0 ? rating : undefined,
			bamabinId: row.id,
			pageUrl: publicPageUrl(row.link),
			source: "bamabin" as const,
		};
	});
}
