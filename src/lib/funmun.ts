import { rankStatus } from "./media";
import type { LibraryItem, WatchStatus } from "./types";

type FunMunItem = {
  id: string;
  type: string;
  title: string;
  originalTitle?: string;
  subtitle?: string;
  imageUrl?: string;
  status: "queue" | "active" | "done";
  year?: number;
  progress?: { season?: number; episode?: number; watchedMinutes?: number; totalMinutes?: number };
};

const toStatus: Record<FunMunItem["status"], WatchStatus> = {
  queue: "queue",
  active: "watching",
  done: "watched",
};

const toFunMun: Record<WatchStatus, FunMunItem["status"]> = {
  queue: "queue",
  watching: "active",
  watched: "done",
};

function keyOf(kind: string, title: string, year?: number) {
  return `${kind}:${title.trim().toLowerCase()}:${year ?? ""}`;
}

export async function pullFunMun(baseUrl: string, token: string, current: LibraryItem[]) {
  const response = await fetch(`${baseUrl.replace(/\/$/, "")}/api/integrations/items`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    cache: "no-store",
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error || `Fun Mun responded ${response.status}`);
  }
  const body = (await response.json()) as { items?: FunMunItem[] };
  const remote = (body.items ?? []).filter((item) => item.type === "movie" || item.type === "series");

  const byMatch = new Map(current.map((item) => [keyOf(item.kind, item.title, item.year), item]));
  const next = [...current];
  let added = 0;
  let linked = 0;

  for (const item of remote) {
    const kind = item.type === "series" ? "series" : "movie";
    const match = byMatch.get(keyOf(kind, item.title, item.year));
    const status = toStatus[item.status] ?? "queue";
    const percent =
      item.progress?.watchedMinutes != null && item.progress.totalMinutes
        ? Math.round((item.progress.watchedMinutes / item.progress.totalMinutes) * 100)
        : undefined;

    if (match) {
      const index = next.findIndex((row) => row.id === match.id);
      if (index < 0) continue;
      const keepLocal = rankStatus(next[index].status) >= rankStatus(status);
      next[index] = {
        ...next[index],
        funMunId: item.id,
        posterUrl: next[index].posterUrl || item.imageUrl,
        faTitle: next[index].faTitle || item.originalTitle,
        overview: next[index].overview || item.subtitle,
        status: keepLocal ? next[index].status : status,
        season: next[index].season ?? item.progress?.season,
        episode: next[index].episode ?? item.progress?.episode,
        progressPercent: next[index].progressPercent ?? percent,
      };
      linked += 1;
      continue;
    }

    const created: LibraryItem = {
      id: `funmun:${item.id}`,
      kind,
      title: item.title,
      faTitle: item.originalTitle,
      year: item.year,
      posterUrl: item.imageUrl,
      overview: item.subtitle,
      funMunId: item.id,
      status,
      season: item.progress?.season,
      episode: item.progress?.episode,
      progressPercent: percent,
      updatedAt: new Date().toISOString(),
    };
    next.push(created);
    byMatch.set(keyOf(kind, created.title, created.year), created);
    added += 1;
  }

  return { items: next, added, linked, remote: remote.length };
}

export async function pushFunMunStatus(baseUrl: string, token: string, item: LibraryItem) {
  if (!item.funMunId) return;
  const progress =
    item.kind === "series"
      ? { season: item.season, episode: item.episode }
      : item.progressPercent != null
        ? { watchedMinutes: item.progressPercent, totalMinutes: 100 }
        : undefined;

  await fetch(`${baseUrl.replace(/\/$/, "")}/api/integrations/items/${item.funMunId}`, {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ status: toFunMun[item.status], progress }),
  });
}
