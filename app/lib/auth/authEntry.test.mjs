import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const entrySource = readFileSync(new URL("../../auth/page.tsx", import.meta.url), "utf8");

test("l'écran Auth affiche le contenu et les trois actions", () => {
  assert.match(entrySource, /Balloon Companion/);
  for (const key of ["tagline", "signUp", "signIn", "forgot"]) assert.ok(entrySource.includes(`authText("${key}")`));
});

test("aucune entrée sans compte sur la page Auth", () => {
  assert.doesNotMatch(entrySource, /Continuer sans compte|activateGuestMode|continueWithoutAccount/);
});

test("la surface Auth ne touche aucun stockage métier et ne déclenche aucun réseau", () => {
  assert.doesNotMatch(entrySource, /fetch\s*\(|XMLHttpRequest|WebSocket|EventSource/);
  assert.doesNotMatch(entrySource, /localStorage|sessionStorage|indexedDB/);
});
