import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";
import * as favorites from "../../lib/favoriteLaunchSites.ts";

const require = createRequire(import.meta.url);
const { outputText } = ts.transpileModule(readFileSync(new URL("./TerrainSelector.tsx", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
});
const airport = { id: "ourairports:28987", name: "Bondues", latitude: 50.68, longitude: 3.08, icaoCode: "LFQO" };
const town = { id: "geonames:2967438", name: "Wasquehal", latitude: 50.67, longitude: 3.13 };

function harness(initial = []) {
  const state = [];
  let cursor = 0;
  let saved = initial;
  const selected = [];
  const exports = {};
  const deps = {
    react: { ...require("react"), useState(value) {
      const i = cursor++;
      if (!(i in state)) state[i] = value;
      return [state[i], next => { state[i] = next; }];
    } },
    "../../lib/favoriteLaunchSites": favorites,
    "../../lib/terrainLocalPreview.ts": { TERRAIN_LOCAL_PREVIEW: true },
    "../../hooks/useTerrainSearch": { useTerrainSearch: () => ({ suggestions: [
      { kind: "Aérodrome", point: airport }, { kind: "Localité", point: town },
    ] }) },
    "./LaunchPointMapDialog": { default: "map-dialog" },
  };
  new Function("exports", "require", outputText)(exports, name => deps[name] ?? require(name));
  function nodes() {
    cursor = 0;
    const root = exports.default({
      value: "test", favoriteTerrains: saved,
      onSelectSuggestion: point => selected.push(point),
      onAddFavorite: (point, name) => { saved = favorites.addFavoriteLaunchSite(saved, point, undefined, name); return null; },
    });
    function walk(node) {
      if (Array.isArray(node)) return node.flatMap(walk);
      return node?.props ? [node, ...walk(node.props.children)] : [];
    }
    return walk(root);
  }
  return {
    find: predicate => nodes().find(predicate)?.props,
    star: name => nodes().find(node => node.props["aria-label"]?.includes(name))?.props,
    button: text => nodes().find(node => node.type === "button" && [node.props.children].flat().some(child => typeof child === "string" && child.trim() === text))?.props,
    selected, saved: () => saved,
  };
}

test("L’étoile ouvre la création sans sélectionner le terrain, puis devient inactive", () => {
  const h = harness();
  h.star("Bondues").onClick();
  assert.deepEqual(h.selected, []);
  assert.equal(h.saved().length, 0);
  const input = h.find(node => node.props.id === "favorite-name");
  assert.equal(input.value, "LFQO");
  input.onChange({ target: { value: "Mon terrain" } });
  h.button("Enregistrer").onClick();
  assert.equal(h.saved()[0].name, "Mon terrain");
  h.find(node => node.props["aria-label"] === "Fermer").onClick();
  assert.equal(h.star("Bondues").disabled, true);
  assert.equal(h.star("Bondues").children.props.fill, "currentColor");
  assert.equal(h.saved().length, 1);
});

test("Une localité garde son nom personnalisé et son association après précision sur la carte", () => {
  const h = harness();
  h.star("Wasquehal").onClick();
  const input = h.find(node => node.props.id === "favorite-name");
  assert.equal(input.value, "Wasquehal");
  input.onChange({ target: { value: "Pré du nord" } });
  h.button("Préciser le point sur la carte").onClick();
  h.find(node => node.type === "map-dialog").onConfirm({ ...town, id: "precise-50.7-3.13", latitude: 50.7 });
  h.button("Enregistrer").onClick();
  assert.equal(h.saved()[0].latitude, 50.7);
  assert.equal(h.saved()[0].name, "Pré du nord");
  assert.equal(h.saved()[0].icaoCode, undefined);
  h.find(node => node.props["aria-label"] === "Fermer").onClick();
  assert.equal(h.star("Wasquehal").disabled, true);
  assert.deepEqual(h.selected, []);
});

test("Un favori associé à des coordonnées personnalisées reste intact lors de la sélection du résultat", () => {
  const initial = favorites.addFavoriteLaunchSite([], { ...airport, latitude: 50.71 });
  const h = harness(initial);
  assert.equal(h.star("Bondues").disabled, true);
  h.find(node => node.type === "button" && node.props.className?.includes("flex-1 items-center gap-3")).onClick();
  assert.deepEqual(h.selected, [airport]);
  assert.equal(h.saved()[0].latitude, 50.71);
  assert.equal(h.saved().length, 1);
});
