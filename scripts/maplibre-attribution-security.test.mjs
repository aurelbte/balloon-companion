import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const chrome = process.env.CHROME_BIN ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

test('installed MapLibre attribution control removes consecutive handlers and unsafe URLs while retaining legal links', {
  skip: !existsSync(chrome) && 'Set CHROME_BIN to run this real-browser security regression test',
}, () => {
  const directory = mkdtempSync(join(tmpdir(), 'bc-maplibre-security-'));
  try {
    const bundle = pathToFileURL(fileURLToPath(new URL('../node_modules/maplibre-gl/dist/maplibre-gl.js', import.meta.url))).href;
    const fixture = join(directory, 'attribution.html');
    writeFileSync(fixture, `<!doctype html><meta charset="utf-8"><body><script src="${bundle}"></script><script>
      window.executed = 0;
      const control = new maplibregl.AttributionControl({ compact: false, customAttribution: [
        '<details open onload="window.executed++" ontoggle="window.executed++">attack</details>',
        '<img alt="probe" src="about:invalid" onload="window.executed++" onerror="window.executed++">',
        '<a href="java&#x09;script:window.executed++" onclick="window.executed++">unsafe</a>',
        '<iframe srcdoc="attack"></iframe><svg onload="window.executed++"></svg>',
        '<a href="https://www.openaip.net/" target="_blank">OpenAIP</a>',
      ] });
      const map = { style: { tileManagers: { local: { used: true, getSource: () => ({
        attribution: '<a href="https://www.openstreetmap.org/copyright">OSM</a>'
      }) } } }, _getUIString: key => key, on() {}, off() {}, getCanvasContainer: () => ({ offsetWidth: 800 }) };
      const container = control.onAdd(map);
      document.body.append(container);
      setTimeout(() => {
        const attrs = [...container.querySelectorAll('*')].flatMap(el => [...el.attributes].map(a => [a.name, a.value]));
        const result = {
          executed: window.executed,
          dangerousAttributes: attrs.filter(([name, value]) => /^on/i.test(name) || name === 'srcdoc' ||
            (['href','src'].includes(name) && /^\\s*(javascript|data):/i.test(value.replace(/[\\t\\r\\n]/g, '')))),
          forbiddenElements: container.querySelectorAll('iframe,svg,script,details').length,
          legalLinks: [...container.querySelectorAll('a[href]')].map(a => a.href),
        };
        const output = document.createElement('pre'); output.id = 'result'; output.textContent = JSON.stringify(result); document.body.append(output);
      }, 100);
    </script>`);
    const dom = execFileSync(chrome, ['--headless=new', '--no-first-run', '--no-default-browser-check',
      `--user-data-dir=${join(directory, 'profile')}`, '--dump-dom', '--virtual-time-budget=1000', pathToFileURL(fixture).href],
    { encoding: 'utf8', timeout: 30000, stdio: ['ignore', 'pipe', 'ignore'] });
    const result = JSON.parse(dom.match(/<pre id="result">([^<]+)<\/pre>/)?.[1] ?? 'null');
    assert.ok(result, 'browser must execute the installed distribution, not a mock sanitizer');
    assert.equal(result.executed, 0);
    assert.deepEqual(result.dangerousAttributes, []);
    assert.equal(result.forbiddenElements, 0);
    assert.ok(result.legalLinks.includes('https://www.openaip.net/'));
    assert.ok(result.legalLinks.includes('https://www.openstreetmap.org/copyright'));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
