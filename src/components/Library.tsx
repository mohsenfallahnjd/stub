"use client";

import { useEffect, useMemo, useState } from "react";
import { posterProxy } from "@/lib/media";
import type { LibraryItem, SearchHit, WatchStatus } from "@/lib/types";

const FILTERS: { id: WatchStatus | "all"; label: string }[] = [
  { id: "watching", label: "Watching" },
  { id: "queue", label: "Queue" },
  { id: "watched", label: "Watched" },
  { id: "all", label: "All" },
];

type KindFilter = "all" | "movie" | "series";

function formatWhen(value?: string) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" }).format(date);
}

function progressLabel(item: LibraryItem) {
  const place =
    item.kind === "series" && item.episode != null && (item.season || item.episode)
      ? item.season
        ? `S${item.season} E${item.episode}`
        : `E${item.episode}`
      : null;
  const percent =
    item.progressPercent != null && item.progressPercent < 100 ? `${item.progressPercent}%` : null;
  const label = [place, percent].filter(Boolean).join(" · ");
  return label || null;
}

export function Library({ initialItems }: { initialItems: LibraryItem[] }) {
  const [items, setItems] = useState(initialItems);
  const [status, setStatus] = useState<WatchStatus | "all">("watching");
  const [kind, setKind] = useState<KindFilter>("all");
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const selected = items.find((item) => item.id === selectedId) ?? null;

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setHits([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    let cancelled = false;
    const handle = setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(q)}`)
        .then((res) => res.json())
        .then((body: { results?: SearchHit[] }) => {
          if (!cancelled) setHits(body.results ?? []);
        })
        .catch(() => {
          if (!cancelled) setHits([]);
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 280);
    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [query]);

  const counts = useMemo(() => {
    const base = { all: items.length, queue: 0, watching: 0, watched: 0 };
    for (const item of items) base[item.status] += 1;
    return base;
  }, [items]);

  const visible = items.filter((item) => {
    if (status !== "all" && item.status !== status) return false;
    if (kind !== "all" && item.kind !== kind) return false;
    return true;
  });

  async function addHit(hit: SearchHit, nextStatus: WatchStatus) {
    const item: LibraryItem = {
      id: hit.bamabinId ? `bamabin:${hit.bamabinId}` : hit.key,
      kind: hit.kind,
      title: hit.title,
      faTitle: hit.faTitle,
      year: hit.year,
      posterUrl: hit.posterUrl,
      overview: hit.overview,
      imdbId: hit.imdbId,
      imdbRating: hit.imdbRating,
      tmdbId: hit.tmdbId,
      bamabinId: hit.bamabinId,
      pageUrl: hit.pageUrl,
      status: nextStatus,
      updatedAt: new Date().toISOString(),
    };
    const response = await fetch("/api/library", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ item }),
    });
    const body = (await response.json()) as { items?: LibraryItem[] };
    if (body.items) setItems(body.items);
    setQuery("");
    setHits([]);
    setStatus(nextStatus);
  }

  async function update(id: string, patch: Partial<LibraryItem>) {
    const response = await fetch("/api/library", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, patch }),
    });
    const body = (await response.json()) as { items?: LibraryItem[] };
    if (body.items) setItems(body.items);
  }

  async function sync(path: string, label: string) {
    setBusy(label);
    setNotice(null);
    try {
      const response = await fetch(path, { method: "POST" });
      const body = (await response.json()) as {
        items?: LibraryItem[];
        error?: string;
        synced?: number;
        added?: number;
        linked?: number;
        unresolved?: number;
      };
      if (!response.ok) {
        setNotice(body.error || "Sync failed");
        return;
      }
      if (body.items) setItems(body.items);
      if (path.includes("bamabin")) {
        const unresolved = body.unresolved ? ` · ${body.unresolved} could not be matched` : "";
        setNotice(`Brought in ${body.synced ?? 0} from Bamabin${unresolved}`);
        setStatus("all");
      } else {
        setNotice(`Fun Mun: ${body.added ?? 0} new, ${body.linked ?? 0} already here`);
      }
    } finally {
      setBusy(null);
    }
  }

  return (
    <main className="mx-auto min-h-screen max-w-6xl px-5 pb-24 pt-8 sm:px-8">
      <header className="flex flex-col gap-8 border-b border-[var(--line)] pb-8 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] uppercase tracking-[0.28em] text-[var(--muted)]">Stub</p>
          <h1 className="serif mt-2 text-5xl font-normal tracking-tight sm:text-6xl">What you watched</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => sync("/api/sync/bamabin", "bamabin")}
            disabled={busy != null}
            className="rounded-full bg-[var(--ink)] px-4 py-2 text-sm text-white disabled:opacity-50"
          >
            {busy === "bamabin" ? "Syncing…" : "Sync Bamabin"}
          </button>
          <button
            type="button"
            onClick={() => sync("/api/sync/funmun", "funmun")}
            disabled={busy != null}
            className="rounded-full border border-[var(--line)] px-4 py-2 text-sm disabled:opacity-50"
          >
            {busy === "funmun" ? "Syncing…" : "Fun Mun"}
          </button>
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="rounded-full border border-[var(--line)] px-4 py-2 text-sm"
          >
            Settings
          </button>
        </div>
      </header>

      {notice ? <p className="mt-4 text-sm text-[var(--muted)]">{notice}</p> : null}

      <div className="mt-8 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          {FILTERS.map((filter) => (
            <button
              key={filter.id}
              type="button"
              onClick={() => setStatus(filter.id)}
              className={`text-sm ${status === filter.id ? "text-[var(--ink)]" : "text-[var(--muted)]"}`}
            >
              <span className={status === filter.id ? "border-b border-[var(--ink)] pb-0.5" : ""}>
                {filter.label}
              </span>
              <span className="ml-1.5 tabular-nums text-[var(--muted)]">{counts[filter.id]}</span>
            </button>
          ))}
        </div>
        <div className="flex gap-2 text-sm">
          {(["all", "movie", "series"] as const).map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setKind(value)}
              className={`rounded-full px-3 py-1 ${kind === value ? "bg-[var(--soft)]" : "text-[var(--muted)]"}`}
            >
              {value === "all" ? "Both" : value === "movie" ? "Films" : "Series"}
            </button>
          ))}
        </div>
      </div>

      <div className="relative mt-6">
        <label className="sr-only" htmlFor="search">
          Search films and series
        </label>
        <input
          id="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Add a film or series"
          className="w-full border-b border-[var(--line)] bg-transparent py-3 text-lg outline-none placeholder:text-[#c4c4c4]"
        />
        {query.trim().length >= 2 ? (
          <div className="absolute z-20 mt-2 w-full overflow-hidden rounded-2xl border border-[var(--line)] bg-white shadow-[var(--shadow)]">
            {searching && hits.length === 0 ? (
              <p className="px-4 py-3 text-sm text-[var(--muted)]">Looking…</p>
            ) : null}
            {!searching && hits.length === 0 ? (
              <p className="px-4 py-3 text-sm text-[var(--muted)]">Nothing matched.</p>
            ) : null}
            {hits.map((hit) => {
              const owned = items.some((item) => item.id === (hit.bamabinId ? `bamabin:${hit.bamabinId}` : hit.key));
              return (
                <div key={hit.key} className="flex items-center gap-3 border-t border-[var(--line)] px-3 py-2 first:border-t-0">
                  <Poster url={hit.posterUrl} title={hit.title} className="h-14 w-10" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm">{hit.title}</p>
                    <p className="truncate text-xs text-[var(--muted)]">
                      {hit.kind === "movie" ? "Film" : "Series"}
                      {hit.year ? ` · ${hit.year}` : ""}
                      {hit.faTitle ? ` · ${hit.faTitle}` : ""}
                      {hit.imdbRating ? ` · ${hit.imdbRating}` : ""}
                    </p>
                  </div>
                  {owned ? (
                    <span className="text-xs text-[var(--muted)]">In library</span>
                  ) : (
                    <div className="flex gap-1">
                      <button type="button" className="rounded-full bg-[var(--soft)] px-3 py-1 text-xs" onClick={() => addHit(hit, "queue")}>
                        Queue
                      </button>
                      <button type="button" className="rounded-full bg-[var(--ink)] px-3 py-1 text-xs text-white" onClick={() => addHit(hit, "watching")}>
                        Start
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : null}
      </div>

      {visible.length === 0 ? (
        <section className="mt-20 max-w-md">
          <p className="serif text-3xl">Nothing in this shelf yet.</p>
          <p className="mt-3 text-sm leading-6 text-[var(--muted)]">
            Sync Bamabin to pull what you already watched on this Mac, or search above and add a title.
          </p>
        </section>
      ) : (
        <ul className="mt-10 grid grid-cols-2 gap-x-4 gap-y-10 sm:grid-cols-3 lg:grid-cols-5">
          {visible.map((item) => (
            <li key={item.id}>
              <button type="button" onClick={() => setSelectedId(item.id)} className="group w-full text-left">
                <Poster url={item.posterUrl} title={item.title} className="aspect-[2/3] w-full transition duration-300 group-hover:-translate-y-1" />
                <p className="serif mt-3 text-lg leading-tight">{item.title}</p>
                {item.faTitle && item.faTitle !== item.title ? (
                  <p className="fa mt-1 truncate text-sm text-[var(--muted)]" dir="rtl">
                    {item.faTitle}
                  </p>
                ) : null}
                <p className="mt-1 text-xs text-[var(--muted)]">
                  {[item.year, progressLabel(item), item.imdbRating ? String(item.imdbRating) : null].filter(Boolean).join(" · ")}
                </p>
              </button>
            </li>
          ))}
        </ul>
      )}

      {selected ? (
        <Detail
          item={selected}
          onClose={() => setSelectedId(null)}
          onChange={(patch) => update(selected.id, patch)}
        />
      ) : null}
      {settingsOpen ? <Settings onClose={() => setSettingsOpen(false)} /> : null}
    </main>
  );
}

function Poster({ url, title, className }: { url?: string; title: string; className: string }) {
  const src = posterProxy(url);
  return (
    <div className={`overflow-hidden rounded-2xl bg-[var(--soft)] ${className}`}>
      {src ? (
        // Posters are proxied from TMDB and Bamabin; next/image remote config is unnecessary here.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" className="h-full w-full object-cover" />
      ) : (
        <div className="flex h-full w-full items-end p-3">
          <span className="serif text-2xl leading-none">{title.slice(0, 1)}</span>
        </div>
      )}
    </div>
  );
}

function Detail({
  item,
  onClose,
  onChange,
}: {
  item: LibraryItem;
  onClose: () => void;
  onChange: (patch: Partial<LibraryItem>) => void;
}) {
  const when = formatWhen(item.watchedAt);
  return (
    <div className="fixed inset-0 z-30 flex justify-end bg-black/20" onClick={onClose}>
      <aside
        className="h-full w-full max-w-md overflow-y-auto bg-white p-6 shadow-[var(--shadow)] sm:p-8"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <p className="text-[11px] uppercase tracking-[0.22em] text-[var(--muted)]">
            {item.kind === "movie" ? "Film" : "Series"}
          </p>
          <button type="button" onClick={onClose} className="text-sm text-[var(--muted)]">
            Close
          </button>
        </div>
        <Poster url={item.posterUrl} title={item.title} className="mt-6 aspect-[2/3] w-40" />
        <h2 className="serif mt-6 text-4xl leading-none">{item.title}</h2>
        {item.faTitle && item.faTitle !== item.title ? (
          <p className="fa mt-2 text-lg text-[var(--muted)]" dir="rtl">
            {item.faTitle}
          </p>
        ) : null}
        <p className="mt-3 text-sm text-[var(--muted)]">
          {[item.year, item.imdbRating ? `IMDb ${item.imdbRating}` : null, when].filter(Boolean).join(" · ")}
        </p>
        {item.overview ? <p className="mt-5 text-sm leading-6 text-[#3a3a3a]">{item.overview}</p> : null}

        <div className="mt-8 flex gap-2">
          {(["queue", "watching", "watched"] as const).map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => onChange({ status: value })}
              className={`rounded-full px-3 py-1.5 text-sm capitalize ${item.status === value ? "bg-[var(--ink)] text-white" : "bg-[var(--soft)]"}`}
            >
              {value}
            </button>
          ))}
        </div>

        {item.kind === "series" ? (
          <div className="mt-6 grid grid-cols-2 gap-3">
            <label className="text-xs text-[var(--muted)]">
              Season
              <input
                type="number"
                min={0}
                value={item.season ?? ""}
                onChange={(event) => onChange({ season: Number(event.target.value) })}
                className="mt-1 w-full rounded-xl border border-[var(--line)] px-3 py-2 text-sm text-[var(--ink)]"
              />
            </label>
            <label className="text-xs text-[var(--muted)]">
              Episode
              <input
                type="number"
                min={0}
                value={item.episode ?? ""}
                onChange={(event) => onChange({ episode: Number(event.target.value) })}
                className="mt-1 w-full rounded-xl border border-[var(--line)] px-3 py-2 text-sm text-[var(--ink)]"
              />
            </label>
          </div>
        ) : null}

        {item.pageUrl ? (
          <a href={item.pageUrl} target="_blank" rel="noreferrer" className="mt-8 inline-block text-sm underline underline-offset-4">
            Open on Bamabin
          </a>
        ) : null}
        {item.imdbId ? (
          <a
            href={`https://www.imdb.com/title/${item.imdbId}/`}
            target="_blank"
            rel="noreferrer"
            className="mt-3 block text-sm underline underline-offset-4"
          >
            Open on IMDb
          </a>
        ) : null}
      </aside>
    </div>
  );
}

function Settings({ onClose }: { onClose: () => void }) {
  const [form, setForm] = useState({
    bamabinApiBase: "",
    bamabinDbPath: "",
    bamabinToken: "",
    funMunUrl: "",
    funMunToken: "",
  });
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    fetch("/api/settings")
      .then((res) => res.json())
      .then((body: { settings?: typeof form }) => {
        if (body.settings) setForm(body.settings);
      })
      .catch(() => undefined);
  }, []);

  async function save() {
    setSaved(false);
    await fetch("/api/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    setSaved(true);
  }

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/20 sm:items-center" onClick={onClose}>
      <div
        className="w-full max-w-lg rounded-t-3xl bg-white p-6 shadow-[var(--shadow)] sm:rounded-3xl sm:p-8"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="serif text-3xl">Sync</h2>
          <button type="button" onClick={onClose} className="text-sm text-[var(--muted)]">
            Close
          </button>
        </div>
        <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
          Bamabin uses https://bamabin.com. On this Mac, sync also reads the desktop app history. Fun Mun needs its integration token.
        </p>
        <div className="mt-6 space-y-4">
          <Field label="Bamabin API" value={form.bamabinApiBase} onChange={(value) => setForm({ ...form, bamabinApiBase: value })} />
          <Field label="Bamabin database" value={form.bamabinDbPath} onChange={(value) => setForm({ ...form, bamabinDbPath: value })} />
          <Field
            label="Bamabin token (optional)"
            value={form.bamabinToken}
            onChange={(value) => setForm({ ...form, bamabinToken: value })}
            secret
          />
          <Field label="Fun Mun URL" value={form.funMunUrl} onChange={(value) => setForm({ ...form, funMunUrl: value })} />
          <Field
            label="Fun Mun token"
            value={form.funMunToken}
            onChange={(value) => setForm({ ...form, funMunToken: value })}
            secret
          />
        </div>
        <button type="button" onClick={save} className="mt-6 rounded-full bg-[var(--ink)] px-4 py-2 text-sm text-white">
          {saved ? "Saved" : "Save"}
        </button>
      </div>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  secret,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  secret?: boolean;
}) {
  return (
    <label className="block text-xs text-[var(--muted)]">
      {label}
      <input
        type={secret ? "password" : "text"}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="mt-1 w-full rounded-xl border border-[var(--line)] px-3 py-2 text-sm text-[var(--ink)]"
      />
    </label>
  );
}
