import test from "node:test";
import assert from "node:assert/strict";
import { BrowserCloudSyncPayloadProvider } from "./cloudSyncBrowser.ts";
import { parseFavoriteLaunchSiteCloudRow } from "./cloudPullBrowser.ts";
import { setRuntimeAuthSnapshot } from "./auth/dataScopeRuntime.ts";
import {
  addFavoriteLaunchSite, applyFavoriteLaunchSiteFromCloudWithoutEnqueue, findFavoriteForSite,
  loadFavoriteLaunchSites, saveFavoriteLaunchSites, updateFavoriteLaunchSite,
} from "./favoriteLaunchSites.ts";

const scope = "USER:A";
const town = { id: "geonames:2967438", name: "Wasquehal", latitude: 50.67043, longitude: 3.13382 };
const airport = { id: "ourairports:28987", name: "Bondues", latitude: 50.686341, longitude: 3.079865, icaoCode: "LFQO" };

function device() {
  const values = new Map();
  const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  return {
    use() { globalThis.window = { localStorage: storage, dispatchEvent() {} }; },
    save(sites) { assert.equal(saveFavoriteLaunchSites(sites), true); },
    async send(id) {
      const result = await new BrowserCloudSyncPayloadProvider(storage, scope).build({ entityType: "favorite-launch-site", entityId: id });
      return { id, user_id: "A", revision: 0, created_at: "2026-01-01", updated_at: "2026-01-02", deleted_at: null, ...result.payload };
    },
    receive(row) {
      const parsed = parseFavoriteLaunchSiteCloudRow(row);
      assert.equal(applyFavoriteLaunchSiteFromCloudWithoutEnqueue(scope, parsed, storage), true);
      return loadFavoriteLaunchSites();
    },
  };
}

function setup(t) {
  setRuntimeAuthSnapshot({ state: "SIGNED_IN", user: { id: "A" } });
  t.after(() => { delete globalThis.window; setRuntimeAuthSnapshot({ state: "UNKNOWN", user: null }); });
}

test("Deux appareils conservent la provenance d’une localité précisée, le nom et les coordonnées", async t => {
  setup(t);
  const a = device(), b = device();
  a.use();
  const [site] = addFavoriteLaunchSite([], { ...town, latitude: 50.69 }, undefined, "Mon pré");
  a.save([site]);
  const created = await a.send(site.id);
  assert.equal(created.source_id, town.id);
  b.use();
  const [restored] = b.receive(created);
  assert.equal(restored.sourceId, town.id);
  assert.equal(restored.syncId, site.syncId);
  assert.equal(restored.sourceName, town.name);
  assert.equal(restored.latitude, 50.69);
  assert.equal(restored.name, "Mon pré");
  assert.equal(findFavoriteForSite([restored], town).id, site.id);
  assert.deepEqual(addFavoriteLaunchSite([restored], town), [restored]);
  b.save(updateFavoriteLaunchSite([restored], site.id, { ...restored, name: "Pré renommé" }).favorites);
  const renamed = await b.send(site.id);
  a.use();
  const [result] = a.receive(renamed);
  assert.equal(result.name, "Pré renommé");
  assert.equal(result.sourceId, town.id);
  assert.equal(result.latitude, 50.69);
  assert.equal(result.icaoCode, undefined);
});

test("Réassociation explicite puis déplacement sans OACI et sans source obsolète", async t => {
  setup(t);
  const a = device(), b = device();
  a.use();
  const [original] = addFavoriteLaunchSite([], town);
  const reassigned = updateFavoriteLaunchSite([original], original.id, {
    ...airport, sourceName: airport.name, association: { sourceId: airport.id, icaoCode: airport.icaoCode },
  });
  a.save(reassigned.favorites);
  const row = await a.send(original.id);
  b.use();
  const [restored] = b.receive(row);
  assert.equal(restored.icaoCode, "LFQO");
  assert.equal(restored.sourceId, airport.id);
  assert.equal(restored.id, original.id);
  b.save(updateFavoriteLaunchSite([restored], original.id, { ...restored, latitude: 50.7 }).favorites);
  const moved = await b.send(original.id);
  assert.equal(moved.source_id, null);
  assert.equal(moved.icao_code, null);
  a.use();
  const [updated] = a.receive(moved);
  assert.equal(updated.sourceId, undefined);
  assert.equal(updated.icaoCode, undefined);
  assert.equal(updated.latitude, 50.7);
});

test("Anciennes lignes sans source_id, identités historiques et points distincts à moins d’un micron de degré", async t => {
  setup(t);
  const a = device();
  a.use();
  const [site] = addFavoriteLaunchSite([], airport);
  a.save([site]);
  const row = await a.send(site.id);
  delete row.source_id;
  assert.equal(a.receive(row)[0].sourceId, airport.id);
  assert.equal(a.receive({ ...row, source_id: null })[0].sourceId, airport.id);
  assert.equal(a.receive({ ...row, source_id: null, latitude: 50.72 })[0].sourceId, undefined);
  const legacy = { ...row, id: "old", sync_id: null, latitude: row.latitude + 0.0000001 };
  const sites = a.receive(legacy);
  assert.equal(sites.length, 2);
  assert.equal(sites.find(s => s.id === "old").sourceId, undefined);
  assert.equal(sites.find(s => s.id === "old").icaoCode, "LFQO");
  assert.equal(addFavoriteLaunchSite(sites, { ...town, id: "custom", name: site.name, latitude: row.latitude + 0.0000002, longitude: row.longitude }).length, 3);
  assert.throws(() => parseFavoriteLaunchSiteCloudRow({ ...row, source_id: 123 }));
});
