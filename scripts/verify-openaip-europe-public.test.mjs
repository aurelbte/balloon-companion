import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {EUROPE_COUNTRY_CODES} from '../app/lib/airspaceEuropeRelease.ts';
import {NATIONAL_ADAPTER_VERSION} from '../app/lib/airspaceNationalDataset.ts';
import {verifyPublicRelease} from './verify-openaip-europe-public.mjs';
import {VALIDATED_RELAY_MAX_BYTES} from './openaip-europe-limit.mjs';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const base='https://airspaces.invalid';
const link='https://github.com/example/repo/actions/runs/42';
const pointer=(current,previous)=>({schema:1,current,previous});

function release(tag,omit,bytes=Buffer.from('RU '+tag)) {
  const countries=EUROPE_COUNTRY_CODES.filter(c=>c!==omit).map(country=>{
    const version=sha(bytes);
    return {country,name:country,status:'AVAILABLE',
      sourceUrl:'https://storage.openaip.net/openaip-system-exports/'+country.toLowerCase()+'_asp.geojson',
      assets:[{country,kind:'detail',version,file:country+'.detail.'+version+'.geojson.gz',
        bytes:bytes.length,gzipBytes:bytes.length,gzipSha256:version,count:1}],
      bands:[{kind:'detail',minZoom:8,maxZoom:null,cells:['123']}]};
  });
  const content={schema:2,adapter:NATIONAL_ADAPTER_VERSION,indexDepth:10,countries,airac:{status:'UNATTESTED',cycle:null}};
  const version=sha(JSON.stringify(content));
  return {version,catalog:JSON.stringify({version,...content}),bytes};
}

function setup({current=release('new'),previous=release('old'),status='PUBLISHED',fault}={}) {
  const expected=pointer(current.version,previous?.version??null);
  const calls=[],waits=[],logs=[];
  const fetcher=async(url,options)=>{
    const source=url.startsWith(base)?'R2':'Vercel';
    assert.ok(source==='R2'||url.startsWith('https://www.balloon-companion.com/api/airspace-r2/'));
    assert.equal(options.method,'GET');
    assert.equal(options.credentials,'omit');
    assert.equal(options.redirect,'error');
    assert.equal(options.cache,'no-store');
    const kind=url.endsWith('active.json')?'pointer':url.endsWith('catalog.json')?'catalog':'RU';
    const item=url.includes(previous?.version)?previous:current;
    const call={source,kind,url,item};
    calls.push(call);
    const headers={'content-type':kind==='RU'?'application/geo+json':'application/json','cache-control':'no-store'};
    if(source==='R2'&&kind==='catalog') headers['cache-control']='public, immutable';
    if(kind==='pointer') headers.etag='"active"';
    if(source==='Vercel') headers['x-vercel-cache']='MISS';
    const body=kind==='pointer'?JSON.stringify(expected):kind==='catalog'?item.catalog:item.bytes;
    return fault?.(call,body,headers,calls)??new Response(body,{headers});
  };
  const options={status,expected,base,link,fetcher,log:e=>logs.push(e),pause:async ms=>waits.push(ms)};
  return {calls,waits,logs,options,run:()=>verifyPublicRelease(options)};
}

for(const status of ['PUBLISHED','UNCHANGED','ROLLED_BACK']) test(status+' verifies both releases and rereads the pointers',async()=>{
  const s=setup({status});
  const result=await s.run();
  assert.equal(result.switched,status!=='UNCHANGED');
  assert.equal(result.event,'OPENAIP_PUBLIC_VERIFIED');
  assert.deepEqual(result.observed.final,result.observed.initial);
  assert.deepEqual(s.calls.map(c=>c.source+':'+c.kind),[
    'R2:pointer','Vercel:pointer','R2:catalog','Vercel:catalog','Vercel:RU',
    'R2:catalog','Vercel:catalog','Vercel:RU','R2:pointer','Vercel:pointer']);
  assert.deepEqual(s.waits,[]);
});

test('first initialization has no previous release',async()=>{
  const s=setup({status:'BOOTSTRAPPED',previous:null});
  await s.run();
  assert.equal(s.calls.length,7);
});

test('mismatched and concurrent pointers report the observed versions after the switch',async()=>{
  for(const phase of ['initial','final']){
    const s=setup({fault:(c,body,headers,calls)=>{
      if(c.kind==='pointer'&&c.source==='Vercel'&&(calls.length===2)===(phase==='initial')){
        return Response.json(pointer('a'.repeat(64),'b'.repeat(64)),{headers});
      }
    }});
    await assert.rejects(s.run(),phase==='initial'?/PUBLIC_POINTER_MISMATCH/:/PUBLIC_POINTER_CHANGED/);
    const failure=s.logs.at(-1);
    assert.equal(failure.switched,true);
    assert.equal(failure.link,link);
    assert.deepEqual(failure.expected,s.options.expected);
    assert.equal(failure.observed[phase].Vercel.current,'a'.repeat(64));
    assert.deepEqual(s.waits,[]);
  }
});

test('reject a correctly hashed 46-country release or an oversized object',async()=>{
  for(const [current,code] of [[release('missing','RU'),/PUBLIC_COVERAGE_INVALID/],
    [release('large',null,Buffer.alloc(VALIDATED_RELAY_MAX_BYTES+1)),/PUBLIC_SIZE_LIMIT/]]){
    const s=setup({current});
    await assert.rejects(s.run(),code);
    assert.deepEqual(s.waits,[]);
  }
});

test('reject an altered previous catalog on the relay',async()=>{
  const old=release('old');
  const s=setup({previous:old,fault:(c,body,headers)=>{
    if(c.kind==='catalog'&&c.source==='Vercel'&&c.item===old)
      return new Response(body.replace('"name":"FR"','"name":"XX"'),{headers});
  }});
  await assert.rejects(s.run(),/PUBLIC_CATALOG_HASH/);
  assert.deepEqual(s.waits,[]);
});

for(const [fault,code] of [
  ['short','PUBLIC_RU_SIZE'],['altered','PUBLIC_RU_HASH'],['etag','PUBLIC_STREAM_ETAG'],
  ['hit','PUBLIC_CACHE_HIT'],['age','PUBLIC_CACHE_HIT'],['cache','PUBLIC_CACHE_POLICY'],
  ['interrupted','PUBLIC_STREAM_INTERRUPTED'],
]) test('RU '+fault+' fails without a retry',async()=>{
  const s=setup({fault:(c,body,headers)=>{
    if(c.kind!=='RU')return;
    if(fault==='short')body=body.subarray(1);
    if(fault==='altered')body=Buffer.alloc(body.length);
    if(fault==='etag')headers.etag='"abc"';
    if(fault==='hit')headers['x-vercel-cache']='HIT';
    if(fault==='age')headers.age='8';
    if(fault==='cache')headers['cache-control']='public';
    if(fault==='interrupted')body=new ReadableStream({start(controller){controller.error(Error('broken'));}});
    return new Response(body,{headers});
  }});
  await assert.rejects(s.run(),new RegExp(code));
  assert.deepEqual(s.waits,[]);
  assert.equal(s.calls.filter(c=>c.kind==='RU').length,1);
});

for(const persistent of [false,true]) test('transient failure, persistent='+persistent,async()=>{
  let failed=false;
  const s=setup({fault:c=>{
    if(c.kind==='catalog'&&(!failed||persistent)){
      failed=true;
      return new Response(null,{status:503});
    }
  }});
  if(persistent)await assert.rejects(s.run(),/PUBLIC_UNAVAILABLE/);
  else await s.run();
  assert.deepEqual(s.waits,[30000]);
  assert.equal(s.calls[2].url,s.calls[3].url);
  assert.equal(s.calls.filter(c=>c.kind==='pointer').length,persistent?2:4);
});

test('one retry across the entire job, no retry for 404 or excessive Retry-After',async()=>{
  const s=setup({fault:(c,body,headers,calls)=>[1,3].includes(calls.length)?new Response(null,{status:502}):undefined});
  await assert.rejects(s.run(),/PUBLIC_UNAVAILABLE/);
  assert.deepEqual(s.waits,[30000]);
  for(const status of [404,429]){
    const f=setup({fault:()=>new Response(null,{status,headers:{'retry-after':'90'}})});
    await assert.rejects(f.run(),/PUBLIC_HTTP_404|PUBLIC_RETRY_AFTER/);
    assert.deepEqual(f.waits,[]);
  }
});

test('missing expected pointer or invalid status cannot succeed',async()=>{
  for(const invalid of [{expected:null},{expected:pointer('a'.repeat(64),null)},{status:'READY'},{limit:VALIDATED_RELAY_MAX_BYTES+1}]){
    const s=setup();
    await assert.rejects(verifyPublicRelease({...s.options,...invalid}));
    assert.equal(s.calls.length,0);
  }
});

test('real catalog and RU from a local verified release',{skip:!process.env.BC_AIRSPACE_CATALOG_DIR},async()=>{
  const dir=process.env.BC_AIRSPACE_CATALOG_DIR;
  const catalog=readFileSync(join(dir,'catalog.json'),'utf8');
  const parsed=JSON.parse(catalog);
  const ru=parsed.countries.find(c=>c.country==='RU').assets.find(a=>a.kind==='detail');
  const bytes=gunzipSync(readFileSync(join(dir,ru.file)));
  assert.equal(bytes.length,VALIDATED_RELAY_MAX_BYTES);
  const s=setup({current:{version:parsed.version,catalog,bytes},status:'UNCHANGED',previous:null});
  await s.run();
});
