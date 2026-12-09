import { mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { get, put } from "@vercel/blob";
import seedLibrary from "./seed.json";
import type { AppSettings, LibraryItem } from "./types";

const dataDir = path.join(process.cwd(), "data");
const libraryPath = path.join(dataDir, "library.json");
const settingsPath = path.join(dataDir, "settings.json");
const libraryBlob = "filmmark/library.json";
const settingsBlob = "filmmark/settings.json";

export const BAMABIN_API_BASE = "https://bamabin.com/api";

const defaultSettings = (): AppSettings => ({
  bamabinApiBase: process.env.BAMABIN_API_BASE?.trim() || BAMABIN_API_BASE,
  bamabinToken: process.env.BAMABIN_TOKEN?.trim() || "",
  bamabinDbPath:
    process.env.BAMABIN_DB_PATH?.trim() ||
    path.join(os.homedir(), "Library/Application Support/com.bamabin.app/bamabin.db"),
  funMunUrl: process.env.FUN_MUN_URL?.trim() || "",
  funMunToken: process.env.FUN_MUN_TOKEN?.trim() || "",
});

function useBlob() {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN);
}

let queue: Promise<unknown> = Promise.resolve();

function exclusive<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function readBlobJson<T>(pathname: string): Promise<T | undefined> {
  const result = await get(pathname, { access: "private", useCache: false });
  if (!result || result.statusCode !== 200 || !result.stream) return undefined;
  const raw = await new Response(result.stream).text();
  if (!raw) return undefined;
  return JSON.parse(raw) as T;
}

async function writeBlobJson(pathname: string, value: unknown) {
  await put(pathname, JSON.stringify(value), {
    access: "private",
    contentType: "application/json",
    addRandomSuffix: false,
    allowOverwrite: true,
  });
}

async function readFileJson<T>(file: string): Promise<T | undefined> {
  try {
    return JSON.parse(await readFile(file, "utf8")) as T;
  } catch {
    return undefined;
  }
}

async function writeFileJson(file: string, value: unknown) {
  await mkdir(dataDir, { recursive: true });
  await writeFile(file, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

async function readDoc<T>(file: string, blobPath: string): Promise<T | undefined> {
  if (useBlob()) return readBlobJson<T>(blobPath);
  return readFileJson<T>(file);
}

async function writeDoc(file: string, blobPath: string, value: unknown) {
  if (useBlob()) {
    await writeBlobJson(blobPath, value);
    return;
  }
  await writeFileJson(file, value);
}

function sortLibrary(items: LibraryItem[]) {
  return [...items].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function readLibrary(): Promise<LibraryItem[]> {
  return exclusive(async () => {
    const stored = await readDoc<LibraryItem[]>(libraryPath, libraryBlob);
    return stored ?? (seedLibrary as LibraryItem[]);
  });
}

export function writeLibrary(items: LibraryItem[]): Promise<LibraryItem[]> {
  return exclusive(async () => {
    const sorted = sortLibrary(items);
    await writeDoc(libraryPath, libraryBlob, sorted);
    return sorted;
  });
}

export function patchItem(id: string, patch: Partial<LibraryItem>): Promise<LibraryItem | null> {
  return exclusive(async () => {
    const items = (await readDoc<LibraryItem[]>(libraryPath, libraryBlob)) ?? (seedLibrary as LibraryItem[]);
    const index = items.findIndex((item) => item.id === id);
    if (index < 0) return null;
    const next: LibraryItem = {
      ...items[index],
      ...patch,
      id: items[index].id,
      updatedAt: new Date().toISOString(),
    };
    items[index] = next;
    await writeDoc(libraryPath, libraryBlob, items);
    return next;
  });
}

export function upsertItems(incoming: LibraryItem[]): Promise<LibraryItem[]> {
  return exclusive(async () => {
    const items = (await readDoc<LibraryItem[]>(libraryPath, libraryBlob)) ?? (seedLibrary as LibraryItem[]);
    const byId = new Map(items.map((item) => [item.id, item]));
    for (const item of incoming) {
      const prev = byId.get(item.id);
      byId.set(item.id, prev ? { ...prev, ...item, id: prev.id } : item);
    }
    const next = sortLibrary([...byId.values()]);
    await writeDoc(libraryPath, libraryBlob, next);
    return next;
  });
}

export function readSettings(): Promise<AppSettings> {
  return exclusive(async () => {
    const stored = (await readDoc<Partial<AppSettings>>(settingsPath, settingsBlob)) ?? {};
    return { ...defaultSettings(), ...stored };
  });
}

export function writeSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  return exclusive(async () => {
    const stored = (await readDoc<Partial<AppSettings>>(settingsPath, settingsBlob)) ?? {};
    const next = { ...defaultSettings(), ...stored, ...patch };
    await writeDoc(settingsPath, settingsBlob, next);
    return next;
  });
}
