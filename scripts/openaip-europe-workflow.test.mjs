import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {runInNewContext} from 'node:vm';
import {load} from 'js-yaml';

const workflow = load(readFileSync(new URL('../.github/workflows/openaip-europe.yml', import.meta.url), 'utf8'));
const job = workflow.jobs.refresh;
const cron = '0 4 * * *';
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
  assert.equal(route({schedule: '15 4 * * *'}), null);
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
  for (const flags of [{verify:''},{enabled:''},{publish:'1'},{event:'workflow_dispatch'},{ref:'refs/heads/feature'},{schedule:'15 4 * * *'}]) {
    assert.equal(enabled(flags),false);
  }
  assert.equal(probe.environment,'openaip-europe-write-scheduled');
  assert.deepEqual(probe.permissions,{contents:'read'});
  assert.equal(probe.steps.at(-1).env.OPENAIP_EUROPE_WRITE_APPROVED,undefined);
  assert.match(probe.steps.at(-1).run,/scripts\/run-openaip-europe\.mjs verify-r2-read$/);
});
