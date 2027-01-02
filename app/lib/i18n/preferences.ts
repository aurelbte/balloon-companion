import { scopedBusinessStorageKey } from "../auth/dataScopeRuntime.ts";
import type { Language } from "./messages.ts";

export function detectLanguage(browserLanguage: string): Language {
  return /^en(?:-|$)/i.test(browserLanguage) ? "en-GB" : "fr";
}

const key = (id: string) => scopedBusinessStorageKey(`USER:${id}`, "balloon-companion-language-v1");

export function createPreferences() {
  const memory = new Map<string, Language>();
  function read(id: string) {
    if (memory.has(id)) return memory.get(id);
    try {
      const value = window.localStorage.getItem(key(id));
      if (value === "fr" || value === "en-GB") return value;
    } catch { /* Storage may be disabled. */ }
  }
  function save(id: string, language: Language) {
    try {
      window.localStorage.setItem(key(id), language);
      memory.delete(id);
    } catch {
      memory.set(id, language);
    }
  }
  function resolve(id: string, initial?: Language) {
    const saved = read(id);
    if (saved) return saved;
    if (initial) save(id, initial);
    return initial ?? "fr";
  }
  return { resolve, save };
}
