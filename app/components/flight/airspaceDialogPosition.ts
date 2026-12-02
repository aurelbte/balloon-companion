type Rectangle = Pick<DOMRectReadOnly, "left" | "top" | "right" | "bottom">;

export function flightAirspaceRegion(
  viewport: Rectangle,
  altitude: Rectangle,
  dock: Rectangle,
  navigation: Rectangle,
  overlays: Rectangle[] = [],
) {
  const gap = 8;
  const bottom = Math.min(viewport.bottom, dock.top - gap, navigation.top - gap);
  const area = { ...viewport, bottom };
  // Split around the measured controls, then pick the region that can show most of the card.
  const regions = [altitude, ...overlays].reduce((regions, obstacle) => {
    if (obstacle.left >= obstacle.right || obstacle.top >= obstacle.bottom) return regions;
    const left = obstacle.left - gap, right = obstacle.right + gap;
    const top = obstacle.top - gap, bottom = obstacle.bottom + gap;
    return regions.flatMap((region) => {
      if (left >= region.right || right <= region.left || top >= region.bottom || bottom <= region.top) return [region];
      return [
        { ...region, top: bottom },
        { ...region, left: right },
        { ...region, right: left },
        { ...region, bottom: top },
      ].filter(rect => rect.right > rect.left && rect.bottom > rect.top);
    });
  }, [area]);
  const score = (rect: Rectangle) => {
    const width = Math.min(rect.right - rect.left, 330);
    const height = Math.min(rect.bottom - rect.top, 580);
    return width * height * (width >= 160 && height >= 56 ? 1 : .01);
  };
  return regions.reduce((best, current) => !best || score(current) > score(best) ? current : best, undefined as Rectangle | undefined);
}

export function observeFlightAirspaceDialog(dialog: HTMLDialogElement, viewport: HTMLElement) {
  const cockpit = viewport.parentElement;
  const altitude = cockpit?.querySelector(".flight-altimeter");
  const dock = cockpit?.querySelector(".flight-cockpit-dock");
  const navigation = cockpit?.querySelector(":scope > nav");
  if (!altitude || !dock || !navigation) return;
  const win = viewport.ownerDocument.defaultView!;
  const overlays = [...cockpit!.querySelectorAll(".flight-control-cluster, .flight-airspace-badge, .flight-wind-profile, .flight-planned-trajectories")];
  const visual = win.visualViewport;
  const update = () => {
    const safe = viewport.getBoundingClientRect();
    const available = visual ? {
      left: Math.max(safe.left, visual.offsetLeft + 12),
      right: Math.min(safe.right, visual.offsetLeft + visual.width - 12),
      top: Math.max(safe.top, visual.offsetTop + 12),
      bottom: Math.min(safe.bottom, visual.offsetTop + visual.height - 12),
    } : { left: safe.left, right: safe.right, top: safe.top, bottom: safe.bottom };
    const compact = win.getComputedStyle(cockpit!).getPropertyValue("--control-bottom").trim() !== "";
    const rect = flightAirspaceRegion(available, altitude.getBoundingClientRect(), dock.getBoundingClientRect(), navigation.getBoundingClientRect(),
      compact ? overlays.map(element => element.getBoundingClientRect()) : []);
    if (!rect) return;
    const height = rect.bottom - rect.top;
    dialog.style.setProperty("--flight-card-x", `${(rect.left + rect.right) / 2}px`);
    dialog.style.setProperty("--flight-card-y", `${(rect.top + rect.bottom) / 2}px`);
    dialog.style.setProperty("--flight-card-width", `${Math.max(0, rect.right - rect.left)}px`);
    dialog.style.setProperty("--flight-card-height", `${Math.max(0, height)}px`);
    dialog.toggleAttribute("data-compact", height < 150);
    dialog.toggleAttribute("data-tight", compact && height < 86);
  };

  const observer = new ResizeObserver(update);
  for (const element of [viewport, altitude, dock, navigation, ...overlays]) observer.observe(element);
  win.addEventListener("resize", update);
  visual?.addEventListener("resize", update);
  visual?.addEventListener("scroll", update);
  update();
  return () => {
    observer.disconnect();
    win.removeEventListener("resize", update);
    visual?.removeEventListener("resize", update);
    visual?.removeEventListener("scroll", update);
  };
}
