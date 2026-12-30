import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");

test("Plus donne accès aux nouveautés et la page propose le retour", () => {
  const menu = read("../more/page.tsx");
  const page = read("../more/whats-new/page.tsx");
  assert.match(menu, /href="\/more\/whats-new"[\s\S]*<h2>Nouveautés<\/h2>/);
  assert.match(page, /href="\/more"/);
  assert.match(page, /NavigationBar activeItem="Plus"/);
  assert.doesNotMatch(page, /fetch\(|supabase|useEffect/);
});

test("Publications datées, récentes en premier, avec la condition du hors-ligne", () => {
  const page = read("../more/whats-new/page.tsx");
  const dates = [...page.matchAll(/date: "(\d{4}-\d{2}-\d{2})"/g)].map(match => match[1]);
  assert.ok(dates.length > 0);
  assert.deepEqual(dates, dates.toSorted().reverse());
  assert.match(page, /Les zones déjà chargées sur cet appareil/);
  assert.match(page, /47 pays/);
});
