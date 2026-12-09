import { NextResponse } from "next/server";
import { readSettings } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET() {
  const settings = await readSettings();
  return NextResponse.json({
    loggedIn: Boolean(settings.bamabinToken),
    username: settings.bamabinUsername,
  });
}
