export type PopupBounds = {
  left: number;
  top: number;
  right: number;
  bottom: number;
};

const width = (rect: PopupBounds) => rect.right - rect.left;
const height = (rect: PopupBounds) => rect.bottom - rect.top;

export function placeAirspacePopup(
  viewport: PopupBounds,
  obstacles: PopupBounds[],
  preferredWidth: number,
  preferredHeight: number,
): PopupBounds | null {
  if (width(viewport) <= 0 || height(viewport) <= 0) return null;
  let available = [viewport];

  for (const obstacle of obstacles) {
    available = available.flatMap((rect) => {
      if (obstacle.left >= rect.right || obstacle.right <= rect.left ||
          obstacle.top >= rect.bottom || obstacle.bottom <= rect.top) {
        return [rect];
      }

      return [
        { ...rect, right: obstacle.left },
        { ...rect, left: obstacle.right },
        { ...rect, bottom: obstacle.top },
        { ...rect, top: obstacle.bottom },
      ].filter((space) => width(space) > 0 && height(space) > 0);
    });

    // Keep maximal rectangles so intersecting controls do not multiply candidates.
    available = available.filter((rect, index) => !available.some((other, otherIndex) =>
      index !== otherIndex && other.left <= rect.left && other.top <= rect.top &&
      other.right >= rect.right && other.bottom >= rect.bottom &&
      (otherIndex < index || width(other) > width(rect) || height(other) > height(rect)),
    ));
  }

  const score = (rect: PopupBounds) =>
    Math.min(width(rect), preferredWidth) * Math.min(height(rect), preferredHeight);
  available = available.filter((rect) => width(rect) >= 66 && height(rect) >= 66);
  const candidates = available.filter((rect) => width(rect) >= 160 && height(rect) >= 88);
  const best = (candidates.length ? candidates : available)
    .sort((a, b) => score(b) - score(a) || a.left - b.left || b.bottom - a.bottom)[0];
  if (!best) return null;

  return { ...best, right: Math.min(best.right, best.left + preferredWidth) };
}
