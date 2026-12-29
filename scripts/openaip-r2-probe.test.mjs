import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {load} from 'js-yaml';
import {identify,probe} from './openaip-r2-probe.mjs';
import {scopedProbeCredentials} from './run-openaip-europe.mjs';

const sha=s=>createHash('sha256').update(s).digest('hex');
const env={ACCESS_ID:'fake-scheduled',SECRET_KEY:'fake-secret',SCHEDULED_HASH:sha('fake-scheduled'),
  AUTO_HASH:sha('fake-auto'),MANUAL_ROLE:'Auto',PROBE_APPROVED:'1',BUCKET:'balloon-companion-osm',
  PUBLIC_BASE:'https://airspaces.balloon-companion.com'};

test('only role labels, invalid and ambiguous references fail closed',()=>{
  assert.equal(identify(env),'Scheduled');
  assert.equal(identify({...env,ACCESS_ID:'fake-auto'}),'Auto');
  for(const bad of [{ACCESS_ID:''},{AUTO_HASH:''},{AUTO_HASH:env.SCHEDULED_HASH},{ACCESS_ID:'other'}])
    assert.equal(identify({...env,...bad}),'inconnu');
});

test('one object, no prefix, no pointer, one-hour credentials',()=>{
  const config={bucket:env.BUCKET,endpoint:'https://example.r2.cloudflarestorage.com',
    credentials:{accessKeyId:env.ACCESS_ID,secretAccessKey:env.SECRET_KEY}};
  const key='airspaces-europe/versions/'+sha('test')+'/NOTICE.txt';
  const scoped=scopedProbeCredentials(config,key,1000000);
  const claims=JSON.parse(Buffer.from(Buffer.from(scoped.sessionToken,'base64').toString().split('.')[1],'base64url'));
  assert.deepEqual(claims.paths,{objectPaths:[key]});
  assert.deepEqual(claims.actions,['GetObject','PutObject']);
  assert.equal(claims.exp-claims.iat,3600);
  for(const bad of [undefined,'airspaces-europe/active.json',key.replace('NOTICE.txt','catalog.json'),key+'/extra'])
    assert.throws(()=>scopedProbeCredentials(config,bad));
});

function simulate(fault=''){
  const calls=[],logs=[];
  let key,item,reads=0;
  const fetcher=async(url,options)=>{
    assert.ok(url.endsWith('/airspaces-europe/active.json'));
    assert.equal(options.method,'GET');
    assert.equal(options.credentials,'omit');
    assert.equal(options.redirect,'error');
    reads++;
    const current=sha(fault==='changed'&&reads>2||fault==='divergent'&&reads===2?'changed':'current');
    return Response.json({schema:1,current,previous:sha('previous')},{headers:{'cache-control':'no-store'}});
  };
  const connect=async(_,target)=>{
    key=target;
    assert.match(key,/^airspaces-europe\/versions\/[a-f0-9]{64}\/NOTICE\.txt$/);
    return {
      async put(data,condition){
        calls.push('put');
        assert.equal(data.key,key);
        assert.equal(data.cacheControl,'no-store');
        assert.deepEqual(condition,{IfNoneMatch:'*'});
        if(fault==='collision')throw Object.assign(Error('collision'),{$metadata:{httpStatusCode:412}});
        item=data;
        if(['lost','lost-missing','lost-altered'].includes(fault))throw Error('lost');
        return fault==='missing-put-etag'?undefined:'"'+ 'a'.repeat(32)+'"';
      },
      async read(target){
        calls.push('read');
        assert.equal(target,key);
        if(fault==='lost-missing')throw Error('missing');
        const body=['altered','lost-altered'].includes(fault)?Buffer.alloc(item.body.length):item.body;
        const etag=fault==='missing-etag'?undefined:'"'+(fault==='etag'?'b':'a').repeat(32)+'"';
        return {body,etag};
      },
      close(){calls.push('close');}
    };
  };
  return {calls,logs,body:()=>item.body,reads:()=>reads,run:(override={})=>probe({...env,...override},{fetcher,connect,log:value=>logs.push(value)})};
}

test('one conditional write, fresh key, readback and final pointer checks',async()=>{
  const a=simulate(),b=simulate();
  await a.run();
  await b.run();
  assert.deepEqual(a.calls,['put','read','close']);
  assert.equal(a.reads(),4);
  assert.notEqual(a.logs[1],b.logs[1]);
  assert.notDeepEqual(a.body(),b.body());
  assert.ok(a.logs.includes('OBJECT_SHA256='+sha(a.body())));
  assert.equal(a.logs.at(-1),'PROBE_VERIFIED');
  for(const value of [env.ACCESS_ID,env.SECRET_KEY,env.AUTO_HASH,env.SCHEDULED_HASH])
    assert.ok(!a.logs.join(' ').includes(value));
});

test('misconfiguration or disagreement blocks all writes',async()=>{
  for(const override of [{PROBE_APPROVED:''},{WRITE_APPROVED:'1'},{MANUAL_ROLE:'inconnu'},
    {ACCESS_ID:'fake-auto'},{BUCKET:'other'},{PUBLIC_BASE:'https://other.invalid'}]){
    const s=simulate();
    await assert.rejects(s.run(override));
    assert.deepEqual(s.calls,[]);
    assert.equal(s.reads(),0);
  }
  const s=simulate('divergent');
  await assert.rejects(s.run(),/POINTER_DIVERGENCE/);
  assert.deepEqual(s.calls,[]);
});

test('lost acknowledgement is reconciled by one authenticated read without another PUT',async()=>{
  const s=simulate('lost');
  await s.run();
  assert.deepEqual(s.calls,['put','read','close']);
  assert.ok(s.logs.includes('PUT_CONFIRMED_BY_READBACK'));
  assert.equal(s.reads(),4);
});

test('HTTP 412 forbids cleanup even if a key was logged',async()=>{
  const s=simulate('collision');
  await assert.rejects(s.run(),/PREEXISTING_DO_NOT_DELETE/);
  assert.deepEqual(s.calls,['put','close']);
  assert.ok(s.logs.includes('PREEXISTING_DO_NOT_DELETE'));
  assert.equal(s.reads(),4);
  assert.ok(!s.logs.some(v=>v.startsWith('CLEANUP_KEY=')));
});

test('uncertain or invalid results never allow cleanup or retry',async()=>{
  for(const fault of ['lost-missing','lost-altered','altered','changed','missing-etag','missing-put-etag','etag']){
    const s=simulate(fault);
    await assert.rejects(s.run());
    assert.equal(s.reads(),4);
    assert.equal(s.calls.filter(c=>c==='put').length,1);
    assert.equal(s.calls.at(-1),'close');
    assert.ok(!s.logs.includes('PROBE_VERIFIED'));
    assert.ok(!s.logs.some(v=>v.startsWith('CLEANUP_KEY=')));
  }
});

test('manual-only workflow, no reruns, no write secrets in manual job',()=>{
  const workflow=load(readFileSync('.github/workflows/openaip-r2-probe.yml','utf8'));
  assert.deepEqual(Object.keys(workflow.on),['workflow_dispatch']);
  assert.equal(workflow.on.workflow_dispatch.inputs.authorize.default,false);
  assert.deepEqual(workflow.permissions,{});
  assert.deepEqual(workflow.concurrency,{group:'openaip-europe-r2','cancel-in-progress':false});
  assert.equal(workflow.jobs.scheduled.needs,'manual');
  assert.doesNotMatch(JSON.stringify(workflow.jobs.manual),/SECRET_ACCESS_KEY|probe\.mjs probe/);
  assert.doesNotMatch(JSON.stringify(workflow),/HEALTHCHECK|rollback|run-openaip-europe/);
  for(const job of Object.values(workflow.jobs)){
    const context={github:{event_name:'workflow_dispatch',ref:'refs/heads/main',run_attempt:'1'},
      inputs:{authorize:true},vars:{OPENAIP_EUROPE_SCHEDULE_PUBLISH:''}};
    assert.equal(runInNewContext(job.if,context),true);
    for(const override of [{event_name:'schedule'},{ref:'refs/heads/topic'},{run_attempt:'2'}])
      assert.equal(runInNewContext(job.if,{...context,github:{...context.github,...override}}),false);
    assert.equal(runInNewContext(job.if,{...context,inputs:{authorize:false}}),false);
    assert.equal(runInNewContext(job.if,{...context,vars:{OPENAIP_EUROPE_SCHEDULE_PUBLISH:'1'}}),false);
  }
});
