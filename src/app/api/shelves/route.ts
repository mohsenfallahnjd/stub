import { NextResponse } from "next/server";
import { fetchAccountShelves } from "@/lib/bamabin";
import { rankStatus } from "@/lib/media";
import { readLibrary, readSettings, upsertItems } from "@/lib/store";
import type { LibraryItem } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  const settings = await readSettings();
  const shelves = await fetchAccountShelves(settings.bamabinApiBase, settings.bamabinToken);
  const current = await readLibrary();
  const byId = new Map(current.map((item) => [item.id, item]));

  const remoteFavorites = new Set(
    shelves.favorites.map((item) => item.bamabinId).filter((id): id is number => id != null),
  );

  for (const item of [...shelves.notWatched, ...shelves.favorites]) {
    const prev = byId.get(item.id);
    if (!prev) {
      byId.set(item.id, item);
      continue;
    }
    const next: LibraryItem = {
      ...prev,
      favorite: prev.favorite || item.favorite,
      posterUrl: prev.posterUrl || item.posterUrl,
      faTitle: prev.faTitle || item.faTitle,
    };
    if (item.status === "queue" && rankStatus(prev.status) < rankStatus("queue")) next.status = "queue";
    byId.set(item.id, next);
  }

  if (shelves.favoritesComplete && !shelves.limited) {
    for (const [id, item] of byId) {
      const onBamabin = item.bamabinId != null && remoteFavorites.has(item.bamabinId);
      if (item.favorite === onBamabin) continue;
      byId.set(id, { ...item, favorite: onBamabin });
    }
  }

  const items =
    shelves.favorites.length || shelves.notWatched.length ? await upsertItems([...byId.values()]) : current;

  return NextResponse.json({
    items,
    limited: shelves.limited,
    devices: shelves.devices,
    favoriteIds: shelves.favorites.map((item) => item.bamabinId).filter((id): id is number => id != null),
    notWatchedIds: shelves.notWatched.map((item) => item.bamabinId).filter((id): id is number => id != null),
  });
}
