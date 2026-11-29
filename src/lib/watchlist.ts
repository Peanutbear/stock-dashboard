import { promises as fs } from "node:fs";
import path from "node:path";
import type { ChipShape, WatchItem } from "./types";

const DATA_DIR = path.join(process.cwd(), "data");
const FILE = path.join(DATA_DIR, "watchlist.json");

async function readAll(): Promise<WatchItem[]> {
  try {
    const raw = await fs.readFile(FILE, "utf8");
    const parsed = JSON.parse(raw) as { items?: WatchItem[] };
    return Array.isArray(parsed.items) ? parsed.items : [];
  } catch {
    return [];
  }
}

async function writeAll(items: WatchItem[]): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(FILE, JSON.stringify({ items }, null, 2), "utf8");
}

export async function listWatch(): Promise<WatchItem[]> {
  const items = await readAll();
  return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function addWatch(input: {
  thscode: string;
  name: string;
  shape: ChipShape | null;
  note?: string;
}): Promise<WatchItem[]> {
  const items = await readAll();
  const existing = items.findIndex((it) => it.thscode === input.thscode);
  const next: WatchItem = {
    thscode: input.thscode,
    name: input.name || input.thscode,
    shape: input.shape,
    note: input.note?.trim() ?? "",
    createdAt: new Date().toISOString(),
  };
  if (existing >= 0) {
    items[existing] = { ...items[existing], ...next, createdAt: items[existing].createdAt };
  } else {
    items.push(next);
  }
  await writeAll(items);
  return listWatch();
}

export async function removeWatch(thscode: string): Promise<WatchItem[]> {
  const items = await readAll();
  await writeAll(items.filter((it) => it.thscode !== thscode));
  return listWatch();
}
