import { NextResponse } from "next/server";
import { readSettings, writeSettings } from "@/lib/store";
import type { AppSettings } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  const settings = await readSettings();
  return NextResponse.json({
    settings: {
      ...settings,
      bamabinToken: settings.bamabinToken ? "••••••••" : "",
      funMunToken: settings.funMunToken ? "••••••••" : "",
      hasBamabinToken: Boolean(settings.bamabinToken),
      hasFunMunToken: Boolean(settings.funMunToken),
    },
  });
}

export async function PUT(request: Request) {
  const body = (await request.json().catch(() => null)) as Partial<AppSettings> | null;
  if (!body) return NextResponse.json({ error: "Invalid settings" }, { status: 400 });

  const patch: Partial<AppSettings> = {};
  if (typeof body.bamabinApiBase === "string" && body.bamabinApiBase.trim()) {
    patch.bamabinApiBase = body.bamabinApiBase.trim().replace(/\/$/, "");
  }
  if (typeof body.bamabinDbPath === "string" && body.bamabinDbPath.trim()) {
    patch.bamabinDbPath = body.bamabinDbPath.trim();
  }
  if (typeof body.funMunUrl === "string" && body.funMunUrl.trim()) {
    patch.funMunUrl = body.funMunUrl.trim().replace(/\/$/, "");
  }
  if (typeof body.bamabinToken === "string" && body.bamabinToken && !body.bamabinToken.includes("•")) {
    patch.bamabinToken = body.bamabinToken.trim();
  }
  if (typeof body.funMunToken === "string" && body.funMunToken && !body.funMunToken.includes("•")) {
    patch.funMunToken = body.funMunToken.trim();
  }

  const settings = await writeSettings(patch);
  return NextResponse.json({
    settings: {
      ...settings,
      bamabinToken: settings.bamabinToken ? "••••••••" : "",
      funMunToken: settings.funMunToken ? "••••••••" : "",
    },
  });
}
