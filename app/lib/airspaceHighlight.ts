import type { FilterSpecification, Map as MapLibreMap } from "maplibre-gl";
import { AIRSPACE_MAP_PALETTE } from "./airspaceMapStyle.ts";

const fill = "airspaces-selected-fill";
const outline = "airspaces-selected-outline";

export function bindAirspaceHighlight(
  map: MapLibreMap,
  source: string,
  foreground: string,
  selectedId: string | null,
  visible: boolean,
) {
  const filter: FilterSpecification = ["==", ["get", "airspaceId"], selectedId ?? "__no_selected_airspace__"];
  const visibility = visible ? "visible" : "none";

  function install() {
    if (!map.getSource(source)) return;
    if (!map.getLayer(fill)) {
      map.addLayer({
        id: fill, type: "fill", source, filter, layout: { visibility },
        paint: { "fill-color": AIRSPACE_MAP_PALETTE.SELECTED, "fill-opacity": 0.2 },
      }, map.getLayer(outline) ? outline : map.getLayer(foreground) ? foreground : undefined);
    }
    if (!map.getLayer(outline)) {
      map.addLayer({
        id: outline, type: "line", source, filter, layout: { visibility },
        paint: { "line-color": AIRSPACE_MAP_PALETTE.SELECTED, "line-width": 3.2, "line-opacity": 1 },
      }, map.getLayer(foreground) ? foreground : undefined);
    }
  }

  install();
  for (const id of [fill, outline]) {
    if (!map.getLayer(id)) continue;
    map.setFilter(id, filter);
    map.setLayoutProperty(id, "visibility", visibility);
  }
  map.on("load", install);
  map.on("styledata", install);
  return () => {
    map.off("load", install);
    map.off("styledata", install);
  };
}
