import { NextResponse } from "next/server";
import {
  fetchAccountShelves,
  fetchRemoteWatches,
  mergeBamabinAccount,
  readLocalWatches,
} from "@/lib/bamabin";
import { rankStatus } from "@/lib/media";
import { readDismissedBamabinIds, readLibrary, readSettings, writeLibrary } from "@/lib/store";
import type { LibraryItem } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function applyLocalDatabase(items: LibraryItem[], local: Awaited<ReturnType<typeof readLocalWatches>>) {
  const byBamabin = new Map(local.map((row) => [row.id, row]));
  return items.map((item) => {
    const id = item.bamabinId;
    if (id == null) return item;
    const row = byBamabin.get(id);
    if (!row) return item;
    if (item.kind === "movie" && row.movieMarked && rankStatus("watched") > rankStatus(item.status)) {
      return { ...item, status: "watched" as const, progressPercent: 100 };
    }
    if (item.kind === "series" && row.episodes.length && rankStatus(item.status) < rankStatus("watching")) {
      return {
        ...item,
        status: "watching" as const,
        season: row.season ?? item.season,
        episode: row.episode ?? item.episode,
        progressPercent: row.progressPercent ?? item.progressPercent,
        episodes: row.episodes,
      };
    }
    return item;
  });
}

export async function POST() {
  const settings = await readSettings();
  if (!settings.bamabinToken) {
    return NextResponse.json({ error: "Sign in to Bamabin first." }, { status: 401 });
  }
  try {
    const [shelves, current, dismissed, remotes, local] = await Promise.all([
      fetchAccountShelves(settings.bamabinApiBase, settings.bamabinToken),
      readLibrary(),
      readDismissedBamabinIds(),
      fetchRemoteWatches(settings.bamabinApiBase, settings.bamabinToken),
      readLocalWatches(settings.bamabinDbPath),
    ]);
    const merged = applyLocalDatabase(
      mergeBamabinAccount(current, dismissed, shelves, remotes),
      local,
    );
    const items = await writeLibrary(merged);
    const remoteCount =
      shelves.notWatched.length +
      shelves.watching.length +
      shelves.paused.length +
      shelves.watched.length +
      shelves.favorites.length;
    return NextResponse.json({
      items,
      synced: remoteCount,
      unresolved: 0,
      limited: shelves.limited,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Bamabin sync failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
