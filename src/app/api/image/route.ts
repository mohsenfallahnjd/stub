import { type NextRequest, NextResponse } from "next/server";
import { IMAGE_HOSTS } from "@/lib/media";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const raw = request.nextUrl.searchParams.get("url");
  if (!raw) return NextResponse.json({ error: "Missing url" }, { status: 400 });

  let target: URL;
  try {
    target = new URL(raw);
  } catch {
    return NextResponse.json({ error: "Invalid url" }, { status: 400 });
  }
  if (target.protocol !== "https:" || !IMAGE_HOSTS.has(target.hostname)) {
    return NextResponse.json({ error: "Host not allowed" }, { status: 400 });
  }

  try {
    const upstream = await fetch(target, {
      headers: { Accept: "image/*", "User-Agent": "Stub/1.0" },
      next: { revalidate: 86_400 },
    });
    if (!upstream.ok) return new NextResponse(null, { status: 502 });
    const type = upstream.headers.get("content-type") ?? "";
    if (!type.startsWith("image/")) return NextResponse.json({ error: "Not an image" }, { status: 415 });
    const buffer = await upstream.arrayBuffer();
    if (buffer.byteLength > 4_000_000) {
      return NextResponse.json({ error: "Image too large" }, { status: 413 });
    }
    return new NextResponse(buffer, {
      headers: {
        "Content-Type": type,
        "Cache-Control": "public, max-age=86400",
      },
    });
  } catch {
    return new NextResponse(null, { status: 504 });
  }
}
