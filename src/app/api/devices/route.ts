import { NextResponse } from "next/server";
import { fetchBamabinDevices, removeBamabinDevice } from "@/lib/bamabin";
import { readSettings } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET() {
  const settings = await readSettings();
  if (!settings.bamabinToken) {
    return NextResponse.json({ error: "Sign in to Bamabin first." }, { status: 401 });
  }
  const { devices, accessLimited } = await fetchBamabinDevices(
    settings.bamabinApiBase,
    settings.bamabinToken,
  );
  return NextResponse.json({ devices, accessLimited });
}

export async function DELETE(request: Request) {
  const settings = await readSettings();
  if (!settings.bamabinToken) {
    return NextResponse.json({ error: "Sign in to Bamabin first." }, { status: 401 });
  }
  const body = (await request.json().catch(() => null)) as {
    type?: string;
    name?: string;
  } | null;
  if (!body?.type) {
    return NextResponse.json({ error: "Invalid device." }, { status: 400 });
  }
  try {
    await removeBamabinDevice(settings.bamabinApiBase, settings.bamabinToken, {
      type: body.type,
      name: body.name ?? "",
    });
    const { devices, accessLimited } = await fetchBamabinDevices(
      settings.bamabinApiBase,
      settings.bamabinToken,
    );
    return NextResponse.json({ devices, accessLimited });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not remove that device.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}