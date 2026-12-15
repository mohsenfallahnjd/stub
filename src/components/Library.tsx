"use client";

import {
	type FormEvent,
	type ReactNode,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { toast } from "@yusufceng1z/ding-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
	cleanCatalogTitle,
	hasPersian,
	posterProxy,
} from "@/lib/media";
import type {
	BamabinDevice,
	CastMember,
	CatalogTitle,
	LibraryItem,
	PersonDetail,
	SearchHit,
	TitleDetail,
	WatchStatus,
} from "@/lib/types";

type ShelfFilter = WatchStatus | "all" | "favorites" | "unwatchedSeries";
type TabShelfFilter = Exclude<ShelfFilter, "favorites">;

const STATUS_COLOR: Record<WatchStatus, string> = {
	candidate: "#6e56cf",
	queue: "#6f6f6f",
	watching: "#3451b2",
	paused: "#e06a2c",
	watched: "#18794e",
};

const STATUS_LABEL: Record<WatchStatus, string> = {
	candidate: "Candidate",
	queue: "Not watched",
	watching: "Watching",
	paused: "Paused",
	watched: "Watched",
};

const FILTERS: { id: TabShelfFilter; label: string }[] = [
	{ id: "watching", label: "Watching" },
	{ id: "candidate", label: "Candidate" },
	{ id: "paused", label: "Paused" },
	{ id: "queue", label: "Not watched" },
	// { id: "unwatchedSeries", label: "Unwatched series" },
	{ id: "watched", label: "Watched" },
	{ id: "all", label: "All" },
];

type KindFilter = "all" | "movie" | "series";

type ShelvesResponse = {
	items?: LibraryItem[];
	limited?: boolean;
	devices?: BamabinDevice[];
	favoriteIds?: number[];
	notWatchedIds?: number[];
};

type DevicesResponse = {
	devices: BamabinDevice[];
	accessLimited: boolean;
	error?: string;
};

function formatWhen(value?: string) {
	if (!value) return null;
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) return null;
	return new Intl.DateTimeFormat("en", {
		month: "short",
		day: "numeric",
		year: "numeric",
	}).format(date);
}

function currentEpisode(item: LibraryItem) {
	if (item.status !== "watching") return undefined;
	return item.episodes?.find((episode) => episode.state === "viewing");
}

function formatWatchTime(seconds: number) {
	const total = Math.max(0, Math.round(seconds));
	const hours = Math.floor(total / 3600);
	const minutes = Math.floor((total % 3600) / 60);
	const remain = total % 60;
	if (hours > 0) return `${hours}h ${String(minutes).padStart(2, "0")}m`;
	if (minutes > 0) return remain > 0 ? `${minutes}m ${remain}s` : `${minutes}m`;
	return `${remain}s`;
}

function progressSpot(item: LibraryItem) {
	if (item.status !== "watching" && item.status !== "paused") return null;
	const marked = item.episodes?.find((episode) => episode.state === "viewing");
	const progress = marked?.progressPercent ?? item.progressPercent;
	const watchedSeconds = item.kind === "movie" ? item.progressSeconds : undefined;
	const durationSeconds = item.kind === "movie" ? item.durationSeconds : undefined;
	const fromClock =
		watchedSeconds != null && durationSeconds != null && durationSeconds > 0
			? Math.round((watchedSeconds / durationSeconds) * 100)
			: undefined;
	const rawPercent = progress ?? fromClock;
	const percent = rawPercent != null && rawPercent < 100 ? rawPercent : undefined;
	if (item.kind === "movie") {
		if (percent == null && watchedSeconds == null) return null;
		return { progress: percent, watchedSeconds, durationSeconds };
	}
	const episode = marked?.episode ?? item.episode;
	if (episode == null && percent == null) return null;
	return {
		season: marked?.season ?? item.season,
		episode,
		progress: percent,
		watchedSeconds: undefined,
		durationSeconds: undefined,
	};
}

function onNotWatchedList(item: LibraryItem, _notWatchedIds: number[] | null) {
	return item.status === "queue";
}

function isViewing(item: LibraryItem) {
	if (item.status !== "watching") return false;
	if (item.kind === "movie") {
		return item.progressPercent != null && item.progressPercent < 100;
	}
	if (currentEpisode(item)) return true;
	return item.progressPercent != null && item.progressPercent < 95;
}

function savedMessage(item: LibraryItem, patch: Partial<LibraryItem>) {
	const name = cleanCatalogTitle(item.title);
	if (typeof patch.favorite === "boolean") {
		return {
			title: patch.favorite ? "Added to favorites" : "Removed from favorites",
			description: name,
		};
	}
	if (patch.status) {
		const title: Record<WatchStatus, string> = {
			candidate: "Marked as a candidate",
			queue: "Marked not watched",
			watching: "Now watching",
			paused: "Paused",
			watched: "Marked watched",
		};
		return { title: title[patch.status], description: name };
	}
	if (patch.episodes) {
		const before = new Set(
			(item.episodes ?? [])
				.filter((episode) => episode.state === "watched")
				.map((episode) => `${episode.season}:${episode.episode}`),
		);
		const after = patch.episodes.filter(
			(episode) => episode.state === "watched",
		);
		const added = after.find(
			(episode) => !before.has(`${episode.season}:${episode.episode}`),
		);
		if (added) {
			return {
				title: "Marked watched",
				description: `S${added.season} E${added.episode}`,
			};
		}
		const removed = [...before].find(
			(key) =>
				!after.some(
					(episode) => `${episode.season}:${episode.episode}` === key,
				),
		);
		if (removed) {
			const [season, episode] = removed.split(":");
			return { title: "Cleared", description: `S${season} E${episode}` };
		}
	}
	return { title: "Saved", description: name };
}

function Fa({
	children,
	className = "",
}: { children: string; className?: string }) {
	return (
		<span className={`fa ${className}`} dir="rtl" lang="fa">
			{children}
		</span>
	);
}

function busyLabel(busy: string) {
	if (busy === "sync") return "Syncing with Bamabin";
	if (busy === "logout") return "Signing out";
	if (busy.startsWith("add:")) return "Adding";
	if (busy.startsWith("save:")) return "Saving";
	return "Working";
}

function BusyBar({ busy }: { busy: string }) {
	return (
		<div className="mt-3" role="status" aria-live="polite">
			<p className="text-xs text-[var(--muted)]">{busyLabel(busy)}</p>
			<div className="mt-1.5 h-1 overflow-hidden rounded-full bg-[var(--line)]">
				<div className="busy-bar h-full w-2/5 rounded-full bg-[var(--ink)]" />
			</div>
		</div>
	);
}

export function Library({
	initialItems,
	loggedIn: initialLoggedIn,
	username: initialUsername,
}: {
	initialItems: LibraryItem[];
	loggedIn: boolean;
	username: string;
}) {
	const [loggedIn, setLoggedIn] = useState(initialLoggedIn);
	const [username, setUsername] = useState(initialUsername);
	const [items, setItems] = useState(initialItems);
	const [ephemeral, setEphemeral] = useState<LibraryItem[]>([]);
	const [status, setStatus] = useState<TabShelfFilter>("watching");
	const [kind, setKind] = useState<KindFilter>("all");
	const [query, setQuery] = useState("");
	const [debouncedQuery, setDebouncedQuery] = useState("");
	const [selectedId, setSelectedId] = useState<string | null>(null);
	const [settingsOpen, setSettingsOpen] = useState(false);
	const [busy, setBusy] = useState<string | null>(null);
	const [accountLimited, setAccountLimited] = useState(false);
	const [devices, setDevices] = useState<BamabinDevice[]>([]);
	const [favoriteIds, setFavoriteIds] = useState<number[] | null>(null);
	const [notWatchedIds, setNotWatchedIds] = useState<number[] | null>(null);
	const saveSeq = useRef(0);
	const queryClient = useQueryClient();

	const selected =
		[...items, ...ephemeral].find((item) => item.id === selectedId) ?? null;

	async function browseCatalog(title: CatalogTitle) {
		let bamabinId = title.bamabinId;
		if (!bamabinId && title.pageUrl) {
			try {
				const response = await fetch(
					`/api/resolve?url=${encodeURIComponent(title.pageUrl)}`,
				);
				const body = (await response.json()) as { id?: number };
				if (response.ok && body.id) bamabinId = body.id;
			} catch {
				/* resolve failed */
			}
		}
		if (!bamabinId) {
			toast.error("Could not open that title.");
			return;
		}
		const id = `bamabin:${bamabinId}`;
		const existing = [...items, ...ephemeral].find(
			(row) => row.bamabinId === bamabinId,
		);
		if (existing) {
			setSelectedId(existing.id);
			return;
		}
		const stub: LibraryItem = {
			id,
			bamabinId,
			kind: title.kind,
			title: title.title,
			year: title.year,
			posterUrl: title.posterUrl,
			overview: title.overview,
			imdbRating: title.imdbRating,
			pageUrl: title.pageUrl,
			status: "candidate",
			updatedAt: new Date().toISOString(),
		};
		setEphemeral((prev) =>
			prev.some((row) => row.bamabinId === bamabinId) ? prev : [...prev, stub],
		);
		setSelectedId(id);
	}

	useEffect(() => {
		const q = query.trim();
		if (q.length < 2) {
			setDebouncedQuery("");
			return;
		}
		const handle = setTimeout(() => setDebouncedQuery(q), 280);
		return () => clearTimeout(handle);
	}, [query]);

	const searchQuery = useQuery({
		queryKey: ["search", debouncedQuery],
		enabled: debouncedQuery.length >= 2,
		staleTime: 10 * 60_000,
		queryFn: async () => {
			const response = await fetch(
				`/api/search?q=${encodeURIComponent(debouncedQuery)}`,
			);
			const body = (await response.json()) as { results?: SearchHit[] };
			return body.results ?? [];
		},
	});

	const shelvesQuery = useQuery({
		queryKey: ["shelves"],
		enabled: loggedIn,
		staleTime: 2 * 60_000,
		queryFn: async () => {
			const response = await fetch("/api/shelves");
			return (await response.json()) as ShelvesResponse;
		},
	});

	const trimmedQuery = query.trim();
	const hits = trimmedQuery.length >= 2 ? (searchQuery.data ?? []) : [];
	const searching =
		trimmedQuery.length >= 2 &&
		(trimmedQuery !== debouncedQuery ||
			(searchQuery.isFetching && searchQuery.data === undefined));
	const loadingShelves = shelvesQuery.isLoading;

	useEffect(() => {
		const body = shelvesQuery.data;
		if (!body) return;
		if (body.items) setItems(body.items);
		setAccountLimited(Boolean(body.limited));
		setDevices(body.devices ?? []);
		setFavoriteIds(body.limited ? null : (body.favoriteIds ?? []));
		setNotWatchedIds(body.limited ? null : (body.notWatchedIds ?? []));
	}, [shelvesQuery.data]);

	function rememberLibrary(next: LibraryItem[], nextFavoriteIds?: number[]) {
		setItems(next);
		if (nextFavoriteIds) setFavoriteIds(nextFavoriteIds);
		queryClient.setQueryData<ShelvesResponse>(["shelves"], (current) =>
			current
				? {
						...current,
						items: next,
						...(nextFavoriteIds ? { favoriteIds: nextFavoriteIds } : {}),
					}
				: current,
		);
	}

	const syncOnce = useRef(false);

	async function syncFromBamabin(silent: boolean) {
		setBusy("sync");
		try {
			const response = await fetch("/api/sync/bamabin", { method: "POST" });
			const body = (await response.json()) as {
				error?: string;
				items?: LibraryItem[];
				synced?: number;
			};
			if (!response.ok) {
				if (!silent) toast.error(body.error || "Could not sync with Bamabin.");
				return;
			}
			if (body.items) rememberLibrary(body.items);
			await queryClient.invalidateQueries({ queryKey: ["shelves"] });
			if (!silent && body.synced != null) {
				toast.success("Synced with Bamabin", {
					description:
						body.synced > 0
							? `Updated ${body.synced} title${body.synced === 1 ? "" : "s"} from your account.`
							: "Your library is up to date.",
					duration: 2800,
				});
			}
		} catch {
			if (!silent) toast.error("Could not sync with Bamabin.");
		} finally {
			setBusy(null);
		}
	}

	useEffect(() => {
		if (!loggedIn) {
			syncOnce.current = false;
			return;
		}
		if (syncOnce.current) return;
		syncOnce.current = true;
		void syncFromBamabin(true);
	}, [loggedIn]);

	function isFavorite(item: LibraryItem) {
		if (item.favorite) return true;
		return favoriteIds?.includes(item.bamabinId ?? -1) ?? false;
	}

	function isNotWatched(item: LibraryItem) {
		return onNotWatchedList(item, notWatchedIds);
	}

	function onNotWatchedShelf(item: LibraryItem) {
		return isNotWatched(item) || isFavorite(item);
	}

	function isUnwatchedSeries(item: LibraryItem) {
		if (item.kind !== "series") return false;
		if (
			item.status === "watching" ||
			item.status === "paused" ||
			item.status === "watched" ||
			isViewing(item)
		)
			return false;
		return isNotWatched(item);
	}

	function onShelf(item: LibraryItem, shelf: ShelfFilter) {
		if (shelf === "watching")
			return isViewing(item) || item.status === "watching";
		if (shelf === "paused") return item.status === "paused";
		if (shelf === "candidate") return item.status === "candidate";
		if (shelf === "favorites") return isFavorite(item);
		if (shelf === "queue") return onNotWatchedShelf(item);
		if (shelf === "unwatchedSeries") return isUnwatchedSeries(item);
		if (shelf === "watched") return item.status === "watched";
		return true;
	}

	const counts = useMemo(() => {
		const unique = new Map<string, LibraryItem>();
		for (const item of items)
			unique.set(item.bamabinId ? `bamabin:${item.bamabinId}` : item.id, item);
		const library = [...unique.values()];
		const tally: Record<TabShelfFilter, number> = {
			all: library.length,
			watching: library.filter(
				(item) => isViewing(item) || item.status === "watching",
			).length,
			paused: library.filter((item) => item.status === "paused").length,
			candidate: library.filter((item) => item.status === "candidate").length,
			queue: library.filter((item) => onNotWatchedShelf(item)).length,
			unwatchedSeries: library.filter(
				(item) =>
					item.kind === "series" &&
					item.status !== "watching" &&
					item.status !== "paused" &&
					item.status !== "watched" &&
					!isViewing(item) &&
					onNotWatchedList(item, notWatchedIds),
			).length,
			watched: library.filter((item) => item.status === "watched").length,
		};
		return tally;
	}, [items, favoriteIds, notWatchedIds]);

	const visible = useMemo(() => {
		const unique = new Map<string, LibraryItem>();
		for (const item of items) {
			if (status !== "unwatchedSeries" && kind !== "all" && item.kind !== kind)
				continue;
			if (!onShelf(item, status)) continue;
			unique.set(item.bamabinId ? `bamabin:${item.bamabinId}` : item.id, item);
		}
		return [...unique.values()];
	}, [items, kind, status, favoriteIds, notWatchedIds, loadingShelves]);

	async function addHit(hit: SearchHit, nextStatus: WatchStatus) {
		setBusy(`add:${hit.key}`);
		try {
			const item: LibraryItem = {
				id: hit.bamabinId ? `bamabin:${hit.bamabinId}` : hit.key,
				kind: hit.kind,
				title: hit.title,
				faTitle: hit.faTitle,
				year: hit.year,
				posterUrl: hit.posterUrl,
				overview: hit.overview,
				imdbId: hit.imdbId,
				imdbRating: hit.imdbRating,
				tmdbId: hit.tmdbId,
				bamabinId: hit.bamabinId,
				pageUrl: hit.pageUrl,
				status: nextStatus,
				updatedAt: new Date().toISOString(),
			};
			const response = await fetch("/api/library", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ item }),
			});
			const body = (await response.json()) as {
				items?: LibraryItem[];
				error?: string;
			};
			if (!response.ok) {
				toast.error(body.error || "Could not add that title.");
				return;
			}
			if (body.items) rememberLibrary(body.items);
			setQuery("");
			setDebouncedQuery("");
			setStatus(nextStatus);
			const added: Record<WatchStatus, string> = {
				candidate: "Added as a candidate",
				queue: "Added to not watched",
				watching: "Started watching",
				paused: "Paused",
				watched: "Marked watched",
			};
			toast.success(added[nextStatus], {
				description: cleanCatalogTitle(hit.title),
				duration: 2800,
			});
		} finally {
			setBusy(null);
		}
	}

	async function update(id: string, patch: Partial<LibraryItem>) {
		const previous = items;
		const previousFavorites = favoriteIds;
		const before = previous.find((row) => row.id === id);
		const seq = ++saveSeq.current;
		if (before) {
			let nextFavoriteIds: number[] | undefined;
			if (typeof patch.favorite === "boolean" && before.bamabinId != null) {
				const bamabinId = before.bamabinId;
				const current = previousFavorites ?? [];
				nextFavoriteIds = patch.favorite
					? current.includes(bamabinId)
						? current
						: [...current, bamabinId]
					: current.filter((value) => value !== bamabinId);
			}
			rememberLibrary(
				previous.map((row) => (row.id === id ? { ...row, ...patch } : row)),
				nextFavoriteIds,
			);
		}
		setBusy(`save:${id}`);
		try {
			const response = await fetch("/api/library", {
				method: "PATCH",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ id, patch }),
			});
			const body = (await response.json()) as {
				items?: LibraryItem[];
				item?: LibraryItem;
				error?: string;
			};
			if (seq !== saveSeq.current) return;
			if (!response.ok) {
				rememberLibrary(previous, previousFavorites ?? undefined);
				setFavoriteIds(previousFavorites);
				toast.error(body.error || "Could not save that change.");
				return;
			}
			if (!body.items) return;
			if (before) {
				const message = savedMessage(before, patch);
				toast.success(message.title, {
					description: message.description,
					duration: 2800,
				});
			}
			let nextFavoriteIds: number[] | undefined;
			if (typeof patch.favorite === "boolean" && body.item?.bamabinId != null) {
				const bamabinId = body.item.bamabinId;
				const current = favoriteIds ?? [];
				nextFavoriteIds = patch.favorite
					? current.includes(bamabinId)
						? current
						: [...current, bamabinId]
					: current.filter((value) => value !== bamabinId);
			}
			rememberLibrary(body.items, nextFavoriteIds);
		} catch {
			if (seq !== saveSeq.current) return;
			rememberLibrary(previous, previousFavorites ?? undefined);
			setFavoriteIds(previousFavorites);
			toast.error("Could not save that change.");
		} finally {
			if (seq === saveSeq.current) setBusy(null);
		}
	}

	async function removeFromLibrary(id: string) {
		const row = [...items, ...ephemeral].find((item) => item.id === id);
		if (!row) return;
		const name = cleanCatalogTitle(row.title);
		const onlyEphemeral =
			ephemeral.some((item) => item.id === id) &&
			!items.some((item) => item.id === id);

		const previousItems = items;
		const previousEphemeral = ephemeral;
		const previousFavorites = favoriteIds;
		const previousSelected = selectedId;

		function restore() {
			rememberLibrary(previousItems, previousFavorites ?? undefined);
			setFavoriteIds(previousFavorites);
			setEphemeral(previousEphemeral);
			setSelectedId(previousSelected);
		}

		if (onlyEphemeral) {
			setEphemeral((prev) => prev.filter((item) => item.id !== id));
			setSelectedId(null);
			toast.success("Removed from library", {
				description: name,
				duration: 2800,
			});
			return;
		}

		const nextItems = items.filter((item) => item.id !== id);
		let nextFavoriteIds = favoriteIds;
		if (row.bamabinId != null && isFavorite(row) && favoriteIds) {
			nextFavoriteIds = favoriteIds.filter((value) => value !== row.bamabinId);
		}
		rememberLibrary(nextItems, nextFavoriteIds ?? undefined);
		setEphemeral((prev) => prev.filter((item) => item.id !== id));
		setSelectedId(null);

		try {
			const response = await fetch(`/api/library?id=${encodeURIComponent(id)}`, {
				method: "DELETE",
			});
			const body = (await response.json()) as {
				items?: LibraryItem[];
				error?: string;
			};
			if (!response.ok) {
				restore();
				toast.error(body.error || "Could not remove that title.");
				return;
			}
			if (body.items) rememberLibrary(body.items);
			toast.success("Removed from library", {
				description: name,
				duration: 2800,
			});
		} catch {
			restore();
			toast.error("Could not remove that title.");
		}
	}

	async function logout() {
		setBusy("logout");
		await fetch("/api/auth/logout", { method: "POST" });
		queryClient.clear();
		setLoggedIn(false);
		setUsername("");
		setBusy(null);
	}

	if (!loggedIn) {
		return (
			<Login
				onSuccess={(name) => {
					setUsername(name);
					setLoggedIn(true);
					setSettingsOpen(false);
				}}
			/>
		);
	}

	if (settingsOpen) {
		return (
			<Settings
				username={username}
				busy={busy}
				onBack={() => setSettingsOpen(false)}
				onLogout={logout}
				onSync={() => syncFromBamabin(false)}
				onDevicesChange={setDevices}
			/>
		);
	}

	const shelfLabel =
		FILTERS.find((filter) => filter.id === status)?.label ?? "Library";

	return (
		<main className="mx-auto min-h-screen max-w-lg px-4 pb-16">
			<header className="sticky top-0 z-20 -mx-4 border-b border-[var(--line)] bg-white/95 px-4 pt-4 backdrop-blur">
				<div className="flex items-center justify-between gap-3">
					<h1 className="serif flex min-w-0 items-center gap-2 text-[1.7rem] leading-none">
						<ShelfIcon id={status} size={24} fit />
						<span className="truncate">{shelfLabel}</span>
					</h1>
					<button
						type="button"
						aria-label="Settings"
						onClick={() => setSettingsOpen(true)}
						className="-mr-1.5 shrink-0 rounded-full p-1.5 text-[var(--muted)]"
					>
						<GearIcon />
					</button>
				</div>

				<div className="scroll-row mt-3 flex justify-between overflow-x-auto">
					{FILTERS.map((filter) => (
						<button
							key={filter.id}
							type="button"
							title={filter.label}
							aria-label={`${filter.label}, ${counts[filter.id]}`}
							onClick={() => setStatus(filter.id)}
							className={`flex flex-1 justify-center items-center gap-1 border-b-2 px-1.5 pb-1.5 pt-1 text-sm ${status === filter.id ? "border-[var(--ink)] text-[var(--ink)]" : "border-transparent text-[var(--muted)]"}`}
						>
							<ShelfIcon id={filter.id} />
							<span className="tabular-nums">{counts[filter.id]}</span>
						</button>
					))}
				</div>
			</header>

			{busy ? <BusyBar busy={busy} /> : null}

			<div className="relative mt-2 flex items-center gap-2">
				<label className="sr-only" htmlFor="search">
					Search films and series
				</label>
				<input
					id="search"
					value={query}
					onChange={(event) => setQuery(event.target.value)}
					placeholder="Add a film or series"
					className="min-w-0 flex-1 rounded-lg border border-[var(--line)] bg-[var(--soft)] px-3 py-2 text-base outline-none placeholder:text-[#b0b0b0]"
				/>
				<div className="flex shrink-0">
					{(
						[
							["all", "Both"],
							["movie", "Films"],
							["series", "Series"],
						] as const
					).map(([value, label]) => (
						<button
							key={value}
							type="button"
							title={label}
							aria-label={label}
							aria-pressed={kind === value}
							onClick={() => setKind(value)}
							className={`p-2 ${kind === value ? "text-[var(--ink)]" : "text-[var(--muted)]"}`}
						>
							<KindIcon id={value} />
						</button>
					))}
				</div>
				{query.trim().length >= 2 ? (
					<div className="absolute left-0 right-0 top-full z-20 mt-1 overflow-hidden rounded-2xl border border-[var(--line)] bg-white shadow-[var(--shadow)]">
						{searching && hits.length === 0 ? (
							<p className="px-4 py-3 text-sm text-[var(--muted)]">Looking…</p>
						) : null}
						{!searching && hits.length === 0 ? (
							<p className="px-4 py-3 text-sm text-[var(--muted)]">
								Nothing matched.
							</p>
						) : null}
						{hits.map((hit) => {
							const name = cleanCatalogTitle(hit.title);
							const owned = items.some(
								(item) =>
									item.id ===
									(hit.bamabinId ? `bamabin:${hit.bamabinId}` : hit.key),
							);
							return (
								<div
									key={hit.key}
									className="flex items-center gap-3 border-t border-[var(--line)] px-3 py-2 first:border-t-0"
								>
									<Poster
										url={hit.posterUrl}
										title={hit.title}
										className="h-14 w-10"
									/>
									<div className="min-w-0 flex-1">
										<p
											className={`truncate text-sm ${hasPersian(name) ? "fa" : ""}`}
											dir={hasPersian(name) ? "rtl" : undefined}
											lang={hasPersian(name) ? "fa" : undefined}
										>
											{name}
										</p>
										<p className="truncate text-xs text-[var(--muted)]">
											{hit.kind === "movie" ? "Film" : "Series"}
											{hit.year ? ` · ${hit.year}` : ""}
											{hit.faTitle ? (
												<>
													{" · "}
													<Fa>{hit.faTitle}</Fa>
												</>
											) : null}
											{hit.imdbRating ? ` · ${hit.imdbRating}` : ""}
										</p>
									</div>
									{owned ? (
										<span className="text-xs text-[var(--muted)]">
											In library
										</span>
									) : (
										<div className="flex gap-1">
											<button
												type="button"
												disabled={busy != null}
												className="rounded-full bg-[var(--soft)] px-3 py-1 text-xs disabled:opacity-50"
												onClick={() => addHit(hit, "candidate")}
											>
												{busy === `add:${hit.key}` ? "…" : "Candidate"}
											</button>
											<button
												type="button"
												disabled={busy != null}
												className="rounded-full bg-[var(--soft)] px-3 py-1 text-xs disabled:opacity-50"
												onClick={() => addHit(hit, "queue")}
											>
												{busy === `add:${hit.key}` ? "…" : "Queue"}
											</button>
											<button
												type="button"
												disabled={busy != null}
												className="rounded-full bg-[var(--ink)] px-3 py-1 text-xs text-white disabled:opacity-50"
												onClick={() => addHit(hit, "watching")}
											>
												{busy === `add:${hit.key}` ? "…" : "Start"}
											</button>
										</div>
									)}
								</div>
							);
						})}
					</div>
				) : null}
			</div>

			{loadingShelves && visible.length === 0 ? (
				<p className="mt-10 text-sm text-[var(--muted)]">Loading…</p>
			) : null}
			{!loadingShelves && visible.length === 0 ? (
				<section className="mt-20 max-w-md">
					<p className="serif text-3xl">Nothing in this shelf yet.</p>
					<p className="mt-3 text-sm leading-6 text-[var(--muted)]">
						{accountLimited &&
						(status === "queue" || status === "unwatchedSeries")
							? "Bamabin blocked this list because the account is at its device limit."
							: status === "paused"
								? "Nothing is set aside. Open a title you started and mark it paused."
								: status === "candidate"
									? "Nothing to consider yet. Search above and add a title as a candidate."
									: status === "unwatchedSeries"
										? "No unwatched series yet. They come from the Bamabin not-watched list."
										: status === "queue"
											? "Search above or sync from Bamabin. Favorites show with a heart on this shelf."
											: "Search above and add a title."}
					</p>
					{accountLimited &&
					devices.length &&
					(status === "queue" || status === "unwatchedSeries") ? (
						<p className="mt-3 text-sm leading-6 text-[var(--muted)]">
							Signed-in devices:{" "}
							{devices.map((device) => device.label).join(", ")}. Remove one in
							Settings, then sign in again.
						</p>
					) : null}
				</section>
			) : null}
			{visible.length ? (
				<ul className="mt-2 divide-y divide-[var(--line)]">
					{visible.map((item) => {
						const spot = progressSpot(item);
						const percent = spot?.progress ?? null;
						const watchedLabel =
							item.kind === "movie" && spot?.watchedSeconds != null
								? formatWatchTime(spot.watchedSeconds)
								: null;
						const place =
							spot?.episode != null
								? spot.season
									? `S${spot.season} E${spot.episode}`
									: `E${spot.episode}`
								: null;
						const name = cleanCatalogTitle(item.title);
						const year =
							item.year && !name.trim().endsWith(String(item.year))
								? String(item.year)
								: null;
						const favorite = isFavorite(item);
						return (
							<li key={item.id}>
								<button
									type="button"
									onClick={() => setSelectedId(item.id)}
									className="flex w-full items-center gap-3 py-2.5 text-left"
								>
									<Poster
										url={item.posterUrl}
										title={item.title}
										className="h-[4.25rem] w-11 shrink-0"
									/>
									<span className="min-w-0 flex-1">
										<span
											className={`${hasPersian(name) ? "fa" : "serif"} block truncate text-xl leading-tight`}
											dir={hasPersian(name) ? "rtl" : undefined}
											lang={hasPersian(name) ? "fa" : undefined}
										>
											{name}
										</span>
										{place || (item.faTitle && item.faTitle !== name) ? (
											<span className="mt-0.5 block truncate text-sm text-[var(--muted)]">
												{place}
												{place && item.faTitle && item.faTitle !== name
													? " · "
													: null}
												{item.faTitle && item.faTitle !== name ? (
													<Fa>{item.faTitle}</Fa>
												) : null}
											</span>
										) : null}
										{percent != null ? (
											<span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-[var(--line)]">
												<span
													className="block h-full rounded-full bg-[var(--ink)]"
													style={{
														width: `${Math.max(4, Math.min(100, Math.round(percent)))}%`,
													}}
												/>
											</span>
										) : null}
									</span>
									<span className="flex shrink-0 items-center gap-2">
										{favorite ? (
											<span className="text-[#e11d48]" aria-hidden>
												<Heart filled size={16} />
											</span>
										) : null}
										<span className="text-sm tabular-nums text-[var(--muted)]">
											{watchedLabel ??
												(percent != null ? `${percent}%` : year)}
										</span>
									</span>
								</button>
							</li>
						);
					})}
				</ul>
			) : null}

			{selected ? (
				<Detail
					item={{ ...selected, favorite: isFavorite(selected) }}
					saving={busy === `save:${selected.id}`}
					accountLimited={accountLimited}
					devices={devices}
					onClose={() => setSelectedId(null)}
					onChange={(patch) => update(selected.id, patch)}
					onBrowseCatalog={browseCatalog}
					onRemove={() => void removeFromLibrary(selected.id)}
				/>
			) : null}
		</main>
	);
}

function watchStatusPatch(
	item: LibraryItem,
	status: WatchStatus,
): Partial<LibraryItem> {
	if (status === "watching" || status === "paused") return { status };
	const episodes = (item.episodes ?? []).flatMap((episode) => {
		if (episode.state !== "viewing") return [episode];
		if (status === "watched")
			return [{ ...episode, state: "watched" as const, progressPercent: 100 }];
		return [];
	});
	return {
		status,
		episodes,
		progressPercent: status === "watched" ? 100 : undefined,
	};
}

function markEpisode(
	item: LibraryItem,
	season: number,
	episode: number,
): Partial<LibraryItem> {
	const episodes = [...(item.episodes ?? [])];
	const index = episodes.findIndex(
		(row) => row.season === season && row.episode === episode,
	);
	if (episodes[index]?.state === "watched") episodes.splice(index, 1);
	else if (index >= 0)
		episodes[index] = {
			season,
			episode,
			state: "watched",
			progressPercent: 100,
		};
	else
		episodes.push({ season, episode, state: "watched", progressPercent: 100 });
	const viewing = episodes.find((row) => row.state === "viewing");
	return {
		episodes,
		season: viewing?.season ?? season,
		episode: viewing?.episode ?? episode,
		progressPercent: viewing
			? viewing.progressPercent
			: episodes.some((row) => row.season === season && row.episode === episode)
				? 100
				: undefined,
	};
}

function Poster({
	url,
	title,
	className,
}: { url?: string; title: string; className: string }) {
	const src = posterProxy(url);
	const imageRef = useRef<HTMLImageElement>(null);
	const [ready, setReady] = useState(false);
	const [failed, setFailed] = useState(false);

	useLayoutEffect(() => {
		const node = imageRef.current;
		if (!node) return;
		let cancelled = false;
		const show = () => {
			if (!cancelled && node.naturalWidth > 0) setReady(true);
		};
		if (node.complete && node.naturalWidth > 0) {
			setReady(true);
			return;
		}
		setFailed(false);
		setReady(false);
		node.addEventListener("load", show);
		node.decode?.().then(show).catch(() => {
			if (!cancelled && node.complete && node.naturalWidth === 0)
				setFailed(true);
		});
		return () => {
			cancelled = true;
			node.removeEventListener("load", show);
		};
	}, [src]);

	const letter = (
		<div className="flex h-full w-full items-end p-3">
			<span className="serif text-2xl leading-none">{title.slice(0, 1)}</span>
		</div>
	);

	return (
		<div
			className={`relative overflow-hidden rounded-md bg-[var(--soft)] ${className}`}
		>
			{src && !failed ? (
				<>
					{ready ? null : (
						<div className="skeleton absolute inset-0" aria-hidden />
					)}
					{/* Posters are proxied from TMDB and Bamabin; next/image remote config is unnecessary here. */}
					{/* eslint-disable-next-line @next/next/no-img-element */}
					<img
						ref={imageRef}
						src={src}
						alt=""
						loading="lazy"
						decoding="async"
						onLoad={() => setReady(true)}
						onError={() => setFailed(true)}
						className={`h-full w-full object-cover transition-opacity duration-500 ease-out motion-reduce:transition-none ${ready ? "opacity-100" : "opacity-0"}`}
					/>
				</>
			) : (
				letter
			)}
		</div>
	);
}

function PlaceCard({
	label,
	season,
	episode,
	progress,
	watchedSeconds,
	durationSeconds,
	color,
}: {
	label: string;
	season?: number;
	episode?: number;
	progress?: number;
	watchedSeconds?: number;
	durationSeconds?: number;
	color: string;
}) {
	const percent =
		progress == null ? null : Math.max(0, Math.min(100, Math.round(progress)));
	const clock =
		watchedSeconds != null
			? durationSeconds != null
				? `${formatWatchTime(watchedSeconds)} of ${formatWatchTime(durationSeconds)}`
				: formatWatchTime(watchedSeconds)
			: null;
	const place =
		episode != null
			? season != null
				? `S${season} E${episode}`
				: `E${episode}`
			: null;
	return (
		<div className="mt-4">
			<div className="flex items-baseline justify-between gap-3 text-sm">
				<p>
					<span className="text-[var(--muted)]">{label}</span>
					{place ? (
						<>
							<span className="text-[var(--muted)]"> · </span>
							<span className="tabular-nums">{place}</span>
						</>
					) : null}
					{clock ? (
						<>
							<span className="text-[var(--muted)]"> · </span>
							<span className="tabular-nums">{clock}</span>
						</>
					) : null}
				</p>
				{percent != null ? (
					<p className="tabular-nums text-base font-medium">{percent}%</p>
				) : null}
			</div>
			{percent != null ? (
				<div className="mt-2 h-0.5 overflow-hidden rounded-full bg-[var(--line)]">
					<div
						className="h-full rounded-full"
						style={{
							width: `${percent === 0 ? 0 : Math.max(4, percent)}%`,
							background: color,
						}}
					/>
				</div>
			) : null}
		</div>
	);
}

function Detail({
	item,
	saving,
	accountLimited,
	devices,
	onClose,
	onChange,
	onBrowseCatalog,
	onRemove,
}: {
	item: LibraryItem;
	saving: boolean;
	accountLimited: boolean;
	devices: BamabinDevice[];
	onClose: () => void;
	onChange: (patch: Partial<LibraryItem>) => void;
	onBrowseCatalog: (title: CatalogTitle) => void;
	onRemove: () => void;
}) {
	const when = formatWhen(item.watchedAt);
	const [open, setOpen] = useState(false);
	const closing = useRef(false);
	const closeTimer = useRef<number | null>(null);
	const onCloseRef = useRef(onClose);
	onCloseRef.current = onClose;

	useEffect(() => {
		if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
			setOpen(true);
			return;
		}
		const frame = requestAnimationFrame(() => {
			requestAnimationFrame(() => setOpen(true));
		});
		return () => cancelAnimationFrame(frame);
	}, []);

	useEffect(() => {
		return () => {
			if (closeTimer.current != null) window.clearTimeout(closeTimer.current);
		};
	}, []);

	function requestClose() {
		if (closing.current) return;
		closing.current = true;
		if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
			onCloseRef.current();
			return;
		}
		setOpen(false);
		closeTimer.current = window.setTimeout(() => onCloseRef.current(), 420);
	}
	const titleQuery = useQuery({
		queryKey: ["title", item.bamabinId],
		enabled: Boolean(item.bamabinId),
		staleTime: 30 * 60_000,
		queryFn: async () => {
			const response = await fetch(`/api/title/${item.bamabinId}`);
			const body = (await response.json()) as { detail?: TitleDetail };
			return body.detail ?? null;
		},
	});
	const detail = titleQuery.data ?? null;
	const loadingDetail = Boolean(item.bamabinId) && titleQuery.isLoading;
	const [castMember, setCastMember] = useState<CastMember | null>(null);

	useEffect(() => {
		setCastMember(null);
	}, [item.id]);

	const personQuery = useQuery({
		queryKey: ["person", castMember?.id, castMember?.pageUrl],
		enabled: Boolean(castMember),
		staleTime: 30 * 60_000,
		queryFn: async () => {
			if (!castMember) return null;
			const params = new URLSearchParams({ name: castMember.name });
			if (castMember.pageUrl) params.set("link", castMember.pageUrl);
			if (castMember.avatarUrl) params.set("avatar", castMember.avatarUrl);
			const response = await fetch(
				`/api/person/${castMember.id}?${params.toString()}`,
			);
			const body = (await response.json()) as {
				person?: PersonDetail;
				error?: string;
			};
			if (!response.ok) throw new Error(body.error || "Could not load person.");
			return body.person ?? null;
		},
	});

	function browseFromDetail(title: CatalogTitle) {
		setCastMember(null);
		onBrowseCatalog(title);
	}

	useEffect(() => {
		const scrollY = window.scrollY;
		const { style } = document.body;
		const previous = {
			position: style.position,
			top: style.top,
			left: style.left,
			right: style.right,
			width: style.width,
			overflow: style.overflow,
		};
		style.position = "fixed";
		style.top = `-${scrollY}px`;
		style.left = "0";
		style.right = "0";
		style.width = "100%";
		style.overflow = "hidden";
		return () => {
			style.position = previous.position;
			style.top = previous.top;
			style.left = previous.left;
			style.right = previous.right;
			style.width = previous.width;
			style.overflow = previous.overflow;
			window.scrollTo(0, scrollY);
		};
	}, []);

	const poster = detail?.posterUrl || item.posterUrl;
	const backdrop = detail?.backdropUrl || poster;
	const title = cleanCatalogTitle(detail?.title || item.title);
	const faTitle = detail?.faTitle || item.faTitle;
	const positioned =
		item.status === "watching" || item.status === "paused"
			? {
					...item,
					season:
						item.kind === "series" ? (item.season ?? detail?.season) : item.season,
					episode:
						item.kind === "series"
							? (item.episode ?? detail?.episode)
							: item.episode,
					progressPercent: item.progressPercent ?? detail?.watchProgress,
					progressSeconds: item.progressSeconds ?? detail?.watchSeconds,
					durationSeconds: item.durationSeconds ?? detail?.durationSeconds,
				}
			: item;
	const watchingAt =
		item.status === "watching" ? progressSpot(positioned) : null;
	const pausedAt = item.status === "paused" ? progressSpot(positioned) : null;
	const ratings = [
		detail?.imdbRating != null
			? { label: "IMDb", value: String(detail.imdbRating) }
			: item.imdbRating != null
				? { label: "IMDb", value: String(item.imdbRating) }
				: null,
		detail?.rotten ? { label: "Rotten", value: detail.rotten } : null,
		detail?.metacritic ? { label: "Meta", value: detail.metacritic } : null,
		detail?.likePercent != null
			? { label: "Liked", value: `${detail.likePercent}%` }
			: null,
	].filter(
		(rating): rating is { label: string; value: string } => rating != null,
	);
	const metaLine = [
		detail?.catalogSize,
		detail?.year ?? item.year,
		detail?.runtime && !detail?.catalogSize?.includes(detail.runtime)
			? detail.runtime
			: null,
		detail?.age && detail.age !== "نامشخص" ? detail.age : null,
		detail?.imdbVotes ? `${detail.imdbVotes.toLocaleString()} votes` : null,
		when,
	].filter(Boolean);
	const overviewEn =
		detail?.overview ?? (detail?.overviewFa ? undefined : item.overview);
	const overviewFa = detail?.overviewFa;

	return (
		<div className="fixed inset-0 z-30 flex justify-end">
			<div
				className={`absolute inset-0 bg-black/45 transition-opacity duration-[380ms] ease-out motion-reduce:transition-none ${open ? "opacity-100" : "opacity-0"}`}
				onClick={requestClose}
			/>
			<aside
				className={`relative z-10 h-full w-full max-w-2xl overflow-y-auto overscroll-contain bg-white shadow-[var(--shadow)] transition-transform duration-[380ms] ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none ${
					open
						? "translate-x-0 translate-y-0"
						: "translate-y-full sm:translate-x-full sm:translate-y-0"
				}`}
				onClick={(event) => event.stopPropagation()}
				onTransitionEnd={(event) => {
					if (event.target !== event.currentTarget) return;
					if (event.propertyName !== "translate" || !closing.current) return;
					if (closeTimer.current != null)
						window.clearTimeout(closeTimer.current);
					onCloseRef.current();
				}}
			>
				<button
					type="button"
					onClick={requestClose}
					className="absolute right-4 top-4 z-20 rounded-full bg-black/45 px-3 py-1.5 text-sm text-white backdrop-blur-sm"
				>
					Close
				</button>

				{castMember ? (
					<PersonPanel
						person={personQuery.data ?? null}
						fallback={castMember}
						loading={personQuery.isLoading}
						onBack={() => setCastMember(null)}
						onPick={browseFromDetail}
					/>
				) : (
					<>
						<div className="relative h-56 bg-[var(--soft)] sm:h-72">
							<Cover url={backdrop} />
							<div className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_top,white_0%,rgba(255,255,255,0.92)_14%,transparent_46%,rgba(0,0,0,0.28)_100%)]" />
						</div>

						<div className="px-6 pb-12 sm:px-8">
							<div className="flex items-end gap-4 sm:gap-5">
								<Poster
									url={poster}
									title={title}
									className="relative z-10 -mt-16 aspect-[2/3] w-28 shrink-0 shadow-[0_12px_40px_rgba(0,0,0,0.28)] ring-4 ring-white sm:-mt-24 sm:w-40"
								/>
								<div className="min-w-0 flex-1 pb-1">
									<p className="text-[11px] uppercase tracking-[0.22em] text-[var(--muted)]">
										{item.kind === "movie" ? "Film" : "Series"}
									</p>
									<h2
										className={`${hasPersian(title) ? "fa" : "serif"} mt-1 line-clamp-3 text-balance text-2xl leading-snug sm:text-4xl`}
										dir={hasPersian(title) ? "rtl" : "ltr"}
										lang={hasPersian(title) ? "fa" : undefined}
										title={title}
									>
										{title}
									</h2>
									{faTitle && faTitle !== title ? (
										<p className="mt-2 text-left text-base text-[var(--muted)] sm:text-lg">
											<Fa>{faTitle}</Fa>
										</p>
									) : null}
								</div>
							</div>

							{loadingDetail ? (
								<DetailLoading series={item.kind === "series"} />
							) : (
								<>
									{metaLine.length ? (
										<p className="mt-5 text-sm leading-6 text-[var(--muted)]">
											{metaLine.join(" · ")}
										</p>
									) : null}
									{ratings.length ? (
										<div className="mt-3 flex flex-wrap gap-2">
											{ratings.map((rating) => (
												<span
													key={rating.label}
													className="rounded-full bg-[var(--soft)] px-2.5 py-1 text-xs"
												>
													<span className="text-[var(--muted)]">
														{rating.label}
													</span>{" "}
													<span className="tabular-nums">{rating.value}</span>
												</span>
											))}
										</div>
									) : null}
									{detail?.statusText ? (
										<p
											className={`mt-4 text-sm ${hasPersian(detail.statusText) ? "fa" : ""}`}
											dir={hasPersian(detail.statusText) ? "rtl" : undefined}
											lang={hasPersian(detail.statusText) ? "fa" : undefined}
										>
											{detail.statusText}
										</p>
									) : null}
									{detail?.updateText ? (
										<p
											className={`mt-2 text-sm leading-6 text-[#3a3a3a] ${hasPersian(detail.updateText) ? "fa" : ""}`}
											dir={hasPersian(detail.updateText) ? "rtl" : undefined}
											lang={hasPersian(detail.updateText) ? "fa" : undefined}
										>
											{detail.updateText}
										</p>
									) : null}

									<div className="mt-6">
										<div className="flex items-center gap-1">
											<div
												className="grid min-w-0 flex-1 grid-cols-5"
												role="group"
												aria-label="Watch status"
											>
												{(
													[
														"candidate",
														"queue",
														"watching",
														"paused",
														"watched",
													] as const
												).map((value) => {
													const selected = item.status === value;
													const color = STATUS_COLOR[value];
													return (
														<button
															key={value}
															type="button"
															aria-pressed={selected}
															aria-label={STATUS_LABEL[value]}
															onClick={() => {
																if (selected) return;
																onChange(watchStatusPatch(item, value));
															}}
															className={`flex h-11 items-center justify-center ${selected ? "" : "text-[var(--muted)]"}`}
															style={selected ? { color } : undefined}
														>
															<ShelfIcon id={value} size={22} />
														</button>
													);
												})}
											</div>
											<div
												className="w-px self-stretch bg-[var(--line)]"
												aria-hidden
											/>
											<button
												type="button"
												disabled={saving}
												aria-pressed={Boolean(item.favorite)}
												aria-label={
													item.favorite
														? "Remove from favorites"
														: "Add to favorites"
												}
												onClick={() => onChange({ favorite: !item.favorite })}
												className={`flex h-11 w-11 shrink-0 items-center justify-center disabled:opacity-50 ${item.favorite ? "text-[#e11d48]" : "text-[var(--muted)]"}`}
											>
												{item.favorite ? (
													<Heart filled />
												) : (
													<ShelfIcon id="favorites" size={22} />
												)}
											</button>
										</div>
										<p className="friendly mt-1 flex flex-wrap items-end justify-center gap-x-2 gap-y-1 text-center text-sm font-semibold">
											<span
												className="relative inline-block pb-1"
												style={{ color: STATUS_COLOR[item.status] }}
											>
												{STATUS_LABEL[item.status]}
												<span
													aria-hidden
													className="absolute inset-x-0 bottom-0 h-[3px] rounded-full"
													style={{
														backgroundImage: `repeating-linear-gradient(-45deg, ${STATUS_COLOR[item.status]} 0 1.5px, transparent 1.5px 3.5px)`,
													}}
												/>
											</span>
										</p>
									</div>

									{watchingAt ? (
										<PlaceCard
											label="Watching now"
											season={watchingAt.season}
											episode={watchingAt.episode}
											progress={watchingAt.progress}
											watchedSeconds={watchingAt.watchedSeconds}
											durationSeconds={watchingAt.durationSeconds}
											color={STATUS_COLOR.watching}
										/>
									) : null}

									{pausedAt ? (
										<PlaceCard
											label="Paused at"
											season={pausedAt.season}
											episode={pausedAt.episode}
											progress={pausedAt.progress}
											watchedSeconds={pausedAt.watchedSeconds}
											durationSeconds={pausedAt.durationSeconds}
											color={STATUS_COLOR.paused}
										/>
									) : null}

									{item.kind === "series" ? (
										<EpisodeBoard
											item={positioned}
											seasons={detail?.seasons ?? []}
											loading={loadingDetail}
											saving={saving}
											accountLimited={
												accountLimited || Boolean(detail?.accessLimited)
											}
											devices={devices}
											onMark={(season, episode) =>
												onChange(markEpisode(item, season, episode))
											}
										/>
									) : null}

									{overviewEn || overviewFa ? (
										<p className="mt-8 text-[11px] uppercase tracking-[0.18em] text-[var(--muted)]">
											overview
										</p>
									) : null}
									{overviewEn ? (
										<p className="mt-1 text-sm leading-6 text-[#3a3a3a]">
											{overviewEn}
										</p>
									) : null}
									{overviewFa ? (
										<p
											className={`fa ${overviewEn ? "mt-4" : "mt-1"} text-sm leading-6 text-[#3a3a3a]`}
											dir="rtl"
										>
											{overviewFa}
										</p>
									) : null}

									{detail?.countries?.length ||
									detail?.languages?.length ||
									detail?.networks?.length ? (
										<div className="mt-8 grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-3">
											<MetaList label="Countries" values={detail?.countries} />
											<MetaList label="Languages" values={detail?.languages} />
											<MetaList label="Networks" values={detail?.networks} />
										</div>
									) : null}
									{detail?.related?.length ? (
										<div className="mt-8">
											<h3 className="text-[11px] uppercase tracking-[0.18em] text-[var(--muted)]">
												Related
											</h3>
											<div className="mt-3">
												<CatalogStrip
													titles={detail.related}
													onPick={browseFromDetail}
												/>
											</div>
										</div>
									) : null}

									{detail?.cast?.length ? (
										<div className="mt-8">
											<h3 className="text-[11px] uppercase tracking-[0.18em] text-[var(--muted)]">
												Cast
											</h3>
											<div className="mt-3">
												<CastRow cast={detail.cast} onSelect={setCastMember} />
											</div>
										</div>
									) : null}

									{detail?.pageUrl || item.pageUrl ? (
										<a
											href={detail?.pageUrl || item.pageUrl}
											target="_blank"
											rel="noreferrer"
											className="mt-8 inline-block text-sm underline underline-offset-4"
										>
											Open on Bamabin
										</a>
									) : null}

									<button
										type="button"
										disabled={saving}
										onClick={onRemove}
										className="mt-8 block text-sm text-[var(--muted)] underline-offset-4 hover:text-[var(--ink)] hover:underline disabled:opacity-50"
									>
										Remove from library
									</button>
								</>
							)}
						</div>
					</>
				)}
			</aside>
		</div>
	);
}

function CastAvatar({
	url,
	name,
	className = "h-16 w-16",
}: {
	url?: string;
	name: string;
	className?: string;
}) {
	const src = posterProxy(url);
	const shell = `${className} shrink-0 rounded-lg ring-1 ring-[var(--line)]`;
	if (src) {
		return (
			<img
				src={src}
				alt=""
				className={`${shell} object-cover`}
				loading="lazy"
			/>
		);
	}
	return (
		<div
			className={`flex items-center justify-center bg-[var(--soft)] text-sm font-medium text-[var(--ink)] ${shell}`}
		>
			{name.trim().slice(0, 1).toUpperCase() || "?"}
		</div>
	);
}

function CastRow({
	cast,
	onSelect,
}: {
	cast: CastMember[];
	onSelect: (member: CastMember) => void;
}) {
	return (
		<div className="-mx-1 flex gap-4 overflow-x-auto pb-1">
			{cast.map((member) => (
				<button
					key={member.id}
					type="button"
					onClick={() => onSelect(member)}
					className="flex w-[4.75rem] shrink-0 flex-col items-center gap-2 text-center"
				>
					<CastAvatar url={member.avatarUrl} name={member.name} />
					<span className="line-clamp-2 text-xs leading-tight text-[var(--ink)]">
						{member.name}
					</span>
				</button>
			))}
		</div>
	);
}

function catalogTitleKey(title: CatalogTitle) {
	return title.bamabinId ?? title.pageUrl ?? `${title.kind}:${title.title}`;
}

function CatalogCard({
	title,
	onPick,
}: {
	title: CatalogTitle;
	onPick: (title: CatalogTitle) => void;
}) {
	return (
		<button
			type="button"
			onClick={() => onPick(title)}
			className="w-full text-left"
		>
			<Poster
				url={title.posterUrl}
				title={title.title}
				className="aspect-[2/3] w-full rounded-lg shadow-sm ring-1 ring-[var(--line)]"
			/>
			<p className="mt-2 line-clamp-2 text-xs leading-snug">{title.title}</p>
			{title.year != null ? (
				<p className="mt-0.5 text-[11px] tabular-nums text-[var(--muted)]">
					{title.year}
				</p>
			) : null}
		</button>
	);
}

function CatalogStrip({
	titles,
	onPick,
}: {
	titles: CatalogTitle[];
	onPick: (title: CatalogTitle) => void;
}) {
	return (
		<ul className="-mx-1 flex list-none gap-3 overflow-x-auto pb-1">
			{titles.map((title) => (
				<li
					key={catalogTitleKey(title)}
					className="w-[6.5rem] shrink-0 sm:w-[7.25rem]"
				>
					<CatalogCard title={title} onPick={onPick} />
				</li>
			))}
		</ul>
	);
}

function CatalogGrid({
	titles,
	onPick,
}: {
	titles: CatalogTitle[];
	onPick: (title: CatalogTitle) => void;
}) {
	return (
		<ul className="grid list-none grid-cols-3 gap-x-3 gap-y-5 sm:grid-cols-4">
			{titles.map((title) => (
				<li key={catalogTitleKey(title)}>
					<CatalogCard title={title} onPick={onPick} />
				</li>
			))}
		</ul>
	);
}

function PersonPanel({
	person,
	fallback,
	loading,
	onBack,
	onPick,
}: {
	person: PersonDetail | null;
	fallback: CastMember;
	loading: boolean;
	onBack: () => void;
	onPick: (title: CatalogTitle) => void;
}) {
	const name = person?.name ?? fallback.name;
	const avatar = person?.avatarUrl ?? fallback.avatarUrl;
	const filmography = person?.filmography ?? [];

	return (
		<div className="px-6 pb-12 pt-6 sm:px-8">
			<button
				type="button"
				onClick={onBack}
				className="text-sm text-[var(--muted)] underline-offset-4 hover:underline"
			>
				Back to title
			</button>
			<div className="mt-6 flex flex-col items-center text-center sm:flex-row sm:items-end sm:gap-5 sm:text-left">
				<CastAvatar
					url={avatar}
					name={name}
					className="h-24 w-24 sm:h-28 sm:w-28"
				/>
				<div className="mt-4 min-w-0 sm:mt-0 sm:flex-1">
					<p className="text-[11px] uppercase tracking-[0.22em] text-[var(--muted)]">
						Cast
					</p>
					<h2 className="serif mt-1 text-3xl leading-snug sm:text-4xl">
						{name}
					</h2>
				</div>
			</div>

			{loading ? (
				<p className="mt-10 text-sm text-[var(--muted)]">
					Loading filmography…
				</p>
			) : filmography.length ? (
				<div className="mt-10">
					<h3 className="text-[11px] uppercase tracking-[0.18em] text-[var(--muted)]">
						Filmography
					</h3>
					<div className="mt-3">
						<CatalogGrid titles={filmography} onPick={onPick} />
					</div>
				</div>
			) : (
				<p className="mt-10 text-sm leading-6 text-[var(--muted)]">
					No titles found on Bamabin for this person.
				</p>
			)}

			{person?.pageUrl ? (
				<a
					href={person.pageUrl}
					target="_blank"
					rel="noreferrer"
					className="mt-8 inline-block text-sm underline underline-offset-4"
				>
					Open on Bamabin
				</a>
			) : null}
		</div>
	);
}

function DetailLoading({ series }: { series: boolean }) {
	return (
		<div className="mt-6" aria-live="polite" aria-busy="true">
			<p className="sr-only">Loading</p>
			<div className="skeleton h-3 w-44 rounded-full" />
			<div className="mt-3 flex gap-2">
				<div className="skeleton h-6 w-16 rounded-full" />
				<div className="skeleton h-6 w-20 rounded-full" />
				<div className="skeleton h-6 w-14 rounded-full" />
			</div>
			<div className="mt-6 flex gap-3">
				<div className="skeleton h-3.5 w-3.5 rounded-full" />
				<div className="skeleton h-3.5 w-16 rounded-full" />
				<div className="skeleton h-3.5 w-24 rounded-full" />
				<div className="skeleton h-3.5 w-14 rounded-full" />
				<div className="skeleton h-3.5 w-16 rounded-full" />
			</div>
			{series ? (
				<>
					<div className="skeleton mt-8 h-2.5 w-20 rounded-full" />
					<div className="mt-3 flex flex-wrap gap-1.5">
						{Array.from({ length: 12 }, (_, index) => (
							<div key={index} className="skeleton h-9 w-9 rounded-lg" />
						))}
					</div>
				</>
			) : null}
			<div className="mt-8 space-y-2">
				<div className="skeleton h-3 w-full rounded-full" />
				<div className="skeleton h-3 w-11/12 rounded-full" />
				<div className="skeleton h-3 w-3/4 rounded-full" />
			</div>
		</div>
	);
}

function Cover({ url }: { url?: string }) {
	const src = posterProxy(url);
	const [current, setCurrent] = useState(src);
	const [next, setNext] = useState<string | null>(null);
	const [shown, setShown] = useState(false);
	const [ready, setReady] = useState(false);
	const [failed, setFailed] = useState(false);
	const currentRef = useRef<HTMLImageElement>(null);

	useEffect(() => {
		if (!src || src === current) return;
		if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
			setReady(false);
			setFailed(false);
			setCurrent(src);
			setNext(null);
			setShown(false);
			return;
		}
		setFailed(false);
		setShown(false);
		setNext(src);
	}, [src, current]);

	useEffect(() => {
		const node = currentRef.current;
		if (!next && node?.complete && node.naturalWidth > 0) setReady(true);
	}, [current, next]);

	const showSkeleton = Boolean(current || next) && !ready && !failed;

	return (
		<div className="absolute inset-0 overflow-hidden bg-[var(--ink)]">
			<div
				className={`skeleton absolute inset-0 transition-opacity duration-700 ease-out motion-reduce:transition-none ${showSkeleton ? "opacity-100" : "opacity-0"}`}
			/>
			{current ? (
				// eslint-disable-next-line @next/next/no-img-element
				<img
					ref={currentRef}
					src={current}
					alt=""
					onLoad={() => {
						if (!next) setReady(true);
					}}
					onError={() => {
						if (!next) setFailed(true);
					}}
					className={`absolute inset-0 h-full w-full object-cover object-[center_35%] transition-opacity duration-700 ease-out motion-reduce:transition-none ${ready ? "opacity-100" : "opacity-0"}`}
				/>
			) : null}
			{next ? (
				// eslint-disable-next-line @next/next/no-img-element
				<img
					key={next}
					src={next}
					alt=""
					onLoad={() => {
						requestAnimationFrame(() => {
							requestAnimationFrame(() => setShown(true));
						});
					}}
					onTransitionEnd={(event) => {
						if (event.propertyName !== "opacity" || !shown) return;
						setCurrent(next);
						setNext(null);
						setShown(false);
						setReady(true);
					}}
					className={`absolute inset-0 h-full w-full object-cover object-[center_35%] transition-opacity duration-700 ease-out motion-reduce:transition-none ${shown ? "opacity-100" : "opacity-0"}`}
				/>
			) : null}
		</div>
	);
}

function isBeforeActive(
	season: number,
	episode: number,
	active?: { season: number; episode: number },
) {
	if (!active) return false;
	return (
		season < active.season ||
		(season === active.season && episode < active.episode)
	);
}

const hatchedEpisode =
	"border border-[var(--ink)] bg-[repeating-linear-gradient(-45deg,rgba(20,20,20,0.8)_0_1px,transparent_1px_3.5px)] text-[var(--ink)]";

function EpisodeBoard({
	item,
	seasons,
	loading,
	saving,
	accountLimited,
	devices,
	onMark,
}: {
	item: LibraryItem;
	seasons: { season: number; episodes: number[] }[];
	loading: boolean;
	saving: boolean;
	accountLimited: boolean;
	devices: BamabinDevice[];
	onMark: (season: number, episode: number) => void;
}) {
	const groups = seasons.length ? seasons : [];

	if (loading) {
		return (
			<p className="mt-6 text-sm text-[var(--muted)]">Loading episodes…</p>
		);
	}
	if (!groups.length) {
		const pageUrl = item.pageUrl;
		return (
			<div className="mt-8">
				<h3 className="text-[11px] uppercase tracking-[0.18em] text-[var(--muted)]">
					Episodes
				</h3>
				<p className="mt-3 text-sm leading-6 text-[var(--muted)]">
					{accountLimited
						? "Bamabin is not sending the episode list because this account is at its device limit. Remove a device in Bamabin, log out here, and sign in again."
						: "Bamabin did not return an episode list for this series."}
				</p>
				{accountLimited && devices.length ? (
					<p className="mt-2 text-sm text-[var(--muted)]">
						Signed-in devices:{" "}
						{devices.map((device) => device.label).join(", ")}
					</p>
				) : null}
				{pageUrl ? (
					<a
						href={pageUrl}
						target="_blank"
						rel="noreferrer"
						className="mt-3 inline-block text-sm underline underline-offset-4"
					>
						Open on Bamabin
					</a>
				) : null}
			</div>
		);
	}

	const episodeTotal = groups.reduce(
		(sum, group) => sum + group.episodes.length,
		0,
	);
	const cursor =
		item.episodes?.find((row) => row.state === "viewing") ??
		(item.episode != null
			? { season: item.season ?? 1, episode: item.episode }
			: undefined);
	const seenIn = (season: number, episode: number) => {
		const here =
			cursor != null && season === cursor.season && episode === cursor.episode;
		if (here && (item.status === "watching" || item.status === "paused"))
			return false;
		if (item.status === "watched") return true;
		if (isBeforeActive(season, episode, cursor)) return true;
		const mark = item.episodes?.find(
			(row) => row.season === season && row.episode === episode,
		);
		return mark?.state === "watched";
	};
	const watchedCount = groups.reduce(
		(sum, group) =>
			sum +
			group.episodes.filter((episode) => seenIn(group.season, episode)).length,
		0,
	);

	return (
		<div className="mt-8">
			<div className="flex items-baseline justify-between gap-4">
				<h3 className="text-[11px] uppercase tracking-[0.18em] text-[var(--muted)]">
					Episodes
				</h3>
				<p className="text-xs tabular-nums text-[var(--muted)]">
					{loading
						? "Loading…"
						: `${watchedCount} watched${episodeTotal ? ` · ${episodeTotal} total` : ""}`}
				</p>
			</div>
			<div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-xs text-[var(--muted)]">
				<span className="inline-flex items-center gap-1.5">
					<span className={`h-2.5 w-2.5 rounded-full ${hatchedEpisode}`} />
					Watched
				</span>
				<span className="inline-flex items-center gap-1.5">
					<span className="h-2.5 w-2.5 rounded-full border-2 border-[var(--ink)] bg-white" />
					Watching
				</span>
				<span className="inline-flex items-center gap-1.5">
					<span className="h-2.5 w-2.5 rounded-full border border-[var(--line)]" />
					Not watched
				</span>
			</div>
			<div className="mt-5 space-y-3">
				{groups.map((group) => {
					const seen = group.episodes.filter((episode) =>
						seenIn(group.season, episode),
					).length;
					return (
						<div
							key={group.season}
							className="border-b border-dashed border-gray-300 pb-3"
						>
							<div className="mb-2 flex items-baseline justify-between gap-3">
								<p className="text-sm">Season {group.season}</p>
								<p className="text-xs tabular-nums text-[var(--muted)]">
									{seen}/{group.episodes.length}
								</p>
							</div>
							<div className="flex flex-wrap gap-1.5">
								{group.episodes.map((episode) => {
									const viewing = Boolean(
										cursor &&
											(item.status === "watching" ||
												item.status === "paused") &&
											group.season === cursor.season &&
											episode === cursor.episode,
									);
									const watched = !viewing && seenIn(group.season, episode);
									const marked = item.episodes?.some(
										(row) =>
											row.season === group.season &&
											row.episode === episode &&
											row.state === "watched",
									);
									return (
										<button
											key={episode}
											type="button"
											disabled={saving}
											aria-pressed={watched || viewing}
											onClick={() => onMark(group.season, episode)}
											title={
												viewing
													? item.status === "paused"
														? "Paused here"
														: "Still watching"
													: watched
														? marked
															? "Watched. Click to clear."
															: "Watched"
														: "Mark watched"
											}
											className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-xs tabular-nums disabled:opacity-50 ${
												viewing && item.status === "paused"
													? "border border-dashed border-[var(--ink)] bg-white font-medium text-[var(--ink)]"
													: viewing
														? "border-2 border-[var(--ink)] bg-white font-medium text-[var(--ink)] shadow-[0_0_0_3px_rgba(20,20,20,0.12)]"
														: watched
															? hatchedEpisode
															: "border border-[var(--line)] text-[var(--muted)]"
											}`}
										>
											{episode}
										</button>
									);
								})}
							</div>
							{/* <div className="mt-2 h-1 overflow-hidden rounded-full bg-[var(--line)]">
								<div
									className="h-full rounded-full bg-[var(--ink)]"
									style={{
										width: `${group.episodes.length ? (seen / group.episodes.length) * 100 : 0}%`,
									}}
								/>
							</div> */}
						</div>
					);
				})}
			</div>
		</div>
	);
}

function MetaList({ label, values }: { label: string; values?: string[] }) {
	if (!values?.length) return null;
	return (
		<div>
			<p className="text-[11px] uppercase tracking-[0.18em] text-[var(--muted)]">
				{label}
			</p>
			<p className="mt-1 text-sm leading-6">
				{values.map((value, index) => (
					<span key={value}>
						{index > 0 ? ", " : null}
						{hasPersian(value) ? <Fa>{value}</Fa> : value}
					</span>
				))}
			</p>
		</div>
	);
}

function Settings({
	username,
	busy,
	onBack,
	onLogout,
	onSync,
	onDevicesChange,
}: {
	username: string;
	busy: string | null;
	onBack: () => void;
	onLogout: () => void;
	onSync: () => void;
	onDevicesChange: (devices: BamabinDevice[]) => void;
}) {
	const queryClient = useQueryClient();
	const [removingKey, setRemovingKey] = useState<string | null>(null);
	const devicesQuery = useQuery({
		queryKey: ["devices"],
		queryFn: async () => {
			const response = await fetch("/api/devices");
			const body = (await response.json()) as DevicesResponse;
			if (!response.ok)
				throw new Error(body.error || "Could not load devices.");
			return body;
		},
	});

	useEffect(() => {
		if (devicesQuery.data?.devices) onDevicesChange(devicesQuery.data.devices);
	}, [devicesQuery.data?.devices, onDevicesChange]);

	async function removeDevice(device: BamabinDevice) {
		const key = `${device.type}:${device.name}`;
		setRemovingKey(key);
		try {
			const response = await fetch("/api/devices", {
				method: "DELETE",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ type: device.type, name: device.name }),
			});
			const body = (await response.json()) as DevicesResponse;
			if (!response.ok) {
				toast.error(body.error || "Could not remove that session.");
				return;
			}
			onDevicesChange(body.devices);
			queryClient.setQueryData<DevicesResponse>(["devices"], body);
			await queryClient.invalidateQueries({ queryKey: ["shelves"] });
			toast.success("Session removed", {
				description: body.accessLimited
					? "You may still be at the device limit until Bamabin updates."
					: "Try syncing again or sign in fresh for full access.",
				duration: 3200,
			});
		} catch {
			toast.error("Could not remove that session.");
		} finally {
			setRemovingKey(null);
		}
	}

	const devices = devicesQuery.data?.devices ?? [];
	const accessLimited = Boolean(devicesQuery.data?.accessLimited);

	return (
		<main className="mx-auto min-h-screen max-w-lg px-4 pb-16">
			<header className="sticky top-0 z-20 -mx-4 border-b border-[var(--line)] bg-white/95 px-4 py-3 backdrop-blur">
				<div className="flex items-center gap-2">
					<button
						type="button"
						onClick={onBack}
						className="rounded-lg px-2 py-2 text-sm text-[var(--ink)]"
					>
						Back
					</button>
					<h1 className="serif text-2xl leading-none">Settings</h1>
				</div>
			</header>

			{busy ? <BusyBar busy={busy} /> : null}

			<section className="mt-6">
				<p className="text-[10px] uppercase tracking-[0.22em] text-[var(--muted)]">
					Account
				</p>
				<p className="mt-2 truncate text-base">{username}</p>
			</section>

			<section className="mt-8">
				<p className="text-[10px] uppercase tracking-[0.22em] text-[var(--muted)]">
					Devices
				</p>
				{accessLimited ? (
					<p className="mt-2 text-sm leading-6 text-[var(--muted)]">
						Your Bamabin account is at its device limit. Remove a session you no
						longer use, then sync or sign in again for episode lists and
						favorites.
					</p>
				) : (
					<p className="mt-2 text-sm leading-6 text-[var(--muted)]">
						Active Bamabin sessions on your account.
					</p>
				)}
				{devicesQuery.isLoading ? (
					<p className="mt-3 text-sm text-[var(--muted)]">Loading devices…</p>
				) : devicesQuery.isError ? (
					<p className="mt-3 text-sm text-[var(--muted)]">
						Could not load devices.
					</p>
				) : devices.length ? (
					<ul className="mt-3 divide-y divide-[var(--line)] rounded-xl border border-[var(--line)]">
						{devices.map((device) => {
							const key = `${device.type}:${device.name}`;
							return (
								<li key={key} className="flex items-center gap-3 px-3 py-3">
									<div className="min-w-0 flex-1">
										<p className="truncate text-sm">{device.label}</p>
										{device.isCurrent ? (
											<p className="text-xs text-[var(--muted)]">
												This session
											</p>
										) : null}
									</div>
									<button
										type="button"
										disabled={removingKey != null || busy != null}
										onClick={() => removeDevice(device)}
										className="shrink-0 rounded-lg border border-[var(--line)] px-3 py-1.5 text-xs disabled:opacity-50"
									>
										{removingKey === key ? "Removing…" : "Remove"}
									</button>
								</li>
							);
						})}
					</ul>
				) : (
					<p className="mt-3 text-sm text-[var(--muted)]">No devices found.</p>
				)}
			</section>

			<section className="mt-8">
				<p className="text-[10px] uppercase tracking-[0.22em] text-[var(--muted)]">
					Bamabin
				</p>
				<p className="mt-2 text-sm leading-6 text-[var(--muted)]">
					Pulls watch progress from your Bamabin account — including Android TV
					— into this library.
				</p>
				<button
					type="button"
					onClick={onSync}
					disabled={busy != null}
					className="mt-3 w-full rounded-lg border border-[var(--line)] px-4 py-3 text-sm disabled:opacity-50"
				>
					{busy === "sync" ? "Syncing…" : "Sync watch history"}
				</button>
			</section>

			<div className="mt-8 flex flex-col gap-3">
				<button
					type="button"
					onClick={onLogout}
					disabled={busy != null}
					className="rounded-lg border border-[var(--line)] px-4 py-3 text-sm disabled:opacity-50"
				>
					{busy === "logout" ? "Leaving…" : "Log out"}
				</button>
			</div>
		</main>
	);
}

function KindIcon({ id }: { id: KindFilter }) {
	const props = {
		width: 20,
		height: 20,
		viewBox: "0 0 24 24",
		fill: "none",
		"aria-hidden": true as const,
		stroke: "currentColor",
		strokeWidth: 1.6,
		strokeLinecap: "round" as const,
		strokeLinejoin: "round" as const,
	};
	if (id === "movie")
		return (
			<svg {...props}>
				<rect x="4" y="4" width="16" height="16" rx="1.5" />
				<path d="M4 8.5h16" />
				<path d="M4 15.5h16" />
				<path d="M8.5 4v4.5" />
				<path d="M12 4v4.5" />
				<path d="M15.5 4v4.5" />
				<path d="M8.5 15.5V20" />
				<path d="M12 15.5V20" />
				<path d="M15.5 15.5V20" />
			</svg>
		);
	if (id === "series")
		return (
			<svg {...props}>
				<rect x="4" y="4.5" width="16" height="3.5" rx="1" />
				<rect x="4" y="10.25" width="16" height="3.5" rx="1" />
				<rect x="4" y="16" width="16" height="3.5" rx="1" />
			</svg>
		);
	return (
		<svg {...props}>
			<rect x="4" y="4" width="7" height="7" rx="1.2" />
			<rect x="13" y="4" width="7" height="7" rx="1.2" />
			<rect x="4" y="13" width="7" height="7" rx="1.2" />
			<rect x="13" y="13" width="7" height="7" rx="1.2" />
		</svg>
	);
}

const SHELF_GLYPH_SCALE: Record<ShelfFilter, number> = {
	watching: 1.55,
	paused: 1.35,
	candidate: 1.08,
	favorites: 1.15,
	queue: 1.02,
	unwatchedSeries: 1.05,
	watched: 1.28,
	all: 1.12,
};

function ShelfIcon({
	id,
	size = 18,
	fit = false,
}: {
	id: ShelfFilter;
	size?: number;
	fit?: boolean;
}) {
	const scale = fit ? SHELF_GLYPH_SCALE[id] : 1;
	let mark: ReactNode;
	if (id === "watching") mark = <path d="M8 6.5v11l10-5.5-10-5.5Z" />;
	else if (id === "paused")
		mark = (
			<>
				<path d="M9 6v12" />
				<path d="M15 6v12" />
			</>
		);
	else if (id === "candidate")
		mark = (
			<path d="M12 4.2 13.5 10.5 19.8 12 13.5 13.5 12 19.8 10.5 13.5 4.2 12 10.5 10.5 12 4.2Z" />
		);
	else if (id === "favorites")
		mark = (
			<path d="M12 19.5s-6.5-4.1-6.5-8.2a3.6 3.6 0 0 1 6.5-2 3.6 3.6 0 0 1 6.5 2c0 4.1-6.5 8.2-6.5 8.2Z" />
		);
	else if (id === "queue")
		mark = (
			<path d="M7 4.5h10a1 1 0 0 1 1 1V20l-6-3.2L6 20V5.5a1 1 0 0 1 1-1Z" />
		);
	else if (id === "unwatchedSeries")
		mark = (
			<>
				<rect x="4" y="4.5" width="16" height="3.5" rx="1" />
				<rect x="4" y="10.25" width="16" height="3.5" rx="1" />
				<rect x="4" y="16" width="16" height="3.5" rx="1" />
			</>
		);
	else if (id === "watched") mark = <path d="M5 12.5 9.2 17 19 7" />;
	else
		mark = (
			<>
				<path d="M4 7h16" />
				<path d="M4 12h16" />
				<path d="M4 17h16" />
			</>
		);
	return (
		<svg
			width={size}
			height={size}
			viewBox="0 0 24 24"
			fill="none"
			aria-hidden="true"
			stroke="currentColor"
			strokeWidth={1.6}
			strokeLinecap="round"
			strokeLinejoin="round"
			className="shrink-0"
		>
			{scale === 1 ? (
				mark
			) : (
				<g transform={`translate(12 12) scale(${scale}) translate(-12 -12)`}>
					{mark}
				</g>
			)}
		</svg>
	);
}

function Heart({
	filled,
	size = 22,
}: {
	filled: boolean;
	size?: number;
}) {
	return (
		<svg
			width={size}
			height={size}
			viewBox="0 0 24 24"
			aria-hidden="true"
			fill={filled ? "currentColor" : "none"}
			stroke="currentColor"
			strokeWidth="1.8"
			strokeLinecap="round"
			strokeLinejoin="round"
		>
			<path d="M12 20.5s-7.2-4.35-7.2-9.15C4.8 8.4 6.7 6.5 9.15 6.5c1.35 0 2.45.7 2.85 1.7.4-1 1.5-1.7 2.85-1.7 2.45 0 4.35 1.9 4.35 4.85C19.2 16.15 12 20.5 12 20.5z" />
		</svg>
	);
}

function GearIcon() {
	return (
		<svg
			width="18"
			height="18"
			viewBox="0 0 24 24"
			fill="none"
			aria-hidden="true"
			stroke="currentColor"
			strokeWidth="1.6"
			strokeLinecap="round"
			strokeLinejoin="round"
		>
			<path d="M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.074.04.147.083.22.127.325.196.72.257 1.075.124l1.217-.456a1.125 1.125 0 0 1 1.37.49l1.296 2.247a1.125 1.125 0 0 1-.26 1.431l-1.003.827c-.293.241-.438.613-.43.992a7.723 7.723 0 0 1 0 .255c-.008.378.137.75.43.991l1.004.827c.424.35.534.955.26 1.43l-1.298 2.247a1.125 1.125 0 0 1-1.369.491l-1.217-.456c-.355-.133-.75-.072-1.076.124a6.47 6.47 0 0 1-.22.128c-.331.183-.581.495-.644.869l-.213 1.281c-.09.543-.56.94-1.11.94h-2.594c-.55 0-1.019-.398-1.11-.94l-.213-1.281c-.062-.374-.312-.686-.644-.87a6.52 6.52 0 0 1-.22-.127c-.325-.196-.72-.257-1.076-.124l-1.217.456a1.125 1.125 0 0 1-1.369-.49l-1.297-2.247a1.125 1.125 0 0 1 .26-1.431l1.004-.827c.292-.24.437-.613.43-.991a6.932 6.932 0 0 1 0-.255c.007-.38-.138-.751-.43-.992l-1.004-.827a1.125 1.125 0 0 1-.26-1.43l1.297-2.247a1.125 1.125 0 0 1 1.37-.491l1.216.456c.356.133.751.072 1.076-.124.072-.044.146-.086.22-.128.332-.183.582-.495.644-.869l.214-1.28Z" />
			<circle cx="12" cy="12" r="3" />
		</svg>
	);
}

function Login({ onSuccess }: { onSuccess: (username: string) => void }) {
	const [username, setUsername] = useState("");
	const [password, setPassword] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [pending, setPending] = useState(false);

	async function submit(event: FormEvent) {
		event.preventDefault();
		setPending(true);
		setError(null);
		try {
			const response = await fetch("/api/auth/login", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ username, password }),
			});
			const body = (await response.json()) as {
				error?: string;
				username?: string;
			};
			if (!response.ok) {
				setError(body.error || "Login failed");
				return;
			}
			onSuccess(body.username || username);
		} finally {
			setPending(false);
		}
	}

	return (
		<main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6">
			<p className="text-[11px] uppercase tracking-[0.28em] text-[var(--muted)]">
				Stub
			</p>
			<h1 className="serif mt-3 text-5xl">Sign in</h1>
			<p className="mt-3 text-sm leading-6 text-[var(--muted)]">
				Use the username and password from your bamabin.com account. The
				password stays on this sign-in and is not saved.
			</p>
			<form onSubmit={submit} className="mt-8 space-y-4">
				<label className="block text-xs text-[var(--muted)]">
					Username
					<input
						autoComplete="username"
						value={username}
						onChange={(event) => setUsername(event.target.value)}
						className="mt-1 w-full rounded-xl border border-[var(--line)] px-3 py-2 text-sm text-[var(--ink)]"
					/>
				</label>
				<label className="block text-xs text-[var(--muted)]">
					Password
					<input
						type="password"
						autoComplete="current-password"
						value={password}
						onChange={(event) => setPassword(event.target.value)}
						className="mt-1 w-full rounded-xl border border-[var(--line)] px-3 py-2 text-sm text-[var(--ink)]"
					/>
				</label>
				{error ? <p className="text-sm text-[#9b2c2c]">{error}</p> : null}
				<button
					type="submit"
					disabled={pending}
					className="rounded-full bg-[var(--ink)] px-4 py-2 text-sm text-white disabled:opacity-50"
				>
					{pending ? "Signing in…" : "Sign in"}
				</button>
			</form>
		</main>
	);
}
