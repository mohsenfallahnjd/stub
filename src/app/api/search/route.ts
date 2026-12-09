import { NextResponse } from "next/server";
import { searchBamabin } from "@/lib/bamabin";
import { searchTmdb } from "@/lib/search";
import { readSettings } from "@/lib/store";
import { hasTmdbKey } from "@/lib/tmdb";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  if (query.length < 2) return NextResponse.json({ results: [] });

  const settings = await readSettings();
  const [tmdb, bamabin] = await Promise.all([
    hasTmdbKey() ? searchTmdb(query).catch(() => []) : Promise.resolve([]),
    searchBamabin(settings.bamabinApiBase, query).catch(() => []),
  ]);

  const needle = query.toLowerCase();
  const seen = new Set<string>();
  const results = [...tmdb, ...bamabin].filter((hit) => {
    const title = `${hit.title} ${hit.faTitle ?? ""}`.toLowerCase();
    if (!title.includes(needle)) return false;
    const key = `${hit.kind}:${hit.title.toLowerCase()}:${hit.year ?? ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  return NextResponse.json({ results: results.slice(0, 12) });
}
