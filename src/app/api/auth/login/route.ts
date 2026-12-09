import { NextResponse } from "next/server";
import { loginBamabin } from "@/lib/bamabin";
import { readSettings, writeSettings } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    username?: string;
    password?: string;
  } | null;
  const username = body?.username?.trim() ?? "";
  const password = body?.password ?? "";
  if (!username || !password) {
    return NextResponse.json({ error: "Enter your Bamabin username and password." }, { status: 400 });
  }

  const settings = await readSettings();
  try {
    const session = await loginBamabin(settings.bamabinApiBase, username, password);
    await writeSettings({ bamabinToken: session.token, bamabinUsername: session.username });
    return NextResponse.json({ ok: true, username: session.username });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Login failed";
    return NextResponse.json({ error: message }, { status: 401 });
  }
}
