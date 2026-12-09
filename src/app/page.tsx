import { Library } from "@/components/Library";
import { readLibrary, readSettings } from "@/lib/store";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const [items, settings] = await Promise.all([readLibrary(), readSettings()]);
  return (
    <Library
      initialItems={items}
      loggedIn={Boolean(settings.bamabinToken)}
      username={settings.bamabinUsername}
    />
  );
}
