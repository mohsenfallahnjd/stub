import { NextResponse } from "next/server";
import { getTitleDetail } from "@/lib/bamabin";
import { readSettings } from "@/lib/store";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: RouteContext) {
  const { id } = await context.params;
  const numeric = Number(id);
  if (!Number.isFinite(numeric)) return NextResponse.json({ error: "Invalid title" }, { status: 400 });

  const settings = await readSettings();
  const detail = await getTitleDetail(settings.bamabinApiBase, numeric, settings.bamabinToken);
  if (!detail) return NextResponse.json({ error: "Title not found" }, { status: 404 });
  return NextResponse.json({ detail });
}
