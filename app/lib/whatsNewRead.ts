import { getRuntimeDataScope, readScopedBusinessValue, writeScopedBusinessValue } from "./auth/dataScopeRuntime.ts";
import { releases } from "./whatsNew.ts";

const key = "balloon-companion-whats-new-read-v1";
export const readEvent = "balloon-companion:whats-new-read";
const memory = new Map<string, Set<string>>();

function readIds(scope: string): Set<string> {
  const ids = memory.get(scope) ?? new Set<string>();
  try {
    const saved: unknown = JSON.parse(readScopedBusinessValue(window.localStorage, key) ?? "[]");
    if (Array.isArray(saved)) {
      for (const id of saved) if (typeof id === "string") ids.add(id);
    }
  } catch {
    // Safari can deny access to storage. Keep this visit usable in memory.
  }
  return ids;
}

export function unreadIds(items: readonly { id: string; date: string }[] = releases): string[] {
  const scope = getRuntimeDataScope();
  if (!scope?.startsWith("USER:")) return [];
  const read = readIds(scope);
  return items.filter(item => item.date >= "2027-01-01" && !read.has(item.id)).map(item => item.id);
}

export function markDisplayedRead(ids: readonly string[]) {
  const scope = getRuntimeDataScope();
  if (!scope?.startsWith("USER:") || !ids.length) return;
  const read = readIds(scope);
  for (const id of ids) read.add(id);
  memory.set(scope, read);
  try {
    writeScopedBusinessValue(window.localStorage, key, JSON.stringify([...read]));
  } catch {
    // A full or disabled store must not prevent reading the announcements.
  }
  window.dispatchEvent(new Event(readEvent));
}
