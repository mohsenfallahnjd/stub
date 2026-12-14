import { type NextRequest, NextResponse } from "next/server";
import { getPersonDetail } from "@/lib/bamabin";
import { actorPageUrl } from "@/lib/media";

export const runtime = "nodejs";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id: rawId } = await context.params;
  const id = Number.parseInt(rawId, 10);
  if (!Number.isFinite(id) || id <= 0) {
    return NextResponse.json({ error: "Invalid person id." }, { status: 400 });
  }

  const link = request.nextUrl.searchParams.get("link")?.trim() || undefined;
  const name = request.nextUrl.searchParams.get("name")?.trim() || "Cast";
  const avatar = request.nextUrl.searchParams.get("avatar")?.trim() || undefined;
  const pageUrl = actorPageUrl(link);

  const detail = await getPersonDetail({
    id,
    name,
    avatarUrl: avatar,
    pageUrl,
  });
  if (!detail) {
    return NextResponse.json({ error: "Person not found." }, { status: 404 });
  }
  return NextResponse.json({ person: detail });
}