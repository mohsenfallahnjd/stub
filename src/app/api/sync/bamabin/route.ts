import { NextResponse } from "next/server";
import { syncBamabinLibrary } from "@/lib/bamabin";
import { rankStatus } from "@/lib/media";
import { readLibrary, readSettings, upsertItems } from "@/lib/store";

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
    const merged = items.map((item) => {
      const prev = previous.get(item.id);
      if (!prev) return item;
      const episodes = [...(prev.episodes ?? [])];
      for (const episode of item.episodes ?? []) {
        const index = episodes.findIndex((row) => row.season === episode.season && row.episode === episode.episode);
        if (index < 0) episodes.push(episode);
        else episodes[index] = episode;
      }
      const useIncoming = newerPosition(item.season, item.episode, prev.season, prev.episode);
      return {
        ...item,
        tmdbId: prev.tmdbId ?? item.tmdbId,
        favorite: prev.favorite,
        season: useIncoming ? item.season : prev.season,
        episode: useIncoming ? item.episode : prev.episode,
        progressPercent: useIncoming
          ? (item.progressPercent ?? prev.progressPercent)
          : prev.progressPercent,
        episodes: episodes.length ? episodes : undefined,
        status: rankStatus(prev.status) > rankStatus(item.status) ? prev.status : item.status,
      };
    });
    const library = await upsertItems(merged);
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
