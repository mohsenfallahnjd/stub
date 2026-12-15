import { NextResponse } from "next/server";
import {
  deleteBamabinWatchStatus,
  setBamabinWatchStatus,
  setSavedVideo,
} from "@/lib/bamabin";
import {
  deleteItem,
  patchItem,
  readLibrary,
  readSettings,
  undismissBamabinIds,
  upsertItems,
} from "@/lib/store";
import type { LibraryItem, WatchStatus } from "@/lib/types";

export const dynamic = "force-dynamic";

const statuses: WatchStatus[] = ["candidate", "queue", "watching", "paused", "watched"];

export async function GET() {
  const items = await readLibrary();
  return NextResponse.json({ items });
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { item?: LibraryItem } | null;
  if (!body?.item?.id || !body.item.title || !body.item.kind) {
    return NextResponse.json({ error: "Invalid item" }, { status: 400 });
  }
  const item: LibraryItem = {
    ...body.item,
    status: statuses.includes(body.item.status) ? body.item.status : "queue",
    updatedAt: new Date().toISOString(),
  };
  if (item.bamabinId != null) {
    await undismissBamabinIds(item.bamabinId);
    const settings = await readSettings();
    if (settings.bamabinToken && item.status !== "candidate") {
      try {
        await setBamabinWatchStatus(
          settings.bamabinApiBase,
          settings.bamabinToken,
          item.bamabinId,
          item,
        );
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Bamabin did not update watch status.";
        return NextResponse.json({ error: message }, { status: 502 });
      }
    }
  }
  const items = await upsertItems([item]);
  return NextResponse.json({ items, item: items.find((row) => row.id === item.id) });
}

export async function PATCH(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    id?: string;
    patch?: Partial<LibraryItem>;
  } | null;
  if (!body?.id || !body.patch) {
    return NextResponse.json({ error: "Invalid patch" }, { status: 400 });
  }
  if (body.patch.status && !statuses.includes(body.patch.status)) {
    return NextResponse.json({ error: "Invalid status" }, { status: 400 });
  }

  const current = (await readLibrary()).find((item) => item.id === body.id);
  if (!current) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const settings = await readSettings();
  const touchesWatch =
    body.patch.status != null ||
    body.patch.season != null ||
    body.patch.episode != null ||
    body.patch.episodes != null ||
    body.patch.progressPercent != null;

  if (current.bamabinId != null && settings.bamabinToken) {
    if (typeof body.patch.favorite === "boolean") {
      try {
        await setSavedVideo(
          settings.bamabinApiBase,
          settings.bamabinToken,
          current.bamabinId,
          body.patch.favorite,
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : "Bamabin did not update the favorite.";
        return NextResponse.json({ error: message }, { status: 502 });
      }
    }
    if (touchesWatch) {
      const preview: LibraryItem = { ...current, ...body.patch, id: current.id };
      try {
        if (preview.status === "candidate") {
          await deleteBamabinWatchStatus(
            settings.bamabinApiBase,
            settings.bamabinToken,
            current.bamabinId,
          );
        } else if (preview.status !== "paused") {
          await setBamabinWatchStatus(
            settings.bamabinApiBase,
            settings.bamabinToken,
            current.bamabinId,
            preview,
          );
        }
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Bamabin did not update watch status.";
        return NextResponse.json({ error: message }, { status: 502 });
      }
    }
  }

  const item = await patchItem(body.id, body.patch);
  if (!item) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const items = await readLibrary();
  return NextResponse.json({ item, items });
}

export async function DELETE(request: Request) {
  const id = new URL(request.url).searchParams.get("id")?.trim();
  if (!id) {
    return NextResponse.json({ error: "Missing id." }, { status: 400 });
  }

  const current = (await readLibrary()).find((item) => item.id === id);
  if (!current) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  const settings = await readSettings();
  if (current.bamabinId != null && settings.bamabinToken) {
    if (current.favorite) {
      try {
        await setSavedVideo(
          settings.bamabinApiBase,
          settings.bamabinToken,
          current.bamabinId,
          false,
        );
      } catch {
        /* still remove locally */
      }
    }
    try {
      await deleteBamabinWatchStatus(
        settings.bamabinApiBase,
        settings.bamabinToken,
        current.bamabinId,
      );
    } catch {
      /* still remove locally */
    }
  }

  const items = await deleteItem(id);
  return NextResponse.json({ items });
}
