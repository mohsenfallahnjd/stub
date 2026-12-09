import { NextResponse } from "next/server";
import { setSavedVideo } from "@/lib/bamabin";
import { patchItem, readLibrary, readSettings, upsertItems } from "@/lib/store";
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

  if (typeof body.patch.favorite === "boolean") {
    const current = (await readLibrary()).find((item) => item.id === body.id);
    if (!current) return NextResponse.json({ error: "Not found" }, { status: 404 });
    if (current.bamabinId != null) {
      const settings = await readSettings();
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
  }

  const item = await patchItem(body.id, body.patch);
  if (!item) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const items = await readLibrary();
  return NextResponse.json({ item, items });
}
