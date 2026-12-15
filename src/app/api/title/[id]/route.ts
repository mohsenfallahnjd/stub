import { NextResponse } from "next/server";
import { getTitleDetail } from "@/lib/bamabin";
import { patchItem, readLibrary, readSettings } from "@/lib/store";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: RouteContext) {
  const { id } = await context.params;
  const numeric = Number(id);
  if (!Number.isFinite(numeric)) return NextResponse.json({ error: "Invalid title" }, { status: 400 });

  const settings = await readSettings();
  const detail = await getTitleDetail(settings.bamabinApiBase, numeric, settings.bamabinToken);
  if (!detail) return NextResponse.json({ error: "Title not found" }, { status: 404 });

  const row = (await readLibrary()).find((item) => item.bamabinId === numeric);
  if (row && (row.status === "watching" || row.status === "paused")) {
    if (
      detail.kind === "series" &&
      detail.season != null &&
      detail.episode != null &&
      (row.season !== detail.season ||
        row.episode !== detail.episode ||
        row.progressPercent !== detail.watchProgress ||
        row.progressSeconds !== detail.watchSeconds)
    ) {
      await patchItem(row.id, {
        season: detail.season,
        episode: detail.episode,
        progressPercent: detail.watchProgress,
        progressSeconds: detail.watchSeconds,
        durationSeconds: detail.durationSeconds,
      });
    }
    if (
      detail.kind === "movie" &&
      detail.watchSeconds != null &&
      (row.progressSeconds !== detail.watchSeconds ||
        row.durationSeconds !== detail.durationSeconds ||
        row.progressPercent !== detail.watchProgress)
    ) {
      await patchItem(row.id, {
        progressPercent: detail.watchProgress,
        progressSeconds: detail.watchSeconds,
        durationSeconds: detail.durationSeconds,
      });
    }
  }

  return NextResponse.json({ detail });
}
