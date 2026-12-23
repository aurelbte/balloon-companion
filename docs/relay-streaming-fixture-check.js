// Run only after signing into the dedicated protected fixture Preview.
(async () => {
  const origin = 'https://balloon-companion-git-test-openaip-relay-3fb101-aurelien-boitte.vercel.app';
  if (location.origin !== origin || document.title !== 'OpenAIP relay fixtures') throw Error('Open the protected fixture Preview');
  const version = 'be2848a53d9775b755dfdf05766afb44a884e7777866708f27abda266a0cca24';
  const sha10 = '32501c950b8c0efd251f16125fbb29952dadd76af3dcdb4d04edeab9e47bb772';
  const sha20 = '2f12b6cb3c56bac53a8e36cf48cbe70e05cd2197e71955292967627519ae2714';
  const partialSha = 'b3e4827fd8ff76d722ed3d317549e12cccaefbd4fdeb8ed0788fe2ca123c9eb9';
  const url = (country, expected) => `/api/airspace-r2/airspaces-europe/versions/${version}/${country}.detail.${expected}.geojson.gz`;
  const sha = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('');
  const opts = {credentials:'same-origin', redirect:'error', cache:'no-store'};
  const results = [];
  function cachePolicy(response) {
    const browser = response.headers.get('cache-control');
    const cdn = response.headers.get('cdn-cache-control');
    const vercel = response.headers.get('vercel-cdn-cache-control');
    const cache = response.headers.get('x-vercel-cache');
    const age = response.headers.get('age');
    if (browser !== 'no-store' || cdn !== 'no-store' || (vercel !== null && vercel !== 'no-store')) throw Error('Incorrect no-store policies');
    if (!['MISS','BYPASS'].includes(cache) || (age !== null && Number(age) !== 0)) throw Error(`Unexpected CDN caching: ${cache}, age=${age}`);
    // Vercel consumes its own CDN-specific header; absence in the browser is normal.
    return {browser, cdn, vercel, cache, age};
  }
  async function complete(mib, expected, cache, validator, checkProgressive = false) {
    const start = performance.now();
    const response = await fetch(url('RU', expected), {...opts, cache, ...(validator ? {headers:{'If-None-Match':validator}} : {})});
    if (response.status !== 200) throw Error(`${mib} Mio: expected HTTP 200, got ${response.status}`);
    const policy = cachePolicy(response);
    const etag=response.headers.get('etag');
    if (!etag || (validator && etag.replace(/^W\//,'') !== validator.replace(/^W\//,''))) throw Error('Missing or inconsistent ETag');
    const data = new Uint8Array(mib*1024*1024);
    const reader = response.body.getReader(); let offset = 0, first;
    for (;;) {
      const part = await reader.read(); if(part.done) break;
      first ??= performance.now()-start;
      data.set(part.value,offset); offset += part.value.byteLength;
    }
    const total = performance.now()-start;
    if (offset!==data.byteLength || await sha(data)!==expected) throw Error(`${mib} Mio: integrity`);
    if (checkProgressive && total-first<500) throw Error(`${mib} Mio: no measurable progressive delivery`);
    const result={mib,requestCache:cache,conditional:!!validator,bytes:offset,sha256Valid:true,firstMs:Math.round(first),totalMs:Math.round(total),encoding:response.headers.get('content-encoding'),etag,...policy};
    results.push(result);console.log(result);
    return etag;
  }
  for(const [mib,expected] of [[10,sha10],[20,sha20]]) {
    const etag=await complete(mib,expected,'no-store',null,true);
    await complete(mib,expected,'default',etag);
  }
  for(const path of ['/prepare','/flight','/flight-sw.js','/api/cloud/flight-tracks','/api/airspace-r2/airspaces-europe/active.json']) {
    const response=await fetch(path,opts);if(response.status!==404)throw Error(`Fixture isolation: ${path}`);
  }
  for(const [country,expected] of [['BE',502],['DE',404]]) {
    const response=await fetch(url(country,sha10),opts);if(response.status!==expected)throw Error(`${country}: expected ${expected}`);
    cachePolicy(response);
  }
  for(const country of ['FR','MA']) {
    for(const mode of ['no-store','default']) {
      let response,readError=null,ended=false,offset=0;
      const data=new Uint8Array(10*1024*1024);
      // Do not swallow cache, status or integrity assertions in the transport catch.
      try{response=await fetch(url(country,sha10),{...opts,cache:mode});}catch(error){readError=String(error);}
      if(!response)throw Error(`${country}: no HTTP headers to verify cache isolation (${readError})`);
      if(response.status!==200)throw Error(`${country}: expected streaming HTTP 200`);
      const policy=cachePolicy(response);
      const reader=response.body.getReader();
      try{
        for(;;){const p=await reader.read();if(p.done){ended=true;break;}data.set(p.value,offset);offset+=p.value.byteLength;}
      }catch(error){readError=String(error);}
      const hash=await sha(data.subarray(0,offset));
      if(offset>=data.byteLength||hash===sha10)throw Error(`${country}: interrupted body unexpectedly complete`);
      if(offset>131072||(offset===131072&&hash!==partialSha))throw Error(`${country}: unexpected partial fixture`);
      if(ended&&offset!==131072)throw Error(`${country}: unexpected clean EOF length (${offset})`);
      const result={country,requestCache:mode,status:response.status,ended,readError,bytes:offset,sha256:hash,bytesValid:false,sha256Valid:false,...policy};
      results.push(result);console.log(result);
    }
  }
  const abort=new AbortController();const response=await fetch(url('RU',sha20),{...opts,signal:abort.signal});
  if(response.status!==200)throw Error('Cancellation fixture HTTP error');cachePolicy(response);
  const reader=response.body.getReader();const first=await reader.read();
  if(first.done||first.value.byteLength>=20*1024*1024)throw Error('No partial stream to cancel');
  abort.abort();await reader.cancel().catch(()=>{});
  // The next read must be complete, independently of the canceled response.
  await complete(20,sha20,'default',null);
  console.table(results);
  console.log('SUCCESS: integrity, no CDN cache, interrupted bodies rejected by size/SHA, cancellation and recovery');
})().catch(error=>console.error('Fixture Preview checks failed:',error.message));
