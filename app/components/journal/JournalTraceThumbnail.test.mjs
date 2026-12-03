import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const source = readFileSync(new URL("./JournalTraceThumbnail.tsx", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
});

function mountThumbnail(flight) {
  const calls = [];
  let visible = false;
  let points = flight.points;
  let callback;
  let observed;
  let effect;
  const svg = {};
  const react = {
    useRef: () => ({ current: svg }),
    useState: () => [visible, (value) => { visible = value; }],
    useEffect: (run) => { effect = run; },
  };
  const jsx = (type, props) => ({ type, props });
  const mocks = {
    react,
    "react/jsx-runtime": { jsx, jsxs: jsx },
    "../../hooks/useRecordedFlightJournalPoints": {
      useRecordedFlightJournalPointsState: (entry, allowDownload) => {
        calls.push([entry.id, allowDownload]);
        return { points };
      },
    },
  };
  const exports = {};
  const Observer = class {
    constructor(run) { callback = run; }
    observe(element) { observed = element; }
    disconnect() { observed = undefined; }
  };
  new Function("require", "exports", "IntersectionObserver", outputText)(
    (id) => mocks[id], exports, Observer,
  );
  return {
    calls,
    render: () => exports.default({ flight, label: "Trace GPS" }).props.children[1].props.d,
    setup: () => effect(),
    intersect: (isIntersecting) => callback([{ isIntersecting }]),
    isObserving: () => observed === svg,
    setPoints: (value) => { points = value; },
  };
}

const points = [{ latitude: 50, longitude: 3 }, { latitude: 50.1, longitude: 3.1 }];

test("une miniature GPS sans points autorise la lecture Cloud seulement quand elle devient visible", () => {
  const thumbnail = mountThumbnail({ id: "recent", origin: "REAL_GPS", points: [] });
  assert.equal(thumbnail.render(), "");
  const cleanup = thumbnail.setup();
  assert.ok(thumbnail.isObserving());
  thumbnail.intersect(false);
  assert.equal(thumbnail.render(), "");
  assert.deepEqual(thumbnail.calls, [["recent", false], ["recent", false]]);

  thumbnail.intersect(true);
  assert.equal(thumbnail.isObserving(), true);
  assert.equal(thumbnail.render(), "");
  assert.deepEqual(thumbnail.calls.at(-1), ["recent", true]);
  thumbnail.setPoints(points);
  assert.match(thumbnail.render(), /^M[\d.]+ [\d.]+ L[\d.]+ [\d.]+$/);
  thumbnail.intersect(false);
  thumbnail.render();
  assert.deepEqual(thumbnail.calls.at(-1), ["recent", false]);
  cleanup();
  assert.equal(thumbnail.isObserving(), false);
});

test("une ancienne miniature avec points s'affiche sans observation ni lecture Cloud", () => {
  const thumbnail = mountThumbnail({ id: "ancien", origin: "REAL_GPS", points });
  assert.match(thumbnail.render(), /^M.+ L/);
  assert.equal(thumbnail.setup(), undefined);
  assert.deepEqual(thumbnail.calls, [["ancien", false]]);
});

test("la carte d'un vol manuel sans trace ne déclenche aucun téléchargement", () => {
  const thumbnail = mountThumbnail({ id: "manuel", origin: "MANUAL", points: [] });
  assert.equal(thumbnail.render(), "");
  assert.equal(thumbnail.setup(), undefined);
  assert.deepEqual(thumbnail.calls, [["manuel", false]]);
});

test("200 cartes : seules les six qui entrent dans le viewport demandent une trace", () => {
  const thumbnails = Array.from({ length: 200 }, (_, id) =>
    mountThumbnail({ id, origin: "REAL_GPS", points: [] }));
  for (const thumbnail of thumbnails) {
    thumbnail.render();
    thumbnail.setup();
  }
  for (const id of [0, 1, 2, 3, 4, 5]) {
    thumbnails[id].intersect(true);
    thumbnails[id].render();
  }
  const eligible = () => thumbnails.flatMap(thumbnail => thumbnail.calls.slice(-1))
    .filter(([, allowDownload]) => allowDownload).map(([id]) => id);
  assert.deepEqual(eligible(), [0, 1, 2, 3, 4, 5]);
  thumbnails[0].intersect(false);
  thumbnails[0].render();
  thumbnails[199].intersect(true);
  thumbnails[199].render();
  assert.deepEqual(eligible(), [1, 2, 3, 4, 5, 199]);
});
