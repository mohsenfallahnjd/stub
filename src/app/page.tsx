import { Library } from "@/components/Library";
import { readLibrary } from "@/lib/store";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const items = await readLibrary();
  return <Library initialItems={items} />;
}
