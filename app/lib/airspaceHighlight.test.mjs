import assert from "node:assert/strict";
import test from "node:test";
import { bindAirspaceHighlight } from "./airspaceHighlight.ts";
import { adjacentAirspaceIndex } from "./airspaceSelectionNavigation.ts";

function mockMap(source, foreground) {
  const layers = new Map([[foreground, {}]]);
  const events = new Map();
  return {
    layers, events,
    getSource: id => id === source,
    getLayer: id => layers.get(id),
    addLayer(layer, before) {
      assert.equal(layer.source, source);
      assert.equal(before, foreground);
      assert.ok(!layers.has(layer.id));
      layers.set(layer.id, layer);
    },
    setFilter(id, filter) { layers.get(id).filter = filter; },
    setLayoutProperty(id, key, value) { layers.get(id).layout[key] = value; },
    on(event, fn) { events.set(event, fn); },
    off(event, fn) { assert.equal(events.get(event), fn); events.delete(event); },
  };
}

for (const [source, foreground] of [
  ["analysis-airspaces", "analysis-trajectory-halo"],
  ["airspaces-source", "osm-power-lines-casing-layer"],
]) {
  test(source + " : sélection, navigation, masquage et restauration du style", () => {
    const map = mockMap(source, foreground);
    let unbind;
    function select(id, visible = true) {
      unbind?.();
      unbind = bindAirspaceHighlight(map, source, foreground, id, visible);
      assert.equal(map.layers.size, 3);
      for (const [key, layer] of map.layers) {
        if (key === foreground) continue;
        assert.deepEqual(layer.filter, ["==", ["get", "airspaceId"], id ?? "__no_selected_airspace__"]);
        assert.equal(layer.layout.visibility, visible ? "visible" : "none");
      }
    }
    const ids = ["A", "B"];
    select(ids[0]);
    assert.deepEqual(map.layers.get("airspaces-selected-fill").paint, { "fill-color": "#eda75f", "fill-opacity": 0.2 });
    assert.deepEqual(map.layers.get("airspaces-selected-outline").paint, { "line-color": "#eda75f", "line-width": 3.2, "line-opacity": 1 });
    select(ids[adjacentAirspaceIndex(0, 2, 1)]);
    map.layers.delete("airspaces-selected-fill");
    map.layers.delete("airspaces-selected-outline");
    map.events.get("styledata")();
    map.events.get("styledata")();
    assert.equal(map.layers.get("airspaces-selected-outline").filter[2], "B");
    select(null);
    select(null, false);
    unbind();
    assert.equal(map.events.size, 0);
  });
}
