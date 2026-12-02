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
import { DEFAULT_UNIT_PREFERENCES } from '../app/lib/unitPreferences.ts';

const chrome = process.env.CHROME_BIN ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');

function loadComponent(path, mocks = {}) {
  const url = new URL(path, import.meta.url);
  const require = createRequire(url);
  const { outputText } = ts.transpileModule(readFileSync(url, 'utf8'), {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS },
  });
  const exports = {};
  new Function('require', 'exports', outputText)(id => {
    if (Object.hasOwn(mocks, id)) return mocks[id];
    return require(id.startsWith('.') && !id.endsWith('.ts') ? id + '.ts' : id);
  }, exports);
  return exports;
}

const design = loadComponent('../app/design-system/components.tsx');
const {default: FlightControls} = loadComponent('../app/components/flight/FlightControls.tsx', {'../../design-system': design});
const {default: FlightInstruments} = loadComponent('../app/components/flight/FlightInstruments.tsx', {
  '../../contexts/UnitPreferencesContext': {useUnitPreferences: () => DEFAULT_UNIT_PREFERENCES},
});
const {default: CurrentAirspaceBadge} = loadComponent('../app/components/flight/CurrentAirspaceBadge.tsx', {'../../design-system': design});
const {default: AirspaceDetails} = loadComponent('../app/components/flight/AirspaceDetails.tsx', {
  './AirspaceDetails.module.css': {default: Object.fromEntries(['card','close','body','notice','navigation','navigationButton'].map(name => [name,name]))},
});
const render = (component, props) => renderToStaticMarkup(createElement(component, props));
const ignore = () => {};

const compactCss = read('../app/flight/FlightCockpit.module.css').replaceAll(/:global\(([^)]+)\)/g, '$1');
const globalCss = read('../app/globals.css').replace(/^@import.*$/m, '');
const dialogCss = read('../app/components/flight/AirspaceDetails.module.css');
const instruments = render(FlightInstruments, {
  withNavigation: true, highContrast: true, qnhStatus: 'LFQQ · il y a 9 min',
  session: {phase:'CLIMB', altitude:{qnhHpa:1021}, statistics:{metrics:{altitude:718, verticalSpeed:1.4, distanceKm:2.1, groundSpeed:3, heading:237, durationSeconds:900}}},
});
const commands = isTracking => render(FlightControls, {
  isTracking, withNavigation:true, followPosition:true, onRecenterMap:ignore, onFitProjection:ignore,
  onToggleMapOptions:ignore, onToggleLiveSharing:ignore, onStartTracking:ignore, onStopTracking:ignore,
});
const badge = render(CurrentAirspaceBadge, {
  presentation:{tone:'blue', label:'TMA de contrôle · classe D', ariaLabel:'Espace actuel', interactive:true},
  onOpenCurrentAirspace:ignore,
});
const detail = render(AirspaceDetails, {
  currentIndex:0, totalCount:3, cockpitViewport:{current:null}, frequencies:[],
  airspace:{name:'TMA de contrôle', typeLabel:'TMA', icaoClassLabel:'D', country:'FR', lowerLimit:null, upperLimit:null, remarks:'Observation du terrain. '.repeat(36)},
  onPrevious:ignore, onNext:ignore, onClose:ignore,
});
const base = `<!doctype html><meta charset="utf-8"><style>
${globalCss}
* { box-sizing:border-box }
html, body { margin:0; overflow:hidden }
nav { position:fixed; inset:auto 0 0; border-top:1px solid; padding:12px 16px 16px }
nav > div { display:grid; grid-template-columns:repeat(5,1fr); max-width:448px; margin:auto }
nav button { min-height:48px }
.flight-wind-profile { position:fixed; left:0; top:150px; display:flex }
.flight-wind-profile button { min-width:44px; min-height:88px }
.flight-planned-trajectories { position:fixed; bottom:205px; left:12px }
.safe { position:absolute; inset:max(12px,var(--safe-top)) max(12px,var(--safe-right)) max(12px,var(--safe-bottom)) max(12px,var(--safe-left)) }
${dialogCss}
${compactCss}
</style>`;
const page = active => `${base}
<main class="cockpit" style="position:fixed;inset:var(--flight-inset,0);width:var(--flight-width,100%);height:var(--flight-height,100dvh);overflow:hidden">
<div class="safe"></div>
${instruments}${badge}${commands(active)}
<div class="flight-wind-profile"><button>VENTS</button></div><aside class="flight-planned-trajectories"><button class="bc-floating-action">TRACE</button></aside>
<nav><div>${['Cockpit','Prépa','Vol','Carnet','Plus'].map(label => '<button>'+label+'</button>').join('')}</div></nav>
${detail}</main>`;

test('short touch landscape uses the real cockpit controls, with safe areas and a smaller visual viewport', {
  skip: !existsSync(chrome) && 'Set CHROME_BIN for the cockpit browser regression test',
}, () => {
  const dir = mkdtempSync(join(tmpdir(), 'bc-ios-cockpit-'));
  try {
    const fixture = join(dir, 'cockpit.html');
    writeFileSync(fixture, `<!doctype html><meta charset="utf-8"><pre id="result"></pre><script>
      const pages = ${JSON.stringify({active:page(true), idle:page(false)})};
      const flightAirspaceRegion = ${flightAirspaceRegion.toString()};
      const observeFlightAirspaceDialog = ${observeFlightAirspaceDialog.toString()};
      const profiles = [
        [956,440,440,0,0,0,0], [956,440,388,16,62,62,21], [956,440,337,21,62,62,21],
        [956,440,300,18,62,0,21], [852,393,300,10,0,59,21], [568,320,280,8,36,36,21],
        [440,956,896,10,0,0,34], [1440,900,900,0,0,0,0],
      ];
      const inspect = async ([width,height,visible,offset,left,right,bottom], active) => {
        const frame = document.createElement('iframe');
        frame.style.cssText = 'display:block;border:0;width:'+width+'px;height:'+height+'px';
        frame.srcdoc = active ? pages.active : pages.idle;
        await new Promise(resolve => { frame.onload=resolve; document.body.append(frame); });
        const doc=frame.contentDocument, win=frame.contentWindow;
        const el=s=>doc.querySelector(s), box=s=>el(s).getBoundingClientRect();
        const root=el('main'), dialog=el('dialog');
        const set=(name,value)=>root.style.setProperty(name,value+'px');
        set('--flight-visible-height',visible);set('--flight-visible-width',width);set('--flight-visible-top',offset);
        const compact=win.matchMedia('(orientation: landscape) and (max-height: 480px) and (pointer: coarse)').matches;
        if(compact){
          set('--safe-left',Math.max(8,left));set('--safe-right',Math.max(8,right));set('--safe-bottom',Math.max(4,bottom));
        }
        const result={width,height,visible,active,compact,pointer:win.matchMedia('(pointer: coarse)').matches};
        const intersects=(a,b)=>a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top;
        if(compact){
          const viewport=box('main');
          const items=['.flight-altimeter','.flight-cockpit-dock','.flight-control-cluster','.flight-airspace-badge','.flight-wind-profile','.flight-planned-trajectories','nav'];
          result.visualViewport=viewport.height===visible&&viewport.top===offset;
          const overlap=items.flatMap((item,i)=>items.slice(i+1).filter(other=>intersects(box(item),box(other))).map(other=>[item,other]));
          result.noOverlap=overlap.length===0 || JSON.stringify(overlap);
          result.geometry=Object.fromEntries(items.map(item=>[item,box(item).toJSON()]));
          const buttons=[...doc.querySelectorAll('.flight-control-cluster button, nav button, .flight-wind-profile button, .flight-planned-trajectories button')];
          result.allCommands=buttons.length===12&&buttons.every(button=>{
            const r=button.getBoundingClientRect();
            return r.width>=40&&r.height>=40&&r.top>=viewport.top&&r.bottom<=viewport.bottom&&r.left>=left&&r.right<=width-right
              && button.contains(doc.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
          });
          result.allInstruments=[...doc.querySelectorAll('.flight-instrument')].length===5
            && [...doc.querySelectorAll('.flight-instrument, .flight-altimeter')].every(instrument=>{
              const r=instrument.getBoundingClientRect();return r.height>0&&r.top>=viewport.top&&r.bottom<=viewport.bottom;
            });
          const stop=observeFlightAirspaceDialog(dialog,el('.safe'));
          dialog.showModal();
          result.cardClear=items.every(item=>!intersects(box('dialog'),box(item)));
          const body=el('.body');
          result.cardSpace=body.clientHeight>=34&&body.scrollHeight>body.clientHeight;
          body.scrollTop=body.scrollHeight;
          result.cardCommands=[...dialog.querySelectorAll('button')].every(button=>{
            const r=button.getBoundingClientRect();return button.contains(doc.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
          });
          dialog.close();stop();
        }else{
          result.original=box('main').top===0&&box('main').height===height
            && win.getComputedStyle(el('.flight-control-cluster')).flexDirection==='column'
            && box('.flight-cockpit-dock').height>=112;
        }
        frame.remove();
        return result;
      };
      Promise.all(profiles.flatMap(profile=>[true,false].map(active=>inspect(profile,active))))
        .then(results=>{document.querySelector('#result').textContent=JSON.stringify(results);});
    </script>`);
    const args = ['--headless=new','--no-first-run','--no-default-browser-check','--dump-dom','--virtual-time-budget=3000'];
    for (const touch of [true,false]) {
      const flags = touch ? ['--blink-settings=primaryPointerType=2,availablePointerTypes=2'] : [];
      const dom=execFileSync(chrome,[...args,...flags,'--user-data-dir='+join(dir,touch?'touch':'desktop'),pathToFileURL(fixture).href],{
        encoding:'utf8',timeout:30000,stdio:['ignore','pipe','ignore'],
      });
      const results=JSON.parse(dom.match(/<pre id="result">([^<]+)<\/pre>/)?.[1]??'null');
      assert.equal(results?.length,16);
      for(const {width,height,visible,active,compact,pointer,geometry,...checks} of results){
        assert.equal(pointer,touch);
        assert.equal(compact,touch&&width>height&&height<=480);
        for(const [check,passed] of Object.entries(checks)) assert.equal(passed,true, `${width}×${height}, visible ${visible}, ${active?'en vol':'au sol'}: ${check} ${JSON.stringify(geometry)}`);
      }
    }
  } finally {
    rmSync(dir,{recursive:true,force:true});
  }
});
