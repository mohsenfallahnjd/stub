import { NextResponse } from "next/server";
import { syncBamabinLibrary } from "@/lib/bamabin";
import { rankStatus } from "@/lib/media";
import { readLibrary, readSettings, upsertItems } from "@/lib/store";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST() {
  const settings = await readSettings();
  try {
    const { items, missing } = await syncBamabinLibrary({
      apiBase: settings.bamabinApiBase,
      token: settings.bamabinToken,
      dbPath: settings.bamabinDbPath,
    });
    if (items.length === 0 && missing.length === 0) {
      return NextResponse.json(
        { error: "No watch history yet. On this Mac, open Bamabin once. On Vercel, add BAMABIN_TOKEN." },
        { status: 404 },
      );
    }
    const current = await readLibrary();
    const previous = new Map(current.map((item) => [item.id, item]));
    const merged = items.map((item) => {
      const prev = previous.get(item.id);
      if (!prev) return item;
      return {
        ...item,
        funMunId: prev.funMunId ?? item.funMunId,
        tmdbId: prev.tmdbId ?? item.tmdbId,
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
