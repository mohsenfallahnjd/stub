import { NextResponse } from "next/server";
import { writeSettings } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function POST() {
  await writeSettings({ bamabinToken: "", bamabinUsername: "" });
  return NextResponse.json({ ok: true });
}
