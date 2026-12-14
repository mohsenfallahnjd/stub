import { type NextRequest, NextResponse } from "next/server";
import { resolveBamabinIdFromPageUrl } from "@/lib/bamabin";
import { publicPageUrl } from "@/lib/media";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const raw = request.nextUrl.searchParams.get("url")?.trim();
  if (!raw) return NextResponse.json({ error: "Missing url." }, { status: 400 });
  const pageUrl = publicPageUrl(raw) ?? raw;
  const id = await resolveBamabinIdFromPageUrl(pageUrl);
  if (!id) {
    return NextResponse.json({ error: "Could not resolve that title." }, { status: 404 });
  }
  return NextResponse.json({ id });
}