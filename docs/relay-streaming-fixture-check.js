// Run only after signing into the dedicated protected fixture Preview.
(async () => {
  if (!location.hostname.endsWith('.vercel.app') || document.title !== 'OpenAIP relay fixtures') throw Error('Open the protected fixture Preview');
  const version = 'be2848a53d9775b755dfdf05766afb44a884e7777866708f27abda266a0cca24';
  const sha10 = '32501c950b8c0efd251f16125fbb29952dadd76af3dcdb4d04edeab9e47bb772';
  const sha20 = '2f12b6cb3c56bac53a8e36cf48cbe70e05cd2197e71955292967627519ae2714';
  const url = (country, expected) => `/api/airspace-r2/airspaces-europe/versions/${version}/${country}.detail.${expected}.geojson.gz`;
  const sha = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('');
  async function complete(mib, expected, cache) {
    const start = performance.now();
    const response = await fetch(url('RU', expected), {credentials:'same-origin', redirect:'error', cache});
    if (!response.ok) throw Error(`HTTP ${response.status}`);
    const data = new Uint8Array(mib*1024*1024);
    const reader = response.body.getReader(); let offset = 0, first;
    for (;;) {
      const part = await reader.read(); if(part.done) break;
      first ??= performance.now()-start;
      data.set(part.value,offset); offset += part.value.byteLength;
    }
    const total = performance.now()-start;
    if (offset!==data.byteLength || await sha(data)!==expected) throw Error(`${mib} Mio: integrity`);
    const policy=response.headers.get('cache-control')??'';
    if(!policy.includes('immutable')||!policy.includes('max-age=31536000')||!response.headers.get('etag')) throw Error('cache or ETag');
    console.log({mib, cache, bytes:offset, firstMs:Math.round(first), totalMs:Math.round(total), encoding:response.headers.get('content-encoding'), length:response.headers.get('content-length'), etag:response.headers.get('etag'), vercelCache:response.headers.get('x-vercel-cache'), age:response.headers.get('age'), policy});
    if(cache==='no-store' && total-first<500) throw Error('No measurable progressive delivery from deliberately paced fixture');
  }
  for(const [mib,expected] of [[10,sha10],[20,sha20]]) {
    await complete(mib,expected,'no-store');
    await complete(mib,expected,'default');
    const first=await fetch(url('RU',expected),{credentials:'same-origin',redirect:'error',cache:'default'});
    const etag=first.headers.get('etag');await first.body.cancel();
    const conditional=await fetch(url('RU',expected),{credentials:'same-origin',redirect:'error',cache:'no-store',headers:{'If-None-Match':etag}});
    const conditionalTag=conditional.headers.get('etag');
    if(!etag||!conditionalTag||etag.replace(/^W\//,'')!==conditionalTag.replace(/^W\//,'')||conditional.status!==304)throw Error(`${mib} Mio: conditional ETag`);
  }
  const opts={credentials:'same-origin',redirect:'error',cache:'no-store'};
  for(const path of ['/prepare','/flight','/flight-sw.js','/api/cloud/flight-tracks','/api/airspace-r2/airspaces-europe/active.json']) {
    const response=await fetch(path,opts);if(response.status!==404)throw Error(`Fixture isolation: ${path}`);
  }
  for(const [country,expected] of [['BE',502],['DE',404]]) {
    const response=await fetch(url(country,sha10),opts);
    if(response.status!==expected||response.headers.get('cache-control')!=='no-store')throw Error(`${country}: expected ${expected} no-store`);
  }
  for(const country of ['FR','MA']) {
    let failed=false;
    try {const response=await fetch(url(country,sha10),opts);if(!response.ok)failed=true;else await response.arrayBuffer();}
    catch {failed=true;}
    if(!failed)throw Error(`${country}: partial response considered complete`);
  }
  const abort=new AbortController();const response=await fetch(url('RU',sha20),{...opts,signal:abort.signal});
  const reader=response.body.getReader();await reader.read();abort.abort();await reader.cancel().catch(()=>{});
  await complete(20,sha20,'no-store');
  console.log('Fixture Preview checks passed');
})().catch(error=>console.error('Fixture Preview checks failed:',error.message));
