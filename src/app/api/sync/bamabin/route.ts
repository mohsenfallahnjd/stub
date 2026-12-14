import { NextResponse } from "next/server";
import { libraryWatchProof, syncBamabinLibrary } from "@/lib/bamabin";
import { rankStatus } from "@/lib/media";
import { readLibrary, readSettings, upsertItems } from "@/lib/store";
import type { LibraryItem } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function newerPosition(
  season?: number,
  episode?: number,
  prevSeason?: number,
  prevEpisode?: number,
) {
  if (season == null || season <= 0) return false;
  if (prevSeason == null || prevEpisode == null) return true;
  return season > prevSeason || (season === prevSeason && (episode ?? 0) >= (prevEpisode ?? 0));
}

function healItem(item: LibraryItem): LibraryItem {
  const next = { ...item };
  if (next.kind === "movie") {
    next.season = undefined;
    next.episode = undefined;
    next.episodes = undefined;
    if (next.status === "watching" && !libraryWatchProof(next)) next.status = "queue";
    return next;
  }
  if (next.status === "watching" && !libraryWatchProof(next)) {
    next.status = "queue";
    next.season = undefined;
    next.episode = undefined;
    next.progressPercent = undefined;
  }
  return next;
}

export async function POST() {
  const settings = await readSettings();
  if (!settings.bamabinToken) {
    return NextResponse.json({ error: "Sign in to Bamabin first." }, { status: 401 });
  }
  try {
    const current = await readLibrary();
    const { items, missing } = await syncBamabinLibrary({
      apiBase: settings.bamabinApiBase,
      token: settings.bamabinToken,
      dbPath: settings.bamabinDbPath,
      library: current,
    });
    if (items.length === 0 && missing.length === 0) {
      return NextResponse.json(
        {
          error:
            "Bamabin returned no watch history yet. Play something on Android TV or the Bamabin app, then sync again.",
        },
        { status: 404 },
      );
    }
    const previous = new Map(current.map((item) => [item.id, item]));
    const synced = new Map(
      items.map((item) => {
        const prev = previous.get(item.id);
        if (!prev) return [item.id, healItem(item)] as const;
        const episodes = [...(prev.episodes ?? [])];
        for (const episode of item.episodes ?? []) {
          const index = episodes.findIndex((row) => row.season === episode.season && row.episode === episode.episode);
          if (index < 0) episodes.push(episode);
          else episodes[index] = episode;
        }
        const useIncoming = newerPosition(item.season, item.episode, prev.season, prev.episode);
        let status = rankStatus(prev.status) > rankStatus(item.status) ? prev.status : item.status;
        let merged: LibraryItem = {
          ...item,
          tmdbId: prev.tmdbId ?? item.tmdbId,
          favorite: prev.favorite,
          kind: prev.kind,
          episodes: prev.kind === "series" && episodes.length ? episodes : undefined,
          status,
        };
        if (useIncoming && libraryWatchProof({ ...merged, season: item.season, episode: item.episode })) {
          merged.season = item.season;
          merged.episode = item.episode;
          merged.progressPercent = item.progressPercent ?? prev.progressPercent;
        } else {
          merged.season = prev.season;
          merged.episode = prev.episode;
          merged.progressPercent = prev.progressPercent;
        }
        if (merged.status === "watching" && !libraryWatchProof(merged)) {
          merged = healItem({ ...merged, status: prev.status });
        }
        return [item.id, healItem(merged)] as const;
      }),
    );
    const library = await upsertItems([
      ...current.map((item) => healItem(synced.get(item.id) ?? item)),
      ...items.filter((item) => !previous.has(item.id)).map((item) => healItem(item)),
    ]);
    return NextResponse.json({
      items: library,
      synced: items.length,
      unresolved: missing.length,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Bamabin sync failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
