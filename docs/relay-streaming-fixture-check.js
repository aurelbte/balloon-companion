// Final targeted validation, after normal authentication on the fixture Preview.
(async () => {
  const origin = 'https://balloon-companion-git-test-openaip-relay-3fb101-aurelien-boitte.vercel.app';
  if (location.origin !== origin || document.title !== 'OpenAIP relay fixtures') throw Error('Open the protected fixture Preview');
  const version = 'be2848a53d9775b755dfdf05766afb44a884e7777866708f27abda266a0cca24';
  const sha10 = '32501c950b8c0efd251f16125fbb29952dadd76af3dcdb4d04edeab9e47bb772';
  const oldETag = `"fixture-RU.detail.${sha10}.geojson.gz"`;
  const url = country => `/api/airspace-r2/airspaces-europe/versions/${version}/${country}.detail.${sha10}.geojson.gz`;
  const sha = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('');
  const opts = {credentials:'same-origin', redirect:'error', cache:'no-store'};
  const results = [];
  function cachePolicy(response) {
    const browser = response.headers.get('cache-control');
    const cdn = response.headers.get('cdn-cache-control');
    const vercel = response.headers.get('vercel-cdn-cache-control');
    const cache = response.headers.get('x-vercel-cache');
    const age = response.headers.get('age');
    const etag=response.headers.get('etag');
    if (etag !== null) throw Error(`ETag reintroduced: ${etag}`);
    if (browser !== 'no-store' || cdn !== 'no-store' || (vercel !== null && vercel !== 'no-store')) throw Error('Incorrect no-store policies');
    if (!['MISS','BYPASS'].includes(cache) || (age !== null && Number(age) !== 0)) throw Error(`Unexpected CDN caching: ${cache}, age=${age}`);
    return {etag,browser,cdn,vercel,cache,age};
  }
  for(const [validator,cache] of [[oldETag,'no-store'],['W/'+oldETag,'default']]) {
    const response=await fetch(url('RU'),{...opts,cache,headers:{'If-None-Match':validator}});
    if(response.status!==200)throw Error(`Old ETag: expected HTTP 200, got ${response.status}`);
    const policy=cachePolicy(response),data=await response.arrayBuffer();
    if(data.byteLength!==10485760||await sha(data)!==sha10)throw Error('Conditional body integrity');
    results.push({test:'old ETag',validator,status:response.status,bytes:data.byteLength,sha256Valid:true,...policy});
  }
  for(const path of ['/prepare','/flight','/flight-sw.js','/api/cloud/flight-tracks','/api/airspace-r2/airspaces-europe/active.json']) {
    const response=await fetch(path,opts);if(response.status!==404)throw Error(`Fixture isolation: ${path}`);
    results.push({test:'isolation',path,status:response.status});
  }
  for(const [country,expected] of [['BE',502],['DE',404]]) {
    const response=await fetch(url(country),opts);if(response.status!==expected)throw Error(`${country}: expected ${expected}`);
    results.push({test:'upstream error',country,status:response.status,...cachePolicy(response)});
  }
  console.table(results);
  console.log('SUCCESS: old ETag cannot revalidate streaming responses; isolation and HTTP errors validated');
})().catch(error=>console.error('Final fixture checks failed:',error.message));
