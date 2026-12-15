import { NextResponse } from "next/server";
import {
  fetchAccountShelves,
  fetchRemoteWatches,
  mergeBamabinAccount,
  setBamabinWatchStatus,
} from "@/lib/bamabin";
import { readDismissedBamabinIds, readLibrary, readSettings, writeLibrary } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET() {
  const settings = await readSettings();
  const [shelves, current, dismissed] = await Promise.all([
    fetchAccountShelves(settings.bamabinApiBase, settings.bamabinToken),
    readLibrary(),
    readDismissedBamabinIds(),
  ]);
  const remotes = settings.bamabinToken
    ? await fetchRemoteWatches(settings.bamabinApiBase, settings.bamabinToken)
    : [];
  const merged = mergeBamabinAccount(current, dismissed, shelves, remotes);
  if (settings.bamabinToken) {
    const finished = merged.filter((item) => {
      const prev = current.find((row) => row.id === item.id);
      return (
        item.kind === "movie" &&
        item.status === "watched" &&
        prev != null &&
        prev.status !== "watched" &&
        item.bamabinId != null
      );
    });
    for (const item of finished) {
      if (item.bamabinId == null) continue;
      try {
        await setBamabinWatchStatus(
          settings.bamabinApiBase,
          settings.bamabinToken,
          item.bamabinId,
          item,
        );
      } catch {
        /* keep the finished state locally */
      }
    }
  }
  const items = await writeLibrary(merged);

  return NextResponse.json({
    items,
    limited: shelves.limited,
    devices: shelves.devices,
    favoriteIds: shelves.favorites.map((item) => item.bamabinId).filter((id): id is number => id != null),
    notWatchedIds: shelves.notWatched.map((item) => item.bamabinId).filter((id): id is number => id != null),
  });
}
