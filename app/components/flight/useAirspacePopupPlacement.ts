import { useLayoutEffect, useRef } from "react";
import { placeAirspacePopup } from "../../lib/airspacePopupPlacement";

const obstacleSelector = "[data-airspace-popup-obstacle], .maplibregl-ctrl";
const gap = 8;

export function useAirspacePopupPlacement() {
  const viewportRef = useRef<HTMLDivElement>(null);
  const popupRef = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    const viewport = viewportRef.current!;
    const popup = popupRef.current!;
    const root = viewport.parentElement!;
    const map = root.querySelector("[data-airspace-popup-map]");
    const visualViewport = window.visualViewport;
    let frame = 0;
    let observed = new Set<Element>();

    const resizeObserver = new ResizeObserver(schedule);
    resizeObserver.observe(viewport);
    resizeObserver.observe(root);
    if (map) resizeObserver.observe(map);

    function update() {
      frame = 0;
      const frameBounds = viewport.getBoundingClientRect();
      const visualLeft = visualViewport?.offsetLeft ?? 0;
      const visualTop = visualViewport?.offsetTop ?? 0;
      const bounds = {
        left: Math.max(frameBounds.left, visualLeft + gap),
        top: Math.max(frameBounds.top, visualTop + gap),
        right: Math.min(frameBounds.right, visualLeft + (visualViewport?.width ?? window.innerWidth) - gap),
        bottom: Math.min(frameBounds.bottom, visualTop + (visualViewport?.height ?? window.innerHeight) - gap),
      };

      const elements = new Set(root.querySelectorAll(obstacleSelector));
      for (const element of observed) {
        if (!elements.has(element)) resizeObserver.unobserve(element);
      }
      const obstacles = [];
      for (const element of elements) {
        if (!observed.has(element)) resizeObserver.observe(element);
        const rect = element.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0 && getComputedStyle(element).visibility === "visible") {
          obstacles.push({
            left: rect.left - gap,
            right: rect.right + gap,
            top: rect.top - gap,
            bottom: rect.bottom + gap,
          });
        }
      }
      observed = elements;

      const mapBounds = map?.getBoundingClientRect();
      const withinMap = mapBounds && placeAirspacePopup({
        ...bounds,
        top: Math.max(bounds.top, mapBounds.top + gap),
        bottom: Math.min(bounds.bottom, mapBounds.bottom - gap),
      }, obstacles, 330, 260);
      const placement = withinMap && withinMap.right - withinMap.left >= 160 &&
        withinMap.bottom - withinMap.top >= 88
        ? withinMap
        : placeAirspacePopup(bounds, obstacles, 330, 260);
      if (!placement) {
        popup.style.visibility = "hidden";
        return;
      }
      popup.style.left = `${placement.left - frameBounds.left}px`;
      popup.style.bottom = `${frameBounds.bottom - placement.bottom}px`;
      popup.style.width = `${placement.right - placement.left}px`;
      popup.style.maxHeight = `min(430px, ${placement.bottom - placement.top}px)`;
      popup.style.visibility = "visible";
    }

    function schedule() {
      if (!frame) frame = requestAnimationFrame(update);
    }

    const mutationObserver = new MutationObserver((mutations) => {
      if (mutations.some(({ target, type }) => !viewport.contains(target) &&
        (type === "childList" || (target instanceof Element && target.matches(obstacleSelector))))) {
        schedule();
      }
    });
    mutationObserver.observe(root, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["class", "style", "hidden"],
    });
    window.addEventListener("resize", schedule);
    function onScroll(event: Event) {
      if (!(event.target instanceof Node && viewport.contains(event.target))) schedule();
    }

    window.addEventListener("scroll", onScroll, true);
    visualViewport?.addEventListener("resize", schedule);
    visualViewport?.addEventListener("scroll", schedule);
    update();

    return () => {
      cancelAnimationFrame(frame);
      mutationObserver.disconnect();
      resizeObserver.disconnect();
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", onScroll, true);
      visualViewport?.removeEventListener("resize", schedule);
      visualViewport?.removeEventListener("scroll", schedule);
    };
  }, []);

  return { viewportRef, popupRef };
}
