import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {runInNewContext} from 'node:vm';
import {load} from 'js-yaml';

const workflow = load(readFileSync(new URL('../.github/workflows/openaip-europe.yml', import.meta.url), 'utf8'));
const job = workflow.jobs.refresh;
const cron = '17 4 * * *';
const retiredCron = '0 4 * * *';
const dry = ['openaip-europe-dry-run', 'dry-run', false];

function route({event = 'schedule', ref = 'refs/heads/main', schedule = cron, enabled = '1', publish = '1', mode = ''} = {}) {
  const context = {
    github: {event_name: event, ref, event: {schedule}},
    vars: {OPENAIP_EUROPE_SCHEDULE_ENABLED: enabled, OPENAIP_EUROPE_SCHEDULE_PUBLISH: publish},
    inputs: {mode},
  };
  // These expressions use only string comparisons and boolean operators shared with JS.
  const evaluate = expression => runInNewContext(expression.replace(/^\$\{\{\s*|\s*\}\}$/g, ''), context);
  if (!evaluate(job.if)) return null;
  context.env = {OPENAIP_EUROPE_MODE: evaluate(job.env.OPENAIP_EUROPE_MODE)};
  const secretStep = job.steps.find(step => step.id === 'write');
  return [evaluate(job.environment), context.env.OPENAIP_EUROPE_MODE, evaluate(secretStep.if)];
}

test('only the configured cron on main can select the scheduled write environment', () => {
  assert.deepEqual(workflow.on.schedule, [{cron}]);
  assert.deepEqual(route(), ['openaip-europe-write-scheduled', 'publish', true]);
  assert.deepEqual(route({publish: ''}), dry);
  assert.equal(route({enabled: ''}), null);
  assert.equal(route({schedule: retiredCron}), null);
  assert.equal(route({schedule: '15 4 * * *'}), null);
  assert.equal(route({enabled: '0'}), null);
  assert.deepEqual(route({publish: 'true'}), dry);
  assert.equal(route({ref: 'refs/heads/feature'}), null);
  assert.equal(route({ref: 'refs/tags/main'}), null);
  assert.equal(route({event: 'push'}), null);
  assert.equal(route({event: 'pull_request'}), null);
});

test('manual modes never use scheduled credentials, including with scheduling enabled', () => {
  assert.equal(workflow.on.workflow_dispatch.inputs.mode.default, 'dry-run');
  assert.deepEqual(route({event: 'workflow_dispatch'}), dry);
  assert.deepEqual(route({event: 'workflow_dispatch', mode: 'dry-run'}), dry);
  for (const mode of ['verify-r2-read', 'publish', 'rollback']) {
    assert.deepEqual(route({event: 'workflow_dispatch', mode}), ['openaip-europe-write', mode, true]);
    assert.equal(route({event: 'workflow_dispatch', ref: 'refs/heads/feature', mode}), null);
  }
  assert.deepEqual(job.permissions, {contents: 'read'});
  assert.equal(workflow.concurrency.group, 'openaip-europe-r2');
  assert.equal(workflow.concurrency['cancel-in-progress'], false);
  assert.match(workflow.jobs.notify.if, /needs\.refresh\.result == 'failure'/);
});

test('publish and rollback refuse to start without write authorization', () => {
  const script = fileURLToPath(new URL('./run-openaip-europe.mjs', import.meta.url));
  for (const mode of ['publish', 'rollback']) {
    const result = spawnSync(process.execPath, [
      '--experimental-strip-types', '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', script, mode,
    ], {env: {}, encoding: 'utf8', timeout: 5000});
    assert.ifError(result.error);
    assert.equal(result.status, 1);
    assert.equal(JSON.parse(result.stderr).code, 'EUROPE_WRITE_NOT_APPROVED');
  }
});

test('PR checks use read permissions and no deployment environment or R2 secrets', () => {
  const source = readFileSync(new URL('../.github/workflows/openaip-europe-ci.yml', import.meta.url), 'utf8');
  const ci = load(source);
  assert.deepEqual(ci.on, {pull_request: {branches: ['main']}});
  assert.deepEqual(ci.permissions, {contents: 'read'});
  assert.equal(ci.jobs.checks.environment, undefined);
  assert.equal(ci.jobs.checks.permissions, undefined);
  assert.doesNotMatch(source, /secrets\.|run-openaip-europe\.mjs/);
});

test('scheduled credential check is opt-in, read-only and incompatible with scheduled publication', () => {
  const probe = workflow.jobs['verify-scheduled-read'];
  function enabled({event='schedule', ref='refs/heads/main', schedule=cron, publish='', verify='1', enabled='1'}={}) {
    return runInNewContext(probe.if, {
      github: {event_name:event,ref,event:{schedule}},
      vars: {OPENAIP_EUROPE_SCHEDULE_ENABLED:enabled,OPENAIP_EUROPE_SCHEDULE_PUBLISH:publish,OPENAIP_EUROPE_SCHEDULE_VERIFY_READ:verify},
    });
  }
  assert.equal(enabled(),true);
  for (const flags of [{verify:''},{enabled:''},{publish:'1'},{event:'workflow_dispatch'},{ref:'refs/heads/feature'},{schedule:retiredCron},{schedule:'15 4 * * *'},{ref:'refs/tags/main'},{event:'pull_request'}]) {
    assert.equal(enabled(flags),false);
  }
  assert.equal(probe.environment,'openaip-europe-write-scheduled');
  assert.deepEqual(probe.permissions,{contents:'read'});
  assert.equal(probe.steps.at(-1).env.OPENAIP_EUROPE_WRITE_APPROVED,undefined);
  assert.match(probe.steps.at(-1).run,/scripts\/run-openaip-europe\.mjs verify-r2-read$/);
});

const healthcheck = workflow.jobs.healthcheck;
const healthcheckStep = healthcheck.steps.at(-1);
const healthcheckScript = healthcheckStep.run.split('\n').slice(1, -2).join('\n');
const fakePingUrl = 'https://hc-ping.com/00000000-0000-0000-0000-000000000001';

test('Healthchecks waits for both scheduled jobs and is isolated from business and R2 credentials', () => {
  function enabled({event='schedule', ref='refs/heads/main', schedule=cron, enabled='1'}={}) {
    return runInNewContext(healthcheck.if.replace(/^\$\{\{\s*|\s*\}\}$/g,''), {
      always: () => true,
      github: {event_name:event,ref,event:{schedule}},
      vars: {OPENAIP_EUROPE_SCHEDULE_ENABLED:enabled},
    });
  }
  assert.equal(enabled(),true);
  for (const flags of [{enabled:''},{event:'workflow_dispatch'},{ref:'refs/heads/feature'},{schedule:retiredCron},{schedule:'15 4 * * *'},{ref:'refs/tags/main'},{event:'pull_request'}]) {
    assert.equal(enabled(flags),false);
  }
  assert.deepEqual(healthcheck.needs,['refresh','verify-scheduled-read','verify-public']);
  assert.deepEqual(healthcheck.permissions,{});
  assert.equal(healthcheck['continue-on-error'],true);
  assert.equal(healthcheck.environment,undefined);
  assert.equal(healthcheckStep.env.OPENAIP_EUROPE_HEALTHCHECK_URL,'${{ secrets.OPENAIP_EUROPE_HEALTHCHECK_URL }}');
  assert.equal(healthcheckStep.env.VALIDATED_STATUS,'${{ needs.refresh.outputs.validated_status }}');
  assert.match(job.outputs.validated_status,/steps\.dry-run\.outputs\.validated_status.*steps\.write\.outputs\.validated_status/);
  assert.doesNotMatch(JSON.stringify(healthcheck),/R2_ACCESS_KEY|run-openaip-europe/);

  const probe = workflow.jobs['verify-scheduled-read'];
  const probeRequired = healthcheckStep.env.READ_CHECK_REQUIRED.replace(/^\$\{\{\s*|\s*\}\}$/g,'');
  for (const verify of ['', '1']) for (const publish of ['', '1']) {
    const context = {
      github:{ref:'refs/heads/main',event_name:'schedule',event:{schedule:cron}},
      vars:{OPENAIP_EUROPE_SCHEDULE_ENABLED:'1',OPENAIP_EUROPE_SCHEDULE_VERIFY_READ:verify,OPENAIP_EUROPE_SCHEDULE_PUBLISH:publish},
    };
    assert.equal(runInNewContext(probeRequired,context),runInNewContext(probe.if,context));
  }
});

async function reportHealthcheck(overrides={}, respond=async()=>({ok:true})) {
  const calls = [], warnings = [];
  const exit = Symbol('exit');
  const env = {
    OPENAIP_EUROPE_HEALTHCHECK_URL:fakePingUrl,
    REFRESH_RESULT:'success',VALIDATED_STATUS:'READY',READ_CHECK_RESULT:'skipped',READ_CHECK_REQUIRED:'false',
    PUBLIC_CHECK_REQUIRED:'false',PUBLIC_CHECK_RESULT:'skipped',PUBLIC_VERIFIED:'',
    ...overrides,
  };
  try {
    await runInNewContext('(async () => {\n'+healthcheckScript+'\n})()', {
      process:{env,exit:code=>{assert.equal(code,0);throw exit;}},
      URL,AbortSignal,
      fetch:(url, options)=>{calls.push({url:url.href,method:options.method,redirect:options.redirect});return respond();},
      console:{warn:message=>warnings.push(message)},
    });
  } catch (error) {
    if (error!==exit) throw error;
  }
  return {calls,warnings};
}

test('Healthchecks signals success only after validated refresh and required read check', async () => {
  for (const status of ['READY','PUBLISHED','UNCHANGED']) {
    const publicCheck = status==='PUBLISHED'
      ? {PUBLIC_CHECK_REQUIRED:'true',PUBLIC_CHECK_RESULT:'success',PUBLIC_VERIFIED:'1'} : {};
    assert.deepEqual((await reportHealthcheck({VALIDATED_STATUS:status,...publicCheck})).calls,
      [{url:fakePingUrl,method:'POST',redirect:'error'}]);
  }
  assert.equal((await reportHealthcheck({READ_CHECK_REQUIRED:'true',READ_CHECK_RESULT:'success'})).calls[0].url,fakePingUrl);
  const slugUrl='https://hc-ping.com/fake-ping-key/open-aip';
  assert.equal((await reportHealthcheck({OPENAIP_EUROPE_HEALTHCHECK_URL:slugUrl})).calls[0].url,slugUrl);

  for (const overrides of [
    {REFRESH_RESULT:'failure'},{REFRESH_RESULT:'cancelled'},{REFRESH_RESULT:'skipped'},
    {VALIDATED_STATUS:''},{VALIDATED_STATUS:'BOOTSTRAPPED'},
    {READ_CHECK_REQUIRED:'true'},{READ_CHECK_REQUIRED:'true',READ_CHECK_RESULT:'failure'},
    {READ_CHECK_REQUIRED:'true',READ_CHECK_RESULT:'cancelled'},{READ_CHECK_REQUIRED:''},
    {READ_CHECK_REQUIRED:'false',READ_CHECK_RESULT:'failure'},
  ]) {
    assert.deepEqual((await reportHealthcheck(overrides)).calls,
      [{url:fakePingUrl+'/fail',method:'POST',redirect:'error'}]);
  }
});

test('delivery failures stay silent about the URL and do not retry', async () => {
  for (const respond of [async()=>({ok:false}),async()=>{throw Error(fakePingUrl); }]) {
    const result=await reportHealthcheck({},respond);
    assert.equal(result.calls.length,1);
    assert.deepEqual(result.warnings,['::warning::OPENAIP_HEALTHCHECK_DELIVERY_FAILED']);
  }
  assert.deepEqual(await reportHealthcheck({OPENAIP_EUROPE_HEALTHCHECK_URL:''}),{calls:[],warnings:[]});
  for (const invalid of [fakePingUrl+'/fail',fakePingUrl+'?create=1','https://invalid.example/check']) {
    const result=await reportHealthcheck({OPENAIP_EUROPE_HEALTHCHECK_URL:invalid});
    assert.deepEqual(result,{calls:[],warnings:['::warning::OPENAIP_HEALTHCHECK_DELIVERY_FAILED']});
  }
});

test('public verification is isolated and required only for publish or rollback',()=>{
  const check=workflow.jobs['verify-public'];
  assert.equal(check.needs,'refresh');
  assert.equal(check.environment,undefined);
  assert.deepEqual(check.permissions,{contents:'read'});
  assert.doesNotMatch(JSON.stringify(check),/secrets\.|R2_ACCESS_KEY|run-openaip-europe\.mjs/);
  assert.match(check.steps.at(-1).run,/verify-openaip-europe-public\.mjs$/);
  for(const event of ['workflow_dispatch','schedule']) for(const mode of ['dry-run','verify-r2-read','publish','rollback']){
    for(const publish of ['','1']) for(const result of ['success','failure']){
      const context={needs:{refresh:{result}},github:{event_name:event},vars:{OPENAIP_EUROPE_SCHEDULE_PUBLISH:publish},inputs:{mode}};
      const expected=result==='success'&&(event==='schedule'?publish==='1':['publish','rollback'].includes(mode));
      assert.equal(runInNewContext(check.if,context),expected);
    }
  }
});

test('missing, skipped or incomplete public checks trigger /fail after publication',async()=>{
  for(const status of ['PUBLISHED','UNCHANGED']){
    const env={PUBLIC_CHECK_REQUIRED:'true',PUBLIC_CHECK_RESULT:'success',PUBLIC_VERIFIED:'1',VALIDATED_STATUS:status};
    assert.equal((await reportHealthcheck(env)).calls[0].url,fakePingUrl);
    for(const change of [
      {PUBLIC_CHECK_RESULT:'skipped'},{PUBLIC_CHECK_RESULT:'failure'},{PUBLIC_CHECK_RESULT:'cancelled'},
      {PUBLIC_VERIFIED:''},{PUBLIC_CHECK_REQUIRED:''},{PUBLIC_CHECK_REQUIRED:'false'},
      {VALIDATED_STATUS:'READY'},{VALIDATED_STATUS:'BOOTSTRAPPED'},
    ]) assert.equal((await reportHealthcheck({...env,...change})).calls[0].url,fakePingUrl+'/fail');
  }
  assert.equal((await reportHealthcheck({VALIDATED_STATUS:'PUBLISHED'})).calls[0].url,fakePingUrl+'/fail');
});

test('a skipped or incomplete required public job also fails the workflow and reports the switch',async()=>{
  const notify=workflow.jobs.notify;
  const expression=notify.if.replace(/^\$\{\{\s*|\s*\}\}$/g,'').replaceAll('needs.verify-public','needs.public');
  const context={always:()=>true,github:{event_name:'schedule'},vars:{OPENAIP_EUROPE_SCHEDULE_PUBLISH:'1'},
    inputs:{mode:''},needs:{refresh:{result:'success'},public:{result:'skipped',outputs:{verified:''}}}};
  assert.equal(runInNewContext(expression,context),true);
  context.needs.public.result='success';
  assert.equal(runInNewContext(expression,context),true);
  context.needs.public.outputs.verified='1';
  assert.equal(runInNewContext(expression,context),false);
  context.vars.OPENAIP_EUROPE_SCHEDULE_PUBLISH='';
  context.needs.public.result='skipped';
  assert.equal(runInNewContext(expression,context),false);
  const logs=[],process={env:{REFRESH_RESULT:'success',PUBLIC_STATUS:'PUBLISHED',EXPECTED_POINTER:'expected',
    PUBLIC_FAILURE:'PUBLIC_RU_HASH observed',GITHUB_SERVER_URL:'https://github.com',GITHUB_REPOSITORY:'example/repo',GITHUB_RUN_ID:'42'}};
  const script=notify.steps.at(-1).run.split('\n').slice(1,-2).join('\n');
  await runInNewContext('(async()=>{'+script+'})()',{process,console:{log:v=>logs.push(v)}});
  assert.equal(process.exitCode,1);
  assert.match(logs[0],/Bascule : oui.*expected.*PUBLIC_RU_HASH observed.*actions\/runs\/42/);
});
