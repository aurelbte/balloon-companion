import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { flightAirspaceRegion, observeFlightAirspaceDialog } from '../app/components/flight/airspaceDialogPosition.ts';
import { FLIGHT_BOTTOM_LAYOUT } from '../app/lib/flightMapPresentation.ts';

const component = new URL('../app/components/flight/AirspaceDetails.tsx', import.meta.url);
const css = readFileSync(new URL('./AirspaceDetails.module.css', component), 'utf8');
const chrome = process.env.CHROME_BIN ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

test('analysis and flight both render the shared airspace dialog with navigation and closing', () => {
  for (const route of ['map', 'flight']) {
    const page = readFileSync(new URL(`../app/${route}/page.tsx`, import.meta.url), 'utf8');
    assert.match(page, /<AirspaceDetails[\s\S]*onPrevious=\{selectPrevious\}[\s\S]*onNext=\{selectNext\}[\s\S]*onClose=\{closeSelection\}/);
    if (route === 'flight') assert.match(page, /cockpitViewport=\{airspaceViewportRef\}/);
    else assert.doesNotMatch(page, /cockpitViewport=/);
  }
  const source = readFileSync(component, 'utf8');
  assert.match(source, /dialog\.showModal\(\)/);
  assert.match(source, /onCancel=\{\(event\) => \{\s*event\.preventDefault\(\);\s*onClose\(\);/);
});

function card(cockpitMode = false) {
  const require = createRequire(component);
  const compiled = ts.transpileModule(readFileSync(component, 'utf8'), {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const exports = {};
  new Function('require', 'exports', compiled)(id => {
    if (id.endsWith('.module.css')) return { default: {
      card: 'card', body: 'body', close: 'close', navigation: 'navigation', navigationButton: 'navigationButton', notice: 'notice',
    } };
    return require(id.startsWith('../../lib/') || id === './airspaceDialogPosition' ? id + '.ts' : id);
  }, exports);
  return renderToStaticMarkup(createElement(exports.default, {
    currentIndex: 0, totalCount: 3,
    cockpitViewport: cockpitMode ? { current: null } : undefined,
    airspace: {
      name: 'TMA de contrôle', typeLabel: 'TMA', icaoClassLabel: 'D', country: 'FR',
      lowerLimit: null, upperLimit: null, remarks: 'Consulter les publications officielles. '.repeat(30),
    },
    frequencies: [{ name: 'Approche', value: '120.100', isOperational: true }],
    onPrevious() {}, onNext() {}, onClose() {},
  }));
}

test('dialog centers within safe margins and clears flight instruments at every size', {
  skip: !existsSync(chrome) && 'Set CHROME_BIN to run the browser layout check',
}, () => {
  const dir = mkdtempSync(join(tmpdir(), 'bc-airspace-layout-'));
  try {
    const fixture = join(dir, 'geometry.html');
    const page = `<!doctype html><meta charset="utf-8"><style>
      * { box-sizing: border-box }
      :root { --bc-space-3: 12px; --bc-space-2: 8px; font: 16px system-ui }
      body { margin: 0 }
      .controls { position: fixed; inset: auto 16px 16px; height: 56px; z-index: 9999 }
      .overlay { position: fixed; inset: 30% 10%; z-index: 9999 }
      .safe { position: fixed; inset: var(--top,12px) var(--right,12px) var(--bottom,12px) var(--left,12px) }
      .flight-altimeter { position: fixed; inset: 16px auto auto 16px; width: 168px; height: 150px }
      .flight-cockpit-dock { position: fixed; left: 8px; right: 8px; bottom: ${16 + FLIGHT_BOTTOM_LAYOUT.instrumentsBottomOffset}px; height: ${FLIGHT_BOTTOM_LAYOUT.instrumentsHeight}px; display: grid; grid-template-columns: .86fr 1.32fr 1fr .82fr 1.08fr }
      .vario { grid-column: 2; height: 88px }
      nav { position: fixed; inset: auto 0 0; height: ${12 + 48 + 16}px }
      ${css}
    </style>`;
    const preparation = page + `<button class="controls">Commandes de la carte</button><button class="overlay">Panneau de la carte</button>${card()}`;
    const flight = page + `<main><div class="safe"></div><section class="flight-altimeter">ALT GPS 718 m</section><section class="flight-cockpit-dock">Instruments<div class="vario">VARIO +1,4 m/s</div></section><nav>Prépa · Vol · Carnet</nav>${card(true)}</main>`;
    writeFileSync(fixture, `<!doctype html><meta charset="utf-8"><pre id="result"></pre><script>
      const views = ${JSON.stringify({ preparation, flight })};
      const flightAirspaceRegion = ${flightAirspaceRegion.toString()};
      const observeFlightAirspaceDialog = ${observeFlightAirspaceDialog.toString()};
      const viewports = [[1440,900],[1024,768],[768,1024],[844,390],[667,375],[568,320],[390,844],[320,568]];
      const inspect = async ([width, height], route) => {
        const iframe = document.createElement('iframe');
        iframe.style.cssText = 'display:block;border:0;width:'+width+'px;height:'+height+'px';
        iframe.srcdoc = views[route];
        await new Promise(resolve => { iframe.onload = resolve; document.body.append(iframe); });
        const doc = iframe.contentDocument, win = iframe.contentWindow;
        const el = selector => doc.querySelector(selector);
        const box = selector => el(selector).getBoundingClientRect();
        const dialog = el('.card'), body = el('.body');
        const cockpit = route === 'flight';
        const safe = { left: width<900 && width>height ? 44 : 12, right: 12, top: 12, bottom: height>width ? 34 : 12 };
        for (const [edge,value] of Object.entries(safe)) dialog.style.setProperty('--margin-'+edge,value+'px');
        let stop;
        if (cockpit) {
          const viewport = el('.safe');
          for (const [edge,value] of Object.entries(safe)) viewport.style.setProperty('--'+edge,value+'px');
          stop = observeFlightAirspaceDialog(dialog, viewport);
        }
        dialog.showModal();
        const card = box('.card');
        const hit = selector => {
          const r = box(selector);
          return el(selector).contains(doc.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
        };
        const actions = ['.close','.navigation button:first-child','.navigation button:last-child'];
        const instruments = ['.flight-altimeter','.vario','.flight-cockpit-dock','nav'];
        const intersects = (a,b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
        const result = {
          width,height,route,
          centered: cockpit
            ? ['x','y'].every(axis => {
              const center = axis==='x' ? card.x+card.width/2 : card.y+card.height/2;
              return Math.abs(center-parseFloat(dialog.style.getPropertyValue('--flight-card-'+axis)))<=1;
            })
            : Math.abs(2*card.x+card.width-width-safe.left+safe.right)<=1
              && Math.abs(2*card.y+card.height-height-safe.top+safe.bottom)<=1,
          noOverlap: !cockpit || instruments.every(selector => !intersects(card,box(selector))),
          clearBackdrop: !cockpit || win.getComputedStyle(dialog,'::backdrop').backgroundColor === 'rgba(0, 0, 0, 0)',
          bounded: card.top>=safe.top && card.bottom<=height-safe.bottom && card.left>=safe.left && card.right<=width-safe.right,
          actions: actions.every(hit),
          modal: dialog.matches(':modal') && (cockpit || (!hit('.controls') && !hit('.overlay'))),
          internalScroll: win.getComputedStyle(body).overflowY==='auto' && body.clientHeight>0 && body.scrollHeight>body.clientHeight,
        };
        body.scrollTop = body.scrollHeight;
        result.actionsAfterScroll = body.scrollTop>0 && actions.every(hit);
        if (cockpit) {
          const before = dialog.style.getPropertyValue('--flight-card-height');
          await new Promise(resolve => {
            const observer = new MutationObserver(() => {
              if (before === dialog.style.getPropertyValue('--flight-card-height')) return;
              observer.disconnect();
              resolve();
            });
            observer.observe(dialog, { attributes: true, attributeFilter: ['style'] });
            el('.flight-cockpit-dock').style.height='128px';
          });
          result.resized = before !== dialog.style.getPropertyValue('--flight-card-height')
            && instruments.every(selector => !intersects(box('.card'),box(selector))) && actions.every(hit);
        }
        dialog.close();
        stop?.();
        result.controlsRestored = cockpit || (hit('.controls') && hit('.overlay'));
        iframe.remove();
        return result;
      };
      Promise.all(viewports.flatMap(size => ['preparation', 'flight'].map(route => inspect(size,route))))
        .then(results => { document.querySelector('#result').textContent=JSON.stringify(results); });
    </script>`);
    const dom = execFileSync(chrome, ['--headless=new', '--no-first-run', '--no-default-browser-check',
      `--user-data-dir=${join(dir, 'profile')}`, '--dump-dom', '--virtual-time-budget=3000', pathToFileURL(fixture).href],
    { encoding: 'utf8', timeout: 30000, stdio: ['ignore', 'pipe', 'ignore'] });
    const results = JSON.parse(dom.match(/<pre id="result">([^<]+)<\/pre>/)?.[1] ?? 'null');
    assert.equal(results?.length, 16, 'the browser must report all eight sizes on both layouts');
    for (const {width,height,route,...checks} of results) {
      for (const [check, passed] of Object.entries(checks)) assert.ok(passed, `${route} ${width}×${height}: ${check}`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
