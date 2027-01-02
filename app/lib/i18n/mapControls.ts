import type { Map, Marker } from "maplibre-gl";
import { translator, type Language } from "./messages.ts";

/** Update only existing controls without rebuilding the map or its style. */
export function localiseMapControls(map: Map, language: Language, marker?: Marker | null) {
  const t = translator(language, "phase");
  const container = map.getContainer();
  map.getCanvas().setAttribute("aria-label", t("mapCanvas"));
  marker?.getElement().setAttribute("aria-label", t("mapMarker"));
  for (const [selector, title] of [
    [".maplibregl-ctrl-compass", t("mapNorth")],
    [".maplibregl-ctrl-attrib-button", t("mapAttribution")],
    [".maplibregl-ctrl-attrib-feedback", t("mapFeedback")],
  ]) {
    const control = container.querySelector<HTMLElement>(selector);
    if (!control) continue;
    control.title = title;
    control.setAttribute("aria-label", title);
  }
}
