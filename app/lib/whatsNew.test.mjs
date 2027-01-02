import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { releases } from "./whatsNew.ts";
import { releasesEnGB } from "./i18n/releasesEnGB.ts";
import { markDisplayedRead, unreadIds } from "./whatsNewRead.ts";
import { setRuntimeAuthSnapshot } from "./auth/dataScopeRuntime.ts";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");

test("Plus donne accès aux nouveautés et la page propose le retour", () => {
  const menu = read("../more/page.tsx");
  const page = read("../more/whats-new/page.tsx");
  assert.match(menu, /href="\/more\/whats-new"[\s\S]*<h2>\{common\("news"\)\}<\/h2>/);
  assert.match(page, /href="\/more"/);
  assert.match(page, /NavigationBar activeItem="Plus"/);
  assert.doesNotMatch(page, /fetch\(|supabase|useEffect/);
});

test("Publications datées, récentes en premier, avec la condition du hors-ligne", () => {
  const page = read("./whatsNew.ts");
  const dates = [...page.matchAll(/date: "(\d{4}-\d{2}-\d{2})"/g)].map(match => match[1]);
  assert.ok(dates.length > 0);
  assert.deepEqual(dates, dates.toSorted().reverse());
  assert.match(page, /Les zones déjà chargées sur cet appareil/);
  assert.match(page, /47 pays/);
});

function setup(t, unavailable = false) {
  const values = new Map();
  const storage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
  globalThis.window = Object.assign(new EventTarget(), { localStorage: storage });
  if (unavailable) Object.defineProperty(window, "localStorage", { get() { throw Error("blocked"); } });
  const pilot = id => setRuntimeAuthSnapshot({ state: "OFFLINE_SESSION", user: { id } });
  pilot("A");
  t.after(() => {
    setRuntimeAuthSnapshot({ state: "UNKNOWN", user: null });
    delete globalThis.window;
  });
  return { pilot, values };
}

test("première visite et ouverture de Plus : les trois annonces de janvier sont nouvelles", t => {
  const { values } = setup(t);
  assert.equal(new Set(releases.map(x => x.id)).size, releases.length);
  assert.deepEqual(unreadIds(), ["trajectory-performance", "time-format", "english-uk", "airspaces-daily"]);
  assert.deepEqual(unreadIds(), ["trajectory-performance", "time-format", "english-uk", "airspaces-daily"]);
  assert.equal(values.size, 0);
  assert.doesNotMatch(read("../more/page.tsx") + read("../components/NavigationBar.tsx"), /markDisplayedRead/);
  assert.match(read("../more/whats-new/WhatsNewList.tsx"), /markDisplayedRead\(displayed\)/);
});

test("La nouvelle annonce bilingue ne compte qu’une fois et reste masquée en vol", t => {
  const { pilot } = setup(t);
  pilot("previous-reader");
  markDisplayedRead(["airspaces-daily", "time-format", "trajectory-performance"]);
  assert.deepEqual(unreadIds(), ["english-uk"]);
  const announcement = releases.find(item => item.id === "english-uk");
  for (const text of [announcement.text, releasesEnGB["english-uk"].text]) {
    assert.match(text, /\(kg\).*\(lb\)/);
  }
  const badge = read("../components/WhatsNewBadge.tsx");
  assert.match(badge, /if \(!count \|\| flightProtected\) return null/);
  markDisplayedRead(["english-uk", "english-uk"]);
  assert.deepEqual(unreadIds(), []);
});

test("lecture, actualisation, isolation A/B et nouvelle publication", async t => {
  const { pilot } = setup(t);
  const items = [{ date: "2027-01-02", id: "next" }, ...releases];
  assert.equal(unreadIds(items).length, 5);
  markDisplayedRead(unreadIds(items));
  assert.equal(unreadIds(items).length, 0);
  const fresh = await import("./whatsNewRead.ts?reload");
  assert.equal(fresh.unreadIds(items).length, 0);
  pilot("B");
  assert.equal(fresh.unreadIds(items).length, 5);
  pilot("A");
  assert.deepEqual(fresh.unreadIds([{ date: "2027-01-03", id: "later" }, ...items]), ["later"]);
});

test("stockage indisponible : lecture locale en mémoire, sans fuite entre comptes", t => {
  const { pilot } = setup(t, true);
  pilot("blocked-A");
  markDisplayedRead(unreadIds());
  assert.equal(unreadIds().length, 0);
  pilot("blocked-B");
  assert.equal(unreadIds().length, 4);
});
