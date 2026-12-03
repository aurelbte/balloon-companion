import assert from "node:assert/strict";
import test from "node:test";
import { placeAirspacePopup } from "./airspacePopupPlacement.ts";

const rect = (left, top, right, bottom) => ({ left, top, right, bottom });
const intersects = (a, b) => a.left < b.right && a.right > b.left &&
  a.top < b.bottom && a.bottom > b.top;

for (const [label, viewport, obstacles] of [
  ["Prépa, iPhone portrait", rect(12, 47, 382, 810), [
    rect(0, 0, 390, 92), rect(12, 404, 338, 468),
    rect(4, 225, 54, 350), rect(336, 188, 390, 362),
  ]],
  ["Prépa, iPhone paysage avec zones sûres latérales", rect(47, 8, 797, 369), [
    rect(0, 0, 844, 65), rect(12, 254, 432, 322),
    rect(0, 322, 844, 410), rect(775, 75, 844, 270),
  ]],
  ["Vol, iPhone paysage", rect(47, 8, 797, 369), [
    rect(0, 0, 185, 140), rect(770, 0, 844, 215),
    rect(685, 214, 844, 273), rect(0, 274, 844, 390),
  ]],
  ["Vol, tablette", rect(12, 8, 760, 1016), [
    rect(0, 0, 185, 140), rect(696, 608, 768, 824),
    rect(0, 828, 768, 1024),
  ]],
  ["Prépa, ordinateur", rect(12, 8, 1432, 892), [
    rect(0, 0, 1440, 52), rect(12, 542, 432, 606),
    rect(0, 620, 1440, 790), rect(1372, 54, 1440, 385),
  ]],
]) {
  test(label, () => {
    const popup = placeAirspacePopup(viewport, obstacles, 330, 260);
    assert.ok(popup);
    assert.ok(popup.left >= viewport.left && popup.right <= viewport.right);
    assert.ok(popup.top >= viewport.top && popup.bottom <= viewport.bottom);
    assert.ok(popup.right - popup.left >= 160 && popup.right - popup.left <= 330);
    assert.ok(popup.bottom - popup.top >= 88);
    assert.ok(obstacles.every(obstacle => !intersects(popup, obstacle)));
  });
}

test("une fiche ouverte se replace lorsque les actions se déploient", () => {
  const viewport = rect(12, 8, 382, 595);
  const header = rect(0, 0, 390, 50);
  const actions = rect(12, 490, 342, 560);
  const expandedActions = rect(12, 320, 342, 560);
  const initial = placeAirspacePopup(viewport, [header, actions], 330, 260);
  const updated = placeAirspacePopup(viewport, [header, expandedActions], 330, 260);
  assert.ok(initial && updated);
  assert.notDeepEqual(initial, updated);
  assert.ok(!intersects(updated, expandedActions));
});
