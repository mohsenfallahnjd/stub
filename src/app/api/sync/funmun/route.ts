import { NextResponse } from "next/server";
import { pullFunMun } from "@/lib/funmun";
import { readLibrary, readSettings, writeLibrary } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function POST() {
  const settings = await readSettings();
  if (!settings.funMunToken) {
    return NextResponse.json(
      { error: "Add a Fun Mun integration token in Sync settings." },
      { status: 400 },
    );
  }

  try {
    const current = await readLibrary();
    const result = await pullFunMun(settings.funMunUrl, settings.funMunToken, current);
    const items = await writeLibrary(result.items);
    return NextResponse.json({
      items,
      added: result.added,
      linked: result.linked,
      remote: result.remote,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Fun Mun sync failed";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
