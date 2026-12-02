type Rectangle = Pick<DOMRectReadOnly, "left" | "top" | "right" | "bottom">;

export function flightAirspaceRegion(viewport: Rectangle, altitude: Rectangle, dock: Rectangle, navigation: Rectangle) {
  const gap = 8;
  const bottom = Math.min(viewport.bottom, dock.top - gap, navigation.top - gap);
  const area = { ...viewport, bottom };
  const overlaps = altitude.left - gap < area.right && altitude.right + gap > area.left
    && altitude.top - gap < area.bottom && altitude.bottom + gap > area.top;
  if (!overlaps) return area;

  // Prefer the region that can show the most of the card at its normal width.
  const candidates = [
    { ...area, top: Math.max(area.top, altitude.bottom + gap) },
    { ...area, left: Math.max(area.left, altitude.right + gap) },
    { ...area, right: Math.min(area.right, altitude.left - gap) },
    { ...area, bottom: Math.min(area.bottom, altitude.top - gap) },
  ];
  const score = (rect: Rectangle) => {
    const width = rect.right - rect.left;
    const height = rect.bottom - rect.top;
    return width >= 160 && height >= 56 ? Math.min(width, 330) * Math.min(height, 580) : 0;
  };
  return candidates.reduce((best, current) => score(current) > score(best) ? current : best);
}

export function observeFlightAirspaceDialog(dialog: HTMLDialogElement, viewport: HTMLElement) {
  const cockpit = viewport.parentElement;
  const altitude = cockpit?.querySelector(".flight-altimeter");
  const dock = cockpit?.querySelector(".flight-cockpit-dock");
  const navigation = cockpit?.querySelector(":scope > nav");
  if (!altitude || !dock || !navigation) return;
  const win = viewport.ownerDocument.defaultView!;
  const visual = win.visualViewport;
  const update = () => {
    const safe = viewport.getBoundingClientRect();
    const available = visual ? {
      left: Math.max(safe.left, visual.offsetLeft + 12),
      right: Math.min(safe.right, visual.offsetLeft + visual.width - 12),
      top: Math.max(safe.top, visual.offsetTop + 12),
      bottom: Math.min(safe.bottom, visual.offsetTop + visual.height - 12),
    } : { left: safe.left, right: safe.right, top: safe.top, bottom: safe.bottom };
    const rect = flightAirspaceRegion(available, altitude.getBoundingClientRect(), dock.getBoundingClientRect(), navigation.getBoundingClientRect());
    const height = rect.bottom - rect.top;
    dialog.style.setProperty("--flight-card-x", `${(rect.left + rect.right) / 2}px`);
    dialog.style.setProperty("--flight-card-y", `${(rect.top + rect.bottom) / 2}px`);
    dialog.style.setProperty("--flight-card-width", `${Math.max(0, rect.right - rect.left)}px`);
    dialog.style.setProperty("--flight-card-height", `${Math.max(0, height)}px`);
    dialog.toggleAttribute("data-compact", height < 150);
  };

  const observer = new ResizeObserver(update);
  for (const element of [viewport, altitude, dock, navigation]) observer.observe(element);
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
